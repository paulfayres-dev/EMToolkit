// Burn ban map layer: the Texas A&M Forest Service county layer to map features.
import { toBanGeo, banCounts, banPopup, countyKey, queryUrl, fetchBurnBans } from '../js/bbanlayer.js';
let fail = 0; const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); if (!c) fail++; };
const sq = [[[0, 0], [1, 0], [1, 1], [0, 0]]];
const fc = { type: 'FeatureCollection', features: [
  { type: 'Feature', geometry: { type: 'Polygon', coordinates: sq }, properties: { County: 'Archer', BurnBan: 'Yes', StartDate: 1785909600000 } },
  { type: 'Feature', geometry: { type: 'Polygon', coordinates: sq }, properties: { County: 'Kaufman', BurnBan: 'No', StartDate: null } },
  { type: 'Feature', geometry: { type: 'Polygon', coordinates: sq }, properties: { County: 'Dallas', BurnBan: 'No', StartDate: null } },
  { type: 'Feature', geometry: null, properties: { County: 'Broken', BurnBan: 'Yes' } },
] };
ok(countyKey('Kaufman County') === 'kaufman' && countyKey(' kaufman ') === 'kaufman', 'county names compare without "County" and case');
ok(/f=geojson/.test(queryUrl()) && /outSR=4326/.test(queryUrl()) && /gis\.tfs\.tamu\.edu/.test(queryUrl()), 'query asks for GeoJSON in lat/lon from the Forest Service');
let g = toBanGeo(fc, { myCounty: 'Kaufman County' });
ok(g.features.length === 3, 'features without a shape are dropped');
ok(g.features[0].properties.ban === 'yes' && g.features[0].properties.start.startsWith('2026-'), 'a Yes county is a ban with its start date');
ok(g.features[1].properties.ban === 'no' && g.features[1].properties.mine === true, 'your county is marked, no ban');
ok(g.features[2].properties.mine === false, 'other counties are not yours');
let c = banCounts(g, 'Kaufman');
ok(c.total === 3 && c.banned === 1 && c.mine === 'no', 'counts: 1 of 3, yours none');
const local = { adopted: '2027-01-12T15:00:00.000Z', ends: '2027-04-12T23:59:00', id: 'd1' };
g = toBanGeo(fc, { myCounty: 'Kaufman', local });
ok(g.features[1].properties.ban === 'local', 'your order in effect but not on the Forest Service map: local ban');
ok(banCounts(g, 'Kaufman').banned === 2, 'a local ban counts');
ok(toBanGeo(fc, { myCounty: 'Dallas', local }).features[1].properties.ban === 'no', 'a local order only marks your own county');
const pYes = banPopup({ ...toBanGeo(fc).features[0].properties }, { fetchedAt: '2027-01-01T12:00:00Z' });
ok(/Archer County: Burn Ban in Effect/.test(pYes) && /Since/.test(pYes) && /county's order governs/.test(pYes), 'popup: ban, since date, the county order governs');
const pLocal = banPopup(g.features[1].properties);
ok(/Your order is recorded here/.test(pLocal) && /Open the order/.test(pLocal) && /ends Apr/.test(pLocal), 'popup: local order with its end date and a link');
const pMineYes = banPopup(toBanGeo({ features: [{ ...fc.features[0], properties: { ...fc.features[0].properties, County: 'Kaufman' } }] }, { myCounty: 'Kaufman' }).features[0].properties);
ok(/No order is recorded here/.test(pMineYes), 'popup: Forest Service shows a ban on your county with no order recorded');
ok(/No Burn Ban/.test(banPopup(toBanGeo(fc).features[2].properties)), 'popup: no ban');
ok(!/<script/.test(banPopup({ county: '<script>x', ban: 'no' })), 'popup escapes the county name');
// fetch: a failed server with no saved copy throws; a good answer is returned
globalThis.localStorage = { m: {}, getItem(k) { return this.m[k] ?? null; }, setItem(k, v) { this.m[k] = v; } };
let threw = false; try { await fetchBurnBans({ fetchFn: async () => ({ ok: false, status: 503 }) }); } catch { threw = true; }
ok(threw, 'server down and no saved copy: error');
const r1 = await fetchBurnBans({ fetchFn: async () => ({ ok: true, json: async () => fc }) });
ok(!r1.stale && r1.fc.features.length === 4, 'good answer returned and saved');
const r2 = await fetchBurnBans({ fetchFn: async () => { throw new Error('offline'); } });
ok(r2.stale && r2.fc.features.length === 4 && r2.error === 'offline', 'offline: the saved copy, marked stale');
console.log(fail ? `${fail} burn ban layer test(s) FAILED` : 'All burn ban layer tests passed'); process.exit(fail ? 1 : 0);
