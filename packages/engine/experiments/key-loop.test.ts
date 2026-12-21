import { describe, expect, it } from 'vitest';
import { HISTORY_DECAY, SECTION_BARS, timeConstant } from '../src/index.ts';
import { keyLoops } from './key-loop.ts';

/** E19 over 10 seeds of 33 sections: still, and where the key moves most. */
const still = keyLoops(0, 10);
const moving = keyLoops(1, 10);
const named = (name: string) => moving.find((m) => m.preset === name)!;
/** The same under the radio's walk (#313 step 4): the style wanders, so the reach and the chance to move do. */
const wandering = keyLoops(1, 10, true);
const slow = keyLoops(0.3, 10, true);
const wanders = (name: string) => wandering.find((m) => m.preset === name)!;

describe('the key’s loop, left alone (E19)', () => {
  it('remembers for about 6.7 bars, less than the section the key is held for (A4, C9)', () => {
    expect(timeConstant(HISTORY_DECAY)).toBeCloseTo(6.67, 2);
    expect(timeConstant(HISTORY_DECAY)).toBeLessThan(SECTION_BARS);
  });

  it('bounds each jump by the style’s reach, and moves at no entropy never (A4, C9)', () => {
    for (const m of moving) expect(m.widestJump, m.preset).toBeLessThanOrEqual(m.reach);
    for (const m of still) expect([m.preset, m.jumpRate, m.back]).toEqual([m.preset, 0, 1]);
  });

  it('has no key of its own to return to: where it moves, it ends as far from where it opened as a key drawn at random, but Funk in songs (Q11, #655)', () => {
    // A key drawn evenly round the circle lies 3 fifths from any other on average.
    // Funk, whose reach is one fifth, ends 2 fifths away and back on its first key in 3 runs of 10 in songs (#655):
    // more than 2 and at most 1 in 10 before #655's song forms, where it held with the others.
    for (const m of moving.filter((m) => m.reach > 0 && m.preset !== 'Funk')) {
      expect(m.drift.at(-1), m.preset).toBeGreaterThan(2);
      expect(m.back, m.preset).toBeLessThanOrEqual(0.1);
    }
    expect([named('Funk').drift.at(-1), named('Funk').back]).toEqual([2, 0.3]);
  });

  it('reads a key held a section or more back from the band’s chords where the harmony is rich, and not always where it is thin (F3, C9, Q12)', () => {
    const held = (name: string) => still.find((m) => m.preset === name)!.heldError;
    for (const name of ['Deep house', 'Bossa nova', 'Swing jazz']) expect(held(name), name).toBe(0);
    // (Techno read above 0.01 before #655's song forms, 0.0094 in songs, and 0.069 since the station holds one song at
    // entropy 0, #547 rung 5: its themes never renewed)
    for (const name of ['Synth-pop', 'Lo-fi hip hop']) expect(held(name), name).toBeLessThan(0.01);
    for (const name of ['Ambient', 'Funk', 'Techno'])
      expect(held(name), name).toBeGreaterThan(0.01);
  });

  it('brings the history’s centre to a new key in under 4 bars, but not by the section’s end where the harmony is thin (A4, C9)', () => {
    for (const m of moving.filter((m) => m.reach > 0)) {
      expect(m.centreLag, m.preset).toBeLessThan(4);
      expect(m.centreError, m.preset).toBeGreaterThan(0.2);
    }
    // (Swing jazz missed none before a contrast with only A's on offer played A's, the owner's ruling of 2026-12-20; its
    // head now plays its solos' changes, and the centre misses 0.0046 of its bars)
    expect(named('Swing jazz').centreMissed).toBeLessThan(0.01);
    expect(named('Bossa nova').centreMissed).toBeLessThan(0.05);
    expect(named('Funk').centreMissed).toBeGreaterThan(0.2);
    expect(named('Ambient').centreMissed).toBeGreaterThan(0.4);
  });

  it('still has no home under the radio’s station: where the key moves it ends more than 1.5 fifths from where it opened (a random key lies 3), and is back on it in at most 1 run in 5 (Q11, #313, #655, #832)', () => {
    // (Funk in songs was the exception under the radio's walk before #832, ending 1.5 fifths away and back in 4 runs
    // of 10, 1.6 before cells v0.30.0; under its station's cells text it ends 2.2 away, back in 1)
    for (const m of wandering.filter((m) => m.reach > 0)) {
      expect(m.drift.at(-1), m.preset).toBeGreaterThan(1.5);
      expect(m.back, m.preset).toBeLessThanOrEqual(0.2);
    }
    expect([wanders('Funk').drift.at(-1), wanders('Funk').back]).toEqual([2.2, 0.1]);
  });

  it('moves a key the preset holds still once the walk has raised its harmony, and then leaves it as wide a jump as the walk’s harmony reaches (#313)', () => {
    // Techno holds its key at every entropy (E19), and its reach is 0.
    expect(named('Techno').jumpRate).toBe(0);
    expect(wanders('Techno').jumpRate).toBeGreaterThan(0.4);
    expect(wanders('Techno').widestJump).toBeGreaterThan(wanders('Techno').reach);
    expect(slow.find((m) => m.preset === 'Techno')!.jumpRate).toBeGreaterThan(0);
    // The reach is the preset's at the opening only: the walk's harmony takes it past.
    expect(Math.max(...wandering.map((m) => m.widestJump - m.reach))).toBeGreaterThan(0);
  });

  it('keeps a station that opens with no harmony to move by nearer its opening key at a low entropy, which the station takes a long while to leave (#313, #832)', () => {
    const low = (name: string) => slow.find((m) => m.preset === name)!;
    expect(low('Techno').drift.at(-1)).toBeLessThan(wanders('Techno').drift.at(-1)! + 1e-9);
    expect(low('Techno').back).toBeGreaterThan(0.5);
    // (Funk, whose thin harmony held it too under the radio's walk, 0.9 fifths and back in 7 runs of 10, ends 2.5
    // away and back in 2 under its station's cells text, farther than at entropy 1: #832's finding)
    expect([low('Funk').drift.at(-1), low('Funk').back]).toEqual([2.5, 0.2]);
  });
});
