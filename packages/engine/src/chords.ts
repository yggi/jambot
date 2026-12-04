/**
 * Chords: what a bar's theme slots sound as, in the section's key.
 *
 * A slot that carries a stack a progression wrote plays it as written, each
 * tone a degree of the key moved by its accidental, where the key makes it a
 * chord with a name and a numeral (#539), but that a dominant seventh written
 * takes its ninth as the band colours any seventh (below); else, and on any
 * other slot on a degree, stacked thirds on that degree of the key: a triad
 * at low harmony, a seventh as harmony rises past 0.25 (all of them from
 * 0.75), and above 0.75 sometimes a ninth, a tension over the seventh
 * (#38), where the key gives a major one. A secondary dominant is a stack
 * written so (`secondaryDominant`, as cells' `dominant` writes one, #761),
 * a dominant seventh, so it takes its ninth so too, named for the degree it
 * leads to (`dominantTarget`).
 * In aeolian and dorian a dominant before the tonic is raised to
 * major above harmony 0.4, as harmonic minor does.
 *
 * Whether a chord takes its seventh and ninth is drawn once per theme, bar
 * of its lap and slot, so raising the harmony only adds tones, and a theme that returns
 * brings its chords back. These are the prototype's rules.
 */

import {
  type Chord,
  compose,
  type Helix,
  formatNumeral,
  heightOf,
  joinChord,
  type Meter,
  type Note,
  nameOf,
  numeralOf,
  qualityOf,
  spell,
  spelledTonic,
  stepsOf,
  wrap,
} from '@jambot/theory';
import { type Key, keyHelix } from './key.ts';
import { chance, draw } from './random.ts';
import type { Slot, StackTone, Theme } from './themes.ts';

export interface ChordEnv {
  readonly seed: number;
  readonly barInSection: number;
  readonly key: Key;
  readonly theme: Theme;
  /** The bar of the theme's lap the section starts on (`Plan.lapBar`, #761): 0 where absent, as an 8-bar theme's always is. */
  readonly lapBar?: number;
  /** The harmony it is coloured at: where the bar before it starts (`band.ts`). */
  readonly harm: number;
}

export interface BarChord {
  /** The theme's slot it sounds: its step, and its degree or the degree it leads to. */
  readonly slot: Slot;
  /** A dominant raised to major before the tonic: the one degree chord outside the key. */
  readonly raised: boolean;
  /** Heights in the key's register: the root within a turn above the tonic. */
  readonly chord: Chord;
}

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const smooth = (x: number) => {
  const u = clamp01(x);
  return u * u * (3 - 2 * u);
};

/** A chord's heights above its root. */
const aboveRoot = ({ helix: { heights } }: Chord) => heights.map((x) => x - heights[0]!);

/**
 * A stack a progression wrote, as written (#539): each tone the key's degree
 * moved by its accidental (`barChords` adds a ninth only over a dominant seventh, #761); a fifth tone, a ninth (cells' `[0,2,4,6,8]`),
 * the chord's tension over its four, as the band colours a seventh with one. Null where the key makes its
 * chord no chord with a name and a numeral, so the slot plays the triad on its root.
 */
function writtenChord(scale: Helix, stack: readonly StackTone[]): Chord | null {
  const all = stack.map((t) => heightOf(scale, t.degree) + t.alter);
  const heights = all.slice(0, 4);
  const quality = qualityOf(heights.map((x) => x - heights[0]!));
  if (!quality || !numeralOf(scale, { root: wrap(heights[0]!, 12), quality })) return null;
  return { helix: { cycle: 12, heights }, tensions: all.slice(4) };
}

/**
 * The degree a slot leads to where it is a secondary dominant (#761): a stack written on a degree of the key, a major
 * triad or a dominant seventh with a tone of it moved off the key; the degree a fifth below its root, but the tonic,
 * whose dominant is V (E G♯ B in A minor). Undefined for any other slot: a dominant the key holds is the chord on its
 * own degree (G7 in A minor is VII7, which the tables wrote toward III as `V7/III` before #761).
 */
export function dominantTarget(slot: Slot, scale: Helix): number | undefined {
  const { stack } = slot;
  if (!stack || stack[0]!.alter !== 0 || stack.every((t) => t.alter === 0)) return undefined;
  const heights = stack.map((t) => heightOf(scale, t.degree) + t.alter);
  const quality = qualityOf(heights.map((x) => x - heights[0]!));
  const target = (slot.degree + 3) % 7;
  return (quality === 'major' || quality === '7') && target !== 0 ? target : undefined;
}

/** The chords of one bar, one per slot of the theme's bar. */
export function barChords({
  seed,
  barInSection,
  key,
  theme,
  lapBar = 0,
  harm,
}: ChordEnv): BarChord[] {
  const scale = keyHelix(key);
  // (the bar of the theme's lap: the section's own where the lap is its 8 bars)
  const inLap = (lapBar + barInSection) % theme.bars.length;
  const slots = theme.bars[inLap]!;
  const seventh = smooth((harm - 0.25) / 0.5);
  const ninth = clamp01((harm - 0.75) / 0.25) * 0.7;
  const color = (slot: number, which: number) =>
    draw(seed, 'chordColor', theme.index, inLap, slot, which);

  return slots.map((slot, j) => {
    const withNinth = chance(color(j, 1), ninth);
    const d = slot.degree;
    const written = slot.stack && writtenChord(scale, slot.stack);
    if (written) {
      // (a dominant seventh of four tones takes its ninth as the band colours a seventh: the tables' secondary dominant's,
      // which it took as `dominantOf` before #761)
      const [root] = written.helix.heights;
      const dominant = written.tensions.length === 0 && qualityOf(aboveRoot(written)) === '7';
      return {
        slot,
        raised: false,
        chord: dominant && withNinth ? { ...written, tensions: [root! + 14] } : written,
      };
    }
    const size = chance(color(j, 0), seventh) ? 4 : 3;
    const heights = compose(
      { cycle: 7, heights: [d, d + 2, d + 4, d + 6].slice(0, size) },
      scale,
    ).heights;
    const root = heights[0]!;
    const next = j + 1 < slots.length ? slots[j + 1]! : theme.bars[inLap + 1]?.[0];
    // (a secondary dominant on the tonic's degree, V7/IV, is no tonic)
    const nextDegree =
      next === undefined ? 0 : dominantTarget(next, scale) === undefined ? next.degree : null;
    const minor = key.mode === 'aeolian' || key.mode === 'dorian';
    if (minor && d === 4 && nextDegree === 0 && harm > 0.4) {
      const raised = [root, root + 4, root + 7, root + 10].slice(0, size);
      return { slot, raised: true, chord: { helix: { cycle: 12, heights: raised }, tensions: [] } };
    }
    const tension = heightOf(scale, d + 8);
    const tensions = size === 4 && withNinth && tension - root === 14 ? [tension] : [];
    return { slot, raised: false, chord: { helix: { cycle: 12, heights }, tensions } };
  });
}

/**
 * A theme's slot steps are 4/4's: the downbeat, 0, and the bar's half, 8. On a
 * meter a slot keeps its place in the bar, scaled to its steps, and its
 * parity: an eighth stays on an eighth, so the half is the meter's (6 of
 * 6/8's 12, 10 of 5/4's 20, 6 of 7/8's 14). A step of 4/4 is itself.
 */
export function slotStepOn(meter: Meter, step: number): number {
  const scaled = Math.floor((step * stepsOf(meter)) / 16);
  return scaled % 2 === step % 2 ? scaled : scaled - 1;
}

/** A bar's chords with their slots on the meter's steps, the same chords in 4/4. */
export function chordsOn(chords: readonly BarChord[], meter: Meter): BarChord[] {
  return chords.map((c) => ({ ...c, slot: { ...c.slot, step: slotStepOn(meter, c.slot.step) } }));
}

/** The chord sounding at a step of the bar: the last to start at or before it. */
export function chordAt(chords: readonly BarChord[], step: number): BarChord {
  return chords.findLast((c) => c.slot.step <= step) ?? chords[0]!;
}

/** A chord's root, its stack above the root, and the quality that stack names. */
function rootAndQuality(chord: Chord): { root: number; stack: number[]; quality: string } {
  const heights = joinChord(chord);
  const stack = heights.map((x) => x - heights[0]!);
  const quality = qualityOf(stack);
  if (!quality) throw new Error(`chords: no quality for ${stack.join(' ')}`);
  return { root: heights[0]!, stack, quality };
}

/** A note moved by an accidental, its letter kept: a written stack's root off the key (♭II, #539). */
const alteredBy = (note: Note, alter: number): Note =>
  alter === 0
    ? note
    : {
        ...note,
        alteration: note.alteration + alter,
        pitchClass: wrap(note.pitchClass + alter, 12),
      };

/**
 * A chord's root, spelled in the key: its degree's note, moved by the accidental a written stack gives it (♭II, #539).
 */
function rootIn({ slot, chord }: BarChord, key: Key): Note {
  const scale = keyHelix(key);
  const notes = spell(spelledTonic(scale), scale.heights);
  return alteredBy(
    notes[slot.degree]!,
    wrap(joinChord(chord)[0]! - heightOf(scale, slot.degree) + 6, 12) - 6,
  );
}

/** A chord's lead-sheet symbol, its root spelled in the key: `Am`, `E7`, `B♭maj9`. */
export function chordName(bar: BarChord, key: Key): string {
  const { stack, quality } = rootAndQuality(bar.chord);
  return nameOf({ kind: 'chord', root: rootIn(bar, key), quality, stack });
}

/** A chord's notes from its root up, spelled from the root the key gives it: `A C E`, `E G♯ B D`. */
export function chordNotes(bar: BarChord, key: Key): Note[] {
  return spell(rootIn(bar, key), rootAndQuality(bar.chord).stack);
}

/**
 * A chord's Roman numeral in the key, by the mode (U1): `i`, `VI`, `V7`,
 * `iiø7`. A secondary dominant names the degree it leads to, read in the
 * major or minor key its triad makes there: `V7/iv`, `V9/V`.
 */
export function chordNumeral({ slot, chord }: BarChord, key: Key): string {
  const scale = keyHelix(key);
  const { root, quality } = rootAndQuality(chord);
  const leadsTo = dominantTarget(slot, scale);
  const target =
    leadsTo === undefined
      ? undefined
      : {
          degree: leadsTo,
          accidental: 0 as const,
          minor: heightOf(scale, leadsTo + 2) - heightOf(scale, leadsTo) === 3,
        };
  const numeral = numeralOf(scale, { root: wrap(root, 12), quality }, target);
  if (!numeral) throw new Error(`chordNumeral: no numeral for ${quality} on ${root}`);
  return formatNumeral(numeral);
}
