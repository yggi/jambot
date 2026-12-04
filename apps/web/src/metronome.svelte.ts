/**
 * The metronome: the band's own steps, clicked. It has no clock, no audio
 * context and no ticker of its own: the player, on each tick, hands it the
 * steps the transport laid (`lay`), and it reads them into clicks on the
 * song's own clock (the transport's, so a bar of 7/8 clicks its three
 * pulses), through the swing (`clicksOf`) and plays them on the player's
 * output. So it clicks while the band plays, on its beats, and
 * rests while it is stopped: there is one clock.
 *
 * Where cells states a bar, its pulses are the click member's notes (#765,
 * yggi/cells decision 110): the count the band is passed, read back from the
 * score (`Shadow.clicks`), so the click is what the score plays. Those go to
 * the synth and, where the setup's click row crosses an output, to MIDI
 * (`Output.member`). A bar cells doesn't state (a gap) is clicked from the
 * grid as before, on the synth alone, and so are the eighths or sixteenths
 * between the pulses, which no count plays. Whether it clicks, and how loud,
 * is this device's: nothing of it goes to a session, and a client clicks its
 * host's score on its own outputs.
 *
 * It clicks the pulses, and the eighths or the sixteenths between them if
 * asked (`subdivision`): a click on the 'and' of a bar of quarters reads as a
 * second pulse. Its volume and subdivision are saved to `localStorage`, as
 * `MidiSettings` does; whether it is on is not, since a reload should never
 * surprise the ear.
 */

import {
  SONG_CLOCK,
  SUBDIVISIONS,
  type ScheduledStep,
  type SongClock,
  type Subdivision,
  clicksOf,
} from '@jambot/engine';
import type { Weight } from '@jambot/theory';
import type { Output } from './audio/output.ts';
import type { ShadowClicks } from './shadow.ts';
import { Heard } from './heard.ts';

const STORAGE_KEY = 'jambot-metronome-v1';

interface StoredPrefs {
  readonly volume: number;
  readonly subdivision: Subdivision;
}

const DEFAULTS: StoredPrefs = { volume: 0.7, subdivision: 'pulses' };

const NO_CLICKS: ShadowClicks = { stated: new Set(), notes: [] };

function load(): StoredPrefs {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULTS;
    const { volume, subdivision } = JSON.parse(raw) as Partial<StoredPrefs>;
    return {
      volume: typeof volume === 'number' ? volume : DEFAULTS.volume,
      subdivision: SUBDIVISIONS.find((s) => s === subdivision) ?? DEFAULTS.subdivision,
    };
  } catch {
    return DEFAULTS;
  }
}

export class Metronome {
  on = $state(false);
  #volume = $state(load().volume);
  #subdivision: Subdivision = $state(load().subdivision);
  /** The pulse heard now, from 0, or null while off, stopped or before anything is heard. */
  pulse: number | null = $state(null);
  /** Whether the pulse heard now is the bar's downbeat. */
  downbeat = $state(false);
  /** Pulses in the bar heard now: what the pulse counter counts to. */
  pulses = $state(4);

  #heard = new Heard<{ pulse: number; pulses: number; downbeat: boolean }>();

  get volume(): number {
    return this.#volume;
  }
  set volume(value: number) {
    this.#volume = value;
    this.#save();
  }

  /** What it clicks between the pulses. */
  get subdivision(): Subdivision {
    return this.#subdivision;
  }
  set subdivision(value: Subdivision) {
    this.#subdivision = value;
    this.#save();
  }

  #save() {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          volume: this.#volume,
          subdivision: this.#subdivision,
        } satisfies StoredPrefs),
      );
    } catch {
      // Storage can be unavailable (private browsing, quota); it just won't persist.
    }
  }

  /**
   * Click the steps just laid, on the song's clock they were laid on, at
   * `seconds - skew` on the output's clock, except any that clock has
   * already passed: the click member's notes in a bar cells states
   * (`fromScore`), the grid's pulses elsewhere, and the grid's eighths or
   * sixteenths where asked. The player calls this every tick, so it does
   * nothing while off.
   */
  lay(
    output: Output,
    steps: readonly ScheduledStep[],
    skew: number,
    clock: SongClock = SONG_CLOCK,
    fromScore: ShadowClicks = NO_CLICKS,
  ) {
    if (!this.on || !output.click) return;
    const now = output.currentTime;
    const laid = new Set(steps.map((s) => s.step));
    const heard: { seconds: number; weight: Weight; pulse: number; pulses: number }[] = [];
    for (const click of clicksOf(steps, clock, this.#subdivision)) {
      if (fromScore.stated.has(click.step) && click.weight !== 'subdivision') continue;
      heard.push({ ...click, seconds: click.seconds - skew });
    }
    for (const note of fromScore.notes) {
      if (!laid.has(note.step)) continue;
      const seconds = note.seconds - skew;
      if (seconds < now) continue;
      const bar = clock.barAt(note.step);
      heard.push({
        seconds,
        weight: note.downbeat ? 'downbeat' : 'pulse',
        pulse: clock.beatInBar(note.step),
        pulses: clock.beatAt(clock.barStart(bar + 1)) - clock.beatAt(clock.barStart(bar)),
      });
      const velocity = Math.max(1, Math.round(note.velocity * this.#volume));
      output.member?.('click', note.note, velocity, seconds, note.duration);
    }
    heard.sort((a, b) => a.seconds - b.seconds);
    for (const click of heard) {
      if (click.seconds < now) continue;
      output.click(click.weight, click.seconds, this.#volume);
      this.#heard.push(click.seconds, {
        pulse: click.pulse,
        pulses: click.pulses,
        downbeat: click.weight === 'downbeat',
      });
    }
    this.#heard.drop(now - 1);
  }

  /**
   * Show the count-in before a song, its beats at their seconds on the
   * output's clock. It sounds none: the count-in is the drummer's, the first
   * bar of the count the style counts on (#646), played on the drums.
   */
  countIn(clicks: readonly { seconds: number; weight: Weight; beat: number }[]) {
    for (const { seconds, weight, beat } of clicks) {
      this.#heard.push(seconds, {
        pulse: beat,
        pulses: clicks.length,
        downbeat: weight === 'downbeat',
      });
    }
  }

  /** Show the pulse heard by `seconds` on the output's clock. */
  follow(seconds: number) {
    const latest = this.#heard.take(seconds);
    if (latest === undefined) return;
    this.pulse = latest.pulse;
    this.pulses = latest.pulses;
    this.downbeat = latest.downbeat;
  }

  /** The band stopped: nothing is heard. It stays on, for the next song. */
  rest() {
    this.#heard.clear();
    this.pulse = null;
    this.downbeat = false;
  }
}
