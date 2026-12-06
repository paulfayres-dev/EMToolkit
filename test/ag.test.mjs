// Agriculture and Natural Resources (ESF 11): pet counts by tag, livestock head, fill, calls, damage totals and the 30% line, dashboard.
const mem = new Map();
globalThis.localStorage = { getItem: k => mem.has(k) ? mem.get(k) : null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k), key: i => [...mem.keys()][i] ?? null, get length() { return mem.size; } };
const L = await import('../js/aglib.js');
const { opsItems, viewFor } = await import('../js/salib.js');
let fail = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail++; };
const t0 = Date.parse('2026-12-06T15:00:00Z'), at = (m) => new Date(t0 + m * 60000).toISOString();
const base = { createdAt: at(0), updatedAt: at(0), deletedAt: null };
const incidents = [{ ...base, id: 'real', name: 'Flood', status: 'active' }, { ...base, id: 'ex', name: 'Drill', status: 'active', exercise: true }];

const pet = { ...base, id: 's1', incidentId: 'real', kind: 'pet', name: 'Crandall High pets', capacity: 5, status: 'open', prefix: 'P1' };
const I = [['P1-001', 'dog', 'in'], ['P1-002', 'cat', 'in'], ['P1-003', 'dog', 'reclaimed'], ['P1-004', 'iguana', 'in'], ['P1-010', 'dog', 'in']].map(([tag, species, status], i) => ({ ...base, id: `i${i}`, incidentId: 'real', siteId: 's1', tag, species, status }));
I.push({ ...base, id: 'gone', siteId: 's1', tag: 'P1-099', species: 'dog', status: 'in', deletedAt: at(1) });
const pc = L.petCounts('s1', I);
ok(pc.total === 4 && pc.by.dog === 2 && pc.by.cat === 1 && pc.by.other === 1 && pc.reclaimed === 1, 'pets in care by species; reclaimed and removed left out');
ok(L.fill(pet, I).pct === 80 && !L.siteTight(pet, I), '4 of 5 is 80%, not tight');
ok(L.siteTight({ ...pet, capacity: 4 }, I) && L.siteTight({ ...pet, capacity: 50, status: 'full' }, I), 'at 90% or more, or marked full, it is tight');
ok(!L.siteTight({ ...pet, capacity: 4, status: 'closed' }, I), 'a closed site is not');
ok(L.nextTag('P1', I) === 'P1-100' && L.nextTag('P2', I) === 'P2-001', 'next tag follows the highest number for the prefix');
const stock = { ...base, id: 's2', incidentId: 'real', kind: 'livestock', name: 'Fairgrounds', capacity: 100, status: 'open', head: { cattle: 60, horse: 32, poultry: -4 } };
ok(L.stockCounts(stock).total === 92 && L.fill(stock).pct === 92 && L.siteTight(stock), 'livestock head counts (never negative) and fill');

ok(L.callOpen({ ...base, status: 'assigned' }) && !L.callOpen({ ...base, status: 'resolved' }), 'open calls');

const D = [
  { ...base, id: 'd1', kind: 'crop', crop: 'Wheat', qty: 800, pct: 40, dollars: 120000 },
  { ...base, id: 'd2', kind: 'crop', crop: 'wheat ', qty: 200, pct: 0, dollars: 0 },
  { ...base, id: 'd3', kind: 'crop', crop: 'Corn', qty: 500, pct: 20, dollars: 50000 },
  { ...base, id: 'd4', kind: 'fence', qty: 3.5, dollars: 35000 },
  { ...base, id: 'd5', kind: 'stock', crop: 'cattle', qty: 14, dollars: 21000 },
  { ...base, id: 'd6', kind: 'crop', crop: 'Cotton', qty: 900, pct: 90, deletedAt: at(1) }];
const T = L.damageTotals(D);
ok(T.dollars === 226000 && T.by.crop.qty === 1500 && T.by.fence.qty === 3.5 && T.by.stock.qty === 14, 'totals by kind and dollars, removed left out');
ok(T.crops[0].name === 'Wheat' && T.crops[0].pct === 32 && T.crops.find(c => c.name === 'Corn').pct === 20, 'crop loss is weighted by acres across reports (wheat 320 of 1,000 acres)');
ok(T.designation.length === 1 && T.designation[0].name === 'Wheat', 'only crops at 30% or more are called out');

const actions = [{ ...base, id: 'a1', incidentId: 'real', kind: 'disease', title: 'HPAI, layer farm', dstatus: 'confirmed', premises: 1 },
  { ...base, id: 'a2', incidentId: 'real', kind: 'disease', title: 'Screwworm check', dstatus: 'ruledout' },
  { ...base, id: 'a3', incidentId: 'real', kind: 'dsnap', title: 'D-SNAP site', where: 'Kaufman Civic Center' }];
ok(actions.filter(L.diseaseLive).length === 1, 'a ruled-out disease report is not live');

const txt = L.statusText({ incident: incidents[0], sites: [pet, stock], intakes: I, calls: [{ ...base, status: 'new' }], damage: D, actions, now: t0 });
ok(/Crandall High pets 4 of 5 animals/.test(txt) && /reclaimed by owners so far: 1/.test(txt) && /Fairgrounds 92 of 100 head \(60 cattle, 32 horses\)/.test(txt) && /Wheat 32%/.test(txt) && /HPAI, layer farm \(confirmed, 1 premises\)/.test(txt) && /D-SNAP site at Kaufman Civic Center/.test(txt), 'status text');
ok(!/—/.test(txt) && !/owner name/i.test(txt), 'no em dashes, no owner names');

const data = { incidents, agsites: [pet, stock, { ...stock, id: 's3', incidentId: 'ex', exercise: true, status: 'full' }], agintake: I, agcalls: [{ ...base, id: 'c1', incidentId: 'real', n: 1, kind: 'loose', status: 'new', location: 'US 175' }], agdamage: D.map(d => ({ ...d, incidentId: 'real' })), agactions: actions };
const items = opsItems(data, { ops: viewFor(11).ops, now: t0 }).filter(i => !i.exercise);
ok(items.some(i => i.kind === 'agcall' && i.level === 3), 'dashboard: livestock loose on a road, waiting');
ok(items.filter(i => i.kind === 'agsite').length === 1 && /Fairgrounds: 92% full/.test(items.find(i => i.kind === 'agsite').title), 'dashboard: the nearly full livestock site');
ok(items.some(i => i.kind === 'agdisease' && i.level === 4) && !items.some(i => /Screwworm/.test(i.title)), 'dashboard: confirmed disease at the top level, ruled out left off');
ok(items.some(i => i.kind === 'agloss' && /Wheat: 32%/.test(i.title)), 'dashboard: crop loss at 30% or more');
if (fail) { console.log(`${fail} FAILED`); process.exit(1); } else console.log('ALL PASS');
