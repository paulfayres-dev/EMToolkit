// Wildland Fire: the live feeds, read in the browser straight from each source.
// Every fetcher throws an Error that names the source when it fails, so the
// page can say which feed is missing. Nothing here makes up a value.
//
// Sources (from the old Wildland Fire app, wildland/index.html):
//   NWS api.weather.gov: points, hourly forecast, gridpoint data, station
//     observations (72 h), active alerts by point and for Texas
//   Texas A&M Forest Service KBDI: TAMFS/KBDI MapServer layer 0 (county mean,
//     max, min) and the daily text table kbdisummary.txt as a second source.
//     The old area scan used KBDI/KBDI_Current_Map/FeatureServer/0 (old line
//     3284), which is retired and answers "not started"; it is not used here.
//   NIFC WFIGS current incident locations (two service names)
//   Outlook images: SPC fire weather, NIFC monthly outlooks, Drought Monitor,
//     TFS fire danger and KBDI maps
import { kbdiFromAttrs, kbdiFromTable, fireOf, hoursFromPeriods, mergeGrid, hoursFromObs } from './firewxlib.js';

const NWS = 'https://api.weather.gov';
export const KBDI_MS = 'https://twcgis.tamu.edu/arcgis/rest/services/TAMFS/KBDI/MapServer';
export const KBDI_TABLE = 'https://twc.tamu.edu/tfs/kbdi_daily/kbdisummary.txt';
export const WFIGS = [
  'https://services3.arcgis.com/T4QMspbfLg3qTGWY/arcgis/rest/services/WFIGS_Incident_Locations_Current/FeatureServer/0/query',
  'https://services3.arcgis.com/T4QMspbfLg3qTGWY/arcgis/rest/services/WFIGS_Current_Wildland_Fire_Locations/FeatureServer/0/query',
];

async function get(url, label, { signal, accept = 'application/geo+json, application/json', text = false, timeout = 15000 } = {}) {
  const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), timeout);
  if (signal) signal.addEventListener('abort', () => ctl.abort());
  try {
    const r = await fetch(url, { signal: ctl.signal, headers: { Accept: accept } });
    if (!r.ok) throw new Error(`${label}: the server answered ${r.status}`);
    return text ? await r.text() : await r.json();
  } catch (e) {
    if (e.message?.startsWith(label)) throw e;
    throw new Error(`${label}: ${e.name === 'AbortError' ? 'no answer in time' : 'could not connect'}`);
  } finally { clearTimeout(tm); }
}
const ll = (x) => (+x).toFixed(4);

/** NWS point metadata: forecast URLs, station list, office. */
export async function nwsPoint(lat, lon, o) {
  const p = (await get(`${NWS}/points/${ll(lat)},${ll(lon)}`, 'NWS points lookup', o)).properties;
  if (!p?.forecastHourly) throw new Error('NWS points lookup: no hourly forecast for this point');
  return p;
}
/** Hourly forecast (up to 78 hours) as {t, T, RH, W, D}. */
export async function nwsHourly(pt, o) {
  const fc = await get(pt.forecastHourly, 'NWS hourly forecast', o);
  const hrs = hoursFromPeriods(fc.properties?.periods || [], 78);
  if (!hrs.length) throw new Error('NWS hourly forecast: came back empty');
  return hrs;
}
/** Add the gridpoint series (gusts, mixing height and more) to the hours. */
export async function nwsGrid(pt, hours, o) {
  const gd = await get(pt.forecastGridData, 'NWS gridpoint data', o);
  return mergeGrid(hours, gd.properties || {});
}
/** The last 72 hours of observations at the first station NWS lists for the point. */
export async function nwsObs(pt, o) {
  const st = await get(pt.observationStations, 'NWS station list', o);
  const id = st?.features?.[0]?.properties?.stationIdentifier;
  if (!id) throw new Error('NWS station list: no station for this point');
  const start = new Date(Date.now() - 72 * 3600000).toISOString();
  const obs = await get(`${NWS}/stations/${id}/observations?start=${encodeURIComponent(start)}&limit=200`, 'NWS observations', o);
  return { station: id, hours: hoursFromObs(obs.features || []) };
}
const slim = (f) => { const p = f.properties || {}; return { id: p.id || f.id || '', event: p.event || '', headline: p.headline || '', ends: p.ends || p.expires || null, onset: p.onset || p.effective || null, area: p.areaDesc || '', description: p.description || '', geometry: f.geometry || null, status: p.status || 'Actual' }; };
/** Active NWS alerts covering a point. */
export async function nwsAlertsAt(lat, lon, o) {
  const d = await get(`${NWS}/alerts/active?point=${ll(lat)},${ll(lon)}`, 'NWS alerts', o);
  return (d.features || []).map(slim).filter(a => a.event && a.status === 'Actual');
}
export const FIRE_EVENTS = /red flag warning|fire weather watch|fire warning|extreme fire danger/i;
/** Fire weather alerts in effect anywhere in Texas (for the map). */
export async function nwsFireAlertsTX(o) {
  const d = await get(`${NWS}/alerts/active?area=TX`, 'NWS Texas alerts', o);
  return (d.features || []).map(slim).filter(a => a.status === 'Actual' && FIRE_EVENTS.test(a.event));
}

/** One county's KBDI from the TFS MapServer, then the TFS text table. Returns {mean, max, min, date, source}. */
export async function kbdiCounty(name, o) {
  const errs = [];
  try {
    const url = `${KBDI_MS}/0/query?where=${encodeURIComponent(`UPPER(NAME)='${String(name).toUpperCase().replace(/'/g, "''")}'`)}&outFields=*&returnGeometry=false&f=json`;
    const j = await get(url, 'TFS KBDI map service', o);
    if (j.error) throw new Error(`TFS KBDI map service: ${j.error.message || 'error'}`);
    const k = kbdiFromAttrs(j.features?.[0]?.attributes);
    if (k) return { ...k, source: 'TFS KBDI map service' };
    errs.push(`TFS KBDI map service: no value for ${name} County`);
  } catch (e) { errs.push(e.message); }
  try {
    const k = kbdiFromTable(await get(KBDI_TABLE, 'TFS KBDI table', { ...o, text: true, accept: 'text/plain' }), name);
    if (k) return { ...k, date: null, source: 'TFS KBDI table' };
    errs.push(`TFS KBDI table: no line for ${name} County`);
  } catch (e) { errs.push(e.message); }
  throw new Error(errs.join('; '));
}
/** Every county's KBDI with outlines, in one query: Map(NAME upper, {name, mean, max, min, geometry}). */
export async function kbdiAll(o) {
  const j = await get(`${KBDI_MS}/0/query?where=1%3D1&outFields=*&returnGeometry=true&outSR=4326&geometryPrecision=4&f=json`, 'TFS KBDI map service', { ...o, timeout: 25000 });
  if (j.error) throw new Error(`TFS KBDI map service: ${j.error.message || 'error'}`);
  const m = new Map();
  for (const f of j.features || []) {
    const k = kbdiFromAttrs(f.attributes); if (!k?.name) continue;
    const rings = f.geometry?.rings;
    m.set(k.name.toUpperCase().replace(/\s+COUNTY$/, ''), { ...k, geometry: rings ? { type: 'Polygon', coordinates: rings } : null });
  }
  if (!m.size) throw new Error('TFS KBDI map service: no counties came back');
  return m;
}

/** Current wildfires from NIFC WFIGS, with locations. */
export async function wfigs(o) {
  const errs = [];
  for (const base of WFIGS) {
    try {
      const j = await get(`${base}?where=1%3D1&outFields=*&returnGeometry=true&outSR=4326&resultRecordCount=2000&f=json`, 'NIFC active fires', { ...o, timeout: 25000 });
      if (!j.features?.length) { errs.push('NIFC active fires: empty'); continue; }
      return j.features.map(fireOf).filter(Boolean);
    } catch (e) { errs.push(e.message); }
  }
  throw new Error([...new Set(errs)].join('; '));
}

/** Scan counties: worst hour in the next 24 h per county, 5 at a time. Sustained wind stands in for gusts (no gridpoint call). */
export async function scanCounty(c, o) {
  const pt = await nwsPoint(c.lat, c.lon, o);
  return (await nwsHourly(pt, o)).slice(0, 24);
}
export async function pool(items, n, fn) {
  const q = [...items];
  await Promise.all(Array.from({ length: Math.min(n, q.length) }, async () => { while (q.length) await fn(q.shift()); }));
}

/** Outlook images and where each comes from (old buildOutlooks, lines 3127 to 3163). */
export const OUTLOOKS = [
  { group: 'Texas', items: [
    ['https://twc.tamu.edu/tfs/rawsd/', 'https://twc.tamu.edu/tfs/rawsd/rawsfcst.png', 'TFS forecast fire danger (NFDRS)'],
    ['https://twc.tamu.edu/tfs/kbdi_daily/', 'https://twc.tamu.edu/tfs/kbdi_daily/kbdicounty.png', 'TFS KBDI by county'],
    ['https://twc.tamu.edu/tfs/kbdi_daily/', 'https://twc.tamu.edu/tfs/kbdi_daily/dryctif.png', 'Counties at KBDI 575 or above'],
    ['https://tfsweb.tamu.edu/burnbans/', 'https://tfsfrp.tamu.edu/wildfires/DecBan.png', 'TFS county burn bans'],
    ['https://droughtmonitor.unl.edu/', 'https://droughtmonitor.unl.edu/data/png/current/current_tx_trd.png', 'Drought Monitor, Texas'],
  ] },
  { group: 'National', items: [
    ['https://www.spc.noaa.gov/products/fire_wx/fwdy1.html', 'https://www.spc.noaa.gov/products/fire_wx/day1otlk_fire.gif', 'SPC Day 1 fire weather outlook'],
    ['https://www.spc.noaa.gov/products/fire_wx/fwdy2.html', 'https://www.spc.noaa.gov/products/fire_wx/day2otlk_fire.gif', 'SPC Day 2 fire weather outlook'],
    ['https://www.nifc.gov/nicc/predictive-services/outlooks', 'https://www.nifc.gov/nicc-files/predictive/outlooks/month1_outlook.png', 'NIFC month 1 wildland fire potential'],
  ] },
];
