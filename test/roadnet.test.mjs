// Road network helpers: names, placing by intersection, the road under a
// click, and the automatic detour with its signs.
import { buildGraph } from '../js/evac.js';
import { norm, roadNames, locate, roadAt, planDetour, wayMatches } from '../js/roadnet.js';
let fail = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail++; };
// FM 148 runs east-west through x = 0..4. CR 1, CR 2, CR 3 run north from
// x = 1, 2, 3 to CR 200, which parallels FM 148 one block north.
const lat0 = 32.6, lon0 = -96.45, d = 0.005, els = [];
const id = (x, y) => 100 + y * 10 + x;
for (let x = 0; x <= 4; x++) for (const y of [0, 1]) els.push({ type: 'node', id: id(x, y), lat: lat0 + y * d, lon: lon0 + x * d });
els.push({ type: 'way', id: 1, nodes: [0, 1, 2, 3, 4].map(x => id(x, 0)), tags: { highway: 'secondary', name: 'Farm-to-Market Road 148', ref: 'FM 148' } });
els.push({ type: 'way', id: 2, nodes: [1, 2, 3].map(x => id(x, 1)), tags: { highway: 'residential', name: 'CR 200' } });
for (const x of [1, 2, 3]) els.push({ type: 'way', id: 10 + x, nodes: [id(x, 0), id(x, 1)], tags: { highway: 'residential', name: `CR ${x}` } });
const G = buildGraph(els, { lat: lat0, lon: lon0 + 2 * d, R: 5000 });
const node = (x, y) => G.lats.findIndex((la, i) => Math.abs(la - (lat0 + y * d)) < 1e-9 && Math.abs(G.lons[i] - (lon0 + x * d)) < 1e-9);

ok(norm('Farm-to-Market Road 148') === 'fm 148' && norm('FM-148'.replace('-', ' ')) === 'fm 148' && norm('County Road 241') === 'cr 241', 'names normalize');
ok(wayMatches('Farm-to-Market Road 148 (FM 148)', '148') && !wayMatches('CR 200', '20'), 'a bare number finds its route');
const names = roadNames(G);
ok(names.includes('FM 148') && names.includes('Farm-to-Market Road 148') && names.includes('CR 200'), 'suggestions list route numbers and names');
const L = locate(G, 'fm 148', 'at County Road 2');
ok(L && L.node === node(2, 0) && /FM 148/.test(L.label) && /CR 2/.test(L.label), 'road + cross street places the closure at the intersection');
ok(locate(G, 'FM 148', 'CR 99') === null, 'unknown cross street: not placed');
const R = roadAt(G, lon0 + 2.5 * d, lat0 + 0.0001);
ok(R && R.road === 'FM 148', 'a click beside FM 148 reads FM 148');

// Closed between CR 2 and CR 3, both directions.
const mid = { road: 'FM 148', lat: lat0, lon: lon0 + 2.5 * d };
const D = planDetour(G, mid);
ok(!D.error && D.routes.length === 2, 'both directions: two detour routes');
const eb = D.routes.find(r => r.heading === 'Eastbound');
ok(eb && eb.via.join(',') === 'CR 2,CR 200,CR 3,FM 148' || eb && eb.via.slice(0, 3).join(',') === 'CR 2,CR 200,CR 3', `eastbound goes CR 2, CR 200, CR 3 (${eb?.via})`);
ok(/CR 2/.test(eb.from) && /CR 3/.test(eb.to), 'detour runs from the intersection before to the one after');
const codes = D.signs.map(s => s.code);
ok(codes.filter(c => c === 'R11-2').length === 1 && codes.filter(c => c === 'M4-8a').length === 2 && codes.includes('W20-3') && codes.filter(c => c === 'M4-9').length >= 4, `signs placed (${codes})`);
const adv = D.signs.find(s => s.code === 'W20-3' && /eastbound/.test(s.text));
ok(adv && Math.abs(adv.lon - (lon0 + d)) < 1e-6, 'eastbound advance warning at CR 1, the intersection before the detour');
ok(/CR 200/.test(D.text) && !/take FM 148/.test(D.text), `detour text: ${D.text}`);

// One direction only.
const W = planDetour(G, { ...mid, dir: 'wb' });
ok(W.routes.length === 1 && W.routes[0].heading === 'Westbound' && /CR 3/.test(W.routes[0].from), 'westbound closure: one detour, starting at CR 3');

// Closed right at the FM 148 & CR 2 intersection: stretch CR 1 to CR 3.
const X = planDetour(G, { road: 'FM 148', lat: lat0, lon: lon0 + 2 * d });
ok(!X.error && /CR 1/.test(X.from) && /CR 3/.test(X.to), `at an intersection: detour from CR 1 to CR 3 (${X.error || X.from + ' to ' + X.to})`);

// Another closure on CR 200 leaves no way around.
const N = planDetour(G, mid, [{ id: 'o', status: 'closed', lat: lat0 + d, lon: lon0 + 2.5 * d }]);
ok(!!N.error, 'when the only way around is also closed, it says so');
console.log(fail ? `${fail} FAILED` : 'ALL PASS'); process.exit(fail ? 1 : 0);
