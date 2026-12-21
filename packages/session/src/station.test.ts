import { INITIAL_STYLE, STATION_AXES, type Style, stationAt, walkTempo } from '@jambot/engine';
import { describe, expect, it } from 'vitest';
import { type Station, onward, readStation, retune, textOf, tuneIn } from './station.ts';

/** The styles of `sections` sections on from `style`, with the station after each. */
function stations(from: Style, station: Station, sections: number) {
  const out = [{ station, style: from }];
  for (let i = 0; i < sections; i++) out.push(onward(out.at(-1)!.station, out.at(-1)!.style));
  return out;
}

const r6 = (x: number) => Math.round(x * 1e6) / 1e6;
const hot: Style = { ...INITIAL_STYLE, entropy: 1 };
const axes = (style: Style) => STATION_AXES.map((a) => style[a]);

describe('a radio station in a session, read from a cells text (#313, #617)', () => {
  it('is tuned in at no section yet, anchors where the style is, and reads its text a section on', () => {
    const tuned = tuneIn(7);
    expect(tuned).toEqual({ seed: 7, walked: 0, drift: 1, anchor: null });
    const next = onward(tuned, hot);
    expect(next.station.walked).toBe(1);
    expect(next.station.anchor).toEqual({
      point: Object.fromEntries(STATION_AXES.map((a) => [a, hot[a]])),
      entropy: 1,
      at: 0,
    });
    const text = textOf(next.station, next.station.anchor!);
    expect(stationAt(text, 0)).toEqual(
      Object.fromEntries(STATION_AXES.map((a) => [a, r6(hot[a])])),
    );
    expect(axes(next.style)).toEqual(STATION_AXES.map((a) => stationAt(text, 1)[a]));
    expect(next.style.bpm).toBe(walkTempo(hot, 7, 0));
    expect(next.style.entropy).toBe(1);
  });

  it('keeps its anchor while the style is where it left it, and moves every axis', () => {
    const run = stations(hot, tuneIn(3), 24);
    for (const { station } of run.slice(1)) expect(station.anchor!.at).toBe(0);
    for (const axis of STATION_AXES)
      expect(new Set(run.map((s) => s.style[axis])).size, axis).toBeGreaterThan(12);
  });

  it('anchors again where a player moved the style, and walks on from there (#627)', () => {
    const run = stations(hot, tuneIn(3), 6);
    const moved = { ...run.at(-1)!.style, harm: 0.9 };
    const next = onward(run.at(-1)!.station, moved);
    expect(next.station.anchor).toMatchObject({ at: 6, entropy: 1 });
    expect(next.station.anchor!.point.harm).toBe(0.9);
    expect(Math.abs(next.style.harm - 0.9)).toBeLessThanOrEqual(0.1 + 1e-6);
  });

  it('anchors again where the entropy changed, and holds every axis at an entropy of 0 or a drift of 0', () => {
    const run = stations(hot, tuneIn(3), 4);
    const calm = { ...run.at(-1)!.style, entropy: 0 };
    const held = stations(calm, run.at(-1)!.station, 5);
    expect(held[1]!.station.anchor!.at).toBe(4);
    for (const { style } of held) expect(axes(style)).toEqual(axes(calm).map(r6));
    for (const { style } of stations(hot, tuneIn(3, 0), 5).slice(1))
      expect(axes(style)).toEqual(axes(hot).map(r6));
  });

  it('never replays its draws after anchoring again at the same point', () => {
    const run = stations(hot, tuneIn(3), 8);
    const again = stations(hot, run.at(-1)!.station, 8);
    expect(again.map((s) => s.style.sync)).not.toEqual(run.map((s) => s.style.sync));
  });

  it('carries nothing but its seed, its count, its drift and its anchor, so a station resumed from them reads the same', () => {
    const run = stations(hot, tuneIn(3), 30);
    for (const at of [1, 17, 29]) {
      const kept = readStation(JSON.parse(JSON.stringify(run[at]!.station)))!;
      const resumed = stations(run[at]!.style, kept, 30 - at);
      expect(resumed.at(-1)).toEqual(run.at(-1));
    }
  });

  it('walks another way from another seed', () => {
    const a = stations(hot, tuneIn(1), 12).at(-1)!;
    const b = stations(hot, tuneIn(2), 12).at(-1)!;
    expect(a.style).not.toEqual(b.style);
  });

  it('reads a station kept before #617 as one with no anchor, and refuses what is not one', () => {
    expect(readStation({ seed: 4, walked: 12 })).toEqual({
      seed: 4,
      walked: 12,
      drift: 1,
      anchor: null,
    });
    const kept = stations(hot, tuneIn(9), 5).at(-1)!.station;
    expect(readStation(JSON.parse(JSON.stringify(kept)))).toEqual(kept);
    for (const bad of [
      null,
      7,
      {},
      { seed: 1 },
      { walked: 1 },
      { seed: 1.5, walked: 0 },
      { seed: 1, walked: -1 },
      { seed: 1, walked: 0.5 },
      { seed: '1', walked: 0 },
      { seed: Number.NaN, walked: 0 },
      { seed: 1, walked: 0, drift: 2 },
      { seed: 1, walked: 3, anchor: { point: {}, entropy: 1, at: 0 } },
      { seed: 1, walked: 3, anchor: { ...kept.anchor, at: 4 } },
      { seed: 1, walked: 3, anchor: { ...kept.anchor, at: 0, entropy: -1 } },
    ])
      expect(readStation(bad), JSON.stringify(bad)).toBeNull();
  });
});

describe('the station’s drift (#631)', () => {
  it('weighs the tempo’s steps as the text’s: held at 0, the radio’s whole walk at 1', () => {
    for (const { style } of stations(hot, tuneIn(3, 0), 6).slice(1))
      expect(style.bpm).toBe(hot.bpm);
    const whole = stations(hot, tuneIn(3), 6);
    for (const [i, { style }] of whole.slice(1).entries())
      expect(style.bpm).toBe(walkTempo(whole[i]!.style, 3, i));
  });

  it('retuned, keeps its seed and its count, and walks on from where the style is, with no jump', () => {
    const run = stations(hot, tuneIn(3), 6);
    const { station, style } = run.at(-1)!;
    const slower = retune(station, 0.25);
    expect(slower).toMatchObject({ seed: 3, walked: 6, drift: 0.25, anchor: null });
    expect(retune(station, 1)).toBe(station);
    const next = onward(slower, style);
    expect(next.station.anchor).toMatchObject({ at: 6, point: { harm: style.harm } });
    for (const axis of STATION_AXES)
      expect(Math.abs(next.style[axis] - style[axis]), axis).toBeLessThanOrEqual(0.25 * 0.1 + 1e-6);
  });

  it('moves less the lower the drift', () => {
    const reach = (drift: number) => {
      const run = stations(hot, tuneIn(11, drift), 32);
      return Math.max(...run.map((s) => Math.abs(s.style.harm - hot.harm)));
    };
    expect(reach(0)).toBe(0);
    expect(reach(0.2)).toBeLessThan(reach(1));
  });

  it('refuses a drift outside 0 to 1', () => {
    for (const drift of [-0.5, 1.5, Number.NaN])
      expect(() => retune(tuneIn(1), drift), String(drift)).toThrow(/drift/);
  });
});
