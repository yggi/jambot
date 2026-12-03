import { METERS, type Meter, alteredDegree, heightOf, stepsOf, wrap } from '@jambot/theory';
import { usesOf } from '@yggi/cells/library';
import { describe, expect, it } from 'vitest';
import { MOTIF_FRAGMENTS } from './library.ts';
import { type BandCarried, type BandEnv, band } from './band.ts';
import { type Bench, COMPOSER } from './facet.ts';
import { SECTION_BARS } from './form.ts';
import { EMPTY_LAYER, type LearnedLayer } from './layer.ts';
import { keyHelix } from './key.ts';
import {
  LEAD_REPOSITORY,
  MOTIF_LEADS,
  leadFormAt,
  ownFormOf,
  leadRepository,
  leadText,
  readLead,
} from './lead-lines.ts';
import { type LeadNote, composedLead } from './lead-query.ts';
import { stylePoint } from './meter-query.ts';
import type { HeardNote } from './muse.ts';
import { SOLOIST, leadOf } from './muse-lead.ts';
import { BY, VARIES } from '@yggi/cells/repository';
import { pullOf } from './novelty.ts';
import { LEAD_TAG } from './plan.ts';
import { METER_REPOSITORY, keptLayer, presetSwing } from './repository.ts';
import keptTwinkle from './kept-twinkle.fixture.json';
import { RHYTHM_REPOSITORY } from './rhythms.ts';
import { BASS_REPOSITORY } from './bass-lines.ts';
import { PRESETS, PROTOTYPE_PRESETS, type Style, holding, writtenStyle } from './style.ts';
import { holdingSwing } from './swing.ts';
import { presetMode } from './mode-repository.ts';
import {
  LOOKAHEAD,
  type TimedEvent,
  type TransportCarried,
  type TransportEnv,
  clockOfTransport,
  transport,
} from './transport.ts';

const range = (n: number) => [...Array(n).keys()];
/** The lead's repository without cells' motifs: what the layer files alone, which most of these tests measure. */
const FILED = leadRepository([]);
const byName = (name: string) => PROTOTYPE_PRESETS.find((p) => p.name === name)!;
const SYNTH_POP = byName('Synth-pop');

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

/** Each preset held at entropy 0, swung as it is, 2 seeds, with cells' meters and rhythms and an empty layer. */
const held = (extra: Partial<TransportEnv> = {}) =>
  PROTOTYPE_PRESETS.flatMap((preset) =>
    [0, 1].map((seed) =>
      events({
        seed,
        start: 1,
        track: holding({ ...preset.style, entropy: 0 }),
        wish: { tonic: null, mode: presetMode(preset)!, melodic: null },
        swing: holdingSwing(presetSwing(preset)!),
        repository: METER_REPOSITORY,
        rhythms: RHYTHM_REPOSITORY,
        layer: EMPTY_LAYER,
        ...extra,
      }),
    ),
  ).flat();

/** Main's events as `layer.test.ts` and `bass-loop.test.ts` record them: every part, the presets held at entropy 0. */
const MAIN_STILL = [13746, 'e11d5505'] as const;

describe('the lead in the loop with no seed and nothing filed plays what main plays (#424)', () => {
  const lead = (all: readonly TimedEvent[]) => all.filter((e) => e.event.part === 'lead');

  it('plays every event main plays with the lead lines and an empty layer, nobody playing: 13,746, each to 1e-9 s, over 8 presets × 2 seeds × 32 bars', () => {
    const loop = held({ leads: FILED });
    expect([loop.length, hashOf(loop)]).toEqual(MAIN_STILL);
  });

  it('plays every lead event the bass’s loop plays, with the bass lines beside it', () => {
    const bass = held({ bassLines: BASS_REPOSITORY });
    const both = held({ bassLines: BASS_REPOSITORY, leads: FILED });
    expect([both.length, hashOf(both)]).toEqual([bass.length, hashOf(bass)]);
    expect(lead(both).length).toBeGreaterThan(0);
  });
});

/** The band over `bars` bars at one style, every bar and the carried state after each. */
function play(
  bars: number,
  style: Style,
  extra: Partial<BandEnv> = {},
  seed = 1,
  preset = SYNTH_POP,
) {
  let carried: BandCarried = band.initial;
  return range(bars).map((bar) => {
    const next = band.advance(
      {
        seed,
        bar,
        style,
        swing: presetSwing(preset)!,
        wish: { tonic: null, mode: presetMode(preset)!, melodic: null },
        offer: null,
        repository: METER_REPOSITORY,
        rhythms: RHYTHM_REPOSITORY,
        leads: FILED,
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

/** Each section's lead line, `-` where the lead plays its own. */
const leadsOf = (run: ReturnType<typeof play>) =>
  range(run.length / SECTION_BARS).map(
    (s) => run[s * SECTION_BARS]!.carried.plans.leadFragment ?? '-',
  );

/** The motifs the composer draws among at a style and bench where nothing plays (#540): each a draw of a hundred takes. */
const offeredLeads = (style: Style, bench: Bench) =>
  new Set(
    range(100).map((i) =>
      composedLead(
        LEAD_REPOSITORY,
        style,
        bench,
        undefined,
        EMPTY_LAYER,
        [],
        [],
        pullOf(0),
        i / 100,
      ),
    ),
  );

/** The bars of a run that start a phrase (bar 0 or 4 of a section) of the line `id`, and where the lead plays. */
const phraseStarts = (run: ReturnType<typeof play>, id: string) =>
  range(run.length).filter(
    (b) =>
      b % 4 === 0 &&
      run[b - (b % SECTION_BARS)]!.carried.plans.leadFragment === id &&
      run[b]!.bar.written.some((n) => n.part === 'lead'),
  );

/** A layer's lead lines. */
const leadLines = (layer: LearnedLayer) =>
  layer.filed.filter((f) => f.fragment.association.some((p) => p.facet === 'lead'));

/** Ada's motif in A minor, a bar of it: A C B E D, each held to the next. */
const ADA = [69, 72, 71, 76, 74];
const ADA_STEPS = [0, 4, 6, 8, 12];
/** Ada's motif as a line: degrees from her first note. */
const ADA_LINE: LeadNote[] = [0, 2, 1, 4, 3].map((degree, i) => ({
  step: ADA_STEPS[i]!,
  degree,
  alter: 0,
}));

/**
 * The layer after a song at Synth-pop at entropy 0.3 in which a player played Ada's motif `shift` semitones moved, in
 * the second half of its second section, answering the lead's phrase there, and the 2 sections after.
 */
function song(
  seed = 3,
  source = 'Ada',
  shift = 0,
  melody: readonly (readonly (readonly [step: number, note: number])[])[] = [
    ADA.map((n, i) => [ADA_STEPS[i]!, n] as const),
  ],
): LearnedLayer {
  const sections = 2;
  // (the melody's bars in turn, over the second half of the second section; a melody longer than that, once, from the
  // section's first bar: the section's last two bars are judged after it is filed, so a phrase that ends with it loses them)
  const length = Math.max(SECTION_BARS / 2, melody.length);
  const first = melody.length > SECTION_BARS / 2 ? SECTION_BARS : SECTION_BARS + SECTION_BARS / 2;
  const played: HeardNote[] = range(length).flatMap((k) => {
    const bar = first + k;
    const notes = melody[k % melody.length]!;
    return notes.map(([step, note], i) => ({
      note: note + shift,
      velocity: 96,
      source,
      position: bar * 16 + step,
      end: bar * 16 + (notes[i + 1]?.[0] ?? 16),
    }));
  });
  const env: TransportEnv = {
    seed,
    start: 1,
    track: holding({ ...SYNTH_POP.style, entropy: 0.3 }),
    swing: holdingSwing(presetSwing(SYNTH_POP)!),
    wish: { tonic: null, mode: presetMode(SYNTH_POP)!, melodic: null },
    repository: METER_REPOSITORY,
    rhythms: RHYTHM_REPOSITORY,
    leads: FILED,
    layer: EMPTY_LAYER,
  };
  let carried: TransportCarried | null = transport.initial;
  let waiting = [...played];
  for (let now = env.start - 0.1; ; now += 0.1) {
    const head = carried?.head.step ?? 0;
    const heard = waiting.filter((n) => n.position < head);
    waiting = waiting.filter((n) => n.position >= head);
    carried = transport.advance(env, carried, { now, until: now + LOOKAHEAD, heard }).carried!;
    if (carried.head.step > clockOfTransport(carried).barStart((sections + 2) * SECTION_BARS + 1))
      return carried.source.plans.layer!;
  }
}

describe('the Muse files a player’s motif as a lead line, and it comes back in a later song (#424)', () => {
  const layer = song();
  const ada = leadLines(layer).find((f) => f.meta.source === 'Ada')!;

  it('files the motif a player played over a section under the player’s name, as degrees from the first note over the key', () => {
    expect(ada.fragment.id).toBe('Ada song 3, bar 8');
    expect(ada.meta).toEqual({ source: 'Ada', created: 'song 3, bar 8', tags: [LEAD_TAG] });
    expect(ada.fragment.text).toBe(leadText(ADA_LINE, 16));
    expect(ada.fragment.association).toEqual([
      {
        point: stylePoint(writtenStyle({ ...SYNTH_POP.style, entropy: 0.3 })),
        weight: expect.any(Number),
        facet: 'lead',
      },
    ]);
  });

  it('files the lead’s own phrase of that section beside it, which the player answered', () => {
    const own = leadLines(layer).find((f) => f.meta.source === SOLOIST)!;
    expect(own.fragment.id).toBe('soloist song 3, bar 8');
    expect(leadLines(layer).map((f) => f.meta.source)).toEqual([SOLOIST, 'Ada']);
  });

  it('plays it in a later song, from the stored layer after a reload, at a style point near it, within 8 sections at entropy 0.3', () => {
    const reloaded = JSON.parse(JSON.stringify(layer)) as LearnedLayer;
    const near: Style = { ...SYNTH_POP.style, sync: SYNTH_POP.style.sync + 0.05, entropy: 0.3 };
    for (const seed of [5, 6, 7]) {
      const run = play(8 * SECTION_BARS, near, { layer: reloaded }, seed);
      expect(leadsOf(run), `seed ${seed}`).toContain(ada.fragment.id);
      // a phrase's first bar in a section of it plays the motif: its notes on its steps, each its degree from the first
      const starts = phraseStarts(run, ada.fragment.id);
      expect(starts.length, `seed ${seed}`).toBeGreaterThan(0);
      for (const at of starts) {
        const bar = run[at]!.bar;
        expect(
          leadOf(
            bar.written.filter((n) => n.part === 'lead'),
            bar.plan.key,
          ),
        ).toEqual(ADA_LINE);
      }
    }
  });

  it('plays the line in the form found at Synth-pop, cells’ sentence: the call, the call a degree up, the call mirrored, the call backwards (#547 rung 4)', () => {
    const run = play(4 * SECTION_BARS, { ...SYNTH_POP.style, entropy: 0.3 }, { layer }, 5);
    expect(leadFormAt(stylePoint(SYNTH_POP.style)).id).toBe('sentence');
    const at = phraseStarts(run, ada.fragment.id)[0]!;
    expect(at).toBeDefined();
    const bars = range(4).map((k) => run[at + k]!.bar);
    const lead = (k: number) => bars[k]!.written.filter((n) => n.part === 'lead');
    expect(leadOf(lead(0), bars[0]!.plan.key)).toEqual(ADA_LINE);
    // the presentation heard as one line: its second bar's notes a degree above the call's, but its last, which the
    // phrase's cadence closes on a chord tone
    const both = leadOf(
      [...lead(0), ...lead(1).map((n) => ({ ...n, step: n.step + 16 }))],
      bars[0]!.plan.key,
    );
    expect(both.slice(ADA_LINE.length, -1)).toEqual(
      ADA_LINE.slice(0, -1).map((n) => ({ ...n, step: n.step + 16, degree: n.degree + 1 })),
    );
    // the continuation: the call mirrored about its first note, then backwards, on its own onsets
    const third = leadOf(
      [...lead(0), ...lead(2).map((n) => ({ ...n, step: n.step + 32 }))],
      bars[0]!.plan.key,
    );
    expect(third.slice(ADA_LINE.length).map((n) => n.step)).toEqual(
      ADA_LINE.map((n) => n.step + 32),
    );
    expect(third.slice(ADA_LINE.length, -1).map((n) => n.degree)).toEqual(
      ADA_LINE.slice(0, -1).map((n) => -n.degree || 0),
    );
  });
});

/** Twinkle's first two bars in A minor, eighths, the last of each held: A A E E F F E, D D C C B B A. */
const TWINKLE = [
  [69, 69, 76, 76, 77, 77, 76],
  [74, 74, 72, 72, 71, 71, 69],
].map((bar) => bar.map((note, i) => [2 * i, note] as const));
/** Twinkle's two bars as one line: degrees from its first note, over two bars. */
const TWINKLE_LINE: LeadNote[] = [0, 0, 4, 4, 5, 5, 4, 3, 3, 2, 2, 1, 1, 0].map((degree, i) => ({
  step: 2 * i + (i >= 7 ? 2 : 0),
  degree,
  alter: 0,
}));

describe('the Muse files a player’s phrase of two bars as one line, and it comes back whole (#580, rung 3)', () => {
  const layer = song(3, 'Bo', 0, TWINKLE);
  const bo = leadLines(layer).find((f) => f.meta.source === 'Bo')!;

  it('files Twinkle’s two bars, played twice, as one line of two bars: since rung 4 the call and answer over twinkle, its answer wonder', () => {
    expect(bo.fragment.text).toBe(
      [
        '&twinkle from kinderlied &key',
        '&wonder from kinderlied &key',
        '&lead from call_and_answer(answer=&wonder) &twinkle',
      ].join('\n'),
    );
    // (it plays the notes the line of rung 3 played: Twinkle starts on the tonic, so its degrees of the key are its own)
    expect(FILED.read(bo.fragment.id, METERS['4/4'], layer)).toEqual({
      bars: 2,
      notes: TWINKLE_LINE,
    });
  });

  it('plays it in a later song, both its bars in turn, at a style point near it, its last note the cadence’s', () => {
    const near: Style = { ...SYNTH_POP.style, sync: SYNTH_POP.style.sync + 0.05, entropy: 0.3 };
    let heard = 0;
    for (const seed of [5, 6, 7]) {
      const run = play(8 * SECTION_BARS, near, { layer }, seed);
      for (const at of phraseStarts(run, bo.fragment.id)) {
        const [one, two] = [run[at]!.bar, run[at + 1]!.bar];
        const lead = (bar: typeof one) => bar.written.filter((n) => n.part === 'lead');
        // (every note but the last, which the phrase's cadence closes on a chord tone, as it closes an answer's)
        const played = leadOf(
          [...lead(one), ...lead(two).map((n) => ({ ...n, step: n.step + 16 }))],
          one.plan.key,
        );
        expect(played.slice(0, -1), `seed ${seed}, bar ${at}`).toEqual(TWINKLE_LINE.slice(0, -1));
        expect(played.at(-1)?.step).toBe(TWINKLE_LINE.at(-1)!.step);
        heard++;
      }
    }
    expect(heard).toBeGreaterThan(0);
  });

  it('takes a seed motif of two bars no more than before: only a phrase the Muse filed', () => {
    const run = play(4 * SECTION_BARS, { ...SYNTH_POP.style, entropy: 0.3 }, {}, 5);
    expect(
      leadsOf(run).every((id) => id === '-' || FILED.read(id, METERS['4/4'])?.bars === 1),
    ).toBe(true);
  });
});

/** Twinkle whole in A minor, six bars of eighths: its call, its answer, its bridge twice, its call and answer again. */
const TWINKLE_WHOLE = [
  [69, 69, 76, 76, 77, 77, 76],
  [74, 74, 72, 72, 71, 71, 69],
  [76, 76, 74, 74, 72, 72, 71],
  [76, 76, 74, 74, 72, 72, 71],
  [69, 69, 76, 76, 77, 77, 76],
  [74, 74, 72, 72, 71, 71, 69],
].map((bar) => bar.map((note, i) => [2 * i, note] as const));

describe('the Muse files Twinkle played whole as the ternary over twinkle, and it comes back (#580, rung 4)', () => {
  const layer = song(3, 'Cy', 0, TWINKLE_WHOLE);
  const cy = leadLines(layer).find((f) => f.meta.source === 'Cy')!;

  it('files its six bars as the form over the seed’s motifs, in the key’s own degrees, unvaried', () => {
    expect(cy.fragment.text).toBe(
      [
        '&twinkle from kinderlied &key',
        '&wonder from kinderlied &key',
        '&lead from ternary(answer=&wonder) &twinkle',
      ].join('\n'),
    );
    expect(FILED.read(cy.fragment.id, METERS['4/4'], layer)?.bars).toBe(6);
    expect(FILED.keyed?.(cy.fragment.id, layer)).toBe(true);
    expect(
      FILED.vary?.(cy.fragment.id, { meter: METERS['4/4'], meterFragment: 'bar' }, 0.5, layer),
    ).toBeNull();
  });

  it('plays it in a later song: six bars in turn, Twinkle’s notes on their steps, every second bar’s last the cadence’s', () => {
    const near: Style = { ...SYNTH_POP.style, sync: SYNTH_POP.style.sync + 0.05, entropy: 0.3 };
    const whole = readLead(cy.fragment.text, METERS['4/4'])!.notes;
    const fromFirst = whole.map((n) => ({ ...n, degree: n.degree - whole[0]!.degree }));
    let heard = 0;
    for (const seed of [5, 6, 7]) {
      const run = play(8 * SECTION_BARS, near, { layer }, seed);
      for (const at of phraseStarts(run, cy.fragment.id).filter((b) => b % SECTION_BARS === 0)) {
        const bars = range(6).map((k) => run[at + k]!.bar);
        const played = leadOf(
          bars.flatMap((bar, k) =>
            bar.written
              .filter((n) => n.part === 'lead')
              .map((n) => ({ ...n, step: n.step + 16 * k })),
          ),
          bars[0]!.plan.key,
        );
        // (but the last note of every second bar, which the phrase grammar closes on a chord tone, as it closes bars 2 and 4)
        const cadence = (n: LeadNote) =>
          fromFirst.some((m, i) => m.step === n.step && (fromFirst[i + 1]?.step ?? 96) % 32 === 0);
        expect(
          played.filter((n) => !cadence(n)),
          `seed ${seed}, bar ${at}`,
        ).toEqual(fromFirst.filter((n) => !cadence(n)));
        expect(played.map((n) => n.step)).toEqual(fromFirst.map((n) => n.step));
        heard++;
      }
    }
    expect(heard).toBeGreaterThan(0);
  });
});

describe('a layer kept at cells v0.24.0, holding the filed Twinkle, loads as it was kept: cells reads no retired id before 1.0.0 (yggi/cells#643)', () => {
  // (the fixture: on main at cells v0.24.0, `song(3, 'Cy', 0, TWINKLE_WHOLE)`'s layer through JSON, and the leads the
  // band played with it over 16 bars near Synth-pop at entropy 0, seed 1)
  const kept = keptTwinkle.layer as unknown as LearnedLayer;
  const style: Style = { ...SYNTH_POP.style, sync: SYNTH_POP.style.sync + 0.05, entropy: 0 };

  it('plays another lead than it did: its texts take ids cells refuses now', () => {
    const loaded = keptLayer(kept);
    expect(loaded.filed.find((f) => f.meta.source === 'Cy')!.fragment.text).toMatch(
      /^&twinkle from twinkle &key$/m,
    );
    const run = play(16, style, { layer: loaded }, 1);
    expect(run.map(({ carried }) => carried.plans.leadFragment ?? '-')).not.toEqual(
      keptTwinkle.leads,
    );
  });
});

describe('the lead is the generator on a miss, filed only where the players answered it (#424)', () => {
  it('finds no line with no seed and nothing filed, plays its own, and files nothing of it where nobody played', () => {
    const run = play(4 * SECTION_BARS, { ...SYNTH_POP.style, entropy: 0.3 });
    expect(leadsOf(run)).toEqual(['-', '-', '-', '-']);
    expect(leadLines(run.at(-1)!.carried.plans.layer!)).toEqual([]);
  });

  it('files nothing of a player who plays the motif in the bass’s register, three octaves down: a bass line is filed as one', () => {
    expect(leadLines(song(3, 'Bo', -36))).toEqual([]);
  });
});

describe('the composer tires of a lead line: varies it by lift or turn over, then rejects it (#424)', () => {
  const point = stylePoint(writtenStyle({ ...SYNTH_POP.style, entropy: 1 }));
  const seeded = FILED.file!(EMPTY_LAYER, {
    notes: ADA_LINE,
    bench: { meter: METERS['4/4'], meterFragment: 'bar' },
    point,
    source: 'Ada',
    created: 'song 0, bar 0',
    tags: [LEAD_TAG],
  });
  const run = play(10 * SECTION_BARS, { ...SYNTH_POP.style, entropy: 1 }, { layer: seeded.layer });
  const lines = leadsOf(run);
  const layer = run.at(-1)!.carried.plans.layer!;

  it('plays the line 3 sections at entropy 1, a variation of it the next 3, then rejects both', () => {
    expect(lines.slice(0, 3)).toEqual([seeded.id, seeded.id, seeded.id]);
    const variation = lines[3]!;
    expect(variation).not.toBe(seeded.id);
    expect(lines.slice(3, 6)).toEqual([variation, variation, variation]);
    expect(lines.slice(6)).not.toContain(seeded.id);
    expect(lines.slice(6)).not.toContain(variation);
  });

  it('files the variation by the composer, naming the line it varies and the operator: lift or turn over', () => {
    const v = layer.filed.find((f) => f.fragment.id === lines[3])!;
    expect(v.meta[VARIES]).toBe(seeded.id);
    expect(v.meta.source).toBe(COMPOSER);
    expect(v.meta[BY]).toMatch(/^(transpose &lead 2|invert &lead)$/);
    expect(v.meta.tags).toEqual([LEAD_TAG]);
  });
});

describe('cells’ motifs are the lead’s lines (#520)', () => {
  /**
   * Each preset's own motif, the one cells wrote at its point, else the nearest: the one the composer takes asked without
   * a draw, and the likeliest of those on offer it draws among (#540).
   */
  const MOTIFS: Record<string, string> = {
    'Synth-pop': 'hook',
    Techno: 'octaves',
    'Deep house': 'sigh',
    Ambient: 'rising',
    'Lo-fi hip hop': 'lazy',
    Funk: 'riff',
    'Bossa nova': 'tresillo',
    'Swing jazz': 'bebop',
    'Electro swing': 'gypsy',
    Spooky: 'diesIrae',
    Kinderlied: 'kinderlied/twinkle',
    // (the four cut from cells' examples at v0.23.0, yggi/cells#572; Acid has no motif of its own, and plays the
    // nearest, the pulse, 0.17 away)
    Acid: 'pulse',
    'Happy hardcore': 'raveHook',
    Elektro: 'sequencer',
    'Dark ambient': 'ghostPhrase',
    // (the eight of cells v0.24.0, each its piece's or its own, yggi/cells#675 and #679)
    Baroque: 'royalTheme',
    'Blues shuffle': 'bluesRiff',
    'Sea shanty': 'drunkenSailor',
    Chiptune: 'korobeinikiBar',
    Salsa: 'guajeo',
    Waltz: 'waltzBar',
    March: 'march',
    'Trip-hop': 'smoke',
    // (cells' Pop of v0.31.0, yggi/cells#947, #764: Synth-pop's hook, which gains its point)
    Pop: 'hook',
  };

  /**
   * The form each preset's lead plays its motif in (#547 rung 4; the owner, 2026-11-09: "form follows idiom"): the one
   * cells finds at its point (yggi/cells#371), call and answer where none lies within the miss distance (Techno, Chiptune).
   */
  const FORMS: Record<string, string> = {
    'Synth-pop': 'sentence',
    Techno: 'call_and_answer',
    'Deep house': 'sentence',
    Ambient: 'period',
    'Lo-fi hip hop': 'AABA',
    Funk: 'call_and_answer',
    'Bossa nova': 'AABA',
    'Swing jazz': 'AABA',
    'Electro swing': 'AABA',
    Spooky: 'AABA',
    Kinderlied: 'ternary',
    Acid: 'call_and_answer',
    'Happy hardcore': 'sentence',
    Elektro: 'sentence',
    'Dark ambient': 'period',
    // (the eight of cells v0.24.0: Chiptune's nearest form, the sentence, lies 0.307 away, a miss)
    Baroque: 'sentence',
    'Blues shuffle': 'call_and_answer',
    'Sea shanty': 'rounded_binary',
    Chiptune: 'call_and_answer',
    Salsa: 'call_and_answer',
    Waltz: 'sentence',
    March: 'rounded_binary',
    'Trip-hop': 'call_and_answer',
    // (Pop of cells v0.31.0: the sentence, as Synth-pop's, 0.104 from its point, #764)
    Pop: 'sentence',
  };
  /** Each form's second bar, as degrees from its call: the answer two down, the presentation's or the antecedent's one up, AABA's A again. */
  const SECOND: Record<string, number> = {
    call_and_answer: -2,
    sentence: 1,
    period: 1,
    AABA: 0,
    ternary: -2,
    rounded_binary: 1,
  };

  it('plays each preset’s motif in the form found at its point: Techno and Chiptune, misses, in call and answer', () => {
    expect(Object.keys(FORMS)).toEqual(PRESETS.map((p) => p.name));
    expect(PRESETS.map((p) => [p.name, leadFormAt(stylePoint(p.style)).id])).toEqual(
      Object.entries(FORMS),
    );
  });

  it('plays a motif on offer at each preset’s point in every section, held at entropy 0, its own at seed 1 or 2, its phrase’s first bar the motif’s shape and its second its form’s: in 4/4, and the Dies irae in Spooky’s 5/4', () => {
    expect(Object.keys(MOTIFS)).toEqual(PRESETS.map((p) => p.name));
    expect(MOTIFS['Spooky']).toBe('diesIrae');
    for (const preset of PRESETS) {
      const second = SECOND[FORMS[preset.name]!]!;
      const style = { ...preset.style, entropy: 0 };
      const opened = [1, 2].map((seed) => {
        const at = `${preset.name}, seed ${seed}`;
        const run = play(4 * SECTION_BARS, style, { leads: LEAD_REPOSITORY }, seed, preset);
        // (the motif drawn where the song starts, then held)
        const id = leadsOf(run)[0]!;
        expect(leadsOf(run), at).toEqual([id, id, id, id]);
        const meter = run[0]!.bar.plan.meter;
        if (preset.name === 'Spooky') expect(meter).toEqual(METERS['5/4']);
        const bench = { meter, meterFragment: run[0]!.bar.plan.meterFragment };
        // (asked without a draw, the preset's own; drawn, one on offer there)
        expect(composedLead(LEAD_REPOSITORY, style, bench, undefined, EMPTY_LAYER), at).toBe(
          MOTIFS[preset.name],
        );
        expect([...offeredLeads(style, bench)], at).toContain(id);
        playsPhrases(run, id, meter, second, at);
        return id;
      });
      // (the nearest, the likeliest draw, opens at one of the two seeds at least: the Dies irae at Spooky among them)
      expect(opened, preset.name).toContain(MOTIFS[preset.name]);
    }
  });

  /** A run's phrases of the motif `id`: each first bar the motif's shape from its own degree, its second its form's. */
  function playsPhrases(
    run: ReturnType<typeof play>,
    id: string,
    meter: Meter,
    second: number,
    name: string,
  ) {
    const line = LEAD_REPOSITORY.read(id, meter, EMPTY_LAYER)!.notes;
    const first = line[0]!.degree;
    // (each section's start: a form of six or eight bars starts only there)
    const starts = phraseStarts(run, id).filter((b) => b % SECTION_BARS === 0);
    expect(starts.length, name).toBeGreaterThan(0);
    for (const at of starts) {
      const bar = run[at]!.bar;
      // (degrees from the first note, as they sound from the motif's own degree of the key: a note off the key spelled
      // either way, the wail's sharp on the degree below or the flat on the one above `leadOf` reads)
      const sounding = (notes: readonly LeadNote[]) =>
        notes.map(({ step, degree, alter }) => ({
          step,
          height: heightOf(keyHelix(bar.plan.key), degree + first) + alter,
        }));
      expect(
        sounding(
          leadOf(
            bar.written.filter((n) => n.part === 'lead'),
            bar.plan.key,
          ),
        ),
        `${name}, bar ${at}`,
      ).toEqual(sounding(line.map((n) => ({ ...n, degree: n.degree - first }))));
      // from the motif's own degree of the key, as cells writes it (#529): the Dies irae from the third
      const opening = bar.written
        .filter((n) => n.part === 'lead')
        .reduce((a, b) => (b.step < a.step || (b.step === a.step && b.note > a.note) ? b : a));
      const played = alteredDegree(keyHelix(bar.plan.key), opening.note)!;
      expect(
        [wrap(played.degree, 7), played.accidental],
        `${name}, bar ${at}: its first degree`,
      ).toEqual([wrap(first, 7), line[0]!.alter]);
      // and the next its form's second bar (#520, rung 2; #547 rung 4), heard with the call as one line; its last note
      // the cadence's (but a tune its own document plays in a form, Kinderlied's twinkle, the next test's)
      if (ownFormOf(id)) continue;
      const steps = stepsOf(meter);
      const both = leadOf(
        [
          ...bar.written.filter((n) => n.part === 'lead'),
          ...run[at + 1]!.bar.written.filter((n) => n.part === 'lead').map((n) => ({
            ...n,
            step: n.step + steps,
          })),
        ],
        bar.plan.key,
      );
      expect(sounding(both.slice(line.length, -1)), `${name}, bar ${at + 1}`).toEqual(
        sounding(
          line
            .slice(0, -1)
            .map((n) => ({ ...n, step: n.step + steps, degree: n.degree - first + second })),
        ),
      );
    }
  }

  it('plays Kinderlied’s twinkle in its own form, the ternary song with wonder its answer, at entropy 0, seeds 1 and 2, 32 bars: every section Twinkle whole, call, wonder, wonder a degree up twice, call, wonder (#547 rung 4, yggi/cells#692)', () => {
    const kinderlied = PRESETS.find((p) => p.name === 'Kinderlied')!;
    // (the tune's own document plays it so, cells' `usesOf`: its form beats the one the style finds, decision 082 ruling 4)
    expect(usesOf('kinderlied/twinkle')).toEqual([
      { id: 'ternary', args: { answer: 'kinderlied/wonder' } },
    ]);
    for (const seed of [1, 2]) {
      const run = play(
        4 * SECTION_BARS,
        { ...kinderlied.style, entropy: 0 },
        { leads: LEAD_REPOSITORY },
        seed,
        kinderlied,
      );
      expect(leadsOf(run), `seed ${seed}`).toEqual(range(4).map(() => 'kinderlied/twinkle'));
      const meter = run[0]!.bar.plan.meter;
      const steps = stepsOf(meter);
      const line = (id: string) => LEAD_REPOSITORY.read(id, meter, EMPTY_LAYER)!.notes;
      const twinkle = line('kinderlied/twinkle');
      const wonder = line('kinderlied/wonder');
      const up = (notes: readonly LeadNote[]) => notes.map((n) => ({ ...n, degree: n.degree + 1 }));
      // (each bar's line, in the key's degrees from the call's first note)
      const WHOLE = [twinkle, wonder, up(wonder), up(wonder), twinkle, wonder];
      // (each bar the lead comes in at: a section's start, or a phrase's where it rested before, `leadRests`; the form
      // plays from there to the section's end, its lap again after its sixth bar)
      const plays = (b: number) => run[b]?.bar.written.some((n) => n.part === 'lead') ?? false;
      const starts = phraseStarts(run, 'kinderlied/twinkle').filter(
        (b) => b % SECTION_BARS === 0 || !plays(b - 1),
      );
      expect(starts.length, `seed ${seed}`).toBeGreaterThan(0);
      let bars = 0;
      for (const at of starts) {
        const call = leadOf(
          run[at]!.bar.written.filter((n) => n.part === 'lead'),
          run[at]!.bar.plan.key,
        );
        range(SECTION_BARS - (at % SECTION_BARS)).forEach((k) => {
          const bar = WHOLE[k % WHOLE.length]!;
          bars++;
          const heard = leadOf(
            [
              ...run[at]!.bar.written.filter((n) => n.part === 'lead'),
              ...run[at + k]!.bar.written.filter((n) => n.part === 'lead').map((n) => ({
                ...n,
                step: n.step + steps,
              })),
            ],
            run[at]!.bar.plan.key,
          ).slice(call.length);
          // (but the last note of bars 2, 4 and 6, which the phrase's cadence closes on a chord tone)
          const cadenced = k % 2 === 1;
          const want = bar.map((n) => ({
            ...n,
            step: n.step + steps,
            degree: n.degree - twinkle[0]!.degree,
          }));
          expect(cadenced ? heard.slice(0, -1) : heard, `seed ${seed}, bar ${at + k}`).toEqual(
            cadenced ? want.slice(0, -1) : want,
          );
          expect(
            heard.map((n) => n.step),
            `seed ${seed}, bar ${at + k}`,
          ).toEqual(want.map((n) => n.step));
        });
      }
      // (every bar the lead plays in the 32 is one of these)
      expect(bars, `seed ${seed}`).toBe(range(run.length).filter(plays).length);
    }
  });

  it('holds every motif of cells, each preset’s among them', () => {
    expect(MOTIF_LEADS.map((f) => f.id).sort()).toEqual(MOTIF_FRAGMENTS.map((f) => f.id).sort());
    expect(MOTIF_LEADS.map((f) => f.id)).toEqual(expect.arrayContaining(Object.values(MOTIFS)));
  });
});

/**
 * A song at Synth-pop, entropy 0.3, in which a player plays `bars` (each a list of [step, note]) once each from bar 12,
 * the second half of the second section, with cells' motifs in the lead's repository: each section's lead line, and the
 * layer after `sections` sections.
 */
function heardSong(
  seed: number,
  bars: readonly (readonly (readonly [step: number, note: number])[])[],
  sections = 4,
): {
  readonly leads: readonly string[];
  readonly layer: LearnedLayer;
  readonly run: readonly TransportCarried[];
} {
  const played: HeardNote[] = bars.flatMap((notes, k) =>
    notes.map(([step, note], i) => ({
      note,
      velocity: 96,
      source: 'Bo',
      position: (12 + k) * 16 + step,
      end: (12 + k) * 16 + (notes[i + 1]?.[0] ?? 16),
    })),
  );
  const env: TransportEnv = {
    seed,
    start: 1,
    track: holding({ ...SYNTH_POP.style, entropy: 0.3 }),
    swing: holdingSwing(presetSwing(SYNTH_POP)!),
    wish: { tonic: null, mode: presetMode(SYNTH_POP)!, melodic: null },
    repository: METER_REPOSITORY,
    rhythms: RHYTHM_REPOSITORY,
    leads: LEAD_REPOSITORY,
    layer: EMPTY_LAYER,
  };
  let carried: TransportCarried | null = transport.initial;
  let waiting = [...played];
  const leads: string[] = [];
  const run: TransportCarried[] = [];
  for (let now = env.start - 0.1; ; now += 0.1) {
    const head = carried?.head.step ?? 0;
    const heard = waiting.filter((n) => n.position < head);
    waiting = waiting.filter((n) => n.position >= head);
    carried = transport.advance(env, carried, { now, until: now + LOOKAHEAD, heard }).carried!;
    run.push(carried);
    const section = Math.floor(carried.head.step / 16 / SECTION_BARS);
    if (leads.length === section) leads.push(carried.source.plans.leadFragment ?? '-');
    if (carried.head.step > clockOfTransport(carried).barStart(sections * SECTION_BARS))
      return { leads, layer: carried.source.plans.layer!, run };
  }
}

/** Twinkle's opening bar in A minor, as a player plays it: A A E E F F E, eighths, the last held. */
const TWINKLE_OPENING = TWINKLE[0]!;

describe('the Muse finds a motif a player plays again, and the band plays it back (#547 rung 6)', () => {
  it('knows Twinkle’s opening bar, played twice at Synth-pop, as kinderlied/twinkle, and files no line of her own for it, seeds 1 and 2', () => {
    for (const seed of [1, 2]) {
      const { layer } = heardSong(seed, [TWINKLE_OPENING, TWINKLE_OPENING]);
      expect(
        leadLines(layer).filter((f) => f.meta.source === 'Bo'),
        `seed ${seed}`,
      ).toEqual([]);
      // (heard as the motif it is: its use learned at the point it was heard at)
      expect(
        layer.points.filter((p) => p.id === 'kinderlied/twinkle').map((p) => p.facet),
        `seed ${seed}`,
      ).toEqual(['lead']);
      expect(JSON.stringify(layer).length, `seed ${seed}`).toBeLessThan(16_000);
    }
  });

  it('plays it back in the next section, seeds 1 and 2: a motif whose own form is the ternary, wonder its answer, as rung 4 plays it', () => {
    for (const seed of [1, 2]) {
      const { leads } = heardSong(seed, [TWINKLE_OPENING, TWINKLE_OPENING]);
      // (heard in the second section, filed at the third's start, which plays it)
      expect(leads.slice(0, 3), `seed ${seed}`).toEqual(['hook', 'hook', 'kinderlied/twinkle']);
    }
    expect(usesOf('kinderlied/twinkle')).toEqual([
      { id: 'ternary', args: { answer: 'kinderlied/wonder' } },
    ]);
  });

  it('takes it once: heard again in the section that played it back, the next section is the composer’s, seeds 1 and 2', () => {
    for (const seed of [1, 2]) {
      // (Twinkle's opening bar in bars 12 and 13, and again in 20 and 21, the section that plays it back)
      const silent: (readonly [number, number])[] = [];
      const { leads, run } = heardSong(
        seed,
        [
          TWINKLE_OPENING,
          TWINKLE_OPENING,
          ...range(6).map(() => silent),
          TWINKLE_OPENING,
          TWINKLE_OPENING,
        ],
        5,
      );
      expect(leads.slice(0, 3), `seed ${seed}`).toEqual(['hook', 'hook', 'kinderlied/twinkle']);
      // (the next section's line one the composer draws at Synth-pop, as any section's, #540: not the tune again)
      const { meter, meterFragment } = run.at(-1)!.source.plans.before!;
      expect(leads[3], `seed ${seed}`).not.toBe('kinderlied/twinkle');
      expect(
        [...offeredLeads({ ...SYNTH_POP.style, entropy: 0.3 }, { meter, meterFragment })],
        `seed ${seed}`,
      ).toContain(leads[3]);
    }
  });

  it('files a line it doesn’t know as before: Ada’s motif, under her name, and the band’s line held', () => {
    const { leads, layer } = heardSong(1, [ADA.map((n, i) => [ADA_STEPS[i]!, n] as const)]);
    expect(
      leadLines(layer)
        .filter((f) => f.meta.source === 'Bo')
        .map((f) => f.fragment.text),
    ).toEqual([leadText(ADA_LINE, 16)]);
    expect(leads.slice(0, 3)).toEqual(['hook', 'hook', 'hook']);
  });
});
