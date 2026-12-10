// Structure inventory: every structure in the county from the appraisal
// district's GIS or parcel export, so damage assessors can pick a structure and
// get its address and improvement value filled in. One point per parcel.
//
// Rows: {id, propId, address, city, value, yearBuilt, use, lat, lon}
//   value is the improvement (structure) value in dollars, not land or market value.
// Owner names are never kept: any column that looks like an owner, taxpayer,
// name or mailing column is dropped while the file is read, before anything else.
//
// The pure functions here work in Node with no DOM. The full list is cached in
// this browser's IndexedDB ('emt-structures'); the shared copy lives in the
// agency's 'structures' table on the server and is written only through the
// structures_import() function.

export const USES = [
  { id: 'residential', label: 'Residential', color: '#4cc9f0' },
  { id: 'mobile_home', label: 'Mobile home', color: '#ffd23f' },
  { id: 'multifamily', label: 'Multifamily', color: '#b388ff' },
  { id: 'commercial', label: 'Commercial', color: '#ff9f1c' },
  { id: 'industrial', label: 'Industrial', color: '#ff3b5c' },
  { id: 'public', label: 'Public or exempt', color: '#2ee6a6' },
  { id: 'agricultural', label: 'Agricultural or rural', color: '#9ccc65' },
  { id: 'other', label: 'Other', color: '#9fb0c3' },
];
const USE_IDS = new Set(USES.map(u => u.id));
export const FIELDS = [
  { id: 'propId', label: 'Property ID' },
  { id: 'address', label: 'Address' },
  { id: 'city', label: 'City' },
  { id: 'value', label: 'Improvement value' },
  { id: 'yearBuilt', label: 'Year built' },
  { id: 'use', label: 'Use or state code' },
  { id: 'lat', label: 'Latitude' },
  { id: 'lon', label: 'Longitude' },
];
export const STALE_DAYS = 365;

// ── columns ─────────────────────────────────────────────────────────────
// A column is dropped if its name looks like a person's name or mailing data.
// Situs and street columns describe the property, not the owner, so they stay.
const OWNERISH = /owner|name|mail|taxpayer/i;
export function isOwnerColumn(col) {
  const c = String(col);
  if (!OWNERISH.test(c)) return false;
  if (/owner|mail|taxpayer/i.test(c)) return true;
  return !/situs|street|^st_?name$|strt/i.test(c);
}
const norm = (c) => String(c).toLowerCase().replace(/[^a-z0-9]/g, '');
// Per field, patterns in priority order, tested against the normalized column name.
const GUESS = {
  propId: [/^propid$/, /^propertyid$/, /^prop(erty)?(id|num|no|number)$/, /^(account|acct)(id|num|no|number)?$/, /^(geo|quickref|ref)id$/, /^parcel(id|num|no|number)?$/, /^pid$/, /propid/, /account|acct/, /parcel/],
  address: [/^situs$/, /^situs(addr|address|full|fulladdr|fulladdress)$/, /^(site|prop|property|full|physical)?(addr|address)$/, /^situs.*addr/, /^location$/, /address|addr/],
  city: [/^situscity$/, /^city$/, /^(site|prop|property)city$/, /city/, /^(town|municipality)$/],
  value: [/^imprvval$/, /^imprval$/, /^impval$/, /^improvementvalue$/, /^imprv(val|value|mktval|hsval|nhsval)?$/, /^improvements?$/, /^(bldg|building)(val|value)$/, /^imprvmkt/, /imprv|impr(?!.*land)|improvement/, /^(bldg|building)/],
  yearBuilt: [/^yrblt$/, /^yearbuilt$/, /^yrbuilt$/, /^(act|actual)?(yr|year)(blt|built)$/, /^eff(ective)?(yr|year)(blt|built)$/, /(yr|year).*(blt|built)/, /^yearbuil/],
  use: [/^statecode$/, /^statecd$/, /^(state|ptad|sptb)(class)?(code|cd)?$/, /^(imprv)?statecd$/, /statecode|statecd|sptb|ptad/, /^landuse(code|cd)?$/, /^(prop|property)?use(code|cd)?$/, /^usecode$/, /landuse|usecode|propertyuse/, /^(prop|property)?(class|type)(code|cd)?$/, /^use$/],
  lat: [/^lat$/, /^latitude$/, /^(point|centroid|cent|y)?lat(itude)?$/, /^(point|centroid|cent)y$/, /^y$/, /^ycoord(inate)?$/, /lat/],
  lon: [/^(lon|long|lng)$/, /^longitude$/, /^(point|centroid|cent|x)?(lon|long|lng)(itude)?$/, /^(point|centroid|cent)x$/, /^x$/, /^xcoord(inate)?$/, /lon|lng/],
};
const ADDR_NUM = [/^situs(num|no|number|stnum|streetnum|streetnumber|hsno|houseno)$/, /^(st|street|house|addr)(num|no|number)$/, /situs.*num/];
const ADDR_PRE = [/^situs(street)?(prefx|prefix|pre|dir|predir)$/, /^(street)?(prefx|prefix|predir)$/];
const ADDR_STR = [/^situs(street|st|strt)(name)?$/, /^(street|st|strt)(name)?$/, /^situsstreet$/];
const ADDR_SUF = [/^situs(street)?(sufix|suffix|suf|type|sttype)$/, /^(street)?(sufix|suffix|sttype)$/];

function pick(cols, pats, used) {
  for (const p of pats) { const c = cols.find(c => !used.has(c) && p.test(norm(c))); if (c) return c; }
  return '';
}
/** Guess which column holds each field. Returns {propId, address, ...}: column name, '' for none,
 *  or 'A + B + C' when the address is split over several situs columns. */
export function guessColumns(cols) {
  const used = new Set(), g = {};
  // Split situs address (number, prefix, street, suffix) is common in Texas appraisal exports.
  const parts = [ADDR_NUM, ADDR_PRE, ADDR_STR, ADDR_SUF].map(p => pick(cols, p, new Set()));
  for (const f of FIELDS.map(x => x.id)) {
    if (f === 'address' && parts[0] && parts[2]) {
      const full = pick(cols, GUESS.address.slice(0, 3), used);
      if (full) { g.address = full; used.add(full); continue; }
      g.address = parts.filter(Boolean).join(' + '); parts.forEach(p => p && used.add(p)); continue;
    }
    g[f] = pick(cols, GUESS[f], used); if (g[f]) used.add(g[f]);
  }
  return g;
}

// ── values ──────────────────────────────────────────────────────────────
const num = (v) => { if (v == null || v === '') return NaN; if (typeof v === 'number') return v; const s = String(v).replace(/[$,\s]/g, ''); return s === '' ? NaN : +s; };
const clean = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
function yearOf(v) { const n = Math.round(num(v)); return n >= 1700 && n <= 2100 ? n : null; }
const okLat = (v) => Number.isFinite(v) && v >= -90 && v <= 90 && v !== 0;
const okLon = (v) => Number.isFinite(v) && v >= -180 && v <= 180 && v !== 0;

/** Use from a Texas PTAD state code (A1, F1, M1, X...) or a free-text land use description. */
export function guessUse(code) {
  const raw = clean(code);
  if (!raw) return 'other';
  const low = raw.toLowerCase();
  if (USE_IDS.has(low)) return low;
  if (/^X[A-Z]?\d{0,2}$/i.test(raw.split(/[\s:-]/)[0])) return 'public';   // X, XV, XB...: exempt
  const m = /^([A-Za-z])(\d{0,2})(?![A-Za-z])/.exec(raw);
  if (m) {
    const L = m[1].toUpperCase(), d = m[2];
    if (L === 'A' && d === '2') return 'mobile_home';   // PTAD A2: mobile home on the owner's land
    if (L === 'A' || L === 'O') return 'residential';
    if (L === 'B') return 'multifamily';
    if (L === 'M') return 'mobile_home';
    if (L === 'F') return d === '2' ? 'industrial' : 'commercial';
    if (L === 'L') return d === '2' ? 'industrial' : 'commercial';
    if (L === 'D' || L === 'E') return 'agricultural';
    if (L === 'X') return 'public';
    if (L === 'S') return 'commercial';
    if (/^[CGHJKN]$/.test(L) && (d || raw.length <= 3 || /^[A-Za-z]\d*\s*[-:]/.test(raw))) return 'other';
  }
  if (/mobile|manufactured home|\bmh\b|trailer/.test(low)) return 'mobile_home';
  if (/apartment|multi|duplex|triplex|fourplex|quadplex|condo|townho/.test(low)) return 'multifamily';
  if (/single|residen|\bres\b|\bhouse|\bhome|dwelling/.test(low)) return 'residential';
  if (/industr|manufactur|warehouse|plant|factory|refiner/.test(low)) return 'industrial';
  if (/commerc|retail|office|store|shop|restaurant|hotel|motel|bank|business/.test(low)) return 'commercial';
  if (/exempt|public|church|school|government|\bcounty\b|\bcity\b|\bstate\b|federal|hospital|\bpark\b|cemetery/.test(low)) return 'public';
  if (/farm|ranch|agri|\bag\b|barn|rural|timber|pasture|crop/.test(low)) return 'agricultural';
  return 'other';
}

// ── reading files ───────────────────────────────────────────────────────
/** CSV (or tab, semicolon or pipe separated) to an array of string arrays. Handles quotes and CRLF. */
export function parseCsv(text) {
  text = String(text).replace(/^﻿/, '');
  const first = text.slice(0, text.search(/\r?\n|$/));
  const cand = [',', '\t', ';', '|'].map(d => [d, first.split(d).length]).sort((a, b) => b[1] - a[1]);
  const D = cand[0][1] > 1 ? cand[0][0] : ',';
  const out = []; let row = [], f = '', q = false;
  for (let i = 0, n = text.length; i < n; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c;
    } else if (c === '"' && f === '') q = true;
    else if (c === D) { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); f = ''; if (row.length > 1 || row[0] !== '') out.push(row); row = []; }
    else f += c;
  }
  if (f !== '' || row.length) { row.push(f); if (row.length > 1 || row[0] !== '') out.push(row); }
  return out;
}
/** Ring area-weighted centroid of a Polygon or MultiPolygon (outer rings). Returns [lon, lat] or null. */
export function centroid(geom) {
  if (!geom) return null;
  if (geom.type === 'Point') return geom.coordinates;
  const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.type === 'MultiPolygon' ? geom.coordinates : null;
  if (!polys) return null;
  let A = 0, X = 0, Y = 0, sx = 0, sy = 0, n = 0;
  for (const p of polys) {
    const r = p?.[0]; if (!r?.length) continue;
    let pa = 0, px = 0, py = 0;
    for (let i = 0; i < r.length; i++) {
      const [x0, y0] = r[i], [x1, y1] = r[(i + 1) % r.length], a = x0 * y1 - x1 * y0;
      pa += a; px += (x0 + x1) * a; py += (y0 + y1) * a; sx += x0; sy += y0; n++;
    }
    const sg = pa < 0 ? -1 : 1; A += sg * pa; X += sg * px; Y += sg * py;   // ring direction does not matter
  }
  if (!n) return null;
  if (Math.abs(A) < 1e-14) return [sx / n, sy / n];
  return [X / (3 * A), Y / (3 * A)];
}

/**
 * Read a CSV or GeoJSON export into structure rows.
 * mapping (optional) overrides the guessed column for any field: {field: column | '' | 'A + B'}.
 * Returns {rows, skipped, columns, guessed, mapping, dropped, kind}.
 */
export function parseFile(text, name = '', mapping = null) {
  const t = String(text ?? '').replace(/^﻿/, '');
  const geo = /\.(geo)?json$/i.test(name) || /^\s*[{[]/.test(t);
  let recs, allCols, geomOf = () => null;
  if (geo) {
    let j; try { j = JSON.parse(t); } catch { throw new Error('This file is not valid GeoJSON.'); }
    const feats = Array.isArray(j) ? j : j.type === 'FeatureCollection' ? j.features || [] : j.type === 'Feature' ? [j] : null;
    if (!feats) throw new Error('This GeoJSON has no features.');
    const seen = new Set();
    for (const f of feats) for (const k of Object.keys(f?.properties || {})) seen.add(k);
    allCols = [...seen];
    recs = feats.map(f => f?.properties || {});
    geomOf = (i) => feats[i]?.geometry || null;
  } else {
    const grid = parseCsv(t);
    if (!grid.length) throw new Error('This file is empty.');
    allCols = grid[0].map(c => clean(c));
    recs = grid.slice(1);
  }
  const dropped = allCols.filter(isOwnerColumn);
  const columns = allCols.filter(c => c && !isOwnerColumn(c));
  const at = new Map(allCols.map((c, i) => [c, i]));
  const guessed = guessColumns(columns);
  const M = { ...guessed };
  if (mapping) for (const [k, v] of Object.entries(mapping)) if (k in M) M[k] = v || '';
  // Never let a mapping reach an owner column.
  for (const k of Object.keys(M)) M[k] = String(M[k] || '').split(' + ').filter(c => columns.includes(c)).join(' + ');
  const get = geo ? (r, c) => r[c] : (r, c) => r[at.get(c)];
  const val = (r, spec) => spec ? spec.split(' + ').map(c => clean(get(r, c))).filter(Boolean).join(' ') : '';
  const rows = [], ids = new Set(); let skipped = 0;
  for (let i = 0; i < recs.length; i++) {
    const r = recs[i];
    let lat = NaN, lon = NaN;
    const c = geo ? centroid(geomOf(i)) : null;
    if (c) { lon = +c[0]; lat = +c[1]; }
    if (!okLat(lat) || !okLon(lon)) { lat = num(val(r, M.lat)); lon = num(val(r, M.lon)); }
    if (!okLat(lat) || !okLon(lon)) { skipped++; continue; }
    const propId = val(r, M.propId).slice(0, 60);
    let id = propId ? `p:${propId}` : `r:${i + 1}`;
    if (ids.has(id)) id = `${id}#${i + 1}`;
    ids.add(id);
    const v = num(val(r, M.value));
    rows.push({ id, propId, address: val(r, M.address).slice(0, 200), city: val(r, M.city).slice(0, 80), value: Number.isFinite(v) && v > 0 ? Math.round(v) : 0, yearBuilt: yearOf(val(r, M.yearBuilt)), use: guessUse(val(r, M.use)), lat: +lat.toFixed(6), lon: +lon.toFixed(6) });
  }
  return { rows, skipped, columns, guessed, mapping: M, dropped, kind: geo ? 'geojson' : 'csv' };
}

// ── index and lookups ───────────────────────────────────────────────────
const CELL = 0.005;          // degrees, about 1,800 ft north-south
const FT_PER_DEG = 364567;   // feet per degree of latitude
const R_FT = 20902231;       // earth radius, feet
export function feetBetween(lat1, lon1, lat2, lon2) {
  const r = Math.PI / 180, dLat = (lat2 - lat1) * r, dLon = (lon2 - lon1) * r;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLon / 2) ** 2;
  return 2 * R_FT * Math.asin(Math.min(1, Math.sqrt(a)));
}
const key = (ix, iy) => `${ix},${iy}`;
/** Grid index over the rows for nearest, within and search. */
export function makeIndex(rows) {
  const cells = new Map(), hay = new Array(rows.length);
  for (let i = 0; i < rows.length; i++) {
    const s = rows[i], k = key(Math.floor(s.lon / CELL), Math.floor(s.lat / CELL));
    let c = cells.get(k); if (!c) cells.set(k, c = []); c.push(s);
    hay[i] = `${s.address} ${s.city}`.toLowerCase();
  }
  return { rows, cells, hay };
}
/** Structures closest to a point, within maxFt, nearest first: [{s, ft}]. */
export function nearest(idx, lat, lon, { limit = 5, maxFt = 500 } = {}) {
  if (!idx || !Number.isFinite(+lat) || !Number.isFinite(+lon)) return [];
  lat = +lat; lon = +lon;
  const dLat = maxFt / FT_PER_DEG, dLon = dLat / Math.max(0.01, Math.cos(lat * Math.PI / 180));
  const x0 = Math.floor((lon - dLon) / CELL), x1 = Math.floor((lon + dLon) / CELL), y0 = Math.floor((lat - dLat) / CELL), y1 = Math.floor((lat + dLat) / CELL);
  const out = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
    const c = idx.cells.get(key(x, y)); if (!c) continue;
    for (const s of c) { const ft = feetBetween(lat, lon, s.lat, s.lon); if (ft <= maxFt) out.push({ s, ft: Math.round(ft) }); }
  }
  return out.sort((a, b) => a.ft - b.ft).slice(0, limit);
}
function inRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
/** Structures inside a polygon ring of [lon, lat] points (closed or open). */
export function within(idx, ring) {
  if (!idx || !Array.isArray(ring) || ring.length < 3) return [];
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (const [x, y] of ring) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); }
  const out = [];
  for (let x = Math.floor(a / CELL); x <= Math.floor(c / CELL); x++) for (let y = Math.floor(b / CELL); y <= Math.floor(d / CELL); y++) {
    const cell = idx.cells.get(key(x, y)); if (!cell) continue;
    for (const s of cell) if (s.lon >= a && s.lon <= c && s.lat >= b && s.lat <= d && inRing(s.lon, s.lat, ring)) out.push(s);
  }
  return out;
}
/** Case-insensitive search by address (all words must appear) or property ID. Best matches first. */
export function search(idx, text, limit = 10) {
  const q = clean(text).toLowerCase();
  if (!idx || !q) return [];
  const words = q.split(' ');
  const hits = [];
  for (let i = 0; i < idx.rows.length; i++) {
    const s = idx.rows[i], pid = s.propId.toLowerCase(), h = idx.hay[i];
    let score = -1;
    if (pid && pid === q) score = 0;
    else if (pid && pid.startsWith(q)) score = 1;
    else if (h.startsWith(q)) score = 2;
    else if (words.every(w => h.includes(w))) score = 3;
    if (score >= 0) hits.push([score, s]);
  }
  return hits.sort((a, b) => a[0] - b[0] || a[1].address.localeCompare(b[1].address, 'en', { numeric: true })).slice(0, limit).map(h => h[1]);
}

// ── summaries and export ────────────────────────────────────────────────
/** Age of the loaded set. Appraisal values change every year, so older than a year is stale. */
export function staleness(meta, now = Date.now()) {
  const t = Date.parse(meta?.loadedAt || '');
  if (!Number.isFinite(t)) return { days: null, stale: false };
  const days = Math.max(0, Math.floor((now - t) / 86400000));
  return { days, stale: days > STALE_DAYS };
}
export function stats(rows) {
  const byUse = {}; let value = 0;
  for (const s of rows || []) { byUse[s.use] = (byUse[s.use] || 0) + 1; value += +s.value || 0; }
  return { count: (rows || []).length, byUse, value };
}
// Quote when needed; text that starts like a spreadsheet formula gets a leading apostrophe.
const cell = (v) => {
  if (typeof v === 'number') return String(v);
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n']/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export function toCsv(rows) {
  const L = USES.reduce((o, u) => (o[u.id] = u.label, o), {});
  const out = [['Property ID', 'Address', 'City', 'Improvement value', 'Year built', 'Use', 'Latitude', 'Longitude'].join(',')];
  for (const s of rows || []) out.push([s.propId, s.address, s.city, s.value, s.yearBuilt ?? '', L[s.use] || 'Other', s.lat, s.lon].map(cell).join(','));
  return out.join('\r\n') + '\r\n';
}

// ── this browser's copy (IndexedDB) ─────────────────────────────────────
const DB = 'emt-structures', ST = 'kv';
function openDb() {
  return new Promise((res, rej) => {
    if (!globalThis.indexedDB) return rej(new Error('This browser cannot store the structure list (no IndexedDB).'));
    const q = indexedDB.open(DB, 1);
    q.onupgradeneeded = () => { if (!q.result.objectStoreNames.contains(ST)) q.result.createObjectStore(ST); };
    q.onsuccess = () => res(q.result);
    q.onerror = () => rej(q.error || new Error('Could not open the structure list storage.'));
    q.onblocked = () => rej(new Error('Close other tabs of this page and try again.'));
  });
}
/** The cached structures and their meta, or {rows: [], meta: null}. Never throws. */
export async function loadAll() {
  try {
    const db = await openDb();
    try {
      return await new Promise((res, rej) => {
        const tx = db.transaction(ST, 'readonly'), s = tx.objectStore(ST), rq = s.get('rows'), mq = s.get('meta');
        tx.oncomplete = () => res(mq.result && Array.isArray(rq.result) ? { rows: rq.result, meta: mq.result } : { rows: [], meta: null });
        tx.onerror = () => rej(tx.error);
      });
    } finally { db.close(); }
  } catch { return { rows: [], meta: null }; }
}
/** Replace this browser's copy. Pass no rows (or an empty list with null meta) to clear it. */
export async function saveAll(rows, meta) {
  const db = await openDb();
  try {
    await new Promise((res, rej) => {
      const tx = db.transaction(ST, 'readwrite'), s = tx.objectStore(ST);
      if (!rows?.length && !meta) { s.delete('rows'); s.delete('meta'); } else { s.put(rows || [], 'rows'); s.put({ ...meta, count: (rows || []).length }, 'meta'); }
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error || new Error('Could not save the structure list. The browser storage may be full.'));
      tx.onabort = () => rej(tx.error || new Error('Could not save the structure list. The browser storage may be full.'));
    });
  } finally { db.close(); }
}

// ── the agency's shared copy ────────────────────────────────────────────
const PAGE = 1000, CHUNK = 2000;
/** Server row to structure row. */
export function fromServer(r) {
  return { id: r.id, propId: r.prop_id || '', address: r.address || '', city: r.city || '', value: +r.value || 0, yearBuilt: r.year_built == null ? null : +r.year_built, use: USE_IDS.has(r.use_type) ? r.use_type : 'other', lat: +r.lat, lon: +r.lon };
}
/** Download the agency's shared set, save it as this browser's copy, and return it. */
export async function pullCloud(agencyId, onProgress) {
  const C = await import('./cloud.js');
  const raw = [];
  for (let from = 0; ; from += PAGE) {
    const page = await C.select('structures', q => q.eq('agency_id', agencyId).is('deleted_at', null).order('id').range(from, from + PAGE - 1));
    raw.push(...page);
    if (onProgress) onProgress(raw.length);
    if (page.length < PAGE) break;
  }
  const rows = raw.map(fromServer);
  const latest = raw.reduce((m, r) => (r.loaded_at && r.loaded_at > m ? r.loaded_at : m), '');
  const meta = { loadedAt: latest || new Date().toISOString(), pulledAt: new Date().toISOString(), source: raw[0]?.source || '', count: rows.length, fromCloud: true, agencyId };
  if (rows.length) await saveAll(rows, meta);
  return { rows, meta };
}
/** Replace the agency's shared set with these rows, in chunks of 2,000. Returns the number stored. */
export async function pushCloud(agencyId, rows, source, onProgress) {
  if (!rows?.length) throw new Error('There are no structures to share.');
  const C = await import('./cloud.js');
  const batch = crypto.randomUUID();
  let n = 0;
  for (let i = 0; i < rows.length; i += CHUNK) {
    const chunk = rows.slice(i, i + CHUNK).map(s => ({ propId: s.propId, address: s.address, city: s.city, value: s.value, yearBuilt: s.yearBuilt, use: s.use, lat: s.lat, lon: s.lon }));
    n += +(await C.rpc('structures_import', { aid: agencyId, batch, first: i === 0, src: String(source || '').slice(0, 200), rows: chunk })) || 0;
    if (onProgress) onProgress(Math.min(rows.length, i + CHUNK), rows.length);
  }
  return n;
}
