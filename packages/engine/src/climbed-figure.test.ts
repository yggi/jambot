/** The novelty ladder where a member's fragment is found (`climbedFigure`), on the bass's seed lines. */
import { METERS } from '@jambot/theory';
import { describe, expect, it } from 'vitest';
import { BASS_REPOSITORY } from './bass-lines.ts';
import { BASS_FACET } from './bass-query.ts';
import { climbedFigure } from './facet.ts';
import { EMPTY_LAYER } from './layer.ts';
import { BORED, type Boredom, GROOVE_RUNGS } from './novelty.ts';

const bench = { meter: METERS['4/4'] };
const point = { sync: 0.5, harm: 0.5, artic: 0.5, energy: 0.5 };
const SEEDS = Array.from({ length: 64 }, (_, i) => i);
/** Every seed bass line that reads in 4/4. */
const LINES = BASS_REPOSITORY.query(point, bench).map((f) => f.id);

/** What the ladder plays of a line it is bored enough with to vary, those `rejected` tired of. */
const climbs = (id: string, seed: number, rejected: readonly string[] = []) => {
  const boredom: Boredom = [
    { grooves: [id], boredom: BORED, rejected: false },
    ...rejected.map((r) => ({ grooves: [r], boredom: BORED * GROOVE_RUNGS, rejected: true })),
  ];
  const at = { seed, index: 4, point, tags: ['bass line'] };
  return climbedFigure(
    BASS_REPOSITORY,
    BASS_FACET,
    'lineVariation',
    at,
    EMPTY_LAYER,
    boredom,
    id,
    bench,
  );
};

/** Each seed line with every other seed line its variations land on, note for note, over `SEEDS`. */
const landings = LINES.map((id) => ({
  id,
  on: [...new Set(SEEDS.map((s) => climbs(id, s).id!))].filter(
    (got) => got !== id && LINES.includes(got),
  ),
}));

describe('a variation that is another fragment note for note (#844)', () => {
  it('is one some seed line’s variations land on: tiptoe’s on the root bass', () => {
    expect(landings.find((l) => l.id === 'tiptoe_bass')!.on).toContain('root_bass');
  });

  it('is never one the composer has rejected, over every seed line: another is drawn, or the line repeats', () => {
    for (const { id, on } of landings)
      for (const seed of SEEDS) {
        const free = climbs(id, seed);
        const kept = climbs(id, seed, on);
        expect(on).not.toContain(kept.id);
        // (a draw that landed on none of them stands)
        if (!on.includes(free.id!)) expect(kept).toEqual(free);
        if (kept.id === id) expect(kept.layer).toBe(EMPTY_LAYER);
      }
  });

  it('is drawn again as a variation of the line, where it has others', () => {
    const got = SEEDS.map((s) => climbs('tiptoe_bass', s, ['root_bass']));
    expect(got.filter((g) => g.id === 'tiptoe_bass')).toEqual([]);
    for (const g of got) expect(g.layer.filed.at(-1)?.meta.varies).toBe('tiptoe_bass');
  });
});
