/**
 * The radio's station as a cells text (#617): each axis but tempo a `brown` walk from where the station was anchored,
 * `brown(n, step, lo..hi, start)` (yggi/cells decision 109), one value a section, read at a section's start through
 * cells' `styleAt`, as a frontend reads a score's style (`stationAt`).
 * - **The band reads it cheaply** (`stationWalk`): the same values computed as cells computes `brown`, lifted, and a
 *   test holds them equal to `stationAt`'s, to the last place. Reading the text through `styleAt` compiles it first,
 *   about 100 ms on a page, at the section line where the band lays its next notes, and late notes are heard late;
 *   cells' cheap read is yggi/cells#1224.
 *
 * - **The step** of an axis is its `RADIO` step times the entropy times the drift (#631), a share of the axis. Where
 *   that is 0 (entropy 0, or drift 0), the axis is written as its number, held: cells' `brown` takes no step of 0,
 *   and a held number reads as what it is.
 * - **The four style axes** are one style cell, `&mine`, and `&style` plays it. **Energy**, which is Jambot's own and
 *   not on cells' style point (cells decision 076 §3), rides on a second style cell, `&energy`, on its `sync`, the
 *   other axes held at 0, until cells reads a plain control cell (yggi/cells#1224).
 * - **Tempo** is not an axis in cells (decision 037 D6): it stays Jambot's, and the text doesn't carry it.
 * - **The clock:** one value a section, whatever the section's bars (#777) or the band's tempo. The text's
 *   `&bar` at `STATION_BPM` is only what turns a section's index into the seconds `styleAt` reads at.
 * - **The lap:** cells' `brown` is bridged, its lap's end meeting its start, so the lap is long, `STATION_LAP`
 *   sections (about 21 hours), and the station is anchored again before it ends.
 * - **The seeds:** each axis's `seed=` is the station's seed and the axis's place, `10 × seed + place`, so the five
 *   walks don't draw alike.
 *
 * The text is derived from a few numbers (the anchor, the seed, the drift), which are what a session keeps (the
 * owner, 2026-12-20, on #617). The session's station plays it (`packages/session/src/station.ts`), and the experiments
 * measure it as `brown` (`radio-brown.ts`). Pure: it writes and reads text, and computes what the text plays.
 */

import { styleAt } from '@yggi/cells';
import { RADIO, type RadioParams } from './radio.ts';
import { AXES, CELLS_AXIS, type Style, STYLE_AXIS_NAMES, type StyleAxisName } from './style.ts';

/** The axes the station walks: the four style axes, in cells' order, and energy. */
export const STATION_AXES = [...STYLE_AXIS_NAMES, 'energy'] as const;
export type StationAxis = (typeof STATION_AXES)[number];

/** The sections a station's lap holds: about 21 hours of 8-bar sections at `STATION_BPM`. */
export const STATION_LAP = 4096;

/** The text's own clock: a section, 8 bars of 4/4 at this tempo, lasts `STATION_SECTION_SECONDS`. */
export const STATION_BPM = 104;
const STATION_SECTION_BARS = 8;
export const STATION_SECTION_SECONDS = (STATION_SECTION_BARS * 4 * 60) / STATION_BPM;

/** The style cell the station's four axes are written on, and the one energy rides on. */
export const STATION_CELL = 'mine';
export const ENERGY_CELL = 'energy';

/** What a station's text is written from. */
export interface StationAnchor {
  /** Where the station starts: the style it was anchored at. Its entropy scales every step; its tempo is unread. */
  readonly style: Style;
  /** The station's seed. */
  readonly seed: number;
  /** How far it may drift, 0 (held exactly) to 1 (the radio's whole step) (#631). */
  readonly drift: number;
}

const r6 = (x: number) => Math.round(x * 1e6) / 1e6;

/** An axis's `seed=`: the station's seed and the axis's place. */
export const stationSeed = (seed: number, axis: StationAxis): number =>
  10 * seed + STATION_AXES.indexOf(axis);

/** An axis's step a section, as a share of the axis: its `RADIO` step times the entropy and the drift. */
export function stationStep(
  anchor: StationAnchor,
  axis: StationAxis,
  params: RadioParams = RADIO,
): number {
  if (!(anchor.drift >= 0 && anchor.drift <= 1))
    throw new Error(`stationText: drift ${anchor.drift} is not between 0 and 1`);
  return r6(params.step[axis] * anchor.style.entropy * anchor.drift);
}

/** An axis's value as the text writes it: a walk's cell where it steps, its number where it holds. */
function written(anchor: StationAnchor, axis: StationAxis, params: RadioParams): string {
  const at = r6(anchor.style[axis]);
  return stationStep(anchor, axis, params) === 0
    ? `${at}`
    : `${AXES[axis].min}..${AXES[axis].max} * &b${axis}`;
}

/**
 * The station's text: a `brown` walk for each axis that steps, `lap` sections long, from the anchor; `&mine` the
 * style point they write, `&style` playing it, and energy on `&energy`.
 */
export function stationText(
  anchor: StationAnchor,
  params: RadioParams = RADIO,
  lap = STATION_LAP,
): string {
  const walkers = STATION_AXES.flatMap((axis) => {
    const step = stationStep(anchor, axis, params);
    if (step === 0) return [];
    const { min, max } = AXES[axis];
    return [
      `&b${axis} seed=${stationSeed(anchor.seed, axis)} step=1m/${STATION_SECTION_BARS} brown(${lap}, ${step}, ${min}..${max}, ${r6(anchor.style[axis])})`,
    ];
  });
  const axis = (a: StyleAxisName) => `${CELLS_AXIS[a]}=${written(anchor, a, params)}`;
  return [
    `&bar meter("4/4") step=${STATION_BPM}bpm`,
    ...walkers,
    `&${STATION_CELL} map=style ${STYLE_AXIS_NAMES.map(axis).join(' ')}`,
    `&style style=&${STATION_CELL}`,
    // (a style names every axis: energy rides on sync, the others held at 0)
    `&${ENERGY_CELL} map=style sync=${written(anchor, 'energy', params)} harm=0 bite=0 mood=0`,
  ].join('\n');
}

/** What the station's text plays at a section: the four style axes and energy. */
export type StationPoint = Readonly<Record<StationAxis, number>>;

/**
 * The point `text` plays `since` sections after its anchor, read at the section's start (half a second in, clear of
 * the step's edge) through cells' `styleAt`.
 */
export function stationAt(text: string, since: number): StationPoint {
  if (!(Number.isInteger(since) && since >= 0))
    throw new Error(`stationAt: ${since} is not a count of sections`);
  const seconds = since * STATION_SECTION_SECONDS + 0.5;
  const point = styleAt(text, seconds, { cell: STATION_CELL });
  const energy = styleAt(text, seconds, { cell: ENERGY_CELL });
  if (!point || !energy) throw new Error('stationAt: the station’s text does not compile');
  return {
    ...(Object.fromEntries(STYLE_AXIS_NAMES.map((a, i) => [a, point[i]!])) as Record<
      StyleAxisName,
      number
    >),
    energy: energy[0]!,
  };
}

/** cells' `seeded` (mulberry32). Lifted from yggi/cells src/engine/seeded.ts @ 0eaaf43. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** cells' `seedOf` (32-bit FNV-1a). Lifted from yggi/cells src/engine/seeded.ts @ 0eaaf43. */
function seedOf(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/**
 * `brown(n, step, lo..hi, from)`'s n values for a cell's `seed=`, as cells writes them: a walk from `from`, each step
 * uniform in ±step, bridged, folded back at the range's ends, each value to six places.
 * Lifted from yggi/cells src/engine/parser/generators.ts @ 0eaaf43 (`noiseValues`, its brown).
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

/** What a station's text plays at each section of its lap, axis by axis: what `stationAt` reads, computed. */
export type StationWalk = Readonly<Record<StationAxis, readonly number[]>>;

/**
 * Each axis's values over the station's lap, as its text plays them: `brownValues` where the axis steps, its number,
 * held, where it doesn't. A section's point is each axis's value at its index (`walkAt`), what `stationAt` reads
 * from `stationText(anchor, params, lap)` at that section.
 */
export function stationWalk(
  anchor: StationAnchor,
  params: RadioParams = RADIO,
  lap = STATION_LAP,
): StationWalk {
  return Object.fromEntries(
    STATION_AXES.map((axis) => {
      const step = stationStep(anchor, axis, params);
      const at = r6(anchor.style[axis]);
      const { min, max } = AXES[axis];
      return [
        axis,
        step === 0
          ? Array.from({ length: lap }, () => at)
          : brownValues(lap, stationSeed(anchor.seed, axis), step, [min, max], at),
      ];
    }),
  ) as Record<StationAxis, number[]>;
}

/** The point a station's walk plays `since` sections after its anchor. */
export function walkAt(walk: StationWalk, since: number): StationPoint {
  const lap = walk.sync.length;
  if (!(Number.isInteger(since) && since >= 0 && since < lap))
    throw new Error(`walkAt: ${since} is not a section of a lap of ${lap}`);
  return Object.fromEntries(STATION_AXES.map((a) => [a, walk[a][since]!])) as Record<
    StationAxis,
    number
  >;
}
