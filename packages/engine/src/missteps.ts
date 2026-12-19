/**
 * Missteps (#747, #580 rung 5): a player who strikes a wrong key and corrects it at once meant the second note, not
 * both. The reading is cells' (`withoutMissteps` in `@yggi/cells/repository`, lifted from here in yggi/cells#1209, #580
 * rung 7): a short note off the scale, corrected within 0.6 of a step by the same source's note on it at most 2
 * semitones away, is dropped. Here the band's key gives it its scale. Pure.
 */

import { withoutMissteps as withoutSlips } from '@yggi/cells/repository';
import { type Key, keyHelix } from './key.ts';
import type { HeardNote } from './muse.ts';

export { CORRECTION_REACH, CORRECTION_STEPS } from '@yggi/cells/repository';

/** A key's scale as pitch classes. */
const scaleOf = (key: Key): number[] => keyHelix(key).heights.map((h) => ((h % 12) + 12) % 12);

/** Whether a note's pitch class is one of the key's scale. */
export function onKey(note: number, key: Key): boolean {
  const pc = ((note % 12) + 12) % 12;
  return scaleOf(key).includes(pc);
}

/** The notes heard, a corrected misstep off the key left out, in the order heard: the same objects. */
export function withoutMissteps<N extends HeardNote>(notes: readonly N[], key: Key): N[] {
  return withoutSlips(notes, scaleOf(key));
}
