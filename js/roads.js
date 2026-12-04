// Road Closures (ESF 1): the board of closed, restricted and reopened roads
// for an incident, on a map. Every change is logged on the incident.
/* global maplibregl */
import * as store from './store.js';
import { esc } from './store.js';
import { mountShell } from './shell.js';
import { currentUser, setCurrentUser, directory, positionOf } from './messaging.js';
import { buildStyle } from './mapview.js';
import { areasOf, ACTIONS, bbox } from './areas.js';
import { CL_STATUS, CL_REASONS, CL_SOURCES, closuresOf, saveClosure, statusText, closuresCSV, placeOf } from './closures.js';
import { when, localInput } from './when.js';

mountShell({ module: 'roads' });
const $ = (s, r = document) => r.querySelector(s);
const EMPTY = { type: 'FeatureCollection', features: [] };
const S = { inc: null, sel: null, edit: null, place: false, draft: null, status: false };
function toast(msg, err, ms = 4500) { const t = $('#toast'); t.innerHTML = msg; t.classList.toggle('err', !!err); t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), ms); }
const me = () => currentUser();
const who = () => ({ by: me(), position: positionOf(me(), S.inc) || '' });
const needMe = () => { if (me()) return true; toast('Type your name in "You are" first, so the entry is credited to you.', true); $('#me').focus(); return false; };
const incs = () => store.list('incidents').sort((a, b) => (a.status === 'closed') - (b.status === 'closed') || b.updatedAt.localeCompare(a.updatedAt));
const inc = () => S.inc && store.get('incidents', S.inc);
const all = () => S.inc ? closuresOf(S.inc) : [];
const shown = () => all().filter(c => ($('#showRe').checked || c.status !== 'reopened') && (!$('#onlyEvac').checked || c.evacRoute));
const roadReports = () => S.inc ? store.list('reports', r => r.incidentId === S.inc && r.type === 'road' && !r.roadBoard && !r.resolved && !['false', 'duplicate'].includes(r.status)) : [];
function download(name, text, type) { const u = URL.createObjectURL(new Blob([text], { type })); const l = document.createElement('a'); l.href = u; l.download = name; l.click(); setTimeout(() => URL.revokeObjectURL(u), 2000); }

// ── map ─────────────────────────────────────────────────────────────────
const map = new maplibregl.Map({ container: 'map', style: buildStyle('dark'), center: [-96.8, 32.8], zoom: 9, attributionControl: { compact: true } });
map.addControl(new maplibregl.NavigationControl({ showCompass: true }), 'top-right');
map.addControl(new maplibregl.ScaleControl({ unit: 'imperial' }), 'bottom-right');
let mapReady = false;
map.on('load', () => {
  for (const s of ['areas', 'cl', 'draft']) map.addSource(s, { type: 'geojson', data: EMPTY });
  map.addLayer({ id: 'area-fill', type: 'fill', source: 'areas', paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.08 } });
  map.addLayer({ id: 'area-line', type: 'line', source: 'areas', paint: { 'line-color': ['get', 'color'], 'line-width': 1.5, 'line-dasharray': [3, 2] } });
  map.addLayer({ id: 'cl-ring', type: 'circle', source: 'cl', filter: ['get', 'evac'], paint: { 'circle-radius': 15, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } });
  map.addLayer({ id: 'cl', type: 'circle', source: 'cl', paint: { 'circle-radius': ['case', ['get', 'sel'], 13, 11], 'circle-color': ['get', 'color'], 'circle-opacity': ['case', ['get', 're'], 0.45, 1], 'circle-stroke-color': '#04070b', 'circle-stroke-width': 2 } });
  map.addLayer({ id: 'cl-n', type: 'symbol', source: 'cl', layout: { 'text-field': ['get', 'n'], 'text-size': 11, 'text-font': ['Noto Sans Bold'], 'text-allow-overlap': true }, paint: { 'text-color': '#04070b' } });
  map.addLayer({ id: 'cl-lbl', type: 'symbol', source: 'cl', layout: { 'text-field': ['get', 'label'], 'text-size': 11, 'text-font': ['Noto Sans Regular'], 'text-offset': [0, 1.5], 'text-anchor': 'top', 'text-optional': true, 'text-max-width': 12 }, paint: { 'text-color': '#fff', 'text-halo-color': '#04070b', 'text-halo-width': 1.4 } });
  map.addLayer({ id: 'draft', type: 'circle', source: 'draft', paint: { 'circle-radius': 9, 'circle-color': '#fff', 'circle-stroke-color': '#ff3b5c', 'circle-stroke-width': 3 } });
  mapReady = true; drawMap(true);
});
map.on('click', (e) => {
  if (S.place) { S.draft = { ...S.draft, lat: +e.lngLat.lat.toFixed(6), lon: +e.lngLat.lng.toFixed(6) }; endPlace(); renderForm(); drawMap(); return; }
  const f = map.queryRenderedFeatures(e.point, { layers: ['cl'] })[0];
  if (f) select(f.properties.id, false);
});
map.on('mouseenter', 'cl', () => { if (!S.place) map.getCanvas().style.cursor = 'pointer'; });
map.on('mouseleave', 'cl', () => { if (!S.place) map.getCanvas().style.cursor = ''; });

function drawMap(fit = false) {
  if (!mapReady) return;
  const ar = S.inc ? areasOf(S.inc).filter(a => a.status !== 'lifted') : [];
  map.getSource('areas').setData({ type: 'FeatureCollection', features: ar.map(a => ({ type: 'Feature', properties: { color: ACTIONS[a.action]?.color || '#ffd166' }, geometry: a.geometry })) });
  const cs = shown().filter(c => Number.isFinite(c.lat));
  map.getSource('cl').setData({ type: 'FeatureCollection', features: cs.map(c => ({ type: 'Feature', properties: { id: c.id, n: String(c.n), color: CL_STATUS[c.status]?.color || '#ccc', re: c.status === 'reopened', evac: !!c.evacRoute, sel: c.id === S.sel, label: c.road }, geometry: { type: 'Point', coordinates: [c.lon, c.lat] } })) });
  const d = S.draft && Number.isFinite(S.draft.lat) ? [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [S.draft.lon, S.draft.lat] } }] : [];
  map.getSource('draft').setData({ type: 'FeatureCollection', features: d });
  if (fit) {
    const pts = cs.map(c => [c.lon, c.lat]), b = bbox(ar.map(a => a.geometry));
    if (b) pts.push([b[0], b[1]], [b[2], b[3]]);
    const i = inc();
    if (pts.length > 1) map.fitBounds([[Math.min(...pts.map(p => p[0])), Math.min(...pts.map(p => p[1]))], [Math.max(...pts.map(p => p[0])), Math.max(...pts.map(p => p[1]))]], { padding: 70, maxZoom: 14, duration: 0 });
    else if (pts.length) map.jumpTo({ center: pts[0], zoom: 13 });
    else if (i?.lat && i?.lon) map.jumpTo({ center: [i.lon, i.lat], zoom: 12 });
  }
  $('#legend').innerHTML = Object.values(CL_STATUS).map(s => `<span><i class="dot" style="background:${s.color}"></i>${s.label}</span>`).join('') + '<span><i class="dot ring"></i>Evacuation route</span>';
}
function startPlace() { S.place = true; map.getCanvas().style.cursor = 'crosshair'; $('#placing').classList.remove('hidden'); }
function endPlace() { S.place = false; map.getCanvas().style.cursor = ''; $('#placing').classList.add('hidden'); }

// ── panel ───────────────────────────────────────────────────────────────
function renderIncidents() {
  const list = incs();
  $('#inc').innerHTML = list.length ? list.map(i => `<option value="${i.id}"${i.id === S.inc ? ' selected' : ''}>${esc(i.name || 'Untitled incident')}${i.exercise ? ' (exercise)' : ''}${i.status === 'closed' ? ' (closed)' : ''}</option>`).join('') : '<option value="">No incidents yet</option>';
  if (!list.some(i => i.id === S.inc)) S.inc = list[0]?.id || null;
  $('#me').value = me() || '';
  $('#dirNames').innerHTML = directory().names.map(n => `<option>${esc(n)}</option>`).join('');
}
function render() {
  const cs = all(), act = cs.filter(c => c.status !== 'reopened');
  const k = (st) => act.filter(c => c.status === st).length, ev = act.filter(c => c.evacRoute).length;
  $('#tally').innerHTML = S.inc ? `<span class="t" style="--c:${CL_STATUS.closed.color}"><b>${k('closed')}</b> closed</span><span class="t" style="--c:${CL_STATUS.restricted.color}"><b>${k('restricted') + k('onelane')}</b> restricted</span><span class="t${ev ? ' hot' : ''}" style="--c:#fff"><b>${ev}</b> on evacuation routes</span><span class="t" style="--c:${CL_STATUS.reopened.color}"><b>${cs.length - act.length}</b> reopened</span>`
    : '<p class="hint">Create an incident on the <a href="ops.html">Incident Log</a> first.</p>';
  const rr = roadReports();
  $('#fieldBox').innerHTML = rr.length ? `<div class="frep"><h3>Field reports of blocked roads (${rr.length})</h3>${rr.slice(0, 8).map(r => `<div class="fr"><div><b>#${r.seq}</b> ${esc(r.location || 'No location given')}${r.narrative ? ` · ${esc(r.narrative)}` : ''}<span class="faint"> · ${esc(when(r.observedAt || r.createdAt))}</span></div><div class="btns"><button class="small" data-fr="${r.id}">Add to board</button><button class="small ghost" data-frx="${r.id}" title="Not a closure, or already on the board">Dismiss</button></div></div>`).join('')}</div>` : '';
  const list = shown();
  $('#list').innerHTML = list.length ? list.map(card).join('') : `<p class="hint">${cs.length ? 'Nothing to show with these filters.' : 'No closures yet. Add one for each road that is closed, restricted or down to one lane.'}</p>`;
  renderForm(); renderStatus(); drawMap();
}
function card(c) {
  const s = CL_STATUS[c.status] || {}, on = c.id === S.sel;
  return `<div class="ccard${on ? ' on' : ''}${c.status === 'reopened' ? ' re' : ''}" style="--c:${s.color}" data-sel="${c.id}">
    <div class="ch"><span class="an">${c.n}</span><div class="am"><b>${esc(placeOf(c))}</b><span>${esc(c.reason || 'Reason not given')}${c.evacRoute ? ' · <span class="evr">Evacuation route</span>' : ''}</span></div><span class="ast" style="border-color:${s.color}">${esc(s.label || c.status)}</span></div>
    ${on ? `<div class="cd">
      ${c.detour ? `<p><b>Detour:</b> ${esc(c.detour)}</p>` : ''}
      <p class="meta">Reported ${esc(when(c.reportedAt))}${c.source ? ` by ${esc(c.source)}` : ''}${c.reportedBy ? ` (${esc(c.reportedBy)})` : ''}${c.enteredBy ? `; entered by ${esc(c.enteredBy)}` : ''}.${c.reopenedAt ? ` Reopened ${esc(when(c.reopenedAt))}${c.reopenedBy ? ` by ${esc(c.reopenedBy)}` : ''}.` : ''}${Number.isFinite(c.lat) ? '' : ' <span class="warnl">Not on the map.</span>'}</p>
      ${c.note ? `<p class="meta">${esc(c.note)}</p>` : ''}
      ${(c.history || []).length > 1 ? `<ol class="hist">${c.history.map(h => `<li>${esc(when(h.at))}: ${esc(CL_STATUS[h.status]?.label || h.status)}${h.by ? `, ${esc(h.by)}` : ''}</li>`).join('')}</ol>` : ''}
      <div class="btns">${c.status === 'reopened' ? '<button class="small" data-x="close">Closed again</button>' : '<button class="small primary-soft" data-x="reopen">Reopen</button>'}<button class="small" data-x="edit">Edit</button>${Number.isFinite(c.lat) ? '<button class="small ghost" data-x="zoom">Zoom</button>' : ''}<button class="small ghost" data-x="remove" title="Entered by mistake">Remove</button></div>
    </div>` : ''}</div>`;
}
function renderForm() {
  const f = $('#form');
  if (S.draft && $('#c_road')) S.draft = { ...S.draft, ...readForm() }; // keep what was typed
  if (!S.draft) { f.classList.add('hidden'); f.innerHTML = ''; return; }
  const d = S.draft, opt = (xs, v) => `<option value=""></option>${xs.map(x => `<option${x === v ? ' selected' : ''}>${esc(x)}</option>`).join('')}`;
  f.classList.remove('hidden');
  f.innerHTML = `<h3>${S.edit ? `Edit closure ${d.n}` : 'New closure'}</h3>
    <div class="row"><label>Road<input id="c_road" value="${esc(d.road || '')}" placeholder="FM 148, SH 34, Main St" autocomplete="off"></label><label>At or between<input id="c_limits" value="${esc(d.limits || '')}" placeholder="at Cottonwood Creek; between CR 241 and CR 245"></label></div>
    <div class="row three"><label>Status<select id="c_status">${Object.entries(CL_STATUS).filter(([k]) => S.edit || k !== 'reopened').map(([k, s]) => `<option value="${k}"${k === (d.status || 'closed') ? ' selected' : ''} title="${esc(s.hint || '')}">${s.label}</option>`).join('')}</select></label><label>Reason<select id="c_reason">${opt(CL_REASONS, d.reason)}</select></label><label>Source<select id="c_source">${opt(CL_SOURCES, d.source)}</select></label></div>
    <div class="row"><label>Reported by (name, unit)<input id="c_by" value="${esc(d.reportedBy || '')}" placeholder="Sgt. Lee, Unit 214"></label><label>Reported at<input id="c_at" type="datetime-local" value="${esc(localInput(d.reportedAt || new Date()))}"></label></div>
    <label class="chk"><input type="checkbox" id="c_evac"${d.evacRoute ? ' checked' : ''}> On an evacuation route</label>
    <label>Detour<input id="c_detour" value="${esc(d.detour || '')}" placeholder="Use FM 2727 to US 175"></label>
    <label>Notes<input id="c_note" value="${esc(d.note || '')}" placeholder="Barricades placed, water over road 18 in."></label>
    <p class="meta">${Number.isFinite(d.lat) ? `On the map at ${d.lat.toFixed(5)}, ${d.lon.toFixed(5)}. <button class="small ghost" id="c_move">Move</button>` : '<span class="warnl">Not on the map yet.</span> <button class="small" id="c_move">Place on map</button>'} Placed closures are routed around by Evacuation &amp; Shelter.</p>
    <div class="btns"><button class="primary" id="c_save">${S.edit ? 'Save changes' : 'Add closure'}</button><button class="ghost" id="c_cancel">Cancel</button></div>`;
}
function readForm() {
  const v = (id) => $(`#${id}`).value.trim();
  const at = Date.parse($('#c_at').value);
  return { road: v('c_road'), limits: v('c_limits'), status: $('#c_status').value, reason: v('c_reason'), source: v('c_source'), reportedBy: v('c_by'), reportedAt: new Date(isFinite(at) ? at : Date.now()).toISOString(), evacRoute: $('#c_evac').checked, detour: v('c_detour'), note: v('c_note'), lat: S.draft.lat ?? null, lon: S.draft.lon ?? null };
}
function renderStatus() {
  const b = $('#statusBox');
  if (!S.status || !S.inc) { b.classList.add('hidden'); b.innerHTML = ''; return; }
  b.classList.remove('hidden');
  if (!$('#st_text')) b.innerHTML = `<h3>Road status</h3><p class="hint">For the EOC briefing and public information (ESF 15). Edit before you send it.</p><textarea id="st_text" rows="12"></textarea>
    <div class="btns"><button class="small" id="st_copy">Copy</button><button class="small primary-soft" id="st_log">Log as status report</button><button class="small ghost" id="st_close">Close</button></div>`;
  if (!b.dataset.dirty) $('#st_text').value = statusText(S.inc, { incName: inc()?.name });
}
function select(id, fly = true) {
  S.sel = id === S.sel ? null : id; render();
  const c = S.sel && store.get('closures', S.sel);
  if (c && fly && Number.isFinite(c.lat)) map.flyTo({ center: [c.lon, c.lat], zoom: Math.max(map.getZoom(), 14) });
  if (c) document.querySelector(`.ccard[data-sel="${c.id}"]`)?.scrollIntoView({ block: 'nearest' });
}
function openForm(draft, edit = null) {
  if (!S.inc) return toast('Pick an incident first.', true);
  S.draft = draft; S.edit = edit; render(); $('#form').scrollIntoView({ block: 'nearest' }); $('#c_road')?.focus();
}

// ── events ──────────────────────────────────────────────────────────────
$('#inc').addEventListener('change', (e) => { S.inc = e.target.value; S.sel = null; S.draft = null; store.saveSettings({ lastIncident: S.inc }); const u = new URL(location.href); u.searchParams.set('incident', S.inc); history.replaceState(null, '', u); render(); drawMap(true); });
$('#me').addEventListener('change', (e) => setCurrentUser(e.target.value.trim()));
$('#bAdd').addEventListener('click', () => { openForm({}); startPlace(); });
$('#bPlaceCancel').addEventListener('click', endPlace);
$('#bCsv').addEventListener('click', () => { if (!S.inc) return; download(`${(inc().name || 'incident').replace(/[^\w-]+/g, '_')}_road_closures.csv`, closuresCSV(S.inc), 'text/csv'); });
$('#bStatus').addEventListener('click', () => { S.status = !S.status; delete $('#statusBox').dataset.dirty; $('#statusBox').innerHTML = ''; renderStatus(); });
$('#showRe').addEventListener('change', render);
$('#onlyEvac').addEventListener('change', render);
$('#statusBox').addEventListener('input', (e) => { if (e.target.id === 'st_text') $('#statusBox').dataset.dirty = '1'; });
$('#statusBox').addEventListener('click', (e) => {
  if (e.target.id === 'st_copy') navigator.clipboard?.writeText($('#st_text').value).then(() => toast('Copied.'));
  else if (e.target.id === 'st_close') { S.status = false; renderStatus(); }
  else if (e.target.id === 'st_log') {
    if (!needMe()) return;
    store.put('log', { incidentId: S.inc, kind: 'report', text: $('#st_text').value.trim(), at: new Date().toISOString(), from: me(), fromPosition: who().position, esf: 1, exercise: !!inc()?.exercise });
    S.status = false; renderStatus(); toast('Road status logged on the incident.');
  }
});
$('#form').addEventListener('click', (e) => {
  if (e.target.id === 'c_move') { S.draft = { ...S.draft, ...readForm() }; startPlace(); toast('Click the map where the road is closed.'); }
  else if (e.target.id === 'c_cancel') { S.draft = null; S.edit = null; endPlace(); render(); }
  else if (e.target.id === 'c_save') {
    if (!needMe()) return;
    try {
      const v = readForm();
      const c = S.edit ? saveClosure({ id: S.edit, ...v }, who()) : saveClosure({ incidentId: S.inc, ...v, fieldReportId: S.draft.fieldReportId || null }, who());
      if (S.draft.fieldReportId) store.put('reports', { id: S.draft.fieldReportId, roadBoard: c.id });
      toast(S.edit ? `Closure ${c.n} saved.` : `Closure ${c.n} added and logged.${Number.isFinite(c.lat) ? '' : ' Place it on the map so evacuation routing avoids it.'}`);
      S.draft = null; S.edit = null; S.sel = c.id; endPlace(); render();
    } catch (err) { toast(esc(err.message), true); }
  }
});
$('#fieldBox').addEventListener('click', (e) => {
  const add = e.target.dataset.fr, dis = e.target.dataset.frx;
  if (dis) { store.put('reports', { id: dis, roadBoard: 'dismissed' }); return; }
  if (!add) return;
  const r = store.get('reports', add); if (!r) return;
  openForm({ road: '', limits: r.location || '', reason: /flood|water/i.test(r.narrative || '') ? 'Flooding' : /debris|tree/i.test(r.narrative || '') ? 'Debris' : /line|power/i.test(r.narrative || '') ? 'Downed power lines' : '', source: 'Field report', reportedBy: [r.reporter, r.unit].filter(Boolean).join(', '), reportedAt: r.observedAt || r.createdAt, note: r.narrative ? `Field report #${r.seq}: ${r.narrative}` : `Field report #${r.seq}`, lat: Number.isFinite(r.lat) ? r.lat : null, lon: Number.isFinite(r.lon) ? r.lon : null, fieldReportId: r.id });
});
$('#list').addEventListener('click', (e) => {
  const x = e.target.closest('[data-x]')?.dataset.x, cd = e.target.closest('[data-sel]');
  if (!x) { if (cd && !e.target.closest('.cd')) select(cd.dataset.sel); return; }
  const c = store.get('closures', S.sel); if (!c) return;
  if (x === 'zoom') map.flyTo({ center: [c.lon, c.lat], zoom: 15 });
  else if (x === 'edit') openForm({ ...c }, c.id);
  else if (x === 'reopen' || x === 'close') {
    if (!needMe()) return;
    const note = x === 'reopen' ? prompt(`Reopen ${placeOf(c)}. Note for the log (optional):`) : '';
    if (note === null) return;
    saveClosure({ id: c.id, status: x === 'reopen' ? 'reopened' : 'closed', note: note || c.note, ...(x === 'close' ? { reopenedAt: null } : {}) }, who());
    toast(x === 'reopen' ? `${esc(placeOf(c))} reopened and logged.` : `${esc(placeOf(c))} closed again and logged.`);
  } else if (x === 'remove') {
    if (!confirm(`Remove closure ${c.n} (${placeOf(c)})? Use this only for an entry made by mistake; reopen a road instead.`)) return;
    store.remove('closures', c.id); S.sel = null;
    store.put('log', { incidentId: c.incidentId, kind: 'action', text: `Road closure ${c.n} removed (entered by mistake): ${placeOf(c)}.`, at: new Date().toISOString(), from: me() || '', fromPosition: who().position, auto: true, exercise: !!c.exercise });
  }
});
document.addEventListener('keydown', (e) => { if (S.place && e.key === 'Escape') endPlace(); });
for (const c of ['closures', 'incidents', 'reports', 'areas']) store.on(c, () => { if (c === 'incidents') renderIncidents(); if (!$('#form').contains(document.activeElement)) render(); else drawMap(); });

// ── start ───────────────────────────────────────────────────────────────
const q = new URLSearchParams(location.search);
S.inc = q.get('incident') || store.settings().lastIncident || null;
renderIncidents(); render();
