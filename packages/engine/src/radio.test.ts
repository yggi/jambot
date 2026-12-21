import { describe, expect, it } from 'vitest';
import { RADIO, type RadioParams, walkTempo } from './radio.ts';
import { AXES, INITIAL_STYLE, PRESETS, type Style } from './style.ts';

const range = (n: number) => [...Array(n).keys()];
const mean = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** The tempo at the start of each of `sections` sections, the style's other axes held. */
function tempos(
  from: Style,
  seed: number,
  sections: number,
  drift = 1,
  params: RadioParams = RADIO,
): number[] {
  const out = [from.bpm];
  for (let section = 1; section < sections; section++)
    out.push(walkTempo({ ...from, bpm: out.at(-1)! }, seed, section, drift, params));
  return out;
}

/** How far the tempo moves from one section to the next, in log tempo. */
const moves = (runs: readonly number[][]) =>
  runs.flatMap((bpms) => bpms.slice(1).map((bpm, i) => Math.log(bpm) - Math.log(bpms[i]!)));

/** The tempo's step twice as wide, and its lean. */
const twice: RadioParams = {
  step: { ...RADIO.step, bpm: 2 * RADIO.step.bpm },
  tempoLean: 2 * RADIO.tempoLean,
};
/** The middle of the tempo's axis, in log space: 104 bpm. */
const MID_BPM = Math.sqrt(AXES.bpm.min * AXES.bpm.max);

describe('the radio’s tempo (#313, #617)', () => {
  it('steps as it always has: the same tempos from the same seed, to the last bit, and others from another', () => {
    // (these are the tempos the radio's walk stepped before #617 made the other axes a cells text)
    const hot = { ...INITIAL_STYLE, entropy: 1, energy: 0.8 };
    let style: Style = hot;
    const run = range(6).map(
      (section) => (style = { ...style, bpm: walkTempo(style, 7, section) }).bpm,
    );
    // (in 65,536ths of a bpm, the grid `quantize` puts the tempo on)
    expect(run.map((bpm) => bpm * 65536)).toEqual([
      7079536, 7066356, 7068992, 7104066, 7040312, 6983436,
    ]);
    expect(tempos(hot, 8, 64)).not.toEqual(tempos(hot, 7, 64));
  });

  it('holds still at an entropy of 0, but for its lean: 0.0005 in log tempo a section up at an energy of 1, as much down at 0, none at 0.5', () => {
    for (const [energy, lean] of [
      [1, 0.0005],
      [0, -0.0005],
      [0.5, 0],
      [0.75, 0.00025],
    ] as const)
      for (const move of moves([
        tempos({ ...INITIAL_STYLE, bpm: MID_BPM, energy, entropy: 0 }, 1, 40),
      ]))
        expect(move).toBeCloseTo(lean, 6);
  });

  it('leans with energy as much when hot: the mean step at entropy 1 is the lean', () => {
    for (const [energy, lean] of [
      [1, 0.0005],
      [0, -0.0005],
      [0.5, 0],
    ] as const) {
      const runs = range(400).map((seed) =>
        tempos({ ...INITIAL_STYLE, bpm: MID_BPM, energy, entropy: 1 }, seed + 1, 64),
      );
      expect(mean(moves(runs)), String(energy)).toBeCloseTo(lean, 3.7);
    }
  });

  it('moves at most 1 % a section (0.01 in log tempo) at any energy and entropy, and uses that room; twice the steps would not keep to it', () => {
    const largest = (params: RadioParams) =>
      Math.max(
        ...[0, 1].flatMap((energy) =>
          range(8).flatMap((seed) =>
            moves([
              tempos(
                { ...INITIAL_STYLE, bpm: MID_BPM, energy, entropy: 1 },
                seed + 1,
                500,
                1,
                params,
              ),
            ]).map(Math.abs),
          ),
        ),
      );
    // The tempo is quantised to 2^-16 bpm, which moves its log by under 1e-6.
    const ceiling = 0.01 + 1e-6;
    expect(largest(RADIO)).toBeLessThanOrEqual(ceiling);
    expect(largest(RADIO)).toBeGreaterThan(0.0098);
    expect(largest(twice)).toBeGreaterThan(ceiling);
  });

  it('reflects at its ends: from every preset, hot and with steps forty times as wide, every tempo lies inside its axis', () => {
    const wide: RadioParams = { ...RADIO, step: { ...RADIO.step, bpm: 40 * RADIO.step.bpm } };
    for (const params of [RADIO, wide])
      for (const preset of PRESETS)
        for (const seed of [1, 2])
          for (const bpm of tempos({ ...preset.style, entropy: 1 }, seed, 500, 1, params)) {
            expect(bpm, preset.name).toBeGreaterThanOrEqual(AXES.bpm.min);
            expect(bpm, preset.name).toBeLessThanOrEqual(AXES.bpm.max);
          }
  });

  it('refuses a step that is negative or not a number, and a lean that is not a number', () => {
    const at = (params: RadioParams) => () => walkTempo(INITIAL_STYLE, 1, 1, 1, params);
    expect(at({ ...RADIO, step: { ...RADIO.step, bpm: -0.01 } })).toThrow(/step/);
    expect(at({ ...RADIO, step: { ...RADIO.step, bpm: Number.NaN } })).toThrow(/step/);
    expect(at({ ...RADIO, tempoLean: Infinity })).toThrow(/tempoLean/);
  });
});

describe('the radio’s tempo, weighed by the drift (#631)', () => {
  const hot: Style = { ...INITIAL_STYLE, entropy: 1, energy: 0.9 };
  const sections = range(64);

  it('walks its whole step at a drift of 1, the default, and holds it at 0', () => {
    for (const section of sections) {
      expect(walkTempo(hot, 5, section, 1)).toBe(walkTempo(hot, 5, section));
      expect(walkTempo(hot, 5, section, 0)).toBe(hot.bpm);
    }
  });

  it('moves less the lower the drift, step and lean alike', () => {
    const reach = (drift: number) =>
      Math.max(...sections.map((s) => Math.abs(Math.log(walkTempo(hot, 5, s, drift) / hot.bpm))));
    expect(reach(0.25)).toBeLessThan(reach(0.5));
    expect(reach(0.5)).toBeLessThan(reach(1));
    expect(reach(0.25)).toBeLessThanOrEqual((RADIO.step.bpm + RADIO.tempoLean) * 0.25 + 1e-4);
  });

  it('refuses a drift outside 0 to 1', () => {
    for (const drift of [-0.1, 1.1, Number.NaN])
      expect(() => walkTempo(hot, 5, 0, drift), String(drift)).toThrow(/drift/);
  });
});
