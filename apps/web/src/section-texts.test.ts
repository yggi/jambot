// @vitest-environment node
import {
  presetMode,
  type BandBar,
  type BandCarried,
  PRESETS,
  SECTION_BARS,
  band,
  presetSwing,
} from '@jambot/engine';
import { type Guide, playSection, withClick } from '@jambot/score';
import { hostScoreOf, scoreFor } from '@jambot/session';
import { describe, expect, it } from 'vitest';
import {
  type Answer,
  type Ask,
  type GivenScore,
  type SectionStated,
  type TextWorker,
  WorkerTexts,
  answerAsk,
  digest,
  foreseenOf,
  inlineTexts,
  playScore,
  stateSection,
  warmSection,
} from './section-texts.ts';

/** A preset's first section, or the one `from` on, as the band composes it at entropy 0.3, seed 1. */
function section(name: string, from = 0): BandBar[] {
  const preset = PRESETS.find((p) => p.name === name)!;
  let carried: BandCarried = band.initial;
  return Array.from({ length: from + SECTION_BARS }, (_, bar) => {
    const made = band.advance(
      {
        seed: 1,
        bar,
        style: { ...preset.style, entropy: 0.3 },
        wish: { tonic: null, mode: presetMode(preset)!, melodic: null },
        swing: presetSwing(preset)!,
        offer: null,
      },
      carried,
      null,
    );
    carried = made.carried;
    return made.output;
  }).slice(from);
}

/**
 * A section's score as a host tells it (`Shadow`'s `#tell`), from what the bars state, and as a client is given it, with
 * every fragment it files, as one that lacks them all is sent them (`scoreFor`).
 */
const givenOf = (bars: readonly BandBar[], stated: SectionStated): GivenScore => {
  const { source: text, unstated, lock, filed, foreseen, cut } = stated;
  const bar = bars[0]!.bar;
  const score = hostScoreOf(bar, bar * 16, { text, unstated, lock, filed, foreseen, cut }, bars);
  return { score: scoreFor(score, filed), fragments: filed };
};

/** What a job states, its timing aside. */
const timeless = (stated: SectionStated) => ({ ...stated, cost: null });

/** A worker that answers on a later turn, as a real one does, from a copy of what it was asked, as a real one gets. */
function fakeWorker() {
  const worker: TextWorker & {
    received: Ask[];
    terminated: boolean;
    listeners: ((event: { data: Answer }) => void)[];
    failing: (() => void)[];
  } = {
    received: [],
    terminated: false,
    listeners: [],
    failing: [],
    addEventListener(type: 'message' | 'error', listener: (event: { data: Answer }) => void) {
      (type === 'message' ? worker.listeners : worker.failing).push(listener as never);
    },
    postMessage(message) {
      worker.received.push(message);
      const answer = structuredClone(answerAsk(structuredClone(message)));
      queueMicrotask(() => {
        if (!worker.terminated) worker.listeners.forEach((listener) => listener({ data: answer }));
      });
    },
    terminate() {
      worker.terminated = true;
    },
  };
  return worker;
}

describe('a section’s text, as a job (#406)', () => {
  it.each(PRESETS.map((p) => p.name))(
    'states %s’s first section from a copy of its bars as from the bars, as a worker gets them: the same text, the same notes played, and what each bar is checked by',
    (name) => {
      const bars = section(name);
      const here = stateSection(bars);
      expect(here.unstated).toBeNull();
      expect(here.error).toBeNull();
      expect(here.played!.bars).toHaveLength(SECTION_BARS);
      expect(here.foreseen).toEqual(bars.map(foreseenOf));
      expect(timeless(structuredClone(stateSection(structuredClone(bars))))).toEqual(
        timeless(here),
      );
    },
  );

  it('says why no text states a section whose key moves between its bars, and plays nothing', () => {
    const bars = section('Funk');
    const moved = bars.map((b, i) =>
      i < 4
        ? b
        : { ...b, plan: { ...b.plan, key: { ...b.plan.key, tonic: (b.plan.key.tonic + 1) % 12 } } },
    );
    const stated = stateSection(moved);
    expect(stated.unstated).toBe("the section's key moves between its bars: one text states one");
    expect(stated.played).toBeNull();
    expect(stated.foreseen).toHaveLength(SECTION_BARS);
  });

  it('plays the text as a test edits it, and says what cells threw', () => {
    const bars = section('Funk');
    const edited = stateSection(bars, (text) => `${text}\n// edited`);
    expect(edited.source.endsWith('// edited')).toBe(true);
    const broken = stateSection(bars, () => '&bar meter(');
    expect(broken.played === null || broken.played.diagnostics.length > 0).toBe(true);
  });

  it('answers on the thread that asks before `ask` returns, inline', () => {
    let answered: SectionStated | null = null;
    inlineTexts().ask(section('Funk'), (stated) => (answered = stated));
    expect(answered).not.toBeNull();
  });

  it('warms up on a text of its own, which cells compiles clean, answering nothing', () => {
    expect(warmSection()).toEqual([]);
    expect(answerAsk({ id: 3, warm: true })).toEqual({ id: 3, stated: null });
  });
});

describe('a section’s score on the wire, host to client (#446, #553)', () => {
  it.each(PRESETS.map((p) => p.name))(
    'plays %s’s second section from its score alone, through JSON, as the host plays it, and as cells plays it from each of the bars',
    (name) => {
      const bars = section(name, SECTION_BARS);
      const host = stateSection(bars);
      const given: GivenScore = JSON.parse(JSON.stringify(givenOf(bars, host)));
      const client = playScore(given);
      expect(client.error).toBeNull();
      expect(client.played!.diagnostics).toEqual([]);
      // (what the score files is the host's to send: a score given files none of its own)
      expect(timeless(client)).toEqual({ ...timeless(host), filed: [] });
      expect(host.lock.length).toBeGreaterThan(0);
      // One frame, read off the score, stands for every bar of it: each bar's own reads the same; the client passes
      // its band the click, as the host's page does (#765).
      expect(client.played).toEqual(playSection(withClick(host.source), bars));
    },
  );

  // (since cells v0.14.0 a part's performer is taken by its `from` line, its arguments written out, some 150 characters a section more;
  // since v0.15.0 the section writes its `&style` and a sound card hearing its pitched parts, some 80 more: Ambient, the
  // sparsest, plays 6.7 times its text; since v0.23.0 a pitched performer is passed the style, and its voice where the
  // text writes one, 28 to 95 characters more, yggi/cells#631, and Elektro, a preset since, is the longest, 3,415;
  // since v0.25.0 each pitched line says its part, `part=bass`, yggi/cells#708: Chiptune the longest, 3,588, Ambient
  // playing 6.44 times its text and Electro swing 28.8; since #531 the section is a score, its performers and cards the
  // band's and its levels the shortest decimals: Chiptune 3,126, Ambient the shortest, 1,644, playing 6.93 times its
  // text, and Electro swing 35.4; measured as the score's message since #553, its section, energies and lock beside the
  // text and no frame: Elektro the longest, 3,353, Waltz the shortest, 1,942, Ambient playing 7.74 times it and Funk 29.1;
  // since #811 what cells plays carries no voice sound beside its notes: Kinderlied playing 7.22 times its text, and Acid 26.7;
  // since #656 a fill found takes its lines by name and its levels from its fragment: Kinderlied 7 times)
  it('sends the score, 1.9 to 3.3 KB a section as JSON, under 3.4 KB, where what cells plays from it is 7 to 24 times that', () => {
    const sizes = PRESETS.map((p) => {
      const bars = section(p.name, SECTION_BARS);
      const stated = stateSection(bars);
      return {
        text: JSON.stringify({ kind: 'score', ...givenOf(bars, stated).score }).length,
        events: JSON.stringify({ kind: 'score', played: stated.played }).length,
      };
    });
    for (const { text, events } of sizes) {
      expect(text).toBeLessThan(3.4 * 1024);
      expect(events / text).toBeGreaterThan(6.9);
    }
    expect(Math.min(...sizes.map((s) => s.text))).toBeGreaterThan(1.85 * 1024);
    // (35 before #645, whose section writes its intensity: a line or two more of text; 34.6 before #655's song forms,
    // whose first sections play other kinds; 30 of the text alone, before #553's score; 29 before #811; 26.7 before #656, whose score takes a found fill by its name)
    expect(Math.max(...sizes.map((s) => s.events / s.text))).toBeGreaterThan(24);
  });

  it('plays the guides a page passes its band, and sends none: two clients with different guides play the same parts (#784)', () => {
    const bars = section('Synth-pop', SECTION_BARS);
    const tonic: Guide = { name: 'g1', id: 'tonic_guide', over: 'key' };
    const root: Guide = { name: 'g2', id: 'root_guide', over: 'harm' };
    const host = stateSection(bars, undefined, undefined, [tonic]);
    // (the host's own guides are in no score it sends)
    expect(host.source).toBe(stateSection(bars).source);
    expect(host.played!.bars.every((b) => b.guides.some((g) => g.guide === 'g1'))).toBe(true);
    const given: GivenScore = JSON.parse(JSON.stringify(givenOf(bars, host)));
    expect(JSON.stringify(given)).not.toMatch(/tonic_guide/);
    const one = playScore(given, undefined, [tonic]).played!;
    const other = playScore(given, undefined, [root]).played!;
    expect(one.bars.map((b) => b.notes)).toEqual(other.bars.map((b) => b.notes));
    expect(one.bars.map((b) => b.members)).toEqual(other.bars.map((b) => b.members));
    expect(new Set(one.bars.flatMap((b) => b.guides.map((g) => g.guide)))).toEqual(new Set(['g1']));
    expect(new Set(other.bars.flatMap((b) => b.guides.map((g) => g.guide)))).toEqual(
      new Set(['g2']),
    );
  });

  it('says where no text states the bars, and a client given that score plays nothing, for the same reason', () => {
    const bars = section('Funk');
    const moved = bars.map((b, i) =>
      i < 4
        ? b
        : { ...b, plan: { ...b.plan, key: { ...b.plan.key, tonic: (b.plan.key.tonic + 1) % 12 } } },
    );
    const host = stateSection(moved);
    const client = playScore(JSON.parse(JSON.stringify(givenOf(moved, host))));
    expect(client.played).toBeNull();
    expect(client.unstated).toBe(host.unstated);
    expect(client.foreseen).toEqual(host.foreseen);
  });

  it('checks a bar by a digest of what it was built from: the same bar sent through JSON reads the same, a note moved another', () => {
    const bars = section('Funk');
    const sent: BandBar[] = JSON.parse(JSON.stringify(bars));
    expect(sent.map(foreseenOf)).toEqual(bars.map(foreseenOf));
    const [first] = bars;
    const moved = {
      ...first!,
      written: first!.written.map((w, i) => (i === 0 ? { ...w, step: w.step + 1 } : w)),
    };
    expect(foreseenOf(moved)).not.toBe(foreseenOf(first!));
    expect(digest('a')).not.toBe(digest('b'));
    expect(digest('a')).toMatch(/^[0-9a-f]{1,14}$/);
  });
});

describe('WorkerTexts', () => {
  it('makes its worker as a song starts and warms it, once, and not before', () => {
    const made: ReturnType<typeof fakeWorker>[] = [];
    const texts = new WorkerTexts(() => {
      made.push(fakeWorker());
      return made.at(-1)!;
    });
    expect(made).toHaveLength(0);
    texts.begin();
    texts.begin();
    expect(made).toHaveLength(1);
    expect(made[0]!.received).toEqual([{ id: 1, warm: true }]);
  });

  it('gives each ask its own answer, on a later turn', async () => {
    const worker = fakeWorker();
    const texts = new WorkerTexts(() => worker);
    texts.begin();
    const [funk, bossa] = [section('Funk'), section('Bossa nova')];
    const answers: string[] = [];
    texts.ask(funk, (s) => answers.push(`funk ${s.source.length}`));
    texts.ask(bossa, (s) => answers.push(`bossa ${s.source.length}`));
    expect(answers).toEqual([]);
    await Promise.resolve();
    expect(answers).toEqual([
      `funk ${stateSection(funk).source.length}`,
      `bossa ${stateSection(bossa).source.length}`,
    ]);
  });

  it('ends its worker with the song: nothing asked is answered, and the next song makes another', async () => {
    const made: ReturnType<typeof fakeWorker>[] = [];
    const texts = new WorkerTexts(() => {
      made.push(fakeWorker());
      return made.at(-1)!;
    });
    texts.begin();
    let answered = 0;
    texts.ask(section('Funk'), () => answered++);
    texts.end();
    await Promise.resolve();
    expect(answered).toBe(0);
    expect(made[0]!.terminated).toBe(true);
    texts.begin();
    texts.ask(section('Funk'), () => answered++);
    await Promise.resolve();
    expect([made.length, answered]).toEqual([2, 1]);
  });

  it('plays a score a host gave in its worker, and on this thread where none starts', async () => {
    const worker = fakeWorker();
    const texts = new WorkerTexts(() => worker);
    texts.begin();
    const bars = section('Funk');
    const given = givenOf(bars, stateSection(bars));
    const answers: SectionStated[] = [];
    texts.score(given, (s) => answers.push(s));
    expect(answers).toEqual([]);
    await Promise.resolve();
    expect(worker.received.at(-1)).toEqual({ id: 2, score: given, guides: [] });
    expect(answers.map(timeless)).toEqual([timeless(playScore(given))]);
    const none = new WorkerTexts(() => {
      throw new Error('no workers here');
    });
    none.score(given, (s) => answers.push(s));
    expect(answers).toHaveLength(2);
  });

  it('states on this thread where no worker starts, as the ticker falls back', () => {
    const texts = new WorkerTexts(() => {
      throw new Error('no workers here');
    });
    texts.begin();
    let answered = 0;
    texts.ask(section('Funk'), () => answered++);
    expect(answered).toBe(1);
  });

  it('states on this thread once its worker fails: the asks waiting on it, and every one after', () => {
    const worker = fakeWorker();
    worker.postMessage = (message) => void worker.received.push(message);
    const texts = new WorkerTexts(() => worker);
    texts.begin();
    let answered = 0;
    texts.ask(section('Funk'), () => answered++);
    expect(answered).toBe(0);
    worker.failing.forEach((fail) => fail());
    expect([answered, worker.terminated]).toEqual([1, true]);
    texts.ask(section('Funk'), () => answered++);
    expect(answered).toBe(2);
  });
});
