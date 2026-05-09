# Art Atlas

Interactive node-link visualization of 500 artworks from the Harvard Art Museums. Pan, zoom, filter, and follow guided "threads" that walk along one type of connection between works. Switch between an organic atlas layout, a banded timeline, and a world map.

Built with [SvelteKit](https://kit.svelte.dev/) + [D3](https://d3js.org/), deployed on Vercel.

## Quick start

```bash
npm install
npm run dev
```

Open <http://localhost:5173>. The landing page links to `/explore`, which is the actual visualization.

Requires Node 20.

## Project layout

```
src/
  routes/
    +page.svelte          landing
    explore/+page.svelte  the atlas
  lib/
    components/           Atlas, Drawer, FilterChips, ThreadPicker, ...
    state.js              shared atlas store + context
    threads.js            guided-walk chain builder
static/
  data/                   nodes.json, edges.json (graph)
  thumbs-large/           cached artwork thumbnails
tasks/
  fetch-ham.mjs           pulls raw records from the HAM API
  build-graph.mjs         turns raw records into nodes + edges
  cache-images.mjs        downloads + resizes thumbnails
```

## Data pipeline

The graph and thumbnails are committed to the repo, so a fresh clone runs without any API access. Regenerate them only when you change selection, scoring, or thumbnail size:

```bash
npm run build:data
```

This runs, in order: `fetch:ham` → `build:graph` → `cache:images` → `cache:images-large`. Requires a `HAM_API_KEY` in `.env` for the fetch step.

## Deploying

Push to `main`. Vercel auto-builds with `@sveltejs/adapter-vercel` on Node 20 and serves the static graph + thumbnails directly from the bundle. No env vars are needed at deploy time — the data pipeline runs locally, not on Vercel.
