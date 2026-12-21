import { beforeAll, describe, expect, it } from 'vitest';
import { LAYER_CAP, METER_HOLD, MISS_DISTANCE, SECTION_BARS } from '../src/index.ts';
import {
  gridDistances,
  learnedBytes,
  learningRuns,
  lockIn,
  meterRuns,
  missShare,
  queryCost,
  wentBack,
} from './meter-radio.ts';

// Played before the tests rather than as the file is imported, so the time is the file's, and run first (the
// engine's `hookTimeout`).
let RUNS: ReturnType<typeof meterRuns> = [];
let changes: (typeof RUNS)[number]['changes'][number][] = [];
let sections = 0;
// (E34 again with no margin for the meter playing, and with half of it: the times each goes back)
let backs: number[] = [];
beforeAll(() => {
  RUNS = meterRuns();
  backs = [0, METER_HOLD / 2].map(
    (hold) =>
      meterRuns(undefined, undefined, { miss: MISS_DISTANCE, hold }).flatMap(wentBack).length,
  );
  changes = RUNS.flatMap((r) => r.changes);
  sections = RUNS.reduce((n, r) => n + r.sections, 0);
  if (process.env.E34_REPORT) {
    const minutes: Record<string, number> = {};
    for (const r of RUNS)
      for (const [k, v] of Object.entries(r.minutes)) minutes[k] = (minutes[k] ?? 0) + v;
    console.log({ changes: changes.length, sections, minutes });
    for (const r of RUNS) console.log(r.preset, r.seed, r.changes.length, r.missed);
  }
});

describe('the composer asks the repository for its meter while the radio walks (E34)', () => {
  // (since cells v0.23.0 a meter's point is on sync, harm and bite alone, energy having left the style point and a meter
  // speaking to no mood, so the walk crosses its borders about twice as often, and goes back once: decision 076)
  // (416 times before cells v0.24.0, whose plain and swung 4/4 sit at its eight new styles' points too; 414 at cells
  // v0.24.0, and 461 with 2/4 and 2/2 among the band's meters, #652, the walk playing 2/4 for 80 of its 7,200 minutes
  // and 2/2 for 6, near their points: 26,689 sections before, 27,068 now; 463 since cells v0.25.1, whose swung
  // sixteenths are a second choice 0.1 off Acid's point, yggi/cells#540; 453 since cells v0.30.0, whose Ambient 4/4 is
  // the plain bar's, its lean of 31/60 dropped, so the walk crosses no border between the two: 27,061 sections, 27,068
  // before; 453 before cells v0.37.0, where a style's name carries its area, so the plain bar placed at Synth-pop is
  // found anywhere in Synth-pop's area and the walk crosses its border more often, cells decision 132; back once before
  // it, where it is back 9 times more between the plain bar and the funk meter in walks from Synth-pop and Deep house: at
  // the area's edge a query's distance to what is placed there jumps from 0 to the centre's, a cliff the decision names)
  // (477 times, 27,061 sections, back 10 times, 9 of them between the plain bar and the funk meter and once to 10/8, before the radio walked its station's cells text, #832)
  it('changes the meter only where a section starts, 491 times in 120 hours, and back at the next section 11 times, all between the plain bar and the funk meter at Synth-pop’s edge (E34)', () => {
    expect(RUNS).toHaveLength(40);
    expect(changes).toHaveLength(491);
    for (const c of changes) expect(c.bar % SECTION_BARS, `${c.from} to ${c.to}`).toBe(0);
    expect(RUNS.flatMap(wentBack)).toEqual([
      { bar: 312, section: 39, from: 'bar', to: 'funk_meter' },
      { bar: 56, section: 7, from: 'bar', to: 'funk_meter' },
      { bar: 64, section: 8, from: 'funk_meter', to: 'bar' },
      { bar: 128, section: 16, from: 'funk_meter', to: 'bar' },
      { bar: 400, section: 50, from: 'bar', to: 'funk_meter' },
      { bar: 408, section: 51, from: 'funk_meter', to: 'bar' },
      { bar: 736, section: 92, from: 'funk_meter', to: 'bar' },
      { bar: 768, section: 96, from: 'funk_meter', to: 'bar' },
      { bar: 856, section: 107, from: 'funk_meter', to: 'bar' },
      { bar: 864, section: 108, from: 'bar', to: 'funk_meter' },
      { bar: 3688, section: 461, from: 'funk_meter', to: 'bar' },
    ]);
    expect(sections).toBe(26989);
  });

  // (381 and 18 before cells v0.24.0; 361 and 25 at cells v0.24.0, before 2/4 and 2/2 were among the band's meters, #652;
  // 379 and 26 before cells v0.25.1, whose swung sixteenths are a second choice near Acid's point, yggi/cells#540; 387
  // and 27 before cells v0.30.0, whose Ambient 4/4 is the plain bar's; 380 and 26 before cells v0.37.0's areas, cells
  // decision 132)
  // (397 and 42 before the radio walked its station's cells text, #832)
  it('goes back 450 times with no margin for the meter playing, and 34 times with half of it (E34)', () => {
    expect(backs).toEqual([450, 34]);
  });

  // (since cells v0.24.0, whose plain 4/4 sits at Trip-hop's and Salsa's points too, far toward the axes' corners: 70
  // sections missed before, 2.94 % of the space, the farthest point 0.449 away)
  it('misses in none of the radio’s sections, 0.1 % of the axes’ space, in its corners (E34)', () => {
    expect(RUNS.reduce((n, r) => n + r.missed, 0)).toBe(0);
    const grid = gridDistances();
    expect(missShare(grid).toFixed(4)).toBe('0.0010');
    expect(grid.reduce((a, d) => Math.max(a, d), 0).toFixed(3)).toBe('0.342');
  });

  it('moves the style’s point 0.014 a section on average, 0.021 at the 99th percentile: about the margin (E34)', () => {
    const moves = RUNS.flatMap((r) => r.moves).sort((a, b) => a - b);
    const mean = moves.reduce((a, b) => a + b, 0) / moves.length;
    expect(mean.toFixed(3)).toBe('0.014');
    expect(moves[Math.floor(moves.length * 0.99)]!.toFixed(3)).toBe('0.021');
  });

  it('asks in well under 1 ms a section (E34)', () => {
    expect(queryCost(() => performance.now())).toBeLessThan(0.1);
  });
});

describe('the band learns the meters it keeps while the radio walks (E34, #398)', () => {
  let LEARNED: ReturnType<typeof learningRuns> = [];
  beforeAll(() => {
    LEARNED = learningRuns();
  });

  // (1.92 points (0.79), 92.72 % to 94.64 % over 26,776 sections, before cells v0.24.0; 1.53 points (0.54), 93.65 % to
  // 95.18 % over 26,658 sections, before 2/4 and 2/2 were among the band's meters, #652; 93.72 % before cells v0.30.0;
  // 95.26 % and 1.55 points before cells v0.37.0's areas, cells decision 132)
  // (1.57 points (0.55), 93.71 % to 95.28 % over 27,143 sections, before the radio walked its station's cells text, #832: the station keeps a run among its 3 most used
  // meters more than the walk did, 95.33 % unlearned, so learning has less to add)
  it('adds 0.5 points to the share of sections among a run’s 3 most used meters, within 5 with twice its error (cells decision 048)', () => {
    // The same walks, each run paired with its own unlearned: a meter learned may last other than the one it replaced, so the hours hold other counts of sections.
    expect(LEARNED.map((r) => [r.preset, r.seed])).toEqual(RUNS.map((r) => [r.preset, r.seed]));
    expect(LEARNED.reduce((n, r) => n + r.sections, 0)).toBe(27490);
    const { before, after, added, error } = lockIn(RUNS, LEARNED);
    if (process.env.E34_REPORT) console.log({ before, after, added, error });
    expect([before.toFixed(4), after.toFixed(4)]).toEqual(['0.9533', '0.9585']);
    expect(added.toFixed(2)).toBe('0.52');
    expect(error.toFixed(2)).toBe('0.37');
    expect(added + 2 * error).toBeLessThanOrEqual(5);
  });

  // (248 before cells v0.24.0, where the walk unlearned missed 70 sections; 261 before 2/4 and 2/2 were among the band's
  // meters, #652; 296 before cells v0.25.1's swung sixteenths near Acid's point, yggi/cells#540; 298 before cells
  // v0.30.0, whose Ambient 4/4 is the plain bar's; 293 before cells v0.37.0's areas, cells decision 132, and never back
  // at the next section, where it is back 7 times at Synth-pop's area edge, as the walk unlearned)
  // (311 times, back 7, before the radio walked its station's cells text, #832)
  it('changes the meter 344 times in 120 hours, back at the next section 10 times, all at Synth-pop’s edge, and misses never: learning reaches farther', () => {
    expect(LEARNED.reduce((n, r) => n + r.changes.length, 0)).toBe(344);
    expect(LEARNED.flatMap(wentBack)).toEqual([
      { bar: 56, section: 7, from: 'bar', to: 'funk_meter' },
      { bar: 64, section: 8, from: 'funk_meter', to: 'bar' },
      { bar: 128, section: 16, from: 'funk_meter', to: 'bar' },
      { bar: 400, section: 50, from: 'bar', to: 'funk_meter' },
      { bar: 408, section: 51, from: 'funk_meter', to: 'bar' },
      { bar: 736, section: 92, from: 'funk_meter', to: 'bar' },
      { bar: 768, section: 96, from: 'funk_meter', to: 'bar' },
      { bar: 856, section: 107, from: 'funk_meter', to: 'bar' },
      { bar: 864, section: 108, from: 'bar', to: 'funk_meter' },
      { bar: 3688, section: 461, from: 'funk_meter', to: 'bar' },
    ]);
    expect(LEARNED.reduce((n, r) => n + r.missed, 0)).toBe(0);
  });

  // (945 bytes and 9 points before cells v0.24.0; 1,074 before cells v0.30.0, whose meters' ids are shorter, `funk_meter`
  // where it was `meter(swing=16n:.6)`, decision 103; 979 before cells v0.37.0, whose raised points keep the area a
  // style's name carries, cells decision 132)
  // (1,022 bytes and 10 points before the radio walked its station's cells text, #832)
  it(`keeps a layer of at most 1,098 bytes after 3 hours, far under its cap of ${LAYER_CAP.toLocaleString('en')}`, () => {
    const bytes = learnedBytes(LEARNED);
    expect(Math.max(...bytes)).toBe(1098);
    expect(Math.max(...LEARNED.map((r) => r.layer!.points.length))).toBe(11);
  });
});
