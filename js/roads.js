// Road Closures (ESF 1): the board of closed, restricted and reopened roads
// for an incident, on a map. Every change is logged on the incident.
/* global maplibregl */
import * as store from './store.js';
import { esc } from './store.js';
import { mountShell } from './shell.js';
import { currentUser, setCurrentUser, directory, positionOf } from './messaging.js';
import { buildStyle } from './mapview.js';
import { areasOf, ACTIONS, bbox } from './areas.js';
import { CL_STATUS, CL_REASONS, CL_SOURCES, CL_DIRS, closuresOf, activeClosures, saveClosure, statusText, closuresCSV, placeOf, detourOf, evacFlag, syncEvac } from './closures.js';
import { fetchRoadGraph, covers } from './evac.js';
import { roadNames, locate, roadAt, planDetour } from './roadnet.js';
import { when, localInput } from './when.js';
import { addBoundaries, BOUNDARY_GROUPS, layerPanel } from './maplayers.js';
import { addTransport, transportGroups, transportPopup, TRANSPORT_POPUP_LAYERS } from './translayers.js';

mountShell({ module: 'roads' });
const $ = (s, r = document) => r.querySelector(s);
const EMPTY = { type: 'FeatureCollection', features: [] };
const S = { inc: null, sel: null, edit: null, place: false, draft: null, status: false, G: null, gLoad: null, gErr: '' };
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
  for (const s of ['areas', 'det', 'sg', 'cl', 'draft']) map.addSource(s, { type: 'geojson', data: EMPTY });
  map.addLayer({ id: 'area-fill', type: 'fill', source: 'areas', paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.08 } });
  map.addLayer({ id: 'area-line', type: 'line', source: 'areas', paint: { 'line-color': ['get', 'color'], 'line-width': 1.5, 'line-dasharray': [3, 2] } });
  map.addLayer({ id: 'det', type: 'line', source: 'det', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#4cc9f0', 'line-width': 4, 'line-opacity': 0.85, 'line-offset': ['get', 'off'] } });
  map.addLayer({ id: 'sg', type: 'circle', source: 'sg', paint: { 'circle-radius': 7, 'circle-color': ['get', 'color'], 'circle-stroke-color': '#04070b', 'circle-stroke-width': 1.5 } });
  map.addLayer({ id: 'sg-lbl', type: 'symbol', source: 'sg', layout: { 'text-field': ['get', 'code'], 'text-size': 10, 'text-font': ['Noto Sans Bold'], 'text-offset': [0, -1.3], 'text-anchor': 'bottom', 'text-allow-overlap': false }, paint: { 'text-color': '#fff', 'text-halo-color': '#04070b', 'text-halo-width': 1.4 } });
  map.addLayer({ id: 'cl-ring', type: 'circle', source: 'cl', filter: ['get', 'evac'], paint: { 'circle-radius': 15, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } });
  map.addLayer({ id: 'cl', type: 'circle', source: 'cl', paint: { 'circle-radius': ['case', ['get', 'sel'], 13, 11], 'circle-color': ['get', 'color'], 'circle-opacity': ['case', ['get', 're'], 0.45, 1], 'circle-stroke-color': '#04070b', 'circle-stroke-width': 2 } });
  map.addLayer({ id: 'cl-n', type: 'symbol', source: 'cl', layout: { 'text-field': ['get', 'n'], 'text-size': 11, 'text-font': ['Noto Sans Bold'], 'text-allow-overlap': true }, paint: { 'text-color': '#04070b' } });
  map.addLayer({ id: 'cl-lbl', type: 'symbol', source: 'cl', layout: { 'text-field': ['get', 'label'], 'text-size': 11, 'text-font': ['Noto Sans Regular'], 'text-offset': [0, 1.5], 'text-anchor': 'top', 'text-optional': true, 'text-max-width': 12 }, paint: { 'text-color': '#fff', 'text-halo-color': '#04070b', 'text-halo-width': 1.4 } });
  map.addLayer({ id: 'draft', type: 'circle', source: 'draft', paint: { 'circle-radius': 9, 'circle-color': '#fff', 'circle-stroke-color': '#ff3b5c', 'circle-stroke-width': 3 } });
  addBoundaries(map, { before: 'area-fill' });
  addTransport(map, { before: 'area-fill' });
  LP = layerPanel(map, { key: 'roads', groups: [
    { id: 'cl', label: 'Closures', swatch: '#ff3b5c', layers: ['cl-ring', 'cl', 'cl-n', 'cl-lbl'], on: true },
    { id: 'det', label: 'Detour and signs (selected closure)', swatch: '#4cc9f0', line: true, layers: ['det', 'sg', 'sg-lbl'], on: true },
    { id: 'areas', label: 'Evacuation areas', swatch: '#ffd166', line: true, dash: true, layers: ['area-fill', 'area-line'], on: true },
    ...transportGroups(), ...BOUNDARY_GROUPS] });
  mapReady = true; drawMap(true);
});
let LP = null;
map.on('click', (e) => {
  if (S.place) { placeAt(e.lngLat.lat, e.lngLat.lng); return; }
  const f = map.queryRenderedFeatures(e.point, { layers: ['cl'] })[0];
  if (f) { select(f.properties.id, false); return; }
  // Rail, airports, flight restrictions and paths: what it is.
  const t = map.queryRenderedFeatures(e.point, { layers: TRANSPORT_POPUP_LAYERS.filter(l => map.getLayer(l) && map.getLayoutProperty(l, 'visibility') !== 'none') })[0];
  if (t) new maplibregl.Popup({ maxWidth: '320px' }).setLngLat(e.lngLat).setHTML(transportPopup(t)).addTo(map);
});
map.on('mouseenter', 'cl', () => { if (!S.place) map.getCanvas().style.cursor = 'pointer'; });
map.on('mouseleave', 'cl', () => { if (!S.place) map.getCanvas().style.cursor = ''; });

function drawMap(fit = false) {
  if (!mapReady) return;
  const ar = S.inc ? areasOf(S.inc).filter(a => a.status !== 'lifted') : [];
  map.getSource('areas').setData({ type: 'FeatureCollection', features: ar.map(a => ({ type: 'Feature', properties: { color: ACTIONS[a.action]?.color || '#ffd166' }, geometry: a.geometry })) });
  const cs = shown().filter(c => Number.isFinite(c.lat));
  map.getSource('cl').setData({ type: 'FeatureCollection', features: cs.map(c => ({ type: 'Feature', properties: { id: c.id, n: String(c.n), color: CL_STATUS[c.status]?.color || '#ccc', re: c.status === 'reopened', evac: !!c.evacRoute, sel: c.id === S.sel, label: `${c.road}${c.dir && c.dir !== 'both' ? ` ${c.dir.length === 2 ? c.dir.toUpperCase() : CL_DIRS[c.dir].toLowerCase()}` : ''}` }, geometry: { type: 'Point', coordinates: [c.lon, c.lat] } })) });
  const sc = S.sel && store.get('closures', S.sel), da = sc && !sc.deletedAt && sc.status !== 'reopened' ? sc.detourAuto : null;
  map.getSource('det').setData({ type: 'FeatureCollection', features: (da?.routes || []).filter(r => r.coords?.length > 1).map((r, k) => ({ type: 'Feature', properties: { off: da.routes.length > 1 ? (k ? -3 : 3) : 0 }, geometry: { type: 'LineString', coordinates: r.coords } })) });
  const at = new Map(); for (const x of (da?.signs || []).filter(x => x.code !== 'R11-2')) { const k = `${x.lon},${x.lat}`; const g = at.get(k) || { x, codes: new Set() }; g.codes.add(x.code); at.set(k, g); }
  map.getSource('sg').setData({ type: 'FeatureCollection', features: [...at.values()].map(({ x, codes }) => ({ type: 'Feature', properties: { code: [...codes].join(' · '), color: SIGN_COLOR[x.code] || '#fff' }, geometry: { type: 'Point', coordinates: [x.lon, x.lat] } })) });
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
  $('#legend').innerHTML = Object.values(CL_STATUS).map(s => `<span><i class="dot" style="background:${s.color}"></i>${s.label}</span>`).join('') + '<span><i class="dot ring"></i>Evacuation route</span><span><i class="dash"></i>Detour</span><span><i class="dot" style="background:#ff9f1c"></i>Sign</span>';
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
      ${detourHTML(c)}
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
  const d = S.draft;
  const chips = (fld, items, cur, cls = '') => `<div class="chips${cls}" role="group" data-f="${fld}">${items.map(([v, t, tip]) => `<button type="button" class="qc${v === cur ? ' on' : ''}" data-v="${esc(v)}" aria-pressed="${v === cur}"${tip ? ` title="${esc(tip)}"` : ''}>${esc(t)}</button>`).join('')}</div>`;
  const stat = Object.entries(CL_STATUS).filter(([k]) => S.edit || k !== 'reopened').map(([k, x]) => [k, x.label, x.hint]);
  const dirs = [['both', 'Both ways'], ['nb', 'NB'], ['sb', 'SB'], ['eb', 'EB'], ['wb', 'WB'], ['inbound', 'Inbound'], ['outbound', 'Outbound']];
  f.classList.remove('hidden');
  f.innerHTML = `<h3>${S.edit ? `Edit closure ${d.n}` : 'New closure'}<span class="faint">${S.edit ? '' : ' · quick entry for radio reports'}</span></h3>
    ${chips('status', stat, d.status || 'closed', ' st')}
    <div class="row"><label>Road<input id="c_road" list="roadNames" value="${esc(d.road || '')}" placeholder="Start typing: FM 148, SH 34" autocomplete="off" enterkeyhint="next"></label><label>At (cross street or landmark)<input id="c_limits" list="roadNames" value="${esc(d.limits || '')}" placeholder="CR 241, Cottonwood Creek" autocomplete="off" enterkeyhint="next"></label></div>
    <p class="meta" id="c_where"></p>
    <div class="flbl">Direction closed</div>${chips('dir', dirs, d.dir || 'both')}
    <div class="flbl">Reason</div>${chips('reason', CL_REASONS.map(r => [r, r]), d.reason || '')}
    <div class="flbl">Source</div>${chips('source', CL_SOURCES.map(r => [r, r]), d.source || '')}
    <div class="row"><label>Unit or caller<input id="c_by" value="${esc(d.reportedBy || '')}" placeholder="Unit 214, Sgt. Lee" autocomplete="off" enterkeyhint="done"></label>
      <div class="cwhen"><span class="flbl">Reported</span><span id="c_atv">${d.atSet ? esc(when(d.reportedAt)) : `${esc(new Date(d.openedAt || Date.now()).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }))}, when this opened`}</span> <button type="button" class="linkb" id="c_atx">${d.atSet ? 'Use form time' : 'Change'}</button>
      <input id="c_at" type="datetime-local" class="${d.atSet ? '' : 'hidden'}" value="${esc(localInput(d.reportedAt || d.openedAt || new Date()))}"></div></div>
    <p class="evline" id="c_evl"></p>
    <details class="cmore"${d.more ? ' open' : ''}><summary>More details</summary>
      <label>Evacuation route<select id="c_evset"><option value="">Automatic, from the evacuation plans</option><option value="yes"${d.evacSet === 'yes' ? ' selected' : ''}>Yes, it is an evacuation route</option><option value="no"${d.evacSet === 'no' ? ' selected' : ''}>No, not an evacuation route</option></select></label>
      <label>Detour<input id="c_detour" value="${esc(d.detour || '')}" placeholder="Leave blank to use the automatic detour"></label>
      <label>Notes<input id="c_note" value="${esc(d.note || '')}" placeholder="Barricades placed, water over road 18 in."></label>
      <p class="meta">${Number.isFinite(d.lat) ? `On the map at ${d.lat.toFixed(5)}, ${d.lon.toFixed(5)}. ` : ''}<button type="button" class="small ghost" id="c_move">${Number.isFinite(d.lat) ? 'Move on the map' : 'Place on the map'}</button></p>
    </details>
    <div class="btns"><button class="primary" id="c_save">${S.edit ? 'Save changes' : 'Add closure'}</button><button class="ghost" id="c_cancel">Cancel</button><span class="faint">Enter moves to the next box, then saves.</span></div>`;
  hints();
}
/** The placement and evacuation lines under the road boxes. */
function hints() {
  const d = S.draft; if (!d || !$('#c_where')) return;
  const w = $('#c_where');
  if (S.gLoad && !S.G) w.innerHTML = 'Loading the road list for suggestions and placing…';
  else if (Number.isFinite(d.lat)) w.innerHTML = `<span class="okl">On the map${d.where ? ` at ${esc(d.where)}` : ''}.</span>${d.placed === 'auto' ? ' Placed from the road and cross street.' : ''}`;
  else if (d.locMiss) w.innerHTML = `<span class="warnl">${esc(d.locMiss)}</span> Click the map to place it.`;
  else w.innerHTML = S.gErr ? `<span class="warnl">Road list unavailable (${esc(S.gErr)}).</span> Click the map to place it.` : 'Type the road and the cross street to place it, or click the map.';
  const ev = evacFlag({ ...d, incidentId: S.inc, evacSet: $('#c_evset')?.value ?? d.evacSet });
  $('#c_evl').innerHTML = ev.evacRoute ? `<span class="evr">Evacuation route</span>${ev.evacArea ? ` (${esc(ev.evacArea)})` : ''}. It goes to the top of the board.` : Number.isFinite(d.lat) ? 'Not on a planned evacuation route.' : '';
}
function readForm() {
  const v = (id) => $(`#${id}`)?.value.trim() ?? '';
  const d = S.draft, at = Date.parse($('#c_at').value);
  return { road: v('c_road'), limits: v('c_limits'), status: d.status || 'closed', dir: d.dir || 'both', reason: d.reason || '', source: d.source || '', reportedBy: v('c_by'),
    reportedAt: d.atSet && isFinite(at) ? new Date(at).toISOString() : d.reportedAt || d.openedAt || new Date().toISOString(),
    evacSet: $('#c_evset').value, detour: v('c_detour'), note: v('c_note'), more: $('.cmore')?.open || false, lat: d.lat ?? null, lon: d.lon ?? null };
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
  if (c && needsDetour(c) && !c.detourAuto) autoDetour(c, { quiet: true }).then(() => render());
}
function openForm(draft, edit = null) {
  if (!S.inc) return toast('Pick an incident first.', true);
  S.draft = { openedAt: new Date().toISOString(), ...draft }; S.edit = edit; render(); $('#form').scrollIntoView({ block: 'nearest' }); $('#c_road')?.focus();
  const c = Number.isFinite(draft.lat) ? [draft.lon, draft.lat] : center();
  loadRoads(c[1], c[0]);
}

// ── road network: suggestions, placing, detours ─────────────────────────
const SIGN_COLOR = { 'W20-3': '#ff9f1c', 'M4-9': '#ff9f1c', 'M4-8a': '#ffd166', 'R11-2': '#ff3b5c' };
function center() {
  const i = inc();
  if (i && Number.isFinite(i.lat) && Number.isFinite(i.lon)) return [i.lon, i.lat];
  const c = map.getCenter(); return [c.lng, c.lat];
}
/** Download the roads around a point once (about 6 miles out), and again only for a point outside them. */
function loadRoads(lat, lon) {
  if (S.G && covers(S.G, lon, lat, 800)) return Promise.resolve(S.G);
  if (S.gLoad) return S.gLoad;
  S.gErr = ''; hints();
  S.gLoad = fetchRoadGraph(lat, lon, 10000).then(G => {
    S.G = G; S.gLoad = null;
    const prev = all().flatMap(c => [c.road, (c.limits || '').replace(/^(at|near)\s+/i, '')]).filter(Boolean);
    $('#roadNames').innerHTML = [...new Set([...prev, ...roadNames(G)])].map(n => `<option value="${esc(n)}">`).join('');
    tryLocate(); hints(); return G;
  }).catch(err => { S.gLoad = null; S.gErr = err.message || 'download failed'; hints(); return null; });
  hints();
  return S.gLoad;
}
/** Place the draft where the road meets the cross street, unless someone placed it on the map. */
function tryLocate() {
  const d = S.draft; if (!d || !$('#c_road') || d.placed === 'map') return;
  const road = $('#c_road').value.trim(), cross = $('#c_limits').value.trim();
  if (!road || !cross) return;
  if (!S.G) { if (!S.gLoad) loadRoads(center()[1], center()[0]); return; }
  const near = Number.isFinite(d.lat) ? [d.lon, d.lat] : center();
  const L = locate(S.G, road, cross, near);
  if (L) {
    $('#c_road').value = L.road;
    if (cross.replace(/^(at|near)\s+/i, '') === $('#c_limits').value.trim().replace(/^(at|near)\s+/i, '') && !/\b(and|between)\b|&/i.test(cross)) $('#c_limits').value = L.cross;
    Object.assign(S.draft, { road: L.road, limits: $('#c_limits').value, lat: L.lat, lon: L.lon, where: L.label, placed: 'auto', locMiss: '' }); map.flyTo({ center: [L.lon, L.lat], zoom: Math.max(map.getZoom(), 14) }); endPlace(); }
  else S.draft.locMiss = `Could not find where ${road} meets ${cross} in the downloaded roads.`;
  hints(); drawMap();
}
/** A map click: put the closure there and read the road and cross street from the map. */
function placeAt(lat, lon) {
  S.draft = { ...S.draft, ...($('#c_road') ? readForm() : {}), lat: +lat.toFixed(6), lon: +lon.toFixed(6), placed: 'map', locMiss: '', where: '' };
  const fill = (G) => {
    const r = G && roadAt(G, lon, lat, 80); if (!r || !S.draft) return;
    S.draft.where = [r.road, r.cross].filter(Boolean).join(' near ');
    const set = (id, v) => { const el = $(`#${id}`); if (el && !el.value.trim() && v) el.value = v; };
    set('c_road', r.road); set('c_limits', r.cross);
    renderForm();
  };
  endPlace(); renderForm(); drawMap();
  if (S.G && covers(S.G, lon, lat, 200)) fill(S.G); else loadRoads(lat, lon).then(fill);
}
/** Work out the detour and sign locations for a closure and keep them on it. */
async function autoDetour(c, { quiet = false } = {}) {
  if (!c || !Number.isFinite(c.lat) || !['closed', 'restricted'].includes(c.status)) return;
  const G = await loadRoads(c.lat, c.lon);
  if (!G) { if (!quiet) toast(`No detour: the road network could not be downloaded (${esc(S.gErr)}).`, true); return; }
  const D = planDetour(G, c, activeClosures(c.incidentId));
  const cur = store.get('closures', c.id); if (!cur) return;
  store.put('closures', { id: c.id, detourAuto: D.error ? { error: D.error, at: new Date().toISOString() } : D, detourFor: `${c.lat},${c.lon},${c.dir || 'both'},${c.road}` });
  if (!D.error && !cur.detour) store.put('log', { incidentId: c.incidentId, kind: 'action', text: `Detour worked out for road closure ${c.n} (${placeOf(c)}): ${D.text}. ${D.signs.length} sign locations listed on the Road Closures board.`, at: new Date().toISOString(), from: me() || '', fromPosition: who().position, auto: true, closureId: c.id, exercise: !!c.exercise });
  if (!quiet) toast(D.error ? esc(D.error) : `Detour for closure ${c.n} worked out.`, !!D.error);
}
const needsDetour = (c) => Number.isFinite(c.lat) && ['closed', 'restricted'].includes(c.status) && c.detourFor !== `${c.lat},${c.lon},${c.dir || 'both'},${c.road}`;
function detourHTML(c) {
  const a = c.detourAuto, act = c.status !== 'reopened';
  let h = c.detour ? `<p><b>Detour:</b> ${esc(c.detour)}${a?.text ? ' <span class="faint">(set by hand)</span>' : ''}</p>` : '';
  if (!act) return h;
  if (a?.text) h += `${c.detour ? '<p class="meta"><b>Automatic:</b> ' : '<p><b>Detour:</b> '}${esc(a.text)}.</p>
    <details class="signs"><summary>Recommended sign locations (${a.signs.length})</summary><ol>${a.signs.map(x => `<li><b>${esc(x.code)}</b> ${esc(x.text)}</li>`).join('')}</ol>
    <p class="hint">Worked out from OpenStreetMap roads: shortest open route between the intersections on each side, with other closures avoided. Signs follow MUTCD Part 6 (R11-2 Road Closed, W20-3 Road Closed Ahead, M4-9 Detour arrow, M4-8a End Detour). Confirm the route can take the traffic, and the sign plan with TxDOT or the road owner's traffic engineer.</p></details>`;
  else if (a?.error) h += `<p class="meta"><span class="warnl">No automatic detour:</span> ${esc(a.error)}</p>`;
  else if (Number.isFinite(c.lat) && ['closed', 'restricted'].includes(c.status)) h += `<p class="meta">${S.gLoad ? 'Working out the detour…' : 'No detour yet.'}</p>`;
  if (Number.isFinite(c.lat) && ['closed', 'restricted'].includes(c.status)) h += '<div class="btns"><button class="small ghost" data-x="detour">Work out the detour again</button></div>';
  return h;
}

// ── events ──────────────────────────────────────────────────────────────
$('#inc').addEventListener('change', (e) => { S.inc = e.target.value; S.sel = null; S.draft = null; syncEvac(S.inc); store.saveSettings({ lastIncident: S.inc }); const u = new URL(location.href); u.searchParams.set('incident', S.inc); history.replaceState(null, '', u); render(); drawMap(true); });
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
  const ch = e.target.closest('.qc');
  if (ch) {
    const fld = ch.parentElement.dataset.f, v = ch.dataset.v, cur = S.draft[fld];
    const nv = cur === v && (fld === 'reason' || fld === 'source') ? '' : v;
    S.draft[fld] = nv;
    for (const b of ch.parentElement.children) { b.classList.toggle('on', b.dataset.v === nv); b.setAttribute('aria-pressed', b.dataset.v === nv); }
    return;
  }
  if (e.target.id === 'c_atx') { S.draft = { ...S.draft, ...readForm() }; S.draft.atSet = !S.draft.atSet; if (!S.draft.atSet) S.draft.reportedAt = null; renderForm(); if (S.draft.atSet) $('#c_at').focus(); return; }
  if (e.target.id === 'c_move') { S.draft = { ...S.draft, ...readForm() }; startPlace(); toast('Click the map where the road is closed.'); }
  else if (e.target.id === 'c_cancel') { S.draft = null; S.edit = null; endPlace(); render(); }
  else if (e.target.id === 'c_save') {
    if (!needMe()) return;
    try {
      const v = readForm(); delete v.more;
      const c = S.edit ? saveClosure({ id: S.edit, ...v }, who()) : saveClosure({ incidentId: S.inc, ...v, fieldReportId: S.draft.fieldReportId || null }, who());
      if (S.draft.fieldReportId) store.put('reports', { id: S.draft.fieldReportId, roadBoard: c.id });
      toast(S.edit ? `Closure ${c.n} saved.` : `Closure ${c.n} added and logged.${Number.isFinite(c.lat) ? '' : ' Place it on the map so evacuation routing avoids it.'}`);
      S.draft = null; S.edit = null; S.sel = c.id; endPlace(); render();
      if (needsDetour(c)) autoDetour(c, { quiet: true }).then(() => render());
    } catch (err) { toast(esc(err.message), true); }
  }
});
$('#form').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.target.tagName !== 'INPUT' || e.isComposing) return;
  e.preventDefault();
  if (e.target.id === 'c_road') { tryLocate(); $('#c_limits').focus(); }
  else if (e.target.id === 'c_limits') { tryLocate(); $('#c_by').focus(); }
  else $('#c_save').click();
});
$('#form').addEventListener('change', (e) => {
  if (e.target.id === 'c_road' || e.target.id === 'c_limits') tryLocate();
  if (e.target.id === 'c_evset') hints();
  if (e.target.id === 'c_at') S.draft.reportedAt = new Date(Date.parse(e.target.value) || Date.now()).toISOString();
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
  else if (x === 'detour') { e.target.disabled = true; e.target.textContent = 'Working…'; autoDetour(c).then(() => render()); }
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
for (const c of ['closures', 'incidents', 'reports', 'areas']) store.on(c, () => { if (c === 'incidents') renderIncidents(); if (c === 'areas' && S.inc) syncEvac(S.inc); if (!$('#form').contains(document.activeElement)) render(); else drawMap(); });

// ── start ───────────────────────────────────────────────────────────────
const q = new URLSearchParams(location.search);
S.inc = q.get('incident') || store.settings().lastIncident || null;
renderIncidents(); if (S.inc) syncEvac(S.inc); render();
