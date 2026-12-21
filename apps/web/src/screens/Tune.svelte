<!--
  The tuner (#269): listen to a microphone or a line in, and see the sound
  as a spectrum on a logarithmic axis, with the note heard: its name, how
  many cents and Hz away, and a needle. A is 440 Hz unless the reference is
  set. It takes the tuner as a prop; the page runs it, and the screen only
  shows it.
-->
<script lang="ts">
  import Gauge from '../components/Gauge.svelte';
  import { type DbSpectrum, fraction } from '@yggi/cell-ui/dsp';
  import { Supplier } from '@yggi/cell-ui/web';
  import { Spectrum, Waterfall } from '@yggi/cell-ui/widgets';
  import { PIANO_BANDS } from '@jambot/spectrum';
  import { plotLook } from '../plotLook.svelte.ts';
  import { harmonicBars } from '../tune/plot.ts';
  import { midiNoteName } from '../noteNames.ts';
  import type { ToneSender } from '../tune/sender.svelte.ts';
  import type { LiveCorrection } from '../tune/live-correction.svelte.ts';
  import { CORRECTION_SCALES } from '../tune/scales.ts';
  import { TONIC_NAMES } from '../noteNames.ts';
  import type { Tuner } from '../tune/tuner.svelte.ts';
  import { frequencyOf } from '@jambot/theory';

  interface Props {
    tuner: Tuner;
    /** Holds a note on the synth or a MIDI port, to tune an instrument against. */
    sender: ToneSender;
    /** Corrects the sound toward a scale, live. */
    correction: LiveCorrection;
  }

  let { tuner, sender, correction }: Props = $props();

  // The correction is told what to do whenever a setting changes.
  $effect(() => {
    correction.reference = tuner.reference;
    void [
      correction.root,
      correction.scaleId,
      correction.retuneSeconds,
      correction.limitCents,
      correction.monitor,
      correction.reference,
    ];
    correction.apply();
  });
  $effect(() => {
    void correction.loadDevices();
  });
  const RETUNES: readonly [string, number][] = [
    ['Hard', 0],
    ['50 ms', 0.05],
    ['200 ms', 0.2],
  ];
  const running = $derived(correction.status === 'running');
  const cents = (x: number) => `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(1)}`;

  $effect(() => {
    void tuner.loadDevices();
  });

  // The sound is read against the note sent, while one is held.
  $effect(() => {
    tuner.target = sender.holding ? sender.note : null;
  });
  const ports = $derived(sender.destinations.length - 1);
  const toSynth = $derived(sender.destination === 'synth');

  /** Within this many cents of a note the sound is called in tune. */
  const IN_TUNE_CENTS = 3;

  /** The references people tune to: baroque, the "verdi" A, and the usual. */
  const REFERENCES = [415, 432, 440];

  /**
   * The tuner's own bands, read in its worker, handed to cell-ui's spectrum and waterfall as they come (a row of the
   * waterfall each); cleared when it stops listening, so the waterfall starts over.
   */
  const supply = new Supplier<DbSpectrum>();
  const LOW_HZ = PIANO_BANDS.lowHz;
  const HIGH_HZ = PIANO_BANDS.highHz;
  /** The C of every octave from C1 to C8, named along the spectrum. */
  const OCTAVES = Array.from({ length: 8 }, (_, i) => ({
    name: `C${i + 1}`,
    hz: frequencyOf(12 * (i + 2)),
  }));

  /** Within this many dB of the remembered tone it is the same tone, and past `DIFFERENT_DB` another: what `timbre.ts` measured on synthetic instruments. */
  const SAME_DB = 3;
  const DIFFERENT_DB = 6;
  const BARS = { width: 300, height: 70 };
  const tone = $derived(tuner.tone);
  const bars = $derived(tone ? harmonicBars(tone.harmonics, BARS) : []);
  const difference = $derived(tuner.difference);
  const verdict = $derived(
    difference === null
      ? ''
      : difference <= SAME_DB
        ? 'the same tone'
        : difference <= DIFFERENT_DB
          ? 'a close tone'
          : 'a different tone',
  );

  const reading = $derived(tuner.reading);
  const listening = $derived(tuner.status === 'listening');
  const db = $derived(tuner.analysis?.level.db ?? -Infinity);
  $effect(() => {
    const analysis = tuner.analysis;
    if (!listening || !analysis) return supply.clear();
    supply.push({ db: analysis.bands, lowHz: LOW_HZ, perOctave: PIANO_BANDS.perOctave });
  });
  const sign = (x: number, digits: number) => (x >= 0 ? '+' : '−') + Math.abs(x).toFixed(digits);
  const frame = $derived(tuner.analysis?.frame ?? 0);
  const window = $derived(
    frame > 0 && tuner.analysis ? Math.round((frame / tuner.sampleRate) * 1000) : 0,
  );
</script>

<div class="page">
  <section class="card" aria-label="Tuner">
    <p class="message">
      Hold a note in front of a microphone, or plug an instrument in, and read how far it is from
      the nearest note. A browser asks before it lets this page listen.
    </p>
    {#if tuner.message}
      <p class="notice" role="status">{tuner.message}</p>
    {/if}
    {#if tuner.devices.length > 0}
      <label class="field">
        <span>Listen to</span>
        <select
          value={tuner.deviceId ?? ''}
          onchange={(e) => void tuner.choose(e.currentTarget.value || undefined)}
        >
          <option value="">Default</option>
          {#each tuner.devices as device (device.id)}
            <option value={device.id}>{device.label}</option>
          {/each}
        </select>
      </label>
    {/if}
    <div class="field">
      <label for="reference">A4 is</label>
      <input
        id="reference"
        type="number"
        min="400"
        max="480"
        step="0.1"
        value={tuner.reference}
        oninput={(e) => {
          const hz = e.currentTarget.valueAsNumber;
          if (hz >= 400 && hz <= 480) tuner.reference = hz;
        }}
      />
      <span class="unit">Hz</span>
      <span class="presets" role="group" aria-label="Reference pitch">
        {#each REFERENCES as hz (hz)}
          <button
            type="button"
            class="toggle"
            aria-pressed={tuner.reference === hz}
            onclick={() => (tuner.reference = hz)}>{hz}</button
          >
        {/each}
      </span>
    </div>
  </section>

  <section class="card" aria-label="Note">
    <div class="note" class:in-tune={reading !== null && Math.abs(reading.cents) <= IN_TUNE_CENTS}>
      <b class="name">{reading?.name ?? '–'}</b>
      <span class="cents">{reading ? `${sign(reading.cents, 1)} cents` : ''}</span>
    </div>
    <Gauge
      label="Distance from the note, in cents"
      from={-50}
      to={50}
      centre={0}
      value={Math.max(-50, Math.min(50, reading?.cents ?? 0))}
      fill
    />
    <div class="scale" aria-hidden="true">
      <span>flat</span><span>in tune</span><span>sharp</span>
    </div>
    <p class="detail" aria-live="off">
      {#if reading}
        {sign(reading.offsetHz, 2)} Hz from {reading.nearestHz.toFixed(2)} Hz · heard
        {reading.hz.toFixed(2)} Hz
        {#if Math.abs(reading.cents) <= IN_TUNE_CENTS}· in tune{/if}
      {:else if listening}
        Play a note.
      {:else}
        Not listening.
      {/if}
    </p>
  </section>

  <section class="card" aria-label="Send a note">
    <h3>Send a note <span class="whose">to tune an instrument by</span></h3>
    <p class="message">
      Hold a note on this device’s synth or on a channel of a MIDI port, and the tuner reads what
      comes back against it, however far off.
    </p>
    <div class="field">
      <label for="destination">To</label>
      <select
        id="destination"
        value={sender.destination}
        onchange={(e) => sender.choose(e.currentTarget.value)}
      >
        {#each sender.destinations as destination (destination.id)}
          <option value={destination.id}>{destination.name}</option>
        {/each}
      </select>
      {#if !toSynth}
        <label for="channel">Channel</label>
        <input
          id="channel"
          type="number"
          min="1"
          max="16"
          step="1"
          value={sender.channel}
          oninput={(e) => sender.setChannel(e.currentTarget.valueAsNumber)}
        />
      {/if}
    </div>
    {#if ports === 0}
      <p class="hint">To send to an instrument, connect a MIDI port under Sound, in the drawer.</p>
    {/if}
    <div class="sends">
      <b class="sent">{midiNoteName(sender.note)}</b>
      <span class="hz">{frequencyOf(sender.note, tuner.reference).toFixed(2)} Hz</span>
      <span class="steps" role="group" aria-label="Move the note">
        {#each [-12, -1, 1, 12] as step (step)}
          <button type="button" onclick={() => sender.move(step)}
            >{step > 0 ? '+' : '−'}{Math.abs(step) === 12 ? 'octave' : 'semitone'}</button
          >
        {/each}
      </span>
    </div>
    <div class="sends">
      <button
        type="button"
        class="toggle"
        aria-pressed={sender.holding}
        onclick={() => (sender.holding ? sender.release() : sender.hold())}
      >
        {sender.holding ? 'Release' : 'Hold the note'}
      </button>
      {#if !toSynth}
        <button type="button" class="quiet" onclick={() => sender.panic()}>All notes off</button>
      {/if}
    </div>
    {#if sender.message}
      <p class="notice" role="status">{sender.message}</p>
    {/if}
  </section>

  <section class="card" aria-label="Correct">
    <h3>Correct toward a scale <span class="whose">experimental</span></h3>
    <p class="message">
      Pull what is played or sung toward the notes of a scale, live. It adds a delay, and the
      tracker can be fooled. What comes out is quiet until you ask to hear it: wear headphones,
      since a microphone that hears its own output feeds back. Choose “The corrected sound” above to
      read it on the tuner.
    </p>
    <button
      type="button"
      class="primary"
      disabled={correction.status === 'starting'}
      onclick={() => (running ? correction.stop() : void correction.start())}
    >
      {running
        ? 'Stop correcting'
        : correction.status === 'starting'
          ? 'Starting…'
          : 'Start correcting'}
    </button>
    {#if correction.message}
      <p class="notice" role="status">{correction.message}</p>
    {/if}
    <div class="field">
      <label for="correct-input">Take the sound from</label>
      <select
        id="correct-input"
        disabled={running}
        value={correction.inputId ?? ''}
        onchange={(e) => (correction.inputId = e.currentTarget.value || undefined)}
      >
        <option value="">Default</option>
        {#each correction.devices as device (device.id)}
          <option value={device.id}>{device.label}</option>
        {/each}
      </select>
    </div>
    <div class="field">
      <label for="correct-root">Scale</label>
      <select
        id="correct-root"
        value={correction.root}
        onchange={(e) => (correction.root = +e.currentTarget.value)}
      >
        {#each TONIC_NAMES as name, pitchClass (pitchClass)}
          <option value={pitchClass}>{name}</option>
        {/each}
      </select>
      <select
        aria-label="Kind of scale"
        value={correction.scaleId}
        onchange={(e) => (correction.scaleId = e.currentTarget.value)}
      >
        {#each CORRECTION_SCALES as scale (scale.id)}
          <option value={scale.id}>{scale.name}</option>
        {/each}
      </select>
    </div>
    <div class="field">
      <span id="retune-label">Retune</span>
      <span class="presets" role="group" aria-labelledby="retune-label">
        {#each RETUNES as [name, seconds] (name)}
          <button
            type="button"
            class="toggle"
            aria-pressed={correction.retuneSeconds === seconds}
            onclick={() => (correction.retuneSeconds = seconds)}>{name}</button
          >
        {/each}
      </span>
    </div>
    <label class="field">
      <input type="checkbox" bind:checked={correction.monitor} />
      <span>Hear it (headphones)</span>
    </label>
    <div class="sends">
      <button
        type="button"
        disabled={correction.measuring}
        onclick={() => void correction.measure()}
      >
        {correction.measuring ? 'Measuring…' : 'Measure this device'}
      </button>
    </div>
    {#if correction.measurement}
      {@const m = correction.measurement}
      <p class="detail" aria-label="Measurement">
        Rendered {m.audioSeconds} s of sound in {Math.round(m.renderMs)} ms, {m.factor.toFixed(0)} times
        real time.
        {#if m.delayMs !== null}The sound came out {m.delayMs.toFixed(0)} ms late.{/if}
        {#if m.errorCents !== null}
          A probe at {m.probeHz.toFixed(1)} Hz came out at {m.heardHz?.toFixed(1)} Hz, {cents(
            m.errorCents,
          )} cents from the note {m.targetHz.toFixed(1)} Hz.
        {:else}
          No pitch came out.
        {/if}
      </p>
    {/if}
    {#if running}
      <p class="detail" aria-live="off">
        {#if correction.latencyMs !== null}Adds {Math.round(correction.latencyMs)} ms.{/if}
        {#if correction.heard !== null}
          Hearing {correction.heard.toFixed(1)} Hz, moving it {cents(correction.offsetCents)} cents.
        {:else}
          No pitch heard.
        {/if}
        {#if correction.load}
          Audio thread: {Math.round(correction.load.average * 100)} % on average, {Math.round(
            correction.load.peak * 100,
          )} % at most.
        {/if}
      </p>
    {/if}
  </section>

  <section class="card" aria-label="Tone">
    <h3>Tone <span class="whose">experimental</span></h3>
    <p class="message">
      What the note is made of: each harmonic’s level, how wide the note is, and a fingerprint of
      the levels to compare one sound with another by. It tells synthetic tones apart; it has not
      been tried on recorded instruments, and the fingerprint of a voice or of a filtered synth
      moves with its pitch.
    </p>
    <svg
      class="harmonics"
      viewBox="0 0 {BARS.width} {BARS.height + 16}"
      role="img"
      aria-label="Level of each harmonic, from the fundamental up"
    >
      {#each bars as bar (bar.number)}
        <rect
          class="bar"
          class:missing={!bar.present}
          x={bar.x}
          y={BARS.height - bar.height}
          width={bar.width}
          height={Math.max(bar.height, 1)}
        />
        {#if bar.present}
          <circle
            class="stretch"
            cx={bar.x + bar.width / 2 + bar.offset}
            cy={BARS.height - bar.height - 4}
            r="2"
          />
        {/if}
        <text class="tick" x={bar.x + bar.width / 2} y={BARS.height + 12}>{bar.number}</text>
      {/each}
    </svg>
    <p class="detail">
      {#if tone}
        {tone.width < 3
          ? 'Steady, with no width to speak of'
          : `Width ${tone.width.toFixed(0)} cents`}. A dot above a bar is how far sharp or flat of
        its exact multiple that harmonic is.
      {:else}
        Play a note to see its harmonics.
      {/if}
    </p>
    <div class="sends">
      <button type="button" class="toggle" disabled={!tone} onclick={() => tuner.remember()}>
        Remember this tone
      </button>
      <button
        type="button"
        class="quiet"
        disabled={!tuner.remembered}
        onclick={() => tuner.forget()}
      >
        Forget it
      </button>
    </div>
    {#if difference !== null}
      <p class="detail" aria-live="off">
        {difference.toFixed(1)} dB from the remembered tone: {verdict}.
      </p>
    {:else if tuner.remembered}
      <p class="detail">A tone is remembered. Play another to compare.</p>
    {/if}
  </section>

  <section class="card" aria-label="Spectrum">
    <div class="spectrum">
      <Spectrum
        {supply}
        lowHz={LOW_HZ}
        highHz={HIGH_HZ}
        mark="area"
        hold={false}
        look={plotLook()}
        label="Spectrum by note"
      >
        {#snippet overlay(g)}
          {#each OCTAVES as octave (octave.name)}
            <span class="tick" style:left="{g.box.x + fraction(g.x, octave.hz) * g.box.w}px"
              >{octave.name}</span
            >
          {/each}
          {#if reading}
            <i class="pitch" style:left="{g.box.x + fraction(g.x, reading.hz) * g.box.w}px"></i>
          {/if}
        {/snippet}
      </Spectrum>
    </div>
    <div class="fall">
      <Waterfall
        {supply}
        lowHz={LOW_HZ}
        highHz={HIGH_HZ}
        seconds={5}
        rowMs={50}
        look="flat"
        label="Spectrum over the last five seconds"
      />
    </div>
    <div class="level">
      <span>Level</span>
      <div
        class="meter"
        role="meter"
        aria-label="Input level"
        aria-valuemin="-90"
        aria-valuemax="0"
        aria-valuenow={Number.isFinite(db) ? Math.round(db) : -90}
      >
        <i class:hot={db > -6} style="width: {Math.min(100, Math.max(0, ((db + 90) / 90) * 100))}%"
        ></i>
      </div>
      <span class="readout">{Number.isFinite(db) ? `${Math.round(db)} dB` : '–'}</span>
    </div>
    {#if window > 0}
      <p class="hint">
        Pitch read over {window} ms of sound: a low note needs a longer stretch than a high one.
      </p>
    {/if}
    {#if tuner.inputName}
      <p class="hint">Input: {tuner.inputName}</p>
    {/if}
  </section>
</div>

<style>
  .page {
    display: grid;
    /* As wide as the view, whatever a plot in it would like. */
    grid-template-columns: minmax(0, 1fr);
    gap: 14px;
  }
  .card {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 10px;
    border: 1px solid var(--line);
    border-radius: 10px;
    padding: 12px 14px;
  }
  .message,
  .hint,
  .detail,
  .unit {
    font-size: 13px;
    color: var(--muted);
  }
  .notice {
    font-size: 14px;
    color: var(--ink);
    border-left: 3px solid var(--amber);
    padding-left: 8px;
  }
  button {
    justify-self: start;
    min-height: 38px;
    padding: 0 16px;
    border: 1px solid var(--line);
    border-radius: 19px;
    background: var(--surface);
    font-weight: 500;
  }
  .primary {
    min-height: 48px;
    padding: 0 22px;
    border: 0;
    border-radius: 24px;
    background: var(--amber);
    color: var(--on-amber);
    font-weight: 600;
    font-size: 16px;
  }
  .quiet {
    color: var(--muted);
  }
  .field {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    font-size: 14px;
  }
  .field input[type='number'],
  .field select {
    /* A device's long name never widens the card. */
    max-width: 100%;
    min-height: 34px;
    padding: 0 8px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--surface);
    color: var(--ink);
    font: inherit;
  }
  .field input[type='number'] {
    width: 6em;
    font-variant-numeric: tabular-nums;
  }
  .presets {
    display: flex;
    gap: 6px;
  }
  .toggle {
    min-height: 34px;
    padding: 0 12px;
  }
  .toggle[aria-pressed='true'] {
    background: var(--amber);
    color: var(--on-amber);
    border-color: var(--amber);
  }
  h3 {
    margin: 0;
    font-size: 14px;
    font-weight: 700;
  }
  .whose {
    font-weight: 400;
    color: var(--muted);
    margin-left: 6px;
  }
  .sends {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 10px;
  }
  .sent {
    font-size: 26px;
    font-variant-numeric: tabular-nums;
  }
  .hz {
    font-size: 13px;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }
  .steps {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .steps button {
    min-height: 34px;
    padding: 0 12px;
  }
  .note {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
  }
  .name {
    font-size: 48px;
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }
  .cents {
    font-size: 20px;
    font-variant-numeric: tabular-nums;
    color: var(--muted);
  }
  .in-tune .name,
  .in-tune .cents {
    color: var(--teal);
  }
  svg {
    width: 100%;
    display: block;
  }
  .harmonics {
    max-width: 420px;
  }
  .bar {
    fill: var(--amber);
  }
  .bar.missing {
    fill: var(--line);
  }
  .stretch {
    fill: var(--teal);
  }
  /* cell-ui's spectrum in this theme, and its waterfall dark on either, as the tuner's always was */
  .spectrum {
    position: relative;
    height: 156px;
    --cell-ui-face: var(--surface);
    --cell-ui-grid: var(--line);
    --cell-ui-ink: var(--muted);
    --cell-ui-beam: var(--amber);
  }
  .fall {
    height: 120px;
    border-radius: 6px;
    overflow: hidden;
    --cell-ui-face: #0a0e1e;
  }
  /* each octave's C, named at the top by its line, as the axis names its Hz at the foot */
  .tick {
    position: absolute;
    top: 2px;
    margin-left: 3px;
    color: var(--muted);
    font-size: 11px;
  }
  .pitch {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 2px;
    margin-left: -1px;
    background: var(--teal);
  }
  .level {
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: 13px;
    color: var(--muted);
  }
  .meter {
    flex: 1;
    height: 8px;
    border-radius: 4px;
    background: var(--line);
    overflow: hidden;
  }
  .meter i {
    display: block;
    height: 100%;
    background: var(--teal);
    transition: width 60ms linear;
  }
  .meter i.hot {
    background: var(--amber);
  }
  .scale {
    display: flex;
    justify-content: space-between;
    font-size: 11px;
    color: var(--muted);
    margin-top: -4px;
  }
  .readout {
    min-width: 4.5em;
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
</style>
