import type { Recogniser } from '@yggi/cells/repository';
import { beforeAll, describe, expect, it } from 'vitest';
import { LEAN_AHEAD } from '../src/index.ts';
import { warmedRecogniser } from '../src/recognised.ts';
import { against } from './homeostat-sensor.ts';
import {
  type RegulatedRun,
  type RunOptions,
  cameInside,
  costOf,
  insideOf,
  regulatedRuns,
  reversalsOf,
} from './homeostat.ts';

// E45 (#237, step 6): the homeostat's controller over the 8 presets, nobody playing, learning from an empty layer.
// Played before the tests rather than as the file is imported, so the time is the file's (the engine's `hookTimeout`).
const ENTROPY = 0.3;
/**
 * Held: 1 seed of 320 bars (40 sections, about five songs) a preset; walked the same. Songs since #655: a run of 96
 * bars was a song and a half, mostly the controller warming up to a song's start (the owner's ruling, 2026-11-22).
 */
const HELD = { seeds: 1, bars: 320 } as const;
/** Walked: 1 seed of 320 bars (40 sections) a preset. */
const WALKED = { seeds: 1, bars: 320 } as const;
/**
 * `E45_FULL=1` (with `E45_REPORT=1`) reports a larger set beside the tests' own, which it doesn't test: held at 0.1,
 * 0.3 and 0.6, 2 seeds of 128 bars, and walked at 0.3, 2 seeds of 256 bars, each open, leaned all the way up, and
 * closed (about 15 minutes).
 */
const FULL = {
  entropies: [0.1, 0.3, 0.6],
  held: { seeds: 2, bars: 128 },
  walked: { seeds: 2, bars: 256 },
} as const;

type Modes = 'open' | 'down' | 'up' | 'top' | 'closed' | 'fromDown' | 'page';
const held: Record<Modes, RegulatedRun[]> = {
  open: [],
  down: [],
  up: [],
  top: [],
  closed: [],
  fromDown: [],
  page: [],
};
const walked: Record<'open' | 'closed' | 'page', RegulatedRun[]> = {
  open: [],
  closed: [],
  page: [],
};

/**
 * One recogniser for every run, warmed once, as E44 keeps one: warming takes about 4.4 s and a run of 96 bars under 1 s
 * (2026-11-14), so a recogniser to a run was nine tenths of this file's time. What it keeps changes no answer (cells'
 * `createRecogniser`: a text forgotten is read again) and never passes its capacity, so the runs read the same numbers.
 */
let recogniser: Recogniser | undefined;
const shared = () => (recogniser ??= warmedRecogniser());

const runsOf = (
  entropy: number,
  { seeds, bars }: { readonly seeds: number; readonly bars: number },
  options: RunOptions,
) => regulatedRuns(entropy, seeds, bars, shared, options);

/**
 * A run's options by mode: open at no lean, open leaned all the way down, up to entropy 1, or to the top of the
 * lean's reach (entropy 1 and full restlessness, #536), closed, closed from all the way down,
 * and closed on the page's schedule (#495: read at a section's last bar, leaned from `LEAN_AHEAD` sections on).
 */
const modeOf = (mode: Modes, entropy: number, walking: boolean): RunOptions =>
  mode === 'open'
    ? { walking, controlled: false }
    : mode === 'down'
      ? { walking, controlled: false, lean: -entropy }
      : mode === 'up'
        ? { walking, controlled: false, lean: 1 - entropy }
        : mode === 'top'
          ? { walking, controlled: false, lean: 2 - entropy }
          : mode === 'closed'
            ? { walking, controlled: true }
            : mode === 'page'
              ? { walking, controlled: true, ahead: LEAN_AHEAD }
              : { walking, controlled: true, lean: -entropy };

const summary = (runs: RegulatedRun[]) => {
  const all = against(runs, 'all');
  return {
    mean: all.mean,
    spread: all.spread,
    inside: insideOf(runs),
    insideFromThird: insideOf(runs, 2),
    above: all.above,
    below: all.below,
    reversals: reversalsOf(runs),
    cameInside: cameInside(runs),
    leans: runs.map((r) => r.homeostat.lean),
    cost: costOf(runs),
  };
};

const rounded = (_: string, v: unknown) =>
  typeof v === 'number' ? Math.round(v * 1000) / 1000 : v;

beforeAll(() => {
  for (const mode of Object.keys(held) as Modes[])
    held[mode] = runsOf(ENTROPY, HELD, modeOf(mode, ENTROPY, false));
  walked.open = runsOf(ENTROPY, WALKED, modeOf('open', ENTROPY, true));
  walked.closed = runsOf(ENTROPY, WALKED, modeOf('closed', ENTROPY, true));
  walked.page = runsOf(ENTROPY, WALKED, modeOf('page', ENTROPY, true));
  if (!process.env.E45_REPORT) return;
  const report = (runs: Record<string, RegulatedRun[]>) =>
    Object.fromEntries(Object.entries(runs).map(([k, r]) => [k, summary(r)]));
  const modes = ['open', 'up', 'top', 'closed', 'page'] as const;
  const full = process.env.E45_FULL
    ? {
        held: Object.fromEntries(
          FULL.entropies.map((e) => [
            e,
            report(
              Object.fromEntries(modes.map((m) => [m, runsOf(e, FULL.held, modeOf(m, e, false))])),
            ),
          ]),
        ),
        walked: report(
          Object.fromEntries(
            modes.map((m) => [m, runsOf(ENTROPY, FULL.walked, modeOf(m, ENTROPY, true))]),
          ),
        ),
      }
    : {};
  console.log(JSON.stringify({ held: report(held), walked: report(walked), full }, rounded, 1));
});

const fixed = (x: number) => Number(x.toFixed(3));

describe('what the lean can reach: the band’s entropy from 0 to 1, and restlessness past it, open (E45, #237, #536)', () => {
  it('moves the share over all members down as the lean rises, in every preset, held at entropy 0.3', () => {
    expect(
      [held.down, held.open, held.up, held.top].map((r) => fixed(against(r, 'all').mean)),
      // (0.788, 0.743, 0.656 and 0.584 before cells v0.24.0; 0.808, 0.763, 0.668 and 0.596 before v0.25.0; 0.68 and
      // 0.607 at the top two before the walk rule retired on top of cells v0.25.1, #650; 0.685 and 0.613 before
      // the ostinato on top of cells v0.25.1, #651, which Funk turns to once tired; 0.814, 0.768, 0.684 and 0.612 over
      // 96 bars of the chain's sections before #655's song forms, which repeat more; 0.824, 0.777, 0.713 and 0.627 before
      // the station's rotation, #547 rung 5, whose songs keep their themes; 0.823, 0.776, 0.715 and 0.629 before cells
      // v0.29.0, whose breathing drums the drummer holds and whose three accented grooves it reads with their levels,
      // yggi/cells#799 and #890; 0.827, 0.78, 0.719 and 0.632 before cells v0.30.0, whose jazz song form plays its solos
      // hotter and without the pad and whose Ambient is straight; 0.778 at the second before cells v0.31.0, whose Pop's
      // parts and progressions a style leaned or mixed near its point finds, yggi/cells#947, #764; 0.826, 0.779, 0.718
      // and 0.63 before the found parts, #540, #643, #644, #646, where the rhythm, bass, lead and harmony draw among the fragments on offer, the
      // one playing held while it is on offer, and the lead's scale, the fills and the endings are the ones cells finds
      // at the style; 0.78, 0.717 and 0.622 at the last three before the harmony ladder varied a progression, #761; 0.828 at
      // the first before the tables' secondary dominant was a written stack, #761, which the sensor hears as a progression;
      // 0.827 and 0.718 at the first and third before a mode's vamps drawn in the order cells' ask gives them, #761;
      // 0.828, 0.719 and 0.623 at the first, third and last before cells v0.37.0, where a style's name carries its area,
      // cells decision 132; 0.717 at the third before cells v0.38.0, where a progression's cadence is read from its
      // chords, yggi/cells#948; 0.781, 0.718 and 0.622 at the last three before a ghost kept to the 8ths under swung
      // 8ths, #345; 0.829, 0.783, 0.72 and 0.628 before a contrast with only A's on offer played A's, the owner's ruling of 2026-12-20;
      // 0.722 and 0.63 at the last two before cells v0.41.0, where what a layer learns of an area keeps its reach, yggi/cells#1276)
      // (0.836, 0.788, 0.723 and 0.631 before a found drum bar and bass line played whole, #656, each bar of which the
      // sensor knows; the drums and the bass leave theirs for some sections where the lean is up, `ownParts`)
    ).toEqual([0.971, 0.952, 0.775, 0.631]);
    for (const preset of new Set(held.open.map((r) => r.preset))) {
      const of = (runs: RegulatedRun[]) =>
        against(
          runs.filter((r) => r.preset === preset),
          'all',
        ).mean;
      expect(of(held.up), preset).toBeLessThan(of(held.down));
      expect(of(held.top), preset).toBeLessThan(of(held.up));
    }
  });

  it('sits above the band (bored) more than under it (confused) wherever it is leaned', () => {
    for (const runs of [held.down, held.open, held.up]) {
      const all = against(runs, 'all');
      expect(all.above).toBeGreaterThan(all.below);
    }
  });
});

describe('the controller closed (E45, #237)', () => {
  it('brings more sections inside the band than left alone, held and walked, and no more than the lean at its top', () => {
    // (0.833 at the top before cells v0.24.0; 0.229, 0.698 and 0.802 held, 0.219 and 0.711 walked, before v0.25.0;
    // 0.646 and 0.792 held, and 0.664 walked, before the walk rule retired on top of cells v0.25.1, #650; 0.781 held,
    // and 0.68 walked, before the ostinato on top of cells v0.25.1, #651; 0.198, 0.635 and 0.792 held over 96 bars of
    // the chain's sections before #655's song forms, which the controller holds inside at a patience of 2, its ruling;
    // 0.181, 0.634 and 0.725 before the station's rotation, #547 rung 5, within the ±0.03 #547 rung 5 bounds it by;
    // 0.188, 0.625 and 0.706 before cells v0.29.0, within it too; 0.616 closed before the station's mixes, #547 step 2,
    // within it too; 0.166, 0.634 and 0.703 before cells v0.30.0's hotter jazz solos without the pad, within it too;
    // 0.184, 0.631 and 0.709 before the found parts, #540, #643, #644, #646, the top 0.035 further, past the ±0.03 the way the bound
    // asks; 0.172 and 0.625 before the harmony ladder varied a progression, #761, within the ±0.03; 0.169 and 0.744 before
    // a mode's vamps drawn in the order cells' ask gives them, #761, within it too; 0.172, 0.622 and 0.756 before cells
    // v0.37.0, where a style's name carries its area, cells decision 132, within it too; 0.628 and 0.753 before cells
    // v0.38.0, where a progression's cadence is read from its chords, yggi/cells#948, within it too; 0.631 and 0.75
    // before a ghost kept to the 8ths under swung 8ths, #345, within it too)
    // ([ 0.169, 0.609, 0.725, ] before a contrast with only A's on offer played A's, the owner's ruling of 2026-12-20)
    // (0.156 open before cells v0.40.0, where an area's edge is blended over a reach, yggi/cells decision 145, within the ±0.03)
    // (0.597 closed before cells v0.41.0, where what a layer learns of an area keeps its reach, yggi/cells#1276)
    // (0.153, 0.6 and 0.716 before a found drum bar and bass line played whole, #656: none inside left alone, closed within
    // the ±0.03, the top 0.063 down, past it)
    expect([held.open, held.closed, held.top].map((r) => fixed(insideOf(r)))).toEqual([
      0, 0.578, 0.653,
    ]);
    // (0.211 and 0.688 walked over 128 bars before #655; 0.212 and 0.688 before the station's rotation, #547 rung 5;
    // 0.216 and 0.672 before cells v0.29.0; 0.2 and 0.669 before cells v0.30.0; 0.2 and 0.678 before cells v0.31.0,
    // whose Pop's parts and progressions the walk finds, within the ±0.03 too; 0.209 and 0.675 before the found parts, #540, #643, #644, #646;
    // 0.188 and 0.691 before the harmony ladder varied a progression, #761, within the ±0.03; 0.181 and 0.7 before
    // a mode's vamps drawn in the order cells' ask gives them, #761, within it too; 0.194 open before cells v0.37.0,
    // where a style's name carries its area, cells decision 132, so the walk finds a part at 0 across a wider span;
    // 0.681 before a ghost kept to the 8ths under swung 8ths, #345, within the ±0.03)
    // ([0.212, 0.672] before a contrast with only A's on offer played A's, the owner's ruling of 2026-12-20)
    // ([0.206, 0.653] before the radio walked its station's cells text, #832, which keeps fewer sections inside: 0.04 and 0.062 down, past the ±0.03)
    // (0.613 closed before cells v0.40.0, where an area's edge is blended over a reach, yggi/cells decision 145, within the ±0.03)
    // ([0.188, 0.603] before a found drum bar and bass line played whole, #656)
    expect([walked.open, walked.closed].map((r) => fixed(insideOf(r)))).toEqual([0, 0.613]);
  });

  // (80 % ruled on #536; loosened to 79 % at cells v0.25.0, the owner on #660, 2026-11-12: six of the eight presets play
  // a harmony of cells' since, which the sensor knows, and the lean's top brings 79.2 % inside, 80.2 % before.
  // Restated in sections by the owner, 2026-11-13: one section is the measure's step, 1.04 points at 96 sections; `main`
  // passed 79 % with one section to spare, 76 of 96, and retiring the walk rule (#650) costs one section, at one seed per
  // preset, so 75 of 96. A bound that carries the measure's error, measured over more seeds, is the follow-up, once #666
  // makes the run cheaper. Song forms since #655 repeat more, a chorus returning within its song: at the lean's top 232
  // of 320 sections are inside, 72.5 %, held over five songs; the bound restated so, for the owner's ruling. The station's
  // songs keep their themes (#547 rung 5): 226 of 320, 70.6 %, within the ±0.03 of E45's numbers its bounds allow.
  // Cells v0.29.0, the owner's choice of its accented grooves with Jambot's change accepted (yggi/cells#890): 225 of
  // 320, 70.3 %, within that ±0.03 too. The found parts, #540, #643, #644, #646: 238 of 320, 74.4 %.
  // A found drum bar and bass line play whole since #656: 209 of 320, 65.3 %, the bound restated so, for the owner's
  // ruling; 229 of 320 on `main` before it)
  it('reaches 209 of 320 sections inside at the lean’s top, open, further than at entropy 1 alone (#536, #660, #650, #655, #547, #656, yggi/cells#890)', () => {
    expect(insideOf(held.top)).toBeGreaterThanOrEqual(209 / 320);
    expect(insideOf(held.top)).toBeGreaterThan(insideOf(held.up));
  });

  // (one per four sections ruled; loosened to one per two walked at cells v0.25.0, the owner on #660, 2026-11-12: its
  // harmonies of four bars read twice move the walk's share more, 0.25 before)
  it('reverses within one per four sections held, and one per two walked (#660)', () => {
    const most = [held.closed, held.fromDown, walked.closed].map((r) => fixed(reversalsOf(r).most));
    // (0.5 walked before the walk rule retired on top of cells v0.25.1, #650; 0 held before #655's song forms, whose
    // sections swing about the band's edge, at a patience of 1)
    // (and 0.2 held from the bottom, one reversal in five sections, as it comes inside; 0.1 held closed before the found parts, #540, #643, #644, #646)
    // (none walked before a found drum bar and bass line played whole, #656)
    expect(most).toEqual([0.2, 0.2, 0.2]);
    expect(Math.max(most[0]!, most[1]!)).toBeLessThanOrEqual(0.25);
    expect(most[2]).toBeLessThanOrEqual(0.5);
  });

  it('climbs where bored: every preset held ends leaned up, none down', () => {
    const leans = held.closed.map((r) => r.homeostat.lean);
    expect(leans.filter((l) => l > 0)).toHaveLength(8);
    expect(leans.filter((l) => l < 0)).toHaveLength(0);
  });

  it('measures how many sections a run leaned all the way down takes to come inside, and what a bar costs', () => {
    // ([3, 1, 2, 3, 1, 4, 4, 6] before cells v0.25.0; [3, 1, 3, 3, 5, 4, 4, 6] before #655, at a patience of 1;
    // Ambient 7 before cells v0.29.0; Synth-pop 4 and Ambient 11 before the found parts, #540, #643, #644, #646; the
    // last 6 before a ghost kept to the 8ths under swung 8ths, #345)
    // ([5, 1, 5, 17, 6, 5, 6, 7] before a found drum bar and bass line played whole, #656)
    expect(cameInside(held.fromDown)).toEqual([6, 6, 7, 9, 7, 6, 5, 9]);
    for (const runs of [held.closed, walked.closed])
      expect(Number.isFinite(costOf(runs).p95)).toBe(true);
  });
});

describe('the controller on the page’s schedule (#495: read at a section’s last bar, leaned two sections on)', () => {
  it('brings sections inside the band, held and walked, behind the schedule read a bar before the section it leans', () => {
    // (0.229, 0.635 and 0.698 held, 0.219, 0.641 and 0.711 walked, before cells v0.25.0; 0.604 and 0.646 held, and
    // 0.602 and 0.664 walked, before the walk rule retired on top of cells v0.25.1, #650; 0.594 held, and 0.609 and
    // 0.68 walked, before the ostinato on top of cells v0.25.1, #651)
    // (0.198, 0.604 and 0.635 over 96 bars of the chain's sections before #655; 0.181, 0.628 and 0.634 before the station's rotation, #547 rung 5; 0.188, 0.628 and 0.625 before cells v0.29.0; 0.616 closed before the station's mixes, #547 step 2; 0.166, 0.625 and 0.634 before cells v0.30.0; 0.616 on the page before cells v0.31.0; 0.184, 0.619 and 0.631 before the found parts, #540, #643, #644, #646; 0.172, 0.603 and 0.625 before the harmony ladder varied a progression, #761; 0.169 open before a mode's vamps drawn in the order cells' ask gives them, #761; 0.172, 0.606 and 0.622 before cells v0.37.0, where a style's name carries its area, cells decision 132; 0.628 closed before cells v0.38.0, where a progression's cadence is read from its chords, yggi/cells#948; 0.613 and 0.631 before a ghost kept to the 8ths under swung 8ths, #345)
    // ([ 0.169, 0.6, 0.609, ] before a contrast with only A's on offer played A's, the owner's ruling of 2026-12-20)
    // (0.156 open before cells v0.40.0, where an area's edge is blended over a reach, yggi/cells decision 145)
    // (0.597 closed before cells v0.41.0, where what a layer learns of an area keeps its reach, yggi/cells#1276)
    // (0.153, 0.575 and 0.6 before a found drum bar and bass line played whole, #656)
    expect([held.open, held.page, held.closed].map((r) => fixed(insideOf(r)))).toEqual([
      0, 0.563, 0.578,
    ]);
    // (0.211, 0.617 and 0.688 walked over 128 bars before #655; 0.212, 0.669 and 0.688 before the station's rotation, #547 rung 5; 0.216, 0.672 and 0.672 before cells v0.29.0; 0.2, 0.672 and 0.669 before cells v0.30.0; 0.2, 0.669 and 0.678 before cells v0.31.0; 0.209, 0.672 and 0.675 before the found parts, #540, #643, #644, #646; 0.188, 0.666 and 0.691 before the harmony ladder varied a progression, #761; 0.659 at the page before the tables' secondary dominant was a written stack, #761; 0.181 and 0.7 open and closed before a mode's vamps drawn in the order cells' ask gives them, #761; 0.194 and 0.662 open and at the page before cells v0.37.0, where a style's name carries its area, cells decision 132)
    // (0.678 and 0.681 at the page and closed before a ghost kept to the 8ths under swung 8ths, #345)
    // ([ 0.212, 0.653, 0.672, ] before a contrast with only A's on offer played A's, the owner's ruling of 2026-12-20)
    // ([0.206, 0.653, 0.653] before the radio walked its station's cells text, #832, which keeps fewer sections inside: 0.04 and 0.062 down, past the ±0.03)
    // (0.613 closed before cells v0.40.0, where an area's edge is blended over a reach, yggi/cells decision 145)
    expect([walked.open, walked.page, walked.closed].map((r) => fixed(insideOf(r)))).toEqual([
      0, 0.591, 0.613,
    ]);
  });

  it('reverses within the ruled one per four sections, held and walked', () => {
    // ([0, 0.25] before #655's song forms, at a patience of 1; 0 walked before the found parts, #540, #643, #644, #646)
    const most = [held.page, walked.page].map((r) => fixed(reversalsOf(r).most));
    expect(most).toEqual([0.2, 0.2]);
    expect(Math.max(...most)).toBeLessThanOrEqual(0.25);
  });
});
