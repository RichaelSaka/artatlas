<script>
  // Single node tile — renders a thumbnail at the node's projected position.
  // Pure visual; the Voronoi overlay above handles interaction.
  export let node;
  export let size = 28;
  export let opacity = 1;
  export let highlighted = false;
  export let selected = false;

  // Track image-load failures so we can swap the browser's broken-image
  // icon for a styled placeholder. Without this, a failed thumb renders
  // as a tiny multicolored "?" icon that reads as "greyed out / broken".
  let broken = false;
</script>

<figure
  class="artwork"
  class:highlighted
  class:selected
  class:broken
  style="left: {node.px}px; top: {node.py}px; width: {size}px; height: {size}px; opacity: {opacity};"
>
  {#if !broken}
    <img
      src="/thumbs/{node.id}.jpg"
      alt={node.title}
      decoding="async"
      on:error={() => (broken = true)}
    />
  {/if}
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
  /* Broken-thumb fallback: a subtle striped fill so it reads as "image
     unavailable" rather than "greyed-out / inactive". The pattern uses
     the existing palette so it doesn't draw the eye. */
  .artwork.broken {
    background: repeating-linear-gradient(
      45deg,
      var(--bg-elevated) 0 4px,
      var(--line) 4px 6px
    );
  }
</style>
