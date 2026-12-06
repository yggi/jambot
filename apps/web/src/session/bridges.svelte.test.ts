import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BRIDGE_BUFFER, type Bridge, type BridgeMidi } from '@jambot/session';
import {
  type Forward,
  type SetupBook,
  bridgeInKey,
  chooseDevice,
  withBridge,
  withCrossing,
} from '@yggi/webmidi/core';
import { BAND } from '../midi/patch.ts';
import { MidiSettings } from '../midi/settings.svelte.ts';
import { type BridgeListener, type BridgeWire, BridgeDeck } from './bridges.svelte.ts';

/** A session as the deck rides it, which keeps what the deck told it. */
class FakeWire implements BridgeWire {
  carries = true;
  offers = true;
  bridges: Bridge[] = [];
  link = 1;
  bridged: BridgeListener | null = null;
  /** The host's clock less the page's, as pings would have it. */
  hostOffset: number | null = 100;
  told: unknown[] = [];
  mine = (b: Bridge) => b.player === 'me';
  offer(own: string, name: string | null) {
    this.told.push({ kind: 'bridge', id: own, name });
  }
  take(id: string) {
    this.told.push({ kind: 'take', id });
  }
  untake(id: string) {
    this.told.push({ kind: 'untake', id });
  }
  send(own: string, messages: readonly BridgeMidi[]) {
    this.told.push({ kind: 'midi', id: own, messages });
  }
  offset() {
    return this.hostOffset;
  }
  /** The host's listing changes, and the deck hears. */
  list(...bridges: Bridge[]) {
    this.bridges = bridges;
    this.bridged?.changed();
  }
}

const ADA: Bridge = { id: 'c0/keys', name: 'Ada’s keys', player: 'c0' };

/** A deck over a book with an output, a bridge offered and one taken, crossed to it, and what it sent, stamped. */
function rig() {
  const settings = new MidiSettings();
  let book: SetupBook = chooseDevice(settings.book, 'o1', { id: 'out-1', name: 'Juno' });
  book = withBridge(book, 'out', 'Bo’s pads', true);
  book = withBridge(book, 'in', 'Ada’s keys', true);
  book = withCrossing(book, BAND, bridgeInKey('Ada’s keys'), 'o1', 3);
  settings.book = book;
  const sent: { forwards: Forward[]; page: number | null }[] = [];
  let now = 10;
  const wire = new FakeWire();
  const deck = new BridgeDeck([wire], {
    book: () => settings.book,
    now: () => now,
    sendAt: (forwards, page) => {
      if (forwards.length) sent.push({ forwards: [...forwards], page });
    },
  });
  return { settings, wire, deck, sent, at: (t: number) => (now = t) };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('this device’s bridges in a session (#785 step 4)', () => {
  it('offers each bridge-out column by its name, and takes a bridge listed by another whose name a row has', () => {
    const { settings, wire, deck } = rig();
    deck.sync();
    expect(wire.told).toEqual([{ kind: 'bridge', id: 'Bo’s pads', name: 'Bo’s pads' }]);
    wire.told = [];
    // Its own listed back is not taken, though a row has its name; Ada's is; one no row has, not.
    settings.book = withBridge(settings.book, 'in', 'Bo’s pads', true);
    wire.list({ id: 'me/Bo’s pads', name: 'Bo’s pads', player: 'me' }, ADA, {
      id: 'c1/drums',
      name: 'Cy’s drums',
      player: 'c1',
    });
    expect(wire.told).toEqual([{ kind: 'take', id: 'c0/keys' }]);
    expect(deck.taken).toEqual([ADA]);
    // Told again, nothing new is said.
    wire.told = [];
    deck.sync();
    expect(wire.told).toEqual([]);
  });

  it('names the bridges others offer for the patch to draw, and none where no session carries bridges', () => {
    const { wire, deck } = rig();
    expect(deck.offered).toEqual([]);
    wire.list({ id: 'me/Bo’s pads', name: 'Bo’s pads', player: 'me' }, ADA);
    expect(deck.offered).toEqual(['Ada’s keys']);
    wire.carries = false;
    expect(deck.offered).toBeNull();
  });

  it('offers nothing as a listener, and nothing to a session that carries no bridges', () => {
    const { wire, deck } = rig();
    wire.offers = false;
    deck.sync();
    expect(wire.told).toEqual([]);
    wire.list(ADA);
    expect(wire.told).toEqual([{ kind: 'take', id: 'c0/keys' }]);
    const other = rig();
    other.wire.carries = false;
    other.deck.sync();
    other.wire.list(ADA);
    expect(other.wire.told).toEqual([]);
  });

  it('withdraws a column taken out of the setup, and leaves a row’s bridge, releasing what it held', () => {
    const { settings, wire, deck, sent } = rig();
    wire.list(ADA);
    wire.bridged!.midi('c0/keys', [{ time: 110, bytes: [0x90, 60, 100] }]);
    wire.told = [];
    sent.length = 0;
    settings.book = withBridge(settings.book, 'out', 'Bo’s pads', false);
    settings.book = withBridge(settings.book, 'in', 'Ada’s keys', false);
    deck.sync();
    expect(wire.told).toEqual([
      { kind: 'bridge', id: 'Bo’s pads', name: null },
      { kind: 'untake', id: 'c0/keys' },
    ]);
    // The note held is let go, on the channel and output it went to, after it was played.
    expect(sent.map((s) => s.forwards)).toEqual([[{ output: 'o1', data: [0x82, 60, 0] }]]);
    expect(sent[0]!.page).toBeCloseTo(10 + BRIDGE_BUFFER, 12);
  });

  it('plays a window into the row’s crossings at its time plus the buffer on this page, and one too late at once, counted', () => {
    const { wire, deck, sent, at } = rig();
    wire.list(ADA);
    // Host 110.01 is page 10.01 at an offset of 100: played at 10.07.
    wire.bridged!.midi('c0/keys', [
      { time: 110.01, bytes: [0x90, 60, 100] },
      { time: 109.9, bytes: [0x80, 60, 0] },
    ]);
    expect(sent.map((s) => s.forwards)).toEqual([
      [{ output: 'o1', data: [0x92, 60, 100] }],
      [{ output: 'o1', data: [0x82, 60, 0] }],
    ]);
    expect(sent[0]!.page).toBeCloseTo(10.07, 12);
    expect(sent[1]!.page).toBe(10);
    expect(deck.late).toEqual({ 'Ada’s keys': 1 });
    // As heard: at once, none late.
    sent.length = 0;
    deck.setTiming('Ada’s keys', 'heard');
    at(11);
    wire.bridged!.midi('c0/keys', [{ time: 50, bytes: [0x90, 62, 100] }]);
    expect(sent).toEqual([{ forwards: [{ output: 'o1', data: [0x92, 62, 100] }], page: null }]);
    expect(deck.late).toEqual({ 'Ada’s keys': 1 });
    // A bridge not taken plays nothing.
    sent.length = 0;
    wire.bridged!.midi('c1/drums', [{ time: 111, bytes: [0x90, 36, 100] }]);
    expect(sent).toEqual([]);
  });

  it('releases what a bridge held when it leaves the listing, the link drops, or panic is pressed', () => {
    const { wire, deck, sent, at } = rig();
    const hold = () => {
      wire.list(ADA);
      wire.bridged!.midi('c0/keys', [
        { time: 109, bytes: [0x90, 60, 100] },
        { time: 109, bytes: [0xb0, 64, 127] },
      ]);
      sent.length = 0;
    };
    hold();
    wire.list();
    expect(sent.map((s) => s.forwards.map((f) => f.data))).toEqual([
      [
        [0x82, 60, 0],
        [0xb2, 64, 0],
      ],
    ]);
    // Gone, it was untaken by its end: nothing more is said of it.
    expect(wire.told.at(-1)).toEqual({ kind: 'take', id: 'c0/keys' });
    hold();
    at(12);
    wire.link++;
    wire.bridges = [];
    wire.bridged!.changed();
    expect(sent.map((s) => s.forwards.length)).toEqual([2]);
    hold();
    deck.panic();
    expect(sent.map((s) => s.forwards.length)).toEqual([2]);
    deck.panic();
    expect(sent.map((s) => s.forwards.length)).toEqual([2]);
  });

  it('stamps a column’s messages on the host’s clock and sends them a window at a time, its controls thinned', () => {
    const { wire, deck } = rig();
    deck.sync();
    wire.told = [];
    deck.played('Bo’s pads', [0x90, 60, 100], 10_000);
    deck.played('Bo’s pads', [0xb0, 1, 10], 10_005);
    deck.played('Bo’s pads', [0xb0, 1, 20], 10_010);
    expect(wire.told).toEqual([]);
    vi.advanceTimersByTime(25);
    expect(wire.told).toEqual([
      {
        kind: 'midi',
        id: 'Bo’s pads',
        messages: [
          { time: 110, bytes: [0x90, 60, 100] },
          { time: 110.01, bytes: [0xb0, 1, 20] },
        ],
      },
    ]);
    // Without a timestamp, now; nothing for a column not offered, or before the clocks are known.
    wire.told = [];
    deck.played('Cy’s drums', [0x90, 36, 100]);
    wire.hostOffset = null;
    deck.played('Bo’s pads', [0x90, 62, 100]);
    vi.advanceTimersByTime(25);
    expect(wire.told).toEqual([]);
    wire.hostOffset = 100;
    deck.played('Bo’s pads', [0x90, 62, 100]);
    vi.advanceTimersByTime(25);
    expect(wire.told).toEqual([
      { kind: 'midi', id: 'Bo’s pads', messages: [{ time: 110, bytes: [0x90, 62, 100] }] },
    ]);
  });
});
