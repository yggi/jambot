import { INITIAL_STYLE, PRESETS } from '@jambot/engine';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeAudioContext, fakeShell } from './fake-context.ts';
import {
  BUS_GAIN,
  type OpenShell,
  PROBE,
  type ProbedOnset,
  SILENCE_FADE,
  webAudioOutput,
} from './output.ts';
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
  return { fake, output, bus, calls, asked, shell };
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
    output.play('drums', 36, 100, 3, 0.1);
    expect(hush.gain.events.at(-1)).toEqual(['setTargetAtTime', 1, 2.99, 0.002]);
  });

  it('stays at the level a fade left until the next note, which opens at the level told, once (#842)', async () => {
    const { fake, output, bus } = synth();
    await output.resume();
    output.level!(0, 0.5);
    fake.context.currentTime = 1;
    output.silence();
    const faded = [...bus().gain.events];
    output.opensAt!(0.5);
    expect(bus().gain.events).toEqual(faded);
    fake.context.currentTime = 2;
    output.play('drums', 36, 100, 3, 0.1);
    expect(bus().gain.events).toEqual([...faded, ['setValueAtTime', BUS_GAIN * 0.5, 2]]);
    output.play('bass', 40, 100, 3, 1);
    expect(bus().gain.events).toHaveLength(faded.length + 1);
  });

  it('opens a click at the level told too', async () => {
    const { output, bus } = synth();
    await output.resume();
    output.opensAt!(0.5);
    output.click!('downbeat', 1, 1);
    expect(bus().gain.events).toEqual([['setValueAtTime', BUS_GAIN * 0.5, 0]]);
  });

  it('opens at a level glided to meanwhile, still silent until the note; a level set at once takes its place', async () => {
    const { output, bus } = synth();
    await output.resume();
    output.opensAt!(0.5);
    output.level!(0.25, 0.1);
    expect(bus().gain.events).toEqual([]);
    output.play('drums', 36, 100, 1, 0.1);
    expect(bus().gain.events).toEqual([['setValueAtTime', BUS_GAIN * 0.25, 0]]);
    output.opensAt!(0.5);
    output.level!(0, 0);
    output.play('drums', 36, 100, 2, 0.1);
    expect(bus().gain.events.slice(1)).toEqual([['setValueAtTime', 0, 0]]);
  });
});

describe('the built-in synth’s notes, pressed into cells’ voices', () => {
  afterEach(() => void vi.unstubAllGlobals());

  it('holds the rig at the opening style once it is resumed, and plays nothing before', async () => {
    const { output, asked } = synth();
    output.play('bass', 40, 127, 1, 0.5);
    expect(asked('press')).toEqual([]);
    await output.resume();
    expect(asked('load')).toEqual([[rigOf(INITIAL_STYLE), undefined]]);
  });

  it('presses a pitched note into its part’s voice from C4, at its velocity over 127, on the player’s clock, and sends its release at its end with the press', async () => {
    // (the worklet stands 4410 frames of the context ahead of the player: a tenth of a second at 44.1 kHz)
    const { output, asked } = synth(4410);
    await output.resume();
    output.play('lead', 72, 127, 2, 0.5);
    output.play('stab', 64, 0, 2, 0.25);
    expect(asked('press')).toEqual([
      ['leadV', 12, 1, 1.9],
      ['keysV', 4, 0, 1.9],
    ]);
    // (each release sent with its press: cells' player holds the key until that frame, and a silence's release before
    // it takes its place, yggi/cells#1190)
    expect(asked('release')).toEqual([
      ['leadV', 12, 2.4],
      ['keysV', 4, 2.15],
    ]);
  });

  it('presses a second note of one pitch while the first sounds a hair apart, so each end lets go of its own', async () => {
    const { output, asked } = synth();
    await output.resume();
    output.play('pad', 60, 100, 1, 1);
    output.play('pad', 60, 100, 1.5, 1);
    output.play('pad', 60, 100, 3, 1);
    const keys = asked('press').map((c) => c[1] as number);
    expect(keys[0]).toBe(0);
    expect(keys[1]).toBeGreaterThan(0);
    expect(keys[1]).toBeLessThan(1e-3);
    expect(keys[2]).toBe(0);
  });

  it('strikes a drum on cells’ kit by its General MIDI note, never let go, and none it lacks', async () => {
    const { output, asked } = synth();
    await output.resume();
    output.play('drums', 36, 127, 1, 0.1);
    output.play('drums', 42, 127, 1, 0.1);
    output.play('drums', 20, 127, 1, 0.1);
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
    output.play('bass', 40, 100, 1, 2);
    output.play('bass', 43, 100, 2.5, 1);
    fake.context.currentTime = 2;
    output.silence();
    // (after the releases sent with the presses, at 3 and 3.5, each taken back by an earlier one)
    expect(asked('release').slice(2)).toEqual([
      ['bassV', -20, 2],
      ['bassV', -17, 2.5],
    ]);
  });
});

describe('what the probe hears', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  /** A probed synth at 1 s whose player has rendered up to `rendered`: a key before it falls there, as cells' does. */
  async function probed(rendered: number) {
    vi.useFakeTimers();
    const onsets: ProbedOnset[] = [];
    vi.stubGlobal(PROBE, onsets);
    const { fake, output, shell } = synth();
    const rate = fake.context.sampleRate;
    const laid: { voice: string; frame: number; time: number }[] = [];
    shell.press = async (voice, _key, _velocity, at) => {
      const frame = Math.max(rendered, Math.ceil(at! * rate - 1e-6));
      laid.push({ voice, frame, time: frame / rate });
      return { ok: true, frame };
    };
    shell.onsets = () => laid.splice(0) as unknown as ReturnType<typeof shell.onsets>;
    await output.resume();
    fake.context.currentTime = 1;
    const hear = async () => {
      await vi.advanceTimersByTimeAsync(20);
      return onsets.map((o) => [o.voice, o.asked, o.ahead?.toFixed(3), o.time > o.asked! + 0.001]);
    };
    return { output, hear };
  }

  it('says of a note pressed too late for its frame what it was asked for and how late it was pressed (#854)', async () => {
    const { output, hear } = await probed(1.05 * 44100);
    output.play('drums', 36, 100, 1.02, 0.1);
    output.play('drums', 36, 100, 1.1, 0.1);
    expect(await hear()).toEqual([
      ['bd', 1.02, '0.020', true],
      ['bd', 1.1, '0.100', false],
    ]);
  });

  it('keeps each of the notes that fall on one frame apart: a chord’s, and a late one on a frame another was asked for', async () => {
    const { output, hear } = await probed(1.05 * 44100);
    output.play('pad', 60, 100, 1.1, 1);
    output.play('pad', 64, 100, 1.1, 1);
    output.play('drums', 36, 100, 1.02, 0.1);
    output.play('drums', 36, 100, 1.03, 0.1);
    expect(await hear()).toEqual([
      ['padV', 1.1, '0.100', false],
      ['padV', 1.1, '0.100', false],
      ['bd', 1.02, '0.020', true],
      ['bd', 1.03, '0.030', true],
    ]);
  });
});
