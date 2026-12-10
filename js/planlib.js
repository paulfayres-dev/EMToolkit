// Plans & Reviews: pure helpers for review dates, versions, continuity
// (COOP) readiness and CSV. No DOM, no server: easy to test.

export const PLAN_KINDS = {
  eop: 'Emergency Operations Plan', annex: 'Annex', coop: 'Continuity (COOP)', building: 'Building plan',
  sop: 'SOP or procedure', hmp: 'Hazard mitigation plan', other: 'Other',
};
export const REVIEW = {
  overdue: { label: 'Review overdue', color: '#ff3b5c' },
  soon: { label: 'Review due soon', color: '#ffd23f' },
  never: { label: 'Never reviewed', color: '#ff9f1c' },
  ok: { label: 'Up to date', color: '#2ee6a6' },
};
export const ACTION_STATUS = { open: 'Open', doing: 'In progress', done: 'Done', dropped: 'Dropped' };
export const PRIORITY = { 1: '1: within 12 hours', 2: '2: within 1 day', 3: '3: within 1 week', 4: '4: within 30 days' };

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const parseDay = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || '')); return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : null; };

/** Add whole months to a YYYY-MM-DD date, holding to the end of a shorter month (Jan 31 + 1 = Feb 28 or 29). */
export function addMonths(day, months) {
  const d = parseDay(day); if (!d) return '';
  const y = d.getUTCFullYear(), m = d.getUTCMonth() + (+months || 0), want = d.getUTCDate();
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return ymd(new Date(Date.UTC(y, m, Math.min(want, last))));
}
/** Whole days from today to a date (negative when past). */
export function daysUntil(day, today) {
  const a = parseDay(today), b = parseDay(day); if (!a || !b) return null;
  return Math.round((b - a) / 86400000);
}
/** Today in local time as YYYY-MM-DD. */
export function localToday(t = Date.now()) { const d = new Date(t); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); }

/** When the next review falls: the stored date, or the approval or last review plus the interval. */
export function nextReview(p) {
  if (p.next_review) return p.next_review;
  const from = p.last_review || p.approved_on;
  return from ? addMonths(from, p.review_months || 6) : '';
}
/** Review state of a plan today: overdue, soon (within 30 days), ok, or never (no review or approval date). */
export function reviewState(p, today, soonDays = 30) {
  const due = nextReview(p);
  if (!due) return { state: 'never', due: '', days: null };
  const days = daysUntil(due, today);
  return { state: days < 0 ? 'overdue' : days <= soonDays ? 'soon' : 'ok', due, days };
}
/** The fields to save when a plan is marked reviewed today. */
export function markReviewed(p, today) {
  return { last_review: today, next_review: addMonths(today, p.review_months || 6) };
}
/** Suggest the next version number: 2 -> 3, 2.1 -> 2.2, v1.9 -> v1.10, blank -> 1.0. */
export function nextVersion(v) {
  const s = String(v || '').trim();
  if (!s) return '1.0';
  const m = /^(.*?)(\d+)(\D*)$/.exec(s);
  return m ? `${m[1]}${+m[2] + 1}${m[3]}` : `${s}.1`;
}
/** The fields to save for a new version, with the history kept newest last. */
export function addVersion(p, { v, on, by, note }) {
  const versions = [...(p.versions || []), { v, on, by: by || '', note: note || '' }];
  return { version: v, versions };
}

/** Corrective actions that are still open, and of those the ones past due. */
export function openActions(actions, today) {
  const open = (actions || []).filter(a => !a.deleted_at && (a.status === 'open' || a.status === 'doing'));
  return { open, overdue: open.filter(a => a.due && a.due < today) };
}

// ── continuity ──────────────────────────────────────────────────────────
export const EMPTY_COOP = { functions: [], sites: [], succession: [], delegations: [], records: [] };
export function coopOf(p) { const c = p?.coop || {}; return { ...EMPTY_COOP, ...Object.fromEntries(Object.keys(EMPTY_COOP).map(k => [k, Array.isArray(c[k]) ? c[k] : []])) }; }
const norm = (s) => String(s || '').trim().toLowerCase();
const hasRto = (f) => f.rto_hours !== '' && f.rto_hours != null && Number.isFinite(+f.rto_hours) && +f.rto_hours >= 0;

/** What one essential function is missing: an RTO, an alternate site, a dependency, and a successor or delegation for its lead position. */
export function functionGaps(f, coop) {
  const gaps = [];
  if (!hasRto(f)) gaps.push('recovery time (RTO)');
  if (!String(f.alt_site || '').trim()) gaps.push('alternate site');
  if (!(f.dependencies || []).some(d => String(d).trim())) gaps.push('dependencies');
  const lead = norm(f.lead);
  const covered = lead && ((coop.succession || []).some(s => norm(s.position) === lead && (s.successors || []).some(x => String(x).trim()))
    || (coop.delegations || []).some(d => norm(d.authority) === lead || norm(d.to) === lead));
  if (!covered) gaps.push(lead ? `successor or delegation for ${f.lead}` : 'lead position');
  return gaps;
}
/** Continuity readiness: the share of essential functions with nothing missing (0 to 100), or null with no functions. */
export function coopScore(coopIn) {
  const coop = { ...EMPTY_COOP, ...(coopIn || {}) }, F = coop.functions || [];
  if (!F.length) return null;
  return Math.round(100 * F.filter(f => !functionGaps(f, coop).length).length / F.length);
}
/** Every gap, by function, plus plan-wide gaps (no sites, no vital records). */
export function coopGaps(coopIn) {
  const coop = { ...EMPTY_COOP, ...(coopIn || {}) }, out = [];
  if (!coop.functions.length) out.push({ fn: '', gap: 'No essential functions listed' });
  for (const f of coop.functions) for (const g of functionGaps(f, coop)) out.push({ fn: f.name, gap: g });
  if (!coop.sites.length) out.push({ fn: '', gap: 'No alternate sites listed' });
  else if (!coop.sites.some(s => s.ready)) out.push({ fn: '', gap: 'No alternate site marked ready' });
  if (!coop.records.length) out.push({ fn: '', gap: 'No vital records listed' });
  return out;
}
/** Functions in recovery order: shortest RTO first, then priority, then name; no RTO goes last. */
export function byRto(functions) {
  return [...(functions || [])].sort((a, b) => (hasRto(a) ? +a.rto_hours : Infinity) - (hasRto(b) ? +b.rto_hours : Infinity) || (+a.priority || 9) - (+b.priority || 9) || String(a.name).localeCompare(String(b.name)));
}
/** Split a comma or line separated list into clean items. */
export const splitList = (s) => [...new Set(String(s || '').split(/[,\n]/).map(x => x.trim()).filter(Boolean))];

export function csv(rows) { return rows.map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n'); }
