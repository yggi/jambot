import { describe, expect, it } from 'vitest';
import { keyboardLayout } from '@yggi/webmidi/core';
import { scaleLayout } from './keyboard.ts';
import { type Performer, PERFORMERS } from './sounding.ts';
import type { LaneNote, PerformerView, TracksView } from './tracks.ts';
import {
  EDGE,
  ROLL_AHEAD,
  ROLL_BEHIND,
  leadRoll,
  playerOutline,
  rollEvents,
  rollMarks,
  rollView,
} from './rollView.ts';

const keys = keyboardLayout(60, 76);
const note = (step: number, pitch: number, length = 2) => ({ step, note: pitch, length });
const lead = PERFORMERS.indexOf('lead');

describe('the roll’s time', () => {
  it('shows the steps ahead of the one heard and those played behind it', () => {
    expect(rollView(40)).toEqual([40 - ROLL_BEHIND, 40 + ROLL_AHEAD]);
  });

  it('draws a line where each bar starts, of those on the roll, and the time heard', () => {
    const marks = rollMarks(40, [16, 32, 48, 64, 80], keys, []);
    expect(marks.lines).toEqual([32, 48]);
    expect(marks.now).toBe(40);
    expect(marks.edges).toBe(EDGE);
  });

  it('marks the column of each key of the scale', () => {
    expect(rollMarks(40, [], keyboardLayout(60, 64), [0, 4]).marked).toEqual([60, 64]);
  });

  it('shapes each voice its own way, the lead full and the others faint behind it', () => {
    const marks = rollMarks(40, [], keys, []);
    expect(marks.shapes?.[lead]).toBe('chevron');
    expect(marks.shapes?.[PERFORMERS.indexOf('comp')]).toBe('pill');
    expect(marks.alphas?.[lead]).toBe(1);
    expect(marks.alphas?.[PERFORMERS.indexOf('bass')]).toBe(0.3);
    expect(marks.outlines?.[playerOutline(2)]).toBe('var(--source-2)');
    expect(marks.outlines?.[lead]).toBe('var(--voice-lead)');
  });
});

describe('the roll’s notes', () => {
  it('are the lead’s, in steps, of the lead’s group and outlined in its shade', () => {
    expect(rollEvents({ keys, playhead: 40, band: [note(44, 69, 4)], players: [] })).toEqual([
      { start: 44, end: 48, pitch: 69, group: lead, outline: lead },
    ]);
  });

  it('are left out where they are off the roll', () => {
    const notes = rollEvents({
      keys,
      playhead: 40,
      band: [note(40 + ROLL_AHEAD + 1, 69), note(40 - ROLL_BEHIND - 4, 69), note(62, 69, 8)],
      players: [],
    });
    expect(notes.map((n) => n.start)).toEqual([62]);
  });

  it('keep a note beyond the keys, for the roll to mark at its edge', () => {
    const notes = rollEvents({
      keys,
      playhead: 40,
      band: [note(44, 84), note(44, 48)],
      players: [],
    });
    expect(notes.map((n) => n.pitch)).toEqual([84, 48]);
  });

  it('leave out a note between the keys of a scale locked, which is neither above nor below them', () => {
    const locked = scaleLayout(60, 76, [9, 11, 0, 2, 4, 5, 7]);
    expect(rollEvents({ keys: locked, playhead: 40, band: [note(44, 70)], players: [] })).toEqual(
      [],
    );
  });

  it('are the players’ too, on the lead, outlined in their colour', () => {
    const notes = rollEvents({
      keys,
      playhead: 40,
      band: [],
      players: [
        { notes: [note(36, 72)], colour: 2 },
        { notes: [note(38, 74)], colour: 3 },
      ],
    });
    expect(notes.map((n) => [n.group, n.outline])).toEqual([
      [lead, playerOutline(2)],
      [lead, playerOutline(3)],
    ]);
  });

  it('lays the band’s other voices behind the lead, in the keys’ range only, each by its voice', () => {
    const notes = rollEvents({
      keys,
      playhead: 40,
      band: [note(36, 72)],
      players: [],
      backing: [
        { voice: 'comp', notes: [note(32, 64, 16), note(32, 48, 16)] },
        { voice: 'bass', notes: [note(32, 62, 4)] },
      ],
    });
    expect(notes.map((n) => [n.group, n.pitch])).toEqual([
      [PERFORMERS.indexOf('comp'), 64],
      [PERFORMERS.indexOf('bass'), 62],
      [lead, 72],
    ]);
  });
});

describe('the Melody view’s roll', () => {
  const performer = (performer: Performer, notes: LaneNote[], sounds = true): PerformerView => ({
    performer,
    label: performer,
    status: 'Playing.',
    sounding: [],
    notes,
    motifs: [],
    muted: false,
    soloed: false,
    sounds,
    level: 1,
  });
  const tracks = (over: Partial<TracksView> = {}): TracksView => ({
    first: 0,
    frame: [0, 16, 32, 48, 64].map((start) => ({ start, steps: 16, pulses: [start] })),
    span: 80,
    playhead: 36,
    performers: [performer('lead', [note(40, 69), note(30, 72)])],
    players: [],
    ...over,
  });

  it('is the lead and the voices behind it that sound here, nothing before a step is heard', () => {
    const behind = [
      performer('comp', [note(32, 64, 8)]),
      performer('bass', [note(32, 62, 8)], false),
    ];
    const notes = leadRoll(tracks({ performers: [...tracks().performers, ...behind] }), keys);
    expect(notes.map((n) => [n.group, n.pitch])).toEqual([
      [PERFORMERS.indexOf('comp'), 64],
      [lead, 69],
      [lead, 72],
    ]);
    expect(leadRoll(tracks({ playhead: null }), keys)).toEqual([]);
  });

  it('has the players on the lead, not one heard as another part', () => {
    const player = (colour: number, heardAs: boolean) => ({
      part: 'lead' as const,
      source: `k${colour}`,
      name: 'the keys',
      colour,
      heardAs,
      local: true,
      notes: [note(33, 64)],
      taken: null,
    });
    const notes = leadRoll(tracks({ players: [player(2, false), player(3, true)] }), keys);
    expect(notes.filter((n) => n.outline !== lead).map((n) => n.outline)).toEqual([
      playerOutline(2),
    ]);
  });
});
