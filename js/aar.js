// After-Action & Improvement page: after-action reports for incidents and
// exercises (timeline built from this device's records, capability ratings,
// strengths and areas for improvement) and the improvement plan of corrective
// actions from every source. Stored on the shared server for one agency.
import * as store from './store.js';
import * as R from './rolelib.js';
import { esc } from './store.js';
import { mountShell } from './shell.js';
import * as C from './cloud.js';
import {
  CAPABILITIES, capabilitiesByArea, RATINGS, ACTION_STATUS, SOURCES, STATE_TEXT, SRC_LABEL, actionState, daysUntil, summarizeActions, sortActions,
  buildTimeline, reportCounts, observations, actionRows, reportRows, csv, localDate,
} from './aarlib.js';

mountShell({ module: 'aar' });
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const S = { user: null, list: [], cur: null, aars: [], actions: [], plans: [], people: [], tab: 'reports', view: null, draft: null, dirty: false, form: null, edit: null, ctx: null, open: null, busy: false, showAll: false };
function toast(msg, err, ms = 5000) { const t = $('#toast'); t.textContent = msg; t.classList.toggle('err', !!err); t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), ms); }
const canEdit = () => R.canEdit(S.cur, 'incidents');
const mineId = () => S.cur?.agency_id;
const EX = '<span class="cltag ex">EX</span>';
const pill = (c, l) => `<span class="ast" style="border-color:${c};color:${c}">${esc(l)}</span>`;
const today = () => localDate(Date.now());
const dt = (t) => { const d = new Date(t); return isNaN(d) ? '' : d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); };
const localInput = (t) => { const d = new Date(t); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
const STATE_C = { overdue: '#ff3b5c', soon: '#ffd23f', ok: '#2ee6a6', nodue: '#6b7a8c', done: '#4cc9f0', dropped: '#6b7a8c' };
const fileBase = (s) => (s || 'report').replace(/[^\w-]+/g, '_');
function download(name, text) { const u = URL.createObjectURL(new Blob([text], { type: 'text/csv' })); const l = document.createElement('a'); l.href = u; l.download = name; l.click(); setTimeout(() => URL.revokeObjectURL(u), 2000); }
async function run(fn, okMsg, keep) { if (S.busy) return; S.busy = true; try { const r = await fn(); if (okMsg) toast(okMsg); if (!keep) closeForm(); await load(); return r; } catch (e) { toast(e.message, true, 8000); } finally { S.busy = false; } }
const localIncs = () => store.list('incidents').sort((a, b) => (a.status === 'closed') - (b.status === 'closed') || String(b.updatedAt).localeCompare(String(a.updatedAt)));
const aarOf = (id) => S.aars.find(a => a.id === id);
const planOf = (id) => S.plans.find(p => p.id === id);
const isFinal = () => S.draft?.status === 'final';
const editable = () => canEdit() && S.draft && !isFinal();

$('#note').innerHTML = '<b>Shared server.</b> <span>Stored on the shared server and seen only by members of your own agency. The timeline is built from records on this device and saved as a copy in the report.</span>';

// ── load ────────────────────────────────────────────────────────────────
async function load() {
  try {
    S.user = await C.user();
    if (!S.user) return renderWho();
    S.list = await C.myAgencies(); S.cur = C.pickAgency(S.list);
    if (!S.cur || S.cur.role === 'partner') return renderWho();
    const a = mineId(), live = (x) => x.eq('agency_id', a).is('deleted_at', null);
    const [aars, actions, plans, people] = await Promise.all([
      C.select('aars', x => live(x).order('created_at', { ascending: false })), C.select('corrective_actions', live),
      C.select('plans', x => live(x).order('title')), C.select('people', x => live(x).order('name')),
    ]);
    Object.assign(S, { aars, actions, plans, people });
  } catch (e) { $('#who').innerHTML = `<p class="cloff">Cannot reach the shared server: ${esc(e.message)}. This page needs the connection; nothing here is kept offline.</p>`; hideTabs(); return; }
  if (S.view && !aarOf(S.view)) { S.view = null; S.draft = null; S.dirty = false; }
  if (S.view && !S.dirty) S.draft = structuredClone(aarOf(S.view));
  render();
  const h = location.hash.match(/aar=([\w-]+)/); if (h && aarOf(h[1])) { history.replaceState(null, '', location.pathname); openReport(h[1]); }
}
function renderWho() {
  if (!S.user) { $('#who').innerHTML = '<div class="clsec"><p>Sign in on the <a href="agencies.html">Agencies</a> page to use after-action reports.</p></div>'; return hideTabs(); }
  if (!S.cur) { $('#who').innerHTML = `<div class="clsec"><p>You are signed in as ${esc(S.user.email)} but not active in an agency yet. Ask to join on the <a href="agencies.html">Agencies</a> page.</p></div>`; return hideTabs(); }
  if (S.cur.role === 'partner') { $('#who').innerHTML = '<div class="clsec"><p>Partner accounts see only the <a href="partner.html">Partner View</a>.</p></div>'; return hideTabs(); }
  const act = S.list.filter(m => m.status === 'active');
  $('#who').innerHTML = `<div class="clwho" style="margin:0 0 10px">${act.length > 1 ? `<label>Working as<select id="curAg">${act.map(m => `<option value="${m.agency_id}"${m.agency_id === mineId() ? ' selected' : ''}>${esc(m.agency.name)}</option>`).join('')}</select></label>` : `<b>${esc(S.cur.agency.name)}</b>`}<span class="meta">${esc(S.cur.role)} · ${esc(S.user.email)}${canEdit() ? '' : ' · read only'}</span><button class="small ghost" id="bReload">Refresh</button></div>`;
  $('.cltabs').classList.remove('hidden');
}
function hideTabs() { $('.cltabs').classList.add('hidden'); $$('.pwtab').forEach(s => s.classList.add('hidden')); }
function render() { renderWho(); if (!S.cur || S.cur.role === 'partner') return; setTab(S.tab); renderReports(); renderView(); renderActions(); }

// ── reports ─────────────────────────────────────────────────────────────
function renderReports() {
  $('#tnReports').textContent = S.aars.length ? `(${S.aars.length})` : '';
  $('#repBtns').innerHTML = `${canEdit() ? '<button class="small primary" data-add="report">+ Report</button>' : ''}`;
  const now = Date.now();
  $('#reports').innerHTML = S.aars.map(a => { const c = reportCounts(a), A = S.actions.filter(x => x.aar_id === a.id), live = A.filter(x => ['open', 'doing'].includes(x.status)), late = A.filter(x => actionState(x.due, x.status, now) === 'overdue');
    return `<div class="ccard" style="--c:${a.status === 'final' ? '#2ee6a6' : '#ffd23f'}" data-rep="${a.id}"><div class="ch"><div class="am"><b>${a.exercise ? EX : ''}${esc(a.title)}</b><span>${esc(a.incident_name || 'No incident named')}${a.starts ? ` · ${esc(a.starts)}${a.ends && a.ends !== a.starts ? ` to ${esc(a.ends)}` : ''}` : ''} · ${c.caps} capabilities · ${c.strengths} strengths · ${c.areas} areas for improvement · ${c.timeline} timeline entries</span></div>${pill(a.status === 'final' ? '#2ee6a6' : '#ffd23f', a.status === 'final' ? `Final ${a.final_on || ''}` : 'Draft')}</div>
      ${A.length ? `<p class="srsub">${A.length} corrective action${A.length > 1 ? 's' : ''}, ${live.length} still open${late.length ? ` · <span class="rdesc">${late.length} overdue</span>` : ''}</p>` : ''}</div>`; }).join('') || '<p class="hint">No after-action reports yet.</p>';
}
function openReport(id) {
  if (S.dirty && S.view !== id && !confirm('Leave this report without saving your changes?')) return;
  S.view = id; S.draft = structuredClone(aarOf(id)); S.dirty = false; S.showAll = false; setTab('reports'); renderView(); window.scrollTo(0, 0);
}
function closeReport() { if (S.dirty && !confirm('Leave this report without saving your changes?')) return; S.view = null; S.draft = null; S.dirty = false; renderView(); }
function markDirty() { S.dirty = true; const b = $('#bSaveRep'); if (b) b.classList.remove('hidden'); const m = $('#dirtyNote'); if (m) m.textContent = 'Unsaved changes'; }

function capPicker(used) {
  return Object.entries(capabilitiesByArea()).map(([g, L]) => `<optgroup label="${esc(g)}">${L.filter(n => !used.includes(n)).map(n => `<option>${esc(n)}</option>`).join('')}</optgroup>`).join('');
}
function renderView() {
  const v = $('#repView');
  $('#repList').classList.toggle('hidden', !!S.view); v.classList.toggle('hidden', !S.view);
  if (!S.view || !S.draft) { v.innerHTML = ''; return; }
  const r = S.draft, ed = editable(), dis = ed ? '' : ' disabled', A = sortActions(S.actions.filter(x => x.aar_id === r.id)), used = (r.capabilities || []).map(c => c.cap);
  const TL = r.timeline || [], shown = S.showAll ? TL : TL.slice(0, 60);
  const locInc = r.incident && store.get('incidents', r.incident);
  v.innerHTML = `<div class="aarbar"><button class="small ghost" id="bBack">‹ All reports</button><div class="btns">
      <span class="meta" id="dirtyNote">${S.dirty ? 'Unsaved changes' : ''}</span>
      ${canEdit() ? `<button class="small primary${S.dirty ? '' : ' hidden'}" id="bSaveRep">Save</button>${isFinal() ? '<button class="small" id="bDraft">Back to draft</button>' : '<button class="small" id="bFinal">Mark final</button>'}` : ''}
      <button class="small" id="bPrint">Print AAR/IP</button><button class="small" id="bRepCsv">CSV</button>${canEdit() ? '<button class="small ghost danger" id="bDelRep">Remove</button>' : ''}</div></div>
    ${r.exercise ? '<p class="ffex"><b>EXERCISE.</b> This report is about an exercise. Its corrective actions are tagged as exercise items.</p>' : ''}
    ${isFinal() ? `<p class="hint">Final${r.final_on ? ` since ${esc(r.final_on)}` : ''}. ${canEdit() ? 'Set it back to draft to change it.' : ''}</p>` : ''}
    <div class="clsec"><h2>${r.exercise ? EX : ''}Report</h2>
      <div class="row aarrow2"><label>Title<input data-f="title" value="${esc(r.title)}"${dis}></label><label>Incident or exercise<input value="${esc(r.incident_name || '')}" data-f="incident_name"${dis}></label></div>
      <div class="row aarrow2"><label>From<input type="date" data-f="starts" value="${esc(r.starts || '')}"${dis}></label><label>To<input type="date" data-f="ends" value="${esc(r.ends || '')}"${dis}></label></div>
      <label>Scope (what the report covers, who took part)<textarea rows="2" data-f="scope"${dis}>${esc(r.scope || '')}</textarea></label>
      <label>Summary (what happened and the main findings)<textarea rows="4" data-f="summary"${dis}>${esc(r.summary || '')}</textarea></label></div>
    <div class="clsec"><h2>Timeline <span class="meta">${TL.length}</span></h2>
      <p class="hint">${locInc ? `Built from this device's records for ${esc(locInc.name || 'the incident')}.` : r.incident ? 'The incident is not on this device, so the timeline cannot be rebuilt here.' : 'Pick the incident on this device to build the timeline from.'} Entries made on other computers are only included if they are in this browser. Field reports, shelter and reunification records are never read.</p>
      ${ed ? `<div class="clfilters"><label>Incident on this device<select id="tlInc"><option value="">Pick one</option>${localIncs().map(i => `<option value="${i.id}"${i.id === r.incident ? ' selected' : ''}>${i.exercise ? 'EXERCISE · ' : ''}${esc(i.name || 'Untitled incident')}</option>`).join('')}</select></label><button class="small primary" id="bBuild">Build the timeline</button></div>` : ''}
      <div class="aartl">${shown.map((t, i) => `<div class="aartle"><span class="tm">${esc(dt(t.at))}</span><span class="src src-${esc(t.src)}">${esc(SRC_LABEL[t.src] || t.src)}</span><span class="tx">${esc(t.text)}${t.by ? ` <i>${esc(t.by)}</i>` : ''}</span>${ed ? `<button class="small ghost danger" data-deltl="${i}" title="Remove this entry">×</button>` : ''}</div>`).join('') || '<p class="hint">No entries yet.</p>'}</div>
      ${TL.length > shown.length ? `<button class="small ghost" id="bAllTl">Show all ${TL.length}</button>` : ''}
      ${ed ? `<div class="aaradd"><input type="datetime-local" id="tlAt" value="${localInput(Date.now())}"><input id="tlTx" placeholder="Add an entry, e.g. County judge signed the disaster declaration"><button class="small" id="bAddTl">Add</button></div>` : ''}</div>
    <div class="clsec"><h2>Capabilities <span class="meta">${used.length}</span></h2>
      ${ed ? `<div class="clfilters"><label>Add a core capability<select id="capPick"><option value="">Pick one</option>${capPicker(used)}</select></label></div>` : ''}
      ${(r.capabilities || []).map((c, i) => `<div class="aarcap" style="--c:${RATINGS[c.rating]?.color || '#6b7a8c'}"><div class="aarcaph"><b>${esc(c.cap)}</b><label>Rating<select data-cap="${i}" data-cf="rating"${dis}><option value="">Not rated</option>${Object.entries(RATINGS).map(([k, x]) => `<option value="${k}"${k === c.rating ? ' selected' : ''}>${k}: ${esc(x.label)}</option>`).join('')}</select></label>${ed ? `<button class="small ghost danger" data-delcap="${i}">Remove</button>` : ''}</div>
        ${(c.obs || []).map((o, j) => `<div class="aarob ${o.kind}"><div class="aarobh"><b>${o.kind === 'strength' ? 'Strength' : 'Area for improvement'}</b>${ed ? `<button class="small ghost danger" data-delob="${i}:${j}">Remove</button>` : ''}</div>
          <textarea rows="2" data-cap="${i}" data-ob="${j}" data-of="text" placeholder="${o.kind === 'strength' ? 'What went well' : 'What needs to improve'}"${dis}>${esc(o.text || '')}</textarea>
          ${o.kind === 'area' ? `<textarea rows="2" data-cap="${i}" data-ob="${j}" data-of="analysis" placeholder="Analysis: why it happened, the root cause"${dis}>${esc(o.analysis || '')}</textarea>${canEdit() ? `<button class="small" data-mkact="${i}:${j}">Make a corrective action</button>` : ''}` : ''}</div>`).join('')}
        ${ed ? `<div class="btns"><button class="small" data-addob="${i}" data-kind="strength">+ Strength</button><button class="small" data-addob="${i}" data-kind="area">+ Area for improvement</button></div>` : ''}</div>`).join('') || '<p class="hint">No capabilities yet. Add the ones the incident or exercise tested.</p>'}</div>
    <div class="clsec"><h2>Corrective actions from this report <span class="meta">${A.length}</span></h2>${canEdit() ? '<div class="btns"><button class="small" data-add="action-rep">+ Corrective action</button></div>' : ''}${A.map(actionCard).join('') || '<p class="hint">None yet. Use "Make a corrective action" on an area for improvement.</p>'}</div>`;
}

// ── corrective actions ──────────────────────────────────────────────────
function actionCard(a) {
  const st = actionState(a.due, a.status), on = S.open === a.id, d = daysUntil(a.due), rep = aarOf(a.aar_id), pl = planOf(a.plan_id);
  return `<div class="ccard${on ? ' on' : ''}" style="--c:${STATE_C[st]}" data-act="${a.id}"><div class="ch"><div class="am"><b>${a.exercise ? EX : ''}${esc(a.title)}</b><span>${esc(a.owner || 'No owner')}${a.due ? ` · due ${esc(a.due)}` : ''}${a.capability ? ` · ${esc(a.capability)}` : ''} · ${esc(SOURCES[a.source] || a.source)}</span></div>${pill(STATE_C[st], st === 'overdue' ? `Overdue ${-d} day${d === -1 ? '' : 's'}` : st === 'soon' ? `Due in ${d} day${d === 1 ? '' : 's'}` : STATE_TEXT[st])}</div>
    ${on ? `<div class="cd">${a.area ? `<p class="meta">Area for improvement: ${esc(a.area)}</p>` : ''}${rep ? `<p class="meta">From report: <a href="#" data-gorep="${rep.id}">${esc(rep.title)}</a></p>` : ''}${pl ? `<p class="meta">Changes plan: ${esc(pl.title)}${pl.link ? ` (<a href="${esc(pl.link)}" target="_blank" rel="noopener">open</a>)` : ''}</p>` : ''}${a.notes ? `<p class="meta">${esc(a.notes)}</p>` : ''}${a.done_on ? `<p class="meta">Done on ${esc(a.done_on)}</p>` : ''}<p class="meta">Status: ${esc(ACTION_STATUS[a.status])}</p>
      ${canEdit() ? `<div class="btns">${Object.entries(ACTION_STATUS).filter(([k]) => k !== a.status).map(([k, l]) => `<button class="small" data-ast="${a.id}" data-s="${k}">${esc(l)}</button>`).join('')}<button class="small" data-aedit="${a.id}">Edit</button><button class="small ghost danger" data-adel="${a.id}">Remove</button></div>` : ''}</div>` : ''}</div>`;
}
function filtered() {
  const st = $('#aStatus').value, sh = $('#aShow').value, src = $('#aSrc').value, ow = $('#aOwner').value;
  return sortActions(S.actions.filter(a => (st === 'live' ? ['open', 'doing'].includes(a.status) : !st || a.status === st) && (!sh || actionState(a.due, a.status) === sh) && (!src || a.source === src) && (!ow || (a.owner || 'No owner') === ow)));
}
function renderActions() {
  const s = summarizeActions(S.actions);
  $('#tnActions').textContent = s.overdue ? `(${s.overdue} overdue)` : (s.open + s.doing) ? `(${s.open + s.doing})` : '';
  $('#actBtns').innerHTML = `${canEdit() ? '<button class="small primary" data-add="action">+ Action</button>' : ''}<button class="small" id="bActCsv">CSV</button><button class="small" id="bActPrint">Print</button>`;
  $('#actSum').innerHTML = `<p class="aarsum">${pill('#ff3b5c', `${s.overdue} overdue`)} ${pill('#ffd23f', `${s.soon} due within 14 days`)} ${pill('#2ee6a6', `${s.open} open`)} ${pill('#4cc9f0', `${s.doing} in progress`)} ${pill('#6b7a8c', `${s.done} done`)}</p>`;
  const src = $('#aSrc').value, ow = $('#aOwner').value;
  $('#aSrc').innerHTML = `<option value="">All</option>${Object.entries(SOURCES).map(([k, l]) => `<option value="${k}"${k === src ? ' selected' : ''}>${esc(l)}</option>`).join('')}`;
  const owners = [...new Set(S.actions.map(a => a.owner || 'No owner'))].sort();
  $('#aOwner').innerHTML = `<option value="">Anyone</option>${owners.map(o => `<option${o === ow ? ' selected' : ''}>${esc(o)}</option>`).join('')}`;
  $('#actions').innerHTML = filtered().map(actionCard).join('') || '<p class="hint">No corrective actions match.</p>';
}
function openAction(a = null, pre = {}) {
  S.form = 'action'; S.edit = a?.id || null; const x = a || { status: 'open', source: 'other', ...pre };
  S.ctx = { aar_id: x.aar_id || null, exercise: !!x.exercise, source: x.source };
  const capOpts = Object.entries(capabilitiesByArea()).map(([g, L]) => `<optgroup label="${esc(g)}">${L.map(n => `<option${n === x.capability ? ' selected' : ''}>${esc(n)}</option>`).join('')}</optgroup>`).join('');
  const known = S.people.some(p => p.id === x.owner_person);
  $('#f-main').innerHTML = `<h3>${a ? 'Edit corrective action' : 'Corrective action'}${x.exercise ? ` ${EX}` : ''}</h3>
    ${x.aar_id ? `<p class="meta">From report: ${esc(aarOf(x.aar_id)?.title || '')}</p>` : ''}
    <label>Action<input id="a_title" value="${esc(x.title || '')}" placeholder="Pre-stage a cot contract with a vendor"></label>
    <label>Area for improvement<input id="a_area" value="${esc(x.area || '')}"></label>
    <div class="row aarrow2"><label>Capability<select id="a_cap"><option value="">None</option>${capOpts}</select></label><label>Changes plan<select id="a_plan"><option value="">None</option>${S.plans.map(p => `<option value="${p.id}"${p.id === x.plan_id ? ' selected' : ''}>${esc(p.title)}</option>`).join('')}</select></label></div>
    <div class="row aarrow3"><label>Owner on the roster<select id="a_op"><option value="">Not on the roster</option>${S.people.map(p => `<option value="${p.id}"${p.id === x.owner_person ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label><label>Or owner (name, position or department)<input id="a_owner" value="${esc(known ? '' : x.owner || '')}"></label><label>Due<input id="a_due" type="date" value="${esc(x.due || '')}"></label></div>
    ${x.aar_id ? '' : `<label>Source<select id="a_src">${Object.entries(SOURCES).filter(([k]) => k !== 'aar').map(([k, l]) => `<option value="${k}"${k === x.source ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`}
    <label>Notes<input id="a_notes" value="${esc(x.notes || '')}"></label>
    <div class="btns"><button class="primary" data-save>${a ? 'Save' : 'Add'}</button><button class="ghost" data-cancel>Cancel</button></div>`;
  $('#f-main').classList.remove('hidden'); $('#f-main').scrollIntoView({ block: 'nearest' }); $('#a_title').focus();
}
function openNewReport() {
  S.form = 'report'; S.edit = null;
  $('#f-main').innerHTML = `<h3>After-action report</h3>
    <div class="row aarrow2"><label>Incident or exercise on this device<select id="r_inc"><option value="">Not on this device (type the name)</option>${localIncs().map(i => `<option value="${i.id}">${i.exercise ? 'EXERCISE · ' : ''}${esc(i.name || 'Untitled incident')}</option>`).join('')}</select></label><label>Name<input id="r_name" placeholder="Flooding, May 2026"></label></div>
    <div class="row aarrow3"><label>Title<input id="r_title" placeholder="After-action report: Flooding, May 2026"></label><label>From<input id="r_s" type="date"></label><label>To<input id="r_e" type="date"></label></div>
    <label class="clcheck"><input type="checkbox" id="r_ex"> This is an exercise</label>
    <p class="hint">With an incident on this device, the timeline is built from its records when you add the report.</p>
    <div class="btns"><button class="primary" data-save>Add report</button><button class="ghost" data-cancel>Cancel</button></div>`;
  $('#f-main').classList.remove('hidden'); $('#r_inc').focus();
}
function fillFromInc() {
  const i = store.get('incidents', $('#r_inc').value); if (!i) return;
  $('#r_name').value = i.name || ''; $('#r_ex').checked = !!i.exercise;
  if (!$('#r_title').value) $('#r_title').value = `After-action report: ${i.name || 'Untitled incident'}`;
  $('#r_s').value = localDate(Date.parse(i.startedAt || i.createdAt) || Date.now()); $('#r_e').value = i.closedAt ? localDate(i.closedAt) : today();
}
function closeForm() { $('#f-main').classList.add('hidden'); $('#f-main').innerHTML = ''; S.form = null; S.edit = null; S.ctx = null; }
async function saveForm() {
  const val = (id) => $(`#${id}`)?.value.trim() ?? '';
  if (S.form === 'report') {
    const incId = val('r_inc'), name = val('r_name'), title = val('r_title') || (name ? `After-action report: ${name}` : '');
    if (title.length < 3) return toast('Give the report a title or name the incident.', true);
    const row = { agency_id: mineId(), title, incident: incId, incident_name: name, exercise: $('#r_ex').checked, starts: val('r_s') || null, ends: val('r_e') || null, timeline: incId ? buildTimeline(store, incId) : [] };
    if (row.starts && row.ends && row.ends < row.starts) return toast('The end date is before the start.', true);
    const saved = await run(() => C.insert('aars', row), `Report added${row.timeline.length ? ` with ${row.timeline.length} timeline ${row.timeline.length === 1 ? 'entry' : 'entries'}` : ''}.`);
    if (saved) openReport(saved.id);
    return;
  }
  if (S.form === 'action') {
    const pid = val('a_op'), person = S.people.find(p => p.id === pid), title = val('a_title');
    if (title.length < 3) return toast('Say what the action is.', true);
    const row = { title, area: val('a_area'), capability: val('a_cap'), plan_id: val('a_plan') || null, owner_person: person?.id || null, owner: person ? person.name : val('a_owner'), due: val('a_due') || null, notes: val('a_notes') };
    if (!S.ctx.aar_id && $('#a_src')) row.source = val('a_src');
    if (S.edit) return run(() => C.update('corrective_actions', { id: S.edit }, row), 'Saved.');
    return run(() => C.insert('corrective_actions', { ...row, agency_id: mineId(), aar_id: S.ctx.aar_id, source: S.ctx.aar_id ? 'aar' : row.source || 'other', exercise: S.ctx.exercise, status: 'open' }), 'Corrective action added.');
  }
}
async function saveReport(extra = {}) {
  const r = S.draft;
  if (!r.title || r.title.trim().length < 3) { toast('Give the report a title.', true); return false; }
  if (r.starts && r.ends && r.ends < r.starts) { toast('The end date is before the start.', true); return false; }
  const row = { title: r.title.trim(), incident: r.incident || '', incident_name: r.incident_name || '', starts: r.starts || null, ends: r.ends || null, scope: r.scope || '', summary: r.summary || '', capabilities: r.capabilities || [], timeline: r.timeline || [], ...extra };
  const ok = await run(async () => { await C.update('aars', { id: r.id }, row); S.dirty = false; return true; }, extra.status === 'final' ? 'Marked final.' : extra.status === 'draft' ? 'Back to draft.' : 'Saved.', true);
  return !!ok;
}

// ── print ───────────────────────────────────────────────────────────────
function printHtml(r) {
  const A = sortActions(S.actions.filter(x => x.aar_id === r.id)), ob = observations(r.capabilities);
  return `<h1>${r.exercise ? 'EXERCISE. ' : ''}${esc(r.title)}</h1><p>${esc(S.cur.agency.name)} · ${esc(r.incident_name || '')}${r.starts ? ` · ${esc(r.starts)}${r.ends && r.ends !== r.starts ? ` to ${esc(r.ends)}` : ''}` : ''} · ${r.status === 'final' ? `Final${r.final_on ? ` ${esc(r.final_on)}` : ''}` : 'DRAFT'}</p>
    ${r.scope ? `<h2>Scope</h2><p>${esc(r.scope)}</p>` : ''}${r.summary ? `<h2>Summary</h2><p class="pre">${esc(r.summary)}</p>` : ''}
    <h2>Capability ratings</h2><table><tr><th>Core capability</th><th>Rating</th></tr>${(r.capabilities || []).map(c => `<tr><td>${esc(c.cap)}</td><td>${c.rating ? `${c.rating}: ${esc(RATINGS[c.rating].label)}` : 'Not rated'}</td></tr>`).join('')}</table>
    <h2>Observations</h2>${(r.capabilities || []).map(c => `<h3>${esc(c.cap)}</h3>${(c.obs || []).map(o => `<p><b>${o.kind === 'strength' ? 'Strength' : 'Area for improvement'}:</b> ${esc(o.text || '')}${o.analysis ? `<br><i>Analysis:</i> ${esc(o.analysis)}` : ''}</p>`).join('') || '<p>None recorded.</p>'}`).join('') || '<p>None.</p>'}
    <h2>Improvement plan</h2><table><tr><th>Capability</th><th>Area for improvement</th><th>Corrective action</th><th>Owner</th><th>Due</th><th>Status</th></tr>${A.map(a => `<tr><td>${esc(a.capability)}</td><td>${esc(a.area)}</td><td>${esc(a.title)}${planOf(a.plan_id) ? ` (${esc(planOf(a.plan_id).title)})` : ''}</td><td>${esc(a.owner)}</td><td>${esc(a.due || '')}</td><td>${esc(ACTION_STATUS[a.status])}</td></tr>`).join('') || '<tr><td colspan="6">None.</td></tr>'}</table>
    <h2>Timeline</h2><table><tr><th>Time</th><th>Source</th><th>Entry</th></tr>${(r.timeline || []).map(t => `<tr><td>${esc(dt(t.at))}</td><td>${esc(SRC_LABEL[t.src] || t.src)}</td><td>${esc(t.text)}${t.by ? ` (${esc(t.by)})` : ''}</td></tr>`).join('')}</table>
    <p class="small">${ob.length} observations. Timeline built from records on one device; printed ${esc(new Date().toLocaleString('en-US'))}.</p>`;
}
function doPrint(html) { $('#printArea').innerHTML = html; document.body.classList.add('aarprint'); const done = () => { document.body.classList.remove('aarprint'); window.removeEventListener('afterprint', done); }; window.addEventListener('afterprint', done); window.print(); setTimeout(done, 1500); }

function setTab(t) { S.tab = t; $$('[role=tab][data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === t)); $$('.pwtab').forEach(s => s.classList.toggle('hidden', s.id !== `tab-${t}`)); }

// ── events ──────────────────────────────────────────────────────────────
document.addEventListener('click', async (e) => {
  const t = e.target, d = t.dataset, r = S.draft;
  const tb = t.closest('[role=tab][data-tab]'); if (tb) { closeForm(); return setTab(tb.dataset.tab); }
  if (t.id === 'bReload') return load();
  const add = t.closest('[data-add]')?.dataset.add;
  if (add === 'report') return openNewReport();
  if (add === 'action') return openAction();
  if (add === 'action-rep') return openAction(null, { aar_id: r.id, exercise: r.exercise, source: 'aar' });
  if (t.closest('[data-save]')) return saveForm();
  if (t.closest('[data-cancel]')) return closeForm();
  const rep = t.closest('[data-rep]'); if (rep) return openReport(rep.dataset.rep);
  if (d.gorep) { e.preventDefault(); return openReport(d.gorep); }
  if (t.id === 'bBack') return closeReport();
  if (t.id === 'bSaveRep') return saveReport();
  if (t.id === 'bFinal') { if (!confirm('Mark this report final? It can be set back to draft later.')) return; return saveReport({ status: 'final', final_on: today() }); }
  if (t.id === 'bDraft') return saveReport({ status: 'draft' });
  if (t.id === 'bDelRep') { if (!confirm('Remove this report? Its corrective actions stay in the improvement plan.')) return; const id = r.id; S.view = null; S.draft = null; S.dirty = false; return run(() => C.update('aars', { id }, { deleted_at: new Date().toISOString() }), 'Removed.'); }
  if (t.id === 'bPrint') return doPrint(printHtml(r));
  if (t.id === 'bRepCsv') return download(`${fileBase(r.title)}.csv`, csv([...reportRows(r), [], ...actionRows(S.actions.filter(x => x.aar_id === r.id), { aars: S.aars, plans: S.plans })]));
  if (t.id === 'bActCsv') return download('improvement_plan.csv', csv(actionRows(filtered(), { aars: S.aars, plans: S.plans })));
  if (t.id === 'bActPrint') return doPrint(`<h1>Improvement plan</h1><p>${esc(S.cur.agency.name)} · printed ${esc(new Date().toLocaleString('en-US'))}</p><table>${actionRows(filtered(), { aars: S.aars, plans: S.plans }).map((row, i) => `<tr>${row.slice(0, 11).map(c => i ? `<td>${esc(c)}</td>` : `<th>${esc(c)}</th>`).join('')}</tr>`).join('')}</table>`);
  if (t.id === 'bAllTl') { S.showAll = true; return renderView(); }
  if (t.id === 'bBuild') {
    const incId = $('#tlInc').value; if (!incId) return toast('Pick the incident on this device first.', true);
    const tl = buildTimeline(store, incId), keep = (r.timeline || []).filter(x => x.src === 'added');
    if ((r.timeline || []).length && !confirm(`Replace the ${r.timeline.length - keep.length} built entries with ${tl.length} from this device? Entries you added by hand are kept.`)) return;
    const inc = store.get('incidents', incId);
    Object.assign(r, { incident: incId, incident_name: r.incident_name || inc?.name || '', timeline: [...tl, ...keep].sort((a, b) => String(a.at).localeCompare(String(b.at))) });
    if (inc?.exercise && !r.exercise) toast('That incident is an exercise, but this report is not marked as one. Check you picked the right incident.', true);
    markDirty(); renderView(); return toast(`${tl.length} entries from this device. Save to keep them.`);
  }
  if (t.id === 'bAddTl') { const tx = $('#tlTx').value.trim(), at = $('#tlAt').value; if (!tx) return toast('Write the entry.', true); r.timeline = [...(r.timeline || []), { at: new Date(at || Date.now()).toISOString(), src: 'added', text: tx, by: '' }].sort((a, b) => String(a.at).localeCompare(String(b.at))); markDirty(); return renderView(); }
  if (d.deltl != null) { r.timeline = r.timeline.filter((_, i) => i !== +d.deltl); markDirty(); return renderView(); }
  if (d.delcap != null) { const c = r.capabilities[+d.delcap]; if ((c.obs || []).length && !confirm(`Remove ${c.cap} and its observations?`)) return; r.capabilities = r.capabilities.filter((_, i) => i !== +d.delcap); markDirty(); return renderView(); }
  if (d.addob != null) { const c = r.capabilities[+d.addob]; c.obs = [...(c.obs || []), { kind: d.kind, text: '', analysis: '' }]; markDirty(); renderView(); return $(`textarea[data-cap="${d.addob}"][data-ob="${c.obs.length - 1}"]`)?.focus(); }
  if (d.delob) { const [i, j] = d.delob.split(':').map(Number); r.capabilities[i].obs = r.capabilities[i].obs.filter((_, k) => k !== j); markDirty(); return renderView(); }
  if (d.mkact) { const [i, j] = d.mkact.split(':').map(Number), c = r.capabilities[i], o = c.obs[j]; if (!o.text) return toast('Write the area for improvement first.', true); return openAction(null, { aar_id: r.id, exercise: r.exercise, source: 'aar', capability: c.cap, area: o.text }); }
  if (d.ast) { const s = d.s; return run(() => C.update('corrective_actions', { id: d.ast }, { status: s, done_on: s === 'done' ? today() : null }), `Marked ${ACTION_STATUS[s].toLowerCase()}.`); }
  if (d.aedit) return openAction(S.actions.find(a => a.id === d.aedit));
  if (d.adel) { if (!confirm('Remove this corrective action?')) return; return run(() => C.update('corrective_actions', { id: d.adel }, { deleted_at: new Date().toISOString() }), 'Removed.'); }
  if (t.closest('select, input, a, button, textarea, label')) return;
  const card = t.closest('[data-act]'); if (card && !t.closest('.cd')) { S.open = S.open === card.dataset.act ? null : card.dataset.act; renderActions(); renderView(); }
});
document.addEventListener('input', (e) => {
  const t = e.target, d = t.dataset, r = S.draft; if (!r || !t.closest('#repView')) return;
  if (d.f) { r[d.f] = t.value; return markDirty(); }
  if (d.cap != null && d.ob != null) { r.capabilities[+d.cap].obs[+d.ob][d.of] = t.value; return markDirty(); }
});
document.addEventListener('change', (e) => {
  const t = e.target, d = t.dataset, r = S.draft;
  if (t.id === 'curAg') { C.setAgency(t.value); S.view = null; S.draft = null; S.dirty = false; return load(); }
  if (t.id === 'r_inc') return fillFromInc();
  if (['aStatus', 'aShow', 'aSrc', 'aOwner'].includes(t.id)) return renderActions();
  if (t.id === 'capPick' && t.value) { r.capabilities = [...(r.capabilities || []), { cap: t.value, rating: '', obs: [] }]; markDirty(); return renderView(); }
  if (r && d.cap != null && d.cf) { r.capabilities[+d.cap][d.cf] = t.value; markDirty(); return renderView(); }
});
window.addEventListener('beforeunload', (e) => { if (S.dirty) { e.preventDefault(); e.returnValue = ''; } });
try { C.onAuth((ev) => { if (ev === 'SIGNED_IN' || ev === 'SIGNED_OUT') load(); }); } catch (e) { $('#who').innerHTML = `<p class="cloff">${esc(e.message)}</p>`; }
load();
