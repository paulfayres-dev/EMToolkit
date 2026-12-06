// Search and Rescue (ESF 9): priorities, PAR clocks, outcomes, the search marking, and the dashboard.
const mem = new Map();
globalThis.localStorage = { getItem: k => mem.has(k) ? mem.get(k) : null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k), key: i => [...mem.keys()][i] ?? null, get length() { return mem.size; } };
const L = await import('../js/sarlib.js');
const { opsItems, viewFor } = await import('../js/salib.js');
let fail = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail++; };
const t0 = Date.parse('2026-12-06T15:00:00Z'), at = (m) => new Date(t0 + m * 60000).toISOString();
const base = { createdAt: at(0), updatedAt: at(0), deletedAt: null };
const incidents = [{ ...base, id: 'real', name: 'Flood', status: 'active' }, { ...base, id: 'ex', name: 'SAR drill', status: 'active', exercise: true }];

ok(L.defaultPriority('roof') === 1 && L.defaultPriority('vehicle') === 2 && L.defaultPriority('welfare') === 3, 'a default priority follows the situation');
const reqs = [
  { ...base, id: 'r1', incidentId: 'real', n: 1, priority: 2, status: 'new', at: at(-30), people: 2, situation: 'vehicle', location: 'FM 148' },
  { ...base, id: 'r2', incidentId: 'real', n: 2, priority: 1, status: 'assigned', at: at(-10), people: 3, situation: 'roof', location: '1402 Lakeview Dr', lat: 32.6, lon: -96.4, teamId: 't1' },
  { ...base, id: 'r3', incidentId: 'real', n: 3, priority: 1, status: 'resolved', at: at(-60), resolvedAt: at(-20), people: 4, rescued: 3, assisted: 1, situation: 'water' },
  { ...base, id: 'r4', incidentId: 'real', n: 4, priority: 1, status: 'new', at: at(-5), people: 1, situation: 'water', deletedAt: at(-1) },
  { ...base, id: 'r5', incidentId: 'ex', n: 1, priority: 1, status: 'new', at: at(-5), people: 9, situation: 'collapse', exercise: true },
];
const open = reqs.filter(L.reqOpen).filter(r => r.incidentId === 'real').sort(L.reqOrder);
ok(open.map(r => r.id).join() === 'r2,r1', 'open requests: priority 1 first, removed and resolved left out');
ok(L.waited(reqs[0], t0) === 30 && L.waited(reqs[2], t0) === 40, 'waiting time runs to now, or stops when resolved');
const T = L.totals({ reqs: reqs.filter(r => r.incidentId === 'real') });
ok(T.waiting === 1 && T.assigned === 1 && T.people === 5 && T.rescued === 3 && T.assisted === 1 && T.resolved === 1, 'totals count waiting, assigned, people and outcomes');

const fr = L.fromReport({ id: 'f9', type: 'water_rescue', trapped: 2, location: 'Hwy 175 at Kings Creek', lat: 32.5, lon: -96.3, narrative: 'Car in water', observedAt: at(-3) });
ok(fr.situation === 'water' && fr.priority === 1 && fr.people === 2 && fr.fromReport === 'f9' && fr.at === at(-3), 'a water rescue field report becomes a P1 request with its people and time');
ok(L.fromReport({ id: 'f8', type: 'injury', injured: 1 }).situation === 'medical', 'an injury report becomes a medical request');

const team = { ...base, id: 't1', incidentId: 'real', name: 'TX-TF1 Water 3', status: 'assigned', assignedAt: at(-70) };
ok(L.parAge(team, t0) === 70 && L.parOverdue(team, t0), 'an assigned team with no PAR for 70 minutes is overdue');
ok(!L.parOverdue({ ...team, lastPar: at(-15) }, t0), 'a PAR 15 minutes ago resets the clock');
ok(!L.parOverdue({ ...team, parMin: 90 }, t0), 'a team can be given a longer PAR interval');
ok(L.parAge({ ...team, status: 'staged' }, t0) === null, 'a staged team has no PAR clock');

const x = L.xCode({ team: 'TF1', at: '2026-12-06T09:05:00', hazards: 'Gas', live: 2, dead: 0, result: 'live' });
ok(x.left === 'TF1' && x.top === '12/06 0905' && x.right === 'Gas' && x.bottom === '2L-0D', 'the search marking reads team, date and time, hazards, live and dead');
ok(L.xCode({ result: 'nosearch' }).bottom === 'Not entered' && L.xCode({}).right === 'None', 'unsafe structures read Not entered; no hazards reads None');

const txt = L.statusText({ incident: incidents[0], reqs: reqs.filter(r => r.incidentId === 'real'), teams: [team], sectors: [{ ...base, id: 's1', coverage: 'hasty' }, { ...base, id: 's2' }], structs: [{ ...base, id: 'x1', live: 1 }], now: t0 });
ok(/1 waiting/.test(txt) && /Life threat now: 1402 Lakeview Dr/.test(txt) && /3 rescued/.test(txt) && /PAR overdue: TX-TF1 Water 3 \(70 min\)/.test(txt) && /1 not searched, 1 hasty search \(of 2\)/.test(txt), 'status text names the waiting, P1s, outcomes, overdue PAR and coverage');
ok(!/—/.test(txt), 'no em dashes in the status text');

const data = { incidents, sarreqs: reqs, sarteams: [team, { ...team, id: 't2', incidentId: 'ex', exercise: true, name: 'Drill team' }] };
const items = opsItems(data, { ops: viewFor(9).ops, now: t0 });
const sr = items.filter(i => i.kind === 'sarreq' && !i.exercise), sp = items.filter(i => i.kind === 'sarpar' && !i.exercise);
ok(items.filter(i => i.exercise).every(i => /EXERCISE|drill/i.test(i.incident) || i.exercise), 'exercise items are tagged as exercise');
ok(viewFor(9).ops.includes('sarreq') && viewFor(9).ops.includes('sarpar'), 'the ESF 9 view watches rescue requests and PAR');
ok(sr.length === 2 && sr.find(i => /R2/.test(i.title)).level === 4 && sr.find(i => /R1/.test(i.title)).level === 3, 'open rescue requests show at their priority level');
ok(sp.length === 1 && sp[0].level === 3, 'an overdue PAR is above normal');
if (fail) { console.log(`${fail} FAILED`); process.exit(1); } else console.log('ALL PASS');
