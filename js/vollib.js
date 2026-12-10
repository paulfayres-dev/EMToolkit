// Volunteers and CERT: pure helpers. Volunteers are people on the shared
// roster with kind 'volunteer'. Credentials use the Readiness rules; this adds
// the volunteer status, background check age and hours by person, month and
// incident.
import { qualState, DAY } from './readinesslib.js';
export { calloutLink, csv } from './readinesslib.js';

export const VOL_STATUS = { applied: 'Applied', active: 'Active', inactive: 'Inactive' };
export const VOL_COLOR = { applied: '#ffd23f', active: '#2ee6a6', inactive: '#6b7a8c' };
export const BG_MONTHS = 24;

const ms = (t) => (typeof t === 'number' ? t : Date.parse(t));
const r2 = (x) => Math.round(x * 100) / 100;

/** Age of the last background check: ok, due (older than `months`), or none on file. */
export function bgState(p, months = BG_MONTHS, now = Date.now()) {
  if (!p.background_on) return { state: 'none', months: null };
  const age = (ms(now) - ms(`${p.background_on}T00:00:00`)) / (DAY * 30.4375);
  return { state: age > months ? 'due' : 'ok', months: Math.floor(age) };
}

/** Counts for the top of the page. */
export function volSummary(vols, defs = [], hours = [], { months = BG_MONTHS, now = Date.now() } = {}) {
  const live = vols.filter(v => !v.deleted_at), act = live.filter(v => v.vol_status === 'active');
  const cred = { expired: 0, soon: 0 };
  for (const v of act) for (const k of v.quals || []) { const s = qualState(v, k, defs, now).state; if (s === 'expired') cred.expired++; else if (s === 'soon') cred.soon++; }
  const ym = new Date(ms(now)).toISOString().slice(0, 7);
  const h = hours.filter(x => !x.deleted_at);
  return {
    active: act.length, applied: live.filter(v => v.vol_status === 'applied').length, inactive: live.filter(v => v.vol_status === 'inactive').length,
    credExpired: cred.expired, credSoon: cred.soon,
    bgDue: act.filter(v => bgState(v, months, now).state !== 'ok').length,
    hoursMonth: r2(h.filter(x => String(x.day).slice(0, 7) === ym).reduce((s, x) => s + +x.hours, 0)),
    unapproved: h.filter(x => !x.approved_at).length,
  };
}

/** Hours rows that match the filters (person id, 'YYYY-MM' month, incident id or name). */
export function filterHours(rows, { person = '', month = '', incident = '' } = {}) {
  return rows.filter(x => !x.deleted_at && (!person || x.person_id === person) && (!month || String(x.day).slice(0, 7) === month) && (!incident || x.incident === incident || x.incident_name === incident));
}

/** Totals by person, month and incident; approved and waiting. */
export function hoursTotals(rows) {
  const out = { total: 0, approved: 0, waiting: 0, byPerson: {}, byMonth: {}, byIncident: {} };
  const add = (o, k, v) => { o[k] = r2((o[k] || 0) + v); };
  for (const x of rows.filter(r => !r.deleted_at)) {
    const h = +x.hours || 0;
    out.total += h; if (x.approved_at) out.approved += h; else out.waiting += h;
    add(out.byPerson, x.person_id, h); add(out.byMonth, String(x.day).slice(0, 7), h); add(out.byIncident, x.incident_name || (x.incident ? 'Incident' : 'No incident'), h);
  }
  out.total = r2(out.total); out.approved = r2(out.approved); out.waiting = r2(out.waiting);
  return out;
}

/** Check one hours entry before saving; returns a problem or ''. */
export function hoursProblem(h, now = Date.now()) {
  if (!h.person_id) return 'Pick the volunteer.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(h.day || '')) return 'Give the day.';
  if (ms(`${h.day}T00:00:00`) > ms(now) + DAY) return 'The day is in the future.';
  const n = +h.hours;
  if (!(n > 0)) return 'Give the hours.';
  if (n > 24) return 'No more than 24 hours in one day.';
  return '';
}
