<script>
  // Single node tile — renders a thumbnail at the node's projected position.
  // Pure visual; the Voronoi overlay above handles interaction.
  export let node;
  export let size = 28;
  export let opacity = 1;
  export let highlighted = false;
  export let selected = false;
</script>

<figure
  class="artwork"
  class:highlighted
  class:selected
  style="left: {node.px}px; top: {node.py}px; width: {size}px; height: {size}px; opacity: {opacity};"
>
  <img src="/thumbs/{node.id}.jpg" alt={node.title} decoding="async" />
</figure>

<style>
  .artwork {
    position: absolute;
    margin: 0;
    transform: translate(-50%, -50%);
    border: 1.5px solid var(--line);
    border-radius: 50%;
    overflow: hidden;
    background: var(--bg-elevated);
    transition: transform 150ms ease, border-color 150ms ease, box-shadow 150ms ease, opacity 200ms ease;
    pointer-events: none;
    z-index: 1;
  }
  .artwork img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }
  .artwork.highlighted {
    border-color: var(--fg);
    transform: translate(-50%, -50%) scale(1.6);
    box-shadow: 0 6px 18px rgba(0, 0, 0, 0.18);
    z-index: 5;
  }
  .artwork.selected {
    border-color: var(--accent);
    border-width: 2px;
    transform: translate(-50%, -50%) scale(1.8);
    box-shadow: 0 6px 18px rgba(184, 71, 42, 0.35);
    z-index: 6;
  }
</style>
