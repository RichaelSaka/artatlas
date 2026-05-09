<script>
  // The graph surface. Renders edges as SVG lines, nodes as Artwork tiles,
  // and a Voronoi overlay that captures hover/click (aztec-gods Overlay pattern).
  // d3-zoom is bound to the outer container; all three layers share the same
  // transform so they stay aligned during pan/zoom.
  import { onMount, tick } from "svelte";
  import { Delaunay } from "d3-delaunay";
  import { scaleLinear } from "d3-scale";
  import { zoom, zoomIdentity } from "d3-zoom";
  import { select } from "d3-selection";
  import { tweened } from "svelte/motion";
  import { cubicInOut } from "svelte/easing";
  import Artwork from "./Artwork.svelte";
  import { getAtlasContext } from "$lib/state.js";
  import {
    makeVerticalScale,
    packNodesVertical,
    formatYear,
  } from "$lib/timeScale.js";

  export let nodes = [];
  export let edges = [];

  const {
    interaction,
    selection,
    activeDimensions,
    dimensionColors,
    storyThread,
    storyChain,
    storyStep,
    viewMode,
  } = getAtlasContext();

  // modeT: 0 = full explore (force-cloud positions), 1 = full timeline (banded
  // x + collision-packed y). Drives node positions, edge curvature, axis
  // visibility — every visual that differs between modes interpolates off this
  // single tween. 800ms cubic-in-out matches the wrestling reference's feel.
  const modeT = tweened(0, { duration: 800, easing: cubicInOut });
  $: modeT.set($viewMode === "timeline" ? 1 : 0);
  const lerp = (a, b, t) => a + (b - a) * t;

  let containerEl;
  let width = 0;
  let height = 0;
  const PAD = 60;
  const NODE_SIZE = 28;

  // Pan/zoom transform (mirrors d3-zoom's event.transform).
  let transform = { x: 0, y: 0, k: 1 };
  let zoomBehavior;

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

  // Uniform scale: both axes share the same px-per-graph-unit factor so
  // the force layout's geometry isn't distorted by canvas aspect ratio.
  // Without this, nodes look bunched along whichever axis the canvas is
  // shorter on, regardless of how well the offline simulation spread them.
  //
  // Minimum-scale floor: the offline collide radius is 22 graph units
  // (44 between centers). At fewer than ~0.82 px/graph-unit, that 44-unit
  // floor maps below 36 screen pixels — less than tile diameter (28) plus
  // a small gap — and tiles visibly overlap. When the canvas would force
  // a smaller fit, we keep the floor and let the graph spill outside the
  // viewport; pan/zoom can reach the periphery.
  const MIN_PX_PER_UNIT = 0.82;
  $: extentW = Math.max(1, extent.xmax - extent.xmin);
  $: extentH = Math.max(1, extent.ymax - extent.ymin);
  $: availW = Math.max(1, width - PAD * 2);
  $: availH = Math.max(1, height - PAD * 2);
  $: naturalK = Math.min(availW / extentW, availH / extentH);
  $: uniformK = Math.max(MIN_PX_PER_UNIT, naturalK);
  $: xRange = [(width - extentW * uniformK) / 2, (width + extentW * uniformK) / 2];
  $: yRange = [(height - extentH * uniformK) / 2, (height + extentH * uniformK) / 2];
  $: xScale = scaleLinear().domain([extent.xmin, extent.xmax]).range(xRange);
  $: yScale = scaleLinear().domain([extent.ymin, extent.ymax]).range(yRange);

  // Explore-mode positions (the existing force-layout mapping).
  $: explorePos = new Map(
    nodes.map((n) => [n.id, { px: xScale(n.x), py: yScale(n.y) }])
  );

  // Timeline-mode positions: vertical scale (year → y, top→bottom),
  // horizontal beeswarm pack centered on canvas width / 2. The vertical
  // scale doesn't depend on width — its total height is fixed by the
  // band px-per-year config in timeScale.js. Width only affects centerX.
  $: datedNodes = nodes.filter((n) => Number.isFinite(n.dateBegin));
  const verticalScale = makeVerticalScale();
  $: verticalPacked = packNodesVertical(datedNodes, verticalScale, { radius: 16, axisX: 0 });
  $: centerX = width / 2;
  $: timelinePos = (() => {
    const m = new Map();
    for (const n of datedNodes) {
      const p = verticalPacked.get(n.id);
      if (!p) continue;
      m.set(n.id, { px: centerX + p.gx, py: p.gy });
    }
    return m;
  })();
  $: timelineCanvasHeight = verticalScale.totalHeight;
  $: inTimeline = $viewMode === "timeline";
  // scrollMode lags inTimeline through the modeT tween so the tall
  // canvas + scroll behavior stays in place while tiles are mid-flight
  // back to explore-pos. Without this, exiting timeline would clip tiles
  // mid-tween (innerHeight snaps to viewport before tiles arrive home).
  $: scrollMode = inTimeline || $modeT > 0.001;
  $: innerHeight = scrollMode ? timelineCanvasHeight : Math.max(1, height);

  // Interpolated positions: lerp explore↔timeline by $modeT. Undated nodes
  // stay at their explore position and fade with the tween (alpha goes to 0
  // as $modeT goes to 1) so they don't snap to a fake x=0.
  $: positioned = nodes.map((n) => {
    const ep = explorePos.get(n.id);
    const tp = timelinePos.get(n.id);
    if (!tp) {
      return { ...n, px: ep.px, py: ep.py, alpha: 1 - $modeT };
    }
    return {
      ...n,
      px: lerp(ep.px, tp.px, $modeT),
      py: lerp(ep.py, tp.py, $modeT),
      alpha: 1,
    };
  });
  $: byId = new Map(positioned.map((n) => [n.id, n]));

  // Two layers of edges:
  //   - selectionEdges: sticky, drawn at full strength. Set when the user
  //     clicks a node; persists until they click another node or clear.
  //   - hoverEdges: ephemeral preview, drawn lighter. Set when hovering a
  //     node that isn't the current selection. Hover never replaces the
  //     sticky selection — they coexist so the user can compare the
  //     selected node's neighborhood against a candidate.
  $: selectionEdges = $selection == null
    ? []
    : edges.filter((e) =>
        (e.source === $selection || e.target === $selection) &&
        e.shared.some((s) => $activeDimensions.has(s.type))
      );

  $: hoverEdges = (() => {
    if ($interaction == null || $interaction === $selection) return [];
    // Avoid drawing the same edge twice when the hovered node is a
    // neighbor of the selected node — the sticky version wins.
    const stickyKeys = new Set(selectionEdges.map((e) => `${e.source}|${e.target}`));
    return edges.filter((e) => {
      if (stickyKeys.has(`${e.source}|${e.target}`)) return false;
      return (e.source === $interaction || e.target === $interaction) &&
        e.shared.some((s) => $activeDimensions.has(s.type));
    });
  })();

  // Highlighted node set: union of (selection + its neighbors) and
  // (hover + its neighbors). Returns null when nothing is focused so the
  // caller treats that as "no dimming."
  $: highlightedNodes = (() => {
    if ($selection == null && $interaction == null) return null;
    const set = new Set();
    if ($selection != null) {
      set.add($selection);
      for (const e of selectionEdges) { set.add(e.source); set.add(e.target); }
    }
    if ($interaction != null) {
      set.add($interaction);
      for (const e of hoverEdges) { set.add(e.source); set.add(e.target); }
    }
    return set;
  })();

  function edgeColor(edge) {
    for (const s of edge.shared) {
      if ($activeDimensions.has(s.type)) return dimensionColors[s.type];
    }
    return "#999";
  }

  // Story mode: backbone edges between consecutive chain nodes only.
  // Replaces selection/hover edges entirely while a story is active.
  $: backboneEdges = (() => {
    if (!$storyThread || $storyChain.length < 2) return [];
    const out = [];
    for (let i = 0; i < $storyChain.length - 1; i++) {
      out.push({
        source: $storyChain[i].id,
        target: $storyChain[i + 1].id,
        i,
      });
    }
    return out;
  })();
  $: storyChainIds = $storyThread
    ? new Set($storyChain.map((n) => n.id))
    : null;
  $: storyColor = $storyThread ? dimensionColors[$storyThread] : null;

  // Three tiers when a node is in focus:
  //   focal (clicked or hovered) → 1.0    (full color)
  //   direct neighbor            → 0.75   (clearly present, a step behind focal)
  //   everything else            → 0.20   (muted but readable as context)
  // Story mode keeps its own two-tier (chain vs off-chain).
  //
  // Computed as a reactive Map so Svelte tracks every input ($selection,
  // $interaction, highlightedNodes, storyChainIds, positioned). A plain
  // function called from the template doesn't trigger re-evaluation when
  // those change because the compiler can't trace through the call —
  // that left clicked nodes stuck at their previous-render opacity.
  $: opacityMap = (() => {
    const m = new Map();
    for (const node of positioned) {
      let base = 1;
      if (storyChainIds) {
        base = storyChainIds.has(node.id) ? 1 : 0.08;
      } else if (highlightedNodes) {
        const isFocal = node.id === $selection || node.id === $interaction;
        if (isFocal) base = 1;
        else if (highlightedNodes.has(node.id)) base = 0.75;
        else base = 0.2;
      }
      m.set(node.id, base * (node.alpha ?? 1));
    }
    return m;
  })();

  // Edge path morphs: at modeT=0 the control sits on the linear midpoint
  // of the two endpoints (Q with collinear control = a straight line). At
  // modeT=1 the control is offset horizontally from centerX by an amount
  // proportional to year-distance — producing a horizontal arch that bows
  // outward from the time column. Side (left or right) is deterministic
  // by (sourceId + targetId) parity so the graph balances visually
  // instead of all arcs crowding one side.
  function edgePath(a, b) {
    if (!a || !b) return "";
    const x1 = a.px, y1 = a.py;
    const x2 = b.px, y2 = b.py;
    const linearMidX = (x1 + x2) / 2;
    const midY = (y1 + y2) / 2;
    const yearSpan = Math.abs((a.dateBegin ?? 0) - (b.dateBegin ?? 0));
    const arcOffset = Math.min(300, Math.max(80, yearSpan * 0.4));
    const side = ((a.id + b.id) % 2 === 0) ? 1 : -1;
    const arcedX = centerX + side * arcOffset;
    const ctrlX = lerp(linearMidX, arcedX, $modeT);
    return `M ${x1} ${y1} Q ${ctrlX} ${midY} ${x2} ${y2}`;
  }

  // Voronoi overlay — built from positioned nodes, used purely for interaction.
  $: delaunay = positioned.length
    ? Delaunay.from(positioned, (d) => d.px, (d) => d.py)
    : null;
  // Clip rect must cover every node's px/py, not just the canvas viewport.
  // The spread layout pushes nodes outside [0,0,width,height]; cells for
  // those nodes would otherwise be clipped to nothing and become uninteractive.
  $: voronoiBox = (() => {
    if (!positioned.length) return [0, 0, Math.max(1, width), Math.max(1, height)];
    let xmin = Infinity, xmax = -Infinity, ymin = Infinity, ymax = -Infinity;
    for (const n of positioned) {
      if (n.px < xmin) xmin = n.px;
      if (n.px > xmax) xmax = n.px;
      if (n.py < ymin) ymin = n.py;
      if (n.py > ymax) ymax = n.py;
    }
    const PAD_V = 200;
    return [
      Math.min(0, xmin - PAD_V),
      Math.min(0, ymin - PAD_V),
      Math.max(width, xmax + PAD_V),
      Math.max(height, ymax + PAD_V),
    ];
  })();
  $: voronoi = delaunay && width > 0 && height > 0
    ? delaunay.voronoi(voronoiBox)
    : null;

  // Voronoi cells extend across the full graph extent, so without a distance
  // check every click would land on *some* node. Treat clicks far from their
  // cell's node as "empty canvas" and clear the selection instead.
  // Threshold is in *graph* coordinates so it's stable across zoom levels.
  // Bumped from 70: peripheral nodes have larger cells than interior ones,
  // so a click well within the cell could exceed 70 from the node center
  // and unintentionally clear the selection.
  const EMPTY_CANVAS_THRESHOLD = 150;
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

  // Fit-to-view: derive a transform that places the full graph extent inside
  // the canvas with a small margin. xRange/yRange already centers the graph
  // at (width/2, height/2) at k=1, so the centering math reduces to
  // tx = width/2 * (1 - k), ty = height/2 * (1 - k). k caps at 1 so we never
  // zoom *in* past the natural layout.
  function computeFit(margin = 60) {
    if (width === 0 || height === 0) return null;
    const xExtent = xRange[1] - xRange[0];
    const yExtent = yRange[1] - yRange[0];
    if (xExtent <= 0 || yExtent <= 0) return null;
    const k = Math.min(1, (width - 2 * margin) / xExtent, (height - 2 * margin) / yExtent);
    return { k, tx: width / 2 * (1 - k), ty: height / 2 * (1 - k) };
  }

  function fitToView(animate = true) {
    if (!zoomBehavior) return;
    const fit = computeFit();
    if (!fit) return;
    const t = zoomIdentity.translate(fit.tx, fit.ty).scale(fit.k);
    const sel = select(containerEl);
    if (animate) sel.transition().duration(400).call(zoomBehavior.transform, t);
    else sel.call(zoomBehavior.transform, t);
  }

  // Smooth-pan the view so the given node sits at the canvas center. When
  // the user is currently zoomed out below 1× (e.g. just after fit-to-view),
  // also zoom up to 1× — at smaller scales the picked node would land at
  // center but be too small to read as a focal point. If they're already
  // zoomed in past 1, preserve their level so we don't yank them out of
  // a region they were exploring.
  function panToNode(id, animate = true, fixedScale = null) {
    const node = byId.get(id);
    if (!node) return;

    // Timeline mode: page-scroll the canvas so the node sits vertically
    // centered in the viewport. d3-zoom is disabled here; scrollIntoView
    // is the only navigation.
    if (inTimeline) {
      if (!containerEl || height === 0) return;
      const targetScroll = Math.max(
        0,
        Math.min(timelineCanvasHeight - height, node.py - height / 2)
      );
      containerEl.scrollTo({ top: targetScroll, behavior: animate ? "smooth" : "auto" });
      return;
    }

    // Explore mode: existing d3-zoom transform.
    if (!zoomBehavior || width === 0 || height === 0) return;
    const k = fixedScale ?? Math.max(transform.k, 1);
    const tx = width / 2 - node.px * k;
    const ty = height / 2 - node.py * k;
    const t = zoomIdentity.translate(tx, ty).scale(k);
    const sel = select(containerEl);
    if (animate) sel.transition().duration(600).call(zoomBehavior.transform, t);
    else sel.call(zoomBehavior.transform, t);
  }

  // Story step camera: fixed 1.5× zoom on the current step. Manual pan/zoom
  // between steps is preserved by the user; the next step (or Re-center)
  // brings the camera back to the story's anchor.
  const STORY_SCALE = 1.5;
  function recenterStory() {
    if (!$storyThread || !$storyChain.length) return;
    const node = $storyChain[$storyStep];
    if (node) panToNode(node.id, true, STORY_SCALE);
  }

  // Re-center whenever the selection changes to a new node. Tracking the
  // last-seen id (not just `$selection != null`) avoids re-triggering when
  // the same id is set twice or on unrelated reactive re-runs. Hover never
  // triggers this — only deliberate clicks.
  // In story mode, advance uses STORY_SCALE; outside story, preserve the
  // user's current zoom (max with 1×) so we don't yank them out of a region.
  let lastCenteredSelection = null;
  $: if ($selection !== lastCenteredSelection) {
    lastCenteredSelection = $selection;
    if ($selection != null) {
      panToNode($selection, true, $storyThread ? STORY_SCALE : null);
    }
  }

  // Detect whether the current transform is "at fit" so we can hide the
  // affordance when nothing useful would happen on click.
  $: atFit = (() => {
    const fit = computeFit();
    if (!fit) return true;
    return Math.abs(transform.k - fit.k) < 0.01
      && Math.abs(transform.x - fit.tx) < 1
      && Math.abs(transform.y - fit.ty) < 1;
  })();

  // Non-reactive mirror of $viewMode so d3-zoom's filter callback can read
  // the current mode synchronously when an event fires (filter runs once
  // per event; we don't want to rebind the behavior on every viewMode
  // change). In timeline mode the filter rejects everything, so wheel
  // events fall through to native page-scroll on the overflow:auto parent.
  let currentViewMode = "explore";
  $: currentViewMode = $viewMode;

  onMount(() => {
    // scaleExtent floor 0.15: with the spread layout the graph extent often
    // exceeds the canvas, so users need to zoom well below 1× to see the
    // whole picture. Ceiling 5: cached thumbs are 120 px source so
    // pixelation kicks in past ~5×.
    zoomBehavior = zoom()
      .filter((event) => {
        // Disable d3-zoom entirely in timeline mode — page scroll is the
        // only navigation there, and any zoom would distort the layout.
        if (currentViewMode === "timeline") return false;
        // Default d3-zoom filter (block right-click, allow wheel).
        return (!event.ctrlKey || event.type === "wheel") && !event.button;
      })
      .scaleExtent([0.15, 5])
      .on("zoom", (event) => {
        transform = { x: event.transform.x, y: event.transform.y, k: event.transform.k };
      });
    select(containerEl).call(zoomBehavior);
    // Auto-fit on mount: defer one tick so width/height bind first.
    queueMicrotask(() => fitToView(false));
  });

  // Mode toggle behavior:
  //   to timeline:  reset zoom to identity (instant), scroll to top so the
  //                 user lands at Pre-1500 — the journey starts at the top.
  //   to explore:   smooth-scroll back to top of canvas + animate zoom to
  //                 identity over 800 ms in parallel with the modeT tween,
  //                 so tiles fly back to the explore cluster while the
  //                 viewport returns to where the cluster lives.
  let lastMode = "explore";
  $: if ($viewMode !== lastMode && zoomBehavior && containerEl) {
    const from = lastMode;
    lastMode = $viewMode;
    handleModeTransition(from, $viewMode);
  }
  async function handleModeTransition(from, to) {
    await tick();
    if (!containerEl || !zoomBehavior) return;
    if (to === "timeline") {
      select(containerEl).call(zoomBehavior.transform, zoomIdentity);
      containerEl.scrollTop = 0;
    } else {
      containerEl.scrollTo({ top: 0, behavior: "smooth" });
      select(containerEl).transition().duration(800).call(zoomBehavior.transform, zoomIdentity);
    }
  }

  // Scroll position drives the era marker. We bind on:scroll on the
  // .atlas container (the overflow:auto element in timeline mode).
  let scrollTop = 0;
  function onAtlasScroll(e) {
    scrollTop = e.currentTarget.scrollTop;
  }
  $: currentYear = inTimeline && height > 0
    ? verticalScale.invert(scrollTop + height / 2)
    : null;
  $: currentBand = currentYear != null
    ? verticalScale.bands.find((b) => currentYear >= b.min && currentYear < b.max)
    : null;
  $: eraLabel = currentBand
    ? `${currentBand.label} · ${formatYear(Math.round(currentYear / 5) * 5)}`
    : "";

  // d3-zoom transform applies in explore mode only. In timeline, zoom is
  // disabled and tile positions are absolute within the tall scrollable
  // canvas — no parent transform needed. inTimeline ? identity : zoom.
  $: cssTransform = inTimeline
    ? "none"
    : `translate(${transform.x}px, ${transform.y}px) scale(${transform.k})`;
  $: svgTransform = inTimeline
    ? ""
    : `translate(${transform.x},${transform.y}) scale(${transform.k})`;
</script>

<div
  class="atlas"
  class:timeline-mode={inTimeline}
  class:scroll-mode={scrollMode}
  bind:this={containerEl}
  bind:clientWidth={width}
  bind:clientHeight={height}
  on:scroll={onAtlasScroll}
>
  {#if width > 0 && height > 0}
    <!-- Inner spacer: in explore mode it fills the viewport; in timeline mode
         it grows to the full vertical scroll-region (~3373 px) so the
         container's overflow:auto produces the page-scroll feel. -->
    <div class="atlas-inner" style:height="{innerHeight}px">
    {#if inTimeline && eraLabel}
      <div class="era-row">
        <span class="era-marker" aria-live="polite">{eraLabel}</span>
      </div>
    {/if}
    <svg class="edges" width={width} height={innerHeight}>
      <g transform={svgTransform}>
        <!-- Vertical time-axis backdrop — visible only in timeline mode.
             A central column line + per-band tick rows + era band labels.
             Sits inside the scrolling content so it scrolls with tiles. -->
        {#if inTimeline}
          <g class="axis" style:opacity={$modeT}>
            <line
              class="axis-line"
              x1={centerX} x2={centerX}
              y1={verticalScale.bands[0].yStart}
              y2={verticalScale.bands[verticalScale.bands.length - 1].yEnd}
              stroke="var(--line)"
              stroke-width="1"
              stroke-opacity="0.4"
            />
            {#each verticalScale.bands as b (b.id + "-band")}
              <line
                class="band-divider"
                x1={20} x2={width - 20}
                y1={b.yStart} y2={b.yStart}
                stroke="var(--line)"
                stroke-opacity="0.4"
                stroke-dasharray="2 4"
              />
              <text
                class="band-label-vert"
                x={20}
                y={b.yStart + 22}
              >{b.label}</text>
            {/each}
          </g>
        {/if}

        {#if $storyThread}
          <!-- Story mode: only the chain backbone, in the thread color.
               Steps already passed render at full strength; steps still
               ahead render slightly softer so the eye reads the position
               in the chain. Same path morph applies — straight in explore,
               arc in timeline. -->
          {#each backboneEdges as edge (edge.source + "-" + edge.target)}
            {@const a = byId.get(edge.source)}
            {@const b = byId.get(edge.target)}
            {#if a && b}
              <path
                class="edge-backbone"
                class:passed={edge.i < $storyStep}
                d={edgePath(a, b)}
                stroke={storyColor}
                stroke-width="3"
                stroke-linecap="round"
                fill="none"
                vector-effect="non-scaling-stroke"
              />
            {/if}
          {/each}
        {:else}
          <!-- Hover-preview edges drawn first so the sticky selection edges
               paint over them when the two share a node. -->
          {#each hoverEdges as edge (edge.source + "-" + edge.target)}
            {@const a = byId.get(edge.source)}
            {@const b = byId.get(edge.target)}
            {#if a && b}
              <path
                class="edge-hover"
                d={edgePath(a, b)}
                stroke={edgeColor(edge)}
                stroke-opacity="0.45"
                stroke-width="1.5"
                stroke-dasharray="4 3"
                fill="none"
                vector-effect="non-scaling-stroke"
              />
            {/if}
          {/each}
          {#each selectionEdges as edge (edge.source + "-" + edge.target)}
            {@const a = byId.get(edge.source)}
            {@const b = byId.get(edge.target)}
            {#if a && b}
              <path
                class="edge-sticky"
                d={edgePath(a, b)}
                stroke={edgeColor(edge)}
                stroke-opacity="1"
                stroke-width="2.5"
                fill="none"
                vector-effect="non-scaling-stroke"
              />
            {/if}
          {/each}
        {/if}
      </g>
    </svg>

    <div class="nodes" style:transform={cssTransform}>
      {#each positioned as node (node.id)}
        <Artwork
          {node}
          size={NODE_SIZE}
          opacity={opacityMap.get(node.id) ?? 1}
          highlighted={$interaction === node.id}
          selected={$selection === node.id}
        />
      {/each}
    </div>

    {#if voronoi}
      <svg class="voronoi" width={width} height={innerHeight}>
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
    </div>
  {/if}

  {#if $storyThread && !inTimeline}
    <button class="reset-view" on:click={recenterStory} aria-label="Re-center on current step">Re-center</button>
  {:else if !inTimeline && !atFit}
    <button class="reset-view" on:click={() => fitToView(true)} aria-label="Fit to view">Fit to view</button>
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
  /* scroll-mode: while modeT > 0 (entering, in, or exiting timeline) the
     container holds the tall scrollable canvas. timeline-mode is the
     stricter "user is in timeline now" flag — used only for cursor
     (default arrow instead of grab) since exit-tween still allows
     d3-zoom-style cursor briefly while tiles fly home. */
  .atlas.scroll-mode {
    overflow-y: auto;
    overflow-x: hidden;
  }
  .atlas.timeline-mode {
    cursor: default;
  }
  .atlas.timeline-mode:active { cursor: default; }

  .atlas-inner {
    position: relative;
    width: 100%;
    /* height is set inline based on viewMode */
  }

  svg.edges, svg.voronoi {
    position: absolute;
    top: 0;
    left: 0;
    pointer-events: none;
  }
  /* Smooth the subgraph transition. SVG presentational attributes for
     stroke-opacity / stroke-width are styleable via CSS, so animating
     them works without per-element JS. */
  svg.edges line, svg.edges path {
    transition: stroke-opacity 180ms ease, stroke-width 180ms ease;
  }
  /* Story backbone: passed steps stay vivid; upcoming steps are softer
     so the chain reads as "you are here." */
  svg.edges path.edge-backbone { stroke-opacity: 0.45; }
  svg.edges path.edge-backbone.passed { stroke-opacity: 1; }
  /* Vertical-axis labels (only present while in timeline mode). */
  .band-label-vert {
    fill: var(--fg-muted);
    font-size: 12px;
    font-family: var(--font-ui);
    text-transform: uppercase;
    letter-spacing: 0.08em;
    font-weight: 600;
  }
  svg.edges g.axis { transition: opacity 180ms ease; }

  /* Sticky era marker. The row is a full-width sticky strip pinned to
     the top of the scrolling viewport; the marker chip lives inside it,
     right-aligned via flex. Lives at the top of .atlas-inner's flow
     so sticky kicks in immediately. */
  .era-row {
    position: sticky;
    top: 1rem;
    z-index: 10;
    display: flex;
    justify-content: flex-end;
    padding: 0 1rem;
    pointer-events: none;
  }
  .era-marker {
    background: var(--bg-elevated);
    border: 1px solid var(--line-strong);
    color: var(--fg);
    font-size: 0.78rem;
    letter-spacing: 0.04em;
    padding: 0.4rem 0.75rem;
    border-radius: 999px;
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.05);
    pointer-events: auto;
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
