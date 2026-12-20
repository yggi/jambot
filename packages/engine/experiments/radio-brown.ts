/**
 * The radio's walk written in cells (#782, a third kind beside #617's two): the engine's station text
 * (`station-text.ts`, #617), each axis but tempo a `brown` walk from where the station was tuned in, read at each
 * section's start. Tempo is not an axis in cells (decision 037 D6), so it steps as `walkRadio` steps it, leaned by the
 * energy read.
 *
 * Read through `styleAt`, a section costs a scan of the table (5 ms at 1,013 values), so E30's 600 runs would take an
 * hour and a half. The experiment computes the table as cells does (`brownValues`, lifted), and a test holds it equal
 * to `styleAt`'s reading over 64 sections (#782 allows either).
 *
 * Cells' `brown` is bridged: the line from its start to where its n-th step would land is taken out, so the lap's end
 * meets its start. A lap of a run's sections would bring every station home at its last section, which Jambot's walk
 * never does; the lap is `LAP_SECTIONS` times the most sections a run can hold, as cells' own radio tool takes
 * (`tools/radio.ts`, 8 × the sections), so the bridge pulls a 3-hour run back by an eighth of its drift at most.
 *
 * A measurement: the engine keeps `radio.ts`, and nothing the band plays moves.
 */

import {
  AXES,
  RADIO,
  type RadioParams,
  STATION_AXES,
  type StationAxis,
  type Style,
  stationSeed,
  stationStep,
  stationText,
  walkRadio,
} from '../src/index.ts';

const BROWN_AXES = STATION_AXES;
type BrownAxis = StationAxis;

const r6 = (x: number) => Math.round(x * 1e6) / 1e6;

/** How many times the sections a run can hold the table's lap is: cells' radio tool's 8. */
export const LAP_SECTIONS = 8;

/** cells' `seeded` (mulberry32). Lifted from yggi/cells src/engine/seeded.ts @ ec57146. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** cells' `seedOf` (32-bit FNV-1a). Lifted from yggi/cells src/engine/seeded.ts @ ec57146. */
function seedOf(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/**
 * `brown(n, step, lo..hi, from)`'s n values for a cell's `seed=`, as cells writes them: a walk from `from`, each step
 * uniform in ±step, bridged, folded back at the range's ends, each value to six places.
 * Lifted from yggi/cells src/engine/parser/generators.ts @ ec57146 (`noiseValues`, its brown).
 */
export function brownValues(
  n: number,
  seed: number,
  step: number,
  [lo, hi]: readonly [number, number],
  from: number,
): number[] {
  const draw = seeded(seedOf(`brown|${seed}`));
  const walk = [hi === lo ? 0.5 : (from - lo) / (hi - lo)];
  for (let i = 1; i <= n; i++) walk.push(walk[i - 1]! + (2 * draw() - 1) * step);
  const drift = walk[n]! - walk[0]!;
  const fold = (x: number) => {
    const m = ((x % 2) + 2) % 2;
    return m <= 1 ? m : 2 - m;
  };
  return Array.from(
    { length: n },
    (_, i) => +(lo + (hi - lo) * fold(walk[i]! - (drift * i) / n)).toFixed(6) + 0,
  );
}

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

/** Each axis's table for a run of up to `sections` sections: `brownValues` as `brownStation`'s text writes it. */
export function brownTables(
  start: Style,
  seed: number,
  sections: number,
  params: RadioParams = RADIO,
): Record<BrownAxis, number[]> {
  return Object.fromEntries(
    BROWN_AXES.map((axis) => {
      const { min, max } = AXES[axis];
      const values = brownValues(
        sections,
        stationSeed(seed, axis),
        stationStep({ style: start, seed, drift: 1 }, axis, params),
        [min, max],
        r6(start[axis]),
      );
      return [axis, values];
    }),
  ) as Record<BrownAxis, number[]>;
}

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
