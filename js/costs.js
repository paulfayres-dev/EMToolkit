// Costs and Grants page: incident costs by FEMA Public Assistance category
// and kind, by Operational Period, with shares; and grant awards with
// spending, match and reports. Saved in this browser (store.js).
import * as store from './store.js';
import { esc } from './store.js';
import { mountShell } from './shell.js';
import { currentUser, setCurrentUser, directory } from './messaging.js';
import { periodsOf, currentPeriodOf } from './periods.js';
import { PA_CATS, KINDS, PROGRAMS, lineAmount, lineProblem, costTotals, linesFromRequests, grantStatus, FLAG_TEXT, csv, money } from './costlib.js';

mountShell({ module: 'costs' });
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const S = { inc: null, tab: 'costs', form: null, edit: null, ctx: null, open: null };
function toast(msg, err, ms = 4500) { const t = $('#toast'); t.textContent = msg; t.classList.toggle('err', !!err); t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), ms); }
const me = () => currentUser();
const needMe = () => { if (me()) return true; toast('Type your name in "You are" first, so the change is credited to you.', true); $('#me').focus(); return false; };
const incs = () => store.list('incidents').sort((a, b) => (a.status === 'closed') - (b.status === 'closed') || b.updatedAt.localeCompare(a.updatedAt));
const inc = () => S.inc && store.get('incidents', S.inc);
const isEx = () => !!inc()?.exercise;
const lines = () => S.inc ? store.list('costlines', l => l.incidentId === S.inc).sort((a, b) => String(b.date).localeCompare(String(a.date)) || b.createdAt.localeCompare(a.createdAt)) : [];
const grants = () => store.list('grants').sort((a, b) => String(a.end).localeCompare(String(b.end)));
const fed = () => { const v = inc()?.fedPct; return v == null ? 75 : v; };
const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const opts = (o, cur) => Object.entries(o).map(([k, l]) => `<option value="${esc(k)}"${k === cur ? ' selected' : ''}>${esc(typeof l === 'string' ? l : l.label)}</option>`).join('');
const pill = (c, l) => `<span class="ast" style="border-color:${c};color:${c}">${esc(l)}</span>`;
const N = (x) => Number(x || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
function download(name, text) { const u = URL.createObjectURL(new Blob([text], { type: 'text/csv' })); const l = document.createElement('a'); l.href = u; l.download = name; l.click(); setTimeout(() => URL.revokeObjectURL(u), 2000); }
const fileBase = (s) => (s || 'costs').replace(/[^\w-]+/g, '_');
const detail = (l) => l.kind === 'donated' ? [+l.hours ? `${N(l.hours)} h at ${money(l.rate)}` : '', +l.amount ? `${money(l.amount)} given` : ''].filter(Boolean).join(' + ') : l.kind === 'labor' ? `${N(l.hours)} h at ${money(l.rate)}${+l.otHours ? ` + ${N(l.otHours)} OT h at ${money(l.otRate || l.rate * 1.5)}` : ''}` : l.kind === 'equipment' ? `${N(l.hours)} h at ${money(l.rate)}` : l.kind === 'material' ? `${N(l.qty)} at ${money(l.unitCost)}` : '';

function render() {
  const list = incs();
  $('#note').textContent = store.STORAGE_NOTE;
  $('#inc').innerHTML = list.length ? list.map(i => `<option value="${i.id}">${i.exercise ? 'EXERCISE · ' : ''}${esc(i.name || 'Untitled incident')}${i.status === 'closed' ? ' (closed)' : ''}</option>`).join('') : '<option value="">No incidents yet</option>';
  if (!S.inc || !list.some(i => i.id === S.inc)) { const last = store.settings().lastIncident; S.inc = list.some(i => i.id === last) ? last : list.find(i => i.status !== 'closed')?.id || list[0]?.id || null; }
  $('#inc').value = S.inc || ''; $('#me').value = me() || ''; $('#fed').value = fed();
  $('#dirNames').innerHTML = directory().names.map(n => `<option>${esc(n)}</option>`).join('');
  $('#exNote').innerHTML = isEx() ? '<p class="ffex"><b>EXERCISE.</b> Costs recorded here belong to this exercise and are not a real claim.</p>' : '';
  setTab(S.tab); renderCosts(); renderGrants();
}
function renderCosts() {
  const L = lines(), T = costTotals(L, fed()), fc = $('#fCat').value, fk = $('#fKind').value;
  $('#tnCosts').textContent = L.length ? `(${money(T.total)})` : '';
  $('#costBtns').innerHTML = S.inc ? `<button class="small primary" data-add="line">+ Cost</button><button class="small" id="bReq">From resource requests</button><button class="small" data-csv="lines">CSV</button>` : '';
  $('#fCat').innerHTML = `<option value="">All</option>${opts(PA_CATS, fc)}`; $('#fKind').innerHTML = `<option value="">All</option>${opts(KINDS, fk)}`;
  if (!S.inc) { $('#sum').innerHTML = '<p class="hint">Start an incident first (Incident Log).</p>'; $('#lines').innerHTML = ''; return; }
  $('#sum').innerHTML = L.length ? `<div class="rdgrid"><div class="clsec"><h2>Total ${isEx() ? '<span class="cltag ex">EX</span>' : ''}</h2><p style="font-size:26px;font-weight:700;margin:4px 0">${money(T.total)}</p><p class="meta">Federal ${fed()}%: ${money(T.federal)} · Local: ${money(T.local)}</p><p class="meta">${N(T.hours)} labor hours · ${N(T.equipHours)} equipment hours · ${T.count} lines</p>${T.donatedCount ? `<p class="meta"><b>Donated resources credit:</b> ${money(T.donated)} (${N(T.donatedHours)} volunteer hours, ${T.donatedCount} line${T.donatedCount > 1 ? 's' : ''}). Not in the total. It can offset the local share: ${money(T.credit)} applied, local share after credit ${money(T.localAfter)}. FEMA decides what counts.</p>` : ''}</div>
    <div class="clsec"><h2>By category</h2><table class="cltab">${Object.entries(T.byCat).sort().map(([k, v]) => `<tr><td>${esc(PA_CATS[k])}</td><td class="num">${money(v)}</td></tr>`).join('')}</table></div>
    <div class="clsec"><h2>By kind</h2><table class="cltab">${Object.entries(T.byKind).map(([k, v]) => `<tr><td>${esc(KINDS[k].label)}</td><td class="num">${money(v)}</td></tr>`).join('')}</table></div>
    <div class="clsec"><h2>By Operational Period</h2><table class="cltab">${Object.entries(T.byPeriod).sort().map(([k, v]) => `<tr><td>${esc(k)}</td><td class="num">${money(v)}</td></tr>`).join('')}</table></div></div>` : '<p class="hint">No costs yet. Add labor, equipment, materials, contracts and mutual aid as they happen.</p>';
  $('#lines').innerHTML = L.filter(l => (!fc || l.cat === fc) && (!fk || l.kind === fk)).map(l => { const on = S.open === l.id;
    return `<div class="ccard${on ? ' on' : ''}" style="--c:${l.kind === 'donated' ? '#4cc9f0' : '#2ee6a6'}" data-open="${l.id}"><div class="ch"><div class="am"><b>${l.exercise ? '<span class="cltag ex">EX</span>' : ''}${esc(l.desc)}${l.kind === 'donated' ? ' <span class="meta">(donated, credit only)</span>' : ''}</b><span>${esc(l.date || '')} · ${esc(KINDS[l.kind]?.label)} · ${esc(l.cat)}${l.periodN ? ` · OP ${l.periodN}` : ''}${detail(l) ? ` · ${esc(detail(l))}` : ''}</span></div><b>${money(lineAmount(l))}</b></div>
      ${on ? `<div class="cd">${l.who ? `<p class="meta">Person or unit: ${esc(l.who)}</p>` : ''}${l.notes ? `<p class="meta">${esc(l.notes)}</p>` : ''}<p class="meta">Entered by ${esc(l.by || 'unknown')}</p><div class="btns"><button class="small" data-ledit="${l.id}">Edit</button><button class="small ghost danger" data-ldel="${l.id}">Remove</button></div></div>` : ''}</div>`; }).join('');
}
function openLine(l = null) {
  if (!needMe()) return;
  S.form = 'line'; S.edit = l?.id || null; const x = l || { kind: 'labor', cat: 'B', date: today(), periodN: currentPeriodOf(S.inc)?.n || '' };
  const ps = periodsOf(S.inc);
  $('#f-main').innerHTML = `<h3>${l ? 'Edit cost' : 'Cost'}</h3><div class="row" style="grid-template-columns:1.2fr 1.4fr 1fr 1fr"><label>Kind<select id="l_kind">${opts(KINDS, x.kind)}</select></label><label>Category<select id="l_cat">${opts(PA_CATS, x.cat)}</select></label><label>Date<input id="l_date" type="date" value="${esc(x.date || '')}"></label><label>Operational Period<select id="l_per"><option value="">None</option>${ps.map(p => `<option value="${p.n}"${+p.n === +x.periodN ? ' selected' : ''}>OP ${p.n}</option>`).join('')}</select></label></div>
    <div class="row" style="grid-template-columns:2fr 1.2fr"><label>What<input id="l_desc" value="${esc(x.desc || '')}" placeholder="Sandbagging crew, FM 148"></label><label>Person, unit or vendor<input id="l_who" value="${esc(x.who || '')}"></label></div>
    <div class="row" id="l_nums" style="grid-template-columns:repeat(4,1fr)"></div>
    <label>Notes<input id="l_notes" value="${esc(x.notes || '')}"></label><p class="meta" id="l_amt"></p><div class="btns"><button class="primary" data-save>${l ? 'Save' : 'Add'}</button><button class="ghost" data-cancel>Cancel</button></div>`;
  S.ctx = x; drawNums(); $('#f-main').classList.remove('hidden'); $('#l_desc').focus();
}
const NUM_L = { hours: 'Hours', rate: 'Rate ($/h)', otHours: 'Overtime hours', otRate: 'Overtime rate ($/h, blank = 1.5x)', qty: 'Quantity', unitCost: 'Unit cost ($)', amount: 'Amount ($)' };
const NUM_D = { hours: 'Volunteer hours', rate: 'Volunteer rate ($/h)', amount: 'Value of donated goods or equipment ($)' };
function drawNums() { const k = $('#l_kind').value; $('#l_nums').innerHTML = (k === 'donated' ? '<p class="hint" style="grid-column:1/-1">Donated value is not a cost the county paid. Use the volunteer rate FEMA accepts for the work done and the fair market value of donated goods; keep the volunteer sign-in sheets.</p>' : '') + KINDS[k].fields.map(f => `<label>${(k === 'donated' ? NUM_D : NUM_L)[f]}<input type="number" min="0" step="any" data-num="${f}" value="${esc(S.ctx?.[f] ?? '')}"></label>`).join(''); amt(); }
function formLine() { const r = { kind: $('#l_kind').value, cat: $('#l_cat').value, date: $('#l_date').value, periodN: $('#l_per').value ? +$('#l_per').value : null, desc: $('#l_desc').value.trim(), who: $('#l_who').value.trim(), notes: $('#l_notes').value.trim() }; for (const i of $$('[data-num]')) r[i.dataset.num] = i.value === '' ? null : +i.value; return r; }
function amt() { const a = lineAmount(formLine()); $('#l_amt').textContent = `Amount: ${money(a)}`; }

function renderGrants() {
  const G = grants(), now = Date.now();
  $('#tnGrants').textContent = G.length ? `(${G.length})` : '';
  $('#grantBtns').innerHTML = '<button class="small primary" data-add="grant">+ Grant</button><button class="small" data-csv="grants">CSV</button>';
  $('#grants').innerHTML = G.map(g => { const s = grantStatus(g, now), on = S.open === g.id, bad = s.flags.some(f => ['over', 'reportLate'].includes(f));
    return `<div class="ccard${on ? ' on' : ''}" style="--c:${bad ? '#ff3b5c' : s.flags.length ? '#ffd23f' : '#2ee6a6'}" data-open="${g.id}"><div class="ch"><div class="am"><b>${esc(g.name)}</b><span>${esc(g.program)}${g.number ? ` · ${esc(g.number)}` : ''} · ${esc(g.start)} to ${esc(g.end)} · awarded ${money(s.awarded)}</span></div><b>${s.spentPct}% spent</b></div>
      <div class="gbar" title="Spent ${s.spentPct}%, time ${s.timePct ?? 0}%"><i style="width:${Math.min(100, s.spentPct)}%"></i>${s.timePct != null ? `<b style="left:${s.timePct}%"></b>` : ''}</div>
      <p class="srsub">${money(s.spent)} spent · ${money(s.remaining)} left${s.matchNeed ? ` · match ${money(s.match)} of ${money(s.matchNeed)}` : ''}${s.timePct != null ? ` · ${s.timePct}% of the period gone` : ''}${s.next ? ` · next report ${esc(s.next.what || '')} ${esc(s.next.due)}` : ''}</p>
      ${s.flags.length ? `<p>${s.flags.map(f => pill(['over', 'reportLate'].includes(f) ? '#ff3b5c' : '#ffd23f', FLAG_TEXT[f])).join(' ')}</p>` : ''}
      ${on ? `<div class="cd"><h3>Spending and match</h3><div class="clscroll"><table class="cltab"><tr><th>Date</th><th>What</th><th>Match</th><th class="num">Amount</th><th></th></tr>${(g.spend || []).map((x, i) => `<tr><td>${esc(x.date)}</td><td>${esc(x.what)}</td><td>${x.match ? 'Local match' : ''}</td><td class="num">${money(x.amount)}</td><td><button class="small ghost danger" data-gsdel="${g.id}" data-i="${i}">Remove</button></td></tr>`).join('')}
          <tr><td><input type="date" id="gs_d-${g.id}" value="${today()}"></td><td><input id="gs_w-${g.id}" placeholder="Generator purchase"></td><td><label class="clcheck" style="margin:0"><input type="checkbox" id="gs_m-${g.id}"> Match</label></td><td><input type="number" min="0" step="0.01" id="gs_a-${g.id}"></td><td><button class="small primary" data-gsadd="${g.id}">Add</button></td></tr></table></div>
        <h3>Reports</h3><div class="clscroll"><table class="cltab"><tr><th>Due</th><th>Report</th><th>Done</th><th></th></tr>${(g.reports || []).map((x, i) => `<tr><td>${esc(x.due)}</td><td>${esc(x.what)}</td><td><input type="checkbox" data-grdone="${g.id}" data-i="${i}"${x.done ? ' checked' : ''}></td><td><button class="small ghost danger" data-grdel="${g.id}" data-i="${i}">Remove</button></td></tr>`).join('')}
          <tr><td><input type="date" id="gr_d-${g.id}"></td><td><input id="gr_w-${g.id}" placeholder="Quarterly performance report"></td><td></td><td><button class="small primary" data-gradd="${g.id}">Add</button></td></tr></table></div>
        ${g.notes ? `<p class="meta">${esc(g.notes)}</p>` : ''}<div class="btns"><button class="small" data-gedit="${g.id}">Edit</button><button class="small" data-gcsv="${g.id}">CSV</button><button class="small ghost danger" data-gdel="${g.id}">Remove</button></div></div>` : ''}</div>`; }).join('') || '<p class="hint">No grants yet. Add each award with its period and local match.</p>';
}
function openGrant(g = null) {
  if (!needMe()) return;
  S.form = 'grant'; S.edit = g?.id || null; const x = g || { program: 'EMPG', matchPct: 50 };
  $('#f-main').innerHTML = `<h3>${g ? 'Edit grant' : 'Grant'}</h3><div class="row" style="grid-template-columns:2fr 1fr 1.2fr"><label>Name<input id="g_name" value="${esc(x.name || '')}" placeholder="EMPG FY2026"></label><label>Program<select id="g_prog">${PROGRAMS.map(p => `<option${p === x.program ? ' selected' : ''}>${p}</option>`).join('')}</select></label><label>Award number<input id="g_no" value="${esc(x.number || '')}"></label></div>
    <div class="row" style="grid-template-columns:repeat(4,1fr)"><label>Awarded ($)<input id="g_amt" type="number" min="0" step="0.01" value="${esc(x.awarded ?? '')}"></label><label>Local match (% of award)<input id="g_match" type="number" min="0" max="500" step="1" value="${esc(x.matchPct ?? '')}"></label><label>Period starts<input id="g_s" type="date" value="${esc(x.start || '')}"></label><label>Period ends<input id="g_e" type="date" value="${esc(x.end || '')}"></label></div>
    <label>Notes<input id="g_notes" value="${esc(x.notes || '')}" placeholder="Grantor contact, allowable costs, special conditions"></label><p class="hint">Check the match rule in the award: it may be a share of the total project rather than of the award.</p><div class="btns"><button class="primary" data-save>${g ? 'Save' : 'Add grant'}</button><button class="ghost" data-cancel>Cancel</button></div>`;
  $('#f-main').classList.remove('hidden'); $('#g_name').focus();
}
function closeForm() { $('#f-main').classList.add('hidden'); $('#f-main').innerHTML = ''; S.form = null; S.edit = null; S.ctx = null; }
function saveForm() {
  if (S.form === 'line') {
    const r = formLine(), err = lineProblem(r); if (err) return toast(err, true);
    store.put('costlines', { ...(S.edit ? { id: S.edit } : { incidentId: S.inc, exercise: isEx() }), ...r, by: me() });
    closeForm(); toast('Saved.'); return render();
  }
  if (S.form === 'grant') {
    const r = { name: $('#g_name').value.trim(), program: $('#g_prog').value, number: $('#g_no').value.trim(), awarded: +$('#g_amt').value || 0, matchPct: +$('#g_match').value || 0, start: $('#g_s').value, end: $('#g_e').value, notes: $('#g_notes').value.trim() };
    if (r.name.length < 3) return toast('Give the grant a name.', true);
    if (!r.awarded) return toast('Give the amount awarded.', true);
    if (!r.start || !r.end || r.end < r.start) return toast('Give the period, ending after it starts.', true);
    store.put('grants', { ...(S.edit ? { id: S.edit } : { spend: [], reports: [] }), ...r, by: me() });
    closeForm(); toast('Saved.'); return render();
  }
}
const editGrant = (id, fn) => { const g = store.get('grants', id); store.put('grants', { id, ...fn({ spend: [...(g.spend || [])], reports: [...(g.reports || [])] }) }); render(); };
function exportCsv(which, id) {
  if (which === 'lines') { const T = costTotals(lines(), fed()); const rows = [['Incident', 'Exercise', 'Date', 'Operational Period', 'Category', 'Kind', 'What', 'Person, unit or vendor', 'Hours', 'Rate', 'OT hours', 'OT rate', 'Quantity', 'Unit cost', 'Amount', 'Entered by', 'Notes']];
    for (const l of lines()) rows.push([inc()?.name, l.exercise ? 'yes' : '', l.date, l.periodN || '', PA_CATS[l.cat], KINDS[l.kind].label, l.desc, l.who, l.hours ?? '', l.rate ?? '', l.otHours ?? '', l.otRate ?? '', l.qty ?? '', l.unitCost ?? '', lineAmount(l), l.by, l.notes]);
    const E = ['', '', '', '', '', '', '', '', '', '', '', '', ''];
    rows.push([], ['Total paid (donated left out)', ...E, T.total], [`Federal ${fed()}%`, ...E, T.federal], ['Local', ...E, T.local], ['Donated resources value', ...E, T.donated], ['Donated credit applied to local share', ...E, T.credit], ['Local share after credit', ...E, T.localAfter]);
    return download(`${fileBase(inc()?.name)}_costs.csv`, csv(rows)); }
  if (which === 'grants') { const rows = [['Grant', 'Program', 'Number', 'Awarded', 'Spent', 'Remaining', 'Match needed', 'Match given', 'Starts', 'Ends', 'Percent spent', 'Percent of period gone', 'Next report', 'Next report due', 'Warnings']]; for (const g of grants()) { const s = grantStatus(g); rows.push([g.name, g.program, g.number, s.awarded, s.spent, s.remaining, s.matchNeed, s.match, g.start, g.end, s.spentPct, s.timePct ?? '', s.next?.what || '', s.next?.due || '', s.flags.map(f => FLAG_TEXT[f]).join('; ')]); } return download('grants.csv', csv(rows)); }
  if (which === 'grant') { const g = store.get('grants', id); const rows = [['Grant', 'Date', 'What', 'Local match', 'Amount']]; for (const x of g.spend || []) rows.push([g.name, x.date, x.what, x.match ? 'yes' : '', x.amount]); return download(`${fileBase(g.name)}_spending.csv`, csv(rows)); }
}
function setTab(t) { S.tab = t; $$('[role=tab][data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === t)); $$('.pwtab').forEach(s => s.classList.toggle('hidden', s.id !== `tab-${t}`)); }

document.addEventListener('click', (e) => {
  const t = e.target, d = t.dataset;
  const tb = t.closest('[role=tab][data-tab]'); if (tb) { closeForm(); return setTab(tb.dataset.tab); }
  const add = t.closest('[data-add]')?.dataset.add; if (add) return add === 'line' ? openLine() : openGrant();
  if (t.closest('[data-save]')) return saveForm();
  if (t.closest('[data-cancel]')) return closeForm();
  const cv = t.closest('[data-csv]')?.dataset.csv; if (cv) return exportCsv(cv);
  if (t.id === 'bReq') { if (!needMe()) return; const N0 = linesFromRequests(store.list('requests', r => r.incidentId === S.inc), lines()); if (!N0.length) return toast('No resource requests with a cost that are not already here.'); if (!confirm(`Bring in ${N0.length} request${N0.length > 1 ? 's' : ''} with a cost (${money(N0.reduce((s, x) => s + x.amount, 0))})? Check the category on each.`)) return; for (const l of N0) store.put('costlines', { ...l, incidentId: S.inc, exercise: isEx(), by: me() }); toast(`${N0.length} added.`); return render(); }
  if (d.ledit) return openLine(store.get('costlines', d.ledit));
  if (d.ldel) { if (!confirm('Remove this cost?')) return; store.remove('costlines', d.ldel); return render(); }
  if (d.gedit) return openGrant(store.get('grants', d.gedit));
  if (d.gdel) { if (!confirm('Remove this grant and its spending?')) return; store.remove('grants', d.gdel); return render(); }
  if (d.gcsv) return exportCsv('grant', d.gcsv);
  if (d.gsadd) { const id = d.gsadd, a = +$(`#gs_a-${id}`).value, w = $(`#gs_w-${id}`).value.trim(); if (!a || a < 0) return toast('Give the amount.', true); if (!w) return toast('Say what it was for.', true); return editGrant(id, (g) => ({ spend: [...g.spend, { date: $(`#gs_d-${id}`).value, what: w, amount: a, match: $(`#gs_m-${id}`).checked, by: me() || '' }] })); }
  if (d.gsdel) return editGrant(d.gsdel, (g) => ({ spend: g.spend.filter((_, i) => i !== +d.i) }));
  if (d.gradd) { const id = d.gradd, due = $(`#gr_d-${id}`).value; if (!due) return toast('Give the due date.', true); return editGrant(id, (g) => ({ reports: [...g.reports, { due, what: $(`#gr_w-${id}`).value.trim() || 'Report', done: false }] })); }
  if (d.grdel) return editGrant(d.grdel, (g) => ({ reports: g.reports.filter((_, i) => i !== +d.i) }));
  if (t.closest('select, input, a, button, table, textarea, label')) return;
  const card = t.closest('[data-open]'); if (card && !t.closest('.cd')) { S.open = S.open === card.dataset.open ? null : card.dataset.open; render(); }
});
document.addEventListener('change', (e) => {
  const t = e.target, d = t.dataset;
  if (t.id === 'inc') { S.inc = t.value || null; closeForm(); if (S.inc) store.saveSettings({ lastIncident: S.inc }); return render(); }
  if (t.id === 'me') return setCurrentUser(t.value.trim());
  if (t.id === 'fed') { const v = Math.max(0, Math.min(100, +t.value || 0)); if (S.inc) store.put('incidents', { id: S.inc, fedPct: v }); return render(); }
  if (t.id === 'fCat' || t.id === 'fKind') return renderCosts();
  if (t.id === 'l_kind') { S.ctx = formLine(); return drawNums(); }
  if (d.grdone) return editGrant(d.grdone, (g) => ({ reports: g.reports.map((x, i) => i === +d.i ? { ...x, done: t.checked, doneAt: t.checked ? new Date().toISOString() : null } : x) }));
});
document.addEventListener('input', (e) => { if (e.target.closest('#f-main') && S.form === 'line') amt(); });
for (const c of ['costlines', 'grants', 'incidents', 'requests']) store.on(c, () => { if (!S.form && !document.activeElement?.closest?.('.cd')) render(); });
const qi = new URL(location.href).searchParams.get('incident'); if (qi) S.inc = qi;
render();
