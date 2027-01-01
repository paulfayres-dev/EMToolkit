// The home page's rules, free of the DOM and storage so they can be tested:
// the roles and what each one starts with, today's briefing line built from
// what the app saved, and the recommended tasks for the hazards in the next
// 24 hours and the open incidents.
//
// Nothing here guesses. Hazard levels are the ones Hazard Awareness saved
// (settings.hzLast, levels 0 to 4 as js/hazfeeds.js ranks them); the fire
// danger and plan category are the Wildland Fire page's own rules
// (js/wfreadylib.js morningCategory). A recommendation fires at the level
// where the hazard board's own EOC actions start (js/hazwatch.js ACTIONS),
// and its wording follows public guidance (NWS products, FEMA and NFPA
// practice) in plain words.
import { morningCategory } from './wfreadylib.js';
import { KAUFMAN_PLAN, NFDRS } from './firewxlib.js';

export const ROLE_KEY = 'emt:homeRole';
export const PINS_KEY = 'emt:pins';
export const WELCOME_KEY = 'emt:welcomeDone';
export const DONE_KEY = 'emt:recDone';

/** The home's "View as" choices. Not a permission: it only changes what the home puts first. */
export const ROLES = {
  member: { label: 'Department member',
    start: [
      { k: 'report', title: 'Report Something', href: 'field.html', line: 'A fire, damage or a call, with where' },
      { k: 'equip', title: 'Equipment Checks', href: 'equipment.html', line: 'Inspections due for your agency' },
      { k: 'ready', title: 'My Readiness', href: 'readiness.html', line: 'Qualifications, shifts and callouts' },
      { k: 'msgs', title: 'Messages', href: 'messages.html', line: 'To and from your positions' },
    ],
    pins: ['wfready', 'field', 'equipment', 'readiness', 'messages', 'tasks'],
    welcome: [
      { title: 'Put your name on your work', line: 'Typed on this device, not verified', href: 'settings.html' },
      { title: 'Check your qualifications', line: 'Dates and what your group must hold', href: 'readiness.html' },
      { title: 'Pin the tools you use', line: 'Open All Tools and tap the pin', pinPanel: true },
    ] },
  fm: { label: 'Fire marshal or chief',
    start: [
      { k: 'morning', title: 'Fire Readiness Today', href: 'wfready.html', line: 'Units in service, staffing, who has checked in' },
      { k: 'newinc', title: 'New Incident', newinc: true, line: 'Name, type and where' },
      { k: 'brief', title: 'Send a Briefing', href: 'briefings.html', line: 'Fire weather, red flag, burn ban' },
      { k: 'staging', title: 'Staging', href: 'staging.html', line: 'Check units in and fill requests' },
    ],
    pins: ['wfready', 'wildfire', 'briefings', 'declarations', 'staging', 'fire', 'risk', 'aar'],
    welcome: [
      { title: 'Add your departments', line: 'Each with its units, on Wildland readiness', href: 'wfready.html' },
      { title: 'Set your county and plan', line: 'Used for fire danger and the plan category', href: 'wildfire.html' },
      { title: 'Pin the tools you use', line: 'Open All Tools and tap the pin', pinPanel: true },
    ] },
  em: { label: 'Emergency manager',
    start: [
      { k: 'daily', title: 'Daily Operations', href: 'daily.html', line: 'Log, sign-in, calendar and checks' },
      { k: 'newinc', title: 'New Incident', newinc: true, line: 'Any hazard; the first steps follow' },
      { k: 'hazards', title: 'Hazard Awareness', href: 'hazards.html', line: 'Watches, warnings and outlooks' },
      { k: 'sitrep', title: 'Situation Report', href: 'sitrep.html', line: 'For each Operational Period' },
    ],
    pins: ['daily', 'hazards', 'sitrep', 'incidents', 'requests', 'plans', 'risk', 'jic'],
    welcome: [
      { title: 'Pick your watch area', line: 'Hazard awareness asks once, then remembers', href: 'hazards.html' },
      { title: 'Start your risk register', line: 'Hazards, likelihood and review dates', href: 'risk.html' },
      { title: 'Pin the tools you use', line: 'Open All Tools and tap the pin', pinPanel: true },
    ] },
  admin: { label: 'Agency admin',
    start: [
      { k: 'account', title: 'Your Account and People', href: 'account.html', line: 'Sign-in, your agency and your role' },
      { k: 'settings', title: 'Settings', href: 'settings.html', line: 'Profile, agency settings, backup' },
      { k: 'equip', title: 'Equipment', href: 'equipment.html', line: 'Inspections, repairs and supplies' },
      { k: 'ready', title: 'Readiness', href: 'readiness.html', line: 'Qualifications and on-call shifts' },
    ],
    pins: ['account', 'agencies', 'settings', 'equipment', 'readiness', 'inventory'],
    welcome: [
      { title: 'Sign in and check your agency', line: 'Your account shows your membership and role', href: 'account.html' },
      { title: 'Invite your people', line: 'A link by email; you set each role', href: 'agencies.html' },
      { title: 'Set agency defaults', line: 'Area, time zone and Operational Period', href: 'settings.html' },
    ] },
};
export const ROLE_ORDER = ['member', 'fm', 'em', 'admin'];
export const DEFAULT_ROLE = 'em';
export const roleOf = (k) => (ROLES[k] ? k : DEFAULT_ROLE);

export function greeting(hour) { return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'; }

/** "just now", "12 min ago", "3 h ago", "2 days ago". */
export function ago(ms) {
  const m = Math.max(0, Math.round(ms / 60000));
  return m < 1 ? 'just now' : m < 90 ? `${m} min ago` : m < 36 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
}

// ── hazards in the next 24 hours ────────────────────────────────────────
/** Hazard Awareness saves these levels; older than this and the home says to update. */
export const HZ_STALE_MIN = 180;
/** Level colors as Hazard Awareness draws them (js/hazfeeds.js LEVELS). */
export const HZ_COLORS = ['#3a4a5e', '#2ee6a6', '#ffd166', '#ff9f1c', '#ff3b5c'];
/**
 * What the last hazard check says: { have, at, ageMin, stale, area, up: [items above normal, highest first] }.
 * Items keep the saved id, label, level, term and summary.
 */
/** "Day 3 Marginal Risk" as "Saturday: Marginal Risk", counted from the check's date. */
export function dayName(term, at) {
  const m = /^Day ([1-3]) (.+)$/.exec(term || ''); if (!m) return term || '';
  const d = new Date(at); d.setDate(d.getDate() + (+m[1] - 1));
  const n = +m[1] === 1 ? 'Today' : +m[1] === 2 ? 'Tomorrow' : d.toLocaleDateString('en-US', { weekday: 'long' });
  return `${n}: ${m[2]}`;
}
export function hazardState(hzLast, now = Date.now()) {
  const at = hzLast?.at ? Date.parse(hzLast.at) : NaN;
  if (!hzLast || !Number.isFinite(at)) return { have: false, stale: true, up: [], later: [], ageMin: null, area: '' };
  const ageMin = Math.max(0, Math.round((now - at) / 60000));
  const up = (hzLast.items || []).filter(x => x && +x.level > 0).sort((a, b) => b.level - a.level);
  // Later: what rises above today's level in the next 72 hours (saved as hzLast.ahead).
  const todayLv = new Map((hzLast.items || []).map(x => [x?.id, +x?.level || 0]));
  const later = (hzLast.ahead || []).filter(x => x && +x.level > 0 && +x.level > (todayLv.get(x.id) || 0)).sort((a, b) => b.level - a.level).map(x => ({ ...x, term: dayName(x.term, at) }));
  return { have: true, at: hzLast.at, ageMin, stale: ageMin > HZ_STALE_MIN, area: hzLast.area || '', up, later };
}
const RF_RE = /red flag warning/i;
const FWW_RE = /fire weather watch/i;
/** A Red Flag Warning in the saved fire weather item, or set by hand on the Wildland Fire page. */
export function redFlag(hz, settings = {}) {
  const ov = settings.wildland?.rfOverride;
  if (ov === true) return { on: true, src: 'Red Flag set by hand on Wildland Fire' };
  if (ov === false) return { on: false, src: '' };
  const f = hz.have && !hz.stale ? hz.up.find(x => x.id === 'fire' && (RF_RE.test(x.term) || RF_RE.test(x.summary))) : null;
  return f ? { on: true, src: f.summary || f.term } : { on: false, src: '' };
}

// ── fire danger and the plan category ───────────────────────────────────
/**
 * Today's fire danger and plan category, by the Wildland Fire page's rules:
 * { set, danger, dangerIdx, color, category, catIdx, catColor, redFlag, rfSrc }. set false when no danger was set today.
 */
export function fireState({ settings = {}, today, plans = [], hz = hazardState(null) } = {}) {
  const plan = [KAUFMAN_PLAN, ...plans].find(p => p.id === settings.wildland?.planId) || KAUFMAN_PLAN;
  const rf = redFlag(hz, settings);
  const m = morningCategory({ settings, today, rfAuto: rf.on && settings.wildland?.rfOverride == null, plan });
  if (m.dangerIdx == null) return { set: false, redFlag: rf.on, rfSrc: rf.src };
  return { set: true, danger: m.danger, dangerIdx: m.dangerIdx, color: NFDRS.colors[m.dangerIdx], category: m.category, catIdx: m.catIdx, catColor: m.response?.cat?.c || NFDRS.colors[m.dangerIdx], redFlag: rf.on, rfSrc: rf.src, reasons: m.reasons };
}

/**
 * Fire danger as one more hazard: an item only at High, Very High or Extreme
 * (Low and Moderate are normal). The term is the county's range, like
 * "Moderate - High", when the forecast found more than one rating.
 */
export function fireHazard(fire, settings = {}) {
  if (!fire?.set || fire.dangerIdx < 2) return null;
  const n = settings.wildland?.nfdrs, lo = n?.setBy === 'auto' && Number.isInteger(n.lo) && n.lo < fire.dangerIdx ? n.lo : null;
  const term = lo == null ? fire.danger : `${NFDRS.levels[lo]} - ${fire.danger}`;
  return { id: 'firedanger', label: 'Fire Danger', level: fire.dangerIdx, term, color: NFDRS.colors[fire.dangerIdx], summary: fire.category ? `Plan: ${fire.category}` : '', href: 'wfready.html' };
}
/** Hazards above normal with fire danger folded in, highest first. */
export function hazardsUp(hz, fire, settings) {
  const f = fireHazard(fire, settings), up = hz.have && !hz.stale ? hz.up : [];
  return (f ? [f, ...up] : up).slice().sort((a, b) => b.level - a.level);
}

// ── today's briefing line ───────────────────────────────────────────────
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
/** One sentence for the next 24 hours from saved data only, and whether it is complete. */
export function headline({ hz, fire, incidents = [] }) {
  const parts = [];
  const rf = fire?.redFlag ? hz.up.find(x => x.id === 'fire' && RF_RE.test(`${x.term} ${x.summary}`)) : null;
  if (fire?.redFlag) parts.push(rf?.term && RF_RE.test(rf.term) ? rf.term : 'Red Flag Warning');
  const fresh = hz.have && !hz.stale;
  if (fresh) for (const x of hz.up.filter(y => y.level >= 2 && !(rf && y === rf)).slice(0, 2)) parts.push(x.term && x.term !== 'None' ? x.term : x.label);
  if (fire?.set && fire.dangerIdx >= 2) parts.push(`Fire Danger ${fire.danger}`);
  const real = incidents.filter(i => !i.exercise).length, ex = incidents.length - real;
  if (real) parts.push(`${plural(real, 'incident')} open`);
  if (ex) parts.push(`${plural(ex, 'exercise incident')} open`);
  let text;
  if (parts.length) text = parts.join(', ');
  else if (fresh) text = hz.up.length ? `${hz.up.map(x => x.label).slice(0, 2).join(' and ')} above normal; no watches or warnings that need action` : 'No hazards above normal in the next 24 hours';
  else text = hz.have ? 'Hazards not checked in the last 3 hours' : 'Hazards not checked yet';
  text = text[0].toUpperCase() + text.slice(1);
  return { text: `${text}.`, needsCheck: !fresh };
}

// ── recommended tasks ───────────────────────────────────────────────────
// Each rule: when it applies (from the facts), and 2 to 4 tasks, each with
// the roles it is for, a title, the tool that does it and why (a few words).
// Levels are the hazard board's 0 to 4; each rule starts where js/hazwatch.js
// ACTIONS starts for that hazard (2 for most, 1 for air quality).
const ALL = ['member', 'fm', 'em', 'admin'];
const LEAD = ['fm', 'em'];
const hzAt = (f, id, min) => (f.hzFresh ? f.hz.up.find(x => x.id === id && x.level >= min) : null);
const why = (x) => (x.term && x.term !== 'None' ? x.term : x.label);

export const RULES = [
  { id: 'fire', when: (f) => f.fire.redFlag || (f.fire.set && f.fire.dangerIdx >= 2) || !!hzAt(f, 'fire', 2),
    why: (f) => (f.fire.redFlag ? 'Red Flag Warning' : f.fire.set && f.fire.dangerIdx >= 2 ? `Fire Danger ${f.fire.danger}` : why(hzAt(f, 'fire', 2))),
    tasks: (f, w) => [
      { k: 'wf-morning', roles: LEAD, title: 'Fire Readiness Check Recommended', href: 'wfready.html', why: f.fire.set ? `${w}, ${f.fire.category}` : w },
      { k: 'wf-checkins', roles: ['fm'], title: 'Department Check-In Follow-Up Recommended', href: 'wfready.html', why: f.notIn == null ? w : f.notIn ? `${plural(f.notIn, 'department')} not in yet` : 'All departments in so far' },
      { k: 'wf-burnban', roles: LEAD, title: 'Burn Ban Recommended', href: 'declarations.html#burnban', why: w, skip: f.banActive },
      { k: 'wf-brief', roles: LEAD, title: f.fire.redFlag ? 'Red Flag Briefing Recommended' : 'Fire Weather Briefing Recommended', href: 'briefings.html', why: w },
      { k: 'wf-equip', roles: ['member', 'admin'], title: 'Brush Truck and PPE Check Recommended', href: 'equipment.html', why: w },
      { k: 'wf-checkin-me', roles: ['member'], title: 'Department Check-In Recommended', href: 'wfready.html', why: w },
      { k: 'wf-prestage', roles: ['fm'], title: 'Pre-Staging Recommended', href: 'wfready.html', why: w, skip: !(f.fire.redFlag || hzAt(f, 'fire', 3) || (f.fire.set && f.fire.catIdx >= 2)) },
    ] },
  { id: 'severe', when: (f) => !!(hzAt(f, 'tornado', 2) || hzAt(f, 'severe', 2)),
    why: (f) => why(hzAt(f, 'tornado', 2) && (!hzAt(f, 'severe', 2) || hzAt(f, 'tornado', 2).level >= hzAt(f, 'severe', 2).level) ? hzAt(f, 'tornado', 2) : hzAt(f, 'severe', 2)),
    tasks: (f, w) => [
      { k: 'sv-spotters', roles: LEAD, title: 'Spotter Activation Recommended', href: 'field.html', why: w },
      { k: 'sv-shelters', roles: ['em'], title: 'Shelter and Critical Facility Check Recommended', href: 'facilities.html', why: w },
      { k: 'sv-warning', roles: ['em'], title: 'Public Warning Draft Recommended', href: 'evacuation.html', why: w },
      { k: 'sv-report', roles: ['member', 'fm'], title: 'Spotter and Damage Report Logging Recommended', href: 'field.html', why: w },
    ] },
  { id: 'wind', when: (f) => !!(hzAt(f, 'tstmwind', 2) || hzAt(f, 'wind', 2)),
    why: (f) => why(hzAt(f, 'tstmwind', 2) || hzAt(f, 'wind', 2)),
    tasks: (f, w) => [
      { k: 'wn-pw', roles: ['em'], title: 'Public Works and Utilities Briefing Recommended', href: 'publicworks.html', why: w },
      { k: 'wn-power', roles: ['em'], title: 'Power Outage Monitoring Recommended', href: 'energy.html', why: w },
    ] },
  { id: 'flood', when: (f) => !!hzAt(f, 'flood', 2),
    why: (f) => why(hzAt(f, 'flood', 2)),
    tasks: (f, w) => [
      { k: 'fl-roads', roles: ALL, title: 'Low-Water Crossing Check Recommended', href: 'roads.html', why: w },
      { k: 'fl-swift', roles: LEAD, title: 'Swift-Water Rescue Staging Recommended', href: 'sar.html', why: w, skip: !hzAt(f, 'flood', 3) },
      { k: 'fl-shelters', roles: ['em'], title: 'Shelter Check Recommended', href: 'facilities.html', why: w },
      { k: 'fl-msg', roles: ['em'], title: 'Turn Around, Don\'t Drown Message Recommended', href: 'jic.html', why: w },
    ] },
  { id: 'tropical', when: (f) => !!hzAt(f, 'tropical', 2),
    why: (f) => why(hzAt(f, 'tropical', 2)),
    tasks: (f, w) => [
      { k: 'tr-annex', roles: ['em'], title: 'Hurricane Annex Review Recommended', href: 'plans.html', why: w },
      { k: 'tr-fuel', roles: ['em'], title: 'Fuel and Generator Check Recommended', href: 'energy.html', why: w },
      { k: 'tr-evac', roles: ['em'], title: 'Evacuation Transport Check Recommended', href: 'transport.html', why: w },
    ] },
  { id: 'winter', when: (f) => !!hzAt(f, 'winter', 2),
    why: (f) => why(hzAt(f, 'winter', 2)),
    tasks: (f, w) => [
      { k: 'wi-warm', roles: ['em'], title: 'Warming Centers Recommended', href: 'health.html', why: w },
      { k: 'wi-roads', roles: ['em'], title: 'Road Treatment Check Recommended', href: 'publicworks.html', why: w },
      { k: 'wi-power', roles: ['em'], title: 'Utility Coordination Recommended', href: 'energy.html', why: w, skip: !hzAt(f, 'winter', 3) },
    ] },
  { id: 'heat', when: (f) => !!hzAt(f, 'heat', 2),
    why: (f) => why(hzAt(f, 'heat', 2)),
    tasks: (f, w) => [
      { k: 'ht-cool', roles: ['em'], title: 'Cooling Centers Recommended', href: 'health.html', why: w },
      { k: 'ht-msg', roles: ['em'], title: 'Heat Safety Message Recommended', href: 'jic.html', why: w },
      { k: 'ht-power', roles: ['em'], title: 'Grid and Power-Dependent Residents Check Recommended', href: 'energy.html', why: w },
    ] },
  { id: 'air', when: (f) => !!hzAt(f, 'air', 1),
    why: (f) => why(hzAt(f, 'air', 1)),
    tasks: (f, w) => [{ k: 'air-msg', roles: ['em'], title: 'Air Quality Message Recommended', href: 'jic.html', why: w }] },
  { id: 'civil', when: (f) => !!hzAt(f, 'civil', 2),
    why: (f) => why(hzAt(f, 'civil', 2)),
    tasks: (f, w) => [{ k: 'cv-amp', roles: ['em'], title: 'Message Verification and Amplification Recommended', href: 'jic.html', why: w }] },
  { id: 'quake', when: (f) => !!hzAt(f, 'quake', 2),
    why: (f) => why(hzAt(f, 'quake', 2)),
    tasks: (f, w) => [
      { k: 'qk-damage', roles: LEAD, title: 'Damage Report Check Recommended', href: 'field.html', why: w },
      { k: 'qk-fac', roles: ['em'], title: 'Facility and Bridge Inspection Recommended', href: 'facilities.html', why: w },
    ] },
  { id: 'tsunami', when: (f) => !!hzAt(f, 'tsunami', 2),
    why: (f) => why(hzAt(f, 'tsunami', 2)),
    tasks: (f, w) => [{ k: 'ts-evac', roles: ['em'], title: 'Tsunami Zone Evacuation Recommended', href: 'evacuation.html', why: w }] },
];

/** Tasks for one open incident: { id, name, type, exercise, ageText, sitrepDue: {n} | null, rrPending, parOverdue, sarParOverdue }. */
export function incidentTasks(i) {
  const q = `?incident=${encodeURIComponent(i.id)}`, name = `${i.exercise ? 'EX ' : ''}${i.name || 'Untitled incident'}`;
  const out = [{ k: `inc-board:${i.id}`, roles: ALL, title: `Open Incident: ${i.name || 'Untitled incident'}`, href: `incident.html${q}`, why: `${name}, open ${i.ageText || ''}`.trim(), incident: true }];
  if (i.parOverdue) out.push({ k: `inc-par:${i.id}`, roles: ['member', 'fm', 'em'], title: `PAR Overdue for ${plural(i.parOverdue, 'Assignment')}`, href: `staging.html${q}`, why: name, urgent: true, incident: true });
  if (i.sarParOverdue) out.push({ k: `inc-sarpar:${i.id}`, roles: ['fm', 'em'], title: `PAR Overdue for ${plural(i.sarParOverdue, 'Rescue Team')}`, href: `sar.html${q}`, why: name, urgent: true, incident: true });
  if (i.rrPending) out.push({ k: `inc-rr:${i.id}`, roles: LEAD, title: `${plural(i.rrPending, 'Resource Request')} Waiting for Approval`, href: `resources.html${q}`, why: name, incident: true });
  if (i.sitrepDue) out.push({ k: `inc-sitrep:${i.id}:${i.sitrepDue.n}`, roles: ['em'], title: `Situation Report Due for Operational Period ${i.sitrepDue.n}`, href: `sitrep.html${q}`, why: `${name}, not issued yet`, incident: true });
  if (/hazmat/i.test(i.type || '')) {
    out.push({ k: `inc-plume:${i.id}`, roles: LEAD, title: 'Plume Model Recommended', href: 'plume.html', why: name, incident: true });
    out.push({ k: `inc-hzn:${i.id}`, roles: LEAD, title: 'Hazmat Notifications Recommended', href: `hazmat.html${q}`, why: name, incident: true });
  }
  if (/wildland/i.test(i.type || '')) out.push({ k: `inc-stage:${i.id}`, roles: ['fm', 'member'], title: 'Staging Check-In Recommended', href: `staging.html${q}`, why: name, incident: true });
  return out;
}

/**
 * Recommended tasks for a role, open incidents first, then the hazards from highest level down.
 * facts: { role, hz (hazardState), fire (fireState), incidents: [incidentTasks input], notIn, banActive }.
 * done: ids marked done today. Returns [{ k, title, href, why, rule, urgent }].
 */
export function recommend(facts, done = []) {
  const f = { ...facts, hzFresh: facts.hz.have && !facts.hz.stale };
  const role = roleOf(f.role), skip = new Set(done), out = [], seen = new Set();
  const add = (t, rule) => { if (t.skip || !t.roles.includes(role) || skip.has(t.k) || seen.has(t.k)) return; seen.add(t.k); out.push({ k: t.k, title: t.title, href: t.href, why: t.why, rule, urgent: !!t.urgent, incident: !!t.incident }); };
  for (const i of f.incidents || []) for (const t of incidentTasks(i)) add(t, 'incident');
  const level = (r) => (r.id === 'fire' ? Math.max(f.fire.redFlag ? 4 : 0, f.fire.set ? f.fire.dangerIdx : 0, hzAt(f, 'fire', 0)?.level || 0) : Math.max(0, ...f.hz.up.filter(x => x.id === r.id || (r.id === 'severe' && x.id === 'tornado') || (r.id === 'wind' && x.id === 'tstmwind')).map(x => x.level)));
  const live = RULES.filter(r => r.when(f)).sort((a, b) => level(b) - level(a));
  for (const r of live) { const w = r.why(f); for (const t of r.tasks(f, w)) add(t, r.id); }
  return out;
}

/** The ids marked done today, from the stored { day, ids } (another day's list is dropped). */
export const doneToday = (stored, day) => (stored && stored.day === day && Array.isArray(stored.ids) ? stored.ids : []);
/** The stored value after marking k done today. */
export const markDone = (stored, day, k) => ({ day, ids: [...new Set([...doneToday(stored, day), k])] });

/** The pinned tools: the saved list if there is one, else the role's defaults. */
export function pinsFor(saved, role) {
  return Array.isArray(saved) ? saved.filter(x => typeof x === 'string') : [...ROLES[roleOf(role)].pins];
}
export const togglePin = (pins, id) => (pins.includes(id) ? pins.filter(x => x !== id) : [...pins, id]);

/** Title case for short labels (hazard names, tile labels): small words stay lower case unless first. */
const SMALL = new Set(['a', 'an', 'and', 'as', 'at', 'but', 'by', 'for', 'in', 'nor', 'of', 'on', 'or', 'the', 'to', 'up', 'via']);
export function titleCase(s) {
  return String(s ?? '').split(' ').map((w, i) => (i && SMALL.has(w.toLowerCase()) ? w.toLowerCase()
    : /^[a-z]/.test(w) ? w[0].toUpperCase() + w.slice(1) : w)).join(' ');
}
