import { DRUM_NOTES } from '@jambot/engine';
import { fireEvent, render, screen } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';
import type { PerformerView, TracksView } from '../tracks.ts';
import Rhythm from './Rhythm.svelte';

const { kick, snare } = DRUM_NOTES;

const drums = (notes: PerformerView['notes']): PerformerView => ({
  performer: 'drums',
  label: 'Drums',
  status: 'Playing.',
  sounding: [],
  notes,
  motifs: [],
  muted: false,
  soloed: false,
  sounds: true,
  level: 1,
});

const tracks = (over: Partial<TracksView> = {}): TracksView => ({
  first: 0,
  frame: [0, 16, 32, 48, 64].map((start) => ({
    start,
    steps: 16,
    pulses: [0, 4, 8, 12].map((p) => start + p),
  })),
  span: 80,
  playhead: 36,
  performers: [
    drums([
      { step: 32, note: kick, length: 1 },
      { step: 36, note: snare, length: 1 },
    ]),
  ],
  players: [],
  ...over,
});

const props = (over = {}) => ({
  tracks: tracks(),
  rhythm: [],
  plays: false,
  down: new Set<number>(),
  sounding: [],
  onnote: () => {},
  ontoggle: () => {},
  onrecord: () => {},
  onplays: () => {},
  onclear: () => {},
  ...over,
});

/** The grid: one application, its cursor told in its label. */
const grid = () => screen.getByRole('application');
/** The cursor moved from the grid's first cell (Kick, step 1) to a row and a step, both from 0. */
const at = async (row: number, step: number) => {
  await fireEvent.keyDown(grid(), { key: 'Home' });
  for (let i = 0; i < 8; i++) await fireEvent.keyDown(grid(), { key: 'ArrowUp' });
  for (let i = 0; i < row; i++) await fireEvent.keyDown(grid(), { key: 'ArrowDown' });
  for (let i = 0; i < step; i++) await fireEvent.keyDown(grid(), { key: 'ArrowRight' });
  return grid().getAttribute('aria-label');
};

describe('the rhythm view', () => {
  it('draws the bar heard as a grid: a row for each sound, a column for each step, the band’s hits and the step heard', async () => {
    render(Rhythm, props());
    expect(await at(0, 0)).toBe('Kick, step 1: the band');
    expect(await at(1, 4)).toBe('Snare, step 5: the band, heard');
    expect(await at(0, 1)).toBe('Kick, step 2');
    await fireEvent.keyDown(grid(), { key: 'End' });
    expect(grid()).toHaveAttribute('aria-label', 'Kick, step 16');
  });

  it('is as many steps as the bar heard is long: fourteen in 7/8', async () => {
    const seven = tracks({
      frame: [0, 14, 28, 42, 56].map((start) => ({ start, steps: 14, pulses: [start] })),
      playhead: 30,
    });
    render(Rhythm, props({ tracks: seven }));
    await at(0, 0);
    await fireEvent.keyDown(grid(), { key: 'End' });
    expect(grid()).toHaveAttribute('aria-label', 'Kick, step 14');
  });

  it('draws the person’s pattern, ringed where the band hits too', async () => {
    render(
      Rhythm,
      props({
        rhythm: [
          { note: kick, step: 0 },
          { note: snare, step: 2 },
        ],
      }),
    );
    expect(await at(0, 0)).toBe('Kick, step 1: mine and the band');
    expect(await at(1, 2)).toBe('Snare, step 3: mine');
  });

  it('watches by default: a tap on the grid does nothing until it edits', async () => {
    const ontoggle = vi.fn();
    render(Rhythm, props({ ontoggle, rhythm: [{ note: snare, step: 2 }] }));
    await at(0, 2);
    await fireEvent.keyDown(grid(), { key: 'Enter' });
    expect(ontoggle).not.toHaveBeenCalled();
    await fireEvent.click(screen.getByRole('radio', { name: 'Edit' }));
    await fireEvent.keyDown(grid(), { key: 'Enter' });
    expect(ontoggle).toHaveBeenCalledWith(kick, 2);
    // (a hit of the band's is never edited: Enter there puts one of the person's own in)
    await at(0, 0);
    await fireEvent.keyDown(grid(), { key: 'Enter' });
    expect(ontoggle).toHaveBeenLastCalledWith(kick, 0);
    await at(1, 2);
    await fireEvent.keyDown(grid(), { key: 'Delete' });
    expect(ontoggle).toHaveBeenLastCalledWith(snare, 2);
  });

  it('records what the pads play while it records, and only then', async () => {
    const onrecord = vi.fn();
    const onnote = vi.fn();
    render(Rhythm, props({ onrecord, onnote }));
    const snarePad = screen.getByRole('button', { name: 'Snare' });
    await fireEvent.pointerDown(snarePad, { pointerId: 1 });
    expect(onnote).toHaveBeenCalledWith(snare, 100, true);
    expect(onrecord).not.toHaveBeenCalled();
    await fireEvent.pointerUp(snarePad, { pointerId: 1 });
    await fireEvent.click(screen.getByRole('radio', { name: '● Rec' }));
    await fireEvent.pointerDown(snarePad, { pointerId: 1 });
    expect(onrecord).toHaveBeenCalledWith(snare);
  });

  it('plays the pattern here on Mine, and clears it', async () => {
    const onplays = vi.fn();
    const onclear = vi.fn();
    const { rerender } = render(Rhythm, props({ onplays, onclear }));
    expect(screen.getByRole('button', { name: 'Clear' })).toBeDisabled();
    await fireEvent.click(screen.getByRole('button', { name: '▶ Mine' }));
    expect(onplays).toHaveBeenCalledWith(true);
    await rerender({ rhythm: [{ note: kick, step: 0 }], plays: true });
    expect(screen.getByRole('button', { name: '▶ Mine' })).toHaveAttribute('aria-pressed', 'true');
    await fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(onclear).toHaveBeenCalledOnce();
  });
});
