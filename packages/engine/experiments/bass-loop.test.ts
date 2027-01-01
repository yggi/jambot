import { beforeAll, describe, expect, it } from 'vitest';
import { BASS_REPOSITORY, LINE_BENCHES, lineRepository, readLine } from '../src/bass-lines.ts';
import { COMPOSER } from '../src/facet.ts';
import { EMPTY_LAYER, LAYER_CAP, layerBytes } from '../src/layer.ts';
import { BASSIST } from '../src/muse-line.ts';
import { PROTOTYPE_PRESETS } from '../src/style.ts';
import { asLines, heldRuns, kept, linesFiled, mostUsedLine, movement } from './bass-loop.ts';
import {
  LEARNING_HOURS,
  type RhythmRun,
  lockIn,
  mostUsedGroove,
  rhythmRuns,
} from './rhythm-radio.ts';

// E41 (#423): the bass in the loop, held at each preset at entropy 0, and on E38's walks at entropy 0.3.
// Played before the tests rather than as the file is imported, so the time is the file's, and run first (the
// engine's `hookTimeout`).
let HELD: ReturnType<typeof heldRuns> = [];
let LEARNED: RhythmRun[] = [];
let UNLEARNED: RhythmRun[] = [];
let LONG: RhythmRun[] = [];
let FILED: RhythmRun['lineFilings'][number][] = [];

/** The ask's and the warm-up's cost on this machine: each section's bass query, warmed, and each warm step, in ms. */
function cost() {
  const now = () => performance.now();
  const repository = lineRepository();
  const steps: number[] = [];
  const it = repository.warm!(LINE_BENCHES)[Symbol.iterator]();
  for (let at = now(); !it.next().done; at = now()) steps.push(now() - at);
  const asks: number[] = [];
  for (const preset of PROTOTYPE_PRESETS)
    for (const bench of LINE_BENCHES)
      for (let k = 0; k < 4; k++) {
        const at = now();
        repository.query({ ...preset.style, sync: preset.style.sync + k / 100 }, bench);
        asks.push(now() - at);
      }
  const sorted = (xs: number[]) => xs.toSorted((a, b) => a - b);
  return {
    steps: steps.length,
    longestStep: Math.max(...steps),
    askP95: sorted(asks)[Math.floor(asks.length * 0.95)]!,
    longestAsk: Math.max(...asks),
  };
}

beforeAll(() => {
  HELD = heldRuns(0);
  LEARNED = rhythmRuns(undefined, 1, undefined, EMPTY_LAYER, BASS_REPOSITORY);
  UNLEARNED = rhythmRuns(undefined, 1, undefined, undefined, BASS_REPOSITORY);
  LONG = rhythmRuns(undefined, LEARNING_HOURS, undefined, EMPTY_LAYER, BASS_REPOSITORY);
  FILED = LEARNED.flatMap((r) => r.lineFilings);
  if (process.env.E41_REPORT)
    console.log(
      JSON.stringify(
        {
          movement: movement(HELD),
          kept: kept(HELD),
          lines: PROTOTYPE_PRESETS.map((p) => [
            p.name,
            HELD.find((r) => r.main.preset === p.name)!.loop.lines[0],
          ]),
          mostUsed: mostUsedLine(LEARNED),
          lockIn: lockIn(asLines(UNLEARNED), asLines(LEARNED)),
          filed: [
            FILED.length,
            FILED.filter((f) => f.filing.source === BASSIST).length,
            FILED.filter((f) => f.filing.source === COMPOSER).length,
          ],
          misses: [
            LEARNED.reduce((n, r) => n + r.lines.filter((id) => id === '-').length, 0),
            UNLEARNED.reduce((n, r) => n + r.lines.filter((id) => id === '-').length, 0),
          ],
          bytes: Math.max(...LONG.map((r) => layerBytes(r.learning!.layer))),
          dropped: LONG.reduce((n, r) => n + r.learning!.dropped, 0),
          groove: mostUsedGroove(LONG),
          cost: cost(),
        },
        null,
        1,
      ),
    );
});

describe('the bass held at each preset, at entropy 0 (E41, #423)', () => {
  it('plays each preset’s seed line every section, and every drum note main plays', () => {
    expect(HELD).toHaveLength(16);
    for (const { main, loop } of HELD) {
      expect(new Set(loop.lines).size, loop.preset).toBe(1);
      expect(loop.drums, loop.preset).toEqual(main.drums);
    }
  });

  it('moves the bass where it falls, what it plays and how many notes a bar, as its line writes them (#656): the share of its notes on a step main’s plays, and of the same note there', () => {
    const moved = movement(HELD);
    // (the notes a bar of each preset's first groove or chorus, without the lines and with them: as many at every preset
    // and section type before a found line played whole, #656, when the bass kept its own count)
    expect(
      Object.fromEntries(
        PROTOTYPE_PRESETS.map(({ name }) => {
          const played = Object.entries(moved[name]!);
          const [, m] = played.find(([type]) => type === 'groove' || type === 'chorus')!;
          return [name, [m.before, m.after]];
        }),
      ),
    ).toEqual({
      'Synth-pop': [3.94, 2],
      Techno: [4.31, 4],
      'Deep house': [2.94, 2],
      Ambient: [2.41, 2],
      'Lo-fi hip hop': [2.59, 8],
      Funk: [3.47, 8],
      'Bossa nova': [3.5, 8],
      'Swing jazz': [4, 4],
    });
    // (before #655's song forms: Synth-pop 0.794 and 0.775, Techno 0.812 and 0.625, Deep house 0.809 and 0.787, Ambient
    // 0.876 and 0.876, Lo-fi hip hop 0.575 and 0.565, Funk 0.68 and 0.567, Bossa nova 0.595 and 0.507, Swing jazz 1 and
    // 0.293)
    // ({ 'Synth-pop': { onsets: 0.781, notes: 0.781 }, Techno: { onsets: 0.859, notes: 0.676 }, 'Deep house': { onsets: 0.828, notes: 0.828 }, Ambient: { onsets: 0.946, notes: 0.946 }, 'Lo-fi hip hop': { onsets: 0.64, notes: 0.64 }, Funk: { onsets: 0.667, notes: 0.601 }, 'Bossa nova': { onsets: 0.595, notes: 0.51 }, 'Swing jazz': { onsets: 1, notes: 0.258 }, } before a contrast with only A's on offer played A's, the owner's ruling of 2026-12-20)
    expect(kept(HELD)).toEqual({
      // (before a found line played whole, #656, as onsets and notes: Synth-pop 0.781 and 0.781, Techno 0.859 and 0.676,
      // Deep house 0.828 and 0.828, Ambient 0.946 and 0.946, Lo-fi hip hop 0.64 and 0.64, Funk 0.667 and 0.601, Bossa nova
      // 0.599 and 0.514, Swing jazz 1 and 0.246)
      'Synth-pop': { onsets: 0.625, notes: 0.445 },
      Techno: { onsets: 0.805, notes: 0.09 },
      'Deep house': { onsets: 0.679, notes: 0.518 },
      Ambient: { onsets: 0.786, notes: 0.571 },
      'Lo-fi hip hop': { onsets: 0.37, notes: 0.18 },
      Funk: { onsets: 0.459, notes: 0.277 },
      'Bossa nova': { onsets: 0.363, notes: 0.154 },
      'Swing jazz': { onsets: 1, notes: 0.289 },
    });
  });
});

describe('the bass on the radio’s walk, learning (E41, #423)', () => {
  it('plays its run’s most used line in under 60 % of a run’s sections, over 40 runs of an hour at entropy 0.3', () => {
    expect(LEARNED).toHaveLength(40);
    const { sections, mostUsed, share } = mostUsedLine(LEARNED);
    // (8,459 and 3,852 before cells v0.24.0, whose meters and lines are placed at its new styles' points too; 8,408 and
    // 3,753 before 2/4 and 2/2 were among the band's meters, #652, where 250 sections now play 2/4, which lasts half a
    // 4/4, and none plays 2/2; 3,818 before the walk rule retired on top of cells v0.25.1, #650, which leaves March its
    // oom-pah and Sea shanty its quarter bass)
    // (3,763 before the station's mixes, #547 step 2, whose plays hold their version's bass line)
    // (3,558 with the key and groove mixes alone, step 2a; 3,618 before a worn song rested, step 3; 3,506 before
    // cells v0.30.0, whose jazz song form plays its solos hotter and without the pad, Salsa's `son_montuno` and Ambient straight;
    // 3,497 before cells v0.31.0, whose Pop's parts and progressions the walk finds, yggi/cells#947, #764)
    // (3,501 before the found parts, #540, #643, #644, #646)
    // (3,019 before cells v0.37.0, where a style's name carries its area, yggi/cells decision 132)
    // (8,533 and 2,996 before the radio walked the station's text, #832)
    // (3,279 before cells v0.40.0, where an area's edge is blended over a reach, yggi/cells decision 145)
    // (3,305 before cells v0.41.0, where what a layer learns of an area keeps its reach, yggi/cells#1276)
    expect([sections, mostUsed]).toEqual([8592, 3293]);
    expect(share).toBeLessThan(0.6);
  });

  it('moves the share of sections among a run’s 3 most used lines within 5 points, with twice its error (cells decision 048)', () => {
    const { added, error } = lockIn(asLines(UNLEARNED), asLines(LEARNED));
    // (−7.10 and 1.39 before cells v0.24.0; −7.65 and 1.31 before 2/4 and 2/2 were among the band's meters, #652; −7.66 and 1.32 before the walk rule retired on top of
    // cells v0.25.1, #650; −8.25 and 1.48 before the station's mixes, #547 step 2)
    // (−11.29 and 1.36 with the key and groove mixes alone, step 2a; −10.49 and 1.21 before a worn song rested, step 3;
    // −11.27 and 1.36 before cells v0.30.0; −11.20 and 1.32 before cells v0.31.0)
    // (−11.09 and 1.28 before the found parts, #540, #643, #644, #646)
    // (−19.48 and 1.44 before cells v0.37.0, where a style's name carries its area, yggi/cells decision 132)
    // (−19.66 and 1.48 before the radio walked the station's text, #832)
    // (−19.00 and 1.56 before cells v0.40.0, where an area's edge is blended over a reach, yggi/cells decision 145)
    // (−18.46 and 1.47 before cells v0.41.0, where what a layer learns of an area keeps its reach, yggi/cells#1276)
    expect([added.toFixed(2), error.toFixed(2)]).toEqual(['-18.62', '1.45']);
    expect(added + 2 * error).toBeLessThanOrEqual(5);
  });

  it('files the bass’s own lines on a miss and the composer’s variations, each reading back as filed', () => {
    const by = (source: string) => FILED.filter((f) => f.filing.source === source).length;
    // (100, 5 and 95 before cells v0.24.0, whose new bass lines leave the bass no miss; 103 the composer's before 2/4
    // and 2/2 were among the band's meters, #652; 102 before the walk rule retired on top of cells v0.25.1, #650)
    // (108 before the station's mixes, #547 step 2)
    // (104 with the key and groove mixes alone, step 2a; 101 before a worn song rested, step 3)
    // (100 before the found parts, #540, #643, #644, #646)
    // (103 before the radio walked the station's text, #832)
    // (98 before cells v0.40.0, where an area's edge is blended over a reach, yggi/cells decision 145)
    // (101 before cells v0.41.0, where what a layer learns of an area keeps its reach, yggi/cells#1276)
    expect([FILED.length, by(BASSIST), by(COMPOSER)]).toEqual([100, 0, 100]);
    for (const run of LEARNED)
      for (const { id } of run.lineFilings.filter((f) => !f.held))
        expect(linesFiled(run.learning!.layer).map((f) => f.fragment.id)).toContain(id);
    for (const { filing, id } of FILED.filter((f) => !f.held)) {
      const layer = LEARNED.find((r) => r.lineFilings.some((f) => f.id === id))!.learning!.layer;
      const text = layer.filed.find((f) => f.fragment.id === id)!.fragment.text;
      expect(readLine(text, filing.bench.meter)!.notes, id).toEqual(
        [...filing.notes].sort((a, b) => a.step - b.step),
      );
    }
  });

  it(`keeps a layer under its cap of ${LAYER_CAP.toLocaleString('en')} bytes over 3 hours with the drums and the bass filing, the cap dropping nothing`, () => {
    const bytes = Math.max(...LONG.map((r) => layerBytes(r.learning!.layer)));
    // (15,995 and 9 times before cells v0.24.0; 15,929 and twice before cells v0.23.0, whose walk files more grooves;
    // 15,925 and once before cells v0.21.0, whose bass lines and progressions are filed with their signature, #562;
    // 15,959 and 8 times before the layer kept the composer's groove variations by reference, #553; 15,802 before the walk
    // rule retired on top of cells v0.25.1 and #553, #650; 15,115 before the ostinato on top of cells v0.25.1, #651)
    // (15,148 before cells v0.26.0's twelve-eight drums, yggi/cells#706; 14,008 before #655's song forms)
    // (13,875 before the station's mixes, #547 step 2)
    // (13,673 with the key and groove mixes alone, step 2a; 13,606 before a worn song rested, step 3; 13,379 before cells
    // v0.30.0, whose meters' ids are shorter, `funk_meter` for `meter(swing=16n:.6)`; 12,809 before cells v0.31.0, whose
    // Pop's parts and seed progressions the walk finds, yggi/cells#947, #764)
    // (12,975 before the found parts, #540, #643, #644, #646)
    // (12,755 before cells v0.37.0, where a style's name carries its area, yggi/cells decision 132)
    // (12,758 before cells v0.37.2's Trip-hop drums, yggi/cells#774)
    // (13,802 before the radio walked the station's text, #832)
    // (14,642 before cells v0.40.0, where an area's edge is blended over a reach, yggi/cells decision 145)
    expect(bytes).toBe(13326);
    expect(bytes).toBeLessThan(LAYER_CAP);
    expect(LONG.reduce((n, r) => n + r.learning!.dropped, 0)).toBe(0);
  });

  // (E39's measure has no sections since cells v0.15.0, no meter the walk reaches being one no seed rhythm fits; at
  // v0.14.0 the bass left it where it was, 147 of 274 sections, within 1 point)
  it('leaves E39’s measure as E39 finds it: no meter no seed rhythm fits', () => {
    const { sections, mostUsed } = mostUsedGroove(LONG);
    expect([sections, mostUsed]).toEqual([0, 0]);
  });
});
