// Structures: CSV and GeoJSON reading, owner columns dropped, PTAD state codes, lookups, staleness, CSV out.
const L = await import('../js/structlib.js');
let fail = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail++; };

ok(L.USES.length === 8 && L.USES.every(u => u.id && u.label) && L.USES.map(u => u.id).join() === 'residential,mobile_home,multifamily,commercial,industrial,public,agricultural,other', 'eight uses with labels');

// CSV with owner columns, quotes, money and a bad row
const csv = [
  'PROP_ID,OWNER_NAME,PY_OWNER_MAIL_ADDR,Situs_Address,SITUS_CITY,IMPRV_VAL,LAND_VAL,YR_BLT,STATE_CD,LATITUDE,LONGITUDE,Email',
  '1001,"Smith, John",PO Box 1,"101 MAIN ST",KAUFMAN,"$185,250",40000,1998,A1,32.5891,-96.3089,js@x.com',
  '1002,Doe Jane,,202 ELM ST,KAUFMAN,95000,12000,0,M1,32.5901,-96.3101,',
  '1003,Acme LLC,,300 US HWY 175,KAUFMAN,1250000,80000,2005,F1,32.6001,-96.3201,',
  '1004,Nobody,,NO LOCATION RD,KAUFMAN,1000,1,1990,A1,,,',
  '1005,County,,1 COURTHOUSE SQ,KAUFMAN,2500000,0,1956,X,32.5850,-96.3060,',
].join('\r\n');
const P = L.parseFile(csv, 'parcels.csv');
ok(P.kind === 'csv' && P.rows.length === 4 && P.skipped === 1, 'CSV: rows read, row with no location skipped and counted');
ok(!P.columns.some(c => /owner|mail|name/i.test(c)) && P.dropped.includes('OWNER_NAME') && P.dropped.includes('PY_OWNER_MAIL_ADDR') && P.dropped.includes('Email'), 'owner, mailing and email columns dropped from the column list');
ok(!JSON.stringify(P.rows).includes('Smith') && !JSON.stringify(P.rows).includes('PO Box') && !JSON.stringify(P.rows).includes('js@x.com'), 'owner names never reach the rows');
ok(P.guessed.propId === 'PROP_ID' && P.guessed.address === 'Situs_Address' && P.guessed.city === 'SITUS_CITY' && P.guessed.value === 'IMPRV_VAL' && P.guessed.yearBuilt === 'YR_BLT' && P.guessed.use === 'STATE_CD' && P.guessed.lat === 'LATITUDE' && P.guessed.lon === 'LONGITUDE', 'columns guessed, improvement value not land value');
const r1 = P.rows[0];
ok(r1.propId === '1001' && r1.address === '101 MAIN ST' && r1.city === 'KAUFMAN' && r1.value === 185250 && r1.yearBuilt === 1998 && r1.use === 'residential' && r1.lat === 32.5891 && r1.lon === -96.3089 && r1.id, 'row shape and values');
ok(P.rows[1].yearBuilt === null && P.rows[1].use === 'mobile_home' && P.rows[2].use === 'commercial' && P.rows[3].use === 'public', 'year 0 is unknown, state codes to uses');
ok(Object.keys(r1).sort().join() === 'address,city,id,lat,lon,propId,use,value,yearBuilt', 'rows carry only the contract fields');
// mapping override, and owner columns cannot be mapped
const P2 = L.parseFile(csv, 'parcels.csv', { value: 'LAND_VAL', address: 'OWNER_NAME' });
ok(P2.rows[0].value === 40000 && P2.rows[0].address === '' && P2.mapping.address === '', 'mapping overrides a guess; an owner column cannot be mapped');
// split situs address, tabs, semicolons
const tsv = 'prop_id\tsitus_num\tsitus_street_prefx\tsitus_street\tsitus_street_sufix\tsitus_street_name_owner\tfile_as_name\tPOINT_X\tPOINT_Y\tImprovement Value\n77\t12\tN\tOAK\tDR\tx\tBob\t-96.30\t32.60\t5,000\n';
const T = L.parseFile(tsv, 'a.txt');
ok(T.rows.length === 1 && T.rows[0].address === '12 N OAK DR' && T.rows[0].value === 5000 && T.rows[0].lon === -96.3 && !T.columns.includes('file_as_name') && !T.columns.includes('situs_street_name_owner') && T.columns.includes('situs_street'), 'tab separated, split situs address joined, POINT_X and POINT_Y');
ok(L.parseFile('a;b\n1;2\n', 'x.csv').columns.join() === 'a,b', 'semicolon separated');
ok(L.parseFile('id,lat,lon\n1,0,0\n2,999,-96\n3,32.6,-96.3\n', 'x.csv').skipped === 2, 'zero and out-of-range coordinates skipped');

// GeoJSON: Point, Polygon (centroid), MultiPolygon, missing geometry
const gj = { type: 'FeatureCollection', features: [
  { type: 'Feature', properties: { PROP_ID: 'G1', OWNER: 'Ann Lee', ADDRESS: '5 PINE', CITY: 'TERRELL', IMPR_VAL: 120000, YEAR_BUILT: 2010, LAND_USE: 'Single Family' }, geometry: { type: 'Point', coordinates: [-96.27, 32.73] } },
  { type: 'Feature', properties: { PROP_ID: 'G2', ADDRESS: '9 BOX', IMPR_VAL: '50000', LAND_USE: 'Apartment complex' }, geometry: { type: 'Polygon', coordinates: [[[-96.0, 32.0], [-96.0, 32.002], [-95.998, 32.002], [-95.998, 32.0], [-96.0, 32.0]]] } },
  { type: 'Feature', properties: { PROP_ID: 'G3', LAND_USE: 'Warehouse' }, geometry: { type: 'MultiPolygon', coordinates: [[[[-96.1, 32.1], [-96.098, 32.1], [-96.098, 32.102], [-96.1, 32.102], [-96.1, 32.1]]], [[[-96.2, 32.2], [-96.2, 32.2001], [-96.1999, 32.2001], [-96.2, 32.2]]]] } },
  { type: 'Feature', properties: { PROP_ID: 'G4' }, geometry: null },
] };
const G = L.parseFile(JSON.stringify(gj), 'parcels.geojson');
ok(G.kind === 'geojson' && G.rows.length === 3 && G.skipped === 1, 'GeoJSON: features read, no geometry skipped');
ok(G.rows[0].lat === 32.73 && G.rows[0].lon === -96.27 && G.rows[0].use === 'residential' && G.rows[0].value === 120000 && G.rows[0].city === 'TERRELL', 'Point feature');
ok(Math.abs(G.rows[1].lat - 32.001) < 1e-6 && Math.abs(G.rows[1].lon + 95.999) < 1e-6 && G.rows[1].use === 'multifamily', 'Polygon to its centroid, either ring direction');
ok(Math.abs(G.rows[2].lat - 32.101) < 0.001 && Math.abs(G.rows[2].lon + 96.099) < 0.001 && G.rows[2].use === 'industrial', 'MultiPolygon centroid weighted to the largest part');
ok(!G.columns.includes('OWNER') && !JSON.stringify(G.rows).includes('Ann Lee'), 'GeoJSON owner property dropped');

// PTAD state codes and free text
const U = (c) => L.guessUse(c);
ok(U('A1') === 'residential' && U('A2') === 'mobile_home' && U('A') === 'residential' && U('a1 ') === 'residential' && U('A1 - Single Family') === 'residential', 'A codes residential, A2 mobile home');
ok(U('M1') === 'mobile_home' && U('B') === 'multifamily' && U('B2') === 'multifamily' && U('F1') === 'commercial' && U('F2') === 'industrial', 'M1, B, F1, F2');
ok(U('D1') === 'agricultural' && U('D2') === 'agricultural' && U('E') === 'agricultural' && U('E1') === 'agricultural' && U('X') === 'public' && U('XV') === 'public' && U('XB - Church') === 'public', 'D, E agricultural; X and X-letter exempt codes public');
ok(U('C1') === 'other' && U('') === 'other' && U(null) === 'other' && U('J4') === 'other', 'vacant lots, utilities and blanks are other');
ok(U('Mobile Home') === 'mobile_home' && U('Manufactured home') === 'mobile_home' && U('Duplex') === 'multifamily' && U('Retail store') === 'commercial' && U('Manufacturing plant') === 'industrial' && U('Church') === 'public' && U('Ranch') === 'agricultural' && U('Residential') === 'residential' && U('Real estate') === 'other', 'free-text keywords');
ok(L.USES.every(u => U(u.id) === u.id && U(u.label) === u.id), 'use ids and labels map back to themselves');

// index lookups
const rows = [];
for (let i = 0; i < 200; i++) for (let j = 0; j < 200; j++) rows.push({ id: `r${i}_${j}`, propId: String(100000 + i * 200 + j), address: `${i * 200 + j} COUNTY RD ${j}`, city: 'KAUFMAN', value: 1000, yearBuilt: null, use: 'residential', lat: 32.5 + i * 0.001, lon: -96.4 + j * 0.001 });
const t0 = Date.now(), idx = L.makeIndex(rows), tIdx = Date.now() - t0;
ok(tIdx < 1000, `index of 40,000 built in ${tIdx} ms`);
const t1 = Date.now(); let N; for (let k = 0; k < 1000; k++) N = L.nearest(idx, 32.55, -96.35); const tN = Date.now() - t1;
ok(tN < 1000, `1,000 nearest lookups in ${tN} ms`);
ok(N.length === 5 && N[0].s.id === 'r50_50' && N[0].ft < 1 && N.every((x, i) => i === 0 || x.ft >= N[i - 1].ft), 'nearest returns the exact point first, sorted by feet');
const brute = rows.map(s => ({ s, ft: L.feetBetween(32.5503, -96.3498, s.lat, s.lon) })).filter(x => x.ft <= 500).sort((a, b) => a.ft - b.ft).slice(0, 5).map(x => x.s.id);
ok(L.nearest(idx, 32.5503, -96.3498).map(x => x.s.id).join() === brute.join(), 'nearest matches a brute-force search');
ok(L.nearest(idx, 32.5503, -96.3498, { limit: 50, maxFt: 200 }).every(x => x.ft <= 200) && L.nearest(idx, 33.5, -96.3).length === 0, 'maxFt limits the distance; far away finds nothing');
ok(Math.abs(L.feetBetween(32.5, -96.4, 32.501, -96.4) - 364.6) < 2, 'one thousandth of a degree of latitude is about 365 ft');
const ring = [[-96.3505, 32.5495], [-96.3445, 32.5495], [-96.3445, 32.5525], [-96.3505, 32.5525]];
const W = L.within(idx, ring);
ok(W.length === 6 * 3 && W.every(s => s.lon > -96.3505 && s.lon < -96.3445 && s.lat > 32.5495 && s.lat < 32.5525), 'within an open ring');
const tri = [[-96.4005, 32.4995], [-96.38, 32.4995], [-96.4005, 32.52], [-96.4005, 32.4995]];
const WT = L.within(idx, tri), bruteT = rows.filter(s => s.lon >= -96.4005 && s.lat >= 32.4995 && (s.lon + 96.4005) + (s.lat - 32.4995) < 0.0205);
ok(WT.length === bruteT.length && WT.length > 100, `within a closed triangle (${WT.length})`);
ok(L.search(idx, '110050')[0]?.propId === '110050' && L.search(idx, '  county rd 7 ', 3).length === 3 && L.search(idx, 'COUNTY RD 7', 500).every(s => /county/i.test(s.address) && s.address.includes('7')), 'search by property ID and by address words, case-insensitive');
ok(L.search(idx, '12345 county')[0]?.address === '12345 COUNTY RD 145' && L.search(idx, '').length === 0 && L.search(idx, 'zzz').length === 0, 'address start ranks first; empty and no match');

// staleness, stats, CSV out
const now = Date.parse('2026-12-10T12:00:00Z');
ok(L.staleness({ loadedAt: '2026-06-01T00:00:00Z' }, now).stale === false && L.staleness({ loadedAt: '2025-06-01T00:00:00Z' }, now).stale === true && L.staleness({ loadedAt: '2026-12-01T12:00:00Z' }, now).days === 9, 'stale after a year; days counted');
ok(L.staleness(null, now).days === null && L.staleness(null, now).stale === false, 'no copy is not stale');
const st = L.stats(P.rows);
ok(st.count === 4 && st.byUse.residential === 1 && st.byUse.public === 1 && st.value === 185250 + 95000 + 1250000 + 2500000, 'stats by use and total value');
const out = L.toCsv([...P.rows, { propId: '=cmd', address: 'A "quoted", one', city: '', value: 0, yearBuilt: null, use: 'other', lat: 32.1, lon: -96.1 }]);
ok(out.split('\r\n')[0] === 'Property ID,Address,City,Improvement value,Year built,Use,Latitude,Longitude' && out.includes('1001,101 MAIN ST,KAUFMAN,185250,1998,Residential,32.5891,-96.3089') && out.includes('"A ""quoted"", one"') && out.includes(`"'=cmd"`), 'CSV out: header, values, quotes, formula guard, negative numbers kept');
const back = L.parseFile(out, 'back.csv');
ok(back.rows.length === 5 && back.rows[1].use === 'mobile_home' && back.rows[3].use === 'public' && back.rows[0].value === 185250 && back.rows[0].propId === '1001', 'CSV out reads back in with the same uses and values');

// IndexedDB is not in Node: loadAll returns empty, does not throw
const E = await L.loadAll();
ok(Array.isArray(E.rows) && E.rows.length === 0 && E.meta === null, 'loadAll without IndexedDB returns empty');

if (fail) { console.log(`${fail} FAILED`); process.exit(1); } else console.log('ALL PASS');
