// Hit IDS as fast as the browser would on page load.
import fs from "node:fs/promises";
const nodes = JSON.parse(await fs.readFile("static/data/nodes.json", "utf8"));
const headers = { "User-Agent": "Mozilla/5.0", "Referer": "http://localhost:5173/" };

console.log("Firing all 500 simultaneously...");
const t0 = Date.now();
const results = await Promise.all(nodes.map(n =>
  fetch(n.primaryImageUrl + "?height=120&width=120", { headers })
    .then(r => r.status)
    .catch(e => `err:${e.message}`)
));
const ms = Date.now() - t0;

const counts = {};
for (const s of results) counts[s] = (counts[s] || 0) + 1;
console.log(`Done in ${ms}ms`);
console.log("Status counts:", counts);
