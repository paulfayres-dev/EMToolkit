// Firefighting (ESF 4): fire departments and unit status, mutual aid in and
// out, burn ban and fire danger with the live fire weather outlook, and water
// supply, on one map. Changes go on the incident log.
/* global maplibregl */
import * as store from './store.js';
import { esc } from './store.js';
import { mountShell } from './shell.js';
import { currentUser, setCurrentUser, directory, positionOf } from './messaging.js';
import { buildStyle } from './mapview.js';
import { when } from './when.js';
import { addBoundaries, BOUNDARY_GROUPS, layerPanel } from './maplayers.js';
import { addBurnBans, burnBanGroup, banPopup, BAN_COLOR } from './bbanlayer.js';
import { activeBan, county as banCounty } from './burnban.js';
import * as H from './hazfeeds.js';
import { currentSpec, resolve, inArea } from './watcharea.js';
import {
  DEPT_KINDS, UNIT_TYPES, UNIT_GROUPS, UNIT_STATUS, countsFor, unitsWithStatus, tally,
  MA_SYSTEMS, MA_KINDS, MA_STEPS, maOpen, maNext, maHours, DANGER, kbdiBand, banState, banExpiry,
  WATER_KINDS, waterOpen, statusText,
} from './firelib.js';

mountShell({ module: 'fire' });
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const S = { inc: null, tab: 'dept', form: null, edit: null, open: null, place: null, draft: null, fireWx: null, wxAt: null, wxErr: '' };
function toast(msg, err, ms = 4500) { const t = $('#toast'); t.innerHTML = msg; t.classList.toggle('err', !!err); t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), ms); }
const me = () => currentUser();
const needMe = () => { if (me()) return true; toast('Type your name in "You are" first, so the entry is credited to you.', true); $('#me').focus(); return false; };
const incs = () => store.list('incidents').sort((a, b) => (a.status === 'closed') - (b.status === 'closed') || b.updatedAt.localeCompare(a.updatedAt));
const inc = () => S.inc && store.get('incidents', S.inc);
const isEx = () => !!inc()?.exercise;
const now = () => new Date().toISOString();
const today = () => new Date().toISOString().slice(0, 10);
const uid = () => (crypto.randomUUID?.() || `u${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`);
function download(name, text, type) { const u = URL.createObjectURL(new Blob([text], { type })); const l = document.createElement('a'); l.href = u; l.download = name; l.click(); setTimeout(() => URL.revokeObjectURL(u), 2000); }
const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
const fileBase = () => (inc()?.name || 'firefighting').replace(/[^\w-]+/g, '_');
const EMPTY = { type: 'FeatureCollection', features: [] };
/** Incident log entry (on the picked incident; with none, on the activity log only). */
function log(text, extra = {}) { store.put('log', { incidentId: S.inc || null, kind: 'action', text, at: now(), from: me() || '', fromPosition: positionOf(me(), S.inc) || '', auto: true, esf: 4, exercise: isEx(), ...extra }); }

// ── data ────────────────────────────────────────────────────────────────
const depts = () => store.list('firedepts').sort((a, b) => a.name.localeCompare(b.name));
const units = () => unitsWithStatus(depts(), store.list('firestatus'), store.list('incidents'), S.inc);
const mutual = () => S.inc ? store.list('firemutual', m => m.incidentId === S.inc).sort((a, b) => a.n - b.n) : [];
const waters = () => store.list('firewater').filter(w => countsFor(w, store.list('incidents'), S.inc));
const ban = () => store.settings().burnBan || null;
const danger = () => store.settings().fireDanger || {};

// ── render ──────────────────────────────────────────────────────────────
function renderIncidents() {
  const list = incs();
  $('#inc').innerHTML = `<option value="">No incident (day-to-day status)</option>` + list.map(i => `<option value="${i.id}"${i.id === S.inc ? ' selected' : ''}>${esc(i.name || 'Untitled incident')}${i.exercise ? ' (exercise)' : ''}${i.status === 'closed' ? ' (closed)' : ''}</option>`).join('');
  if (S.inc && !list.some(i => i.id === S.inc)) S.inc = null;
  $('#inc').value = S.inc || '';
  $('#me').value = me() || '';
  $('#dirNames').innerHTML = directory().names.map(n => `<option>${esc(n)}</option>`).join('');
}
function render() {
  $('#exNote').innerHTML = isEx() ? '<p class="ffex"><b>EXERCISE.</b> Status set here shows only in this exercise; real status is untouched. Real units out of service still show.</p>' : '';
  renderDepts(); renderMA(); renderDanger(); renderWater(); drawMap();
}
const pill = (c, label) => `<span class="ast" style="border-color:${c};color:${c}">${esc(label)}</span>`;
function renderDepts() {
  const U = units(), t = tally(U), f = $('#uFilter').value;
  $('#tnDept').textContent = U.length ? `(${t.by.available}/${U.length})` : '';
  $('#uTally').innerHTML = Object.entries(UNIT_STATUS).map(([k, v]) => `<span class="t${k === 'oos' && t.by.oos ? ' hot' : ''}" style="--c:${v.color}"><b>${t.by[k]}</b> ${esc(v.label.toLowerCase())}</span>`).join('')
    + (t.water ? `<span class="t" style="--c:#2e86de"><b>${t.water.toLocaleString('en-US')}</b> gal tender water</span>` : '');
  $('#gaps').innerHTML = t.gaps.length ? `<p class="ffgap"><b>No units available:</b> ${esc(t.gaps.map(d => d.name).join(', '))}. Cover with mutual aid or move-ups.</p>` : '';
  const D = depts();
  $('#depts').innerHTML = D.map(d => deptCard(d, U.filter(u => u.dept.id === d.id && (!f || u.status === f)))).join('')
    || '<p class="hint">No departments yet. Add each fire department or ESD in the county once, with its units. The roster stays from incident to incident.</p>';
}
function deptCard(d, us) {
  const on = S.open === d.id, all = units().filter(u => u.dept.id === d.id), avail = all.filter(u => u.status === 'available').length;
  const c = !all.length ? '#6b7a8c' : avail ? '#2ee6a6' : '#ff3b5c';
  return `<div class="ccard${on ? ' on' : ''}" style="--c:${c}" data-open="${d.id}">
    <div class="ch"><span class="an">${esc((d.short || d.name).slice(0, 4))}</span><div class="am"><b>${esc(d.name)}</b><span>${esc(DEPT_KINDS[d.kind] || '')}${d.esd ? ` · ${esc(d.esd)}` : ''}${d.radio ? ` · ${esc(d.radio)}` : ''}</span></div>${pill(c, `${avail} of ${all.length} available`)}</div>
    <div class="ffunits">${us.map(unitRow).join('') || (all.length ? '<p class="meta">None with that status.</p>' : '<p class="meta">No units yet. Edit the department to add them.</p>')}</div>
    ${on ? `<div class="cd">${d.chief || d.phone ? `<p class="meta">${esc(d.chief || '')}${d.phone ? ` · <a href="tel:${esc(d.phone)}">${esc(d.phone)}</a>` : ''}</p>` : ''}${d.addr ? `<p class="meta">${esc(d.addr)}</p>` : ''}${d.note ? `<p class="meta">${esc(d.note)}</p>` : ''}
      <div class="btns"><button class="small" data-edit="dept">Edit department and units</button></div></div>` : ''}</div>`;
}
function unitRow(u) {
  const st = UNIT_STATUS[u.status], ty = UNIT_TYPES[u.type] || UNIT_TYPES.other;
  const since = u.at ? ` since ${when(u.at)}` : '', why = u.rec?.reason ? ` · ${u.rec.reason}` : '', ex = u.rec?.exercise ? ' <span class="ex">EX</span>' : '';
  return `<div class="ffunit" style="--c:${st.color}"><span class="ffun"><b>${esc(u.name)}</b>${ex}<span>${esc(ty.short)}${UNIT_TYPES[u.type]?.water && u.gallons ? ` · ${(+u.gallons).toLocaleString('en-US')} gal` : ''}${u.crew ? ` · crew ${esc(u.crew)}` : ''}</span></span>
    <span class="ffus faint">${esc(since + why)}</span>
    <select data-ust="${u.id}" data-dept="${u.dept.id}" aria-label="Status of ${esc(u.name)}">${Object.entries(UNIT_STATUS).map(([k, v]) => `<option value="${k}"${k === u.status ? ' selected' : ''}>${esc(v.label)}</option>`).join('')}</select></div>`;
}
function renderMA() {
  const M = mutual(), open = M.filter(maOpen);
  $('#tnMa').textContent = open.length ? `(${open.length})` : '';
  if (!S.inc) { $('#mas').innerHTML = '<p class="hint">Pick an incident to log mutual aid for it. Requests are kept with the incident for reimbursement.</p>'; return; }
  $('#mas').innerHTML = M.map(maCard).join('') || '<p class="hint">No mutual aid yet. Log every request, in or out, as it is made.</p>';
}
function maCard(m) {
  const on = S.open === m.id, st = MA_STEPS[m.status], nx = maNext(m), t = m.times || {}, hrs = maHours(m);
  const ours = (m.unitIds || []).map(id => units().find(u => u.id === id)?.name).filter(Boolean);
  return `<div class="ccard${on ? ' on' : ''}${maOpen(m) ? '' : ' re'}" style="--c:${st.color}" data-open="${m.id}">
    <div class="ch"><span class="an">${m.direction === 'in' ? 'IN' : 'OUT'}</span><div class="am"><b>${esc(m.resource)}</b><span>${m.direction === 'in' ? 'From' : 'To'} ${esc(m.agency || '?')} · ${esc(MA_SYSTEMS[m.system]?.label || '')}${m.reqNo ? ` · ${esc(m.reqNo)}` : ''}</span></div>${pill(st.color, st.label)}</div>
    ${on ? `<div class="cd"><p class="meta">${esc(MA_KINDS[m.kind] || '')}${m.count > 1 ? `, ${m.count} resources` : ''}${ours.length ? ` · our units: ${esc(ours.join(', '))}` : ''}${m.contact ? ` · contact ${esc(m.contact)}` : ''}</p>
      ${m.note ? `<p class="meta">${esc(m.note)}</p>` : ''}
      <ol class="ffsteps">${Object.entries(MA_STEPS).filter(([k]) => t[k]).map(([k, v]) => `<li><b>${esc(v.label)}</b> ${esc(when(t[k]))}</li>`).join('')}</ol>
      ${hrs ? `<p class="meta">${hrs.toFixed(1)} hours committed${maOpen(m) ? ' so far' : ''} (en route to home), for the reimbursement record.</p>` : ''}
      <div class="btns">${nx ? `<button class="small primary-soft" data-mstep="${nx}">Mark ${esc(MA_STEPS[nx].label.toLowerCase())}</button>` : ''}${maOpen(m) ? '<button class="small ghost" data-mstep="cancelled">Cancel request</button>' : ''}<button class="small" data-edit="ma">Edit</button></div></div>` : ''}</div>`;
}
function renderDanger() {
  const b = ban(), bs = banState(b), d = danger(), kb = kbdiBand(d.kbdi);
  $('#tnDanger').textContent = bs.active ? '(burn ban)' : '';
  $('#ban').innerHTML = `<div class="ffban${bs.active ? ' on' : ''}${bs.expired ? ' exp' : ''}"><div><b>${bs.active ? 'Burn ban in effect' : bs.expired ? 'Burn ban order has expired' : 'No burn ban'}</b>
      <span>${bs.active ? `Ordered ${esc(b.ordered || '?')}${b.by ? ` by ${esc(b.by)}` : ''}${bs.expires ? `, ends ${esc(bs.expires)}${bs.daysLeft != null ? ` (${bs.daysLeft} day${bs.daysLeft === 1 ? '' : 's'} left)` : ''}` : ''}` : bs.expired ? `It ended ${esc(bs.expires)}. Renew it with a new order, or record it lifted.` : 'Record the order when the County Judge or Commissioners Court issues one.'}</span>
      ${b?.note && (bs.active || bs.expired) ? `<span class="faint">${esc(b.note)}</span>` : ''}</div>
      <button class="small${bs.active ? '' : ' primary'}" data-add="ban">${bs.active ? 'Change or lift' : bs.expired ? 'Renew or lift' : 'Record a burn ban'}</button></div>
    <p class="meta">Texas Local Government Code §352.081 lets the Commissioners Court prohibit or restrict outdoor burning when drought conditions exist (a KBDI of 575 or more, or as Texas A&amp;M Forest Service determines). An order runs up to 90 days. The burn ban here is real-world status: it is the same in every incident and every exercise.</p>`;
  $('#danger').innerHTML = `<div class="row three ffdg">
      <label>Fire danger rating<select data-dg="rating"><option value="">Not rated</option>${Object.entries(DANGER).map(([k, v]) => `<option value="${k}"${k === d.rating ? ' selected' : ''}>${esc(v.label)}</option>`).join('')}</select></label>
      <label>KBDI (county average)<input data-dg="kbdi" type="number" min="0" max="800" step="1" value="${esc(d.kbdi ?? '')}" placeholder="0 to 800"></label>
      <label>As of<input data-dg="date" type="date" value="${esc(d.date || '')}"></label></div>
    ${d.rating || kb ? `<p class="ffdgout">${d.rating ? pill(DANGER[d.rating].color, `Fire danger: ${DANGER[d.rating].label}`) : ''} ${kb ? pill(kb.color, `KBDI ${d.kbdi}: ${kb.label}`) : ''}${d.by ? ` <span class="faint">set by ${esc(d.by)}</span>` : ''}</p>` : ''}
    <p class="meta">Read today's fire danger and KBDI from <a href="https://tfsweb.tamu.edu/" target="_blank" rel="noopener">Texas A&amp;M Forest Service</a> (its fire danger and drought index maps). This toolkit does not download them, so type what you read and the date.</p>`;
  renderFireWx();
}
function renderFireWx() {
  const w = S.fireWx;
  $('#wxUpd').textContent = S.wxAt ? `Checked ${new Date(S.wxAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}` : '';
  if (S.wxErr) { $('#firewx').innerHTML = `<p class="hint">${esc(S.wxErr)}</p>`; return; }
  if (!w) { $('#firewx').innerHTML = '<p class="hint">Loading the SPC fire weather outlook and NWS alerts…</p>'; return; }
  $('#firewx').innerHTML = `<p>${pill(w.color || '#2ee6a6', w.term || 'None')} ${esc(w.summary || '')}</p>
    ${w.alerts?.length ? `<ul class="hzlines">${w.alerts.map(a => `<li>${esc(a.text)}</li>`).join('')}</ul>` : ''}
    <ul class="hzlines">${(w.lines || []).map(l => `<li>${esc(l)}</li>`).join('')}</ul>
    <p class="meta">For ${esc(w.area)}. Fire behavior, spread and the perimeter are in <a href="wildfire.html">Wildland Fire</a>; the whole picture is on <a href="hazards.html">Hazard Awareness</a>.</p>`;
}
function renderWater() {
  const W = waters(), f = $('#wFilter').value, probs = W.filter(w => waterOpen(w) && WATER_KINDS[w.kind]?.problem);
  $('#tnWater').textContent = probs.length ? `(${probs.length})` : '';
  const t = tally(units());
  $('#wTally').innerHTML = Object.entries(WATER_KINDS).map(([k, v]) => { const n = W.filter(w => waterOpen(w) && w.kind === k).length; return n ? `<span class="t${v.problem ? ' hot' : ''}" style="--c:${v.color}"><b>${n}</b> ${esc(v.label.split(' (')[0].toLowerCase())}</span>` : ''; }).join('')
    + `<span class="t" style="--c:#2e86de"><b>${t.water.toLocaleString('en-US')}</b> gal tender water available (${t.groups.tender.available} of ${t.groups.tender.total} tenders)</span>`;
  const L = W.filter(w => f === 'all' || (waterOpen(w) && (f !== 'problem' || WATER_KINDS[w.kind]?.problem))).sort((a, b) => !!a.resolved - !!b.resolved || !!WATER_KINDS[b.kind]?.problem - !!WATER_KINDS[a.kind]?.problem || (b.createdAt || '').localeCompare(a.createdAt || ''));
  $('#waters').innerHTML = L.map(waterCard).join('') || `<p class="hint">${W.length ? 'Nothing to show with that filter.' : 'No water supply locations yet. Add hydrants out of service and low pressure areas as they are reported, and fill and drafting sites for tenders.'}</p>`;
}
function waterCard(w) {
  const on = S.open === w.id, k = WATER_KINDS[w.kind] || WATER_KINDS.fill;
  return `<div class="ccard${on ? ' on' : ''}${w.resolved ? ' re' : ''}" style="--c:${k.color}" data-open="${w.id}">
    <div class="ch"><div class="am"><b>${esc(w.name || 'Unnamed location')}</b><span>${esc(k.label)}${w.gpm ? ` · ${esc(w.gpm)} gpm` : ''}${w.gallons ? ` · ${(+w.gallons).toLocaleString('en-US')} gal` : ''}${w.lat == null ? ' · not on map' : ''}</span></div>${w.exercise ? '<span class="ex">EX</span>' : ''}${pill(w.resolved ? '#6b7a8c' : k.color, w.resolved ? (k.problem ? 'Back in service' : 'Closed') : k.problem ? 'Out' : 'Open')}</div>
    ${on ? `<div class="cd">${w.addr ? `<p class="meta">${esc(w.addr)}</p>` : ''}${w.note ? `<p class="meta">${esc(w.note)}</p>` : ''}<p class="meta">Reported ${esc(when(w.createdAt))}${w.by ? ` by ${esc(w.by)}` : ''}${w.resolvedAt ? ` · resolved ${esc(when(w.resolvedAt))}` : ''}</p>
      <div class="btns"><button class="small" data-wres="${w.resolved ? 'reopen' : 'resolve'}">${w.resolved ? 'Reopen' : k.problem ? 'Back in service' : 'Close'}</button><button class="small" data-edit="water">Edit</button></div></div>` : ''}</div>`;
}

// ── fire weather (SPC fire weather outlook, NWS fire alerts) ────────────
async function loadFireWx() {
  const spec = currentSpec();
  if (!spec) { S.wxErr = 'Set the agency watch area in Settings to see the fire weather outlook here.'; renderFireWx(); return; }
  if (spec.kind === 'device') { S.wxErr = 'Your watch area is "my location". See fire weather on Hazard Awareness, or pick a county in Settings.'; renderFireWx(); return; }
  try {
    const area = await resolve(spec);
    const [fire1, fire2, alerts] = await Promise.all([H.spcFire(1).catch(() => null), H.spcFire(2).catch(() => null), H.alertsIn([area.st])]);
    const D = { fire1, fire2, alertsHere: alerts.filter(a => H.real(a) && inArea(a, area)) };
    const A = { lat: area.lat, lon: area.lon, radius: area.radius, geom: area.geom, label: area.label, sites: area.sites || null };
    S.fireWx = { ...H.assessFire(D, A), area: area.label }; S.wxErr = ''; S.wxAt = now();
  } catch (err) { S.wxErr = `Fire weather did not load: ${err.message}`; }
  renderFireWx(); drawMap();
}

// ── forms ───────────────────────────────────────────────────────────────
function placeBtn(r) { const has = S.draft || (r.lat != null ? { lat: r.lat, lon: r.lon } : null); return `<div class="pwplace"><button type="button" class="small" data-place>${has ? 'Move on map' : 'Place on map'}</button><span class="meta" id="placeTxt">${has ? `${(+has.lat).toFixed(5)}, ${(+has.lon).toFixed(5)}` : 'Not placed yet'}</span></div>`; }
const unitEditRow = (u = {}) => `<div class="ffue" data-uid="${esc(u.id || uid())}"><input data-uf="name" value="${esc(u.name || '')}" placeholder="Engine 1"><select data-uf="type">${Object.entries(UNIT_TYPES).map(([k, v]) => `<option value="${k}"${k === (u.type || 'e1') ? ' selected' : ''}>${esc(v.label)}</option>`).join('')}</select><input data-uf="gallons" type="number" min="0" step="50" value="${esc(u.gallons || '')}" placeholder="Tank gal"><input data-uf="crew" type="number" min="0" step="1" value="${esc(u.crew || '')}" placeholder="Crew"><button type="button" class="small ghost" data-urm title="Remove this unit">✕</button></div>`;
function openForm(kind, rec = null) {
  closeForm(); S.form = kind; S.edit = rec?.id || null; S.draft = null;
  const f = $(`#f-${kind}`); f.classList.remove('hidden');
  const r = rec || {}, v = (k) => esc(r[k] ?? '');
  if (kind === 'dept') {
    f.innerHTML = `<h3>${rec ? `Edit ${esc(r.name)}` : 'New department'}</h3>
      <div class="row"><label>Name<input id="d_name" value="${v('name')}" placeholder="Crandall Fire Department" autocomplete="off"></label><label>Short name<input id="d_short" value="${v('short')}" placeholder="CFD" maxlength="6"></label></div>
      <div class="row"><label>Kind<select id="d_kind">${Object.entries(DEPT_KINDS).map(([k, x]) => `<option value="${k}"${k === (r.kind || 'volunteer') ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select></label><label>ESD or city<input id="d_esd" value="${v('esd')}" placeholder="Kaufman County ESD 6"></label></div>
      <div class="row three"><label>Chief or contact<input id="d_chief" value="${v('chief')}"></label><label>Phone<input id="d_phone" type="tel" value="${v('phone')}"></label><label>Radio channel<input id="d_radio" value="${v('radio')}" placeholder="Fire Dispatch 1"></label></div>
      <label>Main station address<input id="d_addr" value="${v('addr')}"></label>
      ${placeBtn(r)}
      <div class="flbl">Units</div><div id="d_units">${(r.units || []).map(unitEditRow).join('') || unitEditRow()}</div>
      <button type="button" class="small" data-uadd>+ Unit</button>
      <label>Notes<input id="d_note" value="${v('note')}" placeholder="Volunteer turnout slower on weekdays; tender at Station 2"></label>
      <div class="btns"><button class="primary" data-save>${rec ? 'Save' : 'Add department'}</button><button class="ghost" data-cancel>Cancel</button>${rec ? '<button class="ghost danger" data-del>Remove department</button>' : ''}</div>`;
  } else if (kind === 'ma') {
    if (!S.inc) { closeForm(); return toast('Pick an incident first: mutual aid is kept with its incident.', true); }
    const avail = units().filter(u => u.status === 'available' || (r.unitIds || []).includes(u.id));
    f.innerHTML = `<h3>${rec ? 'Edit mutual aid' : 'Mutual aid request'}</h3>
      <div class="btns ffdir"><label class="chk"><input type="radio" name="m_dir" value="in"${(r.direction || 'in') === 'in' ? ' checked' : ''}> Coming in (we asked)</label><label class="chk"><input type="radio" name="m_dir" value="out"${r.direction === 'out' ? ' checked' : ''}> Going out (they asked)</label></div>
      <div class="row"><label>System<select id="m_sys">${Object.entries(MA_SYSTEMS).map(([k, x]) => `<option value="${k}"${k === (r.system || 'local') ? ' selected' : ''}>${esc(x.label)}</option>`).join('')}</select></label><label>Kind<select id="m_kind">${Object.entries(MA_KINDS).map(([k, x]) => `<option value="${k}"${k === (r.kind || 'single') ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select></label></div>
      <p class="meta" id="m_means">${esc(MA_SYSTEMS[r.system || 'local'].means)}</p>
      <div class="row"><label>Resource<input id="m_res" value="${v('resource')}" placeholder="Strike team, Type 6 engines; 2 water tenders" autocomplete="off"></label><label>How many<input id="m_count" type="number" min="1" step="1" value="${esc(r.count || 1)}"></label></div>
      <div class="row"><label id="m_agL">${(r.direction || 'in') === 'in' ? 'From (agency)' : 'To (agency)'}<input id="m_ag" value="${v('agency')}" placeholder="Forney FD, Texas A&M Forest Service"></label><label>Request or mission no.<input id="m_no" value="${v('reqNo')}" placeholder="STAR or TIFMAS number"></label></div>
      <label>Contact<input id="m_contact" value="${v('contact')}" placeholder="Name, phone or radio"></label>
      <div id="m_ours" class="${(r.direction || 'in') === 'out' ? '' : 'hidden'}"><div class="flbl">Our units going</div><div class="needs">${avail.map(u => `<label class="chk"><input type="checkbox" data-mu="${u.id}"${(r.unitIds || []).includes(u.id) ? ' checked' : ''}> ${esc(u.name)} <span class="faint">(${esc(u.dept.short || u.dept.name)})</span></label>`).join('') || '<span class="meta">No units available.</span>'}</div><p class="meta">They show as Mutual aid out from en route until home.</p></div>
      <label>Notes<input id="m_note" value="${v('note')}" placeholder="Report to staging at the county barn; self-sufficient 24 h"></label>
      <div class="btns"><button class="primary" data-save>${rec ? 'Save' : 'Log request'}</button><button class="ghost" data-cancel>Cancel</button></div>`;
  } else if (kind === 'ban') {
    const b = ban() || {}, bs = banState(b);
    f.innerHTML = `<h3>Burn ban</h3>
      <div class="row three"><label>Order date<input id="b_ord" type="date" value="${esc(bs.active ? b.ordered || today() : today())}"></label><label>Ends<input id="b_exp" type="date" value="${esc(bs.active ? b.expires || banExpiry(b.ordered || today()) : banExpiry(today()))}"></label><label>Ordered by<input id="b_by" value="${esc(bs.active ? b.by || '' : 'Commissioners Court')}"></label></div>
      <label>Order number and restrictions<input id="b_note" value="${esc(bs.active ? b.note || '' : '')}" placeholder="Order 2026-41; welding allowed with a spotter and water"></label>
      <div class="btns"><button class="primary" data-save>${bs.active ? 'Save order' : 'Record burn ban'}</button>${bs.active || bs.expired ? '<button class="ghost danger" data-lift>Burn ban lifted</button>' : ''}<button class="ghost" data-cancel>Cancel</button></div>`;
  } else if (kind === 'water') {
    f.innerHTML = `<h3>${rec ? 'Edit location' : 'Water supply location'}</h3>
      <label>Kind<select id="w_kind">${Object.entries(WATER_KINDS).map(([k, x]) => `<option value="${k}"${k === (r.kind || 'hydrant') ? ' selected' : ''}>${esc(x.label)}</option>`).join('')}</select></label>
      <div class="row"><label>Name or hydrant no.<input id="w_name" value="${v('name')}" placeholder="Hydrant 2214, Smith stock pond" autocomplete="off"></label><label>Address or directions<input id="w_addr" value="${v('addr')}"></label></div>
      <div class="row"><label>Flow (gpm)<input id="w_gpm" type="number" min="0" step="50" value="${v('gpm')}"></label><label>Gallons available<input id="w_gal" type="number" min="0" step="500" value="${v('gallons')}" placeholder="Tank or pond, if known"></label></div>
      <label>Notes<input id="w_note" value="${v('note')}" placeholder="Water utility notified, ticket 5531; all-weather access"></label>
      ${placeBtn(r)}
      <div class="btns"><button class="primary" data-save>${rec ? 'Save' : 'Add'}</button><button class="ghost" data-cancel>Cancel</button></div>`;
  }
  f.querySelector('input:not([type=radio])')?.focus();
}
function closeForm() { for (const k of ['dept', 'ma', 'ban', 'water']) { $(`#f-${k}`).classList.add('hidden'); $(`#f-${k}`).innerHTML = ''; } S.form = null; S.edit = null; S.draft = null; setPlacing(false); drawMap(); }
function saveForm() {
  if (!needMe()) return;
  const val = (id) => $(`#${id}`).value.trim(), pos = S.draft ? { lat: S.draft.lat, lon: S.draft.lon } : {};
  if (S.form === 'dept') {
    const us = $$('#d_units .ffue').map(row => ({ id: row.dataset.uid, name: row.querySelector('[data-uf=name]').value.trim(), type: row.querySelector('[data-uf=type]').value, gallons: Math.max(0, +row.querySelector('[data-uf=gallons]').value || 0), crew: Math.max(0, +row.querySelector('[data-uf=crew]').value || 0) })).filter(u => u.name);
    const rec = { name: val('d_name'), short: val('d_short'), kind: val('d_kind'), esd: val('d_esd'), chief: val('d_chief'), phone: val('d_phone'), radio: val('d_radio'), addr: val('d_addr'), note: val('d_note'), units: us, ...pos };
    if (!rec.name) return toast('Name the department.', true);
    if (S.edit) store.put('firedepts', { id: S.edit, ...rec });
    else { const d = store.put('firedepts', { lat: null, lon: null, ...rec }); S.open = d.id; }
  } else if (S.form === 'ma') {
    const direction = $('[name=m_dir]:checked').value;
    const rec = { direction, system: val('m_sys'), kind: val('m_kind'), resource: val('m_res'), count: Math.max(1, +val('m_count') || 1), agency: val('m_ag'), reqNo: val('m_no'), contact: val('m_contact'), note: val('m_note'), unitIds: direction === 'out' ? $$('[data-mu]:checked').map(c => c.dataset.mu) : [] };
    if (!rec.resource) return toast('Say what resource is requested.', true);
    if (S.edit) store.put('firemutual', { id: S.edit, ...rec });
    else {
      const n = store.list('firemutual', m => m.incidentId === S.inc).length + 1;
      const m = store.put('firemutual', { incidentId: S.inc, n, status: 'requested', times: { requested: now() }, by: me(), exercise: isEx(), ...rec }); S.open = m.id;
      log(`Mutual aid ${direction === 'in' ? 'requested' : 'request received'}: ${m.resource}${m.count > 1 ? ` (${m.count})` : ''} ${direction === 'in' ? 'from' : 'for'} ${m.agency || 'outside agency'} (${MA_SYSTEMS[m.system].label}${m.reqNo ? `, ${m.reqNo}` : ''}).`, { mutualId: m.id });
    }
  } else if (S.form === 'ban') {
    const b = { active: true, ordered: val('b_ord'), expires: val('b_exp'), by: val('b_by'), note: val('b_note'), setBy: me(), setAt: now() };
    if (!b.ordered) return toast('Give the date of the order.', true);
    const was = banState(ban()).active;
    store.saveSettings({ burnBan: b });
    store.put('log', { incidentId: null, kind: 'action', text: `Burn ban ${was ? 'order updated' : 'in effect'}: ordered ${b.ordered}${b.by ? ` by ${b.by}` : ''}${b.expires ? `, ends ${b.expires}` : ''}${b.note ? ` (${b.note})` : ''}.`, at: now(), from: me(), fromPosition: positionOf(me(), null) || '', auto: true, esf: 4, exercise: false });
  } else if (S.form === 'water') {
    const rec = { kind: val('w_kind'), name: val('w_name'), addr: val('w_addr'), gpm: Math.max(0, +val('w_gpm') || 0) || '', gallons: Math.max(0, +val('w_gal') || 0) || '', note: val('w_note'), ...pos };
    if (!rec.name && !rec.addr && !pos.lat) return toast('Name it, give the address, or place it on the map.', true);
    if (S.edit) store.put('firewater', { id: S.edit, ...rec });
    else {
      // Day-to-day records are real; one added during an exercise belongs to that exercise.
      const w = store.put('firewater', { incidentId: isEx() ? S.inc : (S.inc || null), exercise: isEx(), by: me(), resolved: false, lat: null, lon: null, ...rec }); S.open = w.id;
      if (WATER_KINDS[w.kind].problem) log(`Water supply: ${WATER_KINDS[w.kind].label.toLowerCase()} at ${w.name || w.addr || 'the marked location'}.`, { waterId: w.id });
    }
  }
  closeForm(); render();
}

// ── map ─────────────────────────────────────────────────────────────────
const map = new maplibregl.Map({ container: 'map', style: buildStyle('dark'), center: [-96.45, 32.6], zoom: 9, attributionControl: { compact: true } });
map.addControl(new maplibregl.NavigationControl({ showCompass: true }), 'top-right');
map.addControl(new maplibregl.ScaleControl({ unit: 'imperial' }), 'bottom-right');
let mapReady = false, fitted = false;
// Texas A&M Forest Service county burn bans, with this agency's own order over its county.
const BB = burnBanGroup({ section: '', getLocal: () => ({ myCounty: banCounty(), local: activeBan() }), onData: () => drawMap() });
map.on('load', () => {
  for (const s of ['fwo', 'station', 'water', 'draft']) map.addSource(s, { type: 'geojson', data: EMPTY });
  map.addLayer({ id: 'fwo', type: 'fill', source: 'fwo', paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.22 } });
  map.addLayer({ id: 'fwo-l', type: 'line', source: 'fwo', paint: { 'line-color': ['get', 'color'], 'line-width': 1.5 } });
  map.addLayer({ id: 'water', type: 'circle', source: 'water', paint: { 'circle-radius': ['case', ['get', 'sel'], 9, 7], 'circle-color': ['get', 'color'], 'circle-stroke-color': '#04070b', 'circle-stroke-width': 1.5 } });
  map.addLayer({ id: 'station', type: 'circle', source: 'station', paint: { 'circle-radius': ['case', ['get', 'sel'], 15, 13], 'circle-color': ['get', 'color'], 'circle-stroke-color': '#04070b', 'circle-stroke-width': 2 } });
  map.addLayer({ id: 'station-n', type: 'symbol', source: 'station', layout: { 'text-field': ['get', 'label'], 'text-size': 10, 'text-font': ['Noto Sans Bold'], 'text-allow-overlap': true }, paint: { 'text-color': '#04070b' } });
  map.addLayer({ id: 'draft', type: 'circle', source: 'draft', paint: { 'circle-radius': 9, 'circle-color': '#fff', 'circle-stroke-color': '#ff3b5c', 'circle-stroke-width': 3 } });
  addBoundaries(map, { before: 'fwo' });
  addBurnBans(map, { before: 'fwo' });
  layerPanel(map, { key: 'fire', groups: [
    { id: 'station', label: 'Fire stations (green: a unit available)', swatch: '#2ee6a6', layers: ['station', 'station-n'], on: true },
    { id: 'water', label: 'Water supply', swatch: '#4cc9f0', layers: ['water'], on: true },
    { id: 'fwo', label: 'SPC fire weather outlook (Day 1)', swatch: '#ff9f1c', layers: ['fwo', 'fwo-l'], on: true },
    BB,
    ...BOUNDARY_GROUPS] });
  mapReady = true; drawMap();
});
const pt = (x, props) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [+x.lon, +x.lat] }, properties: { id: x.id, sel: S.open === x.id, ...props } });
const placed = (a) => a.filter(x => x.lat != null && isFinite(x.lat));
let FWO = null;
function drawMap() {
  if (!mapReady) return;
  const U = units(), D = placed(depts()), W = placed(waters().filter(waterOpen));
  map.getSource('station').setData({ type: 'FeatureCollection', features: D.map(d => { const us = U.filter(u => u.dept.id === d.id), a = us.filter(u => u.status === 'available').length; return pt(d, { color: !us.length ? '#6b7a8c' : a ? '#2ee6a6' : '#ff3b5c', label: (d.short || d.name).slice(0, 4) }); }) });
  map.getSource('water').setData({ type: 'FeatureCollection', features: W.map(w => pt(w, { color: (WATER_KINDS[w.kind] || WATER_KINDS.fill).color })) });
  map.getSource('draft').setData(S.draft ? { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [S.draft.lon, S.draft.lat] }, properties: {} }] } : EMPTY);
  if (FWO) map.getSource('fwo').setData(FWO);
  const all = [...D, ...W];
  if (!fitted && all.length) { fitted = true; const b = new maplibregl.LngLatBounds(); all.forEach(p => b.extend([+p.lon, +p.lat])); map.fitBounds(b, { padding: 80, maxZoom: 13, duration: 0 }); }
  $('#legend').innerHTML = `<span><i style="background:#2ee6a6"></i>Station, unit available</span><span><i style="background:#ff3b5c"></i>Station, none available</span>${Object.values(WATER_KINDS).map(k => `<span><i style="background:${k.color}"></i>${esc(k.label.split(' (')[0])}</span>`).join('')}`;
  if (BB.state.counts?.banned && map.getLayer('bban') && map.getLayoutProperty('bban', 'visibility') !== 'none') $('#legend').insertAdjacentHTML('beforeend', `<span><i style="background:${BAN_COLOR}"></i>Burn Ban in Effect (${BB.state.counts.banned} counties)</span>`);
}
async function loadFwo() {
  try { const o = await H.spcFire(1); FWO = { type: 'FeatureCollection', features: (o?.areas?.features || []).map(f => ({ ...f, properties: { ...f.properties, color: H.FIRE_CAT?.[f.properties.cat]?.fill || '#ff9f1c' } })) }; drawMap(); } catch { /* the outlook layer is extra */ }
}
function setPlacing(on) { S.place = on; $('#placing').classList.toggle('hidden', !on); map.getCanvas().style.cursor = on ? 'crosshair' : ''; }
map.on('click', (e) => {
  if (S.place) { S.draft = { lat: e.lngLat.lat, lon: e.lngLat.lng }; setPlacing(false); const t = $('#placeTxt'); if (t) t.textContent = `${S.draft.lat.toFixed(5)}, ${S.draft.lon.toFixed(5)}`; drawMap(); return; }
  const f = map.queryRenderedFeatures(e.point, { layers: ['station', 'water'].filter(l => map.getLayer(l)) })[0];
  if (!f) { const bb = map.getLayer('bban') && map.getLayoutProperty('bban', 'visibility') !== 'none' && map.queryRenderedFeatures(e.point, { layers: ['bban'] })[0]; if (bb) new maplibregl.Popup({ maxWidth: '300px' }).setLngLat(e.lngLat).setHTML(banPopup(bb.properties, { fetchedAt: BB.state.fetchedAt })).addTo(map); return; }
  if (f) { setTab(f.layer.id === 'station' ? 'dept' : 'water'); S.open = f.properties.id; render(); document.querySelector(`[data-open="${f.properties.id}"]`)?.scrollIntoView({ block: 'center' }); }
});
for (const l of ['station', 'water']) { map.on('mouseenter', l, () => { if (!S.place) map.getCanvas().style.cursor = 'pointer'; }); map.on('mouseleave', l, () => { if (!S.place) map.getCanvas().style.cursor = ''; }); }
$('#bPlaceCancel').addEventListener('click', () => setPlacing(false));

// ── events ──────────────────────────────────────────────────────────────
function setTab(t) { S.tab = t; $$('[data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === t)); $$('.pwtab').forEach(s => s.classList.toggle('hidden', s.id !== `tab-${t}`)); try { localStorage.setItem('emt:ffTab', t); } catch { /* none */ } }
$('#inc').addEventListener('change', (e) => { S.inc = e.target.value || null; S.open = null; closeForm(); if (S.inc) store.saveSettings({ lastIncident: S.inc }); const u = new URL(location.href); if (S.inc) u.searchParams.set('incident', S.inc); else u.searchParams.delete('incident'); history.replaceState(null, '', u); render(); });
$('#me').addEventListener('change', (e) => setCurrentUser(e.target.value.trim()));
$('#uFilter').addEventListener('change', renderDepts);
$('#wFilter').addEventListener('change', renderWater);
/** Set a unit's status: one record per change, logged. */
function setUnit(unitId, status, { reason = '', mutualId = null, quiet = false } = {}) {
  const u = units().find(x => x.id === unitId); if (!u) return;
  store.put('firestatus', { unitId, deptId: u.dept.id, status, reason, mutualId, at: now(), by: me(), incidentId: S.inc || null, exercise: isEx() });
  if (!quiet) log(`${u.name} (${u.dept.short || u.dept.name}) ${UNIT_STATUS[status].label.toLowerCase()}${reason ? `: ${reason}` : ''}.`, { unitId });
}
document.addEventListener('change', (e) => {
  const us = e.target.dataset.ust;
  if (us) {
    if (!needMe()) { renderDepts(); return; }
    const st = e.target.value; let reason = '';
    if (st === 'oos') { reason = prompt('Why is it out of service? (mechanical, no crew, in the shop)') ?? null; if (reason === null) { renderDepts(); return; } }
    if (st === 'committed' && !S.inc) toast('Committed with no incident picked. Pick the incident first so it is on its log.', true);
    setUnit(us, st, { reason }); render(); return;
  }
  const dg = e.target.dataset.dg;
  if (dg) { if (!needMe()) { renderDanger(); return; } const d = { ...danger(), [dg]: e.target.value, by: me(), setAt: now() }; if (dg !== 'date' && !d.date) d.date = today(); store.saveSettings({ fireDanger: d }); renderDanger(); return; }
  if (e.target.id === 'm_sys') $('#m_means').textContent = MA_SYSTEMS[e.target.value]?.means || '';
  if (e.target.name === 'm_dir') { const out = e.target.value === 'out'; $('#m_ours').classList.toggle('hidden', !out); $('#m_agL').firstChild.textContent = out ? 'To (agency)' : 'From (agency)'; }
});
document.addEventListener('click', (e) => {
  const tb = e.target.closest('[data-tab]'); if (tb) return setTab(tb.dataset.tab);
  if (e.target.closest('[data-place]')) { setPlacing(true); return; }
  if (e.target.closest('[data-uadd]')) { $('#d_units').insertAdjacentHTML('beforeend', unitEditRow()); $('#d_units .ffue:last-child input').focus(); return; }
  const rm = e.target.closest('[data-urm]'); if (rm) { rm.closest('.ffue').remove(); return; }
  const add = e.target.closest('[data-add]')?.dataset.add; if (add) return openForm(add);
  if (e.target.closest('[data-save]')) return saveForm();
  if (e.target.closest('[data-cancel]')) return closeForm();
  if (e.target.closest('[data-del]')) { const d = store.get('firedepts', S.edit); if (d && confirm(`Remove ${d.name} and its units from the roster? Their status history stays on the log.`)) { store.put('firedepts', { id: d.id, deletedAt: now() }); closeForm(); render(); } return; }
  if (e.target.closest('[data-lift]')) { if (!needMe()) return; const b = ban(); store.saveSettings({ burnBan: { ...b, active: false, liftedAt: now(), liftedBy: me() } }); store.put('log', { incidentId: null, kind: 'action', text: 'Burn ban lifted.', at: now(), from: me(), fromPosition: positionOf(me(), null) || '', auto: true, esf: 4, exercise: false }); closeForm(); render(); return; }
  const csv = e.target.closest('[data-csv]')?.dataset.csv; if (csv) return exportCsv(csv);
  if (e.target.closest('select, input, .ffunit')) return;
  const card = e.target.closest('[data-open]');
  if (card && !e.target.closest('.cd')) { S.open = S.open === card.dataset.open ? null : card.dataset.open; render(); return; }
  const id = S.open; if (!id) return;
  const ed = e.target.dataset.edit; if (ed) return openForm(ed, store.get({ dept: 'firedepts', ma: 'firemutual', water: 'firewater' }[ed], id));
  const ms = e.target.dataset.mstep;
  if (ms) {
    if (!needMe()) return;
    const m = store.get('firemutual', id);
    store.put('firemutual', { id, status: ms, times: { ...(m.times || {}), [ms]: now() } });
    log(`Mutual aid ${MA_STEPS[ms].label.toLowerCase()}: ${m.resource} ${m.direction === 'in' ? 'from' : 'to'} ${m.agency || 'outside agency'}.`, { mutualId: id });
    // Our units leave at en route and are back at home (or when cancelled).
    if (m.direction === 'out') for (const u of m.unitIds || []) {
      if (ms === 'enroute') setUnit(u, 'mutual', { reason: `to ${m.agency || 'mutual aid'}`, mutualId: id, quiet: true });
      if (ms === 'home' || ms === 'cancelled') setUnit(u, 'available', { mutualId: id, quiet: true });
    }
    render(); return;
  }
  const wr = e.target.dataset.wres;
  if (wr) { if (!needMe()) return; const w = store.get('firewater', id); store.put('firewater', { id, resolved: wr === 'resolve', resolvedAt: wr === 'resolve' ? now() : null, resolvedBy: wr === 'resolve' ? me() : null }); if (WATER_KINDS[w.kind]?.problem) log(`Water supply: ${w.name || w.addr || 'location'} ${wr === 'resolve' ? 'back in service' : 'out again'}.`, { waterId: id }); render(); }
});
function exportCsv(kind) {
  let rows, name;
  if (kind === 'units') { name = 'fire_units'; rows = [['Department', 'Kind', 'ESD or city', 'Unit', 'Type', 'Tank gallons', 'Crew', 'Status', 'Since', 'Set by', 'Reason', 'Exercise']]; for (const u of units()) rows.push([u.dept.name, DEPT_KINDS[u.dept.kind] || '', u.dept.esd, u.name, UNIT_TYPES[u.type]?.label, u.gallons || '', u.crew || '', UNIT_STATUS[u.status].label, u.at || '', u.rec?.by || '', u.rec?.reason || '', u.rec?.exercise ? 'yes' : '']); }
  if (kind === 'ma') { if (!S.inc) return toast('Pick an incident first.', true); name = 'mutual_aid'; rows = [['No.', 'Direction', 'System', 'Kind', 'Resource', 'Count', 'Agency', 'Request no.', 'Contact', 'Status', ...Object.values(MA_STEPS).map(s => s.label), 'Hours', 'Our units', 'Notes', 'Exercise']]; for (const m of mutual()) rows.push([m.n, m.direction, MA_SYSTEMS[m.system]?.label, MA_KINDS[m.kind], m.resource, m.count, m.agency, m.reqNo, m.contact, MA_STEPS[m.status].label, ...Object.keys(MA_STEPS).map(k => m.times?.[k] || ''), maHours(m).toFixed(1), (m.unitIds || []).map(id => units().find(u => u.id === id)?.name).filter(Boolean).join('; '), m.note, m.exercise ? 'yes' : '']); }
  if (kind === 'water') { name = 'water_supply'; rows = [['Kind', 'Name', 'Address', 'Flow gpm', 'Gallons', 'Status', 'Reported', 'By', 'Resolved', 'Notes', 'Lat', 'Lon', 'Exercise']]; for (const w of waters()) rows.push([WATER_KINDS[w.kind]?.label, w.name, w.addr, w.gpm, w.gallons, w.resolved ? 'resolved' : 'current', w.createdAt, w.by, w.resolvedAt || '', w.note, w.lat ?? '', w.lon ?? '', w.exercise ? 'yes' : '']); }
  download(`${fileBase()}_${name}.csv`, rows.map(r => r.map(q).join(',')).join('\r\n'), 'text/csv');
}
$('#bStatus').addEventListener('click', () => {
  const box = $('#statusBox'); if (!box.classList.contains('hidden')) { box.classList.add('hidden'); return; }
  const txt = statusText({ incident: inc(), units: units(), mutual: mutual(), ban: ban(), danger: danger(), water: waters(), fireWx: S.fireWx ? `Fire weather: ${S.fireWx.term || 'none'}${S.fireWx.summary ? ` (${S.fireWx.summary})` : ''}.` : '' });
  box.innerHTML = `<h3>Firefighting status</h3><textarea id="stTxt" rows="${Math.min(18, txt.split('\n').length + 1)}">${esc(txt)}</textarea><div class="btns"><button class="small" id="stCopy">Copy</button>${S.inc ? '<button class="small primary-soft" id="stLog">Put on the log</button>' : ''}<button class="small ghost" id="stClose">Close</button></div>`;
  box.classList.remove('hidden');
});
$('#statusBox').addEventListener('click', async (e) => {
  if (e.target.id === 'stClose') $('#statusBox').classList.add('hidden');
  if (e.target.id === 'stCopy') { try { await navigator.clipboard.writeText($('#stTxt').value); toast('Copied.'); } catch { $('#stTxt').select(); toast('Select all and copy.', true); } }
  if (e.target.id === 'stLog') { if (!needMe()) return; store.put('log', { incidentId: S.inc, kind: 'report', text: $('#stTxt').value, at: now(), from: me(), fromPosition: positionOf(me(), S.inc) || '', esf: 4, exercise: isEx() }); toast('Firefighting status is on the log.'); $('#statusBox').classList.add('hidden'); }
});
for (const c of ['firedepts', 'firestatus', 'firemutual', 'firewater', 'incidents', 'settings']) store.on(c, () => { if (c === 'incidents') renderIncidents(); if (!S.form) render(); });

// ── start ───────────────────────────────────────────────────────────────
S.inc = new URLSearchParams(location.search).get('incident') || null;
try { const t = localStorage.getItem('emt:ffTab'); if (['dept', 'ma', 'danger', 'water'].includes(t)) setTab(t); } catch { /* none */ }
renderIncidents(); render(); loadFireWx(); loadFwo();
setInterval(() => { loadFireWx(); loadFwo(); }, 15 * 60000);
