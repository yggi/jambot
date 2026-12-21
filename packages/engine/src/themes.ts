/**
 * Themes: the harmony a section plays, as degrees of its key.
 *
 * A theme is eight bars of chord slots, or a progression's lap of its own (12, #761), which its section plays whole (#777). Each slot is a degree of the key,
 * or a stack written on one, a secondary dominant among them (#761), and starts on step 0 or on the
 * bar's half, step 8. There are three kinds: A for the grooves and drops, B
 * for contrast (the bridge and the breakdown), and a fresh one for each
 * build.
 *
 * On a miss a theme is cells' `progression` (yggi/cells#1217, decision 144,
 * `buildTheme` in `progressions.ts`): the prototype's tables and #516's,
 * lifted into cells draw for draw. Low harmony vamps: one or two chords from
 * the mode's vamps (`VAMPS`), four bars or two each. Higher up a progression
 * of four bars walked through the mode's transition table, its fourth bar a
 * cadence, at the top secondary dominants and a ii–V, the second four bars
 * the first again, the last maybe drawn anew.
 */

import { heightOf, wrap } from '@jambot/theory';
import type { SectionType } from './form.ts';
import { type ComposerMode, type Key, keyHelix } from './key.ts';

export const THEME_KINDS = ['A', 'B', 'build'] as const;
export type ThemeKind = (typeof THEME_KINDS)[number];

/** A tone of a stack written in a progression (#539): a degree of the key, and its accidental in semitones. */
export interface StackTone {
  readonly degree: number;
  readonly alter: number;
}

/**
 * A theme's slot: a chord on a degree of the key, the stacked thirds the
 * harmony colours (`barChords`), or the stack a progression wrote there as
 * written, its root's degree beside it (#539): a secondary dominant is one
 * (`secondaryDominant`, #761).
 */
export interface Slot {
  readonly step: number;
  readonly degree: number;
  readonly stack?: readonly StackTone[];
}

/**
 * The secondary dominant of a degree, as cells' `dominant` writes one (#761): the stack on the degree a fifth above it,
 * each tone that degree with the accidental, at most one, that makes a dominant seventh over the fifth above the
 * degree's root (`[4,6#,8,10]` toward A minor's tonic, `[5,7#,9,11]` toward C major's ii). The tables lead only toward a
 * chord whose fifth is perfect, so the root needs none.
 */
export function secondaryDominant(key: Key, target: number, step: number): Slot {
  const scale = keyHelix(key);
  const degree = (target + 4) % 7;
  const fifth = heightOf(scale, target) + 7;
  const stack = [0, 4, 7, 10].map((above, k) => {
    const d = degree + 2 * k;
    return { degree: d, alter: wrap(fifth + above - heightOf(scale, d) + 6, 12) - 6 };
  });
  return { step, degree, stack };
}

export interface Theme {
  readonly kind: ThemeKind;
  /** The section it was built for. */
  readonly index: number;
  readonly mode: ComposerMode;
  /** The harmony it was built for. */
  readonly harm: number;
  /** Which of the mode's vamps it plays, if it is a vamp. */
  readonly vamp: number | null;
  /** Eight bars of slots, each bar's first on step 0. */
  readonly bars: readonly (readonly Slot[])[];
}

/**
 * Which theme a kind of section plays, in a song form's sections where it is one. A verse form's chorus is its other
 * theme, so a chorus comes back as it was and a verse as it was (#655); a form with no verse has no contrast for its
 * chorus, so there the chorus is the song's own theme: a jazz head plays the changes its solos play (the owner,
 * 2026-12-20).
 */
export function themeKind(type: SectionType, form?: readonly SectionType[]): ThemeKind {
  if (type === 'chorus') return form !== undefined && !form.includes('verse') ? 'A' : 'B';
  if (type === 'bridge' || type === 'breakdown') return 'B';
  return type === 'build' ? 'build' : 'A';
}

/**
 * The vamps each mode plays at low harmony on a miss: the prototype's
 * VAMPS, as cells' `progression` lays them (its `VAMPS`, lifted from this
 * one), by which a theme knows its vamp's place (`vampIndex`). Where the composer finds vamps in the repository (#425,
 * `harmony-query.ts`), it draws them in the order cells' ask gives them,
 * not this one (#761); cells' five vamp seeds were lifted from it.
 */
export const VAMPS: Record<ComposerMode, readonly (readonly number[])[]> = {
  aeolian: [[0], [0, 6], [0, 3], [0, 5]],
  dorian: [[0, 3], [0], [0, 6]],
  ionian: [
    [0, 3],
    [0, 4],
    [0, 5],
  ],
  mixolydian: [
    [0, 6],
    [0, 3],
  ],
  phrygian: [[0, 1], [0], [0, 6]],
  lydian: [[0, 1], [0], [0, 4]],
  locrian: [
    [0, 1],
    [0, 6],
  ],
};

/** The harmony under which a theme is a vamp; from it up, a progression walked through the mode's table. */
export const VAMP_HARM = 0.33;

/** The harmony under which a vamp lays a chord per four bars; from it up to `VAMP_HARM`, two bars each, twice over. */
export const VAMP_WIDE = 0.15;

/** A vamp's place among a mode's (`VAMPS`), by its chords; -1 for none of them. */
export const vampIndex = (mode: ComposerMode, chords: readonly number[]): number =>
  VAMPS[mode].findIndex((v) => v.join(' ') === chords.join(' '));

/**
 * A vamp's eight bars at a harmony: under `VAMP_WIDE` its first chord for
 * four bars and its second for four (the first again for a vamp of one),
 * else each two bars, twice over.
 */
export function vampBars(chords: readonly number[], harm: number): Slot[][] {
  const bar = (degree: number): Slot[] => [{ step: 0, degree }];
  const each = harm < VAMP_WIDE ? 4 : 2;
  const first = [0, 1, 2, 3].map((b) => bar(chords[Math.floor(b / each) % chords.length]!));
  const second = each === 4 ? [0, 1, 2, 3].map(() => bar(chords[1 % chords.length]!)) : first;
  return [...first, ...second];
}

export interface ThemeEnv {
  readonly seed: number;
  /** The section it is built for, whose index keys its draws. */
  readonly index: number;
  readonly kind: ThemeKind;
  readonly key: Key;
  readonly harm: number;
  readonly entropy: number;
  /** The A theme in play, which a B vamp moves away from. */
  readonly a: Theme | null;
}
