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

  export let nodes = [];
  export let edges = [];

  const { selection, panelOpen, togglePanel } = getAtlasContext();

  $: byId = new Map(nodes.map((n) => [n.id, n]));
  $: node = $selection != null ? byId.get($selection) : null;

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
    {#if node}
      <header class="head">
        <span class="eyebrow">Detail</span>
        <button class="hide" on:click={() => selection.clear()} aria-label="Clear selection">Hide</button>
      </header>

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

        {#if incident.length}
          <section class="connections" aria-label="Connections">
            <h3>Connections <span class="count">({incident.length})</span></h3>
            <ul>
              {#each incident as c (c.other.id)}
                <li>
                  <button class="connection" on:click={() => selection.set(c.other.id)}>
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
    border-radius: var(--radius);
    background: var(--bg);
  }
  button.connection:hover {
    border-color: var(--line-strong);
    background: var(--bg-elevated);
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
