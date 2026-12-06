// Firefighting (ESF 4): unit status by incident (exercise never real), tallies, mutual aid, burn ban, water.
const mem = new Map();
globalThis.localStorage = { getItem: k => mem.has(k) ? mem.get(k) : null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k), key: i => [...mem.keys()][i] ?? null, get length() { return mem.size; } };
const F = await import('../js/firelib.js');
const { opsItems, viewFor } = await import('../js/salib.js');
let fail = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail++; };
const t0 = Date.parse('2026-12-06T15:00:00Z'), at = (m) => new Date(t0 + m * 60000).toISOString();
const base = { createdAt: at(0), updatedAt: at(0), deletedAt: null };
const incidents = [
  { ...base, id: 'real', name: 'Grass fire', status: 'active', exercise: false },
  { ...base, id: 'ex', name: 'Tabletop', status: 'active', exercise: true },
  { ...base, id: 'old', name: 'Old fire', status: 'closed', exercise: false },
];
const depts = [
  { ...base, id: 'd1', name: 'Crandall FD', short: 'CFD', kind: 'combination', units: [{ id: 'e1', name: 'Engine 1', type: 'e1' }, { id: 'b1', name: 'Brush 1', type: 'e6' }, { id: 't1', name: 'Tender 1', type: 'tts', gallons: 3000 }] },
  { ...base, id: 'd2', name: 'Combine VFD', kind: 'volunteer', units: [{ id: 'e2', name: 'Engine 21', type: 'e1' }] },
];
const S = (unitId, status, m, extra = {}) => ({ ...base, id: `${unitId}${m}`, unitId, status, at: at(m), ...extra });

// Exercise records never change real status.
let st = [S('e2', 'committed', 5, { incidentId: 'ex', exercise: true })];
ok(F.unitStatus('e2', st, incidents, null).status === 'available' && F.unitStatus('e2', st, incidents, 'real').status === 'available', 'an exercise commitment does not show in real status or a real incident');
ok(F.unitStatus('e2', st, incidents, 'ex').status === 'committed', 'it shows inside that exercise');
st = [S('e1', 'oos', 1, { reason: 'pump' }), S('e1', 'available', 9, { incidentId: 'ex', exercise: true })];
ok(F.unitStatus('e1', st, incidents, 'ex').status === 'available' && F.unitStatus('e1', st, incidents, null).status === 'oos', 'a real out-of-service engine stays out of service in real status even if the exercise says otherwise');
st = [S('e1', 'oos', 1)];
ok(F.unitStatus('e1', st, incidents, 'ex').status === 'oos', 'a real out-of-service engine shows during an exercise');
st = [S('b1', 'committed', 1, { incidentId: 'old' })];
ok(F.unitStatus('b1', st, incidents, null).status === 'available', 'committed to an incident that has closed reads as available again');
st = [S('b1', 'committed', 1, { incidentId: 'real' }), S('b1', 'mutual', 3, { incidentId: 'real' })];
ok(F.unitStatus('b1', st, incidents, null).status === 'mutual', 'the latest real record wins');

// Tallies and coverage gaps.
st = [S('e2', 'committed', 1, { incidentId: 'real' }), S('b1', 'oos', 2)];
const U = F.unitsWithStatus(depts, st, incidents, null), t = F.tally(U);
ok(t.by.available === 2 && t.by.committed === 1 && t.by.oos === 1 && t.total === 4, 'counts by status');
ok(t.water === 3000 && t.groups.tender.available === 1 && t.groups.brush.available === 0, 'tender water and kinds available');
ok(t.gaps.length === 1 && t.gaps[0].id === 'd2', 'a department with nothing available is a gap');
const tEx = F.tally(F.unitsWithStatus(depts, [...st, S('t1', 'committed', 4, { incidentId: 'ex', exercise: true })], incidents, null));
ok(tEx.water === 3000, 'an exercise does not take a real tender away');

// Mutual aid.
const m = { ...base, id: 'm1', incidentId: 'real', direction: 'out', status: 'onscene', times: { requested: at(0), accepted: at(10), enroute: at(15), onscene: at(75) } };
ok(F.maNext(m) === 'released' && F.maNext({ status: 'home' }) === null, 'next mutual aid step');
ok(Math.abs(F.maHours({ ...m, status: 'home', times: { ...m.times, released: at(255), home: at(315) } }) - 5) < 0.01, 'hours from en route to home');
ok(F.maOpen(m) && !F.maOpen({ ...m, status: 'cancelled' }), 'open until home or cancelled');

// Burn ban.
ok(F.banExpiry('2026-12-06') === '2027-03-06', 'a new order runs 90 days by default');
ok(F.banState({ active: true, ordered: '2026-12-01', expires: '2026-12-31' }, t0).active && F.banState({ active: true, ordered: '2026-12-01', expires: '2026-12-31' }, t0).daysLeft === 26, 'burn ban in effect with days left');
ok(F.banState({ active: true, expires: '2026-12-01' }, t0).expired && !F.banState({ active: false }, t0).active, 'an order past its end date reads as expired, not in effect');
ok(F.kbdiBand(580).label.startsWith('Drought') && F.kbdiBand(650).label.startsWith('Severe') && F.kbdiBand(100).label === 'Moist' && F.kbdiBand('') === null, 'KBDI bands, 575 as the drought threshold');

// Water.
ok(F.waterOpen({ ...base, kind: 'hydrant' }) && !F.waterOpen({ ...base, kind: 'hydrant', resolved: true }), 'water problems open until back in service');

// Status text.
const txt = F.statusText({ incident: incidents[0], units: U, mutual: [m], ban: { active: true, ordered: '2026-12-01', expires: '2027-03-01' }, danger: { rating: 'veryhigh', kbdi: 612, date: '2026-12-06' }, water: [{ ...base, kind: 'hydrant', name: 'Hydrant 2214' }] });
ok(/2 available, 1 committed, 0 on mutual aid out of the county, 1 out of service \(of 4\)/.test(txt) && /No units available: Combine VFD/.test(txt) && /Burn ban in effect until 2027-03-01/.test(txt) && /Very high, KBDI 612/.test(txt) && /hydrant out of service at Hydrant 2214/.test(txt) && !/—/.test(txt), 'status text');

// Situational awareness: gaps from real status only.
const data = { incidents, firedepts: depts, firestatus: st, firemutual: [{ ...base, id: 'mi', incidentId: 'real', direction: 'in', status: 'requested', resource: '2 tenders', agency: 'Forney FD', system: 'local', times: {} }] };
const items = opsItems(data, { ops: viewFor(4).ops });
ok(items.some(i => i.kind === 'firegap' && /Combine VFD/.test(i.title)) && items.some(i => i.kind === 'mutualaid' && /2 tenders/.test(i.title)), 'ESF 4 dashboard: coverage gap and mutual aid waiting');
const exOnly = opsItems({ ...data, firestatus: [S('e2', 'committed', 1, { incidentId: 'ex', exercise: true })] }, { ops: ['firegap'] });
ok(!exOnly.length, 'an exercise commitment never makes a real coverage gap');

console.log(fail ? `${fail} FAILED` : 'ALL PASS');
process.exit(fail ? 1 : 0);
