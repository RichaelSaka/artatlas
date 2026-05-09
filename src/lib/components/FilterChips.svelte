<script>
  // Connection-type filter chips. Same interactive behavior in both
  // Explore and Timeline modes: click a chip to toggle that dimension
  // out of the visible-edges set; "All" resets. Atlas.svelte's edge
  // rendering reads activeDimensions in both modes, so toggling here
  // affects which arc colors render in Timeline as well.
  import { getAtlasContext } from "$lib/state.js";

  const {
    dimensions,
    dimensionLabels,
    dimensionColors,
    activeDimensions,
    toggleDimension,
    resetDimensions,
  } = getAtlasContext();
</script>

<fieldset class="chips">
  <legend>Connection types</legend>
  <button
    class="chip-all"
    class:active={$activeDimensions.size === dimensions.length}
    on:click={resetDimensions}
  >All</button>
  {#each dimensions as dim (dim)}
    {@const on = $activeDimensions.has(dim)}
    <button
      type="button"
      class="chip-toggle"
      class:on
      style="--dot: {dimensionColors[dim]};"
      on:click={() => toggleDimension(dim)}
      aria-pressed={on}
    >
      <span class="dot" />
      {dimensionLabels[dim]}
    </button>
  {/each}
</fieldset>

<style>
  fieldset.chips {
    border: none;
    padding: 0;
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
  }
  legend {
    font-size: 0.72rem;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--fg-faint);
    margin-bottom: 0.4rem;
  }
  .chip-all {
    align-self: flex-start;
    font-size: 0.78rem;
    padding: 0.25rem 0.6rem;
  }
  .chip-toggle {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    text-align: left;
    padding: 0.35rem 0.6rem;
    font-size: 0.85rem;
    background: transparent;
    border: 1px solid var(--line);
    border-radius: var(--radius);
    color: var(--fg-faint);
  }
  .chip-toggle .dot {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: var(--line-strong);
    transition: background 150ms ease;
  }
  .chip-toggle.on {
    color: var(--fg);
    border-color: var(--line-strong);
    background: var(--bg);
  }
  .chip-toggle.on .dot {
    background: var(--dot);
  }
</style>
