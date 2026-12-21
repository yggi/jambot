import { METERS } from '@jambot/theory';
import { describe, expect, it } from 'vitest';
import { type TimedEvent, type TransportEnv, transport } from './transport.ts';
import { LOOKAHEAD } from './transport.ts';
import { clockOfTransport, type TransportCarried } from './transport.ts';
import { type MeterRepository, QUERY_AXES, composedMeter, stylePoint } from './meter-query.ts';
import {
  METER_READINGS,
  METER_REPOSITORY,
  SEED_FRAGMENTS,
  meterRepository,
  presetMeter,
  presetSwing,
} from './repository.ts';
import type { RhythmRepository } from './rhythm-query.ts';
import { RHYTHM_BENCHES, RHYTHM_REPOSITORY, rhythmRepository } from './rhythms.ts';
import {
  BASS_FRAGMENTS,
  MOTIF_FRAGMENTS,
  HARMONY_FRAGMENTS,
  METER_FRAGMENTS,
  RHYTHM_FRAGMENTS,
} from './library.ts';
import { LIBRARY } from '@yggi/cells/library';
import { CELLS_AXIS, PROTOTYPE_PRESETS, holding } from './style.ts';
import { type MeterSwing, STRAIGHT, holdingSwing } from './swing.ts';
import { presetMode } from './mode-repository.ts';
import { RENAMED_IDS } from '@yggi/cells/repository';

/** Each preset's swing as `PROTOTYPE_PRESETS` named it by hand before the repository found it (#360, #459), as a literal. */
const HAND_SWING: Readonly<Record<string, MeterSwing>> = {
  'Synth-pop': { level: '16n', share: 0.5 },
  Techno: { level: '16n', share: 0.5 },
  'Deep house': { level: '16n', share: 0.6 },
  Ambient: { level: '16n', share: 31 / 60 },
  'Lo-fi hip hop': { level: '16n', share: 0.65 },
  Funk: { level: '16n', share: 0.6 },
  'Bossa nova': { level: '16n', share: 0.5 },
  'Swing jazz': { level: '8n', share: 2 / 3 },
};

/** Each preset's swing as cells' meters place it since v0.30.0: Ambient's lean of 31/60 dropped, straight (yggi/cells decision 103, the owner's ruling, #751). */
const FOUND_SWING: Readonly<Record<string, MeterSwing>> = { ...HAND_SWING, Ambient: STRAIGHT };

/** The transport over a preset held, 32 bars: every event's part, step, note, velocity, onset and duration. */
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

describe("cells' seed, as a screen reads it", () => {
  it('holds every meter, then every rhythm, every bass line, every harmony, then every motif as a lead line, each once and with its text', () => {
    expect(SEED_FRAGMENTS.map((f) => f.id)).toEqual([
      ...METER_READINGS.map((r) => r.id),
      ...RHYTHM_FRAGMENTS.map((f) => f.id),
      ...BASS_FRAGMENTS.map((f) => f.id),
      ...HARMONY_FRAGMENTS.map((f) => f.id),
      ...MOTIF_FRAGMENTS.map((f) => f.id),
    ]);
    expect(new Set(SEED_FRAGMENTS.map((f) => f.id)).size).toBe(SEED_FRAGMENTS.length);
    for (const f of SEED_FRAGMENTS) expect(f.text.length, f.id).toBeGreaterThan(0);
  });
});

describe("cells' repository of meters, as the composer asks it (#375)", () => {
  it('reads every one of cells’ twelve meters into the band’s, 2/4 and alla breve among them (#652)', () => {
    expect(METER_READINGS.filter((r) => typeof r.read === 'string')).toEqual([]);
    expect([...METER_REPOSITORY.fragments.keys()]).toHaveLength(12);
    expect(METER_REPOSITORY.fragments.get('bar(meter="2/4")')!.meter).toEqual(METERS['2/4']);
    expect(METER_REPOSITORY.fragments.get('bar(meter="4/4 in 2")')!.meter).toEqual(METERS['2/2']);
    expect(METER_REPOSITORY.fragments.get('odd_meter(meter="10/8")')!.meter).toEqual(
      METERS['10/8'],
    );
    expect(METER_REPOSITORY.fragments.get('odd_meter(meter="7/8")')!.meter).toEqual(METERS['7/8']);
    expect(METER_REPOSITORY.fragments.get('bar(meter="12/8")')!.meter).toEqual(METERS['12/8']);
    expect(METER_REPOSITORY.fragments.get('swing_meter')!.swing).toEqual({
      level: '8n',
      share: 2 / 3,
    });
  });

  it('finds each preset’s swing at its point, at distance 0: 4/4, swinging as the preset named it by hand but Ambient, straight since cells v0.30.0 (#459, #751)', () => {
    expect(PROTOTYPE_PRESETS.map((p) => p.name)).toEqual(Object.keys(HAND_SWING));
    for (const preset of PROTOTYPE_PRESETS) {
      const found = composedMeter(METER_REPOSITORY, preset.style, null)!;
      expect(found.meter, preset.name).toEqual(METERS['4/4']);
      expect(presetSwing(preset), preset.name).toEqual(FOUND_SWING[preset.name]);
      expect(presetSwing(preset), preset.name).toEqual(found.swing);
      expect(METER_REPOSITORY.query(stylePoint(preset.style))[0]!.distance, preset.name).toBe(0);
    }
  });

  it('reads each preset’s swing off the meter found at its own point, at distance 0 there, as the composer with nothing playing takes it (#459)', () => {
    for (const preset of PROTOTYPE_PRESETS) {
      const found = presetMeter(preset)!;
      expect(found.distance, preset.name).toBe(0);
      expect(found.fragment, preset.name).toEqual(
        composedMeter(METER_REPOSITORY, preset.style, null),
      );
      expect(presetSwing(preset), preset.name).toEqual(found.fragment.swing);
    }
  });

  it('finds no swing where the repository misses, so a preset there leaves the swing as it is', () => {
    const missing = { ...METER_REPOSITORY, margins: { miss: -1, hold: 0 } };
    for (const preset of PROTOTYPE_PRESETS) {
      expect(presetMeter(preset, missing), preset.name).toBeNull();
      expect(presetSwing(preset, missing), preset.name).toBeNull();
    }
  });

  it('plays every preset held, 2 seeds of 32 bars, as the meter and swing asked for do: 13,257 events, each to 1e-9 s', () => {
    let count = 0;
    for (const preset of PROTOTYPE_PRESETS)
      for (const seed of [0, 1]) {
        const env: TransportEnv = {
          seed,
          start: 1,
          track: holding({ ...preset.style, entropy: 0.3 }),
          wish: { tonic: null, mode: presetMode(preset)!, melodic: null },
        };
        const asked = events({ ...env, swing: holdingSwing(FOUND_SWING[preset.name]!) });
        // The repository's share wins over the swing track's, so a straight track changes nothing.
        const found = events({
          ...env,
          swing: holdingSwing(STRAIGHT),
          repository: METER_REPOSITORY,
        });
        expect(found.length, preset.name).toBe(asked.length);
        for (const [i, a] of asked.entries()) {
          const b = found[i]!;
          expect([b.bar, b.event.part, b.event.step, b.event.note, b.event.velocity]).toEqual([
            a.bar,
            a.event.part,
            a.event.step,
            a.event.note,
            a.event.velocity,
          ]);
          expect(Math.abs(b.seconds - a.seconds)).toBeLessThan(1e-9);
          expect(Math.abs(b.duration - a.duration)).toBeLessThan(1e-9);
        }
        count += asked.length;
      }
    // (as `layer.test.ts` counts main's: 13,271 before the drummer filled with cells' fills, #643)
    expect(count).toBe(13257); // (13,191 before the owner's ruling of 2026-12-20 on contrast themes; 13,285 before a ghost kept to the 8ths under swung 8ths, #345)
  });
});

describe('every query the composer asks names its facet (cells v0.9.0: the library holds instruments and modes too)', () => {
  // Each preset's point, and the 81 corners and midpoints of the four axes asked on: 89 points.
  const steps = [0, 0.5, 1];
  const grid = QUERY_AXES.reduce<Record<string, number>[]>(
    (points, axis) => points.flatMap((p) => steps.map((v) => ({ ...p, [CELLS_AXIS[axis]]: v }))),
    [{}],
  );
  const POINTS = [...PROTOTYPE_PRESETS.map((p) => stylePoint(p.style)), ...grid];
  const ranked = (found: readonly { id: string; distance: number }[]) =>
    found.map((f) => `${f.id} ${f.distance.toFixed(9)}`).join(', ');
  /** FNV-1a over the lines, one a query. */
  /** An answer with each seed id as it was before cells v0.16.0 (yggi/cells#443): the longest word first, so one inside another stays. */
  const OLD_IDS = [...RENAMED_IDS].sort(([, a], [, b]) => b.length - a.length);
  const asBefore = (lines: readonly string[]) =>
    lines.map((line) => OLD_IDS.reduce((l, [old, word]) => l.split(word).join(old), line));
  const hashOf = (lines: readonly string[]) => {
    let h = 0x811c9dc5;
    for (const line of lines)
      for (let i = 0; i <= line.length; i++)
        h = Math.imul(h ^ (i < line.length ? line.charCodeAt(i) : 10), 0x01000193);
    return (h >>> 0).toString(16).padStart(8, '0');
  };
  // What the band takes of each answer: the nearest (`presetMeter`, the composer), not the ranking below it, so a
  // fragment cells adds that the band would never pick changes nothing here (yggi/music-commons#37).
  const nearest = (found: readonly { id: string; distance: number }[]) => ranked(found.slice(0, 1));
  const meterQueries = (repository: MeterRepository) =>
    POINTS.map((point) => nearest(repository.query(point)));
  // A section's rhythm on every bench, then what layers on the nearest (the clave beside a drum bar).
  const rhythmQueries = (repository: RhythmRepository) =>
    RHYTHM_BENCHES.flatMap((bench) =>
      POINTS.map((point) => {
        const found = repository.query(point, bench);
        const layered = found[0] ? repository.layered(point, bench, found[0].id) : [];
        return `${nearest(found)} | ${nearest(layered)}`;
      }),
    );
  // The rest of cells' library, beside the meters and rhythms each repository holds already: the bass lines, the
  // harmonies, the kits and the modes, the bell and scale (a rhythm too) left out.
  const OTHERS = LIBRARY.filter(
    (f) => !f.association.some((p) => p.facet === 'meter' || p.facet === 'rhythm'),
  );

  it('picks the meters it picked under cells v0.8.0 but near the new presets’ points, at each of 89 points, and as with every other facet of the library beside them', () => {
    const asked = meterQueries(METER_REPOSITORY);
    // (as under cells v0.8.0 but near Electro swing's and Spooky's points, whose meters cells v0.12.0 placed there;
    // re-recorded at cells v0.23.0, whose grid lies on sync harm bite mood and whose 4/4 is placed at Kinderlied's and
    // the four new styles' points too: the nearest moves at 41 of the 81 grid points and at none of the presets'; and at
    // cells v0.24.0, whose plain and swung 4/4 sit at its eight new styles' points too: at 24 more, none a preset's; and
    // at cells v0.30.0, whose meters are `bar` and a fragment a style's feel, yggi/cells decision 103: every answer the
    // same fragment at the same distance, named anew, 787bc72a before)
    expect([asked.length, hashOf(asked)]).toEqual([89, '91467e14']);
    // (the same answers as before the seed ids became words, cells v0.16.0: each named as it was)
    // (112cb67a before cells v0.30.0, whose Ambient finds the plain bar, named `4/4` before, where it found its own lean)
    expect(hashOf(asBefore(asked))).toBe('5e224c7f');
    // (what of cells' library is neither a meter nor a rhythm: bass lines, harmonies, kits, modes … whatever it holds)
    expect(OTHERS.length).toBeGreaterThan(0);
    expect(meterQueries(meterRepository([...METER_FRAGMENTS, ...OTHERS]))).toEqual(asked);
  });

  it('picks the rhythms, and the clave layered on the drum bar picked, as under cells v0.8.0 but where a newer seed is nearer, on each of 23 benches at each of 89 points, and as with every other facet of the library beside them', () => {
    const asked = rhythmQueries(RHYTHM_REPOSITORY);
    // (as under cells v0.8.0 but where Electro swing drums (held since #508) or Spooky drums (cells v0.12.0) is nearer, or
    // since cells v0.15.0 Ghost drums, near Spooky, in 476 answers, and Kinderlied drums in 14, yggi/cells#409 and #417)
    // (re-recorded at cells v0.23.0, on sync harm bite mood, with its four new drum bars, three of which fit every
    // meter, and its industrial drums: the nearest moves in 1,172 of the 1,780 answers, none on a preset's own 4/4)
    // (and at cells v0.24.0, with its seven new drum bars the drummer holds, yggi/cells#675 and #679: the nearest drum bar
    // or its clave moves in 401 answers, none on a preset's own 4/4; at a preset's point under another meter, Waltz drums
    // or March drums or the quiet pulse where Ghost drums or Acid drums were, 17 answers)
    // (and at cells v0.25.0, with its aksak and twelve-eight drums the drummer holds, yggi/cells#707: 45 answers name one,
    // and those 45 alone move, without the two the hash is v0.24.0's, 754c3384)
    // (and with 2/4 and 2/2 among the band's meters on top of cells v0.25.0, #652: four benches more, 356 answers, a drum
    // bar found in each and a clave beside 178; the 1,780 answers on the other twenty benches are as they were, hashed
    // 882bfaea)
    // (and at cells v0.26.0, whose twelve-eight drums weigh 1, not 0.25, yggi/cells#706: 44 answers name them where
    // another drum bar was, the clave beside none moved; the hash was 1715f0de)
    // (and at cells v0.29.0, with its breathing drums the drummer holds, yggi/cells#799: at one point, on each of the 24
    // benches, they are nearer than the Lo-fi hip hop drums, the clave beside unmoved; 24 answers, the hash was 4b5a0b26)
    // (and at cells v0.30.0, whose meters are `bar` and a fragment a style's feel, yggi/cells decision 103: one bench
    // fewer, Ambient's leaning 4/4, which is the plain bar's now, and its 89 answers; every other answer the same, its
    // bench named anew; 2,136 answers and bd19f532 before)
    // (and at cells v0.37.2, whose Trip-hop drums weigh 1, not 0.5, yggi/cells#774: the drum bar picked moves where they
    // are now nearer; the same 2,047 answers, f83a01d8 before)
    // (and at cells v0.40.0, where an area's edge is blended over a reach, yggi/cells decision 145: the drum bar picked moves just past an area's edge; the same 2,047 answers, 546f6fbc before)
    expect([asked.length, hashOf(asked)]).toEqual([2047, 'df25372a']);
    // (the same answers as before the seed ids became words, cells v0.16.0: each named as it was)
    // (since cells v0.19.0 the cinquillo is the nearest clave beside 84 of them, never within CO_SELECT, so never layered)
    // (71ea5405 before cells v0.25.0, whose two new drum bars' 45 answers have no name before; 6cd9792d before 2/4 and
    // 2/2 were among the band's meters on top of v0.25.0, #652, and its four benches; 07713acd before cells v0.26.0's
    // twelve-eight drums, yggi/cells#706; a073bd31 before cells v0.29.0's breathing drums, whose 24 answers have no name
    // before; 41efceb1 before cells v0.30.0's bench fewer; 37a280bf before cells v0.37.2's Trip-hop drums, yggi/cells#774;
    // a2ad28bf before cells v0.40.0, where an area's edge is blended over a reach, yggi/cells decision 145)
    expect(hashOf(asBefore(asked))).toBe('5bfcfda4');
    // (a rhythm is found on the six benches in 4/4, 6 × 89, a clave layered on every one; and since cells v0.12.0 Spooky
    // drums, which fits every meter but 7/8, on ten benches more, 10 × 89, where no clave fits; and since cells v0.15.0
    // Ghost drums, which fits 7/8, on the four benches left, 4 × 89: every bench finds one; since cells v0.30.0 one bench
    // in 4/4 fewer, Ambient's lean, so 7 × 89 with a clave where 8 × 89 were)
    const found = asked.filter((line) => !line.startsWith(' |'));
    expect([found.length, found.filter((line) => !line.endsWith('| ')).length]).toEqual([
      2047, 623,
    ]);
    expect(rhythmQueries(rhythmRepository([...RHYTHM_FRAGMENTS, ...OTHERS]))).toEqual(asked);
  });
});
