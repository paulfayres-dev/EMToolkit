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
console.log(fail ? `${fail} FAILED` : 'ALL PASS'); process.exit(fail ? 1 : 0);
