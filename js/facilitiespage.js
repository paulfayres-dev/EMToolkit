// Facilities page: the one facilities register for the whole toolkit. List and
// map, filters, add / edit / delete, import (CSV, GeoJSON, KML, OpenStreetMap),
// CSV export and the sharing status. Reference data: no exercise flag.
// STEAR registrants are personal information: shown here only as a count.
/* global maplibregl */
import { esc } from './store.js';
import { mountShell } from './shell.js';
import { buildStyle } from './mapview.js';
import { attachAddFacility } from './addfacility.js';
import {
  FAC_CATS, catOf, CI_SECTORS, LIFELINES, lifelineOf, lifelineLabel, sectorLabel, facilityDefaults, withDefaults, isSensitive,
  loadFacilities, saveFacilities, mergeFacilities, newId, parseFacilityFile, fetchOSMFacilities, facilityIconImages, registerCSV,
  onFacilities, syncFacilities, syncState, syncText, hasSignIn, autoSync, adoptAgency } from './facilities.js';

mountShell({ module: 'facilities' });
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const S = { list: [], open: null, edit: null, draft: null, place: false, busy: false };
function toast(msg, err, ms = 5000) { const t = $('#toast'); t.textContent = msg; t.classList.toggle('err', !!err); t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), ms); }
function download(name, text, type) { const u = URL.createObjectURL(new Blob([text], { type })); const l = document.createElement('a'); l.href = u; l.download = name; l.click(); setTimeout(() => URL.revokeObjectURL(u), 2000); }
const EMPTY = { type: 'FeatureCollection', features: [] };
const n0 = (v) => (+v || 0).toLocaleString('en-US');
const catOpts = (sel, { all = false, steer = true } = {}) => (all ? '<option value="">All categories</option>' : '') + Object.entries(FAC_CATS).filter(([k]) => steer || k !== 'steer').map(([k, c]) => `<option value="${k}"${k === sel ? ' selected' : ''}>${esc(c.label)}</option>`).join('');
const lifeOpts = (sel, first = 'None') => `<option value="">${first}</option>` + LIFELINES.map(l => `<option value="${l.id}"${l.id === sel ? ' selected' : ''}>${esc(l.label)}</option>`).join('');
const secOpts = (sel, first = 'None') => `<option value="">${first}</option>` + CI_SECTORS.map(c => `<option value="${c.id}"${c.id === sel ? ' selected' : ''}>${esc(c.label)}</option>`).join('');

// ── sharing status ──────────────────────────────────────────────────────
function renderSync() {
  const st = syncState(), shared = st.mode === 'shared', steer = S.list.filter(isSensitive).length;
  const signed = hasSignIn();
  let h = `<p><b>${esc(syncText(st))}</b></p>`;
  if (shared && st.localOnly) h += `<p class="meta">${n0(st.localOnly)} change${st.localOnly === 1 ? ' is' : 's are'} on this device only${st.canEdit ? ' (not saved on the server yet)' : ': only admins and editors can change the shared list'}.</p>`;
  if (shared && st.error) h += `<p class="meta warnl">Last problem: ${esc(st.error)}</p>`;
  if (!signed) h += '<p class="meta">Sign in on the <a href="agencies.html">Agencies</a> page to share this list with your agency. Until then it stays in this browser.</p>';
  if (steer) h += `<p class="meta">${n0(steer)} STEAR registrant${steer === 1 ? '' : 's'} on this device only. Never sent to the server.</p>`;
  if (st.reason === 'otheragency') h += `<p class="meta">To share with ${esc(st.agencyName || 'this agency')} instead, export a CSV first if you need this list, then switch. The device list is replaced by that agency's register; STEAR registrants stay.</p><div class="btns"><button class="small" id="bAdopt">Switch this device to ${esc(st.agencyName || 'this agency')}</button></div>`;
  if (signed) h += `<div class="btns"><button class="small" id="bSync"${S.busy ? ' disabled' : ''}>${S.busy ? 'Syncing…' : 'Sync now'}</button></div>`;
  const el = $('#sync'); el.innerHTML = h; el.style.setProperty('--c', shared ? '#2ee6a6' : st.reason === 'error' ? '#ff9f1c' : '#5b6b80');
}

// ── summary and list ────────────────────────────────────────────────────
const pub = () => S.list.filter(f => !isSensitive(f));
function filtered() {
  const q = $('#q').value.trim().toLowerCase(), c = $('#fCat').value, l = $('#fLife').value, s = $('#fSec').value, crit = $('#fCrit').checked;
  return pub().filter(f => (!c || f.cat === c) && (!l || (l === '-' ? !f.lifeline : f.lifeline === l)) && (!s || f.ciSector === s) && (!crit || f.critical)
    && (!q || `${f.name} ${f.addr || ''} ${f.notes || ''}`.toLowerCase().includes(q)))
    .sort((a, b) => !!b.critical - !!a.critical || String(a.name).localeCompare(String(b.name)));
}
function renderSum() {
  const P = pub(), crit = P.filter(f => f.critical), cur = $('#fCrit').checked ? $('#fLife').value : '';
  const by = (id) => crit.filter(f => (f.lifeline || '') === id).length;
  $('#sum').innerHTML = P.length ? `<div class="fcsum" aria-label="Critical facilities by lifeline"><button data-life="*" class="${$('#fCrit').checked && !cur ? 'on' : ''}" style="--c:#ff9f1c"><b>${n0(crit.length)}</b> critical of ${n0(P.length)}</button>${LIFELINES.map(l => by(l.id) ? `<button data-life="${l.id}" class="${cur === l.id ? 'on' : ''}" style="--c:${l.color}" title="Critical facilities in the ${esc(l.label)} lifeline"><b>${by(l.id)}</b> ${esc(l.short)}</button>` : '').join('')}${by('') ? `<button data-life="-" class="${cur === '-' ? 'on' : ''}" style="--c:#5b6b80"><b>${by('')}</b> no lifeline</button>` : ''}</div>` : '';
}
function row(f) {
  const c = catOf(f.cat), l = lifelineOf(f.lifeline), on = S.open === f.id;
  return `<div class="fcrow${on ? ' on' : ''}" style="--c:${c.color}" data-open="${esc(f.id)}"><span class="fi" aria-hidden="true">${c.icon}</span><div class="fm"><b>${esc(f.name)}</b><span>${esc(c.label)}${f.addr ? ` · ${esc(f.addr)}` : ''}</span></div>
    <div class="tags">${f.critical ? '<span class="fctag crit">Critical</span>' : ''}${l ? `<span class="fctag" style="--c:${l.color}">${esc(l.short)}</span>` : ''}</div></div>
    ${on ? `<div class="fcdet">${f.ciSector ? `<p>CISA sector: ${esc(sectorLabel(f.ciSector))}</p>` : ''}${l ? `<p>Lifeline: ${esc(l.label)}</p>` : ''}
      ${f.pop ? `<p>People usually there: ${n0(f.pop)}</p>` : ''}${capText(f) ? `<p>${esc(capText(f))}</p>` : ''}${f.afn || f.pets ? `<p>${[f.afn && 'Access and functional needs', f.pets && 'Pets accepted'].filter(Boolean).join(' · ')}</p>` : ''}
      ${f.contact ? `<p>Contact: ${esc(f.contact)}</p>` : ''}${f.notes ? `<p>${esc(f.notes)}</p>` : ''}
      <p class="meta">${(+f.lat).toFixed(5)}, ${(+f.lon).toFixed(5)}${f.src ? ` · ${esc(f.src)}` : ''}${f.cloudId ? ' · shared' : ' · this device'}</p>
      <div class="btns"><button class="small" data-edit="${esc(f.id)}">Edit</button><button class="small ghost" data-zoom="${esc(f.id)}">Show on map</button><button class="small ghost danger" data-del="${esc(f.id)}">Delete</button></div></div>` : ''}`;
}
function capText(f) {
  const c = f.capacity || {};
  return [c.beds != null && c.beds !== '' ? `${n0(c.beds)} beds` : '', c.shelterSpaces != null && c.shelterSpaces !== '' ? `${n0(c.shelterSpaces)} shelter spaces` : '', c.generator ? 'generator' : c.generator === false ? 'no generator' : '', c.fuelDays != null && c.fuelDays !== '' ? `${c.fuelDays} days of fuel` : ''].filter(Boolean).join(' · ');
}
function renderList() {
  const L = filtered(), MAX = 300, steer = S.list.filter(isSensitive).length;
  $('#count').textContent = `(${n0(pub().length)})`;
  $('#list').innerHTML = (steer ? `<div class="fcsteer">${n0(steer)} STEAR registrant${steer === 1 ? '' : 's'} not listed or mapped here (personal information, this device only). Manage them in the <a href="plume.html">Hazmat plume tool</a>.</div>` : '')
    + (L.length ? L.slice(0, MAX).map(row).join('') + (L.length > MAX ? `<p class="fcmore">Showing ${MAX} of ${n0(L.length)}. Search or filter to narrow.</p>` : '')
      : `<p class="hint">${pub().length ? 'None match the filters.' : 'No facilities yet. Add one, use + Facility on any map, import a file or find them on OpenStreetMap.'}</p>`);
}
function render() { renderSync(); renderSum(); renderList(); drawMap(); }

// ── form ────────────────────────────────────────────────────────────────
function openForm(f) {
  S.edit = f?.id || null; S.draft = f ? { lat: f.lat, lon: f.lon } : (S.draft || null);
  const r = f || { cat: 'school', ...facilityDefaults('school') }, v = (k) => esc(r[k] ?? ''), cap = r.capacity || {};
  const el = $('#form'); el.classList.remove('hidden');
  el.innerHTML = `<h3>${f ? `Edit ${esc(f.name)}` : 'New facility'}</h3>
    <div class="row"><label>Name<input id="f_name" value="${v('name')}" maxlength="200" autocomplete="off"></label><label>Category<select id="f_cat">${catOpts(r.cat, { steer: !f || isSensitive(f) })}</select></label></div>
    <label class="chk"><input type="checkbox" id="f_crit"${r.critical ? ' checked' : ''}> Critical infrastructure</label>
    <div class="row"><label>Community lifeline<select id="f_life">${lifeOpts(r.lifeline)}</select></label><label>CISA sector<select id="f_sec">${secOpts(r.ciSector)}</select></label></div>
    <label>Address<input id="f_addr" value="${v('addr')}" maxlength="300"></label>
    <div class="pwplace"><button type="button" class="small" id="bPlace">${S.draft ? 'Move on map' : 'Place on map'}</button><span class="meta" id="placeTxt">${S.draft ? `${(+S.draft.lat).toFixed(5)}, ${(+S.draft.lon).toFixed(5)}` : 'Not placed yet'}</span></div>
    <div class="fcgrid4"><label>People usually there<input id="f_pop" type="number" min="0" step="1" value="${v('pop')}"></label><label>Beds<input id="f_beds" type="number" min="0" step="1" value="${esc(cap.beds ?? '')}"></label><label>Shelter spaces<input id="f_sp" type="number" min="0" step="1" value="${esc(cap.shelterSpaces ?? '')}"></label><label>Days of fuel<input id="f_fuel" type="number" min="0" step="0.5" value="${esc(cap.fuelDays ?? '')}"></label></div>
    <div class="btns"><label class="chk"><input type="checkbox" id="f_gen"${cap.generator ? ' checked' : ''}> Generator</label><label class="chk"><input type="checkbox" id="f_afn"${r.afn ? ' checked' : ''}> Access and functional needs</label><label class="chk"><input type="checkbox" id="f_pets"${r.pets ? ' checked' : ''}> Pets accepted</label></div>
    <label>Contact<input id="f_contact" value="${v('contact')}" maxlength="300" placeholder="Name, role, how to reach them"></label>
    <label>Notes<input id="f_notes" value="${v('notes')}" maxlength="2000"></label>
    <p class="meta" id="f_steer"${isSensitive(r) ? '' : ' hidden'}>STEAR registrants stay on this device only and are never shared.</p>
    <div class="btns"><button class="primary" id="bSave">${f ? 'Save' : 'Add facility'}</button><button class="ghost" id="bCancel">Cancel</button></div>`;
  const touched = {};
  $('#f_crit').addEventListener('change', () => { touched.c = 1; }); $('#f_life').addEventListener('change', () => { touched.l = 1; }); $('#f_sec').addEventListener('change', () => { touched.s = 1; });
  $('#f_cat').addEventListener('change', () => {
    const d = facilityDefaults($('#f_cat').value);
    if (!f) { if (!touched.c) $('#f_crit').checked = d.critical; if (!touched.l) $('#f_life').value = d.lifeline; if (!touched.s) $('#f_sec').value = d.ciSector; }
    $('#f_steer').hidden = !isSensitive({ cat: $('#f_cat').value });
  });
  el.scrollIntoView({ block: 'nearest' }); $('#f_name').focus();
}
function closeForm() { S.edit = null; S.draft = null; $('#form').classList.add('hidden'); $('#form').innerHTML = ''; setPlacing(false); drawMap(); }
function saveForm() {
  const val = (id) => $(`#${id}`).value.trim(), num = (id) => { const x = val(id); return x === '' || !Number.isFinite(+x) ? undefined : +x; };
  const name = val('f_name');
  if (!name) return toast('Name the facility.', true);
  if (!S.draft) return toast('Place it on the map first.', true);
  const cap = {}; if (num('f_beds') != null) cap.beds = num('f_beds'); if (num('f_sp') != null) cap.shelterSpaces = num('f_sp'); if (num('f_fuel') != null) cap.fuelDays = num('f_fuel'); if ($('#f_gen').checked) cap.generator = true;
  const rec = { name, cat: val('f_cat'), critical: $('#f_crit').checked, lifeline: val('f_life'), ciSector: val('f_sec'), addr: val('f_addr') || undefined,
    lat: +(+S.draft.lat).toFixed(6), lon: +(+S.draft.lon).toFixed(6), pop: num('f_pop'), capacity: Object.keys(cap).length ? cap : undefined,
    afn: $('#f_afn').checked || undefined, pets: $('#f_pets').checked || undefined, contact: val('f_contact') || undefined, notes: val('f_notes') || undefined };
  const list = loadFacilities();
  if (S.edit) { const f = list.find(x => x.id === S.edit); if (!f) return toast('That facility is gone (deleted elsewhere?).', true); Object.assign(f, rec); }
  else { const f = { id: newId(), src: 'added by hand', ...rec }; list.push(f); S.open = f.id; }
  if (!saveFacilities(list)) return toast('This browser is out of storage space. Export the list to keep it.', true);
  toast(`${S.edit ? 'Saved' : 'Added'} ${name}.`);
  closeForm(); load();
}
function del(id) {
  const list = loadFacilities(), f = list.find(x => x.id === id); if (!f) return;
  const shared = syncState().mode === 'shared' && f.cloudId;
  if (!confirm(`Delete ${f.name}?${shared ? ' It is removed for everyone in your agency.' : ''}`)) return;
  saveFacilities(list.filter(x => x.id !== id)); S.open = null; load(); toast(`Deleted ${f.name}.`);
}

// ── import ──────────────────────────────────────────────────────────────
async function importFiles(files) {
  const list = loadFacilities(); const msgs = [];
  for (const file of files) {
    try {
      const { items, skipped, format } = parseFacilityFile(file.name, await file.text(), $('#defCat').value);
      items.forEach(withDefaults);
      const n = mergeFacilities(list, items);
      msgs.push(`${file.name} (${format}): ${n} added${items.length - n ? `, ${items.length - n} already here` : ''}${skipped ? `, ${skipped} without a location skipped` : ''}.`);
    } catch (e) { msgs.push(`${file.name}: ${e.message}`); }
  }
  if (!saveFacilities(list)) return toast('This browser is out of storage space.', true);
  toast(msgs.join(' '), msgs.some(m => !/added/.test(m)), 9000); load(); fitAll();
}
async function osm() {
  const cats = $$('#osmCats input:checked').map(i => i.value);
  if (!cats.length) return toast('Choose at least one category.', true);
  const c = map.getCenter(), b = $('#osmGo');
  b.disabled = true; b.textContent = 'Searching…';
  try {
    const items = await fetchOSMFacilities(c.lat, c.lng, +$('#osmR').value, cats);
    const list = loadFacilities(), n = mergeFacilities(list, items);
    saveFacilities(list); load();
    toast(`OpenStreetMap: ${items.length} found, ${n} new added.`);
  } catch (e) { toast(e.message, true, 8000); } finally { b.disabled = false; b.textContent = 'Find facilities'; }
}

// ── map ─────────────────────────────────────────────────────────────────
const map = new maplibregl.Map({ container: 'map', style: buildStyle('dark'), center: [-96.45, 32.6], zoom: 9, attributionControl: { compact: true } });
map.addControl(new maplibregl.NavigationControl({ showCompass: true }), 'top-right');
map.addControl(new maplibregl.ScaleControl({ unit: 'imperial' }), 'bottom-right');
let mapReady = false, fitted = false;
map.on('load', () => {
  for (const [k, img] of Object.entries(facilityIconImages())) if (!map.hasImage(`fac-${k}`)) map.addImage(`fac-${k}`, img, { pixelRatio: 2 });
  map.addSource('fac', { type: 'geojson', data: EMPTY }); map.addSource('draft', { type: 'geojson', data: EMPTY });
  map.addLayer({ id: 'fac-crit', type: 'circle', source: 'fac', filter: ['==', ['get', 'crit'], true], paint: { 'circle-radius': 17, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': '#ff9f1c', 'circle-stroke-width': 2 } });
  map.addLayer({ id: 'fac', type: 'symbol', source: 'fac', layout: { 'icon-image': ['concat', 'fac-', ['get', 'cat']], 'icon-allow-overlap': true, 'text-field': ['step', ['zoom'], '', 12, ['get', 'name']], 'text-size': 11, 'text-offset': [0, 1.5], 'text-anchor': 'top', 'text-font': ['Noto Sans Regular'], 'text-optional': true }, paint: { 'text-color': '#e6edf5', 'text-halo-color': '#04070b', 'text-halo-width': 1.4 } });
  map.addLayer({ id: 'draft', type: 'circle', source: 'draft', paint: { 'circle-radius': 9, 'circle-color': '#fff', 'circle-stroke-color': '#2ee6a6', 'circle-stroke-width': 3 } });
  mapReady = true; drawMap();
});
attachAddFacility(map, { onAdded: (f) => { S.open = f.id; load(); } });
function drawMap() {
  if (!mapReady) return;
  const L = filtered().filter(f => Number.isFinite(+f.lat) && Number.isFinite(+f.lon));
  map.getSource('fac').setData({ type: 'FeatureCollection', features: L.map(f => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [+f.lon, +f.lat] }, properties: { id: f.id, cat: FAC_CATS[f.cat] ? f.cat : 'other', name: f.name, crit: !!f.critical } })) });
  map.getSource('draft').setData(S.draft && !$('#form').classList.contains('hidden') ? { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [+S.draft.lon, +S.draft.lat] }, properties: {} }] } : EMPTY);
  if (!fitted && L.length) { fitted = true; fitAll(); }
  const cats = [...new Set(L.map(f => f.cat))].slice(0, 8);
  $('#legend').innerHTML = cats.map(k => `<span>${catOf(k).icon} ${esc(catOf(k).label)}</span>`).join('') + (L.some(f => f.critical) ? '<span><i class="dot" style="border:2px solid #ff9f1c;background:none"></i>Critical</span>' : '');
}
function fitAll() {
  const L = pub(); if (!L.length || !mapReady) return;
  const b = new maplibregl.LngLatBounds(); L.forEach(f => b.extend([+f.lon, +f.lat]));
  map.fitBounds(b, { padding: 60, maxZoom: 14, duration: 0 });
}
function setPlacing(on) { S.place = on; $('#placing').classList.toggle('hidden', !on); map.getCanvas().style.cursor = on ? 'crosshair' : ''; }
map.on('click', (e) => {
  if (S.place) { S.draft = { lat: e.lngLat.lat, lon: e.lngLat.lng }; setPlacing(false); const t = $('#placeTxt'); if (t) t.textContent = `${S.draft.lat.toFixed(5)}, ${S.draft.lon.toFixed(5)}`; const b = $('#bPlace'); if (b) b.textContent = 'Move on map'; drawMap(); return; }
  const f = map.getLayer('fac') ? map.queryRenderedFeatures(e.point, { layers: ['fac'] })[0] : null;
  if (f) { S.open = f.properties.id; renderList(); document.querySelector(`[data-open="${CSS.escape(f.properties.id)}"]`)?.scrollIntoView({ block: 'center' }); }
});
map.on('mouseenter', 'fac', () => { if (!S.place) map.getCanvas().style.cursor = 'pointer'; });
map.on('mouseleave', 'fac', () => { if (!S.place) map.getCanvas().style.cursor = ''; });
$('#bPlaceCancel').addEventListener('click', () => setPlacing(false));

// ── events ──────────────────────────────────────────────────────────────
$('#fCat').innerHTML = catOpts('', { all: true, steer: false });
$('#fLife').innerHTML = lifeOpts('', 'All lifelines') + '<option value="-">No lifeline</option>';
$('#fSec').innerHTML = secOpts('', 'All CISA sectors');
$('#defCat').innerHTML = '<option value="">Guess from type or name</option>' + catOpts('', { steer: true });
$('#osmCats').innerHTML = Object.entries(FAC_CATS).filter(([, c]) => c.osm.length).map(([k, c]) => `<label><input type="checkbox" value="${k}"${c.on ? ' checked' : ''}> ${esc(c.label)}</label>`).join('');
for (const id of ['#fCat', '#fLife', '#fSec', '#fCrit']) $(id).addEventListener('change', () => { renderSum(); renderList(); drawMap(); });
$('#q').addEventListener('input', () => { renderList(); drawMap(); });
$('#bAdd').addEventListener('click', () => { S.draft = null; openForm(null); });
$('#bMore').addEventListener('click', () => { const open = $('#more').classList.toggle('hidden') === false; $('#bMore').setAttribute('aria-expanded', open); });
$('#bCsv').addEventListener('click', () => { if (!pub().length) return toast('No facilities to export yet.', true); download(`facilities_${new Date().toISOString().slice(0, 10)}.csv`, registerCSV(S.list), 'text/csv'); });
$('#file').addEventListener('change', (e) => { if (e.target.files?.length) importFiles([...e.target.files]).finally(() => { e.target.value = ''; }); });
$('#osmGo').addEventListener('click', osm);
document.addEventListener('click', async (e) => {
  const t = e.target;
  if (t.id === 'bSave') return saveForm();
  if (t.id === 'bCancel') return closeForm();
  if (t.id === 'bPlace') { setPlacing(true); if (matchMedia('(max-width: 860px)').matches) $('#map').scrollIntoView({ block: 'center' }); return; }
  if (t.id === 'bAdopt') { const st = syncState(); if (!confirm(`Replace this device's facility list with ${st.agencyName || 'this agency'}'s shared register? STEAR registrants stay on this device. Export a CSV first if you need the current list.`)) return; adoptAgency(st.agencyId); S.busy = true; renderSync(); await syncFacilities(); S.busy = false; load(); return; }
  if (t.id === 'bSync') { S.busy = true; renderSync(); await syncFacilities(); S.busy = false; load(); return; }
  const life = t.closest('[data-life]')?.dataset.life;
  if (life) { const same = $('#fCrit').checked && ($('#fLife').value || '*') === life; $('#fCrit').checked = !same; $('#fLife').value = same || life === '*' ? '' : life; renderSum(); renderList(); drawMap(); return; }
  const ed = t.dataset.edit; if (ed) { const f = S.list.find(x => x.id === ed); if (f) openForm(f); return; }
  const dl = t.dataset.del; if (dl) return del(dl);
  const z = t.dataset.zoom; if (z) { const f = S.list.find(x => x.id === z); if (f) { map.flyTo({ center: [+f.lon, +f.lat], zoom: Math.max(map.getZoom(), 14) }); if (matchMedia('(max-width: 860px)').matches) $('#map').scrollIntoView({ block: 'center' }); } return; }
  const card = t.closest('[data-open]');
  if (card) { S.open = S.open === card.dataset.open ? null : card.dataset.open; renderList(); }
});

function load() { S.list = loadFacilities(); render(); }
onFacilities(() => { if (!S.edit) load(); else { S.list = loadFacilities(); renderSync(); } });
load();
if (hasSignIn()) { S.busy = true; renderSync(); syncFacilities().finally(() => { S.busy = false; load(); }); } else autoSync();
