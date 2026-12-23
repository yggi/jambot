/**
 * This device: what belongs to the person at it, whether or not a band is
 * playing. Its MIDI settings and connection, and its audio: one clock and
 * the offset that maps it to MIDI's, made only once something needs them,
 * since a browser starts audio only after a gesture and a test that never
 * presses play should never need one.
 *
 * The player's output is built from it (`surroundings`), and a session
 * reads the device's clocks (`clocks`), so the band's output and the
 * session's clock pairing are one pair.
 *
 * MIDI follows the setup in use (`MidiSettings.book`, `midi/patch.ts`): the
 * band goes to each of its outputs, a note from an input is passed on where
 * its row crosses an output whether or not it is heard, and only a heard
 * input's notes reach the Muse and the instruments (`connect`'s `onNote`).
 * An input's messages also reach the control panels its row crosses, and a
 * panel's touches go out where its row does (`panels`).
 *
 * Nothing MIDI does may stop the page: a port that throws, a permission the
 * browser never answers, a note that a part can't take. Each is caught where
 * it happens and said in `problems`, which the Sound panel shows, so a
 * setup that doesn't work says why instead of failing silently.
 */

import { bandOutput } from './audio/band-output.ts';
import { type Output, SILENCE_FADE, webAudioOutput } from './audio/output.ts';
import {
  KEYS,
  type ClockOffset,
  type EstimatedClockOffset,
  type Forward,
  type LinkLength,
  type LinkReport,
  type MidiPort,
  type ParsedNote,
  type SetupBook,
  MidiOut,
  type PortOption,
  clockOffset,
  bridgeOf,
  bridgePort,
  forwardsOf,
  forwardsOfInput,
  isBridgeOutKey,
  hardwareOutputs,
  listenOf,
  outputNow,
  panelKey,
  parseMidiMessage,
  probeMarker,
  portsMessage,
} from '@yggi/webmidi/core';
import { MidiAccess, runLinkProbe } from '@yggi/webmidi/web';
import {
  BAND,
  bandRoutes,
  panelPartPlayed,
  partPlayed,
  synthPlays,
  wantsInputs,
} from './midi/patch.ts';
import { PanelDeck } from './midi/panels.svelte.ts';
import { GuideDeck } from './midi/guides.svelte.ts';
import { MidiSettings } from './midi/settings.svelte.ts';
import { type Surroundings, browserSurroundings } from './player.svelte.ts';
import type { BridgeDeck, BridgeOutputs } from './session/bridges.svelte.ts';
import type { DeviceClocks } from './session/clocks.ts';
import type { Part } from '@jambot/engine';

/** How long, in seconds, the band takes to come in when a session is joined, and to go when it is left. */
export const FADE_IN = 1.5;
export const FADE_OUT = 0.5;
/** How long, in seconds, a silence takes to fade what rang on (`SILENCE_FADE`): ten time constants, e⁻¹⁰ of it left. */
export const QUIET = 10 * SILENCE_FADE;
/** A volume moved glides, so its step is no click. */
const GLIDE = 0.1;

export const VOLUME_KEY = 'jambot:volume';

/** A fader position's gain: the ear takes a level by its square, so a quiet setting has room. */
export const taper = (position: number) => position * position;

const storedVolume = (): number => {
  try {
    const kept = localStorage.getItem(VOLUME_KEY);
    const volume = kept === null || kept.trim() === '' ? NaN : Number(kept);
    return volume >= 0 && volume <= 1 ? volume : 1;
  } catch {
    return 1;
  }
};

/** A test note's length, in ms. */
const TEST_NOTE = 300;

/** How long, in ms, the browser may take to answer a request for MIDI before the panel says it is still waiting. */
export const CONNECT_WAIT = 8000;
/** How many problems the panel keeps: the latest, each once. */
const PROBLEMS = 4;

/** An error, in words a person can pass on: its name and message. */
export const described = (error: unknown): string =>
  error instanceof Error
    ? `${error.name}: ${error.message}`
    : typeof error === 'string'
      ? error
      : 'unknown error';

export class Device {
  readonly settings: MidiSettings = new MidiSettings({
    onchange: () => {
      this.#listen();
      this.panels.adopt();
      this.bridges?.sync();
    },
  });
  /** The control panels the setup has active, and the library (`midi/panels.svelte.ts`): their touches go out through the setup's outputs. */
  readonly panels: PanelDeck = new PanelDeck({
    settings: this.settings,
    send: (forwards) => this.#send(forwards),
    sendAt: (forwards, seconds) => this.#sendAt(forwards, seconds),
    plays: (panel, data, book) => this.#panelPlays(panel, data, book),
  });
  /** This device's MIDI bridges in a session (`session/bridges.svelte.ts`, #785), once the app rides them on its sessions. */
  bridges: BridgeDeck | null = null;
  /** Where the bridges' bytes go: the setup's outputs, stamped on the page's clock. */
  readonly bridgeOutputs: BridgeOutputs = {
    book: () => this.settings.book,
    now: () => performance.now() / 1000,
    sendAt: (forwards, page) => this.#sendOnPage(forwards, page),
  };
  /** The guides of this device and the ones each setup has active (`midi/guides.svelte.ts`, #784). */
  readonly guides: GuideDeck = new GuideDeck({ settings: this.settings });
  /**
   * A link measurement is out (`measureLink`): the probes heard back on its
   * loop's input are the measurement's, and go nowhere else.
   */
  #probing = false;
  /** The latest link report of each output, by its key in the setup (yggi/webmidi#75): what the timing export carries. */
  linkReports: Readonly<Record<string, LinkReport>> = $state.raw({});
  /** Where a note that is heard goes (`hear`, or `connect`): the one way in, for an input's notes and a panel's. */
  #onNote: ((note: ParsedNote, source: string, part: Part) => void) | null = null;
  /** The Web MIDI connection, once made. */
  access: MidiAccess | null = $state(null);
  /** Asking for Web MIDI: Connect waits. */
  connecting = $state(false);
  /** The ports plugged in, as of the last look: at connecting, when one came or went, and when a person asked. */
  ports: { inputs: PortOption[]; outputs: PortOption[] } = $state.raw({ inputs: [], outputs: [] });
  message = $state('Without MIDI, the built-in synth and the keys still run the whole loop.');
  /** What went wrong with MIDI lately, in words, the latest last: shown until dismissed. */
  problems: readonly string[] = $state.raw([]);

  /** Say a problem: kept once, the latest few. */
  report(what: string, error?: unknown) {
    const line = error === undefined ? what : `${what} (${described(error)})`;
    this.problems = [...this.problems.filter((p) => p !== line), line].slice(-PROBLEMS);
  }

  /** Clear the problems said, once a person has read them. */
  dismissProblems() {
    this.problems = [];
  }

  /** Each output of the setup in use, by key, as the port it resolves to now (by id, else by name). */
  #outPorts: readonly { readonly key: string; readonly port: MidiPort | null }[] = $derived.by(
    () => {
      void this.ports; // looked at again: a port plugged in again is a new object
      const access = this.access;
      return this.settings.setup.outputs.map((o) => {
        try {
          return { key: o.key, port: access ? outputNow(access, o) : null };
        } catch {
          return { key: o.key, port: null };
        }
      });
    },
  );
  /** What the band sends to each output. */
  #routes = $derived(bandRoutes(this.settings.book, (o) => this.#portOf(o.key)));

  /**
   * An output's port now, by its key: null for none. A bridge offered is a
   * port whose bytes go to the session's bridges (webmidi's `bridgePort`).
   */
  #portOf(key: string): MidiPort | null {
    const bridge = isBridgeOutKey(key) ? bridgeOf(key) : null;
    if (bridge !== null)
      return bridgePort((data, timestamp) => this.bridges?.played(bridge, data, timestamp));
    return this.#outPorts.find((o) => o.key === key)?.port ?? null;
  }

  #base: Output | null = null;
  #offset: EstimatedClockOffset | null = null;
  #volume = $state(storedVolume());

  /** The audio clock and the offset it maps to MIDI's, made on first use. */
  clockOf(): { base: Output; offset: ClockOffset } {
    const base = (this.#base ??= this.#opened());
    const offset = (this.#offset ??= clockOffset(base));
    return { base, offset };
  }

  #opened(): Output {
    const base = webAudioOutput();
    base.level?.(taper(this.#volume), 0);
    return base;
  }

  /**
   * The master volume, a fader position from 0 to 1, for what this device's
   * synth plays: local, kept for next time. MIDI out is not scaled by it;
   * a hardware synth has its own.
   */
  get volume(): number {
    return this.#volume;
  }

  set volume(position: number) {
    this.#volume = position;
    try {
      localStorage.setItem(VOLUME_KEY, String(position));
    } catch {
      // Nothing is lost but a volume to set again.
    }
    this.#base?.level?.(taper(position), GLIDE);
  }

  /** Silence what plays, at once: a session being joined comes in with `fadeIn`. */
  mute() {
    this.clockOf().base.level?.(0, 0);
  }

  /** Rise to the volume over `seconds`, from where `mute` left it. */
  fadeIn(seconds = FADE_IN) {
    this.clockOf().base.level?.(taper(this.#volume), seconds);
  }

  /** Fall to silence over `seconds`, the band playing on until it is done. */
  async fadeOut(seconds = FADE_OUT) {
    if (seconds <= 0) return;
    this.clockOf().base.level?.(0, seconds);
    await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
  }

  /**
   * Wait until the silence that ended what played has faded it (`QUIET`): what a fade out turned down still rings
   * under it, and the volume back before that would bring it back up (#842).
   */
  async quiet() {
    await new Promise((resolve) => setTimeout(resolve, QUIET * 1000));
  }

  /** The volume back at once, once nothing sounds (`quiet`): what plays next opens at it. */
  restore() {
    this.#base?.level?.(taper(this.#volume), 0);
  }

  /** The output pair's estimate, or null before anything needed the clocks. */
  get offsetEstimate() {
    return this.#offset?.estimate ?? null;
  }

  /** The clocks, as a session reads them. */
  readonly clocks: DeviceClocks = {
    page: () => performance.now() / 1000,
    heardOffset: () => {
      const { offset } = this.clockOf();
      offset.update();
      return offset.heardOffset();
    },
  };

  /** What the player plays through: the band's output on this device's synth and MIDI. */
  readonly surroundings: Surroundings = browserSurroundings(() => {
    const { base, offset } = this.clockOf();
    return bandOutput(
      { internal: (part) => synthPlays(this.settings.book, part), outputs: () => this.#routes },
      base,
      offset,
    );
  });

  /**
   * Connect to Web MIDI. A note in is passed on where the patch sends its
   * input's row (webmidi's `forwardsOfInput`), and, from an input the setup
   * hears, goes to `onNote` with the name of the port it came from and the
   * part it plays (`partPlayed`, yggi/webmidi#43). A browser that hasn't
   * answered after `CONNECT_WAIT` is said to be waiting (a permission prompt
   * hidden, or one a tablet never shows), and Connect can be pressed again.
   */
  async connect(onNote: (note: ParsedNote, source: string, part: Part) => void) {
    this.hear(onNote);
    if (this.access) return;
    this.connecting = true;
    const waiting = setTimeout(() => {
      if (this.access) return;
      this.connecting = false;
      this.message =
        'Still waiting for the browser to allow MIDI. Look for its permission prompt, or allow MIDI in the site’s settings and press Connect again.';
    }, CONNECT_WAIT);
    try {
      const result = await MidiAccess.connect({
        onNote: (note, source) => this.#heard(note, source),
        onMessage: (data, source, timeStamp) => {
          if (this.#probing && probeMarker(data) !== null) return;
          this.panels.heard(source, data);
          this.#bridgeOut(data, source, timeStamp);
        },
        onChange: () => this.#changed(),
      });
      if (typeof result === 'string') {
        this.message = result;
        return;
      }
      if (this.access) return; // a second request answered first
      this.access = result;
      this.#changed();
    } catch (error) {
      this.message = `MIDI couldn’t connect (${described(error)}).`;
    } finally {
      clearTimeout(waiting);
      this.connecting = false;
    }
  }

  /**
   * Where the notes that are heard go (`connect` says it too): a panel's
   * notes play with no MIDI connected, so the page says it before.
   */
  hear(onNote: (note: ParsedNote, source: string, part: Part) => void) {
    this.#onNote = onNote;
  }

  /**
   * A message a panel made that its Plays choice hears (`panelPartPlayed`):
   * the note it is goes where an input's does, by the same handler, with the
   * panel's row as its source. Nothing for what is no note, or not heard.
   */
  #panelPlays(panel: string, data: ArrayLike<number>, book: SetupBook) {
    const onNote = this.#onNote;
    if (!onNote) return;
    try {
      const part = panelPartPlayed(book, panel, data);
      const note = part && parseMidiMessage(data, performance.now());
      if (part && note) onNote(note, panelKey(panel), part);
    } catch (error) {
      this.report('A note from a panel couldn’t be played', error);
    }
  }

  /** A note from an input: passed on where its row is patched, then to `onNote` if the setup hears it. */
  #heard(note: ParsedNote, source: string) {
    try {
      const book = this.settings.book;
      // A bridge offered takes the input's every message, stamped as it came (`#bridgeOut`).
      this.#send(
        forwardsOfInput(
          book,
          BAND,
          { id: '', name: source },
          noteBytes(note.note, note.velocity, note.on, note.channel),
        ).filter((f) => !isBridgeOutKey(f.output)),
      );
      const part = partPlayed(book, source, note.channel);
      if (part) this.#onNote?.(note, source, part);
    } catch (error) {
      this.report(`A note from ${source} couldn’t be played`, error);
    }
  }

  /**
   * An input's message, whatever it is, to each bridge offered that its row
   * crosses, stamped with the time it came on the page's clock: a
   * controller's bends and controls travel as its notes do.
   */
  #bridgeOut(data: ArrayLike<number>, source: string, timeStamp: number) {
    if (!this.bridges) return;
    try {
      for (const { output, data: bytes } of forwardsOfInput(
        this.settings.book,
        BAND,
        { id: '', name: source },
        data,
      ))
        if (isBridgeOutKey(output)) this.#portOf(output)?.send(bytes, timeStamp);
    } catch (error) {
      this.report(`A message from ${source} couldn’t be offered`, error);
    }
  }

  /** Look at the ports again, on a person's asking: the list, the outputs and the inputs as they are now. */
  refresh() {
    this.access?.refresh();
  }

  /** The ports may have changed: list them, name what the book kept by id alone, and listen again. */
  #changed() {
    const access = this.access;
    try {
      this.ports = { inputs: access?.inputs ?? [], outputs: access?.outputs ?? [] };
      if (!access) return;
      this.message = portsMessage(this.ports);
      this.settings.name(this.ports);
    } catch (error) {
      this.report('The ports couldn’t be read', error);
    }
    this.#listen();
  }

  /** Listen to the inputs the setup in use hears or routes, and to no other. */
  #listen() {
    try {
      this.access?.listen(listenOf(this.settings.setup));
    } catch (error) {
      this.report('The inputs couldn’t be listened to', error);
    }
  }

  /** Send each message passed on to its output, at once and unstamped: an output's latency (`MidiOut.setLatency`) shifts the band's notes, not these, which can't go before they are played (#565). */
  #send(forwards: readonly Forward[]) {
    for (const { output, data } of forwards) {
      try {
        this.#portOf(output)?.send(data);
      } catch (error) {
        // A port can vanish mid-send (unplugged, revoked): said, and the rest still sent.
        this.report('A note couldn’t be passed on', error);
      }
    }
  }

  /**
   * Send each message to its output stamped at a time on the band's clock, less the output's latency, as the band's
   * notes are (`bandOutput`): what a guide panel's driven control sends, scheduled ahead with the steps (#784).
   */
  #sendAt(forwards: readonly Forward[], seconds: number) {
    if (forwards.length === 0) return;
    const { offset } = this.clockOf();
    for (const { output, data } of forwards) {
      const latency = this.#routes.find((route) => route.key === output)?.latency ?? 0;
      try {
        this.#portOf(output)?.send(data, Math.max(0, offset.toDeviceMs(seconds) - latency));
      } catch (error) {
        this.report('A guide’s message couldn’t be sent', error);
      }
    }
  }

  /** Send each message at a time on the page's clock, in seconds, less its output's latency, or at once (null): a bridge's. */
  #sendOnPage(forwards: readonly Forward[], page: number | null) {
    for (const { output, data } of forwards) {
      const latency = this.#routes.find((route) => route.key === output)?.latency ?? 0;
      try {
        const port = this.#portOf(output);
        if (page === null) port?.send(data);
        else port?.send(data, Math.max(0, page * 1000 - latency));
      } catch (error) {
        this.report('A bridge’s message couldn’t be sent', error);
      }
    }
  }

  /** A note played on this device's own keys (the keys' row of the patch), passed on where that row is sent. */
  forwardKeys(note: number, velocity: number, on: boolean, played: number) {
    this.#send(forwardsOf(this.settings.book, BAND, KEYS, noteBytes(note, velocity, on, played)));
  }

  /** A short middle C on an output, on the first channel routed to it (else 1), to find a device by. */
  testNote(key: string, channel: number) {
    const port = this.#portOf(key);
    const status = (channel - 1) & 15;
    if (!port) {
      this.report('The test note has no port to go to: choose a device that is plugged in');
      return;
    }
    try {
      port.send([0x90 | status, 60, 100]);
      port.send([0x80 | status, 60, 0], performance.now() + TEST_NOTE);
    } catch (error) {
      this.report('The test note couldn’t be sent', error);
    }
  }

  /** All notes off, All sound off and sustain off on every channel of one output, by its key (webmidi's `sweep`): the matrix's device dialog. */
  panicOutput(key: string) {
    const port = this.#portOf(key);
    if (!port) return;
    try {
      new MidiOut(port).sweep(0, () => 0);
    } catch (error) {
      this.report('All notes off couldn’t be sent', error);
    }
  }

  /**
   * The link to an output measured (yggi/webmidi#75, decision 009), by its
   * key, over the input of its loop: probes go out only as this is called,
   * which the page does when the person presses the button. While it runs the
   * probes heard back on an input (CC 119 on channel 16) are dropped here:
   * not forwarded, not played, not given to the panels or the Muse. The
   * latest report of each output is kept (`linkReports`).
   */
  async measureLink(
    key: string,
    run: {
      readonly input: PortOption;
      readonly length: LinkLength;
      readonly signal: AbortSignal;
      readonly onprogress: (progress: { sent: number; of: number }) => void;
    },
  ): Promise<LinkReport> {
    const output = this.#portOf(key);
    const input = this.access?.access.inputs.get(run.input.id);
    if (!output || !input) throw new Error('That port is not plugged in.');
    const name = this.settings.setup.outputs.find((o) => o.key === key)?.name || key;
    this.#probing = true;
    try {
      const report = await runLinkProbe({
        output,
        input,
        outputName: name,
        inputName: run.input.name,
        length: run.length,
        signal: run.signal,
        onprogress: run.onprogress,
      });
      this.linkReports = { ...this.linkReports, [key]: report };
      return report;
    } finally {
      this.#probing = false;
    }
  }

  /** Whether a port was chosen before: a granted permission needs no gesture to connect again. */
  get remembersPorts(): boolean {
    const setup = this.settings.setup;
    return hardwareOutputs(setup).some((o) => o.id !== 'none') || wantsInputs(setup);
  }
}

/** A note as the message passed on: a note-on at its velocity, or a note-off at 0, on `channel` (a status byte's nibble). */
const noteBytes = (note: number, velocity: number, on: boolean, channel: number): number[] =>
  on ? [0x90 | (channel & 15), note, velocity] : [0x80 | (channel & 15), note, 0];
