// Field-report analysis checks: node test/field.test.mjs
import { damageAreas, duplicates, lsrText, parseReportsCSV, reportsCSV } from '../js/fieldlib.js';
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
console.log(fail ? `${fail} FAILED` : 'ALL PASS');
process.exit(fail ? 1 : 0);
