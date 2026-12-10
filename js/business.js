// Cross-Sector Business and Infrastructure (ESF 14): businesses (essential
// services first), infrastructure lifelines by provider, private sector
// liaison with offers of help and supply chain problems, and economic impact
// toward the SBA declaration. Changes go on the incident log. Business
// contacts are the agency's list; everything else is per incident.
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
  BIZ_KINDS, BIZ_STATUS, DAMAGE, isEssential, bizLevel, essentials, SECTORS, LIFE_STATUS, lifelinesNow, lifeLevel,
  OFFER_STATUS, OFFER_KINDS, COMMODITIES, SUPPLY_LEVEL, supplyOpen, offerOpen, SBA, econ, statusText,
} from './bizlib.js';

mountShell({ module: 'business' });
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const S = { inc: null, tab: 'biz', form: null, edit: null, target: null, open: null, place: false, draft: null };
function toast(msg, err, ms = 4500) { const t = $('#toast'); t.innerHTML = msg; t.classList.toggle('err', !!err); t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), ms); }
const me = () => currentUser();
const needMe = () => { if (me()) return true; toast('Type your name in "You are" first, so the entry is credited to you.', true); $('#me').focus(); return false; };
const needInc = () => { if (S.inc) return true; toast('Pick an incident first: businesses, lifelines and offers are kept with their incident.', true); return false; };
const incs = () => store.list('incidents').sort((a, b) => (a.status === 'closed') - (b.status === 'closed') || b.updatedAt.localeCompare(a.updatedAt));
const inc = () => S.inc && store.get('incidents', S.inc);
const isEx = () => !!inc()?.exercise;
const now = () => new Date().toISOString();
const int = (v) => Math.max(0, Math.round(+String(v ?? '').replace(/[,$]/g, '') || 0));
const numOrNull = (v) => { const x = String(v ?? '').replace(/[,$%]/g, '').trim(); return x === '' || !Number.isFinite(+x) ? null : +x; };
function download(name, text) { const u = URL.createObjectURL(new Blob([text], { type: 'text/csv' })); const l = document.createElement('a'); l.href = u; l.download = name; l.click(); setTimeout(() => URL.revokeObjectURL(u), 2000); }
const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
const fileBase = () => (inc()?.name || 'business').replace(/[^\w-]+/g, '_');
const EMPTY = { type: 'FeatureCollection', features: [] };
const LVC = ['#3a4a5e', '#2ee6a6', '#ffd166', '#ff9f1c', '#ff3b5c'];
function log(text, extra = {}) { store.put('log', { incidentId: S.inc || null, kind: 'action', text, at: now(), from: me() || '', fromPosition: positionOf(me(), S.inc) || '', auto: true, esf: 14, exercise: isEx(), ...extra }); }
const pill = (c, l) => `<span class="ast" style="border-color:${c};color:${c}">${esc(l)}</span>`;
const N = (x) => Number(Math.round(x || 0)).toLocaleString('en-US');
const USD = (x) => `$${N(x)}`;
const localInput = (t) => { const d = new Date(t); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
let pend = null;
const later = () => { if (pend) return; pend = setTimeout(() => { pend = null; if (!S.form) render(); }, 0); };

// ── data ────────────────────────────────────────────────────────────────
const mine = (col) => S.inc ? store.list(col, r => r.incidentId === S.inc) : [];
// A site checked here may link to the facilities register by libId: its name and location come from there.
const bizs = () => { const R = loadFacilities(); return mine('bizsites').map(r => withRegister(r, R)).sort((a, b) => bizLevel(b) - bizLevel(a) || isEssential(b) - isEssential(a) || a.name.localeCompare(b.name)); };
const lifeReps = () => mine('bizlife');
const offers = () => mine('bizoffers').sort((a, b) => offerOpen(b) - offerOpen(a) || (b.createdAt || '').localeCompare(a.createdAt || ''));
const supply = () => mine('bizsupply').sort((a, b) => supplyOpen(b) - supplyOpen(a) || (SUPPLY_LEVEL[b.level]?.level || 0) - (SUPPLY_LEVEL[a.level]?.level || 0));
const contacts = () => store.list('bizcontacts').sort((a, b) => a.org.localeCompare(b.org));
const econRec = () => mine('bizecon')[0] || null;
const homes = () => +econRec()?.homes || 0;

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
  for (const [id, pg] of [['#lnEnergy', 'energy.html'], ['#lnRoads', 'roads.html']]) $(id).href = `${pg}${S.inc ? `?incident=${S.inc}` : ''}`;
  renderContacts();
  if (!S.inc) { for (const id of ['#bizs', '#lifes', '#offers', '#supplies', '#econ']) $(id).innerHTML = '<p class="hint">Create an incident on the Incident Log first.</p>'; for (const id of ['#bzAlert', '#tTally', '#essTab']) $(id).innerHTML = ''; drawMap(); return; }
  renderAlert(); renderTally(); renderBiz(); renderLife(); renderOffers(); renderSupply(); renderEcon(); drawMap();
}
function renderAlert() {
  const L = [];
  for (const b of bizs().filter(b => isEssential(b) && b.status === 'closed')) L.push(`<span class="hza">${esc(b.name)} (${esc(BIZ_KINDS[b.kind].label.toLowerCase())}) is closed${b.reopen ? `, reopening ${esc(b.reopen)}` : ''}</span>`);
  for (const r of lifelinesNow(lifeReps()).filter(r => lifeLevel(r) >= 3)) L.push(`<span class="hzr">${esc(SECTORS[r.sector].label)} outage: ${esc(r.provider || 'provider not given')}${r.customers ? `, ${N(r.customers)} customers` : ''}</span>`);
  for (const s of supply().filter(s => supplyOpen(s) && s.level === 'critical')) L.push(`<span class="hzr">Critical shortage: ${esc(COMMODITIES[s.commodity])}</span>`);
  $('#bzAlert').innerHTML = L.length ? `<div class="srpar hzalert">${L.join('')}</div>` : '';
}
function renderTally() {
  const B = bizs(), E = B.filter(isEssential), LN = lifelinesNow(lifeReps()), e = econ(B, { homes: homes() });
  $('#tTally').innerHTML = `<span class="t" style="--c:#2ee6a6"><b>${E.filter(b => b.status === 'open').length}</b> of ${E.length} essential open</span><span class="t${B.some(b => b.status === 'closed') ? ' hot' : ''}" style="--c:#ff3b5c"><b>${e.closed}</b> businesses closed</span><span class="t" style="--c:#ff9f1c"><b>${LN.filter(r => r.status === 'outage').length}</b> lifeline outages</span><span class="t" style="--c:#c77dff"><b>${USD(e.loss)}</b> estimated losses</span>`;
}
function renderBiz() {
  const B = bizs(), f = $('#bFilter').value, es = essentials(B);
  $('#tnBiz').textContent = B.length ? `(${B.length})` : '';
  $('#essTab').innerHTML = Object.keys(es).length ? `<table class="agtab"><tr><th>Essential service</th><th>Open</th><th>Limited</th><th>Closed</th><th>Not checked</th></tr>${Object.entries(es).map(([k, c]) => `<tr><td>${esc(BIZ_KINDS[k].label)}</td><td>${c.open}</td><td>${c.limited}</td><td>${c.closed ? `<b>${c.closed}</b>` : 0}</td><td>${c.unknown}</td></tr>`).join('')}</table>` : '';
  const L = B.filter(b => !f || (f === 'ess' ? isEssential(b) : (b.status || 'unknown') === f));
  $('#bizs').innerHTML = L.map(b => { const st = BIZ_STATUS[b.status] || BIZ_STATUS.unknown, on = S.open === b.id, lv = bizLevel(b);
    return `<div class="ccard${on ? ' on' : ''}" style="--c:${lv >= 2 ? LVC[lv] : st.color}" data-open="${b.id}"><div class="ch"><div class="am"><b>${esc(b.name)}</b><span>${esc(BIZ_KINDS[b.kind]?.label || '')}${isEssential(b) ? ' · essential' : ''}${b.damage && b.damage !== 'none' ? ` · ${b.damage === 'destroyed' ? 'destroyed' : `${esc(DAMAGE[b.damage].toLowerCase())} damage`}` : ''}${b.address ? ` · ${esc(b.address)}` : ''}</span></div>${b.exercise ? '<span class="ex">EX</span>' : ''}
      <select data-bst="${b.id}" aria-label="Status of ${esc(b.name)}">${Object.entries(BIZ_STATUS).map(([k, v]) => `<option value="${k}"${k === (b.status || 'unknown') ? ' selected' : ''}>${esc(v.label)}</option>`).join('')}</select></div>
      ${(() => { const sub = [b.reopen ? `Reopening ${esc(b.reopen)}` : b.status === 'closed' ? 'No reopening date' : '', b.needs ? `needs ${esc(b.needs)}` : '', b.checkedAt && b.status !== 'open' ? `checked ${esc(when(b.checkedAt))}` : ''].filter(Boolean); return sub.length ? `<p class="srsub">${sub.join(' · ')}</p>` : ''; })()}
      ${on ? `<div class="cd"><p class="meta">${b.employees ? `${N(b.employees)} employees` : ''}${b.loss ? ` · estimated loss ${USD(b.loss)}` : ''}${b.uninsuredPct != null && b.uninsuredPct !== '' ? ` · ${b.uninsuredPct}% uninsured` : ''}${b.small ? ' · small business' : ''}${b.econInjury ? ' · economic injury' : ''}</p>${b.contact ? `<p class="meta">Contact: ${esc(b.contact)}</p>` : ''}<div class="btns"><button class="small" data-edit="biz">Edit, damage and losses</button><button class="small ghost danger" data-del="bizsites">Remove</button></div></div>` : ''}</div>`; }).join('') || `<p class="hint">${B.length ? 'None with that filter.' : 'No businesses yet. Start with grocery stores, pharmacies, fuel stations, hardware stores, banks and child care, then major employers.'}</p>`;
}
function renderLife() {
  const LN = lifelinesNow(lifeReps()), out = LN.filter(r => ['outage', 'degraded'].includes(r.status)).length;
  $('#tnLife').textContent = out ? `(${out})` : '';
  $('#lifes').innerHTML = LN.map(r => { const st = LIFE_STATUS[r.status] || LIFE_STATUS.unknown, on = S.open === r.id, lv = lifeLevel(r), hist = lifeReps().filter(x => x.sector === r.sector && (x.provider || '').trim().toLowerCase() === (r.provider || '').trim().toLowerCase()).sort((a, b) => b.at.localeCompare(a.at));
    return `<div class="ccard${on ? ' on' : ''}" style="--c:${lv >= 2 ? LVC[lv] : st.color}" data-open="${r.id}"><div class="ch"><div class="am"><b>${esc(SECTORS[r.sector]?.label || r.sector)}: ${esc(r.provider || 'provider not given')}</b><span>${r.customers ? `${N(r.customers)} customers · ` : ''}${r.area ? `${esc(r.area)} · ` : ''}${esc(when(r.at))}</span></div>${r.exercise ? '<span class="ex">EX</span>' : ''}${pill(st.color, st.label)}</div>
      ${(() => { const sub = [r.etr && ['outage', 'degraded'].includes(r.status) ? `Restoration ${esc(r.etr)}` : '', esc(r.note || '')].filter(Boolean); return sub.length ? `<p class="srsub">${sub.join(' · ')}</p>` : ''; })()}
      <div class="btns"><button class="small primary-soft" data-lupd="${r.id}">Update</button></div>
      ${on && hist.length > 1 ? `<div class="cd"><table class="agtab"><tr><th>When</th><th>Status</th><th>Customers</th><th>By</th></tr>${hist.slice(0, 10).map(x => `<tr><td>${esc(when(x.at))}</td><td>${esc(LIFE_STATUS[x.status]?.label)}</td><td>${x.customers ? N(x.customers) : ''}</td><td>${esc(x.by || '')}</td></tr>`).join('')}</table></div>` : ''}</div>`; }).join('') || '<p class="hint">No lifeline reports yet. Check water and wastewater systems, the phone company and 911 trunks, cell carriers, internet providers, broadcasters, rail and pipelines.</p>';
}
function renderContacts() {
  const C = contacts();
  $('#contacts').innerHTML = C.map(c => `<div class="ccard${S.open === c.id ? ' on' : ''}" style="--c:#c77dff" data-open="${c.id}"><div class="ch"><div class="am"><b>${esc(c.org)}</b><span>${esc(c.sector || '')}${c.person ? ` · ${esc(c.person)}` : ''}${c.phone ? ` · ${esc(c.phone)}` : ''}${c.email ? ` · ${esc(c.email)}` : ''}</span></div></div>${S.open === c.id ? `<div class="cd">${c.note ? `<p class="meta">${esc(c.note)}</p>` : ''}<div class="btns"><button class="small" data-edit="contact">Edit</button><button class="small ghost danger" data-del="bizcontacts">Remove</button></div></div>` : ''}</div>`).join('') || '<p class="hint">No business contacts yet: chamber of commerce, major employers, grocery and fuel distributors, big-box stores, utilities and the industrial plants.</p>';
}
function renderOffers() {
  const O = offers(), open = O.filter(o => o.status === 'offered').length;
  const nl = open + supply().filter(supplyOpen).length; $('#tnLia').textContent = nl ? `(${nl})` : '';
  $('#offers').innerHTML = O.map(o => { const st = OFFER_STATUS[o.status] || OFFER_STATUS.offered;
    return `<div class="ccard${offerOpen(o) ? '' : ' re'}" style="--c:${st.color}" data-open="${o.id}"><div class="ch"><div class="am"><b>${esc(o.org)}: ${esc(o.what)}</b><span>${esc(OFFER_KINDS[o.kind] || '')}${o.qty ? ` · ${esc(o.qty)}` : ''}${o.to ? ` · to ${esc(o.to)}` : ''} · ${esc(when(o.createdAt))}</span></div>${o.exercise ? '<span class="ex">EX</span>' : ''}
      <select data-ost="${o.id}" aria-label="Offer status">${Object.entries(OFFER_STATUS).map(([k, v]) => `<option value="${k}"${k === o.status ? ' selected' : ''}>${esc(v.label)}</option>`).join('')}</select></div>${o.note ? `<p class="srsub">${esc(o.note)}</p>` : ''}${S.open === o.id ? '<div class="cd"><div class="btns"><button class="small" data-edit="offer">Edit</button></div></div>' : ''}</div>`; }).join('') || '<p class="hint">No offers yet. Record what businesses offer and decide on each: goods, equipment, space, services. Money goes to a VOAD or relief fund, not the county.</p>';
}
function renderSupply() {
  $('#supplies').innerHTML = supply().map(s => { const lv = SUPPLY_LEVEL[s.level]?.level || 1;
    return `<div class="ccard${supplyOpen(s) ? '' : ' re'}" style="--c:${supplyOpen(s) ? LVC[lv + 1] : '#6b7a8c'}" data-open="${s.id}"><div class="ch"><div class="am"><b>${esc(COMMODITIES[s.commodity])}</b><span>${esc(SUPPLY_LEVEL[s.level]?.label || '')}${s.where ? ` · ${esc(s.where)}` : ''} · ${esc(when(s.createdAt))}</span></div>${s.exercise ? '<span class="ex">EX</span>' : ''}${s.resolvedAt ? pill('#6b7a8c', 'Resolved') : ''}</div>${s.note ? `<p class="srsub">${esc(s.note)}</p>` : ''}${S.open === s.id ? `<div class="cd"><div class="btns"><button class="small" data-edit="supply">Edit</button>${supplyOpen(s) ? '<button class="small ghost" data-resolve>Resolved</button>' : ''}</div></div>` : ''}</div>`; }).join('') || '<p class="hint">No supply chain problems recorded.</p>';
}
function renderEcon() {
  const B = bizs(), e = econ(B, { homes: homes() }), phys = e.sba40 + e.homes;
  $('#tnEcon').textContent = e.loss ? `(${USD(e.loss)})` : '';
  $('#econ').innerHTML = `<div class="tally"><span class="t" style="--c:#ff3b5c"><b>${N(e.closed)}</b> closed</span><span class="t" style="--c:#ff9f1c"><b>${N(e.damaged)}</b> damaged</span><span class="t" style="--c:#ffd166"><b>${N(e.employees)}</b> employees affected</span><span class="t" style="--c:#c77dff"><b>${USD(e.loss)}</b> estimated, ${USD(e.uninsured)} uninsured</span></div>
    <div class="bzsba"><b>SBA physical disaster declaration</b>: ${SBA.physical} homes and businesses, each with uninsured losses of ${SBA.physicalPct}% or more.<div class="bar"><i style="width:${Math.min(100, Math.round(phys / SBA.physical * 100))}%"></i></div>${e.sba40} businesses here + <label style="display:inline">homes from the damage assessment <input id="homes" type="number" min="0" step="1" value="${e.homes || ''}" placeholder="0"></label> = <b>${phys}</b> of ${SBA.physical}${e.physicalMet ? ' <span class="met">MET</span>' : ''}</div>
    <div class="bzsba"><b>SBA economic injury (Governor's certification)</b>: ${SBA.eidl} small businesses with substantial economic injury.<div class="bar"><i style="width:${Math.min(100, Math.round(e.eidl / SBA.eidl * 100))}%"></i></div><b>${e.eidl}</b> of ${SBA.eidl}${e.eidlMet ? ' <span class="met">MET</span>' : ''}</div>
    <p class="hzhint">Give each business its employees, estimated loss, percent uninsured and whether it is a small business with economic injury (Businesses, Edit). Confirm the thresholds and forms with TDEM and the SBA before a request.</p>
    ${B.some(b => b.loss || b.employees) ? `<table class="agtab"><tr><th>Business</th><th>Status</th><th>Employees</th><th>Loss</th><th>Uninsured</th></tr>${B.filter(b => b.loss || b.employees).map(b => `<tr><td>${esc(b.name)}</td><td>${esc(BIZ_STATUS[b.status || 'unknown'].label)}</td><td>${N(b.employees)}</td><td>${USD(b.loss)}</td><td>${b.uninsuredPct != null && b.uninsuredPct !== '' ? `${b.uninsuredPct}%` : ''}</td></tr>`).join('')}</table>` : ''}`;
}

// ── forms ───────────────────────────────────────────────────────────────
function placeBtn(r) { const has = S.draft || (r.lat != null ? { lat: r.lat, lon: r.lon } : null); return `<div class="pwplace"><button type="button" class="small" data-place>${has ? 'Move on map' : 'Place on map'}</button><span class="meta" id="placeTxt">${has ? `${(+has.lat).toFixed(5)}, ${(+has.lon).toFixed(5)}` : 'Not placed yet'}</span></div>`; }
const opts = (o, cur, lab = (x) => x.label ?? x) => Object.entries(o).map(([k, x]) => `<option value="${k}"${String(k) === String(cur) ? ' selected' : ''}>${esc(lab(x))}</option>`).join('');
const FORMS = ['biz', 'life', 'contact', 'offer', 'supply'];
const COL = { biz: 'bizsites', life: 'bizlife', contact: 'bizcontacts', offer: 'bizoffers', supply: 'bizsupply' };
function openForm(kind, rec = null, target = null) {
  if (kind !== 'contact' && !needInc()) return;
  closeForm(); S.form = kind; S.edit = rec?.id || null; S.target = target; S.draft = null;
  const f = $(`#f-${kind}`); f.classList.remove('hidden');
  const r = rec || {}, v = (k) => esc(r[k] ?? '');
  const save = (t) => `<div class="btns"><button class="primary" data-save>${t}</button><button class="ghost" data-cancel>Cancel</button></div>`;
  if (kind === 'biz') f.innerHTML = `<h3>${rec ? `Edit ${esc(r.name)}` : 'Business'}</h3>
    <div class="row"><label>Name<input id="b_name" value="${v('name')}" autocomplete="off"></label><label>Kind<select id="b_kind">${opts(BIZ_KINDS, r.kind || 'grocery')}</select></label></div>
    <div class="row three"><label>Status<select id="b_st">${opts(BIZ_STATUS, r.status || 'unknown')}</select></label><label>Damage<select id="b_dmg">${opts(DAMAGE, r.damage || 'none', x => x)}</select></label><label>Expected to reopen<input id="b_re" value="${v('reopen')}" placeholder="Fri; 2 weeks"></label></div>
    <div class="row"><label>Address or area<input id="b_addr" value="${v('address')}"></label><label>Needs to reopen<input id="b_needs" value="${v('needs')}" placeholder="Power; generator; road access"></label></div>
    <div class="row three"><label>Employees<input id="b_emp" type="number" min="0" step="1" value="${v('employees')}"></label><label>Estimated loss ($)<input id="b_loss" type="number" min="0" step="1000" value="${v('loss')}"></label><label>Percent uninsured<input id="b_unins" type="number" min="0" max="100" step="5" value="${v('uninsuredPct')}"></label></div>
    <div class="psallow"><label><input type="checkbox" id="b_small"${r.small ? ' checked' : ''}>Small business</label><label><input type="checkbox" id="b_inj"${r.econInjury ? ' checked' : ''}>Substantial economic injury (cannot meet obligations)</label></div>
    <label>Contact<input id="b_con" value="${v('contact')}" placeholder="Store manager and phone"></label>${placeBtn(r)}${save(rec ? 'Save' : 'Add business')}`;
  else if (kind === 'life') f.innerHTML = `<h3>${rec ? 'Update' : 'Lifeline report'}</h3>
    <div class="row three"><label>Sector<select id="l_sec">${opts(SECTORS, r.sector || 'water')}</select></label><label>Provider<input id="l_prov" value="${v('provider')}" placeholder="City of Crandall water; AT&amp;T"></label><label>Status<select id="l_st">${opts(LIFE_STATUS, r.status || 'outage')}</select></label></div>
    <div class="row three"><label>Customers affected<input id="l_cust" type="number" min="0" step="1" value="${v('customers')}"></label><label>Area<input id="l_area" value="${v('area')}"></label><label>Restoration<input id="l_etr" value="${v('etr')}" placeholder="Tonight 9 pm; unknown"></label></div>
    <label>Notes<input id="l_note" value="${v('note')}" placeholder="Boil water notice issued 14:00; tower on generator"></label>${placeBtn(r)}${save('Add report')}`;
  else if (kind === 'contact') f.innerHTML = `<h3>${rec ? `Edit ${esc(r.org)}` : 'Business contact'}</h3>
    <div class="row"><label>Organization<input id="c_org" value="${v('org')}" autocomplete="off"></label><label>Sector<input id="c_sec" value="${v('sector')}" placeholder="Grocery distribution; chamber of commerce"></label></div>
    <div class="row three"><label>Contact person<input id="c_per" value="${v('person')}"></label><label>Phone<input id="c_ph" type="tel" value="${v('phone')}"></label><label>Email<input id="c_em" type="email" value="${v('email')}"></label></div>
    <label>Notes<input id="c_note" value="${v('note')}" placeholder="Has a 24-hour emergency line; can supply water by the truckload"></label>${save(rec ? 'Save' : 'Add contact')}`;
  else if (kind === 'offer') f.innerHTML = `<h3>${rec ? 'Edit offer' : 'Offer of help'}</h3>
    <div class="row three"><label>From<input id="o_org" list="orgNames" value="${v('org')}"><datalist id="orgNames">${contacts().map(c => `<option>${esc(c.org)}</option>`).join('')}</datalist></label><label>Kind<select id="o_kind">${opts(OFFER_KINDS, r.kind || 'goods', x => x)}</select></label><label>Status<select id="o_st">${opts(OFFER_STATUS, r.status || 'offered')}</select></label></div>
    <div class="row three"><label>What<input id="o_what" value="${v('what')}" placeholder="Pallets of bottled water"></label><label>How much<input id="o_qty" value="${v('qty')}" placeholder="10 pallets"></label><label>Going to<input id="o_to" value="${v('to')}" placeholder="POD 2; shelter"></label></div>
    <label>Notes<input id="o_note" value="${v('note')}"></label>${save(rec ? 'Save' : 'Add offer')}`;
  else if (kind === 'supply') f.innerHTML = `<h3>${rec ? 'Edit' : 'Supply chain problem'}</h3>
    <div class="row three"><label>Commodity<select id="s_com">${opts(COMMODITIES, r.commodity || 'fuel', x => x)}</select></label><label>How bad<select id="s_lv">${opts(SUPPLY_LEVEL, r.level || 'short')}</select></label><label>Where<input id="s_where" value="${v('where')}" placeholder="County-wide; Kaufman stores"></label></div>
    <label>Notes<input id="s_note" value="${v('note')}" placeholder="Distributor delivering every other day; I-20 closure"></label>${save(rec ? 'Save' : 'Add')}`;
  f.querySelector('input, select')?.focus();
}
function closeForm() { for (const k of FORMS) { $(`#f-${k}`).classList.add('hidden'); $(`#f-${k}`).innerHTML = ''; } S.form = null; S.edit = null; S.target = null; S.draft = null; setPlacing(false); drawMap(); }
function saveForm() {
  if (!needMe()) return;
  const val = (id) => $(`#${id}`)?.value.trim() ?? '', pos = S.draft ? { lat: S.draft.lat, lon: S.draft.lon } : {}, ex = { exercise: isEx() }, k = S.form;
  if (k === 'biz') {
    const rec = { name: val('b_name'), kind: val('b_kind'), status: val('b_st'), damage: val('b_dmg'), reopen: val('b_re'), address: val('b_addr'), needs: val('b_needs'), employees: int(val('b_emp')) || null, loss: numOrNull(val('b_loss')), uninsuredPct: numOrNull(val('b_unins')) == null ? null : Math.min(100, Math.max(0, numOrNull(val('b_unins')))), small: $('#b_small').checked, econInjury: $('#b_inj').checked, contact: val('b_con'), ...pos };
    if (!rec.name) return toast('Name the business.', true);
    if (S.edit) { const old = store.get('bizsites', S.edit); if (old?.libId) updateFacility(old.libId, { name: rec.name, ...pos }); store.put('bizsites', { id: S.edit, ...rec, ...(old.status !== rec.status ? { checkedAt: now() } : {}) }); if (old.status !== rec.status) log(`${rec.name}: ${BIZ_STATUS[rec.status].label.toLowerCase()}${rec.reopen ? `, reopening ${rec.reopen}` : ''}.`, { bizSite: S.edit }); }
    else { const b = store.put('bizsites', { incidentId: S.inc, lat: null, lon: null, by: me(), checkedAt: rec.status !== 'unknown' ? now() : null, ...ex, ...rec }); S.open = b.id; log(`Business ${b.name} (${BIZ_KINDS[b.kind].label.toLowerCase()}): ${BIZ_STATUS[b.status].label.toLowerCase()}${b.damage !== 'none' ? `, ${DAMAGE[b.damage].toLowerCase()} damage` : ''}.`, { bizSite: b.id }); }
  } else if (k === 'life') {
    const rec = { sector: val('l_sec'), provider: val('l_prov'), status: val('l_st'), customers: int(val('l_cust')) || null, area: val('l_area'), etr: val('l_etr'), note: val('l_note'), ...pos };
    if (!rec.provider) return toast('Name the provider.', true);
    const prev = S.edit ? store.get('bizlife', S.edit) : null;
    const r = store.put('bizlife', { incidentId: S.inc, at: now(), by: me(), lat: prev?.lat ?? null, lon: prev?.lon ?? null, ...ex, ...rec });
    log(`${SECTORS[r.sector].label} (${r.provider}): ${LIFE_STATUS[r.status].label.toLowerCase()}${r.customers ? `, ${N(r.customers)} customers` : ''}${r.etr ? `, restoration ${r.etr}` : ''}.`, { bizLife: r.id });
  } else if (k === 'contact') {
    const rec = { org: val('c_org'), sector: val('c_sec'), person: val('c_per'), phone: val('c_ph'), email: val('c_em'), note: val('c_note') };
    if (!rec.org) return toast('Name the organization.', true);
    if (S.edit) store.put('bizcontacts', { id: S.edit, ...rec }); else store.put('bizcontacts', rec);
  } else if (k === 'offer') {
    const rec = { org: val('o_org'), kind: val('o_kind'), status: val('o_st'), what: val('o_what'), qty: val('o_qty'), to: val('o_to'), note: val('o_note') };
    if (!rec.org || !rec.what) return toast('Give who is offering and what.', true);
    if (S.edit) store.put('bizoffers', { id: S.edit, ...rec }); else { const o = store.put('bizoffers', { incidentId: S.inc, by: me(), ...ex, ...rec }); log(`Offer from ${o.org}: ${o.what}${o.qty ? ` (${o.qty})` : ''}.`, { bizOffer: o.id }); }
  } else if (k === 'supply') {
    const rec = { commodity: val('s_com'), level: val('s_lv'), where: val('s_where'), note: val('s_note') };
    if (S.edit) store.put('bizsupply', { id: S.edit, ...rec }); else { const s = store.put('bizsupply', { incidentId: S.inc, by: me(), ...ex, ...rec }); log(`Supply chain: ${COMMODITIES[s.commodity].toLowerCase()} ${SUPPLY_LEVEL[s.level].label.toLowerCase()}${s.where ? ` (${s.where})` : ''}.`, { bizSupply: s.id }); }
  }
  closeForm(); render();
}
const LIBMAP = { childcare: 'childcare', industrial: 'industry', fuel: 'fuel' };
function fromLibrary() {
  if (!needInc() || !needMe()) return;
  const have = new Set(bizs().map(b => b.libId).filter(Boolean));
  const lib = loadFacilities().filter(f => LIBMAP[f.cat] && !have.has(f.id));
  for (const f of lib) store.put('bizsites', { incidentId: S.inc, libId: f.id, name: f.name, kind: LIBMAP[f.cat], status: 'unknown', damage: 'none', lat: f.lat ?? null, lon: f.lon ?? null, by: me(), exercise: isEx() });
  if (lib.length) log(`${lib.length} businesses added from the Facilities register to check.`);
  toast(lib.length ? `${lib.length} added. Check each one's status.` : 'No new child care, fuel or industrial sites in the Facilities register. Add stores by hand.');
  render();
}

// ── map ─────────────────────────────────────────────────────────────────
const map = new maplibregl.Map({ container: 'map', style: buildStyle('dark'), center: [-96.45, 32.6], zoom: 10, attributionControl: { compact: true } });
map.addControl(new maplibregl.NavigationControl({ showCompass: true }), 'top-right');
map.addControl(new maplibregl.ScaleControl({ unit: 'imperial' }), 'bottom-right');
let mapReady = false, fitted = false;
map.on('load', () => {
  for (const s of ['life', 'biz', 'draft']) map.addSource(s, { type: 'geojson', data: EMPTY });
  map.addLayer({ id: 'life', type: 'circle', source: 'life', paint: { 'circle-radius': 8, 'circle-color': ['get', 'color'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.5 } });
  map.addLayer({ id: 'biz', type: 'circle', source: 'biz', paint: { 'circle-radius': ['case', ['get', 'sel'], 10, ['get', 'ess'], 7, 5], 'circle-color': ['get', 'color'], 'circle-stroke-color': ['case', ['get', 'ess'], '#c77dff', '#04070b'], 'circle-stroke-width': ['case', ['get', 'ess'], 2.5, 1] } });
  map.addLayer({ id: 'draft', type: 'circle', source: 'draft', paint: { 'circle-radius': 9, 'circle-color': '#fff', 'circle-stroke-color': '#ff3b5c', 'circle-stroke-width': 3 } });
  addBoundaries(map, { before: 'life' });
  layerPanel(map, { key: 'business', groups: [
    { id: 'biz', label: 'Businesses (by status)', swatch: '#2ee6a6', layers: ['biz'], on: true },
    { id: 'life', label: 'Lifeline problems', swatch: '#ff9f1c', layers: ['life'], on: true },
    ...BOUNDARY_GROUPS] });
  mapReady = true; drawMap();
});
const pt = (x, props) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [+x.lon, +x.lat] }, properties: { id: x.id, sel: S.open === x.id, ...props } });
const placed = (a) => a.filter(x => x.lat != null && isFinite(x.lat));
function drawMap() {
  if (!mapReady) return;
  const B = placed(bizs()), L = placed(lifelinesNow(lifeReps()).filter(r => ['outage', 'degraded'].includes(r.status)));
  map.getSource('biz').setData({ type: 'FeatureCollection', features: B.map(b => pt(b, { color: (BIZ_STATUS[b.status] || BIZ_STATUS.unknown).color, ess: isEssential(b) })) });
  map.getSource('life').setData({ type: 'FeatureCollection', features: L.map(r => pt(r, { color: LVC[lifeLevel(r)] })) });
  map.getSource('draft').setData(S.draft ? { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [S.draft.lon, S.draft.lat] }, properties: {} }] } : EMPTY);
  const all = [...B, ...L];
  if (!fitted && all.length) { fitted = true; const b = new maplibregl.LngLatBounds(); all.forEach(p => b.extend([+p.lon, +p.lat])); map.fitBounds(b, { padding: 80, maxZoom: 14, duration: 0 }); }
  $('#legend').innerHTML = `${Object.values(BIZ_STATUS).map(s => `<span><i style="background:${s.color}"></i>${esc(s.label)}</span>`).join('')}<span><i style="background:#2ee6a6;outline:2px solid #c77dff"></i>Essential</span>`;
}
function setPlacing(on) { S.place = on; $('#placing').classList.toggle('hidden', !on); map.getCanvas().style.cursor = on ? 'crosshair' : ''; }
map.on('click', (e) => {
  if (S.place) { S.draft = { lat: e.lngLat.lat, lon: e.lngLat.lng }; setPlacing(false); const t = $('#placeTxt'); if (t) t.textContent = `${S.draft.lat.toFixed(5)}, ${S.draft.lon.toFixed(5)}`; drawMap(); return; }
  const f = map.queryRenderedFeatures(e.point, { layers: ['biz', 'life'].filter(l => map.getLayer(l)) })[0];
  if (f) { setTab(f.layer.id === 'life' ? 'life' : 'biz'); S.open = f.properties.id; render(); document.querySelector(`[data-open="${f.properties.id}"]`)?.scrollIntoView({ block: 'center' }); }
});
for (const l of ['biz', 'life']) { map.on('mouseenter', l, () => { if (!S.place) map.getCanvas().style.cursor = 'pointer'; }); map.on('mouseleave', l, () => { if (!S.place) map.getCanvas().style.cursor = ''; }); }
$('#bPlaceCancel').addEventListener('click', () => setPlacing(false));

// ── events ──────────────────────────────────────────────────────────────
function setTab(t) { S.tab = t; $$('[role=tab][data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === t)); $$('.pwtab').forEach(s => s.classList.toggle('hidden', s.id !== `tab-${t}`)); try { localStorage.setItem('emt:businessTab', t); } catch { /* none */ } }
$('#inc').addEventListener('change', (e) => { S.inc = e.target.value || null; S.open = null; closeForm(); fitted = false; if (S.inc) store.saveSettings({ lastIncident: S.inc }); const u = new URL(location.href); if (S.inc) u.searchParams.set('incident', S.inc); history.replaceState(null, '', u); render(); });
$('#me').addEventListener('change', (e) => setCurrentUser(e.target.value.trim()));
$('#bFilter').addEventListener('change', renderBiz);
$('#bFromLib').addEventListener('click', fromLibrary);
document.addEventListener('change', (e) => {
  const d = e.target.dataset;
  if (d.bst) { if (!needMe()) { renderBiz(); return; } const b = store.get('bizsites', d.bst), st = e.target.value; store.put('bizsites', { id: b.id, status: st, checkedAt: now() }); log(`${b.name}: ${BIZ_STATUS[st].label.toLowerCase()}.`, { bizSite: b.id }); later(); return; }
  if (d.ost) { if (!needMe()) { renderOffers(); return; } const o = store.get('bizoffers', d.ost), st = e.target.value; store.put('bizoffers', { id: o.id, status: st }); log(`Offer from ${o.org} (${o.what}): ${OFFER_STATUS[st].label.toLowerCase()}.`, { bizOffer: o.id }); later(); return; }
  if (e.target.id === 'homes') { if (!needMe()) { renderEcon(); return; } const h = int(e.target.value), r = econRec(); if (r) store.put('bizecon', { id: r.id, homes: h }); else store.put('bizecon', { incidentId: S.inc, homes: h, exercise: isEx() }); log(`Homes with uninsured losses of 40% or more for the SBA count: ${h}.`); later(); }
});
document.addEventListener('click', (e) => {
  const tb = e.target.closest('[role=tab][data-tab]'); if (tb) return setTab(tb.dataset.tab);
  if (e.target.closest('[data-place]')) { setPlacing(true); return; }
  const add = e.target.closest('[data-add]')?.dataset.add; if (add) return openForm(add);
  if (e.target.closest('[data-save]')) return saveForm();
  if (e.target.closest('[data-cancel]')) return closeForm();
  const csv = e.target.closest('[data-csv]')?.dataset.csv; if (csv) return exportCsv(csv);
  const lu = e.target.closest('[data-lupd]')?.dataset.lupd; if (lu) { if (!needMe()) return; return openForm('life', store.get('bizlife', lu)); }
  if (e.target.closest('select, input, a, table, textarea, summary')) return;
  const card = e.target.closest('[data-open]');
  if (card && !e.target.closest('.cd') && !e.target.closest('.btns')) { S.open = S.open === card.dataset.open ? null : card.dataset.open; render(); return; }
  const id = S.open; if (!id) return;
  const ed = e.target.dataset.edit; if (ed) return openForm(ed, store.get(COL[ed], id));
  const del = e.target.dataset.del; if (del) { if (confirm('Remove this record?')) { store.put(del, { id, deletedAt: now() }); S.open = null; render(); } return; }
  if (e.target.closest('[data-resolve]')) { if (!needMe()) return; const s = store.get('bizsupply', id); store.put('bizsupply', { id, resolvedAt: now() }); log(`Supply chain resolved: ${COMMODITIES[s.commodity].toLowerCase()}.`, { bizSupply: id }); render(); }
});
function exportCsv(kind) {
  if (kind !== 'contact' && !needInc()) return;
  let rows, name;
  if (kind === 'biz' || kind === 'econ') { name = kind === 'econ' ? 'economic_impact' : 'businesses'; rows = [['Business', 'Kind', 'Essential', 'Status', 'Damage', 'Reopening', 'Needs', 'Address', 'Employees', 'Estimated loss ($)', 'Percent uninsured', 'Small business', 'Economic injury', 'Checked', 'Lat', 'Lon', 'Contact', 'Exercise']]; for (const b of bizs()) rows.push([b.name, BIZ_KINDS[b.kind]?.label, isEssential(b) ? 'yes' : '', BIZ_STATUS[b.status || 'unknown'].label, DAMAGE[b.damage || 'none'], b.reopen, b.needs, b.address, b.employees ?? '', b.loss ?? '', b.uninsuredPct ?? '', b.small ? 'yes' : '', b.econInjury ? 'yes' : '', b.checkedAt || '', b.lat ?? '', b.lon ?? '', b.contact, b.exercise ? 'yes' : '']); }
  if (kind === 'life') { name = 'lifelines'; rows = [['When', 'Sector', 'Provider', 'Status', 'Customers', 'Area', 'Restoration', 'Notes', 'By', 'Exercise']]; for (const r of lifeReps().sort((a, b) => a.at.localeCompare(b.at))) rows.push([r.at, SECTORS[r.sector]?.label, r.provider, LIFE_STATUS[r.status]?.label, r.customers ?? '', r.area, r.etr, r.note, r.by, r.exercise ? 'yes' : '']); }
  if (kind === 'contact') { name = 'business_contacts'; rows = [['Organization', 'Sector', 'Contact', 'Phone', 'Email', 'Notes']]; for (const c of contacts()) rows.push([c.org, c.sector, c.person, c.phone, c.email, c.note]); }
  if (kind === 'offer') { name = 'offers_of_help'; rows = [['From', 'Kind', 'What', 'How much', 'Going to', 'Status', 'Recorded', 'Notes', 'Exercise']]; for (const o of offers()) rows.push([o.org, OFFER_KINDS[o.kind], o.what, o.qty, o.to, OFFER_STATUS[o.status]?.label, o.createdAt, o.note, o.exercise ? 'yes' : '']); }
  if (kind === 'supply') { name = 'supply_chain'; rows = [['Commodity', 'How bad', 'Where', 'Recorded', 'Resolved', 'Notes', 'Exercise']]; for (const s of supply()) rows.push([COMMODITIES[s.commodity], SUPPLY_LEVEL[s.level]?.label, s.where, s.createdAt, s.resolvedAt || '', s.note, s.exercise ? 'yes' : '']); }
  download(`${fileBase()}_${name}.csv`, rows.map(r => r.map(q).join(',')).join('\r\n'));
}
$('#bStatus').addEventListener('click', () => {
  const box = $('#statusBox'); if (!box.classList.contains('hidden')) { box.classList.add('hidden'); return; }
  const txt = statusText({ incident: inc(), biz: bizs(), life: lifeReps(), offers: offers(), supply: supply(), homes: homes() });
  box.innerHTML = `<h3>Business and infrastructure status</h3><textarea id="stTxt" rows="${Math.min(16, txt.split('\n').length + 2)}">${esc(txt)}</textarea><div class="btns"><button class="small" id="stCopy">Copy</button><button class="small primary-soft" id="stLog">Put on the log</button><button class="small ghost" id="stClose">Close</button></div>`;
  box.classList.remove('hidden');
});
$('#statusBox').addEventListener('click', async (e) => {
  if (e.target.id === 'stClose') $('#statusBox').classList.add('hidden');
  if (e.target.id === 'stCopy') { try { await navigator.clipboard.writeText($('#stTxt').value); toast('Copied.'); } catch { $('#stTxt').select(); toast('Select all and copy.', true); } }
  if (e.target.id === 'stLog') { if (!needMe()) return; store.put('log', { incidentId: S.inc, kind: 'report', text: $('#stTxt').value, at: now(), from: me(), fromPosition: positionOf(me(), S.inc) || '', esf: 14, exercise: isEx() }); toast('Status is on the log.'); $('#statusBox').classList.add('hidden'); }
});
attachAddFacility(map, { defaultCat: 'industrial' });
onFacilities(() => later());
autoSync();
for (const c of ['bizsites', 'bizlife', 'bizoffers', 'bizsupply', 'bizcontacts', 'bizecon', 'incidents']) store.on(c, () => { if (c === 'incidents') renderIncidents(); later(); });

// ── start ───────────────────────────────────────────────────────────────
S.inc = new URLSearchParams(location.search).get('incident') || null;
try { const t = localStorage.getItem('emt:businessTab'); if (['biz', 'life', 'liaison', 'econ'].includes(t)) setTab(t); } catch { /* none */ }
renderIncidents(); render();
