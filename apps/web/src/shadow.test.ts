// @vitest-environment node
import { resolveSeed } from '@yggi/cells';
import {
  type ComposerMode,
  presetMode,
  CLAVES_NOTE,
  DRUM_NOTES,
  type HeardNote,
  type LateEvent,
  LOOKAHEAD,
  METER_REPOSITORY,
  PRESETS,
  RHYTHM_REPOSITORY,
  SECTION_BARS,
  type BandBar,
  type TimedEvent,
  type TransportCarried,
  type TransportEnv,
  clockOfTransport,
  glideTo,
  holding,
  holdingSwing,
  rebeat,
  swingTo,
  transport,
  transportOver,
  type MeterSwing,
  presetSwing,
} from '@jambot/engine';
import {
  type HostScore,
  LACKED_AS,
  SAYS,
  type ScoreArrival,
  type ScoreFollowCarried,
  conductOf,
  scoreFor,
  scoreSource,
  type Station,
  onward,
  sentBars,
  tuneIn,
} from '@jambot/session';
import { frameOf } from '@jambot/score';
import { METERS, type MeterName } from '@jambot/theory';
import { describe, expect, it } from 'vitest';
import { conductRadio, radioStyle } from './conductor.ts';
import {
  type GivenScore,
  type SectionTexts,
  foreseenOf,
  inlineTexts,
  playScore,
  stateSection,
} from './section-texts.ts';
import { Shadow, type ShadowReadout } from './shadow.ts';

/** Within 1 ms: the bound on an onset. */
const ONSET_BOUND = 0.001;

const START = 1;
const TICK = 0.025;

/** What a run did: the shadow's readout, the band's events and the events played. */
interface Run {
  /** How many bars the player lacked and played silent, and why: the page's own (#711), or a client's (#553). */
  lacked?: Pick<ScoreFollowCarried, 'lacked' | 'silent' | 'said'>;
  /** The bars the band composed, and as the page's own player laid them from their scores (#711). */
  bars?: BandBar[];
  scored?: BandBar[];
  readout: ShadowReadout;
  band: TimedEvent[];
  played: TimedEvent[];
  /** What the outputs would have played and the clock passed: dropped late (#462). */
  late: LateEvent[];
}

/**
 * A client following the host of a run (#446, #553): how long the link takes each way, how long its own scores take to
 * read, compile and play (the host's texts' where none is said), and from which bar it joins, with the welcome's
 * scores and conducts.
 */
interface Following {
  readonly link: number;
  readonly delay?: number;
  readonly joins?: number;
  /** Where the client's page ticks nothing, on the clock, from and to, in seconds (#462). */
  readonly stall?: readonly [number, number];
}

/**
 * The band through its own transport, as the player runs it, with the
 * shadow beside it: a tick every 25 ms for `bars` bars; with a station, the
 * radio walks the track at each section's start as the player's does
 * (`#sectionLine`), and the shadow reads its walk to come (`envFrom`).
 * `control` may move a control at a tick: it returns the environment from
 * then on.
 */
function run({
  preset = PRESETS[0]!,
  swing = presetSwing(preset)!,
  mode = presetMode(preset)!,
  seed = 1,
  bars = 24,
  station = null,
  edit,
  unstated,
  control,
  meddle,
  finishAt,
  meter = '4/4',
  heard = [],
  repositories = false,
  delay,
  countIn = 0,
  follow,
}: {
  preset?: (typeof PRESETS)[number];
  /** The meter's swing held: the one the repository finds at the preset's point, unless a test moves the point off it. */
  swing?: MeterSwing;
  /** The mode wished for: the one the repository finds at the preset's point, unless a test moves the point off it. */
  mode?: ComposerMode;
  seed?: number;
  bars?: number;
  station?: Station | null;
  /** Changes each text before cells plays it: cells' events then differ from the band's. */
  edit?: (text: string) => string;
  /** Where set, each text answers that it states none of its bars, for this reason: every bar a gap. */
  unstated?: string;
  control?: (env: TransportEnv, carried: TransportCarried) => TransportEnv;
  meddle?: (events: readonly TimedEvent[]) => TimedEvent[];
  /** The bar composing which the song is asked to end on. */
  finishAt?: number;
  /** The meter asked for, which the song opens in, the track's bpm counting its beats. */
  meter?: MeterName;
  /** Notes a player plays, each arriving on the first tick that has laid its step. */
  heard?: readonly HeardNote[];
  /** Whether the composer asks cells' repositories for each section's meter and rhythm, as the app's does, the meter then asked for none. */
  repositories?: boolean;
  /** How long a text takes to arrive once asked, in seconds on the clock, as from a worker; none answers at once, on the thread that asks. */
  delay?: number;
  /** How long before the song's first step the transport starts ticking, in seconds: the count-in. */
  countIn?: number;
  /** A client following the host over a link. */
  follow?: Following;
}): Run & { client?: Run } {
  // The page's clock, in milliseconds: the run's, plus the real time since the run's was last set. A cost is timed
  // on it in real time, and a text's arrival, between two ticks, on the run's clock alone, whatever the machine's load:
  // so it is set again as each tick starts, as each answer arrives (`offPage`) and as each shadow ticks.
  let clock = 0;
  let wall = performance.now();
  const page = () => clock * 1000 + performance.now() - wall;
  const at = (seconds: number) => {
    clock = seconds;
    wall = performance.now();
  };
  const due: { at: number; deliver: () => void }[] = [];
  /**
   * A worker's job, done here on the test's thread, and its answer given as a worker's arrives: the page's clock set
   * back to the run's first, so the job's own time, which a worker spends off the page, isn't the page's. On a busy
   * machine that time came to some 90 ms, which read a text as arriving that much later (#551).
   */
  const offPage = <T>(job: () => T, answer: (done: T) => void) => {
    const done = job();
    at(clock);
    answer(done);
  };
  const state = (bars: Parameters<typeof stateSection>[0]) => {
    const stated = stateSection(bars, edit);
    return unstated === undefined ? stated : { ...stated, unstated };
  };
  const texts = (delay?: number): SectionTexts =>
    delay === undefined
      ? { ...inlineTexts(edit), ask: (bars, answer) => answer(state(bars)) }
      : {
          begin() {},
          end() {},
          ask(bars, answer) {
            // Copied as `postMessage` copies them, and stated where the worker would: off the page's time.
            const copy = structuredClone(bars);
            due.push({
              at: clock + delay,
              deliver: () => offPage(() => structuredClone(state(copy)), answer),
            });
          },
          score(given, answer) {
            const copy = structuredClone(given);
            due.push({
              at: clock + delay,
              deliver: () => offPage(() => structuredClone(playScore(copy)), answer),
            });
          },
        };
  const shadow = new Shadow(page, texts(delay));
  shadow.reset();
  // The page's own player (#711): the scores its band takes and the bars it conducts, on a transport of its own.
  const scoreFollower = transportOver(scoreSource);
  let own: TransportCarried<ScoreFollowCarried> | null = null;
  let arrivals: ScoreArrival[] = [];
  shadow.stated = (stated) => void arrivals.push(...stated.map((s) => ({ stated: s })));
  // The client: the host's conducts and scores over the link, on a transport of its own in the host's time (#553).
  const theirs = follow && new Shadow(page, texts(follow.delay ?? delay));
  theirs?.reset('scored');
  const client = { band: [] as TimedEvent[], played: [] as TimedEvent[], late: [] as LateEvent[] };
  let followed: TransportCarried<ScoreFollowCarried> | null = null;
  let inbox: ScoreArrival[] = [];
  if (theirs) theirs.stated = (stated) => void inbox.push(...stated.map((s) => ({ stated: s })));
  let ends: number | undefined;
  let joined = false;
  const send = (deliver: () => void) =>
    follow && due.push({ at: clock + follow.link, deliver: () => joined && deliver() });
  // A score as a client is given it: with every fragment it files, as one that lacks them all is sent them.
  const given = (score: HostScore): GivenScore => ({
    score: scoreFor(score, score.filed),
    fragments: score.filed,
  });
  shadow.told = (score) => send(() => theirs!.givenScore(structuredClone(given(score))));
  let env: TransportEnv = {
    seed,
    start: START,
    track: rebeat(holding({ ...preset.style, entropy: 0.3 }), METERS['4/4'], METERS[meter]),
    swing: holdingSwing(swing),
    wish: { tonic: null, mode, melodic: null },
    tempoMeter: METERS[meter],
    ...(repositories
      ? { repository: METER_REPOSITORY, rhythms: RHYTHM_REPOSITORY }
      : { meter: METERS[meter] }),
  };
  let radio = station;
  let nudge = 0;
  let carried: TransportCarried | null = null;
  const band: TimedEvent[] = [];
  const played: TimedEvent[] = [];
  const late: LateEvent[] = [];
  const composed: BandBar[] = [];
  const scored: BandBar[] = [];
  const walk = (on: Station, first: number, c: TransportCarried, from: TransportEnv) => {
    const walked = onward(on, radioStyle(from.track, nudge));
    const at = Math.max(c.head.step, clockOfTransport(c).barStart(first));
    return { walked, conducted: conductRadio(from.track, walked.style, at, nudge) };
  };
  const laid = new Set<number>();
  let waiting = [...heard];
  for (let now = START - countIn - TICK; ; now += TICK) {
    at(now);
    for (const d of due.filter((d) => d.at <= now)) {
      due.splice(due.indexOf(d), 1);
      d.deliver();
    }
    const laidWith = env;
    const finish = finishAt !== undefined && (carried?.nextBar ?? 0) >= finishAt;
    const arrived = waiting.filter((n) => laid.has(Math.floor(n.position)));
    waiting = waiting.filter((n) => !arrived.includes(n));
    const next = transport.advance(env, carried, {
      now,
      until: now + LOOKAHEAD,
      finish,
      heard: arrived,
    });
    carried = next.carried!;
    for (const step of next.output.steps) laid.add(step.step);
    if (follow && !joined && carried.nextBar > (follow.joins ?? 0)) {
      // A client joins: its welcome, the conducts of the bars not yet played and the scores in force for them.
      const c = carried;
      const sent = sentBars(c.bars, [], c.head, env.track, clockOfTransport(c), env.tempoMeter);
      const welcome = structuredClone({
        conducts: sent.map((bar, i) => conductOf(bar, foreseenOf(c.bars[i]!))),
        scores: shadow.scoredFrom(clockOfTransport(c).barAt(c.head.step)).map(given),
      });
      joined = true;
      send(() => {
        inbox.push(...welcome.conducts.map((conduct) => ({ conduct })));
        for (const score of welcome.scores) theirs!.givenScore(score, true);
      });
    }
    for (const { bar } of next.output.composed)
      if (radio && bar > 0 && bar % SECTION_BARS === 0) {
        const { walked, conducted } = walk(radio, bar, carried, env);
        radio = walked.station;
        nudge = conducted.nudge;
        env = { ...env, track: conducted.track };
      }
    if (control) env = control(env, carried);
    const c = carried;
    const output = meddle ? { ...next.output, events: meddle(next.output.events) } : next.output;
    band.push(...output.events);
    at(now);
    const digests = shadow.ask({
      env: laidWith,
      next: env,
      carried,
      output,
      now,
      envFrom: (first) =>
        radio ? { ...env, track: walk(radio, first, c, env).conducted.track } : env,
    });
    const conducted = sentBars(
      next.output.composed,
      next.output.steps,
      carried.head,
      laidWith.track,
      clockOfTransport(carried),
      laidWith.tempoMeter,
    );
    const conducts = conducted.map((bar, i) => conductOf(bar, digests[i]!));
    arrivals.push(...next.output.composed.map((composed) => ({ composed })));
    arrivals.push(...conducts.map((conduct) => ({ conduct })));
    if (follow && joined) {
      const finale = carried.finale.bar;
      send(() => {
        inbox.push(...structuredClone(conducts).map((conduct) => ({ conduct })));
        if (finale !== null) ends = finale;
      });
    }
    const mine = scoreFollower.advance(env, own, {
      now,
      until: now + LOOKAHEAD,
      arrived: arrivals,
      ends: carried.finale.bar ?? undefined,
    });
    arrivals = [];
    own = mine.carried;
    composed.push(...next.output.composed);
    scored.push(...mine.output.composed);
    const playing = shadow.follow({ env, carried: own!, output: mine.output, now });
    played.push(...playing.events);
    late.push(...playing.lateEvents);
    const stalled = follow?.stall && now >= follow.stall[0] && now < follow.stall[1];
    if (theirs && joined && !stalled) {
      const f = scoreFollower.advance(laidWith, followed, {
        now,
        until: now + LOOKAHEAD,
        arrived: inbox,
        ends,
      });
      inbox = [];
      followed = f.carried;
      client.band.push(...f.output.events);
      at(now);
      const playing = theirs.follow({ env: laidWith, carried: followed!, output: f.output, now });
      client.played.push(...playing.events);
      client.late.push(...playing.lateEvents);
    }
    if (carried.nextBar > bars + 1 || own!.finale.ended !== null) break;
  }
  return {
    lacked: own!.source,
    bars: composed,
    scored,
    readout: shadow.readout,
    band,
    played,
    late,
    ...(theirs && {
      client: { ...(followed && { lacked: followed.source }), readout: theirs.readout, ...client },
    }),
  };
}

/**
 * Every event the band's outputs play, against the band's own, which the band
 * composed and the transport laid beside cells' (the bound of #399 and #405): the same note on the same step, its onset within 1 ms, and its velocity and
 * sounding length the band's, its duration within a microsecond.
 * Given the bars as the band composed them and as their scores frame them (`felt`), the page's own player plays the
 * feel the score frames (#711, the owner's ruling (a) on #710): a bar framed otherwise than the band's is held to its
 * notes on their steps alone, and how many bars that is is given.
 */
function playsAsTheBand(
  band: readonly TimedEvent[],
  played: readonly TimedEvent[],
  felt?: Pick<Run, 'bars' | 'scored'>,
): number {
  const key = (e: TimedEvent) => `${e.bar} ${e.event.part} ${e.event.step} ${e.event.note}`;
  const sorted = (es: readonly TimedEvent[]) => [...es].sort((a, b) => (key(a) < key(b) ? -1 : 1));
  const [b, c] = [sorted(band), sorted(played)];
  expect(c.map(key)).toEqual(b.map(key));
  const framed = (bars: readonly BandBar[] | undefined, bar: number) =>
    JSON.stringify(frameOf(bars!.find((x) => x.bar === bar)!));
  const otherwise = new Set(
    felt
      ? [...new Set(c.map((e) => e.bar))].filter(
          (bar) => framed(felt.bars, bar) !== framed(felt.scored, bar),
        )
      : [],
  );
  for (const [i, e] of c.entries()) {
    const own = b[i]!;
    if (otherwise.has(e.bar)) continue;
    expect(Math.abs(e.seconds - own.seconds)).toBeLessThan(ONSET_BOUND);
    // (a found drum hit's level is the band's read as a whole velocity before the bar's energy drives it: a step at most)
    const rounding = e.event.part === 'drums' ? 1 : 0;
    expect(Math.abs(e.event.velocity - own.event.velocity)).toBeLessThanOrEqual(rounding);
    expect(Math.abs(e.event.gain - own.event.gain)).toBeLessThan(rounding / 127 + 1e-9);
    expect(e.event.length).toBeCloseTo(own.event.length, 9);
    expect(Math.abs(e.duration - own.duration)).toBeLessThan(1e-6);
  }
  return otherwise.size;
}

/** A motif a player plays in `bar`, on its steps 0, 4, 8 and 12, each at its own velocity: offered with accents, their mean's distance, from bar + 2 on. */
const motifIn = (bar: number, velocities = [110, 70, 95, 60]): HeardNote[] =>
  [69, 72, 76, 74].map((note, i) => ({
    note,
    velocity: velocities[i]!,
    source: 'the computer keys',
    position: 16 * bar + 4 * i,
    end: null,
  }));

describe('the band through cells (#399, #469)', () => {
  it.each(PRESETS.map((p) => [p.name, p] as const))(
    'plays %s held, 3 sections, as the band does: every note on its step, every onset within 1 ms',
    (_, preset) => {
      const { readout, band, played } = run({ preset });
      expect(readout.errors).toEqual([]);
      expect(readout.played.cells).toBeGreaterThan(24 * 4);
      expect(readout.gaps).toEqual({});
      playsAsTheBand(band, played);
      // Section 0 is written as the song starts, the rest ahead, at the middle of the section before; none again.
      expect(readout.texts).toEqual({ ahead: 3, fresh: 1, again: 0, given: 0, joined: 0, told: 4 });
    },
  );

  it.each(['Funk', 'Bossa nova'])(
    'plays %s held from cells’ repositories, 3 sections, as the band does: its clave on the claves (75), beside the rim on a step they share (cells v0.7.0)',
    (name) => {
      const preset = PRESETS.find((p) => p.name === name)!;
      const { readout, band, played } = run({ preset, repositories: true });
      const drums = (note: number) =>
        new Set(
          band
            .filter((e) => e.event.part === 'drums' && e.event.note === note)
            .map((e) => `${e.bar} ${e.event.step}`),
        );
      const claves = drums(CLAVES_NOTE);
      expect(claves.size).toBeGreaterThan(0);
      expect([...drums(DRUM_NOTES.rim)].some((at) => claves.has(at))).toBe(true);
      expect(readout.errors).toEqual([]);
      expect(readout.gaps).toEqual({});
      expect(readout.played.band).toBe(0);
      playsAsTheBand(band, played);
    },
  );

  // (#517: a preset is a point, its parts found there; Electro swing's drums strike the clap, 39, since #508)
  it.each([
    ['Electro swing', DRUM_NOTES.clap],
    ['Spooky', DRUM_NOTES.ride],
  ] as const)(
    'plays %s held from cells’ repositories, 3 sections, as the band does, every bar through cells, its own drum bar’s sound among the hits (%s)',
    (name, note) => {
      const preset = PRESETS.find((p) => p.name === name)!;
      const { readout, band, played } = run({ preset, repositories: true });
      expect(readout.errors).toEqual([]);
      expect(readout.gaps).toEqual({});
      expect(readout.played.band).toBe(0);
      expect(band.some((e) => e.event.part === 'drums' && e.event.note === note)).toBe(true);
      playsAsTheBand(band, played);
    },
  );

  it.each(['7/8', '6/8', '3/4', '5/4'] as const)(
    'plays Synth-pop held in %s, 3 sections, as the band does',
    (meter) => {
      const { readout, band, played } = run({ meter });
      expect(readout.errors).toEqual([]);
      expect(readout.gaps).toEqual({});
      expect(readout.texts.again).toBe(0);
      playsAsTheBand(band, played);
    },
  );

  it('follows the radio’s walk, a section at a time at entropy 0.3: the walk to come is in the forecast, and cells’ events ride the transport’s gliding tempo, each bar felt as its score frames it (#711)', () => {
    const walked = run({ station: tuneIn(7), bars: 40 });
    const { readout, band, played } = walked;
    expect(readout.errors).toEqual([]);
    expect(readout.texts.again).toBe(0);
    expect(walked.lacked).toMatchObject({ lacked: 0, silent: 0 });
    expect(played.length).toBeGreaterThan(40 * 4);
    // (the glide moves the style within a bar, which its score states as it stands where the bar starts)
    expect(playsAsTheBand(band, played, walked)).toBeGreaterThan(0);
  });

  it('writes a section again from a bar composed otherwise than foreseen: a control moved mid-section, and nothing differs', () => {
    let moved = false;
    const { readout, band, played } = run({
      control: (env, carried) => {
        if (moved || carried.nextBar !== 11) return env;
        moved = true;
        return {
          ...env,
          track: glideTo(env.track, { energy: 0.95, artic: 0.9 }, carried.head.step, 0),
        };
      },
    });
    expect(moved).toBe(true);
    expect(readout.texts.again).toBeGreaterThan(0);
    playsAsTheBand(band, played);
  });

  it('plays a swing that glides at the share each bar’s score states: a score a share, so no bar a gap, each bar felt and laid as its score frames it (#711)', () => {
    let moved = false;
    const swung = PRESETS.find((p) => presetSwing(p)!.share !== 0.5)!;
    const glided = run({
      control: (env, carried) => {
        if (moved || carried.nextBar !== 6) return env;
        moved = true;
        return {
          ...env,
          swing: swingTo(env.swing!, presetSwing(swung)!, carried.head.step, 8 * 16),
        };
      },
    });
    const { readout, band, played } = glided;
    expect(moved).toBe(true);
    expect(readout.errors).toEqual([]);
    expect(readout.gaps).toEqual({});
    expect(readout.played.band).toBe(0);
    expect(glided.lacked).toMatchObject({ lacked: 0, silent: 0 });
    // (every bar the share moves in is framed and laid at the share its score states, not as it glides within the bar)
    const sharesOf = (bars: readonly BandBar[]) => new Set(bars.map((b) => b.plan.share));
    expect(sharesOf(glided.scored!).size).toBeGreaterThan(2);
    // Before the glide and once it has settled, as the band plays; while the share moves, every note on its step.
    const gliding = (e: TimedEvent) => e.bar >= 5 && e.bar <= 15;
    playsAsTheBand(
      band.filter((e) => !gliding(e)),
      played.filter((e) => !gliding(e)),
    );
    const key = (e: TimedEvent) => `${e.bar} ${e.event.part} ${e.event.step} ${e.event.note}`;
    expect(played.filter(gliding).map(key).sort()).toEqual(band.filter(gliding).map(key).sort());
  });

  it.each(PRESETS.map((p) => [p.name, p] as const))(
    'plays %s through cells as the band plays it: the same notes on the same steps, each within 1 ms, with the performer’s feel, its velocities and sounding lengths the band’s own (#405)',
    (_, preset) => {
      const { readout, band, played } = run({ preset });
      expect(readout.played.band).toBe(0);
      expect(readout.played.cells).toBe(band.length);
      playsAsTheBand(band, played);
    },
  );

  it('plays a motif a player offers through cells as the band plays it, each note’s accent on the lead’s level (#405)', () => {
    const { readout, band, played } = run({ heard: motifIn(2), bars: 16 });
    expect(readout.errors).toEqual([]);
    expect(readout.gaps).toEqual({});
    const lead = band.filter((e) => e.event.part === 'lead' && e.event.accent !== undefined);
    expect(lead.length).toBeGreaterThan(8);
    playsAsTheBand(band, played);
  });

  it.each(PRESETS.filter((p) => presetSwing(p)!.share !== 0.5).map((p) => [p.name, p] as const))(
    'plays %s through cells as the band plays it while its swing’s level turns each section: each note’s end swings as the transport swings the band’s (#405)',
    (_, preset) => {
      const { readout, band, played } = run({
        preset: { ...preset, style: { ...preset.style, artic: 0 } },
        swing: presetSwing(preset)!,
        mode: presetMode(preset)!,
        bars: 40,
        control: (env, carried) =>
          carried.nextBar % SECTION_BARS === SECTION_BARS / 2
            ? {
                ...env,
                swing: swingTo(
                  env.swing!,
                  { level: (carried.nextBar / SECTION_BARS) % 2 < 1 ? '16n' : '8n' },
                  carried.head.step,
                  0,
                ),
              }
            : env,
      });
      expect(readout.errors).toEqual([]);
      playsAsTheBand(band, played);
    },
  );

  it('ends a note that runs into the next section, whose swing’s level turned, as the transport ends the band’s: by its own bar’s swing, past it too (#405, #501)', () => {
    let crossing = 0;
    const { readout, band, played } = run({
      // Stabs held long, past the bar's end (articulation 0.1).
      preset: (({ style, ...p }) => ({ ...p, style: { ...style, artic: 0.1 } }))(
        PRESETS.find((p) => p.name === 'Swing jazz')!,
      ),
      swing: presetSwing(PRESETS.find((p) => p.name === 'Swing jazz')!)!,
      mode: presetMode(PRESETS.find((p) => p.name === 'Swing jazz')!)!,
      seed: 2,
      meter: '3/4',
      bars: 32,
      control: (env, carried) =>
        carried.nextBar % SECTION_BARS === 3
          ? {
              ...env,
              swing: swingTo(
                env.swing!,
                { level: Math.floor(carried.nextBar / SECTION_BARS) % 2 ? '8n' : '16n' },
                carried.head.step,
                0,
              ),
            }
          : env,
    });
    for (const e of band) if (e.event.step + e.event.length > 12) crossing++;
    expect(crossing).toBeGreaterThan(0);
    expect(readout.errors).toEqual([]);
    playsAsTheBand(band, played);
  });

  it('plays a motif accented past MIDI’s 127 on the lead’s level through cells as the band plays it: the composer clamps the level before the feel, so the text states what is played (#433)', () => {
    // Accents 48, -19, 21 and -49 from their mean, 79: the first would land at 139 on the lead's level, and is composed at
    // 127; and 1 against a mean of 95.5, an accent of -94.5, below 1, composed at 1.
    for (const velocities of [
      [127, 60, 100, 30],
      [1, 127, 127, 127],
    ]) {
      const { readout, band, played } = run({
        heard: motifIn(2, velocities),
        bars: 16,
      });
      expect(readout.errors).toEqual([]);
      expect(readout.gaps).toEqual({});
      expect(readout.played.band).toBe(0);
      const lead = band.filter((e) => e.event.part === 'lead' && e.event.accent !== undefined);
      expect(lead.length).toBeGreaterThan(8);
      playsAsTheBand(band, played);
    }
  });

  it('plays the song’s last bar from its score, its last chord cut where the text ends: no gap, none of the band’s own (#711)', () => {
    const ended = run({ finishAt: 6, bars: 16 });
    const { readout, band, played } = ended;
    expect(readout.gaps).toEqual({});
    expect(readout.played.band).toBe(0);
    expect(readout.texts.again).toBe(1);
    expect(ended.lacked).toMatchObject({ lacked: 0, silent: 0 });
    const last = Math.max(...band.map((e) => e.bar));
    const inBar = (es: readonly TimedEvent[], bar: number) => es.filter((e) => e.bar === bar);
    expect(inBar(played, last).length).toBeGreaterThan(0);
    // Every bar before plays as the band does; in the last, every note the band starts there, its chord cut at the text's end.
    playsAsTheBand(
      band.filter((e) => e.bar < last),
      played.filter((e) => e.bar < last),
    );
    const key = (e: TimedEvent) => `${e.event.part} ${e.event.step} ${e.event.note}`;
    expect(inBar(played, last).map(key).sort()).toEqual(inBar(band, last).map(key).sort());
  });

  it('plays the band’s own notes wherever no score states a bar, each bar counted as a gap with the reason the score gives, never a bar of silence', () => {
    const { readout, band, played, lacked } = run({ unstated: 'a test states none', bars: 16 });
    expect(played.length).toBeGreaterThan(0);
    expect(played).toEqual(band);
    expect(readout.played).toEqual({ cells: 0, band: band.length });
    expect(lacked).toMatchObject({ lacked: 0, silent: 0, said: [] });
    const [reason, ...others] = Object.keys(readout.gaps);
    expect(others).toEqual([]);
    expect(reason).toContain('a test states none');
    expect(readout.gaps[reason!]!.bars).toBeGreaterThanOrEqual(16);
  });

  it('holds the band to what it checks: a lead note moved in the text, an onset 2 ms late, a note the band plays that cells lacks, a velocity one louder or a note sounding shorter, each fails it', () => {
    const differs = (r: Run) => () => playsAsTheBand(r.band, r.played);
    expect(differs(run({ bars: 8 }))).not.toThrow();
    expect(
      differs(
        run({
          edit: (t) =>
            t.replace(/(&leadline part=lead over=\S+ step=16n(?: legato=\S+)? )(\S+)/, '$1~ $2'),
          bars: 8,
        }),
      ),
    ).toThrow();
    const meddled = (meddle: (e: TimedEvent) => TimedEvent | TimedEvent[]) =>
      differs(run({ bars: 8, meddle: (es) => es.flatMap((e) => (e.bar === 3 ? meddle(e) : e)) }));
    expect(meddled((e) => ({ ...e, seconds: e.seconds + 0.002 }))).toThrow();
    expect(meddled((e) => [e, { ...e, event: { ...e.event, note: e.event.note + 1 } }])).toThrow();
    expect(
      meddled((e) => ({ ...e, event: { ...e.event, velocity: e.event.velocity + 1 } })),
    ).toThrow();
    expect(
      meddled((e) => ({
        ...e,
        duration: e.duration * 0.9,
        event: { ...e.event, length: e.event.length * 0.9 },
      })),
    ).toThrow();
  });
});

/** A score whose drum lines declare no role: the lines it takes from a fragment written out, each line without its `role=`. */
const unroledDrums = (text: string) =>
  text
    .replace(/^(.*) from (\w+)(?:\(.*\))?$/gm, (line, taken: string, id: string) => {
      const seed = resolveSeed(id) ?? '';
      if (!/ role=/.test(seed)) return line;
      return seed
        .split('\n')
        .filter(
          (l) =>
            / from gm_kit$/.test(l) || taken.split(', ').some((n) => l.startsWith(`${n} role=`)),
        )
        .join('\n');
    })
    .replace(/ role=\w+/g, '');

describe('a note its text declares none of the feel’s parts or roles for (feel v3, #506)', () => {
  it('plays it as cells gives it: a section whose drum lines declare no role= strikes every drum hit on its step, with no role and its velocity and length unfelt, and the pitched parts as the band does', () => {
    const own = run({ bars: 16 });
    const unroled = run({ bars: 16, edit: unroledDrums });
    expect(unroled.readout.errors).toEqual([]);
    expect(unroled.readout.gaps).toEqual({});
    const drums = (r: Run, drum: boolean) =>
      r.played.filter((e) => (e.event.part === 'drums') === drum);
    playsAsTheBand(drums(own, false), drums(unroled, false));
    const [felt, given] = [drums(own, true), drums(unroled, true)];
    const hit = (e: TimedEvent) => `${e.bar} ${e.event.step} ${e.event.note}`;
    expect(given.length).toBeGreaterThan(16 * 4);
    expect(given.map(hit).sort()).toEqual(felt.map(hit).sort());
    for (const e of given) {
      expect(e.event).not.toHaveProperty('role');
      expect(Number.isInteger(e.event.velocity)).toBe(true);
      expect(e.event.gain).toBe(e.event.velocity / 127);
    }
    // (shown firing: the feel moves most of the hits it reads, so a hit read as a role would differ)
    const at = new Map(felt.map((e) => [hit(e), e.event] as const));
    const moved = given.filter((e) => {
      const f = at.get(hit(e))!;
      return f.velocity !== e.event.velocity || Math.abs(f.length - e.event.length) > 1e-9;
    });
    expect(moved.length / given.length).toBeGreaterThan(0.5);
  });
});

/** Every meter the band plays: those `METERS` names, which hold each of cells' meter fragments the band plays (`METER_REPOSITORY`). */
const EVERY_METER = Object.keys(METERS) as MeterName[];

describe('the band through cells in every meter it plays (#432)', () => {
  it.each(EVERY_METER)(
    'in %s, plays each preset held, seeds 1 and 2, 26 bars, as the band does: every note on its step, and with the feel every velocity and sounding length; pulses all of 3 stated straight (#438), and of 2 and of 3 on an 8n swing their pairs alone (yggi/cells decision 053, #451), so no bar is a gap',
    (meter) => {
      for (const preset of PRESETS)
        for (const seed of [1, 2]) {
          const held = run({ preset, seed, meter });
          const { readout, band, played } = held;
          expect(readout.errors).toEqual([]);
          expect(readout.gaps).toEqual({});
          expect(readout.played.cells).toBe(band.length);
          expect(readout.played.band).toBe(0);
          playsAsTheBand(band, played, held);
        }
    },
  );

  it.each(['3/4', '5/4', '6/8', '7/8'] as const)(
    'in %s, plays a preset whose swing’s level turns to 8n mid-song as the band does: pulses of 2 and of 3 eighths then their pairs alone, no gap (#451)',
    (meter) => {
      const turned = run({
        preset: PRESETS.find((p) => p.name === 'Deep house')!,
        meter,
        bars: 32,
        control: (env, carried) =>
          carried.nextBar === SECTION_BARS + SECTION_BARS / 2
            ? { ...env, swing: swingTo(env.swing!, { level: '8n' }, carried.head.step, 0) }
            : env,
      });
      const { readout, band, played } = turned;
      expect(readout.errors).toEqual([]);
      expect(readout.gaps).toEqual({});
      playsAsTheBand(band, played, turned);
    },
  );

  it.each(['6/8', '9/8', '12/8'] as const)(
    'in %s, plays an 8n swing whose share glides within bars as the band does, stated straight: no pulse of 2 eighths swings there (T16, #438)',
    (meter) => {
      let moved = false;
      const glided = run({
        preset: PRESETS.find((p) => p.name === 'Swing jazz')!,
        meter,
        control: (env, carried) => {
          if (moved || carried.nextBar !== 6) return env;
          moved = true;
          return { ...env, swing: swingTo(env.swing!, { share: 0.55 }, carried.head.step, 8 * 16) };
        },
      });
      const { readout, band, played } = glided;
      expect(moved).toBe(true);
      expect(readout.errors).toEqual([]);
      expect(readout.gaps).toEqual({});
      expect(readout.played.band).toBe(0);
      playsAsTheBand(band, played, glided);
    },
  );
});

/** A text's way from a worker and back, in seconds: more than three times the 15 ms a text took to build, compile and play in #403's soak. */
const WORKER = 0.05;

/** The count-in, in seconds: a bar at 120 bpm, the transport ticking before the song's first step. */
const COUNT_IN = 2;

describe('a section’s text from a worker (#406)', () => {
  it.each(PRESETS.map((p) => [p.name, p] as const))(
    'with each text arriving 50 ms after it is asked, plays %s held through cells as the band does: every text there before its first bar plays, the first a count-in early and the others a section less a beat',
    (_, preset) => {
      const { readout, band, played } = run({
        preset,
        delay: WORKER,
        countIn: COUNT_IN,
      });
      expect(readout.errors).toEqual([]);
      expect(readout.gaps).toEqual({});
      expect(readout.played.band).toBe(0);
      expect(readout.texts).toEqual({ ahead: 3, fresh: 1, again: 0, given: 0, joined: 0, told: 4 });
      expect(readout.arrival.late).toBe(0);
      const bar = (4 * 60) / preset.style.bpm;
      expect(readout.arrival.least.fresh).toBeGreaterThan(COUNT_IN - 2 * WORKER);
      expect(readout.arrival.least.fresh).toBeLessThan(COUNT_IN + TICK);
      // Asked as the middle bar is composed, a beat before it starts and as far as the lookahead before that: the next section starts four bars and a beat later.
      expect(readout.arrival.least.ahead).toBeGreaterThan(4 * bar - 2 * WORKER);
      expect(readout.arrival.least.ahead).toBeLessThan(4 * bar + bar / 4 + LOOKAHEAD);
      expect(readout.arrival.least.again).toBeNull();
      playsAsTheBand(band, played);
    },
  );

  it('writes a section again from a worker when a bar is composed otherwise than foreseen: there a beat before it plays, less the way, and nothing differs', () => {
    let moved = false;
    const preset = PRESETS[0]!;
    const { readout, band, played } = run({
      preset,
      delay: WORKER,
      countIn: COUNT_IN,
      control: (env, carried) => {
        if (moved || carried.nextBar !== 11) return env;
        moved = true;
        return {
          ...env,
          track: glideTo(env.track, { energy: 0.95, artic: 0.9 }, carried.head.step, 0),
        };
      },
    });
    expect(moved).toBe(true);
    expect(readout.texts.again).toBeGreaterThan(0);
    expect(readout.errors).toEqual([]);
    expect(readout.gaps).toEqual({});
    expect(readout.played.band).toBe(0);
    expect(readout.arrival.late).toBe(0);
    expect(readout.arrival.least.again).toBeGreaterThan(60 / preset.style.bpm - 2 * WORKER);
    playsAsTheBand(band, played);
  });

  it('plays the band’s own notes in a bar whose score is still being written as it is laid, and cells’ from the step it is ready: every bar sounds as the band plays it, none silent', () => {
    let moved = false;
    // (a worker slower than a beat, and a control moved: the bar composed next is written again, too late for its first step)
    const { readout, band, played, lacked, bars } = run({
      delay: 0.9,
      countIn: COUNT_IN,
      control: (env, carried) => {
        if (moved || carried.nextBar !== 11) return env;
        moved = true;
        return {
          ...env,
          track: glideTo(env.track, { energy: 0.95, artic: 0.9 }, carried.head.step, 0),
        };
      },
    });
    expect(readout.texts.again).toBeGreaterThan(0);
    expect(readout.arrival.late).toBeGreaterThan(0);
    expect(readout.played.band).toBeGreaterThan(0);
    expect(readout.played.cells).toBeGreaterThan(readout.played.band);
    expect(lacked).toMatchObject({ lacked: 0, silent: 0, said: [] });
    const sounding = new Set(played.map((e) => e.bar));
    for (const { bar } of bars!.slice(0, -1)) expect(sounding, `bar ${bar}`).toContain(bar);
    playsAsTheBand(band, played);
  });

  it('times the page’s own work for each text apart from the job’s, which a worker does', () => {
    const { readout } = run({ delay: WORKER, countIn: COUNT_IN });
    const asked = readout.texts.ahead + readout.texts.fresh + readout.texts.again;
    expect(readout.cost.main.count).toBe(asked);
    expect(readout.cost.compile.count).toBe(asked);
    expect(readout.cost.main.p50).toBeLessThan(readout.cost.buildCompile.p50);
  });
});

/** A link a client is joined over, one way, in seconds: some 30 ms, a phone on a busy Wi-Fi. */
const LINK = 0.03;

/**
 * Every event a client played against its host's: the same notes on the same steps, each field the host's, its onset and
 * duration within a microsecond. Those it dropped late (`late`), the start of a bar it entered late (#856), are its
 * host's too, and nothing else of the host's is missing.
 */
function playsAsTheHost(
  host: readonly TimedEvent[],
  client: readonly TimedEvent[],
  late: readonly LateEvent[] = [],
) {
  expect(client.length).toBeGreaterThan(0);
  const first = Math.min(...client.map((e) => e.bar));
  const key = ({ bar, event }: LateEvent) => `${bar} ${event.part} ${event.step} ${event.note}`;
  const dropped = late.map(key);
  const due = host.filter((e) => {
    const at = e.bar >= first ? dropped.indexOf(key(e)) : -1;
    if (at >= 0) dropped.splice(at, 1);
    return e.bar >= first && at < 0;
  });
  expect(dropped).toEqual([]);
  playsAsTheBand(due, client);
}

/** The bars a client entered late, as it said them (#856): each is played in part, its first step among what it dropped or missed. */
function enteredLate({ lacked, played }: Run) {
  const entered = lacked!.said.filter((s) => s.text === SAYS.entered);
  expect(entered.every((s) => s.why === LACKED_AS.entered)).toBe(true);
  const bars = entered.map((s) => s.bar);
  expect(bars.length).toBeGreaterThan(0);
  for (const bar of bars) expect(played.map((e) => e.bar)).toContain(bar);
  return bars;
}

describe('a session through cells: the section’s score on the wire, host to client (#446, #553)', () => {
  it.each(PRESETS.map((p) => [p.name, p] as const))(
    'a client given each of %s’s scores over a link plays the host’s events through cells, every one, each field the host’s: none late, none lacked',
    (_, preset) => {
      const { readout, played, client } = run({
        preset,
        delay: WORKER,
        countIn: COUNT_IN,
        follow: { link: LINK },
      });
      const theirs = client!.readout;
      expect(readout.played.band).toBe(0);
      expect(theirs.from).toBe('scored');
      expect(theirs.errors).toEqual([]);
      expect(theirs.gaps).toEqual({});
      expect(theirs.played.band).toBe(0);
      expect(theirs.played.cells).toBe(client!.played.length);
      expect(client!.lacked).toMatchObject({ lacked: 0, silent: 0 });
      // Every text the host took was told and given, as it took it.
      expect(readout.texts.told).toBe(4);
      expect(theirs.texts).toMatchObject({ given: 4, joined: 0, told: 0 });
      expect(theirs.arrival.late).toBe(0);
      // The first there a count-in before it plays, less the way: the host's worker, the link and the client's worker.
      expect(theirs.arrival.least.given).toBeGreaterThan(COUNT_IN - 2 * WORKER - LINK - TICK);
      playsAsTheHost(played, client!.played);
    },
  );

  it('a client whose page ticks late drops what its cells would have played, and says so: what it played and dropped late are the host’s events, event for event (#462)', () => {
    const key = (e: { bar: number; event: TimedEvent['event'] }) =>
      `${e.bar} ${e.event.part} ${e.event.step} ${e.event.note}`;
    const keys = (es: readonly { bar: number; event: TimedEvent['event'] }[]) => es.map(key).sort();
    // Each text has the bass a step later than the band plays it, so cells' events are not the band's.
    const edit = (text: string) =>
      text.replace(/(&bassline part=bass over=\S+ step=16n(?: legato=\S+)? )(\S+)/, '$1~ $2');
    // Stalls of 0.2 s drop events in the steps laid late; of 0.45 and 0.7 s whole steps too,
    // at 12 phases across the bars, some across a bar's start.
    let dropped = 0;
    for (let i = 0; i < 12; i++) {
      const from = 5 + i * 0.913;
      const gap = [0.2, 0.45, 0.7][i % 3]!;
      const { band, played, client } = run({
        edit,
        delay: WORKER,
        countIn: COUNT_IN,
        follow: { link: LINK, stall: [from, from + gap] },
      });
      const theirs = client!;
      expect(() => playsAsTheBand(band, played)).toThrow();
      expect(theirs.readout.played.band).toBe(0);
      // Of the bars both played whole, what the client played and dropped is what the host played.
      const last = Math.min(
        ...[played, theirs.played].map((es) => Math.max(...es.map((e) => e.bar))),
      );
      const upTo = <T extends { bar: number }>(es: readonly T[]) => es.filter((e) => e.bar < last);
      expect(keys(upTo([...theirs.played, ...theirs.late]))).toEqual(keys(upTo(played)));
      dropped += theirs.late.length;
    }
    expect(dropped).toBeGreaterThan(10);
  });

  it('a client given the host’s score again, at a bar composed otherwise than foreseen, plays it as the host does: there before it plays, less the way', () => {
    let moved = false;
    const { readout, played, client } = run({
      delay: WORKER,
      countIn: COUNT_IN,
      follow: { link: LINK },
      control: (env, carried) => {
        if (moved || carried.nextBar !== 11) return env;
        moved = true;
        return {
          ...env,
          track: glideTo(env.track, { energy: 0.95, artic: 0.9 }, carried.head.step, 0),
        };
      },
    });
    const theirs = client!.readout;
    expect(moved).toBe(true);
    expect(readout.texts.again).toBeGreaterThan(0);
    expect(theirs.texts.given).toBe(readout.texts.told);
    expect(theirs.gaps).toEqual({});
    expect(theirs.arrival.late).toBe(0);
    expect(theirs.arrival.least.given).toBeGreaterThan(0);
    expect(client!.lacked).toMatchObject({ lacked: 0, silent: 0 });
    playsAsTheHost(played, client!.played);
  });

  it('a client whose scores take longer than a beat to read enters late the bars the host’s score again isn’t read for in time, says so, and plays the rest of them as the host does, where the host lacks none (#856)', () => {
    let moved = false;
    const { readout, played, lacked, client } = run({
      delay: WORKER,
      countIn: COUNT_IN,
      follow: { link: LINK, delay: 0.6 },
      control: (env, carried) => {
        if (moved || carried.nextBar !== 11) return env;
        moved = true;
        return {
          ...env,
          track: glideTo(env.track, { energy: 0.95, artic: 0.9 }, carried.head.step, 0),
        };
      },
    });
    const theirs = client!;
    expect(readout.arrival.late).toBe(0);
    expect(lacked!.lacked).toBe(0);
    expect(theirs.lacked!.lacked).toBeGreaterThan(0);
    expect(theirs.lacked!.silent).toBe(0);
    expect(enteredLate(theirs)).toHaveLength(theirs.lacked!.lacked);
    expect(theirs.readout.played.band).toBe(0);
    expect(theirs.readout.gaps).toEqual({});
    expect(theirs.late.length).toBeGreaterThan(0);
    playsAsTheHost(played, theirs.played, theirs.late);
  });

  it('a client never plays a score in a bar its conduct says was composed otherwise than the score foresaw: it enters the bar once the host’s score again has come (#856), where the host plays the band’s own (#711)', () => {
    let moved = false;
    // The host's worker slower than a beat: its score again comes after the bar it was asked at, on both pages.
    const { readout, played, lacked, client } = run({
      delay: 0.6,
      countIn: COUNT_IN,
      follow: { link: LINK, delay: WORKER },
      control: (env, carried) => {
        if (moved || carried.nextBar !== 11) return env;
        moved = true;
        return {
          ...env,
          track: glideTo(env.track, { energy: 0.95, artic: 0.9 }, carried.head.step, 0),
        };
      },
    });
    const theirs = client!;
    expect(lacked!.lacked).toBe(0);
    expect(readout.played.band).toBeGreaterThan(0);
    expect(theirs.lacked!.lacked).toBeGreaterThan(0);
    expect(enteredLate(theirs)).toHaveLength(theirs.lacked!.lacked);
    expect(theirs.readout.played.band).toBe(0);
    expect(theirs.readout.errors).toEqual([]);
    // What the client plays, it plays as the host does.
    playsAsTheHost(played, theirs.played, theirs.late);
  });

  it('a client ends a note that runs into the next section, whose swing’s level turned, as the host does, though it holds the next bar only as it starts (#501)', () => {
    let crossing = 0;
    const jazz = PRESETS.find((p) => p.name === 'Swing jazz')!;
    const { band, played, client } = run({
      // Stabs held long, past the bar's end (articulation 0.1).
      preset: { ...jazz, style: { ...jazz.style, artic: 0.1 } },
      swing: presetSwing(jazz)!,
      mode: presetMode(jazz)!,
      seed: 2,
      meter: '3/4',
      bars: 32,
      countIn: COUNT_IN,
      follow: { link: LINK },
      control: (env, carried) =>
        carried.nextBar % SECTION_BARS === 3
          ? {
              ...env,
              swing: swingTo(
                env.swing!,
                { level: Math.floor(carried.nextBar / SECTION_BARS) % 2 ? '8n' : '16n' },
                carried.head.step,
                0,
              ),
            }
          : env,
    });
    for (const e of band)
      if (e.event.step + e.event.length > 12 && (e.bar + 1) % SECTION_BARS === 0) crossing++;
    expect(crossing).toBeGreaterThan(0);
    expect(client!.readout.errors).toEqual([]);
    playsAsTheHost(played, client!.played);
  });

  it('a client follows the radio’s walk through cells, a section at a time, each bar felt as its score frames it, as the host’s own player plays it (#711)', () => {
    const { played, client } = run({
      station: tuneIn(7),
      bars: 40,
      follow: { link: LINK },
    });
    const theirs = client!.readout;
    expect(theirs.gaps).toEqual({});
    expect(theirs.texts.given).toBeGreaterThan(4);
    expect(theirs.played.band).toBe(0);
    playsAsTheHost(played, client!.played, client!.late);
  });

  it('a client that joins mid-section is given the scores in force for the bars not yet played with its welcome, plays them as the host does, and counts none late', () => {
    const { played, client } = run({
      delay: WORKER,
      countIn: COUNT_IN,
      follow: { link: LINK, joins: 10 },
    });
    const theirs = client!.readout;
    expect(theirs.texts.joined).toBeGreaterThan(0);
    expect(theirs.texts.given).toBeGreaterThan(0);
    expect(theirs.arrival.late).toBe(0);
    expect(theirs.gaps).toEqual({});
    expect(theirs.played.band).toBe(0);
    expect(theirs.played.cells).toBeGreaterThan(0);
    playsAsTheHost(played, client!.played, client!.late);
  });
});
