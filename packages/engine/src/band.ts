/**
 * The band: the machine at bar rate.
 *
 * It reads the seed, the bar, the style where the bar starts and the key the
 * players wish for. It reads the style as the score writes it, on a grid of
 * 3 decimals (`writtenStyle`, C7), so a bar states exactly the style it was
 * composed from. Each bar it plays one bar and decides the next: its
 * section's plan (form, key and theme), advanced when the bar starts a
 * section and held for its eight bars, and its chords. So a part can lead
 * into the next bar's chords, and what it leads into is what plays. A
 * section is planned, and a bar's chords coloured, from the style and the
 * wish where the bar before starts; bar 0 decides itself.
 *
 * It carries the plan's state, the bar it decided, the harmonic history of
 * the bars it decided (`history.ts`), which a section's plan reads to move
 * the key itself (#169), and what its parts carry. Where it has a learned
 * layer and rhythms, it carries the Muse's ear too (#401, `GrooveEar`): each
 * bar the drummer plays on a miss, and each bar players played on drums
 * that the Muse heard, so a section's grooves are filed where the next is
 * planned; and with bass lines (#423), the bass's own bars on a miss and
 * each bar players played as a bass; and with lead lines (#424), the lead's
 * own bars on a miss (`inventedBar`) and each player's motif, the lead's own
 * filed only in a section a player answered, where she heard a motif; and
 * with harmonies (#425), each player's bars of chords, kept a section longer,
 * since a progression is filed once all eight of its bars are heard. A bar is heard as it is decided past,
 * played or passed, so a forecast files as the band will. The bass plays
 * from the line its section's plans found (`PlanCarried.bassFragment`), as
 * the drummer from its rhythm; and with lead lines (#424), the lead's own
 * bars on a miss and each player's motif, the lead playing the line its
 * section's plans found (`PlanCarried.leadFragment`) as its phrase.
 * The parts play side by side from the same bar: the drums, the bass, the
 * comp and the lead. What they write, the band plays through the
 * performance (`performer.ts`, T4).
 *
 * Since what it decides reads only the seed, the bar, the style and the
 * wish, the bars ahead can be decided before they play (`lookAhead`): as
 * long as nobody moves a control, the forecast is what plays.
 */

import { type Meter, stepsOf } from '@jambot/theory';
import { chordsOn } from './chords.ts';
import type { BarEnv } from './bar.ts';
import { type BarChord, barChords } from './chords.ts';
import { bass, playBass } from './bass.ts';
import { type LineNote, type LineRepository, sectionNotes } from './bass-query.ts';
import { comp } from './comp.ts';
import { type LeadCarried, inventedBar, lead, playLead } from './lead.ts';
import { type LeadRepository, leadPhrase } from './lead-query.ts';
import { type HeardLeadBar, type LeadBar, SOLOIST, leadOf } from './muse-lead.ts';
import type { HarmonyRepository } from './harmony-query.ts';
import { type HeardHarmonyBar, sectionHarmony } from './muse-harmony.ts';
import { drums } from './drums.ts';
import { cadence, finale } from './ending.ts';
import {
  type DoughNote,
  type MeterChange,
  SONG_METER,
  type SongClock,
  type WrittenNote,
  clockOf,
  withMeter,
} from './events.ts';
import { SECTION_BARS, barEnergy, barOfSection, sectionBars, sectionStart, slid } from './form.ts';
import type { HeardBars } from './facet.ts';
import { type HarmonicWeights, NO_HISTORY, foldBar } from './history.ts';
import type { KeyWish } from './key.ts';
import type { Machine } from './machine.ts';
import type { LearnedLayer } from './layer.ts';
import type { MeterRepository } from './meter-query.ts';
import { grooveBar } from './groove.ts';
import type { HeardDrumBar } from './muse-groove.ts';
import { BASSIST, type HeardLineBar, lineOf } from './muse-line.ts';
import { type FragmentHit, type RhythmRepository, sectionHits } from './rhythm-query.ts';
import type { Offer } from './muse.ts';
import { perform } from './performer.ts';
import { KEPT_BARS, type Loop, replayOf } from './replay.ts';
import { type Plan, type PlanCarried, planner } from './plan.ts';
import { type Style, writtenStyle } from './style.ts';
import { styleShifted } from './rotation.ts';
import { type MeterSwing, STRAIGHT } from './swing.ts';

export interface BandEnv {
  readonly seed: number;
  /** Counted from the song's start. */
  readonly bar: number;
  /** The style where the bar starts. */
  readonly style: Style;
  /** The key the players wish for, which a section boundary moves toward. */
  readonly wish: KeyWish;
  /** The meter asked for, which a section boundary takes (#261); where none is, the repository's (#375), or the song's 4/4. */
  readonly meter?: Meter | undefined;
  /**
   * The meter's swing asked for (#360): its level, which a section boundary
   * takes as it takes the meter, and its share where the bar starts, which
   * the bar plays at once. Straight where none is.
   */
  readonly swing?: MeterSwing | undefined;
  /** The repository the composer asks for a section's meter where none is asked for (#375). */
  readonly repository?: MeterRepository | undefined;
  /** What the host has learned, which the song starts from (#398); the plans carry it on from the first section. */
  readonly layer?: LearnedLayer | undefined;
  /** The repository the composer asks for a section's rhythm, which the drummer plays from (#397). */
  readonly rhythms?: RhythmRepository | undefined;
  /** The motif the Muse offers, which the lead settles on (#79). */
  readonly offer: Offer | null;
  /** How restless the held parts play (`BarEnv.restless`, #536): the homeostat's lean past entropy 1; none where absent. */
  readonly restless?: number | undefined;
  /** How bored the homeostat is, 0 to 1 (`boredOf`, #656): how often the drums and the bass leave the part they found; not at all where absent. */
  readonly bored?: number | undefined;
  /**
   * What players played on drums in bars the Muse heard since the bar before
   * (#401, `heardDrums`): each bar of the section playing joins what she
   * files at its end. None where nobody played drums.
   */
  readonly drumsHeard?: readonly HeardDrumBar[] | undefined;
  /** The session the band plays in, which a groove filed is tagged with (#401). */
  readonly session?: string | undefined;
  /** The repository the composer asks for a section's bass line, which the bass plays from (#423). */
  readonly bassLines?: LineRepository | undefined;
  /**
   * What players played as a bass in bars the Muse heard since the bar before
   * (#423, `heardBass`), each read as a line over its bar's chords: each bar
   * of the section playing joins what she files at its end.
   */
  readonly bassHeard?: readonly HeardLineBar[] | undefined;
  /** The repository the composer asks for a section's lead line, which the lead plays from (#424). */
  readonly leads?: LeadRepository | undefined;
  /**
   * What players played as a lead in bars the Muse heard since the bar
   * before (#424, `heardLead`), each motif she judged as a line: each bar of
   * the section playing joins what she files at its end.
   */
  readonly leadHeard?: readonly HeardLeadBar[] | undefined;
  /** The repository the composer asks for a section's theme, which the band plays (#425). */
  readonly harmonies?: HarmonyRepository | undefined;
  /**
   * What players played as chords in bars the Muse heard since the bar
   * before (#425, `heardHarmony`), each read as slots of its key: each bar
   * joins what she files a section after its own ends.
   */
  readonly harmonyHeard?: readonly HeardHarmonyBar[] | undefined;
  /**
   * A window of bars played again (#628, `replay.ts`): in a bar it covers, the
   * band plays the bar it kept again, and carries on as it was; where it
   * ends, it goes on with the bar it had decided next. None plays no loop.
   */
  readonly loop?: Loop | undefined;
}

/** What the Muse heard of one member in the section playing: the member's own bars where it played its own on a miss, and each player's. */
export interface HeardSection<Bar> {
  readonly own: readonly Bar[];
  readonly players: readonly HeardBars<Bar>[];
}

/**
 * What the Muse has heard in the section playing (#401, #423), for her to
 * file at its end, a member at a time: on drums, the drummer's bars where it
 * invents on a miss, and each player's; as a bass, the bass's where it plays
 * its own, and each player's. Kept only where the band has a layer to file
 * in and a repository of the member's. The bass's own bar is heard once the
 * bar after it is decided (`unheard`), since it leads into that bar's chords;
 * so the section's last bar, which leads into the next section's, is decided
 * after the section is filed, and isn't heard.
 */
export interface Ear {
  /** The index of the section it heard. */
  readonly section: number;
  /** Its section's first bar and its count of bars (#777). */
  readonly start: number;
  readonly bars: number;
  /** The section before's first bar and count of bars, where an ear heard it: its chords are filed once this one ends. */
  readonly earlier: { readonly start: number; readonly bars: number } | null;
  readonly drums: HeardSection<readonly FragmentHit[]>;
  readonly bass: HeardSection<readonly LineNote[]>;
  readonly lead: HeardSection<LeadBar>;
  /** The bass's own bar heard last, waiting for the chords of the bar after it. */
  readonly unheard: BarEnv | null;
  /**
   * The bars the lead played its own in, as it read them: the Muse hears
   * them (`inventedBar`) only at the section's end, and only where a player
   * answered, since only then are they filed (#424).
   */
  readonly leadBars: readonly BarEnv[];
  /**
   * Each player's bars heard as chords (#425), of the section playing and
   * the one before: a section's progression is filed once the next is
   * planned, when its last bars have been heard.
   */
  readonly harmony: readonly HeardHarmonyBar[];
}

/** Nothing heard of a member yet. */
const NOTHING_HEARD: HeardSection<never> = { own: [], players: [] };

/** A bar as decided the bar before: its section's plan and its chords. */
export interface DecidedBar {
  readonly bar: number;
  readonly plan: Plan;
  readonly chords: readonly BarChord[];
}

/** What each part carries from bar to bar. The drums carry nothing. */
export interface PartsCarried {
  /** The bass's last note. */
  readonly bass: number;
  /** The comp's last voicing. */
  readonly comp: readonly number[] | null;
  /** The lead's last note, its phrase and its themes' melodies. */
  readonly lead: LeadCarried;
}

export interface BandCarried {
  /** The section plan's carried state: the latest section planned, and the themes. */
  readonly plans: PlanCarried;
  /** The bar the band plays next, decided. */
  readonly next: DecidedBar | null;
  /** The harmonic history, up to and including the bar decided next. */
  readonly history: HarmonicWeights;
  readonly parts: PartsCarried;
  /** What the Muse has heard played in the section playing (#401, #423); null before a bar is heard, or with nothing to file in. */
  readonly ear: Ear | null;
  /** The last bars the band decided, `KEPT_BARS` of them, a bar played again among them as heard, to play again in a loop (#628). */
  readonly kept: readonly KeptBar[];
  /** The bar the band plays next on the song's clock: the bar decided next's, except where a loop put that bar off (#628). */
  readonly nextBar: number;
}

/** A bar the band decided, kept to play again (#628): as decided, the plans as of it, and as played, where it was played rather than passed or looked ahead to. */
export interface KeptBar {
  readonly decided: DecidedBar;
  readonly plans: PlanCarried;
  readonly played: BandBar | null;
}

/**
 * One bar as the band plays it: everything its parts read, the notes they
 * write, and each played by a performer, dough-shaped (#107, #129).
 */
export interface BandBar extends BarEnv {
  readonly written: readonly WrittenNote[];
  /** The written notes, each played by a performer. */
  readonly dough: readonly DoughNote[];
  /**
   * The fragments its section's plans took that the plan doesn't carry (#731): the progression, the bass line and the
   * lead line, by id, each null where the band wrote its own; the drums' is the plan's `rhythmFragment`. The score
   * writes each as its `from` line (`section-text.ts`), so a client reads it there; a bar a score states, a finale's,
   * or one played again on a passed bar names none.
   */
  readonly derivedFrom?: DerivedFrom;
}

/** What a section's progression, bass line and lead line are taken from, by id; null where the band wrote its own. */
export interface DerivedFrom {
  readonly harmony: string | null;
  readonly bass: string | null;
  readonly lead: string | null;
}

const INITIAL: BandCarried = {
  plans: planner.initial,
  next: null,
  history: NO_HISTORY,
  parts: { bass: bass.initial, comp: comp.initial, lead: lead.initial },
  ear: null,
  kept: [],
  nextBar: 0,
};

/** The drummer's source, as a groove it invented is filed (#401); the bass's is `BASSIST` (#423). */
export const DRUMMER = 'drummer';

/**
 * Decide a bar from the style and wish where the bar composed now starts:
 * its plan, advanced at a section's first bar from the history so far, and
 * its chords, which the history then folds in.
 */
function decide(
  {
    seed,
    style,
    bored,
    wish,
    meter,
    swing = STRAIGHT,
    repository,
    layer,
    rhythms,
    session,
    bassLines,
    leads,
    harmonies,
  }: BandEnv,
  bar: number,
  plans: PlanCarried,
  history: HarmonicWeights,
  ear: Ear | null = null,
): { plans: PlanCarried; decided: DecidedBar; history: HarmonicWeights } {
  // A section starts where the one before ends, or a whole number of its lengths on, where a held loop let the clock
  // pass its end (#628, #777): on a song of 8-bar sections, every eighth bar.
  const before = plans.before?.section;
  const since = before ? bar - sectionStart(before) : 0;
  const starts = !before || (since >= sectionBars(before) && since % sectionBars(before) === 0);
  const index = before ? before.index + since / sectionBars(before) : 0;
  const next = starts
    ? planner.advance(
        {
          seed,
          index,
          start: bar,
          style,
          bored,
          wish,
          history,
          meter,
          swing: swing.level,
          repository,
          layer,
          rhythms,
          heard: ear && ear.section === index - 1 ? heardOf(ear.drums, DRUMMER) : [],
          session,
          share: swing.share,
          bassLines,
          bassHeard: ear && ear.section === index - 1 ? heardOf(ear.bass, BASSIST) : [],
          leads,
          // (the lead's own only where players answered it: a section where she heard a player's motif)
          leadHeard:
            ear && ear.section === index - 1 && ear.lead.players.length
              ? heardOf({ ...ear.lead, own: leadOwn(ear.leadBars) }, SOLOIST)
              : [],
          harmonies,
          harmonyHeard: ear?.earlier
            ? sectionHarmony(ear.harmony, ear.earlier.start, ear.earlier.bars)
            : [],
        },
        plans,
        null,
      ).carried
    : plans;
  const plan = next.before!;
  const { key, theme } = plan;
  const chords = barChords({
    seed,
    barInSection: barOfSection(plan.section, bar),
    key,
    theme,
    harm: style.harm,
  });
  return { plans: next, decided: { bar, plan, chords }, history: foldBar(history, chords) };
}

/** A bar's swing: its section's level, at its section's share where the repository gave it, else the share asked for where it starts. */
const barSwing = ({ swing = STRAIGHT }: BandEnv, plan: Plan): MeterSwing => ({
  level: plan.swing,
  share: plan.share ?? swing.share,
});

/**
 * A bar's environment as its parts read it, from the band's and the bar decided; `next` the chords of the bar after. A
 * mix's style shift moves the style the bar is written and played at (#547 step 2b), on the score's grid, so the band
 * resolves and performs there; the planner composed it at the style unshifted.
 */
function barEnvOf(env: BandEnv, here: DecidedBar, next: readonly BarChord[]): BarEnv {
  const barInSection = barOfSection(here.plan.section, env.bar);
  const style = here.plan.mix
    ? writtenStyle(styleShifted(env.style, here.plan.mix.shift))
    : env.style;
  return {
    seed: env.seed,
    bar: env.bar,
    meter: here.plan.meter,
    plan: here.plan,
    barInSection,
    style,
    swing: barSwing(env, here.plan),
    barEnergy: barEnergy(style.energy, here.plan.section.type, barInSection),
    chords: here.chords,
    next,
    offer: env.offer,
    ...(env.restless === undefined ? {} : { restless: env.restless }),
  };
}

/** A plan as the bar plays it where the drummer leaves the rhythm it found (#656, `Plan.ownParts`): none, and no clave beside it. */
function withoutRhythm({ rhythmFragment, claveFragment, ...plan }: Plan): Plan {
  void rhythmFragment;
  void claveFragment;
  return plan;
}

/** The lead's own bars as the Muse hears them: each a line over its key, those it rested in left out, each a phrase of its own (no origin). */
const leadOwn = (bars: readonly BarEnv[]): LeadBar[] =>
  bars
    .map((b, i) => ({ bar: i, notes: leadOf(inventedBar(b), b.plan.key) }))
    .filter((line) => line.notes.length > 0);

/** What the Muse heard of a member, as the planner files it: the member's own first, under its source, then each player's. */
const heardOf = <Bar>(section: HeardSection<Bar>, member: string): HeardBars<Bar>[] => [
  ...(section.own.length ? [{ source: member, bars: section.own }] : []),
  ...section.players,
];

/** A member's heard section with a player's bar added, in the section playing. */
function withPlayer<Bar>(heard: HeardSection<Bar>, source: string, bar: Bar): HeardSection<Bar> {
  const players = [...heard.players];
  const at = players.findIndex((p) => p.source === source);
  if (at === -1) players.push({ source, bars: [bar] });
  else players[at] = { source, bars: [...players[at]!.bars, bar] };
  return { ...heard, players };
}

/**
 * The Muse's ear after the bar `here` (#401, #423), given the plans as of
 * it: where the band has a layer and a member's repository, the member's own
 * bar where its section found no fragment, as it plays it (the drums, each
 * hit at its performer's velocity, reading no bar after; the bass's bar
 * before, once `here`'s chords are what it led into, as a line over its
 * chords), and each player's bar heard in the same section. A new section
 * starts a new ear.
 */
function heard(env: BandEnv, here: DecidedBar, plans: PlanCarried, ear: Ear | null): Ear | null {
  if ((!env.rhythms && !env.bassLines && !env.leads && !env.harmonies) || plans.layer === null)
    return null;
  const { index: section } = here.plan.section;
  const start = sectionStart(here.plan.section);
  const bars = sectionBars(here.plan.section);
  const inSection = (bar: number) => bar >= start && bar < start + bars;
  let now: Ear =
    ear?.section === section
      ? ear
      : {
          section,
          start,
          bars,
          earlier: ear?.section === section - 1 ? { start: ear.start, bars: ear.bars } : null,
          drums: NOTHING_HEARD,
          bass: NOTHING_HEARD,
          lead: NOTHING_HEARD,
          unheard: null,
          leadBars: [],
          // (the chords heard in the section before stay, to be filed once this one's next is planned)
          harmony:
            ear?.section === section - 1 ? ear.harmony.filter((h) => h.bar >= ear.start) : [],
        };
  if (now.unheard) {
    const bar = { ...now.unheard, next: here.chords };
    const played = playBass(bar, bass.initial).output;
    const line = lineOf(played, chordsOn(bar.chords, bar.meter), chordsOn(bar.next, bar.meter));
    now = { ...now, bass: { ...now.bass, own: [...now.bass.own, line] }, unheard: null };
  }
  if (env.rhythms && here.plan.rhythmFragment === undefined) {
    const bar = barEnvOf(env, here, []);
    const hits = drums(bar).map((n) => ({
      role: n.role!,
      note: n.note,
      step: n.step,
      velocity: perform(bar, n).velocity,
    }));
    now = { ...now, drums: { ...now.drums, own: [...now.drums.own, hits] } };
  }
  if (env.bassLines && plans.bassFragment === null)
    now = { ...now, unheard: barEnvOf(env, here, []) };
  if (env.leads && plans.leadFragment === null)
    now = { ...now, leadBars: [...now.leadBars, barEnvOf(env, here, [])] };
  for (const { source, bar, hits } of env.drumsHeard ?? [])
    if (inSection(bar)) now = { ...now, drums: withPlayer(now.drums, source, hits) };
  for (const { source, bar, notes } of env.bassHeard ?? [])
    if (inSection(bar)) now = { ...now, bass: withPlayer(now.bass, source, notes) };
  for (const { source, bar, notes, origin, confidence } of env.leadHeard ?? [])
    if (inSection(bar))
      now = { ...now, lead: withPlayer(now.lead, source, { bar, origin, notes, confidence }) };
  if (env.harmonies) {
    const chords = (env.harmonyHeard ?? []).filter(
      (h) => h.bar >= (now.earlier?.start ?? start - SECTION_BARS),
    );
    if (chords.length) now = { ...now, harmony: [...now.harmony, ...chords] };
  }
  return now;
}

/** The environment as the band reads it: its style as the score writes it (C7). */
const read = (env: BandEnv): BandEnv => ({ ...env, style: writtenStyle(env.style) });

/**
 * The bar to play now, the plans as of it, and the carried state with the
 * bar after it decided. In a loop (`env.loop`) it is the bar a lap before,
 * as heard, played again (`replayed`), kept as heard so the next lap finds
 * it. With the song held, the plans are as they were and the bar decided
 * next moves on with the clock, so where the loop lets go it is played
 * there, a repeat sign inserted (#628); with the song running beneath, the
 * band decides the bar as if it passed it (#629). With `replay` false, as for the song's last bar, the
 * loop plays nothing again.
 */
function step(
  env: BandEnv,
  carried: BandCarried,
  replay = true,
): { here: DecidedBar; at: PlanCarried; carried: BandCarried; replayed?: KeptBar } {
  const again = replay ? replayOf(env.loop, env.bar) : null;
  const kept = again === null ? undefined : carried.kept.find((k) => k.decided.bar === again);
  if (kept) {
    const here = { ...kept.decided, bar: env.bar };
    const played = kept.played && { ...kept.played, bar: env.bar };
    // Held, the bar decided next moves on with the clock, so wherever the loop lets go it plays
    // there; running beneath, the band decides the bar as it passes one.
    const beneath =
      env.loop!.song === 'runs' ? step(env, carried, false).carried : held(carried, env.bar + 1);
    return {
      here,
      at: kept.plans,
      carried: {
        ...beneath,
        kept: [...carried.kept, { decided: here, plans: kept.plans, played }].slice(-KEPT_BARS),
      },
      replayed: kept,
    };
  }
  let { plans, history } = carried;
  let here = carried.next;
  if (!here) {
    if (env.bar !== 0) throw new Error(`band: bar ${env.bar}, but the song starts at bar 0`);
    ({ plans, decided: here, history } = decide(env, 0, plans, history));
  } else if (here.bar !== env.bar)
    throw new Error(`band: bar ${env.bar}, but the band decided bar ${here.bar} next`);
  // The bar is heard before the next is decided, so a section's last bar joins what is filed at its end.
  const ear = heard(env, here, plans, carried.ear);
  const after = decide(env, env.bar + 1, plans, history, ear);
  return {
    here,
    at: plans,
    carried: {
      ...carried,
      plans: after.plans,
      next: after.decided,
      history: after.history,
      ear,
      kept: [...carried.kept, { decided: here, plans, played: null }].slice(-KEPT_BARS),
      nextBar: env.bar + 1,
    },
  };
}

/**
 * The band held while a loop plays (#628): the bar it decided next moves on with the clock to `bar`, and its section
 * with it (`slid`, #821), so where the loop lets go that section plays on from where it was; a section held for a
 * whole number of its lengths, as an 8-bar section under an 8-bar repeat, is as it was.
 */
function held(carried: BandCarried, bar: number): BandCarried {
  const next = carried.next;
  if (!next) return { ...carried, nextBar: bar };
  const by = bar - next.bar;
  const section = slid(next.plan.section, by);
  const plan = { ...next.plan, section };
  const before = carried.plans.before;
  const plans =
    before && before.section.index === section.index
      ? { ...carried.plans, before: { ...before, section } }
      : carried.plans;
  return { ...carried, plans, next: { ...next, bar, plan }, nextBar: bar };
}

/** The kept bars with the one played last, `bar`, as played. */
const withPlayed = (kept: readonly KeptBar[], bar: BandBar): KeptBar[] =>
  kept.map((k) => (k.decided.bar === bar.bar ? { ...k, played: bar } : k));

/**
 * The band past a bar it doesn't play, as when the clock has passed it: the
 * plan and the chords move on as if it had played. The parts don't play it,
 * so they carry on from where they were: what they carry is register, and
 * it resumes from the last note heard.
 */
export function passBar(env: BandEnv, carried: BandCarried): BandCarried {
  return step(read(env), carried).carried;
}

/**
 * The next `count` bars as the band will decide them, from the bar it
 * plays next (bar 0 before the song starts), a loop's bars played again
 * among them (#628): their plans and chords,
 * without the parts. It runs the band's own decisions forward, as passing
 * those bars does, reading the environment of each bar from `envAt`, given
 * the song's clock as far as the bars before it are known: `meters` are
 * those already laid, and each bar decided adds its own (#261).
 */
export function lookAhead(
  carried: BandCarried,
  envAt: (bar: number, clock: SongClock) => BandEnv,
  count: number,
  meters: readonly MeterChange[] = [{ bar: 0, meter: SONG_METER }],
): DecidedBar[] {
  return plannedAhead(carried, envAt, count, meters).map((p) => p.bar);
}

/**
 * `lookAhead`, each bar with the plans' state as of it, which holds what a
 * bar's plan doesn't carry to a session's clients: the bass line its
 * section plays from (`PlanCarried.bassFragment`, #423).
 */
export function plannedAhead(
  carried: BandCarried,
  envAt: (bar: number, clock: SongClock) => BandEnv,
  count: number,
  meters: readonly MeterChange[] = [{ bar: 0, meter: SONG_METER }],
): { readonly bar: DecidedBar; readonly plans: PlanCarried }[] {
  const bars: { bar: DecidedBar; plans: PlanCarried }[] = [];
  let changes = meters;
  for (let bar = carried.nextBar; bars.length < count; bar++) {
    const { here, at, carried: after } = step(read(envAt(bar, clockOf(changes))), carried);
    bars.push({ bar: here, plans: at });
    changes = withMeter(changes, bar, here.plan.meter);
    carried = after;
  }
  return bars;
}

export const band: Machine<BandEnv, BandCarried, null, BandBar> = {
  initial: INITIAL,
  advance(given, carried) {
    const env = read(given);
    const { here, at, carried: after, replayed } = step(env, carried);
    if (replayed) {
      // A bar played again is the bar as it played, on this bar of the clock; one passed plays nothing.
      const again = replayed.played
        ? { ...replayed.played, bar: env.bar }
        : playBar(barEnvOf(env, here, here.chords), []);
      return { carried: after, output: again };
    }
    const own = here.plan.ownParts ?? [];
    const bar = barEnvOf(
      env,
      own.includes('drums') ? { ...here, plan: withoutRhythm(here.plan) } : here,
      after.next!.chords,
    );
    const { barInSection } = bar;
    const bassFragment = own.includes('bass') ? null : at.bassFragment;
    const line = env.bassLines
      ? sectionNotes(
          env.bassLines,
          bassFragment ?? undefined,
          bar.meter,
          barInSection,
          stepsOf(bar.meter),
          after.plans.layer ?? undefined,
        )
      : null;
    const bassline = playBass(bar, carried.parts.bass, line);
    const comping = comp.advance(bar, carried.parts.comp, null);
    const figure = env.leads
      ? leadPhrase(
          env.leads,
          at.leadFragment ?? undefined,
          bar.meter,
          stepsOf(bar.meter),
          after.plans.layer ?? undefined,
          bar.style,
        )
      : null;
    const keyed =
      figure !== null &&
      at.leadFragment != null &&
      (env.leads?.keyed?.(at.leadFragment, after.plans.layer ?? undefined) ?? false);
    const melody = playLead(bar, carried.parts.lead, figure, at.leadFragment ?? undefined, keyed);
    const parts = { bass: bassline.carried, comp: comping.carried, lead: melody.carried };
    const hitsOf = (id: string | undefined) =>
      env.rhythms
        ? sectionHits(
            env.rhythms,
            id,
            bar.meter,
            barInSection,
            stepsOf(bar.meter),
            after.plans.layer ?? undefined,
          )
        : null;
    const rhythm = hitsOf(bar.plan.rhythmFragment);
    const clave = hitsOf(bar.plan.claveFragment) ?? [];
    const written = [
      ...grooveBar(bar, drums(bar), rhythm, clave),
      ...bassline.output,
      ...comping.output,
      ...melody.output,
    ];
    const derivedFrom: DerivedFrom = {
      harmony: at.progressionFragment,
      bass: bassFragment,
      lead: at.leadFragment,
    };
    const output = { ...playBar(bar, written), derivedFrom };
    return { carried: { ...after, parts, kept: withPlayed(after.kept, output) }, output };
  },
};

/**
 * The band's last bar: the one it plays instead of the next, which closes
 * the song on a cadence (`ending.ts`). It is decided as any bar is, so its
 * section and key are the plan's, and then its chords are the cadence in
 * that key. The band goes on from it as from any bar, its plan and history
 * moved on, so a forecast from the state it leaves still runs; the parts
 * carry what they did, as the song's end wrote nothing they lead from.
 * Inside a loop it closes in the key of the lap playing (#628).
 */
export function finaleBar(
  given: BandEnv,
  carried: BandCarried,
): { carried: BandCarried; bar: BandBar } {
  const env = read(given);
  // Inside a loop the song closes in the lap's key, and goes on from the bar the loop put off.
  const lap = step(env, carried).replayed;
  const { here: next, carried: after } = step(env, carried, false);
  const here = lap ? { ...lap.decided, bar: env.bar } : next;
  // (the ending read in the section's meter, as its notes are; what follows it is its landing, its last chord)
  const chords = cadence(here.plan.key, here.plan.endingFragment, here.plan.meter);
  const bar: BarEnv = { ...barEnvOf(env, here, [chords.at(-1)!]), chords };
  return { carried: after, bar: playBar(bar, finale(bar, carried.parts)) };
}

/**
 * A bar's written notes as the band plays them: each through a performer.
 * It is where writing ends and playing starts, so a bar written elsewhere
 * (a host's) plays here exactly as the band that wrote it would play it.
 */
export function playBar(bar: BarEnv, written: readonly WrittenNote[]): BandBar {
  return { ...bar, written, dough: written.map((note) => perform(bar, note)) };
}
