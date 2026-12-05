// Internet outage signals from IODA (Internet Outage Detection and Analysis,
// Georgia Tech). Read live in the browser. For Texas as a whole and for chosen
// internet providers; IODA has no readings for single Texas counties.
// https://ioda.inetintel.cc.gatech.edu
const API = 'https://api.ioda.inetintel.cc.gatech.edu/v2';
export const TX = { type: 'region', code: '4431', label: 'Texas' };
/** Providers to watch. Except Spectrum Texas, each is the provider's whole network, not just Texas. */
export const PROVIDERS = [
  { code: '7018', label: 'AT&T', scope: 'nationwide' },
  { code: '11427', label: 'Spectrum (Texas)', scope: 'Texas' },
  { code: '701', label: 'Verizon Business', scope: 'nationwide' },
  { code: '21928', label: 'T-Mobile', scope: 'nationwide' },
  { code: '20115', label: 'Charter / Spectrum', scope: 'nationwide' },
  { code: '7922', label: 'Comcast', scope: 'nationwide' },
  { code: '5650', label: 'Frontier', scope: 'nationwide' },
  { code: '209', label: 'CenturyLink / Lumen', scope: 'nationwide' },
];
/** The two signals that drive the level. The telescope signal (merit-nt) is noisier and only shown. */
export const SIGNALS = {
  bgp: { label: 'Routes (BGP)', what: 'How many blocks of addresses the rest of the internet can route to' },
  'ping-slash24': { label: 'Active probing', what: 'How many blocks answer probes' },
  'merit-nt': { label: 'Background traffic', what: 'Unsolicited traffic seen by a network telescope; noisy' },
};
export const LEVEL = {
  normal: { label: 'Normal', color: '#2ee6a6' },
  drop: { label: 'Drop', color: '#ffd166' },
  outage: { label: 'Outage', color: '#ff3b5c' },
  nodata: { label: 'No data', color: '#6b7a8c' },
};
const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/**
 * One signal series to a reading: the latest value against the median of the
 * day before it (leaving out the last hour, so an outage does not lower its
 * own baseline). Under 90% is a drop, under 75% an outage.
 */
export function readSeries(s) {
  const pts = (s.values || []).map((v, i) => ({ t: (s.from + i * s.step) * 1000, v: typeof v === 'number' ? v : null }));
  const have = pts.filter(p => p.v != null);
  if (!have.length) return { source: s.datasource, level: 'nodata', points: pts };
  const last = have[have.length - 1];
  const base = median(have.filter(p => p.t < last.t - 3600000).map(p => p.v));
  const ratio = base ? last.v / base : null;
  const level = ratio == null ? 'nodata' : ratio < 0.75 ? 'outage' : ratio < 0.9 ? 'drop' : 'normal';
  return { source: s.datasource, level, value: last.v, at: last.t, base, ratio, points: pts };
}
const RANK = { nodata: 0, normal: 1, drop: 2, outage: 3 };
/** The worst level among the deciding signals (BGP and active probing). */
export function overall(readings) {
  const deciding = readings.filter(r => r.source === 'bgp' || r.source === 'ping-slash24');
  const lv = deciding.filter(r => r.level !== 'nodata');
  if (!lv.length) return 'nodata';
  return lv.reduce((w, r) => RANK[r.level] > RANK[w] ? r.level : w, 'normal');
}
async function get(path) {
  const r = await fetch(`${API}${path}`);
  if (!r.ok) throw new Error(`IODA answered ${r.status}`);
  const j = await r.json();
  if (j.error) throw new Error(`IODA: ${j.error}`);
  return j.data;
}
/** Readings for one entity over the last day. */
export async function signals({ type, code }, now = Date.now()) {
  const u = Math.floor(now / 1000), f = u - 86400;
  const d = await get(`/signals/raw/${type}/${code}?from=${f}&until=${u}`);
  const series = (d?.[0] || []).filter(s => SIGNALS[s.datasource] && Array.isArray(s.values) && s.values.every(v => v == null || typeof v === 'number'));
  const readings = series.map(readSeries);
  return { readings, level: overall(readings) };
}
/** Outage events IODA has scored for an entity in the last `days`. */
export async function events({ type, code }, days = 7, now = Date.now()) {
  const u = Math.floor(now / 1000);
  const d = await get(`/outages/events?entityType=${type}&entityCode=${code}&from=${u - days * 86400}&until=${u}&format=ioda`);
  return (d || []).map(e => ({ from: e.from * 1000, until: e.until * 1000, score: e.score, source: e.datasource })).sort((a, b) => b.from - a.from);
}
export const dashboardUrl = ({ type, code }) => `https://ioda.inetintel.cc.gatech.edu/${type}/${code}`;

/** Outage pages worth having one click away. Per-system links are added on each system. */
export const OUTAGE_PAGES = [
  { label: 'Oncor outage map', url: 'https://stormcenter.oncor.com/', what: 'Power' },
  { label: 'PowerOutage.us: Texas', url: 'https://poweroutage.us/area/state/texas', what: 'Power, by county' },
  { label: 'FCC DIRS (when activated)', url: 'https://www.fcc.gov/disaster-information-reporting-system-dirs-0', what: 'Cell sites out by county, daily' },
  { label: 'IODA: Texas internet', url: dashboardUrl(TX), what: 'Internet' },
];
