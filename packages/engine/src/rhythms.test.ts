import { METERS, type MeterName, stepsOf } from '@jambot/theory';
import { RHYTHM_FRAGMENTS } from './library.ts';
import { cachedFit, unionOf } from '@yggi/cells/repository';
import { resolveSeed } from '@yggi/cells/library';
import { describe, expect, it } from 'vitest';
import { type BandBar, type BandCarried, band } from './band.ts';
import { CLAVES_NOTE, DRUM_NOTES, TOM_NOTES } from './drums.ts';
import { DRUM_ORDER, clockOf } from './events.ts';
import { heardDrums } from './muse-groove.ts';
import { GROOVE_TAG } from './plan.ts';
import {
  BENCH,
  BENCH_FRAGMENT,
  EMPTY_LAYER,
  HASH,
  type LearnedLayer,
  layerBytes,
  storedLayer,
} from './layer.ts';
import { stylePoint } from './meter-query.ts';
import { METER_REPOSITORY, presetSwing } from './repository.ts';
import { type GrooveFiling, composedRhythm, isOwnLine } from './rhythm-query.ts';
import {
  RHYTHM_BENCHES,
  RHYTHM_REPOSITORY,
  benchText,
  cellsFit,
  collides,
  grooveLines,
  heldRhythms,
  readRhythm,
  rebuiltLayer,
  rhythmRepository,
} from './rhythms.ts';
import { pullOf } from './novelty.ts';
import { PROTOTYPE_PRESETS, holding } from './style.ts';
import { holdingSwing } from './swing.ts';
import {
  LOOKAHEAD,
  type TransportCarried,
  type TransportEnv,
  forecast,
  transport,
} from './transport.ts';
import { presetMode } from './mode-repository.ts';

const FUNK = PROTOTYPE_PRESETS.find((p) => p.name === 'Funk')!;

/** A preset held at entropy 0.3, 32 bars at a seed, the meter the repository's (as the app plays), with the rhythm or without (main). */
function run(
  preset: (typeof PROTOTYPE_PRESETS)[number],
  seed: number,
  rhythms: boolean,
  layer?: LearnedLayer,
  learned?: (carried: BandCarried) => void,
): BandBar[] {
  let carried: BandCarried = band.initial;
  return Array.from({ length: 32 }, (_, bar) => {
    const out = band.advance(
      {
        seed,
        bar,
        style: { ...preset.style, entropy: 0.3 },
        swing: presetSwing(preset)!,
        wish: { tonic: null, mode: presetMode(preset)!, melodic: null },
        offer: null,
        repository: METER_REPOSITORY,
        ...(rhythms ? { rhythms: RHYTHM_REPOSITORY } : {}),
        ...(layer ? { layer } : {}),
      },
      carried,
      null,
    );
    carried = out.carried;
    learned?.(carried);
    return out.output;
  });
}

const drums = (bar: BandBar) => bar.written.filter((w) => w.part === 'drums');
const keyOf = (w: { step: number; note: number }) => w.step * 128 + w.note;
const mean = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const r2 = (x: number) => Math.round(x * 100) / 100;

/** Each preset's 2 seeds of 32 bars, on main and with the rhythm, bar beside bar. */
const PAIRS = PROTOTYPE_PRESETS.map((preset) => ({
  preset: preset.name,
  bars: [0, 1].flatMap((seed) => {
    const [main, built] = [run(preset, seed, false), run(preset, seed, true)];
    return main.map((bar, i) => ({ main: bar, built: built[i]! }));
  }),
}));

describe("cells' rhythms, as the composer asks them (#397)", () => {
  it('reads every rhythm under 4/4 played straight: the drum bars, a line a role, the claves 5 strokes a lap on their own sound, General MIDI’s 75 (cells v0.7.0)', () => {
    const read = heldRhythms()
      .filter((f) => f.id !== 'electro_swing_drums')
      .map((f) => ({
        id: f.id,
        ...readRhythm(f.text, METERS['4/4'])!,
      }));
    // (a clave by its name; every other a drum bar, cells v0.24.0's ride shuffle and quiet pulse among them)
    const isClave = (id: string) => /clave|cinquillo/.test(id);
    const drumBars = read.filter((r) => !isClave(r.id));
    expect(drumBars.length).toBeGreaterThan(0);
    for (const r of drumBars) expect(r.hits.length, r.id).toBeGreaterThan(0);
    // (every role among them: Salsa drums' tumbao the ostinato and its son clave the clave, #651)
    expect(new Set(drumBars.flatMap((r) => r.hits.map((h) => h.role)))).toEqual(
      new Set(DRUM_ORDER),
    );
    for (const r of read.filter((x) => isClave(x.id))) {
      expect(
        r.hits.map((h) => [h.role, h.note]),
        r.id,
      ).toEqual(Array(5).fill(['clave', CLAVES_NOTE]));
      // (a clave of one bar says so in its id, but the cinquillo, one bar by nature, cells v0.19.0)
      expect(r.bars, r.id).toBe(r.id.endsWith('_one_bar') || r.id === 'cinquillo' ? 1 : 2);
    }
  });

  // (#508, the owner's ruling: a line whose name is no role takes the role of the sound it strikes, as the Muse hears a player)
  it('reads Electro swing drums by the sounds its lines strike: the clap the backbeat, the hats and the ticks the hat, and the snare’s ghost on a line of its own, a ghost (cells v0.29.0, yggi/cells#717)', () => {
    const read = readRhythm(
      RHYTHM_FRAGMENTS.find((f) => f.id === 'electro_swing_drums')!.text,
      METERS['4/4'],
    )!;
    const byLine = (line: string) => [
      ...new Set(
        read.hits.filter((h) => (h.line ?? h.role) === line).map((h) => `${h.role} ${h.note}`),
      ),
    ];
    expect(byLine('kick')).toEqual(['kick 36']);
    expect(byLine('clap')).toEqual(['backbeat 39']);
    expect(byLine('hats')).toEqual(['hat 46']);
    expect(byLine('ticks')).toEqual(['hat 42']);
    expect(byLine('ghosts')).toEqual(['ghost 38']);
    expect(read.hits.filter((h) => h.note === DRUM_NOTES.clap).map((h) => h.step)).toEqual([4, 12]);
    // (a line named by a role keeps it, and carries no name of its own)
    expect(read.hits.filter((h) => h.role === 'kick').every((h) => h.line === undefined)).toBe(
      true,
    );
  });

  it('finds none it can’t read under the section’s meter, though cells fits it: a hit between the bar’s sixteenths (yggi/cells#360)', () => {
    const synthPop = PROTOTYPE_PRESETS[0]!;
    const bench = { meter: METERS['4/4'], meterFragment: 'bar' };
    const all = rhythmRepository(RHYTHM_FRAGMENTS, () => true);
    const found = all.query(stylePoint(synthPop.style), bench)[0]!.id;
    const unreadable = rhythmRepository(
      RHYTHM_FRAGMENTS,
      () => true,
      (text, meter) =>
        text === grooveLines(RHYTHM_FRAGMENTS.find((f) => f.id === found)!.text)
          ? null
          : readRhythm(text, meter),
    );
    const ids = unreadable.query(stylePoint(synthPop.style), bench).map((f) => f.id);
    expect(ids.length).toBeGreaterThan(0);
    expect(ids).not.toContain(found);
  });

  it('holds every rhythm of cells’ seed, 33 of 33, and none whose line strikes a sound outside the kit', () => {
    expect(heldRhythms().map((f) => f.id)).toEqual(RHYTHM_FRAGMENTS.map((f) => f.id));
    expect(RHYTHM_FRAGMENTS).toHaveLength(33);
    const crash = {
      ...RHYTHM_FRAGMENTS[0]!,
      id: 'crash',
      text: '&kick step=4n &bd ~ ~ ~\n&boom step=4n &cr ~ ~ ~\n&groove [&kick, &boom]',
    };
    expect(heldRhythms([crash])).toEqual([]);
    expect(
      heldRhythms([{ ...crash, text: crash.text.replace('&cr', '&cp') }]).map((f) => f.id),
    ).toEqual(['crash']);
  });

  it('reads Salsa’s tumbao, which writes `role=ostinato` and strikes the toms alone, as an ostinato, beside its clave and its cáscara (#651, yggi/cells#717)', () => {
    const salsa = RHYTHM_FRAGMENTS.find((f) => f.id === 'salsa_drums')!;
    // (cells v0.26.0: the line writes its role)
    expect(salsa.text).toMatch(/^&tumbao role=ostinato step=8n /m);
    const read = readRhythm(salsa.text, METERS['4/4'])!;
    const { lowTom, midTom, highTom } = TOM_NOTES;
    const at = (role: string) =>
      read.hits.filter((h) => h.role === role).map((h) => `${h.step}:${h.note}`);
    expect(read.bars).toBe(2);
    expect(new Set(read.hits.map((h) => h.role))).toEqual(new Set(['clave', 'ostinato', 'hat']));
    expect(at('ostinato')).toEqual(
      [0, 16].flatMap((bar) =>
        [midTom, midTom, highTom, midTom, midTom, midTom, lowTom, lowTom].map(
          (note, i) => `${bar + 2 * i}:${note}`,
        ),
      ),
    );
    expect(at('hat')).toEqual([0, 4, 8, 12, 16, 20, 24, 28].map((s) => `${s}:${DRUM_NOTES.ride}`));
    // It is a drum bar, not a line of its own as a clave is: a section can take it.
    expect(isOwnLine(read)).toBe(false);
  });

  it('holds cells v0.25.0’s aksak and twelve-eight drums (yggi/cells#707), and finds each first at its point under its own meter: the aksak’s in 7/8, the twelve-eight’s in 12/8, its hat on the ride', () => {
    const held = heldRhythms().map((f) => f.id);
    const at = (id: string, name: MeterName) => {
      const fragment = RHYTHM_FRAGMENTS.find((f) => f.id === id)!;
      const { point } = fragment.association[0]!;
      const found = RHYTHM_REPOSITORY.query(
        { mood: 0.5, ...point },
        { meter: METERS[name] },
        EMPTY_LAYER,
      );
      return { fragment, found, read: readRhythm(fragment.text, METERS[name])! };
    };
    for (const [id, name] of [
      ['aksak_drums', '7/8'],
      ['twelve_eight_drums', '12/8'],
    ] as const) {
      expect(held, id).toContain(id);
      const { found, read } = at(id, name);
      expect(found[0]?.id, `${id} in ${name}`).toBe(id);
      expect(read.hits.length, `${id} in ${name}`).toBeGreaterThan(0);
    }
    // (the twelve-eight’s `&hat` strikes the ride, as Swing jazz drums’ does)
    const twelve = at('twelve_eight_drums', '12/8').read;
    expect(new Set(twelve.hits.filter((h) => h.role === 'hat').map((h) => h.note))).toEqual(
      new Set([DRUM_NOTES.ride]),
    );
  });

  it('finds each preset’s own drum bar at its point, under the meter its sections choose, and the clave near Funk and Bossa nova', () => {
    const found = PROTOTYPE_PRESETS.map((preset) => {
      const meter = METER_REPOSITORY.query(stylePoint(preset.style))[0]!.id;
      const bench = { meter: METER_REPOSITORY.fragments.get(meter)!.meter, meterFragment: meter };
      return [preset.name, composedRhythm(RHYTHM_REPOSITORY, preset.style, bench, null)];
    });
    expect(Object.fromEntries(found)).toEqual({
      'Synth-pop': { rhythmFragment: 'synth_pop_drums' },
      Techno: { rhythmFragment: 'techno_drums' },
      'Deep house': { rhythmFragment: 'deep_house_drums' },
      Ambient: { rhythmFragment: 'ambient_drums' },
      'Lo-fi hip hop': { rhythmFragment: 'lo_fi_hip_hop_drums' },
      Funk: { rhythmFragment: 'funk_drums', claveFragment: 'rumba_clave_3_2' },
      'Bossa nova': {
        rhythmFragment: 'bossa_nova_drums',
        claveFragment: 'bossa_nova_clave_one_bar',
      },
      'Swing jazz': { rhythmFragment: 'swing_jazz_drums' },
    });
  });

  // (cells v0.12.0's Spooky drums fits every meter but 7/8: within reach, it is taken where the drummer invented; the
  // owner's ruling at the pin, #513: repository first)
  // (under 7/8, the one seed of v0.15.0 that fits is Ghost drums, placed near Spooky: yggi/cells#409)
  // (cells v0.23.0's Happy hardcore and Acid drums fit every meter too, placed near Synth-pop, Deep house and Techno:
  // yggi/cells#572)
  it('under every meter but the 4/4s, at every preset’s point, takes a drum bar that fits it where one is within reach, else misses and the drummer invents', () => {
    const NEAR: Readonly<Record<string, string>> = {
      'Synth-pop': 'happy_hardcore_drums',
      Techno: 'acid_drums',
      'Deep house': 'happy_hardcore_drums',
      'Lo-fi hip hop': 'spooky_drums',
      'Swing jazz': 'spooky_drums',
    };
    const GHOST: Readonly<Record<string, string>> = {
      ...NEAR,
      'Lo-fi hip hop': 'ghost_drums',
      'Swing jazz': 'ghost_drums',
    };
    // (cells v0.24.0's grooves, yggi/cells#675 and #679: Waltz drums, near Ambient, fit 3/4, 6/8 and 12/8; March
    // drums, nearer Techno than Acid drums, fit 12/8; the quiet pulse, nearer Lo-fi hip hop than Ghost drums, fits 7/8;
    // cells v0.26.0's twelve-eight drums weigh 1, not 0.25, yggi/cells#706, so Bossa nova's 12/8 is within their reach)
    const NEW: Readonly<Partial<Record<MeterName, Readonly<Record<string, string>>>>> = {
      '3/4': { Ambient: 'waltz_drums' },
      '6/8': { Ambient: 'waltz_drums' },
      '12/8': { Ambient: 'waltz_drums', Techno: 'march_drums', 'Bossa nova': 'twelve_eight_drums' },
      '7/8': { 'Lo-fi hip hop': 'quiet_pulse' },
    };
    for (const name of ['3/4', '6/8', '12/8', '5/4', '7/8', '10/8'] as MeterName[])
      for (const p of PROTOTYPE_PRESETS) {
        const taken = NEW[name]?.[p.name] ?? (name === '7/8' ? GHOST : NEAR)[p.name];
        expect(
          composedRhythm(RHYTHM_REPOSITORY, p.style, { meter: METERS[name] }, null),
          `${name} ${p.name}`,
        ).toEqual(taken ? { rhythmFragment: taken } : {});
      }
  });
});

describe('a fragment layered beside the rhythm chosen (#397, #430)', () => {
  // (so a layering's fit is the workbench's, compiled once, not the union's with every rhythm chosen: the warm-up's
  // most compiles, until cells v0.23.0's drum bars that fit every meter made them its third)
  it('fits the union where it fits the workbench, every seed rhythm beside every other it layers with, on every bench', () => {
    const fit = cachedFit(resolveSeed, 4096);
    const held = heldRhythms();
    const benches = [
      ...new Set(RHYTHM_BENCHES.map(benchText).filter((t): t is string => t !== null)),
    ];
    // (cells v0.24.0's seven the drummer holds, yggi/cells#675 and #679, v0.25.0's two, yggi/cells#707, and v0.29.0's
    // breathing drums, yggi/cells#799)
    const added = ['ride_shuffle', 'shanty_drums', 'chip_drums', 'quiet_pulse'].concat([
      'waltz_drums',
      'march_drums',
      'trip_hop_drums',
      'aksak_drums',
      'twelve_eight_drums',
      'breathing_drums',
    ]);
    let pairs = 0;
    let before = 0;
    for (const workbench of benches)
      for (const chosen of held) {
        if (!fit(chosen.text, workbench).fits) continue;
        const withIt = unionOf(chosen.text, workbench).text;
        for (const other of held) {
          // (the band's fast check is cells' union's, on every pair)
          expect(collides(other.text, withIt), `${chosen.id} + ${other.id}`).toBe(
            unionOf(other.text, withIt).renamed.size > 0,
          );
          if (other.text === chosen.text || collides(other.text, withIt)) continue;
          pairs++;
          if (!added.includes(chosen.id) && !added.includes(other.id)) before++;
          expect(fit(other.text, withIt).fits, `${chosen.id} + ${other.id}`).toBe(
            fit(other.text, workbench).fits,
          );
        }
      }
    // (1,632 over the 22 rhythms held at cells v0.23.0, as there; with cells v0.24.0's seven, 2,322; with v0.25.0's two, 2,436;
    // and on the four benches of 2/4 and 2/2 the band plays since #652, on top of v0.25.0's, 2,088 and 3,108; the breathing
    // drums add 96; since cells v0.30.0 one bench fewer, Ambient's leaning 4/4, which is the plain bar's: 2,088 and 3,204
    // before)
    expect([before, pairs]).toEqual([1896, 2910]);
  });
});

describe('the band with the rhythm against main: 8 presets held × 2 seeds × 32 bars (#397)', () => {
  it('plays every other part as main does, note for note and velocity for velocity', () => {
    for (const { preset, bars } of PAIRS)
      for (const { main, built } of bars)
        expect(
          built.dough.filter((d) => d.part !== 'drums'),
          `${preset} ${main.bar}`,
        ).toEqual(main.dough.filter((d) => d.part !== 'drums'));
  });

  it('keeps the drummer’s hits per role by section type within 0.2 of main’s, and its fills exactly', () => {
    for (const { preset, bars } of PAIRS) {
      const types = [...new Set(bars.map((b) => b.main.plan.section.type))];
      for (const type of types)
        for (const role of DRUM_ORDER.filter((r) => r !== 'clave')) {
          const of = bars.filter((b) => b.main.plan.section.type === type);
          const count = (bar: BandBar) => drums(bar).filter((w) => w.role === role).length;
          const apart = Math.abs(
            mean(of.map((b) => count(b.built))) - mean(of.map((b) => count(b.main))),
          );
          expect(apart, `${preset} ${type} ${role}`).toBeLessThan(0.2);
        }
      const fills = (pick: 'main' | 'built') =>
        bars.map((b) => drums(b[pick]).some((w) => w.role === 'fill'));
      expect(fills('built'), preset).toEqual(fills('main'));
    }
  });

  it('moves this many of the drummer’s hits a bar to the fragment’s steps, and adds the clave’s line at Funk and Bossa nova', () => {
    const measured = PAIRS.map(({ preset, bars }) => {
      const each = bars.map(({ main, built }) => {
        const [a, b] = [drums(main), drums(built).filter((w) => w.role !== 'clave')];
        const there = new Set(b.map(keyOf));
        const shared = a.filter((w) => there.has(keyOf(w))).length;
        return {
          overlap: shared / new Set([...a.map(keyOf), ...b.map(keyOf)]).size || 1,
          moved: a.length - shared,
          hits: a.length,
          clave: drums(built).length - b.length,
        };
      });
      return [
        preset,
        r2(mean(each.map((e) => e.overlap))),
        r2(mean(each.map((e) => e.moved))),
        r2(mean(each.map((e) => e.hits))),
        r2(mean(each.map((e) => e.clave))),
      ];
    });
    // [preset, overlap with main's bar, main's hits a bar on other steps, main's hits a bar, clave strokes a bar]
    // (every stroke of the clave's lap: on its own sound, none falls to a rim on its step)
    expect(measured).toEqual([
      // (each preset's song form since #655: Ambient's, a groove and its breakdown, has no drop, so its drummer plays
      // fewer hits a bar; and since the drummer fills with cells' fills, #643, main's bars that fill hold the found
      // fill's hits, where they held the drummer's snare run: Techno 18.53, Ambient 0.84 and 1.7, Lo-fi hip hop 8.38,
      // Bossa nova 14.52 and Swing jazz 0.79 and 12.73 before)
      ['Synth-pop', 0.76, 1.56, 12.36, 0],
      ['Techno', 0.83, 1.52, 18.72, 0],
      ['Deep house', 0.8, 1.52, 10.81, 0],
      ['Ambient', 0.85, 0.31, 1.84, 0],
      ['Lo-fi hip hop', 0.67, 2.36, 8.36, 0],
      ['Funk', 0.65, 5.25, 24.55, 2.5],
      // (Bossa nova 0.64, 3.31 and 14.08, and Swing jazz 0.78 and 12.66, before cells v0.30.0, whose jazz solos play
      // 0.05 hotter; Swing jazz 0.78, 1.44 and 12.66 before a ghost kept to the 8ths under swung 8ths, #345)
      ['Bossa nova', 0.66, 3.16, 14.5, 5],
      ['Swing jazz', 0.84, 0.92, 11.19, 0],
    ]);
  });
});

describe('the rhythm and the learned layer (#397, #398)', () => {
  it('asks with the layer the band carries, plays what it plays with none, and learns the rhythm, the clave and the meter kept as used together', () => {
    const funk = PROTOTYPE_PRESETS.find((p) => p.name === 'Funk')!;
    let layer: LearnedLayer | null = null;
    const bars = run(funk, 1, true, EMPTY_LAYER, (carried) => {
      layer = carried.plans.layer;
    });
    expect(bars.map((b) => b.dough)).toEqual(run(funk, 1, true).map((b) => b.dough));
    const learned = layer! as LearnedLayer;
    expect(new Set(learned.points.map((p) => p.id))).toEqual(
      new Set(['funk_meter', 'funk_drums', 'rumba_clave_3_2']),
    );
    expect(
      learned.points.filter((p) => p.id === 'rumba_clave_3_2').every((p) => p.facet === 'rhythm'),
    ).toBe(true);
    // 4 sections played, and the fifth decided a bar ahead: each the rhythm and the clave kept together, and each with the meter (#401)
    expect(learned.together).toEqual([
      { ids: ['funk_meter', 'funk_drums'], count: 5 },
      { ids: ['funk_meter', 'rumba_clave_3_2'], count: 5 },
      { ids: ['funk_drums', 'rumba_clave_3_2'], count: 5 },
    ]);
  });
});

describe('the pull of a group the composer keeps, from its place on the ladder (#389)', () => {
  // Between Funk's point and Synth-pop's, the point where another drum bar is nearer than Funk's by 0.01: half what a
  // group known together pulls at entropy 0 (pull 0.2 × cells' reach 0.1), and more than nothing pulls at 1. (A clave
  // nearer doesn't count: it is never a section's rhythm, #428.)
  const FUNK = PROTOTYPE_PRESETS.find((p) => p.name === 'Funk')!.style;
  const POP = PROTOTYPE_PRESETS[0]!.style;
  const bench = { meter: METERS['4/4'] };
  const at = (t: number) =>
    Object.fromEntries(
      (['sync', 'harm', 'artic', 'mood'] as const).map((axis) => [
        axis,
        FUNK[axis] + (POP[axis] - FUNK[axis]) * t,
      ]),
    ) as Pick<typeof FUNK, 'sync' | 'harm' | 'artic' | 'mood'>;
  const drumBars = (t: number) =>
    RHYTHM_REPOSITORY.query(stylePoint(at(t)), bench).filter(
      (f) => !isOwnLine(RHYTHM_REPOSITORY.read(f.id, bench.meter)!),
    );
  /** How much nearer the nearest other drum bar lies than Funk's. */
  const lead = (t: number) => {
    const found = drumBars(t);
    const funk = found.find((f) => f.id === 'funk_drums')!.distance;
    return funk - found.find((f) => f.id !== 'funk_drums')!.distance;
  };
  let [low, high] = [0, 1];
  for (let i = 0; i < 40; i++) {
    const mid = (low + high) / 2;
    if (lead(mid) < 0.01) low = mid;
    else high = mid;
  }
  const style = at(high);
  const [rival] = drumBars(high);
  // Funk's drum bar and the 4/4 meter fragment, known together (cells' 10 uses)
  const layer: LearnedLayer = {
    ...EMPTY_LAYER,
    together: [{ ids: ['bar', 'funk_drums'], count: 10 }],
  };
  const taken = (entropy: number) =>
    composedRhythm(RHYTHM_REPOSITORY, style, bench, null, layer, ['bar'], [], pullOf(entropy))
      .rhythmFragment;

  it('keeps the group at entropy 0 (repeat), and follows the style at entropy 1 (fetch far): the nearest by style alone', () => {
    expect(lead(high)).toBeCloseTo(0.01, 6);
    expect(rival!.id).not.toBe('funk_drums');
    expect(taken(0)).toBe('funk_drums');
    expect(taken(1)).toBe(rival!.id);
  });
});

describe('the rhythm repository warmed ahead (#397, review of #407)', () => {
  it('tests every fit a section can ask for while it warms, a step at a time, and none after', () => {
    let fits = 0;
    const fit = cellsFit();
    const repository = rhythmRepository(undefined, (fragment, workbench) => {
      fits++;
      return fit(fragment, workbench);
    });
    // (a bench for each of cells' 12 meter fragments, all the band's since #652 (13 before cells v0.30.0, whose Ambient
    // 4/4 is the plain bar's), and one for each named meter)
    expect(RHYTHM_BENCHES.length).toBe(12 + Object.keys(METERS).length);
    const steps = [...repository.warm!(RHYTHM_BENCHES)].length;
    const warmed = fits;
    // (how many there are follows from cells' library, its drum bars' variations among them, which the composer's ladder
    // asks for, #442: what matters is that warming tests them, and nothing after does, yggi/music-commons#37)
    expect(warmed).toBeGreaterThan(0);
    expect(steps).toBeGreaterThanOrEqual(warmed);
    // Every preset's point and a spread of others, on every bench, a clave playing or none, with a layer and without.
    const styles = [
      ...PROTOTYPE_PRESETS.map((p) => p.style),
      ...Array.from({ length: 50 }, (_, i) => ({
        sync: (i * 0.618) % 1,
        harm: (i * 0.414) % 1,
        artic: (i * 0.732) % 1,
        mood: (i * 0.236) % 1,
      })),
    ];
    for (const style of styles)
      for (const bench of RHYTHM_BENCHES) {
        const found = composedRhythm(repository, style, bench, null);
        composedRhythm(repository, style, bench, found, EMPTY_LAYER);
        for (const id of [found.rhythmFragment, found.claveFragment])
          if (id) repository.read(id, bench.meter);
      }
    expect(fits).toBe(warmed);
  });

  it('leaves a song no fit to test in its first section once the forecast from its start has run (#408)', () => {
    // The player keeps that forecast while stopped, at load and at every control moved, so a song starts warm.
    for (const preset of PROTOTYPE_PRESETS) {
      let fits = 0;
      const fit = cellsFit();
      const rhythms = rhythmRepository(undefined, (fragment, workbench) => {
        fits++;
        return fit(fragment, workbench);
      });
      const env: TransportEnv = {
        seed: 0,
        start: 1,
        track: holding({ ...preset.style, entropy: 0.3 }),
        swing: holdingSwing(presetSwing(preset)!),
        wish: { tonic: null, mode: presetMode(preset)!, melodic: null },
        repository: METER_REPOSITORY,
        rhythms,
        layer: EMPTY_LAYER,
      };
      forecast(env, null, 48);
      const forecast48 = fits;
      expect([preset.name, forecast48 > 0]).toEqual([preset.name, true]);
      let carried: TransportCarried | null = transport.initial;
      for (let now = env.start - 0.1; (carried?.nextBar ?? 0) < 8; now += 0.1)
        carried = transport.advance(env, carried, { now, until: now + LOOKAHEAD }).carried;
      expect([preset.name, fits]).toEqual([preset.name, forecast48]);
    }
  });
});

describe('a groove filed, warmed ahead (#412)', () => {
  it('warms the grooves a layer filed on every bench, so no section near one tests a fit or reads afresh, and a second warming takes no step', () => {
    let fits = 0;
    let reads = 0;
    const fit = cellsFit();
    const repository = rhythmRepository(
      undefined,
      (fragment, workbench) => {
        fits++;
        return fit(fragment, workbench);
      },
      (text, meter) => {
        reads++;
        return readRhythm(text, meter);
      },
    );
    for (const step of repository.warm!(RHYTHM_BENCHES)) void step;
    // The drummer's groove, filed where the second section is planned in 5/4, where no rhythm of cells' fits (as muse-files.test.ts).
    const style = { ...FUNK.style, entropy: 0.3 };
    let carried: BandCarried = band.initial;
    for (let bar = 0; bar < 8; bar++)
      carried = band.advance(
        {
          seed: 1,
          bar,
          style,
          swing: presetSwing(FUNK)!,
          wish: { tonic: null, mode: presetMode(FUNK)!, melodic: null },
          offer: null,
          repository: METER_REPOSITORY,
          rhythms: repository,
          meter: METERS['5/4'],
          layer: EMPTY_LAYER,
        },
        carried,
        null,
      ).carried;
    const layer = carried.plans.layer!;
    expect(layer.filed.map((f) => f.fragment.id)).toEqual(['drummer song 1, bar 0']);
    const steps = [...repository.warm!(RHYTHM_BENCHES, layer)].length;
    expect(steps).toBeGreaterThan(0);
    const warmed = [fits, reads];
    // The filing's point and points around it, within the miss distance, on every bench, a clave playing or none.
    const point = stylePoint(style);
    const near = Array.from({ length: 20 }, (_, i) => ({
      sync: point.sync! + ((i % 5) - 2) * 0.05,
      harm: point.harm! + (((i * 3) % 5) - 2) * 0.05,
      artic: point.bite!,
      mood: point.mood! + ((i % 4) - 1.5) * 0.04,
    }));
    for (const at of near)
      for (const bench of RHYTHM_BENCHES) {
        const found = composedRhythm(repository, at, bench, null, layer);
        composedRhythm(repository, at, bench, found, layer);
        for (const id of [found.rhythmFragment, found.claveFragment])
          if (id) repository.read(id, bench.meter, layer);
      }
    expect([fits, reads]).toEqual(warmed);
    expect([...repository.warm!(RHYTHM_BENCHES, layer)].length).toBe(0);
  });
});

describe('a groove the layer’s cap dropped (#424)', () => {
  it('learns no use of a groove the layer no longer holds, where cells would refuse it', () => {
    const repository = rhythmRepository();
    const hits = [0, 4, 8, 12].map((step) => ({
      role: step % 8 === 0 ? 'kick' : 'backbeat',
      note: step % 8 === 0 ? DRUM_NOTES.kick : DRUM_NOTES.snare,
      step,
      velocity: 100,
    }));
    const point = { energy: 0.5 };
    const filed = repository.file!(EMPTY_LAYER, {
      hits,
      bench: { meter: METERS['4/4'] },
      point,
      source: 'drummer',
      created: 'song 1, bar 0',
      tags: ['groove'],
    });
    const dropped = { ...filed.layer, filed: [] };
    expect(repository.used!(dropped, [filed.id], point, ['4/4', filed.id])).toEqual(
      repository.used!(dropped, [], point, ['4/4']),
    );
    // (and one it holds is learned as used)
    expect(repository.used!(filed.layer, [filed.id], point)).not.toEqual(filed.layer);
  });
});

describe('a groove variation kept by reference (#553)', () => {
  const FOUR = { meter: METERS['4/4'], meterFragment: 'bar' };
  const AT = { sync: 0.5, harm: 0.5, bite: 0.5, mood: 0.5 };
  const filing = (hits: GrooveFiling['hits'], varies?: string, by?: string): GrooveFiling => ({
    hits,
    bench: FOUR,
    point: AT,
    source: varies === undefined ? 'Ada' : 'composer',
    created: 'song 1, bar 0',
    tags: ['groove'],
    ...(varies === undefined ? {} : { varies }),
    ...(by === undefined ? {} : { by }),
  });
  /** Each distinct variation of a seed rhythm on 4/4 that 64 draws reach, filed as the composer files it. */
  const variedFiled = (id: string) => {
    const seen = new Map<string, LearnedLayer>();
    for (let i = 0; i < 64; i++) {
      const v = RHYTHM_REPOSITORY.vary!(id, FOUR, (i + 0.5) / 64);
      if (v === null || seen.has(v.by)) continue;
      seen.set(v.by, RHYTHM_REPOSITORY.file!(EMPTY_LAYER, filing(v.hits, id, v.by)).layer);
    }
    return seen;
  };

  it('keeps the bench it was made on, leaves its text out where its source is held, and rebuilds every variation of every seed rhythm the composer varies in 4/4 to the text it filed, hash and all', () => {
    let count = 0;
    for (const seed of heldRhythms()) {
      for (const [by, layer] of variedFiled(seed.id)) {
        const [file] = layer.filed;
        expect(file!.meta).toMatchObject({
          varies: seed.id,
          by,
          [BENCH]: '4/4',
          [BENCH_FRAGMENT]: 'bar',
        });
        const stored = storedLayer(layer);
        expect(stored.filed[0]!.fragment.text, `${seed.id} ${by}`).toBe('');
        // (`e3:` since cells v0.31.0, yggi/cells decision 106)
        expect(stored.filed[0]!.meta[HASH]).toMatch(/^e3:[0-9a-f]{16}$/);
        expect(rebuiltLayer(stored), `${seed.id} ${by}`).toEqual({ layer, dropped: [] });
        count++;
      }
    }
    expect(count).toBeGreaterThan(100);
  });

  it('rebuilds a variation kept before cells v0.31.0 by the hash recorded then, `e2:`: Techno’s `rotate &hat`', () => {
    // (every one of the 566 variations of the seed rhythms in 4/4 kept at cells v0.30.0 loads at v0.31.0 with no
    // warning, where `fragmentHash`'s `e3:` alone would drop all 566: yggi/cells decision 106)
    const layer = variedFiled('techno_drums').get('rotate &hat')!;
    const stored = storedLayer(layer);
    const kept = (hash: string) => ({
      ...stored,
      filed: [{ ...stored.filed[0]!, meta: { ...stored.filed[0]!.meta, [HASH]: hash } }],
    });
    expect(rebuiltLayer(kept('e2:16cdb18f71a6d374'))).toEqual({ layer, dropped: [] });
    expect(rebuiltLayer(kept('e2:16cdb18f71a6d375')).dropped).toHaveLength(1);
  });

  it('weighs a layer as it is kept: a variation by reference, its source held, some 440 bytes lighter than written out', () => {
    const layer = [...variedFiled('techno_drums').values()][0]!;
    // (the layer's JSON is ASCII, a byte a character)
    const written = JSON.stringify(layer).length;
    expect(layerBytes(layer)).toBe(JSON.stringify(storedLayer(layer)).length);
    expect(written - layerBytes(layer)).toBeGreaterThan(200);
  });

  it('keeps the text of a variation whose source the layer no longer holds, so no reference dangles', () => {
    const groove = RHYTHM_REPOSITORY.file!(
      EMPTY_LAYER,
      filing(
        readRhythm(heldRhythms()[0]!.text, METERS['4/4'])!.hits.map((h) => ({
          ...h,
          velocity: h.velocity - 1,
        })),
      ),
    ).layer;
    const own = groove.filed[0]!.fragment.id;
    const v = RHYTHM_REPOSITORY.vary!(own, FOUR, 0.5, groove)!;
    const both = RHYTHM_REPOSITORY.file!(groove, filing(v.hits, own, v.by)).layer;
    expect(storedLayer(both).filed.map((f) => f.fragment.text === '')).toEqual([false, true]);
    const alone = { ...both, filed: both.filed.slice(1) };
    expect(storedLayer(alone)).toBe(alone);
    // (and a variation of a variation rebuilds in order, each from the one before it)
    expect(rebuiltLayer(storedLayer(both))).toEqual({ layer: both, dropped: [] });
  });

  it('is shown firing: a reference whose rebuild hashes otherwise, or whose source is gone, is dropped and named, never played otherwise', () => {
    const layer = [...variedFiled('techno_drums').values()][0]!;
    const stored = storedLayer(layer);
    const file = stored.filed[0]!;
    const moved = { ...stored, filed: [{ ...file, meta: { ...file.meta, by: 'drop &hat 99' } }] };
    expect(rebuiltLayer(moved)).toEqual({
      layer: { ...stored, filed: [] },
      dropped: [file.fragment.id],
    });
    const lost = {
      ...stored,
      filed: [{ ...file, meta: { ...file.meta, varies: 'no_such_drums' } }],
    };
    expect(rebuiltLayer(lost).dropped).toEqual([file.fragment.id]);
    const wrong = {
      ...stored,
      filed: [{ ...file, meta: { ...file.meta, [HASH]: 'e1:0000000000000000' } }],
    };
    expect(rebuiltLayer(wrong).dropped).toEqual([file.fragment.id]);
  });
});

describe('the breathing drums, a groove that takes a built-in fill (#740)', () => {
  const FOUR = METERS['4/4'];
  const breathing = RHYTHM_FRAGMENTS.find((f) => f.id === 'breathing_drums')!;

  it('plays its hats at `metric_accent`’s levels, none where a level is 0, none at a hat’s own velocity (#740)', () => {
    expect(breathing.text).toMatch(/^&hatLevel from metric_accent\(/m);
    const levels = /^&hatLevel map=amp step=16n (.*)$/m
      .exec(grooveLines(breathing.text))![1]!
      .split(' ')
      .map(Number);
    expect(levels).toHaveLength(16);
    const hats = RHYTHM_REPOSITORY.read('breathing_drums', FOUR)!.hits.filter(
      (h) => h.role === 'hat',
    );
    // (cells' MIDI out strikes a level at 127·√level)
    expect(hats.map((h) => [h.step, h.velocity])).toEqual(
      levels.flatMap((level, step) =>
        level === 0 ? [] : [[step, Math.round(127 * Math.sqrt(level))]],
      ),
    );
    expect(hats.every((h) => h.velocity < 127)).toBe(true);
    expect(new Set(hats.map((h) => h.velocity)).size).toBeGreaterThan(1);
  });

  it('is known when a player plays it: the bar heard files as a use of the breathing drums, not a groove of its own (#740)', () => {
    const played = RHYTHM_REPOSITORY.read('breathing_drums', FOUR)!;
    const clock = clockOf([{ bar: 0, meter: FOUR }]);
    const heard = played.hits.map((h) => ({
      note: h.note,
      velocity: h.velocity,
      source: 'Ada',
      position: stepsOf(FOUR) + h.step,
      end: null,
    }));
    const [bar] = heardDrums(heard, 1, FOUR, clock);
    expect(bar!.hits).toEqual(played.hits);
    const { point } = breathing.association[0]!;
    const filed = RHYTHM_REPOSITORY.file!(EMPTY_LAYER, {
      hits: bar!.hits,
      bench: { meter: FOUR },
      point: { mood: 0.5, ...point },
      source: 'Ada',
      created: 'song 1, bar 1',
      tags: [GROOVE_TAG],
    });
    expect(filed).toMatchObject({ id: 'breathing_drums', held: true });
    expect(filed.layer.filed).toEqual([]);
  });
});
