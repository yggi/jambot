import { METERS } from '@jambot/theory';
import { describe, expect, it } from 'vitest';
import { type BandCarried, type BandEnv, band, plannedAhead } from './band.ts';
import { BASS_REPOSITORY } from './bass-lines.ts';
import { SECTION_BARS } from './form.ts';
import {
  type HarmonyRepository,
  type HarmonySlot,
  barsOf,
  composedHarmony,
} from './harmony-query.ts';
import type { KeyWish } from './key.ts';
import { EMPTY_LAYER, type LearnedLayer } from './layer.ts';
import { LEAD_REPOSITORY } from './lead-lines.ts';
import { stylePoint } from './meter-query.ts';
import { presetMode } from './mode-repository.ts';
import type { HeardNote } from './muse.ts';
import { HARMONY_FRAGMENTS } from './library.ts';
import { HARMONY_TAG, sectionTheme } from './plan.ts';
import {
  HARMONY_REPOSITORY,
  PROGRESSION_OPERATORS,
  harmonyBench,
  harmonyRepository,
  progressionText,
  buildTheme,
} from './progressions.ts';
import { BY, VARIES } from '@yggi/cells/repository';
import { variations } from '@yggi/cells/edit';
import { COMPOSER } from './facet.ts';
import { METER_REPOSITORY, presetSwing } from './repository.ts';
import { draw } from './random.ts';
import { RHYTHM_REPOSITORY } from './rhythms.ts';
import { PRESETS, type Preset, type Style, holding, writtenStyle } from './style.ts';
import { holdingSwing } from './swing.ts';
import { VAMPS, vampBars } from './themes.ts';
import {
  LOOKAHEAD,
  type TransportCarried,
  type TransportEnv,
  clockOfTransport,
  transport,
} from './transport.ts';

const range = (n: number) => [...Array(n).keys()];
const SYNTH_POP = PRESETS.find((p) => p.name === 'Synth-pop')!;

/** A preset held at entropy 0 for `bars` bars, seed `seed`: each bar's plan and the plans' state as of it. */
function planned(preset: Preset, seed: number, bars: number, extra: Partial<BandEnv> = {}) {
  const env = (bar: number): BandEnv => ({
    seed,
    bar,
    style: { ...preset.style, entropy: 0 },
    swing: presetSwing(preset)!,
    wish: { tonic: null, mode: presetMode(preset)!, melodic: null },
    offer: null,
    repository: METER_REPOSITORY,
    rhythms: RHYTHM_REPOSITORY,
    bassLines: BASS_REPOSITORY,
    leads: LEAD_REPOSITORY,
    layer: EMPTY_LAYER,
    ...extra,
  });
  return plannedAhead(band.initial, env, bars);
}

describe('the harmony in the loop, held at entropy 0 (#425)', () => {
  const runs = PRESETS.flatMap((preset) =>
    [0, 1].map((seed) => ({
      preset,
      seed,
      main: planned(preset, seed, 64),
      loop: planned(preset, seed, 64, { harmonies: HARMONY_REPOSITORY }),
    })),
  );

  /**
   * What cells placed at each preset's point, the nearest (yggi/cells#409, #547, #572, #675, #679, and #540 at v0.25.0,
   * whose harmonies of 4 bars and of two chords to the bar are read again to a section's 8): on offer there, with those
   * near it within the offer's edge (#540), which a song may draw as its A.
   */
  const PLACED: Readonly<Record<string, readonly string[]>> = {
    'Synth-pop': ['axis_progression'],
    'Deep house': ['ninth_vamp'],
    'Lo-fi hip hop': ['ninth_loop'],
    'Bossa nova': ['ii_v_i'],
    'Swing jazz': ['turnaround'],
    'Electro swing': ['minor_swing'],
    Spooky: ['dark_cadence'],
    Kinderlied: ['vamp_to_the_fifth'],
    Acid: ['tonic_vamp'],
    'Happy hardcore': ['axis_progression'],
    Elektro: ['axis_progression'],
    'Dark ambient': ['tonic_vamp'],
    Baroque: ['fifths_sequence'],
    // (Blues shuffle's own, the twelve-bar blues, read since #761 as its lap of 12; before, its three equals, minor_swing,
    // ninth_vamp and ninth_loop, any of which a song took as its A)
    'Blues shuffle': ['twelve_bar'],
    'Sea shanty': ['vamp_to_the_seventh'],
    Chiptune: ['korobeiniki_changes'],
    Salsa: ['montuno'],
    // (since cells v0.31.0, whose Pop's two progressions join Waltz's offer, yggi/cells#947, #764: seed 0's songs take
    // Pop's I IV V I, seed 1's the ninth vamp, as both did before)
    Waltz: ['ninth_vamp', 'authentic_cadence'],
    March: ['vamp_to_the_fifth'],
    'Trip-hop': ['vamp_to_the_sixth'],
    // (cells v0.31.0's Pop: its first harmony, I IV V I)
    Pop: ['authentic_cadence'],
  };

  /** The progressions on offer for a run's A, at its style and bench, asked with nothing chosen: those a hundred draws take. */
  const offered = (r: (typeof runs)[number]) => {
    const { plan } = r.loop[0]!.bar;
    const bench = { meter: plan.meter, meterFragment: plan.meterFragment };
    const style = { ...r.preset.style, entropy: 0 };
    const at = { kind: 'A', index: 0, mode: plan.key.mode, harm: style.harm } as const;
    return new Set(
      range(100).map((i) =>
        composedHarmony(HARMONY_REPOSITORY, style, bench, {
          at,
          draw: i / 100,
          layer: EMPTY_LAYER,
        }),
      ),
    );
  };

  it("plays a vamp of its mode where cells placed no harmony but its vamps, drawn in the order cells' ask gives them, main's where that draws the same, over the presets × 2 seeds × 64 bars; elsewhere one on offer, what it placed among them, Spooky's dark cadence as it is", () => {
    // (Spooky's dark cadence, i VI iv V, read twice, where a song draws it: its haunted progression, nearer before v0.25.0
    // read the cadence's four bars, lies past it, on offer beside it, #540)
    const spooky = runs
      .filter((r) => r.preset.name === 'Spooky')
      .flatMap((r) => r.loop)
      .filter(
        ({ bar, plans }) =>
          bar.plan.theme.kind === 'A' && plans.themeFragments.A === 'dark_cadence',
      );
    expect(spooky.length).toBeGreaterThan(0);
    for (const { bar } of spooky)
      expect(
        bar.plan.theme.bars.map((b) => b.map((slot) => ('degree' in slot ? slot.degree : -1))),
      ).toEqual([0, 5, 3, 4, 0, 5, 3, 4].map((d) => [d]));
    // (one A a song: a new song writes its own themes, and where cells placed several equally near, it may take
    // another, #655)
    for (const r of runs.filter((r) => r.preset.name in PLACED)) {
      // (keyed by the song of the latest section planned, which the carried fragments are: its first section's index)
      const songs = new Map<number, Set<string | null>>();
      for (const { plans } of r.loop) {
        const latest = plans.before?.section;
        const song = latest ? latest.index - (latest.song?.at ?? 0) : -1;
        songs.set(song, (songs.get(song) ?? new Set()).add(plans.themeFragments.A));
      }
      const offer = [...offered(r)];
      for (const placed of PLACED[r.preset.name]!)
        expect(offer, `${r.preset.name}, seed ${r.seed}`).toContain(placed);
      for (const taken of songs.values()) {
        expect(taken.size, `${r.preset.name}, seed ${r.seed}`).toBe(1);
        expect(offer, `${r.preset.name}, seed ${r.seed}`).toContain([...taken][0]);
      }
    }
    expect(PRESETS.filter((p) => !(p.name in PLACED)).map((p) => p.name)).toEqual([
      'Techno',
      'Ambient',
      'Funk',
    ]);
    // (main's themes slot for slot before #761 drew a mode's vamps in the order cells' ask gives them, where `VAMPS`'
    // order was kept: the sections that differ, counted by preset over its 2 seeds' 8 sections each)
    const moved: Record<string, number> = {};
    for (const { preset, main, loop } of runs.filter((r) => !(r.preset.name in PLACED)))
      for (let bar = 0; bar < 64; bar++) {
        const m = main[bar]!.bar;
        const l = loop[bar]!.bar;
        const { mode, harm } = l.plan.theme;
        expect(
          VAMPS[mode].some(
            (chords) =>
              JSON.stringify(vampBars(chords, harm)) === JSON.stringify(l.plan.theme.bars),
          ),
          `${preset.name} bar ${bar}`,
        ).toBe(true);
        if (
          bar % SECTION_BARS === 0 &&
          JSON.stringify(l.plan.theme.bars) !== JSON.stringify(m.plan.theme.bars)
        )
          moved[preset.name] = (moved[preset.name] ?? 0) + 1;
        if (JSON.stringify(l.plan.theme.bars) === JSON.stringify(m.plan.theme.bars))
          expect(l.chords).toEqual(m.chords);
      }
    expect(moved).toEqual({ Techno: 2, Ambient: 7, Funk: 8 });
  });

  it('plays a seed vamp where main plays a vamp, a placed harmony where cells placed one, and the tables where it walks them', () => {
    const fromSeed = (name: string) =>
      runs
        .filter((r) => r.preset.name === name)
        .every((r) =>
          r.loop.every(({ plans, bar }) => {
            const kind = bar.plan.theme.kind;
            return kind === 'build' || plans.themeFragments[kind] !== null;
          }),
        );
    // (A and B both from the seeds at every preset since the owner's ruling of 2026-12-20: a contrast with nothing on
    // offer but A's plays A's, and a song form with no verse plays its chorus as A. Before it, 13 of 24: the eleven
    // others' B, with only A's on offer, missed and the tables wrote it, Blues shuffle's since #761)
    expect(PRESETS.filter((p) => fromSeed(p.name)).map((p) => p.name)).toEqual(
      PRESETS.map((p) => p.name),
    );
    // (above the vamps, A is one on offer, and B A's own where nothing else is on offer (the owner, 2026-12-20); else
    // another on offer)
    const above = runs.filter((r) => r.preset.style.harm >= 0.33);
    const contrasts = new Set<string>();
    for (const r of above) {
      const offer = offered(r);
      for (const { plans } of r.loop) {
        const { A, B } = plans.themeFragments;
        expect([...offer], r.preset.name).toContain(A);
        if (offer.size === 1) expect([null, A], r.preset.name).toContain(B);
        else if (B !== null) {
          expect([...offer], r.preset.name).toContain(B);
          expect(B, r.preset.name).not.toBe(A);
        }
        contrasts.add(B === null ? 'tables' : 'offer');
      }
    }
    expect([...contrasts].sort()).toEqual(['offer', 'tables']);
  });
});

/** A minor, held: Ada's chords are read in it. */
const A_MINOR: KeyWish = { tonic: 9, mode: 'aeolian', melodic: null };

/**
 * Ada's progression in A minor, a chord a bar, twice: Am F G Em (i VI VII v), no seed's (since cells v0.25.0 the axis
 * progression, i VI III VII, is read twice to a section, and the Muse knows it played as the seed, `seedTextOf`).
 */
const ADA_DEGREES = [0, 5, 6, 4, 0, 5, 6, 4];
const ADA_VOICINGS: Record<number, readonly number[]> = {
  0: [57, 60, 64],
  5: [53, 57, 60],
  6: [55, 59, 62],
  4: [52, 55, 59],
};

/**
 * Cells' harmonies but the axis progression, which cells v0.25.0 places at Synth-pop's point (yggi/cells#540), where
 * it is nearer than a progression filed while the style walked near it: so what is filed here is the nearest, as it
 * is wherever no seed lies at the point (the filing and its coming back, not the seeds, are what these tests hold).
 */
const AWAY = harmonyRepository(HARMONY_FRAGMENTS.filter((f) => f.id !== 'axis_progression'));
const ADA: HarmonySlot[] = ADA_DEGREES.map((degree, b) => ({ step: b * 16, degree }));

/** A player's block chords over `sections` sections from section 1, each bar's struck on its beats one and three, `shift` semitones moved. */
function chordsPlayed(source: string, sections: number, shift = 0): HeardNote[] {
  return range(sections * SECTION_BARS).flatMap((k) => {
    const bar = SECTION_BARS + k;
    return [0, 8].flatMap((step) =>
      ADA_VOICINGS[ADA_DEGREES[k % SECTION_BARS]!]!.map((note) => ({
        note: note + shift,
        velocity: 90,
        source,
        position: bar * 16 + step,
        end: bar * 16 + step + 8,
      })),
    );
  });
}

/**
 * The layer after a song at Synth-pop at entropy 0.3 in A minor, a player playing `played` and the band going on 2
 * sections past them: heard as notes (`heard`), or played on the pad or the stab (`chords`, #570).
 */
function song(
  played: readonly HeardNote[],
  seed = 3,
  via: 'heard' | 'chords' = 'heard',
): LearnedLayer {
  const env: TransportEnv = {
    seed,
    start: 1,
    track: holding({ ...SYNTH_POP.style, entropy: 0.3 }),
    swing: holdingSwing(presetSwing(SYNTH_POP)!),
    wish: A_MINOR,
    repository: METER_REPOSITORY,
    rhythms: RHYTHM_REPOSITORY,
    harmonies: AWAY,
    layer: EMPTY_LAYER,
  };
  let carried: TransportCarried | null = transport.initial;
  let waiting = [...played];
  for (let now = env.start - 0.1; ; now += 0.1) {
    const head = carried?.head.step ?? 0;
    const heard = waiting.filter((n) => n.position < head);
    waiting = waiting.filter((n) => n.position >= head);
    carried = transport.advance(env, carried, {
      now,
      until: now + LOOKAHEAD,
      [via]: heard,
    }).carried!;
    if (carried.head.step > clockOfTransport(carried).barStart(4 * SECTION_BARS + 1))
      return carried.source.plans.layer!;
  }
}

/** A layer's progressions. */
const progressions = (layer: LearnedLayer) =>
  layer.filed.filter((f) => f.fragment.association.some((p) => p.facet === 'harmony'));

/** The band over `bars` bars at one style, in a key wished for: each bar and the carried state after it. */
function play(bars: number, style: Style, extra: Partial<BandEnv> = {}, seed = 1) {
  let carried: BandCarried = band.initial;
  return range(bars).map((bar) => {
    const next = band.advance(
      {
        seed,
        bar,
        style,
        swing: presetSwing(SYNTH_POP)!,
        wish: A_MINOR,
        offer: null,
        repository: METER_REPOSITORY,
        rhythms: RHYTHM_REPOSITORY,
        harmonies: AWAY,
        layer: EMPTY_LAYER,
        ...extra,
      },
      carried,
      null,
    );
    carried = next.carried;
    return { bar: next.output, carried };
  });
}

describe('a section as long as its progression’s lap: the twelve-bar blues 12 bars (#777)', () => {
  const BLUES = PRESETS.find((p) => p.name === 'Blues shuffle')!;
  // (the twelve-bar's lap, and since cells v0.39.0 the quick-change blues', the IV in its second bar)
  const LAPS: Readonly<Record<string, readonly number[]>> = {
    twelve_bar: [0, 0, 0, 0, 3, 3, 0, 0, 4, 3, 0, 4],
    quick_change: [0, 3, 0, 0, 3, 3, 0, 0, 4, 3, 0, 4],
  };

  /** Each section of a run: its kind, its progression, its bars' first degrees. */
  const sectionsOf = (bars: ReturnType<typeof planned>) => {
    const sections: { kind: string; fragment: string | null; degrees: number[] }[] = [];
    bars.forEach(({ bar, plans }, i) => {
      if (i === 0 || bar.plan.section.index !== bars[i - 1]!.bar.plan.section.index)
        sections.push({
          kind: bar.plan.section.type,
          fragment: plans.progressionFragment,
          degrees: [],
        });
      const first = bar.chords[0]!.slot;
      sections.at(-1)!.degrees.push('degree' in first ? first.degree : -1);
    });
    return sections;
  };

  it('plays every section of the twelve-bar blues at Blues shuffle, held at entropy 0, seeds 1 and 2, over 96 bars, as whole laps from its first chord to its last: 0 cut short', () => {
    for (const seed of [1, 2]) {
      const sections = sectionsOf(planned(BLUES, seed, 96, { harmonies: HARMONY_REPOSITORY }));
      // (the last section may run past the 96 bars)
      const whole = sections.slice(0, -1);
      const blues = whole.filter((s) => s.fragment! in LAPS);
      // (every one since its head plays its solos' changes, a contrast with only A's on offer playing A's, the owner's
      // ruling of 2026-12-20: before, the two choruses played the tables' 8 bars)
      expect(blues.length, `seed ${seed}`).toBe(whole.length);
      for (const { fragment, degrees } of blues)
        expect(degrees, `seed ${seed}`).toEqual(LAPS[fragment!]);
      for (const s of whole.filter((s) => !(s.fragment! in LAPS)))
        expect(s.degrees.length, `seed ${seed}`).toBe(SECTION_BARS);
    }
  });

  it('keeps every section of every other preset 8 bars, seeds 1 and 2, over 64 bars', () => {
    for (const preset of PRESETS.filter((p) => p.name !== 'Blues shuffle'))
      for (const seed of [1, 2])
        for (const s of sectionsOf(planned(preset, seed, 64, { harmonies: HARMONY_REPOSITORY })))
          expect(s.degrees.length, `${preset.name} seed ${seed}`).toBe(SECTION_BARS);
  });
});

describe('the Muse files a player’s progression, and it comes back in a later song (#425)', () => {
  const layer = song(chordsPlayed('Ada', 2));
  const ada = progressions(layer).find((f) => f.meta.source === 'Ada')!;

  it('files the eight bars a player played over a section under the player’s name, as degrees of the key, a section after it ends', () => {
    expect(progressions(layer).map((f) => f.fragment.id)).toEqual(['Ada song 3, bar 8']);
    expect(ada.meta).toEqual({ source: 'Ada', created: 'song 3, bar 8', tags: [HARMONY_TAG] });
    expect(ada.fragment.text).toBe(progressionText(ADA));
    // (a template, as a seed progression is: its signature, the key its main parameter, #562)
    expect(ada.fragment.text).toBe(
      '&harm from &key\n&harm over=&key step=1m%8 [0,2,4] [5,7,9] [6,8,10] [4,6,8] [0,2,4] [5,7,9] [6,8,10] [4,6,8]',
    );
    expect(ada.fragment.association[0]).toEqual({
      point: stylePoint(writtenStyle({ ...SYNTH_POP.style, entropy: 0.3 })),
      weight: expect.any(Number),
      facet: 'harmony',
    });
  });

  it('plays it in a later song, from the stored layer after a reload, at a style point near it: its degrees, in another key too', () => {
    const reloaded = JSON.parse(JSON.stringify(layer)) as LearnedLayer;
    const near: Style = { ...SYNTH_POP.style, sync: SYNTH_POP.style.sync + 0.02, entropy: 0.3 };
    for (const wish of [A_MINOR, { ...A_MINOR, tonic: 2 }])
      for (const seed of [5, 6, 7]) {
        const run = play(4 * SECTION_BARS, near, { layer: reloaded, wish }, seed);
        const first = run[0]!;
        expect(first.carried.plans.themeFragments.A, `seed ${seed}`).toBe(ada.fragment.id);
        expect(first.bar.plan.theme.bars).toEqual(barsOf(ADA, SECTION_BARS));
        // (each bar's chord stands on Ada's degree of the key playing)
        expect(first.bar.plan.key.tonic).toBe(wish.tonic);
      }
  });

  it('files the chords a player plays on the pad or the stab (#570) as she files those heard, and no lead line of them', () => {
    const padded = song(chordsPlayed('Ada', 2), 3, 'chords');
    expect(progressions(padded).map((f) => [f.fragment.id, f.fragment.text])).toEqual([
      [ada.fragment.id, ada.fragment.text],
    ]);
    const leads = (l: LearnedLayer) =>
      l.filed.filter(
        (f) => f.fragment.association.some((p) => p.facet === 'lead') && f.meta.source === 'Ada',
      );
    expect(leads(padded)).toEqual([]);
  });

  it('files nothing where nobody played, or a player played the chords’ roots alone, or in the bass’s register', () => {
    expect(progressions(song([]))).toEqual([]);
    const roots = chordsPlayed('Bo', 2).filter((n, i) => i % 3 === 0);
    expect(progressions(song(roots))).toEqual([]);
    expect(progressions(song(chordsPlayed('Cy', 2, -24)))).toEqual([]);
  });
});

describe('the composer varies a progression it tires of, where no song holds it as its own, and plays the variation (#761)', () => {
  const FUNK = PRESETS.find((p) => p.name === 'Funk')!;
  // (Funk at entropy 0.3, seed 1, learning from nothing, until a progression the composer filed plays: section 24)
  const run = (() => {
    let carried: BandCarried = band.initial;
    const out: {
      bar: number;
      carried: BandCarried;
      output: ReturnType<typeof band.advance>['output'];
    }[] = [];
    for (let bar = 0; bar < 40 * SECTION_BARS; bar++) {
      const next = band.advance(
        {
          seed: 1,
          bar,
          style: { ...FUNK.style, entropy: 0.3 },
          swing: presetSwing(FUNK)!,
          wish: { tonic: null, mode: presetMode(FUNK)!, melodic: null },
          offer: null,
          repository: METER_REPOSITORY,
          rhythms: RHYTHM_REPOSITORY,
          bassLines: BASS_REPOSITORY,
          leads: LEAD_REPOSITORY,
          harmonies: HARMONY_REPOSITORY,
          layer: EMPTY_LAYER,
        },
        carried,
        null,
      );
      carried = next.carried;
      out.push({ bar, carried, output: next.output });
      // (until the section it was made for starts: the band plans ahead, so it is filed before)
      const [made] = progressions(carried.plans.layer!);
      if (made && bar >= Number(/bar (\d+)$/.exec(String(made.meta['created']))![1])) break;
    }
    return out;
  })();
  const layer = run.at(-1)!.carried.plans.layer!;
  const [filed] = progressions(layer);

  it('files a variation of the progression it played, by the composer, naming it and one of cells’ operators on it', () => {
    expect(filed!.meta).toMatchObject({ source: COMPOSER, [VARIES]: 'vamp_to_the_seventh' });
    const named = variations(HARMONY_FRAGMENTS.find((f) => f.id === 'vamp_to_the_seventh')!.text, {
      workbench: harmonyBench('4/4'),
      operators: PROGRESSION_OPERATORS,
    }).map((v) => v.by);
    expect(named).toContain(filed!.meta[BY]);
  });

  it('plays it as the section’s theme: its slots as it reads, its cadence the source’s', () => {
    // (made for the section it is dated to, on the song's clock)
    const at = Number(/bar (\d+)$/.exec(String(filed!.meta['created']))![1]);
    const start = run.find((r) => r.bar === at)!;
    const read = HARMONY_REPOSITORY.read(filed!.fragment.id, METERS['4/4'], layer)!;
    expect(start.output.plan.theme.bars).toEqual(barsOf(read.notes, read.bars));
    const source = HARMONY_REPOSITORY.read('vamp_to_the_seventh', METERS['4/4'])!;
    // (its cadence, as cells reads it from its chords: the lap's last bar alone, yggi/cells#948; bar 4 was one too before)
    for (const bar of [7]) expect(barsOf(read.notes, 8)[bar]).toEqual(barsOf(source.notes, 8)[bar]);
    expect(read.notes).not.toEqual(source.notes);
  });
});

describe('a progression filed under any meter reads back as the bars it was filed as (#425)', () => {
  it('filed on 6/8’s bench, eight bars of slots read back as eight, not as the bars 6/8’s steps would count them, so no bar of its theme is empty', () => {
    for (const name of ['4/4', '6/8', '3/4', '7/8'] as const) {
      const meter = METERS[name];
      // (one repository: what it filed it reads from its round trip, not from cells)
      const repository = harmonyRepository();
      const filed = repository.file!(EMPTY_LAYER, {
        notes: ADA,
        bench: { meter, meterFragment: 'bar' },
        point: stylePoint(writtenStyle({ ...SYNTH_POP.style, entropy: 1 })),
        source: 'Ada',
        created: 'song 0, bar 0',
        tags: [HARMONY_TAG],
      });
      const read = repository.read(filed.id, meter, filed.layer);
      expect(read?.bars, name).toBe(SECTION_BARS);
      expect(
        barsOf(read!.notes, read!.bars).every((bar) => bar.length > 0),
        name,
      ).toBe(true);
    }
  });
});

describe('the composer plays a progression filed as a song’s own theme, never varied, and leaves out one it rejects (#425, #761)', () => {
  const point = stylePoint(writtenStyle({ ...SYNTH_POP.style, entropy: 1 }));
  const seeded = AWAY.file!(EMPTY_LAYER, {
    notes: ADA,
    bench: { meter: METERS['4/4'], meterFragment: 'bar' },
    point,
    source: 'Ada',
    created: 'song 0, bar 0',
    tags: [HARMONY_TAG],
  });

  it('plays it as A over 16 sections of one song at entropy 1, B a contrast to it, and files no variation of it: a song’s own theme returns as it is', () => {
    const run = play(
      16 * SECTION_BARS,
      { ...SYNTH_POP.style, entropy: 1 },
      { layer: seeded.layer },
    );
    const sections = range(16).map((s) => run[s * SECTION_BARS]!);
    for (const { carried, bar } of sections) {
      const { kind } = bar.plan.theme;
      if (kind === 'A') expect(carried.plans.themeFragments.A).toBe(seeded.id);
      // (B is never A's, for contrast: since cells v0.31.0 Pop's four chords lie on offer at Synth-pop and B takes them,
      // where the tables wrote it before, with nothing on offer but A's; since cells v0.37.0 Pop's authentic cadence,
      // placed in Pop's area, is on offer at Synth-pop too, and B draws between the two, yggi/cells decision 132)
      if (kind === 'B')
        expect(['authentic_cadence', 'four_chord_pop']).toContain(carried.plans.themeFragments.B);
    }
    expect(sections.some((s) => s.bar.plan.theme.kind === 'B')).toBe(true);
    expect(progressions(run.at(-1)!.carried.plans.layer!).map((f) => f.fragment.id)).toEqual([
      seeded.id,
    ]);
  });

  it('builds the theme from the tables where it rejects the progression', () => {
    const env = {
      harmonies: AWAY,
      style: writtenStyle({ ...SYNTH_POP.style, entropy: 1 }),
      layer: seeded.layer,
      seed: 1,
      index: 0,
    };
    const key = { tonic: 9, mode: 'aeolian' } as const;
    const bench = { meter: METERS['4/4'], meterFragment: 'bar' };
    const none = { A: null, B: null };
    expect(sectionTheme(env, 'A', key, bench, none, none).fragment).toBe(seeded.id);
    // (and each of cells' harmonies, since cells v0.25.0 places some within reach of Synth-pop at entropy 1)
    const rejected = sectionTheme(env, 'A', key, bench, none, none, [
      seeded.id,
      ...HARMONY_FRAGMENTS.map((f) => f.id),
    ]);
    expect(rejected.fragment).toBeNull();
    expect(rejected.theme).toEqual(
      buildTheme({ seed: 1, index: 0, kind: 'A', key, harm: env.style.harm, entropy: 1, a: null }),
    );
  });
});

describe('the band with harmonies carries what JSON keeps (#425)', () => {
  it('over a tour of the presets with entropy rising, learning, a player playing chords: the carried state survives JSON, and plays the same from it', () => {
    for (const seed of [1, 2]) {
      let carried: BandCarried = band.initial;
      for (let bar = 0; bar < 48; bar++) {
        const preset = PRESETS[Math.floor(bar / 8) % PRESETS.length]!;
        const env: BandEnv = {
          seed,
          bar,
          style: { ...preset.style, entropy: (bar % 32) / 32 },
          wish: { tonic: null, mode: presetMode(preset)!, melodic: null },
          offer: null,
          repository: METER_REPOSITORY,
          rhythms: RHYTHM_REPOSITORY,
          harmonies: HARMONY_REPOSITORY,
          layer: EMPTY_LAYER,
          harmonyHeard: [
            { source: 'Ada', bar: Math.max(0, bar - 2), slots: [{ step: 0, degree: bar % 7 }] },
          ],
        };
        const copy = JSON.parse(JSON.stringify(carried)) as BandCarried;
        expect(copy, `seed ${seed}, bar ${bar}`).toEqual(carried);
        const next = band.advance(env, carried, null);
        expect(band.advance(env, copy, null)).toEqual(next);
        carried = next.carried;
      }
      // (the player's chords were filed)
      expect(progressions(carried.plans.layer!).length).toBeGreaterThan(0);
    }
  });
});

describe('the progression each section plays, kept by id, a build’s as a returning theme’s (#735)', () => {
  /** What the composer asked the harmonies with for a theme: `composedHarmony`'s ask, the only query the harmonies answer. */
  interface Asked {
    readonly layer: LearnedLayer | undefined;
    readonly chosen: readonly string[];
    readonly rejected: readonly string[];
    readonly pull: number | undefined;
  }

  /**
   * Every preset × seeds 1 and 2 × 32 bars at entropy 0.3, the app's five repositories wired in: each section as
   * planned, the plans before and after it, and what the composer asked the harmonies for its theme, where it asked.
   */
  const sections = PRESETS.flatMap((preset) =>
    [1, 2].flatMap((seed) => {
      const asked: Asked[] = [];
      const harmonies: HarmonyRepository = {
        ...HARMONY_REPOSITORY,
        query: (point, bench, layer, chosen = [], ask, pull) => {
          asked.push({ layer, chosen, rejected: ask?.exclude ?? [], pull });
          return HARMONY_REPOSITORY.query(point, bench, layer, chosen, ask, pull);
        },
      };
      const style: Style = { ...preset.style, entropy: 0.3 };
      let carried: BandCarried = band.initial;
      const planned = [];
      for (let bar = 0; bar < 32; bar++) {
        const was = carried.plans;
        const from = asked.length;
        carried = band.advance(
          {
            seed,
            bar,
            style,
            swing: presetSwing(preset)!,
            wish: { tonic: null, mode: presetMode(preset)!, melodic: null },
            offer: null,
            repository: METER_REPOSITORY,
            rhythms: RHYTHM_REPOSITORY,
            bassLines: BASS_REPOSITORY,
            leads: LEAD_REPOSITORY,
            harmonies,
            layer: EMPTY_LAYER,
          },
          carried,
          null,
        ).carried;
        const plan = carried.plans.before!;
        if (plan === was.before) continue;
        planned.push({
          preset,
          seed,
          style,
          plan,
          was,
          plans: carried.plans,
          asked: asked.slice(from),
        });
      }
      return planned.filter(({ plan }) => plan.section.index < 32 / SECTION_BARS);
    }),
  );

  /** What the composer's query answers for a section's theme, asked as it asked (`composedHarmony`), read as `sectionTheme` reads it. */
  const answered = ({ seed, style, plan, was }: (typeof sections)[number], ask: Asked) => {
    const { index } = plan.section;
    const bench = {
      meter: plan.meter,
      ...(plan.meterFragment === undefined ? {} : { meterFragment: plan.meterFragment }),
    };
    // (a new song writes its own themes, so a section that starts one asks with no A: #655)
    const a = plan.section.song?.at === 0 && index > 0 ? null : was.themeFragments.A;
    const id = composedHarmony(HARMONY_REPOSITORY, style, bench, {
      at: { kind: plan.theme.kind, index, mode: plan.key.mode, harm: style.harm },
      draw: draw(seed, 'theme', index, 0),
      a: a ?? undefined,
      chosen: ask.chosen,
      rejected: ask.rejected,
      layer: ask.layer,
      pull: ask.pull,
    });
    return id !== undefined && HARMONY_REPOSITORY.read(id, bench.meter, ask.layer) ? id : null;
  };

  it('keeps every section’s progression, by id or null where the tables wrote it, the builds included', () => {
    // (four sections in 32 bars at each preset and seed, but at Blues shuffle: its head and solos are twelve bars long,
    // #777, and play the twelve-bar blues since the owner's ruling of 2026-12-20, so three start in its 32 bars)
    const short = sections.filter((s) => s.preset.name === 'Blues shuffle');
    expect(short).toHaveLength(2 * 3);
    expect(sections).toHaveLength((PRESETS.length - 1) * 2 * 4 + short.length);
    for (const { preset, seed, plan, plans } of sections) {
      const at = `${preset.name}, seed ${seed}, section ${plan.section.index}`;
      expect(plans.progressionFragment, at).not.toBeUndefined();
      // (a returning theme's is the one its kind carries)
      if (plan.theme.kind !== 'build')
        expect(plans.progressionFragment, at).toBe(plans.themeFragments[plan.theme.kind]);
    }
  });

  it('keeps the id the composer’s query returned where it asked, and where a theme returns, the one it returns with', () => {
    for (const s of sections) {
      const { preset, seed, plan, was, plans, asked } = s;
      const at = `${preset.name}, seed ${seed}, section ${plan.section.index}`;
      // (a build is always built afresh, a returning theme only where it is renewed: once at most)
      expect(asked.length, at).toBeLessThanOrEqual(1);
      if (plan.theme.kind === 'build') expect(asked, at).toHaveLength(1);
      if (asked.length === 1) expect(plans.progressionFragment, at).toBe(answered(s, asked[0]!));
      else if (plan.theme.kind !== 'build')
        expect(plans.progressionFragment, at).toBe(was.themeFragments[plan.theme.kind]);
    }
  });

  it('finds a progression for every build, a seed vamp or A’s own where nothing else is on offer', () => {
    // (Acid's, Happy hardcore's and Elektro's builds found none but A's before the owner's ruling of 2026-12-20, and the
    // tables wrote them; now each plays A's)
    const builds = sections.filter((s) => s.plan.theme.kind === 'build');
    expect(
      builds.map(
        (s) =>
          `${s.preset.name}, seed ${s.seed}, §${s.plan.section.index}: ${s.plans.progressionFragment}`,
      ),
    ).toEqual([
      'Techno, seed 1, §2: tonic_vamp',
      // (the fourth before #761 drew a mode's vamps in the order cells' ask gives them)
      'Techno, seed 2, §2: vamp_to_the_seventh',
      'Acid, seed 1, §2: tonic_vamp',
      'Acid, seed 2, §2: tonic_vamp',
      'Happy hardcore, seed 1, §2: axis_progression',
      // (the axis progression before cells v0.40.0, where an area's edge is blended over a reach, yggi/cells decision 145: Pop's authentic cadence is on offer at Happy hardcore)
      'Happy hardcore, seed 2, §2: authentic_cadence',
      'Elektro, seed 1, §2: axis_progression',
      'Elektro, seed 2, §2: axis_progression',
    ]);
  });
});
