<script>
  // Landing page. Minimal for now — the real surface is /explore.
</script>

<main class="landing">
  <h1>Art Atlas</h1>
  <p class="tagline">Interactive networks for collections exploration and art discovery.</p>
  <p class="lede">
    A study of node-link visualizations across 500 artworks from the Harvard Art Museums.
  </p>
  <a class="cta primary" href="/explore">Enter the Atlas →</a>
  <p class="ctas-hint">
    Pan, zoom, filter, click any node. Switch to <strong>Timeline view</strong> to see the same 500 works arranged on a banded year axis,
    or pick a thread to read a guided walk along one connection type.
  </p>
</main>

<style>
  .landing {
    max-width: 38rem;
    margin: 0 auto;
    padding: 18vh 1.5rem 4rem;
  }
  h1 {
    font-size: clamp(2.5rem, 6vw, 4rem);
    margin-bottom: 0.5rem;
  }
  .tagline {
    font-size: 1.1rem;
    color: var(--fg-muted);
    margin: 0 0 2rem;
  }
  .lede {
    font-size: 1rem;
    color: var(--fg-muted);
    margin-bottom: 2.5rem;
  }
  .cta {
    display: inline-block;
    padding: 0.7rem 1.2rem;
    border-radius: var(--radius);
    font-size: 0.95rem;
    text-decoration: none;
    border: 1px solid var(--fg);
    margin-bottom: 1.5rem;
  }
  .cta.primary {
    background: var(--fg);
    color: var(--bg);
  }
  .cta.primary:hover { background: var(--accent); border-color: var(--accent); }
  .ctas-hint {
    font-size: 0.85rem;
    color: var(--fg-faint);
    line-height: 1.6;
    max-width: 30rem;
  }
</style>
