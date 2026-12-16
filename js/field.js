// Field Reports: log 911, responder radio, amateur radio and spotter reports
// against an incident, map them, and look for damage patterns.
/* global maplibregl */
import { mountShell } from './shell.js';
import { localInput, zoneAbbr } from './when.js';
import * as store from './store.js';
import { esc } from './store.js';
import { buildStyle } from './mapview.js';
import { geocode, reverseGeocode } from './weather.js';
import { toUSNG, parseUSNG } from './usng.js';
import { fmtDistance, fmtArea } from './units.js';
import { haversine, compass } from './geo.js';
import { loadFacilities, facilityIconImages, catOf, publicName, onFacilities, autoSync } from './facilities.js';
import { attachAddFacility } from './addfacility.js';
import {
  TYPES, TYPE, typeOf, SOURCES, SOURCE, DAMAGE, DAMAGE_W, STATUS, INCIDENT_TYPES, weight, counts, tOf,
  duplicates, damageAreas, reportsCSV, reportsGeoJSON, reportsKML, lsrText, parseReportsCSV, guessType,
  areaFor, damageRollup, rollupCSV, closeRing,
  REVIEW, reviewState, isAssessment, makeReview, wantsStructure, HOME_USES, pickStructure, cleanIA, damageLabel,
} from './fieldlib.js';
import { iaRollup, iaCSV, LEVELS, LEVEL_LABEL, DEFAULT_FACTORS, FACTOR_NOTE, cleanFactors, WATER_LABEL, areaAssignments, todoCSV, DEFAULT_ASSIGN_USES, overlayFromFile, fcBounds } from './ialib.js';
import { shrink, addPhoto, listPhotos, photoCounts, deletePhoto, deleteForReports, PHOTO_NOTE } from './photos.js';
import { enableOffline, disableOffline, OFFLINE_NOTE } from './offline.js';
import { addBoundaries, BOUNDARY_GROUPS, layerPanel } from './maplayers.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const UNITS = (() => { try { return localStorage.getItem('plumescope:units') === 'metric' ? 'metric' : 'imperial'; } catch { return 'imperial'; } })();
const dist = (m) => fmtDistance(m, UNITS);
const GROUPS = [...new Set(TYPES.map(t => t.group))];
const GROUP_COLOR = Object.fromEntries(GROUPS.map(g => [g, TYPES.find(t => t.group === g).color]));

const S = {
  incId: null, inc: null, reports: [], editing: null, type: null, loc: null, needsTouched: false,
  picking: false, tSel: null, win: 0, playing: null, selId: null, theme: 'dark', marker: null, popup: null, areas: [],
  pending: [], formPhotos: [], drawing: null, tAreas: [], areaForm: null, photoN: new Map(), viewer: null,
  struct: null, overlays: [], todoOpen: new Set(),
};
// Structure inventory (js/structlib.js), loaded after the page starts. Never holds owner names.
const SI = { lib: null, rows: [], meta: null, idx: null, byId: new Map(), loading: true };
const USE_LABEL = { residential: 'Residential', mobile_home: 'Mobile home', multifamily: 'Multifamily', commercial: 'Commercial', industrial: 'Industrial', public: 'Public or exempt', agricultural: 'Agricultural or rural', other: 'Other' };
const useLabel = (u) => USE_LABEL[u] || u || 'Other';
const money = (v) => `$${Math.round(+v || 0).toLocaleString('en-US')}`;
const fmtFt = (ft) => `${Math.round(ft).toLocaleString('en-US')} ft`;
/** The typed "You are" name (the same one Entered by saves). Typed, not verified. */
const who = () => ($('#enteredBy')?.value.trim() || store.settings().operator || '').trim();

// ── helpers ──────────────────────────────────────────────────────────────
function toast(msg, err = false, ms = 3800) {
  const t = $('#toast'); t.innerHTML = msg; t.classList.toggle('err', err); t.classList.remove('hidden');
  clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), ms);
}
function download(name, data, type) {
  const blob = data instanceof Blob ? data : new Blob([data], { type });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
const pad2 = (n) => String(n).padStart(2, '0');
function fmtT(ms, withDate) {
  const d = new Date(ms), today = new Date().toDateString() === d.toDateString();
  const hm = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  return today && !withDate ? hm : `${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} ${hm} ${zoneAbbr(ms)}`;
}
const fileBase = () => (S.inc?.name || 'incident').replace(/[^\w-]+/g, '_').slice(0, 50);
const usng = (r) => r.lat != null ? toUSNG(r.lat, r.lon, 4) : '';
const typeLabel = (r) => `${typeOf(r.type).icon} ${typeOf(r.type).label}`;
const people = (r) => [r.injured ? `${r.injured} injured` : '', r.trapped ? `${r.trapped} trapped` : '', r.fatalities ? `${r.fatalities} dead` : ''].filter(Boolean).join(', ');
const magText = (r) => r.magnitude != null && typeOf(r.type).mag ? `${r.magKind === 'measured' ? 'Measured' : 'Est.'} ${r.magnitude} ${typeOf(r.type).mag.unit}` : '';

// ── incidents ────────────────────────────────────────────────────────────
function incidents() { return store.list('incidents').sort((a, b) => (a.status === 'closed') - (b.status === 'closed') || b.createdAt.localeCompare(a.createdAt)); }
function renderIncSel() {
  const all = incidents();
  $('#incSel').innerHTML = all.map(i => `<option value="${i.id}">${i.exercise ? '[EX] ' : ''}${esc(i.name)}${i.status === 'closed' ? ' (closed)' : ''}</option>`).join('');
  $('#incSel').value = S.incId || '';
}
function selectIncident(id) {
  S.inc = store.get('incidents', id);
  S.incId = S.inc?.id || null;
  store.saveSettings({ lastIncident: S.incId });
  document.body.classList.toggle('exercise', !!S.inc?.exercise);
  $('#exBanner').classList.toggle('hidden', !S.inc?.exercise);
  const u = new URL(location.href); if (S.incId) u.searchParams.set('incident', S.incId); history.replaceState(null, '', u);
  $('#lnkOps').href = S.incId ? `ops.html?incident=${encodeURIComponent(S.incId)}` : 'ops.html';
  S.tSel = null; S.selId = null; S.overlays = []; S.todoOpen = new Set();
  cancelEdit();
  renderIncSel();
  loadReports(true);
  installOverlays(); loadOverlays();
}
function openIncModal(isNew) {
  const i = isNew ? { name: '', type: 'Severe weather', status: 'active', county: '', state: '', office: '', exercise: false, notes: '' } : S.inc;
  $('#incTitle').textContent = isNew ? 'New incident' : 'Incident';
  $('#inc_type').innerHTML = INCIDENT_TYPES.map(t => `<option>${t}</option>`).join('');
  $('#inc_name').value = i.name || ''; $('#inc_type').value = i.type || 'Other'; $('#inc_status').value = i.status || 'active';
  $('#inc_county').value = i.county || ''; $('#inc_state').value = i.state || ''; $('#inc_office').value = i.office || '';
  $('#inc_ex').checked = !!i.exercise; $('#inc_notes').value = i.notes || '';
  $('#inc_del').classList.toggle('hidden', isNew);
  $('#incModal').dataset.mode = isNew ? 'new' : 'edit';
  $('#incModal').classList.remove('hidden');
  setTimeout(() => $('#inc_name').focus(), 30);
}
function saveIncident() {
  const isNew = $('#incModal').dataset.mode === 'new';
  const name = $('#inc_name').value.trim() || `Incident ${new Date().toLocaleDateString()}`;
  const rec = { ...(isNew ? { startedAt: new Date().toISOString(), nextSeq: 1 } : { id: S.incId }),
    name, type: $('#inc_type').value, status: $('#inc_status').value, county: $('#inc_county').value.trim(), state: $('#inc_state').value.trim().toUpperCase(),
    office: $('#inc_office').value.trim().toUpperCase(), exercise: $('#inc_ex').checked, notes: $('#inc_notes').value.trim() };
  const saved = store.put('incidents', rec);
  // Exercise flag follows the incident onto every report.
  if (!isNew) { const ex = saved.exercise; const rs = store.list('reports', r => r.incidentId === saved.id && !!r.exercise !== ex); if (rs.length) store.putMany('reports', rs.map(r => ({ id: r.id, exercise: ex })));
    const as = store.list('fieldareas', a => a.incidentId === saved.id && !!a.exercise !== ex); if (as.length) store.putMany('fieldareas', as.map(a => ({ id: a.id, exercise: ex }))); }
  $('#incModal').classList.add('hidden');
  selectIncident(saved.id);
}
function deleteIncident() {
  const n = S.reports.length;
  if (!confirm(`Delete "${S.inc.name}" and its ${n} report${n === 1 ? '' : 's'} from this device? Download a backup first if you may need them.`)) return;
  deleteForReports(S.reports.map(r => r.id)).catch(() => {});
  store.removeWhere('reports', r => r.incidentId === S.incId);
  store.removeWhere('fieldareas', a => a.incidentId === S.incId);
  store.remove('incidents', S.incId);
  $('#incModal').classList.add('hidden');
  const next = incidents()[0];
  if (next) selectIncident(next.id); else { S.incId = null; S.inc = null; renderIncSel(); renderAll(); }
}
function nextSeq() {
  const inc = store.get('incidents', S.incId);
  const maxSeen = store.list('reports', r => r.incidentId === S.incId).reduce((m, r) => Math.max(m, r.seq || 0), 0);
  const seq = Math.max(inc?.nextSeq || 1, maxSeen + 1);
  S.inc = store.put('incidents', { id: S.incId, nextSeq: seq + 1 });
  return seq;
}

// ── reports ──────────────────────────────────────────────────────────────
function loadReports(fit) {
  S.reports = S.incId ? store.list('reports', r => r.incidentId === S.incId) : [];
  S.tAreas = loadAreas();
  renderAll();
  refreshPhotoCounts();
  if (fit) fitReports(true);
}
function renderAll() { refreshMap(); refreshTeamMap(); renderLog(); renderTrends(); renderNeeds(); renderAreas(); renderIA(); renderTimeLabel(); checkDup(); }

// ── entry form ───────────────────────────────────────────────────────────
function buildForm() {
  let html = '';
  for (const g of GROUPS) {
    html += `<div class="gh">${g}</div>`;
    for (const t of TYPES.filter(x => x.group === g)) html += `<button type="button" role="radio" aria-checked="false" data-type="${t.id}" style="--tc:${t.color}"><span class="ti">${t.icon}</span>${t.label}</button>`;
  }
  $('#typeGrid').innerHTML = html;
  $('#typeGrid').addEventListener('click', (e) => { const b = e.target.closest('[data-type]'); if (b) setType(b.dataset.type); });
  $('#damage').innerHTML = DAMAGE.map(d => `<option value="${d.id}">${d.label}${d.hint ? ` · ${d.hint}` : ''}</option>`).join('');
  $('#source').innerHTML = SOURCES.map(s => `<option value="${s.id}">${s.label}</option>`).join('');
  $('#status').innerHTML = STATUS.map(s => `<option value="${s.id}">${s.label}</option>`).join('');
  $('#fGroup').innerHTML += GROUPS.map(g => `<option>${g}</option>`).join('');
  $('#fSource').innerHTML += SOURCES.map(s => `<option value="${s.id}">${s.label}</option>`).join('');
  $('#fStatus').innerHTML += STATUS.map(s => `<option value="${s.id}">${s.label}</option>`).join('') + '<option value="needs">Needs response (open)</option>';
  $('#fReview').innerHTML += '<option value="assess">All assessments</option>' + REVIEW.map(s => `<option value="${s.id}">${s.label}</option>`).join('');
  const st = store.settings();
  $('#enteredBy').value = st.operator || '';
  $('#source').value = st.lastSource || '911';
  $('#sourceDetail').value = st.lastDetail || '';
  syncSource();
  resetForm();
}
function setType(id) {
  S.type = id;
  const t = TYPE[id];
  $$('#typeGrid [data-type]').forEach(b => { const on = b.dataset.type === id; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); });
  $('#magRow').hidden = !t?.mag;
  if (t?.mag) $('#magLabel').textContent = t.mag.label;
  syncDamageRows();
  if (!S.needsTouched) $('#needs').checked = !!t?.life || id === 'gas' || id === 'hazmat' || id === 'fire';
  checkDup();
}
function syncDamageRows() {
  const want = wantsStructure(S.type, $('#source').value);
  $('#dmgRow').hidden = !want;
  renderStruct();
}
function syncSource() {
  if (S.type) syncDamageRows();
  const s = SOURCE[$('#source').value];
  $('#detailLabel').textContent = s?.detail || 'Detail';
  $('#srcHint').textContent = s?.id === '911' || s?.id === 'public' ? 'Untrained observer: leave as Unverified until a unit or spotter confirms.' : s?.trained ? 'Trained observer.' : '';
}
function setLoc(lat, lon, label, method = 'map') {
  S.loc = { lat: +lat, lon: +lon, method };
  $('#locOut').innerHTML = `${(+lat).toFixed(5)}, ${(+lon).toFixed(5)} · USNG ${toUSNG(lat, lon, 4)}`;
  $('#locOut').classList.add('set');
  $('#geoResults').classList.add('hidden');
  if (!S.marker) {
    S.marker = new maplibregl.Marker({ color: '#4cc9f0', draggable: true }).setLngLat([lon, lat]).addTo(map);
    S.marker.on('dragend', () => { const p = S.marker.getLngLat(); setLoc(p.lat, p.lng, null, 'map'); });
  } else S.marker.setLngLat([lon, lat]);
  renderStruct();
  if (label) $('#locText').value = label;
  else if (!$('#locText').value.trim()) {
    const want = `${lat},${lon}`; S.revFor = want;
    reverseGeocode(lat, lon).then(s => { if (s && S.revFor === want && !$('#locText').value.trim()) $('#locText').value = s.split(',').slice(0, 3).join(',').trim(); });
  }
  checkDup();
}
function clearLoc() {
  S.loc = null; S.marker?.remove(); S.marker = null;
  $('#locOut').textContent = 'No location yet.'; $('#locOut').classList.remove('set');
  renderStruct();
}

// ── structure step ───────────────────────────────────────────────────────
async function loadStructures() {
  SI.loading = true;
  try {
    SI.lib = await import('./structlib.js');
    const { rows, meta } = await SI.lib.loadAll();
    SI.rows = rows || []; SI.meta = meta;
    SI.idx = SI.rows.length ? SI.lib.makeIndex(SI.rows) : null;
    SI.byId = new Map(SI.rows.map(r => [String(r.id), r]));
  } catch { SI.rows = []; SI.idx = null; SI.byId = new Map(); }
  SI.loading = false;
  renderStruct(); renderAreas();
}
const structLine = (s) => `${esc(s.address || '(no address)')}${s.city ? `, ${esc(s.city)}` : ''}`;
function iaShown() { return wantsStructure(S.type, $('#source').value) && (!S.struct || HOME_USES.includes(S.struct.use)); }
function renderStruct() {
  const want = wantsStructure(S.type, $('#source').value);
  $('#structRow').hidden = !want; $('#revRow').hidden = !want; $('#iaRow').hidden = !iaShown();
  if (!want) return;
  const p = S.struct;
  $('#structPicked').classList.toggle('hidden', !p);
  $('#structPicked').innerHTML = p ? `<div><b>${structLine(p)}</b></div><div class="m">${esc(useLabel(p.use))}${p.value ? ` · value ${money(p.value)}` : ''}${p.yearBuilt ? ` · built ${p.yearBuilt}` : ''}${p.propId ? ` · ID ${esc(p.propId)}` : ''}</div>
    <button type="button" class="small" data-sclear>Clear structure</button>` : '';
  const has = !!SI.idx;
  $('#structSearch').classList.toggle('hidden', !has);
  if (!has) {
    $('#structNear').innerHTML = ''; $('#structHits').innerHTML = '';
    $('#structNote').innerHTML = SI.loading ? 'Loading the structure list...' : '<a href="structures.html">Load the county\'s structure list</a> to prefill addresses and values.';
    return;
  }
  const st = SI.lib.staleness(SI.meta);
  const stale = st.stale ? `<div class="swarn">The structure list was loaded ${st.days} days ago. Values may be out of date. <a href="structures.html">Update it</a>.</div>` : '';
  if (!S.loc) { $('#structNear').innerHTML = ''; $('#structNote').innerHTML = `${stale}Set a location to see the nearest structures, or search.`; return; }
  const near = SI.lib.nearest(SI.idx, S.loc.lat, S.loc.lon, { limit: 5, maxFt: 500 });
  $('#structNear').innerHTML = near.map(({ s, ft }) => sButton(s, fmtFt(ft))).join('');
  $('#structNote').innerHTML = `${stale}${near.length ? 'Nearest structures within 500 ft.' : 'No structures within 500 ft. Search by address.'}`;
}
function sButton(s, extra) {
  const on = S.struct && String(S.struct.id) === String(s.id);
  return `<button type="button" class="sbtn ${on ? 'on' : ''}" data-spick="${esc(s.id)}"><span class="sa">${structLine(s)}</span><span class="sm">${esc(useLabel(s.use))}${extra ? ` · ${extra}` : ''}</span></button>`;
}
function structSearch() {
  const q = $('#structQ').value.trim();
  if (!SI.idx || !q) { $('#structHits').innerHTML = ''; return; }
  const hits = SI.lib.search(SI.idx, q, 8);
  $('#structHits').innerHTML = hits.length ? hits.map(s => sButton(s, S.loc ? fmtFt(SI.lib.feetBetween(S.loc.lat, S.loc.lon, s.lat, s.lon)) : '')).join('') : '<div class="hint">No match.</div>';
}
function pickStructureId(id) {
  const s = SI.byId.get(String(id)); if (!s) return;
  S.struct = pickStructure(s);
  $('#structQ').value = ''; $('#structHits').innerHTML = '';
  setLoc(s.lat, s.lon, [s.address, s.city].filter(Boolean).join(', '), 'structure');
  map.flyTo({ center: [s.lon, s.lat], zoom: Math.max(map.getZoom(), 16) });
  renderStruct();
}
function setPicking(on) {
  S.picking = on;
  document.body.classList.toggle('picking', on);
  $('#pickHint').classList.toggle('hidden', !on);
  if (on && matchMedia('(max-width: 900px)').matches) setMob('map');
}
async function findLocation() {
  const q = $('#locQ').value.trim();
  if (!q) return;
  const u = parseUSNG(q);
  if (u) { setLoc(u.lat, u.lon, null, 'usng'); map.flyTo({ center: [u.lon, u.lat], zoom: Math.max(map.getZoom(), 14) }); return; }
  $('#btnFind').disabled = true;
  try {
    const res = await geocode(q);
    if (!res.length) { toast('No match. Try adding the city and state, or use coordinates.', true); return; }
    if (res.length === 1 || /^-?\d/.test(q)) { pickGeo(res[0], q); return; }
    $('#geoResults').innerHTML = res.map((r, i) => `<button type="button" data-i="${i}">${esc(r.label)}</button>`).join('');
    $('#geoResults').classList.remove('hidden');
    $('#geoResults').onclick = (e) => { const b = e.target.closest('[data-i]'); if (b) pickGeo(res[+b.dataset.i], q); };
  } catch (e) { toast(`Address lookup failed (${esc(e.message)}). Enter coordinates or pick on the map.`, true); }
  finally { $('#btnFind').disabled = false; }
}
function pickGeo(r, q) {
  const isCoord = /^-?\d/.test(q);
  setLoc(r.lat, r.lon, isCoord ? null : (r.label || '').split(',').slice(0, 3).join(',').trim(), isCoord ? 'coords' : 'address');
  map.flyTo({ center: [r.lon, r.lat], zoom: Math.max(map.getZoom(), 14) });
}
function draft() {
  const num = (id) => { const v = $(id).value.trim(); return v === '' ? null : Math.max(0, +v); };
  const obs = Date.parse($('#observedAt').value);
  return {
    incidentId: S.incId, type: S.type, lat: S.loc?.lat ?? null, lon: S.loc?.lon ?? null, locMethod: S.loc?.method || null,
    location: $('#locText').value.trim(), magnitude: TYPE[S.type]?.mag ? num('#mag') : null, magKind: $('#magKind').value,
    damage: wantsStructure(S.type, $('#source').value) ? $('#damage').value : '',
    structure: wantsStructure(S.type, $('#source').value) ? S.struct : null,
    ia: iaShown() ? cleanIA({ tenure: $('#iaTenure').value, primary: $('#iaPrimary').value === 'yes' ? true : $('#iaPrimary').value === 'no' ? false : null, insured: $('#iaInsured').value, waterIn: $('#iaWater').value.trim() }) : null,
    injured: num('#injured') || 0, trapped: num('#trapped') || 0, fatalities: num('#fatalities') || 0,
    source: $('#source').value, sourceDetail: $('#sourceDetail').value.trim(),
    observedAt: new Date(isFinite(obs) ? obs : Date.now()).toISOString(),
    narrative: $('#narrative').value.trim(), status: $('#status').value, needsResponse: $('#needs').checked,
    enteredBy: $('#enteredBy').value.trim(), exercise: !!S.inc?.exercise,
  };
}
function checkDup() {
  const box = $('#dupBox');
  if (!S.type || !S.loc || $('#status').value === 'duplicate') { box.classList.add('hidden'); return; }
  const d = draft();
  const list = duplicates({ ...d, id: S.editing || '_new' }, S.reports).slice(0, 3);
  if (!list.length) { box.classList.add('hidden'); return; }
  box.innerHTML = `<b>Possible duplicate.</b> Same kind of report nearby at about the same time:<br>${list.map(({ r, d: m }) =>
    `<div>#${r.seq} ${esc(typeOf(r.type).label)}, ${m < 15 ? 'same spot' : `${dist(m)} away`}, ${Math.round(Math.abs(tOf(r) - tOf(d)) / 60000)} min apart${r.location ? ` · ${esc(r.location)}` : ''}
     <button type="button" class="small" data-show="${r.id}">Show</button><button type="button" class="small" data-dupof="${r.id}">Save as duplicate of #${r.seq}</button></div>`).join('')}
    <div class="hint">Separate damage at nearby homes is not a duplicate. Mark only the same thing reported twice.</div>`;
  box.classList.remove('hidden');
}
function save(e) {
  e?.preventDefault();
  if (!S.incId) { openIncModal(true); return; }
  if (!S.type) { toast('Pick what was reported.', true); return; }
  if (!S.loc) { toast('Set a location: search, pick on the map, right-click the map, or use My location.', true); return; }
  if (S.shrinking) { toast('Photos are still being prepared. Save again in a moment.', true); return; }
  const d = draft(), pend = S.pending.splice(0);
  if (S.dupOf) { d.status = 'duplicate'; d.duplicateOf = S.dupOf; }
  const old = S.editing ? S.reports.find(x => x.id === S.editing) : null;
  if (isAssessment(d)) d.review = nextReview(old, d, $('#revComplete').checked);
  let saved;
  try {
    if (S.editing) saved = store.put('reports', { ...d, id: S.editing });
    else saved = store.put('reports', { ...d, seq: nextSeq(), receivedAt: new Date().toISOString(), resolved: false });
  } catch (err) { toast(esc(err.message), true, 8000); return; }
  store.saveSettings({ operator: d.enteredBy, lastSource: d.source, lastDetail: d.sourceDetail });
  toast(`${S.editing ? 'Updated' : 'Saved'} report <b>#${saved.seq}</b> · ${esc(typeOf(saved.type).label)}${pend.length ? ` with ${pend.length} photo${pend.length > 1 ? 's' : ''}` : ''}`);
  if (pend.length) (async () => { try { for (const p of pend) { await addPhoto(saved.id, p, { incidentId: S.incId }); URL.revokeObjectURL(p.url); } } catch (err) { toast(`Report saved, but a photo was not: ${esc(err.message)}`, true, 8000); } refreshPhotoCounts(); })();
  const wasEdit = !!S.editing;
  cancelEdit();
  S.reports = store.list('reports', r => r.incidentId === S.incId);
  S.selId = saved.id;
  renderAll();
  if (!wasEdit) $('#locQ').focus();
}
/** Review after a save from the form. Editing a validated report sends it back for review. */
function nextReview(old, d, complete) {
  const st = old ? reviewState(old) : 'draft', rv = old?.review || null;
  if (st === 'validated') {
    const same = (old.damage || '') === (d.damage || '') && (old.structure?.id || '') === (d.structure?.id || '') && JSON.stringify(old.ia || null) === JSON.stringify(d.ia || null);
    return same && complete ? rv : makeReview(complete ? 'complete' : 'draft', { by: who(), note: 'Changed after it was validated. Review again.' });
  }
  if (st === 'returned' && !complete) return rv;
  const want = complete ? 'complete' : 'draft';
  return rv && st === want ? rv : makeReview(want, { by: who() });
}
function resetForm() {
  S.type = null; S.needsTouched = false; S.dupOf = null; S.struct = null;
  for (const id of ['#iaTenure', '#iaPrimary', '#iaInsured', '#iaWater', '#structQ']) $(id).value = '';
  $('#revComplete').checked = false; $('#revNow').innerHTML = ''; $('#structHits').innerHTML = '';
  $$('#typeGrid [data-type]').forEach(b => { b.classList.remove('on'); b.setAttribute('aria-checked', 'false'); });
  for (const id of ['#locQ', '#locText', '#mag', '#injured', '#trapped', '#fatalities', '#narrative']) $(id).value = '';
  $('#damage').value = ''; $('#status').value = 'unverified'; $('#needs').checked = false; $('#magKind').value = 'estimated';
  $('#observedAt').value = localInput(Date.now());
  $('#magRow').hidden = true; $('#dmgRow').hidden = true; $('#iaRow').hidden = true; $('#revRow').hidden = true; $('#structRow').hidden = true;
  $('#geoResults').classList.add('hidden');
  for (const p of S.pending) URL.revokeObjectURL(p.url);
  S.pending = []; S.formPhotos = []; renderFormThumbs();
  clearLoc(); checkDup();
}
function editReport(id) {
  const r = S.reports.find(x => x.id === id); if (!r) return;
  resetForm();
  S.editing = id;
  S.struct = r.structure ? pickStructure(r.structure) : null;
  $('#source').value = r.source || '911';
  setType(r.type);
  if (r.lat != null) setLoc(r.lat, r.lon, r.location || ' ', r.locMethod || 'map');
  const ia = r.ia || {};
  $('#iaTenure').value = ia.tenure || ''; $('#iaPrimary').value = ia.primary === true ? 'yes' : ia.primary === false ? 'no' : ''; $('#iaInsured').value = ia.insured || ''; $('#iaWater').value = ia.waterIn ?? '';
  const rs = reviewState(r);
  $('#revComplete').checked = rs === 'complete' || rs === 'validated';
  $('#revNow').innerHTML = isAssessment(r) ? reviewLine(r) : '';
  $('#locText').value = r.location || '';
  $('#mag').value = r.magnitude ?? ''; $('#magKind').value = r.magKind || 'estimated'; $('#damage').value = r.damage || '';
  $('#injured').value = r.injured || ''; $('#trapped').value = r.trapped || ''; $('#fatalities').value = r.fatalities || '';
  $('#sourceDetail').value = r.sourceDetail || ''; syncSource();
  $('#observedAt').value = localInput(tOf(r)); $('#narrative').value = r.narrative || '';
  $('#status').value = r.status || 'unverified'; $('#needs').checked = !!r.needsResponse; S.needsTouched = true;
  $('#enteredBy').value = r.enteredBy || $('#enteredBy').value;
  $('#formTitle').textContent = `Edit report #${r.seq}`; $('#btnSave').textContent = 'Save changes';
  $('#btnCancelEdit').classList.remove('hidden');
  listPhotos(id).then(a => { if (S.editing === id) { S.formPhotos = a; renderFormThumbs(); } }).catch(() => {});
  S.popup?.remove();
  setMob('entry');
  checkDup();
}
function cancelEdit() {
  S.editing = null;
  $('#formTitle').textContent = 'New report'; $('#btnSave').textContent = 'Save report';
  $('#btnCancelEdit').classList.add('hidden');
  resetForm();
}
function patchReport(id, patch, msg) {
  const r = store.put('reports', { id, ...patch });
  S.reports = store.list('reports', x => x.incidentId === S.incId);
  renderAll();
  if (msg) toast(`#${r.seq} ${msg}`);
  if (S.popup?.isOpen() && S.popupId === id) openPopup(id);
}
function deleteReport(id) {
  const r = S.reports.find(x => x.id === id);
  if (!r || !confirm(`Delete report #${r.seq}${S.photoN.get(id) ? ` and its ${S.photoN.get(id)} photo${S.photoN.get(id) > 1 ? 's' : ''}` : ''}? If it was simply wrong, "False / unfounded" keeps a record instead.`)) return;
  deleteForReports([id]).then(refreshPhotoCounts).catch(() => {});
  store.remove('reports', id);
  S.popup?.remove();
  if (S.editing === id) cancelEdit();
  loadReports();
}

// ── map ──────────────────────────────────────────────────────────────────
const map = new maplibregl.Map({
  container: 'map', style: buildStyle('dark'), center: [-96.8, 32.8], zoom: 9,
  attributionControl: { compact: true }, canvasContextAttributes: { preserveDrawingBuffer: true },
});
map.addControl(new maplibregl.NavigationControl({ showCompass: true }), 'top-right');
map.addControl(new maplibregl.ScaleControl({ unit: UNITS === 'imperial' ? 'imperial' : 'metric' }), 'bottom-right');
if ('ResizeObserver' in window) new ResizeObserver(() => map.resize()).observe($('#map'));

function typeImages(ratio = 2) {
  const out = {}; const Sz = 30 * ratio;
  for (const t of TYPES) {
    const cv = document.createElement('canvas'); cv.width = cv.height = Sz;
    const g = cv.getContext('2d');
    g.beginPath(); g.arc(Sz / 2, Sz / 2, Sz / 2 - 2 * ratio, 0, Math.PI * 2);
    g.fillStyle = '#0b1220'; g.fill(); g.lineWidth = 2.6 * ratio; g.strokeStyle = t.color; g.stroke();
    g.font = `${15 * ratio}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",system-ui,sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff';
    g.fillText(t.icon, Sz / 2, Sz / 2 + ratio);
    out[t.id] = g.getImageData(0, 0, Sz, Sz);
  }
  return out;
}
const EMPTY = { type: 'FeatureCollection', features: [] };
let LP = null;
function installLayers() {
  for (const [k, img] of Object.entries(typeImages())) if (!map.hasImage(`rt-${k}`)) map.addImage(`rt-${k}`, img, { pixelRatio: 2 });
  for (const [k, img] of Object.entries(facilityIconImages())) if (!map.hasImage(`fac-${k}`)) map.addImage(`fac-${k}`, img, { pixelRatio: 2 });
  for (const s of ['reports', 'areas', 'tracks', 'fac']) if (!map.getSource(s)) map.addSource(s, { type: 'geojson', data: EMPTY });
  map.addLayer({ id: 'rep-heat', type: 'heatmap', source: 'reports', layout: { visibility: 'none' },
    paint: { 'heatmap-weight': ['get', 'w'], 'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 8, 0.6, 15, 2],
      'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 8, 14, 12, 30, 15, 60], 'heatmap-opacity': 0.75,
      'heatmap-color': ['interpolate', ['linear'], ['heatmap-density'], 0, 'rgba(0,0,0,0)', 0.15, '#2b4c7e', 0.35, '#3a86ff', 0.55, '#ffd60a', 0.75, '#ff9f1c', 1, '#ff1744'] } });
  map.addLayer({ id: 'area-fill', type: 'fill', source: 'areas', paint: { 'fill-color': '#ff9f1c', 'fill-opacity': 0.12 } });
  map.addLayer({ id: 'area-line', type: 'line', source: 'areas', paint: { 'line-color': '#ff9f1c', 'line-width': 1.6, 'line-dasharray': [3, 2] } });
  map.addLayer({ id: 'track-casing', type: 'line', source: 'tracks', paint: { 'line-color': '#04070b', 'line-width': 7, 'line-opacity': 0.6 }, layout: { 'line-cap': 'round' } });
  map.addLayer({ id: 'track-line', type: 'line', source: 'tracks', paint: { 'line-color': '#e0245e', 'line-width': 3.5, 'line-dasharray': [2, 1] }, layout: { 'line-cap': 'round' } });
  map.addLayer({ id: 'track-arrows', type: 'symbol', source: 'tracks', filter: ['==', ['get', 'dirKnown'], true],
    layout: { 'symbol-placement': 'line', 'symbol-spacing': 60, 'text-field': '›', 'text-font': ['Noto Sans Bold'], 'text-size': 20, 'text-keep-upright': false, 'text-rotation-alignment': 'map', 'text-allow-overlap': true },
    paint: { 'text-color': '#ffffff' } });
  map.addLayer({ id: 'area-label', type: 'symbol', source: 'areas',
    layout: { 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Bold'], 'text-size': 12, 'text-anchor': 'top', 'text-offset': [0, 0.5] },
    paint: { 'text-color': '#ffbf69', 'text-halo-color': '#05080c', 'text-halo-width': 1.6 } });
  map.addLayer({ id: 'fac-icons', type: 'symbol', source: 'fac', layout: { visibility: 'none', 'icon-image': ['concat', 'fac-', ['get', 'cat']], 'icon-allow-overlap': true, 'icon-size': 0.85,
    'text-field': ['step', ['zoom'], '', 13, ['get', 'name']], 'text-font': ['Noto Sans Regular'], 'text-size': 11, 'text-offset': [0, 1.3], 'text-anchor': 'top', 'text-optional': true },
    paint: { 'text-color': '#cfd8e3', 'text-halo-color': '#05080c', 'text-halo-width': 1.4 } });
  map.addLayer({ id: 'rep-life', type: 'circle', source: 'reports', filter: ['==', ['get', 'life'], true],
    paint: { 'circle-radius': 19, 'circle-color': 'rgba(255,23,68,.18)', 'circle-stroke-color': '#ff1744', 'circle-stroke-width': 2, 'circle-opacity': ['get', 'fade'], 'circle-stroke-opacity': ['get', 'fade'] } });
  map.addLayer({ id: 'rep-halo', type: 'circle', source: 'reports',
    paint: { 'circle-radius': ['case', ['get', 'sel'], 18, 15.5], 'circle-color': 'rgba(0,0,0,0)',
      'circle-stroke-color': ['case', ['get', 'sel'], '#4cc9f0', ['get', 'conf'], '#ffffff', 'rgba(255,255,255,.25)'],
      'circle-stroke-width': ['case', ['get', 'sel'], 3, ['get', 'conf'], 2, 1], 'circle-stroke-opacity': ['get', 'fade'] } });
  map.addLayer({ id: 'rep-icon', type: 'symbol', source: 'reports',
    layout: { 'icon-image': ['concat', 'rt-', ['get', 'type']], 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'icon-size': ['case', ['get', 'dim'], 0.7, 1],
      'symbol-sort-key': ['get', 'order'] },
    paint: { 'icon-opacity': ['get', 'fade'] } });
  map.addLayer({ id: 'rep-seq', type: 'symbol', source: 'reports', minzoom: 11,
    layout: { 'text-field': ['concat', '#', ['to-string', ['get', 'seq']]], 'text-font': ['Noto Sans Bold'], 'text-size': 10.5, 'text-offset': [1.4, -1.1], 'text-anchor': 'left', 'text-optional': true },
    paint: { 'text-color': '#e6edf5', 'text-halo-color': '#05080c', 'text-halo-width': 1.5, 'text-opacity': ['get', 'fade'] } });
  addBoundaries(map, { before: 'rep-heat' });
  applyLayerToggles();
  refreshMap();
  refreshFacilities();
  if (!LP) LP = layerPanel(map, { key: 'field', inline: $('#layerBox'), groups: BOUNDARY_GROUPS.map(g => ({ ...g, section: '' })) }); else LP.apply();
}
map.on('style.load', installLayers);
map.on('style.load', installTeamLayers);
map.on('style.load', () => installOverlays());

function timeRange() {
  const ts = S.reports.map(tOf).filter(Boolean);
  if (!ts.length) return null;
  const lo = Math.min(...ts), hi = Math.max(...ts, S.inc?.status === 'active' ? Date.now() : 0);
  return { lo: lo - 60000, hi: Math.max(hi, lo + 60000) };
}
function visible() {
  const T = S.tSel ?? Infinity, W = S.win * 60000;
  return S.reports.filter(r => r.lat != null && tOf(r) <= T && (!W || tOf(r) >= (isFinite(T) ? T : Date.now()) - W));
}
function refreshMap() {
  if (!map.getSource('reports')) return;
  const vis = visible();
  const ref = isFinite(S.tSel ?? Infinity) ? S.tSel : Date.now();
  const feats = vis.map(r => {
    const age = Math.max(0, ref - tOf(r)) / 3600000;
    const dim = !counts(r);
    return { type: 'Feature', geometry: { type: 'Point', coordinates: [r.lon, r.lat] },
      properties: { id: r.id, seq: r.seq, type: TYPE[r.type] ? r.type : 'other', w: weight(r), conf: r.status === 'confirmed', dim,
        life: counts(r) && (typeOf(r.type).life || r.trapped > 0 || r.injured > 0 || r.fatalities > 0) && !(r.resolved),
        fade: dim ? 0.35 : +Math.max(0.4, 1 - age / 6).toFixed(2), sel: r.id === S.selId, order: (typeOf(r.type).life ? 100 : 0) + (r.seq || 0) / 1e4 } };
  });
  map.getSource('reports').setData({ type: 'FeatureCollection', features: feats });
  S.areas = damageAreas(vis);
  map.getSource('areas').setData({ type: 'FeatureCollection', features: S.areas.map(a => ({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [a.polygon] },
    properties: { label: `Area ${a.name} · ${a.n} reports` } })) });
  map.getSource('tracks').setData({ type: 'FeatureCollection', features: S.areas.filter(a => a.track).map(a => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: a.track.line },
    properties: { dirKnown: a.track.dirKnown } })) });
  $('#tCount').textContent = `${vis.length} of ${S.reports.length} report${S.reports.length === 1 ? '' : 's'} shown`;
}
function refreshFacilities() {
  if (!map.getSource('fac')) return;
  const f = loadFacilities().filter(x => isFinite(x.lat) && isFinite(x.lon));
  map.getSource('fac').setData({ type: 'FeatureCollection', features: f.map(x => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [x.lon, x.lat] },
    properties: { cat: catOf(x.cat) ? x.cat : 'other', name: catOf(x.cat).sensitive ? '' : (publicName(x) || '') } })) });
  $('#lyFac').closest('label').title = f.length ? `${f.length} facilities from the Facilities register` : 'No facilities yet. Add them with + Facility on the map or on the Facilities page.';
}
function applyLayerToggles() {
  const vis = (ids, on) => ids.forEach(id => map.getLayer(id) && map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'));
  vis(['rep-life', 'rep-halo', 'rep-icon', 'rep-seq'], $('#lyPoints').checked);
  vis(['rep-heat'], $('#lyHeat').checked);
  vis(['area-fill', 'area-line', 'area-label'], $('#lyAreas').checked);
  vis(['track-casing', 'track-line', 'track-arrows'], $('#lyTracks').checked);
  vis(['fac-icons'], $('#lyFac').checked);
  vis(['ta-fill', 'ta-line', 'ta-label'], $('#lyTeam').checked);
}
function fitReports(quiet) {
  const pts = S.reports.filter(r => r.lat != null);
  if (!pts.length) { if (!quiet) toast('No reports with a location yet.'); return; }
  if (pts.length === 1) { map.flyTo({ center: [pts[0].lon, pts[0].lat], zoom: 14 }); return; }
  const b = new maplibregl.LngLatBounds();
  pts.forEach(r => b.extend([r.lon, r.lat]));
  map.fitBounds(b, { padding: { top: 70, bottom: 110, left: 50, right: 50 }, maxZoom: 15, duration: quiet ? 0 : 700 });
}
function openPopup(id) {
  const r = S.reports.find(x => x.id === id); if (!r || r.lat == null) return;
  S.popup?.remove();
  const src = SOURCE[r.source];
  const html = `<div class="rpop">
    <h4>${typeLabel(r)} <span class="m">#${r.seq}</span></h4>
    <div>${esc(r.location || '')}</div>
    <div class="m mono">${r.lat.toFixed(5)}, ${r.lon.toFixed(5)} · ${usng(r)}</div>
    <div class="m">Observed ${fmtT(tOf(r), true)}${r.receivedAt ? ` · logged ${fmtT(Date.parse(r.receivedAt))}` : ''}</div>
    <div class="m">${esc(src?.label || r.source)}${r.sourceDetail ? ` · ${esc(r.sourceDetail)}` : ''}${r.enteredBy ? ` · entered by ${esc(r.enteredBy)}` : ''}</div>
    ${magText(r) || r.damage || people(r) ? `<div>${[magText(r), r.damage ? `Damage: ${damageLabel(r.damage)}` : '', people(r)].filter(Boolean).map(esc).join(' · ')}</div>` : ''}
    ${r.structure ? `<div class="m">Structure: ${structLine(r.structure)} · ${esc(useLabel(r.structure.use))}${r.structure.value ? ` · ${money(r.structure.value)}` : ''}</div>` : ''}
    ${iaText(r) ? `<div class="m">${esc(iaText(r))}</div>` : ''}
    ${isAssessment(r) ? `<div class="m">${reviewLine(r)}</div>` : ''}
    ${r.narrative ? `<p style="margin:6px 0 0">${esc(r.narrative)}</p>` : ''}
    ${(() => { const a = areaFor(r, S.tAreas); return a ? `<div class="m">Assessment area: ${esc(a.name)}${a.team ? ` (${esc(a.team)})` : ''}</div>` : ''; })()}
    <div class="thumbs" data-pthumbs="${id}"></div>
    <div style="margin-top:6px"><span class="pill ${r.status}">${STATUS.find(s => s.id === r.status)?.label || r.status}</span>${r.needsResponse && !r.resolved ? '<span class="pill needs">needs response</span>' : ''}${r.resolved ? '<span class="pill">resolved</span>' : ''}${r.exercise ? '<span class="pill ex">EXERCISE</span>' : ''}</div>
    <div class="btns">
      <button data-a="edit">Edit</button>
      ${r.status !== 'confirmed' ? '<button data-a="confirm">Confirm</button>' : '<button data-a="unconfirm">Unconfirm</button>'}
      ${r.status !== 'duplicate' ? '<button data-a="dup">Duplicate</button>' : ''}
      ${r.status !== 'false' ? '<button data-a="false">False</button>' : ''}
      ${r.needsResponse && !r.resolved ? '<button data-a="resolve">Resolved</button>' : ''}
      ${reviewButtons(r)}
      <button data-a="ics">ICS-213</button>
      <label class="filebtn" style="font-size:11.5px;padding:3px 8px">Add photo<input type="file" accept="image/*" multiple hidden data-addph="${id}"></label>
      ${S.photoN.get(id) ? '<button data-a="dlph">Download photos</button>' : ''}
      <button data-a="del">Delete</button>
    </div></div>`;
  S.popupId = id;
  S.popup = new maplibregl.Popup({ maxWidth: '300px', offset: 16 }).setLngLat([r.lon, r.lat]).setHTML(html).addTo(map);
  S.popup.getElement().addEventListener('click', (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return;
    if (a === 'edit') editReport(id);
    else if (a === 'confirm') patchReport(id, { status: 'confirmed' }, 'confirmed');
    else if (a === 'unconfirm') patchReport(id, { status: 'unverified' }, 'set to unverified');
    else if (a === 'dup') patchReport(id, { status: 'duplicate' }, 'marked duplicate');
    else if (a === 'false') patchReport(id, { status: 'false' }, 'marked false / unfounded');
    else if (a === 'resolve') patchReport(id, { resolved: true, resolvedAt: new Date().toISOString() }, 'resolved');
    else if (a === 'rv-complete' || a === 'rv-validate' || a === 'rv-return') reviewAction(id, a.slice(3));
    else if (a === 'ics') ics213([r]);
    else if (a === 'dlph') downloadPhotos(r);
    else if (a === 'del') deleteReport(id);
  });
  S.popup.getElement().addEventListener('change', async (e) => {
    const inp = e.target.closest('[data-addph]'); if (!inp) return;
    const files = [...inp.files]; inp.value = ''; if (!files.length) return;
    try { for (const f of files) await addPhoto(id, await shrink(f), { incidentId: S.incId }); toast(`${files.length} photo${files.length > 1 ? 's' : ''} added to #${r.seq}.`); }
    catch (err) { toast(esc(err.message), true, 8000); }
    await refreshPhotoCounts(); if (S.popupId === id && S.popup?.isOpen()) openPopup(id);
  });
  fillThumbs(S.popup.getElement().querySelector(`[data-pthumbs="${id}"]`), id);
}
// ── assessment review ────────────────────────────────────────────────────
const REVIEW_LABEL = Object.fromEntries(REVIEW.map(x => [x.id, x.label]));
function iaText(r) {
  const ia = r.ia; if (!ia) return '';
  return [ia.tenure === 'own' ? 'Owner' : ia.tenure === 'rent' ? 'Renter' : '', ia.primary === true ? 'primary residence' : ia.primary === false ? 'second home' : '',
    ia.insured === 'yes' ? 'insured' : ia.insured === 'no' ? 'uninsured' : ia.insured === 'unsure' ? 'insurance unsure' : '', ia.waterIn != null ? `${ia.waterIn} in of water inside` : ''].filter(Boolean).join(', ');
}
function reviewLine(r) {
  const st = reviewState(r), rv = r.review || {};
  const by = rv.by ? ` by ${esc(rv.by)} <span class="tv">(typed, not verified)</span>` : '';
  const at = rv.at && Date.parse(rv.at) ? `, ${fmtT(Date.parse(rv.at))}` : '';
  return `<span class="pill rv-${st}">${REVIEW_LABEL[st].toLowerCase()}</span>${st === 'draft' && !r.review ? '' : `${by}${at}`}${rv.note ? `<div class="rvnote">${st === 'returned' ? 'Returned: ' : 'Note: '}${esc(rv.note)}</div>` : ''}`;
}
function reviewButtons(r) {
  if (!isAssessment(r)) return '';
  const st = reviewState(r);
  return `${st === 'draft' || st === 'returned' ? '<button data-a="rv-complete">Mark complete</button>' : ''}${st !== 'validated' ? '<button data-a="rv-validate">Validate</button>' : ''}${st !== 'returned' ? '<button data-a="rv-return">Return with note</button>' : ''}`;
}
function reviewAction(id, act) {
  const r = S.reports.find(x => x.id === id); if (!r) return;
  const name = who();
  if (act !== 'complete' && !name) { toast('Type your name in "Entered by" (or Reviewer on the IA tab) first, so the review is credited to you.', true, 6000); return; }
  if (act === 'complete') patchReport(id, { review: makeReview('complete', { by: name }) }, 'marked complete, ready for review');
  else if (act === 'validate') patchReport(id, { review: makeReview('validated', { by: name }) }, `validated by ${esc(name)} (typed, not verified)`);
  else if (act === 'return') {
    const note = prompt(`Return #${r.seq} to the assessor. What needs fixing?`, r.review?.note || '');
    if (note == null) return;
    if (!note.trim()) { toast('Add a short note so the assessor knows what to fix.', true); return; }
    patchReport(id, { review: makeReview('returned', { by: name, note }) }, 'returned with a note');
  }
}
function selectReport(id, fly = true) {
  S.selId = id;
  const r = S.reports.find(x => x.id === id);
  refreshMap(); renderLog();
  if (r?.lat != null) {
    if (fly) map.flyTo({ center: [r.lon, r.lat], zoom: Math.max(map.getZoom(), 14), duration: 600 });
    if (matchMedia('(max-width: 900px)').matches) setMob('map');
    openPopup(id);
  }
}
map.on('click', (e) => {
  if (S.drawing) { S.drawing.push([+e.lngLat.lng.toFixed(6), +e.lngLat.lat.toFixed(6)]); drawUpdate(); return; }
  if (S.picking) { setPicking(false); setLoc(e.lngLat.lat, e.lngLat.lng, null, 'map'); if (matchMedia('(max-width: 900px)').matches) setMob('entry'); return; }
  const f = map.getLayer('rep-halo') ? map.queryRenderedFeatures(e.point, { layers: ['rep-halo', 'rep-icon'] })[0] : null;
  if (f) selectReport(f.properties.id, false);
});
map.on('contextmenu', (e) => { e.preventDefault?.(); setLoc(e.lngLat.lat, e.lngLat.lng, null, 'map'); toast('Location set for a new report.'); if (matchMedia('(max-width: 900px)').matches) setMob('entry'); });
// Long-press on touch screens sets the location too.
{
  let h = null;
  map.on('touchstart', (e) => { if (e.originalEvent.touches.length !== 1) return; const ll = e.lngLat; h = setTimeout(() => { setLoc(ll.lat, ll.lng, null, 'map'); toast('Location set for a new report.'); }, 650); });
  for (const ev of ['touchend', 'touchmove', 'dragstart']) map.on(ev, () => clearTimeout(h));
}
map.on('mouseenter', 'rep-icon', () => { if (!S.picking) map.getCanvas().style.cursor = 'pointer'; });
map.on('mouseleave', 'rep-icon', () => { if (!S.picking) map.getCanvas().style.cursor = ''; });

// ── time slider ──────────────────────────────────────────────────────────
function renderTimeLabel() {
  const R = timeRange();
  $('#timeBar').classList.toggle('hidden', !R);
  if (!R) return;
  if (S.tSel == null) { $('#tSlider').value = 1000; $('#tNow').textContent = S.inc?.status === 'active' ? `Now · ${fmtT(Date.now())}` : `End · ${fmtT(R.hi)}`; }
  else { $('#tSlider').value = Math.round((S.tSel - R.lo) / (R.hi - R.lo) * 1000); $('#tNow').textContent = fmtT(S.tSel, true); }
}
function onSlide() {
  const R = timeRange(); if (!R) return;
  const v = +$('#tSlider').value;
  S.tSel = v >= 1000 ? null : R.lo + (R.hi - R.lo) * v / 1000;
  renderTimeLabel(); refreshMap();
}
function togglePlay() {
  if (S.playing) { clearInterval(S.playing); S.playing = null; $('#btnPlay').textContent = '▶'; return; }
  if (+$('#tSlider').value >= 1000) $('#tSlider').value = 0;
  $('#btnPlay').textContent = '❚❚';
  S.playing = setInterval(() => {
    const v = Math.min(1000, +$('#tSlider').value + 8);
    $('#tSlider').value = v; onSlide();
    if (v >= 1000) togglePlay();
  }, 100);
}

// ── log, trends, needs ───────────────────────────────────────────────────
function filtered() {
  const q = $('#fText').value.trim().toLowerCase(), g = $('#fGroup').value, s = $('#fSource').value, st = $('#fStatus').value, rv = $('#fReview').value;
  const ret = (r) => isAssessment(r) && reviewState(r) === 'returned' && counts(r);
  return S.reports.filter(r => (!g || typeOf(r.type).group === g) && (!s || r.source === s)
    && (!st || (st === 'needs' ? r.needsResponse && !r.resolved : r.status === st))
    && (!rv || (isAssessment(r) && (rv === 'assess' || reviewState(r) === rv)))
    && (!q || (q.startsWith('#') ? String(r.seq) === q.slice(1) : [typeOf(r.type).label, r.location, r.narrative, r.sourceDetail, r.enteredBy, SOURCE[r.source]?.label].join(' ').toLowerCase().includes(q))))
    .sort((a, b) => ret(b) - ret(a) || tOf(b) - tOf(a) || (b.seq || 0) - (a.seq || 0));
}
function renderLog() {
  $('#nLog').textContent = S.reports.length;
  const rows = filtered();
  if (!S.incId) { $('#logList').innerHTML = '<div class="emptyhint">No incident is open. Reports go with an incident.<div style="margin-top:10px"><button class="primary" type="button" data-startinc>Start an incident</button></div></div>'; return; }
  if (!rows.length) { $('#logList').innerHTML = `<div class="emptyhint">${S.reports.length ? 'No reports match the filters.' : 'No reports yet. Pick a type, set a location, and save.'}</div>`; return; }
  $('#logList').innerHTML = rows.map(r => {
    const t = typeOf(r.type), life = typeOf(r.type).life || r.trapped || r.injured || r.fatalities;
    const rs = isAssessment(r) ? reviewState(r) : '';
    const rvPill = rs === 'validated' ? '<span class="pill rv-validated">validated</span>' : rs === 'complete' ? '<span class="pill rv-complete">complete</span>' : rs === 'returned' ? '<span class="pill rv-returned">returned</span>' : '';
    const back = rs === 'returned' && counts(r) ? `<div class="lnote">Returned: ${esc(r.review?.note || '')}${r.review?.by ? ` · ${esc(r.review.by)} (typed, not verified)` : ''}</div>` : '';
    return `<div class="lrow ${counts(r) ? '' : 'faded'} ${r.id === S.selId ? 'sel' : ''} ${back ? 'returned' : ''}" data-id="${r.id}">
      <div class="li">${t.icon}</div>
      <div class="lt"><span class="seq">#${r.seq}</span>${esc(t.label)}${S.photoN.get(r.id) ? `<span class="lphoto" title="Photos">📷${S.photoN.get(r.id)}</span>` : ''}${r.status === 'confirmed' ? '<span class="pill confirmed">confirmed</span>' : r.status !== 'unverified' ? `<span class="pill ${r.status}">${r.status}</span>` : ''}${life ? '<span class="pill life">life</span>' : ''}${r.needsResponse && !r.resolved ? '<span class="pill needs">needs</span>' : ''}${rvPill}${r.exercise ? '<span class="pill ex">EX</span>' : ''}</div>
      <div class="ltime">${fmtT(tOf(r))}</div>
      <div class="lsub">${esc([r.location, r.damage ? damageLabel(r.damage) : '', magText(r), people(r), SOURCE[r.source]?.label + (r.sourceDetail && r.source !== 'public' ? ` ${r.sourceDetail}` : ''), r.narrative].filter(Boolean).join(' · '))}</div>
      ${back}
    </div>`;
  }).join('');
}
function chartSVG(reports) {
  const ts = reports.map(tOf);
  if (ts.length < 2) return '<p class="muted">The timeline appears once there are two or more reports.</p>';
  const lo = Math.min(...ts), hi = Math.max(...ts);
  const span = Math.max(hi - lo, 60000) / 60000;
  const bin = [5, 10, 15, 30, 60, 120, 360, 720, 1440].find(b => span / b <= 24) || 1440;
  const start = Math.floor(lo / (bin * 60000)) * bin * 60000;
  const nb = Math.max(1, Math.ceil((hi - start + 1) / (bin * 60000)));
  const bins = Array.from({ length: nb }, () => Object.fromEntries(GROUPS.map(g => [g, 0])));
  for (const r of reports) bins[Math.min(nb - 1, Math.floor((tOf(r) - start) / (bin * 60000)))][typeOf(r.type).group]++;
  const tot = bins.map(b => Object.values(b).reduce((s, v) => s + v, 0));
  const ymax = Math.max(1, ...tot), W = 340, H = 150, L = 30, B = 26, T = 8, Rr = 6;
  const pw = W - L - Rr, ph = H - B - T, bw = pw / nb;
  const step = ymax <= 5 ? 1 : Math.ceil(ymax / 4);
  let s = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Reports per ${bin} minutes by type group">`;
  for (let y = 0; y <= ymax; y += step) { const yy = T + ph - y / ymax * ph; s += `<line x1="${L}" x2="${W - Rr}" y1="${yy}" y2="${yy}" stroke="rgba(140,170,210,.1)"/><text x="${L - 4}" y="${yy + 3}" text-anchor="end">${y}</text>`; }
  bins.forEach((b, i) => {
    let y0 = T + ph;
    for (const g of GROUPS) { if (!b[g]) continue; const h = b[g] / ymax * ph; y0 -= h; s += `<rect x="${(L + i * bw + 1).toFixed(1)}" y="${y0.toFixed(1)}" width="${Math.max(1, bw - 2).toFixed(1)}" height="${h.toFixed(1)}" fill="${GROUP_COLOR[g]}"><title>${fmtT(start + i * bin * 60000)}: ${b[g]} ${g}</title></rect>`; }
  });
  const nl = Math.min(nb, 4);
  for (let k = 0; k <= nl; k++) { const i = Math.round(k * nb / nl); const x = L + i * bw; s += `<line class="ax" x1="${x}" x2="${x}" y1="${T + ph}" y2="${T + ph + 4}"/><text x="${x}" y="${T + ph + 15}" text-anchor="${k === 0 ? 'start' : k === nl ? 'end' : 'middle'}">${fmtT(start + i * bin * 60000)}</text>`; }
  s += `<line class="ax" x1="${L}" x2="${W - Rr}" y1="${T + ph}" y2="${T + ph}"/><line class="ax" x1="${L}" x2="${L}" y1="${T}" y2="${T + ph}"/>`;
  s += `<text x="${L + pw / 2}" y="${H - 1}" text-anchor="middle">Time observed (local)</text><text transform="translate(9 ${T + ph / 2}) rotate(-90)" text-anchor="middle">Reports per ${bin < 60 ? `${bin} min` : `${bin / 60} h`}</text></svg>`;
  const used = GROUPS.filter(g => reports.some(r => typeOf(r.type).group === g));
  return s + `<div class="legend">${used.map(g => `<span><i style="background:${GROUP_COLOR[g]}"></i>${g}</span>`).join('')}</div>`;
}
function areaHTML(a, print) {
  const t = a.track;
  const worst = DAMAGE.find(d => DAMAGE_W[d.id] === a.worst && d.id)?.label;
  let s = `<div class="area"><b>Area ${a.name}</b> · ${a.n} damage reports · ${fmtArea(a.areaM2, UNITS)} outline${worst && a.worst > 1 ? ` · worst: ${worst}` : ''}
    <p>${fmtT(a.first)} to ${fmtT(a.last)}</p>`;
  if (t) {
    s += `<p><b style="color:#ff6b8b">Estimated track:</b> about ${dist(t.length)} long and ${dist(Math.max(t.width, 50))} wide, `;
    s += t.dirKnown ? `moving ${t.from} to ${t.to} (heading ${Math.round(t.heading)}°)${t.speed ? ` at roughly ${UNITS === 'imperial' ? `${Math.round(t.speed * 2.237)} mph` : `${Math.round(t.speed * 3.6)} km/h`}` : ''}, judged from report times.`
      : `lying ${compass(t.heading)} to ${compass((t.heading + 180) % 360)}. Report times do not show which way it moved.`;
    s += '</p><p class="caveat">Drawn through the reports, not surveyed. The NWS damage survey sets the official track, width and rating.</p>';
  } else s += '<p class="caveat">No clear single path in these reports (scattered damage or too few reports).</p>';
  if (!print) s += `<button class="small" data-zoomarea="${a.id}">Zoom to area</button>`;
  return s + '</div>';
}
function summary(reports) {
  const live = reports.filter(counts);
  const sum = (k) => live.reduce((s, r) => s + (+r[k] || 0), 0);
  const dmg = Object.fromEntries(DAMAGE.filter(d => d.id).map(d => [d.id, live.filter(r => r.damage === d.id).length]));
  return { n: live.length, all: reports.length, confirmed: live.filter(r => r.status === 'confirmed').length, injured: sum('injured'), trapped: sum('trapped'), fatalities: sum('fatalities'),
    needs: live.filter(r => r.needsResponse && !r.resolved).length, dmg, structures: Object.values(dmg).reduce((s, v) => s + v, 0) };
}
function trendsHTML(reports, print) {
  const s = summary(reports), live = reports.filter(counts);
  const byType = TYPES.map(t => [t, live.filter(r => r.type === t.id).length]).filter(x => x[1]).sort((a, b) => b[1] - a[1]);
  const bySrc = SOURCES.map(o => [o, live.filter(r => r.source === o.id).length]).filter(x => x[1]).sort((a, b) => b[1] - a[1]);
  const mx = Math.max(1, ...byType.map(x => x[1]));
  let h = `<div class="kchips">
    <div class="kchip"><b>${s.n}</b><span>reports${s.all > s.n ? ` (+${s.all - s.n} dup/false)` : ''}</span></div>
    <div class="kchip"><b>${s.confirmed}</b><span>confirmed</span></div>
    <div class="kchip ${s.needs ? 'red' : ''}"><b>${s.needs}</b><span>need a response</span></div>
    <div class="kchip ${s.trapped ? 'red' : ''}"><b>${s.trapped}</b><span>people trapped</span></div>
    <div class="kchip ${s.injured ? 'red' : ''}"><b>${s.injured}</b><span>injured</span></div>
    <div class="kchip ${s.fatalities ? 'red' : ''}"><b>${s.fatalities}</b><span>fatalities</span></div>
  </div>
  <p class="hint">People counts add up what each report says, so the same person may be counted twice until reports are reconciled.</p>`;
  if (s.structures) h += `<div class="tsec"><h3>Structures by damage level (FEMA PDA)</h3><table class="ctable">${DAMAGE.filter(d => d.id).map(d => `<tr><td>${d.label}</td><td class="n">${s.dmg[d.id]}</td></tr>`).join('')}</table></div>`;
  h += `<div class="tsec"><h3>Reports over time</h3>${chartSVG(live)}</div>`;
  h += `<div class="tsec"><h3>Damage areas and tracks</h3>${S.areas.length ? S.areas.map(a => areaHTML(a, print)).join('') : '<p class="muted">Areas appear when three or more damage reports (tornado, wind, trees, structures, power lines) fall within about a mile of each other.</p>'}</div>`;
  if (byType.length) h += `<div class="tsec"><h3>By type</h3><table class="ctable">${byType.map(([t, n]) => `<tr><td>${t.icon} ${t.label}</td><td style="width:40%"><div class="bar" style="width:${n / mx * 100}%;background:${t.color}"></div></td><td class="n">${n}</td></tr>`).join('')}</table></div>`;
  if (bySrc.length) h += `<div class="tsec"><h3>By source</h3><table class="ctable">${bySrc.map(([o, n]) => `<tr><td>${o.label}</td><td class="n">${n}</td></tr>`).join('')}</table></div>`;
  return h;
}
function renderTrends() {
  if (!S.reports.length) { $('#tab-trends').innerHTML = '<div class="emptyhint">Trends appear as reports come in: counts, a timeline, damage areas and estimated tracks.</div>'; return; }
  const note = S.tSel != null || S.win ? `<p class="hint">Showing reports up to ${$('#tNow').textContent}${S.win ? `, last ${S.win >= 60 ? `${S.win / 60} h` : `${S.win} min`}` : ''} (time slider).</p>` : '';
  $('#tab-trends').innerHTML = note + trendsHTML(visible());
}
function needsList() {
  const pri = (r) => (typeOf(r.type).life || r.trapped ? 0 : r.injured ? 1 : 2);
  return S.reports.filter(r => counts(r) && r.needsResponse && !r.resolved).sort((a, b) => pri(a) - pri(b) || tOf(a) - tOf(b));
}
function renderNeeds() {
  const L = needsList();
  $('#nNeeds').textContent = L.length || ''; $('#nNeeds').classList.toggle('zero', !L.length);
  $('#tab-needs').innerHTML = L.length ? `<p class="hint">Oldest life-safety items first. Mark resolved when a unit has handled it.</p>` + L.map(r => {
    const age = Math.round((Date.now() - tOf(r)) / 60000);
    const asg = store.list('assignments', x => (x.needs || []).includes(r.id) && !['complete', 'cancelled'].includes(x.status))[0];
    const ASL = { assigned: 'Assigned', enroute: 'En route', onscene: 'On scene' };
    return `<div class="nrow ${typeOf(r.type).life || r.trapped ? 'life' : ''}"><b>#${r.seq} ${typeLabel(r)}</b> <span class="muted">· ${fmtT(tOf(r))} (${age < 120 ? `${age} min` : `${Math.round(age / 60)} h`} ago)</span>
      <div>${esc([r.location, people(r), r.narrative].filter(Boolean).join(' · '))}</div>
      ${asg ? `<div class="asgline">A${asg.n} · ${ASL[asg.status] || asg.status}</div>` : ''}
      <div class="nb"><button class="small" data-show="${r.id}">Show</button>${asg ? '' : `<a class="small btnlink" href="ops.html?incident=${encodeURIComponent(r.incidentId)}&assign=${encodeURIComponent(r.id)}">Assign</a>`}<button class="small" data-resolve="${r.id}">Resolved</button><button class="small" data-edit="${r.id}">Edit</button></div></div>`;
  }).join('') : '<div class="emptyhint">Nothing waiting. Reports ticked "Needs a response" show here until resolved.</div>';
}

// ── photos ───────────────────────────────────────────────────────────────
async function refreshPhotoCounts() {
  try { S.photoN = await photoCounts(); } catch { S.photoN = new Map(); }
  renderLog();
}
function thumbHTML(url, attrs, removable) {
  return `<span class="thumb" role="button" tabindex="0" ${attrs}><img src="${url}" alt="Photo">${removable ? '<button type="button" class="x" title="Remove" data-rm>×</button>' : ''}</span>`;
}
const blobUrls = new Set();
const urlFor = (blob) => { const u = URL.createObjectURL(blob); blobUrls.add(u); return u; };
function renderFormThumbs() {
  const el = $('#formThumbs'); if (!el) return;
  el.innerHTML = S.formPhotos.map(p => thumbHTML(urlFor(p.blob), `data-fphoto="${p.id}"`, true)).join('')
    + S.pending.map((p, i) => thumbHTML(p.url, `data-pend="${i}"`, true)).join('');
  const n = S.formPhotos.length + S.pending.length;
  if (S.shrinking) { $('#photoNote').textContent = `Preparing ${S.shrinking} photo${S.shrinking > 1 ? 's' : ''}...`; return; }
  $('#photoNote').textContent = n ? `${n} photo${n > 1 ? 's' : ''}${S.pending.length ? `, ${S.pending.length} saved with the report` : ''}. ${PHOTO_NOTE}` : PHOTO_NOTE;
}
async function fillThumbs(el, reportId) {
  if (!el) return;
  try {
    const a = await listPhotos(reportId);
    el.innerHTML = a.map(p => thumbHTML(urlFor(p.blob), `data-vphoto="${p.id}" data-rep="${reportId}"`, false)).join('');
    el.onclick = (e) => { const t = e.target.closest('[data-vphoto]'); if (t) { const p = a.find(x => x.id === t.dataset.vphoto); if (p) openViewer(p); } };
  } catch { el.innerHTML = ''; }
}
async function addFormPhotos(files) {
  const forId = S.editing;
  S.shrinking = (S.shrinking || 0) + files.length; renderFormThumbs();
  for (const f of files) {
    try { const s = await shrink(f); if (S.editing === forId) S.pending.push({ ...s, url: URL.createObjectURL(s.blob) }); }
    catch (err) { toast(esc(err.message), true, 6000); }
    finally { S.shrinking--; renderFormThumbs(); }
  }
}
function openViewer(p) {
  S.viewer = p;
  $('#photoBig').src = urlFor(p.blob);
  const r = S.reports.find(x => x.id === p.reportId);
  $('#photoCap').textContent = `${r ? `Report #${r.seq} · ` : ''}${p.w} x ${p.h} px · ${Math.round(p.size / 1024)} KB · added ${fmtT(Date.parse(p.at), true)}`;
  $('#photoModal').classList.remove('hidden');
}
function photoName(r, i, n) { return `${fileBase()}_report${r?.seq ?? ''}${n > 1 ? `_${i + 1}` : ''}.jpg`; }
async function downloadPhotos(r) {
  const a = await listPhotos(r.id);
  if (!a.length) { toast('No photos on this report.'); return; }
  a.forEach((p, i) => setTimeout(() => download(photoName(r, i, a.length), p.blob, 'image/jpeg'), i * 400));
  toast(`Downloading ${a.length} photo${a.length > 1 ? 's' : ''}. Your browser may ask to allow several downloads.`);
}

// ── assessment areas ─────────────────────────────────────────────────────
const AREA_COLORS = ['#4cc9f0', '#ff9f1c', '#2ee6a6', '#c77dff', '#ffd60a', '#ff5d8f'];
function loadAreas() { return S.incId ? store.list('fieldareas', a => a.incidentId === S.incId).sort((a, b) => a.createdAt.localeCompare(b.createdAt)) : []; }
function installTeamLayers() {
  if (map.getSource('teamareas')) return;
  map.addSource('teamareas', { type: 'geojson', data: EMPTY });
  map.addSource('draw', { type: 'geojson', data: EMPTY });
  const before = map.getLayer('rep-life') ? 'rep-life' : undefined;
  map.addLayer({ id: 'ta-fill', type: 'fill', source: 'teamareas', paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.13 } }, before);
  map.addLayer({ id: 'ta-line', type: 'line', source: 'teamareas', paint: { 'line-color': ['get', 'color'], 'line-width': 2.5 } }, before);
  map.addLayer({ id: 'ta-label', type: 'symbol', source: 'teamareas',
    layout: { 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Bold'], 'text-size': 12.5, 'text-allow-overlap': false },
    paint: { 'text-color': ['get', 'color'], 'text-halo-color': '#05080c', 'text-halo-width': 1.8 } }, before);
  map.addLayer({ id: 'draw-fill', type: 'fill', source: 'draw', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': '#4cc9f0', 'fill-opacity': 0.15 } });
  map.addLayer({ id: 'draw-line', type: 'line', source: 'draw', filter: ['==', ['geometry-type'], 'LineString'], paint: { 'line-color': '#4cc9f0', 'line-width': 2.5, 'line-dasharray': [2, 1] } });
  map.addLayer({ id: 'draw-pts', type: 'circle', source: 'draw', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 5, 'circle-color': '#fff', 'circle-stroke-color': '#4cc9f0', 'circle-stroke-width': 2 } });
  refreshTeamMap(); drawUpdate(); applyLayerToggles();
}
function refreshTeamMap() {
  if (!map.getSource('teamareas')) return;
  const roll = damageRollup(S.reports, S.tAreas), byId = new Map(roll.rows.map(r => [r.id, r]));
  map.getSource('teamareas').setData({ type: 'FeatureCollection', features: S.tAreas.filter(a => a.ring?.length >= 3).map(a => ({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [closeRing(a.ring)] },
    properties: { color: a.color || AREA_COLORS[0], label: `${a.name}${a.team ? ` · ${a.team}` : ''}\n${byId.get(a.id)?.total || 0} damage reports` } })) });
  $('#nAreas').textContent = S.tAreas.length;
}
function drawUpdate() {
  const src = map.getSource('draw'); if (!src) return;
  const v = S.drawing || [];
  const feats = v.map(c => ({ type: 'Feature', geometry: { type: 'Point', coordinates: c }, properties: {} }));
  if (v.length >= 2) feats.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: v.length >= 3 ? [...v, v[0]] : v }, properties: {} });
  if (v.length >= 3) feats.push({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [closeRing(v)] }, properties: {} });
  src.setData({ type: 'FeatureCollection', features: feats });
  if (S.drawing) $('#drawMsg').textContent = v.length < 3 ? `Click the map to add corners of the area (${v.length} of at least 3).` : `${v.length} corners. Keep clicking to add more, or Finish.`;
}
function startDraw(areaId = null) {
  if (!S.incId) { openIncModal(true); return; }
  setPicking(false); S.popup?.remove();
  S.drawing = []; S.drawFor = areaId; S.areaForm = null;
  document.body.classList.add('drawing'); $('#drawBar').classList.remove('hidden');
  if (matchMedia('(max-width: 900px)').matches) setMob('map');
  drawUpdate(); renderAreas();
}
function endDraw() { S.drawing = null; document.body.classList.remove('drawing'); $('#drawBar').classList.add('hidden'); drawUpdate(); }
function finishDraw() {
  const v = S.drawing || [];
  if (v.length < 3) { toast('An area needs at least 3 corners.', true); return; }
  const old = S.drawFor ? S.tAreas.find(a => a.id === S.drawFor) : null;
  endDraw();
  if (old) { store.put('fieldareas', { id: old.id, ring: v }); toast(`New shape saved for ${esc(old.name)}.`); S.tAreas = loadAreas(); renderAll(); }
  else S.areaForm = { ring: v, name: `Area ${S.tAreas.length + 1}`, team: '', color: AREA_COLORS[S.tAreas.length % AREA_COLORS.length] };
  setTab('areas'); if (matchMedia('(max-width: 900px)').matches) setMob('areas');
  renderAreas(); setTimeout(() => $('#a_name')?.select(), 30);
}
function cancelDraw() { endDraw(); }
function areaFormHTML() {
  const f = S.areaForm;
  return `<div class="aform"><b>${f.id ? 'Edit area' : 'New assessment area'}</b>
    <div class="row two"><label>Name<input id="a_name" value="${esc(f.name || '')}" placeholder="North Crandall"></label><label>Team<input id="a_team" value="${esc(f.team || '')}" placeholder="PDA Team 1"></label></div>
    <div class="swatches" role="radiogroup" aria-label="Color">${AREA_COLORS.map(c => `<button type="button" role="radio" aria-checked="${c === f.color}" aria-label="Color ${c}" class="${c === f.color ? 'on' : ''}" style="--sw:${c}" data-acolor="${c}"></button>`).join('')}</div>
    <div class="nb" style="display:flex;gap:6px;flex-wrap:wrap"><button class="small primary" type="button" data-asave>Save area</button>${f.id ? `<button class="small" type="button" data-aredraw="${f.id}">Redraw shape</button>` : ''}<button class="small" type="button" data-acancel>Cancel</button></div></div>`;
}
function saveAreaForm() {
  const f = S.areaForm; if (!f) return;
  const name = $('#a_name').value.trim(), team = $('#a_team').value.trim();
  if (!name) { toast('Give the area a name.', true); return; }
  store.put('fieldareas', f.id ? { id: f.id, name, team, color: f.color } : { incidentId: S.incId, exercise: !!S.inc?.exercise, ring: f.ring, name, team, color: f.color, by: $('#enteredBy').value.trim() });
  S.areaForm = null; S.tAreas = loadAreas(); refreshTeamMap(); renderAreas();
  toast(`Area ${esc(name)} saved.`);
}
const DMG_COLS = [['affected', 'Affected'], ['minor', 'Minor'], ['major', 'Major'], ['destroyed', 'Destroyed'], ['inaccessible', 'Inaccessible'], ['', 'Not assessed']];
const SHORT = { affected: 'Aff', minor: 'Min', major: 'Maj', destroyed: 'Dest', inaccessible: 'Inacc', '': 'N/A' };
function rollTable(roll, full = false) {
  const people = (r) => full ? `<td>${r.injured || ''}</td><td>${r.trapped || ''}</td><td>${r.fatalities || ''}</td>` : '';
  const row = (r, cls = '') => `<tr class="${cls}"><td>${esc(r.name)}${r.team ? `<br><small>${esc(r.team)}</small>` : ''}</td>${DMG_COLS.map(([k]) => `<td>${r.n[k] || ''}</td>`).join('')}<td><b>${r.total}</b></td><td>${r.validated || ''}</td>${people(r)}</tr>`;
  const head = DMG_COLS.map(([k, l]) => full ? `<th>${l}</th>` : `<th><abbr title="${l}">${SHORT[k]}</abbr></th>`).join('');
  return `<table class="roll"><thead><tr><th>Area</th>${head}<th>Total</th><th>${full ? 'Validated' : '<abbr title="Validated by a reviewer">Val</abbr>'}</th>${full ? '<th>Injured</th><th>Trapped</th><th>Dead</th>' : ''}</tr></thead>
    <tbody>${roll.rows.map(r => row(r)).join('')}${row(roll.total, 'tot')}</tbody></table>`;
}
const ROLL_NOTE = 'Counts damage reports that are not marked duplicate or false, by the FEMA PDA level entered. Validated means a reviewer checked it; only validated reports count in the IA declaration totals. This is the county\'s working count from field reports, not an inspection of every structure. Official damage numbers go to the state through its own damage reporting system.';
function renderAreas() {
  const el = $('#tab-areas'); if (!el) return;
  if (S.areaForm && $('#a_name')) { S.areaForm.name = $('#a_name').value; S.areaForm.team = $('#a_team').value; }
  if (!S.incId) { el.innerHTML = '<div class="emptyhint">Start an incident to draw assessment areas.</div>'; return; }
  const roll = damageRollup(S.reports, S.tAreas), byId = new Map(roll.rows.map(r => [r.id, r]));
  const asg = new Map(assignments().map(x => [x.id, x]));
  const sum = (r) => r ? DMG_COLS.filter(([k]) => r.n[k]).map(([k, l]) => `${r.n[k]} ${l.toLowerCase()}`).join(', ') || 'no damage reports yet' : 'no damage reports yet';
  el.innerHTML = `${S.inc?.exercise ? '<p class="hint"><span class="pill ex">EXERCISE</span> Areas and counts here belong to the exercise.</p>' : ''}
    <div class="ahead"><h3>Assessment areas</h3><button class="small primary" type="button" data-adraw>+ Draw area</button></div>
    <p class="hint">Draw the area each damage assessment team covers. Reports inside it count toward it.</p>
    ${S.areaForm ? areaFormHTML() : ''}
    ${S.tAreas.map(a => { const r = byId.get(a.id); return `<div class="acard" style="--ac:${esc(a.color || AREA_COLORS[0])}"><b>${esc(a.name)}</b>${a.team ? ` <span class="muted">· ${esc(a.team)}</span>` : ''}
      <div class="m">${r?.total || 0} damage report${r?.total === 1 ? '' : 's'}: ${esc(sum(r))}</div>
      ${asgLine(asg.get(a.id))}
      <div class="nb"><button class="small" type="button" data-azoom="${a.id}">Zoom</button><button class="small" type="button" data-aedit="${a.id}">Edit</button><button class="small" type="button" data-adel="${a.id}">Remove</button></div></div>`; }).join('') || (S.areaForm ? '' : '<div class="emptyhint">No areas yet.</div>')}
    <div class="tsec2"><div class="ahead"><h3>Damage roll-up (FEMA PDA levels)</h3><span class="nb" style="display:flex;gap:6px"><button class="small" type="button" data-rcsv>CSV</button><button class="small" type="button" data-rprint>Print</button></span></div>
      ${roll.total.total ? `<div class="rollwrap">${rollTable(roll)}</div><p class="hint">Aff = Affected, Min = Minor, Maj = Major, Dest = Destroyed, Inacc = Inaccessible, N/A = not assessed, Val = validated. Print and CSV add injured, trapped and dead.</p>` : '<div class="emptyhint">No damage reports yet.</div>'}
      <p class="hint">${ROLL_NOTE}</p></div>
    ${todoHTML(asg)}
    ${overlayHTML()}`;
}
function rollupFile() {
  const roll = damageRollup(S.reports, S.tAreas);
  download(`${fileBase()}_damage_rollup.csv`, rollupCSV(roll, { title: `${S.inc?.name || 'Incident'} damage roll-up, ${new Date().toLocaleString('en-US')}`, exercise: !!S.inc?.exercise }), 'text/csv');
}
function printRollup() {
  const w = window.open('', '_blank');
  if (!w) { toast('Allow pop-ups for this site to print the roll-up.', true); return; }
  const roll = damageRollup(S.reports, S.tAreas);
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(incTitle())} damage roll-up</title><style>
    body{font:12px/1.45 Arial,sans-serif;color:#111;margin:20px}h1{font-size:18px;margin:0 0 4px}table{border-collapse:collapse;width:100%;margin:12px 0}
    th,td{border-bottom:1px solid #ccc;padding:4px 6px;text-align:right}th:first-child,td:first-child{text-align:left}tr.tot td{font-weight:bold;border-top:2px solid #666}
    small{color:#555}.ex{background:#ffd60a;font-weight:bold;text-align:center;padding:4px;margin-bottom:8px}.np{margin:10px 0}@media print{.np{display:none}}</style></head><body>
    ${S.inc?.exercise ? '<div class="ex">EXERCISE · NOT A REAL EVENT</div>' : ''}
    <h1>${esc(S.inc?.name || 'Incident')} · Damage roll-up by assessment area</h1>
    <div style="color:#555">${esc([S.inc?.county && `${S.inc.county} County`, S.inc?.state].filter(Boolean).join(' '))} · prepared ${fmtT(Date.now(), true)}${$('#enteredBy').value ? ` by ${esc($('#enteredBy').value)}` : ''}</div>
    <div class="np"><button onclick="print()">Print / save PDF</button></div>
    ${rollTable(roll, true)}<p style="color:#555">N/A = not assessed. ${esc(ROLL_NOTE)}</p></body></html>`);
  w.document.close();
}

// ── structures assigned to each assessment area ─────────────────────────
function assignUses() { const u = store.settings().fieldAssignUses; return Array.isArray(u) && u.length ? u : DEFAULT_ASSIGN_USES; }
function assignments() {
  if (!SI.idx || !S.tAreas.length) return [];
  return areaAssignments(S.tAreas, (ring) => SI.lib.within(SI.idx, ring), S.reports, { uses: assignUses() });
}
function asgLine(x) {
  if (!x) return '';
  const pct = x.total ? Math.round(x.assessed / x.total * 100) : 0;
  return `<div class="m">Structures: assessed <b>${x.assessed}</b> of ${x.total}${x.total ? ` (${pct}%)` : ''}</div>${x.total ? `<div class="meter" aria-hidden="true"><i style="width:${pct}%"></i></div>` : ''}`;
}
function todoHTML(asg) {
  const head = '<div class="tsec2"><div class="ahead"><h3>Structures not yet assessed</h3>';
  if (!SI.idx) return `${head}</div><p class="hint">${SI.loading ? 'Loading the structure list...' : '<a href="structures.html">Load the county\'s structure list</a> to see which structures in each area still need a visit.'}</p></div>`;
  if (!S.tAreas.length) return `${head}</div><p class="hint">Draw an assessment area to list the structures inside it.</p></div>`;
  const uses = new Set(assignUses());
  const all = [...asg.values()], left = all.reduce((n, x) => n + x.todo.length, 0);
  return `${head}<span class="nb" style="display:flex;gap:6px"><button class="small" type="button" data-tcsv>CSV</button><button class="small" type="button" data-tprint>Print</button></span></div>
    <div class="usechips" role="group" aria-label="Structure uses to list">${Object.entries(USE_LABEL).map(([id, l]) => `<label class="chk"><input type="checkbox" data-tuse="${id}" ${uses.has(id) ? 'checked' : ''}> ${esc(l)}</label>`).join('')}</div>
    <p class="hint">${left} structure${left === 1 ? '' : 's'} left to visit. A structure counts as assessed once a report that is not a duplicate is tied to it. Addresses only; owner names are never kept.</p>
    ${all.map(x => `<div class="todo"><button type="button" class="small" data-topen="${x.id}">${S.todoOpen.has(x.id) ? 'Hide' : 'Show'} ${esc(x.name)} (${x.todo.length} left)</button>
      ${S.todoOpen.has(x.id) ? `<ul class="todolist">${x.todo.slice(0, 300).map(t => `<li><button type="button" class="linkish" data-tgo="${esc(t.id)}">${structLine(t)}</button> <span class="muted">${esc(useLabel(t.use))}</span></li>`).join('') || '<li class="muted">All assessed.</li>'}${x.todo.length > 300 ? `<li class="muted">${x.todo.length - 300} more in the CSV.</li>` : ''}</ul>` : ''}</div>`).join('')}
  </div>`;
}
function todoFile() {
  download(`${fileBase()}_not_assessed.csv`, todoCSV(assignments(), { title: `${S.inc?.name || 'Incident'} structures not yet assessed, ${new Date().toLocaleString('en-US')}`, exercise: !!S.inc?.exercise, useLabel }), 'text/csv');
}
function printTodo() {
  const w = window.open('', '_blank');
  if (!w) { toast('Allow pop-ups for this site to print the list.', true); return; }
  const A = assignments();
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(incTitle())} structures to assess</title><style>
    body{font:12px/1.45 Arial,sans-serif;color:#111;margin:20px}h1{font-size:18px;margin:0 0 4px}h2{font-size:14px;margin:16px 0 4px;page-break-after:avoid}table{border-collapse:collapse;width:100%}
    th,td{border-bottom:1px solid #ccc;padding:3px 6px;text-align:left}td.c{width:22px}.ex{background:#ffd60a;font-weight:bold;text-align:center;padding:4px;margin-bottom:8px}.np{margin:10px 0}@media print{.np{display:none}}</style></head><body>
    ${S.inc?.exercise ? '<div class="ex">EXERCISE · NOT A REAL EVENT</div>' : ''}
    <h1>${esc(S.inc?.name || 'Incident')} · Structures not yet assessed</h1>
    <div style="color:#555">Uses: ${esc(assignUses().map(useLabel).join(', '))} · prepared ${fmtT(Date.now(), true)}</div>
    <div class="np"><button onclick="print()">Print / save PDF</button></div>
    ${A.map(x => `<h2>${esc(x.name)}${x.team ? ` · ${esc(x.team)}` : ''}: ${x.todo.length} of ${x.total} left</h2><table><tr><th></th><th>Address</th><th>City</th><th>Use</th><th>Property ID</th></tr>
      ${x.todo.map(t => `<tr><td class="c">☐</td><td>${esc(t.address)}</td><td>${esc(t.city)}</td><td>${esc(useLabel(t.use))}</td><td>${esc(t.propId)}</td></tr>`).join('')}</table>`).join('')}
    <p style="color:#555">From the county structure list on this device. Addresses only.</p></body></html>`);
  w.document.close();
}

// ── map overlays (damage footprints, drone flight boundaries) ───────────
// Kept in this browser's IndexedDB, per incident. Not in Backup. Nothing is fetched.
const OV_DB = 'emt-field-overlays', OV_ST = 'layers';
const OV_COLORS = ['#ff5d8f', '#ffd60a', '#2ee6a6', '#c77dff', '#4cc9f0', '#ff9f1c'];
function ovOpen() {
  return new Promise((res, rej) => {
    if (!globalThis.indexedDB) return rej(new Error('This browser cannot keep map overlays (no IndexedDB).'));
    const q = indexedDB.open(OV_DB, 1);
    q.onupgradeneeded = () => { if (!q.result.objectStoreNames.contains(OV_ST)) q.result.createObjectStore(OV_ST, { keyPath: 'id' }); };
    q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error || new Error('Could not open overlay storage.'));
  });
}
async function ovTx(mode, fn) {
  const db = await ovOpen();
  try {
    return await new Promise((res, rej) => {
      const t = db.transaction(OV_ST, mode), st = t.objectStore(OV_ST); let out; const r = fn(st);
      if (r) r.onsuccess = () => { out = r.result; };
      t.oncomplete = () => res(out); t.onerror = t.onabort = () => rej(t.error || new Error('Overlay storage failed. The device may be out of space.'));
    });
  } finally { db.close(); }
}
async function loadOverlays() {
  const inc = S.incId;
  let all = [];
  try { all = (await ovTx('readonly', st => st.getAll())) || []; } catch { all = []; }
  if (inc !== S.incId) return;
  S.overlays = all.filter(o => o.incidentId === S.incId).sort((a, b) => String(a.at).localeCompare(String(b.at)));
  installOverlays(); renderAreas();
}
function ovLayerIds(o) { return [`ov-${o.id}-fill`, `ov-${o.id}-line`, `ov-${o.id}-pt`]; }
function installOverlays() {
  if (!map.getSource('teamareas')) return;
  for (const l of map.getStyle()?.layers || []) if (l.id.startsWith('ov-')) map.removeLayer(l.id);
  for (const k of Object.keys(map.getStyle()?.sources || {})) if (k.startsWith('ov-')) map.removeSource(k);
  const before = map.getLayer('ta-fill') ? 'ta-fill' : map.getLayer('rep-heat') ? 'rep-heat' : undefined;
  for (const o of S.overlays) {
    const src = `ov-${o.id}`, vis = o.on === false ? 'none' : 'visible';
    map.addSource(src, { type: 'geojson', data: o.fc });
    const [f, l, p] = ovLayerIds(o);
    map.addLayer({ id: f, type: 'fill', source: src, filter: ['==', ['geometry-type'], 'Polygon'], layout: { visibility: vis }, paint: { 'fill-color': o.color, 'fill-opacity': 0.16 } }, before);
    map.addLayer({ id: l, type: 'line', source: src, filter: ['in', ['geometry-type'], ['literal', ['Polygon', 'LineString']]], layout: { visibility: vis }, paint: { 'line-color': o.color, 'line-width': 2, 'line-dasharray': [4, 2] } }, before);
    map.addLayer({ id: p, type: 'circle', source: src, filter: ['==', ['geometry-type'], 'Point'], layout: { visibility: vis }, paint: { 'circle-radius': 4, 'circle-color': o.color, 'circle-stroke-color': '#05080c', 'circle-stroke-width': 1 } }, before);
  }
}
async function importOverlay(file) {
  if (!S.incId) { openIncModal(true); return; }
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const unzip = file.name.toLowerCase().endsWith('.kmz') ? (await import('../vendor/fflate.js')).unzipSync : null;
    const { name, fc, count } = overlayFromFile(file.name, bytes, unzip);
    const rec = { id: store.uuid(), incidentId: S.incId, exercise: !!S.inc?.exercise, name, fc, count, on: true, color: OV_COLORS[S.overlays.length % OV_COLORS.length], at: new Date().toISOString() };
    await ovTx('readwrite', st => st.put(rec));
    S.overlays.push(rec); installOverlays(); renderAreas();
    const b = fcBounds(fc); if (b) map.fitBounds(b, { padding: 50, maxZoom: 16 });
    toast(`Overlay "${esc(name)}" added: ${count} shape${count === 1 ? '' : 's'}.`);
  } catch (e) { toast(`Could not add that overlay: ${esc(e.message)}`, true, 8000); }
}
async function patchOverlay(id, patch) {
  const o = S.overlays.find(x => x.id === id); if (!o) return;
  Object.assign(o, patch);
  try { await ovTx('readwrite', st => st.put(o)); } catch (e) { toast(esc(e.message), true); }
  if ('on' in patch) for (const l of ovLayerIds(o)) if (map.getLayer(l)) map.setLayoutProperty(l, 'visibility', o.on ? 'visible' : 'none');
}
async function removeOverlay(id) {
  const o = S.overlays.find(x => x.id === id); if (!o || !confirm(`Remove the overlay "${o.name}" from this device?`)) return;
  try { await ovTx('readwrite', st => st.delete(id)); } catch (e) { toast(esc(e.message), true); return; }
  S.overlays = S.overlays.filter(x => x.id !== id); installOverlays(); renderAreas();
}
function overlayHTML() {
  return `<div class="tsec2"><div class="ahead"><h3>Map overlays</h3><label class="filebtn">Import KML, KMZ or GeoJSON<input type="file" id="ovFile" accept=".kml,.kmz,.geojson,.json" hidden></label></div>
    <p class="hint">Add a state or vendor damage footprint or a drone flight boundary as a layer. It stays on this device with this incident, is not in Backup, and nothing is fetched from the internet. KML and KMZ read polygons and closed outlines.</p>
    ${S.overlays.map(o => `<div class="ovrow" style="--ac:${esc(o.color)}"><label class="chk"><input type="checkbox" data-ovon="${o.id}" ${o.on === false ? '' : 'checked'}> <b>${esc(o.name)}</b></label>
      <span class="muted">${o.count} shape${o.count === 1 ? '' : 's'}${o.exercise ? ' · <span class="pill ex">EX</span>' : ''}</span>
      <span class="nb"><button class="small" type="button" data-ovzoom="${o.id}">Zoom</button><button class="small" type="button" data-ovdel="${o.id}">Remove</button></span></div>`).join('') || '<div class="emptyhint">No overlays.</div>'}
  </div>`;
}

// ── FEMA IA summary ──────────────────────────────────────────────────────
function iaFactors() { return cleanFactors(store.settings().iaFactors || DEFAULT_FACTORS); }
function iaRoll() { return iaRollup(S.reports, { factors: iaFactors(), areas: S.tAreas, exercise: !!S.inc?.exercise }); }
const LV4 = ['affected', 'minor', 'major', 'destroyed', 'inaccessible'];
function iaLevelTable(roll) {
  const V = roll.validated, P = roll.pending;
  const row = (k) => `<tr><td>${LEVEL_LABEL[k]}</td><td><b>${V.byLevel[k] || ''}</b></td><td>${V.uninsuredPrimary[k] || ''}</td><td>${V.lossBy[k] ? money(V.lossBy[k]) : ''}</td><td class="pend">${P.byLevel[k] || ''}</td></tr>`;
  return `<table class="roll ia"><thead><tr><th>Level</th><th>Validated</th><th><abbr title="Uninsured primary residences, validated">Unins. prim.</abbr></th><th>Est. loss</th><th class="pend"><abbr title="Not yet validated">Not yet</abbr></th></tr></thead>
    <tbody>${[...LV4, ''].map(row).join('')}<tr class="tot"><td>Total</td><td>${V.n}</td><td>${V.uninsuredPrimaryN}</td><td>${money(V.loss)}</td><td class="pend">${P.n}</td></tr></tbody></table>`;
}
function iaDetailTable(roll) {
  const V = roll.validated, P = roll.pending;
  const rows = [['Owner', 'tenure', 'own'], ['Renter', 'tenure', 'rent'], ['Owner or renter not known', 'tenure', 'unknown'], ['Primary residence', 'primary', 'primary'], ['Second home', 'primary', 'secondary'],
    ['Primary not known', 'primary', 'unknown'], ['Insured', 'insured', 'yes'], ['Uninsured', 'insured', 'no'], ['Insurance unsure', 'insured', 'unsure'], ['Insurance not known', 'insured', 'unknown'],
    ...Object.entries(WATER_LABEL).map(([k, l]) => [`Water inside: ${l}`, 'water', k])];
  return `<table class="roll ia"><thead><tr><th>Homes</th><th>Validated</th><th class="pend">Not yet validated</th></tr></thead>
    <tbody>${rows.map(([l, g, k]) => `<tr><td>${l}</td><td>${V[g][k] || ''}</td><td class="pend">${P[g][k] || ''}</td></tr>`).join('')}</tbody></table>`;
}
function iaGroupTable(list, label) {
  const row = (x) => `<tr><td>${esc(x.name)}${x.team ? `<br><small>${esc(x.team)}</small>` : ''}</td>${['affected', 'minor', 'major', 'destroyed', 'inaccessible'].map(k => `<td>${x.validated.byLevel[k] || ''}</td>`).join('')}<td><b>${x.validated.n}</b></td><td>${x.validated.uninsuredPrimaryN || ''}</td><td>${x.validated.loss ? money(x.validated.loss) : ''}</td><td class="pend">${x.pending.n || ''}</td></tr>`;
  return `<table class="roll ia"><thead><tr><th>${label}</th><th><abbr title="Affected">Aff</abbr></th><th><abbr title="Minor">Min</abbr></th><th><abbr title="Major">Maj</abbr></th><th><abbr title="Destroyed">Dest</abbr></th><th><abbr title="Inaccessible">Inacc</abbr></th><th>Validated</th><th><abbr title="Uninsured primary residences">Unins. prim.</abbr></th><th>Est. loss</th><th class="pend">Not yet</th></tr></thead><tbody>${list.map(row).join('')}</tbody></table>`;
}
const IA_NOTE = 'Homes only: residential, mobile home and multifamily structures, and home reports with no structure picked. Duplicate and false reports are left out. Declaration totals count only reports a reviewer validated. Estimated loss is the structure value times the factor for its level, for reports with a structure value.';
function renderIA() {
  const el = $('#tab-ia'); if (!el) return;
  const nRet = S.reports.filter(r => counts(r) && isAssessment(r) && reviewState(r) === 'returned').length;
  $('#nReturned').textContent = nRet || ''; $('#nReturned').classList.toggle('zero', !nRet);
  if (!S.incId) { el.innerHTML = '<div class="emptyhint">Start an incident to see the IA summary.</div>'; return; }
  if (el.contains(document.activeElement) && document.activeElement.matches('input')) return;   // do not redraw while typing
  const roll = iaRoll(), F = roll.factors;
  const assess = S.reports.filter(r => counts(r) && isAssessment(r));
  const n = Object.fromEntries(REVIEW.map(x => [x.id, assess.filter(r => reviewState(r) === x.id).length]));
  el.innerHTML = `${S.inc?.exercise ? '<p class="hint"><span class="pill ex">EX</span> Exercise data. These numbers belong to the exercise, not a real event.</p>' : ''}
    <div class="ahead"><h3>FEMA IA summary</h3><span class="nb" style="display:flex;gap:6px"><button class="small" type="button" data-iacsv>CSV</button><button class="small" type="button" data-iaprint>Print</button></span></div>
    <label class="iawho">Reviewer <input id="iaWho" value="${esc(who())}" placeholder="Your name" autocomplete="off"><span class="hint">typed, not verified</span></label>
    <div class="kchips rvchips">${REVIEW.map(x => `<button type="button" class="kchip ${x.id === 'returned' && n[x.id] ? 'red' : ''}" data-rvfilter="${x.id}"><b>${n[x.id]}</b><span>${x.id === 'complete' ? 'complete, to review' : x.label.toLowerCase()}</span></button>`).join('')}</div>
    <p class="hint">Tap a count to list those reports in the Log.</p>
    <div class="tsec2"><h3>Declaration totals (validated) by damage level</h3><div class="rollwrap">${iaLevelTable(roll)}</div></div>
    <div class="tsec2"><h3>Who lives there</h3><div class="rollwrap">${iaDetailTable(roll)}</div></div>
    ${roll.areas.length ? `<div class="tsec2"><h3>By assessment area</h3><div class="rollwrap">${iaGroupTable(roll.areas, 'Area')}</div></div>` : ''}
    ${roll.cities.length ? `<div class="tsec2"><h3>By city</h3><div class="rollwrap">${iaGroupTable(roll.cities, 'City')}</div></div>` : ''}
    <p class="hint">${IA_NOTE} ${roll.validated.noValue + roll.pending.noValue ? `${roll.validated.noValue + roll.pending.noValue} report${roll.validated.noValue + roll.pending.noValue === 1 ? '' : 's'} had no structure value, so no loss estimate.` : ''}${roll.excluded.notHome ? ` ${roll.excluded.notHome} non-home structure${roll.excluded.notHome === 1 ? '' : 's'} left out.` : ''}</p>
    <div class="tsec2"><h3>Loss factors</h3>
      <p class="hint">${esc(FACTOR_NOTE)}</p>
      <div class="factors">${LV4.map(k => `<label>${LEVEL_LABEL[k]} (%)<input type="number" min="0" max="100" step="1" inputmode="numeric" data-factor="${k}" value="${Math.round(F[k] * 100)}"></label>`).join('')}</div>
      <div class="nb" style="display:flex;gap:6px;margin-top:6px"><button class="small primary" type="button" data-fsave>Save factors</button><button class="small" type="button" data-freset>Reset to defaults</button></div>
      <p class="hint">Inaccessible is 0% by default because the damage is unknown.</p></div>`;
}
function iaFile() {
  download(`${fileBase()}_IA_summary.csv`, iaCSV(iaRoll(), { title: `${S.inc?.name || 'Incident'} FEMA IA summary, ${new Date().toLocaleString('en-US')}`, exercise: !!S.inc?.exercise }), 'text/csv');
}
function printIA() {
  const w = window.open('', '_blank');
  if (!w) { toast('Allow pop-ups for this site to print the summary.', true); return; }
  const roll = iaRoll();
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(incTitle())} IA summary</title><style>
    body{font:12px/1.45 Arial,sans-serif;color:#111;margin:20px}h1{font-size:18px;margin:0 0 4px}h2{font-size:14px;margin:16px 0 4px}table{border-collapse:collapse;width:100%;margin:6px 0}
    th,td{border-bottom:1px solid #ccc;padding:4px 6px;text-align:right}th:first-child,td:first-child{text-align:left}tr.tot td{font-weight:bold;border-top:2px solid #666}abbr{text-decoration:none}
    small{color:#555}.pend{color:#666}.ex{background:#ffd60a;font-weight:bold;text-align:center;padding:4px;margin-bottom:8px}.np{margin:10px 0}@media print{.np{display:none}}</style></head><body>
    ${S.inc?.exercise ? '<div class="ex">EXERCISE · NOT A REAL EVENT</div>' : ''}
    <h1>${esc(S.inc?.name || 'Incident')} · FEMA IA preliminary damage summary</h1>
    <div style="color:#555">${esc([S.inc?.county && `${S.inc.county} County`, S.inc?.state].filter(Boolean).join(' '))} · prepared ${fmtT(Date.now(), true)}</div>
    <div class="np"><button onclick="print()">Print / save PDF</button></div>
    <h2>Declaration totals (validated) by damage level</h2>${iaLevelTable(roll)}
    <h2>Who lives there</h2>${iaDetailTable(roll)}
    ${roll.areas.length ? `<h2>By assessment area</h2>${iaGroupTable(roll.areas, 'Area')}` : ''}
    ${roll.cities.length ? `<h2>By city</h2>${iaGroupTable(roll.cities, 'City')}` : ''}
    <p style="color:#555">${esc(IA_NOTE)}</p>
    <p style="color:#555">Loss factors: ${LV4.map(k => `${LEVEL_LABEL[k]} ${Math.round(roll.factors[k] * 100)}%`).join(', ')}. ${esc(FACTOR_NOTE)}</p>
    <p style="color:#555">Working count from field assessments on this device. Official numbers go to the state through its own damage reporting system.</p></body></html>`);
  w.document.close();
}
function wireIA() {
  $('#tab-ia').addEventListener('click', (e) => {
    const t = e.target.closest('button'); if (!t) return; const d = t.dataset;
    if (d.iacsv != null) iaFile();
    else if (d.iaprint != null) printIA();
    else if (d.rvfilter) { $('#fReview').value = d.rvfilter; $('#fText').value = ''; $('#fGroup').value = ''; $('#fSource').value = ''; $('#fStatus').value = ''; renderLog(); setTab('log'); if (matchMedia('(max-width: 900px)').matches) setMob('log'); }
    else if (d.fsave != null) {
      const f = {}; for (const i of $$('[data-factor]', $('#tab-ia'))) { const v = i.value.trim(); f[i.dataset.factor] = v === '' ? DEFAULT_FACTORS[i.dataset.factor] : +v / 100; }
      store.saveSettings({ iaFactors: cleanFactors(f) }); document.activeElement?.blur(); renderIA(); toast('Loss factors saved on this device.');
    } else if (d.freset != null) { store.saveSettings({ iaFactors: { ...DEFAULT_FACTORS } }); document.activeElement?.blur(); renderIA(); toast('Loss factors reset to the defaults.'); }
  });
  $('#tab-ia').addEventListener('change', (e) => {
    if (e.target.id === 'iaWho') { const v = e.target.value.trim(); $('#enteredBy').value = v; store.saveSettings({ operator: v }); }
  });
  $('#tab-ia').addEventListener('focusout', (e) => { if (e.target.id === 'iaWho') setTimeout(renderIA, 0); });
}
function wireAreasExtra() {
  $('#tab-areas').addEventListener('change', (e) => {
    const t = e.target;
    if (t.id === 'ovFile') { const f = t.files[0]; t.value = ''; if (f) importOverlay(f); }
    else if (t.dataset.ovon) patchOverlay(t.dataset.ovon, { on: t.checked });
    else if (t.dataset.tuse) {
      const u = $$('[data-tuse]', $('#tab-areas')).filter(x => x.checked).map(x => x.dataset.tuse);
      store.saveSettings({ fieldAssignUses: u.length ? u : DEFAULT_ASSIGN_USES }); renderAreas();
    }
  });
  $('#tab-areas').addEventListener('click', (e) => {
    const t = e.target.closest('button'); if (!t) return; const d = t.dataset;
    if (d.ovzoom) { const o = S.overlays.find(x => x.id === d.ovzoom); const b = o && fcBounds(o.fc); if (b) { map.fitBounds(b, { padding: 50, maxZoom: 16 }); if (matchMedia('(max-width: 900px)').matches) setMob('map'); } }
    else if (d.ovdel) removeOverlay(d.ovdel);
    else if (d.topen) { S.todoOpen.has(d.topen) ? S.todoOpen.delete(d.topen) : S.todoOpen.add(d.topen); renderAreas(); }
    else if (d.tcsv != null) todoFile();
    else if (d.tprint != null) printTodo();
    else if (d.tgo) { const s = SI.byId.get(d.tgo); if (s) { map.flyTo({ center: [s.lon, s.lat], zoom: 17 }); if (matchMedia('(max-width: 900px)').matches) setMob('map'); } }
  });
}

// ── connection and offline copy ──────────────────────────────────────────
function netPill() {
  const on = navigator.onLine, el = $('#netPill');
  el.textContent = on ? 'Online' : 'Offline'; el.className = `netpill ${on ? 'on' : 'off'}`;
  el.title = on ? 'Connected' : 'No connection: reports and photos still save on this device';
}
async function setupOffline() {
  const note = $('#offNote');
  if (S.offlineOff) { note.innerHTML = 'Offline copy is off. <a href="#" data-offon>Turn it on</a>.'; return; }
  const st = await enableOffline();
  if (st === 'on') note.innerHTML = `${esc(OFFLINE_NOTE)} <a href="#" data-offoff>Turn off the offline copy</a>.`;
  else note.textContent = st === 'unsupported' ? 'This browser cannot keep an offline copy of this page.' : `Offline copy not set up: ${st}`;
}
function wireExtras() {
  for (const id of ['#photoCam', '#photoPick']) $(id).addEventListener('change', (e) => { const f = [...e.target.files]; e.target.value = ''; if (f.length) addFormPhotos(f); });
  $('#formThumbs').addEventListener('click', async (e) => {
    const rm = e.target.closest('[data-rm]'), th = e.target.closest('.thumb'); if (!th) return;
    if (th.dataset.pend != null) {
      const i = +th.dataset.pend;
      if (rm) { URL.revokeObjectURL(S.pending[i].url); S.pending.splice(i, 1); renderFormThumbs(); }
      else openViewer({ ...S.pending[i], reportId: S.editing, at: new Date().toISOString(), size: S.pending[i].blob.size, pending: true });
      return;
    }
    const p = S.formPhotos.find(x => x.id === th.dataset.fphoto); if (!p) return;
    if (rm) { if (!confirm('Remove this photo from the report?')) return; await deletePhoto(p.id); S.formPhotos = S.formPhotos.filter(x => x !== p); renderFormThumbs(); refreshPhotoCounts(); }
    else openViewer(p);
  });
  $('#photoClose').addEventListener('click', () => $('#photoModal').classList.add('hidden'));
  $('#photoModal').addEventListener('click', (e) => { if (e.target.id === 'photoModal') $('#photoModal').classList.add('hidden'); });
  $('#photoDl').addEventListener('click', () => { const p = S.viewer; if (!p) return; const r = S.reports.find(x => x.id === p.reportId); download(photoName(r, 0, 1).replace('.jpg', `_${(p.id || 'new').slice(0, 6)}.jpg`), p.blob, 'image/jpeg'); });
  $('#photoDel').addEventListener('click', async () => {
    const p = S.viewer; if (!p) return;
    if (p.pending) { const i = S.pending.findIndex(x => x.blob === p.blob); if (i >= 0) { URL.revokeObjectURL(S.pending[i].url); S.pending.splice(i, 1); renderFormThumbs(); } }
    else { if (!confirm('Remove this photo?')) return; await deletePhoto(p.id); S.formPhotos = S.formPhotos.filter(x => x.id !== p.id); renderFormThumbs(); await refreshPhotoCounts(); if (S.popup?.isOpen() && S.popupId === p.reportId) openPopup(p.reportId); }
    $('#photoModal').classList.add('hidden');
  });
  $('#drawDone').addEventListener('click', finishDraw);
  $('#drawCancel').addEventListener('click', cancelDraw);
  $('#drawUndo').addEventListener('click', () => { S.drawing?.pop(); drawUpdate(); });
  document.addEventListener('keydown', (e) => { if (!S.drawing) return; if (e.key === 'Escape') cancelDraw(); if (e.key === 'Enter') finishDraw(); });
  $('#lyTeam').addEventListener('change', applyLayerToggles);
  $('#tab-areas').addEventListener('click', (e) => {
    const t = e.target.closest('button'); if (!t) return; const d = t.dataset;
    if (d.adraw != null) startDraw();
    else if (d.acolor) { S.areaForm = { ...S.areaForm, name: $('#a_name').value, team: $('#a_team').value, color: d.acolor }; renderAreas(); }
    else if (d.asave != null) saveAreaForm();
    else if (d.acancel != null) { S.areaForm = null; renderAreas(); }
    else if (d.aredraw) { S.areaForm = null; startDraw(d.aredraw); }
    else if (d.aedit) { const a = S.tAreas.find(x => x.id === d.aedit); S.areaForm = { id: a.id, name: a.name, team: a.team, color: a.color || AREA_COLORS[0] }; renderAreas(); setTimeout(() => $('#a_name')?.focus(), 30); }
    else if (d.adel) { const a = S.tAreas.find(x => x.id === d.adel); if (a && confirm(`Remove area ${a.name}? Reports stay; they just stop counting toward it.`)) { store.remove('fieldareas', a.id); S.tAreas = loadAreas(); refreshTeamMap(); renderAreas(); } }
    else if (d.azoom) { const a = S.tAreas.find(x => x.id === d.azoom); if (!a) return; const b = new maplibregl.LngLatBounds(); a.ring.forEach(p => b.extend(p)); map.fitBounds(b, { padding: 60, maxZoom: 16 }); if (matchMedia('(max-width: 900px)').matches) setMob('map'); }
    else if (d.rcsv != null) rollupFile();
    else if (d.rprint != null) printRollup();
  });
  addEventListener('online', netPill); addEventListener('offline', netPill); netPill();
  $('#offNote').addEventListener('click', async (e) => {
    if (e.target.closest('[data-offoff]')) { e.preventDefault(); S.offlineOff = true; try { localStorage.setItem('emt:fieldOffline', 'off'); } catch { /* none */ } await disableOffline(); setupOffline(); toast('Offline copy turned off and its saved files deleted. Your reports are not affected.'); }
    if (e.target.closest('[data-offon]')) { e.preventDefault(); S.offlineOff = false; try { localStorage.removeItem('emt:fieldOffline'); } catch { /* none */ } setupOffline(); toast('Offline copy turned on.'); }
  });
  try { S.offlineOff = localStorage.getItem('emt:fieldOffline') === 'off'; } catch { S.offlineOff = false; }
  addEventListener('load', () => setTimeout(setupOffline, 1500));
  renderFormThumbs();
}

// ── exports ──────────────────────────────────────────────────────────────
const incTitle = () => `${S.inc?.exercise ? 'EXERCISE · ' : ''}${S.inc?.name || 'Incident'}`;
function summaryText() {
  const s = summary(S.reports), L = needsList();
  const lines = [`${incTitle()}${S.inc?.county ? `, ${S.inc.county} County${S.inc.state ? ` ${S.inc.state}` : ''}` : ''}`,
    `As of ${fmtT(Date.now(), true)}: ${s.n} field reports (${s.confirmed} confirmed).`];
  if (s.trapped || s.injured || s.fatalities) lines.push(`People reported: ${s.trapped} trapped, ${s.injured} injured, ${s.fatalities} dead (not yet reconciled).`);
  if (s.structures) lines.push(`Structures: ${DAMAGE.filter(d => d.id && s.dmg[d.id]).map(d => `${s.dmg[d.id]} ${d.label.toLowerCase()}`).join(', ')}.`);
  for (const a of damageAreas(S.reports.filter(r => r.lat != null))) {
    const t = a.track;
    lines.push(`Damage area ${a.name}: ${a.n} reports${t ? `, estimated path ${dist(t.length)} long${t.dirKnown ? ` moving ${t.from} to ${t.to}` : ''} (not surveyed)` : ''}.`);
  }
  if (L.length) lines.push(`Open needs (${L.length}): ${L.slice(0, 6).map(r => `#${r.seq} ${typeOf(r.type).label}${r.location ? ` at ${r.location}` : ''}`).join('; ')}${L.length > 6 ? '; more in log' : ''}.`);
  if (S.inc?.exercise) lines.push('THIS IS AN EXERCISE.');
  return lines.join('\n');
}
function ics213(reports) {
  const single = reports?.length === 1 ? reports[0] : null;
  const subject = single ? `#${single.seq} ${typeOf(single.type).label}${single.location ? `, ${single.location}` : ''}` : `${S.inc?.name || 'Incident'} field report summary`;
  const msg = single ? [`${typeOf(single.type).label} observed ${fmtT(tOf(single), true)}.`, single.location && `Location: ${single.location}.`,
    `Coordinates: ${single.lat?.toFixed(5)}, ${single.lon?.toFixed(5)} (USNG ${usng(single)}).`, magText(single), single.damage && `Damage: ${single.damage}.`, people(single),
    single.narrative, `Source: ${SOURCE[single.source]?.label || single.source}${single.sourceDetail ? ` ${single.sourceDetail}` : ''}. Status: ${single.status}.`, single.exercise && 'THIS IS AN EXERCISE.']
    .filter(Boolean).join('\n') : summaryText();
  const now = new Date(), from = $('#enteredBy').value.trim();
  const w = window.open('', '_blank');
  if (!w) { toast('Allow pop-ups for this site to open the ICS-213.', true); return; }
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>ICS 213 ${esc(subject)}</title><style>
    body{font:13px/1.4 Arial,sans-serif;margin:24px;color:#000}h1{font-size:16px;margin:0 0 8px}table{width:100%;border-collapse:collapse}td{border:1px solid #000;padding:6px;vertical-align:top}
    .l{font-size:10px;font-weight:bold;display:block}[contenteditable]{min-height:1.2em;outline:1px dashed #bbb}.msg{white-space:pre-wrap;min-height:220px}.ex{background:#ffd60a;font-weight:bold;text-align:center;padding:4px}
    .np{margin-top:12px}@media print{.np{display:none}[contenteditable]{outline:0}}</style></head><body>
    ${S.inc?.exercise ? '<div class="ex">EXERCISE · EXERCISE · EXERCISE</div>' : ''}
    <h1>GENERAL MESSAGE (ICS 213)</h1><table>
    <tr><td colspan="2"><span class="l">1. Incident Name (Optional)</span><div contenteditable>${esc(S.inc?.name || '')}</div></td></tr>
    <tr><td><span class="l">2. To (Name and Position)</span><div contenteditable></div></td><td><span class="l">3. From (Name and Position)</span><div contenteditable>${esc(from)}</div></td></tr>
    <tr><td><span class="l">4. Subject</span><div contenteditable>${esc(subject)}</div></td><td><span class="l">5. Date / 6. Time</span><div contenteditable>${now.toLocaleDateString()} ${pad2(now.getHours())}${pad2(now.getMinutes())}</div></td></tr>
    <tr><td colspan="2"><span class="l">7. Message</span><div class="msg" contenteditable>${esc(msg)}</div></td></tr>
    <tr><td colspan="2"><span class="l">8. Approved by: Name / Signature / Position/Title</span><div contenteditable></div></td></tr>
    <tr><td colspan="2"><span class="l">9. Reply</span><div class="msg" style="min-height:90px" contenteditable></div></td></tr>
    <tr><td colspan="2"><span class="l">10. Replied by: Name / Position/Title / Signature / Date/Time</span><div contenteditable></div></td></tr></table>
    <div class="np"><button onclick="print()">Print / save PDF</button> Fields are editable before printing. Form layout follows FEMA ICS 213.</div></body></html>`);
  w.document.close();
}
function sitrep() {
  // Open the window inside the click (pop-up blockers allow that), fill it once the map has framed the reports.
  const w = window.open('', '_blank');
  if (!w) { toast('Allow pop-ups for this site to open the summary.', true); return; }
  w.document.write('<p style="font:14px Arial">Preparing summary…</p>');
  fitReports(true);
  let done = false;
  const go = () => { if (!done) { done = true; writeSitrep(w); } };
  map.once('idle', go); setTimeout(go, 2500);
}
function writeSitrep(w) {
  const img = map.getCanvas().toDataURL('image/png');
  const L = needsList();
  const rows = [...S.reports].sort((a, b) => tOf(a) - tOf(b));
  w.document.open();
  const css = [...document.styleSheets].map(ss => { try { return [...ss.cssRules].map(r => r.cssText).join('\n'); } catch { return ''; } }).join('\n');
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(incTitle())} situation summary</title><style>${css}
    html{background:#fff;height:auto}body{background:#fff;color:#111;font:12px/1.45 Arial,sans-serif;margin:20px;height:auto;overflow:auto}:root{--muted:#555;--faint:#777;--text:#111;--line:#ccc;--line-hi:#999;--card:#f6f7f9}
    h1{font-size:18px;margin:0}h2{font-size:14px;margin:18px 0 6px}.kchip{background:#f6f7f9}.kchip.red b{color:#c00}.area{background:#fafafa}.area p{color:#222}
    table.rt{width:100%;border-collapse:collapse;font-size:11px}table.rt td,table.rt th{border-bottom:1px solid #ddd;padding:3px 4px;text-align:left;vertical-align:top}
    .ex{background:#ffd60a;font-weight:bold;text-align:center;padding:4px;margin-bottom:8px}.np{margin:10px 0}@media print{.np{display:none}}
    .chart text{fill:#333}.wrap{display:grid;grid-template-columns:1fr 360px;gap:16px}img{width:100%;max-height:560px;object-fit:contain;background:#0a0f15;border:1px solid #ccc}@media(max-width:800px){.wrap{grid-template-columns:1fr}}</style></head><body>
    ${S.inc?.exercise ? '<div class="ex">EXERCISE · NOT A REAL EVENT</div>' : ''}
    <h1>${esc(S.inc?.name || 'Incident')} · Field reports situation summary</h1>
    <div style="color:#555">${esc([S.inc?.type, S.inc?.county && `${S.inc.county} County`, S.inc?.state].filter(Boolean).join(' · '))} · prepared ${fmtT(Date.now(), true)}${$('#enteredBy').value ? ` by ${esc($('#enteredBy').value)}` : ''}</div>
    <div class="np"><button onclick="print()">Print / save PDF</button></div>
    <div class="wrap"><div><img src="${img}" alt="Map of field reports"><p style="color:#555">Map as shown on screen when the summary was made.</p></div><div>${trendsHTML(S.reports, true)}</div></div>
    <h2>Open needs (${L.length})</h2>${L.length ? `<table class="rt"><tr><th>#</th><th>Time</th><th>Type</th><th>Location</th><th>Details</th></tr>${L.map(r => `<tr><td>${r.seq}</td><td>${fmtT(tOf(r))}</td><td>${esc(typeOf(r.type).label)}</td><td>${esc(r.location || '')}<br>${usng(r)}</td><td>${esc([people(r), r.narrative].filter(Boolean).join(' · '))}</td></tr>`).join('')}</table>` : '<p>None.</p>'}
    <h2>All reports (${rows.length})</h2><table class="rt"><tr><th>#</th><th>Observed</th><th>Type</th><th>Location</th><th>Source</th><th>Status</th><th>Details</th></tr>
    ${rows.map(r => `<tr><td>${r.seq}</td><td>${fmtT(tOf(r), true)}</td><td>${esc(typeOf(r.type).label)}</td><td>${esc(r.location || '')}<br>${usng(r)}</td><td>${esc(SOURCE[r.source]?.label || '')}${r.sourceDetail ? ` ${esc(r.sourceDetail)}` : ''}</td><td>${r.status}</td><td>${esc([magText(r), r.damage, people(r), r.narrative].filter(Boolean).join(' · '))}</td></tr>`).join('')}</table>
    <p style="color:#777;margin-top:16px">Compiled from unverified and confirmed field reports. Damage areas and tracks are drawn through report locations and are not a survey. Stored on one device; not shared.</p></body></html>`);
  w.document.close();
}
function doExport(kind) {
  const all = [...S.reports].sort((a, b) => (a.seq || 0) - (b.seq || 0));
  const b = fileBase();
  if (kind === 'csv') download(`${b}_reports.csv`, reportsCSV(all, (la, lo) => toUSNG(la, lo, 5)), 'text/csv');
  else if (kind === 'geojson') download(`${b}_reports.geojson`, JSON.stringify(reportsGeoJSON(all, damageAreas(all)), null, 1), 'application/geo+json');
  else if (kind === 'kml') download(`${b}_reports.kml`, reportsKML(all, incTitle()), 'application/vnd.google-earth.kml+xml');
  else if (kind === 'lsr') download(`${b}_LSR.txt`, lsrText(all, { county: S.inc?.county, state: S.inc?.state, office: S.inc?.office }), 'text/plain');
  else if (kind === 'png') { map.once('render', () => map.getCanvas().toBlob(bl => download(`${b}_map.png`, bl, 'image/png'))); map.triggerRepaint(); }
  else if (kind === 'backup') download(`em-toolkit-backup_${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(store.backup()), 'application/json');
  else if (kind === 'ics213') ics213();
  else if (kind === 'sitrep') sitrep();
}

// ── import ───────────────────────────────────────────────────────────────
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function importFile(file) {
  const out = $('#impOut');
  const text = await file.text();
  if (!S.incId) { out.textContent = 'Start an incident first.'; return; }
  let rows = [];
  try {
    if (/^\s*[{[]/.test(text)) {
      const j = JSON.parse(text);
      if (j.app === 'em-toolkit') { const c = store.restore(j); out.innerHTML = `Backup merged: ${Object.entries(c).map(([k, v]) => `${v} ${k}`).join(', ') || 'nothing new'}.`; renderIncSel(); loadReports(true); return; }
      const feats = j.type === 'FeatureCollection' ? j.features : j.type === 'Feature' ? [j] : [];
      rows = feats.filter(f => f.geometry?.type === 'Point').map(f => {
        const p = f.properties || {};
        return { type: TYPE[p.type] ? p.type : guessType(`${p.type || ''} ${p.typeLabel || ''} ${p.name || ''} ${p.description || ''}`), lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0],
          location: p.location || p.address || p.name || '', narrative: p.narrative || p.description || p.notes || '', observedAt: p.observedAt || p.time || null, source: SOURCE[p.source] ? p.source : '911',
          sourceDetail: p.sourceDetail || '', magnitude: p.magnitude ?? null, damage: p.damage || '', status: STATUS.some(s => s.id === p.status) ? p.status : 'unverified' };
      });
    } else rows = parseReportsCSV(text);
  } catch (e) { out.textContent = `Could not read that file: ${e.message}`; return; }
  if (!rows.length) { out.textContent = 'No reports found in that file.'; return; }
  const need = rows.filter(r => r.lat == null && r.location);
  let looked = 0, failed = 0;
  for (const r of need.slice(0, 60)) {
    out.textContent = `Looking up addresses: ${++looked} of ${Math.min(60, need.length)}…`;
    try {
      const q = S.inc?.county && !/,/.test(r.location) ? `${r.location}, ${S.inc.county} County ${S.inc.state || ''}` : r.location;
      const g = await geocode(q); if (g[0]) { r.lat = g[0].lat; r.lon = g[0].lon; r.locMethod = 'address'; } else failed++;
    } catch { failed++; }
    await sleep(1100);
  }
  const ok = rows.filter(r => r.lat != null);
  const inc = store.get('incidents', S.incId);
  let seq = Math.max(inc?.nextSeq || 1, S.reports.reduce((m, r) => Math.max(m, r.seq || 0), 0) + 1);
  const now = new Date().toISOString(), by = $('#enteredBy').value.trim();
  store.putMany('reports', ok.map(r => ({ incidentId: S.incId, seq: seq++, receivedAt: now, status: 'unverified', needsResponse: !!typeOf(r.type).life, resolved: false,
    injured: 0, trapped: 0, fatalities: 0, magKind: 'estimated', enteredBy: by ? `${by} (import)` : 'Import', exercise: !!S.inc?.exercise, ...r, observedAt: r.observedAt || now, locMethod: r.locMethod || 'coords' })));
  store.put('incidents', { id: S.incId, nextSeq: seq });
  const skipped = rows.length - ok.length;
  out.innerHTML = `Imported <b>${ok.length}</b> report${ok.length === 1 ? '' : 's'}.${skipped ? ` ${skipped} skipped (no coordinates${need.length > 60 ? '; only the first 60 addresses are looked up' : ''}${failed ? `; ${failed} addresses not found` : ''}).` : ''} Types were guessed from the text: check them in the log.`;
  loadReports(true);
}

// ── layout (phone tabs, side tabs) ───────────────────────────────────────
function setTab(t) {
  $$('.ftabs [data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
  for (const p of ['log', 'trends', 'needs', 'areas', 'ia']) $(`#tab-${p}`).classList.toggle('hidden', p !== t);
}
function setMob(m) {
  document.body.classList.remove('mob-entry', 'mob-map', 'mob-log', 'mob-trends', 'mob-areas', 'mob-ia');
  document.body.classList.add(`mob-${m}`);
  $$('.mobtabs [data-mob]').forEach(b => b.classList.toggle('on', b.dataset.mob === m));
  if (m === 'log') setTab('log'); if (m === 'trends') setTab('trends'); if (m === 'areas') setTab('areas'); if (m === 'ia') setTab('ia');
  if (m === 'map') setTimeout(() => map.resize(), 30);
}

// ── wire up ──────────────────────────────────────────────────────────────
function wire() {
  $('#repForm').addEventListener('submit', save);
  $('#repForm').addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') save(e); });
  $('#locQ').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); findLocation(); } });
  $('#btnFind').addEventListener('click', findLocation);
  $('#btnPick').addEventListener('click', () => setPicking(!S.picking));
  $('#btnGPS').addEventListener('click', () => {
    if (!navigator.geolocation) { toast('This device does not share its location.', true); return; }
    navigator.geolocation.getCurrentPosition((p) => { setLoc(p.coords.latitude, p.coords.longitude, null, 'gps'); map.flyTo({ center: [p.coords.longitude, p.coords.latitude], zoom: 15 }); toast(`Location from device, accurate to about ${dist(p.coords.accuracy)}.`); },
      (err) => toast(`Location not available: ${esc(err.message)}`, true), { enableHighAccuracy: true, timeout: 15000 });
  });
  $$('[data-ago]').forEach(b => b.addEventListener('click', () => { $('#observedAt').value = localInput(Date.now() - +b.dataset.ago * 60000); checkDup(); }));
  $('#source').addEventListener('change', syncSource);
  $('#needs').addEventListener('change', () => { S.needsTouched = true; });
  for (const id of ['#trapped', '#injured']) $(id).addEventListener('input', () => { if (!S.needsTouched && +$(id).value > 0) $('#needs').checked = true; });
  $('#status').addEventListener('change', checkDup);
  $('#observedAt').addEventListener('change', checkDup);
  $('#btnClear').addEventListener('click', () => { if (S.editing) cancelEdit(); else resetForm(); });
  $('#btnCancelEdit').addEventListener('click', cancelEdit);
  $('#dupBox').addEventListener('click', (e) => {
    const s = e.target.closest('[data-show]')?.dataset.show, d = e.target.closest('[data-dupof]')?.dataset.dupof;
    if (s) selectReport(s);
    if (d) { S.dupOf = d; save(); }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { if (S.picking) setPicking(false); $('#exportMenu').classList.add('hidden'); } });

  $('#incSel').addEventListener('change', (e) => selectIncident(e.target.value));
  $('#btnNewInc').addEventListener('click', () => openIncModal(true));
  $('#btnEditInc').addEventListener('click', () => S.inc ? openIncModal(false) : openIncModal(true));
  $('#inc_save').addEventListener('click', saveIncident);
  $('#inc_cancel').addEventListener('click', () => $('#incModal').classList.add('hidden'));
  document.addEventListener('click', (e) => { if (e.target.closest('[data-startinc]')) openIncModal(true); });
  $('#inc_del').addEventListener('click', deleteIncident);

  $('#btnImport').addEventListener('click', () => { $('#impOut').textContent = ''; $('#impFile').value = ''; $('#impModal').classList.remove('hidden'); });
  $('#imp_close').addEventListener('click', () => $('#impModal').classList.add('hidden'));
  $('#impFile').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) importFile(f); });
  $('#btnExport').addEventListener('click', (e) => {
    const m = $('#exportMenu'), r = e.currentTarget.getBoundingClientRect();
    m.style.top = `${r.bottom + 6}px`; m.style.right = `${Math.max(8, innerWidth - r.right)}px`; m.style.left = 'auto';
    m.classList.toggle('hidden');
  });
  document.addEventListener('click', (e) => { if (!e.target.closest('#exportMenu') && e.target.id !== 'btnExport') $('#exportMenu').classList.add('hidden'); });
  $('#exportMenu').addEventListener('click', (e) => { const k = e.target.closest('[data-exp]')?.dataset.exp; if (k) { $('#exportMenu').classList.add('hidden'); doExport(k); } });

  $$('[data-style]').forEach(b => b.addEventListener('click', () => {
    $$('[data-style]').forEach(x => x.classList.toggle('on', x === b));
    S.theme = b.dataset.style; map.setStyle(buildStyle(S.theme), { diff: false });
  }));
  for (const id of ['#lyPoints', '#lyHeat', '#lyAreas', '#lyTracks', '#lyFac']) $(id).addEventListener('change', applyLayerToggles);
  $('#lyFac').addEventListener('change', () => { if ($('#lyFac').checked && !loadFacilities().length) toast('No facilities saved yet. Add schools, shelters and hospitals with + Facility on the map or on the Facilities page; they show here too.'); });
  $('#btnFit').addEventListener('click', () => fitReports(false));
  $('#tSlider').addEventListener('input', onSlide);
  $('#tWin').addEventListener('change', (e) => { S.win = +e.target.value; refreshMap(); renderTrends(); });
  $('#btnPlay').addEventListener('click', togglePlay);

  $$('.ftabs [data-tab]').forEach(b => b.addEventListener('click', () => setTab(b.dataset.tab)));
  $$('.mobtabs [data-mob]').forEach(b => b.addEventListener('click', () => setMob(b.dataset.mob)));
  for (const id of ['#fText', '#fGroup', '#fSource', '#fStatus', '#fReview']) $(id).addEventListener('input', renderLog);
  $('#structRow').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.spick) pickStructureId(b.dataset.spick);
    else if (b.dataset.sclear != null) { S.struct = null; renderStruct(); }
  });
  $('#structQ').addEventListener('input', structSearch);
  $('#structQ').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); const b = $('#structHits [data-spick]'); if (b) pickStructureId(b.dataset.spick); } });
  wireIA(); wireAreasExtra();
  $('#logList').addEventListener('click', (e) => { const r = e.target.closest('[data-id]'); if (r) selectReport(r.dataset.id); });
  $('#side').addEventListener('click', (e) => {
    const t = e.target;
    if (t.dataset.show) selectReport(t.dataset.show);
    if (t.dataset.resolve) patchReport(t.dataset.resolve, { resolved: true, resolvedAt: new Date().toISOString() }, 'resolved');
    if (t.dataset.edit) editReport(t.dataset.edit);
    if (t.dataset.zoomarea != null) {
      const a = S.areas.find(x => String(x.id) === t.dataset.zoomarea); if (!a) return;
      const b = new maplibregl.LngLatBounds(); a.polygon.forEach(p => b.extend(p));
      map.fitBounds(b, { padding: 60, maxZoom: 15 }); if (matchMedia('(max-width: 900px)').matches) setMob('map');
    }
  });
  // Another tab (or the hub) changed the data: reload.
  wireExtras();
  store.on('fieldareas', () => { S.tAreas = loadAreas(); refreshTeamMap(); renderAreas(); });
  store.on('reports', () => { S.reports = S.incId ? store.list('reports', r => r.incidentId === S.incId) : []; renderAll(); });
  store.on('settings', () => renderIA());
  store.on('incidents', () => { renderIncSel(); });
  store.on('assignments', () => renderNeeds());
  onFacilities(() => refreshFacilities());
  attachAddFacility(map, { inline: $('#layerBox'), onAdded: () => { if (!$('#lyFac').checked) { $('#lyFac').checked = true; applyLayerToggles(); } } });
  autoSync();
  setInterval(() => { if (S.tSel == null) { renderTimeLabel(); renderNeeds(); } }, 60000);
}

buildForm();
wire();
{
  const want = new URL(location.href).searchParams.get('incident');
  const all = incidents();
  const pick = all.find(i => i.id === want) || all.find(i => i.id === store.settings().lastIncident) || all.find(i => i.status !== 'closed') || all[0];
  if (pick) selectIncident(pick.id);
  else { renderIncSel(); renderAll(); }  // no incident: never open the form on its own
  if (new URL(location.href).searchParams.get('new') === '1') openIncModal(true);
}
mountShell({ module: 'field' });
loadStructures();

// Type-or-pick lists for the incident form.
import('./lists.js').then(({ TX_COUNTIES, US_STATES, NWS_OFFICES, datalist }) => {
  const d = document.createElement('div'); d.hidden = true;
  d.innerHTML = datalist('txCounties', TX_COUNTIES) + datalist('usStates', US_STATES) + datalist('nwsList', NWS_OFFICES);
  document.body.append(d);
});
