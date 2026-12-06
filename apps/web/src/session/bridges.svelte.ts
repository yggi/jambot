/**
 * This device's MIDI bridges in a session (#785 step 4): what it offers,
 * what it takes, and the bytes between its patch and the session.
 *
 * A bridge is offered by the setup's bridge-out column and taken by its
 * bridge-in row (webmidi decision 013), each by its name: the setup keeps
 * them, so the next session offers and takes the same. A column's bytes
 * reach `played` (the device's `bridgePort`, on the page's clock), are
 * stamped on the host's clock and sent a window at a time (`batchesOf`).
 * A window that comes back from the host goes into the row's crossings, at
 * its time plus the buffer on this page's clock, or at once where the
 * bridge plays as heard; one whose moment has passed is played at once and
 * counted late, never dropped. What a taken bridge holds (`BridgeNotes`) is
 * released when it goes: withdrawn, untaken, the link dropped, the host
 * away, or panic.
 *
 * The session it rides on is a `BridgeWire`: the client's or the host's,
 * whichever is open. Nothing a bridge carries reaches a Muse.
 */

import {
  BRIDGE_BUFFER,
  type Bridge,
  type BridgeMidi,
  batchesOf,
  bridgeWindowMs,
  playedAt,
} from '@jambot/session';
import {
  BridgeNotes,
  type Forward,
  type SetupBook,
  activeSetup,
  bridgeInKey,
  bridgesOf,
  forwardsOf,
} from '@yggi/webmidi/core';
import { BAND } from '../midi/patch.ts';

/** What the deck hears from a session: its listing or link changed, or a window relayed to it. */
export interface BridgeListener {
  changed(): void;
  midi(id: string, messages: readonly BridgeMidi[]): void;
}

/** A session as the deck rides it: the client's or the host's. */
export interface BridgeWire {
  /** Whether bridges travel now: a session open with a host that carries them. */
  readonly carries: boolean;
  /** Whether this device may offer: a listener only takes. */
  readonly offers: boolean;
  /** Every bridge offered in the session, its own among them. */
  readonly bridges: readonly Bridge[];
  /** Counts the links made: on each, the deck offers and takes afresh. */
  readonly link: number;
  bridged: BridgeListener | null;
  mine(bridge: Bridge): boolean;
  offer(own: string, name: string | null): void;
  take(id: string): void;
  untake(id: string): void;
  send(own: string, messages: readonly BridgeMidi[]): void;
  /** The host's clock less this page's, in seconds, once known. */
  offset(): number | null;
}

/** Where the deck's bytes go: the device's outputs, by the book in use. */
export interface BridgeOutputs {
  /** The book in use. */
  book(): SetupBook;
  /** The page's clock, in seconds. */
  now(): number;
  /** Send each message at a time on the page's clock, less its output's latency; at once where none is given. */
  sendAt(forwards: readonly Forward[], page: number | null): void;
}

/** How a taken bridge is played: at its time plus the buffer (the default), or as heard, for a controller. */
export type BridgeTiming = 'stamped' | 'heard';

export class BridgeDeck {
  /** The messages each taken bridge played late, by its name. */
  late: Readonly<Record<string, number>> = $state.raw({});
  /** Each taken bridge's timing, by its name: stamped where none is set. */
  timing: Readonly<Record<string, BridgeTiming>> = $state.raw({});

  #wires: readonly BridgeWire[];
  #outputs: BridgeOutputs;
  #notes = new BridgeNotes();
  /** The wire and link the deck offered and took on, and what it told it. */
  #on: { wire: BridgeWire; link: number } | null = null;
  #offered: readonly string[] = [];
  #taken: readonly Bridge[] = [];
  /** Each taken bridge's latest moment sent, on the page's clock, so its release follows it. */
  #lastAt: Record<string, number> = {};
  /** Each offered bridge's window, waiting to be sent. */
  #pending: Record<string, BridgeMidi[]> = {};
  #window: ReturnType<typeof setTimeout> | null = null;

  constructor(wires: readonly BridgeWire[], outputs: BridgeOutputs) {
    this.#wires = wires;
    this.#outputs = outputs;
    const listener: BridgeListener = {
      changed: () => this.sync(),
      midi: (id, messages) => this.#received(id, messages),
    };
    for (const wire of wires) wire.bridged = listener;
  }

  /**
   * The names of the bridges other players offer in the session open, as
   * the patch draws them (webmidi's `PatchMatrix` `bridges.offered`), or
   * null where no session carries bridges: none drawn.
   */
  get offered(): readonly string[] | null {
    const wire = this.#wire();
    return wire && wire.bridges.filter((b) => !wire.mine(b)).map((b) => b.name);
  }

  /** The bridges taken now. */
  get taken(): readonly Bridge[] {
    return this.#taken;
  }

  /** The session the deck rides: the first that carries bridges. */
  #wire(): BridgeWire | null {
    return this.#wires.find((w) => w.carries) ?? null;
  }

  /**
   * Offer and take as the setup in use says, on the session open: a column
   * offered by its name, a listed bridge of another's taken where a row has
   * its name; withdrawn, untaken and released where no longer so.
   */
  sync() {
    const wire = this.#wire();
    if (this.#on && (this.#on.wire !== wire || this.#on.link !== wire?.link)) {
      // Another link, or none: what it was told is gone with it.
      this.#offered = [];
      this.#pending = {};
      for (const b of this.#taken) this.#release(b.name);
      this.#taken = [];
    }
    this.#on = wire && { wire, link: wire.link };
    if (!wire) return;
    const setup = activeSetup(this.#outputs.book());
    const offering = wire.offers ? bridgesOf(setup, 'out') : [];
    for (const own of this.#offered.filter((o) => !offering.includes(o))) wire.offer(own, null);
    for (const own of offering.filter((o) => !this.#offered.includes(o))) wire.offer(own, own);
    this.#offered = offering;
    const rows = bridgesOf(setup, 'in');
    const taking = wire.bridges.filter((b) => !wire.mine(b) && rows.includes(b.name));
    for (const b of this.#taken.filter((t) => !taking.some((n) => n.id === t.id))) {
      // A bridge still listed is left; one gone ended with its takes.
      if (wire.bridges.some((n) => n.id === b.id)) wire.untake(b.id);
      this.#release(b.name);
    }
    for (const b of taking.filter((n) => !this.#taken.some((t) => t.id === n.id))) wire.take(b.id);
    this.#taken = taking;
  }

  /** Release everything every taken bridge holds, now (a panic). */
  panic() {
    for (const b of this.#taken) this.#release(b.name);
  }

  /** Play a taken bridge stamped or as heard. */
  setTiming(name: string, timing: BridgeTiming) {
    this.timing = { ...this.timing, [name]: timing };
  }

  /**
   * A message sent to an offered bridge's column (`bridgePort`): stamped on
   * the host's clock from its time on the page's, in milliseconds, or now,
   * and sent with its window. Nothing until the clocks are known.
   */
  played(name: string, bytes: readonly number[], timestamp?: number) {
    const wire = this.#on?.wire;
    if (!wire?.offers || !this.#offered.includes(name)) return;
    const offset = wire.offset();
    if (offset === null) return;
    const page = timestamp === undefined ? this.#outputs.now() : timestamp / 1000;
    (this.#pending[name] ??= []).push({ time: page + offset, bytes: [...bytes] });
    if (this.#window === null)
      this.#window = setTimeout(() => this.#flush(), bridgeWindowMs(this.#offered.length));
  }

  /** Every window waiting, sent. */
  #flush() {
    this.#window = null;
    const pending = this.#pending;
    this.#pending = {};
    const wire = this.#on?.wire;
    if (!wire) return;
    for (const [name, window] of Object.entries(pending))
      for (const messages of batchesOf(window)) wire.send(name, messages);
  }

  /** A window relayed: into the row of the bridge taken, at its moment, each held message noted. */
  #received(id: string, messages: readonly BridgeMidi[]) {
    const bridge = this.#taken.find((b) => b.id === id);
    const wire = this.#on?.wire;
    if (!bridge || !wire) return;
    const offset = wire.offset();
    const buffer = this.timing[bridge.name] === 'heard' || offset === null ? null : BRIDGE_BUFFER;
    const row = bridgeInKey(bridge.name);
    let late = 0;
    for (const { time, bytes } of messages) {
      const now = this.#outputs.now();
      const played = playedAt(time, offset ?? 0, now, buffer);
      if (played.late) late++;
      const forwards = forwardsOf(this.#outputs.book(), BAND, row, bytes);
      this.#notes.sent(bridge.name, forwards);
      this.#lastAt[bridge.name] = Math.max(this.#lastAt[bridge.name] ?? now, played.at);
      this.#outputs.sendAt(forwards, buffer === null ? null : played.at);
    }
    if (late > 0) this.late = { ...this.late, [bridge.name]: (this.late[bridge.name] ?? 0) + late };
  }

  /** What a bridge holds, released after the last it sent. */
  #release(name: string) {
    const at = this.#lastAt[name];
    delete this.#lastAt[name];
    const now = this.#outputs.now();
    this.#outputs.sendAt(this.#notes.gone(name), at !== undefined && at > now ? at : null);
  }
}
