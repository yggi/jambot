import { fireEvent, render, screen } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';
import { pitchColour } from '../pitch.ts';
import Keyboard from './Keyboard.svelte';

describe('the on-screen keyboard', () => {
  it('offers every key from C4 to E5, named', () => {
    render(Keyboard, { down: new Set<number>(), onnote: () => {} });
    expect(screen.getByRole('button', { name: 'C4' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'D♯4' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'E5' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'F5' })).toBeNull();
  });

  it('sounds a note on pointer down, and releases it on pointer up', async () => {
    const onnote = vi.fn();
    render(Keyboard, { down: new Set<number>(), onnote });
    const c4 = screen.getByRole('button', { name: 'C4' });
    await fireEvent.pointerDown(c4, { pointerId: 1 });
    expect(onnote).toHaveBeenCalledWith(60, 100, true);
    await fireEvent.pointerUp(c4, { pointerId: 1 });
    expect(onnote).toHaveBeenLastCalledWith(60, 0, false);
  });

  it('releases on a cancelled pointer too, such as a palm rejection', async () => {
    const onnote = vi.fn();
    render(Keyboard, { down: new Set<number>(), onnote });
    const c4 = screen.getByRole('button', { name: 'C4' });
    await fireEvent.pointerDown(c4, { pointerId: 2 });
    await fireEvent.pointerCancel(c4, { pointerId: 2 });
    expect(onnote).toHaveBeenLastCalledWith(60, 0, false);
  });

  it('lights a key that is held, from any source', () => {
    render(Keyboard, { down: new Set([60]), onnote: () => {} });
    expect(screen.getByRole('button', { name: 'C4' })).toHaveClass('on');
    expect(screen.getByRole('button', { name: 'D4' })).not.toHaveClass('on');
  });

  it('marks the notes of the scale it is given, and no others', () => {
    render(Keyboard, { down: new Set<number>(), scale: [0, 2, 4, 5, 7, 9, 11], onnote: () => {} });
    expect(screen.getByRole('button', { name: 'C4' })).toHaveClass('dot');
    expect(screen.getByRole('button', { name: 'C♯4' })).not.toHaveClass('dot');
  });

  it('lights each key in its pitch’s colour, the hub’s v2, lighter an octave up', () => {
    render(Keyboard, { down: new Set<number>(), sounding: [], onnote: () => {} });
    const swatch = (name: string) =>
      screen.getByRole('button', { name }).style.getPropertyValue('--swatch');
    expect(['C4', 'E4', 'A4', 'C5'].map(swatch)).toEqual([
      pitchColour(0),
      pitchColour(4),
      pitchColour(9),
      pitchColour(0, 1),
    ]);
    expect(swatch('C5')).not.toBe(swatch('C4'));
  });

  it('lights a note the band’s own lead is heard sounding', () => {
    render(Keyboard, { down: new Set<number>(), sounding: [64], onnote: () => {} });
    expect(screen.getByRole('button', { name: 'E4' })).toHaveClass('on');
    expect(screen.getByRole('button', { name: 'C4' })).not.toHaveClass('on');
  });

  it('writes each key’s name on it only when named', () => {
    const { unmount } = render(Keyboard, { down: new Set<number>(), onnote: () => {} });
    expect(screen.getByRole('button', { name: 'C4' }).textContent?.trim()).toBe('');
    unmount();
    render(Keyboard, { down: new Set<number>(), named: true, onnote: () => {} });
    expect(screen.getByRole('button', { name: 'D♯4' }).textContent).toContain('D♯4');
  });
});
