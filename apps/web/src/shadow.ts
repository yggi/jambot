/**
 * The band through cells (#399; the seam, #63; #358): one path, the band's
 * outputs playing what cells plays (#469).
 *
 * Each section is written as one cells text (`sectionAsCells`, E35's builder
 * in `@jambot/score`), compiled and played by cells' engine (`playSection`),
 * and its events are laid on the transport's clock in place of the band's.
 *
 * It has two halves (#711). The asking half (`ask`, from `asked`) is the
 * conductor's: it checks each bar the band composes and asks for the texts,
 * and lays nothing. The laying half (`follow`) is the player's: it lays the
 * bars a player's transport gives it, a client's or, alone and hosting, the
 * page's own player's, which plays the scores the asking half takes as a
 * client plays the scores its host tells (below).
 *
 * A section's bars are not all composed when it starts (the band composes
 * each a beat before it plays), so its text is written from the bars as the
 * band will compose them (a forecast run on the band's own decisions, as
 * `foresight` does), and each bar composed is checked against what its text
 * foresaw, a digest (`foreseenOf`). A section's text is built ahead, when the
 * band composes the middle bar of the section before (`ASKED_AT`), so
 * the work is done four bars before it is needed and never at the section's
 * edge, where the band composes and the radio walks (the spirit: time is
 * absolute). With the radio on the air the forecast reads the track as the
 * radio's walk will leave it (`envFrom`). A bar composed otherwise than
 * foreseen (a control moved, the Muse offered a motif, the song was asked to
 * end) has its section's text written again from it, at once: it is composed
 * a beat before it plays.
 *
 * The text is written, compiled and played where `SectionTexts` says, a
 * worker in the app (`section-texts.ts`, #406): the page forecasts the bars
 * and sends them, and the answer comes back between ticks, each bar then
 * holding what cells plays in it.
 *
 * Cells sounds the written layer at feel 0, and cells' default performer
 * plays the feel on top of each of its events (`performCells`, cells decision
 * 037: the text holds what is composed, the playing is the player's), the
 * feel contract's rule, from the same feel and draws as the band's own
 * notes.
 * An event whose text declares none of the feel's parts or drum roles is none
 * of the feel's, and plays as cells gives it (`asCellsGives`, feel v3, #506). Cells' events are laid by their place in the bar: an event `x`
 * steps into a bar as cells plays it (through the swing) is laid where the
 * transport laid that step, `x` less the step's start of a step's length
 * after it, so a tempo the transport glides carries cells' events with it,
 * as it carries its own; an event's end is laid as the transport lays the
 * band's (`laidClock`).
 *
 * A bar laid that cells states none of is a gap, counted with its reason
 * (`gaps`): a bar whose text is still on its way as its bar is laid (late,
 * `arrival`), a bar whose beats swing at a share that moves within it, a bar
 * cells said something of, and a bar no text was stated for. A gap plays what
 * the transport gave for the bar: the band's own notes, as it composed them,
 * on the page's own player, and nothing on a client, which has only the
 * scores (`scoreSource`). So a band alone or hosting plays on while a text is
 * written again, and cells' events take over at the step it is ready.
 * A note's level is composed within MIDI's 1 to 127 (`composedLevel`,
 * #433), so a text states every level the band plays on. That cells plays a
 * bar it states as the band would have is held by the tests (`shadow.test.ts`),
 * not counted as it plays.
 *
 * Each text taken is told as a score (`told`, `HostScore`, #446, #553), with
 * its section's type, each bar's energy and what it locks, which a host sends
 * its clients; and what it states of its bars goes to the page's own player
 * as it is taken (`stated`, #711): built and played as a client plays a score
 * (`stateSection`), so nothing is compiled twice, and its bars are `reading`
 * from when it is asked until then. A band alone or hosting asks for a
 * section's bars in runs that each hold one meter, swing, key and melodic
 * scale (`split`), so no bar a looper mixes from two keys, nor a swing that
 * glides, goes unstated, which would play silent on its
 * clients.
 *
 * A client asks for no text: it is given its host's scores (`givenScore`,
 * `from` `scored`), each read, compiled and played where its own would be
 * (`SectionTexts.score`), and what each states of its bars, as it is read and
 * once it has been, goes to the client's follower (`stated`), which lays a bar
 * only where its conduct carries the digest its score foresaw (`scoreSource`
 * in `@jambot/session`). So a bar laid there is the score's, and plays cells'
 * events alone, its performer's feel on them.
 */

import {
  type BandBar,
  type DoughNote,
  type LateEvent,
  SECTION_BARS,
  SHARE,
  type ScheduledStep,
  type SongClock,
  type SwingTrack,
  type TimedEvent,
  type TransportCarried,
  type TransportEnv,
  type TransportOutput,
  band,
  soundsAt,
  bandEnvAt,
  clockOf,
  clockOfTransport,
  laidClock,
  sectionAt,
  sectionBars,
  tempoMap,
  valueIn,
  withMeter,
} from '@jambot/engine';
import {
  type Guide,
  type HeardChord,
  type Outline,
  type PlayedBar,
  asCellsGives,
  levelSwings,
  performCells,
  sectionRuns,
} from '@jambot/score';
import {
  type HostScore,
  type StatedBar as ScoreStatement,
  hostScoreOf,
  scoreFor,
  scoresInForce,
  statedBars,
} from '@jambot/session';
import {
  type GivenScore,
  type SectionStated,
  type SectionTexts,
  foreseenOf,
  inlineTexts,
} from './section-texts.ts';

/** Where a song's texts come from: asked for from the band's own bars (alone or hosting), or given by a host as scores (a client, `scored`, #553). */
export type TextsFrom = 'asked' | 'scored';

/** How many cost samples the readout keeps, the latest. */
const SAMPLES_KEPT = 5000;

/**
 * The bar of a section, by its place, at which the band composing it asks for the next section's text: the middle one
 * of an 8-bar section, and as early in a longer one (#777).
 */
export const ASKED_AT = SECTION_BARS / 2;

/** A cost's spread over its samples, in milliseconds. */
export interface Spread {
  readonly count: number;
  readonly p50: number;
  readonly p95: number;
  readonly max: number;
}

/** How the band played through cells, over every song since the page opened: the dev readout (`window.jambot.shadow`). */
export interface ShadowReadout {
  /** Where the latest song's texts came from. */
  readonly from: TextsFrom;
  /**
   * The section texts built and played: ahead, at a bar with none, or again at a bar composed otherwise than foreseen;
   * on a client, the scores a host gave as it took them (`given`) and with its welcome (`joined`, #446, #553).
   * And those told, which a host sends its clients as scores.
   */
  readonly texts: {
    readonly ahead: number;
    readonly fresh: number;
    readonly again: number;
    readonly given: number;
    readonly joined: number;
    readonly told: number;
  };
  /** The size of each score told, as its message goes on the wire with every fragment it files: bytes of JSON (#446, #553). */
  readonly wire: Spread;
  /** What cells cannot say yet, by reason: the bars laid without cells, and the transport's events played for them. */
  readonly gaps: Readonly<Record<string, { readonly bars: number; readonly events: number }>>;
  /** Anything the band through cells threw: the tick then plays what the transport gave. */
  readonly errors: readonly string[];
  /** The events played from cells, and the band's own in a gap, none on a client. */
  readonly played: { readonly cells: number; readonly band: number };
  /**
   * In ms: writing a text, compiling it, the two together, and playing it, where the job runs (a worker, `section-texts.ts`);
   * on the page's thread, the forecast, and for each text the page's own work, asking for it and taking the answer (`main`, the bound of #406: 2 ms at the 95th percentile).
   */
  readonly cost: {
    readonly build: Spread;
    readonly compile: Spread;
    readonly buildCompile: Spread;
    readonly play: Spread;
    readonly forecast: Spread;
    readonly main: Spread;
  };
  /**
   * When each text arrived: the least time, in seconds, between a text's answer and its first bar playing, by how it was asked
   * (none where no text was); and the steps laid while their bar's text was on its way (the bound of #406: none).
   */
  readonly arrival: {
    readonly least: {
      readonly ahead: number | null;
      readonly fresh: number | null;
      readonly again: number | null;
      readonly given: number | null;
    };
    readonly late: number;
  };
  /** The latest text built. */
  readonly text: string;
}

/** What one tick of a player's transport gives the shadow: a client's, or the page's own player's (#711), the bars as their scores frame them. */
export interface FollowTick {
  /** The transport's environment on this tick, which it laid the steps with. */
  readonly env: TransportEnv;
  readonly carried: TransportCarried<unknown>;
  readonly output: TransportOutput;
  /** The clock now: nothing laid before it plays. */
  readonly now: number;
}

/** What one tick of the transport gives the shadow. */
export interface ShadowTick {
  /** The transport's environment on this tick, which it laid the steps with. */
  readonly env: TransportEnv;
  /** The environment from now on, where the tick changed it (the radio's walk): what the bars still to come read. */
  readonly next?: TransportEnv;
  /** The transport's state after it. */
  readonly carried: TransportCarried;
  readonly output: TransportOutput;
  /** The clock now: nothing laid before it plays. */
  readonly now: number;
  /** The environment the band will read from a section's first bar on: the radio's walk to come, if on the air. */
  readonly envFrom?: (bar: number) => TransportEnv;
}

/** What cells plays in one bar, from the latest text that states it. */
/** A note of the click member as a tick lays it: its step from the song's start, when it sounds, its pitch and velocity. */
export interface ShadowClick {
  readonly step: number;
  readonly seconds: number;
  readonly note: number;
  readonly velocity: number;
  /** How long it is held, in seconds. */
  readonly duration: number;
  /** Whether it starts its bar. */
  readonly downbeat: boolean;
}

/** A note of a guide as a tick lays it (#784): the guide's id, its step from the song's start, when it sounds, its pitch, velocity and length. */
export interface ShadowGuideNote {
  readonly guide: string;
  readonly step: number;
  readonly seconds: number;
  readonly note: number;
  readonly velocity: number;
  /** How long it is held, in seconds. */
  readonly duration: number;
}

/** The click a tick laid: its notes, and the steps whose bars cells states. */
export interface ShadowClicks {
  readonly stated: ReadonlySet<number>;
  readonly notes: readonly ShadowClick[];
}

interface StatedBar {
  readonly bar: number;
  /** The ask whose answer it is, and how it came. */
  readonly ask: number;
  readonly asked: Asked;
  /** What the bar was foreseen as when the text was written, a digest: what a bar composed is checked against. */
  readonly foreseen: string;
  readonly played: PlayedBar | null;
  /** The chords cells plays of the harmony in the bar, as it sounds them: what a client folds (#553). */
  readonly chords: readonly HeardChord[];
  /** Why cells states nothing for the bar. */
  readonly gap: string | null;
}

/**
 * Whether a bar's beats all swing at one share: its section's, where the
 * repository gave it, or the swing track's where that holds over the bar;
 * or whether its share moves nothing, an 8n swing in a meter whose pulses
 * are all 3 eighths (`levelSwings`, #438).
 */
export function swingHolds(bar: BandBar, track: SwingTrack, from: number, to: number): boolean {
  if (!levelSwings(bar.meter, bar.swing.level)) return true;
  if (bar.plan.share !== undefined && bar.plan.share !== null) return true;
  const { share } = track;
  if (share.from === share.to || share.start + share.length <= from || share.start >= to)
    return valueIn(SHARE, share, from) === bar.swing.share;
  return false;
}

/**
 * The bars `from` to `to` as the band will compose them, as `foresight`
 * runs them: those composed already, then the band's own composition run
 * forward, each bar reading the environment `envAt` gives for it, with the
 * motif on offer now.
 */
export function forecastBars(
  envAt: (bar: number) => TransportEnv,
  carried: TransportCarried,
  from: number,
  to: number,
): BandBar[] {
  const bars = carried.bars.filter((b) => b.bar >= from && b.bar <= to);
  const offer = carried.listening.muse.offer;
  let meters = carried.meters;
  let source = carried.source;
  for (let bar = carried.nextBar; bar <= to; bar++) {
    const made = band.advance(bandEnvAt(envAt(bar), bar, offer, clockOf(meters)), source, null);
    source = made.carried;
    meters = withMeter(meters, bar, made.output.meter);
    if (bar >= from) bars.push(made.output);
  }
  return bars;
}

/** Samples' spread: how many, their median, 95th percentile and most. */
export const spread = (samples: readonly number[]): Spread => {
  if (samples.length === 0) return { count: 0, p50: 0, p95: 0, max: 0 };
  const sorted = [...samples].sort((a, b) => a - b);
  const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)]!;
  return { count: sorted.length, p50: at(0.5), p95: at(0.95), max: sorted.at(-1)! };
};

/** The cost's samples, in ms, by what was timed. */
type Cost = Record<'build' | 'compile' | 'buildCompile' | 'play' | 'forecast' | 'main', number[]>;
const noCost = (): Cost => ({
  build: [],
  compile: [],
  buildCompile: [],
  play: [],
  forecast: [],
  main: [],
});

/**
 * How a text came: asked for ahead, at a bar with none, or again at a bar composed otherwise than foreseen;
 * or given by a host as a score, as it took it, or with its welcome (#446, #553).
 */
type Asked = 'ahead' | 'fresh' | 'again' | 'given' | 'joined';

/**
 * A text asked for and not yet answered: how, its bars, as forecast where asked, where it starts, and the page's
 * time asking.
 */
interface Pending {
  readonly asked: Asked;
  readonly bars: readonly number[];
  readonly forecast: readonly BandBar[];
  readonly textStart: number;
  main: number | null;
  /** The score it reads, a score a host gave (#553). */
  readonly score?: GivenScore['score'];
}

/** The reason a step is laid without cells: its bar's text is still on its way. */
export const ON_ITS_WAY = 'the text was on its way when its bar was laid (late)';

/** The reason a client's step is laid without cells where it joined: the score that states its bar came with the welcome (#446). */
const JOINING = 'the text came with the welcome and was on its way when its bar was laid (joined)';

/**
 * How many scores told a host keeps for a client's welcome: those of the section playing and the next, and more, twice
 * eight, as a section stated in runs is told as more than one (`split`).
 */
const SCORES_KEPT_TOLD = 16;

/** How many scores taken are kept for the Cells view: the section heard and those built ahead of it. */
const SCORES_KEPT = 4;

/** A section's score as the Cells view reads it: its text and cells' outline of it (#642). */
export interface Score {
  readonly text: string;
  readonly outline: Outline;
}

/** A swing track that holds straight, for an environment with none. */
const STILL: SwingTrack = {
  level: '16n',
  share: { from: 0.5, to: 0.5, start: 0, length: 0, slope: 0, brake: 0 },
};

export class Shadow {
  #clock: () => number;
  #bars = new Map<number, StatedBar>();
  /** The bars the band composed lately, by bar: what a step laid plays from. */
  #composedBars = new Map<number, BandBar>();
  /** The gap each bar lately laid in one was counted in, by bar: a bar counts once a reason. */
  #gapped = new Map<number, string>();
  #counted = { ahead: 0, fresh: 0, again: 0, given: 0, joined: 0, told: 0 };
  #from: TextsFrom = 'asked';
  /** What each bar composed lately was built from, as a digest (`foreseenOf`): what the text that states it must have foreseen. */
  #digests = new Map<number, string>();
  /** The scores told lately, latest last: a client's welcome gives those in force for the bars not yet played (#553). */
  #scored: HostScore[] = [];
  #wire: number[] = [];
  /** Hears each text the band's own bars state as it is taken, as a score, which a host sends its clients (#446, #553). */
  told: ((score: HostScore) => void) | null = null;
  /**
   * Hears what each score states of its bars, for each bar it is still the latest for: one a host gave (#553), or one
   * this page's band took (#711), that it is being read as it is given or asked, and what it states once read. What a
   * client's follower, or the page's own player, lays by.
   */
  stated: ((bars: readonly ScoreStatement[]) => void) | null = null;
  /**
   * Whether the bars asked for as one text are asked for in runs, split where the key, the meter, the swing or the
   * melodic scale moves (`sectionRuns`), each run a text of its own, since a bar no score states plays silent on a
   * client (#553, #626). Off, which only a test sets to show it firing, a section
   * whose bars part on any of them is unstated (a looper over two plans whose keys part, #648).
   */
  split = true;
  #played = { cells: 0, band: 0 };
  #gaps: Record<string, { bars: number; events: number }> = {};
  #errors: string[] = [];
  #cost = noCost();
  #text = '';
  /** The scores taken lately with their outlines, latest last, each with the bars it states: what the Cells view shows (#642). */
  #scores: { readonly bar: number; readonly bars: number; readonly score: Score }[] = [];
  #texts: SectionTexts;
  /** The latest ask for each bar, by bar, and the asks not yet answered, by ask. */
  #asked = new Map<number, number>();
  #pending = new Map<number, Pending>();
  #nextAsk = 1;
  /** The latest tick: the page's clock and the transport's then, what an answer between ticks is timed by. */
  #lastTick: { page: number; tick: FollowTick } | null = null;
  #least: {
    ahead: number | null;
    fresh: number | null;
    again: number | null;
    given: number | null;
  } = {
    ahead: null,
    fresh: null,
    again: null,
    given: null,
  };
  #late = 0;

  /**
   * The click the latest tick laid (#765): the click member's notes where cells states the bar, each at the moment it
   * sounds on the transport's clock, and the steps of those bars, which the metronome clicks from the score; a step
   * of a gap is none of them, and clicked from the grid as before.
   */
  clicks: ShadowClicks = { stated: new Set(), notes: [] };

  /**
   * The guides this page passes its band (#784), asked for each score it reads: a guide turned on or off plays from the
   * next score read. Never in a score it tells.
   */
  guides: () => readonly Guide[] = () => [];

  /** The guides' notes the latest tick laid, where cells states the bar, each at the moment it sounds. */
  guideNotes: readonly ShadowGuideNote[] = [];

  /**
   * `clock` is the page's, in milliseconds, which the cost is timed on;
   * `texts` builds, compiles and plays each section's text: a worker in
   * the app, on this thread where none is given.
   */
  constructor(clock: () => number, texts: SectionTexts = inlineTexts()) {
    this.#clock = clock;
    this.#texts = texts;
  }

  /**
   * Start where the texts are built ahead of the song, so its first text finds it warm: a session's, whose clients
   * read each score only once its host has built it, and have the same count-in for both.
   */
  prepare() {
    this.#texts.begin();
  }

  /**
   * A song starts: what was stated for the last is forgotten, and what was
   * counted is kept, since the page opened; where its texts are built starts,
   * where nothing has yet (`prepare`), warming while the band counts in.
   */
  reset(from: TextsFrom = 'asked') {
    this.#from = from;
    this.#bars.clear();
    this.#composedBars.clear();
    this.#digests.clear();
    this.#gapped.clear();
    this.#asked.clear();
    this.#pending.clear();
    this.#scored = [];
    this.#scores = [];
    this.#lastTick = null;
    this.#texts.begin();
  }

  /** The song ended: no text asked for it is answered. */
  end() {
    this.#pending.clear();
    this.#texts.end();
  }

  get readout(): ShadowReadout {
    return {
      from: this.#from,
      texts: { ...this.#counted },
      wire: spread(this.#wire),
      gaps: structuredClone(this.#gaps),
      errors: [...this.#errors],
      played: { ...this.#played },
      cost: {
        build: spread(this.#cost.build),
        compile: spread(this.#cost.compile),
        buildCompile: spread(this.#cost.buildCompile),
        play: spread(this.#cost.play),
        forecast: spread(this.#cost.forecast),
        main: spread(this.#cost.main),
      },
      arrival: { least: { ...this.#least }, late: this.#late },
      text: this.#text,
    };
  }

  /**
   * One tick of the conductor's transport (#711): each bar it composed checked against what its score foresaw, its
   * section's score asked again where it wasn't, and the next section's asked ahead; nothing laid, since the page's
   * own player lays the scores told (`follow`). What each bar composed was built from, as a digest, in order: what its
   * conduct carries; null for a bar whose digest threw.
   */
  ask(tick: ShadowTick): (string | null)[] {
    this.#lastTick = { page: this.#clock(), tick };
    return tick.output.composed.map((bar) => {
      try {
        return this.#composed(bar, tick);
      } catch (error) {
        if (this.#errors.length < 20) this.#errors.push(String(error));
        return null;
      }
    });
  }

  /**
   * One tick of a player's transport: the bars it gave, as their scores frame them (#553, #711), then the steps laid.
   * Its output as the outputs play it: cells' events where a score states the bar, what the transport gave in a gap,
   * and those dropped late of each (#462).
   */
  follow(tick: FollowTick): TransportOutput {
    this.#lastTick = { page: this.#clock(), tick };
    try {
      for (const bar of tick.output.composed) this.#framed(bar);
      const { played, late } = this.#laid(tick);
      return { ...tick.output, events: played, lateEvents: late };
    } catch (error) {
      if (this.#errors.length < 20) this.#errors.push(String(error));
      return tick.output;
    }
  }

  /**
   * A score a host gave (#553), as it took it or with its welcome (`joined`), with the fragments the session sent that
   * it locks: read, compiled and played where this page's texts are, each bar it states then holding what cells plays
   * in it, and what it states of each said (`stated`).
   */
  givenScore(given: GivenScore, joined = false) {
    if (this.#from !== 'scored') return;
    const asked = joined ? 'joined' : 'given';
    this.#counted[asked]++;
    const { score } = given;
    const bars = score.foreseen.map((_, i) => score.bar + i);
    this.stated?.(statedBars(score, 'reading'));
    this.#ask({ asked, bars, forecast: [], textStart: score.step, main: null, score }, (answer) =>
      this.#texts.score(given, answer, this.guides()),
    );
  }

  /** The chords cells plays in a bar, as the latest text or score that states it sounds them; none where none does. */
  chordsAt(bar: number): readonly HeardChord[] {
    return this.#bars.get(bar)?.chords ?? [];
  }

  /** The score of the section that states `bar`, and its outline, the latest taken; none where none is (#642). */
  scoreAt(bar: number): Score | null {
    return this.#scores.findLast((s) => bar >= s.bar && bar < s.bar + s.bars)?.score ?? null;
  }

  /**
   * The score of the section after the one that states `bar`, the soonest built ahead, and its outline; none where none
   * is built yet (#642's Next §).
   */
  scoreAfter(bar: number): Score | null {
    const at = this.#scores.findLast((s) => bar >= s.bar && bar < s.bar + s.bars);
    const from = at ? at.bar + at.bars : bar + 1;
    return (
      this.#scores.filter((s) => s.bar >= from).sort((a, b) => a.bar - b.bar)[0]?.score ?? null
    );
  }

  /** The scores told in force from `bar` on, in the order told: what a client's welcome gives (#446, #553). */
  scoredFrom(bar: number): readonly HostScore[] {
    return scoresInForce(this.#scored, bar);
  }

  /** A step of a bar laid in a gap: its band's events counted under the reason, and the bar the first time it is laid for it. */
  #gapIn(bar: number, reason: string, events: number) {
    const gap = (this.#gaps[reason] ??= { bars: 0, events: 0 });
    gap.events += events;
    if (this.#gapped.get(bar) === reason) return;
    gap.bars++;
    this.#gapped.set(bar, reason);
    this.#gapped.delete(bar - 2 * SECTION_BARS);
  }

  #sample(kind: keyof Cost, ms: number) {
    const samples = this.#cost[kind];
    samples.push(ms);
    if (samples.length > SAMPLES_KEPT) samples.splice(0, samples.length - SAMPLES_KEPT);
  }

  /**
   * A bar composed: its text written again if it wasn't foreseen, and the next section's text built ahead at this
   * one's middle; what it was built from, as a digest.
   */
  #composed(
    bar: BandBar,
    { env: laidWith, next: env = laidWith, carried, envFrom }: ShadowTick,
  ): string {
    // (the section on the clock: a bar a loop plays again carries the plan, and its place, of the bar it repeats)
    const here = sectionAt(bar.plan.section, bar.bar);
    const last = here.start + here.bars - 1;
    const end = carried.finale.bar === null ? last : Math.min(last, carried.finale.bar);
    const digest = this.#keep(bar);
    const foreseen = this.#foreseen(bar.bar);
    if (foreseen === undefined || foreseen !== digest) {
      const asked = foreseen === undefined ? 'fresh' : 'again';
      this.#counted[asked]++;
      const ahead = this.#forecast(() => env, carried, bar.bar + 1, end);
      this.#state([bar, ...ahead], carried, asked);
    }
    if (bar.bar - here.start === ASKED_AT && !carried.finale.asked) {
      const first = last + 1;
      const walked = envFrom?.(first) ?? env;
      const envAt = (b: number) => (b > first ? walked : env);
      // (a section of 8 bars, else as many as its first bar's plan says, forecast again to its end, #777)
      const eight = this.#forecast(envAt, carried, first, first + SECTION_BARS - 1);
      const length = eight[0] ? sectionBars(eight[0].plan.section) : SECTION_BARS;
      const bars =
        length === SECTION_BARS ? eight : this.#forecast(envAt, carried, first, first + length - 1);
      this.#counted.ahead++;
      this.#state(bars, carried, 'ahead');
    }
    return digest;
  }

  /** A bar composed, kept for the steps laid from it, and what it was built from, as a digest. */
  #keep(bar: BandBar): string {
    const digest = foreseenOf(bar);
    this.#composedBars.set(bar.bar, bar);
    this.#composedBars.delete(bar.bar - 2 * SECTION_BARS);
    this.#digests.set(bar.bar, digest);
    this.#digests.delete(bar.bar - 2 * SECTION_BARS);
    return digest;
  }

  /**
   * A bar a player's transport gave, as its score frames it, kept for the steps laid from it: a bar a score states
   * (#553), a client's or the page's own player's (#711), is laid only where its conduct carries the score's digest, so
   * it is the score's as it is.
   */
  #framed(bar: BandBar) {
    this.#composedBars.set(bar.bar, bar);
    this.#composedBars.delete(bar.bar - 2 * SECTION_BARS);
  }

  #forecast(
    envAt: (bar: number) => TransportEnv,
    carried: TransportCarried,
    from: number,
    to: number,
  ) {
    if (from > to) return [];
    const t0 = this.#clock();
    const bars = forecastBars(envAt, carried, from, to);
    this.#sample('forecast', this.#clock() - t0);
    return bars;
  }

  /** What the latest text asked for a bar was built from: its answer's, or, still on its way, the bar as forecast; none where none was asked. */
  #foreseen(bar: number): string | undefined {
    const ask = this.#asked.get(bar);
    if (ask === undefined) return undefined;
    const stated = this.#bars.get(bar);
    if (stated?.ask === ask) return stated.foreseen;
    const forecast = this.#pending.get(ask)?.forecast.find((b) => b.bar === bar);
    return forecast && foreseenOf(forecast);
  }

  /**
   * Whether a bar holds the answer to the latest text asked for it, or given,
   * built from the bar as it was composed: a band's always is, as it asks
   * again for a bar composed otherwise than foreseen.
   */
  #current(bar: number): boolean {
    const ask = this.#asked.get(bar);
    const stated = this.#bars.get(bar);
    const digest = this.#digests.get(bar);
    return (
      ask !== undefined &&
      stated?.ask === ask &&
      (digest === undefined || stated.foreseen === digest)
    );
  }

  /** How a bar's latest text came, while it is on its way: still being built, or its bar composed otherwise than its answer foresaw. */
  #onItsWay(bar: number): Asked | null {
    const ask = this.#asked.get(bar);
    if (ask === undefined) return null;
    const pending = this.#pending.get(ask);
    if (pending) return pending.asked;
    const stated = this.#bars.get(bar);
    const digest = this.#digests.get(bar);
    return stated?.ask === ask && digest !== undefined && stated.foreseen !== digest
      ? stated.asked
      : null;
  }

  /**
   * Ask for bars as one text, or as a text a run where they are asked for in runs (`split`), compiled and played
   * through cells (`SectionTexts`), each bar then holding what it plays.
   */
  #state(bars: readonly BandBar[], carried: TransportCarried, asked: Asked) {
    const clock = clockOf(
      bars.reduce((meters, b) => withMeter(meters, b.bar, b.meter), carried.meters),
    );
    for (const run of this.split ? sectionRuns(bars, { tempo: 'first' }) : [bars]) {
      const pending: Pending = {
        asked,
        bars: run.map((b) => b.bar),
        forecast: run,
        textStart: clock.barStart(run[0]!.bar),
        main: null,
      };
      // (its bars are being read until the answer comes: a bar laid meanwhile plays the band's own notes, its digest unread)
      this.stated?.(run.map((b) => ({ bar: b.bar, foreseen: '', kind: 'reading' })));
      try {
        this.#ask(pending, (answer) => this.#texts.ask(run, answer, this.guides()));
      } catch (error) {
        // (an ask that throws is answered by no one: its bars play the band's own notes, and why is kept)
        const why = `its score could not be written: ${String(error)}`;
        this.stated?.(run.map((b) => ({ bar: b.bar, foreseen: '', kind: 'lacking', why })));
        throw error;
      }
    }
  }

  /** A text asked for, or given, timed on the page: its bars then wait for its answer. */
  #ask(pending: Pending, send: (answer: (stated: SectionStated) => void) => void) {
    const t0 = this.#clock();
    const ask = this.#nextAsk++;
    this.#pending.set(ask, pending);
    for (const b of pending.bars) this.#asked.set(b, ask);
    send((stated) => this.#answered(ask, stated));
    const main = this.#clock() - t0;
    // Answered before `ask` returned, on this thread: the whole of it was the page's work.
    if (this.#pending.has(ask)) pending.main = main;
    else this.#sample('main', main);
  }

  /** A text's answer: each bar it is still the latest for holds what cells plays in it. */
  #answered(ask: number, stated: SectionStated) {
    const pending = this.#pending.get(ask);
    if (!pending) return;
    const t0 = this.#clock();
    this.#pending.delete(ask);
    try {
      this.#take(ask, pending, stated);
    } catch (error) {
      if (this.#errors.length < 20) this.#errors.push(String(error));
    }
    const main = this.#clock() - t0;
    if (pending.main !== null) this.#sample('main', pending.main + main);
  }

  #take(ask: number, pending: Pending, stated: SectionStated) {
    this.#arrived(pending);
    const { bars, textStart, asked } = pending;
    if (stated.played) {
      this.#sample('build', stated.cost.build);
      this.#sample('compile', stated.cost.compile);
      this.#sample('buildCompile', stated.cost.build + stated.cost.compile);
      this.#sample('play', stated.cost.play);
    }
    if (stated.error !== null && this.#errors.length < 20) this.#errors.push(stated.error);
    if (stated.source) this.#text = stated.source;
    if (stated.source && stated.outline)
      this.#scores = [
        ...this.#scores.filter((s) => s.bar !== bars[0]),
        {
          bar: bars[0]!,
          bars: bars.length,
          score: { text: stated.source, outline: stated.outline },
        },
      ].slice(-SCORES_KEPT);
    const { played } = stated;
    let took = false;
    for (const [i, b] of bars.entries()) {
      if (this.#asked.get(b) !== ask) continue;
      took = true;
      const gap =
        stated.unstated ??
        (stated.error !== null || !played
          ? 'no text'
          : played.diagnostics.length > 0
            ? `cells said: ${played.diagnostics[0]}`
            : null);
      this.#bars.set(b, {
        bar: b,
        ask,
        asked,
        foreseen: stated.foreseen[i]!,
        played: played?.bars[i] ?? null,
        chords: played?.chords[i] ?? [],
        gap,
      });
    }
    if (took && pending.score) {
      const read = stated.read ?? { lacks: stated.error ?? 'its score was not read' };
      this.stated?.(statedBars(pending.score, read).filter((b) => this.#asked.get(b.bar) === ask));
    }
    const first = bars[0]!;
    if (took && this.#from === 'asked') {
      // Told, and what it states handed to the page's own player as it stands, nothing compiled again (#711).
      const score = this.#tell(first, textStart, stated, pending.forecast);
      const read = stated.read ?? { lacks: stated.error ?? 'its score was not read' };
      this.stated?.(statedBars(score, read).filter((b) => this.#asked.get(b.bar) === ask));
    }
    for (const key of this.#bars.keys()) if (key < first - 2 * SECTION_BARS) this.#bars.delete(key);
    for (const key of this.#asked.keys())
      if (key < first - 2 * SECTION_BARS) this.#asked.delete(key);
  }

  /**
   * A text the band's own `bars` state, taken: told as a score, as a host sends it (#446, #553), kept for a client's
   * welcome, and its size on the wire counted, with every fragment it files, as a client that lacks them all is sent it.
   */
  #tell(bar: number, step: number, stated: SectionStated, bars: readonly BandBar[]): HostScore {
    const { source: text, unstated, foreseen, cut, lock, filed } = stated;
    const score = hostScoreOf(bar, step, { text, unstated, lock, filed, foreseen, cut }, bars);
    this.#counted.told++;
    this.#scored = [...this.#scored, score].slice(-SCORES_KEPT_TOLD);
    const message = { kind: 'score', ...scoreFor(score, score.filed) };
    this.#wire.push(new TextEncoder().encode(JSON.stringify(message)).length);
    if (this.#wire.length > SAMPLES_KEPT) this.#wire.shift();
    this.told?.(score);
    return score;
  }

  /**
   * How long before its first bar plays a text arrived, on the transport's clock: now, or between the latest tick
   * and the next; on a client, a score a host gave as it took it (`given`), and not one with its welcome.
   */
  #arrived({ asked, textStart: start }: Pending) {
    const latest = this.#lastTick;
    if (asked === 'joined' || !latest || !latest.tick.carried) return;
    const { tick, page } = latest;
    const { env, carried } = tick;
    const now = tick.now + (this.#clock() - page) / 1000;
    if (start < carried.head.step) return;
    const plays = tempoMap(env.track, carried.head, env.tempoMeter).played(start);
    const least = this.#least[asked];
    this.#least[asked] = least === null ? plays - now : Math.min(least, plays - now);
  }

  /**
   * The steps laid on a tick, and the events to play, and to drop late:
   * cells' where cells plays the bar, the transport's in a gap, of the steps
   * laid and of those the clock passed whole (#462).
   */
  #laid({ env, carried, output, now }: FollowTick): {
    played: TimedEvent[];
    late: LateEvent[];
  } {
    const clock = clockOfTransport(carried);
    const played: TimedEvent[] = [];
    const late: LateEvent[] = [];
    const stated = new Set<number>();
    const clicks: ShadowClick[] = [];
    const guided: ShadowGuideNote[] = [];
    const theirsLate = (bar: number, inBar: number) =>
      output.lateEvents.filter((e) => e.bar === bar && e.event.step === inBar);
    for (const step of output.steps) {
      const bar = clock.barAt(step.step);
      const inBar = step.step - clock.barStart(bar);
      const composed = this.#composedBars.get(bar);
      const onItsWay = this.#onItsWay(bar);
      if (onItsWay !== null && onItsWay !== 'joined') this.#late++;
      const why = this.#bandsWhy(bar, onItsWay, clock, env);
      if (why !== null || !composed) {
        const theirs = output.events.filter((e) => e.bar === bar && e.event.step === inBar);
        this.#gapIn(bar, why ?? 'no bar', theirs.length);
        played.push(...theirs);
        late.push(...theirsLate(bar, inBar));
        this.#played.band += theirs.length;
        continue;
      }
      const mine = this.#cellsAt(
        this.#bars.get(bar)!,
        composed,
        step,
        inBar,
        carried,
        env,
        now,
        late,
      );
      played.push(...mine);
      this.#played.cells += mine.length;
      stated.add(step.step);
      for (const m of this.#bars.get(bar)!.played!.members)
        if (m.member === 'click' && Math.round(m.step) === inBar)
          clicks.push({
            step: step.step,
            seconds: soundsAt(step),
            note: m.note,
            velocity: m.velocity,
            duration: Math.max(m.length, 0.5) * step.length,
            downbeat: inBar === 0,
          });
      for (const g of this.#bars.get(bar)!.played!.guides)
        if (Math.round(g.step) === inBar)
          guided.push({
            guide: g.guide,
            step: step.step,
            seconds: soundsAt(step),
            note: g.note,
            velocity: g.velocity,
            duration: g.length * step.length,
          });
    }
    this.clicks = { stated, notes: clicks };
    this.guideNotes = guided;
    for (const step of output.passedSteps) {
      const bar = clock.barAt(step);
      const inBar = step - clock.barStart(bar);
      const composed = this.#composedBars.get(bar);
      if (this.#bandsWhy(bar, this.#onItsWay(bar), clock, env) !== null || !composed)
        late.push(...theirsLate(bar, inBar));
      else late.push(...this.#cellsIn(this.#bars.get(bar)!, composed, inBar));
    }
    return { played, late };
  }

  /** Why a bar plays the transport's events, not cells': null where cells states it. */
  #bandsWhy(bar: number, onItsWay: Asked | null, clock: SongClock, env: TransportEnv) {
    const stated = this.#current(bar) ? this.#bars.get(bar) : undefined;
    const composed = this.#composedBars.get(bar);
    return onItsWay
      ? onItsWay === 'joined'
        ? JOINING
        : ON_ITS_WAY
      : !stated
        ? 'no text'
        : (stated.gap ??
          (composed &&
          !swingHolds(composed, env.swing ?? STILL, clock.barStart(bar), clock.barStart(bar + 1))
            ? "the bar's swing moves within it: a text states one"
            : null));
  }

  /** Cells' notes whose onset falls in a step of a bar, each as the performer plays it. */
  #cellsIn(stated: StatedBar, bar: BandBar, inBar: number): LateEvent[] {
    const p = stated.played!;
    return p.notes.flatMap((_, j) =>
      Math.floor(p.onsets[j]! + 1e-9) === inBar
        ? [{ bar: bar.bar, event: this.#performed(p, bar, j) }]
        : [],
    );
  }

  /**
   * Cells' `j`th note in a bar, as the performer plays it: its velocity and length with the feel, cells' own rule; as
   * cells gives it where its text declares none of the feel's parts or roles (feel v3, #506).
   */
  #performed(p: NonNullable<StatedBar['played']>, bar: BandBar, j: number): DoughNote {
    const note = p.notes[j]!;
    const line = p.lines[j];
    const role = p.roles[j];
    const given = {
      step: Math.round(note.step),
      note: note.note,
      velocity: note.velocity,
      length: note.length,
    };
    return line === undefined
      ? asCellsGives(note.part, given)
      : performCells(bar, { ...given, part: line, ...(role !== undefined && { role }) });
  }

  /**
   * Cells' events whose onset falls in a step, laid where the transport laid
   * it, each as the performer plays it: its velocity and length with the
   * feel, and its end where the transport lays the band's (`laidClock`).
   */
  #cellsAt(
    stated: StatedBar,
    bar: BandBar,
    step: ScheduledStep,
    inBar: number,
    carried: TransportCarried<unknown>,
    env: TransportEnv,
    now: number,
    late: LateEvent[],
  ): TimedEvent[] {
    const p = stated.played!;
    const ends = laidClock(
      step,
      bar,
      carried.meters,
      env.swing ?? STILL,
      tempoMap(env.track, { step: step.step, seconds: step.seconds }, env.tempoMeter),
    );
    const out: TimedEvent[] = [];
    for (const j of p.notes.keys()) {
      const onset = p.onsets[j]!;
      if (Math.floor(onset + 1e-9) !== inBar) continue;
      const seconds = step.seconds + (onset - inBar) * step.length;
      const event = this.#performed(p, bar, j);
      if (seconds < now) {
        late.push({ bar: bar.bar, event });
        continue;
      }
      out.push({
        bar: bar.bar,
        seconds,
        duration: ends(step.step + event.length) - seconds,
        event,
      });
    }
    return out;
  }
}
