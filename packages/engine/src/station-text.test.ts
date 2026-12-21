import { describe, expect, it } from 'vitest';
import { RADIO } from './radio.ts';
import {
  STATION_AXES,
  type StationSource,
  STATION_LAP,
  brownValues,
  stationAt,
  stationStep,
  stationText,
  stationWalk,
  walkAt,
} from './station-text.ts';
import { AXES, PROTOTYPE_PRESETS } from './style.ts';

/** Ambient tuned in at full entropy and low energy, so every axis's walk folds at an end within 64 sections. */
const hot: StationSource = {
  style: { ...PROTOTYPE_PRESETS[3]!.style, entropy: 1, energy: 0.2 },
  seed: 7,
  drift: 1,
};
const SECTIONS = 64;
const walked = (anchor: StationSource) => {
  const text = stationText(anchor);
  return Array.from({ length: SECTIONS }, (_, k) => stationAt(text, k));
};
const r6 = (x: number) => Math.round(x * 1e6) / 1e6;

describe('the radio’s station as a cells text (#617)', () => {
  const run = walked(hot);

  it('starts where it was anchored, on every axis', () => {
    for (const axis of STATION_AXES) expect(run[0]![axis], axis).toBe(r6(hot.style[axis]));
  });

  it(`walks every axis inside its range, and away from where it started, over ${SECTIONS} sections`, () => {
    for (const axis of STATION_AXES) {
      const values = run.map((p) => p[axis]);
      expect(Math.min(...values), axis).toBeGreaterThanOrEqual(AXES[axis].min);
      expect(Math.max(...values), axis).toBeLessThanOrEqual(AXES[axis].max);
      expect(new Set(values).size, axis).toBeGreaterThan(SECTIONS / 2);
    }
  });

  it('steps each axis by the radio’s step times the entropy and the drift (#631)', () => {
    for (const axis of STATION_AXES) {
      expect(stationStep(hot, axis), axis).toBe(r6(RADIO.step[axis]));
      expect(stationStep({ ...hot, drift: 0.5 }, axis), axis).toBe(r6(RADIO.step[axis] / 2));
      expect(stationStep({ ...hot, style: { ...hot.style, entropy: 0.3 } }, axis), axis).toBe(
        r6(RADIO.step[axis] * 0.3),
      );
    }
    expect(stationText({ ...hot, drift: 0.5 })).toContain(
      `brown(4096, ${r6(RADIO.step.harm / 2)}, 0..1,`,
    );
  });

  it('holds every axis exactly at a drift of 0 and at an entropy of 0, writing it as a number', () => {
    for (const anchor of [
      { ...hot, drift: 0 },
      { ...hot, style: { ...hot.style, entropy: 0 } },
    ]) {
      const text = stationText(anchor);
      expect(text).not.toContain('brown(');
      for (const k of [0, 5, 40])
        for (const axis of STATION_AXES)
          expect(stationAt(text, k)[axis], `${axis} at ${k}`).toBe(r6(anchor.style[axis]));
    }
  });

  it('walks another way on another seed', () => {
    const other = walked({ ...hot, seed: 8 });
    for (const axis of STATION_AXES)
      expect(
        other.map((p) => p[axis]),
        axis,
      ).not.toEqual(run.map((p) => p[axis]));
  });

  it('refuses a drift outside 0 to 1, and a section that is no count', () => {
    expect(() => stationText({ ...hot, drift: 1.5 })).toThrow(/drift/);
    expect(() => stationText({ ...hot, drift: -0.1 })).toThrow(/drift/);
    expect(() => stationAt(stationText(hot), -1)).toThrow(/count of sections/);
    expect(() => stationAt(stationText(hot), 1.5)).toThrow(/count of sections/);
  });

  it(`computes what cells reads from the text, to the last place: ${SECTIONS} sections from the anchor and the lap's last 8, stepping, at half the drift and held`, () => {
    const lastLap = Array.from({ length: 8 }, (_, i) => STATION_LAP - 8 + i);
    for (const anchor of [hot, { ...hot, drift: 0.5, seed: 3 }, { ...hot, drift: 0 }]) {
      const text = stationText(anchor);
      const walk = stationWalk(anchor);
      for (const k of [...Array.from({ length: SECTIONS }, (_, i) => i), ...lastLap])
        expect(walkAt(walk, k), `section ${k} at drift ${anchor.drift}`).toEqual(
          stationAt(text, k),
        );
    }
    expect(() => walkAt(stationWalk(hot), STATION_LAP)).toThrow(/lap/);
  });

  it('walks as cells’ brown, which is bridged: on a lap of a run’s own sections it comes home at its end, why the station’s lap is long', () => {
    const walk = brownValues(64, 3, 0.1, [0, 1], 0.55);
    expect(walk[0]).toBe(0.55);
    // (bridged: where its 64th step would land is its start, so the walk's last value is a step from home)
    expect(Math.abs(walk[63]! - 0.55)).toBeLessThanOrEqual(0.1 + 1e-6);
    expect(Math.max(...walk.map((x) => Math.abs(x - 0.55)))).toBeGreaterThan(0.2);
  });
});
