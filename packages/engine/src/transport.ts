/**
 * The transport: the machine at tick rate, which owns time.
 *
 * On each tick the clock says what time it is now, and the transport
 * schedules every step that starts before now plus the lookahead. The band
 * composes each bar on the last beat of the bar before: never as the bar is
 * about to play, and soon enough after a change that the drums hear it
 * within the rest of the bar and a beat. Each event's time is its written
 * position mapped through swing, then tempo (`swingOf`, `tempoMap`): both
 * ends of a note go through the map, so a legato line stays legato under
 * swing. Once a beat has started, its swing is kept, so a change can't move
 * the rest of it. The swing is the meter's (#360): each beat swings on its
 * bar's level, which its section's plan took, at the share the swing track
 * has where the beat starts. A wish for another key is heard at the next section the
 * band plans, which it does a bar before the section starts.
 *
 * It also listens (#79). Notes players played arrive as input, where they
 * were heard, and wait. As the band composes a bar, the Muse judges the bar
 * before the one before it, in its key, and what the Muse offers is what the
 * band composes the bar from. So a motif heard in bar k plays from bar
 * k + 2, and nothing a player plays reaches a bar sooner: the loop from
 * players back to players passes through a delay (F7). A forget waits for
 * the next bar judged. Notes played on drums arrive apart (`drums`): as she
 * judges a bar she reads its drum hits onto its steps (`heardDrums`), and
 * the band hears them in the next bar it composes, for the Muse to file the
 * section's groove where the next is planned (#401). So with a bass (#423):
 * as she judges a bar she reads, as a line over its chords, what each source
 * played wholly in the bass's register, of the notes heard and of a client's
 * part `bass` (`bass`), with the bar's chords and the next bar's, which it
 * keeps with each bar composed (`heardBass`). And with a lead (#424): each
 * motif she judges of a source she didn't hear as a bass in that bar, her
 * own players' and a client's, is heard as a lead line (`heardLead`), for
 * her to file the section's line where the next is planned. And with
 * harmonies (#425): the chords each of her own players struck in the bar, a
 * source she didn't hear as a bass there, are read as degrees of the bar's
 * key (`heardHarmony`), for her to file the progression; and so are the
 * chords played on the pad or the stab (#570, `chords`), which she reads as
 * chords alone, judging no motif of them.
 *
 * Its bars come from a source (`BarSource`): the band (`bandSource`), or
 * bars a host composed and sent. It is the same transport either way, so
 * playing alone is a host nobody joined. A source may not have a bar when it
 * is due, as a client whose score comes late: the transport holds the bar
 * open, its head on the bar's first step, and asks again on each advance.
 * Once the source has it, the steps the clock has passed are dropped late and
 * the rest play (#856); once the bar after is due, it is passed as a bar a
 * stall passed.
 *
 * A song ends on request (`finish`): the source composes its last bar in
 * place of the next it would (`finale`), the transport schedules through
 * that bar and no further, and says when it ended (`Finale.ended`), so the
 * player can let the last chord ring and stop. A client is told which bar is
 * the last (`ends`) and plays through it in the same way.
 *
 * A song may start after the clock reaches the transport, as one does with
 * a count-in. A source that is asked bars ahead (`ahead` above 0) is asked
 * for the first at once, so what it composes can reach a client while the
 * count-in plays; one that is asked as a bar's first step is laid waits for it.
 *
 * Time is absolute and the clock never waits. A step is laid where the step
 * before it ends, whenever the tick comes; if the clock has stalled past an
 * event, that event is dropped rather than played late, and said
 * (`lateEvents`, #462). A bar the clock has
 * wholly passed is not composed; the form still moves on through it, at
 * most `CATCH_UP` bars an advance, so every advance is bounded work.
 */

import {
  type BandBar,
  type BandCarried,
  type BandEnv,
  type DecidedBar,
  band,
  finaleBar,
  lookAhead,
  passBar,
} from './band.ts';
import { type BarChord, chordAt } from './chords.ts';
import {
  type DoughNote,
  type MeterChange,
  SONG_CLOCK,
  SONG_METER,
  type SongClock,
  clockOf,
  withMeter,
} from './events.ts';
import { type Section, barEnergy, barOfSection } from './form.ts';
import type { Key, KeyWish } from './key.ts';
import type { Machine } from './machine.ts';
import { type Hands, NO_HANDS, handsAfter } from './hand.ts';
import type { LearnedLayer } from './layer.ts';
import { type Loop, replayOf } from './replay.ts';
import type { MeterRepository } from './meter-query.ts';
import type { RhythmRepository } from './rhythm-query.ts';
import type { Meter } from '@jambot/theory';
import {
  type HeardNote,
  type Judgement,
  type MuseCarried,
  type MuseOutput,
  type Offer,
  admissible,
  heardStep,
  judgeBar,
  keptAfter,
  muse,
} from './muse.ts';
import { chordsInForce } from './missteps.ts';
import { type HeardDrumBar, heardDrums } from './muse-groove.ts';
import { type HeardLineBar, heardBass } from './muse-line.ts';
import { type HeardLeadBar, heardLead } from './muse-lead.ts';
import { type HeardHarmonyBar, heardHarmony } from './muse-harmony.ts';
import type { HarmonyRepository } from './harmony-query.ts';
import type { LeadRepository } from './lead-query.ts';
import type { LineRepository } from './bass-query.ts';
import { type LeanChange, boredOf, leanAt, leanedEntropy, restlessOf } from './homeostat.ts';
import { sectionMeter } from './plan.ts';
import { type Style, type StyleTrack, styleAt, valueAt, valueIn, writtenStyle } from './style.ts';
import {
  type MeterSwing,
  SHARE,
  STRAIGHT,
  type SwingTrack,
  type TimeMap,
  holdingSwing,
  swingAt,
  swingMapAt,
  swingOf,
} from './swing.ts';
import { type Anchor, stepSeconds, tempoMap } from './tempo.ts';

/** How far ahead of the clock steps are scheduled, in seconds. */
export const LOOKAHEAD = 0.12;

/**
 * The most bars one advance passes. Passing a bar walks the form, the key
 * and the chords through it, some microseconds a bar, so after a long
 * stall (a laptop shut overnight) one advance that walked every bar passed
 * would outlast its own lookahead on a slow machine, and play late. Each
 * advance passes at most this many and schedules nothing, and the ticks
 * after carry on from the clock as it is then: after a day, some 30,000
 * bars at 84 bpm, the band is silent for about three seconds of ticks.
 */
export const CATCH_UP = 256;

/**
 * How many steps before a bar starts it is composed: a beat. That is at
 * least 333 ms even at 180 bpm, nearly three lookaheads.
 */
export const COMPOSE_AHEAD = 4;

/** How many bars after a bar is heard what it offers is played: it is judged as the bar after next is composed. */
export const LISTEN_DELAY = 2;

export interface TransportEnv {
  readonly seed: number;
  /** The clock time step 0 starts at, in seconds. */
  readonly start: number;
  /** The style: tempo per step, and what the band composes from. */
  readonly track: StyleTrack;
  /**
   * The meter's swing (#360): the level asked for, which the band takes at a
   * section boundary as it takes the meter, and the share per step. Straight
   * where none is.
   */
  readonly swing?: SwingTrack | undefined;
  /** The key the players wish for, which the band moves toward at a section boundary. */
  readonly wish: KeyWish;
  /** The meter asked for, which the band takes at a section boundary (#261); where none is, the repository's, or 4/4. */
  readonly meter?: Meter | undefined;
  /**
   * The repository the composer asks for a section's meter, and its swing,
   * where none is asked for (#375): each section's plan then says the share
   * it swings at, which the swing track's share gives way to.
   */
  readonly repository?: MeterRepository | undefined;
  /** What the host has learned, which the song starts from and the band carries on, learning (#398): none learns nothing. */
  readonly layer?: LearnedLayer | undefined;
  /** The repository the composer asks for a section's rhythm, which the drummer plays from (#397). */
  readonly rhythms?: RhythmRepository | undefined;
  /** The session the band plays in, which a groove the Muse files is tagged with (#401); none playing alone. */
  readonly session?: string | undefined;
  /** The repository the composer asks for a section's bass line, which the bass plays from (#423). */
  readonly bassLines?: LineRepository | undefined;
  /** The repository the composer asks for a section's lead line, which the lead plays from (#424). */
  readonly leads?: LeadRepository | undefined;
  /** The repository the composer asks for a section's theme, which the band plays (#425). */
  readonly harmonies?: HarmonyRepository | undefined;
  /**
   * The meter whose beats the track's bpm counts (#367); 4/4 where none is.
   * Whoever holds the track keeps it the meter heard, converting the number
   * when the meter changes (`rebeat`), so the steps of every bar keep their
   * length across the change.
   */
  readonly tempoMeter?: Meter | undefined;
  /**
   * The homeostat's leans (#495, `homeostat.ts`): what the band adds to the
   * track's entropy from each change on, so a bar plays at the players'
   * entropy leaned (`leanedEntropy`); none leans nothing.
   */
  readonly leans?: readonly LeanChange[] | undefined;
  /** A window of bars played again (#628, `replay.ts`), which the band reads at every bar; none plays no loop. */
  readonly loop?: Loop | undefined;
}

/** A bar a player's notes were judged in elsewhere, such as on a client, and the judgement. */
export interface BarJudgement {
  readonly bar: number;
  readonly judgement: Judgement;
}

/**
 * A bar judged elsewhere that the Muse did not hear, and why: it came after
 * the Muse heard the bar, or before the bar was composed, or it is nothing
 * an ear would have judged in the bar's key (`admissible`).
 */
export interface DroppedJudgement extends BarJudgement {
  readonly why: 'late' | 'ahead' | 'inadmissible';
}

/**
 * A bar of drums, as one source played it, that reached the Muse after it heard the bar (#426): the transport's next
 * `listen` filters its notes out, and this says so, once a source and bar on the tick it arrived, as a late judgement is.
 */
export interface DroppedDrums {
  readonly bar: number;
  readonly source: string;
}

export interface TransportInput<Arrived = never> {
  /** The clock now. Nothing is scheduled before it. */
  readonly now: number;
  /** Every step that starts before this is scheduled: now plus the lookahead. */
  readonly until: number;
  /** Notes players played since the tick before, where they were heard. */
  readonly heard?: readonly HeardNote[];
  /**
   * Notes players played on drums since the tick before, where they were
   * heard (#401): the Muse reads each bar's onto its steps as she judges the
   * bar (`heardDrums`), and the band hears them as the section's grooves.
   */
  readonly drums?: readonly HeardNote[];
  /**
   * Notes a session's client passed on as its players' bass (#423, its part
   * `bass`), where they were heard: the Muse reads each bar's as a line, as
   * she reads the notes heard here in the bass's register (`heardBass`), and
   * the band hears them as the section's bass lines.
   */
  readonly bass?: readonly HeardNote[];
  /**
   * Notes played on a comping part, the pad or the stab (#570), where they were heard: the Muse reads each bar's as
   * a player's chords (#425, `heardHarmony`), with the notes heard here, and judges no motif of them.
   */
  readonly chords?: readonly HeardNote[];
  /**
   * Bars judged elsewhere since the tick before. Each joins the judgements
   * of its bar, after those of the notes heard here. One for a bar the Muse
   * has already heard is too late, one for a bar not yet composed can't be
   * of anything played, and one no ear would have judged is refused: each
   * is dropped, and says so (`dropped`).
   */
  readonly judged?: readonly BarJudgement[];
  /** Whether someone asked the Muse to forget what it offers. */
  readonly forget?: boolean;
  /** What reached the bar source since the tick before, such as bars a host sent. */
  readonly arrived?: readonly Arrived[];
  /** Whether someone asked the song to end: on its next bar composed, on a cadence. */
  readonly finish?: boolean;
  /** The song's last bar, where it is told from elsewhere, such as by a host. */
  readonly ends?: number | undefined;
}

/** How a song ends: whether it was asked to, which bar is its last, and when that bar ended. */
export interface Finale {
  readonly asked: boolean;
  /** The last bar, once composed or told. */
  readonly bar: number | null;
  /** When the last bar ended, on the clock, once the transport has laid it. */
  readonly ended: number | null;
}

const NO_FINALE: Finale = { asked: false, bar: null, ended: null };

/**
 * Where the transport's bars come from. It carries its own state, takes in
 * what arrives for it, and gives each bar as the transport reaches it, or
 * none yet. `ahead` is how many steps before a bar starts it is asked for.
 */
export interface BarSource<Carried, Arrived = never> {
  readonly initial: Carried;
  readonly ahead: number;
  /** The source with what arrived since the tick before. */
  receive(carried: Carried, arrived: readonly Arrived[]): Carried;
  /**
   * The bar `env.bar`, or null while the source doesn't have it: the
   * transport holds it open and asks again on each advance, until it is
   * given or passed (`pass`). The source may say when on the clock the bar
   * starts (`start`), with the bar or before it, which the transport lays
   * its first step at: a host knows where its bars fall, and a client that
   * lays them follows it. `now` is the clock, by which a source knows
   * whether a bar it gives has begun.
   */
  compose(
    env: BandEnv,
    carried: Carried,
    now: number,
  ): { readonly carried: Carried; readonly bar: BandBar | null; readonly start?: number };
  /** The source past a bar the clock has wholly passed, or one still held open as the bar after it is due. */
  pass(env: BandEnv, carried: Carried): Carried;
  /**
   * The meter of bar `env.bar` before it is composed, where the source
   * knows it: the transport needs a bar's length to say whether the clock
   * has wholly passed it. None where it doesn't, and the meter before holds.
   */
  meterOf?(env: BandEnv, carried: Carried): Meter | null;
  /**
   * The bar `env.bar` as the song's last, closing it, when the source
   * composes the song. A source that only plays what it is sent has none.
   */
  finale?(env: BandEnv, carried: Carried): { readonly carried: Carried; readonly bar: BandBar };
}

/** The band as a source of bars: it composes each on the last beat of the bar before. */
export const bandSource: BarSource<BandCarried> = {
  initial: band.initial,
  ahead: COMPOSE_AHEAD,
  receive: (carried) => carried,
  compose(env, carried) {
    const { carried: next, output } = band.advance(env, carried, null);
    return { carried: next, bar: output };
  },
  pass: passBar,
  meterOf: (env, carried) =>
    keptMeter(env, carried) ??
    (carried.next
      ? carried.next.bar === env.bar
        ? carried.next.plan.meter
        : null
      : env.bar === 0
        ? sectionMeter(
            {
              meter: env.meter,
              repository: env.repository,
              style: writtenStyle(env.style),
              layer: env.layer,
            },
            null,
          ).meter
        : null),
  finale: finaleBar,
};

/** The meter of a bar a loop plays again, the kept bar's (#628); null where none is played again. */
function keptMeter(env: BandEnv, carried: BandCarried): Meter | null {
  const again = replayOf(env.loop, env.bar);
  return carried.kept.find((k) => k.decided.bar === again)?.decided.plan.meter ?? null;
}

/** What the transport carries for the Muse: its state, and what waits to be judged. */
export interface Listening {
  readonly muse: MuseCarried;
  /** Notes heard in bars not judged yet. */
  readonly pending: readonly HeardNote[];
  /** Each source's hand, as the phrases it closed have shown it (#580, rung 6): what its next phrase is read under. */
  readonly hands: Hands;
  /** Drum notes heard in bars not judged yet (#401). */
  readonly drums: readonly HeardNote[];
  /** Drum bars judged and not yet handed to the band (#401). */
  readonly drumBars: readonly HeardDrumBar[];
  /** Notes heard as a bass, here in the bass's register and from a client's part `bass`, in bars not judged yet (#423). */
  readonly bass: readonly HeardNote[];
  /** Bass bars judged and not yet handed to the band (#423). */
  readonly bassBars: readonly HeardLineBar[];
  /** Notes played on the pad or the stab, in bars not judged yet (#570): read as chords alone. */
  readonly chords: readonly HeardNote[];
  /** Lead bars judged and not yet handed to the band (#424): each motif, of a source not heard as a bass. */
  readonly leadBars: readonly HeardLeadBar[];
  /** Bars of chords judged and not yet handed to the band (#425): each player's, of a source not heard as a bass. */
  readonly harmonyBars: readonly HeardHarmonyBar[];
  /** Bars judged elsewhere that the Muse hasn't heard yet. */
  readonly remote: readonly BarJudgement[];
  /** Whether a forget waits for the next bar judged. */
  readonly forget: boolean;
  /** The bars composed and not judged yet, each with its key and meter, and its chords and the bar after's, which a bass heard is read over. */
  readonly unjudged: readonly {
    readonly bar: number;
    readonly key: Key;
    readonly meter: Meter;
    readonly chords: readonly BarChord[];
    readonly next: readonly BarChord[];
  }[];
}

const LISTENING: Listening = {
  muse: muse.initial,
  pending: [],
  hands: NO_HANDS,
  drums: [],
  drumBars: [],
  bass: [],
  bassBars: [],
  chords: [],
  leadBars: [],
  harmonyBars: [],
  remote: [],
  forget: false,
  unjudged: [],
};

export interface TransportCarried<Source = BandCarried> {
  /** The next step to schedule, and when it starts. */
  readonly head: Anchor;
  /** The bar source's carried state; the band's is its plans and the bar it decided next. */
  readonly source: Source;
  /** The composed bars from the head's bar on. */
  readonly bars: readonly BandBar[];
  /** The next bar the band composes. */
  readonly nextBar: number;
  /** The beat being scheduled and the swing it plays with, once it has started. */
  readonly beat: { readonly index: number; readonly swing: MeterSwing } | null;
  readonly listening: Listening;
  readonly finale: Finale;
  /** Where the song's meter changes, as far as its bars are composed (#261): the first at bar 0. */
  readonly meters: readonly MeterChange[];
}

export interface ScheduledStep {
  readonly step: number;
  /** The section the step's bar is in, its key, and the chord sounding. */
  readonly section: Section;
  readonly key: Key;
  readonly chord: BarChord;
  readonly seconds: number;
  /** How long the step lasts, in seconds. */
  readonly length: number;
  /** The swing its beat plays with, held from where the beat starts. */
  readonly swing: MeterSwing;
  /** The beat the step is in, where it starts and how long it is, in steps: what its swing is held over. */
  readonly pulse: { readonly start: number; readonly length: number };
}

export interface TimedEvent {
  readonly bar: number;
  readonly event: DoughNote;
  /** When it sounds, on the clock. */
  readonly seconds: number;
  /** How long it sounds, in seconds. */
  readonly duration: number;
}

/**
 * An event the transport dropped late (#462): its onset the clock had passed
 * when its step was laid, or its whole step before it could be laid, in a bar
 * the transport held. A bar the clock passed whole is no event's: its steps
 * are `missed`, and its events were never played.
 */
export interface LateEvent {
  readonly bar: number;
  readonly event: DoughNote;
}

export interface TransportOutput {
  readonly steps: readonly ScheduledStep[];
  readonly events: readonly TimedEvent[];
  /** The events dropped late on this tick: time is absolute, and the clock never waits to play them. */
  readonly lateEvents: readonly LateEvent[];
  /**
   * The steps the clock passed whole in bars the transport held, whose
   * events are among `lateEvents`: what another player of those bars (the
   * shadow, #462) drops late of its own.
   */
  readonly passedSteps: readonly number[];
  /** The bars composed on this tick. */
  readonly composed: readonly BandBar[];
  /** How many steps the clock had passed before they could be scheduled. */
  readonly missed: number;
  /** The bars the Muse judged on this tick: its log. */
  readonly judged: readonly MuseOutput[];
  /** The bars judged elsewhere that arrived on this tick and were dropped. */
  readonly dropped: readonly DroppedJudgement[];
  /** The bars of drums that arrived on this tick after the Muse heard them: what the band never hears as a groove. */
  readonly droppedDrums: readonly DroppedDrums[];
}

/** A transport's swing track: straight where its environment has none. */
const STRAIGHT_TRACK = holdingSwing(STRAIGHT);

/** How restless the band plays at a bar (`BandEnv.restless`, #536), where the leans take it past entropy 1, and how bored the homeostat is (`BandEnv.bored`, #656), where they lean up: nothing otherwise, so a bar they don't reach is as without them. */
const restlessAt = (style: Style, leans: readonly LeanChange[] | undefined, bar: number) => {
  const lean = leans === undefined ? 0 : leanAt(leans, bar);
  const restless = restlessOf(style.entropy, lean);
  const bored = boredOf(lean);
  return { ...(restless > 0 ? { restless } : {}), ...(bored > 0 ? { bored } : {}) };
};

/**
 * What the band reads for a bar: the style and the meter's swing where the
 * bar starts, on their tracks, the entropy leaned as the homeostat leans it
 * there (`leans`), and what the Muse offers.
 */
export function bandEnvAt(
  {
    seed,
    track,
    wish,
    meter,
    swing = STRAIGHT_TRACK,
    repository,
    layer,
    rhythms,
    session,
    bassLines,
    leads,
    harmonies,
    leans,
    loop,
  }: TransportEnv,
  bar: number,
  offer: Offer | null,
  clock: SongClock = SONG_CLOCK,
): BandEnv {
  const start = clock.barStart(bar);
  const style = styleAt(track, start);
  return {
    seed,
    bar,
    style:
      leans === undefined
        ? style
        : { ...style, entropy: leanedEntropy(style.entropy, leanAt(leans, bar)) },
    ...restlessAt(style, leans, bar),
    wish,
    meter,
    swing: swingAt(swing, start),
    repository,
    layer,
    rhythms,
    offer,
    ...(session === undefined ? {} : { session }),
    ...(bassLines === undefined ? {} : { bassLines }),
    ...(leads === undefined ? {} : { leads }),
    ...(harmonies === undefined ? {} : { harmonies }),
    ...(loop === undefined ? {} : { loop }),
  };
}

/** The song's meter changes at the start, before any bar is composed: 4/4 from bar 0. */
const SONG_METERS: readonly MeterChange[] = [{ bar: 0, meter: SONG_METER }];

/** The song's clock as the transport has laid it: its bars as far as they are composed, and the last meter on. */
export const clockOfTransport = (
  carried: { readonly meters: readonly MeterChange[] } | null,
): SongClock => clockOf(carried?.meters ?? SONG_METERS);

/**
 * The song's clock as far as `bars` reach: the transport's own (`clockOfTransport`),
 * then each bar decided beyond the bars it has composed, in its own meter, as
 * a forecast decides them (`forecast`). A view that draws bars ahead reads
 * bars and beats of them off this, not off the song's 4/4.
 */
export function clockThrough(
  carried: { readonly meters: readonly MeterChange[]; readonly nextBar: number } | null,
  bars: readonly { readonly bar: number; readonly plan: { readonly meter: Meter } }[],
): SongClock {
  const from = carried?.nextBar ?? 0;
  const ahead = bars.filter((b) => b.bar >= from).toSorted((x, y) => x.bar - y.bar);
  return clockOf(
    ahead.reduce((all, b) => withMeter(all, b.bar, b.plan.meter), carried?.meters ?? SONG_METERS),
  );
}

/**
 * The Muse hears every bar composed up to `last`, in order: the notes heard
 * here judged in the bar's key, then the bars judged elsewhere. It forgets
 * the notes and judgements it heard, and those of bars already past.
 */
function listen(
  listening: Listening,
  last: number,
  judged: MuseOutput[],
  clock: SongClock,
): Listening {
  let {
    muse: carried,
    pending,
    hands,
    drums,
    drumBars,
    bass,
    bassBars,
    chords: comped,
    leadBars,
    harmonyBars,
    remote,
    forget,
    unjudged,
  } = listening;
  while (unjudged.length > 0 && unjudged[0]!.bar <= last) {
    const { bar, key, meter, chords, next: after } = unjudged[0]!;
    drumBars = [...drumBars, ...heardDrums(drums, bar, meter, clock)];
    drums = drums.filter((n) => clock.barAt(heardStep(n)) > bar);
    // (a bass: what a client passed on as one, and what was heard here in the bass's register, read over the bar's chords)
    const lows = heardBass([...bass, ...pending], bar, meter, clock, chords, after);
    bassBars = [...bassBars, ...lows];
    bass = bass.filter((n) => clock.barAt(heardStep(n)) > bar);
    const judgements = [
      ...judgeBar(
        pending,
        bar,
        key,
        'phrases',
        clock,
        hands,
        chordsInForce(clock, bar, chords, after),
      ),
      ...remote.filter((r) => r.bar === bar).map((r) => r.judgement),
    ];
    // (a lead: each motif judged, of a source not heard as a bass in the bar)
    leadBars = [...leadBars, ...heardLead(judgements, bar, new Set(lows.map((l) => l.source)))];
    // (chords: what was heard here, and played on the pad or the stab (#570), of a source not heard as a bass in the bar, read in the bar's key)
    harmonyBars = [
      ...harmonyBars,
      ...heardHarmony(
        [...pending, ...comped],
        bar,
        key,
        meter,
        clock,
        new Set(lows.map((l) => l.source)),
      ),
    ];
    comped = comped.filter((n) => clock.barAt(heardStep(n)) > bar);
    const next = muse.advance({ bar }, carried, { judgements, forget });
    carried = next.carried;
    judged.push(next.output);
    forget = false;
    hands = handsAfter(hands, pending, bar, clock);
    pending = keptAfter(pending, bar, clock);
    remote = remote.filter((r) => r.bar > bar);
    unjudged = unjudged.slice(1);
  }
  return {
    muse: carried,
    pending,
    hands,
    drums,
    drumBars,
    bass,
    bassBars,
    chords: comped,
    leadBars,
    harmonyBars,
    remote,
    forget,
    unjudged,
  };
}

/** A bar decided ahead, the energy it plays at, and the motif the lead plays in it. */
export interface ForecastBar extends DecidedBar {
  readonly barEnergy: number;
  /** A composed bar's own offer; for a bar ahead, the one standing now, which it plays unless another comes. */
  readonly offer: Offer | null;
}

/**
 * The next `count` bars from the head's bar on, as they will play unless a
 * control moves: those composed, then those the band will decide
 * (`lookAhead`). Before the start (`carried` null) they are the song from
 * bar 0.
 */
export function forecast(
  env: TransportEnv,
  carried: TransportCarried | null,
  count: number,
): ForecastBar[] {
  const meters = carried?.meters ?? SONG_METERS;
  const head = clockOf(meters).barAt(carried?.head.step ?? 0);
  const composed = (carried?.bars ?? [])
    .filter((b) => b.bar >= head)
    .slice(0, count)
    .map(({ bar, plan, chords, barEnergy, offer }) => ({ bar, plan, chords, barEnergy, offer }));
  const offer = carried?.listening.muse.offer ?? null;
  const decided = lookAhead(
    carried?.source ?? band.initial,
    (bar, clock) => bandEnvAt(env, bar, offer, clock),
    count - composed.length,
    meters,
  );
  const song = clockOf(decided.reduce((all, d) => withMeter(all, d.bar, d.plan.meter), meters));
  const ahead = decided.map((bar) => ({
    ...bar,
    offer,
    barEnergy: barEnergy(
      writtenStyle(styleAt(env.track, song.barStart(bar.bar))).energy,
      bar.plan.section.type,
      barOfSection(bar.plan.section, bar.bar),
    ),
  }));
  return [...composed, ...ahead];
}

/**
 * The next `count` bars from the head's bar on with their notes, as they
 * will play unless a control moves or the Muse offers another motif: those
 * composed already, then those the band will compose, written by running its
 * own composition forward (`band.advance`) with the motif on offer now, so a
 * bar composed later plays exactly what the preview drew unless what it reads
 * changed. Before the start (`carried` null) they are the song from bar 0.
 * It is a preview for a view to draw: nothing carries on from it.
 */
export function foresight(
  env: TransportEnv,
  carried: TransportCarried | null,
  count: number,
): BandBar[] {
  let meters = carried?.meters ?? SONG_METERS;
  const head = clockOf(meters).barAt(carried?.head.step ?? 0);
  const bars = (carried?.bars ?? []).filter((b) => b.bar >= head).slice(0, count);
  const offer = carried?.listening.muse.offer ?? null;
  let source = carried?.source ?? band.initial;
  for (let bar = carried?.nextBar ?? 0; bars.length < count; bar++) {
    const made = band.advance(bandEnvAt(env, bar, offer, clockOf(meters)), source, null);
    source = made.carried;
    meters = withMeter(meters, bar, made.output.meter);
    bars.push(made.output);
  }
  return bars;
}

/**
 * Where a moment on the clock is written: the inverse of how the steps
 * were laid, for a note a player plays along with the band. Each step lies
 * where the step before it ends and lasts its own length, so a moment falls
 * in one step, the tempo inside it is undone linearly, and the swing its
 * beat was held at is undone after. That is exactly how the transport
 * played its events, whatever the style track holds by now: the track keeps
 * only its latest glide per axis, and the steps as laid keep the rest.
 * Null for a moment outside the steps given, such as before the first,
 * after the last, or in steps a stall dropped.
 */
export function writtenAt(laid: readonly ScheduledStep[], seconds: number): number | null {
  for (let i = laid.length - 1; i >= 0; i--) {
    const step = laid[i]!;
    if (seconds >= step.seconds + step.length) return null;
    if (seconds >= step.seconds) {
      const played = step.step + (seconds - step.seconds) / step.length;
      return swingMapAt(step.swing, step.pulse.start, step.pulse.length).written(played);
    }
  }
  return null;
}

/**
 * Where each step of the song plays, as the transport lays the events of a
 * step it laid (`laid`) in a bar (`bar`): within the step's beat by the swing
 * the beat holds, past it by each beat's own swing, and then through the
 * tempo from the step. An event's onset is its step's, and its end its step
 * and length; the shadow lays the end of a note cells plays by it too (#405).
 *
 * A note that runs past its bar ends as its bar knows the song: the meters
 * up to it and its own past it (`meters`), and every beat on its bar's level,
 * at the share the track (`swing`) has there. A host composes the next bar a
 * beat ahead and a client holds it only as its first step is laid, so only
 * what the note's own bar holds ends it alike on both (#501).
 */
export function laidClock(
  laid: ScheduledStep,
  bar: { readonly bar: number; readonly plan: Pick<BandBar['plan'], 'swing' | 'share'> },
  meters: readonly MeterChange[],
  swing: SwingTrack,
  tempo: TimeMap,
): (step: number) => number {
  const song = clockOf(meters.filter((change) => change.bar <= bar.bar));
  const index = song.beatAt(laid.step);
  const held = swingMapAt(laid.swing, laid.pulse.start, laid.pulse.length);
  const beats = swingOf(barSwing(bar.plan, swing), song);
  return (x) => tempo.played(song.beatAt(x) === index ? held.played(x) : beats.played(x));
}

/** The swing a bar's beats swing on: its level, at its share where its plan gives one, else the share the track has where the beat starts. */
const barSwing =
  ({ swing: level, share }: Pick<BandBar['plan'], 'swing' | 'share'>, track: SwingTrack) =>
  (at: number): MeterSwing => ({ level, share: share ?? valueIn(SHARE, track.share, at) });

/** The transport over a source of bars. */
export function transportOver<Source, Arrived = never>(
  source: BarSource<Source, Arrived>,
): Machine<
  TransportEnv,
  TransportCarried<Source> | null,
  TransportInput<Arrived>,
  TransportOutput
> {
  return {
    initial: null,
    advance(
      env,
      carried,
      {
        now,
        until,
        heard = [],
        drums = [],
        bass = [],
        chords = [],
        judged: remote = [],
        forget = false,
        arrived = [],
        finish,
        ends,
      },
    ) {
      const { start, track, tempoMeter, swing: swingTrack = STRAIGHT_TRACK } = env;
      let head = carried?.head ?? { step: 0, seconds: start };
      let playing = source.receive(carried?.source ?? source.initial, arrived);
      let bars = [...(carried?.bars ?? [])];
      let nextBar = carried?.nextBar ?? 0;
      let beat = carried?.beat ?? null;
      let listening = carried?.listening ?? LISTENING;
      let finale = carried?.finale ?? NO_FINALE;
      let meters = carried?.meters ?? SONG_METERS;
      let song = clockOf(meters);
      // A bar composed or passed says its meter, and the clock is the song's from it on.
      const learn = (bar: number, meter: Meter) => {
        const next = withMeter(meters, bar, meter);
        if (next === meters) return;
        meters = next;
        song = clockOf(meters);
      };
      if (finish && !finale.asked) finale = { ...finale, asked: true };
      if (ends !== undefined && finale.bar === null) finale = { ...finale, bar: ends };
      // What arrives from elsewhere is heard if its bar is composed and not
      // yet heard, and it passes the gates in the bar's key; it is dropped
      // otherwise.
      const unheard = listening.unjudged[0]?.bar ?? nextBar;
      const dropped: DroppedJudgement[] = [];
      const kept = remote.filter((r) => {
        const key = listening.unjudged.find((u) => u.bar === r.bar)?.key;
        const why =
          r.bar < unheard
            ? 'late'
            : r.bar >= nextBar
              ? 'ahead'
              : !key || !admissible(r.judgement, key)
                ? 'inadmissible'
                : null;
        if (why) dropped.push({ ...r, why });
        return why === null;
      });
      // (a drum note of a bar the Muse has heard is read by no one: said, once a source and bar)
      const droppedDrums: DroppedDrums[] = [];
      for (const n of drums) {
        const bar = song.barAt(heardStep(n));
        if (bar < unheard && !droppedDrums.some((d) => d.bar === bar && d.source === n.source))
          droppedDrums.push({ bar, source: n.source });
      }
      if (
        heard.length > 0 ||
        drums.length > 0 ||
        bass.length > 0 ||
        chords.length > 0 ||
        kept.length > 0 ||
        forget
      )
        listening = {
          ...listening,
          pending: [...listening.pending, ...heard],
          drums: [...listening.drums, ...drums],
          bass: [...listening.bass, ...bass],
          chords: [...listening.chords, ...chords],
          remote: [...listening.remote, ...kept],
          forget: listening.forget || forget,
        };
      const judged: MuseOutput[] = [];
      const steps: ScheduledStep[] = [];
      const events: TimedEvent[] = [];
      const lateEvents: LateEvent[] = [];
      const passedSteps: number[] = [];
      const composed: BandBar[] = [];
      let missed = 0;
      let passed = 0;
      // The events of a step the clock passed whole, dropped late: its bar is held, as the head enters no other.
      const passedStep = (step: number) => {
        const bar = song.barAt(step);
        const held = bars.find((b) => b.bar === bar)!;
        const inBar = song.stepInBar(step);
        passedSteps.push(step);
        for (const event of held.dough) if (event.step === inBar) lateEvents.push({ bar, event });
      };

      // Compose each bar `ahead` steps before it starts: the band on the
      // last beat of the bar before. A song asked to end composes its
      // finale in place of the next bar, and no bar after it. A bar the
      // source doesn't have yet stays the next one.
      const composeAhead = () => {
        for (; song.barStart(nextBar) <= head.step + source.ahead; nextBar++) {
          if (finale.bar !== null && nextBar > finale.bar) break;
          listening = listen(listening, nextBar - LISTEN_DELAY, judged, song);
          // (the drum bars judged since the bar before reach the band once)
          const barEnv = {
            ...bandEnvAt(env, nextBar, listening.muse.offer, song),
            ...(listening.drumBars.length ? { drumsHeard: listening.drumBars } : {}),
            ...(listening.bassBars.length ? { bassHeard: listening.bassBars } : {}),
            ...(listening.leadBars.length ? { leadHeard: listening.leadBars } : {}),
            ...(listening.harmonyBars.length ? { harmonyHeard: listening.harmonyBars } : {}),
          };
          const closing = finale.asked && finale.bar === null && source.finale;
          const made: { carried: Source; bar: BandBar | null; start?: number } = closing
            ? source.finale!(barEnv, playing)
            : source.compose(barEnv, playing, now);
          playing = made.carried;
          if (made.start !== undefined && head.step === song.barStart(nextBar))
            head = { step: head.step, seconds: made.start };
          if (!made.bar) return;
          if (
            listening.drumBars.length ||
            listening.bassBars.length ||
            listening.leadBars.length ||
            listening.harmonyBars.length
          )
            listening = { ...listening, drumBars: [], bassBars: [], leadBars: [], harmonyBars: [] };
          if (closing) finale = { ...finale, bar: nextBar };
          learn(nextBar, made.bar.meter);
          const { key, meter } = made.bar.plan;
          const { chords, next } = made.bar;
          listening = {
            ...listening,
            unjudged: [...listening.unjudged, { bar: nextBar, key, meter, chords, next }],
          };
          bars.push(made.bar);
          composed.push(made.bar);
        }
      };
      if (head.step === 0 && source.ahead > 0) composeAhead();

      while (head.seconds < until) {
        if (finale.bar !== null && head.step >= song.barStart(finale.bar + 1)) {
          finale = { ...finale, ended: finale.ended ?? head.seconds };
          break;
        }
        const bar = song.barAt(head.step);

        // Steps the clock has passed are not scheduled, and a bar it has
        // wholly passed is not composed: the source passes it, the band
        // deciding the bar after as it would have. A bar reached and not yet
        // composed is composed before any step of it is laid or passed; one
        // its source doesn't have yet is held open, the head on its first
        // step, until the bar after it is due, which it must not make late.
        if (song.stepInBar(head.step) === 0 && nextBar === bar) {
          const passing = bandEnvAt(env, bar, listening.muse.offer, song);
          const known = source.meterOf?.(passing, playing) ?? null;
          const next = (known ? clockOf(withMeter(meters, bar, known)) : song).barStart(bar + 1);
          const ending = () => tempoMap(track, head, tempoMeter).played(next);
          let end = ending();
          if (end > now) {
            composeAhead();
            if (nextBar === bar) {
              end = ending();
              if (end >= until) break;
            }
          }
          if (nextBar === bar) {
            // Enough walking for one advance: the next carries on.
            if (passed === CATCH_UP) break;
            passed++;
            playing = source.pass(passing, playing);
            if (known) learn(bar, known);
            nextBar++;
            missed += next - head.step;
            head = { step: next, seconds: end };
            continue;
          }
        }
        const length = stepSeconds(valueAt('bpm', track.bpm, head.step), tempoMeter);
        if (head.seconds + length <= now) {
          missed++;
          passedStep(head.step);
          head = { step: head.step + 1, seconds: head.seconds + length };
          continue;
        }

        composeAhead();
        bars = bars.filter((b) => b.bar >= bar);
        const current = bars[0]!;
        const {
          plan: { section, key },
          chords,
        } = current;
        const chord = chordAt(chords, song.stepInBar(head.step));

        // The beat's swing is read as the beat starts, and kept: its bar's
        // level, at the share the track has there.
        const index = song.beatAt(head.step);
        const pulseStart = song.beatStart(index);
        const pulse = { start: pulseStart, length: song.beatStart(index + 1) - pulseStart };
        if (beat?.index !== index)
          beat = { index, swing: barSwing(current.plan, swingTrack)(pulseStart) };
        const laid: ScheduledStep = {
          step: head.step,
          section,
          key,
          chord,
          seconds: head.seconds,
          length,
          swing: beat.swing,
          pulse,
        };
        steps.push(laid);
        const clock = laidClock(
          laid,
          current,
          meters,
          swingTrack,
          tempoMap(track, head, tempoMeter),
        );

        for (const event of current.dough) {
          if (event.step !== song.stepInBar(head.step)) continue;
          const seconds = clock(head.step);
          if (seconds < now) {
            lateEvents.push({ bar, event });
            continue;
          }
          events.push({
            bar,
            event,
            seconds,
            duration: clock(head.step + event.length) - seconds,
          });
        }
        head = { step: head.step + 1, seconds: head.seconds + length };
      }
      return {
        carried: { head, source: playing, bars, nextBar, beat, listening, finale, meters },
        output: {
          steps,
          events,
          lateEvents,
          passedSteps,
          composed,
          missed,
          judged,
          dropped,
          droppedDrums,
        },
      };
    },
  };
}

/** The transport over the band: Jambot on its own, and a host. */
export const transport = transportOver(bandSource);
