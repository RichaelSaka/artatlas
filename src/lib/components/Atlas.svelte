<script>
  // The graph surface. Renders edges as SVG lines, nodes as Artwork tiles,
  // and a Voronoi overlay that captures hover/click (aztec-gods Overlay pattern).
  // d3-zoom is bound to the outer container; all three layers share the same
  // transform so they stay aligned during pan/zoom.
  import { onMount, onDestroy, tick } from "svelte";
  import { Delaunay } from "d3-delaunay";
  import { scaleLinear } from "d3-scale";
  import { zoom, zoomIdentity } from "d3-zoom";
  import { select } from "d3-selection";
  import { tweened } from "svelte/motion";
  import { cubicInOut } from "svelte/easing";
  import mapboxgl from "mapbox-gl";
  import "mapbox-gl/dist/mapbox-gl.css";
  import { PUBLIC_MAPBOX_API_KEY } from "$env/static/public";
  import Artwork from "./Artwork.svelte";
  import { getAtlasContext } from "$lib/state.js";
  import {
    makeVerticalScale,
    packNodesVertical,
    formatYear,
  } from "$lib/timeScale.js";
  import { coordsForCulture } from "$data/cultureCoords.js";

  // Mapbox token. Build-time-static via $env/static/public (PUBLIC_ prefix
  // is required for client-exposed vars). If absent, Map mode renders a
  // tile-only cluster with no basemap — visible degradation, not a crash.
  if (PUBLIC_MAPBOX_API_KEY) {
    mapboxgl.accessToken = PUBLIC_MAPBOX_API_KEY;
  } else if (typeof console !== "undefined") {
    console.warn("PUBLIC_MAPBOX_API_KEY missing — Map mode basemap will not render.");
  }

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

  // Mode weights: per-mode interpolation vector that always sums to 1.
  // At rest, exactly one weight is 1 (the active mode); during a transition
  // the leaving weight tweens to 0 and the arriving weight to 1. Position,
  // alpha, edge curvature, basemap fade — everything that differs between
  // modes is a weighted blend of per-mode contributions. Generalizes
  // cleanly: adding a fourth mode is one more key in the object.
  // 800ms cubic-in-out matches the wrestling reference's feel.
  const weights = tweened(
    { explore: 1, timeline: 0, map: 0 },
    {
      duration: 800,
      easing: cubicInOut,
      interpolate: (a, b) => (t) => ({
        explore: a.explore + (b.explore - a.explore) * t,
        timeline: a.timeline + (b.timeline - a.timeline) * t,
        map: a.map + (b.map - a.map) * t,
      }),
    }
  );
  $: weights.set({
    explore: $viewMode === "explore" ? 1 : 0,
    timeline: $viewMode === "timeline" ? 1 : 0,
    map: $viewMode === "map" ? 1 : 0,
  });
  // Backwards-compat: existing code paths read $modeT for the old binary
  // explore↔timeline animation. modeT is now derived from weights.timeline
  // so all old logic (timeline edge curvature, axis fade, scrollMode trigger)
  // keeps working while new code uses $weights.{mode} directly.
  $: modeT = $weights.timeline;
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
  $: inMap = $viewMode === "map";
  // scrollMode lags inTimeline through the modeT tween so the tall
  // canvas + scroll behavior stays in place while tiles are mid-flight
  // back to explore-pos. Without this, exiting timeline would clip tiles
  // mid-tween (innerHeight snaps to viewport before tiles arrive home).
  $: scrollMode = inTimeline || modeT > 0.001;
  $: innerHeight = scrollMode ? timelineCanvasHeight : Math.max(1, height);

  // Map-mode positions: Mapbox-driven. Each node has a deterministic
  // (lng, lat) computed once via spiral-pack in degree space around its
  // culture center (see nodeGeoPositions below). Two layers consume those:
  //   • Native Mapbox `circle` layer (dot view at low zoom) — Mapbox
  //     handles projection, globe rotation, back-of-sphere culling, and
  //     zoom-driven sizing/opacity natively. No JS in the hot path.
  //   • HTML thumbnails (only at high zoom) — positioned imperatively via
  //     map.on('move') → direct el.style.left/top writes, so the per-frame
  //     work doesn't touch Svelte reactivity.
  // mapPos snapshots screen coords at transition boundaries to give the
  // modeT tween stable targets during the 800 ms slide.
  let mapInstance = null;
  let mapContainerEl;
  let mapPos = new Map();              // screen-px snapshot (used by tween)

  // Deterministic PRNG seeded from a single 32-bit int. Used for organic
  // scatter around each anchor city — we need stable positions across
  // reloads (no Math.random) so nodes don't appear to teleport on hot
  // reload, but still want each cluster to look natural rather than
  // arranged in a visible hex grid.
  function mulberry32(seed) {
    return function () {
      let t = (seed += 0x6d2b79f5);
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Deterministic geo-jittered position per node. Each culture has a list
  // of anchor cities (see cultureCoords.js); nodes are sorted by id and
  // round-robined across those anchors so each anchor gets within ±1 of
  // the same count. Each node then scatters around its assigned anchor
  // via a Mulberry32 PRNG seeded from `node.id ^ 0xDEADBEEF` — uniform
  // angle, uniform radius, which intentionally concentrates density near
  // the center (mimics how cities actually look on a map). Lng offsets
  // are corrected by 1 / cos(lat) so the scatter looks circular on screen
  // at any latitude.
  $: nodeGeoPositions = (() => {
    // Max scatter radius in degrees from the anchor. With ~6 nodes per
    // anchor bucket, 0.6° (~65 km at the equator) keeps the cluster
    // visibly attached to its city while giving enough room that no two
    // nodes land on top of each other in practice. Smaller and the
    // bucket reads as a single pin; larger and the cluster bleeds into
    // adjacent regions or overlaps neighboring-anchor clusters.
    const MAX_JITTER_DEG = 0.6;
    const byCulture = new Map();
    for (const n of nodes) {
      if (!n.culture) continue;
      if (!byCulture.has(n.culture)) byCulture.set(n.culture, []);
      byCulture.get(n.culture).push(n);
    }
    const out = new Map();
    for (const [culture, items] of byCulture) {
      const anchors = coordsForCulture(culture);
      if (!anchors || anchors.length === 0) continue;
      // Sort by id, then round-robin into anchor buckets. Sort gives a
      // stable order across reloads (HAM ids never change), and round-
      // robin guarantees |max bucket − min bucket| ≤ 1.
      const sortedItems = items.slice().sort((a, b) => a.id - b.id);
      const buckets = anchors.map(() => []);
      sortedItems.forEach((node, i) => {
        buckets[i % anchors.length].push(node);
      });
      for (let i = 0; i < anchors.length; i++) {
        const anchor = anchors[i];
        const bucket = buckets[i];
        if (bucket.length === 0) continue;
        const lngScale = 1 / Math.max(0.2, Math.cos((anchor[1] * Math.PI) / 180));
        // Single-node bucket: park it exactly at the anchor so the city
        // pin reads as the anchor for that node, with no offset noise.
        if (bucket.length === 1) {
          out.set(bucket[0].id, [anchor[0], anchor[1]]);
          continue;
        }
        for (const node of bucket) {
          // XOR with a constant so node.id = 0 still produces a high-
          // entropy seed (Mulberry32 itself doesn't degenerate on 0,
          // but small ids cluster near the start of the sequence).
          const rng = mulberry32(node.id ^ 0xdeadbeef);
          const angle = rng() * 2 * Math.PI;
          const radius = rng() * MAX_JITTER_DEG;
          out.set(node.id, [
            anchor[0] + radius * Math.cos(angle) * lngScale,
            anchor[1] + radius * Math.sin(angle),
          ]);
        }
      }
    }
    return out;
  })();

  // Reactive mirror of Mapbox camera state, updated inside on('move')
  // (which fires for both pan and zoom on globe projection). Drives the
  // small set of map-aware reactives — back-of-globe edge culling and
  // liveEdgePositions — so connection arcs follow the user as they spin
  // or zoom the globe.
  let mapView = { lng: 20, lat: 20, zoom: 1 };

  // Front-facing hemisphere test for the globe. Returns true when the given
  // (lon, lat) point sits on the side of the sphere visible to the camera.
  // Spherical law of cosines: cos(angular distance) = sinφ1·sinφ2 +
  // cosφ1·cosφ2·cos(Δλ). Positive ⇒ less than 90° away from the camera
  // sub-point ⇒ front-facing.
  function isOnFront(view, lon, lat) {
    const φ1 = (view.lat * Math.PI) / 180;
    const λ1 = (view.lng * Math.PI) / 180;
    const φ2 = (lat * Math.PI) / 180;
    const λ2 = (lon * Math.PI) / 180;
    return (
      Math.sin(φ1) * Math.sin(φ2) +
      Math.cos(φ1) * Math.cos(φ2) * Math.cos(λ2 - λ1) > 0
    );
  }

  // Project every node's geo position to current screen pixels, snapshot
  // into mapPos. Used as the position target/origin for the modeT tween
  // when entering or leaving Map mode (the 800 ms slide that morphs
  // tiles between Explore-cluster and Map-cluster screen positions).
  // At rest in Map mode, HTML tiles are hidden and the native Mapbox
  // circle layer is the sole node renderer — so mapPos doesn't need to
  // track live pans/zooms for the HTML layer.
  function refreshMapPos() {
    if (!mapInstance) return;
    const fresh = new Map();
    for (const [id, pos] of nodeGeoPositions) {
      const screen = mapInstance.project(pos);
      if (!Number.isFinite(screen.x) || !Number.isFinite(screen.y)) continue;
      fresh.set(id, { px: screen.x, py: screen.y });
    }
    mapPos = fresh;
  }

  // Interpolated positions: weighted blend across all three modes. The
  // weights vector always sums to 1. For nodes missing a target in some
  // mode (undated → no timeline pos; unplaced → no map pos), we fall back
  // to the explore position for the math AND set that mode's alpha
  // contribution to 0 — so the node holds steady at explore-pos while
  // fading out as that mode's weight rises.
  $: positioned = nodes.map((n) => {
    const ep = explorePos.get(n.id);
    const tp = timelinePos.get(n.id);
    const mp = mapPos.get(n.id);
    const w = $weights;
    const tpDef = tp ?? ep;
    const mpDef = mp ?? ep;
    const px = w.explore * ep.px + w.timeline * tpDef.px + w.map * mpDef.px;
    const py = w.explore * ep.py + w.timeline * tpDef.py + w.map * mpDef.py;
    // Per-mode visibility: 1 if positioned in that mode, 0 if not.
    const aE = 1;
    const aT = tp ? 1 : 0;
    const aM = mp ? 1 : 0;
    const alpha = w.explore * aE + w.timeline * aT + w.map * aM;
    return { ...n, px, py, alpha };
  });
  $: byId = new Map(positioned.map((n) => [n.id, n]));

  // Back-of-globe edge culling. Tiles already get display:none in the
  // imperative path; edges are SVG paths driven by Svelte reactivity, so
  // we need a separate filter here. Active only when fully in Map mode
  // (during the 800 ms transition we let everything render to avoid edges
  // popping mid-flight). Returns null when culling is off — edge filters
  // treat null as "pass through."
  $: frontFacingIds = (() => {
    if (!inMap || $weights.map < 0.999 || !mapInstance) return null;
    const set = new Set();
    for (const [id, pos] of nodeGeoPositions) {
      if (isOnFront(mapView, pos[0], pos[1])) set.add(id);
    }
    return set;
  })();
  function passesFrontCull(edge) {
    if (!frontFacingIds) return true;
    return frontFacingIds.has(edge.source) && frontFacingIds.has(edge.target);
  }

  // Live-projected positions for nodes that participate in current edges.
  // In Map mode at rest, byId.get(...).px/py is stale (mapPos is a snapshot
  // taken at transition boundaries). For edges to follow the globe as the
  // user pans/zooms/rotates, we re-project the small set of edge endpoints
  // on every mapView change. Restricting to edge endpoints keeps the per-
  // frame cost tiny (typically < 20 entries) versus re-projecting all 500
  // tiles. Returns null when the live path doesn't apply — edge rendering
  // falls back to byId.
  $: edgeEndpointIds = (() => {
    const set = new Set();
    for (const e of selectionEdges) { set.add(e.source); set.add(e.target); }
    for (const e of hoverEdges)     { set.add(e.source); set.add(e.target); }
    for (const e of backboneEdges)  { set.add(e.source); set.add(e.target); }
    return set;
  })();
  $: liveEdgePositions = (() => {
    // Explicit read of mapView so Svelte tracks it as a dep — this
    // reactive needs to re-run on every map pan/zoom/rotate so edges
    // glide along with the globe. mapInstance.project() reads Mapbox's
    // internal camera state directly, which Svelte can't observe; mapView
    // is the visible-to-Svelte mirror updated in on('move').
    void mapView;
    if (!inMap || $weights.map < 0.999 || !mapInstance) return null;
    const m = new Map();
    for (const id of edgeEndpointIds) {
      const pos = nodeGeoPositions.get(id);
      if (!pos) continue;
      const screen = mapInstance.project(pos);
      if (!Number.isFinite(screen.x) || !Number.isFinite(screen.y)) continue;
      const baseline = byId.get(id) ?? {};
      m.set(id, { ...baseline, px: screen.x, py: screen.y });
    }
    return m;
  })();

  // Two layers of edges:
  //   - selectionEdges: sticky, drawn at full strength. Set when the user
  //     clicks a node; persists until they click another node or clear.
  //   - hoverEdges: ephemeral preview, drawn lighter. Set when hovering a
  //     node that isn't the current selection. Hover never replaces the
  //     sticky selection — they coexist so the user can compare the
  //     selected node's neighborhood against a candidate.
  // In Map mode, both edge endpoints must have a map position
  // (nodeGeoPositions entry); otherwise the template would fall back
  // to byId.get(...) which returns explore-mode screen coords —
  // causing arcs to land at random places relative to the globe.
  // Cultures missing from CULTURE_COORDS, or nodes with null culture,
  // get filtered here so we never render a misplaced arc.
  function hasMapPos(edge) {
    return nodeGeoPositions.has(edge.source) && nodeGeoPositions.has(edge.target);
  }

  $: selectionEdges = (() => {
    // Read frontFacingIds at the top so Svelte tracks it as a dep — the
    // call goes through passesFrontCull() (a regular function), and
    // Svelte's compile-time dep tracker doesn't follow into function
    // bodies, so without this read the cull would only update on
    // selection changes, not on globe rotation.
    void frontFacingIds;
    void nodeGeoPositions; // tracked dep for hasMapPos()
    if ($selection == null) return [];
    return edges.filter((e) =>
      (e.source === $selection || e.target === $selection) &&
      e.shared.some((s) => $activeDimensions.has(s.type)) &&
      passesFrontCull(e) &&
      (!inMap || hasMapPos(e))
    );
  })();

  $: hoverEdges = (() => {
    void frontFacingIds; // see selectionEdges
    void nodeGeoPositions; // tracked dep for hasMapPos()
    if ($interaction == null || $interaction === $selection) return [];
    // Avoid drawing the same edge twice when the hovered node is a
    // neighbor of the selected node — the sticky version wins.
    const stickyKeys = new Set(selectionEdges.map((e) => `${e.source}|${e.target}`));
    return edges.filter((e) => {
      if (stickyKeys.has(`${e.source}|${e.target}`)) return false;
      return (e.source === $interaction || e.target === $interaction) &&
        e.shared.some((s) => $activeDimensions.has(s.type)) &&
        passesFrontCull(e) &&
        (!inMap || hasMapPos(e));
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
    void frontFacingIds; // see selectionEdges
    void nodeGeoPositions; // tracked dep for hasMapPos()
    if (!$storyThread || $storyChain.length < 2) return [];
    const out = [];
    for (let i = 0; i < $storyChain.length - 1; i++) {
      const edge = {
        source: $storyChain[i].id,
        target: $storyChain[i + 1].id,
        i,
      };
      if (!passesFrontCull(edge)) continue;
      if (inMap && !hasMapPos(edge)) continue;
      out.push(edge);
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

  // Edge path: weighted blend of three control-point styles, one per mode.
  //   explore  → control at linear midpoint  (straight line)
  //   timeline → control offset HORIZONTALLY from centerX  (left/right arch)
  //   map      → control offset VERTICALLY above midpoint  (rises like a great-circle arc)
  // For any pair-mode transition, the control point lerps continuously.
  // Side (left or right) on timeline arcs is deterministic by id parity so
  // edges balance instead of all crowding one side.
  function edgePath(a, b) {
    if (!a || !b) return "";
    const x1 = a.px, y1 = a.py;
    const x2 = b.px, y2 = b.py;
    const linearMidX = (x1 + x2) / 2;
    const midY = (y1 + y2) / 2;
    const w = $weights;
    // Timeline horizontal arc
    const yearSpan = Math.abs((a.dateBegin ?? 0) - (b.dateBegin ?? 0));
    const tlOffset = Math.min(300, Math.max(80, yearSpan * 0.4));
    const side = ((a.id + b.id) % 2 === 0) ? 1 : -1;
    const tlArcedX = centerX + side * tlOffset;
    // Map vertical arc (rises above midpoint, height ~ pixel distance)
    const mapDist = Math.hypot(x2 - x1, y2 - y1);
    const mapArcH = Math.min(160, Math.max(20, mapDist * 0.25));
    // Weighted blend
    const ctrlX = (w.explore + w.map) * linearMidX + w.timeline * tlArcedX;
    const ctrlY = midY - w.map * mapArcH;
    return `M ${x1} ${y1} Q ${ctrlX} ${ctrlY} ${x2} ${y2}`;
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

    // Map mode: drive Mapbox's camera, NOT d3-zoom. The d3-zoom transform
    // must stay at identity in Map mode because the SVG edge layer's <g>
    // transform reads from it — applying a non-identity d3-zoom transform
    // here would double-transform the arcs (their coords are already in
    // Mapbox-projected screen space) while leaving the Mapbox circle
    // layer untouched, causing the arcs to drift off the dots.
    if (inMap) {
      if (!mapInstance) return;
      const pos = nodeGeoPositions.get(id);
      if (!pos) return;
      if (animate) {
        mapInstance.easeTo({ center: pos, duration: 600 });
      } else {
        mapInstance.setCenter(pos);
      }
      return;
    }

    // Explore: d3-zoom transform, full 2D pan/zoom.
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

  // Carry the user's selection across mode switches: when they toggle
  // Multi-relational ↔ Temporal ↔ Geographical with a node selected, pan
  // the new mode's camera to that node so they don't have to hunt for it.
  // Fires AFTER the 800 ms weights tween so panToNode reads the new
  // mode's settled coordinates — Explore reads byId (which interpolates
  // through $weights and would land mid-tween if called immediately),
  // and using a consistent delay across modes keeps the timing predictable.
  // clearTimeout guards against rapid toggling: each new mode change
  // cancels the previous pending pan so we don't jump twice or land on
  // the wrong intermediate state.
  let lastViewModeForCentering = $viewMode;
  let modeCenterTimer = null;
  $: if ($viewMode !== lastViewModeForCentering) {
    lastViewModeForCentering = $viewMode;
    if (modeCenterTimer) clearTimeout(modeCenterTimer);
    if ($selection != null) {
      modeCenterTimer = setTimeout(() => {
        modeCenterTimer = null;
        // Re-check selection at fire time — user may have cleared it
        // during the 800 ms wait.
        if ($selection != null) {
          panToNode($selection, true, $storyThread ? STORY_SCALE : null);
        }
      }, 800);
    }
  }
  onDestroy(() => {
    if (modeCenterTimer) clearTimeout(modeCenterTimer);
  });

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
        // Disable d3-zoom in modes where it doesn't belong:
        //   timeline → page scroll owns navigation
        //   map      → mapbox-gl owns pan/zoom on its own canvas
        if (currentViewMode === "timeline" || currentViewMode === "map") return false;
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
    // Eager-init Mapbox so the first toggle into Map mode has a populated
    // mapPos snapshot ready (avoids the "tiles snap into place when basemap
    // finally loads" flicker on first entry). Cheap to leave the basemap
    // hidden behind opacity:0 — Mapbox doesn't render a visible canvas
    // until something asks it to.
    queueMicrotask(() => ensureMap());
  });

  // Mapbox lifecycle. The map instance is created lazily on first entry to
  // Map mode and kept alive thereafter (cheap to leave behind a hidden
  // basemap layer; expensive to re-init every toggle). On every map move
  // event, refresh the imperative tile positions if the mode tween has
  // settled — during the tween, Svelte owns positions via the snapshot.
  function ensureMap() {
    if (mapInstance || !mapContainerEl || !PUBLIC_MAPBOX_API_KEY) return;
    mapInstance = new mapboxgl.Map({
      container: mapContainerEl,
      style: "mapbox://styles/mapbox/light-v11",
      projection: "globe",
      center: [20, 20],
      zoom: 1,
      dragRotate: true,         // spin the globe (2D rotation only)
      pitchWithRotate: false,
      pitch: 0,
      attributionControl: true,
    });
    mapInstance.on("load", () => {
      // Atmosphere + space styling. The default globe projection renders
      // a starfield in space outside the planet ("galaxy" look) which
      // clashes with the cream palette and reads as sci-fi rather than
      // editorial. We:
      //   • Set space-color to --bg (#faf8f3) so the area outside the
      //     globe blends into the rest of the page.
      //   • Set star-intensity: 0 to disable stars entirely.
      //   • Tune horizon color to a slightly warmer tone so the
      //     atmosphere halo still reads as a soft glow against cream.
      mapInstance.setFog({
        "horizon-blend": 0.05,
        "color": "rgb(220, 215, 200)",
        "high-color": "rgb(245, 240, 225)",
        "space-color": "rgb(250, 248, 243)",
        "star-intensity": 0,
      });

      // Native dot layer. One Point feature per node at its geo-jittered
      // position; Mapbox handles globe projection, rotation, and back-of-
      // sphere culling natively, which is what the HTML overlay path got
      // wrong (tiles drifted on rotate). Radius and opacity interpolate
      // on zoom — heat-records-map pattern — so dots are visible at
      // globe-scale and fade out as the user zooms in past the threshold
      // where HTML thumbs take over.
      ensureNodesLayer();

      refreshMapPos();
      // Seed the reactive view with the actual initial camera.
      const c = mapInstance.getCenter();
      mapView = { lng: c.lng, lat: c.lat, zoom: mapInstance.getZoom() };
    });
    mapInstance.on("move", () => {
      // Publish camera state so reactive derivatives (front-facing edge
      // cull, liveEdgePositions) recompute. Native dots don't need any
      // per-frame work — Mapbox handles their projection internally.
      const c = mapInstance.getCenter();
      mapView = { lng: c.lng, lat: c.lat, zoom: mapInstance.getZoom() };
    });
    mapInstance.on("zoomend", () => {
      // Snapshot positions so the NEXT mode-exit tween starts from the
      // current map framing (the user may have panned/zoomed before
      // toggling back to Explore).
      refreshMapPos();
    });
  }

  // Idempotent: adds the GeoJSON source and circle layer, plus pointer
  // event handlers, on first call. Re-callable safely (no-ops after first).
  function ensureNodesLayer() {
    if (!mapInstance || mapInstance.getLayer("art-nodes")) return;
    mapInstance.addSource("art-nodes", {
      type: "geojson",
      data: buildNodesGeoJSON(),
    });
    mapInstance.addLayer({
      id: "art-nodes",
      type: "circle",
      source: "art-nodes",
      paint: {
        // Radius grows with zoom for legibility — small dots at globe scale,
        // larger dots at region scale. Visible at every zoom level (no
        // fade-out — circles are the only node renderer in Map mode).
        "circle-radius": [
          "interpolate", ["linear"], ["zoom"],
          0, 2.5,
          1, 3.5,
          2, 5,
          3, 7,
          5, 11,
        ],
        "circle-opacity": 0.95,
        "circle-color": ["coalesce", ["get", "color"], "#888"],
        "circle-stroke-color": "rgba(40,32,28,0.7)",
        "circle-stroke-width": [
          "interpolate", ["linear"], ["zoom"],
          0, 0.4,
          3, 0.8,
          5, 1.2,
        ],
      },
    });

    // Pointer interactions. Forwarded into the same selection/interaction
    // stores the voronoi overlay drives, so downstream UI (drawer, edges,
    // story controls) doesn't need a Map-mode-specific code path.
    let lastHoverId = null;
    mapInstance.on("mouseenter", "art-nodes", () => {
      mapInstance.getCanvas().style.cursor = "pointer";
    });
    mapInstance.on("mousemove", "art-nodes", (e) => {
      if (!e.features?.length) return;
      const id = e.features[0].properties.id;
      if (id !== lastHoverId) {
        lastHoverId = id;
        interaction.set(id);
      }
    });
    mapInstance.on("mouseleave", "art-nodes", () => {
      mapInstance.getCanvas().style.cursor = "";
      lastHoverId = null;
      interaction.clear();
    });
    mapInstance.on("click", "art-nodes", (e) => {
      if (!e.features?.length) return;
      selection.set(e.features[0].properties.id);
    });
    // Click on empty map area clears selection (matches voronoi behavior).
    mapInstance.on("click", (e) => {
      const hits = mapInstance.queryRenderedFeatures(e.point, { layers: ["art-nodes"] });
      if (hits.length === 0) selection.clear();
    });
  }

  function buildNodesGeoJSON() {
    const features = [];
    for (const n of nodes) {
      const pos = nodeGeoPositions.get(n.id);
      if (!pos) continue;
      features.push({
        type: "Feature",
        id: n.id,
        properties: {
          id: n.id,
          color: n.colors?.[0]?.hex ?? "#888",
        },
        geometry: { type: "Point", coordinates: pos },
      });
    }
    return { type: "FeatureCollection", features };
  }

  // Keep the native source in sync if nodeGeoPositions ever recomputes
  // after the layer is created (currently only on initial load, but safe
  // to leave reactive in case nodes ever becomes filterable here).
  $: if (mapInstance && mapInstance.getSource && mapInstance.getSource("art-nodes") && nodeGeoPositions) {
    mapInstance.getSource("art-nodes").setData(buildNodesGeoJSON());
  }

  onDestroy(() => {
    if (mapInstance) {
      mapInstance.remove();
      mapInstance = null;
    }
  });

  // Mode toggle behavior:
  //   to timeline:  reset zoom to identity (instant), scroll to top so the
  //                 user lands at Pre-1500 — the journey starts at the top.
  //   to map:       reset zoom to identity (animated) so the world fits
  //                 the canvas. Scroll resets to 0; map doesn't use it.
  //   to explore:   smooth-scroll back to top of canvas + animate zoom to
  //                 identity over 800 ms in parallel with the position tween,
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
    // Always reset d3-zoom to identity on toggle — d3 isn't owning the
    // camera in timeline/map and a stale transform would jump on return.
    if (to === "timeline") {
      select(containerEl).call(zoomBehavior.transform, zoomIdentity);
      containerEl.scrollTop = 0;
    } else if (to === "map") {
      containerEl.scrollTop = 0;
      select(containerEl).transition().duration(800).call(zoomBehavior.transform, zoomIdentity);
      // Mapbox: lazy-init on first Map-mode entry; snapshot the projected
      // tile positions so the modeT tween has stable target coords during
      // the 800 ms slide. After tick() the basemap container is rendered.
      ensureMap();
      if (mapInstance) {
        if (mapInstance.loaded()) refreshMapPos();
        else mapInstance.once("load", () => refreshMapPos());
      }
    } else {
      // back to explore
      containerEl.scrollTo({ top: 0, behavior: "smooth" });
      select(containerEl).transition().duration(800).call(zoomBehavior.transform, zoomIdentity);
      // Leaving Map: snapshot CURRENT projected positions so the reverse
      // tween starts from where tiles actually are on screen (the user
      // may have panned/zoomed the map while in Map mode).
      if (from === "map" && mapInstance) refreshMapPos();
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

<div class="atlas-shell">
<div
  class="atlas"
  class:timeline-mode={inTimeline}
  class:scroll-mode={scrollMode}
  class:map-mode={inMap}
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
    <!-- Mapbox basemap container. Always present in the DOM (cheap), with
         opacity tied to the map weight so it fades in/out alongside the
         tween. Pointer-events flip off when not in Map mode so it doesn't
         intercept clicks meant for tiles. -->
    <div
      class="mapbox-basemap"
      bind:this={mapContainerEl}
      style:opacity={$weights.map}
      style:pointer-events={inMap ? "auto" : "none"}
    ></div>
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
          <g class="axis" style:opacity={modeT}>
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
            {@const a = liveEdgePositions?.get(edge.source) ?? byId.get(edge.source)}
            {@const b = liveEdgePositions?.get(edge.target) ?? byId.get(edge.target)}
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
            {@const a = liveEdgePositions?.get(edge.source) ?? byId.get(edge.source)}
            {@const b = liveEdgePositions?.get(edge.target) ?? byId.get(edge.target)}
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
            {@const a = liveEdgePositions?.get(edge.source) ?? byId.get(edge.source)}
            {@const b = liveEdgePositions?.get(edge.target) ?? byId.get(edge.target)}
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

    <!-- HTML thumb layer. Fades out as we transition into Map mode and
         is fully invisible at rest there — Map mode's node visuals are
         the native Mapbox circle layer. In Explore/Timeline this is fully
         visible and handles all the rendering. -->
    <div
      class="nodes"
      style:transform={cssTransform}
      style:opacity={1 - $weights.map}
      style:display={$weights.map > 0.999 ? "none" : "block"}
    >
      {#each positioned as node (node.id)}
        <Artwork
          {node}
          size={NODE_SIZE}
          opacity={opacityMap.get(node.id) ?? 1}
          highlighted={$interaction === node.id}
          selected={$selection === node.id}
          on:click={() => selection.set(node.id)}
          on:mouseenter={() => interaction.set(node.id)}
          on:mouseleave={() => interaction.clear()}
        />
      {/each}
    </div>

    {#if voronoi}
      <!-- Voronoi handles hover/click for HTML thumbs. In Map mode the
           Mapbox circle layer owns all interaction, so we disable pointer
           events on the voronoi cells so clicks reach the basemap canvas. -->
      <svg
        class="voronoi"
        width={width}
        height={innerHeight}
        style:pointer-events={inMap ? "none" : "auto"}
      >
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
  {:else if !inTimeline && !inMap && !atFit}
    <button class="reset-view" on:click={() => fitToView(true)} aria-label="Fit to view">Fit to view</button>
  {/if}
</div>

<!-- Scroll cue: appears when entering Temporal view, fades after the user
     starts scrolling. Sibling of .atlas (not inside it) so it stays anchored
     to the canvas viewport instead of scrolling away with the content. -->
<div
  class="scroll-cue"
  class:visible={inTimeline && scrollTop < 80}
  aria-hidden="true"
>
  <span class="cue-arrow">↓</span>
  <span class="cue-label">Scroll</span>
</div>
</div>

<style>
  .atlas-shell {
    position: relative;
    width: 100%;
    height: 100%;
  }
  .atlas {
    position: relative;
    width: 100%;
    height: 100%;
    background: var(--bg);
    overflow: hidden;
    cursor: grab;
  }

  /* Floating scroll affordance, only meaningful in Temporal view. Anchored
     to the canvas viewport (sibling of .atlas, not child) so it doesn't
     scroll out of view with the tall timeline content. Pulses gently and
     fades once the user has scrolled past 80px. */
  .scroll-cue {
    position: absolute;
    bottom: 1.4rem;
    left: 50%;
    transform: translateX(-50%);
    z-index: 6;
    pointer-events: none;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.2rem;
    padding: 0.7rem 1.15rem 0.6rem;
    background: var(--fg);
    border: 1px solid var(--fg);
    border-radius: 999px;
    color: var(--bg);
    font-size: 0.72rem;
    font-weight: 600;
    letter-spacing: 0.18em;
    text-transform: uppercase;
    box-shadow: 0 6px 20px rgba(0, 0, 0, 0.18);
    opacity: 0;
    transition: opacity 350ms ease;
  }
  .scroll-cue.visible { opacity: 1; }
  .scroll-cue .cue-arrow {
    font-size: 1.05rem;
    line-height: 1;
    animation: cue-bounce 1.6s ease-in-out infinite;
  }
  @keyframes cue-bounce {
    0%, 100% { transform: translateY(0); }
    50% { transform: translateY(4px); }
  }
  @media (prefers-reduced-motion: reduce) {
    .scroll-cue .cue-arrow { animation: none; }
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

  /* Mapbox basemap: full-bleed under everything else in atlas-inner.
     Opacity follows $weights.map so it fades in/out alongside the
     position tween. */
  .mapbox-basemap {
    position: absolute;
    inset: 0;
    z-index: 0;
    transition: opacity 200ms ease;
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
  /* Map mode: voronoi cells must NOT capture pointer events, otherwise
     drag events never reach the Mapbox canvas underneath and the globe
     can't rotate. Tiles handle hover/click directly via their own
     handlers (the `pointer-events: auto` rule below).
     `:global()` is needed for `.artwork` because the figure is rendered
     by the child Artwork.svelte component — Svelte's scoped CSS would
     otherwise strip this selector as "unused" from this component's
     perspective. */
  .atlas.map-mode svg.voronoi { pointer-events: none; }
  .atlas.map-mode :global(.artwork) {
    pointer-events: auto;
    cursor: pointer;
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
