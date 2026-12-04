// Transportation (ESF 1): vehicles and drivers, pickup points, and ride
// requests for people who cannot leave on their own, tracked to delivery.
// Vehicle hours run from check-in to release, for reimbursement.
import * as store from './store.js';
import { esc } from './store.js';
import { mountShell } from './shell.js';
import { currentUser, setCurrentUser, directory, positionOf } from './messaging.js';
import { areasOf, contains } from './areas.js';
import { loadFacilities, catOf } from './facilities.js';
import { when } from './when.js';
import { phoneInput, readPhone, fmtPhone, wirePhones } from './phone.js';

mountShell({ module: 'transport' });
wirePhones();
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const S = { inc: null, form: null, edit: null, open: null };
function toast(msg, err, ms = 4500) { const t = $('#toast'); t.innerHTML = msg; t.classList.toggle('err', !!err); t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), ms); }
const me = () => currentUser();
const who = () => ({ by: me(), position: positionOf(me(), S.inc) || '' });
const needMe = () => { if (me()) return true; toast('Type your name in "You are" first, so the entry is credited to you.', true); $('#me').focus(); return false; };
const incs = () => store.list('incidents').sort((a, b) => (a.status === 'closed') - (b.status === 'closed') || b.updatedAt.localeCompare(a.updatedAt));
const inc = () => S.inc && store.get('incidents', S.inc);
const now = () => new Date().toISOString();
function download(name, text, type) { const u = URL.createObjectURL(new Blob([text], { type })); const l = document.createElement('a'); l.href = u; l.download = name; l.click(); setTimeout(() => URL.revokeObjectURL(u), 2000); }
const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
const H = 3600000;
const hrs = (ms) => (ms / H).toFixed(1);

export const V_KINDS = ['School bus', 'Transit bus', 'Paratransit (lift)', 'Wheelchair van', 'Van', 'Coach bus', 'Other'];
export const V_STATUS = { available: { label: 'Available', color: '#2ee6a6' }, assigned: { label: 'Assigned', color: '#4cc9f0' }, oos: { label: 'Out of service', color: '#ff9f1c' }, released: { label: 'Released', color: '#6b7a8c' } };
export const R_STATUS = { waiting: { label: 'Waiting', color: '#ff3b5c' }, assigned: { label: 'Assigned', color: '#ffd166' }, picked: { label: 'Picked up', color: '#4cc9f0' }, delivered: { label: 'Delivered', color: '#2ee6a6' }, esf8: { label: 'Referred to ESF 8', color: '#c77dff' }, cancelled: { label: 'Cancelled', color: '#6b7a8c' } };
export const NEEDS = [['wc', 'Wheelchair'], ['mobility', 'Walker or cane'], ['oxygen', 'Oxygen (own supply)'], ['animal', 'Service animal'], ['pets', 'Pets'], ['lang', 'Language other than English'], ['deaf', 'Deaf or hard of hearing'], ['blind', 'Blind or low vision'], ['cog', 'Needs a companion']];
const DONE = ['delivered', 'cancelled', 'esf8'];

const vehs = () => S.inc ? store.list('vehicles', v => v.incidentId === S.inc).sort((a, b) => (a.status === 'released') - (b.status === 'released') || a.n - b.n) : [];
const picks = () => S.inc ? store.list('pickups', p => p.incidentId === S.inc).sort((a, b) => (b.open ? 1 : 0) - (a.open ? 1 : 0) || a.n - b.n) : [];
const rides = () => S.inc ? store.list('rides', r => r.incidentId === S.inc).sort((a, b) => DONE.includes(a.status) - DONE.includes(b.status) || a.n - b.n) : [];
const nextN = (col) => store.list(col, x => x.incidentId === S.inc).length + 1;
const vName = (v) => v ? `${v.unit || `V${v.n}`}${v.provider ? ` (${v.provider})` : ''}` : '';
const load = (v) => rides().filter(r => r.vehicleId === v.id && ['assigned', 'picked'].includes(r.status));
const seatsLeft = (v) => { const l = load(v); return { seats: (+v.seats || 0) - l.reduce((t, r) => t + (+r.people || 1), 0), wc: (+v.wc || 0) - l.reduce((t, r) => t + (+r.wc || 0), 0) }; };
const vHours = (v) => v.checkInAt ? (Date.parse(v.releasedAt || now()) - Date.parse(v.checkInAt)) : 0;
function log(text, extra = {}) { store.put('log', { incidentId: S.inc, kind: 'action', text, at: now(), from: me() || '', fromPosition: who().position, auto: true, esf: 1, exercise: !!inc()?.exercise, ...extra }); }

// ── render ──────────────────────────────────────────────────────────────
function renderIncidents() {
  const list = incs();
  $('#inc').innerHTML = list.length ? list.map(i => `<option value="${i.id}"${i.id === S.inc ? ' selected' : ''}>${esc(i.name || 'Untitled incident')}${i.exercise ? ' (exercise)' : ''}${i.status === 'closed' ? ' (closed)' : ''}</option>`).join('') : '<option value="">No incidents yet</option>';
  if (!list.some(i => i.id === S.inc)) S.inc = list[0]?.id || null;
  $('#me').value = me() || '';
  $('#dirNames').innerHTML = directory().names.map(n => `<option>${esc(n)}</option>`).join('');
  try { $('#destList').innerHTML = loadFacilities().filter(f => catOf(f.cat).refuge).map(f => `<option>${esc(f.name)}</option>`).join(''); } catch { /* facilities unavailable */ }
}
function render() {
  if (!S.inc) { $('#tally').innerHTML = '<p class="hint">Create an incident on the <a href="ops.html">Incident Log</a> first.</p>'; $('#rides').innerHTML = $('#vehs').innerHTML = $('#picks').innerHTML = $('#steer').innerHTML = ''; return; }
  const R = rides(), V = vehs(), open = R.filter(r => !DONE.includes(r.status)), wait = open.filter(r => r.status === 'waiting');
  const avail = V.filter(v => v.status === 'available' || v.status === 'assigned');
  const seat = avail.reduce((t, v) => t + Math.max(0, seatsLeft(v).seats), 0), wcs = avail.reduce((t, v) => t + Math.max(0, seatsLeft(v).wc), 0);
  const walk = picks().filter(p => p.open).reduce((t, p) => t + (+p.walkups || 0), 0);
  const ppl = wait.reduce((t, r) => t + (+r.people || 1), 0) + walk, wcw = wait.reduce((t, r) => t + (+r.wc || 0), 0);
  $('#tally').innerHTML = `<span class="t${wait.length ? ' hot' : ''}" style="--c:${R_STATUS.waiting.color}"><b>${ppl}</b> people waiting${wcw ? ` (${wcw} wheelchair${wcw === 1 ? '' : 's'})` : ''}</span>
    <span class="t" style="--c:${R_STATUS.assigned.color}"><b>${open.length - wait.length}</b> rides under way</span>
    <span class="t" style="--c:${R_STATUS.delivered.color}"><b>${R.filter(r => r.status === 'delivered').reduce((t, r) => t + (+r.people || 1), 0)}</b> people delivered</span>
    <span class="t" style="--c:${V_STATUS.available.color}"><b>${V.filter(v => v.status === 'available').length}</b> vehicles free · ${seat} seats, ${wcs} wheelchair spaces open</span>
    ${wcw > wcs ? `<span class="t hot" style="--c:#ff3b5c">Short ${wcw - wcs} wheelchair space${wcw - wcs === 1 ? '' : 's'}: request lift-equipped vehicles</span>` : ''}`;
  renderSteer();
  const done = $('#showDone').checked;
  $('#rides').innerHTML = R.filter(r => done || !DONE.includes(r.status)).map(rideCard).join('') || `<p class="hint">${R.length ? 'All requests are delivered or closed.' : 'No ride requests yet. Take one for each household or facility that cannot leave on its own.'}</p>`;
  $('#vehs').innerHTML = V.map(vehCard).join('') || '<p class="hint">No vehicles checked in. Add each bus, paratransit vehicle or van with its driver.</p>';
  $('#picks').innerHTML = picks().map(pickCard).join('') || '<p class="hint">No pickup points. Set fixed places for people without a ride, with water and restrooms if the wait may be long.</p>';
}
function renderSteer() {
  let fac = []; try { fac = loadFacilities().filter(f => f.cat === 'steer' && isFinite(f.lat)); } catch { /* none */ }
  const ar = areasOf(S.inc).filter(a => a.status === 'ordered' && a.action !== 'shelter');
  const rows = ar.map(a => { const s = fac.filter(f => contains(a.geometry, f.lon, f.lat)); return { a, n: s.length, people: s.reduce((t, f) => t + (+f.pop || 1), 0) }; }).filter(x => x.n);
  const tot = rows.reduce((t, x) => t + x.people, 0);
  $('#steer').innerHTML = rows.length ? `<div class="steerbox"><b>STEER:</b> ${rows.reduce((t, x) => t + x.n, 0)} registrants (${tot} people) inside ordered evacuation areas: ${rows.map(x => `${esc(x.a.name)} ${x.n}`).join(', ')}. Plan vehicles and accessible seats for them; names stay in the registry.</div>` : '';
}
function pill(st, map) { const s = map[st] || {}; return `<span class="ast" style="border-color:${s.color};color:${s.color}">${esc(s.label || st)}</span>`; }
function rideCard(r) {
  const on = S.open === r.id, v = r.vehicleId && store.get('vehicles', r.vehicleId), p = r.pickupId && store.get('pickups', r.pickupId);
  const needs = (r.needs || []).map(k => NEEDS.find(n => n[0] === k)?.[1]).filter(Boolean);
  const free = vehs().filter(x => x.status === 'available' || x.status === 'assigned');
  return `<div class="ccard${on ? ' on' : ''}${DONE.includes(r.status) ? ' re' : ''}" style="--c:${R_STATUS[r.status]?.color}" data-open="${r.id}">
    <div class="ch"><span class="an">R${r.n}</span><div class="am"><b>${esc(p ? `Pickup: ${p.name}` : r.addr || 'No address')}</b><span>${+r.people || 1} ${+r.people === 1 || !r.people ? 'person' : 'people'}${+r.wc ? ` · ${r.wc} wheelchair${+r.wc === 1 ? '' : 's'}` : ''}${needs.filter(n => n !== 'Wheelchair').length ? ` · ${esc(needs.filter(n => n !== 'Wheelchair').join(', '))}` : ''}${r.steer ? ' · STEER' : ''}${v ? ` · ${esc(vName(v))}` : ''}</span></div>${pill(r.status, R_STATUS)}</div>
    ${on ? `<div class="cd">
      <p>${r.who ? `<b>${esc(r.who)}</b>` : '<span class="faint">No name</span>'}${r.phone ? ` · <a href="tel:${esc(r.phone)}">${esc(fmtPhone(r.phone))}</a>` : ''}${p && r.addr ? ` · ${esc(r.addr)}` : ''}</p>
      ${r.dest ? `<p>To: ${esc(r.dest)}</p>` : ''}${r.note ? `<p class="meta">${esc(r.note)}</p>` : ''}
      <p class="meta">Requested ${esc(when(r.requestedAt))}${r.takenBy ? ` (taken by ${esc(r.takenBy)})` : ''}${r.assignedAt ? ` · assigned ${esc(when(r.assignedAt))}` : ''}${r.pickedAt ? ` · picked up ${esc(when(r.pickedAt))}` : ''}${r.deliveredAt ? ` · delivered ${esc(when(r.deliveredAt))}` : ''}</p>
      <div class="btns">
        ${r.status === 'waiting' || r.status === 'assigned' ? `<label class="inl">Vehicle<select data-assign>${`<option value="">${r.vehicleId ? 'Unassign' : 'Pick a vehicle'}</option>`}${free.map(x => { const sl = seatsLeft(x); return `<option value="${x.id}"${x.id === r.vehicleId ? ' selected' : ''}>${esc(vName(x))}: ${sl.seats} seats, ${sl.wc} wheelchair</option>`; }).join('')}</select></label>` : ''}
        ${r.status === 'assigned' ? '<button class="small primary-soft" data-r="picked">Picked up</button>' : ''}
        ${r.status === 'picked' ? '<button class="small primary-soft" data-r="delivered">Delivered</button>' : ''}
        ${!DONE.includes(r.status) ? '<button class="small" data-r="esf8" title="Needs medical transport">Refer to ESF 8</button><button class="small" data-r="edit">Edit</button><button class="small ghost" data-r="cancelled">Cancel request</button>' : '<button class="small ghost" data-r="reopen">Reopen</button>'}
      </div></div>` : ''}</div>`;
}
function vehCard(v) {
  const on = S.open === v.id, l = load(v), sl = seatsLeft(v);
  return `<div class="ccard${on ? ' on' : ''}${v.status === 'released' ? ' re' : ''}" style="--c:${V_STATUS[v.status]?.color}" data-open="${v.id}">
    <div class="ch"><span class="an">V${v.n}</span><div class="am"><b>${esc(v.unit || v.kind || 'Vehicle')}${v.provider ? ` · ${esc(v.provider)}` : ''}</b><span>${esc(v.kind || '')} · ${+v.seats || 0} seats${+v.wc ? `, ${v.wc} wheelchair` : ''}${l.length ? ` · ${l.length} ride${l.length === 1 ? '' : 's'}, ${sl.seats} seats left` : ''}${v.driver ? ` · ${esc(v.driver)}` : ''}</span></div>${pill(v.status, V_STATUS)}</div>
    ${on ? `<div class="cd">
      <p class="meta">${v.location ? `At ${esc(v.location)}. ` : ''}${v.phone ? `Driver phone <a href="tel:${esc(v.phone)}">${esc(fmtPhone(v.phone))}</a>. ` : ''}Checked in ${esc(when(v.checkInAt))}${v.releasedAt ? `, released ${esc(when(v.releasedAt))}` : ''}: ${hrs(vHours(v) + (+v.hoursBefore || 0))} hours.</p>
      ${l.length ? `<p class="meta">On board or assigned: ${l.map(r => `R${r.n} (${+r.people || 1}${+r.wc ? `, ${r.wc} wc` : ''}, ${R_STATUS[r.status].label.toLowerCase()})`).join('; ')}</p>` : ''}
      ${v.note ? `<p class="meta">${esc(v.note)}</p>` : ''}
      <div class="btns">${v.status === 'oos' ? '<button class="small" data-v="available">Back in service</button>' : v.status !== 'released' ? '<button class="small" data-v="oos">Out of service</button>' : ''}${v.status !== 'released' ? `<button class="small" data-v="edit">Edit</button><button class="small ghost" data-v="released"${l.length ? ' disabled title="Finish or reassign its rides first"' : ''}>Release</button>` : '<button class="small ghost" data-v="recheck">Check in again</button>'}</div>
    </div>` : ''}</div>`;
}
function pickCard(p) {
  const on = S.open === p.id, rs = rides().filter(r => r.pickupId === p.id && ['waiting', 'assigned'].includes(r.status));
  const waiting = rs.reduce((t, r) => t + (+r.people || 1), 0) + (+p.walkups || 0);
  const amen = [p.water && 'water', p.restrooms && 'restrooms', p.cooling && 'cooling or heat', p.accessible && 'accessible'].filter(Boolean);
  return `<div class="ccard${on ? ' on' : ''}${p.open ? '' : ' re'}" style="--c:${p.open ? '#4cc9f0' : '#6b7a8c'}" data-open="${p.id}">
    <div class="ch"><span class="an">P${p.n}</span><div class="am"><b>${esc(p.name)}</b><span>${esc([p.addr, amen.join(', ')].filter(Boolean).join(' · '))}</span></div><span class="ast">${p.open ? `${waiting} waiting` : 'Closed'}</span></div>
    ${on ? `<div class="cd">
      ${p.open ? `<label class="inl">Walk-ups waiting (no request)<input type="number" min="0" data-walk value="${+p.walkups || 0}" style="width:80px"></label>` : ''}
      ${p.note ? `<p class="meta">${esc(p.note)}</p>` : ''}
      <p class="meta">Opened ${esc(when(p.openedAt))}${p.closedAt && !p.open ? `, closed ${esc(when(p.closedAt))}` : ''}.</p>
      <div class="btns">${p.open ? '<button class="small" data-p="close">Close</button>' : '<button class="small" data-p="open">Reopen</button>'}<button class="small" data-p="edit">Edit</button></div>
    </div>` : ''}</div>`;
}

// ── forms ───────────────────────────────────────────────────────────────
const FORM_ID = { ride: '#fRide', veh: '#fVeh', pick: '#fPick' };
function openForm(kind, rec = null) {
  if (!S.inc) return toast('Pick an incident first.', true);
  for (const f of Object.values(FORM_ID)) { $(f).classList.add('hidden'); $(f).innerHTML = ''; }
  S.form = kind; S.edit = rec?.id || null;
  const f = $(FORM_ID[kind]); f.classList.remove('hidden');
  const r = rec || {}, v = (k) => esc(r[k] ?? '');
  if (kind === 'ride') {
    f.innerHTML = `<h3>${rec ? `Edit R${r.n}` : 'New ride request'}</h3>
      <div class="row"><label>Name or reference<input id="r_who" value="${v('who')}" placeholder="Household name, or facility" autocomplete="off"></label><label>Phone${phoneInput('r_phone', r.phone || '')}</label></div>
      <label>Pick up at<select id="r_pick"><option value="">Their address (door to door)</option>${picks().filter(p => p.open || p.id === r.pickupId).map(p => `<option value="${p.id}"${p.id === r.pickupId ? ' selected' : ''}>Pickup point: ${esc(p.name)}</option>`).join('')}</select></label>
      <label>Address<input id="r_addr" value="${v('addr')}" placeholder="Street, apartment, gate code" autocomplete="off"></label>
      <div class="row three"><label>People<input id="r_people" type="number" min="1" value="${r.people ?? 1}"></label><label>Wheelchairs<input id="r_wc" type="number" min="0" value="${r.wc ?? 0}"></label><label>Going to<input id="r_dest" list="destList" value="${v('dest')}" placeholder="Shelter"></label></div>
      <div class="needs">${NEEDS.filter(n => n[0] !== 'wc').map(([k, t]) => `<label class="chk"><input type="checkbox" data-need="${k}"${(r.needs || []).includes(k) ? ' checked' : ''}> ${t}</label>`).join('')}<label class="chk"><input type="checkbox" id="r_steer"${r.steer ? ' checked' : ''}> STEER registrant</label></div>
      <label>Notes<input id="r_note" value="${v('note')}" placeholder="Second floor, needs help on stairs"></label>
      <p class="hint">Needs a stretcher, a medic or hospital transfer? That is medical transport: save it, then Refer to ESF 8.</p>
      <div class="btns"><button class="primary" data-save>${rec ? 'Save' : 'Add request'}</button><button class="ghost" data-cancel>Cancel</button></div>`;
  } else if (kind === 'veh') {
    f.innerHTML = `<h3>${rec ? `Edit V${r.n}` : 'Check in a vehicle'}</h3>
      <div class="row"><label>Provider<input id="v_prov" value="${v('provider')}" placeholder="Crandall ISD, DART, county transit"></label><label>Unit or bus number<input id="v_unit" value="${v('unit')}" placeholder="Bus 14"></label></div>
      <div class="row three"><label>Type<select id="v_kind">${V_KINDS.map(k => `<option${k === r.kind ? ' selected' : ''}>${k}</option>`).join('')}</select></label><label>Seats<input id="v_seats" type="number" min="0" value="${r.seats ?? ''}"></label><label>Wheelchair spaces<input id="v_wc" type="number" min="0" value="${r.wc ?? 0}"></label></div>
      <div class="row"><label>Driver<input id="v_driver" value="${v('driver')}"></label><label>Driver phone${phoneInput('v_phone', r.phone || '')}</label></div>
      <label>Parked at<input id="v_loc" value="${v('location')}" placeholder="Staging: high school bus lot"></label>
      <label>Notes<input id="v_note" value="${v('note')}" placeholder="Mutual aid agreement, fuel card"></label>
      <div class="btns"><button class="primary" data-save>${rec ? 'Save' : 'Check in'}</button><button class="ghost" data-cancel>Cancel</button></div>`;
  } else {
    f.innerHTML = `<h3>${rec ? `Edit P${r.n}` : 'New pickup point'}</h3>
      <div class="row"><label>Name<input id="p_name" value="${v('name')}" placeholder="First Baptist Church parking lot"></label><label>Address<input id="p_addr" value="${v('addr')}"></label></div>
      <div class="needs">${[['water', 'Water'], ['restrooms', 'Restrooms'], ['cooling', 'Cooling or heat'], ['accessible', 'Accessible']].map(([k, t]) => `<label class="chk"><input type="checkbox" data-am="${k}"${r[k] ? ' checked' : ''}> ${t}</label>`).join('')}</div>
      <label>Notes<input id="p_note" value="${v('note')}" placeholder="Staffed by CERT; buses every 30 minutes"></label>
      <div class="btns"><button class="primary" data-save>${rec ? 'Save' : 'Open pickup point'}</button><button class="ghost" data-cancel>Cancel</button></div>`;
  }
  f.querySelector('input')?.focus();
}
function closeForm() { if (S.form) { $(FORM_ID[S.form]).classList.add('hidden'); $(FORM_ID[S.form]).innerHTML = ''; } S.form = null; S.edit = null; }
function saveForm() {
  if (!needMe()) return;
  const val = (id) => $(`#${id}`).value.trim(), ex = !!inc()?.exercise;
  if (S.form === 'ride') {
    const rec = { who: val('r_who'), phone: readPhone('r_phone'), pickupId: val('r_pick') || null, addr: val('r_addr'), people: Math.max(1, +val('r_people') || 1), wc: Math.max(0, +val('r_wc') || 0), dest: val('r_dest'), note: val('r_note'), steer: $('#r_steer').checked, needs: [...$$('[data-need]:checked').map(c => c.dataset.need), ...(+val('r_wc') > 0 ? ['wc'] : [])] };
    if (!rec.pickupId && !rec.addr) return toast('Give an address or a pickup point.', true);
    if (S.edit) { store.put('rides', { id: S.edit, ...rec }); toast('Request saved.'); }
    else { const r = store.put('rides', { incidentId: S.inc, n: nextN('rides'), status: 'waiting', requestedAt: now(), takenBy: me(), exercise: ex, ...rec }); S.open = r.id; toast(`R${r.n} added. Assign a vehicle when one is free.`); }
  } else if (S.form === 'veh') {
    const rec = { provider: val('v_prov'), unit: val('v_unit'), kind: val('v_kind'), seats: Math.max(0, +val('v_seats') || 0), wc: Math.max(0, +val('v_wc') || 0), driver: val('v_driver'), phone: readPhone('v_phone'), location: val('v_loc'), note: val('v_note') };
    if (!rec.seats && !rec.wc) return toast('How many seats or wheelchair spaces?', true);
    if (S.edit) { store.put('vehicles', { id: S.edit, ...rec }); toast('Vehicle saved.'); }
    else { const v = store.put('vehicles', { incidentId: S.inc, n: nextN('vehicles'), status: 'available', checkInAt: now(), checkedInBy: me(), exercise: ex, ...rec }); S.open = v.id; log(`Transportation: ${vName(v)} checked in (${v.kind}, ${v.seats} seats${v.wc ? `, ${v.wc} wheelchair` : ''})${v.driver ? `, driver ${v.driver}` : ''}.`, { vehicleId: v.id }); toast(`V${v.n} checked in. Its hours run until it is released.`); }
  } else if (S.form === 'pick') {
    const rec = { name: val('p_name'), addr: val('p_addr'), note: val('p_note'), ...Object.fromEntries($$('[data-am]').map(c => [c.dataset.am, c.checked])) };
    if (!rec.name) return toast('Name the pickup point.', true);
    if (S.edit) { store.put('pickups', { id: S.edit, ...rec }); toast('Pickup point saved.'); }
    else { const p = store.put('pickups', { incidentId: S.inc, n: nextN('pickups'), open: true, openedAt: now(), walkups: 0, exercise: ex, ...rec }); S.open = p.id; log(`Transportation: pickup point opened at ${p.name}${p.addr ? `, ${p.addr}` : ''}.`, { pickupId: p.id }); toast(`Pickup point ${esc(p.name)} opened and logged. Tell ESF 15 so the public knows.`); }
  }
  closeForm(); render();
}
/** A vehicle with no active rides goes back to available. */
function settle(vid) { const v = vid && store.get('vehicles', vid); if (v && v.status === 'assigned' && !load(v).length) store.put('vehicles', { id: v.id, status: 'available' }); }

// ── events ──────────────────────────────────────────────────────────────
$('#inc').addEventListener('change', (e) => { S.inc = e.target.value; S.open = null; closeForm(); store.saveSettings({ lastIncident: S.inc }); const u = new URL(location.href); u.searchParams.set('incident', S.inc); history.replaceState(null, '', u); render(); });
$('#me').addEventListener('change', (e) => setCurrentUser(e.target.value.trim()));
$('#showDone').addEventListener('change', render);
document.addEventListener('click', (e) => {
  const add = e.target.closest('[data-add]')?.dataset.add; if (add) return openForm(add);
  if (e.target.closest('[data-save]')) return saveForm();
  if (e.target.closest('[data-cancel]')) return closeForm();
  const card = e.target.closest('[data-open]');
  if (card && !e.target.closest('.cd')) { S.open = S.open === card.dataset.open ? null : card.dataset.open; render(); return; }
  const id = S.open; if (!id) return;
  const ra = e.target.dataset.r, va = e.target.dataset.v, pa = e.target.dataset.p;
  if (ra) {
    const r = store.get('rides', id); if (!r) return;
    if (ra === 'edit') return openForm('ride', r);
    if (!needMe()) return;
    if (ra === 'picked') store.put('rides', { id, status: 'picked', pickedAt: now() });
    else if (ra === 'delivered') { store.put('rides', { id, status: 'delivered', deliveredAt: now() }); settle(r.vehicleId); toast(`R${r.n} delivered${r.dest ? ` to ${esc(r.dest)}` : ''}.`); }
    else if (ra === 'cancelled') { const why = prompt(`Cancel R${r.n}? Reason (left on their own, no answer, duplicate):`); if (why === null) return; store.put('rides', { id, status: 'cancelled', note: [r.note, `Cancelled: ${why}`].filter(Boolean).join('. ') }); settle(r.vehicleId); }
    else if (ra === 'esf8') { store.put('rides', { id, status: 'esf8', referredAt: now() }); settle(r.vehicleId); log(`Transportation: ride request R${r.n} (${+r.people || 1} ${+r.people > 1 ? 'people' : 'person'}) needs medical transport; referred to ESF 8.`, { rideId: id }); toast(`R${r.n} referred to ESF 8 and logged. Tell the ESF 8 desk.`); }
    else if (ra === 'reopen') store.put('rides', { id, status: r.vehicleId ? 'assigned' : 'waiting' });
  } else if (va) {
    const v = store.get('vehicles', id); if (!v) return;
    if (va === 'edit') return openForm('veh', v);
    if (!needMe()) return;
    if (va === 'released') { if (load(v).length) return; store.put('vehicles', { id, status: 'released', releasedAt: now() }); log(`Transportation: ${vName(v)} released after ${hrs(Date.now() - Date.parse(v.checkInAt))} hours.`, { vehicleId: id }); }
    else if (va === 'recheck') { store.put('vehicles', { id, status: 'available', checkInAt: now(), releasedAt: null, hoursBefore: (+v.hoursBefore || 0) + vHours(v) }); log(`Transportation: ${vName(v)} checked in again.`, { vehicleId: id }); }
    else store.put('vehicles', { id, status: va === 'available' ? (load(v).length ? 'assigned' : 'available') : va });
  } else if (pa) {
    const p = store.get('pickups', id); if (!p) return;
    if (pa === 'edit') return openForm('pick', p);
    if (!needMe()) return;
    store.put('pickups', { id, open: pa === 'open', ...(pa === 'close' ? { closedAt: now(), walkups: 0 } : { openedAt: now() }) });
    log(`Transportation: pickup point ${pa === 'close' ? 'closed' : 'reopened'} at ${p.name}.`, { pickupId: id });
  }
});
document.addEventListener('change', (e) => {
  if (e.target.matches('[data-assign]')) {
    const r = store.get('rides', S.open); if (!r) return;
    const vid = e.target.value, v = vid && store.get('vehicles', vid);
    if (v) {
      const sl = seatsLeft(v);
      if (sl.seats < (+r.people || 1) || sl.wc < (+r.wc || 0)) { if (!confirm(`${vName(v)} has ${sl.seats} seats and ${sl.wc} wheelchair spaces left; R${r.n} needs ${+r.people || 1} and ${+r.wc || 0}. Assign anyway?`)) { render(); return; } }
      store.put('rides', { id: r.id, vehicleId: vid, status: 'assigned', assignedAt: now() });
      store.put('vehicles', { id: vid, status: 'assigned' });
      settle(r.vehicleId !== vid ? r.vehicleId : null);
      toast(`R${r.n} assigned to ${esc(vName(v))}.`);
    } else { store.put('rides', { id: r.id, vehicleId: null, status: 'waiting', assignedAt: null }); settle(r.vehicleId); }
  } else if (e.target.matches('[data-walk]')) store.put('pickups', { id: S.open, walkups: Math.max(0, +e.target.value || 0) });
});
$('#bCsvV').addEventListener('click', () => {
  if (!S.inc) return;
  const rows = [['No.', 'Provider', 'Unit', 'Type', 'Seats', 'Wheelchair spaces', 'Driver', 'Driver phone', 'Checked in', 'Released', 'Hours', 'Rides delivered', 'Status', 'Notes', 'Exercise']];
  for (const v of vehs().sort((a, b) => a.n - b.n)) rows.push([v.n, v.provider, v.unit, v.kind, v.seats, v.wc, v.driver, v.phone, v.checkInAt, v.releasedAt || '', hrs(vHours(v) + (+v.hoursBefore || 0)), rides().filter(r => r.vehicleId === v.id && r.status === 'delivered').length, V_STATUS[v.status]?.label, v.note, v.exercise ? 'yes' : '']);
  download(`${(inc().name || 'incident').replace(/[^\w-]+/g, '_')}_vehicle_hours.csv`, rows.map(r => r.map(q).join(',')).join('\r\n'), 'text/csv');
});
$('#bCsvR').addEventListener('click', () => {
  if (!S.inc) return;
  const rows = [['No.', 'Name or reference', 'Phone', 'Address', 'Pickup point', 'People', 'Wheelchairs', 'Needs', 'STEER', 'Going to', 'Status', 'Vehicle', 'Requested', 'Assigned', 'Picked up', 'Delivered', 'Taken by', 'Notes', 'Exercise']];
  for (const r of rides().sort((a, b) => a.n - b.n)) rows.push([`R${r.n}`, r.who, r.phone, r.addr, store.get('pickups', r.pickupId)?.name || '', r.people, r.wc, (r.needs || []).map(k => NEEDS.find(n => n[0] === k)?.[1]).join('; '), r.steer ? 'yes' : '', r.dest, R_STATUS[r.status]?.label, vName(store.get('vehicles', r.vehicleId)), r.requestedAt, r.assignedAt || '', r.pickedAt || '', r.deliveredAt || '', r.takenBy, r.note, r.exercise ? 'yes' : '']);
  download(`${(inc().name || 'incident').replace(/[^\w-]+/g, '_')}_ride_requests.csv`, rows.map(r => r.map(q).join(',')).join('\r\n'), 'text/csv');
});
for (const c of ['vehicles', 'pickups', 'rides', 'incidents', 'areas', 'facilities']) store.on(c, () => { if (c === 'incidents') renderIncidents(); if (!S.form) render(); });
setInterval(() => { if (!S.form && S.open && store.get('vehicles', S.open)) render(); }, 60000);

// ── start ───────────────────────────────────────────────────────────────
S.inc = new URLSearchParams(location.search).get('incident') || store.settings().lastIncident || null;
renderIncidents(); render();
