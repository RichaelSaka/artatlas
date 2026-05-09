// Stratified breadth fetch from the Harvard Art Museums API.
// Pulls a curated cross-section of cultures/centuries/classifications,
// filters to objects with rich metadata + free-use imagery, and writes
// a deduplicated raw cache to data/raw/objects.json.
//
// Usage: node tasks/fetch-ham.mjs

import "dotenv/config";
import fs from "node:fs/promises";
import path from "node:path";

const API_KEY = process.env.HAM_API_KEY;
if (!API_KEY) {
  console.error("Missing HAM_API_KEY in .env");
  process.exit(1);
}

const BASE = "https://api.harvardartmuseums.org";
const FIELDS = [
  "objectid", "title", "dated", "datebegin", "dateend",
  "century", "culture", "period", "classification", "medium", "technique",
  "people", "places", "primaryimageurl", "url", "colors",
  "imagepermissionlevel", "rank", "department", "verificationlevel"
].join(",");

// Hand-curated cultures spanning continents + traditions. The goal is
// breadth, not balance — we aim for ~45 items per culture by default,
// with explicit per-culture overrides in KEEP_OVERRIDES for cases where
// we want a smaller share (e.g. trimming over-represented European
// cultures to make room for added African coverage).
const CULTURES = [
  "American", "British", "French", "Italian", "German",
  "Dutch", "Spanish", "Japanese", "Chinese", "Korean",
  "Egyptian", "Greek", "Roman", "Indian", "Mexican",
  // African additions. The original spec (Yoruba/Akan/Ethiopian) doesn't
  // pan out — HAM has those traditions in scarce supply and most lack
  // free-use imagery. The actual African cultures with usable data:
  "Coptic",         // Christian Egypt — ~72 usable
  "South African",  // ~7 usable
  "Nigerian",       // ~2 usable
];

// Per-culture cap overrides (how many to keep after stratifying).
// Used to trim over-represented cultures rather than letting all
// cultures compete for the same default 45-item slot.
const KEEP_OVERRIDES = {
  British: 15,
  French: 15,
  Coptic: 30, // limit so it doesn't dwarf the existing North-African Egyptian cluster
};

// HAM sometimes returns sub-cultures we don't want (e.g. "South Italian"
// shows up when fetching Italian; orphan-small clusters add visual noise
// without semantic distinctness). These are dropped at usability check.
const CULTURES_EXCLUDE = new Set(["South Italian"]);

const PER_CULTURE_FETCH = 200;   // fetch this many candidates per culture
const PER_CULTURE_KEEP = 45;     // default keep cap (overridden by KEEP_OVERRIDES)
const TARGET = 500;              // final cap across all cultures
const RAW_OUT = "data/raw/objects.json";
const REJECT_OUT = "data/raw/rejected.json";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchPage(culture, page) {
  const params = new URLSearchParams({
    apikey: API_KEY,
    size: "100",
    page: String(page),
    hasimage: "1",
    culture,
    fields: FIELDS,
    sort: "rank",
    sortorder: "asc", // lower rank = more popular in HAM
  });
  const url = `${BASE}/object?${params}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HAM ${res.status} for ${culture} p${page}: ${await res.text()}`);
  return res.json();
}

function isUsable(o) {
  if (!o.primaryimageurl) return "no-image";
  if (o.imagepermissionlevel !== 0) return "image-permission";
  if (!o.classification) return "no-classification";
  if (!o.culture) return "no-culture";
  if (typeof o.datebegin !== "number" || o.datebegin === 0) return "no-datebegin";
  if (!o.title) return "no-title";
  if (!o.medium) return "no-medium";
  // Drop sub-cultures we explicitly exclude (e.g. South Italian).
  // Culture in HAM may carry trailing "?" or comma-separated alts.
  const primary = o.culture.split(",")[0].trim().replace(/\?+$/, "");
  if (CULTURES_EXCLUDE.has(primary)) return "culture-excluded";
  return null;
}

// Pick at most `keep` items, distributing across (century, classification) cells
// so the breadth survives the per-culture cap.
function stratify(items, keep) {
  const cells = new Map();
  for (const item of items) {
    const cell = `${item.century || "?"}::${item.classification}`;
    if (!cells.has(cell)) cells.set(cell, []);
    cells.get(cell).push(item);
  }
  // round-robin across cells until we hit `keep`
  const out = [];
  const cellList = [...cells.values()];
  let cursor = 0;
  while (out.length < keep && cellList.some((c) => c.length > 0)) {
    const cell = cellList[cursor % cellList.length];
    cursor++;
    if (cell.length > 0) out.push(cell.shift());
  }
  return out;
}

async function fetchCulture(culture) {
  const need = PER_CULTURE_FETCH;
  const collected = [];
  for (let page = 1; collected.length < need && page <= 4; page++) {
    const data = await fetchPage(culture, page);
    if (!data.records || data.records.length === 0) break;
    collected.push(...data.records);
    if (data.records.length < 100) break;
    await sleep(150); // friendly delay
  }
  return collected;
}

async function main() {
  const all = [];
  const rejected = [];
  const seen = new Set();
  const stats = {};

  for (const culture of CULTURES) {
    process.stdout.write(`[${culture}] fetching... `);
    const raw = await fetchCulture(culture);
    const usable = [];
    for (const o of raw) {
      const reason = isUsable(o);
      if (reason) {
        rejected.push({ id: o.objectid, culture, reason });
        continue;
      }
      if (seen.has(o.objectid)) continue;
      usable.push(o);
    }
    const cap = KEEP_OVERRIDES[culture] ?? PER_CULTURE_KEEP;
    const kept = stratify(usable, cap);
    for (const k of kept) seen.add(k.objectid);
    all.push(...kept);
    stats[culture] = { fetched: raw.length, usable: usable.length, kept: kept.length };
    console.log(`fetched ${raw.length}, usable ${usable.length}, kept ${kept.length}`);
  }

  // If we overshot TARGET, round-robin trim across cultures to keep balance.
  if (all.length > TARGET) {
    const buckets = new Map();
    for (const o of all) {
      const c = o.culture.split(",")[0].trim();
      if (!buckets.has(c)) buckets.set(c, []);
      buckets.get(c).push(o);
    }
    const trimmed = [];
    const lists = [...buckets.values()];
    let i = 0;
    while (trimmed.length < TARGET && lists.some((l) => l.length > 0)) {
      const list = lists[i % lists.length];
      i++;
      if (list.length > 0) trimmed.push(list.shift());
    }
    all.length = 0;
    all.push(...trimmed);
  }

  await fs.mkdir(path.dirname(RAW_OUT), { recursive: true });
  await fs.writeFile(RAW_OUT, JSON.stringify(all, null, 2));
  await fs.writeFile(REJECT_OUT, JSON.stringify(rejected, null, 2));

  console.log("\n--- Summary ---");
  for (const [c, s] of Object.entries(stats)) {
    console.log(`  ${c.padEnd(10)} fetched=${s.fetched} usable=${s.usable} kept=${s.kept}`);
  }
  console.log(`\nFinal sample: ${all.length} objects -> ${RAW_OUT}`);
  console.log(`Rejected: ${rejected.length} -> ${REJECT_OUT}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
