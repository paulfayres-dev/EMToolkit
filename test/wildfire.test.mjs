// Wildland Fire: formulas against the old app's own logic, the red flag rule,
// the response plan engine, escaping of feed text, exposure counts, and the
// old-data migration (mapping and running twice).
const mem = new Map();
globalThis.localStorage = { getItem: k => mem.has(k) ? mem.get(k) : null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k), key: i => [...mem.keys()][i] ?? null, get length() { return mem.size; } };
const L = await import('../js/firewxlib.js');
const T = await import('../js/txcounties.js');
const M = await import('../js/wfmsmigrate.js');
const store = await import('../js/store.js');
let fail = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail++; };
const near = (a, b, e = 1e-9) => Math.abs(a - b) <= e;

// ── the old app's functions, copied verbatim from wildland/index.html lines 1049 to 1059 ──
function fdfmCalc(T,RH){let m;if(RH<10)m=0.03229+0.281073*RH-0.000578*RH*T;
else if(RH<=50)m=2.22749+0.160107*RH-0.01478*T;
else m=21.0606+0.005565*RH*RH-0.00035*RH*T-0.483199*RH;
return Math.max(1,Math.min(30,m));}
function ffwiCalc(T,RH,W){const m=fdfmCalc(T,RH),d=m/30,
e=1-2*d+1.5*d*d-0.5*d*d*d;return Math.max(0,Math.min(100,e*Math.sqrt(1+W*W)/0.3002));}
function pigCalc(f,T){let p=110-7.5*f;if(T>=100)p+=10;else if(T>=90)p+=5;
return Math.round(Math.max(10,Math.min(100,p)));}
function score(T,RH,W,G,K,DR){const f=ffwiCalc(T,RH,W),
ws=Math.min(100,Math.max(W,G*0.75)/40*100),ks=K/800*100,db=Math.min(10,DR*0.5);
return Math.min(100,0.35*f+0.25*ks+0.2*ws+0.2*(100-RH)+db);}

let n = 0, bad = 0;
for (const t of [30, 55, 80, 89, 90, 99, 100, 110, 115]) for (const rh of [3, 5, 9.9, 10, 25, 50, 50.5, 70, 90]) for (const w of [0, 5, 15, 20, 30, 45]) {
  n++;
  if (!near(L.fdfmCalc(t, rh), fdfmCalc(t, rh))) bad++;
  if (!near(L.ffwiCalc(t, rh, w), ffwiCalc(t, rh, w))) bad++;
  if (L.pigCalc(L.fdfmCalc(t, rh), t) !== pigCalc(fdfmCalc(t, rh), t)) bad++;
  for (const [g, k, dr] of [[0, 0, 0], [24, 520, 12], [60, 800, 45], [10, 575, 3]]) if (!near(L.scoreCalc(t, rh, w, g, k, dr), score(t, rh, w, g, k, dr))) bad++;
}
ok(bad === 0, `fdfm, FFWI, probability of ignition and severity match the old app on ${n} weather cases x 4 KBDI/rain sets`);
// Old default state (line 1207): 97 F, RH 28, wind 15, gust 24, KBDI 520, 12 days.
ok(near(L.fdfmCalc(97, 28), 2.22749 + 0.160107 * 28 - 0.01478 * 97), 'fuel moisture at 97 °F, RH 28% uses the 10 to 50% branch');
ok(L.pigCalc(L.fdfmCalc(97, 28), 97) === 75, 'probability of ignition at 97 °F, RH 28% is 75% (110 - 7.5 x 5.277, +5 for 90 °F and up)');
ok(near(L.scoreCalc(97, 28, 15, 24, 520, 12), score(97, 28, 15, 24, 520, 12)) && Math.round(L.scoreCalc(97, 28, 15, 24, 520, 12)) === 58 && L.postureOf(58, false).n === 'High Readiness', 'the old default case scores 58 (High Readiness)');
ok(L.postureOf(29.9, false).l === 1 && L.postureOf(30, false).l === 2 && L.postureOf(50, false).l === 3 && L.postureOf(70, false).l === 4 && L.postureOf(10, true).l === 4, 'posture thresholds 30 / 50 / 70, and red flag forces posture 4');
ok(L.fdfmCalc(110, 3) === 1 && near(L.fdfmCalc(30, 100), 27.3407, 1e-4), 'fuel moisture is clamped at 1; the RH over 50% branch');

// ── local red flag check (plan page 2 North Texas criteria; one rule everywhere) ──
const rf = [[30, 20, 'met'], [30.1, 20, 'near'], [30, 19.9, 'near'], [35, 15, 'near'], [35.1, 25, null], [35, 14, null], [10, 40, 'met'], [36, 14, null], [25, 20, 'met']];
ok(rf.every(([r, w, e]) => L.redFlagCriteria(r, w) === e), 'red flag check: met at RH 30% or less and wind 20 mph or more; approaching at RH 35% or less and wind 15 mph or more');
ok(L.redFlagCriteria(28, 10) === null, 'approaching does not count gusts (the old chart did; the badge did not)');
ok(L.redFlagCriteria(25, 25, 18) === 'near' && L.redFlagCriteria(25, 15, 22) === 'met' && L.redFlagCriteria(25, 22, null) === 'met', 'the 20-ft wind is used when present, else the surface wind');
const hm = L.hourMetrics({ T: 90, RH: 20, W: 25, K: 0, DR: 0, W20: 18 });
ok(hm.rf === 'near' && hm.rfWind === 18 && hm.rfWindSrc === '20-ft' && L.hourMetrics({ T: 90, RH: 20, W: 25, K: 0, DR: 0 }).rfWindSrc === 'surface', 'hour metrics say which wind the check used');

// ── response plan engine: raise the NFDRS LEVEL one, then map (plan page 2) ──
const P = L.KAUFMAN_PLAN, CN = (r) => r.cat.n;
const cases = [
  [0, false, 'Routine Operations', 0, false, false], [1, false, 'Routine Operations', 1, false, false],
  [2, false, 'Increased Awareness', 2, false, false], [3, false, 'Proactive Response', 3, false, false],
  [4, false, 'Enhanced Response', 4, false, false],
  [0, true, 'Routine Operations', 1, false, true], [1, true, 'Increased Awareness', 2, false, true],
  [2, true, 'Proactive Response', 3, false, false], [3, true, 'Enhanced Response', 4, false, false],
  [4, true, 'Enhanced Response', 4, true, false]];
for (const [i, b, name, lvl, extra, note] of cases) {
  const r = L.responseOf(P, i, b);
  ok(CN(r) === name && r.level === lvl && (r.extra.length > 0) === extra && !!r.note === note && (!note || /page 2/.test(r.note)) && r.assumed === undefined,
    `${L.NFDRS.levels[i]}${b ? ' + Red Flag' : ''}: ${name}${extra ? ' plus the Red Flag row' : ''}${note ? ', with a page 2 note' : ''}`);
}
ok(P.categories[0].acts.length === 0 && P.categories[0].note === 'The plan lists no added actions at this level.' && L.planActions(L.responseOf(P, 1, false)).length === 0, 'Routine Operations lists no plan actions; the note is not plan text');
ok(P.circumstances.map(c => c.label).join('|') === "Fireworks|Special events|Domestic terrorism|National Wildland Fire Preparedness Level|Other|Other: county burn ban in effect" && /not named in the plan/.test(P.circumstances[5].hint), 'circumstances match the plan list; burn ban only as an Other suggestion');
ok(P.source === 'Kaufman County Wildland Fire Response Plan (DRAFT copy provided by the county)' && /NFDRS/.test(P.trigger) && /Energy Release Component/.test(P.trigger), 'plan source cited; NFDRS (ERC and BI) is the trigger');
ok(L.responseOf(L.KAUFMAN_PLAN, null, true) === null, 'no category until the fire danger level is set');
const acts = L.planActions(L.responseOf(L.KAUFMAN_PLAN, 4, true), '1 pm', '7 pm');
ok(acts[0] === 'Staff two brush trucks and one engine/tender from 1 pm to 7 pm.' && acts.includes('Staff all tenders and brush trucks from 1 pm to 7 pm.') && acts.length === 9, 'Extreme with a raise lists the plan actions with the staffing window filled in, plus the top extra');
ok(L.bumpReasons({ rfOverride: null, rfAuto: true, circ: { drought: true } }).join('|') === 'NWS Red Flag Warning in effect|Other: county burn ban in effect', 'reasons: NWS Red Flag and listed circumstances');
ok(L.bumpReasons({ rfOverride: false, rfAuto: true }).length === 0, 'Red Flag set to No by hand overrides the NWS warning');
ok(L.validatePlan(L.KAUFMAN_PLAN).length === 0 && L.validatePlan({ name: 'x', region: 'us-tx', dangerSystem: 'nfdrs', categories: [{ n: 'a', acts: [] }], dangerToCategory: [0, 0, 1] }).length === 2, 'plan check: the Kaufman plan passes; a short mapping to a missing category fails');

// ── escaping of feed text ──
const evil = L.fireOf({ attributes: { IncidentName: '<img src=x onerror=alert(1)>', POOState: 'US-TX', POOCounty: '<b>Kaufman</b>', DailyAcres: 120, PercentContained: '"><script>', IncidentTypeCategory: 'WF', UniqueFireIdentifier: 'x"y' }, geometry: { x: -96.3, y: 32.6 } });
const html = L.fireListHTML([evil]);
ok(!/<img|<b>|<script/i.test(html) && html.includes('&lt;img src=x onerror=alert(1)&gt;') && html.includes('&lt;b&gt;Kaufman&lt;/b&gt;') && html.includes('data-fire="x&quot;y"'), 'a fire named <img onerror> is escaped in the rendered list (old line 3242 was not)');
ok(L.fireOf({ attributes: { IncidentName: 'Rx', IncidentTypeCategory: 'RX' } }) === null, 'prescribed burns are left out of the fire list');
ok(evil.lat === 32.6 && evil.lon === -96.3 && evil.acres === 120, 'fire location and acres read from the feed');

// ── KBDI parsing and the county table ──
ok(JSON.stringify(L.kbdiFromAttrs({ NAME: 'Kaufman', KBDI_MEAN: 604.6, KBDI_MAX: 650, KBDI_MIN: 512, DATE: Date.UTC(2026, 11, 9) })) === JSON.stringify({ name: 'Kaufman', mean: 605, max: 650, min: 512, date: '2026-12-09' }), 'KBDI fields read by scanning names (mean, max, min, date)');
ok(L.kbdiFromAttrs({ NAME: 'X', KBDI_MEAN: 900 }) === null, 'a KBDI value outside 0 to 800 is not used');
ok(JSON.stringify(L.kbdiFromTable('ANDERSON 300 400 200\nKAUFMAN  610 702 455\n', 'Kaufman')) === JSON.stringify({ name: 'Kaufman', mean: 610, max: 702, min: 455 }), 'KBDI text table: county line gives mean, max, min');
ok(T.TX_COUNTIES.length === 254 && T.county('kaufman county').name === 'Kaufman', '254 Texas counties; names match in any case');
const as = T.areaSet('Kaufman');
ok(as.includes('Dallas') && as.includes('Collin') && !as.includes('Kaufman') && as.length > 10, `area set is 2 counties deep without the center (${as.length} counties)`);

// ── NWS helpers, windows, trend, changes ──
ok(L.durHours('PT3H') === 3 && L.durHours('P1DT6H') === 30 && L.durHours('P1D') === 24 && L.durHours('') === 1, 'ISO durations expand to hours');
const sm = L.seriesMap({ values: [{ validTime: '2026-12-10T18:00:00+00:00/PT2H', value: 10 }] }, v => v * 2);
ok(sm.get('2026-12-10T18') === 20 && sm.get('2026-12-10T19') === 20 && sm.size === 2, 'gridpoint series expand hour by hour');
const hrs = L.hoursFromPeriods([{ startTime: '2026-12-10T12:00:00-06:00', temperature: 80, relativeHumidity: { value: 20 }, windSpeed: '15 to 25 mph', windDirection: 'S' }, { startTime: '2026-12-10T13:00:00-06:00', temperature: 'x' }]);
ok(hrs.length === 1 && hrs[0].W === 25, 'hourly periods read; wind text takes the larger number; bad rows skipped');
const t0 = Date.parse('2026-12-10T12:00:00Z'), H = (i, RH, W, D = 'S') => ({ t: new Date(t0 + i * 3600000), RH, W, D, T: 80 });
const sp = L.spansOf([H(0, 30, 5), H(1, 18, 5), H(2, 15, 5), H(3, 40, 5)], h => h.RH < 20);
ok(sp.length === 1 && +sp[0].start === t0 + 3600000 && +sp[0].end === t0 + 3 * 3600000, 'critical window spans');
const shf = L.shiftsOf([H(0, 30, 5, 'S'), H(1, 30, 5, 'W'), H(2, 30, 5, 'N'), H(6, 30, 5, 'NNE'), H(7, 30, 5, 'SE')]);
ok(shf.length === 2 && shf[0].from === 'S' && shf[0].to === 'N' && shf[1].from === 'NNE' && shf[1].to === 'SE', 'wind shifts of 60 degrees or more; shifts within 2 hours merged');
ok(L.trendVerdict([40, 40], [50, 52]).verdict === 'DETERIORATING' && L.trendVerdict([], [50, 40]).verdict === 'IMPROVING' && L.trendVerdict([], [50]).verdict === 'INSUFFICIENT DATA' && L.trendVerdict([40], [44]).verdict === 'HOLDING STEADY', 'trend verdict (more than 5 points either way)');
const a = L.hourMetrics({ T: 85, RH: 35, W: 10, G: 14, K: 500, DR: 5 }), b = L.hourMetrics({ T: 92, RH: 22, W: 22, G: 30, K: 500, DR: 5 });
const ch = L.changes(a, b);
ok(ch.some(c => c.kind === 'posture' && c.log && c.up) && ch.some(c => c.kind === 'redflag' && c.log) && ch.some(c => c.kind === 'numbers' && !c.log), 'what changed: posture up and red flag start can be logged; number changes cannot');
ok(L.changes(b, b).length === 1, 'no change: only the numbers line');

// ── exposure ──
const geom = L.circlePoly(32.6, -96.3, 1);
const off = (mi) => -96.3 + mi / (69 * Math.cos(32.6 * Math.PI / 180));
const facs = [
  { id: 'a', name: 'In School', cat: 'school', critical: true, lat: 32.6, lon: -96.3 },
  { id: 'b', name: 'Near Hospital', cat: 'hospital', critical: true, lat: 32.6, lon: off(1.5) },
  { id: 'c', name: 'Mid Plant', cat: 'water', critical: true, lat: 32.6, lon: off(3.5) },
  { id: 'd', name: 'Far Station', cat: 'fire', critical: true, lat: 32.6, lon: off(5.8) },
  { id: 'e', name: 'Out Tower', cat: 'telecom', critical: true, lat: 32.6, lon: off(7) },
  { id: 'f', name: 'Plain Church', cat: 'assembly', critical: false, lat: 32.6, lon: -96.3 },
];
const structs = [
  { id: 1, lat: 32.6, lon: -96.3, use: 'residential', value: 200000 }, { id: 2, lat: 32.601, lon: -96.301, use: 'residential', value: 150000 },
  { id: 3, lat: 32.599, lon: -96.299, use: 'commercial', value: 1000000 }, { id: 4, lat: 32.6, lon: off(2), use: 'residential', value: 99 },
];
const x = L.exposure(geom, { facilities: facs, structures: structs });
ok(x.bands.map(b => b.items.map(i => i.f.id).join('')).join('|') === 'a|b|c|d', 'critical facilities by band: inside, within 1, 3 and 5 miles of the edge; past 5 miles and non-critical left out');
ok(x.structures.count === 3 && x.structures.byUse.residential === 2 && x.structures.byUse.commercial === 1 && x.structures.value === 1350000, 'structures inside counted by use with total improvement value');
ok(L.exposure(geom, { facilities: facs, criticalOnly: false }).bands[0].items.length === 2 && L.exposure(geom, { facilities: facs }).structures === null, 'all facilities when critical only is off; no structure count without an inventory');
ok(/planning estimate/.test(L.NO_SPREAD_NOTE), 'the exposure note says the spread area is a planning estimate');
// Any GeoJSON polygon works (the spread ellipse will come in as a Feature).
const ell = { type: 'Feature', properties: { kind: 'spread' }, geometry: { type: 'Polygon', coordinates: [geom.coordinates[0].slice(0, -1)] } };
const xf = L.exposure(ell, { facilities: facs, structures: structs });
ok(xf.bands.map(b => b.items.map(i => i.f.id).join('')).join('|') === 'a|b|c|d' && xf.structures.count === 3, 'a Feature with an open ring gives the same exposure as the Polygon');
const far = L.circlePoly(32.6, off(10), 0.1);
const xm = L.exposure({ type: 'FeatureCollection', features: [{ type: 'Feature', geometry: geom }, { type: 'Feature', geometry: far }, { type: 'Feature', geometry: { type: 'Point', coordinates: [0, 0] } }] }, { facilities: facs, structures: structs });
ok(xm.geom.type === 'MultiPolygon' && xm.geom.coordinates.length === 2 && xm.structures.count === 3 && xm.bands[0].items.length === 1, 'a FeatureCollection becomes a MultiPolygon; points ignored');
const hole = L.circlePoly(32.6, -96.3, 0.03).coordinates[0];
ok(L.exposure({ type: 'Polygon', coordinates: [geom.coordinates[0], hole] }, { structures: structs }).structures.count === 2, 'structures in a hole are not counted');
ok(L.exposure({ type: 'MultiPolygon', coordinates: [geom.coordinates, geom.coordinates] }, { structures: structs }).structures.count === 3, 'overlapping polygons count each structure once');
let threw = false; try { L.exposure({ type: 'Point', coordinates: [0, 0] }); } catch { threw = true; }
ok(threw && L.areaGeometry(null) === null, 'no polygon: exposure throws a plain message');
ok(L.windFromDeg('SW') === 225 && L.windFromDeg(370) === 10 && L.windFromDeg('calm') === null && Math.abs(20 * L.WIND_10M_TO_20FT - 17.39) < 0.01, 'wind direction to degrees; 10 m wind to 20 ft');

// ── migration ──
const assets = [
  { id: 'a1', unit: 'Brush 21', radioId: 'B21', kind: 'brush', nimsType: '6', station: 'Station 2', status: 'in', aid: 'available', tankGal: '300', pumpGpm: '150', drive: '4x4', seats: '2', year: '2019', makeModel: 'F-550', notes: 'skid unit', exercise: false, maintenance: [{ id: 'm1', date: '2026-03-01', type: 'Pump test', note: 'passed', byName: 'J. Smith', loggedAt: '2026-03-01T15:00:00Z' }] },
  { id: 'a2', unit: 'Tender 2', kind: 'tender', nimsType: '1', station: 'Station 2', status: 'out', aid: '', tankGal: '3000', pumpGpm: '', maintenance: [] },
  { id: 'a3', unit: 'Engine 1', kind: 'engine', nimsType: '1', station: '', status: 'assigned', aid: 'request', maintenance: [] },
  { id: 'a4', unit: 'Drill Brush', kind: 'brush', exercise: true, maintenance: [] },
  { id: 'a5', unit: 'Dozer 1', kind: 'dozer', nimsType: '2', status: 'reserve', aid: 'no', maintenance: [] },
];
const r1 = M.assetToResource(assets[0]);
ok(r1.kind === 'apparatus' && r1.category === 'engine' && r1.type === 'Type 6' && r1.name === 'Brush 21' && r1.qty === 1 && r1.station === 'Station 2' && r1.status === 'in_service' && r1.availability === 'available' && r1.notes === 'skid unit', 'apparatus mapping: brush to Engine Type 6, unit to name, status and mutual aid');
ok(JSON.stringify(r1.details) === JSON.stringify({ wfms_id: 'a1', exercise: false, radio_id: 'B21', gallons: 300, pump_gpm: 150, drive: '4x4', seats: 2, year: 2019, make_model: 'F-550', wfms_kind: 'brush', wfms_nims_type: '6' }), 'apparatus details: radio, gallons, pump, drive, seats, year, make and model, old id (numbers as numbers)');
const r2 = M.assetToResource(assets[1]), r3 = M.assetToResource(assets[2]), r5 = M.assetToResource(assets[4]);
ok(r2.category === 'tender' && r2.type === '' && r2.status === 'out_of_service' && r2.availability === 'local' && r3.status === 'committed' && r3.availability === 'limited' && r3.type === 'Type 1' && r5.type === 'Type 2' && r5.status === 'reserve' && r5.availability === 'unavailable', 'tender type left blank; out, assigned, reserve and request, no, blank mapped');
const rep = M.maintToRepair(assets[0].maintenance[0], 'R1');
ok(rep.resource_id === 'R1' && rep.problem === 'Pump test' && rep.status === 'done' && rep.done_at === '2026-03-01T12:00:00.000Z' && rep.cost === null && rep.out_of_service === false && rep.notes.startsWith('passed Logged by J. Smith.'), 'maintenance entry to a done Equipment repair');

mem.set('wfms.assets.v1', JSON.stringify(assets));
const before = mem.get('wfms.assets.v1');
// Local path (not signed in): the Firefighting roster.
const m1 = await M.migrateWfmsApparatus();
const depts = store.list('firedepts');
ok(m1.target === 'firefighting' && m1.added === 4 && m1.exercise === 1 && depts.length === 2, `not signed in: 4 units to the Firefighting roster in 2 departments, exercise unit left out (${m1.text})`);
const st2 = depts.find(d => d.name === 'Station 2');
ok(st2 && st2.units.length === 2 && st2.units[0].id === 'wfms-a1' && st2.units[0].type === 'e6' && st2.units[0].gallons === 300 && st2.units[1].type === 'tts' && st2.units[0].wfms.maintenance.length === 1, 'roster units keep the old fields and the maintenance log');
ok(m1.waiting === 1 && /waits for sign-in/.test(m1.text), 'maintenance waits for sign-in to go to Equipment repairs');
const m2 = await M.migrateWfmsApparatus();
ok(m2.added === 0 && m2.skipped === 4 && store.list('firedepts').reduce((s, d) => s + d.units.length, 0) === 4, 'running it again adds nothing');
ok(mem.get('wfms.assets.v1') === before, 'the old key is read only');

// Server path (signed-in editor): a fake cloud.
const db = { resources: [{ id: 'old', agency_id: 'AG', kind: 'apparatus', details: { fromFireUnit: 'wfms-a3' } }], repairs: [] };
let seq = 0;
const q = (rows) => { const o = { rows, eq: (k, v) => q(rows.filter(r => r[k] === v)), is: (k, v) => q(rows.filter(r => (r[k] ?? null) === v)) }; return o; };
const cloud = { agencyId: 'AG', select: async (t, build) => build(q(db[t])).rows, insert: async (t, row) => { const r = { id: `${t}${++seq}`, ...row }; db[t].push(r); return r; } };
const c1 = await M.migrateWfmsApparatus({ cloud });
ok(c1.target === 'inventory' && c1.added === 3 && c1.skipped === 1 && db.resources.length === 4 && db.resources.every(r => r.agency_id === 'AG'), 'signed in: 3 new resources; the unit already brought in from the Firefighting page is skipped');
ok(c1.repairs === 1 && db.repairs.length === 1 && db.repairs[0].resource_id === db.resources.find(r => r.details?.wfms_id === 'a1').id && db.repairs[0].agency_id === 'AG', 'its maintenance entry goes to Equipment repairs on the new resource');
ok(c1.check.some(s => /Tender 2/.test(s)), 'the tender is flagged to pick Support or Tactical');
const c2 = await M.migrateWfmsApparatus({ cloud });
ok(c2.added === 0 && c2.repairs === 0 && c2.repairsSkipped === 1 && db.resources.length === 4 && db.repairs.length === 1, 'running it again on the server adds nothing');

// Settings and plans.
const custom = { ...L.KAUFMAN_PLAN, id: 'custom-1', name: 'Our plan' };
mem.set('fwat.responsePlan.v2', JSON.stringify({ region: 'us-tx', planId: 'custom-1', county: 'Rockwall', nfdrs: 3, circ: { fireworks: true }, staffStart: '11 am', staffEnd: '7 pm', rfOverride: true, customPlans: { 'custom-1': custom, bad: { name: 'Broken' } } }));
mem.set('wfms.profile.v1', JSON.stringify({ name: 'Pat Doe', agency: 'Kaufman OEM' }));
const s1 = M.migrateWfmsSettings();
const wl = store.settings().wildland, pl = store.list('wfplans');
ok(wl.county === 'Rockwall' && wl.staffStart === '11 am' && wl.staffEnd === '7 pm' && wl.rfOverride === true && wl.circ.fireworks === true && pl.length === 1 && wl.planId === pl[0].id && pl[0].name === 'Our plan' && pl[0].legacy.id === 'custom-1', 'settings from the older fwat key: county, staffing, red flag, circumstances; custom plan to wfplans with the plan picked');
ok(s1.invalid.length === 1 && /Broken/.test(s1.invalid[0]) && s1.staleLevel && store.settings().operator === 'Pat Doe' && wl.nfdrs === undefined, 'invalid plan listed, not dropped silently; old name set as "You are"; the daily danger level not carried over');
store.saveSettings({ wildland: { ...store.settings().wildland, county: 'Dallas' } });
const s2 = M.migrateWfmsSettings();
ok(s2.plans === 0 && s2.plansSkipped === 1 && store.list('wfplans').length === 1 && store.settings().wildland.county === 'Dallas' && !s2.text.includes('county'), 'running it again changes nothing and never overwrites a later choice');

console.log(fail ? `\n${fail} FAILED` : '\nAll wildfire tests passed.');
process.exit(fail ? 1 : 0);
