import { describe, expect, it } from 'vitest';
import { PROTOTYPE_PRESETS, type Style } from '../src/index.ts';
import { brownStation, brownTables, brownValues, pointAt } from './radio-brown.ts';
import { KIND_BOUND, kindsCompared, SETTINGS } from './radio-walk.ts';

/** Ambient tuned in hot and low, so every axis's walk folds at an end within 64 sections. */
const tuned: Style = { ...PROTOTYPE_PRESETS[3]!.style, entropy: 1, energy: 0.2 };

describe('the radio written as cells’ brown (#782)', () => {
  it('computes each axis’s table as cells’ styleAt reads the station’s text, to the last place, over 64 sections', () => {
    const text = brownStation(tuned, 7, 512);
    const tables = brownTables(tuned, 7, 512);
    for (let k = 0; k < 64; k++) {
      const [sync, harm, artic, mood] = pointAt(text, k, 'mine');
      expect([sync, harm, artic, mood, pointAt(text, k, 'energy')[0]], `section ${k}`).toEqual([
        tables.sync[k],
        tables.harm[k],
        tables.artic[k],
        tables.mood[k],
        tables.energy[k],
      ]);
    }
  });

  it('starts at the preset, and on a lap of the run’s own sections comes home at its end: why the lap is 8 runs long', () => {
    const walk = brownValues(64, 3, 0.1, [0, 1], 0.55);
    expect(walk[0]).toBe(0.55);
    // (bridged: where its 64th step would land is its start, so the walk's last value is a step from home)
    expect(Math.abs(walk[63]! - 0.55)).toBeLessThanOrEqual(0.1 + 1e-6);
    expect(Math.max(...walk.map((x) => Math.abs(x - 0.55)))).toBeGreaterThan(0.2);
  });

  it(`walks each axis as far over 32 sections as the walk does, within ${100 * KIND_BOUND} % (entropy 0.3, energy 0.5, 2 seeds a preset, 3 hours)`, () => {
    const [compared] = kindsCompared(
      SETTINGS.filter((s) => s.entropy === 0.3 && s.energy === 0.5 && s.energyWalks),
      2,
    );
    const distances = compared!.columns.filter((c) => c.name.endsWith('/32'));
    expect(distances).toHaveLength(6);
    for (const c of distances) expect(Math.abs(c.off), c.name).toBeLessThan(KIND_BOUND);
  });
});
