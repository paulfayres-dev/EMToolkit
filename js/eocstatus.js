// EOC status: the activation level the EOC Director sets, shown to everyone
// (the header chip on every page, the Policy Room and the situational
// awareness dashboards), and the Operational Period the situational
// awareness view looks across.
//
// Levels follow the Texas State Operations Center readiness levels, so the
// county EOC and the SOC speak the same words: Level IV Normal Conditions,
// Level III Increased Readiness, Level II Escalated Response, Level I
// Emergency Conditions (names as TDEM situation reports use them). The SOC
// sets its own level at the Governor's direction; the local EOC Director sets
// this one, and the SOC level can be noted beside it because the two can differ.
// What each level means here is the agency's plan; the wording below is a
// starting point (Settings, Agency, changes it).
import * as store from './store.js';
import { agency } from './agency.js';
import { currentPeriodOf } from './periods.js';

const H = 3600000;
export const LEVELS = {
  normal: { n: 4, roman: 'IV', label: 'Normal Conditions', short: 'Normal Conditions', color: '#2ee6a6',
    means: 'Day-to-day operations. Local responders handle emergency incidents in their areas; the EOC watches hazards and plans.' },
  increased: { n: 3, roman: 'III', label: 'Increased Readiness', short: 'Increased Readiness', color: '#ffd166',
    means: 'A significant emergency has not yet occurred, but a higher-than-normal level of readiness is warranted because of increased vulnerability to a specific hazard.' },
  escalated: { n: 2, roman: 'II', label: 'Escalated Response', short: 'Escalated Response', color: '#ff9f1c',
    means: 'The scope of the emergency has expanded beyond what local responders can handle. Normal government operations may be impaired.' },
  emergency: { n: 1, roman: 'I', label: 'Emergency Conditions', short: 'Emergency Conditions', color: '#ff3b5c',
    means: 'The highest readiness level. Set what it means in this jurisdiction\'s plan (Settings, Agency).' },
};
export const LEVEL_ORDER = ['normal', 'increased', 'escalated', 'emergency'];
/** Records saved under the earlier three-level scale. */
const LEGACY = { partial: 'increased', full: 'emergency' };
export const levelKey = (k) => LEVELS[k] ? k : LEGACY[k] || 'normal';
export const level = (k) => LEVELS[levelKey(k)];
/** What a level means: the agency's own wording if it has set one, else the default. */
export const meansOf = (k, a = agency()) => (a.socMeans?.[levelKey(k)] || '').trim() || level(k).means;
/** Texas SOC readiness level, noted beside the local one. */
export const TX_SOC = {
  '': 'Not noted',
  4: 'Level IV: Normal Conditions',
  3: 'Level III: Increased Readiness',
  2: 'Level II: Escalated Response',
  1: 'Level I: Emergency Conditions',
};
export const levelText = (k) => { const L = level(k); return `Level ${L.roman}: ${L.label}`; };
/** "Level III Increased Readiness", for chips. */
export const levelShort = (k) => { const L = level(k); return `Level ${L.roman} ${L.short}`; };

const NORMAL = { level: 'normal', at: null, by: '', note: '', soc: '' };
const byTime = (a, b) => (b.at || '').localeCompare(a.at || '') || (b.createdAt || '').localeCompare(a.createdAt || '');
/** The real EOC status (exercise settings never change it). */
export function current() {
  const r = store.list('eocstatus', r => !r.exercise).sort(byTime)[0];
  return r ? { ...r, level: levelKey(r.level) } : NORMAL;
}
/** An exercise activation in play, or null once the exercise is set back to normal. */
export function exerciseStatus() {
  const r = store.list('eocstatus', x => x.exercise).sort(byTime)[0];
  return r && levelKey(r.level) !== 'normal' ? { ...r, level: levelKey(r.level) } : null;
}
export const history = (n = 20) => store.list('eocstatus').sort(byTime).slice(0, n).map(r => ({ ...r, level: levelKey(r.level) }));

/**
 * Set the status. Not a sign-in: `by` is a typed name. If the person is not
 * seated as EOC Director, `authority` names the Director it was set for.
 * Logged as a key decision on every open incident of the same kind (real or exercise),
 * except `except` (an incident id that logs its own, fuller entry, as an activation does).
 */
export function setStatus({ level, by = '', position = '', authority = '', note = '', soc = '', exercise = false, except = null }) {
  level = LEGACY[level] || level;
  if (!LEVELS[level]) throw new Error('Unknown level');
  const was = exercise ? (exerciseStatus() || NORMAL) : current();
  // Strictly after the last change, so two quick changes keep their order.
  const last = history(1)[0]?.at, at = new Date(Math.max(Date.now(), last ? Date.parse(last) + 1 : 0)).toISOString();
  const rec = store.put('eocstatus', { level, by: by.trim(), position, authority: authority.trim(), note: note.trim(), soc: String(soc || ''), at, from: was.level, exercise: !!exercise });
  const who = `${rec.by || 'someone (no name given)'}${position ? ` (${position})` : ''}${rec.authority ? ` on the authority of ${rec.authority}` : ''}`;
  const text = `${exercise ? 'EXERCISE: ' : ''}EOC status ${was.level === level ? 'confirmed at' : 'changed to'} ${levelText(level)}${was.level !== level ? ` (was ${levelText(was.level)})` : ''}, set by ${who}.${rec.soc ? ` Texas SOC: ${TX_SOC[rec.soc]}.` : ''}${rec.note ? ` ${rec.note}` : ''}`;
  for (const inc of store.list('incidents', i => i.status !== 'closed' && !!i.exercise === !!exercise && i.id !== except)) {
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
 * Level IV Normal Conditions: the agency's steady-state length (24 hours
 * unless set) from the daily start time. Level III Increased Readiness: the
 * current Operational Period of the most recently active real incident if
 * there is one, else the steady-state length. Levels II and I: the incident's
 * Operational Period, or the agency's period length when there is none.
 */
export function saPeriod(now = Date.now(), { level: lv = current().level, a = agency(), incidents = null } = {}) {
  const s = saSettings(a), k = levelKey(lv);
  if (k !== 'normal') {
    const open = (incidents || store.list('incidents', i => i.status !== 'closed' && !i.exercise)).sort((x, y) => (y.updatedAt || '').localeCompare(x.updatedAt || ''));
    for (const inc of open) {
      const p = currentPeriodOf(inc.id, now);
      if (p && now >= Date.parse(p.start) && now < Date.parse(p.end)) return { start: Date.parse(p.start), end: Date.parse(p.end), hours: (Date.parse(p.end) - Date.parse(p.start)) / H, source: 'incident', incident: inc, n: p.n };
    }
  }
  const steady = k === 'normal' || k === 'increased', hours = steady ? s.normalHours : s.activeHours;
  return { ...anchored(now, hours, s.start), hours, source: steady ? 'normal' : 'active' };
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
