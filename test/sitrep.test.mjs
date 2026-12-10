// Situation Report (ESF 5): significant events, Community Lifelines, declarations with the 7-day limit, DSO worksheet, compiled report, STAR tracking, dashboard items.
const mem = new Map();
globalThis.localStorage = { getItem: k => mem.has(k) ? mem.get(k) : null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k), key: i => [...mem.keys()][i] ?? null, get length() { return mem.size; } };
const L = await import('../js/sitreplib.js');
const { opsItems, viewFor } = await import('../js/salib.js');
const store = await import('../js/store.js');
const R = await import('../js/requests.js');
let fail = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail++; };
const t0 = new Date(2026, 11, 9, 15, 0).getTime(), at = (m) => new Date(t0 + m * 60000).toISOString();
const base = { createdAt: at(0), updatedAt: at(0), deletedAt: null };
const incidents = [{ ...base, id: 'real', name: 'Tornado', status: 'active' }, { ...base, id: 'ex', name: 'Drill', status: 'active', exercise: true }];

// significant events
const log = [
  { ...base, id: 'k1', incidentId: 'real', key: true, text: 'Tornado touchdown near FM 148', at: at(-120) },
  { ...base, id: 'k2', incidentId: 'real', key: true, text: 'Shelter opened', at: at(-60), sigStatus: 'approved', sigBy: 'Chief' },
  { ...base, id: 'k3', incidentId: 'real', key: true, text: 'Wrong', at: at(-50), struck: true },
  { ...base, id: 'k4', incidentId: 'real', key: true, text: 'Returned one', at: at(-40), sigStatus: 'returned' },
  { ...base, id: 'n1', incidentId: 'real', text: 'Routine', at: at(-30) },
  { ...base, id: 'r1', incidentId: 'real', kind: 'report', esf: 3, text: 'Public Works (ESF 3) status for Tornado.\nTwo crews on Main St.', at: at(-20), from: 'PW Lead' },
  { ...base, id: 'r2', incidentId: 'real', kind: 'report', esf: 3, text: 'old', at: at(-200) },
  { ...base, id: 'r3', incidentId: 'real', kind: 'report', esf: 12, text: 'Energy fine', at: at(-10) },
];
ok(L.sigOf(log).length === 3, 'key entries are significant events; struck ones are not');
ok(L.sigPending(log).map(x => x.id).join() === 'k1', 'a key entry with no decision is awaiting approval');
ok(L.sigApproved(log, { from: Date.parse(at(-90)), to: t0 }).map(x => x.id).join() === 'k2', 'approved events in the period window');

// lifelines
const items = [{ kind: 'enout', level: 3, title: 'Power out' }, { kind: 'closure', level: 2, title: 'Closed: FM 148' }, { kind: 'bizlife', level: 2, title: 'Drinking water: City of Crandall' }, { kind: 'bizlife', level: 2, title: 'Cellular: carrier' }, { kind: 'incident', level: 2, title: 'x' }];
const ind = L.indicators(items);
ok(ind.energy.suggest === 'unstable' && ind.transport.suggest === 'stabilizing' && ind.health.suggest === 'stable', 'board items suggest a lifeline status by their level');
ok(ind.water.items.length === 1 && ind.comms.items.length === 1, 'lifeline outages split between water and communications');
const ll = L.lifelinesNow([{ ...base, key: 'energy', status: 'unstable', at: at(-60) }, { ...base, key: 'energy', status: 'stabilizing', at: at(-5) }, { ...base, key: 'water', status: 'stable', at: at(-1), deletedAt: at(0) }]);
ok(ll.energy.status === 'stabilizing' && !ll.water, 'the latest status per lifeline; removed records left out');

// declarations
const signed = at(-7 * 24 * 60 + 600); // 10 hours short of seven days ago
const dc = { ...base, id: 'd1', incidentId: 'real', kind: 'county', signedAt: signed, renewals: [] };
ok(L.declActive(dc, t0) && L.hoursLeft(dc, t0) === 10 && L.expiring(dc, t0), 'a local declaration lapses seven days after it was signed; warned inside 24 hours');
const dcR = { ...dc, renewals: [{ at: at(-60), until: at(30 * 24 * 60) }] };
ok(L.declEnds(dcR) === at(30 * 24 * 60) && !L.expiring(dcR, t0), 'renewal by the governing body runs to the date it sets');
ok(!L.declActive({ ...dc, signedAt: at(-8 * 24 * 60) }, t0), 'an unrenewed local declaration past seven days is not in effect');
const gov = { ...base, id: 'g', kind: 'governor', signedAt: at(-60) };
ok(L.declActive(gov, t0) && !L.expiring(gov, t0) && L.declEnds(gov) === null, "the Governor's proclamation has no local seven-day limit here");
ok(!L.declActive({ ...dc, endedAt: at(-1) }, t0), 'an ended declaration is not in effect');

// DSO
const f = L.dsoFigures({
  reports: [{ ...base, damage: 'destroyed', structures: 3, injured: 2 }, { ...base, damage: 'minor', fatalities: 1 }, { ...base, damage: 'major', status: 'duplicate', injured: 9 }],
  pwsites: [{ ...base, cat: 'A', estimate: 50000 }, { ...base, cat: 'C', estimate: 25000 }],
  biz: [{ ...base, damage: 'major', status: 'closed' }, { ...base, status: 'open' }],
  closures: [{ ...base, status: 'closed' }, { ...base, status: 'reopened' }],
  outage: { out: 1200 }, areas: [{ ...base, status: 'ordered', action: 'evacuate', name: 'Zone A' }], sarreqs: [{ ...base }],
});
ok(f.homes.destroyed === 3 && f.homes.minor === 1 && f.homesTotal === 4 && f.injured === 2 && f.fatalities === 1, 'DSO counts homes by damage level and people, leaving duplicates out');
ok(f.pa.total === 75000 && f.pa.by.A === 50000 && f.bizDamaged === 1 && f.roadsClosed === 1 && f.customersOut === 1200, 'DSO public cost by category, businesses, roads, power');
const dso = L.dsoText(f, { incident: incidents[0], county: 'Kaufman County', decls: [dc], now: t0 });
ok(/Kaufman County/.test(dso) && /Category A \$50,000/.test(dso) && /Zone A/.test(dso) && !/—/.test(dso), 'DSO text reads plainly with no em dashes');

// compiled report
const reps = L.esfReports(log, { from: Date.parse(at(-90)), to: t0 });
ok(reps[3].id === 'r1' && reps[12].id === 'r3' && !reps[1], 'latest report per ESF inside the period');
const txt = L.sitrepText({ incident: incidents[0], period: { n: 2, start: at(-90), end: at(630) }, n: 4, eoc: 'Level II', summary: 'Storm passed.', decls: [dc], sig: L.sigApproved(log), lifelines: ll, reports: reps, esfs: [{ n: 1, name: 'Transportation' }, { n: 3, name: 'Public Works' }], requests: { open: 3, urgent: 1, star: 2, starOpen: 1 }, now: t0 });
ok(/SITUATION REPORT #4: Tornado/.test(txt) && /Operational Period 2/.test(txt) && /Energy: Stabilizing/.test(txt) && /Shelter opened/.test(txt), 'report carries number, period, lifelines and approved events');
ok(/ESF 1 Transportation\nNo report this period\./.test(txt) && /Two crews on Main St\./.test(txt) && !/Public Works \(ESF 3\) status/.test(txt), 'ESF sections: missing ones say so; the repeated header line is dropped');
ok(/County disaster declaration/.test(txt) && /2 with the state as STARs, 1 still open/.test(txt), 'declarations in effect and STAR counts');

// situation fields shared with the period and the ICS forms
const txt2 = L.sitrepText({ incident: incidents[0], period: { n: 3, start: at(-60), end: at(600), location: 'North Crandall', size: '6 mi path', evacuated: 120, sheltered: 85, missing: 0, weather: 'Clearing after 2100.', projected: 'Search complete by noon.' }, now: t0 });
ok(/Area: North Crandall\. Size: 6 mi path\./.test(txt2) && /People: 120 evacuated, 85 in temporary shelters, 0 missing\./.test(txt2) && /WEATHER\nClearing/.test(txt2) && /OUTLOOK FOR THE NEXT OPERATIONAL PERIOD\nSearch complete/.test(txt2), 'situation fields from the period go in the report');
const bs = L.boardSuggests([{ ...base, id: 'b1', name: 'Shelters', tplSrc: 'board:shelters', cols: [] }, { ...base, id: 'b2', name: 'Other', cols: [{ k: 'x' }] }], [{ ...base, boardId: 'b1', cells: { occ: 60 } }, { ...base, boardId: 'b1', cells: { occ: 25 } }, { ...base, boardId: 'b2', cells: { occ: 9 } }, { ...base, boardId: 'b1', cells: { occ: 5 }, deletedAt: at(0) }]);
ok(bs.sheltered.v === 85 && bs.sheltered.from === 'Shelters' && !Object.keys(L.boardSuggests([], [])).length, 'shelters board suggests the number in shelters');
ok(L.SIT_FIELDS.every(f => f.forms), 'each situation field names the forms it fills');

// STAR
const rq = store.put('requests', { incidentId: 'real', n: 7, kind: 'Generator', qty: 2, priority: 'urgent', status: 'ordered', source: 'state' });
ok(R.isStar(rq) && !R.starOpen(rq), 'a request ordered from the state is a STAR; open only once tracked');
R.starUpdate(rq.id, { no: '2026-123', status: 'routing', level: 'ddc', by: 'Log Chief' });
let r2 = store.get('requests', rq.id);
ok(r2.star.no === '2026-123' && r2.orderNo === '2026-123' && r2.star.level === 'ddc' && R.starOpen(r2) && r2.star.history.length === 1, 'STAR number, status and level are kept with history');
R.starAction(rq.id, { text: 'TxDOT deliver generators', agency: 'TxDOT', by: 'Log Chief' });
R.starAction(rq.id, { actionId: 'a1', status: 'complete', by: 'Log Chief' });
r2 = store.get('requests', rq.id);
ok(r2.star.actions.length === 1 && r2.star.actions[0].status === 'complete', 'STAR child actions are added and updated');
ok(store.list('log', x => x.incidentId === 'real').length >= 3, 'STAR changes are logged');
ok(/STAR request/.test(R.starText(r2, { incident: incidents[0] })) && /2 x Generator/.test(R.starText(r2)), 'STAR text ready to copy');
R.starUpdate(rq.id, { status: 'notfilled' });
r2 = store.get('requests', rq.id);

// dashboard
const data = {
  incidents, log: [...log, { ...base, id: 'kx', incidentId: 'ex', key: true, text: 'Drill event', at: at(-5), exercise: true }],
  lifelines: [{ ...base, incidentId: 'real', key: 'energy', status: 'unstable', note: '1,200 out', at: at(-5) }],
  declarations: [dc], requests: [r2],
};
const it = opsItems(data, { now: t0 });
const k = (x) => it.filter(i => i.kind === x);
ok(k('sigpend').length === 2 && k('sigpend').find(i => i.exercise), 'significant events awaiting approval per incident; the exercise one is tagged');
ok(k('llunstable').length === 1 && k('llunstable')[0].level === 3 && /1,200 out/.test(k('llunstable')[0].detail), 'an unstable lifeline is on the dashboard');
ok(k('declexp').length === 1 && /10 hours/.test(k('declexp')[0].title), 'a local declaration lapsing within 24 hours is on the dashboard');
ok(k('starnf').length === 1 && /2026-123/.test(k('starnf')[0].title), 'a STAR not filled is on the dashboard');
ok(viewFor(7).ops.includes('starnf') && viewFor(5).ops.includes('sigpend'), 'ESF 7 watches STARs; ESF 5 sees everything');

console.log(fail ? `\n${fail} FAILED` : '\nALL PASS');
process.exit(fail ? 1 : 0);
