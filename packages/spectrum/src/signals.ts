/**
 * Synthetic signals: sines, harmonic sounds and noise as arrays of samples,
 * the same every time. They are what the estimators are tested on, and the
 * first rungs of a ladder for audio, as a metronome and one voice are for
 * MIDI (#150). The noise is seeded, never `Math.random`, so a failing case
 * can be run again.
 *
 * The code is cell-ui's (`@yggi/cell-ui/dsp`), lifted from here at cd60e46, so
 * the family keeps one copy (yggi/cell-ui#14); this module names what Jambot
 * takes of it.
 */
export { harmonic, noise, sine, sum, type SineOptions } from '@yggi/cell-ui/dsp';
