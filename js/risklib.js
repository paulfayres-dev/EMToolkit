// Risk management: pure rules for risk.html (no DOM, no storage).
// The cycle follows ISO 31000:2018: identify and profile hazards (FEMA
// 44 CFR 201.6 profile items), analyze risk as likelihood x consequence
// (consequence from exposure and vulnerability), evaluate against
// tolerability regions with ALARP (UK HSE R2P2, Edwards v National Coal
// Board 1949), treat with the hierarchy of controls (NIOSH, ISO 45001) and
// the 5 E's of community risk reduction (NFPA 1300, Vision 20/20), then
// learn from investigations, inspections and after-action findings.
// The scores rank risks and support decisions. They are not forecasts.
import { HAZARDS as HIRA_HAZARDS, incidentCounts, totalOf } from './hiralib.js';

export { incidentCounts, totalOf };

// ── 1. Hazard inventory ─────────────────────────────────────────────────

export const CATEGORIES = { natural: 'Natural', technological: 'Technological', human: 'Human-caused', operational: 'Operational', financial: 'Financial' };
const HIRA_CAT = { dam: 'technological', hazmat: 'technological', cyber: 'technological', terrorism: 'human' };

/** Agency profiles: vocabulary and a starting list only. The method is the same for all. */
export const PROFILES = {
  em: {
    label: 'Emergency management', place: 'jurisdiction',
    impacts: ['life', 'injury', 'property', 'financial', 'continuity', 'lifelines', 'environment', 'trust'],
    hazards: HIRA_HAZARDS.map(h => ({ key: h.id, label: h.label, types: [...h.types], category: HIRA_CAT[h.id] || 'natural' })),
  },
  fire: {
    label: 'Fire department or fire marshal', place: 'response area',
    impacts: ['life', 'injury', 'property', 'financial', 'continuity', 'environment', 'trust'],
    hazards: [
      { key: 'fd-res12', label: 'Residential structure fire (one- and two-family)', category: 'technological', types: [] },
      { key: 'fd-resmf', label: 'Residential structure fire (multifamily)', category: 'technological', types: [] },
      { key: 'fd-cook', label: 'Cooking fires', category: 'technological', types: [] },
      { key: 'fd-heat', label: 'Heating equipment fires', category: 'technological', types: [] },
      { key: 'fd-elec', label: 'Electrical distribution and appliance fires', category: 'technological', types: [] },
      { key: 'fd-smoke', label: 'Smoking-material fires', category: 'human', types: [] },
      { key: 'fd-arson', label: 'Arson and incendiary fires', category: 'human', types: [] },
      { key: 'fd-comm', label: 'Commercial and industrial structure fire', category: 'technological', types: [] },
      { key: 'fd-wui', label: 'Wildland-urban interface fire', category: 'natural', types: ['Wildland fire'] },
      { key: 'fd-hazmat', label: 'Hazardous materials release', category: 'technological', types: ['Hazmat'] },
      { key: 'fd-ems-ca', label: 'EMS: cardiac arrest', category: 'operational', types: [] },
      { key: 'fd-ems-fall', label: 'EMS: falls among older adults', category: 'operational', types: [] },
      { key: 'fd-ems-mvc', label: 'EMS: motor vehicle crashes with injuries', category: 'operational', types: [] },
      { key: 'fd-th-care', label: 'Target hazard: nursing homes and assisted living', category: 'technological', types: [] },
      { key: 'fd-th-occ', label: 'Target hazard: high-occupancy buildings (assembly, schools)', category: 'technological', types: [] },
      { key: 'fd-ff', label: 'Firefighter injury and line-of-duty death', category: 'operational', types: [] },
    ],
  },
  le: {
    label: 'Law enforcement', place: 'jurisdiction',
    impacts: ['life', 'injury', 'property', 'financial', 'continuity', 'trust'],
    hazards: [
      { key: 'le-crash', label: 'Traffic crashes (fatal and injury)', category: 'operational', types: [] },
      { key: 'le-violent', label: 'Violent crime', category: 'human', types: [] },
      { key: 'le-property', label: 'Property crime', category: 'human', types: [] },
      { key: 'le-active', label: 'Active threat', category: 'human', types: [] },
      { key: 'le-unrest', label: 'Civil unrest', category: 'human', types: [] },
      { key: 'le-officer', label: 'Officer safety (assaults and injuries)', category: 'operational', types: [] },
      { key: 'le-liability', label: 'Liability (use of force, pursuits, custody)', category: 'financial', types: [] },
      { key: 'le-cyber', label: 'Cyber attack on agency systems', category: 'technological', types: [] },
    ],
  },
  business: {
    label: 'Business, insurer or broker', place: 'organization',
    impacts: ['life', 'injury', 'property', 'financial', 'continuity', 'environment', 'trust'],
    hazards: [
      { key: 'bz-property', label: 'Property damage (fire, wind, water)', category: 'natural', types: [] },
      { key: 'bz-bi', label: 'Business interruption', category: 'operational', types: [] },
      { key: 'bz-cyber', label: 'Cyber incident and data breach', category: 'technological', types: [] },
      { key: 'bz-supply', label: 'Supply chain disruption', category: 'operational', types: [] },
      { key: 'bz-liab', label: 'General and professional liability', category: 'financial', types: [] },
      { key: 'bz-work', label: 'Workforce (injury, illness, loss of key people)', category: 'operational', types: [] },
      { key: 'bz-reg', label: 'Regulatory and compliance', category: 'financial', types: [] },
      { key: 'bz-market', label: 'Financial market (interest rate, credit, liquidity)', category: 'financial', types: [] },
      { key: 'bz-accum', label: 'Catastrophe accumulation across a portfolio', category: 'financial', types: [] },
    ],
  },
};

/** A new risk record for a hazard from a profile list (or one the agency adds). */
export function blankRisk(h = {}) {
  return {
    key: h.key || '', label: h.label || '', category: h.category || 'natural', types: [...(h.types || [])], custom: !!h.custom, origin: h.origin || 'profile',
    profile: { location: '', extent: '', previous: '', previousSource: '', probability: '' },
    freq: { value: null, source: '', basis: '' }, nri: null,
    causes: '', effects: '', exposure: '', vulnerability: '', counts: { people: null, structures: null, facilities: null },
    L: null, cons: {}, money: { lossPerEvent: null, rpLoss: null, rp: null, basis: '' }, capability: '',
    strategy: '', strategyReason: '', resL: null, resC: null, alarp: null,
    review: { next: '', flag: false, reason: '' }, carried: null,
  };
}

// ── 2. Analysis ─────────────────────────────────────────────────────────

/** Likelihood levels with their stated bands (annual frequency). */
export const LIKELIHOOD = [
  { n: 1, label: 'Rare', band: 'Rarer than once in 100 years (under 0.01 a year)' },
  { n: 2, label: 'Unlikely', band: 'Once in 10 to 100 years (0.01 to 0.1 a year)' },
  { n: 3, label: 'Possible', band: 'Once in 3 to 10 years (0.1 to 0.33 a year)' },
  { n: 4, label: 'Likely', band: 'Once in 1 to 3 years (0.33 to 1 a year)' },
  { n: 5, label: 'Almost certain', band: 'More than once a year (over 1 a year)' },
];

/** The likelihood level an annual frequency falls in, or null with no usable frequency. The person decides. */
export function suggestLikelihood(perYear) {
  if (perYear === '' || perYear == null) return null;
  const f = +perYear;
  if (!Number.isFinite(f) || f <= 0) return null;
  if (f > 1) return 5;
  if (f >= 1 / 3) return 4;
  if (f >= 0.1) return 3;
  if (f >= 0.01) return 2;
  return 1;
}

/** Consequence types, each with a written 1 to 5 scale. Agencies turn types on or off. */
export const IMPACTS = [
  { k: 'life', label: 'Life safety', scale: ['No deaths expected', 'One death possible', '2 to 9 deaths', '10 to 49 deaths', '50 or more deaths'] },
  { k: 'injury', label: 'Injuries and illness', scale: ['None, or first aid only', 'Fewer than 10 needing treatment', '10 to 49, or a local mass casualty incident', '50 to 499, hospitals strained', '500 or more, hospitals overwhelmed'] },
  { k: 'property', label: 'Property', scale: ['Minor damage to a few structures or assets', 'Damage to under 1 percent of structures or assets', '1 to 5 percent damaged, some destroyed', '5 to 25 percent damaged or destroyed', 'More than 25 percent damaged or destroyed'] },
  { k: 'financial', label: 'Financial (direct cost, lost revenue, business interruption)', scale: ['Under 0.1 percent of the annual budget or revenue', '0.1 to 1 percent', '1 to 5 percent', '5 to 20 percent', 'More than 20 percent, or solvency at stake'] },
  { k: 'continuity', label: 'Continuity of operations', scale: ['No interruption of essential functions', 'Essential functions interrupted under 12 hours', '12 hours to 3 days', '3 to 14 days', 'More than 14 days, or a facility lost'] },
  { k: 'lifelines', label: 'Community lifelines', scale: ['No lifeline disrupted', 'One lifeline degraded for hours', 'One or two lifelines disrupted up to 3 days', 'Several lifelines disrupted for days', 'Several lifelines down for more than a week'] },
  { k: 'environment', label: 'Environment', scale: ['Negligible', 'Minor, local and short-term', 'Moderate, contained, cleanup over months', 'Major, widespread, recovery over years', 'Severe, lasting or irreversible'] },
  { k: 'trust', label: 'Public trust and reputation', scale: ['No notice', 'Local complaints', 'Local media coverage, short loss of confidence', 'Sustained regional or state coverage, a formal inquiry', 'National coverage, loss of office, license or contracts, litigation'] },
];
export const IMPACT_KEYS = IMPACTS.map(i => i.k);
/** FEMA's eight community lifelines, for the exposure notes. */
export const LIFELINES = ['Safety and security', 'Food, hydration, shelter', 'Health and medical', 'Energy', 'Communications', 'Transportation', 'Hazardous materials', 'Water systems'];

const lvl = (v) => (v === '' || v == null || !Number.isFinite(+v) ? null : Math.max(1, Math.min(5, Math.round(+v))));
export const level = lvl;

/** Impact types turned on, from the settings (all profile impacts on when not set). */
export function enabledImpacts(settings = {}) {
  const on = settings.impacts;
  if (on && typeof on === 'object') return IMPACT_KEYS.filter(k => on[k]);
  return [...(PROFILES[settings.profile]?.impacts || IMPACT_KEYS)];
}

/** Overall consequence = the worst enabled impact type (not the average), and which types set it. */
export function overallConsequence(cons = {}, enabled = IMPACT_KEYS) {
  let c = null, keys = [];
  for (const k of enabled) {
    const v = lvl(cons[k]);
    if (v == null) continue;
    if (c == null || v > c) { c = v; keys = [k]; } else if (v === c) keys.push(k);
  }
  return { c, keys };
}

/** L x C, 1 to 25, or null when either is missing. */
export function score(L, C) { const l = lvl(L), c = lvl(C); return l == null || c == null ? null : l * c; }

/** Expected annual loss = annual frequency x loss per event. An estimate; null without both. */
export function expectedAnnualLoss(perYear, lossPerEvent) {
  const f = +perYear, l = +lossPerEvent;
  if (perYear === '' || perYear == null || lossPerEvent === '' || lossPerEvent == null || !Number.isFinite(f) || !Number.isFinite(l) || f < 0 || l < 0) return null;
  return Math.round(f * l);
}
/** Chance of at least one 1-in-T-year event within n years. */
export function chanceWithin(T, n) { if (!(T >= 1) || !(n > 0)) return null; return 1 - (1 - 1 / T) ** n; }

// ── 3. Evaluation and ALARP ─────────────────────────────────────────────

export const DEFAULT_THRESHOLDS = { intolerable: 15, acceptable: 5 };
export const REGIONS = {
  intolerable: { k: 'intolerable', label: 'Intolerable', short: 'Intol.', color: '#ff3b5c', action: 'Must be reduced whatever the cost, or the activity stopped or avoided.' },
  alarp: { k: 'alarp', label: 'Tolerable if ALARP', short: 'ALARP', color: '#ff9f1c', action: 'Reduce until further reduction would cost grossly more than the risk it removes.' },
  acceptable: { k: 'acceptable', label: 'Broadly acceptable', short: 'Accept.', color: '#3ddc97', action: 'Monitor and keep the controls in place.' },
};

/** Thresholds checked: whole scores, 2 to 25, broadly acceptable below intolerable. */
export function thresholds(t = {}) {
  const i = Math.round(+t.intolerable), a = Math.round(+t.acceptable);
  if (!Number.isFinite(i) || !Number.isFinite(a) || i < 2 || i > 25 || a < 2 || a > 25 || a >= i) return { ...DEFAULT_THRESHOLDS };
  return { intolerable: i, acceptable: a };
}
export function thresholdProblem(t = {}) {
  const i = +t.intolerable, a = +t.acceptable;
  if (![i, a].every(n => Number.isInteger(n) && n >= 2 && n <= 25)) return 'Thresholds are whole scores from 2 to 25.';
  if (a >= i) return 'The broadly acceptable limit must be below the intolerable score.';
  return '';
}

/** The region a score falls in, or null with no score. */
export function region(s, t = DEFAULT_THRESHOLDS) {
  if (s == null) return null;
  const th = thresholds(t);
  if (s >= th.intolerable) return REGIONS.intolerable;
  if (s >= th.acceptable) return REGIONS.alarp;
  return REGIONS.acceptable;
}

/** Inherent (before the controls in place) and residual (after) figures for a risk. */
export function riskFigures(r, settings = {}) {
  const en = enabledImpacts(settings), th = thresholds(settings.th);
  const oc = overallConsequence(r.cons, en), L = lvl(r.L);
  const inh = score(L, oc.c);
  const rl = lvl(r.resL), rc = lvl(r.resC), resSet = rl != null && rc != null;
  const res = resSet ? rl * rc : null;
  const cur = resSet ? res : inh;
  return {
    L, C: oc.c, cKeys: oc.keys, inherent: inh, inhRegion: region(inh, th),
    resL: rl, resC: rc, residual: res, resRegion: region(res, th), resSet,
    current: cur, region: region(cur, th), change: resSet && inh != null ? inh - res : null,
    suggestedL: suggestLikelihood(r.freq?.value), eal: expectedAnnualLoss(r.freq?.value, r.money?.lossPerEvent),
  };
}

export const DECISIONS = { '': 'Not decided', adopt: 'Adopt', reject: 'Reject (grossly disproportionate)' };

/** Problems with a control as entered. A rejected control needs a written gross-disproportion justification. */
export function controlProblems(c = {}) {
  const out = [];
  if (!String(c.text || '').trim()) out.push('Describe the control.');
  if ((c.decision === 'reject' || c.status === 'rejected') && !String(c.justification || '').trim()) out.push('Rejecting a control needs a written justification: why its cost (money, time, trouble) is grossly disproportionate to the risk reduction it buys.');
  if (c.status === 'rejected' && c.decision === 'adopt') out.push('A rejected control cannot also be adopted.');
  if (c.level && !HIERARCHY.some(h => h.k === c.level)) out.push('Pick a level on the hierarchy of controls.');
  return out;
}

/** What stands in the way of demonstrating ALARP for a risk, given its controls. Empty means it can be demonstrated. */
export function alarpProblems(r, controls = [], settings = {}) {
  const f = riskFigures(r, settings), out = [];
  if (f.current == null) out.push('Score the risk first (likelihood and at least one consequence).');
  if (f.region?.k === 'intolerable') out.push(f.resSet ? 'The residual risk is still intolerable: it must be reduced, or the activity stopped or avoided.' : 'The risk is intolerable and no residual risk is set: reduce it and set the residual risk.');
  const mine = controls.filter(c => c.riskId === r.id && !c.deletedAt);
  if (!mine.length) out.push('No candidate controls recorded. List what was considered, including the ones you reject.');
  const open = mine.filter(c => !c.decision);
  if (open.length) out.push(`${open.length} candidate control${open.length === 1 ? ' is' : 's are'} not decided (adopt, or reject with a justification).`);
  const bad = mine.filter(c => (c.decision === 'reject' || c.status === 'rejected') && !String(c.justification || '').trim());
  if (bad.length) out.push(`${bad.length} rejected control${bad.length === 1 ? ' has' : 's have'} no gross-disproportion justification.`);
  return out;
}

export const ALARP_STATUS = { na: 'Not applicable (broadly acceptable)', demonstrated: 'ALARP demonstrated', not: 'ALARP not demonstrated', unscored: 'Not scored' };
/** ALARP status: 'na', 'demonstrated' (recorded and still holds), 'not', or 'unscored'. */
export function alarpStatus(r, controls = [], settings = {}) {
  const f = riskFigures(r, settings);
  if (f.current == null) return { k: 'unscored', label: ALARP_STATUS.unscored, problems: [] };
  if (f.region.k === 'acceptable') return { k: 'na', label: ALARP_STATUS.na, problems: [] };
  const problems = alarpProblems(r, controls, settings);
  if (r.alarp?.at && !problems.length) return { k: 'demonstrated', label: ALARP_STATUS.demonstrated, problems, by: r.alarp.by, at: r.alarp.at };
  return { k: 'not', label: ALARP_STATUS.not, problems, lapsed: !!r.alarp?.at };
}

/** The record for "ALARP demonstrated", or an error. The name is typed, not verified. */
export function demonstrateAlarp(r, controls, settings, { by, at = new Date().toISOString() } = {}) {
  const name = String(by || '').trim();
  if (!name) return { ok: false, problems: ['Type your name in "You are" first.'] };
  const f = riskFigures(r, settings);
  if (f.region?.k === 'acceptable') return { ok: false, problems: ['The risk is broadly acceptable: ALARP does not apply. Monitor and keep the controls in place.'] };
  const problems = alarpProblems(r, controls, settings);
  if (problems.length) return { ok: false, problems };
  return { ok: true, alarp: { by: name, at, typed: true, score: f.current } };
}

// ── 4. Treatment ────────────────────────────────────────────────────────

export const STRATEGIES = {
  avoid: { label: 'Avoid', hint: 'Stop or do not start the activity, or move out of the hazard area (buyouts, relocation, not building in the floodplain).' },
  reduce: { label: 'Reduce', hint: 'Lower the likelihood, the consequence, or both, with controls ranked on the hierarchy of controls.' },
  share: { label: 'Share or transfer', hint: 'Insurance, NFIP flood insurance, reserves, mutual aid, contracts and indemnities, catastrophe bonds or parametric cover.' },
  accept: { label: 'Accept or retain', hint: 'Keep the risk knowingly, with a written reason. Never for an intolerable risk.' },
};

/** Problems with a strategy choice. Accept needs a reason and is refused while the current risk is intolerable. */
export function strategyProblems(r, settings = {}) {
  const s = r.strategy;
  if (!s) return [];
  if (!STRATEGIES[s]) return ['Unknown strategy.'];
  const out = [];
  if (s === 'accept') {
    if (riskFigures(r, settings).region?.k === 'intolerable') out.push('An intolerable risk cannot be accepted. Reduce it, avoid it, or stop the activity.');
    if (!String(r.strategyReason || '').trim()) out.push('Accepting a risk needs a written reason.');
  }
  return out;
}

/** The hierarchy of controls, most effective first (NIOSH, ISO 45001). */
export const HIERARCHY = [
  { k: 'elimination', n: 1, label: 'Elimination', hint: 'Remove the hazard or the exposure altogether.',
    ex: { em: 'Buy out and clear homes in the floodway', fire: 'Remove abandoned structures used for arson', le: 'Close a cut-through road where crashes cluster', business: 'Exit a product line or site with the exposure' } },
  { k: 'substitution', n: 2, label: 'Substitution', hint: 'Replace it with something less hazardous.',
    ex: { em: 'Switch a water plant from chlorine gas to sodium hypochlorite', fire: 'Replace space heaters with fixed heating in public housing', le: 'Use less-lethal options before firearms where policy allows', business: 'Move to a less flammable material or a second supplier' } },
  { k: 'engineering', n: 3, label: 'Engineering', hint: 'Isolate people from the hazard by design.',
    ex: { em: 'Tornado safe rooms, elevated or floodproofed buildings, culvert upsizing', fire: 'Residential sprinklers, smoke alarms, cooktop fire suppressors', le: 'Roundabouts, median barriers, building access control', business: 'Backups and network segmentation, fire separation, generators' } },
  { k: 'administrative', n: 4, label: 'Administrative', hint: 'Change the way people work: rules, training, warnings, plans.',
    ex: { em: 'Warning systems, evacuation plans, building codes, land use rules', fire: 'Inspections, code enforcement, public education', le: 'Policies, training, crime prevention programs', business: 'Procedures, training, continuity plans, contract terms' } },
  { k: 'ppe', n: 5, label: 'Personal protective action', hint: 'Protect the person: protective equipment and personal actions (least reliable).',
    ex: { em: 'Shelter in place kits, weather radios', fire: 'Turnout gear and SCBA; escape plans at home', le: 'Body armor, high-visibility vests', business: 'Protective equipment for staff' } },
];
export const hierarchyOf = (k) => HIERARCHY.find(h => h.k === k) || null;

/** A nudge when every adopted or proposed control for a risk sits at the two lowest levels. */
export function hierarchyNudge(controls = []) {
  const live = controls.filter(c => !c.deletedAt && c.status !== 'rejected' && c.decision !== 'reject' && c.level);
  if (!live.length) return '';
  if (live.every(c => ['administrative', 'ppe'].includes(c.level))) return 'Every control here is administrative or personal protective action. Considered a higher level (elimination, substitution or engineering)?';
  return '';
}

/** The 5 E's of community risk reduction (NFPA 1300, Vision 20/20). */
export const FIVE_ES = { education: 'Education', engineering: 'Engineering', enforcement: 'Enforcement', economic: 'Economic incentives', response: 'Emergency response' };
export const SIDES = { prevent: 'Prevention (lowers likelihood, left of the event)', mitigate: 'Mitigation (lowers consequence, right of the event)' };
export const CONTROL_STATUS = { proposed: 'Proposed', approved: 'Approved', progress: 'In progress', inplace: 'In place', rejected: 'Rejected' };

/** Residual L and C suggested from the in-place controls' expected effects (the person sets the residual). */
export function suggestedResidual(r, controls = [], settings = {}) {
  const f = riskFigures(r, settings);
  if (f.L == null || f.C == null) return null;
  const on = controls.filter(c => c.riskId === r.id && !c.deletedAt && c.status === 'inplace');
  const dl = on.reduce((s, c) => s + (Math.max(0, +c.effectL || 0)), 0), dc = on.reduce((s, c) => s + (Math.max(0, +c.effectC || 0)), 0);
  return { L: Math.max(1, f.L - dl), C: Math.max(1, f.C - dc) };
}

/** Present value factor for n years at a discount rate (0 = no discounting). */
export function pvFactor(years, rate = 0) {
  const n = +years, r = +rate;
  if (!(n > 0)) return 0;
  if (!r) return n;
  return (1 - (1 + r) ** -n) / r;
}
/**
 * Benefit-cost ratio, FEMA BCA style: benefit = avoided annual loss over the useful life
 * (discounted when a rate is given); cost = one-time cost plus yearly cost over the same life.
 * An estimate; null when benefit or cost is missing.
 */
export function benefitCost({ avoided, years, rate = 0, costOnce = 0, costYear = 0 } = {}) {
  const a = +avoided, n = +years;
  if (avoided === '' || avoided == null || !Number.isFinite(a) || a < 0 || !(n > 0)) return null;
  const pv = pvFactor(n, rate);
  const benefit = a * pv, cost = (+costOnce || 0) + (+costYear || 0) * pv;
  if (!(cost > 0)) return null;
  return { benefit: Math.round(benefit), cost: Math.round(cost), bcr: Math.round((benefit / cost) * 100) / 100 };
}

// ── 5. Learn and review ─────────────────────────────────────────────────

export const FINDING_SOURCES = {
  investigation: 'Investigation (origin and cause, NFPA 921)',
  inspection: 'Inspection (NFPA 1730 or a code violation)',
  aar: 'After-action report',
  incident: 'Incident',
  study: 'Study or plan',
  other: 'Other',
};

/** A title-and-name pattern ("Mr. Smith"). Findings never carry people's names. */
export function namesProblem(...texts) {
  const t = texts.join(' ');
  return /\b(Mr|Mrs|Ms|Miss|Dr)\.?\s+[A-Z][a-z]+/.test(t) ? 'Leave people\'s names out of findings (no patient, resident or owner names). Describe the role instead, such as "the occupant".' : '';
}

export function findingProblems(f = {}) {
  const out = [];
  if (!FINDING_SOURCES[f.sourceType]) out.push('Pick the source.');
  if (!String(f.title || '').trim()) out.push('Give the finding a short title.');
  if (!(f.riskIds || []).length) out.push('Link the finding to at least one hazard or risk.');
  const n = namesProblem(f.title || '', f.factors || '', f.recommendation || '');
  if (n) out.push(n);
  return out;
}

/** Annual frequency from incident counts: incidents in the years from the first one through this year. */
export function freqFromCounts(c = {}, nowYear = new Date().getFullYear()) {
  const ys = Object.keys(c).map(Number).filter(y => c[y] > 0);
  if (!ys.length) return null;
  const from = Math.min(...ys), years = Math.max(1, nowYear - from + 1), n = totalOf(c);
  return { n, years, from, to: nowYear, perYear: Math.round((n / years) * 1000) / 1000 };
}

/** Review state: overdue when the next review date has passed, flagged when a finding asked for it. */
export function reviewState(r, today = new Date().toISOString().slice(0, 10)) {
  const next = r.review?.next || '';
  return { overdue: !!next && next < today, flagged: !!r.review?.flag, next, reason: r.review?.reason || '' };
}

// ── Migration from the Hazard Analysis page (hira) ──────────────────────

export const CARRIED_NOTE = 'carried over from the Hazard Analysis page; review';
const map03 = (v) => (v === '' || v == null || !Number.isFinite(+v) ? null : Math.max(0, Math.min(3, Math.round(+v))) + 1);
export const mapHiraScore = map03;

/** The newest hira assessment: by year, then by creation time. */
export function latestHira(list = []) {
  return [...list].filter(a => !a.deletedAt).sort((a, b) => (b.year || 0) - (a.year || 0) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')))[0] || null;
}

/**
 * Risk records built from a hira assessment, for a preview before anything is saved.
 * prob 0-3 -> likelihood 1-4; human -> life safety, property -> property, ops -> continuity (0-3 -> 1-4).
 * Preparedness, internal response and external support go to the capability notes, not the score.
 * Rows whose hazard is already in the register are marked skip.
 */
export function fromHira(a, existing = []) {
  if (!a) return [];
  const have = new Set(existing.filter(r => !r.deletedAt).map(r => r.key));
  return (a.rows || []).map(row => {
    const r = blankRisk({ key: row.id, label: row.label, types: row.types, category: HIRA_CAT[row.id] || 'natural', custom: !!row.custom, origin: 'hira' });
    r.L = map03(row.prob);
    r.cons = { life: map03(row.human), property: map03(row.property), continuity: map03(row.ops) };
    for (const k of Object.keys(r.cons)) if (r.cons[k] == null) delete r.cons[k];
    const ready = [['Preparedness', row.prep], ['internal response', row.internal], ['external support', row.external]].filter(([, v]) => v != null && v !== '');
    r.capability = ready.length ? `${ready.map(([l, v]) => `${l} ${v} of 3`).join(', ')} (3 = least ready; ${CARRIED_NOTE}).` : '';
    r.profile.previous = row.notes || '';
    if (row.rescore) r.review = { next: '', flag: true, reason: row.rescoreNote || 'Flagged for rescoring on the Hazard Analysis page' };
    r.carried = { from: 'hira', assessmentId: a.id || null, title: a.title || '', year: a.year || null, note: CARRIED_NOTE, fields: ['L', 'cons.life', 'cons.property', 'cons.continuity'] };
    return { risk: r, skip: have.has(row.id), scored: r.L != null || Object.keys(r.cons).length > 0 };
  });
}

// ── FEMA National Risk Index ────────────────────────────────────────────

/** NRI v1.20 natural hazards: field prefix, name, and the hazard key it fills (null: add as a new hazard). */
export const NRI_HAZARDS = [
  { p: 'AVLN', label: 'Avalanche', key: null },
  { p: 'CFLD', label: 'Coastal flooding', key: null },
  { p: 'CWAV', label: 'Cold wave', key: null },
  { p: 'DRGT', label: 'Drought', key: 'drought' },
  { p: 'ERQK', label: 'Earthquake', key: 'earthquake' },
  { p: 'HAIL', label: 'Hail', key: 'hail' },
  { p: 'HWAV', label: 'Heat wave', key: 'heat' },
  { p: 'HRCN', label: 'Hurricane', key: 'hurricane' },
  { p: 'ISTM', label: 'Ice storm', key: null },
  { p: 'LNDS', label: 'Landslide', key: null },
  { p: 'LTNG', label: 'Lightning', key: 'lightning' },
  { p: 'RFLD', alt: 'IFLD', label: 'Inland (riverine) flooding', key: 'flood' },
  { p: 'SWND', label: 'Strong wind', key: 'wind' },
  { p: 'TRND', label: 'Tornado', key: 'tornado' },
  { p: 'TSUN', label: 'Tsunami', key: null },
  { p: 'VLCN', label: 'Volcanic activity', key: null },
  { p: 'WFIR', label: 'Wildfire', key: 'wildfire' },
  { p: 'WNTW', label: 'Winter weather', key: 'winter' },
];
export const NRI_NOTE = 'The National Risk Index covers 18 natural hazards only. Technological and human-caused hazards need other sources. For some hazards (drought, heat wave, cold wave) NRI counts event days rather than events.';

/** Split CSV text into rows of cells (quoted fields, commas and line breaks inside quotes). */
export function parseCsv(text) {
  const rows = []; let row = [], cell = '', q = false;
  const s = String(text || '').replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) {
      if (ch === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && s[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(c => c.trim() !== ''));
}
/** NRI records from CSV text (a header row with NRI field names). */
export function parseNriCsv(text) {
  const rows = parseCsv(text);
  if (rows.length < 2) return [];
  const head = rows[0].map(h => h.trim());
  return rows.slice(1).map(r => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? '').trim()])));
}
/** NRI records from JSON: an array of objects, or an ArcGIS response ({ features: [{ attributes }] }). */
export function parseNriJson(text) {
  let o; try { o = typeof text === 'string' ? JSON.parse(text) : text; } catch { return []; }
  if (Array.isArray(o)) return o.filter(x => x && typeof x === 'object').map(x => x.attributes || x);
  if (Array.isArray(o?.features)) return o.features.map(f => f?.attributes || f?.properties).filter(Boolean);
  if (o && typeof o === 'object') return [o];
  return [];
}
/** Records from pasted text, CSV or JSON. */
export function parseNri(text) { const t = String(text || '').trim(); return t.startsWith('[') || t.startsWith('{') ? parseNriJson(t) : parseNriCsv(t); }

/** The county record matching a FIPS code (5 digits) or a county name and state. */
export function nriCounty(records, { fips = '', county = '', state = '' } = {}) {
  const f = String(fips || '').replace(/\D/g, '');
  const norm = (s) => String(s || '').toLowerCase().replace(/\s+county$/, '').replace(/[^a-z]/g, '');
  return records.find(r => {
    if (f) return String(r.STCOFIPS || r.STCOFIPS10 || '').replace(/\D/g, '').padStart(5, '0') === f.padStart(5, '0') || String(r.NRI_ID || '').replace(/\D/g, '') === f;
    if (!county) return false;
    const st = String(state || '').toLowerCase();
    return norm(r.COUNTY) === norm(county) && (!st || [r.STATE, r.STATEABBRV].some(v => String(v || '').toLowerCase() === st));
  }) || (records.length === 1 && !f && !county ? records[0] : null);
}
const num = (v) => { if (v === '' || v == null) return null; const n = typeof v === 'number' ? v : +String(v).replace(/[$,\s]/g, ''); return String(v).trim() === '' || !Number.isFinite(n) ? null : n; };
/** The 18 hazards for one county record: annualized frequency, events and expected annual loss total. */
export function nriHazards(rec) {
  if (!rec) return [];
  return NRI_HAZARDS.map(h => {
    const get = (suf) => num(rec[`${h.p}_${suf}`]) ?? (h.alt ? num(rec[`${h.alt}_${suf}`]) : null);
    return { prefix: h.p, label: h.label, key: h.key, afreq: get('AFREQ'), events: get('EVNTS'), ealt: get('EALT') };
  }).filter(h => h.afreq != null || h.events != null || h.ealt != null);
}
export const nriPlace = (rec) => (rec ? [rec.COUNTY && `${rec.COUNTY}${/county|parish|borough/i.test(rec.COUNTYTYPE || '') ? ` ${rec.COUNTYTYPE}` : ''}`, rec.STATEABBRV || rec.STATE].filter(Boolean).join(', ') : '');

/**
 * Where an NRI lookup would go. Not wired: no FEMA host is allowed from this toolkit yet
 * (network changes are approved separately). Set url to a function (fips) => URL to wire it.
 */
export const NRI_SOURCE = { version: 'NRI v1.20 (December 2025)', url: null };
/**
 * Fetch one county's NRI record. Every failure comes back as { ok: false, reason } with the
 * fallback (paste a CSV or JSON export, or type the values) so the page never breaks.
 */
export async function fetchNri(fips, { fetchImpl = globalThis.fetch, source = NRI_SOURCE } = {}) {
  const fallback = 'Could not reach FEMA from here. Download the county table from the National Risk Index data page and paste it below, or type the values by hand.';
  if (!source?.url || typeof fetchImpl !== 'function') return { ok: false, reason: fallback };
  try {
    const res = await fetchImpl(source.url(fips));
    if (!res?.ok) return { ok: false, reason: fallback };
    const recs = parseNri(await res.text());
    const rec = nriCounty(recs, { fips });
    return rec ? { ok: true, record: rec } : { ok: false, reason: `No county with FIPS ${fips} in FEMA's answer. ${fallback}` };
  } catch { return { ok: false, reason: fallback }; }
}

// ── Register, CSV and print ─────────────────────────────────────────────

/** Risks ranked by the current score (residual when set), highest first; unscored last. */
export function ranked(risks, settings = {}) {
  return risks.map((r, i) => ({ r, i, f: riskFigures(r, settings) }))
    .sort((a, b) => (b.f.current ?? -1) - (a.f.current ?? -1) || (b.f.inherent ?? -1) - (a.f.inherent ?? -1) || a.i - b.i)
    .map((x, n) => ({ ...x, rank: x.f.current == null ? null : n + 1 }));
}

/** Count of risks in each cell of the matrix: cells[L][C]. which = 'inherent' or 'residual'. */
export function matrix(risks, settings = {}, which = 'inherent') {
  const cells = Array.from({ length: 6 }, () => Array(6).fill(0));
  for (const r of risks) {
    const f = riskFigures(r, settings);
    const L = which === 'residual' ? (f.resSet ? f.resL : f.L) : f.L, C = which === 'residual' ? (f.resSet ? f.resC : f.C) : f.C;
    if (L != null && C != null) cells[L][C]++;
  }
  return cells;
}

export function csv(rows) { return rows.map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n'); }
const impactLabel = (k) => IMPACTS.find(i => i.k === k)?.label || k;

export function registerRows(risks, controls = [], settings = {}) {
  const en = enabledImpacts(settings);
  const head = ['Rank', 'Hazard', 'Category', 'Exercise', 'Annual frequency', 'Frequency source', 'Likelihood (1-5)', ...en.map(k => `${impactLabel(k)} (1-5)`), 'Overall consequence (1-5)', 'Set by', 'Inherent score', 'Inherent region', 'Residual likelihood', 'Residual consequence', 'Residual score', 'Residual region', 'ALARP status', 'ALARP recorded by (typed, not verified)', 'ALARP recorded on', 'Strategy', 'Strategy reason', 'Expected annual loss ($, estimate)', 'Loss basis', 'Capability notes', 'Next review', 'Flagged for review', 'Review reason', 'Carried over'];
  const out = [head];
  for (const x of ranked(risks, settings)) {
    const r = x.r, f = x.f, st = alarpStatus(r, controls, settings);
    out.push([x.rank ?? '', r.label, CATEGORIES[r.category] || r.category || '', r.exercise ? 'yes' : '', r.freq?.value ?? '', r.freq?.source || '', f.L ?? '', ...en.map(k => level(r.cons?.[k]) ?? ''), f.C ?? '', f.cKeys.map(impactLabel).join('; '), f.inherent ?? '', f.inhRegion?.label || '', f.resL ?? '', f.resC ?? '', f.residual ?? '', f.resRegion?.label || '', st.label, st.k === 'demonstrated' ? st.by : '', st.k === 'demonstrated' ? String(st.at).slice(0, 10) : '', STRATEGIES[r.strategy]?.label || '', r.strategyReason || '', f.eal ?? '', r.money?.basis || '', r.capability || '', r.review?.next || '', r.review?.flag ? 'yes' : '', r.review?.reason || '', r.carried ? r.carried.note : '']);
  }
  return out;
}

export function controlRows(controls, risks = [], settings = {}) {
  const R = new Map(risks.map(r => [r.id, r]));
  const head = ['Hazard', 'Control', 'Hierarchy level', '5 Es', 'Side of the event', 'Owner (typed)', 'Status', 'Due', 'One-time cost ($)', 'Yearly cost ($)', 'Lowers likelihood by', 'Lowers consequence by', 'Expected effect', 'ALARP decision', 'Justification', 'Avoided loss per year ($, estimate)', 'Useful life (years)', 'Benefit ($, estimate)', 'Cost over life ($)', 'Benefit-cost ratio (estimate)', 'Exercise'];
  const out = [head];
  for (const c of controls) {
    const r = R.get(c.riskId), bc = benefitCost({ avoided: c.avoided, years: c.years || settings.bca?.years, rate: settings.bca?.rate, costOnce: c.costOnce, costYear: c.costYear });
    out.push([r?.label || '', c.text, hierarchyOf(c.level)?.label || '', (c.es || []).map(e => FIVE_ES[e] || e).join('; '), c.side === 'prevent' ? 'Prevention' : c.side === 'mitigate' ? 'Mitigation' : '', c.owner || '', CONTROL_STATUS[c.status] || '', c.due || '', c.costOnce ?? '', c.costYear ?? '', c.effectL ?? '', c.effectC ?? '', c.effectText || '', DECISIONS[c.decision || ''], c.justification || '', c.avoided ?? '', c.years || settings.bca?.years || '', bc?.benefit ?? '', bc?.cost ?? '', bc?.bcr ?? '', c.exercise ? 'yes' : '']);
  }
  return out;
}

export function findingRows(findings, risks = []) {
  const R = new Map(risks.map(r => [r.id, r]));
  const head = ['Date', 'Source', 'Reference', 'Title', 'Location', 'Contributing factors', 'Recommendation', 'Linked hazards', 'Changed likelihood', 'Changed consequence', 'Changed a control', 'Exercise'];
  return [head, ...findings.map(f => [f.date || '', FINDING_SOURCES[f.sourceType] || '', f.ref || '', f.title || '', f.location || '', f.factors || '', f.recommendation || '', (f.riskIds || []).map(id => R.get(id)?.label || '').filter(Boolean).join('; '), f.changed?.likelihood ? 'yes' : '', f.changed?.consequence ? 'yes' : '', f.changed?.control ? 'yes' : '', f.exercise ? 'yes' : ''])];
}

export const SOURCES_CITED = [
  'ISO 31000:2018 Risk management: guidelines (the cycle and the treatment strategies).',
  'NFPA 1600 Standard on Continuity, Emergency, and Crisis Management (risk assessment and mitigation).',
  'NFPA 1300 Standard on Community Risk Assessment and Community Risk Reduction Plan Development, and the Vision 20/20 5 E\'s.',
  'FEMA 44 CFR 201.6 and the Local Mitigation Planning Handbook (hazard profile: location, extent, previous occurrences, probability).',
  'FEMA Comprehensive Preparedness Guide 201 (THIRA) and the eight Community Lifelines.',
  'FEMA National Risk Index (v1.20, December 2025): annualized frequency, events and expected annual loss for 18 natural hazards.',
  'UK HSE Reducing risks, protecting people (R2P2, 2001): the tolerability of risk framework and ALARP.',
  'Edwards v National Coal Board [1949] 1 KB 704: reasonably practicable unless the cost is grossly disproportionate to the risk reduction.',
  'NIOSH hierarchy of controls (and ISO 45001).',
  'NFPA 921 Guide for Fire and Explosion Investigations, and NFPA 1730 on fire prevention inspections, as sources of findings.',
];
