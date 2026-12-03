// Messages between people, and who "you" are on this device.
// No sign-in yet: names are typed, and a message reaches whoever opens
// Messages under that name in this browser. Every message is kept and
// becomes an ICS 213 (message plus reply) for its incident or for
// day-to-day work.
import * as store from './store.js';
import { ORG, SECTION_OF, seatOf, groupName } from './eoc.js';
export { seatOf, groupName };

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

// ── Addressing by position, group and Operational Period ────────────────
// A recipient is {k:'person'|'position'|'group', v, inc, per}. Positions and
// groups are looked up on the org chart for that incident and period when
// the message is read, so whoever holds the seat in that period gets it,
// including someone assigned to a planned period who has not arrived yet.
export const sectionOf = (o) => o.section || SECTION_OF[o.position] || '';

let orgCache = null, perCache = null;
store.on('org', () => { orgCache = null; });
store.on('periods', () => { perCache = null; });
function orgFor(inc, per) {
  if (!orgCache) { orgCache = new Map(); for (const o of store.list('org')) { const k = `${o.incidentId}|${o.periodId}`; if (!orgCache.has(k)) orgCache.set(k, []); orgCache.get(k).push(o); } }
  return orgCache.get(`${inc}|${per}`) || [];
}
/** Operational Periods of an incident, in order, each marked past, current or planned. */
export function periodsOf(inc, now = Date.now()) {
  if (!perCache) perCache = store.list('periods');
  const ps = perCache.filter(p => p.incidentId === inc).sort((a, b) => a.n - b.n);
  const cur = ps.find(p => now >= Date.parse(p.start) && now < Date.parse(p.end)) || [...ps].reverse().find(p => Date.parse(p.start) <= now) || ps[0];
  return ps.map(p => ({ ...p, when: p === cur ? 'current' : Date.parse(p.start) > now ? 'planned' : 'ended' }));
}
export const currentPeriodOf = (inc) => periodsOf(inc).find(p => p.when === 'current') || null;
const opN = (per) => { const p = per && (perCache || store.list('periods')).find(x => x.id === per); return p ? `OP ${p.n}` : ''; };

const CHIEF = /Section Chief$/;
/** Groups you can write to on an incident: whole EOC, command and general staff, each section, and any group or team on the org chart. */
export function groupsFor(inc, per) {
  const recs = inc && per ? orgFor(inc, per) : [];
  const out = [{ v: 'all', label: 'Everyone in the EOC' }, { v: 'cgs', label: 'Command and general staff' }, { v: 'chiefs', label: 'Section chiefs' }];
  for (const g of ORG) out.push({ v: `sec:${g.id}`, label: g.id === 'field' ? 'Field incident commanders' : g.id === 'reps' ? 'Agency representatives' : g.title });
  const units = new Map();
  for (const o of recs) if (o.unit?.trim()) units.set(`unit:${sectionOf(o)}:${o.unit.trim()}`, groupName(o.unit));
  for (const [v, label] of units) out.push({ v, label });
  return out;
}
export function groupLabel(v, inc, per) {
  const g = groupsFor(inc, per).find(x => x.v === v);
  if (g) return g.label;
  const m = v.match(/^unit:[^:]*:(.+)$/); return m ? groupName(m[1]) : v;
}
function inGroup(o, v) {
  if (v === 'all') return true;
  const sec = sectionOf(o);
  if (v === 'cgs') return ['mgmt', 'command'].includes(sec) || CHIEF.test(o.position);
  if (v === 'chiefs') return CHIEF.test(o.position);
  if (v.startsWith('sec:')) return sec === v.slice(4);
  const m = v.match(/^unit:([^:]*):(.+)$/);
  return !!m && sec === m[1] && lc(o.unit) === lc(m[2]);
}
/** Names a recipient reaches right now. Unstaffed seats reach nobody until filled. */
export function membersOf(r) {
  if (r.k === 'person') return [r.v];
  if (!r.inc || !r.per) return [];
  const recs = orgFor(r.inc, r.per).filter(o => o.name?.trim());
  const hit = r.k === 'position' ? recs.filter(o => lc(seatOf(o)) === lc(r.v)) : recs.filter(o => inGroup(o, r.v));
  return [...new Set(hit.map(o => o.name.trim()))];
}
/** How a recipient reads on a message: "Operations Section · OP 2". */
export function recipientLabel(r) {
  if (r.k === 'person') return r.v;
  const base = r.k === 'group' ? groupLabel(r.v, r.inc, r.per) : r.v;
  return r.per ? `${base} · ${opN(r.per)}` : base;
}
const rkey = (r) => `${r.k}|${lc(r.v)}|${r.per || ''}`;
/** Seats on the chart for this period, for the "to" picker. */
export function seatsFor(inc, per) {
  const seats = new Set(ORG.flatMap(g => g.slots || []));
  for (const o of inc && per ? orgFor(inc, per) : []) seats.add(seatOf(o));
  return [...seats];
}
/**
 * Turn what someone typed or picked into a recipient. On an incident, a
 * group or seat name becomes a group or position for that period; anything
 * else is a person (or a title, matched the old way).
 */
export function toRecipient(text, inc, per) {
  const t = (text || '').trim(); if (!t) return null;
  if (inc && per) {
    const g = groupsFor(inc, per).find(x => lc(x.label) === lc(t) || x.v === t);
    if (g) return { k: 'group', v: g.v, inc, per };
    const s = seatsFor(inc, per).find(x => lc(x) === lc(t));
    if (s) return { k: 'position', v: s, inc, per };
  }
  return { k: 'person', v: t };
}
const reaches = (r, al) => r.k === 'person' ? al.includes(lc(r.v)) : membersOf(r).some(n => al.includes(lc(n)));
export const isTo = (m, al) => m.recipients?.length ? m.recipients.some(r => reaches(r, al)) : (m.to || []).some(t => al.includes(lc(t)));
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

/**
 * Send a message (new thread, or a reply when threadId is given). `to` takes
 * plain names; `recipients` takes positions and groups for a period too.
 */
export function sendMessage({ from = currentUser(), to = [], recipients = [], subject = '', text, incidentId = null, threadId = null }) {
  if (!from) throw new Error('Say who you are first, so the message is from you.');
  if (!text?.trim()) throw new Error('Write a message.');
  let rs = [...recipients, ...to.map(t => t.trim()).filter(Boolean).map(v => ({ k: 'person', v }))];
  if (threadId) {
    const thread = store.list('messages', m => (m.threadId || m.id) === threadId).sort((a, b) => a.at.localeCompare(b.at));
    const root = thread[0];
    incidentId = root?.incidentId ?? incidentId;
    if (!rs.length && root) {
      // Everyone the thread went to, plus everyone who wrote in it, except you.
      for (const m of thread) {
        rs.push(...(m.recipients?.length ? m.recipients : (m.to || []).map(v => ({ k: 'person', v }))));
        rs.push({ k: 'person', v: m.from });
      }
    }
    if (!subject && root?.subject) subject = /^re:/i.test(root.subject) ? root.subject : `Re: ${root.subject}`;
  }
  const seen = new Set();
  rs = rs.filter(r => r?.v && !(r.k === 'person' && same(r.v, from)) && !seen.has(rkey(r)) && seen.add(rkey(r)));
  if (!rs.length) throw new Error('Who is it to?');
  const inc = incidentId ? store.get('incidents', incidentId) : null;
  const now = new Date().toISOString();
  const toNames = [...new Set(rs.flatMap(membersOf))].filter(n => !same(n, from));
  const rec = store.put('messages', {
    from: from.trim(), fromPosition: positionOf(from, incidentId), to: rs.map(recipientLabel), recipients: rs, toNames, subject: subject.trim(), text: text.trim(), at: now,
    incidentId: inc ? inc.id : null, exercise: !!inc?.exercise, msgNo: inc ? nextMsgNo(inc.id) : null, readBy: { [lc(from)]: now },
  });
  return store.put('messages', { id: rec.id, threadId: threadId || rec.id });
}

/** People you might write to: roster names and positions, past correspondents, your profile. */
export function directory() {
  const names = new Set(), positions = new Set();
  for (const r of store.list('roster', r => r.kind !== 'resource' && !r.checkOut)) { if (r.name) names.add(r.name.trim()); if (r.position) positions.add(r.position); }
  for (const m of store.list('messages')) { if (m.from) names.add(m.from.trim()); }
  const p = profileOf(); if (p.name) names.add(p.name.trim());
  return { names: [...names].sort(), positions: [...positions].sort() };
}
