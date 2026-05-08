// Deep diagnostic: download all 500 thumbnails, hash them.
// If many images share the same hash they're a placeholder.
import fs from "node:fs/promises";
import crypto from "node:crypto";

const nodes = JSON.parse(await fs.readFile("static/data/nodes.json", "utf8"));
const headers = { "User-Agent": "Mozilla/5.0", "Referer": "http://localhost:5173/" };

const sizes = new Map();
const hashes = new Map();
const records = [];
const CONCURRENCY = 16;
let cursor = 0;

async function worker() {
  while (cursor < nodes.length) {
    const n = nodes[cursor++];
    const url = n.primaryImageUrl + "?height=120&width=120";
    try {
      const res = await fetch(url, { headers });
      const buf = Buffer.from(await res.arrayBuffer());
      const hash = crypto.createHash("sha1").update(buf).digest("hex").slice(0, 12);
      sizes.set(buf.length, (sizes.get(buf.length) || 0) + 1);
      hashes.set(hash, (hashes.get(hash) || 0) + 1);
      records.push({ id: n.id, status: res.status, ct: res.headers.get("content-type"), bytes: buf.length, hash });
    } catch (e) {
      records.push({ id: n.id, error: e.message });
    }
  }
}

await Promise.all(Array.from({ length: CONCURRENCY }, worker));

// Find duplicate hashes (potential placeholders)
const dupHashes = [...hashes.entries()].filter(([, n]) => n > 3).sort((a, b) => b[1] - a[1]);
console.log("Duplicate-image hashes (count > 3):");
for (const [h, n] of dupHashes) console.log(`  ${h}  shared by ${n} nodes`);

// Distribution of byte sizes (rough)
const sizeBins = { tiny: 0, small: 0, medium: 0, large: 0 };
for (const r of records) {
  if (r.bytes == null) continue;
  if (r.bytes < 500) sizeBins.tiny++;
  else if (r.bytes < 5000) sizeBins.small++;
  else if (r.bytes < 30000) sizeBins.medium++;
  else sizeBins.large++;
}
console.log("\nSize distribution:");
for (const [k, v] of Object.entries(sizeBins)) console.log(`  ${k}: ${v}`);

// Status codes
const statuses = {};
for (const r of records) statuses[r.status ?? "error"] = (statuses[r.status ?? "error"] || 0) + 1;
console.log("\nStatuses:", statuses);
