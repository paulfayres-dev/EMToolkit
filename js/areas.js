// Protective action areas: the shared piece every ESF tool reads. A hazmat
// model, a wildfire perimeter, a flood area or a shape drawn by hand becomes
// an area on the incident; evacuation, shelters and warnings work from it,
// whatever made it. Geometry is GeoJSON in lon/lat (WGS84).
import * as store from './store.js';

export const ACTIONS = {
  evacuate: { label: 'Evacuate', color: '#ff3b5c', pen: 400 },
  shelter: { label: 'Shelter in place', color: '#ff9f1c', pen: 60 },
  warn: { label: 'Advisory (be ready)', color: '#ffd166', pen: 8 },
};
export const STATUSES = {
  proposed: { label: 'Proposed' },
  ordered: { label: 'Ordered' },
  lifted: { label: 'Lifted' },
};
export const SOURCES = { hazmat: 'Hazmat model', wildfire: 'Wildfire', flood: 'Flood', drawn: 'Drawn on the map', other: 'Other' };

export const areasOf = (incId) => store.list('areas', a => a.incidentId === incId).sort((a, b) => (a.n || 0) - (b.n || 0));
const rings = (g) => !g ? [] : g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
function inRing(lon, lat, r) {
  let ins = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j];
    if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) ins = !ins;
  }
  return ins;
}
/** Is a point inside the area (holes respected)? */
export function contains(geom, lon, lat) {
  return rings(geom).some(p => inRing(lon, lat, p[0]) && !p.slice(1).some(h => inRing(lon, lat, h)));
}
const segsOf = (g) => rings(g).flatMap(p => p.flatMap(r => r.slice(1).map((q, i) => [r[i], q])));
const side = (a, b, c) => (c[0] - a[0]) * (b[1] - a[1]) - (b[0] - a[0]) * (c[1] - a[1]);
const crosses = ([p1, p2], [p3, p4]) => ((side(p3, p4, p1) > 0) !== (side(p3, p4, p2) > 0)) && ((side(p1, p2, p3) > 0) !== (side(p1, p2, p4) > 0));
const boxHit = (A, B) => A && B && A[0] <= B[2] && B[0] <= A[2] && A[1] <= B[3] && B[1] <= A[3];
const segBox = ([[x1, y1], [x2, y2]]) => [Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2)];
/** Do two areas touch or overlap at all (polygons, multipolygons or a point)? Any part counts. */
export function intersects(a, b) {
  if (!a || !b) return false;
  if (a.type === 'Point') return contains(b, a.coordinates[0], a.coordinates[1]);
  if (b.type === 'Point') return contains(a, b.coordinates[0], b.coordinates[1]);
  const A = bbox([a]), B = bbox([b]);
  if (!boxHit(A, B)) return false;
  if (rings(a).some(p => p[0]?.length && contains(b, p[0][0][0], p[0][0][1]))) return true;
  if (rings(b).some(p => p[0]?.length && contains(a, p[0][0][0], p[0][0][1]))) return true;
  const sb = segsOf(b).filter(s => boxHit(segBox(s), A));
  if (!sb.length) return false;
  return segsOf(a).some(s => { const bx = segBox(s); return boxHit(bx, B) && sb.some(t => boxHit(bx, segBox(t)) && crosses(s, t)); });
}
export function bbox(geoms) {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (const g of geoms) for (const p of rings(g)) for (const [x, y] of p[0]) { w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y); }
  return isFinite(w) ? [w, s, e, n] : null;
}
/** Area in square miles (spherical excess is negligible at county scale). */
export function sqMiles(geom) {
  let m2 = 0;
  for (const p of rings(geom)) p.forEach((r, k) => {
    const lat0 = r.reduce((a, q) => a + q[1], 0) / r.length, kx = 111320 * Math.cos(lat0 * Math.PI / 180), ky = 110540;
    let s = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += (r[j][0] * kx) * (r[i][1] * ky) - (r[i][0] * kx) * (r[j][1] * ky);
    m2 += (k ? -1 : 1) * Math.abs(s) / 2;
  });
  return m2 / 2589988.11;
}
/** Close a ring of [lon, lat] points into a Polygon. */
export function polygonOf(points) {
  const r = points.map(p => [+p[0], +p[1]]);
  if (r.length && (r[0][0] !== r[r.length - 1][0] || r[0][1] !== r[r.length - 1][1])) r.push([...r[0]]);
  return { type: 'Polygon', coordinates: [r] };
}

function log(a, text, by, position) {
  store.put('log', { incidentId: a.incidentId, kind: 'decision', text, at: new Date().toISOString(), from: by || '', fromPosition: position || '', auto: true, areaId: a.id, exercise: !!a.exercise });
}
export function saveArea(f, { by, position } = {}) {
  if (!f.incidentId) throw new Error('Pick an incident first.');
  if (!rings(f.geometry).length) throw new Error('The area has no shape.');
  if (f.id) return store.put('areas', f);
  const inc = store.get('incidents', f.incidentId);
  const n = Math.max(0, ...areasOf(f.incidentId).map(a => a.n || 0)) + 1;
  const a = store.put('areas', { action: 'evacuate', status: 'proposed', source: 'drawn', ...f, n, name: f.name || `Area ${n}`, exercise: !!inc?.exercise });
  store.put('log', { incidentId: a.incidentId, kind: 'action', text: `Protective action area proposed: ${a.name} (${ACTIONS[a.action]?.label.toLowerCase()}, ${sqMiles(a.geometry).toFixed(2)} sq mi${a.source !== 'drawn' ? `, from ${SOURCES[a.source]?.toLowerCase() || a.source}` : ''}).`, at: new Date().toISOString(), from: by || '', fromPosition: position || '', auto: true, areaId: a.id, exercise: !!a.exercise });
  return a;
}
/** Order or lift an evacuation or shelter-in-place: a decision on the log. */
export function setStatus(id, status, { by, position, note = '' } = {}) {
  const a = store.get('areas', id); if (!a) return null;
  const now = new Date().toISOString();
  const s = store.put('areas', { id, status, ...(status === 'ordered' ? { orderedAt: now, orderedBy: by } : status === 'lifted' ? { liftedAt: now, liftedBy: by } : {}) });
  const act = ACTIONS[a.action]?.label.toLowerCase() || a.action;
  log(s, status === 'ordered' ? `${a.action === 'evacuate' ? 'Evacuation' : a.action === 'shelter' ? 'Shelter in place' : 'Advisory'} ordered for ${a.name}${note ? `: ${note}` : ''}.`
    : status === 'lifted' ? `${act[0].toUpperCase() + act.slice(1)} lifted for ${a.name}${note ? `: ${note}` : ''}.` : `${a.name} back to proposed.`, by, position);
  return s;
}

/**
 * A hazard field for evacuation routing (js/evac.js) from areas: roads in an
 * evacuation area cost most, shelter-in-place less, advisory a little.
 */
export function hazardFromAreas(areas) {
  const cats = [{ label: 'clear', color: '#2ee6a6', pen: 0 }];
  const tests = [];
  for (const a of areas) {
    const A = ACTIONS[a.action] || ACTIONS.evacuate;
    cats.push({ label: `${a.name} (${A.label.toLowerCase()})`, color: A.color, pen: A.pen, zone: a.action !== 'warn' });
    const ci = cats.length - 1, bb = bbox([a.geometry]);
    tests.push([ci, (lon, lat) => lon >= bb[0] && lon <= bb[2] && lat >= bb[1] && lat <= bb[3] && contains(a.geometry, lon, lat)]);
  }
  tests.sort((x, y) => cats[y[0]].pen - cats[x[0]].pen);
  const at = (lon, lat) => { for (const [ci, t] of tests) if (t(lon, lat)) return ci; return 0; };
  return { cats, at, active: tests.length > 0 };
}
