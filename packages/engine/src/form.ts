/**
 * Form: which section follows which.
 *
 * A song is a chain of sections, eight bars each, or as many whole laps of the progression a section plays as reach
 * eight (12 bars for the twelve-bar blues, #777). Which section comes next
 * is a Markov chain over six kinds, weighted by the style's energy and
 * entropy: high energy builds and drops, low entropy stays in the groove.
 * An intro always leads into a groove, and a build always drops.
 *
 * The chain is a machine at section rate: it reads the seed, the section's
 * index and the style where the section starts, and carries the section
 * before. The band holds its output for the section's bars.
 */

import type { Machine } from './machine.ts';
import { draw, pick } from './random.ts';
import { kindOffset, songFormAt, songSections } from './section-kinds.ts';
import type { Style } from './style.ts';
import { SECTION_KINDS, SECTION_TYPES as FEEL_SECTIONS } from '@yggi/cells/library';

/**
 * The kinds a song form adds to the chain's six (yggi/cells#814; `solo`, `coro` and `mambo` since cells v0.30.0), which
 * cells lists only as strings (`SECTION_KINDS`).
 */
type SongKind = 'verse' | 'chorus' | 'outro' | 'solo' | 'coro' | 'mambo';

/** A section's kind: one of the feel's six (cells' `SECTION_TYPES`), the chain's, or one a song form adds. */
export type SectionType = (typeof FEEL_SECTIONS)[number] | SongKind;

/**
 * Every kind of section, cells' library's (`SECTION_KINDS`): the chain's six, as the feel frames them (cells'
 * `SECTION_TYPES`), then those a song form adds (a verse, a chorus, an outro, a solo, a coro and a mambo), in the library's order.
 */
export const SECTION_TYPES: readonly SectionType[] = [
  ...FEEL_SECTIONS,
  ...SECTION_KINDS.filter((kind) => !(FEEL_SECTIONS as readonly string[]).includes(kind)),
] as SectionType[];

export const SECTION_BARS = 8;

export interface Section {
  readonly type: SectionType;
  /** Counted from the session's first section. */
  readonly index: number;
  /** The song form it is a section of (#655), where the style found one: the form's id, which of its sections, of how many. */
  readonly song?: SongAt;
  /**
   * The bar it starts on, where that isn't its index's `SECTION_BARS` (#777): a section before it was of another
   * length. Read it with `sectionStart`.
   */
  readonly start?: number;
  /** How many bars it lasts, where that isn't `SECTION_BARS` (#777). Read it with `sectionBars`. */
  readonly bars?: number;
}

/** The bar a section starts on (#777): its own, else its index's. */
export const sectionStart = (section: Section): number =>
  section.start ?? section.index * SECTION_BARS;

/** How many bars a section lasts (#777): its own count, else `SECTION_BARS`. */
export const sectionBars = (section: Section): number => section.bars ?? SECTION_BARS;

/**
 * Which bar of its section a bar of the clock is (#777): counted from the section's start, and again from its top
 * past its end, as a bar a held loop plays on (#628) is.
 */
export function barOfSection(section: Section, bar: number): number {
  const bars = sectionBars(section);
  return (((bar - sectionStart(section)) % bars) + bars) % bars;
}

/**
 * The section a bar of the clock falls in, as the band counts it from a section's plan (#777): that section, or a whole
 * number of its lengths on, where a held loop played it again past its end (#628). Its index, first bar and count of
 * bars.
 */
export function sectionAt(
  section: Section,
  bar: number,
): { readonly index: number; readonly start: number; readonly bars: number } {
  const bars = sectionBars(section);
  const laps = Math.floor((bar - sectionStart(section)) / bars);
  return { index: section.index + laps, start: sectionStart(section) + laps * bars, bars };
}

/**
 * A section moved on with the clock by `by` bars (#821), as a held loop moves the bar the band decided next: its first
 * bar the nearest at or past its index's 8-bar grid that keeps each bar's place in it, so a section held for a whole
 * number of its lengths is the section it was.
 */
export function slid(section: Section, by: number): Section {
  const bars = sectionBars(section);
  const grid = section.index * SECTION_BARS;
  const start = grid + ((((sectionStart(section) + by - grid) % bars) + bars) % bars);
  return bounded(section, start, bars);
}

/**
 * The section's bounds as a plan writes them (#777): its start and its count of bars each written only where it differs
 * from what its index gives, so a song of 8-bar sections reads as it did.
 */
export function bounded(section: Section, start: number, bars: number): Section {
  const { type, index, song } = section;
  return {
    type,
    index,
    ...(song === undefined ? {} : { song }),
    ...(start === section.index * SECTION_BARS ? {} : { start }),
    ...(bars === SECTION_BARS ? {} : { bars }),
  };
}

/** Where a section stands in its song form. */
export interface SongAt {
  readonly form: string;
  readonly at: number;
  readonly of: number;
}

export interface FormEnv {
  readonly seed: number;
  readonly index: number;
  /** The style where the section starts. */
  readonly style: Style;
  /**
   * The song form a song starting here is played on, where the station chose one (`rotation.ts`, #547 rung 5): a form
   * by id, or null for the chain. With none, the form cells finds at the style. Read only where a song starts.
   */
  readonly form?: string | null;
}

/** Which kinds may follow each. */
const FOLLOWERS: Record<SectionType, readonly SectionType[]> = {
  intro: ['groove'],
  groove: ['groove', 'bridge', 'build'],
  bridge: ['groove', 'build', 'breakdown'],
  build: ['drop'],
  drop: ['drop', 'breakdown', 'groove'],
  breakdown: ['build', 'groove'],
  // (a song form's own kinds, which the chain never chooses: where a song ends in one and no form is found, it goes on)
  verse: ['groove', 'bridge', 'build'],
  chorus: ['groove', 'bridge', 'build'],
  outro: ['intro'],
  solo: ['groove', 'bridge', 'build'],
  coro: ['groove', 'bridge', 'build'],
  mambo: ['groove', 'bridge', 'build'],
};

/** How strongly each kind is wanted next, by energy and entropy. An intro only starts a song. */
const appeal = (type: SectionType, energy: number, entropy: number): number => {
  switch (type) {
    case 'intro':
      return 0;
    case 'groove':
      return 0.3 * (1 - entropy) + 0.05;
    case 'bridge':
      return 0.35 + 0.2 * entropy;
    case 'build':
      return 0.1 + 0.45 * energy;
    case 'drop':
      return 0.3 * energy;
    case 'breakdown':
      return 0.35 - 0.15 * energy;
    case 'verse':
    case 'chorus':
    case 'outro':
    case 'solo':
    case 'coro':
    case 'mambo':
      return 0;
  }
};

/**
 * The kinds that may follow a section, each with its weight. Where there are
 * several, the weights never all vanish.
 */
export function followers(
  type: SectionType,
  energy: number,
  entropy: number,
): [SectionType, number][] {
  return FOLLOWERS[type].map((next) => [next, appeal(next, energy, entropy)]);
}

/**
 * The section chain, the generator on a miss (#655): section 0 is the intro, and each later one follows the one before,
 * weighted by energy and entropy. It never chooses a song form's own kinds; where the section before is one, it goes on
 * from it as `FOLLOWERS` says.
 */
export const chain: Machine<FormEnv, Section | null, null, Section> = {
  initial: null,
  advance({ seed, index, style }, before) {
    let type: SectionType = 'intro';
    if (index > 0) {
      // A kind with one follower goes there whatever its weight: a build
      // drops even at no energy.
      const options = followers(before?.type ?? 'intro', style.energy, style.entropy);
      const weights = options.length === 1 ? [1] : options.map(([, w]) => w);
      type = options[pick(draw(seed, 'form', index), weights)]![0];
    }
    const section = { type, index };
    return { carried: section, output: section };
  },
};

/**
 * The sections, a song at a time (#655): a song plays the song form cells finds at the style where it starts, its
 * sections in order (`songFormAt`, the facet `song`, yggi/cells#815), and the next song starts where it ends, at a
 * section boundary, the form asked for again. Where no form lies within the composer's reach, the chain plays.
 */
export const form: Machine<FormEnv, Section | null, null, Section> = {
  initial: null,
  advance(env, before) {
    const song = before?.song;
    if (song && song.at + 1 < song.of) {
      const next = { ...song, at: song.at + 1 };
      const section = { type: songSections(song.form)[next.at]!, index: env.index, song: next };
      return { carried: section, output: section };
    }
    const found = env.form === undefined ? songFormAt(env.style) : env.form;
    if (!found) return chain.advance(env, before, null);
    const sections = songSections(found);
    const section = {
      type: sections[0]!,
      index: env.index,
      song: { form: found, at: 0, of: sections.length },
    };
    return { carried: section, output: section };
  },
};

/**
 * How far a section moves a bar's energy from its style's: its kind's offset, a build ramping from −0.15 to +0.30 over
 * its bars, as cells' section fragments say it (`section-kinds.ts`, #655). A section text writes it as cells' sum of
 * the song's and the kind's (yggi/cells decision 096).
 */
export const energyOffset = (type: SectionType, barInSection: number): number =>
  kindOffset(type, barInSection);

/**
 * The energy a bar plays at: the style's energy shaped by its section, and
 * ramping up through a build from −0.15 to +0.30.
 */
export function barEnergy(energy: number, type: SectionType, barInSection: number): number {
  return Math.max(0, Math.min(1, energy + energyOffset(type, barInSection)));
}
