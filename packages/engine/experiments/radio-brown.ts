/**
 * The radio's walk written in cells (#782, a third kind beside #617's two): each axis but tempo a `brown` walk from
 * where the station was tuned in, `brown(n, step × entropy, lo..hi, start)` (yggi/cells#929, decision 109 amended), one
 * step a section, folded at the axis's ends, read at each section's start through cells' `styleAt`, as a frontend reads
 * a score's style. The four style axes are one cell, `&mine`, cells' style; energy, which is Jambot's own and not on the
 * style point (cells decision 076 §3), is read the same way through a second style cell, `&energy`, on its `sync`.
 * Tempo is not an axis in cells (decision 037 D6), so it steps as `walkRadio` steps it, leaned by the energy read.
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

import { styleAt as cellsStyleAt } from '@yggi/cells';
import {
  AXES,
  CELLS_AXIS,
  RADIO,
  type RadioParams,
  SECTION_BARS,
  type Style,
  type StyleAxisName,
  walkRadio,
} from '../src/index.ts';

/** The axes written on cells' style point, by Jambot's names, in cells' order. */
const STYLE_AXES: readonly StyleAxisName[] = ['sync', 'harm', 'artic', 'mood'];
/** The axes walked by `brown`: the style's four, and energy. */
const BROWN_AXES = [...STYLE_AXES, 'energy'] as const;
type BrownAxis = (typeof BROWN_AXES)[number];

/** The text's own tempo: a section of 8 bars of 4/4 lasts this many seconds, whatever Jambot's tempo. */
const TEXT_BPM = 104;
const SECTION_SECONDS = (SECTION_BARS * 4 * 60) / TEXT_BPM;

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

/** An axis's walk's seed= in a run: the run's seed and the axis's place. */
const seedFor = (seed: number, axis: BrownAxis) => seed * 10 + BROWN_AXES.indexOf(axis);
/** An axis's step a section: its `RADIO` step, scaled by the entropy. */
const stepFor = (axis: BrownAxis, start: Style, params: RadioParams) =>
  r6(params.step[axis] * start.entropy);

/**
 * The station as a cells text: a `brown` walk per axis from `start`, a step a section, `sections` long, each axis's
 * step its `RADIO` step times the entropy, its seed the run's and the axis's.
 */
export function brownStation(
  start: Style,
  seed: number,
  sections: number,
  params: RadioParams = RADIO,
): string {
  const walker = (axis: BrownAxis) => {
    const { min, max } = AXES[axis];
    return `&b${axis} seed=${seedFor(seed, axis)} step=1m/${SECTION_BARS} brown(${sections}, ${stepFor(axis, start, params)}, ${min}..${max}, ${r6(start[axis])})`;
  };
  const axis = (a: StyleAxisName) => {
    const { min, max } = AXES[a];
    return `${CELLS_AXIS[a]}=${min}..${max} * &b${a}`;
  };
  return [
    `&bar meter("4/4") step=${TEXT_BPM}bpm`,
    ...BROWN_AXES.map(walker),
    `&mine map=style ${STYLE_AXES.map(axis).join(' ')}`,
    '&style style=&mine',
    // (a style names every axis: energy rides on sync, the others held at 0)
    `&energy map=style sync=0..1 * &benergy harm=0 bite=0 mood=0`,
  ].join('\n');
}

/** A cells style cell's point at a section's start (half a second in, clear of the step's edge), through `styleAt`. */
export function pointAt(text: string, section: number, cell: string): readonly number[] {
  const at = cellsStyleAt(text, section * SECTION_SECONDS + 0.5, { cell });
  if (!at) throw new Error('radio-brown: the station does not compile');
  return at;
}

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
        seedFor(seed, axis),
        stepFor(axis, start, params),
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
