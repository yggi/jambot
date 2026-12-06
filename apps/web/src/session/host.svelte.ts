/**
 * A host's session: the player hosting, and the clients who joined it.
 *
 * It opens the session in a lobby, admits a client of version 2 of the
 * session contract with a name, and welcomes it with where the song stands:
 * the song, the conducts of the bars composed and not yet played, the scores
 * that state them (#446, #553), the bars ahead and the Muse. From then
 * on it tells every client what the player does (`Hosting`), answers each
 * ping with its page clock and its output's offset from it (`DeviceClocks`),
 * and passes what clients judged, and what they played on drums, named by
 * the player it seated (`heardFrom`, #410), to the player's Muse. A client silent for `SILENT` seconds has lost its
 * link. It keeps its seat, and comes back as the same player with the token
 * its welcome gave (`roster.ts`), as one whose link dropped does. What a
 * host needs to come back from a reload is kept as it changes
 * (`snapshot`), and `open` takes it up again.
 *
 * A session is open, as every session was, until the host asks for a code
 * (`admitByCode`, or `byCode` when it opens, #461): from then on a join with
 * the code joins to play, one without it joins to listen (what it plays,
 * judges or forgets reaches no Muse, and its welcome says so), and one with
 * another is refused; past `WRONG_CODES` wrong codes a minute, every code is
 * refused for the rest of the minute. A player seated before stays seated,
 * and one whose token opens its seat comes back as it was. The code is drawn
 * here, shown on the host's Session card, kept through a reload, and sent to
 * nobody: it travels only in a join. The host may seat a client as a
 * player or a listener at any time (`cast`, #567), and tells it so. A
 * player's nudge leans the band, weighed by the players present (`nudgeFrom`,
 * step 2 of docs/briefs/session-roles.md); a listener's is dropped.
 *
 * It speaks version 2 of the session contract (#553), and admits a client
 * of any minor of it (`sameMajor`). It sends each bar's conduct (`conductOf`)
 * and each section's score; its band's bars are asked for in runs that each
 * state one key and meter (the shadow's `split`), so a looped bar is never
 * unstated, for its clients or for its own player (#711). With a score go the
 * fragments it locks that a client lacks, each sent to a client once, by
 * hash (`fragmentsLacked`), the ledger kept by the client's seat, so a
 * client back with its token is not sent again what it was sent. A client
 * tells it each bar it didn't play (`lacked`, minor 2), which it counts by
 * the client's seat (`lacked`), for its Session card and a soak.
 */

import { type BandBar, type ForecastBar, SECTION_BARS } from '@jambot/engine';
import { DEFAULT_BAND } from '@jambot/score';
import {
  type Bridge,
  type BridgeLedger,
  type BridgeMidi,
  NO_BRIDGES,
  hostOffsetOf,
  listed,
  offer,
  relay,
  seatedBridges,
  take,
  untake,
  CODE_WRONG,
  type ClientMessage,
  type FragmentLedger,
  HOST_PLAYER,
  type HostMessage,
  type HostScore,
  type HostSnapshot,
  type LackedBy,
  type MuseState,
  PROTOCOL,
  type Role,
  type Roster,
  admit,
  codeOf,
  expire,
  forecastDelta,
  heardFrom,
  leave,
  lose,
  memberAt,
  playerSource,
  present,
  recast,
  said,
  type SessionEvent,
  type SentBar,
  conductOf,
  countLacked,
  dropsFrom,
  fragmentsLacked,
  ledgerOf,
  scoreFor,
  tailOf,
  WRONG_CODES,
  wrongCodesWithin,
} from '@jambot/session';
import type { Hosting, Player } from '../player.svelte.ts';
import type { BridgeListener, BridgeWire } from './bridges.svelte.ts';
import { foreseenOf } from '../section-texts.ts';
import type { DeviceClocks } from './clocks.ts';
import {
  castLine,
  composedLine,
  joinedLine,
  leftLine,
  museLines,
  nudgedLine,
} from './log-lines.ts';
import type { HostLink, Lobby } from './lobby.ts';

/** How long, in seconds, a client may be silent before it is taken to have gone. */
export const SILENT = 3;

export interface Guest {
  readonly id: string;
  readonly name: string;
  /** What the host seats it as: a listener's ear reaches no Muse. */
  readonly role: Role;
}

/** Where a host keeps what it needs to come back from a reload. */
export interface HostKeep {
  save(snapshot: HostSnapshot): void;
  clear(): void;
}

export interface HostOptions {
  /** A token for a player that joins, which can't be guessed. */
  readonly mint?: () => string;
  /** Where a snapshot is kept, if anywhere. */
  readonly keep?: HostKeep;
  /** The time, in seconds since the epoch, that a snapshot is dated by. */
  readonly epoch?: () => number;
  /** A code to admit clients by, which can't be guessed but by trying (`CODE_DIGITS`). */
  readonly draw?: () => string;
}

/** A code drawn from the browser's randomness, as a resume token is. */
const drawCode = () => codeOf(() => crypto.getRandomValues(new Uint32Array(1))[0]!);

export class HostSession implements BridgeWire {
  /** The session's name, while it is open. */
  session: string | null = $state(null);
  guests: readonly Guest[] = $state.raw([]);
  /** Why the session ended, if it ended on its own. */
  ended: string | null = $state(null);
  /** The code clients are admitted by (#461), or null while the session is open to anyone who finds it. */
  code: string | null = $state(null);
  /** The session's log, oldest first (`log.ts`): what the players and the band said. */
  log: readonly SessionEvent[] = $state.raw([]);
  /** The bars each client told it it didn't play, by why, by the client's seat (`lacked`, #553). */
  lacked: LackedBy = $state.raw({});
  /** Every bridge offered in the session (#785), as it tells its clients. */
  bridges: readonly Bridge[] = $state.raw([]);
  /** Counts the sessions opened: the host's own bridges are offered again in each (`BridgeWire.link`). */
  link = $state(0);
  /** Where a bridge's news goes: the device's bridges (`BridgeDeck`). */
  bridged: BridgeListener | null = null;
  /** Who offers which bridge and who took it (`bridges.ts`). */
  #bridges: BridgeLedger = NO_BRIDGES;

  #player: Player;
  #clocks: DeviceClocks;
  #wallNow: () => number;
  #link: HostLink | null = null;
  /** When each client was last heard, by its id. */
  #lastHeard: Record<string, number> = {};
  #roster: Roster = [];
  /** When, on the wall clock, the wrong codes of the last `WRONG_CODES.seconds` were tried (#461). */
  #wrongCodes: number[] = [];
  #lobbyUrl = '';
  #mint: () => string;
  #keep: HostKeep | null;
  #epoch: () => number;
  #draw: () => string;
  /** Which fragment hashes each client was sent, by its seat's id. */
  #ledger: FragmentLedger = {};
  #forecast: readonly ForecastBar[] = [];
  #muse: MuseState = {
    offer: null,
    memory: [],
    asOf: null,
    lastPlayed: null,
    log: [],
    dropped: [],
    players: {},
  };
  #sweep: ReturnType<typeof setInterval> | null = null;
  /** The last section the composer's line was said for, from the song's start. */
  #composedUpTo = -1;
  /** The last bar the Muse's lines were said for, and the offer she stood by. */
  #musedUpTo = -1;
  #offered: { readonly source: string; readonly bar: number } | null = null;

  /**
   * `clocks` are what clients set their clocks by; `wallNow`, in seconds,
   * times their silence.
   */
  constructor(
    player: Player,
    clocks: DeviceClocks,
    wallNow: () => number = () => performance.now() / 1000,
    {
      mint = () => crypto.randomUUID(),
      keep,
      epoch = () => Date.now() / 1000,
      draw = drawCode,
    }: HostOptions = {},
  ) {
    this.#player = player;
    this.#clocks = clocks;
    this.#wallNow = wallNow;
    this.#mint = mint;
    this.#keep = keep ?? null;
    this.#epoch = epoch;
    this.#draw = draw;
  }

  /**
   * Open the session under a name, the host's own notes going by its
   * player's name, or by "the host" without one. Throws if the lobby
   * refuses it. Given the snapshot of a host that was reloaded, it takes
   * that session up again: under its name, by the secret the lobby gave,
   * with the players it had, all away until they come back, and the style
   * it was set to.
   */
  async open(
    lobby: Lobby,
    session: string,
    player = '',
    {
      restore,
      lobbyUrl = '',
      byCode = false,
    }: { restore?: HostSnapshot; lobbyUrl?: string; byCode?: boolean } = {},
  ) {
    this.#lobbyUrl = lobbyUrl;
    this.ended = null;
    await this.#player.prepareWithin();
    this.#link = await lobby.host(
      restore?.session ?? session,
      (message, from) => this.#hear(message, from),
      (why) => {
        this.#shutdown();
        this.ended = why;
      },
      restore?.reclaim ?? undefined,
    );
    this.session = (restore?.session ?? session).trim();
    this.code = restore ? (restore.code ?? null) : byCode ? this.#draw() : null;
    this.#player.mode = 'host';
    this.#player.playerId = HOST_PLAYER;
    this.#player.players = {};
    this.#forecast = this.#player.ahead;
    this.#muse = {
      offer: this.#player.offer,
      memory: this.#player.memory,
      asOf: this.#player.museBar,
      lastPlayed: this.#player.lastPlayed,
      log: this.#player.museLog,
      dropped: this.#player.dropped,
      players: {},
    };
    this.#name(HOST_PLAYER, (restore?.player ?? player).trim() || 'the host');
    if (restore) {
      const now = this.#wallNow();
      this.#roster = restore.roster.map((m) => ({ ...m, link: null, awaySince: now }));
      this.#player.players = {
        ...restore.players,
        [HOST_PLAYER]: this.#player.players[HOST_PLAYER]!,
      };
      this.#muse = { ...this.#muse, players: this.#player.players };
      this.#player.restore(restore);
    }
    this.#player.hosting = this.#hosting();
    this.#player.session = this.session;
    this.#sweep = setInterval(() => this.#dropSilent(), 1000);
    this.persist();
    this.link++;
    this.bridged?.changed();
  }

  /**
   * Admit clients by a code from now on, a fresh one each time it is asked
   * (#461), or let anyone who finds the session join again. Who is seated
   * stays seated either way.
   */
  admitByCode(on: boolean) {
    this.code = on ? this.#draw() : null;
    this.persist();
  }

  /**
   * Seat a client as another role (#567): from now on what it sends is
   * taken or dropped as that role says, its token brings it back as that,
   * and it is told, if its link is up (`role`, protocol 17).
   */
  cast(id: string, role: Role) {
    const member = this.#roster.find((m) => m.id === id);
    if (!member || member.role === role) return;
    this.#seat(recast(this.#roster, id, role));
    if (member.link !== null) this.#send({ kind: 'role', role }, member.link);
    this.#say(castLine(this.#bar(), this.#hostName(), member.name, role));
  }

  /** Say a line of the session's log: kept here, and told to every client (`event`). */
  #say(line: SessionEvent) {
    this.log = said(this.log, line);
    this.#send({ kind: 'event', ...line });
  }

  /** The bar the band plays now, or null while it is stopped: what a player's line is about. */
  #bar(): number | null {
    return this.#player.status === 'playing' ? (this.#player.hud.bar?.bar ?? null) : null;
  }

  #hostName(): string {
    return this.#player.players[HOST_PLAYER] ?? 'the host';
  }

  /**
   * The composer's line for each section it planned that none has been said
   * for, once it is the next: within a section of the bar the band plays, so
   * the log says sections in the order they come, not all the forecast holds.
   */
  #composed(bars: readonly ForecastBar[]) {
    const near = (this.#player.hud.bar?.bar ?? 0) + SECTION_BARS;
    // The bars ahead start at the first of the section heard, so a section's first bar here is its start.
    for (const { bar, plan } of bars) {
      if (plan.section.index <= this.#composedUpTo || bar > near) continue;
      this.#composedUpTo = plan.section.index;
      this.#say(composedLine(bar, plan.section.type, plan.key, plan.meter));
    }
  }

  /** The Muse's lines for each bar she read that none has been said for. */
  #mused(muse: MuseState) {
    for (const output of muse.log) {
      if (output.bar <= this.#musedUpTo) continue;
      this.#musedUpTo = output.bar;
      for (const line of museLines(output, muse.players, this.#offered)) this.#say(line);
      if (output.offer) this.#offered = { source: output.offer.source, bar: output.offer.bar };
    }
  }

  /** The session is closed on purpose: its clients hear it, and nothing is kept to come back to. */
  close() {
    this.#link?.send({ kind: 'closed' });
    this.#keep?.clear();
    this.#shutdown();
  }

  /** Save what a reload needs, where it is kept: on every change, and as the page goes. */
  persist() {
    const link = this.#link;
    if (!this.#keep || !link || this.session === null) return;
    this.#keep.save({
      version: 1,
      savedAt: this.#epoch(),
      session: this.session,
      lobby: this.#lobbyUrl,
      reclaim: link.reclaim,
      player: this.#player.players[HOST_PLAYER] ?? '',
      roster: this.#roster.map(({ id, name, token, role }) => ({ id, name, token, role })),
      players: this.#player.players,
      // Its bpm counted in the meter asked for, which a reloaded host opens in (#367).
      track: this.#player.trackCountedIn(this.#player.meter),
      wish: this.#player.wish,
      tempoNudge: this.#player.tempoNudge,
      meter: this.#player.meter,
      swing: this.#player.swing,
      ...(this.#player.station ? { station: this.#player.station } : {}),
      code: this.code,
    });
  }

  #shutdown() {
    this.#link?.close();
    this.#link = null;
    if (this.#sweep) clearInterval(this.#sweep);
    this.#sweep = null;
    this.#player.hosting = null;
    this.#player.session = null;
    this.#player.playerId = null;
    this.#player.players = {};
    this.#player.mode = 'solo';
    this.session = null;
    this.code = null;
    this.guests = [];
    this.log = [];
    this.lacked = {};
    this.#roster = [];
    this.#ledger = {};
    this.#wrongCodes = [];
    this.#lastHeard = {};
    this.#bridged(NO_BRIDGES);
  }

  #seat(roster: Roster) {
    this.#roster = roster;
    // A seat gone leaves its bridges; one away or listening withdraws its offers.
    this.#bridged(seatedBridges(this.#bridges, roster));
    this.#ledger = ledgerOf(
      this.#ledger,
      roster.map((m) => m.id),
    );
    this.guests = present(roster).map(({ id, name, role }) => ({ id, name, role }));
    this.persist();
  }

  #send(message: HostMessage, to?: string) {
    this.#link?.send(message, to);
  }

  /** The ledger as it stands now: where its listing changed, told to every client and to the deck. */
  #bridged(ledger: BridgeLedger) {
    this.#bridges = ledger;
    const now = listed(ledger);
    if (JSON.stringify(now) === JSON.stringify(this.bridges)) return;
    this.bridges = now;
    this.#send({ kind: 'bridges', bridges: now });
    this.bridged?.changed();
  }

  /** A window of a bridge `from` offers, to each seat that took it: a client by its link, the host's own player by its deck. */
  #relay(from: string, midi: ClientMessage & { kind: 'midi' }) {
    const relayed = relay(this.#bridges, from, midi);
    if (!relayed) return;
    for (const seat of relayed.to) {
      if (seat === HOST_PLAYER) this.bridged?.midi(relayed.message.id, relayed.message.messages);
      else {
        const link = this.#roster.find((m) => m.id === seat)?.link;
        if (link) this.#send(relayed.message, link);
      }
    }
  }

  /** Whether bridges travel: while the session is open. */
  get carries(): boolean {
    return this.session !== null;
  }

  /** The host offers as any player does. */
  get offers(): boolean {
    return this.carries;
  }

  mine(bridge: Bridge): boolean {
    return bridge.player === HOST_PLAYER;
  }

  offer(own: string, name: string | null) {
    if (this.carries) this.#bridged(offer(this.#bridges, HOST_PLAYER, own, name));
  }

  take(id: string) {
    if (this.carries) this.#bridged(take(this.#bridges, HOST_PLAYER, id));
  }

  untake(id: string) {
    if (this.carries) this.#bridged(untake(this.#bridges, HOST_PLAYER, id));
  }

  send(own: string, messages: readonly BridgeMidi[]) {
    if (this.carries) this.#relay(HOST_PLAYER, { kind: 'midi', id: own, messages });
  }

  /** The host's clock less this page's: its output's offset from the page, with no skew. */
  offset(): number | null {
    return hostOffsetOf(0, this.#clocks.heardOffset());
  }

  /** A bar's conduct, from the bar composed with where it starts, and the bar as the band composed it. */
  #conduct(sent: SentBar, composed: BandBar) {
    return conductOf(sent, foreseenOf(composed));
  }

  /**
   * A section's score: to every client alike where it carries no
   * fragment the seed library lacks, else to each seated client with a link,
   * with the fragments it lacks.
   */
  #score(score: HostScore) {
    if (score.filed.length === 0) return this.#send({ kind: 'score', ...scoreFor(score, []) });
    for (const member of this.#roster) {
      if (member.link === null) continue;
      const { fragments, ledger } = fragmentsLacked(this.#ledger, member.id, score.filed);
      this.#ledger = ledger;
      this.#send({ kind: 'score', ...scoreFor(score, fragments) }, member.link);
    }
  }

  #hosting(): Hosting {
    return {
      started: (song) => {
        // A song plans its sections from the first again, and the Muse starts afresh with it.
        this.#composedUpTo = -1;
        this.#musedUpTo = -1;
        this.#offered = null;
        this.#send({ kind: 'start', song });
      },
      stopped: () => this.#send({ kind: 'stop' }),
      finale: (bar) => this.#send({ kind: 'finale', bar }),
      section: (score) => this.#score(score),
      composed: (bars, composed) => {
        for (const [i, sent] of bars.entries())
          this.#send({ kind: 'conduct', ...this.#conduct(sent, composed[i]!) });
        this.#composed(this.#forecast);
      },
      decided: (bars) => {
        this.#send({ kind: 'forecast', forecast: forecastDelta(this.#forecast, bars) });
        this.#forecast = bars;
        if (this.#player.status === 'playing') this.#composed(bars);
      },
      track: (track, swing, tempoMeter) => {
        this.#send({ kind: 'track', track, swing, tempoMeter });
        this.persist();
      },
      meter: () => this.persist(),
      station: () => this.persist(),
      muse: (muse) => {
        this.#muse = muse;
        this.#send({ kind: 'muse', muse });
        this.#mused(muse);
      },
      said: (line) => this.#say(line),
    };
  }

  #hear(message: ClientMessage, from: string) {
    if (message.kind === 'join') return this.#admit(message, from);
    const member = memberAt(this.#roster, from);
    if (!member) return;
    this.#lastHeard[from] = this.#wallNow();
    // A listener, seated without the code of a session by code, reaches no Muse (#461), nor any player.
    if (dropsFrom(member.role, message.kind)) return;
    switch (message.kind) {
      case 'ping': {
        const heard = this.#clocks.heardOffset();
        this.#send({ kind: 'pong', sent: message.sent, host: this.#clocks.page(), heard }, from);
        return;
      }
      case 'judged':
      case 'played':
      case 'forget':
        return this.#contribute(message, member);
      case 'nudge':
        this.#player.nudgeFrom(message.target, message.by, this.#players());
        return this.#say(
          nudgedLine(this.#bar(), member.id, member.name, message.target, message.by),
        );
      case 'lacked':
        // Counted for a player and a listener alike: what a bar lacked says is the session's, not the Muse's.
        this.lacked = countLacked(this.lacked, member.id, message.why);
        return;
      case 'bridge':
        return this.#bridged(offer(this.#bridges, member.id, message.id, message.name));
      case 'take':
        return this.#bridged(take(this.#bridges, member.id, message.id));
      case 'untake':
        return this.#bridged(untake(this.#bridges, member.id, message.id));
      case 'midi':
        return this.#relay(member.id, message);
      case 'leave':
        this.#seat(leave(this.#roster, from));
        return this.#say(leftLine(this.#bar(), member.id, member.name));
      case 'lost':
        return this.#lose(from);
    }
  }

  /** The players present, the host's own among them, who weigh a nudge (`nudges.ts`). */
  #players(): number {
    return 1 + present(this.#roster).filter((m) => m.role === 'player').length;
  }

  /** What a seated player contributes reaches the host's Muse. */
  #contribute(
    message: ClientMessage & { kind: 'judged' | 'played' | 'forget' },
    member: { id: string; name: string },
  ) {
    switch (message.kind) {
      case 'judged': {
        // A client's source goes by the id of its link, which it can't choose.
        const judgement = {
          ...message.judgement,
          source: playerSource(member.id, message.judgement.source),
        };
        this.#player.judgedElsewhere([{ bar: message.bar, judgement }]);
        return;
      }
      case 'played':
        // Its Muse files a groove, or a bass line, under the name the player was seated by.
        return message.part === 'bass'
          ? this.#player.bassElsewhere(heardFrom(message, member.name, 'bass'))
          : this.#player.drumsElsewhere(heardFrom(message, member.name));
      case 'forget':
        return this.#player.forgetMotif();
    }
  }

  #admit(join: ClientMessage & { kind: 'join' }, from: string) {
    const admitted = admit(
      this.#roster,
      join,
      from,
      this.#mint(),
      this.#player.players[HOST_PLAYER] ?? '',
      this.code,
      wrongCodesWithin(this.#wrongCodes, this.#wallNow()).length >= WRONG_CODES.count,
    );
    if ('refusal' in admitted) {
      if (admitted.refusal === CODE_WRONG)
        this.#wrongCodes = [
          ...wrongCodesWithin(this.#wrongCodes, this.#wallNow()),
          this.#wallNow(),
        ];
      return this.#send({ kind: 'refused', reason: admitted.refusal }, from);
    }
    const { roster, member } = admitted;
    // A join whose token opened a seat comes back; any other is new.
    const back = this.#roster.some((m) => m.id === member.id);
    this.#name(member.id, member.name, false);
    this.#seat(roster);
    this.#lastHeard[from] = this.#wallNow();
    this.#send(this.#welcome(member), from);
    // Everyone else learns the new player's name, and everyone, the newcomer too, reads it joined.
    this.#send({ kind: 'muse', muse: this.#muse });
    this.#say(joinedLine(this.#bar(), member.id, member.name, member.role, back));
  }

  /**
   * A welcome (#553): the song with the conducts of the bars composed and not
   * yet played and the scores in force, the fragments those lock that the
   * client lacks, and the default band, which it never plays.
   */
  #welcome(member: { id: string; token: string; role: Role }): HostMessage {
    const hosted = this.#player.hosted;
    const scores = hosted?.scores ?? [];
    const lacked = fragmentsLacked(
      this.#ledger,
      member.id,
      scores.flatMap((s) => s.filed),
    );
    this.#ledger = lacked.ledger;
    return {
      kind: 'welcome',
      protocol: PROTOCOL,
      session: this.session ?? '',
      resume: member.token,
      song: hosted
        ? {
            ...hosted.song,
            conducts: hosted.bars.map((sent, i) => this.#conduct(sent, hosted.composed[i]!)),
            scores: scores.map((s) => scoreFor(s, [])),
          }
        : null,
      forecast: forecastDelta([], this.#forecast),
      muse: this.#muse,
      fragments: lacked.fragments,
      band: DEFAULT_BAND,
      ...(member.role === 'listener' ? { listening: true as const } : {}),
      events: tailOf(this.log),
      bridges: this.bridges,
    };
  }

  /**
   * Name a player: its sources read by this name on the host and every
   * client, kept after it leaves, so the log still says who played.
   */
  #name(id: string, name: string, tell = true) {
    this.#player.players = { ...this.#player.players, [id]: name };
    this.#muse = { ...this.#muse, players: this.#player.players };
    if (tell) this.#send({ kind: 'muse', muse: this.#muse });
  }

  /** A client's link is gone: its seat is kept for it to come back to. */
  #lose(link: string) {
    delete this.#lastHeard[link];
    const member = memberAt(this.#roster, link);
    this.#seat(lose(this.#roster, link, this.#wallNow()));
    if (member) this.#say(leftLine(this.#bar(), member.id, member.name, true));
  }

  #dropSilent() {
    const now = this.#wallNow();
    for (const [link, heard] of Object.entries(this.#lastHeard))
      if (now - heard > SILENT) this.#lose(link);
    const kept = expire(this.#roster, now);
    if (kept.length !== this.#roster.length) this.#seat(kept);
  }
}
