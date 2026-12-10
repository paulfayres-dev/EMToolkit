// Evacuation & Shelter (ESF 1, 6, 13) and public warning (ESF 15) for any
// incident. Works from protective action areas (areas.js), whatever made
// them: the hazmat model, a fire perimeter, a flood, or a shape drawn here.
/* global maplibregl */
import * as store from './store.js';
import { esc } from './store.js';
import { mountShell } from './shell.js';
import { currentUser, setCurrentUser, directory, positionOf } from './messaging.js';
import { buildStyle } from './mapview.js';
import { makeLocalFrame, haversine } from './geo.js';
import { ACTIONS, STATUSES, SOURCES, areasOf, saveArea, setStatus, polygonOf, bbox, sqMiles, contains, hazardFromAreas } from './areas.js';
import { fetchRoadGraph, classifyGraph, areaPlan, shelterRoutes, allocateShelters, describePath, googleMapsLink, snap, covers } from './evac.js';
import { loadFacilities, catOf, onFacilities, autoSync } from './facilities.js';
import { attachAddFacility } from './addfacility.js';
import { checkMessage, buildCAP, alertPolygon } from './warning.js';
import { areaMessages, hazardFor } from './areawarn.js';
import { agency, saveAgency } from './agency.js';
import { workflowHTML } from './esf.js';
import { activeClosures, blockClosures } from './closures.js';
import { when, zoneAbbr } from './when.js';
import { phoneInput, readPhone, fmtPhone } from './phone.js';
import { addBoundaries, BOUNDARY_GROUPS, layerPanel } from './maplayers.js';

mountShell({ module: 'evac' });
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const EMPTY = { type: 'FeatureCollection', features: [] };
const S = { inc: null, sel: null, draw: null, warn: false, busy: false, msgs: null };
function toast(msg, err, ms = 4500) { const t = $('#toast'); t.innerHTML = msg; t.classList.toggle('err', !!err); t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), ms); }
const me = () => currentUser();
const who = () => ({ by: me(), position: positionOf(me(), S.inc) || '' });
const needMe = () => { if (me()) return true; toast('Type your name in "You are" first, so the decision is credited to you.', true); $('#me').focus(); return false; };
const mi = (m) => { const v = m / 1609.344; return `${v < 10 ? v.toFixed(1) : Math.round(v)} mi`; };
const mins = (s) => s < 3600 ? `${Math.max(1, Math.round(s / 60))} min` : `${Math.floor(s / 3600)} h ${Math.round(s % 3600 / 60)} min`;
const pubTime = (d) => `${d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })} ${zoneAbbr(d)}`;
const pubTimeEs = (d) => `${d.toLocaleTimeString('es-US', { hour: 'numeric', minute: '2-digit' })} ${zoneAbbr(d)}`;

const incs = () => store.list('incidents').sort((a, b) => (a.status === 'closed') - (b.status === 'closed') || b.updatedAt.localeCompare(a.updatedAt));
const inc = () => S.inc && store.get('incidents', S.inc);
const areas = () => S.inc ? areasOf(S.inc) : [];
const sel = () => S.sel && store.get('areas', S.sel);
const centerOf = (g) => { const b = bbox([g]); return b ? [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2] : null; };

// ── map ─────────────────────────────────────────────────────────────────
const map = new maplibregl.Map({ container: 'map', style: buildStyle('dark'), center: [-96.8, 32.8], zoom: 9, attributionControl: { compact: true } });
map.addControl(new maplibregl.NavigationControl({ showCompass: true }), 'top-right');
map.addControl(new maplibregl.ScaleControl({ unit: 'imperial' }), 'bottom-right');
let mapReady = false;
map.on('load', () => {
  for (const s of ['areas', 'corr', 'routes', 'pts', 'draw']) map.addSource(s, { type: 'geojson', data: EMPTY });
  map.addLayer({ id: 'area-fill', type: 'fill', source: 'areas', paint: { 'fill-color': ['get', 'color'], 'fill-opacity': ['case', ['get', 'lifted'], 0.03, ['get', 'sel'], 0.22, 0.12] } });
  map.addLayer({ id: 'area-line', type: 'line', source: 'areas', filter: ['!', ['get', 'ordered']], paint: { 'line-color': ['get', 'color'], 'line-width': ['case', ['get', 'sel'], 3, 1.8], 'line-dasharray': [3, 2], 'line-opacity': ['case', ['get', 'lifted'], 0.4, 1] } });
  map.addLayer({ id: 'area-line-ord', type: 'line', source: 'areas', filter: ['get', 'ordered'], paint: { 'line-color': ['get', 'color'], 'line-width': ['case', ['get', 'sel'], 3.5, 2.4] } });
  map.addLayer({ id: 'corr', type: 'line', source: 'corr', layout: { 'line-cap': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': ['interpolate', ['linear'], ['get', 'f'], 0, 1.5, 1, 7], 'line-opacity': 0.85 } });
  map.addLayer({ id: 'routes', type: 'line', source: 'routes', layout: { 'line-cap': 'round' }, paint: { 'line-color': '#4cc9f0', 'line-width': 3, 'line-dasharray': [2, 1.2] } });
  map.addLayer({ id: 'pts', type: 'circle', source: 'pts', paint: { 'circle-radius': ['match', ['get', 'kind'], 'exit', 10, 'shel', 9, 4], 'circle-color': ['match', ['get', 'kind'], 'exit', '#2ee6a6', 'shel', '#4cc9f0', '#ffd166'], 'circle-stroke-color': '#04070b', 'circle-stroke-width': 2 } });
  map.addLayer({ id: 'pts-lbl', type: 'symbol', source: 'pts', layout: { 'text-field': ['get', 'label'], 'text-size': 11, 'text-font': ['Noto Sans Bold'], 'text-allow-overlap': true }, paint: { 'text-color': '#04070b' } });
  map.addLayer({ id: 'area-lbl', type: 'symbol', source: 'areas', layout: { 'text-field': ['get', 'label'], 'text-size': 12, 'text-font': ['Noto Sans Bold'] }, paint: { 'text-color': '#fff', 'text-halo-color': '#04070b', 'text-halo-width': 1.6 } });
  map.addLayer({ id: 'draw-line', type: 'line', source: 'draw', paint: { 'line-color': '#fff', 'line-width': 2, 'line-dasharray': [2, 2] } });
  map.addLayer({ id: 'draw-pt', type: 'circle', source: 'draw', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 4, 'circle-color': '#fff' } });
  addBoundaries(map, { before: 'area-fill' });
  LP = layerPanel(map, { key: 'evac', groups: [
    { id: 'areas', label: 'Protective action areas', swatch: '#ff9f1c', layers: ['area-fill', 'area-line', 'area-line-ord', 'area-lbl'], on: true },
    { id: 'corr', label: 'Evacuation corridors', swatch: '#2ee6a6', line: true, layers: ['corr'], on: true },
    { id: 'routes', label: 'Routes to shelters', swatch: '#4cc9f0', line: true, dash: true, layers: ['routes'], on: true },
    { id: 'pts', label: 'Exits and shelters', swatch: '#ffffff', layers: ['pts', 'pts-lbl'], on: true },
    ...BOUNDARY_GROUPS] });
  mapReady = true; drawMap(true);
});
let LP = null;
map.on('click', (e) => {
  if (S.draw) { S.draw.push([e.lngLat.lng, e.lngLat.lat]); drawSketch(); return; }
  const f = map.queryRenderedFeatures(e.point, { layers: ['area-fill'] })[0];
  if (f) select(f.properties.id);
});
map.on('dblclick', (e) => { if (S.draw) { e.preventDefault(); finishDraw(); } });
map.on('mouseenter', 'area-fill', () => { if (!S.draw) map.getCanvas().style.cursor = 'pointer'; });
map.on('mouseleave', 'area-fill', () => { if (!S.draw) map.getCanvas().style.cursor = ''; });

function drawMap(fit = false) {
  if (!mapReady) return;
  const list = areas();
  map.getSource('areas').setData({ type: 'FeatureCollection', features: list.map(a => ({ type: 'Feature', properties: { id: a.id, color: ACTIONS[a.action]?.color || '#ffd166', ordered: a.status === 'ordered', lifted: a.status === 'lifted', sel: a.id === S.sel, label: `${a.n}. ${a.name}` }, geometry: a.geometry })) });
  const p = sel()?.plan;
  map.getSource('corr').setData({ type: 'FeatureCollection', features: (p?.corridors || []).map(c => ({ type: 'Feature', properties: { f: c.f, color: c.color }, geometry: { type: 'LineString', coordinates: c.c } })) });
  map.getSource('routes').setData({ type: 'FeatureCollection', features: (p?.shelters || []).filter(x => x.coords?.length > 1).map(x => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: x.coords } })) });
  map.getSource('pts').setData({ type: 'FeatureCollection', features: [
    ...(p?.exits || []).map((x, k) => ({ type: 'Feature', properties: { kind: 'exit', label: String(k + 1) }, geometry: { type: 'Point', coordinates: [x.lon, x.lat] } })),
    ...(p?.shelters || []).map(x => ({ type: 'Feature', properties: { kind: 'shel', label: 'S' }, geometry: { type: 'Point', coordinates: [x.lon, x.lat] } })),
  ] });
  if (fit) fitTo(S.sel ? [sel()] : list);
  legend();
}
function fitTo(list) {
  const g = list.filter(Boolean).map(a => a.geometry);
  const p = sel()?.plan; const b = bbox(g);
  if (!b) { const i = inc(); if (i?.lat && i?.lon) map.jumpTo({ center: [i.lon, i.lat], zoom: 12 }); return; }
  const bb = [[b[0], b[1]], [b[2], b[3]]];
  for (const x of p?.shelters || []) { bb[0][0] = Math.min(bb[0][0], x.lon); bb[0][1] = Math.min(bb[0][1], x.lat); bb[1][0] = Math.max(bb[1][0], x.lon); bb[1][1] = Math.max(bb[1][1], x.lat); }
  map.fitBounds(bb, { padding: 60, maxZoom: 15, duration: 0 });
}
function legend() {
  $('#legend').innerHTML = `${Object.entries(ACTIONS).map(([, a]) => `<span><i style="background:${a.color}"></i>${esc(a.label)}</span>`).join('')}
    <span><i class="dash"></i>Proposed</span><span><i class="solid"></i>Ordered</span>${sel()?.plan ? '<span><i class="dot" style="background:#2ee6a6"></i>Exit (TCP)</span><span><i class="dot" style="background:#4cc9f0"></i>Shelter</span>' : ''}`;
}

// ── drawing an area ─────────────────────────────────────────────────────
function startDraw() {
  if (!S.inc) return toast('Pick an incident first.', true);
  S.draw = []; map.doubleClickZoom.disable(); map.getCanvas().style.cursor = 'crosshair';
  $('#drawBar').classList.remove('hidden'); $('#bDraw').classList.add('hidden'); drawSketch();
}
function drawSketch() {
  if (!mapReady) return;
  const d = S.draw || [];
  map.getSource('draw').setData({ type: 'FeatureCollection', features: [...d.map(p => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: p } })),
    ...(d.length > 1 ? [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: d.length > 2 ? [...d, d[0]] : d } }] : [])] });
  $('#drawMsg').textContent = d.length < 3 ? `Click the map to add corners (${d.length} so far, 3 or more). ` : `${d.length} corners. Double-click or Finish to close it. `;
}
function endDraw() {
  S.draw = null; map.doubleClickZoom.enable(); map.getCanvas().style.cursor = '';
  $('#drawBar').classList.add('hidden'); $('#bDraw').classList.remove('hidden'); drawSketch();
}
function finishDraw() {
  const pts = S.draw || [];
  if (pts.length < 3) return toast('An area needs at least 3 corners.', true);
  if (!needMe()) return;
  try {
    const a = saveArea({ incidentId: S.inc, action: $('#drawAct')?.value || 'evacuate', source: 'drawn', geometry: polygonOf(pts) }, who());
    endDraw(); select(a.id); toast(`${esc(a.name)} saved as proposed. Order it when the decision is made.`);
  } catch (e) { toast(esc(e.message), true); }
}

// ── panel ───────────────────────────────────────────────────────────────
function renderIncidents() {
  const list = incs();
  $('#inc').innerHTML = list.length ? list.map(i => `<option value="${i.id}"${i.id === S.inc ? ' selected' : ''}>${esc(i.name || 'Untitled incident')}${i.exercise ? ' (exercise)' : ''}${i.status === 'closed' ? ' (closed)' : ''}</option>`).join('') : '<option value="">No incidents yet</option>';
  if (!list.some(i => i.id === S.inc)) S.inc = list[0]?.id || null;
  $('#me').value = me() || '';
  $('#dirNames').innerHTML = directory().names.map(n => `<option>${esc(n)}</option>`).join('');
}
function render() {
  const i = inc();
  $('#flow').innerHTML = i ? workflowHTML(i, { esc, compact: true }) : '<p class="hint">Create an incident on the <a href="ops.html">Incident Log</a> first.</p>';
  const list = areas();
  if (S.sel && !list.some(a => a.id === S.sel)) S.sel = null;
  $('#areas').innerHTML = list.map(a => {
    const A = ACTIONS[a.action] || ACTIONS.evacuate;
    return `<button class="acard st-${a.status}${a.id === S.sel ? ' on' : ''}" data-sel="${a.id}" style="--c:${A.color}">
      <span class="an">${a.n}</span><span class="am"><b>${esc(a.name)}</b><span>${esc(A.label)} · ${sqMiles(a.geometry).toFixed(2)} sq mi${a.source && a.source !== 'drawn' ? ` · ${esc(SOURCES[a.source] || a.source)}` : ''}</span></span>
      <span class="ast ${a.status}">${esc(STATUSES[a.status]?.label || a.status)}</span></button>`;
  }).join('') || '';
  $('#areasHint').classList.toggle('hidden', list.length > 0 && !!S.sel);
  if (!$('#drawAct')) $('#drawBar').insertAdjacentHTML('afterbegin', `<select id="drawAct" aria-label="Action for the new area">${Object.entries(ACTIONS).map(([k, a]) => `<option value="${k}">${esc(a.label)}</option>`).join('')}</select>`);
  renderDetail();
  drawMap();
}
function select(id) { S.sel = id; S.warn = false; const u = new URL(location.href); id ? u.searchParams.set('area', id) : u.searchParams.delete('area'); history.replaceState(null, '', u); render(); drawMap(true); }

function renderDetail() {
  const a = sel(), el = $('#detail');
  if (!a) { el.innerHTML = ''; el.classList.add('hidden'); return; }
  el.classList.remove('hidden');
  const A = ACTIONS[a.action] || ACTIONS.evacuate, p = a.plan;
  const d = a.detail || {};
  const steer = steerIn(a);
  el.innerHTML = `
    <div class="evh"><h2>${a.n}. ${esc(a.name)}</h2><button class="small" data-x="zoom" title="Zoom the map to this area">Zoom</button></div>
    <div class="row two"><label>Name<input id="ar_name" value="${esc(a.name)}"></label>
      <label>Action<select id="ar_act"${a.status !== 'proposed' ? ' disabled title="Lift the order, or draw a new area, to change the action"' : ''}>${Object.entries(ACTIONS).map(([k, x]) => `<option value="${k}"${k === a.action ? ' selected' : ''}>${esc(x.label)}</option>`).join('')}</select></label></div>
    <p class="meta">${esc(STATUSES[a.status]?.label || a.status)}${a.orderedAt ? ` ${esc(when(a.orderedAt))}${a.orderedBy ? ` by ${esc(a.orderedBy)}` : ''}` : ''}${a.liftedAt ? `, lifted ${esc(when(a.liftedAt))}${a.liftedBy ? ` by ${esc(a.liftedBy)}` : ''}` : ''} · ${sqMiles(a.geometry).toFixed(2)} sq mi · ${esc(SOURCES[a.source] || a.source || '')}${d.chem ? ` (${esc(d.chem)}${d.zone ? `, ${esc(d.zone)}` : ''})` : ''}${steer.n ? ` · <span class="warnl">${steer.n} STEAR registrant${steer.n > 1 ? 's' : ''} inside (${steer.people} people)</span>` : ''}</p>
    <div class="row btns">
      ${a.status === 'proposed' ? `<button class="primary" data-x="order">Order ${a.action === 'evacuate' ? 'evacuation' : a.action === 'shelter' ? 'shelter in place' : 'advisory'}</button><button class="small" data-x="remove">Remove</button>` : ''}
      ${a.status === 'ordered' ? `<button data-x="lift">Lift</button>` : ''}
      ${a.status === 'lifted' ? `<button class="small" data-x="reorder">Order again</button>` : ''}
    </div>
    ${a.action === 'shelter' ? '<p class="hint">Shelter in place: no routes to plan. Warn the public to go and stay indoors.</p>' : `
    <h3>Routes and shelters</h3>
    <div class="row three"><label>People in the area<input id="ar_res" type="number" min="0" step="10" value="${a.population?.residents ?? ''}" placeholder="estimate"></label>
      <label>% to public shelter<input id="ar_pct" type="number" min="0" max="100" step="5" value="${a.population?.pct ?? 20}"></label>
      <div class="row btns" style="align-self:end"><button class="primary-soft" data-x="plan"${S.busy ? ' disabled' : ''}>${S.busy ? 'Planning…' : p ? 'Plan again' : 'Plan routes and shelters'}</button></div></div>
    ${p ? planHTML(p) : '<p class="hint">Downloads the roads around the area and routes everyone in it to the nearest safe road. Shelters come from the Facilities library in Hazmat Plume.</p>'}`}
    <h3>Public warning</h3>
    ${S.warn ? '<div id="warnBox"></div>' : `<div class="row btns"><button class="primary-soft" data-x="warn">Warn the public about this area</button></div>${warningsHTML(a)}`}`;
  if (S.warn) renderWarn(a);
}
function planHTML(p) {
  return `<p class="meta">Planned ${esc(when(p.at))}${p.by ? ` by ${esc(p.by)}` : ''}. Longest drive to safety ≈ ${mins(p.longest)}. ${Math.round(p.demand).toLocaleString('en-US')} to public shelter${p.demandAfn ? `, ${p.demandAfn} STEAR` : ''}.${p.unreached ? ` <span class="warnl">${p.unreached} road points could not reach safety.</span>` : ''}${p.blocked ? ` Routed around ${p.blocked} closed road${p.blocked === 1 ? '' : 's'} (<a href="roads.html?incident=${encodeURIComponent(S.inc)}">Road closures</a>).` : ''}</p>
    <table class="evt"><tr><th>Exit / TCP</th><th>Road</th><th>Share</th></tr>${p.exits.map((x, k) => `<tr data-fly="${x.lon},${x.lat}"><td>${k + 1}</td><td>${esc(x.name || 'unnamed road')}</td><td>${Math.round(x.share * 100)}%</td></tr>`).join('')}</table>
    ${p.shelters.length ? `<table class="evt"><tr><th>Shelter</th><th>Assigned / room</th><th>Route</th></tr>${p.shelters.map(x => `<tr data-fly="${x.lon},${x.lat}"><td>${esc(x.name)}${x.afn ? ' <span class="tag">accessible</span>' : ''}${x.pets ? ' <span class="tag">pets</span>' : ''}</td><td>${Math.round(x.gen + x.afnN)} / ${x.cap ?? '?'}</td><td>${x.len ? `from exit ${x.exitNo}: ${mi(x.len)}, ${mins(x.time)}${x.via?.length ? ` via ${esc(x.via.slice(0, 3).join(', '))}` : ''}${x.link ? ` · <a href="${esc(x.link)}" target="_blank" rel="noopener">Directions</a>` : ''}` : 'no route'}</td></tr>`).join('')}</table>`
      : '<p class="hint warnl">No shelters outside the area within reach. Add shelters on the Facilities page or with + Facility on the map (category Shelter), then plan again.</p>'}
    ${p.unmet > 0.5 || p.unmetAfn > 0.5 ? `<p class="warnl"><b>Shelter room short by ≈ ${Math.round(p.unmet + p.unmetAfn)}${p.unmetAfn > 0.5 ? ` (${Math.round(p.unmetAfn)} needing accessible space)` : ''}.</b> Open more shelters, or ask the EOC through <a href="${'resources.html?incident=' + encodeURIComponent(S.inc)}">Resource Requests</a>.</p>` : ''}`;
}
function warningsHTML(a) {
  const w = store.list('log', x => x.incidentId === S.inc && x.kind === 'warning' && x.areaId === a.id).sort((x, y) => y.at.localeCompare(x.at));
  return w.length ? `<ul class="wlist">${w.map(x => `<li><b>${esc(when(x.at))}</b> ${esc(x.channels?.join(', ') || '')}${x.from ? ` · ${esc(x.from)}` : ''}</li>`).join('')}</ul>` : '';
}
function steerIn(a) {
  const s = loadFacilities().filter(f => f.cat === 'steer' && isFinite(f.lat) && contains(a.geometry, f.lon, f.lat));
  return { n: s.length, people: s.reduce((t, f) => t + (+f.pop || 1), 0), list: s };
}

// ── routes and shelters ─────────────────────────────────────────────────
async function plan(a) {
  if (S.busy) return;
  const c = centerOf(a.geometry); if (!c) return;
  const f0 = makeLocalFrame(c[1], c[0]);
  const b = bbox([a.geometry]);
  const half = Math.hypot(...f0.toENU(b[2], b[3]).map((v, i) => v - f0.toENU(b[0], b[1])[i])) / 2;
  const others = areas().filter(x => x.id !== a.id && x.status !== 'lifted' && x.action !== 'warn');
  const outside = (f) => !contains(a.geometry, f.lon, f.lat) && !others.some(x => contains(x.geometry, f.lon, f.lat));
  const shel = loadFacilities().filter(f => isFinite(f.lat) && isFinite(f.lon) && catOf(f.cat).refuge && outside(f))
    .map(f => ({ f, d: haversine(c[1], c[0], f.lat, f.lon) })).filter(x => x.d < 20000).sort((x, y) => x.d - y.d);
  const R = Math.min(20000, Math.ceil(Math.max(half + 3000, (shel[Math.min(2, shel.length - 1)]?.d || 0) + 1500) / 1000) * 1000);
  S.busy = true; renderDetail();
  try {
    toast(`Downloading roads within ${mi(R)} of the area…`, false, 60000);
    const G = await fetchRoadGraph(c[1], c[0], R);
    if (G.nodes < 2) throw new Error('No roads found around the area.');
    const H = hazardFromAreas([a]);
    const C = classifyGraph(G, H);
    const blocked = blockClosures(G, C, activeClosures(a.incidentId));
    const X = areaPlan(G, C, H, { buffer: 250, maxExits: 8 });
    if (X.empty) throw new Error('No roads lie inside the area, so there is nothing to route.');
    if (X.error) throw new Error(X.error);
    const sh = [];
    for (const s of shel) { if (!covers(G, s.f.lon, s.f.lat)) continue; const sn = snap(G, s.f.lon, s.f.lat); if (sn && sn.d < 1000 && C.ncat[sn.i] === 0) sh.push({ f: s.f, node: sn.i }); }
    const SR = shelterRoutes(G, C, X.exits, sh.map(x => x.node));
    const residents = +$('#ar_res')?.value || 0, pct = Math.min(100, Math.max(0, +($('#ar_pct')?.value ?? 20)));
    const demandGen = residents * pct / 100;
    const shareSum = X.exits.reduce((t, x) => t + x.share, 0) || 1;
    const demand = X.exits.map((x, k) => ({ exitIdx: k, people: demandGen * x.share / shareSum, afn: false }));
    const st = steerIn(a);
    for (const r of st.list) {
      let best = 0, bd = Infinity;
      X.exits.forEach((x, k) => { const dd = haversine(r.lat, r.lon, x.lat, x.lon); if (dd < bd) { bd = dd; best = k; } });
      demand.push({ exitIdx: best, people: +r.pop || 1, afn: true });
    }
    const alloc = allocateShelters(demand, sh.map((x, k) => ({ cap: x.f.pop ?? Infinity, afn: !!x.f.afn, costs: SR[k]?.costs || X.exits.map(() => Infinity) })));
    const r5 = (v) => Math.round(v * 1e5) / 1e5;
    const shelters = sh.map((x, k) => {
      const r = SR[k], d = r ? describePath(G, C, H, { edges: r.edges }, null, [x.f.lon, x.f.lat]) : null;
      return { id: x.f.id, name: x.f.name, addr: x.f.addr || '', afn: !!x.f.afn, pets: !!x.f.pets, cap: x.f.pop ?? null, lon: x.f.lon, lat: x.f.lat,
        gen: alloc.assigned[k].gen, afnN: alloc.assigned[k].afn, exitNo: r ? X.exits.indexOf(r.exit) + 1 : null,
        len: d?.length || 0, time: d?.time || 0, via: d?.via || [], link: d ? googleMapsLink(d.coords) : null, coords: d ? d.coords.map(q => [r5(q[0]), r5(q[1])]) : [] };
    }).filter(x => x.gen + x.afnN > 0.5 || x.len).slice(0, 12);
    const corridors = X.corridors.sort((p, q) => q.f - p.f).slice(0, 4000).map(k => { const u = G.from[k.e], v = G.to[k.e]; return { c: [[r5(G.lons[u]), r5(G.lats[u])], [r5(G.lons[v]), r5(G.lats[v])]], f: Math.round(k.f * 100) / 100, color: k.cat ? H.cats[k.cat].color : '#2ee6a6' }; });
    const p = { at: new Date().toISOString(), by: me() || '', R, residents, pct, demand: demandGen, demandAfn: st.people, longest: X.longest, origins: X.origins, unreached: X.unreached, blocked,
      exits: X.exits.map(x => ({ name: x.name || '', lon: r5(x.lon), lat: r5(x.lat), share: x.share })), shelters, unmet: alloc.unmet, unmetAfn: alloc.unmetAfn, corridors };
    store.put('areas', { id: a.id, plan: p, population: { ...(a.population || {}), residents: residents || a.population?.residents || null, pct } });
    store.put('log', { incidentId: S.inc, kind: 'action', text: `Evacuation routes planned for ${a.name}: ${p.exits.length} exit${p.exits.length === 1 ? '' : 's'} (traffic control points), ${shelters.length} shelter${shelters.length === 1 ? '' : 's'}${p.unmet + p.unmetAfn > 0.5 ? `, shelter room short by about ${Math.round(p.unmet + p.unmetAfn)}` : ''}.`, at: p.at, from: me() || '', fromPosition: who().position, auto: true, areaId: a.id, exercise: !!a.exercise });
    toast(`Plan: ${p.exits.length} exit${p.exits.length === 1 ? '' : 's'}, ${shelters.length} shelter${shelters.length === 1 ? '' : 's'}.`);
  } catch (e) { console.error(e); toast(esc(e.message || 'Planning failed.'), true, 8000); }
  finally { S.busy = false; render(); drawMap(true); }
}

// ── public warning ──────────────────────────────────────────────────────
const W_KINDS = [['wea90', 'Wireless Emergency Alert, 90 characters', 90], ['wea360', 'Wireless Emergency Alert, 360 characters', 360], ['wea360es', 'WEA 360, español', 360, true],
  ['full', 'Full message: EAS, radio, press release, website', 1800], ['fullEs', 'Mensaje completo, español', 1800, true], ['social', 'Social media post', 280]];
const CHANNELS = ['WEA', 'EAS', 'Social media', 'Website', 'Press release', 'Door to door', 'Phone / text system'];
function placeDefaults(a) {
  const i = inc() || {};
  const town = i.city || (i.county ? `${i.county} County` : '');
  return { place: a.place || [a.name, town].filter(Boolean).join(', '), placeShort: a.placeShort || town || a.name };
}
function renderWarn(a) {
  const ag = agency(), pd = placeDefaults(a);
  const code = a.action === 'evacuate' ? 'EVI' : a.action === 'shelter' ? 'SPW' : 'CDW';
  $('#warnBox').innerHTML = `
    <p class="hint">Drafts from this area, following warning research: the source, the hazard and why it matters, where, what to do and how, and until when, in plain words. Edit freely; the checks update as you type.</p>
    <div class="row two"><label>Issuing agency<input id="wAg" value="${esc(ag.name || '')}" placeholder="Kaufman County Office of Emergency Management"></label><label>Short name (90-character alerts)<input id="wAgS" value="${esc(ag.short || '')}" placeholder="Kaufman Co OEM"></label></div>
    <div class="row two"><label>Info link<input id="wUrl" value="${esc(ag.url || '')}" placeholder="kaufmancounty.net/alerts"></label><label>Phone for help${phoneInput('wPh', ag.phone || '', { placeholder: '10 digits, or 911' })}</label></div>
    <div class="row three"><label>Location (names people know)<input id="wPl" value="${esc(pd.place)}"></label><label>Short location<input id="wPlS" value="${esc(pd.placeShort)}"></label><label>In effect for (hours)<input id="wHrs" type="number" min="0.5" step="0.5" value="${a.action === 'warn' ? 6 : 4}"></label></div>
    <div id="wOut"></div>
    <h3>CAP alert for IPAWS</h3>
    <div class="row three"><label>Status<select id="wStat"><option>Exercise</option><option>Test</option><option>Actual</option></select></label>
      <label>Event code (SAME)<select id="wCode">${[['EVI', 'Evacuation immediate'], ['SPW', 'Shelter-in-place warning'], ['CDW', 'Civil danger warning'], ['HMW', 'Hazardous materials warning'], ['FRW', 'Fire warning'], ['CEM', 'Civil emergency message']].map(([k, t]) => `<option value="${k}"${k === code ? ' selected' : ''}>${k}: ${t}</option>`).join('')}</select></label>
      <label>Sender ID<input id="wSender" value="${esc(ag.sender || '')}" placeholder="your IPAWS COG sender"></label></div>
    <div class="row btns"><button class="primary-soft" id="wCap">Download CAP 1.2 XML</button><button id="wAll">Copy all messages</button><button class="small" id="wClose">Close</button></div>
    <p class="hint">The CAP file carries the English and Spanish texts, both WEA lengths, the expiry and the area's outline (plus 200 m, at most 100 points). It is a draft: review it and send it from your IPAWS alerting software. Status starts as Exercise.</p>
    <div class="wsent"><b>When it has gone out</b><div class="chips">${CHANNELS.map(c => `<label class="chk"><input type="checkbox" data-ch="${esc(c)}"> ${esc(c)}</label>`).join('')}</div>
      <div class="row btns"><button class="primary" id="wSent">Mark as sent</button></div></div>
    ${warningsHTML(a)}`;
  if (inc()?.exercise) $('#wStat').value = 'Exercise';
  const save = () => saveAgency({ name: $('#wAg').value.trim(), short: $('#wAgS').value.trim(), url: $('#wUrl').value.trim(), phone: readPhone('wPh') });
  for (const id of ['#wAg', '#wAgS', '#wUrl', '#wPh', '#wPl', '#wPlS', '#wHrs']) $(id)?.addEventListener('change', () => { if (['#wAg', '#wAgS', '#wUrl', '#wPh'].includes(id)) save(); else if (id !== '#wHrs') store.put('areas', { id: a.id, place: $('#wPl').value.trim(), placeShort: $('#wPlS').value.trim() }); composeWarn(a); });
  $('#wSender').addEventListener('change', () => saveAgency({ sender: $('#wSender').value.trim() }));
  composeWarn(a);
}
function warnCtx(a) {
  const o = { agency: $('#wAg').value.trim() || 'Your agency', short: $('#wAgS').value.trim(), url: $('#wUrl').value.trim(), phone: fmtPhone(readPhone('wPh'), { national: true }), hours: +$('#wHrs').value || 4, place: $('#wPl').value.trim(), placeShort: $('#wPlS').value.trim() };
  const now = new Date(), until = new Date(now.getTime() + o.hours * 3600e3), next = new Date(now.getTime() + 30 * 60e3);
  const p = a.plan, d = a.detail || {};
  return { o, now, until, x: { agency: o.agency, agencyShort: o.short || o.agency, url: o.url, phone: o.phone, action: a.action, hazard: hazardFor(inc(), a),
    place: o.place || a.name, placeShort: o.placeShort || o.place || a.name, via: [...new Set((p?.exits || []).map(x => x.name).filter(Boolean))],
    shelters: (p?.shelters || []).filter(x => x.gen + x.afnN > 0.5).map(x => ({ name: x.name, addr: x.addr, afn: x.afn, pets: x.pets })),
    untilEn: pubTime(until), untilEs: pubTimeEs(until), untilShort: pubTime(until), issuedEn: pubTime(now), nextEn: pubTime(next), airborne: a.source === 'hazmat' || d.airborne || /hazmat|fire/i.test(inc()?.type || '') } };
}
function composeWarn(a) {
  const { o, x } = warnCtx(a);
  S.msgs = areaMessages(x);
  $('#wOut').innerHTML = W_KINDS.map(([k, t, lim]) => `<div class="wmsg"><div class="wm-h"><b>${t}</b><span class="hint" id="wc_${k}"></span><button class="small" data-copy="${k}">Copy</button></div>
    <textarea id="wt_${k}" rows="${k.startsWith('full') ? 9 : k === 'wea90' ? 2 : 4}">${esc(S.msgs[k])}</textarea><div class="wchk" id="wk_${k}"></div></div>`).join('');
  for (const [k, , lim, es] of W_KINDS) {
    const ta = $('#wt_' + k);
    const chk = () => {
      const items = checkMessage(ta.value, { kind: k, agency: x.agency, agencyShort: x.agencyShort, place: x.place, placeShort: x.placeShort, limit: lim < 1000 ? lim : null, es });
      $('#wk_' + k).innerHTML = items.map(([t, ok]) => `<span class="${ok ? 'ok' : 'bad'}">${ok ? '✓' : '✗'} ${esc(t)}</span>`).join('');
      $('#wc_' + k).textContent = `${ta.value.length}${lim < 1000 ? ` / ${lim}` : ''} chars`;
    };
    ta.addEventListener('input', chk); chk();
  }
  void o;
}
function currentMsgs() { const m = { ...S.msgs }; for (const [k] of W_KINDS) { const t = $('#wt_' + k); if (t) m[k] = t.value; } return m; }
function download(name, text, type) { const u = URL.createObjectURL(new Blob([text], { type })); const l = document.createElement('a'); l.href = u; l.download = name; l.click(); setTimeout(() => URL.revokeObjectURL(u), 2000); }
function capXML(a) {
  const { o, now, until, x } = warnCtx(a), msgs = currentMsgs();
  const ring = a.geometry.type === 'Polygon' ? a.geometry.coordinates[0] : a.geometry.coordinates.flatMap(p => p[0]);
  const c = centerOf(a.geometry), poly = alertPolygon(ring, makeLocalFrame(c[1], c[0]), 200);
  const code = $('#wCode').value;
  return buildCAP({ sender: $('#wSender').value || 'sender@example.gov', senderName: o.agency, status: $('#wStat').value, eventCode: code,
    event: { EVI: 'Evacuation Immediate', SPW: 'Shelter in Place Warning', CDW: 'Civil Danger Warning', HMW: 'Hazardous Materials Warning', FRW: 'Fire Warning', CEM: 'Civil Emergency Message' }[code],
    category: /fire/i.test(inc()?.type || '') ? 'Fire' : a.source === 'hazmat' ? 'CBRNE' : /flood|hurricane|tornado|severe|winter|earthquake/i.test(inc()?.type || '') ? 'Met' : 'Safety',
    sent: now, expires: until, msgs, areaDesc: `${x.place}: ${a.name}`.slice(0, 250), polygon: poly, web: o.url, contact: o.phone });
}

// ── events ──────────────────────────────────────────────────────────────
$('#inc').addEventListener('change', (e) => { S.inc = e.target.value; S.sel = null; store.saveSettings({ lastIncident: S.inc }); const u = new URL(location.href); u.searchParams.set('incident', S.inc); u.searchParams.delete('area'); history.replaceState(null, '', u); render(); drawMap(true); });
$('#me').addEventListener('change', (e) => setCurrentUser(e.target.value.trim()));
$('#bDraw').addEventListener('click', startDraw);
$('#bDrawDone').addEventListener('click', finishDraw);
$('#bImport').addEventListener('click', () => { if (!S.inc) return toast('Pick an incident first.', true); $('#fImport').click(); });
$('#fImport').addEventListener('change', async (e) => {
  const file = e.target.files[0]; e.target.value = ''; if (!file || !needMe()) return;
  try {
    const j = JSON.parse(await file.text());
    const feats = j.type === 'FeatureCollection' ? j.features : j.type === 'Feature' ? [j] : [{ type: 'Feature', properties: {}, geometry: j }];
    const polys = feats.filter(f => f?.geometry && /Polygon$/.test(f.geometry.type));
    if (!polys.length) throw new Error('No polygons in that file. Export the perimeter as GeoJSON polygons (WGS84).');
    const t = inc()?.type || '', src = /wildland|fire/i.test(t) ? 'wildfire' : /flood|hurricane/i.test(t) ? 'flood' : 'other';
    let last = null;
    for (const f of polys.slice(0, 20)) {
      const pr = f.properties || {};
      last = saveArea({ incidentId: S.inc, action: 'evacuate', source: src, name: String(pr.name || pr.NAME || pr.IncidentName || pr.poly_IncidentName || '').slice(0, 80) || undefined, geometry: f.geometry, detail: { file: file.name } }, who());
    }
    toast(`${polys.length > 20 ? 20 : polys.length} area${polys.length === 1 ? '' : 's'} imported as proposed evacuations. Change the action before ordering if needed.`);
    if (last) select(last.id);
  } catch (err) { toast(esc(err.message || 'Could not read that file.'), true, 7000); }
});
$('#bDrawUndo').addEventListener('click', () => { S.draw?.pop(); drawSketch(); });
$('#bDrawCancel').addEventListener('click', endDraw);
$('#areas').addEventListener('click', (e) => { const b = e.target.closest('[data-sel]'); if (b) select(b.dataset.sel === S.sel ? null : b.dataset.sel); });
$('#detail').addEventListener('change', (e) => {
  const a = sel(); if (!a) return;
  if (e.target.id === 'ar_name') { const v = e.target.value.trim(); if (v && v !== a.name) store.put('areas', { id: a.id, name: v }); }
  else if (e.target.id === 'ar_act') store.put('areas', { id: a.id, action: e.target.value, plan: e.target.value === 'shelter' ? null : a.plan });
  else if (e.target.id === 'ar_res' || e.target.id === 'ar_pct') store.put('areas', { id: a.id, population: { ...(a.population || {}), residents: $('#ar_res').value === '' ? null : +$('#ar_res').value, pct: +$('#ar_pct').value || 0 } });
});
$('#detail').addEventListener('click', (e) => {
  const a = sel(); if (!a) return;
  const fly = e.target.closest('[data-fly]');
  if (fly && !e.target.closest('a')) { const [lon, lat] = fly.dataset.fly.split(',').map(Number); map.flyTo({ center: [lon, lat], zoom: Math.max(map.getZoom(), 14) }); return; }
  const x = e.target.closest('[data-x]')?.dataset.x;
  if (x === 'zoom') fitTo([a]);
  else if (x === 'order' || x === 'reorder' || x === 'lift') {
    if (!needMe()) return;
    const note = x === 'lift' ? (prompt(`Lift the ${ACTIONS[a.action].label.toLowerCase()} for ${a.name}. Note for the log (optional):`) ?? null) : '';
    if (note === null) return;
    setStatus(a.id, x === 'lift' ? 'lifted' : 'ordered', { ...who(), note });
    toast(x === 'lift' ? `${esc(a.name)} lifted. Tell the public it is safe to return.` : `${esc(a.name)} ordered and logged.${a.action !== 'shelter' && !a.plan ? ' Next: plan routes and shelters.' : ' Next: warn the public.'}`);
  } else if (x === 'remove') {
    if (!confirm(`Remove ${a.name}? It was never ordered.`)) return;
    store.remove('areas', a.id); S.sel = null;
  } else if (x === 'plan') plan(a);
  else if (x === 'warn') { S.warn = true; renderDetail(); $('#warnBox')?.scrollIntoView({ block: 'start', behavior: 'smooth' }); }
  else if (e.target.id === 'wClose') { S.warn = false; renderDetail(); }
  else if (e.target.dataset.copy) navigator.clipboard?.writeText($('#wt_' + e.target.dataset.copy).value).then(() => toast('Copied.'));
  else if (e.target.id === 'wAll') { const m = currentMsgs(); navigator.clipboard?.writeText(['WEA 90', m.wea90, 'WEA 360', m.wea360, 'WEA 360 (español)', m.wea360es, 'Full message', m.full, 'Mensaje completo (español)', m.fullEs, 'Social media', m.social].join('\n\n')).then(() => toast('All messages copied.')); }
  else if (e.target.id === 'wCap') download(`${(a.name || 'area').replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-alert.cap.xml`, capXML(a), 'application/xml');
  else if (e.target.id === 'wSent') {
    if (!needMe()) return;
    const ch = $$('[data-ch]:checked').map(c => c.dataset.ch);
    if (!ch.length) return toast('Tick the channels it went out on.', true);
    const m = currentMsgs();
    S.warn = false;
    store.put('log', { incidentId: S.inc, kind: 'warning', text: `${ACTIONS[a.action].label} for ${a.name}, sent by ${ch.join(', ')}: "${m.wea360}"`, at: new Date().toISOString(), from: me(), fromPosition: who().position, areaId: a.id, channels: ch, messages: { wea90: m.wea90, wea360: m.wea360, wea360es: m.wea360es, social: m.social }, exercise: !!a.exercise });
    toast('Public warning logged on the incident.');
  }
});
// Shelters and STEAR counts come from the facilities register.
attachAddFacility(map, { defaultCat: 'shelter' });
onFacilities(() => { if (!S.warn) render(); });
autoSync();
for (const c of ['areas', 'incidents', 'log']) store.on(c, () => { if (S.warn && c === 'log') return; if (c === 'incidents') renderIncidents(); if (!S.warn || c !== 'areas') render(); });
document.addEventListener('keydown', (e) => { if (S.draw && e.key === 'Escape') endDraw(); if (S.draw && e.key === 'Enter') finishDraw(); });

const q = new URLSearchParams(location.search);
S.inc = q.get('incident') || store.settings().lastIncident || null;
renderIncidents();
S.sel = q.get('area');
render();
if (S.sel && q.get('warn') === '1') { S.warn = true; renderDetail(); }
