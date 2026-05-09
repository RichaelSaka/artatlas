// Per-culture anchor cities for Map mode in /explore.
//
// Geocoords aren't in the HAM data — `places` is opaque numeric IDs and
// `placeName` is hierarchical text ("Europe, Italy, Veneto, Venice"). Rather
// than author a 100+ entry placeName lookup, we map at the culture level: 18
// cultures, every node has a culture, so coverage is 500/500.
//
// Each culture has a list of representative cities. The Map renderer
// distributes a culture's nodes across these anchors via sort-by-id +
// round-robin (guarantees uniform distribution), then spiral-packs each
// per-anchor sub-cluster around its anchor. The result is that (e.g.)
// American works visibly span the whole country instead of piling at one
// pin in Manhattan.
//
// Order: [longitude, latitude] — d3-geo convention.
//
// Anchor counts are sized by country area, not collection size — large
// countries (USA, Mexico, India, China) need 5–8 anchors to read as a
// nation rather than a city; small countries (Korea, Netherlands) read
// fine with 2–3. The user has explicitly said anchor accuracy isn't
// required (HAM's American collection is heavily Northeast-biased in
// reality, but distributing across SF/LA/Seattle still helps the visual
// land as "American" rather than "New Yorker").

export const CULTURE_COORDS = {
  American: [
    [ -74.00,  40.71], // New York, NY
    [ -71.06,  42.36], // Boston, MA
    [ -77.04,  38.91], // Washington, DC
    [ -87.63,  41.88], // Chicago, IL
    [ -84.39,  33.75], // Atlanta, GA
    [-122.42,  37.77], // San Francisco, CA
    [-118.24,  34.05], // Los Angeles, CA
    [-122.33,  47.61], // Seattle, WA
  ],
  British: [
    [  -0.13,  51.51], // London
    [  -3.19,  55.95], // Edinburgh
    [  -2.99,  53.41], // Liverpool
  ],
  French: [
    [   2.35,  48.86], // Paris
    [   4.84,  45.76], // Lyon
    [   5.37,  43.30], // Marseille
    [  -0.58,  44.84], // Bordeaux
  ],
  Italian: [
    [  12.50,  41.90], // Rome
    [  11.26,  43.77], // Florence
    [  12.34,  45.44], // Venice
    [   9.19,  45.46], // Milan
    [  14.27,  40.85], // Naples
  ],
  "South Italian": [
    [  14.27,  40.85], // Naples
    [  13.36,  38.12], // Palermo
  ],
  German: [
    [  13.40,  52.52], // Berlin
    [  11.58,  48.14], // Munich
    [   9.99,  53.55], // Hamburg
    [  13.74,  51.05], // Dresden
  ],
  Dutch: [
    [   4.90,  52.37], // Amsterdam
    [   4.30,  52.07], // The Hague
    [   4.48,  51.92], // Rotterdam
  ],
  Spanish: [
    [  -3.70,  40.42], // Madrid
    [   2.17,  41.39], // Barcelona
    [  -5.98,  37.39], // Seville
    [  -3.60,  37.18], // Granada
    [  -0.38,  39.47], // Valencia
  ],
  Japanese: [
    [ 135.77,  35.01], // Kyoto
    [ 139.69,  35.69], // Tokyo
    [ 135.50,  34.69], // Osaka
    [ 136.66,  36.56], // Kanazawa
  ],
  Chinese: [
    [ 116.40,  39.90], // Beijing
    [ 108.94,  34.34], // Xi'an
    [ 121.47,  31.23], // Shanghai
    [ 120.62,  31.30], // Suzhou
    [ 113.26,  23.13], // Guangzhou
  ],
  Korean: [
    [ 126.98,  37.57], // Seoul
    [ 129.22,  35.86], // Gyeongju
  ],
  Egyptian: [
    [  31.24,  30.04], // Cairo
    [  32.64,  25.69], // Luxor
    [  29.92,  31.20], // Alexandria
  ],
  Greek: [
    [  23.73,  37.97], // Athens
    [  22.94,  40.64], // Thessaloniki
    [  25.13,  35.34], // Heraklion (Crete)
  ],
  Roman: [
    [  12.50,  41.90], // Rome
    [  14.27,  40.85], // Naples
    [  14.49,  40.75], // Pompeii
  ],
  Indian: [
    [  77.21,  28.61], // Delhi
    [  72.88,  19.08], // Mumbai
    [  88.36,  22.57], // Kolkata
    [  78.12,   9.93], // Madurai
    [  75.79,  26.91], // Jaipur
  ],
  Mexican: [
    [ -99.13,  19.43], // Mexico City
    [ -96.73,  17.07], // Oaxaca
    [ -89.62,  20.97], // Mérida (Yucatán)
    [ -98.20,  19.04], // Puebla
    [-103.35,  20.68], // Guadalajara
  ],
  // Coptic art is geographically Egyptian — same anchors apply (different
  // node id sequence will round-robin them differently than the Pharaonic
  // works, so they don't overlap exactly).
  Coptic: [
    [  31.24,  30.04], // Cairo
    [  32.64,  25.69], // Luxor
    [  29.92,  31.20], // Alexandria
  ],
  "South African": [
    [  28.05, -26.20], // Johannesburg
    [  18.42, -33.92], // Cape Town
  ],
  Nigerian: [
    [   3.38,   6.52], // Lagos
    [   4.55,   7.50], // Ife (historic Yoruba center)
  ],
};

// Returns an array of [lng, lat] anchor points for the given culture, or
// null if the culture has no entry. The Map renderer is responsible for
// distributing a culture's nodes across these anchors.
export function coordsForCulture(culture) {
  if (!culture) return null;
  return CULTURE_COORDS[culture] ?? null;
}
