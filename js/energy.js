// Energy (ESF 12): customers without power by utility over time, critical
// facility power and restoration priority, generators with a fuel clock, fuel,
// and natural gas, pipeline and ERCOT grid conditions. Changes go on the
// incident log. The utility list is the agency's; everything else is per incident.
/* global maplibregl */
import * as store from './store.js';
import { esc } from './store.js';
import { mountShell } from './shell.js';
import { currentUser, setCurrentUser, directory, positionOf } from './messaging.js';
import { buildStyle } from './mapview.js';
import { when } from './when.js';
import { addBoundaries, BOUNDARY_GROUPS, layerPanel } from './maplayers.js';
import { loadFacilities, withRegister, updateFacility, onFacilities, autoSync } from './facilities.js';
import { attachAddFacility } from './addfacility.js';
import {
  UTIL_KINDS, COMMON_UTILITIES, outageNow, outageSeries, outageTrend,
  FAC_KINDS, POWER, fuelLeft, facLevel, facOrder,
  GEN_SOURCES, GEN_STATUS, genOpen, genHours, refuelDue, genLevel,
  FUEL_KINDS, FUEL_TYPES, STATION_STATUS, ORDER_STATUS, fuelOnHand, dieselPerDay,
  GAS_KINDS, GRID, gasOpen, gridNow, LINKS, statusText,
} from './energylib.js';

mountShell({ module: 'energy' });
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const S = { inc: null, tab: 'out', form: null, edit: null, target: null, open: null, place: false, draft: null };
function toast(msg, err, ms = 4500) { const t = $('#toast'); t.innerHTML = msg; t.classList.toggle('err', !!err); t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), ms); }
const me = () => currentUser();
const needMe = () => { if (me()) return true; toast('Type your name in "You are" first, so the entry is credited to you.', true); $('#me').focus(); return false; };
const needInc = () => { if (S.inc) return true; toast('Pick an incident first: outages, facilities and generators are kept with their incident.', true); return false; };
const incs = () => store.list('incidents').sort((a, b) => (a.status === 'closed') - (b.status === 'closed') || b.updatedAt.localeCompare(a.updatedAt));
const inc = () => S.inc && store.get('incidents', S.inc);
const isEx = () => !!inc()?.exercise;
const now = () => new Date().toISOString();
const int = (v) => Math.max(0, Math.round(+String(v ?? '').replace(/,/g, '') || 0));
const numOrNull = (v) => { const x = String(v ?? '').replace(/[,$]/g, '').trim(); return x === '' || !Number.isFinite(+x) ? null : +x; };
function download(name, text, type) { const u = URL.createObjectURL(new Blob([text], { type })); const l = document.createElement('a'); l.href = u; l.download = name; l.click(); setTimeout(() => URL.revokeObjectURL(u), 2000); }
const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
const fileBase = () => (inc()?.name || 'energy').replace(/[^\w-]+/g, '_');
const EMPTY = { type: 'FeatureCollection', features: [] };
const LVC = ['#3a4a5e', '#2ee6a6', '#ffd166', '#ff9f1c', '#ff3b5c'];
function log(text, extra = {}) { store.put('log', { incidentId: S.inc || null, kind: 'action', text, at: now(), from: me() || '', fromPosition: positionOf(me(), S.inc) || '', auto: true, esf: 12, exercise: isEx(), ...extra }); }
const pill = (c, label) => `<span class="ast" style="border-color:${c};color:${c}">${esc(label)}</span>`;
const N = (x) => Number(x || 0).toLocaleString('en-US');
const hrs = (h) => h == null ? '' : h < 1 ? `${Math.round(h * 60)} min` : `${h} h`;
const localInput = (t) => { const d = new Date(t); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
const fromLocal = (v) => v ? new Date(v).toISOString() : now();
let pend = null;
const later = () => { if (pend) return; pend = setTimeout(() => { pend = null; if (!S.form) render(); }, 0); };

// ── data ────────────────────────────────────────────────────────────────
const mine = (col) => S.inc ? store.list(col, r => r.incidentId === S.inc) : [];
const utils = () => store.list('utilities').sort((a, b) => a.name.localeCompare(b.name));
const reps = () => mine('enoutages');
// A facility checked here links to the facilities register by libId: its name and location come from there.
const facs = () => { const R = loadFacilities(); return mine('enfacs').map(r => withRegister(r, R)).sort(facOrder()); };
const gens = () => mine('engens').sort((a, b) => genOpen(b) - genOpen(a) || (a.n || 0) - (b.n || 0));
const fuel = () => mine('enfuel').sort((a, b) => (b.at || '').localeCompare(a.at || ''));
const gas = () => mine('engas').sort((a, b) => (b.at || '').localeCompare(a.at || ''));
const facName = (id) => { const r = store.get('enfacs', id); return r ? withRegister(r).name : ''; };
const nextN = (col) => store.list(col, r => r.incidentId === S.inc).length + 1;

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
  $('#links').innerHTML = `Outage and grid pages: ${[...LINKS, ...utils().filter(u => u.map && !LINKS.some(l => l.url === u.map)).map(u => ({ label: `${u.name} outage map`, url: u.map }))].map(l => `<a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.label)}</a>`).join(' · ')}`;
  renderUtils();
  if (!S.inc) { for (const id of ['#facs', '#gens', '#fuels', '#gases']) $(id).innerHTML = '<p class="hint">Create an incident on the Incident Log first.</p>'; $('#outChart').innerHTML = ''; $('#gridBar').innerHTML = ''; drawMap(); return; }
  renderGrid(); renderAlert(); renderTally(); renderChart(); renderFacs(); renderGens(); renderFuel(); renderGas(); drawMap();
}
function renderGrid() {
  const g = gridNow(gas()), x = g ? GRID[g.grid] : null;
  $('#gridBar').innerHTML = x ? `<div class="engrid" style="--c:${x.color}"><b>ERCOT: ${esc(x.label)}</b><span>${esc(g.note || '')}${g.note ? ' · ' : ''}as of ${esc(when(g.at))}</span></div>` : '';
}
function renderAlert() {
  const L = [], t = Date.now();
  for (const f of facs().filter(f => facLevel(f, t) >= 4)) L.push(`<span class="hzr">${esc(f.name)}: ${f.power === 'none' ? 'no power' : `${hrs(fuelLeft(f.fuelHours, f.fuelAt, t))} of generator fuel left`}</span>`);
  for (const g of gens().filter(g => genLevel(g, t) >= 4)) L.push(`<span class="hzr">Generator ${esc(g.name)}${g.facilityId ? ` at ${esc(facName(g.facilityId))}` : ''}: ${hrs(genHours(g, t))} of fuel left <button class="small" data-refuel="${g.id}">Refueled</button></span>`);
  for (const g of gens().filter(g => genOpen(g) && g.status === 'down')) L.push(`<span class="hza">Generator ${esc(g.name)} is down${g.facilityId ? ` at ${esc(facName(g.facilityId))}` : ''}</span>`);
  $('#enAlert').innerHTML = L.length ? `<div class="srpar hzalert">${L.join('')}</div>` : '';
}
function renderTally() {
  const o = outageNow(utils(), reps()), F = facs(), G = gens().filter(genOpen);
  $('#tTally').innerHTML = `<span class="t${o.out ? ' hot' : ''}" style="--c:#ff3b5c"><b>${N(o.out)}</b> customers out${o.pct != null ? ` (${o.pct}%)` : ''}</span><span class="t" style="--c:#ff3b5c"><b>${F.filter(f => f.power === 'none').length}</b> facilities no power</span><span class="t" style="--c:#ffd166"><b>${F.filter(f => f.power === 'generator').length}</b> on generator</span><span class="t" style="--c:#4cc9f0"><b>${G.filter(g => g.status === 'running').length}</b> generators running</span>`;
}
function renderUtils() {
  const U = utils(), o = outageNow(U, reps()), byU = new Map(o.rows.map(x => [x.u.id, x]));
  $('#tnOut').textContent = o.out ? `(${N(o.out)})` : '';
  $('#utils').innerHTML = [...U].sort((a, b) => (byU.get(b.id)?.out ?? -1) - (byU.get(a.id)?.out ?? -1) || a.name.localeCompare(b.name)).map(u => { const x = byU.get(u.id), on = S.open === u.id;
    const hist = reps().filter(r => r.utilityId === u.id).sort((a, b) => b.at.localeCompare(a.at));
    return `<div class="ccard${on ? ' on' : ''}" style="--c:${x?.out ? '#ff3b5c' : '#2ee6a6'}" data-open="${u.id}">
      <div class="ch"><div class="am"><b>${esc(u.name)}</b><span>${esc(UTIL_KINDS[u.kind] || '')}${u.served ? ` · ${N(u.served)} customers in the county` : ''}${u.liaison ? ` · ${esc(u.liaison)}` : ''}</span></div>${x ? pill(x.out ? '#ff3b5c' : '#2ee6a6', `${N(x.out)} out${x.pct != null ? ` (${x.pct}%)` : ''}`) : S.inc ? pill('#6b7a8c', 'No report') : ''}</div>
      ${x ? `<p class="srsub">${x.etr ? `Estimated restoration ${esc(x.etr)} · ` : ''}reported ${esc(when(x.r.at))}${x.r.by ? ` by ${esc(x.r.by)}` : ''}${x.r.area ? ` · ${esc(x.r.area)}` : ''}</p>` : ''}
      ${S.inc ? `<div class="btns"><button class="small primary-soft" data-rep="${u.id}">Report</button>${u.map ? `<a class="small btnlink" href="${esc(u.map)}" target="_blank" rel="noopener">Outage map</a>` : ''}</div>` : ''}
      ${on ? `<div class="cd">${hist.length ? `<table class="agtab"><tr><th>Reported</th><th>Out</th><th>Restoration</th><th>By</th></tr>${hist.slice(0, 12).map(r => `<tr><td>${esc(when(r.at))}</td><td>${N(r.out)}</td><td>${esc(r.etr || '')}</td><td>${esc(r.by || '')}</td></tr>`).join('')}</table>` : ''}${u.phone ? `<p class="meta">Liaison line: <a href="tel:${esc(u.phone)}">${esc(u.phone)}</a></p>` : ''}<div class="btns"><button class="small" data-uedit="${u.id}">Edit utility</button></div></div>` : ''}</div>`; }).join('')
    || `<p class="hint">No utilities yet. Add each utility that serves the county, or <button class="small" id="bCommon">start with common North Texas utilities</button> and remove the ones that do not.</p>`;
}
function renderChart() {
  const s = outageSeries(reps()), tr = outageTrend(s);
  if (s.length < 2) { $('#outChart').innerHTML = s.length ? '' : ''; return; }
  const W = 400, H = 90, P = 6, t0 = s[0].t, t1 = s.at(-1).t, mx = Math.max(1, tr.peak.out);
  const X = (t) => P + (t1 > t0 ? (t - t0) / (t1 - t0) : 0) * (W - 2 * P), Y = (v) => H - P - v / mx * (H - 2 * P);
  const d = s.map((p, i) => `${i ? 'L' : 'M'}${X(p.t).toFixed(1)},${Y(p.out).toFixed(1)}`).join('');
  $('#outChart').innerHTML = `<figure class="enchart"><figcaption><b>Customers without power</b><span>${N(s.at(-1).out)} now, ${tr.trend}; peak ${N(tr.peak.out)} at ${esc(when(new Date(tr.peak.t).toISOString()))}${tr.restoredPct != null ? `, ${tr.restoredPct}% restored since` : ''}</span></figcaption>
    <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Customers without power over time, from ${N(s[0].out)} to ${N(s.at(-1).out)}, peak ${N(tr.peak.out)}"><line x1="${P}" x2="${W - P}" y1="${H - P}" y2="${H - P}" class="base"/><path d="${d}" class="ln"/>${s.map(p => `<circle cx="${X(p.t).toFixed(1)}" cy="${Y(p.out).toFixed(1)}" r="4" class="pt"><title>${esc(when(new Date(p.t).toISOString()))}: ${N(p.out)} customers</title></circle>`).join('')}</svg>
    <div class="enaxis"><span>${esc(when(new Date(t0).toISOString()))}</span><span>${esc(when(new Date(t1).toISOString()))}</span></div></figure>`;
}
function renderFacs() {
  const F = facs(), f = $('#fFilter').value, t = Date.now(), need = F.filter(x => facLevel(x, t) >= 3).length;
  $('#tnFac').textContent = F.length ? `(${need ? `${need} need attention` : F.length})` : '';
  const L = F.filter(x => !f || (f === 'need' ? facLevel(x, t) >= 3 : x.power === f));
  $('#facs').innerHTML = L.map(facCard).join('') || `<p class="hint">${F.length ? 'None with that filter.' : 'No facilities yet. Bring in hospitals, water and wastewater plants, shelters, nursing homes, cell sites and more from the Facilities register, or add them by hand.'}</p>`;
}
function facCard(f) {
  const on = S.open === f.id, t = Date.now(), lv = facLevel(f, t), p = POWER[f.power] || POWER.unknown, h = fuelLeft(f.fuelHours, f.fuelAt, t), gs = gens().filter(g => g.facilityId === f.id && genOpen(g));
  return `<div class="ccard${on ? ' on' : ''}" style="--c:${LVC[lv]}" data-open="${f.id}">
    <div class="ch">${f.priority ? `<span class="an">${esc(f.priority)}</span>` : ''}<div class="am"><b>${esc(f.name)}</b><span>${esc(FAC_KINDS[f.kind]?.label || '')}${f.utility ? ` · ${esc(f.utility)}` : ''}</span></div>${f.exercise ? '<span class="ex">EX</span>' : ''}
      <select data-pw="${f.id}" aria-label="Power at ${esc(f.name)}">${Object.entries(POWER).map(([k, v]) => `<option value="${k}"${k === (f.power || 'unknown') ? ' selected' : ''}>${esc(v.label)}</option>`).join('')}</select></div>
    ${f.power === 'generator' ? `<div class="btns enfuelrow"><label>Fuel left (h)<input type="number" min="0" step="1" data-fh="${f.id}" value="${h ?? ''}" placeholder="?"></label>${h != null ? `<span class="${h < 12 ? 'warnl' : 'meta'}">${h < 12 ? 'Under 12 hours' : h < 24 ? 'Under a day' : ''}</span>` : gs.some(g => genHours(g, t) != null) ? '' : '<span class="meta">Ask how many hours of fuel</span>'}${gs.length ? `<span class="meta">${gs.map(g => `${esc(g.name)}${genHours(g, t) != null ? `: ${hrs(genHours(g, t))} of fuel` : ''}`).join(', ')}</span>` : ''}</div>` : ''}
    <p class="srsub">${esc(p.label)}${f.checkedAt ? ` · checked ${esc(when(f.checkedAt))}` : ''}${f.toUtilityAt ? ` · on the list to the utility ${esc(when(f.toUtilityAt))}` : ''}</p>
    ${on ? `<div class="cd">${f.contact ? `<p class="meta">Contact: ${esc(f.contact)}</p>` : ''}${f.note ? `<p class="meta">${esc(f.note)}</p>` : ''}<div class="btns"><button class="small" data-edit="fac">Edit, priority</button><button class="small ghost danger" data-fdel>Remove</button></div></div>` : ''}</div>`;
}
function renderGens() {
  const G = gens(), t = Date.now(), hot = G.filter(g => genLevel(g, t) >= 3).length;
  $('#tnGen').textContent = G.filter(genOpen).length ? `(${G.filter(genOpen).length}${hot ? `, ${hot} need fuel or repair` : ''})` : '';
  $('#gens').innerHTML = G.map(genCard).join('') || '<p class="hint">No generators yet. Add each one from request to return.</p>';
}
function genCard(g) {
  const t = Date.now(), st = GEN_STATUS[g.status] || GEN_STATUS.requested, h = genHours(g, t), due = refuelDue(g, t), lv = genLevel(g, t), on = S.open === g.id;
  return `<div class="ccard${on ? ' on' : ''}${genOpen(g) ? '' : ' re'}" style="--c:${lv >= 3 ? LVC[lv] : st.color}" data-open="${g.id}">
    <div class="ch"><span class="an">G${g.n}</span><div class="am"><b>${esc(g.name)}${g.kw ? ` · ${esc(g.kw)} kW` : ''}</b><span>${g.facilityId ? esc(facName(g.facilityId)) : esc(g.where || 'Not placed yet')} · ${esc(GEN_SOURCES[g.source] || '')}</span></div>${g.exercise ? '<span class="ex">EX</span>' : ''}
      <select data-gst="${g.id}" aria-label="Status of ${esc(g.name)}">${Object.entries(GEN_STATUS).map(([k, v]) => `<option value="${k}"${k === g.status ? ' selected' : ''}>${esc(v.label)}</option>`).join('')}</select></div>
    ${h != null ? `<div class="hzbar" aria-hidden="true"><i style="width:${Math.min(100, Math.round(h / Math.max(1, +g.fuelGal / +g.gph) * 100))}%;background:${LVC[Math.max(1, lv)]}"></i></div><p class="srsub${lv >= 3 ? ' warnl' : ''}">${hrs(h)} of fuel left · refuel by ${esc(when(due))} · ${esc(g.gph)} gal/h</p><div class="btns"><button class="small${lv >= 3 ? ' primary' : ''}" data-refuel="${g.id}">Refueled</button></div>` : g.status === 'running' ? '<p class="srsub">Give the tank size and burn rate in Edit to track fuel.</p>' : ''}
    ${on ? `<div class="cd"><p class="meta">${esc(FUEL_TYPES[g.fuel || 'diesel'])}${g.tank ? `, ${esc(g.tank)} gal tank` : ''}${g.reqNo ? ` · ${esc(g.reqNo)}` : ''}${g.fueledAt ? ` · last fueled ${esc(when(g.fueledAt))}` : ''}</p>${g.note ? `<p class="meta">${esc(g.note)}</p>` : ''}<div class="btns"><button class="small" data-edit="gen">Edit</button></div></div>` : ''}</div>`;
}
function renderFuel() {
  const R = fuel(), fo = fuelOnHand(R), burn = dieselPerDay(gens());
  $('#fuelTot').innerHTML = fo.sites.length || burn ? `<p class="meta enfuel">County fuel on hand: <b>${N(fo.by.diesel)}</b> gal diesel, <b>${N(fo.by.gasoline)}</b> gal gasoline${fo.by.propane ? `, <b>${N(fo.by.propane)}</b> gal propane` : ''}${burn ? ` · running generators burn <b>${N(burn)}</b> gal of diesel a day${fo.by.diesel ? `, about <b>${Math.floor(fo.by.diesel / burn * 10) / 10}</b> days on hand` : ''}` : ''}.</p>` : '';
  $('#fuels').innerHTML = R.map(r => {
    const on = S.open === r.id, c = r.kind === 'station' ? STATION_STATUS[r.status] : r.kind === 'order' ? ORDER_STATUS[r.status] : { label: 'Stock', color: '#4cc9f0' };
    const what = r.kind === 'stock' ? `${N(r.diesel)} gal diesel, ${N(r.gasoline)} gal gasoline${r.propane ? `, ${N(r.propane)} gal propane` : ''}` : r.kind === 'order' ? `${N(r.qty)} gal ${esc(FUEL_TYPES[r.fuel] || '').toLowerCase()}${r.vendor ? ` from ${esc(r.vendor)}` : ''}` : esc(r.note || '');
    return `<div class="ccard${on ? ' on' : ''}" style="--c:${c?.color || '#4cc9f0'}" data-open="${r.id}"><div class="ch"><div class="am"><b>${esc(r.site || r.where || FUEL_KINDS[r.kind])}</b><span>${esc(FUEL_KINDS[r.kind])} · ${what} · ${esc(when(r.at))}</span></div>${r.exercise ? '<span class="ex">EX</span>' : ''}
      ${r.kind === 'station' ? `<select data-fst="${r.id}" aria-label="Station status">${Object.entries(STATION_STATUS).map(([k, v]) => `<option value="${k}"${k === r.status ? ' selected' : ''}>${esc(v.label)}</option>`).join('')}</select>` : r.kind === 'order' ? `<select data-ost="${r.id}" aria-label="Order status">${Object.entries(ORDER_STATUS).map(([k, v]) => `<option value="${k}"${k === r.status ? ' selected' : ''}>${esc(v.label)}</option>`).join('')}</select>` : ''}</div>
      ${on ? `<div class="cd">${r.kind !== 'station' && r.note ? `<p class="meta">${esc(r.note)}</p>` : ''}<div class="btns"><button class="small" data-edit="fuel">Edit</button><button class="small ghost danger" data-fudel>Remove</button></div></div>` : ''}</div>`; }).join('') || '<p class="hint">No fuel records yet: county fuel stocks, gas stations open or out, and fuel orders.</p>';
}
function renderGas() {
  const G = gas(), open = G.filter(gasOpen).length;
  $('#tnGas').textContent = open ? `(${open})` : '';
  $('#gases').innerHTML = G.map(x => {
    const on = S.open === x.id, grid = x.kind === 'grid', c = grid ? GRID[x.grid]?.color : LVC[GAS_KINDS[x.kind]?.level || 2];
    return `<div class="ccard${on ? ' on' : ''}${grid || gasOpen(x) ? '' : ' re'}" style="--c:${c}" data-open="${x.id}"><div class="ch"><div class="am"><b>${grid ? `ERCOT: ${esc(GRID[x.grid]?.label || '')}` : esc(x.where || GAS_KINDS[x.kind].label)}</b><span>${esc(GAS_KINDS[x.kind].label)}${x.customers ? ` · ${N(x.customers)} customers` : ''}${x.operator ? ` · ${esc(x.operator)}` : ''} · ${esc(when(x.at))}</span></div>${x.exercise ? '<span class="ex">EX</span>' : ''}${!grid && x.closedAt ? pill('#6b7a8c', 'Closed') : ''}</div>
      ${x.note ? `<p class="srsub">${esc(x.note)}</p>` : ''}
      ${on ? `<div class="cd"><div class="btns"><button class="small" data-edit="gas">Edit</button>${!grid && !x.closedAt ? '<button class="small ghost" data-gclose>Close</button>' : ''}</div></div>` : ''}</div>`; }).join('') || '<p class="hint">Nothing yet. Record the ERCOT grid condition when it changes, and any gas outage, leak or pipeline incident.</p>';
}

// ── forms ───────────────────────────────────────────────────────────────
function placeBtn(r) { const has = S.draft || (r.lat != null ? { lat: r.lat, lon: r.lon } : null); return `<div class="pwplace"><button type="button" class="small" data-place>${has ? 'Move on map' : 'Place on map'}</button><span class="meta" id="placeTxt">${has ? `${(+has.lat).toFixed(5)}, ${(+has.lon).toFixed(5)}` : 'Not placed yet'}</span></div>`; }
const opts = (o, cur, lab = (x) => x.label ?? x) => Object.entries(o).map(([k, x]) => `<option value="${k}"${String(k) === String(cur) ? ' selected' : ''}>${esc(lab(x))}</option>`).join('');
const FORMS = ['util', 'rep', 'fac', 'gen', 'fuel', 'gas'];
const COL = { fac: 'enfacs', gen: 'engens', fuel: 'enfuel', gas: 'engas' };
function openForm(kind, rec = null, target = null) {
  if (kind !== 'util' && !needInc()) return;
  closeForm(); S.form = kind; S.edit = rec?.id || null; S.target = target; S.draft = null;
  const f = $(`#f-${kind}`); f.classList.remove('hidden');
  const r = rec || {}, v = (k) => esc(r[k] ?? '');
  const save = (t) => `<div class="btns"><button class="primary" data-save>${t}</button><button class="ghost" data-cancel>Cancel</button></div>`;
  if (kind === 'util') f.innerHTML = `<h3>${rec ? `Edit ${esc(r.name)}` : 'Utility'}</h3>
      <div class="row"><label>Name<input id="u_name" value="${v('name')}" autocomplete="off"></label><label>Kind<select id="u_kind">${opts(UTIL_KINDS, r.kind || 'coop', x => x)}</select></label></div>
      <div class="row"><label>Customers in the county<input id="u_srv" type="number" min="0" step="1" value="${v('served')}"></label><label>Outage map link<input id="u_map" type="url" value="${v('map')}" placeholder="https://"></label></div>
      <div class="row"><label>EOC liaison<input id="u_lia" value="${v('liaison')}"></label><label>Liaison or emergency line<input id="u_ph" type="tel" value="${v('phone')}"></label></div>${save(rec ? 'Save' : 'Add utility')}${rec ? '<div class="btns"><button class="small ghost danger" data-udel>Remove utility</button></div>' : ''}`;
  else if (kind === 'rep') { const U = utils(); f.innerHTML = `<h3>Outage report</h3>
      <div class="row"><label>Utility<select id="r_u">${U.map(u => `<option value="${u.id}"${u.id === target ? ' selected' : ''}>${esc(u.name)}</option>`).join('')}</select></label><label>Customers without power<input id="r_out" type="number" min="0" step="1" inputmode="numeric"></label></div>
      <div class="row"><label>As of<input id="r_at" type="datetime-local" value="${esc(localInput(Date.now()))}"></label><label>Estimated restoration<input id="r_etr" placeholder="Most by 11 pm Tue; 3 to 5 days"></label></div>
      <label>Areas hardest hit<input id="r_area" placeholder="North of US 175; Talty"></label>${save('Add report')}`; if (!U.length) { closeForm(); toast('Add the utility first.', true); } }
  else if (kind === 'fac') f.innerHTML = `<h3>${rec ? `Edit ${esc(r.name)}` : 'Critical facility'}</h3>
      <div class="row"><label>Name<input id="c_name" value="${v('name')}" autocomplete="off"></label><label>Kind<select id="c_kind">${opts(FAC_KINDS, r.kind || 'water')}</select></label></div>
      <div class="row three"><label>Restoration priority<input id="c_pri" type="number" min="1" step="1" value="${v('priority')}" placeholder="1 = first"></label><label>Utility<input id="c_util" list="utilNames" value="${v('utility')}"><datalist id="utilNames">${utils().map(u => `<option>${esc(u.name)}</option>`).join('')}</datalist></label><label>Generator size needed (kW)<input id="c_kw" type="number" min="0" step="1" value="${v('kwNeed')}"></label></div>
      <div class="row"><label>Contact<input id="c_con" value="${v('contact')}" placeholder="Plant operator and phone"></label><label>Notes<input id="c_note" value="${v('note')}" placeholder="Transfer switch and 480 V hookup; 2 pumps"></label></div>${placeBtn(r)}${save(rec ? 'Save' : 'Add facility')}`;
  else if (kind === 'gen') f.innerHTML = `<h3>${rec ? `Edit ${esc(r.name)}` : 'Generator'}</h3>
      <div class="row three"><label>Name or unit number<input id="g_name" value="${v('name')}" placeholder="County gen 3; TDEM 250 kW" autocomplete="off"></label><label>Size (kW)<input id="g_kw" type="number" min="0" step="1" value="${v('kw')}"></label><label>Source<select id="g_src">${opts(GEN_SOURCES, r.source || 'county', x => x)}</select></label></div>
      <div class="row"><label>At facility<select id="g_fac"><option value="">None</option>${facs().map(x => `<option value="${x.id}"${x.id === r.facilityId ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label><label>Or where<input id="g_where" value="${v('where')}"></label></div>
      <div class="row three"><label>Fuel<select id="g_fuel">${opts(FUEL_TYPES, r.fuel || 'diesel', x => x)}</select></label><label>Tank (gal)<input id="g_tank" type="number" min="0" step="any" value="${v('tank')}"></label><label>Burn (gal/h)<input id="g_gph" type="number" min="0" step="any" value="${v('gph')}" placeholder="About 7 for 100 kW at load"></label></div>
      <div class="row"><label>Request or mission no.<input id="g_no" value="${v('reqNo')}"></label><label>Notes<input id="g_note" value="${v('note')}"></label></div>${save(rec ? 'Save' : 'Add generator')}`;
  else if (kind === 'fuel') { const k = r.kind || target; f.innerHTML = `<h3>${rec ? 'Edit' : FUEL_KINDS[k]}</h3>
      ${k === 'stock' ? `<div class="row"><label>Site<input id="u_site" value="${v('site')}" placeholder="County barn, Precinct 2"></label><label>As of<input id="u_at" type="datetime-local" value="${esc(localInput(r.at || Date.now()))}"></label></div><div class="row three"><label>Diesel (gal)<input id="u_d" type="number" min="0" step="any" value="${v('diesel')}"></label><label>Gasoline (gal)<input id="u_g" type="number" min="0" step="any" value="${v('gasoline')}"></label><label>Propane (gal)<input id="u_p" type="number" min="0" step="any" value="${v('propane')}"></label></div>`
      : k === 'station' ? `<div class="row"><label>Station<input id="u_site" value="${v('site')}" placeholder="Buc-ee's, I-20; QT, US 175"></label><label>Status<select id="u_st">${opts(STATION_STATUS, r.status || 'open')}</select></label></div>`
      : `<div class="row three"><label>Gallons<input id="u_q" type="number" min="0" step="any" value="${v('qty')}"></label><label>Fuel<select id="u_fuel">${opts(FUEL_TYPES, r.fuel || 'diesel', x => x)}</select></label><label>Vendor<input id="u_ven" value="${v('vendor')}"></label></div><div class="row"><label>Deliver to<input id="u_site" value="${v('site')}"></label><label>Status<select id="u_st">${opts(ORDER_STATUS, r.status || 'ordered')}</select></label></div>`}
      <label>Notes<input id="u_note" value="${v('note')}"></label>${k !== 'order' ? placeBtn(r) : ''}${save(rec ? 'Save' : 'Add')}`; }
  else if (kind === 'gas') { const k = r.kind || target; f.innerHTML = `<h3>${rec ? 'Edit' : k === 'grid' ? 'ERCOT grid condition' : 'Gas or pipeline'}</h3>
      ${k === 'grid' ? `<div class="row"><label>Condition<select id="x_grid">${opts(GRID, r.grid || 'conserve')}</select></label><label>As of<input id="x_at" type="datetime-local" value="${esc(localInput(r.at || Date.now()))}"></label></div><label>Notes<input id="x_note" value="${v('note')}" placeholder="Conservation appeal 6 to 9 pm; reserves low"></label>`
      : `<div class="row"><label>Kind<select id="x_kind">${opts(Object.fromEntries(Object.entries(GAS_KINDS).filter(([x]) => x !== 'grid')), r.kind || 'leak')}</select></label><label>Where<input id="x_where" value="${v('where')}" autocomplete="off"></label></div><div class="row"><label>Customers affected<input id="x_cust" type="number" min="0" step="1" value="${v('customers')}"></label><label>Operator or utility<input id="x_op" value="${v('operator')}" placeholder="Atmos Energy; Energy Transfer"></label></div><label>Notes<input id="x_note" value="${v('note')}" placeholder="RRC notified 14:10, incident no."></label>${placeBtn(r)}`}${save(rec ? 'Save' : 'Add')}`; }
  f.querySelector('input, select')?.focus();
}
function closeForm() { for (const k of FORMS) { $(`#f-${k}`).classList.add('hidden'); $(`#f-${k}`).innerHTML = ''; } S.form = null; S.edit = null; S.target = null; S.draft = null; setPlacing(false); drawMap(); }
function saveForm() {
  if (!needMe()) return;
  const val = (id) => $(`#${id}`)?.value.trim() ?? '', pos = S.draft ? { lat: S.draft.lat, lon: S.draft.lon } : {}, ex = { exercise: isEx() }, k = S.form;
  if (k === 'util') {
    const rec = { name: val('u_name'), kind: val('u_kind'), served: int(val('u_srv')) || null, map: /^https?:\/\//.test(val('u_map')) ? val('u_map') : '', liaison: val('u_lia'), phone: val('u_ph') };
    if (!rec.name) return toast('Name the utility.', true);
    if (S.edit) store.put('utilities', { id: S.edit, ...rec }); else store.put('utilities', rec);
  } else if (k === 'rep') {
    const u = store.get('utilities', val('r_u')), out = numOrNull(val('r_out'));
    if (!u || out == null) return toast('Pick the utility and give the customers without power.', true);
    const r = store.put('enoutages', { incidentId: S.inc, utilityId: u.id, out: Math.max(0, Math.round(out)), served: u.served || null, at: fromLocal($('#r_at').value), etr: val('r_etr'), area: val('r_area'), by: me(), ...ex });
    log(`${u.name}: ${N(r.out)} customers without power${u.served ? ` (${Math.round(r.out / u.served * 1000) / 10}%)` : ''}${r.etr ? `, estimated restoration ${r.etr}` : ''}.`, { enOutage: r.id });
  } else if (k === 'fac') {
    const rec = { name: val('c_name'), kind: val('c_kind'), priority: int(val('c_pri')) || null, utility: val('c_util'), kwNeed: int(val('c_kw')) || null, contact: val('c_con'), note: val('c_note'), ...pos };
    if (!rec.name) return toast('Name the facility.', true);
    if (S.edit) { const old = store.get('enfacs', S.edit); if (old?.libId) updateFacility(old.libId, { name: rec.name, ...pos }); store.put('enfacs', { id: S.edit, ...rec }); } else { const f = store.put('enfacs', { incidentId: S.inc, power: 'unknown', lat: null, lon: null, by: me(), ...ex, ...rec }); S.open = f.id; }
  } else if (k === 'gen') {
    const rec = { name: val('g_name'), kw: int(val('g_kw')) || null, source: val('g_src'), facilityId: val('g_fac') || null, where: val('g_where'), fuel: val('g_fuel'), tank: numOrNull(val('g_tank')), gph: numOrNull(val('g_gph')), reqNo: val('g_no'), note: val('g_note') };
    if (!rec.name) return toast('Name or number the generator.', true);
    if (S.edit) { const g = store.get('engens', S.edit); store.put('engens', { id: S.edit, ...rec, ...(g.fuelGal == null && rec.tank ? { fuelGal: rec.tank } : {}) }); }
    else { const g = store.put('engens', { incidentId: S.inc, n: nextN('engens'), status: 'requested', by: me(), fuelGal: rec.tank, ...ex, ...rec }); S.open = g.id; log(`Generator G${g.n} ${g.name}${g.kw ? ` (${g.kw} kW)` : ''} requested${g.facilityId ? ` for ${facName(g.facilityId)}` : ''}.`, { enGen: g.id }); }
  } else if (k === 'fuel') {
    const kind = S.edit ? store.get('enfuel', S.edit).kind : S.target;
    const rec = kind === 'stock' ? { site: val('u_site'), at: fromLocal($('#u_at').value), diesel: numOrNull(val('u_d')) || 0, gasoline: numOrNull(val('u_g')) || 0, propane: numOrNull(val('u_p')) || 0 }
      : kind === 'station' ? { site: val('u_site'), status: val('u_st') } : { qty: numOrNull(val('u_q')) || 0, fuel: val('u_fuel'), vendor: val('u_ven'), site: val('u_site'), status: val('u_st') };
    Object.assign(rec, { note: val('u_note'), ...pos });
    if (!rec.site && kind !== 'order') return toast('Name the site or station.', true);
    if (S.edit) store.put('enfuel', { id: S.edit, ...rec });
    else { const r = store.put('enfuel', { incidentId: S.inc, kind, at: now(), by: me(), lat: null, lon: null, ...ex, ...rec }); log(kind === 'stock' ? `Fuel on hand at ${r.site}: ${N(r.diesel)} gal diesel, ${N(r.gasoline)} gal gasoline.` : kind === 'station' ? `Gas station ${r.site}: ${STATION_STATUS[r.status].label.toLowerCase()}.` : `Fuel ordered: ${N(r.qty)} gal ${FUEL_TYPES[r.fuel].toLowerCase()}${r.vendor ? ` from ${r.vendor}` : ''}${r.site ? ` to ${r.site}` : ''}.`, { enFuel: r.id }); }
  } else if (k === 'gas') {
    const kind = S.edit ? store.get('engas', S.edit).kind : S.target;
    const rec = kind === 'grid' ? { grid: val('x_grid'), at: fromLocal($('#x_at').value), note: val('x_note') } : { kind: val('x_kind'), where: val('x_where'), customers: int(val('x_cust')) || null, operator: val('x_op'), note: val('x_note'), ...pos };
    if (S.edit) store.put('engas', { id: S.edit, ...rec });
    else { const r = store.put('engas', { incidentId: S.inc, kind, at: now(), by: me(), lat: null, lon: null, ...ex, ...rec }); log(kind === 'grid' ? `ERCOT grid: ${GRID[r.grid].label}${r.note ? ` (${r.note})` : ''}.` : `${GAS_KINDS[r.kind].label} at ${r.where || 'a marked location'}${r.customers ? `, ${N(r.customers)} customers` : ''}${r.operator ? ` (${r.operator})` : ''}.`, { enGas: r.id }); }
  }
  closeForm(); render();
}
const LIBMAP = { hospital: 'hospital', water: 'water', wastewater: 'wastewater', nursing: 'nursing', shelter: 'shelter', eoc: 'eoc', fire: 'fire', police: 'fire', ems: 'fire', telecom: 'telecom', fuel: 'fuel' };
function fromLibrary() {
  if (!needInc() || !needMe()) return;
  const have = new Set(facs().map(f => f.libId).filter(Boolean));
  // the usual categories, plus anything marked critical in the register (category 'other' then)
  const dial = (f) => f.cat === 'clinic' && /dialysis/i.test(`${f.name} ${f.notes || ''}`);
  const lib = loadFacilities().filter(f => f.cat !== 'steer' && !have.has(f.id) && (LIBMAP[f.cat] || dial(f) || f.critical));
  // the record links to the register by libId; the name and location here are only a fallback copy
  for (const f of lib) store.put('enfacs', { incidentId: S.inc, libId: f.id, name: f.name, kind: dial(f) ? 'dialysis' : LIBMAP[f.cat] || 'other', power: 'unknown', lat: f.lat ?? null, lon: f.lon ?? null, by: me(), exercise: isEx() });
  if (lib.length) log(`${lib.length} critical facilities added for power checks.`);
  toast(lib.length ? `${lib.length} facilities added. Check each one's power.` : 'No new hospitals, water or wastewater plants, shelters, nursing homes, public safety, telecom, fuel or other critical facilities in the Facilities register.');
  render();
}
function priorityList() {
  if (!needInc()) return;
  const box = $('#priBox'); if (!box.classList.contains('hidden')) { box.classList.add('hidden'); return; }
  const L = facs().filter(f => f.power !== 'utility'), byU = {};
  for (const f of L) (byU[f.utility || 'Utility not given'] ||= []).push(f);
  const txt = `Restoration priorities from the ${inc()?.name || ''} EOC, ${new Date().toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}:\n` + Object.entries(byU).map(([u, fs]) => `${u}:\n${fs.map((f, i) => `${f.priority || i + 1}. ${f.name} (${FAC_KINDS[f.kind]?.label || ''}), ${POWER[f.power].label.toLowerCase()}${f.power === 'generator' && f.fuelHours != null ? `, ${fuelLeft(f.fuelHours, f.fuelAt)} h fuel` : ''}${f.kwNeed ? `, needs ${f.kwNeed} kW` : ''}`).join('\n')}`).join('\n');
  box.innerHTML = `<h3>Priority list for the utility</h3><textarea id="priTxt" rows="${Math.min(14, txt.split('\n').length + 1)}">${esc(txt)}</textarea><div class="btns"><button class="small" id="priCopy">Copy</button><button class="small primary-soft" id="priSent">Mark as sent to the utility</button><button class="small ghost" id="priClose">Close</button></div>`;
  box.classList.remove('hidden');
}

// ── map ─────────────────────────────────────────────────────────────────
const map = new maplibregl.Map({ container: 'map', style: buildStyle('dark'), center: [-96.45, 32.6], zoom: 10, attributionControl: { compact: true } });
map.addControl(new maplibregl.NavigationControl({ showCompass: true }), 'top-right');
map.addControl(new maplibregl.ScaleControl({ unit: 'imperial' }), 'bottom-right');
let mapReady = false, fitted = false;
map.on('load', () => {
  for (const s of ['fuel', 'gas', 'fac', 'draft']) map.addSource(s, { type: 'geojson', data: EMPTY });
  map.addLayer({ id: 'fuel', type: 'circle', source: 'fuel', paint: { 'circle-radius': 6, 'circle-color': ['get', 'color'], 'circle-stroke-color': '#04070b', 'circle-stroke-width': 1 } });
  map.addLayer({ id: 'gas', type: 'circle', source: 'gas', paint: { 'circle-radius': 8, 'circle-color': ['get', 'color'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.5 } });
  map.addLayer({ id: 'fac', type: 'circle', source: 'fac', paint: { 'circle-radius': ['case', ['get', 'sel'], 11, 8], 'circle-color': ['get', 'color'], 'circle-stroke-color': ['case', ['get', 'gen'], '#ffd166', '#04070b'], 'circle-stroke-width': ['case', ['get', 'gen'], 3, 1.5] } });
  map.addLayer({ id: 'draft', type: 'circle', source: 'draft', paint: { 'circle-radius': 9, 'circle-color': '#fff', 'circle-stroke-color': '#ff3b5c', 'circle-stroke-width': 3 } });
  addBoundaries(map, { before: 'fuel' });
  layerPanel(map, { key: 'energy', groups: [
    { id: 'fac', label: 'Critical facilities (by power)', swatch: '#ff3b5c', layers: ['fac'], on: true },
    { id: 'gas', label: 'Gas leaks and pipeline incidents', swatch: '#ff9f1c', layers: ['gas'], on: true },
    { id: 'fuel', label: 'Fuel sites and stations', swatch: '#4cc9f0', layers: ['fuel'], on: true },
    ...BOUNDARY_GROUPS] });
  mapReady = true; drawMap();
});
const pt = (x, props) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [+x.lon, +x.lat] }, properties: { id: x.id, sel: S.open === x.id, ...props } });
const placed = (a) => a.filter(x => x.lat != null && isFinite(x.lat));
function drawMap() {
  if (!mapReady) return;
  const F = placed(facs()), G = placed(gas().filter(gasOpen)), U = placed(fuel().filter(r => r.kind !== 'order'));
  map.getSource('fac').setData({ type: 'FeatureCollection', features: F.map(f => pt(f, { color: (POWER[f.power] || POWER.unknown).color, gen: f.power === 'generator' })) });
  map.getSource('gas').setData({ type: 'FeatureCollection', features: G.map(x => pt(x, { color: LVC[GAS_KINDS[x.kind]?.level || 2] })) });
  map.getSource('fuel').setData({ type: 'FeatureCollection', features: U.map(r => pt(r, { color: r.kind === 'station' ? STATION_STATUS[r.status]?.color || '#4cc9f0' : '#4cc9f0' })) });
  map.getSource('draft').setData(S.draft ? { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [S.draft.lon, S.draft.lat] }, properties: {} }] } : EMPTY);
  const all = [...F, ...G, ...U];
  if (!fitted && all.length) { fitted = true; const b = new maplibregl.LngLatBounds(); all.forEach(p => b.extend([+p.lon, +p.lat])); map.fitBounds(b, { padding: 80, maxZoom: 13, duration: 0 }); }
  $('#legend').innerHTML = `${Object.values(POWER).map(p => `<span><i style="background:${p.color}"></i>${esc(p.label)}</span>`).join('')}<span><i style="background:#ff9f1c;outline:2px solid #fff"></i>Gas or pipeline</span>`;
}
function setPlacing(on) { S.place = on; $('#placing').classList.toggle('hidden', !on); map.getCanvas().style.cursor = on ? 'crosshair' : ''; }
map.on('click', (e) => {
  if (S.place) { S.draft = { lat: e.lngLat.lat, lon: e.lngLat.lng }; setPlacing(false); const t = $('#placeTxt'); if (t) t.textContent = `${S.draft.lat.toFixed(5)}, ${S.draft.lon.toFixed(5)}`; drawMap(); return; }
  const f = map.queryRenderedFeatures(e.point, { layers: ['fac', 'gas', 'fuel'].filter(l => map.getLayer(l)) })[0];
  if (f) { setTab({ fac: 'fac', gas: 'gas', fuel: 'gen' }[f.layer.id]); S.open = f.properties.id; render(); document.querySelector(`[data-open="${f.properties.id}"]`)?.scrollIntoView({ block: 'center' }); }
});
for (const l of ['fac', 'gas', 'fuel']) { map.on('mouseenter', l, () => { if (!S.place) map.getCanvas().style.cursor = 'pointer'; }); map.on('mouseleave', l, () => { if (!S.place) map.getCanvas().style.cursor = ''; }); }
$('#bPlaceCancel').addEventListener('click', () => setPlacing(false));

// ── events ──────────────────────────────────────────────────────────────
function setTab(t) { S.tab = t; $$('[role=tab][data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === t)); $$('.pwtab').forEach(s => s.classList.toggle('hidden', s.id !== `tab-${t}`)); try { localStorage.setItem('emt:energyTab', t); } catch { /* none */ } }
$('#inc').addEventListener('change', (e) => { S.inc = e.target.value || null; S.open = null; closeForm(); fitted = false; if (S.inc) store.saveSettings({ lastIncident: S.inc }); const u = new URL(location.href); if (S.inc) u.searchParams.set('incident', S.inc); history.replaceState(null, '', u); render(); });
$('#me').addEventListener('change', (e) => setCurrentUser(e.target.value.trim()));
$('#fFilter').addEventListener('change', renderFacs);
$('#bFromLib').addEventListener('click', fromLibrary);
$('#bPri').addEventListener('click', priorityList);
$('#priBox').addEventListener('click', async (e) => {
  if (e.target.id === 'priClose') $('#priBox').classList.add('hidden');
  if (e.target.id === 'priCopy') { try { await navigator.clipboard.writeText($('#priTxt').value); toast('Copied.'); } catch { $('#priTxt').select(); toast('Select all and copy.', true); } }
  if (e.target.id === 'priSent') { if (!needMe()) return; const t = now(); for (const f of facs().filter(f => f.power !== 'utility')) store.put('enfacs', { id: f.id, toUtilityAt: t }); log(`Restoration priority list sent to the utilities:\n${$('#priTxt').value}`); $('#priBox').classList.add('hidden'); toast('Recorded as sent.'); render(); }
});
function refuel(id) { if (!needMe()) return; const g = store.get('engens', id); store.put('engens', { id, fueledAt: now(), fuelGal: g.tank || g.fuelGal }); log(`Generator G${g.n} ${g.name} refueled${g.tank ? ` (${g.tank} gal tank)` : ''}.`, { enGen: id }); render(); }
document.addEventListener('change', (e) => {
  const d = e.target.dataset;
  if (d.pw) { if (!needMe()) { renderFacs(); return; } const f = store.get('enfacs', d.pw), p = e.target.value; store.put('enfacs', { id: f.id, power: p, checkedAt: now(), ...(p !== 'generator' ? { fuelHours: null, fuelAt: null } : {}) }); log(`${f.name}: ${POWER[p].label.toLowerCase()}.`, { enFac: f.id }); later(); return; }
  if (d.fh) { if (!needMe()) { renderFacs(); return; } const f = store.get('enfacs', d.fh), h = numOrNull(e.target.value); store.put('enfacs', { id: f.id, fuelHours: h, fuelAt: now(), checkedAt: now() }); if (h != null) log(`${f.name}: ${h} hours of generator fuel left.`, { enFac: f.id }); later(); return; }
  if (d.gst) { if (!needMe()) { renderGens(); return; } const g = store.get('engens', d.gst), st = e.target.value; store.put('engens', { id: g.id, status: st, ...(st === 'running' && !g.startedAt ? { startedAt: now(), fueledAt: g.fueledAt || now(), fuelGal: g.fuelGal ?? g.tank } : {}) });
    if (st === 'running' && g.facilityId) { const f = store.get('enfacs', g.facilityId); if (f && f.power !== 'generator') store.put('enfacs', { id: f.id, power: 'generator', checkedAt: now() }); }
    log(`Generator G${g.n} ${g.name}: ${GEN_STATUS[st].label.toLowerCase()}${g.facilityId ? ` at ${facName(g.facilityId)}` : ''}.`, { enGen: g.id }); later(); return; }
  if (d.fst || d.ost) { if (!needMe()) { renderFuel(); return; } const id = d.fst || d.ost, r = store.get('enfuel', id), st = e.target.value; store.put('enfuel', { id, status: st }); log(d.fst ? `Gas station ${r.site}: ${STATION_STATUS[st].label.toLowerCase()}.` : `Fuel order ${N(r.qty)} gal ${FUEL_TYPES[r.fuel]?.toLowerCase()}: ${ORDER_STATUS[st].label.toLowerCase()}.`, { enFuel: id }); later(); }
});
document.addEventListener('click', (e) => {
  const tb = e.target.closest('[role=tab][data-tab]'); if (tb) return setTab(tb.dataset.tab);
  if (e.target.closest('[data-place]')) { setPlacing(true); return; }
  if (e.target.id === 'bCommon') { for (const u of COMMON_UTILITIES) store.put('utilities', { ...u }); toast('Added. Remove any that do not serve the county, and give each one its customer count.'); render(); return; }
  const add = e.target.closest('[data-add]')?.dataset.add;
  if (add) return ['stock', 'station', 'order'].includes(add) ? openForm('fuel', null, add) : add === 'grid' || add === 'gasev' ? openForm('gas', null, add === 'grid' ? 'grid' : 'leak') : openForm(add);
  if (e.target.closest('[data-save]')) return saveForm();
  if (e.target.closest('[data-cancel]')) return closeForm();
  const csv = e.target.closest('[data-csv]')?.dataset.csv; if (csv) return exportCsv(csv);
  const rp = e.target.closest('[data-rep]')?.dataset.rep; if (rp) { if (!needMe()) return; return openForm('rep', null, rp); }
  const ue = e.target.closest('[data-uedit]')?.dataset.uedit; if (ue) return openForm('util', store.get('utilities', ue));
  if (e.target.closest('[data-udel]')) { const u = store.get('utilities', S.edit); if (confirm(`Remove ${u.name} from the utility list? Its outage reports stay on the log.`)) { store.put('utilities', { id: u.id, deletedAt: now() }); closeForm(); render(); } return; }
  const rf = e.target.closest('[data-refuel]')?.dataset.refuel; if (rf) return refuel(rf);
  if (e.target.closest('select, input, a, table, textarea')) return;
  const card = e.target.closest('[data-open]');
  if (card && !e.target.closest('.cd') && !e.target.closest('.btns')) { S.open = S.open === card.dataset.open ? null : card.dataset.open; render(); return; }
  const id = S.open; if (!id) return;
  const ed = e.target.dataset.edit; if (ed) return openForm(ed, store.get(COL[ed], id));
  if (e.target.closest('[data-gclose]')) { if (!needMe()) return; const x = store.get('engas', id); store.put('engas', { id, closedAt: now() }); log(`Closed: ${GAS_KINDS[x.kind].label.toLowerCase()} at ${x.where || 'a marked location'}.`, { enGas: id }); render(); return; }
  if (e.target.closest('[data-fdel]')) { if (confirm('Remove this facility from the power list?')) { store.put('enfacs', { id, deletedAt: now() }); render(); } return; }
  if (e.target.closest('[data-fudel]')) { if (confirm('Remove this fuel record?')) { store.put('enfuel', { id, deletedAt: now() }); render(); } }
});
function exportCsv(kind) {
  if (!needInc()) return;
  let rows, name;
  if (kind === 'out') { name = 'power_outages'; rows = [['Utility', 'Kind', 'As of', 'Customers out', 'Customers served', 'Percent out', 'Estimated restoration', 'Areas', 'Reported by', 'Exercise']]; for (const r of reps().sort((a, b) => a.at.localeCompare(b.at))) { const u = store.get('utilities', r.utilityId); rows.push([u?.name || '', UTIL_KINDS[u?.kind] || '', r.at, r.out, r.served || '', r.served ? Math.round(r.out / r.served * 1000) / 10 : '', r.etr, r.area, r.by, r.exercise ? 'yes' : '']); } }
  if (kind === 'fac') { name = 'critical_facility_power'; rows = [['Priority', 'Facility', 'Kind', 'Power', 'Fuel left (h)', 'Utility', 'Generator needed (kW)', 'Checked', 'Sent to utility', 'Lat', 'Lon', 'Contact', 'Notes', 'Exercise']]; for (const f of facs()) rows.push([f.priority || '', f.name, FAC_KINDS[f.kind]?.label, POWER[f.power]?.label, f.power === 'generator' ? fuelLeft(f.fuelHours, f.fuelAt) ?? '' : '', f.utility, f.kwNeed || '', f.checkedAt || '', f.toUtilityAt || '', f.lat ?? '', f.lon ?? '', f.contact, f.note, f.exercise ? 'yes' : '']); }
  if (kind === 'gen') { name = 'generators'; rows = [['No.', 'Name', 'kW', 'Source', 'Status', 'Facility', 'Where', 'Fuel', 'Tank (gal)', 'Burn (gal/h)', 'Fuel left (h)', 'Last fueled', 'Request no.', 'Notes', 'Exercise']]; for (const g of gens()) rows.push([g.n, g.name, g.kw || '', GEN_SOURCES[g.source], GEN_STATUS[g.status]?.label, facName(g.facilityId), g.where, FUEL_TYPES[g.fuel || 'diesel'], g.tank ?? '', g.gph ?? '', genHours(g) ?? '', g.fueledAt || '', g.reqNo, g.note, g.exercise ? 'yes' : '']); }
  if (kind === 'fuel') { name = 'fuel'; rows = [['Kind', 'Site or station', 'As of', 'Status', 'Diesel (gal)', 'Gasoline (gal)', 'Propane (gal)', 'Order (gal)', 'Order fuel', 'Vendor', 'Lat', 'Lon', 'Notes', 'Exercise']]; for (const r of fuel()) rows.push([FUEL_KINDS[r.kind], r.site, r.at, r.kind === 'station' ? STATION_STATUS[r.status]?.label : r.kind === 'order' ? ORDER_STATUS[r.status]?.label : '', r.diesel ?? '', r.gasoline ?? '', r.propane ?? '', r.qty ?? '', FUEL_TYPES[r.fuel] || '', r.vendor || '', r.lat ?? '', r.lon ?? '', r.note, r.exercise ? 'yes' : '']); }
  if (kind === 'gas') { name = 'gas_pipeline_grid'; rows = [['Kind', 'Condition or where', 'As of', 'Customers', 'Operator', 'Closed', 'Lat', 'Lon', 'Notes', 'Exercise']]; for (const x of gas()) rows.push([GAS_KINDS[x.kind].label, x.kind === 'grid' ? GRID[x.grid]?.label : x.where, x.at, x.customers ?? '', x.operator || '', x.closedAt || '', x.lat ?? '', x.lon ?? '', x.note, x.exercise ? 'yes' : '']); }
  download(`${fileBase()}_${name}.csv`, rows.map(r => r.map(q).join(',')).join('\r\n'), 'text/csv');
}
$('#bStatus').addEventListener('click', () => {
  const box = $('#statusBox'); if (!box.classList.contains('hidden')) { box.classList.add('hidden'); return; }
  const txt = statusText({ incident: inc(), utilities: utils(), reports: reps(), facs: facs(), gens: gens(), fuel: fuel(), gas: gas() });
  box.innerHTML = `<h3>Energy status</h3><textarea id="stTxt" rows="${Math.min(16, txt.split('\n').length + 1)}">${esc(txt)}</textarea><div class="btns"><button class="small" id="stCopy">Copy</button><button class="small primary-soft" id="stLog">Put on the log</button><button class="small ghost" id="stClose">Close</button></div>`;
  box.classList.remove('hidden');
});
$('#statusBox').addEventListener('click', async (e) => {
  if (e.target.id === 'stClose') $('#statusBox').classList.add('hidden');
  if (e.target.id === 'stCopy') { try { await navigator.clipboard.writeText($('#stTxt').value); toast('Copied.'); } catch { $('#stTxt').select(); toast('Select all and copy.', true); } }
  if (e.target.id === 'stLog') { if (!needMe()) return; store.put('log', { incidentId: S.inc, kind: 'report', text: $('#stTxt').value, at: now(), from: me(), fromPosition: positionOf(me(), S.inc) || '', esf: 12, exercise: isEx() }); toast('Energy status is on the log.'); $('#statusBox').classList.add('hidden'); }
});
attachAddFacility(map, { defaultCat: 'water' });
onFacilities(() => later());
autoSync();
for (const c of ['utilities', 'enoutages', 'enfacs', 'engens', 'enfuel', 'engas', 'incidents']) store.on(c, () => { if (c === 'incidents') renderIncidents(); later(); });
// Fuel clocks move: redraw every minute.
setInterval(() => { if (!S.form) render(); }, 60000);

// ── start ───────────────────────────────────────────────────────────────
S.inc = new URLSearchParams(location.search).get('incident') || null;
try { const t = localStorage.getItem('emt:energyTab'); if (['out', 'fac', 'gen', 'gas'].includes(t)) setTab(t); } catch { /* none */ }
renderIncidents(); render();
