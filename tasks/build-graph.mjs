// Builds the Art Atlas graph from data/raw/objects.json.
// Canonicalizes attributes, computes pairwise shared-attribute edges,
// generates a plain-language reason per edge, and runs d3-force to
// precompute layout coordinates.
//
// Outputs:
//   data/output/nodes.json
//   data/output/edges.json
//   data/output/edge-histogram.txt
//   data/output/build-stats.json
//
// Usage: node tasks/build-graph.mjs [--threshold N]

import fs from "node:fs/promises";
import path from "node:path";
import { forceSimulation, forceLink, forceManyBody, forceCenter, forceCollide } from "d3-force";

const RAW = "data/raw/objects.json";
const OUT_DIR = "data/output";

const THRESHOLD_ARG = process.argv.find((a) => a.startsWith("--threshold="));
const DEFAULT_THRESHOLD = THRESHOLD_ARG
  ? parseInt(THRESHOLD_ARG.split("=")[1], 10)
  : null; // null = decide after inspecting histogram

// ---------- canonicalization ----------

function primaryCulture(c) {
  if (!c) return null;
  // HAM uses trailing "?" to mark uncertainty (e.g. "French?"). Strip it
  // so canonicalization treats them as the same culture.
  return c.split(",")[0].trim().replace(/\?+$/, "");
}

const ANON_ARTIST = /^(unidentified|unknown|anonymous|after\b|workshop of|attributed to)/i;

function primaryArtist(people) {
  if (!Array.isArray(people)) return null;
  const artist = people.find((p) => p.role === "Artist") || people[0];
  const name = artist?.name;
  if (!name) return null;
  if (ANON_ARTIST.test(name)) return null; // anonymous shouldn't count as a shared artist
  return name;
}

// Bucket a free-text medium string into coarse keyword tags.
// Multiple tags allowed (e.g. "ink and gold on silk" -> ["ink", "metal-leaf"]).
const MEDIUM_RULES = [
  [/oil\b/i, "oil-paint"],
  [/watercolor|gouache|tempera/i, "water-based-paint"],
  [/acrylic/i, "acrylic"],
  [/\bink\b|sumi/i, "ink"],
  [/pastel|charcoal|graphite|crayon|chalk|pencil/i, "drawing-medium"],
  [/woodblock|woodcut|wood-engraving/i, "woodblock"],
  [/etching|engraving|drypoint|aquatint|mezzotint/i, "intaglio"],
  [/lithograph/i, "lithograph"],
  [/screenprint|silkscreen|serigraph/i, "screenprint"],
  [/albumen print|gelatin|daguerreotype|cyanotype|platinum print|salted paper|silver print|silver gelatin|carbon print/i, "photo-process"],
  [/bronze/i, "bronze"],
  [/marble/i, "marble"],
  [/limestone|sandstone|granite|\bstone\b/i, "stone"],
  [/wood\b/i, "wood"],
  [/terracotta|earthenware|stoneware|porcelain|ceramic/i, "ceramic"],
  [/silk\b/i, "silk"],
  [/cotton|linen|wool|textile/i, "textile"],
  [/\bsilver\b|\bgold\b|\bcopper\b|\bbrass\b/i, "metal"],
  [/glass/i, "glass"],
  [/jade|nephrite|jadeite/i, "jade"],
];

function mediumTags(medium) {
  if (!medium) return [];
  const tags = new Set();
  for (const [re, tag] of MEDIUM_RULES) if (re.test(medium)) tags.add(tag);
  return [...tags];
}

// Top-k colors by percent, keep HAM's `hue` token (10 buckets total).
function colorBuckets(colors, k = 3) {
  if (!Array.isArray(colors)) return [];
  return colors
    .filter((c) => c.hue && c.percent != null)
    .sort((a, b) => b.percent - a.percent)
    .slice(0, k)
    .map((c) => c.hue.toLowerCase());
}

function placeIds(places) {
  if (!Array.isArray(places)) return [];
  return places.map((p) => p.placeid).filter((id) => id != null);
}

function placeName(places) {
  if (!Array.isArray(places) || !places.length) return null;
  return places[0].displayname || null;
}

function buildNode(o) {
  const culture = primaryCulture(o.culture);
  const artist = primaryArtist(o.people);
  const colors = colorBuckets(o.colors);
  const places = placeIds(o.places);
  const mediums = mediumTags(o.medium);

  return {
    id: o.objectid,
    title: o.title,
    artist,
    people: (o.people || []).map((p) => ({ name: p.name, role: p.role, displaydate: p.displaydate })),
    dated: o.dated,
    dateBegin: o.datebegin,
    dateEnd: o.dateend,
    century: o.century || null,
    culture,
    period: o.period || null,
    classification: o.classification,
    medium: o.medium,
    mediumTags: mediums,
    technique: o.technique || null,
    colors: (o.colors || []).slice(0, 5).map((c) => ({ hex: c.color, hue: c.hue, percent: c.percent })),
    colorBuckets: colors,
    placeName: placeName(o.places),
    places,
    primaryImageUrl: o.primaryimageurl,
    url: o.url,
    department: o.department,
    rank: o.rank,
  };
}

// ---------- edge attribute matching ----------

// Each match function returns { matched: bool, value: string | null }.
// `value` is what we use to template the reason text.
const DIM = {
  artist: (a, b) => {
    if (a.artist && b.artist && a.artist === b.artist) return { matched: true, value: a.artist };
    return { matched: false };
  },
  culture: (a, b) => {
    if (a.culture && b.culture && a.culture === b.culture) return { matched: true, value: a.culture };
    return { matched: false };
  },
  classification: (a, b) => {
    if (a.classification && b.classification && a.classification === b.classification)
      return { matched: true, value: a.classification };
    return { matched: false };
  },
  medium: (a, b) => {
    const shared = a.mediumTags.filter((t) => b.mediumTags.includes(t));
    if (shared.length) return { matched: true, value: shared[0] };
    return { matched: false };
  },
  color: (a, b) => {
    const shared = a.colorBuckets.filter((c) => b.colorBuckets.includes(c));
    if (shared.length) return { matched: true, value: shared[0] };
    return { matched: false };
  },
  temporal: (a, b) => {
    if (typeof a.dateBegin !== "number" || typeof b.dateBegin !== "number") return { matched: false };
    const diff = Math.abs(a.dateBegin - b.dateBegin);
    if (diff <= 25) return { matched: true, value: `~${Math.round((a.dateBegin + b.dateBegin) / 20) * 10}s` };
    return { matched: false };
  },
  period: (a, b) => {
    if (a.period && b.period && a.period === b.period) return { matched: true, value: a.period };
    return { matched: false };
  },
  place: (a, b) => {
    const shared = a.places.filter((p) => b.places.includes(p));
    if (shared.length) return { matched: true, value: shared[0] };
    return { matched: false };
  },
};

const DIM_NAMES = Object.keys(DIM);

function matchAll(a, b) {
  const shared = [];
  for (const name of DIM_NAMES) {
    const r = DIM[name](a, b);
    if (r.matched) shared.push({ type: name, value: r.value });
  }
  return shared;
}

// ---------- reason templating ----------

function describeMedium(tag) {
  return ({
    "oil-paint": "oil paint",
    "water-based-paint": "watercolor or tempera",
    "acrylic": "acrylic",
    "ink": "ink",
    "drawing-medium": "drawing media",
    "woodblock": "woodblock printing",
    "intaglio": "intaglio printmaking",
    "lithograph": "lithography",
    "screenprint": "screenprinting",
    "photo-process": "photographic processes",
    "bronze": "bronze",
    "marble": "marble",
    "stone": "stone",
    "wood": "wood",
    "ceramic": "ceramic",
    "silk": "silk",
    "textile": "textile",
    "metal": "metal",
    "glass": "glass",
    "jade": "jade",
  })[tag] || tag;
}

function reasonFor(a, b, shared) {
  const types = new Set(shared.map((s) => s.type));
  const sharedByType = Object.fromEntries(shared.map((s) => [s.type, s.value]));

  // Header noun phrase: "<century> <culture> <classification>"
  const np = [];
  if (types.has("temporal") && a.century && a.century === b.century) {
    np.push(a.century);
  } else if (types.has("temporal")) {
    np.push(`${sharedByType.temporal}-era`);
  }
  if (types.has("culture")) np.push(sharedByType.culture);
  if (types.has("classification")) np.push(sharedByType.classification.toLowerCase());

  let head;
  if (np.length) head = `Both are ${np.join(" ")}`;
  else head = "Both works";

  // Tail: shared specifics, ordered most → least specific.
  const tail = [];
  if (types.has("artist")) tail.push(`by ${sharedByType.artist}`);
  if (types.has("medium")) tail.push(`in ${describeMedium(sharedByType.medium)}`);
  if (types.has("color")) tail.push(`with shared ${sharedByType.color} tones`);
  if (types.has("place")) tail.push(`tied to a common place`);
  if (types.has("period") && !types.has("culture")) tail.push(`from the ${sharedByType.period} period`);

  if (tail.length === 0) return head + ".";
  return `${head}, ${tail.join(", ")}.`;
}

// ---------- main ----------

function histogram(values) {
  const counts = {};
  for (const v of values) counts[v] = (counts[v] || 0) + 1;
  const max = Math.max(...Object.values(counts));
  const lines = [];
  const keys = Object.keys(counts).map(Number).sort((a, b) => a - b);
  for (const k of keys) {
    const n = counts[k];
    const bar = "█".repeat(Math.round((n / max) * 50));
    lines.push(`  weight ${String(k).padStart(2)}: ${String(n).padStart(7)}  ${bar}`);
  }
  return lines.join("\n");
}

async function main() {
  const raw = JSON.parse(await fs.readFile(RAW, "utf8"));
  const nodes = raw.map(buildNode);

  // Pairwise edge candidates with all weights, so we can plot the histogram first.
  const candidates = [];
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const shared = matchAll(nodes[i], nodes[j]);
      if (shared.length === 0) continue;
      candidates.push({ source: nodes[i].id, target: nodes[j].id, shared, weight: shared.length });
    }
  }

  const weights = candidates.map((c) => c.weight);
  const histText = histogram(weights);
  const histPath = path.join(OUT_DIR, "edge-histogram.txt");
  await fs.mkdir(OUT_DIR, { recursive: true });
  await fs.writeFile(histPath, `Edge candidates by weight (out of ${candidates.length} pairs):\n${histText}\n`);

  console.log(`\nEdge weight histogram (${candidates.length} candidate pairs):`);
  console.log(histText);

  // Decide threshold.
  let threshold = DEFAULT_THRESHOLD;
  if (threshold == null) {
    // Heuristic: pick the smallest threshold that yields ~3000-8000 edges.
    // (Nodes ~500 -> avg degree 12-32 keeps the multi-relational view legible
    // while still giving each node multiple connections.)
    for (let t = 8; t >= 2; t--) {
      const n = candidates.filter((c) => c.weight >= t).length;
      if (n >= 3000 && n <= 8000) { threshold = t; break; }
    }
    if (threshold == null) {
      // fallback: pick the threshold producing the highest count <= 8000
      for (let t = 2; t <= 8; t++) {
        const n = candidates.filter((c) => c.weight >= t).length;
        if (n <= 8000) { threshold = t; break; }
      }
    }
    if (threshold == null) threshold = 5;
  }

  const edgesRaw = candidates.filter((c) => c.weight >= threshold);

  // Floor: every node should have at least MIN_DEGREE edges so the force layout
  // doesn't fling isolates off into space and so detail-view "Connections"
  // panes are never empty. Pull supplementary edges from below-threshold
  // candidates, picking the heaviest first.
  const MIN_DEGREE = 3;
  const degree = new Map();
  for (const e of edgesRaw) {
    degree.set(e.source, (degree.get(e.source) || 0) + 1);
    degree.set(e.target, (degree.get(e.target) || 0) + 1);
  }
  const usedKey = new Set(edgesRaw.map((e) => `${e.source}|${e.target}`));
  // Sort below-threshold candidates by weight desc so we promote the strongest.
  const supplementary = candidates
    .filter((c) => c.weight < threshold)
    .sort((a, b) => b.weight - a.weight);
  let added = 0;
  for (const c of supplementary) {
    const ds = degree.get(c.source) || 0;
    const dt = degree.get(c.target) || 0;
    if (ds >= MIN_DEGREE && dt >= MIN_DEGREE) continue;
    const k = `${c.source}|${c.target}`;
    if (usedKey.has(k)) continue;
    edgesRaw.push({ ...c, supplementary: true });
    usedKey.add(k);
    degree.set(c.source, ds + 1);
    degree.set(c.target, dt + 1);
    added++;
  }
  if (added) console.log(`  + ${added} supplementary edges to enforce min degree ${MIN_DEGREE}`);

  // Resolve per-edge reason.
  const aById = new Map(nodes.map((n) => [n.id, n]));
  const edges = edgesRaw.map((e) => ({
    ...e,
    reason: reasonFor(aById.get(e.source), aById.get(e.target), e.shared),
  }));

  console.log(`\nThreshold chosen: ≥${threshold}  →  ${edges.length} edges`);

  // ---------- d3-force layout ----------
  const simNodes = nodes.map((n) => ({ id: n.id }));
  const simLinks = edges.map((e) => ({ source: e.source, target: e.target, weight: e.weight }));

  // Layout tuning rationale:
  //   - charge -260: dense clusters were still pinned to the collide floor at -180,
  //     so pushing repulsion further breaks that floor for ~half the nodes.
  //   - collide 22 (was 14): visual node radius (14) + 8px padding so tiles don't kiss.
  //   - 700 ticks (was 400): enough iterations for the stronger forces to settle.
  // forceLink left untouched per the brief; revisit if links look stretched.
  const sim = forceSimulation(simNodes)
    .force("link", forceLink(simLinks).id((d) => d.id).distance(60).strength((l) => Math.min(1, l.weight / 8)))
    .force("charge", forceManyBody().strength(-260))
    .force("center", forceCenter(0, 0))
    .force("collide", forceCollide(22))
    .stop();

  const TICKS = 700;
  for (let i = 0; i < TICKS; i++) sim.tick();

  const xy = new Map(simNodes.map((s) => [s.id, { x: s.x, y: s.y }]));
  for (const n of nodes) {
    const p = xy.get(n.id);
    n.x = p.x;
    n.y = p.y;
  }

  // ---------- write outputs ----------
  await fs.writeFile(path.join(OUT_DIR, "nodes.json"), JSON.stringify(nodes));
  await fs.writeFile(path.join(OUT_DIR, "edges.json"), JSON.stringify(edges));

  const stats = {
    nodes: nodes.length,
    cultures: countBy(nodes, "culture"),
    classifications: countBy(nodes, "classification"),
    centuries: countBy(nodes, "century"),
    edgeCandidates: candidates.length,
    threshold,
    edges: edges.length,
    avgDegree: (edges.length * 2) / nodes.length,
    edgesByDimension: countDimensions(edges),
    weightDistribution: countBy(edges, "weight"),
  };
  await fs.writeFile(path.join(OUT_DIR, "build-stats.json"), JSON.stringify(stats, null, 2));

  console.log(`\nWrote ${nodes.length} nodes, ${edges.length} edges to ${OUT_DIR}/`);
  console.log(`Avg degree: ${stats.avgDegree.toFixed(1)}`);
  console.log(`Edges per dimension:`);
  for (const [k, v] of Object.entries(stats.edgesByDimension)) {
    console.log(`  ${k.padEnd(15)} ${v}`);
  }
}

function countBy(arr, key) {
  const out = {};
  for (const a of arr) {
    const v = a[key] ?? "(none)";
    out[v] = (out[v] || 0) + 1;
  }
  return out;
}

function countDimensions(edges) {
  const out = {};
  for (const e of edges) {
    for (const s of e.shared) out[s.type] = (out[s.type] || 0) + 1;
  }
  return out;
}

main().catch((e) => { console.error(e); process.exit(1); });
