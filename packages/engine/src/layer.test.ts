import { readFragment } from '@yggi/cells/repository';
import { METER_FRAGMENTS } from './library.ts';
import { describe, expect, it } from 'vitest';
import { band } from './band.ts';
import { NO_HISTORY } from './history.ts';
import {
  EMPTY_LAYER,
  LAYER_CAP,
  type LearnedLayer,
  cappedLayer,
  filedFiles,
  layerBytes,
} from './layer.ts';
import {
  METER_HOLD,
  MISS_DISTANCE,
  type StylePoint,
  composedMeter,
  stylePoint,
} from './meter-query.ts';
import { type PlanCarried, type PlanEnv, planner } from './plan.ts';
import { onward, tuneIn } from './station.ts';
import {
  METER_REPOSITORY,
  meterRepository,
  repositoryLayerProblems,
  presetSwing,
} from './repository.ts';
import { RHYTHM_REPOSITORY } from './rhythms.ts';
import { PROTOTYPE_PRESETS, PRESET_GLIDE, type Style, glideTo, holding } from './style.ts';
import { STRAIGHT, holdingSwing } from './swing.ts';
import {
  LOOKAHEAD,
  type TimedEvent,
  type TransportCarried,
  type TransportEnv,
  clockOfTransport,
  transport,
} from './transport.ts';
import { presetMode } from './mode-repository.ts';

/** The transport over 32 bars: every event. */
function events(env: TransportEnv): TimedEvent[] {
  let carried: TransportCarried | null = transport.initial;
  const out: TimedEvent[] = [];
  for (let now = env.start - 0.1; ; now += 0.1) {
    const next = transport.advance(env, carried, { now, until: now + LOOKAHEAD });
    carried = next.carried!;
    out.push(...next.output.events.filter((e) => e.bar < 32));
    if (carried.head.step > clockOfTransport(carried).barStart(32)) return out;
  }
}

/** FNV-1a over every event's bar, part, step, note, velocity, onset and duration, to 1e-9 s. */
function hashOf(all: readonly TimedEvent[]): string {
  let h = 0x811c9dc5;
  for (const { bar, event, seconds, duration } of all) {
    const line = `${bar} ${event.part} ${event.step} ${event.note} ${event.velocity} ${seconds.toFixed(9)} ${duration.toFixed(9)}\n`;
    for (let i = 0; i < line.length; i++) h = Math.imul(h ^ line.charCodeAt(i), 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** Each preset at entropy `entropy`, 2 seeds, the style held or walked by the radio a section at a time, swung as the preset where `swung`. */
function runs(entropy: number, walked: boolean, extra: Partial<TransportEnv> = {}, swung = false) {
  return PROTOTYPE_PRESETS.flatMap((preset) =>
    [0, 1].map((seed) => {
      let style = { ...preset.style, entropy };
      let track = holding(style);
      let station = tuneIn(seed);
      if (walked)
        for (let section = 1; section < 4; section++) {
          ({ station, style } = onward(station, style));
          track = glideTo(track, style, section * 128, PRESET_GLIDE);
        }
      return events({
        seed,
        start: 1,
        track,
        wish: { tonic: null, mode: presetMode(preset)!, melodic: null },
        swing: holdingSwing(swung ? presetSwing(preset)! : STRAIGHT),
        repository: METER_REPOSITORY,
        ...extra,
      });
    }),
  );
}

const range = (n: number) => [...Array(n).keys()];

/**
 * Main's events, as recorded on `main` at 22c47fe before the layer was carried: their count and hash.
 * The walk's hash is re-recorded at feel v2 (yggi/music-commons#45), where the performer's own accent reads the meter's
 * pulses, so velocities in the meters the radio walks into that have a pulse of three move (6444f418 at v1); the held
 * presets play 4/4 and don't. The walk's is re-recorded at cells v0.23.0 too (13,019 events, 563952d0, before): the
 * composer asks on sync harm bite mood, where it asked on energy, and the radio walks mood, so the walk finds other
 * meters and parts; the held presets play as before. And at cells v0.24.0 (13,074 events, 940a389c, before): cells
 * places the plain and the swung 4/4 at its eight new styles' points too, so the walk finds them where it found other
 * meters; with v0.23.0's meter fragments it plays 940a389c still. The held presets play as before.
 * And since the drummer writes the rim's metric accent (#749): every event at its time, the rim's velocities moved
 * (f2e69c0f and c5fc0f14 before).
 * And at cells v0.30.0 (13,413 and aaef7663 held, 13,239 and e0f991ae walked, before): Swing jazz's and Bossa nova's
 * song form plays its solos as cells' kind `solo`, 0.05 hotter than the `groove` it played, and Ambient's 4/4 is
 * straight, its lean of 31/60 dropped (yggi/cells decision 103); and the solos rest the pad, the kind leaving it out;
 * held, only those three presets' bars move, the two in their solos alone.
 * And at cells v0.31.0 (13,176 and 8114dd6a walked, before): cells places Pop's parts and four seed progressions at
 * Pop's point and beside Baroque's and Swing jazz's (yggi/cells#947, #764), which the walk finds where it found others;
 * held, nothing moves.
 * And since the drummer fills with cells' fills and the lead walks the scale cells offers at the style (#643, #644;
 * 13,271 and 911719b1 held, 13,321 and 253de0f6 walked, before): held, only the drums of a section's last bar where
 * it fills move, at Ambient, Bossa nova, Lo-fi hip hop, Swing jazz and Techno; walked, the walk's events move too.
 * And at cells v0.37.0 (13,344 and afb0c5dc walked, before): a style's name carries its area (yggi/cells decision 132),
 * so the walk finds what is placed at a style anywhere in its area; held, nothing moves.
 * And since a ghost keeps to the 8ths under swung 8ths (#345; 13,285 and 6a0cbdd8 held, 13,495 and 5e6ce1d4 walked,
 * before): only the snares' ghosts on odd 16ths of a meter swung on 8n go.
 * And since a contrast with only A's on offer plays A's and a head with no verse plays A (the owner, 2026-12-20; 13,191
 * and 95721172 held, 13,427 and cf6d9eef walked, before): themes the tables wrote are cells' now.
 * And since the radio walks its station, the cells text the band plays, where it walked `walkRadio` (#832; 13,541 and
 * db35b5c8 walked before): the walked styles are the station's, so the walked events are others; held, nothing moves.
 * And at cells v0.40.0, where an area's edge is blended over a reach, yggi/cells decision 145 (14,274 and a8b6c2f6 walked, before): the walk finds others just past an area's edge; held, nothing
 * moves.
 * And since a found fill plays at its fragment's own levels (#656; 3fa1e520 held and a227138b walked, before): no event
 * comes or goes, only a fill's velocities move.
 */
const MAIN = { held: [13257, '85531e59'], walked: [14441, '7e44a3be'] } as const;

describe('the band given an empty learned layer plays exactly what main plays (#398)', () => {
  it('over the 8 presets held, 2 seeds of 32 bars: 13,257 events, each to 1e-9 s', () => {
    for (const extra of [{}, { layer: EMPTY_LAYER }]) {
      const all = runs(0.3, false, extra).flat();
      expect([all.length, hashOf(all)]).toEqual(MAIN.held);
    }
  });

  it('over the 8 presets walked by the radio at entropy 1, 2 seeds of 32 bars: 14,441 events', () => {
    for (const extra of [{}, { layer: EMPTY_LAYER }]) {
      const all = runs(1, true, extra).flat();
      expect([all.length, hashOf(all)]).toEqual(MAIN.walked);
    }
  });
});

/**
 * Main's events with cells' rhythms and an empty layer, each preset held and swung as it is, as recorded on `main` at 45b6b80 before a seed rhythm climbed the ladder (#414),
 * then under cells v0.7.0, where a clave strikes its own sound, 75, and not the rim's 37 (yggi/cells#140): every stroke at its time, 178 and 146 more where a rim shares its step, and its feel drawn on its own note (velocities within 4, lengths within 5 ms);
 * then under cells v0.29.0, where the funk, lo-fi and bossa drums take their euclid's levels from `metric_accent` (yggi/cells#890, the owner accepted it): every stroke at its time, the levels of those three drum bars' euclid lines moved (a4e5cd39 and 07a4cc45);
 * then the drummer writing the rim's metric accent (#749): every stroke at its time, the rim's velocities moved (a4e5cd39 and
 * 07a4cc45 before, under v0.29.0);
 * then under cells v0.30.0, whose jazz song form plays its solos as the kind `solo` and whose Ambient 4/4 is straight
 * (13,891 and dd722c5f, 14,042 and d36a0dc8, before), as `MAIN` above;
 * then with cells' fills (#643; 13,730 and f13ba973, 13,917 and eb6a2554, before): only the drums of a section's last
 * bar where it fills move; the rhythm each preset draws among those on offer (#540) is the one it played;
 * then with a ghost kept to the 8ths under swung 8ths (#345; 13,746 and e11d5505, 13,938 and 2d9331b9, before): only
 * the snares' ghosts on odd 16ths of a meter swung on 8n go;
 * then with a contrast with only A's on offer playing A's, and a head with no verse A (the owner, 2026-12-20; 13,652
 * and 443ea6c9, 13,840 and afcab60e, before): themes the tables wrote are cells' now;
 * then with a found drum bar played whole, at its fragment's levels (#656; 13,718 and a1aaf7e8, 13,906 and 790767a5,
 * before): only the drums move.
 */
const MAIN_RHYTHMS = { still: [14232, 'd2399473'], bored: [14345, '7297aff1'] } as const;

describe('a seed rhythm climbs the ladder only where the entropy bores the composer (#414)', () => {
  const rhythms = { rhythms: RHYTHM_REPOSITORY, layer: EMPTY_LAYER };

  it('plays what main plays at entropy 0, over the 8 presets held, 2 seeds of 32 bars: 14,232 events, each to 1e-9 s', () => {
    const all = runs(0, false, rhythms, true).flat();
    expect([all.length, hashOf(all)]).toEqual(MAIN_RHYTHMS.still);
  });

  it('plays otherwise at entropy 1, where a preset’s drum bar is varied at the fourth section', () => {
    const all = runs(1, false, rhythms, true).flat();
    expect([all.length, hashOf(all)]).not.toEqual(MAIN_RHYTHMS.bored);
    // and as main where it is given no layer to file the variation in
    const none = runs(1, false, { rhythms: RHYTHM_REPOSITORY }, true).flat();
    expect([none.length, hashOf(none)]).toEqual(MAIN_RHYTHMS.bored);
  });
});

/** The planner over `sections` sections at one style, from `layer`, and what it carried after each. */
function planned(
  style: Style,
  layer: LearnedLayer | undefined,
  sections: number,
  meter?: PlanEnv['meter'],
) {
  let carried: PlanCarried = planner.initial;
  return range(sections).map((index) => {
    const env: PlanEnv = {
      seed: 1,
      index,
      style,
      wish: { tonic: null, mode: 'aeolian', melodic: null },
      history: NO_HISTORY,
      repository: METER_REPOSITORY,
      layer,
      meter,
    };
    carried = planner.advance(env, carried, null).carried;
    return carried;
  });
}

const SYNTH_POP = { ...PROTOTYPE_PRESETS[0]!.style, entropy: 0.3 };
/** Synth-pop's style, moved off its meter's point. */
const OFF = { ...SYNTH_POP, sync: SYNTH_POP.sync + 0.05, energy: SYNTH_POP.energy - 0.05 };
const seedPoint = (id: string) => METER_FRAGMENTS.find((f) => f.id === id)!.association[0]!;

describe('the composer learns each meter it keeps, a use at the section’s point (#398)', () => {
  it('raises the point that found the meter by 0.1 a section, to 1.2 at most, and adds no place', () => {
    const id = composedMeter(METER_REPOSITORY, OFF, null)!.id;
    const after = planned(OFF, EMPTY_LAYER, 4).map((c) => c.layer!);
    // (the point keeps the area its style's name carries, yggi/cells decision 132, since cells v0.37.0)
    const { point, facet, reach } = seedPoint(id);
    expect(after[0]!.points).toEqual([{ id, point, weight: 1.1, facet, reach }]);
    expect(after.map((l) => l.points.map((p) => p.weight))).toEqual([[1.1], [1.2], [1.2], [1.2]]);
    expect(after[3]!.together).toEqual([]);
    expect(after[3]!.filed).toEqual([]);
  });

  it('learns nothing given no layer, from a meter asked for, or on a miss', () => {
    expect(planned(OFF, undefined, 3).map((c) => c.layer)).toEqual([null, null, null]);
    const meter = METER_REPOSITORY.fragments.get('odd_meter(meter="7/8")')!.meter;
    expect(planned(OFF, EMPTY_LAYER, 3, meter).map((c) => c.layer)).toEqual([
      EMPTY_LAYER,
      EMPTY_LAYER,
      EMPTY_LAYER,
    ]);
    // Every axis at its end: no meter lies within the miss distance of this corner (a meter's point has no mood). (At
    // sync 1, harm 0, bite 0 the plain 4/4 cells v0.24.0 placed at Trip-hop's point lies within it.)
    const corner = { ...SYNTH_POP, sync: 1, harm: 1, artic: 0, mood: 0 };
    expect(composedMeter(METER_REPOSITORY, corner, null)).toBeNull();
    expect(planned(corner, EMPTY_LAYER, 3).map((c) => c.layer)).toEqual([
      EMPTY_LAYER,
      EMPTY_LAYER,
      EMPTY_LAYER,
    ]);
  });

  it('moves a border by what it learned: a meter kept reaches a fifth farther, no more', () => {
    // Along the line from 4/4's point to 5/4's, once 4/4 was kept at its point. cells places 4/4 at several, and a use
    // raises only the place that found it, the area its style's name gives it with it (yggi/cells#1276): that place
    // reaches 1.2 times as far, 4/4's others as far as they did.
    const [a, b] = [seedPoint('bar').point, seedPoint('odd_meter').point];
    const along = (t: number) =>
      Object.fromEntries(
        Object.keys(a).map((axis) => [axis, a[axis]! + t * (b[axis]! - a[axis]!)]),
      );
    /** 4/4 held at some of its places alone, and how far it lies from a point there. */
    const heldAt = (places: (typeof METER_FRAGMENTS)[number]['association']) => {
      const repository = meterRepository(
        METER_FRAGMENTS.map((f) => (f.id === 'bar' ? { ...f, association: places } : f)),
      );
      return (point: StylePoint) => repository.query(point).find((f) => f.id === 'bar')!.distance;
    };
    const places = METER_FRAGMENTS.find((f) => f.id === 'bar')!.association;
    const [fromLearned, fromOthers] = [heldAt(places.slice(0, 1)), heldAt(places.slice(1))];
    const learned = planned({ ...SYNTH_POP, ...a }, EMPTY_LAYER, 3).at(-1)!.layer!;
    expect(learned.points.map((p) => [p.id, p.weight])).toEqual([['bar', 1.2]]);
    let flips = 0;
    for (const t of range(201).map((i) => i / 200)) {
      const point = along(t);
      const found = METER_REPOSITORY.query(point);
      const other = found.find((f) => f.id !== 'bar')!;
      const first = METER_REPOSITORY.query(point, learned)[0]!.id;
      if (first !== found[0]!.id) flips++;
      // 4/4 is first wherever its learned place lies within 1.2 times the nearest other meter's distance, or another of
      // its places nearer than that one, and nowhere else.
      const own = Math.min(fromLearned(point) / 1.2, fromOthers(point));
      if (own < other.distance - 1e-9) expect(first, `at ${t}`).toBe('bar');
      else if (own > other.distance + 1e-9) expect(first, `at ${t}`).toBe(other.id);
    }
    expect(flips).toBeGreaterThan(0);
  });

  it('holds the meter playing, with a layer, where another is nearer by less than METER_HOLD', () => {
    // Section 0 at 4/4's point keeps 4/4 and learns it; section 1 steps toward 5/4, to where another meter is nearest by less than the margin.
    const [a, b] = [seedPoint('bar').point, seedPoint('odd_meter').point];
    const along = (t: number): Style => ({
      ...SYNTH_POP,
      ...Object.fromEntries(
        Object.keys(a).map((axis) => [axis, a[axis]! + t * (b[axis]! - a[axis]!)]),
      ),
    });
    const learned = planned(along(0), EMPTY_LAYER, 1)[0]!.layer!;
    const border = range(1001)
      .map((i) => i / 1000)
      .find((t) => {
        const found = METER_REPOSITORY.query(stylePoint(along(t)), learned);
        const own = found.find((f) => f.id === 'bar')!.distance;
        return (
          found[0]!.id !== 'bar' &&
          own - found[0]!.distance < METER_HOLD / 2 &&
          own <= MISS_DISTANCE
        );
      })!;
    expect(border).toBeDefined();
    const nearest = METER_REPOSITORY.query(stylePoint(along(border)), learned)[0]!.id;
    expect(nearest).not.toBe('bar');
    let carried: PlanCarried = planner.initial;
    const plans = [along(0), along(border)].map((style, index) => {
      const next = planner.advance(
        {
          seed: 1,
          index,
          style,
          wish: { tonic: null, mode: 'aeolian', melodic: null },
          history: NO_HISTORY,
          repository: METER_REPOSITORY,
          layer: EMPTY_LAYER,
        },
        carried,
        null,
      );
      carried = next.carried;
      return next.output;
    });
    expect(plans.map((p) => p.meterFragment)).toEqual(['bar', 'bar']);
    // Asked afresh, with nothing playing, the composer would take the nearest.
    expect(composedMeter(METER_REPOSITORY, along(border), null, learned)!.id).toBe(nearest);
    // The held meter is a use too, at the border's point.
    expect(carried.layer!.points.map((p) => [p.id, p.weight])).toEqual([['bar', 1.2]]);
  });

  it('plays the same from the same seed, style and layer: the plans carry the layer, so a forecast learns as the band will', () => {
    const play = () => {
      let carried = band.initial;
      const bars = range(96).map((bar) => {
        const step = band.advance(
          {
            seed: 3,
            bar,
            style: bar < 48 ? OFF : { ...OFF, harm: OFF.harm + 0.1 },
            wish: { tonic: null, mode: 'aeolian', melodic: null },
            repository: METER_REPOSITORY,
            layer: EMPTY_LAYER,
            offer: null,
          },
          carried,
          null,
        );
        carried = step.carried;
        return step.output;
      });
      return { bars, layer: carried.plans.layer };
    };
    const [one, two] = [play(), play()];
    expect(two.bars).toEqual(one.bars);
    expect(JSON.stringify(two.layer)).toBe(JSON.stringify(one.layer));
    expect(one.layer!.points.length).toBeGreaterThan(0);
  });
});

/** A learned point, `n` of them, each naming its fragment. */
const points = (n: number, id = '4/4') =>
  range(n).map((i) => ({
    id,
    point: { sync: i / n, harm: 0.5, artic: 0.5, energy: 0.5 },
    weight: 1.1,
    facet: 'meter',
  }));

describe('the layer within its cap (#398)', () => {
  it('is the same layer under the cap', () => {
    const layer = { ...EMPTY_LAYER, points: points(3) };
    expect(cappedLayer(layer)).toBe(layer);
  });

  it(`drops the oldest points first, then pairs, then filed fragments, until it weighs ${LAYER_CAP.toLocaleString('en')} bytes or less`, () => {
    const many = { ...EMPTY_LAYER, points: points(400) };
    expect(layerBytes(many)).toBeGreaterThan(LAYER_CAP);
    const capped = cappedLayer(many);
    expect(layerBytes(capped)).toBeLessThanOrEqual(LAYER_CAP);
    expect(capped.points).toEqual(many.points.slice(many.points.length - capped.points.length));
    const together = range(50).map((i) => ({ ids: [`a${i}`, `b${i}`] as const, count: 1 }));
    const mixed = cappedLayer({ ...EMPTY_LAYER, points: points(10), together }, 1000);
    expect(mixed.points).toEqual([]);
    expect(mixed.together).toEqual(together.slice(together.length - mixed.together.length));
    expect(layerBytes(mixed)).toBeLessThanOrEqual(1000);
  });

  it('counts the bytes as UTF-8', () => {
    expect(
      layerBytes({ ...EMPTY_LAYER, points: points(1, '4/4 ♭') }) -
        layerBytes({ ...EMPTY_LAYER, points: points(1, '4/4 b') }),
    ).toBe(2);
    // A character of each width: one byte, two, three, and four for one past 0xFFFF, a surrogate pair.
    const weigh = (meter: string) => layerBytes({ ...EMPTY_LAYER, points: points(1, meter) });
    const plain = weigh('4/4 b');
    expect(['4/4 é', '4/4 ♭', '4/4 𝄫'].map((m) => weigh(m) - plain)).toEqual([1, 2, 3]);
  });
});

/** A fragment filed, as cells' `fileFragment` files one. */
const filed = (id: string, text = '&bar meter("9/8")') => ({
  fragment: { id, text, association: [{ point: stylePoint(OFF), weight: 0.1, facet: 'meter' }] },
  meta: { source: 'composer', created: '2026-10-18T21:04:00Z' },
  prose: '',
});

describe('a layer the host keeps, read and written (#398)', () => {
  it('names what a query would refuse: a shape not a layer’s, a seed fragment filed', () => {
    expect(repositoryLayerProblems(EMPTY_LAYER)).toEqual([]);
    expect(repositoryLayerProblems(null)).toEqual(['the layer is not a map']);
    expect(repositoryLayerProblems({ filed: [], points: 'x', together: [] })).toEqual([
      'the layer: points is not a list',
    ]);
    expect(repositoryLayerProblems({ ...EMPTY_LAYER, filed: [filed('bar')] })).toEqual([
      "the layer files bar, a seed fragment's id",
    ]);
  });

  it('leaves out a filed meter the band can’t read yet, so the composer never meets one', () => {
    const layer = { ...EMPTY_LAYER, filed: [filed('composer 2026-10-18T21:04:00Z')] };
    expect(repositoryLayerProblems(layer)).toEqual([]);
    const found = METER_REPOSITORY.query(stylePoint(OFF), layer);
    expect(found.map((f) => f.id)).toEqual(
      METER_REPOSITORY.query(stylePoint(OFF)).map((f) => f.id),
    );
  });

  it('writes its filed fragments as fragment files, which read back as filed', () => {
    const layer = {
      ...EMPTY_LAYER,
      filed: [filed('composer 2026-10-18T21:04:00Z'), filed('composer 2026-10-18T21:04:00Z!')],
    };
    const files = filedFiles(layer);
    expect(files.map((f) => f.name)).toEqual([
      'composer-2026-10-18T21-04-00Z.md',
      'composer-2026-10-18T21-04-00Z-2.md',
    ]);
    // (with where its one block sits in the file, which cells' reader gives since v0.7.0: literate cells, cells decision 051)
    for (const [i, file] of files.entries())
      expect(readFragment(file.text)).toEqual({ ...layer.filed[i], layout: expect.any(Object) });
  });
});
