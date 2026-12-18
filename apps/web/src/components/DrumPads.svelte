<!--
  The drum pads: the kit's General MIDI notes, one pad per sound, in the
  kit's order (`KIT`), the Rhythm view's grid's rows, drawn and played by
  cell-ui's `Pads` (its decision 011: a finger each, as the keyboard's). A pad
  held, from any source, lights in teal, and one the band's own drums strike
  lights faintly, showing the rhythm as it plays.
-->
<script lang="ts">
  import { Pads } from '@yggi/cell-ui/widgets';
  import { KIT } from '../rhythmGrid.ts';

  interface Props {
    /** Notes currently held, from any source, so a pad lights whoever struck it. */
    down: ReadonlySet<number>;
    /** The band's own drum hits heard sounding right now. */
    sounding?: readonly number[];
    onnote: (note: number, velocity: number, on: boolean) => void;
  }

  let { down, sounding = [], onnote }: Props = $props();

  const band = $derived(new Set(sounding));
</script>

<div class="pads">
  <Pads
    pads={KIT}
    label="Drum pads"
    columns={4}
    sounding={down}
    shown={band}
    velocity={100}
    tint="var(--teal)"
    onnote={(e) => onnote(e.note, e.velocity, e.on)}
  />
</div>

<style>
  .pads {
    /* a pad's side: four to a row fill the column's 480 px on a phone */
    --cell-ui-unit: 64px;
  }
</style>
