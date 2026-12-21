import { describe, expect, it } from 'vitest';
import {
  PROTOTYPE_PRESETS,
  RHYTHM_HOLD,
  RHYTHM_MISS,
  LAYER_DISTANCE,
  SECTION_BARS,
} from '../src/index.ts';
import { aloneByPreset, rhythmRuns, wentBack } from './rhythm-radio.ts';

const RUNS = rhythmRuns();
const changes = RUNS.flatMap((r) => r.changes);
const sections = RUNS.reduce((n, r) => n + r.sections, 0);
if (process.env.E37_REPORT) {
  const played: Record<string, number> = {};
  for (const r of RUNS)
    for (const [k, v] of Object.entries(r.played)) played[k] = (played[k] ?? 0) + v;
  console.log({
    changes: changes.length,
    sections,
    back: RUNS.flatMap(wentBack).length,
    missed: RUNS.map((r) => r.missed),
    played,
    alone: aloneByPreset(RUNS),
  });
}

describe('the composer asks the repository for its rhythm while the radio walks (E37)', () => {
  it('changes the rhythm 286 times in 8,718 sections, only where a section starts, and back at the next section only at a miss’s edge (E37)', () => {
    expect(RUNS).toHaveLength(40);
    for (const c of changes) expect(c.bar % SECTION_BARS, `${c.from} to ${c.to}`).toBe(0);
    // (but 6 times: a drum bar at the edge of its reach, taken where the drummer invented and let go at the next section,
    // past the miss distance, or the other way round: Bossa nova drums once, since cells v0.24.0 the quiet pulse 5 times
    // and Waltz drums once, yggi/cells#675 and #679, and since v0.25.0 the twelve-eight drums twice, yggi/cells#707 (8
    // before v0.25.0, Happy hardcore drums once among them; 2 before v0.24.0; 5 before v0.23.0, Spooky drums 4 times and
    // Ghost drums once; 9 before cells v0.26.0, whose twelve-eight drums weigh 1, not 0.25, yggi/cells#706, and so lie within reach
    // of Bossa nova's 12/8: two fewer of them go back); the hold keeps a rhythm against a nearer one, not against a miss)
    const back = RUNS.flatMap(wentBack);
    // (7 before the station's mixes, #547 step 2: a song's play holds its drum bar, so two fewer of the quiet pulse's go back)
    // (5 with the station's key and groove mixes alone, #547 step 2a)
    // (3 before a worn song rested, #547 step 3)
    // (6 before the radio walked its station's cells text, #832: none of the station's walks ends a section at a drum bar's edge)
    expect(back).toHaveLength(0);
    for (const b of back)
      expect([b.from, b.to].sort(), JSON.stringify(b)).toEqual([
        '- + -',
        expect.stringMatching(
          /^(bossa_nova_drums|quiet_pulse|waltz_drums|twelve_eight_drums) \+ -$/,
        ),
      ]);
    // (209 and 8,584 before cells v0.24.0, whose seven new drum bars the drummer holds lie along the walk; 250 before
    // v0.25.0, whose aksak and twelve-eight drums lie along it too; 264 and 8,587 before 2/4 and 2/2 were among the band's
    // meters on top of v0.25.0, #652: 233 sections now play 2/4, each with March drums, and a section of 2/4 lasts half a
    // 4/4's, so the hours hold more; none plays 2/2; 258 before cells v0.26.0, whose twelve-eight drums weigh 1, not
    // 0.25, yggi/cells#706; 266 before the ostinato on top of 2/4 and 2/2, #651, where Salsa
    // drums takes sections near Salsa's point that went to other rhythms; 250 before cells v0.29.0, whose breathing drums
    // the drummer holds and whose three accented grooves it reads with their levels, yggi/cells#799 and #890; 261 before
    // the station's mixes, #547 step 2, where each play of a song takes its version's drum bar and a groove mix the next
    // nearest)
    // (358 with the station's key and groove mixes alone, #547 step 2a: a mix of four kinds changes the groove less often)
    // (295 before a worn song rested, #547 step 3)
    // (312 before cells v0.30.0, whose Ambient 4/4 is the plain bar's and whose jazz and salsa song forms take new kinds)
    // (315 before the found parts, #540, #643, #644, #646, whose offer draws a song's drum bar among those on offer and
    // holds the one playing while it is on offer)
    // (267 before cells v0.37.0, where a style's name carries its area, cells decision 132)
    // (272 and 8,704 before the radio walked its station's cells text, #832)
    // (270 before cells v0.40.0, where an area's edge is blended over a reach, yggi/cells decision 145)
    expect([changes.length, sections]).toEqual([286, 8718]);
  });

  // (112 before cells v0.24.0, 136 before v0.25.0, 137 before 2/4 and 2/2 were among the band's meters on top of it, #652,
  // 136 before the ostinato on top of 2/4 and 2/2, #651)
  // (134 before cells v0.26.0, whose twelve-eight drums weigh more, yggi/cells#706; 132 before cells v0.29.0; 141 before
  // the station's mixes, #547 step 2: a song's play holds its version's drum bar whatever the margin, so the margin
  // decides only in the chain's sections and where a play starts)
  it('goes back 39 times with no margin for the rhythm playing (E37)', () => {
    const back = rhythmRuns(undefined, undefined, {
      miss: RHYTHM_MISS,
      hold: 0,
      layer: LAYER_DISTANCE,
    }).flatMap(wentBack).length;
    // (33 before a worn song rested, #547 step 3; 34 before cells v0.30.0; 33 before the found parts, #540, #643, #644,
    // #646)
    // (36 before the radio walked its station's cells text, #832)
    expect([back, RHYTHM_HOLD]).toEqual([39, 0.02]);
  });

  it('plays no clave alone in any section, where 992 did before #428: a line of its own only layers on a drum bar', () => {
    expect(aloneByPreset(RUNS)).toEqual(
      Object.fromEntries(PROTOTYPE_PRESETS.map((p) => [p.name, 0])),
    );
  });

  // (349 before cells v0.24.0, whose seven new drum bars the drummer holds fill some of the space; 260 before v0.25.0,
  // whose aksak and twelve-eight drums fill more; 190 before v0.26.0, whose twelve-eight drums weigh 1, not 0.25,
  // yggi/cells#706, and fill more still; 152 before the station's mixes, #547 step 2, where a play holds its drum bar)
  it('misses in 107 sections, each past the distance of every rhythm that fits the meter, and none where none fits: Spooky drums fits every meter the walk reaches but 7/8 (cells v0.12.0), Ghost drums 7/8 (v0.15.0), and the Happy hardcore, Acid and Elektro drums every one (v0.23.0), and the drummer invents past them (E37)', () => {
    const missed = RUNS.reduce(
      (m, r) => ({ fit: m.fit + r.missed.fit, distance: m.distance + r.missed.distance }),
      { fit: 0, distance: 0 },
    );
    // (121 with the key and groove mixes alone, #547 step 2a)
    // (122 before a worn song rested, #547 step 3; 140 before cells v0.30.0; 135 before the found parts, #540, #643,
    // #644, #646; 125 before cells v0.37.0, where a style's name carries its area, cells decision 132)
    // (122 before the radio walked its station's cells text, #832)
    expect(missed).toEqual({ fit: 0, distance: 107 });
  });
});
