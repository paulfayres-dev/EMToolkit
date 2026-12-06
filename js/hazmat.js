// Oil and Hazardous Materials (ESF 10): releases with containment and the
// regulatory notifications, air monitoring readings against limits (flagged
// above a limit outside the threat area), hazmat teams, hot zone entries with
// an air clock, decon lines with counts, and Tier II facilities near a release.
// Changes go on the incident log.
/* global maplibregl */
import * as store from './store.js';
import { esc } from './store.js';
import { mountShell } from './shell.js';
import { currentUser, setCurrentUser, directory, positionOf } from './messaging.js';
import { buildStyle } from './mapview.js';
import { when } from './when.js';
import { addBoundaries, BOUNDARY_GROUPS, layerPanel } from './maplayers.js';
import { parseCSV } from './facilities.js';
import { CHEMICALS } from './chem/db.js';
import {
  SOURCES, CONTAIN, QTY_UNITS, relOpen, NOTIFY, notifyDue, notifyMissing,
  GASES, INSTRUMENTS, assessReading, outsideArea,
  UNIT_KINDS, TEAM_TYPES, DECON_TYPES, UNIT_STATUS, unitOpen, PPE, onAir, airState, deconTotal,
  tier2Near, tier2FromRows, tier2Ehs, miles, statusText,
} from './hazmatlib.js';

mountShell({ module: 'hazmat' });
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const S = { inc: null, tab: 'rel', form: null, edit: null, target: null, open: null, place: false, draft: null };
function toast(msg, err, ms = 4500) { const t = $('#toast'); t.innerHTML = msg; t.classList.toggle('err', !!err); t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), ms); }
const me = () => currentUser();
const needMe = () => { if (me()) return true; toast('Type your name in "You are" first, so the entry is credited to you.', true); $('#me').focus(); return false; };
const needInc = () => { if (S.inc) return true; toast('Pick an incident first: releases and readings are kept with their incident.', true); return false; };
const incs = () => store.list('incidents').sort((a, b) => (a.status === 'closed') - (b.status === 'closed') || b.updatedAt.localeCompare(a.updatedAt));
const inc = () => S.inc && store.get('incidents', S.inc);
const isEx = () => !!inc()?.exercise;
const now = () => new Date().toISOString();
const int = (v) => Math.max(0, Math.round(+v || 0));
const numOrNull = (v) => v === '' || v == null || !Number.isFinite(+v) ? null : +v;
function download(name, text, type) { const u = URL.createObjectURL(new Blob([text], { type })); const l = document.createElement('a'); l.href = u; l.download = name; l.click(); setTimeout(() => URL.revokeObjectURL(u), 2000); }
const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
const fileBase = () => (inc()?.name || 'hazmat').replace(/[^\w-]+/g, '_');
const EMPTY = { type: 'FeatureCollection', features: [] };
const LVC = ['#3a4a5e', '#2ee6a6', '#ffd166', '#ff9f1c', '#ff3b5c'];
function log(text, extra = {}) { store.put('log', { incidentId: S.inc || null, kind: 'action', text, at: now(), from: me() || '', fromPosition: positionOf(me(), S.inc) || '', auto: true, esf: 10, exercise: isEx(), ...extra }); }
const pill = (c, label) => `<span class="ast" style="border-color:${c};color:${c}">${esc(label)}</span>`;
const mins = (m) => m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
const localInput = (t) => { const d = new Date(t); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
const fromLocal = (v) => v ? new Date(v).toISOString() : now();

// ── data ────────────────────────────────────────────────────────────────
const mine = (col) => S.inc ? store.list(col, r => r.incidentId === S.inc) : [];
const rels = () => mine('hzreleases').sort((a, b) => (a.n || 0) - (b.n || 0));
const reads = () => mine('hzreadings').sort((a, b) => (b.at || '').localeCompare(a.at || ''));
const units = () => mine('hzunits').sort((a, b) => (a.n || 0) - (b.n || 0));
const entries = () => mine('hzentries').sort((a, b) => (b.inAt || '').localeCompare(a.inAt || ''));
const areas = () => mine('areas');
const t2s = () => store.list('tier2').sort((a, b) => a.name.localeCompare(b.name));
const chemById = (id) => CHEMICALS.find(c => c.id === id) || null;
const chemOf = (relId) => chemById(store.get('hzreleases', relId)?.chemId);
const GASCHEM = { h2s: chemById('h2s'), co: chemById('co') };
const nextN = (col) => store.list(col, r => r.incidentId === S.inc).length + 1;
const assess = (rd) => { const r = store.get('hzreleases', rd.releaseId); return assessReading(rd, { chem: chemById(r?.chemId), actionPpm: r?.actionPpm, gasChem: GASCHEM }); };
const flagged = (rd) => assess(rd).over && outsideArea(rd, areas());
const relLabel = (r) => `R${r.n} ${r.product || 'Unknown product'}`;

// ── render ──────────────────────────────────────────────────────────────
function renderIncidents() {
  const list = incs();
  $('#inc').innerHTML = list.length ? list.map(i => `<option value="${i.id}"${i.id === S.inc ? ' selected' : ''}>${esc(i.name || 'Untitled incident')}${i.exercise ? ' (exercise)' : ''}${i.status === 'closed' ? ' (closed)' : ''}</option>`).join('') : '<option value="">No incidents yet</option>';
  if (!S.inc || !list.some(i => i.id === S.inc)) S.inc = store.settings().lastIncident && list.some(i => i.id === store.settings().lastIncident) ? store.settings().lastIncident : list.find(i => i.status !== 'closed')?.id || list[0]?.id || null;
  $('#inc').value = S.inc || '';
  $('#me').value = me() || '';
  $('#dirNames').innerHTML = directory().names.map(n => `<option>${esc(n)}</option>`).join('');
  $('#chemNames').innerHTML = CHEMICALS.filter(c => !c.custom && !/^custom/.test(c.id)).map(c => `<option value="${esc(c.name)}">UN ${esc(c.un || '')}</option>`).join('');
}
function render() {
  $('#exNote').innerHTML = isEx() ? '<p class="ffex"><b>EXERCISE.</b> Everything here belongs to this exercise.</p>' : '';
  $('#lPlume').href = `plume.html${S.inc ? `?incident=${encodeURIComponent(S.inc)}` : ''}`;
  renderT2();
  if (!S.inc) { for (const id of ['#rels', '#reads', '#units', '#entries']) $(id).innerHTML = '<p class="hint">Create an incident on the Incident Log first.</p>'; drawMap(); return; }
  renderAlert(); renderTally(); renderRels(); renderReads(); renderOps(); drawMap();
}
function renderAlert() {
  const E = entries().filter(e => onAir(e) != null), out = reads().filter(flagged), L = [];
  for (const e of E) { const st = airState(e); if (st === 'over') L.push(`<span class="hzr">${esc(e.team || 'Entry')}: past rated air (${onAir(e)} of ${esc(e.airMin || 30)} min) <button class="small" data-eout="${e.id}">Out</button></span>`); else if (st === 'due') L.push(`<span class="hza">${esc(e.team || 'Entry')}: start out (${onAir(e)} of ${esc(e.airMin || 30)} min)</span>`); if (!e.backup) L.push(`<span class="hzr">${esc(e.team || 'Entry')} has no backup team ready</span>`); }
  if (out.length) L.push(`<span class="hzr">${out.length} reading${out.length === 1 ? '' : 's'} above a limit outside the threat area. Decide whether to widen the protective action. <button class="small" data-tab="air">See readings</button></span>`);
  $('#hzAlert').innerHTML = L.length ? `<div class="srpar hzalert">${L.join('')}</div>` : '';
}
function renderTally() {
  const R = rels(), D = units().filter(u => u.kind === 'decon').reduce((s, u) => s + deconTotal(u), 0), A = reads(), over = A.filter(x => assess(x).over).length, out = A.filter(flagged).length, E = entries().filter(e => onAir(e) != null).length;
  $('#tTally').innerHTML = `<span class="t${R.some(r => r.status === 'active') ? ' hot' : ''}" style="--c:#ff3b5c"><b>${R.filter(r => r.status === 'active').length}</b> still releasing</span><span class="t" style="--c:#ffd166"><b>${R.filter(relOpen).length}</b> open</span><span class="t" style="--c:#ff9f1c"><b>${over}</b> readings above a limit</span>${out ? `<span class="t hot" style="--c:#ff3b5c"><b>${out}</b> outside the area</span>` : ''}<span class="t" style="--c:#c77dff"><b>${E}</b> entries in</span>${D ? `<span class="t" style="--c:#4cc9f0"><b>${D}</b> through decon</span>` : ''}`;
}
function renderRels() {
  const R = rels(), miss = R.filter(r => relOpen(r) && notifyMissing(r).length).length;
  $('#tnRel').textContent = R.length ? `(${R.filter(relOpen).length}${miss ? `, ${miss} to notify` : ''})` : '';
  $('#rels').innerHTML = R.map(relCard).join('') || '<p class="hint">No releases yet. Add each spill or release: the product, where, how much, and whether it is still releasing.</p>';
}
function relCard(r) {
  const on = S.open === r.id, c = CONTAIN[r.status] || CONTAIN.active, ch = chemById(r.chemId), due = notifyDue(r), done = Object.fromEntries((r.notified || []).map(n => [n.to, n]));
  const qty = r.qty ? `${Number(r.qty).toLocaleString('en-US')} ${QTY_UNITS[r.unit] || ''}` : 'Quantity unknown';
  const near = tier2Near(t2s(), r, +$('#tRad').value || 1);
  return `<div class="ccard${on ? ' on' : ''}${relOpen(r) ? '' : ' re'}" style="--c:${c.color}" data-open="${r.id}">
    <div class="ch"><span class="an">R${r.n}</span><div class="am"><b>${esc(r.product || 'Unknown product')}${r.un ? ` · UN ${esc(r.un)}` : ''}</b><span>${esc(r.location || 'Location not given')} · ${esc(qty)} · ${esc(SOURCES[r.source] || '')}</span></div>${r.exercise ? '<span class="ex">EX</span>' : ''}
      <select data-cst="${r.id}" aria-label="Where R${r.n} stands">${Object.entries(CONTAIN).map(([k, v]) => `<option value="${k}"${k === r.status ? ' selected' : ''}>${esc(v.label)}</option>`).join('')}</select></div>
    <p class="srsub">${[r.reachedWater ? `Reached ${esc(r.waterbody || 'water')}` : '', r.fire ? 'Fire involved' : '', r.rp ? `RP: ${esc(r.rp)}` : 'Responsible party not known', ch?.erg ? `ERG guide ${esc(ch.erg)}` : ''].filter(Boolean).join(' · ')}${r.lat == null ? ' · not on the map' : ''}</p>
    ${due.length ? `<ul class="hznot">${due.map(k => done[k] ? `<li class="ok">✓ <b>${esc(NOTIFY[k].label)}</b> ${esc(when(done[k].at))}${done[k].by ? ` by ${esc(done[k].by)}` : ''}${done[k].reportNo ? ` · report ${esc(done[k].reportNo)}` : ''}</li>` : `<li class="${['chemtrec', 'phmsa'].includes(k) ? 'opt' : 'due'}"><b>${esc(NOTIFY[k].label)}</b>${NOTIFY[k].phone ? ` <a href="tel:${NOTIFY[k].phone}">${NOTIFY[k].phone}</a>` : ''} <button class="small" data-ntf="${r.id}:${k}">Record</button></li>`).join('')}</ul>` : '<p class="srsub">No notifications indicated yet. Tick what is known in Edit: reached water, above a reportable quantity, a serious transport incident, oil and gas.</p>'}
    ${on ? `<div class="cd">${ch ? `<p class="meta">${esc(ch.name)}: CAS ${esc(ch.cas || '')}, AEGL-1/2/3 (60 min) ${ch.aegl.map(v => v ?? 'NR').join(' / ')} ppm${ch.idlh ? `, IDLH ${esc(ch.idlh)} ppm` : ''}${ch.lel ? `, LEL ${esc(ch.lel)}%` : ''}.</p>` : ''}
      ${r.actionPpm ? `<p class="meta">Action level for readings: ${esc(r.actionPpm)} ppm.</p>` : ''}${r.rpContact ? `<p class="meta">RP contact: ${esc(r.rpContact)}</p>` : ''}${r.contractor ? `<p class="meta">Cleanup contractor: ${esc(r.contractor)}</p>` : ''}${r.note ? `<p class="meta">${esc(r.note)}</p>` : ''}
      ${(r.notified || []).filter(n => !due.includes(n.to)).map(n => `<p class="meta">Also notified: ${esc(NOTIFY[n.to]?.label || n.other || n.to)} ${esc(when(n.at))}${n.reportNo ? `, report ${esc(n.reportNo)}` : ''}</p>`).join('')}
      <p class="meta">${near.length ? `Tier II facilities within ${esc($('#tRad').value)} mi: ${near.map(f => `${esc(f.name)} (${f.mi.toFixed(1)} mi${tier2Ehs(f).length ? `, EHS: ${tier2Ehs(f).map(c => esc(c.name)).join(', ')}` : ''})`).join('; ')}` : `No Tier II facilities within ${esc($('#tRad').value)} mi.`}</p>
      <p class="meta">Reported ${esc(when(r.at || r.createdAt))}${r.by ? ` by ${esc(r.by)}` : ''}</p>
      <div class="btns"><button class="small" data-edit="rel">Edit</button><button class="small" data-ntfo="${r.id}">Record another notification</button><a class="small btnlink" href="plume.html?incident=${encodeURIComponent(S.inc)}">Model it</a></div></div>` : ''}</div>`;
}
function renderReads() {
  const A = reads(), f = $('#aFilter').value, out = A.filter(flagged).length;
  $('#tnAir').textContent = A.length ? `(${out ? `${out} outside` : A.length})` : '';
  const L = A.filter(x => !f || (f === 'over' ? assess(x).over : flagged(x)));
  $('#reads').innerHTML = L.map(readCard).join('') || `<p class="hint">${A.length ? 'None with that filter.' : 'No readings yet. Add each reading with where and when it was taken.'}</p>`;
}
function readCard(x) {
  const a = assess(x), fl = a.over && outsideArea(x, areas()), g = GASES[x.gas] || GASES.voc, r = store.get('hzreleases', x.releaseId), on = S.open === x.id;
  return `<div class="ccard${on ? ' on' : ''}" style="--c:${LVC[a.level]}" data-open="${x.id}">
    <div class="ch"><span class="hzval">${esc(x.value)}<i>${esc(g.unit)}</i></span><div class="am"><b>${esc(x.gas === 'chem' && r ? r.product : g.label)}</b><span>${esc(x.location || 'Marked point')} · ${esc(when(x.at))}</span></div>${x.exercise ? '<span class="ex">EX</span>' : ''}${pill(LVC[a.level], a.term)}</div>
    ${fl ? '<p class="srsub warnl">Outside the threat area. Decide whether to widen the protective action.</p>' : a.over && x.lat == null ? '<p class="srsub">Not placed on the map, so it cannot be checked against the threat area.</p>' : ''}
    ${on ? `<div class="cd"><p class="meta">${esc(INSTRUMENTS[x.instrument] || '')}${x.by ? ` · ${esc(x.by)}` : ''}${r ? ` · ${esc(relLabel(r))}` : ''}${x.height ? ` · ${esc(x.height)}` : ''}</p>${x.note ? `<p class="meta">${esc(x.note)}</p>` : ''}<div class="btns"><button class="small" data-edit="read">Edit</button><button class="small ghost danger" data-rdel>Remove</button></div></div>` : ''}</div>`;
}
function renderOps() {
  const U = units(), E = entries(), inN = E.filter(e => onAir(e) != null).length, bad = E.filter(e => ['over', 'due'].includes(airState(e))).length;
  $('#tnOps').textContent = inN ? `(${inN} in${bad ? `, ${bad} on air limit` : ''})` : U.filter(unitOpen).length ? `(${U.filter(unitOpen).length})` : '';
  $('#entries').innerHTML = E.map(entryCard).join('') || '<p class="hint">No entries yet. Add each entry into the hot zone as it goes in.</p>';
  $('#units').innerHTML = U.sort((a, b) => unitOpen(b) - unitOpen(a) || a.n - b.n).map(unitCard).join('') || '<p class="hint">No teams or decon lines yet.</p>';
}
function entryCard(e) {
  const st = airState(e), m = onAir(e), air = +e.airMin || 30, c = { over: '#ff3b5c', due: '#ff9f1c', ok: '#2ee6a6', out: '#6b7a8c' }[st];
  return `<div class="ccard${st === 'out' ? ' re' : ''}" style="--c:${c}">
    <div class="ch"><div class="am"><b>${esc(e.team || 'Entry team')}${e.n ? ` · ${esc(e.n)} in` : ''}</b><span>${e.ppe ? `Level ${esc(e.ppe)}` : ''}${e.objective ? ` · ${esc(e.objective)}` : ''}</span></div>${e.exercise ? '<span class="ex">EX</span>' : ''}${st === 'out' ? pill(c, 'Out') : pill(c, `${m} of ${air} min`)}</div>
    ${st !== 'out' ? `<div class="hzbar" aria-hidden="true"><i style="width:${Math.min(100, Math.round(m / air * 100))}%;background:${c}"></i></div>` : ''}
    <p class="srsub${!e.backup && st !== 'out' ? ' warnl' : ''}">In ${esc(when(e.inAt))}${e.outAt ? `, out ${esc(when(e.outAt))}${e.decon ? ', through decon' : ''}` : ''}${e.backup ? ' · backup team ready' : ' · no backup team ready'}</p>
    ${st !== 'out' ? `<div class="btns"><button class="small${st === 'over' ? ' primary' : ''}" data-eout="${e.id}">Out</button><button class="small" data-eout="${e.id}" data-dec="1">Out, through decon</button>${e.backup ? '' : `<button class="small" data-ebk="${e.id}">Backup ready</button>`}</div>` : ''}</div>`;
}
function unitCard(u) {
  const st = UNIT_STATUS[u.status] || UNIT_STATUS.staged, dc = u.kind === 'decon';
  return `<div class="ccard${unitOpen(u) ? '' : ' re'}" style="--c:${st.color}">
    <div class="ch"><span class="an">${dc ? 'D' : 'T'}${u.n}</span><div class="am"><b>${esc(u.name)}</b><span>${esc(UNIT_KINDS[u.kind] || '')}${u.type ? ` · ${esc((dc ? DECON_TYPES : TEAM_TYPES)[u.type] || '')}` : ''}${u.agency ? ` · ${esc(u.agency)}` : ''}</span></div>${u.exercise ? '<span class="ex">EX</span>' : ''}
      <select data-ust="${u.id}" aria-label="Status of ${esc(u.name)}">${Object.entries(UNIT_STATUS).map(([k, v]) => `<option value="${k}"${k === u.status ? ' selected' : ''}>${esc(v.label)}</option>`).join('')}</select></div>
    ${dc ? `<div class="hzdc">${[['amb', 'Ambulatory'], ['nonamb', 'Non-ambulatory'], ['resp', 'Responders']].map(([k, l]) => `<span><b>${int(u[k])}</b>${l}<button class="small" data-dc="${u.id}:${k}" aria-label="Add one ${l.toLowerCase()} through ${esc(u.name)}">+1</button></span>`).join('')}</div>` : ''}
    ${u.note ? `<p class="srsub">${esc(u.note)}</p>` : ''}
    <div class="btns"><button class="small ghost" data-uedit="${u.id}">Edit</button></div></div>`;
}
function renderT2() {
  const all = t2s(), f = $('#tFilter').value, rad = +$('#tRad').value || 1, R = rels().filter(r => r.lat != null);
  const dist = (x) => R.length ? Math.min(...R.map(r => miles(r, x))) : null;
  $('#tnT2').textContent = all.length ? `(${all.length})` : '';
  let L = all.map(x => ({ ...x, mi: x.lat != null ? dist(x) : null }));
  if (f === 'near') L = L.filter(x => x.mi != null && x.mi <= rad).sort((a, b) => a.mi - b.mi);
  if (f === 'ehs') L = L.filter(x => tier2Ehs(x).length);
  $('#t2s').innerHTML = L.map(t2Card).join('') || `<p class="hint">${!all.length ? 'No Tier II facilities yet. Import the county Tier II CSV from the LEPC, or add facilities by hand.' : f === 'near' ? (R.length ? `None within ${rad} mi of a release on the map.` : 'Place a release on the map to see what is stored near it.') : 'None with that filter.'}</p>`;
}
function t2Card(f) {
  const on = S.open === f.id, ehs = tier2Ehs(f);
  return `<div class="ccard${on ? ' on' : ''}" style="--c:${ehs.length ? '#c77dff' : '#8d99ae'}" data-open="${f.id}">
    <div class="ch"><div class="am"><b>${esc(f.name)}</b><span>${esc([f.addr, f.city].filter(Boolean).join(', '))}${f.mi != null ? ` · ${f.mi.toFixed(1)} mi from a release` : ''}</span></div>${ehs.length ? pill('#c77dff', `${ehs.length} EHS`) : ''}</div>
    <p class="srsub">${(f.chems || []).slice(0, on ? 99 : 4).map(c => `${esc(c.name)}${c.maxLb ? ` (${Number(c.maxLb).toLocaleString('en-US')} lb)` : ''}${c.ehs ? ' <b class="hzehs">EHS</b>' : ''}`).join(' · ')}${!on && (f.chems || []).length > 4 ? ` · ${f.chems.length - 4} more` : ''}${f.lat == null ? ' · not on the map' : ''}</p>
    ${on ? `<div class="cd">${f.phone ? `<p class="meta">24-hour: <a href="tel:${esc(f.phone)}">${esc(f.phone)}</a>${f.contact ? `, ${esc(f.contact)}` : ''}</p>` : ''}<div class="btns"><button class="small" data-edit="t2">Edit</button><button class="small ghost danger" data-t2del>Remove</button></div></div>` : ''}</div>`;
}

// ── forms ───────────────────────────────────────────────────────────────
function placeBtn(r) { const has = S.draft || (r.lat != null ? { lat: r.lat, lon: r.lon } : null); return `<div class="pwplace"><button type="button" class="small" data-place>${has ? 'Move on map' : 'Place on map'}</button><span class="meta" id="placeTxt">${has ? `${(+has.lat).toFixed(5)}, ${(+has.lon).toFixed(5)}` : 'Not placed yet'}</span></div>`; }
const opts = (o, cur, lab = (x) => x.label ?? x) => Object.entries(o).map(([k, x]) => `<option value="${k}"${String(k) === String(cur) ? ' selected' : ''}>${esc(lab(x))}</option>`).join('');
const chk = (id, on, label) => `<label class="chk"><input type="checkbox" id="${id}"${on ? ' checked' : ''}> ${label}</label>`;
const FORMS = ['rel', 'notify', 'read', 'unit', 'entry', 't2'];
const COL = { rel: 'hzreleases', read: 'hzreadings', unit: 'hzunits', t2: 'tier2' };
function openForm(kind, rec = null, target = null) {
  if (kind !== 't2' && !needInc()) return;
  closeForm(); S.form = kind; S.edit = rec?.id || null; S.target = target; S.draft = null;
  const f = $(`#f-${kind}`); f.classList.remove('hidden');
  const r = rec || {}, v = (k) => esc(r[k] ?? '');
  const save = (t) => `<div class="btns"><button class="primary" data-save>${t}</button><button class="ghost" data-cancel>Cancel</button></div>`;
  if (kind === 'rel') f.innerHTML = `<h3>${rec ? `Edit R${r.n}` : 'Release'}</h3>
      <div class="row"><label>Product<input id="r_prod" list="chemNames" value="${v('product')}" placeholder="Chlorine; diesel; unknown white vapor" autocomplete="off"></label><label>UN number<input id="r_un" value="${v('un')}" placeholder="1017" inputmode="numeric"></label></div>
      <label>Where<input id="r_loc" value="${v('location')}" placeholder="US 175 eastbound at FM 148; Acme Chemical, 400 Industrial Blvd" autocomplete="off"></label>
      <div class="row three"><label>Quantity<input id="r_qty" type="number" min="0" step="any" value="${v('qty')}"></label><label>Unit<select id="r_unit">${opts(QTY_UNITS, r.unit || 'gal', x => x)}</select></label><label>Source<select id="r_src">${opts(SOURCES, r.source || 'fixed', x => x)}</select></label></div>
      <div class="row"><label>Responsible party<input id="r_rp" value="${v('rp')}" placeholder="Carrier, shipper or facility"></label><label>RP contact<input id="r_rpc" value="${v('rpContact')}" placeholder="Name and phone"></label></div>
      <div class="row"><label>Cleanup contractor<input id="r_con" value="${v('contractor')}"></label><label>Action level for readings (ppm)<input id="r_act" type="number" min="0" step="any" value="${v('actionPpm')}" placeholder="For PID or a chemical with no AEGL"></label></div>
      <div class="hzchk">${chk('r_water', r.reachedWater, 'Reached water (creek, lake, storm drain)')}${chk('r_rq', r.overRq, 'Above a reportable quantity')}${chk('r_dot', r.dotSerious, 'Transport: death, hospitalization, evacuation or major road closed an hour or more')}${chk('r_og', r.oilGas, 'Oil and gas (well, tank battery, gathering line)')}${chk('r_fire', r.fire, 'Fire involved')}</div>
      <label>Waterbody<input id="r_wb" value="${v('waterbody')}" placeholder="Kings Creek"></label>
      <label>Notes<input id="r_note" value="${v('note')}" placeholder="Valve on tank car, 1 gpm leak; dike holding"></label>${placeBtn(r)}${save(rec ? 'Save' : 'Add release')}`;
  else if (kind === 'notify') {
    const [rid, to] = String(target).split(':'), x = store.get('hzreleases', rid);
    f.innerHTML = `<h3>Notification for R${x.n} ${esc(x.product || '')}</h3>
      <div class="row"><label>To<select id="n_to">${opts(NOTIFY, to || 'nrc')}<option value="other">Other</option></select></label><label>When<input id="n_at" type="datetime-local" value="${esc(localInput(Date.now()))}"></label></div>
      <div class="row"><label>Called by<input id="n_by" placeholder="Responsible party; EOC; Fire Marshal" value="${esc(x.rp ? `${x.rp} (RP)` : '')}"></label><label>Report number<input id="n_no" placeholder="NRC 1398765"></label></div>
      <label>Other agency or note<input id="n_note"></label>${save('Record notification')}`;
  } else if (kind === 'read') {
    const R = rels(), def = r.releaseId || R.find(relOpen)?.id || '';
    f.innerHTML = `<h3>${rec ? 'Edit reading' : 'Air monitoring reading'}</h3>
      <div class="row"><label>Release<select id="a_rel"><option value="">None</option>${R.map(x => `<option value="${x.id}"${x.id === def ? ' selected' : ''}>${esc(relLabel(x))}</option>`).join('')}</select></label><label>Measuring<select id="a_gas">${opts(GASES, r.gas || 'chem')}</select></label></div>
      <div class="row three"><label>Value<input id="a_val" type="number" step="any" value="${v('value')}" inputmode="decimal"></label><label>Instrument<select id="a_ins">${opts(INSTRUMENTS, r.instrument || 'multi', x => x)}</select></label><label>When<input id="a_at" type="datetime-local" value="${esc(localInput(r.at || Date.now()))}"></label></div>
      <div class="row"><label>Where<input id="a_loc" value="${v('location')}" placeholder="Crandall ISD bus barn fence line" autocomplete="off"></label><label>Taken by<input id="a_by" value="${v('by')}" placeholder="Monitoring team or person"></label></div>
      <label>Notes<input id="a_note" value="${v('note')}" placeholder="Breathing zone; wind from the south at 8 mph"></label>${placeBtn(r)}${save(rec ? 'Save' : 'Add reading')}`;
  } else if (kind === 'unit') f.innerHTML = `<h3>${rec ? `Edit ${esc(r.name)}` : 'Team, decon line or contractor'}</h3>
      <div class="row"><label>Kind<select id="u_kind">${opts(UNIT_KINDS, r.kind || 'team', x => x)}</select></label><label>Name<input id="u_name" value="${v('name')}" placeholder="Dallas FD HM-1; Decon line 1" autocomplete="off"></label></div>
      <div class="row"><label>Type<select id="u_type"><option value="">Not given</option><optgroup label="Hazmat team">${opts(TEAM_TYPES, r.type, x => x)}</optgroup><optgroup label="Decon line">${opts(DECON_TYPES, r.type, x => x)}</optgroup></select></label><label>Agency<input id="u_ag" value="${v('agency')}"></label></div>
      <label>Notes<input id="u_note" value="${v('note')}" placeholder="Mass decon at the Crandall High south lot"></label>${placeBtn(r)}${save(rec ? 'Save' : 'Add')}`;
  else if (kind === 'entry') f.innerHTML = `<h3>Hot zone entry</h3>
      <div class="row"><label>Entry team<input id="e_team" list="hzTeams" placeholder="HM-1 entry 2" autocomplete="off"><datalist id="hzTeams">${units().filter(u => u.kind === 'team').map(u => `<option>${esc(u.name)}</option>`).join('')}</datalist></label><label>People in<input id="e_n" type="number" min="1" step="1" value="2"></label></div>
      <div class="row three"><label>PPE<select id="e_ppe">${opts(PPE, 'B', x => x)}</select></label><label>Rated air (min)<select id="e_air"><option>30</option><option selected>45</option><option>60</option></select></label><label>Time in<input id="e_in" type="datetime-local" value="${esc(localInput(Date.now()))}"></label></div>
      <label>Objective<input id="e_obj" placeholder="Recon and air monitoring; plug the valve"></label>
      ${chk('e_bk', true, 'Backup team dressed and ready')}${save('Start entry')}`;
  else if (kind === 't2') f.innerHTML = `<h3>${rec ? `Edit ${esc(r.name)}` : 'Tier II facility'}</h3>
      <div class="row"><label>Facility<input id="t_name" value="${v('name')}" autocomplete="off"></label><label>Address<input id="t_addr" value="${v('addr')}"></label></div>
      <div class="row"><label>24-hour phone<input id="t_ph" type="tel" value="${v('phone')}"></label><label>Contact<input id="t_con" value="${v('contact')}"></label></div>
      <label>Chemicals (one per line: name, CAS, maximum pounds, EHS)<textarea id="t_chem" rows="4" placeholder="Chlorine, 7782-50-5, 2000, EHS&#10;Diesel, , 12000">${esc((r.chems || []).map(c => [c.name, c.cas, c.maxLb ?? '', c.ehs ? 'EHS' : ''].join(', ').replace(/(, )+$/, '')).join('\n'))}</textarea></label>${placeBtn(r)}${save(rec ? 'Save' : 'Add facility')}`;
  f.querySelector('input, select')?.focus();
}
function closeForm() { for (const k of FORMS) { $(`#f-${k}`).classList.add('hidden'); $(`#f-${k}`).innerHTML = ''; } S.form = null; S.edit = null; S.target = null; S.draft = null; setPlacing(false); drawMap(); }
function saveForm() {
  if (!needMe()) return;
  const val = (id) => $(`#${id}`).value.trim(), ck = (id) => $(`#${id}`).checked, pos = S.draft ? { lat: S.draft.lat, lon: S.draft.lon } : {}, ex = { exercise: isEx() }, k = S.form;
  if (k === 'rel') {
    const prod = val('r_prod'), ch = CHEMICALS.find(c => c.name.toLowerCase() === prod.toLowerCase() || (val('r_un') && c.un === val('r_un').replace(/^un\s*/i, '')));
    const rec = { product: prod || ch?.name || '', un: val('r_un').replace(/^un\s*/i, '') || ch?.un || '', chemId: ch?.id || null, location: val('r_loc'), qty: numOrNull(val('r_qty')), unit: val('r_unit'), source: val('r_src'), rp: val('r_rp'), rpContact: val('r_rpc'), contractor: val('r_con'), actionPpm: numOrNull(val('r_act')), reachedWater: ck('r_water'), overRq: ck('r_rq'), dotSerious: ck('r_dot'), oilGas: ck('r_og'), fire: ck('r_fire'), waterbody: val('r_wb'), note: val('r_note'), ...pos };
    if (!rec.product && !rec.location) return toast('Give the product or where it is.', true);
    if (S.edit) { store.put('hzreleases', { id: S.edit, ...rec }); }
    else { const r = store.put('hzreleases', { incidentId: S.inc, n: nextN('hzreleases'), status: 'active', at: now(), by: me(), notified: [], lat: null, lon: null, ...ex, ...rec }); S.open = r.id; log(`Release R${r.n}: ${r.product || 'unknown product'}${r.un ? ` (UN ${r.un})` : ''} at ${r.location || 'the marked location'}${r.qty ? `, ${r.qty} ${QTY_UNITS[r.unit]}` : ''}, still releasing.`, { hzRelease: r.id }); }
  } else if (k === 'notify') {
    const rid = String(S.target).split(':')[0], x = store.get('hzreleases', rid), to = val('n_to');
    const n = { to, at: fromLocal($('#n_at').value), by: val('n_by'), reportNo: val('n_no'), other: val('n_note'), recordedBy: me() };
    store.put('hzreleases', { id: rid, notified: [...(x.notified || []), n] });
    log(`R${x.n} ${x.product || ''}: ${NOTIFY[to]?.label || n.other || 'agency'} notified${n.by ? ` by ${n.by}` : ''}${n.reportNo ? `, report ${n.reportNo}` : ''}.`, { hzRelease: rid });
  } else if (k === 'read') {
    const rec = { releaseId: val('a_rel') || null, gas: val('a_gas'), value: numOrNull(val('a_val')), instrument: val('a_ins'), at: fromLocal($('#a_at').value), location: val('a_loc'), by: val('a_by') || me(), note: val('a_note'), ...pos };
    if (rec.value == null) return toast('Enter the reading.', true);
    if (rec.gas === 'chem' && !rec.releaseId) return toast('Pick the release the chemical reading is for, or choose what was measured.', true);
    let id = S.edit;
    if (S.edit) store.put('hzreadings', { id: S.edit, ...rec });
    else { const x = store.put('hzreadings', { incidentId: S.inc, lat: null, lon: null, ...ex, ...rec }); id = x.id; }
    const x = store.get('hzreadings', id), a = assess(x), fl = a.over && outsideArea(x, areas());
    if (!S.edit) log(`Air reading: ${x.value} ${GASES[x.gas].unit} ${x.gas === 'chem' ? (store.get('hzreleases', x.releaseId)?.product || '') : GASES[x.gas].label.toLowerCase()} at ${x.location || 'a marked point'} (${a.term.toLowerCase()})${fl ? '. Above a limit OUTSIDE the threat area' : ''}.`, { hzReading: id });
    if (fl) toast('Above a limit outside the threat area. Tell the incident commander; the area does not change by itself.', true, 8000);
  } else if (k === 'unit') {
    const rec = { kind: val('u_kind'), name: val('u_name'), type: val('u_type'), agency: val('u_ag'), note: val('u_note'), ...pos };
    if (!rec.name) return toast('Name it.', true);
    if (S.edit) store.put('hzunits', { id: S.edit, ...rec });
    else { const u = store.put('hzunits', { incidentId: S.inc, n: nextN('hzunits'), status: 'staged', by: me(), lat: null, lon: null, amb: 0, nonamb: 0, resp: 0, ...ex, ...rec }); log(`${UNIT_KINDS[u.kind]} ${u.name} added, staged.`, { hzUnit: u.id }); }
  } else if (k === 'entry') {
    const rec = { team: val('e_team'), n: int(val('e_n')) || 1, ppe: val('e_ppe'), airMin: +val('e_air') || 30, inAt: fromLocal($('#e_in').value), objective: val('e_obj'), backup: ck('e_bk') };
    const e = store.put('hzentries', { incidentId: S.inc, by: me(), ...ex, ...rec });
    log(`Hot zone entry: ${e.team || 'entry team'}, ${e.n} in, Level ${e.ppe}, ${e.airMin} min rated air${e.objective ? `, to ${e.objective}` : ''}${e.backup ? '' : '. No backup team ready'}.`, { hzEntry: e.id });
  } else if (k === 't2') {
    const chems = val('t_chem').split('\n').map(l => l.split(',').map(x => x.trim())).filter(p => p[0]).map(([name, cas = '', lb = '', e = '']) => ({ name, cas, maxLb: numOrNull(lb.replace(/,/g, '')), ehs: /ehs|yes|^y$/i.test(e) }));
    const rec = { name: val('t_name'), addr: val('t_addr'), phone: val('t_ph'), contact: val('t_con'), chems, ...pos };
    if (!rec.name) return toast('Name the facility.', true);
    if (S.edit) store.put('tier2', { id: S.edit, ...rec }); else store.put('tier2', { lat: null, lon: null, ...rec });
  }
  closeForm(); render();
}
async function importTier2(file) {
  const rows = parseCSV(await file.text());
  if (rows.length < 2) return toast('That file has no rows.', true);
  const head = rows[0], objs = rows.slice(1).map(r => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
  const facs = tier2FromRows(objs);
  if (!facs.length) return toast('No facilities found. The file needs a facility name column.', true);
  const have = new Map(t2s().map(f => [`${f.name.toLowerCase()}|${(f.addr || '').toLowerCase()}`, f]));
  let added = 0, updated = 0;
  for (const f of facs) { const o = have.get(`${f.name.toLowerCase()}|${(f.addr || '').toLowerCase()}`); if (o) { store.put('tier2', { id: o.id, ...f, lat: f.lat ?? o.lat, lon: f.lon ?? o.lon }); updated++; } else { store.put('tier2', f); added++; } }
  const noLoc = facs.filter(f => f.lat == null).length;
  toast(`${added} facilities added, ${updated} updated.${noLoc ? ` ${noLoc} have no latitude and longitude: open each and place it on the map.` : ''}`, false, 7000);
  $('#tFilter').value = 'all'; render();
}

// ── map ─────────────────────────────────────────────────────────────────
const map = new maplibregl.Map({ container: 'map', style: buildStyle('dark'), center: [-96.45, 32.6], zoom: 10, attributionControl: { compact: true } });
map.addControl(new maplibregl.NavigationControl({ showCompass: true }), 'top-right');
map.addControl(new maplibregl.ScaleControl({ unit: 'imperial' }), 'bottom-right');
let mapReady = false, fitted = false;
map.on('load', () => {
  for (const s of ['area', 't2', 'unit', 'read', 'rel', 'draft']) map.addSource(s, { type: 'geojson', data: EMPTY });
  map.addLayer({ id: 'area', type: 'fill', source: 'area', paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.12 } });
  map.addLayer({ id: 'area-l', type: 'line', source: 'area', paint: { 'line-color': ['get', 'color'], 'line-width': 2, 'line-dasharray': ['case', ['get', 'proposed'], ['literal', [2, 2]], ['literal', [1, 0]]] } });
  map.addLayer({ id: 't2', type: 'circle', source: 't2', paint: { 'circle-radius': 6, 'circle-color': ['get', 'color'], 'circle-stroke-color': '#04070b', 'circle-stroke-width': 1.5 } });
  map.addLayer({ id: 'unit', type: 'circle', source: 'unit', paint: { 'circle-radius': 7, 'circle-color': '#4cc9f0', 'circle-stroke-color': '#fff', 'circle-stroke-width': 1 } });
  map.addLayer({ id: 'read', type: 'circle', source: 'read', paint: { 'circle-radius': ['case', ['get', 'flag'], 9, 6], 'circle-color': ['get', 'color'], 'circle-stroke-color': ['case', ['get', 'flag'], '#fff', '#04070b'], 'circle-stroke-width': ['case', ['get', 'flag'], 3, 1] } });
  map.addLayer({ id: 'rel', type: 'circle', source: 'rel', paint: { 'circle-radius': ['case', ['get', 'sel'], 13, 11], 'circle-color': ['get', 'color'], 'circle-stroke-color': '#04070b', 'circle-stroke-width': 2 } });
  map.addLayer({ id: 'rel-n', type: 'symbol', source: 'rel', layout: { 'text-field': ['get', 'label'], 'text-size': 10, 'text-font': ['Noto Sans Bold'], 'text-allow-overlap': true }, paint: { 'text-color': '#04070b' } });
  map.addLayer({ id: 'draft', type: 'circle', source: 'draft', paint: { 'circle-radius': 9, 'circle-color': '#fff', 'circle-stroke-color': '#ff3b5c', 'circle-stroke-width': 3 } });
  addBoundaries(map, { before: 'area' });
  layerPanel(map, { key: 'hazmat', groups: [
    { id: 'rel', label: 'Releases', swatch: '#ff3b5c', layers: ['rel', 'rel-n'], on: true },
    { id: 'read', label: 'Air readings (by level)', swatch: '#ff9f1c', layers: ['read'], on: true },
    { id: 'area', label: 'Threat and protective action areas', swatch: '#ffd166', layers: ['area', 'area-l'], on: true },
    { id: 'unit', label: 'Decon lines and teams', swatch: '#4cc9f0', layers: ['unit'], on: true },
    { id: 't2', label: 'Tier II facilities', swatch: '#c77dff', layers: ['t2'], on: true },
    ...BOUNDARY_GROUPS] });
  mapReady = true; drawMap();
});
const pt = (x, props) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [+x.lon, +x.lat] }, properties: { id: x.id, sel: S.open === x.id, ...props } });
const placed = (a) => a.filter(x => x.lat != null && isFinite(x.lat));
const ACOL = { evacuate: '#ff3b5c', shelter: '#ff9f1c', warn: '#ffd166' };
function drawMap() {
  if (!mapReady) return;
  const R = placed(rels()), A = placed(reads()), U = placed(units()), T = placed(t2s()), AR = areas().filter(a => a.geometry && a.status !== 'lifted');
  map.getSource('rel').setData({ type: 'FeatureCollection', features: R.map(r => pt(r, { color: (CONTAIN[r.status] || CONTAIN.active).color, label: `R${r.n}` })) });
  map.getSource('read').setData({ type: 'FeatureCollection', features: A.map(x => { const a = assess(x); return pt(x, { color: LVC[a.level], flag: a.over && outsideArea(x, areas()) }); }) });
  map.getSource('unit').setData({ type: 'FeatureCollection', features: U.map(u => pt(u, {})) });
  map.getSource('t2').setData({ type: 'FeatureCollection', features: T.map(f => pt(f, { color: tier2Ehs(f).length ? '#c77dff' : '#8d99ae' })) });
  map.getSource('area').setData({ type: 'FeatureCollection', features: AR.map(a => ({ type: 'Feature', geometry: a.geometry, properties: { id: a.id, color: ACOL[a.action] || '#ffd166', proposed: a.status === 'proposed' } })) });
  map.getSource('draft').setData(S.draft ? { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [S.draft.lon, S.draft.lat] }, properties: {} }] } : EMPTY);
  const all = [...R, ...A];
  if (!fitted && all.length) { fitted = true; const b = new maplibregl.LngLatBounds(); all.forEach(p => b.extend([+p.lon, +p.lat])); map.fitBounds(b, { padding: 80, maxZoom: 14, duration: 0 }); }
  $('#legend').innerHTML = `${Object.values(CONTAIN).slice(0, 3).map(c => `<span><i style="background:${c.color}"></i>${esc(c.label)}</span>`).join('')}<span><i style="background:${LVC[4]};outline:2px solid #fff"></i>Reading above a limit outside the area</span><span><i style="background:#c77dff"></i>Tier II with EHS</span>`;
}
function setPlacing(on) { S.place = on; $('#placing').classList.toggle('hidden', !on); map.getCanvas().style.cursor = on ? 'crosshair' : ''; }
map.on('click', (e) => {
  if (S.place) { S.draft = { lat: e.lngLat.lat, lon: e.lngLat.lng }; setPlacing(false); const t = $('#placeTxt'); if (t) t.textContent = `${S.draft.lat.toFixed(5)}, ${S.draft.lon.toFixed(5)}`; drawMap(); return; }
  const f = map.queryRenderedFeatures(e.point, { layers: ['rel', 'read', 't2'].filter(l => map.getLayer(l)) })[0];
  if (f) { setTab({ rel: 'rel', read: 'air', t2: 't2' }[f.layer.id]); if (f.layer.id === 't2') $('#tFilter').value = 'all'; S.open = f.properties.id; render(); document.querySelector(`[data-open="${f.properties.id}"]`)?.scrollIntoView({ block: 'center' }); }
});
for (const l of ['rel', 'read', 't2']) { map.on('mouseenter', l, () => { if (!S.place) map.getCanvas().style.cursor = 'pointer'; }); map.on('mouseleave', l, () => { if (!S.place) map.getCanvas().style.cursor = ''; }); }
$('#bPlaceCancel').addEventListener('click', () => setPlacing(false));

// ── events ──────────────────────────────────────────────────────────────
function setTab(t) { S.tab = t; $$('[data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === t && b.getAttribute('role') === 'tab')); $$('.pwtab').forEach(s => s.classList.toggle('hidden', s.id !== `tab-${t}`)); try { localStorage.setItem('emt:hazmatTab', t); } catch { /* none */ } }
$('#inc').addEventListener('change', (e) => { S.inc = e.target.value || null; S.open = null; closeForm(); fitted = false; if (S.inc) store.saveSettings({ lastIncident: S.inc }); const u = new URL(location.href); if (S.inc) u.searchParams.set('incident', S.inc); history.replaceState(null, '', u); render(); });
$('#me').addEventListener('change', (e) => setCurrentUser(e.target.value.trim()));
$('#aFilter').addEventListener('change', renderReads);
$('#tFilter').addEventListener('change', renderT2);
$('#tRad').addEventListener('change', render);
$('#t2File').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) importTier2(f); e.target.value = ''; });
function entryOut(id, decon) { if (!needMe()) return; const e = store.get('hzentries', id); store.put('hzentries', { id, outAt: now(), decon: !!decon }); log(`Hot zone entry ${e.team || ''} out after ${onAir(e)} min${decon ? ', through decon' : ''}.`, { hzEntry: id }); render(); }
document.addEventListener('change', (e) => {
  const d = e.target.dataset;
  if (d.cst) { if (!needMe()) { renderRels(); return; } const r = store.get('hzreleases', d.cst); store.put('hzreleases', { id: r.id, status: e.target.value, ...(e.target.value === 'closed' ? { closedAt: now() } : {}) }); log(`R${r.n} ${r.product || ''}: ${CONTAIN[e.target.value].label.toLowerCase()}.`, { hzRelease: r.id }); render(); return; }
  if (d.ust) { if (!needMe()) { renderOps(); return; } const u = store.get('hzunits', d.ust); store.put('hzunits', { id: u.id, status: e.target.value }); log(`${u.name}: ${UNIT_STATUS[e.target.value].label.toLowerCase()}.`, { hzUnit: u.id }); render(); }
});
document.addEventListener('click', (e) => {
  const tb = e.target.closest('[data-tab]'); if (tb) return setTab(tb.dataset.tab);
  if (e.target.closest('[data-place]')) { setPlacing(true); return; }
  const add = e.target.closest('[data-add]')?.dataset.add; if (add) return openForm(add);
  if (e.target.closest('[data-save]')) return saveForm();
  if (e.target.closest('[data-cancel]')) return closeForm();
  const csv = e.target.closest('[data-csv]')?.dataset.csv; if (csv) return exportCsv(csv);
  const nt = e.target.closest('[data-ntf]')?.dataset.ntf; if (nt) { if (!needMe()) return; return openForm('notify', null, nt); }
  const nto = e.target.closest('[data-ntfo]')?.dataset.ntfo; if (nto) { if (!needMe()) return; return openForm('notify', null, `${nto}:other`); }
  const eo = e.target.closest('[data-eout]'); if (eo) return entryOut(eo.dataset.eout, eo.dataset.dec);
  const bk = e.target.closest('[data-ebk]')?.dataset.ebk; if (bk) { if (!needMe()) return; store.put('hzentries', { id: bk, backup: true }); log(`Backup team ready for ${store.get('hzentries', bk).team || 'the entry'}.`, { hzEntry: bk }); render(); return; }
  const dc = e.target.closest('[data-dc]')?.dataset.dc; if (dc) { if (!needMe()) return; const [id, k] = dc.split(':'), u = store.get('hzunits', id); store.put('hzunits', { id, [k]: int(u[k]) + 1 }); render(); return; }
  const ue = e.target.closest('[data-uedit]')?.dataset.uedit; if (ue) return openForm('unit', store.get('hzunits', ue));
  if (e.target.closest('select, input, a')) return;
  const card = e.target.closest('[data-open]');
  if (card && !e.target.closest('.cd') && !e.target.closest('.btns') && !e.target.closest('.hznot')) { S.open = S.open === card.dataset.open ? null : card.dataset.open; render(); return; }
  const id = S.open; if (!id) return;
  const ed = e.target.dataset.edit; if (ed) return openForm(ed, store.get(COL[ed], id));
  if (e.target.closest('[data-rdel]')) { if (!needMe()) return; const x = store.get('hzreadings', id); if (confirm('Remove this reading? It stays on the log.')) { store.put('hzreadings', { id, deletedAt: now() }); log(`Air reading removed: ${x.value} ${GASES[x.gas].unit} at ${x.location || 'a marked point'}.`, { hzReading: id }); render(); } return; }
  if (e.target.closest('[data-t2del]')) { const f = store.get('tier2', id); if (confirm(`Remove ${f.name} from the Tier II list?`)) { store.put('tier2', { id, deletedAt: now() }); render(); } }
});
function exportCsv(kind) {
  let rows, name;
  if (kind === 't2') { name = 'tier2_facilities'; rows = [['Facility', 'Address', 'City', 'Lat', 'Lon', '24-hour phone', 'Contact', 'Chemical', 'CAS', 'Max amount (lb)', 'EHS']]; for (const f of t2s()) for (const c of (f.chems?.length ? f.chems : [{}])) rows.push([f.name, f.addr, f.city, f.lat ?? '', f.lon ?? '', f.phone, f.contact, c.name || '', c.cas || '', c.maxLb ?? '', c.ehs ? 'Y' : '']); download(`${name}.csv`, rows.map(r => r.map(q).join(',')).join('\r\n'), 'text/csv'); return; }
  if (!needInc()) return;
  if (kind === 'rel') { name = 'releases'; rows = [['No.', 'Product', 'UN', 'Location', 'Lat', 'Lon', 'Quantity', 'Unit', 'Source', 'Status', 'Reached water', 'Waterbody', 'Above RQ', 'Responsible party', 'RP contact', 'Contractor', 'Reported', 'Notifications', 'Not yet confirmed', 'Notes', 'Exercise']]; for (const r of rels()) rows.push([r.n, r.product, r.un, r.location, r.lat ?? '', r.lon ?? '', r.qty ?? '', QTY_UNITS[r.unit], SOURCES[r.source], CONTAIN[r.status]?.label, r.reachedWater ? 'Y' : '', r.waterbody, r.overRq ? 'Y' : '', r.rp, r.rpContact, r.contractor, r.at || r.createdAt, (r.notified || []).map(n => `${NOTIFY[n.to]?.label || n.other} ${n.at}${n.reportNo ? ` #${n.reportNo}` : ''}${n.by ? ` by ${n.by}` : ''}`).join('; '), notifyMissing(r).map(k => NOTIFY[k].label).join('; '), r.note, r.exercise ? 'yes' : '']); }
  if (kind === 'read') { name = 'air_readings'; rows = [['Time', 'Release', 'Measuring', 'Value', 'Unit', 'Assessment', 'Outside threat area', 'Instrument', 'Location', 'Lat', 'Lon', 'Taken by', 'Notes', 'Exercise']]; for (const x of reads()) { const a = assess(x), r = store.get('hzreleases', x.releaseId); rows.push([x.at, r ? relLabel(r) : '', x.gas === 'chem' ? r?.product : GASES[x.gas].label, x.value, GASES[x.gas].unit, a.term, a.over && outsideArea(x, areas()) ? 'Y' : '', INSTRUMENTS[x.instrument], x.location, x.lat ?? '', x.lon ?? '', x.by, x.note, x.exercise ? 'yes' : '']); } }
  if (kind === 'ops') { name = 'hazmat_teams_entries_decon'; rows = [['Record', 'Name or team', 'Kind or PPE', 'Type', 'Agency', 'Status', 'In', 'Out', 'Rated air (min)', 'People', 'Backup ready', 'Ambulatory', 'Non-ambulatory', 'Responders', 'Notes', 'Exercise']];
    for (const u of units()) rows.push(['Unit', u.name, UNIT_KINDS[u.kind], (u.kind === 'decon' ? DECON_TYPES : TEAM_TYPES)[u.type] || '', u.agency, UNIT_STATUS[u.status]?.label, '', '', '', '', '', u.kind === 'decon' ? int(u.amb) : '', u.kind === 'decon' ? int(u.nonamb) : '', u.kind === 'decon' ? int(u.resp) : '', u.note, u.exercise ? 'yes' : '']);
    for (const x of entries()) rows.push(['Entry', x.team, `Level ${x.ppe}`, '', '', x.outAt ? 'Out' : 'In', x.inAt, x.outAt || '', x.airMin, x.n, x.backup ? 'Y' : 'N', '', '', '', x.objective, x.exercise ? 'yes' : '']); }
  download(`${fileBase()}_${name}.csv`, rows.map(r => r.map(q).join(',')).join('\r\n'), 'text/csv');
}
$('#bStatus').addEventListener('click', () => {
  const box = $('#statusBox'); if (!box.classList.contains('hidden')) { box.classList.add('hidden'); return; }
  const txt = statusText({ incident: inc(), releases: rels(), readings: reads(), units: units(), entries: entries(), areas: areas(), chemOf, assess });
  box.innerHTML = `<h3>Oil and hazmat status</h3><textarea id="stTxt" rows="${Math.min(16, txt.split('\n').length + 1)}">${esc(txt)}</textarea><div class="btns"><button class="small" id="stCopy">Copy</button><button class="small primary-soft" id="stLog">Put on the log</button><button class="small ghost" id="stClose">Close</button></div>`;
  box.classList.remove('hidden');
});
$('#statusBox').addEventListener('click', async (e) => {
  if (e.target.id === 'stClose') $('#statusBox').classList.add('hidden');
  if (e.target.id === 'stCopy') { try { await navigator.clipboard.writeText($('#stTxt').value); toast('Copied.'); } catch { $('#stTxt').select(); toast('Select all and copy.', true); } }
  if (e.target.id === 'stLog') { if (!needMe()) return; store.put('log', { incidentId: S.inc, kind: 'report', text: $('#stTxt').value, at: now(), from: me(), fromPosition: positionOf(me(), S.inc) || '', esf: 10, exercise: isEx() }); toast('Oil and hazmat status is on the log.'); $('#statusBox').classList.add('hidden'); }
});
for (const c of ['hzreleases', 'hzreadings', 'hzunits', 'hzentries', 'tier2', 'areas', 'incidents']) store.on(c, () => { if (c === 'incidents') renderIncidents(); if (!S.form) render(); });
// Air clocks move: redraw every 30 seconds.
setInterval(() => { if (!S.form) render(); }, 30000);

// ── start ───────────────────────────────────────────────────────────────
S.inc = new URLSearchParams(location.search).get('incident') || null;
try { const t = localStorage.getItem('emt:hazmatTab'); if (['rel', 'air', 'ops', 't2'].includes(t)) setTab(t); } catch { /* none */ }
renderIncidents(); render();
