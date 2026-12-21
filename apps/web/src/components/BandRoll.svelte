<!--
  The band's roll: every voice's notes over the bars shown, on one grid
  (`bandRoll.ts`), drawn by cell-ui's roll on rows the band places. The fill
  is the pitch, the shape is the role (the lead's chevrons, the chords'
  pills, the bass's blocks, the drums' squares) and the outline is who plays
  it, kept off the fill by a halo of the ground. The drums lie in a strip of
  three rows at the foot, and the bar the Muse took a motif from is ringed,
  dashed, in its player's colour. What was played before the step heard is
  dimmed, and a voice that doesn't sound here is fainter still. It fills the
  room it is given, and draws in pixels of that room, so a chevron stays a
  chevron at any size.
-->
<script lang="ts">
  import { Roll } from '@yggi/cell-ui/widgets';
  import { plotLook } from '../plotLook.svelte.ts';
  import { bandPlot, bandRoll } from '../bandRoll.ts';
  import type { TracksView } from '../tracks.ts';

  interface Props {
    tracks: TracksView;
    /** What names the roll to a screen reader. */
    label: string;
  }

  let { tracks, label }: Props = $props();

  const plot = $derived(bandPlot(bandRoll(tracks), tracks.span));
</script>

<!-- (a picture, not a control: inert, so the roll's own view slider is neither a stop nor a name) -->
<div class="room" role="img" aria-label={label}>
  <div class="inert" inert>
    <Roll
      notes={plot.notes}
      view={plot.view}
      rows={plot.rows}
      marks={plot.marks}
      keys={false}
      ticks="none"
      look={plotLook()}
    />
  </div>
</div>

<style>
  .room {
    position: relative;
    min-height: 180px;
    height: 100%;
    border-radius: 12px;
    border: 1px solid var(--line);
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
    position: absolute;
    inset: 0;
    pointer-events: none;
  }
</style>
