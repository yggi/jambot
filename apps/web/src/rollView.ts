/**
 * The Melody view's roll, as cell-ui's roll takes it: notes in steps, falling
 * onto the keys that play them (`Roll` with `direction: 'down'` over the keys'
 * own places), the steps ahead above the line of the step heard and those
 * played below it. Each note is of its voice's group, so its shape is its
 * voice's (`SHAPES`), and outlined by number: the band's voice's shade, or a
 * player's colour. The marks say the rest: the time heard, the bars' lines,
 * the scale's columns, the edges where a note beyond the keys lies.
 */

import type { NoteEvent, RollMarks } from '@yggi/cell-ui/dsp';
import type { KeyLayout } from '@yggi/webmidi/core';
import { SOURCE_COLOURS } from './attribution.ts';
import { SHAPES } from './bandRoll.ts';
import { type Performer, PERFORMERS } from './sounding.ts';
import type { LaneNote, TracksView } from './tracks.ts';

/** How many steps ahead of the one heard the roll shows: a bar and a half of 4/4. */
export const ROLL_AHEAD = 24;
/** How many steps behind it. */
export const ROLL_BEHIND = 12;

/** The steps the roll shows, around the step heard. */
export const rollView = (playhead: number): [number, number] => [
  playhead - ROLL_BEHIND,
  playhead + ROLL_AHEAD,
];

/** How wide a note beyond the keys is drawn at the roll's edge, of its width. */
export const EDGE = 0.025;

/** A note's group: its voice, by its place in `PERFORMERS`. */
const groupOf = (voice: Performer) => PERFORMERS.indexOf(voice);

/** The outlines by number: each voice's shade, by its group, then each player's colour, from `PERFORMERS.length`. */
const OUTLINES = [
  ...PERFORMERS.map((voice) => `var(--voice-${voice})`),
  ...Array.from({ length: SOURCE_COLOURS }, (_, i) => `var(--source-${i})`),
];
/** A player's colour as an outline's number. */
export const playerOutline = (colour: number) => PERFORMERS.length + colour;

export interface RollInput {
  readonly keys: readonly KeyLayout[];
  /** The step heard, from the first bar shown's start. */
  readonly playhead: number;
  /** The band's lead. */
  readonly band: readonly LaneNote[];
  /** Players' notes on the lead, with their colour. */
  readonly players: readonly { readonly notes: readonly LaneNote[]; readonly colour: number }[];
  /** The band's other voices with a pitch, drawn faint behind the lead where the keys reach them. */
  readonly backing?: readonly { readonly voice: Performer; readonly notes: readonly LaneNote[] }[];
}

/**
 * Every note on the roll: the band's other voices behind, in the keys' range
 * only, then the lead's, and the players' over them. A note off the roll is
 * left out, and so is one between the keys of a scale locked, which no key
 * plays and is neither above nor below them; one beyond the keys stays, for
 * the roll to mark at the edge it is beyond.
 */
export function rollEvents({
  keys,
  playhead,
  band,
  players,
  backing = [],
}: RollInput): NoteEvent[] {
  const on = new Set(keys.map((key) => key.note));
  const low = Math.min(...on);
  const high = Math.max(...on);
  const [from, to] = rollView(playhead);
  const shown = (n: LaneNote) =>
    n.step < to && n.step + n.length > from && (on.has(n.note) || n.note < low || n.note > high);
  const event = (n: LaneNote, voice: Performer, outline: number): NoteEvent => ({
    start: n.step,
    end: n.step + n.length,
    pitch: n.note,
    group: groupOf(voice),
    outline,
  });
  const out: NoteEvent[] = [];
  for (const { voice, notes } of backing)
    for (const n of notes)
      if (n.note >= low && n.note <= high && shown(n)) out.push(event(n, voice, groupOf(voice)));
  for (const n of band) if (shown(n)) out.push(event(n, 'lead', groupOf('lead')));
  for (const player of players)
    for (const n of player.notes)
      if (shown(n)) out.push(event(n, 'lead', playerOutline(player.colour)));
  return out;
}

/**
 * How the roll draws them: each voice's shape, the lead full and the others
 * faint behind it, the notes played faded and those ahead hollow, a dashed
 * line at each bar's start, a faint column on each key of the scale.
 */
export function rollMarks(
  playhead: number,
  barStarts: readonly number[],
  keys: readonly KeyLayout[],
  scale: readonly number[],
): RollMarks {
  const [from, to] = rollView(playhead);
  return {
    shapes: PERFORMERS.map((voice) => SHAPES[voice]),
    alphas: PERFORMERS.map((voice) => (voice === 'lead' ? 1 : 0.3)),
    outlines: OUTLINES,
    now: playhead,
    past: 0.6,
    ahead: 0.4,
    lines: barStarts.filter((start) => start > from && start < to),
    marked: keys.filter((key) => scale.includes(key.note % 12)).map((key) => key.note),
    edges: EDGE,
  };
}

/**
 * The Melody view's roll of what it is given: the band's lead, the players
 * on the lead (as heard, not as another part heard them), and the chords
 * and the bass behind, those that sound here; nothing before a step is heard.
 */
export function leadRoll(tracks: TracksView, keys: readonly KeyLayout[]): NoteEvent[] {
  if (tracks.playhead === null) return [];
  return rollEvents({
    keys,
    playhead: tracks.playhead,
    band: tracks.performers.find((p) => p.performer === 'lead')?.notes ?? [],
    players: tracks.players
      .filter((p) => p.part === 'lead' && !p.heardAs)
      .map((p) => ({ notes: p.notes, colour: p.colour })),
    backing: tracks.performers
      .filter((p) => (p.performer === 'comp' || p.performer === 'bass') && p.sounds)
      .map((p) => ({ voice: p.performer, notes: p.notes })),
  });
}
