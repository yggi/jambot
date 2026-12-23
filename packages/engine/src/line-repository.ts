/**
 * A repository of pitched lines as the composer asks it (#423, #424): one
 * for every band member whose fragments are lines of notes, the bass's
 * (`bass-lines.ts`) and the lead's (`lead-lines.ts`). A member's kind says
 * only its facet, its seed fragments, how a text reads into its notes under
 * a meter, how its notes are stated as text, and which of cells' operators
 * vary it on what workbench; the rest is this module's, once: cells' query
 * on the facet, the learned layer's uses and filings, the reads and
 * variations kept for the repository's life, and the warming a host does
 * ahead, a step at a time.
 *
 * A line filed keeps its read, the round trip (what is stated from notes
 * reads back as them), so the section that takes it compiles nothing.
 */

import { METERS, type Meter, type MeterName, stepsOf } from '@jambot/theory';
import { type VaryOptions, type Variation, drawn, variations } from '@yggi/cells/edit';
import {
  type Fragment,
  createRepository,
  fileFragment,
  useFragments,
} from '@yggi/cells/repository';
import { isLibraryFragment } from '@yggi/cells/library';
import { sameMeter } from './events.ts';
import { type Ask, type FacetRepository, askOptions, originMeta } from './facet.ts';
import { type LearnedLayer, cappedLayer, stillHeld } from './layer.ts';
import type { StylePoint } from './meter-query.ts';
import { instrumentsFor } from './instruments.ts';

/** A line read under a meter: its notes over its lap, and the bars the lap holds. */
export interface LinesRead<N> {
  readonly bars: number;
  readonly notes: readonly N[];
}

/** What a member's lines are: everything about them that isn't the loop's. */
export interface LineKind<N extends { readonly step: number }> {
  /** The facet its lines are associated as. */
  readonly facet: string;
  /** Its seed lines, cells'. */
  readonly fragments: readonly Fragment[];
  /** A line's text read under a meter, played straight, or null where it can't be read there. */
  readonly read: (text: string, meter: Meter) => LinesRead<N> | null;
  /** A bar's notes as a line's text, open on its meter: it reads back as them (the round trip). */
  readonly text: (notes: readonly N[], steps: number) => string;
  /** How cells varies a line under a named meter: its workbench and operators; none where cells has no operators for it, and the composer varies none. */
  readonly vary?: ((name: MeterName) => VaryOptions) | undefined;
  /** The bars a line filed holds, which its text states and reads back as: one where none is said. */
  readonly bars?: number | undefined;
  /** Whether the composer varies a line of this text: every one where none is said. */
  readonly varies?: ((text: string) => boolean) | undefined;
  /** Whether its lines are lines of slots, varied at any lap (`FacetRepository.slotted`): a progression's. */
  readonly slotted?: boolean | undefined;
  /** The steps a bar of its notes counts under a meter: the meter's where none is said; a progression's slots count `SLOT_BAR` under any. */
  readonly barSteps?: ((meter: Meter) => number) | undefined;
}

/** A meter's name as cells writes it in `meter("…")`, or null for one cells has no name for. */
export const nameOf = (meter: Meter): MeterName | null =>
  (Object.keys(METERS) as MeterName[]).find((name) => sameMeter(METERS[name], meter)) ?? null;

/** A meter's key in the caches: its cycle and pulses. */
const meterKey = (meter: Meter) => `${meter.cycle}:${meter.heights.join(' ')}`;

/** The coarsest grid of a bar of `steps` all these steps fall on, as cells writes it, and its length in steps. */
export function gridOf(
  onsets: readonly number[],
  steps: number,
): { readonly tap: string; readonly length: number } {
  const grids = [
    { tap: '1m', length: steps },
    { tap: '2n', length: 8 },
    { tap: '4n', length: 4 },
    { tap: '8n', length: 2 },
  ];
  return (
    grids.find((g) => steps % g.length === 0 && onsets.every((s) => s % g.length === 0)) ?? {
      tap: '16n',
      length: 1,
    }
  );
}

/** A repository of a member's lines, ranked by cells' query on its facet and read by its kind. */
export function lineRepositoryOf<N extends { readonly step: number }>(
  kind: LineKind<N>,
): FacetRepository<
  LinesRead<N>,
  { readonly notes: readonly N[]; readonly text?: string | undefined }
> {
  const { facet, fragments, read, bars = 1 } = kind;
  const varyOptions = kind.vary;
  // (the lines, and every other fragment of the library known, which a line query never ranks: so a line and the meter
  // it was kept with count as used together, yggi/cells#861)
  const cells = createRepository(fragments, { known: isLibraryFragment });
  const texts = new Map(fragments.map((f) => [f.id, f.text]));
  const textOf = (id: string, layer?: LearnedLayer) =>
    texts.get(id) ?? layer?.filed.find((f) => f.fragment.id === id)?.fragment.text;
  const isLine = ({ fragment }: LearnedLayer['filed'][number]) =>
    fragment.association.some((p) => p.facet === facet);
  // (every read and every line's variations on a meter, by text: kept for the repository's life)
  const reads = new Map<string, LinesRead<N> | null>();
  const varied = new Map<string, readonly Variation[]>();
  const readText = (text: string, meter: Meter) => {
    const key = `${text}\n${meterKey(meter)}`;
    if (!reads.has(key)) reads.set(key, read(text, meter));
    return reads.get(key)!;
  };
  const variationsOn = (text: string, name: MeterName) => {
    const key = `${name}\n${text}`;
    if (!varied.has(key)) {
      if (!varyOptions) varied.set(key, []);
      else {
        // (the workbench brings the instruments the line plays through, so the text varied is the line's own)
        const options = varyOptions(name);
        const workbench = [options.workbench ?? [], instrumentsFor(text)].flat().join('\n');
        varied.set(key, variations(text, { ...options, workbench }));
      }
    }
    return varied.get(key)!;
  };
  // Ranked as cells' query ranks them, the seed's every line and those the layer filed; a line the member can't read
  // under the bench's meter is no find. With an ask, cells' query tests a read only for a line that could be taken.
  const found = (
    point: StylePoint,
    meter: Meter,
    layer: LearnedLayer | undefined,
    chosen: readonly string[],
    ask: Ask | undefined,
    pull: number | undefined,
  ) => {
    const all = fragments.length + (layer?.filed.length ?? 0);
    const readable = (fragment: Fragment) => readText(fragment.text, meter) !== null;
    const asked = cells.query(
      point,
      ask?.k ?? all,
      {},
      {
        facet,
        ...(layer ? { layer } : {}),
        ...(chosen.length ? { chosen } : {}),
        ...(pull === undefined ? {} : { pull }),
        ...(ask ? askOptions(ask, readable) : {}),
      },
    );
    return ask ? asked : asked.filter((f) => readable(f.fragment));
  };
  return {
    ...(kind.slotted ? { slotted: true } : {}),
    query(point, bench, layer, chosen = [], ask, pull) {
      return found(point, bench.meter, layer, chosen, ask, pull).map((f) => ({
        id: f.fragment.id,
        distance: f.distance,
        score: f.score,
      }));
    },
    used: (layer, ids, point, alongside = []) =>
      cappedLayer(
        useFragments(cells, layer, [
          ...stillHeld(cells, layer, ids).map((id) => ({ id, point, facet })),
          ...stillHeld(cells, layer, alongside).map((id) => ({ id })),
        ]),
      ),
    file(layer, { notes, text: given, bench, point, source, created, tags, varies, by }) {
      // (a line heard that is a seed's exactly, note for note on the bench, is a use of that seed, not a fragment of its
      // own, #553: its notes as the line reads them, or the read of the text given; never the composer's variation, which
      // stays of its line's family, so the ladder rejects what it varied)
      const heard =
        varies !== undefined
          ? undefined
          : given === undefined
            ? [...notes].sort((a, b) => a.step - b.step)
            : readText(given, bench.meter)?.notes;
      const seed =
        heard === undefined
          ? undefined
          : fragments.find((f) => {
              const read = readText(f.text, bench.meter);
              return read !== null && JSON.stringify(read.notes) === JSON.stringify(heard);
            });
      if (seed !== undefined) {
        const { meterFragment } = bench;
        const used = useFragments(cells, layer, [
          { id: seed.id, point, facet },
          ...(meterFragment === undefined ? [] : [{ id: meterFragment }]),
        ]);
        return { layer: cappedLayer(used), id: seed.id, held: true };
      }
      // (a composer's variation whose text a fragment holds already is answered as that fragment, a use of it, by cells'
      // `fileFragment`: `climbedFigure` draws again where that one is rejected, so a line the ladder tired of never
      // returns as another's variation, #844)
      // (a line given as its text, a form over the seed's motifs, is filed as it; any other is stated from its notes)
      const text = given ?? kind.text(notes, stepsOf(bench.meter));
      const filed = fileFragment(cells, layer, {
        text,
        point,
        facet,
        source,
        created,
        meta: {
          tags: [...tags],
          ...originMeta({ varies, by }),
        },
      });
      // (filing is its use at the point; beside the meter fragment it was played in, a use together)
      const { meterFragment } = bench;
      const together =
        meterFragment === undefined
          ? filed.layer
          : useFragments(cells, filed.layer, [{ id: filed.id }, { id: meterFragment }]);
      // (the round trip: a line stated from its notes reads back as them, on its bench)
      const known = `${text}\n${meterKey(bench.meter)}`;
      if (filed.file && given === undefined && !reads.has(known))
        reads.set(known, {
          // (a line of a phrase spans the bars its notes do, #580 rung 3)
          bars: Math.max(
            bars,
            Math.ceil(
              (Math.max(...notes.map((n) => n.step)) + 1) / (kind.barSteps ?? stepsOf)(bench.meter),
            ),
          ),
          notes: [...notes].sort((a, b) => a.step - b.step),
        });
      return { layer: cappedLayer(together), id: filed.id, held: filed.file === null };
    },
    read(id, meter, layer) {
      const text = textOf(id, layer);
      return text === undefined ? null : readText(text, meter);
    },
    vary(id, bench, draw, layer) {
      if (!varyOptions) return null;
      const text = textOf(id, layer);
      if (text !== undefined && kind.varies && !kind.varies(text)) return null;
      const name = nameOf(bench.meter);
      if (text === undefined || name === null || readText(text, bench.meter) === null) return null;
      const all = variationsOn(text, name);
      if (!all.length) return null;
      const variation = all[drawn(draw, all.length)]!;
      const got = read(variation.apply(text), bench.meter);
      return got && { notes: got.notes, by: variation.by };
    },
    *warm(benches, layer) {
      // (cells' lines, and those the layer filed, newest first; a line read on a meter takes no step again)
      const lines = [
        ...(layer?.filed ?? [])
          .filter(isLine)
          .map((f) => f.fragment.text)
          .reverse(),
        ...fragments.map((f) => f.text),
      ];
      const meters = benches.filter(
        (b, i) => benches.findIndex((o) => sameMeter(o.meter, b.meter)) === i,
      );
      for (const { meter } of meters) {
        const name = nameOf(meter);
        if (name === null) continue;
        for (const text of lines) {
          if (reads.has(`${text}\n${meterKey(meter)}`)) continue;
          const got = readText(text, meter);
          yield;
          // (and its variations, where the composer could vary it there: a line of a bar, or of slots at any lap)
          if (
            varyOptions &&
            got !== null &&
            (got.bars === 1 || kind.slotted) &&
            !varied.has(`${name}\n${text}`)
          ) {
            variationsOn(text, name);
            yield;
          }
        }
      }
    },
  };
}
