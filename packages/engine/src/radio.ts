/**
 * The radio's steps and its tempo (#313): left alone, the style wanders freely, as a radio station drifts through an
 * evening, with energy and entropy as the walk's temperature.
 *
 * The station (`station.ts`) walks every axis but tempo as its cells text plays it (`station-text.ts`, #617): each a
 * `brown` walk whose step a section is the axis's `RADIO` step times the entropy and the drift. Tempo is not an axis
 * in cells (decision 037 D6), so it stays Jambot's, and steps here (`walkTempo`):
 *
 * - **Entropy sets the variance.** The step is drawn uniformly between minus and plus `RADIO.step.bpm`, in log tempo,
 *   scaled by the entropy: at 0 only the lean moves it.
 * - **Energy leans it.** It drifts by `tempoLean` a section at an energy of 1, as much down at 0, and not at all at
 *   0.5, linearly between, on top of its step. Energy walks in the station's text, so the tempo rises and falls with
 *   it.
 * - **It changes slowly.** Its step and its lean together are at most 0.01 in log tempo, about 1 %, a section.
 * - **Its ends reflect.** A step past an end comes back off it by as much, so it neither sticks to an end nor is drawn
 *   away from one.
 * - **The drift** (#631), 0 to 1, weighs its step and its lean as it weighs the text's steps.
 *
 * Every draw is keyed by the seed, the section and the tempo's place among the axes (`STREAMS.radio`), and the tempo,
 * which meets `Math.log` and `Math.exp`, is quantised after them, so the same seed walks the same on every device
 * (`random.ts`). Entropy holds: it is the dial, which the players set (E30).
 */

import { draw, quantize } from './random.ts';
import { AXES, AXIS_NAMES, type Axis, type Style } from './style.ts';

/** How the radio walks: a step per axis, and the tempo's lean. */
export interface RadioParams {
  /** The most an axis moves a section at an entropy of 1, in its space (log space for tempo). */
  readonly step: Readonly<Record<Axis, number>>;
  /** How far the tempo drifts a section at an energy of 1, in log space: up; as much down at 0. */
  readonly tempoLean: number;
}

/**
 * The radio's steps by default. The unit axes are heard unequally: energy
 * and mood step least, harmony and articulation most (mood, cells' since
 * v0.23.0, at energy's step, the axis it took on the style point). Swing is the meter's, not an
 * axis (#360), so the radio leaves it where it is, and entropy holds. The tempo is heard most,
 * so its step and its lean together stay at 0.01 in log tempo, about 1 %
 * a section, a twentieth of it the lean: about 8 % an hour at an energy of 1.
 */
export const RADIO: RadioParams = {
  step: {
    sync: 0.08,
    harm: 0.1,
    artic: 0.1,
    energy: 0.06,
    entropy: 0,
    bpm: 0.0095,
    mood: 0.06,
  },
  tempoLean: 0.0005,
};

/** The tempo's place among the axes, which keys its draw. */
const BPM_PLACE = AXIS_NAMES.indexOf('bpm');

/** `x` folded into [low, high]: past an end, it comes back off it by as much, as often as it takes. */
function reflected(x: number, low: number, high: number): number {
  const width = high - low;
  const around = (((x - low) % (2 * width)) + 2 * width) % (2 * width);
  return low + (around > width ? 2 * width - around : around);
}

/**
 * The tempo a section on: a step in log tempo scaled by the style's entropy, leaned by its energy, both weighed by
 * the drift, and folded back into the axis at its ends.
 */
export function walkTempo(
  style: Style,
  seed: number,
  section: number,
  drift = 1,
  params: RadioParams = RADIO,
): number {
  if (!(drift >= 0 && drift <= 1))
    throw new Error(`walkTempo: drift ${drift} is not between 0 and 1`);
  const { bpm: step } = params.step;
  if (!(step >= 0 && Number.isFinite(step)))
    throw new Error(`walkTempo: step ${step} is not a step`);
  if (!Number.isFinite(params.tempoLean))
    throw new Error(`walkTempo: tempoLean ${params.tempoLean} is not a number`);
  const towards = 2 * draw(seed, 'radio', section, BPM_PLACE) - 1;
  const move =
    step * drift * style.entropy * towards + params.tempoLean * drift * (2 * style.energy - 1);
  if (move === 0) return style.bpm;
  const { min, max } = AXES.bpm;
  const at = reflected(Math.log(style.bpm) + move, Math.log(min), Math.log(max));
  // Only the tempo meets `Math.log` and `Math.exp`, whose last bit may differ between engines.
  return Math.max(min, Math.min(max, quantize(Math.exp(at))));
}
