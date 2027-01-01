/**
 * The drummer playing the composer's rhythm (#397, #656).
 *
 * A found drum bar is the whole part: the drummer plays every hit of it, at
 * the fragment's own levels driven by the bar's energy (`struck`), so how
 * intense a section is says how hard it is played and not how many of its
 * hits are, and the score takes it by its `from` line. The drummer's own bar
 * (`drums.ts`) is the generator on a miss.
 *
 * What the section's form says stays the drummer's: a breakdown rests every
 * line but the hats, and a section that fills ends on its fill, the one it found whole
 * (`foundFill`), else the drummer's own run, over the groove as it plays. A
 * fragment's own fill line is left out: a groove writes it in every bar, and
 * the fill is the section's (#643).
 *
 * The clave the composer chose with the rhythm is a line of its own, every
 * hit at the drummer's level, since a clave fragment writes none.
 *
 * The fragment is read with the meter straight (`rhythms.ts`), and the band
 * swings its hits as it swings its own.
 */

import { stepsOf } from '@jambot/theory';
import type { BarEnv } from './bar.ts';
import { foundFill } from './drums.ts';
import { struck } from './dynamics.ts';
import { DRUM_ORDER, type DrumRole, type WrittenNote } from './events.ts';
import type { FragmentHit } from './rhythm-query.ts';

/** A fragment's hits that fall in the bar, each written a step long on its role, beside its own velocity. */
const written = (env: BarEnv, hits: readonly FragmentHit[]) =>
  hits
    .filter((h) => h.step >= 0 && h.step < stepsOf(env.meter))
    .flatMap(({ role, step, note, velocity }) => {
      const known = DRUM_ORDER.find((r) => r === role);
      const hit = { part: 'drums', role: known as DrumRole, step, note, length: 1 } as const;
      return known ? [{ hit, velocity }] : [];
    });

/**
 * A bar's drums played from the section's rhythm, its hits in that bar (`sectionHits`; none where the fragment rests
 * the bar), and the clave's beside it, as above. With no rhythm (null), the drummer's own bar as it is.
 */
export function grooveBar(
  env: BarEnv,
  own: readonly WrittenNote[],
  rhythm: readonly FragmentHit[] | null,
  clave: readonly FragmentHit[] = [],
): WrittenNote[] {
  if (rhythm === null) return [...own];
  const breakdown = env.plan.section.type === 'breakdown';
  const plays = new Set(own.map((n) => n.role));
  const groove = written(env, rhythm)
    .filter(({ hit }) => hit.role !== 'fill')
    .filter(({ hit }) => !breakdown || hit.role === 'hat')
    .map(({ hit, velocity }) => struck(env, hit, velocity));
  const fill = plays.has('fill') ? (foundFill(env) ?? own.filter((n) => n.role === 'fill')) : [];
  const beside = breakdown ? [] : written(env, clave).map(({ hit }) => hit);
  return [...groove, ...fill, ...beside].sort((a, b) => a.step - b.step || a.note - b.note);
}
