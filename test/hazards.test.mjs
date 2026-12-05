// Hazard Awareness: reading SPC outlooks, NWS alerts, earthquakes and gauges for one point.
import { outlookAt, outlookText, alertLevel, alertTags, alertHazard, assessSevere, assessQuake, assessFlood, assessTsunami } from '../js/hazfeeds.js';
let fail = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail++; };
const box = (w, s, e, n) => ({ type: 'Polygon', coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] });
const F = (geometry, properties) => ({ type: 'Feature', geometry, properties });
const FC = (...f) => ({ type: 'FeatureCollection', features: f });
const lat = 32.63, lon = -96.45;
// Nested categorical risk, tornado probabilities and a conditional intensity group.
const o = { cat: FC(F(box(-100, 30, -90, 36), { LABEL: 'TSTM' }), F(box(-99, 31, -93, 35), { LABEL: 'SLGT' }), F(box(-97, 32, -96, 33), { LABEL: 'ENH' })),
  torn: FC(F(box(-99, 31, -93, 35), { LABEL: '0.05' }), F(box(-97, 32, -96, 33), { LABEL: '0.10' }), F(box(-97, 32, -96, 33), { LABEL: 'CIG1' })), wind: FC(F(box(-99, 31, -93, 35), { LABEL: '0.30' })), hail: FC() };
const at = outlookAt(o, lon, lat);
ok(at.cat === 'ENH' && at.probs.torn.pct === 10 && at.probs.torn.cig === 1 && at.probs.wind.pct === 30 && !at.probs.hail, 'outlook at a point: highest category, probabilities, intensity group');
ok(/^Enhanced Risk \(3 of 5\): a greater concentration of organized severe thunderstorms/.test(outlookText(at)) && /10% tornado, Conditional Intensity Group 1/.test(outlookText(at)), 'outlook in SPC words: ' + outlookText(at));
ok(outlookAt(o, -80, 40).cat === null && outlookText(outlookAt(o, -80, 40)) === 'No thunderstorm area.', 'outside every area');
ok(alertLevel({ event: 'Tornado Warning' }) === 4 && alertLevel({ event: 'Severe Thunderstorm Warning' }) === 3 && alertLevel({ event: 'Severe Thunderstorm Warning', parameters: { thunderstormDamageThreat: ['DESTRUCTIVE'] } }) === 4
  && alertLevel({ event: 'Tornado Watch' }) === 3 && alertLevel({ event: 'Winter Storm Watch' }) === 2 && alertLevel({ event: 'Wind Advisory' }) === 1 && alertLevel({ event: 'Flash Flood Emergency' }) === 4, 'alert levels');
ok(alertTags({ parameters: { tornadoDetection: ['RADAR INDICATED'], maxHailSize: ['1.00'], maxWindGust: ['60 MPH'] } }).join('|') === 'Tornado radar indicated|hail to 1 in|gusts to 60 mph', 'alert details in words');
ok(['Tornado Warning', 'Hurricane Warning', 'Flash Flood Warning', 'Ice Storm Warning', 'Heat Advisory', 'Red Flag Warning', 'Tsunami Advisory', 'High Wind Warning'].map(alertHazard).join() === 'tornado,tropical,flood,winter,heat,fire,tsunami,wind', 'alerts sorted to hazards');
const A = { lat, lon, radius: 50, tz: 'America/Chicago' };
const D = { alertsHere: [{ id: 'a', event: 'Severe Thunderstorm Warning', hazard: 'severe', expires: '2026-12-05T21:00:00Z', parameters: { maxWindGust: ['70 MPH'] } }],
  watches: FC(F(box(-98, 32, -95, 34), { type: 'TOR', num: 601, label: 'Tornado Watch 601', utc_expired: '2026-12-06T02:00:00Z' })), mds: FC(),
  otlk1: o, lsr: FC(F({ type: 'Point', coordinates: [-96.4, 32.7] }, { kind: 'tornado' }), F({ type: 'Point', coordinates: [-90, 40] }, { kind: 'hail' })) };
const sv = assessSevere(D, A);
ok(sv.level === 3 && /Severe Thunderstorm Warning until .*gusts to 70 mph/.test(sv.summary) && sv.lines.some(l => /Tornado Watch 601/.test(l)) && sv.lines.some(l => /1 tornado or funnel cloud/.test(l)), 'severe: warning, watch, reports within the radius only');
ok(assessSevere({ otlk1: o }, { ...A, lat: 40, lon: -80 }).level === 0, 'quiet outside');
const Q = (mag, la, lo, extra = {}) => F({ type: 'Point', coordinates: [lo, la, 10] }, { mag, place: 'x', time: Date.now() - 3600000, tsunami: 0, alert: null, ...extra });
ok(assessQuake({ quakes: FC(Q(3.0, 32.7, -96.5)) }, A).level === 1 && assessQuake({ quakes: FC(Q(5.2, 33.0, -96.0)) }, A).level === 3 && assessQuake({ quakes: FC(Q(4.0, 40, -120)) }, A).level === 0, 'earthquakes by magnitude and distance');
ok(assessTsunami({ quakes: FC(Q(7.5, 50, -170, { tsunami: 1 })), alertsHere: [] }, A).level === 0 && assessTsunami({ quakes: FC(Q(7.5, 50, -170, { tsunami: 1 })), alertsHere: [] }, A).lines.length === 1, 'tsunami: a flagged quake is listed, only an NWS alert raises the level');
const g = (cat, fc) => F({ type: 'Point', coordinates: [-96.4, 32.6] }, { name: 'Trinity River', obs: 30, unit: 'ft', obsCat: cat, fcCat: fc, fc: 35 });
ok(assessFlood({ gauges: FC(g('minor', 'moderate')), alertsHere: [] }, A).level === 3 && /forecast moderate flooding/.test(assessFlood({ gauges: FC(g('minor', 'moderate')), alertsHere: [] }, A).lines[0]), 'flood gauges: forecast category counts');

// Every NWS alert type (api.weather.gov/alerts/types, 111 on Dec 5, 2026; includes every EAS event NWS relays) has a hazard.
const TYPES = ["911 Telephone Outage", "Administrative Message", "Air Quality Alert", "Air Stagnation Advisory", "Ashfall Advisory", "Ashfall Warning", "Avalanche Advisory", "Avalanche Warning", "Avalanche Watch", "Beach Hazards Statement", "Blizzard Warning", "Blowing Dust Advisory", "Blowing Dust Warning", "Blue Alert", "Brisk Wind Advisory", "Child Abduction Emergency", "Civil Danger Warning", "Civil Emergency Message", "Coastal Flood Advisory", "Coastal Flood Statement", "Coastal Flood Warning", "Coastal Flood Watch", "Cold Weather Advisory", "Dense Fog Advisory", "Dense Smoke Advisory", "Dust Advisory", "Dust Storm Warning", "Earthquake Warning", "Evacuation Immediate", "Extreme Heat Warning", "Extreme Heat Watch", "Extreme Cold Warning", "Extreme Cold Watch", "Extreme Fire Danger", "Extreme Wind Warning", "Fire Warning", "Fire Weather Watch", "Flash Flood Statement", "Flash Flood Warning", "Flash Flood Watch", "Flood Advisory", "Flood Statement", "Flood Warning", "Flood Watch", "Freeze Warning", "Freeze Watch", "Freezing Fog Advisory", "Freezing Spray Advisory", "Frost Advisory", "Gale Warning", "Gale Watch", "Hazardous Materials Warning", "Hazardous Seas Warning", "Hazardous Seas Watch", "Hazardous Weather Outlook", "Heat Advisory", "Heavy Freezing Spray Warning", "Heavy Freezing Spray Watch", "High Surf Advisory", "High Surf Warning", "High Wind Warning", "High Wind Watch", "Hurricane Force Wind Warning", "Hurricane Force Wind Watch", "Hurricane Warning", "Hurricane Watch", "Hydrologic Outlook", "Ice Storm Warning", "Lake Effect Snow Warning", "Lake Wind Advisory", "Lakeshore Flood Advisory", "Lakeshore Flood Statement", "Lakeshore Flood Warning", "Lakeshore Flood Watch", "Law Enforcement Warning", "Local Area Emergency", "Low Water Advisory", "Marine Weather Statement", "Nuclear Power Plant Warning", "Radiological Hazard Warning", "Red Flag Warning", "Rip Current Statement", "Severe Thunderstorm Warning", "Severe Thunderstorm Watch", "Severe Weather Statement", "Shelter In Place Warning", "Short Term Forecast", "Small Craft Advisory", "Snow Squall Warning", "Special Marine Warning", "Special Weather Statement", "Storm Surge Warning", "Storm Surge Watch", "Storm Warning", "Storm Watch", "Test", "Tornado Warning", "Tornado Watch", "Tropical Cyclone Local Statement", "Tropical Storm Warning", "Tropical Storm Watch", "Tsunami Advisory", "Tsunami Warning", "Tsunami Watch", "Typhoon Warning", "Typhoon Watch", "Volcano Warning", "Wind Advisory", "Winter Storm Warning", "Winter Storm Watch", "Winter Weather Advisory"];
const H2 = await import('../js/hazfeeds.js');
const { HAZ } = await import('../js/hazwatch.js');
const ids = new Set(HAZ.map(h => h.id));
const lost = TYPES.filter(t => !H2.NWS_EVENTS[t] || !(ids.has(H2.alertHazard(t)) || H2.alertHazard(t) === 'test'));
ok(!lost.length, 'every NWS alert type maps to a hazard on the board' + (lost.length ? ': missing ' + lost.join(', ') : ''));
ok(H2.alertHazard('Evacuation Immediate') === 'civil' && H2.alertLevel({ event: 'Evacuation Immediate' }) === 4 && H2.alertLevel({ event: 'Child Abduction Emergency' }) === 2 && H2.alertHazard('Hurricane Force Wind Warning') === 'marine' && H2.alertLevel({ event: 'Hazardous Weather Outlook' }) === 0, 'civil EAS, marine and outlook types ranked');
ok(H2.alertHazard('Some New Hazard Product') === 'other' && ids.has('other'), 'a type NWS adds later still shows, under Other NWS alerts');
ok(!H2.real({ status: 'Test', hazard: 'tornado' }) && !H2.real({ status: 'Actual', hazard: 'test' }) && !H2.real({ status: 'Exercise', hazard: 'flood' }) && H2.real({ status: 'Actual', hazard: 'flood' }), 'test and exercise messages never count as real');
console.log(fail ? `${fail} FAILED` : 'ALL PASS'); process.exit(fail ? 1 : 0);
