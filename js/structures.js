// Structures page: load the appraisal district's GIS export (CSV or GeoJSON)
// into this browser, share it with the agency, and find structures on a map.
// Owner names are dropped while the file is read (structlib.parseFile) and are
// never stored or shown. Reference data: no exercise flag.
/* global maplibregl */
import { esc } from './store.js';
import * as R from './rolelib.js';
import { mountShell } from './shell.js';
import * as C from './cloud.js';
import { buildStyle } from './mapview.js';
import { USES, FIELDS, parseFile, makeIndex, search, staleness, stats, toCsv, loadAll, saveAll, pullCloud, pushCloud } from './structlib.js';

mountShell({ module: 'structures' });
const $ = (s, r = document) => r.querySelector(s);
const S = { rows: [], meta: null, idx: null, pos: new Map(), user: null, list: [], cur: null, cloudErr: '', pend: null, busy: false, prog: null, sel: null };
const USE = Object.fromEntries(USES.map(u => [u.id, u]));
const canEdit = () => R.canEdit(S.cur, 'damage');
const member = () => !!S.cur && S.cur.role !== 'partner';
const money = (v) => `$${Math.round(+v || 0).toLocaleString('en-US')}`;
const big = (v) => v >= 1e9 ? `$${(v / 1e9).toFixed(2)} billion` : v >= 1e6 ? `$${(v / 1e6).toFixed(1)} million` : money(v);
const n0 = (v) => (+v || 0).toLocaleString('en-US');
const day = (t) => { const d = new Date(t); return Number.isFinite(+d) ? d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : 'unknown date'; };
const ago = (d) => d == null ? '' : d === 0 ? 'today' : d === 1 ? '1 day ago' : d < 60 ? `${d} days ago` : d < 730 ? `${Math.round(d / 30.4)} months ago` : `${(d / 365).toFixed(1)} years ago`;
function toast(msg, err, ms = 5000) { const t = $('#toast'); t.textContent = msg; t.classList.toggle('err', !!err); t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), ms); }
function download(name, text) { const u = URL.createObjectURL(new Blob([text], { type: 'text/csv' })); const l = document.createElement('a'); l.href = u; l.download = name; l.click(); setTimeout(() => URL.revokeObjectURL(u), 2000); }
const useChips = (byUse) => `<div class="stuse">${USES.filter(u => byUse[u.id]).map(u => `<span class="chip"><i style="background:${u.color}"></i>${esc(u.label)} ${n0(byUse[u.id])}</span>`).join('')}</div>`;

function setRows(rows, meta) {
  S.rows = rows || []; S.meta = meta || null; S.idx = makeIndex(S.rows); S.pos = new Map(S.rows.map((s, i) => [s.id, i])); S.sel = null;
  $('#q').value = ''; $('#res').innerHTML = ''; $('#rec').innerHTML = '';
  renderCopy(); renderSum(); drawMap(true);
}

// ── who and which copy ──────────────────────────────────────────────────
async function loadCloud() {
  S.cloudErr = '';
  try {
    S.user = await C.user();
    if (S.user) { S.list = await C.myAgencies(); S.cur = C.pickAgency(S.list); } else { S.list = []; S.cur = null; }
  } catch (e) { S.cloudErr = e.message; S.user = null; S.cur = null; }
  renderWho(); renderCopy(); renderPreview();
}
function renderWho() {
  let h;
  if (S.cloudErr) h = `<p class="cloff">Cannot reach the shared server: ${esc(S.cloudErr)}. This device's copy still works.</p>`;
  else if (!S.user) h = '<div class="clsec"><p>Not signed in. Sign in on the <a href="agencies.html">Agencies</a> page to load your agency\'s copy or share a file with your agency. You can still import a file to this device.</p></div>';
  else if (!S.cur) h = `<div class="clsec"><p>You are signed in as ${esc(S.user.email)} but not active in an agency yet. Ask to join on the <a href="agencies.html">Agencies</a> page.</p></div>`;
  else if (S.cur.role === 'partner') h = '<div class="clsec"><p>Partner accounts do not see the agency\'s structure list. You can still import a file to this device.</p></div>';
  else {
    const act = S.list.filter(m => m.status === 'active' && m.role !== 'partner');
    h = `<div class="clwho" style="margin:0 0 10px">${act.length > 1 ? `<label>Working as<select id="curAg">${act.map(m => `<option value="${m.agency_id}"${m.agency_id === S.cur.agency_id ? ' selected' : ''}>${esc(m.agency.name)}</option>`).join('')}</select></label>` : `<b>${esc(S.cur.agency.name)}</b>`}<span class="meta">${esc(S.cur.role)} · ${esc(S.user.email)}</span><button class="small ghost" id="bReload">Refresh</button></div>`;
  }
  $('#who').innerHTML = h;
}
function sizeNote() {
  if (!S.rows.length) return '';
  const sample = S.rows.slice(0, 300), bytes = JSON.stringify(sample).length / sample.length * S.rows.length;
  return `About ${bytes > 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1e3))} KB`} in this browser's storage (IndexedDB).`;
}
function renderCopy() {
  const m = S.meta, have = S.rows.length > 0, st = staleness(m);
  const agName = (id) => S.list.find(x => x.agency_id === id)?.agency?.name || m?.agencyName || 'your agency';
  let h = '<div class="evh"><h2>Copy in use</h2></div><div class="stcopy">';
  if (!have) h += `<p><b>No structures on this device yet.</b> Import the appraisal district's file below${member() ? ', or load your agency\'s copy' : ''}.</p>`;
  else {
    h += m?.fromCloud
      ? `<p><b>In use: ${esc(agName(m.agencyId))}'s shared copy</b>, ${n0(S.rows.length)} structures${m.source ? ` from ${esc(m.source)}` : ''}.</p><p class="meta">Loaded to the server ${esc(day(m.loadedAt))} (${ago(st.days)})${m.pulledAt ? `. Copied to this device ${esc(day(m.pulledAt))}` : ''}.</p>`
      : `<p><b>In use: this device's copy</b>, ${n0(S.rows.length)} structures${m?.source ? ` from ${esc(m.source)}` : ''}.</p><p class="meta">Imported ${esc(day(m?.loadedAt))} (${ago(st.days)}). Not shared with your agency${canEdit() ? ' yet' : ''}.</p>`;
    h += `<p class="meta">${sizeNote()} The shared copy is kept on your agency's server.</p>`;
    if (st.stale) h += '<div class="stwarn bad"><b>Older than a year.</b> Appraisal values change every year. Load the new export.</div>';
  }
  if (S.prog) h += `<div class="stprog"><span>${esc(S.prog.label)}</span><progress max="${S.prog.max || 1}" value="${S.prog.val || 0}"></progress></div>`;
  const b = [];
  if (member()) b.push(`<button class="small" id="bPull"${S.busy ? ' disabled' : ''}>Load my agency's copy</button>`);
  if (have && canEdit() && !m?.fromCloud) b.push(`<button class="small primary" id="bShare"${S.busy ? ' disabled' : ''}>Share with my agency</button>`);
  if (have) b.push('<button class="small" id="bCsv">CSV</button>', `<button class="small ghost danger" id="bClear"${S.busy ? ' disabled' : ''}>Clear this device's copy</button>`);
  if (have && S.user && member() && !canEdit() && !m?.fromCloud) h += '<p class="hint">Only admins and editors can share a file with the agency.</p>';
  if (!S.user && have && !m?.fromCloud) h += '<p class="hint">Sign in as an admin or editor to share this list with your agency.</p>';
  h += b.length ? `<div class="btns">${b.join('')}</div>` : '';
  $('#copy').innerHTML = `${h}</div>`;
}
function renderSum() {
  if (!S.rows.length) { $('#sum').innerHTML = ''; return; }
  const s = stats(S.rows), withVal = S.rows.filter(r => r.value > 0).length;
  const box = (n, l, tip = '') => `<div class="clsec"${tip ? ` title="${esc(tip)}"` : ''}><b>${n}</b><span>${esc(l)}</span></div>`;
  $('#sum').innerHTML = `<div class="vsum stsum">${box(n0(s.count), 'Structures')}${box(big(s.value), 'Total improvement value', money(s.value))}${box(n0(s.byUse.residential || 0), 'Residential')}${box(n0(s.byUse.mobile_home || 0), 'Mobile homes')}${box(n0(s.count - withVal), 'With no value')}</div>${useChips(s.byUse)}`;
}

// ── import ──────────────────────────────────────────────────────────────
async function readFile(f) {
  if (!f) return;
  try {
    const text = await f.text();
    const res = parseFile(text, f.name);
    S.pend = { text, name: f.name, res };
  } catch (e) { S.pend = null; toast(e.message || 'Could not read that file.', true, 8000); }
  renderPreview();
}
function remap() {
  const P = S.pend; if (!P) return;
  const mapping = {}; for (const f of FIELDS) mapping[f.id] = $(`#m_${f.id}`)?.value ?? '';
  try { P.res = parseFile(P.text, P.name, mapping); } catch (e) { toast(e.message, true); }
  renderPreview();
}
function renderPreview() {
  const P = S.pend, box = $('#preview');
  if (!P) { box.innerHTML = ''; return; }
  const R = P.res, s = stats(R.rows), geo = R.kind === 'geojson';
  const combos = [...new Set(Object.values(R.guessed).concat(Object.values(R.mapping)).filter(v => v.includes(' + ')))];
  const sel = (f) => { const cur = R.mapping[f.id] || ''; const all = [...combos, ...R.columns];
    return `<label>${esc(f.label)}${geo && (f.id === 'lat' || f.id === 'lon') ? ' (if no geometry)' : ''}<select id="m_${f.id}" data-map>${['', ...all].map(c => `<option value="${esc(c)}"${c === cur ? ' selected' : ''}>${c ? esc(c) : '(none)'}</option>`).join('')}</select></label>`; };
  const warn = [];
  if (!R.rows.length) warn.push(`<div class="stwarn bad">No structures with a location. ${geo ? 'The features need Point or Polygon geometry in longitude and latitude.' : 'Pick the latitude and longitude columns.'} Coordinates must be latitude and longitude in degrees, not state plane feet.</div>`);
  if (!R.mapping.value) warn.push('<div class="stwarn">No improvement value column picked. Pick it above, or every value will be $0. Use improvement value, not market or land value.</div>');
  else if (/mkt|market|land|appr|total|tot/i.test(R.mapping.value) && !/imp/i.test(R.mapping.value)) warn.push(`<div class="stwarn">${esc(R.mapping.value)} may not be the improvement value. Damage estimates use improvement value, not market or land value.</div>`);
  if (!R.mapping.address) warn.push('<div class="stwarn">No address column picked.</div>');
  const sample = R.rows.slice(0, 5);
  box.innerHTML = `<h3 style="margin:12px 0 4px">${esc(P.name)}</h3>
    <p class="meta"><b>${n0(R.rows.length)}</b> structures read. ${R.skipped ? `<b>${n0(R.skipped)}</b> skipped with no valid location. ` : ''}Total improvement value ${big(s.value)}.</p>
    ${useChips(s.byUse)}
    <div class="stwarn"><b>Owner names are dropped and never stored.</b> ${R.dropped.length ? `Left out of this file: ${R.dropped.map(esc).join(', ')}.` : 'No owner or name columns were found in this file.'}</div>
    ${warn.join('')}
    <p class="hint">Check the columns. Change any that were guessed wrong; the counts update.</p>
    <div class="stmapgrid">${FIELDS.map(sel).join('')}</div>
    ${sample.length ? `<div class="clscroll stsample"><table class="cltab"><tr><th>Property ID</th><th>Address</th><th>City</th><th class="num">Value</th><th>Built</th><th>Use</th></tr>${sample.map(r => `<tr><td>${esc(r.propId)}</td><td>${esc(r.address)}</td><td>${esc(r.city)}</td><td class="num">${money(r.value)}</td><td>${r.yearBuilt ?? ''}</td><td>${esc(USE[r.use].label)}</td></tr>`).join('')}</table></div>` : ''}
    <div class="btns"><button class="primary small" id="bSave"${R.rows.length && !S.busy ? '' : ' disabled'}>Save to this device</button>${canEdit() ? `<button class="small" id="bSaveShare"${R.rows.length && !S.busy ? '' : ' disabled'}>Save and share with my agency</button>` : ''}<button class="small ghost" id="bCancel">Cancel</button></div>
    ${canEdit() ? `<p class="hint">Sharing replaces ${esc(S.cur.agency.name)}'s shared copy for everyone in the agency.</p>` : ''}`;
}
async function saveImport(share) {
  const P = S.pend; if (!P || !P.res.rows.length || S.busy) return;
  if (S.rows.length && !confirm(`Replace this device's copy of ${n0(S.rows.length)} structures with ${n0(P.res.rows.length)} from ${P.name}?`)) return;
  S.busy = true;
  try {
    const meta = { loadedAt: new Date().toISOString(), source: P.name, count: P.res.rows.length, fromCloud: false };
    await saveAll(P.res.rows, meta);
    S.pend = null; $('#file').value = ''; renderPreview();
    setRows(P.res.rows, meta);
    toast(`${n0(meta.count)} structures saved to this device.`);
  } catch (e) { toast(e.message, true, 8000); S.busy = false; renderPreview(); return; }
  S.busy = false; renderCopy();
  if (share) await share_();
}
async function share_() {
  if (!canEdit() || !S.rows.length || S.busy) return;
  if (!confirm(`Share ${n0(S.rows.length)} structures with ${S.cur.agency.name}? This replaces the agency's shared copy for everyone.`)) return;
  S.busy = true; S.prog = { label: 'Sending to the server...', max: S.rows.length, val: 0 }; renderCopy();
  try {
    const n = await pushCloud(S.cur.agency_id, S.rows, S.meta?.source || '', (done, total) => { S.prog = { label: `Sent ${n0(done)} of ${n0(total)}`, max: total, val: done }; renderCopy(); });
    const meta = { ...S.meta, loadedAt: new Date().toISOString(), pulledAt: new Date().toISOString(), fromCloud: true, agencyId: S.cur.agency_id, agencyName: S.cur.agency.name };
    await saveAll(S.rows, meta); S.meta = meta;
    toast(`${n0(n)} structures shared with ${S.cur.agency.name}.`);
  } catch (e) { toast(`Not shared: ${e.message}`, true, 10000); }
  S.busy = false; S.prog = null; renderCopy(); renderPreview();
}
async function pull() {
  if (!member() || S.busy) return;
  if (S.rows.length && !S.meta?.fromCloud && !confirm(`Replace this device's copy (${n0(S.rows.length)} structures from ${S.meta?.source || 'a file'}) with your agency's shared copy?`)) return;
  S.busy = true; S.prog = { label: 'Loading from the server...', max: 0, val: 0 }; renderCopy();
  try {
    const { rows, meta } = await pullCloud(S.cur.agency_id, (n) => { S.prog = { label: `Loaded ${n0(n)}`, max: 0, val: 0 }; renderCopy(); });
    if (!rows.length) toast(`${S.cur.agency.name} has no shared structure list yet.${canEdit() ? ' Import a file and share it.' : ' Ask an admin or editor to share one.'}`, true, 8000);
    else { meta.agencyName = S.cur.agency.name; setRows(rows, meta); toast(`${n0(rows.length)} structures loaded from ${S.cur.agency.name}.`); }
  } catch (e) { toast(`Not loaded: ${e.message}`, true, 10000); }
  S.busy = false; S.prog = null; renderCopy();
}
async function clearCopy() {
  if (!S.rows.length || S.busy) return;
  if (!confirm(`Clear this device's copy of ${n0(S.rows.length)} structures? ${S.meta?.fromCloud ? 'The shared copy on the server is not changed.' : 'It has not been shared, so you would need the file to load it again.'}`)) return;
  try { await saveAll([], null); setRows([], null); toast('This device\'s copy is cleared.'); } catch (e) { toast(e.message, true); }
}

// ── map ─────────────────────────────────────────────────────────────────
let map = null, mapReady = false, popup = null;
const EMPTY = { type: 'FeatureCollection', features: [] };
try {
  map = new maplibregl.Map({ container: 'map', style: buildStyle('dark'), center: [-96.3, 32.6], zoom: 9, attributionControl: { compact: true } });
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
  map.addControl(new maplibregl.ScaleControl({ unit: 'imperial' }), 'bottom-right');
  map.on('load', () => {
    map.addSource('st', { type: 'geojson', data: EMPTY, buffer: 0, tolerance: 0 });
    map.addSource('stsel', { type: 'geojson', data: EMPTY });
    map.addLayer({ id: 'st', type: 'circle', source: 'st', paint: {
      'circle-color': ['match', ['get', 'u'], ...USES.flatMap(u => [u.id, u.color]), '#9fb0c3'],
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, 1.2, 12, 2.5, 15, 4.5, 18, 8],
      'circle-opacity': 0.85,
      'circle-stroke-color': '#04070b', 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 12, 0, 15, 1] } });
    map.addLayer({ id: 'stsel', type: 'circle', source: 'stsel', paint: { 'circle-radius': 10, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2.5 } });
    map.on('click', 'st', (e) => { const f = e.features?.[0]; if (f) pick(+f.properties.i, false); });
    map.on('mouseenter', 'st', () => { map.getCanvas().style.cursor = 'pointer'; });
    map.on('mouseleave', 'st', () => { map.getCanvas().style.cursor = ''; });
    mapReady = true; drawMap(true);
  });
} catch (e) { $('#map').parentElement.innerHTML = `<p class="cloff" style="padding:12px">The map could not start: ${esc(e.message)}. Search still works.</p>`; }

function drawMap(fit) {
  renderLegend();
  if (!mapReady) return;
  const R = S.rows, feats = new Array(R.length);
  for (let i = 0; i < R.length; i++) feats[i] = { type: 'Feature', geometry: { type: 'Point', coordinates: [R[i].lon, R[i].lat] }, properties: { i, u: R[i].use } };
  map.getSource('st').setData({ type: 'FeatureCollection', features: feats });
  map.getSource('stsel').setData(EMPTY);
  if (popup) { popup.remove(); popup = null; }
  if (fit && R.length) {
    let a = 180, b = 90, c = -180, d = -90;
    for (const s of R) { if (s.lon < a) a = s.lon; if (s.lat < b) b = s.lat; if (s.lon > c) c = s.lon; if (s.lat > d) d = s.lat; }
    map.fitBounds([[a, b], [c, d]], { padding: 30, maxZoom: 15, duration: 0 });
  }
}
function renderLegend() {
  const s = stats(S.rows);
  $('#legend').innerHTML = S.rows.length ? USES.filter(u => s.byUse[u.id]).map(u => `<span><i class="dot" style="background:${u.color}"></i>${esc(u.label)}</span>`).join('') : '<span>No structures loaded</span>';
}
function recHtml(s) {
  return `<div class="clsec strec"><div class="evh"><h2>Structure</h2><button class="small ghost" id="bRecClose">Close</button></div><table class="cltab">
    <tr><td>Address</td><td><b>${esc(s.address || 'No address')}</b></td></tr><tr><td>City</td><td>${esc(s.city)}</td></tr>
    <tr><td>Property ID</td><td>${esc(s.propId)}</td></tr><tr><td>Improvement value</td><td>${money(s.value)}</td></tr>
    <tr><td>Year built</td><td>${s.yearBuilt ?? 'Not recorded'}</td></tr><tr><td>Use</td><td>${esc(USE[s.use]?.label || 'Other')}</td></tr>
    <tr><td>Location</td><td>${s.lat.toFixed(6)}, ${s.lon.toFixed(6)}</td></tr></table></div>`;
}
function pick(i, fly = true) {
  const s = S.rows[i]; if (!s) return;
  S.sel = i; $('#res').innerHTML = ''; $('#rec').innerHTML = recHtml(s);
  if (!mapReady) return;
  map.getSource('stsel').setData({ type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [s.lon, s.lat] }, properties: {} }] });
  if (popup) popup.remove();
  popup = new maplibregl.Popup({ maxWidth: '260px', offset: 10 }).setLngLat([s.lon, s.lat]).setHTML(`<div class="stpop"><b>${esc(s.address || 'No address')}</b>${esc(s.city)}<br>Property ID ${esc(s.propId || 'none')}<br>${money(s.value)} improvement value<br>${s.yearBuilt ? `Built ${s.yearBuilt} · ` : ''}${esc(USE[s.use]?.label || 'Other')}</div>`).addTo(map);
  if (fly) map.flyTo({ center: [s.lon, s.lat], zoom: Math.max(map.getZoom(), 17), duration: 600 });
}
function runSearch() {
  const q = $('#q').value.trim();
  if (!q) { $('#res').innerHTML = ''; return; }
  if (!S.rows.length) { $('#res').innerHTML = '<p>No structures loaded yet.</p>'; return; }
  const L = search(S.idx, q, 10);
  $('#res').innerHTML = L.length ? L.map(s => `<button data-pick="${S.pos.get(s.id)}">${esc(s.address || 'No address')}${s.city ? `, ${esc(s.city)}` : ''}<span>${esc(s.propId)} · ${money(s.value)}</span></button>`).join('') : '<p>No match.</p>';
}

// ── events ──────────────────────────────────────────────────────────────
document.addEventListener('click', (e) => {
  const t = e.target, id = t.id;
  if (id === 'bReload') return loadCloud();
  if (id === 'bSave') return saveImport(false);
  if (id === 'bSaveShare') return saveImport(true);
  if (id === 'bCancel') { S.pend = null; $('#file').value = ''; return renderPreview(); }
  if (id === 'bShare') return share_();
  if (id === 'bPull') return pull();
  if (id === 'bClear') return clearCopy();
  if (id === 'bCsv') return download(`structures_${new Date().toISOString().slice(0, 10)}.csv`, toCsv(S.rows));
  if (id === 'bRecClose') { $('#rec').innerHTML = ''; S.sel = null; if (mapReady) map.getSource('stsel').setData(EMPTY); if (popup) { popup.remove(); popup = null; } return; }
  const p = t.closest('[data-pick]'); if (p) return pick(+p.dataset.pick);
  if (!t.closest('.stsearch')) $('#res').innerHTML = '';
});
document.addEventListener('change', (e) => {
  const t = e.target;
  if (t.id === 'file') return readFile(t.files?.[0]);
  if (t.matches('[data-map]')) return remap();
  if (t.id === 'curAg') { C.setAgency(t.value); loadCloud(); }
});
let qT = 0;
$('#q').addEventListener('input', () => { clearTimeout(qT); qT = setTimeout(runSearch, 120); });
$('#q').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); clearTimeout(qT); runSearch(); $('#res button')?.click(); }
  if (e.key === 'Escape') $('#res').innerHTML = '';
});

renderCopy(); renderLegend();
loadAll().then(({ rows, meta }) => setRows(rows, meta));
try { C.onAuth((ev) => { if (ev === 'SIGNED_IN' || ev === 'SIGNED_OUT') loadCloud(); }); } catch { /* reported by loadCloud */ }
loadCloud();
