/**
 * A spectrum on a logarithmic frequency axis, for drawing: bands a constant
 * ratio apart, so the notes are evenly spaced, in decibels below full scale.
 * A band at the low end is narrower than a bin, which it reads between the
 * bins of, and at the high end many bins share a band, of which it keeps the
 * strongest.
 *
 * The code is cell-ui's (`@yggi/cell-ui/dsp`), lifted from here at cd60e46, so
 * the family keeps one copy (yggi/cell-ui#14); this module names what Jambot
 * takes of it.
 */
export { bandCentres, logBands, type BandOptions } from '@yggi/cell-ui/dsp';
