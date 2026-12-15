/**
 * A section's score played through cells' engine and read back bar by bar
 * (E35's reading, #395), which the experiment and the app share (#399).
 *
 * The score is compiled on the band the client resolves (`compileSection`,
 * cells' `resolveBand`: the default band at the score's style, never sent,
 * #531) with cells' reading beside it (`CompileOptions.reading`,
 * yggi/cells#917), its notes worked out over the section as cells' MIDI out
 * sends them (`notesOf`, yggi/cells#715), as Jambot's own MIDI out would hear
 * them: 1 the lead, 2 the bass, 3 the pad and the stab, 10 the drums, and 16
 * the click, a member of the band outside the feel (yggi/cells decision 110),
 * read apart from the parts (`members`), and the guides a client passes
 * (yggi/cells decision 112, #784): lines beside the score, each on a MIDI card
 * of its own, read back by their card as `guides`, held where a guide holds
 * (`guideNotes`). Where each bar starts and the chord in force are cells'
 * reading of the plan (`readOf`: each bar's start, and `&harm` sounded through
 * a voice on C4). A note's step, and a chord's, is read off cells' time
 * through the band's swing undone (`leanMap`'s `written`), and a note's
 * written length as its sounding length in those steps over the share its
 * line reads at its onset (cells' own `legato=` tracks), since cells sounds a
 * share of the written steps and swings its end as its onset (cells v0.6.0,
 * yggi/cells#120).
 *
 * A negative gain is phase inversion (cells v0.7.0), and MIDI has no phase:
 * cells' MIDI out strikes a note at its gain's size, so a note read back is
 * struck as hard inverted as upright. The built-in synth plays the notes
 * read back, and so ignores the sign (#413): inverting a voice alone is not
 * heard, and the band writes no voice beside its own inversion.
 *
 * Each note also says where it falls in its bar as played: its onset and
 * end in the bar's steps through the swing (`onsets`, `ends`), which a host
 * lays on its own clock, and which line and drum role it comes from: the
 * part the text declares for it, and the drum role its line declares
 * (`lineOf`; `lines` and `roles`; none where it declares none of the feel's),
 * and the sound its voice is given, where the text gives it one (`soundOf`;
 * `sounds`), which the built-in synth plays.
 */

import {
  type BandBar,
  type Key,
  type MeterSwing,
  type VoiceSound,
  countAt,
  countSound,
  leanMap,
  leansOf,
  stepSeconds,
} from '@jambot/engine';
import {
  METERS,
  type Meter,
  type MeterName,
  formatNumeral,
  joinChord,
  stepsOf,
} from '@jambot/theory';
import {
  type CompileResult,
  type DrumRole as FeelRole,
  type Outline,
  type Plan,
  outlineOf,
  planOf,
  windowAt,
} from '@yggi/cells';
import {
  DOUGH_SOURCES,
  resolveSeed,
  CENTRE,
  instrumentsAt,
  resolveBand,
  scoreStyle,
} from '@yggi/cells/library';
import {
  type PlayedNote,
  type Reading,
  channelTable,
  midiNote,
  notesOf,
  readOf,
  readerOf,
  router,
  routesOf,
} from '@yggi/cells/midi';
import { type Guide, type Resolve, guideOf, holdGuides } from '@yggi/cells';
import { heldAt } from '@yggi/cells/inspect';
import {
  type NotePart,
  type PitchedName,
  type SectionNote,
  type StatedChord,
  noteOrder,
  numeralOfNotes,
  sortNotes,
  statedChords,
} from './section-text.ts';

const CHANNEL_OF: Readonly<Record<NotePart, number>> = { lead: 1, bass: 2, comp: 3, drums: 10 };

/**
 * The band's members outside the feel, by the channel cells' MIDI card gives each: the click on 16 (yggi/cells
 * decision 110, `&clickOut`). A member is no part: it plays as written, no performer's feel reads it, and no
 * form's who-plays list silences it.
 */
export const MEMBER_CHANNEL = { click: 16 } as const;

/** A member of the band outside the feel (`MEMBER_CHANNEL`). */
export type Member = keyof typeof MEMBER_CHANNEL;

/** A member's note read back: its step and length in the bar as written (the swing undone), its pitch and velocity. */
export interface MemberNote {
  readonly member: Member;
  readonly step: number;
  readonly note: number;
  readonly velocity: number;
  readonly length: number;
}

/** A guide a client passes its band (yggi/cells decision 112): which fragment, over which cell of the score, and its card. */
export type { Guide } from '@yggi/cells';
/** A score with a client's guides after it (yggi/cells' `withGuides`): what a client compiles, locally, never sent. */
export { withGuides } from '@yggi/cells';

/** A guide's note read back: the guide it comes from, its step and length in the bar as written (the swing undone), its pitch and velocity. */
export interface GuideNote {
  readonly guide: string;
  readonly step: number;
  readonly note: number;
  readonly velocity: number;
  readonly length: number;
}

/** A chord as the harmony states it: its step, its numeral, and its notes as pitch classes, low to high. */
export interface HeardChord extends StatedChord {
  readonly pitchClasses: readonly number[];
}

/** A chord's notes as pitch classes, each once, low to high. */
export const pitchClassesOf = (notes: readonly number[]) =>
  [...new Set(notes.map((n) => ((n % 12) + 12) % 12))].sort((a, b) => a - b);

/** A bar's chords as the band writes them: each one's step, numeral and pitch classes. */
export const bandChords = (bar: BandBar): HeardChord[] =>
  statedChords(bar).map((c, i) => ({
    ...c,
    pitchClasses: pitchClassesOf(joinChord(bar.chords[i]!.chord)),
  }));

/** One bar of what cells played: its notes, and for each, in the same order, where and how it sounds. */
export interface PlayedBar {
  /** In the order of `sortNotes`. */
  readonly notes: SectionNote[];
  /** Each onset in seconds from the section's start, on cells' own clock. */
  readonly at: number[];
  /** The share of its held length each note sounds. */
  readonly shares: number[];
  /** Each onset in the bar's steps as played, through the swing: 0 is the bar's first step. */
  readonly onsets: number[];
  /** Each end in the bar's steps as played, through the swing: past the bar's last step where it runs on. */
  readonly ends: number[];
  /** The line each note comes from, as its text declares it (`lineOf`): a pitched line, or the drums; none where it declares none of the feel's. */
  readonly lines: (PitchedName | 'drums' | undefined)[];
  /** Each drum hit's role, as its line declares it; none for a pitched note, or a hit whose line declares no role of the feel's. */
  readonly roles: (FeelRole | undefined)[];
  /** Each note's voice's own sound, where the text gives it one (`soundOf`); none where its voice holds only a register. */
  readonly sounds: (VoiceSound | undefined)[];
  /** The notes of the band's members outside the feel (the click), by onset; none where the score passes them no line. */
  readonly members: MemberNote[];
  /** The notes of the guides the client passed (`playSection`'s `guides`), by onset; none where it passed none. */
  readonly guides: GuideNote[];
}

/** What a section's text plays through cells: its notes and chords bar by bar, each bar's length, and what cells said. */
export interface PlayedSection {
  readonly bars: readonly PlayedBar[];
  readonly chords: readonly HeardChord[][];
  /** Where each bar starts and the section ends, in seconds: where its `1m` tap comes round. */
  readonly laps: readonly number[];
  readonly diagnostics: string[];
}

/** The share of its held length a note sounds, as cells reads its line's `legato=` at its onset. */
function shareOf(plan: Plan, output: string | undefined, at: number): number {
  const track = plan.tracks.find((t) => t.output.id === output);
  if (!track) return 1;
  const l = track.share;
  if (typeof l === 'number') return l;
  const x = l.series.reduce((a, m) => {
    const e = heldAt(plan, m, at);
    return a * (e ? e.value + e.alter : 1);
  }, 1);
  return l.range ? l.range[0] + (l.range[1] - l.range[0]) * x : x;
}

/**
 * The line a note comes from, as the text declares it (feel version 3, yggi/cells decision 075, #615): cells' own
 * reader (`readerOf`), the part a performer's role cell declares (`&bass map=role part=bass &bassOut`, cells' seed
 * performers) for the gate that plays it, else its line's `part=`, and for a drum hit the drums, its role its line's
 * `role=` (`&kick role=kick …`, as the section text and cells' grooves write it).
 *
 * A name gives neither: an output whose text declares none of the feel's parts, or no drum role of the feel's, is
 * none of the feel's (`null`), and plays as cells gives it (#506). The band's own sections declare every note they
 * play (`section.test.ts`), so none of theirs reads so but a found ostinato's (Salsa drums' tumbao, #651): its line
 * declares `role=ostinato`, a role cells' feel knows none of until yggi/cells#717.
 */
export const lineOf = (
  output: string | undefined,
  result: Pick<CompileResult, 'outputs' | 'performers' | 'cells'>,
): NoteLine | null => lineReader(result)(output);

/** A note's line and drum role, as `lineOf` reads them. */
export interface NoteLine {
  readonly line: PitchedName | 'drums';
  readonly role?: FeelRole;
}

/** `lineOf` over one compile, its declarations read once. */
export function lineReader(
  result: Pick<CompileResult, 'outputs' | 'performers' | 'cells'>,
): (output: string | undefined) => NoteLine | null {
  const read = readerOf(result);
  return (output) => noteLine(read(output));
}

/** A note's line and drum role, from cells' reading of its output (`readerOf`; a `notesOf` note's `reading`). */
const noteLine = (reading: Reading | null): NoteLine | null =>
  reading && { line: reading.part, ...(reading.role ? { role: reading.role } : {}) };

/** The filters' parameters a voice's sound carries. */
const FILTERS = ['lpf', 'lpq', 'hpf', 'hpq'] as const;

/**
 * The sound a note's voice is given (`VoiceSound`): its waveform (`s=`), its
 * filters (a moving one at where its range starts), the envelope the note
 * plays with and its bends, at seconds from its start. None where the voice
 * has no waveform of the four, as a voice that holds only a register
 * (`&bassV loop=C2`) or a drum's noise; and, given the voices that sound as
 * their own (`written`), none for another: cells' default instruments have a
 * sound since v0.15.0, which Jambot's synth doesn't play yet, colouring the
 * part by the style itself (#531 item 5).
 */
export function soundOf(
  note: Pick<PlayedNote, 'voice' | 'env' | 'cents'>,
  result: Pick<CompileResult, 'cells'>,
  written?: ReadonlySet<string>,
): VoiceSound | undefined {
  // (a voice the band plays on its default instrument: Jambot's synth plays its own timbre there until it plays cells'
  // instruments, #531 item 5; a voice the text writes, or an instrument the band found at the style, its own)
  if (written && !written.has(note.voice)) return undefined;
  const cell = result.cells.get(note.voice);
  const wave = cell?.params.s === undefined ? undefined : DOUGH_SOURCES[String(cell.params.s)];
  if (!cell || (wave !== 'sine' && wave !== 'triangle' && wave !== 'sawtooth' && wave !== 'square'))
    return undefined;
  const filters: Partial<Record<(typeof FILTERS)[number], number>> = {};
  for (const k of FILTERS) {
    const value = cell.params[k];
    const from = typeof value === 'number' ? value : cell.paramCells[k]?.range?.[0];
    if (from !== undefined) filters[k] = from;
  }
  const bends = note.cents.map((b) => ({ at: b.at, cents: b.cents }));
  return {
    wave,
    ...filters,
    ...(note.env && { env: note.env }),
    ...(bends.length > 0 && { bends }),
  };
}

/**
 * What of a bar cells' reading of a text needs beside the text (`playSection`): its meter and swing, which each
 * time is read through, its tempo, which sizes the window read, and its key, which names a chord's numeral.
 * A `BandBar` is one; a host that sends a section's text sends one frame for its bars, as one text states one
 * meter, swing and key (`hostOf`), and its first bar's tempo (`tempo: 'first'`) (#446).
 */
export interface SectionFrame {
  readonly meter: Meter;
  readonly swing: MeterSwing;
  readonly style: { readonly bpm: number };
  readonly plan: { readonly key: Key };
}

/**
 * A section's score compiled with cells' reading beside it (`CompileOptions.reading`, yggi/cells#917): cells writes
 * its own lines, under names the score doesn't use and on no MIDI channel, which tap each bar and sound the harmony,
 * `&harm` itself (a played table turns for the lines read through it, cells v0.6.0), so `readOf` reads where each bar
 * starts and the chord in force. What `playSection` plays. Its band
 * (`* from band(…)`) is the client's, resolved here and never sent (decision 063 §1): cells' default band at the
 * score's style (`resolveBand`), each pitched performer on the instrument found there; every other fragment it takes
 * `from` reads through cells' seed library (`resolveSeed`). A client with a band of its own resolves `band` with it
 * (`resolve`).
 */
export const compileSection = (
  text: string,
  resolve: Resolve = resolveBand(text, resolveSeed),
): Plan => planOf(text, undefined, { resolve, reading: { chord: '&harm' } });

/**
 * A section's score as this client plays it, with the click passed to its band (#765, yggi/cells decision 110): the
 * count found at the score's style and meter (`countAt`), the count-in's own, as the band's `&clickline`, played every
 * bar: cells' `click` on the count's sound (`countSound`), passed under the click's own name. Like the band it is passed to, it is the client's, added here and never sent (decision 063 §1), so a score
 * travels as it was written; one that passes a click of its own keeps it. The click is a member of the band outside
 * the feel (`MEMBER_CHANNEL`): no part's notes move with it, and whether it is heard is this device's mix.
 */
export function withClick(text: string, resolve: Resolve = resolveBand(text, resolveSeed)): string {
  if (/\bclickline=/.test(text) || !/\n\* from band\(/.test(text)) return text;
  // (the score's meter as `meterLine` writes it: named where it isn't 4/4, the template's default)
  const bar = /^&bar\b.*$/m.exec(text)?.[0];
  if (bar === undefined) return text;
  const name = (/\bmeter\s*=\s*"([^"]+)"|\bmeter\("([^"]+)"\)/.exec(bar)?.slice(1).find(Boolean) ??
    '4/4') as MeterName;
  const meter: Meter | undefined = METERS[name];
  if (!meter) return text;
  const count = countAt(scoreStyle(text, resolve) ?? CENTRE, meter);
  // (the count's sound under the click's own name: a count's default takes the piece's line of its name, `&hat`)
  const sound = countSound(count);
  const line =
    sound === null
      ? `&clickline=count from ${count} &bar`
      : `&clickTick=${sound} from gm_kit\n&clickline=count from click(tick=&clickTick) &bar`;
  return text.replace(/\n\* from band\(/, `\n${line}\n* from band(clickline=&clickline, `);
}

export type { Outline, OutlineNode, OutlinePart } from '@yggi/cells';

/**
 * A compiled section's outline (cells' `outlineOf`, yggi/cells#695): its parts, each a line of the score or a fragment
 * one takes, linked by what reads what, for the Cells view's Playing tree (#642). The reading's own lines appended past
 * the score are parts of it too, which a reader leaves out by their line.
 *
 * A part the band took from a fragment and changed is written as cells writes a take with overrides (#731): `* from
 * funk_bass &harm`, then the band's own `&bassline`, which wins. Cells' outline names the heads such a take gives that
 * the score's own lines write as the take's `overrode` (yggi/cells#957), which is what the Playing tree derives a
 * written part from.
 */
export const sectionOutline = (plan: Plan): Outline => outlineOf(plan.result);

/**
 * The voices whose own sound a score's notes are played with (`soundOf`): each the score writes itself, and each the
 * band plays on an instrument it found at the score's style in place of its default (cells' `instrumentsAt`, at
 * `scoreStyle`, as `resolveBand` finds them), a clarinet's at Electro swing's point.
 */
export function ownSounds(text: string): Set<string> {
  const found = Object.values(instrumentsAt(scoreStyle(text, resolveSeed) ?? CENTRE));
  return new Set([
    ...text.split('\n').flatMap((l) => /^&(\w+)\s/.exec(l)?.[1] ?? []),
    ...found.flatMap((f) => /^&(\w+)\s/.exec(f.line)?.[1] ?? []),
  ]);
}

/**
 * The notes of the guides a client passes (yggi/cells decision 112, #784), each with the guide it comes from: the plan's
 * tracks on a guide's card, played over `to` seconds, held where a guide holds (`holdGuides`) and sent through cells' MIDI
 * out; and the outputs they play, which the score's notes (`notesOf`) leave to them. A guide that holds is a reading of
 * the played events, which `notesOf` doesn't take, so the guides' notes are the one run to MIDI kept here, by name, until
 * cells' `notesOf` holds a client's guides (yggi/cells#1158).
 */
function guideNotes(
  plan: Plan,
  guides: readonly Guide[],
  to: number,
): { outputs: ReadonlySet<string | undefined>; notes: GuidedNote[] } {
  if (guides.length === 0) return { outputs: new Set(), notes: [] };
  const cards = new Set(guides.map((g) => g.name));
  const tracks = plan.tracks.filter((t) => t.output.midi?.some((m) => cards.has(m.card)));
  const route = router(plan.result, channelTable(plan.result));
  const played = windowAt({ ...plan, tracks, drones: [] }, 0, to).events;
  const notes = holdGuides(plan, played, guides).flatMap((e) => {
    const guide = guideOf(e, guides);
    if (guide === null) return [];
    return routesOf(route(e)).flatMap((r) => {
      const n = midiNote(e, r);
      return n ? [{ ...n, guide }] : [];
    });
  });
  return { outputs: new Set(tracks.map((t) => t.output.id)), notes };
}

/** A guide's note as MIDI sends it, and the guide it comes from. */
interface GuidedNote {
  readonly channel: number;
  readonly note: number;
  readonly velocity: number;
  readonly at: number;
  readonly end: number;
  readonly guide: string;
}

/**
 * A section's text played through cells' MIDI out, read back bar by bar
 * (compiled first, unless given compiled).
 * Each time is read as a step of its bar through the band's swing undone
 * (`leanMap`'s `written`), and a note's written length as its sounding
 * length in those steps over the share its line reads at its onset.
 */
export function playSection(
  text: string,
  bars: readonly SectionFrame[],
  plan: Plan = compileSection(text),
  guides: readonly Guide[] = [],
): PlayedSection {
  const steps = stepsOf(bars[0]!.meter);
  const estimate = bars.length * steps * stepSeconds(bars[0]!.style.bpm, bars[0]!.meter);
  const to = estimate * 1.25;
  // (a voice's sound is its own where the text writes the voice, or the band found its instrument at the style)
  const written = ownSounds(text);
  const guided = guideNotes(plan, guides, to);
  const scored = notesOf(plan, { to }).flatMap((n) => {
    if (guided.outputs.has(n.output)) return [];
    const read = noteLine(n.reading);
    return [
      {
        ...n,
        guide: null,
        share: shareOf(plan, n.output, n.at),
        line: read?.line,
        role: read?.role,
        // (a drum is struck on the kit, whatever its voice's waveform: a note on the drums' channel, read or not)
        sound: n.channel === CHANNEL_OF.drums ? undefined : soundOf(n, plan.result, written),
      },
    ];
  });
  const out = [...scored, ...guided.notes];
  const reading = readOf(plan, { to });
  const laps = reading.barStarts.slice(0, bars.length + 1);
  const end = laps[bars.length]!;
  const barOf = (at: number) => laps.findLastIndex((l) => l <= at + 1e-9);
  type Timed = {
    note: SectionNote;
    at: number;
    share: number;
    onset: number;
    end: number;
    line: PitchedName | 'drums' | undefined;
    role: FeelRole | undefined;
    sound: VoiceSound | undefined;
  };
  const read = bars.map(() => ({
    timed: [] as Timed[],
    members: [] as MemberNote[],
    guides: [] as GuideNote[],
  }));
  const memberOf = (channel: number) =>
    (Object.keys(MEMBER_CHANNEL) as Member[]).find((m) => MEMBER_CHANNEL[m] === channel);
  /** The bar a time falls in, where it starts and its step's length, and a time's step in it as written (the swing undone); none past the section. */
  const barAt = (at: number) => {
    if (at >= end - 1e-9) return null;
    const i = barOf(at);
    const bar = bars[i]!;
    const from = laps[i]!;
    const step = (laps[i + 1]! - from) / steps;
    const unswung = leanMap(leansOf(bar.swing), bar.meter);
    return { i, from, step, stepOf: (seconds: number) => unswung.written((seconds - from) / step) };
  };
  const harmony = bars.map(() => new Map<number, number[]>());
  for (const chord of reading.chords) {
    const placed = barAt(chord.at);
    if (!placed) continue;
    const s = Math.round(placed.stepOf(chord.at));
    const held = harmony[placed.i]!;
    held.set(s, [...(held.get(s) ?? []), ...chord.notes]);
  }
  for (const n of out) {
    const placed = barAt(n.at);
    if (!placed) continue;
    const { i, from, step, stepOf } = placed;
    if (n.guide !== null) {
      const onset = stepOf(n.at);
      read[i]!.guides.push({
        guide: n.guide,
        step: onset,
        note: n.note,
        velocity: n.velocity,
        length: stepOf(n.end) - onset,
      });
      continue;
    }
    const member = memberOf(n.channel);
    if (member) {
      const onset = stepOf(n.at);
      read[i]!.members.push({
        member,
        step: onset,
        note: n.note,
        velocity: n.velocity,
        length: stepOf(n.end) - onset,
      });
      continue;
    }
    const part = (Object.keys(CHANNEL_OF) as NotePart[]).find((p) => CHANNEL_OF[p] === n.channel);
    if (!part) continue;
    const onset = stepOf(n.at);
    read[i]!.timed.push({
      at: n.at,
      share: n.share,
      onset: (n.at - from) / step,
      end: (n.end - from) / step,
      line: n.line,
      role: n.role,
      sound: n.sound,
      note: {
        part,
        step: onset,
        note: n.note,
        velocity: n.velocity,
        written: (stepOf(n.end) - onset) / n.share,
        length: stepOf(n.end) - onset,
      },
    });
  }
  return {
    bars: read.map(({ timed, members, guides: guided }) => {
      timed.sort((a, b) => noteOrder(a.note, b.note));
      members.sort((a, b) => a.step - b.step || a.note - b.note);
      guided.sort((a, b) => a.step - b.step || a.guide.localeCompare(b.guide) || a.note - b.note);
      return {
        notes: timed.map((t) => t.note),
        at: timed.map((t) => t.at),
        shares: timed.map((t) => t.share),
        onsets: timed.map((t) => t.onset),
        ends: timed.map((t) => t.end),
        lines: timed.map((t) => t.line),
        roles: timed.map((t) => t.role),
        sounds: timed.map((t) => t.sound),
        members,
        guides: guided,
      };
    }),
    chords: harmony.map((h, i) =>
      [...h]
        .sort(([a], [b]) => a - b)
        .map(([s, notes]) => {
          const numeral = numeralOfNotes(
            bars[i]!.plan.key,
            notes.sort((a, b) => a - b),
          );
          return {
            step: s,
            numeral: numeral ? formatNumeral(numeral) : '?',
            pitchClasses: pitchClassesOf(notes),
          };
        }),
    ),
    laps,
    diagnostics: plan.result.diagnostics.map((d) => d.message),
  };
}

/** Within a millionth of a step. */
const same = (a: number, b: number) => Math.abs(a - b) < 1e-6;

/** Where two lists of a part's notes part on the written layer (step, pitch, velocity, written length), one line each; with `sounding`, on the sounding length too. */
export function mismatches(
  band: readonly SectionNote[],
  cells: readonly SectionNote[],
  sounding = false,
): string[] {
  const [left, right] = [sortNotes(band), sortNotes(cells)];
  const out =
    left.length === right.length
      ? []
      : [`${left.length} notes in the band, ${right.length} in cells`];
  for (let i = 0; i < Math.min(left.length, right.length); i++) {
    const [a, b] = [left[i]!, right[i]!];
    if (
      a.part !== b.part ||
      a.note !== b.note ||
      !same(a.step, b.step) ||
      !same(a.written, b.written) ||
      a.velocity !== b.velocity ||
      (sounding && !same(a.length, b.length))
    )
      out.push(`band ${JSON.stringify(a)}, cells ${JSON.stringify(b)}`);
  }
  return out;
}
