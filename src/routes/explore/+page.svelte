<script>
  import { onMount } from "svelte";
  import Atlas from "$components/Atlas.svelte";
  import Drawer from "$components/Drawer.svelte";
  import FilterChips from "$components/FilterChips.svelte";
  import ThreadPicker from "$components/explore/ThreadPicker.svelte";
  import { createAtlasState, setAtlasContext } from "$lib/state.js";
  import { buildChain } from "$lib/threads.js";

  export let data;

  const state = createAtlasState();
  setAtlasContext(state);

  const {
    selection,
    panelOpen,
    storyThread,
    storyPlaying,
    startStory,
    nextStep,
    viewMode,
    setViewMode,
  } = state;

  let pickerOpen = false;

  function openPicker() {
    pickerOpen = true;
  }
  function closePicker() {
    pickerOpen = false;
  }
  function pickThread({ detail }) {
    const built = buildChain(detail.threadId, data.nodes, data.edges);
    const ok = startStory(detail.threadId, built.chain);
    if (ok) pickerOpen = false;
  }

  // Auto-advance loop. When storyPlaying becomes true, step every PLAY_MS.
  // Falls through cleanly: nextStep() auto-pauses on reaching the end.
  const PLAY_MS = 4000;
  let playInterval = null;
  onMount(() => {
    const unsub = storyPlaying.subscribe((playing) => {
      if (playInterval) {
        clearInterval(playInterval);
        playInterval = null;
      }
      if (playing) {
        playInterval = setInterval(() => nextStep(), PLAY_MS);
      }
    });
    return () => {
      unsub();
      if (playInterval) clearInterval(playInterval);
    };
  });

  function onKey(e) {
    if (e.key === "Escape") {
      if (pickerOpen) closePicker();
      else selection.clear();
    }
  }
</script>

<div class="explore" style:grid-template-columns="280px 1fr {$panelOpen ? '420px' : '36px'}">
  <aside class="left">
    <header>
      <a class="back" href="/">← Art Atlas</a>
      <h1>Explore</h1>
      <p class="hint">
        {#if $storyThread}
          Reading a thread. Step through with the panel controls, or pan/zoom freely — Re-center brings the camera back.
        {:else if $viewMode === "timeline"}
          Scroll through time. Top → bottom: Pre-1500, 1500–1900, 1900–today. Click any node to see its connections as horizontal arcs.
        {:else}
          Hover an artwork to highlight its connections. Click to inspect.
        {/if}
      </p>
    </header>

    {#if !$storyThread}
      <fieldset class="seg" aria-label="View mode">
        <legend>View</legend>
        <button
          type="button"
          class="seg-opt"
          class:active={$viewMode === "explore"}
          on:click={() => setViewMode("explore")}
        >Explore</button>
        <button
          type="button"
          class="seg-opt"
          class:active={$viewMode === "timeline"}
          on:click={() => setViewMode("timeline")}
        >Timeline</button>
      </fieldset>

      <FilterChips />
      {#if $viewMode === "explore"}
        <button class="story-cta" on:click={openPicker}>
          Read a thread →
        </button>
      {/if}
    {:else}
      <p class="story-aside">
        Filter chips and other connection types are paused while a story is active.
        Use the panel's <strong>Exit</strong> to return to free exploration.
      </p>
    {/if}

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

{#if pickerOpen}
  <div class="picker-overlay" on:click={closePicker} role="presentation">
    <div class="picker-panel" on:click|stopPropagation role="dialog" aria-label="Pick a thread">
      <button class="picker-close" on:click={closePicker} aria-label="Close picker">×</button>
      <ThreadPicker on:pick={pickThread} />
    </div>
  </div>
{/if}

<svelte:window on:keydown={onKey} />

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
    line-height: 1.5;
  }
  .story-cta {
    align-self: flex-start;
    font-size: 0.85rem;
    padding: 0.5rem 0.85rem;
    background: var(--fg);
    color: var(--bg);
    border: 1px solid var(--fg);
    border-radius: var(--radius);
    cursor: pointer;
  }
  .story-cta:hover { background: var(--accent); border-color: var(--accent); }

  fieldset.seg {
    border: 1px solid var(--line);
    padding: 0;
    margin: 0;
    border-radius: var(--radius);
    display: flex;
    overflow: hidden;
  }
  fieldset.seg legend {
    font-size: 0.7rem;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--fg-faint);
    padding: 0 0.4rem;
    margin-left: 0.4rem;
  }
  .seg-opt {
    flex: 1;
    background: transparent;
    border: none;
    border-radius: 0;
    padding: 0.5rem 0.75rem;
    font-size: 0.85rem;
    color: var(--fg-muted);
    cursor: pointer;
  }
  .seg-opt + .seg-opt { border-left: 1px solid var(--line); }
  .seg-opt:hover { color: var(--fg); background: var(--bg-elevated); }
  .seg-opt.active {
    background: var(--fg);
    color: var(--bg);
  }
  .seg-opt.active:hover { background: var(--fg); }
  .story-aside {
    font-size: 0.82rem;
    color: var(--fg-muted);
    line-height: 1.55;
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

  .picker-overlay {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.32);
    z-index: 60;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 2rem;
    overflow-y: auto;
  }
  .picker-panel {
    position: relative;
    background: var(--bg);
    border-radius: 8px;
    box-shadow: 0 16px 48px rgba(0, 0, 0, 0.18);
    max-width: 1000px;
    width: 100%;
    max-height: 90vh;
    overflow-y: auto;
  }
  .picker-close {
    position: absolute;
    top: 0.6rem;
    right: 0.6rem;
    width: 2rem;
    height: 2rem;
    border-radius: 50%;
    border: none;
    background: rgba(255, 255, 255, 0.92);
    font-size: 1.4rem;
    line-height: 1;
    cursor: pointer;
    z-index: 1;
  }
  .picker-close:hover { background: var(--bg-elevated); }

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
