// Messages: threads between people, on an incident or day to day.
// Each message and its reply is filed as an ICS 213 behind the scenes.
import * as store from './store.js';
import { esc } from './store.js';
import { mountShell } from './shell.js';
import { currentUser, setCurrentUser, threadsFor, markRead, sendMessage, directory, isFrom } from './messaging.js';
import { buildContext, packet } from './icsforms.js';
import { agency } from './agency.js';

mountShell({ module: 'messages' });
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const S = { box: 'inbox', open: null, compose: false, inc: 'any' };
const pad2 = (n) => String(n).padStart(2, '0');
const when = (iso) => { const d = new Date(iso), now = new Date(); return d.toDateString() === now.toDateString() ? `${pad2(d.getHours())}:${pad2(d.getMinutes())}` : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); };
const full = (iso) => { const d = new Date(iso); return `${d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
function colorFor(name) { let h = 0; for (const c of name || '?') h = (h * 31 + c.charCodeAt(0)) % 360; return `hsl(${h} 70% 62%)`; }
const initials = (n) => (n || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('') || '?';
function toast(msg, err) { const t = $('#toast'); t.innerHTML = msg; t.classList.toggle('err', !!err); t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), 4000); }
const incName = (id) => { const i = id ? store.get('incidents', id) : null; return i ? `${i.exercise ? 'EXERCISE · ' : ''}${i.name}` : 'Day-to-day'; };
const activeIncs = () => store.list('incidents', i => i.status !== 'closed').sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

function renderDir() {
  const d = directory();
  $('#dirNames').innerHTML = d.names.map(n => `<option>${esc(n)}</option>`).join('');
  $('#dirTo').innerHTML = [...d.names, ...d.positions].map(n => `<option>${esc(n)}</option>`).join('');
  const sel = $('#incFilter'), cur = sel.value;
  sel.innerHTML = `<option value="any">Any incident or day-to-day</option><option value="">Day-to-day only</option>${store.list('incidents').map(i => `<option value="${i.id}">${esc(incName(i.id))}</option>`).join('')}`;
  sel.value = [...sel.options].some(o => o.value === cur) ? cur : 'any';
}
function list() {
  return threadsFor(currentUser(), { box: S.box }).filter(t => S.inc === 'any' || (t.incidentId || '') === S.inc);
}
function renderList() {
  const me = currentUser(), L = list();
  $('#threads').innerHTML = !me && S.box !== 'all' ? '<div class="emptyhint">Type your name in "You are" to see your messages.</div>'
    : L.length ? L.map(t => `<button class="thr ${t.id === S.open ? 'on' : ''} ${t.unread ? 'unread' : ''}" data-t="${t.id}">
        <div class="tl1"><b>${esc(t.people.filter(p => p.toLowerCase() !== me.toLowerCase()).join(', ') || me)}</b><span class="tt">${when(t.last.at)}</span></div>
        <div class="tl2">${t.unread ? `<span class="ud">${t.unread}</span>` : ''}${esc(t.subject)}</div>
        <div class="tl3">${isFrom(t.last, me) ? 'You: ' : ''}${esc(t.last.text.slice(0, 90))}</div>
        <div class="tl4"><span class="itag ${t.root.exercise ? 'ex' : ''}">${esc(incName(t.incidentId))}</span>${t.msgs.length > 1 ? `<span>${t.msgs.length} messages</span>` : ''}</div></button>`).join('')
      : `<div class="emptyhint">${S.box === 'inbox' ? 'No messages to you yet.' : S.box === 'sent' ? 'Nothing sent yet.' : 'No messages on this device yet.'}</div>`;
}
function renderView() {
  const v = $('#mview');
  document.body.classList.toggle('mthreadopen', !!(S.open || S.compose));
  if (S.compose) return renderCompose(v);
  const t = S.open && threadsFor(currentUser(), { box: 'all' }).find(x => x.id === S.open);
  if (!t) { v.innerHTML = '<div class="emptyhint big">Pick a conversation, or start a new message.<br><br>Messages about an incident show in its Incident Log, and every message and reply is filed as an ICS 213 you can print from the incident\'s ICS forms or from My activity.</div>'; return; }
  const me = currentUser();
  v.innerHTML = `<div class="vhead"><button class="ghost small back" data-back>‹ Back</button>
      <div class="vt"><h2>${esc(t.subject)}</h2><div class="vm"><span class="itag ${t.root.exercise ? 'ex' : ''}">${esc(incName(t.incidentId))}</span> ${esc(t.people.join(', '))}</div></div>
      <button class="small" data-213 title="Print this conversation as ICS 213 general messages">ICS 213</button></div>
    ${t.root.exercise ? '<div class="exbanner">EXERCISE · training data, not a real event</div>' : ''}
    <div class="bubbles" id="bubbles">${t.msgs.map(m => `<div class="bub ${isFrom(m, me) ? 'me' : ''}">
      <div class="bh"><span class="av" style="background:${colorFor(m.from)}">${esc(initials(m.from))}</span><b>${esc(m.from)}</b>${m.fromPosition ? `<span class="pos">${esc(m.fromPosition)}</span>` : ''}<span class="to">to ${esc((m.to || []).join(', '))}</span><span class="tm">${full(m.at)}${m.msgNo ? ` · #${m.msgNo}` : ''}</span></div>
      <div class="bt">${esc(m.text).replace(/\n/g, '<br>')}</div></div>`).join('')}</div>
    <form class="rbox" id="replyForm"><textarea id="rText" rows="2" placeholder="Reply to everyone in this conversation (Enter sends, Shift+Enter for a new line)"></textarea><button class="primary" type="submit">Send</button></form>`;
  const b = $('#bubbles'); b.scrollTop = b.scrollHeight;
  if (me) markRead(t.id, me);
}
function renderCompose(v) {
  const q = new URLSearchParams(location.search);
  const inc = S.composeInc ?? (q.get('incident') || '');
  v.innerHTML = `<div class="vhead"><button class="ghost small back" data-back>‹ Back</button><div class="vt"><h2>New message</h2></div></div>
    <form class="cform" id="newForm">
      <label>To<input id="nTo" list="dirTo" placeholder="Name or ICS position; separate several with commas" value="${esc(S.composeTo || '')}"></label>
      <label>Subject<input id="nSubj"></label>
      <label>About<select id="nInc"><option value="">Day-to-day (no incident)</option>${activeIncs().map(i => `<option value="${i.id}"${i.id === inc ? ' selected' : ''}>${esc(incName(i.id))}</option>`).join('')}</select></label>
      <label>Message<textarea id="nText" rows="6"></textarea></label>
      <p class="hint">Filed as an ICS 213 general message${inc ? ' on the incident' : ''}. The first reply from someone else fills in the reply section.</p>
      <div class="row btns"><button class="primary" type="submit">Send</button><button type="button" data-back>Cancel</button></div></form>`;
  setTimeout(() => $(S.composeTo ? '#nSubj' : '#nTo')?.focus(), 20);
}
function render() { renderDir(); renderList(); renderView(); }

function send213(t) {
  const inc = t.incidentId ? store.get('incidents', t.incidentId) : null;
  const a = agency();
  const c = buildContext({ incident: inc || { name: '' }, period: null, from: 0, to: Date.now() + 60000, messages: t.msgs,
    preparer: { name: currentUser() } });
  if (!inc) c.inc = { name: `${a.short || a.name || 'Agency'} daily operations` };
  for (const x of c.msg213) if (!inc) x.incidentName = '';
  const w = window.open('', '_blank'); if (!w) { toast('Allow pop-ups to open the form.', true); return; }
  w.document.write(packet(['213'], c)); w.document.close();
}

document.addEventListener('click', (e) => {
  const th = e.target.closest('[data-t]');
  if (th) { S.open = th.dataset.t; S.compose = false; history.replaceState(null, '', `#t=${S.open}`); render(); return; }
  if (e.target.closest('[data-back]')) { S.open = null; S.compose = false; S.composeTo = ''; history.replaceState(null, '', location.pathname + location.search); render(); return; }
  if (e.target.closest('[data-213]')) { const t = threadsFor(currentUser(), { box: 'all' }).find(x => x.id === S.open); if (t) send213(t); return; }
  const bx = e.target.closest('[data-box]');
  if (bx) { S.box = bx.dataset.box; $$('[data-box]').forEach(b => b.classList.toggle('on', b === bx)); renderList(); }
});
$('#btnNew').addEventListener('click', () => { S.compose = true; S.open = null; S.composeInc = null; render(); });
$('#incFilter').addEventListener('change', (e) => { S.inc = e.target.value; renderList(); });
$('#me').addEventListener('change', (e) => {
  // A different person at the same computer starts at their own inbox.
  setCurrentUser(e.target.value); S.box = 'inbox'; S.open = null; S.compose = false;
  $$('[data-box]').forEach(b => b.classList.toggle('on', b.dataset.box === 'inbox'));
  render();
});
document.addEventListener('submit', (e) => {
  e.preventDefault();
  try {
    if (e.target.id === 'replyForm') {
      const text = $('#rText').value; if (!text.trim()) return;
      sendMessage({ text, threadId: S.open }); $('#rText').value = '';
    } else if (e.target.id === 'newForm') {
      const m = sendMessage({ to: $('#nTo').value.split(',').map(s => s.trim()).filter(Boolean), subject: $('#nSubj').value, text: $('#nText').value, incidentId: $('#nInc').value || null });
      S.compose = false; S.open = m.threadId; S.box = 'sent'; $$('[data-box]').forEach(b => b.classList.toggle('on', b.dataset.box === 'sent'));
      history.replaceState(null, '', `#t=${S.open}`); toast('Sent. Filed as an ICS 213.');
    }
    render();
  } catch (err) { toast(esc(err.message), true); if (!currentUser()) $('#me').focus(); }
});
document.addEventListener('keydown', (e) => {
  if (e.target.id === 'rText' && e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#replyForm').requestSubmit(); }
});
for (const c of ['messages', 'incidents', 'roster', 'settings']) store.on(c, () => { renderDir(); renderList(); if (c === 'messages' && S.open && !S.compose && !document.activeElement?.closest('#replyForm')) renderView(); });

// Boot: #t=<thread> opens one; ?to=Name&incident=<id> starts a new one.
$('#me').value = currentUser();
const hm = location.hash.match(/^#t=(.+)$/);
const q = new URLSearchParams(location.search);
if (hm) S.open = decodeURIComponent(hm[1]);
else if (q.get('to') || q.get('new')) { S.compose = true; S.composeTo = q.get('to') || ''; S.composeInc = q.get('incident') || ''; }
render();
