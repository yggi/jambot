/**
 * The guides a client passes its band (#784 step 2, yggi/cells decision 112): lines beside the score, each on a MIDI
 * card of its own, read back by their card apart from the parts (`playSection`'s `guides`).
 */

import {
  type BandBar,
  type BandCarried,
  PRESETS,
  SECTION_BARS,
  band,
  presetMode,
  presetSwing,
} from '@jambot/engine';
import { METERS, type MeterName, stepsOf } from '@jambot/theory';
import { describe, expect, it } from 'vitest';
import { type Guide, type GuideNote, playSection, withClick, withGuides } from './section-play.ts';
import { sectionAsCells, sectionTextOf } from './section-text.ts';

/** A preset's first bars at entropy 0.3, seed 1, in its meter or the one asked for, wished to the tonic asked for. */
function section(
  name: string,
  bars: number,
  meter?: MeterName,
  tonic: number | null = null,
): BandBar[] {
  const preset = PRESETS.find((p) => p.name === name)!;
  let carried: BandCarried = band.initial;
  return Array.from({ length: bars }, (_, bar) => {
    const made = band.advance(
      {
        seed: 1,
        bar,
        style: { ...preset.style, entropy: 0.3 },
        wish: { tonic, mode: presetMode(preset)!, melodic: null },
        swing: presetSwing(preset)!,
        ...(meter && { meter: METERS[meter] }),
        offer: null,
      },
      carried,
      null,
    );
    carried = made.carried;
    return made.output;
  });
}

const TONIC: Guide = { name: 'tonic', id: 'tonic_guide', over: 'key' };
const CHORD: Guide = { name: 'chord', id: 'chord_guide', over: 'harm' };
const ROOT: Guide = { name: 'root', id: 'root_guide', over: 'harm' };
const PHRASE: Guide = { name: 'phrase', id: 'phrase_guide', over: 'key' };

const pc = (note: number) => ((note % 12) + 12) % 12;

/** A section's score with the click and the guides passed, played and read back. */
function played(bars: readonly BandBar[], guides: readonly Guide[]) {
  const text = withClick(sectionTextOf(sectionAsCells(bars)));
  return {
    plain: playSection(text, bars),
    guided: playSection(withGuides(text, guides), bars, undefined, guides),
  };
}

/** A guide's notes in a bar, as [step, pitch class, length], steps and lengths rounded to the step. */
const notesOf = (notes: readonly GuideNote[], guide: string) =>
  notes
    .filter((n) => n.guide === guide)
    .map((n) => [Math.round(n.step), pc(n.note), Math.round(n.length)]);

describe('the guides a client passes its band, read back apart from the parts (#784, yggi/cells decision 112)', () => {
  it('reads no guide where none is passed, and leaves the text as it is', () => {
    const bars = section('Synth-pop', 2);
    const text = sectionTextOf(sectionAsCells(bars));
    expect(withGuides(text, [])).toBe(text);
    expect(playSection(text, bars).bars.flatMap((b) => b.guides)).toEqual([]);
  });

  it.each(
    (Object.keys(METERS) as MeterName[]).flatMap((meter) =>
      Array.from({ length: 12 }, (_, tonic) => [meter, tonic] as const),
    ),
  )(
    'in %s, wished to tonic %i: the tonic guide plays the key’s tonic once a bar, on its first step, a bar long',
    (meter, tonic) => {
      const bars = section('Synth-pop', 2, meter, tonic);
      const { plain, guided } = played(bars, [TONIC]);
      expect(guided.diagnostics).toEqual([]);
      const steps = stepsOf(METERS[meter]);
      for (const [i, bar] of guided.bars.entries()) {
        expect(bar.notes, `bar ${i}`).toEqual(plain.bars[i]!.notes);
        expect(bar.members, `bar ${i}`).toEqual(plain.bars[i]!.members);
        expect(notesOf(bar.guides, 'tonic'), `bar ${i}`).toEqual([
          [0, bars[i]!.plan.key.tonic, steps],
        ]);
      }
      expect(guided.chords).toEqual(plain.chords);
    },
  );

  it.each(['Synth-pop', 'Swing jazz', 'Salsa', 'Ambient', 'Techno'])(
    '%s: the root guide strikes the root of the chord in force, the chord guide three of its tones, at each chord’s step and each step of the harmony after, and no part moves',
    (name) => {
      const bars = section(name, SECTION_BARS);
      const { plain, guided } = played(bars, [CHORD, ROOT]);
      expect(guided.diagnostics).toEqual([]);
      for (const [i, bar] of guided.bars.entries()) {
        expect(bar.notes, `bar ${i}`).toEqual(plain.bars[i]!.notes);
        const chords = guided.chords[i]!;
        const roots = notesOf(bar.guides, 'root');
        // (a chord written for two of the harmony's steps is struck on each: cells' chord_guide, decision 112 §7)
        for (const chord of chords)
          expect(
            roots.map(([step]) => step),
            `bar ${i}`,
          ).toContain(chord.step);
        for (const [step, root] of roots) {
          const inForce = chords.findLast((c) => c.step <= step!)!;
          expect(inForce.pitchClasses, `bar ${i} step ${step}`).toContain(root);
          const struck = notesOf(bar.guides, 'chord').filter(([at]) => at === step);
          expect(struck.length, `bar ${i} step ${step}`).toBe(3);
          for (const [, tone] of struck)
            expect(inForce.pitchClasses, `bar ${i} step ${step}`).toContain(tone);
          expect(
            struck.map(([, tone]) => tone),
            `bar ${i} step ${step}`,
          ).toContain(root);
        }
      }
    },
  );

  it.each([
    [4, [0, 4]],
    [8, [0]],
    [2, [0, 2, 4, 6]],
  ] as const)(
    'the phrase guide of %i bars plays the tonic on each phrase’s first bar alone',
    (length, firsts) => {
      const bars = section('Synth-pop', SECTION_BARS);
      const guide: Guide = length === 4 ? PHRASE : { ...PHRASE, args: { bars: length } };
      const { guided } = played(bars, [guide]);
      expect(guided.diagnostics).toEqual([]);
      const at = guided.bars.flatMap((b, i) =>
        notesOf(b.guides, 'phrase').map(([step, tone]) => [i, step, tone]),
      );
      expect(at).toEqual(firsts.map((i) => [i, 0, bars[i]!.plan.key.tonic]));
    },
  );

  it('holds a chord the guide strikes again on the next step, where it is passed with hold: one note until the chord changes', () => {
    const bars = section('Ambient', SECTION_BARS);
    const all = (guide: Guide) =>
      played(bars, [guide]).guided.bars.flatMap((b, bar) => b.guides.map((n) => ({ ...n, bar })));
    const struck = all(CHORD);
    const held = all({ ...CHORD, hold: true });
    expect(held.length).toBeLessThan(struck.length);
    // (a held note starts where the guide struck one, and lasts at least as long)
    for (const n of held) {
      const same = struck.find((m) => m.bar === n.bar && m.step === n.step && m.note === n.note);
      expect(same, `bar ${n.bar} step ${n.step}`).toBeDefined();
      expect(n.length).toBeGreaterThanOrEqual(same!.length - 1e-9);
    }
  });

  it('reads two guides of one fragment apart by their names', () => {
    const bars = section('Synth-pop', 2);
    const { guided } = played(bars, [TONIC, { ...TONIC, name: 'tonic2', channel: 12 }]);
    for (const bar of guided.bars)
      expect(notesOf(bar.guides, 'tonic2')).toEqual(notesOf(bar.guides, 'tonic'));
  });
});
