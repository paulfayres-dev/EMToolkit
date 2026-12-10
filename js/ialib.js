// FEMA Individual Assistance (IA) preliminary damage assessment helpers for
// Field Reports: the IA roll-up, structures assigned to each assessment area,
// and map overlays imported from KML, KMZ or GeoJSON. No DOM code here so it
// can be tested in Node.
import { counts, isAssessment, reviewState, HOME_USES, areaFor, csvCell, closeRing } from './fieldlib.js';
import { parseImport } from './compare.js';

export const LEVELS = ['affected', 'minor', 'major', 'destroyed', 'inaccessible', ''];
export const LEVEL_LABEL = { affected: 'Affected', minor: 'Minor', major: 'Major', destroyed: 'Destroyed', inaccessible: 'Inaccessible', '': 'Not assessed' };

/** Loss factors by damage level. LOCAL planning assumptions, not FEMA figures. */
export const DEFAULT_FACTORS = { affected: 0.10, minor: 0.25, major: 0.50, destroyed: 1.00, inaccessible: 0 };
export const FACTOR_NOTE = 'These percentages are planning assumptions set here, not FEMA figures. Change them to match your state\'s guidance.';

/** Factors with every level present and each value a fraction from 0 to 1. */
export function cleanFactors(f) {
  const out = { ...DEFAULT_FACTORS };
  for (const k of Object.keys(DEFAULT_FACTORS)) {
    const v = f?.[k];
    if (v !== '' && v != null && isFinite(+v)) out[k] = Math.min(1, Math.max(0, +v));
  }
  return out;
}

/** True when the report is about a home: a home structure, or no structure picked. */
export const isHome = (r) => (r.structure?.use ? HOME_USES.includes(r.structure.use) : true);

/** Water depth band for inches of water inside, or null. */
export function waterBand(inches) {
  if (inches == null || inches === '' || !isFinite(+inches)) return null;
  const w = +inches;
  return w < 6 ? 'lt6' : w < 18 ? 'w6to18' : 'ge18';
}
export const WATER_LABEL = { lt6: 'Under 6 in', w6to18: '6 to 18 in', ge18: '18 in or more' };

function blank() {
  const z = (keys) => Object.fromEntries(keys.map(k => [k, 0]));
  return {
    n: 0, byLevel: z(LEVELS), tenure: z(['own', 'rent', 'unknown']), primary: z(['primary', 'secondary', 'unknown']),
    insured: z(['yes', 'no', 'unsure', 'unknown']), uninsuredPrimary: z(LEVELS), uninsuredPrimaryN: 0,
    water: z(['lt6', 'w6to18', 'ge18']), loss: 0, lossBy: z(LEVELS), withValue: 0, noValue: 0,
  };
}
function add(b, r, factors) {
  const lv = LEVELS.includes(r.damage || '') ? (r.damage || '') : '';
  const ia = r.ia || {};
  b.n++; b.byLevel[lv]++;
  b.tenure[ia.tenure === 'own' || ia.tenure === 'rent' ? ia.tenure : 'unknown']++;
  b.primary[ia.primary === true ? 'primary' : ia.primary === false ? 'secondary' : 'unknown']++;
  b.insured[['yes', 'no', 'unsure'].includes(ia.insured) ? ia.insured : 'unknown']++;
  if (ia.primary === true && ia.insured === 'no') { b.uninsuredPrimary[lv]++; b.uninsuredPrimaryN++; }
  const wb = waterBand(ia.waterIn); if (wb) b.water[wb]++;
  const v = +r.structure?.value;
  if (r.structure && isFinite(v) && v > 0) { b.withValue++; const l = v * (factors[lv] || 0); b.loss += l; b.lossBy[lv] += l; } else b.noValue++;
}

/**
 * The IA roll-up. Counts home damage assessments that are not duplicate or
 * false. Only validated reports go in `validated` (the declaration totals);
 * the rest go in `pending`. With `exercise` set, only reports with the same
 * exercise flag count, so exercise and real data never mix.
 * Returns { validated, pending, excluded: { duplicate, false, notHome, otherMode },
 *   areas: [{ id, name, team, validated, pending }], cities: [{ name, validated, pending }], factors }.
 */
export function iaRollup(reports, { factors, areas = [], exercise = false } = {}) {
  const F = cleanFactors(factors);
  const out = { validated: blank(), pending: blank(), excluded: { duplicate: 0, false: 0, notHome: 0, otherMode: 0 }, factors: F };
  const byArea = new Map(areas.map(a => [a.id, { id: a.id, name: a.name, team: a.team || '', validated: blank(), pending: blank() }]));
  const noArea = { id: null, name: 'No area', team: '', validated: blank(), pending: blank() };
  const byCity = new Map();
  for (const r of reports || []) {
    if (!r || !isAssessment(r)) continue;
    if (!!r.exercise !== !!exercise) { out.excluded.otherMode++; continue; }
    if (r.status === 'duplicate') { out.excluded.duplicate++; continue; }
    if (r.status === 'false') { out.excluded.false++; continue; }
    if (!counts(r)) continue;
    if (!isHome(r)) { out.excluded.notHome++; continue; }
    const k = reviewState(r) === 'validated' ? 'validated' : 'pending';
    add(out[k], r, F);
    const a = areaFor(r, areas);
    add((a ? byArea.get(a.id) : noArea)[k], r, F);
    const city = (r.structure?.city || '').trim();
    if (city) {
      const key = city.toLowerCase();
      if (!byCity.has(key)) byCity.set(key, { name: city, validated: blank(), pending: blank() });
      add(byCity.get(key)[k], r, F);
    }
  }
  out.areas = [...byArea.values(), ...(noArea.validated.n + noArea.pending.n ? [noArea] : [])];
  out.cities = [...byCity.values()].sort((a, b) => a.name.localeCompare(b.name));
  return out;
}

const money = (v) => Math.round(v);
/** The IA roll-up as CSV: counts and dollars only, no names or callback numbers. */
export function iaCSV(roll, { title = '', exercise = false } = {}) {
  const head = ['Group', 'Name', 'Review', 'Homes', ...LEVELS.map(k => LEVEL_LABEL[k]), 'Owner', 'Renter', 'Tenure unknown', 'Primary', 'Secondary', 'Primary unknown',
    'Insured', 'Uninsured', 'Insurance unsure', 'Insurance unknown', 'Uninsured primary', ...['affected', 'minor', 'major', 'destroyed'].map(k => `Uninsured primary ${LEVEL_LABEL[k].toLowerCase()}`),
    'Water under 6 in', 'Water 6 to 18 in', 'Water 18 in or more', 'Estimated loss (USD)', 'With structure value', 'No structure value'];
  const line = (group, name, review, b) => [group, name, review, b.n, ...LEVELS.map(k => b.byLevel[k]), b.tenure.own, b.tenure.rent, b.tenure.unknown,
    b.primary.primary, b.primary.secondary, b.primary.unknown, b.insured.yes, b.insured.no, b.insured.unsure, b.insured.unknown, b.uninsuredPrimaryN,
    ...['affected', 'minor', 'major', 'destroyed'].map(k => b.uninsuredPrimary[k]), b.water.lt6, b.water.w6to18, b.water.ge18, money(b.loss), b.withValue, b.noValue].map(csvCell).join(',');
  const rows = [
    ...(title ? [csvCell(`${exercise ? 'EXERCISE: ' : ''}${title}`)] : []),
    head.join(','),
    line('Total', 'Declaration totals', 'Validated', roll.validated),
    line('Total', 'Not yet validated', 'Not validated', roll.pending),
  ];
  for (const a of roll.areas) { rows.push(line('Area', a.name, 'Validated', a.validated)); rows.push(line('Area', a.name, 'Not validated', a.pending)); }
  for (const c of roll.cities) { rows.push(line('City', c.name, 'Validated', c.validated)); rows.push(line('City', c.name, 'Not validated', c.pending)); }
  rows.push(csvCell(`Loss factors: ${Object.entries(roll.factors).map(([k, v]) => `${LEVEL_LABEL[k]} ${Math.round(v * 100)}%`).join(', ')}. ${FACTOR_NOTE}`));
  return rows.join('\r\n') + '\r\n';
}

// ── structures assigned to assessment areas ─────────────────────────────
export const DEFAULT_ASSIGN_USES = ['residential', 'mobile_home', 'multifamily'];

/** Structure ids referenced by reports that are not marked duplicate. */
export function assessedIds(reports) {
  return new Set((reports || []).filter(r => r && r.status !== 'duplicate' && r.structure?.id).map(r => String(r.structure.id)));
}

/**
 * For each area: the structures inside it (of the chosen uses), how many have
 * been assessed, and the ones not yet assessed. `within(ring)` returns the
 * structure rows inside a ring (structlib.within bound to an index).
 * Returns [{ id, name, team, total, assessed, todo: rows }].
 */
export function areaAssignments(areas, within, reports, { uses = DEFAULT_ASSIGN_USES } = {}) {
  const done = assessedIds(reports);
  const want = new Set(uses);
  return (areas || []).map(a => {
    const rows = (a.ring?.length >= 3 ? within(closeRing(a.ring)) || [] : []).filter(s => !want.size || want.has(s.use || 'other'));
    const todo = rows.filter(s => !done.has(String(s.id))).sort((x, y) => String(x.address).localeCompare(String(y.address), 'en', { numeric: true }));
    return { id: a.id, name: a.name, team: a.team || '', total: rows.length, assessed: rows.length - todo.length, todo };
  });
}

/** The not-yet-assessed list as CSV. Addresses only: no owner names. */
export function todoCSV(assign, { title = '', exercise = false, useLabel = (u) => u } = {}) {
  const rows = [...(title ? [csvCell(`${exercise ? 'EXERCISE: ' : ''}${title}`)] : []), ['Area', 'Team', 'Address', 'City', 'Use', 'Property ID', 'Year built', 'Lat', 'Lon'].join(',')];
  for (const a of assign) for (const s of a.todo) rows.push([a.name, a.team, s.address, s.city, useLabel(s.use), s.propId, s.yearBuilt ?? '', (+s.lat).toFixed(6), (+s.lon).toFixed(6)].map(csvCell).join(','));
  return rows.join('\r\n') + '\r\n';
}

// ── map overlays (damage footprints, drone flight boundaries) ───────────
const OK_GEOM = new Set(['Point', 'MultiPoint', 'LineString', 'MultiLineString', 'Polygon', 'MultiPolygon']);
const finitePos = (p) => Array.isArray(p) && isFinite(p[0]) && isFinite(p[1]) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90;
function validGeom(g) {
  if (!g || !OK_GEOM.has(g.type) || !Array.isArray(g.coordinates)) return false;
  const flat = (c, d) => (d === 0 ? [c] : c.flatMap(x => flat(x, d - 1)));
  const depth = { Point: 0, MultiPoint: 1, LineString: 1, MultiLineString: 2, Polygon: 2, MultiPolygon: 3 }[g.type];
  try { const pts = flat(g.coordinates, depth); return pts.length > 0 && pts.every(finitePos); } catch { return false; }
}
const rnd = (c) => (typeof c[0] === 'number' ? [+c[0].toFixed(7), +c[1].toFixed(7)] : c.map(rnd));

/**
 * Read an imported file as a GeoJSON FeatureCollection for a map overlay.
 * GeoJSON keeps points, lines and polygons. KML and KMZ go through the
 * Compare models importer, which reads polygons and closed outlines only.
 * Returns { name, fc, count }. Throws with a plain message on a bad file.
 */
export function overlayFromFile(fileName, bytes, unzipSync) {
  const lower = String(fileName || '').toLowerCase();
  const base = String(fileName || 'Layer').replace(/\.[^.]+$/, '').slice(0, 80) || 'Layer';
  let features = [];
  if (lower.endsWith('.geojson') || lower.endsWith('.json')) {
    const data = JSON.parse(new TextDecoder().decode(bytes));
    const feats = data.type === 'FeatureCollection' ? data.features || [] : data.type === 'Feature' ? [data] : [{ type: 'Feature', properties: {}, geometry: data }];
    const expand = (g) => (g?.type === 'GeometryCollection' ? (g.geometries || []).flatMap(expand) : [g]);
    for (const f of feats) for (const g of expand(f?.geometry)) {
      if (!validGeom(g)) continue;
      const p = f.properties || {};
      features.push({ type: 'Feature', geometry: { type: g.type, coordinates: rnd(g.coordinates) }, properties: { name: String(p.name ?? p.Name ?? p.label ?? p.title ?? '').slice(0, 120) } });
    }
  } else {
    const parts = parseImport(fileName, bytes, unzipSync);
    for (const part of parts) for (const poly of part.polys) {
      const g = { type: 'Polygon', coordinates: poly.map(r => r.map(p => [p[0], p[1]])) };
      if (validGeom(g)) features.push({ type: 'Feature', geometry: { type: 'Polygon', coordinates: rnd(g.coordinates) }, properties: { name: String(part.name || '').slice(0, 120) } });
    }
  }
  if (!features.length) throw new Error('No shapes found in that file. KML and KMZ need polygons or closed outlines; GeoJSON can hold points, lines or polygons.');
  return { name: base, fc: { type: 'FeatureCollection', features }, count: features.length };
}

/** Bounds [[w, s], [e, n]] of a FeatureCollection, or null. */
export function fcBounds(fc) {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  const walk = (c) => { if (typeof c[0] === 'number') { w = Math.min(w, c[0]); e = Math.max(e, c[0]); s = Math.min(s, c[1]); n = Math.max(n, c[1]); } else c.forEach(walk); };
  for (const f of fc?.features || []) if (f.geometry?.coordinates) walk(f.geometry.coordinates);
  return isFinite(w) ? [[w, s], [e, n]] : null;
}
