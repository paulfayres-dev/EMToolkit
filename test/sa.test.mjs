// Situational awareness: jurisdiction matching, the Operational Period window, EOC status and the items.
const mem = new Map();
globalThis.localStorage = { getItem: k => mem.has(k) ? mem.get(k) : null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k), key: i => [...mem.keys()][i] ?? null, get length() { return mem.size; } };
const { intersects } = await import('../js/areas.js');
const { inArea } = await import('../js/watcharea.js');
const { anchored, saPeriod, setStatus, current, exerciseStatus, LEVELS } = await import('../js/eocstatus.js');
const { windowed } = await import('../js/hazwatch.js');
const H = await import('../js/hazfeeds.js');
const { opsItems, viewFor, ESF_VIEWS, summaryText, internetItem } = await import('../js/salib.js');
const store = await import('../js/store.js');
let fail = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail++; };
const sq = (x0, y0, x1, y1) => ({ type: 'Polygon', coordinates: [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]] });

// Geometry: any part counts.
const county = sq(-96.6, 32.4, -96.0, 32.85);
ok(intersects(sq(-96.1, 32.8, -95.8, 33.0), county), 'a warning over one corner of the county counts');
ok(!intersects(sq(-95.9, 32.4, -95.5, 32.8), county), 'a warning beside the county does not');
ok(intersects(sq(-97, 32, -95, 33), county) && intersects(county, sq(-97, 32, -95, 33)), 'a warning covering the whole county counts (either way round)');
ok(intersects({ type: 'Polygon', coordinates: [[[-96.7, 32.6], [-95.9, 32.6], [-95.9, 32.62], [-96.7, 32.62], [-96.7, 32.6]]] }, county), 'a thin strip crossing the county counts (edges cross, no corner inside)');
ok(intersects({ type: 'Point', coordinates: [-96.3, 32.6] }, county), 'a point inside counts');

// Alerts against a jurisdiction.
const area = { kind: 'county', geom: county, counties: ['48257'], st: 'TX', stfips: '48' };
ok(inArea({ same: ['048257'], ugc: ['TXZ121'] }, area), 'zone or county alert naming the county counts (SAME code)');
ok(!inArea({ same: ['048113'], ugc: ['TXZ119'] }, area), 'an alert for Dallas County alone does not');
ok(inArea({ same: ['048113', '048257'], geometry: sq(-96.2, 32.5, -96.1, 32.6) }, area), 'polygon warning inside the county counts');
ok(!inArea({ same: ['048257'], geometry: sq(-95.9, 32.5, -95.8, 32.6) }, area), 'polygon warning outside the county does not, even if it names it');
const city = { kind: 'city', geom: sq(-96.47, 32.61, -96.43, 32.65), counties: ['48257'], st: 'TX', stfips: '48' };
ok(inArea({ same: ['048257'] }, city), 'city: a county-wide alert for its county counts');
ok(!inArea({ same: ['048257'], geometry: sq(-96.2, 32.5, -96.1, 32.6) }, city), 'city: a polygon warning elsewhere in the county does not');
const state = { kind: 'state', geom: sq(-106, 26, -93, 36), counties: [], st: 'TX', stfips: '48' };
ok(inArea({ same: ['048001'] }, state) && !inArea({ same: ['040109'], ugc: ['OKZ025'] }, state), 'state: any Texas alert counts, Oklahoma does not');

// The Operational Period.
const t = new Date(2026, 11, 5, 14, 30).getTime();
const p = anchored(t, 24, '07:00');
ok(new Date(p.start).getHours() === 7 && new Date(p.start).getDate() === 5 && p.end - p.start === 864e5, 'normal: 24 hours from 07:00 today');
const early = anchored(new Date(2026, 11, 5, 5, 0).getTime(), 24, '07:00');
ok(new Date(early.start).getDate() === 4, 'before 07:00 the period began yesterday');
const tw = anchored(new Date(2026, 11, 5, 20, 0).getTime(), 12, '07:00');
ok(new Date(tw.start).getHours() === 19, 'activated, 12 hours: 19:00 to 07:00');
ok(saPeriod(t, { level: 'normal', a: { saHours: 24, saStart: '07:00' } }).hours === 24, 'saPeriod: normal is 24 hours by default');
ok(saPeriod(t, { level: 'partial', a: { opHours: 12, saStart: '07:00' }, incidents: [] }).hours === 12, 'saPeriod: activated with no incident uses the agency period length');

// EOC status: logged on open incidents; exercise never changes the real status.
const inc = store.put('incidents', { name: 'Ice storm', status: 'active' }), exi = store.put('incidents', { name: 'Drill', status: 'active', exercise: true });
ok(current().level === 'normal', 'starts at normal operations');
setStatus({ level: 'partial', by: 'J. Smith', position: 'EOC Director', note: 'Ice accumulation overnight' });
ok(current().level === 'partial' && current().by === 'J. Smith', 'set to partial activation');
const lg = store.list('log', l => l.incidentId === inc.id);
ok(lg.length === 1 && lg[0].kind === 'decision' && lg[0].key && /Level 2: Enhanced Steady-State \/ Partial Activation/.test(lg[0].text) && !lg[0].exercise, 'logged as a key decision on the real incident');
ok(!store.list('log', l => l.incidentId === exi.id).length, 'not on the exercise incident');
setStatus({ level: 'full', by: 'Trainer', position: 'Controller', authority: 'Exercise Director', exercise: true });
ok(current().level === 'partial' && exerciseStatus()?.level === 'full', 'an exercise activation leaves the real status alone');
ok(store.list('log', l => l.incidentId === exi.id)[0]?.exercise === true && /^EXERCISE: /.test(store.list('log', l => l.incidentId === exi.id)[0].text), 'exercise change logged on the exercise incident, marked');
setStatus({ level: 'normal', by: 'Trainer', exercise: true });
ok(exerciseStatus() === null, 'exercise back to normal clears the exercise banner');
ok(LEVELS.full.n === 1 && LEVELS.normal.n === 3, 'NIMS numbering: 3 normal, 1 full');

// Alerts and outlooks cut to the period.
const D = { alertsHere: [{ event: 'Winter Storm Warning', onset: '2026-12-06T02:00:00Z', expires: '2026-12-06T18:00:00Z' }, { event: 'Wind Advisory', onset: '2026-12-08T02:00:00Z', expires: '2026-12-08T10:00:00Z' }],
  otlk1: { valid: '2026-12-05T12:00:00Z', expires: '2026-12-06T12:00:00Z' }, otlk3: { valid: '2026-12-07T12:00:00Z', expires: '2026-12-08T12:00:00Z' } };
const W = windowed(D, Date.parse('2026-12-05T13:00:00Z'), Date.parse('2026-12-06T13:00:00Z'));
ok(W.alertsHere.length === 1 && W.alertsHere[0].event === 'Winter Storm Warning', 'alerts: only those in effect at some point in the period');
ok(W.otlk1 && W.otlk3 === null, 'SPC days outside the period drop out');

// SPC outlook over an area: the highest category touching any part.
const o = { cat: { features: [{ properties: { LABEL: 'SLGT' }, geometry: sq(-97, 32, -96.5, 33) }, { properties: { LABEL: 'ENH' }, geometry: sq(-96.1, 32.8, -95.5, 33.2) }] } };
ok(H.outlookOver(o, county).cat === 'ENH', 'outlook over the county: Enhanced clips one corner, so Enhanced');
ok(H.outlookAt(o, -96.3, 32.6).cat === null, 'the point in the middle sees neither (why a pin is not enough)');

// Toolkit items and views.
const data = {
  incidents: [inc, { id: 'c', name: 'Closed one', status: 'closed' }],
  areas: [{ incidentId: inc.id, status: 'ordered', action: 'evacuate', name: 'Zone A', geometry: county }, { incidentId: inc.id, status: 'proposed', action: 'evacuate', name: 'Zone B' }],
  closures: [{ incidentId: inc.id, status: 'closed', road: 'FM 148', lat: 32.6, lon: -96.4, evacRoute: true }, { incidentId: 'c', status: 'closed', road: 'SH 34' }],
  commsys: [{ incidentId: inc.id, kind: 'cell', provider: 'AT&T', status: 'down' }, { incidentId: inc.id, kind: 'radio', status: 'up' }],
  debrissites: [{ id: 'd', incidentId: inc.id, name: 'Barn', capacity: 100 }], debrisloads: [{ incidentId: inc.id, siteId: 'd', capacity: 100, pct: 90, type: 'veg' }],
  reports: [{ incidentId: inc.id, type: 'tree', needsResponse: true, lat: 32.6, lon: -96.4 }], requests: [{ incidentId: inc.id, priority: 'urgent', status: 'ordered', kind: 'Generator', n: 4 }],
};
const all = opsItems(data);
ok(all.find(i => i.kind === 'evac')?.level === 4 && !all.some(i => /Zone B/.test(i.title)), 'ordered evacuation is Extreme; proposed areas are not shown');
ok(all.find(i => i.kind === 'closure')?.level === 3 && !all.some(i => /SH 34/.test(i.title)), 'closure on an evacuation route is High; closed incidents drop out');
ok(all.find(i => i.kind === 'comms')?.level === 3 && all.filter(i => i.kind === 'comms').length === 1, 'a system down is High; systems up are not shown');
ok(/90% full/.test(all.find(i => i.kind === 'debris')?.title || ''), 'debris site at 90% is flagged');
ok(all.some(i => i.kind === 'needs') && all.some(i => /RR-4: Generator/.test(i.title)), 'reports needing a response and urgent requests');
const esf2 = opsItems(data, { ops: viewFor(2).ops });
ok(esf2.every(i => ['incident', 'comms', 'internet'].includes(i.kind)), 'ESF 2 sees only incidents and communications');
ok(!ESF_VIEWS[2].hazards.includes('severe') && !ESF_VIEWS[2].hazards.includes('fire'), 'ESF 2 does not see severe storms or fire weather by default');
ok(viewFor(2, { 2: { hazards: ['severe'], ops: ['comms'] } }).hazards[0] === 'severe' && viewFor(2, { 2: { hazards: ['severe'], ops: ['comms'] } }).custom, 'a saved change to a view wins');
ok(viewFor(null).hazards.length === 10, 'the whole EOC view sees every hazard');
ok(internetItem({ level: 'outage', label: 'Texas' }).level === 3 && internetItem({ level: 'normal' }) === null, 'internet outage is an item; normal is not');
const txt = summaryText({ title: 'SA', area: 'Kaufman County, TX', period: { start: 0, end: 864e5, hours: 24 }, status: 'Level 3', items: all.slice(0, 2), watching: [{ title: 'Heat' }] });
ok(/Operational Period/.test(txt) && /EXTREME: Evacuation: Zone A/.test(txt) && /Also watching: Heat/.test(txt), 'briefing text');
ok(!/—/.test(txt), 'no em dashes');
console.log(fail ? `${fail} FAILED` : 'ALL PASS');
process.exit(fail ? 1 : 0);
