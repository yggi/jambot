import { METERS } from '@jambot/theory';
import { describe, expect, it } from 'vitest';
import { SONG_METER } from './events.ts';
import { sectionRhythm } from './plan.ts';
import {
  type FragmentRead,
  LAYER_DISTANCE,
  RHYTHM_HOLD,
  RHYTHM_MISS,
  type RhythmRepository,
  composedRhythm,
  sectionHits,
} from './rhythm-query.ts';
import { RHYTHM_REPOSITORY } from './rhythms.ts';
import { pullOf } from './novelty.ts';
import { INITIAL_STYLE } from './style.ts';
import { type Ask, askOptions } from './facet.ts';
import { createRepository } from '@yggi/cells/repository';

const range = (n: number) => [...Array(n).keys()];

/**
 * What cells' query returns, asked as the composer asks (`askOptions`), of fragments that lie at these distances: each on
 * one axis, so its distance is the one given exactly. The margins are cells' rule, the numbers the composer's.
 */
const found = (
  distances: Record<string, number>,
  ask?: Ask,
): { id: string; distance: number }[] => {
  const ids = Object.keys(distances);
  if (!ids.length) return [];
  const fragments = ids.map((id) => ({
    id,
    text: '&probe 1',
    association: [{ point: { sync: distances[id]! }, weight: 1, facet: 'probe' }],
  }));
  return createRepository(fragments)
    .query(
      { sync: 0 },
      ask?.k ?? ids.length,
      {},
      { facet: 'probe', ...(ask ? askOptions(ask) : {}) },
    )
    .map((f) => ({ id: f.fragment.id, distance: f.distance }));
};

/** A drum bar `d…` reads as a kick on 0; a clave `c…` as a clave line over two bars; `x…` as a hat line. */
const reads = (id: string): FragmentRead =>
  id.startsWith('c')
    ? {
        bars: 2,
        hits: [
          { role: 'clave', note: 37, step: 0, velocity: 90 },
          { role: 'clave', note: 37, step: 20, velocity: 90 },
        ],
      }
    : {
        bars: 1,
        hits: [{ role: id.startsWith('x') ? 'hat' : 'kick', note: 36, step: 0, velocity: 100 }],
      };

/** A repository that finds each rhythm, and each line layered with any, at the distances given. */
const at = (
  rhythms: Record<string, number>,
  layered: Record<string, number> = {},
): RhythmRepository & { asked: unknown[] } => {
  const asked: unknown[] = [];
  return {
    asked,
    query: (_point, bench, _layer, _chosen, ask) => {
      asked.push(bench);
      return found(rhythms, ask);
    },
    layered: (_point, _bench, chosen, _layer, ask) =>
      found(Object.fromEntries(Object.entries(layered).filter(([id]) => id !== chosen)), ask),
    read: (id) => reads(id),
  };
};

const bench = { meter: SONG_METER, meterFragment: 'bar' };

describe('the composer asks the repository for a rhythm (#397)', () => {
  it('takes the nearest that fits, and none past the miss distance or where none fits: the drummer invents', () => {
    expect(composedRhythm(at({ d1: 0.1, d2: 0.2 }), INITIAL_STYLE, bench, null)).toEqual({
      rhythmFragment: 'd1',
    });
    expect(composedRhythm(at({ d1: RHYTHM_MISS }), INITIAL_STYLE, bench, null)).toEqual({
      rhythmFragment: 'd1',
    });
    expect(composedRhythm(at({ d1: RHYTHM_MISS + 1e-9 }), INITIAL_STYLE, bench, null)).toEqual({});
    expect(composedRhythm(at({}), INITIAL_STYLE, bench, null)).toEqual({});
  });

  it('leaves out those it rejected (#411), even the rhythm playing: the next nearest is taken, or none, and the drummer invents', () => {
    const repository = at({ d1: 0, d2: 0.1, d3: RHYTHM_MISS + 0.01 });
    const playing = { rhythmFragment: 'd1' };
    const take = (rejected: string[]) =>
      composedRhythm(repository, INITIAL_STYLE, bench, playing, undefined, [], rejected);
    expect(take([])).toEqual({ rhythmFragment: 'd1' });
    expect(take(['d1'])).toEqual({ rhythmFragment: 'd2' });
    expect(take(['d1', 'd2'])).toEqual({});
  });

  it('leaves out a clave it rejected with its drum bar (#414), even the clave playing: the next nearest that layers, or none', () => {
    const repository = at({ d1: 0, d2: 0.1 }, { c1: 0.01, c2: 0.05 });
    const playing = { rhythmFragment: 'd1', claveFragment: 'c1' };
    const take = (rejected: string[]) =>
      composedRhythm(repository, INITIAL_STYLE, bench, playing, undefined, [], rejected);
    expect(take([])).toEqual(playing);
    expect(take(['d1', 'c1'])).toEqual({ rhythmFragment: 'd2', claveFragment: 'c2' });
    expect(take(['d1', 'c1', 'c2'])).toEqual({ rhythmFragment: 'd2' });
  });

  it('takes only a drum bar as the rhythm, never a line of its own (#428): a clave nearer layers on the nearest drum bar, and with none near, the drummer invents', () => {
    expect(composedRhythm(at({ c1: 0, d1: 0.05 }, { c1: 0 }), INITIAL_STYLE, bench, null)).toEqual({
      rhythmFragment: 'd1',
      claveFragment: 'c1',
    });
    expect(composedRhythm(at({ c1: 0, c2: 0.01 }), INITIAL_STYLE, bench, null)).toEqual({});
    expect(
      composedRhythm(at({ c1: 0, d1: RHYTHM_MISS + 1e-9 }), INITIAL_STYLE, bench, null),
    ).toEqual({});
    // past a drum bar rejected with its clave, a clave nearer than the next drum bar doesn't play alone
    const take = (rejected: string[]) =>
      composedRhythm(
        at({ d1: 0, c2: 0.01, d2: 0.1 }, { c1: 0.01 }),
        INITIAL_STYLE,
        bench,
        { rhythmFragment: 'd1', claveFragment: 'c1' },
        undefined,
        [],
        rejected,
      );
    expect(take(['d1', 'c1'])).toEqual({ rhythmFragment: 'd2' });
    expect(take(['d1', 'd2', 'c1'])).toEqual({});
  });

  it('asks with the section’s meter and its fragment as the bench', () => {
    const repository = at({ d1: 0 });
    composedRhythm(repository, INITIAL_STYLE, bench, null);
    expect(repository.asked).toEqual([bench]);
  });

  it('holds the rhythm playing unless another is nearer by more than the margin, and not past the miss distance', () => {
    const holds = (by: number) =>
      composedRhythm(at({ d2: 0.1, d1: 0.1 + by }), INITIAL_STYLE, bench, { rhythmFragment: 'd1' })
        .rhythmFragment;
    expect([holds(RHYTHM_HOLD * 0.99), holds(RHYTHM_HOLD * 1.01)]).toEqual(['d1', 'd2']);
    expect(
      composedRhythm(
        at({ d2: RHYTHM_MISS - 0.01, d1: RHYTHM_MISS + 0.005 }),
        INITIAL_STYLE,
        bench,
        {
          rhythmFragment: 'd1',
        },
      ).rhythmFragment,
    ).toBe('d2');
  });

  it('chooses a line of its own with it, the nearest that layers within the layer distance, never one that names a role of the drummer’s', () => {
    expect(
      composedRhythm(at({ d1: 0 }, { x1: 0.01, c1: 0.05 }), INITIAL_STYLE, bench, null),
    ).toEqual({ rhythmFragment: 'd1', claveFragment: 'c1' });
    expect(
      composedRhythm(at({ d1: 0 }, { c1: LAYER_DISTANCE + 1e-9 }), INITIAL_STYLE, bench, null),
    ).toEqual({ rhythmFragment: 'd1' });
    const held = (by: number) =>
      composedRhythm(at({ d1: 0 }, { c2: 0.05, c1: 0.05 + by }), INITIAL_STYLE, bench, {
        rhythmFragment: 'd1',
        claveFragment: 'c1',
      }).claveFragment;
    expect([held(RHYTHM_HOLD * 0.99), held(RHYTHM_HOLD * 1.01)]).toEqual(['c1', 'c2']);
  });

  it('holds the clave playing a margin past the layer distance, where it takes no new one', () => {
    const edge = (distance: number, playing?: string) =>
      composedRhythm(at({ d1: 0 }, { c1: distance }), INITIAL_STYLE, bench, {
        rhythmFragment: 'd1',
        ...(playing ? { claveFragment: playing } : {}),
      }).claveFragment;
    const past = LAYER_DISTANCE + RHYTHM_HOLD / 2;
    expect([edge(past, 'c1'), edge(past), edge(LAYER_DISTANCE + RHYTHM_HOLD * 1.01, 'c1')]).toEqual(
      ['c1', undefined, undefined],
    );
  });

  it('takes the margins a repository names in place of its own, as an experiment does', () => {
    const repository = { ...at({ d2: 0.1, d1: 0.11 }), margins: { miss: 0.05, hold: 0, layer: 0 } };
    expect(composedRhythm(repository, INITIAL_STYLE, bench, { rhythmFragment: 'd1' })).toEqual({});
  });

  it('asks the rhythm and the line chosen with it with the pull given (#389), and a section’s with the pull its entropy sets', () => {
    const pulls: unknown[] = [];
    const base = at({ d1: 0 }, { c1: 0.05 });
    const repository: RhythmRepository = {
      ...base,
      query: (point, given, layer, chosen, ask, pull) => {
        pulls.push(['query', pull]);
        return base.query(point, given, layer, chosen, ask, pull);
      },
      layered: (point, given, chosen, layer, ask, more, pull) => {
        pulls.push(['layered', pull]);
        return base.layered(point, given, chosen, layer, ask, more, pull);
      },
    };
    composedRhythm(repository, INITIAL_STYLE, bench, null, undefined, [], [], 0.05);
    expect(pulls).toEqual([
      ['query', 0.05],
      ['layered', 0.05],
    ]);
    pulls.length = 0;
    sectionRhythm(
      { rhythms: repository, style: { ...INITIAL_STYLE, entropy: 1 } },
      { meter: SONG_METER, swing: '16n' },
      null,
    );
    expect(pulls).toEqual([
      ['query', pullOf(1)],
      ['layered', pullOf(1)],
    ]);
  });

  it('asks nothing with no repository, as before #397', () => {
    expect(
      sectionRhythm({ style: INITIAL_STYLE }, { meter: SONG_METER, swing: '16n' }, null),
    ).toEqual({});
  });
});

describe("a section's fragments in its bars (#397)", () => {
  const repository = at({});
  it('plays each fragment’s bar of its lap: a clave of two bars alternates from the section’s start', () => {
    const hits = (id: string, barInSection: number) =>
      sectionHits(repository, id, METERS['4/4'], barInSection, 16)?.map(
        (h) => `${h.role}${h.step}`,
      );
    expect(hits('d1', 0)).toEqual(['kick0']);
    expect(hits('d1', 1)).toEqual(['kick0']);
    expect(hits('c1', 0)).toEqual(['clave0']);
    expect(hits('c1', 1)).toEqual(['clave4']);
    expect(hits('c1', 6)).toEqual(['clave0']);
    expect(sectionHits(repository, undefined, METERS['4/4'], 0, 16)).toBeNull();
  });

  it('reads on a groove that leaves strokes to chance: no bar of Electro swing’s is the first again, and a groove of none is (#656)', () => {
    const bars = (id: string) =>
      new Set(
        range(8).map((bar) =>
          JSON.stringify(sectionHits(RHYTHM_REPOSITORY, id, METERS['4/4'], bar, 16)),
        ),
      ).size;
    expect(bars('electro_swing_drums')).toBeGreaterThan(4);
    expect(bars('funk_drums')).toBe(1);
  });
});
