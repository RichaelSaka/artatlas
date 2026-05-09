<script>
  import heroArches from "../assets/hero_arches.png";
</script>

<div class="page">
  <div class="hero">
    <div class="hero-stack">
      <picture class="hero-frame">
        <img src={heroArches} alt="" />
      </picture>
      <h1 class="hero-title">Art Atlas</h1>
      <p class="hero-tagline">Interactive networks for collections exploration and art discovery in the Harvard Art Museums.</p>
    </div>
  </div>

  <main class="landing">
    <a class="cta primary" href="/explore">Enter the Atlas →</a>
  </main>
</div>

<style>
  /* Single-viewport intro. Arches fill width AND height; landing text
     overlays them near the bottom. No scrolling. */
  .page {
    position: relative;
    height: 100vh;
    width: 100vw;
    overflow: hidden;
  }

  .hero {
    position: absolute;
    inset: 0;
    z-index: 1;
  }
  /* The stack matches the image's natural aspect ratio (600 / 331), and
     scales to fill whichever viewport dimension is "larger" relative to
     that ratio. The other dimension overflows and is clipped by .page's
     overflow:hidden — this is `object-fit: cover` for an aspect-ratio
     box, the trick being that title/tagline % positions stay anchored
     to the actual arches (not to a stretched container). */
  .hero-stack {
    position: absolute;
    top: 0;
    left: 53%;
    transform: translateX(-50%);
    width: max(100vw, calc(100vh * 600 / 331));
    aspect-ratio: 600 / 331;
  }
  .hero-frame,
  .hero-frame img {
    display: block;
    width: 100%;
    height: 100%;
  }
  .hero-frame img {
    user-select: none;
    z-index: 2;
    position: relative;
  }

  .hero-title {
    position: absolute;
    top: 37%;
    left: 51%;
    transform: translateX(-50%);
    z-index: 3;
    margin: 0;
    font-size: clamp(1.6rem, 4vw, 3.2rem);
    text-align: center;
    color: var(--fg);
    white-space: nowrap;
    pointer-events: none;
  }
  .hero-tagline {
    position: absolute;
    top: calc(38% + clamp(2.2rem, 5vw, 4rem));
    left: 51%;
    transform: translateX(-50%);
    z-index: 3;
    margin: 0;
    width: min(28%, 22rem);
    text-align: center;
    color: var(--fg-muted);
    font-size: clamp(0.7rem, 1.1vw, 0.95rem);
    line-height: 1.4;
    pointer-events: none;
  }

  /* Landing text vertically centered over the arches. */
  .landing {
    position: absolute;
    left: 53%;
    top: 58%;
    transform: translate(-50%, -50%);
    z-index: 5;
    width: min(38rem, calc(100% - 2rem));
    text-align: center;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
  }
  .lede {
    font-size: 0.95rem;
    color: var(--fg-muted);
    margin: 0 auto 1rem;
    max-width: 32rem;
  }
  .cta {
    display: inline-block;
    padding: 0.6rem 1.1rem;
    border-radius: var(--radius);
    font-size: 0.92rem;
    text-decoration: none;
    border: 1px solid var(--fg);
    margin-bottom: 0.85rem;
  }
  .cta.primary {
    background: var(--fg);
    color: var(--bg);
  }
  .cta.primary:hover { background: var(--accent); border-color: var(--accent); }
  .ctas-hint {
    font-size: 0.78rem;
    color: var(--fg-faint);
    line-height: 1.55;
    max-width: 32rem;
    margin: 0 auto;
  }

  @media (max-height: 700px) {
    .ctas-hint { display: none; }
    .landing { top: 62%; }
  }
  @media (max-width: 720px) {
    .hero-title { top: 30%; }
    .hero-tagline {
      top: calc(30% + clamp(2rem, 8vw, 3rem));
      width: min(60%, 18rem);
    }
  }
</style>
