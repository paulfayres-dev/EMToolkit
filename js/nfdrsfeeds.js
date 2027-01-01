// Fire danger data (NFDRS): ERC, BI, their percentile classes, fuel moisture,
// fuel dryness, KBDI, the forecast fire danger level and the 7-day
// Significant Fire Potential, read from the agencies that publish them.
//
// Parsers are pure (no network, no DOM) so they can be tested. Fetchers try
// the source straight from the browser first, then the toolkit's read-only
// proxy (supabase/functions/firedata). When every path fails the value is
// returned as { na: true, msg: 'not available: <source> did not answer' } and
// the page leaves the field for the user to type. Nothing here makes up a value.
//
// Sources (checked live 2026-12-10, see research notes):
//   Texas A&M Forest Service (TFS), Texas only, fuel model V/Y:
//     twcgis FireDangerMaps MapServer: station layer 12 (forecast) with
//       coordinates, identify on raster layers 14 (fire danger), 15 (fuel
//       dryness), 16 (ERC percentile class), 17 (1-h FM %), 18/19 (10/100-h
//       FM percentile class), 20 (BI percentile class). Sends CORS for an Origin.
//     twc.tamu.edu/tfs/rawsd: tx_nfdr_fcst.csv (station table, nightly about
//       8 PM CT) and Forecast_Fire_Danger_Day_2/3.kmz. No CORS: proxy only.
//   USFS FEMS (national, replaced WIMS), fuel model Y: the no-login daily
//     summary CSV (5 days observed, 7 days forecast) and the no-key GraphQL
//     (station list, percentile levels 2006-2025).
//   NWCG Predictive Services 7-day Significant Fire Potential, layers 0-6.
//
// TFS V/Y values and FEMS fuel model Y values are different numbers for the
// same station. They are never mixed in one value: every value carries its
// family ('TFS' or 'FEMS'), its model, source, station and date, and a class
// is only ever worked out from the same family as its value.
import { SUPABASE_URL } from './cloud.js';

// ── sources ─────────────────────────────────────────────────────────────
export const TFS_BASE = 'https://twc.tamu.edu/tfs/rawsd/';
export const TFS_CSV = { fcst: `${TFS_BASE}tx_nfdr_fcst.csv`, obs: `${TFS_BASE}tx_nfdr_obs.csv` };
export const tfsKmzUrl = (day) => `${TFS_BASE}Forecast_Fire_Danger_Day_${day}.kmz`;
export const TFS_MS = 'https://twcgis.tamu.edu/arcgis/rest/services/FireDanger/FireDangerMaps/MapServer';
export const FEMS_CSV = 'https://fems.fs2c.usda.gov/api/ext-climatology/download-nfdr-daily-summary/';
export const FEMS_GQL = 'https://fems.fs2c.usda.gov/api/climatology/graphql';
export const SFP_MS = 'https://fsapps.nwcg.gov/psp/arcgis/rest/services/npsg/outlooks_forecast/MapServer';
export const PROXY = `${SUPABASE_URL}/functions/v1/firedata`;
/** Pages a person can open to check a value. */
export const PAGES = {
  tfs: 'https://twc.tamu.edu/tfs/rawsd/',
  fems: 'https://fems.fs2c.usda.gov/',
  sfp: 'https://fsapps.nwcg.gov/psp/npsg/forecast/',
};
export const SRC = {
  tfsMap: 'Texas A&M Forest Service fire danger map',
  tfsStations: 'Texas A&M Forest Service station forecast',
  tfsCsv: 'Texas A&M Forest Service station table',
  tfsKmz: 'Texas A&M Forest Service forecast map',
  fems: 'USFS FEMS daily NFDRS summary',
  femsPct: 'USFS FEMS percentile levels (2006-2025)',
  femsMeta: 'USFS FEMS station list',
  sfp: 'NWCG 7-day Significant Fire Potential',
};
export const MODEL = { TFS: 'TFS fuel model V/Y', FEMS: 'FEMS fuel model Y' };
/** The GraphQL queries (the proxy builds the same ones; it never takes a query from the caller). */
export const GQL_META = '{ stationMetaData(networkName:"RAWS", per_page:5000){ data{ station_id station_name latitude longitude state station_status } } }';
export const gqlPct = (id) => `{ percentileLevels(stationIds:"${id}", fuelModel:Y, percentileLevels:"3,10,25,50,75,90,97", climatology:{startYear:"2006",endYear:"2025",startMonthDay:"01-01",endMonthDay:"12-31",startHour:"0",endHour:"24"}){ data{ station_id energy_release_component burning_index one_hr_tl_fuel_moisture ten_hr_tl_fuel_moisture hun_hr_tl_fuel_moisture thou_hr_tl_fuel_moisture kbdi } } }`;

// ── classes ─────────────────────────────────────────────────────────────
export const LEVEL_NAMES = ['Low', 'Moderate', 'High', 'Very High', 'Extreme'];
export const levelName = (n) => LEVEL_NAMES[n - 1] || '';
/** "Level 3 High" (the user's level names). */
export const levelText = (n) => (LEVEL_NAMES[n - 1] ? `Level ${n} ${LEVEL_NAMES[n - 1]}` : '');
/** ERC and BI percentile classes 1 to 5 (TFS map legends). */
export const PCT_BANDS = ['0-49', '50-74', '75-89', '90-96', '97+'];
/** Fuel moisture percentile classes 1 to 5: lower percentile is drier. */
export const FM_BANDS = ['51-100', '26-50', '11-25', '4-10', '3 and below'];
export const DRYNESS = ['Above Normal Moisture', 'Normal Moisture', 'Dry', 'Critical Dry', 'Extremely Dry'];
export const ADJ = { L: 1, M: 2, H: 3, VH: 4, E: 5 };
export const SFP_WORDS = { 0: 'No data', 1: 'Moist', 2: 'Dry', 3: 'Very dry' };
export const SFP_COLORS = { 0: '#bdbdbd', 1: '#8fc98f', 2: '#f2e46b', 3: '#d8b483' };
export const SFP_TRIGGERS = { CRITICAL: 'High-risk burn environment', IGNITION: 'High-risk ignition trigger' };
/** A class 1 to 5, or null. */
export const cls = (v) => { const n = num(v); return n != null && Number.isInteger(n) && n >= 1 && n <= 5 ? n : null; };
/** Percentile band words: "50-74th percentile", "97th percentile or above", "3rd percentile or below". */
export function bandWords(n, kind = 'pct') {
  if (!cls(n)) return '';
  if (kind === 'fm') return n === 5 ? '3rd percentile or below' : `${FM_BANDS[n - 1]}th percentile`;
  return n === 5 ? '97th percentile or above' : `${PCT_BANDS[n - 1]}th percentile`;
}
/** Class of a value from FEMS percentile levels. kind 'high' (ERC, BI: higher is worse) or 'low' (fuel moisture: lower is worse). */
export function classFromLevels(v, lv, kind = 'high') {
  const x = num(v); if (x == null || !lv) return null;
  if (kind === 'low') {
    const [p3, p10, p25, p50] = [lv[3], lv[10], lv[25], lv[50]].map(num);
    if ([p3, p10, p25, p50].some(p => p == null)) return null;
    return x <= p3 ? 5 : x <= p10 ? 4 : x <= p25 ? 3 : x <= p50 ? 2 : 1;
  }
  const [p50, p75, p90, p97] = [lv[50], lv[75], lv[90], lv[97]].map(num);
  if ([p50, p75, p90, p97].some(p => p == null)) return null;
  return x >= p97 ? 5 : x >= p90 ? 4 : x >= p75 ? 3 : x >= p50 ? 2 : 1;
}

// ── small helpers ───────────────────────────────────────────────────────
function num(v) {
  if (v === '' || v == null) return null;
  const n = typeof v === 'number' ? v : Number(String(v).trim());
  return Number.isFinite(n) ? n : null;
}
/** A measured value, with the -99 style "missing" codes dropped. */
const val = (v) => { const n = num(v); return n == null || n <= -90 ? null : n; };
const pad = (n) => String(n).padStart(2, '0');
const ymdUTC = (ms) => { const d = new Date(ms); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; };
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
/** "December 11, 2026" anywhere in a string to "2026-12-11". */
export function ymdFromWords(s) {
  const m = String(s || '').match(/(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),\s*(\d{4})/i);
  return m ? `${m[3]}-${pad(MONTHS.indexOf(m[1].toLowerCase()) + 1)}-${pad(m[2])}` : null;
}
/** "(12/10/2026)" in an ArcGIS layer name to "2026-12-10". */
const ymdFromSlash = (s) => { const m = String(s || '').match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/); return m ? `${m[3]}-${pad(m[1])}-${pad(m[2])}` : null; };
/** Great-circle distance in miles. */
export function miles(lat1, lon1, lat2, lon2) {
  const r = Math.PI / 180, dLat = (lat2 - lat1) * r, dLon = (lon2 - lon1) * r;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLon / 2) ** 2;
  return 3958.8 * 2 * Math.asin(Math.min(1, Math.sqrt(a)));
}
export const normState = (s) => { const t = String(s || '').trim().toUpperCase(); return t === 'TEXAS' ? 'TX' : /^[A-Z]{2}$/.test(t) ? t : ''; };
/** Station IDs typed in Settings: "419703, 419701" to ['419703', '419701']. */
export const parseStationList = (s) => [...new Set(String(s || '').split(/[\s,;]+/).map(x => x.trim()).filter(x => /^\d{4,9}$/.test(x)))];

// ── CSV ─────────────────────────────────────────────────────────────────
/** Rows of a CSV as arrays of strings (quoted fields allowed). */
export function csvRows(text) {
  const out = []; let row = [], f = '', q = false;
  const s = String(text || '').replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; continue; }
    if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(f); f = ''; if (row.some(x => x !== '')) out.push(row); row = []; }
    else f += c;
  }
  row.push(f); if (row.some(x => x !== '')) out.push(row);
  return out;
}
/** One TFS station record (CSV row or station layer attributes) in the toolkit's shape. */
export function tfsRow(o, geo = null) {
  const r = {
    family: 'TFS', id: String(o.sta_id ?? '').trim(), name: String(o.sta_nm ?? '').trim(), date: o.nfdr_dt || null, model: o.msgc || 'V/Y',
    network: o.network || '', netId: o.net_id || '',
    lat: geo ? geo.lat : val(o.lat), lon: geo ? geo.lon : val(o.long ?? o.lon),
    kbdi: val(o.kbdi), fm1: val(o.one_hr), fm10: val(o.ten_hr), fm100: val(o.hu_hr), fm1000: val(o.th_hr),
    fm10C: cls(o.ten_hr_p), fm100C: cls(o.hu_hr_p), fm1000C: cls(o.th_hr_p),
    erc: val(o.ec), ercC: cls(o.ec_p), bi: val(o.bi), biC: cls(o.bi_p),
    fdErc: cls(o.fd_ec) || ADJ[String(o.adj_ec || '').toUpperCase()] || null,
    fdBi: cls(o.fd_bi) || ADJ[String(o.adj_bi || '').toUpperCase()] || null,
    dry: cls(o.dry),
  };
  return r;
}
/** tx_nfdr_fcst.csv / tx_nfdr_obs.csv: { date, rows } with numbers. Throws if the columns are not the expected ones. */
export function parseTfsCsv(text) {
  const rows = csvRows(text); if (!rows.length) throw new Error('TFS station table: empty');
  const head = rows[0].map(h => h.trim().toLowerCase());
  for (const need of ['sta_id', 'sta_nm', 'nfdr_dt', 'ec', 'ec_p', 'bi', 'bi_p', 'hu_hr', 'hu_hr_p']) if (!head.includes(need)) throw new Error(`TFS station table: column ${need} missing`);
  const out = [];
  for (const r of rows.slice(1)) {
    const o = {}; head.forEach((h, i) => { o[h] = (r[i] ?? '').trim(); });
    if (!/^\d+$/.test(o.sta_id || '')) continue;
    out.push(tfsRow(o));
  }
  if (!out.length) throw new Error('TFS station table: no stations');
  const dates = out.map(r => r.date).filter(Boolean).sort();
  return { date: dates[dates.length - 1] || null, rows: out };
}
/** twcgis station layer (2 or 12) query with geometry: rows with lat/lon. */
export function parseStationLayer(j) {
  if (!j || j.error) throw new Error(`TFS station map: ${j?.error?.message || 'no answer'}`);
  const rows = (j.features || []).map(f => tfsRow(f.attributes || {}, f.geometry && Number.isFinite(f.geometry.y) ? { lat: f.geometry.y, lon: f.geometry.x } : null)).filter(r => r.id);
  if (!rows.length) throw new Error('TFS station map: no stations');
  return { rows };
}
const FEMS_COLS = { StationName: 'name', ObservationTime: 'date', NFDRType: 'type', FuelModel: 'model', '1HrFM': 'fm1', '10HrFM': 'fm10', '100HrFM': 'fm100', '1000HrFM': 'fm1000', KBDI: 'kbdi', GSI: 'gsi', IC: 'ic', ERC: 'erc', SC: 'sc', BI: 'bi', StationId: 'id' };
/** FEMS download-nfdr-daily-summary CSV: rows { family:'FEMS', id, name, date, type 'O'|'F', model, fm1..fm1000, kbdi, erc, bi }. Blank fields are null. */
export function parseFemsCsv(text) {
  const rows = csvRows(text); if (!rows.length) throw new Error('FEMS daily summary: empty');
  const head = rows[0].map(h => h.trim());
  for (const need of ['StationName', 'ObservationTime', 'NFDRType', 'FuelModel', 'ERC', 'BI', 'StationId']) if (!head.includes(need)) throw new Error(`FEMS daily summary: column ${need} missing`);
  const out = [];
  for (const r of rows.slice(1)) {
    const o = { family: 'FEMS' };
    head.forEach((h, i) => { const k = FEMS_COLS[h]; if (!k) return; const v = (r[i] ?? '').trim(); o[k] = ['name', 'date', 'type', 'model', 'id'].includes(k) ? v : val(v); });
    if (!/^\d+$/.test(o.id || '') || !/^\d{4}-\d{2}-\d{2}/.test(o.date || '')) continue;
    o.date = o.date.slice(0, 10);
    out.push(o);
  }
  return out;
}
/** FEMS stationMetaData: active stations [{ id, name, lat, lon, state }]. */
export function parseStationMeta(j) {
  if (j?.errors?.length) throw new Error(`FEMS station list: ${j.errors[0].message || 'error'}`);
  const d = j?.data?.stationMetaData?.data; if (!Array.isArray(d)) throw new Error('FEMS station list: no stations');
  return d.filter(s => s && (s.station_status == null || s.station_status === 'A') && Number.isFinite(+s.latitude) && Number.isFinite(+s.longitude))
    .map(s => ({ id: String(s.station_id), name: String(s.station_name || '').trim(), lat: +s.latitude, lon: +s.longitude, state: s.state || '' }));
}
const PCT_FIELDS = { energy_release_component: 'erc', burning_index: 'bi', one_hr_tl_fuel_moisture: 'fm1', ten_hr_tl_fuel_moisture: 'fm10', hun_hr_tl_fuel_moisture: 'fm100', thou_hr_tl_fuel_moisture: 'fm1000', kbdi: 'kbdi' };
/** FEMS percentileLevels: Map(station id, { erc: {3, 10, 25, 50, 75, 90, 97}, bi, fm1, fm10, fm100, fm1000, kbdi }). */
export function parsePercentileLevels(j) {
  if (j?.errors?.length) throw new Error(`FEMS percentile levels: ${j.errors[0].message || 'error'}`);
  const d = j?.data?.percentileLevels?.data; if (!Array.isArray(d)) throw new Error('FEMS percentile levels: no data');
  const m = new Map();
  for (const s of d) {
    const o = {};
    for (const [f, k] of Object.entries(PCT_FIELDS)) {
      const lv = s[f]; if (!lv) continue; o[k] = {};
      for (const [p, v] of Object.entries(lv)) { const pp = parseInt(p, 10), vv = num(v); if (Number.isFinite(pp) && vv != null) o[k][pp] = vv; }
    }
    m.set(String(s.station_id), o);
  }
  return m;
}

// ── TFS map identify ────────────────────────────────────────────────────
const LAYER = { county: 0, level: 14, dryness: 15, erc: 16, fm1: 17, fm10: 18, fm100: 19, bi: 20 };
export const IDENTIFY_LAYERS = [0, 14, 15, 16, 17, 18, 19, 20];
const pixel = (a = {}) => a['UniqueValue.Pixel Value'] ?? a['Colormap.Pixel Value'] ?? a['Pixel Value'] ?? a['Stretched.Pixel Value'];
/**
 * twcgis identify at a point: the Texas county (layer 0), the forecast fire
 * danger level (14), fuel dryness (15), ERC and BI percentile class (16, 20),
 * 10/100-h FM percentile class (18, 19) and 1-h FM percent (17), each with
 * its label, and the map date from the layer names. Missing layers are null.
 */
export function parseIdentify(j) {
  if (!j || j.error) throw new Error(`TFS fire danger map: ${j?.error?.message || 'no answer'}`);
  const by = new Map((j.results || []).map(r => [r.layerId, r]));
  const c = (id) => cls(pixel(by.get(id)?.attributes));
  const date = (id) => ymdFromSlash(by.get(id)?.layerName);
  const lv = c(LAYER.level), dr = c(LAYER.dryness), erc = c(LAYER.erc), bi = c(LAYER.bi), f10 = c(LAYER.fm10), f100 = c(LAYER.fm100);
  const f1raw = num(pixel(by.get(LAYER.fm1)?.attributes)), fm1 = f1raw != null && f1raw >= 1 && f1raw <= 60 ? f1raw : null;
  return {
    county: by.get(LAYER.county)?.attributes?.NAME || null,
    date: date(LAYER.level) || date(LAYER.erc) || date(LAYER.dryness) || null,
    level: lv ? { n: lv, label: levelName(lv) } : null,
    dryness: dr ? { n: dr, label: DRYNESS[dr - 1] } : null,
    erc: erc ? { n: erc, band: PCT_BANDS[erc - 1] } : null,
    bi: bi ? { n: bi, band: PCT_BANDS[bi - 1] } : null,
    fm10: f10 ? { n: f10, band: FM_BANDS[f10 - 1] } : null,
    fm100: f100 ? { n: f100, band: FM_BANDS[f100 - 1] } : null,
    fm1: fm1 != null ? { value: fm1 } : null,
  };
}

// ── NWCG 7-day Significant Fire Potential ───────────────────────────────
/** One day's SFP point query: { day, date, code, word, trigger, valid, psa, gacc } or null when the point is outside every area. */
export function parseSfpDay(j, day) {
  if (!j || j.error) throw new Error(`${SRC.sfp}: ${j?.error?.message || 'no answer'}`);
  const a = j.features?.[0]?.attributes; if (!a) return null;
  const code = num(a.drynesscode) ?? 0, type = String(a.type || '').trim().toUpperCase();
  return {
    day, date: Number.isFinite(+a.timestampdate) ? ymdUTC(+a.timestampdate) : null,
    code, word: SFP_WORDS[code] || 'No data', color: SFP_COLORS[code] || SFP_COLORS[0],
    trigger: SFP_TRIGGERS[type] ? { type, text: SFP_TRIGGERS[type] } : null,
    valid: +a.isvalid === 1, psa: a.nat_code || '', gacc: a.gacc || a.gacc_name || '',
  };
}
/** Days 1 to 7 from an array of layer answers (index 0 = Day 1). Entries that failed are null. */
export const parseSfp = (list) => list.map((j, i) => (j ? parseSfpDay(j, i + 1) : null));
/** "Very dry, CRITICAL trigger: high-risk burn environment" for a day. */
export const sfpText = (d) => (!d ? '' : !d.valid ? 'Not issued' : `${d.word}${d.trigger ? `, ${d.trigger.type} trigger: ${d.trigger.text.toLowerCase()}` : ''}`);

// ── nearest stations ────────────────────────────────────────────────────
/** The n stations nearest a point, each with distMi, nearest first. Stations without coordinates are left out. */
export function nearestStations(list, lat, lon, n = 3) {
  return (list || []).filter(s => Number.isFinite(+s.lat) && Number.isFinite(+s.lon))
    .map(s => ({ ...s, distMi: Math.round(miles(+lat, +lon, +s.lat, +s.lon) * 10) / 10 }))
    .sort((a, b) => a.distMi - b.distMi).slice(0, n);
}
/** The stations to use: the typed list in its order (those found), else the nearest n. */
export function pickStations(list, lat, lon, { ids = [], n = 3 } = {}) {
  const want = (ids || []).map(String);
  if (want.length) {
    const all = nearestStations(list, lat, lon, Infinity), byId = new Map(all.map(s => [String(s.id), s]));
    const noGeo = new Map((list || []).map(s => [String(s.id), s]));
    return { manual: true, stations: want.map(id => byId.get(id) || noGeo.get(id)).filter(Boolean), missing: want.filter(id => !noGeo.has(id)) };
  }
  return { manual: false, stations: nearestStations(list, lat, lon, n), missing: [] };
}

// ── KML (TFS Day 2 and 3) ───────────────────────────────────────────────
const coordsOf = (s) => String(s || '').trim().split(/\s+/).map(t => t.split(',').map(Number)).filter(p => Number.isFinite(p[0]) && Number.isFinite(p[1]));
function inRing(ring, x, y) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
/** The TFS fire danger class polygon a point falls in: { n, label, date } or null. */
export function kmlLevelAt(kml, lat, lon) {
  const t = String(kml || '');
  const date = ymdFromWords((t.match(/<Document[^>]*>\s*<name>([^<]*)<\/name>/) || [])[1] || (t.match(/<name>([^<]*)<\/name>/) || [])[1]);
  for (const pm of t.match(/<Placemark[\s\S]*?<\/Placemark>/g) || []) {
    const name = ((pm.replace(/<description>[\s\S]*?<\/description>/g, '').match(/<name>([^<]*)<\/name>/) || [])[1] || '').trim();
    const n = LEVEL_NAMES.findIndex(x => x.toLowerCase() === name.toLowerCase()) + 1; if (!n) continue;
    for (const poly of pm.match(/<Polygon>[\s\S]*?<\/Polygon>/g) || []) {
      const outer = coordsOf((poly.match(/<outerBoundaryIs>[\s\S]*?<coordinates>([\s\S]*?)<\/coordinates>/) || [])[1]);
      if (outer.length < 3 || !inRing(outer, lon, lat)) continue;
      const holes = [...poly.matchAll(/<innerBoundaryIs>[\s\S]*?<coordinates>([\s\S]*?)<\/coordinates>/g)].map(m => coordsOf(m[1]));
      if (holes.some(h => h.length >= 3 && inRing(h, lon, lat))) continue;
      return { n, label: LEVEL_NAMES[n - 1], date };
    }
  }
  return null;
}
/** The first file in a zip (KMZ) whose name matches re, as text. Uses the browser's DecompressionStream. */
export async function unzipText(bytes, re = /\.kml$/i) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('Not a zip file');
  const count = dv.getUint16(eocd + 10, true); let p = dv.getUint32(eocd + 16, true);
  for (let k = 0; k < count; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('Zip directory is damaged');
    const method = dv.getUint16(p + 10, true), size = dv.getUint32(p + 20, true);
    const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(b.subarray(p + 46, p + 46 + nl));
    p += 46 + nl + xl + cl;
    if (!re.test(name)) continue;
    const start = off + 30 + dv.getUint16(off + 26, true) + dv.getUint16(off + 28, true), data = b.subarray(start, start + size);
    if (method === 0) return new TextDecoder().decode(data);
    if (method !== 8) throw new Error('Unsupported zip compression');
    if (typeof DecompressionStream !== 'function') throw new Error('This browser cannot unzip');
    const out = await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer();
    return new TextDecoder().decode(out);
  }
  throw new Error('No KML in the KMZ');
}

// ── cache ───────────────────────────────────────────────────────────────
export const CACHE_PREFIX = 'emt:nfdrs:v1:';
/** Cache key for a source and its parameters (sorted, so the order never matters). */
export const cacheKey = (src, params = {}) => `${CACHE_PREFIX}${src}:${Object.keys(params).sort().map(k => `${k}=${params[k]}`).join('&')}`;
/** A place to three decimals (about 360 feet). */
export const placeKey = (lat, lon) => `${(+lat).toFixed(3)},${(+lon).toFixed(3)}`;
export const HOUR = 3600000;
const TTL = { twcgis: HOUR, fems: HOUR, sfp: HOUR, femsPct: 30 * 24 * HOUR, femsMeta: 7 * 24 * HOUR };
function ctParts(ms) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour % 24, mi: +p.minute };
}
const ctOffset = (ms) => { const p = ctParts(ms); return Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi) - Math.floor(ms / 60000) * 60000; };
/** The next time TFS posts new tables: 8:15 PM Central (they are stamped 8:00 PM). */
export function nextTfsUpdate(now = Date.now()) {
  const p = ctParts(now);
  let t = Date.UTC(p.y, p.m - 1, p.d, 20, 15) - ctOffset(now);
  if (t <= now) { const q = ctParts(now + 24 * HOUR); t = Date.UTC(q.y, q.m - 1, q.d, 20, 15) - ctOffset(now + 24 * HOUR); }
  return t;
}
function memStore() { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; }
const defaultStorage = () => { try { return globalThis.localStorage || memStore(); } catch { return memStore(); } };
export function cacheGet(storage, key, now = Date.now()) {
  try { const c = JSON.parse(storage.getItem(key) || 'null'); if (c && c.until > now) return c; } catch { /* none */ }
  return null;
}
export function cacheSet(storage, key, rec) { try { storage.setItem(key, JSON.stringify(rec)); } catch { /* full: fetch again next time */ } }

// ── fetching ────────────────────────────────────────────────────────────
/** Thrown when a source did not answer on any path. */
export class NotAvailable extends Error {
  constructor(label, detail = '') { super(`not available: ${label} did not answer`); this.na = true; this.label = label; this.detail = detail; }
}
export const naValue = (label, detail = '') => ({ na: true, msg: `not available: ${label} did not answer`, detail });
const noDirect = new Set();   // sources whose direct fetch failed on this page (CORS or network): go straight to the proxy
export const _resetDirect = () => noDirect.clear();
function ctxOf(o = {}) {
  return { fetch: o.fetch || globalThis.fetch?.bind(globalThis), storage: o.storage || defaultStorage(), now: o.now || (() => Date.now()), proxy: o.proxy === undefined ? PROXY : o.proxy, direct: o.direct !== false, signal: o.signal };
}
async function fetchOnce(ctx, url, { as, timeout, method = 'GET', body = null, headers = {} }) {
  const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), timeout);
  if (ctx.signal) ctx.signal.addEventListener('abort', () => ctl.abort());
  try {
    const r = await ctx.fetch(url, { method, body, headers, signal: ctl.signal });
    if (!r.ok) throw new Error(`answered ${r.status}`);
    return as === 'text' ? await r.text() : as === 'bytes' ? new Uint8Array(await r.arrayBuffer()) : await r.json();
  } catch (e) { throw new Error(e.name === 'AbortError' ? 'no answer in time' : e.message || 'could not connect'); } finally { clearTimeout(tm); }
}
/**
 * Get one source: from the cache, else straight from the source, else the
 * proxy. parse() turns the answer into what is cached and returned; if it
 * throws (an ArcGIS error inside a 200), the next path is tried.
 * Returns { data, via: 'direct'|'proxy'|'cache', at (ISO, when fetched) }.
 */
export async function getSource(o, opts = {}) {
  const ctx = ctxOf(o), { src, label, url, proxyParams, as = 'json', timeout = 15000, method = 'GET', body = null, headers = {}, parse = (x) => x, ttl = HOUR, key, retries = 0 } = opts;
  const now = ctx.now();
  if (key) { const c = cacheGet(ctx.storage, key, now); if (c) return { data: c.data, via: 'cache', at: c.at, firstVia: c.via }; }
  const errs = [];
  const tryPath = async (how, u, init) => {
    for (let i = 0; i <= retries; i++) {
      try { return await parse(await fetchOnce(ctx, u, init)); } catch (e) { errs.push(`${how}: ${e.message}`); }
    }
    return undefined;
  };
  let data, via;
  if (ctx.direct && url && !noDirect.has(src)) {
    data = await tryPath('direct', url, { as, timeout, method, body, headers });
    if (data !== undefined) via = 'direct'; else noDirect.add(src);
  }
  if (data === undefined && ctx.proxy && proxyParams) {
    const q = new URLSearchParams({ src, ...proxyParams });
    data = await tryPath('proxy', `${ctx.proxy}?${q}`, { as, timeout: Math.max(timeout, 20000) });
    if (data !== undefined) via = 'proxy';
  }
  if (data === undefined) throw new NotAvailable(label, errs.join('; '));
  const at = new Date(ctx.now()).toISOString();
  if (key) cacheSet(ctx.storage, key, { data, via, at, until: typeof ttl === 'function' ? ttl(now) : now + ttl });
  return { data, via, at };
}

/** TFS map identify at a point (Texas only; outside Texas every layer comes back empty). */
export function tfsIdentify(lat, lon, o) {
  const la = (+lat).toFixed(4), lo = (+lon).toFixed(4);
  const url = `${TFS_MS}/identify?geometry=${lo},${la}&geometryType=esriGeometryPoint&sr=4326&layers=all:${IDENTIFY_LAYERS.join(',')}&tolerance=1&mapExtent=${+lo - 1},${+la - 1},${+lo + 1},${+la + 1}&imageDisplay=400,400,96&returnGeometry=false&f=json`;
  return getSource(o, { src: 'twcgis-identify', label: SRC.tfsMap, url, proxyParams: { lat: la, lon: lo }, parse: parseIdentify, ttl: TTL.twcgis, key: cacheKey('twcgis-identify', { at: placeKey(lat, lon) }) });
}
// ── the highest rating anywhere in a county ─────────────────────────────
const bboxOf = (rings) => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const r of rings) for (const [x, y] of r) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); } return [a, b, c, d]; };
/** Even-odd point in polygon over every ring (holes and islands both work). */
export function inRings(x, y, rings) {
  let inside = false;
  for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
/** Points on an even grid inside the rings, about max of them, never none. [[lon, lat], ...] */
export function gridInside(rings, max = 80) {
  const [a, b, c, d] = bboxOf(rings), w = c - a, h = d - b;
  if (!(w > 0 && h > 0)) return [];
  let step = Math.sqrt((w * h) / max), pts = [];
  for (let k = 0; k < 4; k++) {
    pts = [];
    for (let y = b + step / 2; y < d; y += step) for (let x = a + step / 2; x < c; x += step) if (inRings(x, y, rings)) pts.push([+x.toFixed(4), +y.toFixed(4)]);
    if (pts.length <= max * 1.25) break;
    step *= 1.15;
  }
  return pts.length ? pts : [[+((a + c) / 2).toFixed(4), +((b + d) / 2).toFixed(4)]];
}
/** "Low" when one level covers the county, else "Low - Moderate" from lowest to highest. */
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
export const rangeText = (lo, hi) => (!lo || lo === hi ? levelName(hi) : `${levelName(lo)} - ${levelName(hi)}`);
/**
 * Why the rating is what it is, in one line, from today's ERC, BI and KBDI:
 * "Driven by Burning Index (75-89th percentile) more than ERC (50-74th percentile): wind and fine fuels. KBDI 540 ..."
 * Returns '' when there is not enough to say.
 */
export function whyText(V = {}) {
  const e = V.erc && !V.erc.na ? V.erc : null, b = V.bi && !V.bi.na ? V.bi : null, k = V.kbdi && !V.kbdi.na ? V.kbdi : null;
  const pc = (x) => (x?.n ? bandWords(x.n) : '');
  const parts = [];
  if (e?.n && b?.n) {
    if (b.n > e.n) parts.push(`Driven by Burning Index (${pc(b)}) more than ERC (${pc(e)}): wind and fine fuel moisture are pushing it.`);
    else if (e.n > b.n) parts.push(`Driven by ERC (${pc(e)}) more than Burning Index (${pc(b)}): heavy fuels and seasonal dryness are pushing it.`);
    else parts.push(`ERC and Burning Index are both at the ${pc(e)}.`);
  } else if (e?.n || b?.n) parts.push(e?.n ? `ERC at the ${pc(e)}.` : `Burning Index at the ${pc(b)}.`);
  if (k && Number.isFinite(+k.value)) parts.push(`KBDI ${Math.round(+k.value)}${+k.value >= 575 ? ' (burn ban guideline is 575)' : ''}: drought adds fuel load to the dead fuels and raises ERC.`);
  const st = (e || b)?.stations?.[0], mdl = (e || b)?.model;
  if (parts.length && (st || mdl)) parts.push(`From ${[st, mdl].filter(Boolean).join(', ')}.`);
  return parts.join(' ');
}
/** One Texas county's outline from the TFS county layer: { county, rings }. */
export function tfsCountyShape(county, o) {
  const c = String(county || '').replace(/\s+county$/i, '').trim();
  if (!c) return Promise.reject(new Error('No county set.'));
  const url = `${TFS_MS}/${LAYER.county}/query?where=${encodeURIComponent(`NAME='${c.replace(/'/g, "''")}'`)}&outFields=NAME&returnGeometry=true&outSR=4326&maxAllowableOffset=0.005&f=json`;
  return getSource(o, { src: 'twcgis-county', label: SRC.tfsMap, url, ttl: 30 * 24 * HOUR, key: cacheKey('twcgis-county', { c: c.toLowerCase() }),
    parse: (j) => { if (!j || j.error) throw new Error(j?.error?.message || 'no answer'); const f = j.features?.[0]; if (!f?.geometry?.rings?.length) throw new Error(`no Texas county named ${c}`); return { county: f.attributes?.NAME || c, rings: f.geometry.rings }; } });
}
/** The fire danger classes from a multipoint identify on the level layer: { n (highest), counts, rated, date }. */
export function parseCountyLevels(j) {
  if (!j || j.error) throw new Error(`TFS fire danger map: ${j?.error?.message || 'no answer'}`);
  const hits = (j.results || []).filter(r => r.layerId === LAYER.level), counts = {};
  let n = null;
  for (const r of hits) { const v = cls(pixel(r.attributes)); if (v) { counts[v] = (counts[v] || 0) + 1; n = Math.max(n || 0, v); } }
  return { n, counts, rated: Object.values(counts).reduce((x, y) => x + y, 0), date: ymdFromSlash(hits[0]?.layerName) || null };
}
/**
 * The highest forecast fire danger anywhere in a Texas county, from points
 * across the whole county on the TFS map. { county, n, label, counts, rated, points, date, at, via }.
 */
export async function tfsCountyLevel(county, o) {
  const sh = await tfsCountyShape(county, o), rings = sh.data.rings, pts = gridInside(rings, 80), [a, b, c, d] = bboxOf(rings);
  const geom = encodeURIComponent(JSON.stringify({ points: pts, spatialReference: { wkid: 4326 } }));
  const url = `${TFS_MS}/identify?geometry=${geom}&geometryType=esriGeometryMultipoint&sr=4326&layers=all:${LAYER.level}&tolerance=1&mapExtent=${a},${b},${c},${d}&imageDisplay=400,400,96&returnGeometry=false&f=json`;
  const r = await getSource(o, { src: 'twcgis-countymax', label: SRC.tfsMap, url, parse: parseCountyLevels, ttl: TTL.twcgis, key: cacheKey('twcgis-countymax', { c: sh.data.county.toLowerCase() }) });
  if (!r.data.n) throw new Error(`the TFS fire danger map has no level in ${sh.data.county} County`);
  const lo = Math.min(...Object.keys(r.data.counts).map(Number));
  return { county: sh.data.county, n: r.data.n, lo, label: levelName(r.data.n), range: rangeText(lo, r.data.n), counts: r.data.counts, rated: r.data.rated, points: pts.length, date: r.data.date, at: r.at, via: r.via };
}
/** TFS station forecast layer 12, with coordinates. */
export function tfsStations(o) {
  const url = `${TFS_MS}/12/query?where=1%3D1&outFields=*&returnGeometry=true&outSR=4326&f=json`;
  return getSource(o, { src: 'twcgis-stations', label: SRC.tfsStations, url, proxyParams: { layer: '12' }, parse: parseStationLayer, ttl: TTL.twcgis, key: cacheKey('twcgis-stations', { layer: 12 }) });
}
/** TFS station table (CSV). kind 'fcst' or 'obs'. Cached until the next 8 PM Central posting. */
export function tfsCsv(kind = 'fcst', o) {
  return getSource(o, { src: 'tfs-csv', label: SRC.tfsCsv, url: TFS_CSV[kind], proxyParams: { kind }, as: 'text', parse: parseTfsCsv, ttl: nextTfsUpdate, key: cacheKey('tfs-csv', { kind }) });
}
/** TFS Day 2 or 3 fire danger level at a point, from the KMZ. */
export function tfsKmzLevel(day, lat, lon, o) {
  return getSource(o, { src: 'tfs-kmz', label: `${SRC.tfsKmz}, Day ${day}`, url: tfsKmzUrl(day), proxyParams: { day: String(day) }, as: 'bytes',
    parse: async (bytes) => ({ hit: kmlLevelAt(await unzipText(bytes), lat, lon) }), ttl: nextTfsUpdate, key: cacheKey('tfs-kmz', { day, at: placeKey(lat, lon) }) });
}
const gql = (q) => JSON.stringify({ query: q });
/** FEMS RAWS station list (national). */
export function femsMeta(o) {
  return getSource(o, { src: 'fems-meta', label: SRC.femsMeta, url: FEMS_GQL, method: 'POST', body: gql(GQL_META), headers: { 'content-type': 'application/json' }, proxyParams: {}, timeout: 30000,
    parse: (j) => parseStationMeta(j).map(s => [s.id, s.name, s.lat, s.lon, s.state]), ttl: TTL.femsMeta, key: cacheKey('fems-meta') })
    .then(r => ({ ...r, data: r.data.map(([id, name, lat, lon, state]) => ({ id, name, lat, lon, state })) }));
}
/** FEMS daily summary for up to 10 stations: 5 days observed and 7 days forecast, fuel model Y. */
export function femsDaily(ids, o) {
  const list = ids.slice(0, 10).join(',');
  const url = `${FEMS_CSV}?dataset=all&presetDate=-5Days7Days&dataFormat=csv&stationIds=${list}&fuelModels=Y`;
  return getSource(o, { src: 'fems-csv', label: SRC.fems, url, proxyParams: { stations: list }, as: 'text', timeout: 30000, parse: parseFemsCsv, ttl: TTL.fems, key: cacheKey('fems-csv', { stations: list }) });
}
/** FEMS percentile levels for one station (fuel model Y, 2006-2025). The first run can take half a minute; cached 30 days. */
export function femsPercentiles(id, o) {
  return getSource(o, { src: 'fems-pct', label: SRC.femsPct, url: FEMS_GQL, method: 'POST', body: gql(gqlPct(id)), headers: { 'content-type': 'application/json' }, proxyParams: { station: String(id) }, timeout: 45000,
    parse: (j) => { const m = parsePercentileLevels(j); const v = m.get(String(id)); if (!v) throw new Error('no levels for the station'); return v; }, ttl: TTL.femsPct, key: cacheKey('fems-pct', { station: id }) });
}
/** NWCG SFP for Day 1 to 7 at a point. Each day is tried twice (the server is unreliable). */
export async function sfp7(lat, lon, o) {
  const la = (+lat).toFixed(4), lo = (+lon).toFixed(4);
  const one = (d) => getSource(o, { src: 'sfp', label: `${SRC.sfp}, Day ${d}`, retries: 1, timeout: 12000, proxyParams: { day: String(d), lat: la, lon: lo },
    url: `${SFP_MS}/${d - 1}/query?geometry=${lo}%2C${la}&geometryType=esriGeometryPoint&inSR=4326&spatialRel=esriSpatialRelIntersects&outFields=*&returnGeometry=false&f=json`,
    parse: (j) => ({ day: parseSfpDay(j, d) }), ttl: TTL.sfp, key: cacheKey('sfp', { day: d, at: placeKey(lat, lon) }) });
  const got = await Promise.all([1, 2, 3, 4, 5, 6, 7].map(d => one(d).then(r => ({ ...r, data: r.data.day }), e => ({ err: e }))));
  if (got.every(g => g.err)) throw got[0].err;
  return got;
}

// ── putting it together ────────────────────────────────────────────────
const stationLabel = (s) => `${s.name || 'Station'} (${s.id}${s.distMi != null ? `, ${s.distMi} mi` : ''})`;
/** A value with everything needed to label it. */
function mk(value, { n = null, label = '', source, url, stations = [], family = null, model = null, valid = null, at, via, how = 'station', note = '' }) {
  return { value, n, label, source, url, stations, family, model, valid, fetchedAt: at, via, how, note };
}
/** A local calendar date (YYYY-MM-DD). */
const localYmd = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

/**
 * Today's fire danger values for a place.
 * opts: { lat, lon, state ('TX' or other; blank = find out from the TFS map),
 *         stations (typed IDs, in order; blank = the nearest n), n (3),
 *         today (YYYY-MM-DD), fetch, storage, now, proxy, direct }
 * Returns { texas, place, fetchedAt, values: { level, erc, bi, fm1, fm10, fm100,
 * fm1000, dryness, kbdi, sfp }, days: [...], sfpDays: [...], stations: [...],
 * notes: [...] }. Each value is { value, n, label, source, url, stations,
 * family, model, valid, fetchedAt, via } or { na: true, msg }.
 */
export async function fireDangerToday(opts = {}) {
  const { lat, lon, n = 3 } = opts, ctx = ctxOf(opts);
  if (!Number.isFinite(+lat) || !Number.isFinite(+lon)) throw new Error('Set the place first (latitude and longitude).');
  const today = opts.today || localYmd(ctx.now()), ids = parseStationList(Array.isArray(opts.stations) ? opts.stations.join(',') : opts.stations);
  const out = { place: { lat: +lat, lon: +lon, state: normState(opts.state) }, texas: false, today, fetchedAt: new Date(ctx.now()).toISOString(), values: {}, days: [], sfpDays: [], stations: [], notes: [], family: null };
  const V = out.values, st = out.place.state;
  // Texas or not: the state if known, else whether the TFS map has a Texas county here.
  let idf = null, idfErr = null;
  if (!st || st === 'TX') { try { idf = await tfsIdentify(lat, lon, ctx); } catch (e) { idfErr = e; } }
  out.texas = st ? st === 'TX' : !!idf?.data?.county;
  if (!st && !idf) out.notes.push(`Could not tell whether this place is in Texas (${idfErr?.message || 'no answer'}); national FEMS data is used.`);
  const sfpJob = sfp7(lat, lon, ctx).then(r => r, e => ({ err: e }));

  if (out.texas) {
    const I = idf?.data, ia = { source: SRC.tfsMap, url: PAGES.tfs, family: 'TFS', model: MODEL.TFS, valid: I?.date || null, at: idf?.at, via: idf?.via, how: 'area', stations: [] };
    const naI = naValue(SRC.tfsMap, idfErr?.detail || '');
    V.level = I?.level ? mk(I.level.n, { ...ia, n: I.level.n, label: I.level.label, note: `County-area forecast fire danger${I.county ? `, ${I.county} County` : ''}` }) : I ? { na: true, msg: 'not available: the TFS fire danger map has no level at this place' } : naI;
    // The rating for the jurisdiction is the highest anywhere in its county, not the one at a single point.
    const cty = opts.county || I?.county;
    if (opts.countyMax && cty) {
      try {
        const cm = await tfsCountyLevel(cty, ctx);
        out.countyMax = cm;
        V.level = mk(cm.n, { ...ia, n: cm.n, label: cm.range, valid: cm.date || ia.valid, at: cm.at, via: cm.via, how: 'county-max', note: `Forecast fire danger across ${cm.county} County (${cm.rated} points): ${cm.range}` });
        V.level.lo = cm.lo;
      } catch (e) { out.notes.push(`Could not check the whole county (${e.message}); the rating at the county's center is used.`); }
    }
    V.dryness = I?.dryness ? mk(I.dryness.label, { ...ia, n: I.dryness.n, label: I.dryness.label }) : null;
    out.area = I ? { county: I.county, erc: I.erc, bi: I.bi, fm10: I.fm10, fm100: I.fm100, fm1: I.fm1, date: I.date, at: idf.at } : null;
    // Station values: TFS only (layer 12, else the CSV). If neither answers, FEMS for all of them.
    let rows = null, how = null, rowsAt = null, rowsVia = null, valid = I?.date || null; const errs = [];
    try { const r = await tfsStations(ctx); rows = r.data.rows; how = SRC.tfsStations; rowsAt = r.at; rowsVia = r.via; } catch (e) { errs.push(e); }
    if (!rows) {
      try {
        const r = await tfsCsv('fcst', ctx); rows = r.data.rows; how = SRC.tfsCsv; rowsAt = r.at; rowsVia = r.via; valid = r.data.date || valid;
        // the table has no coordinates: take them from the FEMS station list where the IDs match
        if (!ids.length) { try { const m = new Map((await femsMeta(ctx)).data.map(s => [s.id, s])); rows = rows.map(x => ({ ...x, lat: m.get(x.id)?.lat ?? null, lon: m.get(x.id)?.lon ?? null })); } catch (e) { errs.push(e); } }
      } catch (e) { errs.push(e); }
    }
    const pick = rows ? pickStations(rows, lat, lon, { ids, n }) : null;
    if (pick && pick.missing.length) out.notes.push(`Not in the TFS station list: ${pick.missing.join(', ')}.`);
    const prim = pick?.stations.find(s => s.erc != null || s.bi != null);
    if (prim) {
      out.family = 'TFS';
      out.stations = pick.stations.map(s => ({ id: s.id, name: s.name, distMi: s.distMi ?? null, network: s.network, used: s === prim, family: 'TFS', manual: pick.manual }));
      const base = { source: how, url: PAGES.tfs, family: 'TFS', model: `TFS fuel model ${prim.model || 'V/Y'}`, valid: prim.date || valid, at: rowsAt, via: rowsVia, stations: [stationLabel(prim)] };
      V.erc = prim.erc != null ? mk(prim.erc, { ...base, n: prim.ercC, label: prim.ercC ? bandWords(prim.ercC) : '' }) : naValue(`${how} (ERC at ${prim.name})`);
      V.bi = prim.bi != null ? mk(prim.bi, { ...base, n: prim.biC, label: prim.biC ? bandWords(prim.biC) : '' }) : naValue(`${how} (BI at ${prim.name})`);
      V.fm1 = prim.fm1 != null ? mk(prim.fm1, { ...base, note: 'No 1-hour percentile class in the TFS table' }) : null;
      for (const k of ['fm10', 'fm100', 'fm1000']) V[k] = prim[k] != null ? mk(prim[k], { ...base, n: prim[`${k}C`], label: prim[`${k}C`] ? bandWords(prim[`${k}C`], 'fm') : '' }) : null;
      V.kbdi = prim.kbdi != null ? mk(prim.kbdi, { ...base, note: 'Station KBDI (not a county average)' }) : null;
      if (!V.dryness && prim.dry) V.dryness = mk(DRYNESS[prim.dry - 1], { ...base, n: prim.dry, label: DRYNESS[prim.dry - 1] });
      // The map did not answer: work the level out from the stations' own ERC and BI percentile classes,
      // the higher of the two at each station, lowest to highest across the stations near the county.
      if (!V.level?.value) {
        const lv = pick.stations.map(s => Math.max(s.ercC || 0, s.biC || 0)).filter(Boolean);
        if (lv.length) {
          const hi = Math.max(...lv), lo = Math.min(...lv);
          V.level = mk(hi, { ...base, valid: base.valid || today, n: hi, label: rangeText(lo, hi), how: 'computed', stations: pick.stations.filter(s => s.ercC || s.biC).map(stationLabel), note: `Computed from ERC and BI percentile classes at ${plural(lv.length, 'station')} near here (the higher of the two at each)${base.valid ? '' : ', taken as today\'s forecast because the station table gives no date'}; the county-area map did not answer` });
          V.level.lo = lo;
        }
      }
      if (!V.level?.value && prim.fdBi) V.level = mk(prim.fdBi, { ...base, n: prim.fdBi, label: levelName(prim.fdBi), how: 'station', note: `Station BI-based fire danger at ${prim.name}; the county-area map did not answer` });
      out.others = pick.stations.filter(s => s !== prim).map(s => ({ station: stationLabel(s), erc: s.erc, ercC: s.ercC, bi: s.bi, biC: s.biC, fm100: s.fm100, family: 'TFS' }));
    } else {
      out.notes.push(rows ? 'No TFS station near this place had ERC or BI; FEMS fuel model Y values are used instead.' : `TFS station data not available (${errs.map(e => e.message).join('; ')}); FEMS fuel model Y values are used instead.`);
      await femsFamily(out, { lat, lon, ids, n, today, ctx });
      // say that both families were tried
      for (const k of ['erc', 'bi', 'fm1', 'fm10', 'fm100', 'fm1000', 'kbdi']) if (V[k]?.na && !rows) V[k] = { ...V[k], msg: V[k].msg.replace(/^not available: /, `not available: ${SRC.tfsStations} did not answer; `) };
    }
    if (!V.dryness) V.dryness = I ? null : naI;
    // Day 2 and 3 levels from the KMZ (proxy: twc.tamu.edu sends no CORS header)
    const kd = await Promise.all([2, 3].map(d => tfsKmzLevel(d, lat, lon, ctx).then(r => ({ d, r }), e => ({ d, e }))));
    out.days = kd.map(({ d, r, e }) => (r ? (r.data.hit ? { day: d, date: r.data.hit.date, n: r.data.hit.n, label: r.data.hit.label, source: `${SRC.tfsKmz}, Day ${d}`, url: tfsKmzUrl(d), family: 'TFS', how: 'area', fetchedAt: r.at } : { day: d, na: true, msg: `not available: no Day ${d} level at this place` }) : { day: d, ...naValue(`${SRC.tfsKmz}, Day ${d}`) }));
  } else {
    await femsFamily(out, { lat, lon, ids, n, today, ctx });
  }

  const sf = await sfpJob;
  if (sf.err) { V.sfp = naValue(SRC.sfp); out.sfpDays = []; }
  else {
    out.sfpDays = sf.map((g, i) => (g.err ? { day: i + 1, ...naValue(`${SRC.sfp}, Day ${i + 1}`) } : g.data ? { ...g.data, fetchedAt: g.at, via: g.via } : { day: i + 1, na: true, msg: 'not available: no forecast area here' }));
    const d1 = out.sfpDays[0];
    V.sfp = d1 && !d1.na ? mk(d1.word, { n: d1.code, label: sfpText(d1), source: SRC.sfp, url: PAGES.sfp, valid: d1.date, at: d1.fetchedAt, via: d1.via, how: 'area', stations: d1.psa ? [`PSA ${d1.psa}`] : [], note: d1.gacc || '' }) : (d1 || naValue(SRC.sfp));
    if (V.sfp && !V.sfp.na) { V.sfp.trigger = d1.trigger; V.sfp.psa = d1.psa; V.sfp.valid7 = d1.valid; }
  }
  for (const k of ['level', 'erc', 'bi', 'fm1', 'fm10', 'fm100', 'fm1000', 'dryness', 'kbdi', 'sfp']) if (!V[k]) V[k] = { na: true, msg: 'not available from these sources' };
  return out;
}

/** The FEMS (fuel model Y) values for the nearest or typed RAWS, with classes from that station's own percentile levels. */
async function femsFamily(out, { lat, lon, ids, n, today, ctx }) {
  const V = out.values; out.family = 'FEMS';
  let list = null;
  if (ids.length) list = ids.map(id => ({ id, name: '' }));
  try { const m = (await femsMeta(ctx)).data; const p = pickStations(m, lat, lon, { ids, n }); if (p.missing.length) out.notes.push(`Not in the FEMS station list: ${p.missing.join(', ')}.`); list = p.stations.length ? p.stations : list; } catch (e) { if (!list) { for (const k of ['erc', 'bi', 'fm1', 'fm10', 'fm100', 'fm1000', 'kbdi']) V[k] = naValue(SRC.femsMeta); if (!V.level) V.level = naValue(SRC.femsMeta); return; } }
  if (!list?.length) { for (const k of ['erc', 'bi', 'fm1', 'fm10', 'fm100', 'fm1000', 'kbdi']) V[k] = { na: true, msg: 'not available: no FEMS station found near this place' }; if (!V.level) V.level = V.erc; return; }
  let rows, r;
  try { r = await femsDaily(list.map(s => s.id), ctx); rows = r.data; } catch (e) { for (const k of ['erc', 'bi', 'fm1', 'fm10', 'fm100', 'fm1000', 'kbdi']) V[k] = naValue(SRC.fems); if (!V.level) V.level = naValue(SRC.fems); out.stations = list.map(s => ({ id: s.id, name: s.name, distMi: s.distMi ?? null, used: false, family: 'FEMS' })); return; }
  // Today's forecast row (F), else today's observed row (O), for the first station that has one.
  const rowFor = (id) => rows.find(x => x.id === id && x.date === today && x.type === 'F' && (x.erc != null || x.bi != null)) || rows.find(x => x.id === id && x.date === today && x.type === 'O' && (x.erc != null || x.bi != null));
  const prim = list.find(s => rowFor(s.id));
  out.stations = list.map(s => ({ id: s.id, name: s.name || rows.find(x => x.id === s.id)?.name || '', distMi: s.distMi ?? null, used: s === prim, family: 'FEMS', manual: !!ids.length }));
  if (!prim) { const msg = `not available: no FEMS fuel model Y values for ${today} at ${list.map(s => s.id).join(', ')}`; for (const k of ['erc', 'bi', 'fm1', 'fm10', 'fm100', 'fm1000', 'kbdi']) V[k] = { na: true, msg }; if (!V.level) V.level = { na: true, msg }; return; }
  const row = rowFor(prim.id); prim.name ||= row.name;
  let pct = null, pctErr = null;
  try { pct = (await femsPercentiles(prim.id, ctx)).data; } catch (e) { pctErr = e; out.notes.push(`${e.message}: percentile classes are left blank.`); }
  const kind = row.type === 'F' ? 'forecast' : 'observed';
  const base = { source: `${SRC.fems} (${kind})`, url: PAGES.fems, family: 'FEMS', model: MODEL.FEMS, valid: row.date, at: r.at, via: r.via, stations: [stationLabel(prim)] };
  const withC = (v, lv, kd) => { const c = pct ? classFromLevels(v, lv, kd) : null; return { n: c, label: c ? bandWords(c, kd === 'low' ? 'fm' : 'pct') : '', note: c ? `Class from ${SRC.femsPct}, same station and model` : pctErr ? 'Percentile class not available' : '' }; };
  V.erc = row.erc != null ? mk(row.erc, { ...base, ...withC(row.erc, pct?.erc, 'high') }) : { na: true, msg: `not available: FEMS gave no ERC for ${prim.id}` };
  V.bi = row.bi != null ? mk(row.bi, { ...base, ...withC(row.bi, pct?.bi, 'high') }) : { na: true, msg: `not available: FEMS gave no BI for ${prim.id}` };
  for (const k of ['fm1', 'fm10', 'fm100', 'fm1000']) V[k] = row[k] != null ? mk(row[k], { ...base, ...withC(row[k], pct?.[k], 'low') }) : null;
  V.kbdi = row.kbdi != null ? mk(row.kbdi, { ...base, note: 'Station KBDI (not a county average)' }) : null;
  // NFDRS level: only outside Texas, or in Texas when the TFS map gave none. Worked out from the ERC class, else the BI class.
  if (!V.level || V.level.na) {
    const c = V.erc?.n ? ['ERC', V.erc.n] : V.bi?.n ? ['BI', V.bi.n] : null;
    V.level = c ? mk(c[1], { ...base, n: c[1], label: levelName(c[1]), how: 'computed', note: `computed from FEMS ${c[0]} percentile (fuel model Y)` }) : { na: true, msg: `not available: no FEMS percentile class to work the level out from${pctErr ? ` (${pctErr.message})` : ''}` };
  }
  // the coming days for the same station, same model
  if (!out.texas) {
    out.days = rows.filter(x => x.id === prim.id && x.type === 'F' && x.date > today).sort((a, b) => a.date.localeCompare(b.date)).map((x, i) => {
      const c = pct ? (classFromLevels(x.erc, pct.erc, 'high') || classFromLevels(x.bi, pct.bi, 'high')) : null;
      return { day: i + 2, date: x.date, n: c, label: c ? levelName(c) : '', erc: x.erc, bi: x.bi, source: `${SRC.fems} (forecast)`, family: 'FEMS', model: MODEL.FEMS, how: 'computed', station: stationLabel(prim), fetchedAt: r.at };
    });
  }
  out.others = list.filter(s => s !== prim).map(s => { const x = rowFor(s.id); return { station: stationLabel({ ...s, name: s.name || x?.name }), erc: x?.erc ?? null, bi: x?.bi ?? null, fm100: x?.fm100 ?? null, family: 'FEMS' }; });
}

/** True when every station value in a result comes from one family (TFS or FEMS), and each class from the same family as its value. */
export function oneFamily(res) {
  const keys = ['erc', 'bi', 'fm1', 'fm10', 'fm100', 'fm1000', 'kbdi'];
  const fams = new Set(keys.map(k => res.values[k]).filter(v => v && !v.na && v.how === 'station').map(v => v.family));
  if (fams.size > 1) return false;
  return (res.others || []).every(o => !fams.size || fams.has(o.family));
}
/** "valid Thu, Dec 10" style words for a value's date, relative to today. */
export function whenWords(valid, today) {
  if (!valid) return 'date not given by the source';
  if (valid === today) return 'for today';
  const t = new Date(`${today}T12:00:00Z`).getTime(), v = new Date(`${valid}T12:00:00Z`).getTime(), d = Math.round((v - t) / 86400000);
  const pretty = new Date(`${valid}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' });
  return d === 1 ? `for tomorrow (${pretty})` : d === -1 ? `for yesterday (${pretty})` : `for ${pretty}`;
}
/** Short label for where a value came from: "TFS station forecast, TERRELL MUNI. APT. (419703, 4.1 mi), TFS fuel model V/Y, valid 2026-12-10". */
export function srcLine(v) {
  if (!v || v.na) return v?.msg || '';
  return [v.source, v.stations?.length ? v.stations.join('; ') : '', v.model || '', v.valid ? `valid ${v.valid}` : '', v.note || ''].filter(Boolean).join(', ');
}
