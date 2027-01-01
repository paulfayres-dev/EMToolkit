// Firefighting (ESF 4): the rules behind the page, free of the DOM so they
// can be tested. Departments and their units, unit status by incident (an
// exercise never changes real status), mutual aid in and out, burn ban and
// fire danger, and water supply.

export const DEPT_KINDS = {
  career: 'Career (paid)',
  combination: 'Combination (paid and volunteer)',
  volunteer: 'Volunteer',
};
/** Unit types, NIMS names where there is one. `water` units count toward tender water. */
export const UNIT_TYPES = {
  e1: { label: 'Engine, Type 1 (structure)', short: 'Engine T1', group: 'engine' },
  e2: { label: 'Engine, Type 2 (structure)', short: 'Engine T2', group: 'engine' },
  e3: { label: 'Engine, Type 3 (wildland)', short: 'Engine T3', group: 'brush' },
  e4: { label: 'Engine, Type 4 (wildland)', short: 'Engine T4', group: 'brush' },
  e5: { label: 'Engine, Type 5 (wildland)', short: 'Engine T5', group: 'brush' },
  e6: { label: 'Engine, Type 6 (brush truck)', short: 'Brush T6', group: 'brush' },
  e7: { label: 'Engine, Type 7 (patrol)', short: 'Patrol T7', group: 'brush' },
  tts: { label: 'Water tender, support', short: 'Tender S', group: 'tender', water: true },
  ttt: { label: 'Water tender, tactical', short: 'Tender T', group: 'tender', water: true },
  ladder: { label: 'Aerial / ladder truck', short: 'Ladder', group: 'truck' },
  rescue: { label: 'Rescue / squad', short: 'Rescue', group: 'other' },
  ems: { label: 'Ambulance', short: 'Ambulance', group: 'other' },
  cmd: { label: 'Command / chief officer', short: 'Command', group: 'other' },
  other: { label: 'Other', short: 'Other', group: 'other' },
};
export const UNIT_GROUPS = { engine: 'Structure engines', brush: 'Brush and wildland engines', tender: 'Water tenders', truck: 'Ladder trucks', other: 'Other' };
export const UNIT_STATUS = {
  available: { label: 'Available', color: '#2ee6a6' },
  committed: { label: 'Committed', color: '#ff9f1c' },
  mutual: { label: 'Mutual aid out', color: '#4cc9f0' },
  oos: { label: 'Out of service', color: '#ff3b5c' },
};

const live = (r) => r && !r.deletedAt;
/**
 * Which status records count for what the page shows. Real records (no
 * incident, or an incident that is not an exercise) always count. Exercise
 * records count only while that exercise incident is the one being viewed, so
 * an exercise never makes a real engine look committed, and a real engine out
 * of service still shows during an exercise.
 */
export function countsFor(rec, incidents, viewing) {
  if (!live(rec)) return false;
  if (rec.exercise) return !!viewing && rec.incidentId === viewing;
  if (!rec.incidentId) return true;
  const inc = incidents.find(i => i.id === rec.incidentId);
  return !inc || !inc.exercise;
}
/** A unit's status now: the latest record that counts, or Available. */
export function unitStatus(unitId, statuses, incidents, viewing) {
  let best = null;
  for (const s of statuses) if (s.unitId === unitId && countsFor(s, incidents, viewing) && (!best || s.at > best.at)) best = s;
  // Committed to an incident that has since closed: back to Available.
  if (best?.status === 'committed' && best.incidentId && incidents.find(i => i.id === best.incidentId)?.status === 'closed') return { status: 'available', at: best.at, rec: best, closed: true };
  return best ? { status: best.status, at: best.at, rec: best } : { status: 'available', at: null, rec: null };
}
/** Every unit with its department and status. */
export function unitsWithStatus(depts, statuses, incidents, viewing) {
  const out = [];
  for (const d of depts.filter(live)) for (const u of d.units || []) out.push({ ...u, dept: d, ...unitStatus(u.id, statuses, incidents, viewing) });
  return out;
}
/** Counts by status and by group, tender water available, and departments with nothing available. */
export function tally(units) {
  const by = Object.fromEntries(Object.keys(UNIT_STATUS).map(k => [k, 0]));
  const groups = Object.fromEntries(Object.keys(UNIT_GROUPS).map(k => [k, { total: 0, available: 0 }]));
  let water = 0;
  for (const u of units) {
    by[u.status] = (by[u.status] || 0) + 1;
    const g = groups[UNIT_TYPES[u.type]?.group || 'other']; g.total++;
    if (u.status === 'available') { g.available++; if (UNIT_TYPES[u.type]?.water) water += +u.gallons || 0; }
  }
  const depts = new Map();
  for (const u of units) { const d = depts.get(u.dept.id) || { dept: u.dept, total: 0, available: 0 }; d.total++; if (u.status === 'available') d.available++; depts.set(u.dept.id, d); }
  const gaps = [...depts.values()].filter(d => d.total && !d.available).map(d => d.dept);
  return { by, groups, water, gaps, total: units.length };
}

// ── mutual aid ─────────────────────────────────────────────────────────
export const MA_SYSTEMS = {
  auto: { label: 'Automatic aid', means: 'Sent on dispatch under an automatic aid agreement' },
  local: { label: 'Local mutual aid', means: 'Requested under a mutual aid agreement between departments or counties' },
  tifmas: { label: 'TIFMAS', means: 'Texas Intrastate Fire Mutual Aid System, mobilized by Texas A&M Forest Service, usually after a state request (STAR) from the county' },
  tfs: { label: 'Texas A&M Forest Service', means: 'State wildland resources: task forces, dozers, aircraft, incident management teams' },
  other: { label: 'Other', means: 'Any other arrangement' },
};
export const MA_KINDS = { single: 'Single resource', st: 'Strike team (same kind)', tf: 'Task force (mixed)', imt: 'Overhead / team' };
/** The steps of a mutual aid record, in order; each gets a time for the reimbursement record. */
export const MA_STEPS = {
  requested: { label: 'Requested', color: '#ffd166' },
  accepted: { label: 'Accepted', color: '#ffd166' },
  enroute: { label: 'En route', color: '#4cc9f0' },
  onscene: { label: 'On scene', color: '#ff9f1c' },
  released: { label: 'Released', color: '#a3b1c2' },
  home: { label: 'Home', color: '#2ee6a6' },
  cancelled: { label: 'Cancelled', color: '#6b7a8c' },
};
export const MA_ORDER = ['requested', 'accepted', 'enroute', 'onscene', 'released', 'home'];
export const maOpen = (m) => live(m) && !['home', 'cancelled'].includes(m.status);
/** The next step for a mutual aid record, or null when done. */
export function maNext(m) { const i = MA_ORDER.indexOf(m.status); return i >= 0 && i < MA_ORDER.length - 1 ? MA_ORDER[i + 1] : null; }
/** Hours from en route (or accepted) to home (or now), for the reimbursement estimate. */
export function maHours(m, now = Date.now()) {
  const t = m.times || {}, start = t.enroute || t.accepted || t.requested; if (!start) return 0;
  const end = t.home || t.released || (maOpen(m) ? new Date(now).toISOString() : null); if (!end) return 0;
  return Math.max(0, (Date.parse(end) - Date.parse(start)) / 3600000);
}

// ── burn ban and fire danger ───────────────────────────────────────────
/** Texas A&M Forest Service fire danger ratings. */
export const DANGER = {
  // NFDRS adjective class colors: green, blue, yellow, orange, red.
  low: { label: 'Low', color: '#2E9E4F' },
  moderate: { label: 'Moderate', color: '#1F78D1' },
  high: { label: 'High', color: '#F2C500' },
  veryhigh: { label: 'Very High', color: '#F07F13' },
  extreme: { label: 'Extreme', color: '#D7261E' },
};
/** Keetch-Byram Drought Index bands (0 to 800; 575 and up is drought for a Texas burn ban). */
export function kbdiBand(v) {
  const n = +v; if (!isFinite(n) || v === '' || v == null) return null;
  if (n >= 600) return { label: 'Severe drought; intense, deep-burning fires', color: '#ff3b5c' };
  if (n >= 575) return { label: 'Drought (the burn ban threshold in Texas law)', color: '#ff9f1c' };
  if (n >= 400) return { label: 'Dry; fires burn readily', color: '#ffd166' };
  if (n >= 200) return { label: 'Moderate', color: '#4cc9f0' };
  return { label: 'Moist', color: '#2ee6a6' };
}
/** A burn ban order's state on a date: { active, daysLeft, expired }. Orders under LGC 352.081 run up to 90 days. */
export function banState(ban, now = Date.now()) {
  if (!ban?.active) return { active: false };
  const exp = ban.expires ? Date.parse(`${ban.expires}T23:59:59`) : null;
  if (exp && exp < now) return { active: false, expired: true, expires: ban.expires };
  return { active: true, daysLeft: exp ? Math.ceil((exp - now) / 86400000) : null, expires: ban.expires || '' };
}
/** The default end date of a new order: 90 days from the order date (YYYY-MM-DD). */
export function banExpiry(ordered) { const d = new Date(`${ordered}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + 90); return d.toISOString().slice(0, 10); }

// ── water supply ───────────────────────────────────────────────────────
export const WATER_KINDS = {
  hydrant: { label: 'Hydrant out of service', color: '#ff3b5c', problem: true },
  pressure: { label: 'Low pressure or main break', color: '#ff9f1c', problem: true },
  fill: { label: 'Fill site (hydrant or standpipe for tenders)', color: '#4cc9f0' },
  draft: { label: 'Drafting site (pond, tank, creek)', color: '#2e86de' },
  dry: { label: 'Dry hydrant', color: '#5dade2' },
};
export const waterOpen = (w) => live(w) && !w.resolved;

// ── status text ────────────────────────────────────────────────────────
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
/** Firefighting status in plain words for the briefing. */
export function statusText({ incident, units, mutual = [], ban, danger, water = [], fireWx = '' }) {
  const t = tally(units), L = [];
  L.push(`Firefighting (ESF 4) status${incident ? ` for ${incident.name}` : ''}${incident?.exercise ? ' (EXERCISE)' : ''}, ${new Date().toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}.`);
  L.push(`Units: ${t.by.available} available, ${t.by.committed} committed, ${t.by.mutual} on mutual aid out of the county, ${t.by.oos} out of service (of ${t.total}).`);
  const g = Object.entries(t.groups).filter(([, v]) => v.total).map(([k, v]) => `${UNIT_GROUPS[k].toLowerCase()} ${v.available} of ${v.total}`);
  if (g.length) L.push(`Available by kind: ${g.join('; ')}.`);
  if (t.water) L.push(`Tender water available: ${t.water.toLocaleString('en-US')} gallons.`);
  if (t.gaps.length) L.push(`No units available: ${t.gaps.map(d => d.name).join(', ')}. Cover those areas with mutual aid or move-ups.`);
  const mi = mutual.filter(m => maOpen(m) && m.direction === 'in'), mo = mutual.filter(m => maOpen(m) && m.direction === 'out');
  if (mi.length) L.push(`Mutual aid coming in or here: ${mi.map(m => `${m.resource} from ${m.agency || 'outside agency'} (${MA_STEPS[m.status].label.toLowerCase()})`).join('; ')}.`);
  if (mo.length) L.push(`Sent out on mutual aid: ${mo.map(m => `${m.resource} to ${m.agency || 'requesting agency'} (${MA_STEPS[m.status].label.toLowerCase()})`).join('; ')}.`);
  const b = banState(ban);
  L.push(b.active ? `Burn ban in effect${b.expires ? ` until ${b.expires}` : ''}.` : b.expired ? `Burn ban order expired ${b.expires}; renew or lift it formally.` : 'No burn ban in effect.');
  if (danger?.rating || danger?.kbdi) L.push(`Fire danger${danger.date ? ` (${danger.date})` : ''}: ${danger.rating ? `${DANGER[danger.rating]?.label || danger.rating}` : 'not rated'}${danger.kbdi ? `, KBDI ${danger.kbdi}` : ''}.`);
  if (fireWx) L.push(fireWx);
  const probs = water.filter(w => waterOpen(w) && WATER_KINDS[w.kind]?.problem);
  if (probs.length) L.push(`Water supply problems: ${probs.map(w => `${WATER_KINDS[w.kind].label.toLowerCase()} at ${w.name || 'unnamed location'}`).join('; ')}.`);
  return L.join('\n');
}
export { plural };
