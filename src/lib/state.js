// atlas-state: shared chart state via Svelte context.
// Borrowed from aztec-gods/State.svelte: separate stores for hover
// (interaction) and click (selection), plus active-dimension filter set.
// Components read these via getContext("atlas-state").

import { writable, get } from "svelte/store";
import { setContext as _setContext, getContext as _getContext } from "svelte";
// Note: we deliberately do NOT import from $lib/threads.js here. threads.js
// imports DIMENSION_LABELS / DIMENSION_COLORS from this file, and a circular
// import would leave threads.js's top-level THREADS array filled with
// undefined values at module-eval time. Chain construction lives in
// threads.js; the page calls buildChain() and passes the result to
// startStory(threadId, chain) below.

const KEY = "atlas-state";

export const ALL_DIMENSIONS = [
  "artist",
  "culture",
  "classification",
  "medium",
  "color",
  "temporal",
  "period",
  "place",
];

export const DIMENSION_LABELS = {
  artist: "Same artist",
  culture: "Shared culture",
  classification: "Same classification",
  medium: "Shared medium",
  color: "Color similarity",
  temporal: "Temporal proximity",
  period: "Same period",
  place: "Shared place",
};

export const DIMENSION_COLORS = {
  artist: "#7a4f9c",
  culture: "#3a7d44",
  classification: "#1f6feb",
  medium: "#b8472a",
  color: "#cc8b32",
  temporal: "#3b6e7d",
  period: "#8a6d3b",
  place: "#a23b6e",
};

function createHighlight() {
  const { subscribe, set } = writable(null);
  return {
    subscribe,
    set: (v) => set(v),
    clear: () => set(null),
  };
}

// Browser-only persistence helpers. Guarded so SSR / build-time evaluation
// doesn't blow up referencing window.localStorage.
const _isBrowser = typeof window !== "undefined";
function _loadInt(key, fallback) {
  if (!_isBrowser) return fallback;
  const v = parseInt(window.localStorage.getItem(key), 10);
  return Number.isFinite(v) ? v : fallback;
}
function _loadBool(key, fallback) {
  if (!_isBrowser) return fallback;
  const v = window.localStorage.getItem(key);
  return v == null ? fallback : v === "true";
}
function _persist(key, store) {
  if (!_isBrowser) return;
  store.subscribe((v) => window.localStorage.setItem(key, String(v)));
}

// Panel size bounds. min keeps content readable; max keeps the canvas usable.
export const LEFT_PANEL = { min: 220, max: 480, default: 280 };
export const RIGHT_PANEL = { min: 300, max: 600, default: 420 };
export const PANEL_RAIL_PX = 36;

export function createAtlasState() {
  const interaction = createHighlight(); // hovered node id
  const selection = createHighlight();   // clicked node id (drives detail panel)
  const activeDimensions = writable(new Set(ALL_DIMENSIONS));

  // Right detail panel: open/closed + width when open. Both persist to LS.
  const panelOpen = writable(_loadBool("artatlas:rightOpen", true));
  const rightPanelWidth = writable(_loadInt("artatlas:rightWidth", RIGHT_PANEL.default));

  // Left filter/view sidebar: same pattern as right.
  const leftPanelOpen = writable(_loadBool("artatlas:leftOpen", true));
  const leftPanelWidth = writable(_loadInt("artatlas:leftWidth", LEFT_PANEL.default));

  _persist("artatlas:rightOpen", panelOpen);
  _persist("artatlas:rightWidth", rightPanelWidth);
  _persist("artatlas:leftOpen", leftPanelOpen);
  _persist("artatlas:leftWidth", leftPanelWidth);
  const dimensions = ALL_DIMENSIONS;
  const dimensionLabels = DIMENSION_LABELS;
  const dimensionColors = DIMENSION_COLORS;

  // View mode toggle inside /explore: 'explore' (force-directed cloud, the
  // default) vs 'timeline' (banded year axis with arc edges). Same nodes,
  // different layout — Atlas.svelte tweens positions when this changes.
  const viewMode = writable("explore");

  // Story mode: when storyThread is non-null, the atlas dims everything
  // except the chain, draws the thread-colored backbone, and the camera
  // tracks the current step. selection is auto-driven so the detail
  // panel body shows the current step's metadata.
  const storyThread = writable(null);     // thread id or null
  const storyChain = writable([]);        // resolved node objects
  const storyStep = writable(0);
  const storyPlaying = writable(false);

  function startStory(threadId, chain) {
    if (!chain || !chain.length) return false;
    storyThread.set(threadId);
    storyChain.set(chain);
    storyStep.set(0);
    storyPlaying.set(false);
    selection.set(chain[0].id);
    return true;
  }

  function exitStory() {
    storyThread.set(null);
    storyChain.set([]);
    storyStep.set(0);
    storyPlaying.set(false);
    selection.clear();
  }

  function setStoryStep(i) {
    const chain = get(storyChain);
    if (!chain.length) return;
    const next = Math.max(0, Math.min(chain.length - 1, i));
    storyStep.set(next);
    selection.set(chain[next].id);
  }

  function nextStep() {
    const chain = get(storyChain);
    const cur = get(storyStep);
    if (cur >= chain.length - 1) {
      storyPlaying.set(false); // hit the end; auto-pause
      return;
    }
    setStoryStep(cur + 1);
  }

  function prevStep() {
    const cur = get(storyStep);
    if (cur <= 0) return;
    setStoryStep(cur - 1);
  }

  function togglePlay() {
    storyPlaying.update((v) => !v);
  }

  return {
    interaction,
    selection,
    activeDimensions,
    panelOpen,
    dimensions,
    dimensionLabels,
    dimensionColors,
    toggleDimension: (dim) => {
      activeDimensions.update((s) => {
        const next = new Set(s);
        if (next.has(dim)) next.delete(dim);
        else next.add(dim);
        return next;
      });
    },
    resetDimensions: () => activeDimensions.set(new Set(ALL_DIMENSIONS)),
    togglePanel: () => panelOpen.update((v) => !v),

    viewMode,
    setViewMode: (m) => viewMode.set(m),

    leftPanelOpen,
    leftPanelWidth,
    rightPanelWidth,
    toggleLeftPanel: () => leftPanelOpen.update((v) => !v),
    setLeftPanelWidth: (w) =>
      leftPanelWidth.set(Math.max(LEFT_PANEL.min, Math.min(LEFT_PANEL.max, w))),
    setRightPanelWidth: (w) =>
      rightPanelWidth.set(Math.max(RIGHT_PANEL.min, Math.min(RIGHT_PANEL.max, w))),

    storyThread,
    storyChain,
    storyStep,
    storyPlaying,
    startStory,
    exitStory,
    setStoryStep,
    nextStep,
    prevStep,
    togglePlay,
  };
}

export const setAtlasContext = (state) => _setContext(KEY, state);
export const getAtlasContext = () => _getContext(KEY);
