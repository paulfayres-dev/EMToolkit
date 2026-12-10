// PlumeScope — application controller.
import { mountShell } from './shell.js';
import * as store from './store.js';
import { saveArea, polygonOf } from './areas.js';
import { agency as agencyRec } from './agency.js';
import { currentUser } from './messaging.js';
import { phoneInput, readPhone, fmtPhone } from './phone.js';
import { CHEMICALS, findChemical, customChemical } from './chem/db.js';
import { pubchemLookup } from './chem/pubchem.js';
import { runScenario, HAZARDS } from './model/engine.js';
import { pasquillStability, solarAltitude, solarPosition, sunTimes, defaultMixingHeight, STABILITY_LABEL, ppmToMgm3 } from './model/atmosphere.js';
import { tankGeometry } from './model/source.js';
import { CONTAINERS, BREACHES, containerById, waterCapacity } from './containers.js';
import { memberSpecs, memberFromResult, ergPolys, parseImport, polysToENU, memberPolys, planningArea, distanceTable, downwindReach, tableCSV, PALETTE, PLANNING_NOTE } from './compare.js';
import { table1, table3, table2Text, searchTable1, ergDistances, ergReportSection, windBand, t3ContainerFor, T3_WIND, ERG_TABLES_META } from './erg.js';
import { vaporPressure, gasDensity } from './model/thermo.js';
import { fetchWeather, fetchNWS, geocode, reverseGeocode, siteTimeZone, directionSpread } from './weather.js';
import { zonedToDate, dateToZoned, startOfDayIn, tzAbbrev, deviceTimeZone } from './tz.js';
import { buildTerrain } from './terrain.js';
import { buildRoughness, uniformRoughness, ROUGHNESS_PRESETS } from './roughness.js';
import { MapView } from './mapview.js';
import { drawSeries, drawWindSpark } from './chart.js';
import { makeLocalFrame, compass, circle } from './geo.js';
import { initQty, getQ, setQ, setSystem, fmtDistance, fmtArea, fmtSpeed, fmtMass, fmtRate, fmtTemp, fmtPpm, fmtDuration } from './units.js';
import { ERG_WEB, ERG_GUIDES, ergIsolation, chemicalLinks, REG_LIBRARY, HAZARD_CLASSES, EMS_FIRE, IMDG_SEGREGATION_TERMS } from './refs.js';
import { METHODS_HTML } from './methods.js';
import { exportReport, exportGeoJSON, exportKML, exportPNG, download } from './export.js';
import { fetchRoadGraph, covers, snap, hazardField, classifyGraph, shortestPath, safeTest, describePath, googleMapsLink, areaPlan, shelterRoutes, allocateShelters } from './evac.js';
import { composeMessages, checkMessage, hazardWords, buildCAP, alertPolygon } from './warning.js';
import { FAC_CATS, catOf, loadFacilities, saveFacilities, mergeFacilities, newId, parseFacilityFile, fetchOSMFacilities, assessFacilities, rowStatus, publicName, facilityIconImages, facilitiesCSV, LIFELINES, lifelineOf, facilityDefaults, isSensitive, onFacilities, autoSync, syncText } from './facilities.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const COLORS = { red: '#ff3b5c', orange: '#ff9f1c', yellow: '#ffd60a' };

const S = {
  units: 'imperial',
  site: null,               // {lat, lon, label, elev}
  chem: null,
  srcType: 'tank',
  wxProvider: 'open-meteo', // 'open-meteo' | 'nws'
  wxRecords: null, wxIdx: 0, wxSource: null,
  levels: [],
  result: null, frame: null,
  env: { key: null, terrain: null, roughness: null },
  probe: null,
  mode: null,               // 'pick' | 'probe' | 'addfac'
  fac: loadFacilities(),    // the facilities register (this device's copy; shared with the agency when signed in)
  facCritOnly: false,       // impact list: critical facilities only
  facRows: [],
  routes: [], roadGraph: null, evacC: null, routeStart: null,
  evac: { dest: 'shelter', band: true, erg: true },
  plan: { pph: 2.6, pct: 20, residents: null }, planRes: null,
};

// ───────────────────────── init ─────────────────────────
initQty(document, 'metric', onInputChanged);
for (const [k, v] of Object.entries(ROUGHNESS_PRESETS)) $('#roughness').insertAdjacentHTML('beforeend', `<option value="${k}">${v.label}</option>`);

const mv = new MapView('map', { center: [-96.5, 37.5], zoom: 3.6, theme: 'dark', onStyle: () => {} });
const map = mv.map;
let srcMarker = null, probeMarker = null;
try { mv.setFacilityIcons(facilityIconImages()); } catch { map.once('style.load', () => mv.setFacilityIcons(facilityIconImages())); }

// card toggles
$$('.card h2').forEach(h => {
  h.insertAdjacentHTML('beforeend', '<span class="chev" aria-hidden="true"></span>');
  h.setAttribute('role', 'button'); h.tabIndex = 0;
  const tog = () => { h.parentElement.classList.toggle('open'); h.setAttribute('aria-expanded', h.parentElement.classList.contains('open')); };
  h.addEventListener('click', tog);
  h.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tog(); } });
});

// ── side columns: setup | map | results; each side collapses to a rail ──
const NARROW = 860;
function setCols(cols) {
  const b = document.body;
  if (cols.left != null) b.classList.toggle('hide-left', !cols.left);
  if (cols.right != null) b.classList.toggle('hide-right', !cols.right);
  // On phones only one sheet is open at a time so the map keeps its share of the screen.
  if (window.innerWidth <= NARROW) {
    if (cols.left) b.classList.add('hide-right');
    if (cols.right) b.classList.add('hide-left');
  }
  requestAnimationFrame(() => { map.resize(); });
}
$$('[data-collapse]').forEach(btn => btn.addEventListener('click', () => setCols({ [btn.dataset.collapse]: false })));
$$('[data-expand]').forEach(btn => btn.addEventListener('click', () => { btn.classList.remove('ping'); setCols({ [btn.dataset.expand]: true }); }));
function showResultsColumn() {
  const w = window.innerWidth;
  if (w <= NARROW) setCols({ right: true });
  else if (w < 1100 && !document.body.classList.contains('hide-left')) setCols({ left: false, right: true });
  else setCols({ right: true });
}
let lastNarrow = null;
function layoutForWidth() {
  const narrow = window.innerWidth <= NARROW;
  if (narrow === lastNarrow) return;
  lastNarrow = narrow;
  if (narrow) setCols({ left: true, right: false });
  else setCols({ left: true, right: !!S.result || window.innerWidth >= 1100 });
}
window.addEventListener('resize', layoutForWidth);
document.addEventListener('ps:glLost', () => toast('The browser reset the map graphics — restoring…', true));
document.addEventListener('ps:glRestored', () => { if (S.result) mv.showResult(S.result, S.frame, S.levels); });

// top bar
$$('[data-units]').forEach(b => b.addEventListener('click', () => setUnits(b.dataset.units)));
$$('[data-style]').forEach(b => b.addEventListener('click', () => {
  $$('[data-style]').forEach(x => x.classList.toggle('on', x === b));
  mv.setTheme(b.dataset.style);
}));
$('#btn3d').addEventListener('click', (e) => { const on = !mv.terrainOn; mv.toggle3D(on); e.currentTarget.classList.toggle('toggle', true); e.currentTarget.classList.toggle('on', on); });
$('#btnMethods').addEventListener('click', () => { $('#methodsBody').innerHTML = METHODS_HTML; openDrawer('methodsDrawer'); });
$('#btnReference').addEventListener('click', () => { renderReference(); openDrawer('refDrawer'); });
$('#btnScenarios').addEventListener('click', () => { renderScenarios(); openDrawer('scenDrawer'); });
$$('[data-close]').forEach(b => b.addEventListener('click', () => $('#' + b.dataset.close).classList.add('hidden')));
function openDrawer(id) { ['refDrawer', 'methodsDrawer', 'scenDrawer', 'facDrawer', 'warnDrawer'].forEach(d => $('#' + d).classList.toggle('hidden', d !== id)); }

function setUnits(u) {
  S.units = u;
  try { localStorage.setItem('plumescope:units', u); } catch { /* storage unavailable */ }
  $$('[data-units]').forEach(x => x.classList.toggle('on', x.dataset.units === u));
  setSystem(u);
  mv.units = u;
  mv.setScaleUnits(u);
  updateSummaries();
  if (S.result) { renderResults(); mv.showResult(S.result, S.frame, S.levels); }
  if (S.legend || S.ergOverlay) refreshLegend();
  renderFacSection(); if (!$('#facDrawer').classList.contains('hidden')) renderFacDrawer();
  updateHud();
}

function toast(msg, err = false, ms = 4200) {
  const t = $('#toast'); t.textContent = msg; t.classList.toggle('err', err); t.classList.remove('hidden');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.add('hidden'), ms);
}
function status(msg, busy = false) { const s = $('#status'); s.textContent = msg; s.classList.toggle('busy', busy); }

// ───────────────────────── 1. site ─────────────────────────
$('#btnSearch').addEventListener('click', doSearch);
$('#placeSearch').addEventListener('keydown', e => { if (e.key === 'Enter') doSearch(); });
async function doSearch() {
  const q = $('#placeSearch').value.trim(); if (!q) return;
  status('Searching…', true);
  try {
    const res = await geocode(q);
    if (res.length === 1 && /^-?\d/.test(q)) { setSite(res[0].lat, res[0].lon, res[0].label); $('#placeResults').innerHTML = ''; }
    else $('#placeResults').innerHTML = res.map((r, i) => `<div class="item" data-i="${i}">${esc(r.label)}</div>`).join('') || '<div class="hint">No matches.</div>';
    $$('#placeResults .item').forEach(el => el.addEventListener('click', () => { const r = res[+el.dataset.i]; setSite(r.lat, r.lon, r.label); $('#placeResults').innerHTML = ''; }));
    status('Ready');
  } catch (e) { status('Ready'); toast('Geocoding failed: ' + e.message, true); }
}
$('#btnLocate').addEventListener('click', () => {
  if (!navigator.geolocation) return toast('Geolocation is not available in this browser.', true);
  status('Locating…', true);
  navigator.geolocation.getCurrentPosition(p => { setSite(p.coords.latitude, p.coords.longitude); status('Ready'); },
    e => { status('Ready'); toast('Location unavailable: ' + e.message, true); }, { enableHighAccuracy: true, timeout: 12000 });
});
$('#btnPickSource').addEventListener('click', () => setMode(S.mode === 'pick' ? null : 'pick'));
['#lat', '#lon'].forEach(id => $(id).addEventListener('change', () => { const la = +$('#lat').value, lo = +$('#lon').value; if (isFinite(la) && isFinite(lo) && $('#lat').value && $('#lon').value) setSite(la, lo); }));
$('#timeMode').addEventListener('change', () => {
  const custom = $('#timeMode').value === 'custom';
  $('#whenWrap').classList.toggle('hidden', !custom);
  $('#tzWrap').classList.toggle('hidden', !custom);
  $('#btnTimeNow').classList.toggle('hidden', !custom);
  if (custom && !$('#when').value) { const d = new Date(); d.setMinutes(0, 0, 0); $('#when').value = dateToZoned(d, displayTZ()); }
  onTimeChanged();
});
$('#when').addEventListener('change', onTimeChanged);
$('#tz').addEventListener('change', onTimeChanged);
/** Zone used to read the date/time box and to display times: the site's zone (looked up when the
 *  site is set), the device's, or UTC. Falls back to the device zone until the site zone is known. */
function displayTZ() {
  const v = $('#tz').value;
  if (v === 'utc') return 'UTC';
  if (v === 'site' && S.site?.tz) return S.site.tz;
  return deviceTimeZone();
}
function updateTzHint() {
  const v = $('#tz').value, z = displayTZ(), t = incidentTime();
  $('#when').dataset.tz = z;
  $('#tzHint').textContent = v === 'site' && !S.site?.tz ? (S.site ? 'Looking up the site time zone… (using device zone)' : 'Set the site first')
    : `${z === 'UTC' ? 'UTC' : z.replace(/_/g, ' ')} (${tzAbbrev(z, t)})`;
  const o = $('#tz').options[0]; o.textContent = S.site?.tz ? `Site — ${S.site.tz.replace(/_/g, ' ')}` : 'Site time zone';
}
function onTimeChanged() { S.tlTime = null; updateTzHint(); updateSun(); updateStability(); updateSummaries(); autoWeather(); persist?.(); }
function fmtWhen(d, opts = { dateStyle: 'medium', timeStyle: 'short' }) { const z = displayTZ(); return `${d.toLocaleString([], { ...opts, hourCycle: 'h23', timeZone: z })} ${tzAbbrev(z, d)}`; }
// Public warnings keep the 12-hour clock the public reads; everything else is 24-hour.
function fmtPublic(d) { return `${d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: displayTZ() })} ${tzAbbrev(displayTZ(), d)}`; }
function fmtClock(d) { return `${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: displayTZ() })} ${tzAbbrev(displayTZ(), d)}`; }
/** Time the sun position and stability are computed for: a scrubbed forecast hour, else the incident time. */
function modelTime() { return S.tlTime || incidentTime(); }
function updateSun() {
  const el = $('#sunInfo');
  if (!S.site) { el.innerHTML = ''; return; }
  const t = modelTime();
  const { alt, az } = solarPosition(t, S.site.lat, S.site.lon);
  const st = sunTimes(t, S.site.lat, S.site.lon, startOfDayIn(t, displayTZ()));
  const day = alt > 0;
  const icon = day
    ? '<svg width="22" height="22" viewBox="0 0 24 24"><circle cx="12" cy="12" r="5" fill="#ffd60a"/><g stroke="#ffd60a" stroke-width="2" stroke-linecap="round"><path d="M12 1v3M12 20v3M1 12h3M20 12h3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/></g></svg>'
    : '<svg width="22" height="22" viewBox="0 0 24 24"><path d="M15 3a9 9 0 1 0 6 15.5A8 8 0 0 1 15 3z" fill="#9fb4ff"/></svg>';
  const pos = day ? `<b>Day</b> — sun ${alt.toFixed(0)}° above the horizon, bearing ${az.toFixed(0)}° (${compass(az)})`
    : alt > -6 ? `<b>Twilight</b> — sun ${(-alt).toFixed(1)}° below the horizon (treated as night)` : `<b>Night</b> — sun ${(-alt).toFixed(0)}° below the horizon`;
  const rs = st.rise || st.set ? ` · sunrise ${st.rise ? fmtClock(st.rise) : '—'}, sunset ${st.set ? fmtClock(st.set) : '—'}` : (alt > 0 ? ' · sun up all day' : ' · sun down all day');
  el.innerHTML = `${icon}<div>${pos}${rs}<br><span>for ${esc(fmtWhen(t))}${S.tlTime ? ' (forecast hour)' : ''}</span></div>`;
}
setInterval(() => { if ($('#timeMode').value !== 'custom' && !S.tlTime) { updateSun(); } }, 60000);
function incidentTime() {
  if ($('#timeMode').value !== 'custom' || !$('#when').value) return new Date();
  return zonedToDate($('#when').value, displayTZ());
}

function setMode(m) {
  S.mode = m;
  $('#btnPickSource').classList.toggle('on', m === 'pick');
  $('#btnProbe').classList.toggle('on', m === 'probe');
  $$('[data-addfac]').forEach(b => b.classList.toggle('on', m === 'addfac'));
  $('#evPick')?.classList.toggle('on', m === 'route');
  if (m !== 'route') S.routeStart = null;
  map.getCanvas().style.cursor = m ? 'crosshair' : '';
  if (m === 'addfac') toast('Click the map where the facility is.');
  if (m === 'pick') toast('Click the map to place the release point.');
  if (m === 'probe') toast(S.result?.kind === 'plume' ? 'Threat at point: click a location (a school, a berth, a building) to see the outdoor and indoor concentration over time there, the arrival time and the dose.' : 'Threat at point needs a toxic or flammable dispersion result — run the model first.', false, 6500);
}

async function setSite(lat, lon, label, { autoWx = true, tz = null } = {}) {
  const prevTz = S.site && Math.abs(S.site.lat - lat) < 0.5 && Math.abs(S.site.lon - lon) < 0.5 ? S.site.tz : null;
  S.site = { lat, lon, label: label || '', elev: null, tz: tz || prevTz || null };
  if (!S.site.tz) siteTimeZone(lat, lon).then(z => {
    if (!S.site || S.site.lat !== lat || S.site.lon !== lon) return;
    S.site.tz = z;
    if (!z) { updateTzHint(); $('#tzHint').textContent = 'Site time zone unavailable — using device zone'; return; }
    persist();
    if ($('#timeMode').value === 'custom' && $('#tz').value === 'site' && z !== deviceTimeZone()) onTimeChanged(); else { updateTzHint(); updateSun(); }
  });
  updateTzHint();
  $('#lat').value = lat.toFixed(5); $('#lon').value = lon.toFixed(5);
  if (!srcMarker) {
    const el = document.createElement('div'); el.className = 'src-marker';
    srcMarker = new maplibregl.Marker({ element: el, draggable: true }).setLngLat([lon, lat]).addTo(map);
    srcMarker.on('dragend', () => { const p = srcMarker.getLngLat(); setSite(p.lat, p.lng); });
  } else srcMarker.setLngLat([lon, lat]);
  if (map.getZoom() < 12) map.flyTo({ center: [lon, lat], zoom: 14.5, duration: 1600 });
  S.env.key = null; // invalidate terrain/buildings cache
  markDone(1);
  updateStability();
  updateSummaries();
  persist();
  if (S.fac.length) refreshFacilities();
  if (autoWx) autoWeather(0);
  updateSun();
  if (!label) reverseGeocode(lat, lon).then(t => { if (S.site && S.site.lat === lat) { S.site.label = t; $('#siteLabel').textContent = t; updateSummaries(); } });
  else $('#siteLabel').textContent = label;
  try {
    const t = await buildTerrain(lat, lon, 150);
    if (S.site && S.site.lat === lat) { S.site.elev = t.srcElev; $('#elev').value = S.units === 'imperial' ? `${Math.round(t.srcElev * 3.28084)} ft` : `${Math.round(t.srcElev)} m`; }
  } catch { $('#elev').value = 'n/a'; }
}

map.on('click', (e) => {
  if (S.mode === 'pick') { setSite(e.lngLat.lat, e.lngLat.lng); setMode(null); return; }
  if (S.mode === 'probe') { doProbe(e.lngLat); return; }
  if (S.mode === 'addfac') { setMode(null); openFacModal({ lat: e.lngLat.lat, lon: e.lngLat.lng }); return; }
  if (S.mode === 'route') { onRouteClick(e.lngLat); return; }
  const hit = map.getLayer('fac-icons') ? map.queryRenderedFeatures([[e.point.x - 6, e.point.y - 6], [e.point.x + 6, e.point.y + 6]], { layers: ['fac-icons'] })[0] : null;
  if (hit) facPopup(hit.properties.id);
});
map.on('mouseenter', 'fac-icons', () => { if (!S.mode) map.getCanvas().style.cursor = 'pointer'; });
map.on('mouseleave', 'fac-icons', () => { if (!S.mode) map.getCanvas().style.cursor = ''; });

// ───────────────────────── 2. weather ─────────────────────────
$('#windDir').addEventListener('input', () => { updateHud(); updateSummaries(); });
['#rh', '#cloud'].forEach(id => $(id).addEventListener('input', () => { updateStability(); updateSummaries(); }));
$('#stability').addEventListener('change', () => { updateStability(); updateSummaries(); });
function onInputChanged(id) {
  if (id === 'q_mix') S.mixManual = true;
  if (id === 'q_u10') { updateStability(); updateHud(); }
  if (['q_tD', 'q_tL'].includes(id)) markCustom();
  if (id === 'q_tHole' && !applyingPreset) { const b = BREACHES.find(x => Math.abs((x.d ?? -1) - getQ('q_tHole')) < 1e-4); $('#t_breach').value = b ? b.key : 'custom'; }
  if (id?.startsWith('q_t')) updateTankInfo();
  updateSummaries();
}

let wxTimer = null, wxSeq = 0;
function autoWeather(delay = 600) {
  clearTimeout(wxTimer);
  if (!S.site) return;
  wxTimer = setTimeout(() => loadWeather(S.wxProvider, { auto: true }), delay);
}
async function loadWeather(provider, { auto = false } = {}) {
  if (!S.site) return auto ? null : toast('Set the site location first.', true);
  const seq = ++wxSeq;
  const custom = $('#timeMode').value === 'custom';
  if (provider === 'nws') {
    status('Querying NWS…', true);
    try {
      const r = await fetchNWS(S.site.lat, S.site.lon, custom ? incidentTime() : null);
      if (seq !== wxSeq) return;
      S.wxProvider = 'nws'; S.wxRecords = null; S.tlTime = null;
      applyWx(r);
      $('#wxSpark').classList.add('hidden'); $('#timeline').classList.add('hidden');
      markWxButtons();
      status('NWS observation loaded');
    } catch (e) {
      if (seq !== wxSeq) return;
      status('Ready');
      toast('NWS: ' + e.message + (auto ? ' — switching back to Open-Meteo.' : ''), true, 7000);
      if (auto) { S.wxProvider = 'open-meteo'; return loadWeather('open-meteo', { auto }); }
    }
    return;
  }
  status('Fetching weather…', true);
  try {
    const w = await fetchWeather(S.site.lat, S.site.lon, incidentTime());
    if (seq !== wxSeq) return;
    S.wxProvider = 'open-meteo';
    S.wxRecords = w.records; S.wxSource = w.source;
    S.wxIdx = S.wxNearestIdx = w.records.indexOf(w.nearest);
    S.tlTime = null;
    applyWx(w.nearest);
    $('#wxSpark').classList.remove('hidden');
    drawSpark();
    setupTimeline();
    markWxButtons();
    status('Weather loaded');
  } catch (e) {
    if (seq !== wxSeq) return;
    status('Ready');
    toast('Open-Meteo weather unavailable (' + e.message + '). Try “Use NWS station” or enter conditions manually.', true, 8000);
  }
}
function markWxButtons() {
  $('#btnWx').classList.toggle('primary-soft', S.wxProvider === 'open-meteo');
  $('#btnNWS').classList.toggle('primary-soft', S.wxProvider === 'nws');
}
$('#btnWx').addEventListener('click', () => loadWeather('open-meteo'));
$('#btnNWS').addEventListener('click', () => loadWeather('nws'));
$('#wxSpark').addEventListener('click', (e) => {
  if (!S.wxRecords) return;
  const r = e.currentTarget.getBoundingClientRect();
  const i = Math.round((e.clientX - r.left - 6) / (r.width - 12) * (S.wxRecords.length - 1));
  S.wxIdx = Math.max(0, Math.min(S.wxRecords.length - 1, i));
  S.tlTime = S.wxIdx === S.wxNearestIdx ? null : S.wxRecords[S.wxIdx].time;
  applyWx(S.wxRecords[S.wxIdx]); updateSun(); drawSpark(); $('#tlRange').value = S.wxIdx;
});
function drawSpark() { drawWindSpark($('#wxSpark'), S.wxRecords, S.wxIdx, (v) => fmtSpeed(v, S.units)); }

function applyWx(r) {
  setQ('q_u10', r.u10);
  $('#windDir').value = Math.round(r.dirFrom);
  setQ('q_temp', r.tempC + 273.15);
  $('#rh').value = Math.round(r.rh ?? 50);
  $('#cloud').value = Math.round(r.cloud ?? 0);
  setQ('q_mix', r.mixHeight);
  S.mixManual = false;
  S.wxRecord = r;
  const t = fmtWhen(r.time);
  $('#wxSource').innerHTML = `<b>${esc(r.source)}</b> · ${t}${r.gust ? ` · gusts ${fmtSpeed(r.gust, S.units)}` : ''}${r.blh ? ` · boundary layer ${Math.round(r.blh)} m` : ''}${r.station ? ` · ${(Math.hypot(r.station.coords[0] - S.site.lon, (r.station.coords[1] - S.site.lat)) * 111).toFixed(0)} km away` : ''}`;
  updateStability();
  updateHud(); updateSummaries(); markDone(2);
}

function currentClass(timeOverride) {
  const manual = $('#stability').value;
  const u = getQ('q_u10') ?? 3;
  const when = timeOverride || modelTime();
  const alt = S.site ? solarAltitude(when, S.site.lat, S.site.lon) : 30;
  const auto = pasquillStability(u, alt, +$('#cloud').value || 0);
  return { cls: manual === 'auto' ? auto.cls : manual, basis: manual === 'auto' ? auto.basis : 'Manual override', alt, isDay: alt > 0 };
}
function updateStability(t) {
  const c = currentClass(t);
  $('#stabBasis').textContent = `${STABILITY_LABEL[c.cls]} — ${c.basis}`;
  // keep the class-default mixing height unless the user typed one or the weather model supplied one
  if (!S.wxRecord?.blh && !S.mixManual) setQ('q_mix', defaultMixingHeight(c.cls, c.isDay));
}

// ───────────────────────── 3. chemical ─────────────────────────
$('#chemSearch').addEventListener('input', () => {
  const q = $('#chemSearch').value;
  const res = q ? findChemical(q) : [];
  $('#chemResults').innerHTML = res.map(c => `<div class="item" data-id="${c.id}">${esc(c.name)}<span class="meta">UN${c.un} · ${c.cas}</span></div>`).join('')
    || (q ? `<div class="hint">Not in the starter library — try <b>PubChem</b>, or define a custom chemical.</div>` : '');
  $$('#chemResults .item').forEach(el => el.addEventListener('click', () => { selectChem(CHEMICALS.find(c => c.id === el.dataset.id)); $('#chemResults').innerHTML = ''; $('#chemSearch').value = ''; }));
});
$('#chemSearch').addEventListener('focus', () => {
  if ($('#chemSearch').value) return;
  $('#chemResults').innerHTML = CHEMICALS.map(c => `<div class="item" data-id="${c.id}">${esc(c.name)}<span class="meta">UN${c.un}</span></div>`).join('');
  $$('#chemResults .item').forEach(el => el.addEventListener('mousedown', () => { selectChem(CHEMICALS.find(c => c.id === el.dataset.id)); $('#chemResults').innerHTML = ''; }));
});
$('#chemSearch').addEventListener('blur', () => setTimeout(() => { if (!$('#chemSearch').value) $('#chemResults').innerHTML = ''; }, 200));
$('#btnPubchem').addEventListener('click', async () => {
  const q = $('#chemSearch').value.trim();
  if (!q) return toast('Type a chemical name or CAS number first.', true);
  status('Querying PubChem…', true);
  try {
    const p = await pubchemLookup(q);
    showCustomForm(p);
    status('PubChem result loaded — review before use');
  } catch (e) { status('Ready'); toast('PubChem lookup failed: ' + e.message, true); }
});
$('#lnkCustom').addEventListener('click', (e) => { e.preventDefault(); showCustomForm({}); });

function showCustomForm(p) {
  const f = $('#customForm');
  const field = (k, label, v, ph = '') => `<label>${label}<input data-k="${k}" value="${esc(v ?? '')}" placeholder="${ph}"></label>`;
  f.innerHTML = `
    ${p.cid ? `<div class="note info">PubChem CID <a href="${p.url}" target="_blank" rel="noopener">${p.cid}</a> · ${esc(p.formula)}. Parsed values are pre-filled where unambiguous — <b>verify every value</b>, and enter the missing ones (thermophysical data from Yaws/Perry's/NIST; AEGLs from EPA).</div>
      ${rawBlock('Boiling point', p.raw.boilingPoint)}${rawBlock('Flammable limits', p.raw.flammableLimits)}${rawBlock('AEGLs', p.raw.aegl)}${rawBlock('Density', p.raw.density)}${rawBlock('DOT guidance', p.raw.dot)}` : '<div class="note info">Enter the properties of the material. Leave fields blank where not applicable.</div>'}
    <div class="row two">${field('name', 'Name', p.name)}${field('cas', 'CAS', p.cas)}</div>
    <div class="row three">${field('un', 'UN/NA', p.un)}${field('erg', 'ERG guide', p.erg)}${field('mw', 'Mol. wt (g/mol)', p.mw)}</div>
    <div class="row three">${field('tb', 'Boiling pt (°C)', p.tb)}${field('hvap', 'ΔHvap (kJ/kg)', '', 'Trouton')}${field('rhol', 'Liquid ρ (kg/m³)', '', '1000')}</div>
    <div class="row three">${field('cpl', 'Liquid Cp (J/kg·K)', '', '2000')}${field('hc', 'ΔHc (MJ/kg)', '')}${field('gamma', 'γ = Cp/Cv', '', '1.2')}</div>
    <div class="row three">${field('lel', 'LEL (vol %)', p.lel)}${field('uel', 'UEL (vol %)', p.uel)}${field('idlh', 'IDLH (ppm)', '')}</div>
    <div class="row three">${field('aegl1', 'AEGL-1 60 min', '')}${field('aegl2', 'AEGL-2 60 min', '')}${field('aegl3', 'AEGL-3 60 min', '')}</div>
    <div class="row btns"><button id="customUse" class="primary-soft">Use this chemical</button><button id="customCancel">Cancel</button></div>`;
  f.classList.remove('hidden');
  $('#customCancel').onclick = () => f.classList.add('hidden');
  $('#customUse').onclick = () => {
    const v = {}; f.querySelectorAll('[data-k]').forEach(i => v[i.dataset.k] = i.value.trim());
    if (!v.mw || !v.tb) return toast('Molecular weight and boiling point are required.', true);
    const c = customChemical(v);
    if (p.cid) c.pubchem = p.url;
    selectChem(c); f.classList.add('hidden');
  };
}
function rawBlock(t, arr) { return arr?.length ? `<details class="advanced"><summary>${t} — PubChem text (${arr.length})</summary><ul class="notes">${arr.map(s => `<li>${esc(s)}</li>`).join('')}</ul></details>` : ''; }

function selectChem(c) {
  S.chem = c;
  renderChemCard();
  refreshHazards();
  updateTankInfo();
  markDone(3); updateSummaries(); persist();
}
function aeglText(c) { return c.aegl.map((v, i) => `AEGL-${i + 1} ${v == null ? 'NR' : v}`).join(' · '); }
function renderChemCard() {
  const c = S.chem; const el = $('#chemCard');
  if (!c) { el.className = 'chemcard empty'; return; }
  el.className = 'chemcard';
  const g = ERG_GUIDES[parseInt(c.erg, 10)];
  const ta = (getQ('q_temp') ?? 298.15);
  const state = c.state === 'solid' ? 'solid' : (ta >= c.tb ? 'gas' : 'liquid');
  const relD = c.mw / 28.96;
  const vp = c.state !== 'solid' && ta < c.tb ? vaporPressure(c, ta) : null;
  el.innerHTML = `
    <div class="title">${esc(c.name)}</div>
    <div class="ids">${c.un ? 'UN' + esc(c.un) + ' · ' : ''}CAS ${esc(c.cas || '—')}${c.unAlt ? ' · also ' + esc(c.unAlt) : ''}</div>
    <div class="badges">
      ${c.dot?.cls ? `<span class="badge orange">DOT ${esc(c.dot.cls)}${c.dot.sub ? ` (${esc(c.dot.sub)})` : ''}${c.dot.pg ? ' PG ' + c.dot.pg : ''}</span>` : ''}
      ${c.imdg?.cls ? `<span class="badge blue">IMDG ${esc(c.imdg.cls)}${c.imdg.sub ? ` (${esc(c.imdg.sub)})` : ''}</span>` : ''}
      ${c.imdg?.ems ? `<span class="badge blue">EmS ${esc(c.imdg.ems)}</span>` : ''}
      ${c.erg ? `<a class="badge" href="${ERG_WEB}" target="_blank" rel="noopener" title="Open the ERG (Transport Canada web version) — search UN${esc(c.un || '')}">ERG ${esc(c.erg)} ↗</a>` : ''}
      ${c.tih ? '<span class="badge red">TIH / PIH</span>' : ''}
      ${c.imdg?.mp ? '<span class="badge green">Marine pollutant</span>' : ''}
      ${c.verify ? '<span class="badge orange">verify data</span>' : ''}
    </div>
    ${g ? `<div class="hint">ERG ${esc(c.erg)}: ${esc(g)}</div>` : ''}
    ${t1Summary(c)}
    <dl class="kv">
      <dt>State at ambient</dt><dd>${state}${relD > 1.05 ? ` · vapour ${relD.toFixed(2)}× air` : relD < 0.95 ? ` · vapour ${relD.toFixed(2)}× air (buoyant)` : ''}</dd>
      <dt>Boiling point</dt><dd>${fmtTemp(c.tb, S.units)}</dd>
      ${vp ? `<dt>Vapour pressure</dt><dd>${(vp / 1000).toFixed(2)} kPa @ ${fmtTemp(ta, S.units)}</dd>` : ''}
      <dt>Mol. weight</dt><dd>${c.mw} g/mol</dd>
      ${c.lel ? `<dt>Flammable range</dt><dd>${c.lel}–${c.uel ?? '?'} %</dd>` : ''}
      <dt>AEGL (60 min, ppm)</dt><dd>${aeglText(c)}</dd>
      ${c.idlh ? `<dt>IDLH</dt><dd>${c.idlh} ppm</dd>` : ''}
      ${c.rmp ? `<dt>RMP toxic endpoint</dt><dd>${c.rmp} mg/L</dd>` : ''}
      <dt>1 ppm =</dt><dd>${ppmToMgm3(1, c.mw).toFixed(3)} mg/m³ (25 °C)</dd>
    </dl>
    ${c.note ? `<div class="note">${esc(c.note)}</div>` : ''}
    <div class="row btns"><button id="btnChemRef" class="small">Datasheets &amp; regulations →</button></div>`;
  $('#btnChemRef').onclick = () => { renderReference(); openDrawer('refDrawer'); };
}

// ───────────────────────── 4. source ─────────────────────────
$$('#srcTabs button').forEach(b => b.addEventListener('click', () => {
  S.srcType = b.dataset.src;
  $$('#srcTabs button').forEach(x => x.classList.toggle('on', x === b));
  $$('.srcpane').forEach(p => p.classList.toggle('hidden', p.id !== 'src_' + S.srcType));
  refreshHazards(); updateSummaries();
}));
$('#d_mode').addEventListener('change', () => { const inst = $('#d_mode').value === 'instant'; $('#d_cont').classList.toggle('hidden', inst); $('#d_inst').classList.toggle('hidden', !inst); updateSummaries(); });
// Container presets
{
  const groups = [...new Set(CONTAINERS.map(c => c.group))];
  $('#t_preset').innerHTML = groups.map(g => `<optgroup label="${esc(g)}">${CONTAINERS.filter(c => c.group === g).map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</optgroup>`).join('')
    + '<optgroup label="Other"><option value="custom">Custom dimensions…</option></optgroup>';
  $('#t_breach').innerHTML = BREACHES.map(b => `<option value="${b.key}">${esc(b.label)}</option>`).join('');
}
let applyingPreset = false;
function applyPreset(id) {
  const c = containerById(id);
  $('#t_preset').value = c ? id : 'custom';
  if (!c) { $('#t_more').open = true; updateTankInfo(); return; }
  applyingPreset = true;
  $('#t_shape').value = c.shape;
  setQ('q_tD', c.d); setQ('q_tL', c.L);
  $('#t_contents').value = c.contents === 'cryo' ? 'liquefied' : c.contents;
  if (c.fill) $('#t_fill').value = c.fill;
  if (c.pressure) setQ('q_tP', c.pressure);
  $('#t_breach').value = c.breach || 'small';
  $('#t_loc').value = c.loc || 'bottom';
  setQ('q_tT', null);
  applyingPreset = false;
  syncBreach();
  $('#t_lenWrap').classList.toggle('hidden', c.shape === 'sphere');
  updateTankInfo(); refreshHazards(); updateSummaries();
}
function syncBreach() {
  const b = BREACHES.find(x => x.key === $('#t_breach').value);
  if (b?.d) setQ('q_tHole', b.d);
  if (b?.key === 'custom') $('#t_more').open = true;
  const t = { shape: $('#t_shape').value, diameter: getQ('q_tD') || 1, length: getQ('q_tL') || 1 };
  const H = t.shape === 'vertical' ? t.length : t.diameter;
  setQ('q_tHoleH', { bottom: 0, mid: H / 2, top: H * 0.97 }[$('#t_loc').value] ?? 0);
}
function markCustom() { if (!applyingPreset && $('#t_preset').value !== 'custom') { $('#t_preset').value = 'custom'; renderContainerCard(); } }
$('#t_preset').addEventListener('change', () => applyPreset($('#t_preset').value));
$('#t_breach').addEventListener('change', () => { syncBreach(); updateTankInfo(); });
$('#t_loc').addEventListener('change', () => { syncBreach(); updateTankInfo(); });
$('#t_shape').addEventListener('change', () => { markCustom(); $('#t_lenWrap').classList.toggle('hidden', $('#t_shape').value === 'sphere'); updateTankInfo(); });
['#t_fill', '#t_contents'].forEach(id => $(id).addEventListener('input', () => { updateTankInfo(); refreshHazards(); }));
$('#t_contents').addEventListener('change', () => { updateTankInfo(); refreshHazards(); });

function renderContainerCard() {
  const c = containerById($('#t_preset').value);
  if (!c) { $('#t_card').innerHTML = '<span class="hint">Custom tank — enter the shape and dimensions under “Dimensions, hole &amp; ground”.</span>'; return; }
  const v = waterCapacity(c);
  const cap = S.units === 'imperial' ? `${Math.round(v * 264.172).toLocaleString()} US gal` : (v < 1 ? `${(v * 1000).toFixed(1)} L` : `${v.toFixed(v < 10 ? 2 : 1)} m³ (${Math.round(v * 1000).toLocaleString()} L)`);
  const dims = c.shape === 'sphere' ? `Ø ${fmtLen(c.d)}` : `Ø ${fmtLen(c.d)} × ${fmtLen(c.L)}`;
  $('#t_card').innerHTML = `<div class="cc-top">${c.erg ? `<span class="ergdot" title="ERG container-identification guide">${c.erg}</span>` : ''}
    <span class="cc-meta">${esc(cap)} water capacity · ${dims} · ${c.contents === 'gas' ? 'compressed gas' : c.contents === 'liquefied' ? (c.cryo ? 'refrigerated liquefied gas' : 'liquefied gas under pressure') : 'liquid'}${c.pMax ? ` · ${esc(c.pMax)}` : ''}</span></div>
    ${c.note ? `<div class="cc-note">${esc(c.note)}</div>` : ''}`;
}
function fmtLen(m) { return S.units === 'imperial' ? (m < 3 ? `${(m / 0.0254).toFixed(0)} in` : `${(m * 3.28084).toFixed(1)} ft`) : (m < 1 ? `${(m * 100).toFixed(0)} cm` : `${m.toFixed(m < 10 ? 2 : 1)} m`); }

function tankParams() {
  const c = S.chem;
  const ta = getQ('q_temp') ?? 298.15;
  const preset = containerById($('#t_preset').value);
  let tK = getQ('q_tT');
  if (tK == null) tK = preset?.cryo && c ? c.tb + 5 : ta; // refrigerated: stored a few K above the normal boiling point
  let contents = $('#t_contents').value;
  if (contents === 'auto' && c) contents = tK > c.tb ? 'liquefied' : 'liquid';
  return {
    type: 'tank', preset: preset?.id || 'custom', shape: $('#t_shape').value, diameter: getQ('q_tD'), length: getQ('q_tL') ?? getQ('q_tD'),
    fill: (+$('#t_fill').value || 80) / 100, contents, tempK: tK, holeDiameter: getQ('q_tHole'), holeHeight: getQ('q_tHoleH') ?? 0,
    pressure: contents === 'gas' ? getQ('q_tP') : undefined, maxPoolArea: getQ('q_tDike') ?? undefined, ground: $('#t_ground').value,
  };
}
function updateTankInfo() {
  renderContainerCard();
  const isGas = $('#t_contents').value === 'gas';
  $('#t_pWrap').classList.toggle('hidden', !isGas);
  $('#t_fill').closest('label').classList.toggle('hidden', isGas);
  if (S.srcType !== 'tank' || !S.chem) { $('#tankInfo').textContent = ''; return; }
  const t = tankParams();
  if (!t.diameter) return;
  const g = tankGeometry(t);
  const inv = t.contents === 'gas' ? gasDensity(S.chem.mw, t.tempK, t.pressure || 101325) * g.volume : g.volume * t.fill * S.chem.rhol;
  const p = containerById(t.preset);
  const cryo = p?.cryo && getQ('q_tT') == null ? ` · refrigerated at ≈ ${Math.round(t.tempK - 273.15)} °C` : '';
  const vap = t.contents === 'liquefied' && t.holeHeight >= g.liquidHeight ? ' · hole above liquid → vapour release' : '';
  $('#tankInfo').textContent = `Inventory ≈ ${fmtMass(inv, S.units)} ${S.chem.name} · treated as ${t.contents === 'gas' ? 'compressed gas' : t.contents}${cryo}${vap}`;
}

function sourceParams() {
  const ta = getQ('q_temp') ?? 298.15;
  switch (S.srcType) {
    case 'direct': {
      const inst = $('#d_mode').value === 'instant';
      return inst ? { type: 'direct', instantaneous: true, mass: getQ('q_dMass'), height: getQ('q_dH') ?? 0 }
        : { type: 'direct', instantaneous: false, rate: getQ('q_dRate'), duration: getQ('q_dDur'), height: getQ('q_dH') ?? 0 };
    }
    case 'puddle': return { type: 'puddle', area: getQ('q_pArea'), mass: getQ('q_pMass') ?? undefined, ground: $('#p_ground').value, liquidTempK: getQ('q_pTemp') ?? ta };
    case 'tank': return tankParams();
    case 'explosive': return { type: 'explosive', mass: getQ('q_xMass') };
  }
}

// ───────────────────────── 5. hazard & LOCs ─────────────────────────
function availableHazards() {
  const c = S.chem; if (!c) return [];
  if (S.srcType === 'explosive') return ['explosive'];
  const h = ['toxic'];
  if (c.lel) h.push('flammable', 'vce');
  if (c.hc) {
    if (S.srcType === 'puddle') h.push('poolfire');
    if (S.srcType === 'tank') { h.push('jetfire', 'fireball'); const t = tankParams(); if (t.contents === 'liquid') h.push('poolfire'); }
  }
  return h;
}
function refreshHazards() {
  const cur = $('#hazard').value;
  const list = availableHazards();
  const names = { ...HAZARDS, explosive: 'Explosion (mass detonation)' };
  $('#hazard').innerHTML = list.map(h => `<option value="${h}">${names[h]}</option>`).join('');
  if (list.includes(cur)) $('#hazard').value = cur;
  else if (S.chem && !S.chem.aegl.some(v => v != null) && !S.chem.idlh && S.chem.lel && list.includes('flammable')) $('#hazard').value = 'flammable';
  refreshPresets();
}
$('#hazard').addEventListener('change', refreshPresets);
$('#locPreset').addEventListener('change', () => setLevels(presetLevels($('#hazard').value, $('#locPreset').value)));

function presetList(h) {
  if (h === 'toxic') return [['aegl', 'AEGL (60 min)'], ['rmp', 'EPA RMP toxic endpoint'], ['idlh', 'NIOSH IDLH'], ['custom', 'Custom']];
  if (h === 'flammable' || h === 'vce') return h === 'vce' ? [['blast', 'Overpressure 8 / 3.5 / 1 psi'], ['rmp1psi', 'RMP endpoint 1 psi']] : [['lel', 'LEL / 60 % / 10 % LEL'], ['lel2', '60 % / 10 % LEL (ALOHA)']];
  if (['poolfire', 'jetfire', 'fireball'].includes(h)) return [['thermal', '10 / 5 / 2 kW/m² (60 s)'], ['thermal-low', '12.5 / 4 / 1.6 kW/m²']];
  if (h === 'explosive') return [['blast', 'Overpressure 8 / 3.5 / 1 psi']];
  return [];
}
function refreshPresets() {
  const h = $('#hazard').value;
  $('#locPreset').innerHTML = presetList(h).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
  let preset = presetList(h)[0]?.[0];
  if (h === 'toxic' && S.chem && !S.chem.aegl.some(v => v != null)) preset = S.chem.idlh ? 'idlh' : 'custom';
  if (preset) $('#locPreset').value = preset;
  setLevels(presetLevels(h, preset));
  $('#vceOpts').classList.toggle('hidden', false);
  updateSummaries();
}
function presetLevels(h, p) {
  const c = S.chem; if (!c) return [];
  const unit = { toxic: 'ppm', flammable: 'ppm', vce: 'psi', explosive: 'psi', poolfire: 'kW/m²', jetfire: 'kW/m²', fireball: 'kW/m²' }[h];
  const L = (name, value, color) => ({ name, value, color, unit });
  if (h === 'toxic') {
    if (p === 'aegl') return [L('AEGL-3', c.aegl[2], COLORS.red), L('AEGL-2', c.aegl[1], COLORS.orange), L('AEGL-1', c.aegl[0], COLORS.yellow)].filter(l => l.value != null);
    if (p === 'rmp' && c.rmp) return [L('RMP endpoint', +(c.rmp * 1000 * 24.45 / c.mw).toPrecision(3), COLORS.orange)];
    if (p === 'idlh' && c.idlh) return [L('IDLH', c.idlh, COLORS.red)];
    return [L('Level 3', c.aegl[2] ?? 100, COLORS.red), L('Level 2', c.aegl[1] ?? 10, COLORS.orange), L('Level 1', c.aegl[0] ?? 1, COLORS.yellow)];
  }
  if (h === 'flammable') {
    const a = p === 'lel2' ? [] : [L('LEL', c.lel * 1e4, COLORS.red)];
    return [...a, L('60 % LEL', c.lel * 0.6e4, p === 'lel2' ? COLORS.red : COLORS.orange), L('10 % LEL', c.lel * 0.1e4, COLORS.yellow)];
  }
  if (h === 'vce' || h === 'explosive') return p === 'rmp1psi' ? [L('1 psi', 1, COLORS.orange)] : [L('8 psi', 8, COLORS.red), L('3.5 psi', 3.5, COLORS.orange), L('1 psi', 1, COLORS.yellow)];
  return p === 'thermal-low' ? [L('12.5 kW/m²', 12.5, COLORS.red), L('4 kW/m²', 4, COLORS.orange), L('1.6 kW/m²', 1.6, COLORS.yellow)]
    : [L('10 kW/m²', 10, COLORS.red), L('5 kW/m²', 5, COLORS.orange), L('2 kW/m²', 2, COLORS.yellow)];
}
function setLevels(levels) {
  S.levels = levels;
  const t = $('#locTable');
  t.innerHTML = levels.map((l, i) => `<tr><td><span class="sw" style="background:${l.color};color:${l.color}"></span></td>
    <td class="nm"><input data-i="${i}" data-f="name" value="${esc(l.name)}"></td><td style="width:90px"><input data-i="${i}" data-f="value" type="number" step="any" value="${l.value}"></td><td class="unit">${l.unit}</td>
    <td><button class="icon" data-del="${i}" title="Remove">✕</button></td></tr>`).join('')
    + (levels.length < 3 ? `<tr><td></td><td colspan="4"><button class="small" id="addLoc">+ Add level</button></td></tr>` : '');
  t.querySelectorAll('input').forEach(inp => inp.addEventListener('input', () => {
    const l = S.levels[+inp.dataset.i]; l[inp.dataset.f] = inp.dataset.f === 'value' ? +inp.value : inp.value; updateSummaries();
  }));
  t.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => { S.levels.splice(+b.dataset.del, 1); setLevels(S.levels); }));
  $('#addLoc')?.addEventListener('click', () => {
    const used = S.levels.map(l => l.color);
    const color = [COLORS.red, COLORS.orange, COLORS.yellow].find(c => !used.includes(c)) || COLORS.yellow;
    S.levels.push({ name: 'Custom', value: 1, color, unit: S.levels[0]?.unit || 'ppm' }); setLevels(S.levels);
  });
  updateSummaries();
}

$('#btnRMP').addEventListener('click', () => {
  setQ('q_u10', 1.5); $('#stability').value = 'F'; setQ('q_temp', 298.15); $('#rh').value = 50; setQ('q_mix', 100); S.mixManual = true;
  if (S.srcType === 'direct') {
    const m = $('#d_mode').value === 'instant' ? getQ('q_dMass') : (getQ('q_dRate') || 0) * (getQ('q_dDur') || 600);
    $('#d_mode').value = 'continuous'; $('#d_mode').dispatchEvent(new Event('change'));
    setQ('q_dRate', m / 600); setQ('q_dDur', 600); setQ('q_dH', 0);
  }
  if ($('#hazard').value === 'toxic' && S.chem?.rmp) { $('#locPreset').value = 'rmp'; setLevels(presetLevels('toxic', 'rmp')); }
  if ($('#hazard').value === 'vce') { $('#optYield').value = 10; $('#locPreset').value = 'rmp1psi'; setLevels(presetLevels('vce', 'rmp1psi')); }
  updateStability(); updateHud(); updateSummaries();
  toast('RMP worst-case: 1.5 m/s, class F, 25 °C, 10-minute release, ground level. Choose rural/urban roughness to match 40 CFR 68.22.', false, 7000);
});

// ───────────────────────── run ─────────────────────────
$('#btnRun').addEventListener('click', run);
async function run() {
  try {
    if (!S.site) throw new Error('Set the release location (step 1).');
    if (!S.chem) throw new Error('Choose a chemical (step 3).');
    if (!S.levels.length) throw new Error('Define at least one level of concern.');
    const hazard = $('#hazard').value;
    const src = sourceParams();
    validateSource(src);
    const met = metInputs();
    $('#btnRun').disabled = true;
    status('Computing…', true);
    S.frame = makeLocalFrame(S.site.lat, S.site.lon);
    const opts = modelOptions(hazard);
    const isDisp = ['toxic', 'flammable', 'vce'].includes(hazard);
    const levels = dispersionLevels(hazard);
    let env = {};
    if (isDisp) {
      // quick pass to size the domain, then fetch terrain & roughness for that radius
      const quick = runScenario({ chem: S.chem, met, source: src, hazard: 'toxic', levels, options: { ...opts, useTerrain: false } });
      const R = Math.min(Math.max(...quick.zones.map(z => z.reach || z.distance), 300) * 1.2 + 300, (opts.maxDistance ?? 25000) + 500);
      env = await getEnv(R, opts);
    }
    await new Promise(r => setTimeout(r, 10));
    const res = runScenario({ chem: S.chem, met, source: src, hazard, levels, env, options: { ...opts, blastLevels: S.levels } });
    res.input = { site: { ...S.site }, src, hazard, levelsUser: S.levels.map(l => ({ ...l })), time: modelTime(), wxSource: S.wxRecord?.source || 'manual entry', envInfo: envInfo(env), units: S.units };
    cmpClear();
    S.result = res;
    S.probe = null; probeMarker?.remove(); probeMarker = null;
    if (S.routes.length) { S.routes = []; drawRoutes(); }
    if (S.planRes) { S.planRes = null; mv.setPlan({ type: 'FeatureCollection', features: [] }); }
    S.evacC = null;
    const ramp = isDisp ? levels : S.levels;
    showResultsColumn();
    mv.showResult(res, S.frame, ramp);
    mv.fitResult(res, S.frame);
    renderResults();
    $('#results').scrollTop = 0;
    renderLegend(ramp, hazard);
    if (S.cmpImports.length && res.kind === 'plume') drawCompare();
    refreshFacilities();
    status(`Done in ${Math.round(res.elapsedMs)} ms`);
    markDone(4); markDone(5);
    persist();
  } catch (e) {
    console.error(e);
    status('Ready');
    toast(e.message, true, 7000);
  } finally { $('#btnRun').disabled = false; }
}
function validateSource(s) {
  const bad = (m) => { throw new Error(m); };
  if (s.type === 'direct') { if (s.instantaneous ? !(s.mass > 0) : !(s.rate > 0 && s.duration > 0)) bad('Enter a positive release rate and duration (or mass).'); }
  if (s.type === 'puddle' && !(s.area > 0)) bad('Enter the pool area.');
  if (s.type === 'tank' && !(s.diameter > 0 && s.holeDiameter > 0)) bad('Enter the tank diameter and hole size.');
  if (s.type === 'explosive' && !(s.mass > 0)) bad('Enter the explosive mass.');
}
function metInputs() {
  const c = currentClass();
  const tK = getQ('q_temp') ?? 298.15;
  const u10 = getQ('q_u10');
  if (!(u10 >= 0)) throw new Error('Enter the wind speed (step 2).');
  return { u10, windFromDeg: +$('#windDir').value || 0, tempK: tK, tempC: tK - 273.15, rh: +$('#rh').value || 50, cloud: +$('#cloud').value || 0,
    cls: c.cls, isDay: c.isDay, mixHeight: getQ('q_mix') ?? defaultMixingHeight(c.cls, c.isDay), z0: ROUGHNESS_PRESETS[$('#roughness').value].z0 ?? 0.1 };
}
function modelOptions(hazard) {
  return {
    denseMode: $('#optDense').value, receptorHeight: getQ('q_zr') ?? 0, maxDistance: getQ('q_maxD') ?? 25000,
    thetaDeg: $('#optTheta').value ? +$('#optTheta').value : undefined, sigmaThetaWx: S.wxRecords && S.wxProvider === 'open-meteo' ? (directionSpread(S.wxRecords, S.wxIdx)?.sigma ?? 0) : 0, yieldFrac: (+$('#optYield').value || 3) / 100,
    useTerrain: $('#optTerrain').checked, steer: $('#optSteer').checked, useRoughness: true,
    tntFactor: +$('#x_tnt').value || 1,
  };
}
function dispersionLevels(hazard) {
  if (hazard === 'vce') return presetLevels('flammable', 'lel');
  return S.levels;
}
async function getEnv(R, opts) {
  const preset = $('#roughness').value;
  const key = `${S.site.lat.toFixed(5)},${S.site.lon.toFixed(5)},${preset}`;
  const needR = Math.ceil(R / 1000) * 1000;
  if (S.env.key === key && S.env.R >= needR) return { terrain: opts.useTerrain ? S.env.terrain : null, roughness: S.env.roughness };
  let terrain = null, roughness = null;
  const jobs = [];
  if (opts.useTerrain) jobs.push(buildTerrain(S.site.lat, S.site.lon, needR).then(t => terrain = t).catch(e => toast('Terrain unavailable — flat-earth assumed (' + e.message + ')', true)));
  if (preset === 'auto') {
    status('Reading buildings & land cover…', true);
    jobs.push(buildRoughness(S.site.lat, S.site.lon, needR, { cell: Math.max(50, needR / 150), onProgress: (p) => status(`Reading ${p}…`, true) })
      .then(r => roughness = r).catch(e => { roughness = uniformRoughness(0.1); toast('Building/land-cover data unavailable — default roughness used (' + e.message + ')', true); }));
  } else roughness = uniformRoughness(ROUGHNESS_PRESETS[preset].z0);
  status('Loading terrain…', true);
  await Promise.all(jobs);
  S.env = { key, R: needR, terrain, roughness };
  return { terrain, roughness };
}
function envInfo(env) {
  const i = {};
  if (env.terrain) i.terrain = `DEM z${env.terrain.zoom} (~${Math.round(env.terrain.resolution)} m), relief ${Math.round(env.terrain.relief)} m within ${(env.terrain.R / 1000).toFixed(1)} km`;
  if (env.roughness) i.roughness = env.roughness.uniform ? `uniform z₀ = ${env.roughness.z0Source} m` : `${env.roughness.buildings} buildings sampled; area z₀ near source ≈ ${env.roughness.z0Source.toFixed(2)} m`;
  return i;
}

// ───────────────────────── results ─────────────────────────
function renderResults() {
  const r = S.result; if (!r) return;
  const U = S.units;
  const c = r.chem;
  const zonesHTML = (list, unitLabel) => list.map(z => `
    <div class="zone"><div class="bar" style="background:${z.color};color:${z.color}"></div>
      <div><div class="zn">${esc(z.name)}</div><div class="zl">${fmtLevel(z.value, unitLabel, c)}</div></div>
      <div><div class="zd">${z.capped ? '&gt; ' : ''}${fmtDistance(z.distance, U)}</div>${z.area ? `<div class="za">${fmtArea(z.area, U)}</div>` : ''}</div></div>`).join('');
  let main = '';
  if (r.kind === 'plume') {
    main += `<div class="res-section"><h3>${r.hazard === 'vce' ? 'Flammable cloud' : 'Threat zones'} · downwind distance</h3>${zonesHTML(r.zones, r.zones[0]?.unit || 'ppm')}</div>`;
    if (r.blast) main += `<div class="res-section"><h3>Vapour cloud explosion · overpressure</h3>${zonesHTML(r.blast.zones.map((z, i) => ({ ...z, color: z.color || S.levels[i]?.color })), 'psi')}
      <div class="stats"><div class="stat"><div class="k">Flammable mass</div><div class="v">${fmtMass(r.flammableMass, U)}</div></div><div class="stat"><div class="k">TNT equivalent</div><div class="v">${fmtMass(r.blast.W, U)}</div></div></div></div>`;
    if (r.hazard === 'flammable' && r.flammableMass != null) main += `<div class="stats" style="margin-bottom:14px"><div class="stat"><div class="k">Mass between LEL–UEL</div><div class="v">${fmtMass(r.flammableMass, U)}</div></div><div class="stat"><div class="k">Wind uncertainty</div><div class="v">± ${Math.round(r.theta)}°</div></div></div>`;
  } else if (r.thermal) {
    main += `<div class="res-section"><h3>Thermal radiation</h3>${zonesHTML(r.thermal.zones, 'kW/m²')}
      <div class="stats"><div class="stat"><div class="k">1 % lethality (Eisenberg)</div><div class="v">${fmtDistance(r.thermal.lethal1, U)}</div></div>
      <div class="stat"><div class="k">50 % lethality</div><div class="v">${fmtDistance(r.thermal.lethal50, U)}</div></div>
      <div class="stat"><div class="k">Exposure time</div><div class="v">${fmtDuration(r.thermal.exposure)}</div></div>
      ${r.fire.D ? `<div class="stat"><div class="k">${r.fire.kind === 'fireball' ? 'Fireball Ø' : 'Pool Ø'}</div><div class="v">${fmtDistance(r.fire.D, U)}</div></div>` : ''}
      ${r.fire.Hf ? `<div class="stat"><div class="k">Flame height</div><div class="v">${fmtDistance(r.fire.Hf, U)}</div></div>` : ''}
      ${r.fire.L ? `<div class="stat"><div class="k">Flame length</div><div class="v">${fmtDistance(r.fire.L, U)}</div></div>` : ''}
      ${r.fire.burnTime ? `<div class="stat"><div class="k">Burn duration</div><div class="v">${fmtDuration(r.fire.burnTime)}</div></div>` : ''}</div></div>`;
  } else if (r.blast) {
    main += `<div class="res-section"><h3>Blast overpressure</h3>${zonesHTML(r.blast.zones, 'psi')}<div class="stats"><div class="stat"><div class="k">TNT equivalent</div><div class="v">${fmtMass(r.blast.W, U)}</div></div></div></div>`;
  }
  const s = r.src;
  const srcStats = r.hazard === 'explosive' ? '' : `<div class="res-section"><h3>Source strength</h3><div class="stats">
    <div class="stat"><div class="k">${s.instantaneous ? 'Mass (puff)' : 'Release rate to air'}</div><div class="v">${s.instantaneous ? fmtMass(s.mass, U) : fmtRate(s.rate, U)}</div></div>
    <div class="stat"><div class="k">Duration</div><div class="v">${s.instantaneous ? 'instant' : fmtDuration(s.duration)}</div></div>
    <div class="stat"><div class="k">Released to air</div><div class="v">${fmtMass(s.mass, U)}</div></div>
    <div class="stat"><div class="k">Inventory</div><div class="v">${fmtMass(s.inventory, U)}</div></div>
    ${s.dischargeRate ? `<div class="stat"><div class="k">Discharge from hole</div><div class="v">${fmtRate(s.dischargeRate, U)}</div></div>` : ''}
    ${s.puddle ? `<div class="stat"><div class="k">Pool area</div><div class="v">${fmtArea(s.puddle.area, U)}</div></div>` : ''}
  </div></div>`;
  const m = r.met;
  const model = r.kind === 'plume' ? (r.profile.useDense ? 'Dense gas (Britter–McQuaid) → Gaussian' : `Gaussian ${s.instantaneous ? 'puff' : 'plume'}`) : r.fire ? { pool: 'Pool fire (solid flame)', jet: 'Jet fire (point source)', fireball: 'BLEVE fireball (CCPS)' }[r.fire.kind] : 'TNT equivalence (Kinney–Graham)';
  const atm = `<div class="res-section"><h3>Conditions &amp; model</h3><div class="stats">
    <div class="stat"><div class="k">Wind</div><div class="v">${fmtSpeed(m.u10, U)} from ${Math.round(m.windFromDeg)}° ${compass(m.windFromDeg)}</div></div>
    <div class="stat"><div class="k">Stability</div><div class="v">${m.cls} · ${fmtTemp(m.tempK, U)}</div></div>
    <div class="stat" style="grid-column: span 2"><div class="k">Model</div><div class="v" style="font-size:12.5px">${model}</div></div>
  </div><p class="hint">${esc(r.input.wxSource)}${r.input.envInfo.terrain ? ' · ' + esc(r.input.envInfo.terrain) : ''}${r.input.envInfo.roughness ? ' · ' + esc(r.input.envInfo.roughness) : ''}</p></div>`;
  const warn = r.warnings.length ? `<div class="res-section"><h3>Warnings</h3>${r.warnings.map(w => `<div class="warn">${esc(w)}</div>`).join('')}</div>` : '';
  const poi = r.kind === 'plume' ? `<div class="res-section poi" id="poiSection"><h3>Threat at point</h3>${S.probe ? '' : '<p class="hint">Use <b>⌖ Threat at point</b> and click the map to see outdoor and indoor concentration over time at any location (school, ship\'s accommodation, residence).</p>'}<div id="poiBody"></div></div>` : '';
  const g = ERG_GUIDES[parseInt(c.erg, 10)];
  const iso = ergIsolation(c.erg);
  const ref = `<div class="res-section"><h3>Response references</h3>
    ${c.erg ? `<div class="hint"><b>ERG Guide ${esc(c.erg)}</b> — ${esc(g || '')}${iso ? `<br>Typical guide-page precaution: isolate ≥ ${iso.spill} m for spill/leak${iso.fire ? `; ${iso.fire} m all directions if a tank, rail car or tank truck is involved in fire` : ''}. Confirm against the guide and Table 1.` : ''}</div>` : ''}
    ${t1Summary(c)}
    ${c.imdg?.cls ? `<div class="hint">IMDG class ${esc(c.imdg.cls)}${c.imdg.sub ? ` (${esc(c.imdg.sub)})` : ''}${c.imdg.ems ? ` · EmS ${esc(c.imdg.ems)}` : ' · EmS: see Dangerous Goods List'}</div>` : ''}
  </div>`;
  const notes = `<div class="res-section"><h3>Calculation notes</h3><ul class="notes">${r.notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul></div>`;
  $('#results').innerHTML = `
    <div class="res-section"><div style="font-weight:600;font-size:14px">${esc(c.name)} — ${esc((HAZARDS[r.hazard] || 'Explosion'))}</div>
      <div class="hint" style="margin-top:2px">${esc(S.site.label || `${S.site.lat.toFixed(4)}, ${S.site.lon.toFixed(4)}`)}</div></div>
    ${main}${r.kind === 'plume' ? '<div class="res-section cmp" id="cmpSection"></div>' : ''}<div class="res-section" id="facSection"></div><div class="res-section" id="evacSection"></div>${warn}${srcStats}${atm}${poi}${ref}${notes}
    <div class="disclaimer">Screening-level estimates for planning, training and investigation support. Results depend strongly on inputs and on simplified models with known limitations (see Methods). They are not a substitute for professional judgement, validated regulatory models, or real-time air monitoring. Verify chemical data against primary sources.</div>`;
  if (S.probe) renderProbe();
  renderCmpSection();
  renderFacSection();
  renderEvacSection();
}
// ───────────────────────── compare models ─────────────────────────
// Runs both built-in models and the weather what-ifs for the current release, adds the ERG
// protective action distance and any imported outside results, and draws the planning area.
// Cleared whenever the scenario re-runs; imports stay (kept in lon/lat, re-projected each time).
S.cmp = null;          // { members, skipped }
S.cmpLevel = 0;        // level index the planning area is drawn at
S.cmpPlan = null;      // last planning area drawn
S.cmpImports = [];     // [{ id, label, source, issued, color, levelIdx, parts, split, on }]
const CMP_EMPTY = { type: 'FeatureCollection', features: [] };
function cmpClear() { S.cmp = null; S.cmpPlan = null; mv.setCompare(CMP_EMPTY); if (S.result) S.result.compareFeatures = null; }
function cmpLevels() { return (S.result?.zones || []).map(z => ({ name: z.name, value: z.value, unit: z.unit })); }
function cmpErgMember() {
  const c = S.result.chem, ov = S.ergOverlay;
  const baseFrom = S.result.met.windFromDeg;
  if ($('#btnERG').classList.contains('on') && ov && ov.lat === S.site.lat && ov.lon === S.site.lon) {
    return { isoM: ov.isoM, padM: ov.padKm * 1000, dirTo: ov.dirTo * 180 / Math.PI, source: ov.source || 'ERG overlay (manual entry)' };
  }
  const rows = c.un ? table1(c.un) : [];
  if (!rows.length) return null;
  const k = rows.findIndex(r => r[2].toLowerCase().includes(c.name.toLowerCase().split(',')[0]));
  const row = rows[Math.max(0, k)];
  const spill = autoSpillSize();
  const t3 = row[4] === 'T3' && spill === 'large' ? table3(row[0]) : null;
  const d = ergDistances({ row, spill, period: solarAltitude(S.result.input.time, S.site.lat, S.site.lon) > 0 ? 'day' : 'night',
    t3Container: t3 ? t3ContainerFor(t3, S.srcType === 'tank' ? $('#t_preset').value : '') : 0, wind: windBand(S.result.met.u10) });
  return { isoM: d.iso.m.v, padM: d.pad.km.v * 1000, dirTo: (baseFrom + 180) % 360, source: d.source };
}
async function runCompare() {
  const r = S.result;
  if (!r || r.kind !== 'plume') return toast('Run a toxic, flammable or vapour cloud explosion scenario first.', true);
  const btn = $('#cmpRun'); if (btn) btn.disabled = true;
  try {
    const hazard = r.hazard, src = r.input.src, levels = dispersionLevels(hazard);
    const opts = modelOptions(hazard);
    const { specs, skipped } = memberSpecs({ met: r.met, records: S.wxRecords, idx: S.wxIdx, denseMode: opts.denseMode,
      fmtTime: (t) => fmtClock(new Date(t)), fmtSpeed: (u) => fmtSpeed(u, S.units) });
    const quickR = Math.max(...r.zones.map(z => z.reach || z.distance), 300) * 1.6 + 300;
    const env = await getEnv(Math.min(quickR, (opts.maxDistance ?? 25000) + 500), opts);
    const members = [];
    for (let k = 0; k < specs.length; k++) {
      status(`Comparing: run ${k + 1} of ${specs.length}…`, true);
      await new Promise(res => setTimeout(res, 0));
      const sp = specs[k];
      const res = runScenario({ chem: r.chem, met: sp.met, source: src, hazard, levels, env, options: { ...opts, ...sp.options, blastLevels: S.levels } });
      const m = memberFromResult(sp, res);
      if (sp.id === 'gauss' || sp.id === 'dense') {
        const chosen = opts.denseMode === 'auto' && (sp.id === 'dense') === !!r.profile?.useDense;
        if (sp.id === 'dense' && !res.profile?.useDense) m.label += ' (not heavier than air: falls back to Gaussian)';
        if (chosen) m.label += ' (picked by the criteria)';
      }
      members.push(m);
    }
    const erg = cmpErgMember();
    if (erg) members.push({ id: 'erg', group: 'reference', kind: 'erg', on: true, label: `ERG 2024 protective action (${fmtDistance(erg.padM, S.units)} downwind)`,
      source: erg.source, windFromDeg: (erg.dirTo + 180) % 360, polys: ergPolys(erg.isoM, erg.padM, erg.dirTo), levelIdx: null });
    else skipped.push('ERG 2024: this chemical has no Table 1 protective action distance.');
    members.forEach((m, i) => { m.color = PALETTE[i % PALETTE.length]; });
    S.cmp = { members, skipped };
    S.cmpLevel = Math.min(S.cmpLevel, levels.length - 1);
    status('Ready');
    drawCompare();
  } catch (e) { console.error(e); status('Ready'); toast(e.message, true, 7000); } finally { if (btn) btn.disabled = false; }
}
/** Members on the map: model runs, ERG and imports (imports re-projected to the current frame). */
function cmpAllMembers() {
  const out = [...(S.cmp?.members || [])];
  let ci = out.length;
  for (const im of S.cmpImports) {
    const parts = im.split ? im.parts : [{ name: '', polys: im.parts.flatMap(p => p.polys) }];
    parts.forEach((p, k) => {
      const key = im.split ? `${im.id}:${k}` : im.id;
      out.push({ id: key, group: 'import', kind: 'import', on: im.on[key] !== false, label: im.split ? `${im.label}: ${p.name}` : im.label,
        source: im.source, issued: im.issued, color: im.color || PALETTE[ci % PALETTE.length], levelIdx: im.levelIdx,
        windFromDeg: S.result.met.windFromDeg, polys: polysToENU(p.polys, S.frame), importRef: im, key });
      ci++;
    });
  }
  return out;
}
function drawCompare() {
  const r = S.result;
  if (!r || r.kind !== 'plume' || (!S.cmp && !S.cmpImports.length)) { mv.setCompare(CMP_EMPTY); if (r) r.compareFeatures = null; renderCmpSection(); refreshLegend(); return; }
  const li = S.cmpLevel;
  const all = cmpAllMembers();
  const on = all.filter(m => m.on);
  const sets = on.map(m => memberPolys(m, li));
  const plan = planningArea(sets);
  S.cmpPlan = plan;
  const ll = (polys) => polys.map(p => p.map(rg => rg.map(([e, n]) => S.frame.toLngLat(e, n))));
  const lvl = cmpLevels()[li];
  const feats = [];
  for (const b of plan.bands) feats.push({ type: 'Feature', properties: { kind: 'band', name: `Members agreeing: ${b.k} of ${plan.n}`, members_agreeing: b.k, members_total: plan.n, level: lvl?.name, op: 0.32 / Math.max(plan.n, 1), color: '#9fd3ff' }, geometry: { type: 'MultiPolygon', coordinates: ll(b.polys) } });
  on.forEach((m, i) => { const ps = sets[i]; if (ps.length) feats.push({ type: 'Feature', properties: { kind: 'member', name: m.label, group: m.group, source: m.source || 'PlumeScope', issued: m.issued || '', level: m.zones ? lvl?.name : (m.levelIdx == null ? 'not tied to a level' : lvl?.name), color: m.color }, geometry: { type: 'MultiPolygon', coordinates: ll(ps) } }); });
  if (plan.union.length) feats.push({ type: 'Feature', properties: { kind: 'union', name: `Planning area (${plan.n} members, ${lvl?.name || ''})`, level: lvl?.name, color: '#ffffff', note: PLANNING_NOTE }, geometry: { type: 'MultiPolygon', coordinates: ll(plan.union) } });
  const fc = { type: 'FeatureCollection', features: feats };
  mv.setCompare(fc);
  r.compareFeatures = feats.map(f => ({ ...f, properties: { ...f.properties, kind: 'compare-' + f.properties.kind, op: undefined } }));
  renderCmpSection();
  refreshLegend();
}
function cmpTableData() {
  const levels = cmpLevels();
  const all = cmpAllMembers().filter(m => m.on);
  const rows = distanceTable(all, levels, S.result.met.windFromDeg);
  const union = levels.map((_, li) => {
    const p = planningArea(all.map(m => memberPolys(m, li)));
    return p.union.length ? { distance: downwindReach(p.union, S.result.met.windFromDeg), area: p.area } : null;
  });
  return { levels, rows, union, all };
}
function readyHTML() {
  const t = new Date(S.result.input.time);
  const utc = `${t.toISOString().slice(0, 10)} ${t.toISOString().slice(11, 16)} UTC`;
  return `<div class="cmp-ready"><b>Run in HYSPLIT (NOAA READY)</b>
    <div class="hint">PlumeScope cannot prefill READY, so copy these into its dispersion run form, then import the KML or KMZ result here.</div>
    <div class="cmp-copy mono">Latitude ${S.frame.lat0.toFixed(4)} · Longitude ${S.frame.lon0.toFixed(4)}<br>Release start ${esc(utc)}</div>
    <a href="https://www.ready.noaa.gov/HYSPLIT.php" target="_blank" rel="noopener">Open READY HYSPLIT ↗</a></div>`;
}
function renderCmpSection() {
  const el = $('#cmpSection'); if (!el) return;
  const r = S.result, U = S.units;
  if (!r || r.kind !== 'plume') { el.innerHTML = ''; return; }
  const levels = cmpLevels();
  const li = S.cmpLevel;
  let h = `<h3>Compare models</h3>`;
  if (!S.cmp) h += `<p class="hint">Runs the Gaussian and dense-gas models side by side, plus what-ifs: stability one class each way, wind 30% stronger and lighter, wind direction ±20°, and the next 6 forecast hours if the timeline is loaded. Adds the ERG 2024 protective action distance and any outside results you import.</p>`;
  h += `<div class="cmp-bar"><button class="small primary-soft" id="cmpRun">${S.cmp ? 'Re-run comparison' : 'Run comparison'}</button>
    ${S.cmp || S.cmpImports.length ? `<label class="cmp-lvl">Level <select id="cmpLevel">${levels.map((l, i) => `<option value="${i}" ${i === li ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select></label>
    <button class="small" id="cmpCsv">Table (CSV)</button><button class="small" id="cmpOff">Clear</button>` : ''}</div>`;
  if (S.cmp || S.cmpImports.length) {
    const { rows, union, all } = cmpTableData();
    const allM = cmpAllMembers();
    h += `<div class="cmp-members">${allM.map(m => `<label class="cmp-m"><input type="checkbox" data-cmp="${esc(m.id)}" ${m.on ? 'checked' : ''}><span class="lg-sw" style="background:${m.color}"></span><span>${esc(m.label)}${m.group === 'import' ? ` <span class="cmp-tag">imported${m.issued ? ', issued ' + esc(m.issued) : ''}</span>` : ''}</span></label>`).join('')}</div>`;
    h += `<div class="cmp-tablewrap"><table class="cmp-table"><thead><tr><th>Member</th>${levels.map(l => `<th>${esc(l.name)}</th>`).join('')}</tr></thead><tbody>
      ${rows.map((row, k) => `<tr><td><span class="lg-sw" style="background:${all[k].color}"></span>${esc(row.label)}</td>${row.cells.map(c => `<td class="mono">${c ? `${c.capped ? '&gt; ' : ''}${fmtDistance(c.distance, U)}<br><span class="cmp-area">${fmtArea(c.area, U)}</span>` : '<span class="cmp-area">none</span>'}</td>`).join('')}</tr>`).join('')}
      <tr class="cmp-union"><td>Planning area (union)</td>${union.map(c => `<td class="mono">${c ? `${fmtDistance(c.distance, U)}<br><span class="cmp-area">${fmtArea(c.area, U)}</span>` : 'none'}</td>`).join('')}</tr></tbody></table></div>
      <div class="hint">Distance is the farthest downwind reach (along each run's own wind for model runs, along the current wind for imports, ERG and the planning area). "&gt;" means the zone runs past the model range. Area is the footprint at that level. ERG and imports not tied to a level count at every level.</div>`;
    const plan = S.cmpPlan;
    if (plan?.n) h += `<div class="hint">Map: thin dashed lines are the members, the white outline is the planning area at <b>${esc(levels[li]?.name || '')}</b>, and the blue shading is darker where more of the ${plan.n} members on agree.</div>`;
    h += `<div class="warn">${esc(PLANNING_NOTE)}</div>`;
    if (S.cmp?.skipped?.length) h += `<ul class="notes">${S.cmp.skipped.map(s => `<li>${esc(s)}</li>`).join('')}</ul>`;
  }
  h += `<details class="cmp-import"><summary>Import an outside model result</summary>
    <div class="hint">HYSPLIT (NOAA READY or NWS) and ALOHA threat-zone KML or KMZ, or GeoJSON. Shapefiles: convert to GeoJSON first. Imports are drawn as supplied and are never treated as PlumeScope results.</div>
    <div class="cmp-form">
      <label>File <input type="file" id="cmpFile" accept=".kml,.kmz,.geojson,.json"></label>
      <label>Label <input id="cmpLabel" placeholder="e.g. HYSPLIT 1-hour average"></label>
      <label>Source <input id="cmpSource" placeholder="e.g. NOAA READY, NWS, ALOHA"></label>
      <label>Issue time <input id="cmpIssued" placeholder="e.g. 2026-12-10 14:00 CST"></label>
      <label>Colour <input type="color" id="cmpColor" value="${PALETTE[(S.cmpImports.length + 9) % PALETTE.length]}"></label>
      <label>Represents <select id="cmpImpLevel"><option value="">Not tied to a level</option>${levels.map((l, i) => `<option value="${i}">${esc(l.name)}</option>`).join('')}</select></label>
      <label class="cmp-chk"><input type="checkbox" id="cmpSplit"> One member per placemark or feature</label>
      <button class="small primary-soft" id="cmpImport">Add to comparison</button>
    </div>
    ${S.cmpImports.length ? `<div class="cmp-imports">${S.cmpImports.map(im => `<div class="cmp-imp"><span class="lg-sw" style="background:${im.color}"></span>${esc(im.label)} <span class="cmp-tag">${esc(im.source || 'source not given')}${im.issued ? ', issued ' + esc(im.issued) : ''}, ${im.parts.length} part${im.parts.length === 1 ? '' : 's'}</span><button class="small" data-cmp-rm="${esc(im.id)}">Remove</button></div>`).join('')}</div>` : ''}
  </details>${readyHTML()}`;
  el.innerHTML = h;
  $('#cmpRun').onclick = runCompare;
  if ($('#cmpLevel')) $('#cmpLevel').onchange = (e) => { S.cmpLevel = +e.target.value; drawCompare(); };
  if ($('#cmpCsv')) $('#cmpCsv').onclick = () => { const d = cmpTableData(); download(`${slug()}-model-comparison.csv`, tableCSV(d.rows, d.levels, { units: S.units, union: d.union }), 'text/csv'); };
  if ($('#cmpOff')) $('#cmpOff').onclick = () => { S.cmpImports = []; cmpClear(); drawCompare(); };
  el.querySelectorAll('[data-cmp]').forEach(cb => cb.onchange = () => {
    const id = cb.dataset.cmp;
    const m = S.cmp?.members.find(x => x.id === id);
    if (m) m.on = cb.checked;
    else for (const im of S.cmpImports) if (id === im.id || id.startsWith(im.id + ':')) im.on[id] = cb.checked;
    drawCompare();
  });
  el.querySelectorAll('[data-cmp-rm]').forEach(b => b.onclick = () => { S.cmpImports = S.cmpImports.filter(x => x.id !== b.dataset.cmpRm); drawCompare(); });
  $('#cmpImport').onclick = cmpImportFile;
}
async function cmpImportFile() {
  const f = $('#cmpFile').files?.[0];
  if (!f) return toast('Choose a KML, KMZ or GeoJSON file.', true);
  try {
    const bytes = new Uint8Array(await f.arrayBuffer());
    const unzip = f.name.toLowerCase().endsWith('.kmz') ? (await import('../vendor/fflate.js')).unzipSync : null;
    const parts = parseImport(f.name, bytes, unzip);
    if (!parts.length) throw new Error('No polygons or closed outlines found in this file.');
    const lv = $('#cmpImpLevel').value;
    const id = 'imp' + Date.now().toString(36);
    S.cmpImports.push({ id, label: $('#cmpLabel').value.trim() || f.name, source: $('#cmpSource').value.trim(), issued: $('#cmpIssued').value.trim(),
      color: $('#cmpColor').value, levelIdx: lv === '' ? null : +lv, parts, split: $('#cmpSplit').checked, on: {}, file: f.name });
    toast(`Imported ${parts.length} outline${parts.length === 1 ? '' : 's'} from ${f.name}.`);
    drawCompare();
  } catch (e) { console.error(e); toast(e.message, true, 7000); }
}
function compareReportHTML() {
  const r = S.result;
  if (!r || r.kind !== 'plume' || (!S.cmp && !S.cmpImports.length)) return '';
  const { levels, rows, union, all } = cmpTableData();
  const U = S.units;
  const li = S.cmpLevel;
  const cell = (c) => c ? `${c.capped ? '&gt; ' : ''}${fmtDistance(c.distance, U)}<br><small>${fmtArea(c.area, U)}</small>` : 'none';
  return `<h2>Model comparison</h2>
  <table class="zt"><tr><th>Member</th>${levels.map(l => `<th>${esc(l.name)}</th>`).join('')}</tr>
  ${rows.map((row, k) => `<tr><td><span class="sw" style="background:${all[k].color}"></span>${esc(row.label)}${row.group === 'import' ? `<br><small>Imported: ${esc(row.source || 'source not given')}${row.issued ? ', issued ' + esc(row.issued) : ''}</small>` : ''}${row.group === 'reference' ? `<br><small>${esc(row.source)}</small>` : ''}</td>${row.cells.map(c => `<td>${cell(c)}</td>`).join('')}</tr>`).join('')}
  <tr><td><b>Planning area (union)</b></td>${union.map(c => `<td><b>${cell(c)}</b></td>`).join('')}</tr></table>
  <p class="sub">Map outline drawn at ${esc(levels[li]?.name || '')}. Distance is the farthest downwind reach; area is the footprint at that level. ${esc(PLANNING_NOTE)}</p>
  ${S.cmp?.skipped?.length ? `<ul>${S.cmp.skipped.map(s => `<li>${esc(s)}</li>`).join('')}</ul>` : ''}`;
}

function fmtLevel(v, unit, c) {
  if (unit === 'ppm') return `${fmtPpm(v)} ppm${v >= 1e4 ? '' : ` · ${ppmToMgm3(v, c.mw).toPrecision(3)} mg/m³`}`;
  return `${v} ${unit}`;
}

/** Map legend: threat zones plus a line for every active map layer (volume, ERG overlay,
 *  point of interest). Re-rendered whenever a layer is toggled. */
function renderLegend(levels, hazard) {
  if (levels) { S.legend = { levels, hazard }; }
  const el = $('#legend');
  const r = S.result, L = S.legend;
  const ergOn = $('#btnERG').classList.contains('on') && S.ergOverlay;
  if (!r && !ergOn && !S.routes.length && !S.planRes && !(S.fac.length && mv.facVisible !== false)) { el.classList.add('hidden'); return; }
  el.classList.remove('hidden');
  const us = S.units === 'imperial';
  const muted = 'color:#8b9bb0';
  let h = '';
  if (r && L) {
    const isDisp = ['toxic', 'flammable', 'vce'].includes(L.hazard);
    const sorted = [...L.levels].sort((a, b) => b.value - a.value);
    h += `<div class="lg-title">${isDisp ? 'Peak concentration' : 'Threat zones'}</div>
    ${sorted.map(l => `<div class="lg-row"><span class="lg-sw" style="background:${l.color};box-shadow:0 0 8px ${l.color}"></span>${esc(l.name)} <span class="mono" style="margin-left:auto;${muted}">≥ ${l.unit === 'ppm' ? fmtPpm(l.value) : l.value} ${l.unit}</span></div>`).join('')}`;
    if (isDisp) {
      h += `<div class="lg-ramp" style="background:linear-gradient(90deg, transparent, ${sorted.slice().reverse().map(l => l.color).join(', ')}, #fff0f5)"></div>
      <div class="lg-row"><span class="lg-ic"><svg width="18" height="10"><line x1="0" y1="5" x2="18" y2="5" stroke="#cfd8e3" stroke-width="1.4" stroke-dasharray="3 3"/></svg></span>Wind-direction uncertainty ± ${Math.round(r.theta || 0)}°</div>
      ${r.thetaBasis ? `<div class="lg-note">${esc(r.thetaBasis)}</div>` : ''}
      <div class="lg-row"><span class="lg-ic"><svg width="18" height="10"><line x1="0" y1="5" x2="18" y2="5" stroke="#cfd8e3" stroke-width="1.4" stroke-dasharray="1 4" stroke-linecap="round"/></svg></span>Plume centreline</div>`;
    }
    h += `<div class="lg-row"><span class="lg-ic"><svg width="18" height="12"><path d="M1 11 A10 10 0 0 1 17 11" fill="none" stroke="#8b9bb0" stroke-width="1"/></svg></span>Range rings — distance from the source</div>`;
    if (mv.volume) {
      h += `<div class="lg-sec">Volume</div><div class="lg-note">Zones raised as stacked tiers, higher tier = higher concentration level. Heights are symbolic for reading the layers in 3-D — not the cloud's actual depth.</div>`;
    }
    if (S.probe) h += `<div class="lg-row"><span class="lg-ic"><svg width="18" height="12"><circle cx="9" cy="6" r="4" fill="none" stroke="#4cc9f0" stroke-width="2"/></svg></span>Threat-at-point location</div>`;
  }
  const facHits = S.facRows.filter(x => x.rank < Infinity).length;
  if (S.fac.length && mv.facVisible !== false) {
    h += `<div class="lg-sec">Critical facilities</div><div class="lg-note">${S.fac.length} loaded. Icon = category; a coloured ring marks a site inside a threat zone, the wind-shift band (grey) or an ERG area${facHits ? ` — <b>${facHits}</b> affected` : ''}. Click an icon for details.</div>`;
  }
  if (S.planRes?.P?.exits) {
    h += `<div class="lg-sec">Area evacuation plan</div>
      <div class="lg-row"><span class="lg-ic"><svg width="18" height="10"><line x1="0" y1="5" x2="18" y2="5" stroke="#2ee6a6" stroke-width="5" stroke-linecap="round" opacity=".75"/></svg></span>Evacuation corridors (wider = more of the area uses it)</div>
      <div class="lg-row"><span class="lg-ic"><svg width="18" height="12"><circle cx="9" cy="6" r="5" fill="#0b1220" stroke="#2ee6a6" stroke-width="2"/></svg></span>Exit / traffic-control point</div>
      <div class="lg-row"><span class="lg-ic"><svg width="18" height="10"><line x1="0" y1="5" x2="18" y2="5" stroke="#5ab0ff" stroke-width="3" stroke-dasharray="4 3"/></svg></span>Route from the exits to a shelter</div>`;
  }
  if (S.routes.length) {
    h += `<div class="lg-sec">Evacuation routes</div>
      <div class="lg-row"><span class="lg-sw" style="background:#2ee6a6"></span>Clear of the hazard areas</div>
      <div class="lg-row"><span class="lg-sw" style="background:#ffd166"></span>Through the wind-shift band</div>
      <div class="lg-row"><span class="lg-sw" style="background:#ff3b5c"></span>Through a threat zone (zone colour)</div>
      <div class="lg-note">Chevrons show the direction of travel; ● marks the destination. Planning aid only — confirm roads are open and the wind has not changed.</div>`;
  }
  if (r && r.kind === 'plume' && S.cmpPlan?.n) {
    const lv = r.zones[S.cmpLevel]?.name || '';
    h += `<div class="lg-sec">Model comparison · ${esc(lv)}</div>
      ${cmpAllMembers().filter(m => m.on).map(m => `<div class="lg-row"><span class="lg-ic"><svg width="18" height="10"><line x1="0" y1="5" x2="18" y2="5" stroke="${m.color}" stroke-width="2" stroke-dasharray="4 3"/></svg></span>${esc(m.label)}${m.group === 'import' ? ' (imported)' : ''}</div>`).join('')}
      <div class="lg-row"><span class="lg-ic"><svg width="18" height="10"><line x1="0" y1="5" x2="18" y2="5" stroke="#ffffff" stroke-width="3"/></svg></span>Planning area: union of ${S.cmpPlan.n} members</div>
      <div class="lg-row"><span class="lg-sw" style="background:linear-gradient(90deg, rgba(159,211,255,.1), rgba(159,211,255,.4))"></span>Shading: darker where more members agree</div>
      <div class="lg-note">A planning aid, not a prediction.</div>`;
  }
  if (ergOn) {
    const ov = S.ergOverlay, fromErg = ov.iso && ov.iso.m.v === ov.isoM && ov.pad.km.v === ov.padKm;
    const isoT = fromErg ? (us ? `${ov.iso.ft.raw} ft` : `${ov.iso.m.raw} m`) : (us ? `${Math.round(ov.isoM * 3.28084)} ft` : `${ov.isoM} m`);
    const padT = fromErg ? (us ? `${ov.pad.mi.raw} mi` : `${ov.pad.km.raw} km`) : (us ? `${(ov.padKm / 1.609344).toFixed(1)} mi` : `${ov.padKm} km`);
    h += `<div class="lg-sec">ERG overlay</div>
      <div class="lg-row"><span class="lg-sw" style="background:rgba(255,59,92,.25);border:1.5px solid #ff3b5c"></span>Initial isolation — ${esc(isoT)} all directions</div>
      ${ov.padKm > 0 ? `<div class="lg-row"><span class="lg-sw" style="background:rgba(177,140,255,.25);border:1.5px solid #b18cff"></span>Protective action — ${esc(padT)} downwind</div>` : ''}
      <div class="lg-note">${esc(fromErg ? ov.source : 'Manual distances')}</div>`;
  }
  el.innerHTML = `<button class="lg-toggle" title="Show or hide the layer notes">${S.legendCompact ? 'Details ▸' : 'Less ▾'}</button>` + h;
  el.classList.toggle('compact', !!S.legendCompact);
  el.querySelector('.lg-toggle').onclick = () => { S.legendCompact = !S.legendCompact; renderLegend(); };
}
function refreshLegend() { renderLegend(); }

// ───────────────────────── probe / threat at point ─────────────────────────
$('#btnProbe').addEventListener('click', () => setMode(S.mode === 'probe' ? null : 'probe'));
function doProbe(lngLat) {
  const r = S.result;
  if (!r || r.kind !== 'plume') return toast('Threat-at-point needs a dispersion result.', true);
  const [e, n] = S.frame.toENU(lngLat.lng, lngLat.lat);
  const ach = +$('#optACH').value || 0.5;
  S.probe = { lngLat, e, n, ach, data: r.pointAnalysis(e, n, ach) };
  refreshLegend();
  if (!probeMarker) { const el = document.createElement('div'); el.className = 'probe-marker'; probeMarker = new maplibregl.Marker({ element: el }); }
  probeMarker.setLngLat(lngLat).addTo(map);
  renderProbe();
  $('#poiSection')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
function renderProbe() {
  const p = S.probe, r = S.result; if (!p || !$('#poiBody')) return;
  const d = p.data;
  const lv = r.hazard === 'vce' ? presetLevels('flammable', 'lel') : S.levels;
  $('#poiBody').innerHTML = `
    <div class="poi-head"><span>${fmtDistance(d.distance, S.units)} from source · ${p.lngLat.lat.toFixed(5)}, ${p.lngLat.lng.toFixed(5)}</span></div>
    <canvas id="poiChart"></canvas>
    <div class="poi-stats">
      <div class="stat"><div class="k">Peak outdoor</div><div class="v">${fmtPpm(d.peakOut)} ppm</div></div>
      <div class="stat"><div class="k">Peak indoor</div><div class="v">${fmtPpm(d.peakIn)} ppm</div></div>
      <div class="stat"><div class="k">Arrival</div><div class="v">${d.arrival != null && d.peakOut > 1e-6 ? fmtDuration(d.arrival) : '—'}</div></div>
    </div>
    <p class="hint">Indoor: single-zone infiltration, ${p.ach} air changes/h (doors and windows closed, ventilation off). Dose outdoor ${fmtPpm(d.doseOut)} ppm·min, indoor ${fmtPpm(d.doseIn)} ppm·min over 60 min.
    ${d.peakOut > 0 ? lv.map(l => d.peakOut >= l.value ? `Exceeds <b style="color:${l.color}">${esc(l.name)}</b> outdoors${d.peakIn >= l.value ? ' and indoors' : ''}.` : '').filter(Boolean)[0] || 'Below all levels of concern.' : 'Outside the modelled plume.'}</p>`;
  drawSeries($('#poiChart'), [{ data: d.outdoor, color: '#ff9f1c', fill: true }, { data: d.indoor, color: '#4cc9f0' }], { levels: lv, unit: 'ppm', tMax: 3600 });
}

// cursor readout
map.on('mousemove', (e) => {
  const r = S.result, el = $('#cursorReadout');
  if (!r || !S.frame) { el.classList.add('hidden'); return; }
  const [x, y] = S.frame.toENU(e.lngLat.lng, e.lngLat.lat);
  const dist = Math.hypot(x, y);
  let txt = '';
  if (r.kind === 'plume') {
    const g = r.grid;
    const a = x * g.w[0] + y * g.w[1], b = x * g.cw[0] + y * g.cw[1];
    const i = Math.floor((a - g.aMin) / g.da), j = Math.floor((b - g.bMin) / g.db);
    const v = i >= 0 && j >= 0 && i < g.na && j < g.nb ? g.ppm[i * g.nb + j] : 0;
    if (v < Math.min(...S.levels.map(l => l.value)) / 50 && r.hazard !== 'vce') { el.classList.add('hidden'); return; }
    txt = `${fmtPpm(v)} ppm · ${fmtDistance(dist, S.units)}`;
  } else if (r.fire) {
    txt = `${(r.fire.flux(dist) / 1000).toFixed(1)} kW/m² · ${fmtDistance(dist, S.units)}`;
  } else if (r.blast) {
    return;
  }
  el.textContent = txt;
  el.style.left = e.point.x + 'px'; el.style.top = e.point.y + 'px';
  el.classList.remove('hidden');
});
map.on('mouseout', () => $('#cursorReadout').classList.add('hidden'));

// map toggles
$('#btnVolume').addEventListener('click', (e) => {
  const on = !mv.volume; mv.setVolume(on); e.currentTarget.classList.toggle('on', on); refreshLegend();
  if (on && map.getPitch() < 30) map.easeTo({ pitch: 55, duration: 900 });
});

// ───────────────────────── ERG overlay ─────────────────────────
function t1Summary(c) {
  const rows = c?.un ? table1(c.un) : [];
  if (!rows.length) return '';
  const r = rows.find(x => !/water/i.test(x[2])) || rows[0];
  const us = S.units === 'imperial';
  const iso = (d) => us ? `${d[1]} ft` : `${d[0]} m`, pd = (a, b) => us ? `${b} mi` : `${a} km`;
  const sm = r[3], lg = r[4];
  const t2 = table2Text(c.un);
  return `${t2 ? `<div class="hint" style="color:#ffb36b">ERG Table 2: reacts with water to release ${esc(t2)}.</div>` : ''}<div class="hint" style="color:#ff8fa3">ERG Table 1 (UN${esc(r[0])}): small spill — isolate ${iso(sm)}, protect ${pd(sm[2], sm[3])} day / ${pd(sm[4], sm[5])} night; large spill — ${lg === 'T3' ? 'see Table 3 (by container and wind)' : `isolate ${iso(lg)}, protect ${pd(lg[2], lg[3])} day / ${pd(lg[4], lg[5])} night`}. Use <b>ERG overlay</b> to draw them.</div>`;
}
const ERG = { row: null };
{
  $('#ergWind').innerHTML = T3_WIND.map(w => `<option value="${w.key}">${esc(w.label)}</option>`).join('');
}
function autoSpillSize() {
  const src = sourceParams();
  if (S.srcType === 'tank') { const p = containerById($('#t_preset').value); const v = p ? waterCapacity(p) : tankGeometry(src).volume; return v > 0.208 ? 'large' : 'small'; }
  if (S.srcType === 'direct') { const m = src.instantaneous ? src.mass : (src.rate || 0) * (src.duration || 0); return m > 200 ? 'large' : 'small'; }
  if (S.srcType === 'puddle') return (src.mass || 0) > 200 ? 'large' : 'small';
  return 'large';
}
$('#btnERG').addEventListener('click', () => {
  if (!S.site) return toast('Set the release location first.', true);
  const c = S.chem;
  $('#ergUN').value = c?.un || '';
  $('#ergPeriod').value = solarAltitude(incidentTime(), S.site.lat, S.site.lon) > 0 ? 'day' : 'night';
  $('#ergSpill').value = autoSpillSize();
  $('#ergWind').value = windBand(getQ('q_u10') ?? 3);
  ergLookup(true);
  $('#ergModal').classList.remove('hidden');
});
['#ergSpill', '#ergPeriod', '#ergName', '#ergCont', '#ergWind'].forEach(id => $(id).addEventListener('change', () => ergLookup(false)));
$('#ergUN').addEventListener('input', () => ergLookup(true));
function fmtD(d, unit) { return `${d.plus ? 'more than ' : ''}${d.v.toLocaleString()} ${unit}`; }
function ergLookup(resetName) {
  const un = $('#ergUN').value.trim().replace(/^(un|na)\s*/i, '');
  const rows = un ? table1(un) : [];
  const box = $('#ergLookup');
  $('#ergNameWrap').classList.toggle('hidden', rows.length < 2);
  if (resetName) {
    $('#ergName').innerHTML = rows.map((r, i) => `<option value="${i}">${esc(r[2])} (Guide ${esc(r[1])})</option>`).join('');
    // prefer the entry that matches the selected chemical's name
    const k = rows.findIndex(r => S.chem && r[2].toLowerCase().includes(S.chem.name.toLowerCase().split(',')[0]));
    if (k > 0) $('#ergName').value = k;
  }
  ERG.row = rows[+$('#ergName').value || 0] || null;
  const t3 = ERG.row && ERG.row[4] === 'T3' && $('#ergSpill').value === 'large' ? table3(ERG.row[0]) : null;
  $('#ergT3Row').classList.toggle('hidden', !t3);
  if (t3 && (resetName || !$('#ergCont').options.length || $('#ergCont').dataset.un !== ERG.row[0])) {
    $('#ergCont').innerHTML = t3.rows.map((r, i) => `<option value="${i}">${esc(r[0])}</option>`).join('');
    $('#ergCont').dataset.un = ERG.row[0];
    $('#ergCont').value = t3ContainerFor(t3, S.srcType === 'tank' ? $('#t_preset').value : '');
  }
  ERG.dist = null;
  if (!un) { box.className = 'ergbox none'; box.innerHTML = 'Enter a UN number to look up ERG Table 1.'; return; }
  if (!ERG.row) {
    const g = S.chem?.un === un ? S.chem.erg : null;
    const iso = g ? ergIsolation(g) : null;
    box.className = 'ergbox none';
    box.innerHTML = `UN${esc(un)} is not in ERG Table 1 (it is not a toxic-inhalation hazard or water-reactive TIH producer). Use the isolation distance in its orange guide${g ? ` (Guide ${esc(g)}${iso ? `: isolate at least ${iso.spill} m / ${Math.round(iso.spill * 3.28084 / 10) * 10} ft for a spill or leak` : ''})` : ''}; there is no Table 1 protective-action distance.`;
    if (iso) { $('#ergIso').value = iso.spill; $('#ergPad').value = 0; }
    return;
  }
  const d = ergDistances({ row: ERG.row, spill: $('#ergSpill').value, period: $('#ergPeriod').value, t3Container: +$('#ergCont').value || 0, wind: $('#ergWind').value });
  ERG.dist = d;
  $('#ergIso').value = d.iso.m.v; $('#ergPad').value = d.pad.km.v;
  const us = S.units === 'imperial';
  const t2 = table2Text(ERG.row[0]);
  const water = /when spilled in water/i.test(ERG.row[2]) ? `<div class="hint" style="margin-top:6px;color:#ffb36b">This entry applies when the material is spilled into water. Table 2: it produces ${esc(t2 || 'a toxic gas')}.</div>`
    : t2 ? `<div class="hint" style="margin-top:6px;color:#ffb36b">If spilled into water, use the “when spilled in water” entry — Table 2: produces ${esc(t2)}.</div>` : '';
  box.className = 'ergbox';
  box.innerHTML = `<b>UN${esc(ERG.row[0])} ${esc(ERG.row[2])}</b> · Guide ${esc(ERG.row[1])}
    <div class="ergd"><div class="iso"><div class="k">First isolate — all directions</div><div class="v">${us ? fmtD(d.iso.ft, 'ft') : fmtD(d.iso.m, 'm')}</div><div class="hint">${us ? fmtD(d.iso.m, 'm') : fmtD(d.iso.ft, 'ft')}</div></div>
    <div class="pad"><div class="k">Then protect — downwind, ${esc($('#ergPeriod').value)}</div><div class="v">${us ? fmtD(d.pad.mi, 'mi') : fmtD(d.pad.km, 'km')}</div><div class="hint">${us ? fmtD(d.pad.km, 'km') : fmtD(d.pad.mi, 'mi')}</div></div></div>
    <div class="hint" style="margin-top:6px">${esc(d.source)}${d.pad.km.plus ? ' — “+” means the distance can be larger in some weather; the map shows the stated value.' : ''}</div>${water}`;
}
$('#ergApply').addEventListener('click', () => {
  const iso = +$('#ergIso').value || 0, pad = (+$('#ergPad').value || 0) * 1000;
  const f = makeLocalFrame(S.site.lat, S.site.lon);
  const dirTo = ((+$('#windDir').value + 180) % 360) * Math.PI / 180;
  const w = [Math.sin(dirTo), Math.cos(dirTo)], cw = [-w[1], w[0]];
  const P = (a, b) => f.toLngLat(a * w[0] + b * cw[0], a * w[1] + b * cw[1]);
  const ring = []; for (let k = 0; k <= 72; k++) { const t = 2 * Math.PI * k / 72; ring.push(f.toLngLat(iso * Math.sin(t), iso * Math.cos(t))); }
  const fc = { type: 'FeatureCollection', features: [
    { type: 'Feature', properties: { color: '#ff3b5c' }, geometry: { type: 'Polygon', coordinates: [ring] } },
    ...(pad > 0 ? [{ type: 'Feature', properties: { color: '#b18cff' }, geometry: { type: 'Polygon', coordinates: [[P(0, pad / 2), P(pad, pad / 2), P(pad, -pad / 2), P(0, -pad / 2), P(0, pad / 2)]] } }] : []),
  ] };
  mv.setERG(fc);
  S.ergOverlay = { ...(ERG.dist || { source: 'manual entry' }), isoM: iso, padKm: pad / 1000, lat: S.site.lat, lon: S.site.lon, dirTo };
  $('#btnERG').classList.add('on');
  $('#ergModal').classList.add('hidden');
  refreshLegend(); refreshFacilities(); S.evacC = null;
  const us = S.units === 'imperial';
  const ov = S.ergOverlay, fromErg = ov.iso && ov.iso.m.v === iso && ov.pad.km.v === pad / 1000;
  const isoT = fromErg ? (us ? `${ov.iso.ft.raw} ft` : `${ov.iso.m.raw} m`) : (us ? `${Math.round(iso * 3.28084)} ft` : `${iso} m`);
  const padT = fromErg ? (us ? `${ov.pad.mi.raw} mi` : `${ov.pad.km.raw} km`) : (us ? `${(pad / 1609.344).toFixed(1)} mi` : `${pad / 1000} km`);
  toast(`ERG overlay: isolate ${isoT} (red), protect ${padT} downwind (${$('#ergPeriod').value}, violet).`, false, 6000);
});
$('#ergClear').addEventListener('click', () => { mv.setERG({ type: 'FeatureCollection', features: [] }); $('#btnERG').classList.remove('on'); $('#ergModal').classList.add('hidden'); refreshLegend(); refreshFacilities(); S.evacC = null; });

// ───────────────────────── critical facilities ─────────────────────────
const facById = (id) => S.fac.find(f => f.id === id);
function ergActive() {
  const o = S.ergOverlay;
  return $('#btnERG').classList.contains('on') && o?.lat != null ? { lat: o.lat, lon: o.lon, dirTo: o.dirTo, isoM: o.isoM, padM: o.padKm * 1000 } : null;
}
/** Downwind / crosswind / upwind of the source, from the modelled (or entered) wind. */
function windRel(brg) {
  const from = S.result?.met?.windFromDeg ?? +$('#windDir').value;
  const d = Math.abs(((brg - (from + 180)) % 360 + 540) % 360 - 180);
  return d <= 45 ? 'downwind' : d >= 135 ? 'upwind' : 'crosswind';
}
function refreshFacilities() {
  S.facRows = assessFacilities(S.fac, { result: S.result, frame: S.result ? S.frame : null, site: S.site, erg: ergActive(), ach: +$('#optACH').value || 0.5 });
  const byId = new Map(S.facRows.map(r => [r.f.id, r]));
  mv.setFacilities({ type: 'FeatureCollection', features: S.fac.map(f => {
    const r = byId.get(f.id), st = r && r.rank < Infinity ? rowStatus(r) : null;
    const props = { id: f.id, cat: FAC_CATS[f.cat] ? f.cat : 'other', label: catOf(f.cat).sensitive ? '' : f.name, rank: r && r.rank < Infinity ? -100 + r.rank : 0 };
    if (st) props.hit = st.color;
    return { type: 'Feature', properties: props, geometry: { type: 'Point', coordinates: [f.lon, f.lat] } };
  }) });
  renderFacSection();
  if (!$('#facDrawer').classList.contains('hidden')) renderFacList();
  refreshLegend();
}
function persistFac() { if (!saveFacilities(S.fac)) toast('Browser storage is full. Export the facility list to keep it.', true, 7000); refreshFacilities(); }
// The register changed (another page, another tab, or a sync with the agency): reload it.
let facLive = false; // set once the map is ready
onFacilities(() => { S.fac = loadFacilities(); if (facLive) refreshFacilities(); });
const facShown = (r) => !S.facCritOnly || r.f.critical || isSensitive(r.f);
function lifeTag(f) { const l = lifelineOf(f.lifeline); return `${f.critical ? '<span class="fchip" style="--c:#ff9f1c">Critical</span> ' : ''}${l ? `<span class="fchip" style="--c:${l.color}">${esc(l.short)}</span>` : ''}`; }

function chip(st) { return `<span class="fchip" style="--c:${st.color}">${esc(st.text)}</span>`; }
function facIcon(f) { const c = catOf(f.cat); return `<span class="ficon" style="--c:${c.color}" title="${esc(c.label)}">${c.icon}</span>`; }

/** Results-panel section: which critical facilities fall inside the risk areas. */
function renderFacSection() {
  const el = $('#facSection'); if (!el) return;
  const U = S.units, rows = S.facRows, hit = rows.filter(r => r.rank < Infinity && facShown(r));
  if (!S.fac.length) {
    el.innerHTML = `<h3>Critical facilities</h3><p class="hint">Add schools, hospitals, fire and police stations, water and energy facilities, shelters and STEAR registrants to see which fall inside the risk areas.</p><button class="small" data-openfac>Add facilities…</button>`;
    el.querySelector('[data-openfac]').onclick = openFacDrawer;
    return;
  }
  // summary by status
  const groups = new Map();
  for (const r of hit) { const st = rowStatus(r); const g = groups.get(st.text) || { st, n: 0, pop: 0 }; g.n++; g.pop += r.f.pop || 0; groups.set(st.text, g); }
  const pop = hit.reduce((a, r) => a + (r.f.pop || 0), 0);
  const steer = hit.filter(r => r.f.cat === 'steer'), steerPop = steer.reduce((a, r) => a + (r.f.pop || 1), 0);
  const shelters = rows.filter(r => catOf(r.f.cat).refuge);
  const badShel = shelters.filter(r => r.rank < Infinity);
  const okShel = shelters.filter(r => r.rank === Infinity).sort((a, b) => (windRel(a.brg) === 'downwind') - (windRel(b.brg) === 'downwind') || a.dist - b.dist).slice(0, 5);
  const checked = [S.result?.kind === 'plume' ? `modelled zones and the ± ${Math.round(S.result.theta)}° wind-shift band` : S.result ? 'modelled zones' : null, ergActive() ? 'the ERG overlay' : null].filter(Boolean).join(' and ');
  const MAX = 150;
  const line = (r) => {
    const st = rowStatus(r), f = r.f;
    const conc = r.peakOut != null ? `<span>${fmtPpm(r.peakOut)} ppm out · ${fmtPpm(r.peakIn)} in</span>` : '';
    return `<div class="frow" data-fac="${esc(f.id)}" tabindex="0" title="Show on map${S.result?.kind === 'plume' ? ' and open the threat-at-point chart' : ''}">
      ${facIcon(f)}<div class="fmain"><div class="fname">${esc(isSensitive(f) ? publicName(f) : f.name)}</div>${f.critical || f.lifeline ? `<div class="fmeta">${lifeTag(f)}</div>` : ''}
      <div class="fmeta">${fmtDistance(r.dist, U)} ${compass(r.brg)} · ${windRel(r.brg)}${r.arrival != null ? ` · arrives ≈ ${fmtDuration(r.arrival)}` : ''}${f.pop ? ` · ${Math.round(f.pop).toLocaleString()} ${f.cat === 'steer' ? 'in household' : 'occupants'}` : ''}</div>
      ${conc ? `<div class="fmeta">${conc}${r.inZone ? `; indoors still ≥ ${esc(r.inZone.name)}` : r.zone && r.peakIn != null ? '; below all levels indoors' : ''}</div>` : ''}</div>${chip(st)}</div>`;
  };
  el.innerHTML = `<h3>Critical facilities <span class="hint" style="text-transform:none;letter-spacing:0">· ${hit.length} of ${S.facCritOnly ? `${S.fac.filter(f => f.critical || isSensitive(f)).length} critical` : S.fac.length} affected</span></h3>
    <label class="chk" style="margin:2px 0 6px"><input type="checkbox" data-critonly${S.facCritOnly ? ' checked' : ''}> Critical only <span class="hint" style="margin:0">(STEAR registrants always shown)</span></label>
    ${checked ? '' : '<p class="hint">Run the model or draw the ERG overlay to check facilities against the risk areas.</p>'}
    ${groups.size ? `<div class="fsum">${[...groups.values()].map(g => `<span class="fchip" style="--c:${g.st.color}">${g.n} · ${esc(g.st.text)}</span>`).join('')}</div>` : checked ? '<p class="hint">No loaded facility is inside the risk areas.</p>' : ''}
    ${pop ? `<p class="hint">≈ ${Math.round(pop).toLocaleString()} people recorded at the affected sites (where occupancy, capacity or household size was given).</p>` : ''}
    ${steer.length ? `<div class="warn steer">♿ <b>${steer.length} STEAR registrant${steer.length > 1 ? 's' : ''}</b> (≈ ${steerPop} ${steerPop > 1 ? 'people' : 'person'}) in the risk areas. They may need individual notification, transport or medical support to shelter in place or evacuate.</div>` : ''}
    ${badShel.length ? `<div class="warn">⛺ <b>Do not use</b>: shelter${badShel.length > 1 ? 's' : ''} inside a risk area: ${badShel.map(r => `${esc(r.f.name)} (${esc(rowStatus(r).text)})`).join('; ')}.</div>` : ''}
    ${okShel.length && checked ? `<div class="fshel"><div class="hint"><b>Shelters clear of the risk areas</b> (crosswind or upwind listed first):</div>${okShel.map(r => `<div class="frow small" data-fac="${esc(r.f.id)}" tabindex="0">${facIcon(r.f)}<div class="fmain"><div class="fname">${esc(r.f.name)}</div><div class="fmeta">${fmtDistance(r.dist, U)} ${compass(r.brg)} of the source · ${windRel(r.brg)}${r.f.pop ? ` · capacity ${Math.round(r.f.pop).toLocaleString()}` : ''}</div></div></div>`).join('')}</div>` : ''}
    <div class="flist">${hit.slice(0, MAX).map(line).join('')}</div>
    ${hit.length > MAX ? `<p class="hint">+ ${hit.length - MAX} more. Export the list (Export ▾ → Facilities at risk).</p>` : ''}
    <p class="hint">${checked ? `Checked against ${checked}. ` : ''}Peak concentrations are at ground level outdoors and inside with ${+$('#optACH').value || 0.5} air changes/h. <a href="#" data-openfac>Manage facilities</a></p>`;
  el.querySelectorAll('[data-openfac]').forEach(a => a.onclick = (e) => { e.preventDefault(); openFacDrawer(); });
  el.querySelector('[data-critonly]')?.addEventListener('change', (e) => { S.facCritOnly = e.target.checked; renderFacSection(); refreshLegend(); });
  el.querySelectorAll('[data-fac]').forEach(d => { const go = () => focusFacility(d.dataset.fac); d.onclick = go; d.onkeydown = (e) => { if (e.key === 'Enter') go(); }; });
}
function focusFacility(id) {
  const f = facById(id); if (!f) return;
  map.flyTo({ center: [f.lon, f.lat], zoom: Math.max(map.getZoom(), 14), duration: 900 });
  if (S.result?.kind === 'plume') doProbe({ lng: f.lon, lat: f.lat });
  facPopup(id);
}
let facPop = null;
function facPopup(id) {
  const f = facById(id); if (!f) return;
  const r = S.facRows.find(x => x.f.id === id), c = catOf(f.cat);
  const st = r && r.rank < Infinity ? rowStatus(r) : null;
  const html = `<div class="facpop"><div class="fname">${c.icon} ${esc(f.name)}</div><div class="hint">${esc(c.label)}${f.addr ? ' · ' + esc(f.addr) : ''}</div>
    ${f.pop ? `<div class="hint">${f.cat === 'steer' ? 'Household' : catOf(f.cat).refuge ? 'Shelter capacity' : 'Occupants / capacity'}: ${Math.round(f.pop).toLocaleString()}</div>` : catOf(f.cat).refuge ? '<div class="hint" style="color:#ffd166">Capacity not set. Edit to add it</div>' : ''}${f.afn || f.pets ? `<div class="hint">${[f.afn && '♿ accessible / functional needs', f.pets && '🐾 pets accepted'].filter(Boolean).join(' · ')}</div>` : ''}
    ${f.critical || f.lifeline ? `<div class="hint">${f.critical ? 'Critical infrastructure' : ''}${f.critical && f.lifeline ? ' · ' : ''}${esc(lifelineOf(f.lifeline)?.label || '')}</div>` : ''}
    ${f.notes ? `<div class="hint">${esc(f.notes)}</div>` : ''}
    ${r ? `<div style="margin:6px 0 2px">${st ? chip(st) : '<span class="hint">Outside the risk areas</span>'} <span class="hint">${fmtDistance(r.dist, S.units)} ${compass(r.brg)} of the source</span></div>` : ''}
    ${r?.peakOut != null ? `<div class="hint">Peak ${fmtPpm(r.peakOut)} ppm outdoors · ${fmtPpm(r.peakIn)} ppm indoors${r.arrival != null ? ` · arrives ≈ ${fmtDuration(r.arrival)}` : ''}</div>` : ''}
    <div class="hint" style="margin-top:4px">${esc(f.src || '')}</div>
    <div class="row btns" style="margin-top:8px">${S.result ? '<button data-fp="route">🛣 Route out</button>' : ''}${S.result?.kind === 'plume' ? '<button data-fp="probe">⌖ Threat here</button>' : ''}<button data-fp="edit">Edit</button><button data-fp="del">Delete</button></div></div>`;
  facPop?.remove();
  facPop = new maplibregl.Popup({ maxWidth: '300px', offset: 12 }).setLngLat([f.lon, f.lat]).setHTML(html).addTo(map);
  const el = facPop.getElement();
  el.querySelector('[data-fp="route"]')?.addEventListener('click', () => { facPop.remove(); routeFromPoint({ lon: f.lon, lat: f.lat, label: publicName(f), fac: f.id }); });
  el.querySelector('[data-fp="probe"]')?.addEventListener('click', () => doProbe({ lng: f.lon, lat: f.lat }));
  el.querySelector('[data-fp="edit"]').addEventListener('click', () => { facPop.remove(); openFacModal(f); });
  el.querySelector('[data-fp="del"]').addEventListener('click', () => { if (!confirm(`Delete “${f.name}”?`)) return; S.fac = S.fac.filter(x => x.id !== id); facPop.remove(); persistFac(); });
}

// add / edit modal
const catOptions = (sel) => Object.entries(FAC_CATS).map(([k, c]) => `<option value="${k}"${k === sel ? ' selected' : ''}>${c.icon} ${esc(c.label)}</option>`).join('');
function openFacModal(f) {
  const isNew = !f.id;
  $('#fm_title').textContent = isNew ? 'Add a critical facility' : 'Edit facility';
  $('#fm_cat').innerHTML = catOptions(f.cat || S.lastFacCat || 'school');
  $('#fm_name').value = f.name || ''; $('#fm_lat').value = f.lat?.toFixed(6) ?? ''; $('#fm_lon').value = f.lon?.toFixed(6) ?? '';
  $('#fm_addr').value = f.addr || ''; $('#fm_pop').value = f.pop ?? ''; $('#fm_notes').value = f.notes || '';
  $('#fm_afn').checked = !!f.afn; $('#fm_pets').checked = !!f.pets;
  { const d = isNew ? facilityDefaults(f.cat || S.lastFacCat || 'school') : f; $('#fm_crit').checked = !!d.critical; $('#fm_life').innerHTML = `<option value="">None</option>${LIFELINES.map(l => `<option value="${l.id}"${l.id === d.lifeline ? ' selected' : ''}>${esc(l.label)}</option>`).join('')}`; $('#facModal').dataset.touched = ''; }
  syncFacModal();
  $('#facModal').dataset.id = f.id || '';
  $('#facModal').classList.remove('hidden');
  setTimeout(() => $('#fm_name').focus(), 30);
  if (isNew && !f.addr) reverseGeocode(f.lat, f.lon).then(t => { if (!$('#fm_addr').value && t) $('#fm_addr').value = t; }).catch(() => {});
}
function syncFacModal() { $('#fm_steerNote').hidden = !isSensitive({ cat: $('#fm_cat').value }); const sh = !!catOf($('#fm_cat').value).refuge; $('#fm_shelterOpts').classList.toggle('hidden', !sh); $('#fm_pop').placeholder = sh ? 'shelter capacity (people)' : 'optional'; }
$('#fm_cat').addEventListener('change', () => {
  // a new facility takes the category's suggested critical flag and lifeline until the user changes them
  if (!$('#facModal').dataset.id && !$('#facModal').dataset.touched) { const d = facilityDefaults($('#fm_cat').value); $('#fm_crit').checked = d.critical; $('#fm_life').value = d.lifeline; }
  syncFacModal();
});
for (const id of ['#fm_crit', '#fm_life']) $(id).addEventListener('change', () => { $('#facModal').dataset.touched = '1'; });
$('#fm_save').addEventListener('click', () => {
  const lat = parseFloat($('#fm_lat').value), lon = parseFloat($('#fm_lon').value);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return toast('Enter a latitude and longitude.', true);
  const cat = $('#fm_cat').value; S.lastFacCat = cat;
  const rec = { name: $('#fm_name').value.trim() || `${catOf(cat).label} (unnamed)`, cat, lat, lon, addr: $('#fm_addr').value.trim() || undefined,
    pop: +$('#fm_pop').value > 0 ? +$('#fm_pop').value : undefined, notes: $('#fm_notes').value.trim() || undefined,
    afn: catOf(cat).refuge && $('#fm_afn').checked || undefined, pets: catOf(cat).refuge && $('#fm_pets').checked || undefined,
    critical: $('#fm_crit').checked, lifeline: $('#fm_life').value };
  const id = $('#facModal').dataset.id;
  if (id) { const f = facById(id); if (f.cat !== cat && !f.ciSector) rec.ciSector = facilityDefaults(cat).ciSector; Object.assign(f, rec); }
  else S.fac.push({ id: newId(), src: 'added by hand', ciSector: facilityDefaults(cat).ciSector, ...rec });
  $('#facModal').classList.add('hidden');
  persistFac();
  toast(`${id ? 'Updated' : 'Added'} ${rec.name}.`);
});

// drawer
function openFacDrawer() { openDrawer('facDrawer'); renderFacDrawer(); }
$('#btnFacilities').addEventListener('click', () => { if ($('#facDrawer').classList.contains('hidden')) openFacDrawer(); else $('#facDrawer').classList.add('hidden'); });
$('#btnAddFac').addEventListener('click', () => setMode(S.mode === 'addfac' ? null : 'addfac'));
$('#btnFacLayer').addEventListener('click', (e) => { const on = mv.facVisible === false; mv.setFacilitiesVisible(on); e.currentTarget.classList.toggle('on', on); refreshLegend(); });
function defaultOsmRadius() {
  if (S.result?.zones?.length) return Math.min(25, Math.max(1, Math.ceil(Math.max(...S.result.zones.map(z => z.reach || z.distance || 0)) * 1.3 / 1000)));
  if (S.result) return Math.min(25, Math.max(1, Math.ceil(Math.max(...(S.result.thermal?.zones || S.result.blast?.zones || []).map(z => z.distance || 0), 500) * 1.5 / 1000)));
  return 5;
}
function renderFacDrawer() {
  const us = S.units === 'imperial';
  const radii = [1, 2, 3, 5, 8, 10, 15, 20, 25];
  const def = defaultOsmRadius(), defR = radii.find(x => x >= def) || 25;
  $('#facBody').innerHTML = `
    <p class="hint" style="margin-top:0">These come from the one facilities register the whole toolkit uses (<a href="facilities.html">Facilities page</a>). They are checked against the threat zones, the wind-shift band and the ERG overlay every time you run the model or draw the overlay.</p>
    <p class="hint">${esc(syncText())}</p>
    <div class="row btns"><button data-addfac class="toggle">✚ Add on map</button><button id="facImport">Import file…</button></div>
    <label style="margin-top:6px">Category for imported rows with no recognisable type<select id="facDefCat"><option value="">Guess from type / name (else “Other”)</option>${catOptions('')}</select></label>
    <p class="hint">CSV (latitude / longitude columns), GeoJSON or KML, for example HIFLD Open layers, county GIS exports, shelter lists or a STEAR export. Names, type, address, capacity or household size are picked up when present.</p>
    <h3>From OpenStreetMap</h3>
    <div class="row two"><label>Radius around ${S.site ? 'the release point' : 'the map centre'}<select id="osmR">${radii.map(k => `<option value="${k}"${k === defR ? ' selected' : ''}>${us ? `${(k / 1.609344).toFixed(k < 3 ? 1 : 0)} mi (${k} km)` : `${k} km`}</option>`).join('')}</select></label>
    <div class="row btns" style="align-self:end;margin:0"><button id="osmGo" class="primary-soft" style="width:100%">Find facilities</button></div></div>
    <div class="osmcats">${Object.entries(FAC_CATS).filter(([, c]) => c.osm.length).map(([k, c]) => `<label class="chk"><input type="checkbox" value="${k}"${c.on ? ' checked' : ''}> ${c.icon} ${esc(c.label)}</label>`).join('')}</div>
    <p class="hint">Coverage varies by area; check that key sites are present. Only the centre point and radius are sent to the OpenStreetMap Overpass service. Data © OpenStreetMap contributors (ODbL).</p>
    <h3>Register <span id="facCount"></span></h3>
    <div class="row two"><label style="margin:0"><input id="facFilter" placeholder="Filter by name or address"></label><label style="margin:0"><select id="facCatF"><option value="">All categories</option>${catOptions('')}</select></label></div>
    <div id="facList"></div>
    <div class="row btns" style="margin-top:10px"><button id="facExpGeo">Export library (GeoJSON)</button><button id="facClrOsm">Remove OSM items</button><button id="facClr">Clear all</button></div>
    <p class="hint">Kept in this browser and, when you are signed in, shared with your agency. STEAR registrant records are personal information: they stay on this device only and are never sent to the server. Their names are hidden on the map and replaced by the address in printed reports and CSV exports. Remove them when no longer needed and follow your agency's data-handling rules.</p>`;
  $$('#facBody [data-addfac]').forEach(b => b.onclick = () => { setMode(S.mode === 'addfac' ? null : 'addfac'); if (innerWidth < 860) $('#facDrawer').classList.add('hidden'); });
  $('#facImport').onclick = () => {
    const inp = document.createElement('input'); inp.type = 'file'; inp.multiple = true; inp.accept = '.csv,.txt,.geojson,.json,.kml';
    inp.onchange = async () => {
      for (const file of inp.files) {
        try {
          const { items, skipped, format } = parseFacilityFile(file.name, await file.text(), $('#facDefCat').value);
          const n = mergeFacilities(S.fac, items);
          const cats = {}; items.forEach(f => cats[f.cat] = (cats[f.cat] || 0) + 1);
          toast(`${file.name} (${format}): added ${n} of ${items.length}${skipped ? `, ${skipped} rows without coordinates skipped` : ''}${items.length - n ? `, ${items.length - n} duplicates ignored` : ''}. ${Object.entries(cats).map(([k, v]) => `${v} ${catOf(k).label}`).join(', ')}.`, false, 9000);
        } catch (e) { toast(`${file.name}: ${e.message}`, true, 8000); }
      }
      persistFac(); fitFacilities();
    };
    inp.click();
  };
  $('#osmGo').onclick = async () => {
    const cats = $$('.osmcats input:checked').map(i => i.value);
    if (!cats.length) return toast('Choose at least one category.', true);
    const c = S.site || { lat: map.getCenter().lat, lon: map.getCenter().lng };
    const R = +$('#osmR').value * 1000;
    $('#osmGo').disabled = true; $('#osmGo').textContent = 'Searching…';
    try {
      const items = await fetchOSMFacilities(c.lat, c.lon, R, cats);
      const n = mergeFacilities(S.fac, items);
      persistFac();
      toast(`OpenStreetMap: ${items.length} found, ${n} new added.`);
    } catch (e) { toast(e.message, true, 8000); }
    finally { $('#osmGo').disabled = false; $('#osmGo').textContent = 'Find facilities'; }
  };
  $('#facFilter').oninput = renderFacList; $('#facCatF').onchange = renderFacList;
  $('#facExpGeo').onclick = () => download('facilities.geojson', JSON.stringify({ type: 'FeatureCollection', features: S.fac.map(f => ({ type: 'Feature', properties: { name: f.name, category: f.cat, address: f.addr, occupants: f.pop, notes: f.notes, source: f.src }, geometry: { type: 'Point', coordinates: [f.lon, f.lat] } })) }, null, 1), 'application/geo+json');
  $('#facClrOsm').onclick = () => { const n = S.fac.filter(f => f.src === 'OpenStreetMap').length; if (n && confirm(`Remove ${n} OpenStreetMap facilities from the register? When shared, they are removed for everyone in your agency.`)) { S.fac = S.fac.filter(f => f.src !== 'OpenStreetMap'); persistFac(); } };
  $('#facClr').onclick = () => { if (S.fac.length && confirm(`Remove all ${S.fac.length} facilities from the register? When shared, they are removed for everyone in your agency.`)) { S.fac = []; persistFac(); } };
  setMode(S.mode);
  renderFacList();
}
function renderFacList() {
  const box = $('#facList'); if (!box) return;
  const q = ($('#facFilter').value || '').toLowerCase(), cf = $('#facCatF').value;
  const byId = new Map(S.facRows.map(r => [r.f.id, r]));
  const list = S.fac.filter(f => (!cf || f.cat === cf) && (!q || `${f.name} ${f.addr || ''} ${f.notes || ''}`.toLowerCase().includes(q)))
    .sort((a, b) => (byId.get(a.id)?.rank ?? Infinity) - (byId.get(b.id)?.rank ?? Infinity) || a.name.localeCompare(b.name));
  $('#facCount').textContent = `(${S.fac.length})`;
  const MAX = 400;
  box.innerHTML = list.length ? list.slice(0, MAX).map(f => {
    const r = byId.get(f.id), st = r && r.rank < Infinity ? rowStatus(r) : null;
    return `<div class="frow small">${facIcon(f)}<div class="fmain"><div class="fname">${esc(f.name)}</div><div class="fmeta">${esc(catOf(f.cat).label)}${r && S.site ? ` · ${fmtDistance(r.dist, S.units)} ${compass(r.brg)}` : ''} · ${esc(f.src || '')}</div></div>
      ${st ? chip(st) : ''}<button class="icon" data-fz="${esc(f.id)}" title="Show on map">⌖</button><button class="icon" data-fe="${esc(f.id)}" title="Edit">✎</button><button class="icon" data-fd="${esc(f.id)}" title="Delete">✕</button></div>`;
  }).join('') + (list.length > MAX ? `<p class="hint">Showing ${MAX} of ${list.length}. Filter to narrow.</p>` : '')
    : `<p class="hint">${S.fac.length ? 'Nothing matches the filter.' : 'No facilities yet.'}</p>`;
  box.querySelectorAll('[data-fz]').forEach(b => b.onclick = () => { const f = facById(b.dataset.fz); map.flyTo({ center: [f.lon, f.lat], zoom: Math.max(map.getZoom(), 14) }); facPopup(f.id); });
  box.querySelectorAll('[data-fe]').forEach(b => b.onclick = () => openFacModal(facById(b.dataset.fe)));
  box.querySelectorAll('[data-fd]').forEach(b => b.onclick = () => { S.fac = S.fac.filter(f => f.id !== b.dataset.fd); persistFac(); });
}
function fitFacilities() {
  if (!S.fac.length || S.site) return;
  const b = S.fac.reduce((bb, f) => bb.extend([f.lon, f.lat]), new maplibregl.LngLatBounds([S.fac[0].lon, S.fac[0].lat], [S.fac[0].lon, S.fac[0].lat]));
  map.fitBounds(b, { padding: 60, maxZoom: 14, duration: 900 });
}
/** Report section (STEAR registrants listed by address only). */
function facReportHTML() {
  const hit = S.facRows.filter(r => r.rank < Infinity && facShown(r));
  if (!S.fac.length) return '';
  const U = S.units;
  const shel = S.facRows.filter(r => catOf(r.f.cat).refuge && r.rank === Infinity).sort((a, b) => a.dist - b.dist).slice(0, 5);
  return `<h2>Critical facilities in the risk areas</h2>
  <p class="sub">${hit.length} of ${S.fac.length} facilities affected (modelled zones${S.result?.kind === 'plume' ? `, ± ${Math.round(S.result.theta)}° wind-shift band` : ''}${ergActive() ? ', ERG overlay' : ''}).</p>
  ${hit.length ? `<table class="zt"><tr><th>Facility</th><th>Category</th><th>Lifeline</th><th>Status</th><th>Distance</th><th>Arrival</th><th>Peak out / in (ppm)</th></tr>
  ${hit.map(r => { const st = rowStatus(r); return `<tr><td>${esc(publicName(r.f))}${r.f.pop ? ` <span class="sub">(${Math.round(r.f.pop).toLocaleString()})</span>` : ''}</td><td>${esc(catOf(r.f.cat).label)}</td><td>${r.f.critical ? 'Critical' : ''}${r.f.critical && r.f.lifeline ? ', ' : ''}${esc(lifelineOf(r.f.lifeline)?.label || '')}</td><td><span class="sw" style="background:${st.color}"></span>${esc(st.text)}</td><td>${fmtDistance(r.dist, U)} ${compass(r.brg)}</td><td>${r.arrival != null ? fmtDuration(r.arrival) : ''}</td><td>${r.peakOut != null ? `${fmtPpm(r.peakOut)} / ${fmtPpm(r.peakIn)}` : ''}</td></tr>`; }).join('')}</table>` : ''}
  ${shel.length ? `<p class="sub">Nearest shelters outside the risk areas: ${shel.map(r => `${esc(r.f.name)} (${fmtDistance(r.dist, U)} ${compass(r.brg)}, ${windRel(r.brg)})`).join('; ')}.</p>` : ''}`;
}
refreshFacilities();
$('#optACH').addEventListener('change', () => { if (S.result) refreshFacilities(); });
// ───────────────────────── evacuation routes ─────────────────────────
const fmtTime = (s) => s < 90 ? `${Math.max(1, Math.round(s / 60))} min` : s < 3600 ? `${Math.round(s / 60)} min` : `${Math.floor(s / 3600)} h ${Math.round(s % 3600 / 60)} min`;
function outerReach() {
  const r = S.result; if (!r) return 0;
  return Math.max(0, ...(r.kind === 'plume' ? r.zones.map(z => z.reach || z.distance || 0) : (r.thermal?.zones || r.blast?.zones || []).map(z => z.distance || 0)));
}
/** Road graph around the release covering the given points (re-downloaded only when it must grow). */
async function ensureGraph(points = []) {
  if (!S.site) throw new Error('Set the release location first.');
  const f = makeLocalFrame(S.site.lat, S.site.lon);
  let need = Math.max(3000, outerReach() * 1.5 + 2500, ergActive() ? ergActive().padM + 2000 : 0);
  for (const p of points) { const [x, y] = f.toENU(p.lon, p.lat); need = Math.max(need, Math.max(Math.abs(x), Math.abs(y)) + 2500); }
  need = Math.min(Math.ceil(need / 1000) * 1000, 20000);
  const G = S.roadGraph;
  if (G && Math.abs(G.lat - S.site.lat) < 1e-6 && Math.abs(G.lon - S.site.lon) < 1e-6 && G.R >= need) return G;
  status(`Downloading roads within ${fmtDistance(need, S.units)}…`, true);
  try {
    S.roadGraph = await fetchRoadGraph(S.site.lat, S.site.lon, need, { onProgress: (m) => status(m, true) });
  } finally { status('Ready'); }
  S.evacC = null;
  if (S.roadGraph.nodes < 2) throw new Error('No roads found around the release point.');
  return S.roadGraph;
}
function evacCost(G) {
  const key = `${G.R}|${S.evac.band}|${S.evac.erg}`;
  if (S.evacC && S.evacC.key === key && S.evacC.result === S.result) return S.evacC;
  const H = hazardField({ result: S.result, frame: S.frame, erg: ergActive(), avoidBand: S.evac.band, avoidErg: S.evac.erg });
  S.evacC = { key, result: S.result, H, C: classifyGraph(G, H) };
  return S.evacC;
}
/** Compute one route. start {lon, lat, label}; returns a route object, or {skip: reason}. */
function computeRoute(G, start, dest, destPt) {
  const { H, C } = evacCost(G);
  const s0 = snap(G, start.lon, start.lat);
  if (!s0 || s0.d > 1500) return { skip: 'no road within 1 mile' };
  let isTarget, toLabel = null, endLL = null, note = '';
  let mode = dest;
  if (mode === 'shelter') {
    const shel = S.facRows.filter(r => catOf(r.f.cat).refuge && r.rank === Infinity && covers(G, r.f.lon, r.f.lat));
    const tgt = new Map();
    for (const r of shel) { const sn = snap(G, r.f.lon, r.f.lat); if (sn && sn.d < 1000 && C.ncat[sn.i] === 0) tgt.set(sn.i, r.f); }
    if (tgt.size) { isTarget = (i) => tgt.has(i); toLabel = (i) => tgt.get(i).name; endLL = (i) => [tgt.get(i).lon, tgt.get(i).lat]; }
    else { mode = 'safe'; note = 'No clear shelter in range — routed to the nearest safe area instead.'; }
  }
  if (mode === 'safe') {
    isTarget = safeTest(G, C, H, 250);
    if (isTarget(s0.i)) return { skip: 'already outside the hazard areas' };
    toLabel = () => 'Safe area';
  }
  if (mode === 'point') {
    const t = snap(G, destPt.lon, destPt.lat);
    if (!t) return { skip: 'no road near the destination' };
    isTarget = (i) => i === t.i; toLabel = () => destPt.label || 'Chosen point'; endLL = () => [destPt.lon, destPt.lat];
  }
  const p = shortestPath(G, C, s0.i, isTarget);
  if (!p) return { skip: 'no connected road route found' };
  const d = describePath(G, C, H, p, [start.lon, start.lat], endLL ? endLL(p.target) : null);
  d.segs.forEach(sg => { sg.color = H.cats[sg.cat].color; });
  let to = toLabel(p.target);
  if (to === 'Safe area') { const nm = G.names[G.way[p.edges[p.edges.length - 1]]] || ''; to = `Safe area${nm ? ` — ${nm}` : ''}`; }
  const [ex, ey] = makeLocalFrame(S.site.lat, S.site.lon).toENU(...d.coords[d.coords.length - 1]);
  const decision = start.fac ? sipOrEvac(start.fac, d.time) : null;
  return { decision, id: newId('r'), from: start.label || `${start.lat.toFixed(4)}, ${start.lon.toFixed(4)}`, fac: start.fac, to, ...d, note,
    endDist: Math.hypot(ex, ey), endBrg: (Math.atan2(ex, ey) * 180 / Math.PI + 360) % 360, startInZone: C.ncat[s0.i] !== 0 && H.cats[C.ncat[s0.i]].zone,
    link: googleMapsLink(d.coords), hazardsChecked: H.cats.slice(1).map(c => c.label) };
}
async function routeFromPoint(start, destPt = null) {
  if (!S.result) return toast('Run the model first.', true);
  if (S.evac.dest === 'point' && !destPt) { S.routeStart = start; setMode('route'); S.routeStart = start; toast('Now click the destination on the map.'); return; }
  try {
    const G = await ensureGraph(destPt ? [start, destPt] : [start]);
    const r = computeRoute(G, start, S.evac.dest, destPt);
    if (r.skip) return toast(`${start.label || 'This point'}: ${r.skip}.`, r.skip.startsWith('already') ? false : true, 6000);
    S.routes = S.routes.filter(x => !(x.fac && x.fac === r.fac));
    S.routes.unshift(r); drawRoutes(); renderEvacSection(); fitRoute(r);
    $('#evacSection')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (e) { console.error(e); toast(e.message, true, 8000); }
}
function onRouteClick(ll) {
  const p = { lon: ll.lng, lat: ll.lat };
  if (S.evac.dest === 'point') {
    if (!S.routeStart) { S.routeStart = p; toast('Start set — now click the destination.'); return; }
    const st = S.routeStart; setMode(null); routeFromPoint(st, p); return;
  }
  setMode(null); routeFromPoint(p);
}
async function routeAffected() {
  const rows = S.facRows.filter(r => r.rank < Infinity).slice(0, 40);
  if (!rows.length) return toast(S.fac.length ? 'No facility is inside the hazard areas.' : 'Add facilities first (Facilities button).', true);
  try {
    const G = await ensureGraph(rows.map(r => r.f));
    status(`Routing ${rows.length} facilities…`, true);
    await new Promise(r => setTimeout(r, 20));
    const out = [], skipped = [];
    for (const r of rows) {
      const x = computeRoute(G, { lon: r.f.lon, lat: r.f.lat, label: publicName(r.f), fac: r.f.id }, S.evac.dest === 'point' ? 'shelter' : S.evac.dest);
      if (x.skip) skipped.push(`${publicName(r.f)} (${x.skip})`); else out.push(x);
    }
    S.routes = [...out, ...S.routes.filter(x => !out.some(o => o.fac && o.fac === x.fac))];
    drawRoutes(); renderEvacSection();
    if (out.length) fitRoute({ coords: out.flatMap(r => r.coords) });
    status('Ready');
    toast(`${out.length} route${out.length === 1 ? '' : 's'} computed${skipped.length ? `; skipped: ${skipped.slice(0, 4).join('; ')}${skipped.length > 4 ? '…' : ''}` : ''}.`, false, 8000);
  } catch (e) { status('Ready'); console.error(e); toast(e.message, true, 8000); }
}
function drawRoutes() {
  const feats = [];
  for (const r of S.routes) {
    for (const sg of r.segs) feats.push({ type: 'Feature', properties: { kind: 'seg', id: r.id, color: sg.color }, geometry: { type: 'LineString', coordinates: sg.coords } });
    const c = r.coords;
    if (r.segs.length) {
      feats.push({ type: 'Feature', properties: { kind: 'link' }, geometry: { type: 'LineString', coordinates: [c[0], r.segs[0].coords[0]] } });
      const last = r.segs[r.segs.length - 1].coords; feats.push({ type: 'Feature', properties: { kind: 'link' }, geometry: { type: 'LineString', coordinates: [last[last.length - 1], c[c.length - 1]] } });
    }
    feats.push({ type: 'Feature', properties: { kind: 'end', id: r.id }, geometry: { type: 'Point', coordinates: c[c.length - 1] } });
  }
  mv.setRoutes({ type: 'FeatureCollection', features: feats });
  refreshLegend();
}
function fitRoute(r) {
  const b = r.coords.reduce((bb, p) => bb.extend(p), new maplibregl.LngLatBounds(r.coords[0], r.coords[0]));
  map.fitBounds(b, { padding: 80, maxZoom: 16, duration: 900, pitch: map.getPitch(), bearing: map.getBearing() });
}
function routeExposure(r) {
  if (!r.exposure.length) return `<span class="ok">✓ Clear of all hazard areas checked</span>`;
  const z = r.exposure.filter(x => x.zone);
  const txt = r.exposure.map(x => `${fmtDistance(x.m, S.units)} through ${esc(x.label)}`).join(', ');
  return z.length && r.startInZone ? `<span class="bad">⚠ Starts inside a hazard area — leaves by the least-exposed road: ${txt}</span>`
    : z.length ? `<span class="bad">⚠ No route avoids the hazard areas: ${txt}</span>` : `<span class="meh">△ ${txt}</span>`;
}
function renderEvacSection() {
  const el = $('#evacSection'); if (!el || !S.result) return;
  const ergOn = !!ergActive();
  const U = S.units;
  el.innerHTML = `<h3>Evacuation routes</h3>
    <div class="row two"><label>Destination<select id="evDest">
      <option value="shelter">Nearest clear shelter</option><option value="safe">Nearest safe area</option><option value="point">A point I choose</option></select></label>
      <div class="row btns" style="align-self:end;margin:0"><button id="evAll" class="primary-soft" style="width:100%">Route affected facilities</button></div></div>
    <div class="row checks"><label class="chk"><input type="checkbox" id="evBand"${S.evac.band ? ' checked' : ''}> Treat the wind-shift band as hazardous</label>
      ${ergOn ? `<label class="chk"><input type="checkbox" id="evErg"${S.evac.erg ? ' checked' : ''}> Avoid ERG areas</label>` : ''}</div>
    <div class="row btns"><button id="evPick" class="toggle${S.mode === 'route' ? ' on' : ''}">✚ Route from a point</button>${S.routes.length ? '<button id="evClear">Clear routes</button>' : ''}</div>
    <div class="row btns"><button id="evWarn">📣 Draft public warning</button></div>
    <div id="planBox"></div>
    <div id="evList">${S.routes.map((r, i) => `<div class="route" data-r="${i}">
      <div class="rt-head"><b>${esc(r.from)}</b> → ${esc(r.to)}</div>
      <div class="fmeta">${fmtDistance(r.length, U)} · ≈ ${fmtTime(r.time)} drive${r.via.length ? ` · via ${esc(r.via.slice(0, 4).join(', '))}${r.via.length > 4 ? '…' : ''}` : ''}</div>
      <div class="fmeta">Ends ${fmtDistance(r.endDist, U)} ${compass(r.endBrg)} of the release, ${windRel(r.endBrg)}</div>
      <div class="fmeta">${routeExposure(r)}</div>${r.decision ? `<div class="decision ${r.decision.kind}">${esc(r.decision.text)}</div>` : ''}${r.note ? `<div class="fmeta">${esc(r.note)}</div>` : ''}
      <div class="rt-act"><button class="small" data-rz="${i}">Show</button>${r.link ? `<a class="small" href="${r.link}" target="_blank" rel="noopener">Google Maps ↗</a>` : ''}<button class="small" data-rd="${i}">Remove</button></div></div>`).join('')}</div>
    <p class="hint">Routes use OpenStreetMap roads (speed limits, one-way streets) and the fastest path after weighting each road by the hazard it passes through: threat zones (and ERG isolation) are avoided whenever any alternative exists${S.evac.band ? ', the wind-shift band is strongly discouraged' : ''}. A “safe area” is a road at least 250 m clear of every hazard area. Destinations are planning aids only: road closures, traffic, contraflow and a changing wind are not modelled. The Google Maps link follows the route through waypoints; Google does not know about the plume.</p>`;
  $('#evDest').value = S.evac.dest;
  $('#evDest').onchange = (e) => { S.evac.dest = e.target.value; };
  $('#evBand').onchange = (e) => { S.evac.band = e.target.checked; S.evacC = null; };
  $('#evErg') && ($('#evErg').onchange = (e) => { S.evac.erg = e.target.checked; S.evacC = null; });
  $('#evAll').onclick = routeAffected;
  $('#evWarn').onclick = openWarning;
  renderPlanBox();
  $('#evPick').onclick = () => { setMode(S.mode === 'route' ? null : 'route'); if (S.mode === 'route') toast(S.evac.dest === 'point' ? 'Click the start point, then the destination.' : 'Click the start point on the map.'); };
  $('#evClear') && ($('#evClear').onclick = () => { S.routes = []; drawRoutes(); renderEvacSection(); });
  el.querySelectorAll('[data-rz]').forEach(b => b.onclick = () => fitRoute(S.routes[+b.dataset.rz]));
  el.querySelectorAll('[data-rd]').forEach(b => b.onclick = () => { S.routes.splice(+b.dataset.rd, 1); drawRoutes(); renderEvacSection(); });
}
function routesGeoJSON() {
  return { type: 'FeatureCollection', features: S.routes.map(r => ({ type: 'Feature', properties: { from: r.from, to: r.to, length_m: Math.round(r.length), drive_time_min: +(r.time / 60).toFixed(1), via: r.via.join('; '),
    exposure: r.exposure.map(x => `${Math.round(x.m)} m ${x.label}`).join('; ') || 'clear', google_maps: r.link }, geometry: { type: 'LineString', coordinates: r.coords } })) };
}
function evacReportHTML() {
  if (!S.routes.length) return '';
  const U = S.units;
  return `<h2>Evacuation routes</h2><table class="zt"><tr><th>From</th><th>To</th><th>Distance / drive</th><th>Via</th><th>Hazard exposure</th></tr>
  ${S.routes.map(r => `<tr><td>${esc(r.from)}</td><td>${esc(r.to)}</td><td>${fmtDistance(r.length, U)} / ${fmtTime(r.time)}</td><td>${esc(r.via.slice(0, 5).join(', '))}</td><td>${r.exposure.length ? r.exposure.map(x => `${fmtDistance(x.m, U)} ${esc(x.label)}`).join('; ') : 'clear'}</td></tr>`).join('')}</table>
  <p class="sub">Hazard-weighted fastest routes on OpenStreetMap roads${S.evac.band ? ', treating the wind-shift band as hazardous' : ''}. Planning aid — confirm road status and current wind before use.</p>`;
}

// ───────────────────────── shelter-in-place or evacuate (per facility) ─────────────────────────
// Planning mobilisation times (minutes) to get occupants moving; drive time is added from the route.
const MOBILISE = { hospital: 120, nursing: 90, prison: 180, steer: 45, clinic: 30, school: 20, childcare: 20, college: 20, shelter: 30 };
function sipOrEvac(facId, driveS) {
  const r = S.facRows.find(x => x.f.id === facId); if (!r) return null;
  const res = S.result;
  if (!res || res.kind !== 'plume') return { kind: 'evac', text: 'Evacuate: fire and blast hazards are not reduced by staying indoors.' };
  if (r.arrival == null) return null;
  const mob = (MOBILISE[r.f.cat] ?? 15) * 60, need = mob + driveS, arr = r.arrival;
  const top = [...res.zones].sort((a, b) => b.value - a.value)[0];
  const indoorBad = r.peakIn != null && top && r.peakIn >= top.value;
  if (need < 0.75 * arr) return { kind: 'evac', text: `Evacuate — time allows: the plume arrives in ≈ ${fmtDuration(arr)}; getting out needs ≈ ${fmtTime(need)} (${MOBILISE[r.f.cat] ?? 15} min to mobilise + ${fmtTime(driveS)} drive).` };
  return { kind: indoorBad ? 'warn' : 'sip', text: `Shelter in place: the plume arrives in ≈ ${fmtDuration(arr)}, before an evacuation could finish (≈ ${fmtTime(need)} incl. ${MOBILISE[r.f.cat] ?? 15} min to mobilise).${indoorBad ? ` Indoor levels still reach ${top.name}: use an interior room, seal gaps, shut off ventilation, and evacuate once the plume has passed.` : ' Close up the building and shut off ventilation.'}` };
}

// ───────────────────────── area evacuation & shelter plan ─────────────────────────
/** Dwelling count / residents in each hazard category from the building footprints (roughness sampling). */
function residentsEstimate(H) {
  const rg = S.env?.roughness;
  if (!rg?.homes || !S.result || !S.frame) return null;
  const n = rg.n, cs = rg.cell, R = rg.R, f = makeLocalFrame(rg.lat, rg.lon);
  const by = new Map(); let tot = 0;
  for (let cy = 0; cy < n; cy++) for (let cx = 0; cx < n; cx++) {
    const h = rg.homes[cy * n + cx]; if (!h) continue;
    const [lon, lat] = f.toLngLat((cx + 0.5) * cs - R, R - (cy + 0.5) * cs);
    const c = H.at(lon, lat); if (!c) continue;
    by.set(c, (by.get(c) || 0) + h); if (H.cats[c].zone || /ERG/.test(H.cats[c].label)) tot += h;
  }
  return { by, homes: tot, radius: rg.homesR };
}
function renderPlanBox() {
  const el = $('#planBox'); if (!el) return;
  const P = S.planRes, U = S.units, pl = S.plan;
  const est = P?.estimate;
  let h = `<div class="plan">
    <div class="plan-h">Area evacuation &amp; shelter plan</div>
    <div class="row three"><label>Residents to evacuate<input id="plRes" type="number" min="0" placeholder="${est ? Math.round(est.homes * pl.pph) : 'estimate'}" value="${pl.residents ?? ''}"></label>
      <label>People / household<input id="plPph" type="number" step="0.1" min="1" value="${pl.pph}"></label>
      <label>% to public shelter<input id="plPct" type="number" min="0" max="100" value="${pl.pct}"></label></div>
    <div class="row btns"><button id="plGo" class="primary-soft">Plan area evacuation</button>${P ? '<button id="plClr">Clear plan</button>' : ''}</div>`;
  if (P?.P?.exits) {
    const X = P.P;
    h += `<p class="hint">${X.reached.toLocaleString()} road points inside the hazard areas routed to the nearest safe road. Longest drive to safety ≈ ${fmtTime(X.longest)}.${X.unreached ? ` ${X.unreached} could not reach a safe road in the downloaded area.` : ''}</p>`;
    if (est) h += `<p class="hint">≈ ${Math.round(est.homes).toLocaleString()} dwellings in the threat zones${ergActive() ? ' and ERG areas' : ''} (building footprints within ${fmtDistance(est.radius, U)}), × ${pl.pph} ≈ <b>${Math.round(est.homes * pl.pph).toLocaleString()} residents</b>${[...est.by].filter(([c]) => P.H.cats[c].zone).map(([c, v]) => ` · ${esc(P.H.cats[c].label)} ${Math.round(v * pl.pph).toLocaleString()}`).join('')}.</p>`;
    h += `<div class="plan-sub">Exits / traffic-control points</div><table class="ptbl"><tr><th>#</th><th>Road</th><th>Share</th><th>From release</th></tr>
      ${X.exits.map((x, k) => { const [e, n] = makeLocalFrame(S.site.lat, S.site.lon).toENU(x.lon, x.lat); const b = (Math.atan2(e, n) * 180 / Math.PI + 360) % 360;
        return `<tr data-ex="${k}"><td><span class="exn">${k + 1}</span></td><td>${esc(x.name || 'unnamed road')}</td><td>${Math.round(x.share * 100)} %</td><td>${fmtDistance(Math.hypot(e, n), U)} ${compass(b)}</td></tr>`; }).join('')}</table>
      ${X.otherExitsShare > 0.02 ? `<p class="hint">${Math.round(X.otherExitsShare * 100)} % of the area leaves by other minor exits.</p>` : ''}`;
    h += `<div class="plan-sub">Shelter capacity <span class="hint">· demand ≈ ${Math.round(P.demandGen).toLocaleString()} general${P.demandAfn ? ` + ${P.demandAfn} STEAR / functional needs` : ''}</span></div>`;
    if (!P.shelters.length) h += `<div class="warn">No shelter outside the hazard areas is loaded. Add shelters (Facilities → Shelter / evacuation point) with their capacity.</div>`;
    else {
      h += `<table class="ptbl"><tr><th>Shelter</th><th>Assigned / capacity</th><th>From exit</th><th></th></tr>
      ${P.shelters.map(sh => {
        const a = sh.assigned, used = a.gen + a.afn, cap = sh.f.pop, pct = cap ? used / cap : null;
        const cls = cap == null ? 'meh' : pct > 1 ? 'bad' : pct >= 0.9 ? 'meh' : 'ok';
        return `<tr><td>${esc(sh.f.name)}${sh.f.afn ? ' ♿' : ''}${sh.f.pets ? ' 🐾' : ''}</td>
          <td><span class="${cls}">${Math.round(used).toLocaleString()}${a.afn ? ` (${Math.round(a.afn)} AFN)` : ''} / ${cap ? Math.round(cap).toLocaleString() : '?'}</span>${pct != null ? `<div class="capbar"><i style="width:${Math.min(100, pct * 100)}%;background:${pct > 1 ? '#ff3b5c' : pct >= 0.9 ? '#ffd166' : '#2ee6a6'}"></i></div>` : ''}</td>
          <td>${sh.d ? `#${sh.exitNo} · ${fmtDistance(sh.d.length, U)} · ${fmtTime(sh.d.time)}` : '<span class="bad">no route</span>'}</td>
          <td>${sh.link ? `<a href="${sh.link}" target="_blank" rel="noopener" title="Open the route in Google Maps">↗</a>` : ''}</td></tr>`; }).join('')}</table>`;
      const capTot = P.shelters.reduce((t, x) => t + (x.f.pop || 0), 0);
      if (P.alloc.unmet > 0.5) h += `<div class="warn">Shelter capacity short by ≈ ${Math.round(P.alloc.unmet).toLocaleString()} people (${capTot.toLocaleString()} spaces for ≈ ${Math.round(P.demandGen + P.demandAfn).toLocaleString()}). Open more shelters or arrange host sites.</div>`;
      if (P.shelters.some(x => x.f.pop == null)) h += `<div class="warn">Some shelters have no capacity set, so they were treated as unlimited. Edit them on the map to add it.</div>`;
      if (P.demandAfn && !P.shelters.some(x => x.f.afn)) h += `<div class="warn steer">No loaded shelter is marked accessible / functional-needs capable for the ${P.demandAfn} STEAR registrant${P.demandAfn > 1 ? 's' : ''}.</div>`;
      else if (P.alloc.unmetAfn > 0) h += `<div class="warn steer">Accessible shelter space short by ${Math.round(P.alloc.unmetAfn)}.</div>`;
    }
    h += `<p class="hint">Demand = residents × % seeking public shelter (planning studies typically find 5 to 20%), spread over the exits by the share of the area that uses each one; STEAR registrants are placed first in accessible shelters. School, care-home and hospital occupants are not counted; they relocate under their own plans. Each exit is assigned to the shelters it reaches fastest, filling each to capacity before using the next.</p>`;
  }
  el.innerHTML = h + '</div>';
  $('#plRes').onchange = (e) => { S.plan.residents = e.target.value === '' ? null : +e.target.value; };
  $('#plPph').onchange = (e) => { S.plan.pph = +e.target.value || 2.6; };
  $('#plPct').onchange = (e) => { S.plan.pct = Math.min(100, Math.max(0, +e.target.value || 0)); };
  $('#plGo').onclick = planArea;
  $('#plClr') && ($('#plClr').onclick = () => { S.planRes = null; mv.setPlan({ type: 'FeatureCollection', features: [] }); renderPlanBox(); refreshLegend(); });
  el.querySelectorAll('[data-ex]').forEach(tr => tr.onclick = () => { const x = S.planRes.P.exits[+tr.dataset.ex]; map.flyTo({ center: [x.lon, x.lat], zoom: Math.max(map.getZoom(), 15) }); });
}
async function planArea() {
  if (!S.result) return toast('Run the model first.', true);
  const shelRows = S.facRows.filter(r => catOf(r.f.cat).refuge && r.rank === Infinity && r.dist < 20000);
  $('#plGo').disabled = true; $('#plGo').textContent = 'Planning…';
  try {
    const G = await ensureGraph(shelRows.map(r => r.f));
    status('Planning the area evacuation…', true);
    await new Promise(r => setTimeout(r, 20));
    const { H, C } = evacCost(G);
    const X = areaPlan(G, C, H, { buffer: 250, maxExits: 8 });
    if (X.empty) { toast('No roads lie inside the hazard areas — nothing to evacuate by road.'); return; }
    if (X.error) { toast(X.error, true, 8000); return; }
    // shelters reachable from the exits
    const sh = [];
    for (const r of shelRows) { if (!covers(G, r.f.lon, r.f.lat)) continue; const sn = snap(G, r.f.lon, r.f.lat); if (sn && sn.d < 1000 && C.ncat[sn.i] === 0) sh.push({ f: r.f, node: sn.i }); }
    const SR = shelterRoutes(G, C, X.exits, sh.map(x => x.node));
    // demand
    const estimate = residentsEstimate(H);
    const residents = S.plan.residents ?? (estimate ? estimate.homes * S.plan.pph : 0);
    const demandGen = residents * S.plan.pct / 100;
    const shareSum = X.exits.reduce((a, x) => a + x.share, 0) || 1;
    const demand = X.exits.map((x, k) => ({ exitIdx: k, people: demandGen * x.share / shareSum, afn: false }));
    const steer = S.facRows.filter(r => r.f.cat === 'steer' && r.rank < Infinity);
    for (const r of steer) {
      let best = 0, bd = Infinity;
      X.exits.forEach((x, k) => { const d = Math.hypot(x.lon - r.f.lon, (x.lat - r.f.lat) / Math.cos(r.f.lat * Math.PI / 180)); if (d < bd) { bd = d; best = k; } });
      demand.push({ exitIdx: best, people: r.f.pop || 1, afn: true });
    }
    const demandAfn = steer.reduce((a, r) => a + (r.f.pop || 1), 0);
    const alloc = allocateShelters(demand, sh.map((x, k) => ({ cap: x.f.pop ?? Infinity, afn: !!x.f.afn, costs: SR[k]?.costs || X.exits.map(() => Infinity) })));
    const shelters = sh.map((x, k) => {
      const r = SR[k];
      const d = r ? describePath(G, C, H, { edges: r.edges }, null, [x.f.lon, x.f.lat]) : null;
      return { f: x.f, assigned: alloc.assigned[k], d, exitNo: r ? X.exits.indexOf(r.exit) + 1 : null, link: d ? googleMapsLink(d.coords) : null };
    });
    S.planRes = { P: X, H, shelters, alloc, demandGen, demandAfn, estimate, residents };
    // map
    const feats = [];
    for (const c of X.corridors) { const a = G.from[c.e], b = G.to[c.e]; feats.push({ type: 'Feature', properties: { kind: 'corr', f: c.f, color: c.cat ? H.cats[c.cat].color : '#2ee6a6' }, geometry: { type: 'LineString', coordinates: [[G.lons[a], G.lats[a]], [G.lons[b], G.lats[b]]] } }); }
    for (const x of shelters) if (x.d) feats.push({ type: 'Feature', properties: { kind: 'shel' }, geometry: { type: 'LineString', coordinates: x.d.coords } });
    X.exits.forEach((x, k) => feats.push({ type: 'Feature', properties: { kind: 'exit', label: String(k + 1) }, geometry: { type: 'Point', coordinates: [x.lon, x.lat] } }));
    mv.setPlan({ type: 'FeatureCollection', features: feats });
    const all = feats.flatMap(f => f.geometry.type === 'Point' ? [f.geometry.coordinates] : f.geometry.coordinates);
    if (all.length) fitRoute({ coords: all });
    renderPlanBox(); refreshLegend();
    toast(`Plan: ${X.exits.length} exit${X.exits.length > 1 ? 's' : ''}, ${shelters.length} shelter${shelters.length === 1 ? '' : 's'}${alloc.unmet > 0.5 ? ` — capacity short by ${Math.round(alloc.unmet)}` : ''}.`, false, 7000);
  } catch (e) { console.error(e); toast(e.message, true, 8000); }
  finally { status('Ready'); const b = $('#plGo'); if (b) { b.disabled = false; b.textContent = 'Plan area evacuation'; } }
}
function planReportHTML() {
  const P = S.planRes; if (!P?.P?.exits) return '';
  const U = S.units;
  return `<h2>Area evacuation &amp; shelter plan</h2>
  <p class="sub">Longest drive to safety ≈ ${fmtTime(P.P.longest)}. Residents considered ≈ ${Math.round(P.residents).toLocaleString()} (${S.plan.pct} % to public shelter ≈ ${Math.round(P.demandGen).toLocaleString()}; STEAR ${P.demandAfn}).</p>
  <table class="zt"><tr><th>Exit / TCP</th><th>Road</th><th>Share of area</th></tr>${P.P.exits.map((x, k) => `<tr><td>${k + 1}</td><td>${esc(x.name || 'unnamed road')}</td><td>${Math.round(x.share * 100)} %</td></tr>`).join('')}</table>
  ${P.shelters.length ? `<table class="zt"><tr><th>Shelter</th><th>Assigned / capacity</th><th>Route from exit</th></tr>${P.shelters.map(x => `<tr><td>${esc(x.f.name)}${x.f.afn ? ' (accessible)' : ''}${x.f.pets ? ' (pets)' : ''}</td><td>${Math.round(x.assigned.gen + x.assigned.afn)} / ${x.f.pop ?? '?'}</td><td>${x.d ? `exit ${x.exitNo}: ${fmtDistance(x.d.length, U)}, ${fmtTime(x.d.time)} via ${esc(x.d.via.slice(0, 3).join(', '))}` : 'no route'}</td></tr>`).join('')}</table>` : ''}
  ${P.alloc.unmet > 0.5 ? `<p class="sub"><b>Shelter capacity short by ≈ ${Math.round(P.alloc.unmet)}.</b></p>` : ''}`;
}

// ───────────────────────── public warning composer ─────────────────────────
const AG_KEY = 'plumescope:agency';
function warnContext(o) {
  const r = S.result, us = S.units === 'imperial';
  const label = warnPlaceParts();
  const md = (m, es) => {
    if (us) { const v = Math.max(0.5, Math.ceil(m / 1609.344 * 2) / 2); const t = v % 1 ? v.toFixed(1) : String(v); return es ? `${t} ${v > 1 ? 'millas' : 'milla'}` : `${t} ${v > 1 ? 'miles' : 'mile'}`; }
    const v = Math.max(0.5, Math.ceil(m / 1000 * 2) / 2); return `${v % 1 ? v.toFixed(1) : v} km`;
  };
  const zones = r.kind === 'plume' ? r.zones : (r.thermal?.zones || r.blast?.zones || []);
  const pz = protZone();
  const reach = pz ? (pz.reach || pz.distance || 0) : Math.max(0, ...zones.map(z => z.reach || z.distance || 0));
  const erg = ergActive();
  const iso = erg ? erg.isoM : r.kind !== 'plume' ? reach : 0;
  const from = r.met?.windFromDeg ?? +$('#windDir').value;
  const dirTo = (from + 180) % 360;
  const gas = r.chem.tb != null ? r.chem.tb < r.met.tempK : true;
  const H = hazardWords(r.hazard, r.chem.name, gas);
  const shelters = S.facRows.filter(x => catOf(x.f.cat).refuge && x.rank === Infinity).sort((a, b) => a.dist - b.dist).slice(0, 3).map(x => ({ name: x.f.name, addr: x.f.addr, afn: x.f.afn, pets: x.f.pets }));
  const via = S.planRes?.P?.exits?.map(x => x.name).filter(Boolean).slice(0, 2) || S.routes.flatMap(x => x.via).slice(0, 2);
  const now = new Date(), until = new Date(now.getTime() + (o.hours || 2) * 3600e3), next = new Date(now.getTime() + 30 * 60e3);
  return { agency: o.agency, agencyShort: o.short || o.agency, url: o.url, phone: o.phone, action: o.action, hazard: H,
    place: o.place || label.slice(0, 2).join(', '), placeShort: o.placeShort || label[1] || label[0],
    isoEn: iso ? md(iso) : '', isoEs: iso ? md(iso, true) : '', reachEn: md(reach), reachEs: md(reach, true),
    dir: compass(dirTo), away: [compass(dirTo + 90), compass(dirTo - 90)], via: [...new Set(via)], shelters,
    afn: S.facRows.some(x => x.f.cat === 'steer' && x.rank < Infinity) || true,
    untilEn: fmtPublic(until), untilEs: fmtPublic(until), untilShort: fmtPublic(until), issuedEn: fmtPublic(now), nextEn: fmtPublic(next), now, until };
}
/** Address parts for messages; falls back to coordinates when the site has no street address. */
function warnPlaceParts() {
  const l = (S.site.label || '').split(',').map(x => x.trim()).filter(Boolean);
  return l.length && /[a-z]/i.test(l[0]) ? l : [`${S.site.lat.toFixed(4)}, ${S.site.lon.toFixed(4)}`];
}
/** The threat zone used as the public protective-action boundary (plume results). */
function protZone(idx) {
  const r = S.result; if (r?.kind !== 'plume') return null;
  const zs = [...r.zones].sort((a, b) => b.value - a.value);
  const i = idx != null ? idx : $('#wZone') ? +$('#wZone').value : (zs.length >= 3 ? 1 : zs.length - 1);
  return zs[Math.min(i, zs.length - 1)];
}
function warnPolygon(idx) {
  const r = S.result, pts = [];
  if (r.kind === 'plume') {
    const outer = protZone(idx);
    for (const p of outer?.polys || []) for (const q of p[0]) pts.push(S.frame.toLngLat(q[0], q[1]));
    pts.push([S.frame.lon0, S.frame.lat0]);
  } else {
    const c = S.frame.toLngLat(...(r.blast?.center || r.center || [0, 0]));
    const R = Math.max(...(r.thermal?.zones || r.blast?.zones).map(z => z.distance || 0), 100);
    pts.push(...circle(c[1], c[0], R, 32));
  }
  const e = ergActive();
  if (e) {
    pts.push(...circle(e.lat, e.lon, e.isoM, 32));
    if (e.padM > 0) { const f = makeLocalFrame(e.lat, e.lon), w = [Math.sin(e.dirTo), Math.cos(e.dirTo)], cw = [-w[1], w[0]];
      for (const [a, b] of [[0, 1], [1, 1], [1, -1], [0, -1]]) pts.push(f.toLngLat(a * e.padM * w[0] + b * e.padM / 2 * cw[0], a * e.padM * w[1] + b * e.padM / 2 * cw[1])); }
  }
  return pts.length >= 3 ? alertPolygon(pts, S.frame, 200) : null;
}
function openWarning() {
  if (!S.result) return toast('Run the model first.', true);
  openDrawer('warnDrawer');
  const ag = lsGet(AG_KEY, {});
  const r = S.result;
  const defAction = r.kind !== 'plume' ? 'evac' : ergActive() ? 'both' : 'sip';
  const label = warnPlaceParts();
  const zs = r.kind === 'plume' ? [...r.zones].sort((a, b) => b.value - a.value) : [];
  $('#warnBody').innerHTML = `
    <p class="hint" style="margin-top:0">Drafts built from the model run for every channel, following warning-message research: each names the <b>source</b>, the <b>hazard</b> and why it matters, the <b>location</b>, <b>when</b> (in effect until) and <b>what to do and how</b> — in plain, specific, consistent words without acronyms. Edit freely; the checklist updates as you type.</p>
    <div class="row two"><label>Issuing agency<input id="wAg" value="${esc(ag.agency || '')}" placeholder="Kaufman County Office of Emergency Management"></label><label>Short name (for 90-character alerts)<input id="wAgS" value="${esc(ag.short || '')}" placeholder="Kaufman Co OEM"></label></div>
    <div class="row two"><label>Info link<input id="wUrl" value="${esc(ag.url || '')}" placeholder="kaufmancounty.net/alerts"></label><label>Phone for help / information${phoneInput('wPh', ag.phone || '', { placeholder: '10 digits, or 911' })}</label></div>
    <div class="row two"><label>Protective action<select id="wAct"><option value="sip">Shelter in place</option><option value="evac">Evacuate</option><option value="both">Evacuate near the scene, shelter in place beyond</option></select></label>
      <label>In effect for (hours)<input id="wHrs" type="number" min="0.5" step="0.5" value="2"></label></div>
    ${zs.length ? `<label>Protective-action boundary (sets the distance in the messages and the alert polygon)<select id="wZone">${zs.map((z, i) => `<option value="${i}"${i === (zs.length >= 3 ? 1 : zs.length - 1) ? ' selected' : ''}>${esc(z.name)} — ${fmtDistance(z.reach || z.distance, S.units)}</option>`).join('')}</select></label>` : ''}
    <div class="row two"><label>Location (landmark people know)<input id="wPl" value="${esc(label.slice(0, 2).join(', '))}"></label><label>Short location (town / area)<input id="wPlS" value="${esc(label.length > 1 ? label[1] : label[0])}"></label></div>
    <div id="wOut"></div>
    <h3>CAP alert for IPAWS</h3>
    <div class="row three"><label>Status<select id="wStat"><option>Exercise</option><option>Test</option><option>Actual</option></select></label>
      <label>Event code (SAME)<select id="wCode"><option value="HMW">HMW — Hazardous materials warning</option><option value="SPW">SPW — Shelter-in-place warning</option><option value="EVI">EVI — Evacuation immediate</option><option value="CDW">CDW — Civil danger warning</option><option value="FRW">FRW — Fire warning</option></select></label>
      <label>Sender ID<input id="wSender" value="${esc(ag.sender || '')}" placeholder="your IPAWS COG sender"></label></div>
    <div class="row btns"><button id="wCap" class="primary-soft">Download CAP 1.2 XML</button><button id="wAll">Copy all messages</button></div>
    <p class="hint">The CAP file carries the English and Spanish texts, the WEA 90- and 360-character versions, the expiry time and the alert polygon (the hazard areas plus 200 m, at most 100 points). It is a draft: load it into your IPAWS-authorised alerting software, review it, and send it from there. Status defaults to Exercise.</p>
    <p class="cite">Sources: Mileti &amp; Sorensen, <i>Communication of emergency public warnings</i> (ORNL-6609, 1990); Mileti et al., <i>Comprehensive testing of imminent threat public messages for mobile devices</i> (DHS S&amp;T / START, 2014); Kuligowski &amp; Doermann, <i>A review of public response to short message alerts under imminent threat</i> (NIST TN 1982, 2018); FEMA IPAWS WEA guidance (90/360 characters, Spanish); OASIS CAP 1.2 and the IPAWS CAP profile.</p>`;
  $('#wAct').value = defAction;
  $('#wCode').value = defAction === 'sip' ? 'SPW' : r.hazard === 'poolfire' || r.hazard === 'jetfire' ? 'FRW' : defAction === 'evac' ? 'EVI' : 'HMW';
  const save = () => lsSet(AG_KEY, { agency: $('#wAg').value, short: $('#wAgS').value, url: $('#wUrl').value, phone: readPhone('wPh'), sender: $('#wSender').value });
  ['#wAg', '#wAgS', '#wUrl', '#wPh', '#wAct', '#wHrs', '#wPl', '#wPlS', '#wZone'].filter(id => $(id)).forEach(id => $(id).addEventListener('input', () => { save(); renderWarning(); }));
  $('#wAct').addEventListener('change', () => { $('#wCode').value = $('#wAct').value === 'sip' ? 'SPW' : $('#wAct').value === 'evac' ? 'EVI' : 'HMW'; });
  $('#wSender').addEventListener('input', save);
  $('#wCap').onclick = () => {
    const x = warnOpts(), ctx = warnContext(x), msgs = currentMsgs();
    const poly = warnPolygon(); if (!poly) return toast('No hazard area to use as the alert polygon.', true);
    const xml = buildCAP({ sender: $('#wSender').value || 'sender@example.gov', senderName: x.agency || 'Issuing agency', status: $('#wStat').value, eventCode: $('#wCode').value,
      event: { HMW: 'Hazardous Materials Warning', SPW: 'Shelter in Place Warning', EVI: 'Evacuation Immediate', CDW: 'Civil Danger Warning', FRW: 'Fire Warning' }[$('#wCode').value],
      category: /fire/.test(S.result.hazard) ? 'Fire' : 'CBRNE', sent: ctx.now, expires: ctx.until, msgs, areaDesc: `${ctx.place} — ${msgs.where || ''}`.slice(0, 250), polygon: poly, web: x.url, contact: x.phone });
    download(`${slug()}-alert.cap.xml`, xml, 'application/xml');
  };
  $('#wAll').onclick = () => { const m = currentMsgs(); navigator.clipboard?.writeText(['WEA 90', m.wea90, 'WEA 360', m.wea360, 'WEA 360 (español)', m.wea360es, 'Full message', m.full, 'Mensaje completo (español)', m.fullEs, 'Social media', m.social].join('\n\n')).then(() => toast('All messages copied.')); };
  renderWarning();
}
function warnOpts() { return { agency: $('#wAg').value.trim(), short: $('#wAgS').value.trim(), url: $('#wUrl').value.trim(), phone: fmtPhone(readPhone('wPh'), { national: true }), action: $('#wAct').value, hours: +$('#wHrs').value || 2, place: $('#wPl').value.trim(), placeShort: $('#wPlS').value.trim() }; }
let WMSG = null;
const W_KINDS = [['wea90', 'Wireless Emergency Alert — 90 characters', 90], ['wea360', 'Wireless Emergency Alert — 360 characters', 360], ['wea360es', 'WEA 360 — español', 360, true],
  ['full', 'Full message — EAS / radio / press release / website', 1800], ['fullEs', 'Mensaje completo — español', 1800, true], ['social', 'Social media post', 280]];
function renderWarning() {
  const o = warnOpts();
  if (!o.agency) o.agency = 'Your agency'; if (!o.short) o.short = o.agency;
  const ctx = warnContext(o);
  WMSG = composeMessages(ctx);
  $('#wOut').innerHTML = W_KINDS.map(([k, t, lim]) => `<div class="wmsg"><div class="wm-h"><b>${t}</b><span class="hint" id="wc_${k}"></span><button class="small" data-copy="${k}">Copy</button></div>
    <textarea id="wt_${k}" rows="${k.startsWith('full') ? 9 : k === 'wea90' ? 2 : 4}">${esc(WMSG[k])}</textarea><div class="wchk" id="wk_${k}"></div></div>`).join('');
  for (const [k, , lim, es] of W_KINDS) {
    const ta = $('#wt_' + k);
    const chk = () => {
      const items = checkMessage(ta.value, { kind: k, agency: o.agency, agencyShort: o.short, place: ctx.place, placeShort: ctx.placeShort, limit: lim < 1000 ? lim : null, es });
      $('#wk_' + k).innerHTML = items.map(([t, ok]) => `<span class="${ok ? 'ok' : 'bad'}">${ok ? '✓' : '✗'} ${esc(t)}</span>`).join('');
      $('#wc_' + k).textContent = `${ta.value.length}${lim < 1000 ? ` / ${lim}` : ''} chars`;
    };
    ta.addEventListener('input', chk); chk();
  }
  $$('#wOut [data-copy]').forEach(b => b.onclick = () => navigator.clipboard?.writeText($('#wt_' + b.dataset.copy).value).then(() => toast('Copied.')));
}
function currentMsgs() { const m = { ...WMSG }; for (const [k] of W_KINDS) { const t = $('#wt_' + k); if (t) m[k] = t.value; } return m; }
$('#btnWarn').addEventListener('click', () => { if ($('#warnDrawer').classList.contains('hidden')) openWarning(); else $('#warnDrawer').classList.add('hidden'); });

// ───────────────────────── hand-off: protective action area ─────────────────────────
// The model's threat zone becomes an area on an incident; Evacuation & Shelter
// (evacuation.html) takes it from there, whatever the hazard.
const qIncident = new URLSearchParams(location.search).get('incident');
if (qIncident) store.saveSettings({ lastIncident: qIncident });
function openEvacArea() {
  if (!S.result) return toast('Run the model first. The threat zone becomes the area.', true);
  const incs = store.list('incidents').filter(i => i.status !== 'closed').sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const cur = qIncident || store.settings().lastIncident;
  $('#ev_inc').innerHTML = incs.map(i => `<option value="${i.id}"${i.id === cur ? ' selected' : ''}>${i.exercise ? '[EX] ' : ''}${esc(i.name || 'Untitled incident')}${i.type ? ` (${esc(i.type)})` : ''}</option>`).join('') + '<option value="new">+ New hazmat incident</option>';
  if (!incs.length) $('#ev_inc').value = 'new';
  const r = S.result, zs = r.kind === 'plume' ? [...r.zones].sort((a, b) => b.value - a.value) : [];
  $('#ev_zoneL').classList.toggle('hidden', !zs.length);
  $('#ev_zone').innerHTML = zs.map((z, i) => `<option value="${i}"${i === (zs.length >= 3 ? 1 : zs.length - 1) ? ' selected' : ''}>${esc(z.name)}: ${fmtDistance(z.reach || z.distance, S.units)}</option>`).join('');
  $('#ev_act').value = r.kind !== 'plume' || ergActive() ? 'evacuate' : 'shelter';
  $('#ev_newName').value = `${r.chem.name} release${S.site?.label ? `, ${S.site.label.split(',')[0]}` : ''}`;
  $('#ev_name').value = '';
  const syncNew = () => $('#ev_newRow').classList.toggle('hidden', $('#ev_inc').value !== 'new');
  $('#ev_inc').onchange = syncNew; syncNew();
  $('#evModal').classList.remove('hidden');
}
function saveEvacArea() {
  const r = S.result; if (!r) return;
  let incId = $('#ev_inc').value;
  if (incId === 'new') {
    const ag = agencyRec();
    const inc = store.put('incidents', { name: $('#ev_newName').value.trim() || `${r.chem.name} release`, type: 'Hazmat', status: 'active', phase: 'response', startedAt: new Date().toISOString(),
      city: ag.city || '', county: ag.county || '', state: ag.state || '', exercise: $('#ev_ex').checked, nextSeq: 1, nextMsg: 1 });
    incId = inc.id;
  }
  const zs = r.kind === 'plume' ? [...r.zones].sort((a, b) => b.value - a.value) : [];
  const zi = zs.length ? +$('#ev_zone').value : null;
  const ring = warnPolygon(zi);
  if (!ring) return toast('No threat zone to use as the area.', true);
  const gas = r.chem.tb != null ? r.chem.tb < r.met.tempK : true;
  const label = (S.site?.label || '').split(',').map(x => x.trim()).filter(Boolean);
  try {
    const a = saveArea({ incidentId: incId, action: $('#ev_act').value, source: 'hazmat', name: $('#ev_name').value.trim() || undefined, geometry: polygonOf(ring),
      detail: { chem: r.chem.name, hazard: r.hazard, gas, airborne: r.kind === 'plume', zone: zi != null ? zs[zi]?.name : '', scenario: $('#scenarioName').value, site: S.site ? { lat: S.site.lat, lon: S.site.lon, label: S.site.label || '' } : null },
      place: label.length && /[a-z]/i.test(label[0]) ? label.slice(0, 2).join(', ') : '', placeShort: label[1] || '',
      population: S.planRes?.residents ? { residents: Math.round(S.planRes.residents), pct: S.plan.pct } : undefined }, { by: currentUser() || '' });
    store.saveSettings({ lastIncident: incId });
    location.href = `evacuation.html?incident=${encodeURIComponent(incId)}&area=${encodeURIComponent(a.id)}`;
  } catch (e) { toast(esc(e.message), true); }
}
$('#btnEvacArea').addEventListener('click', openEvacArea);
$('#ev_go').addEventListener('click', saveEvacArea);
$('#ev_cancel').addEventListener('click', () => $('#evModal').classList.add('hidden'));
$('#evModal').addEventListener('click', (e) => { if (e.target.id === 'evModal') $('#evModal').classList.add('hidden'); });

// ───────────────────────── forecast timeline ─────────────────────────
function setupTimeline() {
  const tl = $('#timeline');
  if (!S.wxRecords || S.wxRecords.length < 2) { tl.classList.add('hidden'); return; }
  tl.classList.remove('hidden');
  $('#tlRange').max = S.wxRecords.length - 1; $('#tlRange').value = S.wxIdx;
  tlLabel();
}
/** Date and time of a forecast hour in the display zone, e.g. "Thu, Dec 10, 14:00 CST". */
function tlFmt(d, short = false) {
  const o = short ? { weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } : { weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' };
  return `${d.toLocaleString([], { ...o, timeZone: displayTZ() })}${short ? '' : ' ' + tzAbbrev(displayTZ(), d)}`;
}
/** How far an hour is from the current time: "Now", "in 3 h", "2 h ago", "in 1 d 4 h". */
function tlRel(d) {
  const h = Math.round((d - Date.now()) / 3600000);
  if (Math.abs((d - Date.now()) / 60000) < 31) return 'Now';
  const a = Math.abs(h), txt = a >= 48 ? `${Math.floor(a / 24)} d${a % 24 ? ` ${a % 24} h` : ''}` : `${a} h`;
  return h > 0 ? `in ${txt}` : `${txt} ago`;
}
/** Index of the forecast hour closest to the current time, or -1 if now is outside the range. */
function tlNowIdx() {
  const R = S.wxRecords || [], t = Date.now();
  if (R.length < 2 || t < R[0].time - 1800000 || t > R[R.length - 1].time + 1800000) return -1;
  let best = 0; R.forEach((r, i) => { if (Math.abs(r.time - t) < Math.abs(R[best].time - t)) best = i; }); return best;
}
function tlLabel() {
  const R = S.wxRecords, r = R[S.wxIdx];
  const rel = tlRel(r.time), atNow = rel === 'Now' && $('#timeMode').value !== 'custom';
  $('#tlWhen').textContent = tlFmt(r.time);
  $('#tlRel').textContent = rel === 'Now' ? 'Now' : `${rel}${r.time > Date.now() ? ' · forecast' : ''}`;
  $('#tlRel').classList.toggle('away', rel !== 'Now');
  $('#tlLabel').textContent = `${fmtSpeed(r.u10, S.units)} from ${compass(r.dirFrom)} · stability ${r.cls}`;
  $('#tlStart').textContent = tlFmt(R[0].time, true);
  $('#tlEnd').textContent = tlFmt(R[R.length - 1].time, true);
  const ni = tlNowIdx(), mk = $('#tlNowMark');
  mk.classList.toggle('hidden', ni < 0);
  if (ni >= 0) mk.style.left = `calc(${(ni / (R.length - 1)) * 100}% + ${8 - (ni / (R.length - 1)) * 16}px)`;
  const nb = $('#btnTlNow'); nb.classList.toggle('away', !atNow); nb.disabled = atNow;
  nb.title = atNow ? 'Showing the current hour' : 'Go back to the current hour';
}
/** Back to the current time: leave a specific date for live mode, or move the slider to the current hour. */
function backToNow() {
  if (playTimer) $('#btnPlay').click();
  if ($('#timeMode').value === 'custom') {
    $('#timeMode').value = 'now'; $('#timeMode').dispatchEvent(new Event('change'));
    toast('Back to now: live weather for the current hour.');
    return;
  }
  const ni = tlNowIdx(); if (ni < 0 || !S.wxRecords) return;
  $('#tlRange').value = ni; tlApply(ni);
}
$('#btnTlNow').addEventListener('click', backToNow);
$('#btnTimeNow').addEventListener('click', backToNow);
let tlBusy = false;
async function tlApply(i) {
  S.wxIdx = i; S.tlTime = i === S.wxNearestIdx ? null : S.wxRecords[i].time; applyWx(S.wxRecords[i]); updateSun(); drawSpark(); tlLabel();
  if (S.result && !tlBusy) { tlBusy = true; try { await run(); } finally { tlBusy = false; } }
}
$('#tlRange').addEventListener('input', (e) => tlApply(+e.target.value));
let playTimer = null;
$('#btnPlay').addEventListener('click', () => {
  if (playTimer) { clearInterval(playTimer); playTimer = null; $('#btnPlay').textContent = '▶'; return; }
  $('#btnPlay').textContent = '❚❚';
  playTimer = setInterval(() => { if (tlBusy) return; const n = (S.wxIdx + 1) % S.wxRecords.length; $('#tlRange').value = n; tlApply(n); }, 1100);
});

// ───────────────────────── export ─────────────────────────
$('#btnExport').addEventListener('click', (e) => {
  const m = $('#exportMenu'); const r = e.currentTarget.getBoundingClientRect();
  m.style.top = r.bottom + 6 + 'px'; m.style.left = (r.right - 250) + 'px'; m.classList.toggle('hidden');
});
document.addEventListener('click', (e) => { if (!e.target.closest('#exportMenu') && e.target.id !== 'btnExport') $('#exportMenu').classList.add('hidden'); });
$$('[data-export]').forEach(b => b.addEventListener('click', async () => {
  $('#exportMenu').classList.add('hidden');
  const k = b.dataset.export;
  if (k === 'json') return download(`${slug()}.plumescope.json`, JSON.stringify({ ...snapshot(), facilities: S.fac }, null, 2), 'application/json');
  if (k === 'routes') { if (!S.routes.length) return toast('No evacuation routes yet.', true); return download(`${slug()}-evacuation-routes.geojson`, JSON.stringify(routesGeoJSON(), null, 1), 'application/geo+json'); }
  if (k === 'faccsv') { if (!S.facRows.length) return toast('No facilities loaded. Add some from the Facilities panel.', true); return download(`${slug()}-facilities.csv`, facilitiesCSV(S.facRows.filter(x => x.rank < Infinity && facShown(x)), (m) => fmtDistance(m, S.units)), 'text/csv'); }
  if (!S.result) return toast('Run a scenario first.', true);
  if (k === 'cmpcsv') { if (S.result.kind !== 'plume' || (!S.cmp && !S.cmpImports.length)) return toast('Run the model comparison first (Results, Compare models).', true); const d = cmpTableData(); return download(`${slug()}-model-comparison.csv`, tableCSV(d.rows, d.levels, { units: S.units, union: d.union }), 'text/csv'); }
  if (k === 'png') return exportPNG(map, `${slug()}.png`);
  if (k === 'geojson') return exportGeoJSON(S.result, S.frame, `${slug()}.geojson`);
  if (k === 'kml') return exportKML(S.result, S.frame, `${slug()}.kml`, $('#scenarioName').value);
  if (k === 'report') {
    const t = S.result.input.time, sp = solarPosition(t, S.frame.lat0, S.frame.lon0);
    const timeHTML = `${esc(fmtWhen(t))}<br>Sun ${sp.alt >= 0 ? `${sp.alt.toFixed(0)}° above` : `${(-sp.alt).toFixed(0)}° below`} the horizon, bearing ${sp.az.toFixed(0)}° — ${sp.alt > 0 ? 'day' : 'night'}`;
    const ergHTML = ergReportSection({ un: S.result.chem.un, units: S.units, presetId: S.result.input.src.preset || '', overlay: $('#btnERG').classList.contains('on') ? S.ergOverlay : null });
    return exportReport({ result: S.result, frame: S.frame, map, name: $('#scenarioName').value, units: S.units, probe: S.probe, levels: S.levels, timeHTML, ergHTML, facHTML: facReportHTML() + evacReportHTML() + planReportHTML(), compareHTML: compareReportHTML() });
  }
}));
function slug() { return ($('#scenarioName').value || 'scenario').replace(/[^\w-]+/g, '_').slice(0, 60); }

// ───────────────────────── scenarios (save / load) ─────────────────────────
function snapshot() {
  const q = {}; $$('.qty[data-kind]').forEach(el => q[el.id] = getQ(el.id));
  const f = {}; ['#windDir', '#rh', '#cloud', '#stability', '#roughness', '#timeMode', '#when', '#tz', '#d_mode', '#p_ground', '#t_preset', '#t_breach', '#t_loc', '#t_shape', '#t_contents', '#t_fill', '#t_ground', '#x_tnt', '#hazard', '#locPreset', '#optDense', '#optTheta', '#optYield', '#optACH'].forEach(id => f[id] = $(id).value);
  const chk = { optTerrain: $('#optTerrain').checked, optSteer: $('#optSteer').checked };
  return { app: 'PlumeScope', v: 1, saved: new Date().toISOString(), name: $('#scenarioName').value, site: S.site, chem: S.chem, srcType: S.srcType, q, f, chk, levels: S.levels, units: S.units };
}
function restore(s) {
  if (!s || s.app !== 'PlumeScope') return;
  $('#scenarioName').value = s.name || 'Untitled scenario';
  // Units are a viewer preference (US by default), not part of a scenario.
  for (const [id, v] of Object.entries(s.q || {})) setQ(id, v);
  for (const [id, v] of Object.entries(s.f || {})) if ($(id)) $(id).value = v;
  for (const [id, v] of Object.entries(s.chk || {})) if ($('#' + id)) $('#' + id).checked = v;
  $('#whenWrap').classList.toggle('hidden', $('#timeMode').value !== 'custom');
  $('#tzWrap').classList.toggle('hidden', $('#timeMode').value !== 'custom');
  $('#btnTimeNow').classList.toggle('hidden', $('#timeMode').value !== 'custom');
  $('#d_mode').dispatchEvent(new Event('change'));
  if (s.srcType) $(`#srcTabs [data-src="${s.srcType}"]`)?.click();
  if (s.chem) { const lib = CHEMICALS.find(c => c.id === s.chem.id); selectChem(lib || s.chem); }
  if (s.levels?.length) setLevels(s.levels);
  const hz = s.f?.['#hazard']; if (hz && [...$('#hazard').options].some(o => o.value === hz)) { $('#hazard').value = hz; }
  if (s.levels?.length) setLevels(s.levels);
  if (s.site) setSite(s.site.lat, s.site.lon, s.site.label, { autoWx: false, tz: s.site.tz });
  updateStability(); updateHud(); updateSummaries();
}
const LS = 'plumescope:scenarios', LAST = 'plumescope:last';
function lsGet(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }
function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage unavailable */ } }
function persist() { lsSet(LAST, snapshot()); }
function renderScenarios() {
  const list = lsGet(LS, []);
  $('#scenBody').innerHTML = `
    <div class="row btns"><button id="scSave" class="primary-soft">Save current scenario</button><button id="scImport">Import file…</button><button id="scNew">New</button></div>
    <h3 style="margin-top:16px">Saved in this browser</h3>
    ${list.length ? list.map((s, i) => `<div class="scen-item"><div class="nm">${esc(s.name)}<small>${esc(s.chem?.name || '')} · ${new Date(s.saved).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short', hourCycle: 'h23' })} ${tzAbbrev(deviceTimeZone(), new Date(s.saved))}</small></div><button class="small" data-load="${i}">Load</button><button class="icon" data-del="${i}">✕</button></div>`).join('') : '<p class="hint">None yet. Scenarios are kept in this browser only — export a JSON file to archive or share one.</p>'}
    <h3>Example scenarios</h3>
    ${EXAMPLES.map((x, i) => `<div class="scen-item"><div class="nm">${esc(x.name)}<small>${esc(x.desc)}</small></div><button class="small" data-ex="${i}">Load</button></div>`).join('')}`;
  $('#scSave').onclick = () => { const l = lsGet(LS, []); l.unshift(snapshot()); lsSet(LS, l.slice(0, 50)); renderScenarios(); toast('Scenario saved in this browser.'); };
  $('#scNew').onclick = () => { if (confirm('Clear the current scenario?')) { try { localStorage.removeItem(LAST); } catch { } location.reload(); } };
  $('#scImport').onclick = () => {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.json,application/json';
    inp.onchange = async () => { try { const j = JSON.parse(await inp.files[0].text()); restore(j); let nf = 0; if (Array.isArray(j.facilities)) { nf = mergeFacilities(S.fac, j.facilities); if (nf) { saveFacilities(S.fac); refreshFacilities(); } } toast(`Scenario imported${nf ? ` with ${nf} facilities` : ''}.`); } catch (e) { toast('Could not read file: ' + e.message, true); } };
    inp.click();
  };
  $$('[data-load]').forEach(b => b.onclick = () => { restore(lsGet(LS, [])[+b.dataset.load]); $('#scenDrawer').classList.add('hidden'); });
  $$('#scenBody [data-del]').forEach(b => b.onclick = () => { const l = lsGet(LS, []); l.splice(+b.dataset.del, 1); lsSet(LS, l); renderScenarios(); });
  $$('[data-ex]').forEach(b => b.onclick = () => { loadExample(EXAMPLES[+b.dataset.ex]); $('#scenDrawer').classList.add('hidden'); });
}
const EXAMPLES = [
  { name: 'Chlorine rail tank car — night', desc: 'Liquefied Cl₂, 90-ton car, 4-inch breach, light wind', chem: 'chlorine', src: 'tank', preset: 'rail-chlorine', set: { q_u10: 2, q_temp: 288.15 }, f: { '#t_breach': 'large', '#windDir': 180, '#cloud': 10, '#stability': 'auto' }, hazard: 'toxic', when: 'night' },
  { name: 'Anhydrous ammonia — terminal hose failure', desc: 'Direct release 5 kg/s for 10 min, D stability', chem: 'ammonia', src: 'direct', set: { q_dRate: 5, q_dDur: 600, q_u10: 4, q_temp: 300.15 }, f: { '#d_mode': 'continuous', '#windDir': 160, '#stability': 'D' }, hazard: 'toxic' },
  { name: 'Gasoline spill fire — tank truck', desc: '30 m² diked pool, 8 000 kg', chem: 'gasoline', src: 'puddle', set: { q_pArea: 300, q_pMass: 8000, q_u10: 3, q_temp: 303.15 }, f: { '#windDir': 200 }, hazard: 'poolfire' },
  { name: 'MC-331 propane trailer — BLEVE', desc: '11,500 gal LPG cargo tank fireball', chem: 'propane', src: 'tank', preset: 'mc331', set: { q_u10: 3 }, f: { '#windDir': 270 }, hazard: 'fireball' },
  { name: 'Anhydrous ammonia nurse tank — valve failure', desc: '1,000 gal NH₃, 1-inch liquid valve', chem: 'ammonia', src: 'tank', preset: 'nurse', set: { q_u10: 2.5 }, f: { '#windDir': 190 }, hazard: 'toxic' },
  { name: 'Ammonium nitrate — warehouse explosion', desc: '20 t AN, TNT factor 0.32', chem: 'an', src: 'explosive', set: { q_xMass: 20000 }, f: { '#x_tnt': 0.32 }, hazard: 'explosive' },
];
function loadExample(x) {
  $('#scenarioName').value = x.name;
  $(`#srcTabs [data-src="${x.src}"]`).click();
  if (x.preset) applyPreset(x.preset);
  for (const [k, v] of Object.entries(x.f || {})) { $(k).value = v; $(k).dispatchEvent(new Event('change')); }
  for (const [k, v] of Object.entries(x.set || {})) setQ(k, v);
  if (x.when === 'night') { $('#timeMode').value = 'custom'; const d = new Date(); $('#when').value = dateToZoned(d, displayTZ()).slice(0, 10) + 'T02:00'; $('#whenWrap').classList.remove('hidden'); $('#tzWrap').classList.remove('hidden'); onTimeChanged(); }
  selectChem(CHEMICALS.find(c => c.id === x.chem));
  if ([...$('#hazard').options].some(o => o.value === x.hazard)) { $('#hazard').value = x.hazard; refreshPresets(); }
  updateStability(); updateHud(); updateSummaries();
  toast(S.site ? 'Example loaded — press Run.' : 'Example loaded — set the location, then press Run.');
  $$('.card').forEach(c => c.classList.remove('open'));
  if (!S.site) $('[data-step="1"]').classList.add('open');
}

// ───────────────────────── reference drawer ─────────────────────────
function renderReference() {
  const c = S.chem;
  let h = '';
  if (c) {
    const g = ERG_GUIDES[parseInt(c.erg, 10)];
    h += `<h3>${esc(c.name)}</h3>
      <table class="tbl"><tr><th>UN/NA</th><td class="mono">${esc(c.un || '—')}${c.unAlt ? ' · ' + esc(c.unAlt) : ''}</td></tr>
      <tr><th>CAS</th><td class="mono">${esc(c.cas || '—')}</td></tr>
      <tr><th>ERG guide</th><td>${c.erg ? `<b>${esc(c.erg)}</b> ${esc(g || '')}${/P$/.test(c.erg) ? ' — “P”: may polymerise violently when heated or contaminated' : ''}` : '—'}</td></tr>
      <tr><th>DOT (49 CFR)</th><td>${c.dot?.cls ? `Class ${esc(c.dot.cls)}${c.dot.sub ? ` (${esc(c.dot.sub)})` : ''}${c.dot.pg ? ` · PG ${c.dot.pg}` : ''}${c.dot.note ? `<br><span class="hint">${esc(c.dot.note)}</span>` : ''}` : '—'}</td></tr>
      <tr><th>IMDG</th><td>${c.imdg?.cls ? `Class ${esc(c.imdg.cls)}${c.imdg.sub ? ` (${esc(c.imdg.sub)})` : ''}${c.imdg.pg ? ` · PG ${c.imdg.pg}` : ''} · EmS ${esc(c.imdg.ems || 'see DGL')} · Marine pollutant: ${c.imdg.mp === true ? 'yes' : c.imdg.mp === false ? 'no' : 'check DGL'}` : '—'}</td></tr>
      <tr><th>TIH / PIH</th><td>${c.tih ? 'Yes — ERG Table 1 distances apply' : 'No'}</td></tr>
      <tr><th>AEGL 60 min</th><td class="mono">${aeglText(c)} ppm</td></tr>
      <tr><th>IDLH</th><td class="mono">${c.idlh ?? '—'} ${c.idlh ? 'ppm' : ''}</td></tr>
      <tr><th>RMP endpoint</th><td class="mono">${c.rmp ? c.rmp + ' mg/L' : '—'}</td></tr></table>
      ${c.verify ? '<div class="note">One or more values for this material carry lower confidence or depend on an idealisation — confirm against the primary source before relying on them.</div>' : ''}
      <div class="reflist">${chemicalLinks(c).map(([t, u]) => `<a href="${u}" target="_blank" rel="noopener">${esc(t)} ↗</a>`).join('')}${c.pubchem ? `<a href="${c.pubchem}" target="_blank" rel="noopener">PubChem record ↗</a>` : ''}</div>
      <h3>Unit converter</h3>
      <div class="row three"><label>ppm<input id="cvPpm" type="number" value="1"></label><label>mg/m³<input id="cvMg" type="number"></label><label>at °C<input id="cvT" type="number" value="25"></label></div>`;
  } else h += '<p class="hint">Select a chemical to see its identifiers, classifications and datasheet links.</p>';
  h += `<h3>ERG Table 1 — initial isolation &amp; protective action distances</h3>
    <input id="t1Filter" placeholder="UN number or material name…" style="width:100%;margin-bottom:6px;background:rgba(5,9,14,.6);border:1px solid var(--line);border-radius:8px;padding:7px 9px">
    <div id="t1Out"></div>
    <p class="hint">${esc(ERG_TABLES_META.edition)}, Tables 1–3, from Transport Canada's web ERG (retrieved ${esc(ERG_TABLES_META.retrieved)}). Distances: isolate (all directions) / protect downwind day / night.</p>`;
  h += `<h3>ERG guide index</h3><input id="ergFilter" placeholder="Filter guides…" style="width:100%;margin-bottom:6px;background:rgba(5,9,14,.6);border:1px solid var(--line);border-radius:8px;padding:7px 9px">
    <table class="tbl" id="ergTable">${Object.entries(ERG_GUIDES).map(([k, v]) => `<tr><td class="mono">${k}</td><td>${esc(v)}</td></tr>`).join('')}</table>
    <h3>Hazard classes (UN / DOT / IMDG)</h3><table class="tbl">${HAZARD_CLASSES.map(([k, n, d]) => `<tr><td class="mono">${k}</td><td><b>${esc(n)}</b>${d ? `<br><span class="hint">${esc(d)}</span>` : ''}</td></tr>`).join('')}</table>
    <h3>IMDG segregation terms (Ch. 7.2)</h3><table class="tbl">${IMDG_SEGREGATION_TERMS.map(([k, d]) => `<tr><td><b>${esc(k)}</b><br><span class="hint">${esc(d)}</span></td></tr>`).join('')}</table>
    <p class="hint">Apply the segregation table (IMDG 7.2.4) and the Dangerous Goods List column 16b provisions for the specific UN numbers; for US-flag/US-port carriage also see 49 CFR 176.83.</p>
    <h3>EmS fire schedules</h3><table class="tbl">${Object.entries(EMS_FIRE).map(([k, v]) => `<tr><td class="mono">${k}</td><td>${esc(v)}</td></tr>`).join('')}</table>
    <p class="hint">Spillage schedules S-A … S-Z are matched to the substance in the DGL; read the full schedule text in the EmS Guide.</p>
    ${REG_LIBRARY.map(g => `<h3>${esc(g.group)}</h3><div class="reflist">${g.items.map(([t, u, d]) => `<a href="${u}" target="_blank" rel="noopener">${esc(t)} ↗${d ? `<small>${esc(d)}</small>` : ''}</a>`).join('')}</div>`).join('')}`;
  $('#refBody').innerHTML = h;
  const t1render = () => {
    const q = $('#t1Filter').value;
    const rows = q.trim() ? searchTable1(q).slice(0, 60) : [];
    const us = S.units === 'imperial';
    const fmt = (d) => d === 'T3' ? 'see Table 3' : (us ? `${d[1]} ft · ${d[3]} / ${d[5]} mi` : `${d[0]} m · ${d[2]} / ${d[4]} km`);
    $('#t1Out').innerHTML = !q.trim() ? '<p class="hint">Type a UN number (e.g. 1017) or a name (e.g. chlorine).</p>'
      : rows.length ? `<table class="tbl t1tbl"><tr><th>UN</th><th>Material · guide</th><th>Small spill</th><th>Large spill</th></tr>${rows.map(r => `<tr><td class="num">${esc(r[0])}</td><td>${esc(r[2])} <span class="hint">· ${esc(r[1])}</span>${/when spilled in water/i.test(r[2]) && table2Text(r[0]) ? `<br><span class="hint" style="color:#ffb36b">Table 2: produces ${esc(table2Text(r[0]))}</span>` : ''}</td><td class="num">${fmt(r[3])}</td><td class="num">${fmt(r[4])}</td></tr>`).join('')}</table>`
      : '<p class="hint">Not in Table 1 — the material is not a TIH; use its orange-guide isolation distance.</p>';
  };
  $('#t1Filter').oninput = t1render;
  if (c?.un) $('#t1Filter').value = c.un;
  t1render();
  $('#ergFilter').oninput = (e) => { const q = e.target.value.toLowerCase(); $$('#ergTable tr').forEach(tr => tr.classList.toggle('hidden', !tr.textContent.toLowerCase().includes(q))); };
  if (c) {
    const conv = (from) => {
      const tK = (+$('#cvT').value || 25) + 273.15;
      const k = c.mw / (22.414 * tK / 273.15);
      if (from === 'ppm') $('#cvMg').value = +((+$('#cvPpm').value) * k).toPrecision(5);
      else $('#cvPpm').value = +((+$('#cvMg').value) / k).toPrecision(5);
    };
    $('#cvPpm').oninput = () => conv('ppm'); $('#cvMg').oninput = () => conv('mg'); $('#cvT').oninput = () => conv('ppm'); conv('ppm');
  }
}

// ───────────────────────── HUD & summaries ─────────────────────────
function updateHud() {
  const d = +$('#windDir').value || 0;
  $('#hudArrow').setAttribute('transform', `rotate(${(d + 180) % 360})`);
  $('#windCompass').textContent = compass(d);
  const u = getQ('q_u10');
  $('#hudWindVal').innerHTML = u != null ? `${fmtSpeed(u, S.units)}<br><span style="color:#8b9bb0">from ${compass(d)}</span>` : '—';
}
function markDone(n) { $(`.card[data-step="${n}"]`)?.classList.add('done'); }
function updateSummaries() {
  $('#sumSite').textContent = S.site ? (S.site.label?.split(',').slice(0, 2).join(',') || `${S.site.lat.toFixed(3)}, ${S.site.lon.toFixed(3)}`) : '';
  const u = getQ('q_u10');
  $('#sumWx').textContent = u != null ? `${fmtSpeed(u, S.units)} ${compass(+$('#windDir').value)} · ${currentClass().cls}` : '';
  $('#sumChem').textContent = S.chem ? S.chem.name : '';
  const pc = containerById($('#t_preset').value);
  const sp = { direct: 'Direct rate', puddle: 'Puddle', tank: pc ? pc.name.split(' — ')[0] : 'Custom tank', explosive: 'Explosive' }[S.srcType];
  $('#sumSrc').textContent = sp;
  $('#sumHaz').textContent = S.levels.length ? `${$('#hazard').selectedOptions[0]?.textContent || ''}` : '';
}

// ───────────────────────── boot ─────────────────────────
{ let u = 'imperial'; try { u = localStorage.getItem('plumescope:units') || 'imperial'; } catch { } setUnits(u); }
updateHud();
const last = lsGet(LAST, null);
if (last) { try { restore(last); } catch (e) { console.warn('restore failed', e); } }
if (!S.chem) selectChem(CHEMICALS[0]);
if (!last || last.f?.['#t_preset'] == null) { if (last && last.srcType === 'tank') $('#t_preset').value = 'custom'; else applyPreset('mc331'); }
updateTankInfo();
layoutForWidth();
if (!last) { $$('.card').forEach(c => c.classList.toggle('open', c.dataset.step === '1')); }
window.PlumeScope = { S, run, mv }; // for debugging from the console
// Deep links from the toolkit home: plume.html?open=facilities | warning | methods
{
  const open = new URL(location.href).searchParams.get('open');
  if (open === 'facilities') openFacDrawer();
  else if (open === 'warning') openWarning();
  else if (open === 'methods') $('#btnMethods')?.click();
}
mountShell({ module: 'plume' });
facLive = true;
autoSync(); // share the register with the agency when signed in (never throws)
