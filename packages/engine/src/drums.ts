/**
 * The drums: a function of the bar.
 *
 * Every sound has a probability per step, blended from the style: a
 * four-on-the-floor kick against a syncopated one, backbeat and ghost
 * snares, hats that fill in with energy and swing into a ride. Each step's
 * draw is fixed for a whole section, so as the style moves, notes appear
 * and disappear one at a time: rhythms morph instead of reshuffling. Odd bars
 * vary the draws a little, scaled by entropy, so a groove is a loop with
 * variation. A snare fill ends a build and some other sections.
 *
 * One part switches rather than morphs: the Euclidean rim, which joins when
 * syncopation is high. It plays E(3,16), E(5,16) or E(7,16) as the energy
 * crosses a third and two thirds, and syncopation rotates it. The three
 * patterns are not nested, so at those crossings hits move. Within a third,
 * and at one rotation, the rim only gains hits as the energy rises.
 *
 * Each hit is written with its role in the groove (kick, backbeat, fill,
 * ghost, hat, pedal or euclid), and the performance sets its accent from it
 * (`performer.ts`). Where two roles land on one sound and step, one hit is
 * written, the stronger role's. The drums carry nothing from bar to bar, so
 * any bar plays from its environment alone.
 *
 * They are written on the bar's meter (#260): its steps (`stepsOf`), its
 * pulses, and the accent grades of its tree (`accentsOf`), which give the
 * straight kick its weights (the downbeat, the half, the pulses) as 4/4's
 * `[1, 0, 0, 0, f, 0, 0, 0, 0.9, …]` had them; the rim's accent is cells'
 * weight of each step (`metricWeights`). The backbeat is the pulses
 * `backbeatOf` names, the offbeats the eighths between pulses, and the tables
 * written on 4/4's 16 steps, the syncopated kick and the ghosts, are read in
 * another meter by the rule (`regroup.ts`). In 4/4 every bar is what it was.
 */

import {
  type Meter,
  STEPS_PER_EIGHTH,
  even,
  meterOnSteps,
  positions,
  stepsOf,
  accentsOf,
  gaps,
} from '@jambot/theory';
import { backbeatOf } from '@yggi/cells/library';
import { metricWeights } from '@yggi/cells/inspect';
import { gmDrumNote } from '@yggi/cells/midi';
import type { BarEnv } from './bar.ts';
import {
  DRUM_ORDER,
  DRUM_PRIORITY,
  type DrumRole,
  type WrittenNote,
  halfOf,
  lateOf,
} from './events.ts';
import { fillHits } from './fills.ts';
import { nameOf } from './line-repository.ts';
import { type SectionType, sectionBars } from './form.ts';
import { type Stream, chance, draw, heldDraw } from './random.ts';
import { type Regroup, readOnMeter } from './regroup.ts';
import { eighthSwing } from './swing.ts';

/**
 * The voice each of the kit's sounds is written with, a member of cells' General MIDI kit (`GM_KIT`): the score's
 * words (`DRUM_WORDS`), and cells' `sd` and `cp` for the snare and the clap, which the score has none for.
 */
export const DRUM_VOICES = {
  kick: 'bd',
  rim: 'rim',
  snare: 'sd',
  clap: 'cp',
  closedHat: 'hh',
  pedalHat: 'ph',
  openHat: 'oh',
  ride: 'rd',
} as const;

/** One of the drums' physical sounds, as `DRUM_NOTES` names it: not a groove `DrumRole`. */
export type DrumSound = keyof typeof DRUM_VOICES;

/** A member of cells' General MIDI kit by its name (`gmDrumNote`), which must be one. */
function kitNote(name: string): number {
  const note = gmDrumNote(name);
  if (note === null) throw new Error(`kitNote: ${name} is no member of cells' kit`);
  return note;
}

/**
 * The General MIDI drum notes the band plays, each its voice's in cells' kit (`DRUM_VOICES`, `gmDrumNote`). The
 * drummer's own bars strike all but the clap, which comes from a fragment's line (cells' `Electro swing drums`, #508)
 * and plays the backbeat or a ghost, as the snare does.
 */
export const DRUM_NOTES: Readonly<Record<DrumSound, number>> = Object.fromEntries(
  (Object.keys(DRUM_VOICES) as DrumSound[]).map((sound) => [sound, kitNote(DRUM_VOICES[sound])]),
) as Record<DrumSound, number>;

/**
 * The General MIDI claves, which the composer's clave line strikes: cells'
 * claves strike a voice of their own, `&claves` (yggi/cells#179 and #140,
 * cells v0.7.0). A fragment's notes pass to the drums as they are
 * (`groove.ts`), the built-in kit voices this one, and MIDI out sends a
 * note no drum sound remaps as itself.
 * It is no drum sound of the drummer's own, which `DRUM_NOTES` holds.
 */
export const CLAVES_NOTE = kitNote('claves');

/**
 * The General MIDI toms, which a fragment's ostinato strikes (cells' `salsa_drums`: the conga's tumbao on `&lt`, `&mt`
 * and `&ht`, `gm_kit`'s notes, #651). Like the claves, they pass to the drums as they are (`groove.ts`), the built-in
 * kit voices them, and MIDI out sends them as themselves; none is a drum sound of the drummer's own.
 */
export const TOM_NOTES = {
  lowTom: kitNote('lt'),
  midTom: kitNote('mt'),
  highTom: kitNote('ht'),
} as const;

/**
 * The roles the drummer writes of its own (`drums`): all but the ostinato and the clave, which only a fragment's line
 * plays, so the drummer plays those as the fragment writes them (`grooveBar`).
 */
export const OWN_ROLES: readonly DrumRole[] = DRUM_ORDER.filter(
  (role) => role !== 'ostinato' && role !== 'clave',
);

/** The drums' held draws and their odd-bar variation. */
const HELD: readonly [Stream, Stream] = ['drumHit', 'drumVariation'];

/** Each decision's key within the drums' streams. */
const ROLE = {
  kick: 0,
  backbeat: 1,
  ghost: 2,
  hat: 3,
  ride: 4,
  open: 5,
  pedal: 6,
  fill: 7,
  euclid: 8,
} as const;

// Per step: the syncopated kick and the ghost snares. The straight kick
// depends on the energy, so it is built per bar.
const KICK_SYNCOPATED = [1, 0, 0, 0.7, 0, 0, 0.6, 0, 0, 0, 0.8, 0.35, 0, 0, 0.45, 0];
const GHOSTS = [0, 0.3, 0, 0.4, 0, 0.2, 0, 0.6, 0, 0.5, 0, 0.3, 0, 0.2, 0, 0.5];

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (u: number) => {
  const x = clamp01(u);
  return x * x * (3 - 2 * x);
};

/**
 * The steps of the bar the snare's backbeat falls on: cells' `backbeatOf`, every pulse after the downbeat in a bar of
 * two or three, the odd ones from four up, so 4/4's second and fourth (steps 4 and 12), 12/8's second and fourth, 6/8's
 * second and 3/4's second and third. Cells reads a meter's beats and gives each in whole notes from the bar's start: the
 * meter's pulses are its beats, each its eighths long, and a whole note is the bar's 16 steps.
 */
export function backbeatSteps(meter: Meter): number[] {
  const beats = {
    levels: [],
    written: 'meter',
    pulses: meter.cycle,
    unit: 8,
    beats: gaps(meter),
  } as const;
  return backbeatOf(beats).map((whole) => Math.round(whole * 8 * STEPS_PER_EIGHTH));
}

/**
 * The rim's floor, a share of its peak level, as the seed grooves that take `metric_accent` write it: .16 of .23, .18 of
 * .22 and .23 of .3, averaged (yggi/cells#890).
 */
const RIM_FLOOR = 0.76;

/** The rim's base accent before the energy, `dynamics.ts`'s for a Euclid, which the feel contract states. */
const RIM_BASE = 72;

/**
 * The accent the drummer writes on a rim hit (#749, the owner: the drummer takes `metric_accent`'s shape, not its
 * levels): its level runs from `RIM_FLOOR` to the peak across the step's metric weight, cells' (`metricWeights`, #766), heard as a level is (its square
 * root), as an offset from the flat base whose mean over the bar's steps is 0, scaled by the energy as the base is, and
 * a whole number, as a written accent is. Written, not the performer's: the base stays the feel contract's 72, and the
 * score states the accent in the text, as a seed groove states its `&euclidLevel`.
 */
export function rimAccentOf(meter: Meter, step: number, energy: number): number {
  const steps = stepsOf(meter);
  // (a meter cells has no name for, by its groups of eighths; flat where cells reads those as no meter either)
  const weights = metricWeights(nameOf(meter) ?? gaps(meter).join('+'), steps);
  if (!weights) return 0;
  const heard = (at: number) => Math.sqrt(RIM_FLOOR + (1 - RIM_FLOOR) * weights[at]!);
  let sum = 0;
  for (let at = 0; at < steps; at++) sum += heard(at);
  return Math.round(RIM_BASE * ((heard(step) * steps) / sum - 1) * (0.65 + 0.35 * energy));
}

/** A fill's base crescendo to the bar's end from a step, before the energy: `dynamics.ts`'s, which the feel contract states. */
const fillCrescendo = (breakdown: boolean, steps: number, from: number, step: number): number =>
  breakdown
    ? 45 + (step - from) * (63 / (steps - 1 - from))
    : 50 + (step - from) * (60 / (steps - from));

/**
 * The accent the drummer writes on a found fill's hit (#643): its crescendo runs from the fill's own first hit where
 * that is earlier than where the base's runs from, where the drummer's own run starts (the half bar in a build or a
 * breakdown, else `lateOf`), so a fill that starts earlier doesn't play its first hits almost silent; the difference, scaled by the energy as the base
 * is, and a whole number, as a written accent is. Written, not the performer's: the base stays the feel contract's, as
 * the rim's does (`rimAccentOf`).
 */
export function fillAccentOf(
  type: SectionType,
  meter: Meter,
  from: number,
  step: number,
  energy: number,
): number {
  const steps = stepsOf(meter);
  const breakdown = type === 'breakdown';
  const own = breakdown || type === 'build' ? halfOf(steps) : lateOf(steps);
  // (from the earlier of the two: a fill that starts later keeps the ramp its fragment's levels were written on)
  const start = Math.min(from, own);
  const lift =
    fillCrescendo(breakdown, steps, start, step) - fillCrescendo(breakdown, steps, own, step);
  return Math.round(lift * (0.65 + 0.35 * energy));
}

/** The drum hits a bar writes, in order of step and note. `regroup` is how a table written on 4/4's steps is read in another meter. */
export function drums(env: BarEnv, regroup: Regroup = 'cycle'): WrittenNote[] {
  const { seed, bar, barInSection, style, barEnergy: energy, meter } = env;
  const { section } = env.plan;
  const { sync, artic, harm, entropy } = style;
  // A meter swung on 8n brings in the jazz kit (#360).
  const eighth = eighthSwing(env.swing);
  const last = barInSection === sectionBars(section) - 1;
  const density = smooth((energy - 0.05) / 0.5);

  /** Whether a role plays on a step with probability p. */
  const plays = (role: keyof typeof ROLE, step: number, p: number) =>
    chance(heldDraw(seed, HELD, ROLE[role], section.index, bar, step, entropy, env.restless), p);

  const steps = stepsOf(meter);
  const starts = meterOnSteps(meter).heights;
  const pulseAt = new Set(starts);
  const accents = accentsOf(meter);
  const backbeat = new Set(backbeatSteps(meter));
  const offbeatAfter = (on: (step: number) => boolean) =>
    new Set(starts.filter(on).map((step) => step + 2));
  const afterBackbeat = offbeatAfter((step) => backbeat.has(step));
  const afterOthers = offbeatAfter((step) => !backbeat.has(step));
  const half = halfOf(steps);
  const kickSyncopated = readOnMeter(KICK_SYNCOPATED, meter, regroup, bar);
  const ghosts = readOnMeter(GHOSTS, meter, regroup, bar);

  const hits = new Map<number, WrittenNote>();
  /** A hit; where one is already on this step and note, the stronger role stays. */
  const add = (step: number, note: number, role: DrumRole, written = 0) => {
    const key = step * 128 + note;
    const there = hits.get(key);
    // (the rim's accent always, and a written one where it moves the level)
    const accent = role === 'euclid' ? rimAccentOf(meter, step, energy) : written || undefined;
    if (!there || DRUM_PRIORITY[role] < DRUM_PRIORITY[there.role!])
      hits.set(
        key,
        accent === undefined
          ? { part: 'drums', role, step, note, length: 1 }
          : { part: 'drums', role, step, note, length: 1, accent },
      );
  };
  const played = () => [...hits.entries()].sort(([a], [b]) => a - b).map(([, e]) => e);
  /** The section's fill: the one the plan found (#643, `fills.ts`), its hits as they fall; else the drummer's own snare run `from` a step. */
  const fill = (from: number) => {
    const found =
      env.plan.fillFragment === undefined ? null : fillHits(env.plan.fillFragment, meter);
    if (found)
      for (const hit of found)
        add(
          hit.step,
          hit.note,
          'fill',
          fillAccentOf(section.type, meter, found[0]!.step, hit.step, energy),
        );
    else for (let s = from; s < steps; s++) add(s, DRUM_NOTES.snare, 'fill');
  };

  if (section.type === 'breakdown') {
    if (energy > 0.2)
      for (const start of starts)
        add(start + 2, eighth > 0.5 ? DRUM_NOTES.ride : DRUM_NOTES.closedHat, 'hat');
    if (last) fill(half);
    return played();
  }

  const fourOnFloor = clamp01((energy - 0.45) * 3) * (1 - eighth) * (1 - sync * 0.7);
  const openHat = clamp01(artic * (1 - eighth) * (1 - harm) * 1.3 - 0.25) * density;
  // One and three, with two and four filling in as four on the floor.
  const f = fourOnFloor;
  const kickStraight = Array.from({ length: steps }, (_, s) =>
    s === 0 ? 1 : !pulseAt.has(s) ? 0 : accents[s / 2] === 'half' && starts.length >= 4 ? 0.9 : f,
  );
  for (let s = 0; s < steps; s++) {
    const kick =
      lerp(kickStraight[s]!, kickSyncopated[s]!, sync) *
      (s === 0 ? 1 : density) *
      (1 - 0.55 * eighth);
    if (plays('kick', s, kick)) add(s, DRUM_NOTES.kick, 'kick');

    if (backbeat.has(s)) {
      if (energy > 0.25 && plays('backbeat', s, 1 - 0.8 * eighth))
        add(s, DRUM_NOTES.snare, 'backbeat');
    } else if (
      // Under swung 8ths a ghost keeps to the 8ths: no drummer of 231 swinging them plays 16ths too (#345,
      // yggi/cells docs/notes/swing-research.md), and an odd 16th would be placed by the 8ths' swing.
      !(eighth > 0 && s % 2 === 1) &&
      plays('ghost', s, ghosts[s]! * sync * density * 0.9 + eighth * 0.12 * density)
    )
      add(s, DRUM_NOTES.snare, 'ghost');

    let hat =
      s % 2 === 0 ? clamp01(0.15 + energy * 1.1) : clamp01((energy - 0.55) * 2.5) * (1 - eighth);
    if (eighth > 0) {
      if (pulseAt.has(s)) hat = Math.max(hat, eighth);
      if (afterBackbeat.has(s)) hat = Math.max(hat, eighth * 0.95);
      if (afterOthers.has(s)) hat *= 1 - 0.7 * eighth;
    }
    hat *= Math.max(density, eighth * 0.8);
    if (plays('hat', s, hat)) {
      const open = s % 2 === 0 && !pulseAt.has(s) && plays('open', s, openHat);
      const note = open
        ? DRUM_NOTES.openHat
        : plays('ride', s, eighth)
          ? DRUM_NOTES.ride
          : DRUM_NOTES.closedHat;
      add(s, note, 'hat');
    }
    if (eighth > 0.3 && backbeat.has(s) && plays('pedal', s, eighth))
      add(s, DRUM_NOTES.pedalHat, 'pedal');
  }

  // Euclidean percussion, E(3,16), E(5,16) (a clave) or E(7,16) by energy,
  // when syncopation is high.
  if (plays('euclid', 0, sync * density * (1 - 0.7 * eighth) * 1.3)) {
    const k = [3, 5, 7][Math.min(2, Math.floor(energy * 3))]!;
    const rotation = Math.floor(draw(seed, 'drumEuclid', section.index) * 4 * sync);
    for (const s of positions(even(k, steps, rotation))) add(s, DRUM_NOTES.rim, 'euclid');
  }

  if (last && (section.type === 'build' || plays('fill', 0, 0.35 + 0.3 * sync)))
    fill(section.type === 'build' ? half : lateOf(steps));
  return played();
}
