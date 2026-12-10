// After-action and improvement: pure helpers for aar.js (no DOM, no server).
// The core capabilities are the 32 in the National Preparedness Goal (second
// edition), with the mission areas each one belongs to. Ratings and the
// strength / area for improvement split follow the HSEEP after-action
// report and improvement plan (AAR/IP).

export const DAY = 86400000;
export const MISSIONS = ['Prevention', 'Protection', 'Mitigation', 'Response', 'Recovery'];
const ALL = MISSIONS;
export const CAPABILITIES = [
  { name: 'Planning', areas: ALL },
  { name: 'Public Information and Warning', areas: ALL },
  { name: 'Operational Coordination', areas: ALL },
  { name: 'Forensics and Attribution', areas: ['Prevention'] },
  { name: 'Intelligence and Information Sharing', areas: ['Prevention', 'Protection'] },
  { name: 'Interdiction and Disruption', areas: ['Prevention', 'Protection'] },
  { name: 'Screening, Search, and Detection', areas: ['Prevention', 'Protection'] },
  { name: 'Access Control and Identity Verification', areas: ['Protection'] },
  { name: 'Cybersecurity', areas: ['Protection'] },
  { name: 'Physical Protective Measures', areas: ['Protection'] },
  { name: 'Risk Management for Protection Programs and Activities', areas: ['Protection'] },
  { name: 'Supply Chain Integrity and Security', areas: ['Protection'] },
  { name: 'Community Resilience', areas: ['Mitigation'] },
  { name: 'Long-term Vulnerability Reduction', areas: ['Mitigation'] },
  { name: 'Risk and Disaster Resilience Assessment', areas: ['Mitigation'] },
  { name: 'Threats and Hazards Identification', areas: ['Mitigation'] },
  { name: 'Critical Transportation', areas: ['Response'] },
  { name: 'Environmental Response/Health and Safety', areas: ['Response'] },
  { name: 'Fatality Management Services', areas: ['Response'] },
  { name: 'Fire Management and Suppression', areas: ['Response'] },
  { name: 'Logistics and Supply Chain Management', areas: ['Response'] },
  { name: 'Mass Care Services', areas: ['Response'] },
  { name: 'Mass Search and Rescue Operations', areas: ['Response'] },
  { name: 'On-scene Security, Protection, and Law Enforcement', areas: ['Response'] },
  { name: 'Operational Communications', areas: ['Response'] },
  { name: 'Public Health, Healthcare, and Emergency Medical Services', areas: ['Response'] },
  { name: 'Situational Assessment', areas: ['Response'] },
  { name: 'Infrastructure Systems', areas: ['Response', 'Recovery'] },
  { name: 'Economic Recovery', areas: ['Recovery'] },
  { name: 'Health and Social Services', areas: ['Recovery'] },
  { name: 'Housing', areas: ['Recovery'] },
  { name: 'Natural and Cultural Resources', areas: ['Recovery'] },
];
/** Capabilities grouped for a picker: the three common to every mission area first, then each area (a capability in two areas shows under the first). */
export function capabilitiesByArea() {
  const out = { 'All mission areas': [], ...Object.fromEntries(MISSIONS.map(m => [m, []])) };
  for (const c of CAPABILITIES) out[c.areas.length === ALL.length ? 'All mission areas' : c.areas[0]].push(c.name);
  return out;
}
export const COMMON = CAPABILITIES.filter(c => c.areas.length === ALL.length).map(c => c.name);

export const RATINGS = {
  P: { label: 'Performed without challenges', color: '#2ee6a6' },
  S: { label: 'Performed with some challenges', color: '#ffd23f' },
  M: { label: 'Performed with major challenges', color: '#ff9f1c' },
  U: { label: 'Unable to be performed', color: '#ff3b5c' },
};
export const ACTION_STATUS = { open: 'Open', doing: 'In progress', done: 'Done', dropped: 'Dropped' };
export const SOURCES = { aar: 'After-action report', meeting: 'Meeting', plan: 'Plan review', other: 'Other' };
export const STATE_TEXT = { overdue: 'Overdue', soon: 'Due within 14 days', ok: 'On track', nodue: 'No due date', done: 'Done', dropped: 'Dropped' };
export const SRC_LABEL = { log: 'Log', decision: 'Decision', request: 'Request', task: 'Task', message: 'Message', period: 'Operational Period', incident: 'Incident', added: 'Added' };

/** Local calendar date (YYYY-MM-DD) of a time. */
export function localDate(t) { const d = new Date(t); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); }
/** Whole days from today (local) to the due date; negative when past. */
export function daysUntil(due, now = Date.now()) {
  if (!due) return null;
  const a = Date.parse(`${localDate(now)}T00:00:00Z`), b = Date.parse(`${String(due).slice(0, 10)}T00:00:00Z`);
  return Math.round((b - a) / DAY);
}
/** Where a corrective action stands: done, dropped, overdue (past its due date), soon (within 14 days), ok, or nodue. */
export function actionState(due, status, now = Date.now()) {
  if (status === 'done') return 'done';
  if (status === 'dropped') return 'dropped';
  const d = daysUntil(due, now);
  if (d == null) return 'nodue';
  if (d < 0) return 'overdue';
  if (d <= 14) return 'soon';
  return 'ok';
}
/** Counts for the improvement plan. */
export function summarizeActions(actions, now = Date.now()) {
  const s = { total: 0, open: 0, doing: 0, done: 0, dropped: 0, overdue: 0, soon: 0, nodue: 0, bySource: {}, byOwner: {} };
  for (const a of actions || []) {
    s.total++; s[a.status] = (s[a.status] || 0) + 1;
    const st = actionState(a.due, a.status, now);
    if (st === 'overdue') s.overdue++; else if (st === 'soon') s.soon++; else if (st === 'nodue') s.nodue++;
    s.bySource[a.source || 'other'] = (s.bySource[a.source || 'other'] || 0) + 1;
    if (a.status === 'open' || a.status === 'doing') { const o = a.owner || 'No owner'; s.byOwner[o] = (s.byOwner[o] || 0) + 1; }
  }
  return s;
}
/** Sort: overdue first, then by due date (none last), then title. */
export function sortActions(actions, now = Date.now()) {
  const rank = { overdue: 0, soon: 1, ok: 2, nodue: 3, done: 4, dropped: 5 };
  return [...actions].sort((a, b) => rank[actionState(a.due, a.status, now)] - rank[actionState(b.due, b.status, now)] || String(a.due || '9999').localeCompare(String(b.due || '9999')) || String(a.title).localeCompare(String(b.title)));
}

const clip = (s, n = 300) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
/**
 * The incident timeline from what this device holds: Incident Log entries
 * (decisions, request and task actions are tagged), messages (subject only),
 * Operational Period starts, and the incident's own start and close.
 * `st` is store-like: { list(col, filter), get(col, id) }.
 * Field reports, reunification and other registrant data are not read, so
 * resident and caller details never reach the report.
 */
export function buildTimeline(st, incidentId) {
  if (!incidentId) return [];
  const out = [], inc = st.get('incidents', incidentId);
  if (inc) {
    const s = inc.startedAt || inc.createdAt;
    if (s) out.push({ at: s, src: 'incident', text: `Incident started: ${inc.name || 'Untitled incident'}${inc.type ? ` (${inc.type})` : ''}.`, by: '' });
    if (inc.closedAt) out.push({ at: inc.closedAt, src: 'incident', text: 'Incident closed.', by: '' });
  }
  for (const x of st.list('log', r => r.incidentId === incidentId)) {
    if (!x.at || !x.text) continue;
    const src = x.kind === 'decision' ? 'decision' : x.requestId ? 'request' : x.taskId ? 'task' : 'log';
    out.push({ at: x.at, src, text: clip(x.text), by: [x.from, x.fromPosition].filter(Boolean).join(', ') });
  }
  for (const m of st.list('messages', r => r.incidentId === incidentId)) {
    if (!m.at) continue;
    const subj = clip(m.subject || m.text, 140);
    out.push({ at: m.at, src: 'message', text: `${m.msgNo ? `Message #${m.msgNo}` : 'Message'} to ${(m.to || []).join(', ') || 'someone'}${subj ? `: ${subj}` : ''}`, by: m.from || '' });
  }
  for (const p of st.list('periods', r => r.incidentId === incidentId)) {
    if (!p.start) continue;
    out.push({ at: p.start, src: 'period', text: `Operational Period ${p.n} begins${p.end ? ` (to ${p.end.slice(0, 16).replace('T', ' ')})` : ''}.`, by: '' });
  }
  return out.sort((a, b) => String(a.at).localeCompare(String(b.at)));
}

/** Observations across the report, flattened, for the AAR/IP table and counts. */
export function observations(capabilities) {
  const out = [];
  for (const c of capabilities || []) for (const o of c.obs || []) out.push({ cap: c.cap, rating: c.rating || '', ...o });
  return out;
}
export function reportCounts(rep) {
  const ob = observations(rep?.capabilities);
  return { caps: (rep?.capabilities || []).length, strengths: ob.filter(o => o.kind === 'strength').length, areas: ob.filter(o => o.kind === 'area').length, timeline: (rep?.timeline || []).length };
}

const cell = (v) => { const s = v == null ? '' : String(v); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export const csv = (rows) => rows.map(r => r.map(cell).join(',')).join('\r\n');

export const ACTION_HEAD = ['Action', 'Status', 'State', 'Due', 'Done on', 'Owner', 'Capability', 'Area for improvement', 'Source', 'Report', 'Plan', 'Exercise', 'Notes'];
/** Improvement plan rows: one per corrective action. */
export function actionRows(actions, { aars = [], plans = [], now = Date.now() } = {}) {
  const A = new Map(aars.map(a => [a.id, a])), P = new Map(plans.map(p => [p.id, p]));
  return [ACTION_HEAD, ...actions.map(a => [a.title, ACTION_STATUS[a.status] || a.status, STATE_TEXT[actionState(a.due, a.status, now)], a.due || '', a.done_on || '', a.owner || '', a.capability || '', a.area || '', SOURCES[a.source] || a.source, A.get(a.aar_id)?.title || '', P.get(a.plan_id)?.title || '', a.exercise ? 'yes' : '', a.notes || ''])];
}
/** Report rows: the timeline, then the ratings and observations. */
export function reportRows(rep) {
  const rows = [['Report', rep.title], ['Incident', rep.incident_name || ''], ['Exercise', rep.exercise ? 'yes' : ''], ['Status', rep.status], [],
    ['Time', 'Source', 'Entry', 'By'], ...(rep.timeline || []).map(t => [t.at, SRC_LABEL[t.src] || t.src, t.text, t.by || '']), [],
    ['Capability', 'Rating', 'Kind', 'Observation', 'Analysis']];
  for (const c of rep.capabilities || []) {
    if (!(c.obs || []).length) rows.push([c.cap, RATINGS[c.rating]?.label || '', '', '', '']);
    for (const o of c.obs || []) rows.push([c.cap, RATINGS[c.rating]?.label || '', o.kind === 'strength' ? 'Strength' : 'Area for improvement', o.text || '', o.analysis || '']);
  }
  return rows;
}
