import { describe, expect, it } from 'vitest';
import { barStart } from './events.ts';
import { timeConstant } from './fading.ts';
import { SECTION_BARS } from './form.ts';
import { HISTORY_DECAY } from './history.ts';
import { RADIO, type RadioParams, walkTempo } from './radio.ts';
import { type Station, onward, retune, textOf, tuneIn } from './station.ts';
import { STATION_AXES, STATION_LAP, stationAt } from './station-text.ts';
import {
  AXIS_NAMES,
  type Axis,
  INITIAL_STYLE,
  PRESETS,
  PRESET_GLIDE,
  type Style,
  type StyleTrack,
  glideTo,
  holding,
  rateAt,
} from './style.ts';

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
      const kept = JSON.parse(JSON.stringify(run[at]!.station)) as Station;
      const resumed = stations(run[at]!.style, kept, 30 - at);
      expect(resumed.at(-1)).toEqual(run.at(-1));
    }
  });

  it('walks another way from another seed', () => {
    const a = stations(hot, tuneIn(1), 12).at(-1)!;
    const b = stations(hot, tuneIn(2), 12).at(-1)!;
    expect(a.style).not.toEqual(b.style);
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

describe('the station left alone, as the band hears it (#313, C1, Q11, A4)', () => {
  const range = (n: number) => [...Array(n).keys()];
  const mean = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const UNIT = STATION_AXES;
  /** The styles of a station tuned in at `from`, left alone for `sections` sections, with steps of `params`. */
  const alone = (from: Style, seed: number, sections: number, params: RadioParams = RADIO) => {
    let at = { station: tuneIn(seed), style: from };
    const out = [from];
    for (let i = 1; i < sections; i++) out.push((at = onward(at.station, at.style, params)).style);
    return out;
  };
  /** Every step of `params` times `factor`, and its tempo's lean too. */
  const scaled = (factor: number): RadioParams => ({
    step: Object.fromEntries(AXIS_NAMES.map((a) => [a, RADIO.step[a] * factor])) as Style,
    tempoLean: RADIO.tempoLean * factor,
  });

  it('holds entropy, the walk’s temperature, and walks every other axis', () => {
    const run = alone({ ...INITIAL_STYLE, entropy: 0.7 }, 3, 200);
    for (const style of run) expect(style.entropy).toBe(0.7);
    for (const axis of [...UNIT, 'bpm'] as const)
      expect(new Set(run.map((s) => s[axis])).size, axis).toBeGreaterThan(100);
  });

  it('glides no faster than a preset change between the presets farthest apart on each axis, so nothing jumps (C1), and steps twenty times as wide would', () => {
    const steps = barStart(SECTION_BARS);
    const fastest = (axis: Axis) => {
      const values = axis === 'entropy' ? [0, 1] : PRESETS.map((p) => p.style[axis]);
      const track = glideTo(
        holding({ ...INITIAL_STYLE, [axis]: Math.min(...values) }),
        { [axis]: Math.max(...values) },
        0,
        PRESET_GLIDE,
      );
      return Math.max(...range(PRESET_GLIDE).map((p) => Math.abs(rateAt(axis, track[axis], p))));
    };
    const limits = Object.fromEntries(AXIS_NAMES.map((a) => [a, fastest(a)])) as Style;
    const rates = (params: RadioParams, seed: number) => {
      const styles = alone({ ...INITIAL_STYLE, entropy: 1 }, seed, 120, params);
      let track: StyleTrack = holding(styles[0]!);
      const most = Object.fromEntries(AXIS_NAMES.map((a) => [a, 0])) as Record<Axis, number>;
      for (const [section, style] of styles.entries()) {
        track = glideTo(track, style, section * steps, PRESET_GLIDE);
        for (const position of range(steps).map((p) => section * steps + p))
          for (const axis of AXIS_NAMES)
            most[axis] = Math.max(most[axis], Math.abs(rateAt(axis, track[axis], position)));
      }
      return most;
    };
    for (const seed of [1, 2, 3]) {
      const most = rates(RADIO, seed);
      for (const axis of AXIS_NAMES) expect(most[axis], axis).toBeLessThanOrEqual(limits[axis]);
    }
    const wild = rates(scaled(20), 1);
    expect(UNIT.some((axis) => wild[axis] > limits[axis])).toBe(true);
  });

  it('is tethered to no point: left alone, it anchors again at half its lap, where its bridge has carried it farthest, so two laps on, cool, it is as far from where it began as an untethered walk would be', () => {
    const cool = { ...INITIAL_STYLE, entropy: 0.15 };
    const half = STATION_LAP / 2;
    let at = { station: tuneIn(5), style: cool };
    // Anchored at 0, it reads sections 1 to half − 1 of its text; the next section is read from a new anchor.
    for (let i = 1; i < half; i++) at = onward(at.station, at.style);
    expect(at.station.anchor!.at).toBe(0);
    at = onward(at.station, at.style);
    expect(at.station.anchor!.at).toBe(half - 1);
    // Two laps on, each axis about √(2 lap) steps of spread step / √3 from where it began, where a bridge anchored again only at each lap's end would bring it back to within a few steps.
    const far = range(8).flatMap((seed) => {
      const last = alone(cool, seed + 1, 2 * STATION_LAP + 1).at(-1)!;
      return UNIT.map((axis) => Math.abs(last[axis] - cool[axis]) / (RADIO.step[axis] * 0.15));
    });
    expect(mean(far)).toBeGreaterThan(15);
  });

  it('wanders freely, pulled nowhere: hot, from Techno, each tenth of each unit axis holds about a tenth of the time after the first 1,000 sections, so it never comes home (Q11)', () => {
    const techno = { ...PRESETS.find((p) => p.name === 'Techno')!.style, entropy: 1 };
    const walks = range(32).map((seed) => alone(techno, seed + 1, 5000).slice(1000));
    for (const axis of UNIT) {
      const tenths = range(10).map(() => 0);
      for (const style of walks.flat()) tenths[Math.min(9, Math.floor(style[axis] * 10))]!++;
      const total = walks.flat().length;
      for (const [tenth, count] of tenths.entries()) {
        expect(count / total, `${axis} tenth ${tenth}`).toBeGreaterThan(0.06);
        expect(count / total, `${axis} tenth ${tenth}`).toBeLessThan(0.14);
      }
    }
  });

  it('remembers itself far longer than the key’s loop: at its hottest, on its quickest axis, over ten times the key’s 6.7 bars, where a walk stepped every bar and eight times as wide would forget sooner than the key (A4)', () => {
    const keyBars = timeConstant(HISTORY_DECAY);
    const remembers = (params: RadioParams, barsAStep: number) => {
      const walks = range(16).map((seed) =>
        alone({ ...INITIAL_STYLE, entropy: 1 }, seed + 1, 4000, params),
      );
      return Math.min(
        ...UNIT.map((axis) => {
          const m = mean(walks.flat().map((s) => s[axis]));
          let together = 0;
          let alone = 0;
          for (const styles of walks)
            for (const [i, style] of styles.entries()) {
              alone += (style[axis] - m) ** 2;
              if (i > 0) together += (style[axis] - m) * (styles[i - 1]![axis] - m);
            }
          return barsAStep * timeConstant(together / alone);
        }),
      );
    };
    expect(keyBars).toBeCloseTo(6.67, 2);
    expect(remembers(RADIO, SECTION_BARS)).toBeGreaterThan(10 * keyBars);
    expect(remembers(scaled(8), 1)).toBeLessThan(keyBars);
  });
});
