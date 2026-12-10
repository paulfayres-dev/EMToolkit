// Readiness: pure helpers for qualification dates, required qualifications,
// on-call shifts and minimum staffing, training and exercise attendance and
// hours, callouts with responses and escalation, and shared locations.
// No storage or network here, so the rules can be tested on their own.

export const DAY = 86400000;
export const SEVERITY = {
  info: { label: 'Information', color: '#4ea8ff' },
  standby: { label: 'Stand by', color: '#ffd23f' },
  respond: { label: 'Respond', color: '#ff9f1c' },
  critical: { label: 'Critical', color: '#ff3b5c' },
};
export const TRAIN_KINDS = { training: 'Training', exercise: 'Exercise', drill: 'Drill', meeting: 'Meeting', incident: 'Incident', event: 'Event' };
export const ATTEND = { invited: 'Invited', attending: 'Attending', attended: 'Attended', absent: 'Absent' };
export const OPTION_SETS = {
  respond: ['Responding', 'Delayed', 'Not available'],
  standby: ['Available', 'Not available'],
  info: ['Received'],
};

const day = (d) => String(d || '').slice(0, 10);
const ms = (d) => (d instanceof Date ? d.getTime() : typeof d === 'number' ? d : Date.parse(d));
const addMonths = (iso, m) => { const d = new Date(`${day(iso)}T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() + m); return d.toISOString().slice(0, 10); };
export { addMonths };

// ── qualifications ──────────────────────────────────────────────────────
/** State of one qualification a person holds: ok, soon (within the reminder window), expired, or nodate. */
export function qualState(person, code, defs = [], now = Date.now()) {
  const def = defs.find(d => d.code === code), qd = person?.qual_dates?.[code] || {};
  let exp = qd.expires || '';
  if (!exp && qd.issued && def?.months) exp = addMonths(qd.issued, def.months);
  if (!exp) return { code, state: def?.months ? 'nodate' : 'ok', expires: '', issued: qd.issued || '' };
  const left = Math.floor((ms(`${exp}T23:59:59`) - ms(now)) / DAY);
  const remind = def?.remind_days ?? 30;
  return { code, expires: exp, issued: qd.issued || '', daysLeft: left, state: left < 0 ? 'expired' : left <= remind ? 'soon' : 'ok' };
}
/** Holds the qualification and it has not expired. */
export const holds = (p, code, defs, now) => (p?.quals || []).includes(code) && qualState(p, code, defs, now).state !== 'expired';

/** Everyone's qualifications that are expired, due soon, or need a date, soonest first. */
export function qualAlerts(people, defs = [], now = Date.now()) {
  const out = [];
  for (const p of people) for (const code of p.quals || []) {
    const s = qualState(p, code, defs, now);
    if (s.state !== 'ok') out.push({ person: p, ...s });
  }
  const rank = { expired: 0, soon: 1, nodate: 2 };
  return out.sort((a, b) => rank[a.state] - rank[b.state] || (a.daysLeft ?? 1e9) - (b.daysLeft ?? 1e9) || a.person.name.localeCompare(b.person.name));
}

/** People missing a qualification their group requires (rule kind 'require'). */
export function missingRequired(people, rules = [], defs = [], now = Date.now()) {
  const out = [];
  for (const r of rules.filter(x => x.kind === 'require' && x.qual && !x.deleted_at)) {
    for (const p of people) {
      if (r.grp && !(p.groups || []).includes(r.grp)) continue;
      if (!holds(p, r.qual, defs, now)) out.push({ person: p, qual: r.qual, grp: r.grp, why: (p.quals || []).includes(r.qual) ? 'expired' : 'missing' });
    }
  }
  return out;
}

// ── shifts and on call ──────────────────────────────────────────────────
/** Each time a shift happens that overlaps [from, to): one-off, daily or weekly until its end date. */
export function occurrences(shift, from, to) {
  const s0 = ms(shift.starts), e0 = ms(shift.ends), len = e0 - s0, f = ms(from), t = ms(to);
  const step = shift.repeat === 'daily' ? DAY : shift.repeat === 'weekly' ? 7 * DAY : 0;
  if (!step) return s0 < t && e0 > f ? [{ starts: s0, ends: e0, shift }] : [];
  const until = shift.repeat_until ? ms(`${day(shift.repeat_until)}T23:59:59`) : Infinity;
  const out = [];
  let k = Math.max(0, Math.floor((f - e0) / step));
  for (let i = 0; i < 1000; i++, k++) {
    const s = s0 + k * step;
    if (s >= t || s > until) break;
    if (s + len > f) out.push({ starts: s, ends: s + len, shift });
  }
  return out;
}
/** Person ids on call at time t. */
export function onCallAt(shifts, t = Date.now()) {
  const x = ms(t), ids = new Set();
  for (const s of shifts) if (!s.deleted_at && occurrences(s, x, x + 1).length) ids.add(s.person_id);
  return ids;
}
const ruleMatch = (r, p, defs, now) => (!r.grp || (p.groups || []).includes(r.grp)) && (!r.qual || holds(p, r.qual, defs, now));
export const ruleLabel = (r) => [r.grp ? `group ${r.grp}` : '', r.qual ? `holding ${r.qual}` : ''].filter(Boolean).join(', ') || 'team-wide';

/** How many on call meet each minimum rule at time t. */
export function coverageAt(people, shifts, rules, defs = [], t = Date.now()) {
  const on = onCallAt(shifts, t), avail = people.filter(p => on.has(p.id) && p.status !== 'unavailable');
  return rules.filter(r => r.kind === 'min' && !r.deleted_at).map(r => {
    const who = avail.filter(p => ruleMatch(r, p, defs, t));
    return { rule: r, have: who.length, need: r.min, who, short: who.length < r.min };
  });
}

/** Periods in [from, to) when a minimum staffing rule is not met. Checked at every shift change. */
export function staffingGaps(people, shifts, rules, defs = [], from = Date.now(), to = Date.now() + 7 * DAY) {
  const f = ms(from), t = ms(to), mins = rules.filter(r => r.kind === 'min' && !r.deleted_at);
  if (!mins.length) return [];
  const pts = new Set([f]);
  for (const s of shifts) if (!s.deleted_at) for (const o of occurrences(s, f, t)) { if (o.starts > f) pts.add(o.starts); if (o.ends < t) pts.add(o.ends); }
  const times = [...pts].sort((a, b) => a - b);
  const gaps = [];
  for (const r of mins) {
    let open = null;
    times.forEach((x, i) => {
      const c = coverageAt(people, shifts, [r], defs, x)[0], end = times[i + 1] ?? t;
      if (c.short) {
        if (open && open.have === c.have) open.to = end;
        else { if (open) gaps.push(open); open = { rule: r, from: x, to: end, have: c.have, need: r.min }; }
      } else if (open) { gaps.push(open); open = null; }
    });
    if (open) gaps.push(open);
  }
  return gaps.sort((a, b) => a.from - b.from);
}

// ── trainings, exercises and hours ─────────────────────────────────────
export const trainHours = (tr) => Math.round(((ms(tr.ends) - ms(tr.starts)) / 3600000) * 100) / 100;
/** Hours each person attended in [from, to), split by kind. */
export function hoursByPerson(trainings, from = 0, to = Infinity) {
  const out = {};
  for (const tr of trainings) {
    if (tr.deleted_at) continue;
    const s = ms(tr.starts); if (s < ms(from) || s >= ms(to)) continue;
    for (const a of tr.attendance || []) {
      if (a.status !== 'attended') continue;
      const h = Number(a.hours ?? trainHours(tr)) || 0, o = out[a.person_id] ||= { total: 0, count: 0, byKind: {} };
      o.total += h; o.count++; o.byKind[tr.kind] = (o.byKind[tr.kind] || 0) + h;
    }
  }
  for (const o of Object.values(out)) o.total = Math.round(o.total * 100) / 100;
  return out;
}
export function attendSummary(tr) {
  const c = { invited: 0, attending: 0, attended: 0, absent: 0 };
  for (const a of tr.attendance || []) c[a.status] = (c[a.status] || 0) + 1;
  return c;
}
/** On approval: the qualification and dates each attendee earns. Returns [{id, quals, qual_dates}] changes only. */
export function grantsFromTraining(tr, people, defs = []) {
  if (!tr.qual) return [];
  const def = defs.find(d => d.code === tr.qual), issued = day(tr.ends || tr.starts);
  const exp = def?.months ? addMonths(issued, def.months) : '';
  const out = [];
  for (const a of tr.attendance || []) {
    if (a.status !== 'attended') continue;
    const p = people.find(x => x.id === a.person_id); if (!p) continue;
    const cur = p.qual_dates?.[tr.qual];
    if (cur?.issued && cur.issued >= issued) continue;   // already has a newer one
    out.push({ id: p.id, quals: [...new Set([...(p.quals || []), tr.qual])], qual_dates: { ...(p.qual_dates || {}), [tr.qual]: { issued, ...(exp ? { expires: exp } : {}) } } });
  }
  return out;
}

// ── callouts ────────────────────────────────────────────────────────────
/** People a callout goes to: anyone in a chosen group or holding a chosen qualification (or everyone if none chosen), limited to on call if asked, plus people named. */
export function recipients(targets = {}, people, shifts = [], defs = [], now = Date.now()) {
  const g = targets.groups || [], q = targets.quals || [], named = new Set(targets.people || []);
  const on = targets.oncall ? onCallAt(shifts, now) : null;
  const pool = people.filter(p => !p.deleted_at);
  const wide = !g.length && !q.length && !named.size;
  return pool.filter(p => {
    if (named.has(p.id)) return true;
    const hit = wide || (p.groups || []).some(x => g.includes(x)) || q.some(c => holds(p, c, defs, now));
    if (!hit || (!g.length && !q.length && !wide)) return false;
    return !on || on.has(p.id);
  }).map(p => p.id);
}
/** Who answered what, who has not, and who to chase once the escalation time has passed. */
export function calloutStatus(c, now = Date.now()) {
  const res = c.responses || {}, counts = Object.fromEntries((c.options || []).map(o => [o, 0]));
  const none = [];
  for (const id of c.recipients || []) { const r = res[id]; if (r) counts[r.r] = (counts[r.r] || 0) + 1; else none.push(id); }
  const age = (ms(now) - ms(c.created_at)) / 60000;
  const escalate = !c.closed_at && c.escalate_min > 0 && age >= c.escalate_min && none.length > 0;
  return { counts, none, answered: (c.recipients || []).length - none.length, total: (c.recipients || []).length, ageMin: Math.floor(age), escalate, escalateIn: c.escalate_min > 0 ? Math.max(0, Math.ceil(c.escalate_min - age)) : null };
}
/** The text to send by phone or email. Exercises say so first. */
export function calloutText(c, link = '') {
  const sev = SEVERITY[c.severity]?.label || 'Respond';
  return [`${c.exercise ? 'EXERCISE EXERCISE EXERCISE. ' : ''}${sev.toUpperCase()}: ${c.title}`, c.body, `Answer: ${(c.options || []).join(' / ')}`, link ? `Reply here: ${link}` : ''].filter(Boolean).join('\n');
}
/** Digits for an sms: or tel: link (US numbers get +1). Empty when not a usable number. */
export function phoneDigits(p) {
  const d = String(p || '').replace(/[^\d+]/g, '');
  if (/^\+\d{8,15}$/.test(d)) return d;
  const n = d.replace(/\D/g, '');
  if (n.length === 10) return `+1${n}`;
  if (n.length === 11 && n[0] === '1') return `+${n}`;
  return '';
}
export function smsLink(phone, text) { const n = phoneDigits(phone); return n ? `sms:${n}?&body=${encodeURIComponent(text)}` : ''; }
export function mailLink(emails, subject, text) { const e = emails.filter(Boolean); return e.length ? `mailto:?bcc=${e.map(encodeURIComponent).join(',')}&subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}` : ''; }

// ── shared locations ───────────────────────────────────────────────────
export const STALE_MIN = 15;
export const locAge = (l, now = Date.now()) => Math.floor((ms(now) - ms(l.at)) / 60000);
export const locStale = (l, now = Date.now()) => locAge(l, now) >= STALE_MIN;
/** Miles between two points (haversine). */
export function miles(a, b) {
  const R = 3958.8, r = (x) => (x * Math.PI) / 180;
  const dLa = r(b.lat - a.lat), dLo = r(b.lon - a.lon);
  const h = Math.sin(dLa / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLo / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
/** Send a new position only when it moved this far or this long passed. */
export function shouldSend(last, next, now = Date.now(), { minMiles = 0.03, maxMin = 2 } = {}) {
  if (!last) return true;
  return miles(last, next) >= minMiles || (ms(now) - ms(last.at)) / 60000 >= maxMin;
}

// ── CSV ────────────────────────────────────────────────────────────────
const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
export const csv = (rows) => rows.map(r => r.map(q).join(',')).join('\n');

// ── links between pages, check-in and sign-in sheets ─────────────────────
/**
 * Link that opens Readiness with a new callout form filled in (the user still
 * picks who it goes to and records it). Format shared with Plays and Volunteers:
 * readiness.html?callout=new&title=<t>&incident=<id>&exercise=1&groups=<g1,g2>
 */
export function calloutLink({ title = '', incident = '', exercise = false, groups = [] } = {}, base = 'readiness.html') {
  const q = new URLSearchParams({ callout: 'new' });
  if (title) q.set('title', title);
  if (incident) q.set('incident', incident);
  if (exercise) q.set('exercise', '1');
  const g = (Array.isArray(groups) ? groups : String(groups).split(',')).map(x => String(x).trim()).filter(Boolean);
  if (g.length) q.set('groups', g.join(','));
  return `${base}?${q}`;
}
/** What a Readiness URL asks for: a prefilled callout, a check-in, or a tab. */
export function readParams(search) {
  const q = new URLSearchParams(search || '');
  const out = { tab: q.get('tab') || '', checkin: q.get('checkin') || '', callout: null };
  if (q.get('callout') === 'new') out.callout = { title: (q.get('title') || '').slice(0, 200), incident: (q.get('incident') || '').slice(0, 200), exercise: q.get('exercise') === '1', groups: (q.get('groups') || '').split(',').map(x => x.trim()).filter(Boolean) };
  return out;
}
/** Rows for a printed sign-in sheet: everyone invited or attending, by name, then blank lines. */
export function sheetRows(tr, nameOf = (id) => id, blanks = 10) {
  const named = (tr.attendance || []).filter(a => a.status !== 'absent').map(a => nameOf(a.person_id)).filter(Boolean).sort((a, b) => a.localeCompare(b));
  return [...named, ...Array(Math.max(0, blanks)).fill('')];
}
