<script>
  // Entry surface for story mode inside /explore: 8 thread cards, one
  // framing sentence each. Picking a thread enters the camera-driven walk.
  import { THREADS } from "$lib/threads.js";
  import { createEventDispatcher } from "svelte";

  const dispatch = createEventDispatcher();
</script>

<section class="picker">
  <header>
    <h1>Pick a thread</h1>
    <p class="lede">
      The Atlas connects 500 artworks along eight kinds of resemblance.
      Choose one and read a chain of works held together by that thread.
    </p>
  </header>

  <ul class="cards">
    {#each THREADS as t (t.id)}
      <li>
        <button
          class="card"
          on:click={() => dispatch("pick", { threadId: t.id })}
          style:--accent={t.color}
        >
          <span class="dot" aria-hidden="true" />
          <span class="label">{t.label}</span>
          <span class="framing">{t.framing}</span>
        </button>
      </li>
    {/each}
  </ul>
</section>

<style>
  .picker {
    max-width: 960px;
    margin: 0 auto;
    padding: 4rem 1.5rem 6rem;
  }
  header {
    text-align: center;
    margin-bottom: 3rem;
  }
  h1 {
    font-size: clamp(2rem, 4vw, 2.6rem);
    margin: 0 0 0.6rem;
  }
  .lede {
    color: var(--fg-muted);
    font-size: 1rem;
    max-width: 36rem;
    margin: 0 auto;
    line-height: 1.55;
  }
  .cards {
    list-style: none;
    padding: 0;
    margin: 0;
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
    gap: 1rem;
  }
  .card {
    width: 100%;
    text-align: left;
    background: var(--bg-elevated);
    border: 1px solid var(--line);
    border-radius: var(--radius);
    padding: 1.1rem 1.2rem 1.25rem;
    cursor: pointer;
    display: grid;
    grid-template-columns: auto 1fr;
    grid-template-rows: auto auto;
    column-gap: 0.7rem;
    row-gap: 0.4rem;
    transition: border-color 200ms ease, transform 200ms ease, box-shadow 200ms ease;
  }
  .card:hover {
    border-color: var(--accent);
    transform: translateY(-2px);
    box-shadow: 0 6px 18px rgba(0, 0, 0, 0.06);
  }
  .dot {
    width: 12px;
    height: 12px;
    border-radius: 50%;
    background: var(--accent);
    grid-row: 1;
    grid-column: 1;
    margin-top: 0.4rem;
  }
  .label {
    grid-row: 1;
    grid-column: 2;
    font-family: var(--font-display);
    font-size: 1.15rem;
    line-height: 1.25;
  }
  .framing {
    grid-row: 2;
    grid-column: 2;
    color: var(--fg-muted);
    font-size: 0.92rem;
    line-height: 1.5;
  }
</style>
