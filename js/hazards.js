// Hazard Awareness: every annex hazard for one area on one board, with the
// map behind it and a briefing for the EOC. Data from js/hazfeeds.js.
/* global maplibregl */
import * as store from './store.js';
import { esc } from './store.js';
import { mountShell } from './shell.js';
import { currentUser, positionOf } from './messaging.js';
import { buildStyle } from './mapview.js';
import * as H from './hazfeeds.js';
import { HAZ, hz, ACTIONS, fetchInto, assessAll } from './hazwatch.js';
import { currentSpec, resolve, myChoice, setMyChoice, areaLine } from './watcharea.js';
import { mountAreaPicker } from './areapick.js';
import { addBoundaries, BOUNDARY_GROUPS, layerPanel } from './maplayers.js';
import * as AW from './alertwatch.js';

mountShell({ module: 'hazards' });
const $ = (s, r = document) => r.querySelector(s);
const EMPTY = { type: 'FeatureCollection', features: [] };
const S = { area: null, info: null, D: {}, A: {}, src: {}, sel: store.settings().hzSel || 'severe', otlk: { day: 1, kind: 'cat' }, radar: true, loop: false, frame: 0, busy: false, seen: null, choose: false, place: false, lsrHours: 24 };
function toast(msg, err, ms = 5000) { const t = $('#toast'); t.innerHTML = msg; t.classList.toggle('err', !!err); t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), ms); }
const fmt = (s) => s ? new Date(s).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', ...(S.info?.tz ? { timeZone: S.info.tz } : {}) }) : '';
const ago = (s) => { const m = Math.round((Date.now() - Date.parse(s)) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`; };

// ── area ────────────────────────────────────────────────────────────────
// The watch area: a city, county or state (anything touching any part of it),
// or this device's location. Agency default in Settings; each person can choose.
async function loadArea(full = true) {
  S.spec = currentSpec();
  if (!S.spec) { S.area = null; renderAll(); return; }
  S.areaErr = '';
  try { S.area = await resolve(S.spec); } catch (err) { S.area = null; S.areaErr = err.message; }
  renderAll();
  if (S.area) refresh(full);
}
function pick(choice) { setMyChoice(choice); S.choose = false; S.seen = null; S.info = null; loadArea(true); }
function renderArea() {
  const a = S.area;
  if (!a || S.choose) {
    $('#area').innerHTML = `<h2 class="hzh">Your area</h2><p class="hint">${S.areaErr ? `<span class="warnl">${esc(S.areaErr)}</span> ` : ''}${S.spec ? 'Change the area this board watches on this device.' : 'Pick the area to watch. The agency default is set in <a href="settings.html#agency">Settings</a>.'}</p><div id="apk"></div>`;
    mountAreaPicker($('#apk'), { value: myChoice(), onPick: pick, onCancel: a ? () => { S.choose = false; renderArea(); } : null,
      onMapClick: (r, done) => { S.place = done || r; map.getCanvas().style.cursor = 'crosshair'; $('#placing').classList.remove('hidden'); } });
    return;
  }
  $('#area').innerHTML = `<div class="hzarow"><div><div class="hzalbl">Your area${myChoice() === 'agency' ? ' (agency default)' : ''}</div><b>${esc(a.label)}</b>${S.info?.cwa && !a.sites ? `<span class="faint"> · NWS ${esc(S.info.cwa)}</span>` : ''}<div class="faint hzaline">${esc(areaLine(a))}</div></div>
    <button class="small ghost" id="a_chg">Change</button></div>`;
}
$('#area').addEventListener('click', (e) => { if (e.target.id === 'a_chg') { S.choose = true; renderArea(); } });

// ── data ────────────────────────────────────────────────────────────────
async function refresh(full = false) {
  if (!S.area || S.busy) { renderAll(); return; }
  S.busy = true;
  if (!S.info || full) { try { const f = S.area.sites?.[0] || S.area; S.info = await H.pointInfo(f.lat, f.lon); S.src.info = { ok: true, at: new Date().toISOString() }; } catch (err) { S.src.info = { ok: false, at: new Date().toISOString(), err: err.message }; } }
  await fetchInto(S.D, S.src, S.area, { lsrHours: S.lsrHours, force: full });
  S.busy = false;
  if (!S.D.fetched.length) { renderUpd(); return; }   // nothing was due
  S.updated = new Date().toISOString();
  if (S.D.fetched.includes('alertsState')) notifyNew();
  assess(); renderAll(); drawMap(full);
}
function assess() {
  if (!S.area) return;
  S.A = assessAll(S.D, S.area, S.info?.tz);
  // The hub's card shows these levels between visits.
  if (S.updated) store.saveSettings({ hzLast: { at: S.updated, area: S.area.label, items: HAZ.map(h => ({ id: h.id, label: h.label, level: S.A[h.id].level, term: S.A[h.id].term || '', color: S.A[h.id].color || '', summary: S.A[h.id].summary || '' })) } });
}
/** Sound and show a new or upgraded watch or warning for the area since the last look. */
function notifyNew() {
  const key = S.area.label;
  if (S.seenFor !== key) { S.seen = AW.loadSeen(key); S.seenFor = key; }
  const { fresh, seen } = AW.newAlerts(S.seen, S.D.alertsHere || []);
  S.seen = seen; AW.saveSeen(key, seen);
  AW.raise(fresh, { area: S.area.label, tz: S.info?.tz, onOpen: (a) => { const ids = H.alertHazards(a); (document.querySelector(`.hzrow[data-h="${ids[0]}"]`) || document.querySelector(`.hzrow[data-h="severe"]`))?.click(); } });
}

// ── panel ───────────────────────────────────────────────────────────────
function renderAll() { renderArea(); renderUpd(); render(); renderSources(); }
const freshTag = () => { const f = AW.freshness(S.src); return `<div class="nwsfresh${f.stale ? ' stale' : ''}" role="status">${esc(f.text)}</div>`; };
function renderUpd() {
  $('#upd').innerHTML = S.area ? `<span>${S.busy && !S.updated ? 'Updating…' : S.updated ? `Updated ${esc(ago(S.updated))}` : ''}</span><button class="small ghost" id="u_ref"${S.busy ? ' disabled' : ''}>Refresh</button><button class="small" id="u_brief">Briefing</button>${AW.alarmControls()}${freshTag()}` : '';
}
$('#upd').addEventListener('click', (e) => {
  if (e.target.id === 'u_ref') refresh(); else if (e.target.id === 'u_brief') openBrief();
  else AW.alarmControlClick(e, renderUpd);
});
/** The badge: the source's own words (SPC category, NWS product, flood category, USGS level). */
function lv(a) { return `<span class="hzlv" style="--c:${a.color || (H.LEVELS[a.level] || H.LEVELS[0]).color}">${esc(a.term || 'None')}</span>`; }
function render() {
  if (!S.area) { $('#board').innerHTML = ''; $('#detail').innerHTML = ''; return; }
  // Only what is happening shows; the quiet hazards fold into one line that opens to the rest.
  const row = (h) => { const a = S.A[h.id], also = fold[h.id] || []; const name = also.length ? [h.label, ...also.map(x => x.label.toLowerCase())].join(', ').replace(/, ([^,]*)$/, ' and $1') : h.label;
    return `<button class="hzrow${h.id === S.sel || also.some(x => x.id === S.sel) ? ' on' : ''}" data-h="${h.id}" style="--c:${H.LEVELS[a.level].color}"><span class="hzi" aria-hidden="true">${h.icon}</span><span class="hzn"><b>${esc(name)}</b><span>${esc(a.summary || '')}</span></span>${a.level > 0 ? lv(a) : ''}</button>`; };
  const have = HAZ.filter(h => S.A[h.id]), quiet = have.filter(h => !(S.A[h.id].level > 0));
  // One product driving several SPC severe hazards (a Tornado Watch for storms, wind and hail) is one row; the outlook tabs in its detail still show each.
  const SVR = ['severe', 'tornado', 'tstmwind', 'hail'], fold = {}, act = [];
  for (const h of have.filter(h => S.A[h.id].level > 0)) {
    const k = SVR.includes(h.id) ? act.find(x => SVR.includes(x.id) && S.A[x.id].term === S.A[h.id].term) : null;
    if (k) (fold[k.id] ||= []).push(h); else act.push(h);
  }
  act.sort((a, b) => S.A[b.id].level - S.A[a.id].level);
  // Open on the most pressing hazard unless the person picked a quiet one on purpose this visit.
  if (act.length && !act.some(h => h.id === S.sel || (fold[h.id] || []).some(x => x.id === S.sel)) && !S.pickedQuiet) { S.sel = act[0].id; otlkFor(); applyPreset(); }
  if (!act.length && !S.pickedQuiet) S.sel = null;
  const open = S.quietOpen || quiet.some(h => h.id === S.sel);
  $('#board').innerHTML = (act.length ? act.map(row).join('') : `<p class="hzallq">Nothing reported for ${esc(S.area.label)}: no watches, warnings, outlook risk areas or other hazards right now.</p>`)
    + (quiet.length ? `<details class="hzquiet"${open ? ' open' : ''}><summary>Nothing reported (${quiet.length}): ${esc(quiet.map(h => h.label.toLowerCase()).join(', '))}</summary>${quiet.map(row).join('')}</details>` : '');
  renderDetail();
}
const FAR = { quake: 400, volcano: 900, tropical: 700, tsunami: 900 };
$('#board').addEventListener('toggle', (e) => { if (e.target.classList?.contains('hzquiet')) S.quietOpen = e.target.open; }, true);
$('#board').addEventListener('click', (e) => { const b = e.target.closest('[data-h]'); if (!b) return; const was = FAR[S.sel]; S.sel = b.dataset.h; S.pickedQuiet = !(S.A[S.sel]?.level > 0); store.saveSettings({ hzSel: S.sel }); otlkFor(); render(); applyPreset(); drawMap(was !== FAR[S.sel]); });
/** Each SPC hazard opens on its own outlook: categorical for severe thunderstorms, the probability for the rest. */
function otlkFor() { const k = hz(S.sel).otlk; if (k) S.otlk = { day: S.otlk.day === 3 && k !== 'cat' ? 1 : S.otlk.day, kind: k }; }
otlkFor();
function renderDetail() {
  if (!S.sel) { $('#detail').innerHTML = '<p class="hint">Open any hazard under "Nothing reported" to see its detail and map.</p>'; return; }
  const h = hz(S.sel), a = S.A[h.id]; if (!a) { $('#detail').innerHTML = ''; return; }
  const steps = ACTIONS[h.id] ? Object.entries(ACTIONS[h.id]).filter(([k]) => +k <= a.level) : [];
  const acts = steps.length ? steps[steps.length - 1][1] : [], earlier = steps.slice(0, -1).flatMap(([, xs]) => xs);
  let x = `<h2 class="hzh">${h.icon} ${esc(h.label)} ${lv(a)}</h2>`;
  if (a.alerts.length) x += `<div class="hzalerts">${a.alerts.map(({ alert: al }) => alertCard(al)).join('')}</div>`;
  if (h.otlk) x += severeExtra(S.A.severe || a);
  if (a.lines.length) x += `<ul class="hzlines">${a.lines.map(l => `<li>${esc(l)}</li>`).join('')}</ul>`;
  if (!a.alerts.length && !a.lines.length) x += `<p class="hint">${esc(a.summary)}.</p>`;
  if (acts.length) x += `<details class="hzacts" open><summary>Suggested EOC actions</summary><ul>${acts.map(t => `<li>${esc(t)}</li>`).join('')}</ul>${earlier.length ? `<details class="hzearl"><summary>And from the lower levels (${earlier.length})</summary><ul>${earlier.map(t => `<li>${esc(t)}</li>`).join('')}</ul></details>` : ''}<p class="hint">A starting point. Your hazard annex and the EOC Director decide.</p></details>`;
  if (h.links) x += `<p class="hzlinks">${h.links.map(([t, u]) => `<a href="${u}"${u.startsWith('http') ? ' target="_blank" rel="noopener"' : ''}>${esc(t)}</a>`).join(' · ')}</p>`;
  $('#detail').innerHTML = x;
}
function alertCard(al) {
  const tags = H.alertTags(al);
  return `<details class="hzal" style="--c:${al.color}"><summary><b>${esc(H.alertTerm(al))}</b><span class="faint">until ${esc(fmt(al.expires))}</span>${tags.length ? `<span class="hztags">${esc(tags.join(' · '))}</span>` : ''}</summary>
    ${al.headline ? `<p><b>${esc(al.headline)}</b></p>` : ''}<pre class="hztext">${esc(al.description)}</pre>${al.instruction ? `<p class="hzins">${esc(al.instruction)}</p>` : ''}<p class="faint">${esc(al.sender || '')} · ${esc(al.areaDesc || '')}</p>
    <div class="btns"><button class="small" data-log="${esc(al.id)}">Log on an incident</button></div></details>`;
}
function severeExtra(a) {
  const day = (n, o) => `<button class="hzday${S.otlk.day === n ? ' on' : ''}" data-day="${n}" style="--c:${o?.cat ? H.SPC_CAT[o.cat].fill : '#3a4a5e'}"><span>Day ${n}</span><b>${o?.cat ? esc(o.cat === 'TSTM' ? 'General Thunderstorms' : `${H.SPC_CAT[o.cat].label} (${H.SPC_CAT[o.cat].n} of 5)`) : 'No risk area'}</b></button>`;
  const kinds = S.otlk.day === 3 ? [['cat', 'Categorical'], ['prob', 'Any severe']] : [['cat', 'Categorical'], ['torn', 'Tornado'], ['wind', 'Damaging wind'], ['hail', 'Large hail']];
  const o = S.D[`otlk${S.otlk.day}`];
  return `<div class="hzdays">${day(1, a.o1)}${day(2, a.o2)}${day(3, a.o3)}</div>
    <div class="seg hzkind" role="group" aria-label="Outlook shown on the map">${kinds.map(([k, t]) => `<button data-kind="${k}" class="${S.otlk.kind === k ? 'on' : ''}">${t}</button>`).join('')}</div>
    ${o?.issued ? `<p class="faint hzmeta">SPC Day ${S.otlk.day} outlook issued ${esc(fmt(o.issued))}, valid to ${esc(fmt(o.expires))}${o.forecaster ? ` (${esc(o.forecaster)})` : ''}.</p>` : ''}
    <label class="hzlsrh">Storm reports from the last <select id="lsrH">${[6, 12, 24, 48].map(n => `<option${n === S.lsrHours ? ' selected' : ''}>${n}</option>`).join('')}</select> hours</label>`;
}
$('#detail').addEventListener('click', (e) => {
  const d = e.target.closest('[data-day]'), k = e.target.closest('[data-kind]');
  if (d) { S.otlk = { day: +d.dataset.day, kind: +d.dataset.day === 3 && !['cat', 'prob'].includes(S.otlk.kind) ? 'cat' : +d.dataset.day !== 3 && S.otlk.kind === 'prob' ? 'cat' : S.otlk.kind }; renderDetail(); drawMap(); }
  else if (k) { S.otlk.kind = k.dataset.kind; renderDetail(); drawMap(); }
  else if (e.target.dataset.log) logAlert(e.target.dataset.log);
});
$('#detail').addEventListener('change', (e) => { if (e.target.id === 'lsrH') { S.lsrHours = +e.target.value; H.stormReports([S.area.st], S.lsrHours).then((d) => { S.D.lsr = d; assess(); render(); drawMap(); }); } });

// ── briefing and the log ────────────────────────────────────────────────
function briefText() {
  const i = S.info, t = new Date().toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', ...(i?.tz ? { timeZone: i.tz } : {}) });
  const L = [`Hazard briefing for ${S.area.label}${S.area.kind === 'device' || S.area.kind === 'point' ? `, within ${S.area.radius} miles` : ''}, as of ${t}.`];
  const act = HAZ.filter(h => S.A[h.id]?.level > 0).sort((a, b) => S.A[b.id].level - S.A[a.id].level);
  if (!act.length) L.push('', 'No hazards above normal for the area.');
  for (const h of act) {
    const a = S.A[h.id];
    L.push('', `${h.label}: ${a.term}.`, ...a.alerts.map(x => `- ${x.text}`), ...a.lines.map(x => `- ${x}`));
  }
  const quiet = HAZ.filter(h => !(S.A[h.id]?.level > 0)).map(h => h.label.toLowerCase());
  if (act.length && quiet.length) L.push('', `Nothing above normal for: ${quiet.join(', ')}.`);
  L.push('', 'Sources: NWS, SPC, NHC, USGS, NWPS. Official products govern.');
  return L.join('\n');
}
function openBrief() {
  const b = $('#brief'); b.classList.remove('hidden');
  const open = store.list('incidents').filter(x => x.status !== 'closed').sort((p, q) => q.updatedAt.localeCompare(p.updatedAt));
  b.innerHTML = `<h3>Hazard briefing</h3><p class="hint">For the EOC briefing, the Policy Group and the PIO. Edit before you send it.</p><textarea id="b_text" rows="14"></textarea>
    <div class="btns"><button class="small" id="b_copy">Copy</button>${open.length ? `<select id="b_inc" class="small">${open.map(x => `<option value="${x.id}">${esc(x.name || 'Untitled')}</option>`).join('')}</select><button class="small primary-soft" id="b_log">Log as situation report</button>` : '<span class="faint">Create an incident to log it.</span>'}<button class="small ghost" id="b_close">Close</button></div>`;
  $('#b_text').value = briefText(); b.scrollIntoView({ block: 'nearest' });
}
$('#brief').addEventListener('click', (e) => {
  const id = e.target.id;
  if (id === 'b_copy') navigator.clipboard?.writeText($('#b_text').value).then(() => toast('Copied.'));
  else if (id === 'b_close') { $('#brief').classList.add('hidden'); $('#brief').innerHTML = ''; }
  else if (id === 'b_log') {
    const inc = store.get('incidents', $('#b_inc').value); if (!inc) return;
    const me = currentUser();
    store.put('log', { incidentId: inc.id, kind: 'report', text: $('#b_text').value.trim(), at: new Date().toISOString(), from: me || '', fromPosition: me ? positionOf(me, inc.id) || '' : '', esf: 5, exercise: !!inc.exercise });
    toast(`Briefing logged on ${esc(inc.name || 'the incident')}.`); $('#brief').classList.add('hidden');
  }
});
function logAlert(id) {
  const al = (S.D.alertsHere || []).find(a => a.id === id); if (!al) return;
  const open = store.list('incidents').filter(x => x.status !== 'closed').sort((p, q) => q.updatedAt.localeCompare(p.updatedAt));
  if (!open.length) return toast('Create an incident first, on the Incident Log.', true);
  const inc = open.find(x => x.id === store.settings().lastIncident) || open[0];
  const me = currentUser(), tags = H.alertTags(al);
  store.put('log', { incidentId: inc.id, kind: 'update', text: `NWS ${al.event} for the area until ${fmt(al.expires)}${tags.length ? ` (${tags.join(', ')})` : ''}. ${al.headline || ''}`.trim(), at: new Date().toISOString(), from: me || '', fromPosition: me ? positionOf(me, inc.id) || '' : '', key: H.alertLevel(al) >= 3, exercise: !!inc.exercise });
  toast(`Logged on ${esc(inc.name || 'the incident')}.`);
}
function renderSources() {
  const names = { info: 'NWS point and county', alertsHere: 'NWS alerts for the area', alertsState: 'NWS alerts for the state', otlk1: 'SPC Day 1 outlook', otlk2: 'SPC Day 2 outlook', fire1: 'SPC Day 1 fire weather outlook', fire2: 'SPC Day 2 fire weather outlook', otlk3: 'SPC Day 3 outlook', watches: 'SPC watches (Iowa Mesonet)', mds: 'SPC mesoscale discussions (Iowa Mesonet)', lsr: 'NWS storm reports (Iowa Mesonet)', tropical: 'NHC storms (NOAA map services)', quakes: 'USGS earthquakes, M2.5+, past week', volcanoes: 'USGS volcanoes above normal', gauges: 'NWS river gauges (NWPS)', radarAt: 'NEXRAD radar mosaic (Iowa Mesonet)' };
  $('#sources').innerHTML = Object.entries(names).map(([k, n]) => { const s = S.src[k]; return `<li>${s ? (s.ok ? '<span class="okl">●</span>' : '<span class="warnl">●</span>') : '<span class="faint">○</span>'} ${esc(n)}${s && !s.ok ? `: <span class="warnl">${esc(s.err)}</span>` : ''}</li>`; }).join('');
}

// ── map ─────────────────────────────────────────────────────────────────
const map = new maplibregl.Map({ container: 'map', style: buildStyle('dark'), center: [-97.5, 32.5], zoom: 5, attributionControl: { compact: true } });
map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
map.addControl(new maplibregl.ScaleControl({ unit: 'imperial' }), 'bottom-right');
let ready = false;
const RADAR_FRAMES = [50, 45, 40, 35, 30, 25, 20, 15, 10, 5, 0];
map.on('load', () => {
  const before = map.getStyle().layers.find(l => l.type === 'symbol')?.id;
  for (const m of RADAR_FRAMES) {
    map.addSource(`rad${m}`, { type: 'raster', tiles: [H.radarTiles(m)], tileSize: 256, attribution: 'Radar: NEXRAD via Iowa Environmental Mesonet' });
    map.addLayer({ id: `rad${m}`, type: 'raster', source: `rad${m}`, paint: { 'raster-opacity': 0, 'raster-fade-duration': 0 } }, before);
  }
  for (const s of ['otlk', 'warn', 'watch', 'md', 'lsr', 'cone', 'track', 'tcpt', 'tcww', 'tcarea', 'quake', 'volc', 'gauge', 'area', 'fwo']) map.addSource(s, { type: 'geojson', data: EMPTY });
  map.addLayer({ id: 'otlk', type: 'fill', source: 'otlk', paint: { 'fill-color': ['get', 'fill'], 'fill-opacity': 0.35 } }, before);
  map.addLayer({ id: 'otlk-l', type: 'line', source: 'otlk', paint: { 'line-color': ['get', 'stroke'], 'line-width': 1.2 } }, before);
  map.addLayer({ id: 'fwo', type: 'fill', source: 'fwo', paint: { 'fill-color': ['get', 'fill'], 'fill-opacity': 0.3 } }, before);
  map.addLayer({ id: 'fwo-l', type: 'line', source: 'fwo', paint: { 'line-color': ['get', 'fill'], 'line-width': 1.5 } }, before);
  map.addLayer({ id: 'tcarea', type: 'fill', source: 'tcarea', paint: { 'fill-color': ['match', ['get', 'risk7day'], 'High', '#ff3b5c', 'Medium', '#ff9f1c', '#ffd166'], 'fill-opacity': 0.25 } });
  map.addLayer({ id: 'cone', type: 'fill', source: 'cone', paint: { 'fill-color': '#ffffff', 'fill-opacity': 0.18 } });
  map.addLayer({ id: 'cone-l', type: 'line', source: 'cone', paint: { 'line-color': '#ffffff', 'line-width': 1.5 } });
  map.addLayer({ id: 'track', type: 'line', source: 'track', paint: { 'line-color': '#ffffff', 'line-width': 2, 'line-dasharray': [2, 1] } });
  map.addLayer({ id: 'tcww', type: 'line', source: 'tcww', paint: { 'line-color': ['match', ['get', 'tcww'], 'HWR', '#DC143C', 'HWA', '#FF00FF', 'TWR', '#B22222', 'TWA', '#F08080', '#ffd166'], 'line-width': 5 } });
  map.addLayer({ id: 'warn', type: 'fill', source: 'warn', paint: { 'fill-color': ['get', 'color'], 'fill-opacity': ['case', ['get', 'zone'], 0.12, 0.22] } });
  map.addLayer({ id: 'warn-l', type: 'line', source: 'warn', paint: { 'line-color': ['get', 'color'], 'line-width': ['case', ['get', 'zone'], 1, 2.5] } });
  map.addLayer({ id: 'watch', type: 'line', source: 'watch', paint: { 'line-color': ['get', 'color'], 'line-width': 3 } });
  map.addLayer({ id: 'md', type: 'line', source: 'md', paint: { 'line-color': '#4cc9f0', 'line-width': 2, 'line-dasharray': [3, 2] } });
  map.addLayer({ id: 'area', type: 'line', source: 'area', paint: { 'line-color': '#ffffff', 'line-width': ['case', ['==', ['get', 'k'], 'county'], 2, 1], 'line-dasharray': ['case', ['==', ['get', 'k'], 'county'], ['literal', [1]], ['literal', [2, 2]]], 'line-opacity': 0.85 } });
  map.addLayer({ id: 'gauge', type: 'circle', source: 'gauge', paint: { 'circle-radius': 6, 'circle-color': ['get', 'color'], 'circle-stroke-color': '#04070b', 'circle-stroke-width': 1.5 } });
  map.addLayer({ id: 'quake', type: 'circle', source: 'quake', paint: { 'circle-radius': ['interpolate', ['linear'], ['get', 'mag'], 2.5, 4, 5, 10, 7, 22], 'circle-color': ['interpolate', ['linear'], ['get', 'ageH'], 0, '#ff3b5c', 24, '#ff9f1c', 168, '#ffd166'], 'circle-opacity': 0.75, 'circle-stroke-color': '#04070b', 'circle-stroke-width': 1 } });
  map.addLayer({ id: 'volc', type: 'circle', source: 'volc', paint: { 'circle-radius': 8, 'circle-color': ['get', 'hex'], 'circle-stroke-color': '#04070b', 'circle-stroke-width': 2 } });
  map.addLayer({ id: 'tcpt', type: 'circle', source: 'tcpt', paint: { 'circle-radius': 5, 'circle-color': '#fff', 'circle-stroke-color': '#04070b', 'circle-stroke-width': 1.5 } });
  map.addLayer({ id: 'tcpt-l', type: 'symbol', source: 'tcpt', layout: { 'text-field': ['get', 'dvlbl'], 'text-size': 10, 'text-font': ['Noto Sans Bold'], 'text-offset': [0, -1.2] }, paint: { 'text-color': '#fff', 'text-halo-color': '#04070b', 'text-halo-width': 1.2 } });
  map.addLayer({ id: 'lsr', type: 'circle', source: 'lsr', paint: { 'circle-radius': 5, 'circle-color': ['get', 'color'], 'circle-stroke-color': '#04070b', 'circle-stroke-width': 1 } });
  map.addLayer({ id: 'area-pt', type: 'circle', source: 'area', filter: ['==', ['get', 'k'], 'pt'], paint: { 'circle-radius': 6, 'circle-color': '#4cc9f0', 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } });
  addBoundaries(map);
  LP = layerPanel(map, { key: 'hazards', groups: GROUPS.map(g => ({ ...g, on: g.id in PRESET_ON ? PRESET_ON[g.id] : g.on })), onToggle: (id) => { renderLegend(); if (id === 'radar' || id === null) { S.radar = LP.isOn('radar'); if (!S.radar) stopLoop(); showRadar(); renderMapbar(); } } });
  S.radar = LP.isOn('radar');
  ready = true; drawMap(true);
});
// Layer groups for the panel. Picking a hazard turns on its own layers and off the others'.
const GROUPS = [
  { id: 'radar', label: 'Radar', swatch: '#2ee6a6', layers: [], section: 'Weather', on: true },
  { id: 'otlk', label: 'SPC outlook', swatch: '#FFE066', layers: ['otlk', 'otlk-l'], section: 'Weather' },
  { id: 'fwo', label: 'SPC fire weather outlook', swatch: '#FFA500', layers: ['fwo', 'fwo-l'], section: 'Weather' },
  { id: 'warn', label: 'Warnings and advisories', swatch: '#FF0000', layers: ['warn', 'warn-l'], section: 'Weather' },
  { id: 'watch', label: 'SPC watches', swatch: '#FFFF00', line: true, layers: ['watch'], section: 'Weather' },
  { id: 'md', label: 'Mesoscale discussions', swatch: '#4cc9f0', line: true, dash: true, layers: ['md'], section: 'Weather' },
  { id: 'lsr', label: 'Storm reports', swatch: '#ffd166', layers: ['lsr'], section: 'Weather' },
  { id: 'tc', label: 'Hurricanes and tropical', swatch: '#ffffff', layers: ['cone', 'cone-l', 'track', 'tcpt', 'tcpt-l', 'tcww', 'tcarea'], section: 'Other hazards' },
  { id: 'gauge', label: 'River gauges', swatch: '#2ee6a6', layers: ['gauge'], section: 'Other hazards' },
  { id: 'quake', label: 'Earthquakes', swatch: '#ff3b5c', layers: ['quake'], section: 'Other hazards' },
  { id: 'volc', label: 'Volcanoes', swatch: '#ff9f1c', layers: ['volc'], section: 'Other hazards' },
  { id: 'area', label: 'Your area and radius', swatch: '#ffffff', line: true, layers: ['area', 'area-pt'], section: 'Boundaries', on: true },
  ...BOUNDARY_GROUPS.map(g => ({ ...g, on: g.id === 'bd-county' })),
];
const HAZ_GROUPS = ['otlk', 'fwo', 'warn', 'watch', 'md', 'lsr', 'tc', 'gauge', 'quake', 'volc'];
const preset = (h) => Object.fromEntries([...HAZ_GROUPS.map(id => [id, h.layers.includes(id)]), ['radar', !!h.radar]]);
const PRESET_ON = preset(hz(S.sel));
let LP = null;
function applyPreset() { if (!LP) return; for (const [id, on] of Object.entries(preset(hz(S.sel)))) LP.set(id, on); S.radar = LP.isOn('radar'); if (!S.radar) stopLoop(); }
const popLayers = ['fwo', 'warn', 'watch', 'md', 'lsr', 'quake', 'volc', 'gauge', 'tcpt', 'cone', 'otlk', 'tcarea', 'bd-city-fill'];
map.on('click', (e) => {
  if (S.place) { const r = S.place; S.place = false; map.getCanvas().style.cursor = ''; $('#placing').classList.add('hidden'); if (typeof r === 'function') { r(+e.lngLat.lat.toFixed(4), +e.lngLat.lng.toFixed(4)); return; } pick({ kind: 'point', lat: +e.lngLat.lat.toFixed(4), lon: +e.lngLat.lng.toFixed(4), label: 'Picked on the map', radius: typeof r === 'number' ? r : 25, buffer: typeof r === 'number' ? r : 25 }); return; }
  const fs = map.queryRenderedFeatures(e.point, { layers: popLayers.filter(l => map.getLayer(l) && map.getLayoutProperty(l, 'visibility') !== 'none') });
  if (!fs.length) return;
  const html = [...new Map(fs.map(f => [popupHTML(f), 1])).keys()].slice(0, 4).join('<hr>');
  new maplibregl.Popup({ maxWidth: '320px' }).setLngLat(e.lngLat).setHTML(html).addTo(map);
});
$('#bPlaceCancel').addEventListener('click', () => { S.place = false; map.getCanvas().style.cursor = ''; $('#placing').classList.add('hidden'); });
function popupHTML(f) {
  const p = f.properties, L = f.layer.id;
  if (L === 'warn') return `<b>${esc(p.event)}</b><br>until ${esc(fmt(p.expires))}${p.tags ? `<br>${esc(p.tags)}` : ''}`;
  if (L === 'watch') return `<b>${esc(p.label)}</b><br>until ${esc(fmt(p.utc_expired))}`;
  if (L === 'md') return `<b>SPC mesoscale discussion ${esc(p.num)}</b><br>${esc((p.concerning || '').toLowerCase())}<br><a href="${esc(p.url)}" target="_blank" rel="noopener">Read it</a>`;
  if (L === 'lsr') return `<b>${esc(p.typetext)}</b>${p.magnitude ? ` ${esc(p.magnitude)} ${esc(p.unit || '')}` : ''}<br>${esc(p.city)}, ${esc(p.county)} Co. ${esc(fmt(p.valid))}<br>${esc(p.remark || '')}<br><span class="faint">${esc(p.source || '')}</span>`;
  if (L === 'quake') return `<b>M${(+p.mag).toFixed(1)}</b> ${esc(p.place)}<br>${esc(fmt(+p.time))}${p.alert ? `<br>PAGER ${esc(p.alert)}` : ''}<br><a href="${esc(p.url)}" target="_blank" rel="noopener">USGS event page</a>`;
  if (L === 'volc') return `<b>${esc(p.name)}</b><br>${esc((p.level || '').toLowerCase())}, aviation ${esc((p.color || '').toLowerCase())}<br>${esc(p.obs)}${p.url ? `<br><a href="${esc(p.url)}" target="_blank" rel="noopener">Latest notice</a>` : ''}`;
  if (L === 'gauge') return `<b>${esc(p.name)}</b><br>${p.obs != null && p.obs !== 'null' ? `${esc(p.obs)} ${esc(p.unit)}, ` : ''}${esc(H.FLOOD_CAT[p.obsCat]?.label || 'no current reading')}${p.fcCat && p.fcCat !== 'null' ? `<br>Forecast: ${esc(H.FLOOD_CAT[p.fcCat]?.label || '')}` : ''}<br><a href="${esc(p.url)}" target="_blank" rel="noopener">Hydrograph</a>`;
  if (L === 'tcpt' || L === 'cone') return `<b>${esc(H.tcName(p))}</b>${p.advisnum ? `<br>Advisory ${esc(p.advisnum)}` : ''}${p.maxwind ? `<br>${esc(p.fldatelbl || p.datelbl || '')}: ${Math.round(p.maxwind * 1.15078)} mph` : ''}`;
  if (L === 'tcarea') return `<b>NHC outlook area</b><br>2 days: ${esc(p.prob2day)}, 7 days: ${esc(p.prob7day)}`;
  if (L === 'bd-city-fill') return `<b>${esc(p.NAME)}</b>`;
  if (L === 'otlk') return `<b>${esc(H.SPC_CAT[p.LABEL]?.term || p.LABEL2 || p.LABEL)}</b>${H.SPC_MEANS[p.LABEL] ? `<br>${esc(H.SPC_MEANS[p.LABEL])}` : ''}`;
  if (L === 'fwo') return `<b>SPC Day ${esc(p.day)} fire weather: ${esc(p.term)}</b><br>${esc(H.FIRE_CAT[p.cat]?.means || '')}`;
  return '';
}
const LSR_OF = { flood: ['flood'], tornado: ['tornado'], tstmwind: ['wind'], hail: ['hail'] };
function drawMap(fit = false) {
  if (!ready) return;
  const D = S.D;
  // Outlook for the severe view.
  const o = D[`otlk${S.otlk.day}`]?.[S.otlk.kind];
  map.getSource('otlk').setData(o ? { ...o, features: o.features.filter(f => f.geometry).sort((a, b) => (a.properties.DN || 0) - (b.properties.DN || 0)).map(f => /^CIG|SIGN/.test(f.properties.LABEL) ? { ...f, properties: { ...f.properties, fill: '#000000', stroke: '#000000' } } : f) } : EMPTY);
  // Warnings: polygons for the state, zone outlines for alerts covering the area.
  const ofHaz = (a) => H.alertHazards(a).includes(S.sel);
  const pol = (D.alertsState || []).filter(a => a.geometry && ofHaz(a)).map(a => ({ type: 'Feature', geometry: a.geometry, properties: { event: a.event, color: a.color, expires: a.expires, tags: H.alertTags(a).join(', '), zone: false } }));
  const zon = (D.alertsHere || []).filter(a => !a.geometry && ofHaz(a)).flatMap(a => (a.zoneGeoms || []).map(g => ({ type: 'Feature', geometry: g, properties: { event: a.event, color: a.color, expires: a.expires, tags: H.alertTags(a).join(', '), zone: true } })));
  map.getSource('warn').setData({ type: 'FeatureCollection', features: [...zon, ...pol.sort((a, b) => H.alertLevel({ event: a.properties.event }) - H.alertLevel({ event: b.properties.event }))] });
  map.getSource('watch').setData(D.watches ? { ...D.watches, features: D.watches.features.filter(f => S.sel !== 'tornado' || f.properties.type === 'TOR') } : EMPTY);
  map.getSource('fwo').setData({ type: 'FeatureCollection', features: [2, 1].flatMap(d => (D[`fire${d}`]?.areas.features || []).filter(f => d === 1 || !D.fire1).map(f => ({ ...f, properties: { ...f.properties, day: d, term: H.FIRE_CAT[f.properties.cat].term, fill: H.FIRE_CAT[f.properties.cat].fill } }))).sort((a, b) => H.FIRE_CAT[a.properties.cat].rank - H.FIRE_CAT[b.properties.cat].rank) });
  map.getSource('md').setData(D.mds || EMPTY);
  map.getSource('lsr').setData({ type: 'FeatureCollection', features: (D.lsr?.features || []).filter(f => !LSR_OF[S.sel] || LSR_OF[S.sel].includes(f.properties.kind)).map(f => ({ ...f, properties: { ...f.properties, color: H.LSR_COLOR[f.properties.kind] } })) });
  const T = D.tropical;
  map.getSource('cone').setData(T?.cones || EMPTY); map.getSource('track').setData(T?.tracks || EMPTY); map.getSource('tcpt').setData(T?.points || EMPTY); map.getSource('tcww').setData(T?.ww || EMPTY); map.getSource('tcarea').setData(T?.areas || EMPTY);
  const now = Date.now();
  map.getSource('quake').setData({ type: 'FeatureCollection', features: (D.quakes?.features || []).map(f => ({ ...f, properties: { ...f.properties, ageH: (now - f.properties.time) / 3600000 } })).sort((a, b) => a.properties.mag - b.properties.mag) });
  map.getSource('volc').setData({ type: 'FeatureCollection', features: (D.volcanoes?.features || []).map(f => ({ ...f, properties: { ...f.properties, hex: H.AVIATION[f.properties.color] || '#ccc' } })) });
  map.getSource('gauge').setData({ type: 'FeatureCollection', features: (D.gauges?.features || []).map(f => ({ ...f, properties: { ...f.properties, color: (H.FLOOD_CAT[f.properties.obsCat] || { color: '#7d8a9c' }).color } })) });
  const a = S.area;
  map.getSource('area').setData(a ? { type: 'FeatureCollection', features: (a.sites || [a]).flatMap(x => [
    { type: 'Feature', properties: { k: 'pt', name: x.label }, geometry: { type: 'Point', coordinates: [x.lon, x.lat] } },
    { type: 'Feature', properties: { k: 'county' }, geometry: x.geom },
    ...(x.core ? [{ type: 'Feature', properties: { k: 'core' }, geometry: x.core }] : []),
  ]) } : EMPTY);
  LP?.apply();
  showRadar();
  renderMapbar(); renderLegend();
  if (fit && a) {
    const far = FAR[S.sel];
    const r = (far || Math.max(a.radius * 1.3, 40)) / 69;
    map.fitBounds([[a.lon - r / Math.cos(a.lat * Math.PI / 180), a.lat - r], [a.lon + r / Math.cos(a.lat * Math.PI / 180), a.lat + r]], { padding: 30, duration: 0 });
  }
}
function showRadar() {
  const on = S.radar;
  for (const m of RADAR_FRAMES) map.setPaintProperty(`rad${m}`, 'raster-opacity', on && (S.loop ? m === RADAR_FRAMES[S.frame] : m === 0) ? 0.75 : 0);
}
function renderMapbar() {
  const rt = S.D.radarAt, m = S.loop ? RADAR_FRAMES[S.frame] : 0;
  const t = rt ? new Date(Date.parse(rt) - m * 60000).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', ...(S.info?.tz ? { timeZone: S.info.tz } : {}) }) : '';
  $('#mapbar').classList.toggle('hidden', !S.radar);
  $('#mapbar').innerHTML = `<span>Radar${t ? ` <span class="faint">${t}</span>` : ''}</span>${S.radar ? `<button class="small${S.loop ? ' primary' : ''}" id="m_loop">${S.loop ? 'Stop loop' : 'Loop 50 min'}</button>` : ''}`;
}
$('#mapbar').addEventListener('click', (e) => { if (e.target.id === 'm_loop') { if (S.loop) stopLoop(); else { S.loop = true; S.frame = 0; S.loopT = setInterval(() => { S.frame = (S.frame + 1) % RADAR_FRAMES.length; showRadar(); renderMapbar(); }, 600); } showRadar(); renderMapbar(); } });
function stopLoop() { S.loop = false; clearInterval(S.loopT); }
function renderLegend() {
  const h = hz(S.sel), it = [];
  if (h.otlk) {
    if (S.otlk.kind === 'cat') it.push(...Object.entries(H.SPC_CAT).map(([k, c]) => [c.fill, c.term, '', 'otlk']));
    else {
      // The probabilities in SPC's own labels and colors, as drawn.
      const fs = S.D[`otlk${S.otlk.day}`]?.[S.otlk.kind]?.features || [], seen = new Map();
      for (const f of fs) { const p = f.properties; if (!/^CIG|SIGN/.test(p.LABEL) && Number.isFinite(+p.LABEL)) seen.set(p.LABEL, [p.fill, `${Math.round(+p.LABEL * 100)}% ${H.HAZ_WORD[S.otlk.kind]}`, '', 'otlk']); }
      it.push(...[...seen.entries()].sort((a, b) => +a[0] - +b[0]).map(([, v]) => v), ['#000', 'Conditional Intensity Group (hatched)', '', 'otlk']);
    }
    it.push(['#FFFF00', 'Tornado Watch', 'ln', 'watch']);
    if (h.id !== 'tornado') it.push(['#DB7093', 'Severe Thunderstorm Watch', 'ln', 'watch']);
    if (h.id === 'severe') it.push(['#4cc9f0', 'Mesoscale Discussion', 'ln', 'md']);
    for (const k of LSR_OF[h.id] || ['tornado', 'wind', 'hail']) it.push([H.LSR_COLOR[k], `${k === 'wind' ? 'Wind damage' : k === 'tornado' ? 'Tornado' : 'Hail'} report`, '', 'lsr']);
  } else if (h.id === 'fire') it.push(...Object.values(H.FIRE_CAT).map(c => [c.fill, c.term, '', 'fwo'])); else if (h.id === 'flood') it.push(...Object.values(H.FLOOD_CAT).map(c => [c.color, c.label]));
  else if (h.id === 'quake' || h.id === 'tsunami') it.push(['#ff3b5c', 'Past day'], ['#ff9f1c', 'Past 2 to 7 days'], ['#ffd166', 'Older']);
  else if (h.id === 'volcano') it.push(...Object.entries(H.AVIATION).map(([k, c]) => [c, `Aviation ${k.toLowerCase()}`]));
  else if (h.id === 'tropical') it.push(['#ffffff', 'Forecast cone'], ['#DC143C', 'Hurricane warning', 'ln'], ['#FF00FF', 'Hurricane watch', 'ln'], ['#B22222', 'Tropical storm warning', 'ln'], ['#ff9f1c', 'Outlook area']);
  it.push(['#ffffff', 'Your area', 'ln', 'area']);
  const shown = it.filter(([, , , g]) => !g || !LP || LP.isOn(g));
  $('#legend').classList.toggle('hidden', !shown.length);
  $('#legend').innerHTML = shown.map(([c, t, k]) => `<span><i${k ? ' class="solid"' : ''} style="${k ? `border-top-color:${c}` : `background:${c}`}"></i>${esc(t)}</span>`).join('');
}

// ── start ───────────────────────────────────────────────────────────────
loadArea(true);
// Each source on its own schedule (alertwatch.TIERS): NWS alerts every minute, outlooks every 15.
// It keeps going in a background tab (browsers slow it to about once a minute) so the alarm still sounds.
setInterval(() => refresh(), AW.TICK_MS);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
