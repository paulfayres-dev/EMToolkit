// ESF job aid page: the built-in job aid plus the agency's own leads,
// contacts and notes (saved on the agency's record for that ESF).
import * as store from './store.js';
import { esc } from './store.js';
import { mountShell } from './shell.js';
import { ESFS, TOOLS, esfLabel } from './esf.js';
import { JOBAIDS, SOURCE_NOTE } from './jobaids.js';
import { when } from './when.js';

mountShell({ module: 'jobaid' });
const $ = (s) => document.querySelector(s);
let n = +new URLSearchParams(location.search).get('esf') || 1;
if (!JOBAIDS[n]) n = 1;
const local = () => store.list('jobaids', r => r.esf === n)[0] || null;
const FIELDS = [['lead', 'Lead agency (ours)', 'The department that leads this ESF'], ['support', 'Support agencies', 'Departments, partners, state and volunteer groups'], ['coord', 'ESF coordinator in the EOC', 'Name, then phone'], ['backup', 'Backup coordinator', 'Name, then phone'], ['annex', 'Our ESF annex', 'Where it is kept, or a link']];
const list = (a) => `<ul>${a.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`;
/** The deeper layer for a section: closed by default, opened with the "More detail" caret. */
const more = (J, k) => J.more?.[k]?.length ? `<details class="jamore"><summary>More detail</summary>${list(J.more[k])}</details>` : '';
const SECS = [['activate', 'Activate when'], ['first', 'First actions'], ['ongoing', 'Every Operational Period'], ['coordinate', 'Coordinate with'], ['records', 'Records to keep'], ['standdown', 'Stand down when']];

function render() {
  const e = ESFS.find(x => x.n === n), J = JOBAIDS[n], L = local() || {};
  document.title = `${esfLabel(n)} Job Aid · EM Toolkit`;
  $('#esf').innerHTML = ESFS.map(x => `<option value="${x.n}"${x.n === n ? ' selected' : ''}>${esc(esfLabel(x.n))}</option>`).join('');
  $('#back').href = './';
  const tools = Object.entries(TOOLS).filter(([, t]) => t.esf.includes(n));
  $('#aid').innerHTML = `
    <h1><span class="jai">${e.icon}</span>${esc(esfLabel(n))} <span class="jat">Job Aid</span></h1>
    <p class="japurp">${esc(J.purpose)}</p>
    <p class="hint">Federal coordinating agency: ${esc(J.fed)}.${J.state ? ` Texas primary agency: ${esc(J.state)}.` : ''} ${esc(SOURCE_NOTE)}</p>
    ${J.more ? '<p class="jatools2"><button class="small ghost" id="openAll">Open all detail</button></p>' : ''}
    <div class="jagrid">
      ${SECS.map(([k, h]) => `<section class="jas${k === 'first' ? ' first' : ''}"><h2>${h}</h2>${k === 'first' ? `<ol>${J.first.map(x => `<li><label class="jack"><input type="checkbox"> <span>${esc(x)}</span></label></li>`).join('')}</ol>` : list(J[k])}${more(J, k)}</section>`).join('')}
    </div>
    <section class="jas jaloc"><h2>Our agency</h2>
      <div class="jaf">${FIELDS.map(([k, t, ph]) => `<label>${t}<input data-k="${k}" value="${esc(L[k] || '')}" placeholder="${esc(ph)}"></label>`).join('')}</div>
      <label>Notes (local procedures, contracts, phone trees)<textarea data-k="notes" rows="4">${esc(L.notes || '')}</textarea></label>
      <p class="hint" id="saved">${L.updatedAt ? `Saved ${esc(when(L.updatedAt))}, on this device. Included in backups.` : 'Saved as you type, on this device. Included in backups.'}</p>
    </section>
    ${J.sources?.length ? `<details class="jas jasrc"><summary>Sources</summary><p class="hint">Built from these plans and guides. Your own Emergency Operations Plan and ESF annex come first.</p><ul>${J.sources.map(([t, u]) => `<li><a href="${esc(u)}" target="_blank" rel="noopener">${esc(t)}</a></li>`).join('')}</ul></details>` : ''}
    ${tools.length ? `<section class="jas jatools"><h2>In this toolkit</h2><div class="jatl">${tools.map(([, t]) => `<a class="btnlink ghost" href="${t.href}">${t.icon} ${esc(t.label)}</a>`).join('')}</div></section>` : ''}`;
}
$('#esf').addEventListener('change', (e) => { n = +e.target.value; const u = new URL(location.href); u.searchParams.set('esf', n); history.replaceState(null, '', u); render(); });
$('#print').addEventListener('click', () => window.print());
$('#aid').addEventListener('click', (e) => {
  if (e.target.id !== 'openAll') return;
  const ds = [...document.querySelectorAll('.jamore')], open = ds.some(d => !d.open);
  ds.forEach(d => { d.open = open; });
  e.target.textContent = open ? 'Close all detail' : 'Open all detail';
});
$('#aid').addEventListener('change', (e) => {
  const k = e.target.dataset.k; if (!k) return;
  const cur = local();
  const rec = store.put('jobaids', { ...(cur ? { id: cur.id } : { esf: n }), [k]: e.target.value.trim() });
  $('#saved').textContent = `Saved ${when(rec.updatedAt)}.`;
});
render();
