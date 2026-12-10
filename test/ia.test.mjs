// FEMA IA roll-up, assigned structures and overlay import checks: node test/ia.test.mjs
import { iaRollup, iaCSV, DEFAULT_FACTORS, FACTOR_NOTE, cleanFactors, waterBand, isHome, areaAssignments, assessedIds, todoCSV, overlayFromFile, fcBounds } from '../js/ialib.js';
import { makeReview } from '../js/fieldlib.js';
let fail = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail++; };
const near = (a, b) => Math.abs(a - b) < 1e-6;

// The structlib contract, stubbed here so this test does not depend on it.
const stubWithin = (rows) => (ring) => {
  const inside = (x, y) => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [xi, yi] = ring[i], [xj, yj] = ring[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
  return rows.filter(s => inside(s.lon, s.lat));
};

ok(DEFAULT_FACTORS.affected === 0.10 && DEFAULT_FACTORS.minor === 0.25 && DEFAULT_FACTORS.major === 0.50 && DEFAULT_FACTORS.destroyed === 1 && DEFAULT_FACTORS.inaccessible === 0, 'default factors');
ok(/planning assumptions set here, not FEMA figures/.test(FACTOR_NOTE) && !/\u2014/.test(FACTOR_NOTE), 'factor note is plain and says they are local');
const cf = cleanFactors({ minor: '0.3', major: 7, destroyed: -1, affected: 'x' });
ok(cf.minor === 0.3 && cf.major === 1 && cf.destroyed === 0 && cf.affected === 0.10 && cf.inaccessible === 0, 'factors clamped to 0..1, bad values fall back');
ok(waterBand(0) === 'lt6' && waterBand(5.9) === 'lt6' && waterBand(6) === 'w6to18' && waterBand(17.9) === 'w6to18' && waterBand(18) === 'ge18' && waterBand(null) === null && waterBand('') === null, 'water depth bands');
ok(isHome({}) && isHome({ structure: { use: 'mobile_home' } }) && !isHome({ structure: { use: 'commercial' } }), 'homes: home uses or no structure');

const sq = [[-96.50, 32.58], [-96.47, 32.58], [-96.47, 32.61], [-96.50, 32.61]];
const areas = [{ id: 'A', name: 'North', team: 'Team 1', ring: sq }];
const V = (by = 'Pat') => makeReview('validated', { by });
const st = (id, use, value, city = 'Crandall') => ({ id, propId: `P${id}`, address: `${id} Elm St`, city, value, use, yearBuilt: 1990 });
const R = [
  // validated, in area: destroyed uninsured primary owner, $200k
  { id: 'a', type: 'structure', source: 'pda', damage: 'destroyed', status: 'confirmed', lat: 32.59, lon: -96.49, structure: st('1', 'residential', 200000), ia: { tenure: 'own', primary: true, insured: 'no', waterIn: null }, review: V() },
  // validated major, renter, insured, flood 20 in, $100k
  { id: 'b', type: 'flood', source: 'pda', damage: 'major', status: 'unverified', lat: 32.595, lon: -96.48, structure: st('2', 'mobile_home', 100000), ia: { tenure: 'rent', primary: true, insured: 'yes', waterIn: 20 }, review: V() },
  // validated minor, no structure value, 4 in of water, outside area, other city
  { id: 'c', type: 'structure', source: '911', damage: 'minor', status: 'unverified', lat: 32.70, lon: -96.30, ia: { tenure: 'own', primary: false, insured: 'unsure', waterIn: 4 }, review: V() },
  // complete (not validated) affected, $50k
  { id: 'd', type: 'structure', source: 'pda', damage: 'affected', status: 'unverified', lat: 32.59, lon: -96.49, structure: st('3', 'residential', 50000), ia: { primary: true, insured: 'no', waterIn: 10 }, review: makeReview('complete', { by: 'Lee' }) },
  // old report, no review: draft
  { id: 'e', type: 'structure', damage: 'major', status: 'unverified', lat: 32.59, lon: -96.49 },
  // duplicate and false: excluded
  { id: 'f', type: 'structure', damage: 'major', status: 'duplicate', lat: 32.59, lon: -96.49, structure: st('4', 'residential', 1), review: V() },
  { id: 'g', type: 'structure', damage: 'major', status: 'false', lat: 32.59, lon: -96.49, review: V() },
  // commercial: not a home
  { id: 'h', type: 'structure', damage: 'destroyed', status: 'confirmed', lat: 32.59, lon: -96.49, structure: st('5', 'commercial', 900000), review: V() },
  // inaccessible validated, $80k at 0%
  { id: 'i', type: 'structure', source: 'pda', damage: 'inaccessible', status: 'unverified', lat: 32.59, lon: -96.49, structure: st('6', 'residential', 80000), review: V() },
  // exercise report in a real view: never counted
  { id: 'x', type: 'structure', damage: 'destroyed', status: 'confirmed', exercise: true, lat: 32.59, lon: -96.49, structure: st('7', 'residential', 500000), review: V() },
  // not an assessment (hail, no level): ignored
  { id: 'y', type: 'hail', status: 'confirmed', lat: 32.59, lon: -96.49 },
];
const roll = iaRollup(R, { areas });
const v = roll.validated, p = roll.pending;
ok(v.n === 4 && v.byLevel.destroyed === 1 && v.byLevel.major === 1 && v.byLevel.minor === 1 && v.byLevel.inaccessible === 1, `validated: 4 homes by level (got ${v.n})`);
ok(p.n === 2 && p.byLevel.affected === 1 && p.byLevel.major === 1, 'not yet validated shown separately: complete and old draft');
ok(roll.excluded.duplicate === 1 && roll.excluded.false === 1 && roll.excluded.notHome === 1 && roll.excluded.otherMode === 1, 'duplicate, false, non-home and exercise left out');
ok(v.tenure.own === 2 && v.tenure.rent === 1 && v.tenure.unknown === 1, 'tenure counts');
ok(v.primary.primary === 2 && v.primary.secondary === 1 && v.primary.unknown === 1, 'primary vs secondary');
ok(v.insured.no === 1 && v.insured.yes === 1 && v.insured.unsure === 1 && v.insured.unknown === 1, 'insured vs uninsured');
ok(v.uninsuredPrimaryN === 1 && v.uninsuredPrimary.destroyed === 1 && p.uninsuredPrimary.affected === 1, 'uninsured primary homes by level');
ok(v.water.lt6 === 1 && v.water.ge18 === 1 && v.water.w6to18 === 0 && p.water.w6to18 === 1, 'water depth bands');
ok(near(v.loss, 200000 * 1 + 100000 * 0.5 + 80000 * 0) && v.withValue === 3 && v.noValue === 1, `estimated loss from structure values (got ${v.loss})`);
ok(near(p.loss, 50000 * 0.10) && p.noValue === 1, 'pending loss kept apart');
ok(near(v.lossBy.destroyed, 200000) && near(v.lossBy.major, 50000), 'loss by level');
const custom = iaRollup(R, { areas, factors: { major: 0.8 } });
ok(near(custom.validated.loss, 200000 + 80000), 'edited factors change the estimate');
const [A, none] = roll.areas;
ok(A.name === 'North' && A.validated.n === 3 && A.pending.n === 2 && none.name === 'No area' && none.validated.n === 1, 'grouped by assessment area with a No area row');
ok(roll.cities.length === 1 && roll.cities[0].name === 'Crandall' && roll.cities[0].validated.n === 3 && roll.cities[0].pending.n === 1, 'grouped by structure city');
const ex = iaRollup(R, { areas, exercise: true });
ok(ex.validated.n === 1 && ex.validated.loss === 500000 && ex.excluded.otherMode === 9, 'exercise view counts only exercise reports');

const csv = iaCSV(roll, { title: 'Test, May', exercise: true });
const L = csv.split('\r\n');
ok(L[0] === '"EXERCISE: Test, May"' && L[1].startsWith('Group,Name,Review,Homes,Affected') && L[2].startsWith('Total,Declaration totals,Validated,4,') && /250000,3,1$/.test(L[2]), 'IA CSV header and declaration totals');
ok(L[3].startsWith('Total,Not yet validated,Not validated,2,') && L.some(l => l.startsWith('Area,North,Validated,3')) && L.some(l => l.startsWith('City,Crandall,Validated,3')), 'IA CSV pending, area and city rows');
ok(!/Pat|Lee|Elm|callback|\d{3}-\d{4}/i.test(csv) && /not FEMA figures/.test(csv), 'IA CSV has counts and dollars only, no names or addresses, and the factor note');
ok(!/\u2014/.test(csv), 'no em dashes');

// Assigned structures per area
const S = [
  { id: '1', propId: 'P1', address: '1 Elm St', city: 'Crandall', value: 1, use: 'residential', lat: 32.59, lon: -96.49 },
  { id: '3', propId: 'P3', address: '3 Elm St', city: 'Crandall', value: 1, use: 'residential', lat: 32.59, lon: -96.48 },
  { id: '4', propId: 'P4', address: '10 Oak St', city: 'Crandall', value: 1, use: 'mobile_home', lat: 32.60, lon: -96.48 },
  { id: '5', propId: 'P5', address: '2 Main St', city: 'Crandall', value: 1, use: 'commercial', lat: 32.60, lon: -96.49 },
  { id: '9', propId: 'P9', address: '9 Far Rd', city: 'Elsewhere', value: 1, use: 'residential', lat: 32.70, lon: -96.30 },
];
ok([...assessedIds(R)].sort().join(',') === '1,2,3,5,6,7', 'assessed ids skip duplicates');
const asg = areaAssignments(areas, stubWithin(S), R);
ok(asg.length === 1 && asg[0].total === 3 && asg[0].assessed === 2 && asg[0].todo.length === 1 && asg[0].todo[0].address === '10 Oak St', `assessed 2 of 3 homes in North (got ${asg[0].assessed} of ${asg[0].total})`);
const asgAll = areaAssignments(areas, stubWithin(S), R, { uses: ['residential', 'mobile_home', 'multifamily', 'commercial'] });
ok(asgAll[0].total === 4 && asgAll[0].assessed === 3, 'use filter widens the list');
ok(areaAssignments([{ id: 'Z', name: 'bad', ring: [[0, 0]] }], stubWithin(S), R)[0].total === 0, 'area with too few corners has no structures');
const tc = todoCSV(asg, { title: 'To do', useLabel: (u) => u.toUpperCase() }).split('\r\n');
ok(tc[1] === 'Area,Team,Address,City,Use,Property ID,Year built,Lat,Lon' && tc[2].startsWith('North,Team 1,10 Oak St,Crandall,MOBILE_HOME,P4,'), 'not-assessed CSV');

// Overlays
const enc = (s) => new TextEncoder().encode(s);
const gj = { type: 'FeatureCollection', features: [
  { type: 'Feature', properties: { name: 'Flight 1' }, geometry: { type: 'Polygon', coordinates: [[[-96.5, 32.5], [-96.4, 32.5], [-96.4, 32.6], [-96.5, 32.5]]] } },
  { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[-96.5, 32.5], [-96.3, 32.7]] } },
  { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [-96.45, 32.55] } },
  { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [999, 32.55] } },
  { type: 'Feature', properties: {}, geometry: null },
] };
const o = overlayFromFile('footprint.geojson', enc(JSON.stringify(gj)));
ok(o.name === 'footprint' && o.count === 3 && o.fc.features[0].properties.name === 'Flight 1', 'GeoJSON overlay keeps valid points, lines and polygons');
const b = fcBounds(o.fc);
ok(near(b[0][0], -96.5) && near(b[1][1], 32.7), 'overlay bounds');
const kml = '<?xml version="1.0"?><kml><Document><Placemark><name>Zone A</name><Polygon><outerBoundaryIs><LinearRing><coordinates>-96.5,32.5,0 -96.4,32.5,0 -96.4,32.6,0 -96.5,32.5,0</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark></Document></kml>';
const k = overlayFromFile('state_footprint.kml', enc(kml));
ok(k.count === 1 && k.fc.features[0].geometry.type === 'Polygon' && k.fc.features[0].properties.name === 'Zone A', 'KML overlay through the Compare importer');
const { zipSync, unzipSync } = await import('../vendor/fflate.js');
const kz = overlayFromFile('drone.kmz', zipSync({ 'doc.kml': enc(kml) }), unzipSync);
ok(kz.name === 'drone' && kz.count === 1, 'KMZ overlay unzipped with the vendored library');
let threw = ''; try { overlayFromFile('x.geojson', enc('{"type":"FeatureCollection","features":[]}')); } catch (e) { threw = e.message; }
ok(/No shapes found/.test(threw), 'empty file gives a plain message');
threw = ''; try { overlayFromFile('x.shp', enc('junk')); } catch (e) { threw = e.message; }
ok(/\.kml, \.kmz, \.geojson/.test(threw), 'unsupported file type explained');
threw = ''; try { overlayFromFile('x.kmz', new Uint8Array([1, 2])); } catch (e) { threw = e.message; }
ok(/unzip/.test(threw), 'KMZ without the unzip library explained');

console.log(fail ? `${fail} FAILED` : 'ALL PASS');
process.exit(fail ? 1 : 0);
