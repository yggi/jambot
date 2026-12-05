/**
 * The band's patch, read off webmidi's book of setups (yggi/webmidi decisions
 * 002 and 003): the rows Jambot hands the patch matrix, what the band sends to
 * each output of the setup in use, and the part an input plays. Where a note
 * is passed on and which inputs are listened to are webmidi's
 * (`forwardsOfInput`, `listenOf`). Pure: the book is plain data, and the
 * ports come in.
 *
 * Jambot's routes are the context `band`. Its rows are the five parts, then
 * the keys' row (`KEYS`: the on-screen and computer keys), and webmidi's
 * matrix adds the inputs (`in:<port name>`) and the clock after them. A
 * crossing is a channel 1–16, or for an input `AS_PLAYED` (0): the channel
 * the note came in on.
 */

import { DRUM_NOTES, type DrumSound, type Part } from '@jambot/engine';
import {
  DEFAULT_PROFILE,
  KEYS,
  type DeviceProfile,
  type MidiPort,
  type PortOption,
  type Routes,
  type Setup,
  type SetupBook,
  type SetupOutput,
  BUILT_IN,
  HEARD,
  activeSetup,
  builtInHears,
  channelsOf,
  hardwareOutputs,
  isBuiltIn,
  listenOf,
  namePorts,
  panelPlays,
  playsOf,
  profileOf,
  withProfile,
} from '@yggi/webmidi/core';
import type { MatrixRow } from '@yggi/webmidi/ui';
import {
  type BandRow,
  type DrumNotes,
  MEMBERS,
  type PartChannels,
  guideRow,
  isGuideRow,
} from './channels.ts';
import { partOf } from './routing.ts';

/** A part a person plays along on: any of the band's, as the player takes them (#564). */
type AlongPart = Part;
import { DRUM_SOUNDS, drumNotesOf } from './drums.ts';

/** Jambot's context in a setup's routes. */
export const BAND = 'band';

/**
 * The parts, in the order the store before the book kept their channels.
 */
export const BAND_PARTS = [
  'lead',
  'bass',
  'pad',
  'stab',
  'drums',
] as const satisfies readonly Part[];

/** How each drum sound is named in the matrix. */
export const DRUM_LABELS: Record<DrumSound, string> = {
  kick: 'Kick',
  rim: 'Rim',
  snare: 'Snare',
  clap: 'Clap',
  closedHat: 'Closed hat',
  pedalHat: 'Pedal hat',
  openHat: 'Open hat',
  ride: 'Ride',
};

/**
 * The rows Jambot hands the matrix: the parts with their roles (what an input
 * that plays one finds it by, and what a preset assigns: yggi/webmidi decision
 * 003), the drum sounds as the kit's members (each output's drum map edited
 * there, note by note), then the keys. An input can play any part (`ALONG`,
 * #564); the keys' row is not one to play (`playable: false`).
 * Seats (#108) would be more rows of the same kind.
 */
export const BAND_ROWS: readonly MatrixRow[] = [
  { id: 'lead', label: 'Lead', kind: 'voice', role: 'lead' },
  { id: 'bass', label: 'Bass', kind: 'voice', role: 'bass' },
  { id: 'pad', label: 'Pad', kind: 'voice', role: 'pad' },
  { id: 'stab', label: 'Stab', kind: 'voice', role: 'stab' },
  { id: 'drums', label: 'Drums', kind: 'kit', role: 'drums' },
  ...DRUM_SOUNDS.map((sound): MatrixRow => ({
    id: `drum:${sound}`,
    label: DRUM_LABELS[sound],
    kind: 'member',
    note: DRUM_NOTES[sound],
  })),
  // (the click, a member outside the feel (#765): to MIDI by its crossings, on no output until crossed; the synth
  // sounds it through the metronome, so no crossing of the built-in of its own, and nothing plays along on it)
  {
    id: 'click',
    label: 'Click',
    sub: 'off unless on',
    kind: 'voice',
    playable: false,
    builtIn: false,
  },
  // (the keys sound on the synth through the part they play: no crossing of the built-in of their own)
  {
    id: KEYS,
    label: 'Keys',
    sub: 'you play',
    kind: 'voice',
    group: true,
    playable: false,
    builtIn: false,
  },
];

/** A guide as its row shows it: its id and name. */
export interface GuideRowOf {
  readonly id: string;
  readonly name: string;
}

/**
 * The band's rows and, after the keys', a row for each guide the setup has active (#784): to MIDI by its crossings,
 * as the click is; no input plays it, and the built-in synth never sounds it (a guide is for hardware).
 */
export const bandRows = (guides: readonly GuideRowOf[]): MatrixRow[] => [
  ...BAND_ROWS,
  ...guides.map((g): MatrixRow => ({
    id: guideRow(g.id),
    label: g.name,
    sub: 'guide',
    kind: 'voice',
    playable: false,
    builtIn: false,
  })),
];

/** The book with a guide's row crossed nowhere, in every setup: a guide removed leaves no crossing for a new one of its id. */
export function withoutGuide(book: SetupBook, id: string): SetupBook {
  const row = guideRow(id);
  return {
    ...book,
    setups: book.setups.map((setup) => {
      const band = own(setup.routes, BAND);
      if (!band || !Object.hasOwn(band, row)) return setup;
      const rest = Object.fromEntries(Object.entries(band).filter(([key]) => key !== row));
      return { ...setup, routes: { ...setup.routes, [BAND]: rest } };
    }),
  };
}

/** The parts an input can play along on: each of the band's, as the player takes them (`AlongPart`, #564). */
const ALONG: readonly { id: AlongPart; role: AlongPart }[] = BAND_PARTS.map((part) => ({
  id: part,
  role: part,
}));

/**
 * The part a note from an input plays (yggi/webmidi#43): the part the setup
 * in use says it plays, by its port's name; playing the default, by its
 * channel, as before (`partOf`: channel 10 the drums, any other the lead);
 * not heard, null, so neither the Muse nor the instruments take it.
 */
export function partPlayed(book: SetupBook, source: string, channel: number): AlongPart | null {
  return partFor(playsOf(book, `in:${source}`, ALONG), channel);
}

/** The part a play lands on: the part chosen, the default's by its channel, or null for not heard. */
const partFor = (plays: string | null, channel: number): AlongPart | null =>
  plays === null ? null : plays === 'default' ? partOf(channel) : (plays as AlongPart);

/**
 * The part a message a panel sent plays (yggi/webmidi decision 007's
 * amendment): what the same bytes from an input with the panel's choice would
 * (`panelPlays`, webmidi's one rule for both), so none by default; null too
 * for what is no channel voice message.
 */
export function panelPartPlayed(
  book: SetupBook,
  panel: string,
  data: ArrayLike<number>,
): AlongPart | null {
  const played = panelPlays(book, panel, ALONG, data);
  return played && partFor(played.plays, (data[0] ?? 0) & 15);
}

/** A value kept under a key of its own (a row named `__proto__` is none). */
const own = <T>(o: Readonly<Record<string, T>>, key: string): T | undefined =>
  Object.hasOwn(o, key) ? o[key] : undefined;

const bandRoutesOf = (setup: Setup): Routes => own(setup.routes, BAND) ?? {};

/** What the band sends to one output of the setup in use. */
export interface BandRoute {
  /** The output's key in the setup. */
  readonly key: string;
  /** Its port now, or null: no device, not plugged in, or not connected. */
  readonly port: MidiPort | null;
  /** The channel each part goes out on here; a part not routed here is absent. */
  readonly channels: PartChannels;
  /** The note each drum sound goes out as, by the device's map. */
  readonly drumNotes: DrumNotes;
  /** Whether it is sent MIDI clock, Start and Stop: the clock row's crossing. */
  readonly clock: boolean;
  /** How much earlier it is sent, in ms: its device's latency. */
  readonly latency: number;
}

/** Each output of the setup in use, as the band sends to it: `portOf` gives the port an output resolves to now. */
export function bandRoutes(
  book: SetupBook,
  portOf: (output: SetupOutput) => MidiPort | null,
): BandRoute[] {
  const setup = activeSetup(book);
  const routes = bandRoutesOf(setup);
  // (the built-in synth is no output the band sends MIDI to: `synthPlays` is its)
  return hardwareOutputs(setup).map((output) => {
    const channels: Partial<Record<BandRow, number | readonly number[]>> = {};
    // (the parts, the members, and every guide the routes cross: a guide not active plays no note to send)
    for (const part of [...BAND_PARTS, ...MEMBERS, ...Object.keys(routes).filter(isGuideRow)]) {
      const crossing = own(routes, part);
      const crossed = crossing && own(crossing, output.key);
      if (crossed === undefined) continue;
      // (webmidi's spelling: one channel is the bare number, several the ascending set; as played is no channel here)
      const on = channelsOf(crossed).filter((c) => c >= 1 && c <= 16);
      if (on.length) channels[part] = on.length === 1 ? on[0]! : on;
    }
    const profile = profileOf(book, output.name);
    return {
      key: output.key,
      port: output.id === 'none' ? null : portOf(output),
      channels,
      drumNotes: drumNotesOf(profile.drums),
      clock: setup.clock.includes(output.key),
      latency: profile.latency,
    };
  });
}

/** Whether the setup in use wants an input at all, heard or routed, plugged in or not: so a load connects again. */
export const wantsInputs = (setup: Setup): boolean => {
  const listen = listenOf(setup);
  return listen === 'all' || listen.length > 0;
};

/** How many of the setup's devices aren't plugged in, by id or by name as webmidi finds them. */
export const missingOutputs = (setup: Setup, plugged: readonly PortOption[]): number =>
  hardwareOutputs(setup).filter(
    (o) =>
      o.id !== 'none' && !plugged.some((p) => p.id === o.id || (!!o.name && p.name === o.name)),
  ).length;

/**
 * Whether the built-in synth plays a part in the setup in use: its column
 * (webmidi's `BUILT_IN`, decision 004) crosses the part's row.
 */
export const synthPlays = (book: SetupBook, part: Part): boolean => builtInHears(book, BAND, part);

/** The parts the built-in synth plays in the setup in use, in the band's order. */
export const synthParts = (book: SetupBook): Part[] =>
  BAND_PARTS.filter((part) => synthPlays(book, part));

/**
 * A setup with the built-in synth in it, playing every part, or without it:
 * what the switch it replaces said (on or off), moved into each setup once.
 * The setup is changed as it is, a named one too: this is no person's change.
 */
export function withSynth(setup: Setup, on: boolean): Setup {
  // (off: a setup kept before the synth was a column never has it)
  if (!on || setup.outputs.some(isBuiltIn)) return setup;
  const band = bandRoutesOf(setup);
  const routes = Object.fromEntries(
    BAND_PARTS.map((part) => [part, { ...(own(band, part) ?? {}), [BUILT_IN.key]: HEARD }]),
  );
  return {
    ...setup,
    outputs: [BUILT_IN, ...setup.outputs],
    routes: { ...setup.routes, [BAND]: { ...band, ...routes } },
  };
}

/** The channels the band and the keys send on to an output, for the inspector's meter. */
export const channelsTo = (setup: Setup, key: string): number[] => [
  ...new Set(
    Object.values(bandRoutesOf(setup)).flatMap((crossings) => {
      const crossing = own(crossings, key);
      return crossing === undefined ? [] : channelsOf(crossing);
    }),
  ),
];

/** Whether the drums are routed to an output, so its drum map matters. */
export const drumsTo = (setup: Setup, key: string): boolean => {
  const drums = own(bandRoutesOf(setup), 'drums');
  return !!drums && own(drums, key) !== undefined;
};

/**
 * A device's profile changed: by its port's name, or, for an output kept by
 * id alone (a store migrated before its ports were seen), the book's
 * defaults, which a device with none of its own takes.
 */
export function withOutputProfile(
  book: SetupBook,
  output: SetupOutput,
  change: Partial<DeviceProfile>,
): SetupBook {
  if (output.name) return withProfile(book, output.name, change);
  const defaults = profileOf(withProfile(book, '', change), '');
  return { ...book, defaults };
}

/**
 * The ports a book keeps by id alone given their names, now that the ports
 * plugged in say them: Jambot's store before the book kept no names, so its
 * migration (webmidi's `fromJambot`) is made before any port is seen.
 * webmidi's `namePorts` names the outputs and the inputs' rows; an output
 * named here also takes the defaults as its device's profile where it has
 * none (they hold the drum map migrated), so the book is as `fromJambot`
 * would have made it with the ports known. Not a person's change, so no
 * custom variant: the same book when there is nothing to name.
 */
export function nameByPorts(
  book: SetupBook,
  ports: { readonly inputs: readonly PortOption[]; readonly outputs: readonly PortOption[] },
): SetupBook {
  const named = namePorts(book, ports);
  if (named === book) return book;
  const fresh = new Set<string>();
  named.setups.forEach((setup, i) =>
    setup.outputs.forEach((output, j) => {
      const before = book.setups[i]?.outputs[j];
      if (output.name && before && !before.name && !Object.hasOwn(book.devices, output.name))
        fresh.add(output.name);
    }),
  );
  if (!fresh.size) return named;
  const devices = {
    ...named.devices,
    ...Object.fromEntries([...fresh].map((name) => [name, book.defaults])),
  };
  return { ...named, devices, defaults: DEFAULT_PROFILE };
}
