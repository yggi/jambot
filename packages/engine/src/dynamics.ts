/**
 * A written note's base: what the bar's own energy, beat or drum role, a
 * section's own read on a part, and articulation already set — before a
 * written accent adds to it and the performer's own licence loosens it,
 * both last (T18, T19). Pulled out of `performer.ts` so the base is named
 * apart from the performer's own hand, since neither wrote it: it is the
 * ensemble's default, not notation stated by a composer nor expression a
 * performer draws (#107).
 *
 * The bar is its meter's (#260): a beat is one of its pulses, its half and its
 * last backbeat are where the meter puts them, and a fill runs to its end. In
 * 4/4 every base is what it was.
 */

import { meterOnSteps, stepsOf } from '@jambot/theory';
import type { BarEnv } from './bar.ts';
import { backbeatSteps } from './drums.ts';
import { type DrumRole, type WrittenNote, halfOf, lateOf } from './events.ts';

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** How hard the drums play at a bar's energy, on the velocity's scale: cells' band's `&drumsDrive` (yggi/cells decision 096). */
export const drumsDrive = (energy: number): number => 0.65 + 0.35 * energy;

/**
 * A drum hit a fragment gives a level of its own, as the drummer plays it: its velocity there, driven by the bar's
 * energy as every hit is, written as the accent that takes it from the role's base to that, a whole number as every accent
 * is (#656): within one of what cells plays of the fragment taken by its `from` line.
 */
export function struck(env: BarEnv, hit: WrittenNote, velocity: number): WrittenNote {
  return {
    ...hit,
    accent: Math.round(velocity * drumsDrive(env.barEnergy) - baseVelocityOf(env, hit)),
  };
}

/** A drum hit's base accent by role, before the energy scales it. */
function roleAccent(env: BarEnv, role: DrumRole, step: number): number {
  const { type } = env.plan.section;
  const steps = stepsOf(env.meter);
  const half = halfOf(steps);
  if (type === 'breakdown') return role === 'fill' ? 45 + (step - half) * 9 : 55;
  switch (role) {
    case 'kick':
      return step === 0 || step === half ? 112 : 92;
    case 'backbeat': {
      return step === backbeatSteps(env.meter).at(-1) ? 106 : 100;
    }
    case 'ghost':
      return 32 + 14 * env.style.sync;
    case 'hat':
      return onBeat(env, step) ? 78 : step % 2 === 0 ? 66 : 50;
    case 'pedal':
      return 58;
    // (a pattern beside the groove, level on every step: the rim's Euclid, and a fragment's ostinato and clave)
    case 'euclid':
    case 'ostinato':
    case 'clave':
      return 72;
    case 'fill': {
      const from = type === 'build' ? half : lateOf(steps);
      return 50 + (step - from) * (60 / (steps - from));
    }
  }
}

/** Whether a pulse of the bar's meter starts on a step. */
const onBeat = (env: BarEnv, step: number): boolean =>
  meterOnSteps(env.meter).heights.includes(step);

/** How loud a written note plays, before its accent and its performer's own licence. */
export function baseVelocityOf(env: BarEnv, written: WrittenNote): number {
  const { style, barEnergy: energy, plan } = env;
  const { step } = written;
  switch (written.part) {
    case 'drums':
      return roleAccent(env, written.role!, step) * drumsDrive(energy);
    case 'bass':
      return plan.section.type === 'breakdown'
        ? 70
        : (onBeat(env, step) ? 100 : 84) * (0.75 + 0.25 * energy);
    case 'stab':
      return 70 + 20 * energy;
    case 'pad': {
      // (the feel contract's rule, which cells' feel plays too, `perform/feel.ts`: a breakdown or a quiet bar; how loud
      // the pad plays, not who plays, so a verse's pad is as loud as a groove's, #655)
      const quiet = plan.section.type === 'breakdown' || energy < 0.3;
      const padWeight = quiet ? Math.max(0.85, 1 - style.artic) : 1 - style.artic;
      return 48 + 30 * energy * (0.5 + padWeight / 2);
    }
    case 'lead':
      return onBeat(env, step) ? 100 : 82;
  }
}

/** How long a written note is gated, before its performer's own licence. */
export function baseLengthOf(env: BarEnv, written: WrittenNote): number {
  const { artic } = env.style;
  const { part, length, share } = written;
  // (a fragment's line that writes its own rests says how long each note sounds, #656)
  if (share !== undefined) return length * share;
  switch (part) {
    case 'drums':
      return length;
    case 'bass':
      return env.plan.section.type === 'breakdown'
        ? length - 0.3
        : Math.max(0.3, length * clamp(1.02 - 0.7 * artic, 0.3, 1));
    case 'pad':
      return length;
    case 'stab':
      return length * lerp(2.5, 0.45, artic);
    case 'lead':
      return Math.max(0.3, length * clamp(1.05 - 0.75 * artic, 0.25, 1));
  }
}
