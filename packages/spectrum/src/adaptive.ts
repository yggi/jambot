/**
 * Pitch with a frame that fits the sound. A frame holds so many periods of
 * a note, and few of them leave a low note's pitch at the mercy of noise (see
 * `pitch.ts`), while a long frame is slow to follow a note that changes and
 * dear to compute. So the frame is chosen from what is heard: the short
 * frame's own spectrum says how low the lowest strong peak lies, and the
 * frame is the smallest that holds a number of periods of it. The pitch found
 * then corrects the choice once, since the lowest peak of a short frame is
 * smeared, and a missing fundamental is found from the partials that are
 * there.
 *
 * Measured (sine plus noise 17 dB down, 10 seeds a note, 48 kHz, the rms of
 * the error in cents): the error falls with the frame's length at every pitch,
 * so a low note, which holds few periods, is the one to give a long frame. A
 * fixed 4096 gives 3.7 (E1 to B1), 4.2 (C2 to B2), 3.0 and 1.8 and 0.8 cents
 * going up by octaves; 16 periods of the lowest peak, between 4096 and 16384,
 * gives 2.6, 2.4 and then the same as 4096 from G3 up, where it keeps the
 * short frame and answers as fast. A long frame follows a change slowly: the
 * lowest notes hear 340 ms of the past.
 *
 * The code is cell-ui's (`@yggi/cell-ui/dsp`), lifted from here at cd60e46, so
 * the family keeps one copy (yggi/cell-ui#14); this module names what Jambot
 * takes of it.
 */
export { estimateAdaptive, frameFor, type Adaptive, type AdaptiveOptions } from '@yggi/cell-ui/dsp';
