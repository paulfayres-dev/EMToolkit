// Road network helpers for the closure board, on the OpenStreetMap routing
// graph from evac.js: road-name suggestions, placing a closure from road and
// cross street, which road a map click is on, and an automatic detour with
// sign locations (MUTCD Part 6 sign names; a traffic engineer confirms).
import { shortestPath, describePath } from './evac.js';
import { blockClosures } from './closures.js';

const ABBR = [[/\bfarm[- ]to[- ]market( road)?\b/g, 'fm'], [/\branch[- ]to[- ]market( road)?\b/g, 'rm'], [/\bstate highway\b/g, 'sh'], [/\bstate road\b/g, 'sr'], [/\bcounty road\b/g, 'cr'],
  [/\binterstate( highway)?\b/g, 'i'], [/\bus highway\b/g, 'us'], [/\bhighway\b/g, 'hwy'], [/\bstreet\b/g, 'st'], [/\bavenue\b/g, 'ave'], [/\bdrive\b/g, 'dr'], [/\broad\b/g, 'rd'],
  [/\bboulevard\b/g, 'blvd'], [/\blane\b/g, 'ln'], [/\bcircle\b/g, 'cir'], [/\bparkway\b/g, 'pkwy'], [/\bnorth\b/g, 'n'], [/\bsouth\b/g, 's'], [/\beast\b/g, 'e'], [/\bwest\b/g, 'w'], [/\bi-(\d)/g, 'i $1']];
/** Comparable form of a road name: "Farm-to-Market Road 148" and "FM 148" both read "fm 148". */
export function norm(s) {
  let t = String(s || '').toLowerCase().replace(/[.,#]/g, ' ');
  for (const [re, r] of ABBR) t = t.replace(re, r);
  return t.replace(/\b(tx|texas)\b/g, '').replace(/\s+/g, ' ').trim();
}
/** A graph way name splits into its name and its route number: "Main Street (SH 34)". */
export function variants(wayName) {
  const m = /^(.*) \((.*)\)$/.exec(wayName || '');
  return (m ? [m[2], m[1]] : [wayName]).flatMap(v => v.split(';')).map(v => v.trim()).filter(Boolean);
}
/** Every road name and route number in the graph, for suggestions. Route numbers first. */
export function roadNames(G) {
  const s = new Set();
  for (const n of G.names) for (const v of variants(n)) s.add(v);
  return [...s].sort((a, b) => (/\d/.test(b) - /\d/.test(a)) || a.localeCompare(b, 'en', { numeric: true }));
}
/** Does this graph way carry the road the user typed? "175" finds "US 175". */
export function wayMatches(wayName, q) {
  const nq = norm(q); if (!nq) return false;
  return variants(wayName).some(v => { const nv = norm(v); return nv === nq || (/^\d+[a-z]?$/.test(nq) && new RegExp(`(^| )${nq}$`).test(nv)); });
}
/** Ways per node (undirected), built once per graph. */
function nodeWays(G) {
  if (G.nw) return G.nw;
  const nw = Array.from({ length: G.N }, () => new Set()), nb = Array.from({ length: G.N }, () => []);
  for (let e = 0; e < G.E; e++) { const a = G.from[e], b = G.to[e]; nw[a].add(G.way[e]); nw[b].add(G.way[e]); nb[a].push([b, e]); nb[b].push([a, e]); }
  G.nb = nb; return (G.nw = nw);
}
const nameAt = (G, i) => [...new Set([...nodeWays(G)[i]].map(w => variants(G.names[w])[0]).filter(Boolean))];
/** "FM 148 & CR 241" */
export const labelAt = (G, i) => nameAt(G, i).join(' & ') || `${G.lats[i].toFixed(5)}, ${G.lons[i].toFixed(5)}`;
const ll = (G, i) => ({ lat: +G.lats[i].toFixed(6), lon: +G.lons[i].toFixed(6) });

/**
 * Place a closure from what was typed: where the road meets the cross
 * street, nearest to `near` [lon, lat] when there are several. Null if the
 * road or cross street is not in the downloaded roads.
 */
export function locate(G, road, cross, near) {
  const xs = String(cross || '').replace(/^(at|near|and|&|@)\s+/i, '').split(/\s+(?:and|&)\s+|\s*\/\s*/)[0];
  if (!road || !xs) return null;
  const nw = nodeWays(G), rw = new Set(), cw = new Set();
  G.names.forEach((n, w) => { if (wayMatches(n, road)) rw.add(w); if (wayMatches(n, xs)) cw.add(w); });
  if (!rw.size || !cw.size) return null;
  let best = -1, bd = Infinity;
  const [px, py] = near ? G.frame.toENU(near[0], near[1]) : [0, 0];
  for (let i = 0; i < G.N; i++) {
    let r = false, c = false; for (const w of nw[i]) { if (rw.has(w)) r = true; if (cw.has(w)) c = true; }
    if (r && c) { const d = Math.hypot(G.X[i] - px, G.Y[i] - py); if (d < bd) { bd = d; best = i; } }
  }
  if (best < 0) return null;
  // The names as the map spells them, so the board reads the same for everyone.
  const spell = (q, set) => { for (const w of nw[best]) if (set.has(w)) { const nq = norm(q), vs = variants(G.names[w]); return vs.find(v => norm(v) === nq) || vs.find(v => /\d/.test(v)) || vs[0]; } return q; };
  return { ...ll(G, best), node: best, label: labelAt(G, best), road: spell(road, rw), cross: spell(xs, cw) };
}
/** The road under a map click: nearest segment within `max` meters. */
export function roadAt(G, lon, lat, max = 60) {
  const [px, py] = G.frame.toENU(lon, lat);
  let best = -1, bd = Infinity, bt = 0;
  for (let e = 0; e < G.E; e++) {
    const a = G.from[e], b = G.to[e], ax = G.X[a], ay = G.Y[a], dx = G.X[b] - ax, dy = G.Y[b] - ay;
    if (Math.min(ax, ax + dx) > px + max || Math.max(ax, ax + dx) < px - max || Math.min(ay, ay + dy) > py + max || Math.max(ay, ay + dy) < py - max) continue;
    const L2 = dx * dx + dy * dy, t = L2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L2)) : 0;
    const d = Math.hypot(ax + t * dx - px, ay + t * dy - py); if (d < bd) { bd = d; best = e; bt = t; }
  }
  if (best < 0 || bd > max) return null;
  const a = G.from[best], b = G.to[best], near = bt < 0.5 ? a : b;
  const other = nameAt(G, near).filter(n => !variants(G.names[G.way[best]]).includes(n));
  const [lo, la] = G.frame.toLngLat(G.X[a] + bt * (G.X[b] - G.X[a]), G.Y[a] + bt * (G.Y[b] - G.Y[a]));
  return { road: variants(G.names[G.way[best]])[0] || '', cross: other[0] || '', edge: best, lat: +la.toFixed(6), lon: +lo.toFixed(6) };
}
/**
 * Walk along the closed road from node `s`, away from `avoid`, to the first
 * node another road meets. Returns { node, prev, edges } or null at a dead
 * end. With `skip`, `s` itself does not count (to find the next one out).
 */
function walk(G, s, avoid, roadWays, { skip = false, maxM = 8000 } = {}) {
  nodeWays(G);
  let prev = avoid, cur = s, dist = 0; const edges = [];
  for (let k = 0; k < 5000 && dist < maxM; k++) {
    if (!(skip && k === 0) && [...G.nw[cur]].some(w => !roadWays.has(w))) return { node: cur, prev, edges };
    const nxt = G.nb[cur].filter(([n, e]) => n !== prev && roadWays.has(G.way[e]));
    if (!nxt.length) return null;
    const [n, e] = nxt[0]; edges.push(e); dist += G.len[e]; prev = cur; cur = n;
  }
  return null;
}
/** Ways that carry the same road as way `w` (a road is often split into several ways). */
function sameRoad(G, w) {
  const keys = new Set(variants(G.names[w]).map(norm)), out = new Set([w]);
  if (!keys.size) return out;
  G.names.forEach((n, k) => { if (variants(n).some(v => keys.has(norm(v)))) out.add(k); });
  return out;
}
const DIRS = { nb: (a, b, G) => G.lats[a] < G.lats[b], sb: (a, b, G) => G.lats[a] > G.lats[b], eb: (a, b, G) => G.lons[a] < G.lons[b], wb: (a, b, G) => G.lons[a] > G.lons[b] };
const headingOf = (G, s, t) => Math.abs(G.lats[t] - G.lats[s]) * 1.2 > Math.abs(G.lons[t] - G.lons[s]) ? (G.lats[t] > G.lats[s] ? 'Northbound' : 'Southbound') : (G.lons[t] > G.lons[s] ? 'Eastbound' : 'Westbound');
const r5 = (v) => Math.round(v * 1e5) / 1e5;

/**
 * Detour around a closure: the closed stretch runs between the intersections
 * on each side of the closure point. For each direction that is closed, the
 * shortest open route from one end to the other (other closures blocked
 * too), and where the signs go. Returns { error } when the roads cannot give one.
 */
export function planDetour(G, c, others = []) {
  if (!Number.isFinite(c.lat) || !Number.isFinite(c.lon)) return { error: 'Place the closure on the map first.' };
  nodeWays(G);
  // The closed road: nearest segment of the named road, else of any road.
  const [px, py] = G.frame.toENU(c.lon, c.lat);
  let hit = null;
  if (c.road) {
    const rw = new Set(); G.names.forEach((n, w) => { if (wayMatches(n, c.road)) rw.add(w); });
    let bd = 120;
    for (let e = 0; e < G.E; e++) {
      if (!rw.has(G.way[e])) continue;
      const a = G.from[e], b = G.to[e], dx = G.X[b] - G.X[a], dy = G.Y[b] - G.Y[a], L2 = dx * dx + dy * dy;
      const t = L2 ? Math.max(0, Math.min(1, ((px - G.X[a]) * dx + (py - G.Y[a]) * dy) / L2)) : 0;
      const d = Math.hypot(G.X[a] + t * dx - px, G.Y[a] + t * dy - py); if (d < bd) { bd = d; hit = { edge: e, t }; }
    }
  }
  if (!hit) { const h = roadAt(G, c.lon, c.lat, 80); if (h) hit = { edge: h.edge, t: 0.5 }; }
  if (!hit) return { error: 'No road within 80 m of the closure point.' };
  const roadWays = sameRoad(G, G.way[hit.edge]), wayName = G.names[G.way[hit.edge]];
  const road = variants(wayName)[0] || 'the closed road';
  let a0 = G.from[hit.edge], b0 = G.to[hit.edge], wa, wb;
  // Closed right at an intersection: the stretch runs to the next one on each side.
  const atNode = [a0, b0].find(i => Math.hypot(G.X[i] - px, G.Y[i] - py) < 20 && [...G.nw[i]].some(w => !roadWays.has(w)));
  if (atNode != null) {
    const ns = [...new Set(G.nb[atNode].filter(([, e]) => roadWays.has(G.way[e])).map(([n]) => n))];
    if (ns.length < 2) return { error: `${road} ends at this intersection: no through traffic to detour.` };
    wa = walk(G, ns[0], atNode, roadWays); wb = walk(G, ns[1], atNode, roadWays);
    if (wa) wa.edges.unshift(...G.nb[atNode].filter(([n]) => n === ns[0]).map(([, e]) => e));
    if (wb) wb.edges.unshift(...G.nb[atNode].filter(([n]) => n === ns[1]).map(([, e]) => e));
  } else { wa = walk(G, a0, b0, roadWays); wb = walk(G, b0, a0, roadWays); }
  const A = wa?.node, B = wb?.node;
  if (A == null || B == null || A === B) return { error: `${road} has no intersection on one side of the closure in the downloaded roads.` };
  // Block the closed stretch (both ways) and every other closed road.
  const C = { cost: Float32Array.from(G.time), ecat: new Uint8Array(G.E) };
  const stretch = new Set(); for (const e of [hit.edge, ...wa.edges, ...wb.edges]) { stretch.add(G.from[e] + ',' + G.to[e]); stretch.add(G.to[e] + ',' + G.from[e]); }
  for (let e = 0; e < G.E; e++) if (stretch.has(G.from[e] + ',' + G.to[e])) C.cost[e] = Infinity;
  blockClosures(G, C, others.filter(o => o.id !== c.id));
  const H = { cats: [{ pen: 0 }] };
  // A one-way closure needs a detour only for traffic heading that way.
  // Inbound and outbound depend on where town is, so both get one.
  const want = DIRS[c.dir] ? [DIRS[c.dir](A, B, G) ? [A, B] : [B, A]] : [[A, B], [B, A]];
  const out = { [A]: wa, [B]: wb };
  const routes = [], signs = [{ lat: c.lat, lon: c.lon, code: 'R11-2', type: 'closed', text: `ROAD CLOSED barricade on ${road} at the closure` }];
  for (const [s, t] of want) {
    const heading = headingOf(G, s, t), hd = heading.toLowerCase();
    const p = shortestPath(G, C, s, (i) => i === t, 3 * 3600);
    if (!p || !p.edges.length) { routes.push({ heading, from: labelAt(G, s), to: labelAt(G, t), none: true }); continue; }
    const d = describePath(G, C, H, p);
    const turns = []; let last = null;
    for (const e of p.edges) { const nm = G.names[G.way[e]]; const key = variants(nm).map(norm).join('|'); if (key !== last) { turns.push({ node: G.from[e], onto: variants(nm)[0] || 'unnamed road' }); last = key; } }
    routes.push({ heading, from: labelAt(G, s), to: labelAt(G, t), via: turns.map(x => x.onto), miles: +(d.length / 1609.344).toFixed(1), minutes: Math.max(1, Math.round(d.time / 60)), coords: d.coords.map(q => [r5(q[0]), r5(q[1])]) });
    // Advance warning at the intersection before the detour starts.
    const back = walk(G, s, out[s].prev, roadWays, { skip: true, maxM: 3000 });
    if (back && back.node !== t) signs.push({ ...ll(G, back.node), code: 'W20-3', type: 'advance', text: `ROAD CLOSED AHEAD for ${hd} ${road} at ${labelAt(G, back.node)}` });
    signs.push({ ...ll(G, s), code: 'M4-9', type: 'start', text: `DETOUR arrow at ${labelAt(G, s)}: ${hd} traffic turns onto ${turns[0].onto}` });
    for (const tu of turns.slice(1)) if (tu.node !== t) signs.push({ ...ll(G, tu.node), code: 'M4-9', type: 'turn', text: `DETOUR arrow at ${labelAt(G, tu.node)}: ${hd} detour turns onto ${tu.onto}` });
    signs.push({ ...ll(G, t), code: 'M4-8a', type: 'end', text: `END DETOUR at ${labelAt(G, t)}, back on ${road}` });
  }
  const ok = routes.filter(r => !r.none);
  if (!ok.length) return { error: `No open route around the closure between ${labelAt(G, A)} and ${labelAt(G, B)}.`, routes, signs };
  const one = want.length === 1;
  const text = ok.map(r => `${one ? `${r.heading} traffic` : r.heading}: at ${r.from}, take ${r.via.filter(v => norm(v) !== norm(road)).join(' to ') || 'the detour'} back to ${r.to} (${r.miles} mi, about ${r.minutes} min)`).join('. ');
  return { routes, signs, text, road, from: labelAt(G, A), to: labelAt(G, B), at: new Date().toISOString() };
}
