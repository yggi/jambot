/**
 * The seam between the band and the score (#63, #554): what the band writes,
 * stated as cells text a section at a time (`section-text.ts`) and read back
 * through cells (`section-play.ts`), over every named meter; and what the text
 * has to hold for that, the chords as numerals and every note's register.
 * `section.test.ts` holds the same round trip over every preset's 32 bars.
 */

import {
  type BandBar,
  type BandCarried,
  type BandEnv,
  COMPOSER_MODES,
  INITIAL_STYLE,
  type Key,
  PRESET_GLIDE,
  PROTOTYPE_PRESETS,
  SECTION_BARS,
  type Style,
  band,
  bass,
  chordNumeral,
  glideTo,
  holding,
  presetMode,
  presetSwing,
  styleAt,
} from '@jambot/engine';
import { METERS, type Meter, type MeterName, parseNumeral, wrap } from '@jambot/theory';
import { describe, expect, it } from 'vitest';
import { bandChords, mismatches, playSection } from './section-play.ts';
import { lowerNumeral, sectionAsCells, sectionTextOf, writtenNotes } from './section-text.ts';

const range = (n: number) => [...Array(n).keys()];

/** A bar the band played: what it was played in, and the state before it. */
interface Played {
  readonly env: BandEnv;
  readonly before: BandCarried;
  readonly bar: BandBar;
}

/** The band's first `count` bars, each composed in the environment `envAt` gives it. */
function run(count: number, envAt: (bar: number) => Omit<BandEnv, 'bar' | 'offer'>): Played[] {
  let carried: BandCarried = band.initial;
  return range(count).map((at) => {
    const env: BandEnv = { ...envAt(at), bar: at, offer: null };
    const before = carried;
    const made = band.advance(env, before, null);
    carried = made.carried;
    return { env, before, bar: made.output };
  });
}

/** A prototype preset held, in its own swing, at entropy 0.3, in 4/4 or the meter asked for. */
const held = (preset: (typeof PROTOTYPE_PRESETS)[number], seed: number, meter?: Meter) => () => ({
  seed,
  style: { ...preset.style, entropy: 0.3 },
  swing: presetSwing(preset)!,
  wish: { tonic: null, mode: presetMode(preset)!, melodic: null },
  ...(meter && { meter }),
});

describe('the seam, over the bars the band writes', () => {
  it('reads back every note and chord of a section as the band wrote them, from its cells text: every named meter, every prototype preset (Q1a, T5)', () => {
    let notes = 0;
    for (const name of Object.keys(METERS) as MeterName[])
      for (const preset of PROTOTYPE_PRESETS) {
        const bars = run(SECTION_BARS, held(preset, 1, METERS[name])).map((p) => p.bar);
        const played = playSection(sectionTextOf(sectionAsCells(bars)), bars);
        expect(played.diagnostics, `${preset.name} ${name}`).toEqual([]);
        for (const [i, bar] of bars.entries()) {
          const at = `${preset.name} ${name} ${i}`;
          expect(mismatches(writtenNotes(bar), played.bars[i]!.notes, true), at).toEqual([]);
          // (by their steps and pitch classes: V9/V's stack reads back as II9, E32's gap 1)
          const heard = (chords: ReturnType<typeof bandChords>) =>
            chords.map(({ step, pitchClasses }) => ({ step, pitchClasses }));
          expect(heard(played.chords[i]!), at).toEqual(heard(bandChords(bar)));
          notes += bar.written.length;
        }
      }
    expect(notes).toBeGreaterThan(9000);
  }, 90_000);

  it('is shown firing: a note of the text moved a step up its chord reads back as another bar', () => {
    const bars = run(SECTION_BARS, held(PROTOTYPE_PRESETS[0]!, 1)).map((p) => p.bar);
    const text = sectionTextOf(sectionAsCells(bars));
    const moved = text.replace(/^(&bassline\S* .*?) (-?\d+)(?=[ @])/m, (_, head, n) =>
      [head, Number(n) + 1].join(' '),
    );
    expect(moved).not.toBe(text);
    const played = playSection(moved, bars);
    expect(
      bars.flatMap((bar, i) => mismatches(writtenNotes(bar), played.bars[i]!.notes)).length,
    ).toBeGreaterThan(0);
  });

  it("writes every chord the band plays as a numeral that means it, in the key's register: every preset held, the tour and the app's glides, five seeds (U1)", () => {
    const BARS = 64;
    const touring = (bar: number) =>
      PROTOTYPE_PRESETS[Math.floor(bar / 8) % PROTOTYPE_PRESETS.length]!;
    let track = holding(INITIAL_STYLE);
    const glided: Style[] = range(BARS).map((bar) => {
      if (bar % 8 === 0 && bar > 0)
        track = glideTo(track, { ...touring(bar).style }, bar * 16, PRESET_GLIDE);
      return styleAt(track, bar * 16);
    });
    const runs: ((bar: number) => { style: Omit<Style, 'entropy'>; mode: Key['mode'] })[] = [
      ...PROTOTYPE_PRESETS.map((p) => () => ({ style: p.style, mode: presetMode(p)! })),
      (bar) => ({ style: touring(bar).style, mode: presetMode(touring(bar))! }),
      (bar) => ({ style: glided[bar]!, mode: COMPOSER_MODES[Math.floor(bar / 8) % 4]! }),
    ];
    const bars = range(5).flatMap((seed) =>
      runs.flatMap((at) =>
        run(BARS, (bar) => {
          const { style, mode } = at(bar);
          return {
            seed,
            style: { ...style, entropy: (bar % 32) / 32 },
            wish: { tonic: null, mode, melodic: null },
          };
        }).map((p) => p.bar),
      ),
    );
    expect(bars).toHaveLength(5 * (PROTOTYPE_PRESETS.length + 2) * BARS);
    // (a secondary dominant, a stack the tables write, #761; a raised dominant; a ninth)
    const chords = bars.flatMap((b) => b.chords);
    expect(chords.some((c) => c.slot.stack !== undefined)).toBe(true);
    expect(chords.some((c) => c.raised)).toBe(true);
    expect(chords.some((c) => c.chord.tensions.length)).toBe(true);
    for (const { plan, chords: played } of bars)
      for (const chord of played)
        expect(lowerNumeral(plan.key, parseNumeral(chordNumeral(chord, plan.key))!)).toEqual(
          chord.chord,
        );
  });

  it('plays a section’s first bar cold as warm from its text alone, where a band resumed without the register it carried plays the same pitch classes elsewhere (S2)', () => {
    const lost = { bass: 0, comp: 0 };
    let resumptions = 0;
    for (const preset of PROTOTYPE_PRESETS)
      for (const seed of [1, 2]) {
        const all = run(4 * SECTION_BARS, held(preset, seed));
        for (let from = SECTION_BARS; from < all.length; from += SECTION_BARS) {
          const { env, before, bar } = all[from]!;
          const bars = all.slice(from, from + SECTION_BARS).map((p) => p.bar);
          if (bars.some((b) => b.plan.section.index !== bar.plan.section.index)) continue;
          resumptions++;
          const cold = playSection(sectionTextOf(sectionAsCells(bars)), bars).bars[0]!;
          expect(mismatches(writtenNotes(bar), cold.notes, true)).toEqual([]);
          const resumed = band.advance(
            env,
            { ...before, parts: { ...before.parts, bass: bass.initial, comp: null } },
            null,
          ).output;
          const of = (b: BandBar, parts: readonly string[], pitch: (n: number) => number) =>
            b.written
              .filter((n) => parts.includes(n.part))
              .map((n) => `${n.part}:${n.step}:${pitch(n.note)}`)
              .sort();
          for (const [name, parts] of [
            ['bass', ['bass']],
            ['comp', ['pad', 'stab']],
          ] as const) {
            expect(of(resumed, parts, (n) => wrap(n, 12))).toEqual(
              of(bar, parts, (n) => wrap(n, 12)),
            );
            if (of(resumed, parts, (n) => n).join() !== of(bar, parts, (n) => n).join())
              lost[name]++;
          }
        }
      }
    expect(resumptions).toBeGreaterThan(40);
    // (so the register has to be in the text, and it is: every note states its own)
    expect(lost.bass).toBeGreaterThan(0);
    expect(lost.comp).toBeGreaterThan(0);
  });
});
