// Diagnostic: HEAD-probe every primary image URL and count failures.
import fs from "node:fs/promises";
const nodes = JSON.parse(await fs.readFile("static/data/nodes.json", "utf8"));

const headers = {
  "User-Agent": "Mozilla/5.0",
  "Referer": "http://localhost:5173/",
  "Accept": "image/avif,image/webp,*/*",
};

let ok = 0, bad = 0, smallish = 0;
const failures = [];

const CONCURRENCY = 12;
let cursor = 0;

async function worker() {
  while (cursor < nodes.length) {
    const i = cursor++;
    const node = nodes[i];
    const url = node.primaryImageUrl + "?height=120&width=120";
    try {
      const res = await fetch(url, { headers, redirect: "follow" });
      const buf = await res.arrayBuffer();
      const ct = res.headers.get("content-type") || "";
      if (res.ok && ct.startsWith("image/")) {
        ok++;
        if (buf.byteLength < 1000) {
          smallish++;
          failures.push({ id: node.id, url, status: res.status, ct, bytes: buf.byteLength, note: "tiny-payload" });
        }
      } else {
        bad++;
        failures.push({ id: node.id, url, status: res.status, ct, bytes: buf.byteLength });
      }
    } catch (e) {
      bad++;
      failures.push({ id: node.id, url, error: e.message });
    }
  }
}

await Promise.all(Array.from({ length: CONCURRENCY }, worker));

console.log(`OK image:  ${ok} / ${nodes.length}`);
console.log(`Tiny (<1KB) but image:  ${smallish}`);
console.log(`Failures: ${bad}`);
if (failures.length) {
  console.log("\n--- failures sample (first 15) ---");
  for (const f of failures.slice(0, 15)) console.log(JSON.stringify(f));
  await fs.writeFile("data/image-failures.json", JSON.stringify(failures, null, 2));
  console.log(`\nFull report -> data/image-failures.json`);
}
