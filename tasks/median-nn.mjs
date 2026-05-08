// Diagnostic: compute median nearest-neighbor distance among nodes in
// data/output/nodes.json. Used to verify that layout-tuning actually
// spreads the graph (Fix 1).
//
// Usage: node tasks/median-nn.mjs [path/to/nodes.json]

import fs from "node:fs/promises";

const SRC = process.argv[2] || "data/output/nodes.json";
const nodes = JSON.parse(await fs.readFile(SRC, "utf8"));

const dists = [];
for (let i = 0; i < nodes.length; i++) {
  let nn = Infinity;
  for (let j = 0; j < nodes.length; j++) {
    if (i === j) continue;
    const dx = nodes[i].x - nodes[j].x;
    const dy = nodes[i].y - nodes[j].y;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d < nn) nn = d;
  }
  dists.push(nn);
}
dists.sort((a, b) => a - b);

const median = dists[Math.floor(dists.length / 2)];
const p25 = dists[Math.floor(dists.length * 0.25)];
const p75 = dists[Math.floor(dists.length * 0.75)];
const min = dists[0];
const max = dists[dists.length - 1];

console.log(`nodes:   ${nodes.length}  (${SRC})`);
console.log(`min:     ${min.toFixed(2)}`);
console.log(`p25:     ${p25.toFixed(2)}`);
console.log(`median:  ${median.toFixed(2)}`);
console.log(`p75:     ${p75.toFixed(2)}`);
console.log(`max:     ${max.toFixed(2)}`);
