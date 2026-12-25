/**
 * Where the band sounds: an audio clock, the voices its notes are pressed
 * into, and a way to silence what is already scheduled. The player needs only this, so a test can
 * stand in for Web Audio.
 *
 * The built-in synth is cells' live player (`createLivePlayer`, yggi/cells
 * decision 124; #802): a worker renders cells' own voices (`rig.ts`) and a
 * worklet plays them, a ring ahead, so the page's own work never delays a
 * block. Each note is a key pressed into its part's voice at its time and let
 * go at its end (yggi/cells decision 129), each drum a member of cells' kit
 * struck by its name, each click a voice of the rig's own. Its master is
 * Jambot's: a bus whose gain is the level, into a compressor, into the
 * speakers. A silence fades what was scheduled before the bus, and the next
 * note opens it again: cells' player has one node, so what was let go and
 * what plays next pass through one gain, and a silence waits for the next note.
 */

import { INITIAL_STYLE, type Part, type ScheduledStep, type Style } from '@jambot/engine';
import type { Weight } from '@jambot/theory';
import { type LivePlayer, type ShellHeardOnset, createLivePlayer } from '@yggi/cells/web';
import type { MemberRow } from '../midi/channels.ts';
import { CLICK_VOICE, KIT_MEMBER, VOICE_OF, rigOf } from './rig.ts';

export interface Output {
  /** The clock events are scheduled on, in seconds. */
  readonly currentTime: number;
  /** How far behind `currentTime` the speakers are, in seconds. */
  readonly latency: number;
  /**
   * The moment heard now, on this clock, where the output estimates it
   * from its pairing with the page's clock (`clockOffset`); without it,
   * `currentTime` less `latency` stands in.
   */
  heard?(): number;
  /** Let the clock run: a browser starts audio only after a gesture. */
  resume(): Promise<void>;
  /**
   * Play a part's note at a time on the clock, for a duration in seconds,
   * as its bar sounds. The drums play General MIDI drum notes.
   */
  play(part: Part, note: number, velocity: number, seconds: number, duration: number): void;
  /**
   * The style the band plays in from a time on the clock (now where left out):
   * the built-in synth voices each part as cells does at it (`rigOf`). MIDI
   * has no sound to move.
   */
  style?(style: Style, seconds?: number): void;
  /**
   * The level of what plays, from 0 to 1, reached at once or, given
   * seconds, gliding to it. What is played after a `silence` opens at it.
   * Where the output has none, MIDI's volume is the instrument's own.
   */
  level?(gain: number, seconds: number): void;
  /**
   * The level the next note or click opens at, once a fade has left what
   * played quiet: until that note the level stays where it is, so nothing
   * still ringing comes back at full (#842). A `level` glided to before that
   * note is the level it opens at instead; one set at once takes its place.
   */
  opensAt?(gain: number): void;
  /**
   * The metronome's click of a weight at a time on the clock, at a gain from
   * 0 to 1. Only the built-in synth sounds it: never MIDI, so it is heard on
   * this device alone.
   */
  click?(weight: Weight, seconds: number, gain: number): void;
  /**
   * A note of a member of the band outside the feel (the click, #765) or of a guide (`guide:<id>`, #784), to MIDI alone:
   * where the setup's row for it crosses an output, on that crossing's channel. The built-in synth sounds the click
   * through `click`, and never a guide.
   */
  member?(
    member: MemberRow,
    note: number,
    velocity: number,
    seconds: number,
    duration: number,
  ): void;
  /** Fade out everything scheduled so far, and play on afresh. */
  silence(): void;
  /** Silence anything MIDI might still be holding, without stopping playback. */
  panic?(): void;
  /** A precise pairing of the clock and `performance.now()`, where the platform gives one. */
  outputTimestamp?():
    { readonly contextTime: number; readonly performanceTime: number } | undefined;
  /** What the audio context states of itself, for a record of how a device sounded: its sample rate and latencies, in seconds. */
  info?(): { sampleRate: number; baseLatency: number | null; outputLatency: number | null };
  /**
   * What the synth has sounded so far, before it reaches the speakers: its
   * audio context and the node a listener can connect to. The tuner reads it,
   * to hear the synth as it hears a microphone.
   */
  monitor?(): { readonly context: AudioContext; readonly node: AudioNode };
  /** Playback's start time, once known, before the first step plays. */
  starting?(seconds: number): void;
  /** The steps scheduled this tick, for anything that needs the grid rather than single notes. */
  tick?(steps: readonly ScheduledStep[]): void;
}

/** The gain of the bus at full level: headroom under the compressor. */
export const BUS_GAIN = 0.8;

/** How fast a silence fades what was scheduled: a time constant, in seconds. */
export const SILENCE_FADE = 0.03;

/**
 * Where a page asks to hear what the synth plays (the end-to-end checks): an
 * array on `globalThis` under this name, which the output fills with each
 * onset as cells' player says it was heard (yggi/cells#1161, `onsets()`),
 * with the context's index among those the page made.
 */
export const PROBE = 'jambotOnsets';

/**
 * Beside it, where it is an array too, what the band asks of the synth as it asks it, ahead of its time: each note (its
 * part, pitch, velocity, time and length) with the voice it is pressed into, and each style it
 * plays in from a time. A check that must act on a note before it is heard reads it here, and a measurement replays it.
 */
export const PRESSED = 'jambotPressed';

/** What the band asked of the synth, as `PRESSED` keeps it. */
export type Asked =
  | {
      readonly kind: 'note';
      readonly voice: string;
      readonly part: Part | 'click';
      readonly note: number;
      readonly velocity: number;
      readonly asked: number;
      readonly duration: number | null;
    }
  | { readonly kind: 'style'; readonly style: Style; readonly asked: number };

/** An onset heard, as a page's probe keeps it. */
export interface ProbedOnset extends ShellHeardOnset {
  /** When the output passed it on, on the page's clock, in milliseconds since its origin. */
  readonly taken: number;
  /** The second on the context's clock it was asked for (the note's time, MIDI's), or null for one the output never pressed. */
  readonly asked: number | null;
  /** When it was pressed, on the page's clock, in milliseconds since its origin, or null for one the output never pressed. */
  readonly laid: number | null;
  /** The context it was heard on. */
  readonly context: BaseAudioContext;
  /** The render quanta the worklet had played late, as silence, when the output last read its clock (`ShellStats.late`). */
  readonly late: number;
  /**
   * How far ahead of the context's clock it was pressed, in seconds, or null for one the output never pressed: one
   * pressed less than `LEAD` ahead reached a player that had already rendered its frame, and is heard late by the rest.
   */
  readonly ahead: number | null;
}

/**
 * A key held in a voice, as the output pressed it: let go at its end, or at a
 * silence, whichever comes first. Two notes of one pitch that overlap are two
 * keys (`EPSILON` apart), as two of Jambot's oscillators were, so the first's
 * end lets go of it alone.
 *
 * Its release is sent with its press: cells' player holds a key whose release
 * was sent ahead until that frame, and a release before it, a silence's, takes
 * its place (yggi/cells#1190).
 */
interface Held {
  readonly voice: string;
  readonly key: number;
  /** Its start and end, on the player's clock. */
  readonly from: number;
  readonly to: number;
}

/** A key as the probe keeps it until it is heard: the second it was asked for, when it was pressed and how far ahead (`ProbedOnset`). */
interface KeyPress {
  readonly seconds: number;
  readonly laid: number;
  readonly ahead: number;
}

/** How far apart, in semitones, a second key of one pitch is pressed while the first still sounds: inaudible. */
const EPSILON = 1e-6;

/** The worker cells' player runs in: its file calls `serve` (`band.worker.ts`), so Vite builds it as it builds any. */
const bandWorker = () =>
  new Worker(new URL('./band.worker.ts', import.meta.url), { type: 'module', name: 'band' });

/** What the output needs to open cells' shell: a worker, and the context and node it plays into. */
export type OpenShell = (context: AudioContext, destination: AudioNode) => Promise<LivePlayer>;

/**
 * The ring the shell plays from, in frames: 2048, 46 ms at 44.1 kHz, between cells' ring for hands (`HANDS_RING`, 1536)
 * and its default (3072). Two bounds meet here. A key is heard where it is asked only if it reaches the worker before
 * the player has rendered its frame, a ring and a block (512 frames) ahead of what is heard: the transport presses a
 * note at least its lookahead less a tick before it sounds (0.12 s less 25 ms) and a song's first a tenth of a second
 * before (`START_LEAD`), so the ring and the block must stay well under 95 ms (cells' default, 81 ms at 44.1 kHz, left
 * 14 ms, and a late tick pressed notes late). And the ring is what plays while the worker compiles a rig the style
 * changed (`style`), some 20 ms on a desktop (yggi/cells#1188): the hands' ring, 35 ms less a block in flight, ran dry
 * under the end-to-end checks' load and played 5 quanta of silence.
 */
export const RING = 2048;

/** The frames of a block cells' worker renders at once (`DEFAULT_CHUNK`). */
const CHUNK = 512;

/**
 * The frames of notes cells' player lays at once, and where a load takes over: a block's, 512, where cells' default
 * is 2048. The rig plays no notes of its own, and a rig loaded for a bar takes over this far before the bar's first
 * note (`style`), so the keys pressed there are pressed into it.
 */
const WINDOW = CHUNK;

/** How far ahead of what is heard cells' player has rendered, in frames: what a key must be pressed ahead by. */
export const LEAD_FRAMES = RING + CHUNK;

/** The shell as the app opens it: on its own worker, probing where the page asks to hear it. */
const openShell: OpenShell = (context, destination) =>
  createLivePlayer({
    worker: bandWorker(),
    context,
    destination,
    ring: RING,
    chunk: CHUNK,
    window: WINDOW,
    probe: Array.isArray((globalThis as Record<string, unknown>)[PROBE]),
  });

/** The built-in synth: cells' live player through Jambot's bus and compressor. */
export function webAudioOutput(open: OpenShell = openShell): Output {
  const ctx = new AudioContext({ latencyHint: 'interactive' });
  const out = ctx.createDynamicsCompressor();
  out.connect(ctx.destination);
  const bus = ctx.createGain();
  bus.gain.value = BUS_GAIN;
  bus.connect(out);
  // (a silence fades the hush, before the bus, so the level is the bus's alone and a silence never moves it)
  const hush = ctx.createGain();
  hush.gain.value = 1;
  hush.connect(bus);
  /** Whether a silence closed the hush, so the next note opens it. */
  let closed = false;
  /** The level the next note opens the bus at (`opensAt`), or null where it plays at the bus's own. */
  let nextLevel: number | null = null;
  let shell: LivePlayer | null = null;
  let opening: Promise<void> | null = null;
  /** The player's second at the context's second 0: the worklet's clock, as it last said. */
  let offset: number | null = null;
  /** The render quanta played late so far, as the worklet last said. */
  let late = 0;
  let rig: string | null = null;
  let held: Held[] = [];
  const probe = (globalThis as Record<string, unknown>)[PROBE] as ProbedOnset[] | undefined;
  const pressed = (globalThis as Record<string, unknown>)[PRESSED] as Asked[] | undefined;
  /**
   * Where the probe listens, the keys pressed by their voice and the player's frame each falls on, in the order pressed
   * (a chord's fall on one).
   */
  const asked = new Map<string, KeyPress[]>();
  const fallsOn = (at: string, p: KeyPress) => asked.set(at, [...(asked.get(at) ?? []), p]);
  /** The key pressed that an onset is heard of, taken: each is heard once. */
  const pressOf = (o: ShellHeardOnset) => {
    const at = `${o.voice}@${o.frame}`;
    const [first, ...rest] = asked.get(at) ?? [];
    if (rest.length > 0) asked.set(at, rest);
    else asked.delete(at);
    return first;
  };
  const frameOf = (seconds: number) => Math.ceil(seconds * ctx.sampleRate - 1e-6);

  /** The player's second a second on the context's clock is heard at. */
  const toPlayer = (seconds: number) => seconds - (offset ?? 0);

  /** Where the worklet stands, read afresh: each late quantum moves the player's clock behind the context's. */
  const follow = async () => {
    const stats = await shell?.stats();
    if (stats?.clock) offset = (stats.clock.context - stats.clock.frame) / ctx.sampleRate;
    late = stats?.late ?? late;
  };

  /** Load the rig a style writes, from a second on the context's clock, where it differs from the one loaded. */
  const restyle = (style: Style, seconds?: number) => {
    if (seconds !== undefined) pressed?.push({ kind: 'style', style, asked: seconds });
    const text = rigOf(style);
    if (!shell || text === rig) return;
    rig = text;
    // (two windows before its time, so it has taken over where the bar's first keys are pressed)
    void shell.load(
      text,
      seconds === undefined
        ? undefined
        : Math.max(0, toPlayer(seconds) - (2 * WINDOW) / ctx.sampleRate),
    );
  };

  /** Open the shell, load the rig at the centre, and wait until the worklet has said where it stands. */
  const opened = async () => {
    shell = await open(ctx, hush);
    rig = rigOf(INITIAL_STYLE);
    await shell.load(rig);
    // (what the probe hears, taken as it is heard, whether the band's transport ticks or not)
    if (probe)
      setInterval(() => {
        const taken = performance.now();
        for (const o of shell?.onsets() ?? []) {
          const was = pressOf(o);
          probe.push({
            ...o,
            taken,
            asked: was?.seconds ?? null,
            laid: was?.laid ?? null,
            ahead: was?.ahead ?? null,
            context: ctx,
            late,
          });
        }
      }, 20);
    while (offset === null) {
      await follow();
      if (offset === null) await new Promise((resolve) => setTimeout(resolve, 10));
    }
  };

  /** Presses asked for before the shell opened: pressed once it has, now where their time has passed. */
  let waiting: (() => void)[] = [];

  /** Open the shell, if nothing has yet: a caller that plays without resuming first (the tuner) is heard once it is open. */
  const open_ = () =>
    (opening ??= opened()
      .then(() => {
        for (const w of waiting) w();
        waiting = [];
      })
      .catch((e: unknown) => {
        console.error('jambot: cells’ live player did not open', e);
      }));

  /**
   * Where the probe listens, keep a press for the onset heard of it. One that reached the player after it had rendered
   * its frame falls on the next frame it renders, which the player answers before it tells that onset: kept there, so a
   * note heard late still says what it was asked for and how late it was pressed (#854).
   */
  const probed = (
    voice: string,
    from: number,
    keyPress: KeyPress,
    answer: ReturnType<LivePlayer['press']>,
  ) => {
    if (!probe) return;
    const frame = frameOf(from);
    const at = `${voice}@${frame}`;
    fallsOn(at, keyPress);
    void answer.then(({ frame: fell }) => {
      if (fell === null || fell <= frame) return;
      const rest = (asked.get(at) ?? []).filter((p) => p !== keyPress);
      if (rest.length > 0) asked.set(at, rest);
      else asked.delete(at);
      fallsOn(`${voice}@${fell}`, keyPress);
    });
  };

  /** Press a key into a voice from a second on the context's clock, let go at its end where it has one. */
  const press = (
    voice: string,
    key: number | undefined,
    velocity: number,
    seconds: number,
    duration?: number,
  ) => {
    // (at the press, not the note's time: after a silence the hush holds the bus's input shut until the note)
    if (nextLevel !== null) {
      bus.gain.setValueAtTime(BUS_GAIN * nextLevel, ctx.currentTime);
      nextLevel = null;
    }
    if (!shell || offset === null) {
      waiting.push(() => {
        const now = ctx.currentTime + LEAD_FRAMES / ctx.sampleRate;
        const late = Math.max(0, now - seconds);
        if (duration === undefined || duration > late)
          press(
            voice,
            key,
            velocity,
            seconds + late,
            duration === undefined ? undefined : duration - late,
          );
      });
      void open_();
      return;
    }
    if (closed) {
      closed = false;
      hush.gain.setTargetAtTime(1, Math.max(ctx.currentTime, seconds - 0.01), 0.002);
    }
    const from = toPlayer(seconds);
    const keyPress = { seconds, laid: performance.now(), ahead: seconds - ctx.currentTime };
    if (duration === undefined || key === undefined) {
      probed(voice, from, keyPress, shell.press(voice, key, velocity, from));
      return;
    }
    const to = from + duration;
    held = held.filter((h) => h.to > toPlayer(ctx.currentTime));
    // (a second key of one pitch while the first sounds: pressed a hair apart, so each lets go of its own)
    let k = key;
    while (held.some((h) => h.voice === voice && h.key === k && h.to > from)) k += EPSILON;
    held.push({ voice, key: k, from, to });
    probed(voice, from, keyPress, shell.press(voice, k, velocity, from));
    void shell.release(voice, k, to);
  };

  return {
    get currentTime() {
      return ctx.currentTime;
    },
    get latency() {
      return ctx.outputLatency || ctx.baseLatency || 0;
    },
    async resume() {
      await ctx.resume();
      await open_();
      // (the worklet's clock read again: after a rig the worker compiled, which may have let the ring run dry)
      await follow();
    },
    monitor: () => ({ context: ctx, node: out }),
    info: () => ({
      sampleRate: ctx.sampleRate,
      baseLatency: ctx.baseLatency ?? null,
      outputLatency: ctx.outputLatency ?? null,
    }),
    level(gain, seconds) {
      if (seconds <= 0) {
        nextLevel = null;
        bus.gain.setValueAtTime(BUS_GAIN * gain, ctx.currentTime);
      } else if (nextLevel !== null) nextLevel = gain;
      else bus.gain.setTargetAtTime(BUS_GAIN * gain, ctx.currentTime, seconds / 4);
    },
    opensAt(gain) {
      nextLevel = gain;
    },
    style: (style, seconds) => restyle(style, seconds),
    play(part, note, velocity, seconds, duration) {
      if (pressed) {
        const voice =
          part === 'drums'
            ? (KIT_MEMBER.get(note) ?? '')
            : VOICE_OF[part as Exclude<Part, 'drums'>];
        pressed.push({
          kind: 'note',
          voice,
          part,
          note,
          velocity,
          asked: seconds,
          duration,
        });
      }
      if (part === 'drums') {
        const member = KIT_MEMBER.get(note);
        if (member) press(member, undefined, velocity / 127, seconds);
        return;
      }
      press(VOICE_OF[part as Exclude<Part, 'drums'>], note - 60, velocity / 127, seconds, duration);
    },
    click(weight, seconds, gain) {
      pressed?.push({
        kind: 'note',
        voice: CLICK_VOICE[weight],
        part: 'click',
        note: 0,
        velocity: gain,
        asked: seconds,
        duration: null,
      });
      // (a key's level is its velocity squared: the click's gain is its level)
      press(CLICK_VOICE[weight], undefined, Math.sqrt(Math.max(0, Math.min(1, gain))), seconds);
    },
    silence() {
      // (nothing asked for before the shell opened is pressed after a silence)
      waiting = [];
      hush.gain.cancelScheduledValues(ctx.currentTime);
      hush.gain.setTargetAtTime(0, ctx.currentTime, SILENCE_FADE);
      closed = true;
      // (every key not yet let go, let go now, or where one is pressed later, at its press, so none is left held: each
      // release before the one sent with the press takes its place)
      const now = shell ? toPlayer(ctx.currentTime) : 0;
      for (const h of held)
        if (h.to > now) void shell?.release(h.voice, h.key, Math.max(now, h.from));
      held = [];
    },
    tick() {
      void follow();
    },
    outputTimestamp() {
      const ts = ctx.getOutputTimestamp?.();
      return ts && ts.contextTime !== undefined && ts.performanceTime !== undefined
        ? { contextTime: ts.contextTime, performanceTime: ts.performanceTime }
        : undefined;
    },
  };
}
