<!--
  The Rhythm view (#327): the bar heard as a grid over the pads, a row for
  each sound of the kit and a column for each step of the bar, in its own
  meter, drawn by cell-ui's StepGrid. The band's hits are amber dots, never
  edited; a pattern of the person's own is teal squares, ringed amber where
  the band hits too; the step heard is lit. Watch shows it; Edit lets a tap
  on the grid, or Enter on its cursor, put a hit in or take it out; Rec
  writes what the pads play into the pattern at the step heard.
  Mine plays the pattern on this device with the band, every bar, logged as
  the person's drums as a pad struck is.
-->
<script lang="ts">
  import type { StepCell, StepEdit } from '@yggi/cell-ui/dsp';
  import { StepGrid } from '@yggi/cell-ui/widgets';
  import { plotLook } from '../plotLook.svelte.ts';
  import { type Rhythm, KIT, barHits, hasHit } from '../rhythmGrid.ts';
  import type { TracksView } from '../tracks.ts';
  import DrumPads from './DrumPads.svelte';
  import Segmented from './Segmented.svelte';

  interface Props {
    tracks: TracksView;
    /** The person's own pattern, and whether it plays here. */
    rhythm: Rhythm;
    plays: boolean;
    /** Pads held now, from any source. */
    down: ReadonlySet<number>;
    /** The band's drum hits sounding now. */
    sounding: readonly number[];
    onnote: (note: number, velocity: number, on: boolean) => void;
    ontoggle: (note: number, step: number) => void;
    onrecord: (note: number) => void;
    onplays: (plays: boolean) => void;
    onclear: () => void;
  }

  let {
    tracks,
    rhythm,
    plays,
    down,
    sounding,
    onnote,
    ontoggle,
    onrecord,
    onplays,
    onclear,
  }: Props = $props();

  type Mode = 'watch' | 'edit' | 'rec';
  const MODES = [
    { value: 'watch', text: 'Watch' },
    { value: 'edit', text: 'Edit' },
    { value: 'rec', text: '● Rec' },
  ] as const;

  let mode = $state<Mode>('watch');

  /** The bar heard, or before anything is, the middle one shown. */
  const frame = $derived(
    tracks.frame.find(
      (f) =>
        tracks.playhead !== null &&
        tracks.playhead >= f.start &&
        tracks.playhead < f.start + f.steps,
    ) ?? tracks.frame[Math.floor(tracks.frame.length / 2)],
  );
  const steps = $derived(frame?.steps ?? 16);
  const heard = $derived(frame && tracks.playhead !== null ? tracks.playhead - frame.start : null);
  const pulses = $derived(new Set((frame?.pulses ?? []).map((p) => p - (frame?.start ?? 0))));
  const drums = $derived(tracks.performers.find((p) => p.performer === 'drums'));
  const band = $derived(frame ? barHits(drums?.notes ?? [], frame.start, frame.steps) : []);

  const rows = KIT.map((sound) => sound.note);
  const labelOf = (note: number) => KIT.find((sound) => sound.note === note)?.label ?? String(note);
  /** The meter's pulses as the grid's groups: the steps from each pulse to the next. */
  const groups = $derived.by(() => {
    const at = [...pulses].filter((p) => p >= 0 && p < steps).sort((a, b) => a - b);
    if (at.length < 2 || at[0] !== 0) return undefined;
    return at.map((p, i) => (at[i + 1] ?? steps) - p);
  });
  /** Mine: group 0, ringed (outline 0) where the band hits too; the band's: group 1, ghosts never edited. */
  const cells = $derived<StepCell[]>(
    rhythm.map((hit) => ({
      row: hit.note,
      step: hit.step,
      group: 0,
      ...(hasHit(band, hit.note, hit.step) ? { outline: 0 } : {}),
    })),
  );
  const ghosts = $derived<StepCell[]>(
    band.map((hit) => ({ row: hit.note, step: hit.step, group: 1 })),
  );
  const marks = {
    shapes: ['square', 'dot'],
    colours: ['var(--source-0)', 'var(--amber)'],
    alphas: [1, 0.75],
    outlines: ['var(--amber)'],
    ghosts: 1,
  } as const;
  /** An edit is a tap: a hit put in or taken out at the step it starts on. */
  const edit = (e: StepEdit) => {
    if ((e.kind === 'set') !== hasHit(rhythm, e.row, e.step)) ontoggle(e.row, e.step);
  };
  const describe = (note: number, step: number) => {
    const mine = hasHit(rhythm, note, step);
    const theirs = hasHit(band, note, step);
    const what = [mine ? 'mine' : '', theirs ? 'the band' : ''].filter(Boolean).join(' and ');
    return `${labelOf(note)}, step ${step + 1}${what ? `: ${what}` : ''}${step === heard ? ', heard' : ''}`;
  };

  const pad = (note: number, velocity: number, on: boolean) => {
    onnote(note, velocity, on);
    if (on && mode === 'rec') onrecord(note);
  };
  const doing = $derived(
    mode === 'edit'
      ? 'Tap a step to set it'
      : mode === 'rec'
        ? 'Recording: the pads write into the bar'
        : `${steps} steps`,
  );
</script>

<div class="rhythm">
  <div class="top">
    <span class="doing">{doing}</span>
    <div class="modes">
      <Segmented label="The grid" value={mode} options={MODES} onselect={(m: Mode) => (mode = m)} />
    </div>
    <button
      type="button"
      class="chip"
      aria-pressed={plays}
      title="Play my pattern here, with the band"
      onclick={() => onplays(!plays)}>▶ Mine</button
    >
    <button type="button" class="chip" disabled={rhythm.length === 0} onclick={onclear}
      >Clear</button
    >
  </div>

  <div class="grid" class:editing={mode === 'edit'}>
    <StepGrid
      {rows}
      {steps}
      {cells}
      {ghosts}
      {groups}
      heard={heard ?? undefined}
      keys="labels"
      keysWidth="62px"
      name={labelOf}
      {describe}
      {marks}
      look={plotLook()}
      label="The bar, a row for each sound"
      {...mode === 'edit' ? { onedit: edit } : {}}
    />
  </div>

  <div class="pads">
    <DrumPads {down} {sounding} onnote={pad} />
  </div>
</div>

<style>
  .rhythm {
    display: grid;
    grid-template-rows: auto minmax(160px, 1fr) auto;
    gap: 8px;
    height: 100%;
    min-height: 0;
  }
  .top {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    color: var(--muted);
  }
  .doing {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .modes {
    flex: none;
  }
  .modes :global(button) {
    min-height: 34px;
    padding: 0 8px;
    font-size: 12px;
  }
  .chip {
    flex: none;
    height: 34px;
    padding: 0 9px;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--surface);
    color: var(--muted);
    font-size: 12px;
    font-weight: 700;
  }
  .chip[aria-pressed='true'] {
    border-color: var(--teal);
    background: var(--teal-bg);
    color: var(--teal);
  }
  .chip:disabled {
    opacity: 0.4;
  }
  .grid {
    min-height: 0;
    border: 1px solid var(--line);
    border-radius: 12px;
    overflow: hidden;
    /* cell-ui's grid in this theme: the surface, its lines, the step heard amber */
    --cell-ui-face: var(--surface);
    --cell-ui-grid: var(--line);
    --cell-ui-ink: var(--muted);
    --cell-ui-beam: var(--amber);
  }
  .grid:not(.editing) :global(.grid) {
    cursor: default;
  }
  .pads :global(.pads) {
    grid-template-columns: repeat(4, 1fr);
  }
  .pads :global(.pad) {
    min-height: 64px;
  }
  @media (max-height: 500px) and (orientation: landscape),
    (pointer: coarse) and (orientation: landscape) {
    .rhythm {
      grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr);
      grid-template-rows: auto minmax(0, 1fr);
    }
    .top {
      grid-column: span 2;
    }
    .pads :global(.pad) {
      min-height: 0;
      height: 100%;
    }
    .pads :global(.pads) {
      height: 100%;
    }
  }
</style>
