/**
 * The radio's station as a session keeps it (#313, #617): a few numbers, read back from a snapshot or a reload
 * (`readStation`). The station and its walk are the engine's (`packages/engine/src/station.ts`), re-exported here,
 * since the session carries the station (the owner, #313). Pure.
 */

import { STATION_AXES, type Station, type StationAnchor, type StationPoint } from '@jambot/engine';

export {
  type Station,
  type StationAnchor,
  anchorSeed,
  onward,
  retune,
  textOf,
  tuneIn,
} from '@jambot/engine';

const unit = (x: unknown): x is number => typeof x === 'number' && x >= 0 && x <= 1;

function readAnchor(data: unknown, walked: number): StationAnchor | null | undefined {
  if (data === null || data === undefined) return null;
  if (typeof data !== 'object') return undefined;
  const { point, entropy, at } = data as Partial<Record<string, unknown>>;
  if (!unit(entropy) || !Number.isInteger(at) || (at as number) < 0 || (at as number) > walked)
    return undefined;
  if (typeof point !== 'object' || point === null) return undefined;
  const values = point as Partial<Record<string, unknown>>;
  if (!STATION_AXES.every((a) => unit(values[a]))) return undefined;
  return {
    point: Object.fromEntries(STATION_AXES.map((a) => [a, values[a]])) as StationPoint,
    entropy,
    at: at as number,
  };
}

/**
 * A station as it was kept, or null for anything that isn't one. A station kept before #617, a seed and a count,
 * reads with a drift of 1 and no anchor: it is anchored where the style is at its next section.
 */
export function readStation(data: unknown): Station | null {
  if (typeof data !== 'object' || data === null) return null;
  const { seed, walked, drift = 1, anchor } = data as Partial<Record<string, unknown>>;
  if (!Number.isInteger(seed) || !Number.isInteger(walked) || (walked as number) < 0) return null;
  if (!unit(drift)) return null;
  const read = readAnchor(anchor, walked as number);
  if (read === undefined) return null;
  return { seed: seed as number, walked: walked as number, drift, anchor: read };
}
