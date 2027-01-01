/**
 * A client's band, as version 2 of the session contract has it (#553): it
 * plays the scores a host tells, on the clock the conducts give, and none of
 * the band's own notes.
 *
 * The follower is a source of bars for the transport (`BarSource`), and
 * gives each bar as the transport lays its first step. What arrives is each bar's conduct, and what the latest score
 * that states a bar states of it (`StatedBar`), once the client has read it:
 * a score is compiled off the page's thread, so a bar's statement arrives
 * as `reading` when the score is told and as what it states once read.
 *
 * A bar plays from its score only where its conduct carries the digest the
 * score foresaw for it; otherwise it is lacked, and said so (`said`). A bar no
 * score states (none told, or one that says why it can't) plays silent, and
 * is said and counted (`silent`). Each is said as the contract's `lacked`
 * names why (`LACKED_AS`), which a client tells its host.
 *
 * A bar that can't play as it is due is held open (`due`), since what it lacks
 * may still come: a score written again about a beat before its bar is read
 * late on a slow machine (#856). Once it can play, it is entered from the step
 * the clock is at, and said `late` where its start had passed. One that can't
 * by the time the bar after is due is passed, and said for what it lacked last:
 * nothing is laid in it, and the conduct of the bar after sets the clock again.
 *
 * The page's own player (#711) is handed each bar as its band composed it
 * too (`composed`), which no client is: where no score can play the bar, it
 * gives the band's own, whose notes the transport then lays, so a band alone
 * or hosting never falls silent for a bar while its score is written again.
 * Such a bar is neither lacked nor silent; the shadow counts it as a gap.
 *
 * The bar it gives is the score's, framed by the conduct (the contract's
 * feel frame): its seed, entropy and offer the conduct's, its meter, swing
 * and key the score's, its section and energy the score's at the bar's place,
 * its `artic` and `sync` the score's `&style` there, and the rest of its
 * style the host's track where the bar starts. It writes no notes: what plays
 * in it is cells' (`shadow.ts` in the app), so the band's own events never
 * play on this path. It names no chords, theme or melodic scale, which a
 * score states only as its lines (the harmony a client folds is what cells
 * plays of it, `foldHeard`).
 */

import {
  type BandBar,
  type BarSource,
  type Key,
  type MeterSwing,
  SECTION_BARS,
  type SectionType,
  bounded,
  themeKind,
} from '@jambot/engine';
import type { Meter } from '@jambot/theory';
import type { BarConduct, LackedWhy, SectionBounds, SectionScore } from './protocol.ts';

/**
 * How many bars back a client keeps the scores and conducts it was told (#553, #626): a looper's or a section lock's
 * window, the longest the band keeps, two 8-bar sections' worth (#821, past a twelve-bar blues section's 12).
 */
export const KEPT_BARS = 2 * SECTION_BARS;

/** How many of the latest bars lacked or silent a follower says, the latest. */
export const SAID_KEPT = 8;

/** What a score states of one of its bars, as a client read it. */
export interface ScoreBarFrame {
  readonly meter: Meter;
  readonly swing: MeterSwing;
  readonly key: Key;
  readonly section: SectionType;
  readonly energy: number;
  readonly artic: number;
  readonly sync: number;
  /** The section's own bounds, where its score said them (minor 5, #820); the 8-bar grid's where it didn't. */
  readonly bounds?: SectionBounds;
}

/** What a client read of a score: its meter, swing and key, and each bar's style, or why it can't play from it. */
export type ScoreRead =
  | {
      readonly frame: {
        readonly meter: Meter;
        readonly swing: MeterSwing;
        readonly key: Key;
        readonly styles: readonly { readonly artic: number; readonly sync: number }[];
      };
    }
  | { readonly lacks: string };

/**
 * A bar as the latest score told that states it leaves it: the digest it foresaw for the bar, and what it states of
 * it (`stated`), or that it is still being read (`reading`), states nothing (`unstated`, the bar plays silent), or
 * can't be played here (`lacking`: it locks a fragment the client lacks, or cells couldn't read it).
 */
export type StatedBar =
  | (BarStated & { readonly kind: 'stated'; readonly frame: ScoreBarFrame })
  | (BarStated & { readonly kind: 'reading' })
  | (BarStated & { readonly kind: 'unstated'; readonly why: string })
  | (BarStated & { readonly kind: 'lacking'; readonly why: string });

/** A bar a score states, and the digest it foresaw for it. */
interface BarStated {
  readonly bar: number;
  readonly foreseen: string;
}

/**
 * What reaches a follower: a bar's conduct, what a score states of a bar, or, for the page's own player alone, the bar
 * as its band composed it, which plays where no score can.
 */
export type ScoreArrival =
  | { readonly conduct: BarConduct }
  | { readonly stated: StatedBar }
  | { readonly composed: BandBar };

/** A bar lacked, entered late or silent: why, as the contract's `lacked` names it, and in words: what a client says of it, and tells its host. */
export interface Said {
  readonly bar: number;
  readonly why: LackedWhy;
  readonly text: string;
}

export interface ScoreFollowCarried {
  /** The conducts of bars not played yet, in order. */
  readonly conducts: readonly BarConduct[];
  /** The bars not played yet as the page's own band composed them, in order: none on a client. */
  readonly composed: readonly BandBar[];
  /** What the latest score that states each bar states of it, by bar, from `KEPT_BARS` back on. */
  readonly stated: Readonly<Record<number, StatedBar>>;
  /** The bar held open, and why it can't play yet: what is said of it if it is passed. None where the bar due plays. */
  readonly due: Said | null;
  /** How many bars were lacked, in whole or up to where they were entered late: no conduct came, its score was still being read or can't be played, or its digest wasn't the score's. */
  readonly lacked: number;
  /** How many bars played silent: no score stated them. */
  readonly silent: number;
  /** The latest bars lacked or silent, with why (`SAID_KEPT`). */
  readonly said: readonly Said[];
}

/** Why a bar is lacked or silent, as a client says it. */
export const SAYS = {
  noConduct: 'no conduct came for it',
  noScore: 'no score states it',
  reading: 'its score was still being read',
  digest: 'its conduct’s digest is not the one its score foresaw',
  entered: 'it came late, and was entered under way',
} as const;

/**
 * Each way a follower lacks a bar, as the session contract's `lacked` names why (version 2, minor 2): a bar whose
 * conduct didn't come or whose score was still being read when it was due came too late to play (`late`), and so did one
 * entered under way; one no
 * score states, none told or one `unstated`, plays silent (`silent`); one whose conduct's digest isn't its score's
 * is `digest`; one whose score can't be played here, as it locks a fragment the client lacks or cells reads no frame
 * in it, is `lock`.
 */
export const LACKED_AS = {
  noConduct: 'late',
  reading: 'late',
  entered: 'late',
  noScore: 'silent',
  unstated: 'silent',
  digest: 'digest',
  lacking: 'lock',
} as const satisfies Readonly<Record<keyof typeof SAYS | 'unstated' | 'lacking', LackedWhy>>;

/** Each bar a score states, as it leaves it once read, or while it is read. */
export function statedBars(
  score: Pick<
    SectionScore,
    'bar' | 'section' | 'text' | 'unstated' | 'energy' | 'foreseen' | 'bounds'
  >,
  read: ScoreRead | 'reading',
): StatedBar[] {
  return score.foreseen.map((foreseen, k): StatedBar => {
    const bar = score.bar + k;
    if (score.unstated !== null || score.text === '')
      return { bar, foreseen, kind: 'unstated', why: score.unstated ?? SAYS.noScore };
    if (read === 'reading') return { bar, foreseen, kind: 'reading' };
    if ('lacks' in read) return { bar, foreseen, kind: 'lacking', why: read.lacks };
    const { meter, swing, key, styles } = read.frame;
    const style = styles[k];
    const energy = score.energy[k];
    if (!style || energy === undefined)
      return { bar, foreseen, kind: 'lacking', why: 'its score states no style or energy for it' };
    return {
      bar,
      foreseen,
      kind: 'stated',
      frame: {
        meter,
        swing,
        key,
        section: score.section,
        energy,
        ...style,
        ...(score.bounds === undefined ? {} : { bounds: score.bounds }),
      },
    };
  });
}

/**
 * A bar as a score states it, framed by its conduct, in the transport's environment for it: what the performer reads
 * of it, and the clock.
 */
export function barOfScore(
  env: { readonly style: BandBar['style'] },
  conduct: BarConduct,
  frame: ScoreBarFrame,
): BandBar {
  const { bar, seed, entropy, offer } = conduct;
  const { meter, swing, key, section, energy, artic, sync, bounds } = frame;
  // (the section's own bounds where its score says them, #820, else the 8-bar grid's)
  const index = bounds?.index ?? Math.floor(bar / SECTION_BARS);
  const start = bounds?.start ?? index * SECTION_BARS;
  const length = bounds?.bars ?? SECTION_BARS;
  return {
    seed,
    bar,
    meter,
    plan: {
      section: bounded({ type: section, index }, start, length),
      key,
      meter,
      swing: swing.level,
      share: swing.share,
      melodic: 'plain',
      theme: { kind: themeKind(section), index, mode: key.mode, harm: 0, vamp: null, bars: [] },
    },
    barInSection: bar - start,
    style: { ...env.style, entropy, artic, sync },
    swing,
    barEnergy: energy,
    chords: [],
    next: [],
    offer,
    written: [],
    dough: [],
  };
}

const sayOf = (carried: ScoreFollowCarried, said: Said): ScoreFollowCarried => ({
  ...carried,
  ...(said.why === 'silent' ? { silent: carried.silent + 1 } : { lacked: carried.lacked + 1 }),
  said: [...carried.said, said].slice(-SAID_KEPT),
});

/** The conducts after `bar`, and the statements from `KEPT_BARS` before it. */
function past(carried: ScoreFollowCarried, bar: number): ScoreFollowCarried {
  const stated = Object.fromEntries(
    Object.entries(carried.stated).filter(([b]) => Number(b) >= bar - KEPT_BARS),
  );
  return {
    ...carried,
    due: null,
    conducts: carried.conducts.filter((c) => c.bar > bar),
    composed: carried.composed.filter((b) => b.bar > bar),
    stated,
  };
}

export const scoreSource: BarSource<ScoreFollowCarried, ScoreArrival> = {
  initial: { conducts: [], composed: [], stated: {}, due: null, lacked: 0, silent: 0, said: [] },
  ahead: 0,
  receive(carried, arrived) {
    if (arrived.length === 0) return carried;
    const conducts = new Map(carried.conducts.map((c) => [c.bar, c]));
    const composed = new Map(carried.composed.map((b) => [b.bar, b]));
    const stated = { ...carried.stated };
    for (const a of arrived)
      if ('conduct' in a) conducts.set(a.conduct.bar, a.conduct);
      else if ('composed' in a) composed.set(a.composed.bar, a.composed);
      else stated[a.stated.bar] = a.stated;
    return {
      ...carried,
      conducts: [...conducts.values()].sort((a, b) => a.bar - b.bar),
      composed: [...composed.values()].sort((a, b) => a.bar - b.bar),
      stated,
    };
  },
  compose(env, carried, now) {
    const conduct = carried.conducts.find((c) => c.bar === env.bar);
    const stated = carried.stated[env.bar];
    const rest = past(carried, env.bar);
    const start = conduct?.start ?? null;
    const given = <B extends BandBar | null>(bar: B, after = rest) =>
      start === null ? { carried: after, bar } : { carried: after, bar, start };
    // (the page's own band composed the bar: its notes play where no score can, and nothing is lacked)
    const own = carried.composed.find((b) => b.bar === env.bar);
    const lacked = (as: keyof typeof LACKED_AS, text: string) =>
      own
        ? given(own)
        : given(null, { ...carried, due: { bar: env.bar, why: LACKED_AS[as], text } });
    if (!conduct) return lacked('noConduct', SAYS.noConduct);
    if (!stated) return lacked('noScore', SAYS.noScore);
    if (stated.kind === 'unstated') return lacked('unstated', stated.why);
    if (stated.kind === 'reading') return lacked('reading', SAYS.reading);
    if (stated.kind === 'lacking') return lacked('lacking', stated.why);
    if (stated.foreseen !== conduct.foreseen) return lacked('digest', SAYS.digest);
    const bar = barOfScore(env, conduct, stated.frame);
    // (the band's own notes beside it, which only a gap plays: a score cells could read and not play)
    if (own) return given({ ...bar, dough: own.dough });
    const entered = carried.due?.bar === env.bar && (start ?? -Infinity) < now;
    return given(
      bar,
      entered ? sayOf(rest, { bar: env.bar, why: LACKED_AS.entered, text: SAYS.entered }) : rest,
    );
  },
  pass(env, carried) {
    const rest = past(carried, env.bar);
    return carried.due?.bar === env.bar ? sayOf(rest, carried.due) : rest;
  },
  meterOf: (env, { stated, composed }) => {
    const at = stated[env.bar];
    if (at?.kind === 'stated') return at.frame.meter;
    return composed.find((b) => b.bar === env.bar)?.meter ?? null;
  },
};

/**
 * What a client keeps of what it was told, whatever plays (#553, #626): the conducts from `KEPT_BARS` before `bar` on,
 * and the scores in force for those bars (`scoresInForce`), so a loop of its own has its window.
 */
export function keptFrom<S extends Pick<SectionScore, 'bar' | 'foreseen'>>(
  scores: readonly S[],
  conducts: readonly BarConduct[],
  bar: number,
): { readonly scores: S[]; readonly conducts: BarConduct[] } {
  const from = bar - KEPT_BARS;
  return {
    scores: scoresInForce(scores, from),
    conducts: conducts.filter((c) => c.bar >= from),
  };
}

/**
 * The scores in force from bar `from` on, in the order they were stated: each that is the latest to state some bar
 * from `from` on. What a welcome carries, and a client keeps, a score stated again in place of one before leaving the
 * one before out.
 */
export function scoresInForce<S extends Pick<SectionScore, 'bar' | 'foreseen'>>(
  scores: readonly S[],
  from: number,
): S[] {
  const latest = new Map<number, S>();
  for (const s of scores)
    for (let i = 0; i < s.foreseen.length; i++) if (s.bar + i >= from) latest.set(s.bar + i, s);
  const kept = new Set(latest.values());
  return scores.filter((s) => kept.has(s));
}
