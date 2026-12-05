import { describe, expect, it } from 'vitest';
import { METERS } from '@jambot/theory';
import { BAR_STEPS, SONG_CLOCK, clockOf } from './events.ts';
import { SECTION_TYPES } from './form.ts';
import { type GuideScore, type GuideStep, guideSourcesOf } from './guide-sources.ts';
import { PHRASE_BARS } from './muse-lead.ts';

/** Every step of bars `from` … `to` - 1 on a clock, a step every 0.1 s. */
function laid(from: number, to: number, clock = SONG_CLOCK): GuideStep[] {
  const steps: GuideStep[] = [];
  for (let step = clock.barStart(from); step < clock.barStart(to); step++)
    steps.push({ step, seconds: step / 10 });
  return steps;
}

/** A score stating `energy.length` bars of one kind from `bar`. */
const score = (bar: number, section: GuideScore['section'], energy: number[]): GuideScore => ({
  bar,
  section,
  energy,
});

describe('guideSourcesOf: the values a guide panel is driven by, read off the laid steps', () => {
  it('reads nothing from no steps', () => {
    expect(guideSourcesOf([], SONG_CLOCK, [score(0, 'intro', [0.5])])).toEqual([]);
  });

  it('gives each step its time, and its bar and phrase on the song clock', () => {
    const sources = guideSourcesOf(laid(0, 9), SONG_CLOCK, []);
    expect(sources).toHaveLength(9 * BAR_STEPS);
    for (const s of sources) {
      expect(s.seconds).toBe(s.step / 10);
      expect(s.bar).toBe(Math.floor(s.step / BAR_STEPS));
      expect(s.phrase).toBe(Math.floor(s.bar / PHRASE_BARS));
    }
  });

  it("glides a bar's energy linearly across it from the bar before's, so it reaches it as the bar ends", () => {
    const energy = [0.2, 0.8, 0.8, 0.1];
    const sources = guideSourcesOf(laid(1, 4), SONG_CLOCK, [score(0, 'groove', energy)]);
    for (const s of sources) {
      const at = (s.step % BAR_STEPS) / BAR_STEPS;
      expect(s.energy).toBeCloseTo(
        energy[s.bar - 1]! + (energy[s.bar]! - energy[s.bar - 1]!) * at,
        12,
      );
    }
    expect(sources[0]!.energy).toBe(0.2);
    expect(sources[2 * BAR_STEPS]!.energy).toBe(0.8);
  });

  it('holds a bar’s energy across it where no score states the bar before, and gives none where none states the bar', () => {
    const sources = guideSourcesOf(laid(0, 3), SONG_CLOCK, [score(1, 'groove', [0.6])]);
    expect(sources.filter((s) => s.bar === 0).every((s) => s.energy === null)).toBe(true);
    expect(sources.filter((s) => s.bar === 1).every((s) => s.energy === 0.6)).toBe(true);
    expect(sources.filter((s) => s.bar === 2).every((s) => s.energy === null)).toBe(true);
  });

  it('a score stating the next bar, arriving mid-bar, moves nothing in the bar playing (nothing jumps)', () => {
    const first = [score(0, 'intro', [0.25, 0.25])];
    const resent = [...first, score(2, 'drop', [1, 1])];
    const restated = [...first, score(1, 'intro', [0.25, 0]), score(2, 'drop', [1])];
    const bar1 = laid(1, 2);
    const energies = (scores: GuideScore[]) =>
      guideSourcesOf(bar1, SONG_CLOCK, scores).map((s) => s.energy);
    expect(energies(resent)).toEqual(energies(first));
    expect(energies(restated).slice(0, 1)).toEqual(energies(first).slice(0, 1));
  });

  it('nothing jumps: from step to step the energy moves at most a step’s share of a bar’s change, over a meter change too', () => {
    const clock = clockOf([
      { bar: 0, meter: METERS['4/4'] },
      { bar: 2, meter: METERS['7/8'] },
    ]);
    const energy = [0, 1, 0.3, 0.9, 0.4];
    const sources = guideSourcesOf(laid(0, 4, clock), clock, [score(0, 'build', energy)]);
    for (let i = 1; i < sources.length; i++) {
      const bar = sources[i - 1]!.bar;
      const most = bar === 0 ? 0 : Math.abs(energy[bar]! - energy[bar - 1]!) / clock.barSteps(bar);
      expect(Math.abs(sources[i]!.energy! - sources[i - 1]!.energy!)).toBeLessThanOrEqual(
        most + 1e-12,
      );
    }
  });

  it("gives the next bar's kind, so a new section is driven from the start of the bar before it", () => {
    const scores = [score(0, 'intro', [0.3, 0.3, 0.3, 0.3]), score(4, 'drop', [1, 1, 1, 1])];
    const sources = guideSourcesOf(laid(0, 8), SONG_CLOCK, scores);
    const intro = SECTION_TYPES.indexOf('intro');
    const drop = SECTION_TYPES.indexOf('drop');
    for (const s of sources) expect(s.section).toBe(s.bar < 3 ? intro : s.bar < 7 ? drop : null);
    expect(sources.findIndex((s) => s.section === drop)).toBe(3 * BAR_STEPS);
  });

  it('gives every kind its index among the section types, 0 to 11', () => {
    expect(SECTION_TYPES).toHaveLength(12);
    SECTION_TYPES.forEach((kind, index) => {
      const [first] = guideSourcesOf(laid(0, 1), SONG_CLOCK, [score(0, kind, [0.5, 0.5])]);
      expect(first!.section).toBe(index);
    });
  });

  it('takes a bar from the score sent last where two state it (a score sent again)', () => {
    const scores = [score(0, 'groove', [0.2, 0.2, 0.2]), score(1, 'breakdown', [0.9, 0.9])];
    const sources = guideSourcesOf(laid(0, 2), SONG_CLOCK, scores);
    expect(sources[0]!.energy).toBe(0.2);
    expect(sources[0]!.section).toBe(SECTION_TYPES.indexOf('breakdown'));
    expect(sources[BAR_STEPS + BAR_STEPS / 2]!.energy).toBeCloseTo(0.2 + (0.9 - 0.2) / 2, 12);
    const resent = [score(1, 'breakdown', [0.9, 0.9]), score(0, 'groove', [0.2, 0.2, 0.2])];
    expect(guideSourcesOf(laid(1, 2), SONG_CLOCK, resent)[0]!.energy).toBe(0.2);
  });
});
