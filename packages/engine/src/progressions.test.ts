import { METERS, type MeterName } from '@jambot/theory';
import { HARMONY_FRAGMENTS } from './library.ts';
import { describe, expect, it } from 'vitest';
import { COMPOSER_MODES } from './key.ts';
import {
  type HarmonySlot,
  composedHarmony,
  fitsHarmony,
  themeOf,
  vampOf,
} from './harmony-query.ts';
import { OFFER } from './facet.ts';
import { EMPTY_LAYER } from './layer.ts';
import {
  HARMONY_REPOSITORY,
  PROGRESSION_OPERATORS,
  harmonyBench,
  harmonyRepository,
  progressionText,
  readProgression,
  seedTextOf,
  buildTheme,
} from './progressions.ts';
import { PRESETS } from './style.ts';
import { fixedStepsOf, variations } from '@yggi/cells/edit';
import { VAMPS, VAMP_HARM } from './themes.ts';

const range = (n: number) => [...Array(n).keys()];
const NAMES = Object.keys(METERS) as MeterName[];

/**
 * The seeds the composer reads: every one of eight bars. Cells' `dark_cadence` (v0.12.0, Spooky's) is four bars a lap,
 * so it is no progression the composer takes, and Spooky's harmony is the generator's (the owner's ruling on #517).
 */
const READ_SEEDS = HARMONY_FRAGMENTS.filter((f) => readProgression(f.text, METERS['4/4']) !== null);
// (the seeds that vamp: all of cells' harmonies but Spooky's haunted progression, eight bars that walk, yggi/cells#409)
const VAMP_SEEDS = READ_SEEDS.filter(
  (f) => vampOf(readProgression(f.text, METERS['4/4'])!) !== null,
);

describe("cells' harmonies read into a theme's slots (#425)", () => {
  it('reads a lap that fills a section a whole number of times read again to its end: four bars twice, two bars four times; none of twelve (#517, yggi/cells#540)', () => {
    const cadence = HARMONY_FRAGMENTS.find((f) => f.id === 'dark_cadence')!;
    expect(cadence.text).toMatch(/ step=1m%4 /);
    // (i VI iv V, a bar each, twice)
    expect(
      readProgression(cadence.text, METERS['4/4'])!.notes.map((n) => [n.step / 16, n.degree]),
    ).toEqual([0, 5, 3, 4, 0, 5, 3, 4].map((d, b) => [b, d]));
    // (the turnaround, two chords to the bar over two bars: Imaj9 vi9 | ii9 V9, four times)
    const turnaround = HARMONY_FRAGMENTS.find((f) => f.id === 'turnaround')!;
    expect(
      readProgression(turnaround.text, METERS['4/4'])!.notes.map((n) => [n.step / 8, n.degree]),
    ).toEqual(range(16).map((h) => [h, [0, 5, 1, 4][h % 4]!]));
    // (every seed is read, of any lap, #761)
    expect(HARMONY_FRAGMENTS.filter((f) => !READ_SEEDS.includes(f)).map((f) => f.id)).toEqual([]);
  });

  it("reads a lap that fills no section's bars a whole number of times as its own bars: the twelve-bar blues, I I I I IV IV I I V IV I V, each a seventh (#761)", () => {
    const blues = HARMONY_FRAGMENTS.find((f) => f.id === 'twelve_bar')!;
    // (in every named meter, as each seed)
    for (const name of NAMES) {
      const read = readProgression(blues.text, METERS[name])!;
      expect(read.bars).toBe(12);
      expect(
        read.notes.map((n) => [n.step / 16, n.degree, n.stack?.map((t) => t.degree - n.degree)]),
      ).toEqual([0, 0, 0, 0, 3, 3, 0, 0, 4, 3, 0, 4].map((d, b) => [b, d, [0, 2, 4, 6]]));
      // (the round trip: its slots stated read back as themselves, a lap of 12)
      expect(readProgression(progressionText(read.notes), METERS[name])).toEqual(read);
    }
    expect(progressionText(readProgression(blues.text, METERS['4/4'])!.notes)).toBe(
      '&harm from &key\n&harm over=&key step=1m%12 [0,2,4,6]!4 [3,5,7,9]!2 [0,2,4,6]!2 [4,6,8,10] [3,5,7,9] [0,2,4,6] [4,6,8,10]',
    );
  });

  it('reads each of the seeds, in every named meter, as a vamp from the tonic, its first chord four bars and its second four, but those that walk', () => {
    // (which seeds cells offers, and to which degree each vamps, is cells' library's, yggi/music-commons#37)
    expect(VAMP_SEEDS.length).toBeGreaterThan(0);
    // (since cells v0.24.0 the fifths sequence, I IV vii° iii vi ii V I, and Korobeiniki's changes, i i V i iv i V i;
    // since v0.25.0 the four-bar laps read twice, the dark cadence, the axis progression and the montuno, and its
    // five for the presets that had none, yggi/cells#540: a ninth's two-bar vamp walks, i9 i9 IV9 IV9, a vamp from the
    // tonic being two chords of four bars each)
    expect(READ_SEEDS.filter((f) => !VAMP_SEEDS.includes(f)).map((f) => f.id)).toEqual([
      'dark_cadence',
      'haunted_progression',
      'axis_progression',
      'fifths_sequence',
      // (and the twelve-bar blues, a lap of 12, since #761)
      'twelve_bar',
      'korobeiniki_changes',
      'montuno',
      'ninth_vamp',
      'ninth_loop',
      'turnaround',
      'ii_v_i',
      'minor_swing',
      // (and cells v0.31.0's four, yggi/cells#947, #764, each of which walks: Pop's I IV V I and I V vi IV, Pachelbel's
      // canon and the bebop ii–V–I)
      'authentic_cadence',
      'four_chord_pop',
      'pachelbel_canon',
      'bebop_ii_v_i',
      'quick_change',
    ]);
    for (const f of VAMP_SEEDS) {
      const vamp = vampOf(readProgression(f.text, METERS['4/4'])!);
      expect(vamp?.[0], f.id).toBe(0);
      expect(vamp!.length, f.id).toBeLessThanOrEqual(2);
    }
    for (const f of VAMP_SEEDS)
      for (const name of NAMES)
        expect(readProgression(f.text, METERS[name]), `${f.id} in ${name}`).toEqual(
          readProgression(f.text, METERS['4/4']),
        );
  });

  it('states each seed’s slots as the seed’s own text, character for character (identity), where it plays them again', () => {
    // (the seed's text, its signature line too, `&harm from &key`: a progression stated is a template, #562)
    const stated = seedTextOf(HARMONY_FRAGMENTS);
    for (const f of READ_SEEDS)
      expect(stated(readProgression(f.text, METERS['4/4'])!.notes), f.id).toBe(f.text.trim());
    // (`progressionText` alone spells some otherwise: Korobeiniki's changes write a chord held two bars twice,
    // `[0,2,4] [0,2,4]`, where it writes `[0,2,4]!2`, which cells' `sameText` keeps apart in a cell with a lap (`step=1m%8`),
    // yggi/cells#710; a lap read again it writes out to eight bars, a lap of 12 as its 12; and two chords to the bar, `step=2n`, it writes a
    // bar's two halves, `[[0,2,4,6,8] [5,7,9,11,13]]`; and, since cells v0.26.0 writes a seed's style on its
    // declaration line, #436, the eight whose `&harm from &key style=…` it leaves out)
    expect(
      READ_SEEDS.filter(
        (f) => progressionText(readProgression(f.text, METERS['4/4'])!.notes) !== f.text.trim(),
      ).map((f) => f.id),
    ).toEqual([
      'tonic_vamp',
      'vamp_to_the_seventh',
      'vamp_to_the_fourth',
      'vamp_to_the_sixth',
      'vamp_to_the_fifth',
      'dark_cadence',
      'haunted_progression',
      'axis_progression',
      'fifths_sequence',
      'twelve_bar',
      'korobeiniki_changes',
      'montuno',
      'ninth_vamp',
      'ninth_loop',
      'turnaround',
      'ii_v_i',
      'minor_swing',
      // (and cells v0.31.0's four, yggi/cells#947, #764, each of which walks: Pop's I IV V I and I V vi IV, Pachelbel's
      // canon and the bebop ii–V–I)
      'authentic_cadence',
      'four_chord_pop',
      'pachelbel_canon',
      'bebop_ii_v_i',
      'quick_change',
    ]);
    // (and what no seed plays it states as `progressionText` does)
    const own = [0, 5, 6, 4, 0, 5, 6, 4].map((degree, b) => ({ step: b * 16, degree }));
    expect(stated(own)).toBe(progressionText(own));
  });

  it('reads back every progression of a chord a bar on degrees 0 to 6, with a half-bar change in bar 2 or none (the round trip)', () => {
    for (let n = 0; n < 7 ** 4; n++) {
      const degrees = range(4).map((k) => Math.floor(n / 7 ** k) % 7);
      const notes: HarmonySlot[] = [...degrees, ...degrees].map((degree, b) => ({
        step: b * 16,
        degree,
      }));
      const half = (degrees[0]! + 3) % 7;
      const split = [...notes.slice(0, 2), { step: 24, degree: half }, ...notes.slice(2)];
      for (const slots of [notes, half === degrees[1] ? notes : split])
        expect(readProgression(progressionText(slots), METERS['4/4'])).toEqual({
          bars: 8,
          notes: slots,
        });
    }
  });

  it('reads a stack beyond the triad on its root as written: its tones as degrees of the key, each with its accidental (#539)', () => {
    // (the minor line cliché, the Neapolitan, the augmented third, the raised dominant and the diminished seventh)
    const text =
      '&harm over=&key step=1m%8 [0,2,4] [0,2,4,6#] [0,2,4,6] [0,2,4,5#] [1b,3,5] [2,4,6#] [6#,8,10,12] [4,6#,8]';
    const tone = (degree: number, alter = 0) => ({ degree, alter });
    const read = readProgression(text, METERS['4/4'])!;
    expect(read.notes).toEqual([
      { step: 0, degree: 0 },
      { step: 16, degree: 0, stack: [tone(0), tone(2), tone(4), tone(6, 1)] },
      { step: 32, degree: 0, stack: [tone(0), tone(2), tone(4), tone(6)] },
      { step: 48, degree: 0, stack: [tone(0), tone(2), tone(4), tone(5, 1)] },
      { step: 64, degree: 1, stack: [tone(1, -1), tone(3), tone(5)] },
      { step: 80, degree: 2, stack: [tone(2), tone(4), tone(6, 1)] },
      { step: 96, degree: 6, stack: [tone(6, 1), tone(8), tone(10), tone(12)] },
      { step: 112, degree: 4, stack: [tone(4), tone(6, 1), tone(8)] },
    ]);
    expect(vampOf(read)).toBeNull();
    // (the round trip: the slots stated read back as themselves)
    expect(readProgression(progressionText(read.notes), METERS['4/4'])).toEqual(read);
    expect(progressionText(read.notes)).toBe(`&harm from &key\n${text}`);
  });

  it('reads no text that isn’t a lap of whole bars, of stacks of 3 to 5 tones on the key’s degrees, each altered a semitone at most, on a bar’s start or its half', () => {
    for (const text of [
      // (a lap of a bar and a half)
      '&harm over=&key step=2n%3 [0,2,4]!3',
      '&harm over=&key step=1m%8 [0,2,4]!4 [0,4]!4',
      '&harm over=&key step=1m%8 [0,2,4]!4 [0,2,4,6,8,10]!4',
      '&harm over=&key step=1m%8 [0,2,4]!4 [0,2bb,4]!4',
      '&harm over=&key step=4n%32 [0,2,4]!32',
      '&harm over=&key step=1m%8 [[0,2,4] [3,5,7] [4,6,8]] [0,2,4]!7',
      'not cells',
    ])
      expect(readProgression(text, METERS['4/4']), text).toBeNull();
  });
});

describe('a progression varied as a line of slots, its cadence kept (#761, cells decision 052)', () => {
  // (a bar's slots: its start and its half, `SLOT_BAR` 16 a bar)
  const slotsIn = (notes: readonly HarmonySlot[], bar: number) =>
    JSON.stringify(notes.filter((n) => Math.floor(n.step / 16) === bar));
  const options = { workbench: harmonyBench('4/4'), operators: PROGRESSION_OPERATORS };

  it('reads back every variation of every seed it reads, by each of cells’ operators, and keeps each seed’s cadence, the bars cells reads from its chords (yggi/cells#948), as the seed plays them', () => {
    let count = 0;
    const by = new Set<string>();
    const unread: string[] = [];
    for (const seed of READ_SEEDS) {
      const source = readProgression(seed.text, METERS['4/4'])!;
      // (cells' cadence, in the steps of its `&harm` (a bar, or a half: `step=1m`, `step=2n`), as bars: the lap's last bar always
      // among them, so its lap ends there)
      const [, every, unit] = /step=(\d+)([mn])/.exec(seed.text)!;
      const stepBars = unit === 'm' ? Number(every) : 1 / Number(every);
      const steps = fixedStepsOf(seed.text, { workbench: options.workbench })['&harm'] ?? [];
      const cadence = new Set(steps.map((k) => Math.floor(k * stepBars + 1e-9)));
      const lap = Math.round((Math.max(...steps) + 1) * stepBars);
      expect(source.bars % lap, `${seed.id}: its lap of ${lap}`).toBe(0);
      for (const v of variations(seed.text, options)) {
        const read = readProgression(v.apply(seed.text), METERS['4/4']);
        if (read === null) {
          unread.push(`${seed.id}: ${v.by}`);
          continue;
        }
        count++;
        by.add(v.by.split(' ')[0]!);
        expect(read.bars, `${seed.id} ${v.by}`).toBe(source.bars);
        expect(read.notes, `${seed.id} ${v.by}`).not.toEqual(source.notes);
        // (each cadence bar, in every lap the section reads)
        for (let bar = 0; bar < source.bars; bar++)
          if (cadence.has(bar % lap))
            expect(slotsIn(read.notes, bar), `${seed.id} ${v.by} bar ${bar + 1}`).toBe(
              slotsIn(source.notes, bar),
            );
      }
    }
    // (764 since cells v0.39.0's quick-change blues, 68 of its own; 696 since yggi/cells#948's cadences, fewer bars fixed; 634 since #761, was 575: the twelve-bar blues' 59, read as its lap of 12)
    expect([count, [...by].sort()]).toEqual([764, [...PROGRESSION_OPERATORS].sort()]);
    // (a dominant on the half of a slot that is a half bar already writes a quarter, which a theme's slots can't hold)
    expect(unread).toEqual(['turnaround: dominant &harm 0']);
  });

  it('gives the composer one of them by a draw, named by its `by`, and none for a progression it can’t read', () => {
    const bench = { meter: METERS['4/4'], meterFragment: 'bar' };
    const all = variations(HARMONY_FRAGMENTS.find((f) => f.id === 'ii_v_i')!.text, options).map(
      (v) => v.by,
    );
    const drawn = range(8).map((i) => HARMONY_REPOSITORY.vary!('ii_v_i', bench, i / 8)!);
    for (const v of drawn) expect(all).toContain(v.by);
    expect(new Set(drawn.map((v) => v.by)).size).toBeGreaterThan(1);
    expect(HARMONY_REPOSITORY.vary!('no_such_progression', bench, 0)).toBeNull();
    // (a lap of 12 bars varies as one of 8, #761)
    expect(HARMONY_REPOSITORY.vary!('twelve_bar', bench, 0)).not.toBeNull();
    expect(HARMONY_REPOSITORY.slotted).toBe(true);
  });
});

describe('a seed vamp plays the chords main’s vamp does (#425)', () => {
  // (the prototype's four modes, whose twelve vamps are cells' five seeds; the other three's are the generator's, #516)
  it('lays each of the twelve vamps of the four modes as `buildTheme` does, at every harmony under VAMP_HARM, for every kind', () => {
    let covered = 0;
    for (const mode of COMPOSER_MODES.slice(0, 4))
      VAMPS[mode].forEach((chords) => {
        const seed = HARMONY_FRAGMENTS.find(
          (f) => vampOf(readProgression(f.text, METERS['4/4'])!)?.join(' ') === chords.join(' '),
        )!;
        expect(seed, `${mode} ${chords}`).toBeDefined();
        covered++;
        for (const harm of range(33).map((h) => h / 100))
          for (const kind of ['A', 'B', 'build'] as const) {
            // (a draw that lands on this vamp: buildTheme's first draw, by seed)
            const s = range(400).find(
              (s) =>
                buildTheme({
                  seed: s,
                  index: 0,
                  kind,
                  key: { tonic: 0, mode },
                  harm,
                  entropy: 0,
                  a: null,
                }).vamp === VAMPS[mode].indexOf(chords),
            )!;
            const main = buildTheme({
              seed: s,
              index: 0,
              kind,
              key: { tonic: 0, mode },
              harm,
              entropy: 0,
              a: null,
            });
            const read = HARMONY_REPOSITORY.read(seed.id, METERS['4/4'])!;
            expect(themeOf(read, { kind, index: 0, mode, harm })).toEqual(main);
          }
      });
    expect(covered).toBe(12);
  });
});

describe('the composer’s ask (#425)', () => {
  const bench = { meter: METERS['4/4'], meterFragment: 'bar' };

  it('offers a preset the vamps of its mode in the order cells’ ask gives them, and none where main walks the tables (#761)', () => {
    const offered = (name: string) => {
      const preset = PRESETS.find((p) => p.name === name)!;
      return range(8).map((k) =>
        composedHarmony(HARMONY_REPOSITORY, preset.style, bench, {
          at: {
            kind: 'A',
            index: 0,
            mode: name === 'Techno' ? 'aeolian' : name === 'Funk' ? 'dorian' : 'ionian',
            harm: preset.style.harm,
          },
          draw: k / 8,
        }),
      );
    };
    // (in `VAMPS`' order before #761, which kept main's themes: Techno's tonic, seventh, fourth and sixth, Funk's fourth,
    // tonic and seventh, Ambient's fourth, fifth and sixth)
    expect([...new Set(offered('Techno'))]).toEqual([
      'tonic_vamp',
      'vamp_to_the_fourth',
      'vamp_to_the_seventh',
      'vamp_to_the_sixth',
    ]);
    expect([...new Set(offered('Funk'))]).toEqual([
      'tonic_vamp',
      'vamp_to_the_fourth',
      'vamp_to_the_seventh',
    ]);
    expect([...new Set(offered('Ambient'))]).toEqual([
      'vamp_to_the_fifth',
      'vamp_to_the_fourth',
      'vamp_to_the_sixth',
    ]);
    // (above VAMP_HARM no vamp fits: each takes the progression cells placed at its point, Spooky's dark cadence,
    // yggi/cells#409, Baroque's and Chiptune's, yggi/cells#679, and since cells v0.25.0 one at every preset, yggi/cells#540,
    // read twice where it is four bars; Blues shuffle's own, the twelve-bar blues, read since #761 as its lap of 12; and
    // the offer reaches a tenth past the nearest, OFFER_FLOOR, #540, where Spooky's haunted progression lies beside its
    // cadence)
    const PLACED: Readonly<Record<string, readonly string[]>> = {
      // (and since cells v0.31.0 Pop's four chords on offer here, #540; and since cells v0.37.0 Pop's authentic cadence,
      // found anywhere in Pop's area, at Synth-pop and at Deep house, which lie in it, yggi/cells decision 132)
      'Synth-pop': ['axis_progression', 'authentic_cadence', 'four_chord_pop'],
      'Deep house': ['ninth_vamp', 'authentic_cadence'],
      'Lo-fi hip hop': ['ninth_loop'],
      'Bossa nova': ['ii_v_i'],
      'Swing jazz': ['turnaround'],
      'Electro swing': ['minor_swing'],
      Spooky: ['dark_cadence', 'haunted_progression'],
      // (and since cells v0.40.0, where an area's edge is blended over a reach, yggi/cells decision 145 Pop's authentic cadence)
      'Happy hardcore': ['axis_progression', 'authentic_cadence'],
      Elektro: ['axis_progression'],
      Baroque: ['fifths_sequence'],
      // (its own, placed at its point, yggi/cells#679; before #761, which reads it, the three equally near and the three
      // within a tenth past them: minor_swing, ninth_loop, ninth_vamp, authentic_cadence, four_chord_pop and ii_v_i)
      // (and since cells v0.39.0 the quick-change blues beside the twelve-bar)
      'Blues shuffle': ['twelve_bar', 'quick_change'],
      Chiptune: ['korobeiniki_changes'],
      Salsa: ['montuno'],
      // (and since cells v0.31.0 Pop's two among Waltz's, the band's offer there grown, yggi/cells#947, #764)
      Waltz: ['turnaround', 'authentic_cadence', 'four_chord_pop', 'ninth_vamp'],
      // (cells v0.31.0's Pop, its first harmony, I IV V I, and its four chords a tenth from it on offer, #540)
      Pop: ['authentic_cadence', 'four_chord_pop'],
    };
    expect(
      Object.fromEntries(
        PRESETS.filter((p) => p.style.harm >= VAMP_HARM).map((p) => [
          p.name,
          [...new Set(offered(p.name))],
        ]),
      ),
    ).toEqual(PLACED);
  });

  it('keeps a seed’s equals on offer however often use raises one, past cells’ cap (OFFER)', () => {
    const ambient = PRESETS.find((p) => p.name === 'Ambient')!;
    let layer = EMPTY_LAYER;
    for (let k = 0; k < 10; k++)
      layer = HARMONY_REPOSITORY.used!(layer, ['vamp_to_the_fifth'], { ...ambient.style });
    const ask = (draw: number) =>
      composedHarmony(HARMONY_REPOSITORY, ambient.style, bench, {
        at: { kind: 'A', index: 0, mode: 'ionian', harm: ambient.style.harm },
        draw,
        layer,
      });
    // (raised to cells' cap, the fifth lies a sixth nearer than its equals: within OFFER)
    expect(OFFER).toBeGreaterThan(1.2);
    expect(new Set(range(3).map((k) => ask(k / 3)))).toEqual(
      new Set(['vamp_to_the_fourth', 'vamp_to_the_fifth', 'vamp_to_the_sixth']),
    );
  });

  it('moves a theme other than A off A’s progression, and plays A’s where A’s is all there is (the owner, 2026-12-20)', () => {
    const repository = harmonyRepository([HARMONY_FRAGMENTS[0]!]);
    const techno = PRESETS.find((p) => p.name === 'Techno')!;
    const ask = (kind: 'A' | 'B' | 'build') =>
      composedHarmony(repository, techno.style, bench, {
        at: { kind, index: 0, mode: 'aeolian', harm: 0 },
        draw: 0,
        a: 'tonic_vamp',
      });
    expect(ask('A')).toBe('tonic_vamp');
    expect(ask('B')).toBe('tonic_vamp');
    expect(ask('build')).toBe('tonic_vamp');
    // (and misses where nothing is on offer: A's tired of, the tables write it)
    expect(
      composedHarmony(repository, techno.style, bench, {
        at: { kind: 'B', index: 0, mode: 'aeolian', harm: 0 },
        draw: 0,
        a: 'tonic_vamp',
        rejected: ['tonic_vamp'],
      }),
    ).toBeUndefined();
  });
});

describe('a vamp fits only under the harmony buildTheme lays vamps at (#425)', () => {
  it('fits every seed vamp below `VAMP_HARM` and none at or above it, where a progression of the players fits at any harmony', () => {
    const reads = VAMP_SEEDS.map((f) => readProgression(f.text, METERS['4/4'])!);
    expect(reads.every((r) => r !== null && vampOf(r) !== null)).toBe(true);
    for (const read of reads) {
      expect(fitsHarmony(read, VAMP_HARM - 0.01)).toBe(true);
      expect(fitsHarmony(read, VAMP_HARM)).toBe(false);
      expect(fitsHarmony(read, 1)).toBe(false);
    }
    // (eight bars that walk the key's degrees: no vamp)
    const walk = readProgression(
      progressionText([0, 3, 4, 0, 5, 1, 4, 0].map((degree, b) => ({ step: b * 16, degree }))),
      METERS['4/4'],
    )!;
    expect(vampOf(walk)).toBeNull();
    expect([0, VAMP_HARM, 1].map((harm) => fitsHarmony(walk, harm))).toEqual([true, true, true]);
  });
});
