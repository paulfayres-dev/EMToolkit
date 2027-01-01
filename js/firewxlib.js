// Wildland Fire: the fire weather rules behind the page, free of the DOM and
// the network so they can be tested in Node. Ported from the old Wildland Fire
// app (wildland/index.html, build 2026.08.17). Line numbers in the comments are
// from that file. Formulas and plan wording are unchanged.
//
// There is no fire spread model here and there was none in the old app. The
// exposure check below counts what is inside or near an area; it does not say
// where a fire will go.
import { esc } from './store.js';
import { kbdiForCounty } from './burnbanlib.js';
import { distMiles } from './buffer.js';
import { within, makeIndex } from './structlib.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ── fuel moisture, FFWI, ignition, severity (old lines 1049 to 1067) ─────
/** Fine dead fuel moisture, 1-hour (Simard EMC as used by Fosberg). T in °F, RH in %. Old: fdfmCalc. */
export function fdfmCalc(T, RH) {
  let m;
  if (RH < 10) m = 0.03229 + 0.281073 * RH - 0.000578 * RH * T;
  else if (RH <= 50) m = 2.22749 + 0.160107 * RH - 0.01478 * T;
  else m = 21.0606 + 0.005565 * RH * RH - 0.00035 * RH * T - 0.483199 * RH;
  return clamp(m, 1, 30);
}
/** Fosberg Fire Weather Index, 0 to 100. W is sustained wind in mph. Old: ffwiCalc. */
export function ffwiCalc(T, RH, W) {
  const m = fdfmCalc(T, RH), d = m / 30, e = 1 - 2 * d + 1.5 * d * d - 0.5 * d * d * d;
  return clamp(e * Math.sqrt(1 + W * W) / 0.3002, 0, 100);
}
/** Probability of ignition, % (simplified NWCG lookup for exposed fine fuels). f is fine dead fuel moisture. Old: pigCalc. */
export function pigCalc(f, T) {
  let p = 110 - 7.5 * f;
  if (T >= 100) p += 10; else if (T >= 90) p += 5;
  return Math.round(clamp(p, 10, 100));
}
/**
 * Weather severity score 0 to 100 (supporting only, not county doctrine). Old: score.
 * Weights: 35% FFWI, 25% KBDI (of 800), 20% wind (the larger of sustained and
 * 0.75 x gust, of 40 mph), 20% dryness (100 - RH), plus up to 10 for days since
 * wetting rain (0.5 a day).
 */
export function scoreCalc(T, RH, W, G, K, DR) {
  const f = ffwiCalc(T, RH, W), ws = Math.min(100, Math.max(W, G * 0.75) / 40 * 100), ks = K / 800 * 100, db = Math.min(10, DR * 0.5);
  return Math.min(100, 0.35 * f + 0.25 * ks + 0.2 * ws + 0.2 * (100 - RH) + db);
}
export const SCORE_WEIGHTS = { ffwi: 0.35, kbdi: 0.25, wind: 0.2, dryness: 0.2, rainMax: 10, rainPerDay: 0.5 };
/** Posture thresholds on the severity score. */
export const POSTURE_AT = [30, 50, 70];
export const POSTURES = [
  { l: 1, n: 'Normal Readiness', c: '#3E8E5A', ops: ['Standard staffing and normal response assignments.', 'Routine apparatus checks; no additional wildland prep required.', 'Monitor next NWS fire weather planning forecast.'] },
  { l: 2, n: 'Elevated Readiness', c: '#3E7CB1', ops: ['Verify brush truck fuel, water, and hand tools at start of shift.', 'Brief crews on forecast wind shifts and fuel conditions.', 'Consider adding a brush unit to grass/fence-line responses.', 'Review mutual aid contact list and water points.'] },
  { l: 3, n: 'High Readiness', c: '#E0A62E', ops: ['Upstaff or hold over personnel for wildland-capable units.', 'Dispatch brush truck plus engine and tender on all vegetation fires.', 'Pre-position or confirm availability of mutual aid brush units.', 'Issue public messaging on outdoor burning; review burn ban status.', 'Assign a duty officer to monitor obs and spot forecasts.'] },
  { l: 4, n: 'Critical / Red Flag Posture', c: '#C7372F', ops: ['Full wildland move-up: staff all brush units and tenders.', 'Automatic task-force response to any reported vegetation fire.', 'Request county-level coordination and consider TIFMAS status check.', 'Suspend outdoor burning permits; push burn ban messaging.', 'Stage lookouts or patrols in high-risk corridors during peak burn period.', 'Establish early command and order resources ahead of confirmed spread.'] },
];
/** Posture from the score; red flag criteria met forces the top posture. Old: postureOf. */
export function postureOf(s, rf) {
  if (rf || s >= 70) return POSTURES[3];
  if (s >= 50) return POSTURES[2];
  if (s >= 30) return POSTURES[1];
  return POSTURES[0];
}
/** Old: bandColor. */
export const bandColor = (s) => s >= 70 ? '#C7372F' : s >= 50 ? '#E0A62E' : s >= 30 ? '#3E7CB1' : '#3E8E5A';

// ── local red flag check (a Toolkit check, not the plan trigger) ────────
// The Kaufman plan (page 2) gives the North Texas Red Flag Warning criteria:
// 1) 20-ft sustained wind 20 mph or higher, 2) RH 30% or less, 3) afternoon
// temperature at or above normal. Only an NWS-issued Red Flag Warning triggers
// the plan's raise; this local check never does. A manual "Yes" in Setup can.
export const RED_FLAG = { rh: 30, wind: 20, nearRh: 35, nearWind: 15 };
/**
 * Local red flag check: 'met' when RH <= 30% and 20-ft sustained wind >= 20 mph;
 * 'near' (approaching) when not met, RH <= 35% and wind >= 15 mph.
 * "Approaching" is a Toolkit aid, not in the plan. It is the one rule used
 * everywhere (badge, chart, windows, area scan) so they agree. (The old app had
 * a second chart-only rule using gusts; dropped.)
 * W20 is the NWS twentyFootWindSpeed when present; otherwise W (the forecast
 * surface wind) is used. Temperature vs normal is not checked here: no normals.
 */
export function redFlagCriteria(RH, W, W20 = null) {
  const w = Number.isFinite(W20) ? W20 : W;
  if (!Number.isFinite(RH) || !Number.isFinite(w)) return null;
  if (RH <= RED_FLAG.rh && w >= RED_FLAG.wind) return 'met';
  if (RH <= RED_FLAG.nearRh && w >= RED_FLAG.nearWind) return 'near';
  return null;
}
/** Which wind the red flag check used for an hour: {mph, src: '20-ft' | 'surface'}. */
export const rfWind = (h = {}) => Number.isFinite(h.W20) ? { mph: h.W20, src: '20-ft' } : { mph: h.W, src: 'surface' };

/** KBDI words from the old app (lines 1502, 1503, 2756). */
export function kbdiNote(K) {
  if (!Number.isFinite(K)) return '';
  return (K >= 575 ? 'At or above the 575 threshold. ' : '') + (K >= 600 ? 'Severe drought' : K >= 400 ? 'Drought stress' : 'Moist to moderate');
}

/** Everything the page shows for one hour of weather. */
export function hourMetrics({ T, RH, W, G, K, DR, W20 = null }) {
  const g = Number.isFinite(G) ? G : W;
  const fdfm = fdfmCalc(T, RH), ffwi = ffwiCalc(T, RH, W), pig = pigCalc(fdfm, T);
  const rw = rfWind({ W, W20 });
  const rf = redFlagCriteria(RH, W, W20), score = scoreCalc(T, RH, W, g, K, DR), posture = postureOf(score, rf === 'met');
  return { T, RH, W, G: g, K, DR, fdfm, ffwi, pig, rf, rfWind: rw.mph, rfWindSrc: rw.src, score, posture };
}

// ── fire danger scale and the Kaufman plan (old lines 1076 to 1204) ─────
export const NFDRS = {
  name: 'NFDRS Forecast Fire Danger',
  levels: ['Low', 'Moderate', 'High', 'Very High', 'Extreme'],
  // The NFDRS adjective class colors: green, blue, yellow, orange, red.
  colors: ['#2E9E4F', '#1F78D1', '#F2C500', '#F07F13', '#D7261E'],
  keys: ['low', 'moderate', 'high', 'veryhigh', 'extreme'],   // settings.fireDanger.rating (Firefighting page)
  srcName: 'Texas A&M Forest Service forecast fire danger map',
  srcUrl: 'https://twc.tamu.edu/tfs/rawsd/',
};
// Wording is transcribed from the Kaufman County Wildland Fire Response Plan
// (DRAFT copy provided by the county, page 1) and must not be reworded without
// checking that document. Low and Moderate list no actions.
export const KAUFMAN_PLAN = {
  id: 'kaufman-tx',
  name: 'Kaufman County Wildland Fire Response Plan',
  region: 'us-tx', place: 'Kaufman', dangerSystem: 'nfdrs',
  staffStart: '12 pm', staffEnd: '6 pm',
  dangerToCategory: [0, 0, 1, 2, 3],
  categories: [
    { n: 'Routine Operations', c: '#3E8E5A', acts: [], note: 'The plan lists no added actions at this level.' },
    { n: 'Increased Awareness', c: '#3E7CB1', acts: [
      'Review Wildland Fire Response policies.',
      'Ensure brush trucks and all equipment are ready.',
      'Inspect Wildland PPE including fire shelters and harnesses.',
      'Review daily fire weather reports.'] },
    { n: 'Proactive Response', c: '#E0A62E', acts: [
      'Staff one brush truck from {H}.',
      'Initial response should include two brush trucks and a tender.',
      'Provide size up. If smoke is showing, page the closest mutual aid department.',
      'Switch to FD Back Channel upon arrival at the scene.'] },
    { n: 'Enhanced Response', c: '#C7372F', acts: [
      'Staff two brush trucks and one engine/tender from {H}.',
      'Initial page should include the department with jurisdiction and the next closest mutual aid department.',
      'Provide size up. If smoke is showing, page the third closest mutual aid department.',
      'If near structures, notify the Office of Emergency Management to begin assessing the need for evacuations.',
      'Switch to FD Back Channel upon arrival at the scene.',
      'Establish a staging officer and staging area early in the incident.',
      'Fill-in stations for coverage if possible.'] }],
  topBumpExtra: ['Staff all tenders and brush trucks from {H}.',
    'Consider patrolling response areas in a brush truck.'],
  // Plan page 2, "Accentuating Circumstances". The burn ban is not named in the plan.
  circumstances: [
    { k: 'fireworks', label: 'Fireworks', hint: "New Year's Day or Fourth of July" },
    { k: 'event', label: 'Special events', hint: '' },
    { k: 'terror', label: 'Domestic terrorism', hint: '' },
    { k: 'prep', label: 'National Wildland Fire Preparedness Level', hint: '' },
    { k: 'other', label: 'Other', hint: 'Other factors sufficient to move to a higher level of action' },
    { k: 'drought', label: 'Other: county burn ban in effect', hint: 'A suggestion; not named in the plan' }],
  trigger: 'NFDRS (Energy Release Component and Burning Index) is the primary trigger (plan page 2).',
  source: 'Kaufman County Wildland Fire Response Plan (DRAFT copy provided by the county)',
};
/** Check a plan loaded from a file. Returns a list of problems (empty when fine). Old: validatePlan. */
export function validatePlan(p) {
  const e = [];
  if (!p || typeof p !== 'object') return ['File is not a response plan.'];
  if (!p.name) e.push('Missing a plan name.');
  if (p.region !== 'us-tx') e.push(`Unknown region "${p.region}".`);
  if (p.dangerSystem !== 'nfdrs') e.push(`Unknown fire danger system "${p.dangerSystem}".`);
  if (!Array.isArray(p.categories) || !p.categories.length) e.push('No response categories.');
  else p.categories.forEach((c, i) => { if (!c || !c.n) e.push(`Category ${i + 1} has no name.`); if (c && !Array.isArray(c.acts)) e.push(`Category ${i + 1} has no action list.`); });
  const lv = NFDRS.levels.length;
  if (!Array.isArray(p.dangerToCategory)) e.push('Missing the danger-to-category mapping.');
  else {
    if (p.dangerToCategory.length !== lv) e.push(`Mapping has ${p.dangerToCategory.length} entries but the scale has ${lv} levels.`);
    if (Array.isArray(p.categories) && p.dangerToCategory.some(i => !(i >= 0 && i < p.categories.length))) e.push('Mapping points at a category that does not exist.');
  }
  return e;
}
/**
 * The response for a fire danger level (0 Low to 4 Extreme). Old: responseOf.
 *
 * Raise rule, from plan page 2: a Red Flag Warning "will cause an increase to
 * the next higher action level during the warning period. Actions will return
 * to the current NFDRS level when the Red Flag Warning expires." Action levels
 * are read as the NFDRS levels, so the raise moves the danger LEVEL up one and
 * then maps it through dangerToCategory (not category + 1, as the old app did):
 *   Low + raise      -> Moderate actions (Routine Operations)
 *   Moderate + raise -> High actions (Increased Awareness)
 *   High + raise     -> Very High actions (Proactive Response)
 *   Very High + raise-> Extreme actions (Enhanced Response)
 *   Extreme + raise  -> Enhanced Response plus topBumpExtra (the table's "+" row)
 * Page 1 shows the "+" row only from High up; page 2 states the rule for all
 * levels, so `note` cites page 2 when the raise is applied at Low or Moderate.
 */
export function responseOf(plan, dangerIdx, bumped) {
  const p = plan;
  if (dangerIdx == null || !p) return null;
  const top = NFDRS.levels.length - 1, cats = p.categories, ctop = cats.length - 1;
  const lvl = bumped ? Math.min(top, dangerIdx + 1) : dangerIdx;
  const cat = (l) => Math.min(ctop, Math.max(0, p.dangerToCategory[l] ?? 0));
  const base = cat(dangerIdx), idx = cat(lvl);
  const extra = (bumped && dangerIdx === top) ? (p.topBumpExtra || []) : [];
  const note = bumped && dangerIdx < 2 ? `Raised to ${NFDRS.levels[lvl]} actions under plan page 2 (a Red Flag Warning raises to the next higher action level); the page 1 table shows the raise only from High up.` : '';
  return { cat: cats[idx], idx, base, level: lvl, extra, note, bumped, plan: p };
}
/** The plan's actions with the staffing window filled in (old line 1477: first {H} only). */
export const planActions = (r, start = '12 pm', end = '6 pm') => r ? r.cat.acts.concat(r.extra).map(a => a.replace('{H}', `${start || '12 pm'} to ${end || '6 pm'}`)) : [];
/** Why the category was raised: Red Flag (auto or set by hand) and the circumstances that are on. */
export function bumpReasons({ rfOverride = null, rfAuto = false, circ = {} } = {}, plan = KAUFMAN_PLAN) {
  const r = [];
  const on = rfOverride === null ? !!rfAuto : rfOverride;
  if (on) r.push(rfOverride === null ? 'NWS Red Flag Warning in effect' : 'Red Flag set by hand');
  for (const c of plan?.circumstances || []) if (circ[c.k]) r.push(c.label);
  return r;
}

// ── NWS helpers (old lines 1068 to 1071, 2905 to 2943) ──────────────────
/** Largest number in an NWS wind text like "10 to 15 mph". Old: mph. */
export const mphOf = (s) => { const n = String(s || '').match(/\d+/g); return n ? Math.max(...n.map(Number)) : null; };
export const cF = (c) => c * 9 / 5 + 32;
export const kmh = (k) => k * 0.621371;
/** Hours in an ISO 8601 duration like PT3H or P1DT6H. Old: durHours. */
export function durHours(d) {
  if (!d) return 1;
  const m = d.match(/P(?:([0-9]+)D)?(?:T(?:([0-9]+)H)?)?/);
  if (!m) return 1;
  return (Number(m[1] || 0) * 24) + (Number(m[2] || 0) || ((m[1]) ? 0 : 1));
}
/** Gridpoint series expanded hour by hour: Map('YYYY-MM-DDTHH' UTC, value). Old: seriesMap. */
export function seriesMap(prop, conv) {
  const m = new Map();
  if (!prop || !prop.values) return m;
  for (const it of prop.values) {
    const parts = String(it.validTime).split('/');
    const start = new Date(parts[0]); const hrs = Math.max(1, durHours(parts[1]));
    for (let k = 0; k < hrs && k < 200; k++) {
      const t = new Date(start.getTime() + k * 3600000);
      m.set(t.toISOString().slice(0, 13), it.value == null ? null : conv(it.value));
    }
  }
  return m;
}
export const COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
export const degName = (d) => COMPASS[Math.round(((d % 360) + 360) % 360 / 22.5) % 16];
const DIR = Object.fromEntries(COMPASS.map((c, i) => [c, i * 22.5]));
/** Hourly periods from the NWS hourly forecast to {t, T, RH, W, D}. Old: analyze lines 2827 to 2833. */
export function hoursFromPeriods(periods = [], max = 78) {
  const out = [];
  for (const per of periods.slice(0, max)) {
    const T = per.temperature, RH = per.relativeHumidity?.value, W = mphOf(per.windSpeed) ?? 0;
    if (typeof T !== 'number' || typeof RH !== 'number') continue;
    out.push({ t: new Date(per.startTime), T, RH, W, D: per.windDirection || '' });
  }
  return out;
}
/** Add gridpoint series (gusts, heat index, sky, precip chance, 20-ft and transport wind, mixing height) to the hours. Old: mergeGrid. */
export function mergeGrid(hours, props = {}) {
  const gm = (n, conv) => seriesMap(props[n], conv), r1 = (v) => Math.round(v);
  const HI = gm('apparentTemperature', v => r1(cF(v))), SKY = gm('skyCover', r1), POP = gm('probabilityOfPrecipitation', r1);
  const GU = gm('windGust', v => r1(kmh(v))), W20 = gm('twentyFootWindSpeed', v => r1(kmh(v)));
  const TW = gm('transportWindSpeed', v => r1(kmh(v))), TWD = gm('transportWindDirection', degName), MIX = gm('mixingHeight', v => r1(v * 3.28084 / 100));
  for (const h of hours) {
    const k = h.t.toISOString().slice(0, 13);
    h.HI = HI.get(k) ?? null; h.SKY = SKY.get(k) ?? null; h.POP = POP.get(k) ?? null;
    h.GU = GU.get(k) ?? null; h.W20 = W20.get(k) ?? null; h.TW = TW.get(k) ?? null;
    h.TWD = TWD.get(k) ?? null; h.MIX = MIX.get(k) ?? null;
  }
  return hours;
}
/** Hourly observations (metric) to {t, T, RH, W}. Old: analyze lines 2870 to 2878. */
export function hoursFromObs(features = []) {
  const out = [];
  for (const f of features) {
    const p = f.properties || {};
    if (p.temperature?.value == null || p.relativeHumidity?.value == null) continue;
    out.push({ t: new Date(p.timestamp), T: cF(p.temperature.value), RH: p.relativeHumidity.value, W: p.windSpeed?.value != null ? kmh(p.windSpeed.value) : 0, G: p.windGust?.value != null ? kmh(p.windGust.value) : null, obs: true });
  }
  return out.sort((a, b) => a.t - b.t);
}

// ── critical windows, wind shifts, trend (old lines 3063 to 3115, 2829 to 2887) ──
/** Runs of consecutive hours where pred holds: [{start, end}] (end null when it runs to the last hour). Old: spansOf. */
export function spansOf(hs, pred) {
  const out = []; let cur = null;
  hs.forEach(h => { if (pred(h)) { if (cur) cur.last = h.t; else { cur = { start: h.t, end: null }; out.push(cur); } } else { if (cur) cur.end = h.t; cur = null; } });
  return out;
}
/** Wind direction changes of 60 degrees or more hour to hour; shifts within 2 hours merged. Old: shiftsOf. */
export function shiftsOf(hs) {
  const out = []; let prev = null;
  for (const h of hs) {
    const d = DIR[h.D]; if (d === undefined) continue;
    if (prev !== null) { let dd = Math.abs(d - prev.d); if (dd > 180) dd = 360 - dd; if (dd >= 60) out.push({ t: h.t, from: prev.dir, to: h.D }); }
    prev = { d, dir: h.D };
  }
  const m = [];
  for (const s of out) { const l = m[m.length - 1]; if (l && s.t - l.t <= 2 * 3600 * 1000) l.to = s.to; else m.push({ ...s }); }
  return m;
}
/** Verdict from daily worst scores: observed days then forecast days. Old: analyze lines 2880 to 2886. */
export function trendVerdict(obs = [], fc = []) {
  let verdict = 'INSUFFICIENT DATA', delta = 0;
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  if (obs.length && fc.length) delta = mean(fc) - mean(obs);
  else if (fc.length >= 2) delta = fc[fc.length - 1] - fc[0];
  if ((obs.length && fc.length) || fc.length >= 2) verdict = delta > 5 ? 'DETERIORATING' : delta < -5 ? 'IMPROVING' : 'HOLDING STEADY';
  return { verdict, delta };
}
/** Index of the forecast hour that holds now, or -1. */
export function nowIndex(hours, t = Date.now()) {
  if (!hours.length || t < hours[0].t - 3600000 || t > +hours[hours.length - 1].t + 3600000) return -1;
  let best = 0; hours.forEach((h, i) => { if (h.t <= t) best = i; });
  return best;
}
/** Worst hour (highest score) in the first n hours. */
export function worstHour(hours, K, DR, n = 24) {
  let w = null;
  for (const h of hours.slice(0, n)) { const s = scoreCalc(h.T, h.RH, h.W, h.GU ?? h.W, K, DR); if (!w || s > w.s) w = { s, h }; }
  return w;
}

/** What changed from one hour to the next, plain words. Items with log:true can go on the incident log. */
export function changes(prev, cur) {
  if (!prev || !cur) return [];
  const out = [];
  if (prev.posture.l !== cur.posture.l) out.push({ kind: 'posture', log: true, up: cur.posture.l > prev.posture.l, text: `Fire weather posture ${cur.posture.l > prev.posture.l ? 'up' : 'down'} from ${prev.posture.l} (${prev.posture.n}) to ${cur.posture.l} (${cur.posture.n}).` });
  if (cur.rf === 'met' && prev.rf !== 'met') out.push({ kind: 'redflag', log: true, up: true, text: `Local red flag check met (RH ${Math.round(cur.RH)}%, ${cur.rfWindSrc === '20-ft' ? '20-ft' : 'surface'} wind ${Math.round(cur.rfWind ?? cur.W)} mph). Not an NWS warning.` });
  else if (prev.rf === 'met' && cur.rf !== 'met') out.push({ kind: 'redflag-end', log: false, text: 'Local red flag check no longer met.' });
  else if (cur.rf === 'near' && !prev.rf) out.push({ kind: 'near', log: false, text: 'Approaching red flag thresholds.' });
  const d = (a, b, u, w) => { const x = Math.round(b - a); return x ? `${w} ${x > 0 ? 'up' : 'down'} ${Math.abs(x)}${u}` : ''; };
  const bits = [d(prev.score, cur.score, '', 'Severity score'), d(prev.RH, cur.RH, '%', 'RH'), d(prev.W, cur.W, ' mph', 'Wind'), d(prev.T, cur.T, ' °F', 'Temperature')].filter(Boolean);
  out.push({ kind: 'numbers', log: false, text: bits.length ? `${bits.join('; ')}.` : 'No change in score, RH, wind or temperature.' });
  return out;
}

// ── KBDI (old lines 1537 to 1563, 3284 to 3295) ─────────────────────────
/** County mean, max and min from KBDI attributes, scanning field names (TFS has renamed them). */
export function kbdiFromAttrs(a) {
  if (!a) return null;
  const pick = (ws) => { for (const [k, v] of Object.entries(a)) { const kl = k.toLowerCase(); if (kl.includes('kbdi') && ws.some(w => kl.includes(w)) && typeof v === 'number' && v >= 0 && v <= 800) return Math.round(v); } return null; };
  const mean = pick(['mean', 'avg']);
  if (mean == null) return null;
  const nameKey = Object.keys(a).find(k => k.toLowerCase() === 'name') || Object.keys(a).find(k => /name/i.test(k));
  const dt = a.DATE ?? a.Date ?? a.date ?? null;
  return { name: nameKey ? String(a[nameKey]) : '', mean, max: pick(['max']), min: pick(['min']), date: typeof dt === 'number' ? new Date(dt).toISOString().slice(0, 10) : dt };
}
/** A county's line from the TFS KBDI text table: mean, max, min. */
export function kbdiFromTable(text, name) {
  // The daily file is CSV: County,Min,Max,Average,Change (Change signed, e.g. +2).
  if (/^\s*county\s*,\s*min\s*,/im.test(String(text || ''))) {
    const k = kbdiForCounty(text, name);
    return k ? { name: k.county, mean: k.avg, max: k.max, min: k.min, change: k.change } : null;
  }
  const line = String(text || '').split(/\r?\n/).find(l => l.trim().toUpperCase().startsWith(String(name).toUpperCase()));
  if (!line) return null;
  const v = (line.match(/\d+/g) || []).map(Number).filter(x => x >= 0 && x <= 800);
  if (!v.length) return null;
  return { name, mean: v[0], max: v[1] ?? null, min: v[2] ?? null };
}

// ── active fires (NIFC WFIGS, old lines 3207 to 3266) ───────────────────
/** Fuzzy field picker: exact (any case) first, then contains. Old: getF. */
export function getF(a, cands) {
  for (const c of cands) for (const k of Object.keys(a)) if (k.toLowerCase() === c) return a[k];
  for (const c of cands) for (const k of Object.keys(a)) if (k.toLowerCase().includes(c)) return a[k];
  return null;
}
/** One WFIGS feature to a fire record, or null when it is not a wildfire. */
export function fireOf(f) {
  const a = f.attributes || f.properties || {};
  const g = f.geometry || {};
  const lon = Number.isFinite(g.x) ? g.x : Array.isArray(g.coordinates) ? g.coordinates[0] : Number(getF(a, ['initiallongitude', 'poolongitude']));
  const lat = Number.isFinite(g.y) ? g.y : Array.isArray(g.coordinates) ? g.coordinates[1] : Number(getF(a, ['initiallatitude', 'poolatitude']));
  const type = String(getF(a, ['incidenttypecategory']) || 'WF');
  if (!(type === 'WF' || type === '')) return null;
  return {
    id: String(getF(a, ['uniquefireidentifier', 'irwinid', 'objectid']) ?? ''),
    name: String(getF(a, ['incidentname']) || '(unnamed)'),
    state: String(getF(a, ['poostate']) || ''),
    county: String(getF(a, ['poocounty']) || ''),
    acres: Number(getF(a, ['dailyacres', 'calculatedacres', 'incidentsize', 'gisacres'])) || 0,
    pct: getF(a, ['percentcontained']),
    disc: getF(a, ['firediscoverydatetime']),
    gacc: String(getF(a, ['gacc', 'pooprotectinggacc', 'dispatchcenterid']) || ''),
    lat: Number.isFinite(lat) ? lat : null, lon: Number.isFinite(lon) ? lon : null,
  };
}
export const SACC_STATES = ['US-TX', 'US-OK', 'US-AR', 'US-LA', 'US-MS', 'US-AL', 'US-GA', 'US-FL', 'US-TN', 'US-NC', 'US-SC', 'US-VA', 'US-KY', 'US-PR', 'US-VI'];
/** Fires in a scope: 'county' (one county), 'area' (a set of county names), 'tx', 'south', 'all'. */
export function firesIn(fires, scope, { county = '', area = [] } = {}) {
  const tx = fires.filter(f => f.state === 'US-TX');
  if (scope === 'county') return tx.filter(f => f.county.toUpperCase() === county.toUpperCase());
  if (scope === 'area') { const s = new Set([county, ...area].map(c => c.toUpperCase())); return tx.filter(f => s.has(f.county.toUpperCase())); }
  if (scope === 'tx') return tx;
  if (scope === 'south') return fires.filter(f => f.gacc.toUpperCase().includes('SA') || SACC_STATES.includes(f.state));
  return fires;
}
/**
 * The fire list as HTML, largest first. Every feed value is escaped: the old
 * app inserted names and counties raw (old line 3242), an injection risk.
 */
export function fireListHTML(list, limit = 25) {
  if (!list.length) return '<p class="hint">No current reported wildfires in this scope.</p>';
  const rows = [...list].sort((a, b) => b.acres - a.acres).slice(0, limit).map(f => {
    const d = f.disc ? new Date(f.disc) : null, ds = d && !isNaN(d) ? d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '';
    const loc = `${f.county ? `${f.county}, ` : ''}${f.state.replace('US-', '')}`;
    return `<tr${f.lat != null ? ` data-fire="${esc(f.id)}"` : ''}><td>${esc(f.name)}</td><td>${esc(loc)}</td><td class="num">${f.acres ? esc(f.acres.toLocaleString('en-US')) : '?'}</td><td class="num">${f.pct != null && f.pct !== '' ? `${esc(f.pct)}%` : ''}</td><td>${esc(ds)}</td></tr>`;
  }).join('');
  return `<div class="wfscroll"><table class="wftab"><tr><th>Fire</th><th>Where</th><th class="num">Acres</th><th class="num">Contained</th><th>Found</th></tr>${rows}</table></div><p class="hint">${list.length} in this scope${list.length > limit ? `, largest ${limit} shown` : ''}. Source: NIFC WFIGS open data.</p>`;
}

// ── exposure (not a spread prediction) ─────────────────────────────────
const MI_LAT = 69.0;
/** A circle of radius miles as a GeoJSON polygon. */
export function circlePoly(lat, lon, miles, n = 72) {
  const kx = MI_LAT * Math.cos(lat * Math.PI / 180), ring = [];
  for (let i = 0; i <= n; i++) { const a = (i % n) / n * 2 * Math.PI; ring.push([+(lon + miles * Math.sin(a) / kx).toFixed(6), +(lat + miles * Math.cos(a) / MI_LAT).toFixed(6)]); }
  return { type: 'Polygon', coordinates: [ring] };
}
export const EXPOSURE_BANDS = [0, 1, 3, 5];
/**
 * What is inside an area and near it. `geom` is a GeoJSON Polygon. Facilities
 * (register records) are put in the first band they fall in: inside, within
 * 1, 3 or 5 miles of the edge. Structures are counted inside only, by use,
 * with their total improvement value. Exposure only: it says nothing about
 * where a fire will go.
 */
/**
 * Any GeoJSON area as a Polygon or MultiPolygon geometry: a Polygon, MultiPolygon,
 * Feature, or FeatureCollection (its polygons are combined). Rings are closed if open.
 * Returns null when there is no usable polygon (points and lines are ignored).
 */
export function areaGeometry(input) {
  const polys = [];
  const ok = (r) => Array.isArray(r) && r.length >= 3 && r.every(c => Array.isArray(c) && Number.isFinite(+c[0]) && Number.isFinite(+c[1]));
  const close = (r) => { const q = r.map(c => [+c[0], +c[1]]); const a = q[0], b = q[q.length - 1]; if (a[0] !== b[0] || a[1] !== b[1]) q.push([a[0], a[1]]); return q; };
  const addPoly = (rs) => { if (Array.isArray(rs) && ok(rs[0])) polys.push(rs.filter(ok).map(close)); };
  const walk = (g) => {
    if (!g || typeof g !== 'object') return;
    if (g.type === 'FeatureCollection') (g.features || []).forEach(walk);
    else if (g.type === 'Feature') walk(g.geometry);
    else if (g.type === 'GeometryCollection') (g.geometries || []).forEach(walk);
    else if (g.type === 'Polygon') addPoly(g.coordinates);
    else if (g.type === 'MultiPolygon') (g.coordinates || []).forEach(addPoly);
  };
  walk(input);
  if (!polys.length) return null;
  return polys.length === 1 ? { type: 'Polygon', coordinates: polys[0] } : { type: 'MultiPolygon', coordinates: polys };
}
const polysOf = (g) => g.type === 'Polygon' ? [g.coordinates] : g.coordinates;

/**
 * Exposure for any GeoJSON area (see areaGeometry): facilities inside and within
 * 1, 3 and 5 miles, and structures inside (holes excluded, each counted once).
 * Throws if the input holds no polygon.
 */
export function exposure(area, { facilities = [], criticalOnly = true, structures = null } = {}) {
  const geom = areaGeometry(area);
  if (!geom) throw new Error('The area has no polygon to check.');
  const bands = EXPOSURE_BANDS.map(mi => ({ mi, items: [] }));
  for (const f of facilities) {
    if (criticalOnly && !f.critical) continue;
    if (!Number.isFinite(+f.lat) || !Number.isFinite(+f.lon)) continue;
    const d = distMiles(geom, +f.lat, +f.lon);
    const b = bands.find(x => d <= x.mi);
    if (b) b.items.push({ f, mi: d });
  }
  for (const b of bands) b.items.sort((x, y) => x.mi - y.mi || String(x.f.name).localeCompare(String(y.f.name)));
  let st = null;
  if (structures) {
    const idx = structures.cells ? structures : makeIndex(structures);
    const seen = new Set();
    for (const p of polysOf(geom)) {
      const holes = p.slice(1).map(h => new Set(within(idx, h)));
      for (const s of within(idx, p[0])) if (!holes.some(h => h.has(s))) seen.add(s);
    }
    const byUse = {}; let value = 0;
    for (const s of seen) { const u = s.use || 'other'; byUse[u] = (byUse[u] || 0) + 1; value += +s.value || 0; }
    st = { count: seen.size, byUse, value };
  }
  return { bands, structures: st, geom };
}
/** Compass name or degrees to degrees the wind blows from, or null. */
export function windFromDeg(d) {
  if (Number.isFinite(d)) return ((d % 360) + 360) % 360;
  const k = String(d ?? '').trim().toUpperCase();
  return k in DIR ? DIR[k] : null;
}
/** NWS forecast wind is at 10 m (33 ft); fire models want 20 ft. Standard ratio 1.15. */
export const WIND_10M_TO_20FT = 1 / 1.15;
export const NO_SPREAD_NOTE = 'Exposure counts what is inside the area. Use Fire spread below to make the area a spread estimate; it is a planning estimate, not a prediction.';
