/**
 * The composer's rhythm, asked of a repository at a section's start, after
 * its meter (#397; E36, ruled by the owner on 2026-10-18; yggi/cells
 * decisions 046 and 047).
 *
 * A repository holds rhythm fragments, each cells text the band reads into
 * hits a role a line (`FragmentHit`). The composer asks it at the style's
 * point (`stylePoint`, as the meter is asked), with the section's meter as
 * the workbench (`RhythmBench`): the repository ranks only the fragments
 * that fit that meter (cells' fit). The composer draws a drum bar among those
 * on offer (`offeredFigure`, #540; the nearest, without a draw), with the
 * meter's two rules (`composedRhythm`):
 *
 * - **a miss**: where no drum bar fits, or the nearest that fits lies past
 *   `RHYTHM_MISS`, it takes none, and the drummer invents as it does with no
 *   repository;
 * - **the rhythm playing holds**: while it is on offer; without a draw,
 *   another is taken only where it is nearer by more than `RHYTHM_HOLD`.
 *
 * A fragment that names none of a drum bar's roles (`isOwnLine`: the
 * library's claves) is never a section's rhythm by itself: it only layers on
 * a drum bar, so where it lies nearer than any drum bar, the nearest drum bar
 * is the rhythm and the clave layers on it, and where no drum bar lies near,
 * the drummer invents, as on any other miss (#428, the owner's ruling of
 * 2026-10-20): a clave is chosen for the drum bar it layers on (cells
 * decision 046's use together), and alone it leaves the drummer only its own
 * roles to play.
 *
 * Beside the rhythm, a fragment chosen with it (cells decision 046's use
 * together): the nearest that fits with the rhythm on the workbench, renames
 * none of its names, so it layers as a line of its own, and names no role of
 * the drummer's (the library's claves), within `LAYER_DISTANCE`; held as the
 * rhythm is, and the clave playing also held `RHYTHM_HOLD` past that
 * distance, so a style walking along it doesn't drop the clave at one
 * section and take it back at the next (E37: 15 such in 40 hours of the
 * radio's walk without it, none with it).
 *
 * A query is handed what the host has learned, where it was given a layer
 * (#398; cells decision 048), and the fragments the composer keeps are a use
 * of each at the section's point and of the pair together (`used`), and each
 * a use together with the section's meter fragment, which the plans carry on
 * as they carry the meter's. A query also names what the composer has chosen
 * already (`chosen`: its short-term memory and the section's meter,
 * `short-term.ts`), so a fragment used often with those ranks nearer.
 *
 * A miss is where the Muse files (#401): the groove the drummer invented
 * there, and any a player played, distilled and stated as cells text
 * (`muse-groove.ts`), go into the layer (`file`, cells' `fileFragment`), so
 * the next query near the section's point finds it as a rhythm of its own.
 *
 * The query, the ladder, the filing and the learning are the loop's, keyed by
 * facet (`facet.ts`, #423): this module is its member for the facet
 * `rhythm`, and the drums' own step beside it, the clave layered on a drum
 * bar; the bass is the other (`bass-query.ts`).
 *
 * How the drummer plays from them is `groove.ts`. This module is pure and
 * knows no cells: the repository is given, built from cells' fragments by
 * `rhythms.ts`.
 */

import type { Meter } from '@jambot/theory';
import { resolveSeed } from '@yggi/cells/library';
import { DRUM_ORDER, type DrumRole } from './events.ts';
import {
  type Bench,
  type FacetRepository,
  type Filing,
  type Found,
  type Varied,
  type Ask,
  offeredFigure,
} from './facet.ts';
import { readOverSection } from './rhythms.ts';
import type { LearnedLayer } from './layer.ts';
import { type ClaveOwners, NO_CLAVE_OWNERS } from './novelty.ts';
import { METER_HOLD, MISS_DISTANCE, type QueriedStyle, stylePoint } from './meter-query.ts';
import type { StylePoint } from './meter-query.ts';

/** A hit of a fragment as the band reads it: its line's name, its General MIDI note, its step in its lap, and its velocity. */
export interface FragmentHit {
  /** One of the drummer's roles, or `clave`: the one its line declares or is named by, else read from the sound it strikes (#508, #656). */
  readonly role: string;
  /** The line's name, where it isn't the role (Electro swing drums' `&clap`, `&hats`, `&ticks`). */
  readonly line?: string;
  readonly note: number;
  /** Its step from the lap's start: a fragment of two bars counts on into the second. */
  readonly step: number;
  readonly velocity: number;
}

/** A fragment read under a meter, played straight: its hits over its lap, and the bars the lap holds. */
export interface FragmentRead {
  readonly bars: number;
  readonly hits: readonly FragmentHit[];
}

/** What a rhythm must fit: the section's meter, and the meter fragment it came from, where it came from one (`facet.ts`'s bench). */
export type RhythmBench = Bench;

/** A fragment found, and its distance from the point asked at. */
export type FoundRhythm = Found;

/** What a groove filed and a rhythm's variation carry of what the drummer plays: a bar's hits. */
export interface GrooveContent {
  readonly hits: readonly FragmentHit[];
}

/** A groove to file (#401): a bar's hits, the bench it was played on, where and by whom (`muse-groove.ts`). */
export type GrooveFiling = Filing<GrooveContent>;

/** A variation of a rhythm (#442): its hits over its bar, and how it varies the rhythm, for the filing's `by`. */
export type RhythmVariation = Varied<GrooveContent>;

/**
 * A repository of rhythms the composer asks (#397): the loop's repository for the facet `rhythm` (`facet.ts`), its
 * fragments read into hits, a groove filed and a variation carrying a bar's hits (`grooveText` states them), and the
 * drums' own step beside it: a line that layers on a rhythm, the clave.
 */
export interface RhythmRepository extends FacetRepository<FragmentRead, GrooveContent> {
  /** Every other fragment that fits the bench with `chosen` on it and layers there (its union renames none of its names), in the order cells' query ranks them, the layer merged as for `query`, so use together with `chosen`, and with `more` chosen beside it, pulls; where an `ask` is given, only what the composer may take (`Ask`), as for `query`; use together pulling as strongly as `pull`, as for `query`. */
  layered(
    point: StylePoint,
    bench: RhythmBench,
    chosen: string,
    layer?: LearnedLayer,
    ask?: Ask,
    more?: readonly string[],
    pull?: number,
  ): readonly FoundRhythm[];
  /** The composer's margins, where they are other than `RHYTHM_MISS`, `RHYTHM_HOLD` and `LAYER_DISTANCE`: an experiment tries others. */
  readonly margins?: { readonly miss: number; readonly hold: number; readonly layer: number };
}

/** The farthest a rhythm may lie from the style to be taken: the meter's, so a point misses for both by one rule (E36). */
export const RHYTHM_MISS = MISS_DISTANCE;

/** How much nearer another rhythm must be than the one playing to take its place: the meter's (the owner's ruling on E36). */
export const RHYTHM_HOLD = METER_HOLD;

/**
 * The farthest a fragment chosen with the rhythm may lie from the style:
 * E36 found the claves nearest Bossa nova and Funk 0.025 and 0.069 from
 * them, Lo-fi hip hop's 0.168, every other preset's 0.26 or more, so 0.1
 * takes the two a clave was written near and no other.
 */
export const LAYER_DISTANCE = 0.1;

/** The roles of a drum bar's lines: all but the clave, which plays as a line of its own, layered on a drum bar; an ostinato is a drum bar's (#651). */
export const GROOVE_ROLES: readonly DrumRole[] = DRUM_ORDER.filter((role) => role !== 'clave');

/** Whether a fragment names none of the drummer's roles: a line of its own, as a clave is. */
export const isOwnLine = (read: FragmentRead): boolean =>
  read.hits.every((h) => !(GROOVE_ROLES as readonly string[]).includes(h.role));

/** A section's rhythm: the fragment the drummer plays from, and the one chosen with it, by id; none on a miss. */
export interface SectionRhythm {
  readonly rhythmFragment?: string;
  readonly claveFragment?: string;
}

/**
 * The rhythm the composer takes at a style, on a bench, given the section
 * before's: the nearest drum bar that fits (a fragment that reads as a line
 * of its own, `isOwnLine`, never is one, #428; one that can't be read under
 * the meter isn't told apart), held as the meter is, none on a miss; and
 * the line chosen with it, where one layers within `LAYER_DISTANCE`. Those
 * `chosen` (the composer's short-term memory and the section's meter) pull
 * the fragments used with them, as cells' query weighs use together. Those
 * `rejected` (rhythms it has tired of, and the claves first chosen with them,
 * `novelty.ts`) it leaves out of what the repository returns, so the next
 * nearest is taken, or none. It asks both with `pull`, how strongly use
 * together pulls (#389, `pullOf`).
 */
export function composedRhythm(
  repository: RhythmRepository,
  style: QueriedStyle,
  bench: RhythmBench,
  playing: SectionRhythm | null,
  layer?: LearnedLayer,
  chosen: readonly string[] = [],
  rejected: readonly string[] = [],
  pull?: number,
  taking?: string,
  pick?: number,
  owners: ClaveOwners = NO_CLAVE_OWNERS,
): SectionRhythm {
  const point = stylePoint(style);
  const { hold, layer: reach } = repository.margins ?? {
    hold: RHYTHM_HOLD,
    layer: LAYER_DISTANCE,
  };
  // (only a drum bar within the distance can be the rhythm: a line of its own only layers on one, #428; or the one the
  // composer takes, a song's, #547, its clave layered on it as on any)
  const rhythm =
    taking ??
    offeredFigure(
      repository,
      point,
      bench,
      playing?.rhythmFragment,
      (read) => read === null || !isOwnLine(read),
      layer,
      chosen,
      rejected,
      pull,
      pick,
    );
  if (rhythm === undefined) return {};
  // (only a fragment within reach, or the clave playing a margin past it, can be taken: only those are read)
  const ownLine = (id: string) => {
    const read = repository.read(id, bench.meter, layer);
    return read !== null && isOwnLine(read);
  };
  // (a drum bar plays with its own clave, the one first chosen with it, while that is in reach and not rejected,
  // whether it comes back or plays on, whatever the composer's memory pulls toward, #430; else the clave playing is
  // held, as the rhythm is)
  const own = Object.keys(owners).find((clave) => owners[clave] === rhythm);
  const playingClave = own ?? playing?.claveFragment;
  const asked = repository.layered(
    point,
    bench,
    rhythm,
    layer,
    {
      reach: reach + hold,
      exclude: rejected,
      accept: ownLine,
      playing: playingClave === undefined ? undefined : { id: playingClave, hold },
      ...(own === undefined ? { k: 1 } : {}),
    },
    chosen,
    pull,
  );
  const found = asked.find((f) => f.id === own) ?? asked[0];
  // (asked a margin past the reach, so the clave playing is held there; a clave newly taken lies within reach, and where
  // the nearest lies in the margin none is taken, as before cells' query held it: `slack` would take the next within
  // reach in its place, which moves 6 of E38's 157,706 claves, for the owner)
  const clave =
    found && (found.id === playingClave || found.distance <= reach) ? found.id : undefined;
  return clave === undefined
    ? { rhythmFragment: rhythm }
    : { rhythmFragment: rhythm, claveFragment: clave };
}

/** Cells' own grooves that leave strokes to chance, each read on over a section (`readOverSection`), by meter. */
const readsOn = new Map<string, FragmentRead | null>();

/** A fragment's hits as a section plays them: the repository's read of its lap, read on where a seed leaves strokes to chance. */
function readOn(
  repository: RhythmRepository,
  id: string,
  meter: Meter,
  layer?: LearnedLayer,
): FragmentRead | null {
  const text = resolveSeed(id);
  if (!text?.includes('?')) return repository.read(id, meter, layer);
  const key = `${id} ${meter.cycle}:${meter.heights.join(' ')}`;
  if (!readsOn.has(key)) readsOn.set(key, readOverSection(text, meter));
  return readsOn.get(key)!;
}

/** A fragment's hits in one of a section's bars, its bar of its lap; a filed one's read from the layer given. Null with no fragment, or one that can't be read. */
export function sectionHits(
  repository: RhythmRepository,
  id: string | undefined,
  meter: Meter,
  barInSection: number,
  steps: number,
  layer?: LearnedLayer,
): FragmentHit[] | null {
  const read = id === undefined ? null : readOn(repository, id, meter, layer);
  if (!read) return null;
  const lap = barInSection % read.bars;
  return read.hits
    .filter((h) => Math.floor(h.step / steps) === lap)
    .map((h) => ({ ...h, step: h.step - lap * steps }));
}
