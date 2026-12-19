/**
 * The pitch colours: the hub's pitch-colour contract, version 2
 * (yggi/music-commons contracts/pitch-colour), as cell-ui computes it
 * (`@yggi/cell-ui/dsp`). A pitch class's hue is 30° round the OKLCH wheel from
 * C at 0°; its octave sets the lightness and nothing else; its chroma is the
 * most vivid sRGB shows there. Colour means pitch and nothing else: a note, a
 * chord's root, the letters of a scale. It is the same on the light page and
 * the dark one, as the contract says.
 */

import { pitchHex } from '@yggi/cell-ui/dsp';

const mod = (a: number, n: number) => ((a % n) + n) % n;

/** A pitch class's colour, as CSS, `octave` octaves from the middle one (C4 to B4). */
export const pitchColour = (pitchClass: number, octave = 0): string =>
  pitchHex(60 + mod(Math.round(pitchClass), 12) + 12 * Math.round(octave));

/** A note spelled in its key, with its pitch class for its colour. */
export interface Spelled {
  /** As the screen writes it: `G♯`, `B♭`. */
  readonly name: string;
  readonly pitchClass: number;
}
