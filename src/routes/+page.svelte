<script>
  // Landing page. Minimal for now — the real surface is /explore.
</script>

<main class="landing">
  <h1>Art Atlas</h1>
  <p class="tagline">Interactive networks for collections exploration and art discovery.</p>
  <p class="lede">
    A study of node-link visualizations across 500 artworks from the Harvard Art Museums.
  </p>
  <a class="cta" href="/explore">Enter the Atlas →</a>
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
    background: var(--fg);
    color: var(--bg);
    border-radius: var(--radius);
    font-size: 0.95rem;
    text-decoration: none;
  }
  .cta:hover { background: var(--accent); }
</style>
