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

function render() {
  const e = ESFS.find(x => x.n === n), J = JOBAIDS[n], L = local() || {};
  document.title = `${esfLabel(n)} Job Aid · EM Toolkit`;
  $('#esf').innerHTML = ESFS.map(x => `<option value="${x.n}"${x.n === n ? ' selected' : ''}>${esc(esfLabel(x.n))}</option>`).join('');
  $('#back').href = './';
  const tools = Object.entries(TOOLS).filter(([, t]) => t.esf.includes(n));
  $('#aid').innerHTML = `
    <h1><span class="jai">${e.icon}</span>${esc(esfLabel(n))} <span class="jat">Job Aid</span></h1>
    <p class="japurp">${esc(J.purpose)}</p>
    <p class="hint">Federal coordinating agency: ${esc(J.fed)}. ${esc(SOURCE_NOTE)}</p>
    <div class="jagrid">
      <section class="jas"><h2>Activate when</h2>${list(J.activate)}</section>
      <section class="jas first"><h2>First actions</h2><ol>${J.first.map(x => `<li><label class="jack"><input type="checkbox"> <span>${esc(x)}</span></label></li>`).join('')}</ol></section>
      <section class="jas"><h2>Every Operational Period</h2>${list(J.ongoing)}</section>
      <section class="jas"><h2>Coordinate with</h2>${list(J.coordinate)}</section>
      <section class="jas"><h2>Records to keep</h2>${list(J.records)}</section>
      <section class="jas"><h2>Stand down when</h2>${list(J.standdown)}</section>
    </div>
    <section class="jas jaloc"><h2>Our agency</h2>
      <div class="jaf">${FIELDS.map(([k, t, ph]) => `<label>${t}<input data-k="${k}" value="${esc(L[k] || '')}" placeholder="${esc(ph)}"></label>`).join('')}</div>
      <label>Notes (local procedures, contracts, phone trees)<textarea data-k="notes" rows="4">${esc(L.notes || '')}</textarea></label>
      <p class="hint" id="saved">${L.updatedAt ? `Saved ${esc(when(L.updatedAt))}, on this device. Included in backups.` : 'Saved as you type, on this device. Included in backups.'}</p>
    </section>
    ${tools.length ? `<section class="jas jatools"><h2>In this toolkit</h2><div class="jatl">${tools.map(([, t]) => `<a class="btnlink ghost" href="${t.href}">${t.icon} ${esc(t.label)}</a>`).join('')}</div></section>` : ''}`;
}
$('#esf').addEventListener('change', (e) => { n = +e.target.value; const u = new URL(location.href); u.searchParams.set('esf', n); history.replaceState(null, '', u); render(); });
$('#print').addEventListener('click', () => window.print());
$('#aid').addEventListener('change', (e) => {
  const k = e.target.dataset.k; if (!k) return;
  const cur = local();
  const rec = store.put('jobaids', { ...(cur ? { id: cur.id } : { esf: n }), [k]: e.target.value.trim() });
  $('#saved').textContent = `Saved ${when(rec.updatedAt)}.`;
});
render();
