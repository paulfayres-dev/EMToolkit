// Weather: Open-Meteo (forecast, recent past, ERA5 archive) and NWS station observations.
import { solarAltitude, pasquillStability, defaultMixingHeight } from './model/atmosphere.js';

const VARS = ['temperature_2m', 'relative_humidity_2m', 'wind_speed_10m', 'wind_direction_10m', 'wind_gusts_10m',
  'cloud_cover', 'cloud_cover_low', 'surface_pressure', 'is_day', 'precipitation'];

async function getJSON(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${new URL(url).host} → HTTP ${r.status}`);
  return r.json();
}

function toRecords(h, source, lat, lon) {
  const out = [];
  for (let i = 0; i < h.time.length; i++) {
    if (h.wind_speed_10m[i] == null) continue;
    const time = new Date(h.time[i] + 'Z'); // we request timezone=GMT
    const rec = {
      time, source,
      tempC: h.temperature_2m[i], rh: h.relative_humidity_2m[i],
      u10: h.wind_speed_10m[i], gust: h.wind_gusts_10m?.[i] ?? null,
      dirFrom: h.wind_direction_10m[i], cloud: h.cloud_cover?.[i] ?? 0, cloudLow: h.cloud_cover_low?.[i] ?? null,
      pressure: h.surface_pressure?.[i] ?? 1013.25, precip: h.precipitation?.[i] ?? 0,
      blh: h.boundary_layer_height?.[i] ?? null,
    };
    enrich(rec, lat, lon);
    out.push(rec);
  }
  return out;
}

/** Add solar altitude, stability class and mixing height to a weather record. */
export function enrich(rec, lat, lon) {
  rec.solarAlt = solarAltitude(rec.time, lat, lon);
  const st = pasquillStability(rec.u10, rec.solarAlt, rec.cloud, rec.cloudLow);
  rec.cls = st.cls; rec.clsBasis = st.basis;
  rec.isDay = rec.solarAlt > 0;
  rec.mixHeight = rec.blh && rec.blh > 30 ? rec.blh : defaultMixingHeight(rec.cls, rec.isDay);
  return rec;
}

/** Hourly series around a time. Uses the forecast API for the last ~90 days and the future,
 *  and the ERA5 archive for anything older. Returns {records, nearest}. */
export async function fetchWeather(lat, lon, when = new Date()) {
  const now = Date.now();
  const ageDays = (now - when.getTime()) / 86400000;
  const fmt = (d) => d.toISOString().slice(0, 10);
  const day = (k) => new Date(when.getTime() + k * 86400000);
  let url, source;
  const base = `latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}&wind_speed_unit=ms&timezone=GMT`;
  if (ageDays > 85) {
    source = 'Open-Meteo ERA5 reanalysis (archive)';
    url = `https://archive-api.open-meteo.com/v1/archive?${base}&start_date=${fmt(day(-1))}&end_date=${fmt(day(1))}&hourly=${VARS.filter(v => v !== 'is_day').join(',')}`;
  } else {
    source = ageDays > 0.05 ? 'Open-Meteo forecast archive (best-match model)' : 'Open-Meteo forecast (best-match model)';
    const start = ageDays > 0.05 ? fmt(day(-1)) : fmt(new Date(now - 86400000));
    const end = ageDays > 0.05 ? fmt(day(1)) : fmt(new Date(now + 2 * 86400000));
    url = `https://api.open-meteo.com/v1/forecast?${base}&start_date=${start}&end_date=${end}&hourly=${[...VARS, 'boundary_layer_height'].join(',')}`;
  }
  let data;
  try { data = await getJSON(url); }
  catch (e) {
    // retry without the optional boundary-layer variable
    if (url.includes('boundary_layer_height')) data = await getJSON(url.replace(',boundary_layer_height', ''));
    else throw e;
  }
  const records = toRecords(data.hourly, source, lat, lon);
  if (!records.length) throw new Error('No weather data returned for that time.');
  let nearest = records[0];
  for (const r of records) if (Math.abs(r.time - when) < Math.abs(nearest.time - when)) nearest = r;
  return { records, nearest, source, elevation: data.elevation };
}

/** IANA time zone at a location: Open-Meteo (worldwide), falling back to NWS (US). Null if both fail. */
export async function siteTimeZone(lat, lon) {
  try {
    const d = await getJSON(`https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}&timezone=auto&forecast_days=1&daily=sunrise`);
    if (d.timezone && d.timezone !== 'GMT') return d.timezone;
    if (d.timezone === 'GMT' && d.utc_offset_seconds === 0) return 'UTC';
  } catch { /* try NWS */ }
  try {
    const pt = await getJSON(`https://api.weather.gov/points/${lat.toFixed(4)},${lon.toFixed(4)}`);
    if (pt.properties?.timeZone) return pt.properties.timeZone;
  } catch { /* none */ }
  return null;
}

/** Hour-to-hour wind-direction variability (circular standard deviation, degrees) over the
 *  records within ±`halfHours` of index i. Null if fewer than 2 usable records. */
export function directionSpread(records, i, halfHours = 1) {
  const sel = records.slice(Math.max(0, i - halfHours), i + halfHours + 1).filter(r => r.dirFrom != null && r.u10 > 0.3);
  if (sel.length < 2) return null;
  let sx = 0, sy = 0;
  for (const r of sel) { sx += Math.sin(r.dirFrom * Math.PI / 180); sy += Math.cos(r.dirFrom * Math.PI / 180); }
  const R = Math.min(1, Math.hypot(sx, sy) / sel.length);
  return { sigma: Math.sqrt(-2 * Math.log(Math.max(R, 1e-6))) * 180 / Math.PI, n: sel.length, dirs: sel.map(r => Math.round(r.dirFrom)) };
}

/** Nearest NWS observation station (US only) and its latest/nearest observation. */
export async function fetchNWS(lat, lon, when) {
  const pt = await getJSON(`https://api.weather.gov/points/${lat.toFixed(4)},${lon.toFixed(4)}`);
  const st = await getJSON(pt.properties.observationStations);
  const station = st.features[0];
  const id = station.properties.stationIdentifier;
  let obs;
  if (when && Date.now() - when.getTime() > 3600e3) {
    const s = new Date(when.getTime() - 2 * 3600e3).toISOString(), e = new Date(when.getTime() + 2 * 3600e3).toISOString();
    const list = await getJSON(`https://api.weather.gov/stations/${id}/observations?start=${s}&end=${e}`);
    if (!list.features.length) throw new Error(`No ${id} observations near that time (NWS keeps ≈ 7 days online).`);
    obs = list.features.reduce((a, b) => Math.abs(new Date(b.properties.timestamp) - when) < Math.abs(new Date(a.properties.timestamp) - when) ? b : a);
  } else {
    obs = await getJSON(`https://api.weather.gov/stations/${id}/observations/latest`);
  }
  const p = obs.properties;
  const v = (q) => q && q.value != null ? q.value : null;
  const cloudMap = { CLR: 0, SKC: 0, FEW: 19, SCT: 44, BKN: 75, OVC: 100, VV: 100 };
  const layers = p.cloudLayers || [];
  const cloud = layers.length ? Math.max(...layers.map(l => cloudMap[l.amount] ?? 0)) : 0;
  const rec = {
    time: new Date(p.timestamp), source: `NWS station ${id} (${station.properties.name})`,
    station: { id, name: station.properties.name, coords: station.geometry.coordinates },
    tempC: v(p.temperature), rh: v(p.relativeHumidity),
    u10: v(p.windSpeed) != null ? v(p.windSpeed) / 3.6 : null, // km/h → m/s
    gust: v(p.windGust) != null ? v(p.windGust) / 3.6 : null,
    dirFrom: v(p.windDirection), cloud, cloudLow: null, pressure: v(p.barometricPressure) ? v(p.barometricPressure) / 100 : 1013.25,
    blh: null,
  };
  if (rec.u10 == null || rec.dirFrom == null) throw new Error(`${id} reported no usable wind (calm or missing).`);
  enrich(rec, lat, lon);
  return rec;
}

/** Geocode an address or place (Nominatim). Accepts "lat, lon" directly. */
export async function geocode(q) {
  const m = q.trim().match(/^(-?\d+(?:\.\d+)?)[\s,;]+(-?\d+(?:\.\d+)?)$/);
  if (m) return [{ lat: +m[1], lon: +m[2], label: `${(+m[1]).toFixed(5)}, ${(+m[2]).toFixed(5)}` }];
  const dms = parseDMS(q);
  if (dms) return [{ ...dms, label: q }];
  const r = await getJSON(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&q=${encodeURIComponent(q)}`);
  return r.map(x => ({ lat: +x.lat, lon: +x.lon, label: x.display_name }));
}

export async function reverseGeocode(lat, lon) {
  try {
    const r = await getJSON(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=16&lat=${lat}&lon=${lon}`);
    return r.display_name || '';
  } catch { return ''; }
}

/** Parse degrees-minutes-seconds such as 29°45'12"N 95°21'30"W or 29 45.2N 95 21.5W. */
export function parseDMS(s) {
  const re = /(\d+(?:\.\d+)?)[°\s]+(\d+(?:\.\d+)?)?['′\s]*(\d+(?:\.\d+)?)?["″\s]*([NSEW])/gi;
  const parts = [...s.matchAll(re)];
  if (parts.length !== 2) return null;
  const val = (p) => { const d = +p[1] + (+p[2] || 0) / 60 + (+p[3] || 0) / 3600; return /[SW]/i.test(p[4]) ? -d : d; };
  const a = parts.find(p => /[NS]/i.test(p[4])), b = parts.find(p => /[EW]/i.test(p[4]));
  if (!a || !b) return null;
  return { lat: val(a), lon: val(b) };
}
