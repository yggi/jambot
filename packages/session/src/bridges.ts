/**
 * The host's bridges (#785, the session contract's minor 4): which player
 * offers which bridge, who took it, and to whom a window of its MIDI goes.
 *
 * A bridge carries one player's MIDI to the others who take it, through the
 * host. A client offers one by its own id (`bridge`), unique among its
 * offers; the host makes the session's id from the player's seat and that
 * (`A/keys`), lists every bridge by it (`bridges`), and takes and relays by
 * it. Offers are known by the seat that made them, as what a client plays
 * is (`heardFrom`), never by a name a client gives itself, so no client can
 * send through another's bridge.
 *
 * A bridge ends when its player withdraws it, is lost, leaves or is seated
 * to listen, and every take of it ends with it: a taker releases what it
 * holds through it when the listing no longer has it. A player's own takes
 * last as long as the bridges they take, so a link that drops and comes
 * back keeps them; one that leaves takes them with it.
 *
 * Pure: a ledger in, a ledger out. The host keeps it and says the listing
 * and each relayed window; `protocol.ts` reads what travels.
 */

import { type Bridge, type ClientMessage, HOST_PLAYER, type HostMessage } from './protocol.ts';
import type { Member } from './roster.ts';

/**
 * A sender's window and its share of the lobby's rate (the contract's
 * `bridge`): one `midi` a window, 25 ms, keeps a bridge within 0.8 of the
 * lobby's 50 messages a second, leaving the rest for pings, judgements and
 * played bars.
 */
export const BRIDGE = { windowMs: 25, share: 0.8 } as const;

/** A sender's window with as many bridges as it sends, each its own `midi`: widened by as many, so their sum keeps its share. */
export const bridgeWindowMs = (bridges: number): number => BRIDGE.windowMs * Math.max(1, bridges);

/** A bridge offered: as listed, with its client's own id for it, which its `midi` carries. */
export interface OfferedBridge extends Bridge {
  readonly own: string;
}

/** Every bridge offered in a session, and the seats that took each, by its session id. */
export interface BridgeLedger {
  readonly offers: readonly OfferedBridge[];
  readonly takers: Readonly<Record<string, readonly string[]>>;
}

/** A session with no bridge offered. */
export const NO_BRIDGES: BridgeLedger = { offers: [], takers: {} };

/** The session's id for a player's bridge: unique in the session, as a seat's id is and its own id among its offers. */
export const sessionBridgeId = (player: string, own: string): string => `${player}/${own}`;

/** The ledger without the bridges `ends` picks, and without every take of them. */
function ending(ledger: BridgeLedger, ends: (b: OfferedBridge) => boolean): BridgeLedger {
  const gone = ledger.offers.filter(ends).map((b) => b.id);
  if (gone.length === 0) return ledger;
  return {
    offers: ledger.offers.filter((b) => !ends(b)),
    takers: Object.fromEntries(Object.entries(ledger.takers).filter(([id]) => !gone.includes(id))),
  };
}

/**
 * The ledger with a player's bridge offered, by its own id, or renamed in
 * place, its takes kept; or withdrawn, its takes ending, where its name is
 * null.
 */
export function offer(
  ledger: BridgeLedger,
  player: string,
  own: string,
  name: string | null,
): BridgeLedger {
  const id = sessionBridgeId(player, own);
  if (name === null) return ending(ledger, (b) => b.id === id);
  const bridge: OfferedBridge = { id, own, name, player };
  return ledger.offers.some((b) => b.id === id)
    ? { ...ledger, offers: ledger.offers.map((b) => (b.id === id ? bridge : b)) }
    : { ...ledger, offers: [...ledger.offers, bridge] };
}

/** The ledger with a seat taking an offered bridge by its session id; unchanged for one not offered, or taken already. */
export function take(ledger: BridgeLedger, seat: string, id: string): BridgeLedger {
  const takers = ledger.takers[id] ?? [];
  if (!ledger.offers.some((b) => b.id === id) || takers.includes(seat)) return ledger;
  return { ...ledger, takers: { ...ledger.takers, [id]: [...takers, seat] } };
}

/** The ledger with a seat leaving a bridge it took. */
export function untake(ledger: BridgeLedger, seat: string, id: string): BridgeLedger {
  const takers = ledger.takers[id];
  if (!takers?.includes(seat)) return ledger;
  return { ...ledger, takers: { ...ledger.takers, [id]: takers.filter((s) => s !== seat) } };
}

/** The ledger with every bridge a player offers ended: its link was lost, or it is seated to listen. Its own takes stay. */
export const withdrawn = (ledger: BridgeLedger, player: string): BridgeLedger =>
  ending(ledger, (b) => b.player === player);

/** The ledger with a seat gone: every bridge it offers ended, and every take of its own left. */
export function left(ledger: BridgeLedger, seat: string): BridgeLedger {
  const ended = withdrawn(ledger, seat);
  return {
    ...ended,
    takers: Object.fromEntries(
      Object.entries(ended.takers).map(([id, takers]) => [id, takers.filter((s) => s !== seat)]),
    ),
  };
}

/**
 * The ledger as the host's seats now stand: a seat no longer in the roster
 * has left; one away, its link lost, or seated to listen has its offers
 * withdrawn and keeps its takes. The host's own player has no seat and
 * stays.
 */
export function seatedBridges(
  ledger: BridgeLedger,
  roster: readonly Pick<Member, 'id' | 'link' | 'role'>[],
): BridgeLedger {
  const players = [...ledger.offers.map((b) => b.player), ...Object.values(ledger.takers).flat()];
  return players
    .filter((p, i) => p !== HOST_PLAYER && players.indexOf(p) === i)
    .reduce((now, player) => {
      const seat = roster.find((m) => m.id === player);
      if (!seat) return left(now, player);
      return seat.link === null || seat.role === 'listener' ? withdrawn(now, player) : now;
    }, ledger);
}

/** Every bridge offered, as `bridges` and a welcome list them. */
export const listed = (ledger: BridgeLedger): Bridge[] =>
  ledger.offers.map(({ id, name, player }) => ({ id, name, player }));

/**
 * Where a client's window of a bridge goes: the host's `midi`, by the
 * session's id, its messages as they came, to every seat that took it but
 * the sender; or null for a bridge the sender doesn't offer, a window with
 * nothing in it, or one nobody took.
 */
export function relay(
  ledger: BridgeLedger,
  from: string,
  midi: ClientMessage & { kind: 'midi' },
): { message: HostMessage & { kind: 'midi' }; to: string[] } | null {
  const id = sessionBridgeId(from, midi.id);
  if (midi.messages.length === 0 || !ledger.offers.some((b) => b.id === id)) return null;
  const to = (ledger.takers[id] ?? []).filter((seat) => seat !== from);
  if (to.length === 0) return null;
  return { message: { kind: 'midi', id, messages: midi.messages }, to };
}
