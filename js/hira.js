// Hazard Analysis page: one assessment per year (or version), each hazard
// scored 0 to 3 for probability, impacts and readiness, ranked by relative
// risk, with this county's own incident counts by hazard and year beside it.
// Saved in this browser (store.js).
import * as store from './store.js';
import { esc } from './store.js';
import { mountShell } from './shell.js';
import { currentUser, setCurrentUser, directory } from './messaging.js';
import { INCIDENT_TYPES } from './fieldlib.js';
import { PACKS } from './packs.js';
import { FIELDS, band, ranked, incidentCounts, countYears, totalOf, newAssessment, blankRow, assessmentRows, csv } from './hiralib.js';

mountShell({ module: 'hira' });
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const S = { id: null, open: null, form: null, ex: false };
function toast(msg, err, ms = 4500) { const t = $('#toast'); t.textContent = msg; t.classList.toggle('err', !!err); t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), ms); }
const me = () => currentUser();
const needMe = () => { if (me()) return true; toast('Type your name in "You are" first, so the change is credited to you.', true); $('#me').focus(); return false; };
const all = () => store.list('hira').sort((a, b) => (b.year || 0) - (a.year || 0) || b.createdAt.localeCompare(a.createdAt));
const cur = () => S.id && store.get('hira', S.id);
const pill = (c, l) => `<span class="ast" style="border-color:${c};color:${c}">${esc(l)}</span>`;
function download(name, text) { const u = URL.createObjectURL(new Blob([text], { type: 'text/csv' })); const l = document.createElement('a'); l.href = u; l.download = name; l.click(); setTimeout(() => URL.revokeObjectURL(u), 2000); }
const counts = (a) => incidentCounts(store.list('incidents'), a.rows, { exercise: S.ex });
const sel = (row, k) => `<select data-score="${k}" data-row="${esc(row.id)}" aria-label="${esc(FIELDS.find(f => f.k === k).label)}"><option value="">-</option>${[0, 1, 2, 3].map(n => `<option${row[k] === n ? ' selected' : ''}>${n}</option>`).join('')}</select>`;

function render() {
  const list = all();
  $('#note').textContent = store.STORAGE_NOTE;
  if (!S.id || !list.some(a => a.id === S.id)) S.id = list[0]?.id || null;
  $('#asmt').innerHTML = list.length ? list.map(a => `<option value="${a.id}"${a.id === S.id ? ' selected' : ''}>${esc(a.title)}${a.adoptedOn ? ` (adopted ${esc(a.adoptedOn)})` : ''}</option>`).join('') : '<option value="">No assessment yet</option>';
  $('#me').value = me() || ''; $('#dirNames').innerHTML = directory().names.map(n => `<option>${esc(n)}</option>`).join('');
  $('#cntEx').checked = S.ex;
  const a = cur();
  $('#btns').innerHTML = `<button class="small primary" data-new>+ New assessment</button>${a ? '<button class="small" data-addhaz>+ Hazard</button><button class="small" data-edit>Title and adoption</button><button class="small" data-csv>CSV</button><button class="small" data-print>Print</button>' : ''}`;
  if (!a) { $('#top').innerHTML = ''; $('#rows').innerHTML = '<p class="hint">No hazard analysis yet. Start one: it lists the hazards a Texas county mitigation plan usually covers, and you can add your own.</p>'; $('#printArea').innerHTML = ''; return; }
  const C = counts(a), R = ranked(a.rows), years = countYears(C).slice(0, 4), done = R.filter(x => x.risk != null).length;
  $('#meta').innerHTML = `<p class="meta">${done} of ${R.length} hazards scored${a.adoptedOn ? ` · adopted ${esc(a.adoptedOn)}` : ' · not marked adopted'}${a.by ? ` · last changed by ${esc(a.by)}` : ''}. Incident counts come from the Incident Log on this device${S.ex ? ', exercises included' : ', exercises left out'}.</p>`;
  const top = R.filter(x => x.risk != null).slice(0, 3);
  $('#top').innerHTML = top.length ? `<div class="clsec"><h2>Top hazards</h2>${top.map(x => { const r = x.r, p = PACKS[r.pack];
    return `<div class="hrtop" style="--c:${band(x.risk).color}"><b>${x.rank}. ${esc(r.label)}</b> ${pill(band(x.risk).color, `${x.risk}%`)}${r.scenario ? `<p><span class="meta">Exercise idea:</span> ${esc(r.scenario)}</p>` : ''}${p ? `<p><span class="meta">Template pack:</span> <a href="boards.html">${esc(p.icon)} ${esc(p.name)}</a> on Plays &amp; Boards</p>` : ''}</div>`; }).join('')}</div>` : '';
  $('#rows').innerHTML = R.map(x => { const r = x.r, b = band(x.risk), c = C[r.id] || {}, on = S.open === r.id;
    return `<div class="ccard hrrow${on ? ' on' : ''}" style="--c:${b.color}" data-open="${esc(r.id)}"><div class="ch"><div class="am"><b>${x.rank ? `${x.rank}. ` : ''}${esc(r.label)}${r.custom ? ' <span class="meta">(added)</span>' : ''}</b>
        <span>${x.risk != null ? `Severity ${x.severity} of 18 · probability ${r.prob}` : 'Not fully scored'} · ${totalOf(c)} local incident${totalOf(c) === 1 ? '' : 's'}${years.length ? ` (${years.map(y => `${y}: ${c[y] || 0}`).join(', ')})` : ''}</span></div>
        <span class="hrrisk">${pill(b.color, x.risk != null ? `${b.label} ${x.risk}%` : b.label)}${r.rescore ? ` ${pill('#ffd23f', 'Rescore')}` : ''}</span></div>
      ${on ? `<div class="cd"><div class="hrscores">${FIELDS.map(f => `<label title="${esc(f.hint)}">${esc(f.label)}<span class="meta">${esc(f.hint)}</span>${sel(r, f.k)}</label>`).join('')}</div>
        <p class="meta">Counts as: ${r.types?.length ? r.types.map(esc).join(', ') : 'no Incident Log type'}.${r.scenario ? ` Exercise idea: ${esc(r.scenario)}` : ''}${PACKS[r.pack] ? ` Template pack: <a href="boards.html">${esc(PACKS[r.pack].name)}</a>.` : ''}</p>
        <label>Notes<textarea data-rf="notes" data-row="${esc(r.id)}" rows="2" placeholder="Sources, past events, vulnerable sites">${esc(r.notes || '')}</textarea></label>
        <label class="clcheck"><input type="checkbox" data-rf="rescore" data-row="${esc(r.id)}"${r.rescore ? ' checked' : ''}> Flag for rescoring</label>
        ${r.rescore ? `<label>Why (for example an after-action finding)<input data-rf="rescoreNote" data-row="${esc(r.id)}" value="${esc(r.rescoreNote || '')}"></label>` : ''}
        ${r.custom ? `<div class="btns"><button class="small ghost danger" data-delhaz="${esc(r.id)}">Remove this hazard</button></div>` : ''}</div>` : ''}</div>`; }).join('');
  renderPrint(a, C);
}
function renderPrint(a, C) {
  const rows = assessmentRows(a, C);
  $('#printArea').innerHTML = `<h2>${esc(a.title)}</h2><p>${a.adoptedOn ? `Adopted ${esc(a.adoptedOn)}. ` : ''}Relative risk = (probability / 3) x (severity / 18) x 100. Printed ${esc(new Date().toLocaleDateString('en-US'))}.</p><table class="cltab">${rows.map((r, i) => `<tr>${r.slice(0, 11).map(v => i ? `<td>${esc(v)}</td>` : `<th>${esc(v)}</th>`).join('')}</tr>`).join('')}</table>`;
}
function save(fn) {
  const a = cur(); if (!a) return;
  store.put('hira', { id: a.id, rows: fn(a.rows.map(r => ({ ...r }))), by: me() || a.by || '' });
}
function openForm(kind) {
  const a = cur(); S.form = kind;
  if (kind === 'new') {
    const y = new Date().getFullYear();
    $('#f-main').innerHTML = `<h3>New assessment</h3><div class="row" style="grid-template-columns:2fr 1fr"><label>Title<input id="a_title" value="Hazard analysis ${y}"></label><label>Year<input id="a_year" type="number" min="1990" max="2100" value="${y}"></label></div>
      ${a ? `<label class="clcheck"><input type="checkbox" id="a_copy" checked> Start from "${esc(a.title)}" (copies its hazards and scores)</label>` : ''}<div class="btns"><button class="primary" data-save>Create</button><button class="ghost" data-cancel>Cancel</button></div>`;
  } else if (kind === 'edit') {
    $('#f-main').innerHTML = `<h3>Title and adoption</h3><div class="row" style="grid-template-columns:2fr 1fr 1fr"><label>Title<input id="a_title" value="${esc(a.title)}"></label><label>Year<input id="a_year" type="number" value="${esc(a.year || '')}"></label><label>Adopted on<input id="a_adopt" type="date" value="${esc(a.adoptedOn || '')}"></label></div>
      <div class="btns"><button class="primary" data-save>Save</button><button class="ghost" data-cancel>Cancel</button><button class="ghost danger" data-delasmt>Remove this assessment</button></div>`;
  } else {
    $('#f-main').innerHTML = `<h3>Add a hazard</h3><label>Hazard<input id="h_label" placeholder="Extreme cold water main failures"></label><p class="meta">Count these Incident Log types for it:</p><div class="hrtypes">${INCIDENT_TYPES.map(t => `<label class="clcheck"><input type="checkbox" data-ht value="${esc(t)}"> ${esc(t)}</label>`).join('')}</div>
      <label>Exercise idea (optional)<input id="h_scen"></label><div class="btns"><button class="primary" data-save>Add</button><button class="ghost" data-cancel>Cancel</button></div>`;
  }
  $('#f-main').classList.remove('hidden'); $('#f-main input')?.focus();
}
function closeForm() { $('#f-main').classList.add('hidden'); $('#f-main').innerHTML = ''; S.form = null; }
function saveForm() {
  if (!needMe()) return;
  if (S.form === 'new') {
    const year = +$('#a_year').value, title = $('#a_title').value.trim();
    if (!year) return toast('Give the year.', true);
    const from = $('#a_copy')?.checked ? cur() : null;
    const r = store.put('hira', { ...newAssessment({ year, title, from }), by: me() });
    S.id = r.id; closeForm(); toast(from ? 'New assessment started from the last one.' : 'New assessment started.'); return render();
  }
  if (S.form === 'edit') {
    const title = $('#a_title').value.trim(); if (!title) return toast('Give a title.', true);
    store.put('hira', { id: S.id, title, year: +$('#a_year').value || null, adoptedOn: $('#a_adopt').value, by: me() }); closeForm(); return render();
  }
  if (S.form === 'haz') {
    const label = $('#h_label').value.trim(); if (label.length < 3) return toast('Name the hazard.', true);
    const id = `x-${Date.now().toString(36)}`;
    save(rows => [...rows, blankRow({ id, label, types: $$('[data-ht]:checked').map(i => i.value), scenario: $('#h_scen').value.trim(), custom: true })]);
    S.open = id; closeForm(); return render();
  }
}

document.addEventListener('click', (e) => {
  const t = e.target, d = t.dataset;
  if (t.closest('[data-new]')) return openForm('new');
  if (t.closest('[data-edit]')) return openForm('edit');
  if (t.closest('[data-addhaz]')) return openForm('haz');
  if (t.closest('[data-save]')) return saveForm();
  if (t.closest('[data-cancel]')) return closeForm();
  if (t.closest('[data-csv]')) { const a = cur(); return download(`${a.title.replace(/[^\w-]+/g, '_')}.csv`, csv(assessmentRows(a, counts(a)))); }
  if (t.closest('[data-print]')) { document.body.classList.add('hrprint'); window.print(); setTimeout(() => document.body.classList.remove('hrprint'), 500); return; }
  if (t.closest('[data-delasmt]')) { if (!confirm('Remove this assessment?')) return; store.remove('hira', S.id); S.id = null; closeForm(); return render(); }
  if (d.delhaz) { if (!needMe() || !confirm('Remove this hazard from the assessment?')) return; save(rows => rows.filter(r => r.id !== d.delhaz)); S.open = null; return render(); }
  if (t.closest('select, input, a, button, textarea, label')) return;
  const card = t.closest('[data-open]'); if (card && !t.closest('.cd')) { S.open = S.open === card.dataset.open ? null : card.dataset.open; render(); }
});
document.addEventListener('change', (e) => {
  const t = e.target, d = t.dataset;
  if (t.id === 'asmt') { S.id = t.value || null; S.open = null; return render(); }
  if (t.id === 'me') return setCurrentUser(t.value.trim());
  if (t.id === 'cntEx') { S.ex = t.checked; return render(); }
  if (d.score) { if (!needMe()) { render(); return; } save(rows => rows.map(r => r.id === d.row ? { ...r, [d.score]: t.value === '' ? null : +t.value } : r)); return render(); }
  if (d.rf) { if (!needMe()) { render(); return; } const v = t.type === 'checkbox' ? t.checked : t.value.trim(); save(rows => rows.map(r => r.id === d.row ? { ...r, [d.rf]: v } : r)); return render(); }
});
for (const c of ['hira', 'incidents']) store.on(c, () => { if (!S.form && !document.activeElement?.closest?.('.cd')) render(); });
render();
