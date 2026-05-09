// Banded piecewise-linear time scale for /temporal.
// Three bands (Pre-1500, 1500–1900, 1900–today) get canvas width allocated
// in proportion to node population — so the densely-collected European/Asian
// 19th-century band reads at a useful per-node density instead of getting
// crushed against the right edge by a pure linear scale.
//
// Also provides:
//   - packNodes(): deterministic beeswarm packing (sort by year, place each
//     node at the y nearest the axis where it doesn't overlap a prior one).
//   - gridlines(): century-or-finer tick marks for the axis, with band-
//     aware step sizes so each band gets visually balanced gridline density.

const BANDS = [
  { id: "ancient",      label: "Pre-1500",   min: -3000, max: 1500 },
  { id: "early-modern", label: "1500–1900",  min: 1500,  max: 1900 },
  { id: "modern",       label: "1900–today", min: 1900,  max: 2100 },
];

const MIN_BAND_SHARE = 0.08; // floor so a sparse band still gets readable space

export function makeBandedScale(years, innerWidth) {
  const pop = BANDS.map((b) => years.filter((y) => y >= b.min && y < b.max).length);
  const total = pop.reduce((s, n) => s + n, 0) || 1;

  // Width allocation: proportional to population, with a floor.
  let allocs = pop.map((n) => Math.max(MIN_BAND_SHARE, n / total));
  const sum = allocs.reduce((s, w) => s + w, 0);
  allocs = allocs.map((w) => w / sum); // renormalize after floor
  const widths = allocs.map((w) => w * innerWidth);

  let cursor = 0;
  const bands = BANDS.map((b, i) => {
    const xStart = cursor;
    cursor += widths[i];
    return { ...b, pop: pop[i], xStart, xEnd: cursor, width: widths[i] };
  });

  function scale(year) {
    const b = bands.find((b) => year >= b.min && year < b.max);
    if (!b) {
      if (year < bands[0].min) return bands[0].xStart;
      return bands[bands.length - 1].xEnd;
    }
    const t = (year - b.min) / (b.max - b.min);
    return b.xStart + t * b.width;
  }
  scale.bands = bands;
  scale.fullWidth = cursor;
  scale.invert = (px) => {
    const b = bands.find((b) => px >= b.xStart && px <= b.xEnd);
    if (!b) {
      if (px < bands[0].xStart) return bands[0].min;
      return bands[bands.length - 1].max;
    }
    const t = (px - b.xStart) / b.width;
    return b.min + t * (b.max - b.min);
  };
  return scale;
}

// Beeswarm: sort by year, place each node at the y nearest axisY where it
// doesn't overlap a prior node. Returns Map(id → {gx, gy}).
//   - radius: collision radius (use NODE_RADIUS + small padding)
//   - axisY:  graph-space y of the time axis
//   - step:   vertical step between trial slots (default = radius)
export function packNodes(nodes, scale, opts = {}) {
  const { radius = 15, axisY = 0, step = null } = opts;
  const sorted = [...nodes]
    .filter((n) => Number.isFinite(n.dateBegin))
    .sort((a, b) => a.dateBegin - b.dateBegin);

  const minDist = radius * 2;
  const minDistSq = minDist * minDist;
  const dy = step ?? radius;
  const placed = [];
  const out = new Map();

  for (const n of sorted) {
    const x = scale(n.dateBegin);
    let chosenY = axisY;
    for (let i = 0; i < 80; i++) {
      const trial = i === 0 ? [axisY] : [axisY + i * dy, axisY - i * dy];
      let found = false;
      for (const y of trial) {
        const collides = placed.some((p) => {
          const ddx = p.gx - x;
          if (Math.abs(ddx) > minDist) return false;
          const ddy = p.gy - y;
          return ddx * ddx + ddy * ddy < minDistSq;
        });
        if (!collides) {
          chosenY = y;
          found = true;
          break;
        }
      }
      if (found) break;
    }
    placed.push({ gx: x, gy: chosenY });
    out.set(n.id, { gx: x, gy: chosenY });
  }
  return out;
}

// Per-band gridlines. Step sizes are tuned so each band gets ~8–10 ticks
// at default zoom: huge step in the wide ancient band, fine step in the
// narrow modern band.
export function gridlines(scale) {
  const ticks = [];
  for (const b of scale.bands) {
    let step;
    if (b.id === "ancient") step = 500;
    else if (b.id === "early-modern") step = 50;
    else step = 25; // modern
    let y = Math.ceil(b.min / step) * step;
    while (y <= b.max) {
      ticks.push({ year: y, x: scale(y), bandId: b.id });
      y += step;
    }
  }
  return ticks;
}

export function formatYear(y) {
  if (y === 0) return "0";
  if (y < 0) return `${-y} BCE`;
  if (y < 1000) return `${y}`;
  return String(y);
}

// ---------- vertical timeline (Timeline mode of /explore) ----------
//
// Time runs top→bottom. Each band has a fixed px-per-year so the user
// can scroll through history at a density that matches the data:
// the ancient era (4000-year span, sparse) gets compressed; the dense
// 1500–1900 European/Asian core gets opened up. With these px-per-year
// values the total scroll height is ~3373 px = ~4.2 viewports at a
// typical 800 px viewport — long enough to feel like a journey, short
// enough to scroll through.

const VERTICAL_BANDS = [
  { id: "ancient",      label: "Pre-1500",   min: -3000, max: 1500, pxPerYear: 0.3 },
  { id: "early-modern", label: "1500–1900",  min: 1500,  max: 1900, pxPerYear: 4.0 },
  { id: "modern",       label: "1900–today", min: 1900,  max: 2100, pxPerYear: 5.0 },
];

export function makeVerticalScale(options = {}) {
  const { padTop = 80, padBottom = 80 } = options;
  let cursor = padTop;
  const bands = VERTICAL_BANDS.map((b) => {
    const yStart = cursor;
    const height = (b.max - b.min) * b.pxPerYear;
    cursor += height;
    return { ...b, yStart, yEnd: cursor, height };
  });
  const totalHeight = cursor + padBottom;

  function scale(year) {
    const b = bands.find((bb) => year >= bb.min && year < bb.max);
    if (!b) {
      if (year < bands[0].min) return bands[0].yStart;
      return bands[bands.length - 1].yEnd;
    }
    const t = (year - b.min) / (b.max - b.min);
    return b.yStart + t * b.height;
  }
  scale.bands = bands;
  scale.totalHeight = totalHeight;
  scale.padTop = padTop;
  scale.padBottom = padBottom;
  scale.invert = (px) => {
    if (px < bands[0].yStart) return bands[0].min;
    for (const b of bands) {
      if (px >= b.yStart && px <= b.yEnd) {
        const t = (px - b.yStart) / b.height;
        return b.min + t * (b.max - b.min);
      }
    }
    return bands[bands.length - 1].max;
  };
  return scale;
}

// Vertical beeswarm: sort by year, place each tile at the x closest to a
// central axis where it doesn't overlap any prior tile. Dense year clusters
// form pyramid wedges around the axis; sparse years stay near the column.
export function packNodesVertical(nodes, scale, options = {}) {
  const { radius = 16, axisX = 0 } = options;
  const sorted = [...nodes]
    .filter((n) => Number.isFinite(n.dateBegin))
    .sort((a, b) => a.dateBegin - b.dateBegin);

  const minDist = radius * 2;
  const minDistSq = minDist * minDist;
  const dx = radius;
  const placed = [];
  const out = new Map();

  for (const n of sorted) {
    const y = scale(n.dateBegin);
    let chosenX = axisX;
    for (let i = 0; i < 80; i++) {
      const trial = i === 0 ? [axisX] : [axisX + i * dx, axisX - i * dx];
      let found = false;
      for (const x of trial) {
        const collides = placed.some((p) => {
          const ddy = p.gy - y;
          if (Math.abs(ddy) > minDist) return false;
          const ddx = p.gx - x;
          return ddx * ddx + ddy * ddy < minDistSq;
        });
        if (!collides) {
          chosenX = x;
          found = true;
          break;
        }
      }
      if (found) break;
    }
    placed.push({ gx: chosenX, gy: y });
    out.set(n.id, { gx: chosenX, gy: y });
  }
  return out;
}
