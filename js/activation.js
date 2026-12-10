// Activations: the EOC, the Policy Group, a Joint Information Center and a
// Multi-Agency Coordination Group, each opened for one incident.
//
// Everything starts with an incident. Not every incident needs the EOC, a JIC
// or a MAC Group; each is activated on its own, from the Incident page, and
// each activation is documented: who (a typed name, not verified), when,
// where, why, on whose authority, the level (EOC), a short checklist, who was
// notified in the app, and when it stood down. Every step goes on the
// incident log as a key decision. Activating the EOC also sets the EOC status
// (eocstatus.js); an exercise incident only ever sets the exercise status.
//
// Notifications are in-app messages only. Nothing here sends a text, an email
// or a phone call, and nothing says it did.
import * as store from './store.js';
import { LEVELS, levelText, levelKey, setStatus } from './eocstatus.js';
import { sendMessage, toRecipient, membersOf, currentPeriodOf } from './messaging.js';
import { calloutLink } from './readinesslib.js';
import { agency, firstPeriodEnd } from './agency.js';

export const COL = 'activations';

/** What can be activated for an incident, with plain labels. */
export const KINDS = {
  eoc: { label: 'Emergency Operations Center', short: 'EOC', verb: 'Activate the EOC', noun: 'EOC',
    means: 'The county EOC opens to support the incident: coordination, resources, information and policy.' },
  policy: { label: 'Policy Group (elected and appointed officials, with the EOC)', short: 'Policy', verb: 'Convene the Policy Group', noun: 'Policy Group',
    means: 'Elected and appointed officials meet for declarations, priorities, spending and public message approval.' },
  jic: { label: 'Joint Information Center', short: 'JIC', verb: 'Activate a Joint Information Center', noun: 'Joint Information Center',
    means: 'Public information officers from each agency work together so the public hears one message.' },
  mac: { label: 'Multi-Agency Coordination Group / Center', short: 'MAC', verb: 'Activate the Multi-Agency Coordination Group', noun: 'MAC Group',
    means: 'Agency leaders agree priorities and share scarce resources across agencies and jurisdictions.' },
};
export const KIND_ORDER = ['eoc', 'policy', 'jic', 'mac'];
/** EOC levels an activation can take (Level IV Normal Conditions is not an activation). */
export const ACT_LEVELS = ['increased', 'escalated', 'emergency'];

/** Starting checklists. Short and practical; items can be added on the Incident page. */
export const CHECKLISTS = {
  eoc: [
    'Notify EOC staff',
    'Open the facility and the sign-in sheet',
    'Set the Operational Period and briefing schedule',
    'Issue the first situation report',
    'Notify the TDEM District Coordinator (DDC) and the state',
    'Establish liaison with Incident Command',
  ],
  policy: [
    'Notify the officials',
    'Schedule the first briefing',
    'Consider a local disaster declaration (Texas Government Code 418.108)',
    'Set who approves public messages',
  ],
  jic: [
    'Name the lead PIO',
    'Notify agency PIOs',
    'Set the approval chain for releases',
    'Issue the first holding statement',
    'Set up media and rumor monitoring',
  ],
  mac: [
    'Notify member agencies',
    'Set the meeting location and schedule',
    'Agree priorities and allocation criteria',
    'Start the decision log',
  ],
};

/** Who each kind suggests notifying (group or seat names as the message picker knows them). */
export const SUGGEST_TO = {
  eoc: ['Everyone in the EOC', 'EOC Director'],
  policy: ['Policy group', 'Emergency Management Director'],
  jic: ['Public Information Officer', 'Command and general staff'],
  mac: ['Agency representatives', 'Liaison Officer'],
};

export const NOTIFY_NOTE = 'In-app message sent. Text and phone alerts need a messaging service the county has not set up; use the Readiness callout to reach people.';
export const TYPED_NOTE = 'Names are typed, not verified. There is no sign-in yet.';

const iso = (t) => new Date(t ?? Date.now()).toISOString();
const ms = (t) => typeof t === 'number' ? t : Date.parse(t);
const clean = (s) => String(s ?? '').trim();
export const isActive = (a) => !!a && !a.deactivatedAt;
export const typed = (name) => name ? `${name} (typed)` : 'someone (no name given)';

/** "3 h 12 min", "42 min", "2 d 4 h". */
export function duration(msLen) {
  const m = Math.max(0, Math.floor(msLen / 60000));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60), r = m % 60;
  if (h < 24) return `${h} h ${r} min`;
  const d = Math.floor(h / 24);
  return `${d} d ${h % 24} h`;
}
/** How long an activation ran, or has run so far. */
export function elapsed(act, now = Date.now()) {
  const end = act.deactivatedAt ? ms(act.deactivatedAt) : ms(now);
  return duration(end - ms(act.activatedAt));
}

/** "EOC II", "Policy", "JIC", "MAC" for one activation. */
export function shortOf(a) {
  if (a.kind === 'eoc') return `EOC ${LEVELS[levelKey(a.level)].roman}`;
  return KINDS[a.kind]?.short || a.kind;
}
const byKind = (a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind);

// ── reading ─────────────────────────────────────────────────────────────
export const history = (incidentId) => store.list(COL, a => a.incidentId === incidentId).sort((a, b) => (b.activatedAt || '').localeCompare(a.activatedAt || ''));
export const active = (incidentId) => store.list(COL, a => a.incidentId === incidentId && isActive(a)).sort(byKind);
export const activeOf = (incidentId, kind) => active(incidentId).find(a => a.kind === kind) || null;
/** Chip text for an incident: "EOC II · JIC", or '' when nothing is active. */
export function summary(incidentId, list = active(incidentId)) {
  return list.filter(isActive).sort(byKind).map(shortOf).join(' · ');
}

// ── the incident log ─────────────────────────────────────────────────────
/** A key decision on the incident log, in the same shape eocstatus.setStatus writes. */
function logDecision(inc, text, by, at = iso(), activationId = null) {
  return store.put('log', { incidentId: inc.id, kind: 'decision', text, at, from: clean(by), fromPosition: '', key: true, auto: true, esf: 5, exercise: !!inc.exercise, activationId });
}
const exPre = (inc) => inc.exercise ? 'EXERCISE: ' : '';
const nameOf = (a) => a.kind === 'eoc' ? `EOC` : KINDS[a.kind].noun;

// ── changing ─────────────────────────────────────────────────────────────
/**
 * Activate one kind for an incident. Refuses when the same kind is already
 * active on it. For the EOC, also sets the EOC status at the level (exercise
 * incidents set the exercise status only). Returns the saved record.
 */
export function activate({ incidentId, kind, level = '', location = '', reason = '', authority = '', by = '', at = null }) {
  const inc = store.get('incidents', incidentId);
  if (!inc) throw new Error('Pick an incident first.');
  if (inc.status === 'closed') throw new Error('This incident is closed.');
  if (!KINDS[kind]) throw new Error('Unknown activation.');
  if (!clean(by)) throw new Error('Type your name, so the activation says who did it.');
  if (activeOf(incidentId, kind)) throw new Error(`The ${KINDS[kind].noun} is already active for this incident.`);
  if (kind === 'eoc') { level = levelKey(level || 'escalated'); if (!ACT_LEVELS.includes(level)) throw new Error('Pick Level III, II or I.'); } else level = '';
  const when = iso(at ?? Date.now());
  const rec = store.put(COL, {
    incidentId, kind, level, location: clean(location), reason: clean(reason), authority: clean(authority),
    activatedAt: when, activatedBy: clean(by), activatedByVerified: false,
    deactivatedAt: null, deactivatedBy: '', deactivateNote: '',
    levelChanges: [], checklist: (CHECKLISTS[kind] || []).map((text, i) => ({ id: `c${i + 1}`, text, done: false, at: null, by: '' })),
    notified: [], exercise: !!inc.exercise,
  });
  const what = kind === 'eoc' ? `EOC activated at ${levelText(level).replace(':', '')}` : kind === 'policy' ? 'Policy Group convened' : `${KINDS[kind].noun} activated`;
  const text = `${exPre(inc)}${what} by ${typed(rec.activatedBy)}${rec.location ? ` at ${rec.location}` : ''}.${rec.authority ? ` Authorized by ${rec.authority}.` : ''}${rec.reason ? ` Reason: ${rec.reason}` : ''}`;
  logDecision(inc, text.replace(/\s+$/, ''), rec.activatedBy, when, rec.id);
  if (kind === 'eoc') setStatus({ level, by: rec.activatedBy, authority: rec.authority, note: `Activated for ${inc.name}.`, exercise: !!inc.exercise, except: inc.id });
  return rec;
}

/** Change the EOC level of an active EOC activation. */
export function setLevel(id, level, by = '') {
  const a = store.get(COL, id);
  if (!a || a.kind !== 'eoc') throw new Error('Only an EOC activation has a level.');
  if (!isActive(a)) throw new Error('This activation has ended.');
  level = levelKey(level);
  if (!ACT_LEVELS.includes(level)) throw new Error('Pick Level III, II or I. To stand down, deactivate the EOC.');
  if (!clean(by)) throw new Error('Type your name, so the change says who made it.');
  if (level === a.level) return a;
  const inc = store.get('incidents', a.incidentId), at = iso();
  const rec = store.put(COL, { id, level, levelChanges: [...(a.levelChanges || []), { at, from: a.level, to: level, by: clean(by) }] });
  logDecision(inc, `${exPre(inc)}EOC level changed to ${levelText(level).replace(':', '')} (was ${levelText(a.level).replace(':', '')}) by ${typed(clean(by))}.`, by, at, id);
  setStatus({ level, by: clean(by), note: `EOC level for ${inc.name}.`, exercise: !!inc.exercise, except: inc.id });
  return rec;
}

/**
 * End an activation. For the EOC, the EOC status goes back to Level IV
 * Normal Conditions only when no other EOC activation of the same kind
 * (real or exercise) is still open on another incident.
 */
export function deactivate(id, { by = '', note = '', at = null } = {}) {
  const a = store.get(COL, id);
  if (!a) throw new Error('No such activation.');
  if (!isActive(a)) throw new Error('Already deactivated.');
  if (!clean(by)) throw new Error('Type your name, so the record says who stood it down.');
  const inc = store.get('incidents', a.incidentId), when = iso(at ?? Date.now());
  const rec = store.put(COL, { id, deactivatedAt: when, deactivatedBy: clean(by), deactivateNote: clean(note) });
  const what = a.kind === 'policy' ? 'Policy Group stood down' : `${nameOf(a)} deactivated`;
  logDecision(inc, `${exPre(inc)}${what} after ${elapsed(rec)} by ${typed(clean(by))}.${rec.deactivateNote ? ` ${rec.deactivateNote}` : ''}`, by, when, id);
  if (a.kind === 'eoc') {
    const others = store.list(COL, x => x.kind === 'eoc' && isActive(x) && !!x.exercise === !!a.exercise);
    if (!others.length) setStatus({ level: 'normal', by: clean(by), note: `EOC deactivated for ${inc?.name || 'the incident'}.`, exercise: !!a.exercise, except: inc?.id || null });
  }
  return rec;
}

/** Tick or untick a checklist item; who and when are kept. */
export function checkItem(id, itemId, done, by = '') {
  const a = store.get(COL, id); if (!a) throw new Error('No such activation.');
  const at = iso();
  const checklist = (a.checklist || []).map(c => c.id === itemId ? { ...c, done: !!done, at: done ? at : null, by: done ? clean(by) : '' } : c);
  return store.put(COL, { id, checklist });
}
/** Add a checklist item. */
export function addCheckItem(id, text) {
  const a = store.get(COL, id); if (!a) throw new Error('No such activation.');
  const t = clean(text); if (!t) throw new Error('Say what the item is.');
  const n = (a.checklist || []).reduce((m, c) => Math.max(m, +String(c.id).replace(/\D/g, '') || 0), 0) + 1;
  return store.put(COL, { id, checklist: [...(a.checklist || []), { id: `c${n}`, text: t, done: false, at: null, by: '' }] });
}

/**
 * Send an in-app message about an activation to positions, groups or people
 * (names as typed or picked), and record it. Returns the message, how many
 * people the seats reach right now, and the note on what was not sent.
 */
export function notify(id, { to = [], text = '', from = '', subject = '' } = {}) {
  const a = store.get(COL, id); if (!a) throw new Error('No such activation.');
  const inc = store.get('incidents', a.incidentId);
  const per = currentPeriodOf(a.incidentId)?.id || null;
  const names = [...new Set(to.map(clean).filter(Boolean))];
  if (!names.length) throw new Error('Pick who to notify.');
  const recipients = names.map(t => toRecipient(t, a.incidentId, per)).filter(Boolean);
  const msg = sendMessage({ from: clean(from), recipients, subject: subject || `${inc?.exercise ? 'EXERCISE: ' : ''}${KINDS[a.kind].noun} ${a.kind === 'policy' ? 'convened' : 'activated'}: ${inc?.name || ''}`, text: text || noticeText(a, inc), incidentId: a.incidentId });
  const reached = [...new Set(recipients.flatMap(membersOf))].filter(n => n.toLowerCase() !== clean(from).toLowerCase());
  store.put(COL, { id, notified: [...(a.notified || []), { at: iso(), kind: 'message', to: names.join('; '), ref: msg.id }] });
  return { message: msg, reached, note: NOTIFY_NOTE };
}
/** The default notice text. */
export function noticeText(a, inc) {
  const what = a.kind === 'eoc' ? `The EOC is activated at ${levelText(a.level)}` : a.kind === 'policy' ? 'The Policy Group is convened' : `The ${KINDS[a.kind].noun} is activated`;
  return `${inc?.exercise ? 'EXERCISE. ' : ''}${what} for ${inc?.name || 'the incident'}.${a.location ? ` Report to ${a.location}.` : ''}${a.reason ? ` Reason: ${a.reason}` : ''}`.trim();
}
/** Link that opens a prefilled callout on the Readiness page (the user still picks who it reaches and sends it there). */
export function calloutHref(act, incident, groups = []) {
  return calloutLink({ title: `${incident?.exercise ? 'EXERCISE: ' : ''}${KINDS[act.kind].noun} ${act.kind === 'policy' ? 'convened' : 'activation'}: ${incident?.name || ''}`.slice(0, 200), incident: incident?.id || act.incidentId, exercise: !!(incident?.exercise ?? act.exercise), groups });
}
/** Note that the callout link was opened. */
export function recordCallout(id, href) {
  const a = store.get(COL, id); if (!a) return null;
  return store.put(COL, { id, notified: [...(a.notified || []), { at: iso(), kind: 'callout', to: 'Readiness callout (opened)', ref: href }] });
}

// ── export ───────────────────────────────────────────────────────────────
const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
export function activationCsv(list, incName = (id) => store.get('incidents', id)?.name || '') {
  const head = ['Incident', 'Exercise', 'Activation', 'Level', 'Location', 'Reason', 'Authorized by', 'Activated at (UTC)', 'Activated by (typed, not verified)', 'Level changes', 'Deactivated at (UTC)', 'Deactivated by (typed, not verified)', 'Deactivation note', 'Duration', 'Checklist done', 'Notifications'];
  const rows = list.map(a => [incName(a.incidentId), a.exercise ? 'EXERCISE' : '', KINDS[a.kind]?.label || a.kind, a.kind === 'eoc' ? levelText(a.level) : '', a.location, a.reason, a.authority,
    a.activatedAt, a.activatedBy, (a.levelChanges || []).map(c => `${c.at} ${levelText(c.from)} to ${levelText(c.to)} by ${c.by}`).join('; '),
    a.deactivatedAt || '', a.deactivatedBy || '', a.deactivateNote || '', elapsed(a), `${(a.checklist || []).filter(c => c.done).length} of ${(a.checklist || []).length}`,
    (a.notified || []).map(n => `${n.at} ${n.kind}: ${n.to}`).join('; ')]);
  return [head, ...rows].map(r => r.map(q).join(',')).join('\n');
}

// ── a new incident from the Office home ──────────────────────────────────
/**
 * Create an incident with the same record the Incident Log makes, its first
 * Operational Period, and an "Incident created" entry on its log. The
 * Incident Commander is a typed name kept on the incident.
 */
export function createIncident({ name = '', type = 'Other', location = '', exercise = false, ic = '', by = '', at = null } = {}) {
  const ag = agency(), start = ms(at ?? Date.now());
  const inc = store.put('incidents', {
    nextSeq: 1, nextMsg: 1, name: clean(name) || `Incident ${new Date(start).toLocaleDateString('en-US')}`, number: '', type: type || 'Other',
    city: ag.city || '', county: ag.county || '', state: (ag.state || '').toUpperCase(), location: clean(location),
    startedAt: iso(start), status: 'active', phase: 'response', exercise: !!exercise, ic: clean(ic), icTyped: !!clean(ic),
  });
  store.put('periods', { incidentId: inc.id, n: 1, start: iso(start), end: iso(firstPeriodEnd(start, ag)), objectives: [], exercise: !!exercise });
  store.put('log', { incidentId: inc.id, kind: 'update', text: `${exercise ? 'EXERCISE: ' : ''}Incident created: ${inc.name} (${inc.type})${inc.location ? ` at ${inc.location}` : ''}.${inc.ic ? ` Incident Commander: ${typed(inc.ic)}.` : ''}`, at: iso(start), from: clean(by), fromPosition: '', key: true, auto: true, esf: 5, exercise: !!exercise });
  store.saveSettings({ lastIncident: inc.id });
  return inc;
}
