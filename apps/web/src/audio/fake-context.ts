/**
 * Just enough of Web Audio for the output around cells' live player: every
 * method `webAudioOutput` calls, doing nothing but keep what was set on each
 * gain and what each node was connected to; and a shell of cells' live player
 * that keeps what it is asked (`fakeShell`). A value that is not a finite
 * number throws, as it does in Chromium (Web IDL's `float`). Only tests
 * import it.
 */

import type { LivePlayer } from '@yggi/cells/web';

export interface FakeParam {
  value: number;
  /** What was scheduled on it, in order: the method and its arguments. */
  readonly events: [string, ...number[]][];
}

export interface FakeNode {
  readonly connections: unknown[];
  connect(to: unknown): unknown;
  disconnect(): void;
}

export function fakeAudioContext() {
  const gains: (FakeNode & { gain: FakeParam })[] = [];
  const compressors: FakeNode[] = [];
  const finite = (where: string, ...args: number[]) => {
    if (!args.every(Number.isFinite))
      throw new TypeError(`${where}: the provided float value is non-finite.`);
  };
  const param = (): FakeParam & Record<string, unknown> => {
    const events: FakeParam['events'] = [];
    let value = 0;
    const record =
      (name: string) =>
      (...args: number[]) => {
        finite(name, ...args);
        events.push([name, ...args]);
      };
    return {
      get value() {
        return value;
      },
      set value(v: number) {
        finite('value', v);
        value = v;
      },
      events,
      setValueAtTime: record('setValueAtTime'),
      exponentialRampToValueAtTime: record('exponentialRampToValueAtTime'),
      linearRampToValueAtTime: record('linearRampToValueAtTime'),
      setTargetAtTime: record('setTargetAtTime'),
      cancelScheduledValues: record('cancelScheduledValues'),
    };
  };
  const node = (): FakeNode => {
    const connections: unknown[] = [];
    return {
      connections,
      connect(to: unknown) {
        connections.push(to);
        return to;
      },
      disconnect() {},
    };
  };
  const context = {
    sampleRate: 44100,
    currentTime: 0,
    outputLatency: 0,
    baseLatency: 0,
    destination: node(),
    createDynamicsCompressor: () => {
      const compressor = node();
      compressors.push(compressor);
      return compressor;
    },
    createGain: () => {
      const gain = { ...node(), gain: param() as FakeParam };
      gains.push(gain);
      return gain;
    },
    resume: () => Promise.resolve(),
  };
  return { context, gains, compressors };
}

/** A shell that keeps what it was asked, its worklet standing `ahead` frames of the context behind the player's 0. */
export function fakeShell(ahead = 0) {
  const calls: [string, ...unknown[]][] = [];
  const shell = {
    load: async (code: string, at?: number) => {
      calls.push(['load', code, at]);
      return { ok: true, diagnostics: [], at: at ?? 0 };
    },
    press: async (voice: string, key?: number, velocity?: number, at?: number) => {
      calls.push(['press', voice, key, velocity, at]);
      return { ok: true, frame: 0 };
    },
    release: async (voice: string, key?: number, at?: number) => {
      calls.push(['release', voice, key, at]);
      return { ok: true, frame: 0 };
    },
    stats: async () => ({ clock: { frame: 0, context: ahead } }),
    onsets: () => [],
  } as unknown as LivePlayer;
  return { shell, calls };
}
