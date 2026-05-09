// Diagnostic: build chains for every thread and report length + sample.
// Used once during /narrative implementation to confirm each thread can
// sustain a ≥4-step walk on the current dataset.
//
// Usage: node tasks/check-narrative-chains.mjs

import fs from "node:fs/promises";

const THREADS = ["artist", "culture", "classification", "medium", "color", "temporal", "period", "place"];
const AXIS = {
  artist: "dated",
  culture: "medium",
  classification: "culture",
  medium: "culture",
  color: "culture",
  temporal: "culture",
  period: "medium",
  place: "dated",
};

const nodes = JSON.parse(await fs.readFile("static/data/nodes.json", "utf8"));
const edges = JSON.parse(await fs.readFile("static/data/edges.json", "utf8"));
const byId = new Map(nodes.map((n) => [n.id, n]));

function buildChain(threadId) {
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

  function walk(start) {
    const chain = [start];
    const visited = new Set([start.id]);
    while (chain.length < 8) {
      const cur = chain[chain.length - 1];
      const cands = (adj.get(cur.id) || [])
        .filter((e) => {
          const o = e.source === cur.id ? e.target : e.source;
          return !visited.has(o);
        })
        .sort((a, b) => b.weight - a.weight);
      if (!cands.length) break;
      const e = cands[0];
      const o = e.source === cur.id ? e.target : e.source;
      const node = byId.get(o);
      if (!node) break;
      chain.push(node);
      visited.add(o);
    }
    return chain;
  }

  for (const s of starters) {
    const c = walk(s);
    if (c.length >= 4) return { chain: c, partial: false, eligibleStarters: starters.length };
  }
  if (!starters.length) return { chain: [], partial: true, eligibleStarters: 0 };
  let best = walk(starters[0]);
  for (const s of starters.slice(1, 20)) {
    const c = walk(s);
    if (c.length > best.length) best = c;
  }
  return { chain: best, partial: true, eligibleStarters: starters.length };
}

console.log("Per-thread chain check:");
console.log("=".repeat(74));
for (const t of THREADS) {
  const r = buildChain(t);
  const flag = r.partial ? " [PARTIAL]" : "";
  console.log(`\n  ${t.padEnd(15)} length=${r.chain.length}  eligible-starters=${r.eligibleStarters}${flag}`);
  for (const n of r.chain) {
    const axisVal = AXIS[t] === "medium" ? (n.medium || "").slice(0, 30) : (n[AXIS[t]] || "");
    console.log(`    ${String(n.id).padEnd(8)} ${(n.title || "").slice(0, 38).padEnd(40)} ${axisVal}`);
  }
}
