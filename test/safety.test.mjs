// Public Safety (ESF 13): relief clocks, point levels, staffing, re-entry counts, curfew hours, incident counts, officers, dashboard.
const mem = new Map();
globalThis.localStorage = { getItem: k => mem.has(k) ? mem.get(k) : null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k), key: i => [...mem.keys()][i] ?? null, get length() { return mem.size; } };
const L = await import('../js/pslib.js');
const { opsItems, viewFor } = await import('../js/salib.js');
let fail = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail++; };
const t0 = new Date(2026, 11, 9, 23, 0).getTime(), at = (m) => new Date(t0 + m * 60000).toISOString();
const base = { createdAt: at(0), updatedAt: at(0), deletedAt: null };
const incidents = [{ ...base, id: 'real', name: 'Tornado', status: 'active' }, { ...base, id: 'ex', name: 'Drill', status: 'active', exercise: true }];
const P = (id, kind, status, x = {}) => ({ ...base, id, incidentId: 'real', kind, n: 1, name: id, status, ...x });

// relief
const a = P('a', 'tcp', 'staffed', { officers: 2, shiftEnd: at(120) }), b = P('b', 'tcp', 'staffed', { officers: 1, shiftEnd: at(20) }), c = P('c', 'acp', 'staffed', { officers: 2, shiftEnd: at(-15) });
ok(L.reliefIn(a, t0) === 120 && L.reliefState(a, t0) === 'ok', 'relief in two hours is fine');
ok(L.reliefState(b, t0) === 'soon' && L.reliefState(c, t0) === 'overdue' && L.reliefIn(c, t0) === -15, 'relief within 30 minutes is soon, past is overdue');
ok(L.reliefIn(P('p', 'tcp', 'planned', { shiftEnd: at(10) }), t0) == null, 'no relief clock unless staffed');
// levels
ok(L.pointLevel(P('u', 'tcp', 'unstaffed'), t0) === 4 && L.pointLevel(P('u2', 'post', 'unstaffed'), t0) === 3, 'an unstaffed traffic point is the top level, a post one below');
ok(L.pointLevel(c, t0) === 3 && L.pointLevel(b, t0) === 2 && L.pointLevel(a, t0) === 1 && L.pointLevel(P('x', 'tcp', 'closed'), t0) === 0, 'overdue relief 3, soon 2, fine 1, closed 0');
// staffing
const pts = [a, b, c, P('d', 'patrol', 'unstaffed'), P('e', 'post', 'planned'), P('f', 'post', 'staffed', { officers: 1, need: 3 }), P('g', 'tcp', 'closed', { officers: 5 }), P('h', 'tcp', 'staffed', { officers: 9, deletedAt: at(0) })];
const st = L.staffing(pts);
ok(st.need === 2 + 2 + 2 + 2 + 3 && st.have === 2 + 1 + 2 + 1 && st.short === 5, `need ${st.need}, have ${st.have}, short ${st.short}: planned, closed and removed points left out`);
// re-entry
const e = L.entryTotals({ inBy: { resident: 40, utility: 6, contractor: -3 }, turned: 12 });
ok(e.in === 46 && e.turned === 12 && e.by.contractor === 0, 're-entry counts: let in by kind, turned away, no negatives');
// curfew
const cf = { ...base, start: '20:00', end: '06:00' };
const atClock = (h, m = 0) => new Date(2026, 11, 9, h, m).getTime();
ok(L.curfewActive(cf, atClock(23)) && L.curfewActive(cf, atClock(5, 59)) && !L.curfewActive(cf, atClock(6)) && !L.curfewActive(cf, atClock(14)), 'an overnight curfew: in at 23:00 and 05:59, out at 06:00 and 14:00');
ok(L.curfewActive({ ...base, start: '09:00', end: '17:00' }, atClock(12)) && !L.curfewActive({ ...base, start: '09:00', end: '17:00' }, atClock(18)), 'a daytime curfew');
ok(!L.curfewActive({ ...cf, liftedAt: at(-60) }, atClock(23)) && !L.curfewActive({ ...cf, from: at(60) }, t0) && !L.curfewActive({ ...cf, until: at(-60) }, t0), 'lifted, not yet started or ended: not in effect');
// incidents
const sec = [{ ...base, id: 's1', kind: 'looting', count: 3, arrests: 2, at: at(-60) }, { ...base, id: 's2', kind: 'gouging', at: at(-120) }, { ...base, id: 's3', kind: 'looting', count: 2, at: at(-60 * 30) }, { ...base, id: 's4', kind: 'theft', at: at(-10), deletedAt: at(0) }];
const s24 = L.secTotals(sec, { hours: 24, now: t0 }), sall = L.secTotals(sec);
ok(s24.n === 4 && s24.by.looting === 3 && s24.arrests === 2 && sall.n === 6 && sall.by.looting === 5, 'incident counts: 24 hours and since the start, counts per record, removed ones left out');
// officers
const units = [{ ...base, id: 'u1', incidentId: 'real', agency: 'Kaufman County SO', status: 'committed', officers: 12, shift: 'day' }, { ...base, id: 'u2', incidentId: 'real', agency: 'kaufman county so ', status: 'committed', officers: 8, shift: 'night' }, { ...base, id: 'u3', incidentId: 'real', agency: 'Crandall PD', status: 'available', officers: 4, shift: 'both' }, { ...base, id: 'u4', incidentId: 'real', agency: 'DPS', status: 'requested', officers: 10 }, { ...base, id: 'u5', incidentId: 'real', agency: 'Forney PD', status: 'released', officers: 6 }];
const of = L.officers(units);
ok(of.onDuty === 24 && of.requested === 10 && of.agencies === 2 && of.byShift.day === 16 && of.byShift.night === 12, `officers: ${of.onDuty} on duty from ${of.agencies} agencies, day ${of.byShift.day}, night ${of.byShift.night}, ${of.requested} requested`);
// status text
const txt = L.statusText({ incident: incidents[0], points: pts, curfews: [{ ...cf, area: 'City of Crandall', order: 'CJ 2026-04', authority: 'County Judge' }], incidents: sec, units, now: t0 });
ok(/Curfew IN EFFECT NOW: City of Crandall, 20:00 to 06:00 daily, order CJ 2026-04 by County Judge/.test(txt), 'status: the curfew');
ok(/Traffic control points: 2 \(2 staffed\)/.test(txt) && /Access control points: 1 \(1 staffed, 1 past relief\)/.test(txt) && /Patrol zones: 1 \(0 staffed, 1 NEED STAFF\)/.test(txt), 'status: points by kind');
ok(/Officers: 24 on duty from 2 agencies, 10 requested; points and posts need 11, 6 assigned, SHORT 5/.test(txt), 'status: officers against need');
ok(/last 24 hours: 3 looting or burglary, 1 price gouging; 6 since the incident began, 2 arrests/.test(txt), 'status: incidents');
ok(!/—/.test(txt), 'status: no em dashes');

// re-entry permits
const pm = (no, x = {}) => ({ ...base, id: no, incidentId: 'real', number: no, kind: 'resident', zone: 'Zone A north', zoneId: 'a1', address: '412 Elm St', holder: 'Pat Doe', from: at(-60), until: at(60 * 24), issuedBy: 'Lee', ...x });
ok(L.nextNumber([]) === 'RE-0001', 'first permit number is RE-0001');
ok(L.nextNumber([pm('RE-0001'), pm('RE-0007', { deletedAt: at(0) }), { number: 'X-99' }]) === 'RE-0008', 'next number is one past the highest, removed ones included');
ok(L.normPermitNo(' re-12 ') === 'RE-0012' && L.normPermitNo('12') === 'RE-0012' && L.normPermitNo('RE0012') === 'RE-0012' && L.normPermitNo('abc') === 'ABC', 'typed numbers are read the same way');
ok(L.permitStatus(pm('RE-0001'), t0) === 'active', 'a permit inside its dates is active');
ok(L.permitStatus(pm('RE-0002', { until: at(-1) }), t0) === 'expired', 'past its until it is expired');
ok(L.permitStatus(pm('RE-0003', { from: at(30) }), t0) === 'notyet', 'before its from it is not yet valid');
ok(L.permitStatus(pm('RE-0004', { until: at(-1), revokedAt: at(-30) }), t0) === 'revoked', 'revoked wins over expired');
const plist = [pm('RE-0001'), pm('RE-0002', { until: at(-1) }), pm('RE-0003', { revokedAt: at(-5), revokeReason: 'Lost' }), pm('RE-0004', { exercise: true }), pm('RE-0005', { zoneId: 'all', zone: 'All zones' }), pm('RE-0009', { deletedAt: at(-1) })];
const ck = (n, z) => L.checkPermit(plist, n, t0, z);
ok(ck('re-1').result === 'valid' && ck('re-1').ok && ck('re-1').label === 'VALID', 'check: valid');
ok(ck('RE-0002').result === 'expired' && !ck('RE-0002').ok && ck('RE-0002').label === 'EXPIRED', 'check: expired');
ok(ck('3').result === 'revoked' && ck('3').label === 'REVOKED', 'check: revoked');
ok(ck('RE-0042').result === 'notfound' && ck('RE-0042').label === 'NOT FOUND' && ck('9').result === 'notfound', 'check: not found, removed ones too');
ok(ck('4').result === 'valid' && !ck('4').ok && ck('4').label === 'EXERCISE PERMIT', 'check: an exercise permit never passes as real');
ok(ck('1', 'a1').result === 'valid' && ck('1', 'zone a NORTH').result === 'valid' && ck('1', 'b2').result === 'wrongzone' && !ck('1', 'b2').ok, 'check: zone by id or name, wrong zone does not pass');
ok(ck('5', 'b2').result === 'valid', 'check: an all-zones permit passes anywhere');
const csv = L.permitsCsv(plist, { now: t0 });
ok(!/Pat Doe/.test(csv) && !/holder/i.test(csv), 'CSV has no holder name');
ok(csv.split('\r\n').length === 6 && /"RE-0003","Resident","Zone A north","412 Elm St"/.test(csv) && /"Revoked"/.test(csv) && /"Lost"/.test(csv) && /"All zones"/.test(csv), 'CSV rows: removed left out, status, revoke reason, all zones');
ok(!/—/.test(csv), 'CSV: no em dashes');

// dashboard
const data = { incidents, pspoints: [...pts, { ...P('xu', 'tcp', 'unstaffed'), incidentId: 'ex', exercise: true }], pscurfews: [{ ...cf, id: 'cf', incidentId: 'real', area: 'City of Crandall' }], pssec: sec.map(r => ({ ...r, incidentId: 'real' })), psunits: units };
const all = opsItems(data, { ops: viewFor(13).ops, now: t0 }), items = all.filter(i => !i.exercise);
ok(items.some(i => i.kind === 'pscurfew' && /City of Crandall/.test(i.title)), 'dashboard: the curfew in effect');
ok(items.filter(i => i.kind === 'pspoint').length === 2 && items.some(i => i.kind === 'pspoint' && i.level === 3 && /relief overdue/.test(i.title)), 'dashboard: the overdue relief and the unstaffed patrol');
ok(items.some(i => i.kind === 'psshort' && /Short 5/.test(i.title) && /24 on duty, 10 requested/.test(i.detail)), 'dashboard: officers short');
ok(items.some(i => i.kind === 'pssec' && i.level === 3 && /4 security incidents/.test(i.title)), 'dashboard: incidents in 24 hours, looting sets the level');
ok(all.some(i => i.kind === 'pspoint' && i.exercise && i.level === 4), 'dashboard: the exercise point shows only as exercise');
if (fail) { console.log(`${fail} FAILED`); process.exit(1); } else console.log('ALL PASS');
