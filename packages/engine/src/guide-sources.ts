/**
 * The guide sources (yggi/jambot#784, webmidi decision 014): the values a
 * guide panel's controls are driven by, read off the transport's laid steps
 * as the metronome reads its clicks, so they run on the one clock and are
 * never late. Each laid step gives:
 *
 * - `energy`: its bar's energy, as the scores state it, glided linearly
 *   across the bar from the bar before's, so it reaches the bar's energy as
 *   the bar ends and nothing jumps; held across the bar where no score states
 *   the bar before, and none where none states the bar. It glides from the
 *   bar before, not to the bar after, since a host states a bar a beat
 *   before it plays at the latest (`SectionScore`): a score for the next bar
 *   arriving mid-bar would turn a glide to it, and the guide would jump.
 * - `section`: the kind of section the next bar is in, by its index among
 *   `SECTION_TYPES` (0 … 11). It turns to a new section's kind at the start
 *   of the bar before that section, since a groovebox queues a pattern
 *   change to the end of the pattern playing; none where no score states
 *   the next bar.
 * - `bar` and `phrase`: positions on the song's clock, the bar from the
 *   song's start and the phrase of `PHRASE_BARS` bars it is in.
 *
 * Where two scores state a bar (a score sent again), the one later in the
 * list states it. Nothing here sends: the app drives its panels with these,
 * stamped at each step's time.
 */

import { SONG_CLOCK, type SongClock } from './events.ts';
import { SECTION_TYPES, type SectionType } from './form.ts';
import { PHRASE_BARS } from './muse-lead.ts';
import type { ScheduledStep } from './transport.ts';

/** What the guide sources read of a scheduled step. */
export type GuideStep = Pick<ScheduledStep, 'step' | 'seconds'>;

/** What they read of a section's score (`SectionScore`): its first bar, its kind, and each bar's energy from that bar. */
export interface GuideScore {
  readonly bar: number;
  readonly section: SectionType;
  readonly energy: readonly number[];
}

/** The sources' values on one laid step. */
export interface GuideSources {
  readonly step: number;
  /** When the step starts, on the clock the steps were laid on. */
  readonly seconds: number;
  /** The energy, 0 … 1, glided across the bar from the bar before's; null where no score states the bar. */
  readonly energy: number | null;
  /** The next bar's kind of section, its index among `SECTION_TYPES`; null where no score states the next bar. */
  readonly section: number | null;
  readonly bar: number;
  readonly phrase: number;
}

/** The score, last in the list, that states a bar, or none. */
function statingBar(scores: readonly GuideScore[], bar: number): GuideScore | undefined {
  return scores.findLast((s) => bar >= s.bar && bar < s.bar + s.energy.length);
}

function energyOf(scores: readonly GuideScore[], bar: number): number | null {
  const stating = statingBar(scores, bar);
  return stating ? stating.energy[bar - stating.bar]! : null;
}

/** The sources on each step laid, in their order. */
export function guideSourcesOf(
  steps: readonly GuideStep[],
  clock: SongClock = SONG_CLOCK,
  scores: readonly GuideScore[] = [],
): GuideSources[] {
  return steps.map(({ step, seconds }) => {
    const bar = clock.barAt(step);
    const here = energyOf(scores, bar);
    const before = energyOf(scores, bar - 1);
    const across = clock.stepInBar(step) / clock.barSteps(bar);
    const coming = statingBar(scores, bar + 1);
    return {
      step,
      seconds,
      energy: here === null ? null : (before ?? here) + (here - (before ?? here)) * across,
      section: coming ? SECTION_TYPES.indexOf(coming.section) : null,
      bar,
      phrase: Math.floor(bar / PHRASE_BARS),
    };
  });
}
