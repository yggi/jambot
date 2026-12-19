import { describe, expect, it } from 'vitest';
import { BAR_STEPS, type HeardNote, type Key, type Reading } from '../src/index.ts';
import {
  AS_HEARD,
  AS_PHRASES,
  BAR,
  BASELINE,
  choiceRate,
  judgedBars,
  separation,
  type Hearing,
  type PhraseRate,
  type Segment,
  beatPattern,
  beginnerPattern,
  handRate,
  PATTERNS,
  TRIALS,
  humanise,
  pattern,
  phraseRate as measure,
  played,
  readingRate,
  formFiledRate,
  phraseFiledRate,
  sessionRate,
  stepMs,
  syncopatedPattern,
  passingRate,
  BAR_CHORDS,
  slipRate,
} from './humanise.ts';

const KEY: Key = { tonic: 9, mode: 'aeolian' };

/** `phraseRate`, measured once for each hearing, sloppiness and kind of pattern: the same numbers are read by several tests. */
const measured = new Map<Hearing, Map<string, PhraseRate>>();
function phraseRate(
  hearing: Hearing,
  sloppiness: number,
  key: Key,
  seed = 1,
  source: (index: number) => Segment[] = pattern,
  reading: Reading = 'nearest',
): PhraseRate {
  const cache = measured.get(hearing) ?? new Map<string, PhraseRate>();
  measured.set(hearing, cache);
  const id = `${sloppiness}/${seed}/${source === pattern ? 'unit' : 'beats'}/${reading}`;
  if (!cache.has(id)) cache.set(id, measure(hearing, sloppiness, key, seed, source, reading));
  return cache.get(id)!;
}
const range = (n: number) => [...Array(n).keys()];
const sd = (xs: number[]) => {
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  return Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / xs.length);
};

describe('the humaniser', () => {
  const exact = played(pattern(3), BAR, 3);

  it('plays a bar exactly as written at no sloppiness', () => {
    expect(humanise(exact, 0, 1, 0)).toEqual(exact);
  });

  it('is keyed: the same seed and trial give the same hand, another trial another', () => {
    expect(humanise(exact, 40, 1, 7)).toEqual(humanise(exact, 40, 1, 7));
    expect(humanise(exact, 40, 1, 7)).not.toEqual(humanise(exact, 40, 1, 8));
  });

  it('moves the same notes the same way, further as the sloppiness grows', () => {
    const at = (s: number) =>
      humanise(exact, s, 1, 4).map((n, i) => n.position - exact[i]!.position);
    at(20).forEach((shift, i) => expect(at(40)[i]).toBeCloseTo(2 * shift, 9));
  });

  it('puts the first note off by about sloppiness √2 (offset and jitter), measured in ms', () => {
    const shifts = range(4000).map(
      (trial) => (humanise(exact, 40, 1, trial)[0]!.position - exact[0]!.position) * stepMs(),
    );
    expect(sd(shifts)).toBeGreaterThan(40 * Math.SQRT2 * 0.93);
    expect(sd(shifts)).toBeLessThan(40 * Math.SQRT2 * 1.07);
  });

  it('holds a note shorter as the player gets sloppier, and leaves a held note held', () => {
    const held = (s: number) =>
      range(2000).reduce((sum, trial) => {
        const n = humanise(exact, s, 1, trial)[0]!;
        return sum + (n.end! - n.position);
      }, 0) /
      2000 /
      (exact[0]!.end! - exact[0]!.position);
    expect(held(20)).toBeGreaterThan(held(100));
    expect(held(100)).toBeLessThan(0.85);
    const open: HeardNote[] = exact.map((n) => ({ ...n, end: null }));
    expect(humanise(open, 40, 1, 0).every((n) => n.end === null)).toBe(true);
  });
});

describe('the patterns', () => {
  it('fill exactly one bar, in every one of them', () => {
    for (let index = 0; index < PATTERNS; index++)
      expect(
        pattern(index)
          .map((s) => s.length)
          .reduce((a, b) => a + b, 0),
      ).toBe(BAR_STEPS);
  });

  it('use every dominant unit and have both rests and mixed lengths', () => {
    const all = range(PATTERNS).map(pattern);
    for (const unit of [1, 2, 4])
      expect(all.some((p) => p.filter((s) => s.length === unit).length > p.length / 2)).toBe(true);
    expect(all.some((p) => p.some((s) => s.rest))).toBe(true);
    expect(all.some((p) => new Set(p.map((s) => s.length)).size >= 3)).toBe(true);
  });
});

describe('the yardstick, before a reader is measured with it', () => {
  it('gives 0% to a reader that hears nothing, and counts why', () => {
    const rate = readingRate(() => [], 40, KEY);
    expect(rate.right).toBe(0);
    expect(rate.causes.noMotif).toBe(rate.bars);
  });

  it('takes bars from the patterns whose exact playing the Muse takes as a motif', () => {
    const rate = readingRate(BASELINE, 0, KEY);
    expect(rate.bars).toBeGreaterThan(800);
    expect(rate.bars).toBeLessThanOrEqual(PATTERNS * TRIALS);
  });
});

/**
 * The baseline: the reading that exists (`judgeBar`, each note on the nearest
 * step), recorded as literals to ±3 points (E17). A better reading raises
 * them, and when a step does, its test here becomes a floor the reading must
 * stay above: the pawl (ratchet W3). Until then they say how bad it is.
 */
describe('the Muse’s baseline reading of a sloppy hand (E17)', () => {
  const rate = (sloppiness: number) => readingRate(BASELINE, sloppiness, KEY);

  it('reads an exact hand right every time, and 10 ms off nearly every time', () => {
    const exact = rate(0);
    expect(exact.right).toBe(exact.bars);
    const near = rate(10);
    expect(near.right / near.bars).toBeGreaterThan(0.97);
  });

  it.each([
    [20, 0.69],
    [30, 0.27],
    [60, 0.01],
  ])('reads %i ms of sloppiness right about %f of the time', (sloppiness, expected) => {
    const r = rate(sloppiness);
    expect(Math.abs(r.right / r.bars - expected)).toBeLessThan(0.03);
  });

  it('loses more the sloppier the hand', () => {
    const shares = [0, 10, 20, 30, 40, 60, 100].map((s) => {
      const r = readingRate(BASELINE, s, KEY);
      return r.right / r.bars;
    });
    shares.forEach((share, i) => i > 0 && expect(share).toBeLessThan(shares[i - 1]!));
  });

  it('mostly loses to rests that were never meant, and a note strayed into the bar before', () => {
    const r = readingRate(BASELINE, 30, KEY);
    expect(r.causes.rests / r.bars).toBeGreaterThan(0.5);
    expect(r.causes.strayed / r.bars).toBeGreaterThan(0.05);
  });
});

/**
 * Phrases (#204's step 1): two phrases of one to three bars with an empty bar between,
 * each humanised alone. The nearest-step reading is the baseline, and
 * reading each phrase as one span, with its rests as a player's articulation
 * or a plausible rest (`readHeard`), must never do worse than it and does
 * better from 20 ms: recorded as literals to ±3 points (E17).
 */
describe('reading phrases of a sloppy hand (E17)', () => {
  const share = (r: { bars: number }, n: number) => n / r.bars;

  it('reads an exact hand right both ways, and a hearing of nothing not at all', () => {
    for (const hearing of [AS_HEARD, AS_PHRASES]) {
      const r = phraseRate(hearing, 0, KEY);
      expect(r.bars).toBeGreaterThan(3000);
      expect(r.right).toBe(r.bars);
      expect(r.onsets).toBe(r.bars);
      expect(r.strayed).toBe(0);
    }
    const nothing = phraseRate(() => [], 20, KEY);
    expect(nothing.right).toBe(0);
    expect(nothing.onsets).toBe(0);
  });

  it.each([
    [20, 0.691, 0.829, 0.704],
    [30, 0.273, 0.465, 0.302],
  ])(
    'the nearest step, at %i ms, reads %f of the bars, puts %f of their onsets and %f of their rests right',
    (s, right, onsets, rests) => {
      const r = phraseRate(AS_HEARD, s, KEY);
      expect(Math.abs(share(r, r.right) - right)).toBeLessThan(0.03);
      expect(Math.abs(share(r, r.onsets) - onsets)).toBeLessThan(0.03);
      expect(Math.abs(share(r, r.rests) - rests)).toBeLessThan(0.03);
    },
  );

  it.each([
    [10, 0.998, 0.999, 0.998],
    [20, 0.876, 0.949, 0.895],
    [30, 0.532, 0.646, 0.667],
    [40, 0.268, 0.349, 0.451],
  ])(
    'a phrase read whole, at %i ms, reads %f of the bars, puts %f of their onsets and %f of their rests right',
    (s, right, onsets, rests) => {
      const r = phraseRate(AS_PHRASES, s, KEY);
      expect(Math.abs(share(r, r.right) - right)).toBeLessThan(0.03);
      expect(Math.abs(share(r, r.onsets) - onsets)).toBeLessThan(0.03);
      expect(Math.abs(share(r, r.rests) - rests)).toBeLessThan(0.03);
    },
  );

  it('is never worse than the nearest step up to 50 ms, in right bars, onsets, rests or notes strayed', () => {
    for (const s of [10, 20, 30, 40, 50]) {
      const heard = phraseRate(AS_HEARD, s, KEY);
      const read = phraseRate(AS_PHRASES, s, KEY);
      expect(read.right).toBeGreaterThanOrEqual(heard.right);
      expect(read.onsets).toBeGreaterThanOrEqual(heard.onsets);
      expect(read.rests).toBeGreaterThanOrEqual(heard.rests);
      expect(read.strayed).toBeLessThanOrEqual(heard.strayed);
    }
  });

  it('is no worse than the nearest step from 60 ms, by a point, in onsets, and better in rests', () => {
    for (const s of [60, 100]) {
      const heard = phraseRate(AS_HEARD, s, KEY);
      const read = phraseRate(AS_PHRASES, s, KEY);
      expect(read.right / read.bars).toBeGreaterThan(heard.right / heard.bars - 0.01);
      expect(read.onsets / read.bars).toBeGreaterThan(heard.onsets / heard.bars - 0.01);
      expect(read.rests).toBeGreaterThan(heard.rests);
    }
  });
});

/**
 * Bars whose beats divide by themselves (a quarter, eighths, sixteenths, a
 * mix): where one note value for a whole phrase can't hold. Recorded as
 * literals to ±3 points, and the reading must stay no worse than the
 * nearest step up to 40 ms (E17).
 */
describe('reading phrases whose beats divide by themselves (E17)', () => {
  const rate = (hearing: Hearing, s: number) => phraseRate(hearing, s, KEY, 1, beatPattern);

  it('reads an exact hand right both ways', () => {
    for (const hearing of [AS_HEARD, AS_PHRASES]) {
      const r = rate(hearing, 0);
      expect(r.bars).toBeGreaterThan(3000);
      expect(r.right).toBe(r.bars);
    }
  });

  it.each([
    [20, AS_HEARD, 0.7, 0.789, 0.713],
    [30, AS_HEARD, 0.253, 0.37, 0.275],
    [20, AS_PHRASES, 0.862, 0.947, 0.886],
    [30, AS_PHRASES, 0.42, 0.535, 0.585],
  ])(
    'at %i ms, reads %f of the bars, %f of their onsets and %f of their rests right',
    (s, hearing, right, onsets, rests) => {
      const r = rate(hearing, s);
      expect(Math.abs(r.right / r.bars - right)).toBeLessThan(0.03);
      expect(Math.abs(r.onsets / r.bars - onsets)).toBeLessThan(0.03);
      expect(Math.abs(r.rests / r.bars - rests)).toBeLessThan(0.03);
    },
  );

  it('is never worse than the nearest step up to 40 ms', () => {
    for (const s of [10, 20, 30, 40]) {
      const heard = rate(AS_HEARD, s);
      const read = rate(AS_PHRASES, s);
      expect(read.right).toBeGreaterThanOrEqual(heard.right);
      expect(read.onsets).toBeGreaterThanOrEqual(heard.onsets);
      expect(read.strayed).toBeLessThanOrEqual(heard.strayed);
    }
  });
});

/**
 * The Muse's own judgement (#204, H6): `judgeBar` reads a phrase so far, whole
 * phrases up to the end of the bar it judges and no note of the bars after
 * it, so what the band plays never depends on what came later (F7). It
 * loses nothing worth a point to that against reading a phrase whose end is
 * known, which is what E17's other columns measure. Literals to ±3 points.
 */
describe('the Muse’s own judgement of a sloppy hand (E17)', () => {
  const muse = (s: number, source = pattern) => phraseRate(AS_HEARD, s, KEY, 1, source, 'phrases');

  it.each([
    [20, pattern, 0.87, 0.95, 0.89],
    [30, pattern, 0.527, 0.651, 0.655],
    [30, beatPattern, 0.426, 0.538, 0.584],
  ])(
    'at %i ms reads %f of the bars, %f of their onsets and %f of their rests right',
    (s, source, right, onsets, rests) => {
      const r = muse(s, source);
      expect(Math.abs(r.right / r.bars - right)).toBeLessThan(0.03);
      expect(Math.abs(r.onsets / r.bars - onsets)).toBeLessThan(0.03);
      expect(Math.abs(r.rests / r.bars - rests)).toBeLessThan(0.03);
    },
  );

  it('reads an exact hand right, and is well ahead of the nearest step from 20 ms', () => {
    const exact = muse(0);
    expect(exact.right).toBe(exact.bars);
    for (const s of [20, 30, 40]) {
      const now = muse(s);
      const then = phraseRate(AS_HEARD, s, KEY);
      expect(now.right / now.bars).toBeGreaterThan(then.right / then.bars + 0.1);
    }
  });

  it('is within two points of a phrase read whole, in bars right, up to 40 ms', () => {
    for (const s of [10, 20, 30, 40]) {
      const now = muse(s);
      const whole = phraseRate(AS_PHRASES, s, KEY);
      expect(Math.abs(now.right - whole.right) / now.bars).toBeLessThan(0.02);
    }
  });
});

/** The confidence a judgement carries (#204, H5) says something: it sorts the bars read right from the bars read wrong. */
describe('the confidence of a bar read as a motif (E17)', () => {
  const bars = new Map<number, ReturnType<typeof judgedBars>>();
  const at = (s: number) => {
    if (!bars.has(s)) bars.set(s, judgedBars(s, KEY));
    return bars.get(s)!;
  };

  it('is 1 for every bar of an exact hand, all of them right', () => {
    expect(at(0).every((b) => b.confidence === 1 && b.right)).toBe(true);
  });

  it('gives a right bar more than a wrong one more often than not, at every sloppiness', () => {
    for (const s of [10, 20, 30, 40, 60]) expect(separation(at(s))).toBeGreaterThan(0.6);
  });

  it.each([
    [20, 0.721],
    [30, 0.748],
  ])('at %i ms sorts right from wrong with a chance of %f', (s, expected) => {
    expect(Math.abs(separation(at(s)) - expected)).toBeLessThan(0.03);
  });

  it('falls, on average, as the hand gets looser', () => {
    const mean = (s: number) => at(s).reduce((sum, b) => sum + b.confidence, 0) / at(s).length;
    const means = [0, 10, 20, 30, 40].map(mean);
    means.forEach((m, i) => i > 0 && expect(m).toBeLessThan(means[i - 1]!));
  });

  it('separates nothing when nothing is separable, so that the check can fail', () => {
    expect(separation([])).toBe(0.5);
    expect(separation([{ confidence: 1, right: true }])).toBe(0.5);
    expect(
      separation([
        { confidence: 0.5, right: true },
        { confidence: 0.5, right: false },
      ]),
    ).toBe(0.5);
    expect(
      separation([
        { confidence: 0.2, right: true },
        { confidence: 0.9, right: false },
      ]),
    ).toBe(0);
  });
});

/**
 * Two players in one bar: the motif the band takes is one read right more
 * often when it takes the surest reading (`taken`) than when it takes the
 * most notes, the prototype's rule (E17). Literals to ±3 points.
 */
describe('the motif taken of two players (E17)', () => {
  it.each([
    [0, 40, 0.658, 1],
    [20, 40, 0.563, 0.778],
    [30, 30, 0.472, 0.65],
  ])('players at %i and %i ms: the most notes %f, the surest reading %f', (a, b, notes, sure) => {
    const c = choiceRate(a, b, KEY);
    expect(c.pairs).toBeGreaterThan(700);
    expect(Math.abs(c.byNotes / c.pairs - notes)).toBeLessThan(0.03);
    expect(Math.abs(c.bySureness / c.pairs - sure)).toBeLessThan(0.03);
  });

  it('never takes worse by the surest reading, over a spread of pairs', () => {
    for (const [a, b] of [
      [10, 30],
      [20, 60],
      [40, 40],
    ] as const) {
      const c = choiceRate(a, b, KEY);
      expect(c.bySureness).toBeGreaterThanOrEqual(c.byNotes);
    }
  });
});

/**
 * #580's hands: a steady latency and a jitter, over four kinds of pattern, a
 * tight hand's (10 ms) and a looser one's (20 ms). The nearest step loses a
 * tight hand from 60 ms late, every residual wrapped; a phrase read whole
 * keeps it to 80 ms (`LATEST`, 94 ms at 120 bpm), and loses it past that as
 * the nearest step does, which is the hand's memory's to tell (rung 6).
 */
describe('a hand late by a steady latency (E17, #580)', () => {
  const SOURCES = [pattern, beatPattern, beginnerPattern, syncopatedPattern];
  const rates = new Map<string, number>();
  const right = (hearing: Hearing, lateMs: number, jitterMs: number, source = pattern) => {
    const id = `${hearing === AS_HEARD ? 'near' : 'whole'}/${lateMs}/${jitterMs}/${SOURCES.indexOf(source)}`;
    if (!rates.has(id)) {
      const r = handRate(hearing, { lateMs, jitterMs }, KEY, 1, source);
      rates.set(id, r.right / r.bars);
    }
    return rates.get(id)!;
  };

  it('reads a tight hand 70 or 80 ms late right in at least 96.5 % of bars of every kind, where the nearest step reads under 1 %', () => {
    for (const source of SOURCES)
      for (const lateMs of [70, 80]) {
        expect(right(AS_PHRASES, lateMs, 10, source), `${lateMs} ms`).toBeGreaterThanOrEqual(0.965);
        expect(right(AS_HEARD, lateMs, 10, source), `${lateMs} ms`).toBeLessThan(0.01);
      }
  });

  it('reads a looser hand 70 ms late within 1.5 points of the same hand on time, in every kind', () => {
    for (const source of SOURCES)
      expect(right(AS_PHRASES, 70, 20, source)).toBeGreaterThan(
        right(AS_PHRASES, 0, 20, source) - 0.015,
      );
  });

  it('keeps a tight hand on time as it was: every kind at least 99.8 % right, the syncopations all', () => {
    for (const source of SOURCES)
      expect(right(AS_PHRASES, 0, 10, source)).toBeGreaterThanOrEqual(0.998);
    expect(right(AS_PHRASES, 0, 10, syncopatedPattern)).toBe(1);
  });

  it('loses a tight hand 100 ms late, past LATEST, as the nearest step does: under 11 % right (rung 6’s)', () => {
    for (const source of SOURCES) expect(right(AS_PHRASES, 100, 10, source)).toBeLessThan(0.11);
  });
});

/**
 * #580's rung 6, the hand's memory: one hand a session of eight phrases, its one latency and jitter, over the four
 * kinds of pattern in turn, read without the memory and with it (`sessionRate`). The phrases from the third on are
 * read once the memory has formed (`HAND_EVIDENCE`).
 */
describe('a session of one hand, read with its memory (E17, #580)', () => {
  const MIX = [pattern, beatPattern, beginnerPattern, syncopatedPattern];
  const rates = new Map<string, number>();
  const later = (lateMs: number, jitterMs: number, remember: boolean) => {
    const id = `${lateMs}/${jitterMs}/${remember}`;
    if (!rates.has(id)) {
      const r = sessionRate({ lateMs, jitterMs }, KEY, MIX, remember);
      rates.set(id, r.laterRight / r.laterBars);
    }
    return rates.get(id)!;
  };

  it('costs a hand on time nothing, at a jitter of 10, 20 or 30 ms', () => {
    for (const jitterMs of [10, 20, 30])
      expect(later(0, jitterMs, true)).toBe(later(0, jitterMs, false));
  });

  it('reads a tight hand 100 to 180 ms late right in at least 95 % of bars, where without it under 7 %', () => {
    for (const lateMs of [100, 120, 150, 180]) {
      expect(later(lateMs, 10, true), `${lateMs} ms`).toBeGreaterThanOrEqual(0.95);
      expect(later(lateMs, 10, false), `${lateMs} ms`).toBeLessThan(0.07);
    }
  });

  it('reads a looser hand 120 or 180 ms late within 3.5 points of the same hand on time, where without it under 10 %', () => {
    for (const lateMs of [120, 180]) {
      expect(later(lateMs, 20, true)).toBeGreaterThan(later(0, 20, false) - 0.035);
      expect(later(lateMs, 20, false)).toBeLessThan(0.1);
    }
  });
});

/**
 * #580's rung 3: Twinkle's first two bars, played twice by a hand of each looseness, as the Muse files them, over 40
 * hands: one line of two bars, the two playings confirming each other (`phrasesOfLead`).
 */
describe('a phrase of two bars filed as one line (E17, #580)', () => {
  it('files Twinkle’s two bars as one line in every hand up to 20 ms, and in at least 90 % of hands at 30 ms', () => {
    for (const s of [0, 10, 20]) expect(phraseFiledRate(s, KEY, 40).right, `${s} ms`).toBe(40);
    expect(phraseFiledRate(30, KEY, 40).right).toBeGreaterThanOrEqual(36);
  });
});

/**
 * #580's rung 4: Twinkle whole (six bars) and Hänschen klein whole (eight, from the fifth), played once by 40 hands of
 * each looseness, as the Muse files them: as the form over the seed's motifs, cells' `decompose`.
 */
describe('a tune played whole filed as its form (E17, #580)', () => {
  // (one test per tune and looseness: the six together came within a second of the 60 s timeout on CI)
  it.each(
    (['twinkle', 'haenschen'] as const).flatMap((tune) =>
      [0, 10, 20].map((s) => [tune, s] as const),
    ),
  )(
    'files %s as its form (Twinkle the ternary, Hänschen klein the rounded binary) in every hand at %i ms',
    (tune, s) => {
      expect(formFiledRate(tune, s, KEY).right, `${tune} at ${s} ms`).toBe(40);
    },
  );

  it('files them so in 34 and 35 hands of 40 at 30 ms, where every bar must be read right', () => {
    expect([
      formFiledRate('twinkle', 30, KEY).right,
      formFiledRate('haenschen', 30, KEY).right,
    ]).toEqual([34, 35]);
  });
});

describe('a slip the hand corrects at once, left out (E17, #747)', () => {
  const slips = [0, 10, 20].map((ms) => slipRate(ms, KEY));

  it('leaves out every slip planted before half the notes, corrected 15 to 60 ms later, at 0, 10 and 20 ms, and no note meant', () => {
    for (const rate of slips) {
      expect([rate.planted, rate.dropped, rate.meantDropped]).toEqual([2642, 2642, 0]);
      // (#580 rung 5's bound: at least 90 %)
      expect(rate.dropped / rate.planted).toBeGreaterThanOrEqual(0.9);
    }
  });

  it('reads a slipped bar as the pattern played exactly in 96.7 %, 85.5 % and 63.3 % of bars, where unslipped 100 %, 99.8 % and 86.0 %: the note meant comes up to 60 ms late', () => {
    expect(slips.map((r) => [r.bars, r.right, r.rightUnslipped])).toEqual([
      [890, 861, 890],
      [890, 761, 888],
      [890, 563, 765],
    ]);
  });

  it('keeps every chromatic passing sixteenth a tight hand plays, at 10 ms and at 20 ms (bound: at most 2 % left out)', () => {
    for (const jitterMs of [10, 20]) {
      const { passing, dropped } = passingRate({ lateMs: 0, jitterMs }, KEY);
      expect([passing, dropped]).toEqual([5995, 0]);
      expect(dropped / passing).toBeLessThanOrEqual(0.02);
    }
  });
});

describe('a slip off the chord in force, left out (E17, #580 rung 5)', () => {
  // (the bar's chords, A minor's i then iv, `BAR_CHORDS`; a slip is a neighbour off the chord, on the key or not)
  const slips = [0, 10, 20].map((ms) => slipRate(ms, KEY, 1, BAR_CHORDS));

  it('leaves out 100 %, 94.5 % and 95.6 % of the slips planted before half the chord tones at 0, 10 and 20 ms, and no note meant (bound: at least 90 %)', () => {
    expect(slips.map((r) => [r.planted, r.dropped, r.meantDropped])).toEqual([
      [1524, 1524, 0],
      [1596, 1509, 0],
      [1596, 1526, 0],
    ]);
    for (const rate of slips) expect(rate.dropped / rate.planted).toBeGreaterThanOrEqual(0.9);
  });

  it('reads a slipped bar as the pattern played exactly in 99.3 %, 84.2 % and 63.9 % of bars, and an unslipped one as it does against the key alone', () => {
    expect(slips.map((r) => [r.bars, r.right, r.rightUnslipped])).toEqual([
      [890, 884, 890],
      [890, 749, 888],
      [890, 569, 765],
    ]);
  });

  it('keeps every passing sixteenth off the chord a tight hand plays, on the key or not, at 10 ms and at 20 ms (bound: at most 2 % left out)', () => {
    for (const jitterMs of [10, 20]) {
      const { passing, dropped } = passingRate({ lateMs: 0, jitterMs }, KEY, 1, BAR_CHORDS);
      expect([passing, dropped]).toEqual([11400, 0]);
      expect(dropped / passing).toBeLessThanOrEqual(0.02);
    }
  });
});
