// Spatial surface-roughness (z0) field from OpenStreetMap-derived vector tiles
// (OpenFreeMap / OpenMapTiles schema): building footprints & heights, land cover, land use, water.
import { VectorTile } from '../vendor/vector-tile.js';
import { PbfReader } from '../vendor/pbf.js';
import { makeLocalFrame } from './geo.js';

export const OFM_TILEJSON = 'https://tiles.openfreemap.org/planet';
let tileTemplate = null;
const cache = new Map();

async function template() {
  if (tileTemplate) return tileTemplate;
  const tj = await (await fetch(OFM_TILEJSON)).json();
  tileTemplate = tj.tiles[0];
  return tileTemplate;
}

async function loadTile(z, x, y) {
  const key = `${z}/${x}/${y}`;
  if (cache.has(key)) return cache.get(key);
  const p = (async () => {
    const url = (await template()).replace('{z}', z).replace('{x}', x).replace('{y}', y);
    const r = await fetch(url);
    if (!r.ok) throw new Error('tile ' + r.status);
    return new VectorTile(new PbfReader(new Uint8Array(await r.arrayBuffer())));
  })();
  cache.set(key, p);
  try { return await p; } catch (e) { cache.delete(key); throw e; }
}

// Representative aerodynamic roughness lengths (m) — Wieringa (1993) / Davenport classes
const Z0_LANDCOVER = { wood: 1.0, forest: 1.0, grass: 0.03, farmland: 0.05, sand: 0.003, wetland: 0.1, ice: 0.001, rock: 0.05, beach: 0.003 };
const Z0_LANDUSE = { residential: 0.5, suburb: 0.5, neighbourhood: 0.5, industrial: 0.5, commercial: 0.8, retail: 0.8, railway: 0.1,
  quarry: 0.05, cemetery: 0.3, military: 0.1, school: 0.3, university: 0.4, hospital: 0.4, stadium: 0.3, pitch: 0.03, track: 0.03,
  playground: 0.1, garages: 0.3, dam: 0.1, park: 0.3 };
const Z0_WATER = 0.0002;
export const Z0_DEFAULT = 0.05;

function lon2tile(lon, z) { return (lon + 180) / 360 * 2 ** z; }
function lat2tile(lat, z) { const r = lat * Math.PI / 180; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z; }

/** Scan-fill a polygon (array of [col,row] rings in cell units) calling cb(col,row) for covered cells. */
function fillPolygon(rings, nx, ny, cb) {
  let minY = Infinity, maxY = -Infinity;
  for (const r of rings) for (const p of r) { minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]); }
  const y0 = Math.max(0, Math.floor(minY)), y1 = Math.min(ny - 1, Math.ceil(maxY));
  for (let y = y0; y <= y1; y++) {
    const yc = y + 0.5, xs = [];
    for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [xi, yi] = r[i], [xj, yj] = r[j];
      if ((yi > yc) !== (yj > yc)) xs.push(xi + (yc - yi) * (xj - xi) / (yj - yi));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const a = Math.max(0, Math.ceil(xs[k] - 0.5)), b = Math.min(nx - 1, Math.floor(xs[k + 1] - 0.5));
      for (let x = a; x <= b; x++) cb(x, y);
    }
  }
}

function ringArea(r) { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]); return Math.abs(a / 2); }

/**
 * Build a roughness field over radius R (m) at the given cell size.
 * Buildings are sampled within min(R, 6 km) at z14; land cover/use over the full radius.
 */
export async function buildRoughness(lat, lon, R, { cell = 100, onProgress } = {}) {
  const frame = makeLocalFrame(lat, lon);
  const n = Math.min(Math.ceil(2 * R / cell), 500);
  const cs = 2 * R / n;
  const z0 = new Float32Array(n * n).fill(Z0_DEFAULT);
  const bArea = new Float32Array(n * n), bHsum = new Float32Array(n * n), homes = new Float32Array(n * n);
  const toCell = (lo, la) => { const [e, nn] = frame.toENU(lo, la); return [(e + R) / cs, (R - nn) / cs]; };

  const tileRange = (z, radius) => {
    const [w, s] = frame.toLngLat(-radius, -radius), [e, nn] = frame.toLngLat(radius, radius);
    return { x0: Math.floor(lon2tile(w, z)), x1: Math.floor(lon2tile(e, z)), y0: Math.floor(lat2tile(nn, z)), y1: Math.floor(lat2tile(s, z)) };
  };
  const featureRings = (f, z, x, y) => {
    const ext = f.extent;
    return f.loadGeometry().map(ring => ring.map(p => {
      const lo = (x + p.x / ext) / 2 ** z * 360 - 180;
      const yy = Math.PI - 2 * Math.PI * (y + p.y / ext) / 2 ** z;
      const la = 180 / Math.PI * Math.atan(0.5 * (Math.exp(yy) - Math.exp(-yy)));
      return toCell(lo, la);
    }));
  };

  // 1) land cover / land use / water at a zoom giving ≤ ~30 tiles
  let zl = 13;
  while (zl > 8) { const t = tileRange(zl, R); if ((t.x1 - t.x0 + 1) * (t.y1 - t.y0 + 1) <= 30) break; zl--; }
  const tl = tileRange(zl, R);
  const lcJobs = [];
  for (let x = tl.x0; x <= tl.x1; x++) for (let y = tl.y0; y <= tl.y1; y++) lcJobs.push(loadTile(zl, x, y).then(vt => ({ vt, x, y })).catch(() => null));
  const lcTiles = (await Promise.all(lcJobs)).filter(Boolean);
  onProgress?.('land cover');
  const paint = (layerName, valueOf, mode) => {
    for (const { vt, x, y } of lcTiles) {
      const layer = vt.layers[layerName];
      if (!layer) continue;
      for (let i = 0; i < layer.length; i++) {
        const f = layer.feature(i);
        if (f.type !== 3) continue;
        const v = valueOf(f.properties);
        if (v == null) continue;
        fillPolygon(featureRings(f, zl, x, y), n, n, (cx, cy) => {
          const k = cy * n + cx;
          z0[k] = mode === 'set' ? v : Math.max(z0[k], v);
        });
      }
    }
  };
  paint('landcover', p => Z0_LANDCOVER[p.class] ?? Z0_LANDCOVER[p.subclass] ?? null, 'max');
  paint('landuse', p => Z0_LANDUSE[p.class] ?? null, 'max');
  paint('park', () => 0.3, 'max');
  paint('water', () => Z0_WATER, 'set');

  // 2) buildings at z14 within ≤ 6 km
  const rb = Math.min(R, 6000);
  const tb = tileRange(14, rb);
  let nb = 0;
  if ((tb.x1 - tb.x0 + 1) * (tb.y1 - tb.y0 + 1) <= 64) {
    const bJobs = [];
    for (let x = tb.x0; x <= tb.x1; x++) for (let y = tb.y0; y <= tb.y1; y++) bJobs.push(loadTile(14, x, y).then(vt => ({ vt, x, y })).catch(() => null));
    const bTiles = (await Promise.all(bJobs)).filter(Boolean);
    onProgress?.('buildings');
    for (const { vt, x, y } of bTiles) {
      const layer = vt.layers.building;
      if (!layer) continue;
      for (let i = 0; i < layer.length; i++) {
        const f = layer.feature(i);
        const rings = featureRings(f, 14, x, y);
        const outer = rings[0];
        if (!outer || outer.length < 3) continue;
        const a = ringArea(outer) * cs * cs;
        let cx = 0, cy = 0; for (const p of outer) { cx += p[0]; cy += p[1]; } cx /= outer.length; cy /= outer.length;
        const ix = Math.floor(cx), iy = Math.floor(cy);
        if (ix < 0 || iy < 0 || ix >= n || iy >= n) continue;
        const h = +f.properties.render_height || +f.properties.height || 6;
        bArea[iy * n + ix] += a; bHsum[iy * n + ix] += a * h; nb++;
        // footprint typical of a dwelling (detached house, duplex, small apartment block)
        if (a >= 40 && a <= 450 && h <= 15) homes[iy * n + ix] += 1; else if (a > 450 && a <= 3000 && /apartments|residential|house/.test(f.properties.class || f.properties.building || '')) homes[iy * n + ix] += a / 120;
      }
    }
  }
  // Morphometric roughness from plan-area fraction λp and mean height (Grimmond & Oke rule of thumb)
  let built = 0;
  for (let k = 0; k < n * n; k++) {
    if (bArea[k] <= 0) continue;
    const lp = Math.min(bArea[k] / (cs * cs), 0.8);
    const H = bHsum[k] / bArea[k];
    if (lp > 0.03) {
      const zb = H * Math.min(0.12, 0.6 * lp);
      z0[k] = Math.max(z0[k], zb);
      built++;
    }
  }
  const z0At = (e, nn) => {
    const cx = Math.floor((e + R) / cs), cy = Math.floor((R - nn) / cs);
    if (cx < 0 || cy < 0 || cx >= n || cy >= n) return Z0_DEFAULT;
    return z0[cy * n + cx];
  };
  // area-mean around source (500 m)
  let acc = 0, cnt = 0;
  for (let e = -500; e <= 500; e += cs) for (let nn = -500; nn <= 500; nn += cs) { acc += Math.log(z0At(e, nn)); cnt++; }
  return { z0: z0At, grid: z0, n, cell: cs, R, homes, homesR: rb, buildings: nb, builtCells: built, z0Source: Math.exp(acc / cnt), lat, lon };
}

/** Uniform roughness (ALOHA-style categories). */
export function uniformRoughness(z0v) { return { z0: () => z0v, uniform: true, z0Source: z0v }; }
export const ROUGHNESS_PRESETS = {
  auto: { label: 'Auto — from map (buildings, land cover)', z0: null },
  open: { label: 'Open country (z₀ 0.03 m)', z0: 0.03 },
  water: { label: 'Open water (z₀ 0.0002 m)', z0: 0.0002 },
  suburban: { label: 'Suburban / scattered obstacles (z₀ 0.3 m)', z0: 0.3 },
  urban: { label: 'Urban or forest (z₀ 1.0 m)', z0: 1.0 },
};
