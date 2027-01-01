// The hazards every awareness view watches, the EOC actions by level, and
// the fetch that fills them for one watch area. Shared by Hazard Awareness and
// the situational awareness dashboards. Data from js/hazfeeds.js.
import * as H from './hazfeeds.js';
import { inArea, sitesHit } from './watcharea.js';
import { due } from './alertwatch.js';

// The hazards on the board. `alerts` hazards come from NWS alerts alone.
export const HAZ = [
  // Severe weather in SPC's terms: the categorical risk for severe thunderstorms,
  // and the three threats it is built from, each with its own probability.
  { id: 'severe', label: 'Severe thunderstorms', icon: '⛈', assess: H.assessSevere, layers: ['otlk', 'watch', 'md', 'warn', 'lsr'], radar: true, otlk: 'cat', links: [['SPC outlooks', 'https://www.spc.noaa.gov/products/outlook/'], ['What the categories mean', 'https://www.spc.noaa.gov/misc/about.html'], ['NWS', 'https://www.weather.gov/']] },
  { id: 'tornado', label: 'Tornadoes', icon: '🌪', assess: (D, A) => H.assessThreat(D, A, 'tornado'), layers: ['otlk', 'watch', 'warn', 'lsr'], radar: true, otlk: 'torn', links: [['SPC outlooks', 'https://www.spc.noaa.gov/products/outlook/'], ['Probabilities and categories', 'https://www.spc.noaa.gov/about/outlooks']] },
  { id: 'tstmwind', label: 'Damaging thunderstorm winds', icon: '🌬', assess: (D, A) => H.assessThreat(D, A, 'tstmwind'), layers: ['otlk', 'watch', 'warn', 'lsr'], radar: true, otlk: 'wind', links: [['SPC outlooks', 'https://www.spc.noaa.gov/products/outlook/'], ['Probabilities and categories', 'https://www.spc.noaa.gov/about/outlooks']] },
  { id: 'hail', label: 'Large hail', icon: '🧊', assess: (D, A) => H.assessThreat(D, A, 'hail'), layers: ['otlk', 'watch', 'warn', 'lsr'], radar: true, otlk: 'hail', links: [['SPC outlooks', 'https://www.spc.noaa.gov/products/outlook/'], ['Probabilities and categories', 'https://www.spc.noaa.gov/about/outlooks']] },
  { id: 'tropical', label: 'Hurricane & tropical', icon: '🌀', assess: H.assessTropical, layers: ['tc', 'warn'], links: [['NHC', 'https://www.nhc.noaa.gov/']] },
  { id: 'flood', label: 'Flood & flash flood', icon: '🌊', assess: H.assessFlood, layers: ['gauge', 'warn', 'lsr'], radar: true, links: [['River gauges', 'https://water.noaa.gov/'], ['WPC rainfall', 'https://www.wpc.ncep.noaa.gov/qpf/excessive_rainfall_outlook_ero.php']] },
  { id: 'winter', label: 'Winter storm & cold', icon: '❄', assess: (D, A) => H.assessAlerts(D, A, 'winter', 'No winter or cold alerts'), layers: ['warn'], radar: true, links: [['WPC winter', 'https://www.wpc.ncep.noaa.gov/wwd/winter_wx.shtml']] },
  { id: 'heat', label: 'Extreme heat', icon: '🌡', assess: (D, A) => H.assessAlerts(D, A, 'heat', 'No heat alerts'), layers: ['warn'], links: [['HeatRisk', 'https://www.wpc.ncep.noaa.gov/heatrisk/']] },
  { id: 'wind', label: 'High wind (non-thunderstorm) & dust', icon: '💨', assess: (D, A) => H.assessAlerts(D, A, 'wind', 'No wind alerts'), layers: ['warn'] },
  { id: 'fire', label: 'Fire weather', icon: '🔥', assess: H.assessFire, layers: ['warn', 'fwo'], links: [['SPC fire weather outlook', 'https://www.spc.noaa.gov/products/fire_wx/'], ['Wildland Fire', 'wildfire.html']] },
  { id: 'air', label: 'Air quality, smoke & fog', icon: '🌫', assess: (D, A) => H.assessAlerts(D, A, 'air', 'No air quality, smoke or fog alerts'), layers: ['warn'], links: [['AirNow', 'https://www.airnow.gov/'], ['TCEQ air quality', 'https://www.tceq.texas.gov/airquality/monops/forecast_today.html']] },
  { id: 'marine', label: 'Marine, surf & beach', icon: '⚓', assess: (D, A) => H.assessAlerts(D, A, 'marine', 'No marine, surf or beach alerts'), layers: ['warn'], links: [['NWS marine', 'https://www.weather.gov/marine/']] },
  { id: 'civil', label: 'Civil emergency messages (EAS)', icon: '📢', assess: (D, A) => H.assessAlerts(D, A, 'civil', 'No civil emergency messages'), layers: ['warn'], links: [['IPAWS', 'https://www.fema.gov/emergency-managers/practitioners/integrated-public-alert-warning-system']] },
  { id: 'quake', label: 'Earthquake', icon: '〰', assess: H.assessQuake, layers: ['quake'], links: [['USGS', 'https://earthquake.usgs.gov/earthquakes/map/']] },
  { id: 'tsunami', label: 'Tsunami', icon: '🌊', assess: H.assessTsunami, layers: ['quake', 'warn'], links: [['tsunami.gov', 'https://www.tsunami.gov/']] },
  { id: 'volcano', label: 'Volcano & ash', icon: '🌋', assess: H.assessVolcano, layers: ['volc'], links: [['USGS volcanoes', 'https://www.usgs.gov/programs/VHP/volcano-updates']] },
  // Outlooks and administrative messages: there to read, never above normal.
  { id: 'info', label: 'NWS outlooks & statements', icon: '📄', assess: (D, A) => H.assessAlerts(D, A, 'info', 'No outlooks or messages'), layers: ['warn'], links: [['NWS', 'https://www.weather.gov/']] },
  // Any alert type NWS adds that the toolkit does not know yet, so nothing is dropped.
  { id: 'other', label: 'Other NWS alerts', icon: '⚠', assess: (D, A) => H.assessAlerts(D, A, 'other', 'None'), layers: ['warn'] },
];
export const hz = (id) => HAZ.find(h => h.id === id) || HAZ[0];

// Suggestions for the EOC by level. A starting point; the hazard annex rules.
export const ACTIONS = {
  severe: { 2: ['Brief the EOC Director and PIO on the SPC category, timing and which threats drive it (tornado, wind, hail).', 'Check the SKYWARN spotter activation plan with the NWS office.', 'Confirm WEA/IPAWS log-in works.', 'Remind schools, events and shelters of their severe weather plans.'],
    3: ['Activate spotters; open a line to the NWS office (NWSChat or phone).', 'Staff the EOC through the event window.', 'Pre-stage debris clearance and damage assessment teams out of the storm path.'],
    4: ['Start Field Reports for damage as storms pass.', 'Open shelters for displaced residents once storms pass.'] },
  tornado: { 2: ['Push "know where you will shelter" messaging before storms arrive.', 'Test outdoor warning sirens on schedule.'],
    3: ['Check siren activation authority and who holds it through the watch.', 'Remind mobile home parks, schools and large venues where to shelter.'],
    4: ['Sound sirens per policy for warnings covering the area.', 'Send WEA/IPAWS if a warning needs local amplification.', 'Plan search and rescue for any touchdown.'] },
  tstmwind: { 2: ['Brief utilities and public works on downed trees and lines.'], 3: ['Stage debris clearance and line crews out of the storm path.', 'Message securing loose outdoor items and staying away from downed lines.'], 4: ['Expect widespread outages and blocked roads; plan generator and fuel priorities.'] },
  hail: { 2: ['Message moving vehicles and equipment under cover.'], 3: ['Plan for roof and window damage reports after storms (Field Reports).'], 4: ['Stage tarps and temporary roofing resources for after the storms.'] },
  tropical: { 2: ['Review the hurricane annex timeline and decision points.', 'Check fuel, generators, shelter and evacuation transport (ESF 1).'], 3: ['Hold a coordination call with the NWS office, school districts and utilities.', 'Plan evacuation zones and contraflow decisions in the Evacuation tool.'], 4: ['Execute evacuation orders and open shelters.', 'Pre-position resources outside the surge and wind zones.'] },
  flood: { 2: ['Check low-water crossings and barricade stock (Road Closures).', 'Brief PIO: "Turn around, don\'t drown."'], 3: ['Close known flooding roads; stage swift-water rescue.', 'Watch the river gauges and forecast crests.'], 4: ['Evacuate threatened areas; open shelters.', 'Request swift-water and high-water vehicles through Resource Requests.'] },
  winter: { 2: ['Check road treatment stock and crews (ESF 3).', 'Warming centers: confirm sites and staffing.'], 3: ['Open warming centers; check on vulnerable residents and STEAR registrants.', 'Coordinate with utilities on outage restoration.'] },
  heat: { 2: ['Open cooling centers; message hydration and checking on neighbors.'], 3: ['Extend cooling center hours; welfare checks for vulnerable residents.'] },
  wind: { 2: ['Brief utilities and public works on downed trees and lines.'], 3: ['Secure loose items at public sites; stage debris clearance.'] },
  fire: { 2: ['Consider burn ban; brief fire departments.'], 3: ['Pre-position wildland resources; check Wildland Fire tool for spread.'], 4: ['Staff for multiple fast-moving fires; review evacuation triggers.'] },
  quake: { 2: ['Check for damage reports; inspect critical facilities and bridges.'], 3: ['Activate damage assessment; check dams and pipelines.'], 4: ['Full activation: search and rescue, shelters, utilities.'] },
  tsunami: { 1: ['Watch tsunami.gov for a message for your coast.'], 2: ['Prepare to evacuate tsunami zones.'], 3: ['Evacuate tsunami hazard zones now.'] },
  air: { 1: ['Message sensitive groups on air quality, smoke or fog; check AirNow and TCEQ.'] },
  marine: { 2: ['Brief harbor, parks and beach staff; message boaters and beachgoers.'], 3: ['Close beaches or piers per policy; stage water rescue.'] },
  civil: { 2: ['Confirm who issued the message and what they ask the public to do; amplify it.'], 3: ['Coordinate with the issuing agency; open the matching incident if this jurisdiction is affected.', 'For a 911 outage: publish the alternate numbers and staff the backup lines.'], 4: ['Act on the protective action (evacuate or shelter in place) per policy; open shelters and routes.'] },
  volcano: { 2: ['Check ash advisories for aviation and air quality messaging.'] },
};


/** River gauges near each of several places, merged (far-apart campuses do not share one circle). */
async function gaugesNear(sites) {
  const fcs = await Promise.all(sites.map(x => H.gauges(x.lat, x.lon, Math.min(Math.max(x.radius, 10), 150))));
  const seen = new Set(), features = [];
  for (const f of fcs.flatMap(fc => fc?.features || [])) { const k = f.properties?.id || f.properties?.lid || JSON.stringify(f.geometry?.coordinates); if (!seen.has(k)) { seen.add(k); features.push(f); } }
  return { type: 'FeatureCollection', features };
}
/** Fetch everything for the area into D (and each source's state into src). */
const AREA_OF = new WeakMap();
export async function fetchInto(D, src, area, { lsrHours = 24, force = false } = {}) {
  // Each source on its own schedule (alertwatch.TIERS); everything when forced or when the area changes.
  const ak = JSON.stringify([area.lat, area.lon, area.radius, area.st, area.sts, area.counties?.length]);
  if (AREA_OF.get(src) !== ak) { force = true; AREA_OF.set(src, ak); }
  const got = [];
  const grab = async (key, fn) => {
    if (!force && !due(src, key)) return;
    try { D[key] = await fn(); src[key] = { ok: true, at: new Date().toISOString() }; got.push(key); }
    catch (err) { src[key] = { ok: false, at: new Date().toISOString(), err: err.message }; got.push(key); }
  };
  const st = area.sts?.length ? area.sts : area.st ? [area.st] : [];
  await Promise.all([
    grab('alertsState', () => H.alertsIn(st)),
    grab('otlk1', () => H.spcOutlook(1)), grab('otlk2', () => H.spcOutlook(2)), grab('otlk3', () => H.spcOutlook(3)),
    grab('fire1', () => H.spcFire(1)), grab('fire2', () => H.spcFire(2)),
    grab('watches', () => H.spcWatches()), grab('mds', () => H.spcMDs()),
    grab('lsr', () => H.stormReports(st, lsrHours)),
    grab('tropical', () => H.tropical()),
    grab('quakes', () => H.quakes('week')),
    grab('volcanoes', () => H.volcanoes()),
    grab('gauges', () => area.sites ? gaugesNear(area.sites) : H.gauges(area.lat, area.lon, Math.min(Math.max(area.radius, 10), 150))),
    grab('radarAt', () => H.radarTime()),
  ]);
  D.fetched = got;
  if (!got.includes('alertsState') && D.alertsHere) return D;
  // Alerts that reach any part of the area: polygons that touch it, zone and county alerts for its counties.
  D.alertsHere = (D.alertsState || []).filter(a => H.real(a) && inArea(a, area));
  if (area.sites) for (const a of D.alertsHere) a.sites = sitesHit(a, area);
  if (src.alertsState) src.alertsHere = src.alertsState;
  // Zone-based alerts have no outline of their own: fetch their zones for the map.
  const zs = [...new Set(D.alertsHere.filter(a => !a.geometry).flatMap(a => a.zones).slice(0, 60))];
  const geoms = Object.fromEntries(await Promise.all(zs.map(async z => [z, await H.zoneGeom(z)])));
  for (const a of D.alertsHere) if (!a.geometry) a.zoneGeoms = a.zones.map(z => geoms[z]).filter(Boolean);
  return D;
}
/** The hazard area as the assess functions take it. */
export const assessArea = (area, tz) => ({ lat: area.lat, lon: area.lon, radius: area.radius, geom: area.geom, label: area.label, sites: area.sites || null, tz });
/** Every hazard's level and lines for the area. */
export function assessAll(D, area, tz) {
  const A = assessArea(area, tz), out = {};
  for (const h of HAZ) { try { out[h.id] = h.assess(D, A); } catch (err) { out[h.id] = { level: 0, alerts: [], lines: [`Could not read: ${err.message}`], summary: 'Unavailable' }; } }
  return out;
}
/**
 * The saved briefing record for the home page and other pages: items for
 * today (now to midnight, at least the next 6 hours) and ahead (the next
 * 72 hours, the span the SPC Day 1 to 3 outlooks cover). A Day 3 risk is
 * never listed as today's.
 */
export function briefRecord(D, area, tz, now = Date.now()) {
  const mid = new Date(now); mid.setHours(24, 0, 0, 0);
  const pick = (A) => HAZ.map(h => ({ id: h.id, label: h.label, level: A[h.id].level, term: A[h.id].term || '', color: A[h.id].color || '', summary: A[h.id].summary || '' }));
  const today = pick(assessAll(windowed(D, now, Math.max(+mid, now + 6 * 3600000)), area, tz));
  const ahead = pick(assessAll(windowed(D, now, now + 72 * 3600000), area, tz));
  return { at: new Date(now).toISOString(), area: area.label, items: today, ahead };
}
const overlaps = (s, e, start, end) => (s ? Date.parse(s) : -Infinity) < end && (e ? Date.parse(e) : Infinity) > start;
/** The data cut to one Operational Period: alerts in effect at some point in it, and the SPC days it overlaps. */
export function windowed(D, start, end) {
  const W = { ...D };
  W.alertsHere = (D.alertsHere || []).filter(a => overlaps(a.onset, a.expires, start, end));
  for (const k of ['otlk1', 'otlk2', 'otlk3', 'fire1', 'fire2']) { const o = D[k]; if (o?.valid && !overlaps(o.valid, o.expires, start, end)) W[k] = null; }
  return W;
}
