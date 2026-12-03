// Evacuation routing: OpenStreetMap road graph (Overpass) + hazard-weighted shortest path.
// Each road segment's travel time is multiplied by a penalty for the hazard area it lies in, so routes
// go around the threat zones when any alternative exists, and leave them by the least-exposed way
// when the start point is already inside one.
import { makeLocalFrame } from './geo.js';
import { overpass, inPolys, uncertaintySector } from './facilities.js';

const ROAD_RE = 'motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|road|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link';
const SPEED = { motorway: 100, trunk: 80, primary: 65, secondary: 55, tertiary: 45, unclassified: 40, residential: 30, living_street: 10, road: 30,
  motorway_link: 50, trunk_link: 45, primary_link: 40, secondary_link: 35, tertiary_link: 30 };

function speedOf(t) {
  const m = /^(\d+(?:\.\d+)?)\s*(mph)?/.exec(t.maxspeed || '');
  if (m) return +m[1] * (m[2] ? 1.609344 : 1);
  return SPEED[t.highway] || 30;
}

/** Download drivable roads within radius R (m) and build a routing graph (largest connected part only). */
export async function fetchRoadGraph(lat, lon, R, { signal, onProgress } = {}) {
  const f = makeLocalFrame(lat, lon);
  const [w, s] = f.toLngLat(-R, -R), [e, n] = f.toLngLat(R, R);
  const q = `[out:json][timeout:120][maxsize:268435456][bbox:${s.toFixed(5)},${w.toFixed(5)},${n.toFixed(5)},${e.toFixed(5)}];
way["highway"~"^(${ROAD_RE})$"]["access"!~"^(no|private)$"]["area"!="yes"];out body qt;>;out skel qt;`;
  onProgress?.('Downloading the road network…');
  const j = await overpass(q, { signal });
  onProgress?.('Building the road graph…');
  return buildGraph(j.elements || [], { lat, lon, R });
}

export function buildGraph(elements, meta) {
  const nodeIdx = new Map(), lons = [], lats = [];
  for (const el of elements) if (el.type === 'node') { nodeIdx.set(el.id, lons.length); lons.push(el.lon); lats.push(el.lat); }
  const N = lons.length;
  const frame = makeLocalFrame(meta.lat, meta.lon);
  const X = new Float64Array(N), Y = new Float64Array(N);
  for (let i = 0; i < N; i++) { const [x, y] = frame.toENU(lons[i], lats[i]); X[i] = x; Y[i] = y; }
  const ef = [], et = [], el = [], ets = [], ew = [], names = [];
  for (const w of elements) {
    if (w.type !== 'way' || !w.nodes) continue;
    const t = w.tags || {};
    const v = speedOf(t) / 3.6;
    const ow = t.oneway === '-1' ? -1 : /^(yes|true|1)$/.test(t.oneway || '') || t.junction === 'roundabout' || t.highway === 'motorway' || (t.highway === 'motorway_link' && t.oneway !== 'no') ? 1 : 0;
    const wi = names.length; names.push(t.ref && t.name ? `${t.name} (${t.ref})` : t.name || t.ref || '');
    for (let k = 0; k < w.nodes.length - 1; k++) {
      const a = nodeIdx.get(w.nodes[k]), b = nodeIdx.get(w.nodes[k + 1]);
      if (a == null || b == null || a === b) continue;
      const L = Math.hypot(X[a] - X[b], Y[a] - Y[b]);
      if (ow >= 0) { ef.push(a); et.push(b); el.push(L); ets.push(L / v); ew.push(wi); }
      if (ow <= 0) { ef.push(b); et.push(a); el.push(L); ets.push(L / v); ew.push(wi); }
    }
  }
  // CSR adjacency
  const E = ef.length, start = new Int32Array(N + 1);
  for (let i = 0; i < E; i++) start[ef[i] + 1]++;
  for (let i = 0; i < N; i++) start[i + 1] += start[i];
  const pos = start.slice(0, N), to = new Int32Array(E), len = new Float32Array(E), time = new Float32Array(E), way = new Int32Array(E), from = new Int32Array(E);
  for (let i = 0; i < E; i++) { const p = pos[ef[i]]++; to[p] = et[i]; from[p] = ef[i]; len[p] = el[i]; time[p] = ets[i]; way[p] = ew[i]; }
  // largest weakly connected component → only those nodes are snap targets
  const und = Array.from({ length: N }, () => []);
  for (let i = 0; i < E; i++) { und[ef[i]].push(et[i]); und[et[i]].push(ef[i]); }
  const comp = new Int32Array(N).fill(-1); let best = -1, bestN = 0, c = 0;
  for (let i = 0; i < N; i++) {
    if (comp[i] >= 0 || !und[i].length) continue;
    const st = [i]; comp[i] = c; let cnt = 0;
    while (st.length) { const u = st.pop(); cnt++; for (const v of und[u]) if (comp[v] < 0) { comp[v] = c; st.push(v); } }
    if (cnt > bestN) { bestN = cnt; best = c; }
    c++;
  }
  // grid index for snapping
  const cell = 250, grid = new Map();
  for (let i = 0; i < N; i++) {
    if (comp[i] !== best) continue;
    const k = `${Math.floor(X[i] / cell)},${Math.floor(Y[i] / cell)}`;
    let a = grid.get(k); if (!a) grid.set(k, a = []); a.push(i);
  }
  return { ...meta, frame, N, E, X, Y, lons, lats, start, to, from, len, time, way, names, grid, cell, nodes: bestN };
}

/** Nearest graph node (largest component) to lon/lat; returns {i, d} or null. */
export function snap(G, lon, lat) {
  const [x, y] = G.frame.toENU(lon, lat);
  const cx = Math.floor(x / G.cell), cy = Math.floor(y / G.cell);
  let best = -1, bd = Infinity;
  for (let r = 0; r <= 12; r++) {
    for (let i = cx - r; i <= cx + r; i++) for (let j = cy - r; j <= cy + r; j++) {
      if (Math.max(Math.abs(i - cx), Math.abs(j - cy)) !== r) continue;
      const a = G.grid.get(`${i},${j}`); if (!a) continue;
      for (const k of a) { const d = Math.hypot(G.X[k] - x, G.Y[k] - y); if (d < bd) { bd = d; best = k; } }
    }
    if (best >= 0 && bd < r * G.cell) break;
  }
  return best >= 0 ? { i: best, d: bd } : null;
}

/** Does the graph's area cover this point with some margin? */
export function covers(G, lon, lat, margin = 300) {
  const [x, y] = G.frame.toENU(lon, lat);
  return Math.abs(x) < G.R - margin && Math.abs(y) < G.R - margin;
}

/**
 * Hazard areas as an evaluable field. Returns {cats, at(lon, lat) → category index (0 = clear)}.
 * cats[k] = {label, color, pen}: travel-time multiplier is 1 + pen.
 */
export function hazardField({ result, frame, erg, avoidBand = true, avoidErg = true }) {
  const cats = [{ label: 'clear', color: '#2ee6a6', pen: 0 }];
  const tests = [];   // [catIndex, test(x, y, lon, lat)] — most severe first
  if (result && frame) {
    const isPlume = result.kind === 'plume';
    const zones = [...(isPlume ? result.zones : (result.thermal?.zones || result.blast?.zones || []))].sort((a, b) => b.value - a.value);
    const pens = [400, 150, 60, 40, 30];
    zones.forEach((z, k) => {
      cats.push({ label: z.name, color: z.color, pen: pens[Math.min(k, pens.length - 1)], zone: true });
      const ci = cats.length - 1;
      if (isPlume) {
        if (!z.polys?.length) return;
        let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
        for (const p of z.polys) for (const [x, y] of p[0]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
        tests.push([ci, (x, y) => x >= x0 && x <= x1 && y >= y0 && y <= y1 && inPolys(x, y, z.polys)]);
      } else {
        const c = result.blast?.center || result.center || [0, 0];
        if (z.distance > 0) tests.push([ci, (x, y) => Math.hypot(x - c[0], y - c[1]) <= z.distance]);
      }
    });
    if (isPlume && result.blast) {
      const c = result.blast.center;
      [...result.blast.zones].sort((a, b) => b.value - a.value).forEach((z, k) => {
        if (!(z.distance > 0)) return;
        cats.push({ label: `VCE ${z.name}`, color: z.color || '#ff9f1c', pen: pens[Math.min(k, 4)], zone: true });
        const ci = cats.length - 1;
        tests.push([ci, (x, y) => Math.hypot(x - c[0], y - c[1]) <= z.distance]);
      });
    }
    const sec = isPlume && avoidBand ? uncertaintySector(result) : null;
    if (sec) {
      cats.push({ label: 'wind-shift band', color: '#ffd166', pen: 6 });
      const ci = cats.length - 1;
      tests.push([ci, (x, y) => {
        if (Math.hypot(x, y) > sec.R) return false;
        const a = Math.atan2(x, y) - sec.dirTo;
        return Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) <= sec.half;
      }]);
    }
  }
  if (erg && avoidErg) {
    const ef = makeLocalFrame(erg.lat, erg.lon);
    cats.push({ label: 'ERG initial isolation', color: '#ff3b5c', pen: 200, zone: true });
    const ci = cats.length - 1;
    tests.push([ci, (x, y, lon, lat) => { const [u, v] = ef.toENU(lon, lat); return Math.hypot(u, v) <= erg.isoM; }]);
    if (erg.padM > 0) {
      cats.push({ label: 'ERG protective-action area', color: '#b18cff', pen: 10 });
      const cj = cats.length - 1;
      tests.push([cj, (x, y, lon, lat) => {
        const [u, v] = ef.toENU(lon, lat);
        const a = u * Math.sin(erg.dirTo) + v * Math.cos(erg.dirTo), b = -u * Math.cos(erg.dirTo) + v * Math.sin(erg.dirTo);
        return a >= 0 && a <= erg.padM && Math.abs(b) <= erg.padM / 2;
      }]);
    }
  }
  // severity order: highest penalty first
  tests.sort((a, b) => cats[b[0]].pen - cats[a[0]].pen);
  const fr = frame || (erg ? makeLocalFrame(erg.lat, erg.lon) : null);
  const at = (lon, lat) => {
    if (!fr) return 0;
    const [x, y] = fr.toENU(lon, lat);
    for (const [ci, t] of tests) if (t(x, y, lon, lat)) return ci;
    return 0;
  };
  return { cats, at, active: tests.length > 0 };
}

/** Per-node and per-edge hazard category for a graph. */
export function classifyGraph(G, H) {
  const ncat = new Uint8Array(G.N);
  for (let i = 0; i < G.N; i++) ncat[i] = H.at(G.lons[i], G.lats[i]);
  const ecat = new Uint8Array(G.E), cost = new Float32Array(G.E);
  const fr = G.frame;
  for (let k = 0; k < G.E; k++) {
    const a = G.from[k], b = G.to[k];
    let c = H.cats[ncat[a]].pen >= H.cats[ncat[b]].pen ? ncat[a] : ncat[b];
    if (G.len[k] > 60) { // long segment: also test its midpoint
      const [lon, lat] = fr.toLngLat((G.X[a] + G.X[b]) / 2, (G.Y[a] + G.Y[b]) / 2);
      const m = H.at(lon, lat); if (H.cats[m].pen > H.cats[c].pen) c = m;
    }
    ecat[k] = c; cost[k] = G.time[k] * (1 + H.cats[c].pen);
  }
  return { ncat, ecat, cost };
}

// binary min-heap on (key, value)
class Heap {
  constructor() { this.k = []; this.v = []; }
  get size() { return this.k.length; }
  push(key, val) {
    const k = this.k, v = this.v; let i = k.length; k.push(key); v.push(val);
    while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; }
    k[i] = key; v[i] = val;
  }
  pop() {
    const k = this.k, v = this.v, top = v[0], lk = k.pop(), lv = v.pop(), n = k.length;
    if (n) {
      let i = 0;
      for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && k[c + 1] < k[c]) c++; if (k[c] >= lk) break; k[i] = k[c]; v[i] = v[c]; i = c; }
      k[i] = lk; v[i] = lv;
    }
    return top;
  }
}

/** Least-cost path from node s to the first node for which isTarget(i) is true. */
export function shortestPath(G, C, s, isTarget, maxCost = Infinity) {
  const dist = new Float64Array(G.N).fill(Infinity), prevE = new Int32Array(G.N).fill(-1), done = new Uint8Array(G.N);
  const h = new Heap(); dist[s] = 0; h.push(0, s);
  while (h.size) {
    const u = h.pop();
    if (done[u]) continue; done[u] = 1;
    if (isTarget(u)) {
      const edges = []; let x = u;
      while (x !== s) { const e = prevE[x]; edges.push(e); x = G.from[e]; }
      return { target: u, edges: edges.reverse(), cost: dist[u] };
    }
    if (dist[u] > maxCost) break;
    for (let e = G.start[u]; e < G.start[u + 1]; e++) {
      const v = G.to[e], d = dist[u] + C.cost[e];
      if (d < dist[v]) { dist[v] = d; prevE[v] = e; h.push(d, v); }
    }
  }
  return null;
}

/** "Safe" node: clear, and still clear `buffer` metres away in each compass direction. */
export function safeTest(G, C, H, buffer = 250) {
  const memo = new Map();
  return (i) => {
    if (C.ncat[i] !== 0) return false;
    if (memo.has(i)) return memo.get(i);
    let ok = true;
    for (const [dx, dy] of [[buffer, 0], [-buffer, 0], [0, buffer], [0, -buffer]]) {
      const [lon, lat] = G.frame.toLngLat(G.X[i] + dx, G.Y[i] + dy);
      if (H.at(lon, lat) !== 0) { ok = false; break; }
    }
    memo.set(i, ok); return ok;
  };
}

/** Summarise a path: coordinates, coloured segments, distance, time, exposure by hazard, street names. */
export function describePath(G, C, H, path, startLL, endLL) {
  const coords = [];
  if (startLL) coords.push(startLL);
  const segs = []; let cur = null;
  let L = 0, T = 0; const expo = new Map();
  const names = [];
  path.edges.forEach((e, k) => {
    const a = G.from[e], b = G.to[e];
    const pa = [G.lons[a], G.lats[a]], pb = [G.lons[b], G.lats[b]];
    if (k === 0) coords.push(pa);
    coords.push(pb);
    L += G.len[e]; T += G.time[e];
    const c = C.ecat[e];
    if (c) expo.set(c, (expo.get(c) || 0) + G.len[e]);
    if (!cur || cur.cat !== c) { cur = { cat: c, coords: [pa] }; segs.push(cur); }
    cur.coords.push(pb);
    const nm = G.names[G.way[e]];
    if (nm && names[names.length - 1] !== nm) names.push(nm);
  });
  if (endLL) coords.push(endLL);
  const via = []; for (const n of names) if (!via.includes(n)) via.push(n);
  return { coords, segs, length: L, time: T, exposure: [...expo].map(([c, m]) => ({ ...H.cats[c], m })).sort((a, b) => b.pen - a.pen), via };
}

/** Google Maps directions link that follows the route through sampled waypoints. */
export function googleMapsLink(coords) {
  if (coords.length < 2) return null;
  const cum = [0];
  for (let i = 1; i < coords.length; i++) {
    const [x0, y0] = coords[i - 1], [x1, y1] = coords[i];
    cum.push(cum[i - 1] + Math.hypot((x1 - x0) * Math.cos(y0 * Math.PI / 180), y1 - y0));
  }
  const tot = cum[cum.length - 1], wp = [];
  for (let k = 1; k <= 8; k++) {
    const t = tot * k / 9; const i = cum.findIndex(c => c >= t);
    if (i > 0) wp.push(coords[i]);
  }
  const f = (p) => `${p[1].toFixed(5)},${p[0].toFixed(5)}`;
  return `https://www.google.com/maps/dir/?api=1&travelmode=driving&origin=${f(coords[0])}&destination=${f(coords[coords.length - 1])}&waypoints=${wp.map(f).join('%7C')}`;
}

// ───────────────────────── area evacuation plan ─────────────────────────

/** Incoming-edge CSR (cached on the graph) for reverse searches. */
function reverseIndex(G) {
  if (G.rev) return G.rev;
  const start = new Int32Array(G.N + 1);
  for (let e = 0; e < G.E; e++) start[G.to[e] + 1]++;
  for (let i = 0; i < G.N; i++) start[i + 1] += start[i];
  const pos = start.slice(0, G.N), edges = new Int32Array(G.E);
  for (let e = 0; e < G.E; e++) edges[pos[G.to[e]]++] = e;
  return (G.rev = { start, edges });
}

/** Multi-source Dijkstra. reverse=false: cost from sources; reverse=true: cost to reach the sources. */
export function dijkstraAll(G, cost, sources, { reverse = false } = {}) {
  const dist = new Float64Array(G.N).fill(Infinity), via = new Int32Array(G.N).fill(-1);
  const R = reverse ? reverseIndex(G) : null;
  const h = new Heap();
  for (const s of sources) { dist[s] = 0; h.push(0, s); }
  const done = new Uint8Array(G.N);
  while (h.size) {
    const u = h.pop();
    if (done[u]) continue; done[u] = 1;
    if (reverse) {
      for (let k = R.start[u]; k < R.start[u + 1]; k++) { const e = R.edges[k], v = G.from[e], d = dist[u] + cost[e]; if (d < dist[v]) { dist[v] = d; via[v] = e; h.push(d, v); } }
    } else {
      for (let e = G.start[u]; e < G.start[u + 1]; e++) { const v = G.to[e], d = dist[u] + cost[e]; if (d < dist[v]) { dist[v] = d; via[v] = e; h.push(d, v); } }
    }
  }
  return { dist, via };
}

/** Nodes within `buffer` m of any hazardous node (or hazardous themselves). */
export function unsafeMask(G, C, buffer = 250) {
  const m = new Uint8Array(G.N), r = Math.ceil(buffer / G.cell);
  for (let i = 0; i < G.N; i++) {
    if (!C.ncat[i]) continue;
    m[i] = 1;
    const cx = Math.floor(G.X[i] / G.cell), cy = Math.floor(G.Y[i] / G.cell);
    for (let a = cx - r; a <= cx + r; a++) for (let b = cy - r; b <= cy + r; b++) {
      const arr = G.grid.get(`${a},${b}`); if (!arr) continue;
      for (const k of arr) if (!m[k] && Math.hypot(G.X[k] - G.X[i], G.Y[k] - G.Y[i]) <= buffer) m[k] = 1;
    }
  }
  return m;
}

/**
 * Area-wide plan: every road node inside the hazard areas is routed to its nearest safe road.
 * Returns corridors (edge flow), exits (clustered safe end points = traffic-control points),
 * the longest drive to safety, and helpers to route exits → shelters.
 */
export function areaPlan(G, C, H, { buffer = 250, maxExits = 8 } = {}) {
  const unsafe = unsafeMask(G, C, buffer);
  const inLCC = new Uint8Array(G.N);
  for (const arr of G.grid.values()) for (const k of arr) inLCC[k] = 1;
  const seeds = [], origins = [];
  for (let i = 0; i < G.N; i++) { if (!inLCC[i]) continue; if (!unsafe[i]) seeds.push(i); else if (C.ncat[i]) origins.push(i); }
  if (!origins.length) return { empty: true };
  if (!seeds.length) return { error: 'No road in the downloaded area is clear of the hazard — widen the area.' };
  const { dist, via } = dijkstraAll(G, C.cost, seeds, { reverse: true });
  // flow accumulation down the shortest-path forest (farthest first)
  const acc = new Float64Array(G.N), flow = new Float64Array(G.E), drive = new Float64Array(G.N);
  let reached = 0;
  for (const o of origins) if (Number.isFinite(dist[o])) { acc[o] += 1; reached++; }
  const order = [];
  for (let i = 0; i < G.N; i++) if (Number.isFinite(dist[i]) && dist[i] > 0) order.push(i);
  order.sort((a, b) => dist[b] - dist[a]);
  for (const u of order) { if (!acc[u]) continue; const e = via[u]; flow[e] += acc[u]; acc[G.to[e]] += acc[u]; }
  for (let k = order.length - 1; k >= 0; k--) { const u = order[k], e = via[u]; drive[u] = G.time[e] + drive[G.to[e]]; }
  let longest = 0, longestFrom = -1;
  for (const o of origins) if (Number.isFinite(dist[o]) && drive[o] > longest) { longest = drive[o]; longestFrom = o; }
  // exits: seeds that receive flow, clustered within 400 m
  const ex = seeds.filter(s => acc[s] > 0).sort((a, b) => acc[b] - acc[a]);
  const exits = [];
  for (const s of ex) {
    const near = exits.find(x => Math.hypot(G.X[x.i] - G.X[s], G.Y[x.i] - G.Y[s]) < 400);
    if (near) { near.share += acc[s]; continue; }
    let name = '';
    for (let k = reverseIndex(G).start[s]; k < reverseIndex(G).start[s + 1]; k++) { const e = reverseIndex(G).edges[k]; if (flow[e] > 0) { name = G.names[G.way[e]]; break; } }
    if (!name) for (let e = G.start[s]; e < G.start[s + 1]; e++) if (G.names[G.way[e]]) { name = G.names[G.way[e]]; break; }
    exits.push({ i: s, share: acc[s], name, lon: G.lons[s], lat: G.lats[s] });
  }
  exits.sort((a, b) => b.share - a.share);
  const top = exits.slice(0, maxExits);
  const rest = exits.slice(maxExits).reduce((a, x) => a + x.share, 0);
  top.forEach(x => { x.share /= reached || 1; });
  const fmax = Math.max(...flow);
  const corridors = [];
  for (let e = 0; e < G.E; e++) if (flow[e] >= Math.max(2, fmax * 0.015)) corridors.push({ e, f: flow[e] / fmax, cat: C.ecat[e] });
  return { origins: origins.length, reached, unreached: origins.length - reached, exits: top, otherExitsShare: rest / (reached || 1), corridors, longest, longestFrom, fmax };
}

/** Route from the best of the exits to each shelter node; returns per-shelter {exit, path, cost, time, length}. */
export function shelterRoutes(G, C, exits, shelterNodes) {
  const runs = exits.map(x => ({ x, ...dijkstraAll(G, C.cost, [x.i]) }));
  return shelterNodes.map(t => {
    let best = null;
    for (const r of runs) if (Number.isFinite(r.dist[t]) && (!best || r.dist[t] < best.r.dist[t])) best = { r };
    if (!best) return null;
    const edges = []; let v = t;
    while (best.r.via[v] >= 0) { const e = best.r.via[v]; edges.push(e); v = G.from[e]; }
    edges.reverse();
    const costs = runs.map(r => r.dist[t]);
    return { exit: best.r.x, edges, target: t, costs };
  });
}

/**
 * Greedy shelter allocation. demand: [{exitIdx, people, afn}] ; shelters: [{cap, afn, costs[exitIdx]}].
 * Fills each demand at the cheapest shelter with room (AFN demand prefers AFN-capable shelters).
 */
export function allocateShelters(demand, shelters) {
  const left = shelters.map(s => s.cap ?? Infinity), assigned = shelters.map(() => ({ gen: 0, afn: 0 }));
  let unmet = 0, unmetAfn = 0;
  const order = [...demand].sort((a, b) => (b.afn - a.afn) || (b.people - a.people));
  for (const d of order) {
    let need = d.people;
    const cand = shelters.map((s, k) => ({ k, c: s.costs[d.exitIdx], afnOk: s.afn })).filter(x => Number.isFinite(x.c))
      .sort((a, b) => (d.afn ? (b.afnOk - a.afnOk) : 0) || a.c - b.c);
    for (const x of cand) {
      if (need <= 0) break;
      const take = Math.min(need, left[x.k]);
      if (take <= 0) continue;
      left[x.k] -= take; need -= take; assigned[x.k][d.afn ? 'afn' : 'gen'] += take;
    }
    if (need > 0) { if (d.afn) unmetAfn += need; else unmet += need; }
  }
  return { assigned, unmet, unmetAfn };
}
