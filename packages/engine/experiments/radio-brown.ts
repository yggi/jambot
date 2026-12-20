/**
 * The radio's walk written in cells (#782, a third kind beside #617's two): the engine's station text
 * (`station-text.ts`, #617), each axis but tempo a `brown` walk from where the station was tuned in, read at each
 * section's start. Tempo is not an axis in cells (decision 037 D6), so it steps as `walkRadio` steps it, leaned by the
 * energy read.
 *
 * Read through `styleAt`, a section costs a scan of the table (5 ms at 1,013 values), so E30's 600 runs would take an
 * hour and a half. The experiment computes the table as cells does (the engine's `stationWalk`, `brown` lifted), and a
 * test holds it equal to `styleAt`'s reading over 64 sections (#782 allows either).
 *
 * Cells' `brown` is bridged: the line from its start to where its n-th step would land is taken out, so the lap's end
 * meets its start. A lap of a run's sections would bring every station home at its last section, which Jambot's walk
 * never does; the lap is `LAP_SECTIONS` times the most sections a run can hold, as cells' own radio tool takes
 * (`tools/radio.ts`, 8 × the sections), so the bridge pulls a 3-hour run back by an eighth of its drift at most.
 *
 * A measurement: the engine keeps `radio.ts`, and nothing the band plays moves.
 */

import {
  RADIO,
  type RadioParams,
  STATION_AXES,
  type StationAxis,
  type Style,
  stationText,
  stationWalk,
  walkRadio,
} from '../src/index.ts';

export { brownValues } from '../src/index.ts';

const BROWN_AXES = STATION_AXES;
type BrownAxis = StationAxis;

/** How many times the sections a run can hold the table's lap is: cells' radio tool's 8. */
export const LAP_SECTIONS = 8;

/**
 * The station as a cells text, the engine's (`stationText`, #617): a `brown` walk per axis from `start`, a step a
 * section, `sections` long, each axis's step its `RADIO` step times the entropy, at a drift of 1.
 */
export const brownStation = (
  start: Style,
  seed: number,
  sections: number,
  params: RadioParams = RADIO,
): string => stationText({ style: start, seed, drift: 1 }, params, sections);

/** Each axis's table for a run of up to `sections` sections: what `brownStation`'s text plays (`stationWalk`). */
export const brownTables = (
  start: Style,
  seed: number,
  sections: number,
  params: RadioParams = RADIO,
): Record<BrownAxis, readonly number[]> =>
  stationWalk({ style: start, seed, drift: 1 }, params, sections);

/**
 * A walker for one run of up to `sections` sections: the style at each section, the four style axes and energy as
 * the station's text plays them (a lap of `LAP_SECTIONS` × `sections`), the tempo a step of `walkRadio`'s from the
 * section before, leaned by that section's energy. Entropy holds, as the radio holds it.
 */
export function brownWalker(
  start: Style,
  seed: number,
  sections: number,
  params: RadioParams = RADIO,
): (style: Style, section: number) => Style {
  const tables = brownTables(start, seed, LAP_SECTIONS * sections, params);
  const tempoOnly: RadioParams = {
    ...params,
    step: { sync: 0, harm: 0, artic: 0, energy: 0, entropy: 0, mood: 0, bpm: params.step.bpm },
  };
  return (style, section) => {
    const { bpm } = walkRadio(style, seed, section, tempoOnly);
    return {
      ...style,
      ...Object.fromEntries(BROWN_AXES.map((a) => [a, tables[a][section]!])),
      bpm,
    };
  };
}
