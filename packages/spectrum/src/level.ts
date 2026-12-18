/**
 * How loud a frame is: its rms, its peak and its level in decibels below full
 * scale (a sample of 1), for a meter and to tell sound from silence.
 *
 * The code is cell-ui's (`@yggi/cell-ui/dsp`), lifted from here at cd60e46, so
 * the family keeps one copy (yggi/cell-ui#14); this module names what Jambot
 * takes of it.
 */
export { levelOf, rms, type Level } from '@yggi/cell-ui/dsp';
