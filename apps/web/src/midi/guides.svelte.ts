/**
 * The guides of this device (#784, yggi/cells decision 112): silent helpers the band plays beside the score so hardware
 * follows it, the key's tonic for a transposing sequencer, the chord for an arpeggiator. Each is a fragment of cells'
 * facet `guide` with a name and a few settings, kept here under `GUIDES_KEY`, and active per setup, so the variants a
 * person wants are theirs to make rather than a list that grows. A guide is the client's own: it is added to the score
 * this device reads (`withGuides`), never sent (decision 063 §1), so two players in one session play different guides.
 *
 * Each guide a setup has active is a row of the patch (`guide:<id>`, `bandRows`), crossed to outputs like a part.
 * Cells plays a guide's notes on a voice at C4, the tonic on 60 to 71; `reference` is the note this device's
 * sequencer takes for no transposition, 60 or 48, and moves the notes by the difference (`shift`).
 */
import { activeSetup } from '@yggi/webmidi/core';
import type { Guide } from '@jambot/score';

/** Where the library is kept. */
export const GUIDES_KEY = 'jambot:guides';

/** The fragments a guide plays: cells' facet `guide`, each with the cell of the score it reads. */
export const GUIDE_FRAGMENTS = {
  tonic_guide: { label: 'Tonic', over: 'key', says: 'the key’s tonic, once a bar' },
  chord_guide: {
    label: 'Chord',
    over: 'harm',
    says: 'the chord’s root, third and fifth, as it changes',
  },
  root_guide: { label: 'Root', over: 'harm', says: 'the chord’s root, as it changes' },
  phrase_guide: { label: 'Phrase', over: 'key', says: 'the tonic on each phrase’s first bar' },
} as const;

export type GuideFragment = keyof typeof GUIDE_FRAGMENTS;

/**
 * The notes a sequencer takes for no transposition: 60 (C4 in scientific pitch, which Yamaha and Ableton call C3) or
 * 48 (an octave down). Named by the number, since the two names each mean both in different manuals.
 */
export const REFERENCES = [60, 48] as const;
export type Reference = (typeof REFERENCES)[number];

/** Where cells' voice places a guide's tonic: 60 to 71. A reference of 60 leaves the notes there. */
export const DEFAULT_REFERENCE: Reference = 60;

/** The shortest phrase the phrase guide plays (cells' `phrase_guide`: a phrase of one bar is the tonic guide). */
export const MIN_PHRASE_BARS = 2;

/** A guide as this device keeps it. */
export interface GuideEntry {
  /** A word of letters and digits: its row (`guide:<id>`) and its card in the score. */
  readonly id: string;
  readonly name: string;
  readonly fragment: GuideFragment;
  readonly reference: Reference;
  /** Whether a chord struck again on the next step holds (cells' `holdGuides`). */
  readonly hold: boolean;
  /** The phrase guide's phrase, in bars: four where none is kept. */
  readonly bars?: number;
}

export interface GuideLibrary {
  readonly version: 1;
  readonly guides: readonly GuideEntry[];
  /** By setup id, the guides it has active, in their order. */
  readonly active: Readonly<Record<string, readonly string[]>>;
}

/** What the player takes of an active guide: cells' guide, and how far its notes move to the device's reference. */
export interface PlayerGuide {
  readonly guide: Guide;
  readonly shift: number;
}

export interface GuideStore {
  load(): unknown;
  save(library: GuideLibrary): void;
}

const EMPTY: GuideLibrary = { version: 1, guides: [], active: {} };
const WORD = /^[A-Za-z][A-Za-z0-9]*$/;
const isRecord = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);

function readEntry(v: unknown): GuideEntry | null {
  if (!isRecord(v) || typeof v.id !== 'string' || !WORD.test(v.id)) return null;
  if (typeof v.fragment !== 'string' || !Object.hasOwn(GUIDE_FRAGMENTS, v.fragment)) return null;
  const fragment = v.fragment as GuideFragment;
  const bars =
    fragment === 'phrase_guide' && Number.isInteger(v.bars) && (v.bars as number) >= MIN_PHRASE_BARS
      ? (v.bars as number)
      : undefined;
  return {
    id: v.id,
    name: typeof v.name === 'string' && v.name.trim() ? v.name : GUIDE_FRAGMENTS[fragment].label,
    fragment,
    reference: REFERENCES.includes(v.reference as Reference)
      ? (v.reference as Reference)
      : DEFAULT_REFERENCE,
    hold: v.hold === true,
    ...(bars !== undefined && { bars }),
  };
}

/** A kept library read field by field: a guide that can't be played, and an active id no guide has, are dropped. */
export function readGuides(raw: unknown): GuideLibrary {
  if (!isRecord(raw)) return EMPTY;
  const guides: GuideEntry[] = [];
  for (const v of Array.isArray(raw.guides) ? raw.guides : []) {
    const entry = readEntry(v);
    if (entry && !guides.some((g) => g.id === entry.id)) guides.push(entry);
  }
  const ids = guides.map((g) => g.id);
  const active: Record<string, string[]> = {};
  if (isRecord(raw.active))
    for (const [setup, list] of Object.entries(raw.active)) {
      if (!Array.isArray(list)) continue;
      // (each id a guide has, once, in its first place)
      const kept = list.filter(
        (id, i): id is string =>
          typeof id === 'string' && ids.includes(id) && list.indexOf(id) === i,
      );
      if (kept.length) active[setup] = kept;
    }
  return { version: 1, guides, active };
}

/** The library a first visit has: each fragment cells offers once, none active. */
const firstLibrary = (): GuideLibrary => ({
  version: 1,
  guides: (Object.keys(GUIDE_FRAGMENTS) as GuideFragment[]).map((fragment, i) => ({
    id: `g${i + 1}`,
    name: GUIDE_FRAGMENTS[fragment].label,
    fragment,
    reference: DEFAULT_REFERENCE,
    hold: false,
  })),
  active: {},
});

/** A store in `localStorage` under `GUIDES_KEY`: a read or a write it can't make is none. */
export const localGuideStore = (key = GUIDES_KEY): GuideStore => ({
  load() {
    try {
      const text = localStorage.getItem(key);
      return text === null ? null : (JSON.parse(text) as unknown);
    } catch {
      return null;
    }
  },
  save(library) {
    try {
      localStorage.setItem(key, JSON.stringify(library));
    } catch {
      // Storage can be unavailable: the library plays on until the page goes.
    }
  },
});

/** A store in memory, starting from what is given: for tests. */
export function memoryGuideStore(kept: unknown = null): GuideStore {
  let held = kept;
  return { load: () => held, save: (library) => void (held = structuredClone(library)) };
}

/** Cells' guide for an entry: its card named by its id, over its fragment's cell. */
export const cellsGuide = (entry: GuideEntry): Guide => ({
  name: entry.id,
  id: entry.fragment,
  over: GUIDE_FRAGMENTS[entry.fragment].over,
  hold: entry.hold,
  ...(entry.bars !== undefined && { args: { bars: entry.bars } }),
});

export interface GuideDeckOptions {
  /** The book of setups, read for the setup in use. */
  readonly settings: { readonly book: Parameters<typeof activeSetup>[0] };
  /** Where the library is kept: `localStorage` under `GUIDES_KEY` by default. */
  readonly store?: GuideStore;
}

export class GuideDeck {
  library: GuideLibrary = $state.raw(EMPTY);
  readonly #settings: GuideDeckOptions['settings'];
  readonly #store: GuideStore;

  constructor({ settings, store = localGuideStore() }: GuideDeckOptions) {
    this.#settings = settings;
    this.#store = store;
    const kept = store.load();
    // (a first visit has cells' four to start from; a library emptied by a person stays empty)
    this.library = kept === null ? firstLibrary() : readGuides(kept);
  }

  get #setup(): string {
    return activeSetup(this.#settings.book).id;
  }

  /** The guides the setup in use has active, in its order. */
  get active(): GuideEntry[] {
    const ids = this.library.active[this.#setup] ?? [];
    return ids.flatMap((id) => this.library.guides.find((g) => g.id === id) ?? []);
  }

  /** What the player plays of the active guides: each one's cells guide and the shift to its device's reference. */
  forPlayer(): PlayerGuide[] {
    return this.active.map((entry) => ({
      guide: cellsGuide(entry),
      shift: entry.reference - DEFAULT_REFERENCE,
    }));
  }

  #keep(library: GuideLibrary): void {
    this.library = library;
    this.#store.save(library);
  }

  /** A guide on or off in the setup in use. */
  setActive(id: string, on: boolean): void {
    const setup = this.#setup;
    const ids = (this.library.active[setup] ?? []).filter((g) => g !== id);
    const next = on && this.library.guides.some((g) => g.id === id) ? [...ids, id] : ids;
    const rest = Object.fromEntries(
      Object.entries(this.library.active).filter(([other]) => other !== setup),
    );
    this.#keep({ ...this.library, active: next.length ? { ...rest, [setup]: next } : rest });
  }

  /** A new guide of a fragment, under the first id free: its id. */
  add(fragment: GuideFragment): string {
    let n = this.library.guides.length + 1;
    while (this.library.guides.some((g) => g.id === `g${n}`)) n++;
    const id = `g${n}`;
    const entry: GuideEntry = {
      id,
      name: GUIDE_FRAGMENTS[fragment].label,
      fragment,
      reference: DEFAULT_REFERENCE,
      hold: false,
    };
    this.#keep({ ...this.library, guides: [...this.library.guides, entry] });
    return id;
  }

  /** A guide's settings changed: read as a kept one is, so a value it can't take is left as it was. */
  update(id: string, change: Partial<Omit<GuideEntry, 'id' | 'fragment'>>): void {
    this.#keep({
      ...this.library,
      guides: this.library.guides.map((g) =>
        g.id === id ? (readEntry({ ...g, ...change }) ?? g) : g,
      ),
    });
  }

  /** A guide taken out of the library, and out of every setup. */
  remove(id: string): void {
    const active = Object.fromEntries(
      Object.entries(this.library.active)
        .map(([setup, ids]) => [setup, ids.filter((g) => g !== id)] as const)
        .filter(([, ids]) => ids.length > 0),
    );
    this.#keep({ version: 1, guides: this.library.guides.filter((g) => g.id !== id), active });
  }
}
