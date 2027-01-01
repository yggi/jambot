import { describe, expect, it } from 'vitest';
import type { BarEnv } from './bar.ts';
import { CLAVES_NOTE, DRUM_NOTES, TOM_NOTES } from './drums.ts';
import { type DrumRole, SONG_METER, type WrittenNote } from './events.ts';
import { grooveBar } from './groove.ts';
import { composedLevel } from './performer.ts';
import { INITIAL_KEY } from './key.ts';
import type { FragmentHit } from './rhythm-query.ts';
import { INITIAL_STYLE } from './style.ts';
import { STRAIGHT } from './swing.ts';
import { buildTheme } from './progressions.ts';

const range = (n: number) => [...Array(n).keys()];

const ENV: BarEnv = {
  seed: 1,
  bar: 8,
  meter: SONG_METER,
  plan: {
    section: { type: 'groove', index: 1 },
    meter: SONG_METER,
    swing: '16n',
    key: INITIAL_KEY,
    melodic: 'plain',
    theme: buildTheme({
      seed: 1,
      index: 1,
      kind: 'A',
      key: INITIAL_KEY,
      harm: 0.5,
      entropy: 0,
      a: null,
    }),
  },
  barInSection: 0,
  style: INITIAL_STYLE,
  swing: STRAIGHT,
  barEnergy: 0.6,
  chords: [],
  next: [],
  offer: null,
};

const own = (role: DrumRole, step: number, note: number = DRUM_NOTES.kick): WrittenNote => ({
  part: 'drums',
  role,
  step,
  note,
  length: 1,
});
const frag = (
  role: string,
  step: number,
  velocity = 90,
  note: number = DRUM_NOTES.kick,
): FragmentHit => ({
  role,
  note,
  step,
  velocity,
});
const read = (notes: readonly WrittenNote[]) => notes.map((n) => `${n.role}${n.step}:${n.note}`);

describe('the drummer plays the composer’s rhythm whole (#397, #656)', () => {
  it('plays its own bar as it is where there is no rhythm, and rests with one that rests', () => {
    const bar = [own('kick', 0), own('hat', 2, DRUM_NOTES.closedHat)];
    expect(grooveBar(ENV, bar, null)).toEqual(bar);
    expect(grooveBar(ENV, bar, [])).toEqual([]);
  });

  it('plays every hit of the fragment’s, however many its own bar has of the role, and none of its own', () => {
    const rhythm = [
      frag('kick', 2, 50),
      frag('kick', 4, 100),
      frag('ghost', 7, 40, DRUM_NOTES.snare),
      frag('ostinato', 8, 38, TOM_NOTES.midTom),
      frag('kick', 10, 80),
    ];
    const all = ['kick2:36', 'kick4:36', 'ghost7:38', 'ostinato8:45', 'kick10:36'];
    for (const bar of [[], [own('kick', 0)], range(16).map((s) => own('kick', s))])
      expect(read(grooveBar(ENV, bar, rhythm))).toEqual(all);
  });

  it('plays as many hits at any energy, each at the fragment’s level driven by it: a section’s intensity is how hard, not how many', () => {
    const rhythm = [frag('kick', 0, 100), frag('hat', 2, 40, DRUM_NOTES.closedHat)];
    for (const barEnergy of [0, 0.25, 0.5, 1]) {
      const env = { ...ENV, barEnergy };
      const played = grooveBar(env, [], rhythm);
      // (within one: an accent is a whole number)
      [100, 40].forEach((v, i) =>
        expect(
          Math.abs(composedLevel(env, played[i]!) - v * (0.65 + 0.35 * barEnergy)),
        ).toBeLessThanOrEqual(0.5),
      );
      expect(played.length).toBe(2);
    }
  });

  it('plays the hats alone in a breakdown, and no clave', () => {
    const env: BarEnv = {
      ...ENV,
      plan: { ...ENV.plan, section: { type: 'breakdown', index: 1 } },
    };
    const rhythm = [frag('kick', 0), frag('hat', 2, 40, DRUM_NOTES.closedHat)];
    expect(read(grooveBar(env, [own('kick', 0)], rhythm, [frag('clave', 3)]))).toEqual(['hat2:42']);
  });

  it('leaves the fragment’s own fill out, and ends on the section’s where its own bar fills: the found one, else its own run', () => {
    const bar = [own('kick', 0), own('fill', 14, DRUM_NOTES.snare)];
    const rhythm = [frag('backbeat', 12, 100, 38), frag('fill', 13, 60, 38)];
    expect(read(grooveBar(ENV, bar, rhythm))).toEqual(['backbeat12:38', 'fill14:38']);
    const found = { ...ENV, plan: { ...ENV.plan, fillFragment: 'snare_run' } };
    expect(read(grooveBar(found, bar, rhythm))).toEqual([
      'backbeat12:38',
      'fill12:38',
      'fill13:38',
      'fill14:38',
      'fill15:38',
    ]);
    // (a bar that doesn't fill plays neither)
    expect(read(grooveBar(found, [], rhythm))).toEqual(['backbeat12:38']);
  });

  it('plays the clave whole beside the groove, at the drummer’s own level, since a clave writes none', () => {
    const clave = [frag('clave', 3, 90, CLAVES_NOTE), frag('clave', 6, 20, CLAVES_NOTE)];
    const played = grooveBar(ENV, [], [frag('euclid', 3, 70, DRUM_NOTES.rim)], clave);
    expect(read(played)).toEqual(['euclid3:37', 'clave3:75', 'clave6:75']);
    expect(played[2]).toEqual(own('clave', 6, CLAVES_NOTE));
  });

  it('plays no hit off the bar’s steps', () => {
    expect(
      read(grooveBar(ENV, [], [frag('kick', 0), frag('kick', 16)], [frag('clave', 20, 90, 37)])),
    ).toEqual(['kick0:36']);
  });
});
