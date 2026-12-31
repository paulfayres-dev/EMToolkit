// The daily department check-in form's rules, shared by the no-login page
// (checkin.html) and the county board (wfready.html). Kept small and free of
// other imports so the phone page loads fast. The server
// (wf_submit_checkin, migration 0010) checks the same things again.

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/** What a unit is, for county totals. Types are free text (NIMS or NWCG type names). */
export const UNIT_KINDS = {
  engine: { label: 'Engine', types: ['Type 1', 'Type 2', 'Type 3', 'Type 4', 'Type 5', 'Type 6', 'Type 7'] },
  brush: { label: 'Brush truck', types: ['Type 5', 'Type 6', 'Type 7'] },
  tender: { label: 'Water tender', types: ['Support Type 1', 'Support Type 2', 'Tactical Type 1', 'Tactical Type 2'] },
  dozer: { label: 'Dozer', types: ['Type 1', 'Type 2', 'Type 3'] },
  grader: { label: 'Road grader', types: [] },
  utv: { label: 'UTV or skid unit', types: [] },
  command: { label: 'Command or chief', types: [] },
  other: { label: 'Other', types: [] },
};
export const UNIT_STATUS = {
  in_service: { label: 'In service', short: 'In', cls: 'in' },
  out_of_service: { label: 'Out of service', short: 'Out', cls: 'out' },
  committed: { label: 'Committed', short: 'Committed', cls: 'com' },
};
export const DEFAULT_QUALS = ['FFT2', 'FFT1', 'ENGB', 'ICT5', 'ICT4', 'Wildland trained'];

/** Guess a unit kind from its name or type text. */
export function kindOf(text = '') {
  const s = String(text).toLowerCase();
  if (/brush|booster|type ?[5-7]\b/.test(s)) return 'brush';
  if (/tender|tanker/.test(s)) return 'tender';
  if (/dozer/.test(s)) return 'dozer';
  if (/grader|maintainer/.test(s)) return 'grader';
  if (/utv|skid|gator/.test(s)) return 'utv';
  if (/engine|pumper|quint/.test(s)) return 'engine';
  if (/command|chief|batt/.test(s)) return 'command';
  return 'other';
}
/** "1800", "18:00", "6:00" to "18:00"; "" stays ""; anything else null. */
export function parseTime(s) {
  const t = String(s ?? '').trim();
  if (!t) return '';
  const m = t.match(/^([01]?\d|2[0-3]):?([0-5]\d)$/);
  return m ? `${m[1].padStart(2, '0')}:${m[2]}` : null;
}
/** Check a check-in before it is sent, with the server's rules. Returns a message or ''. */
export function checkinProblem(p = {}) {
  const name = String(p.name || '').trim();
  if (name.length < 2) return 'Type your name.';
  if (name.length > 120) return 'Your name is too long.';
  if ((p.units || []).length > 80) return 'Send at most 80 units.';
  for (const u of p.units || []) {
    const n = String(u.unit || '').trim();
    if (!n || n.length > 40) return 'Each unit needs a name of 40 characters or less.';
    if (!UNIT_STATUS[u.status]) return `Pick In service, Out of service or Committed for ${n}.`;
    if ((u.reason || '').length > 200) return `The reason for ${n} is too long.`;
  }
  const a = p.staffing?.available;
  if (a != null && a !== '' && !(Number.isInteger(+a) && +a >= 0 && +a <= 999)) return 'People available must be a whole number from 0 to 999.';
  for (const [q, n] of Object.entries(p.staffing?.quals || {})) if (!(Number.isInteger(+n) && +n >= 0 && +n <= 999)) return `The ${q} count must be a whole number from 0 to 999.`;
  if (parseTime(p.available_until) === null) return 'Available until must be a time like 18:00.';
  if ((p.note || '').length > 1000) return 'The note is too long (1,000 characters at most).';
  return '';
}
/** The payload wf_submit_checkin takes, cleaned: numbers as numbers, blank counts dropped. */
export function checkinPayload({ name = '', units = [], available = '', quals = {}, availableUntil = '', note = '', exercise = false } = {}) {
  const q = {};
  for (const [k, v] of Object.entries(quals)) if (v !== '' && v != null && isFinite(+v)) q[k] = +v;
  const staffing = { ...(available !== '' && available != null && isFinite(+available) ? { available: +available } : {}), ...(Object.keys(q).length ? { quals: q } : {}) };
  const t = parseTime(availableUntil);
  return {
    name: String(name).trim(), note: String(note).trim(), available_until: t ?? String(availableUntil).trim(), exercise: !!exercise, staffing,
    units: units.map(u => ({ unit: String(u.unit || '').trim(), kind: u.kind || '', type: u.type || '', status: u.status,
      ...(u.status === 'out_of_service' && u.reason ? { reason: String(u.reason).trim() } : {}), ...(u.added ? { added: true } : {}) })),
  };
}
/** Words for a server error a person can act on. */
export function friendlyError(msg = '') {
  const m = String(msg);
  if (/failed to fetch|networkerror|load failed|network request failed|could not connect/i.test(m)) return 'No connection. Check the signal and try again; nothing was sent.';
  return m.replace(/^.*?ERROR:\s*/, '') || 'Something went wrong; nothing was sent.';
}
