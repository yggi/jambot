import { describe, expect, it } from 'vitest';
import { BRIDGE_BUFFER, type Played, batchesOf, hostOffsetOf, playedAt } from './bridge-timing.ts';
import { PLAYED_MOST, readClientMessage } from './protocol.ts';

const at = (time: number, ...bytes: number[]) => ({ time, bytes });

describe('a bridge’s timing (#785 step 4)', () => {
  it('knows the host’s clock less this page’s: this output’s offset from the page, and the skew, once both are known', () => {
    // Heard here 0.2 s after the page clock reads it; the host hears 3 s later than this output.
    expect(hostOffsetOf(3, 0.2)).toBeCloseTo(3.2, 12);
    // The host's own: no skew.
    expect(hostOffsetOf(0, 0.2)).toBe(0.2);
    expect([hostOffsetOf(null, 0.2), hostOffsetOf(3, null)]).toEqual([null, null]);
  });

  it('plays a stamped message at its host time plus the buffer, on this page’s clock, and a late one at once, counted', () => {
    expect(BRIDGE_BUFFER).toBe(0.06);
    // Sent at host 13.2, a page at an offset of 3.2 reads it at 10: played at 10.06.
    const stamped: Played = playedAt(13.2, 3.2, 10.01, BRIDGE_BUFFER);
    expect(stamped.late).toBe(false);
    expect(stamped.at).toBeCloseTo(10.06, 12);
    // Its time plus buffer passed: at once, never dropped.
    expect(playedAt(13.2, 3.2, 10.1, BRIDGE_BUFFER)).toEqual({ at: 10.1, late: true });
    // As heard: no buffer, at once, never late.
    expect(playedAt(13.2, 3.2, 10.01, null)).toEqual({ at: 10.01, late: false });
  });

  it('thins a window’s controls to the last of each, keeps every note, and splits it at a played bar’s bound', () => {
    const window = [
      at(1.0, 0x90, 60, 100),
      at(1.001, 0xb0, 1, 10),
      at(1.002, 0xe0, 0, 60),
      at(1.003, 0xb0, 1, 20),
      at(1.004, 0xb1, 1, 5), // another channel's
      at(1.005, 0xb0, 7, 90), // another controller
      at(1.006, 0xe0, 0, 64),
      at(1.007, 0xd0, 30),
      at(1.008, 0xd0, 40),
      at(1.009, 0xa0, 60, 10),
      at(1.01, 0xa0, 61, 10), // another note's pressure
      at(1.011, 0xa0, 60, 20),
      at(1.012, 0xc0, 5),
      at(1.013, 0xc0, 6), // programs all pass, as notes do
      at(1.014, 0x80, 60, 0),
      at(1.015, 0x90, 60, 0),
    ];
    expect(batchesOf(window)).toEqual([
      [
        at(1.0, 0x90, 60, 100),
        at(1.003, 0xb0, 1, 20),
        at(1.004, 0xb1, 1, 5),
        at(1.005, 0xb0, 7, 90),
        at(1.006, 0xe0, 0, 64),
        at(1.008, 0xd0, 40),
        at(1.01, 0xa0, 61, 10),
        at(1.011, 0xa0, 60, 20),
        at(1.012, 0xc0, 5),
        at(1.013, 0xc0, 6),
        at(1.014, 0x80, 60, 0),
        at(1.015, 0x90, 60, 0),
      ],
    ]);
    // A full hand of notes fills the bound and starts the next batch; each batch is a `midi` a host reads.
    const notes = Array.from({ length: PLAYED_MOST + 3 }, (_, i) => at(2 + i / 1000, 0x90, i, 100));
    const batches = batchesOf(notes);
    expect(batches.map((b) => b.length)).toEqual([PLAYED_MOST, 3]);
    expect(batches.flat()).toEqual(notes);
    for (const messages of batches)
      expect(readClientMessage({ kind: 'midi', id: 'keys', messages })).not.toBeNull();
    // An empty window sends nothing.
    expect(batchesOf([])).toEqual([]);
  });
});
