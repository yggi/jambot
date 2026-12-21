/**
 * A radio station in a session (#313, #617): a cells text the host reads a section at a time while nobody plays.
 *
 * The radio does not live in the band card but in the session (the owner, #313): a host switches it on, and at each
 * section's start the player glides its style track to what the station reads next. A client follows the track the
 * host sends, so it follows the station exactly; the station is the host's alone, and never on the wire.
 *
 * **The station is a cells text** (the owner, 2026-12-20, on #617): each axis but tempo a `brown` walk from where it
 * was anchored (`stationText`, `station-text.ts`). The band reads what the text plays as cells computes it
 * (`stationWalk`, held equal to cells' `styleAt` by a test), since compiling the text at the section line, where the
 * band lays its next notes, would make them late. Tempo steps as the radio's walk steps it (`walkTempo`), leaned by energy, since cells has no tempo axis (decision 037 D6).
 *
 * **The drift** (#631), 0 to 1, weighs every step, the text's and the tempo's: at 1 the radio's whole walk, at 0 the
 * style held exactly. A player sets it on the radio's slider (`retune`), where 0 takes the station off the air.
 *
 * **It is anchored again** wherever the style moved by anything but the station: a preset or a slider a player set, a
 * player's lean (each section it is held, as before), a snapshot restored, an entropy or a drift changed, or the lap's
 * end. So, as before, the style a player left is where the walk goes on from, with no second copy to disagree. An
 * anchor is the five axes' point, the entropy and the section it was set at; a station anchored at a section draws
 * from a seed of its own, so a walk anchored again never replays its draws.
 *
 * It carries a few numbers, not the text (the owner, 2026-12-20): the seed, the sections walked, the drift and the
 * anchor. The text is written from them, so a run resumed from them is the run from the start (S2).
 *
 * Pure: it counts and writes text, and knows no clock or device.
 */

import {
  STATION_AXES,
  STATION_LAP,
  type StationPoint,
  type StationWalk,
  type Style,
  stationText,
  stationWalk,
  walkAt,
  walkTempo,
} from '@jambot/engine';

/** Where a station was anchored: the point it walks from, the entropy that scales its steps, and the section. */
export interface StationAnchor {
  readonly point: StationPoint;
  readonly entropy: number;
  /** The section it was anchored at, counted as `walked` counts. */
  readonly at: number;
}

/** A station on the air: its seed, the sections it has walked, its drift, and where it was last anchored. */
export interface Station {
  readonly seed: number;
  readonly walked: number;
  /** How far it may drift, 0 (held exactly) to 1 (the radio's whole step) (#631). */
  readonly drift: number;
  /** Where it was last anchored; none before its first section, or in a station kept before #617. */
  readonly anchor: StationAnchor | null;
}

/** A station tuned in with a seed, before its first section. */
export const tuneIn = (seed: number, drift = 1): Station => ({
  seed,
  walked: 0,
  drift,
  anchor: null,
});

/**
 * The station with another drift (#631): its seed and its count kept, and anchored again at its next section wherever
 * the style is then, so the new weight walks on from there with no jump.
 */
export function retune(station: Station, drift: number): Station {
  if (!(drift >= 0 && drift <= 1)) throw new Error(`retune: drift ${drift} is not between 0 and 1`);
  return drift === station.drift ? station : { ...station, drift, anchor: null };
}

/** The seed of the walk anchored at section `at`: the station's seed and the section, so no two anchors draw alike. */
export const anchorSeed = (seed: number, at: number): number =>
  (((seed >>> 0) ^ Math.imul(at + 1, 0x9e3779b1)) >>> 0) % 100_000_000;

/** What the station's text is written from at an anchor. */
const writtenFrom = (station: Pick<Station, 'seed' | 'drift'>, anchor: StationAnchor) => ({
  style: { ...anchor.point, entropy: anchor.entropy, bpm: 0 } as Style,
  seed: anchorSeed(station.seed, anchor.at),
  drift: station.drift,
});

/** The station's text from an anchor: the cells text it plays. */
export const textOf = (station: Pick<Station, 'seed' | 'drift'>, anchor: StationAnchor): string =>
  stationText(writtenFrom(station, anchor));

const pointOf = (style: Style): StationPoint =>
  Object.fromEntries(STATION_AXES.map((a) => [a, style[a]])) as StationPoint;

/** The walks computed last, by the text they play: a station reads its anchor's walk once a section. */
const walks = new Map<string, StationWalk>();
const KEPT_WALKS = 4;

/** What the station's text plays `since` sections after its anchor. */
function readAt(station: Station, anchor: StationAnchor, since: number): StationPoint {
  const text = textOf(station, anchor);
  let walk = walks.get(text);
  if (!walk) {
    walk = stationWalk(writtenFrom(station, anchor));
    if (walks.size >= KEPT_WALKS) walks.delete(walks.keys().next().value!);
    walks.set(text, walk);
  }
  return walkAt(walk, since);
}

/** Whether `style` is where the station's text left it: the same entropy, and every axis where it read. */
function onStation(station: Station, anchor: StationAnchor, style: Style): boolean {
  const since = station.walked - anchor.at;
  if (style.entropy !== anchor.entropy || since + 1 >= STATION_LAP) return false;
  const read = readAt(station, anchor, since);
  return STATION_AXES.every((a) => Math.abs(read[a] - style[a]) < 1e-9);
}

/** The style a section on from `style`, and the station that read it; anchored again where `style` left the station. */
export function onward(station: Station, style: Style): { station: Station; style: Style } {
  const anchor =
    station.anchor && onStation(station, station.anchor, style)
      ? station.anchor
      : { point: pointOf(style), entropy: style.entropy, at: station.walked };
  const read = readAt(station, anchor, station.walked - anchor.at + 1);
  return {
    station: { ...station, walked: station.walked + 1, anchor },
    style: {
      ...style,
      ...read,
      bpm: walkTempo(style, station.seed, station.walked, station.drift),
    },
  };
}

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
