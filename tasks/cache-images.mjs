// Pre-downloads thumbnails for every node into static/<dir>/{id}.jpg.
//
// Why: Harvard's IDS image server (ids.lib.harvard.edu) rate-limits aggressively.
// Firing 500 simultaneous <img> requests on page load returns 429 Too Many
// Requests for nearly all of them, leaving broken-icon placeholders. Caching
// locally during the build sidesteps this entirely.
//
// Usage:
//   node tasks/cache-images.mjs                       (default: 120px → static/thumbs)
//   node tasks/cache-images.mjs --size=480 --out=static/thumbs-large
//   node tasks/cache-images.mjs --force               (re-download even if present)

import fs from "node:fs/promises";
import path from "node:path";

const SRC = "static/data/nodes.json";

const sizeArg = process.argv.find((a) => a.startsWith("--size="));
const outArg = process.argv.find((a) => a.startsWith("--out="));
const SIZE = sizeArg ? parseInt(sizeArg.split("=")[1], 10) : 120;
const OUT_DIR = outArg ? outArg.split("=")[1] : "static/thumbs";
const CONCURRENCY = 4;       // empirically safe — IDS 429s above ~16 concurrent
const PER_WORKER_DELAY = 80; // ms between requests in a worker
const MAX_RETRIES = 3;

const force = process.argv.includes("--force");

const headers = {
  "User-Agent": "Mozilla/5.0 (compatible; ArtAtlas/0.1; build script)",
  "Accept": "image/jpeg,image/*",
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function downloadOne(node) {
  const out = path.join(OUT_DIR, `${node.id}.jpg`);
  if (!force) {
    try {
      const stat = await fs.stat(out);
      if (stat.size > 0) return { id: node.id, skipped: true };
    } catch {}
  }
  const url = node.primaryImageUrl + `?height=${SIZE}&width=${SIZE}`;

  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      const res = await fetch(url, { headers });
      if (res.status === 429) {
        // Back off and retry; doubling each time.
        await sleep(1000 * attempt * attempt);
        continue;
      }
      if (!res.ok) return { id: node.id, error: `HTTP ${res.status}` };
      const ct = res.headers.get("content-type") || "";
      if (!ct.startsWith("image/")) return { id: node.id, error: `non-image: ${ct}` };
      const buf = Buffer.from(await res.arrayBuffer());
      await fs.writeFile(out, buf);
      return { id: node.id, bytes: buf.length };
    } catch (e) {
      if (attempt === MAX_RETRIES) return { id: node.id, error: e.message };
      await sleep(500 * attempt);
    }
  }
  return { id: node.id, error: "exceeded retries" };
}

async function main() {
  const nodes = JSON.parse(await fs.readFile(SRC, "utf8"));
  await fs.mkdir(OUT_DIR, { recursive: true });
  console.log(`Caching ${SIZE}×${SIZE} thumbnails into ${OUT_DIR}/`);

  let cursor = 0;
  let done = 0, skipped = 0, failed = 0;
  const errors = [];

  async function worker() {
    while (cursor < nodes.length) {
      const i = cursor++;
      const r = await downloadOne(nodes[i]);
      if (r.error) { failed++; errors.push(r); }
      else if (r.skipped) skipped++;
      else done++;
      if ((done + skipped + failed) % 25 === 0) {
        process.stdout.write(`  ${done + skipped + failed}/${nodes.length}  (downloaded ${done}, skipped ${skipped}, failed ${failed})\r`);
      }
      await sleep(PER_WORKER_DELAY);
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, worker));

  console.log(`\nDownloaded: ${done}`);
  console.log(`Skipped (already present): ${skipped}`);
  console.log(`Failed: ${failed}`);
  if (errors.length) {
    await fs.writeFile("data/thumb-failures.json", JSON.stringify(errors, null, 2));
    console.log("  -> data/thumb-failures.json");
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
