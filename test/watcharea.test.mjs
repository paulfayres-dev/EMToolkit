// Watch areas: buffers from 0 miles up, several places at once, which place an alert reaches.
const mem = new Map();
globalThis.localStorage = { getItem: k => mem.has(k) ? mem.get(k) : null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k), key: i => [...mem.keys()][i] ?? null, get length() { return mem.size; } };
// Census lookups: a county at each point (by longitude), no neighbors.
globalThis.fetch = async (u) => {
  const q = new URL(u).searchParams, g = q.get('geometry') || '';
  const lon = +g.split(',')[0];
  const attrs = lon > -96.5 ? { GEOID: '48257', BASENAME: 'Kaufman', STATE: '48' } : { GEOID: '48113', BASENAME: 'Dallas', STATE: '48' };
  if (q.get('geometryType') === 'esriGeometryPoint') return { ok: true, json: async () => ({ features: [{ attributes: attrs }] }) };
  return { ok: true, json: async () => ({ type: 'FeatureCollection', features: [] }) };
};
const W = await import('../js/watcharea.js');
const { bufferGeom, distMiles } = await import('../js/buffer.js');
const { contains } = await import('../js/areas.js');
const H = await import('../js/hazfeeds.js');
let fail = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail++; };

// Buffers
ok(W.bufferOf({ kind: 'city', geoid: '1' }) === 0 && W.bufferOf({ kind: 'point', radius: 25 }) === 25 && W.bufferOf({ kind: 'point', buffer: 0, radius: 25 }) === 0, 'buffer defaults: city 0, place keeps its old radius, an explicit 0 wins');
ok(W.specKey({ kind: 'county', geoid: '48257' }) === 'county:48257' && W.specKey({ kind: 'county', geoid: '48257', buffer: 10 }) === 'county:48257:b10', 'a buffered county is cached apart from the plain one (and the plain key is unchanged)');
ok(W.specLabel({ kind: 'county', name: 'Kaufman', st: 'TX', buffer: 10 }) === 'Kaufman County, TX + 10 mi', 'label shows the buffer');
const sq = { type: 'Polygon', coordinates: [[[-96.5, 32.4], [-96.0, 32.4], [-96.0, 32.8], [-96.5, 32.8], [-96.5, 32.4]]] };
const kx = 69 * Math.cos(32.6 * Math.PI / 180);
const b10 = bufferGeom(sq, 10);
ok(contains(b10, -96.0 + 9.6 / kx, 32.6) && !contains(b10, -96.0 + 10.4 / kx, 32.6), 'a 10-mile buffer reaches 10 miles past the line, not 10.4');
ok(contains(b10, -96.0 + 9.6 / Math.SQRT2 / kx, 32.8 + 9.6 / Math.SQRT2 / 69) && !contains(b10, -96.0 + 10.4 / Math.SQRT2 / kx, 32.8 + 10.4 / Math.SQRT2 / 69), 'corners are rounded at 10 miles');
ok(bufferGeom(sq, 0) === sq, 'a 0-mile buffer is the shape itself');
ok(Math.abs(distMiles(sq, 32.6, -96.0 + 5 / kx) - 5) < 0.05 && distMiles(sq, 32.6, -96.2) === 0, 'distance to a shape; 0 inside');

// Several places
const spec = { kind: 'multi', name: 'Campuses', sites: [
  { kind: 'point', lat: 32.60, lon: -96.30, label: 'Main campus', buffer: 2 },
  { kind: 'point', lat: 32.78, lon: -96.80, label: 'Medical center', buffer: 0 },
] };
const A = await W.resolve(spec);
ok(A.kind === 'multi' && A.sites.length === 2 && A.geom.type === 'MultiPolygon' && A.label === 'Campuses', 'several places resolve to one area with each place kept');
ok(A.counties.includes('48257') && A.counties.includes('48113'), 'counties from every place');
ok(W.specLabel(spec) === 'Campuses (2 places)', 'label');
const poly = (w, s, e, n) => ({ type: 'Polygon', coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] });
const tor = { event: 'Tornado Warning', geometry: poly(-96.33, 32.55, -96.27, 32.62), same: ['048257'] };
ok(W.inArea(tor, A) && W.sitesHit(tor, A).join() === 'Main campus', 'a warning over one campus counts and names it');
const near = { event: 'Severe Thunderstorm Warning', geometry: poly(-96.27, 32.55, -96.25, 32.65), same: [] };
ok(W.inArea(near, A), 'a warning 1.5 miles from the main campus is inside its 2-mile buffer');
const near0 = { event: 'Severe Thunderstorm Warning', geometry: poly(-96.79, 32.70, -96.78, 32.77), same: [] };
ok(!W.inArea(near0, A), 'a warning half a mile from the medical center does not count at 0 miles');
const over0 = { event: 'Severe Thunderstorm Warning', geometry: poly(-96.81, 32.77, -96.79, 32.79), same: [] };
ok(W.sitesHit(over0, A).join() === 'Medical center', 'a warning covering the point counts at 0 miles');
const zone = { event: 'Winter Storm Warning', geometry: null, same: ['048113'], ugc: ['TXZ119'] };
ok(W.inArea(zone, A) && W.sitesHit(zone, A).join() === 'Medical center', 'a county-wide alert counts for the place in that county');
const far = { event: 'Tornado Warning', geometry: poly(-97.5, 33.5, -97.4, 33.6), same: ['048497'] };
ok(!W.inArea(far, A), 'the space between and around the places is not watched');
ok(/Campuses: anything reaching any of Main campus; Medical center/.test(W.areaLine(A)), 'area line names the places');
const H2 = { kind: 'multi', sites: [{ kind: 'point', lat: 32.6, lon: -96.3, label: 'Ok', buffer: 1 }, { kind: 'county', geoid: 'bad', name: 'Nowhere', st: 'TX' }] };
const A2 = await W.resolve(H2);
ok(A2.sites.length === 1 && A2.missing.length === 1, 'a place that cannot load is listed; the rest still work');

// Quakes measured to the nearest place
const D = { quakes: { features: [{ properties: { mag: 3.1, place: 'near Forney', time: Date.now() }, geometry: { type: 'Point', coordinates: [-96.30 + 8 / kx, 32.60, 5] } }] } };
const q = H.assessQuake(D, { ...A, tz: 'America/Chicago' });
ok(q.lines.some(l => /miles from Main campus/.test(l)), 'earthquake distance is to the nearest place: ' + q.lines[0]);
console.log(fail ? `${fail} FAILED` : 'ALL PASS');
process.exit(fail ? 1 : 0);
