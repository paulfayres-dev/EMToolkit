// Tasks: create, receive, delegate and follow up, at any depth. A task goes
// from one person or seat to another (a person, a position on the org chart,
// or a group). Subtasks break it down and hand pieces to others: Policy Group
// to EOC Director, Director to section chiefs, chiefs to units and people.
//
// Notifications go only to the people directly on each hand-off: the
// assignee when a task is given, reassigned, reopened or cancelled; the
// sender (the level above) when it is accepted, blocked or done; and the other
// side of a note. Everyone who has touched a task sees every update on it.
//
// No sign-in: a notification reaches whoever opens the toolkit under that
// name (or holding that seat) in this browser, the same way Messages works.
import * as store from './store.js';
import { currentUser, aliases, isTo, membersOf, recipientLabel, positionOf } from './messaging.js';

export const T_STATUS = {
  new: { label: 'New', hint: 'Given, not yet accepted', color: '#ff9f1c' },
  working: { label: 'Working', hint: 'Accepted and under way', color: '#4cc9f0' },
  blocked: { label: 'Needs help', hint: 'Stuck: needs a decision, resources or information', color: '#ff3b5c' },
  done: { label: 'Done', color: '#2ee6a6' },
  cancelled: { label: 'Cancelled', color: '#6b7a8c' },
};
export const PRIORITY = { urgent: { label: 'Urgent', color: '#ff3b5c' }, high: { label: 'High', color: '#ff9f1c' }, normal: { label: 'Normal', color: '#8b9bb0' } };
export const OPEN = ['new', 'working', 'blocked'];
const lc = (s) => (s || '').trim().toLowerCase();
const same = (a, b) => !!lc(a) && lc(a) === lc(b);
const now = () => new Date().toISOString();

export const tasksOf = (incId) => store.list('tasks', t => (t.incidentId || null) === (incId || null));
export const childrenOf = (id) => store.list('tasks', t => t.parentId === id).sort((a, b) => a.seq - b.seq);
export const updatesOf = (id) => store.list('taskupdates', u => u.taskId === id).sort((a, b) => a.at.localeCompare(b.at));
export function ancestorsOf(t) { const out = []; let p = t?.parentId && store.get('tasks', t.parentId); while (p) { out.unshift(p); p = p.parentId && store.get('tasks', p.parentId); } return out; }
export function descendantsOf(id) { const out = []; for (const c of childrenOf(id)) out.push(c, ...descendantsOf(c.id)); return out; }
export const toLabel = (t) => t?.to ? recipientLabel(t.to) : '';
export const fromLabel = (t) => t ? `${t.from}${t.fromPosition ? ` (${t.fromPosition})` : ''}` : '';
export const isOverdue = (t, at = Date.now()) => OPEN.includes(t.status) && t.due && Date.parse(t.due) < at;

/** Is this task assigned to this person (by name, by a seat they hold, or a group they are in)? */
export const isMine = (t, name = currentUser(), al = aliases(name)) => !!name && !!t.to && (isTo({ recipients: [t.to] }, al) || (t.toNames || []).some(n => same(n, name)));
export const isFromMe = (t, name = currentUser()) => same(t.from, name);
/** Everyone who has touched a task: who gave it, who it went to, and anyone who updated it. */
export function touchersOf(t) {
  const s = new Map();
  const add = (n) => { if (n?.trim()) s.set(lc(n), n.trim()); };
  add(t.from); (t.toNames || []).forEach(add); if (t.to) membersOf(t.to).forEach(add); if (t.to?.k === 'person') add(t.to.v);
  for (const u of updatesOf(t.id)) add(u.by);
  return [...s.values()];
}
export const touchedBy = (t, name = currentUser()) => !!name && touchersOf(t).some(n => same(n, name));

function update(t, kind, text, by, extra = {}) {
  return store.put('taskupdates', { taskId: t.id, rootId: t.rootId || t.id, incidentId: t.incidentId || null, kind, text: text || '', at: now(), by: by || '', byPosition: positionOf(by, t.incidentId) || '', exercise: !!t.exercise, ...extra });
}
/** A notification for the person or seat directly on the other side of a hand-off. */
function notify(t, to, kind, text, by) {
  if (!to?.v) return;
  if (to.k === 'person' && same(to.v, by)) return;
  store.put('tasknotes', { taskId: t.id, incidentId: t.incidentId || null, to, toNames: membersOf(to), kind, text, by: by || '', at: now(), readBy: by ? { [lc(by)]: now() } : {}, exercise: !!t.exercise });
}
const toSender = (t) => t.from ? { k: 'person', v: t.from } : null;
function log(t, text, by) {
  if (!t.incidentId) return;
  store.put('log', { incidentId: t.incidentId, kind: 'action', text, at: now(), from: by || '', fromPosition: positionOf(by, t.incidentId) || '', auto: true, taskId: t.id, exercise: !!t.exercise });
}

/**
 * New task, or a subtask when parentId is given. `to` is a recipient from
 * messaging.toRecipient (person, position or group).
 */
export function createTask({ incidentId = null, parentId = null, title, detail = '', priority = 'normal', due = null, to, receivedFrom = '' }, by = currentUser()) {
  if (!by) throw new Error('Type your name in "You are" first, so the task is from you.');
  if (!String(title || '').trim()) throw new Error('Say what needs doing.');
  if (!to?.v) throw new Error('Who is it for? Pick a position, a group or a person.');
  const parent = parentId ? store.get('tasks', parentId) : null;
  if (parentId && !parent) throw new Error('The parent task is gone.');
  const incId = parent ? parent.incidentId : incidentId;
  const inc = incId ? store.get('incidents', incId) : null;
  const sib = parent ? store.list('tasks', x => x.parentId === parent.id) : store.list('tasks', x => !x.parentId && (x.incidentId || null) === (incId || null));
  const seq = Math.max(0, ...sib.map(x => x.seq || 0)) + 1;
  const code = parent ? `${parent.code}.${seq}` : `T${seq}`;
  const t = store.put('tasks', {
    incidentId: incId || null, parentId: parent?.id || null, rootId: parent ? (parent.rootId || parent.id) : null, depth: parent ? (parent.depth || 0) + 1 : 0, seq, code,
    title: title.trim(), detail: detail.trim(), priority, due: due || null, to, toNames: membersOf(to), receivedFrom: receivedFrom.trim(),
    from: by.trim(), fromPosition: positionOf(by, incId) || '', status: 'new', createdAt: now(), exercise: !!(parent ? parent.exercise : inc?.exercise),
  });
  if (!parent) store.put('tasks', { id: t.id, rootId: t.id });
  const rec = store.get('tasks', t.id);
  update(rec, 'created', `${parent ? `Subtask of ${parent.code}. ` : ''}Given to ${recipientLabel(to)}${receivedFrom ? `; received from ${receivedFrom}` : ''}.`, by);
  notify(rec, to, 'assigned', `${rec.code} for you from ${fromLabel(rec)}: ${rec.title}`, by);
  log(rec, `Task ${rec.code} to ${recipientLabel(to)}: ${rec.title}${receivedFrom ? ` (received from ${receivedFrom})` : ''}.`, by);
  return rec;
}

/** Change status. Done and blocked go up to the sender; reopen and cancel go down to the assignee. */
export function setStatus(id, status, by = currentUser(), note = '') {
  if (!by) throw new Error('Type your name in "You are" first.');
  const t = store.get('tasks', id); if (!t || t.status === status) return t;
  const extra = status === 'done' ? { doneAt: now(), doneBy: by } : status === 'working' && t.status === 'new' ? { acceptedAt: now(), acceptedBy: by } : status === 'cancelled' ? { cancelledAt: now(), cancelledBy: by } : {};
  const was = t.status;
  const r = store.put('tasks', { id, status, ...extra, ...(OPEN.includes(status) ? { doneAt: null, cancelledAt: null } : {}) });
  const words = status === 'working' ? (was === 'new' ? 'Accepted' : 'Back to working') : status === 'new' ? 'Reopened' : T_STATUS[status].label;
  update(r, 'status', `${words}${note ? `: ${note}` : '.'}`, by, { status, was });
  const msg = `${r.code} ${words.toLowerCase()} by ${by}${note ? `: ${note}` : ''} (${r.title})`;
  if (status === 'done' || status === 'blocked' || (status === 'working' && was === 'new')) notify(r, toSender(r), status === 'done' ? 'done' : status === 'blocked' ? 'blocked' : 'accepted', msg, by);
  if (status === 'cancelled' || (OPEN.includes(status) && !OPEN.includes(was))) notify(r, r.to, status === 'cancelled' ? 'cancelled' : 'reopened', msg, by);
  if (status === 'done' || status === 'cancelled') log(r, `Task ${r.code} ${status === 'done' ? 'done' : 'cancelled'}: ${r.title}${note ? `. ${note}` : ''}.`, by);
  return r;
}
/** Cancel a task and every open subtask under it. */
export function cancelTree(id, by = currentUser(), note = '') {
  for (const d of descendantsOf(id).filter(x => OPEN.includes(x.status))) setStatus(d.id, 'cancelled', by, `parent cancelled${note ? `: ${note}` : ''}`);
  return setStatus(id, 'cancelled', by, note);
}
/** Give the task to someone else. The new assignee is notified. */
export function reassign(id, to, by = currentUser(), note = '') {
  if (!by) throw new Error('Type your name in "You are" first.');
  const t = store.get('tasks', id); if (!t || !to?.v) return t;
  const r = store.put('tasks', { id, to, toNames: membersOf(to), status: 'new', acceptedAt: null, acceptedBy: null });
  update(r, 'reassigned', `Reassigned from ${recipientLabel(t.to)} to ${recipientLabel(to)}${note ? `: ${note}` : '.'}`, by);
  notify(r, to, 'assigned', `${r.code} for you, reassigned by ${by}: ${r.title}`, by);
  notify(r, t.to, 'reassigned', `${r.code} reassigned to ${recipientLabel(to)} by ${by} (${r.title})`, by);
  return r;
}
/** A note on a task. It notifies the other side of the hand-off: the sender if you have it, else the assignee. */
export function addNote(id, text, by = currentUser()) {
  if (!by) throw new Error('Type your name in "You are" first.');
  if (!text?.trim()) return null;
  const t = store.get('tasks', id); if (!t) return null;
  update(t, 'note', text.trim(), by);
  const target = isMine(t, by) && !isFromMe(t, by) ? toSender(t) : t.to;
  notify(t, target, 'note', `${t.code} note from ${by}: ${text.trim()}`, by);
  return t;
}
export function editTask(id, fields, by = currentUser()) {
  const t = store.get('tasks', id); if (!t) return null;
  const ch = Object.entries(fields).filter(([k, v]) => (t[k] || '') !== (v || ''));
  if (!ch.length) return t;
  const r = store.put('tasks', Object.fromEntries([['id', id], ...ch]));
  update(r, 'edited', `Changed ${ch.map(([k]) => ({ title: 'the task', detail: 'details', due: 'due time', priority: 'priority' })[k] || k).join(', ')}.`, by);
  if (ch.some(([k]) => k === 'due' || k === 'title')) notify(r, r.to, 'edited', `${r.code} changed by ${by}: ${r.title}${r.due ? `, due ${new Date(r.due).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })}` : ''}`, by);
  return r;
}

// ── notifications ───────────────────────────────────────────────────────
export function notesFor(name = currentUser(), { unreadOnly = false } = {}) {
  if (!name) return [];
  const al = aliases(name);
  return store.list('tasknotes', n => isTo({ recipients: [n.to] }, al) && !same(n.by, name) && (!unreadOnly || !(n.readBy || {})[lc(name)])).sort((a, b) => b.at.localeCompare(a.at));
}
export const unreadTaskNotes = (name = currentUser()) => notesFor(name, { unreadOnly: true }).length;
export function markNotesRead(name = currentUser(), taskId = null) {
  if (!name) return;
  const ts = now(), todo = notesFor(name, { unreadOnly: true }).filter(n => !taskId || n.taskId === taskId);
  if (todo.length) store.putMany('tasknotes', todo.map(n => ({ ...n, readBy: { ...(n.readBy || {}), [lc(name)]: ts } })));
}

/** Search text for a task: number, words, who, and its updates. */
export function searchText(t) {
  return [t.code, t.title, t.detail, t.from, t.fromPosition, toLabel(t), ...(t.toNames || []), t.receivedFrom, T_STATUS[t.status]?.label, ...updatesOf(t.id).map(u => `${u.by} ${u.text}`)].join(' ').toLowerCase();
}
