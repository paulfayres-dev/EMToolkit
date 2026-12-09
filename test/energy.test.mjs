// Energy (ESF 12): outages over time, facility power and fuel, generator fuel clock, fuel on hand, grid, dashboard.
const mem = new Map();
globalThis.localStorage = { getItem: k => mem.has(k) ? mem.get(k) : null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k), key: i => [...mem.keys()][i] ?? null, get length() { return mem.size; } };
const L = await import('../js/energylib.js');
const { opsItems, viewFor } = await import('../js/salib.js');
let fail = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail++; };
const t0 = Date.parse('2026-12-09T15:00:00Z'), at = (m) => new Date(t0 + m * 60000).toISOString();
const base = { createdAt: at(0), updatedAt: at(0), deletedAt: null };
const incidents = [{ ...base, id: 'real', name: 'Ice storm', status: 'active' }, { ...base, id: 'ex', name: 'Drill', status: 'active', exercise: true }];

const utilities = [{ ...base, id: 'on', name: 'Oncor', served: 20000 }, { ...base, id: 'tv', name: 'TVEC', served: 10000 }, { ...base, id: 'gone', name: 'Old', deletedAt: at(0) }];
const R = (u, m, out, x = {}) => ({ ...base, id: `${u}${m}`, incidentId: 'real', utilityId: u, at: at(m), out, ...x });
const reps = [R('on', -180, 2000), R('tv', -150, 1500), R('on', -120, 6000), R('tv', -60, 3000, { etr: 'Thu 6 pm' }), R('on', -30, 4000), R('on', -10, 3000, { deletedAt: at(-5) })];
const o = L.outageNow(utilities, reps);
ok(o.out === 7000 && o.served === 30000 && o.pct === 23.3, 'customers out now: each utility latest report, removed reports ignored');
ok(o.rows[0].u.name === 'Oncor' && o.rows[1].etr === 'Thu 6 pm', 'rows by size, with the restoration estimate');
const s = L.outageSeries(reps);
ok(s.map(p => p.out).join() === '2000,3500,7500,9000,7000', 'the total over time: ' + s.map(p => p.out).join());
const tr = L.outageTrend(s);
ok(tr.peak.out === 9000 && tr.trend === 'falling' && tr.restoredPct === 22, 'peak, trend and percent restored since the peak');

const F = (k, power, x = {}) => ({ ...base, id: `${k}${power}`, name: `${k} ${power}`, kind: k, power, ...x });
ok(L.facLevel(F('hospital', 'none'), t0) === 4 && L.facLevel(F('telecom', 'none'), t0) === 3, 'no power: life safety is the top level');
ok(L.facLevel(F('water', 'generator', { fuelHours: 20, fuelAt: at(-600) }), t0) === 4, 'a water plant on generator with 10 hours left is the top level');
ok(L.facLevel(F('shelter', 'generator', { fuelHours: 30, fuelAt: at(-600) }), t0) === 3 && L.fuelLeft(30, at(-600), t0) === 20, 'under a day of fuel is above normal');
ok(L.facLevel(F('hospital', 'utility'), t0) === 1, 'on utility power is normal');
const ord = [F('telecom', 'none'), F('shelter', 'none', { priority: 1 }), F('hospital', 'generator')].sort(L.facOrder(t0)).map(f => f.kind);
ok(ord.join() === 'shelter,hospital,telecom', 'a numbered priority first, then life safety rank');

const g = { ...base, id: 'g1', name: 'County gen 3', status: 'running', tank: 100, fuelGal: 100, gph: 8, fueledAt: at(-600) };
ok(L.genHours(g, t0) === 2.5 && L.genLevel(g, t0) === 4, '100 gal at 8 gal/h, 10 h ago: 2.5 h left, the top level');
ok(L.refuelDue({ ...g, fueledAt: at(-60) }, t0) === new Date(t0 + 7.5 * 3600000).toISOString(), 'refuel due with 4 hours still in the tank');
ok(L.genHours({ ...g, status: 'standby' }, t0) === null && L.genLevel({ ...g, status: 'down' }, t0) === 3, 'only a running generator burns; a down one is above normal');
ok(L.dieselPerDay([g, { ...g, id: 'g2', gph: 4 }, { ...g, id: 'g3', fuel: 'propane' }, { ...g, id: 'g4', status: 'returned' }]) === 288, 'diesel a day from running diesel generators');

const fuel = [{ ...base, kind: 'stock', site: 'Barn 2', at: at(-300), diesel: 5000, gasoline: 2000 }, { ...base, kind: 'stock', site: 'barn 2 ', at: at(-30), diesel: 3000, gasoline: 1500 }, { ...base, kind: 'stock', site: 'Barn 4', at: at(-30), diesel: 1000, gasoline: 0 }];
ok(L.fuelOnHand(fuel).by.diesel === 4000 && L.fuelOnHand(fuel).by.gasoline === 1500, 'fuel on hand from the latest report at each site');

const gas = [{ ...base, id: 'x1', incidentId: 'real', kind: 'grid', grid: 'conserve', at: at(-200) }, { ...base, id: 'x2', incidentId: 'real', kind: 'grid', grid: 'eea2', at: at(-20), note: 'Reserves under 1,500 MW' }, { ...base, id: 'x3', incidentId: 'real', kind: 'leak', where: 'FM 148 at CR 241', operator: 'Atmos Energy' }];
ok(L.gridNow(gas).grid === 'eea2', 'the latest grid condition');

const txt = L.statusText({ incident: incidents[0], utilities, reports: reps, facs: [F('hospital', 'none', { name: 'Texas Health Kaufman' }), F('water', 'generator', { name: 'Crandall water plant', fuelHours: 20, fuelAt: at(-600) })], gens: [g], fuel, gas, now: t0 });
ok(/ERCOT grid: Energy Emergency Alert 2 \(Reserves under 1,500 MW\)/.test(txt) && /7,000 \(23.3% of those served\), falling; peak 9,000, 22% restored/.test(txt) && /No power: Texas Health Kaufman/.test(txt) && /Crandall water plant \(10 h\)/.test(txt) && /4,000 gallons diesel/.test(txt) && /gas leak at FM 148/.test(txt), 'status text');
ok(!/—/.test(txt), 'no em dashes');

const data = { incidents, utilities, enoutages: reps, enfacs: [F('hospital', 'none', { incidentId: 'real', name: 'Texas Health Kaufman' }), F('hospital', 'none', { incidentId: 'ex', exercise: true, name: 'Drill hospital' })], engens: [{ ...g, incidentId: 'real' }], engas: gas };
const items = opsItems(data, { ops: viewFor(12).ops, now: t0 }).filter(i => !i.exercise);
ok(items.some(i => i.kind === 'engrid' && i.level === 3 && /Energy Emergency Alert 2/.test(i.title)), 'dashboard: the grid emergency');
ok(items.some(i => i.kind === 'enout' && i.level === 3 && /7,000 customers/.test(i.title)), 'dashboard: customers out, above 10% served');
ok(items.filter(i => i.kind === 'enfac').length === 1 && items.some(i => i.kind === 'engen' && i.level === 4) && items.some(i => i.kind === 'engas'), 'dashboard: facility, generator and the gas leak; the exercise hospital only as exercise');
if (fail) { console.log(`${fail} FAILED`); process.exit(1); } else console.log('ALL PASS');
