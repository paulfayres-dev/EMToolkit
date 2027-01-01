// Wildland Fire page: fire weather and danger for a Texas county or point,
// the response plan category, active wildfires, the area scan, and what is
// exposed inside or near a fire or a drawn area. Setup on the left, map in the
// middle, results on the right (the Hazmat Plume layout).
//
// Everything from an outside feed is escaped before it goes into HTML.
// There is no fire spread model yet: the exposure check counts what is there.
// Spread hookup: window.wildfire.{getWeather, getOrigin, useArea, exposure, spreadPanel, map}.
/* global maplibregl */
import * as store from './store.js';
import { esc } from './store.js';
import { mountShell, currentIncident } from './shell.js';
import { currentUser, positionOf } from './messaging.js';
import { buildStyle } from './mapview.js';
import { createIncident } from './activation.js';
import { agency } from './agency.js';
import { loadFacilities, onFacilities, autoSync, catOf } from './facilities.js';
import { loadAll as loadStructures, makeIndex, USES } from './structlib.js';
import { bufferGeom } from './buffer.js';
import { kbdiBand } from './firelib.js';
import { TX_COUNTIES, county as countyOf, areaSet, nearestCounty } from './txcounties.js';
import * as L from './firewxlib.js';
import * as F from './firewxfeeds.js';
import * as NF from './nfdrsfeeds.js';
import * as BB from './burnban.js';
import { addBurnBans, burnBanGroup, banPopup, BAN_COLOR } from './bbanlayer.js';
import { layerPanel } from './maplayers.js';
import * as BBL from './burnbanlib.js';
import { migrateWfmsApparatus, migrateWfmsSettings, cloudFor, hasOldData } from './wfmsmigrate.js';

mountShell({ module: 'wildfire' });
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const EMPTY = { type: 'FeatureCollection', features: [] };
const FC = (features) => ({ type: 'FeatureCollection', features });
const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const N0 = (n) => Math.round(n).toLocaleString('en-US');
const money = (n) => `$${Math.round(n || 0).toLocaleString('en-US')}`;
const fmtHour = (d) => d.toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric' });
const fh = (d) => d.toLocaleTimeString('en-US', { hour: 'numeric' }).replace(' ', '');
function toast(msg, err, ms = 5000) { const t = $('#toast'); t.textContent = msg; t.classList.toggle('err', !!err); t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), ms); }

// ── state and saved settings ────────────────────────────────────────────
const W = () => store.settings().wildland || {};
const saveW = (patch) => store.saveSettings({ wildland: { ...W(), ...patch } });
const S = {
  hours: [], obs: [], idx: 0, pt: null, at: null,
  alerts: null, rfAuto: null, txAlerts: [], kbdi: null, fires: null, firesAt: 0,
  feeds: {}, area: null, draw: null, poly: [], picking: false,
  scan: null, kbdiMap: null, structs: { rows: [], meta: null, idx: null }, busy: false, scope: 'county', nf: null, nfErr: '',
};
const plans = () => [L.KAUFMAN_PLAN, ...store.list('wfplans')];
const plan = () => plans().find(p => p.id === W().planId) || L.KAUFMAN_PLAN;
function dangerIdx() {
  const w = W().nfdrs; if (w && w.date === today() && Number.isInteger(w.i)) return w.i;
  const fd = store.settings().fireDanger; if (fd?.date === today() && L.NFDRS.keys.includes(fd.rating)) return L.NFDRS.keys.indexOf(fd.rating);
  return null;
}
const rain = () => { const r = W().rain; return r && r.n !== '' && Number.isFinite(+r.n) ? +r.n : null; };
function defaultCounty() {
  if (W().county && countyOf(W().county)) return countyOf(W().county).name;
  const a = agency(); if (/^(tx|texas)?$/i.test(a.state || '') && countyOf(a.county)) return countyOf(a.county).name;
  return 'Kaufman';
}
/** Where the page is looking: { lat, lon, county, label }. */
function place() {
  const w = W();
  if (w.mode === 'point' && Number.isFinite(+w.lat) && Number.isFinite(+w.lon) && w.lat !== '' && w.lon !== '') {
    const c = nearestCounty(+w.lat, +w.lon);
    return { lat: +w.lat, lon: +w.lon, county: c, label: `Point ${(+w.lat).toFixed(4)}, ${(+w.lon).toFixed(4)}`, point: true };
  }
  const c = countyOf(w.county) || countyOf(defaultCounty());
  return { lat: c.lat, lon: c.lon, county: c.name, label: `${c.name} County` };
}

// ── old Wildland Fire data, once per load (read only on the old keys) ──
async function runMigration() {
  if (!hasOldData()) return;
  const lines = [];
  try { const s = migrateWfmsSettings(); if (s.text) lines.push(s.text); } catch (e) { lines.push(`Old Wildland Fire settings: ${e.message}`); }
  try { const cloud = await cloudFor().catch(() => null); const a = await migrateWfmsApparatus({ cloud }); if (a.text) lines.push(a.text); } catch (e) { lines.push(`Old Wildland Fire apparatus: ${e.message}`); }
  if (lines.length) { $('#migLine').textContent = lines.join(' '); $('#migLine').classList.remove('hidden'); }
  syncSetup();
}

// ── setup panel ─────────────────────────────────────────────────────────
$('#county').innerHTML = TX_COUNTIES.map(c => `<option>${esc(c[0])}</option>`).join('');
const SEASON = [
  ['readiness.html', 'Readiness & Callouts', 'red cards and wildland qualifications'],
  ['equipment.html', 'Equipment & Supplies', 'brush truck and tender inspections'],
  ['inventory.html', 'Resource Inventory', 'wildland engines and strike teams'],
  ['firefighting.html', 'Firefighting', 'burn ban, fire danger, mutual aid'],
  ['hazards.html', 'Hazard Awareness', 'SPC fire weather outlooks on the map'],
  ['facilities.html', 'Facilities', 'critical facilities register'],
  ['structures.html', 'Structure Inventory', 'load structures for exposure counts'],
  ['plans.html', 'Plans & Reviews', 'wildland fire annex and burn ban orders'],
];
$('#season').innerHTML = SEASON.map(([h, t, d]) => `<li><a href="${h}">${esc(t)}</a><span>${esc(d)}</span></li>`).join('') + '<li><a href="#outlooks" id="lnkOutlooks">Fire weather outlooks</a><span>SPC, NIFC, TFS and drought maps</span></li>';
function syncSetup() {
  const w = W(), p = place(), mode = w.mode === 'point' ? 'point' : 'county';
  $$('[data-mode]').forEach(b => b.classList.toggle('on', b.dataset.mode === mode));
  $('#countyWrap').classList.toggle('hidden', mode !== 'county'); $('#pointWrap').classList.toggle('hidden', mode !== 'point');
  $('#county').value = countyOf(w.county)?.name || defaultCounty();
  if (document.activeElement !== $('#lat')) $('#lat').value = w.lat ?? '';
  if (document.activeElement !== $('#lon')) $('#lon').value = w.lon ?? '';
  $('#sumLoc').textContent = p.label;
  const di = dangerIdx();
  const wlo = W().nfdrs?.setBy === 'auto' && Number.isInteger(W().nfdrs.lo) && W().nfdrs.lo < di ? W().nfdrs.lo : null;
  const locked = !!forecastLevel();
  $('#dangerRow').innerHTML = L.NFDRS.levels.map((d, i) => `<button data-danger="${i}" class="${di === i || (wlo != null && i >= wlo && i <= di) ? 'on' : ''}${i === 2 || i === 3 ? ' lt' : ''}" style="--c:${L.NFDRS.colors[i]}"${locked ? ' disabled' : ''} aria-pressed="${di === i}">${esc(d)}</button>`).join('');
  const rf = w.rfOverride === true ? 'yes' : w.rfOverride === false ? 'no' : 'auto';
  $$('[data-rf]').forEach(b => b.classList.toggle('on', b.dataset.rf === rf));
  const circ = w.circ || {};
  $('#circRow').innerHTML = plan().circumstances.map(c => `<label class="chk"><input type="checkbox" data-circ="${esc(c.k)}"${circ[c.k] ? ' checked' : ''}> ${esc(c.label)} <i>${esc(c.hint || '')}</i></label>`).join('');
  if (document.activeElement !== $('#staffStart')) $('#staffStart').value = w.staffStart || plan().staffStart;
  if (document.activeElement !== $('#staffEnd')) $('#staffEnd').value = w.staffEnd || plan().staffEnd;
  $('#planSel').innerHTML = plans().map(x => `<option value="${esc(x.id)}"${x.id === plan().id ? ' selected' : ''}>${esc(x.name)}</option>`).join('');
  if (document.activeElement !== $('#rain')) $('#rain').value = rain() ?? '';
  $('#sumPlan').textContent = di == null ? 'Danger not set' : wlo != null ? `${L.NFDRS.levels[wlo]} - ${L.NFDRS.levels[di]}` : L.NFDRS.levels[di];
  $('#nfSuggest').innerHTML = suggestHTML(di);
  $('#critOnly').checked = w.critOnly !== false;
  $('#showStruct').checked = w.showStruct !== false;
  if (document.activeElement !== $('#radius')) $('#radius').value = w.radius || 1;
  const man = manual(); $('#sumMan').textContent = Object.keys(man).length ? `${Object.keys(man).length} set` : 'None';
}
$$('[data-mode]').forEach(b => b.addEventListener('click', () => { saveW({ mode: b.dataset.mode }); syncSetup(); clearResults(); }));
$('#county').addEventListener('change', (e) => { saveW({ county: e.target.value, mode: 'county' }); syncSetup(); clearResults(); refresh(); });
for (const id of ['lat', 'lon']) $(`#${id}`).addEventListener('change', () => { saveW({ lat: $('#lat').value, lon: $('#lon').value, mode: 'point' }); syncSetup(); clearResults(); });
$('#btnPickPoint').addEventListener('click', () => { S.picking = !S.picking; setDraw(null); $('#btnPickPoint').classList.toggle('on', S.picking); if (S.picking) { toast('Click the map to set the point.'); if (innerWidth <= 860) map.getCanvas().scrollIntoView({ block: 'center' }); } });
$('#nfSuggest').addEventListener('click', (e) => {
  const b = e.target.closest('[data-nfuse]'); if (!b) return;
  const v = S.nf?.values?.level; if (!v || v.na || !v.n || v.valid !== today()) return;
  saveW({ nfdrs: { i: v.n - 1, date: today(), src: `${v.source}${v.note ? ` (${v.note})` : ''}, valid ${v.valid}`, setBy: 'use-suggestion' } });
  syncSetup(); render(); toast(`Set to ${L.NFDRS.levels[v.n - 1]} from the ${v.family === 'TFS' ? 'TFS forecast' : 'FEMS-computed class'}. The response category follows it.`);
});
$('#dangerRow').addEventListener('click', (e) => { const b = e.target.closest('[data-danger]'); if (!b || forecastLevel()) return; const i = +b.dataset.danger; saveW({ nfdrs: dangerIdx() === i ? null : { i, date: today() } }); syncSetup(); render(); });
$$('[data-rf]').forEach(b => b.addEventListener('click', () => { saveW({ rfOverride: b.dataset.rf === 'auto' ? null : b.dataset.rf === 'yes' }); syncSetup(); render(); }));
$('#circRow').addEventListener('change', (e) => { const k = e.target.dataset.circ; if (!k) return; saveW({ circ: { ...(W().circ || {}), [k]: e.target.checked } }); render(); });
for (const id of ['staffStart', 'staffEnd']) $(`#${id}`).addEventListener('change', (e) => { saveW({ [id]: e.target.value.trim() }); render(); });
$('#planSel').addEventListener('change', (e) => { const p = plans().find(x => x.id === e.target.value); saveW({ planId: e.target.value, staffStart: p?.staffStart, staffEnd: p?.staffEnd }); syncSetup(); render(); });
$('#rain').addEventListener('change', (e) => { saveW({ rain: e.target.value === '' ? null : { n: Math.max(0, +e.target.value || 0), date: today() } }); render(); });
const MAN = { mT: 'T', mRH: 'RH', mW: 'W', mG: 'G', mK: 'K' };
function manual() { const o = {}; for (const [id, k] of Object.entries(MAN)) { const v = $(`#${id}`).value; if (v !== '' && Number.isFinite(+v)) o[k] = +v; } return o; }
for (const id of Object.keys(MAN)) $(`#${id}`).addEventListener('input', () => { $('#sumMan').textContent = Object.keys(manual()).length ? `${Object.keys(manual()).length} set` : 'None'; render(); });
$('#btnClearMan').addEventListener('click', () => { for (const id of Object.keys(MAN)) $(`#${id}`).value = ''; syncSetup(); render(); });
$('#critOnly').addEventListener('change', (e) => { saveW({ critOnly: e.target.checked }); drawFacilities(); renderExposure(); });
$('#showStruct').addEventListener('change', (e) => { saveW({ showStruct: e.target.checked }); drawStructures(); });
$('#radius').addEventListener('change', (e) => { const r = Math.max(0.1, Math.min(50, +e.target.value || 1)); saveW({ radius: r }); if (S.area?.kind === 'circle') setArea({ ...S.area, radius: r, geom: L.circlePoly(S.area.center[1], S.area.center[0], r), label: S.area.fire ? S.area.label : `Circle, ${r} mi` }); });
$('#btnRun').addEventListener('click', () => refresh(true));
$('#btnScan').addEventListener('click', scan);
$$('.card h2').forEach(h => { h.setAttribute('role', 'button'); h.tabIndex = 0; const t = () => h.parentElement.classList.toggle('open'); h.addEventListener('click', t); h.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); t(); } }); });

// ── columns: setup | map | results (same rules as the Hazmat Plume page) ──
const NARROW = 860;
function setCols(cols) {
  const b = document.body;
  if (cols.left != null) b.classList.toggle('hide-left', !cols.left);
  if (cols.right != null) b.classList.toggle('hide-right', !cols.right);
  if (innerWidth <= NARROW) { if (cols.left) b.classList.add('hide-right'); if (cols.right) b.classList.add('hide-left'); }
  requestAnimationFrame(() => map.resize());
}
$$('[data-collapse]').forEach(btn => btn.addEventListener('click', () => setCols({ [btn.dataset.collapse]: false })));
$$('[data-expand]').forEach(btn => btn.addEventListener('click', () => setCols({ [btn.dataset.expand]: true })));
let lastNarrow = null;
function layoutForWidth() { const n = innerWidth <= NARROW; if (n === lastNarrow) return; lastNarrow = n; setCols(n ? { left: true, right: false } : { left: true, right: true }); }
addEventListener('resize', layoutForWidth);

// ── time: forecast hour slider with Now ─────────────────────────────────
function syncTime() {
  const H = S.hours, r = $('#tlRange'), ni = L.nowIndex(H);
  r.disabled = H.length < 2; r.max = Math.max(0, H.length - 1); r.value = S.idx;
  const h = H[S.idx], atNow = !H.length || S.idx === ni || ni < 0 && S.idx === 0;
  $('#tlWhen').textContent = h ? fmtHour(h.t) : 'Now';
  const dh = h ? Math.round((h.t - Date.now()) / 3600000) : 0;
  $('#tlRel').textContent = !h ? '' : atNow ? 'Now' : dh > 0 ? `in ${dh} h, forecast` : `${-dh} h ago`;
  $('#tlRel').classList.toggle('away', !atNow);
  $('#tlStart').textContent = H[0] ? fmtHour(H[0].t) : ''; $('#tlEnd').textContent = H.length ? fmtHour(H[H.length - 1].t) : '';
  const nb = $('#btnNow'); nb.disabled = atNow; nb.classList.toggle('away', !atNow); nb.title = atNow ? 'Showing the current hour' : 'Go back to the current hour';
  $('#sumTime').textContent = atNow ? 'Now' : h ? fmtHour(h.t) : '';
}
$('#tlRange').addEventListener('input', (e) => { S.idx = +e.target.value; syncTime(); render(); });
$('#btnNow').addEventListener('click', backToNow);
function backToNow() { const ni = L.nowIndex(S.hours); S.idx = ni < 0 ? 0 : ni; syncTime(); render(); }

// ── feeds ───────────────────────────────────────────────────────────────
const feed = (k, ok, msg = '') => { S.feeds[k] = { ok, msg, at: new Date() }; };
function clearResults() { S.hours = []; S.obs = []; S.alerts = null; S.rfAuto = null; S.kbdi = null; S.idx = 0; S.scan = null; S.feeds = {}; syncTime(); render(); drawScan(); drawCenter(); }
async function refresh(force = false) {
  if (S.busy) { S.again = true; return; } S.busy = true;
  const p = place(), st = $('#status'), btn = $('#btnRun');
  st.textContent = `Loading ${p.label}...`; st.classList.add('busy'); btn.disabled = true;
  S.feeds = {}; drawCenter(); flyTo(p);
  const jobs = [
    F.nwsAlertsAt(p.lat, p.lon).then(a => { S.alerts = a; const rf = a.find(x => /red flag warning/i.test(x.event)); S.rfAuto = rf ? { ends: rf.ends, headline: rf.headline } : false; feed('NWS alerts', true, `${a.length} active`); }, e => { S.alerts = null; S.rfAuto = null; feed('NWS alerts', false, e.message); }),
    F.kbdiCounty(p.county).then(k => { S.kbdi = k; BB.recordKbdi({ date: k.date, avg: k.mean, min: k.min, max: k.max, change: k.change, source: `Texas A&M Forest Service, ${k.source}` }); feed('TFS KBDI', true, `${p.county} County from ${k.source}`); }, e => { S.kbdi = null; feed('TFS KBDI', false, e.message); }),
    NF.fireDangerToday({ lat: p.lat, lon: p.lon, county: p.county, countyMax: true, state: p.point ? (agency().state || '') : 'TX', stations: store.settings().nfdrs?.stations || '', today: today() })
      .then(r => { S.nf = r; S.nfErr = ''; autoDanger(); const na = Object.entries(r.values).filter(([, v]) => v.na).map(([k]) => k); feed('Fire danger data', true, `${r.texas ? 'Texas A&M Forest Service' : 'USFS FEMS'}${r.stations.find(s => s.used) ? `, station ${r.stations.find(s => s.used).id}` : ''}${na.length ? `; not available: ${na.join(', ')}` : ''}`); syncSetup(); },
        e => { S.nf = null; S.nfErr = e.message || String(e); feed('Fire danger data', false, S.nfErr); syncSetup(); }),
    F.nwsFireAlertsTX().then(a => { S.txAlerts = a; feed('NWS Texas fire alerts', true, `${a.length} in effect`); drawAlerts(); }, e => { S.txAlerts = []; feed('NWS Texas fire alerts', false, e.message); drawAlerts(); }),
  ];
  if (force || !S.fires || Date.now() - S.firesAt > 15 * 60000) jobs.push(F.wfigs().then(f => { S.fires = f; S.firesAt = Date.now(); feed('NIFC active fires', true, `${f.length} wildfires`); drawFires(); }, e => { if (!S.fires) S.fires = null; feed('NIFC active fires', false, e.message); drawFires(); }));
  const wx = (async () => {
    try { S.pt = await F.nwsPoint(p.lat, p.lon); feed('NWS points', true, S.pt.cwa ? `office ${S.pt.cwa}` : ''); } catch (e) { S.pt = null; S.hours = []; feed('NWS points', false, e.message); return; }
    try { S.hours = await F.nwsHourly(S.pt); feed('NWS hourly forecast', true, `${S.hours.length} hours`); } catch (e) { S.hours = []; feed('NWS hourly forecast', false, e.message); return; }
    try { await F.nwsGrid(S.pt, S.hours); BB.recordRain(S.hours); feed('NWS gridpoint data', true, 'gusts, mixing height'); } catch (e) { feed('NWS gridpoint data', false, `${e.message} (no gusts)`); }
    try { const o = await F.nwsObs(S.pt); S.obs = o.hours; feed('NWS observations', true, `station ${o.station}, ${o.hours.length} readings`); } catch (e) { S.obs = []; feed('NWS observations', false, e.message); }
  })();
  await Promise.all([...jobs, wx]);
  S.at = new Date(); S.idx = Math.max(0, L.nowIndex(S.hours));
  const bad = Object.entries(S.feeds).filter(([, v]) => !v.ok).map(([k]) => k);
  st.classList.remove('busy'); btn.disabled = false; S.busy = false;
  st.textContent = bad.length ? `Loaded with gaps: ${bad.join(', ')}` : `Loaded ${fh(S.at)}`;
  syncTime(); render(); if (innerWidth > NARROW && innerWidth < 1100) setCols({ right: true });
  if (S.again) { S.again = false; refresh(); }
}

// ── results ─────────────────────────────────────────────────────────────
/** KBDI in use: typed, else the county's from TFS, else none. */
function kbdiNow() { const m = manual(); if (m.K != null) return { v: m.K, src: 'typed' }; if (S.kbdi) return { v: S.kbdi.mean, src: S.kbdi.source }; return null; }
function metricsAt(i, { useManual = true } = {}) {
  const h = S.hours[i], m = useManual ? manual() : {};
  const base = h ? { T: h.T, RH: h.RH, W: h.W, G: h.GU ?? null } : {};
  const v = { ...base, ...(m.T != null ? { T: m.T } : {}), ...(m.RH != null ? { RH: m.RH } : {}), ...(m.W != null ? { W: m.W } : {}), ...(m.G != null ? { G: m.G } : {}) };
  if (![v.T, v.RH, v.W].every(Number.isFinite)) return null;
  const k = kbdiNow();
  const W20 = m.W != null ? null : (h?.W20 ?? null);   // typed wind is used as is
  return { ...L.hourMetrics({ T: v.T, RH: v.RH, W: v.W, G: v.G, K: k ? k.v : 0, DR: rain() ?? 0, W20 }), windTyped: m.W != null, noKbdi: !k, noRain: rain() == null, gustKnown: Number.isFinite(v.G), h };
}
const sec = (title, body, cls = '') => `<section class="res-section ${cls}"><h3>${title}</h3>${body}</section>`;
function render() {
  const p = place(), r = $('#results');
  const m = metricsAt(S.idx);
  if (!S.at && !m) { r.innerHTML = `<div class="empty-state"><p>Pick a county or point, then Refresh.</p><p class="hint">Fire danger, red flag status, the response category, KBDI, fuel moisture and active fires show here.</p></div><div id="expo"></div>${feedsHTML()}${outlooksHTML()}`; renderExposure(); return; }
  r.innerHTML = [
    responseHTML(p),
    dangerHTML(p, m),
    metricsHTML(m),
    nfdrsHTML(),
    changesHTML(m),
    chartHTML(),
    windowsHTML(),
    trendHTML(),
    '<div id="expo"></div>',
    firesHTML(p),
    scanHTML(),
    feedsHTML(),
    outlooksHTML(),
  ].join('');
  renderExposure(); drawChartHover();
}
function responseHTML(p) {
  const w = W(), pl = plan(), di = dangerIdx(), reasons = L.bumpReasons({ rfOverride: w.rfOverride ?? null, rfAuto: !!S.rfAuto, circ: w.circ || {} }, pl);
  const r = L.responseOf(pl, di, reasons.length > 0);
  if (!r) return sec('Response category', `<div class="wfcat none"><b>Set today's fire danger level</b><p class="hint">The category comes straight from the ${esc(L.NFDRS.name)} level (Setup, step 3).</p></div>`);
  const lv = L.NFDRS.levels[di], acts = L.planActions(r, w.staffStart || pl.staffStart, w.staffEnd || pl.staffEnd);
  const rfOn = w.rfOverride === true || (w.rfOverride == null && S.rfAuto);
  const until = !rfOn ? '' : w.rfOverride === true ? '<p class="hint">Red Flag set by hand in Setup. It stays on until you clear it there.</p>'
    : `<p class="hint">The raise lasts for the warning period only. ${S.rfAuto.ends ? `The NWS warning ends ${esc(fmtHour(new Date(S.rfAuto.ends)))}; actions` : 'When the NWS warning expires, actions'} return to the ${esc(lv)} level then.</p>`;
  return sec('Response category', `<div class="wfcat" style="--c:${esc(r.cat.c)}"><span class="wfk">${esc(lv)} fire danger, ${esc(p.label)}</span><b>${esc(r.cat.n)}</b>
    <p>${reasons.length ? `Raised from ${esc(lv)} to ${esc(L.NFDRS.levels[r.level])} actions${r.extra.length ? ' (Extreme plus the Red Flag row)' : ''} because: ${esc(reasons.join('; '))}.` : `Actions for ${esc(lv)} fire danger. No Red Flag Warning or circumstance.`}</p></div>
    ${acts.length ? `<ul class="wfacts">${acts.map(a => `<li>${esc(a)}</li>`).join('')}</ul>` : `<p class="wfnote">${esc(r.cat.note || 'The plan lists no added actions at this level.')}</p>`}
    ${r.note ? `<p class="wfassume">${esc(r.note)}</p>` : ''}${until}
    <p class="hint">${esc(pl.trigger || '')} Source: ${esc(pl.source || pl.name)}.</p>`);
}
function dangerHTML(p, m) {
  const nws = S.rfAuto === null ? (S.feeds['NWS alerts'] && !S.feeds['NWS alerts'].ok ? `<p class="wfwarn">Red Flag check not available: ${esc(S.feeds['NWS alerts'].msg)}. Set it by hand in Setup if a warning is in effect.</p>` : '<p class="hint">NWS Red Flag Warning not checked yet.</p>')
    : S.rfAuto ? `<p class="wfrfw"><b>NWS RED FLAG WARNING IN EFFECT</b>${S.rfAuto.ends ? ` until ${esc(fmtHour(new Date(S.rfAuto.ends)))}` : ''}. ${esc(S.rfAuto.headline || '')}</p>` : '<p class="hint">No NWS Red Flag Warning for this location right now.</p>';
  const others = (S.alerts || []).filter(a => !/red flag warning/i.test(a.event));
  const oth = others.length ? `<p class="hint">Other NWS alerts here: ${others.map(a => esc(a.event)).join(', ')}. Judge whether any counts as a circumstance.</p>` : '';
  if (!m) return sec('Fire danger and posture', `<p class="wfwarn">No weather for this hour: ${esc(['NWS points', 'NWS hourly forecast'].map(k => S.feeds[k]).filter(x => x && !x.ok).map(x => x.msg).join('; ') || 'the forecast did not load')}. Type your own values in Setup, step 4, to work it out.</p>${nws}${oth}`);
  const pc = m.posture, src = m.h && !Object.keys(manual()).some(k => k !== 'K') ? `NWS forecast for ${fmtHour(m.h.t)}` : 'includes your own values';
  const wsrc = m.windTyped ? 'your typed wind' : m.rfWindSrc === '20-ft' ? 'NWS 20-ft wind' : 'surface wind (no 20-ft forecast)';
  const badge = (m.rf === 'met' ? '<span class="wfbadge rf">LOCAL RED FLAG CHECK MET (RH 30% OR LESS AND WIND 20+ MPH)</span>' : m.rf === 'near' ? '<span class="wfbadge near">APPROACHING RED FLAG THRESHOLDS (RH 35% OR LESS AND WIND 15+ MPH)</span>' : '')
    + `<p class="hint">Local red flag check, using the North Texas criteria in the plan: RH ${Math.round(m.RH)}% (30% or less), ${esc(wsrc)} ${Math.round(m.rfWind)} mph (20 or more), afternoon temperature at or above normal: not checked. This check never raises the plan level; only an NWS Red Flag Warning does. "Approaching" is a Toolkit aid, not in the plan.</p>`;
  return sec('Fire danger and posture', `<div class="wfpost" style="--c:${pc.c}"><div class="wfscore"><b>${Math.round(m.score)}</b><span>of 100</span></div><div><span class="wfk">Posture ${pc.l}</span><b>${esc(pc.n)}</b><span class="wfk">${esc(p.label)} · ${esc(src)}</span></div></div>
    <div class="wfbar"><i style="width:${Math.min(100, m.score)}%;background:${pc.c}"></i>${L.POSTURE_AT.map(x => `<em style="left:${x}%"></em>`).join('')}</div>
    ${badge}${nws}${oth}
    <ul class="wfacts small">${pc.ops.map(o => `<li>${esc(o)}</li>`).join('')}</ul>
    <p class="hint">Weather severity score: supporting, not the plan trigger (the plan uses NFDRS). 35% FFWI, 25% KBDI, 20% wind (the larger of wind and 0.75 x gust, of 40 mph), 20% dryness, plus up to 10 for days since rain. Posture 2 at 30, 3 at 50, 4 at 70 or when the local red flag check is met.${m.noKbdi ? ' <b>KBDI not available: counted as 0.</b>' : ''}${m.noRain ? ' <b>Days since wetting rain not set: counted as 0.</b>' : ''}${m.gustKnown ? '' : ' No gust forecast: wind used.'}</p>`);
}
// ── fire danger data (NFDRS values from TFS or FEMS, SFP from NWCG) ───
/** The forecast level next to the manual pick, with "Use this" only when it is for today. Never sets the pick by itself. */
/** Today's forecast level when one answered for today, else null. */
const forecastLevel = () => { const v = S.nf?.values?.level; return v && !v.na && v.n && v.valid === today() ? v : null; };
/** Fire danger is never set by hand while the forecast answers: the highest rating in the county is used and saved. */
function autoDanger() {
  const v = forecastLevel(); if (!v) return;
  const cur = W().nfdrs, src = `${v.source}${v.note ? ` (${v.note})` : ''}, valid ${v.valid}`;
  const lo = Number.isInteger(v.lo) && v.lo < v.n ? v.lo - 1 : null;
  if (cur?.date === today() && cur.i === v.n - 1 && (cur.lo ?? null) === lo && cur.setBy === 'auto' && cur.src === src) return;
  saveW({ nfdrs: { i: v.n - 1, lo, date: today(), src, setBy: 'auto' } });
}
function suggestHTML(di) {
  const fv = forecastLevel();
  if (fv) { const cm = S.nf.countyMax; return `<p class="hint">${cm ? `Forecast fire danger across ${esc(cm.county)} County: <b>${esc(cm.range)}</b> (${esc(cm.rated)} points checked)${cm.lo < cm.n ? `. The plan uses the highest, ${esc(cm.label)}` : ''}` : esc(fv.note || 'Forecast fire danger')}, from the ${esc(fv.source)}, map date ${esc(fv.valid)}. Set automatically; it updates when the forecast does.</p>${NF.whyText(S.nf.values) ? `<p class="hint">${esc(NF.whyText(S.nf.values))}</p>` : ''}`; }
  if (!S.nf) return S.nfErr ? `<p class="hint">Forecast fire danger not available: ${esc(S.nfErr)}. Pick it by hand until the forecast answers.</p>` : '';
  const v = S.nf.values.level;
  if (!v || v.na) return `<p class="hint">Forecast fire danger ${esc(v?.msg || 'not available')}. Set it by hand.</p>`;
  const who = v.family === 'TFS' ? `TFS forecast ${NF.whenWords(v.valid, today())}` : `Worked out ${NF.whenWords(v.valid, today())}`;
  const from = `${v.source}${v.note ? ` (${v.note})` : ''}${v.stations?.length ? `, ${v.stations.join('; ')}` : ''}`;
  const fetched = v.fetchedAt ? new Date(v.fetchedAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : '';
  const isToday = v.valid === today(), same = di === v.n - 1;
  return `<div class="wfsug" style="--c:${esc(L.NFDRS.colors[v.n - 1] || '#888')}"><span><b>${esc(who)}: ${esc(NF.levelName(v.n))} (Level ${esc(v.n)})</b>, from ${esc(from)}, ${esc(v.model || '')}, map date ${esc(v.valid || 'not given')}${fetched ? `, fetched ${esc(fetched)}` : ''}.</span>
    ${isToday ? (same ? '<em>In use</em>' : '<button class="small" data-nfuse>Use this</button>') : '<em>Not for today, so it is not offered as today\'s level.</em>'}</div>`;
}
function nfdrsHTML() {
  const r = S.nf;
  if (!r) return sec('NFDRS values', `<p class="hint">${S.nfErr ? `Not available: ${esc(S.nfErr)}.` : 'Refresh to look them up.'}</p>`);
  const V = r.values;
  const row = (name, v, unit = '') => {
    if (!v || v.na) return `<li class="na"><b>${esc(name)}</b> ${esc(v?.msg || 'not available')}</li>`;
    const val = typeof v.value === 'number' ? `${v.value}${unit}` : v.value;
    return `<li><b>${esc(name)}</b> <span class="v">${esc(val)}</span>${v.label && v.label !== v.value ? ` <span class="c">${esc(v.label)}</span>` : ''}<br><span class="hint">${esc(NF.srcLine(v))}</span></li>`;
  };
  const sfp = (r.sfpDays || []).length ? `<div class="wfsfp">${r.sfpDays.map(d => `<span style="--c:${esc(d.color || '#bdbdbd')}"><b>${esc(d.date ? new Date(`${d.date}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short' }) : `Day ${d.day}`)}</b>${esc(d.na ? 'n/a' : d.valid === false ? 'not issued' : d.word)}${d.trigger ? `<i>${esc(d.trigger.type)}</i>` : ''}</span>`).join('')}</div>` : '';
  const trig = (r.sfpDays || []).filter(d => d.trigger);
  const days = (r.days || []).filter(d => !d.na && d.n);
  const st = r.stations || [];
  return sec('NFDRS values', `<ul class="wfnf">
    ${row('Fire danger level', V.level && !V.level.na ? { ...V.level, value: `${NF.levelName(V.level.n)} (Level ${V.level.n})`, label: '' } : V.level)}
    ${row('ERC', V.erc)}${row('BI', V.bi)}${row('Fuel dryness', V.dryness)}
    ${row('1-hour fuel moisture', V.fm1, '%')}${row('10-hour fuel moisture', V.fm10, '%')}${row('100-hour fuel moisture', V.fm100, '%')}${row('1000-hour fuel moisture', V.fm1000, '%')}
    ${row('Significant Fire Potential (Day 1)', V.sfp)}</ul>
    ${sfp ? `<p class="wfk">7-day Significant Fire Potential${V.sfp?.psa ? `, PSA ${esc(V.sfp.psa)}` : ''}</p>${sfp}` : ''}
    ${trig.length ? `<p class="wfwarn">SFP triggers: ${trig.map(d => `${esc(d.date)} ${esc(d.trigger.type)} (${esc(d.trigger.text.toLowerCase())})`).join('; ')}.</p>` : ''}
    ${days.length ? `<p class="hint">Coming days: ${days.map(d => `${esc(d.date)} ${esc(NF.levelName(d.n))}`).join(', ')} (${esc(days[0].source)}${days[0].how === 'computed' ? ', computed from the ERC percentile' : ''}).</p>` : ''}
    <p class="hint">${st.length ? `Stations (${st[0].manual ? 'your list' : 'nearest'}): ${st.map(s => `${esc(s.name || s.id)} ${esc(s.id)}${s.distMi != null ? ` (${esc(s.distMi)} mi)` : ''}${s.used ? ' used' : ''}`).join(', ')}. Change them in Briefings, Settings.` : ''}
    ${r.texas ? 'Texas: Texas A&amp;M Forest Service (fuel model V/Y).' : 'Outside Texas: USFS FEMS (fuel model Y); the level is computed from the ERC percentile.'} TFS and FEMS numbers are never mixed.</p>
    ${(r.notes || []).map(n => `<p class="hint">${esc(n)}</p>`).join('')}
    <p class="hint"><a href="${esc(NF.PAGES.tfs)}" target="_blank" rel="noopener">TFS fire danger maps</a> · <a href="${esc(NF.PAGES.fems)}" target="_blank" rel="noopener">USFS FEMS</a> · <a href="${esc(NF.PAGES.sfp)}" target="_blank" rel="noopener">NWCG 7-day outlook</a></p>`);
}
/** The KBDI with its signed daily change when the saved reading for that value has one: "593 (+1)". */
function kbdiShown(k) { const h = BB.history().pop(); return h && h.avg === Math.round(k.v) && Number.isInteger(h.change) ? BBL.kbdiText(h) : String(Math.round(k.v)); }
function metricsHTML(m) {
  const k = kbdiNow(), kd = S.kbdi, kn = S.feeds['TFS KBDI'];
  const band = k ? kbdiBand(k.v) : null;
  const tile = (n, v, u, note) => `<div class="wftile"><span>${n}</span><b>${v}<small>${u}</small></b><em>${note}</em></div>`;
  return sec('KBDI, fuel moisture, FFWI, ignition', `<div class="wftiles">
    ${tile('KBDI', k ? esc(kbdiShown(k)) : 'not available', k ? '/800' : '', k ? `${esc(L.kbdiNote(k.v))}${band ? `. ${esc(band.label)}` : ''}. ${k.src === 'typed' ? 'Typed by you' : `${esc(kd.source)}${kd.min != null && kd.max != null ? `, county range ${esc(kd.min)} to ${esc(kd.max)}` : ''}${kd.date ? `, ${esc(kd.date)}` : ''}`}` : esc(kn && !kn.ok ? kn.msg : 'Refresh to look it up'))}
    ${tile('Fine dead fuel moisture', m ? m.fdfm.toFixed(1) : '-', '%', '1-hour fuels (Fosberg EMC)')}
    ${tile('Fosberg FFWI', m ? Math.round(m.ffwi) : '-', '/100', 'Wind and dryness')}
    ${tile('Probability of ignition', m ? m.pig : '-', '%', 'Exposed fine fuels, approximate')}
  </div>`);
}
let CHG = [];
function changesHTML(m) {
  CHG = [];
  let prev = null, label = '';
  if (S.idx > 0) { prev = metricsAt(S.idx - 1, { useManual: false }); label = 'the hour before'; }
  else if (S.obs.length) { const o = S.obs[S.obs.length - 1], k = kbdiNow(); prev = { ...L.hourMetrics({ T: o.T, RH: o.RH, W: o.W, G: o.G ?? o.W, K: k ? k.v : 0, DR: rain() ?? 0 }) }; label = `the last observation (${fh(o.t)})`; }
  if (m && prev) CHG = L.changes(prev, metricsAt(S.idx, { useManual: false }) || m);
  if (W().rfOverride === true) CHG.unshift({ kind: 'rfw-manual', log: true, text: `Red Flag set by hand for ${place().label}: plan actions raised one level until cleared.` });
  if (S.rfAuto && W().rfOverride == null) CHG.unshift({ kind: 'rfw', log: true, text: `NWS Red Flag Warning in effect for ${place().label}${S.rfAuto.ends ? ` until ${fmtHour(new Date(S.rfAuto.ends))}` : ''}. Plan actions raised one level for the warning period.` });
  if (!CHG.length) return sec('What changed', `<p class="hint">${m ? 'Nothing to compare yet.' : 'No weather to compare.'}</p>`);
  const inc = currentIncident();
  return sec(`What changed since ${esc(label || 'the last hour')}`, `<ul class="wfchg">${CHG.map((c, i) => `<li class="${c.up ? 'up' : ''}"><span>${esc(c.text)}</span>${c.log ? `<button class="small" data-log="${i}" title="Write this on ${inc ? 'the incident log' : 'the day-to-day log'}">Log this</button>` : ''}</li>`).join('')}</ul>
    <p class="hint">Log this writes an entry on ${inc ? `the ${inc.exercise ? 'EXERCISE ' : ''}incident log for ${esc(inc.name)}` : 'the day-to-day log (no incident is open)'}. Nothing is logged unless you click.</p>`);
}
function logChange(i) {
  const c = CHG[i]; if (!c) return;
  const inc = currentIncident(), me = currentUser();
  const at = S.hours[S.idx] && S.idx !== L.nowIndex(S.hours) ? ` (forecast for ${fmtHour(S.hours[S.idx].t)})` : '';
  store.put('log', { incidentId: inc?.id || null, kind: 'action', text: `Wildland Fire: ${c.text}${at}`, at: new Date().toISOString(), from: me || '', fromPosition: positionOf(me, inc?.id || null) || '', auto: false, key: false, esf: 4, exercise: !!inc?.exercise, source: 'wildfire' });
  toast(inc ? `Logged on ${inc.exercise ? 'EXERCISE ' : ''}${inc.name}.` : 'Logged on the day-to-day log.');
}

// forecast chart: three panels (temperature, RH, wind and gust), one axis each
function chartHTML() {
  const H = S.hours; if (H.length < 2) return '';
  return sec('Forecast, next 78 hours', `<div class="wfchart" id="chart">${chartSVG(H)}</div><div class="wfread" id="chartRead">Move over the chart to read an hour; click to show it.</div>
    <p class="hint"><i class="sw rf"></i>red flag criteria met <i class="sw near"></i>approaching (RH 30% or less and wind 15 mph or more) <i class="sw ln"></i>wind <i class="sw ln g"></i>gust</p>`);
}
const CW = 360, PH = 64, PAD = 30, TOP = 8;
function chartSVG(H) {
  const n = H.length, x = (i) => PAD + i / (n - 1) * (CW - PAD - 6);
  const panels = [
    { k: 'T', lab: '°F', series: [['T', '#ff9f1c']], lim: [Math.min(...H.map(h => h.T)) - 3, Math.max(...H.map(h => h.T)) + 3] },
    { k: 'RH', lab: 'RH %', series: [['RH', '#4cc9f0']], lim: [0, 100], line: 25 },
    { k: 'W', lab: 'mph', series: [['W', '#e6edf5'], ['GU', '#ff6b8a']], lim: [0, Math.max(25, ...H.map(h => Math.max(h.W, h.GU || 0))) + 3], line: 20 },
  ];
  let s = `<svg viewBox="0 0 ${CW} ${TOP + panels.length * (PH + 10) + 14}" role="img" aria-label="Forecast temperature, relative humidity, wind and gust by hour">`;
  const y0 = (pi) => TOP + pi * (PH + 10);
  // red flag and approaching hours (badge rule, the same everywhere)
  const total = panels.length * (PH + 10) - 10;
  H.forEach((h, i) => { const rf = L.redFlagCriteria(h.RH, h.W, h.W20); if (rf) s += `<rect x="${(x(i) - (CW - PAD) / n / 2).toFixed(1)}" y="${TOP}" width="${((CW - PAD) / n + 0.5).toFixed(1)}" height="${total}" class="${rf === 'met' ? 'b-rf' : 'b-near'}"/>`; });
  panels.forEach((p, pi) => {
    const [a, b] = p.lim, y = (v) => y0(pi) + PH - (v - a) / (b - a) * PH;
    s += `<rect x="${PAD}" y="${y0(pi)}" width="${CW - PAD - 6}" height="${PH}" class="frame"/>`;
    s += `<text x="${PAD - 4}" y="${y0(pi) + 9}" class="ax" text-anchor="end">${Math.round(b)}</text><text x="${PAD - 4}" y="${y0(pi) + PH}" class="ax" text-anchor="end">${Math.round(a)}</text><text x="${PAD + 4}" y="${y0(pi) + 10}" class="lab">${p.lab}</text>`;
    if (p.line) s += `<line x1="${PAD}" x2="${CW - 6}" y1="${y(p.line)}" y2="${y(p.line)}" class="thr"/>`;
    for (const [k, c] of p.series) {
      let d = '', pen = false;
      H.forEach((h, i) => { const v = h[k]; if (v == null || !Number.isFinite(v)) { pen = false; return; } d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)} `; pen = true; });
      if (d) s += `<path d="${d}" stroke="${c}" class="ln"${k === 'GU' ? ' stroke-dasharray="3 2"' : ''}/>`;
    }
  });
  H.forEach((h, i) => { if (h.t.getHours() === 0) s += `<line x1="${x(i)}" x2="${x(i)}" y1="${TOP}" y2="${TOP + total}" class="day"/><text x="${x(i) + 3}" y="${TOP + total + 11}" class="ax">${h.t.toLocaleDateString('en-US', { weekday: 'short' })}</text>`; });
  const ni = L.nowIndex(H);
  if (ni >= 0) s += `<line x1="${x(ni)}" x2="${x(ni)}" y1="${TOP}" y2="${TOP + total}" class="now"/>`;
  s += `<line id="selLine" x1="${x(S.idx)}" x2="${x(S.idx)}" y1="${TOP}" y2="${TOP + total}" class="sel"/><line id="hovLine" x1="0" x2="0" y1="${TOP}" y2="${TOP + total}" class="hov hidden"/>`;
  return `${s}<rect id="hit" x="${PAD}" y="${TOP}" width="${CW - PAD - 6}" height="${total}" fill="transparent"/></svg>`;
}
function drawChartHover() {
  const el = $('#chart'); if (!el) return;
  const svg = el.querySelector('svg'), H = S.hours, n = H.length;
  const idxAt = (ev) => { const b = svg.getBoundingClientRect(), cx = (ev.touches?.[0]?.clientX ?? ev.clientX) - b.left, vx = cx / b.width * CW; return Math.max(0, Math.min(n - 1, Math.round((vx - PAD) / (CW - PAD - 6) * (n - 1)))); };
  const read = (i) => { const h = H[i], rf = L.redFlagCriteria(h.RH, h.W, h.W20); $('#chartRead').textContent = `${fmtHour(h.t)}: ${Math.round(h.T)} °F, RH ${Math.round(h.RH)}%, wind ${Math.round(h.W)} mph${h.D ? ` ${h.D}` : ''}${h.GU != null ? `, gust ${h.GU} mph` : ''}${h.W20 != null ? `, 20-ft wind ${h.W20} mph` : ''}${rf === 'met' ? ', local red flag check met' : rf === 'near' ? ', approaching red flag' : ''}`; const hl = svg.querySelector('#hovLine'), xx = PAD + i / (n - 1) * (CW - PAD - 6); hl.setAttribute('x1', xx); hl.setAttribute('x2', xx); hl.classList.remove('hidden'); };
  svg.addEventListener('pointermove', (e) => read(idxAt(e)));
  svg.addEventListener('pointerleave', () => svg.querySelector('#hovLine').classList.add('hidden'));
  svg.addEventListener('click', (e) => { S.idx = idxAt(e); syncTime(); render(); });
}
function windowsHTML() {
  const H = S.hours; if (!H.length) return '';
  const by = new Map(); for (const h of H) { const k = h.t.toDateString(); if (!by.has(k)) by.set(k, []); by.get(k).push(h); }
  const fs = (s) => `${fh(s.start)}${s.end ? ` to ${fh(s.end)}` : ' onward'}`;
  const days = [...by.values()].slice(0, 3).map((hs, i) => {
    const rh20 = L.spansOf(hs, h => h.RH < 20), rh25 = L.spansOf(hs, h => h.RH <= 30), w20 = L.spansOf(hs, h => (h.W20 ?? h.W) >= 20), sh = L.shiftsOf(hs);
    const minR = Math.min(...hs.map(h => h.RH)), maxW = Math.max(...hs.map(h => h.W20 ?? h.W)), w20src = hs.some(h => h.W20 != null) ? '20-ft wind' : 'Wind';
    const rows = [['RH under 20%', rh20.length ? rh20.map(fs).join(', ') : `Does not drop below 20% (low ${Math.round(minR)}%)`]];
    if (rh25.length && !(rh20.length === rh25.length && rh25.every((s, j) => rh20[j] && +s.start === +rh20[j].start))) rows.push(['RH 30% or less', rh25.map(fs).join(', ')]);
    rows.push([`${w20src} 20 mph or more`, w20.length ? w20.map(fs).join(', ') : `Stays below 20 mph (high ${Math.round(maxW)} mph)`]);
    if (sh.length) rows.push(['Wind shift', sh.map(s => `${s.from} to ${s.to} around ${fh(s.t)}`).join('; ')]);
    return `<div class="wfwin"><b>${i === 0 && hs[0].t.toDateString() === new Date().toDateString() ? 'Today' : hs[0].t.toLocaleDateString('en-US', { weekday: 'long' })}</b>${rows.map(([k, v]) => `<p><span>${k}</span>${esc(v)}</p>`).join('')}</div>`;
  });
  return sec('Critical windows and wind shifts', days.join(''));
}
function trendHTML() {
  if (!S.hours.length) return '';
  const k = kbdiNow(), K = k ? k.v : 0, DR = rain() ?? 0, td = new Date().toDateString();
  const day = (hs, gust) => { const m = new Map(); for (const h of hs) { const key = h.t.toDateString(); const s = L.scoreCalc(h.T, h.RH, h.W, gust(h), K, DR); if (!m.has(key) || s > m.get(key).s) m.set(key, { s, t: h.t }); } return m; };
  const obs = [...day(S.obs, h => h.G ?? h.W)].filter(([key]) => key !== td).map(([, v]) => ({ ...v, obs: true }));
  const fc = [...day(S.hours, h => h.GU ?? h.W)].slice(0, 3).map(([, v]) => v);
  const t = L.trendVerdict(obs.map(d => d.s), fc.map(d => d.s));
  const all = [...obs, ...fc];
  return sec('Trend: past days to the next three', `<p class="wftrend ${t.verdict === 'DETERIORATING' ? 'bad' : t.verdict === 'IMPROVING' ? 'good' : ''}"><b>${esc(t.verdict)}</b>${t.verdict !== 'INSUFFICIENT DATA' ? ` (${t.delta > 0 ? '+' : ''}${Math.round(t.delta)})` : ''}</p>
    <div class="wfbars">${all.map(d => `<div class="${d.obs ? 'obs' : ''}" title="${d.obs ? 'Observed' : 'Forecast'} worst hour ${Math.round(d.s)}"><i style="height:${Math.max(2, d.s)}%;background:${L.bandColor(d.s)}"></i><b>${Math.round(d.s)}</b><span>${d.t.toLocaleDateString('en-US', { weekday: 'short' })}</span></div>`).join('')}</div>
    <p class="hint">Worst-hour score each day; observed days are dimmed. Gusts used where the feed has them.${S.obs.length ? '' : ' No observations loaded, so the verdict compares the forecast days only.'}</p>`);
}
function firesHTML(p) {
  if (!S.fires) { const f = S.feeds['NIFC active fires']; return sec('Active wildfires', `<p class="wfwarn">NIFC active fires not available${f ? `: ${esc(f.msg)}` : ''}. See the <a href="https://www.nifc.gov/fire-information" target="_blank" rel="noopener">NIFC fire information page</a> or the <a href="https://public.tfswildfires.com" target="_blank" rel="noopener">TFS incident viewer</a>.</p>`); }
  const scopes = [['county', `${p.county} County`], ['area', 'Area'], ['tx', 'Texas'], ['south', 'Southern Area'], ['all', 'National']];
  const list = L.firesIn(S.fires, S.scope, { county: p.county, area: areaSet(p.county) });
  return sec('Active wildfires', `<div class="wfseg small" role="group" aria-label="Scope">${scopes.map(([k, l]) => `<button data-scope="${k}" class="${S.scope === k ? 'on' : ''}">${esc(l)}</button>`).join('')}</div><div id="fireList">${L.fireListHTML(list, S.scope === 'county' ? 15 : S.scope === 'area' ? 20 : 25)}</div><p class="hint">Tap a fire to check exposure around it.</p>`);
}
function scanHTML() {
  if (!S.scan) return '';
  const rows = [...S.scan.rows].sort((a, b) => (b.s ?? -1) - (a.s ?? -1));
  return sec(`Area scan: ${esc(S.scan.center)} and 2 counties deep`, `<div class="wfscroll"><table class="wftab"><tr><th>County</th><th class="num">Score</th><th>Posture</th><th>Worst hour</th><th class="num">Min RH</th><th class="num">Max wind</th><th class="num">KBDI</th></tr>${rows.map(r => r.s == null ? `<tr><td>${esc(r.name)}</td><td colspan="6" class="miss">Forecast not available: ${esc(r.err || '')}</td></tr>` : `<tr><td>${esc(r.name)}${r.name === S.scan.center ? ' *' : ''}</td><td class="num"><span class="wfpill" style="background:${L.bandColor(r.s)}">${Math.round(r.s)}${r.kb == null ? '†' : ''}</span></td><td>${esc(`${r.p.l} ${r.p.n}`)}</td><td>${esc(`${r.t.toLocaleDateString('en-US', { weekday: 'short' })} ${fh(r.t)}`)}</td><td class="num">${Math.round(r.rhMin)}%</td><td class="num">${Math.round(r.wMax)} mph</td><td class="num">${r.kb == null ? '<span class="miss">not available</span>' : esc(r.kb)}</td></tr>`).join('')}</table></div>
    <p class="hint">Worst hour in the next 24 hours from the NWS hourly forecast; sustained wind stands in for gusts. KBDI from ${esc(S.scan.kbdiSrc)}.${rows.some(r => r.s != null && r.kb == null) ? ' † KBDI not available for that county, so its score counts KBDI as 0.' : ''} * center county.</p>`);
}
function feedsHTML() {
  const e = Object.entries(S.feeds); if (!e.length) return '';
  return sec('Feeds', `<ul class="wffeeds">${e.map(([k, v]) => `<li class="${v.ok ? 'ok' : 'bad'}"><b>${esc(k)}</b> ${v.ok ? 'loaded' : 'failed'}${v.msg ? `: ${esc(v.msg)}` : ''}</li>`).join('')}</ul>${S.at ? `<p class="hint">Checked ${esc(fh(S.at))}. Nothing is filled in for a feed that failed.</p>` : ''}`);
}
function outlooksHTML() {
  return `<section class="res-section" id="outlooks"><details class="wfout"><summary><h3>Fire weather outlooks</h3></summary>${F.OUTLOOKS.map(g => `<p class="wfk">${esc(g.group)}</p><div class="wfimgs">${g.items.map(([href, src, cap]) => `<figure><a href="${esc(src)}" target="_blank" rel="noopener"><img data-src="${esc(src)}" alt="${esc(cap)}" loading="lazy"></a><figcaption><a href="${esc(href)}" target="_blank" rel="noopener">${esc(cap)}</a><span class="miss hidden">Image did not load from the source.</span></figcaption></figure>`).join('')}</div>`).join('')}<p class="hint">Images come straight from each agency and refresh when the page reloads.</p></details></section>`;
}
$('#results').addEventListener('toggle', (e) => {
  if (!e.target.matches?.('details.wfout') || !e.target.open) return;
  e.target.querySelectorAll('img[data-src]').forEach(img => { img.onerror = () => { img.closest('figure').querySelector('.miss').classList.remove('hidden'); img.remove(); }; img.src = img.dataset.src; img.removeAttribute('data-src'); });
}, true);
$('#season').addEventListener('click', (e) => { if (e.target.id !== 'lnkOutlooks') return; e.preventDefault(); setCols({ right: true }); const d = $('#outlooks details'); if (d) { d.open = true; d.scrollIntoView({ block: 'start' }); } });
$('#results').addEventListener('click', (e) => {
  const lg = e.target.closest('[data-log]'); if (lg) return logChange(+lg.dataset.log);
  const sc = e.target.closest('[data-scope]'); if (sc) { S.scope = sc.dataset.scope; render(); return; }
  const tr = e.target.closest('[data-fire]'); if (tr) { const f = (S.fires || []).find(x => x.id === tr.dataset.fire); if (f) fireArea(f); return; }
  if (e.target.closest('[data-clear-area]')) setArea(null);
});

// ── exposure ───────────────────────────────────────────────────────────
function renderExposure() {
  const el = $('#expo'); if (!el) return;
  const A = S.area;
  if (!A) { el.innerHTML = sec('Exposure', `<p class="hint">Draw a circle or an area on the map, or tap an active fire, to list critical facilities inside it and within 1, 3 and 5 miles, and count structures inside. ${esc(L.NO_SPREAD_NOTE)}</p>`); return; }
  const crit = W().critOnly !== false;
  let x;
  try { x = L.exposure(A.geom, { facilities: loadFacilities(), criticalOnly: crit, structures: S.structs.idx }); }
  catch (e) { el.innerHTML = sec('Exposure', `<p class="hint">${esc(e.message)}</p>`); return; }
  const names = ['Inside', 'Within 1 mi', '1 to 3 mi', '3 to 5 mi'];
  const fac = x.bands.map((b, i) => `<div class="wfband"><b>${names[i]} <span>${b.items.length}</span></b>${b.items.length ? `<ul>${b.items.map(it => `<li>${esc(catOf(it.f.cat).icon)} ${esc(it.f.name || 'Unnamed')} <span>${esc(catOf(it.f.cat).label)}${it.mi > 0 ? `, ${it.mi.toFixed(1)} mi` : ''}${it.f.lifeline ? '' : ''}</span></li>`).join('')}</ul>` : ''}</div>`).join('');
  const st = x.structures;
  const stHTML = !S.structs.idx ? '<p class="hint">No structure inventory on this device. Load one on <a href="structures.html">Structure Inventory</a> to count structures here.</p>'
    : `<p><b>${N0(st.count)}</b> structure${st.count === 1 ? '' : 's'} inside, improvement value <b>${money(st.value)}</b>.</p>${st.count ? `<ul class="wfuses">${USES.filter(u => st.byUse[u.id]).map(u => `<li><i style="background:${u.color}"></i>${esc(u.label)} <b>${N0(st.byUse[u.id])}</b></li>`).join('')}</ul>` : ''}<p class="hint">From the structure inventory${S.structs.meta?.loadedAt ? ` loaded ${esc(new Date(S.structs.meta.loadedAt).toLocaleDateString('en-US'))}` : ''}. Inside the area only.</p>`;
  el.innerHTML = sec(`Exposure: ${esc(A.label)}`, `<p class="wfnote">${esc(L.NO_SPREAD_NOTE)}</p>
    <h4>${crit ? 'Critical facilities' : 'Facilities'} from the register</h4>${loadFacilities().length ? fac : '<p class="hint">The facilities register on this device is empty. Add facilities on <a href="facilities.html">Facilities</a>.</p>'}
    <h4>Structures</h4>${stHTML}
    <div class="row btns"><button class="small" data-clear-area>Clear the area</button></div>`);
}
function setArea(a) {
  if (a) { const g = L.areaGeometry(a.geom); if (!g) { toast('That area has no polygon.', true); return; } a = { ...a, geom: g }; }
  S.area = a;
  $('#btnClearArea').classList.toggle('hidden', !a);
  drawArea(); renderExposure();
  if (a) { if (innerWidth <= NARROW) setCols({ right: true }); else setCols({ right: true }); setTimeout(() => $('#expo')?.scrollIntoView({ block: 'start' }), 50); }
}
function fireArea(f) {
  if (f.lat == null) return toast('That fire has no location in the feed.', true);
  const r = +W().radius || 1;
  setArea({ kind: 'circle', center: [f.lon, f.lat], radius: r, geom: L.circlePoly(f.lat, f.lon, r), label: `${f.name}, ${r} mi around the reported point`, fire: f });
  map.flyTo({ center: [f.lon, f.lat], zoom: 10 });
}

// ── map ────────────────────────────────────────────────────────────────
// ── hookup for other modules (fire spread) ─────────────────────────────
/**
 * Weather for the hour picked on the time slider, with Setup's typed values applied.
 * windMph20ft is the NWS twentyFootWindSpeed when the gridpoint has it, else the 10 m (33 ft)
 * wind divided by 1.15; wind20ftSource says which.
 * windFromDeg is the direction the wind blows from (0 = north). Missing values are null.
 * Returns null when there is no forecast loaded and nothing typed.
 */
function getWeather() {
  const h = S.hours[S.idx], m = manual();
  const T = m.T ?? h?.T, RH = m.RH ?? h?.RH, W10 = m.W ?? h?.W, G = m.G ?? h?.GU;
  if (![T, RH, W10].some(Number.isFinite)) return null;
  const n = (v) => Number.isFinite(v) ? v : null;
  return {
    windMph20ft: m.W == null && Number.isFinite(h?.W20) ? h.W20 : Number.isFinite(W10) ? Math.round(W10 * L.WIND_10M_TO_20FT * 10) / 10 : null,
    wind20ftSource: m.W == null && Number.isFinite(h?.W20) ? 'NWS 20-ft forecast' : Number.isFinite(W10) ? (m.W != null ? 'typed wind / 1.15' : 'NWS 10 m wind / 1.15') : null,
    windMph10m: n(W10), gustMph: n(G), windFromDeg: L.windFromDeg(h?.D),
    tempF: n(T), rh: n(RH), time: h ? new Date(h.t).toISOString() : null,
    typed: ['T', 'RH', 'W', 'G'].filter(k => m[k] != null),
  };
}
/** Use any GeoJSON polygon (Polygon, MultiPolygon, Feature, FeatureCollection) as the exposure area. */
function useArea(geojson, label = 'Area') {
  const g = L.areaGeometry(geojson); if (!g) return false;
  setArea({ kind: 'geojson', geom: g, label: String(label) }); return true;
}
/** The point a spread model should start from: the picked fire, else the area's center point, else the place. */
function getOrigin() {
  const A = S.area;
  if (A?.fire && A.fire.lat != null) return { lat: A.fire.lat, lon: A.fire.lon, label: A.fire.name };
  if (A?.center) return { lat: A.center[1], lon: A.center[0], label: A.label };
  const p = place(); return p && Number.isFinite(p.lat) ? { lat: p.lat, lon: p.lon, label: p.label } : null;
}
window.wildfire = { getWeather, getOrigin, useArea, exposure: (geojson) => L.exposure(geojson, { facilities: loadFacilities(), criticalOnly: W().critOnly !== false, structures: S.structs.idx }), spreadPanel: () => $('#spreadPanel'), get map() { return map; }, L };

const map = new maplibregl.Map({ container: 'map', style: buildStyle('dark'), center: [-97.5, 31.2], zoom: 5.4, attributionControl: { compact: true } });
map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
map.addControl(new maplibregl.ScaleControl({ unit: 'imperial' }), 'bottom-right');
let mapReady = false;
// Texas A&M Forest Service county burn bans, with this agency's own order over its county.
const BBG = burnBanGroup({ section: '', getLocal: () => ({ myCounty: BB.county(), local: BB.activeBan() }), onData: () => legend() });
const src = (id, data) => { if (mapReady) map.getSource(id)?.setData(data); };
map.on('load', () => {
  for (const s of ['scan', 'alerts', 'bands', 'area', 'draft', 'structs', 'facs', 'fires', 'center']) map.addSource(s, { type: 'geojson', data: EMPTY });
  map.addLayer({ id: 'alerts', type: 'fill', source: 'alerts', paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.18 } });
  map.addLayer({ id: 'alerts-l', type: 'line', source: 'alerts', paint: { 'line-color': ['get', 'color'], 'line-width': 1.5 } });
  map.addLayer({ id: 'scan', type: 'fill', source: 'scan', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.32 } });
  map.addLayer({ id: 'scan-l', type: 'line', source: 'scan', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'line-color': '#0d131c', 'line-width': 1 } });
  map.addLayer({ id: 'scan-p', type: 'circle', source: 'scan', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 12, 'circle-color': ['get', 'color'], 'circle-opacity': 0.75, 'circle-stroke-color': '#0d131c', 'circle-stroke-width': 1 } });
  map.addLayer({ id: 'bands', type: 'line', source: 'bands', paint: { 'line-color': '#ffd166', 'line-width': 1.2, 'line-dasharray': [3, 2], 'line-opacity': 0.8 } });
  map.addLayer({ id: 'area', type: 'fill', source: 'area', paint: { 'fill-color': '#ff3b5c', 'fill-opacity': 0.15 } });
  map.addLayer({ id: 'area-l', type: 'line', source: 'area', paint: { 'line-color': '#ff3b5c', 'line-width': 2 } });
  map.addLayer({ id: 'draft', type: 'line', source: 'draft', paint: { 'line-color': '#fff', 'line-width': 2, 'line-dasharray': [2, 1] } });
  map.addLayer({ id: 'draft-p', type: 'circle', source: 'draft', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 4, 'circle-color': '#fff' } });
  map.addLayer({ id: 'structs', type: 'circle', source: 'structs', minzoom: 12, paint: { 'circle-radius': 2.5, 'circle-color': ['get', 'color'], 'circle-opacity': 0.8 } });
  map.addLayer({ id: 'facs', type: 'circle', source: 'facs', paint: { 'circle-radius': ['case', ['get', 'critical'], 7, 5], 'circle-color': ['get', 'color'], 'circle-stroke-color': ['case', ['get', 'critical'], '#ffffff', '#0d131c'], 'circle-stroke-width': ['case', ['get', 'critical'], 2, 1] } });
  map.addLayer({ id: 'fires', type: 'circle', source: 'fires', paint: { 'circle-radius': ['interpolate', ['linear'], ['get', 'acres'], 0, 5, 100, 7, 1000, 10, 10000, 14, 100000, 20], 'circle-color': '#ff5a1f', 'circle-opacity': 0.9, 'circle-stroke-color': '#ffd166', 'circle-stroke-width': 1.5 } });
  map.addLayer({ id: 'center', type: 'circle', source: 'center', paint: { 'circle-radius': 6, 'circle-color': '#4cc9f0', 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } });
  addBurnBans(map, { before: 'scan' });
  layerPanel(map, { key: 'wildfire', groups: [BBG] });
  mapReady = true;
  const p0 = place(); map.jumpTo({ center: [p0.lon, p0.lat], zoom: p0.point ? 10 : 8.5 });
  drawAll();
});
function drawAll() { drawScan(); drawAlerts(); drawArea(); drawStructures(); drawFacilities(); drawFires(); drawCenter(); legend(); }
function flyTo(p) { if (mapReady) map.flyTo({ center: [p.lon, p.lat], zoom: p.point ? 10 : 8.5, duration: 600 }); }
function drawCenter() { const p = place(); src('center', FC([{ type: 'Feature', geometry: { type: 'Point', coordinates: [p.lon, p.lat] }, properties: {} }])); }
function drawFires() { src('fires', FC((S.fires || []).filter(f => f.lat != null).map(f => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [f.lon, f.lat] }, properties: { id: f.id, acres: f.acres } })))); legend(); }
function drawAlerts() { src('alerts', FC((S.txAlerts || []).filter(a => a.geometry).map(a => ({ type: 'Feature', geometry: a.geometry, properties: { color: /red flag/i.test(a.event) ? '#ff3b5c' : '#ff9f1c', event: a.event, headline: a.headline } })))); }
function drawFacilities() { const crit = W().critOnly !== false; src('facs', FC(loadFacilities().filter(f => (!crit || f.critical) && Number.isFinite(+f.lat) && Number.isFinite(+f.lon) && !catOf(f.cat).sensitive).map(f => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [+f.lon, +f.lat] }, properties: { id: f.id, color: catOf(f.cat).color, critical: !!f.critical } })))); }
function drawStructures() {
  const on = W().showStruct !== false && S.structs.rows.length, colors = Object.fromEntries(USES.map(u => [u.id, u.color]));
  src('structs', on ? FC(S.structs.rows.map(s => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [s.lon, s.lat] }, properties: { color: colors[s.use] || '#9fb0c3' } }))) : EMPTY);
  $('#structNote').textContent = S.structs.rows.length ? `${N0(S.structs.rows.length)} structures loaded on this device (shown when zoomed in).` : 'No structure inventory on this device.';
}
function drawArea() {
  const A = S.area;
  src('area', A ? FC([{ type: 'Feature', geometry: A.geom, properties: {} }]) : EMPTY);
  if (!A) { src('bands', EMPTY); return; }
  const rings = [1, 3, 5].map(mi => { try { return { type: 'Feature', geometry: bufferGeom(A.geom, mi, { cells: 120 }), properties: { mi } }; } catch { return null; } }).filter(f => f?.geometry);
  src('bands', FC(rings));
}
function drawScan() {
  if (!S.scan) { src('scan', EMPTY); legend(); return; }
  src('scan', FC(S.scan.rows.map(r => {
    const color = r.s != null ? L.bandColor(r.s) : r.kb != null ? kbdiBand(r.kb).color : '#5c6b80';
    const g = r.geom || { type: 'Point', coordinates: [r.lon, r.lat] };
    return { type: 'Feature', geometry: g, properties: { name: r.name, color } };
  })));
  legend();
}
function legend() {
  const parts = [];
  if (S.scan) parts.push(`<b>Area scan score</b>${[[0, 'Under 30'], [30, '30 to 49'], [50, '50 to 69'], [70, '70 and up']].map(([v, l]) => `<span><i style="background:${L.bandColor(v)}"></i>${l}</span>`).join('')}`);
  if (S.fires?.length) parts.push('<span><i class="dot" style="background:#ff5a1f"></i>Active wildfire (NIFC)</span>');
  parts.push('<span><i class="dot ring"></i>Critical facility</span>');
  if (BBG.state.counts?.banned && mapReady && map.getLayer('bban') && map.getLayoutProperty('bban', 'visibility') !== 'none') parts.push(`<span><i style="background:${BAN_COLOR}"></i>Burn Ban in Effect (${BBG.state.counts.banned} counties)</span>`);
  $('#legend').innerHTML = parts.join('');
}
map.on('click', (e) => {
  const ll = [+e.lngLat.lng.toFixed(5), +e.lngLat.lat.toFixed(5)];
  if (S.picking) { S.picking = false; $('#btnPickPoint').classList.remove('on'); saveW({ mode: 'point', lat: ll[1], lon: ll[0] }); syncSetup(); clearResults(); drawCenter(); refresh(); return; }
  if (S.draw === 'circle') { const r = +W().radius || 1; setDraw(null); setArea({ kind: 'circle', center: ll, radius: r, geom: L.circlePoly(ll[1], ll[0], r), label: `Circle, ${r} mi` }); return; }
  if (S.draw === 'poly') { S.poly.push(ll); drawDraft(); return; }
  const fire = mapReady && map.queryRenderedFeatures(e.point, { layers: ['fires'] })[0];
  if (fire) { const f = (S.fires || []).find(x => x.id === fire.properties.id); if (f) firePopup(f); return; }
  const fac = mapReady && map.queryRenderedFeatures(e.point, { layers: ['facs'] })[0];
  if (fac) { const f = loadFacilities().find(x => x.id === fac.properties.id); if (f) new maplibregl.Popup({ maxWidth: '260px' }).setLngLat([+f.lon, +f.lat]).setHTML(`<b>${esc(f.name)}</b><br>${esc(catOf(f.cat).label)}${f.critical ? ', critical' : ''}`).addTo(map); return; }
  const al = mapReady && map.queryRenderedFeatures(e.point, { layers: ['alerts'] })[0];
  if (al) { new maplibregl.Popup({ maxWidth: '280px' }).setLngLat(e.lngLat).setHTML(`<b>${esc(al.properties.event)}</b><br>${esc(al.properties.headline)}`).addTo(map); return; }
  const bb = mapReady && map.getLayer('bban') && map.getLayoutProperty('bban', 'visibility') !== 'none' && map.queryRenderedFeatures(e.point, { layers: ['bban'] })[0];
  if (bb) new maplibregl.Popup({ maxWidth: '300px' }).setLngLat(e.lngLat).setHTML(banPopup(bb.properties, { fetchedAt: BBG.state.fetchedAt })).addTo(map);
});
map.on('dblclick', (e) => { if (S.draw === 'poly') { e.preventDefault(); finishPoly(); } });
for (const l of ['fires', 'facs']) { map.on('mouseenter', l, () => { map.getCanvas().style.cursor = 'pointer'; }); map.on('mouseleave', l, () => { map.getCanvas().style.cursor = ''; }); }
function firePopup(f) {
  const pop = new maplibregl.Popup({ maxWidth: '280px' }).setLngLat([f.lon, f.lat]).setHTML(`<b>${esc(f.name)}</b><br>${esc(f.county ? `${f.county}, ` : '')}${esc(f.state.replace('US-', ''))} · ${f.acres ? `${esc(f.acres.toLocaleString('en-US'))} acres` : 'size not reported'}${f.pct != null && f.pct !== '' ? ` · ${esc(f.pct)}% contained` : ''}<br><button class="small" data-pop-exp>Check exposure</button>`).addTo(map);
  pop.getElement().querySelector('[data-pop-exp]').addEventListener('click', () => { pop.remove(); fireArea(f); });
}
function setDraw(mode) {
  S.draw = S.draw === mode ? null : mode; S.poly = [];
  $('#btnCircle').classList.toggle('on', S.draw === 'circle'); $('#btnPoly').classList.toggle('on', S.draw === 'poly'); $('#btnFinish').classList.toggle('hidden', S.draw !== 'poly');
  if (S.draw) map.doubleClickZoom.disable(); else map.doubleClickZoom.enable();
  map.getCanvas().style.cursor = S.draw ? 'crosshair' : '';
  drawDraft();
  if (S.draw) toast(S.draw === 'circle' ? 'Click the center of the circle.' : 'Click each corner, then Finish (or double-click).');
}
function drawDraft() { const P = S.poly; src('draft', FC([...(P.length > 1 ? [{ type: 'Feature', geometry: { type: 'LineString', coordinates: P }, properties: {} }] : []), ...P.map(c => ({ type: 'Feature', geometry: { type: 'Point', coordinates: c }, properties: {} }))])); }
function finishPoly() {
  const P = S.poly.filter((c, i, a) => !i || c[0] !== a[i - 1][0] || c[1] !== a[i - 1][1]);
  if (P.length < 3) return toast('Click at least three corners first.', true);
  setDraw(null); setArea({ kind: 'poly', geom: { type: 'Polygon', coordinates: [[...P, P[0]]] }, label: 'Drawn area' });
}
$('#btnCircle').addEventListener('click', () => setDraw('circle'));
$('#btnPoly').addEventListener('click', () => setDraw('poly'));
$('#btnFinish').addEventListener('click', finishPoly);
$('#btnClearArea').addEventListener('click', () => setArea(null));

// ── area scan ──────────────────────────────────────────────────────────
async function scan() {
  const p = place(), btn = $('#btnScan'), msg = $('#scanMsg');
  const names = [p.county, ...areaSet(p.county)];
  btn.disabled = true; msg.textContent = 'Looking up county KBDI...';
  let kbdiSrc = 'TFS KBDI map service';
  if (!S.kbdiMap) { try { S.kbdiMap = await F.kbdiAll(); feed('TFS KBDI (all counties)', true, `${S.kbdiMap.size} counties`); } catch (e) { S.kbdiMap = null; kbdiSrc = 'no source (the TFS KBDI map service failed)'; feed('TFS KBDI (all counties)', false, e.message); } }
  const rows = []; let done = 0;
  const DR = rain() ?? 0;
  await F.pool(names, 5, async (name) => {
    const c = countyOf(name), k = S.kbdiMap?.get(name.toUpperCase()) || null;
    // A county with no KBDI says so; it never borrows the center county's value.
    const kb = k ? k.mean : (name === p.county && S.kbdi ? S.kbdi.mean : null);
    try {
      const hs = await F.scanCounty(c);
      let best = null, rhMin = 100, wMax = 0;
      for (const h of hs) { rhMin = Math.min(rhMin, h.RH); wMax = Math.max(wMax, h.W); const s = L.scoreCalc(h.T, h.RH, h.W, h.W, kb ?? 0, DR); if (!best || s > best.s) best = { s, t: h.t }; }
      rows.push({ name, lat: c.lat, lon: c.lon, geom: k?.geometry || null, kb, s: best.s, t: best.t, p: L.postureOf(best.s, false), rhMin, wMax });
    } catch (e) { rows.push({ name, lat: c.lat, lon: c.lon, geom: k?.geometry || null, kb, s: null, err: e.message }); }
    msg.textContent = `Scanning ${++done} of ${names.length}...`;
  });
  S.scan = { center: p.county, rows, kbdiSrc };
  const miss = rows.filter(r => r.s == null).length;
  msg.textContent = `${names.length} counties scanned${miss ? `; ${miss} without a forecast` : ''}.`;
  btn.disabled = false; drawScan(); render();
  if (mapReady) { const b = new maplibregl.LngLatBounds(); rows.forEach(r => b.extend([r.lon, r.lat])); map.fitBounds(b, { padding: 40, duration: 500 }); }
}

// ── start an incident (the Office home's path: activation.createIncident) ──
$('#btnIncident').addEventListener('click', () => {
  const p = place();
  $('#ni_name').value = S.area?.fire ? `${S.area.fire.name} Fire` : `${p.county} County wildfire`;
  $('#ni_loc').value = S.area?.fire ? `${S.area.fire.county ? `${S.area.fire.county} County` : p.label}` : p.label;
  $('#ni_ex').checked = false;
  $('#incModal').classList.remove('hidden'); $('#ni_name').focus();
});
$('#ni_cancel').addEventListener('click', () => $('#incModal').classList.add('hidden'));
$('#ni_go').addEventListener('click', () => {
  const inc = createIncident({ name: $('#ni_name').value, type: 'Wildland fire', location: $('#ni_loc').value, exercise: $('#ni_ex').checked, by: currentUser() });
  location.href = `incident.html?incident=${encodeURIComponent(inc.id)}`;
});

// ── start ──────────────────────────────────────────────────────────────
syncSetup(); syncTime(); layoutForWidth(); render();
onFacilities(() => { drawFacilities(); renderExposure(); });
try { autoSync(); } catch { /* offline */ }
store.on('settings', () => { if (!document.activeElement?.closest?.('#inputPanel')) syncSetup(); });
loadStructures().then(({ rows, meta }) => { S.structs = { rows, meta, idx: rows.length ? makeIndex(rows) : null }; drawStructures(); renderExposure(); });
runMigration().finally(() => refresh());

// Fire spread (Rothermel surface spread, BehavePlus method). The panel draws its ellipse on
// the map; "Count exposure in this ellipse" hands it to the same exposure check as a drawn area.
import('./firespreadui.js').then(({ mountSpread }) => {
  const box = $('#spreadPanel');
  box.innerHTML = '<h3 class="wfsph">Fire spread</h3><div id="spreadMount"></div><button id="btnSpreadArea" class="wfspbtn" disabled>Count exposure in this ellipse</button>';
  box.hidden = false;
  let last = null;
  const btn = $('#btnSpreadArea');
  const h = mountSpread($('#spreadMount'), { map, getOrigin, getWeather, onChange: ({ geojson }) => { last = geojson; btn.disabled = !geojson?.features?.length; } });
  btn.addEventListener('click', () => { const f = (last || h.getGeoJSON())?.features?.[0]; if (f) useArea(f, `Spread estimate, ${Math.round(f.properties.minutes)} min`); });
}).catch((e) => { console.warn('Fire spread did not load', e); });
