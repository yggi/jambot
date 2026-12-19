/**
 * Missteps (#747, #580 rung 5): a player who strikes a wrong key and corrects it at once meant the second note, not
 * both. The reading is cells' (`withoutMissteps` in `@yggi/cells/repository`, lifted from here in yggi/cells#1209, #580
 * rung 7): a short note off the scale, corrected within 0.6 of a step by the same source's note on it at most 2
 * semitones away, is dropped. Here the band's key gives it its scale, and, where the band's chords are given
 * (`chordAt`), a note is read against the chord in force instead: a slip off the chord, on the key or not, corrected
 * onto it, is dropped too, and a chromatic chord tone is none (#580 rung 5's other half, E17). Pure.
 */

import { type PitchClassesAt, withoutMissteps as withoutSlips } from '@yggi/cells/repository';
import { joinChord } from '@jambot/theory';
import { type BarChord, chordAt } from './chords.ts';
import type { SongClock } from './events.ts';
import { type Key, keyHelix } from './key.ts';
import type { HeardNote } from './muse.ts';

export { CORRECTION_REACH, CORRECTION_STEPS, type PitchClassesAt } from '@yggi/cells/repository';

/** A key's scale as pitch classes. */
const scaleOf = (key: Key): number[] => keyHelix(key).heights.map((h) => ((h % 12) + 12) % 12);

/** Whether a note's pitch class is one of the key's scale. */
export function onKey(note: number, key: Key): boolean {
  const pc = ((note % 12) + 12) % 12;
  return scaleOf(key).includes(pc);
}

/**
 * The notes heard, a corrected misstep left out, in the order heard: the same objects. Read against the key, or against
 * the chord in force where `chordAt` gives one.
 */
export function withoutMissteps<N extends HeardNote>(
  notes: readonly N[],
  key: Key,
  chordAt?: PitchClassesAt,
): N[] {
  return withoutSlips(notes, scaleOf(key), chordAt);
}

/**
 * The chord in force at a position as the band plays it, for a bar judged: its chords (`chords`, on the bar's steps)
 * over the bar, the bar after's (`next`) over the bar after, and none before the bar, whose notes are read against the
 * key, as when they were judged in their own bar without their chords kept.
 */
export function chordsInForce(
  clock: SongClock,
  bar: number,
  chords: readonly BarChord[],
  next: readonly BarChord[],
): PitchClassesAt {
  const classes = (c: BarChord) => joinChord(c.chord).map((h) => ((h % 12) + 12) % 12);
  return (position) => {
    const at = clock.barAt(position);
    const here = at === bar ? chords : at === bar + 1 ? next : [];
    if (here.length === 0) return null;
    return classes(chordAt(here, position - clock.barStart(at)));
  };
}
