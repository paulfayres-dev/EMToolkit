// Field reports: report types, sources, analysis (duplicates, damage areas,
// estimated tracks) and export formats. No DOM code here so it can be tested in Node.
import { makeLocalFrame, haversine, compass, bearing } from './geo.js';

// Report types. `lsr` is the National Weather Service Local Storm Report event
// name where one exists; `mag` describes the magnitude field; `damage` marks
// types used for damage areas and track estimates.
export const TYPES = [
  { id: 'tornado', label: 'Tornado on ground', icon: '🌪', color: '#e0245e', group: 'Tornado', lsr: 'TORNADO', damage: true },
  { id: 'funnel', label: 'Funnel cloud', icon: '🌀', color: '#c2185b', group: 'Tornado', lsr: 'FUNNEL CLOUD' },
  { id: 'rotation', label: 'Wall cloud / rotation', icon: '☁', color: '#9c27b0', group: 'Tornado', lsr: 'WALL CLOUD' },
  { id: 'wind_dmg', label: 'Wind damage', icon: '💨', color: '#ff9f1c', group: 'Wind', lsr: 'TSTM WND DMG', damage: true },
  { id: 'wind_gust', label: 'Wind gust', icon: '🌬', color: '#ffb84d', group: 'Wind', lsr: 'TSTM WND GST', mag: { unit: 'mph', label: 'Gust (mph)' } },
  { id: 'trees', label: 'Trees down', icon: '🌳', color: '#6ab04c', group: 'Wind', lsr: 'TSTM WND DMG', damage: true },
  { id: 'hail', label: 'Hail', icon: '🧊', color: '#4cc9f0', group: 'Hail', lsr: 'HAIL', mag: { unit: 'in', label: 'Hail size (in)' } },
  { id: 'structure', label: 'Structure damage', icon: '🏚', color: '#ff5d3b', group: 'Damage', lsr: 'TSTM WND DMG', damage: true, level: true },
  { id: 'collapse', label: 'Structure collapse', icon: '🧱', color: '#b3001b', group: 'Damage', damage: true, level: true },
  { id: 'lines', label: 'Power lines down', icon: '⚡', color: '#ffd60a', group: 'Utilities', lsr: 'TSTM WND DMG', damage: true },
  { id: 'gas', label: 'Gas leak', icon: '⚠', color: '#f4a261', group: 'Utilities' },
  { id: 'road', label: 'Road blocked', icon: '🚧', color: '#e9c46a', group: 'Access' },
  { id: 'flood', label: 'Flooding', icon: '🌊', color: '#3a86ff', group: 'Flood', lsr: 'FLASH FLOOD', mag: { unit: 'ft', label: 'Water depth (ft)' }, level: true, flood: true },
  { id: 'rain', label: 'Heavy rain', icon: '🌧', color: '#5e9bff', group: 'Flood', lsr: 'HEAVY RAIN', mag: { unit: 'in', label: 'Rain total (in)' } },
  { id: 'rescue', label: 'Trapped / rescue needed', icon: '🆘', color: '#ff1744', group: 'Life safety', life: true },
  { id: 'water_rescue', label: 'Water rescue', icon: '🛟', color: '#2979ff', group: 'Life safety', life: true },
  { id: 'injury', label: 'Injuries', icon: '🚑', color: '#ff4d6d', group: 'Life safety', life: true },
  { id: 'fire', label: 'Fire', icon: '🔥', color: '#ff6b00', group: 'Fire / hazmat' },
  { id: 'hazmat', label: 'Hazmat release', icon: '☣', color: '#c6ff00', group: 'Fire / hazmat' },
  { id: 'other', label: 'Other', icon: '❔', color: '#8b9bb0', group: 'Other' },
];
export const TYPE = Object.fromEntries(TYPES.map(t => [t.id, t]));
export const typeOf = (id) => TYPE[id] || TYPE.other;

// Where the report came from. `trained` sources are weighted as more reliable
// when nothing has been confirmed yet; `lsr` is the NWS LSR source wording.
export const SOURCES = [
  { id: '911', label: '911 call', detail: 'Call or CAD number', trained: false, lsr: '911 CALL CENTER' },
  { id: 'fire', label: 'Fire / EMS radio', detail: 'Unit', trained: true, lsr: 'FIRE DEPT/RESCUE' },
  { id: 'le', label: 'Law enforcement radio', detail: 'Unit', trained: true, lsr: 'LAW ENFORCEMENT' },
  { id: 'ham', label: 'Amateur radio (ARES / RACES)', detail: 'Call sign', trained: true, lsr: 'AMATEUR RADIO' },
  { id: 'skywarn', label: 'SKYWARN spotter', detail: 'Call sign or spotter ID', trained: true, lsr: 'TRAINED SPOTTER' },
  { id: 'pda', label: 'Damage assessment team', detail: 'Team', trained: true, lsr: 'EMERGENCY MNGR' },
  { id: 'em', label: 'EOC / emergency management', detail: 'Position', trained: true, lsr: 'EMERGENCY MNGR' },
  { id: 'utility', label: 'Utility / public works', detail: 'Crew', trained: true, lsr: 'UTILITY COMPANY' },
  { id: 'public', label: 'Public (walk-in, phone)', detail: 'Callback (optional)', trained: false, lsr: 'PUBLIC' },
  { id: 'social', label: 'Social media', detail: 'Link or handle', trained: false, lsr: 'SOCIAL MEDIA' },
  { id: 'nws', label: 'National Weather Service', detail: 'Office', trained: true, lsr: 'NWS STORM SURVEY' },
];
export const SOURCE = Object.fromEntries(SOURCES.map(s => [s.id, s]));

// FEMA Preliminary Damage Assessment levels for structures.
export const DAMAGE = [
  { id: '', label: 'Not assessed' },
  { id: 'affected', label: 'Affected', hint: 'Cosmetic damage, still livable' },
  { id: 'minor', label: 'Minor', hint: 'Repairable, may be livable with repairs' },
  { id: 'major', label: 'Major', hint: 'Structural damage, not livable' },
  { id: 'destroyed', label: 'Destroyed', hint: 'Total loss' },
  { id: 'inaccessible', label: 'Inaccessible', hint: 'Cannot be reached to assess' },
];
export const DAMAGE_W = { '': 1, affected: 1, minor: 2, major: 3, destroyed: 4, inaccessible: 1 };
export const damageLabel = (id) => DAMAGE.find(d => d.id === (id || ''))?.label || id || 'Not assessed';

export const STATUS = [
  { id: 'unverified', label: 'Unverified' },
  { id: 'confirmed', label: 'Confirmed' },
  { id: 'duplicate', label: 'Duplicate' },
  { id: 'false', label: 'False / unfounded' },
];

// Assessment review. Old reports with no review field read as draft.
export const REVIEW = [
  { id: 'draft', label: 'Draft' },
  { id: 'complete', label: 'Complete' },
  { id: 'validated', label: 'Validated' },
  { id: 'returned', label: 'Returned' },
];
export const reviewState = (r) => (REVIEW.some(x => x.id === r?.review?.state) ? r.review.state : 'draft');
/** A damage assessment: from a damage assessment team, or carrying a damage level. */
export const isAssessment = (r) => r?.source === 'pda' || !!r?.damage;
/** A new review object. `by` is a typed name, never a verified identity. */
export function makeReview(state, { note = '', by = '', at = new Date().toISOString() } = {}) {
  return { state: REVIEW.some(x => x.id === state) ? state : 'draft', note: String(note || '').trim(), by: String(by || '').trim(), byVerified: false, at };
}
/** Reports that get the Structure step and the home (IA) details. */
export const wantsStructure = (type, source) => !!(TYPE[type]?.damage || TYPE[type]?.level || source === 'pda');

// Structure uses that are homes for FEMA Individual Assistance.
export const HOME_USES = ['residential', 'mobile_home', 'multifamily'];
/** The structure fields a report keeps. Never owner names. */
export function pickStructure(s) {
  if (!s) return null;
  const n = (v) => (v == null || v === '' || !isFinite(+v) ? null : +v);
  return { id: String(s.id ?? ''), propId: String(s.propId ?? ''), address: String(s.address ?? ''), city: String(s.city ?? ''), value: n(s.value), use: String(s.use || 'other'), yearBuilt: n(s.yearBuilt) };
}
/** Clean an IA details object: { tenure, primary, insured, waterIn }. */
export function cleanIA(ia) {
  if (!ia || typeof ia !== 'object') return null;
  const w = ia.waterIn === '' || ia.waterIn == null ? null : +ia.waterIn;
  const out = { tenure: ['own', 'rent'].includes(ia.tenure) ? ia.tenure : '', primary: ia.primary === true || ia.primary === false ? ia.primary : null,
    insured: ['yes', 'no', 'unsure'].includes(ia.insured) ? ia.insured : '', waterIn: isFinite(w) && w >= 0 ? Math.round(w * 10) / 10 : null };
  return out.tenure || out.primary != null || out.insured || out.waterIn != null ? out : null;
}

export const INCIDENT_TYPES = ['Severe weather', 'Tornado', 'Flood', 'Winter storm', 'Hurricane / tropical', 'Wildland fire', 'Hazmat', 'Earthquake', 'Other'];

/** Weight used by the density map: life-safety and heavier damage count more. */
export function weight(r) {
  if (r.status === 'false' || r.status === 'duplicate') return 0;
  const t = typeOf(r.type);
  let w = t.life ? 3 : t.damage ? 1 + (DAMAGE_W[r.damage || ''] - 1) * 0.75 : 0.6;
  if (r.status === 'confirmed') w *= 1.3;
  return +w.toFixed(2);
}

/** Reports that count for analysis (not false, not marked duplicate). */
export const counts = (r) => r.status !== 'false' && r.status !== 'duplicate';

export const tOf = (r) => Date.parse(r.observedAt || r.receivedAt || r.createdAt) || 0;

/**
 * Likely duplicates of `r`: same type group, within `dist` metres and `mins`
 * minutes of each other. Callers show these as a prompt, never auto-merge.
 */
export function duplicates(r, all, { dist = 300, mins = 30 } = {}) {
  if (r.lat == null) return [];
  const g = typeOf(r.type).group, t = tOf(r);
  return all.filter(o => o.id !== r.id && o.lat != null && counts(o) && typeOf(o.type).group === g
    && Math.abs(tOf(o) - t) <= mins * 60000 && haversine(r.lat, r.lon, o.lat, o.lon) <= dist)
    .map(o => ({ r: o, d: haversine(r.lat, r.lon, o.lat, o.lon) }))
    .sort((a, b) => a.d - b.d);
}

function hull(pts) {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
const area = (ring) => { let s = 0; for (let i = 0; i < ring.length; i++) { const a = ring[i], b = ring[(i + 1) % ring.length]; s += a[0] * b[1] - b[0] * a[1]; } return Math.abs(s) / 2; };

/**
 * Group damage reports into areas (DBSCAN: neighbours within `eps` metres,
 * at least `min` reports) and estimate a track for each elongated area.
 * Track: principal axis of the points; length along it, width across it
 * (5th-95th percentile); travel direction from the time order when the
 * reports are timed well enough to tell (|r| >= 0.5), otherwise left unknown.
 */
export function damageAreas(reports, { eps = 1500, min = 3, buffer = 200 } = {}) {
  const pts = reports.filter(r => r.lat != null && counts(r) && typeOf(r.type).damage);
  if (pts.length < min) return [];
  const lat0 = pts.reduce((s, r) => s + r.lat, 0) / pts.length, lon0 = pts.reduce((s, r) => s + r.lon, 0) / pts.length;
  const F = makeLocalFrame(lat0, lon0);
  const xy = pts.map(r => F.toENU(r.lon, r.lat));
  const lab = new Array(pts.length).fill(-2);
  const nb = (i) => { const o = []; for (let j = 0; j < xy.length; j++) if (Math.hypot(xy[i][0] - xy[j][0], xy[i][1] - xy[j][1]) <= eps) o.push(j); return o; };
  let c = 0;
  for (let i = 0; i < xy.length; i++) {
    if (lab[i] !== -2) continue;
    const N = nb(i);
    if (N.length < min) { lab[i] = -1; continue; }
    lab[i] = c;
    const q = [...N];
    while (q.length) {
      const j = q.pop();
      if (lab[j] === -1) lab[j] = c;
      if (lab[j] !== -2) continue;
      lab[j] = c;
      const M = nb(j);
      if (M.length >= min) q.push(...M);
    }
    c++;
  }
  const out = [];
  for (let k = 0; k < c; k++) {
    const idx = lab.map((l, i) => l === k ? i : -1).filter(i => i >= 0);
    const P = idx.map(i => xy[i]), R = idx.map(i => pts[i]);
    // Buffered hull: hull of small circles about each point.
    const ring = [];
    for (const [x, y] of hull(P)) for (let a = 0; a < 12; a++) ring.push([x + buffer * Math.cos(a * Math.PI / 6), y + buffer * Math.sin(a * Math.PI / 6)]);
    const H = hull(ring.length ? ring : P);
    const poly = [...H, H[0]].map(([x, y]) => F.toLngLat(x, y));
    // Principal axis.
    const mx = P.reduce((s, p) => s + p[0], 0) / P.length, my = P.reduce((s, p) => s + p[1], 0) / P.length;
    let sxx = 0, syy = 0, sxy = 0;
    for (const [x, y] of P) { sxx += (x - mx) ** 2; syy += (y - my) ** 2; sxy += (x - mx) * (y - my); }
    const th = 0.5 * Math.atan2(2 * sxy, sxx - syy);
    const ux = Math.cos(th), uy = Math.sin(th);
    const along = P.map(([x, y]) => (x - mx) * ux + (y - my) * uy);
    const across = P.map(([x, y]) => -(x - mx) * uy + (y - my) * ux);
    const pct = (a, q) => { const s = [...a].sort((m, n) => m - n); return s[Math.min(s.length - 1, Math.max(0, Math.round(q * (s.length - 1))))]; };
    const L = Math.max(...along) - Math.min(...along);
    const W = Math.max(pct(across, 0.95) - pct(across, 0.05), 0);
    const elong = W > 0 ? L / W : L > 0 ? 99 : 0;
    // Direction from time order.
    const ts = R.map(tOf);
    const tm = ts.reduce((s, t) => s + t, 0) / ts.length, am = along.reduce((s, a) => s + a, 0) / along.length;
    let num = 0, da = 0, dt = 0;
    for (let i = 0; i < ts.length; i++) { num += (along[i] - am) * (ts[i] - tm); da += (along[i] - am) ** 2; dt += (ts[i] - tm) ** 2; }
    const corr = da > 0 && dt > 0 ? num / Math.sqrt(da * dt) : 0;
    const known = Math.abs(corr) >= 0.5 && dt > 0;
    const sgn = known ? Math.sign(corr) : 1;
    let a0 = Math.min(...along), a1 = Math.max(...along);
    if (sgn < 0) [a0, a1] = [a1, a0];
    const p0 = F.toLngLat(mx + a0 * ux, my + a0 * uy), p1 = F.toLngLat(mx + a1 * ux, my + a1 * uy);
    const heading = bearing(p0[1], p0[0], p1[1], p1[0]);
    const span = (Math.max(...ts) - Math.min(...ts)) / 1000;
    const speed = known && span >= 300 ? L / span : null;
    const track = R.length >= 3 && L >= 1000 && elong >= 2.5;
    out.push({
      id: k, reports: R, n: R.length, polygon: poly, areaM2: area(H),
      worst: R.reduce((m, r) => Math.max(m, DAMAGE_W[r.damage || ''] || 0), 0),
      life: R.filter(r => typeOf(r.type).life).length,
      track: track ? { line: [p0, p1], length: L, width: W, heading, dirKnown: known, from: compass((heading + 180) % 360), to: compass(heading), speed, corr } : null,
      first: Math.min(...ts), last: Math.max(...ts),
    });
  }
  return out.sort((a, b) => b.n - a.n).map((a, i) => ({ ...a, name: String.fromCharCode(65 + (i % 26)) }));
}

// ── Exports ──────────────────────────────────────────────────────────────
export const csvCell = (v) => { const s = String(v ?? ''); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

export const CSV_COLS = ['seq', 'observedAt', 'receivedAt', 'type', 'magnitude', 'magUnit', 'magKind', 'damage', 'status', 'needsResponse', 'resolved', 'injured', 'trapped', 'fatalities', 'source', 'sourceDetail', 'enteredBy', 'location', 'lat', 'lon', 'usng', 'narrative', 'exercise', 'id', 'incidentId',
  'structureId', 'propId', 'structureAddress', 'structureCity', 'structureValue', 'structureUse', 'yearBuilt',
  'ownerOrRenter', 'primaryResidence', 'insured', 'waterInsideIn', 'reviewState', 'reviewNote', 'reviewBy', 'reviewByVerified', 'reviewAt'];
export function reportsCSV(reports, usngFn) {
  const rows = [CSV_COLS.join(',')];
  for (const r of reports) {
    const t = typeOf(r.type);
    const v = { ...r, type: t.label, source: SOURCE[r.source]?.label || r.source, magUnit: r.magnitude != null ? t.mag?.unit || '' : '',
      usng: r.lat != null && usngFn ? usngFn(r.lat, r.lon) : '', lat: r.lat?.toFixed(6), lon: r.lon?.toFixed(6),
      structureId: r.structure?.id, propId: r.structure?.propId, structureAddress: r.structure?.address, structureCity: r.structure?.city,
      structureValue: r.structure?.value, structureUse: r.structure?.use, yearBuilt: r.structure?.yearBuilt,
      ownerOrRenter: r.ia?.tenure, primaryResidence: r.ia?.primary == null ? '' : r.ia.primary ? 'yes' : 'no', insured: r.ia?.insured, waterInsideIn: r.ia?.waterIn,
      reviewState: isAssessment(r) ? reviewState(r) : '', reviewNote: r.review?.note, reviewBy: r.review?.by, reviewByVerified: r.review ? 'no' : '', reviewAt: r.review?.at };
    rows.push(CSV_COLS.map(k => csvCell(v[k])).join(','));
  }
  return rows.join('\r\n');
}

export function reportsGeoJSON(reports, areas = []) {
  const features = reports.filter(r => r.lat != null).map(r => ({
    type: 'Feature', geometry: { type: 'Point', coordinates: [+r.lon.toFixed(6), +r.lat.toFixed(6)] },
    properties: { kind: 'report', seq: r.seq, type: r.type, typeLabel: typeOf(r.type).label, observedAt: r.observedAt, receivedAt: r.receivedAt,
      magnitude: r.magnitude ?? null, damage: r.damage || null, status: r.status, source: r.source, sourceDetail: r.sourceDetail || null,
      injured: r.injured || 0, trapped: r.trapped || 0, fatalities: r.fatalities || 0, location: r.location || null, narrative: r.narrative || '', exercise: !!r.exercise, id: r.id,
      structure: r.structure || null, ia: r.ia || null, review: isAssessment(r) ? { ...(r.review || {}), state: reviewState(r) } : null },
  }));
  for (const a of areas) {
    features.push({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [a.polygon] }, properties: { kind: 'damage-area', name: `Area ${a.name}`, reports: a.n, note: 'Outline of clustered damage reports, not a surveyed boundary' } });
    if (a.track) features.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: a.track.line },
      properties: { kind: 'estimated-track', name: `Area ${a.name} track`, lengthM: Math.round(a.track.length), widthM: Math.round(a.track.width), heading: Math.round(a.track.heading), directionKnown: a.track.dirKnown, note: 'Estimated from report locations, not an NWS damage survey' } });
  }
  return { type: 'FeatureCollection', features };
}

export function reportsKML(reports, title) {
  const e = (s) => String(s ?? '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  const pm = reports.filter(r => r.lat != null).map(r => `<Placemark><name>#${r.seq} ${e(typeOf(r.type).label)}</name><description>${e([r.observedAt, r.location, r.narrative].filter(Boolean).join(' | '))}</description><Point><coordinates>${r.lon},${r.lat}</coordinates></Point></Placemark>`).join('');
  return `<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${e(title)}</name>${pm}</Document></kml>`;
}

/**
 * NWS Local Storm Report style text, for passing reports to the local Weather
 * Forecast Office. This mimics the LSR layout; it is not an official product.
 */
export function lsrText(reports, { county = '', state = '', office = '' } = {}) {
  const pad = (s, n) => String(s ?? '').toUpperCase().slice(0, n).padEnd(n);
  const lines = [
    `PRELIMINARY LOCAL STORM REPORT (LSR-STYLE)${office ? ` FOR NWS ${office.toUpperCase()}` : ''}`,
    'COMPILED FROM FIELD REPORTS. NOT AN OFFICIAL NWS PRODUCT.',
    '',
    '..TIME...   ...EVENT...      ...CITY LOCATION...     ...LAT.LON...',
    '..DATE...   ....MAG....      ..COUNTY LOCATION..ST.. ...SOURCE....',
    '            ..REMARKS..',
    '',
  ];
  const rs = reports.filter(r => counts(r) && r.lat != null && typeOf(r.type).lsr).sort((a, b) => tOf(a) - tOf(b));
  for (const r of rs) {
    const t = typeOf(r.type), d = new Date(tOf(r));
    const hh = d.getHours() % 12 || 12, ap = d.getHours() < 12 ? 'AM' : 'PM';
    const time = `${String(hh).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')} ${ap}`;
    const date = `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}/${d.getFullYear()}`;
    const mag = r.magnitude != null && t.mag ? `${r.magKind === 'measured' ? 'M' : 'E'}${r.magnitude} ${t.mag.unit === 'in' ? 'INCH' : t.mag.unit === 'ft' ? 'FT' : 'MPH'}` : '';
    const ll = `${Math.abs(r.lat).toFixed(2)}${r.lat >= 0 ? 'N' : 'S'} ${Math.abs(r.lon).toFixed(2)}${r.lon >= 0 ? 'E' : 'W'}`;
    lines.push(`${pad(time, 12)}${pad(t.lsr, 17)}${pad(r.location || '', 24)}${ll}`);
    lines.push(`${pad(date, 12)}${pad(mag, 17)}${pad(county, 19)}${pad(state, 5)}${(SOURCE[r.source]?.lsr || 'PUBLIC')}`);
    const rem = [r.narrative, r.damage ? `${r.damage} damage` : '', r.injured ? `${r.injured} injured` : '', r.fatalities ? `${r.fatalities} fatalities` : '']
      .filter(Boolean).join('. ').toUpperCase();
    if (rem) for (let i = 0; i < rem.length; i += 56) lines.push(`            ${rem.slice(i, i + 56).trim()}`);
    if (r.exercise) lines.push('            *** EXERCISE - NOT A REAL EVENT ***');
    lines.push('');
  }
  if (!rs.length) lines.push('(No reports of LSR event types yet.)');
  return lines.join('\n');
}

/** Parse a CSV of reports (e.g. from CAD). Returns rows with lat/lon where columns exist. */
export function parseReportsCSV(text) {
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; continue; }
    if (ch === '"') q = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const data = rows.filter(r => r.some(c => c.trim()));
  if (data.length < 2) return [];
  const H = data[0].map(h => h.trim().toLowerCase());
  const col = (re) => H.findIndex(h => re.test(h));
  const c = {
    lat: col(/^(lat|latitude|y)$/), lon: col(/^(lon|lng|long|longitude|x)$/), type: col(/type|nature|event|category|call.?type/),
    time: col(/observed|time|date|received|created/), loc: col(/location|address|addr|street|place/), text: col(/narrative|remarks|comment|note|description|details/),
    src: col(/^source$/), detail: col(/unit|call.?sign|caller|detail/), mag: col(/magnitude|size|speed|depth/),
  };
  return data.slice(1).map(r => {
    const g = (i) => (i >= 0 ? (r[i] ?? '').trim() : '');
    const lat = parseFloat(g(c.lat)), lon = parseFloat(g(c.lon));
    const ts = Date.parse(g(c.time));
    return { type: guessType(`${g(c.type)} ${g(c.text)}`), typeText: g(c.type), observedAt: isFinite(ts) ? new Date(ts).toISOString() : null,
      location: g(c.loc), narrative: g(c.text), source: guessSource(g(c.src)), sourceDetail: g(c.detail), magnitude: parseFloat(g(c.mag)) || null,
      lat: isFinite(lat) && Math.abs(lat) <= 90 ? lat : null, lon: isFinite(lon) && Math.abs(lon) <= 180 ? lon : null };
  });
}
const GUESS = [
  [/tornado|twister/i, 'tornado'], [/funnel/i, 'funnel'], [/rotation|wall cloud/i, 'rotation'], [/hail/i, 'hail'],
  [/water rescue|swift/i, 'water_rescue'], [/trap|rescue|entrap/i, 'rescue'], [/injur|medical|ems|ambul/i, 'injury'],
  [/collapse/i, 'collapse'], [/roof|house|home|building|structure|damage to/i, 'structure'], [/power|line|wire|pole|transformer/i, 'lines'],
  [/tree|limb/i, 'trees'], [/gust|mph|knots/i, 'wind_gust'], [/wind/i, 'wind_dmg'], [/flood|high water|water over/i, 'flood'], [/rain/i, 'rain'],
  [/gas|odor/i, 'gas'], [/road|block|debris/i, 'road'], [/hazmat|chemical|spill/i, 'hazmat'], [/fire|smoke/i, 'fire'],
];
export function guessType(s) { for (const [re, t] of GUESS) if (re.test(s)) return t; return 'other'; }
export function guessSource(s) {
  if (!s) return '911';
  const x = s.toLowerCase();
  return SOURCES.find(o => o.id === x || o.label.toLowerCase() === x)?.id
    || (/ham|ares|races|amateur/.test(x) ? 'ham' : /spotter|skywarn/.test(x) ? 'skywarn' : /fire|ems/.test(x) ? 'fire' : /police|sheriff|law|pd|so\b/.test(x) ? 'le' : /public|citizen/.test(x) ? 'public' : '911');
}

// ── assessment areas and the damage roll-up ─────────────────────────────
// An assessment area is a polygon a team is assigned to: { id, name, team,
// color, ring: [[lon, lat], ...] } (ring open or closed). Reports inside it
// count toward it; a report in two overlapping areas counts for the first.

/** True when (lon, lat) is inside the ring (ray casting). A point exactly on an edge may fall either way, which is fine for field reports. */
export function pointInRing(lon, lat, ring) {
  if (!Array.isArray(ring) || ring.length < 3) return false;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
/** The first area that holds the report, or null. */
export function areaFor(r, areas) {
  if (r?.lat == null || r?.lon == null) return null;
  return (areas || []).find(a => pointInRing(r.lon, r.lat, a.ring)) || null;
}
/** Close a ring for GeoJSON. */
export const closeRing = (ring) => (ring.length && (ring[0][0] !== ring.at(-1)[0] || ring[0][1] !== ring.at(-1)[1]) ? [...ring, ring[0]] : ring);

/** Reports that belong in a damage roll-up: they count, and they are a damage type or carry a damage level. */
export const isDamageReport = (r) => counts(r) && (!!typeOf(r.type).damage || !!r.damage);

const DMG_KEYS = ['affected', 'minor', 'major', 'destroyed', 'inaccessible', ''];
/**
 * Damage roll-up by assessment area. Returns rows for each area (in the given
 * order), then "No area" when any report falls outside every area, then a
 * total. Each row: { id, name, team, n: {affected, minor, major, destroyed, inaccessible, '': notAssessed}, total,
 * validated, injured, trapped, fatalities }. `validated` counts assessments a reviewer validated.
 */
export function damageRollup(reports, areas = []) {
  const blank = () => ({ n: Object.fromEntries(DMG_KEYS.map(k => [k, 0])), total: 0, validated: 0, injured: 0, trapped: 0, fatalities: 0 });
  const rows = new Map(areas.map(a => [a.id, { id: a.id, name: a.name, team: a.team || '', ...blank() }]));
  const none = { id: null, name: 'No area', team: '', ...blank() }, total = { id: 'total', name: 'Total', team: '', ...blank() };
  const add = (row, r) => { const k = DMG_KEYS.includes(r.damage || '') ? (r.damage || '') : ''; row.n[k]++; row.total++; if (reviewState(r) === 'validated') row.validated++; row.injured += +r.injured || 0; row.trapped += +r.trapped || 0; row.fatalities += +r.fatalities || 0; };
  for (const r of reports) {
    if (!isDamageReport(r)) continue;
    const a = areaFor(r, areas);
    add(a ? rows.get(a.id) : none, r); add(total, r);
  }
  return { rows: [...rows.values(), ...(none.total ? [none] : [])], total };
}
/** The roll-up as CSV. */
export function rollupCSV(roll, { title = '', exercise = false } = {}) {
  const head = ['Area', 'Team', 'Affected', 'Minor', 'Major', 'Destroyed', 'Inaccessible', 'Not assessed', 'Total', 'Validated', 'Not yet validated', 'Injured', 'Trapped', 'Fatalities'];
  const line = (r) => [r.name, r.team, r.n.affected, r.n.minor, r.n.major, r.n.destroyed, r.n.inaccessible, r.n[''], r.total, r.validated, r.total - r.validated, r.injured, r.trapped, r.fatalities].map(csvCell).join(',');
  return [
    ...(title ? [csvCell(`${exercise ? 'EXERCISE: ' : ''}${title}`)] : []),
    head.join(','), ...roll.rows.map(line), line(roll.total),
  ].join('\r\n') + '\r\n';
}
