// Loads the precomputed graph data on the client.
// Disabling SSR keeps things simple — the graph relies on layout sizing
// and IntersectionObserver, both of which need a real DOM.

export const ssr = false;
export const prerender = false;

export async function load({ fetch }) {
  const [nodes, edges] = await Promise.all([
    fetch("/data/nodes.json").then((r) => r.json()),
    fetch("/data/edges.json").then((r) => r.json()),
  ]);
  return { nodes, edges };
}
