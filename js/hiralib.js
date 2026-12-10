// Hazard analysis (HIRA): hazards a Texas county hazard mitigation plan
// lists, scored for probability, impacts and readiness, with the relative
// risk worked out the same way every time, and the county's own incident
// counts by hazard and year. Pure functions; the page keeps the records.

/** Score fields, all 0 to 3. Impacts: 3 = worst. Readiness: 3 = least ready. */
export const FIELDS = [
  { k: 'prob', label: 'Probability', group: 'prob', hint: '0 none, 1 low, 2 moderate, 3 high (expected in most years)' },
  { k: 'human', label: 'Human impact', group: 'impact', hint: 'Deaths and injuries' },
  { k: 'property', label: 'Property impact', group: 'impact', hint: 'Physical losses and damage' },
  { k: 'ops', label: 'Operations impact', group: 'impact', hint: 'Interruption of county services' },
  { k: 'prep', label: 'Preparedness', group: 'ready', hint: 'Plans, training, exercises (3 = least ready)' },
  { k: 'internal', label: 'Internal response', group: 'ready', hint: 'Time, staff and supplies on hand (3 = least ready)' },
  { k: 'external', label: 'External support', group: 'ready', hint: 'Mutual aid, state and vendor help (3 = least available)' },
];
export const SCORE_KEYS = FIELDS.map(f => f.k);
export const SEVERITY_KEYS = SCORE_KEYS.filter(k => k !== 'prob');

// Hazards a Texas county HMP lists. types: Incident Log types counted for it.
// pack: template pack on Plays & Boards. scenario: an exercise to practice it.
export const HAZARDS = [
  { id: 'flood', label: 'Flood', types: ['Flood'], pack: 'flood', scenario: 'Flash flood overnight: low-water crossings, a stranded motorist and a neighborhood evacuation.' },
  { id: 'tornado', label: 'Tornado', types: ['Tornado'], pack: 'tornado', scenario: 'EF2 tornado through a town at dusk: search, debris on main roads and a shelter for displaced families.' },
  { id: 'wind', label: 'Severe wind (thunderstorm)', types: ['Severe weather'], pack: 'tornado', scenario: 'Derecho with countywide power outages, trees on roads and a cooling center.' },
  { id: 'hail', label: 'Hail', types: [], pack: 'tornado', scenario: 'Large hail on a school day: roof damage, vehicle damage and damage assessment.' },
  { id: 'lightning', label: 'Lightning', types: [], pack: '', scenario: 'Lightning strike at an outdoor event: injuries, stopping the event and moving the crowd.' },
  { id: 'hurricane', label: 'Hurricane and tropical storm (inland)', types: ['Hurricane / tropical'], pack: 'hurricane', scenario: 'Coastal evacuees arriving on I-20 and I-45: shelters, fuel and traffic.' },
  { id: 'winter', label: 'Winter storm and extreme cold', types: ['Winter storm'], pack: 'winter', scenario: 'Ice storm with rolling power outages: warming centers, water system pressure and closed roads.' },
  { id: 'heat', label: 'Extreme heat', types: [], pack: '', scenario: 'Heat wave with a power emergency: cooling centers and checks on people who live alone.' },
  { id: 'drought', label: 'Drought', types: [], pack: '', scenario: 'Drought stage 3: water restrictions, a burn ban and a public water system short of supply.' },
  { id: 'wildfire', label: 'Wildfire', types: ['Wildland fire'], pack: 'wildfire', scenario: 'Grass fire on a red flag day moving toward homes: evacuation and Texas A&M Forest Service support.' },
  { id: 'soils', label: 'Expansive soils', types: [], pack: '', scenario: 'Water main breaks and road damage after a dry spell: public works priorities and notices.' },
  { id: 'earthquake', label: 'Earthquake (low)', types: ['Earthquake'], pack: '', scenario: 'Small induced earthquake: bridge and dam inspections and public information.' },
  { id: 'dam', label: 'Dam and levee failure', types: [], pack: 'flood', scenario: 'Dam owner reports seepage on a high hazard dam: notification, evacuation area and road closures.' },
  { id: 'hazmat', label: 'Hazardous materials and pipeline', types: ['Hazmat'], pack: 'hazmat', scenario: 'Tanker rollover on the interstate with a chlorine release: shelter in place and a plume.' },
  { id: 'pandemic', label: 'Pandemic and infectious disease', types: [], pack: 'coop', scenario: 'Staff absences of 30 percent for four weeks: continuity of essential functions.' },
  { id: 'cyber', label: 'Cyber attack', types: [], pack: 'coop', scenario: 'Ransomware locks county systems: 911 backup, payroll and paper workarounds.' },
  { id: 'terrorism', label: 'Terrorism and active threat', types: [], pack: 'unrest', scenario: 'Active threat at a large public gathering: unified command and family reunification.' },
];

const N = (v) => (v === '' || v == null || !Number.isFinite(+v) ? null : Math.max(0, Math.min(3, Math.round(+v))));

/** A blank hazard row from the list (or a new one the county adds). */
export function blankRow(h) {
  return { id: h.id, label: h.label, types: [...(h.types || [])], pack: h.pack || '', scenario: h.scenario || '', custom: !!h.custom,
    prob: null, human: null, property: null, ops: null, prep: null, internal: null, external: null, notes: '', rescore: false, rescoreNote: '' };
}
export const defaultRows = () => HAZARDS.map(blankRow);

/** True when every score is filled in. */
export const scored = (r) => SCORE_KEYS.every(k => N(r[k]) != null);

/** Severity sum (0 to 18) and relative risk in percent (0 to 100), or null when not fully scored. */
export function riskOf(r) {
  if (!scored(r)) return { severity: null, risk: null };
  const severity = SEVERITY_KEYS.reduce((s, k) => s + N(r[k]), 0);
  const risk = Math.round((N(r.prob) / 3) * (severity / 18) * 1000) / 10;
  return { severity, risk };
}

/** Color band for the risk, for display only. */
export function band(risk) {
  if (risk == null) return { k: 'none', label: 'Not scored', color: '#6b7a8c' };
  if (risk >= 40) return { k: 'high', label: 'High', color: '#ff3b5c' };
  if (risk >= 20) return { k: 'mod', label: 'Moderate', color: '#ff9f1c' };
  if (risk > 0) return { k: 'low', label: 'Low', color: '#ffd23f' };
  return { k: 'min', label: 'Minimal', color: '#2ee6a6' };
}

/** Rows ranked by relative risk, highest first; unscored rows last, in list order. */
export function ranked(rows) {
  return rows.map((r, i) => ({ r, i, ...riskOf(r) }))
    .sort((a, b) => (b.risk ?? -1) - (a.risk ?? -1) || a.i - b.i)
    .map((x, n) => ({ ...x, rank: x.risk == null ? null : n + 1 }));
}

/** Local incidents counted by hazard and year: { hazardId: { 2025: 2, ... } }. Exercises left out unless asked. */
export function incidentCounts(incidents, rows, { exercise = false } = {}) {
  const out = Object.fromEntries(rows.map(r => [r.id, {}]));
  for (const inc of incidents) {
    if (inc.deletedAt || (!exercise && inc.exercise)) continue;
    const y = new Date(inc.startedAt || inc.createdAt).getFullYear();
    if (!Number.isFinite(y)) continue;
    for (const r of rows) if ((r.types || []).includes(inc.type)) out[r.id][y] = (out[r.id][y] || 0) + 1;
  }
  return out;
}
/** Years that have any count, newest first. */
export const countYears = (counts) => [...new Set(Object.values(counts).flatMap(c => Object.keys(c)))].map(Number).sort((a, b) => b - a);
export const totalOf = (c) => Object.values(c || {}).reduce((s, n) => s + n, 0);

/** Problems with a score entry. */
export function scoreProblem(v) {
  if (v === '' || v == null) return '';
  const n = +v;
  return Number.isInteger(n) && n >= 0 && n <= 3 ? '' : 'Scores are whole numbers from 0 to 3.';
}

/** A new assessment, carrying the rows (and scores) forward from an earlier one, or starting from the list. */
export function newAssessment({ year, title, from } = {}) {
  const rows = from ? from.rows.map(r => ({ ...r, rescore: false, rescoreNote: '' })) : defaultRows();
  return { title: title || `Hazard analysis ${year}`, year, rows, adoptedOn: '', method: 'adapted-kaiser' };
}

export function csv(rows) { return rows.map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n'); }

/** The CSV table for one assessment. */
export function assessmentRows(a, counts) {
  const years = countYears(counts).slice(0, 5);
  const head = ['Rank', 'Hazard', ...FIELDS.map(f => f.label), 'Severity (0-18)', 'Relative risk (%)', 'Band', ...years.map(y => `Incidents ${y}`), 'Incidents, all years', 'Flagged for rescoring', 'Rescoring note', 'Notes'];
  const out = [head];
  for (const x of ranked(a.rows)) {
    const r = x.r, c = counts[r.id] || {};
    out.push([x.rank ?? '', r.label, ...SCORE_KEYS.map(k => N(r[k]) ?? ''), x.severity ?? '', x.risk ?? '', band(x.risk).label, ...years.map(y => c[y] || 0), totalOf(c), r.rescore ? 'yes' : '', r.rescoreNote, r.notes]);
  }
  return out;
}
