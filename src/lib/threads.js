// Visual-narrative thread descriptors. The framing sentences are the only
// authored prose anywhere in /narrative — everything else under each tile
// is structured node fields. Edit FRAMING here in one place.
//
// Each entry combines:
//   - id     — matches a key in DIMENSION_COLORS / DIMENSION_LABELS in state.js
//   - label  — short header text (mirrors DIMENSION_LABELS)
//   - color  — connector + accent (mirrors DIMENSION_COLORS)
//   - framing — the one hand-authored sentence shown on the entry card and chain header
//   - axis    — the *non-thread* node field shown beneath every tile.
//               Picked to be the most informative variation while the
//               thread is held constant. See proposal in commit message.

import { DIMENSION_LABELS, DIMENSION_COLORS } from "$lib/state.js";

export const FRAMING = {
  artist:         "Following one artist across their career.",
  culture:        "How a single culture's makers worked across mediums and centuries.",
  classification: "How one form traveled across cultures and times.",
  medium:         "How a material moved across cultures and uses.",
  color:          "How a palette persists across very different works.",
  temporal:       "What was being made at roughly the same moment, in different places.",
  period:         "Works of the same period, shifting in form and medium.",
  place:          "Works grounded in one place, shifting across centuries and hands.",
};

export const AXIS = {
  artist:         "dated",
  culture:        "medium",
  classification: "culture",
  medium:         "culture",
  color:          "culture",
  temporal:       "culture",
  period:         "medium",
  place:          "dated",
};

export const AXIS_LABEL = {
  dated: "Date",
  medium: "Medium",
  culture: "Culture",
  classification: "Classification",
};

const ORDER = ["artist", "culture", "classification", "medium", "color", "temporal", "period", "place"];

export const THREADS = ORDER.map((id) => ({
  id,
  label: DIMENSION_LABELS[id],
  color: DIMENSION_COLORS[id],
  framing: FRAMING[id],
  axis: AXIS[id],
  axisLabel: AXIS_LABEL[AXIS[id]],
}));

// Medium strings in HAM can run very long ("Pastel on beige wove paper,
// attached to canvas wrapped around stretcher"). Keep one short token per
// tile; full string is in the click-to-open detail panel.
export function truncateMedium(s, max = 28) {
  if (!s) return "";
  const comma = s.indexOf(",");
  let out = comma > 0 && comma < max ? s.slice(0, comma) : s;
  if (out.length > max) out = out.slice(0, max - 1).trimEnd() + "…";
  return out;
}

export function axisValue(node, axis) {
  if (!node) return "";
  if (axis === "medium") return truncateMedium(node.medium);
  return node[axis] ?? "";
}

// Chain construction: greedy, deterministic, no LLM.
//   1. Adjacency restricted to edges where some s in shared has s.type === thread.
//   2. Eligible starters = nodes touching ≥1 thread-eligible edge, sorted by rank asc.
//   3. From each starter, walk: pick highest-weight unvisited eligible edge, append other endpoint.
//   4. Stop at length 8 or when stuck.
//   5. If a starter yields ≥4, return it. Otherwise keep trying.
//   6. If no starter yields ≥4, return the longest partial we found, flagged.
export function buildChain(threadId, nodes, edges) {
  const byId = new Map(nodes.map((n) => [n.id, n]));

  const adj = new Map();
  for (const e of edges) {
    if (!e.shared.some((s) => s.type === threadId)) continue;
    if (!adj.has(e.source)) adj.set(e.source, []);
    if (!adj.has(e.target)) adj.set(e.target, []);
    adj.get(e.source).push(e);
    adj.get(e.target).push(e);
  }

  const starters = nodes
    .filter((n) => adj.has(n.id))
    .sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity));

  function walkFrom(start) {
    const chain = [start];
    const visited = new Set([start.id]);
    while (chain.length < 8) {
      const cur = chain[chain.length - 1];
      const cands = (adj.get(cur.id) || [])
        .filter((e) => {
          const otherId = e.source === cur.id ? e.target : e.source;
          return !visited.has(otherId);
        })
        .sort((a, b) => b.weight - a.weight);
      if (!cands.length) break;
      const e = cands[0];
      const otherId = e.source === cur.id ? e.target : e.source;
      const other = byId.get(otherId);
      if (!other) break;
      chain.push(other);
      visited.add(otherId);
    }
    return chain;
  }

  for (const s of starters) {
    const chain = walkFrom(s);
    if (chain.length >= 4) return { chain, partial: false, eligibleStarters: starters.length };
  }
  // No starter could sustain 4. Take the best partial we can find from the
  // top 20 candidates (don't re-walk all 500; degree is high, so the answer
  // is almost always in the top few).
  if (!starters.length) return { chain: [], partial: true, eligibleStarters: 0 };
  let best = walkFrom(starters[0]);
  for (const s of starters.slice(1, 20)) {
    const c = walkFrom(s);
    if (c.length > best.length) best = c;
  }
  return { chain: best, partial: true, eligibleStarters: starters.length };
}
