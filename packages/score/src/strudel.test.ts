/**
 * L4 pinned as a running test, not prose: every placing the score's braids
 * write (`rhythmText`, the clock of the coarsest unit, `@k` a longer hold)
 * agrees with `@strudel/mini` on where its words start, and `:` does not —
 * Strudel reads it as a sample bank index (a value pair), never a bare word,
 * so a mark that reuses `:` collides with Strudel's own grammar (#11).
 */
import { mini } from '@strudel/mini';
import { describe, expect, it } from 'vitest';
import { rhythmText } from './section-text.ts';

const range = (n: number) => [...Array(n).keys()];

/** Every set of steps of a bar that holds a word at all. */
const everyPlacing = (steps: number): number[][] =>
  range(2 ** steps - 1).map((bits) => range(steps).filter((s) => (bits + 1) & (1 << s)));

/** A mini-notation text's words, as `@strudel/mini` places them on a bar of `steps`. */
function strudelPlaced(text: string, steps: number): { step: number; value: unknown }[] {
  return mini(text)
    .queryArc(0, 1)
    .map((event) => ({ step: Math.round(Number(event.whole.begin) * steps), value: event.value }))
    .sort((a, b) => a.step - b.step);
}

describe('a braid agrees with @strudel/mini on the shared grammar (L4)', () => {
  it('places every word of a bar of 8 on the step and with the word @strudel/mini gives it, a rest before the first (L4)', () => {
    const placings = everyPlacing(8);
    expect(placings).toHaveLength(255);
    for (const steps of placings) {
      // (the clock, `step=8n`, is the cell's; the braid after it is mini-notation)
      const braid = rhythmText(
        steps.map((step) => ({ step })),
        (i) => `w${steps[i]}`,
        8,
      ).replace(/^step=\S+ /u, '');
      expect(strudelPlaced(braid, 8)).toEqual(steps.map((step) => ({ step, value: `w${step}` })));
    }
  });

  it("reads a word marked with ':' as a name and an index, not a word (L4 counterexample)", () => {
    expect(strudelPlaced('sd:2', 1)).toEqual([{ step: 0, value: ['sd', 2] }]);
    expect(strudelPlaced('sd:ghost', 1)).toEqual([{ step: 0, value: ['sd', 'ghost'] }]);
    expect(strudelPlaced('sd', 1)).toEqual([{ step: 0, value: 'sd' }]);
  });
});
