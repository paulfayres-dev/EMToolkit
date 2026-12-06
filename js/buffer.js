// Buffer zones: the area within N miles of a city, county or point, as a
// real outline, so the map shows exactly what is watched. No geometry library:
// a signed distance field on a grid around the shape, contoured at N miles
// (marching squares). The outline is good to about a tenth of a mile on a
// county and is drawn and matched from the same polygon.

const MI_LAT = 69.0;
const rings = (g) => !g ? [] : g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];

function frame(lat0, lon0) {
  const kx = MI_LAT * Math.cos(lat0 * Math.PI / 180);
  return { to: ([x, y]) => [(x - lon0) * kx, (y - lat0) * MI_LAT], from: ([x, y]) => [+(lon0 + x / kx).toFixed(5), +(lat0 + y / MI_LAT).toFixed(5)] };
}
function inRing(x, y, r) {
  let ins = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) ins = !ins;
  }
  return ins;
}
const inside = (polys, x, y) => polys.some(p => inRing(x, y, p[0]) && !p.slice(1).some(h => inRing(x, y, h)));
function segDist(px, py, [ax, ay], [bx, by]) {
  const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
  const t = L ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L)) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}
/** Douglas-Peucker on a ring of local [x, y] miles. */
function simplify(r, tol) {
  if (r.length < 5) return r;
  const keep = new Uint8Array(r.length); keep[0] = keep[r.length - 1] = 1;
  const st = [[0, r.length - 1]];
  while (st.length) {
    const [a, b] = st.pop(); let m = -1, md = tol;
    for (let i = a + 1; i < b; i++) { const d = segDist(r[i][0], r[i][1], r[a], r[b]); if (d > md) { md = d; m = i; } }
    if (m > 0) { keep[m] = 1; st.push([a, m], [m, b]); }
  }
  const out = r.filter((_, i) => keep[i]);
  return out.length >= 4 ? out : r;
}
const ringArea = (r) => { let s = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += (r[j][0] - r[i][0]) * (r[j][1] + r[i][1]); return s / 2; };

/** Miles from a point to a shape: 0 inside it. */
export function distMiles(geom, lat, lon) {
  const f = frame(lat, lon), polys = rings(geom).map(p => p.map(r => r.map(f.to)));
  if (inside(polys, 0, 0)) return 0;
  let d = Infinity;
  for (const p of polys) for (const r of p) for (let i = 1; i < r.length; i++) d = Math.min(d, segDist(0, 0, r[i - 1], r[i]));
  return d;
}

/**
 * The area within `miles` of a polygon or multipolygon, as a Polygon or MultiPolygon.
 * 0 (or less) returns the shape itself.
 */
export function bufferGeom(geom, miles, { cells = 180 } = {}) {
  if (!(miles > 0) || !geom) return geom;
  const all = rings(geom).flatMap(p => p[0]);
  if (!all.length) return geom;
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (const [x, y] of all) { w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y); }
  const f = frame((s + n) / 2, (w + e) / 2);
  // Simplify for the distance field: error well under a grid cell.
  const [x0r, y0r] = f.to([w, s]), [x1r, y1r] = f.to([e, n]);
  const span = Math.max(x1r - x0r, y1r - y0r) + 2 * miles;
  const cell = Math.max(span / cells, 0.02);
  const polys = rings(geom).map(p => p.map(r => simplify(r.map(f.to), cell * 0.25)));
  const segs = polys.flatMap(p => p.flatMap(r => r.slice(1).map((q, i) => [r[i], q])));
  const pad = miles + 2 * cell;
  const X0 = x0r - pad, Y0 = y0r - pad, NX = Math.ceil((x1r - x0r + 2 * pad) / cell), NY = Math.ceil((y1r - y0r + 2 * pad) / cell);
  // Only distances near the contour matter: anything farther than R from the
  // line is clamped, which leaves the interpolated outline unchanged.
  const R = miles + 2 * cell, BS = segs.length < 400 ? R * 1.01 : Math.max(cell * 4, R / 8, 0.25), BX = Math.ceil((NX * cell) / BS) + 1, BY = Math.ceil((NY * cell) / BS) + 1;
  const buckets = new Map();
  for (const sg of segs) {
    const i0 = Math.floor((Math.min(sg[0][0], sg[1][0]) - X0) / BS), i1 = Math.floor((Math.max(sg[0][0], sg[1][0]) - X0) / BS);
    const j0 = Math.floor((Math.min(sg[0][1], sg[1][1]) - Y0) / BS), j1 = Math.floor((Math.max(sg[0][1], sg[1][1]) - Y0) / BS);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const k = j * BX + i; let l = buckets.get(k); if (!l) buckets.set(k, l = []); l.push(sg); }
  }
  // Signed distance minus the buffer: negative inside the zone.
  const v = new Float64Array((NX + 1) * (NY + 1));
  const at = (i, j) => v[j * (NX + 1) + i];
  for (let j = 0; j <= NY; j++) {
    const y = Y0 + j * cell;
    // Inside or outside the shape along this row: even-odd crossings, once per row.
    const xs = [];
    for (const [[ax, ay], [bx, by]] of segs) if ((ay > y) !== (by > y)) xs.push(ax + (y - ay) * (bx - ax) / (by - ay));
    xs.sort((p, q) => p - q);
    let c = 0;
    const bj = Math.floor((y - Y0) / BS);
    for (let i = 0; i <= NX; i++) {
      const x = X0 + i * cell;
      while (c < xs.length && xs[c] < x) c++;
      const ins = c % 2 === 1;
      const bi = Math.floor((x - X0) / BS);
      // Nearest segment: search rings of buckets outward until nothing closer can remain.
      let d = R;
      for (let r = 0, rmax = Math.ceil(R / BS) + 1; r <= rmax; r++) {
        for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
          if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
          const l = buckets.get((bj + dj) * BX + bi + di); if (!l) continue;
          for (const sg of l) { const sd = segDist(x, y, sg[0], sg[1]); if (sd < d) d = sd; }
        }
        if (d <= r * BS) break;
      }
      v[j * (NX + 1) + i] = (ins ? -d : d) - miles;
    }
  }
  // Marching squares, every segment with the zone on its left.
  const pt = (key) => {
    const h = key[0] === 'h', [i, j] = key.slice(1).split(',').map(Number);
    const a = at(i, j), b = h ? at(i + 1, j) : at(i, j + 1), t = a / (a - b);
    return [X0 + (i + (h ? t : 0)) * cell, Y0 + (j + (h ? 0 : t)) * cell];
  };
  const next = new Map();
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
    const a = at(i, j), b = at(i + 1, j), c = at(i + 1, j + 1), d = at(i, j + 1);
    const k = (a < 0 ? 1 : 0) | (b < 0 ? 2 : 0) | (c < 0 ? 4 : 0) | (d < 0 ? 8 : 0);
    if (k === 0 || k === 15) continue;
    const B = `h${i},${j}`, T = `h${i},${j + 1}`, L = `v${i},${j}`, R = `v${i + 1},${j}`;
    const mid = (a + b + c + d) / 4 < 0;
    const S = {
      1: [[B, L]], 2: [[R, B]], 4: [[T, R]], 8: [[L, T]],
      14: [[L, B]], 13: [[B, R]], 11: [[R, T]], 7: [[T, L]],
      3: [[R, L]], 12: [[L, R]], 6: [[T, B]], 9: [[B, T]],
      5: mid ? [[B, R], [T, L]] : [[B, L], [T, R]],
      10: mid ? [[L, B], [R, T]] : [[R, B], [L, T]],
    }[k];
    for (const [p, q] of S) next.set(p, q);
  }
  const out = [];
  while (next.size) {
    const [start] = next.keys(); const r = []; let k = start;
    while (next.has(k)) { r.push(pt(k)); const q = next.get(k); next.delete(k); k = q; }
    if (r.length >= 3) out.push(simplify([...r, r[0]], cell * 0.15));
  }
  // Outer rings run counterclockwise (zone on the left); holes clockwise.
  const outers = out.filter(r => ringArea(r) > 0).sort((a, b) => ringArea(b) - ringArea(a)).map(r => [r]);
  for (const h of out.filter(r => ringArea(r) < 0)) { const o = outers.find(p => inRing(h[0][0], h[0][1], p[0])); if (o) o.push(h); }
  const ll = outers.map(p => p.map(r => r.map(f.from)));
  if (!ll.length) return geom;
  return ll.length === 1 ? { type: 'Polygon', coordinates: ll[0] } : { type: 'MultiPolygon', coordinates: ll };
}
