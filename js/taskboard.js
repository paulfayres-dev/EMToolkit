// Task board page (tasks.html): board and tree views, search, the detail
// panel with subtasks and updates, and notifications for you.
import * as store from './store.js';
import { esc } from './store.js';
import { mountShell } from './shell.js';
import { currentUser, setCurrentUser, directory, aliases, toRecipient, recipientLabel, seatsFor, groupsFor, currentPeriodOf } from './messaging.js';
import { T_STATUS, PRIORITY, OPEN, tasksOf, childrenOf, updatesOf, ancestorsOf, descendantsOf, toLabel, fromLabel, isOverdue, isMine, isFromMe, touchersOf, touchedBy,
  createTask, setStatus, cancelTree, reassign, addNote, editTask, notesFor, markNotesRead, searchText,
  startWork, stopWork, openEntryOf, timeTotals, entryHours, time214Rows, TIME_WHO_NOTE } from './tasks.js';
import { PA_CATS } from './costlib.js';
import { when, localInput } from './when.js';

mountShell({ module: 'tasks' });
const $ = (s, r = document) => r.querySelector(s);
const S = { inc: null, sel: null, view: 'board', who: 'all', form: null, q: '', open: new Set() };
function toast(msg, err, ms = 4500) { const t = $('#toast'); t.innerHTML = msg; t.classList.toggle('err', !!err); t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), ms); }
const me = () => currentUser();
const needMe = () => { if (me()) return true; toast('Type your name in "You are" first, so the task is credited to you.', true); $('#me').focus(); return false; };
const incs = () => store.list('incidents').sort((a, b) => (a.status === 'closed') - (b.status === 'closed') || b.updatedAt.localeCompare(a.updatedAt));
const per = () => S.inc ? currentPeriodOf(S.inc)?.id || null : null;
const sel = () => S.sel && store.get('tasks', S.sel);
const hrs = (x) => `${Number(x || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })} h`;
const hm = (iso) => iso ? new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }) : '';
const qv = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
function download(name, text) { const u = URL.createObjectURL(new Blob([text], { type: 'text/csv' })); const l = document.createElement('a'); l.href = u; l.download = name; l.click(); setTimeout(() => URL.revokeObjectURL(u), 2000); }
const fmtDue = (t) => t.due ? new Date(t.due).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }) : '';

function filtered() {
  const name = me(), al = aliases(name), q = S.q.trim().toLowerCase();
  return tasksOf(S.inc).filter(t => (S.who === 'all' || (S.who === 'mine' ? isMine(t, name, al) : S.who === 'from' ? isFromMe(t, name) : touchedBy(t, name)))
    && (!q || q.split(/\s+/).every(w => searchText(t).includes(w))));
}
const progress = (t) => { const k = childrenOf(t.id).filter(c => c.status !== 'cancelled'); return k.length ? { done: k.filter(c => c.status === 'done').length, n: k.length } : null; };

// ── render ──────────────────────────────────────────────────────────────
function renderIncidents() {
  const list = incs();
  $('#inc').innerHTML = `${list.map(i => `<option value="${i.id}"${i.id === S.inc ? ' selected' : ''}>${esc(i.name || 'Untitled incident')}${i.exercise ? ' (exercise)' : ''}${i.status === 'closed' ? ' (closed)' : ''}</option>`).join('')}<option value=""${!S.inc ? ' selected' : ''}>Day-to-day (no incident)</option>`;
  $('#me').value = me() || '';
  const d = directory();
  $('#dirNames').innerHTML = d.names.map(n => `<option>${esc(n)}</option>`).join('');
  const p = per();
  const opts = [...seatsFor(S.inc, p), ...(S.inc && p ? groupsFor(S.inc, p).map(g => g.label) : []), ...d.names];
  $('#toList').innerHTML = [...new Set(opts)].map(o => `<option>${esc(o)}</option>`).join('');
  $('#posList').innerHTML = [...new Set(store.list('ratelabor').map(r => r.position).filter(Boolean))].sort().map(o => `<option>${esc(o)}</option>`).join('');
}
function render() {
  const list = filtered(), all = tasksOf(S.inc), name = me(), al = aliases(name);
  const mineOpen = all.filter(t => OPEN.includes(t.status) && isMine(t, name, al)).length, over = all.filter(t => isOverdue(t)).length;
  $('#count').innerHTML = `${list.length} of ${all.length} task${all.length === 1 ? '' : 's'}${name ? ` · <b>${mineOpen}</b> open for you` : ''}${over ? ` · <span class="warnl">${over} overdue</span>` : ''}`;
  renderNotes();
  $('#main').innerHTML = !all.length ? '<p class="hint">No tasks yet. Give the first one with + New task: from the Policy Group to the EOC Director, or from the Director to a section.</p>'
    : S.view === 'board' ? board(list) : tree(list);
  renderSide();
}
function renderNotes() {
  const ns = notesFor(me(), { unreadOnly: true }).filter(n => !S.inc || n.incidentId === S.inc || !n.incidentId);
  $('#notes').innerHTML = ns.length ? `<div class="tknotes"><div class="tknh"><b>For you (${ns.length})</b><button class="small ghost" id="readAll">Mark all read</button></div>${ns.slice(0, 8).map(n => `<button class="tkn k-${n.kind}" data-note="${n.taskId}"><span>${esc(n.text)}</span><i>${esc(when(n.at))}</i></button>`).join('')}${ns.length > 8 ? `<p class="hint">${ns.length - 8} more.</p>` : ''}</div>` : '';
}
function card(t) {
  const p = progress(t), anc = ancestorsOf(t), name = me(), working = (t.time || []).filter(e => !e.end).length;
  return `<button class="tkcard${t.id === S.sel ? ' on' : ''}${isOverdue(t) ? ' over' : ''}" data-t="${t.id}" style="--c:${T_STATUS[t.status].color};--p:${PRIORITY[t.priority]?.color || '#8b9bb0'}">
    <span class="tkc"><b>${esc(t.code)}</b>${t.priority !== 'normal' ? `<span class="pri">${PRIORITY[t.priority].label}</span>` : ''}${isMine(t, name) ? '<span class="you">For you</span>' : ''}${anc.length ? `<span class="par">in ${esc(anc[anc.length - 1].code)}</span>` : ''}</span>
    <span class="tkt">${esc(t.title)}</span>
    <span class="tkm">To ${esc(toLabel(t))}${t.due ? ` · due ${esc(fmtDue(t))}` : ''}${p ? ` · ${p.done}/${p.n} subtasks` : ''}${working ? ` · <b class="tkwork">${working} working now</b>` : ''}</span>
    ${p ? `<span class="bar"><i style="width:${Math.round(100 * p.done / p.n)}%"></i></span>` : ''}</button>`;
}
function board(list) {
  const cols = ['new', 'working', 'blocked', 'done'];
  return `<div class="tkboard">${cols.map(st => { const xs = list.filter(t => t.status === st).sort((a, b) => (st === 'done' ? (b.doneAt || '').localeCompare(a.doneAt || '') : (PRIO(a) - PRIO(b)) || (a.due || 'z').localeCompare(b.due || 'z')));
    return `<div class="tkcol" style="--c:${T_STATUS[st].color}"><h3>${T_STATUS[st].label} <span>${xs.length}</span></h3>${xs.slice(0, st === 'done' ? 30 : 200).map(card).join('') || '<p class="hint">None</p>'}</div>`; }).join('')}</div>
    ${list.some(t => t.status === 'cancelled') ? `<p class="hint">${list.filter(t => t.status === 'cancelled').length} cancelled (Tree view shows them).</p>` : ''}`;
}
const PRIO = (t) => ({ urgent: 0, high: 1, normal: 2 })[t.priority] ?? 2;
function tree(list) {
  const ids = new Set(list.map(t => t.id)), keep = new Set();
  for (const t of list) { keep.add(t.id); for (const a of ancestorsOf(t)) keep.add(a.id); }
  const all = tasksOf(S.inc).filter(t => keep.has(t.id));
  const kids = (pid) => all.filter(t => (t.parentId || null) === pid).sort((a, b) => a.seq - b.seq);
  const row = (t) => {
    const k = kids(t.id), open = S.open.has(t.id) || !!S.q || S.who !== 'all', p = progress(t);
    return `<li><div class="trow${t.id === S.sel ? ' on' : ''}${ids.has(t.id) ? '' : ' ctx'}${isOverdue(t) ? ' over' : ''}" style="--c:${T_STATUS[t.status].color}">
      ${k.length ? `<button class="tw" data-tw="${t.id}" aria-expanded="${open}" aria-label="${open ? 'Collapse' : 'Expand'}">${open ? '▾' : '▸'}</button>` : '<span class="tw"></span>'}
      <button class="tl" data-t="${t.id}"><b>${esc(t.code)}</b> ${esc(t.title)}<span class="tkm"> · ${esc(toLabel(t))}${t.due ? ` · due ${esc(fmtDue(t))}` : ''}${p ? ` · ${p.done}/${p.n}` : ''}</span></button>
      <span class="ast" style="border-color:${T_STATUS[t.status].color}">${T_STATUS[t.status].label}</span></div>
      ${k.length && open ? `<ul>${k.map(row).join('')}</ul>` : ''}</li>`;
  };
  return `<ul class="tktree">${kids(null).map(row).join('')}</ul>`;
}
function renderSide() {
  const side = $('#side');
  if (S.form) return formHTML();
  const t = sel();
  if (!t) { side.innerHTML = '<p class="hint">Pick a task to see its subtasks, people and updates.</p>'; return; }
  const name = me(), mine = isMine(t, name), anc = ancestorsOf(t), kids = childrenOf(t.id), p = progress(t), open = OPEN.includes(t.status);
  const ups = updatesOf(t.id);
  side.innerHTML = `
    ${anc.length ? `<nav class="crumbs">${anc.map(a => `<button data-t="${a.id}">${esc(a.code)} ${esc(a.title.length > 28 ? `${a.title.slice(0, 27)}…` : a.title)}</button>`).join('<span>›</span>')}</nav>` : ''}
    <div class="tkh"><h2><span class="code">${esc(t.code)}</span> ${esc(t.title)}</h2><span class="ast" style="border-color:${T_STATUS[t.status].color}">${T_STATUS[t.status].label}</span></div>
    <dl class="tkdl">
      <dt>To</dt><dd>${esc(toLabel(t))}${(t.toNames || []).length && t.to?.k !== 'person' ? ` <span class="faint">(${esc(t.toNames.join(', '))})</span>` : ''}${mine ? ' <span class="you">you</span>' : ''}</dd>
      <dt>From</dt><dd>${esc(fromLabel(t))}${t.receivedFrom ? `; received from ${esc(t.receivedFrom)}` : ''}</dd>
      <dt>Given</dt><dd>${esc(when(t.createdAt))}${t.acceptedAt ? `; accepted ${esc(when(t.acceptedAt))}${t.acceptedBy ? ` by ${esc(t.acceptedBy)}` : ''}` : ''}${t.doneAt && t.status === 'done' ? `; done ${esc(when(t.doneAt))}` : ''}</dd>
      ${t.due ? `<dt>Due</dt><dd class="${isOverdue(t) ? 'warnl' : ''}">${esc(when(t.due))}${isOverdue(t) ? ' (overdue)' : ''}</dd>` : ''}
      ${t.priority !== 'normal' ? `<dt>Priority</dt><dd>${PRIORITY[t.priority].label}</dd>` : ''}
      ${t.paCat ? `<dt>PA cat.</dt><dd>${esc(PA_CATS[t.paCat] || t.paCat)}</dd>` : ''}
    </dl>
    ${t.detail ? `<p class="tkdet">${esc(t.detail)}</p>` : ''}
    <div class="btns">
      ${t.status === 'new' ? '<button class="primary" data-a="accept">Accept</button>' : ''}
      ${open ? `<button class="primary-soft" data-a="done">Done</button>${t.status === 'blocked' ? '<button data-a="unblock">Unblocked</button>' : '<button data-a="blocked">Needs help</button>'}` : '<button data-a="reopen">Reopen</button>'}
      ${open ? '<button data-a="reassign">Reassign</button><button data-a="edit">Edit</button><button class="ghost" data-a="cancel">Cancel task</button>' : ''}
    </div>
    <div id="inl"></div>
    <h3>Subtasks${p ? ` <span class="faint">${p.done} of ${p.n} done</span>` : ''}</h3>
    ${p ? `<span class="bar big"><i style="width:${Math.round(100 * p.done / p.n)}%"></i></span>` : ''}
    ${kids.map(c => `<button class="subrow" data-t="${c.id}" style="--c:${T_STATUS[c.status].color}"><b>${esc(c.code)}</b><span>${esc(c.title)}<i>${esc(toLabel(c))}${c.due ? ` · due ${esc(fmtDue(c))}` : ''}</i></span><span class="ast" style="border-color:${T_STATUS[c.status].color}">${T_STATUS[c.status].label}</span></button>`).join('')}
    ${open ? `<button class="small" data-a="sub">+ Subtask${mine ? ': delegate part of this' : ''}</button>` : ''}
    ${timeHTML(t, name, open)}
    <h3>People on this task</h3><p class="meta">${touchersOf(t).map(esc).join(', ') || 'None yet'}</p>
    <h3>Updates</h3>
    <ol class="ups">${ups.map(u => `<li class="u-${u.kind}"><span class="uw">${esc(u.by || 'Unknown')}${u.byPosition ? `, ${esc(u.byPosition)}` : ''} · ${esc(when(u.at))}</span>${esc(u.text)}</li>`).join('')}</ol>
    <div class="noteadd"><textarea id="note" rows="2" placeholder="Add an update. It goes to ${esc(mine && !isFromMe(t, name) ? t.from || 'the sender' : toLabel(t))}; everyone on the task can see it."></textarea><button class="small" data-a="note">Add update</button></div>`;
  if (name) markNotesRead(name, t.id);
}
function timeHTML(t, name, open) {
  const E = t.time || [], tot = timeTotals(E), mine = name ? openEntryOf(t, name) : null;
  return `<h3>Time${tot.hours ? ` <span class="faint">${hrs(tot.hours)} total${tot.open ? ', running' : ''}</span>` : ''}${t.exercise ? ' <span class="tkex">EX</span>' : ''}</h3>
    ${mine ? `<div class="tkstart"><button class="primary" data-a="stop">Stop work</button><span class="meta">${esc(name)}${mine.position ? `, ${esc(mine.position)}` : ''}: working since ${esc(hm(mine.start))} (${hrs(entryHours(mine))} so far)</span></div>`
      : open || E.length ? `<div class="tkstart">${open ? `<label>Position (optional)<input id="tw_pos" list="posList" placeholder="Equipment Operator" autocomplete="off"></label><button class="primary-soft" data-a="start">Start work${name ? ` as ${esc(name)}` : ''}</button>` : ''}</div>` : ''}
    ${tot.people.length ? `<p class="meta tkppl">${tot.people.map(p => `<span><b>${esc(p.who)}</b> ${hrs(p.hours)}${p.open ? ' <i class="tkwork">working now</i>' : ''}</span>`).join('')}</p>` : ''}
    ${E.length ? `<ul class="tktimes">${E.slice().sort((a, b) => String(b.start).localeCompare(String(a.start))).map(e => `<li><span><b>${esc(e.who)}</b>${e.position ? `, ${esc(e.position)}` : ''}</span><span class="faint">${esc(hm(e.start))} to ${e.end ? esc(hm(e.end)) : 'now'}</span><span>${hrs(e.end ? e.hours : entryHours(e))}</span>${!e.end && !(name && e.who.trim().toLowerCase() === name.trim().toLowerCase()) ? `<button class="small ghost" data-a="stopx" data-who="${esc(e.who)}">Stop</button>` : ''}</li>`).join('')}</ul>` : ''}
    <p class="hint">${esc(TIME_WHO_NOTE)} ${t.incidentId ? 'Start and stop go on the incident log under that name, so they show on that person\'s ICS 214. Costs and Grants can turn finished time into labor costs.' : 'This is a day-to-day task: the time stays on the task. Put the task on an incident for the ICS 214 and Costs.'} No location is recorded.</p>
    ${E.length ? '<button class="small" data-a="time214">214 lines (CSV)</button>' : ''}`;
}
function formHTML() {
  const f = S.form, parent = f.parentId && store.get('tasks', f.parentId), t = f.edit && store.get('tasks', f.edit);
  const r = t || {};
  $('#side').innerHTML = `<div class="cform"><h3>${t ? `Edit ${esc(t.code)}` : parent ? `Subtask of ${esc(parent.code)}` : 'New task'}</h3>
    ${parent ? `<p class="meta">${esc(parent.code)} ${esc(parent.title)}</p>` : ''}
    <label>What needs doing<input id="f_title" value="${esc(r.title || '')}" placeholder="${parent ? 'The piece you are handing off' : 'Open a shelter for 200 on the east side'}" autocomplete="off"></label>
    <label>Details<textarea id="f_detail" rows="3" placeholder="What done looks like, limits, who to work with">${esc(r.detail || '')}</textarea></label>
    ${t ? '' : `<label>To (position, group or person)<input id="f_to" list="toList" placeholder="${parent ? 'Operations Section Chief, Shelter Team, a name' : 'EOC Director, Logistics Section Chief, a name'}" autocomplete="off"></label>`}
    <div class="row"><label>Priority<select id="f_pri">${Object.entries(PRIORITY).map(([k, p]) => `<option value="${k}"${k === (r.priority || 'normal') ? ' selected' : ''}>${p.label}</option>`).join('')}</select></label><label>Due<input id="f_due" type="datetime-local" value="${r.due ? esc(localInput(r.due)) : ''}"></label></div>
    <label>FEMA PA category (optional, for cost recovery)<select id="f_cat"><option value="">None</option>${Object.entries(PA_CATS).map(([k, l]) => `<option value="${k}"${k === (r.paCat || parent?.paCat || '') ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
    ${!t && !parent ? '<label>Received from (optional)<input id="f_recv" placeholder="Policy Group, County Judge, verbal at 14:05" autocomplete="off"></label>' : ''}
    <p class="hint">From ${esc(me() || 'you (type your name above)')}. ${t ? 'Changes to the task or due time notify the assignee.' : 'The assignee is notified; you are told when it is accepted, needs help or is done.'}</p>
    <div class="btns"><button class="primary" id="f_save">${t ? 'Save' : 'Give task'}</button><button class="ghost" id="f_cancel">Cancel</button></div></div>`;
  $('#f_title').focus();
}
function select(id) { S.sel = id; S.form = null; const t = sel(); if (t) for (const a of ancestorsOf(t)) S.open.add(a.id); render(); if (matchMedia('(max-width: 1000px)').matches) $('#side').scrollIntoView({ block: 'start' }); }
function inline(html) { $('#inl').innerHTML = html; $('#inl').querySelector('input, textarea')?.focus(); }

// ── events ──────────────────────────────────────────────────────────────
$('#inc').addEventListener('change', (e) => { S.inc = e.target.value || null; S.sel = null; S.form = null; if (S.inc) store.saveSettings({ lastIncident: S.inc }); const u = new URL(location.href); if (S.inc) u.searchParams.set('incident', S.inc); else u.searchParams.delete('incident'); u.searchParams.delete('task'); history.replaceState(null, '', u); renderIncidents(); render(); });
$('#me').addEventListener('change', (e) => { setCurrentUser(e.target.value.trim()); S.sel = null; S.form = null; render(); });
$('#q').addEventListener('input', (e) => { S.q = e.target.value; render(); });
$('#bNew').addEventListener('click', () => { if (!needMe()) return; S.form = { parentId: null }; renderSide(); });
document.querySelector('.tkbar').addEventListener('click', (e) => {
  const v = e.target.dataset.view, w = e.target.dataset.who;
  if (v) { S.view = v; document.querySelectorAll('[data-view]').forEach(b => b.classList.toggle('on', b === e.target)); }
  if (w) { S.who = w; document.querySelectorAll('[data-who]').forEach(b => b.classList.toggle('on', b === e.target)); }
  if (v || w) render();
});
$('#notes').addEventListener('click', (e) => {
  if (e.target.id === 'readAll') { markNotesRead(me()); return; }
  const n = e.target.closest('[data-note]'); if (n) select(n.dataset.note);
});
$('#main').addEventListener('click', (e) => {
  const tw = e.target.closest('[data-tw]'); if (tw) { const id = tw.dataset.tw; S.open.has(id) ? S.open.delete(id) : S.open.add(id); render(); return; }
  const b = e.target.closest('[data-t]'); if (b) select(b.dataset.t);
});
$('#side').addEventListener('click', (e) => {
  const go = e.target.closest('[data-t]'); if (go) return select(go.dataset.t);
  if (e.target.id === 'f_cancel') { S.form = null; renderSide(); return; }
  if (e.target.id === 'f_save') return saveForm();
  const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return;
  const t = sel(); if (!t) return;
  try {
    if (a === 'sub') { if (!needMe()) return; S.form = { parentId: t.id }; renderSide(); return; }
    if (a === 'edit') { S.form = { edit: t.id }; renderSide(); return; }
    if (a === 'time214') { download(`${t.code}_214_lines.csv`, time214Rows(t).map(r => r.map(qv).join(',')).join('\r\n')); return; }
    if (a === 'stopx') { if (!needMe()) return; const who = e.target.closest('[data-who]').dataset.who; if (!confirm(`Stop ${who}'s time on ${t.code}? It is recorded that you stopped it.`)) return; const d = stopWork(t.id, who, me()); toast(`${esc(who)}: ${hrs(d.hours)} on ${esc(t.code)}.`); render(); return; }
    if (a === 'start') { if (!needMe()) return; startWork(t.id, { who: me(), position: $('#tw_pos')?.value || '' }); toast(`Working on ${esc(t.code)}.${t.incidentId ? ' On the log.' : ''}`); render(); return; }
    if (a === 'stop') { if (!needMe()) return; const d = stopWork(t.id, me(), me()); toast(`Stopped: ${hrs(d.hours)} on ${esc(t.code)}.`); render(); return; }
    if (a === 'note') { if (!needMe()) return; const v = $('#note').value.trim(); if (!v) return; addNote(t.id, v, me()); toast('Update added.'); document.activeElement?.blur(); render(); return; }
    if (!needMe()) return;
    if (a === 'accept') { setStatus(t.id, 'working', me()); toast(`${esc(t.code)} accepted. ${esc(t.from)} is told.`); }
    else if (a === 'unblock') setStatus(t.id, 'working', me(), 'unblocked');
    else if (a === 'reopen') setStatus(t.id, t.acceptedAt ? 'working' : 'new', me());
    else if (a === 'blocked') inline('<div class="cform"><label>What do you need?<input id="i_txt" placeholder="A decision on the second shelter; 2 more buses"></label><div class="btns"><button class="small primary" data-a="blocked2">Send</button></div></div>');
    else if (a === 'blocked2') { setStatus(t.id, 'blocked', me(), $('#i_txt').value.trim()); toast(`${esc(t.from)} is told ${esc(t.code)} needs help.`); }
    else if (a === 'done') {
      const openKids = descendantsOf(t.id).filter(x => OPEN.includes(x.status));
      inline(`<div class="cform">${openKids.length ? `<p class="warnl">${openKids.length} subtask${openKids.length === 1 ? ' is' : 's are'} still open. They stay open; cancel them if no longer needed.</p>` : ''}<label>Result (optional)<input id="i_txt" placeholder="Shelter open at Crandall HS, capacity 220"></label><div class="btns"><button class="small primary" data-a="done2">Mark done</button></div></div>`);
    } else if (a === 'done2') { setStatus(t.id, 'done', me(), $('#i_txt').value.trim()); toast(`${esc(t.code)} done. ${esc(t.from)} is told.`); }
    else if (a === 'reassign') inline('<div class="cform"><label>Give it to<input id="i_txt" list="toList" placeholder="Position, group or person"></label><label>Why (optional)<input id="i_why"></label><div class="btns"><button class="small primary" data-a="reassign2">Reassign</button></div></div>');
    else if (a === 'reassign2') { const to = toRecipient($('#i_txt').value, S.inc, per()); if (!to) return toast('Who should have it?', true); reassign(t.id, to, me(), $('#i_why').value.trim()); toast(`${esc(t.code)} reassigned to ${esc(recipientLabel(to))}; they are notified.`); }
    else if (a === 'cancel') {
      const n = descendantsOf(t.id).filter(x => OPEN.includes(x.status)).length;
      inline(`<div class="cform"><p>${n ? `Cancel ${esc(t.code)} and its ${n} open subtask${n === 1 ? '' : 's'}? Each assignee is told.` : `Cancel ${esc(t.code)}? The assignee is told.`}</p><label>Why<input id="i_txt"></label><div class="btns"><button class="small primary" data-a="cancel2">Cancel task</button></div></div>`);
    } else if (a === 'cancel2') cancelTree(t.id, me(), $('#i_txt').value.trim());
    if (!['blocked', 'done', 'reassign', 'cancel'].includes(a)) { document.activeElement?.blur(); render(); }
  } catch (err) { toast(esc(err.message), true); }
});
function saveForm() {
  if (!needMe()) return;
  const f = S.form, v = (id) => $(`#${id}`)?.value.trim() || '';
  const dueMs = Date.parse(v('f_due')), due = isFinite(dueMs) ? new Date(dueMs).toISOString() : null;
  try {
    if (f.edit) { editTask(f.edit, { title: v('f_title'), detail: v('f_detail'), priority: v('f_pri'), due, paCat: v('f_cat') }, me()); S.form = null; S.sel = f.edit; render(); toast('Saved.'); return; }
    const to = toRecipient(v('f_to'), S.inc, per());
    const t = createTask({ incidentId: S.inc, parentId: f.parentId, title: v('f_title'), detail: v('f_detail'), priority: v('f_pri'), due, to, receivedFrom: v('f_recv'), paCat: v('f_cat') }, me());
    S.form = null; S.sel = t.id; if (t.parentId) S.open.add(t.parentId);
    render(); toast(`${esc(t.code)} given to ${esc(recipientLabel(t.to))}.${t.toNames.length || t.to.k === 'person' ? ' They are notified.' : ' Nobody holds that seat on the org chart yet; whoever takes it will see it.'}`);
  } catch (err) { toast(esc(err.message), true); }
}
for (const c of ['tasks', 'taskupdates', 'tasknotes', 'incidents', 'org', 'roster', 'ratelabor']) store.on(c, () => { if (c === 'incidents' || c === 'org' || c === 'roster' || c === 'ratelabor') renderIncidents(); if (S.form || document.activeElement?.closest('#inl, .noteadd')) { renderNotes(); return; } render(); });
setInterval(() => { if (!S.form && !document.activeElement?.closest('#inl, .noteadd, .tkstart')) render(); }, 60000);

// ── start ───────────────────────────────────────────────────────────────
const qs = new URLSearchParams(location.search);
const want = qs.get('task') && store.get('tasks', qs.get('task'));
S.inc = want ? want.incidentId : qs.has('incident') ? qs.get('incident') || null : store.settings().lastIncident || incs().find(i => i.status !== 'closed')?.id || null;
if (S.inc && !store.get('incidents', S.inc)) S.inc = null;
renderIncidents();
if (want) select(want.id); else render();
