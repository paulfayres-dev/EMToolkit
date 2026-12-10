// Control Room: every open incident side by side, sorted by what needs
// attention, with a feed of the latest log entries across them.
import * as store from './store.js';
import { esc } from './store.js';
import { mountShell } from './shell.js';
import { hm, when } from './when.js';
import { incidentPicture } from './boardlib.js';

mountShell({ module: 'control' });
const $ = (s) => document.querySelector(s);
const COLS = ['periods', 'tasks', 'log', 'lifelines', 'requests', 'declarations', 'areas', 'boards', 'boardrows'];
const q = (id) => `?incident=${encodeURIComponent(id)}`;

function card(i, p) {
  const col = p.attention >= 5 ? '#ff3b5c' : p.attention ? '#ffd166' : '#2ee6a6';
  const k = (n, label, href, warn = 'w') => `<a href="${href}" class="${n ? warn : ''}"><b>${n}</b>${label}</a>`;
  return `<div class="crc" style="--c:${col}" data-inc="${i.id}"><h3><a href="ops.html${q(i.id)}">${esc(i.name || 'Untitled incident')}</a>${i.exercise ? '<span class="ex">EX</span>' : ''}</h3>
    <div class="sub">${esc(i.type || 'Incident')}${i.phase === 'recovery' ? ' · Recovery' : ' · Response'}${p.period ? ` · Operational Period ${p.period.n}, ${p.period.hoursLeft > 0 ? `${p.period.hoursLeft} hours left` : 'ended'}` : ' · No Operational Period'}</div>
    <div class="crk">${k(p.tasks.overdue, 'tasks overdue', `tasks.html${q(i.id)}`, 'r')}${k(p.tasks.help, 'need help', `tasks.html${q(i.id)}`, 'r')}${k(p.tasks.open, 'tasks open', `tasks.html${q(i.id)}`, '')}
      ${k(p.sigPending, 'events to approve', `sitrep.html${q(i.id)}`)}${k(p.requests.urgent, 'urgent requests', `resources.html${q(i.id)}`, 'r')}${k(p.boards.red, 'board rows in red', `boards.html${q(i.id)}`, 'r')}</div>
    <div class="tags">${p.unstable.map(u => `<span class="r">${esc(u)} unstable</span>`).join('')}${p.requests.starNotFilled ? `<span class="r">${p.requests.starNotFilled} STAR not filled</span>` : ''}${p.decls.active.map(d => `<span class="g">${esc(d)}</span>`).join('')}${p.decls.expiring ? `<span class="r">Declaration lapsing within 24 hours</span>` : ''}${p.evac ? `<span class="r">${p.evac} protective action${p.evac === 1 ? '' : 's'} in effect</span>` : ''}${p.requests.open ? `<span>${p.requests.open} requests open</span>` : ''}${p.boards.n ? `<span>${p.boards.n} boards</span>` : ''}</div>
    ${p.latest.length ? `<ul>${p.latest.map(l => `<li>${esc(hm(l.at))} ${esc((l.text || '').split('\n')[0].slice(0, 140))}</li>`).join('')}</ul>` : ''}
    <div class="crlinks"><a href="ops.html${q(i.id)}">Incident Log</a><a href="sitrep.html${q(i.id)}">Situation Report</a><a href="boards.html${q(i.id)}">Plays &amp; Boards</a><a href="tasks.html${q(i.id)}">Tasks</a><a href="resources.html${q(i.id)}">Requests</a><a href="sa.html">Dashboard</a></div></div>`;
}
function render() {
  const data = Object.fromEntries(COLS.map(c => [c, store.list(c)])), now = Date.now();
  const open = store.list('incidents', i => i.status !== 'closed').map(i => ({ i, p: incidentPicture(i, data, now) })).sort((a, b) => b.p.attention - a.p.attention || (b.i.updatedAt || '').localeCompare(a.i.updatedAt || ''));
  const real = open.filter(x => !x.i.exercise), ex = open.filter(x => x.i.exercise);
  $('#crReal').innerHTML = real.map(x => card(x.i, x.p)).join('') || '<p class="hint">No open incidents. Start one on the <a href="ops.html">Incident Log</a>.</p>';
  $('#crEx').innerHTML = ex.map(x => card(x.i, x.p)).join('');
  $('#crExSec').classList.toggle('hidden', !ex.length);
  const names = Object.fromEntries(real.map(x => [x.i.id, x.i.name]));
  const feed = data.log.filter(l => !l.deletedAt && names[l.incidentId]).sort((a, b) => (b.at || '').localeCompare(a.at || '')).slice(0, 25);
  $('#crFeed').innerHTML = `<div class="crfeed">${feed.map(l => `<div><span class="t">${esc(when(l.at))}</span><span class="i">${esc(names[l.incidentId])}</span>${esc((l.text || '').split('\n')[0].slice(0, 200))}${l.from ? ` <span class="hint">${esc(l.from)}</span>` : ''}</div>`).join('') || '<p class="hint">Nothing logged yet.</p>'}</div>`;
}
let pend = null;
for (const c of ['incidents', ...COLS]) store.on(c, () => { if (!pend) pend = setTimeout(() => { pend = null; render(); }, 50); });
setInterval(render, 60000);
render();
