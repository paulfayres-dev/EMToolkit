// Public Health and Medical (ESF 8): hospital status and beds, EMS and mass
// casualty patient counts, medical facilities and people on power-dependent
// equipment (counts only), public health actions and the fatality count.
// Changes go on the incident log. No patient or resident names are kept.
/* global maplibregl */
import * as store from './store.js';
import { esc } from './store.js';
import { mountShell } from './shell.js';
import { currentUser, setCurrentUser, directory, positionOf } from './messaging.js';
import { buildStyle } from './mapview.js';
import { when } from './when.js';
import { addBoundaries, BOUNDARY_GROUPS, layerPanel } from './maplayers.js';
import { loadFacilities, withRegister, addFacility, updateFacility, onFacilities, autoSync } from './facilities.js';
import { attachAddFacility } from './addfacility.js';
import {
  HOSP_STATUS, BED_KINDS, TRAUMA, POWER, WATER, REPORTERS, STALE_H, countsFor, hospitalsWithStatus, hospTally,
  EMS_KINDS, EMS_STATUS, emsOpen, TRIAGE, TRANSPORTED, sceneSummary, arrivals,
  MF_KINDS, MF_STATUS, facsWithStatus, mfConcern, PD_SOURCES, PD_EQUIP, pdTotal,
  PH_KINDS, phOpen, fatalityNow, statusText,
} from './healthlib.js';

mountShell({ module: 'health' });
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const S = { inc: null, tab: 'hosp', form: null, edit: null, target: null, open: null, place: null, draft: null };
function toast(msg, err, ms = 4500) { const t = $('#toast'); t.innerHTML = msg; t.classList.toggle('err', !!err); t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), ms); }
const me = () => currentUser();
const needMe = () => { if (me()) return true; toast('Type your name in "You are" first, so the entry is credited to you.', true); $('#me').focus(); return false; };
const incs = () => store.list('incidents').sort((a, b) => (a.status === 'closed') - (b.status === 'closed') || b.updatedAt.localeCompare(a.updatedAt));
const inc = () => S.inc && store.get('incidents', S.inc);
const isEx = () => !!inc()?.exercise;
const now = () => new Date().toISOString();
const int = (v) => Math.max(0, Math.round(+v || 0));
function download(name, text, type) { const u = URL.createObjectURL(new Blob([text], { type })); const l = document.createElement('a'); l.href = u; l.download = name; l.click(); setTimeout(() => URL.revokeObjectURL(u), 2000); }
const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
const fileBase = () => (inc()?.name || 'health').replace(/[^\w-]+/g, '_');
const EMPTY = { type: 'FeatureCollection', features: [] };
function log(text, extra = {}) { store.put('log', { incidentId: S.inc || null, kind: 'action', text, at: now(), from: me() || '', fromPosition: positionOf(me(), S.inc) || '', auto: true, esf: 8, exercise: isEx(), ...extra }); }
const pill = (c, label) => `<span class="ast" style="border-color:${c};color:${c}">${esc(label)}</span>`;
const exTag = (r) => r?.exercise ? ' <span class="ex">EX</span>' : '';

// ── data ────────────────────────────────────────────────────────────────
const I = () => store.list('incidents');
// Hospitals and medical facilities come from the facilities register: a register hospital (or
// nursing home, or dialysis clinic) shows here without being copied. This page keeps only its own
// details (trauma level, liaison, kind) in a record linked by facilityId, plus the status reports,
// which stay with the incident. Older records copied from the library (fromLib) are linked too.
const isDialysis = (f) => f.cat === 'clinic' && /dialysis/i.test(`${f.name} ${f.notes || ''}`);
const REG = { hospitals: (f) => f.cat === 'hospital', medfacs: (f) => f.cat === 'nursing' || isDialysis(f) };
function withReg(col) {
  const R = loadFacilities(), recs = store.list(col);
  const linked = new Set(recs.flatMap(r => [r.facilityId, r.fromLib]).filter(Boolean));
  const out = recs.filter(r => !r.hidden).map(r => withRegister(r, R));
  for (const f of R) if (REG[col](f) && !linked.has(f.id)) out.push({ id: f.id, facilityId: f.id, name: f.name, addr: f.addr || '', lat: f.lat, lon: f.lon, virtual: true,
    ...(col === 'medfacs' ? { kind: isDialysis(f) ? 'dialysis' : /assisted/i.test(f.name) ? 'assisted' : 'nursing', capacity: f.capacity?.beds || f.pop || '' } : {}) });
  return out;
}
const regRec = (col, id) => withReg(col).find(r => r.id === id) || null;
const hosps = () => hospitalsWithStatus(withReg('hospitals').sort((a, b) => a.name.localeCompare(b.name)), store.list('hospstatus'), I(), S.inc);
const facs = () => facsWithStatus(withReg('medfacs').sort((a, b) => a.name.localeCompare(b.name)), store.list('medfacstatus'), I(), S.inc);
/** Save this page's record for a hospital or facility, and its name, address and location to the register. */
function saveLinked(col, rec, cat) {
  const cur = S.edit ? regRec(col, S.edit) : null;
  let fid = cur?.facilityId || null;
  if (fid && !updateFacility(fid, { name: rec.name, addr: rec.addr || undefined, ...(rec.lat != null ? { lat: rec.lat, lon: rec.lon } : {}) })) fid = null;
  if (!fid && !cur && rec.lat != null) fid = addFacility({ name: rec.name, cat, addr: rec.addr || undefined, lat: rec.lat, lon: rec.lon, src: 'added on Health' }).id;
  const id = S.edit || fid || undefined;
  const saved = store.put(col, { ...(cur ? {} : { lat: null, lon: null }), ...(id ? { id } : {}), ...(fid ? { facilityId: fid } : {}), ...rec });
  return saved.id;
}
const mineInc = (col) => S.inc ? store.list(col, r => r.incidentId === S.inc) : [];
const scenes = () => mineInc('mciscenes').sort((a, b) => (a.n || 0) - (b.n || 0));
const transports = () => mineInc('mcitransports').sort((a, b) => a.at.localeCompare(b.at));
const ems = () => mineInc('emsunits').sort((a, b) => (a.n || 0) - (b.n || 0));
const pds = () => store.list('powerdep').filter(r => countsFor(r, I(), S.inc)).sort((a, b) => (+b.count || 0) - (+a.count || 0));
const actions = () => mineInc('phactions').sort((a, b) => !!a.endedAt - !!b.endedAt || b.startedAt.localeCompare(a.startedAt));
const fatal = () => fatalityNow(mineInc('fatalities'));

// ── render ──────────────────────────────────────────────────────────────
function renderIncidents() {
  const list = incs();
  $('#inc').innerHTML = `<option value="">No incident (day-to-day status)</option>` + list.map(i => `<option value="${i.id}"${i.id === S.inc ? ' selected' : ''}>${esc(i.name || 'Untitled incident')}${i.exercise ? ' (exercise)' : ''}${i.status === 'closed' ? ' (closed)' : ''}</option>`).join('');
  if (S.inc && !list.some(i => i.id === S.inc)) S.inc = null;
  $('#inc').value = S.inc || '';
  $('#me').value = me() || '';
  $('#dirNames').innerHTML = directory().names.map(n => `<option>${esc(n)}</option>`).join('');
}
function render() {
  $('#exNote').innerHTML = isEx() ? '<p class="ffex"><b>EXERCISE.</b> Reports sent here show only in this exercise; real hospital and facility status is untouched.</p>' : '';
  $('#hospNames').innerHTML = hosps().map(h => `<option>${esc(h.name)}</option>`).join('');
  renderHosp(); renderEms(); renderFac(); renderPh(); drawMap();
}
function renderHosp() {
  const H = hosps(), t = hospTally(H);
  const bad = t.by.diversion + t.by.closed;
  $('#tnHosp').textContent = bad ? `(${bad} not open)` : H.length ? `(${H.length})` : '';
  $('#hTally').innerHTML = Object.entries(HOSP_STATUS).map(([k, v]) => t.by[k] ? `<span class="t${k === 'closed' || k === 'diversion' ? ' hot' : ''}" style="--c:${v.color}"><b>${t.by[k]}</b> ${esc(v.label.toLowerCase())}</span>` : '').join('')
    + (t.generator ? `<span class="t" style="--c:#ffd166"><b>${t.generator}</b> on generator</span>` : '') + (t.stale ? `<span class="t hot" style="--c:#ff9f1c"><b>${t.stale}</b> stale report${t.stale === 1 ? '' : 's'}</span>` : '');
  $('#beds').innerHTML = t.reported ? `<div class="hlbeds">${Object.entries(BED_KINDS).map(([k, v]) => `<span><b>${t.beds[k].toLocaleString('en-US')}</b>${esc(v)}</span>`).join('')}</div><p class="meta">Beds available across the hospitals that have reported (closed hospitals not counted).</p>` : '';
  $('#hosps').innerHTML = H.map(hospCard).join('') || '<p class="hint">No hospitals yet. Add each hospital that serves the county once. Hospitals in the Facilities register show here on their own. The list stays from incident to incident.</p>';
}
function hospCard(h) {
  const on = S.open === h.id, st = HOSP_STATUS[h.status], r = h.rec;
  const beds = r ? Object.entries(BED_KINDS).filter(([k]) => r.beds?.[k] !== '' && r.beds?.[k] != null).map(([k, v]) => `${v} ${r.beds[k]}`).join(' · ') : '';
  return `<div class="ccard${on ? ' on' : ''}" style="--c:${st.color}" data-open="${h.id}">
    <div class="ch"><span class="an">${esc((h.short || h.name).slice(0, 4))}</span><div class="am"><b>${esc(h.name)}</b><span>${esc(TRAUMA[h.trauma || ''] || '')}${h.specialties ? ` · ${esc(h.specialties)}` : ''}</span></div>${exTag(r)}${pill(st.color, st.label)}</div>
    ${r ? `<p class="hlrep${h.stale ? ' stale' : ''}">${beds ? `<span>Beds: ${esc(beds)}</span>` : ''}${r.power && r.power !== 'utility' ? ` <span style="color:${POWER[r.power].color}">${esc(POWER[r.power].label)}</span>` : ''}${r.water && r.water !== 'normal' ? ` <span style="color:${WATER[r.water].color}">${esc(WATER[r.water].label)}</span>` : ''}
      <span class="faint">${h.stale ? `Stale: ` : ''}${esc(when(r.at))} by ${esc(r.by || '?')} (${esc(REPORTERS[r.role] || 'ESF 8')})</span>${r.note ? `<span>${esc(r.note)}</span>` : ''}</p>` : ''}
    <div class="btns"><button class="small primary-soft" data-hrep="${h.id}">Status report</button></div>
    ${on ? `<div class="cd">${h.phone || h.addr ? `<p class="meta">${h.phone ? `<a href="tel:${esc(h.phone)}">${esc(h.phone)}</a>` : ''}${h.addr ? ` · ${esc(h.addr)}` : ''}</p>` : ''}${h.liaison ? `<p class="meta">Liaison: ${esc(h.liaison)}</p>` : ''}${h.note ? `<p class="meta">${esc(h.note)}</p>` : ''}
      ${hospHistory(h.id)}
      <div class="btns"><button class="small" data-edit="hosp">Edit hospital</button></div></div>` : ''}</div>`;
}
function hospHistory(id) {
  const rs = store.list('hospstatus', s => s.hospitalId === id && countsFor(s, I(), S.inc)).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8);
  return rs.length > 1 ? `<details class="jichist"><summary>Earlier reports (${rs.length - 1})</summary><ol>${rs.slice(1).map(r => `<li>${esc(when(r.at))}: ${esc(HOSP_STATUS[r.status]?.label || r.status)} by ${esc(r.by || '?')} (${esc(REPORTERS[r.role] || 'ESF 8')})${r.note ? `, ${esc(r.note)}` : ''}</li>`).join('')}</ol></details>` : '';
}
function renderEms() {
  const SC = scenes(), TX = transports(), E = ems();
  const left = SC.reduce((a, s) => a + sceneSummary(s, TX).leftN, 0);
  $('#tnEms').textContent = left ? `(${left} at scene)` : E.filter(emsOpen).length ? `(${E.filter(emsOpen).length})` : '';
  if (!S.inc) { for (const id of ['#scenes', '#emss']) $(id).innerHTML = '<p class="hint">Pick an incident to track casualty scenes, patients and EMS for it.</p>'; $('#arrivals').innerHTML = ''; return; }
  $('#scenes').innerHTML = SC.map(s => sceneCard(s, TX)).join('') || '<p class="hint">No casualty scenes. For a mass casualty incident, open a scene and keep its triage counts; record each transport as it leaves.</p>';
  const arr = arrivals(TX);
  $('#arrivals').innerHTML = Object.keys(arr).length ? `<div class="flbl">Patients sent, by hospital</div><table class="hltab"><thead><tr><th>Hospital</th>${TRANSPORTED.map(k => `<th style="color:${TRIAGE[k].color}">${esc(TRIAGE[k].label)}</th>`).join('')}<th>Total</th></tr></thead><tbody>${Object.entries(arr).sort((a, b) => b[1].total - a[1].total).map(([d, v]) => `<tr><td>${esc(d)}</td>${TRANSPORTED.map(k => `<td>${v[k] || 0}</td>`).join('')}<td><b>${v.total}</b></td></tr>`).join('')}</tbody></table>` : '';
  $('#emss').innerHTML = E.map(emsCard).join('') || '<p class="hint">No EMS resources logged. Add ambulances, strike teams and AMBUSes as they are requested or arrive.</p>';
}
function sceneCard(s, TX) {
  const m = sceneSummary(s, TX), on = S.open === s.id, c = m.left.red ? '#ff3b5c' : m.leftN ? '#ffd166' : '#2ee6a6';
  return `<div class="ccard${on ? ' on' : ''}${s.closed ? ' re' : ''}" style="--c:${c}" data-open="${s.id}">
    <div class="ch"><span class="an">S${s.n}</span><div class="am"><b>${esc(s.name || 'Scene')}</b><span>${m.total} patient${m.total === 1 ? '' : 's'} · ${m.movedN} transported · ${m.leftN} at the scene</span></div>${exTag(s)}${pill(c, s.closed ? 'Closed' : m.leftN ? `${m.leftN} waiting` : 'Clear')}</div>
    <div class="hltri">${Object.entries(TRIAGE).map(([k, v]) => `<span style="--c:${v.color}"><b>${m.counts[k]}</b>${esc(v.label)}${TRANSPORTED.includes(k) ? `<i>${m.left[k]} left</i>` : ''}</span>`).join('')}</div>
    ${m.over.length ? `<p class="warnl">More ${m.over.map(k => TRIAGE[k].label.toLowerCase()).join(' and ')} patients transported than counted at the scene. Update the scene count.</p>` : ''}
    ${!s.closed ? `<div class="btns"><button class="small primary-soft" data-tx="${s.id}">+ Transport</button><button class="small" data-scount="${s.id}">Update counts</button></div>` : ''}
    ${on ? `<div class="cd">${s.where ? `<p class="meta">${esc(s.where)}</p>` : ''}${s.lead ? `<p class="meta">Medical group or triage lead: ${esc(s.lead)}</p>` : ''}
      ${TX.filter(x => x.sceneId === s.id).length ? `<ol class="ffsteps">${TX.filter(x => x.sceneId === s.id).map(x => `<li>${esc(when(x.at))}: ${x.count} ${esc(TRIAGE[x.triage].label.toLowerCase())} to <b>${esc(x.dest)}</b>${x.unit ? ` by ${esc(x.unit)}` : ''}</li>`).join('')}</ol>` : ''}
      <div class="btns"><button class="small" data-sclose="${s.closed ? 'reopen' : 'close'}">${s.closed ? 'Reopen scene' : 'Scene clear, close it'}</button></div></div>` : ''}</div>`;
}
function emsCard(u) {
  const st = EMS_STATUS[u.status], on = S.open === u.id;
  return `<div class="ccard${on ? ' on' : ''}${emsOpen(u) ? '' : ' re'}" style="--c:${st.color}" data-open="${u.id}">
    <div class="ch"><span class="an">${u.count > 1 ? `${u.count}×` : 'EMS'}</span><div class="am"><b>${esc(u.name || EMS_KINDS[u.kind])}</b><span>${esc(EMS_KINDS[u.kind] || '')}${u.agency ? ` · ${esc(u.agency)}` : ''}${u.where ? ` · ${esc(u.where)}` : ''}</span></div>${exTag(u)}
      <select data-emsst="${u.id}" aria-label="Status of ${esc(u.name || EMS_KINDS[u.kind])}">${Object.entries(EMS_STATUS).map(([k, v]) => `<option value="${k}"${k === u.status ? ' selected' : ''}>${esc(v.label)}</option>`).join('')}</select></div>
    ${on ? `<div class="cd">${u.note ? `<p class="meta">${esc(u.note)}</p>` : ''}<p class="meta">Logged ${esc(when(u.createdAt))}${u.by ? ` by ${esc(u.by)}` : ''}${u.reqNo ? ` · ${esc(u.reqNo)}` : ''}</p><div class="btns"><button class="small" data-edit="ems">Edit</button></div></div>` : ''}</div>`;
}
function renderFac() {
  const F = facs(), f = $('#fFilter').value, concern = F.filter(mfConcern);
  $('#tnFac').textContent = concern.length ? `(${concern.length} need attention)` : F.length ? `(${F.length})` : '';
  $('#fTally').innerHTML = Object.entries(MF_STATUS).map(([k, v]) => { const n = F.filter(x => x.status === k).length; return n ? `<span class="t${k === 'evacuating' ? ' hot' : ''}" style="--c:${v.color}"><b>${n}</b> ${esc(v.label.toLowerCase())}</span>` : ''; }).join('')
    + (F.filter(x => x.rec?.power === 'none').length ? `<span class="t hot" style="--c:#ff3b5c"><b>${F.filter(x => x.rec?.power === 'none').length}</b> without power</span>` : '');
  const L = F.filter(x => !f || (f === 'concern' ? mfConcern(x) : x.status === f)).sort((a, b) => (MF_STATUS[b.status].rank - MF_STATUS[a.status].rank) || a.name.localeCompare(b.name));
  $('#facs').innerHTML = L.map(facCard).join('') || `<p class="hint">${F.length ? 'None with that filter.' : 'No medical facilities yet. Add nursing homes, assisted living, dialysis centers and others once. Those in the Facilities register show here on their own.'}</p>`;
  const P = pds();
  $('#pds').innerHTML = (P.length ? `<p class="hlpd"><b>${pdTotal(P).toLocaleString('en-US')}</b> people counted on power-dependent medical equipment in ${P.length} area${P.length === 1 ? '' : 's'}.</p>` : '')
    + (P.map(r => `<div class="ccard${S.open === r.id ? ' on' : ''}" style="--c:#ffafcc" data-open="${r.id}"><div class="ch"><div class="am"><b>${esc(r.area)}</b><span>${esc(PD_EQUIP[r.equip] || '')} · ${esc(PD_SOURCES[r.source] || '')}${r.asOf ? ` · as of ${esc(r.asOf)}` : ''}</span></div>${exTag(r)}${pill('#ffafcc', `${(+r.count || 0).toLocaleString('en-US')}`)}</div>
      ${S.open === r.id ? `<div class="cd">${r.note ? `<p class="meta">${esc(r.note)}</p>` : ''}<div class="btns"><button class="small" data-edit="pd">Edit</button><button class="small ghost" data-pdrm>Remove</button></div></div>` : ''}</div>`).join('')
      || '<p class="hint">Counts only, by ZIP code or place. HHS emPOWER gives Medicare beneficiaries on electricity-dependent equipment by ZIP; add the utility\'s critical care list and a STEAR count. Never names here; outreach lists stay with the agencies that hold them.</p>');
}
function facCard(x) {
  const on = S.open === x.id, st = MF_STATUS[x.status], r = x.rec;
  return `<div class="ccard${on ? ' on' : ''}" style="--c:${st.color}" data-open="${x.id}">
    <div class="ch"><div class="am"><b>${esc(x.name)}</b><span>${esc(MF_KINDS[x.kind] || '')}${x.capacity ? ` · ${esc(x.capacity)} beds` : ''}${x.generator ? ' · has a generator' : ''}</span></div>${exTag(r)}${pill(st.color, st.label)}</div>
    ${r ? `<p class="hlrep">${r.power ? `<span style="color:${POWER[r.power].color}">${esc(POWER[r.power].label)}</span>` : ''}${r.residents ? ` <span>${esc(r.residents)} residents or patients</span>` : ''}${r.moved ? ` <span>${esc(r.moved)} moved${r.dest ? ` to ${esc(r.dest)}` : ''}</span>` : ''}<span class="faint">${esc(when(r.at))} by ${esc(r.by || '?')}</span>${r.note ? `<span>${esc(r.note)}</span>` : ''}</p>` : ''}
    <div class="btns"><button class="small primary-soft" data-frep="${x.id}">Check in</button></div>
    ${on ? `<div class="cd">${x.phone || x.addr ? `<p class="meta">${x.phone ? `<a href="tel:${esc(x.phone)}">${esc(x.phone)}</a>` : ''}${x.addr ? ` · ${esc(x.addr)}` : ''}</p>` : ''}${x.note ? `<p class="meta">${esc(x.note)}</p>` : ''}<div class="btns"><button class="small" data-edit="fac">Edit facility</button></div></div>` : ''}</div>`;
}
function renderPh() {
  const A = actions(), f = $('#pFilter').value, open = A.filter(phOpen);
  $('#tnPh').textContent = open.length ? `(${open.length})` : '';
  if (!S.inc) { $('#phs').innerHTML = '<p class="hint">Pick an incident to track public health actions and fatalities for it.</p>'; $('#fatal').innerHTML = ''; return; }
  const F = fatal();
  $('#fatal').innerHTML = `<div class="hlfatal"><div><b>Fatalities confirmed: ${F ? (+F.confirmed || 0).toLocaleString('en-US') : 0}</b>
      <span>${F ? `${F.identified !== '' && F.identified != null ? `${esc(F.identified)} identified · ` : ''}${F.morgueCap ? `morgue space ${esc(F.morgueUsed || 0)} of ${esc(F.morgueCap)} used · ` : ''}${F.notified ? `notified: ${esc(F.notified)} · ` : ''}updated ${esc(when(F.at))} by ${esc(F.by || '?')}` : 'None reported. Update when the medical examiner or justice of the peace confirms a death.'}</span></div>
      <button class="small" data-add="fatal">Update</button></div>`;
  const L = A.filter(a => f === 'all' || phOpen(a));
  $('#phs').innerHTML = L.map(phCard).join('') || `<p class="hint">${A.length ? 'Nothing in effect.' : 'No public health actions yet: boil water notices, cooling or warming centers, smoke advisories, PODs, monitoring and counseling.'}</p>`;
}
function phCard(a) {
  const k = PH_KINDS[a.kind] || PH_KINDS.other, on = S.open === a.id;
  return `<div class="ccard${on ? ' on' : ''}${phOpen(a) ? '' : ' re'}" style="--c:${k.color}" data-open="${a.id}">
    <div class="ch"><div class="am"><b>${esc(a.title || k.label)}</b><span>${esc(k.label)}${a.where ? ` · ${esc(a.where)}` : ''}${a.hours ? ` · ${esc(a.hours)}` : ''}</span></div>${exTag(a)}${pill(phOpen(a) ? k.color : '#6b7a8c', phOpen(a) ? 'In effect' : 'Ended')}</div>
    ${on ? `<div class="cd">${a.note ? `<p class="meta">${esc(a.note)}</p>` : ''}<p class="meta">Started ${esc(when(a.startedAt))}${a.issuedBy ? ` · issued by ${esc(a.issuedBy)}` : ''}${a.endedAt ? ` · ended ${esc(when(a.endedAt))}` : ''}</p>
      <div class="btns"><button class="small" data-phend="${phOpen(a) ? 'end' : 'reopen'}">${phOpen(a) ? 'End it' : 'Back in effect'}</button><button class="small" data-edit="ph">Edit</button></div></div>` : ''}</div>`;
}

// ── forms ───────────────────────────────────────────────────────────────
function placeBtn(r) { const has = S.draft || (r.lat != null ? { lat: r.lat, lon: r.lon } : null); return `<div class="pwplace"><button type="button" class="small" data-place>${has ? 'Move on map' : 'Place on map'}</button><span class="meta" id="placeTxt">${has ? `${(+has.lat).toFixed(5)}, ${(+has.lon).toFixed(5)}` : 'Not placed yet'}</span></div>`; }
const opts = (o, cur, lab = (x) => x.label ?? x) => Object.entries(o).map(([k, x]) => `<option value="${k}"${k === cur ? ' selected' : ''}>${esc(lab(x))}</option>`).join('');
const FORMS = ['hosp', 'hrep', 'scene', 'tx', 'ems', 'fac', 'frep', 'pd', 'ph', 'fatal'];
const COL = { hosp: 'hospitals', ems: 'emsunits', fac: 'medfacs', pd: 'powerdep', ph: 'phactions', scene: 'mciscenes' };
const needInc = ['scene', 'tx', 'ems', 'ph', 'fatal'];
function openForm(kind, rec = null, target = null) {
  if (needInc.includes(kind) && !S.inc) return toast('Pick an incident first: this is kept with its incident.', true);
  closeForm(); S.form = kind; S.edit = rec?.id || null; S.target = target; S.draft = null;
  const f = $(`#f-${kind}`); f.classList.remove('hidden');
  const r = rec || {}, v = (k) => esc(r[k] ?? '');
  const save = (t) => `<div class="btns"><button class="primary" data-save>${t}</button><button class="ghost" data-cancel>Cancel</button>${rec && COL[kind] && ['hosp', 'fac'].includes(kind) ? '<button class="ghost danger" data-del>Remove</button>' : ''}</div>`;
  if (kind === 'hosp') f.innerHTML = `<h3>${rec ? `Edit ${esc(r.name)}` : 'New hospital'}</h3>
      <div class="row"><label>Name<input id="h_name" value="${v('name')}" placeholder="Texas Health Kaufman" autocomplete="off"></label><label>Short name<input id="h_short" value="${v('short')}" maxlength="6" placeholder="THK"></label></div>
      <div class="row"><label>Trauma level<select id="h_tr">${opts(TRAUMA, String(r.trauma ?? ''), x => x)}</select></label><label>Specialties<input id="h_sp" value="${v('specialties')}" placeholder="Stroke, STEMI, burn, pediatric, psych"></label></div>
      <div class="row"><label>Phone (ED or house supervisor)<input id="h_phone" type="tel" value="${v('phone')}"></label><label>Liaison<input id="h_li" value="${v('liaison')}" placeholder="Name and phone of the emergency manager"></label></div>
      <label>Address<input id="h_addr" value="${v('addr')}"></label>${placeBtn(r)}
      <label>Notes<input id="h_note" value="${v('note')}" placeholder="Helipad; decon capable; regional burn transfer to Parkland"></label>${save(rec ? 'Save' : 'Add hospital')}`;
  else if (kind === 'hrep') {
    const h = hosps().find(x => x.id === target), p = h?.rec || {};
    f.innerHTML = `<h3>Status report: ${esc(h?.name || '')}</h3>
      <div class="btns hlrole">${Object.entries(REPORTERS).map(([k, x]) => `<label class="chk"><input type="radio" name="hr_role" value="${k}"${k === (p.role || 'esf8') ? ' checked' : ''}> ${esc(x)}</label>`).join('')}</div>
      <div class="row"><label>Status<select id="hr_st">${opts(Object.fromEntries(Object.entries(HOSP_STATUS).filter(([k]) => k !== 'unknown')), p.status && p.status !== 'unknown' ? p.status : 'open')}</select></label><label>Power<select id="hr_pw">${opts(POWER, p.power || 'utility')}</select></label><label>Water<select id="hr_wa">${opts(WATER, p.water || 'normal')}</select></label></div>
      <div class="flbl">Beds available now (staffed and empty)</div>
      <div class="hlbedin">${Object.entries(BED_KINDS).map(([k, x]) => `<label>${esc(x)}<input type="number" min="0" step="1" data-bed="${k}" value="${esc(p.beds?.[k] ?? '')}" placeholder="?"></label>`).join('')}</div>
      <label>Notes<input id="hr_note" value="" placeholder="Diverting trauma only until 18:00; CT down; generator fuel 36 h"></label>
      <p class="meta">Leave a bed count blank if not known. Each report is kept with its time and sender; a report over ${STALE_H} hours old shows as stale.</p>${save('Send report')}`;
  } else if (kind === 'scene') f.innerHTML = `<h3>${rec ? 'Update scene counts' : 'New casualty scene'}</h3>
      <div class="row"><label>Scene<input id="s_name" value="${v('name')}" placeholder="FM 148 bus crash" autocomplete="off"></label><label>Medical group or triage lead<input id="s_lead" value="${v('lead')}"></label></div>
      <label>Where<input id="s_where" value="${v('where')}" placeholder="FM 148 at CR 4106; casualty collection point at the church lot"></label>
      <div class="flbl">Patients by START triage (counts only)</div>
      <div class="hlbedin">${Object.entries(TRIAGE).map(([k, x]) => `<label style="color:${x.color}">${esc(x.label)}<input type="number" min="0" step="1" data-tri="${k}" value="${esc(r.counts?.[k] ?? 0)}"></label>`).join('')}</div>
      ${placeBtn(r)}${save(rec ? 'Save counts' : 'Open scene')}`;
  else if (kind === 'tx') {
    const s = store.get('mciscenes', target), m = s ? sceneSummary(s, transports()) : null;
    f.innerHTML = `<h3>Transport from ${esc(s?.name || 'scene')}</h3>
      <div class="row"><label>Triage<select id="t_tri">${TRANSPORTED.map(k => `<option value="${k}">${esc(TRIAGE[k].label)}${m ? ` (${m.left[k]} left)` : ''}</option>`).join('')}</select></label><label>How many<input id="t_n" type="number" min="1" step="1" value="1"></label></div>
      <div class="row"><label>To (hospital)<input id="t_dest" list="hospNames" placeholder="Pick or type a hospital" autocomplete="off"></label><label>Unit<input id="t_unit" placeholder="Medic 12, AMBUS 3"></label></div>${save('Record transport')}`;
  } else if (kind === 'ems') f.innerHTML = `<h3>${rec ? 'Edit EMS resource' : 'EMS resource'}</h3>
      <div class="row"><label>Kind<select id="e_kind">${opts(EMS_KINDS, r.kind || 'als', x => x)}</select></label><label>How many<input id="e_n" type="number" min="1" step="1" value="${esc(r.count || 1)}"></label></div>
      <div class="row"><label>Name or unit IDs<input id="e_name" value="${v('name')}" placeholder="AST 4; Medic 21, 22"></label><label>Agency<input id="e_ag" value="${v('agency')}" placeholder="Kaufman County EMS; via EMTF 2"></label></div>
      <div class="row"><label>Where<input id="e_where" value="${v('where')}" placeholder="Staging at the county barn"></label><label>Request or mission no.<input id="e_no" value="${v('reqNo')}"></label></div>
      <label>Notes<input id="e_note" value="${v('note')}"></label>${save(rec ? 'Save' : 'Add')}`;
  else if (kind === 'fac') f.innerHTML = `<h3>${rec ? `Edit ${esc(r.name)}` : 'New medical facility'}</h3>
      <div class="row"><label>Name<input id="m_name" value="${v('name')}" autocomplete="off"></label><label>Kind<select id="m_kind">${opts(MF_KINDS, r.kind || 'nursing', x => x)}</select></label></div>
      <div class="row three"><label>Licensed beds<input id="m_cap" type="number" min="0" step="1" value="${v('capacity')}"></label><label>Phone<input id="m_phone" type="tel" value="${v('phone')}"></label><label class="chk"><input type="checkbox" id="m_gen"${r.generator ? ' checked' : ''}> Has a generator</label></div>
      <label>Address<input id="m_addr" value="${v('addr')}"></label>${placeBtn(r)}
      <label>Notes<input id="m_note" value="${v('note')}" placeholder="Evacuation agreement with ...; 12 residents on oxygen"></label>${save(rec ? 'Save' : 'Add facility')}`;
  else if (kind === 'frep') {
    const x = facs().find(y => y.id === target), p = x?.rec || {};
    f.innerHTML = `<h3>Check in: ${esc(x?.name || '')}</h3>
      <div class="row"><label>Status<select id="fr_st">${opts(Object.fromEntries(Object.entries(MF_STATUS).filter(([k]) => k !== 'unknown')), p.status && p.status !== 'unknown' ? p.status : 'normal')}</select></label><label>Power<select id="fr_pw">${opts(POWER, p.power || 'utility')}</select></label></div>
      <div class="row three"><label>Residents or patients now<input id="fr_res" type="number" min="0" step="1" value="${esc(p.residents ?? '')}"></label><label>Moved out<input id="fr_mv" type="number" min="0" step="1" value="${esc(p.moved ?? '')}"></label><label>Moved to<input id="fr_dest" value="${esc(p.dest || '')}" placeholder="Sister facility, hospital"></label></div>
      <label>Notes<input id="fr_note" placeholder="Needs 2 wheelchair vans; oxygen for 24 h"></label>${save('Save check-in')}`;
  } else if (kind === 'pd') f.innerHTML = `<h3>${rec ? 'Edit count' : 'People on power-dependent medical equipment'}</h3>
      <div class="row"><label>ZIP code or place<input id="p_area" value="${v('area')}" placeholder="75126; Crandall" autocomplete="off"></label><label>How many people<input id="p_n" type="number" min="0" step="1" value="${v('count')}"></label></div>
      <div class="row"><label>Equipment<select id="p_eq">${opts(PD_EQUIP, r.equip || 'any', x => x)}</select></label><label>Source<select id="p_src">${opts(PD_SOURCES, r.source || 'empower', x => x)}</select></label><label>As of<input id="p_asof" type="date" value="${v('asOf')}"></label></div>
      <label>Notes<input id="p_note" value="${v('note')}" placeholder="HHS emPOWER map, Kaufman County, monthly data"></label>
      <p class="meta">A count, never names. HHS emPOWER (empowerprogram.hhs.gov) shows Medicare beneficiaries who rely on electricity-dependent equipment by ZIP code.</p>${save(rec ? 'Save' : 'Add count')}`;
  else if (kind === 'ph') f.innerHTML = `<h3>${rec ? 'Edit action' : 'Public health action'}</h3>
      <div class="row"><label>Kind<select id="a_kind">${opts(PH_KINDS, r.kind || 'boil')}</select></label><label>Title<input id="a_title" value="${v('title')}" placeholder="Crandall boil water notice" autocomplete="off"></label></div>
      <div class="row"><label>Where<input id="a_where" value="${v('where')}" placeholder="City of Crandall water customers; First Baptist fellowship hall"></label><label>Hours or until<input id="a_hours" value="${v('hours')}" placeholder="10 am to 8 pm daily"></label></div>
      <label>Issued by<input id="a_by" value="${v('issuedBy')}" placeholder="City water utility; health authority; DSHS Region 2/3"></label>
      <label>Notes<input id="a_note" value="${v('note')}"></label>${placeBtn(r)}${save(rec ? 'Save' : 'Add')}`;
  else if (kind === 'fatal') {
    const p = fatal() || {};
    f.innerHTML = `<h3>Fatality count</h3>
      <div class="row three"><label>Confirmed deaths<input id="x_c" type="number" min="0" step="1" value="${esc(p.confirmed ?? 0)}"></label><label>Identified<input id="x_i" type="number" min="0" step="1" value="${esc(p.identified ?? '')}"></label><label>Morgue space used / total<span class="row"><input id="x_mu" type="number" min="0" step="1" value="${esc(p.morgueUsed ?? '')}"><input id="x_mc" type="number" min="0" step="1" value="${esc(p.morgueCap ?? '')}"></span></label></div>
      <label>Notified<input id="x_n" value="${esc(p.notified || '')}" placeholder="Justice of the Peace Pct 1; medical examiner; DSHS; funeral homes"></label>
      <label>Notes<input id="x_note" placeholder="Refrigerated trailer requested through STAR"></label>
      <p class="meta">Counts only. In Texas counties without a medical examiner, the justice of the peace holds the inquest. Every update is kept.</p>${save('Save count')}`;
  }
  f.querySelector('input:not([type=radio]):not([type=checkbox]), select')?.focus();
}
function closeForm() { for (const k of FORMS) { $(`#f-${k}`).classList.add('hidden'); $(`#f-${k}`).innerHTML = ''; } S.form = null; S.edit = null; S.target = null; S.draft = null; setPlacing(false); drawMap(); }
function saveForm() {
  if (!needMe()) return;
  const val = (id) => $(`#${id}`).value.trim(), pos = S.draft ? { lat: S.draft.lat, lon: S.draft.lon } : {};
  const ex = { exercise: isEx() }, k = S.form;
  if (k === 'hosp') {
    const rec = { name: val('h_name'), short: val('h_short'), trauma: val('h_tr'), specialties: val('h_sp'), phone: val('h_phone'), liaison: val('h_li'), addr: val('h_addr'), note: val('h_note'), ...pos };
    if (!rec.name) return toast('Name the hospital.', true);
    const id = saveLinked('hospitals', rec, 'hospital'); if (!S.edit) S.open = id;
  } else if (k === 'hrep') {
    const h = regRec('hospitals', S.target), beds = {};
    for (const i of $$('[data-bed]')) beds[i.dataset.bed] = i.value === '' ? '' : int(i.value);
    const role = $('[name=hr_role]:checked').value, rec = { hospitalId: S.target, status: val('hr_st'), power: val('hr_pw'), water: val('hr_wa'), beds, note: val('hr_note'), role, at: now(), by: me(), incidentId: S.inc || null, ...ex };
    const was = hosps().find(x => x.id === S.target)?.status;
    store.put('hospstatus', rec);
    if (was !== rec.status || rec.power !== 'utility' || rec.water !== 'normal' || rec.note) log(`${h.name}: ${HOSP_STATUS[rec.status].label.toLowerCase()}${rec.power !== 'utility' ? `, ${POWER[rec.power].label.toLowerCase()}` : ''}${rec.water !== 'normal' ? `, ${WATER[rec.water].label.toLowerCase()}` : ''}${rec.note ? ` (${rec.note})` : ''}. Reported by ${me()}, ${REPORTERS[role].toLowerCase()}.`, { hospitalId: S.target });
  } else if (k === 'scene') {
    const counts = Object.fromEntries($$('[data-tri]').map(i => [i.dataset.tri, int(i.value)]));
    const rec = { name: val('s_name'), lead: val('s_lead'), where: val('s_where'), counts, ...pos };
    if (!rec.name) return toast('Name the scene.', true);
    const tx = Object.entries(TRIAGE).map(([t, x]) => `${counts[t]} ${x.label.toLowerCase()}`).join(', ');
    if (S.edit) { store.put('mciscenes', { id: S.edit, ...rec }); log(`Casualty scene ${rec.name} counts updated: ${tx}.`, { sceneId: S.edit }); }
    else { const s = store.put('mciscenes', { incidentId: S.inc, n: store.list('mciscenes', x => x.incidentId === S.inc).length + 1, by: me(), closed: false, lat: null, lon: null, ...ex, ...rec }); S.open = s.id; log(`Casualty scene opened: ${rec.name}. ${tx}.`, { sceneId: s.id }); }
  } else if (k === 'tx') {
    const rec = { sceneId: S.target, triage: val('t_tri'), count: int(val('t_n')), dest: val('t_dest'), unit: val('t_unit') };
    if (!rec.count) return toast('How many patients?', true);
    if (!rec.dest) return toast('Which hospital are they going to?', true);
    const s = store.get('mciscenes', S.target);
    store.put('mcitransports', { incidentId: S.inc, at: now(), by: me(), ...ex, ...rec });
    log(`Transport from ${s.name}: ${rec.count} ${TRIAGE[rec.triage].label.toLowerCase()} to ${rec.dest}${rec.unit ? ` by ${rec.unit}` : ''}.`, { sceneId: S.target });
  } else if (k === 'ems') {
    const rec = { kind: val('e_kind'), count: Math.max(1, int(val('e_n'))), name: val('e_name'), agency: val('e_ag'), where: val('e_where'), reqNo: val('e_no'), note: val('e_note') };
    if (S.edit) store.put('emsunits', { id: S.edit, ...rec });
    else { const u = store.put('emsunits', { incidentId: S.inc, n: store.list('emsunits', x => x.incidentId === S.inc).length + 1, status: 'requested', by: me(), ...ex, ...rec }); S.open = u.id; log(`EMS requested: ${rec.count > 1 ? `${rec.count} × ` : ''}${EMS_KINDS[rec.kind]}${rec.agency ? ` from ${rec.agency}` : ''}${rec.reqNo ? ` (${rec.reqNo})` : ''}.`, { emsId: u.id }); }
  } else if (k === 'fac') {
    const rec = { name: val('m_name'), kind: val('m_kind'), capacity: val('m_cap'), phone: val('m_phone'), generator: $('#m_gen').checked, addr: val('m_addr'), note: val('m_note'), ...pos };
    if (!rec.name) return toast('Name the facility.', true);
    const id = saveLinked('medfacs', rec, rec.kind === 'dialysis' ? 'clinic' : 'nursing'); if (!S.edit) S.open = id;
  } else if (k === 'frep') {
    const x = regRec('medfacs', S.target);
    const rec = { facId: S.target, status: val('fr_st'), power: val('fr_pw'), residents: val('fr_res') === '' ? '' : int(val('fr_res')), moved: val('fr_mv') === '' ? '' : int(val('fr_mv')), dest: val('fr_dest'), note: val('fr_note'), at: now(), by: me(), incidentId: S.inc || null, ...ex };
    store.put('medfacstatus', rec);
    log(`${x.name} (${MF_KINDS[x.kind]?.toLowerCase() || 'facility'}): ${MF_STATUS[rec.status].label.toLowerCase()}, ${POWER[rec.power].label.toLowerCase()}${rec.moved ? `, ${rec.moved} moved${rec.dest ? ` to ${rec.dest}` : ''}` : ''}${rec.note ? ` (${rec.note})` : ''}.`, { facId: S.target });
  } else if (k === 'pd') {
    const rec = { area: val('p_area'), count: int(val('p_n')), equip: val('p_eq'), source: val('p_src'), asOf: val('p_asof'), note: val('p_note') };
    if (!rec.area) return toast('Give the ZIP code or place.', true);
    if (S.edit) store.put('powerdep', { id: S.edit, ...rec }); else store.put('powerdep', { incidentId: isEx() ? S.inc : null, by: me(), ...ex, ...rec });
  } else if (k === 'ph') {
    const rec = { kind: val('a_kind'), title: val('a_title'), where: val('a_where'), hours: val('a_hours'), issuedBy: val('a_by'), note: val('a_note'), ...pos };
    if (S.edit) store.put('phactions', { id: S.edit, ...rec });
    else { const a = store.put('phactions', { incidentId: S.inc, startedAt: now(), endedAt: null, by: me(), lat: null, lon: null, ...ex, ...rec }); S.open = a.id; log(`Public health: ${PH_KINDS[rec.kind].label.toLowerCase()} in effect${rec.title ? `: ${rec.title}` : ''}${rec.where ? ` (${rec.where})` : ''}${rec.issuedBy ? `, issued by ${rec.issuedBy}` : ''}.`, { phId: a.id }); }
  } else if (k === 'fatal') {
    const opt = (id) => val(id) === '' ? '' : int(val(id));
    const rec = { confirmed: int(val('x_c')), identified: opt('x_i'), morgueUsed: opt('x_mu'), morgueCap: opt('x_mc'), notified: val('x_n'), note: val('x_note') };
    const was = fatal();
    store.put('fatalities', { incidentId: S.inc, at: now(), by: me(), ...ex, ...rec });
    log(`Fatalities confirmed: ${rec.confirmed}${was ? ` (was ${was.confirmed})` : ''}${rec.note ? `. ${rec.note}` : ''}.`);
  }
  closeForm(); render();
}
/** Hospitals, nursing homes and dialysis clinics in the facilities register show here on their own. Link
 *  older records that were copied from the library (fromLib), so they do not show twice. */
function linkOld() {
  const L = loadFacilities(), R = new Set(L.map(f => f.id)), nm = (x) => String(x || '').trim().toLowerCase();
  for (const col of ['hospitals', 'medfacs']) {
    const recs = store.list(col), taken = new Set(recs.flatMap(r => [r.facilityId, r.fromLib]).filter(Boolean));
    for (const r of recs) {
      if (r.facilityId) continue;
      if (r.fromLib && R.has(r.fromLib)) { store.put(col, { id: r.id, facilityId: r.fromLib }); continue; }
      // same name as a register facility of the right kind that nothing links yet
      const f = L.find(x => REG[col](x) && !taken.has(x.id) && nm(x.name) === nm(r.name));
      if (f) { taken.add(f.id); store.put(col, { id: r.id, facilityId: f.id }); }
    }
  }
}
function importFacilities() {
  linkOld(); render();
  toast('Hospitals, nursing homes and dialysis clinics in the Facilities register show here on their own. Add more on the <a href="facilities.html">Facilities</a> page or with + Facility on the map.');
}

// ── map ─────────────────────────────────────────────────────────────────
const map = new maplibregl.Map({ container: 'map', style: buildStyle('dark'), center: [-96.45, 32.6], zoom: 9, attributionControl: { compact: true } });
map.addControl(new maplibregl.NavigationControl({ showCompass: true }), 'top-right');
map.addControl(new maplibregl.ScaleControl({ unit: 'imperial' }), 'bottom-right');
let mapReady = false, fitted = false;
map.on('load', () => {
  for (const s of ['hosp', 'fac', 'ph', 'scene', 'draft']) map.addSource(s, { type: 'geojson', data: EMPTY });
  map.addLayer({ id: 'ph', type: 'circle', source: 'ph', paint: { 'circle-radius': 7, 'circle-color': ['get', 'color'], 'circle-stroke-color': '#04070b', 'circle-stroke-width': 1.5 } });
  map.addLayer({ id: 'fac', type: 'circle', source: 'fac', paint: { 'circle-radius': ['case', ['get', 'sel'], 9, 7], 'circle-color': ['get', 'color'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 1 } });
  map.addLayer({ id: 'hosp', type: 'circle', source: 'hosp', paint: { 'circle-radius': ['case', ['get', 'sel'], 15, 13], 'circle-color': ['get', 'color'], 'circle-stroke-color': '#04070b', 'circle-stroke-width': 2 } });
  map.addLayer({ id: 'hosp-n', type: 'symbol', source: 'hosp', layout: { 'text-field': 'H', 'text-size': 13, 'text-font': ['Noto Sans Bold'], 'text-allow-overlap': true }, paint: { 'text-color': '#04070b' } });
  map.addLayer({ id: 'scene', type: 'circle', source: 'scene', paint: { 'circle-radius': 11, 'circle-color': ['get', 'color'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 2.5 } });
  map.addLayer({ id: 'draft', type: 'circle', source: 'draft', paint: { 'circle-radius': 9, 'circle-color': '#fff', 'circle-stroke-color': '#ff3b5c', 'circle-stroke-width': 3 } });
  addBoundaries(map, { before: 'ph' });
  layerPanel(map, { key: 'health', groups: [
    { id: 'hosp', label: 'Hospitals (by status)', swatch: '#2ee6a6', layers: ['hosp', 'hosp-n'], on: true },
    { id: 'scene', label: 'Casualty scenes', swatch: '#ff3b5c', layers: ['scene'], on: true },
    { id: 'fac', label: 'Medical facilities (by status)', swatch: '#f4a3c0', layers: ['fac'], on: true },
    { id: 'ph', label: 'Public health sites', swatch: '#ff9f1c', layers: ['ph'], on: true },
    ...BOUNDARY_GROUPS] });
  mapReady = true; drawMap();
});
const pt = (x, props) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [+x.lon, +x.lat] }, properties: { id: x.id, sel: S.open === x.id, ...props } });
const placed = (a) => a.filter(x => x.lat != null && isFinite(x.lat));
function drawMap() {
  if (!mapReady) return;
  const H = placed(hosps()), F = placed(facs()), P = placed(actions().filter(phOpen)), SC = placed(scenes().filter(s => !s.closed)), TX = transports();
  map.getSource('hosp').setData({ type: 'FeatureCollection', features: H.map(h => pt(h, { color: HOSP_STATUS[h.status].color })) });
  map.getSource('fac').setData({ type: 'FeatureCollection', features: F.map(f => pt(f, { color: MF_STATUS[f.status].color })) });
  map.getSource('ph').setData({ type: 'FeatureCollection', features: P.map(a => pt(a, { color: (PH_KINDS[a.kind] || PH_KINDS.other).color })) });
  map.getSource('scene').setData({ type: 'FeatureCollection', features: SC.map(s => { const m = sceneSummary(s, TX); return pt(s, { color: m.left.red ? '#ff3b5c' : m.leftN ? '#ffd166' : '#2ee6a6' }); }) });
  map.getSource('draft').setData(S.draft ? { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [S.draft.lon, S.draft.lat] }, properties: {} }] } : EMPTY);
  const all = [...H, ...F, ...SC];
  if (!fitted && all.length) { fitted = true; const b = new maplibregl.LngLatBounds(); all.forEach(p => b.extend([+p.lon, +p.lat])); map.fitBounds(b, { padding: 80, maxZoom: 13, duration: 0 }); }
  $('#legend').innerHTML = Object.entries(HOSP_STATUS).map(([, v]) => `<span><i style="background:${v.color}"></i>Hospital ${esc(v.label.toLowerCase())}</span>`).join('') + '<span><i style="background:#ff3b5c;border:2px solid #fff"></i>Casualty scene</span>';
}
function setPlacing(on) { S.place = on; $('#placing').classList.toggle('hidden', !on); map.getCanvas().style.cursor = on ? 'crosshair' : ''; }
map.on('click', (e) => {
  if (S.place) { S.draft = { lat: e.lngLat.lat, lon: e.lngLat.lng }; setPlacing(false); const t = $('#placeTxt'); if (t) t.textContent = `${S.draft.lat.toFixed(5)}, ${S.draft.lon.toFixed(5)}`; drawMap(); return; }
  const f = map.queryRenderedFeatures(e.point, { layers: ['hosp', 'scene', 'fac', 'ph'].filter(l => map.getLayer(l)) })[0];
  if (f) { setTab({ hosp: 'hosp', scene: 'ems', fac: 'fac', ph: 'ph' }[f.layer.id] || 'hosp'); S.open = f.properties.id; render(); document.querySelector(`[data-open="${f.properties.id}"]`)?.scrollIntoView({ block: 'center' }); }
});
for (const l of ['hosp', 'scene', 'fac', 'ph']) { map.on('mouseenter', l, () => { if (!S.place) map.getCanvas().style.cursor = 'pointer'; }); map.on('mouseleave', l, () => { if (!S.place) map.getCanvas().style.cursor = ''; }); }
$('#bPlaceCancel').addEventListener('click', () => setPlacing(false));

// ── events ──────────────────────────────────────────────────────────────
function setTab(t) { S.tab = t; $$('[data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === t)); $$('.pwtab').forEach(s => s.classList.toggle('hidden', s.id !== `tab-${t}`)); try { localStorage.setItem('emt:hlTab', t); } catch { /* none */ } }
$('#inc').addEventListener('change', (e) => { S.inc = e.target.value || null; S.open = null; closeForm(); if (S.inc) store.saveSettings({ lastIncident: S.inc }); const u = new URL(location.href); if (S.inc) u.searchParams.set('incident', S.inc); else u.searchParams.delete('incident'); history.replaceState(null, '', u); render(); });
$('#me').addEventListener('change', (e) => setCurrentUser(e.target.value.trim()));
$('#fFilter').addEventListener('change', renderFac);
$('#pFilter').addEventListener('change', renderPh);
document.addEventListener('change', (e) => {
  const es = e.target.dataset.emsst;
  if (es) { if (!needMe()) { renderEms(); return; } const u = store.get('emsunits', es); store.put('emsunits', { id: es, status: e.target.value, times: { ...(u.times || {}), [e.target.value]: now() } }); log(`EMS ${u.name || EMS_KINDS[u.kind]}: ${EMS_STATUS[e.target.value].label.toLowerCase()}.`, { emsId: es }); render(); }
});
document.addEventListener('click', (e) => {
  const tb = e.target.closest('[data-tab]'); if (tb) return setTab(tb.dataset.tab);
  if (e.target.closest('[data-place]')) { setPlacing(true); return; }
  const add = e.target.closest('[data-add]')?.dataset.add; if (add) return openForm(add);
  const imp = e.target.closest('[data-import]')?.dataset.import; if (imp) return importFacilities(imp);
  if (e.target.closest('[data-save]')) return saveForm();
  if (e.target.closest('[data-cancel]')) return closeForm();
  if (e.target.closest('[data-del]')) { const col = COL[S.form], r = ['hospitals', 'medfacs'].includes(col) ? regRec(col, S.edit) : store.get(col, S.edit); if (r?.facilityId && confirm(`Remove ${r.name} from this list? Its reports stay on the log, and it stays in the Facilities register.`)) { store.put(col, { id: r.id, facilityId: r.facilityId, name: r.name, hidden: true }); closeForm(); render(); return; } if (r && !r.facilityId && confirm(`Remove ${r.name} from the list? Its reports stay on the log.`)) { store.put(col, { id: r.id, deletedAt: now() }); closeForm(); render(); } return; }
  const csv = e.target.closest('[data-csv]')?.dataset.csv; if (csv) return exportCsv(csv);
  const hr = e.target.closest('[data-hrep]')?.dataset.hrep; if (hr) return openForm('hrep', null, hr);
  const fr = e.target.closest('[data-frep]')?.dataset.frep; if (fr) return openForm('frep', null, fr);
  const tx = e.target.closest('[data-tx]')?.dataset.tx; if (tx) return openForm('tx', null, tx);
  const sc = e.target.closest('[data-scount]')?.dataset.scount; if (sc) return openForm('scene', store.get('mciscenes', sc));
  if (e.target.closest('select, input, .hltri')) return;
  const card = e.target.closest('[data-open]');
  if (card && !e.target.closest('.cd') && !e.target.closest('.btns')) { S.open = S.open === card.dataset.open ? null : card.dataset.open; render(); return; }
  const id = S.open; if (!id) return;
  const ed = e.target.dataset.edit; if (ed) return openForm(ed, ['hospitals', 'medfacs'].includes(COL[ed]) ? regRec(COL[ed], id) : store.get(COL[ed], id));
  if (e.target.closest('[data-pdrm]')) { if (confirm('Remove this count?')) { store.put('powerdep', { id, deletedAt: now() }); render(); } return; }
  const cl = e.target.dataset.sclose;
  if (cl) { if (!needMe()) return; const s = store.get('mciscenes', id); store.put('mciscenes', { id, closed: cl === 'close', closedAt: cl === 'close' ? now() : null }); log(`Casualty scene ${s.name} ${cl === 'close' ? 'clear and closed' : 'reopened'}.`, { sceneId: id }); render(); return; }
  const pe = e.target.dataset.phend;
  if (pe) { if (!needMe()) return; const a = store.get('phactions', id); store.put('phactions', { id, endedAt: pe === 'end' ? now() : null }); log(`Public health: ${(a.title || PH_KINDS[a.kind].label)} ${pe === 'end' ? 'ended' : 'back in effect'}.`, { phId: id }); render(); }
});
function exportCsv(kind) {
  let rows, name;
  if (kind === 'hosp') { name = 'hospital_status'; rows = [['Hospital', 'Trauma', 'Status', 'Reported', 'By', 'Role', ...Object.values(BED_KINDS).map(b => `${b} beds`), 'Power', 'Water', 'Notes', 'Stale', 'Exercise']]; for (const h of hosps()) { const r = h.rec || {}; rows.push([h.name, TRAUMA[h.trauma || ''] || '', HOSP_STATUS[h.status].label, r.at || '', r.by || '', REPORTERS[r.role] || '', ...Object.keys(BED_KINDS).map(b => r.beds?.[b] ?? ''), POWER[r.power]?.label || '', WATER[r.water]?.label || '', r.note || '', h.stale ? 'yes' : '', r.exercise ? 'yes' : '']); } }
  if (kind === 'patients') { if (!S.inc) return toast('Pick an incident first.', true); name = 'patient_transports'; rows = [['Scene', 'Time', 'Triage', 'Count', 'To', 'Unit', 'Recorded by', 'Exercise']]; const sc = Object.fromEntries(scenes().map(s => [s.id, s.name])); for (const x of transports()) rows.push([sc[x.sceneId] || '', x.at, TRIAGE[x.triage].label, x.count, x.dest, x.unit, x.by, x.exercise ? 'yes' : '']); }
  if (kind === 'fac') { name = 'medical_facilities'; rows = [['Facility', 'Kind', 'Licensed beds', 'Status', 'Power', 'Residents now', 'Moved', 'Moved to', 'Checked', 'By', 'Notes', 'Exercise']]; for (const x of facs()) { const r = x.rec || {}; rows.push([x.name, MF_KINDS[x.kind] || '', x.capacity || '', MF_STATUS[x.status].label, POWER[r.power]?.label || '', r.residents ?? '', r.moved ?? '', r.dest || '', r.at || '', r.by || '', r.note || '', r.exercise ? 'yes' : '']); } }
  if (kind === 'ph') { if (!S.inc) return toast('Pick an incident first.', true); name = 'public_health_actions'; rows = [['Kind', 'Title', 'Where', 'Hours', 'Issued by', 'Started', 'Ended', 'Notes', 'Exercise']]; for (const a of actions()) rows.push([PH_KINDS[a.kind]?.label, a.title, a.where, a.hours, a.issuedBy, a.startedAt, a.endedAt || '', a.note, a.exercise ? 'yes' : '']); }
  download(`${fileBase()}_${name}.csv`, rows.map(r => r.map(q).join(',')).join('\r\n'), 'text/csv');
}
$('#bStatus').addEventListener('click', () => {
  const box = $('#statusBox'); if (!box.classList.contains('hidden')) { box.classList.add('hidden'); return; }
  const txt = statusText({ incident: inc(), hospitals: hosps(), ems: ems(), scenes: scenes(), transports: transports(), facs: facs(), pd: pds(), actions: actions(), fatal: fatal() });
  box.innerHTML = `<h3>Public Health and Medical status</h3><textarea id="stTxt" rows="${Math.min(18, txt.split('\n').length + 1)}">${esc(txt)}</textarea><div class="btns"><button class="small" id="stCopy">Copy</button>${S.inc ? '<button class="small primary-soft" id="stLog">Put on the log</button>' : ''}<button class="small ghost" id="stClose">Close</button></div>`;
  box.classList.remove('hidden');
});
$('#statusBox').addEventListener('click', async (e) => {
  if (e.target.id === 'stClose') $('#statusBox').classList.add('hidden');
  if (e.target.id === 'stCopy') { try { await navigator.clipboard.writeText($('#stTxt').value); toast('Copied.'); } catch { $('#stTxt').select(); toast('Select all and copy.', true); } }
  if (e.target.id === 'stLog') { if (!needMe()) return; store.put('log', { incidentId: S.inc, kind: 'report', text: $('#stTxt').value, at: now(), from: me(), fromPosition: positionOf(me(), S.inc) || '', esf: 8, exercise: isEx() }); toast('ESF 8 status is on the log.'); $('#statusBox').classList.add('hidden'); }
});
attachAddFacility(map, { defaultCat: 'hospital' });
onFacilities(() => { if (!S.form) render(); });
for (const c of ['hospitals', 'hospstatus', 'emsunits', 'mciscenes', 'mcitransports', 'medfacs', 'medfacstatus', 'powerdep', 'phactions', 'fatalities', 'incidents']) store.on(c, () => { if (c === 'incidents') renderIncidents(); if (!S.form) render(); });
// A hospital report goes stale with time: redraw every few minutes.
setInterval(() => { if (!S.form) renderHosp(); }, 5 * 60000);

// ── start ───────────────────────────────────────────────────────────────
S.inc = new URLSearchParams(location.search).get('incident') || null;
try { const t = localStorage.getItem('emt:hlTab'); if (['hosp', 'ems', 'fac', 'ph'].includes(t)) setTab(t); } catch { /* none */ }
linkOld(); renderIncidents(); render(); autoSync();
