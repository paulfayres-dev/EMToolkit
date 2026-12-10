// Field-report analysis checks: node test/field.test.mjs
import { damageAreas, duplicates, lsrText, parseReportsCSV, reportsCSV, pointInRing, areaFor, damageRollup, rollupCSV, isDamageReport, closeRing,
  DAMAGE, DAMAGE_W, REVIEW, reviewState, isAssessment, makeReview, wantsStructure, pickStructure, cleanIA, CSV_COLS, reportsGeoJSON } from '../js/fieldlib.js';
import { toUSNG, parseUSNG } from '../js/usng.js';
let fail = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail++; };

// A synthetic tornado path: 12 damage reports along a SW->NE line, 6 km, timed 2 minutes apart.
const t0 = Date.parse('2026-05-20T21:00:00Z');
const path = [];
for (let i = 0; i < 12; i++) {
  const f = i / 11;
  path.push({ id: 'p' + i, type: i % 3 ? 'structure' : 'trees', status: 'unverified', damage: 'major',
    lat: 32.58 + f * 0.038 + (i % 2 ? 0.0015 : -0.0015), lon: -96.50 + f * 0.045, observedAt: new Date(t0 + i * 120000).toISOString() });
}
const noise = [{ id: 'n1', type: 'hail', lat: 32.70, lon: -96.30, observedAt: new Date(t0).toISOString(), status: 'unverified' }];
const A = damageAreas([...path, ...noise]);
ok(A.length === 1 && A[0].n === 12, `one damage area of 12 reports (got ${A.length}, ${A[0]?.n})`);
const tr = A[0]?.track;
ok(tr && tr.dirKnown, 'track found with known direction');
ok(tr && tr.heading > 30 && tr.heading < 60, `heading NE (got ${tr?.heading.toFixed(0)}°)`);
ok(tr && tr.length > 5000 && tr.length < 7000, `length about 6 km (got ${(tr?.length / 1000).toFixed(2)} km)`);
ok(tr && tr.speed > 4 && tr.speed < 5.5, `forward speed 6.2 km in 22 min (got ${(tr?.speed * 2.237).toFixed(0)} mph)`);
ok(A[0].polygon.length > 4, 'outline polygon built');

// Reverse the times: direction should flip.
const rev = path.map((r, i) => ({ ...r, observedAt: new Date(t0 + (11 - i) * 120000).toISOString() }));
const B = damageAreas(rev)[0].track;
ok(B.heading > 210 && B.heading < 240, `reversed times give SW heading (got ${B.heading.toFixed(0)}°)`);

// Duplicates
const d = duplicates({ id: 'x', type: 'trees', lat: path[0].lat + 0.001, lon: path[0].lon, observedAt: path[0].observedAt }, path);
ok(d.length >= 1 && d[0].r.id === 'p0', 'nearby same-group report flagged as possible duplicate');
ok(duplicates({ id: 'y', type: 'hail', lat: path[0].lat, lon: path[0].lon, observedAt: path[0].observedAt }, path).length === 0, 'different group not flagged');

// LSR text
const lsr = lsrText([{ ...path[0], seq: 1, location: 'Crandall', narrative: 'Roof off home', magnitude: null, source: 'ham' }, { id: 'h', seq: 2, type: 'hail', magnitude: 1.75, magKind: 'measured', lat: 32.6, lon: -96.45, observedAt: path[0].observedAt, status: 'confirmed', source: 'skywarn', location: 'Crandall' }], { county: 'Kaufman', state: 'TX' });
ok(/TSTM WND DMG/.test(lsr) && /M1.75 INCH/.test(lsr) && /AMATEUR RADIO/.test(lsr) && /32.60N 96.45W/.test(lsr), 'LSR text has event, magnitude, source, lat/lon');

// CSV round trip
const csv = reportsCSV([{ ...path[0], seq: 1, narrative: 'Roof, "partial"', source: '911' }], toUSNG);
const back = parseReportsCSV(csv);
ok(back.length === 1 && Math.abs(back[0].lat - path[0].lat) < 1e-5 && back[0].narrative === 'Roof, "partial"', 'CSV export parses back');
ok(parseReportsCSV('Call Type,Address,Lat,Lon,Notes\nTREE DOWN ON ROAD,100 Main St,32.6,-96.4,blocking lanes')[0].type === 'trees', 'CAD call type guessed');

// USNG
const u = toUSNG(38.8895, -77.0352);
ok(u.startsWith('18S UJ 2348') && u.includes(' 0648'), `USNG for Washington Monument (got ${u})`);
const p = parseUSNG(u);
ok(Math.abs(p.lat - 38.8895) < 2e-5 && Math.abs(p.lon + 77.0352) < 2e-5, 'USNG round trip within 2 m');
ok(parseUSNG('hello') === null, 'non-USNG text rejected');

// Assessment areas and the damage roll-up
{
  const sq = [[-96.50, 32.58], [-96.47, 32.58], [-96.47, 32.61], [-96.50, 32.61]];
  const notch = [[0, 0], [4, 0], [4, 4], [2, 1], [0, 4]];   // concave: a V cut into the top
  ok(pointInRing(-96.49, 32.59, sq) && !pointInRing(-96.45, 32.59, sq), 'point in square area, point outside');
  ok(pointInRing(1, 0.5, notch) && !pointInRing(2, 3, notch) && pointInRing(3.5, 3, notch), 'concave area: inside the arms, outside the notch');
  ok(!pointInRing(0, 0, [[0, 0], [1, 1]]), 'fewer than three corners is not an area');
  ok(closeRing(sq).length === 5 && closeRing(closeRing(sq)).length === 5, 'ring closed once');
  const areas = [{ id: 'A', name: 'North', team: 'Team 1', ring: sq }, { id: 'B', name: 'East', team: 'Team 2', ring: [[-96.47, 32.58], [-96.44, 32.58], [-96.44, 32.61], [-96.47, 32.61]] }];
  const R = [
    { id: 'r1', type: 'structure', damage: 'major', lat: 32.59, lon: -96.49, status: 'confirmed', injured: 2 },
    { id: 'r2', type: 'structure', damage: 'destroyed', lat: 32.595, lon: -96.485, status: 'unverified', trapped: 1 },
    { id: 'r3', type: 'structure', damage: 'minor', lat: 32.59, lon: -96.45, status: 'unverified' },
    { id: 'r4', type: 'structure', damage: 'affected', lat: 32.70, lon: -96.30, status: 'unverified' },
    { id: 'r5', type: 'structure', damage: 'major', lat: 32.59, lon: -96.49, status: 'duplicate' },
    { id: 'r6', type: 'hail', lat: 32.59, lon: -96.49, status: 'unverified' },
    { id: 'r7', type: 'trees', lat: 32.59, lon: -96.455, status: 'unverified' },
  ];
  ok(areaFor(R[0], areas)?.id === 'A' && areaFor(R[2], areas)?.id === 'B' && areaFor(R[3], areas) === null && areaFor({ lat: null }, areas) === null, 'each report finds its area');
  ok(isDamageReport(R[0]) && !isDamageReport(R[4]) && !isDamageReport(R[5]) && isDamageReport(R[6]), 'duplicates and hail stay out of the roll-up; trees count');
  const roll = damageRollup(R, areas);
  const [a, b, none] = roll.rows;
  ok(a.n.major === 1 && a.n.destroyed === 1 && a.total === 2 && a.injured === 2 && a.trapped === 1, `area North: 1 major, 1 destroyed (got ${JSON.stringify(a.n)})`);
  ok(b.n.minor === 1 && b.n[''] === 1 && b.total === 2, 'area East: 1 minor and 1 not assessed (trees)');
  ok(none?.name === 'No area' && none.n.affected === 1 && roll.total.total === 5, 'No area row and total of 5');
  ok(damageRollup(R.slice(0, 1), areas).rows.length === 2, 'no "No area" row when every report is in an area');
  const c = rollupCSV(roll, { title: 'Test, May 20', exercise: true }).split('\r\n');
  ok(c[0] === '"EXERCISE: Test, May 20"' && c[1].startsWith('Area,Team,Affected,Minor,Major,Destroyed,Inaccessible,Not assessed,Total,Validated,Not yet validated') && c[2].startsWith('North,Team 1,0,0,1,1,0,0,2,0,2,2,1,0') && /^Total,/.test(c.at(-2)), 'roll-up CSV with exercise title, rows and total');
  // Inaccessible level and validated counts in the roll-up.
  const R2 = [...R, { id: 'r8', type: 'structure', damage: 'inaccessible', lat: 32.59, lon: -96.49, status: 'unverified', review: makeReview('validated', { by: 'Pat' }) },
    { id: 'r9', type: 'structure', damage: 'major', lat: 32.59, lon: -96.49, status: 'unverified', review: { state: 'validated' } }];
  const roll2 = damageRollup(R2, areas);
  ok(roll2.rows[0].n.inaccessible === 1 && roll2.rows[0].validated === 2 && roll2.total.validated === 2 && roll2.total.total === 7, 'roll-up counts inaccessible and validated');
}

// Damage levels, review states, structure and IA fields
{
  ok(DAMAGE.map(d => d.id).join(',') === ',affected,minor,major,destroyed,inaccessible' && DAMAGE_W.inaccessible >= 0 && DAMAGE_W.destroyed === 4, 'inaccessible added after the existing levels, old ids kept');
  ok(REVIEW.map(r => r.id).join(',') === 'draft,complete,validated,returned', 'review states');
  ok(reviewState({}) === 'draft' && reviewState({ review: { state: 'bogus' } }) === 'draft' && reviewState({ review: { state: 'returned' } }) === 'returned', 'old reports with no review read as draft');
  const rv = makeReview('returned', { note: ' Wrong house ', by: ' Lee ' });
  ok(rv.state === 'returned' && rv.note === 'Wrong house' && rv.by === 'Lee' && rv.byVerified === false && !!Date.parse(rv.at), 'review keeps a typed, unverified name');
  ok(isAssessment({ source: 'pda', type: 'other' }) && isAssessment({ source: '911', damage: 'minor' }) && !isAssessment({ source: '911', type: 'trees' }), 'assessment: PDA source or a damage level');
  ok(wantsStructure('structure', '911') && wantsStructure('flood', '911') && wantsStructure('other', 'pda') && !wantsStructure('hail', '911'), 'structure step on damage types, flood and PDA team');
  const ps = pickStructure({ id: 7, propId: 'R1', address: '1 Elm', city: 'Crandall', value: '120000', use: 'residential', yearBuilt: 1990, lat: 1, lon: 2, owner: 'SMITH JOHN', ownerName: 'X' });
  ok(ps.id === '7' && ps.value === 120000 && !('owner' in ps) && !('ownerName' in ps) && !('lat' in ps) && JSON.stringify(ps).indexOf('SMITH') < 0, 'picked structure keeps no owner name');
  ok(cleanIA({ tenure: 'rent', primary: true, insured: 'no', waterIn: '14' }).waterIn === 14 && cleanIA({ tenure: 'x', primary: 'yes', insured: 'maybe', waterIn: '-3' }) === null && cleanIA(null) === null, 'IA details cleaned');
  const rep = { id: 'z', seq: 4, type: 'structure', damage: 'major', status: 'confirmed', source: 'pda', lat: 32.6, lon: -96.4, observedAt: '2026-05-20T21:00:00Z',
    structure: ps, ia: { tenure: 'own', primary: true, insured: 'no', waterIn: 20 }, review: makeReview('validated', { by: 'Pat' }) };
  const csv2 = reportsCSV([rep, { ...rep, id: 'old', review: undefined, structure: undefined, ia: undefined }]).split('\r\n');
  const H = csv2[0].split(',');
  const get = (line, k) => line.split(',')[H.indexOf(k)];
  ok(['structureId', 'structureValue', 'ownerOrRenter', 'primaryResidence', 'insured', 'waterInsideIn', 'reviewState', 'reviewBy'].every(k => CSV_COLS.includes(k)), 'CSV has structure, IA and review columns');
  ok(get(csv2[1], 'structureValue') === '120000' && get(csv2[1], 'primaryResidence') === 'yes' && get(csv2[1], 'reviewState') === 'validated' && get(csv2[1], 'reviewByVerified') === 'no' && get(csv2[2], 'reviewState') === 'draft', 'CSV values, old report reads as draft');
  ok(parseReportsCSV(csv2.join('\r\n'))[0].location === '' && parseReportsCSV(csv2.join('\r\n'))[0].magnitude === null, 'new columns do not confuse the CSV importer');
  const gj = reportsGeoJSON([rep]).features[0].properties;
  ok(gj.structure.address === '1 Elm' && gj.ia.insured === 'no' && gj.review.state === 'validated', 'GeoJSON carries structure, IA and review');
}
console.log(fail ? `${fail} FAILED` : 'ALL PASS');
process.exit(fail ? 1 : 0);
