// Public Works (ESF 3): public infrastructure damage by FEMA Public Assistance
// category against the county threshold, building safety placards, and
// debris sites and load tickets, on one map. Changes go on the incident log.
import * as store from './store.js';
import { esc } from './store.js';
import { mountShell } from './shell.js';
import { currentUser, setCurrentUser, directory, positionOf } from './messaging.js';
import { buildStyle } from './mapview.js';
import { when } from './when.js';
import { addBoundaries, BOUNDARY_GROUPS, layerPanel } from './maplayers.js';
import { PA_CATS, SITE_STATUS, PLACARDS, EVALS, DEBRIS, paTotals, threshold, indicatorFor, money, placardTally, loadCY, debrisTotals, statusText,
  FHWA_NOTE, ASSET_KINDS, UNITS, ASSET_FIELDS, COST_AGE_TEXT, assetReplacement, costAge, damageEstimate, siteFromAsset, guessMap, assetsFromRows, assetRows } from './pwlib.js';
import { parseCSV, autoSync } from './facilities.js';
import { ESTIMATE } from './debrisest.js';
import { attachAddFacility } from './addfacility.js';

mountShell({ module: 'publicworks' });
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const S = { inc: null, tab: 'pa', form: null, edit: null, open: null, place: null, draft: null, asset: null, imp: null };
const PERM = Object.fromEntries(Object.entries(PA_CATS).filter(([, v]) => v.work === 'permanent'));
const assets = () => store.list('pwassets').sort((a, b) => String(a.name).localeCompare(String(b.name)));
function toast(msg, err, ms = 4500) { const t = $('#toast'); t.innerHTML = msg; t.classList.toggle('err', !!err); t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), ms); }
const me = () => currentUser();
const needMe = () => { if (me()) return true; toast('Type your name in "You are" first, so the entry is credited to you.', true); $('#me').focus(); return false; };
const incs = () => store.list('incidents').sort((a, b) => (a.status === 'closed') - (b.status === 'closed') || b.updatedAt.localeCompare(a.updatedAt));
const inc = () => S.inc && store.get('incidents', S.inc);
const now = () => new Date().toISOString();
function download(name, text, type) { const u = URL.createObjectURL(new Blob([text], { type })); const l = document.createElement('a'); l.href = u; l.download = name; l.click(); setTimeout(() => URL.revokeObjectURL(u), 2000); }
const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
const fileBase = () => (inc()?.name || 'incident').replace(/[^\w-]+/g, '_');
const of = (col) => S.inc ? store.list(col, x => x.incidentId === S.inc).sort((a, b) => a.n - b.n) : [];
const nextN = (col) => store.list(col, x => x.incidentId === S.inc).length + 1;
function log(text, extra = {}) { store.put('log', { incidentId: S.inc, kind: 'action', text, at: now(), from: me() || '', fromPosition: positionOf(me(), S.inc) || '', auto: true, esf: 3, exercise: !!inc()?.exercise, ...extra }); }
const cy = (n) => `${Math.round(n).toLocaleString('en-US')} CY`;
const EMPTY = { type: 'FeatureCollection', features: [] };

// ── counties (Census 2020 population, from TIGERweb) ─────────────────────
const CTY_URL = 'https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/tigerWMS_Census2020/MapServer/82/query?where=STATE%3D%2748%27&outFields=BASENAME,COUNTY,POP100&returnGeometry=false&orderByFields=BASENAME&f=json';
let COUNTIES = null;
try { COUNTIES = JSON.parse(localStorage.getItem('emt:txCounties') || 'null'); } catch { /* none */ }
async function loadCounties() {
  if (COUNTIES?.length) return COUNTIES;
  try {
    const r = await fetch(CTY_URL); const j = await r.json();
    COUNTIES = j.features.map(f => ({ code: f.attributes.COUNTY, name: f.attributes.BASENAME, population: f.attributes.POP100 }));
    try { localStorage.setItem('emt:txCounties', JSON.stringify(COUNTIES)); } catch { /* full */ }
  } catch { COUNTIES = []; }
  renderPA(); return COUNTIES;
}
const county = () => (COUNTIES || []).find(c => c.code === store.settings().pwCounty) || null;

// ── render ──────────────────────────────────────────────────────────────
function renderIncidents() {
  const list = incs();
  $('#inc').innerHTML = list.length ? list.map(i => `<option value="${i.id}"${i.id === S.inc ? ' selected' : ''}>${esc(i.name || 'Untitled incident')}${i.exercise ? ' (exercise)' : ''}${i.status === 'closed' ? ' (closed)' : ''}</option>`).join('') : '<option value="">No incidents yet</option>';
  if (!list.some(i => i.id === S.inc)) S.inc = list[0]?.id || null;
  $('#me').value = me() || '';
  $('#dirNames').innerHTML = directory().names.map(n => `<option>${esc(n)}</option>`).join('');
}
function render() {
  if (!S.inc) { for (const id of ['thr', 'sites', 'insps', 'dsites', 'loads', 'bTally', 'dTally']) $(`#${id}`).innerHTML = ''; $('#thr').innerHTML = '<p class="hint">Create an incident on the <a href="ops.html">Incident Log</a> first. The Inventory tab works without one.</p>'; renderInv(); drawMap(); return; }
  renderPA(); renderBld(); renderDeb(); renderInv(); drawMap();
}
function pill(c, label) { return `<span class="ast" style="border-color:${c};color:${c}">${esc(label)}</span>`; }
function renderPA() {
  if (!S.inc) return;
  const sites = of('pwsites'), p = paTotals(sites), c = county(), t = threshold({ total: p.total, population: c?.population, startedAt: inc()?.startedAt || inc()?.createdAt });
  $('#tnPa').textContent = sites.length ? `(${sites.length})` : '';
  const ind = indicatorFor(inc()?.startedAt || inc()?.createdAt);
  const bar = t.county ? Math.min(100, t.pct * 100) : 0;
  $('#thr').innerHTML = `<div class="pwthrh"><div><span class="pwbig">${money(p.total)}</span><span class="faint"> estimated, ${p.n} site${p.n === 1 ? '' : 's'}${p.noEstimate ? `, ${p.noEstimate} without an estimate` : ''}</span></div>
      <label class="inl">County<select id="cty"><option value="">${COUNTIES ? 'Pick your county' : 'Loading counties…'}</option>${(COUNTIES || []).map(x => `<option value="${x.code}"${x.code === c?.code ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label></div>
    ${t.county ? `<div class="pwbar${t.pct >= 1 ? ' over' : ''}"><i style="width:${bar}%"></i></div>
      <p class="meta">${Math.round(t.pct * 100)}% of the ${esc(c.name)} County indicator: ${money(t.county)} (${c.population.toLocaleString('en-US')} people, 2020 census, x $${t.ind.county.toFixed(2)}). Texas statewide indicator: ${money(t.state)}.</p>`
      : c && !ind ? '<p class="meta">This incident started before the indicators in this toolkit (October 1, 2025). Check FEMA\'s notice for that year.</p>' : '<p class="meta">Pick your county to compare the estimate with its FEMA per capita indicator.</p>'}
    <p class="meta">FEMA PA: emergency work (A, B) ${money(p.emergency)} · permanent work (C to G) ${money(p.permanent)}</p>
    ${p.fhwa.n ? `<p class="pwfhwa"><span class="ast fhwa">FHWA ER</span> <b>${money(p.fhwa.cost)}</b> on ${p.fhwa.n} federal-aid highway site${p.fhwa.n === 1 ? '' : 's'}, not in the FEMA PA total above. <span class="faint">${esc(FHWA_NOTE)}</span></p>` : ''}`;
  const rows = Object.entries(PA_CATS).filter(([k]) => p.by[k].n);
  if (rows.length) $('#thr').innerHTML += `<div class="pwcats">${rows.map(([k, v]) => `<span><b>${k}</b> ${esc(v.label)} <em>${money(p.by[k].cost)}</em></span>`).join('')}</div>`;
  $('#sites').innerHTML = sites.map(siteCard).join('') || '<p class="hint">No sites yet. Add each damaged public road, bridge, building, park or utility with its category and a cost estimate.</p>';
}
function siteCard(s) {
  const on = S.open === s.id, st = SITE_STATUS[s.status] || SITE_STATUS.reported, cat = PA_CATS[s.cat];
  return `<div class="ccard${on ? ' on' : ''}${s.status === 'done' ? ' re' : ''}" style="--c:${st.color}" data-open="${s.id}">
    <div class="ch"><span class="an">${esc(s.cat || '?')}</span><div class="am"><b>${s.exercise ? '<span class="pwex">EX</span> ' : ''}${esc(s.name)}${s.federalAid ? ' <span class="ast fhwa">FHWA ER</span>' : ''}</b><span>${esc(cat?.label || '')}${s.owner ? ` · ${esc(s.owner)}` : ''}${+s.estimate ? ` · ${money(+s.estimate)}` : ' · no estimate'}${s.lat == null ? ' · not on map' : ''}</span></div>${pill(st.color, st.label)}</div>
    ${on ? `<div class="cd">${s.desc ? `<p>${esc(s.desc)}</p>` : ''}
      ${s.assetId ? `<p class="meta">From inventory${store.get('pwassets', s.assetId) ? '' : ' (asset since removed)'}: ${+s.damagedQty ? `${esc(s.damagedQty)} ${esc(s.unit || '')} damaged x ${money(+s.unitCost || 0)}/${esc(s.unit || 'unit')}` : +s.damagedPct ? `${esc(s.damagedPct)}% of replacement cost` : 'no damaged quantity given'}${s.costDate ? ` (${esc(s.costDate)} cost)` : ''}</p>` : ''}
      ${s.federalAid ? '<p class="meta">Federal-aid highway: repairs go to FHWA Emergency Relief, not FEMA PA. Left out of the FEMA PA total.</p>' : ''}
      <p class="meta">${esc(cat?.work === 'emergency' ? 'Emergency work' : 'Permanent work')}${s.insured ? ' · insured' : ''} · reported ${esc(when(s.reportedAt))}${s.reportedBy ? ` by ${esc(s.reportedBy)}` : ''}</p>
      <div class="btns">${Object.entries(SITE_STATUS).filter(([k]) => k !== s.status).map(([k, v]) => `<button class="small" data-sst="${k}">${esc(v.label)}</button>`).join('')}<button class="small" data-edit="site">Edit</button></div></div>` : ''}</div>`;
}
function renderBld() {
  if (!S.inc) return;
  const all = of('pwinsp'), t = placardTally(all), f = $('#bFilter').value;
  $('#tnBld').textContent = all.length ? `(${all.length})` : '';
  $('#bTally').innerHTML = ['unsafe', 'restricted', 'inspected', 'pending'].map(k => `<span class="t${k === 'unsafe' && t.unsafe ? ' hot' : ''}" style="--c:${PLACARDS[k].color}"><b>${t[k]}</b> ${esc(PLACARDS[k].label.toLowerCase())}</span>`).join('');
  const L = all.filter(i => !f || i.placard === f).sort((a, b) => ['unsafe', 'restricted', 'pending', 'inspected'].indexOf(a.placard) - ['unsafe', 'restricted', 'pending', 'inspected'].indexOf(b.placard) || b.n - a.n);
  $('#insps').innerHTML = L.map(inspCard).join('') || `<p class="hint">${all.length ? 'None with that placard.' : 'No buildings yet. Add each one evaluated, or one waiting for an inspector.'}</p>`;
}
function inspCard(i) {
  const on = S.open === i.id, P = PLACARDS[i.placard] || PLACARDS.pending;
  return `<div class="ccard${on ? ' on' : ''}" style="--c:${P.color}" data-open="${i.id}">
    <div class="ch"><span class="an">B${i.n}</span><div class="am"><b>${esc(i.addr || 'No address')}</b><span>${esc(i.use || '')}${i.eval ? ` · ${esc(EVALS[i.eval] || i.eval)}` : ''}${i.inspector ? ` · ${esc(i.inspector)}` : ''}${i.inspectedAt ? ` · ${esc(when(i.inspectedAt))}` : ''}</span></div>${pill(P.color, P.label)}</div>
    ${on ? `<div class="cd"><p class="meta">${esc(P.means)}.</p>${i.restrict ? `<p><b>Restrictions:</b> ${esc(i.restrict)}</p>` : ''}${i.note ? `<p class="meta">${esc(i.note)}</p>` : ''}
      <div class="btns">${['inspected', 'restricted', 'unsafe'].filter(k => k !== i.placard).map(k => `<button class="small" data-plc="${k}" style="border-left:3px solid ${PLACARDS[k].color}">Post ${esc(PLACARDS[k].label.toLowerCase())}</button>`).join('')}<button class="small" data-edit="insp">Edit</button></div></div>` : ''}</div>`;
}
function renderDeb() {
  if (!S.inc) return;
  const ds = of('debrissites'), L = of('debrisloads'), d = debrisTotals(L, ds);
  $('#tnDeb').textContent = d.total ? `(${cy(d.total)})` : '';
  $('#dTally').innerHTML = `<span class="t" style="--c:#ff9f1c"><b>${Math.round(d.total).toLocaleString('en-US')}</b> CY hauled</span><span class="t" style="--c:#4cc9f0"><b>${d.loads}</b> loads</span>${Object.entries(d.byType).filter(([, v]) => v).map(([k, v]) => `<span class="t" style="--c:${DEBRIS[k].color}"><b>${Math.round(v).toLocaleString('en-US')}</b> ${esc(DEBRIS[k].label.toLowerCase())}</span>`).join('')}`;
  $('#dsites').innerHTML = d.sites.map(s => { const on = S.open === s.id, hot = s.full != null && s.full >= 0.8;
    return `<div class="ccard${on ? ' on' : ''}${s.open === false ? ' re' : ''}" style="--c:${s.open === false ? '#6b7a8c' : hot ? '#ff3b5c' : '#ff9f1c'}" data-open="${s.id}"><div class="ch"><span class="an">D${s.n}</span><div class="am"><b>${esc(s.name)}</b><span>${cy(s.cy)}${+s.capacity ? ` of ${cy(+s.capacity)}` : ''}${s.accepts?.length ? ` · ${esc(s.accepts.map(k => DEBRIS[k]?.label).filter(Boolean).join(', '))}` : ''}</span></div>${s.full != null ? `<span class="ast${hot ? ' hotb' : ''}">${Math.round(s.full * 100)}% full</span>` : `<span class="ast">${s.open === false ? 'Closed' : 'Open'}</span>`}</div>
      ${on ? `<div class="cd">${s.addr ? `<p class="meta">${esc(s.addr)}</p>` : ''}${s.note ? `<p class="meta">${esc(s.note)}</p>` : ''}<div class="btns"><button class="small" data-dso="${s.open === false ? 'open' : 'close'}">${s.open === false ? 'Reopen' : 'Close'}</button><button class="small" data-edit="dsite">Edit</button></div></div>` : ''}</div>`; }).join('') || '<p class="hint">No debris sites. Open each temporary debris storage and reduction site with its capacity.</p>';
  const recent = L.slice().reverse().slice(0, 30);
  $('#loads').innerHTML = recent.map(l => `<div class="pwload${l.void ? ' void' : ''}"><span class="mono">${esc(l.ticket || `L${l.n}`)}</span><span>${esc(l.truck || '')}</span><span>${esc(DEBRIS[l.type]?.label || '')}</span><span>${cy(loadCY(l))}</span><span class="faint">${esc(ds.find(s => s.id === l.siteId)?.name || '')} · ${esc(when(l.at))}</span>${l.void ? '<em>void</em>' : `<button class="small ghost" data-void="${l.id}" title="Void this ticket">Void</button>`}</div>`).join('') + (L.length > 30 ? `<p class="meta">Showing the last 30 of ${L.length}. The CSV has every load.</p>` : '') || '<p class="hint">No loads yet. Record each load as it is ticketed at the site.</p>';
  renderEst();
}

// ── inventory ───────────────────────────────────────────────────────────
function renderInv() {
  const all = assets(), qv = ($('#aq')?.value || '').trim().toLowerCase(), onlyStale = $('#aStale')?.checked;
  const stale = all.filter(a => costAge(a).stale);
  $('#tnInv').textContent = all.length ? `(${all.length})` : '';
  $('#assetList').innerHTML = all.map(a => `<option value="${esc(a.name)}">${esc(ASSET_KINDS[a.kind]?.label || '')}${a.owner ? `, ${esc(a.owner)}` : ''}</option>`).join('');
  const fa = all.filter(a => a.federalAid);
  $('#iTally').innerHTML = all.length ? `<span class="t" style="--c:#4cc9f0"><b>${all.length}</b> assets</span><span class="t" style="--c:#2ee6a6"><b>${money(all.reduce((t, a) => t + assetReplacement(a), 0))}</b> replacement</span>${fa.length ? `<span class="t" style="--c:#c77dff"><b>${fa.length}</b> federal-aid highway</span>` : ''}${stale.length ? `<span class="t hot" style="--c:#ff9f1c"><b>${stale.length}</b> cost over 2 years old</span>` : ''}` : '';
  const L = all.filter(a => (!onlyStale || costAge(a).stale) && (!qv || `${a.name} ${ASSET_KINDS[a.kind]?.label} ${a.owner} ${a.notes} ${a.cat}`.toLowerCase().includes(qv)));
  $('#assets').innerHTML = (stale.length ? `<p class="pwwarn">${stale.length} asset${stale.length === 1 ? ' has a unit cost' : 's have unit costs'} more than 2 years old or with no year. ${esc(COST_AGE_TEXT)}.</p>` : '') + (L.slice(0, 300).map(assetCard).join('') || `<p class="hint">${all.length ? 'None match.' : 'No assets yet. Add each public road segment, bridge, low-water crossing, culvert, building, park or water facility with its unit cost, or import a CSV.'}</p>`) + (L.length > 300 ? `<p class="meta">Showing 300 of ${L.length}. Narrow the search; the CSV has them all.</p>` : '');
}
function assetCard(a) {
  const on = S.open === a.id, k = ASSET_KINDS[a.kind] || ASSET_KINDS.other, age = costAge(a);
  return `<div class="ccard${on ? ' on' : ''}" style="--c:${a.federalAid ? '#c77dff' : '#4cc9f0'}" data-open="${a.id}">
    <div class="ch"><span class="an">${esc(a.cat || '?')}</span><div class="am"><b>${esc(a.name)}${a.federalAid ? ' <span class="ast fhwa">FHWA ER</span>' : ''}</b><span>${esc(k.label)}${+a.size ? ` · ${(+a.size).toLocaleString('en-US')} ${esc(a.unit || '')}` : ''}${+a.unitCost ? ` x ${money(+a.unitCost)}` : ''} · ${money(assetReplacement(a))}${a.costOverride ? ' (typed)' : ''}${a.lat == null ? ' · not on map' : ''}</span></div>${age.stale ? `<span class="ast hotb" title="${esc(COST_AGE_TEXT)}">${a.costDate ? `${esc(a.costDate)} cost` : 'No cost year'}</span>` : `<span class="ast">${esc(a.costDate)} cost</span>`}</div>
    ${on ? `<div class="cd">${a.owner ? `<p class="meta">Department or owner: ${esc(a.owner)}</p>` : ''}${age.stale ? `<p class="pwwarn">${esc(COST_AGE_TEXT)}.${age.years != null ? ` This unit cost is from ${esc(a.costDate)}, ${age.years} years ago.` : ' No year given for this cost.'}</p>` : ''}${a.federalAid ? '<p class="meta">On a federal-aid highway: damage goes to FHWA Emergency Relief, not FEMA PA.</p>' : ''}${a.notes ? `<p class="meta">${esc(a.notes)}</p>` : ''}${a.lat != null ? `<p class="meta">${(+a.lat).toFixed(5)}, ${(+a.lon).toFixed(5)}</p>` : ''}
      <div class="btns">${S.inc ? '<button class="small primary-soft" data-dmg>Damaged: add a site</button>' : ''}<button class="small" data-edit="asset">Edit</button><button class="small ghost danger" data-adel>Remove</button></div></div>` : ''}</div>`;
}
function assetForm(r) {
  const v = (k) => esc(r[k] ?? ''), kind = r.kind || 'road', yr = new Date().getFullYear();
  return `<h3>${r.id ? 'Edit asset' : 'New asset'}</h3>
    <label>Name<input id="a_name" value="${v('name')}" placeholder="CR 241 low-water crossing at Kings Creek" autocomplete="off"></label>
    <div class="row three"><label>Kind<select id="a_kind">${Object.entries(ASSET_KINDS).map(([k, x]) => `<option value="${k}"${k === kind ? ' selected' : ''}>${esc(x.label)}</option>`).join('')}</select></label><label>PA category<select id="a_cat">${Object.entries(PERM).map(([k, x]) => `<option value="${k}"${k === (r.cat || ASSET_KINDS[kind].cat) ? ' selected' : ''}>${k}: ${esc(x.label)}</option>`).join('')}</select></label><label>Department or owner<input id="a_owner" value="${v('owner')}" placeholder="Road and Bridge Pct 2"></label></div>
    <label class="chk"><input type="checkbox" id="a_fa"${r.federalAid ? ' checked' : ''}> On a federal-aid highway (repairs go to FHWA Emergency Relief, not FEMA PA)</label>
    <div class="row three"><label>Size<input id="a_size" type="number" min="0" step="any" value="${v('size')}"></label><label>Unit<select id="a_unit">${Object.entries(UNITS).map(([k, x]) => `<option value="${k}"${k === (r.unit || ASSET_KINDS[kind].unit) ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select></label><label>Unit cost ($ per unit)<input id="a_uc" type="number" min="0" step="any" value="${v('unitCost')}"></label></div>
    <div class="row three"><label>Cost year<input id="a_cd" type="number" min="1950" max="${yr + 1}" step="1" value="${v('costDate') || yr}"></label><label>Replacement cost ($)<input id="a_rc" type="number" min="0" step="100" value="${r.costOverride ? v('replacementCost') : ''}" placeholder="Size x unit cost"></label><span class="meta" id="a_rcx"></span></div>
    <div class="row"><label>Latitude<input id="a_lat" type="number" step="any" value="${v('lat')}" placeholder="32.58"></label><label>Longitude<input id="a_lon" type="number" step="any" value="${v('lon')}" placeholder="-96.31"></label></div>
    <div class="pwplace"><button type="button" class="small" data-place>Pick on map</button><span class="meta" id="placeTxt">Or type the latitude and longitude.</span></div>
    <label>Notes<input id="a_note" value="${v('notes')}" placeholder="Two 48 in. pipes; last rebuilt 2019"></label>
    <div class="btns"><button class="primary" data-save>${r.id ? 'Save' : 'Add asset'}</button><button class="ghost" data-cancel>Cancel</button></div>`;
}
function assetFormRec() {
  const val = (id) => $(`#${id}`).value.trim(), lat = parseFloat(val('a_lat')), lon = parseFloat(val('a_lon')), rc = +val('a_rc') || 0;
  const a = { name: val('a_name'), kind: val('a_kind'), cat: val('a_cat'), owner: val('a_owner'), federalAid: $('#a_fa').checked, size: Math.max(0, +val('a_size') || 0), unit: val('a_unit'), unitCost: Math.max(0, +val('a_uc') || 0), costDate: val('a_cd'), notes: val('a_note'),
    lat: Number.isFinite(lat) && Math.abs(lat) <= 90 ? lat : null, lon: Number.isFinite(lon) && Math.abs(lon) <= 180 ? lon : null, costOverride: rc > 0 };
  a.replacementCost = rc > 0 ? Math.round(rc) : assetReplacement(a);
  return a;
}
function assetCalc() { const t = $('#a_rcx'); if (!t) return; const a = assetFormRec(), age = costAge(a); t.innerHTML = `${a.costOverride ? 'Typed' : 'Computed'}: <b>${money(assetReplacement(a))}</b>${age.stale ? `<br><span class="pwwarnt">${esc(COST_AGE_TEXT)}.</span>` : ''}`; }
// From inventory, on the damage site form
function siteInvHTML(r) {
  const a = r.assetId && store.get('pwassets', r.assetId);
  if (!assets().length) return '<p class="meta">No inventory yet. Add public assets on the Inventory tab to fill sites and estimate costs from them.</p>';
  return `<div class="pwinv"><label>From inventory (optional)<input id="s_asset" list="assetList" value="${esc(a?.name || '')}" placeholder="Type to find a road, bridge, crossing, building" autocomplete="off"></label><div id="s_invx">${a ? siteInvCalc(a, r) : ''}</div></div>`;
}
function siteInvCalc(a, r = {}) {
  const age = costAge(a);
  return `<p class="meta">${esc(ASSET_KINDS[a.kind]?.label || '')} · ${esc(a.size || 0)} ${esc(a.unit || '')} at ${money(+a.unitCost || 0)}/${esc(a.unit || 'unit')} · replacement ${money(assetReplacement(a))}${a.costDate ? ` · ${esc(a.costDate)} cost` : ''}${a.federalAid ? ' · <span class="ast fhwa">FHWA ER</span>' : ''}</p>
    ${age.stale ? `<p class="pwwarn">${esc(COST_AGE_TEXT)}. The estimate uses this ${a.costDate ? `${esc(a.costDate)} ` : 'undated '}unit cost.</p>` : ''}
    <div class="row"><label>Damaged quantity (${esc(a.unit || 'units')})<input id="s_dq" type="number" min="0" step="any" value="${esc(r.damagedQty ?? '')}"></label><label>Or percent damaged<input id="s_dp" type="number" min="0" max="100" step="1" value="${esc(r.damagedPct ?? '')}"></label></div>`;
}
function pickAsset(a) {
  S.asset = a?.id || null;
  $('#s_invx').innerHTML = a ? siteInvCalc(a) : '';
  if (!a) return;
  const f = siteFromAsset(a);
  $('#s_name').value = f.name;
  $('#s_cat').value = f.cat; $('#s_eg').textContent = PA_CATS[f.cat]?.eg || '';
  if (f.owner && !$('#s_owner').value.trim()) $('#s_owner').value = f.owner;
  $('#s_fa').checked = f.federalAid;
  if (f.lat != null) { S.draft = { lat: +f.lat, lon: +f.lon }; const t = $('#placeTxt'); if (t) t.textContent = `${S.draft.lat.toFixed(5)}, ${S.draft.lon.toFixed(5)} (from inventory)`; drawMap(); }
}
function siteEst() { const a = S.asset && store.get('pwassets', S.asset); if (!a) return; const e = damageEstimate(a, { qty: $('#s_dq')?.value, pct: $('#s_dp')?.value }); if (e) $('#s_est').value = e; }
// CSV import with a guessed column map
function showImport(name, text) {
  const rows = parseCSV(text);
  if (rows.length < 2) return toast('That file has no rows under a header row.', true);
  const map = guessMap(rows[0]); S.imp = { name, rows };
  const box = $('#impBox'); box.classList.remove('hidden');
  box.innerHTML = `<h3>Import ${esc(name)}: ${rows.length - 1} row${rows.length === 2 ? '' : 's'}</h3><p class="meta">The page guessed which column holds each field. Check them; rows with no name are skipped. An asset with the same name and kind is updated, not added twice.</p>
    <div class="pwmap">${Object.entries(ASSET_FIELDS).map(([k, f]) => `<label>${esc(f.label)}<select data-map="${k}"><option value="-1">(none)</option>${rows[0].map((h, i) => `<option value="${i}"${i === map[k] ? ' selected' : ''}>${esc(h || `Column ${i + 1}`)}${rows[1][i] ? `: ${esc(String(rows[1][i]).slice(0, 24))}` : ''}</option>`).join('')}</select></label>`).join('')}</div>
    <p class="meta" id="impPrev"></p><div class="btns"><button class="primary" id="impGo">Import</button><button class="ghost" id="impX">Cancel</button></div>`;
  impPreview();
}
const impMap = () => Object.fromEntries($$('[data-map]').map(s => [s.dataset.map, +s.value]));
function impPreview() { const r = assetsFromRows(S.imp.rows, impMap()); $('#impPrev').textContent = `${r.items.length} asset${r.items.length === 1 ? '' : 's'} to import${r.skipped ? `, ${r.skipped} skipped (no name)` : ''}${r.items.length ? `. First: ${r.items[0].name}, ${ASSET_KINDS[r.items[0].kind].label}, ${money(r.items[0].replacementCost)}` : ''}.`; }
function doImport() {
  if (!needMe()) return;
  const { items } = assetsFromRows(S.imp.rows, impMap()); if (!items.length) return toast('Nothing to import: no column holds the names.', true);
  const have = new Map(assets().map(a => [`${a.name.toLowerCase()}|${a.kind}`, a.id]));
  let upd = 0;
  const recs = items.map(a => { const id = have.get(`${a.name.toLowerCase()}|${a.kind}`); if (id) upd++; return { ...(id ? { id } : {}), ...a, by: me(), importedFrom: S.imp.name }; });
  store.putMany('pwassets', recs);
  toast(`Imported ${recs.length - upd} new asset${recs.length - upd === 1 ? '' : 's'}${upd ? `, updated ${upd}` : ''}.`);
  S.imp = null; $('#impBox').classList.add('hidden'); $('#impBox').innerHTML = ''; render();
}

const hauled = () => debrisTotals(of('debrisloads')).total;
// ── debris estimate ─────────────────────────────────────────────────────
function renderEst() {
  const e = (store.settings().pwEst || {})[S.inc] || {};
  $('#est').innerHTML = ESTIMATE.form(e) + `<p class="pwestout" id="estOut">${esc(ESTIMATE.text(e, hauled()))}</p>`;
}
document.addEventListener('input', (e) => {
  if (!e.target.closest('#est')) return;
  const v = Object.fromEntries($$('#est [data-e]').map(x => [x.dataset.e, x.value]));
  store.saveSettings({ pwEst: { ...(store.settings().pwEst || {}), [S.inc]: v } }); $('#estOut').textContent = ESTIMATE.text(v, hauled());
});

// ── forms ───────────────────────────────────────────────────────────────
const COL = { site: 'pwsites', insp: 'pwinsp', dsite: 'debrissites', load: 'debrisloads', asset: 'pwassets' };
function placeBtn(r) { const has = S.draft || (r.lat != null ? { lat: r.lat, lon: r.lon } : null); return `<div class="pwplace"><button type="button" class="small" data-place>${has ? 'Move on map' : 'Place on map'}</button><span class="meta" id="placeTxt">${has ? `${(+has.lat).toFixed(5)}, ${(+has.lon).toFixed(5)}` : 'Not placed yet'}</span></div>`; }
function openForm(kind, rec = null, fromAsset = null) {
  if (!S.inc && kind !== 'asset') return toast('Pick an incident first.', true);
  closeForm(); S.form = kind; S.edit = rec?.id || null; S.draft = null; S.asset = rec?.assetId || null;
  const f = $(`#f-${kind}`); f.classList.remove('hidden');
  const r = rec || {}, v = (k) => esc(r[k] ?? '');
  if (kind === 'asset') { f.innerHTML = assetForm(r); assetCalc(); drawMap(); f.querySelector('input')?.focus(); return; }
  if (kind === 'site') {
    f.innerHTML = `<h3>${rec ? 'Edit site' : 'New damaged site'}</h3>
      ${siteInvHTML(r)}
      <label>What and where<input id="s_name" value="${v('name')}" placeholder="CR 241 low-water crossing, City Hall roof" autocomplete="off"></label>
      <div class="row"><label>Category<select id="s_cat">${Object.entries(PA_CATS).map(([k, x]) => `<option value="${k}"${k === (r.cat || 'C') ? ' selected' : ''}>${k}: ${esc(x.label)}</option>`).join('')}</select></label><label>Cost estimate ($)<input id="s_est" type="number" min="0" step="100" value="${v('estimate')}" placeholder="0"></label></div>
      <p class="meta" id="s_eg">${esc(PA_CATS[r.cat || 'C'].eg)}</p>
      <div class="row"><label>Owner<input id="s_owner" value="${v('owner')}" placeholder="County Road and Bridge, City of Crandall"></label><label class="chk"><input type="checkbox" id="s_ins"${r.insured ? ' checked' : ''}> Insured</label></div>
      <label class="chk"><input type="checkbox" id="s_fa"${r.federalAid ? ' checked' : ''}> On a federal-aid highway: FHWA Emergency Relief, not FEMA PA</label>
      <label>Damage and work needed<input id="s_desc" value="${v('desc')}" placeholder="Washed out, 40 ft of road gone; needs culvert and base"></label>
      ${placeBtn(r)}
      <div class="btns"><button class="primary" data-save>${rec ? 'Save' : 'Add site'}</button><button class="ghost" data-cancel>Cancel</button></div>`;
  } else if (kind === 'insp') {
    f.innerHTML = `<h3>${rec ? `Edit B${r.n}` : 'Building'}</h3>
      <div class="row"><label>Address<input id="i_addr" value="${v('addr')}" placeholder="212 Main St" autocomplete="off"></label><label>Use<input id="i_use" value="${v('use')}" placeholder="Home, school, church, business"></label></div>
      <div class="flbl">Placard posted</div><div class="btns pwplc">${Object.entries(PLACARDS).map(([k, x]) => `<button type="button" class="small${k === (r.placard || 'pending') ? ' on' : ''}" data-np="${k}" style="--c:${x.color}">${esc(x.label)}</button>`).join('')}</div>
      <div class="row"><label>Evaluation<select id="i_eval">${Object.entries(EVALS).map(([k, x]) => `<option value="${k}"${k === (r.eval || 'rapid') ? ' selected' : ''}>${x}</option>`).join('')}</select></label><label>Inspector<input id="i_by" value="${v('inspector') || esc(me() || '')}"></label></div>
      <label>Restrictions (for Restricted use)<input id="i_res" value="${v('restrict')}" placeholder="No entry to the east wing; owner may remove belongings"></label>
      <label>Notes<input id="i_note" value="${v('note')}"></label>
      ${placeBtn(r)}
      <div class="btns"><button class="primary" data-save>${rec ? 'Save' : 'Add building'}</button><button class="ghost" data-cancel>Cancel</button></div>`;
  } else if (kind === 'dsite') {
    f.innerHTML = `<h3>${rec ? `Edit D${r.n}` : 'Open a debris site'}</h3>
      <div class="row"><label>Name<input id="d_name" value="${v('name')}" placeholder="County barn TDSR site"></label><label>Capacity (CY)<input id="d_cap" type="number" min="0" step="100" value="${v('capacity')}"></label></div>
      <label>Address or directions<input id="d_addr" value="${v('addr')}"></label>
      <div class="flbl">Accepts</div><div class="needs">${Object.entries(DEBRIS).map(([k, x]) => `<label class="chk"><input type="checkbox" data-acc="${k}"${(r.accepts || ['veg', 'cd']).includes(k) ? ' checked' : ''}> ${esc(x.label)}</label>`).join('')}</div>
      <label>Notes<input id="d_note" value="${v('note')}" placeholder="TCEQ notified; open 7 am to 7 pm"></label>
      ${placeBtn(r)}
      <div class="btns"><button class="primary" data-save>${rec ? 'Save' : 'Open site'}</button><button class="ghost" data-cancel>Cancel</button></div>`;
  } else {
    const ds = of('debrissites').filter(s => s.open !== false), last = of('debrisloads').slice(-1)[0] || {};
    if (!ds.length) { closeForm(); return toast('Open a debris site first.', true); }
    f.innerHTML = `<h3>Load ticket</h3>
      <div class="row three"><label>Ticket no.<input id="l_tk" placeholder="Pre-printed number"></label><label>Truck<input id="l_truck" value="${esc(last.truck || '')}" placeholder="Plate or truck ID"></label><label>Capacity (CY)<input id="l_cap" type="number" min="0" value="${esc(last.capacity || '')}"></label></div>
      <div class="row three"><label>How full (%)<input id="l_pct" type="number" min="0" max="100" step="5" value="100"></label><label>Debris<select id="l_type">${Object.entries(DEBRIS).map(([k, x]) => `<option value="${k}"${k === (last.type || 'veg') ? ' selected' : ''}>${esc(x.label)}</option>`).join('')}</select></label><label>To site<select id="l_site">${ds.map(s => `<option value="${s.id}"${s.id === last.siteId ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label></div>
      <label>Picked up in<input id="l_from" value="${esc(last.from || '')}" placeholder="Zone 3, or the street"></label>
      <div class="btns"><button class="primary" data-save>Add load</button><button class="ghost" data-cancel>Cancel</button></div>`;
  }
  if (fromAsset && kind === 'site') { $('#s_asset').value = fromAsset.name; pickAsset(fromAsset); }
  f.querySelector('input')?.focus();
}
function closeForm() { for (const k of Object.keys(COL)) { $(`#f-${k}`).classList.add('hidden'); $(`#f-${k}`).innerHTML = ''; } S.form = null; S.edit = null; S.draft = null; S.asset = null; setPlacing(false); drawMap(); }
function saveForm() {
  if (!needMe()) return;
  const val = (id) => $(`#${id}`).value.trim(), ex = !!inc()?.exercise, pos = S.draft ? { lat: S.draft.lat, lon: S.draft.lon } : {};
  const col = COL[S.form];
  if (S.form === 'site') {
    const a = S.asset && store.get('pwassets', S.asset);
    const rec = { name: val('s_name'), cat: val('s_cat'), estimate: Math.max(0, +val('s_est') || 0), owner: val('s_owner'), insured: $('#s_ins').checked, federalAid: $('#s_fa').checked, desc: val('s_desc'), ...pos,
      ...(a ? { assetId: a.id, damagedQty: +($('#s_dq')?.value) || null, damagedPct: +($('#s_dp')?.value) || null, unit: a.unit || '', unitCost: +a.unitCost || 0, costDate: a.costDate || '' } : { assetId: null }) };
    if (!rec.name) return toast('Say what is damaged and where.', true);
    if (S.edit) { store.put(col, { id: S.edit, ...rec }); }
    else { const s = store.put(col, { incidentId: S.inc, n: nextN(col), status: 'reported', reportedAt: now(), reportedBy: me(), exercise: ex, lat: null, lon: null, ...rec }); S.open = s.id; log(`Public works: damage at ${s.name} (${s.federalAid ? 'federal-aid highway, FHWA Emergency Relief' : `Category ${s.cat}, ${PA_CATS[s.cat].label}`})${s.estimate ? `, estimated ${money(s.estimate)}` : ''}.`, { siteId: s.id }); }
  } else if (S.form === 'insp') {
    const placard = $('[data-np].on')?.dataset.np || 'pending';
    const rec = { addr: val('i_addr'), use: val('i_use'), placard, eval: val('i_eval'), inspector: val('i_by'), restrict: val('i_res'), note: val('i_note'), ...pos };
    if (!rec.addr && !pos.lat) return toast('Give the address or place it on the map.', true);
    const old = S.edit && store.get(col, S.edit);
    if (placard !== 'pending' && (!old || old.placard !== placard)) rec.inspectedAt = now();
    if (S.edit) store.put(col, { id: S.edit, ...rec });
    else { const i = store.put(col, { incidentId: S.inc, n: nextN(col), exercise: ex, lat: null, lon: null, ...rec }); S.open = i.id; }
    if (placard !== 'pending' && (!old || old.placard !== placard)) log(`Building safety: ${rec.addr || 'building'} posted ${PLACARDS[placard].label.toUpperCase()}${rec.restrict && placard === 'restricted' ? ` (${rec.restrict})` : ''}.`);
  } else if (S.form === 'dsite') {
    const rec = { name: val('d_name'), capacity: Math.max(0, +val('d_cap') || 0), addr: val('d_addr'), note: val('d_note'), accepts: $$('[data-acc]:checked').map(c => c.dataset.acc), ...pos };
    if (!rec.name) return toast('Name the site.', true);
    if (S.edit) store.put(col, { id: S.edit, ...rec });
    else { const s = store.put(col, { incidentId: S.inc, n: nextN(col), open: true, openedAt: now(), exercise: ex, lat: null, lon: null, ...rec }); S.open = s.id; log(`Debris: site opened at ${s.name}${s.capacity ? ` (capacity ${cy(s.capacity)})` : ''}.`, { debrisSiteId: s.id }); }
  } else if (S.form === 'asset') {
    const rec = assetFormRec();
    if (!rec.name) return toast('Name the asset.', true);
    if ((rec.lat == null) !== (rec.lon == null)) return toast('Give both latitude and longitude, or neither.', true);
    const a = store.put(col, { ...(S.edit ? { id: S.edit } : {}), ...rec, by: me() }); S.open = a.id;
  } else if (S.form === 'load') {
    const rec = { ticket: val('l_tk'), truck: val('l_truck'), capacity: Math.max(0, +val('l_cap') || 0), pct: Math.min(100, Math.max(0, +val('l_pct') || 0)), type: val('l_type'), siteId: val('l_site'), from: val('l_from') };
    if (!rec.capacity) return toast('Truck capacity in cubic yards?', true);
    store.put(col, { incidentId: S.inc, n: nextN(col), at: now(), monitor: me(), exercise: ex, ...rec });
    const d = debrisTotals(of('debrisloads'), of('debrissites')).sites.find(s => s.id === rec.siteId);
    toast(`Load added: ${cy(loadCY(rec))}.${d?.full >= 0.8 ? ` <b>${esc(d.name)} is ${Math.round(d.full * 100)}% full.</b>` : ''}`, d?.full >= 0.8);
    $('#l_tk').value = ''; $('#l_tk').focus(); render(); return;
  }
  closeForm(); render();
}

// ── map ─────────────────────────────────────────────────────────────────
const map = new maplibregl.Map({ container: 'map', style: buildStyle('dark'), center: [-96.8, 32.8], zoom: 9, attributionControl: { compact: true } });
map.addControl(new maplibregl.NavigationControl({ showCompass: true }), 'top-right');
map.addControl(new maplibregl.ScaleControl({ unit: 'imperial' }), 'bottom-right');
// + Facility: add a facility to the shared facilities register from this map.
attachAddFacility(map, { defaultCat: 'water' });
autoSync();
let mapReady = false, LP = null, fitted = false;
map.on('load', () => {
  for (const s of ['pa', 'bld', 'dsite', 'draft', 'asset']) map.addSource(s, { type: 'geojson', data: EMPTY });
  map.addLayer({ id: 'asset', type: 'circle', source: 'asset', paint: { 'circle-radius': ['case', ['get', 'sel'], 7, 5], 'circle-color': ['get', 'color'], 'circle-opacity': 0.8, 'circle-stroke-color': '#04070b', 'circle-stroke-width': 1 } });
  map.addLayer({ id: 'dsite', type: 'circle', source: 'dsite', paint: { 'circle-radius': 12, 'circle-color': ['get', 'color'], 'circle-opacity': 0.85, 'circle-stroke-color': '#04070b', 'circle-stroke-width': 2 } });
  map.addLayer({ id: 'dsite-n', type: 'symbol', source: 'dsite', layout: { 'text-field': ['get', 'label'], 'text-size': 10, 'text-font': ['Noto Sans Bold'], 'text-allow-overlap': true }, paint: { 'text-color': '#04070b' } });
  map.addLayer({ id: 'bld', type: 'circle', source: 'bld', paint: { 'circle-radius': ['case', ['get', 'sel'], 8, 6], 'circle-color': ['get', 'color'], 'circle-stroke-color': '#04070b', 'circle-stroke-width': 1.5 } });
  map.addLayer({ id: 'pa', type: 'circle', source: 'pa', paint: { 'circle-radius': ['case', ['get', 'sel'], 12, 10], 'circle-color': ['get', 'color'], 'circle-stroke-color': '#04070b', 'circle-stroke-width': 2 } });
  map.addLayer({ id: 'pa-n', type: 'symbol', source: 'pa', layout: { 'text-field': ['get', 'label'], 'text-size': 11, 'text-font': ['Noto Sans Bold'], 'text-allow-overlap': true }, paint: { 'text-color': '#04070b' } });
  map.addLayer({ id: 'draft', type: 'circle', source: 'draft', paint: { 'circle-radius': 9, 'circle-color': '#fff', 'circle-stroke-color': '#ff3b5c', 'circle-stroke-width': 3 } });
  addBoundaries(map, { before: 'dsite' });
  LP = layerPanel(map, { key: 'publicworks', groups: [
    { id: 'pa', label: 'Damaged public sites', swatch: '#ff9f1c', layers: ['pa', 'pa-n'], on: true },
    { id: 'bld', label: 'Building placards', swatch: '#ff3b5c', layers: ['bld'], on: true },
    { id: 'dsite', label: 'Debris sites', swatch: '#c08552', layers: ['dsite', 'dsite-n'], on: true },
    { id: 'asset', label: 'Inventory (on the Inventory tab and while adding a site)', swatch: '#4cc9f0', layers: ['asset'], on: true },
    ...BOUNDARY_GROUPS] });
  mapReady = true; drawMap();
});
const pt = (x, props) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [+x.lon, +x.lat] }, properties: { id: x.id, sel: S.open === x.id, ...props } });
const placed = (a) => a.filter(x => x.lat != null && isFinite(x.lat));
function drawMap() {
  if (!mapReady) return;
  const sites = placed(of('pwsites')), ins = placed(of('pwinsp')), ds = placed(debrisTotals(of('debrisloads'), of('debrissites')).sites);
  map.getSource('pa').setData({ type: 'FeatureCollection', features: sites.map(s => pt(s, { color: (SITE_STATUS[s.status] || SITE_STATUS.reported).color, label: s.cat })) });
  map.getSource('bld').setData({ type: 'FeatureCollection', features: ins.map(i => pt(i, { color: (PLACARDS[i.placard] || PLACARDS.pending).color })) });
  map.getSource('dsite').setData({ type: 'FeatureCollection', features: ds.map(s => pt(s, { color: s.open === false ? '#6b7a8c' : s.full >= 0.8 ? '#ff3b5c' : '#c08552', label: `D${s.n}` })) });
  const showA = S.tab === 'inv' || S.form === 'site' || S.form === 'asset';
  map.getSource('asset').setData({ type: 'FeatureCollection', features: showA ? placed(assets()).map(a => pt(a, { color: a.federalAid ? '#c77dff' : costAge(a).stale ? '#ff9f1c' : '#4cc9f0' })) : [] });
  map.getSource('draft').setData(S.draft ? { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [S.draft.lon, S.draft.lat] }, properties: {} }] } : EMPTY);
  const allPts = [...sites, ...ins, ...ds];
  if (!fitted && allPts.length) { fitted = true; const b = new maplibregl.LngLatBounds(); allPts.forEach(p => b.extend([+p.lon, +p.lat])); map.fitBounds(b, { padding: 80, maxZoom: 14, duration: 0 }); }
  $('#legend').innerHTML = `<span><i style="background:${SITE_STATUS.reported.color}"></i>Damaged public site (letter = category)</span>${Object.entries(PLACARDS).filter(([k]) => k !== 'pending').map(([, x]) => `<span><i style="background:${x.color}"></i>${esc(x.label)}</span>`).join('')}<span><i style="background:#c08552"></i>Debris site</span>`;
}
function setPlacing(on) { S.place = on; $('#placing').classList.toggle('hidden', !on); map.getCanvas().style.cursor = on ? 'crosshair' : ''; }
map.on('click', (e) => {
  if (S.place) { S.draft = { lat: e.lngLat.lat, lon: e.lngLat.lng }; setPlacing(false); const t = $('#placeTxt'); if (t) t.textContent = `${S.draft.lat.toFixed(5)}, ${S.draft.lon.toFixed(5)}`; if ($('#a_lat')) { $('#a_lat').value = S.draft.lat.toFixed(6); $('#a_lon').value = S.draft.lon.toFixed(6); } drawMap(); return; }
  const f = map.queryRenderedFeatures(e.point, { layers: ['pa', 'bld', 'dsite', 'asset'].filter(l => map.getLayer(l)) })[0];
  if (f && f.layer.id === 'asset' && S.form === 'site') { const a = store.get('pwassets', f.properties.id); if (a) { $('#s_asset').value = a.name; pickAsset(a); siteEst(); } return; }
  if (f && !S.form) { const id = f.properties.id, tab = { pa: 'pa', bld: 'bld', asset: 'inv' }[f.layer.id] || 'deb'; setTab(tab); S.open = id; render(); document.querySelector(`[data-open="${id}"]`)?.scrollIntoView({ block: 'center' }); }
});
for (const l of ['pa', 'bld', 'dsite', 'asset']) { map.on('mouseenter', l, () => { if (!S.place) map.getCanvas().style.cursor = 'pointer'; }); map.on('mouseleave', l, () => { if (!S.place) map.getCanvas().style.cursor = ''; }); }
$('#bPlaceCancel').addEventListener('click', () => setPlacing(false));

// ── events ──────────────────────────────────────────────────────────────
function setTab(t) { S.tab = t; if (mapReady) setTimeout(drawMap); $$('[data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === t)); $$('.pwtab').forEach(s => s.classList.toggle('hidden', s.id !== `tab-${t}`)); try { localStorage.setItem('emt:pwTab', t); } catch { /* none */ } }
$('#inc').addEventListener('change', (e) => { S.inc = e.target.value; S.open = null; fitted = false; closeForm(); store.saveSettings({ lastIncident: S.inc }); const u = new URL(location.href); u.searchParams.set('incident', S.inc); history.replaceState(null, '', u); render(); });
$('#me').addEventListener('change', (e) => setCurrentUser(e.target.value.trim()));
$('#bFilter').addEventListener('change', renderBld);
document.addEventListener('change', (e) => {
  if (e.target.id === 'cty') { store.saveSettings({ pwCounty: e.target.value }); renderPA(); }
  if (e.target.id === 's_cat') $('#s_eg').textContent = PA_CATS[e.target.value]?.eg || '';
  if (e.target.id === 's_asset') { const nm = e.target.value.trim().toLowerCase(), a = assets().find(x => x.name.toLowerCase() === nm) || null; if ((a?.id || null) !== S.asset) { pickAsset(a); siteEst(); } }
  if (e.target.id === 'a_kind') { const k = ASSET_KINDS[e.target.value]; if (k) { $('#a_cat').value = k.cat; $('#a_unit').value = k.unit; } assetCalc(); }
  if (e.target.id === 'aStale') renderInv();
  if (e.target.id === 'impFile') { const file = e.target.files?.[0]; if (!file) return; file.text().then(t => showImport(file.name, t)); e.target.value = ''; }
  if (e.target.dataset.map) impPreview();
});
document.addEventListener('input', (e) => {
  const id = e.target.id;
  if (id === 'aq') renderInv();
  if (e.target.closest('#f-asset')) assetCalc();
  if (id === 's_dq' || id === 's_dp') siteEst();
});
document.addEventListener('click', (e) => {
  const tb = e.target.closest('[data-tab]'); if (tb) return setTab(tb.dataset.tab);
  const np = e.target.closest('[data-np]'); if (np) { $$('[data-np]').forEach(b => b.classList.toggle('on', b === np)); return; }
  if (e.target.closest('[data-place]')) { setPlacing(true); return; }
  const add = e.target.closest('[data-add]')?.dataset.add; if (add) return openForm(add);
  if (e.target.closest('[data-save]')) return saveForm();
  if (e.target.closest('[data-cancel]')) return closeForm();
  const csv = e.target.closest('[data-csv]')?.dataset.csv; if (csv) return exportCsv(csv);
  if (e.target.id === 'bImp') return $('#impFile').click();
  if (e.target.id === 'impGo') return doImport();
  if (e.target.id === 'impX') { S.imp = null; $('#impBox').classList.add('hidden'); $('#impBox').innerHTML = ''; return; }
  const vd = e.target.dataset.void;
  if (vd) { if (!needMe()) return; const l = store.get('debrisloads', vd); const why = prompt(`Void ticket ${l.ticket || `L${l.n}`}? Reason:`); if (why === null) return; store.put('debrisloads', { id: vd, void: true, voidReason: why, voidedBy: me(), voidedAt: now() }); log(`Debris: ticket ${l.ticket || `L${l.n}`} voided (${why || 'no reason given'}).`); render(); return; }
  const card = e.target.closest('[data-open]');
  if (card && !e.target.closest('.cd')) { S.open = S.open === card.dataset.open ? null : card.dataset.open; render(); return; }
  const id = S.open; if (!id) return;
  const ed = e.target.dataset.edit; if (ed) return openForm(ed, store.get(COL[ed], id));
  if (e.target.closest('[data-dmg]')) { const a = store.get('pwassets', id); setTab('pa'); return openForm('site', null, a); }
  if (e.target.closest('[data-adel]')) { const a = store.get('pwassets', id); if (!a || !confirm(`Remove ${a.name} from the inventory? Damage sites made from it keep their numbers.`)) return; store.remove('pwassets', id); S.open = null; render(); return; }
  const sst = e.target.dataset.sst, plc = e.target.dataset.plc, dso = e.target.dataset.dso;
  if ((sst || plc || dso) && !needMe()) return;
  if (sst) { const s = store.get('pwsites', id); store.put('pwsites', { id, status: sst, [`${sst}At`]: now() }); log(`Public works: ${s.name} is ${SITE_STATUS[sst].label.toLowerCase()}.`, { siteId: id }); }
  if (plc) { const i = store.get('pwinsp', id); let restrict = i.restrict; if (plc === 'restricted' && !restrict) { restrict = prompt('Restrictions to write on the placard:') || ''; } store.put('pwinsp', { id, placard: plc, inspectedAt: now(), inspector: i.inspector || me(), restrict }); log(`Building safety: ${i.addr || `B${i.n}`} posted ${PLACARDS[plc].label.toUpperCase()}${plc === 'restricted' && restrict ? ` (${restrict})` : ''}.`); }
  if (dso) { const s = store.get('debrissites', id); store.put('debrissites', { id, open: dso === 'open', [dso === 'open' ? 'openedAt' : 'closedAt']: now() }); log(`Debris: site ${dso === 'open' ? 'reopened' : 'closed'} at ${s.name}.`, { debrisSiteId: id }); }
  render();
});
function exportCsv(kind) {
  if (kind === 'asset') { const A = assets(); if (!A.length) return toast('No assets to export yet.', true); return download('public_infrastructure_inventory.csv', assetRows(A).map(r => r.map(q).join(',')).join('\r\n'), 'text/csv'); }
  if (!S.inc) return;
  let rows;
  if (kind === 'site') { rows = [['No.', 'Site', 'Category', 'Category name', 'Work', 'Program', 'Owner', 'Estimate', 'Insured', 'Status', 'Damage and work', 'Inventory asset', 'Damaged quantity', 'Unit', 'Percent damaged', 'Unit cost', 'Cost year', 'Lat', 'Lon', 'Reported', 'Reported by', 'Exercise']]; for (const s of of('pwsites')) rows.push([s.n, s.name, s.cat, PA_CATS[s.cat]?.label, PA_CATS[s.cat]?.work, s.federalAid ? 'FHWA ER (federal-aid highway)' : 'FEMA PA', s.owner, s.estimate, s.insured ? 'yes' : '', SITE_STATUS[s.status]?.label, s.desc, s.assetId ? store.get('pwassets', s.assetId)?.name || s.assetId : '', s.damagedQty ?? '', s.assetId ? s.unit || '' : '', s.damagedPct ?? '', s.assetId ? s.unitCost ?? '' : '', s.costDate || '', s.lat ?? '', s.lon ?? '', s.reportedAt, s.reportedBy, s.exercise ? 'yes' : '']);
    const p = paTotals(of('pwsites')); rows.push([], ['', 'FEMA PA total (compared with the indicators)', '', '', '', '', '', p.total], ['', 'FHWA ER total (federal-aid highways, not FEMA PA)', '', '', '', '', '', p.fhwa.cost]); }
  if (kind === 'insp') { rows = [['No.', 'Address', 'Use', 'Placard', 'Evaluation', 'Inspector', 'Inspected', 'Restrictions', 'Notes', 'Lat', 'Lon', 'Exercise']]; for (const i of of('pwinsp')) rows.push([`B${i.n}`, i.addr, i.use, PLACARDS[i.placard]?.label, EVALS[i.eval] || '', i.inspector, i.inspectedAt || '', i.restrict, i.note, i.lat ?? '', i.lon ?? '', i.exercise ? 'yes' : '']); }
  if (kind === 'load') { const ds = of('debrissites'); rows = [['No.', 'Ticket', 'Time', 'Truck', 'Capacity CY', 'Percent full', 'Load CY', 'Debris', 'Picked up in', 'Site', 'Monitor', 'Void', 'Void reason', 'Exercise']]; for (const l of of('debrisloads')) rows.push([l.n, l.ticket, l.at, l.truck, l.capacity, l.pct, loadCY(l).toFixed(1), DEBRIS[l.type]?.label, l.from, ds.find(s => s.id === l.siteId)?.name, l.monitor, l.void ? 'yes' : '', l.voidReason || '', l.exercise ? 'yes' : '']); }
  download(`${fileBase()}_${{ site: 'public_damage', insp: 'building_placards', load: 'debris_loads' }[kind]}.csv`, rows.map(r => r.map(q).join(',')).join('\r\n'), 'text/csv');
}
$('#bStatus').addEventListener('click', () => {
  if (!S.inc) return;
  const box = $('#statusBox'); if (!box.classList.contains('hidden')) { box.classList.add('hidden'); return; }
  const txt = statusText({ incident: { ...inc(), startedAt: inc()?.startedAt || inc()?.createdAt }, sites: of('pwsites'), insp: of('pwinsp'), loads: of('debrisloads'), dsites: of('debrissites'), county: county() });
  box.innerHTML = `<h3>Public works status</h3><textarea id="stTxt" rows="${Math.min(18, txt.split('\n').length + 1)}">${esc(txt)}</textarea><div class="btns"><button class="small" id="stCopy">Copy</button><button class="small primary-soft" id="stLog">Put on the log</button><button class="small ghost" id="stClose">Close</button></div>`;
  box.classList.remove('hidden');
});
$('#statusBox').addEventListener('click', async (e) => {
  if (e.target.id === 'stClose') $('#statusBox').classList.add('hidden');
  if (e.target.id === 'stCopy') { try { await navigator.clipboard.writeText($('#stTxt').value); toast('Copied.'); } catch { $('#stTxt').select(); toast('Select all and copy.', true); } }
  if (e.target.id === 'stLog') { if (!needMe()) return; store.put('log', { incidentId: S.inc, kind: 'report', text: $('#stTxt').value, at: now(), from: me(), fromPosition: positionOf(me(), S.inc) || '', esf: 3, exercise: !!inc()?.exercise }); toast('Public works status is on the log.'); $('#statusBox').classList.add('hidden'); }
});
for (const c of ['pwsites', 'pwinsp', 'debrissites', 'debrisloads', 'incidents', 'pwassets']) store.on(c, () => { if (c === 'incidents') renderIncidents(); if (!S.form) render(); });

// ── start ───────────────────────────────────────────────────────────────
S.inc = new URLSearchParams(location.search).get('incident') || store.settings().lastIncident || null;
try { const t = localStorage.getItem('emt:pwTab'); if (['pa', 'bld', 'deb', 'inv'].includes(t)) setTab(t); } catch { /* none */ }
renderIncidents(); render(); loadCounties();
