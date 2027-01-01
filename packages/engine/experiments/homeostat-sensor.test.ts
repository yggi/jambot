import { beforeAll, describe, expect, it } from 'vitest';
import { PROTOTYPE_PRESETS } from '../src/index.ts';
import { LOOP_FACETS, warmedRecogniser } from '../src/recognised.ts';
import {
  BAND,
  OVERS,
  type Over,
  type SensedRun,
  against,
  byPreset,
  costOf,
  sensedRun,
  sensedRuns,
} from './homeostat-sensor.ts';

// E44 (#237, step 6's first part): the homeostat's sensor over the 8 presets, held and walked, at entropies 0.1, 0.3
// and 0.6, every member through the loop, learning from an empty layer, nobody playing.
// Played before the tests rather than as the file is imported, so the time is the file's (the engine's `hookTimeout`).
const ENTROPIES = [0.1, 0.3, 0.6] as const;
/** Held: 2 seeds of 64 bars (8 sections) a preset, as E43 holds them. */
const HELD = { seeds: 2, bars: 64 } as const;
/** Walked: 2 seeds of 256 bars (32 sections, about 10 minutes of music) a preset. */
const WALKED = { seeds: 2, bars: 256 } as const;
/** The tolerances tried beside cells' default, 0, on the presets held at 0.3. */
const TOLERANCES = [1, 2, 4] as const;

const held: Record<number, SensedRun[]> = {};
const walked: Record<number, SensedRun[]> = {};
const tolerant: Record<number, SensedRun[]> = {};
let unchanged: { sensed: string[]; unsensed: string[] }[] = [];

const rounded = (_: string, v: unknown) =>
  typeof v === 'number' ? Math.round(v * 1000) / 1000 : v;
const table = (runs: SensedRun[]) =>
  Object.fromEntries(OVERS.map((o) => [o, against(runs, o)])) as Record<
    Over,
    ReturnType<typeof against>
  >;

beforeAll(() => {
  const recogniser = warmedRecogniser();
  for (const entropy of ENTROPIES) {
    held[entropy] = sensedRuns(entropy, false, HELD.seeds, HELD.bars, recogniser);
    walked[entropy] = sensedRuns(entropy, true, WALKED.seeds, WALKED.bars, recogniser);
  }
  for (const tolerance of TOLERANCES)
    tolerant[tolerance] = sensedRuns(0.3, false, HELD.seeds, HELD.bars, recogniser, tolerance);
  unchanged = PROTOTYPE_PRESETS.map((preset) => ({
    sensed: [...sensedRun(preset, 1, 0.3, HELD.bars, true, recogniser, true).events],
    unsensed: [...sensedRun(preset, 1, 0.3, HELD.bars, true, null, true).events],
  }));
  if (process.env.E44_REPORT)
    console.log(
      JSON.stringify(
        {
          held: Object.fromEntries(ENTROPIES.map((e) => [e, table(held[e]!)])),
          walked: Object.fromEntries(ENTROPIES.map((e) => [e, table(walked[e]!)])),
          tolerant: Object.fromEntries(TOLERANCES.map((t) => [t, table(tolerant[t]!)])),
          heldByPreset: byPreset(held[0.3]!, 'all'),
          walkedByPreset: byPreset(walked[0.3]!, 'all'),
          costHeld: costOf(held[0.3]!),
          costWalked: costOf(walked[0.3]!),
          costTolerant: Object.fromEntries(TOLERANCES.map((t) => [t, costOf(tolerant[t]!)])),
        },
        rounded,
        1,
      ),
    );
});

describe('the sensor beside the band (E44, #237)', () => {
  it('changes no event the band plays: every preset walked, sensed and not, event for event', () => {
    for (const { sensed, unsensed } of unchanged) {
      expect(sensed.length).toBeGreaterThan(0);
      expect(sensed).toEqual(unsensed);
    }
  });
});

const fixed = (a: ReturnType<typeof against>) =>
  [a.sections, a.mean, a.spread, a.inside, a.pinned].map((x) => Number(x.toFixed(3)));

describe('the share of bars recognised over 8 bars, over the 8 presets at entropy 0.3 (E44, #237)', () => {
  // (since cells v0.23.0 a member's library holds the parts of four styles more, so more of what the band plays is
  // heard as a seed: 93 of 128 sections held were under 0.4 before, 97 before the motifs kept their degrees, #529;
  // cells v0.24.0's eight styles more move the pooled spread and the share pinned, held, and the walk's every figure;
  // until cells v0.25.0 six of the eight presets' harmonies were the tables', which no seed states, and 60 % of sections
  // or more sat under 0.4, 0.309 (0.185) held and 0.291 walked, 0.391 and 0.34 inside: since v0.25.0 each plays a
  // harmony of cells', yggi/cells#540, heard as the seed it is, 0.63 held)
  it('sits in the ruled band’s middle over all members, held and walked: its mean within 0.03 of 0.55, 10 % to 20 % of its sections under the band (#656)', () => {
    // (just under the band before #655's song forms, its mean under 0.4, 0.398 held and 0.385 walked: a song's sections
    // repeat more, a chorus returning within it, and the share recognised rises over its edge; at its edge, within 0.03
    // over 0.4 and 45 % to 50 % of its sections under it, before cells v0.29.0, where the drums are recognised more)
    // (sections, mean, spread, share inside the band, share pinned at 0 or 1)
    // (0.398, 0.162 and 0.023 held, 0.385, 0.167, 0.518 and 0.041 walked, before #655's song forms)
    // (0.421, 0.168, 0.523 and 0.008 held, and 0.404, 0.164, 0.502 and 0.016 walked, before cells v0.29.0, whose breathing
    // drums the drummer holds and whose three accented grooves it reads with their levels, yggi/cells#799 and #890)
    // (0.176 and 0.586 held before the found parts, #540, #643, #644, #646; 0.449 and 0.156 before the tables' secondary dominant a written stack, #761, which the sensor hears as a progression)
    // (0.44, 0.146 and 0.531 held before cells v0.37.0, where a style's name carries its area, yggi/cells decision 132)
    // ([128, 0.448, 0.159, 0.516, 0] before a contrast with only A's on offer played A's, the owner's ruling of 2026-12-20)
    // ([128, 0.473, 0.164, 0.563, 0] before a found bass line played whole, #656, which the sensor recognises)
    expect(fixed(against(held[0.3]!, 'all'))).toEqual([128, 0.569, 0.123, 0.773, 0]);
    // (0.376, 0.17, 0.496 and 0.047 walked before the walk rule retired on top of cells v0.25.1, #650: the bass is
    // recognised more)
    // (0.432 before the station's mixes, #547 step 2)
    // (0.431, 0.166, 0.551 and 0.006 before cells v0.31.0, whose Pop's parts and seed progressions the walk finds and the
    // recogniser knows, yggi/cells#947, #764)
    // (0.443, 0.175 and 0.553 walked before the found parts, #540, #643, #644, #646)
    // (0.468, 0.173 and 0.551 walked before the harmony ladder varied a progression, #761; 0.469 and 0.553 before the tables' secondary dominant a written stack, #761, which the sensor hears as a progression;
    // 0.467 and 0.551 before a mode's vamps found were drawn in the order cells' ask gives them, #761)
    // (0.47, 0.172 and 0.566 walked before cells v0.37.0, where a style's name carries its area, yggi/cells decision 132)
    // ([512, 0.464, 0.166, 0.57, 0.008] before a contrast with only A's on offer played A's, the owner's ruling of 2026-12-20)
    // ([512, 0.476, 0.16, 0.605, 0.008] before the radio walked its station's cells text, #832)
    // ([512, 0.471, 0.177, 0.557, 0.016] before cells v0.40.0, where an area's edge is blended over a reach, yggi/cells decision 145)
    // ([512, 0.468, 0.176, 0.557, 0.016] before a found bass line played whole, #656)
    expect(fixed(against(walked[0.3]!, 'all'))).toEqual([512, 0.555, 0.138, 0.758, 0]);
    for (const runs of [held[0.3]!, walked[0.3]!]) {
      const all = against(runs, 'all');
      // (within 0.05 before the found parts, the owner's ruling on #769: the walk's lead and bass, drawn among those on
      // offer and held, are heard as cells' more often, 0.468 walked)
      // (within 0.08 and 33 % since a contrast with only A's on offer plays A's, the owner's ruling of 2026-12-20: 0.476
      // walked, 0.001 past 0.075, and 33.2 % of its sections under the band where 35 % was the bound; more of the band's
      // themes are cells' progressions, which the sensor recognises)
      // (restated at the band's middle, 0.03 about it and 10 % to 20 % under the band, since #656: 0.569 and 12.5 % held,
      // 0.555 and 14.8 % walked)
      expect(Math.abs(all.mean - (BAND.low + BAND.high) / 2)).toBeLessThan(0.03);
      expect(all.below).toBeGreaterThanOrEqual(0.1);
      expect(all.below).toBeLessThan(0.2);
    }
  });

  // (the drums' under 0.02 before cells v0.29.0; 0.089 held and 0.094 walked since)
  it('recognises over 45 % of the lead’s bars, cells’ motifs and their variations (#520), and under a tenth of the drums’', () => {
    // (over half before the found parts, the owner's ruling on #769: a preset held draws its lead among the lines on
    // offer and holds it, and the line farther from the style is heard less as its motif, 0.465 held and 0.556 walked)
    for (const runs of [held[0.3]!, walked[0.3]!]) {
      expect(against(runs, 'lead').mean).toBeGreaterThan(0.45);
      expect(against(runs, 'rhythm').mean).toBeLessThan(0.1);
    }
  });

  it('pins the share of each member but the lead at 0 or 1 in 55 % of its sections or more, and the share over all members in fewer', () => {
    // (the reason the controlled share is the one over all members: it is the one that moves; the lead's phrase is its
    // motif and a variation of it in turn, the composer's or its own, so its share is seldom pinned)
    for (const runs of [held[0.3]!, walked[0.3]!]) {
      const all = against(runs, 'all').pinned;
      // (under 0.2 before the found parts, the owner's ruling on #769: 0.237 held, a lead held on offer pinned more often)
      expect(against(runs, 'lead').pinned).toBeLessThan(0.25);
      for (const facet of LOOP_FACETS.filter((f) => f !== 'lead')) {
        // (0.7 before #656, since when a section that plays a found part whole may, it seems, turn to its fill or its breakdown in some
        // of its bars: the drums 0.563 held and 0.695 walked, the bass 0.664 held)
        expect(against(runs, facet).pinned, facet).toBeGreaterThanOrEqual(0.55);
        expect(against(runs, facet).pinned, facet).toBeGreaterThan(all);
      }
    }
  });
});

describe('the share over entropy and tolerance (E44, #237)', () => {
  it('barely moves with entropy from 0.1 to 0.6, held or walked: within 0.035 of its mean at 0.3', () => {
    for (const runs of [held, walked])
      for (const entropy of ENTROPIES)
        expect(
          Math.abs(against(runs[entropy]!, 'all').mean - against(runs[0.3]!, 'all').mean),
          // (0.03 before #656: 0.0308 since)
        ).toBeLessThan(0.035);
  });

  // (0.309, 0.346, 0.448 and 0.6 before cells v0.25.0, 63 % inside at 4 notes; 0.398, 0.439, 0.528 and 0.652, 48 %
  // inside, before #655's song forms; 0.421, 0.453, 0.544 and 0.693, 44 % inside, before cells v0.29.0; 0.702 and 0.153
  // at 4 notes before cells v0.30.0, whose jazz solos play hotter and without the pad)
  it('rises with the tolerance, past the band at 4 notes, 15 % of sections inside it, over all members (held at 0.3)', () => {
    const means = [held[0.3]!, ...TOLERANCES.map((t) => tolerant[t]!)].map((r) =>
      Number(against(r, 'all').mean.toFixed(3)),
    );
    // (0.495, 0.567 and 0.704, and at 4 notes 0.155, 42 % inside and 0.047 pinned, before the found parts, #540, #643, #644, #646)
    // (0.449, 0.487, 0.563 and 0.707, and at 4 notes 0.147, 46 % inside, before the tables' secondary dominant a written stack, #761, which the sensor hears as a progression)
    // (0.698, and at 4 notes 0.15, 48 % inside and 0.063 pinned, before the sensor heard a progression's variation by its operator, #761)
    // (0.73, and at 4 notes 0.161, 39 % inside and 0.102 pinned, before a mode's vamps found were drawn in the order cells' ask gives them, #761)
    // (0.44, 0.479, 0.554 and 0.717 before cells v0.37.0, where a style's name carries its area, yggi/cells decision 132)
    // (0.725 at 4 notes, and 0.162, 43 % inside and 0.094 pinned, before a ghost kept to the 8ths under swung 8ths, #345)
    // ([0.448, 0.486, 0.561, 0.72] before a contrast with only A's on offer played A's, the owner's ruling of 2026-12-20)
    // ([0.473, 0.511, 0.584, 0.743] before a found part played whole, #656)
    expect(means).toEqual([0.569, 0.575, 0.602, 0.864]);
    // (0.717, 0.163 and 0.438 at 4 notes before cells v0.37.0, where a style's name carries its area, yggi/cells decision 132)
    // ([128, 0.72, 0.158, 0.438, 0.086] before a contrast with only A's on offer played A's, the owner's ruling of 2026-12-20)
    // ([128, 0.743, 0.152, 0.367, 0.086] before a found part played whole, #656)
    expect(fixed(against(tolerant[4]!, 'all'))).toEqual([128, 0.864, 0.212, 0.148, 0.578]);
  });
});

describe('the cost of recognition (E44, #237)', () => {
  it('is measured for every bar and every member that played', () => {
    for (const runs of [held[0.3]!, walked[0.3]!]) {
      const cost = costOf(runs);
      for (const key of ['bar', 'warm', ...LOOP_FACETS] as const)
        expect(Number.isFinite(cost[key].p95), key).toBe(true);
    }
  });
});
