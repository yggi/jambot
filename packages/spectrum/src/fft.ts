/**
 * The fast Fourier transform, the window that goes before it, the magnitude
 * spectrum a frame of samples gives, and the autocorrelation the pitch
 * estimators read. Everything is on arrays of numbers, with no notion of
 * where the samples came from.
 *
 * The code is cell-ui's (`@yggi/cell-ui/dsp`), lifted from here at cd60e46, so
 * the family keeps one copy (yggi/cell-ui#14); this module names what Jambot
 * takes of it.
 */
export { autocorrelation, fft, hann, spectrumOf, type Spectrum } from '@yggi/cell-ui/dsp';
