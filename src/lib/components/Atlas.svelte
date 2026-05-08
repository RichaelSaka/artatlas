<script>
  // The graph surface. Renders edges as SVG lines, nodes as Artwork tiles,
  // and a Voronoi overlay that captures hover/click (aztec-gods Overlay pattern).
  // d3-zoom is bound to the outer container; all three layers share the same
  // transform so they stay aligned during pan/zoom.
  import { onMount } from "svelte";
  import { Delaunay } from "d3-delaunay";
  import { scaleLinear } from "d3-scale";
  import { zoom, zoomIdentity } from "d3-zoom";
  import { select } from "d3-selection";
  import Artwork from "./Artwork.svelte";
  import { getAtlasContext } from "$lib/state.js";

  export let nodes = [];
  export let edges = [];

  const { interaction, selection, activeDimensions, dimensionColors } = getAtlasContext();

  let containerEl;
  let width = 0;
  let height = 0;
  const PAD = 60;
  const NODE_SIZE = 28;

  // Pan/zoom transform (mirrors d3-zoom's event.transform).
  let transform = { x: 0, y: 0, k: 1 };
  let zoomBehavior;
  $: atIdentity = transform.x === 0 && transform.y === 0 && transform.k === 1;

  $: extent = (() => {
    if (!nodes.length) return { xmin: -1, xmax: 1, ymin: -1, ymax: 1 };
    let xmin = Infinity, xmax = -Infinity, ymin = Infinity, ymax = -Infinity;
    for (const n of nodes) {
      if (n.x < xmin) xmin = n.x;
      if (n.x > xmax) xmax = n.x;
      if (n.y < ymin) ymin = n.y;
      if (n.y > ymax) ymax = n.y;
    }
    return { xmin, xmax, ymin, ymax };
  })();

  $: xScale = scaleLinear()
    .domain([extent.xmin, extent.xmax])
    .range([PAD, Math.max(PAD * 2, width - PAD)]);
  $: yScale = scaleLinear()
    .domain([extent.ymin, extent.ymax])
    .range([PAD, Math.max(PAD * 2, height - PAD)]);

  $: positioned = nodes.map((n) => ({ ...n, px: xScale(n.x), py: yScale(n.y) }));
  $: byId = new Map(positioned.map((n) => [n.id, n]));

  // An edge is visible if at least one of its shared dimensions is active.
  $: visibleEdges = edges.filter((e) =>
    e.shared.some((s) => $activeDimensions.has(s.type))
  );

  // A node is "active" (full opacity) if any of its visible edges touches it,
  // OR if everything is on (avoid the all-dim look at startup).
  $: activeNodeIds = (() => {
    if ($activeDimensions.size === 8) return null; // null = treat all as active
    const set = new Set();
    for (const e of visibleEdges) {
      set.add(e.source);
      set.add(e.target);
    }
    return set;
  })();

  // Focus node: hover takes priority over click so users can preview
  // neighbors of any node while keeping a clicked baseline. Dropping the
  // hover returns the highlight to the clicked node.
  $: focusId = $interaction ?? $selection;

  // Subgraph membership for the current focus.
  $: incidentForFocus = (() => {
    if (focusId == null) return null;
    const set = new Set();
    set.add(focusId);
    for (const e of visibleEdges) {
      if (e.source === focusId) set.add(e.target);
      else if (e.target === focusId) set.add(e.source);
    }
    return set;
  })();

  function edgeColor(edge) {
    for (const s of edge.shared) {
      if ($activeDimensions.has(s.type)) return dimensionColors[s.type];
    }
    return "#999";
  }

  function edgeOpacity(edge) {
    if (focusId == null) return 0.18;
    if (edge.source === focusId || edge.target === focusId) return 1;
    return 0.05;
  }

  // Thicken edges incident to the focus node so the legend color reads
  // strongly against the dimmed background.
  function edgeStrokeWidth(edge) {
    const base = edge.weight >= 6 ? 1.5 : 1;
    if (focusId == null) return base;
    if (edge.source === focusId || edge.target === focusId) return 2.5;
    return base;
  }

  function nodeOpacity(node) {
    if (incidentForFocus) {
      return incidentForFocus.has(node.id) ? 1 : 0.15;
    }
    if (activeNodeIds && !activeNodeIds.has(node.id)) return 0.22;
    return 1;
  }

  // Voronoi overlay — built from positioned nodes, used purely for interaction.
  $: delaunay = positioned.length
    ? Delaunay.from(positioned, (d) => d.px, (d) => d.py)
    : null;
  $: voronoi = delaunay && width > 0 && height > 0
    ? delaunay.voronoi([0, 0, width, height])
    : null;

  // Voronoi cells span the whole canvas, so without a distance check every
  // click would land on *some* node. Treat clicks far from their cell's node
  // as "empty canvas" and clear the selection instead.
  // Threshold lives in *graph* coordinates so it stays meaningful at all zoom levels.
  const EMPTY_CANVAS_THRESHOLD = 70;
  function handleCellClick(e, node) {
    const rect = e.currentTarget.ownerSVGElement.getBoundingClientRect();
    // Map the screen-space click back into graph space (undo zoom transform).
    const gx = (e.clientX - rect.left - transform.x) / transform.k;
    const gy = (e.clientY - rect.top - transform.y) / transform.k;
    const dx = gx - node.px;
    const dy = gy - node.py;
    if (dx * dx + dy * dy > EMPTY_CANVAS_THRESHOLD * EMPTY_CANVAS_THRESHOLD) {
      selection.clear();
    } else {
      selection.set(node.id);
    }
  }

  onMount(() => {
    // scaleExtent: 0.5 floor — below this, 28px thumbnails shrink under 14px and
    // their voronoi cells become too small to click reliably. 5 ceiling — cached
    // thumbnails are 120px source, so noticeable pixelation kicks in past ~5×.
    zoomBehavior = zoom()
      .scaleExtent([0.5, 5])
      .on("zoom", (event) => {
        transform = { x: event.transform.x, y: event.transform.y, k: event.transform.k };
      });
    select(containerEl).call(zoomBehavior);
  });

  function resetView() {
    if (!zoomBehavior) return;
    select(containerEl).transition().duration(400).call(zoomBehavior.transform, zoomIdentity);
  }

  $: cssTransform = `translate(${transform.x}px, ${transform.y}px) scale(${transform.k})`;
  $: svgTransform = `translate(${transform.x},${transform.y}) scale(${transform.k})`;
</script>

<div class="atlas" bind:this={containerEl} bind:clientWidth={width} bind:clientHeight={height}>
  {#if width > 0 && height > 0}
    <svg class="edges" {width} {height}>
      <g transform={svgTransform}>
        {#each visibleEdges as edge (edge.source + "-" + edge.target)}
          {@const a = byId.get(edge.source)}
          {@const b = byId.get(edge.target)}
          {#if a && b}
            <line
              x1={a.px} y1={a.py} x2={b.px} y2={b.py}
              stroke={edgeColor(edge)}
              stroke-opacity={edgeOpacity(edge)}
              stroke-width={edgeStrokeWidth(edge)}
              vector-effect="non-scaling-stroke"
            />
          {/if}
        {/each}
      </g>
    </svg>

    <div class="nodes" style:transform={cssTransform}>
      {#each positioned as node (node.id)}
        <Artwork
          {node}
          size={NODE_SIZE}
          opacity={nodeOpacity(node)}
          highlighted={$interaction === node.id}
          selected={$selection === node.id}
        />
      {/each}
    </div>

    {#if voronoi}
      <svg class="voronoi" {width} {height}>
        <g transform={svgTransform}>
          {#each positioned as node, i (node.id)}
            <path
              d={voronoi.renderCell(i)}
              on:mouseenter={() => interaction.set(node.id)}
              on:mouseleave={() => interaction.clear()}
              on:focus={() => interaction.set(node.id)}
              on:blur={() => interaction.clear()}
              on:click={(e) => handleCellClick(e, node)}
              tabindex="0"
              role="button"
              aria-label={node.title}
            />
          {/each}
        </g>
      </svg>
    {/if}
  {/if}

  {#if !atIdentity}
    <button class="reset-view" on:click={resetView} aria-label="Reset view">Reset view</button>
  {/if}
</div>

<style>
  .atlas {
    position: relative;
    width: 100%;
    height: 100%;
    background: var(--bg);
    overflow: hidden;
    cursor: grab;
  }
  .atlas:active { cursor: grabbing; }

  svg.edges, svg.voronoi {
    position: absolute;
    top: 0;
    left: 0;
    pointer-events: none;
  }
  /* Smooth the subgraph transition. SVG presentational attributes for
     stroke-opacity / stroke-width are styleable via CSS, so animating
     them works without per-element JS. */
  svg.edges line {
    transition: stroke-opacity 180ms ease, stroke-width 180ms ease;
  }
  svg.voronoi { pointer-events: auto; }
  svg.voronoi path {
    fill: transparent;
    stroke: none;
    cursor: pointer;
    outline: none;
  }
  .nodes {
    position: absolute;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
    transform-origin: 0 0;
    will-change: transform;
  }

  .reset-view {
    position: absolute;
    top: 0.75rem;
    right: 0.75rem;
    z-index: 4;
    font-size: 0.72rem;
    padding: 0.3rem 0.65rem;
    background: var(--bg-elevated);
    border: 1px solid var(--line);
    color: var(--fg-muted);
    border-radius: var(--radius);
    cursor: pointer;
  }
  .reset-view:hover { color: var(--fg); border-color: var(--line-strong); }
</style>
