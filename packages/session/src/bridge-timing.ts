/**
 * A bridge's timing (#785 step 4, the session contract's minor 4): a
 * sender stamps each message on the host's clock and batches a window of
 * them; a taker plays each as heard, or at its time plus a buffer, mapped
 * onto its own output, and a message whose moment has passed at once,
 * counted late, never dropped, since a note-off dropped is a note stuck.
 *
 * Times are heard moments, as a song's are: the host's clock is the moment
 * its output is heard, and a device's skew is the host's heard moment less
 * its own (`skewOf`), which pings keep while the band is stopped. A sender
 * stamps a message its page's time plus the host's offset from it
 * (`hostOffsetOf`).
 *
 * Pure: the app keeps the window's timer and the output.
 */

import { type BridgeMidi, PLAYED_MOST } from './protocol.ts';

/**
 * A taker's buffer when it plays a bridge stamped, in seconds: a sender's
 * window, 25 ms, plus a link's jitter on Wi-Fi, to be measured on #93.
 */
export const BRIDGE_BUFFER = 0.06;

/**
 * The host's clock less this page's, in seconds: this output's offset from
 * the page (heard less page), plus the skew, the host's heard moment less
 * this output's (0 on the host); null until both are known. A MIDI port
 * stamps by the page's clock, so a sender reads a message's moment off it,
 * and a taker sends on it.
 */
export const hostOffsetOf = (skew: number | null, heardOffset: number | null): number | null =>
  skew === null || heardOffset === null ? null : heardOffset + skew;

/** Where a taker plays a message on its page's clock, and whether it came too late for its moment. */
export interface Played {
  readonly at: number;
  readonly late: boolean;
}

/**
 * Where a taker plays a message stamped `hostTime` on its page's clock: at
 * that moment plus its buffer, less the host's clock's offset from its
 * page's; at once, `now`, where that has passed (counted late), or where
 * it plays the bridge as heard (`buffer` null).
 */
export function playedAt(
  hostTime: number,
  offset: number,
  now: number,
  buffer: number | null,
): Played {
  if (buffer === null) return { at: now, late: false };
  const at = hostTime + buffer - offset;
  return at < now ? { at: now, late: true } : { at, late: false };
}

/**
 * What a later message of the same control replaces in a window: a control
 * change by its channel and controller, a polyphonic pressure by its
 * channel and note, a channel pressure and a pitch bend by their channel.
 * Notes and programs replace nothing: each is an event, not a value.
 */
function controlOf(bytes: readonly number[]): string | null {
  const status = bytes[0]!;
  switch (status & 0xf0) {
    case 0xb0:
    case 0xa0:
      return `${status}|${bytes[1]}`;
    case 0xd0:
    case 0xe0:
      return `${status}`;
    default:
      return null;
  }
}

/**
 * A sender's window as the `midi` messages it sends: its controls thinned
 * to the last value of each, where it was played, so a controller's stream
 * stays within the lobby's rate; every note and program kept, in order; in
 * batches of at most `PLAYED_MOST`, a played bar's bound. An empty window
 * sends nothing.
 */
export function batchesOf(window: readonly BridgeMidi[]): BridgeMidi[][] {
  const last: Record<string, number> = {};
  window.forEach((m, i) => {
    const control = controlOf(m.bytes);
    if (control !== null) last[control] = i;
  });
  const kept = window.filter((m, i) => {
    const control = controlOf(m.bytes);
    return control === null || last[control] === i;
  });
  const batches: BridgeMidi[][] = [];
  for (let i = 0; i < kept.length; i += PLAYED_MOST) batches.push(kept.slice(i, i + PLAYED_MOST));
  return batches;
}
