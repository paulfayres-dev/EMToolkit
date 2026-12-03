// Marching-squares iso-contours → closed polygons (outer rings with holes).
// Grid: values[i * nb + j], i ∈ [0,na) along axis "a", j ∈ [0,nb) along axis "b".
// Output coordinates are fractional cell-centre indices (i, j).

export function contourPolygons(values, na, nb, level, { smooth = 2 } = {}) {
  const v = (i, j) => (i < 0 || j < 0 || i >= na || j >= nb) ? 0 : values[i * nb + j];
  const segs = [];
  const interp = (i0, j0, i1, j1) => {
    const a = v(i0, j0), b = v(i1, j1);
    const t = (level - a) / (b - a);
    return [i0 + (i1 - i0) * t, j0 + (j1 - j0) * t];
  };
  for (let i = -1; i < na; i++) {
    for (let j = -1; j < nb; j++) {
      const c0 = v(i, j) >= level, c1 = v(i + 1, j) >= level, c2 = v(i + 1, j + 1) >= level, c3 = v(i, j + 1) >= level;
      const idx = (c0 ? 1 : 0) | (c1 ? 2 : 0) | (c2 ? 4 : 0) | (c3 ? 8 : 0);
      if (idx === 0 || idx === 15) continue;
      const e0 = () => interp(i, j, i + 1, j);         // bottom (j)
      const e1 = () => interp(i + 1, j, i + 1, j + 1); // right (i+1)
      const e2 = () => interp(i, j + 1, i + 1, j + 1); // top (j+1)
      const e3 = () => interp(i, j, i, j + 1);         // left (i)
      // segments oriented consistently: the "inside" (≥ level) lies to the right of travel
      switch (idx) {
        case 1: segs.push([e3(), e0()]); break;
        case 2: segs.push([e0(), e1()]); break;
        case 3: segs.push([e3(), e1()]); break;
        case 4: segs.push([e1(), e2()]); break;
        case 5: {
          const centre = (v(i, j) + v(i + 1, j) + v(i + 1, j + 1) + v(i, j + 1)) / 4 >= level;
          if (centre) { segs.push([e3(), e2()]); segs.push([e1(), e0()]); }
          else { segs.push([e3(), e0()]); segs.push([e1(), e2()]); }
          break;
        }
        case 6: segs.push([e0(), e2()]); break;
        case 7: segs.push([e3(), e2()]); break;
        case 8: segs.push([e2(), e3()]); break;
        case 9: segs.push([e2(), e0()]); break;
        case 10: {
          const centre = (v(i, j) + v(i + 1, j) + v(i + 1, j + 1) + v(i, j + 1)) / 4 >= level;
          if (centre) { segs.push([e0(), e3()]); segs.push([e2(), e1()]); }
          else { segs.push([e0(), e1()]); segs.push([e2(), e3()]); }
          break;
        }
        case 11: segs.push([e2(), e1()]); break;
        case 12: segs.push([e1(), e3()]); break;
        case 13: segs.push([e1(), e0()]); break;
        case 14: segs.push([e0(), e3()]); break;
      }
    }
  }
  // link segments into rings
  const key = (p) => `${Math.round(p[0] * 1e4)},${Math.round(p[1] * 1e4)}`;
  const byStart = new Map();
  segs.forEach((s, k) => { const kk = key(s[0]); if (!byStart.has(kk)) byStart.set(kk, []); byStart.get(kk).push(k); });
  const used = new Uint8Array(segs.length);
  const rings = [];
  for (let k = 0; k < segs.length; k++) {
    if (used[k]) continue;
    used[k] = 1;
    const ring = [segs[k][0], segs[k][1]];
    let guard = 0;
    while (guard++ < 1e6) {
      const list = byStart.get(key(ring[ring.length - 1]));
      const nxt = list && list.find(m => !used[m]);
      if (nxt === undefined) break;
      used[nxt] = 1;
      ring.push(segs[nxt][1]);
    }
    if (ring.length >= 4) rings.push(ring);
  }
  const sm = rings.map(r => chaikin(r, smooth));
  return assemble(sm);
}

function chaikin(ring, n) {
  let r = ring;
  for (let k = 0; k < n; k++) {
    const out = [];
    for (let i = 0; i < r.length - 1; i++) {
      const p = r[i], q = r[i + 1];
      out.push([0.75 * p[0] + 0.25 * q[0], 0.75 * p[1] + 0.25 * q[1]]);
      out.push([0.25 * p[0] + 0.75 * q[0], 0.25 * p[1] + 0.75 * q[1]]);
    }
    out.push(out[0]);
    r = out;
  }
  return r;
}

export function signedArea(r) {
  let a = 0;
  for (let i = 0; i < r.length - 1; i++) a += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1];
  return a / 2;
}
function pointInRing(p, r) {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < (xj - xi) * (p[1] - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Nest rings: even depth → outer, odd → hole of the smallest enclosing outer. */
function assemble(rings) {
  const info = rings.map(r => ({ r, area: Math.abs(signedArea(r)) })).filter(x => x.area > 0.5);
  info.sort((a, b) => b.area - a.area);
  const polys = [];
  info.forEach((x, idx) => {
    let depth = 0, parent = null;
    for (let k = 0; k < idx; k++) {
      if (pointInRing(x.r[0], info[k].r)) { depth++; if (!parent || info[k].area < parent.area) parent = info[k]; }
    }
    x.depth = depth;
    if (depth % 2 === 0) { x.poly = [x.r]; polys.push(x.poly); }
    else if (parent && parent.poly) parent.poly.push(x.r);
  });
  return polys;
}

/** Area (in index units²) and max-along-a extent of polygons, for summaries. */
export function polygonStats(polys) {
  let area = 0, maxI = -Infinity;
  for (const p of polys) {
    p.forEach((r, k) => { area += (k === 0 ? 1 : -1) * Math.abs(signedArea(r)); });
    for (const q of p[0]) maxI = Math.max(maxI, q[0]);
  }
  return { area, maxI };
}
