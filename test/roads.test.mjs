// Road closures: a closed point blocks the roads through it, and routing goes around it.
import { buildGraph, shortestPath } from '../js/evac.js';
import { blockClosures, placeOf } from '../js/closures.js';
let fail = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail++; };
// A square: west node 1 to east node 2 straight (short), or north through 3 and 4 (long).
const lat0 = 32.6, lon0 = -96.45, d = 0.01;
const els = [
  { type: 'node', id: 1, lat: lat0, lon: lon0 }, { type: 'node', id: 2, lat: lat0, lon: lon0 + d },
  { type: 'node', id: 3, lat: lat0 + d, lon: lon0 }, { type: 'node', id: 4, lat: lat0 + d, lon: lon0 + d },
  { type: 'way', id: 10, nodes: [1, 2], tags: { highway: 'primary', name: 'FM 148' } },
  { type: 'way', id: 11, nodes: [1, 3, 4, 2], tags: { highway: 'residential', name: 'CR 241' } },
];
const G = buildGraph(els, { lat: lat0, lon: lon0 + d / 2, R: 5000 });
const cost = () => ({ cost: Float32Array.from(G.time) });
const route = (C) => shortestPath(G, C, 0, (i) => i === 1);
const usesDirect = (p) => p.edges.some(e => G.names[G.way[e]] === 'FM 148');
const C0 = cost(); const p0 = route(C0);
ok(p0 && usesDirect(p0), 'open roads: takes FM 148, the short way');
const C1 = cost();
const n = blockClosures(G, C1, [{ status: 'closed', lat: lat0, lon: lon0 + d / 2 }]);
const p1 = route(C1);
ok(n === 1 && p1 && !usesDirect(p1), 'FM 148 closed at its midpoint: routes around on CR 241');
const C2 = cost();
ok(blockClosures(G, C2, [{ status: 'restricted', lat: lat0, lon: lon0 + d / 2 }, { status: 'closed', lat: null, lon: null }, { status: 'reopened', lat: lat0, lon: lon0 + d / 2 }]) === 0 && usesDirect(route(C2)), 'restricted, reopened and unplaced closures do not block');
ok(placeOf({ road: 'FM 148', limits: 'Cottonwood Creek' }) === 'FM 148 at Cottonwood Creek' && placeOf({ road: 'SH 34', limits: 'between CR 241 and CR 245' }) === 'SH 34 between CR 241 and CR 245', 'place wording');
console.log(fail ? `${fail} FAILED` : 'ALL PASS'); process.exit(fail ? 1 : 0);
