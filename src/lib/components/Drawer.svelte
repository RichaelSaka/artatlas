<script>
  // Persistent right-side detail panel (replaces the old overlay drawer).
  // Layout: occupies a fixed column in /explore's grid; collapsing it shrinks
  // the column and the graph reflows into the freed space.
  //
  // Borrowed structure from aztec-gods/pantheon/GodInfo.svelte:
  //   - panel always present in flow
  //   - "Hide" / clear control on its header
  //   - empty-state copy when nothing is selected
  // The expand/collapse rail is our addition (the user wanted full-width graph
  // on demand). The visual style follows Art Atlas's existing palette.

  import { getAtlasContext } from "$lib/state.js";
  import { THREADS, AXIS_LABEL, axisValue } from "$lib/threads.js";

  export let nodes = [];
  export let edges = [];

  const {
    selection,
    interaction,
    panelOpen,
    togglePanel,
    storyThread,
    storyChain,
    storyStep,
    storyPlaying,
    nextStep,
    prevStep,
    togglePlay,
    exitStory,
  } = getAtlasContext();

  $: thread = $storyThread ? THREADS.find((t) => t.id === $storyThread) : null;

  $: byId = new Map(nodes.map((n) => [n.id, n]));
  $: node = $selection != null ? byId.get($selection) : null;

  // The edge that walked us from the previous step to the current one. This
  // is the connective tissue that turns "here are 8 nodes" into a story —
  // every transition has a stated reason (templated at build time, not
  // generated). For step 0 there is no transition; we show the artist or
  // an opening cue instead. The walk picks thread-eligible edges only,
  // so any edge between consecutive chain ids is the one we want.
  $: transitionEdge = (() => {
    if (!thread || $storyStep === 0 || $storyChain.length < 2) return null;
    const prev = $storyChain[$storyStep - 1];
    const cur = $storyChain[$storyStep];
    if (!prev || !cur) return null;
    return edges.find(
      (e) =>
        (e.source === prev.id && e.target === cur.id) ||
        (e.source === cur.id && e.target === prev.id)
    );
  })();
  $: atLastStep = thread && $storyChain.length > 0 && $storyStep === $storyChain.length - 1;
  $: prevNode = thread && $storyStep > 0 ? $storyChain[$storyStep - 1] : null;

  // Axis shift: the per-thread "non-thread" field (artist→dated,
  // culture→medium, etc.) — what's varying while the thread is held
  // constant. Surface it as "Date: 1898 → 1903" so each step names what
  // actually moved, complementing the reason text (which states what
  // stayed the same). Hide if values are equal (no story value).
  $: axisShift = (() => {
    if (!thread || !node || !prevNode) return null;
    const prev = axisValue(prevNode, thread.axis);
    const cur = axisValue(node, thread.axis);
    if (!prev || !cur || prev === cur) return null;
    return { label: AXIS_LABEL[thread.axis] || thread.axis, prev, cur };
  })();

  // For the very first step, an opening axis cue: "Date: 1898" lets the
  // user see the starting value of whatever field is going to vary.
  $: openingAxis = (() => {
    if (!thread || !node || $storyStep !== 0) return null;
    const v = axisValue(node, thread.axis);
    if (!v) return null;
    return { label: AXIS_LABEL[thread.axis] || thread.axis, value: v };
  })();

  // Connections: edges incident to the selected node, sorted strongest first.
  $: incident = node
    ? edges
        .filter((e) => e.source === node.id || e.target === node.id)
        .map((e) => ({
          other: byId.get(e.source === node.id ? e.target : e.source),
          weight: e.weight,
          reason: e.reason,
        }))
        .filter((c) => c.other)
        .sort((a, b) => b.weight - a.weight)
    : [];
</script>

<aside class="panel" class:collapsed={!$panelOpen}>
  <button
    class="rail-toggle"
    on:click={togglePanel}
    aria-label={$panelOpen ? "Collapse detail panel" : "Expand detail panel"}
    aria-expanded={$panelOpen}
    title={$panelOpen ? "Collapse panel" : "Expand panel"}
  >
    <span class="chevron" aria-hidden="true">{$panelOpen ? "›" : "‹"}</span>
  </button>

  {#if $panelOpen}
    {#if thread && $storyChain.length}
      <!-- Story header: thread + framing + step controls. Sits above the
           regular detail body, which auto-tracks $selection (set by the
           story step). When story exits, this whole block disappears. -->
      <section class="story-head" style:--accent={thread.color}>
        <div class="story-top">
          <span class="story-eyebrow">
            <span class="story-dot" aria-hidden="true" />
            Reading {thread.label.toLowerCase()}
          </span>
          <button class="story-exit" on:click={exitStory} aria-label="Exit story">Exit</button>
        </div>
        <p class="story-framing">{thread.framing}</p>

        <p class="story-counter">
          Step <strong>{$storyStep + 1}</strong> of {$storyChain.length}
        </p>
        <ul class="story-progress" aria-hidden="true">
          {#each $storyChain as _, i (i)}
            <li class:passed={i < $storyStep} class:current={i === $storyStep} />
          {/each}
        </ul>

        <div class="story-controls">
          <button class="ctrl" on:click={prevStep} disabled={$storyStep === 0} aria-label="Previous step">‹ Prev</button>
          <button class="ctrl ctrl-play" class:playing={$storyPlaying} on:click={togglePlay} aria-label={$storyPlaying ? "Pause" : "Play"}>
            {$storyPlaying ? "❚❚ Pause" : "▶ Play"}
          </button>
          <button class="ctrl" on:click={nextStep} disabled={$storyStep === $storyChain.length - 1} aria-label="Next step">Next ›</button>
        </div>

        {#if atLastStep}
          <p class="story-end">End of this thread.</p>
        {/if}
      </section>
    {/if}

    {#if thread && node && $storyStep === 0}
      <!-- Step 0 has no incoming edge; instead, an opening cue that names
           the starting work and the starting value of the axis that's
           about to vary. Brief on purpose — the framing sentence in the
           story header is doing the heavier lift. -->
      <section class="story-transition opening">
        <p class="transition-eyebrow">Beginning</p>
        <p class="transition-text">
          We start with <em>{node.title}</em>{#if node.artist} by {node.artist}{/if}.
        </p>
        {#if openingAxis}
          <p class="transition-shift">
            <span class="shift-label">Starting {openingAxis.label.toLowerCase()}:</span>
            {openingAxis.value}
          </p>
        {/if}
      </section>
    {/if}

    {#if thread && transitionEdge && prevNode}
      <!-- The connective tissue: how we arrived at this step from the last.
           reason text is precomputed in build-graph.mjs (no on-the-fly LLM
           prose); same string surfaced in /explore's connections list.
           The shift line below names what *changed* — the per-thread axis
           — so each step states both what stayed and what moved. -->
      <section class="story-transition">
        <p class="transition-eyebrow">From <em>{prevNode.title}</em></p>
        <p class="transition-text">{transitionEdge.reason}</p>
        {#if axisShift}
          <p class="transition-shift">
            <span class="shift-label">{axisShift.label} shifts:</span>
            {axisShift.prev} <span class="arrow">→</span> {axisShift.cur}
          </p>
        {/if}
      </section>
    {/if}

    {#if node}
      {#if !thread}
        <header class="head">
          <span class="eyebrow">Detail</span>
          <button class="hide" on:click={() => selection.clear()} aria-label="Clear selection">Hide</button>
        </header>
      {/if}

      <div class="thumb">
        <img src="/thumbs-large/{node.id}.jpg" alt={node.title} />
      </div>

      <div class="body">
        <div class="meta-line">
          <span class="chip">{node.classification}</span>
          {#if node.dated}<span class="chip">{node.dated}</span>{/if}
        </div>

        <h2>{node.title}</h2>
        {#if node.artist}
          <p class="artist">{node.artist}</p>
        {/if}

        <dl class="meta">
          {#if node.culture}<dt>Culture</dt><dd>{node.culture}</dd>{/if}
          {#if node.century}<dt>Century</dt><dd>{node.century}</dd>{/if}
          {#if node.period}<dt>Period</dt><dd>{node.period}</dd>{/if}
          {#if node.medium}<dt>Medium</dt><dd>{node.medium}</dd>{/if}
          {#if node.technique}<dt>Technique</dt><dd>{node.technique}</dd>{/if}
          {#if node.placeName}<dt>Place</dt><dd>{node.placeName}</dd>{/if}
        </dl>

        {#if node.colors && node.colors.length}
          <div class="palette" aria-label="Color palette">
            {#each node.colors as c}
              <span class="swatch" style="background: {c.hex};" title="{c.hue} ({Math.round(c.percent * 100)}%)" />
            {/each}
          </div>
        {/if}

        {#if incident.length && !thread}
          <section class="connections" aria-label="Connections">
            <h3>Connections <span class="count">({incident.length})</span></h3>
            <ul>
              {#each incident as c (c.other.id)}
                <li>
                  <button
                    class="connection"
                    class:previewing={$interaction === c.other.id}
                    on:click={() => selection.set(c.other.id)}
                    on:mouseenter={() => interaction.set(c.other.id)}
                    on:mouseleave={() => interaction.clear()}
                    on:focus={() => interaction.set(c.other.id)}
                    on:blur={() => interaction.clear()}
                  >
                    <img src="/thumbs/{c.other.id}.jpg" alt="" class="conn-thumb" />
                    <span class="conn-text">
                      <span class="conn-title">{c.other.title}</span>
                      <span class="conn-reason">{c.reason}</span>
                    </span>
                  </button>
                </li>
              {/each}
            </ul>
          </section>
        {/if}

        {#if node.url}
          <a class="external" href={node.url} target="_blank" rel="noopener">View on Harvard Art Museums →</a>
        {/if}
      </div>
    {:else}
      <div class="empty">
        <p>Click an artwork to see its details and connections.</p>
      </div>
    {/if}
  {/if}
</aside>

<style>
  .panel {
    position: relative;
    height: 100%;
    background: var(--bg-elevated);
    border-left: 1px solid var(--line);
    overflow-y: auto;
    overflow-x: hidden;
    display: flex;
    flex-direction: column;
  }
  .panel.collapsed {
    overflow: hidden;
  }

  .rail-toggle {
    position: sticky;
    top: 0;
    align-self: flex-start;
    width: 100%;
    height: 32px;
    border: none;
    border-bottom: 1px solid var(--line);
    background: var(--bg);
    border-radius: 0;
    color: var(--fg-muted);
    z-index: 2;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .rail-toggle:hover { background: var(--bg-elevated); color: var(--fg); }
  .chevron {
    font-size: 1.1rem;
    line-height: 1;
    font-weight: 600;
  }

  /* Story header — only present while a story is active. Calm, narrated. */
  .story-head {
    padding: 0.85rem 1rem 1rem;
    border-bottom: 1px solid var(--line);
    background: var(--bg);
  }
  .story-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 0.5rem;
  }
  .story-eyebrow {
    font-size: 0.7rem;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--fg-faint);
    display: inline-flex;
    align-items: center;
    gap: 0.45rem;
  }
  .story-dot {
    width: 9px;
    height: 9px;
    border-radius: 50%;
    background: var(--accent);
    display: inline-block;
  }
  .story-exit {
    font-size: 0.74rem;
    padding: 0.2rem 0.55rem;
    background: transparent;
    border: 1px solid var(--line);
    color: var(--fg-muted);
    border-radius: var(--radius);
    cursor: pointer;
  }
  .story-exit:hover { color: var(--fg); border-color: var(--line-strong); }
  .story-framing {
    margin: 0 0 0.85rem;
    font-size: 0.92rem;
    line-height: 1.5;
    color: var(--fg);
  }
  .story-counter {
    font-size: 0.78rem;
    color: var(--fg-muted);
    margin: 0 0 0.4rem;
  }
  .story-counter strong { color: var(--fg); font-weight: 600; }

  .story-progress {
    list-style: none;
    padding: 0;
    margin: 0 0 0.85rem;
    display: flex;
    gap: 0.3rem;
  }
  .story-progress li {
    flex: 1;
    height: 4px;
    background: var(--line);
    border-radius: 2px;
    transition: background 200ms ease;
  }
  .story-progress li.passed { background: var(--accent); opacity: 0.55; }
  .story-progress li.current { background: var(--accent); }

  .story-controls {
    display: flex;
    gap: 0.4rem;
    align-items: center;
  }
  .ctrl {
    flex: 1;
    font-size: 0.82rem;
    padding: 0.4rem 0.5rem;
    background: var(--bg-elevated);
    border: 1px solid var(--line);
    color: var(--fg);
    border-radius: var(--radius);
    cursor: pointer;
  }
  .ctrl:disabled {
    opacity: 0.4;
    cursor: default;
  }
  .ctrl:hover:not(:disabled) {
    border-color: var(--line-strong);
  }
  .ctrl-play {
    background: var(--accent);
    color: white;
    border-color: var(--accent);
  }
  .ctrl-play:hover:not(:disabled) {
    filter: brightness(1.05);
  }
  .ctrl-play.playing {
    background: var(--bg-elevated);
    color: var(--accent);
  }

  .story-end {
    margin: 0.85rem 0 0;
    font-size: 0.82rem;
    font-style: italic;
    color: var(--fg-muted);
    text-align: center;
  }

  /* Transition: shown above the body for steps > 0 (and a softer
     "Beginning" variant for step 0). The reason text is the only narrative
     prose in the panel beyond the framing sentence — surfaces existing
     edge metadata, not generated text. */
  .story-transition {
    padding: 0.85rem 1rem 0.95rem;
    background: var(--bg);
    border-bottom: 1px solid var(--line);
  }
  .story-transition.opening { background: var(--bg-elevated); }
  .transition-eyebrow {
    font-size: 0.7rem;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--fg-faint);
    margin: 0 0 0.4rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .transition-eyebrow em {
    font-style: normal;
    color: var(--fg-muted);
    text-transform: none;
    letter-spacing: 0;
  }
  .transition-text {
    margin: 0;
    font-size: 0.92rem;
    line-height: 1.55;
    color: var(--fg);
    font-style: italic;
    border-left: 2px solid var(--accent);
    padding-left: 0.75rem;
  }
  .transition-text em {
    font-style: normal;
    font-weight: 600;
  }
  .transition-shift {
    margin: 0.65rem 0 0;
    font-size: 0.78rem;
    color: var(--fg-muted);
    line-height: 1.45;
  }
  .shift-label {
    font-size: 0.68rem;
    text-transform: uppercase;
    letter-spacing: 0.07em;
    color: var(--fg-faint);
    margin-right: 0.35rem;
  }
  .transition-shift .arrow {
    color: var(--accent);
    font-weight: 600;
    margin: 0 0.15rem;
  }

  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0.6rem 1rem 0;
  }
  .eyebrow {
    font-size: 0.7rem;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--fg-faint);
  }
  .hide {
    font-size: 0.78rem;
    padding: 0.2rem 0.55rem;
  }

  .thumb {
    margin: 0.6rem 1rem 0;
    /* Locked size: in a flex column with overflow-y: auto, aspect-ratio
       alone gets squashed to 0 when sibling content is tall. flex-shrink:0
       + explicit min-height keeps the image area present regardless. */
    flex-shrink: 0;
    height: 240px;
    background: var(--bg);
    border: 1px solid var(--line);
    border-radius: var(--radius);
    overflow: hidden;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .thumb img {
    max-width: 100%;
    max-height: 100%;
    object-fit: contain;
  }

  .body { padding: 1rem 1rem 2rem; }
  .meta-line { margin-bottom: 0.4rem; }
  h2 {
    font-size: 1.4rem;
    line-height: 1.25;
    margin-bottom: 0.2rem;
  }
  .artist {
    font-size: 0.95rem;
    color: var(--fg-muted);
    margin: 0 0 1rem;
  }
  dl.meta {
    display: grid;
    grid-template-columns: 84px 1fr;
    column-gap: 0.75rem;
    row-gap: 0.4rem;
    font-size: 0.86rem;
    margin: 1rem 0;
  }
  dl.meta dt {
    color: var(--fg-faint);
    text-transform: uppercase;
    letter-spacing: 0.05em;
    font-size: 0.7rem;
    padding-top: 0.15rem;
  }
  dl.meta dd { margin: 0; }
  .palette { display: flex; gap: 0.25rem; margin: 1rem 0; }
  .swatch {
    width: 1.4rem;
    height: 1.4rem;
    border-radius: 3px;
    border: 1px solid var(--line);
    display: inline-block;
  }

  .connections { margin-top: 1.5rem; }
  .connections h3 {
    font-family: var(--font-ui);
    font-size: 0.72rem;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    font-weight: 600;
    color: var(--fg-faint);
    margin-bottom: 0.6rem;
  }
  .connections .count {
    color: var(--fg-faint);
    font-weight: 400;
    margin-left: 0.25rem;
  }
  .connections ul {
    list-style: none;
    padding: 0;
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
  }
  button.connection {
    display: flex;
    gap: 0.6rem;
    width: 100%;
    text-align: left;
    padding: 0.4rem;
    border: 1px solid var(--line);
    border-left: 3px solid transparent;
    border-radius: var(--radius);
    background: var(--bg);
    transition: border-color 150ms ease, background 150ms ease,
                border-left-color 150ms ease;
  }
  /* Same visual state for mouse hover, keyboard focus, and the previewing
     class (which mirrors the atlas's $interaction). The accent left-bar
     matches the atlas's selected/highlighted treatment so users learn
     that "the orange marker" means the same thing in both surfaces. */
  button.connection:hover,
  button.connection:focus-visible,
  button.connection.previewing {
    border-color: var(--line-strong);
    border-left-color: var(--accent);
    background: var(--bg-elevated);
    outline: none;
  }
  .conn-thumb {
    width: 36px;
    height: 36px;
    object-fit: cover;
    border-radius: 3px;
    flex-shrink: 0;
  }
  .conn-text {
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
    min-width: 0;
  }
  .conn-title {
    font-size: 0.82rem;
    color: var(--fg);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .conn-reason {
    font-size: 0.75rem;
    color: var(--fg-muted);
    line-height: 1.35;
  }

  a.external {
    display: inline-block;
    margin-top: 1rem;
    font-size: 0.9rem;
  }

  .empty {
    padding: 2rem 1rem;
    color: var(--fg-faint);
    font-size: 0.9rem;
    text-align: center;
  }
</style>
