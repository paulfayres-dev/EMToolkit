// Business and Infrastructure (ESF 14): business levels, essential services, lifelines, supply, economic impact and the SBA counts, dashboard.
const mem = new Map();
globalThis.localStorage = { getItem: k => mem.has(k) ? mem.get(k) : null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k), key: i => [...mem.keys()][i] ?? null, get length() { return mem.size; } };
const L = await import('../js/bizlib.js');
const { opsItems, viewFor } = await import('../js/salib.js');
let fail = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail++; };
const t0 = new Date(2026, 11, 9, 12, 0).getTime(), at = (m) => new Date(t0 + m * 60000).toISOString();
const base = { createdAt: at(0), updatedAt: at(0), deletedAt: null };
const incidents = [{ ...base, id: 'real', name: 'Tornado', status: 'active' }, { ...base, id: 'ex', name: 'Drill', status: 'active', exercise: true }];
const B = (id, kind, status, x = {}) => ({ ...base, id, incidentId: 'real', name: id, kind, status, damage: 'none', ...x });

const biz = [B('g1', 'grocery', 'closed'), B('g2', 'grocery', 'open'), B('p1', 'pharmacy', 'limited'), B('f1', 'fuel', 'unknown'), B('r1', 'restaurant', 'closed', { damage: 'major' }), B('r2', 'restaurant', 'closed'), B('o1', 'office', 'open'), B('gone', 'grocery', 'closed', { deletedAt: at(0) })];
ok(L.bizLevel(biz[0]) === 3 && L.bizLevel(biz[2]) === 2 && L.bizLevel(biz[3]) === 1 && L.bizLevel(biz[1]) === 0, 'essential closed 3, limited 2, not checked 1, open 0');
ok(L.bizLevel(biz[4]) === 2 && L.bizLevel(biz[5]) === 1 && L.bizLevel(biz[6]) === 0 && L.bizLevel(biz[7]) === 0, 'other businesses: closed with major damage 2, closed 1; removed 0');
const es = L.essentials(biz);
ok(es.grocery.open === 1 && es.grocery.closed === 1 && es.pharmacy.limited === 1 && es.fuel.unknown === 1 && !es.bank && !es.restaurant, 'essential services by kind, removed and non-essential left out');

const life = [
  { ...base, id: 'w1', incidentId: 'real', sector: 'water', provider: 'City water', status: 'outage', customers: 1200, at: at(0) },
  { ...base, id: 'w2', incidentId: 'real', sector: 'water', provider: 'city water ', status: 'restored', at: at(60) },
  { ...base, id: 'c1', incidentId: 'real', sector: 'cell', provider: 'Carrier A', status: 'outage', at: at(10) },
  { ...base, id: 'i1', incidentId: 'real', sector: 'internet', provider: 'Cable Co', status: 'degraded', at: at(5) },
];
const now = L.lifelinesNow(life);
ok(now.length === 3 && now.find(r => r.sector === 'water').id === 'w2', 'latest report per sector and provider wins, provider names matched loosely');
ok(L.lifeLevel(life[0]) === 4 && L.lifeLevel(life[2]) === 3 && L.lifeLevel(life[3]) === 1 && L.lifeLevel(life[1]) === 0, 'water outage 4, cell outage 3, internet degraded 1, restored 0');

const sup = [{ ...base, id: 's1', incidentId: 'real', commodity: 'fuel', level: 'critical' }, { ...base, id: 's2', incidentId: 'real', commodity: 'ice', level: 'watch' }, { ...base, id: 's3', incidentId: 'real', commodity: 'water', level: 'short', resolvedAt: at(5) }];
ok(L.supplyOpen(sup[0]) && !L.supplyOpen(sup[2]), 'resolved shortages are closed');
ok(L.offerOpen({ status: 'offered' }) && L.offerOpen({ status: 'accepted' }) && !L.offerOpen({ status: 'delivered' }) && !L.offerOpen({ status: 'declined' }), 'offers open until delivered or declined');

const eb = [B('a', 'retail', 'closed', { employees: 10, loss: 100000, uninsuredPct: 50, small: true, econInjury: true }), B('b', 'retail', 'closed', { employees: 5, loss: 20000, uninsuredPct: 40, small: true, econInjury: true }), B('c', 'retail', 'open', { employees: 50, loss: 10000, uninsuredPct: 0, damage: 'minor' }), B('d', 'retail', 'limited', { small: true, econInjury: false, uninsuredPct: 39 })];
const e = L.econ(eb, { homes: 22 });
ok(e.closed === 2 && e.damaged === 1 && e.employees === 15, 'closed, damaged, and employees of closed businesses');
ok(e.loss === 130000 && e.uninsured === 58000, 'losses $130,000, uninsured $58,000');
ok(e.sba40 === 2 && e.physicalMet === false && L.econ(eb, { homes: 23 }).physicalMet === true, 'SBA physical: 40% or more uninsured, 2 businesses + 23 homes = 25 met, 22 not');
ok(e.eidl === 2 && !e.eidlMet && L.econ([...eb, ...[1, 2, 3].map(i => B(`s${i}`, 'retail', 'closed', { small: true, econInjury: true }))]).eidlMet, 'SBA economic injury needs 5 small businesses with injury');

const txt = L.statusText({ incident: incidents[0], biz, life, supply: sup, offers: [{ ...base, status: 'offered' }], homes: 0, now: t0 });
ok(/grocery or food store 1 open, 1 CLOSED/.test(txt) && /Drinking water/.test(txt) === false && /Cell service \(Carrier A\) OUTAGE/.test(txt) && /fuel critical shortage/.test(txt) && /1 open \(1 waiting/.test(txt), 'status text: essential services, outages (water restored), shortages, offers');
ok(!/—/.test(txt), 'no em dashes in the status text');

// dashboard
const exBiz = { ...B('xg', 'grocery', 'closed'), incidentId: 'ex', exercise: true };
const data = { incidents, bizsites: [...biz, exBiz, ...eb.map(b => ({ ...b, id: `e${b.id}` }))], bizlife: [...life, { ...life[2], id: 'xc', incidentId: 'ex', exercise: true }], bizsupply: sup, bizecon: [{ ...base, id: 'h', incidentId: 'real', homes: 23 }] };
const items = opsItems(data, { ops: viewFor(14).ops, now: t0 });
const ess = items.filter(i => i.kind === 'bizess');
ok(ess.length === 2 && ess.find(i => !i.exercise).level === 3 && ess.find(i => i.exercise).exercise, 'essential closed: one per incident, grocery closed is level 3, the drill is marked exercise');
const ll = items.filter(i => i.kind === 'bizlife');
ok(ll.filter(i => !i.exercise).length === 1 && ll.find(i => !i.exercise).title.includes('Carrier A') && ll.some(i => i.exercise), 'lifeline outages per incident (restored water left off)');
ok(items.filter(i => i.kind === 'bizsupply').length === 1, 'only open shortages of short or worse');
ok(items.some(i => i.kind === 'bizsba' && /physical: 25 of 25/.test(i.detail)), 'SBA count reached uses the homes from the damage assessment');
ok(viewFor(14).ops.includes('bizess') && viewFor(5).ops.includes('bizlife'), 'ESF 14 and the whole-EOC view include the business items');

console.log(fail ? `\n${fail} failed` : '\nall passed');
process.exit(fail ? 1 : 0);
