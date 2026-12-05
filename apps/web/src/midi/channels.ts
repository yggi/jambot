/**
 * The band's channels and drum notes as Jambot keeps them: one channel per
 * part (L6), and the output note each drum sound goes out as. Plain data and
 * two helpers; where a note goes out is `audio/band-output.ts`'s, through
 * webmidi's `MidiOut`, and a device's map is webmidi's `DrumMap`
 * (`midi/drums.ts` turns one into the other).
 */

import type { DrumSound, Part } from '@jambot/engine';
import { DRUM_NOTES } from '@jambot/engine';

/** One channel per part (L6): the pad and the stab default to the same one. */
export type Channels = Readonly<Record<Part, number>>;

/**
 * The channels each part goes out on at one output: a channel, or several
 * (webmidi's `Crossing` spelling: a set of two or more, ascending; one is the
 * bare number, so a part on one channel reads as it always did). A part not
 * routed there is absent, and sends nothing.
 */
export type PartChannels = Readonly<Partial<Record<BandRow, number | readonly number[]>>>;

/**
 * The band's members outside the feel (#765, yggi/cells decision 110): the click. Each is a row of the patch as a
 * part is, routed to MIDI by its crossings, and on no output until a person crosses it.
 */
export const MEMBERS = ['click'] as const;
export type Member = (typeof MEMBERS)[number];

/**
 * A guide's row (#784, yggi/cells decision 112): one for each guide a setup has active, by the guide's id, routed to MIDI
 * by its crossings as the click is, on no output until crossed. A guide is the client's own, never the score's.
 */
export type GuideRow = `guide:${string}`;

/** A guide's row by its id. */
export const guideRow = (id: string): GuideRow => `guide:${id}`;

/** Whether a row of the band's routes is a guide's. */
export const isGuideRow = (row: string): row is GuideRow => row.startsWith('guide:');

/** A row of the band's patch that sends notes beside the parts, played as written: a member outside the feel, or a guide. */
export type MemberRow = Member | GuideRow;

/** A row of the band's patch that sends notes: a part, a member outside the feel, or a guide. */
export type BandRow = Part | MemberRow;

/** The channels a part or a member is on, ascending: none for one not routed. */
export const channelsOfPart = (channels: PartChannels, part: BandRow): readonly number[] => {
  const routed = channels[part];
  return routed === undefined ? [] : typeof routed === 'number' ? [routed] : routed;
};

export const DEFAULT_CHANNELS: Channels = { lead: 1, bass: 2, pad: 3, stab: 3, drums: 10 };

/** The output note each drum sound sends, keyed as `DRUM_NOTES` is: GM by default. */
export type DrumNotes = Readonly<Record<DrumSound, number>>;

export const DEFAULT_DRUM_NOTES: DrumNotes = DRUM_NOTES;

/** A 1–16 MIDI channel to its 0–15 status-byte nibble, wrapping rather than throwing. */
export const nibble = (channel: number) => (channel - 1) & 15;
