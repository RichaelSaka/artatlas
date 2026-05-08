// atlas-state: shared chart state via Svelte context.
// Borrowed from aztec-gods/State.svelte: separate stores for hover
// (interaction) and click (selection), plus active-dimension filter set.
// Components read these via getContext("atlas-state").

import { writable } from "svelte/store";
import { setContext as _setContext, getContext as _getContext } from "svelte";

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

export function createAtlasState() {
  const interaction = createHighlight(); // hovered node id
  const selection = createHighlight();   // clicked node id (drives detail panel)
  const activeDimensions = writable(new Set(ALL_DIMENSIONS));
  const panelOpen = writable(true);      // detail-panel collapse state
  const dimensions = ALL_DIMENSIONS;
  const dimensionLabels = DIMENSION_LABELS;
  const dimensionColors = DIMENSION_COLORS;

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
  };
}

export const setAtlasContext = (state) => _setContext(KEY, state);
export const getAtlasContext = () => _getContext(KEY);
