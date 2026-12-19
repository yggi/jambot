/**
 * The pitch of a frame of samples, by two estimators over the same
 * autocorrelation: McLeod's (`mpm`, the normalised square difference) and
 * YIN's (`yin`, the cumulative mean normalised difference). A time-domain
 * estimate reads the period of the whole sound, so a missing fundamental or a
 * strong second partial does not move it, where the loudest peak of the
 * spectrum would.
 *
 * Measured on a frame of 4096 samples at 44.1 and 48 kHz, sines from E1 to C7:
 * McLeod's worst error is 0.001 cents below C3 and 0.11 at C6 and above, YIN's
 * 0.006 and 1.9. In noise 17 dB below the sound, a low note has the worst of
 * it, few periods in the frame to average over: McLeod's worst is 10 cents
 * below C3 and 1.5 above C6, YIN's 26 and 2.3. Neither gave a pitch in 200
 * frames of noise alone. So `estimatePitch` is McLeod's, and YIN stays as the
 * estimator it is measured against.
 *
 * The code is cell-ui's (`@yggi/cell-ui/dsp`), lifted from here at cd60e46, so
 * the family keeps one copy (yggi/cell-ui#14); this module names what Jambot
 * takes of it.
 */
export {
  estimatePitch,
  mpm,
  yin,
  type PitchEstimate,
  type PitchEstimator,
  type PitchOptions,
} from '@yggi/cell-ui/dsp';
