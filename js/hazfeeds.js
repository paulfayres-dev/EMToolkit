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
import { distMiles } from './buffer.js';

async function j(url, { signal } = {}) {
  const r = await fetch(url, { signal, headers: { Accept: 'application/geo+json, application/json' } });
  if (!r.ok) throw new Error(`${new URL(url).host} answered ${r.status}`);
  return r.json();
}
const FC = (features = []) => ({ type: 'FeatureCollection', features });
const iso = (d = new Date()) => new Date(d).toISOString().slice(0, 16) + 'Z';
const mi = (lat1, lon1, lat2, lon2) => haversine(lat1, lon1, lat2, lon2) / 1609.344;
// Attention rank 0-4, for sorting and the stripe color only. The words on a
// badge are always the source's own (an SPC risk category, an NWS product
// name, an NWS flood category, a USGS level): see `term` on each assessment.
// No rank names of our own, so nothing reads like "High Risk" or "Elevated"
// when SPC did not say it.
export const LEVELS = [
  { n: 0, color: '#3a4a5e' },
  { n: 1, color: '#2ee6a6' },
  { n: 2, color: '#ffd166' },
  { n: 3, color: '#ff9f1c' },
  { n: 4, color: '#ff3b5c' },
];
/** The highest-ranked candidate { level, term, color } wins; on a tie the first listed. */
function top(out, cands, quiet) {
  const c = cands.filter(x => x && x.level != null).reduce((b, x) => !b || x.level > b.level ? x : b, null);
  out.level = Math.max(out.level || 0, c?.level || 0);
  out.term = c && c.level > 0 ? c.term : (c?.quietTerm || quiet || 'None');
  out.color = c && c.level > 0 ? c.color || LEVELS[c.level].color : LEVELS[0].color;
  return out;
}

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
  'Air Quality Alert': '#808080', 'Air Stagnation Advisory': '#808080', 'Dense Smoke Advisory': '#F0E68C', 'Freezing Fog Advisory': '#008080',
  'Gale Warning': '#DDA0DD', 'Storm Warning': '#9400D3', 'Special Marine Warning': '#FFA500', 'Hurricane Force Wind Warning': '#CD5C5C', 'Hazardous Seas Warning': '#D8BFD8', 'Small Craft Advisory': '#D8BFD8', 'High Surf Warning': '#228B22', 'High Surf Advisory': '#BA55D3', 'Rip Current Statement': '#40E0D0', 'Beach Hazards Statement': '#40E0D0',
  'Evacuation Immediate': '#7FFF00', 'Shelter In Place Warning': '#FA8072', 'Civil Danger Warning': '#FFB6C1', 'Civil Emergency Message': '#FFB6C1', 'Hazardous Materials Warning': '#4B0082', 'Nuclear Power Plant Warning': '#4B0082', 'Radiological Hazard Warning': '#4B0082',
  'Fire Warning': '#A0522D', 'Law Enforcement Warning': '#C0C0C0', 'Local Area Emergency': '#C0C0C0', '911 Telephone Outage': '#C0C0C0', 'Child Abduction Emergency': '#FFFFFF', 'Blue Alert': '#4169E1',
  'Volcano Warning': '#2F4F4F', 'Ashfall Warning': '#A9A9A9', 'Ashfall Advisory': '#696969', 'Extreme Fire Danger': '#E9967A',
  'Red Flag Warning': '#FF1493', 'Fire Weather Watch': '#FFDEAD', 'Tsunami Warning': '#FD6347', 'Tsunami Advisory': '#D2691E', 'Tsunami Watch': '#FF00FF', 'Earthquake Warning': '#8B4513',
};
// Every NWS alert type (api.weather.gov/alerts/types, which includes every EAS
// event code NWS relays), with the hazard it belongs to and its attention rank
// (0 to 4; sorting only, the badge shows the NWS name). Ranks follow the
// product: warnings 3 (4 for the most dangerous), watches 2 (3 where the
// threat is the most dangerous), advisories and statements 1, outlooks and
// administrative messages 0 (readable, never "above normal"). Non-weather EAS
// messages that NWS relays for local officials (civil emergencies) are their own hazard.
const EV = (hazard, level) => ({ hazard, level });
export const NWS_EVENTS = {
  // Tornado and severe thunderstorm
  'Tornado Warning': EV('tornado', 4), 'Tornado Watch': EV('tornado', 3),
  'Severe Thunderstorm Warning': EV('severe', 3), 'Severe Thunderstorm Watch': EV('severe', 2),
  'Severe Weather Statement': EV('severe', 1), 'Special Weather Statement': EV('severe', 1),
  // Tropical
  'Hurricane Warning': EV('tropical', 4), 'Hurricane Watch': EV('tropical', 3), 'Typhoon Warning': EV('tropical', 4), 'Typhoon Watch': EV('tropical', 3),
  'Tropical Storm Warning': EV('tropical', 3), 'Tropical Storm Watch': EV('tropical', 2), 'Storm Surge Warning': EV('tropical', 4), 'Storm Surge Watch': EV('tropical', 3),
  'Extreme Wind Warning': EV('tropical', 4), 'Tropical Cyclone Local Statement': EV('tropical', 1),
  // Flood (river, flash, coastal, lakeshore)
  'Flash Flood Warning': EV('flood', 3), 'Flash Flood Watch': EV('flood', 2), 'Flash Flood Statement': EV('flood', 1),
  'Flood Warning': EV('flood', 3), 'Flood Watch': EV('flood', 2), 'Flood Advisory': EV('flood', 1), 'Flood Statement': EV('flood', 1), 'Hydrologic Outlook': EV('flood', 0),
  'Coastal Flood Warning': EV('flood', 3), 'Coastal Flood Watch': EV('flood', 2), 'Coastal Flood Advisory': EV('flood', 1), 'Coastal Flood Statement': EV('flood', 1),
  'Lakeshore Flood Warning': EV('flood', 3), 'Lakeshore Flood Watch': EV('flood', 2), 'Lakeshore Flood Advisory': EV('flood', 1), 'Lakeshore Flood Statement': EV('flood', 1),
  // Winter and cold
  'Blizzard Warning': EV('winter', 3), 'Ice Storm Warning': EV('winter', 3), 'Winter Storm Warning': EV('winter', 3), 'Winter Storm Watch': EV('winter', 2), 'Winter Weather Advisory': EV('winter', 1),
  'Lake Effect Snow Warning': EV('winter', 3), 'Snow Squall Warning': EV('winter', 3), 'Extreme Cold Warning': EV('winter', 3), 'Extreme Cold Watch': EV('winter', 2), 'Cold Weather Advisory': EV('winter', 1),
  'Freeze Warning': EV('winter', 2), 'Freeze Watch': EV('winter', 1), 'Frost Advisory': EV('winter', 1),
  'Avalanche Warning': EV('winter', 3), 'Avalanche Watch': EV('winter', 2), 'Avalanche Advisory': EV('winter', 1),
  // Heat
  'Extreme Heat Warning': EV('heat', 3), 'Extreme Heat Watch': EV('heat', 2), 'Heat Advisory': EV('heat', 1),
  'Excessive Heat Warning': EV('heat', 3), 'Excessive Heat Watch': EV('heat', 2),
  // Non-thunderstorm wind and dust
  'High Wind Warning': EV('wind', 3), 'High Wind Watch': EV('wind', 2), 'Wind Advisory': EV('wind', 1), 'Lake Wind Advisory': EV('wind', 1), 'Brisk Wind Advisory': EV('marine', 1),
  'Dust Storm Warning': EV('wind', 3), 'Blowing Dust Warning': EV('wind', 3), 'Blowing Dust Advisory': EV('wind', 1), 'Dust Advisory': EV('wind', 1),
  // Fire weather
  'Red Flag Warning': EV('fire', 3), 'Fire Weather Watch': EV('fire', 2), 'Extreme Fire Danger': EV('fire', 3),
  // Air quality, smoke, fog and visibility
  'Air Quality Alert': EV('air', 1), 'Air Stagnation Advisory': EV('air', 1), 'Dense Smoke Advisory': EV('air', 1), 'Dense Fog Advisory': EV('air', 1), 'Freezing Fog Advisory': EV('air', 1),
  // Earth, ocean and volcano
  'Earthquake Warning': EV('quake', 4),
  'Tsunami Warning': EV('tsunami', 4), 'Tsunami Watch': EV('tsunami', 3), 'Tsunami Advisory': EV('tsunami', 2),
  'Volcano Warning': EV('volcano', 4), 'Ashfall Warning': EV('volcano', 3), 'Ashfall Advisory': EV('volcano', 1),
  // Marine, surf and beach
  'Special Marine Warning': EV('marine', 3), 'Hurricane Force Wind Warning': EV('marine', 3), 'Hurricane Force Wind Watch': EV('marine', 2), 'Storm Warning': EV('marine', 3), 'Storm Watch': EV('marine', 2),
  'Gale Warning': EV('marine', 2), 'Gale Watch': EV('marine', 1), 'Hazardous Seas Warning': EV('marine', 2), 'Hazardous Seas Watch': EV('marine', 1),
  'Heavy Freezing Spray Warning': EV('marine', 2), 'Heavy Freezing Spray Watch': EV('marine', 1), 'Freezing Spray Advisory': EV('marine', 1), 'Small Craft Advisory': EV('marine', 1),
  'Marine Weather Statement': EV('marine', 1), 'Low Water Advisory': EV('marine', 1),
  'High Surf Warning': EV('marine', 3), 'High Surf Advisory': EV('marine', 1), 'Rip Current Statement': EV('marine', 1), 'Beach Hazards Statement': EV('marine', 1),
  // Civil emergencies: non-weather EAS messages relayed for local, state and federal officials
  'Evacuation Immediate': EV('civil', 4), 'Shelter In Place Warning': EV('civil', 4), 'Civil Danger Warning': EV('civil', 4),
  'Nuclear Power Plant Warning': EV('civil', 4), 'Radiological Hazard Warning': EV('civil', 4), 'Hazardous Materials Warning': EV('civil', 3),
  'Fire Warning': EV('civil', 3), 'Law Enforcement Warning': EV('civil', 3), 'Local Area Emergency': EV('civil', 3), 'Civil Emergency Message': EV('civil', 3),
  '911 Telephone Outage': EV('civil', 3), 'Child Abduction Emergency': EV('civil', 2), 'Blue Alert': EV('civil', 2),
  // Outlooks, forecasts and administrative messages: there to read, never above normal
  'Hazardous Weather Outlook': EV('info', 0), 'Short Term Forecast': EV('info', 0), 'Administrative Message': EV('info', 0),
  // Test messages never count as real.
  'Test': EV('test', 0),
};
/** Which hazard on the board an NWS alert belongs to. Types NWS adds later fall back by their words, then to "Other NWS alerts". */
export function alertHazard(event = '') {
  if (NWS_EVENTS[event]) return NWS_EVENTS[event].hazard;
  if (/\btest\b/i.test(event)) return 'test';
  if (/tornado/i.test(event)) return 'tornado';
  if (/severe thunderstorm|severe weather/i.test(event)) return 'severe';
  if (/hurricane|tropical|storm surge|typhoon/i.test(event)) return 'tropical';
  if (/tsunami/i.test(event)) return 'tsunami';
  if (/flood|hydrologic/i.test(event)) return 'flood';
  if (/marine|gale|seas|surf|rip current|beach|small craft|spray/i.test(event)) return 'marine';
  if (/winter|ice storm|blizzard|freez|frost|cold|wind chill|snow|avalanche|sleet/i.test(event)) return 'winter';
  if (/heat/i.test(event)) return 'heat';
  if (/red flag|fire weather|fire danger/i.test(event)) return 'fire';
  if (/earthquake/i.test(event)) return 'quake';
  if (/volcan|ash/i.test(event)) return 'volcano';
  if (/air quality|smoke|fog|stagnation/i.test(event)) return 'air';
  if (/wind|dust/i.test(event)) return 'wind';
  if (/evacuat|shelter|civil|law enforcement|hazardous materials|nuclear|radiolog|emergency|911|abduction|blue alert/i.test(event)) return 'civil';
  if (/outlook|forecast|administrative/i.test(event)) return 'info';
  return 'other';
}
/**
 * Every board hazard an alert bears on. A Severe Thunderstorm Warning carries
 * its wind and hail in its tags; a watch covers what SPC issued it for.
 */
export function alertHazards(a) {
  const e = a.event || '', p = a.parameters || {}, h = new Set([a.hazard || alertHazard(e)]);
  if (/^Severe Thunderstorm Warning$/.test(e)) {
    if ((p.maxWindGust || []).length || /wind/i.test((p.thunderstormDamageThreat || []).join(''))) h.add('tstmwind');
    if (+(p.maxHailSize || [])[0] > 0) h.add('hail');
  }
  if (/^Severe Thunderstorm Watch$/.test(e)) { h.add('tstmwind'); h.add('hail'); }
  if (/^Tornado Watch$/.test(e)) { h.add('severe'); h.add('tstmwind'); h.add('hail'); }
  // A Severe Weather Statement updates a tornado or severe thunderstorm warning.
  if (/^Severe Weather Statement$/.test(e) && /tornado warning/i.test(`${a.headline || ''} ${a.description || ''}`)) h.add('tornado');
  return [...h];
}
/** The alert as NWS names it, with the damage-threat wording NWS uses for the worst. */
export function alertTerm(a) {
  const e = a.event || '', p = a.parameters || {};
  const tor = (p.tornadoDamageThreat || [])[0] || '', tst = (p.thunderstormDamageThreat || [])[0] || '', ff = (p.flashFloodDamageThreat || [])[0] || '';
  const pds = /particularly dangerous situation/i.test(`${a.headline || ''} ${a.description || ''}`);
  if (e === 'Tornado Warning' && /CATASTROPHIC/i.test(tor)) return 'Tornado Emergency';
  if (e === 'Flash Flood Warning' && /CATASTROPHIC/i.test(ff)) return 'Flash Flood Emergency';
  if (e === 'Tornado Warning' && /CONSIDERABLE/i.test(tor)) return 'Tornado Warning, considerable damage threat';
  if (e === 'Severe Thunderstorm Warning' && /DESTRUCTIVE|CONSIDERABLE/i.test(tst)) return `Severe Thunderstorm Warning, ${tst.toLowerCase()} damage threat`;
  if (e === 'Flash Flood Warning' && /CONSIDERABLE/i.test(ff)) return 'Flash Flood Warning, considerable damage threat';
  if (/Watch$/.test(e) && pds) return `${e} (PDS)`;
  return e;
}
/** Level of one alert: warnings high, watches and advisories lower; damage tags raise it. */
export function alertLevel(a) {
  const e = a.event || '', p = a.parameters || {}, tags = [...(p.tornadoDamageThreat || []), ...(p.thunderstormDamageThreat || []), ...(p.flashFloodDamageThreat || [])].join(' ');
  const pds = /particularly dangerous situation/i.test(`${a.headline || ''} ${a.description || ''}`);
  if (/CATASTROPHIC|DESTRUCTIVE/i.test(tags)) return 4;
  const t = NWS_EVENTS[e];
  if (t) return Math.max(t.level, /CONSIDERABLE/i.test(tags) ? 3 : 0, pds && /Watch$/.test(e) ? 4 : 0);
  if (/\btest\b/i.test(e)) return 0;
  if (/emergency/i.test(e) || /^(Tornado|Extreme Wind|Hurricane|Storm Surge|Tsunami) Warning$/.test(e)) return 4;
  if (/CONSIDERABLE/i.test(tags) || /Warning/.test(e)) return 3;
  if (/^(Tornado|Hurricane|Storm Surge|Tsunami) Watch$/.test(e)) return /particularly dangerous situation/i.test(`${a.headline || ''} ${a.description || ''}`) ? 4 : 3;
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
  return { id: p.id, status: p.status || 'Actual', event: p.event, headline: p.headline || p.parameters?.NWSheadline?.[0] || '', areaDesc: p.areaDesc, severity: p.severity, urgency: p.urgency, certainty: p.certainty,
    sent: p.sent, onset: p.onset || p.effective, expires: p.ends || p.expires, sender: p.senderName, description: p.description || '', instruction: p.instruction || '', parameters: p.parameters || {},
    references: (p.references || []).map(r => r.identifier).filter(Boolean), messageType: p.messageType || 'Alert', zones: p.affectedZones || [], ugc: p.geocode?.UGC || [], same: p.geocode?.SAME || [], hazard: alertHazard(p.event), color: NWS_COLOR[p.event] || '#c0c8d4', geometry: f.geometry };
};
/** Real alerts only: CAP status Actual, and never a Test message. */
export const real = (a) => a.status === 'Actual' && a.hazard !== 'test';
/** Active alerts for a point (every one that covers it, zone-based too). */
export async function alertsAt(lat, lon, opts) {
  const d = await j(`https://api.weather.gov/alerts/active?point=${lat.toFixed(4)},${lon.toFixed(4)}`, opts);
  return (d.features || []).map(slim).filter(real);
}
/** Active alerts in these states, for the map (only polygon warnings draw on their own). */
export async function alertsIn(states, opts) {
  if (!states.length) return [];
  const d = await j(`https://api.weather.gov/alerts/active?area=${states.join(',')}`, opts);
  return (d.features || []).map(slim).filter(real);
}
const zoneCache = new Map();
/** Outline of an NWS zone or county (cached). */
export async function zoneGeom(url, opts) {
  if (!zoneCache.has(url)) zoneCache.set(url, j(url, opts).then(z => z.geometry).catch(() => null));
  return zoneCache.get(url);
}

// ── SPC convective outlooks ─────────────────────────────────────────────
// SPC convective outlook categories, in the SPC's words and colors
// (spc.noaa.gov/misc/about.html). `term` is how the platform names them.
export const SPC_CAT = {
  TSTM: { n: 0, label: 'General Thunderstorms', term: 'General Thunderstorms', short: 'Thunder', fill: '#C1E9C1' },
  MRGL: { n: 1, label: 'Marginal', term: 'Marginal Risk (1 of 5)', fill: '#66A366' },
  SLGT: { n: 2, label: 'Slight', term: 'Slight Risk (2 of 5)', fill: '#FFE066' },
  ENH: { n: 3, label: 'Enhanced', term: 'Enhanced Risk (3 of 5)', fill: '#FFA366' },
  MDT: { n: 4, label: 'Moderate', term: 'Moderate Risk (4 of 5)', fill: '#E06666' },
  HIGH: { n: 5, label: 'High', term: 'High Risk (5 of 5)', fill: '#EE99EE' },
};
/** What each category means, quoted from the SPC (spc.noaa.gov/misc/about.html). */
export const SPC_MEANS = {
  TSTM: '10% or greater probability of thunderstorms; no severe thunderstorms forecast',
  MRGL: 'severe storms of either limited organization and longevity, or very low coverage and marginal intensity',
  SLGT: 'organized severe thunderstorms are expected, but usually in low coverage with varying levels of intensity',
  ENH: 'a greater concentration of organized severe thunderstorms with varying levels of intensity',
  MDT: 'potential for widespread severe weather with several tornadoes and/or numerous severe thunderstorms, some of which may be intense',
  HIGH: 'a severe weather outbreak is expected from either numerous intense and long-tracked tornadoes, or a long-lived derecho system with hurricane-force wind gusts producing widespread damage',
};
/** Attention rank of each SPC category. Day 2 tops out at 2 and Day 3 at 1: further out, less to do today. */
const CAT_RANK = { TSTM: 0, MRGL: 1, SLGT: 2, ENH: 3, MDT: 4, HIGH: 4 };
const DAY_CAP = { 1: 4, 2: 2, 3: 1 };
export const catRank = (cat, day = 1) => Math.min(CAT_RANK[cat] || 0, DAY_CAP[day] ?? 4);
/**
 * SPC's probability-to-category conversion (spc.noaa.gov/about/outlooks): the
 * categorical risk a tornado, wind or hail probability stands for, by its
 * Conditional Intensity Group. Columns: no group, CIG 1, CIG 2, CIG 3.
 * Day 3 "any severe" uses the hail table.
 */
const CONV = {
  torn: [[2, ['MRGL', 'MRGL', 'SLGT', null]], [5, ['SLGT', 'SLGT', 'ENH', null]], [10, ['SLGT', 'ENH', 'ENH', 'ENH']], [15, ['ENH', 'ENH', 'MDT', 'MDT']], [30, ['ENH', 'MDT', 'HIGH', 'HIGH']], [45, ['ENH', 'MDT', 'HIGH', 'HIGH']], [60, ['ENH', 'HIGH', 'HIGH', 'HIGH']]],
  wind: [[5, ['MRGL', 'MRGL', 'SLGT', null]], [15, ['SLGT', 'SLGT', 'ENH', null]], [30, ['SLGT', 'ENH', 'ENH', null]], [45, ['ENH', 'ENH', 'MDT', 'HIGH']], [60, ['ENH', 'MDT', 'HIGH', 'HIGH']], [75, ['ENH', 'MDT', 'HIGH', 'HIGH']], [90, ['ENH', 'MDT', 'HIGH', 'HIGH']]],
  hail: [[5, ['MRGL', 'MRGL', 'SLGT']], [15, ['SLGT', 'SLGT', 'ENH']], [30, ['SLGT', 'ENH', 'ENH']], [45, ['ENH', 'ENH', 'MDT']], [60, ['ENH', 'MDT', 'MDT']]],
};
CONV.prob = CONV.hail;
/** The SPC category a probability (percent) and Conditional Intensity Group stand for. */
export function probCategory(kind, pct, cig = 0) {
  const rows = CONV[kind]; if (!rows || !(pct > 0)) return null;
  const row = [...rows].reverse().find(([p]) => pct >= p); if (!row) return null;
  let c = Math.min(cig || 0, row[1].length - 1);
  while (c > 0 && !row[1][c]) c--;
  return row[1][c];
}
export const HAZ_WORD = { torn: 'tornado', wind: 'damaging wind', hail: 'large hail', prob: 'any severe' };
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
/** "10% tornado, Conditional Intensity Group 1" for one probability. */
export const probText = (k, v) => `${v.pct}% ${HAZ_WORD[k]}${v.cig ? `, Conditional Intensity Group ${v.cig}` : v.sig ? ', significant severe (hatched)' : ''}`;
/** "Enhanced Risk (3 of 5): a greater concentration of ... Probabilities within 25 miles of a point: 10% tornado, 30% damaging wind, 15% large hail." */
export function outlookText(at) {
  if (!at?.cat) return 'No thunderstorm area.';
  const head = at.cat === 'TSTM' ? `General Thunderstorms: ${SPC_MEANS.TSTM}` : `${SPC_CAT[at.cat].term}: ${SPC_MEANS[at.cat]}`;
  const ps = Object.entries(at.probs).filter(([, v]) => v.pct).map(([k, v]) => probText(k, v));
  return `${head}${ps.length ? `. Probability within 25 miles of a point: ${ps.join(', ')}` : ''}.`;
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
const alertLines = (as, tz) => as.sort((a, b) => b.level - a.level).map(a => ({ level: a.level, text: `${a.event}${a.expires ? ` until ${fmtT(a.expires, tz)}` : ''}${alertTags(a).length ? `: ${alertTags(a).join(', ')}` : ''}${a.sites?.length ? ` (${a.sites.join('; ')})` : ''}`, alert: a }));

// The convective picture for the area, shared by the four SPC hazards.
function convective(D, A) {
  // With an area (city, county, state): anything touching it. Without: the point and radius.
  const G = A.geom, at = (o) => G ? outlookOver(o, G) : outlookAt(o, A.lon, A.lat);
  return {
    G,
    w: (D.watches?.features || []).filter(f => G ? f.geometry && intersects(f.geometry, G) : contains(f.geometry, A.lon, A.lat)),
    md: (D.mds?.features || []).filter(f => G ? f.geometry && intersects(f.geometry, G) : nearPoly(f, A.lat, A.lon, 15)),
    o: [null, at(D.otlk1), at(D.otlk2), at(D.otlk3)],
    lsr: (D.lsr?.features || []).filter(f => G ? intersects(f.geometry, G) : within(f, A.lat, A.lon, A.radius)),
  };
}
const DAYW = { 1: 'Today (SPC Day 1)', 2: 'Tomorrow (SPC Day 2)', 3: 'SPC Day 3' };
const dayTag = (d) => d === 1 ? '' : `Day ${d} `;
const LSR_WORDS = { tornado: 'tornado or funnel cloud', hail: 'hail', wind: 'wind or damage', flood: 'flooding' };
function lsrLine(C, A, kinds) {
  const fs = C.lsr.filter(f => kinds.includes(f.properties.kind)); if (!fs.length) return null;
  const k = (t) => fs.filter(f => f.properties.kind === t).length;
  return `Storm reports ${C.G ? `in ${A.label || 'the area'}` : `within ${A.radius} miles`}: ${kinds.filter(k).map(t => `${k(t)} ${LSR_WORDS[t]}`).join(', ')}.`;
}
const alertsFor = (D, id) => (D.alertsHere || []).filter(a => alertHazards(a).includes(id));
const watchCand = (f, level) => ({ level, term: f.properties.label, color: f.properties.color });

/**
 * Severe thunderstorms: the SPC categorical risk (Marginal to High), which
 * covers tornadoes, damaging winds and large hail together; severe
 * thunderstorm and tornado watches; severe thunderstorm warnings; mesoscale discussions.
 */
export function assessSevere(D, A) {
  const out = { level: 0, lines: [], alerts: [] }, C = convective(D, A);
  const mine = alertsFor(D, 'severe').map(a => ({ ...a, level: alertLevel(a) }));
  out.alerts = alertLines(mine, A.tz);
  const [, o1, o2, o3] = C.o;
  top(out, [
    ...mine.map(a => ({ level: a.level, term: alertTerm(a), color: a.color })),
    ...C.w.map(f => watchCand(f, f.properties.type === 'TOR' ? 3 : 2)),
    ...C.md.map(f => ({ level: 2, term: `Mesoscale Discussion ${f.properties.num}`, color: '#4cc9f0' })),
    ...[1, 2, 3].map(d => C.o[d]?.cat && C.o[d].cat !== 'TSTM' ? { level: catRank(C.o[d].cat, d), term: `${dayTag(d)}${SPC_CAT[C.o[d].cat].term}`, color: SPC_CAT[C.o[d].cat].fill } : null),
  ], o1?.cat === 'TSTM' ? 'General Thunderstorms' : 'No risk area');
  for (const f of C.w) out.lines.push(`${f.properties.label} in effect until ${fmtT(f.properties.utc_expired, A.tz)}.`);
  for (const f of C.md) out.lines.push(`SPC Mesoscale Discussion ${f.properties.num}${f.properties.concerning ? ` (${f.properties.concerning.toLowerCase()})` : ''}${f.properties.watch_confidence ? `, probability of watch issuance ${Math.round(f.properties.watch_confidence)}%` : ''}.`);
  out.lines.push(`${DAYW[1]}: ${outlookText(o1)}`);
  if (o2?.cat && o2.cat !== 'TSTM') out.lines.push(`${DAYW[2]}: ${outlookText(o2)}`);
  if (o3?.cat && o3.cat !== 'TSTM') out.lines.push(`${DAYW[3]}: ${outlookText(o3)}`);
  const l = lsrLine(C, A, ['tornado', 'hail', 'wind', 'flood']); if (l) out.lines.push(l);
  out.summary = mine.length ? out.alerts[0].text : C.w.length ? C.w[0].properties.label : o1?.cat && o1.cat !== 'TSTM' ? `${SPC_CAT[o1.cat].term} today` : o2?.cat && o2.cat !== 'TSTM' ? `${SPC_CAT[o2.cat].term} tomorrow` : o1?.cat === 'TSTM' ? 'General Thunderstorms, no severe forecast' : 'No SPC risk area';
  out.o1 = o1; out.o2 = o2; out.o3 = o3; out.lsr = C.lsr; out.watches = C.w; out.mds = C.md;
  return out;
}

const PROB_HAZ = {
  tornado: { k: 'torn', lsr: ['tornado'], name: 'tornado', none: 'No tornado probability' },
  tstmwind: { k: 'wind', lsr: ['wind'], name: 'damaging wind', none: 'No damaging wind probability' },
  hail: { k: 'hail', lsr: ['hail'], name: 'large hail', none: 'No large hail probability' },
};
/**
 * Tornadoes, damaging thunderstorm winds, or large hail: the SPC probability
 * within 25 miles of a point and its Conditional Intensity Group, ranked by
 * the category SPC's conversion table gives it; the watches and warnings for
 * that threat; storm reports of that kind.
 */
export function assessThreat(D, A, id) {
  const P = PROB_HAZ[id], out = { level: 0, lines: [], alerts: [] }, C = convective(D, A);
  // A watch for wind or hail ranks 2: the warning is where a storm has it.
  const mine = alertsFor(D, id).map(a => ({ ...a, level: id !== 'tornado' && /Watch$/.test(a.event) ? Math.min(2, alertLevel(a)) : alertLevel(a) }));
  out.alerts = alertLines(mine, A.tz);
  const ws = C.w.filter(f => id === 'tornado' ? f.properties.type === 'TOR' : true);
  const days = [1, 2].map(d => {
    const v = C.o[d]?.probs?.[P.k]; if (!v?.pct) return null;
    const cat = probCategory(P.k, v.pct, v.cig || (v.sig ? 1 : 0));
    return { d, v, cat, level: catRank(cat, d), term: `${dayTag(d)}${v.pct}% ${P.name}${v.cig ? `, CIG ${v.cig}` : ''}`, color: SPC_CAT[cat]?.fill };
  }).filter(Boolean);
  top(out, [...mine.map(a => ({ level: a.level, term: alertTerm(a), color: a.color })), ...ws.map(f => watchCand(f, id === 'tornado' ? 3 : 2)), ...days], P.none);
  for (const f of ws) out.lines.push(`${f.properties.label} in effect until ${fmtT(f.properties.utc_expired, A.tz)}.`);
  for (const x of days) out.lines.push(`${DAYW[x.d]}: ${probText(P.k, x.v)} probability within 25 miles of a point. SPC's conversion table puts that at ${SPC_CAT[x.cat].term}.`);
  if (!days.length) out.lines.push(`${DAYW[1]}: no ${P.name} probability area${C.o[1]?.cat && C.o[1].cat !== 'TSTM' ? ` (categorical: ${SPC_CAT[C.o[1].cat].term})` : ''}.`);
  const l = lsrLine(C, A, P.lsr); if (l) out.lines.push(l);
  out.summary = mine.length ? out.alerts[0].text : ws.length ? ws[0].properties.label : days.length ? `${probText(P.k, days[0].v)}${days[0].d === 2 ? ' tomorrow' : ' today'}` : P.none;
  out.days = days;
  return out;
}
/** Hazards that NWS alerts carry on their own (flood, winter, heat, wind, fire weather, tsunami). */
export function assessAlerts(D, A, hazard, quiet) {
  const mine = (D.alertsHere || []).filter(a => a.hazard === hazard).map(a => ({ ...a, level: alertLevel(a) }));
  const alerts = alertLines(mine, A.tz);
  return top({ alerts, lines: [], summary: mine.length ? alerts[0].text : quiet }, mine.map(a => ({ level: a.level, term: alertTerm(a), color: a.color })), 'None');
}

// ── SPC fire weather outlooks ───────────────────────────────────────────
// Categories as SPC names them (spc.noaa.gov/products/fire_wx): Elevated,
// Critical and Extremely Critical for wind and low humidity; Isolated and
// Scattered Dry Thunderstorms. The geojson labels are matched loosely on
// LABEL and LABEL2 text, so a change in SPC's codes still reads.
export const FIRE_CAT = {
  ELEVATED: { term: 'Elevated', rank: 2, fill: '#FFA500', means: 'elevated fire weather risk from wind and low relative humidity' },
  CRITICAL: { term: 'Critical', rank: 3, fill: '#FF0000', means: 'critical fire weather risk from wind and low relative humidity' },
  EXTREME: { term: 'Extremely Critical', rank: 4, fill: '#FF00FF', means: 'extremely critical fire weather risk from wind and low relative humidity' },
  ISODRYT: { term: 'Isolated Dry Thunderstorms', rank: 2, fill: '#A52A2A', means: 'elevated risk from dry thunderstorms' },
  SCTDRYT: { term: 'Scattered Dry Thunderstorms', rank: 3, fill: '#FF0000', means: 'critical risk from dry thunderstorms' },
};
export function fireCat(p = {}, kind) {
  const t = `${p.LABEL || ''} ${p.LABEL2 || ''}`;
  if (!t.trim() || /no areas|predictab/i.test(t)) return null;
  if (kind === 'dryt') return /SCT|scattered/i.test(t) ? 'SCTDRYT' : /ISO|IDRT|isolated|dry/i.test(t) ? 'ISODRYT' : null;
  return /EXTM|EXTR|extremely/i.test(t) ? 'EXTREME' : /CRIT/i.test(t) ? 'CRITICAL' : /ELEV/i.test(t) ? 'ELEVATED' : null;
}
const FIREWX = 'https://www.spc.noaa.gov/products/fire_wx';
/** Day 1 or 2 fire weather outlook: wind and humidity, and dry thunderstorms. */
export async function spcFire(day, opts) {
  const [windrh, dryt] = await Promise.all(['windrh', 'dryt'].map(k => j(`${FIREWX}/day${day}fw_${k}.nolyr.geojson`, opts).catch(() => FC())));
  const p = [...windrh.features, ...dryt.features].find(f => f.properties?.ISSUE_ISO)?.properties || {};
  const tag = (fc, kind) => (fc.features || []).map(f => ({ ...f, properties: { ...f.properties, cat: fireCat(f.properties, kind) } })).filter(f => f.properties.cat && /Polygon/.test(f.geometry?.type || ''));
  return { day, areas: FC([...tag(windrh, 'windrh'), ...tag(dryt, 'dryt')]), issued: p.ISSUE_ISO || null, valid: p.VALID_ISO || null, expires: p.EXPIRE_ISO || null };
}
/** Fire weather: Red Flag Warnings and Fire Weather Watches, and the SPC Day 1 and 2 fire weather outlooks. */
export function assessFire(D, A) {
  const out = assessAlerts(D, A, 'fire', 'No fire weather alerts');
  const hit = (f) => A.geom ? intersects(f.geometry, A.geom) : contains(f.geometry, A.lon, A.lat);
  const days = [1, 2].map(d => {
    const o = D[`fire${d}`]; if (!o) return null;
    const cs = [...new Set(o.areas.features.filter(hit).map(f => f.properties.cat))].sort((a, b) => FIRE_CAT[b].rank - FIRE_CAT[a].rank);
    return cs.length ? { d, cs, level: Math.min(FIRE_CAT[cs[0]].rank, DAY_CAP[d]), term: `${dayTag(d)}${FIRE_CAT[cs[0]].term}`, color: FIRE_CAT[cs[0]].fill } : { d, cs };
  }).filter(Boolean);
  const cand = [...mineCands(out), ...days.filter(x => x.cs.length)];
  top(out, cand, 'None');
  for (const x of days) out.lines.push(`SPC Day ${x.d} fire weather outlook: ${x.cs.length ? x.cs.map(c => `${FIRE_CAT[c].term} (${FIRE_CAT[c].means})`).join('; ') : 'no area'}.`);
  if (!out.alerts.length && days.some(x => x.cs.length)) { const x = days.find(y => y.cs.length); out.summary = `SPC fire weather outlook: ${FIRE_CAT[x.cs[0]].term} ${x.d === 1 ? 'today' : 'tomorrow'}`; }
  out.fire = days;
  return out;
}
const mineCands = (out) => out.alerts.map(x => ({ level: x.level, term: alertTerm(x.alert), color: x.alert.color }));
/** Floods: alerts plus river gauges at or forecast above flood stage. */
export function assessFlood(D, A) {
  const out = assessAlerts(D, A, 'flood', 'No flood alerts');
  const gs = (D.gauges?.features || []).map(f => f.properties);
  const hi = gs.filter(g => (FLOOD_CAT[g.obsCat]?.n || 0) >= 1 || (FLOOD_CAT[g.fcCat]?.n || 0) >= 1).sort((a, b) => Math.max(FLOOD_CAT[b.obsCat]?.n || 0, FLOOD_CAT[b.fcCat]?.n || 0) - Math.max(FLOOD_CAT[a.obsCat]?.n || 0, FLOOD_CAT[a.fcCat]?.n || 0));
  for (const g of hi.slice(0, 8)) out.lines.push(`${g.name}: ${g.obs != null ? `${g.obs} ${g.unit}, ` : ''}${(FLOOD_CAT[g.obsCat] || FLOOD_CAT.no_flooding).label.toLowerCase()}${g.fcCat && g.fcCat !== g.obsCat ? `; forecast ${FLOOD_CAT[g.fcCat].label.toLowerCase()}${g.fc != null ? ` (${g.fc} ${g.unit})` : ''}` : ''}.`);
  if (gs.length && !hi.length) out.lines.push(`${gs.length} river gauge${gs.length === 1 ? '' : 's'} ${A.sites ? 'near your places' : `within ${A.radius} miles`}, all below action stage.`);
  // NWS flood categories as the badge: "Moderate flooding" now, or "Moderate flooding forecast".
  const gc = hi.slice(0, 1).flatMap(g => { const o = FLOOD_CAT[g.obsCat]?.n || 0, f = FLOOD_CAT[g.fcCat]?.n || 0, fc = f > o;
    const c = FLOOD_CAT[fc ? g.fcCat : g.obsCat]; return [{ level: Math.min(3, c.n), term: `${c.label}${fc ? ' forecast' : ''}`, color: c.color }]; });
  top(out, [...mineCands(out), ...gc], 'None');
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
  top(out, [...mineCands(out), cones.length ? { level: 3, term: 'In the forecast cone', color: '#ffffff' } : null, names.length ? { level: 2, term: 'Forecast track within 300 mi', color: '#ffffff' } : null], 'None');
  if (!out.alerts.length && names.length) out.summary = cones.length ? `In the cone of ${names[0]}` : `${names[0]} within 300 miles`;
  else if (!out.alerts.length && active.length) out.summary = `${active.length} active storm${active.length === 1 ? '' : 's'}, none near`;
  return out;
}
/** Earthquakes felt or near: magnitude, distance, USGS PAGER alert, tsunami flag. */
export function assessQuake(D, A) {
  const out = { level: 0, term: 'None', alerts: [], lines: [], summary: 'No earthquakes nearby' };
  // Several places: distance to the nearest one's zone, and which one it is.
  const nearest = (lat, lon) => A.sites.map(x => ({ x, d: distMiles(x.geom, lat, lon) })).sort((a, b) => a.d - b.d)[0];
  const qs = (D.quakes?.features || []).map(f => { const [lon, lat, depth] = f.geometry.coordinates, n = A.sites ? nearest(lat, lon) : null;
    return { ...f.properties, lon, lat, depth, dist: n ? n.d : mi(A.lat, A.lon, lat, lon), site: n?.x.label || '' }; });
  // Rough felt range: about 25 mi at M3, 60 at M4, 150 at M5, 400 at M6, 1000 at M7.
  const reach = (m) => 10 * Math.pow(2.5, m - 2);
  const near = qs.filter(q => q.dist <= (A.sites ? reach(q.mag) : Math.max(A.radius, reach(q.mag)))).sort((a, b) => b.mag - a.mag);
  for (const q of near.slice(0, 6)) out.lines.push(`M${q.mag.toFixed(1)} ${q.place}, ${q.site ? (q.dist ? `${Math.round(q.dist)} miles from ${q.site}` : `inside ${q.site}`) : `${Math.round(q.dist)} miles away`}, ${fmtT(q.time, A.tz)}${q.mmi ? `, shaking intensity ${roman(q.mmi)}` : ''}${q.alert ? `, USGS PAGER ${q.alert}` : ''}${q.tsunami ? ', tsunami possible (check tsunami.gov)' : ''}.`);
  const big = near[0];
  const pager = { green: 1, yellow: 2, orange: 3, red: 4 };
  out.level = big ? Math.max(pager[big.alert] || 0, big.mag >= 6 && big.dist < 150 ? 4 : big.mag >= 5 && big.dist < 100 ? 3 : big.mag >= 4 && big.dist < 60 ? 2 : 1) : 0;
  // USGS words: the magnitude, and the PAGER alert level when there is one.
  out.term = big ? `M${big.mag.toFixed(1)}${big.alert ? `, PAGER ${big.alert}` : ''}` : 'None';
  out.color = big ? ({ green: '#2ee6a6', yellow: '#ffd166', orange: '#ff9f1c', red: '#ff3b5c' }[big.alert] || LEVELS[out.level].color) : LEVELS[0].color;
  if (big) out.summary = `M${big.mag.toFixed(1)}, ${Math.round(big.dist)} mi ${big.dist < 1 ? '' : 'away'}`.trim();
  out.quakes = near;
  return out;
}
const cap = (t = '') => t.charAt(0).toUpperCase() + t.slice(1).toLowerCase();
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
  const out = { level: 0, term: 'None', alerts: [], lines: [], summary: 'No elevated volcanoes nearby' };
  const vs = (D.volcanoes?.features || []).map(f => ({ ...f.properties, dist: mi(A.lat, A.lon, f.geometry.coordinates[1], f.geometry.coordinates[0]) })).sort((a, b) => a.dist - b.dist);
  const lvl = { ADVISORY: 1, WATCH: 2, WARNING: 4 };
  const near = vs.filter(v => v.dist <= 500);
  for (const v of near) out.lines.push(`${v.name}: ${v.level?.toLowerCase()} (aviation ${v.color?.toLowerCase()}), ${Math.round(v.dist)} miles away.`);
  if (vs.length && !near.length) out.lines.push(`${vs.length} US volcano${vs.length === 1 ? ' is' : 'es are'} above normal, the nearest ${Math.round(vs[0].dist)} miles away (${vs[0].name}).`);
  out.level = Math.max(0, ...near.map(v => (lvl[v.level] || 1) - (v.dist > 150 ? 1 : 0)));
  // USGS volcano alert level and aviation color code.
  const v0 = near[0]; out.term = v0 ? `${cap(v0.level)}, aviation ${String(v0.color || '').toLowerCase()}` : 'None';
  out.color = v0 ? AVIATION[v0.color] || LEVELS[out.level].color : LEVELS[0].color;
  if (near.length) out.summary = `${near[0].name}: ${near[0].level?.toLowerCase()}`;
  return out;
}
