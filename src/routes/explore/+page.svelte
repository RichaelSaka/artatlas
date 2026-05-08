<script>
  import Atlas from "$components/Atlas.svelte";
  import Drawer from "$components/Drawer.svelte";
  import FilterChips from "$components/FilterChips.svelte";
  import { createAtlasState, setAtlasContext } from "$lib/state.js";

  export let data;

  const state = createAtlasState();
  setAtlasContext(state);

  const { selection, panelOpen } = state;
</script>

<div class="explore" style:grid-template-columns="280px 1fr {$panelOpen ? '420px' : '36px'}">
  <aside class="left">
    <header>
      <a class="back" href="/">← Art Atlas</a>
      <h1>Explore</h1>
      <p class="hint">Hover an artwork to highlight its connections. Click to inspect.</p>
    </header>

    <FilterChips />

    <footer>
      <p class="meta">
        {data.nodes.length} artworks · {data.edges.length} connections
      </p>
    </footer>
  </aside>

  <section class="canvas">
    <Atlas nodes={data.nodes} edges={data.edges} />
  </section>

  <Drawer nodes={data.nodes} edges={data.edges} />
</div>

<svelte:window on:keydown={(e) => { if (e.key === "Escape") selection.clear(); }} />

<style>
  .explore {
    display: grid;
    height: 100vh;
    width: 100vw;
    transition: grid-template-columns 240ms ease;
  }
  aside.left {
    border-right: 1px solid var(--line);
    padding: 1.25rem;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 1.5rem;
    background: var(--bg);
  }
  aside.left header { display: flex; flex-direction: column; gap: 0.4rem; }
  aside.left h1 {
    font-size: 1.5rem;
    margin: 0.2rem 0 0;
  }
  .back {
    text-decoration: none;
    color: var(--fg-faint);
    font-size: 0.78rem;
    text-transform: uppercase;
    letter-spacing: 0.08em;
  }
  .hint {
    font-size: 0.85rem;
    color: var(--fg-muted);
    margin: 0;
  }
  aside.left footer { margin-top: auto; }
  .meta {
    font-size: 0.72rem;
    color: var(--fg-faint);
    text-transform: uppercase;
    letter-spacing: 0.06em;
    margin: 0;
  }
  section.canvas {
    position: relative;
    overflow: hidden;
    min-width: 0;
  }
  @media (max-width: 720px) {
    .explore {
      grid-template-columns: 1fr !important;
      grid-template-rows: auto 1fr auto;
    }
    aside.left {
      border-right: none;
      border-bottom: 1px solid var(--line);
      max-height: 30vh;
    }
  }
</style>
