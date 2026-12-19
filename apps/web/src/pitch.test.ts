// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { pitchColour } from './pitch.ts';
import file from './pitch-colour.vectors.json';

describe('the pitch colours: the hub’s pitch-colour contract, version 2', () => {
  it('is the version the vectors are', () => {
    expect([file.contract, file.version]).toEqual(['pitch-colour', 2]);
  });

  it('meets every whole note’s vector from its pitch class and octave', () => {
    // (the vectors between the notes are for a continuous axis, which nothing here draws)
    const notes = file.vectors.filter((v) => Number.isInteger(v.midi));
    const missed = notes.filter((v) => pitchColour(v.pc, v.octave) !== v.hex).map((v) => v.midi);
    expect(notes.length).toBe(128);
    expect(missed).toEqual([]);
  });

  it('takes any pitch class round the wheel', () => {
    for (let pc = -12; pc < 24; pc++)
      expect(pitchColour(pc)).toBe(pitchColour(((pc % 12) + 12) % 12));
  });
});
