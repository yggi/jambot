import { INITIAL_STYLE, PRESETS } from '@jambot/engine';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeAudioContext, fakeShell } from './fake-context.ts';
import { BUS_GAIN, type OpenShell, SILENCE_FADE, webAudioOutput } from './output.ts';
import { rigOf } from './rig.ts';

/** A synth on a fake context and a fake shell; its bus the gain that feeds the compressor. */
function synth(ahead = 0) {
  const fake = fakeAudioContext();
  vi.stubGlobal(
    'AudioContext',
    vi.fn(function () {
      return fake.context;
    }),
  );
  const { shell, calls } = fakeShell(ahead);
  const open: OpenShell = async () => shell;
  const output = webAudioOutput(open);
  const bus = () => fake.gains.find((g) => g.connections.includes(fake.compressors[0]))!;
  const asked = (kind: string) => calls.filter((c) => c[0] === kind).map((c) => c.slice(1));
  return { fake, output, bus, calls, asked };
}

describe('the built-in synth’s level', () => {
  afterEach(() => void vi.unstubAllGlobals());

  it('opens its bus at the bus gain, whole', () => {
    const { fake, bus } = synth();
    expect(fake.gains.filter((g) => g.connections.includes(fake.compressors[0]))).toHaveLength(1);
    expect(bus().gain.value).toBe(BUS_GAIN);
  });

  it('sets the level of what plays now at once, or glides to it, and nothing else', () => {
    const { fake, output, bus } = synth();
    fake.context.currentTime = 3;
    output.level!(0.5, 0);
    expect(bus().gain.events.at(-1)).toEqual(['setValueAtTime', BUS_GAIN * 0.5, 3]);
    output.level!(0.25, 2);
    // A glide of two seconds: a time constant of half a second reaches 98 % of the way.
    expect(bus().gain.events.at(-1)).toEqual(['setTargetAtTime', BUS_GAIN * 0.25, 3, 0.5]);
  });

  it('fades what was scheduled at a silence, before the bus, and opens again with the next note, the level untouched', async () => {
    const { fake, output, bus } = synth();
    await output.resume();
    const hush = fake.gains.find((g) => g.connections.includes(bus()))!;
    fake.context.currentTime = 2;
    output.level!(0.5, 0);
    output.silence();
    expect(hush.gain.events.at(-1)).toEqual(['setTargetAtTime', 0, 2, SILENCE_FADE]);
    expect(bus().gain.events).toEqual([['setValueAtTime', BUS_GAIN * 0.5, 2]]);
    output.play('drums', 36, 100, 3, 0.1, {});
    expect(hush.gain.events.at(-1)).toEqual(['setTargetAtTime', 1, 2.99, 0.002]);
  });
});

describe('the built-in synth’s notes, pressed into cells’ voices', () => {
  afterEach(() => void vi.unstubAllGlobals());

  it('holds the rig at the opening style once it is resumed, and plays nothing before', async () => {
    const { output, asked } = synth();
    output.play('bass', 40, 127, 1, 0.5, {
      saw: 1,
      triangle: 0,
      cutoff: 1,
      resonance: 1,
    });
    expect(asked('press')).toEqual([]);
    await output.resume();
    expect(asked('load')).toEqual([[rigOf(INITIAL_STYLE), undefined]]);
  });

  it('presses a pitched note into its part’s voice from C4, at its velocity over 127, on the player’s clock, and lets it go at its end', async () => {
    // (the worklet stands 4410 frames of the context ahead of the player: a tenth of a second at 44.1 kHz)
    const { fake, output, asked } = synth(4410);
    await output.resume();
    output.play('lead', 72, 127, 2, 0.5, { triangle: 1, square: 0, cutoff: 1000, attack: 0.01 });
    output.play('stab', 64, 0, 2, 0.25, { attack: 0.01, release: 0.1 });
    expect(asked('press')).toEqual([
      ['leadV', 12, 1, 1.9],
      ['keysV', 4, 0, 1.9],
    ]);
    // (each release sent once its end is near, so a silence before it can still let the key go)
    expect(asked('release')).toEqual([]);
    fake.context.currentTime = 2.2;
    output.tick!([]);
    expect(asked('release')).toEqual([['keysV', 4, 2.15]]);
    fake.context.currentTime = 2.4;
    output.tick!([]);
    expect(asked('release')).toEqual([
      ['keysV', 4, 2.15],
      ['leadV', 12, 2.4],
    ]);
  });

  it('presses a second note of one pitch while the first sounds a hair apart, so each end lets go of its own', async () => {
    const { output, asked } = synth();
    await output.resume();
    const pad = { attack: 0.01, release: 0.1 };
    output.play('pad', 60, 100, 1, 1, pad);
    output.play('pad', 60, 100, 1.5, 1, pad);
    output.play('pad', 60, 100, 3, 1, pad);
    const keys = asked('press').map((c) => c[1] as number);
    expect(keys[0]).toBe(0);
    expect(keys[1]).toBeGreaterThan(0);
    expect(keys[1]).toBeLessThan(1e-3);
    expect(keys[2]).toBe(0);
  });

  it('strikes a drum on cells’ kit by its General MIDI note, never let go, and none it lacks', async () => {
    const { output, asked } = synth();
    await output.resume();
    output.play('drums', 36, 127, 1, 0.1, {});
    output.play('drums', 42, 127, 1, 0.1, {});
    output.play('drums', 20, 127, 1, 0.1, {});
    expect(asked('press')).toEqual([
      ['bd', undefined, 1, 1],
      ['hh', undefined, 1, 1],
    ]);
    expect(asked('release')).toEqual([]);
  });

  it('strikes a click on its weight’s voice, its gain the key’s level', async () => {
    const { output, asked } = synth();
    await output.resume();
    output.click!('downbeat', 1, 0.25);
    output.click!('subdivision', 1.5, 1);
    expect(asked('press')).toEqual([
      ['clickDownbeat', undefined, 0.5, 1],
      ['clickSubdivision', undefined, 1, 1.5],
    ]);
  });

  it('loads the rig again where a style writes another, from the time it is given, and only then', async () => {
    const { output, asked } = synth();
    await output.resume();
    output.style!(INITIAL_STYLE, 1);
    const other = PRESETS.find((p) => rigOf(p.style) !== rigOf(INITIAL_STYLE))!.style;
    output.style!({ ...INITIAL_STYLE, ...other }, 2);
    expect(asked('load').slice(1)).toEqual([[rigOf(other), 2 - 1024 / 44100]]);
  });

  it('lets every key go at a silence: one sounding now, one pressed ahead at its press', async () => {
    const { fake, output, asked } = synth();
    await output.resume();
    output.play('bass', 40, 100, 1, 2, { saw: 1, triangle: 0, cutoff: 1, resonance: 1 });
    output.play('bass', 43, 100, 2.5, 1, { saw: 1, triangle: 0, cutoff: 1, resonance: 1 });
    fake.context.currentTime = 2;
    output.silence();
    expect(asked('release')).toEqual([
      ['bassV', -20, 2],
      ['bassV', -17, 2.5],
    ]);
  });
});
