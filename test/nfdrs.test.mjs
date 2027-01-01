// Fire danger data (js/nfdrsfeeds.js) and the firedata proxy (supabase/functions/firedata):
// parsers against real answers saved 2026-12-10 (test/fixtures), class mapping,
// nearest stations, the KMZ/KML level, cache keys and the TFS posting time, the
// direct-then-proxy path, the "not available" path, and that TFS (V/Y) and
// FEMS (fuel model Y) values are never mixed.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as N from '../js/nfdrsfeeds.js';

const FX = new URL('./fixtures/', import.meta.url);
const fx = (f) => fs.readFileSync(new URL(f, FX), 'utf8');
const fxb = (f) => new Uint8Array(fs.readFileSync(new URL(f, FX)));
let pass = 0, fail = 0;
async function t(name, fn) { try { await fn(); pass++; } catch (e) { fail++; console.error(`FAIL ${name}\n  ${e.stack || e.message}`); } }
const KAUF = { lat: 32.65, lon: -96.34 };
const memStore = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), m }; };

// A fetch that answers from the fixtures by URL. fail: a list of patterns that answer like a CORS failure (TypeError).
function mockFetch({ fail = [], log = [] } = {}) {
  return async (url, init = {}) => {
    const u = String(url); log.push(u);
    if (fail.some(re => re.test(u))) throw new TypeError('Failed to fetch');
    const json = (o) => new Response(JSON.stringify(o), { status: 200, headers: { 'content-type': 'application/json' } });
    const text = (s, ct = 'text/plain') => new Response(s, { status: 200, headers: { 'content-type': ct } });
    if (/twcgis.*\/identify\?/.test(u)) return text(fx('twcgis_identify.json'), 'application/json');
    if (/twcgis.*MapServer\/12\/query/.test(u)) return text(fx('twcgis_stations12.json'), 'application/json');
    if (/tx_nfdr_fcst\.csv/.test(u) || /src=tfs-csv/.test(u)) return text(fx('tx_nfdr_fcst.csv'), 'application/octet-stream');
    if (/Forecast_Fire_Danger_Day_[23]\.kmz/.test(u) || /src=tfs-kmz/.test(u)) return new Response(fxb('Forecast_Fire_Danger_Day_2.kmz'), { status: 200 });
    if (/download-nfdr-daily-summary/.test(u) || /src=fems-csv/.test(u)) return text(fx('fems_daily.csv'));
    if (/climatology\/graphql/.test(u)) {
      const q = JSON.parse(init.body || '{}').query || '';
      if (/stationMetaData/.test(q)) return text(fx('fems_meta.json'), 'application/json');
      if (/percentileLevels\(stationIds:"419701"/.test(q)) return text(fx('fems_pct_419701.json'), 'application/json');
      return json({ data: { percentileLevels: { data: [] } } });
    }
    if (/outlooks_forecast\/MapServer\/(\d)\/query/.test(u)) { const d = +u.match(/MapServer\/(\d)\//)[1]; return json(JSON.parse(fx('sfp_7days.json'))[d]); }
    return new Response('not found', { status: 404 });
  };
}
const ctx = (o = {}) => ({ storage: memStore(), proxy: 'https://proxy.test/functions/v1/firedata', now: () => Date.parse('2026-12-10T19:45:00Z'), ...o });

// ── parsers ─────────────────────────────────────────────────────────────
await t('TFS CSV: Terrell row with numbers and classes', () => {
  const { date, rows } = N.parseTfsCsv(fx('tx_nfdr_fcst.csv'));
  assert.equal(date, '2026-12-10');
  const r = rows.find(x => x.id === '419703');
  assert.equal(r.name, 'TERRELL MUNI. APT.'); assert.equal(r.model, 'V/Y'); assert.equal(r.family, 'TFS');
  assert.equal(r.erc, 48.63); assert.equal(r.ercC, 2); assert.equal(r.bi, 59.3); assert.equal(r.biC, 3);
  assert.equal(r.kbdi, 689); assert.equal(r.fm1, 7.57); assert.equal(r.fm10, 10.4); assert.equal(r.fm100, 16.16); assert.equal(r.fm1000, 19.78);
  assert.deepEqual([r.fm10C, r.fm100C, r.fm1000C], [3, 2, 1]); assert.equal(r.fdErc, 2);
  assert.equal(N.parseTfsCsv(fx('tx_nfdr_obs.csv')).rows.find(x => x.id === '419703').erc, 38.61);
  assert.throws(() => N.parseTfsCsv('a,b\n1,2'), /column sta_id missing/);
  assert.throws(() => N.parseTfsCsv(''), /empty/);
});
await t('CSV reader: quotes, commas and CRLF', () => {
  assert.deepEqual(N.csvRows('"a","b,c"\r\n"x ""y""",2\r\n'), [['a', 'b,c'], ['x "y"', '2']]);
});
await t('TFS station layer 12: coordinates, dryness, BI-based class', () => {
  const { rows } = N.parseStationLayer(JSON.parse(fx('twcgis_stations12.json')));
  const r = rows.find(x => x.id === '419703');
  assert.ok(Math.abs(r.lat - 32.7) < 0.2 && Math.abs(r.lon + 96.27) < 0.2, 'Terrell location');
  assert.equal(r.dry, 2); assert.equal(r.fdBi, 3); assert.equal(r.network, 'ASOS'); assert.equal(r.erc, 48.63);
  assert.throws(() => N.parseStationLayer({ error: { message: 'Invalid query' } }), /Invalid query/);
});
await t('FEMS CSV: rows, types, blanks are null', () => {
  const rows = N.parseFemsCsv(fx('fems_daily.csv'));
  const f = rows.find(x => x.id === '419701' && x.date === '2026-12-10' && x.type === 'F');
  assert.equal(f.family, 'FEMS'); assert.equal(f.model, 'Y'); assert.equal(f.erc, 22.81); assert.equal(f.bi, 19.44); assert.equal(f.fm100, 16.26); assert.equal(f.kbdi, 617);
  const head = fx('fems_daily.csv').split('\n')[0];
  const blank = N.parseFemsCsv(`${head}\n"GREENVILLE","2026-12-08","O","V",,,,,,,,,,,,,,,,,,,,,"0",419602\n`)[0];
  assert.equal(blank.erc, null); assert.equal(blank.bi, null); assert.equal(blank.fm10, null);
  assert.throws(() => N.parseFemsCsv('"x"\n1'), /column StationName missing/);
});
await t('twcgis identify: layers 14 to 20 to labels', () => {
  const r = N.parseIdentify(JSON.parse(fx('twcgis_identify.json')));
  assert.equal(r.county, 'Kaufman'); assert.equal(r.date, '2026-12-10');
  assert.deepEqual(r.level, { n: 3, label: 'High' }); assert.deepEqual(r.dryness, { n: 2, label: 'Normal Moisture' });
  assert.deepEqual(r.erc, { n: 2, band: '50-74' }); assert.deepEqual(r.bi, { n: 3, band: '75-89' });
  assert.deepEqual(r.fm10, { n: 3, band: '11-25' }); assert.deepEqual(r.fm100, { n: 2, band: '26-50' }); assert.deepEqual(r.fm1, { value: 4 });
  const nod = N.parseIdentify({ results: [{ layerId: 14, layerName: 'x', attributes: { 'UniqueValue.Pixel Value': 'NoData' } }] });
  assert.equal(nod.level, null); assert.equal(nod.county, null);
  assert.throws(() => N.parseIdentify({ error: { message: 'bad' } }), /bad/);
});
await t('NWCG SFP: 7 days, both GACC field names, triggers, not valid', () => {
  const days = N.parseSfp(JSON.parse(fx('sfp_7days.json')));
  assert.deepEqual(days.map(d => d.code), [3, 2, 2, 1, 1, 2, 2]);
  assert.deepEqual(days.map(d => d.word), ['Very dry', 'Dry', 'Dry', 'Moist', 'Moist', 'Dry', 'Dry']);
  assert.equal(days[0].date, '2026-12-10'); assert.equal(days[6].date, '2026-12-16');
  assert.ok(days.every(d => d.psa === 'SA07' && d.gacc === 'Southern Area' && d.valid && !d.trigger));
  const j = JSON.parse(fx('sfp_7days.json'))[1]; j.features[0].attributes.type = 'IGNITION'; j.features[0].attributes.isvalid = 0;
  const d = N.parseSfpDay(j, 2); assert.equal(d.trigger.type, 'IGNITION'); assert.equal(d.trigger.text, 'High-risk ignition trigger'); assert.equal(d.valid, false);
  assert.equal(N.sfpText(d), 'Not issued');
  j.features[0].attributes.isvalid = 1; j.features[0].attributes.type = 'CRITICAL'; assert.match(N.sfpText(N.parseSfpDay(j, 2)), /Dry, CRITICAL trigger: high-risk burn environment/);
  assert.equal(N.parseSfpDay({ features: [] }, 1), null);
});

// ── classes ─────────────────────────────────────────────────────────────
await t('class mapping: TFS bands, FEMS percentile levels, level names', () => {
  assert.equal(N.levelText(3), 'Level 3 High'); assert.equal(N.levelText(5), 'Level 5 Extreme'); assert.equal(N.levelText(0), '');
  assert.equal(N.bandWords(2), '50-74th percentile'); assert.equal(N.bandWords(5), '97th percentile or above');
  assert.equal(N.bandWords(1, 'fm'), '51-100th percentile'); assert.equal(N.bandWords(5, 'fm'), '3rd percentile or below');
  assert.equal(N.cls('3'), 3); assert.equal(N.cls(6), null); assert.equal(N.cls('NoData'), null);
  const lv = N.parsePercentileLevels(JSON.parse(fx('fems_pct_419701.json'))).get('419701');
  assert.equal(lv.erc[50], 19.35); assert.equal(lv.fm100[3], 11.13); assert.equal(lv.kbdi[97], 742);
  assert.equal(N.classFromLevels(22.81, lv.erc), 2); assert.equal(N.classFromLevels(19.44, lv.bi), 3);
  assert.equal(N.classFromLevels(19.34, lv.erc), 1); assert.equal(N.classFromLevels(19.35, lv.erc), 2); assert.equal(N.classFromLevels(43.25, lv.erc), 5);
  assert.equal(N.classFromLevels(16.26, lv.fm100, 'low'), 2); assert.equal(N.classFromLevels(11.13, lv.fm100, 'low'), 5); assert.equal(N.classFromLevels(30, lv.fm100, 'low'), 1);
  assert.equal(N.classFromLevels(null, lv.erc), null); assert.equal(N.classFromLevels(20, null), null);
});

// ── nearest stations ────────────────────────────────────────────────────
await t('nearest stations: FEMS RAWS and TFS stations, typed list', () => {
  const meta = N.parseStationMeta(JSON.parse(fx('fems_meta.json')));
  const near = N.nearestStations(meta, KAUF.lat, KAUF.lon, 3);
  assert.deepEqual(near.map(s => s.id), ['419701', '412101', '419602']);
  assert.deepEqual(near.map(s => Math.round(s.distMi)), [38, 45, 47]);
  const tfs = N.parseStationLayer(JSON.parse(fx('twcgis_stations12.json'))).rows;
  assert.equal(N.nearestStations(tfs, KAUF.lat, KAUF.lon, 1)[0].id, '419703');
  const p = N.pickStations(tfs, KAUF.lat, KAUF.lon, { ids: ['419701', '999999', '419703'] });
  assert.deepEqual(p.stations.map(s => s.id), ['419701', '419703']); assert.deepEqual(p.missing, ['999999']); assert.ok(p.manual);
  assert.deepEqual(N.parseStationList('419703, 419701;x 55522245 419703'), ['419703', '419701', '55522245']);
});

// ── KML / KMZ ──────────────────────────────────────────────────────────
await t('KML level at a point (tiny real Day 2 file) and the real KMZ unzipped', async () => {
  const kml = fx('tfs_day2_tiny.kml');
  assert.deepEqual(N.kmlLevelAt(kml, KAUF.lat, KAUF.lon), { n: 4, label: 'Very High', date: '2026-12-11' });
  assert.equal(N.kmlLevelAt(kml, 40, -80), null);
  const full = await N.unzipText(fxb('Forecast_Fire_Danger_Day_2.kmz'));
  assert.match(full, /Forecast Fire Danger for December 11, 2026/);
  assert.deepEqual(N.kmlLevelAt(full, KAUF.lat, KAUF.lon), { n: 4, label: 'Very High', date: '2026-12-11' });
  await assert.rejects(N.unzipText(new Uint8Array(100)), /Not a zip/);
});

// ── cache ───────────────────────────────────────────────────────────────
await t('cache keys and the next TFS posting (8:15 PM Central)', () => {
  assert.equal(N.cacheKey('sfp', { day: 1, at: '32.650,-96.340' }), N.cacheKey('sfp', { at: '32.650,-96.340', day: 1 }));
  assert.equal(N.cacheKey('sfp', { day: 1, at: N.placeKey(32.65, -96.34) }), 'emt:nfdrs:v1:sfp:at=32.650,-96.340&day=1');
  assert.notEqual(N.cacheKey('twcgis-identify', { at: N.placeKey(32.65, -96.34) }), N.cacheKey('twcgis-identify', { at: N.placeKey(43.6, -116.2) }));
  assert.equal(new Date(N.nextTfsUpdate(Date.parse('2026-12-10T19:43:00Z'))).toISOString(), '2026-12-11T02:15:00.000Z');   // 1:43 PM CST
  assert.equal(new Date(N.nextTfsUpdate(Date.parse('2026-12-11T03:00:00Z'))).toISOString(), '2026-12-12T02:15:00.000Z');   // 9 PM CST
  assert.equal(new Date(N.nextTfsUpdate(Date.parse('2026-07-01T12:00:00Z'))).toISOString(), '2026-07-02T01:15:00.000Z');   // summer, CDT
});
await t('getSource: cache, TTL, direct then proxy, not available', async () => {
  N._resetDirect();
  const log = [], c = ctx({ fetch: mockFetch({ log }) });
  let now = Date.parse('2026-12-10T19:45:00Z'); c.now = () => now;
  const a = await N.tfsIdentify(KAUF.lat, KAUF.lon, c); assert.equal(a.via, 'direct'); assert.equal(a.data.level.n, 3);
  const b = await N.tfsIdentify(KAUF.lat, KAUF.lon, c); assert.equal(b.via, 'cache'); assert.equal(log.length, 1);
  now += N.HOUR + 1; await N.tfsIdentify(KAUF.lat, KAUF.lon, c); assert.equal(log.length, 2, 'refetched after an hour');
  // the CSV is cached until the next posting, not an hour
  const csv = await N.tfsCsv('fcst', c); const rec = JSON.parse(c.storage.getItem(N.cacheKey('tfs-csv', { kind: 'fcst' })));
  assert.equal(csv.data.rows.length, 6); assert.equal(new Date(rec.until).toISOString(), '2026-12-11T02:15:00.000Z');
  // direct blocked (CORS): the proxy URL is built from parameters
  N._resetDirect(); const log2 = [];
  const p = await N.tfsKmzLevel(2, KAUF.lat, KAUF.lon, ctx({ fetch: mockFetch({ log: log2, fail: [/twc\.tamu\.edu/] }) }));
  assert.equal(p.via, 'proxy'); assert.equal(p.data.hit.label, 'Very High');
  assert.equal(log2[1], 'https://proxy.test/functions/v1/firedata?src=tfs-kmz&day=2');
  // every path fails
  N._resetDirect();
  await assert.rejects(N.tfsCsv('fcst', ctx({ fetch: async () => { throw new TypeError('Failed to fetch'); } })), (e) => e.na && e.message === 'not available: Texas A&M Forest Service station table did not answer');
  // an ArcGIS error inside a 200 counts as a failure
  N._resetDirect();
  await assert.rejects(N.tfsIdentify(1, 1, ctx({ proxy: null, fetch: async () => new Response('{"error":{"message":"x"}}', { status: 200 }) })), /not available/);
});

// ── fireDangerToday ────────────────────────────────────────────────────
await t('Texas: TFS area level, TFS station values, Day 2/3, SFP; one family', async () => {
  N._resetDirect(); const log = [];
  const r = await N.fireDangerToday({ ...KAUF, state: 'TX', today: '2026-12-10', ...ctx({ fetch: mockFetch({ log }) }) });
  const V = r.values;
  assert.ok(r.texas); assert.equal(r.family, 'TFS');
  assert.equal(V.level.n, 3); assert.equal(V.level.label, 'High'); assert.equal(V.level.source, N.SRC.tfsMap); assert.equal(V.level.valid, '2026-12-10'); assert.match(V.level.note, /Kaufman County/);
  assert.equal(V.erc.value, 48.63); assert.equal(V.erc.n, 2); assert.equal(V.erc.model, 'TFS fuel model V/Y'); assert.deepEqual(V.erc.stations, ['TERRELL MUNI. APT. (419703, 5.9 mi)']);
  assert.equal(V.bi.value, 59.3); assert.equal(V.bi.n, 3); assert.equal(V.fm100.n, 2); assert.equal(V.fm1000.label, '51-100th percentile');
  assert.equal(V.dryness.value, 'Normal Moisture'); assert.equal(V.sfp.value, 'Very dry'); assert.equal(V.sfp.psa, 'SA07');
  for (const k of ['level', 'erc', 'bi', 'fm10', 'dryness', 'sfp']) { assert.ok(V[k].source && V[k].fetchedAt, `${k} has source and time`); assert.ok(V[k].url, `${k} has a URL`); }
  assert.deepEqual(r.stations.map(s => s.id), ['419703', '419701', '419604']); assert.ok(r.stations[0].used);
  assert.deepEqual(r.days.map(d => [d.day, d.label]), [[2, 'Very High'], [3, 'Very High']]);   // both days answered with the Day 2 fixture
  assert.equal(r.sfpDays.length, 7);
  assert.ok(N.oneFamily(r));
  assert.ok(!log.some(u => /percentileLevels|download-nfdr/.test(u) || /graphql/.test(u)), 'no FEMS call when TFS answered');
});
await t('Texas, TFS station data down: FEMS for every station value (never mixed), TFS map level kept', async () => {
  N._resetDirect();
  const r = await N.fireDangerToday({ ...KAUF, state: 'TX', today: '2026-12-10', ...ctx({ fetch: mockFetch({ fail: [/MapServer\/12\//, /tx_nfdr/, /src=twcgis-stations/, /src=tfs-csv/] }) }) });
  const V = r.values;
  assert.equal(r.family, 'FEMS'); assert.ok(N.oneFamily(r));
  for (const k of ['erc', 'bi', 'fm10', 'fm100', 'fm1000', 'kbdi']) assert.equal(V[k].family, 'FEMS', k);
  assert.equal(V.erc.value, 22.81); assert.equal(V.erc.n, 2); assert.equal(V.erc.model, 'FEMS fuel model Y'); assert.match(V.erc.stations[0], /CEDAR HILL SP \(419701/);
  assert.equal(V.bi.n, 3); assert.equal(V.fm100.n, 2);
  assert.equal(V.level.family, 'TFS'); assert.equal(V.level.how, 'area'); assert.equal(V.level.n, 3);
  assert.ok(r.notes.some(n => /FEMS fuel model Y values are used instead/.test(n)));
});
await t('Outside Texas: FEMS values, level computed from the FEMS ERC percentile, no TFS calls', async () => {
  N._resetDirect(); const log = [];
  const r = await N.fireDangerToday({ lat: 32.61, lon: -96.99, state: 'OK', today: '2026-12-10', ...ctx({ fetch: mockFetch({ log }) }) });
  const V = r.values;
  assert.ok(!r.texas); assert.equal(r.family, 'FEMS'); assert.equal(r.stations[0].id, '419701');
  assert.equal(V.level.n, 2); assert.equal(V.level.how, 'computed'); assert.equal(V.level.note, 'computed from FEMS ERC percentile (fuel model Y)');
  assert.equal(V.erc.value, 22.81); assert.equal(V.erc.n, 2); assert.equal(V.bi.value, 19.44);
  assert.equal(V.kbdi.value, 617); assert.match(V.kbdi.note, /not a county average/);
  assert.equal(V.dryness.na, true);
  assert.ok(r.days.length >= 6 && r.days.every(d => d.family === 'FEMS' && d.how === 'computed'));
  assert.ok(!log.some(u => /tamu\.edu/.test(u)), 'no Texas A&M calls outside Texas');
  assert.ok(N.oneFamily(r));
});
await t('Nothing answers: every value says which source did not answer, nothing is made up', async () => {
  N._resetDirect();
  const r = await N.fireDangerToday({ ...KAUF, state: 'TX', today: '2026-12-10', ...ctx({ fetch: async () => { throw new TypeError('Failed to fetch'); } }) });
  for (const k of ['level', 'erc', 'bi', 'fm10', 'fm100', 'fm1000', 'dryness', 'kbdi', 'sfp']) {
    assert.equal(r.values[k].na, true, k); assert.match(r.values[k].msg, /^not available/, k);
    assert.equal(r.values[k].value, undefined, `${k} has no value`);
  }
  assert.match(r.values.level.msg, /Texas A&M Forest Service fire danger map did not answer/);
  assert.match(r.values.sfp.msg, /NWCG 7-day Significant Fire Potential did not answer/);
  assert.ok(r.days.every(d => d.na));
  await assert.rejects(N.fireDangerToday({ lat: NaN, lon: 1 }), /Set the place/);
});
await t('never mix: a class is not taken from another family, and a mixed result is caught', async () => {
  // TFS answered: the FEMS percentile service must not even be asked
  N._resetDirect(); const log = [];
  await N.fireDangerToday({ ...KAUF, state: 'TX', today: '2026-12-10', ...ctx({ fetch: mockFetch({ log }) }) });
  assert.ok(!log.some(u => /graphql/.test(u)));
  const fake = { values: { erc: { value: 48.6, family: 'TFS', how: 'station' }, bi: { value: 19.4, family: 'FEMS', how: 'station' } }, others: [] };
  assert.equal(N.oneFamily(fake), false);
  assert.equal(N.oneFamily({ values: { erc: { value: 48.6, family: 'TFS', how: 'station' } }, others: [{ family: 'FEMS' }] }), false);
});
await t('words for dates and source lines', () => {
  assert.equal(N.whenWords('2026-12-10', '2026-12-10'), 'for today');
  assert.match(N.whenWords('2026-12-11', '2026-12-10'), /^for tomorrow \(Fri, Dec 11\)$/);
  assert.equal(N.whenWords(null, '2026-12-10'), 'date not given by the source');
  assert.equal(N.srcLine({ na: true, msg: 'not available: X did not answer' }), 'not available: X did not answer');
  assert.match(N.srcLine({ source: 'S', stations: ['A (1)'], model: 'M', valid: '2026-12-10' }), /^S, A \(1\), M, valid 2026-12-10$/);
});

// ── the firedata edge function ─────────────────────────────────────────
let H = null;
try { H = await import('../supabase/functions/firedata/index.ts'); } catch (e) {
  if (/Unknown file extension|ERR_UNKNOWN_FILE_EXTENSION|strip/i.test(`${e.code} ${e.message}`)) console.log('SKIP firedata edge function tests: this Node cannot load TypeScript (needs 22.18 or later).');
  else { fail++; console.error(`FAIL firedata import\n  ${e.stack}`); }
}
if (H) {
  const up = (q) => H.upstreamFor(new URLSearchParams(q));
  await t('firedata: allowlist builds the URL; raw URLs and bad parameters are refused', () => {
    assert.equal(up('src=tfs-csv&kind=fcst').url, 'https://twc.tamu.edu/tfs/rawsd/tx_nfdr_fcst.csv');
    assert.equal(up('src=tfs-kmz&day=3').url, 'https://twc.tamu.edu/tfs/rawsd/Forecast_Fire_Danger_Day_3.kmz');
    assert.match(up('src=twcgis-identify&lat=32.65&lon=-96.34').url, /^https:\/\/twcgis\.tamu\.edu\/arcgis\/rest\/services\/FireDanger\/FireDangerMaps\/MapServer\/identify\?geometry=-96\.3400,32\.6500&/);
    assert.match(up('src=sfp&day=7&lat=32.65&lon=-96.34').url, /outlooks_forecast\/MapServer\/6\/query\?geometry=-96\.3400%2C32\.6500/);
    assert.match(up('src=fems-csv&stations=419701,412101').url, /stationIds=419701,412101&fuelModels=Y$/);
    assert.equal(up('src=fems-pct&station=419701').method, 'POST'); assert.match(up('src=fems-pct&station=419701').body, /percentileLevels\(stationIds:\\"419701\\"/);
    for (const q of ['url=https://evil.example', 'src=tfs-csv&kind=../../x', 'src=tfs-kmz&day=4', 'src=twcgis-identify&lat=95&lon=1', 'src=twcgis-identify&lat=1e2&lon=1', 'src=fems-csv&stations=1,2;drop', 'src=fems-csv&stations=' + Array(11).fill('419701').join(','), 'src=fems-pct&station=4197"01', 'src=twcgis-stations&layer=0', 'src=sfp&day=8&lat=1&lon=1'])
      assert.ok('error' in up(q), q);
  });
  const resp = (body, status = 200, type = 'text/plain') => new Response(body, { status, headers: { 'content-type': type } });
  const req = (q, o = {}) => new Request(`https://x.supabase.co/functions/v1/firedata?${q}`, { headers: { origin: 'https://paulfayres-dev.github.io' }, ...o });
  await t('firedata: CORS by allowed origin, GET only, cache, retry, size cap, content type', async () => {
    H._cache.clear(); let calls = 0;
    const f = async (u) => { calls++; return resp('sta_id,sta_nm\n1,A\n', 200, 'application/octet-stream'); };
    const r1 = await H.handle(req('src=tfs-csv&kind=fcst'), { fetch: f, env: '' });
    assert.equal(r1.status, 200); assert.equal(r1.headers.get('access-control-allow-origin'), 'https://paulfayres-dev.github.io');
    assert.equal(r1.headers.get('content-type'), 'application/octet-stream'); assert.equal(r1.headers.get('x-firedata-cache'), 'miss');
    const r2 = await H.handle(req('src=tfs-csv&kind=fcst'), { fetch: f, env: '' }); assert.equal(r2.headers.get('x-firedata-cache'), 'hit'); assert.equal(calls, 1);
    assert.equal((await H.handle(req('src=tfs-csv&kind=fcst', { headers: { origin: 'https://evil.example' } }), { fetch: f, env: '' })).status, 403);
    assert.equal((await H.handle(req('src=tfs-csv&kind=obs', { headers: { origin: 'http://localhost:8110' } }), { fetch: f, env: '' })).status, 200);
    assert.equal((await H.handle(req('src=tfs-csv&kind=obs', { headers: { origin: 'http://localhost:8110' } }), { fetch: f, env: 'https://only.example' })).status, 403);
    assert.equal((await H.handle(req('src=tfs-csv&kind=fcst', { method: 'POST', body: 'x' }), { fetch: f, env: '' })).status, 405);
    assert.equal((await H.handle(req('src=tfs-csv&kind=fcst', { method: 'OPTIONS' }), { fetch: f, env: '' })).status, 204);
    assert.equal((await H.handle(req('url=https://evil.example'), { fetch: f, env: '' })).status, 400);
    // one retry after a 5xx
    H._cache.clear(); let n = 0;
    const flaky = async () => (++n === 1 ? resp('down', 503) : resp('{"features":[]}', 200, 'application/json'));
    const r3 = await H.handle(req('src=sfp&day=1&lat=32.65&lon=-96.34'), { fetch: flaky, env: '' }); assert.equal(r3.status, 200); assert.equal(n, 2);
    // still down after the retry: 502, not cached
    H._cache.clear(); n = 0;
    const r4 = await H.handle(req('src=sfp&day=2&lat=32.65&lon=-96.34'), { fetch: async () => { n++; return resp('down', 500); }, env: '' }); assert.equal(r4.status, 502); assert.equal(n, 2);
    // over 5 MB
    H._cache.clear();
    const big = async () => new Response(new ReadableStream({ start(c) { for (let i = 0; i < 6; i++) c.enqueue(new Uint8Array(1024 * 1024)); c.close(); } }), { status: 200 });
    const r5 = await H.handle(req('src=tfs-kmz&day=1'), { fetch: big, env: '' }); assert.equal(r5.status, 502); assert.match(await r5.text(), /over 5 MB/);
    // the cache expires: 1 hour for TFS files, 15 minutes for the rest
    H._cache.clear(); let now = 0, c2 = 0; const cf = async () => { c2++; return resp('x'); };
    await H.handle(req('src=fems-csv&stations=419701'), { fetch: cf, env: '', now: () => now }); now = 14 * 60000;
    await H.handle(req('src=fems-csv&stations=419701'), { fetch: cf, env: '', now: () => now }); assert.equal(c2, 1); now = 16 * 60000;
    await H.handle(req('src=fems-csv&stations=419701'), { fetch: cf, env: '', now: () => now }); assert.equal(c2, 2);
  });
}

// ── the highest rating in a county ──
await t('grid points fall inside the county and stay near the asked number', () => {
  const sq = [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]];
  const g = N.gridInside(sq, 80); assert.ok(g.length >= 60 && g.length <= 100, `got ${g.length}`);
  assert.ok(g.every(([x, y]) => x > 0 && x < 1 && y > 0 && y < 1));
  const L = [[[0, 0], [2, 0], [2, 1], [1, 1], [1, 2], [0, 2], [0, 0]]];
  assert.ok(N.gridInside(L, 50).every(([x, y]) => !(x > 1 && y > 1)), 'no point in the notch of an L-shaped county');
  assert.equal(N.gridInside([[[0, 0], [0.001, 0], [0, 0.001], [0, 0]]], 80).length >= 1, true, 'a tiny shape still gets a point');
});
await t('the highest class across the county wins', () => {
  const px = (v) => ({ layerId: 14, layerName: 'Forecast Fire Danger Map (01/02/2027)', attributes: { 'UniqueValue.Pixel Value': String(v) } });
  const r = N.parseCountyLevels({ results: [px(1), px(2), px(4), px(2), px('NoData'), { layerId: 0, attributes: {} }] });
  assert.equal(r.n, 4); assert.equal(r.rated, 4); assert.deepEqual(r.counts, { 1: 1, 2: 2, 4: 1 }); assert.equal(r.date, '2027-01-02');
  assert.equal(N.parseCountyLevels({ results: [] }).n, null);
  assert.throws(() => N.parseCountyLevels({ error: { message: 'x' } }));
});
await t('county lookup: outline, then one multipoint identify; the highest is returned', async () => {
  const urls = [];
  const fetch = async (u) => { urls.push(u); const j = /\/0\/query/.test(u) ? { features: [{ attributes: { NAME: 'Sample' }, geometry: { rings: [[[-97, 32], [-96, 32], [-96, 33], [-97, 33], [-97, 32]]] } }] }
    : { results: [1, 3, 5, 2].map(v => ({ layerId: 14, layerName: 'Forecast Fire Danger Map (01/01/2027)', attributes: { 'UniqueValue.Pixel Value': String(v) } })) };
    return { ok: true, json: async () => j }; };
  const mem = {}, storage = { getItem: (k) => mem[k] ?? null, setItem: (k, v) => { mem[k] = v; }, removeItem: (k) => { delete mem[k]; } };
  const r = await N.tfsCountyLevel('Sample County', { fetch, storage, proxy: null });
  assert.equal(r.n, 5); assert.equal(r.label, 'Extreme'); assert.equal(r.county, 'Sample');
  assert.equal(r.lo, 1); assert.equal(r.range, 'Low - Extreme');
  assert.equal(N.rangeText(2, 2), 'Moderate'); assert.equal(N.rangeText(1, 2), 'Low - Moderate');
  assert.ok(/NAME%3D'Sample'|NAME%3D%27Sample%27/.test(urls[0]), urls[0]);
  assert.ok(/esriGeometryMultipoint/.test(urls[1]) && /layers=all:14/.test(urls[1]));
});
await t('why line: which index drives the rating, and KBDI', () => {
  const V = { erc: { value: 60, n: 2 }, bi: { value: 70, n: 3, stations: ['Sample RAWS'], model: 'TFS fuel model V/Y' }, kbdi: { value: 590 } };
  const w = N.whyText(V);
  assert.ok(/Driven by Burning Index \(75-89th percentile\) more than ERC \(50-74th percentile\)/.test(w), w);
  assert.ok(/KBDI 590 \(burn ban guideline is 575\)/.test(w) && /From TFS fuel model V\/Y/.test(w) === false || /From/.test(w), w);
  assert.ok(/heavy fuels/.test(N.whyText({ erc: { n: 4 }, bi: { n: 2 } })));
  assert.equal(N.whyText({}), '');
  assert.ok(!/—/.test(w));
});
console.log(`nfdrs: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
