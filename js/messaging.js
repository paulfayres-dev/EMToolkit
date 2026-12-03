// Messages between people, and who "you" are on this device.
// No sign-in yet: names are typed, and a message reaches whoever opens
// Messages under that name in this browser. Every message is kept and
// becomes an ICS 213 (message plus reply) for its incident or for
// day-to-day work.
import * as store from './store.js';

const same = (a, b) => (a || '').trim().toLowerCase() === (b || '').trim().toLowerCase() && !!(a || '').trim();
const lc = (s) => (s || '').trim().toLowerCase();

function profileOf() { return { name: '', title: '', ...(store.settings().profile || {}) }; }

/** The name entries are credited to: the "You are" name, else the profile name. */
export function currentUser() {
  const s = store.settings();
  if (s.operator) return s.operator;
  return s.meFromProfile !== false ? profileOf().name || '' : '';
}
export function setCurrentUser(name) { store.saveSettings({ operator: (name || '').trim() }); }

/** Names and positions a message to this person could be addressed to. */
export function aliases(name = currentUser()) {
  const out = new Set(); if (!name) return [];
  out.add(lc(name));
  const p = profileOf(); if (same(p.name, name) && p.title) out.add(lc(p.title));
  for (const r of store.list('roster', r => r.kind !== 'resource' && same(r.name, name) && !r.checkOut)) if (r.position) out.add(lc(r.position));
  return [...out];
}
export const isTo = (m, al) => (m.to || []).some(t => al.includes(lc(t)));
export const isFrom = (m, name) => same(m.from, name);
export const involves = (m, name, al = aliases(name)) => isFrom(m, name) || isTo(m, al);

/** Threads this person is part of, newest activity first. */
export function threadsFor(name, { box = 'inbox' } = {}) {
  const al = aliases(name), map = new Map();
  for (const m of store.list('messages')) {
    const k = m.threadId || m.id;
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(m);
  }
  const out = [];
  for (const [id, msgs] of map) {
    msgs.sort((a, b) => a.at.localeCompare(b.at));
    const mine = msgs.some(m => involves(m, name, al));
    if (!name ? box !== 'all' : !mine && box !== 'all') continue;
    const root = msgs[0], last = msgs[msgs.length - 1];
    const sentOnly = msgs.every(m => isFrom(m, name));
    if (box === 'inbox' && name && sentOnly) continue;
    if (box === 'sent' && !msgs.some(m => isFrom(m, name))) continue;
    const unread = name ? msgs.filter(m => isTo(m, al) && !isFrom(m, name) && !(m.readBy || {})[lc(name)]).length : 0;
    const people = [...new Set(msgs.flatMap(m => [m.from, ...(m.to || [])]).filter(Boolean))];
    out.push({ id, msgs, root, last, unread, people, subject: root.subject || '(no subject)', incidentId: root.incidentId || null });
  }
  return out.sort((a, b) => b.last.at.localeCompare(a.last.at));
}
export function unreadCount(name = currentUser()) {
  if (!name) return 0;
  const al = aliases(name);
  return store.list('messages', m => isTo(m, al) && !isFrom(m, name) && !(m.readBy || {})[lc(name)]).length;
}
export function markRead(threadId, name = currentUser()) {
  if (!name) return;
  const al = aliases(name), now = new Date().toISOString();
  const todo = store.list('messages', m => (m.threadId || m.id) === threadId && isTo(m, al) && !(m.readBy || {})[lc(name)]);
  if (todo.length) store.putMany('messages', todo.map(m => ({ ...m, readBy: { ...(m.readBy || {}), [lc(name)]: now } })));
}

/** Message number shared with the incident log's own numbering. */
function nextMsgNo(incidentId) {
  const inc = store.get('incidents', incidentId); if (!inc) return null;
  const seen = Math.max(0, ...store.list('log', x => x.incidentId === incidentId).map(x => x.msgNo || 0), ...store.list('messages', x => x.incidentId === incidentId).map(x => x.msgNo || 0));
  const n = Math.max(inc.nextMsg || 1, seen + 1);
  store.put('incidents', { id: incidentId, nextMsg: n + 1 });
  return n;
}
export function positionOf(name, incidentId) {
  const r = incidentId ? store.list('roster', r => r.incidentId === incidentId && r.kind !== 'resource' && same(r.name, name) && !r.checkOut)[0] : null;
  if (r?.position) return r.position;
  const p = profileOf(); return same(p.name, name) ? p.title || '' : '';
}

/** Send a message (new thread, or a reply when threadId is given). */
export function sendMessage({ from = currentUser(), to = [], subject = '', text, incidentId = null, threadId = null }) {
  if (!from) throw new Error('Say who you are first, so the message is from you.');
  if (!text?.trim()) throw new Error('Write a message.');
  let root = null;
  if (threadId) {
    root = store.list('messages', m => (m.threadId || m.id) === threadId).sort((a, b) => a.at.localeCompare(b.at))[0];
    incidentId = root?.incidentId ?? incidentId;
    if (!to.length && root) {
      const ppl = store.list('messages', m => (m.threadId || m.id) === threadId).flatMap(m => [m.from, ...(m.to || [])]);
      to = [...new Set(ppl.filter(p => p && !same(p, from)).map(p => p.trim()))];
    }
    if (!subject && root?.subject) subject = /^re:/i.test(root.subject) ? root.subject : `Re: ${root.subject}`;
  }
  to = to.map(t => t.trim()).filter(Boolean);
  if (!to.length) throw new Error('Who is it to?');
  const inc = incidentId ? store.get('incidents', incidentId) : null;
  const now = new Date().toISOString();
  const rec = store.put('messages', {
    from: from.trim(), fromPosition: positionOf(from, incidentId), to, subject: subject.trim(), text: text.trim(), at: now,
    incidentId: inc ? inc.id : null, exercise: !!inc?.exercise, msgNo: inc ? nextMsgNo(inc.id) : null, readBy: { [lc(from)]: now },
  });
  if (!threadId) return store.put('messages', { id: rec.id, threadId: rec.id });
  return store.put('messages', { id: rec.id, threadId });
}

/** People you might write to: roster names and positions, past correspondents, your profile. */
export function directory() {
  const names = new Set(), positions = new Set();
  for (const r of store.list('roster', r => r.kind !== 'resource' && !r.checkOut)) { if (r.name) names.add(r.name.trim()); if (r.position) positions.add(r.position); }
  for (const m of store.list('messages')) { if (m.from) names.add(m.from.trim()); }
  const p = profileOf(); if (p.name) names.add(p.name.trim());
  return { names: [...names].sort(), positions: [...positions].sort() };
}
