// Public Safety and Security (ESF 13): traffic and access control points with
// staffing, shift relief and re-entry counts; security posts and patrols; the
// curfew; security incidents as counts by kind; law enforcement resources
// against what the posts need; and re-entry permits with a check at the
// access control points. Changes go on the incident log. Road closures
// and evacuation areas stay on their own pages; points link to them.
/* global maplibregl */
import * as store from './store.js';
import { esc } from './store.js';
import { mountShell } from './shell.js';
import { currentUser, setCurrentUser, directory, positionOf } from './messaging.js';
import { buildStyle } from './mapview.js';
import { when } from './when.js';
import { addBoundaries, BOUNDARY_GROUPS, layerPanel } from './maplayers.js';
import { areasOf } from './areas.js';
import { activeClosures, placeOf } from './closures.js';
import {
  POINT_KINDS, POST_SITES, POINT_STATUS, ENTRY, pointOpen, reliefIn, reliefState, pointLevel, entryTotals, staffing,
  curfewActive, curfewOpen, SEC_KINDS, secTotals, LE_KINDS, LE_STATUS, SHIFTS, leOpen, officers, statusText,
  PERMIT_KINDS, PERMIT_ENTRY, PERMIT_STATUS, nextNumber, permitStatus, checkPermit, permitsCsv,
} from './pslib.js';
import { agency } from './agency.js';
import { attachAddFacility } from './addfacility.js';
import { autoSync } from './facilities.js';

mountShell({ module: 'safety' });
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const S = { inc: null, tab: 'tcp', form: null, edit: null, target: null, open: null, place: false, draft: null, check: null };
function toast(msg, err, ms = 4500) { const t = $('#toast'); t.innerHTML = msg; t.classList.toggle('err', !!err); t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), ms); }
const me = () => currentUser();
const needMe = () => { if (me()) return true; toast('Type your name in "You are" first, so the entry is credited to you.', true); $('#me').focus(); return false; };
const needInc = () => { if (S.inc) return true; toast('Pick an incident first: points, posts and units are kept with their incident.', true); return false; };
const incs = () => store.list('incidents').sort((a, b) => (a.status === 'closed') - (b.status === 'closed') || b.updatedAt.localeCompare(a.updatedAt));
const inc = () => S.inc && store.get('incidents', S.inc);
const isEx = () => !!inc()?.exercise;
const now = () => new Date().toISOString();
const int = (v) => Math.max(0, Math.round(+String(v ?? '').replace(/,/g, '') || 0));
function download(name, text, type) { const u = URL.createObjectURL(new Blob([text], { type })); const l = document.createElement('a'); l.href = u; l.download = name; l.click(); setTimeout(() => URL.revokeObjectURL(u), 2000); }
const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
const fileBase = () => (inc()?.name || 'public_safety').replace(/[^\w-]+/g, '_');
const EMPTY = { type: 'FeatureCollection', features: [] };
const LVC = ['#3a4a5e', '#2ee6a6', '#ffd166', '#ff9f1c', '#ff3b5c'];
function log(text, extra = {}) { store.put('log', { incidentId: S.inc || null, kind: 'action', text, at: now(), from: me() || '', fromPosition: positionOf(me(), S.inc) || '', auto: true, esf: 13, exercise: isEx(), ...extra }); }
const pill = (c, label) => `<span class="ast" style="border-color:${c};color:${c}">${esc(label)}</span>`;
const N = (x) => Number(x || 0).toLocaleString('en-US');
const clock = (t) => new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const dur = (m) => { m = Math.abs(m); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`; };
const localInput = (t) => { const d = new Date(t); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
const fromLocal = (v) => v ? new Date(v).toISOString() : null;
let pend = null;
const later = () => { if (pend) return; pend = setTimeout(() => { pend = null; if (!S.form) render(); }, 0); };

// ── data ────────────────────────────────────────────────────────────────
const mine = (col) => S.inc ? store.list(col, r => r.incidentId === S.inc) : [];
const byN = (a, b) => (a.n || 0) - (b.n || 0);
const points = () => mine('pspoints').sort((a, b) => pointOpen(b) - pointOpen(a) || Object.keys(POINT_KINDS).indexOf(a.kind) - Object.keys(POINT_KINDS).indexOf(b.kind) || byN(a, b));
const curfews = () => mine('pscurfews').sort((a, b) => curfewOpen(b) - curfewOpen(a) || (b.createdAt || '').localeCompare(a.createdAt || ''));
const secs = () => mine('pssec').sort((a, b) => (b.at || '').localeCompare(a.at || ''));
const units = () => mine('psunits').sort((a, b) => leOpen(b) - leOpen(a) || byN(a, b));
const tag = (p) => `${POINT_KINDS[p.kind]?.short || ''} ${p.n || ''}`.trim();
const closureOf = (id) => id ? store.get('closures', id) : null;
const areaOf = (id) => id ? store.get('areas', id) : null;
const permits = () => mine('pspermits').sort((a, b) => (b.number || '').localeCompare(a.number || ''));
const acps = () => points().filter(p => p.kind === 'acp' && pointOpen(p));
/** The zone an access control point guards: its evacuation area, or the point itself. */
const pointZone = (p) => p.areaId ? { id: p.areaId, name: areaOf(p.areaId)?.name || p.name } : { id: p.id, name: p.name };
/** Zones a permit can be for: the incident's areas and the access control points not tied to one. */
function zoneChoices() {
  const Z = areasOf(S.inc).filter(a => a.status !== 'lifted').map(a => ({ id: a.id, name: a.name || `Area ${a.n}` }));
  for (const p of acps()) if (!p.areaId || !Z.some(z => z.id === p.areaId)) Z.push(pointZone(p));
  return Z.filter((z, i) => Z.findIndex(y => y.id === z.id) === i);
}
const zoneTxt = (p) => p.zoneId === 'all' ? 'All zones' : p.zone || 'Zone not given';
const dts = (t) => t ? new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
const nextN = (col, kind) => store.list(col, r => r.incidentId === S.inc && (!kind || r.kind === kind)).length + 1;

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
  for (const [id, page] of [['#lnRoads', 'roads.html'], ['#lnEvac', 'evacuation.html']]) $(id).href = `${page}${S.inc ? `?incident=${S.inc}` : ''}`;
  if (!S.inc) { for (const id of ['#tcps', '#posts', '#curfews', '#secs', '#units', '#permits']) $(id).innerHTML = '<p class="hint">Create an incident on the Incident Log first.</p>'; for (const id of ['#curfBar', '#psAlert', '#tTally', '#gap', '#secTot']) $(id).innerHTML = ''; drawMap(); return; }
  $('#agNames').innerHTML = [...new Set(units().map(u => u.agency).filter(Boolean))].map(a => `<option>${esc(a)}</option>`).join('');
  renderCurfBar(); renderAlert(); renderTally(); renderPoints(); renderCurfews(); renderSecs(); renderUnits(); renderPermits(); renderCheck(); drawMap();
}
function renderCurfBar() {
  const t = Date.now(), C = curfews().filter(c => curfewActive(c, t));
  $('#curfBar').innerHTML = C.map(c => `<div class="pscurf" style="--c:#4cc9f0"><b>Curfew in effect</b><span>${esc(c.area || areaOf(c.areaId)?.name || 'Area not given')} · ${esc(c.start || '?')} to ${esc(c.end || '?')}${c.order ? ` · order ${esc(c.order)}` : ''}${c.authority ? ` · ${esc(c.authority)}` : ''}</span></div>`).join('');
}
function renderAlert() {
  const L = [], t = Date.now();
  for (const p of points().filter(p => pointOpen(p) && p.status === 'unstaffed')) L.push(`<span class="hzr">${esc(tag(p))} ${esc(p.name)} needs staff now</span>`);
  for (const p of points().filter(p => reliefState(p, t) === 'overdue')) L.push(`<span class="hza">${esc(tag(p))} ${esc(p.name)}: relief ${dur(reliefIn(p, t))} overdue <button class="small" data-relieve="${p.id}">Relieved</button></span>`);
  $('#psAlert').innerHTML = L.length ? `<div class="srpar hzalert">${L.join('')}</div>` : '';
}
function renderTally() {
  const P = points().filter(pointOpen), st = staffing(points()), of = officers(units()), s24 = secTotals(secs(), { hours: 24 });
  $('#tTally').innerHTML = `<span class="t" style="--c:#4cc9f0"><b>${P.filter(p => ['tcp', 'acp'].includes(p.kind)).length}</b> traffic and access points</span><span class="t" style="--c:#2ee6a6"><b>${P.filter(p => ['post', 'patrol'].includes(p.kind)).length}</b> posts and patrols</span><span class="t${st.short ? ' hot' : ''}" style="--c:${st.short ? '#ff3b5c' : '#2ee6a6'}"><b>${N(of.onDuty)}</b> officers on duty${st.short ? `, short ${N(st.short)}` : ''}</span><span class="t" style="--c:#ff9f1c"><b>${N(s24.n)}</b> security incidents in 24 h</span>`;
}
function reliefTxt(p, t) {
  const m = reliefIn(p, t), r = reliefState(p, t);
  if (m == null) return p.status === 'staffed' ? 'No shift end given' : '';
  return r === 'overdue' ? `Relief ${dur(m)} overdue (was due ${clock(p.shiftEnd)})` : `Relief due ${clock(p.shiftEnd)}, in ${dur(m)}`;
}
function pointCard(p) {
  const t = Date.now(), lv = pointLevel(p, t), on = S.open === p.id, st = POINT_STATUS[p.status] || POINT_STATUS.planned, r = reliefState(p, t);
  const cl = closureOf(p.closureId), ar = areaOf(p.areaId), need = +p.need || POINT_KINDS[p.kind]?.need || 1;
  const sub = [p.kind === 'post' ? POST_SITES[p.site] : '', p.agency, p.status === 'staffed' ? `${p.officers || 0} of ${need} ${need === 1 ? 'officer' : 'officers'}` : `needs ${need}`, cl ? `closure: ${placeOf(cl)}` : '', ar ? `area: ${ar.name || `Area ${ar.n}`}` : ''].filter(Boolean);
  const et = p.kind === 'acp' ? entryTotals(p) : null, allow = p.allow?.length ? p.allow : Object.keys(ENTRY);
  return `<div class="ccard${on ? ' on' : ''}${pointOpen(p) ? '' : ' re'}" style="--c:${lv >= 2 ? LVC[lv] : st.color}" data-open="${p.id}">
    <div class="ch"><span class="an">${esc(tag(p))}</span><div class="am"><b>${esc(p.name)}</b><span>${esc(sub.join(' · '))}</span></div>${p.exercise ? '<span class="ex">EX</span>' : ''}
      <select data-pst="${p.id}" aria-label="Status of ${esc(tag(p))}">${Object.entries(POINT_STATUS).map(([k, v]) => `<option value="${k}"${k === p.status ? ' selected' : ''}>${esc(v.label)}</option>`).join('')}</select></div>
    ${p.status === 'staffed' ? `<p class="srsub${r === 'overdue' || r === 'soon' ? ' warnl' : ''}">${esc(reliefTxt(p, t))}${p.staff ? ` · ${esc(p.staff)}` : ''}</p><div class="btns"><button class="small${r === 'overdue' ? ' primary' : ''}" data-relieve="${p.id}">Relieved</button></div>` : ''}
    ${et && pointOpen(p) ? `<div class="psent">${allow.map(k => `<label>${esc(ENTRY[k])}<input type="number" min="0" step="1" data-ent="${p.id}" data-k="${k}" value="${et.by[k] || ''}" placeholder="0"></label>`).join('')}<label>Turned away<input type="number" min="0" step="1" data-ent="${p.id}" data-k="turned" value="${et.turned || ''}" placeholder="0"></label><span class="tot"><b>${N(et.in)}</b> let in</span></div>` : ''}
    ${on ? `<div class="cd">${p.kind === 'acp' && p.rules ? `<p class="meta">Re-entry: ${esc(p.rules)}</p>` : ''}${p.note ? `<p class="meta">${esc(p.note)}</p>` : ''}<div class="btns"><button class="small" data-edit="point">Edit</button><button class="small ghost danger" data-pdel>Remove</button></div></div>` : ''}</div>`;
}
function renderPoints() {
  const P = points(), t = Date.now(), f = $('#tFilter').value;
  const tcp = P.filter(p => ['tcp', 'acp'].includes(p.kind)), post = P.filter(p => ['post', 'patrol'].includes(p.kind));
  const need = (x) => x.filter(p => pointLevel(p, t) >= 3).length;
  $('#tnTcp').textContent = tcp.filter(pointOpen).length ? `(${tcp.filter(pointOpen).length}${need(tcp) ? `, ${need(tcp)} need staff` : ''})` : '';
  const L = tcp.filter(p => f === 'closed' ? !pointOpen(p) : pointOpen(p) && (f !== 'need' || pointLevel(p, t) >= 2));
  $('#tcps').innerHTML = L.map(pointCard).join('') || `<p class="hint">${tcp.length ? 'None with that filter.' : 'No traffic or access control points yet.'}</p>`;
  $('#posts').innerHTML = post.filter(pointOpen).map(pointCard).join('') + (post.some(p => !pointOpen(p)) ? `<details class="rhow"><summary>${post.filter(p => !pointOpen(p)).length} closed</summary>${post.filter(p => !pointOpen(p)).map(pointCard).join('')}</details>` : '') || '<p class="hint">No security posts or patrols yet: shelters, PODs, the EOC, damaged business districts, evacuated neighborhoods.</p>';
  const sp = post.filter(pointOpen).length;
  $('#tnSec').textContent = sp ? `(${sp})` : '';
}
function renderCurfews() {
  const t = Date.now();
  $('#curfews').innerHTML = curfews().map(c => {
    const on = S.open === c.id, act = curfewActive(c, t), open = curfewOpen(c);
    return `<div class="ccard${on ? ' on' : ''}${open ? '' : ' re'}" style="--c:${act ? '#4cc9f0' : open ? '#ffd166' : '#6b7a8c'}" data-open="${c.id}"><div class="ch"><div class="am"><b>${esc(c.area || areaOf(c.areaId)?.name || 'Area not given')}</b><span>${esc(c.start || '?')} to ${esc(c.end || '?')} daily${c.order ? ` · order ${esc(c.order)}` : ''}${c.authority ? ` · ${esc(c.authority)}` : ''}</span></div>${c.exercise ? '<span class="ex">EX</span>' : ''}${pill(act ? '#4cc9f0' : open ? '#ffd166' : '#6b7a8c', act ? 'In effect now' : open ? 'Ordered, not in hours' : 'Lifted or ended')}</div>
      <p class="srsub">${c.from ? `From ${esc(when(c.from))}` : 'From the order'}${c.until ? ` until ${esc(when(c.until))}` : ', until lifted'}${c.liftedAt ? ` · lifted ${esc(when(c.liftedAt))}` : ''}</p>
      ${on ? `<div class="cd">${c.exempt ? `<p class="meta">Exempt: ${esc(c.exempt)}</p>` : ''}${c.note ? `<p class="meta">${esc(c.note)}</p>` : ''}<div class="btns"><button class="small" data-edit="curfew">Edit</button>${open ? '<button class="small ghost" data-lift>Lift</button>' : ''}</div></div>` : ''}</div>`; }).join('') || '<p class="hint">No curfew. Record one when it is ordered: the area, hours, order number and who issued it.</p>';
}
function renderSecs() {
  const R = secs(), a24 = secTotals(R, { hours: 24 }), all = secTotals(R);
  $('#secTot').innerHTML = all.n ? `<table class="agtab"><tr><th>Kind</th><th>Last 24 h</th><th>Since the start</th></tr>${Object.keys(SEC_KINDS).filter(k => all.by[k]).map(k => `<tr><td>${esc(SEC_KINDS[k].label)}</td><td>${a24.by[k] || 0}</td><td>${all.by[k]}</td></tr>`).join('')}<tr><td><b>Total</b></td><td><b>${a24.n}</b></td><td><b>${all.n}</b></td></tr><tr><td>Arrests</td><td>${a24.arrests}</td><td>${all.arrests}</td></tr></table>` : '';
  $('#secs').innerHTML = R.slice(0, 40).map(r => { const on = S.open === r.id, k = SEC_KINDS[r.kind] || SEC_KINDS.other;
    return `<div class="ccard${on ? ' on' : ''}" style="--c:${LVC[k.level]}" data-open="${r.id}"><div class="ch">${+r.count > 1 ? `<span class="an">${esc(r.count)}</span>` : ''}<div class="am"><b>${esc(k.label)}</b><span>${esc(r.where || 'Location not given')} · ${esc(when(r.at))}${r.agency ? ` · ${esc(r.agency)}` : ''}${r.caseNo ? ` · ${esc(r.caseNo)}` : ''}${+r.arrests ? ` · ${esc(r.arrests)} arrested` : ''}</span></div>${r.exercise ? '<span class="ex">EX</span>' : ''}</div>
      ${on ? `<div class="cd">${r.note ? `<p class="meta">${esc(r.note)}</p>` : ''}<div class="btns"><button class="small" data-edit="sec">Edit</button><button class="small ghost danger" data-sdel>Remove</button></div></div>` : ''}</div>`; }).join('') || '<p class="hint">No security incidents recorded.</p>';
}
function renderUnits() {
  const U = units(), of = officers(U), st = staffing(points()), t = Date.now();
  $('#tnLe').textContent = U.filter(leOpen).length ? `(${N(of.onDuty)}${st.short ? `, short ${st.short}` : ''})` : '';
  const gaps = points().filter(p => pointOpen(p) && (p.status !== 'staffed' || (+p.officers || 0) < (+p.need || POINT_KINDS[p.kind]?.need || 1) || reliefState(p, t) === 'overdue'));
  $('#gap').innerHTML = `<div class="psgap"><div><b>${N(of.onDuty)}</b> officers on duty from ${of.agencies} ${of.agencies === 1 ? 'agency' : 'agencies'} (day ${N(of.byShift.day)}, night ${N(of.byShift.night)})${of.requested ? `; <b>${N(of.requested)}</b> requested, not here yet` : ''}.</div><div>Open points and posts need <b>${N(st.need)}</b>, have <b>${N(st.have)}</b>${st.short ? `: <b class="short">short ${N(st.short)}</b>` : ''}.</div>${gaps.length ? `<ul>${gaps.map(p => `<li>${esc(tag(p))} ${esc(p.name)}: ${p.status === 'staffed' ? reliefState(p, t) === 'overdue' ? 'relief overdue' : `${p.officers || 0} of ${+p.need || POINT_KINDS[p.kind]?.need || 1}` : POINT_STATUS[p.status].label.toLowerCase()}</li>`).join('')}</ul>` : ''}</div>`;
  $('#units').innerHTML = U.map(u => { const on = S.open === u.id, s = LE_STATUS[u.status] || LE_STATUS.requested;
    return `<div class="ccard${on ? ' on' : ''}${leOpen(u) ? '' : ' re'}" style="--c:${s.color}" data-open="${u.id}"><div class="ch"><span class="an">${N(u.officers)}</span><div class="am"><b>${esc(u.agency)}</b><span>${esc(LE_KINDS[u.kind] || '')}${u.shift ? ` · ${esc(SHIFTS[u.shift])}` : ''}${u.assignment ? ` · ${esc(u.assignment)}` : ''}${u.reqNo ? ` · ${esc(u.reqNo)}` : ''}</span></div>${u.exercise ? '<span class="ex">EX</span>' : ''}
      <select data-ust="${u.id}" aria-label="Status of ${esc(u.agency)}">${Object.entries(LE_STATUS).map(([k, v]) => `<option value="${k}"${k === u.status ? ' selected' : ''}>${esc(v.label)}</option>`).join('')}</select></div>
      ${on ? `<div class="cd">${u.contact ? `<p class="meta">Contact: ${esc(u.contact)}</p>` : ''}${u.note ? `<p class="meta">${esc(u.note)}</p>` : ''}<p class="meta">${u.requestedAt ? `Requested ${esc(when(u.requestedAt))}` : ''}${u.arrivedAt ? ` · arrived ${esc(when(u.arrivedAt))}` : ''}</p><div class="btns"><button class="small" data-edit="unit">Edit</button></div></div>` : ''}</div>`; }).join('') || '<p class="hint">No agencies or units yet. Add each agency committed (sheriff, city police, constables, DPS, mutual aid) with officers and shift, and each request to the state.</p>';
}

// ── re-entry permits ────────────────────────────────────────────────────
// The holder's name is on the permit record only. It is shown in the open
// permit's detail and on the printed permit; never in the list, the map, the
// CSV, the incident log or the access point check.
function renderPermits() {
  const t = Date.now(), all = permits(), f = $('#rpFilter').value, k = $('#rpKind').value, find = $('#rpFind').value.trim().toLowerCase();
  if (!$('#rpKind').options.length) $('#rpKind').innerHTML = `<option value="">All</option>${opts(PERMIT_KINDS, '', x => x)}`;
  const act = all.filter(p => permitStatus(p, t) === 'active').length;
  $('#tnRp').textContent = act ? `(${act})` : '';
  const L = all.filter(p => (!f || permitStatus(p, t) === f) && (!k || p.kind === k) && (!find || [p.number, zoneTxt(p), p.address].some(x => String(x || '').toLowerCase().includes(find))));
  S.shown = L.map(p => p.id);
  $('#permits').innerHTML = L.map(p => permitCard(p, t)).join('') || `<p class="hint">${all.length ? 'None with that filter.' : 'No re-entry permits yet. Issue one for each property a resident, owner or crew needs to get back to.'}</p>`;
}
function permitCard(p, t) {
  const st = permitStatus(p, t), S2 = PERMIT_STATUS[st], on = S.open === p.id;
  return `<div class="ccard pspermit${on ? ' on' : ''}${st === 'active' ? '' : ' re'}" style="--c:${S2.color}" data-open="${p.id}">
    <div class="ch"><span class="an">${esc(p.number)}</span><div class="am"><b>${esc(p.address || 'Address not given')}</b><span>${esc(PERMIT_KINDS[p.kind] || p.kind)} · ${esc(zoneTxt(p))} · valid until ${esc(dts(p.until) || 'no end date')}</span></div>${p.exercise ? '<span class="ex">EX</span>' : ''}${pill(S2.color, S2.label)}</div>
    ${on ? `<div class="cd">
      ${p.holder ? `<p class="meta">Holder: <b>${esc(p.holder)}</b> <span class="hint">(printed on the permit; not shown in lists or exports)</span></p>` : ''}
      <p class="meta">Valid ${esc(dts(p.from) || 'from issue')} to ${esc(dts(p.until) || 'no end date')}${p.vehicle || p.plate ? ` · vehicle: ${esc([p.vehicle, p.plate && `plate ${p.plate}`].filter(Boolean).join(', '))}` : ''}</p>
      <p class="meta">Issued ${esc(dts(p.createdAt))} by ${esc(p.issuedBy || 'not given')} (typed, not verified)${(p.entries || []).length ? ` · ${(p.entries || []).length} ${(p.entries || []).length === 1 ? 'entry' : 'entries'} logged, last ${esc(dts(p.entries.at(-1).at))}` : ''}</p>
      ${p.revokedAt ? `<p class="meta">Revoked ${esc(dts(p.revokedAt))}${p.revokedBy ? ` by ${esc(p.revokedBy)}` : ''}: ${esc(p.revokeReason || 'no reason given')}</p>` : ''}
      ${p.note ? `<p class="meta">${esc(p.note)}</p>` : ''}
      <div class="btns"><button class="small" data-pprint="${p.id}">Print</button>${!p.revokedAt ? `<input id="rvWhy" placeholder="Reason for revoking" aria-label="Reason for revoking"><button class="small ghost danger" data-prevoke="${p.id}">Revoke</button>` : ''}</div></div>` : ''}</div>`;
}
function permitForm(f, r) {
  const Z = zoneChoices(), now0 = Date.now(), cur = r.zoneId || (Z[0]?.id ?? 'other');
  f.innerHTML = `<h3>Re-entry permit ${esc(nextNumber(store.list('pspermits', x => x.incidentId === S.inc)))}</h3>
    <div class="row"><label>Zone<select id="rp_zone">${Z.map(z => `<option value="${esc(z.id)}"${z.id === cur ? ' selected' : ''}>${esc(z.name)}</option>`).join('')}<option value="all">All zones</option><option value="other"${cur === 'other' ? ' selected' : ''}>Other (type it)</option></select></label><label id="rp_zl" class="${cur === 'other' ? '' : 'hidden'}">Zone name<input id="rp_zt" placeholder="North of FM 148" autocomplete="off"></label></div>
    <div class="row"><label>Kind<select id="rp_kind">${opts(PERMIT_KINDS, 'resident', x => x)}</select></label><label>Address served<input id="rp_addr" placeholder="412 Elm St, Crandall" autocomplete="off"></label></div>
    <label>Holder name (optional)<input id="rp_holder" autocomplete="off" placeholder="Printed on the permit only"></label>
    <p class="hint">The holder's name is printed on the permit and shown when the permit is opened. It is never in the list, the CSV, the log or the access point check.</p>
    <div class="row"><label>Vehicle (optional)<input id="rp_veh" placeholder="White Ford F-150" autocomplete="off"></label><label>Plate (optional)<input id="rp_plate" placeholder="TX ABC1234" autocomplete="off"></label></div>
    <div class="row"><label>Valid from<input id="rp_from" type="datetime-local" value="${esc(localInput(now0))}"></label><label>Valid until<input id="rp_until" type="datetime-local" value="${esc(localInput(now0 + 3 * 86400000))}"></label></div>
    <label>Notes<input id="rp_note" placeholder="Daylight only; no names here"></label>
    <p class="hint">Issued by ${esc(me() || 'the name in "You are"')} (typed, not verified).</p>
    <div class="btns"><button class="primary" data-save>Issue permit</button><button class="ghost" data-cancel>Cancel</button></div>`;
}
function savePermit() {
  const val = (id) => $(`#${id}`)?.value.trim() ?? '';
  const zid = val('rp_zone'), Z = zoneChoices();
  const zone = zid === 'all' ? 'All zones' : zid === 'other' ? val('rp_zt') : Z.find(z => z.id === zid)?.name || '';
  const rec = { zoneId: zid === 'other' ? null : zid, zone, kind: val('rp_kind'), address: val('rp_addr'), holder: val('rp_holder'), vehicle: val('rp_veh'), plate: val('rp_plate').toUpperCase(), from: fromLocal($('#rp_from').value) || now(), until: fromLocal($('#rp_until').value), note: val('rp_note') };
  if (!rec.zone) return toast('Pick or type the zone.', true);
  if (!rec.address) return toast('Give the address the permit is for.', true);
  if (!rec.until) return toast('Give the date and time the permit is good until.', true);
  if (Date.parse(rec.until) <= Date.parse(rec.from)) return toast('Valid until must be after valid from.', true);
  if (!rec.holder) delete rec.holder;
  const number = nextNumber(store.list('pspermits', x => x.incidentId === S.inc));
  const p = store.put('pspermits', { incidentId: S.inc, number, issuedBy: me(), issuedByTyped: true, entries: [], revokedAt: null, exercise: isEx(), ...rec });
  S.open = p.id; $('#rpFilter').value = permitStatus(p) === 'notyet' ? 'notyet' : 'active';
  log(`Re-entry permit ${p.number} issued: ${PERMIT_KINDS[p.kind].toLowerCase()}, ${zoneTxt(p)}, ${p.address}, until ${dts(p.until)}.`, { psPermit: p.id });
  return true;
}
function revoke(id) {
  if (!needMe()) return;
  const p = store.get('pspermits', id), why = $('#rvWhy')?.value.trim();
  if (!why) { toast('Give the reason for revoking it.', true); $('#rvWhy')?.focus(); return; }
  store.put('pspermits', { id, revokedAt: now(), revokedBy: me(), revokeReason: why });
  log(`Re-entry permit ${p.number} revoked: ${why}.`, { psPermit: id }); render();
}
// ── printed permits ──
function qrSvg(text) { if (!globalThis.qrcode) return ''; const q = globalThis.qrcode(0, 'M'); q.addData(text); q.make(); return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); }
function permitSheet(p, layout) {
  const a = agency(), ex = p.exercise, I = store.get('incidents', p.incidentId);
  const veh = [p.vehicle, p.plate && `Plate ${p.plate}`].filter(Boolean).join(' · ');
  if (layout === 'placard') return `<div class="pp placard${ex ? ' isex' : ''}">${ex ? '<div class="wm">EXERCISE</div>' : ''}
    <div class="pph"><span>${esc(a.name || 'Re-entry permit')}</span><span>RE-ENTRY PERMIT${ex ? ' · EXERCISE' : ''}</span></div>
    <div class="ppb"><div><div class="ppno">${esc(p.number)}</div><div class="ppzone">${esc(zoneTxt(p))}</div><div class="ppkind">${esc(PERMIT_KINDS[p.kind] || p.kind)}</div><div class="ppdates">Valid until <b>${esc(dts(p.until))}</b></div></div><div class="ppqr">${qrSvg(p.number)}</div></div>
    <div class="ppf">Place on the dashboard, number side out. ${esc(p.address || '')}${veh ? ` · ${esc(veh)}` : ''}</div></div>`;
  return `<div class="pp${ex ? ' isex' : ''}">${ex ? '<div class="wm">EXERCISE</div>' : ''}
    <div class="pph"><span>${esc(a.name || 'Re-entry permit')}</span><span>RE-ENTRY PERMIT${ex ? ' · EXERCISE' : ''}</span></div>
    <div class="ppb"><div><div class="ppno">${esc(p.number)}</div><div class="ppzone">${esc(zoneTxt(p))}</div><div class="ppkind">${esc(PERMIT_KINDS[p.kind] || p.kind)}</div></div><div class="ppqr">${qrSvg(p.number)}</div></div>
    <dl><dt>Valid</dt><dd>${esc(dts(p.from))} to <b>${esc(dts(p.until))}</b></dd><dt>Address</dt><dd>${esc(p.address || '')}</dd>${p.holder ? `<dt>Holder</dt><dd>${esc(p.holder)}</dd>` : ''}${veh ? `<dt>Vehicle</dt><dd>${esc(veh)}</dd>` : ''}<dt>Issued</dt><dd>${esc(dts(p.createdAt))} by ${esc(p.issuedBy || '')}</dd>${I ? `<dt>Incident</dt><dd>${esc(I.name || '')}</dd>` : ''}</dl>
    <div class="ppf">Show this permit and a photo ID at the access control point. Good only for the zone and dates above. It can be revoked at any time.</div></div>`;
}
function printPermits(ids) {
  const P = ids.map(id => store.get('pspermits', id)).filter(Boolean);
  if (!P.length) return toast('No permits to print. Revoked permits are not printed.', true);
  const layout = $('#rpLayout').value, per = layout === '4' ? 4 : 2, pages = [];
  for (let i = 0; i < P.length; i += per) pages.push(P.slice(i, i + per));
  $('#permitPrint').className = `psprintout l${layout}`;
  $('#permitPrint').innerHTML = pages.map(g => `<div class="pppage">${g.map(p => permitSheet(p, layout)).join('')}</div>`).join('');
  document.body.classList.add('psprint');
  window.print();
}
window.addEventListener('afterprint', () => document.body.classList.remove('psprint'));
// ── access point check ──
function openCheck() {
  if (!needInc()) return;
  const box = $('#ckBox'), A = acps(), cur = S.check?.at || $('#ckAt').value;
  $('#ckAt').innerHTML = A.length ? A.map(p => `<option value="${p.id}"${p.id === cur ? ' selected' : ''}>${esc(`${tag(p)} ${p.name}`)}</option>`).join('') : '<option value="">No open access control points</option>';
  box.classList.remove('hidden'); $('#ckNo').focus();
}
function runCheck() {
  const no = $('#ckNo').value; if (!no.trim()) return;
  const at = $('#ckAt').value || null, ap = at ? store.get('pspoints', at) : null;
  S.check = { at, no, res: checkPermit(permits(), no, Date.now(), ap ? pointZone(ap).id : null), logged: null };
  renderCheck(); $('#ckNo').select();
}
function renderCheck() {
  const c = S.check, out = $('#ckOut'); if (!out) return;
  if (!c) { out.innerHTML = ''; return; }
  const r = c.res, p = r.permit, ap = c.at ? store.get('pspoints', c.at) : null;
  const cls = r.exercise && r.result === 'valid' ? 'exr' : r.result === 'valid' ? 'ok' : r.result === 'notfound' ? 'nf' : 'bad';
  const why = { expired: `Expired ${p ? esc(dts(p.until)) : ''}.`, revoked: `Revoked${p?.revokeReason ? `: ${esc(p.revokeReason)}` : ''}.`, notyet: `Good from ${p ? esc(dts(p.from)) : ''}.`, wrongzone: `This permit is for ${p ? esc(zoneTxt(p)) : ''}, not ${ap ? esc(pointZone(ap).name) : 'this point'}.`, notfound: `No permit ${esc(r.number)} for this incident. Check the number.` }[r.result] || '';
  out.innerHTML = `<div class="psck ${cls}" role="status"><div class="big">${esc(r.label)}</div>${r.exercise ? '<div class="exl">Exercise permit: not valid for real entry.</div>' : ''}
    ${p ? `<div class="det"><b>${esc(p.number)}</b> · ${esc(PERMIT_KINDS[p.kind] || p.kind)} · ${esc(zoneTxt(p))} · until ${esc(dts(p.until))}${p.vehicle || p.plate ? `<br>${esc([p.vehicle, p.plate].filter(Boolean).join(', '))}` : ''}</div>` : ''}
    ${why ? `<p class="why">${why}</p>` : ''}
    ${c.logged ? `<p class="why">${esc(c.logged)}</p>` : ap ? `<div class="btns">${r.result === 'valid' ? `<button class="primary" id="bLetIn">Let in at ${esc(tag(ap))}</button>` : ''}<button id="bTurned">Turned away</button></div>` : '<p class="why">Add an access control point to log entries against it.</p>'}</div>`;
}
function logEntry(letIn) {
  if (!needMe()) return;
  const c = S.check, ap = c && store.get('pspoints', c.at); if (!ap) return;
  const p = c.res.permit, t = now();
  if (letIn) {
    if (c.res.result !== 'valid' || (p.exercise && !isEx())) return;
    const k = PERMIT_ENTRY[p.kind] || 'other';
    store.put('pspoints', { id: ap.id, inBy: { ...(ap.inBy || {}), [k]: (+ap.inBy?.[k] || 0) + 1 } });
    store.put('pspermits', { id: p.id, entries: [...(p.entries || []), { at: t, point: ap.id, by: me() }] });
    log(`${tag(ap)} ${ap.name}: let in on re-entry permit ${p.number} (${PERMIT_KINDS[p.kind].toLowerCase()}).`, { psPoint: ap.id, psPermit: p.id });
    c.logged = `Let in at ${tag(ap)}, ${clock(t)}. Added to its ${ENTRY[k].toLowerCase()} count.`;
  } else {
    store.put('pspoints', { id: ap.id, turned: (+ap.turned || 0) + 1 });
    log(`${tag(ap)} ${ap.name}: turned away, permit ${c.res.number || 'none'} ${c.res.label.toLowerCase()}.`, { psPoint: ap.id, ...(p ? { psPermit: p.id } : {}) });
    c.logged = `Turned away at ${tag(ap)}, ${clock(t)}. Added to its turned-away count.`;
  }
  render();
}
let camStream = null;
async function camera() {
  if (camStream) return stopCam();
  if (!('BarcodeDetector' in window)) return toast('This browser cannot read QR codes from the camera. Type the permit number.', true, 8000);
  try {
    const det = new window.BarcodeDetector({ formats: ['qr_code'] });
    camStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    const v = $('#cam'); v.srcObject = camStream; v.classList.remove('hidden'); await v.play(); $('#bCam').textContent = 'Stop camera';
    const tick = async () => { if (!camStream) return; try { const r = await det.detect(v); if (r[0]) { $('#ckNo').value = r[0].rawValue; stopCam(); runCheck(); return; } } catch { /* frame not ready */ } requestAnimationFrame(tick); };
    tick();
  } catch (e) { stopCam(); toast(`Camera: ${esc(e.message)}`, true); }
}
function stopCam() { camStream?.getTracks().forEach(t => t.stop()); camStream = null; $('#cam').classList.add('hidden'); $('#bCam').textContent = 'Camera'; }
$('#bCheck').addEventListener('click', openCheck);
$('#bCk').addEventListener('click', runCheck);
$('#ckNo').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); runCheck(); } });
$('#ckAt').addEventListener('change', () => { if (S.check) runCheck(); });
$('#bCam').addEventListener('click', camera);
$('#bCkClose').addEventListener('click', () => { stopCam(); S.check = null; $('#ckBox').classList.add('hidden'); renderCheck(); });
$('#ckOut').addEventListener('click', (e) => { if (e.target.id === 'bLetIn') logEntry(true); if (e.target.id === 'bTurned') logEntry(false); });
for (const id of ['#rpFilter', '#rpKind']) $(id).addEventListener('change', renderPermits);
$('#rpFind').addEventListener('input', renderPermits);
$('#bPrintShown').addEventListener('click', () => printPermits((S.shown || []).filter(id => !store.get('pspermits', id)?.revokedAt)));

// ── forms ───────────────────────────────────────────────────────────────
function placeBtn(r) { const has = S.draft || (r.lat != null ? { lat: r.lat, lon: r.lon } : null); return `<div class="pwplace"><button type="button" class="small" data-place>${has ? 'Move on map' : 'Place on map'}</button><span class="meta" id="placeTxt">${has ? `${(+has.lat).toFixed(5)}, ${(+has.lon).toFixed(5)}` : 'Not placed yet'}</span></div>`; }
const opts = (o, cur, lab = (x) => x.label ?? x) => Object.entries(o).map(([k, x]) => `<option value="${k}"${String(k) === String(cur) ? ' selected' : ''}>${esc(lab(x))}</option>`).join('');
const FORMS = ['point', 'post', 'curfew', 'sec', 'unit', 'permit'];
const COL = { point: 'pspoints', curfew: 'pscurfews', sec: 'pssec', unit: 'psunits' };
function openForm(kind, rec = null, target = null) {
  if (!needInc()) return;
  closeForm(); S.form = kind; S.edit = rec?.id || null; S.target = target; S.draft = null;
  const r = rec || {}, v = (k) => esc(r[k] ?? ''), pk = r.kind || target;
  const box = kind === 'point' && ['post', 'patrol'].includes(pk) ? 'post' : kind;
  const f = $(`#f-${box}`); f.classList.remove('hidden');
  const save = (t) => `<div class="btns"><button class="primary" data-save>${t}</button><button class="ghost" data-cancel>Cancel</button></div>`;
  const areas = areasOf(S.inc).filter(a => a.status !== 'lifted'), areaSel = (cur) => `<label>Evacuation or closed area<select id="p_area"><option value="">None</option>${areas.map(a => `<option value="${a.id}"${a.id === cur ? ' selected' : ''}>${esc(a.name || `Area ${a.n}`)}</option>`).join('')}</select></label>`;
  if (kind === 'permit') permitForm(f, r);
  else if (kind === 'point') {
    const P = POINT_KINDS[pk], cls = activeClosures(S.inc), allow = r.allow || ['resident', 'utility'];
    f.innerHTML = `<h3>${rec ? `Edit ${esc(tag(r))}` : P.label}</h3>
      <div class="row"><label>${pk === 'patrol' ? 'Zone' : 'Location'}<input id="p_name" value="${v('name')}" placeholder="${pk === 'post' ? 'Crandall High School shelter' : pk === 'patrol' ? 'Downtown Kaufman business district' : 'FM 148 at US 175'}" autocomplete="off"></label>${pk === 'post' ? `<label>Site<select id="p_site">${opts(POST_SITES, r.site || 'shelter', x => x)}</select></label>` : pk === 'tcp' ? `<label>Road closure it serves<select id="p_cl"><option value="">None</option>${cls.map(c => `<option value="${c.id}"${c.id === r.closureId ? ' selected' : ''}>${esc(`${c.n ? `#${c.n} ` : ''}${placeOf(c)}`)}</option>`).join('')}</select></label>` : areaSel(r.areaId)}</div>
      <div class="row three"><label>Agency staffing it<input id="p_ag" list="agNames" value="${v('agency')}" placeholder="Kaufman County SO"></label><label>Officers assigned<input id="p_off" type="number" min="0" step="1" value="${v('officers')}"></label><label>Officers needed<input id="p_need" type="number" min="1" step="1" value="${v('need')}" placeholder="${P.need}"></label></div>
      <div class="row three"><label>Units or call signs<input id="p_staff" value="${v('staff')}" placeholder="S-12, S-14"></label><label>Shift length (h)<input id="p_sh" type="number" min="1" step="1" value="${v('shiftHours')}" placeholder="12"></label><label>This shift ends<input id="p_end" type="datetime-local" value="${r.shiftEnd ? esc(localInput(r.shiftEnd)) : ''}"></label></div>
      ${pk === 'acp' ? `<div class="psallow"><span class="meta">Let through:</span>${Object.entries(ENTRY).map(([k, x]) => `<label><input type="checkbox" data-allow="${k}"${allow.includes(k) ? ' checked' : ''}>${esc(x)}</label>`).join('')}</div><label>Re-entry rules<input id="p_rules" value="${v('rules')}" placeholder="Residents with ID showing an address inside; contractors with a county pass; daylight only"></label>` : ''}
      <label>Notes<input id="p_note" value="${v('note')}"></label>${placeBtn(r)}${save(rec ? 'Save' : 'Add')}`;
  } else if (kind === 'curfew') f.innerHTML = `<h3>${rec ? 'Edit curfew' : 'Curfew'}</h3>
      <div class="row"><label>Area<input id="c_area" value="${v('area')}" placeholder="City of Crandall; areas north of FM 148"></label>${areaSel(r.areaId).replace('p_area', 'c_aid')}</div>
      <div class="row three"><label>Daily from<input id="c_s" type="time" value="${v('start') || '20:00'}"></label><label>To<input id="c_e" type="time" value="${v('end') || '06:00'}"></label><label>Order no.<input id="c_ord" value="${v('order')}" placeholder="County Judge order 2026-04"></label></div>
      <div class="row three"><label>Issued by<input id="c_auth" value="${v('authority')}" placeholder="County Judge; Mayor"></label><label>Starts<input id="c_from" type="datetime-local" value="${r.from ? esc(localInput(r.from)) : ''}"></label><label>Ends<input id="c_until" type="datetime-local" value="${r.until ? esc(localInput(r.until)) : ''}"></label></div>
      <div class="row"><label>Exempt<input id="c_ex" value="${v('exempt')}" placeholder="Emergency workers, utility crews, people going to or from work"></label><label>Notes<input id="c_note" value="${v('note')}"></label></div>${save(rec ? 'Save' : 'Add curfew')}`;
  else if (kind === 'sec') f.innerHTML = `<h3>${rec ? 'Edit' : 'Security incident'}</h3>
      <div class="row three"><label>Kind<select id="s_kind">${opts(SEC_KINDS, r.kind || 'looting')}</select></label><label>How many<input id="s_n" type="number" min="1" step="1" value="${v('count') || 1}"></label><label>Arrests<input id="s_arr" type="number" min="0" step="1" value="${v('arrests')}"></label></div>
      <div class="row three"><label>Where<input id="s_where" value="${v('where')}" placeholder="Block or business, not a home address" autocomplete="off"></label><label>When<input id="s_at" type="datetime-local" value="${esc(localInput(r.at || Date.now()))}"></label><label>Agency<input id="s_ag" list="agNames" value="${v('agency')}"></label></div>
      <div class="row"><label>Case or report no.<input id="s_case" value="${v('caseNo')}"></label><label>Notes<input id="s_note" value="${v('note')}" placeholder="No names: keep them in the records system"></label></div>${placeBtn(r)}${save(rec ? 'Save' : 'Add')}`;
  else if (kind === 'unit') { const req = !rec && target === 'req'; f.innerHTML = `<h3>${rec ? `Edit ${esc(r.agency)}` : req ? 'Request to the state' : 'Agency or unit'}</h3>
      <div class="row three"><label>Agency or unit<input id="u_ag" list="agNames" value="${v('agency')}" placeholder="${req ? 'DPS Highway Patrol' : 'Kaufman County SO'}" autocomplete="off"></label><label>Kind<select id="u_kind">${opts(LE_KINDS, r.kind || (req ? 'dps' : 'sheriff'), x => x)}</select></label><label>Status<select id="u_st">${opts(LE_STATUS, r.status || (req ? 'requested' : 'committed'))}</select></label></div>
      <div class="row three"><label>Officers<input id="u_off" type="number" min="0" step="1" value="${v('officers')}"></label><label>Shift<select id="u_sh">${opts(SHIFTS, r.shift || 'day', x => x)}</select></label><label>Request or mission no.<input id="u_no" value="${v('reqNo')}" placeholder="STAR or TDEM no."></label></div>
      <div class="row"><label>Assigned to<input id="u_as" value="${v('assignment')}" placeholder="TCPs on US 175; shelter security"></label><label>Contact<input id="u_con" value="${v('contact')}" placeholder="Supervisor and phone"></label></div>
      <label>Notes<input id="u_note" value="${v('note')}"></label>${save(rec ? 'Save' : 'Add')}`; }
  f.querySelector('input, select')?.focus();
}
function closeForm() { for (const k of FORMS) { $(`#f-${k}`).classList.add('hidden'); $(`#f-${k}`).innerHTML = ''; } S.form = null; S.edit = null; S.target = null; S.draft = null; setPlacing(false); drawMap(); }
function saveForm() {
  if (!needMe()) return;
  const val = (id) => $(`#${id}`)?.value.trim() ?? '', pos = S.draft ? { lat: S.draft.lat, lon: S.draft.lon } : {}, ex = { exercise: isEx() }, k = S.form;
  if (k === 'point') {
    const pk = S.edit ? store.get('pspoints', S.edit).kind : S.target;
    const rec = { name: val('p_name'), agency: val('p_ag'), officers: int(val('p_off')), need: int(val('p_need')) || null, staff: val('p_staff'), shiftHours: int(val('p_sh')) || null, shiftEnd: fromLocal($('#p_end').value), note: val('p_note'), ...pos };
    if (pk === 'post') rec.site = val('p_site');
    if (pk === 'tcp') rec.closureId = val('p_cl') || null; else if (pk !== 'post') rec.areaId = val('p_area') || null;
    if (pk === 'acp') { rec.allow = $$('[data-allow]').filter(x => x.checked).map(x => x.dataset.allow); rec.rules = val('p_rules'); }
    if (!rec.name) return toast(`Give the ${pk === 'patrol' ? 'zone' : 'location'}.`, true);
    const cl = closureOf(rec.closureId);
    if (rec.lat == null && cl?.lat != null && !S.edit) Object.assign(rec, { lat: cl.lat, lon: cl.lon });
    if (S.edit) store.put('pspoints', { id: S.edit, ...rec });
    else {
      const staffed = rec.officers > 0;
      if (staffed && !rec.shiftEnd) rec.shiftEnd = new Date(Date.now() + (rec.shiftHours || 12) * 3600000).toISOString();
      const p = store.put('pspoints', { incidentId: S.inc, kind: pk, n: nextN('pspoints', pk), status: staffed ? 'staffed' : 'planned', lat: null, lon: null, inBy: {}, turned: 0, by: me(), ...ex, ...rec }); S.open = p.id;
      log(`${POINT_KINDS[pk].label} ${tag(p)} at ${p.name}${p.agency ? `, ${p.agency}` : ''}: ${staffed ? `staffed with ${p.officers}${p.shiftEnd ? `, relief due ${clock(p.shiftEnd)}` : ''}` : 'planned, not staffed'}.`, { psPoint: p.id });
    }
  } else if (k === 'curfew') {
    const rec = { area: val('c_area'), areaId: val('c_aid') || null, start: val('c_s'), end: val('c_e'), order: val('c_ord'), authority: val('c_auth'), from: fromLocal($('#c_from').value), until: fromLocal($('#c_until').value), exempt: val('c_ex'), note: val('c_note') };
    if (!rec.area && rec.areaId) rec.area = areaOf(rec.areaId)?.name || '';
    if (!rec.area || !rec.start || !rec.end) return toast('Give the area and the hours.', true);
    if (S.edit) store.put('pscurfews', { id: S.edit, ...rec });
    else { const c = store.put('pscurfews', { incidentId: S.inc, by: me(), ...ex, ...rec }); log(`Curfew ordered: ${c.area}, ${c.start} to ${c.end} daily${c.order ? `, order ${c.order}` : ''}${c.authority ? ` by ${c.authority}` : ''}${c.until ? `, until ${when(c.until)}` : ''}.`, { psCurfew: c.id }); }
  } else if (k === 'sec') {
    const rec = { kind: val('s_kind'), count: Math.max(1, int(val('s_n'))), arrests: int(val('s_arr')), where: val('s_where'), at: fromLocal($('#s_at').value) || now(), agency: val('s_ag'), caseNo: val('s_case'), note: val('s_note'), ...pos };
    if (S.edit) store.put('pssec', { id: S.edit, ...rec });
    else { const r = store.put('pssec', { incidentId: S.inc, lat: null, lon: null, by: me(), ...ex, ...rec }); log(`Security: ${r.count > 1 ? `${r.count} × ` : ''}${SEC_KINDS[r.kind].label.toLowerCase()}${r.where ? ` at ${r.where}` : ''}${r.arrests ? `, ${r.arrests} arrested` : ''}${r.caseNo ? ` (${r.caseNo})` : ''}.`, { psSec: r.id }); }
  } else if (k === 'permit') {
    if (!savePermit()) return;
  } else if (k === 'unit') {
    const rec = { agency: val('u_ag'), kind: val('u_kind'), status: val('u_st'), officers: int(val('u_off')), shift: val('u_sh'), reqNo: val('u_no'), assignment: val('u_as'), contact: val('u_con'), note: val('u_note') };
    if (!rec.agency) return toast('Name the agency or unit.', true);
    if (S.edit) { const u = store.get('psunits', S.edit); store.put('psunits', { id: S.edit, ...rec }); if (u.status !== rec.status) log(`${rec.agency} (${rec.officers} officers): ${LE_STATUS[rec.status].label.toLowerCase()}.`, { psUnit: u.id }); }
    else { const u = store.put('psunits', { incidentId: S.inc, n: nextN('psunits'), by: me(), requestedAt: rec.status === 'requested' ? now() : null, arrivedAt: ['committed', 'available'].includes(rec.status) ? now() : null, ...ex, ...rec }); log(rec.status === 'requested' ? `Requested ${rec.officers || ''} officers from ${rec.agency}${rec.reqNo ? ` (${rec.reqNo})` : ''}.` : `${rec.agency}: ${rec.officers} officers ${LE_STATUS[rec.status].label.toLowerCase()}, ${SHIFTS[rec.shift].toLowerCase()} shift.`, { psUnit: u.id }); }
  }
  closeForm(); render();
}

// ── map ─────────────────────────────────────────────────────────────────
const map = new maplibregl.Map({ container: 'map', style: buildStyle('dark'), center: [-96.45, 32.6], zoom: 10, attributionControl: { compact: true } });
map.addControl(new maplibregl.NavigationControl({ showCompass: true }), 'top-right');
map.addControl(new maplibregl.ScaleControl({ unit: 'imperial' }), 'bottom-right');
// + Facility: add a facility to the shared facilities register from this map.
attachAddFacility(map, { defaultCat: 'fire' });
autoSync();
let mapReady = false, fitted = false;
map.on('load', () => {
  for (const s of ['curf', 'sec', 'pts', 'draft']) map.addSource(s, { type: 'geojson', data: EMPTY });
  map.addLayer({ id: 'curf', type: 'fill', source: 'curf', paint: { 'fill-color': '#4cc9f0', 'fill-opacity': 0.08 } });
  map.addLayer({ id: 'curf-line', type: 'line', source: 'curf', paint: { 'line-color': '#4cc9f0', 'line-width': 2, 'line-dasharray': [3, 2] } });
  map.addLayer({ id: 'sec', type: 'circle', source: 'sec', paint: { 'circle-radius': 5, 'circle-color': ['get', 'color'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 1 } });
  map.addLayer({ id: 'pts', type: 'circle', source: 'pts', paint: { 'circle-radius': ['case', ['get', 'sel'], 11, 8], 'circle-color': ['get', 'color'], 'circle-stroke-color': ['case', ['get', 'acp'], '#fff', '#04070b'], 'circle-stroke-width': ['case', ['get', 'acp'], 2.5, 1.5] } });
  map.addLayer({ id: 'pts-lab', type: 'symbol', source: 'pts', layout: { 'text-field': ['get', 'tag'], 'text-size': 11, 'text-offset': [0, 1.3], 'text-anchor': 'top', 'text-font': ['Noto Sans Bold'] }, paint: { 'text-color': '#e6edf3', 'text-halo-color': '#04070b', 'text-halo-width': 1.5 } });
  map.addLayer({ id: 'draft', type: 'circle', source: 'draft', paint: { 'circle-radius': 9, 'circle-color': '#fff', 'circle-stroke-color': '#ff3b5c', 'circle-stroke-width': 3 } });
  addBoundaries(map, { before: 'curf' });
  layerPanel(map, { key: 'safety', groups: [
    { id: 'pts', label: 'Control points, posts and patrols', swatch: '#4cc9f0', layers: ['pts', 'pts-lab'], on: true },
    { id: 'sec', label: 'Security incidents', swatch: '#ff9f1c', layers: ['sec'], on: true },
    { id: 'curf', label: 'Curfew area', swatch: '#4cc9f0', layers: ['curf', 'curf-line'], on: true },
    ...BOUNDARY_GROUPS] });
  mapReady = true; drawMap();
});
const pt = (x, props) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [+x.lon, +x.lat] }, properties: { id: x.id, sel: S.open === x.id, ...props } });
const placed = (a) => a.filter(x => x.lat != null && isFinite(x.lat));
function drawMap() {
  if (!mapReady) return;
  const t = Date.now(), P = placed(points().filter(pointOpen)), X = placed(secs().filter(r => T24(r, t)));
  map.getSource('pts').setData({ type: 'FeatureCollection', features: P.map(p => pt(p, { color: pointLevel(p, t) >= 2 ? LVC[pointLevel(p, t)] : POINT_STATUS[p.status]?.color, acp: p.kind === 'acp', tag: tag(p) })) });
  map.getSource('sec').setData({ type: 'FeatureCollection', features: X.map(r => pt(r, { color: LVC[SEC_KINDS[r.kind]?.level || 1] })) });
  map.getSource('curf').setData({ type: 'FeatureCollection', features: curfews().filter(curfewOpen).map(c => areaOf(c.areaId)).filter(a => a?.geometry).map(a => ({ type: 'Feature', geometry: a.geometry, properties: {} })) });
  map.getSource('draft').setData(S.draft ? { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [S.draft.lon, S.draft.lat] }, properties: {} }] } : EMPTY);
  const all = [...P, ...X];
  if (!fitted && all.length) { fitted = true; const b = new maplibregl.LngLatBounds(); all.forEach(p => b.extend([+p.lon, +p.lat])); map.fitBounds(b, { padding: 80, maxZoom: 14, duration: 0 }); }
  $('#legend').innerHTML = `${['staffed', 'planned'].map(k => `<span><i style="background:${POINT_STATUS[k].color}"></i>${esc(POINT_STATUS[k].label)}</span>`).join('')}<span><i style="background:#ff3b5c"></i>Needs staff or relief</span><span><i style="background:#2ee6a6;outline:2px solid #fff"></i>Access control point</span>`;
}
const T24 = (r, t) => (Date.parse(r.at) || 0) > t - 72 * 3600000;
function setPlacing(on) { S.place = on; $('#placing').classList.toggle('hidden', !on); map.getCanvas().style.cursor = on ? 'crosshair' : ''; }
map.on('click', (e) => {
  if (S.place) { S.draft = { lat: e.lngLat.lat, lon: e.lngLat.lng }; setPlacing(false); const t = $('#placeTxt'); if (t) t.textContent = `${S.draft.lat.toFixed(5)}, ${S.draft.lon.toFixed(5)}`; drawMap(); return; }
  const f = map.queryRenderedFeatures(e.point, { layers: ['pts', 'sec'].filter(l => map.getLayer(l)) })[0];
  if (f) { const r = store.get(f.layer.id === 'sec' ? 'pssec' : 'pspoints', f.properties.id); setTab(f.layer.id === 'sec' || ['post', 'patrol'].includes(r?.kind) ? 'sec' : 'tcp'); S.open = f.properties.id; render(); document.querySelector(`[data-open="${f.properties.id}"]`)?.scrollIntoView({ block: 'center' }); }
});
for (const l of ['pts', 'sec']) { map.on('mouseenter', l, () => { if (!S.place) map.getCanvas().style.cursor = 'pointer'; }); map.on('mouseleave', l, () => { if (!S.place) map.getCanvas().style.cursor = ''; }); }
$('#bPlaceCancel').addEventListener('click', () => setPlacing(false));

// ── events ──────────────────────────────────────────────────────────────
function setTab(t) { S.tab = t; $$('[role=tab][data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === t)); $$('.pwtab').forEach(s => s.classList.toggle('hidden', s.id !== `tab-${t}`)); try { localStorage.setItem('emt:safetyTab', t); } catch { /* none */ } }
$('#inc').addEventListener('change', (e) => { S.inc = e.target.value || null; S.open = null; S.check = null; stopCam(); $('#ckBox').classList.add('hidden'); closeForm(); fitted = false; if (S.inc) store.saveSettings({ lastIncident: S.inc }); const u = new URL(location.href); if (S.inc) u.searchParams.set('incident', S.inc); history.replaceState(null, '', u); render(); });
$('#me').addEventListener('change', (e) => setCurrentUser(e.target.value.trim()));
$('#tFilter').addEventListener('change', renderPoints);
function relieve(id) {
  if (!needMe()) return;
  const p = store.get('pspoints', id), end = new Date(Date.now() + (+p.shiftHours || 12) * 3600000).toISOString();
  store.put('pspoints', { id, shiftEnd: end, status: 'staffed', relievedAt: now() });
  log(`${tag(p)} ${p.name} relieved; next relief due ${clock(end)}.`, { psPoint: id }); render();
}
document.addEventListener('change', (e) => {
  if (e.target.id === 'rp_zone') { $('#rp_zl').classList.toggle('hidden', e.target.value !== 'other'); return; }
  const d = e.target.dataset;
  if (d.pst) { if (!needMe()) { renderPoints(); return; } const p = store.get('pspoints', d.pst), st = e.target.value;
    store.put('pspoints', { id: p.id, status: st, ...(st === 'staffed' && (!p.shiftEnd || Date.parse(p.shiftEnd) < Date.now()) ? { shiftEnd: new Date(Date.now() + (+p.shiftHours || 12) * 3600000).toISOString() } : {}), ...(st === 'closed' ? { closedAt: now() } : {}) });
    log(`${tag(p)} ${p.name}: ${POINT_STATUS[st].label.toLowerCase()}.`, { psPoint: p.id }); later(); return; }
  if (d.ent) { if (!needMe()) { renderPoints(); return; } const p = store.get('pspoints', d.ent), x = int(e.target.value);
    if (d.k === 'turned') store.put('pspoints', { id: p.id, turned: x }); else store.put('pspoints', { id: p.id, inBy: { ...(p.inBy || {}), [d.k]: x } });
    const et = entryTotals(store.get('pspoints', p.id)); log(`${tag(p)} ${p.name} re-entry: ${N(et.in)} let in (${Object.entries(et.by).filter(([, c]) => c).map(([k, c]) => `${c} ${ENTRY[k].toLowerCase()}`).join(', ') || 'none'}), ${N(et.turned)} turned away.`, { psPoint: p.id }); later(); return; }
  if (d.ust) { if (!needMe()) { renderUnits(); return; } const u = store.get('psunits', d.ust), st = e.target.value;
    store.put('psunits', { id: u.id, status: st, ...(['committed', 'available'].includes(st) && !u.arrivedAt ? { arrivedAt: now() } : {}), ...(st === 'released' ? { releasedAt: now() } : {}) });
    log(`${u.agency} (${u.officers} officers): ${LE_STATUS[st].label.toLowerCase()}.`, { psUnit: u.id }); later(); }
});
document.addEventListener('click', (e) => {
  const tb = e.target.closest('[role=tab][data-tab]'); if (tb) return setTab(tb.dataset.tab);
  if (e.target.closest('[data-place]')) { setPlacing(true); return; }
  const add = e.target.closest('[data-add]')?.dataset.add;
  if (add) return POINT_KINDS[add] ? openForm('point', null, add) : add === 'req' ? openForm('unit', null, 'req') : openForm(add);
  if (e.target.closest('[data-save]')) return saveForm();
  if (e.target.closest('[data-cancel]')) return closeForm();
  const csv = e.target.closest('[data-csv]')?.dataset.csv; if (csv) return exportCsv(csv);
  const rl = e.target.closest('[data-relieve]')?.dataset.relieve; if (rl) return relieve(rl);
  const pp = e.target.closest('[data-pprint]')?.dataset.pprint; if (pp) return printPermits([pp]);
  const rv = e.target.closest('[data-prevoke]')?.dataset.prevoke; if (rv) return revoke(rv);
  if (e.target.closest('select, input, a, table, textarea, summary')) return;
  const card = e.target.closest('[data-open]');
  if (card && !e.target.closest('.cd') && !e.target.closest('.btns') && !e.target.closest('.psent')) { S.open = S.open === card.dataset.open ? null : card.dataset.open; render(); return; }
  const id = S.open; if (!id) return;
  const ed = e.target.dataset.edit; if (ed) return openForm(ed, store.get(COL[ed], id));
  if (e.target.closest('[data-lift]')) { if (!needMe()) return; const c = store.get('pscurfews', id); store.put('pscurfews', { id, liftedAt: now() }); log(`Curfew lifted: ${c.area}.`, { psCurfew: id }); render(); return; }
  if (e.target.closest('[data-pdel]')) { if (confirm('Remove this point? To show it is no longer needed, set it to Closed instead.')) { store.put('pspoints', { id, deletedAt: now() }); render(); } return; }
  if (e.target.closest('[data-sdel]')) { if (confirm('Remove this incident record?')) { store.put('pssec', { id, deletedAt: now() }); render(); } }
});
function exportCsv(kind) {
  if (!needInc()) return;
  let rows, name;
  const ptRows = (kinds) => { const R = [['Point', 'Kind', 'Location or zone', 'Site', 'Status', 'Agency', 'Officers', 'Needed', 'Units', 'Shift ends', 'Road closure', 'Area', 'Let through', 'Re-entry rules', ...Object.values(ENTRY).map(x => `In: ${x}`), 'Turned away', 'Lat', 'Lon', 'Notes', 'Exercise']];
    for (const p of points().filter(p => kinds.includes(p.kind))) { const et = entryTotals(p); R.push([tag(p), POINT_KINDS[p.kind].label, p.name, POST_SITES[p.site] || '', POINT_STATUS[p.status]?.label, p.agency, p.officers ?? '', +p.need || POINT_KINDS[p.kind].need, p.staff, p.shiftEnd || '', closureOf(p.closureId) ? placeOf(closureOf(p.closureId)) : '', areaOf(p.areaId)?.name || '', p.kind === 'acp' ? (p.allow || []).map(k => ENTRY[k]).join('; ') : '', p.rules || '', ...Object.keys(ENTRY).map(k => p.kind === 'acp' ? et.by[k] : ''), p.kind === 'acp' ? et.turned : '', p.lat ?? '', p.lon ?? '', p.note, p.exercise ? 'yes' : '']); }
    return R; };
  if (kind === 'tcp') { name = 'traffic_access_points'; rows = ptRows(['tcp', 'acp']); }
  if (kind === 'post') { name = 'security_posts_patrols'; rows = ptRows(['post', 'patrol']); }
  if (kind === 'curfew') { name = 'curfews'; rows = [['Area', 'Daily from', 'To', 'Order no.', 'Issued by', 'Starts', 'Ends', 'Lifted', 'Exempt', 'Notes', 'Exercise']]; for (const c of curfews()) rows.push([c.area, c.start, c.end, c.order, c.authority, c.from || '', c.until || '', c.liftedAt || '', c.exempt, c.note, c.exercise ? 'yes' : '']); }
  if (kind === 'sec') { name = 'security_incidents'; rows = [['When', 'Kind', 'Count', 'Arrests', 'Where', 'Agency', 'Case no.', 'Lat', 'Lon', 'Notes', 'Exercise']]; for (const r of secs()) rows.push([r.at, SEC_KINDS[r.kind]?.label, r.count, r.arrests || 0, r.where, r.agency, r.caseNo, r.lat ?? '', r.lon ?? '', r.note, r.exercise ? 'yes' : '']); }
  if (kind === 'permit') return download(`${fileBase()}_reentry_permits.csv`, permitsCsv(permits()), 'text/csv');
  if (kind === 'le') { name = 'law_enforcement'; rows = [['Agency or unit', 'Kind', 'Status', 'Officers', 'Shift', 'Request no.', 'Assigned to', 'Contact', 'Requested', 'Arrived', 'Released', 'Notes', 'Exercise']]; for (const u of units()) rows.push([u.agency, LE_KINDS[u.kind], LE_STATUS[u.status]?.label, u.officers, SHIFTS[u.shift], u.reqNo, u.assignment, u.contact, u.requestedAt || '', u.arrivedAt || '', u.releasedAt || '', u.note, u.exercise ? 'yes' : '']); }
  download(`${fileBase()}_${name}.csv`, rows.map(r => r.map(q).join(',')).join('\r\n'), 'text/csv');
}
$('#bStatus').addEventListener('click', () => {
  const box = $('#statusBox'); if (!box.classList.contains('hidden')) { box.classList.add('hidden'); return; }
  const txt = statusText({ incident: inc(), points: points(), curfews: curfews(), incidents: secs(), units: units() });
  box.innerHTML = `<h3>Public safety status</h3><textarea id="stTxt" rows="${Math.min(16, txt.split('\n').length + 1)}">${esc(txt)}</textarea><div class="btns"><button class="small" id="stCopy">Copy</button><button class="small primary-soft" id="stLog">Put on the log</button><button class="small ghost" id="stClose">Close</button></div>`;
  box.classList.remove('hidden');
});
$('#statusBox').addEventListener('click', async (e) => {
  if (e.target.id === 'stClose') $('#statusBox').classList.add('hidden');
  if (e.target.id === 'stCopy') { try { await navigator.clipboard.writeText($('#stTxt').value); toast('Copied.'); } catch { $('#stTxt').select(); toast('Select all and copy.', true); } }
  if (e.target.id === 'stLog') { if (!needMe()) return; store.put('log', { incidentId: S.inc, kind: 'report', text: $('#stTxt').value, at: now(), from: me(), fromPosition: positionOf(me(), S.inc) || '', esf: 13, exercise: isEx() }); toast('Public safety status is on the log.'); $('#statusBox').classList.add('hidden'); }
});
for (const c of ['pspoints', 'pscurfews', 'pssec', 'psunits', 'pspermits', 'closures', 'areas', 'incidents']) store.on(c, () => { if (c === 'incidents') renderIncidents(); later(); });
// Relief clocks and curfew hours move: redraw every minute.
setInterval(() => { if (!S.form) render(); }, 60000);

// ── start ───────────────────────────────────────────────────────────────
S.inc = new URLSearchParams(location.search).get('incident') || null;
try { const t = localStorage.getItem('emt:safetyTab'); if (['tcp', 'sec', 'le', 'rp'].includes(t)) setTab(t); } catch { /* none */ }
renderIncidents(); render();
