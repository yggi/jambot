<!--
  The bridges this setup takes (#785, `BridgeDeck`, `session/bridges.svelte.ts`): each bridge-in row of the patch above,
  with how it plays, stamped at its time plus the buffer (the default, so a phrase keeps its shape) or as heard (for a
  controller turned by hand), and how many of its messages came too late for their moment and were played at once.
  Shown while a session carries bridges; the patch's own chips take a bridge and its "Offer an output…" offers one.
-->
<script lang="ts">
  import { BRIDGE_BUFFER } from '@jambot/session';
  import type { BridgeDeck, BridgeTiming } from '../session/bridges.svelte.ts';

  interface Props {
    bridges: BridgeDeck;
    /** The bridges the setup takes, by name: its bridge-in rows. */
    taken: readonly string[];
  }

  let { bridges, taken }: Props = $props();

  const buffer = `${Math.round(BRIDGE_BUFFER * 1000)} ms`;
</script>

<section class="bridges" aria-label="Bridges">
  <div class="bar">
    <span class="hint">Bridges</span>
    <span class="hint"
      >Another player’s MIDI, through the host: take one from its chip above, then cross its row.</span
    >
  </div>
  {#if taken.length}
    <ul>
      {#each taken as name (name)}
        <li>
          <span class="name">{name}</span>
          <label>
            Plays
            <select
              aria-label="How {name} plays"
              value={bridges.timing[name] ?? 'stamped'}
              onchange={(e) => bridges.setTiming(name, e.currentTarget.value as BridgeTiming)}
            >
              <option value="stamped">in time, {buffer} behind</option>
              <option value="heard">as heard</option>
            </select>
          </label>
          {#if bridges.late[name]}
            <span class="late" title="Played at once, after their moment"
              >{bridges.late[name]} late</span
            >
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
</section>

<style>
  .bridges {
    display: grid;
    gap: 10px;
    min-width: 0;
    padding: 10px;
    border: 1px solid var(--line);
    border-radius: 12px;
  }
  ul {
    display: grid;
    gap: 8px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li,
  .bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 10px;
    min-width: 0;
    font-size: 14px;
  }
  .name {
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  .hint {
    color: var(--muted);
    font-size: 13px;
  }
  .late {
    color: var(--amber);
    font-size: 13px;
  }
</style>
