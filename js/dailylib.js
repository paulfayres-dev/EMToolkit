// Daily operations: the EOC sign-in sheet, the county event calendar, the
// day-to-day log for one day, and turning a daily item into an incident.
// Pure functions; the page keeps the records.

const DAY = 864e5;
const pad = (n) => String(n).padStart(2, '0');
/** Local calendar day of a time, as YYYY-MM-DD. */
export const dayOf = (t = Date.now()) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
/** Start and end (ms) of a local calendar day. */
export function dayRange(day) { const s = new Date(`${day}T00:00`).getTime(); const e = new Date(s); e.setDate(e.getDate() + 1); return { from: s, to: e.getTime() }; }

export const SIGNIN_ROLES = { staff: 'EOC staff', agency: 'Agency representative', visitor: 'Visitor' };

/** Sign-in entries for a day, in order of arrival, with who is still in. */
export function signinsOn(list, day) {
  return list.filter(s => !s.deletedAt && s.day === day).sort((a, b) => String(a.in).localeCompare(String(b.in)))
    .map(s => ({ ...s, still: !s.out, hours: s.out ? Math.round((Date.parse(s.out) - Date.parse(s.in)) / 36e5 * 10) / 10 : null }));
}
export function signinProblem(s) {
  if (!s.name?.trim()) return 'Give the name.';
  if (!s.in || !Number.isFinite(Date.parse(s.in))) return 'Give the time in.';
  if (s.out && Date.parse(s.out) < Date.parse(s.in)) return 'Time out is before time in.';
  return '';
}

/** Events that touch the given span, soonest first. */
export function eventsBetween(list, from, to) {
  return list.filter(e => !e.deletedAt && Date.parse(e.start) < to && Date.parse(e.end || e.start) >= from).sort((a, b) => String(a.start).localeCompare(String(b.start)));
}
export function eventProblem(e) {
  if (!e.title?.trim() || e.title.trim().length < 3) return 'Name the event.';
  if (!Number.isFinite(Date.parse(e.start))) return 'Give the start.';
  if (e.end && Date.parse(e.end) < Date.parse(e.start)) return 'The end is before the start.';
  if (e.attendance !== '' && e.attendance != null && !(+e.attendance >= 0)) return 'Expected attendance is a number.';
  return '';
}
/** Upcoming events in the next `days`, plus any happening now. */
export const upcoming = (list, now = Date.now(), days = 30) => eventsBetween(list, now, now + days * DAY);

/** Day-to-day log entries (no incident) for a local day, oldest first. */
export function dailyLogOn(log, day) {
  const { from, to } = dayRange(day);
  return log.filter(x => !x.deletedAt && !x.incidentId && Date.parse(x.at) >= from && Date.parse(x.at) < to).sort((a, b) => String(a.at).localeCompare(String(b.at)));
}

/** A day-to-day log entry written the same way the header's "Log activity" writes one. */
export function dailyEntry({ text, mode = 'note', at = new Date().toISOString(), from = '', fromPosition = '' }) {
  return { kind: 'activity', mode, text: String(text || '').trim(), html: '', with: '', withList: [], at, incidentId: null, exercise: false, key: false, from, fromPosition };
}

/** Guess the incident type from words in the text; the person can change it on the Incident Log. */
export function guessType(text, types) {
  const t = String(text || '').toLowerCase();
  const rules = [[/tornado|funnel/, 'Tornado'], [/flood|high water|low.water|crossing/, 'Flood'], [/ice|snow|sleet|freez|winter/, 'Winter storm'], [/hurricane|tropical/, 'Hurricane / tropical'],
    [/grass fire|brush fire|wildfire|wildland|red flag/, 'Wildland fire'], [/hazmat|spill|leak|chemical|tanker|pipeline|gas odor/, 'Hazmat'], [/earthquake|quake/, 'Earthquake'], [/storm|hail|wind|thunder|lightning/, 'Severe weather']];
  for (const [re, ty] of rules) if (re.test(t) && types.includes(ty)) return ty;
  return types.includes('Other') ? 'Other' : types[0];
}

/**
 * A new incident from daily items, shaped as the Incident Log saves one, and copies of the
 * chosen day-to-day log entries filed under it. The originals stay in the daily log.
 * source: { name, type, startedAt, exercise } ; entries: daily log entries to carry over.
 */
export function incidentFromDaily({ name, type, startedAt, exercise = false, city = '', county = '', state = '' }, entries = [], { by = '', note = '' } = {}) {
  const incident = { nextSeq: 1, nextMsg: 1, name: String(name || '').trim() || `Incident ${new Date(startedAt || Date.now()).toLocaleDateString('en-US')}`, number: '', type,
    city, county, state, startedAt: new Date(Date.parse(startedAt) || Date.now()).toISOString(), status: 'active', phase: 'response', exercise: !!exercise, fromDaily: true };
  const copies = entries.map(x => ({ kind: x.kind || 'update', mode: x.mode || '', text: `[From daily operations] ${x.text}`, at: x.at, from: x.from || '', fromPosition: x.fromPosition || '', exercise: !!exercise, copiedFrom: x.id || null }));
  const start = { kind: 'action', text: `Incident started from daily operations${by ? ` by ${by}` : ''}${note ? `: ${note}` : ''}.${copies.length ? ` ${copies.length} daily log entr${copies.length === 1 ? 'y' : 'ies'} copied in; the originals stay in the daily log.` : ''}`,
    at: new Date().toISOString(), from: by, fromPosition: '', auto: true, exercise: !!exercise };
  return { incident, log: [...copies, start] };
}

export function csv(rows) { return rows.map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n'); }
