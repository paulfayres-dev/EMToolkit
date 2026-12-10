// Agriculture and Natural Resources (ESF 11): pet shelters with animals by tag,
// livestock holding sites with head counts, animal calls, agricultural damage,
// and food assistance, animal and plant disease, and natural and cultural
// resources. Changes go on the incident log. No owner names are kept here.
/* global maplibregl */
import * as store from './store.js';
import { esc } from './store.js';
import { mountShell } from './shell.js';
import { currentUser, setCurrentUser, directory, positionOf } from './messaging.js';
import { buildStyle } from './mapview.js';
import { when } from './when.js';
import { addBoundaries, BOUNDARY_GROUPS, layerPanel } from './maplayers.js';
import { loadFacilities, withRegister, onFacilities, autoSync } from './facilities.js';
import { attachAddFacility } from './addfacility.js';
import {
  SITE_KINDS, SITE_STATUS, PETS, STOCK, INTAKE_SRC, INTAKE_STATUS, petCounts, stockCounts, fill, siteTight, nextTag,
  CALL_KINDS, CALL_STATUS, callOpen, DAMAGE_KINDS, DESIGNATION_PCT, damageTotals,
  ACTION_KINDS, DISEASE_STATUS, actOpen, diseaseLive, statusText,
} from './aglib.js';

mountShell({ module: 'ag' });
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const S = { inc: null, tab: 'site', form: null, edit: null, target: null, open: null, place: false, draft: null };
function toast(msg, err, ms = 4500) { const t = $('#toast'); t.innerHTML = msg; t.classList.toggle('err', !!err); t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), ms); }
const me = () => currentUser();
const needMe = () => { if (me()) return true; toast('Type your name in "You are" first, so the entry is credited to you.', true); $('#me').focus(); return false; };
const needInc = () => { if (S.inc) return true; toast('Pick an incident first: shelters, calls and damage are kept with their incident.', true); return false; };
const incs = () => store.list('incidents').sort((a, b) => (a.status === 'closed') - (b.status === 'closed') || b.updatedAt.localeCompare(a.updatedAt));
const inc = () => S.inc && store.get('incidents', S.inc);
const isEx = () => !!inc()?.exercise;
const now = () => new Date().toISOString();
const int = (v) => Math.max(0, Math.round(+v || 0));
const numOrNull = (v) => v === '' || v == null || !Number.isFinite(+String(v).replace(/[$,]/g, '')) ? null : +String(v).replace(/[$,]/g, '');
function download(name, text, type) { const u = URL.createObjectURL(new Blob([text], { type })); const l = document.createElement('a'); l.href = u; l.download = name; l.click(); setTimeout(() => URL.revokeObjectURL(u), 2000); }
const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
const fileBase = () => (inc()?.name || 'agriculture').replace(/[^\w-]+/g, '_');
const EMPTY = { type: 'FeatureCollection', features: [] };
const LVC = ['#3a4a5e', '#2ee6a6', '#ffd166', '#ff9f1c', '#ff3b5c'];
function log(text, extra = {}) { store.put('log', { incidentId: S.inc || null, kind: 'action', text, at: now(), from: me() || '', fromPosition: positionOf(me(), S.inc) || '', auto: true, esf: 11, exercise: isEx(), ...extra }); }
const pill = (c, label) => `<span class="ast" style="border-color:${c};color:${c}">${esc(label)}</span>`;
const fmt$ = (n) => `$${Math.round(+n || 0).toLocaleString('en-US')}`;

// ── data ────────────────────────────────────────────────────────────────
const mine = (col) => S.inc ? store.list(col, r => r.incidentId === S.inc) : [];
// A pet shelter opened next to a register shelter links to it by libId: its location comes from there.
const sites = () => { const R = loadFacilities(); return mine('agsites').map(r => { const x = withRegister(r, R, { name: false }); return x === r ? r : { ...x, colocated: R.find(f => f.id === r.libId)?.name || r.colocated }; }).sort((a, b) => (a.status === 'closed') - (b.status === 'closed') || (a.n || 0) - (b.n || 0)); };
const intakes = () => mine('agintake');
const calls = () => mine('agcalls');
const dmgs = () => mine('agdamage').sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
const acts = () => mine('agactions').sort((a, b) => !!a.closedAt - !!b.closedAt || (b.createdAt || '').localeCompare(a.createdAt || ''));
const nextN = (col) => store.list(col, r => r.incidentId === S.inc).length + 1;
const prefixOf = (s) => (s.prefix || `P${s.n}`);

// ── render ──────────────────────────────────────────────────────────────
function renderIncidents() {
  const list = incs();
  $('#inc').innerHTML = list.length ? list.map(i => `<option value="${i.id}"${i.id === S.inc ? ' selected' : ''}>${esc(i.name || 'Untitled incident')}${i.exercise ? ' (exercise)' : ''}${i.status === 'closed' ? ' (closed)' : ''}</option>`).join('') : '<option value="">No incidents yet</option>';
  if (!S.inc || !list.some(i => i.id === S.inc)) S.inc = store.settings().lastIncident && list.some(i => i.id === store.settings().lastIncident) ? store.settings().lastIncident : list.find(i => i.status !== 'closed')?.id || list[0]?.id || null;
  $('#inc').value = S.inc || '';
  $('#me').value = me() || '';
  $('#dirNames').innerHTML = directory().names.map(n => `<option>${esc(n)}</option>`).join('');
}
function render() {
  $('#exNote').innerHTML = isEx() ? '<p class="ffex"><b>EXERCISE.</b> Everything here belongs to this exercise.</p>' : '';
  if (!S.inc) { for (const id of ['#sites', '#calls', '#dmgs', '#acts']) $(id).innerHTML = '<p class="hint">Create an incident on the Incident Log first.</p>'; $('#dmgTot').innerHTML = ''; drawMap(); return; }
  renderAlert(); renderTally(); renderSites(); renderCalls(); renderDmg(); renderActs(); drawMap();
}
function renderAlert() {
  const I = intakes(), tight = sites().filter(s => siteTight(s, I)), dz = acts().filter(a => diseaseLive(a) && a.dstatus === 'confirmed'), L = [];
  for (const s of tight) { const f = fill(s, I); L.push(`<span class="hza">${esc(s.name)} is ${s.status === 'full' ? 'full' : `at ${f.pct}% (${f.n} of ${f.cap})`}. Open another ${s.kind === 'pet' ? 'pet shelter' : 'livestock site'}.</span>`); }
  for (const a of dz) L.push(`<span class="hzr">Confirmed: ${esc(a.title || ACTION_KINDS[a.kind].label)}${a.premises ? ` on ${esc(a.premises)} premises` : ''}. Follow TAHC and USDA APHIS direction on movement.</span>`);
  $('#agAlert').innerHTML = L.length ? `<div class="srpar hzalert">${L.join('')}</div>` : '';
}
function renderTally() {
  const I = intakes(), S2 = sites().filter(s => s.status !== 'closed'), pets = S2.filter(s => s.kind === 'pet').reduce((a, s) => a + petCounts(s.id, I).total, 0), head = S2.filter(s => s.kind === 'livestock').reduce((a, s) => a + stockCounts(s).total, 0);
  const C = calls().filter(callOpen), D = damageTotals(dmgs());
  $('#tTally').innerHTML = `<span class="t" style="--c:#4cc9f0"><b>${pets}</b> pets in care</span><span class="t" style="--c:#d4a373"><b>${head}</b> head held</span><span class="t${C.some(c => c.status === 'new') ? ' hot' : ''}" style="--c:#ff3b5c"><b>${C.length}</b> open calls</span>${D.dollars ? `<span class="t" style="--c:#2ee6a6"><b>${fmt$(D.dollars)}</b> ag damage</span>` : ''}${I.filter(x => x.status === 'reclaimed').length ? `<span class="t" style="--c:#2ee6a6"><b>${I.filter(x => x.status === 'reclaimed').length}</b> reclaimed</span>` : ''}`;
}
function renderSites() {
  const X = sites(), I = intakes(), tight = X.filter(s => siteTight(s, I)).length;
  $('#tnSite').textContent = X.length ? `(${X.filter(s => s.status !== 'closed').length}${tight ? `, ${tight} full` : ''})` : '';
  $('#sites').innerHTML = X.map(siteCard).join('') || '<p class="hint">No pet shelters or livestock sites yet. Add one, or bring in the shelters marked as taking pets from the Facilities register.</p>';
}
function siteCard(s) {
  const on = S.open === s.id, st = SITE_STATUS[s.status] || SITE_STATUS.open, I = intakes(), f = fill(s, I), pet = s.kind === 'pet';
  const counts = pet ? petCounts(s.id, I) : stockCounts(s), K = pet ? PETS : STOCK;
  const animals = pet ? I.filter(x => x.siteId === s.id && x.status === 'in').sort((a, b) => a.tag.localeCompare(b.tag, undefined, { numeric: true })) : [];
  return `<div class="ccard${on ? ' on' : ''}${s.status === 'closed' ? ' re' : ''}" style="--c:${siteTight(s, I) ? '#ff9f1c' : pet ? '#4cc9f0' : '#d4a373'}" data-open="${s.id}">
    <div class="ch"><span class="an">${pet ? '🐾' : '🐄'}</span><div class="am"><b>${esc(s.name)}</b><span>${esc(SITE_KINDS[s.kind])}${s.colocated ? ` · with ${esc(s.colocated)}` : ''} · ${f.n}${f.cap ? ` of ${f.cap}` : ''} ${pet ? 'animals' : 'head'}${f.pct != null ? ` (${f.pct}%)` : ''}</span></div>${s.exercise ? '<span class="ex">EX</span>' : ''}
      <select data-sst="${s.id}" aria-label="Status of ${esc(s.name)}">${Object.entries(SITE_STATUS).map(([k, v]) => `<option value="${k}"${k === s.status ? ' selected' : ''}>${esc(v.label)}</option>`).join('')}</select></div>
    <div class="agcnt">${Object.entries(K).map(([k, l]) => pet ? `<span><b>${counts.by[k]}</b>${esc(l)}</span>` : `<label><b><input type="number" min="0" step="1" value="${counts.by[k]}" data-head="${s.id}:${k}" aria-label="${esc(l)} at ${esc(s.name)}"></b>${esc(l)}</label>`).join('')}</div>
    ${pet ? `<div class="btns"><button class="small primary-soft" data-intake="${s.id}">+ Animal in</button>${counts.reclaimed ? `<span class="meta">${counts.reclaimed} reclaimed</span>` : ''}</div>` : s.needs ? `<p class="srsub">Needs: ${esc(s.needs)}</p>` : ''}
    ${on ? `<div class="cd">${animals.length ? `<table class="agtab"><tr><th>Tag</th><th>Species</th><th>Description</th><th>In</th><th></th></tr>${animals.map(x => `<tr><td class="mono">${esc(x.tag)}</td><td>${esc(PETS[x.species] || '')}</td><td>${esc(x.desc || '')}${x.src === 'stray' ? ' <span class="tag">stray</span>' : ''}</td><td>${esc(when(x.at))}</td><td><select data-out="${x.id}" aria-label="Out: ${esc(x.tag)}"><option value="">Out…</option>${Object.entries(INTAKE_STATUS).filter(([k]) => k !== 'in').map(([k, v]) => `<option value="${k}">${esc(v.label)}</option>`).join('')}</select></td></tr>`).join('')}</table>` : pet ? '<p class="meta">No animals in care.</p>' : ''}
      ${s.addr ? `<p class="meta">${esc(s.addr)}</p>` : ''}${s.contact ? `<p class="meta">Contact: ${esc(s.contact)}</p>` : ''}${s.note ? `<p class="meta">${esc(s.note)}</p>` : ''}
      <div class="btns"><button class="small" data-edit="site">Edit</button></div></div>` : ''}</div>`;
}
function renderCalls() {
  const C = calls(), f = $('#cFilter').value, open = C.filter(callOpen);
  $('#tnCall').textContent = open.length ? `(${open.length})` : '';
  const L = C.filter(c => f === 'all' || (f === 'resolved' ? !callOpen(c) : callOpen(c) && (!f || CALL_KINDS[c.kind]?.group === f || CALL_KINDS[c.kind]?.group === 'any')))
    .sort((a, b) => callOpen(b) - callOpen(a) || (CALL_KINDS[b.kind]?.level || 0) - (CALL_KINDS[a.kind]?.level || 0) || (a.at || '').localeCompare(b.at || ''));
  $('#calls').innerHTML = L.map(callCard).join('') || `<p class="hint">${C.length ? 'None with that filter.' : 'No animal calls yet.'}</p>`;
}
function callCard(c) {
  const k = CALL_KINDS[c.kind] || CALL_KINDS.stray, st = CALL_STATUS[c.status], o = callOpen(c), on = S.open === c.id;
  return `<div class="ccard${on ? ' on' : ''}${o ? '' : ' re'}" style="--c:${o ? LVC[k.level] : st.color}" data-open="${c.id}">
    <div class="ch"><span class="an">A${c.n}</span><div class="am"><b>${esc(c.location || 'Location not given')}</b><span>${esc(k.label)}${c.head ? ` · ${esc(c.head)} ${esc(c.species || 'animals')}` : c.species ? ` · ${esc(c.species)}` : ''}</span></div>${c.exercise ? '<span class="ex">EX</span>' : ''}${pill(st.color, st.label)}</div>
    ${o ? `<div class="btns"><input class="agwho" data-who="${c.id}" value="${esc(c.assignedTo || '')}" placeholder="Who is on it" aria-label="Who is on call A${c.n}"><button class="small primary-soft" data-cres="${c.id}">Resolve</button></div>` : `<p class="srsub">${esc(c.outcome || st.label)}${c.assignedTo ? ` · ${esc(c.assignedTo)}` : ''}</p>`}
    ${on ? `<div class="cd">${c.note ? `<p class="meta">${esc(c.note)}</p>` : ''}${c.callback ? `<p class="meta">Callback: <a href="tel:${esc(c.callback)}">${esc(c.callback)}</a></p>` : ''}<p class="meta">Received ${esc(when(c.at || c.createdAt))}${c.by ? ` · entered by ${esc(c.by)}` : ''}${c.resolvedAt ? ` · resolved ${esc(when(c.resolvedAt))}` : ''}</p><div class="btns"><button class="small" data-edit="call">Edit</button>${o ? '<button class="small ghost" data-ccancel>Cancel call</button>' : ''}</div></div>` : ''}</div>`;
}
function renderDmg() {
  const D = dmgs(), T = damageTotals(D);
  $('#tnDmg').textContent = D.length ? `(${D.length})` : '';
  $('#dmgTot').innerHTML = D.length ? `<div class="agtot"><table class="agtab"><tr><th>Kind</th><th>Reports</th><th>Amount</th><th>Estimate</th></tr>${Object.entries(T.by).map(([k, v]) => `<tr><td>${esc(DAMAGE_KINDS[k].label)}</td><td>${v.n}</td><td>${v.qty.toLocaleString('en-US')} ${esc(DAMAGE_KINDS[k].unit)}</td><td>${fmt$(v.dollars)}</td></tr>`).join('')}<tr class="sum"><td>Total</td><td>${D.length}</td><td></td><td>${fmt$(T.dollars)}</td></tr></table>
    ${T.crops.length ? `<p class="meta">Crop loss by crop: ${T.crops.map(c => `<span class="${c.pct >= DESIGNATION_PCT ? 'agdes' : ''}">${esc(c.name)} ${c.pct}% of ${Math.round(c.acres).toLocaleString('en-US')} acres reported</span>`).join(' · ')}</p>` : ''}
    ${T.designation.length ? `<p class="agdesn">${T.designation.map(c => esc(c.name)).join(', ')} at ${DESIGNATION_PCT}% or more loss: may support a USDA Secretarial disaster designation. Send the loss report to the county FSA office. The percentage is for the acres reported here, not the whole county's production.</p>` : ''}</div>` : '';
  $('#dmgs').innerHTML = D.map(dmgCard).join('') || '<p class="hint">No damage reported yet. Add each producer\'s or area\'s losses as they come in from AgriLife, FSA or the field.</p>';
}
function dmgCard(d) {
  const k = DAMAGE_KINDS[d.kind] || DAMAGE_KINDS.other, on = S.open === d.id;
  return `<div class="ccard${on ? ' on' : ''}" style="--c:${(+d.pct || 0) >= DESIGNATION_PCT ? '#ff9f1c' : '#2ee6a6'}" data-open="${d.id}">
    <div class="ch"><div class="am"><b>${esc(k.label)}${d.crop ? `: ${esc(d.crop)}` : ''}${d.qty != null ? ` · ${Number(d.qty).toLocaleString('en-US')} ${esc(k.unit)}` : ''}${d.pct != null ? `, ${esc(d.pct)}% loss` : ''}</b><span>${esc(d.who || d.location || '')}${d.cause ? ` · ${esc(d.cause)}` : ''}</span></div>${d.exercise ? '<span class="ex">EX</span>' : ''}${d.dollars ? pill('#2ee6a6', fmt$(d.dollars)) : ''}</div>
    ${on ? `<div class="cd">${d.location && d.who ? `<p class="meta">${esc(d.location)}</p>` : ''}${d.note ? `<p class="meta">${esc(d.note)}</p>` : ''}<p class="meta">Reported ${esc(when(d.createdAt))}${d.source ? ` from ${esc(d.source)}` : ''}${d.by ? ` · entered by ${esc(d.by)}` : ''}</p><div class="btns"><button class="small" data-edit="dmg">Edit</button><button class="small ghost danger" data-ddel>Remove</button></div></div>` : ''}</div>`;
}
function renderActs() {
  const A = acts(), dz = A.filter(diseaseLive).length;
  $('#tnFood').textContent = A.filter(actOpen).length ? `(${A.filter(actOpen).length}${dz ? `, ${dz} disease` : ''})` : '';
  $('#acts').innerHTML = A.map(actCard).join('') || '<p class="hint">Nothing yet: D-SNAP or food distribution sites, animal or plant disease reports, quarantines, contamination, or resources damaged.</p>';
}
function actCard(a) {
  const k = ACTION_KINDS[a.kind] || ACTION_KINDS.resource, dz = ['disease', 'quarantine'].includes(a.kind), ds = DISEASE_STATUS[a.dstatus], on = S.open === a.id, o = actOpen(a);
  return `<div class="ccard${on ? ' on' : ''}${o ? '' : ' re'}" style="--c:${dz && ds ? ds.color : '#4cc9f0'}" data-open="${a.id}">
    <div class="ch"><span class="an">${k.icon}</span><div class="am"><b>${esc(a.title || k.label)}</b><span>${esc(k.label)}${a.where ? ` · ${esc(a.where)}` : ''}</span></div>${a.exercise ? '<span class="ex">EX</span>' : ''}
      ${dz && o ? `<select data-dst="${a.id}" aria-label="Disease status">${Object.entries(DISEASE_STATUS).map(([x, v]) => `<option value="${x}"${x === a.dstatus ? ' selected' : ''}>${esc(v.label)}</option>`).join('')}</select>` : o ? '' : pill('#6b7a8c', 'Closed')}</div>
    <p class="srsub">${[a.premises ? `${esc(a.premises)} premises` : '', a.affected ? esc(a.affected) : '', a.served ? `${Number(a.served).toLocaleString('en-US')} households served` : '', a.hours ? esc(a.hours) : ''].filter(Boolean).join(' · ')}</p>
    ${on ? `<div class="cd">${a.note ? `<p class="meta">${esc(a.note)}</p>` : ''}${a.agency ? `<p class="meta">Lead: ${esc(a.agency)}</p>` : ''}<p class="meta">Added ${esc(when(a.createdAt))}${a.by ? ` by ${esc(a.by)}` : ''}${a.closedAt ? ` · closed ${esc(when(a.closedAt))}` : ''}</p><div class="btns"><button class="small" data-edit="act">Edit</button>${o ? '<button class="small ghost" data-aclose>Close</button>' : ''}</div></div>` : ''}</div>`;
}

// ── forms ───────────────────────────────────────────────────────────────
function placeBtn(r) { const has = S.draft || (r.lat != null ? { lat: r.lat, lon: r.lon } : null); return `<div class="pwplace"><button type="button" class="small" data-place>${has ? 'Move on map' : 'Place on map'}</button><span class="meta" id="placeTxt">${has ? `${(+has.lat).toFixed(5)}, ${(+has.lon).toFixed(5)}` : 'Not placed yet'}</span></div>`; }
const opts = (o, cur, lab = (x) => x.label ?? x) => Object.entries(o).map(([k, x]) => `<option value="${k}"${String(k) === String(cur) ? ' selected' : ''}>${esc(lab(x))}</option>`).join('');
const FORMS = ['site', 'intake', 'call', 'cres', 'dmg', 'act'];
const COL = { site: 'agsites', call: 'agcalls', dmg: 'agdamage', act: 'agactions' };
function openForm(kind, rec = null, target = null) {
  if (!needInc()) return;
  closeForm(); S.form = kind; S.edit = rec?.id || null; S.target = target; S.draft = null;
  const f = $(`#f-${kind}`); f.classList.remove('hidden');
  const r = rec || {}, v = (k) => esc(r[k] ?? '');
  const save = (t) => `<div class="btns"><button class="primary" data-save>${t}</button><button class="ghost" data-cancel>Cancel</button></div>`;
  if (kind === 'site') { const sk = r.kind || target || 'pet'; f.innerHTML = `<h3>${rec ? `Edit ${esc(r.name)}` : SITE_KINDS[sk]}</h3>
      <div class="row"><label>Name<input id="s_name" value="${v('name')}" placeholder="${sk === 'pet' ? 'Crandall High pet shelter' : 'Kaufman County Fairgrounds barns'}" autocomplete="off"></label><label>Capacity (${sk === 'pet' ? 'kennels and crates' : 'head'})<input id="s_cap" type="number" min="0" step="1" value="${v('capacity')}"></label></div>
      ${sk === 'pet' ? `<div class="row"><label>Next to people shelter<input id="s_co" value="${v('colocated')}" placeholder="Crandall High School shelter"></label><label>Tag prefix<input id="s_pre" value="${esc(r.prefix || `P${r.n || nextN('agsites')}`)}" maxlength="6"></label></div>` : `<label>Needs (hay, water, panels)<input id="s_needs" value="${v('needs')}" placeholder="40 round bales; water trough for 30 horses"></label>`}
      <div class="row"><label>Address<input id="s_addr" value="${v('addr')}"></label><label>Contact<input id="s_con" value="${v('contact')}" placeholder="Site manager and phone"></label></div>
      <label>Notes<input id="s_note" value="${v('note')}"></label>${placeBtn(r)}${save(rec ? 'Save' : 'Open site')}`; }
  else if (kind === 'intake') {
    const s = store.get('agsites', target), tag = nextTag(prefixOf(s), intakes().filter(x => x.siteId === s.id));
    f.innerHTML = `<h3>Animal in: ${esc(s.name)}</h3>
      <div class="row three"><label>Tag<input id="i_tag" value="${esc(tag)}"></label><label>Species<select id="i_sp">${opts(PETS, 'dog', x => x.replace(/s$/, ''))}</select></label><label>Came in<select id="i_src">${opts(INTAKE_SRC, 'owner', x => x)}</select></label></div>
      <label>Description<input id="i_desc" placeholder="Brown lab mix, red collar; gray tabby" autocomplete="off"></label>${save('Check in')}`;
  } else if (kind === 'call') f.innerHTML = `<h3>${rec ? `Edit A${r.n}` : 'Animal call'}</h3>
      <label>Where<input id="c_loc" value="${v('location')}" placeholder="CR 4106 at the low water crossing" autocomplete="off"></label>
      <div class="row three"><label>Kind<select id="c_kind">${opts(CALL_KINDS, r.kind || 'stray')}</select></label><label>How many<input id="c_head" type="number" min="0" step="1" value="${v('head')}"></label><label>Species<input id="c_sp" value="${v('species')}" placeholder="cattle; dogs; horses"></label></div>
      <div class="row"><label>Callback number<input id="c_cb" type="tel" value="${v('callback')}"></label><label>Who is on it<input id="c_who" value="${v('assignedTo')}" placeholder="Animal control 2; AgriLife agent"></label></div>
      <label>Notes<input id="c_note" value="${v('note')}" placeholder="About 30 cows on a rise, water rising"></label>${placeBtn(r)}${save(rec ? 'Save' : 'Add call')}`;
  else if (kind === 'cres') { const c = store.get('agcalls', target); f.innerHTML = `<h3>Resolve A${c.n}: ${esc(c.location || '')}</h3><label>Outcome<input id="o_out" placeholder="12 head moved to the fairgrounds; dog to Crandall pet shelter P1-004"></label>${save('Resolve')}`; }
  else if (kind === 'dmg') f.innerHTML = `<h3>${rec ? 'Edit damage report' : 'Agricultural damage'}</h3>
      <div class="row three"><label>Kind<select id="d_kind">${opts(DAMAGE_KINDS, r.kind || 'crop')}</select></label><label>Crop or species<input id="d_crop" value="${v('crop')}" placeholder="Wheat; corn; cattle"></label><label>Amount<input id="d_qty" type="number" min="0" step="any" value="${v('qty')}" placeholder="Acres, head, miles"></label></div>
      <div class="row three"><label>Loss (%)<input id="d_pct" type="number" min="0" max="100" step="1" value="${v('pct')}"></label><label>Estimate ($)<input id="d_usd" type="number" min="0" step="any" value="${v('dollars')}"></label><label>Cause<input id="d_cause" value="${v('cause')}" placeholder="Hail; flood; wildfire"></label></div>
      <div class="row"><label>Producer or area<input id="d_who" value="${v('who')}" placeholder="Producer, or Precinct 3 north of FM 148"></label><label>Where<input id="d_loc" value="${v('location')}"></label></div>
      <div class="row"><label>From<input id="d_src" value="${v('source')}" placeholder="AgriLife agent; FSA; producer call"></label><label>Notes<input id="d_note" value="${v('note')}"></label></div>${placeBtn(r)}${save(rec ? 'Save' : 'Add report')}`;
  else if (kind === 'act') f.innerHTML = `<h3>${rec ? 'Edit' : 'Food, disease or resource'}</h3>
      <div class="row"><label>Kind<select id="a_kind">${opts(ACTION_KINDS, r.kind || 'dsnap')}</select></label><label>Title<input id="a_title" value="${v('title')}" placeholder="D-SNAP site, Kaufman Civic Center; HPAI suspected, layer farm"></label></div>
      <div class="row three"><label>Where<input id="a_where" value="${v('where')}"></label><label>Disease status<select id="a_ds">${opts(DISEASE_STATUS, r.dstatus || 'suspected')}</select></label><label>Premises affected<input id="a_prem" type="number" min="0" step="1" value="${v('premises')}"></label></div>
      <div class="row three"><label>Animals, crops or species<input id="a_aff" value="${v('affected')}" placeholder="Poultry, 40,000 birds"></label><label>Households served<input id="a_srv" type="number" min="0" step="1" value="${v('served')}"></label><label>Hours<input id="a_hrs" value="${v('hours')}" placeholder="8 am to 6 pm, Dec 8 to 14"></label></div>
      <div class="row"><label>Lead agency<input id="a_ag" value="${v('agency')}" placeholder="HHSC; TAHC; USDA APHIS; TDA; Texas Parks and Wildlife; Texas Historical Commission"></label><label>Notes<input id="a_note" value="${v('note')}"></label></div>${placeBtn(r)}${save(rec ? 'Save' : 'Add')}`;
  f.querySelector('input, select')?.focus();
}
function closeForm() { for (const k of FORMS) { $(`#f-${k}`).classList.add('hidden'); $(`#f-${k}`).innerHTML = ''; } S.form = null; S.edit = null; S.target = null; S.draft = null; setPlacing(false); drawMap(); }
function saveForm() {
  if (!needMe()) return;
  const val = (id) => $(`#${id}`)?.value.trim() ?? '', pos = S.draft ? { lat: S.draft.lat, lon: S.draft.lon } : {}, ex = { exercise: isEx() }, k = S.form;
  if (k === 'site') {
    const sk = S.edit ? store.get('agsites', S.edit).kind : S.target || 'pet';
    const rec = { name: val('s_name'), capacity: int(val('s_cap')) || null, addr: val('s_addr'), contact: val('s_con'), note: val('s_note'), ...(sk === 'pet' ? { colocated: val('s_co'), prefix: val('s_pre').replace(/[^\w]/g, '') || undefined } : { needs: val('s_needs') }), ...pos };
    if (!rec.name) return toast('Name the site.', true);
    if (S.edit) store.put('agsites', { id: S.edit, ...rec });
    else { const s = store.put('agsites', { incidentId: S.inc, n: nextN('agsites'), kind: sk, status: 'open', by: me(), lat: null, lon: null, head: {}, ...ex, ...rec }); S.open = s.id; log(`${SITE_KINDS[sk]} opened: ${s.name}${s.colocated ? `, next to ${s.colocated}` : ''}${s.capacity ? `, room for ${s.capacity}` : ''}.`, { agSite: s.id }); }
  } else if (k === 'intake') {
    const s = store.get('agsites', S.target), tag = val('i_tag');
    if (!tag) return toast('Give the animal a tag number.', true);
    if (intakes().some(x => x.tag.toLowerCase() === tag.toLowerCase() && x.status === 'in')) return toast(`Tag ${esc(tag)} is already in care. Use another.`, true);
    const x = store.put('agintake', { incidentId: S.inc, siteId: s.id, tag, species: val('i_sp'), src: val('i_src'), desc: val('i_desc'), status: 'in', at: now(), by: me(), ...ex });
    log(`${s.name}: ${PETS[x.species].replace(/s$/, '').toLowerCase()} ${x.tag} in${x.src === 'stray' ? ' (rescued or stray)' : ''}.`, { agSite: s.id, agIntake: x.id });
    S.open = s.id;
  } else if (k === 'call') {
    const rec = { location: val('c_loc'), kind: val('c_kind'), head: int(val('c_head')) || null, species: val('c_sp'), callback: val('c_cb'), assignedTo: val('c_who'), note: val('c_note'), ...pos };
    if (!rec.location && !pos.lat) return toast('Say where, or place it on the map.', true);
    if (S.edit) store.put('agcalls', { id: S.edit, ...rec, ...(rec.assignedTo && store.get('agcalls', S.edit).status === 'new' ? { status: 'assigned' } : {}) });
    else { const c = store.put('agcalls', { incidentId: S.inc, n: nextN('agcalls'), status: rec.assignedTo ? 'assigned' : 'new', at: now(), by: me(), lat: null, lon: null, ...ex, ...rec }); S.open = c.id; log(`Animal call A${c.n}: ${CALL_KINDS[c.kind].label.toLowerCase()}${c.head ? `, ${c.head} ${c.species || 'animals'}` : ''}, at ${c.location || 'the marked location'}.`, { agCall: c.id }); }
  } else if (k === 'cres') {
    const c = store.get('agcalls', S.target), outcome = val('o_out');
    store.put('agcalls', { id: c.id, status: 'resolved', outcome, resolvedAt: now(), resolvedBy: me() });
    log(`Animal call A${c.n} resolved${outcome ? `: ${outcome}` : ''}.`, { agCall: c.id });
  } else if (k === 'dmg') {
    const rec = { kind: val('d_kind'), crop: val('d_crop'), qty: numOrNull(val('d_qty')), pct: numOrNull(val('d_pct')), dollars: numOrNull(val('d_usd')), cause: val('d_cause'), who: val('d_who'), location: val('d_loc'), source: val('d_src'), note: val('d_note'), ...pos };
    if (rec.pct != null) rec.pct = Math.min(100, Math.max(0, rec.pct));
    if (rec.qty == null && rec.dollars == null) return toast('Give the amount or a dollar estimate.', true);
    if (S.edit) store.put('agdamage', { id: S.edit, ...rec });
    else { const d = store.put('agdamage', { incidentId: S.inc, by: me(), lat: null, lon: null, ...ex, ...rec }); log(`Ag damage: ${DAMAGE_KINDS[d.kind].label.toLowerCase()}${d.crop ? ` (${d.crop})` : ''}${d.qty != null ? `, ${d.qty} ${DAMAGE_KINDS[d.kind].unit}` : ''}${d.pct != null ? `, ${d.pct}% loss` : ''}${d.dollars ? `, ${fmt$(d.dollars)}` : ''}${d.who ? `, ${d.who}` : ''}.`, { agDamage: d.id }); }
  } else if (k === 'act') {
    const kind = val('a_kind'), dz = ['disease', 'quarantine'].includes(kind);
    const rec = { kind, title: val('a_title'), where: val('a_where'), dstatus: dz ? val('a_ds') : null, premises: int(val('a_prem')) || null, affected: val('a_aff'), served: int(val('a_srv')) || null, hours: val('a_hrs'), agency: val('a_ag'), note: val('a_note'), ...pos };
    if (!rec.title && !rec.where) return toast('Give it a title or where it is.', true);
    if (S.edit) store.put('agactions', { id: S.edit, ...rec });
    else { const a = store.put('agactions', { incidentId: S.inc, by: me(), lat: null, lon: null, ...ex, ...rec }); log(`${ACTION_KINDS[a.kind].label}: ${a.title || a.where}${dz ? ` (${DISEASE_STATUS[a.dstatus].label.toLowerCase()})` : ''}.`, { agAction: a.id }); }
  }
  closeForm(); render();
}
function fromLibrary() {
  if (!needInc() || !needMe()) return;
  const have = new Set(sites().map(s => s.libId).filter(Boolean));
  const lib = loadFacilities().filter(f => f.cat === 'shelter' && f.pets && !have.has(f.id));
  for (const f of lib) { const s = store.put('agsites', { incidentId: S.inc, n: nextN('agsites'), kind: 'pet', status: 'open', libId: f.id, name: `${f.name} pets`, colocated: f.name, addr: f.addr || '', lat: f.lat ?? null, lon: f.lon ?? null, by: me(), head: {}, exercise: isEx() }); log(`Pet shelter opened: ${s.name}, next to ${f.name}.`, { agSite: s.id }); }
  toast(lib.length ? `${lib.length} pet shelter${lib.length === 1 ? '' : 's'} added from shelters marked as taking pets.` : 'No shelters in the Facilities register are marked as taking pets, or they are already here.');
  render();
}

// ── map ─────────────────────────────────────────────────────────────────
const map = new maplibregl.Map({ container: 'map', style: buildStyle('dark'), center: [-96.45, 32.6], zoom: 10, attributionControl: { compact: true } });
map.addControl(new maplibregl.NavigationControl({ showCompass: true }), 'top-right');
map.addControl(new maplibregl.ScaleControl({ unit: 'imperial' }), 'bottom-right');
let mapReady = false, fitted = false;
map.on('load', () => {
  for (const s of ['dmg', 'act', 'site', 'call', 'draft']) map.addSource(s, { type: 'geojson', data: EMPTY });
  map.addLayer({ id: 'dmg', type: 'circle', source: 'dmg', paint: { 'circle-radius': 6, 'circle-color': ['get', 'color'], 'circle-opacity': 0.8, 'circle-stroke-color': '#04070b', 'circle-stroke-width': 1 } });
  map.addLayer({ id: 'act', type: 'circle', source: 'act', paint: { 'circle-radius': 7, 'circle-color': ['get', 'color'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 1 } });
  map.addLayer({ id: 'site', type: 'circle', source: 'site', paint: { 'circle-radius': 9, 'circle-color': ['get', 'color'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } });
  map.addLayer({ id: 'call', type: 'circle', source: 'call', paint: { 'circle-radius': ['case', ['get', 'sel'], 11, 9], 'circle-color': ['get', 'color'], 'circle-stroke-color': '#04070b', 'circle-stroke-width': 2 } });
  map.addLayer({ id: 'call-n', type: 'symbol', source: 'call', layout: { 'text-field': ['get', 'label'], 'text-size': 10, 'text-font': ['Noto Sans Bold'], 'text-allow-overlap': true }, paint: { 'text-color': '#04070b' } });
  map.addLayer({ id: 'draft', type: 'circle', source: 'draft', paint: { 'circle-radius': 9, 'circle-color': '#fff', 'circle-stroke-color': '#ff3b5c', 'circle-stroke-width': 3 } });
  addBoundaries(map, { before: 'dmg' });
  layerPanel(map, { key: 'ag', groups: [
    { id: 'call', label: 'Animal calls (open)', swatch: '#ff9f1c', layers: ['call', 'call-n'], on: true },
    { id: 'site', label: 'Pet shelters and livestock sites', swatch: '#4cc9f0', layers: ['site'], on: true },
    { id: 'dmg', label: 'Agricultural damage', swatch: '#2ee6a6', layers: ['dmg'], on: true },
    { id: 'act', label: 'Food, disease and resources', swatch: '#c77dff', layers: ['act'], on: true },
    ...BOUNDARY_GROUPS] });
  mapReady = true; drawMap();
});
const pt = (x, props) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [+x.lon, +x.lat] }, properties: { id: x.id, sel: S.open === x.id, ...props } });
const placed = (a) => a.filter(x => x.lat != null && isFinite(x.lat));
function drawMap() {
  if (!mapReady) return;
  const C = placed(calls().filter(callOpen)), X = placed(sites().filter(s => s.status !== 'closed')), D = placed(dmgs()), A = placed(acts().filter(actOpen)), I = intakes();
  map.getSource('call').setData({ type: 'FeatureCollection', features: C.map(c => pt(c, { color: LVC[CALL_KINDS[c.kind]?.level || 2], label: `A${c.n}` })) });
  map.getSource('site').setData({ type: 'FeatureCollection', features: X.map(s => pt(s, { color: siteTight(s, I) ? '#ff9f1c' : s.kind === 'pet' ? '#4cc9f0' : '#d4a373' })) });
  map.getSource('dmg').setData({ type: 'FeatureCollection', features: D.map(d => pt(d, { color: (+d.pct || 0) >= DESIGNATION_PCT ? '#ff9f1c' : '#2ee6a6' })) });
  map.getSource('act').setData({ type: 'FeatureCollection', features: A.map(a => pt(a, { color: diseaseLive(a) ? DISEASE_STATUS[a.dstatus]?.color || '#ff9f1c' : '#c77dff' })) });
  map.getSource('draft').setData(S.draft ? { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [S.draft.lon, S.draft.lat] }, properties: {} }] } : EMPTY);
  const all = [...C, ...X, ...D, ...A];
  if (!fitted && all.length) { fitted = true; const b = new maplibregl.LngLatBounds(); all.forEach(p => b.extend([+p.lon, +p.lat])); map.fitBounds(b, { padding: 80, maxZoom: 13, duration: 0 }); }
  $('#legend').innerHTML = '<span><i style="background:#4cc9f0"></i>Pet shelter</span><span><i style="background:#d4a373"></i>Livestock site</span><span><i style="background:#ff9f1c"></i>Animal call, or a site nearly full</span><span><i style="background:#2ee6a6"></i>Ag damage</span><span><i style="background:#c77dff"></i>Food or resource</span>';
}
function setPlacing(on) { S.place = on; $('#placing').classList.toggle('hidden', !on); map.getCanvas().style.cursor = on ? 'crosshair' : ''; }
map.on('click', (e) => {
  if (S.place) { S.draft = { lat: e.lngLat.lat, lon: e.lngLat.lng }; setPlacing(false); const t = $('#placeTxt'); if (t) t.textContent = `${S.draft.lat.toFixed(5)}, ${S.draft.lon.toFixed(5)}`; drawMap(); return; }
  const f = map.queryRenderedFeatures(e.point, { layers: ['call', 'site', 'dmg', 'act'].filter(l => map.getLayer(l)) })[0];
  if (f) { setTab({ call: 'call', site: 'site', dmg: 'dmg', act: 'food' }[f.layer.id]); S.open = f.properties.id; render(); document.querySelector(`[data-open="${f.properties.id}"]`)?.scrollIntoView({ block: 'center' }); }
});
for (const l of ['call', 'site', 'dmg', 'act']) { map.on('mouseenter', l, () => { if (!S.place) map.getCanvas().style.cursor = 'pointer'; }); map.on('mouseleave', l, () => { if (!S.place) map.getCanvas().style.cursor = ''; }); }
$('#bPlaceCancel').addEventListener('click', () => setPlacing(false));

// ── events ──────────────────────────────────────────────────────────────
function setTab(t) { S.tab = t; $$('[role=tab][data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === t)); $$('.pwtab').forEach(s => s.classList.toggle('hidden', s.id !== `tab-${t}`)); try { localStorage.setItem('emt:agTab', t); } catch { /* none */ } }
$('#inc').addEventListener('change', (e) => { S.inc = e.target.value || null; S.open = null; closeForm(); fitted = false; if (S.inc) store.saveSettings({ lastIncident: S.inc }); const u = new URL(location.href); if (S.inc) u.searchParams.set('incident', S.inc); history.replaceState(null, '', u); render(); });
$('#me').addEventListener('change', (e) => setCurrentUser(e.target.value.trim()));
$('#cFilter').addEventListener('change', renderCalls);
$('#bFromLib').addEventListener('click', fromLibrary);
document.addEventListener('change', (e) => {
  const d = e.target.dataset;
  if (d.sst) { if (!needMe()) { renderSites(); return; } const s = store.get('agsites', d.sst); store.put('agsites', { id: s.id, status: e.target.value }); log(`${s.name}: ${SITE_STATUS[e.target.value].label.toLowerCase()}.`, { agSite: s.id }); render(); return; }
  if (d.head) { if (!needMe()) { renderSites(); return; } const [id, k] = d.head.split(':'), s = store.get('agsites', id), was = int(s.head?.[k]), n = int(e.target.value); store.put('agsites', { id, head: { ...(s.head || {}), [k]: n } }); log(`${s.name}: ${STOCK[k].toLowerCase()} ${was} to ${n}.`, { agSite: id }); later(); return; }
  if (d.out) { if (!needMe() || !e.target.value) { renderSites(); return; } const x = store.get('agintake', d.out), st = e.target.value, s = store.get('agsites', x.siteId); store.put('agintake', { id: x.id, status: st, outAt: now(), outBy: me() }); log(`${s?.name || 'Pet shelter'}: ${x.tag} ${INTAKE_STATUS[st].label.toLowerCase()}.`, { agSite: x.siteId, agIntake: x.id }); render(); return; }
  if (d.who) { if (!needMe()) { renderCalls(); return; } const c = store.get('agcalls', d.who), who = e.target.value.trim(); store.put('agcalls', { id: c.id, assignedTo: who, status: who ? 'assigned' : 'new' }); if (who) log(`Animal call A${c.n}: ${who} on it.`, { agCall: c.id }); later(); return; }
  if (d.dst) { if (!needMe()) { renderActs(); return; } const a = store.get('agactions', d.dst); store.put('agactions', { id: a.id, dstatus: e.target.value }); log(`${a.title || ACTION_KINDS[a.kind].label}: ${DISEASE_STATUS[e.target.value].label.toLowerCase()}.`, { agAction: a.id }); render(); }
});
document.addEventListener('click', (e) => {
  const tb = e.target.closest('[role=tab][data-tab]'); if (tb) return setTab(tb.dataset.tab);
  if (e.target.closest('[data-place]')) { setPlacing(true); return; }
  const add = e.target.closest('[data-add]')?.dataset.add;
  if (add) return add === 'pet' || add === 'stock' ? openForm('site', null, add === 'pet' ? 'pet' : 'livestock') : openForm(add);
  if (e.target.closest('[data-save]')) return saveForm();
  if (e.target.closest('[data-cancel]')) return closeForm();
  const csv = e.target.closest('[data-csv]')?.dataset.csv; if (csv) return exportCsv(csv);
  const it = e.target.closest('[data-intake]')?.dataset.intake; if (it) { if (!needMe()) return; return openForm('intake', null, it); }
  const cr = e.target.closest('[data-cres]')?.dataset.cres; if (cr) { if (!needMe()) return; return openForm('cres', null, cr); }
  if (e.target.closest('select, input, a, table')) return;
  const card = e.target.closest('[data-open]');
  if (card && !e.target.closest('.cd') && !e.target.closest('.btns')) { S.open = S.open === card.dataset.open ? null : card.dataset.open; render(); return; }
  const id = S.open; if (!id) return;
  const ed = e.target.dataset.edit; if (ed) return openForm(ed, store.get(COL[ed], id));
  if (e.target.closest('[data-ccancel]')) { if (!needMe()) return; const c = store.get('agcalls', id); store.put('agcalls', { id, status: 'cancelled', resolvedAt: now() }); log(`Animal call A${c.n} cancelled.`, { agCall: id }); render(); return; }
  if (e.target.closest('[data-aclose]')) { if (!needMe()) return; const a = store.get('agactions', id); store.put('agactions', { id, closedAt: now() }); log(`Closed: ${a.title || ACTION_KINDS[a.kind].label}.`, { agAction: id }); render(); return; }
  if (e.target.closest('[data-ddel]')) { if (!needMe()) return; const d = store.get('agdamage', id); if (confirm('Remove this damage report? It stays on the log.')) { store.put('agdamage', { id, deletedAt: now() }); log(`Ag damage report removed: ${DAMAGE_KINDS[d.kind].label.toLowerCase()}${d.crop ? ` (${d.crop})` : ''}.`, { agDamage: id }); render(); } }
});
function exportCsv(kind) {
  if (!needInc()) return;
  let rows, name;
  if (kind === 'site') { name = 'animal_shelters'; rows = [['Site', 'Kind', 'Next to', 'Status', 'Capacity', 'In care', ...Object.values(PETS).map(x => `Pets: ${x}`), ...Object.values(STOCK).map(x => `Livestock: ${x}`), 'Reclaimed', 'Address', 'Lat', 'Lon', 'Exercise']]; const I = intakes(); for (const s of sites()) { const p = petCounts(s.id, I), c = stockCounts(s), pet = s.kind === 'pet'; rows.push([s.name, SITE_KINDS[s.kind], s.colocated || '', SITE_STATUS[s.status].label, s.capacity || '', fill(s, I).n, ...Object.keys(PETS).map(k => pet ? p.by[k] : ''), ...Object.keys(STOCK).map(k => pet ? '' : c.by[k]), pet ? p.reclaimed : '', s.addr || '', s.lat ?? '', s.lon ?? '', s.exercise ? 'yes' : '']); }
    rows.push([]); rows.push(['Tag', 'Site', 'Species', 'Description', 'Came in', 'In', 'Status', 'Out']); for (const x of I) rows.push([x.tag, store.get('agsites', x.siteId)?.name || '', PETS[x.species], x.desc, INTAKE_SRC[x.src], x.at, INTAKE_STATUS[x.status].label, x.outAt || '']); }
  if (kind === 'call') { name = 'animal_calls'; rows = [['No.', 'Kind', 'Location', 'Lat', 'Lon', 'How many', 'Species', 'Status', 'Who', 'Received', 'Resolved', 'Outcome', 'Notes', 'Exercise']]; for (const c of calls().sort((a, b) => a.n - b.n)) rows.push([c.n, CALL_KINDS[c.kind]?.label, c.location, c.lat ?? '', c.lon ?? '', c.head ?? '', c.species, CALL_STATUS[c.status].label, c.assignedTo, c.at || c.createdAt, c.resolvedAt || '', c.outcome || '', c.note, c.exercise ? 'yes' : '']); }
  if (kind === 'dmg') { name = 'ag_damage'; rows = [['Kind', 'Crop or species', 'Amount', 'Unit', 'Loss (%)', 'Estimate ($)', 'Cause', 'Producer or area', 'Location', 'Lat', 'Lon', 'From', 'Reported', 'Notes', 'Exercise']]; for (const d of dmgs()) rows.push([DAMAGE_KINDS[d.kind]?.label, d.crop, d.qty ?? '', DAMAGE_KINDS[d.kind]?.unit, d.pct ?? '', d.dollars ?? '', d.cause, d.who, d.location, d.lat ?? '', d.lon ?? '', d.source, d.createdAt, d.note, d.exercise ? 'yes' : '']); }
  if (kind === 'act') { name = 'food_disease_resources'; rows = [['Kind', 'Title', 'Where', 'Disease status', 'Premises', 'Affected', 'Households served', 'Hours', 'Lead agency', 'Added', 'Closed', 'Notes', 'Exercise']]; for (const a of acts()) rows.push([ACTION_KINDS[a.kind]?.label, a.title, a.where, DISEASE_STATUS[a.dstatus]?.label || '', a.premises ?? '', a.affected, a.served ?? '', a.hours, a.agency, a.createdAt, a.closedAt || '', a.note, a.exercise ? 'yes' : '']); }
  download(`${fileBase()}_${name}.csv`, rows.map(r => r.map(q).join(',')).join('\r\n'), 'text/csv');
}
$('#bStatus').addEventListener('click', () => {
  const box = $('#statusBox'); if (!box.classList.contains('hidden')) { box.classList.add('hidden'); return; }
  const txt = statusText({ incident: inc(), sites: sites(), intakes: intakes(), calls: calls(), damage: dmgs(), actions: acts() });
  box.innerHTML = `<h3>Agriculture and natural resources status</h3><textarea id="stTxt" rows="${Math.min(16, txt.split('\n').length + 1)}">${esc(txt)}</textarea><div class="btns"><button class="small" id="stCopy">Copy</button><button class="small primary-soft" id="stLog">Put on the log</button><button class="small ghost" id="stClose">Close</button></div>`;
  box.classList.remove('hidden');
});
$('#statusBox').addEventListener('click', async (e) => {
  if (e.target.id === 'stClose') $('#statusBox').classList.add('hidden');
  if (e.target.id === 'stCopy') { try { await navigator.clipboard.writeText($('#stTxt').value); toast('Copied.'); } catch { $('#stTxt').select(); toast('Select all and copy.', true); } }
  if (e.target.id === 'stLog') { if (!needMe()) return; store.put('log', { incidentId: S.inc, kind: 'report', text: $('#stTxt').value, at: now(), from: me(), fromPosition: positionOf(me(), S.inc) || '', esf: 11, exercise: isEx() }); toast('Agriculture and natural resources status is on the log.'); $('#statusBox').classList.add('hidden'); }
});
// Renders after a store change wait a tick, so a field being typed in is never removed while it loses focus.
let pend = null;
const later = () => { if (pend) return; pend = setTimeout(() => { pend = null; if (!S.form) render(); }, 0); };
attachAddFacility(map, { defaultCat: 'shelter' });
onFacilities(() => later());
autoSync();
for (const c of ['agsites', 'agintake', 'agcalls', 'agdamage', 'agactions', 'incidents']) store.on(c, () => { if (c === 'incidents') renderIncidents(); later(); });

// ── start ───────────────────────────────────────────────────────────────
S.inc = new URLSearchParams(location.search).get('incident') || null;
try { const t = localStorage.getItem('emt:agTab'); if (['site', 'call', 'dmg', 'food'].includes(t)) setTab(t); } catch { /* none */ }
renderIncidents(); render();
