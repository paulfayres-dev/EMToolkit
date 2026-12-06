// Situational awareness: jurisdiction matching, the Operational Period window, EOC status and the items.
const mem = new Map();
globalThis.localStorage = { getItem: k => mem.has(k) ? mem.get(k) : null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k), key: i => [...mem.keys()][i] ?? null, get length() { return mem.size; } };
const { intersects } = await import('../js/areas.js');
const { inArea } = await import('../js/watcharea.js');
const { anchored, saPeriod, setStatus, current, exerciseStatus, history, LEVELS, LEVEL_ORDER, levelText, levelShort, meansOf } = await import('../js/eocstatus.js');
const { windowed } = await import('../js/hazwatch.js');
const H = await import('../js/hazfeeds.js');
const { opsItems, viewFor, ESF_VIEWS, summaryText, internetItem, hazardItems, HAZ_IDS } = await import('../js/salib.js');
const { HAZ } = await import('../js/hazwatch.js');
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
ok(saPeriod(t, { level: 'increased', a: { opHours: 12, saStart: '07:00' }, incidents: [] }).hours === 24, 'saPeriod: Level III with no incident stays on the steady-state 24 hours');
ok(saPeriod(t, { level: 'escalated', a: { opHours: 12, saStart: '07:00' }, incidents: [] }).hours === 12, 'saPeriod: Level II with no incident uses the agency period length');
ok(saPeriod(t, { level: 'full', a: { opHours: 12, saStart: '07:00' }, incidents: [] }).hours === 12, 'saPeriod: an old "full" record reads as Level I');

// EOC status: logged on open incidents; exercise never changes the real status.
const inc = store.put('incidents', { name: 'Ice storm', status: 'active' }), exi = store.put('incidents', { name: 'Drill', status: 'active', exercise: true });
ok(current().level === 'normal', 'starts at normal operations');
setStatus({ level: 'increased', by: 'J. Smith', position: 'EOC Director', note: 'Ice accumulation overnight' });
ok(current().level === 'increased' && current().by === 'J. Smith', 'set to Level III Increased Readiness');
const lg = store.list('log', l => l.incidentId === inc.id);
ok(lg.length === 1 && lg[0].kind === 'decision' && lg[0].key && /Level III: Increased Readiness \(was Level IV: Normal Conditions\)/.test(lg[0].text) && !lg[0].exercise, 'logged as a key decision on the real incident');
ok(!store.list('log', l => l.incidentId === exi.id).length, 'not on the exercise incident');
setStatus({ level: 'emergency', by: 'Trainer', position: 'Controller', authority: 'Exercise Director', exercise: true });
ok(current().level === 'increased' && exerciseStatus()?.level === 'emergency', 'an exercise activation leaves the real status alone');
ok(store.list('log', l => l.incidentId === exi.id)[0]?.exercise === true && /^EXERCISE: /.test(store.list('log', l => l.incidentId === exi.id)[0].text), 'exercise change logged on the exercise incident, marked');
setStatus({ level: 'normal', by: 'Trainer', exercise: true });
ok(exerciseStatus() === null, 'exercise back to normal clears the exercise banner');
ok(LEVEL_ORDER.map(k => LEVELS[k].roman).join() === 'IV,III,II,I' && levelText('escalated') === 'Level II: Escalated Response' && levelShort('emergency') === 'Level I Emergency Conditions', 'Texas SOC levels: IV Normal Conditions to I Emergency Conditions');
store.put('eocstatus', { level: 'full', at: new Date(Date.now() + 60000).toISOString(), by: 'Old record' });
ok(current().level === 'emergency' && history(1)[0].level === 'emergency', 'records from the three-level scale read on the new one (full is Level I)');
ok(/higher-than-normal level of readiness/.test(meansOf('increased', {})) && meansOf('increased', { socMeans: { increased: 'Our plan says so.' } }) === 'Our plan says so.', 'what a level means: the agency wording wins over the default');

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
ok(viewFor(null).hazards.length === 18, 'the whole EOC view sees every hazard');
ok(['severe', 'tornado', 'tstmwind', 'hail'].every(h => ESF_VIEWS[3].hazards.includes(h)), 'a view that watches severe weather watches all four SPC hazards');
ok(viewFor(4, { 4: { hazards: ['severe', 'fire'], ops: [] } }).hazards.join() === 'severe,tornado,tstmwind,hail,fire', 'a view saved before the split keeps its meaning');
ok(internetItem({ level: 'outage', label: 'Texas' }).level === 3 && internetItem({ level: 'normal' }) === null, 'internet outage is an item; normal is not');
const txt = summaryText({ title: 'SA', area: 'Kaufman County, TX', period: { start: 0, end: 864e5, hours: 24 }, status: 'Level 3', items: all.slice(0, 2), watching: [{ title: 'Heat' }] });
ok(/Operational Period/.test(txt) && /Evacuation: Zone A: Ordered/.test(txt) && !/EXTREME|Extreme/.test(txt) && /Also watching: Heat/.test(txt), 'briefing text');
ok(!/—/.test(txt), 'no em dashes');

// SPC terms: each threat on its own, ranked by SPC's conversion table.
ok(H.probCategory('torn', 10, 1) === 'ENH' && H.probCategory('torn', 5, 0) === 'SLGT' && H.probCategory('torn', 2, 0) === 'MRGL' && H.probCategory('torn', 30, 2) === 'HIGH', 'tornado probabilities convert as SPC does');
ok(H.probCategory('wind', 45, 3) === 'HIGH' && H.probCategory('wind', 15, 0) === 'SLGT' && H.probCategory('wind', 5, 3) === 'SLGT', 'wind: CIG 3 not used at 5%, falls back to the CIG 2 column');
ok(H.probCategory('hail', 60, 2) === 'MDT' && H.probCategory('hail', 30, 1) === 'ENH' && H.probCategory('hail', 1) === null, 'hail probabilities convert as SPC does');
const SV = (lab, g) => ({ properties: { LABEL: lab }, geometry: g });
const big = sq(-97, 32, -95.5, 33.5);
const DD = { alertsHere: [], otlk1: { cat: { features: [SV('SLGT', big)] }, torn: { features: [SV('0.05', big)] }, wind: { features: [SV('0.15', big)] }, hail: { features: [SV('0.30', big), SV('CIG1', big)] } } };
const AA = { lat: 32.6, lon: -96.3, radius: 20, geom: county, label: 'Kaufman County, TX' };
const sv = H.assessSevere(DD, AA), tn = H.assessThreat(DD, AA, 'tornado'), wd = H.assessThreat(DD, AA, 'tstmwind'), hl = H.assessThreat(DD, AA, 'hail');
ok(sv.term === 'Slight Risk (2 of 5)' && sv.level === 2, 'severe thunderstorms badge: the SPC category, ' + sv.term);
ok(tn.term === '5% tornado' && tn.level === 2 && hl.term === '30% large hail, CIG 1' && hl.level === 3 && wd.term === '15% damaging wind', 'each threat badge: its own probability and intensity group');
ok(/SPC's conversion table puts that at Enhanced Risk \(3 of 5\)/.test(hl.lines.join(' ')), 'the hail line says what category the probability stands for');
const warn = { event: 'Severe Thunderstorm Warning', parameters: { maxWindGust: ['70 MPH'], maxHailSize: ['1.75'], thunderstormDamageThreat: ['DESTRUCTIVE'] }, color: '#FFA500' };
warn.hazard = H.alertHazard(warn.event);
ok(H.alertHazards(warn).join() === 'severe,tstmwind,hail' && H.alertTerm(warn) === 'Severe Thunderstorm Warning, destructive damage threat', 'a warning with wind and hail tags bears on both threats');
ok(H.alertTerm({ event: 'Tornado Warning', parameters: { tornadoDamageThreat: ['CATASTROPHIC'] } }) === 'Tornado Emergency' && H.alertHazard('Tornado Warning') === 'tornado' && H.alertHazard('Extreme Wind Warning') === 'tropical', 'tornado wording and hazards as NWS names them');
ok(H.fireCat({ LABEL: 'CRIT', LABEL2: 'Critical' }, 'windrh') === 'CRITICAL' && H.fireCat({ LABEL: 'EXTM', LABEL2: 'Extremely Critical' }, 'windrh') === 'EXTREME' && H.fireCat({ LABEL: 'SDRT', LABEL2: 'Scattered Dry Thunderstorms' }, 'dryt') === 'SCTDRYT' && H.fireCat({ LABEL: 'No Areas' }, 'windrh') === null, 'fire weather outlook categories read in SPC\'s words');
const fr = H.assessFire({ alertsHere: [], fire1: { areas: { features: [{ properties: { cat: 'CRITICAL' }, geometry: big }] } } }, AA);
ok(fr.term === 'Critical' && fr.level === 3 && /SPC Day 1 fire weather outlook: Critical/.test(fr.lines[0]), 'fire weather: SPC Critical area over the county');
// Only hazards that are present, and one item when one product drives several.
const AS = Object.fromEntries(HAZ_IDS.map(id => [id, { level: 0, term: 'None', alerts: [], lines: [] }]));
Object.assign(AS, { severe: { level: 3, term: 'Tornado Watch', alerts: [], lines: ['Tornado Watch 601'] }, tornado: { level: 4, term: 'Tornado Warning', alerts: [], lines: [] }, tstmwind: { level: 2, term: 'Tornado Watch', alerts: [], lines: ['Tornado Watch 601'] }, hail: { level: 2, term: 'Tornado Watch', alerts: [], lines: [] } });
const hi = hazardItems(AS, HAZ_IDS, HAZ);
ok(hi.length === 2 && hi.some(i => i.title === 'Tornadoes') && hi.some(i => i.title === 'Severe thunderstorms, damaging thunderstorm winds and large hail' && i.level === 3 && i.lines.length === 1), 'quiet hazards left out; one watch is one item: ' + hi.map(i => i.title).join(' | '));
ok(hazardItems({ ...AS, severe: { ...AS.severe, level: 0 }, tornado: { ...AS.tornado, level: 0 }, tstmwind: { ...AS.tstmwind, level: 0 }, hail: { ...AS.hail, level: 0 } }, HAZ_IDS, HAZ).length === 0, 'nothing present, nothing listed');

// FAA TFRs: the list joined to the shapes; standing ones are awareness only.
{
  const T = await import('../js/translayers.js');
  const { tfrItems } = await import('../js/salib.js');
  ok(T.tfrEnds('Stadium. Sunday, December 7, 2026 through Monday, December 8, 2026 UTC') === Date.UTC(2026, 11, 8, 23, 59) && T.tfrEnds('no date') === null, 'TFR end date read from the description');
  const list = [
    { notam_id: '6/1111', type: 'HAZARDS', facility: 'ZFW', state: 'TX', description: 'Crandall, TX, Sunday, December 6, 2026 Local', creation_date: '12/05/2026' },
    { notam_id: '6/2222', type: 'SECURITY', facility: 'ZHU', state: 'TX', description: 'Far away, Monday, December 31, 2029 Local', creation_date: '01/01/2026' },
    { notam_id: '6/3333', type: 'VIP', facility: 'ZDC', state: 'DC', description: 'No shape', creation_date: '12/05/2026' },
  ];
  const shapes = { type: 'FeatureCollection', features: [
    { type: 'Feature', properties: { NOTAM_KEY: '6/1111-1-FDC-F' }, geometry: sq(-96.5, 32.6, -96.4, 32.7) },
    { type: 'Feature', properties: { NOTAM_KEY: '6/2222-1-FDC-F' }, geometry: sq(-95.0, 29.5, -94.9, 29.6) },
  ] };
  const ts = T.joinTfrs(list, shapes);
  ok(ts.length === 3 && ts[0].geoms.length === 1 && ts[2].geoms.length === 0 && ts[1].standing && !ts[0].standing, 'TFR list joined to shapes by NOTAM number; long ones marked standing');
  const items = tfrItems(ts, g => intersects(g, county));
  ok(items.length === 1 && items[0].level === 2 && /^TFR: /.test(items[0].term) && /6\/1111/.test(items[0].title), 'only the TFR over the county is an item: ' + items.map(i => i.term).join(', '));
  ok(viewFor(1).ops.includes('tfr') && viewFor(4).ops.includes('tfr') && !viewFor(6).ops.includes('tfr'), 'TFRs in the ESF 1 and ESF 4 views');
}

// Update schedule and the new-warning alarm.
{
  const AW = await import('../js/alertwatch.js');
  const now = Date.parse('2026-12-05T20:00:00Z'), at = (s) => new Date(now - s * 1000).toISOString();
  const src = { alertsState: { ok: true, at: at(58) }, otlk1: { ok: true, at: at(300) }, gauges: { ok: false, at: at(70), err: 'x' }, volcanoes: { ok: true, at: at(1700) } };
  ok(AW.due(src, 'alertsState', now) && !AW.due(src, 'otlk1', now) && AW.due(src, 'gauges', now) && !AW.due(src, 'volcanoes', now) && AW.due(src, 'watches', now), 'tiers: alerts every minute, outlooks every 15, a failed source retried in a minute, never-fetched is due');
  ok(AW.TIERS.alertsState === 60000 && AW.TIERS.watches === 60000 && AW.TIERS.otlk1 === 900000 && AW.TIERS.tfr === 900000, 'NWS alerts and SPC watches every minute; outlooks and TFRs every 15 minutes');
  ok(!AW.freshness({ alertsState: { ok: true, at: at(40) } }, now).stale && /40 s ago/.test(AW.freshness({ alertsState: { ok: true, at: at(40) } }, now).text), 'fresh stamp');
  ok(AW.freshness({ alertsState: { ok: true, at: at(240) } }, now).stale && AW.freshness({ alertsState: { ok: false, at: at(10), err: 'answered 503' } }, now).stale && /Do not read this as no warnings/.test(AW.freshness({ alertsState: { ok: false, at: at(10), err: 'x' } }, now).text), 'stale or failed NWS check is flagged, not read as all clear');
  const al = (id, event, extra = {}) => ({ id, event, parameters: {}, references: [], ...extra });
  let r = AW.newAlerts(null, [al('a', 'Tornado Watch')]);
  ok(!r.fresh.length && r.seen.has('a'), 'first look only records what is there');
  r = AW.newAlerts(r.seen, [al('a', 'Tornado Watch'), al('b', 'Tornado Warning'), al('c', 'Wind Advisory')]);
  ok(r.fresh.length === 1 && r.fresh[0].a.id === 'b' && r.fresh[0].why === 'new', 'a new warning alarms; an advisory does not');
  r = AW.newAlerts(r.seen, [al('a', 'Tornado Watch'), al('b2', 'Tornado Warning', { references: ['b'] })]);
  ok(!r.fresh.length, 'a follow-up statement at the same level does not alarm again');
  r = AW.newAlerts(r.seen, [al('a', 'Tornado Watch'), al('b3', 'Tornado Warning', { references: ['b2'], parameters: { tornadoDamageThreat: ['CATASTROPHIC'] } })]);
  ok(r.fresh.length === 1 && r.fresh[0].why === 'upgraded' && /Upgraded: Tornado Emergency for Kaufman County/.test(AW.alarmLine(r.fresh[0], 'Kaufman County, TX')), 'an upgrade alarms: ' + AW.alarmLine(r.fresh[0], 'Kaufman County, TX'));
  const sv = AW.newAlerts(r.seen, [al('s1', 'Severe Thunderstorm Warning')]);
  const sv2 = AW.newAlerts(sv.seen, [al('s2', 'Severe Thunderstorm Warning', { references: ['s1'], parameters: { thunderstormDamageThreat: ['DESTRUCTIVE'] } })]);
  ok(sv.fresh.length === 1 && sv2.fresh.length === 1 && sv2.fresh[0].why === 'upgraded' && sv2.fresh[0].level === 4, 'severe thunderstorm warning upgraded to a destructive damage threat alarms');
  r = AW.newAlerts(r.seen, [al('a', 'Tornado Watch')]);
  r = AW.newAlerts(r.seen, [al('a', 'Tornado Watch'), al('b3', 'Tornado Warning', { references: ['b2'], parameters: { tornadoDamageThreat: ['CATASTROPHIC'] } })]);
  ok(!r.fresh.length, 'an alert that drops out of one check and comes back is not new');
  AW.saveSeen('Kaufman County, TX', r.seen);
  ok(AW.loadSeen('Kaufman County, TX')?.has('b3') && AW.loadSeen('Dallas County, TX') === null, 'what was seen survives a reload for the same area only');
}

console.log(fail ? `${fail} FAILED` : 'ALL PASS');
process.exit(fail ? 1 : 0);
