<script>
  // Interactive onboarding tour for /explore. Each step either:
  //   • shows an unanchored centered modal (welcome / closing) and
  //     advances on Next, or
  //   • spotlights a real UI element via a clip-path cutout in a
  //     viewport-wide dim, with a tooltip card placed beside the target.
  //     "Next" steps advance on click; "wait" steps wait for the user to
  //     perform an action (observed via atlas-state stores) before
  //     auto-advancing after a brief pulse.
  //
  // The component is /explore-specific because the step list hardcodes
  // selectors and store names from this page — see the proposal in the
  // PR for the (a)-vs-(b) decision on action wiring.
  import { getAtlasContext } from "$lib/state.js";
  import { createEventDispatcher, tick, onMount, onDestroy } from "svelte";

  export let open = false;

  const dispatch = createEventDispatcher();
  const ctx = getAtlasContext();
  const { viewMode, selection, activeDimensions } = ctx;

  // Step list. Each step:
  //   title, body                    — copy
  //   target?: string                — CSS selector; omit for unanchored
  //   mode?: "next" | "wait"         — defaults to "next"
  //   done?: (state) => boolean      — required for mode "wait"; receives
  //                                    { viewMode, selection, activeDimensions }
  //   setup?: (ctx) => void          — runs synchronously when the step is
  //                                    entered (forward, back, or initial
  //                                    open) BEFORE stepIdx changes, so any
  //                                    store writes land in the same Svelte
  //                                    reactive batch. Use this to reset
  //                                    state that would otherwise cause a
  //                                    wait-step to auto-skip (e.g. clearing
  //                                    selection so "Pick a node" actually
  //                                    waits for the user to click).
  // Step copy is intentionally short — wait-steps especially need the
  // user reading and acting in seconds.
  const STEPS = [
    {
      title: "Welcome",
      body: "Let's take a quick tour through the views and how to find connections between artworks.",
    },
    {
      title: "View selector",
      body: "Four views, highlighting different connections between the artworks",
      target: ".seg-wrap",
      mode: "next",
    },
    {
      title: "Try Temporal",
      body: "Click 'Temporal' to switch to the timeline view.",
      target: ".seg-wrap",
      mode: "wait",
      done: (s) => s.viewMode === "timeline",
    },
    {
      title: "Timeline scroll",
      body: "Scroll the canvas to walk through time. Top → bottom: Pre-1500, 1500–1900, 1900–today.",
      target: ".atlas",
      mode: "next",
    },
    {
      title: "Try Geographical",
      body: "Click 'Geographical' to see works grouped on a globe.",
      target: ".seg-wrap",
      mode: "wait",
      done: (s) => s.viewMode === "map",
    },
    {
      title: "Geographical view",
      body: "Works are grouped by culture across cities. Drag to rotate the globe; scroll to zoom in.",
      target: ".atlas",
      mode: "next",
    },
    {
      title: "Back to Multi-relational",
      body: "Click 'Multi-relational' to head back.",
      target: ".seg-wrap",
      mode: "wait",
      done: (s) => s.viewMode === "explore",
    },
    {
      title: "Pick a node",
      body: "Hover any artwork to highlight its connections. Click to inspect details in the side panel.",
      target: ".atlas",
      mode: "wait",
      done: (s) => s.selection != null,
      // Clear any pre-existing selection on entry so the wait condition
      // starts false. Without this, a node selected before reaching this
      // step (or carried over from a previous tour run) would satisfy
      // done() at entry and auto-skip the step entirely.
      setup: (c) => c.selection.clear(),
    },
    {
      title: "Connection colors",
      body: "Edges are color-coded by connection type: same artist, shared culture, similar palette, etc.",
      target: ".chips",
      mode: "next",
    },
    {
      title: "Try a filter",
      body: "Click any chip to toggle that connection type off.",
      target: ".chips",
      mode: "wait",
      done: (s) => s.activeDimensions.size < 8,
    },
    {
      title: "Narrative thread",
      body: "Want a guided path? Pick a thread to follow a curated chain of related works.",
      target: "button.seg-sub",
      mode: "next",
    },
    {
      title: "You're ready",
      body: "That's it. Click any node to start exploring. Reopen this guide anytime from the '?' button in the sidebar.",
    },
  ];

  let stepIdx = 0;
  let panelEl;
  let prevFocus = null;
  let targetRect = null;        // bbox of current target, with padding
  let panelRect = null;         // bbox of the tooltip card (for clamping)
  let placement = "south";      // chosen tooltip side
  let lastAutoAdvancedStep = -1; // guards against re-firing auto-advance on Back
  let advanceTimer = null;
  let pulsing = false;

  $: step = STEPS[stepIdx];
  $: isFirst = stepIdx === 0;
  $: isLast = stepIdx === STEPS.length - 1;
  $: total = STEPS.length;

  // Compose the three relevant store values into one object so Svelte
  // tracks all three reads in this block (it doesn't trace into function
  // bodies, so step.done(state) alone wouldn't subscribe).
  $: state = {
    viewMode: $viewMode,
    selection: $selection,
    activeDimensions: $activeDimensions,
  };
  $: completionMet = step?.mode === "wait" ? !!step.done?.(state) : true;

  // Open / close transitions: reset to step 0 and snapshot focus on open;
  // restore focus + clear any pending pulse on close.
  let prevOpen = false;
  $: {
    if (open && !prevOpen) {
      lastAutoAdvancedStep = -1;
      prevFocus = typeof document !== "undefined" ? document.activeElement : null;
      goToStep(0);
      tick().then(() => {
        refreshTarget();
        // Focus a button that's actually enabled — Skip is always enabled.
        panelEl?.querySelector(".tut-skip-corner")?.focus();
      });
    } else if (!open && prevOpen) {
      try { prevFocus?.focus?.(); } catch (_) { /* element may be gone */ }
      cancelAdvance();
    }
    prevOpen = open;
  }

  // Re-measure target on step change. Wait one tick so any DOM changes
  // from the previous step's action have settled (e.g., the `seg-sub`
  // button only renders when viewMode === "explore" — switching back via
  // step 5 takes a frame to flip the DOM).
  let prevStepIdx = -1;
  $: if (open && stepIdx !== prevStepIdx) {
    prevStepIdx = stepIdx;
    panelRect = null; // invalidate so the panel re-measures + repositions
    tick().then(() => refreshTarget());
  }

  // Auto-advance wait-steps. Guarded by `lastAutoAdvancedStep < stepIdx`
  // so navigating Back to a previously-passed wait-step doesn't immediately
  // bounce forward again (the user may want to re-read the copy).
  $: if (
    open &&
    step?.mode === "wait" &&
    completionMet &&
    lastAutoAdvancedStep < stepIdx
  ) {
    lastAutoAdvancedStep = stepIdx;
    triggerAutoAdvance();
  }

  function refreshTarget() {
    if (!open) return;
    const s = step;
    if (!s) return;
    if (!s.target) {
      targetRect = null;
      return;
    }
    const el = document.querySelector(s.target);
    if (!el) {
      // Anchored step but target not in the DOM (e.g. seg-sub when not
      // in Multi-relational mode, or sidebar collapsed). Skip it.
      targetRect = null;
      queueMicrotask(() => {
        // Re-check inside the microtask in case state changed.
        if (open && step === s) next();
      });
      return;
    }
    const r = el.getBoundingClientRect();
    const PAD = 6;
    targetRect = {
      top: r.top - PAD,
      left: r.left - PAD,
      right: r.right + PAD,
      bottom: r.bottom + PAD,
      width: r.width + PAD * 2,
      height: r.height + PAD * 2,
    };
    pickPlacement();
    // Trigger panel re-measurement after content + position update.
    tick().then(measurePanel);
  }

  function pickPlacement() {
    if (!targetRect) return;
    // Approximate panel size used for placement heuristic; the actual
    // measurement (panelRect) clamps the final position to the viewport.
    const tipW = 360;
    const tipH = 200;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const fit = {
      north: targetRect.top >= tipH + 24,
      south: vh - targetRect.bottom >= tipH + 24,
      east: vw - targetRect.right >= tipW + 24,
      west: targetRect.left >= tipW + 24,
    };
    const space = {
      north: targetRect.top,
      south: vh - targetRect.bottom,
      east: vw - targetRect.right,
      west: targetRect.left,
    };
    // Prefer sides that have room; tie-break by raw available space.
    const sides = ["south", "east", "north", "west"];
    const fitting = sides.filter((s) => fit[s]);
    const pool = fitting.length ? fitting : sides;
    placement = pool.sort((a, b) => space[b] - space[a])[0];
  }

  function measurePanel() {
    if (!panelEl) return;
    const r = panelEl.getBoundingClientRect();
    // Only update if dimensions actually changed (avoid layout thrash).
    if (
      !panelRect ||
      Math.abs(panelRect.width - r.width) > 0.5 ||
      Math.abs(panelRect.height - r.height) > 0.5
    ) {
      panelRect = r;
    }
  }

  // Final tooltip position. Reactive on placement, target rect, and
  // panel rect — all of which update synchronously when the step changes.
  $: panelPos = (() => {
    if (!targetRect || !panelRect) return null;
    const GAP = 16;
    const PAD = 12;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let left, top;
    if (placement === "north") {
      top = targetRect.top - GAP - panelRect.height;
      left = targetRect.left + (targetRect.width - panelRect.width) / 2;
    } else if (placement === "south") {
      top = targetRect.bottom + GAP;
      left = targetRect.left + (targetRect.width - panelRect.width) / 2;
    } else if (placement === "east") {
      left = targetRect.right + GAP;
      top = targetRect.top + (targetRect.height - panelRect.height) / 2;
    } else {
      left = targetRect.left - GAP - panelRect.width;
      top = targetRect.top + (targetRect.height - panelRect.height) / 2;
    }
    left = Math.max(PAD, Math.min(vw - panelRect.width - PAD, left));
    top = Math.max(PAD, Math.min(vh - panelRect.height - PAD, top));
    return { left, top };
  })();

  // Spotlight cutout: viewport-wide polygon with a rectangular hole over
  // the target. The polygon traces the outer rect, bridges to the hole
  // along the top edge, traces the hole in the opposite winding, then
  // bridges back. Browsers pass pointer events through clip-path cutouts,
  // so the user can click the highlighted target normally.
  $: spotlightClip = targetRect
    ? `polygon(
        0 0, 100% 0, 100% 100%, 0 100%, 0 ${targetRect.top}px,
        ${targetRect.left}px ${targetRect.top}px,
        ${targetRect.left}px ${targetRect.bottom}px,
        ${targetRect.right}px ${targetRect.bottom}px,
        ${targetRect.right}px ${targetRect.top}px,
        0 ${targetRect.top}px, 0 0
      )`
    : null;

  function triggerAutoAdvance() {
    if (advanceTimer) return;
    pulsing = true;
    advanceTimer = setTimeout(() => {
      advanceTimer = null;
      pulsing = false;
      next();
    }, 400);
  }
  function cancelAdvance() {
    if (advanceTimer) {
      clearTimeout(advanceTimer);
      advanceTimer = null;
    }
    pulsing = false;
  }

  // Centralized stepIdx writer. Runs the destination step's setup BEFORE
  // assigning stepIdx so any store updates from setup land in the same
  // Svelte reactive batch as the stepIdx change. That ordering matters
  // for wait-steps: by the time `state` and `completionMet` recompute,
  // the destination step's setup has already moved the world into the
  // "starting" position (e.g. cleared selection), so the auto-advance
  // reactive sees completionMet === false and waits for real user action.
  function goToStep(idx) {
    cancelAdvance();
    if (idx < 0 || idx >= STEPS.length) return;
    STEPS[idx]?.setup?.(ctx);
    stepIdx = idx;
  }

  function next() {
    if (isLast) close();
    else goToStep(stepIdx + 1);
  }
  function back() {
    if (!isFirst) goToStep(stepIdx - 1);
  }
  function close() {
    cancelAdvance();
    dispatch("close");
  }

  function onKey(e) {
    if (!open) return;
    if (e.key === "Escape") {
      e.preventDefault();
      close();
    } else if (e.key === "ArrowRight") {
      // Wait-steps require action — arrow-right shouldn't bypass them.
      if (step?.mode !== "wait" || isLast) {
        e.preventDefault();
        next();
      }
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      back();
    } else if (e.key === "Enter" && isLast) {
      e.preventDefault();
      close();
    } else if (e.key === "Tab") {
      // Focus trap: only cycle within the panel's own buttons.
      const focusable = panelEl?.querySelectorAll("button:not([disabled])");
      if (!focusable || focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    }
  }

  function onResize() {
    refreshTarget();
  }

  onMount(() => {
    window.addEventListener("resize", onResize);
  });
  onDestroy(() => {
    window.removeEventListener("resize", onResize);
    cancelAdvance();
  });
</script>

<svelte:window on:keydown={onKey} />

{#if open}
  {#if targetRect}
    <!-- Spotlight: dim with rectangular cutout. clip-path passes pointer
         events through the cutout so the user can click the target;
         clicks on the dimmed area are absorbed (no close-on-backdrop —
         Skip / Esc / completion are the exits). -->
    <div
      class="tut-spotlight"
      style:clip-path={spotlightClip}
      aria-hidden="true"
    ></div>
  {:else if step && !step.target}
    <!-- Unanchored fallback: full-viewport dim, click closes (matches
         the rest of the app's modal pattern, e.g. ThreadPicker). -->
    <div class="tut-overlay" on:click={close} role="presentation"></div>
  {/if}

  {#if step && (targetRect || !step.target)}
    <div
      class="tut-panel"
      class:anchored={!!targetRect}
      class:pulsing
      bind:this={panelEl}
      style:left={targetRect && panelPos ? panelPos.left + "px" : null}
      style:top={targetRect && panelPos ? panelPos.top + "px" : null}
      style:opacity={targetRect && !panelPos ? 0 : 1}
      on:click|stopPropagation
      role="dialog"
      aria-modal="true"
      aria-labelledby="tut-title"
      aria-describedby="tut-body"
    >
      <button
        class="tut-skip-corner"
        type="button"
        on:click={close}
        aria-label="Skip tour"
        title="Skip tour"
      >×</button>
      <div class="tut-step">{stepIdx + 1} of {total}</div>
      <h2 class="tut-title" id="tut-title">{step.title}</h2>
      <p class="tut-body" id="tut-body">{step.body}</p>
      <div class="tut-dots" aria-hidden="true">
        {#each STEPS as _, i (i)}
          <span class="tut-dot" class:done={i < stepIdx} class:current={i === stepIdx}></span>
        {/each}
      </div>
      <div class="tut-actions">
        <button
          class="tut-back"
          type="button"
          on:click={back}
          disabled={isFirst}
        >Back</button>
        <button
          class="tut-next"
          type="button"
          on:click={next}
          disabled={step?.mode === "wait" && !completionMet}
        >{isLast ? "Done" : (step?.mode === "wait" && !completionMet ? "Waiting…" : "Next →")}</button>
      </div>
    </div>
  {/if}
{/if}

<style>
  /* Spotlight: viewport-wide dim with a rectangular hole at targetRect.
     pointer-events: none — the dim is purely visual, every event passes
     through to the underlying UI. clip-path's pointer-passthrough for
     clipped regions is unreliable for wheel events specifically (the
     timeline scroll step couldn't scroll when the spotlight blocked
     wheel events as a side effect of catching clicks on the dim).
     Tour control still works because Skip/Back/Next live on the
     tooltip card (z-index 71, pointer-events auto) and wait-steps
     observe global state, not where the user clicked. */
  .tut-spotlight {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.5);
    z-index: 70;
    pointer-events: none;
  }
  /* Unanchored backdrop: same dim, click-to-close. Slightly lighter so
     the centered modal still reads as primary. */
  .tut-overlay {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.32);
    z-index: 70;
  }
  /* Tooltip card. Anchored steps position via inline left/top; unanchored
     steps fall back to CSS centering. */
  .tut-panel {
    position: fixed;
    z-index: 71;
    background: var(--bg-elevated);
    border: 1px solid var(--line);
    border-radius: 8px;
    box-shadow: 0 16px 48px rgba(0, 0, 0, 0.18);
    width: 340px;
    max-width: 92vw;
    padding: 1.1rem 1.1rem 0.9rem;
    display: flex;
    flex-direction: column;
    gap: 0.55rem;
    transition: opacity 120ms ease, left 200ms ease, top 200ms ease;
  }
  .tut-panel:not(.anchored) {
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%);
    width: 420px;
    padding: 1.5rem 1.5rem 1.25rem;
    gap: 0.7rem;
  }

  .tut-skip-corner {
    position: absolute;
    top: 0.4rem;
    right: 0.4rem;
    width: 1.5rem;
    height: 1.5rem;
    background: transparent;
    border: 1px solid var(--line);
    border-radius: 999px;
    color: var(--fg-muted);
    font-size: 0.95rem;
    line-height: 1;
    cursor: pointer;
    padding: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    font-family: inherit;
  }
  .tut-skip-corner:hover { background: var(--bg); color: var(--fg); }

  .tut-step {
    align-self: flex-start;
    font-size: 0.68rem;
    color: var(--fg-faint);
    text-transform: uppercase;
    letter-spacing: 0.08em;
    padding-right: 2rem; /* clear the close button */
  }
  .tut-title {
    margin: 0;
    font-size: 1.05rem;
    color: var(--fg);
    line-height: 1.3;
  }
  .tut-panel:not(.anchored) .tut-title { font-size: 1.25rem; }
  .tut-body {
    margin: 0;
    font-size: 0.85rem;
    line-height: 1.5;
    color: var(--fg-muted);
  }
  .tut-panel:not(.anchored) .tut-body { font-size: 0.95rem; line-height: 1.55; }

  .tut-dots {
    display: flex;
    gap: 0.3rem;
    margin-top: 0.15rem;
    align-items: center;
  }
  .tut-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--line);
    transition: background 200ms ease, width 200ms ease;
  }
  .tut-dot.done { background: var(--fg-faint); }
  .tut-dot.current {
    background: var(--accent);
    width: 18px;
    border-radius: 999px;
  }

  .tut-actions {
    display: flex;
    justify-content: flex-end;
    align-items: center;
    gap: 0.5rem;
    margin-top: 0.4rem;
  }
  .tut-back, .tut-next {
    font-family: inherit;
    font-size: 0.82rem;
    padding: 0.4rem 0.85rem;
    border-radius: var(--radius);
    cursor: pointer;
  }
  .tut-back {
    background: transparent;
    border: 1px solid var(--line);
    color: var(--fg-muted);
  }
  .tut-back:hover:not(:disabled) {
    color: var(--fg);
    background: var(--bg);
  }
  .tut-back:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }
  .tut-next {
    background: var(--fg);
    color: var(--bg);
    border: 1px solid var(--fg);
  }
  .tut-next:hover:not(:disabled) {
    background: var(--accent);
    border-color: var(--accent);
  }
  .tut-next:disabled {
    background: transparent;
    color: var(--fg-faint);
    border: 1px dashed var(--line);
    cursor: not-allowed;
  }

  /* Brief pulse on Next when a wait-step's condition just satisfied —
     gives the user a moment of visual confirmation before the spotlight
     jumps to the next target. */
  .tut-panel.pulsing .tut-next {
    animation: tut-pulse 380ms ease-in-out;
  }
  @keyframes tut-pulse {
    0%   { transform: scale(1); box-shadow: 0 0 0 0 rgba(184, 71, 42, 0); }
    50%  { transform: scale(1.07); box-shadow: 0 0 0 5px rgba(184, 71, 42, 0.28); }
    100% { transform: scale(1); box-shadow: 0 0 0 0 rgba(184, 71, 42, 0); }
  }

  .tut-skip-corner:focus-visible,
  .tut-back:focus-visible,
  .tut-next:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
</style>
