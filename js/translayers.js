// Transportation layers for any map: every way people and goods move, not
// only roads. Railroads, Amtrak, airports and heliports, FAA flight
// restrictions (TFRs), and walking and biking paths. Each downloads the first
// time it is turned on, and the ones that depend on the map view reload as
// the map moves.
//
// Sources, read in the browser straight from the agencies:
// - FAA Temporary Flight Restrictions: tfr.faa.gov (the list, and the TFR
//   shapes from its WFS service). Not every TFR has a shape; those are listed.
// - Railroads: North American Rail Network lines (FRA and BTS, NTAD), and
//   Amtrak routes (BTS NTAD), on ArcGIS Online.
// - Airports, heliports and other landing facilities: FAA's airport data as
//   BTS publishes it (NTAD Aviation Facilities).
// - Walking and biking: OpenStreetMap (sidewalks, footpaths, trails, bike
//   lanes and paths), close in only (zoom 13 and in) because there are many.
import { overpass } from './facilities.js';

const EMPTY = { type: 'FeatureCollection', features: [] };
const NTAD = 'https://services.arcgis.com/xOi1kZaI0eWDREZv/arcgis/rest/services';
const RAIL = `${NTAD}/Class1_Railroads_v2_WFL1/FeatureServer/0`;
const AMTRAK = `${NTAD}/NTAD_Amtrak_Routes/FeatureServer/0`;
const AVIATION = `${NTAD}/NTAD_Aviation_Facilities/FeatureServer/0`;
const TFR = 'https://tfr.faa.gov';
export const TFR_LIST_URL = `${TFR}/tfrapi/exportTfrList`;
export const TFR_SHAPES_URL = `${TFR}/geoserver/TFR/ows?service=WFS&version=1.1.0&request=GetFeature&typeName=TFR:V_TFR_LOC&outputFormat=application/json&srsname=EPSG:4326`;
// tfr.faa.gov does not let web pages on other sites read it (no CORS header),
// so a GitHub Action in this repo (.github/workflows/tfr.yml) copies the list
// and shapes every 15 minutes to the tfr-data branch, which browsers can read.
export const TFR_COPY_URL = 'https://raw.githubusercontent.com/paulfayres-dev/EMToolkit/tfr-data/tfr.json';
/** The copy reads as behind after this long (the job runs every 15 minutes; GitHub can delay it). */
export const TFR_STALE_MS = 60 * 60000;

/** TFR types as FAA lists them, with what they are in plain words and the regulation. */
export const TFR_TYPES = {
  HAZARDS: { label: 'Hazards', color: '#ff9f1c', means: 'Disaster or hazard area, for example a wildfire, chemical release or rescue (14 CFR 91.137)' },
  VIP: { label: 'VIP', color: '#ff3b5c', means: 'Presidential or other VIP movement (14 CFR 91.141)' },
  SECURITY: { label: 'Security', color: '#c77dff', means: 'Special security instructions or national defense airspace (14 CFR 99.7)' },
  SPECIAL: { label: 'Special', color: '#4cc9f0', means: 'Aerial demonstration, sporting event or other special event (14 CFR 91.145)' },
  'UAS PUBLIC GATHERING': { label: 'UAS public gathering', color: '#ffd166', means: 'No drones over a stadium, major sporting event or other public gathering' },
  'SPACE OPERATIONS': { label: 'Space operations', color: '#2ee6a6', means: 'Space flight operations (14 CFR 91.143)' },
};
const tfrType = (t) => TFR_TYPES[String(t || '').toUpperCase()] || { label: t || 'TFR', color: '#ffffff', means: 'Temporary flight restriction' };
/** Facility kinds in the FAA airport data (SITE_TYPE_CODE). */
export const SITE_TYPES = { A: 'Airport', H: 'Heliport', C: 'Seaplane base', G: 'Gliderport', U: 'Ultralight', B: 'Balloonport' };

async function j(url, opts) {
  const r = await fetch(url, opts);
  if (!r.ok) throw new Error(`${new URL(url).host} answered ${r.status}`);
  return r.json();
}

// ── FAA TFRs ────────────────────────────────────────────────────────────
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** The FAA list's creation date ("12/05/2026"), as ms at 00:00 UTC, or null. */
export function tfrCreated(s = '') { const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(String(s)); return m ? Date.UTC(+m[3], +m[1] - 1, +m[2]) : null; }
/** The last date named in a TFR description ("... through Saturday, November 13, 2027 UTC"), as ms, or null. */
export function tfrEnds(desc = '') {
  const m = [...String(desc).matchAll(/(January|February|March|April|May|June|July|August|September|October|November|December) (\d{1,2}), (\d{4})/g)].at(-1);
  return m ? Date.UTC(+m[3], MONTHS.indexOf(m[1]), +m[2], 23, 59) : null;
}
/** Join the FAA TFR list to the shapes: one record per TFR, with its shapes (none for some). */
export function joinTfrs(list = [], shapes = EMPTY) {
  const by = new Map();
  for (const f of shapes.features || []) {
    const id = String(f.properties?.NOTAM_KEY || '').split('-')[0];
    if (!id || !f.geometry) continue;
    by.set(id, [...(by.get(id) || []), f.geometry]);
  }
  return list.map(t => {
    const ty = tfrType(t.type), created = tfrCreated(t.creation_date), ends = tfrEnds(t.description);
    return { id: t.notam_id, type: String(t.type || '').toUpperCase(), label: ty.label, color: ty.color, means: ty.means, state: t.state, facility: t.facility,
      title: t.description || '', created, ends, standing: !!(created && ends && ends - created > 30 * 86400000), geoms: by.get(t.notam_id) || [] };
  });
}
let tfrCache = null;
/**
 * Current TFRs (cached for 5 minutes): the 15-minute copy first, then
 * tfr.faa.gov itself in case the FAA ever allows it. The array carries
 * `asOf` (when the FAA was read) and `stale` (the copy is over an hour old).
 */
export async function fetchTfrs() {
  if (tfrCache && Date.now() - tfrCache.at < 300000) return tfrCache.v;
  let v;
  try {
    const c = await j(TFR_COPY_URL, { cache: 'no-cache' });
    if (!Array.isArray(c.list)) throw new Error('the TFR copy is not in the expected form');
    v = joinTfrs(c.list, c.shapes || EMPTY);
    v.asOf = c.at || null; v.stale = !!(c.at && Date.now() - Date.parse(c.at) > TFR_STALE_MS);
  } catch (copyErr) {
    try {
      const [list, shapes] = await Promise.all([j(TFR_LIST_URL), j(TFR_SHAPES_URL).catch(() => EMPTY)]);
      v = joinTfrs(Array.isArray(list) ? list : [], shapes); v.asOf = new Date().toISOString(); v.stale = false;
    } catch {
      throw new Error(`no TFR data: the 15-minute copy failed (${copyErr.message}), and tfr.faa.gov does not let web pages read it directly. Check tfr.faa.gov`);
    }
  }
  tfrCache = { at: Date.now(), v };
  return v;
}
/** "as of 3:07 PM", plus a warning when the copy is behind. */
export function tfrAge(ts) {
  if (!ts?.asOf) return '';
  const t = new Date(ts.asOf).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  return ts.stale ? `as of ${t}: behind, check tfr.faa.gov` : `as of ${t}`;
}
/** TFRs as map features. */
export const tfrFeatures = (ts) => ({ type: 'FeatureCollection', features: ts.flatMap(t => t.geoms.map(g => ({ type: 'Feature', geometry: g, properties: { id: t.id, type: t.type, label: t.label, color: t.color, title: t.title, means: t.means } }))) });

// ── ArcGIS layers by the map view ───────────────────────────────────────
function bboxQuery(url, map, fields, extra = {}) {
  const b = map.getBounds(), z = map.getZoom();
  const p = new URLSearchParams({ where: '1=1', outFields: fields, geometry: [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()].map(x => x.toFixed(4)).join(','), geometryType: 'esriGeometryEnvelope', inSR: '4326', spatialRel: 'esriSpatialRelIntersects', outSR: '4326', f: 'geojson', resultRecordCount: '2000', ...extra });
  if (z < 11) p.set('maxAllowableOffset', String(z < 8 ? 0.01 : 0.002));
  return arcgis(`${url}/query?${p}`);
}
/**
 * An ArcGIS query, tried up to three times: these federal services sometimes
 * answer 200 with an error in the body ("Unable to perform query") and then
 * answer the same query fine a second later.
 */
export async function arcgis(u, tries = 3) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const d = await j(u);
      if (d?.error) throw new Error(`${new URL(u).host} could not answer (${d.error.code || 'error'})`);
      if (!Array.isArray(d?.features)) throw new Error(`${new URL(u).host} sent no features`);
      return d;
    } catch (err) { last = err; if (i < tries - 1) await new Promise(r => setTimeout(r, 600 * (i + 1))); }
  }
  throw last;
}
async function osmPaths(map) {
  const b = map.getBounds(), bb = [b.getSouth(), b.getWest(), b.getNorth(), b.getEast()].map(x => x.toFixed(5)).join(',');
  const q = `[out:json][timeout:40];(way["highway"~"^(cycleway|footway|path|pedestrian|steps|bridleway)$"](${bb});way["cycleway"~"^(lane|track|shared_lane)$"](${bb});way["cycleway:both"~"^(lane|track)$"](${bb});way["cycleway:right"~"^(lane|track)$"](${bb}););out geom 6000;`;
  const r = await overpass(q);
  return { type: 'FeatureCollection', features: (r.elements || []).filter(e => e.geometry?.length > 1).map(e => {
    const t = e.tags || {}, bike = t.highway === 'cycleway' || /^(lane|track|shared_lane)$/.test(t.cycleway || t['cycleway:both'] || t['cycleway:right'] || '') || t.bicycle === 'designated';
    const kind = bike ? 'bike' : t.highway === 'path' || t.highway === 'bridleway' ? 'trail' : 'walk';
    return { type: 'Feature', geometry: { type: 'LineString', coordinates: e.geometry.map(p => [p.lon, p.lat]) }, properties: { kind, name: t.name || '', what: t.footway === 'sidewalk' ? 'Sidewalk' : t.highway === 'steps' ? 'Steps' : bike ? (t.highway === 'cycleway' ? 'Bike path' : 'Bike lane') : kind === 'trail' ? 'Trail or path' : 'Footway' } };
  }) };
}

// ── the map ─────────────────────────────────────────────────────────────
export const TRANSPORT_COLORS = { rail: '#b08968', amtrak: '#4cc9f0', airport: '#e8edf3', heliport: '#ff9f1c', bike: '#2ee6a6', walk: '#f1f5f9', trail: '#d4a373' };
const PATH_MIN_ZOOM = 13;
/** Add the transportation layers (empty and hidden until turned on). Call after the style loads. */
export function addTransport(map, { before } = {}) {
  for (const s of ['tr-rail', 'tr-amtrak', 'tr-air', 'tr-tfr', 'tr-path']) if (!map.getSource(s)) map.addSource(s, { type: 'geojson', data: EMPTY });
  const add = (l) => { if (!map.getLayer(l.id)) map.addLayer({ ...l, layout: { ...(l.layout || {}), visibility: 'none' } }, before); };
  add({ id: 'tr-tfr', type: 'fill', source: 'tr-tfr', paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.16 } });
  add({ id: 'tr-tfr-l', type: 'line', source: 'tr-tfr', paint: { 'line-color': ['get', 'color'], 'line-width': 2, 'line-dasharray': [3, 1.5] } });
  add({ id: 'tr-tfr-lbl', type: 'symbol', source: 'tr-tfr', minzoom: 7, layout: { 'text-field': ['concat', 'TFR ', ['get', 'id']], 'text-size': 11, 'text-font': ['Noto Sans Bold'] }, paint: { 'text-color': ['get', 'color'], 'text-halo-color': '#04070b', 'text-halo-width': 1.4 } });
  add({ id: 'tr-path', type: 'line', source: 'tr-path', minzoom: PATH_MIN_ZOOM, paint: { 'line-color': ['match', ['get', 'kind'], 'bike', TRANSPORT_COLORS.bike, 'trail', TRANSPORT_COLORS.trail, TRANSPORT_COLORS.walk], 'line-width': ['match', ['get', 'kind'], 'bike', 2.2, 1.3], 'line-dasharray': ['match', ['get', 'kind'], 'bike', ['literal', [1]], ['literal', [2, 1.5]]], 'line-opacity': 0.85 } });
  add({ id: 'tr-rail', type: 'line', source: 'tr-rail', paint: { 'line-color': TRANSPORT_COLORS.rail, 'line-width': ['interpolate', ['linear'], ['zoom'], 6, 1, 12, 2.5] } });
  add({ id: 'tr-rail-tie', type: 'line', source: 'tr-rail', minzoom: 10, paint: { 'line-color': TRANSPORT_COLORS.rail, 'line-width': 6, 'line-dasharray': [0.25, 2] } });
  add({ id: 'tr-amtrak', type: 'line', source: 'tr-amtrak', paint: { 'line-color': TRANSPORT_COLORS.amtrak, 'line-width': 2.5, 'line-dasharray': [4, 2] } });
  add({ id: 'tr-air', type: 'circle', source: 'tr-air', paint: { 'circle-radius': ['match', ['get', 'SITE_TYPE_CODE'], 'A', ['case', ['==', ['get', 'FACILITY_USE_CODE'], 'PU'], 7, 5], 4.5], 'circle-color': ['match', ['get', 'SITE_TYPE_CODE'], 'A', TRANSPORT_COLORS.airport, 'H', TRANSPORT_COLORS.heliport, '#b8c2d0'], 'circle-stroke-color': '#04070b', 'circle-stroke-width': 1.5 } });
  add({ id: 'tr-air-lbl', type: 'symbol', source: 'tr-air', minzoom: 9, layout: { 'text-field': ['get', 'ARPT_ID'], 'text-size': 10, 'text-font': ['Noto Sans Bold'], 'text-offset': [0, 1.1], 'text-anchor': 'top' }, paint: { 'text-color': '#e8edf3', 'text-halo-color': '#04070b', 'text-halo-width': 1.2 } });
}

/** A loader that fetches for the map view, reloads when the map moves, and reports a count. */
function viewLoader(source, fetcher, { minZoom = 0, what, tooFar } = {}) {
  let bound = false, t = null, n = 0;
  let tell = () => {};
  return async (map, isOn, report) => {
    if (report) tell = report;
    const run = async () => {
      if (!isOn()) return '';
      if (map.getZoom() < minZoom) { map.getSource(source)?.setData(EMPTY); return tooFar; }
      const d = await fetcher(map); n = d.features.length; map.getSource(source)?.setData(d); return `${n.toLocaleString('en-US')} ${what}`;
    };
    if (!bound) { bound = true; map.on('moveend', () => { clearTimeout(t); t = setTimeout(() => { if (isOn()) run().then(s => tell(s), err => tell(err.message, true)); }, 500); }); }
    return run();
  };
}
/** Groups for the layer panel (maplayers.js layerPanel), in a Transportation section. */
export function transportGroups({ on = [] } = {}) {
  const g = (id, label, swatch, layers, loader, extra = {}) => ({ id, label, swatch, layers, loader, section: 'Transportation', on: on.includes(id), ...extra });
  return [
    g('tr-tfr', 'FAA flight restrictions (TFRs)', '#ff9f1c', ['tr-tfr', 'tr-tfr-l', 'tr-tfr-lbl'], async (map) => { const ts = await fetchTfrs(); map.getSource('tr-tfr')?.setData(tfrFeatures(ts)); return `${ts.length} in effect, ${ts.filter(t => t.geoms.length).length} mapped${ts.asOf ? `, ${tfrAge(ts)}` : ''}`; }, { dash: true }),
    g('tr-air', 'Airports and heliports', TRANSPORT_COLORS.airport, ['tr-air', 'tr-air-lbl'], viewLoader('tr-air', (map) => bboxQuery(AVIATION, map, 'ARPT_ID,ARPT_NAME,SITE_TYPE_CODE,FACILITY_USE_CODE,OWNERSHIP_TYPE_CODE,CITY'), { minZoom: 6, what: 'facilities', tooFar: 'zoom in' })),
    g('tr-rail', 'Railroads', TRANSPORT_COLORS.rail, ['tr-rail', 'tr-rail-tie'], viewLoader('tr-rail', (map) => bboxQuery(RAIL, map, 'RROWNER1,RROWNER2,TRKRGHTS1,TRKRGHTS2,TRKRGHTS3'), { minZoom: 6, what: 'segments', tooFar: 'zoom in' }), { line: true }),
    g('tr-amtrak', 'Amtrak routes', TRANSPORT_COLORS.amtrak, ['tr-amtrak'], viewLoader('tr-amtrak', (map) => bboxQuery(AMTRAK, map, 'name,ROUTE_URL'), { what: 'routes' }), { line: true, dash: true }),
    g('tr-path', 'Walking and biking paths', TRANSPORT_COLORS.bike, ['tr-path'], viewLoader('tr-path', osmPaths, { minZoom: PATH_MIN_ZOOM, what: 'paths', tooFar: `zoom in to see them` }), { line: true }),
  ];
}
export const TRANSPORT_LAYERS = ['tr-tfr', 'tr-air', 'tr-rail', 'tr-amtrak', 'tr-path'];

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/** Popup text for a transportation feature, or '' when it is not one. */
export function transportPopup(f) {
  const p = f.properties || {}, L = f.layer?.id || '';
  if (L.startsWith('tr-tfr')) return `<b>FAA TFR ${esc(p.id)}: ${esc(p.label)}</b><br>${esc(p.title)}<br><span class="faint">${esc(p.means)}</span><br><a href="${TFR}/" target="_blank" rel="noopener">tfr.faa.gov</a> (altitudes, times and the full NOTAM)`;
  if (L.startsWith('tr-air')) return `<b>${esc(p.ARPT_NAME)}</b> (${esc(p.ARPT_ID)})<br>${esc(SITE_TYPES[p.SITE_TYPE_CODE] || 'Landing facility')}, ${p.FACILITY_USE_CODE === 'PU' ? 'public use' : 'private use'}${p.CITY ? `, ${esc(p.CITY)}` : ''}`;
  if (L.startsWith('tr-rail')) return `<b>Railroad</b><br>Owner: ${esc([p.RROWNER1, p.RROWNER2].filter(Boolean).join(', '))}${p.TRKRGHTS1 ? `<br>Trackage rights: ${esc([p.TRKRGHTS1, p.TRKRGHTS2, p.TRKRGHTS3].filter(Boolean).join(', '))}` : ''}`;
  if (L === 'tr-amtrak') return `<b>Amtrak: ${esc(p.name)}</b>${p.ROUTE_URL ? `<br><a href="${esc(p.ROUTE_URL)}" target="_blank" rel="noopener">Route page</a>` : ''}`;
  if (L === 'tr-path') return `<b>${esc(p.what)}</b>${p.name ? `<br>${esc(p.name)}` : ''}`;
  return '';
}
export const TRANSPORT_POPUP_LAYERS = ['tr-tfr', 'tr-air', 'tr-rail', 'tr-amtrak', 'tr-path'];
