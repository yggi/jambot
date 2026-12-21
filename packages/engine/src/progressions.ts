/**
 * Cells' harmonies, as the composer asks them (#425): cells'
 * `HARMONY_FRAGMENTS` (v0.9.0: the vamps of `themes.ts` as five seed
 * fragments, yggi/cells#219), and the progressions the Muse files
 * (`muse-harmony.ts`), ranked by cells' own `query` on the facet `harmony`
 * (the loop's repository, `line-repository.ts`), and each read by cells'
 * compiler into the chord slots a theme plays (`readProgression`).
 *
 * A progression is eight bars of triads over the key, `&harm over=&key
 * step=1m%8`, as cells' seeds write them: each bar a stack on a degree
 * of the key, `[d,d+2,d+4]`, or two, a bar's halves, `[[0,2,4] [3,5,7]]`; a
 * run of one chord as `!n`, so a vamp the Muse hears is stated as the seed
 * that plays it, and filing it adds to the seed (identity). It is read on a
 * workbench of the meter and a key nothing reads but its hole
 * (`harmonyBench`): any key serves, since what is read is a degree.
 *
 * A progression is varied as a line of slots (#761, cells decision 052
 * points 8 to 11): bored with one, the composer takes one variation by
 * cells' operators on a progression (`PROGRESSION_OPERATORS`), its cadence
 * (each fourth bar) kept as cells' mask keeps it, and plays it in its place
 * (`novelty.ts`, `facet.ts`).
 */

import { METERS, type Meter, type MeterName } from '@jambot/theory';
import { flatten } from '@yggi/cells/inspect';
import { codeShifts } from '@yggi/cells';
import { HARMONY_OPERATORS, type Operator, tapWhole } from '@yggi/cells/edit';
import type { Fragment } from '@yggi/cells/repository';
import { HARMONY_FRAGMENTS } from './library.ts';
import { SECTION_BARS } from './form.ts';
import {
  HARMONY_FACET,
  type HarmonyRead,
  type HarmonyRepository,
  type HarmonySlot,
  SLOT_BAR,
  themeOf,
} from './harmony-query.ts';
import { lineRepositoryOf, nameOf } from './line-repository.ts';
import { compileTaken, takenOn } from './taken.ts';
import {
  type StackTone,
  type Theme,
  type ThemeEnv,
  VAMP_HARM,
  VAMP_WIDE,
  vampIndex,
} from './themes.ts';

/** The workbench a progression is read on: the meter, and a key, so its hole is filled. */
export const harmonyBench = (name: MeterName): string =>
  [`&bar meter("${name}") step=120bpm`, '&key scale(ionian, C)'].join('\n');

/**
 * Cells' operators on a progression, in its order: cells' own list (`HARMONY_OPERATORS`, yggi/cells#1016: rotate and
 * reverse each phrase, a chord moved a third, a secondary dominant on a slot's half, two chords swapped, one
 * substituted), then `shift`, one moved by degrees, which cells' list leaves to a frontend to name beside it. `split` is
 * `dominant` at this scale (yggi/cells#924): each of its variations plays one `dominant` gives before it, so cells gives
 * none.
 */
export const PROGRESSION_OPERATORS: readonly Operator[] = [...HARMONY_OPERATORS, 'shift'];

/** The half of a bar a slot starts on: step 8 of `SLOT_BAR`. */
const HALF = SLOT_BAR / 2;

/** A tone of a stack as cells writes it: its degree, then its accidental (`6#`, `1b`). */
const toneText = ({ degree, alter }: StackTone) =>
  `${degree}${(alter < 0 ? 'b' : '#').repeat(Math.abs(alter))}`;

/** A slot's chord as cells writes a stack: the stack written there, else the triad on its degree. */
const stackOf = ({ degree, stack }: HarmonySlot) =>
  `[${(stack ?? [0, 2, 4].map((k) => ({ degree: degree + k, alter: 0 }))).map(toneText).join(',')}]`;

/** The tones a stack may hold where it is written as it is (#539): 3 to 5, each moved a semitone at most. */
const STACK_TONES = [3, 4, 5];
const MOST_ALTER = 1;

/**
 * A section's progression as cells text, open on its meter and its key: a
 * template, as a seed progression is, its signature `&harm from &key` (the
 * key its main parameter, yggi/cells decision 065), so a progression heard
 * is known as the seed it plays (#562); a bar a step (`1m`), each its slot's stack as written or the triad on its
 * degree, or its two halves'
 * where it has a slot on its half, runs of a bar written `!n`. It reads
 * back as the slots it was stated from (`readProgression`, the round trip).
 */
export function progressionText(notes: readonly HarmonySlot[]): string {
  // (a section's eight bars, or a lap of its own that its notes span, as the twelve-bar's 12, #761)
  const lap = Math.max(SECTION_BARS, ...notes.map((n) => Math.floor(n.step / SLOT_BAR) + 1));
  const bars = Array.from({ length: lap }, (_, b) => {
    const here = notes.filter((n) => Math.floor(n.step / SLOT_BAR) === b);
    const at = (step: number) => here.find((n) => n.step % SLOT_BAR === step);
    const first = stackOf(at(0)!);
    const half = at(HALF);
    return half && stackOf(half) !== first ? `[${first} ${stackOf(half)}]` : first;
  });
  const runs: string[] = [];
  for (let b = 0; b < bars.length;) {
    let n = 1;
    while (b + n < bars.length && bars[b + n] === bars[b]) n++;
    runs.push(n > 1 ? `${bars[b]}!${n}` : bars[b]!);
    b += n;
  }
  return `&harm from &key\n&harm over=&key step=1m%${lap} ${runs.join(' ')}`;
}

/**
 * A progression's slots under a meter: each stack's onset, in bars from its
 * start (a bar's start or its half), and the degree its triad stands on,
 * from cells' flattening of `&harm`. Null where the meter has no name in
 * cells, the text doesn't compile on the workbench, its lap is neither whole bars
 * nor fills a section's bars a whole number of times (a lap of 2 or 4 bars is read
 * again to the section's end, as the cell plays it; one of 12 is read as its 12, #761), a stack is neither the triad on a degree of the key nor 3
 * to 5 tones on distinct degrees, each moved a semitone at most (one read
 * as written, #539; a fifth tone is a ninth, `chords.ts`), one starts off a bar's start
 * or half, or a bar starts with none.
 */
export function readProgression(text: string, meter: Meter): HarmonyRead | null {
  const name = nameOf(meter);
  if (!name) return null;
  // (a seed progression, a template, taken as `&harm` over the bench's key, its main argument, #562)
  const result = compileTaken(takenOn(text, harmonyBench(name), { head: '&harm', main: '&key' }));
  if (!result.ok) return null;
  const cell = result.cells.get('harm');
  if (!cell?.step) return null;
  const cellMeter = result.cells.get(cell.step.driver)?.meter ?? null;
  const whole = tapWhole(cell.step.tap, cellMeter);
  if (whole === null || !cellMeter) return null;
  const barWhole = cellMeter.pulses / cellMeter.unit;
  const lap = (cell.steps * whole) / barWhole;
  // (a lap that fills a section a whole number of times is read again to its end, as the cell plays it; another of whole
  // bars is read as its own, and a section that plays it lasts whole laps of it, #761, #777)
  const fills = SECTION_BARS / lap;
  const filled = Math.abs(fills - Math.round(fills)) < 1e-9;
  if (!filled && Math.abs(lap - Math.round(lap)) > 1e-9) return null;
  const laps = filled ? Math.round(fills) : 1;
  const bars = filled ? SECTION_BARS : Math.round(lap);
  const stacks = new Map<number, StackTone[]>();
  for (const e of flatten(result, 'harm', codeShifts(result))) {
    if (e.table !== 'key' || e.via || e.tableShift !== 0 || (e.transpose ?? 0) !== 0) return null;
    if (Math.abs(e.alter) > MOST_ALTER) return null;
    const at = (e.step * whole) / barWhole;
    const step = Math.round(at * SLOT_BAR);
    if (Math.abs(at * SLOT_BAR - step) > 1e-6 || step % HALF !== 0) return null;
    if (step < 0 || step >= lap * SLOT_BAR) return null;
    for (let k = 0; k < laps; k++) {
      const again = step + Math.round(k * lap * SLOT_BAR);
      stacks.set(again, [...(stacks.get(again) ?? []), { degree: e.value, alter: e.alter }]);
    }
  }
  const notes: HarmonySlot[] = [];
  for (const [step, written] of [...stacks].sort(([a], [b]) => a - b)) {
    const tones = written.sort((a, b) => a.degree - b.degree || a.alter - b.alter);
    if (tones.some((t, i) => i > 0 && t.degree === tones[i - 1]!.degree)) return null;
    const root = tones[0]!.degree;
    const degree = ((root % 7) + 7) % 7;
    const triad = tones.map(toneText).join(' ') === `${root} ${root + 2} ${root + 4}`;
    if (triad) notes.push({ step, degree });
    else if (STACK_TONES.includes(tones.length)) notes.push({ step, degree, stack: tones });
    else return null;
  }
  for (let b = 0; b < bars; b++) if (!notes.some((n) => n.step === b * SLOT_BAR)) return null;
  // (a bar's half that repeats its start is the same chord: one slot, as a theme writes it)
  const kept = notes.filter(
    (n) =>
      n.step % SLOT_BAR === 0 ||
      stackOf(notes.find((m) => m.step === n.step - HALF)!) !== stackOf(n),
  );
  return { bars, notes: kept };
}

/**
 * A section's progression stated as the seed that reads as it, in the seed's own words, else as `progressionText`
 * writes it: a seed of a shorter lap read again (`[0,2,4] [5,7,9] [2,4,6] [6,8,10]` at `step=1m%4`) and one whose held
 * chords are written out (Korobeiniki's changes, `[0,2,4] [0,2,4]` at `step=1m%8`, which cells' `sameText` keeps apart
 * from `[0,2,4]!2` in a cell with a lap (`%`), yggi/cells#710) are each known as that seed, by what they play.
 * A progression reads the same in every named meter, so 4/4's reading is the key.
 */
export function seedTextOf(
  fragments: readonly Fragment[],
  read: (text: string, meter: Meter) => HarmonyRead | null = readProgression,
): (notes: readonly HarmonySlot[]) => string {
  let seeds: Map<string, string> | undefined;
  return (notes) => {
    seeds ??= new Map(
      fragments.flatMap((f): [string, string][] => {
        const heard = read(f.text, METERS['4/4']);
        return heard ? [[JSON.stringify(heard.notes), f.text.trim()]] : [];
      }),
    );
    return seeds.get(JSON.stringify(notes)) ?? progressionText(notes);
  };
}

/** A repository of progressions, ranked by cells' query on the facet `harmony` and read by `read` (cells', unless a test counts them). */
export function harmonyRepository(
  fragments: readonly Fragment[] = HARMONY_FRAGMENTS,
  read: (text: string, meter: Meter) => HarmonyRead | null = readProgression,
): HarmonyRepository {
  const stated = seedTextOf(fragments, read);
  return lineRepositoryOf<HarmonySlot>({
    facet: HARMONY_FACET,
    fragments,
    read,
    text: (notes) => stated(notes),
    bars: SECTION_BARS,
    vary: (name) => ({ workbench: harmonyBench(name), operators: PROGRESSION_OPERATORS }),
    slotted: true,
    barSteps: () => SLOT_BAR,
  });
}

/** A section's progression as cells' seed that plays it, else as `progressionText` writes it (`seedTextOf`). */
export const statedProgression = seedTextOf(HARMONY_FRAGMENTS);

/** Cells' harmonies, and the progressions the layer files, as the composer asks them. */
export const HARMONY_REPOSITORY: HarmonyRepository = harmonyRepository();

/** A number as a `progression` argument: as JavaScript writes it, but in full where it writes an exponent (under 1e-6), which cells reads as no number. */
const argument = (x: number): string => (String(x).includes('e') ? x.toFixed(20) : String(x));

/** The progressions cells' generator wrote, by its call, the last `GENERATED` (a section's theme is asked again as it plays). */
const GENERATED = 512;
const generated = new Map<string, HarmonyRead>();

/**
 * The theme a section plays on a miss (#425): cells' `progression` (yggi/cells#1217, decision 144), the harmony facet's
 * default generator, called with the section's mode, kind, harmony, entropy, seed and index, and moved off the A theme's
 * vamp (`avoid`) where it plays one in the same mode. It is Jambot's tables lifted into cells draw for draw, so it lays
 * what they laid (cells' `fixtures/jambot-themes.txt`); a vamp knows its place among the mode's (`VAMPS`) by its chords.
 */
export function buildTheme({ seed, index, kind, key, harm, entropy, a }: ThemeEnv): Theme {
  const { mode } = key;
  const avoid = a?.mode === mode && a.vamp !== null ? a.vamp : -1;
  const call =
    `&harm from progression(mode=${mode}, kind=${kind.toLowerCase()}, harmony=${argument(harm)}, ` +
    `entropy=${argument(entropy)}, seed=${seed >>> 0}, section=${index}, avoid=${avoid}) &key`;
  let read = generated.get(call);
  if (!read) {
    const got = readProgression(call, METERS['4/4']);
    if (!got) throw new Error(`cells' progression wrote nothing the band reads: ${call}`);
    read = got;
    generated.set(call, read);
    if (generated.size > GENERATED) generated.delete(generated.keys().next().value!);
  }
  const theme = themeOf(read, { kind, index, mode, harm });
  if (harm >= VAMP_HARM) return theme;
  // (a vamp of two bars a chord reads as no vamp, `vampOf`: its chords are its first bar's and the one `vampBars` lays next)
  const first = theme.bars[0]![0]!.degree;
  const next = theme.bars[harm < VAMP_WIDE ? 4 : 2]![0]!.degree;
  const place = vampIndex(mode, first === next ? [first] : [first, next]);
  return { ...theme, vamp: place === -1 ? null : place };
}
