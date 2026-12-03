// US National Grid (USNG / MGRS) conversion on the WGS84 ellipsoid.
// Standard UTM formulas (Snyder 1987, USGS PP 1395) and the MGRS 100 km
// lettering used by the USNG (FGDC-STD-011-2001). Zones 32V and 31X-37X
// Norway/Svalbard exceptions are included for completeness.

const A = 6378137, F = 1 / 298.257223563, E2 = F * (2 - F), EP2 = E2 / (1 - E2), K0 = 0.9996;
const D = Math.PI / 180;
const LAT_BANDS = 'CDEFGHJKLMNPQRSTUVWX';
const SET_COL = ['ABCDEFGH', 'JKLMNPQR', 'STUVWXYZ'];
const SET_ROW = ['ABCDEFGHJKLMNPQRSTUV', 'FGHJKLMNPQRSTUVABCDE'];

function zoneOf(lat, lon) {
  let z = Math.floor((lon + 180) / 6) + 1;
  if (z > 60) z = 60;
  if (lat >= 56 && lat < 64 && lon >= 3 && lon < 12) z = 32;
  if (lat >= 72 && lat < 84) {
    if (lon >= 0 && lon < 9) z = 31; else if (lon >= 9 && lon < 21) z = 33;
    else if (lon >= 21 && lon < 33) z = 35; else if (lon >= 33 && lon < 42) z = 37;
  }
  return z;
}
const bandOf = (lat) => LAT_BANDS[Math.min(19, Math.max(0, Math.floor((lat + 80) / 8)))];

function meridional(phi) {
  return A * ((1 - E2 / 4 - 3 * E2 ** 2 / 64 - 5 * E2 ** 3 / 256) * phi
    - (3 * E2 / 8 + 3 * E2 ** 2 / 32 + 45 * E2 ** 3 / 1024) * Math.sin(2 * phi)
    + (15 * E2 ** 2 / 256 + 45 * E2 ** 3 / 1024) * Math.sin(4 * phi)
    - (35 * E2 ** 3 / 3072) * Math.sin(6 * phi));
}

export function toUTM(lat, lon, forceZone) {
  const zone = forceZone || zoneOf(lat, lon);
  const lon0 = ((zone - 1) * 6 - 180 + 3) * D;
  const phi = lat * D, lam = lon * D;
  const N = A / Math.sqrt(1 - E2 * Math.sin(phi) ** 2);
  const T = Math.tan(phi) ** 2, C = EP2 * Math.cos(phi) ** 2, Aa = Math.cos(phi) * (lam - lon0);
  const M = meridional(phi);
  const x = K0 * N * (Aa + (1 - T + C) * Aa ** 3 / 6 + (5 - 18 * T + T * T + 72 * C - 58 * EP2) * Aa ** 5 / 120) + 500000;
  let y = K0 * (M + N * Math.tan(phi) * (Aa * Aa / 2 + (5 - T + 9 * C + 4 * C * C) * Aa ** 4 / 24 + (61 - 58 * T + T * T + 600 * C - 330 * EP2) * Aa ** 6 / 720));
  if (lat < 0) y += 10000000;
  return { zone, band: bandOf(lat), easting: x, northing: y };
}

export function fromUTM(zone, easting, northing, south) {
  const lon0 = ((zone - 1) * 6 - 180 + 3) * D;
  const x = easting - 500000, y = south ? northing - 10000000 : northing;
  const M = y / K0;
  const mu = M / (A * (1 - E2 / 4 - 3 * E2 ** 2 / 64 - 5 * E2 ** 3 / 256));
  const e1 = (1 - Math.sqrt(1 - E2)) / (1 + Math.sqrt(1 - E2));
  const phi1 = mu + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * Math.sin(2 * mu) + (21 * e1 ** 2 / 16 - 55 * e1 ** 4 / 32) * Math.sin(4 * mu)
    + (151 * e1 ** 3 / 96) * Math.sin(6 * mu) + (1097 * e1 ** 4 / 512) * Math.sin(8 * mu);
  const N1 = A / Math.sqrt(1 - E2 * Math.sin(phi1) ** 2), T1 = Math.tan(phi1) ** 2, C1 = EP2 * Math.cos(phi1) ** 2;
  const R1 = A * (1 - E2) / (1 - E2 * Math.sin(phi1) ** 2) ** 1.5, Dd = x / (N1 * K0);
  const lat = phi1 - (N1 * Math.tan(phi1) / R1) * (Dd * Dd / 2 - (5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * EP2) * Dd ** 4 / 24
    + (61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * EP2 - 3 * C1 * C1) * Dd ** 6 / 720);
  const lon = lon0 + (Dd - (1 + 2 * T1 + C1) * Dd ** 3 / 6 + (5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * EP2 + 24 * T1 * T1) * Dd ** 5 / 120) / Math.cos(phi1);
  return { lat: lat / D, lon: lon / D };
}

/** Latitude/longitude to a USNG string, e.g. "14S PB 12345 67890" (digits per axis: 1-5). */
export function toUSNG(lat, lon, digits = 5) {
  if (!(lat >= -80 && lat < 84)) return '';
  const u = toUTM(lat, lon);
  const set = (u.zone - 1) % 6;
  const col = SET_COL[set % 3][Math.floor(u.easting / 100000) - 1];
  const row = SET_ROW[set % 2][Math.floor(u.northing / 100000) % 20];
  const f = (v) => String(Math.floor((v % 100000) / 10 ** (5 - digits))).padStart(digits, '0');
  return `${u.zone}${u.band} ${col}${row} ${f(u.easting)} ${f(u.northing)}`;
}

/**
 * Parse a USNG/MGRS string to the centre of the square it names.
 * Accepts "14SPB1234567890", "14S PB 12345 67890", "14spb 123 678". Returns null if not USNG.
 */
export function parseUSNG(s) {
  const m = String(s).toUpperCase().replace(/\s+/g, '').match(/^(\d{1,2})([C-HJ-NP-X])([A-HJ-NP-Z])([A-HJ-NP-V])(\d*)$/);
  if (!m) return null;
  const zone = +m[1], band = m[2], digits = m[5];
  if (zone < 1 || zone > 60 || digits.length % 2) return null;
  const n = digits.length / 2;
  const set = (zone - 1) % 6;
  const ci = SET_COL[set % 3].indexOf(m[3]), ri = SET_ROW[set % 2].indexOf(m[4]);
  if (ci < 0 || ri < 0) return null;
  const scale = 10 ** (5 - n);
  const half = n < 5 ? scale / 2 : 0.5;
  const e = (ci + 1) * 100000 + (n ? +digits.slice(0, n) * scale : 0) + (n ? half : 50000);
  let nn = ri * 100000 + (n ? +digits.slice(n) * scale : 0) + (n ? half : 50000);
  // The row letters repeat every 2,000 km; pick the cycle that falls inside the latitude band.
  const bi = LAT_BANDS.indexOf(band);
  const bandLat = -80 + bi * 8;
  const south = bandLat < 0;
  const minN = toUTM(Math.max(-80, bandLat), ((zone - 1) * 6 - 180 + 3), zone).northing;
  while (nn < minN - 100000) nn += 2000000;
  const r = fromUTM(zone, e, nn, south);
  return { ...r, precision: n < 5 ? scale : 1 };
}
