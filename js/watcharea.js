// The watch area: the jurisdiction the hazard and situational awareness
// views look after. A city (its city limits), a county, a state, a place,
// this device's location, or several places at once (a university with
// campuses in three cities, a utility with plants in two counties), each
// with its own buffer of 0 miles or more. The agency sets the default in Settings; each person can
// use it, their device's location, or a pick of their own.
//
// Matching is by jurisdiction, not by a pin: a polygon warning counts when
// it touches any part of the area, and a zone or county alert counts when it
// names any county the area lies in (the NWS SAME county codes on every alert).
// Boundaries: Census Bureau TIGERweb (current vintage).
import * as store from './store.js';
import { agency } from './agency.js';
import { bbox, intersects } from './areas.js';
import { haversine, circle } from './geo.js';
import { bufferGeom } from './buffer.js';

const TIGER = 'https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb';
const L = { state: 'State_County/MapServer/0', county: 'State_County/MapServer/1', city: 'Places_CouSub_ConCity_SubMCD/MapServer/4' };
export const STATE_FIPS = { AL: '01', AK: '02', AZ: '04', AR: '05', CA: '06', CO: '08', CT: '09', DE: '10', DC: '11', FL: '12', GA: '13', HI: '15', ID: '16', IL: '17', IN: '18', IA: '19', KS: '20', KY: '21', LA: '22', ME: '23', MD: '24', MA: '25', MI: '26', MN: '27', MS: '28', MO: '29', MT: '30', NE: '31', NV: '32', NH: '33', NJ: '34', NM: '35', NY: '36', NC: '37', ND: '38', OH: '39', OK: '40', OR: '41', PA: '42', RI: '44', SC: '45', SD: '46', TN: '47', TX: '48', UT: '49', VT: '50', VA: '51', WA: '53', WV: '54', WI: '55', WY: '56', PR: '72' };
const ST_OF = Object.fromEntries(Object.entries(STATE_FIPS).map(([k, v]) => [v, k]));
export const STATE_NAME = { TX: 'Texas', OK: 'Oklahoma', LA: 'Louisiana', NM: 'New Mexico', AR: 'Arkansas' };
export const KINDS = {
  city: { label: 'City', hint: 'Inside the city limits, or touching them' },
  county: { label: 'County', hint: 'Anywhere in the county' },
  state: { label: 'State', hint: 'Anywhere in the state' },
  device: { label: 'My location', hint: 'This device, with a radius around it, and its county' },
  point: { label: 'A place', hint: 'A point with a buffer around it' },
  multi: { label: 'Several places', hint: 'Any of a list of cities, counties and places, each with its own buffer' },
};
/** The buffer in miles a spec asks for (a place's radius is its buffer). */
export const bufferOf = (s) => !s ? 0 : s.kind === 'point' ? Math.max(0, +(s.buffer ?? s.radius ?? 25) || 0) : s.kind === 'state' || s.kind === 'device' ? 0 : Math.max(0, +s.buffer || 0);
const bufTxt = (s) => { const b = bufferOf(s); return b ? ` + ${b} mi` : ''; };
const hash = (t) => { let h = 5381; for (const c of t) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0; return h.toString(36); };
const mi = (a, b, c, d) => haversine(a, b, c, d) / 1609.344;

// ── which area ──────────────────────────────────────────────────────────
/** The agency's default watch area (Settings, Agency). */
export const agencyArea = () => agency().watchArea || null;
/** This person's choice on this device: 'agency' (default), 'device', or an area of their own. */
export const myChoice = () => store.settings().myArea || 'agency';
export function setMyChoice(c) { store.saveSettings({ myArea: c || 'agency' }); }
/** The area spec in use here. Falls back to the old Hazard Awareness point. */
export function currentSpec() {
  const c = myChoice();
  if (c === 'device') return { kind: 'device', radius: +store.settings().myRadius || 10 };
  if (c && typeof c === 'object' && KINDS[c.kind]) return c;
  const a = agencyArea(); if (a && KINDS[a.kind]) return a;
  const h = store.settings().hzArea;
  if (h && Number.isFinite(h.lat)) return { kind: 'point', lat: h.lat, lon: h.lon, label: h.label || 'Picked place', radius: h.radius || 25 };
  return null;
}
export const specKey = (s) => !s ? '' : s.kind === 'device' ? `device:${s.radius || 10}` : s.kind === 'point' ? `point:${(+s.lat).toFixed(4)},${(+s.lon).toFixed(4)}:${bufferOf(s)}`
  : s.kind === 'multi' ? `multi:${hash((s.sites || []).map(specKey).join('|'))}:${(s.sites || []).length}` : `${s.kind}:${s.geoid}${bufferOf(s) ? `:b${bufferOf(s)}` : ''}`;
/** A site's own name, without the buffer. */
export const siteName = (s) => !s ? '' : s.kind === 'point' ? s.label || 'A place' : s.kind === 'county' ? `${s.name} County${s.st ? `, ${s.st}` : ''}` : s.kind === 'state' ? (STATE_NAME[s.st] || s.name || s.st) : `${s.name}${s.st ? `, ${s.st}` : ''}`;
export const specLabel = (s) => !s ? 'Not set' : s.kind === 'device' ? `My location (${s.radius || 10} mi)` : s.kind === 'point' ? `${s.label || 'A place'} (${bufferOf(s) ? `${bufferOf(s)} mi` : 'the point itself'})`
  : s.kind === 'multi' ? `${s.name || 'Several places'} (${(s.sites || []).length} place${(s.sites || []).length === 1 ? '' : 's'})` : `${siteName(s)}${bufTxt(s)}`;

// ── TIGERweb ────────────────────────────────────────────────────────────
async function tq(layer, params) {
  const u = `${TIGER}/${L[layer]}/query?${new URLSearchParams({ outFields: '*', returnGeometry: 'false', f: 'json', ...params })}`;
  const r = await fetch(u);
  if (!r.ok) throw new Error(`Census TIGERweb answered ${r.status}`);
  const j = await r.json();
  if (j.error) throw new Error(`Census TIGERweb: ${j.error.message || 'error'}`);
  return j;
}
const mem = {};
/** Counties or cities in a state, for the pickers: [{ geoid, name }] sorted by name. */
export async function choices(kind, st = 'TX') {
  const k = `emt:tiger:${kind}:${st}`;
  if (mem[k]) return mem[k];
  try { const c = JSON.parse(localStorage.getItem(k) || 'null'); if (c?.length) return (mem[k] = c); } catch { /* none */ }
  const j = await tq(kind, { where: `STATE='${STATE_FIPS[st]}'`, outFields: 'BASENAME,GEOID', orderByFields: 'BASENAME' });
  const out = (j.features || []).map(f => ({ geoid: f.attributes.GEOID, name: f.attributes.BASENAME })).sort((a, b) => a.name.localeCompare(b.name));
  mem[k] = out; try { localStorage.setItem(k, JSON.stringify(out)); } catch { /* full */ }
  return out;
}
async function shape(kind, where, offset) {
  const j = await tq(kind, { where, outFields: 'BASENAME,NAME,GEOID,STATE,INTPTLAT,INTPTLON', returnGeometry: 'true', outSR: '4326', maxAllowableOffset: String(offset), geometryPrecision: '4', f: 'geojson' });
  const f = j.features?.[0]; if (!f) throw new Error('That place was not found in the Census boundaries.');
  return f;
}
async function countiesTouching(geom, stfips) {
  const b = bbox([geom]);
  const j = await tq('county', { geometry: b.join(','), geometryType: 'esriGeometryEnvelope', inSR: '4326', spatialRel: 'esriSpatialRelIntersects', where: stfips ? `STATE='${stfips}'` : '1=1', outFields: 'GEOID,BASENAME', returnGeometry: 'true', outSR: '4326', maxAllowableOffset: '0.002', geometryPrecision: '4', f: 'geojson' });
  return (j.features || []).filter(f => intersects(f.geometry, geom)).map(f => ({ geoid: f.properties.GEOID, name: f.properties.BASENAME }));
}
async function countyAt(lat, lon) {
  const j = await tq('county', { geometry: `${lon},${lat}`, geometryType: 'esriGeometryPoint', inSR: '4326', spatialRel: 'esriSpatialRelIntersects', outFields: 'GEOID,BASENAME,STATE' });
  const a = j.features?.[0]?.attributes; return a ? { geoid: a.GEOID, name: a.BASENAME, st: ST_OF[a.STATE] } : null;
}
/** This device's location, if the person allows it. */
export function deviceLocation() {
  return new Promise((ok, no) => {
    if (!navigator.geolocation) return no(new Error('This browser cannot share its location.'));
    navigator.geolocation.getCurrentPosition(p => ok({ lat: +p.coords.latitude.toFixed(4), lon: +p.coords.longitude.toFixed(4), acc: p.coords.accuracy }),
      e => no(new Error(e.code === 1 ? 'Location is blocked for this site. Allow it in the browser, or pick a city or county.' : 'Could not get this device\'s location.')), { timeout: 15000, maximumAge: 300000 });
  });
}
const far = (lat, lon, b) => Math.max(...[[b[1], b[0]], [b[1], b[2]], [b[3], b[0]], [b[3], b[2]]].map(([y, x]) => mi(lat, lon, y, x)));

/**
 * The area, ready to use: { kind, spec, label, lat, lon (focal point), radius (mi, reaches
 * the whole area), geom (polygon), counties: [5-digit FIPS], st, stfips }. Boundaries are
 * kept on this device after the first download.
 */
export async function resolve(spec) {
  if (!spec) return null;
  if (spec.kind === 'multi') return resolveMulti(spec);
  const key = `emt:area:${specKey(spec)}`;
  if (spec.kind !== 'device') { try { const c = JSON.parse(localStorage.getItem(key) || 'null'); if (c?.geom) return { ...c, spec }; } catch { /* none */ } }
  let a;
  const buf = bufferOf(spec);
  if (spec.kind === 'device' || spec.kind === 'point') {
    const p = spec.kind === 'device' ? await deviceLocation() : { lat: +spec.lat, lon: +spec.lon };
    const r = spec.kind === 'device' ? (+spec.radius || 10) : buf;
    // 0 miles means the point itself: a circle about 250 feet across, so a warning has to cover the spot.
    const geom = { type: 'Polygon', coordinates: [circle(p.lat, p.lon, Math.max(r, 0.025) * 1609.344, 64)] };
    const c = await countyAt(p.lat, p.lon).catch(() => null);
    const cs = spec.kind === 'point' && r > 0 ? await countiesTouching(geom, null).catch(() => null) : null;
    a = { kind: spec.kind, label: spec.kind === 'device' ? `My location${c ? ` (${c.name} County)` : ''}` : spec.label || 'Picked place', lat: p.lat, lon: p.lon, radius: r, buffer: spec.kind === 'point' ? r : 0,
      geom, counties: cs?.length ? cs.map(x => x.geoid) : c ? [c.geoid] : [], countyNames: cs?.length ? cs.map(x => x.name) : c ? [c.name] : [], st: c?.st || agency().state || 'TX' };
  } else {
    const st = spec.st || agency().state || 'TX', stfips = STATE_FIPS[st];
    const f = spec.kind === 'state' ? await shape('state', `STATE='${stfips}'`, 0.01)
      : await shape(spec.kind, `GEOID='${spec.geoid}'`, spec.kind === 'city' ? 0.0005 : 0.002);
    const p = f.properties, lat = +p.INTPTLAT, lon = +p.INTPTLON;
    const geom = buf ? bufferGeom(f.geometry, buf) : f.geometry, b = bbox([geom]);
    // With a buffer, county-wide alerts count for every county the buffer reaches, across state lines.
    const cs = spec.kind === 'county' && !buf ? [{ geoid: p.GEOID, name: p.BASENAME }] : spec.kind === 'state' ? [] : await countiesTouching(geom, buf ? null : stfips);
    const name = spec.kind === 'county' ? `${p.BASENAME} County, ${st}` : spec.kind === 'state' ? (STATE_NAME[st] || p.NAME) : `${p.BASENAME}, ${st}`;
    a = { kind: spec.kind, label: `${name}${buf ? ` + ${buf} mi` : ''}`, name, lat, lon, radius: Math.ceil(far(lat, lon, b)), buffer: buf,
      geom, core: buf ? f.geometry : null, counties: cs.map(c => c.geoid), countyNames: cs.map(c => c.name), st };
  }
  a.stfips = STATE_FIPS[a.st] || '';
  if (spec.kind !== 'device') { try { localStorage.setItem(key, JSON.stringify(a)); } catch { /* full: fetch again next time */ } }
  return { ...a, spec };
}
/**
 * Several places as one area: geom is all of their zones together, counties all of
 * their counties, and sites each place on its own (for "which place does this reach").
 * A place that cannot be loaded is listed in missing; the rest still work.
 */
async function resolveMulti(spec) {
  const list = (spec.sites || []).filter(s => KINDS[s.kind] && s.kind !== 'multi' && s.kind !== 'device');
  if (!list.length) throw new Error('Add at least one place to watch.');
  const got = await Promise.all(list.map(s => resolve(s).then(a => ({ a }), err => ({ err, s }))));
  const sites = got.filter(g => g.a).map(g => g.a), missing = got.filter(g => g.err).map(g => `${siteName(g.s)} (${g.err.message})`);
  if (!sites.length) throw new Error(`None of the places could be loaded: ${missing.join('; ')}`);
  const polys = sites.flatMap(x => x.geom.type === 'MultiPolygon' ? x.geom.coordinates : [x.geom.coordinates]);
  const geom = { type: 'MultiPolygon', coordinates: polys }, b = bbox([geom]);
  const lat = (b[1] + b[3]) / 2, lon = (b[0] + b[2]) / 2;
  const cmap = new Map(); sites.forEach(x => x.counties.forEach((c, i) => cmap.set(c, x.countyNames[i])));
  const sts = [...new Set(sites.map(x => x.st))];
  return { kind: 'multi', label: spec.name || `${sites.length} places`, lat, lon, radius: Math.ceil(far(lat, lon, b)), geom,
    counties: [...cmap.keys()], countyNames: [...cmap.values()], st: sts[0], sts, stfips: STATE_FIPS[sts[0]] || '',
    sites: sites.map(x => ({ kind: x.kind, label: x.label, name: x.name || x.label, lat: x.lat, lon: x.lon, radius: x.radius, buffer: x.buffer, geom: x.geom, core: x.core || null, counties: x.counties, countyNames: x.countyNames, st: x.st, stfips: x.stfips })),
    missing, spec };
}

/** Does an NWS alert reach any part of the area? */
export function inArea(alert, area) {
  if (!area) return false;
  if (area.sites) return area.sites.some(x => inArea(alert, x));
  const same = alert.same || [];
  if (area.kind === 'state') return same.some(s => s.slice(-5, -3) === area.stfips) || (alert.ugc || []).some(u => u.startsWith(area.st)) || (!!alert.geometry && intersects(alert.geometry, area.geom));
  if (alert.geometry) return intersects(alert.geometry, area.geom);
  // County UGC codes (TXC257) say the same as SAME (048257) when SAME is missing.
  const ugcC = (alert.ugc || []).map(u => /^([A-Z]{2})C(\d{3})$/.exec(u)).filter(Boolean).map(m => `${STATE_FIPS[m[1]] || ''}${m[2]}`);
  return same.some(s => area.counties.includes(s.slice(-5))) || ugcC.some(c => area.counties.includes(c));
}
/** The places in a several-places area that an alert reaches (empty for a single area). */
export const sitesHit = (alert, area) => area?.sites ? area.sites.filter(x => inArea(alert, x)).map(x => x.label) : [];
/** The places a geometry (storm report, outlook, fire) touches. */
export const sitesTouching = (g, area) => area?.sites && g ? area.sites.filter(x => intersects(g, x.geom)).map(x => x.label) : [];
/** One plain line for what the area covers. */
export function areaLine(area) {
  if (!area) return '';
  if (area.kind === 'multi') return `${area.label}: anything reaching any of ${area.sites.map(x => x.label).join('; ')}. County-wide alerts count for ${area.countyNames.length} ${area.countyNames.length === 1 ? 'county' : 'counties'} the zones reach.${area.missing?.length ? ` Not loaded: ${area.missing.join('; ')}.` : ''}`;
  if (area.buffer && area.kind !== 'point') return `${area.label}: anything within ${area.buffer} miles of ${area.name}, and county-wide alerts for ${area.countyNames.length > 2 ? `the ${area.countyNames.length} counties the buffer reaches` : `${area.countyNames.join(' and ')} ${area.countyNames.length === 1 ? 'County' : 'counties'}`}.`;
  if (area.kind === 'county') return `${area.label}: anything touching the county.`;
  if (area.kind === 'state') return `${area.label}: anything in the state.`;
  if (area.kind === 'city') return `${area.label}: anything touching the city limits, and county-wide alerts for ${area.countyNames.length > 1 ? `${area.countyNames.join(' and ')} counties` : `${area.countyNames[0] || 'its'} County`}.`;
  if (area.kind === 'point' && !area.buffer) return `${area.label}: alerts that cover the point itself, and county-wide alerts for ${area.countyNames[0] ? `${area.countyNames[0]} County` : 'its county'}.`;
  const cn = area.countyNames || [];
  return `${area.label}: within ${area.radius} miles, and county-wide alerts for ${cn.length > 2 ? `the ${cn.length} counties the circle reaches` : cn.length ? `${cn.join(' and ')} ${cn.length === 1 ? 'County' : 'counties'}` : 'the county'}.`;
}
