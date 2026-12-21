import { INITIAL_STYLE, type Style, onward, tuneIn } from '@jambot/engine';
import { describe, expect, it } from 'vitest';
import { type Station, readStation } from './station.ts';

/** The station `sections` sections on from `style`. */
function after(from: Style, station: Station, sections: number): Station {
  let at = { station, style: from };
  for (let i = 0; i < sections; i++) at = onward(at.station, at.style);
  return at.station;
}

const hot: Style = { ...INITIAL_STYLE, entropy: 1 };

describe('a radio station as a session keeps it (#313, #617)', () => {
  it('reads back what it kept, and a station resumed from it walks the same', () => {
    let at = { station: tuneIn(3), style: hot };
    const run = [at];
    for (let i = 0; i < 30; i++) run.push((at = onward(at.station, at.style)));
    for (const i of [1, 17, 29]) {
      let resumed = {
        station: readStation(JSON.parse(JSON.stringify(run[i]!.station)))!,
        style: run[i]!.style,
      };
      for (let k = i; k < 30; k++) resumed = onward(resumed.station, resumed.style);
      expect(resumed).toEqual(run.at(-1));
    }
  });

  it('reads a station kept before #617 as one with no anchor, and refuses what is not one', () => {
    expect(readStation({ seed: 4, walked: 12 })).toEqual({
      seed: 4,
      walked: 12,
      drift: 1,
      anchor: null,
    });
    const kept = after(hot, tuneIn(9), 5);
    expect(readStation(JSON.parse(JSON.stringify(kept)))).toEqual(kept);
    for (const bad of [
      null,
      7,
      {},
      { seed: 1 },
      { walked: 1 },
      { seed: 1.5, walked: 0 },
      { seed: 1, walked: -1 },
      { seed: 1, walked: 0.5 },
      { seed: '1', walked: 0 },
      { seed: Number.NaN, walked: 0 },
      { seed: 1, walked: 0, drift: 2 },
      { seed: 1, walked: 3, anchor: { point: {}, entropy: 1, at: 0 } },
      { seed: 1, walked: 3, anchor: { ...kept.anchor, at: 4 } },
      { seed: 1, walked: 3, anchor: { ...kept.anchor, at: 0, entropy: -1 } },
    ])
      expect(readStation(bad), JSON.stringify(bad)).toBeNull();
  });
});
