import { SECTION_KINDS, SECTION_TYPES as FEEL_SECTIONS } from '@yggi/cells/library';
import { describe, expect, it } from 'vitest';
import {
  type Section,
  type SectionType,
  SECTION_BARS,
  SECTION_TYPES,
  barEnergy,
  barOfSection,
  bounded,
  chain,
  followers,
  form,
  sectionBars,
  sectionStart,
} from './form.ts';
import { songFormAt, songSections } from './section-kinds.ts';
import { type Script, lawBreaks } from './machine.ts';
import { INITIAL_STYLE, PRESETS, type Style } from './style.ts';

const range = (n: number) => [...Array(n).keys()];
const grid = range(11).map((i) => i / 10);

/** A run of the chain's sections for a seed, with the style held or changing per section. */
const run = (seed: number, styleOf: (index: number) => Style, sections = 64, machine = chain) => {
  let carried = machine.initial;
  return range(sections).map((index) => {
    const next = machine.advance({ seed, index, style: styleOf(index) }, carried, null);
    carried = next.carried;
    return next.output;
  });
};

describe('the chain, the generator on a miss', () => {
  it('has six kinds of section of its own, and a song form adds six, eight bars each', () => {
    // The prototype calls the bridge "shift", which is the theory's word for a
    // transposition.
    expect(SECTION_TYPES).toEqual([
      'intro',
      'groove',
      'bridge',
      'build',
      'drop',
      'breakdown',
      'verse',
      'chorus',
      'outro',
      'solo',
      'coro',
      'mambo',
    ]);
    // (cells’ own: the feel’s six, then the library’s other kinds, #737)
    expect(SECTION_TYPES.slice(0, 6)).toEqual(FEEL_SECTIONS);
    expect(new Set(SECTION_TYPES)).toEqual(new Set(SECTION_KINDS));
    expect(SECTION_BARS).toBe(8);
  });

  it('starts with an intro, which leads into a groove, and a build always drops', () => {
    for (const seed of range(50)) {
      // At no energy a drop weighs nothing, and a build still drops.
      const sections = run(seed, (i) => ({ ...INITIAL_STYLE, energy: i % 2 ? 0 : 1 }));
      expect(sections[0]).toEqual({ type: 'intro', index: 0 });
      expect(sections[1]!.type).toBe('groove');
      sections.forEach((s, i) => {
        expect(s.index).toBe(i);
        if (i > 0 && sections[i - 1]!.type === 'build') expect(s.type).toBe('drop');
      });
      expect(sections.slice(1).some((s) => s.type === 'intro')).toBe(false);
    }
  });

  it('only moves where the chain allows', () => {
    const allowed: Record<SectionType, SectionType[]> = {
      intro: ['groove'],
      groove: ['groove', 'bridge', 'build'],
      bridge: ['groove', 'build', 'breakdown'],
      build: ['drop'],
      drop: ['drop', 'breakdown', 'groove'],
      breakdown: ['build', 'groove'],
      verse: ['groove', 'bridge', 'build'],
      chorus: ['groove', 'bridge', 'build'],
      outro: ['intro'],
      solo: ['groove', 'bridge', 'build'],
      coro: ['groove', 'bridge', 'build'],
      mambo: ['groove', 'bridge', 'build'],
    };
    for (const type of SECTION_TYPES)
      for (const energy of grid)
        for (const entropy of grid)
          expect(followers(type, energy, entropy).map(([next]) => next)).toEqual(allowed[type]);
    for (const preset of PRESETS)
      for (const seed of range(20)) {
        const sections = run(seed, () => ({ ...preset.style, entropy: 0.5 }));
        sections.slice(1).forEach((s, i) => expect(allowed[sections[i]!.type]).toContain(s.type));
      }
  });

  it('weighs the next section by energy and entropy, as the prototype does', () => {
    // groove: groove 0.3(1 − entropy) + 0.05, bridge 0.35 + 0.2 entropy,
    // build 0.1 + 0.45 energy
    expect(followers('groove', 1, 0)).toEqual([
      ['groove', 0.35],
      ['bridge', 0.35],
      ['build', 0.55],
    ]);
    // drop: drop 0.3 energy, breakdown 0.35 − 0.15 energy
    expect(followers('drop', 0, 1).map(([t, w]) => [t, +w.toFixed(12)])).toEqual([
      ['drop', 0],
      ['breakdown', 0.35],
      ['groove', 0.05],
    ]);
    for (const type of SECTION_TYPES)
      for (const energy of grid)
        for (const entropy of grid) {
          const weights = followers(type, energy, entropy).map(([, w]) => w);
          expect(weights.every((w) => w >= 0)).toBe(true);
          if (weights.length > 1) expect(weights.reduce((a, b) => a + b)).toBeGreaterThan(0);
        }
  });

  it('builds more when the energy is high, and grooves more when entropy is low', () => {
    const count = (style: Style, type: SectionType) =>
      range(40)
        .flatMap((seed) => run(seed, () => style))
        .filter((s) => s.type === type).length;
    const calm = { ...INITIAL_STYLE, energy: 0.1 };
    const hot = { ...INITIAL_STYLE, energy: 0.9 };
    expect(count(hot, 'build')).toBeGreaterThan(count(calm, 'build'));
    expect(count({ ...INITIAL_STYLE, entropy: 0 }, 'groove')).toBeGreaterThan(
      count({ ...INITIAL_STYLE, entropy: 1 }, 'groove'),
    );
  });

  it('keeps the machine laws, with the style changing under it (F1, Q4a)', () => {
    const script: Script<{ seed: number; index: number; style: Style }, null> = range(24).map(
      (index) => ({
        env: { seed: 5, index, style: { ...PRESETS[index % 8]!.style, entropy: index / 24 } },
        input: null,
      }),
    );
    expect(lawBreaks(chain, script)).toEqual([]);
    expect(lawBreaks(form, script)).toEqual([]);
  });

  it('is the same form for the same seed and style, and another for another seed', () => {
    const types = (seed: number) => run(seed, () => INITIAL_STYLE).map((s: Section) => s.type);
    expect(types(3)).toEqual(types(3));
    expect(types(3)).not.toEqual(types(4));
  });
});

describe('barEnergy', () => {
  it('shapes the style’s energy by the section', () => {
    const at = (type: SectionType, bar = 0) => +barEnergy(0.5, type, bar).toFixed(12);
    expect(SECTION_TYPES.map((t) => at(t))).toEqual([
      0.2, 0.5, 0.4, 0.35, 0.8, 0.05, 0.4, 0.65, 0.5, 0.55, 0.7, 0.75,
    ]);
  });

  it('ramps up through a build, from −0.15 to +0.30', () => {
    const ramp = range(SECTION_BARS).map((bar) => barEnergy(0.5, 'build', bar));
    expect(ramp[0]).toBeCloseTo(0.35, 12);
    expect(ramp[7]).toBeCloseTo(0.8, 12);
    ramp.slice(1).forEach((e, i) => expect(e).toBeGreaterThan(ramp[i]!));
  });

  it('stays between 0 and 1', () => {
    for (const type of SECTION_TYPES)
      for (const bar of range(SECTION_BARS))
        for (const energy of grid) {
          const e = barEnergy(energy, type, bar);
          expect(e).toBeGreaterThanOrEqual(0);
          expect(e).toBeLessThanOrEqual(1);
        }
    expect(barEnergy(1, 'drop', 0)).toBe(1);
    expect(barEnergy(0, 'breakdown', 0)).toBe(0);
  });
});

describe('the form: a song at a time, the song form cells finds at the style (#655)', () => {
  it('plays at each preset the song form its style finds, its sections in order, and starts the next where it ends', () => {
    for (const preset of PRESETS) {
      const style = { ...preset.style, entropy: 0.3 };
      const id = songFormAt(style)!;
      expect(id, preset.name).not.toBeNull();
      const sections = songSections(id);
      const played = run(1, () => style, sections.length * 3, form);
      played.forEach((s, i) => {
        expect(s.type, `${preset.name} ${i}`).toBe(sections[i % sections.length]);
        expect(s.song).toEqual({ form: id, at: i % sections.length, of: sections.length });
      });
    }
  });

  it('places each preset by idiom: a verse–chorus song at Synth-pop, a build and a drop at Techno, head–solos–head at Swing jazz, verses at Kinderlied', () => {
    const at = (name: string) => songFormAt(PRESETS.find((p) => p.name === name)!.style);
    expect(['Synth-pop', 'Techno', 'Swing jazz', 'Kinderlied', 'Funk', 'Ambient'].map(at)).toEqual([
      'verse_chorus',
      'build_drop',
      'head_solos_head',
      'strophic',
      'vamp',
      'groove_breakdown',
    ]);
    expect(songSections('verse_chorus')).toEqual([
      'intro',
      'verse',
      'chorus',
      'verse',
      'chorus',
      'bridge',
      'chorus',
      'outro',
    ]);
  });

  it('ends every song at a section boundary, and asks for the next song’s form where the style has moved to', () => {
    const synth = { ...PRESETS.find((p) => p.name === 'Synth-pop')!.style, entropy: 0.3 };
    const techno = { ...PRESETS.find((p) => p.name === 'Techno')!.style, entropy: 0.3 };
    // (the style moves to Techno's in the middle of the first song: the song plays on, and the next is Techno's)
    const played = run(1, (i) => (i < 3 ? synth : techno), 16, form);
    expect(played.slice(0, 8).every((s) => s.song?.form === 'verse_chorus')).toBe(true);
    expect(played.slice(8).every((s) => s.song?.form === 'build_drop')).toBe(true);
    expect(played.map((s) => s.song!.at)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 0, 1, 2, 3, 4, 5, 6, 7]);
  });

  it('plays the chain where no song form lies within reach, and a song again once one does', () => {
    // (a corner of style space no form is placed near: offbeat, moving, paddy and dark)
    const far: Style = { ...INITIAL_STYLE, sync: 1, harm: 1, artic: 0, mood: 0, entropy: 0.3 };
    expect(songFormAt(far)).toBeNull();
    const synth = { ...PRESETS.find((p) => p.name === 'Synth-pop')!.style, entropy: 0.3 };
    const played = run(2, (i) => (i < 6 ? far : synth), 10, form);
    expect(played.slice(0, 6).map((s) => s.song)).toEqual(Array(6).fill(undefined));
    expect(played.slice(0, 6)).toEqual(run(2, () => far, 6));
    expect(played[6]!.song).toEqual({ form: 'verse_chorus', at: 0, of: 8 });
  });
});

describe("a section's bounds (#777)", () => {
  const groove: Section = { type: 'groove', index: 3 };

  it('reads 8 bars from its index where it writes none', () => {
    expect([sectionStart(groove), sectionBars(groove)]).toEqual([24, SECTION_BARS]);
  });

  it('writes a start and a count only where they differ from its index', () => {
    expect(bounded(groove, 24, 8)).toEqual(groove);
    expect(bounded(groove, 28, 12)).toEqual({ ...groove, start: 28, bars: 12 });
    expect(bounded({ ...groove, start: 28, bars: 12 }, 24, 8)).toEqual(groove);
  });

  it('counts a bar from its start, and again from its top past its end', () => {
    const blues = bounded(groove, 28, 12);
    expect([27, 28, 39, 40, 52].map((bar) => barOfSection(blues, bar))).toEqual([11, 0, 11, 0, 0]);
    expect(range(17).map((bar) => barOfSection({ type: 'groove', index: 0 }, bar))).toEqual(
      range(17).map((bar) => bar % SECTION_BARS),
    );
  });
});
