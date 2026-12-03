// Terrain elevation sampler from AWS Terrain Tiles (Terrarium encoding, public dataset).
// elevation = R·256 + G + B/256 − 32768 (metres)
import { makeLocalFrame } from './geo.js';

export const TERRARIUM_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
const cache = new Map();

function lon2tile(lon, z) { return (lon + 180) / 360 * 2 ** z; }
function lat2tile(lat, z) { const r = lat * Math.PI / 180; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z; }

async function loadTile(z, x, y) {
  const key = `${z}/${x}/${y}`;
  if (cache.has(key)) return cache.get(key);
  const p = (async () => {
    const url = TERRARIUM_URL.replace('{z}', z).replace('{x}', x).replace('{y}', y);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = url;
    await img.decode();
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, 256, 256).data;
    const h = new Float32Array(256 * 256);
    for (let i = 0; i < h.length; i++) h[i] = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768;
    return h;
  })();
  cache.set(key, p);
  try { return await p; } catch (e) { cache.delete(key); throw e; }
}

/**
 * Build a sampler covering radius R (m) around (lat, lon).
 * Returns {elev(e,n), grad(e,n), zoom, resolution, srcElev} in local ENU metres.
 */
export async function buildTerrain(lat, lon, R) {
  const mPerPx0 = 156543.03 * Math.cos(lat * Math.PI / 180);
  let z = 14;
  while (z > 9) {
    const tilesAcross = (2 * R) / (mPerPx0 / 2 ** z * 256) + 1;
    if (tilesAcross * tilesAcross <= 42) break;
    z--;
  }
  const frame = makeLocalFrame(lat, lon);
  const [w, s] = frame.toLngLat(-R, -R), [e, n] = frame.toLngLat(R, R);
  const x0 = Math.floor(lon2tile(w, z)), x1 = Math.floor(lon2tile(e, z));
  const y0 = Math.floor(lat2tile(n, z)), y1 = Math.floor(lat2tile(s, z));
  const tiles = new Map();
  const jobs = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) jobs.push(loadTile(z, x, y).then(h => tiles.set(`${x}/${y}`, h)).catch(() => {}));
  await Promise.all(jobs);
  if (!tiles.size) throw new Error('Terrain tiles unavailable');
  const px = (lonv, latv) => [lon2tile(lonv, z) * 256, lat2tile(latv, z) * 256];
  const sampleGlobal = (gx, gy) => {
    const tx = Math.floor(gx / 256), ty = Math.floor(gy / 256);
    const h = tiles.get(`${tx}/${ty}`);
    if (!h) return NaN;
    const ix = Math.min(255, Math.max(0, Math.floor(gx - tx * 256))), iy = Math.min(255, Math.max(0, Math.floor(gy - ty * 256)));
    return h[iy * 256 + ix];
  };
  const bilinear = (gx, gy) => {
    const fx = gx - 0.5, fy = gy - 0.5;
    const x = Math.floor(fx), y = Math.floor(fy), tx = fx - x, ty = fy - y;
    const a = sampleGlobal(x, y), b = sampleGlobal(x + 1, y), c = sampleGlobal(x, y + 1), d = sampleGlobal(x + 1, y + 1);
    if ([a, b, c, d].some(Number.isNaN)) return NaN;
    return a * (1 - tx) * (1 - ty) + b * tx * (1 - ty) + c * (1 - tx) * ty + d * tx * ty;
  };
  const [sx, sy] = px(lon, lat);
  const srcElev = bilinear(sx, sy);
  const resolution = mPerPx0 / 2 ** z;
  const elev = (eM, nM) => {
    const [lo, la] = frame.toLngLat(eM, nM);
    const [gx, gy] = px(lo, la);
    const v = bilinear(gx, gy);
    return Number.isNaN(v) ? srcElev : v;
  };
  const hstep = Math.max(resolution * 2, 40);
  const grad = (eM, nM) => [
    (elev(eM + hstep, nM) - elev(eM - hstep, nM)) / (2 * hstep),
    (elev(eM, nM + hstep) - elev(eM, nM - hstep)) / (2 * hstep),
  ];
  // relief statistic for the UI
  let hmin = Infinity, hmax = -Infinity;
  for (let i = -8; i <= 8; i++) for (let j = -8; j <= 8; j++) { const v = elev(i * R / 8, j * R / 8); hmin = Math.min(hmin, v); hmax = Math.max(hmax, v); }
  return { elev, grad, zoom: z, resolution, srcElev, relief: hmax - hmin, hmin, hmax, R };
}
