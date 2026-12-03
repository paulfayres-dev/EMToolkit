// My activity: what one person logged, posted and sent, day to day or on
// incidents, for any date range, with the ICS 214 and 213s built from it.
import * as store from './store.js';
import { esc } from './store.js';
import { mountShell, openActivity } from './shell.js';
import { currentUser, directory, positionOf } from './messaging.js';
import { buildContext, packet, entryText, atOf, ACT_MODES, KINDS } from './icsforms.js';
import { agency } from './agency.js';
import { hm, zoneAbbr } from './when.js';
import { richHTML } from './richtext.js';

mountShell({ module: 'activity' });
const $ = (s) => document.querySelector(s);
const pad2 = (n) => String(n).padStart(2, '0');
const dIn = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const same = (a, b) => (a || '').trim().toLowerCase() === (b || '').trim().toLowerCase() && !!(a || '').trim();
function toast(msg, err) { const t = $('#toast'); t.innerHTML = msg; t.classList.toggle('err', !!err); t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), 4000); }
const dayOps = () => { const a = agency(); return `${a.short || a.name || 'Agency'} daily operations`; };

function range() {
  const f = $('#from').value ? new Date(`${$('#from').value}T00:00`) : new Date(Date.now() - 864e5);
  const t = $('#to').value ? new Date(`${$('#to').value}T00:00`) : new Date();
  return { from: f.getTime(), to: t.getTime() + 864e5 };
}
function setQuick(q) {
  const now = new Date(), f = new Date(now);
  f.setDate(now.getDate() - ({ today: 0, week: 6, month: 29 }[q] || 0));
  $('#from').value = dIn(f); $('#to').value = dIn(now);
  document.querySelectorAll('[data-q]').forEach(b => b.classList.toggle('on', b.dataset.q === q));
}
function scopes() {
  const sel = $('#scope'), cur = sel.value || 'day';
  sel.innerHTML = `<option value="day">Day-to-day only</option><option value="all">Everything (day-to-day and incidents)</option>${store.list('incidents').sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map(i => `<option value="${i.id}">${i.exercise ? 'EXERCISE · ' : ''}${esc(i.name)}</option>`).join('')}`;
  sel.value = [...sel.options].some(o => o.value === cur) ? cur : 'day';
}
const incOf = (id) => id ? store.get('incidents', id) : null;
const inScope = (x) => { const s = $('#scope').value; return s === 'all' ? true : s === 'day' ? !x.incidentId : x.incidentId === s; };
// In "Everything", exercise items are labelled so they never read as real.
const tag = (x) => { if ($('#scope').value !== 'all' || !x.incidentId) return x; const i = incOf(x.incidentId); return { ...x, text: `${i?.exercise ? 'EXERCISE ' : ''}[${i?.name || 'incident'}] ${x.text}` }; };

function data() {
  const who = $('#who').value.trim(), R = range();
  const log = store.list('log', x => inScope(x) && same(x.from, who)).map(tag);
  const msgs = store.list('messages', m => inScope(m) && (same(m.from, who) || (m.to || []).some(t => same(t, who)))).map(tag);
  return { who, R, log, msgs };
}
function ctx(d, { messagesOnlyMine = false } = {}) {
  const s = $('#scope').value, inc = s !== 'day' && s !== 'all' ? incOf(s) : null;
  const c = buildContext({ incident: inc || { name: s === 'all' ? `${dayOps()} and incidents` : dayOps() }, period: null, from: d.R.from, to: d.R.to,
    log: d.log, messages: messagesOnlyMine ? d.msgs.filter(m => same(m.from, d.who)) : d.msgs, preparer: { name: d.who, position: positionOf(d.who, inc?.id) } });
  if (!inc) for (const x of c.msg213) x.incidentName = x.incidentId ? (incOf(x.incidentId)?.name || '') : '';
  return c;
}
function render() {
  const d = data(), c = ctx(d);
  const rows = c.entries;
  $('#sum').textContent = d.who ? `${rows.length} item${rows.length === 1 ? '' : 's'} · ${c.msg213.length} ICS 213 form${c.msg213.length === 1 ? '' : 's'}` : '';
  if (!d.who) { $('#items').innerHTML = '<div class="emptyhint">Type your name above, or set it in your profile.</div>'; return; }
  if (!rows.length) { $('#items').innerHTML = '<div class="emptyhint">Nothing in this range. Use <b>✎ Log activity</b> in the header to record a call, email, meeting or anything you did.</div>'; return; }
  let html = '', day = '';
  for (const x of rows) {
    const t = atOf(x), dl = new Date(t).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
    if (dl !== day) { day = dl; html += `<div class="dayhead">${dl} <small>${zoneAbbr(t)}</small></div>`; }
    const inc = incOf(x.incidentId);
    const lab = x.kind === 'activity' ? ACT_MODES[x.mode] || 'Activity' : x.digital ? (same(x.from, d.who) ? 'Sent' : 'Received') : KINDS[x.kind]?.label || x.kind;
    const body = x.digital ? `${same(x.from, d.who) ? `To ${esc(x.to)}` : `From ${esc(x.from)}`}${x.subject ? ` · <b>${esc(x.subject)}</b>` : ''}: ${esc(x.text)}` : x.kind === 'activity' && x.html ? `${x.with ? `With ${esc(x.with)}:` : ''}<div class="rich">${richHTML(x)}</div>` : esc(entryText(x));
    html += `<div class="aitem ${x.struck ? 'struck' : ''}"><span class="tm">${hm(t)}</span><span class="kb">${esc(lab)}</span>
      <div class="ab">${body}${x.key ? ' <span class="star">★</span>' : ''}</div>
      <span class="itag ${inc?.exercise ? 'ex' : ''}">${inc ? esc(inc.name) : 'Day-to-day'}</span>
      ${x.kind === 'activity' && same(x.from, currentUser()) ? `<button class="small" data-edit="${x.id}">Edit</button>` : x.digital ? `<a class="small btnlink" href="messages.html#t=${encodeURIComponent(x.threadId || x.id)}">Open</a>` : inc ? `<a class="small btnlink" href="ops.html?incident=${inc.id}">Log</a>` : ''}</div>`;
  }
  $('#items').innerHTML = html;
}
function open(ids, c) { const w = window.open('', '_blank'); if (!w) { toast('Allow pop-ups to open the forms.', true); return; } w.document.write(packet(ids, c, { 214: { person: c.preparer.name } })); w.document.close(); }

$('#b214').addEventListener('click', () => { const d = data(); if (!d.who) return toast('Say whose activity log.', true); open(['214'], ctx(d, { messagesOnlyMine: true })); });
$('#b213').addEventListener('click', () => { const d = data(); if (!d.msgs.length) return toast('No messages in this range.', true); open(['213'], ctx(d)); });
document.addEventListener('click', (e) => {
  const q = e.target.closest('[data-q]'); if (q) { setQuick(q.dataset.q); render(); }
  const ed = e.target.closest('[data-edit]'); if (ed) openActivity({ module: 'activity', edit: ed.dataset.edit });
});
for (const id of ['#who', '#scope', '#from', '#to']) $(id).addEventListener('change', () => { if (id === '#from' || id === '#to') document.querySelectorAll('[data-q]').forEach(b => b.classList.remove('on')); render(); });
for (const c of ['log', 'messages', 'incidents', 'settings']) store.on(c, () => { scopes(); if (!$('#who').value) $('#who').value = currentUser(); render(); });

$('#dirNames').innerHTML = directory().names.map(n => `<option>${esc(n)}</option>`).join('');
$('#who').value = currentUser();
scopes(); setQuick('week'); render();
