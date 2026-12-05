// Live hazard feeds for Hazard Awareness: what each source says about the
// area, read in the browser straight from the agencies (all allow it).
// Each hazard has a fetch (data for the map) and an assess (what it means
// for one point: a level 0-4 and plain-language lines).
//
// Sources: NWS api.weather.gov (alerts, points, zones); NOAA SPC outlooks;
// Iowa Environmental Mesonet (SPC watches and mesoscale discussions, local
// storm reports, NEXRAD radar tiles); NHC through NOAA map services; USGS
// earthquakes and volcanoes; NWS National Water Prediction Service gauges.
import { contains, intersects } from './areas.js';
import { haversine } from './geo.js';

async function j(url, { signal } = {}) {
  const r = await fetch(url, { signal, headers: { Accept: 'application/geo+json, application/json' } });
  if (!r.ok) throw new Error(`${new URL(url).host} answered ${r.status}`);
  return r.json();
}
const FC = (features = []) => ({ type: 'FeatureCollection', features });
const iso = (d = new Date()) => new Date(d).toISOString().slice(0, 16) + 'Z';
const mi = (lat1, lon1, lat2, lon2) => haversine(lat1, lon1, lat2, lon2) / 1609.344;
export const LEVELS = [
  { n: 0, label: 'None', color: '#3a4a5e' },
  { n: 1, label: 'Monitor', color: '#2ee6a6' },
  { n: 2, label: 'Elevated', color: '#ffd166' },
  { n: 3, label: 'High', color: '#ff9f1c' },
  { n: 4, label: 'Extreme', color: '#ff3b5c' },
];

// ── area: what NWS knows about a point ──────────────────────────────────
/** County, forecast zone, NWS office, radar and nearest place for a point. */
export async function pointInfo(lat, lon, opts) {
  const p = (await j(`https://api.weather.gov/points/${lat.toFixed(4)},${lon.toFixed(4)}`, opts)).properties;
  const rl = p.relativeLocation?.properties || {};
  const county = await j(p.county, opts).catch(() => null);
  return { lat, lon, cwa: p.cwa, radar: p.radarStation, tz: p.timeZone, city: rl.city || '', state: rl.state || '', countyName: county?.properties?.name || '', countyId: p.county?.split('/').pop() || '', zoneId: p.forecastZone?.split('/').pop() || '', countyGeom: county?.geometry || null };
}

// ── NWS alerts ──────────────────────────────────────────────────────────
// Colors from the NWS hazard map, so warnings look the way people expect.
export const NWS_COLOR = {
  'Tornado Warning': '#FF0000', 'Extreme Wind Warning': '#FF8C00', 'Severe Thunderstorm Warning': '#FFA500', 'Tornado Watch': '#FFFF00', 'Severe Thunderstorm Watch': '#DB7093',
  'Special Weather Statement': '#FFE4B5', 'Flash Flood Warning': '#8B0000', 'Flash Flood Watch': '#2E8B57', 'Flood Warning': '#00FF00', 'Flood Watch': '#2E8B57', 'Flood Advisory': '#00FF7F', 'Flash Flood Statement': '#8B0000', 'Flood Statement': '#00FF00',
  'Hurricane Warning': '#DC143C', 'Hurricane Watch': '#FF00FF', 'Tropical Storm Warning': '#B22222', 'Tropical Storm Watch': '#F08080', 'Storm Surge Warning': '#B524F7', 'Storm Surge Watch': '#DB7FF7', 'Hurricane Local Statement': '#FFE4B5', 'Tropical Cyclone Local Statement': '#FFE4B5',
  'Winter Storm Warning': '#FF69B4', 'Winter Storm Watch': '#4682B4', 'Ice Storm Warning': '#8B008B', 'Blizzard Warning': '#FF4500', 'Winter Weather Advisory': '#7B68EE', 'Extreme Cold Warning': '#0000FF', 'Extreme Cold Watch': '#5F9EA0', 'Cold Weather Advisory': '#AFEEEE', 'Wind Chill Warning': '#B0C4DE', 'Wind Chill Advisory': '#AFEEEE', 'Freeze Warning': '#483D8B', 'Freeze Watch': '#00FFFF', 'Frost Advisory': '#6495ED', 'Hard Freeze Warning': '#9400D3',
  'Extreme Heat Warning': '#C71585', 'Excessive Heat Warning': '#C71585', 'Extreme Heat Watch': '#800000', 'Excessive Heat Watch': '#800000', 'Heat Advisory': '#FF7F50',
  'High Wind Warning': '#DAA520', 'High Wind Watch': '#B8860B', 'Wind Advisory': '#D2B48C', 'Dust Storm Warning': '#FFE4C4', 'Blowing Dust Advisory': '#BDB76B', 'Dense Fog Advisory': '#708090',
  'Red Flag Warning': '#FF1493', 'Fire Weather Watch': '#FFDEAD', 'Tsunami Warning': '#FD6347', 'Tsunami Advisory': '#D2691E', 'Tsunami Watch': '#FF00FF', 'Earthquake Warning': '#8B4513',
};
/** Which hazard on the board an NWS alert belongs to. */
export function alertHazard(event = '') {
  if (/tornado|severe thunderstorm|extreme wind|special weather statement/i.test(event)) return 'severe';
  if (/hurricane|tropical|storm surge|typhoon/i.test(event)) return 'tropical';
  if (/tsunami/i.test(event)) return 'tsunami';
  if (/flood|hydrologic/i.test(event)) return 'flood';
  if (/winter|ice storm|blizzard|freez|frost|cold|wind chill|snow|avalanche|sleet/i.test(event)) return 'winter';
  if (/heat/i.test(event)) return 'heat';
  if (/red flag|fire weather/i.test(event)) return 'fire';
  if (/earthquake/i.test(event)) return 'quake';
  if (/wind|dust/i.test(event)) return 'wind';
  return 'other';
}
/** Level of one alert: warnings high, watches and advisories lower; damage tags raise it. */
export function alertLevel(a) {
  const e = a.event || '', p = a.parameters || {}, tags = [...(p.tornadoDamageThreat || []), ...(p.thunderstormDamageThreat || []), ...(p.flashFloodDamageThreat || [])].join(' ');
  if (/emergency/i.test(e) || /CATASTROPHIC|DESTRUCTIVE/i.test(tags) || /^(Tornado|Extreme Wind|Hurricane|Storm Surge|Tsunami) Warning$/.test(e)) return 4;
  if (/CONSIDERABLE/i.test(tags) || /Warning/.test(e)) return 3;
  if (/^(Tornado|Hurricane|Storm Surge|Tsunami) Watch$/.test(e)) return 3;
  if (/Watch/.test(e)) return 2;
  return 1;
}
/** The useful details NWS puts in the alert's parameters, in plain words. */
export function alertTags(a) {
  const p = a.parameters || {}, out = [];
  const one = (k) => (p[k] || [])[0];
  if (one('tornadoDetection')) out.push(`Tornado ${one('tornadoDetection').toLowerCase()}`);
  if (one('tornadoDamageThreat')) out.push(`${one('tornadoDamageThreat').toLowerCase()} tornado damage threat`);
  if (one('thunderstormDamageThreat')) out.push(`${one('thunderstormDamageThreat').toLowerCase()} damage threat`);
  if (one('maxHailSize') && +one('maxHailSize') > 0) out.push(`hail to ${(+one('maxHailSize')).toFixed(2).replace(/\.?0+$/, '')} in`);
  if (one('maxWindGust')) out.push(`gusts to ${one('maxWindGust').toLowerCase().replace(/\s*mph/, ' mph')}`);
  if (one('flashFloodDetection')) out.push(`flash flooding ${one('flashFloodDetection').toLowerCase()}`);
  if (one('flashFloodDamageThreat')) out.push(`${one('flashFloodDamageThreat').toLowerCase()} flash flood damage threat`);
  return out;
}
const slim = (f) => {
  const p = f.properties;
  return { id: p.id, event: p.event, headline: p.headline || p.parameters?.NWSheadline?.[0] || '', areaDesc: p.areaDesc, severity: p.severity, urgency: p.urgency, certainty: p.certainty,
    sent: p.sent, onset: p.onset || p.effective, expires: p.ends || p.expires, sender: p.senderName, description: p.description || '', instruction: p.instruction || '', parameters: p.parameters || {},
    zones: p.affectedZones || [], ugc: p.geocode?.UGC || [], same: p.geocode?.SAME || [], hazard: alertHazard(p.event), color: NWS_COLOR[p.event] || '#c0c8d4', geometry: f.geometry };
};
/** Active alerts for a point (every one that covers it, zone-based too). */
export async function alertsAt(lat, lon, opts) {
  const d = await j(`https://api.weather.gov/alerts/active?point=${lat.toFixed(4)},${lon.toFixed(4)}`, opts);
  return (d.features || []).map(slim);
}
/** Active alerts in these states, for the map (only polygon warnings draw on their own). */
export async function alertsIn(states, opts) {
  if (!states.length) return [];
  const d = await j(`https://api.weather.gov/alerts/active?area=${states.join(',')}`, opts);
  return (d.features || []).map(slim);
}
const zoneCache = new Map();
/** Outline of an NWS zone or county (cached). */
export async function zoneGeom(url, opts) {
  if (!zoneCache.has(url)) zoneCache.set(url, j(url, opts).then(z => z.geometry).catch(() => null));
  return zoneCache.get(url);
}

// ── SPC convective outlooks ─────────────────────────────────────────────
export const SPC_CAT = {
  TSTM: { n: 0, label: 'General thunderstorms', short: 'Thunder', fill: '#C1E9C1' },
  MRGL: { n: 1, label: 'Marginal', fill: '#66A366' },
  SLGT: { n: 2, label: 'Slight', fill: '#FFE066' },
  ENH: { n: 3, label: 'Enhanced', fill: '#FFA366' },
  MDT: { n: 4, label: 'Moderate', fill: '#E06666' },
  HIGH: { n: 5, label: 'High', fill: '#EE99EE' },
};
/** What each category means, in the SPC's words, for the briefing. */
export const SPC_MEANS = {
  TSTM: 'thunderstorms, no severe expected', MRGL: 'isolated severe storms possible, limited in how long and how strong',
  SLGT: 'scattered severe storms possible, short-lived and not widespread, isolated intense storms possible', ENH: 'numerous severe storms possible, more persistent and widespread, a few intense',
  MDT: 'widespread severe storms likely, long-lived and intense', HIGH: 'widespread severe storms expected, long-lived, very intense and widespread',
};
const SPC = 'https://www.spc.noaa.gov/products/outlook';
/** Day 1 to 3 convective outlooks: categorical, and the hazard probabilities. */
export async function spcOutlook(day, opts) {
  const kinds = day === 3 ? ['cat', 'prob'] : ['cat', 'torn', 'wind', 'hail'];
  const got = await Promise.all(kinds.map(k => j(`${SPC}/day${day}otlk_${k}.nolyr.geojson`, opts).catch(() => FC())));
  const o = { day }; kinds.forEach((k, i) => { o[k] = got[i]; });
  const p = o.cat.features.find(f => f.properties?.ISSUE_ISO)?.properties || {};
  o.issued = p.ISSUE_ISO || null; o.valid = p.VALID_ISO || null; o.expires = p.EXPIRE_ISO || null; o.forecaster = p.FORECASTER || '';
  return o;
}
const inside = (f, lon, lat) => f.geometry && contains(f.geometry, lon, lat);
/** The outlook at a point: highest category, each probability and conditional intensity group. */
export function outlookAt(o, lon, lat) {
  if (!o) return null;
  const cat = (o.cat?.features || []).filter(f => SPC_CAT[f.properties.LABEL] && inside(f, lon, lat)).sort((a, b) => SPC_CAT[b.properties.LABEL].n - SPC_CAT[a.properties.LABEL].n)[0]?.properties.LABEL || null;
  const probs = {};
  for (const k of ['torn', 'wind', 'hail', 'prob']) {
    const fs = (o[k]?.features || []).filter(f => inside(f, lon, lat));
    const pct = Math.max(0, ...fs.map(f => +f.properties.LABEL).filter(Number.isFinite)) * 100;
    const cig = Math.max(0, ...fs.map(f => /^CIG(\d)$/.exec(f.properties.LABEL)?.[1]).filter(Boolean).map(Number));
    const sig = fs.some(f => f.properties.LABEL === 'SIGN');
    if (pct || cig || sig) probs[k] = { pct: Math.round(pct), cig, sig };
  }
  return { cat, probs };
}
/** The outlook over an area: the highest category and probabilities that touch any part of it. */
export function outlookOver(o, geom) {
  if (!o) return null;
  const hit = (f) => f.geometry && intersects(f.geometry, geom);
  const cat = (o.cat?.features || []).filter(f => SPC_CAT[f.properties.LABEL] && hit(f)).sort((a, b) => SPC_CAT[b.properties.LABEL].n - SPC_CAT[a.properties.LABEL].n)[0]?.properties.LABEL || null;
  const probs = {};
  for (const k of ['torn', 'wind', 'hail', 'prob']) {
    const fs = (o[k]?.features || []).filter(hit);
    const pct = Math.max(0, ...fs.map(f => +f.properties.LABEL).filter(Number.isFinite)) * 100;
    const cig = Math.max(0, ...fs.map(f => /^CIG(\d)$/.exec(f.properties.LABEL)?.[1]).filter(Boolean).map(Number));
    const sig = fs.some(f => f.properties.LABEL === 'SIGN');
    if (pct || cig || sig) probs[k] = { pct: Math.round(pct), cig, sig };
  }
  return { cat, probs };
}
const PROB_WORD = { torn: 'tornado', wind: 'damaging wind', hail: 'large hail', prob: 'severe weather' };
/** "Enhanced risk (3 of 5): 10% tornado (stronger tornadoes possible), 30% damaging wind, 15% large hail." */
export function outlookText(at) {
  if (!at?.cat) return 'No thunderstorms forecast.';
  const c = SPC_CAT[at.cat];
  const head = at.cat === 'TSTM' ? 'General thunderstorms, no severe expected' : `${c.label} risk (${c.n} of 5): ${SPC_MEANS[at.cat]}`;
  const ps = Object.entries(at.probs).filter(([, v]) => v.pct).map(([k, v]) => `${v.pct}% ${PROB_WORD[k]}${v.cig ? ` (conditional intensity group ${v.cig} of 3: stronger ${k === 'torn' ? 'tornadoes' : k === 'hail' ? 'hail' : 'gusts'} possible)` : v.sig ? ' (significant severe possible)' : ''}`);
  return `${head}${ps.length ? `. Within 25 miles: ${ps.join(', ')}` : ''}.`;
}

// ── SPC watches and mesoscale discussions (Iowa Environmental Mesonet) ──
const IEM = 'https://mesonet.agron.iastate.edu';
/** Watch outlines in effect now. */
export async function spcWatches(opts) {
  const d = await j(`${IEM}/api/1/spc_watch_outline.geojson?valid=${iso()}`, opts);
  return FC((d.features || []).map(f => ({ ...f, properties: { ...f.properties, label: `${f.properties.type === 'TOR' ? 'Tornado' : 'Severe Thunderstorm'} Watch ${f.properties.num}`, color: f.properties.type === 'TOR' ? '#FFFF00' : '#DB7093' } })));
}
/** Mesoscale discussions in effect now. */
export async function spcMDs(opts) {
  const d = await j(`${IEM}/api/1/nws/spc_mcd.geojson?valid=${iso()}`, opts);
  return FC((d.features || []).map(f => ({ ...f, properties: { ...f.properties, label: `MD ${f.properties.num}`, url: `https://www.spc.noaa.gov/products/md/${f.properties.year}/md${String(f.properties.num).padStart(4, '0')}.html` } })));
}
/** Local storm reports in these states over the last `hours`. */
export async function stormReports(states, hours = 24, opts) {
  if (!states.length) return FC();
  const d = await j(`${IEM}/geojson/lsr.php?states=${states.join(',')}&hours=${hours}`, opts);
  return FC((d.features || []).map(f => ({ type: 'Feature', geometry: f.geometry || { type: 'Point', coordinates: [f.properties.lon, f.properties.lat] }, properties: (({ type, typetext, magnitude, unit, city, county, state, remark, source, valid, wfo }) => ({ type, typetext, magnitude, unit, city, county, state, remark, source, valid, wfo, kind: LSR_KIND(type) }))(f.properties) })));
}
const LSR_KIND = (t) => ({ T: 'tornado', C: 'tornado', H: 'hail', D: 'wind', G: 'wind', O: 'wind', N: 'wind', M: 'wind', F: 'flood', E: 'flood' }[t] || 'other');
export const LSR_COLOR = { tornado: '#ff3b5c', hail: '#4cc9f0', wind: '#ffd166', flood: '#2ee6a6', other: '#b8c2d0' };

// ── radar ───────────────────────────────────────────────────────────────
/** NEXRAD base reflectivity mosaic tiles: now, and every 5 minutes back to 50. */
export const radarTiles = (minsAgo = 0) => `${IEM}/cache/tile.py/1.0.0/nexrad-n0q-900913${minsAgo ? `-m${String(minsAgo).padStart(2, '0')}m` : ''}/{z}/{x}/{y}.png`;
export async function radarTime(opts) { return (await j(`${IEM}/data/gis/images/4326/USCOMP/n0q_0.json`, opts)).meta?.valid || null; }

// ── tropical (NHC through NOAA map services) ────────────────────────────
const NHC = 'https://mapservices.weather.noaa.gov/tropical/rest/services/tropical/NHC_tropical_weather/MapServer';
let nhcLayers = null;
const lc = (o) => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [k.toLowerCase(), v]));
async function q(layer, opts) { const d = await j(`${NHC}/${layer}/query?where=1%3D1&outFields=*&f=geojson`, opts); return (d.features || []).map(f => ({ ...f, properties: lc(f.properties) })); }
/** Active storms (cones, tracks, forecast points, coastal watches and warnings) and the outlook areas. */
export async function tropical(opts) {
  if (!nhcLayers) nhcLayers = j(`${NHC}?f=json`, opts).then(d => d.layers || []);
  const L = await nhcLayers;
  const by = (re) => L.filter(l => re.test(l.name)).map(l => l.id);
  const grab = async (ids) => (await Promise.all(ids.map(id => q(id, opts).catch(() => [])))).flat();
  const [cones, tracks, points, ww, areas] = await Promise.all([grab(by(/ Forecast Cone$/)), grab(by(/ Forecast Track$/)), grab(by(/ Forecast Points$/)), grab(by(/ Watch-Warning$/)), grab(by(/^Seven-Day: Potential Development Region$/))]);
  return { cones: FC(cones), tracks: FC(tracks), points: FC(points), ww: FC(ww), areas: FC(areas) };
}
const TC_TYPE = { HU: 'Hurricane', MH: 'Major Hurricane', TS: 'Tropical Storm', TD: 'Tropical Depression', STS: 'Subtropical Storm', STD: 'Subtropical Depression', PTC: 'Potential Tropical Cyclone', PT: 'Post-Tropical Cyclone' };
export const tcName = (p) => `${TC_TYPE[p.stormtype] || p.stormtype || 'Storm'} ${p.stormname ? p.stormname.charAt(0) + p.stormname.slice(1).toLowerCase() : ''}`.trim();

// ── earthquakes, volcanoes ──────────────────────────────────────────────
/** USGS earthquakes, magnitude 2.5 and up, past day or week. */
export async function quakes(period = 'week', opts) { return j(`https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_${period}.geojson`, opts); }
/** US volcanoes above normal (USGS HANS), with locations. */
export async function volcanoes(opts) {
  const d = await j('https://volcanoes.usgs.gov/hans-public/api/volcano/getCapElevated', opts);
  return FC((Array.isArray(d) ? d : []).filter(v => Number.isFinite(v.latitude)).map(v => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [v.longitude, v.latitude] }, properties: { name: v.volcano_name_appended || v.volcano_name, level: v.alert_level, color: v.color_code, obs: v.obs_fullname, url: v.notice_url || '', sent: v.sent_utc || '' } })));
}
export const AVIATION = { GREEN: '#2ee6a6', YELLOW: '#ffd166', ORANGE: '#ff9f1c', RED: '#ff3b5c' };

// ── river gauges (NWS National Water Prediction Service) ────────────────
export const FLOOD_CAT = { no_flooding: { n: 0, label: 'Below flood stage', color: '#2ee6a6' }, action: { n: 1, label: 'Action stage', color: '#ffd166' }, minor: { n: 2, label: 'Minor flooding', color: '#ff9f1c' }, moderate: { n: 3, label: 'Moderate flooding', color: '#ff3b5c' }, major: { n: 4, label: 'Major flooding', color: '#c77dff' } };
/** Gauges within a box around the point, with observed and forecast flood category. */
export async function gauges(lat, lon, radiusMi, opts) {
  const dy = radiusMi / 69, dx = dy / Math.cos(lat * Math.PI / 180);
  const d = await j(`https://api.water.noaa.gov/nwps/v1/gauges?bbox.xmin=${(lon - dx).toFixed(3)}&bbox.ymin=${(lat - dy).toFixed(3)}&bbox.xmax=${(lon + dx).toFixed(3)}&bbox.ymax=${(lat + dy).toFixed(3)}&srid=EPSG_4326`, opts);
  return FC((d.gauges || []).map(g => {
    const o = g.status?.observed || {}, fc = g.status?.forecast || {};
    const cat = (c) => FLOOD_CAT[c] ? c : null;
    return { type: 'Feature', geometry: { type: 'Point', coordinates: [g.longitude, g.latitude] }, properties: { lid: g.lid, name: g.name, obs: o.primary > -999 ? o.primary : null, unit: o.primaryUnit || 'ft', obsCat: cat(o.floodCategory), obsAt: o.validTime, fc: fc.primary > -999 ? fc.primary : null, fcCat: cat(fc.floodCategory), fcAt: fc.validTime, url: `https://water.noaa.gov/gauges/${g.lid}` } };
  }));
}

// ── assessments: what it means for the area ─────────────────────────────
const within = (f, lat, lon, r) => { const [x, y] = f.geometry.coordinates; return mi(lat, lon, y, x) <= r; };
const nearPoly = (f, lat, lon, r) => f.geometry && (contains(f.geometry, lon, lat) || ringPts(f.geometry).some(([x, y]) => mi(lat, lon, y, x) <= r));
function ringPts(g) { return g.type === 'Polygon' ? g.coordinates.flat() : g.type === 'MultiPolygon' ? g.coordinates.flat(2) : g.type === 'LineString' ? g.coordinates : g.type === 'MultiLineString' ? g.coordinates.flat() : g.type === 'Point' ? [g.coordinates] : []; }
const fmtT = (s, tz) => s ? new Date(s).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit', ...(tz ? { timeZone: tz } : {}) }) : '';
const alertLines = (as, tz) => as.sort((a, b) => b.level - a.level).map(a => ({ level: a.level, text: `${a.event}${a.expires ? ` until ${fmtT(a.expires, tz)}` : ''}${alertTags(a).length ? `: ${alertTags(a).join(', ')}` : ''}`, alert: a }));

/** Severe storms and tornadoes at the area. */
export function assessSevere(D, A) {
  const out = { level: 0, lines: [], alerts: [] };
  const mine = (D.alertsHere || []).filter(a => a.hazard === 'severe').map(a => ({ ...a, level: alertLevel(a) }));
  out.alerts = alertLines(mine, A.tz);
  // With an area (city, county, state): anything touching it. Without: the point and radius.
  const G = A.geom, at = (o) => G ? outlookOver(o, G) : outlookAt(o, A.lon, A.lat);
  const w = (D.watches?.features || []).filter(f => G ? f.geometry && intersects(f.geometry, G) : contains(f.geometry, A.lon, A.lat));
  const md = (D.mds?.features || []).filter(f => G ? f.geometry && intersects(f.geometry, G) : nearPoly(f, A.lat, A.lon, 15));
  const o1 = at(D.otlk1), o2 = at(D.otlk2), o3 = at(D.otlk3);
  const lsr = (D.lsr?.features || []).filter(f => G ? intersects(f.geometry, G) : within(f, A.lat, A.lon, A.radius));
  const catLv = { MRGL: 1, SLGT: 2, ENH: 3, MDT: 4, HIGH: 4 };
  out.level = Math.max(0, ...mine.map(a => a.level), w.length ? (w.some(f => f.properties.type === 'TOR') ? 3 : 2) : 0, md.length ? 2 : 0, catLv[o1?.cat] || 0, Math.min(2, catLv[o2?.cat] || 0), Math.min(1, catLv[o3?.cat] || 0));
  for (const f of w) out.lines.push(`${f.properties.label} in effect until ${fmtT(f.properties.utc_expired, A.tz)}.`);
  for (const f of md) out.lines.push(`SPC mesoscale discussion ${f.properties.num}${f.properties.concerning ? ` (${f.properties.concerning.toLowerCase()})` : ''}${f.properties.watch_confidence ? `, ${Math.round(f.properties.watch_confidence)}% chance of a watch` : ''}.`);
  out.lines.push(`Today (SPC Day 1): ${outlookText(o1)}`);
  if (o2?.cat && o2.cat !== 'TSTM') out.lines.push(`Tomorrow (Day 2): ${outlookText(o2)}`);
  if (o3?.cat && o3.cat !== 'TSTM') out.lines.push(`Day 3: ${outlookText(o3)}`);
  if (lsr.length) {
    const k = (t) => lsr.filter(f => f.properties.kind === t).length;
    out.lines.push(`Storm reports ${G ? `in ${A.label || 'the area'}` : `within ${A.radius} miles`}: ${[['tornado', 'tornado or funnel cloud'], ['hail', 'hail'], ['wind', 'wind or damage'], ['flood', 'flooding']].filter(([t]) => k(t)).map(([t, w]) => `${k(t)} ${w}`).join(', ') || `${lsr.length} other`}.`);
  }
  out.summary = mine.length ? out.alerts[0].text : w.length ? w[0].properties.label : o1?.cat && o1.cat !== 'TSTM' ? `${SPC_CAT[o1.cat].label} risk today` : o2?.cat && o2.cat !== 'TSTM' ? `${SPC_CAT[o2.cat].label} risk tomorrow` : 'No severe weather expected';
  out.o1 = o1; out.o2 = o2; out.o3 = o3; out.lsr = lsr; out.watches = w; out.mds = md;
  return out;
}
/** Hazards that NWS alerts carry on their own (flood, winter, heat, wind, fire weather, tsunami). */
export function assessAlerts(D, A, hazard, quiet) {
  const mine = (D.alertsHere || []).filter(a => a.hazard === hazard).map(a => ({ ...a, level: alertLevel(a) }));
  const alerts = alertLines(mine, A.tz);
  return { level: Math.max(0, ...mine.map(a => a.level)), alerts, lines: [], summary: mine.length ? alerts[0].text : quiet };
}
/** Floods: alerts plus river gauges at or forecast above flood stage. */
export function assessFlood(D, A) {
  const out = assessAlerts(D, A, 'flood', 'No flood alerts');
  const gs = (D.gauges?.features || []).map(f => f.properties);
  const hi = gs.filter(g => (FLOOD_CAT[g.obsCat]?.n || 0) >= 1 || (FLOOD_CAT[g.fcCat]?.n || 0) >= 1).sort((a, b) => Math.max(FLOOD_CAT[b.obsCat]?.n || 0, FLOOD_CAT[b.fcCat]?.n || 0) - Math.max(FLOOD_CAT[a.obsCat]?.n || 0, FLOOD_CAT[a.fcCat]?.n || 0));
  for (const g of hi.slice(0, 8)) out.lines.push(`${g.name}: ${g.obs != null ? `${g.obs} ${g.unit}, ` : ''}${(FLOOD_CAT[g.obsCat] || FLOOD_CAT.no_flooding).label.toLowerCase()}${g.fcCat && g.fcCat !== g.obsCat ? `; forecast ${FLOOD_CAT[g.fcCat].label.toLowerCase()}${g.fc != null ? ` (${g.fc} ${g.unit})` : ''}` : ''}.`);
  if (gs.length && !hi.length) out.lines.push(`${gs.length} river gauge${gs.length === 1 ? '' : 's'} within ${A.radius} miles, all below action stage.`);
  const gl = Math.max(0, ...hi.map(g => Math.max(FLOOD_CAT[g.obsCat]?.n || 0, FLOOD_CAT[g.fcCat]?.n || 0)));
  out.level = Math.max(out.level, gl >= 3 ? 3 : gl);
  if (!out.alerts.length && hi.length) out.summary = `${hi.length} gauge${hi.length === 1 ? '' : 's'} at or above action stage`;
  return out;
}
/** Tropical: in a forecast cone, a coastal watch or warning, or alerts. */
export function assessTropical(D, A) {
  const out = assessAlerts(D, A, 'tropical', 'No tropical systems threatening');
  const T = D.tropical; if (!T) return out;
  const cones = T.cones.features.filter(f => A.geom ? f.geometry && intersects(f.geometry, A.geom) : nearPoly(f, A.lat, A.lon, 0));
  const near = T.points.features.filter(f => within(f, A.lat, A.lon, 300));
  const names = [...new Set([...cones, ...near].map(f => tcName(f.properties)))];
  for (const f of cones) out.lines.push(`Inside the forecast cone of ${tcName(f.properties)} (advisory ${f.properties.advisnum}).`);
  for (const n of names.filter(n => !cones.some(c => tcName(c.properties) === n))) out.lines.push(`${n}: forecast track passes within 300 miles.`);
  const active = [...new Set(T.points.features.map(f => tcName(f.properties)))];
  if (active.length && !names.length) out.lines.push(`Active: ${active.join(', ')}. None forecast near the area.`);
  for (const f of T.areas.features.filter(f => nearPoly(f, A.lat, A.lon, 200))) out.lines.push(`NHC outlook area nearby: ${f.properties.prob7day || '?'} chance of formation in 7 days (${String(f.properties.risk7day || '').toLowerCase()}).`);
  out.level = Math.max(out.level, cones.length ? 3 : names.length ? 2 : 0);
  if (!out.alerts.length && names.length) out.summary = cones.length ? `In the cone of ${names[0]}` : `${names[0]} within 300 miles`;
  else if (!out.alerts.length && active.length) out.summary = `${active.length} active storm${active.length === 1 ? '' : 's'}, none near`;
  return out;
}
/** Earthquakes felt or near: magnitude, distance, USGS PAGER alert, tsunami flag. */
export function assessQuake(D, A) {
  const out = { level: 0, alerts: [], lines: [], summary: 'No earthquakes nearby' };
  const qs = (D.quakes?.features || []).map(f => ({ ...f.properties, lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1], depth: f.geometry.coordinates[2], dist: mi(A.lat, A.lon, f.geometry.coordinates[1], f.geometry.coordinates[0]) }));
  // Rough felt range: about 25 mi at M3, 60 at M4, 150 at M5, 400 at M6, 1000 at M7.
  const reach = (m) => 10 * Math.pow(2.5, m - 2);
  const near = qs.filter(q => q.dist <= Math.max(A.radius, reach(q.mag))).sort((a, b) => b.mag - a.mag);
  for (const q of near.slice(0, 6)) out.lines.push(`M${q.mag.toFixed(1)} ${q.place}, ${Math.round(q.dist)} miles away, ${fmtT(q.time, A.tz)}${q.mmi ? `, shaking intensity ${roman(q.mmi)}` : ''}${q.alert ? `, USGS PAGER ${q.alert}` : ''}${q.tsunami ? ', tsunami possible (check tsunami.gov)' : ''}.`);
  const big = near[0];
  const pager = { green: 1, yellow: 2, orange: 3, red: 4 };
  out.level = big ? Math.max(pager[big.alert] || 0, big.mag >= 6 && big.dist < 150 ? 4 : big.mag >= 5 && big.dist < 100 ? 3 : big.mag >= 4 && big.dist < 60 ? 2 : 1) : 0;
  if (big) out.summary = `M${big.mag.toFixed(1)}, ${Math.round(big.dist)} mi ${big.dist < 1 ? '' : 'away'}`.trim();
  out.quakes = near;
  return out;
}
const roman = (x) => ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'][Math.max(0, Math.min(11, Math.round(x) - 1))];
/** Tsunami: NWS tsunami alerts, and any earthquake USGS flags as possibly tsunamigenic. */
export function assessTsunami(D, A) {
  const out = assessAlerts(D, A, 'tsunami', 'No tsunami alerts');
  const flagged = (D.quakes?.features || []).filter(f => f.properties.tsunami && f.properties.mag >= 6.5 && Date.now() - f.properties.time < 2 * 86400000);
  for (const f of flagged) out.lines.push(`M${f.properties.mag.toFixed(1)} ${f.properties.place}: USGS flags it for tsunami review. The Tsunami Warning Centers (tsunami.gov) decide; check them.`);
  // Only an NWS tsunami alert for the area raises the level; a flag alone is for awareness.
  return out;
}
/** Volcanoes above normal within reach of the area (ash travels hundreds of miles). */
export function assessVolcano(D, A) {
  const out = { level: 0, alerts: [], lines: [], summary: 'No elevated volcanoes nearby' };
  const vs = (D.volcanoes?.features || []).map(f => ({ ...f.properties, dist: mi(A.lat, A.lon, f.geometry.coordinates[1], f.geometry.coordinates[0]) })).sort((a, b) => a.dist - b.dist);
  const lvl = { ADVISORY: 1, WATCH: 2, WARNING: 4 };
  const near = vs.filter(v => v.dist <= 500);
  for (const v of near) out.lines.push(`${v.name}: ${v.level?.toLowerCase()} (aviation ${v.color?.toLowerCase()}), ${Math.round(v.dist)} miles away.`);
  if (vs.length && !near.length) out.lines.push(`${vs.length} US volcano${vs.length === 1 ? ' is' : 'es are'} above normal, the nearest ${Math.round(vs[0].dist)} miles away (${vs[0].name}).`);
  out.level = Math.max(0, ...near.map(v => (lvl[v.level] || 1) - (v.dist > 150 ? 1 : 0)));
  if (near.length) out.summary = `${near[0].name}: ${near[0].level?.toLowerCase()}`;
  return out;
}
