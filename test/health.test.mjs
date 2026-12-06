// Public Health and Medical (ESF 8): hospital status by incident, beds, MCI counts, facilities, counts only.
const mem = new Map();
globalThis.localStorage = { getItem: k => mem.has(k) ? mem.get(k) : null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k), key: i => [...mem.keys()][i] ?? null, get length() { return mem.size; } };
const L = await import('../js/healthlib.js');
const { opsItems, viewFor } = await import('../js/salib.js');
let fail = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail++; };
const t0 = Date.parse('2026-12-06T15:00:00Z'), at = (m) => new Date(t0 + m * 60000).toISOString();
const base = { createdAt: at(0), updatedAt: at(0), deletedAt: null };
const incidents = [{ ...base, id: 'real', name: 'Tornado', status: 'active' }, { ...base, id: 'ex', name: 'MCI drill', status: 'active', exercise: true }];
const hospitals = [{ ...base, id: 'h1', name: 'Kaufman Hospital', lat: 32.59, lon: -96.31 }, { ...base, id: 'h2', name: 'Forney ER' }, { ...base, id: 'h3', name: 'Terrell Regional' }];
const R = (id, m, x) => ({ ...base, id: `${id}${m}`, hospitalId: id, at: at(m), ...x });
let rep = [R('h1', 0, { status: 'open', power: 'utility', beds: { ed: 4, icu: 2, medsurg: 10 }, role: 'esf8', by: 'ESF 8' }),
  R('h1', 30, { status: 'diversion', power: 'generator', beds: { ed: 0, icu: 1, medsurg: 6 }, role: 'liaison', by: 'K. Liaison', incidentId: 'real' }),
  R('h2', 10, { status: 'closed', power: 'none', beds: { ed: 5 }, incidentId: 'ex', exercise: true }),
  R('h3', -400, { status: 'open', beds: { medsurg: 20, peds: 2 } })];
let H = L.hospitalsWithStatus(hospitals, rep, incidents, null, t0 + 40 * 60000);
ok(H[0].status === 'diversion' && H[0].rec.role === 'liaison', 'the latest report wins, from the ESF 8 desk or a liaison');
ok(H[1].status === 'unknown', 'an exercise report never changes real hospital status');
ok(L.hospitalsWithStatus(hospitals, rep, incidents, 'ex', t0)[1].status === 'closed', 'it shows inside that exercise');
ok(H[2].stale && !H[0].stale, `a report over ${L.STALE_H} hours old is stale`);
const t = L.hospTally(H);
ok(t.beds.medsurg === 26 && t.beds.icu === 1 && t.beds.peds === 2 && t.generator === 1 && t.by.diversion === 1, 'beds add up across reporting hospitals; generator counted');
const Hx = L.hospitalsWithStatus(hospitals, rep, incidents, 'ex', t0 + 40 * 60000);
ok(L.hospTally(Hx).beds.ed === 0, 'a closed hospital\'s beds are not counted');

// MCI
const scene = { ...base, id: 's1', incidentId: 'real', name: 'FM 148 bus crash', counts: { red: 3, yellow: 5, green: 12, black: 1 } };
const tx = [{ ...base, id: 't1', sceneId: 's1', triage: 'red', count: 2, dest: 'Kaufman Hospital', at: at(5) }, { ...base, id: 't2', sceneId: 's1', triage: 'green', count: 12, dest: 'Forney ER', at: at(9) }, { ...base, id: 't3', sceneId: 's1', triage: 'red', count: 1, dest: 'Parkland', at: at(10), deletedAt: at(11) }];
const m = L.sceneSummary(scene, tx);
ok(m.total === 21 && m.movedN === 14 && m.left.red === 1 && m.left.yellow === 5 && m.leftN === 6, 'still at the scene = counted minus transported; expectant and dead never "left"');
ok(L.arrivals(tx)['Kaufman Hospital'].red === 2 && !L.arrivals(tx).Parkland, 'patients by hospital; a deleted transport does not count');
ok(L.sceneSummary({ ...scene, counts: { red: 1 } }, tx).over.includes('red'), 'more transported than counted is flagged');

// Facilities
const facs = [{ ...base, id: 'f1', name: 'Crandall Nursing', kind: 'nursing' }, { ...base, id: 'f2', name: 'Kaufman Dialysis', kind: 'dialysis' }, { ...base, id: 'f3', name: 'Oak Assisted', kind: 'assisted' }];
const fr = [{ ...base, id: 'r1', facId: 'f1', status: 'sip', power: 'none', residents: 60, at: at(1) }, { ...base, id: 'r2', facId: 'f2', status: 'evacuating', power: 'generator', at: at(2), incidentId: 'real' }];
const F = L.facsWithStatus(facs, fr, incidents, null);
ok(F.filter(L.mfConcern).map(f => f.id).join() === 'f1,f2' && F[2].status === 'unknown', 'sheltering without power and evacuating need attention; unchecked shows');
ok(L.pdTotal([{ ...base, count: 120 }, { ...base, count: '35' }, { ...base, count: 9, deletedAt: at(1) }]) === 155, 'power-dependent counts add up');

// Public health
const ph = [{ ...base, id: 'p1', incidentId: 'real', kind: 'boil', title: 'Crandall boil water notice', startedAt: at(0), endedAt: null }, { ...base, id: 'p2', incidentId: 'real', kind: 'cooling', startedAt: at(0), endedAt: at(60) }];
ok(L.phOpen(ph[0]) && !L.phOpen(ph[1]), 'an ended action is not in effect');
ok(L.fatalityNow([{ ...base, at: at(1), confirmed: 1 }, { ...base, at: at(9), confirmed: 3 }]).confirmed === 3, 'the latest fatality update');

// Dashboard
const data = { incidents, hospitals, hospstatus: rep, medfacs: facs, medfacstatus: fr, mciscenes: [scene], mcitransports: tx, phactions: ph };
const items = opsItems(data, { ops: viewFor(8).ops, now: t0 + 40 * 60000 });
ok(items.some(i => i.kind === 'hospdiv' && /Kaufman Hospital: on diversion, on generator/.test(i.title)), 'ESF 8 view: hospital on diversion');
ok(!items.some(i => i.kind === 'hospdiv' && /Forney/.test(i.title)), 'the exercise closure is not on the real board');
ok(items.find(i => i.kind === 'mci')?.level === 4, 'patients still at a scene with an Immediate waiting rank highest');
ok(items.filter(i => i.kind === 'medfac').length === 2 && items.some(i => i.kind === 'boil'), 'facilities of concern and the boil water notice show');

const st = L.statusText({ incident: incidents[0], hospitals: H, scenes: [scene], transports: tx, facs: F, pd: [{ ...base, area: '75114', count: 120 }], actions: ph, fatal: { confirmed: 2, identified: 1, morgueCap: 8, morgueUsed: 2 }, now: t0 });
ok(/1 on diversion/.test(st) && /6 still at the scene/.test(st) && /Crandall boil water notice/.test(st) && /Fatalities confirmed: 2, 1 identified/.test(st) && !st.includes('—'), 'status text reads plainly');
console.log(fail ? `${fail} FAILED` : 'ALL PASS');
process.exit(fail ? 1 : 0);
