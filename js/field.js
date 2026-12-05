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
import { loadFacilities, facilityIconImages, catOf, publicName } from './facilities.js';
import {
  TYPES, TYPE, typeOf, SOURCES, SOURCE, DAMAGE, DAMAGE_W, STATUS, INCIDENT_TYPES, weight, counts, tOf,
  duplicates, damageAreas, reportsCSV, reportsGeoJSON, reportsKML, lsrText, parseReportsCSV, guessType,
} from './fieldlib.js';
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
};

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
  S.tSel = null; S.selId = null;
  cancelEdit();
  renderIncSel();
  loadReports(true);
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
  if (!isNew) { const ex = saved.exercise; const rs = store.list('reports', r => r.incidentId === saved.id && !!r.exercise !== ex); if (rs.length) store.putMany('reports', rs.map(r => ({ id: r.id, exercise: ex }))); }
  $('#incModal').classList.add('hidden');
  selectIncident(saved.id);
}
function deleteIncident() {
  const n = S.reports.length;
  if (!confirm(`Delete "${S.inc.name}" and its ${n} report${n === 1 ? '' : 's'} from this device? Download a backup first if you may need them.`)) return;
  store.removeWhere('reports', r => r.incidentId === S.incId);
  store.remove('incidents', S.incId);
  $('#incModal').classList.add('hidden');
  const next = incidents()[0];
  if (next) selectIncident(next.id); else { S.incId = null; S.inc = null; openIncModal(true); }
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
  renderAll();
  if (fit) fitReports(true);
}
function renderAll() { refreshMap(); renderLog(); renderTrends(); renderNeeds(); renderTimeLabel(); checkDup(); }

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
  $('#dmgRow').hidden = !(t?.damage || t?.level);
  if (!S.needsTouched) $('#needs').checked = !!t?.life || id === 'gas' || id === 'hazmat' || id === 'fire';
  checkDup();
}
function syncSource() {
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
    damage: TYPE[S.type]?.damage || TYPE[S.type]?.level ? $('#damage').value : '',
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
  const d = draft();
  if (S.dupOf) { d.status = 'duplicate'; d.duplicateOf = S.dupOf; }
  let saved;
  try {
    if (S.editing) saved = store.put('reports', { ...d, id: S.editing });
    else saved = store.put('reports', { ...d, seq: nextSeq(), receivedAt: new Date().toISOString(), resolved: false });
  } catch (err) { toast(esc(err.message), true, 8000); return; }
  store.saveSettings({ operator: d.enteredBy, lastSource: d.source, lastDetail: d.sourceDetail });
  toast(`${S.editing ? 'Updated' : 'Saved'} report <b>#${saved.seq}</b> · ${esc(typeOf(saved.type).label)}`);
  const wasEdit = !!S.editing;
  cancelEdit();
  S.reports = store.list('reports', r => r.incidentId === S.incId);
  S.selId = saved.id;
  renderAll();
  if (!wasEdit) $('#locQ').focus();
}
function resetForm() {
  S.type = null; S.needsTouched = false; S.dupOf = null;
  $$('#typeGrid [data-type]').forEach(b => { b.classList.remove('on'); b.setAttribute('aria-checked', 'false'); });
  for (const id of ['#locQ', '#locText', '#mag', '#injured', '#trapped', '#fatalities', '#narrative']) $(id).value = '';
  $('#damage').value = ''; $('#status').value = 'unverified'; $('#needs').checked = false; $('#magKind').value = 'estimated';
  $('#observedAt').value = localInput(Date.now());
  $('#magRow').hidden = true; $('#dmgRow').hidden = true;
  $('#geoResults').classList.add('hidden');
  clearLoc(); checkDup();
}
function editReport(id) {
  const r = S.reports.find(x => x.id === id); if (!r) return;
  resetForm();
  S.editing = id;
  setType(r.type);
  if (r.lat != null) setLoc(r.lat, r.lon, r.location || ' ', r.locMethod || 'map');
  $('#locText').value = r.location || '';
  $('#mag').value = r.magnitude ?? ''; $('#magKind').value = r.magKind || 'estimated'; $('#damage').value = r.damage || '';
  $('#injured').value = r.injured || ''; $('#trapped').value = r.trapped || ''; $('#fatalities').value = r.fatalities || '';
  $('#source').value = r.source || '911'; $('#sourceDetail').value = r.sourceDetail || ''; syncSource();
  $('#observedAt').value = localInput(tOf(r)); $('#narrative').value = r.narrative || '';
  $('#status').value = r.status || 'unverified'; $('#needs').checked = !!r.needsResponse; S.needsTouched = true;
  $('#enteredBy').value = r.enteredBy || $('#enteredBy').value;
  $('#formTitle').textContent = `Edit report #${r.seq}`; $('#btnSave').textContent = 'Save changes';
  $('#btnCancelEdit').classList.remove('hidden');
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
  if (!r || !confirm(`Delete report #${r.seq}? If it was simply wrong, "False / unfounded" keeps a record instead.`)) return;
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
  $('#lyFac').closest('label').title = f.length ? `${f.length} facilities from the Facilities library (shared with PlumeScope)` : 'No facilities yet. Add them in PlumeScope → Facilities.';
}
function applyLayerToggles() {
  const vis = (ids, on) => ids.forEach(id => map.getLayer(id) && map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'));
  vis(['rep-life', 'rep-halo', 'rep-icon', 'rep-seq'], $('#lyPoints').checked);
  vis(['rep-heat'], $('#lyHeat').checked);
  vis(['area-fill', 'area-line', 'area-label'], $('#lyAreas').checked);
  vis(['track-casing', 'track-line', 'track-arrows'], $('#lyTracks').checked);
  vis(['fac-icons'], $('#lyFac').checked);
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
    ${magText(r) || r.damage || people(r) ? `<div>${[magText(r), r.damage ? `Damage: ${DAMAGE.find(d => d.id === r.damage)?.label}` : '', people(r)].filter(Boolean).map(esc).join(' · ')}</div>` : ''}
    ${r.narrative ? `<p style="margin:6px 0 0">${esc(r.narrative)}</p>` : ''}
    <div style="margin-top:6px"><span class="pill ${r.status}">${STATUS.find(s => s.id === r.status)?.label || r.status}</span>${r.needsResponse && !r.resolved ? '<span class="pill needs">needs response</span>' : ''}${r.resolved ? '<span class="pill">resolved</span>' : ''}${r.exercise ? '<span class="pill ex">EXERCISE</span>' : ''}</div>
    <div class="btns">
      <button data-a="edit">Edit</button>
      ${r.status !== 'confirmed' ? '<button data-a="confirm">Confirm</button>' : '<button data-a="unconfirm">Unconfirm</button>'}
      ${r.status !== 'duplicate' ? '<button data-a="dup">Duplicate</button>' : ''}
      ${r.status !== 'false' ? '<button data-a="false">False</button>' : ''}
      ${r.needsResponse && !r.resolved ? '<button data-a="resolve">Resolved</button>' : ''}
      <button data-a="ics">ICS-213</button>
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
    else if (a === 'ics') ics213([r]);
    else if (a === 'del') deleteReport(id);
  });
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
  const q = $('#fText').value.trim().toLowerCase(), g = $('#fGroup').value, s = $('#fSource').value, st = $('#fStatus').value;
  return S.reports.filter(r => (!g || typeOf(r.type).group === g) && (!s || r.source === s)
    && (!st || (st === 'needs' ? r.needsResponse && !r.resolved : r.status === st))
    && (!q || (q.startsWith('#') ? String(r.seq) === q.slice(1) : [typeOf(r.type).label, r.location, r.narrative, r.sourceDetail, r.enteredBy, SOURCE[r.source]?.label].join(' ').toLowerCase().includes(q))))
    .sort((a, b) => tOf(b) - tOf(a) || (b.seq || 0) - (a.seq || 0));
}
function renderLog() {
  $('#nLog').textContent = S.reports.length;
  const rows = filtered();
  if (!S.incId) { $('#logList').innerHTML = '<div class="emptyhint">Start an incident to log reports.</div>'; return; }
  if (!rows.length) { $('#logList').innerHTML = `<div class="emptyhint">${S.reports.length ? 'No reports match the filters.' : 'No reports yet. Pick a type, set a location, and save.'}</div>`; return; }
  $('#logList').innerHTML = rows.map(r => {
    const t = typeOf(r.type), life = typeOf(r.type).life || r.trapped || r.injured || r.fatalities;
    return `<div class="lrow ${counts(r) ? '' : 'faded'} ${r.id === S.selId ? 'sel' : ''}" data-id="${r.id}">
      <div class="li">${t.icon}</div>
      <div class="lt"><span class="seq">#${r.seq}</span>${esc(t.label)}${r.status === 'confirmed' ? '<span class="pill confirmed">confirmed</span>' : r.status !== 'unverified' ? `<span class="pill ${r.status}">${r.status}</span>` : ''}${life ? '<span class="pill life">life</span>' : ''}${r.needsResponse && !r.resolved ? '<span class="pill needs">needs</span>' : ''}</div>
      <div class="ltime">${fmtT(tOf(r))}</div>
      <div class="lsub">${esc([r.location, magText(r), people(r), SOURCE[r.source]?.label + (r.sourceDetail ? ` ${r.sourceDetail}` : ''), r.narrative].filter(Boolean).join(' · '))}</div>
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
      : `lying ${compass(t.heading)}–${compass((t.heading + 180) % 360)}. Report times do not show which way it moved.`;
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
  for (const p of ['log', 'trends', 'needs']) $(`#tab-${p}`).classList.toggle('hidden', p !== t);
}
function setMob(m) {
  document.body.classList.remove('mob-entry', 'mob-map', 'mob-log', 'mob-trends');
  document.body.classList.add(`mob-${m}`);
  $$('.mobtabs [data-mob]').forEach(b => b.classList.toggle('on', b.dataset.mob === m));
  if (m === 'log') setTab('log'); if (m === 'trends') setTab('trends');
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
  $('#inc_cancel').addEventListener('click', () => { $('#incModal').classList.add('hidden'); if (!S.incId) { $('#inc_name').value ||= ''; saveIncident(); } });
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
  $('#lyFac').addEventListener('change', () => { if ($('#lyFac').checked && !loadFacilities().length) toast('No facilities saved yet. Add schools, shelters and hospitals in PlumeScope → Facilities; they show here too.'); });
  $('#btnFit').addEventListener('click', () => fitReports(false));
  $('#tSlider').addEventListener('input', onSlide);
  $('#tWin').addEventListener('change', (e) => { S.win = +e.target.value; refreshMap(); renderTrends(); });
  $('#btnPlay').addEventListener('click', togglePlay);

  $$('.ftabs [data-tab]').forEach(b => b.addEventListener('click', () => setTab(b.dataset.tab)));
  $$('.mobtabs [data-mob]').forEach(b => b.addEventListener('click', () => setMob(b.dataset.mob)));
  for (const id of ['#fText', '#fGroup', '#fSource', '#fStatus']) $(id).addEventListener('input', renderLog);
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
  store.on('reports', () => { S.reports = S.incId ? store.list('reports', r => r.incidentId === S.incId) : []; renderAll(); });
  store.on('incidents', () => { renderIncSel(); });
  store.on('assignments', () => renderNeeds());
  window.addEventListener('storage', (e) => { if (e.key === 'plumescope:facilities') refreshFacilities(); });
  setInterval(() => { if (S.tSel == null) { renderTimeLabel(); renderNeeds(); } }, 60000);
}

buildForm();
wire();
{
  const want = new URL(location.href).searchParams.get('incident');
  const all = incidents();
  const pick = all.find(i => i.id === want) || all.find(i => i.id === store.settings().lastIncident) || all.find(i => i.status !== 'closed') || all[0];
  if (pick) selectIncident(pick.id);
  else { renderIncSel(); renderAll(); openIncModal(true); }
  if (new URL(location.href).searchParams.get('new') === '1') openIncModal(true);
}
mountShell({ module: 'field' });

// Type-or-pick lists for the incident form.
import('./lists.js').then(({ TX_COUNTIES, US_STATES, NWS_OFFICES, datalist }) => {
  const d = document.createElement('div'); d.hidden = true;
  d.innerHTML = datalist('txCounties', TX_COUNTIES) + datalist('usStates', US_STATES) + datalist('nwsList', NWS_OFFICES);
  document.body.append(d);
});
