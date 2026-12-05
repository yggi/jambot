import { beforeEach, describe, expect, it } from 'vitest';
import { chooseDevice } from '@yggi/webmidi/core';
import {
  DEFAULT_REFERENCE,
  GUIDES_KEY,
  GUIDE_FRAGMENTS,
  GuideDeck,
  type GuideStore,
  memoryGuideStore,
  readGuides,
} from './guides.svelte.ts';
import { MidiSettings } from './settings.svelte.ts';

beforeEach(() => localStorage.clear());

/** A deck over settings with one output, and the store it keeps its library in. */
function deck(kept: unknown = null) {
  const settings = new MidiSettings();
  settings.book = chooseDevice(settings.book, 'o1', { id: 'out-1', name: 'Juno' });
  const store: GuideStore = memoryGuideStore(kept);
  return { settings, store, guides: new GuideDeck({ settings, store }) };
}

describe('the guide library (#784): kept on this device, active per setup', () => {
  it('starts a first visit with the four guides cells offers, none active', () => {
    const { guides } = deck();
    expect(guides.library.guides.map((g) => g.fragment)).toEqual(Object.keys(GUIDE_FRAGMENTS));
    expect(guides.active).toEqual([]);
    expect(guides.forPlayer()).toEqual([]);
  });

  it('keeps a library a person emptied empty', () => {
    const { guides } = deck({ version: 1, guides: [], active: {} });
    expect(guides.library.guides).toEqual([]);
  });

  it('turns a guide on in the setup in use alone, kept, and gives the player its cells guide and its octave shift', () => {
    const { guides, store, settings } = deck();
    const tonic = guides.library.guides.find((g) => g.fragment === 'tonic_guide')!;
    guides.setActive(tonic.id, true);
    expect(guides.active.map((g) => g.id)).toEqual([tonic.id]);
    expect(guides.forPlayer()).toEqual([
      { guide: { name: tonic.id, id: 'tonic_guide', over: 'key', hold: false }, shift: 0 },
    ]);
    expect(readGuides(store.load()).active).toEqual({ [settings.setup.id]: [tonic.id] });
    // (another setup has its own: none)
    settings.book = { ...settings.book, active: 'elsewhere' };
    expect(guides.active).toEqual([]);
  });

  it('places a guide an octave down where its reference is C3 (48), and passes its phrase length and hold to cells', () => {
    const { guides } = deck();
    const phrase = guides.library.guides.find((g) => g.fragment === 'phrase_guide')!;
    const chord = guides.library.guides.find((g) => g.fragment === 'chord_guide')!;
    guides.update(phrase.id, { reference: 48, bars: 8 });
    guides.update(chord.id, { hold: true });
    guides.setActive(phrase.id, true);
    guides.setActive(chord.id, true);
    expect(guides.forPlayer()).toEqual([
      {
        guide: { name: phrase.id, id: 'phrase_guide', over: 'key', hold: false, args: { bars: 8 } },
        shift: -12,
      },
      { guide: { name: chord.id, id: 'chord_guide', over: 'harm', hold: true }, shift: 0 },
    ]);
  });

  it('adds a guide of a fragment under a new id, and removes one from the library and from every setup', () => {
    const { guides } = deck();
    const id = guides.add('root_guide');
    expect(guides.library.guides.filter((g) => g.fragment === 'root_guide')).toHaveLength(2);
    guides.setActive(id, true);
    guides.remove(id);
    expect(guides.library.guides.some((g) => g.id === id)).toBe(false);
    expect(guides.active).toEqual([]);
  });

  it('reads a kept library field by field, dropping junk', () => {
    const read = readGuides({
      version: 1,
      guides: [
        { id: 'g1', name: 'Tonic', fragment: 'tonic_guide', reference: 60 },
        { id: 'g2', name: 'Odd', fragment: 'no_such_guide', reference: 60 },
        { id: 'bad id', name: 'Space', fragment: 'tonic_guide' },
        { id: 'g3', name: 'Low', fragment: 'root_guide', reference: 12, hold: 'yes' },
        { id: 'g4', name: 'Phrase', fragment: 'phrase_guide', bars: 1 },
      ],
      active: { s1: ['g1', 'g9', 3], s2: 'g1' },
    });
    expect(read.guides).toEqual([
      { id: 'g1', name: 'Tonic', fragment: 'tonic_guide', reference: 60, hold: false },
      { id: 'g3', name: 'Low', fragment: 'root_guide', reference: DEFAULT_REFERENCE, hold: false },
      {
        id: 'g4',
        name: 'Phrase',
        fragment: 'phrase_guide',
        reference: DEFAULT_REFERENCE,
        hold: false,
      },
    ]);
    expect(read.active).toEqual({ s1: ['g1'] });
    expect(readGuides('junk')).toEqual({ version: 1, guides: [], active: {} });
  });

  it('keeps its library under its own key in the browser by default', () => {
    const settings = new MidiSettings();
    const guides = new GuideDeck({ settings });
    guides.setActive(guides.library.guides[0]!.id, true);
    expect(JSON.parse(localStorage.getItem(GUIDES_KEY)!).active[settings.setup.id]).toHaveLength(1);
  });
});
