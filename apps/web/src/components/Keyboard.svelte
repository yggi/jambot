<!--
  The on-screen keyboard: C4 to E5, or the keys it is given, such as a
  scale's notes alone (`scaleLayout`), drawn and played by cell-ui's `Keys`
  (its decision 011: a finger each, a finger sliding striking each key it
  crosses). A dot marks a note of the scale it is given, the melodic scale
  the lead walks over the key (#209). A key held, from any source, or
  sounding, the band's lead, lights in its pitch's colour (`pitch.ts`), and
  one this person holds here is ringed in teal.
-->
<script lang="ts">
  import { Keys, keysAcross } from '@yggi/cell-ui/widgets';
  import { type KeyLayout, keyboardLayout } from '@yggi/webmidi/core';
  import { KEYBOARD_HIGH, KEYBOARD_LOW } from '../keyboard.ts';
  import { pitchColour } from '../pitch.ts';

  interface Props {
    /** Notes currently held, from any source, so a key lights whoever struck it. */
    down: ReadonlySet<number>;
    /** The notes to mark, as pitch classes 0–11, C = 0: the lead's melodic scale over the key. */
    scale?: readonly number[];
    /** The band's own lead notes heard sounding right now. */
    sounding?: readonly number[];
    onnote: (note: number, velocity: number, on: boolean) => void;
    /** The keys, where not the piano's from C4 to E5. */
    keys?: readonly KeyLayout[];
    /** Whether each key says its note's name. */
    named?: boolean;
  }

  let {
    down,
    scale = [],
    sounding = [],
    onnote,
    keys = keyboardLayout(KEYBOARD_LOW, KEYBOARD_HIGH),
    named = false,
  }: Props = $props();

  const NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
  const nameOf = (note: number) => NAMES[note % 12]! + (Math.floor(note / 12) - 1);

  // each key named on it, or none (cell-ui would name the Cs)
  const placed = $derived(
    keysAcross(keys).map((k) => ({ ...k, label: named ? nameOf(k.note) : '' })),
  );
  const lit = $derived(new Set([...down, ...sounding]));
  const marked = $derived(
    new Set(keys.filter((k) => scale.includes(k.note % 12)).map((k) => k.note)),
  );
  // C4's octave the middle one, as the other views colour a note
  const colourOf = (note: number) => pitchColour(note % 12, Math.floor(note / 12) - 5);
</script>

<Keys
  keys={placed}
  sounding={lit}
  {marked}
  velocity={100}
  name={nameOf}
  {colourOf}
  tint="var(--teal)"
  height="var(--keys-height, 100px)"
  label="On-screen keyboard"
  onnote={(e) => onnote(e.note, e.velocity, e.on)}
/>
