<!--
  The roll: the lead's notes over the keys that play them (#327), drawn by
  cell-ui's roll falling onto the keys' own places (`keysAcross`), so its
  columns are the keys under it. The steps ahead are above the line of the
  step heard, falling toward it, and those played below it, faded; the
  band's notes ahead are hollow (foreseen, as the band means to play them).
  Every note is filled in its pitch's colour, shaped by its voice as the Mix
  view's roll shapes it (`SHAPES`: the lead's a chevron pointing the way it
  falls, the chords' a pill, the bass's a block) and outlined in who played
  it, the band's voice's shade or a player's colour; the band's other voices
  lie faint behind the lead where the keys reach them; a faint column marks
  each note of the scale, and a dashed line each bar's start. A note above
  the keys is a thin mark at the right edge, one below them at the left, so
  a person sees which way to move the octave (`rollView.ts`).
-->
<script lang="ts">
  import type { NoteEvent } from '@yggi/cell-ui/dsp';
  import { Roll, keysAcross } from '@yggi/cell-ui/widgets';
  import { plotLook } from '../plotLook.svelte.ts';
  import type { KeyLayout } from '@yggi/webmidi/core';
  import { rollMarks, rollView } from '../rollView.ts';

  interface Props {
    keys: readonly KeyLayout[];
    notes: readonly NoteEvent[];
    /** The step heard. */
    playhead: number;
    /** Where bars start, in steps. */
    bars: readonly number[];
    /** The scale's notes, as pitch classes: their columns are marked. */
    scale?: readonly number[];
    label: string;
  }

  let { keys, notes, playhead, bars, scale = [], label }: Props = $props();

  const places = $derived(keysAcross(keys));
  const marks = $derived(rollMarks(playhead, bars, keys, scale));
</script>

<!-- (a picture, not a control: inert, so the roll's own view slider is neither a stop nor a name) -->
<div class="roll" role="img" aria-label={label}>
  <div class="inert" inert>
    <Roll
      {notes}
      view={rollView(playhead)}
      direction="down"
      keys={false}
      {places}
      {marks}
      ticks="none"
      look={plotLook()}
    />
  </div>
</div>

<style>
  .roll {
    width: 100%;
    height: 100%;
    border: 1px solid var(--line);
    border-bottom: 0;
    border-radius: 10px 10px 0 0;
    overflow: hidden;
    /* cell-ui's roll in this theme: the surface, its lines, the line of the step heard amber */
    --cell-ui-face: var(--surface);
    --cell-ui-grid: var(--line);
    --cell-ui-ink: var(--muted);
    --cell-ui-beam: var(--amber);
    --cell-ui-marker: var(--amber);
  }
  /* a picture, not a control: no zoom or pan of its own, and a finger on it scrolls the page */
  .inert {
    height: 100%;
    pointer-events: none;
  }
</style>
