// @vitest-environment node
import { DRUM_NOTES, PRESETS, type PitchedPart } from '@jambot/engine';
import { createPlayer, resolveSeed } from '@yggi/cells';
import { describe, expect, it } from 'vitest';
import { CLICK_VOICE, KIT_MEMBER, STYLE_STEP, VOICE_OF, rigOf } from './rig.ts';

const RATE = 48000;

/** A player holding the rig at a style, and what its load said. */
function holding(style: (typeof PRESETS)[number]['style']) {
  const player = createPlayer({ sampleRate: RATE, compile: { resolve: resolveSeed }, probe: true });
  const loaded = player.load(rigOf(style));
  return { player, loaded };
}

const peak = (a: Float32Array) => a.reduce((m, x) => Math.max(m, Math.abs(x)), 0);

describe('the band’s rig', () => {
  it.each(PRESETS.map((p) => [p.id, p.style] as const))(
    'compiles at %s, every warning a rest’s, and sounds nothing unpressed',
    (_, style) => {
      const { player, loaded } = holding(style);
      expect(loaded.ok).toBe(true);
      expect(loaded.diagnostics.filter((d) => !/^&rest plays only rests/.test(d.message))).toEqual(
        [],
      );
      expect(peak(player.render(RATE).mix[0])).toBe(0);
      expect(player.onsets()).toEqual([]);
    },
  );

  it('takes a key into each pitched voice, each drum the band strikes and each click', () => {
    const { player } = holding(PRESETS[0]!.style);
    const voices = [
      ...(['bass', 'pad', 'stab', 'lead'] as PitchedPart[]).map((p) => VOICE_OF[p]),
      ...Object.values(DRUM_NOTES).map((note) => KIT_MEMBER.get(note)),
      ...Object.values(CLICK_VOICE),
    ];
    for (const voice of voices) {
      expect(voice).toBeDefined();
      expect(player.press(voice!, undefined, 1, 0.1)).toMatchObject({ ok: true });
    }
    expect(peak(player.render(RATE / 2).mix[0])).toBeGreaterThan(0);
    expect(new Set(player.onsets().map((o) => o.voice))).toEqual(new Set(voices));
  });

  it('reads every General MIDI drum note cells’ kit holds, 35 to 81', () => {
    expect([...KIT_MEMBER.keys()].sort((a, b) => a - b)).toEqual(
      Array.from({ length: 47 }, (_, i) => 35 + i),
    );
  });

  it('writes the same text for styles within a step of each other, and another past it', () => {
    const style = { ...PRESETS[0]!.style, artic: 0.5 };
    expect(rigOf({ ...style, artic: 0.5 + STYLE_STEP / 4 })).toBe(rigOf(style));
    expect(rigOf({ ...style, artic: style.artic + 0.2 })).not.toBe(rigOf(style));
  });
});
