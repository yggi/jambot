import { describe, expect, it } from 'vitest';
import {
  BRIDGE,
  type BridgeLedger,
  NO_BRIDGES,
  seatedBridges,
  bridgeWindowMs,
  left,
  listed,
  offer,
  relay,
  take,
  untake,
  withdrawn,
} from './bridges.ts';
import {
  type BridgeMidi,
  type ClientMessage,
  type HostMessage,
  readClientMessage,
  readHostMessage,
} from './protocol.ts';

const NOTE_ON: BridgeMidi = { time: 12.5, bytes: [0x90, 60, 100] };
const NOTE_OFF: BridgeMidi = { time: 12.75, bytes: [0x80, 60, 0] };

/** A client's message as a host reads it off the wire, JSON both ways. */
const sent = (m: ClientMessage) => readClientMessage(JSON.parse(JSON.stringify(m)));
/** A host's message as a client reads it off the wire. */
const told = (m: HostMessage) => readHostMessage(JSON.parse(JSON.stringify(m)));

describe('the host’s bridges (#785, the session contract’s minor 4)', () => {
  it('lists a bridge offered by the id the host seated its player as, renamed in place, withdrawn by a null name', () => {
    let ledger = offer(NO_BRIDGES, 'c0', 'keys', 'Ada’s keys');
    ledger = offer(ledger, 'c2', 'pads', 'Bo’s pads');
    expect(listed(ledger)).toEqual([
      { id: 'c0/keys', name: 'Ada’s keys', player: 'c0' },
      { id: 'c2/pads', name: 'Bo’s pads', player: 'c2' },
    ]);
    // Two players' own ids may be the same: the session's ids are not.
    expect(listed(offer(ledger, 'c2', 'keys', 'Bo’s keys')).map((b) => b.id)).toEqual([
      'c0/keys',
      'c2/pads',
      'c2/keys',
    ]);
    ledger = offer(ledger, 'c0', 'keys', 'Ada’s Juno');
    expect(listed(ledger)[0]).toEqual({ id: 'c0/keys', name: 'Ada’s Juno', player: 'c0' });
    expect(listed(offer(ledger, 'c0', 'keys', null))).toEqual([
      { id: 'c2/pads', name: 'Bo’s pads', player: 'c2' },
    ]);
    // Withdrawing what was never offered changes nothing.
    expect(offer(ledger, 'c0', 'drums', null)).toEqual(ledger);
  });

  it('relays an offered bridge’s window to every client that took it, never back to its sender, by the session’s id', () => {
    let ledger = offer(NO_BRIDGES, 'c0', 'keys', 'Ada’s keys');
    ledger = take(take(take(ledger, 'c1', 'c0/keys'), 'host', 'c0/keys'), 'c0', 'c0/keys');
    const midi = { kind: 'midi', id: 'keys', messages: [NOTE_ON, NOTE_OFF] } as const;
    expect(relay(ledger, 'c0', midi)).toEqual({
      message: { kind: 'midi', id: 'c0/keys', messages: [NOTE_ON, NOTE_OFF] },
      to: ['c1', 'host'],
    });
    // Taken twice is taken once; left, it reaches the rest.
    expect(relay(take(ledger, 'c1', 'c0/keys'), 'c0', midi)!.to).toEqual(['c1', 'host']);
    expect(relay(untake(ledger, 'c1', 'c0/keys'), 'c0', midi)!.to).toEqual(['host']);
    // Another player's window by the same own id isn't this bridge's: none offered it.
    expect(relay(ledger, 'c1', midi)).toBeNull();
    // A bridge nobody offered can't be taken.
    expect(take(ledger, 'c1', 'c9/keys')).toEqual(ledger);
    // An empty window relays nothing.
    expect(relay(ledger, 'c0', { ...midi, messages: [] })).toBeNull();
  });

  it('ends a bridge, and every take of it, when its player withdraws it, is lost, leaves or is seated to listen', () => {
    let ledger: BridgeLedger = offer(NO_BRIDGES, 'c0', 'keys', 'Ada’s keys');
    ledger = offer(ledger, 'c0', 'pads', 'Ada’s pads');
    ledger = offer(ledger, 'c1', 'bass', 'Bo’s bass');
    ledger = take(take(ledger, 'c1', 'c0/keys'), 'c0', 'c1/bass');
    const keys = { kind: 'midi', id: 'keys', messages: [NOTE_ON] } as const;
    // Lost, or seated to listen: its offers end, its takes stay, as long as their bridges.
    const gone = withdrawn(ledger, 'c0');
    expect(listed(gone).map((b) => b.id)).toEqual(['c1/bass']);
    expect(relay(gone, 'c0', keys)).toBeNull();
    expect(relay(gone, 'c1', { ...keys, id: 'bass' })!.to).toEqual(['c0']);
    // Offered again, once seated again, it has no takers until one takes it.
    expect(relay(offer(gone, 'c0', 'keys', 'Ada’s keys'), 'c0', keys)).toBeNull();
    // Left: its takes end too.
    const out = left(ledger, 'c0');
    expect(listed(out).map((b) => b.id)).toEqual(['c1/bass']);
    expect(relay(out, 'c1', { ...keys, id: 'bass' })).toBeNull();
    // Withdrawn by name, a bridge's takes end with it.
    const again = offer(offer(ledger, 'c0', 'keys', null), 'c0', 'keys', 'Ada’s keys');
    expect(relay(again, 'c0', keys)).toBeNull();
  });

  it('keeps the ledger to the host’s seats: a seat gone leaves, one away or listening withdraws its offers, the host stays', () => {
    let ledger: BridgeLedger = NO_BRIDGES;
    for (const p of ['host', 'c0', 'c1', 'c2', 'c3'])
      ledger = offer(ledger, p, 'keys', `${p}’s keys`);
    for (const p of ['host', 'c0', 'c1', 'c2', 'c3']) ledger = take(ledger, p, 'host/keys');
    const seat = (id: string, link: string | null, role: 'player' | 'listener' = 'player') => ({
      id,
      link,
      role,
    });
    const roster = [seat('c0', 'l0'), seat('c1', null), seat('c2', 'l2', 'listener')];
    const now = seatedBridges(ledger, roster);
    expect(listed(now).map((b) => b.id)).toEqual(['host/keys', 'c0/keys']);
    expect(now.takers['host/keys']).toEqual(['host', 'c0', 'c1', 'c2']);
    // As the roster stands already, nothing changes.
    expect(seatedBridges(now, roster)).toEqual(now);
  });

  it('carries three peers’ jam over the wire: A’s notes reach B, who took them, and not C', () => {
    // The host reads each client's message as it arrives, and each client the host's.
    const offered = sent({ kind: 'bridge', id: 'keys', name: 'Ada’s keys' });
    if (offered?.kind !== 'bridge') throw new Error('unread');
    let ledger = offer(NO_BRIDGES, 'A', offered.id, offered.name);
    const listing = told({ kind: 'bridges', bridges: listed(ledger) });
    if (listing?.kind !== 'bridges') throw new Error('unread');
    const taken = sent({ kind: 'take', id: listing.bridges[0]!.id });
    if (taken?.kind !== 'take') throw new Error('unread');
    ledger = take(ledger, 'B', taken.id);
    const played = sent({ kind: 'midi', id: 'keys', messages: [NOTE_ON, NOTE_OFF] });
    if (played?.kind !== 'midi') throw new Error('unread');
    const relayed = relay(ledger, 'A', played)!;
    expect(relayed.to).toEqual(['B']);
    expect(told(relayed.message)).toEqual({
      kind: 'midi',
      id: 'A/keys',
      messages: [NOTE_ON, NOTE_OFF],
    });
    // A's link drops: the host lists the bridges without A's, and relays nothing more of it.
    ledger = withdrawn(ledger, 'A');
    expect(told({ kind: 'bridges', bridges: listed(ledger) })).toEqual({
      kind: 'bridges',
      bridges: [],
    });
    expect(relay(ledger, 'A', played)).toBeNull();
  });

  it('batches a bridge’s window within its share of the lobby’s rate, widened by as many bridges as a client sends', () => {
    expect(BRIDGE).toEqual({ windowMs: 25, share: 0.8 });
    expect([0, 1, 2, 3].map(bridgeWindowMs)).toEqual([25, 25, 50, 75]);
  });
});
