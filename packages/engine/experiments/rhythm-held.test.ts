import { beforeAll, describe, expect, it } from 'vitest';
import { LAYER_CAP, layerBytes } from '../src/layer.ts';
import { PROTOTYPE_PRESETS } from '../src/style.ts';
import { COMPOSER } from '../src/facet.ts';
import {
  type RhythmRun,
  aloneByPreset,
  claveLost,
  drumDistance,
  drumOverlap,
  heldRuns,
  mostUsedRhythm,
} from './rhythm-radio.ts';
import { wordOf } from '@yggi/cells/repository';

// E40 (#414): E37's runs with each preset held at entropy 0.3, an hour a run: the band as `main` plays it (no layer:
// with a seed rhythm found, nothing is filed and nothing climbs, so a held preset plays its drum bar every section),
// and the band learning, where a seed rhythm climbs the novelty ladder as a groove filed does.
// Played before the tests rather than as the file is imported, so the time is the file's, and run first (the
// engine's `hookTimeout`).
/** The sections a drum bar came back with another clave than one it had borrowed (`claveLost`). */
const BORROWED = 0;
let MAIN: RhythmRun[] = [];
let CLIMBING: RhythmRun[] = [];
beforeAll(() => {
  MAIN = heldRuns(false);
  CLIMBING = heldRuns(true);
  if (process.env.E37_REPORT)
    console.log({
      mostUsed: [mostUsedRhythm(MAIN), mostUsedRhythm(CLIMBING)],
      alone: aloneByPreset(CLIMBING),
      claveLost: claveLost(CLIMBING),
      distance: drumDistance(CLIMBING, MAIN),
      overlap: drumOverlap(CLIMBING, MAIN),
      bytes: Math.max(...CLIMBING.map((r) => layerBytes(r.learning!.layer))),
    });
});

describe('a seed rhythm climbs the novelty ladder while a preset is held (E40, #414)', () => {
  it('plays the run’s most used rhythm in 40 % of 8,450 sections, under 60 %, where main plays the preset’s drum bar in 93 %, its groove mixes and new songs the next nearest', () => {
    expect(CLIMBING).toHaveLength(40);
    // (in every one before the station's mixes, #547 step 2: a groove mix of a song plays the next nearest drum bar;
    // 7,528 with the key and groove mixes alone, step 2a; 7,873 before a worn song rested, step 3)
    expect(mostUsedRhythm(MAIN)).toEqual({
      sections: 8450,
      mostUsed: 7887,
      share: 7887 / 8450,
    });
    const { sections, mostUsed, share } = mostUsedRhythm(CLIMBING);
    // (3,944 before #651 held Salsa drums, which Funk's runs turn to once tired of their own; 3,969 before cells v0.29.0,
    // whose breathing drums the drummer holds and whose three accented grooves it reads with their levels, yggi/cells#799
    // and #890; 3,975 before the station's mixes, #547 step 2)
    // (3,534 before a worn song rested, step 3; 3,577, 42 %, before the found parts; 3,369 before cells v0.37.0, where a
    // style's name carries its area, cells decision 132)
    expect([sections, mostUsed]).toEqual([8450, 3362]);
    expect(share).toBeLessThan(0.6);
  });

  it('plays no clave alone in any section: a line of its own only layers on a drum bar (#428; on main at 9e26a40, 95 sections an hour at Funk, 120 at Bossa nova)', () => {
    expect(aloneByPreset(CLIMBING)).toEqual(
      Object.fromEntries(PROTOTYPE_PRESETS.map((p) => [p.name, 0])),
    );
  });

  it('plays each preset’s own drum bar for 10 sections where it opens on it, then the composer’s variation of it, filed in the layer as varying it; two runs open on another on offer (#540)', () => {
    const ownOf = (run: RhythmRun) => wordOf(`${run.preset} drums`);
    // (the offer draws among the drum bars as near as the preset's own: Synth-pop's lies a tenth from Deep house's)
    expect(
      CLIMBING.filter((run) => run.kept[0] !== ownOf(run)).map((r) => [
        r.preset,
        r.seed,
        r.kept[0],
      ]),
    ).toEqual([
      ['Deep house', 12, 'synth_pop_drums'],
      ['Deep house', 15, 'synth_pop_drums'],
    ]);
    for (const run of CLIMBING.filter((run) => run.kept[0] === ownOf(run))) {
      const own = ownOf(run);
      expect(run.kept.slice(0, 10), `${run.preset} ${run.seed}`).toEqual(
        Array.from({ length: 10 }, () => own),
      );
      const varied = run.kept[10]!;
      const filed = run.learning!.layer.filed.find((f) => f.fragment.id === varied)!;
      expect([filed.meta.source, filed.meta.varies], `${run.preset} ${run.seed}`).toEqual([
        COMPOSER,
        own,
      ]);
      // and the drum bar, varied or not, leaves after 20 sections, and may return once its boredom has faded, 20 more
      const family = (id: string) => id === own || id === varied;
      expect(run.kept.slice(20, 40).some(family), `${run.preset} ${run.seed}`).toBe(false);
      expect(run.kept.slice(40).some(family), `${run.preset} ${run.seed}`).toBe(true);
    }
  });

  it('brings a drum bar back with its own clave, the one first chosen with it, and lends it to no groove of the drummer’s (#430; on main at 09ec1be, 100 sections lost their own)', () => {
    // Funk's variation returns with the rumba clave in each of its 5 runs. Before #651 held Salsa drums, Funk's tired
    // runs had no drum bar near, the drummer invented, and its variation, which the rumba clave layered on at one section
    // while Funk's lineage had faded, returned without it, 20 sections a run (100 lent); now those sections play Salsa
    // drums, which plays its own clave, and the drummer invents nothing there to lend it to
    // (a drum bar plays with its own clave while it is in reach and not rejected, #430: without that, with several drum
    // bars on offer at Bossa nova, #540, its seed 35's swing_jazz_drums came back without its own in 7 sections, the
    // composer's memory pulling the other Bossa nova clave nearer; a clave borrowed from another drum bar isn't the
    // borrower's, so a borrower that comes back takes whichever is free, BORROWED below)
    expect(claveLost(MAIN)).toEqual({ lost: 0, lent: 0, borrowed: 0 });
    expect(claveLost(CLIMBING)).toEqual({ lost: 0, lent: 0, borrowed: BORROWED });
  });

  // (the roles the drummer writes of its own, `OWN_ROLES`: Salsa drums' ostinato, which Funk's runs play once tired,
  // plays as written, #651; Funk 0.03 before, where the drummer's own groove played past the drum bar; Deep house 0.01,
  // Bossa nova 0.02 and Swing jazz 0.05 before #655's song forms; Bossa nova 0.02 before cells v0.29.0; Lo-fi hip hop
  // 0.01 before the station's mixes, #547 step 2; Bossa nova 0.01 and Swing jazz 0.01 before the found parts, #540, #643,
  // #644, #646)
  // (0 at every preset before a found drum bar played whole, #656, when the drummer counted its hits alike whichever it
  // found)
  it('moves the drummer’s hits a role by section type by 0.16 to 6.32 from main’s: a drum bar says how many it plays (#656), and the run climbs past the preset’s own', () => {
    expect(drumDistance(CLIMBING, MAIN)).toEqual({
      'Synth-pop': 1.4,
      Techno: 6.32,
      'Deep house': 0.16,
      Ambient: 1.46,
      'Lo-fi hip hop': 2.39,
      Funk: 3.81,
      'Bossa nova': 2.93,
      'Swing jazz': 1.87,
    });
  });

  // (since cells v0.23.0 the next nearest drum bar is Electro swing drums at Lo-fi hip hop and Bossa nova, on sync harm
  // bite mood, and Acid drums at Techno, where the drummer invented, until cells v0.24.0's March drums, nearer: each
  // plays the drums further from main's; Techno 59 % with Acid drums; Lo-fi hip hop 67 % before cells v0.27.1; Ambient 90 %,
  // Lo-fi hip hop 66 % and Bossa nova 63 % before cells v0.29.0; 65 % to 95 % before #655's song forms: Synth-pop
  // 0.92, Techno 0.82, Deep house 0.95, Ambient 0.89, Lo-fi hip hop 0.67, Funk 0.74, Bossa nova 0.65, Swing jazz 0.78;
  // before the station's mixes, #547 step 2, which hold a song's drum bar through its play: Synth-pop 0.87, Techno 0.79,
  // Ambient 0.89, Bossa nova 0.62, Swing jazz 0.74; with the key and groove mixes alone, step 2a: Lo-fi hip hop 0.65,
  // Funk 0.72, Bossa nova 0.63, Swing jazz 0.78; before a worn song rested, step 3: Techno 0.82, Ambient 0.9, Swing
  // jazz 0.77; before the found parts, #540, #643, #644, #646: Synth-pop 0.88, Techno 0.82, Deep house 0.92, Lo-fi hip
  // hop 0.66, Funk 0.71, Bossa nova 0.62, Swing jazz 0.78)
  it('keeps 57 % to 95 % of the drummer’s hits where main plays them, bar beside bar, against all of them on main', () => {
    expect(drumOverlap(MAIN, MAIN)).toEqual(
      Object.fromEntries(PROTOTYPE_PRESETS.map((p) => [p.name, 1])),
    );
    // (Techno 0.81 before cells v0.30.0; Deep house 0.86 before cells v0.37.0, where a style's name carries its area,
    // cells decision 132, and the 89 % at the top Ambient's; Swing jazz 0.75 before a ghost kept to the 8ths under swung
    // 8ths, #345)
    // (0.83, 0.76, 0.92, 0.89, 0.74, 0.72, 0.76 and 0.75 before a found drum bar played whole, #656)
    expect(drumOverlap(CLIMBING, MAIN)).toEqual({
      'Synth-pop': 0.73,
      Techno: 0.57,
      'Deep house': 0.84,
      Ambient: 0.74,
      'Lo-fi hip hop': 0.6,
      Funk: 0.95,
      'Bossa nova': 0.77,
      'Swing jazz': 0.62,
    });
  });

  // (3,682 bytes before cells v0.24.0, whose grooves' lines write their roles, `role=kick`, and whose March drums Techno
  // turns to)
  it(`keeps a layer of at most 2,194 bytes after an hour, each variation naming its operator (by, #442), under its cap of ${LAYER_CAP.toLocaleString('en')}`, () => {
    // (3,860 before the layer kept the composer's groove variations by reference, as a host keeps it, #553; 2,577
    // before the ostinato on top of cells v0.25.1, #651, where Funk's drummer no longer files its own once tired of Funk's, which now plays Salsa drums; 1,954 before #655's song forms; 1,866 before cells v0.27.1; 1,867 before cells v0.29.0; 1,869 before the station's mixes, #547 step 2, whose groove mixes leave a song's drum bar for the next nearest, which the composer varies in turn)
    // (2,086 with the key and groove mixes alone, step 2a; 1,865 before cells v0.30.0, whose meters' ids are shorter;
    // 1,847 before the found parts, #540, #643, #644, #646)
    expect(Math.max(...CLIMBING.map((r) => layerBytes(r.learning!.layer)))).toBe(2194);
    // (3 grooves filed at most before cells v0.29.0, and 2 before the found parts, #540, #643, #644, #646)
    expect(Math.max(...CLIMBING.map((r) => r.learning!.layer.filed.length))).toBe(3);
  });
});
