import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GuideDeck, memoryGuideStore } from '../midi/guides.svelte.ts';
import { MidiSettings } from '../midi/settings.svelte.ts';
import GuideList from './GuideList.svelte';

beforeEach(() => {
  cleanup();
  localStorage.clear();
});

function list() {
  const settings = new MidiSettings();
  const guides = new GuideDeck({ settings, store: memoryGuideStore() });
  const onremove = vi.fn();
  render(GuideList, { guides, onremove });
  return { guides, onremove };
}

describe('the guides of this device, listed under the patch (#784)', () => {
  it('lists the library and turns a guide on in the setup in use', async () => {
    const { guides } = list();
    const on = screen.getByRole('checkbox', { name: 'Tonic in this setup' });
    expect(on).not.toBeChecked();
    await fireEvent.click(on);
    expect(guides.active.map((g) => g.name)).toEqual(['Tonic']);
    expect(on).toBeChecked();
  });

  it('sets a guide’s reference note, its hold and its phrase, each where its fragment takes it', async () => {
    const { guides } = list();
    await fireEvent.change(screen.getByRole('combobox', { name: 'Reference note of Root' }), {
      target: { value: '48' },
    });
    expect(guides.library.guides.find((g) => g.name === 'Root')!.reference).toBe(48);
    await fireEvent.click(screen.getByRole('checkbox', { name: 'Hold Chord until it changes' }));
    expect(guides.library.guides.find((g) => g.name === 'Chord')!.hold).toBe(true);
    // (the tonic and the phrase strike once a bar: no hold; the phrase alone has bars)
    expect(screen.getAllByRole('checkbox', { name: /^Hold .* until it changes$/ })).toHaveLength(2);
    expect(screen.getAllByRole('spinbutton')).toHaveLength(1);
    await fireEvent.change(screen.getByRole('spinbutton', { name: 'Bars of a phrase of Phrase' }), {
      target: { value: '8' },
    });
    expect(guides.library.guides.find((g) => g.name === 'Phrase')!.bars).toBe(8);
  });

  it('adds a guide of the fragment chosen, and removes one, telling the page so its crossings go', async () => {
    const { guides, onremove } = list();
    await fireEvent.change(screen.getByRole('combobox', { name: 'Guide to add' }), {
      target: { value: 'chord_guide' },
    });
    await fireEvent.click(screen.getByRole('button', { name: 'Add a guide' }));
    expect(guides.library.guides.filter((g) => g.fragment === 'chord_guide')).toHaveLength(2);
    await fireEvent.click(screen.getByRole('button', { name: 'Remove Tonic' }));
    expect(guides.library.guides.some((g) => g.name === 'Tonic')).toBe(false);
    expect(onremove).toHaveBeenCalledWith('g1');
  });
});
