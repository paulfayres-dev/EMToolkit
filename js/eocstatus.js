// EOC status: the activation level the EOC Director sets, shown to everyone
// (the header chip on every page, the Policy Room and the situational
// awareness dashboards), and the Operational Period the situational
// awareness view looks across.
//
// Levels follow the NIMS EOC activation levels (FEMA IS-700.B, Lesson 5):
// 3 Normal Operations / Steady-State, 2 Enhanced Steady-State / Partial
// Activation, 1 Full Activation. The Texas State Operations Center readiness
// level (IV to I, set at the Governor's direction) can be noted beside it.
import * as store from './store.js';
import { agency } from './agency.js';
import { currentPeriodOf } from './periods.js';

const H = 3600000;
export const LEVELS = {
  normal: { n: 3, label: 'Normal Operations / Steady-State', short: 'Normal operations', color: '#2ee6a6',
    means: 'No incident or specific risk identified. Routine watch, planning and coordination.' },
  partial: { n: 2, label: 'Enhanced Steady-State / Partial Activation', short: 'Partial activation', color: '#ffd166',
    means: 'Some EOC team members are activated to monitor a credible threat, risk or hazard, or to support the response to a new and possibly growing incident. Others stand by.' },
  full: { n: 1, label: 'Full Activation', short: 'Full activation', color: '#ff3b5c',
    means: 'The EOC team, including people from all assisting agencies, is activated to support the response to a major incident or credible threat.' },
};
export const LEVEL_ORDER = ['normal', 'partial', 'full'];
/** Texas SOC readiness levels, by name only (TDEM situation reports). */
export const TX_SOC = {
  '': 'Not noted',
  4: 'Level IV: Normal Conditions',
  3: 'Level III: Increased Readiness',
  2: 'Level II: Escalated Response',
  1: 'Level I: Emergency Conditions',
};
export const levelText = (k) => { const L = LEVELS[k] || LEVELS.normal; return `Level ${L.n}: ${L.label}`; };

const NORMAL = { level: 'normal', at: null, by: '', note: '', soc: '' };
const byTime = (a, b) => (b.at || '').localeCompare(a.at || '') || (b.createdAt || '').localeCompare(a.createdAt || '');
/** The real EOC status (exercise settings never change it). */
export function current() {
  return store.list('eocstatus', r => !r.exercise).sort(byTime)[0] || NORMAL;
}
/** An exercise activation in play, or null once the exercise is set back to normal. */
export function exerciseStatus() {
  const r = store.list('eocstatus', x => x.exercise).sort(byTime)[0];
  return r && r.level !== 'normal' ? r : null;
}
export const history = (n = 20) => store.list('eocstatus').sort(byTime).slice(0, n);

/**
 * Set the status. Not a sign-in: `by` is a typed name. If the person is not
 * seated as EOC Director, `authority` names the Director it was set for.
 * Logged as a key decision on every open incident of the same kind (real or exercise).
 */
export function setStatus({ level, by = '', position = '', authority = '', note = '', soc = '', exercise = false }) {
  if (!LEVELS[level]) throw new Error('Unknown level');
  const was = exercise ? (exerciseStatus() || NORMAL) : current();
  // Strictly after the last change, so two quick changes keep their order.
  const last = history(1)[0]?.at, at = new Date(Math.max(Date.now(), last ? Date.parse(last) + 1 : 0)).toISOString();
  const rec = store.put('eocstatus', { level, by: by.trim(), position, authority: authority.trim(), note: note.trim(), soc: String(soc || ''), at, from: was.level, exercise: !!exercise });
  const who = `${rec.by || 'someone (no name given)'}${position ? ` (${position})` : ''}${rec.authority ? ` on the authority of ${rec.authority}` : ''}`;
  const text = `${exercise ? 'EXERCISE: ' : ''}EOC status ${was.level === level ? 'confirmed at' : 'changed to'} ${levelText(level)}${was.level !== level ? ` (was ${LEVELS[was.level]?.short || was.level})` : ''}, set by ${who}.${rec.soc ? ` Texas SOC: ${TX_SOC[rec.soc]}.` : ''}${rec.note ? ` ${rec.note}` : ''}`;
  for (const inc of store.list('incidents', i => i.status !== 'closed' && !!i.exercise === !!exercise)) {
    store.put('log', { incidentId: inc.id, kind: 'decision', text, at, from: rec.by, fromPosition: position, key: true, auto: true, esf: 5, exercise: !!exercise });
  }
  return rec;
}

// ── the situational awareness Operational Period ─────────────────────────
const hm = (s) => { const m = String(s || '').match(/^(\d{1,2}):?(\d{2})$/); return m ? [+m[1], +m[2]] : null; };
/** Settings for the situational awareness period, with their defaults. */
export function saSettings(a = agency()) {
  return { normalHours: Math.max(1, +a.saHours || 24), activeHours: Math.max(1, +a.opHours || 12), start: hm(a.saStart) ? a.saStart : (hm(a.opShift) ? a.opShift : '07:00') };
}
/**
 * The Operational Period the situational awareness view covers at `now`.
 * Normal operations: the agency's steady-state length (24 hours unless set)
 * from the daily start time. Activated: the current Operational Period of the
 * most recently active real incident, or the agency's period length from the
 * same start time when there is none.
 */
export function saPeriod(now = Date.now(), { level = current().level, a = agency(), incidents = null } = {}) {
  const s = saSettings(a);
  if (level !== 'normal') {
    const open = (incidents || store.list('incidents', i => i.status !== 'closed' && !i.exercise)).sort((x, y) => (y.updatedAt || '').localeCompare(x.updatedAt || ''));
    for (const inc of open) {
      const p = currentPeriodOf(inc.id, now);
      if (p && now >= Date.parse(p.start) && now < Date.parse(p.end)) return { start: Date.parse(p.start), end: Date.parse(p.end), hours: (Date.parse(p.end) - Date.parse(p.start)) / H, source: 'incident', incident: inc, n: p.n };
    }
  }
  const hours = level === 'normal' ? s.normalHours : s.activeHours;
  return { ...anchored(now, hours, s.start), hours, source: level === 'normal' ? 'normal' : 'active' };
}
/** The period of `hours` length, aligned to the daily `start` time, that holds `now` (local time). */
export function anchored(now, hours, start = '07:00') {
  const [h, m] = hm(start) || [7, 0], len = hours * H;
  const d = new Date(now); d.setHours(h, m, 0, 0);
  let t = d.getTime();
  while (t > now) t -= len;
  while (t + len <= now) t += len;
  return { start: t, end: t + len };
}
