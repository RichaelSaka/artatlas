<script>
  import { onMount } from "svelte";
  import Atlas from "$components/Atlas.svelte";
  import Drawer from "$components/Drawer.svelte";
  import FilterChips from "$components/FilterChips.svelte";
  import ThreadPicker from "$components/explore/ThreadPicker.svelte";
  import Tutorial from "$components/Tutorial.svelte";
  import {
    createAtlasState,
    setAtlasContext,
    LEFT_PANEL,
    RIGHT_PANEL,
    PANEL_RAIL_PX,
  } from "$lib/state.js";
  import { buildChain } from "$lib/threads.js";

  export let data;

  const state = createAtlasState();
  setAtlasContext(state);

  const {
    selection,
    panelOpen,
    togglePanel,
    storyThread,
    storyPlaying,
    startStory,
    nextStep,
    viewMode,
    setViewMode,
    leftPanelOpen,
    leftPanelWidth,
    rightPanelWidth,
    toggleLeftPanel,
    setLeftPanelWidth,
    setRightPanelWidth,
  } = state;

  // Drag-to-resize. pointermove/up are bound on window so the drag survives
  // even if the cursor leaves the thin handle strip mid-drag.
  function startResize(side, e) {
    e.preventDefault();
    const startX = e.clientX;
    const startW = side === "left" ? $leftPanelWidth : $rightPanelWidth;
    // dragging the handle right grows the left panel and shrinks the right.
    const sign = side === "left" ? 1 : -1;
    const setter = side === "left" ? setLeftPanelWidth : setRightPanelWidth;

    function onMove(ev) {
      setter(startW + sign * (ev.clientX - startX));
    }
    function onUp() {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    }
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
  }

  $: leftCol = $leftPanelOpen ? $leftPanelWidth : PANEL_RAIL_PX;
  $: rightCol = $panelOpen ? $rightPanelWidth : PANEL_RAIL_PX;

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

  // Onboarding tutorial. Auto-opens on first visit only — the
  // localStorage flag is the one-shot record. The Help button in the
  // sidebar footer ignores the flag, so users can re-read the guide
  // anytime. Wrapped in try/catch because some browser modes (Safari
  // private, embedded webviews) throw on localStorage access.
  //
  // Versioned key: bump the suffix when the tutorial content changes
  // meaningfully, so users who already passed the previous version see
  // the new one on next visit. Currently v2 (added Geographical steps,
  // added "Pick a node" reset).
  const TUTORIAL_KEY = "artatlas-tutorial-seen-v2";
  let tutorialOpen = false;
  function openTutorial() {
    tutorialOpen = true;
  }
  function closeTutorial() {
    tutorialOpen = false;
    if (typeof localStorage !== "undefined") {
      try { localStorage.setItem(TUTORIAL_KEY, "1"); } catch (_) { /* noop */ }
    }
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
    // Auto-open the tutorial on first visit. localStorage isn't available
    // during SSR; onMount only runs on the client so the access is safe.
    if (typeof localStorage !== "undefined") {
      try {
        if (!localStorage.getItem(TUTORIAL_KEY)) tutorialOpen = true;
      } catch (_) { /* private mode etc. — just skip auto-open */ }
    }
    return () => {
      unsub();
      if (playInterval) clearInterval(playInterval);
    };
  });

  function onKey(e) {
    if (e.key === "Escape") {
      // Tutorial owns Esc when open — don't also clear selection or
      // dismiss other overlays underneath it.
      if (tutorialOpen) return;
      if (pickerOpen) closePicker();
      else selection.clear();
    }
  }
</script>

<div class="explore" style:grid-template-columns="{leftCol}px 1fr {rightCol}px">
  <aside class="left" class:collapsed={!$leftPanelOpen}>
    <button
      class="rail-toggle left-rail-toggle"
      on:click={toggleLeftPanel}
      aria-label={$leftPanelOpen ? "Collapse sidebar" : "Expand sidebar"}
      aria-expanded={$leftPanelOpen}
      title={$leftPanelOpen ? "Collapse sidebar" : "Expand sidebar"}
    >
      <span class="chevron" aria-hidden="true">{$leftPanelOpen ? "‹" : "›"}</span>
    </button>

    {#if $leftPanelOpen}
      <header>
        <a class="back" href="/">← Art Atlas</a>
        <h1>Explore</h1>
        <p class="hint">
          {#if $storyThread}
            Reading a thread. Step through with the panel controls, or pan/zoom freely — Re-center brings the camera back.
          {:else if $viewMode === "timeline"}
            ↓ Scroll the canvas to walk through time. Top → bottom: Pre-1500, 1500–1900, 1900–today. Click any node to see its connections as horizontal arcs.
          {:else if $viewMode === "map"}
            Works grouped by culture on a world map. Pan and zoom to explore; click any node to see its connections as arcs across regions.
          {:else}
            Hover an artwork to highlight its connections. Click to inspect.
          {/if}
        </p>
      </header>

      {#if !$storyThread}
        <div class="seg-wrap" role="group" aria-label="View mode">
          <span class="seg-label">View</span>
          <div class="seg">
            <button
              type="button"
              class="seg-opt"
              class:active={$viewMode === "explore"}
              on:click={() => setViewMode("explore")}
            >Multi-relational</button>
            {#if $viewMode === "explore"}
              <button
                type="button"
                class="seg-opt seg-sub"
                on:click={openPicker}
              >
                <span class="sub-marker" aria-hidden="true">└</span>
                Narrative →
              </button>
            {/if}
            <button
              type="button"
              class="seg-opt"
              class:active={$viewMode === "timeline"}
              on:click={() => setViewMode("timeline")}
            >Temporal</button>
            <button
              type="button"
              class="seg-opt"
              class:active={$viewMode === "map"}
              on:click={() => setViewMode("map")}
            >Geographical</button>
          </div>
        </div>

        <FilterChips />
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
        <button
          class="help-btn"
          type="button"
          on:click={openTutorial}
          aria-label="Open tutorial"
          title="How to use Art Atlas"
        >?</button>
      </footer>
    {/if}

    {#if $leftPanelOpen}
      <div
        class="resize-handle resize-handle-right"
        on:pointerdown={(e) => startResize("left", e)}
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize sidebar"
      ></div>
    {/if}
  </aside>

  <section class="canvas">
    <Atlas nodes={data.nodes} edges={data.edges} />
    {#if $panelOpen}
      <div
        class="resize-handle resize-handle-canvas-right"
        on:pointerdown={(e) => startResize("right", e)}
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize detail panel"
      ></div>
    {/if}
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

<Tutorial open={tutorialOpen} on:close={closeTutorial} />

<svelte:window on:keydown={onKey} />

<style>
  .explore {
    display: grid;
    height: 100vh;
    width: 100vw;
  }
  aside.left {
    position: relative;
    border-right: 1px solid var(--line);
    padding: 1.25rem;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 1.5rem;
    background: var(--bg);
  }
  aside.left.collapsed {
    padding: 0;
    overflow: hidden;
  }

  /* Collapse rail (matches Drawer.svelte's pattern). On the LEFT panel
     the chevron points outward (›) when closed and inward (‹) when open. */
  .rail-toggle {
    position: absolute;
    top: 0.6rem;
    right: 0.4rem;
    width: 1.6rem;
    height: 1.6rem;
    display: flex;
    align-items: center;
    justify-content: center;
    background: transparent;
    border: 1px solid var(--line);
    border-radius: 999px;
    color: var(--fg-muted);
    font-size: 1rem;
    line-height: 1;
    cursor: pointer;
    z-index: 4;
    padding: 0;
  }
  .rail-toggle:hover { background: var(--bg-elevated); color: var(--fg); }
  aside.left.collapsed .rail-toggle {
    /* When collapsed the rail itself is the affordance; center the toggle. */
    top: 0.6rem;
    right: 50%;
    transform: translateX(50%);
  }

  /* Drag-to-resize affordance. 6px wide so it's grabbable; visual line is
     thinner via ::after. Sits flush with the panel's outer edge. */
  .resize-handle {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 6px;
    cursor: col-resize;
    z-index: 5;
    background: transparent;
    transition: background 120ms ease;
  }
  .resize-handle::after {
    content: "";
    position: absolute;
    top: 0;
    bottom: 0;
    left: 50%;
    width: 1px;
    background: transparent;
    transition: background 120ms ease;
  }
  .resize-handle:hover::after,
  .resize-handle:active::after { background: var(--accent); }
  .resize-handle-right { right: -3px; }
  .resize-handle-canvas-right { right: -3px; }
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

  /* Was a <fieldset> + <legend> — the legend's default browser rendering
     overlaps the fieldset's top border, which clipped the buttons on
     deployed builds where font metrics differed slightly. A div with a
     plain label above sidesteps that quirk entirely. */
  .seg-wrap {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
  }
  .seg-label {
    font-size: 0.7rem;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--fg-faint);
  }
  .seg {
    border: 1px solid var(--line);
    border-radius: var(--radius);
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .seg-opt {
    background: transparent;
    border: none;
    border-radius: 0;
    padding: 0.55rem 0.85rem;
    font-size: 0.85rem;
    color: var(--fg-muted);
    cursor: pointer;
    text-align: left;
  }
  .seg-opt + .seg-opt { border-top: 1px solid var(--line); }
  .seg-opt:hover { color: var(--fg); background: var(--bg-elevated); }
  .seg-opt.active {
    background: var(--fg);
    color: var(--bg);
  }
  .seg-opt.active:hover { background: var(--fg); }

  /* Nested sub-action: only meaningful while Multi-relational is active.
     Indented + smaller so the hierarchy reads at a glance, with an L-shape
     glyph hinting "child of the row above". */
  .seg-opt.seg-sub {
    padding: 0.45rem 0.85rem 0.45rem 1.4rem;
    font-size: 0.78rem;
    color: var(--fg-muted);
    background: var(--bg-elevated);
    display: flex;
    align-items: center;
    gap: 0.45rem;
  }
  .seg-opt.seg-sub:hover {
    color: var(--bg);
    background: var(--fg);
  }
  .sub-marker {
    color: var(--fg-faint);
    font-size: 0.85rem;
    line-height: 1;
  }
  .seg-opt.seg-sub:hover .sub-marker { color: var(--bg); }
  .story-aside {
    font-size: 0.82rem;
    color: var(--fg-muted);
    line-height: 1.55;
    margin: 0;
  }
  aside.left footer {
    margin-top: auto;
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 0.5rem;
  }
  .meta {
    font-size: 0.72rem;
    color: var(--fg-faint);
    text-transform: uppercase;
    letter-spacing: 0.06em;
    margin: 0;
  }
  /* Help button: same 1.6rem circular footprint as the rail-toggle so the
     footer's tertiary control reads at the same visual weight. Lives next
     to the meta line because the top-right is already taken by the
     sidebar-collapse chevron. */
  .help-btn {
    flex-shrink: 0;
    width: 1.6rem;
    height: 1.6rem;
    display: flex;
    align-items: center;
    justify-content: center;
    background: transparent;
    border: 1px solid var(--line);
    border-radius: 999px;
    color: var(--fg-muted);
    font-size: 0.85rem;
    line-height: 1;
    font-family: inherit;
    cursor: pointer;
    padding: 0;
  }
  .help-btn:hover { background: var(--bg-elevated); color: var(--fg); }
  .help-btn:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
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
    /* Resize + collapse don't make sense in the stacked mobile layout. */
    .resize-handle, .rail-toggle { display: none; }
    aside.left.collapsed { padding: 1.25rem; overflow-y: auto; }
  }
</style>
