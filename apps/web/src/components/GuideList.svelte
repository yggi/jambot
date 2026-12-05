<!--
  The guides of this device (#784, `GuideDeck`, `midi/guides.svelte.ts`): silent helpers the band plays beside the
  score so hardware follows it. Each in the library is listed with its settings: on in the setup in use (then a row of
  the patch above, to cross to an output), its name, what it plays, the note its device takes for no transposition,
  whether a chord holds until it changes, and a phrase's length. A guide is this device's own and never sent.
-->
<script lang="ts">
  import {
    GUIDE_FRAGMENTS,
    type GuideDeck,
    type GuideFragment,
    MIN_PHRASE_BARS,
    REFERENCES,
    type Reference,
  } from '../midi/guides.svelte.ts';

  interface Props {
    guides: GuideDeck;
    /** A guide taken out of the library: its crossings go too. */
    onremove?: (id: string) => void;
  }

  let { guides, onremove }: Props = $props();

  const fragments = Object.keys(GUIDE_FRAGMENTS) as GuideFragment[];
  let adding: GuideFragment = $state('tonic_guide');
  const active = $derived(new Set(guides.active.map((g) => g.id)));
  /** Whether a fragment strikes chords, which can hold. */
  const holds = (fragment: GuideFragment) => GUIDE_FRAGMENTS[fragment].over === 'harm';
</script>

<section class="guides" aria-label="Guides">
  <div class="bar">
    <span class="hint">Guides</span>
    <span class="hint">MIDI only, never sent: turn one on, then cross its row to an output.</span>
  </div>
  <ul>
    {#each guides.library.guides as guide (guide.id)}
      <li>
        <label class="on">
          <input
            type="checkbox"
            checked={active.has(guide.id)}
            onchange={(e) => guides.setActive(guide.id, e.currentTarget.checked)}
          />
          <span class="sr">{guide.name} in this setup</span>
        </label>
        <input
          class="name"
          aria-label="Name of {guide.name}"
          value={guide.name}
          onchange={(e) => guides.update(guide.id, { name: e.currentTarget.value })}
        />
        <span class="says" title={GUIDE_FRAGMENTS[guide.fragment].says}
          >{GUIDE_FRAGMENTS[guide.fragment].says}</span
        >
        <label>
          No transposition at
          <select
            aria-label="Reference note of {guide.name}"
            value={guide.reference}
            onchange={(e) =>
              guides.update(guide.id, { reference: Number(e.currentTarget.value) as Reference })}
          >
            {#each REFERENCES as reference (reference)}
              <option value={reference}>{reference}</option>
            {/each}
          </select>
        </label>
        {#if holds(guide.fragment)}
          <label>
            <input
              type="checkbox"
              aria-label="Hold {guide.name} until it changes"
              checked={guide.hold}
              onchange={(e) => guides.update(guide.id, { hold: e.currentTarget.checked })}
            />
            Hold until it changes
          </label>
        {/if}
        {#if guide.fragment === 'phrase_guide'}
          <label>
            Bars
            <input
              type="number"
              aria-label="Bars of a phrase of {guide.name}"
              min={MIN_PHRASE_BARS}
              max="64"
              value={guide.bars ?? 4}
              onchange={(e) => guides.update(guide.id, { bars: Number(e.currentTarget.value) })}
            />
          </label>
        {/if}
        <button
          type="button"
          class="device quiet"
          aria-label="Remove {guide.name}"
          onclick={() => {
            guides.remove(guide.id);
            onremove?.(guide.id);
          }}>×</button
        >
      </li>
    {/each}
  </ul>
  <div class="bar">
    <select aria-label="Guide to add" bind:value={adding}>
      {#each fragments as fragment (fragment)}
        <option value={fragment}>{GUIDE_FRAGMENTS[fragment].label}</option>
      {/each}
    </select>
    <button type="button" class="device" onclick={() => guides.add(adding)}>Add a guide</button>
  </div>
</section>

<style>
  .guides {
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
    width: 9em;
    max-width: 100%;
  }
  .says,
  .hint {
    color: var(--muted);
    font-size: 13px;
  }
  .says {
    flex: 1 1 12em;
    min-width: 0;
  }
  .sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  input,
  select {
    min-height: 32px;
    font: inherit;
  }
  .device {
    min-height: 36px;
    padding: 0 12px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--bg);
    color: var(--ink);
    font: inherit;
    font-size: 14px;
    cursor: pointer;
  }
</style>
