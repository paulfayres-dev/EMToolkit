// Hazard Awareness: every annex hazard for one area on one board, with the
// map behind it and a briefing for the EOC. Data from js/hazfeeds.js.
/* global maplibregl */
import * as store from './store.js';
import { esc } from './store.js';
import { mountShell } from './shell.js';
import { currentUser, positionOf } from './messaging.js';
import { buildStyle } from './mapview.js';
import { circle } from './geo.js';
import { geocode } from './weather.js';
import { agency } from './agency.js';
import * as H from './hazfeeds.js';
import { addBoundaries, BOUNDARY_GROUPS, layerPanel } from './maplayers.js';

mountShell({ module: 'hazards' });
const $ = (s, r = document) => r.querySelector(s);
const EMPTY = { type: 'FeatureCollection', features: [] };
const REFRESH_MS = 3 * 60000;
const S = { area: null, info: null, D: {}, A: {}, src: {}, sel: store.settings().hzSel || 'severe', otlk: { day: 1, kind: 'cat' }, radar: true, loop: false, frame: 0, busy: false, seen: null, choose: false, place: false, lsrHours: 24 };
function toast(msg, err, ms = 5000) { const t = $('#toast'); t.innerHTML = msg; t.classList.toggle('err', !!err); t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), ms); }
const fmt = (s) => s ? new Date(s).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', ...(S.info?.tz ? { timeZone: S.info.tz } : {}) }) : '';
const ago = (s) => { const m = Math.round((Date.now() - Date.parse(s)) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`; };

// The hazards on the board. `alerts` hazards come from NWS alerts alone.
const HAZ = [
  { id: 'severe', label: 'Tornado & severe storms', icon: '⛈', assess: H.assessSevere, layers: ['otlk', 'watch', 'md', 'warn', 'lsr'], radar: true, links: [['SPC', 'https://www.spc.noaa.gov/'], ['NWS', 'https://www.weather.gov/']] },
  { id: 'tropical', label: 'Hurricane & tropical', icon: '🌀', assess: H.assessTropical, layers: ['tc', 'warn'], links: [['NHC', 'https://www.nhc.noaa.gov/']] },
  { id: 'flood', label: 'Flood & flash flood', icon: '🌊', assess: H.assessFlood, layers: ['gauge', 'warn', 'lsr'], radar: true, links: [['River gauges', 'https://water.noaa.gov/'], ['WPC rainfall', 'https://www.wpc.ncep.noaa.gov/qpf/excessive_rainfall_outlook_ero.php']] },
  { id: 'winter', label: 'Winter storm & cold', icon: '❄', assess: (D, A) => H.assessAlerts(D, A, 'winter', 'No winter or cold alerts'), layers: ['warn'], radar: true, links: [['WPC winter', 'https://www.wpc.ncep.noaa.gov/wwd/winter_wx.shtml']] },
  { id: 'heat', label: 'Extreme heat', icon: '🌡', assess: (D, A) => H.assessAlerts(D, A, 'heat', 'No heat alerts'), layers: ['warn'], links: [['HeatRisk', 'https://www.wpc.ncep.noaa.gov/heatrisk/']] },
  { id: 'wind', label: 'High wind & dust', icon: '💨', assess: (D, A) => H.assessAlerts(D, A, 'wind', 'No wind alerts'), layers: ['warn'] },
  { id: 'fire', label: 'Fire weather', icon: '🔥', assess: (D, A) => H.assessAlerts(D, A, 'fire', 'No fire weather alerts'), layers: ['warn'], links: [['SPC fire outlook', 'https://www.spc.noaa.gov/products/fire_wx/'], ['Wildland Fire tool', 'wildland.html']] },
  { id: 'quake', label: 'Earthquake', icon: '〰', assess: H.assessQuake, layers: ['quake'], links: [['USGS', 'https://earthquake.usgs.gov/earthquakes/map/']] },
  { id: 'tsunami', label: 'Tsunami', icon: '🌊', assess: H.assessTsunami, layers: ['quake', 'warn'], links: [['tsunami.gov', 'https://www.tsunami.gov/']] },
  { id: 'volcano', label: 'Volcano & ash', icon: '🌋', assess: H.assessVolcano, layers: ['volc'], links: [['USGS volcanoes', 'https://www.usgs.gov/programs/VHP/volcano-updates']] },
];
const hz = (id) => HAZ.find(h => h.id === id) || HAZ[0];

// Suggestions for the EOC by level. A starting point; the hazard annex rules.
const ACTIONS = {
  severe: { 2: ['Brief the EOC Director and PIO on timing and the threats (tornado, wind, hail).', 'Check the SKYWARN spotter activation plan with the NWS office.', 'Test outdoor warning sirens on schedule; confirm WEA/IPAWS log-in works.', 'Remind schools, events and shelters of their severe weather plans.'],
    3: ['Activate spotters; open a line to the NWS office (NWSChat or phone).', 'Staff the EOC at monitoring level through the event window.', 'Pre-stage debris clearance and damage assessment teams out of the storm path.', 'Push "know where you will shelter" messaging before storms arrive.'],
    4: ['Sound sirens per policy for warnings covering the area.', 'Send WEA/IPAWS if a warning needs local amplification.', 'Start Field Reports for damage; plan search and rescue for any touchdown.', 'Open shelters for displaced residents once storms pass.'] },
  tropical: { 2: ['Review the hurricane annex timeline and decision points.', 'Check fuel, generators, shelter and evacuation transport (ESF 1).'], 3: ['Hold a coordination call with the NWS office, school districts and utilities.', 'Plan evacuation zones and contraflow decisions in the Evacuation tool.'], 4: ['Execute evacuation orders and open shelters.', 'Pre-position resources outside the surge and wind zones.'] },
  flood: { 2: ['Check low-water crossings and barricade stock (Road Closures).', 'Brief PIO: "Turn around, don\'t drown."'], 3: ['Close known flooding roads; stage swift-water rescue.', 'Watch the river gauges and forecast crests.'], 4: ['Evacuate threatened areas; open shelters.', 'Request swift-water and high-water vehicles through Resource Requests.'] },
  winter: { 2: ['Check road treatment stock and crews (ESF 3).', 'Warming centers: confirm sites and staffing.'], 3: ['Open warming centers; check on vulnerable residents and STEER registrants.', 'Coordinate with utilities on outage restoration.'] },
  heat: { 2: ['Open cooling centers; message hydration and checking on neighbors.'], 3: ['Extend cooling center hours; welfare checks for vulnerable residents.'] },
  wind: { 2: ['Brief utilities and public works on downed trees and lines.'], 3: ['Secure loose items at public sites; stage debris clearance.'] },
  fire: { 2: ['Consider burn ban; brief fire departments.'], 3: ['Pre-position wildland resources; check Wildland Fire tool for spread.'] },
  quake: { 2: ['Check for damage reports; inspect critical facilities and bridges.'], 3: ['Activate damage assessment; check dams and pipelines.'], 4: ['Full activation: search and rescue, shelters, utilities.'] },
  tsunami: { 1: ['Watch tsunami.gov for a message for your coast.'], 2: ['Prepare to evacuate tsunami zones.'], 3: ['Evacuate tsunami hazard zones now.'] },
  volcano: { 2: ['Check ash advisories for aviation and air quality messaging.'] },
};

// ── area ────────────────────────────────────────────────────────────────
function loadArea() {
  const s = store.settings().hzArea;
  if (s && Number.isFinite(s.lat)) return s;
  const inc = store.list('incidents').filter(i => i.status !== 'closed' && Number.isFinite(i.lat)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  if (inc) return { lat: inc.lat, lon: inc.lon, label: inc.name || 'Incident', radius: 50 };
  return null;
}
function setArea(a) { S.area = { radius: 50, ...S.area, ...a }; store.saveSettings({ hzArea: S.area }); S.info = null; S.seen = null; S.choose = false; refresh(true); }
function renderArea() {
  const a = S.area, i = S.info;
  if (!a || S.choose) {
    $('#area').innerHTML = `<h2 class="hzh">Your area</h2><p class="hint">${a ? 'Change the area this board watches.' : 'Pick the area to watch: your city or county, or the incident.'}</p>
      <div class="hzpick"><input id="a_q" placeholder="City, address or lat, lon" autocomplete="off"><button class="primary" id="a_go">Find</button></div>
      <div id="a_res"></div>
      <div class="btns"><button class="small" id="a_map">Click the map</button>${incs().length ? `<select id="a_inc" class="small"><option value="">Use an incident…</option>${incs().map(x => `<option value="${x.id}">${esc(x.name || 'Untitled')}</option>`).join('')}</select>` : ''}${a ? '<button class="small ghost" id="a_cancel">Cancel</button>' : ''}</div>`;
    const ag = agency(); if (!a && (ag.city || ag.county)) $('#a_q').value = [ag.city, ag.county && `${ag.county} County`, ag.state].filter(Boolean).join(', ');
    return;
  }
  $('#area').innerHTML = `<div class="hzarow"><div><div class="hzalbl">Your area</div><b>${esc(i ? `${i.city}${i.state ? `, ${i.state}` : ''}` : a.label)}</b>${i?.countyName ? `<span class="faint"> · ${esc(i.countyName)} County · NWS ${esc(i.cwa)}</span>` : ''}</div>
    <label class="hzrad">Within<select id="a_rad">${[10, 25, 50, 100, 200].map(r => `<option value="${r}"${r === a.radius ? ' selected' : ''}>${r} mi</option>`).join('')}</select></label><button class="small ghost" id="a_chg">Change</button></div>`;
}
const incs = () => store.list('incidents').filter(i => Number.isFinite(i.lat)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
$('#area').addEventListener('click', async (e) => {
  const id = e.target.id;
  if (id === 'a_chg') { S.choose = true; renderArea(); $('#a_q')?.focus(); }
  else if (id === 'a_cancel') { S.choose = false; renderArea(); }
  else if (id === 'a_map') { S.place = true; map.getCanvas().style.cursor = 'crosshair'; $('#placing').classList.remove('hidden'); }
  else if (id === 'a_go') findPlace();
  else if (e.target.dataset.pick) { const r = JSON.parse(e.target.dataset.pick); setArea({ lat: r.lat, lon: r.lon, label: r.label.split(',').slice(0, 2).join(',') }); }
});
$('#area').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.id === 'a_q') findPlace(); });
$('#area').addEventListener('change', (e) => {
  if (e.target.id === 'a_rad') { S.area.radius = +e.target.value; store.saveSettings({ hzArea: S.area }); assess(); render(); drawMap(); }
  if (e.target.id === 'a_inc' && e.target.value) { const x = store.get('incidents', e.target.value); setArea({ lat: x.lat, lon: x.lon, label: x.name }); }
});
async function findPlace() {
  const q = $('#a_q').value.trim(); if (!q) return;
  $('#a_res').innerHTML = '<p class="hint">Looking…</p>';
  try {
    const rs = (await geocode(q)).filter(r => r.lat > 15 && r.lat < 72 && r.lon < -60);
    $('#a_res').innerHTML = rs.length ? `<div class="hzres">${rs.map(r => `<button class="small" data-pick="${esc(JSON.stringify(r))}">${esc(r.label)}</button>`).join('')}</div>` : '<p class="hint">Nothing found in the United States. Try the city and state.</p>';
  } catch (err) { $('#a_res').innerHTML = `<p class="warnl">${esc(err.message)}</p>`; }
}

// ── data ────────────────────────────────────────────────────────────────
async function grab(key, fn) {
  try { S.D[key] = await fn(); S.src[key] = { ok: true, at: new Date().toISOString() }; } catch (err) { S.src[key] = { ok: false, at: new Date().toISOString(), err: err.message }; }
}
async function refresh(full = false) {
  if (!S.area || S.busy) { renderAll(); return; }
  S.busy = true; renderUpd();
  const { lat, lon, radius } = S.area;
  if (!S.info || full) await grab('info', () => H.pointInfo(lat, lon)).then(() => { S.info = S.D.info || null; });
  const st = S.info?.state ? [S.info.state] : [];
  await Promise.all([
    grab('alertsHere', () => H.alertsAt(lat, lon)),
    grab('alertsState', () => H.alertsIn(st)),
    grab('otlk1', () => H.spcOutlook(1)), grab('otlk2', () => H.spcOutlook(2)), grab('otlk3', () => H.spcOutlook(3)),
    grab('watches', () => H.spcWatches()), grab('mds', () => H.spcMDs()),
    grab('lsr', () => H.stormReports(st, S.lsrHours)),
    grab('tropical', () => H.tropical()),
    grab('quakes', () => H.quakes('week')),
    grab('volcanoes', () => H.volcanoes()),
    grab('gauges', () => H.gauges(lat, lon, Math.min(radius, 100))),
    grab('radarAt', () => H.radarTime()),
  ]);
  // Zone-based alerts for the area have no outline of their own: fetch their zones.
  const zs = [...new Set((S.D.alertsHere || []).filter(a => !a.geometry).flatMap(a => a.zones).slice(0, 40))];
  const geoms = Object.fromEntries(await Promise.all(zs.map(async z => [z, await H.zoneGeom(z)])));
  for (const a of S.D.alertsHere || []) if (!a.geometry) a.zoneGeoms = a.zones.map(z => geoms[z]).filter(Boolean);
  S.busy = false; S.updated = new Date().toISOString();
  notifyNew();
  assess(); renderAll(); drawMap(full);
}
function assess() {
  if (!S.area) return;
  const A = { lat: S.area.lat, lon: S.area.lon, radius: S.area.radius, tz: S.info?.tz };
  for (const h of HAZ) { try { S.A[h.id] = h.assess(S.D, A); } catch (err) { S.A[h.id] = { level: 0, alerts: [], lines: [`Could not read: ${err.message}`], summary: 'Unavailable' }; } }
  // The hub's card shows these levels between visits.
  if (S.updated) store.saveSettings({ hzLast: { at: S.updated, area: S.info ? `${S.info.city}, ${S.info.state}` : S.area.label, items: HAZ.map(h => ({ id: h.id, label: h.label, level: S.A[h.id].level, summary: S.A[h.id].summary || '' })) } });
}
/** Tell the room about a new alert for the area since the last look. */
function notifyNew() {
  const ids = new Set((S.D.alertsHere || []).map(a => a.id));
  if (S.seen) {
    const fresh = (S.D.alertsHere || []).filter(a => !S.seen.has(a.id) && H.alertLevel(a) >= 2);
    if (fresh.length) {
      const t = fresh.map(a => a.event).join(', ');
      toast(`<b>New for your area:</b> ${esc(t)}`, H.alertLevel(fresh[0]) >= 3, 15000);
      document.title = `⚠ ${t} · Hazard Awareness`;
      try { if (window.Notification?.permission === 'granted') new Notification(`New for your area: ${t}`, { body: fresh[0].headline || '', tag: fresh[0].id }); } catch { /* not allowed here */ }
    }
  }
  S.seen = ids;
}

// ── panel ───────────────────────────────────────────────────────────────
function renderAll() { renderArea(); renderUpd(); render(); renderSources(); }
function renderUpd() {
  $('#upd').innerHTML = S.area ? `<span>${S.busy ? 'Updating…' : S.updated ? `Updated ${esc(ago(S.updated))}` : ''}</span><button class="small ghost" id="u_ref"${S.busy ? ' disabled' : ''}>Refresh</button><button class="small" id="u_brief">Briefing</button>${window.Notification && Notification.permission === 'default' ? '<button class="small ghost" id="u_notif" title="A desktop notice when a new watch or warning covers your area, while this page is open">Desktop alerts</button>' : ''}` : '';
}
$('#upd').addEventListener('click', (e) => {
  if (e.target.id === 'u_ref') refresh(); else if (e.target.id === 'u_brief') openBrief();
  else if (e.target.id === 'u_notif') Notification.requestPermission().then(() => renderUpd());
});
function lv(n) { const L = H.LEVELS[n] || H.LEVELS[0]; return `<span class="hzlv" style="--c:${L.color}">${L.label}</span>`; }
function render() {
  if (!S.area) { $('#board').innerHTML = ''; $('#detail').innerHTML = ''; return; }
  $('#board').innerHTML = HAZ.map(h => {
    const a = S.A[h.id]; if (!a) return '';
    return `<button class="hzrow${h.id === S.sel ? ' on' : ''}" data-h="${h.id}" style="--c:${H.LEVELS[a.level].color}"><span class="hzi" aria-hidden="true">${h.icon}</span><span class="hzn"><b>${esc(h.label)}</b><span>${esc(a.summary || '')}</span></span>${lv(a.level)}</button>`;
  }).join('');
  renderDetail();
}
const FAR = { quake: 400, volcano: 900, tropical: 700, tsunami: 900 };
$('#board').addEventListener('click', (e) => { const b = e.target.closest('[data-h]'); if (!b) return; const was = FAR[S.sel]; S.sel = b.dataset.h; store.saveSettings({ hzSel: S.sel }); render(); applyPreset(); drawMap(was !== FAR[S.sel]); });
function renderDetail() {
  const h = hz(S.sel), a = S.A[h.id]; if (!a) { $('#detail').innerHTML = ''; return; }
  const steps = ACTIONS[h.id] ? Object.entries(ACTIONS[h.id]).filter(([k]) => +k <= a.level) : [];
  const acts = steps.length ? steps[steps.length - 1][1] : [], earlier = steps.slice(0, -1).flatMap(([, xs]) => xs);
  let x = `<h2 class="hzh">${h.icon} ${esc(h.label)} ${lv(a.level)}</h2>`;
  if (a.alerts.length) x += `<div class="hzalerts">${a.alerts.map(({ alert: al }) => alertCard(al)).join('')}</div>`;
  if (h.id === 'severe') x += severeExtra(a);
  if (a.lines.length) x += `<ul class="hzlines">${a.lines.map(l => `<li>${esc(l)}</li>`).join('')}</ul>`;
  if (!a.alerts.length && !a.lines.length) x += `<p class="hint">${esc(a.summary)}.</p>`;
  if (acts.length) x += `<details class="hzacts" open><summary>Suggested EOC actions</summary><ul>${acts.map(t => `<li>${esc(t)}</li>`).join('')}</ul>${earlier.length ? `<details class="hzearl"><summary>And from the lower levels (${earlier.length})</summary><ul>${earlier.map(t => `<li>${esc(t)}</li>`).join('')}</ul></details>` : ''}<p class="hint">A starting point. Your hazard annex and the EOC Director decide.</p></details>`;
  if (h.links) x += `<p class="hzlinks">${h.links.map(([t, u]) => `<a href="${u}"${u.startsWith('http') ? ' target="_blank" rel="noopener"' : ''}>${esc(t)}</a>`).join(' · ')}</p>`;
  $('#detail').innerHTML = x;
}
function alertCard(al) {
  const L = H.alertLevel(al), tags = H.alertTags(al);
  return `<details class="hzal" style="--c:${al.color}"><summary><b>${esc(al.event)}</b>${lv(L)}<span class="faint">until ${esc(fmt(al.expires))}</span>${tags.length ? `<span class="hztags">${esc(tags.join(' · '))}</span>` : ''}</summary>
    ${al.headline ? `<p><b>${esc(al.headline)}</b></p>` : ''}<pre class="hztext">${esc(al.description)}</pre>${al.instruction ? `<p class="hzins">${esc(al.instruction)}</p>` : ''}<p class="faint">${esc(al.sender || '')} · ${esc(al.areaDesc || '')}</p>
    <div class="btns"><button class="small" data-log="${esc(al.id)}">Log on an incident</button></div></details>`;
}
function severeExtra(a) {
  const day = (n, o) => `<button class="hzday${S.otlk.day === n ? ' on' : ''}" data-day="${n}" style="--c:${o?.cat ? H.SPC_CAT[o.cat].fill : '#3a4a5e'}"><span>Day ${n}</span><b>${o?.cat ? esc(o.cat === 'TSTM' ? 'Thunder' : H.SPC_CAT[o.cat].label) : 'None'}</b></button>`;
  const kinds = S.otlk.day === 3 ? [['cat', 'Categorical'], ['prob', 'Any severe']] : [['cat', 'Categorical'], ['torn', 'Tornado'], ['wind', 'Wind'], ['hail', 'Hail']];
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
$('#detail').addEventListener('change', (e) => { if (e.target.id === 'lsrH') { S.lsrHours = +e.target.value; grab('lsr', () => H.stormReports(S.info?.state ? [S.info.state] : [], S.lsrHours)).then(() => { assess(); render(); drawMap(); }); } });

// ── briefing and the log ────────────────────────────────────────────────
function briefText() {
  const i = S.info, t = new Date().toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', ...(i?.tz ? { timeZone: i.tz } : {}) });
  const L = [`Hazard briefing for ${i ? `${i.city}, ${i.state}${i.countyName ? ` (${i.countyName} County)` : ''}` : S.area.label}, within ${S.area.radius} miles, as of ${t}.`];
  const act = HAZ.filter(h => S.A[h.id]?.level > 0).sort((a, b) => S.A[b.id].level - S.A[a.id].level);
  if (!act.length) L.push('', 'No hazards above normal for the area.');
  for (const h of act) {
    const a = S.A[h.id];
    L.push('', `${h.label}: ${H.LEVELS[a.level].label.toLowerCase()}.`, ...a.alerts.map(x => `- ${x.text}`), ...a.lines.map(x => `- ${x}`));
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
  const names = { info: 'NWS point and county', alertsHere: 'NWS alerts for the area', alertsState: 'NWS alerts for the state', otlk1: 'SPC Day 1 outlook', otlk2: 'SPC Day 2 outlook', otlk3: 'SPC Day 3 outlook', watches: 'SPC watches (Iowa Mesonet)', mds: 'SPC mesoscale discussions (Iowa Mesonet)', lsr: 'NWS storm reports (Iowa Mesonet)', tropical: 'NHC storms (NOAA map services)', quakes: 'USGS earthquakes, M2.5+, past week', volcanoes: 'USGS volcanoes above normal', gauges: 'NWS river gauges (NWPS)', radarAt: 'NEXRAD radar mosaic (Iowa Mesonet)' };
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
  for (const s of ['otlk', 'warn', 'watch', 'md', 'lsr', 'cone', 'track', 'tcpt', 'tcww', 'tcarea', 'quake', 'volc', 'gauge', 'area']) map.addSource(s, { type: 'geojson', data: EMPTY });
  map.addLayer({ id: 'otlk', type: 'fill', source: 'otlk', paint: { 'fill-color': ['get', 'fill'], 'fill-opacity': 0.35 } }, before);
  map.addLayer({ id: 'otlk-l', type: 'line', source: 'otlk', paint: { 'line-color': ['get', 'stroke'], 'line-width': 1.2 } }, before);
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
const HAZ_GROUPS = ['otlk', 'warn', 'watch', 'md', 'lsr', 'tc', 'gauge', 'quake', 'volc'];
const preset = (h) => Object.fromEntries([...HAZ_GROUPS.map(id => [id, h.layers.includes(id)]), ['radar', !!h.radar]]);
const PRESET_ON = preset(hz(S.sel));
let LP = null;
function applyPreset() { if (!LP) return; for (const [id, on] of Object.entries(preset(hz(S.sel)))) LP.set(id, on); S.radar = LP.isOn('radar'); if (!S.radar) stopLoop(); }
const popLayers = ['warn', 'watch', 'md', 'lsr', 'quake', 'volc', 'gauge', 'tcpt', 'cone', 'otlk', 'tcarea', 'bd-city-fill'];
map.on('click', (e) => {
  if (S.place) { S.place = false; map.getCanvas().style.cursor = ''; $('#placing').classList.add('hidden'); setArea({ lat: +e.lngLat.lat.toFixed(4), lon: +e.lngLat.lng.toFixed(4), label: 'Picked on the map' }); return; }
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
  if (L === 'otlk') return `<b>${esc(p.LABEL2 || p.LABEL)}</b>`;
  return '';
}
function drawMap(fit = false) {
  if (!ready) return;
  const D = S.D;
  // Outlook for the severe view.
  const o = D[`otlk${S.otlk.day}`]?.[S.otlk.kind];
  map.getSource('otlk').setData(o ? { ...o, features: o.features.filter(f => f.geometry).sort((a, b) => (a.properties.DN || 0) - (b.properties.DN || 0)).map(f => /^CIG|SIGN/.test(f.properties.LABEL) ? { ...f, properties: { ...f.properties, fill: '#000000', stroke: '#000000' } } : f) } : EMPTY);
  // Warnings: polygons for the state, zone outlines for alerts covering the area.
  const ofHaz = (a) => S.sel === 'tsunami' ? a.hazard === 'tsunami' : a.hazard === S.sel;
  const pol = (D.alertsState || []).filter(a => a.geometry && ofHaz(a)).map(a => ({ type: 'Feature', geometry: a.geometry, properties: { event: a.event, color: a.color, expires: a.expires, tags: H.alertTags(a).join(', '), zone: false } }));
  const zon = (D.alertsHere || []).filter(a => !a.geometry && ofHaz(a)).flatMap(a => (a.zoneGeoms || []).map(g => ({ type: 'Feature', geometry: g, properties: { event: a.event, color: a.color, expires: a.expires, tags: H.alertTags(a).join(', '), zone: true } })));
  map.getSource('warn').setData({ type: 'FeatureCollection', features: [...zon, ...pol.sort((a, b) => H.alertLevel({ event: a.properties.event }) - H.alertLevel({ event: b.properties.event }))] });
  map.getSource('watch').setData(D.watches || EMPTY);
  map.getSource('md').setData(D.mds || EMPTY);
  map.getSource('lsr').setData({ type: 'FeatureCollection', features: (D.lsr?.features || []).filter(f => S.sel !== 'flood' || f.properties.kind === 'flood').map(f => ({ ...f, properties: { ...f.properties, color: H.LSR_COLOR[f.properties.kind] } })) });
  const T = D.tropical;
  map.getSource('cone').setData(T?.cones || EMPTY); map.getSource('track').setData(T?.tracks || EMPTY); map.getSource('tcpt').setData(T?.points || EMPTY); map.getSource('tcww').setData(T?.ww || EMPTY); map.getSource('tcarea').setData(T?.areas || EMPTY);
  const now = Date.now();
  map.getSource('quake').setData({ type: 'FeatureCollection', features: (D.quakes?.features || []).map(f => ({ ...f, properties: { ...f.properties, ageH: (now - f.properties.time) / 3600000 } })).sort((a, b) => a.properties.mag - b.properties.mag) });
  map.getSource('volc').setData({ type: 'FeatureCollection', features: (D.volcanoes?.features || []).map(f => ({ ...f, properties: { ...f.properties, hex: H.AVIATION[f.properties.color] || '#ccc' } })) });
  map.getSource('gauge').setData({ type: 'FeatureCollection', features: (D.gauges?.features || []).map(f => ({ ...f, properties: { ...f.properties, color: (H.FLOOD_CAT[f.properties.obsCat] || { color: '#7d8a9c' }).color } })) });
  const a = S.area;
  map.getSource('area').setData(a ? { type: 'FeatureCollection', features: [
    { type: 'Feature', properties: { k: 'pt' }, geometry: { type: 'Point', coordinates: [a.lon, a.lat] } },
    { type: 'Feature', properties: { k: 'r' }, geometry: { type: 'LineString', coordinates: circle(a.lat, a.lon, a.radius * 1609.344) } },
    ...(S.info?.countyGeom ? [{ type: 'Feature', properties: { k: 'county' }, geometry: S.info.countyGeom }] : []),
  ] } : EMPTY);
  LP?.apply();
  showRadar();
  renderMapbar(); renderLegend();
  if (fit && a) {
    const far = FAR[S.sel];
    const r = (far || Math.max(a.radius * 2, 120)) / 69;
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
  if (h.id === 'severe') {
    if (S.otlk.kind === 'cat') it.push(...Object.entries(H.SPC_CAT).map(([k, c]) => [c.fill, k === 'TSTM' ? 'Thunder' : c.label, '', 'otlk']));
    else it.push(['#000', 'Intensity group', '', 'otlk']);
    it.push(['#FFFF00', 'Tornado watch', 'ln', 'watch'], ['#DB7093', 'Severe watch', 'ln', 'watch'], ['#4cc9f0', 'Mesoscale discussion', 'ln', 'md'], [H.LSR_COLOR.tornado, 'Tornado report', '', 'lsr'], [H.LSR_COLOR.wind, 'Wind report', '', 'lsr'], [H.LSR_COLOR.hail, 'Hail report', '', 'lsr']);
  } else if (h.id === 'flood') it.push(...Object.values(H.FLOOD_CAT).map(c => [c.color, c.label]));
  else if (h.id === 'quake' || h.id === 'tsunami') it.push(['#ff3b5c', 'Past day'], ['#ff9f1c', 'Past 2 to 7 days'], ['#ffd166', 'Older']);
  else if (h.id === 'volcano') it.push(...Object.entries(H.AVIATION).map(([k, c]) => [c, `Aviation ${k.toLowerCase()}`]));
  else if (h.id === 'tropical') it.push(['#ffffff', 'Forecast cone'], ['#DC143C', 'Hurricane warning', 'ln'], ['#FF00FF', 'Hurricane watch', 'ln'], ['#B22222', 'Tropical storm warning', 'ln'], ['#ff9f1c', 'Outlook area']);
  it.push(['#ffffff', 'Your area', 'ln', 'area']);
  const shown = it.filter(([, , , g]) => !g || !LP || LP.isOn(g));
  $('#legend').classList.toggle('hidden', !shown.length);
  $('#legend').innerHTML = shown.map(([c, t, k]) => `<span><i${k ? ' class="solid"' : ''} style="${k ? `border-top-color:${c}` : `background:${c}`}"></i>${esc(t)}</span>`).join('');
}

// ── start ───────────────────────────────────────────────────────────────
S.area = loadArea();
renderAll();
refresh(true);
setInterval(() => { if (!document.hidden) refresh(); }, REFRESH_MS);
document.addEventListener('visibilitychange', () => { if (!document.hidden && S.updated && Date.now() - Date.parse(S.updated) > REFRESH_MS) refresh(); });
