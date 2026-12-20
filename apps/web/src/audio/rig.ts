/**
 * The band's rig: the piece cells' live player holds while the band plays
 * (yggi/cells#1074 rung 7, #802). It plays no notes of its own: it defines
 * the voices Jambot's notes are pressed into (decision 129), each at the
 * level the default band's sound card gives it, and nothing else.
 *
 * The voices are cells' own, the ones its default band plays (yggi/cells
 * `fragments/bands/01-band.md`), at the levels Jambot's own synth gave each
 * part (`LEVEL`): the bass, the pad, the keys (the stab's) and
 * the lead read the style (`&style`, its bite where Jambot's `timbreOf` read
 * its articulation), and where cells finds another instrument at the style
 * (`instrumentsAt`, as `resolveBand` does for a section's score) that one's
 * line stands in for the voice, as it does in the band. The drums are cells'
 * General MIDI kit (`gm_kit`), each member pressed by its name, found by its
 * note. The metronome's three clicks are voices of the rig's own, the
 * waveforms and pitches the click had on Jambot's synth.
 *
 * A style moves no voice once it is loaded (a style's slot is no played
 * `free()`), so the output loads the rig again where the style it is given
 * writes a different text: `rigOf` rounds each axis to `STYLE_STEP` so a
 * glide reloads it at most once a step.
 */

import {
  CELLS_AXIS,
  type Part,
  type PitchedPart,
  STYLE_AXIS_NAMES,
  type Style,
  type StyleAxisName,
} from '@jambot/engine';
import type { Weight } from '@jambot/theory';
import { PERFORMER_VOICES, instrumentsAt, resolveSeed } from '@yggi/cells';

/** The voice each pitched part is pressed into: the default band's (`PERFORMER_VOICES`). */
export const VOICE_OF: Readonly<Record<PitchedPart, string>> = {
  bass: PERFORMER_VOICES.bass.voice,
  pad: PERFORMER_VOICES.pad.voice,
  stab: PERFORMER_VOICES.stab.voice,
  lead: PERFORMER_VOICES.lead.voice,
};

/** The fragment each pitched voice is taken from where no other instrument is found at the style. */
const OWN: Readonly<Record<PitchedPart, string>> = {
  bass: PERFORMER_VOICES.bass.own,
  pad: PERFORMER_VOICES.pad.own,
  stab: PERFORMER_VOICES.stab.own,
  lead: PERFORMER_VOICES.lead.own,
};

/**
 * Each part's level in the mix, the kit's included: the level that holds the part as loud as Jambot's own synth held
 * it, in RMS over 32 bars each of Synth-pop and Swing jazz (#802; each within 3.1 dB of it in both, the drums the
 * farthest, the others within 1.2 dB). Cells' default band balances its sound card otherwise (bass .8, pad .35, stab .4,
 * lead .45, the kit 1) and its keys' levels are their velocities squared, where Jambot's synth's were linear: on that
 * card the band sounded 9 to 13 dB quieter than it did, the bass 17 dB.
 */
const LEVEL: Readonly<Record<Part, number>> = {
  drums: 3.45,
  bass: 5.6,
  pad: 1.7,
  stab: 1.73,
  lead: 1.11,
};

/** The kit's members by General MIDI note, read off cells' `gm_kit` (each line `&bd note=36 …`). */
export const KIT_MEMBER: ReadonlyMap<number, string> = new Map(
  [...(resolveSeed('gm_kit') ?? '').matchAll(/^&(\w+) note=(\d+)\b/gm)].map(
    ([, name, note]) => [Number(note), name!] as const,
  ),
);

/** The metronome's click of each weight: a voice of the rig's own. */
export const CLICK_VOICE: Readonly<Record<Weight, string>> = {
  downbeat: 'clickDownbeat',
  pulse: 'clickPulse',
  subdivision: 'clickSubdivision',
};

/** The clicks as Jambot's synth struck them: a square at 1800 Hz, a triangle at 1200, a sine at 800, each its own decay. */
const CLICK_LINES = [
  '&clickDownbeat s=square loop=1800 env=&(map=adsr 0 .05 0 0)',
  '&clickPulse s=tri loop=1200 env=&(map=adsr 0 .04 0 0)',
  '&clickSubdivision s=sine loop=800 env=&(map=adsr 0 .02 0 0)',
];

/**
 * How finely the rig follows a style: each axis rounded to a twentieth, so a glide across the whole of an axis reloads it
 * at most 20 times. Each load is a compile in the player's worker, which the ring must play through (`RING`).
 */
export const STYLE_STEP = 0.05;

const PITCHED: readonly PitchedPart[] = ['bass', 'pad', 'stab', 'lead'];

/** The rig at a style: every voice the band's notes and the click are pressed into, none playing anything of its own. */
export function rigOf(style: Pick<Style, StyleAxisName>): string {
  const point = Object.fromEntries(
    STYLE_AXIS_NAMES.map((axis) => [
      CELLS_AXIS[axis]!,
      Math.round(style[axis] / STYLE_STEP) * STYLE_STEP,
    ]),
  );
  const found = instrumentsAt(point);
  const members = [...KIT_MEMBER.values()].map((name) => `&${name}`);
  const value = (v: number) => String(Number(v.toFixed(2)));
  return [
    ...PITCHED.map(
      (part) => found[part]?.line ?? `&${VOICE_OF[part]} from ${OWN[part]}(style=&style)`,
    ),
    `${members.join(', ')} from gm_kit`,
    ...CLICK_LINES,
    `&style map=style ${Object.entries(point)
      .map(([axis, v]) => `${axis}=${value(v)}`)
      .join(' ')}`,
    // (a rest through each voice puts it on the card, so a key pressed into it is heard at its level, and nothing else is)
    '&rest step=1 ~',
    `&kit [${members.join(', ')}]`,
    `&clicks [${Object.values(CLICK_VOICE)
      .map((v) => `&${v}`)
      .join(', ')}]`,
    `&sound map=sample postgain=.4 [&rest * &kit * ${LEVEL.drums}, &rest * &clicks, ${PITCHED.map(
      (part) => `&rest * &${VOICE_OF[part]} * ${LEVEL[part]}`,
    ).join(', ')}]`,
  ].join('\n');
}
