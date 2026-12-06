// Search and Rescue (ESF 9): rescue requests by priority with outcomes,
// teams with personnel accountability (PAR) checks, search sectors drawn on
// the map with the coverage reached, and structures searched with the FEMA
// search assessment marking. Changes go on the incident log.
/* global maplibregl */
import * as store from './store.js';
import { esc } from './store.js';
import { mountShell } from './shell.js';
import { currentUser, setCurrentUser, directory, positionOf } from './messaging.js';
import { buildStyle } from './mapview.js';
import { when } from './when.js';
import { addBoundaries, BOUNDARY_GROUPS, layerPanel } from './maplayers.js';
import { typeOf } from './fieldlib.js';
import {
  TEAM_KINDS, TEAM_STATUS, teamOpen, PAR_MIN, parAge, parOverdue,
  SITUATIONS, PRIORITY, defaultPriority, REQ_STATUS, OUTCOMES, reqOpen, reqOrder, waited, fromReport,
  COVERAGE, SECTOR_STATUS, STRUCT_RESULT, xCode, totals, statusText,
} from './sarlib.js';

mountShell({ module: 'sar' });
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const S = { inc: null, tab: 'req', form: null, edit: null, target: null, open: null, place: null, draft: null, drawing: null };
function toast(msg, err, ms = 4500) { const t = $('#toast'); t.innerHTML = msg; t.classList.toggle('err', !!err); t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), ms); }
const me = () => currentUser();
const needMe = () => { if (me()) return true; toast('Type your name in "You are" first, so the entry is credited to you.', true); $('#me').focus(); return false; };
const needInc = () => { if (S.inc) return true; toast('Pick an incident first: search and rescue is kept with its incident.', true); return false; };
const incs = () => store.list('incidents').sort((a, b) => (a.status === 'closed') - (b.status === 'closed') || b.updatedAt.localeCompare(a.updatedAt));
const inc = () => S.inc && store.get('incidents', S.inc);
const isEx = () => !!inc()?.exercise;
const now = () => new Date().toISOString();
const int = (v) => Math.max(0, Math.round(+v || 0));
function download(name, text, type) { const u = URL.createObjectURL(new Blob([text], { type })); const l = document.createElement('a'); l.href = u; l.download = name; l.click(); setTimeout(() => URL.revokeObjectURL(u), 2000); }
const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
const fileBase = () => (inc()?.name || 'sar').replace(/[^\w-]+/g, '_');
const EMPTY = { type: 'FeatureCollection', features: [] };
function log(text, extra = {}) { store.put('log', { incidentId: S.inc || null, kind: 'action', text, at: now(), from: me() || '', fromPosition: positionOf(me(), S.inc) || '', auto: true, esf: 9, exercise: isEx(), ...extra }); }
const pill = (c, label) => `<span class="ast" style="border-color:${c};color:${c}">${esc(label)}</span>`;
const mins = (m) => m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;

// ── data ────────────────────────────────────────────────────────────────
const mine = (col) => S.inc ? store.list(col, r => r.incidentId === S.inc) : [];
const reqs = () => mine('sarreqs');
const teams = () => mine('sarteams').sort((a, b) => (a.n || 0) - (b.n || 0));
const sectors = () => mine('sarsectors').sort((a, b) => (a.n || 0) - (b.n || 0));
const structs = () => mine('sarstructs').sort((a, b) => b.at.localeCompare(a.at));
const teamName = (id) => store.get('sarteams', id)?.name || '';
const sectorName = (id) => { const s = store.get('sarsectors', id); return s ? `${s.n}. ${s.name}` : ''; };
const nextN = (col) => store.list(col, r => r.incidentId === S.inc).length + 1;

// ── render ──────────────────────────────────────────────────────────────
function renderIncidents() {
  const list = incs();
  $('#inc').innerHTML = list.length ? list.map(i => `<option value="${i.id}"${i.id === S.inc ? ' selected' : ''}>${esc(i.name || 'Untitled incident')}${i.exercise ? ' (exercise)' : ''}${i.status === 'closed' ? ' (closed)' : ''}</option>`).join('') : '<option value="">No incidents yet</option>';
  if (!S.inc || !list.some(i => i.id === S.inc)) S.inc = store.settings().lastIncident && list.some(i => i.id === store.settings().lastIncident) ? store.settings().lastIncident : list.find(i => i.status !== 'closed')?.id || list[0]?.id || null;
  $('#inc').value = S.inc || '';
  $('#me').value = me() || '';
  $('#dirNames').innerHTML = directory().names.map(n => `<option>${esc(n)}</option>`).join('');
}
function render() {
  $('#exNote').innerHTML = isEx() ? '<p class="ffex"><b>EXERCISE.</b> Everything here belongs to this exercise.</p>' : '';
  if (!S.inc) { for (const id of ['#reqs', '#teams', '#sectors', '#structs']) $(id).innerHTML = '<p class="hint">Create an incident on the Incident Log first.</p>'; return; }
  renderPar(); renderTally(); renderReqs(); renderTeams(); renderSectors(); renderStructs(); drawMap();
}
function renderPar() {
  const od = teams().filter(t => parOverdue(t));
  $('#parAlert').innerHTML = od.length ? `<div class="srpar"><b>PAR overdue:</b> ${od.map(t => `<span>${esc(t.name)} (${mins(parAge(t))} since contact) <button class="small" data-par="${t.id}">Contact made</button></span>`).join('')}</div>` : '';
}
function renderTally() {
  const t = totals({ reqs: reqs(), structs: structs() });
  $('#tTally').innerHTML = `<span class="t${t.waiting ? ' hot' : ''}" style="--c:#ff3b5c"><b>${t.waiting}</b> waiting</span><span class="t" style="--c:#ff9f1c"><b>${t.assigned}</b> team assigned</span><span class="t" style="--c:#2ee6a6"><b>${t.rescued}</b> rescued</span><span class="t" style="--c:#4cc9f0"><b>${t.assisted}</b> assisted</span>${t.deceased ? `<span class="t" style="--c:#8d99ae"><b>${t.deceased}</b> deceased</span>` : ''}${t.structs ? `<span class="t" style="--c:#c77dff"><b>${t.structs}</b> structures</span>` : ''}`;
}
function renderReqs() {
  const R = reqs(), f = $('#rFilter').value, open = R.filter(reqOpen), p1 = open.filter(r => +r.priority === 1).length;
  $('#tnReq').textContent = open.length ? `(${open.length}${p1 ? `, ${p1} P1` : ''})` : '';
  const L = R.filter(r => f === 'all' || (f === 'resolved' ? !reqOpen(r) : f === 'new' ? r.status === 'new' : reqOpen(r))).sort((a, b) => reqOpen(b) - reqOpen(a) || reqOrder(a, b));
  $('#reqs').innerHTML = L.map(reqCard).join('') || `<p class="hint">${R.length ? 'None with that filter.' : 'No rescue requests yet. Add each call as it comes in, or bring in field reports of people trapped or needing rescue.'}</p>`;
}
function reqCard(r) {
  const on = S.open === r.id, p = PRIORITY[r.priority] || PRIORITY[3], st = REQ_STATUS[r.status], o = reqOpen(r);
  const outcome = r.status === 'resolved' ? [r.rescued ? `${r.rescued} rescued` : '', r.assisted ? `${r.assisted} assisted` : '', r.deceased ? `${r.deceased} deceased` : '', r.outcome && !['rescued', 'assisted', 'deceased'].includes(r.outcome) ? OUTCOMES[r.outcome] : ''].filter(Boolean).join(', ') : '';
  return `<div class="ccard${on ? ' on' : ''}${o ? '' : ' re'}" style="--c:${o ? p.color : st.color}" data-open="${r.id}">
    <div class="ch"><span class="an">R${r.n}</span><div class="am"><b>${esc(r.location || 'Location not given')}</b><span>${esc(String(r.people))} ${+r.people === 1 ? 'person' : 'people'} · ${esc(SITUATIONS[r.situation] || '')}${r.teamId ? ` · ${esc(teamName(r.teamId))}` : ''}</span></div>${r.exercise ? '<span class="ex">EX</span>' : ''}${o ? pill(p.color, p.label) : pill(st.color, st.label)}</div>
    <p class="srsub">${o ? (r.status === 'new' ? `Waiting ${mins(waited(r))} for a team` : `Team assigned · ${mins(waited(r))} since the call`) : `${esc(outcome || st.label)} · ${mins(waited(r))} from call to resolved`}${r.lat == null ? ' · not on the map' : ''}</p>
    ${o ? `<div class="btns"><select data-assign="${r.id}" aria-label="Assign a team to R${r.n}"><option value="">${r.teamId ? 'Change team…' : 'Assign a team…'}</option>${teams().filter(teamOpen).map(t => `<option value="${t.id}"${t.id === r.teamId ? ' selected' : ''}>${esc(t.name)} (${esc(TEAM_STATUS[t.status].label.toLowerCase())})</option>`).join('')}</select><button class="small primary-soft" data-resolve="${r.id}">Resolve</button></div>` : ''}
    ${on ? `<div class="cd">${r.note ? `<p class="meta">${esc(r.note)}</p>` : ''}${r.contact ? `<p class="meta">Callback: <a href="tel:${esc(r.contact)}">${esc(r.contact)}</a></p>` : ''}<p class="meta">Received ${esc(when(r.at || r.createdAt))}${r.source ? ` from ${esc(r.source)}` : ''}${r.by ? ` · entered by ${esc(r.by)}` : ''}${r.fromReport ? ' · from a field report' : ''}${r.resolvedAt ? ` · resolved ${esc(when(r.resolvedAt))}` : ''}</p>
      <div class="btns"><button class="small" data-edit="req">Edit</button>${o ? '<button class="small ghost" data-cancelreq>Cancel request</button>' : '<button class="small ghost" data-reopen>Reopen</button>'}</div></div>` : ''}</div>`;
}
function renderTeams() {
  const T = teams(), open = T.filter(teamOpen), od = open.filter(t => parOverdue(t));
  $('#tnTeam').textContent = od.length ? `(${od.length} PAR due)` : open.length ? `(${open.length})` : '';
  $('#teams').innerHTML = T.sort((a, b) => teamOpen(b) - teamOpen(a) || a.n - b.n).map(teamCard).join('') || '<p class="hint">No teams yet. Add each team or task force as it is requested or checks in.</p>';
}
function teamCard(t) {
  const on = S.open === t.id, st = TEAM_STATUS[t.status], a = parAge(t), od = parOverdue(t);
  const work = reqs().filter(r => reqOpen(r) && r.teamId === t.id), sec = sectors().filter(s => s.teamId === t.id && s.status !== 'done');
  return `<div class="ccard${on ? ' on' : ''}${teamOpen(t) ? '' : ' re'}" style="--c:${od ? '#ff3b5c' : st.color}" data-open="${t.id}">
    <div class="ch"><span class="an">T${t.n}</span><div class="am"><b>${esc(t.name)}</b><span>${esc(TEAM_KINDS[t.kind] || '')}${t.size ? ` · ${esc(t.size)} people` : ''}${t.leader ? ` · ${esc(t.leader)}` : ''}</span></div>${t.exercise ? '<span class="ex">EX</span>' : ''}
      <select data-tst="${t.id}" aria-label="Status of ${esc(t.name)}">${Object.entries(TEAM_STATUS).map(([k, v]) => `<option value="${k}"${k === t.status ? ' selected' : ''}>${esc(v.label)}</option>`).join('')}</select></div>
    ${t.status === 'assigned' ? `<p class="srsub${od ? ' warnl' : ''}">${a != null ? `${od ? 'PAR overdue: ' : 'Last PAR '}${mins(a)} ago` : ''}${work.length ? ` · on ${work.map(r => `R${r.n}`).join(', ')}` : ''}${sec.length ? ` · sector ${sec.map(s => s.n).join(', ')}` : ''}</p><div class="btns"><button class="small${od ? ' primary' : ''}" data-par="${t.id}">PAR: all accounted for</button></div>` : ''}
    ${on ? `<div class="cd">${t.radio ? `<p class="meta">Radio: ${esc(t.radio)}</p>` : ''}${t.agency ? `<p class="meta">${esc(t.agency)}${t.reqNo ? ` · ${esc(t.reqNo)}` : ''}</p>` : ''}${t.note ? `<p class="meta">${esc(t.note)}</p>` : ''}<p class="meta">PAR every ${esc(t.parMin || PAR_MIN)} minutes while assigned.</p>
      <div class="btns"><button class="small" data-edit="team">Edit</button></div></div>` : ''}</div>`;
}
function renderSectors() {
  const X = sectors(), notDone = X.filter(s => (s.coverage || 'none') === 'none').length;
  $('#tnSector').textContent = X.length ? `(${notDone ? `${notDone} not searched` : X.length})` : '';
  $('#sectors').innerHTML = X.map(sectorCard).join('') || '<p class="hint">No sectors yet. Draw each search sector on the map: click the corners, then Finish.</p>';
  $('#covHelp').innerHTML = `<ul>${Object.values(COVERAGE).filter(c => c.means).map(c => `<li><b>${esc(c.label)}:</b> ${esc(c.means)}.</li>`).join('')}</ul>`;
}
function sectorCard(s) {
  const on = S.open === s.id, c = COVERAGE[s.coverage || 'none'], n = structs().filter(x => x.sectorId === s.id).length;
  return `<div class="ccard${on ? ' on' : ''}" style="--c:${c.color}" data-open="${s.id}">
    <div class="ch"><span class="an">${s.n}</span><div class="am"><b>${esc(s.name)}</b><span>${esc(SECTOR_STATUS[s.status || 'open'])}${s.teamId ? ` · ${esc(teamName(s.teamId))}` : ''}${n ? ` · ${n} structure${n === 1 ? '' : 's'}` : ''}</span></div>${pill(c.color, c.label)}</div>
    <div class="btns srrow"><select data-cov="${s.id}" aria-label="Coverage of sector ${s.n}">${Object.entries(COVERAGE).map(([k, v]) => `<option value="${k}"${k === (s.coverage || 'none') ? ' selected' : ''}>${esc(v.label)}</option>`).join('')}</select>
      <select data-sst="${s.id}" aria-label="Status of sector ${s.n}">${Object.entries(SECTOR_STATUS).map(([k, v]) => `<option value="${k}"${k === (s.status || 'open') ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select>
      <select data-steam="${s.id}" aria-label="Team for sector ${s.n}"><option value="">No team</option>${teams().filter(teamOpen).map(t => `<option value="${t.id}"${t.id === s.teamId ? ' selected' : ''}>${esc(t.name)}</option>`).join('')}</select></div>
    ${on ? `<div class="cd">${s.note ? `<p class="meta">${esc(s.note)}</p>` : ''}<div class="btns"><button class="small" data-edit="sector">Rename or note</button><button class="small ghost danger" data-secdel>Remove sector</button></div></div>` : ''}</div>`;
}
function renderStructs() {
  const X = structs();
  $('#tnStruct').textContent = X.length ? `(${X.length})` : '';
  $('#structs').innerHTML = X.map(structCard).join('') || '<p class="hint">No structures recorded yet. Add each structure as the crew marks it.</p>';
}
function structCard(s) {
  const r = STRUCT_RESULT[s.result] || STRUCT_RESULT.clear, x = xCode(s), on = S.open === s.id;
  return `<div class="ccard${on ? ' on' : ''}" style="--c:${r.color}" data-open="${s.id}">
    <div class="ch"><div class="xcode" aria-label="Search marking: team ${esc(x.left)}, ${esc(x.top)}, hazards ${esc(x.right)}, ${esc(x.bottom)}"><span class="xt">${esc(x.top)}</span><span class="xl">${esc(x.left)}</span><span class="xr">${esc(x.right)}</span><span class="xb">${esc(x.bottom)}</span></div>
      <div class="am"><b>${esc(s.addr || 'Structure')}</b><span>${esc(r.label)}${s.sectorId ? ` · sector ${esc(sectorName(s.sectorId))}` : ''}</span></div>${s.exercise ? '<span class="ex">EX</span>' : ''}</div>
    ${on ? `<div class="cd">${s.note ? `<p class="meta">${esc(s.note)}</p>` : ''}<p class="meta">Recorded ${esc(when(s.createdAt))}${s.by ? ` by ${esc(s.by)}` : ''}</p><div class="btns"><button class="small" data-edit="struct">Edit</button></div></div>` : ''}</div>`;
}

// ── forms ───────────────────────────────────────────────────────────────
function placeBtn(r) { const has = S.draft || (r.lat != null ? { lat: r.lat, lon: r.lon } : null); return `<div class="pwplace"><button type="button" class="small" data-place>${has ? 'Move on map' : 'Place on map'}</button><span class="meta" id="placeTxt">${has ? `${(+has.lat).toFixed(5)}, ${(+has.lon).toFixed(5)}` : 'Not placed yet'}</span></div>`; }
const opts = (o, cur, lab = (x) => x.label ?? x) => Object.entries(o).map(([k, x]) => `<option value="${k}"${String(k) === String(cur) ? ' selected' : ''}>${esc(lab(x))}</option>`).join('');
const localInput = (t) => { const d = new Date(t); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
const FORMS = ['req', 'res', 'team', 'sector', 'struct'];
const COL = { req: 'sarreqs', team: 'sarteams', sector: 'sarsectors', struct: 'sarstructs' };
function openForm(kind, rec = null, target = null) {
  if (!needInc()) return;
  closeForm(); S.form = kind; S.edit = rec?.id || null; S.target = target; S.draft = null;
  const f = $(`#f-${kind}`); f.classList.remove('hidden');
  const r = rec || {}, v = (k) => esc(r[k] ?? '');
  const save = (t) => `<div class="btns"><button class="primary" data-save>${t}</button><button class="ghost" data-cancel>Cancel</button></div>`;
  if (kind === 'req') f.innerHTML = `<h3>${rec ? `Edit R${r.n}` : 'Rescue request'}</h3>
      <label>Where<input id="q_loc" value="${v('location')}" placeholder="1402 Lakeview Dr; FM 148 low water crossing" autocomplete="off"></label>
      <div class="row"><label>Situation<select id="q_sit">${opts(SITUATIONS, r.situation || 'water', x => x)}</select></label><label>People<input id="q_n" type="number" min="1" step="1" value="${esc(r.people || 1)}"></label><label>Priority<select id="q_pri">${opts(PRIORITY, r.priority || defaultPriority(r.situation || 'water'))}</select></label></div>
      <div class="row"><label>Callback number<input id="q_con" type="tel" value="${v('contact')}"></label><label>From<input id="q_src" value="${v('source')}" placeholder="911, field unit, social media"></label></div>
      <label>Notes<input id="q_note" value="${v('note')}" placeholder="Elderly couple, one on oxygen; water to the eaves"></label>${placeBtn(r)}${save(rec ? 'Save' : 'Add request')}`;
  else if (kind === 'res') {
    const x = store.get('sarreqs', target);
    f.innerHTML = `<h3>Resolve R${x.n}: ${esc(x.location || '')}</h3>
      <div class="row three"><label>Rescued<input id="o_r" type="number" min="0" step="1" value="${esc(x.situation === 'welfare' ? 0 : x.people || 0)}"></label><label>Assisted or safe in place<input id="o_a" type="number" min="0" step="1" value="${esc(x.situation === 'welfare' ? x.people || 0 : 0)}"></label><label>Deceased<input id="o_d" type="number" min="0" step="1" value="0"></label></div>
      <label>Outcome<select id="o_out">${opts(OUTCOMES, x.situation === 'welfare' ? 'assisted' : 'rescued', y => y)}</select></label>
      <label>Taken to<input id="o_to" placeholder="Shelter at Crandall High; Texas Health Kaufman; stayed home"></label>${save('Resolve')}`;
  } else if (kind === 'team') f.innerHTML = `<h3>${rec ? `Edit ${esc(r.name)}` : 'Team'}</h3>
      <div class="row"><label>Name<input id="t_name" value="${v('name')}" placeholder="TX-TF1 Water Squad 3; Crandall FD Boat 1" autocomplete="off"></label><label>Kind<select id="t_kind">${opts(TEAM_KINDS, r.kind || 'local', x => x)}</select></label></div>
      <div class="row three"><label>Leader<input id="t_lead" value="${v('leader')}"></label><label>People<input id="t_size" type="number" min="1" step="1" value="${v('size')}"></label><label>Radio<input id="t_radio" value="${v('radio')}" placeholder="SAR 1"></label></div>
      <div class="row three"><label>Agency<input id="t_ag" value="${v('agency')}" placeholder="Texas A&amp;M Task Force 1"></label><label>Request or mission no.<input id="t_no" value="${v('reqNo')}"></label><label>PAR every (min)<input id="t_par" type="number" min="10" step="5" value="${esc(r.parMin || PAR_MIN)}"></label></div>
      <label>Notes<input id="t_note" value="${v('note')}" placeholder="2 boats, 6 swimmers; self-sufficient 72 h"></label>${save(rec ? 'Save' : 'Add team')}`;
  else if (kind === 'sector') f.innerHTML = `<h3>${rec ? `Sector ${r.n}` : 'New sector'}</h3>
      <label>Name<input id="c_name" value="${esc(r.name || `Sector ${nextN('sarsectors')}`)}" autocomplete="off"></label>
      <label>Notes<input id="c_note" value="${v('note')}" placeholder="Mobile home park; gas leak at the north end"></label>${save(rec ? 'Save' : 'Add sector')}`;
  else if (kind === 'struct') f.innerHTML = `<h3>${rec ? 'Edit structure' : 'Structure searched'}</h3>
      <label>Address or description<input id="s_addr" value="${v('addr')}" placeholder="1402 Lakeview Dr; Dollar store, Main St" autocomplete="off"></label>
      <div class="row"><label>Sector<select id="s_sec"><option value="">None</option>${sectors().map(s => `<option value="${s.id}"${s.id === r.sectorId ? ' selected' : ''}>${esc(s.n)}. ${esc(s.name)}</option>`).join('')}</select></label><label>Result<select id="s_res">${opts(STRUCT_RESULT, r.result || 'clear')}</select></label></div>
      <div class="flbl">Search marking</div>
      <div class="row three"><label>Team (left)<input id="s_team" value="${v('team')}" placeholder="TX-TF1"></label><label>Date and time out (top)<input id="s_at" type="datetime-local" value="${esc(localInput(r.at || Date.now()))}"></label><label>Hazards (right)<input id="s_haz" value="${v('hazards')}" placeholder="Gas, rats, unstable roof"></label></div>
      <div class="row three"><label>Live victims (bottom)<input id="s_live" type="number" min="0" step="1" value="${esc(r.live || 0)}"></label><label>Deceased (bottom)<input id="s_dead" type="number" min="0" step="1" value="${esc(r.dead || 0)}"></label><label>Notes<input id="s_note" value="${v('note')}"></label></div>
      ${placeBtn(r)}${save(rec ? 'Save' : 'Add structure')}`;
  f.querySelector('input, select')?.focus();
}
function closeForm() { for (const k of FORMS) { $(`#f-${k}`).classList.add('hidden'); $(`#f-${k}`).innerHTML = ''; } S.form = null; S.edit = null; S.target = null; S.draft = null; setPlacing(false); drawMap(); }
function saveForm() {
  if (!needMe()) return;
  const val = (id) => $(`#${id}`).value.trim(), pos = S.draft ? { lat: S.draft.lat, lon: S.draft.lon } : {}, ex = { exercise: isEx() }, k = S.form;
  if (k === 'req') {
    const rec = { location: val('q_loc'), situation: val('q_sit'), people: Math.max(1, int(val('q_n'))), priority: +val('q_pri'), contact: val('q_con'), source: val('q_src'), note: val('q_note'), ...pos };
    if (!rec.location && !pos.lat) return toast('Say where, or place it on the map.', true);
    if (S.edit) store.put('sarreqs', { id: S.edit, ...rec });
    else { const r = store.put('sarreqs', { incidentId: S.inc, n: nextN('sarreqs'), status: 'new', at: now(), by: me(), lat: null, lon: null, ...ex, ...rec }); S.open = r.id; log(`Rescue request R${r.n} (${PRIORITY[r.priority].label}): ${r.people} ${r.people === 1 ? 'person' : 'people'}, ${SITUATIONS[r.situation].toLowerCase()}, at ${r.location || 'the marked location'}.`, { sarReq: r.id }); }
  } else if (k === 'res') {
    const x = store.get('sarreqs', S.target), rec = { status: 'resolved', rescued: int(val('o_r')), assisted: int(val('o_a')), deceased: int(val('o_d')), outcome: val('o_out'), takenTo: val('o_to'), resolvedAt: now(), resolvedBy: me() };
    store.put('sarreqs', { id: S.target, ...rec });
    log(`Rescue request R${x.n} resolved: ${[rec.rescued ? `${rec.rescued} rescued` : '', rec.assisted ? `${rec.assisted} assisted` : '', rec.deceased ? `${rec.deceased} deceased` : ''].filter(Boolean).join(', ') || OUTCOMES[rec.outcome].toLowerCase()}${rec.takenTo ? `, taken to ${rec.takenTo}` : ''}${x.teamId ? ` (${teamName(x.teamId)})` : ''}.`, { sarReq: S.target });
  } else if (k === 'team') {
    const rec = { name: val('t_name'), kind: val('t_kind'), leader: val('t_lead'), size: int(val('t_size')) || '', radio: val('t_radio'), agency: val('t_ag'), reqNo: val('t_no'), parMin: Math.max(10, int(val('t_par')) || PAR_MIN), note: val('t_note') };
    if (!rec.name) return toast('Name the team.', true);
    if (S.edit) store.put('sarteams', { id: S.edit, ...rec });
    else { const t = store.put('sarteams', { incidentId: S.inc, n: nextN('sarteams'), status: 'staged', by: me(), ...ex, ...rec }); S.open = t.id; log(`SAR team ${t.name} (${TEAM_KINDS[t.kind].toLowerCase()}) checked in, staged.`, { sarTeam: t.id }); }
  } else if (k === 'sector') {
    const rec = { name: val('c_name'), note: val('c_note') };
    if (S.edit) store.put('sarsectors', { id: S.edit, ...rec });
    else { const s = store.put('sarsectors', { incidentId: S.inc, n: nextN('sarsectors'), geometry: S.target, coverage: 'none', status: 'open', by: me(), ...ex, ...rec }); S.open = s.id; log(`Search sector ${s.n} drawn: ${s.name}.`, { sarSector: s.id }); }
  } else if (k === 'struct') {
    const at = $('#s_at').value ? new Date($('#s_at').value).toISOString() : now();
    const rec = { addr: val('s_addr'), sectorId: val('s_sec') || null, result: val('s_res'), team: val('s_team'), at, hazards: val('s_haz'), live: int(val('s_live')), dead: int(val('s_dead')), note: val('s_note'), ...pos };
    if (rec.result === 'clear' && (rec.live || rec.dead)) rec.result = rec.live && rec.dead ? 'both' : rec.live ? 'live' : 'dead';
    if (!rec.addr && !pos.lat) return toast('Give the address, or place it on the map.', true);
    if (S.edit) store.put('sarstructs', { id: S.edit, ...rec });
    else { const s = store.put('sarstructs', { incidentId: S.inc, by: me(), lat: null, lon: null, ...ex, ...rec }); S.open = s.id; log(`Structure searched: ${s.addr || 'marked location'}, ${STRUCT_RESULT[s.result].label.toLowerCase()} (${xCode(s).bottom}${s.hazards ? `; hazards ${s.hazards}` : ''}).`, { sarStruct: s.id }); }
  }
  closeForm(); render();
}
/** Bring in field reports of people trapped or needing rescue that are not here yet. */
function fromField() {
  if (!needInc() || !needMe()) return;
  const have = new Set(reqs().map(r => r.fromReport).filter(Boolean));
  const reps = store.list('reports', r => r.incidentId === S.inc && !r.resolved && !['false', 'duplicate'].includes(r.status) && (typeOf(r.type).life || +r.trapped > 0) && !have.has(r.id));
  for (const rep of reps) { const x = fromReport(rep); const r = store.put('sarreqs', { incidentId: S.inc, n: nextN('sarreqs'), status: 'new', by: me(), source: `Field report #${rep.seq || ''}`.trim(), exercise: isEx() || !!rep.exercise, ...x }); log(`Rescue request R${r.n} from field report: ${r.people} ${r.people === 1 ? 'person' : 'people'}, ${SITUATIONS[r.situation].toLowerCase()}, at ${r.location || 'the marked location'}.`, { sarReq: r.id }); }
  toast(reps.length ? `${reps.length} request${reps.length === 1 ? '' : 's'} added from field reports.` : 'No new field reports of people trapped or needing rescue.');
  render();
}

// ── map ─────────────────────────────────────────────────────────────────
const map = new maplibregl.Map({ container: 'map', style: buildStyle('dark'), center: [-96.45, 32.6], zoom: 10, attributionControl: { compact: true } });
map.addControl(new maplibregl.NavigationControl({ showCompass: true }), 'top-right');
map.addControl(new maplibregl.ScaleControl({ unit: 'imperial' }), 'bottom-right');
let mapReady = false, fitted = false;
map.on('load', () => {
  for (const s of ['sector', 'struct', 'req', 'draw', 'draft']) map.addSource(s, { type: 'geojson', data: EMPTY });
  map.addLayer({ id: 'sector', type: 'fill', source: 'sector', paint: { 'fill-color': ['get', 'color'], 'fill-opacity': ['case', ['get', 'sel'], 0.35, 0.18] } });
  map.addLayer({ id: 'sector-l', type: 'line', source: 'sector', paint: { 'line-color': ['get', 'color'], 'line-width': ['case', ['get', 'sel'], 3, 1.5] } });
  map.addLayer({ id: 'sector-n', type: 'symbol', source: 'sector', layout: { 'text-field': ['get', 'label'], 'text-size': 13, 'text-font': ['Noto Sans Bold'] }, paint: { 'text-color': '#fff', 'text-halo-color': '#000', 'text-halo-width': 1.5 } });
  map.addLayer({ id: 'struct', type: 'circle', source: 'struct', paint: { 'circle-radius': 6, 'circle-color': ['get', 'color'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 1 } });
  map.addLayer({ id: 'req', type: 'circle', source: 'req', paint: { 'circle-radius': ['case', ['get', 'sel'], 12, 10], 'circle-color': ['get', 'color'], 'circle-stroke-color': '#04070b', 'circle-stroke-width': 2 } });
  map.addLayer({ id: 'req-n', type: 'symbol', source: 'req', layout: { 'text-field': ['get', 'label'], 'text-size': 10, 'text-font': ['Noto Sans Bold'], 'text-allow-overlap': true }, paint: { 'text-color': '#04070b' } });
  map.addLayer({ id: 'draw', type: 'line', source: 'draw', paint: { 'line-color': '#fff', 'line-width': 2, 'line-dasharray': [2, 1] } });
  map.addLayer({ id: 'draw-p', type: 'circle', source: 'draw', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 5, 'circle-color': '#fff' } });
  map.addLayer({ id: 'draft', type: 'circle', source: 'draft', paint: { 'circle-radius': 9, 'circle-color': '#fff', 'circle-stroke-color': '#ff3b5c', 'circle-stroke-width': 3 } });
  addBoundaries(map, { before: 'sector' });
  layerPanel(map, { key: 'sar', groups: [
    { id: 'req', label: 'Rescue requests (by priority)', swatch: '#ff3b5c', layers: ['req', 'req-n'], on: true },
    { id: 'sector', label: 'Search sectors (by coverage)', swatch: '#ffd166', layers: ['sector', 'sector-l', 'sector-n'], on: true },
    { id: 'struct', label: 'Structures searched', swatch: '#2ee6a6', layers: ['struct'], on: true },
    ...BOUNDARY_GROUPS] });
  mapReady = true; drawMap();
});
const pt = (x, props) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [+x.lon, +x.lat] }, properties: { id: x.id, sel: S.open === x.id, ...props } });
const placed = (a) => a.filter(x => x.lat != null && isFinite(x.lat));
function drawMap() {
  if (!mapReady) return;
  const R = placed(reqs().filter(reqOpen)), X = sectors(), T = placed(structs());
  map.getSource('req').setData({ type: 'FeatureCollection', features: R.map(r => pt(r, { color: (PRIORITY[r.priority] || PRIORITY[3]).color, label: `R${r.n}` })) });
  map.getSource('sector').setData({ type: 'FeatureCollection', features: X.filter(s => s.geometry).map(s => ({ type: 'Feature', geometry: s.geometry, properties: { id: s.id, sel: S.open === s.id, color: COVERAGE[s.coverage || 'none'].color, label: String(s.n) } })) });
  map.getSource('struct').setData({ type: 'FeatureCollection', features: T.map(s => pt(s, { color: (STRUCT_RESULT[s.result] || STRUCT_RESULT.clear).color })) });
  const d = S.drawing || [];
  map.getSource('draw').setData({ type: 'FeatureCollection', features: [...d.map(p => ({ type: 'Feature', geometry: { type: 'Point', coordinates: p }, properties: {} })), ...(d.length > 1 ? [{ type: 'Feature', geometry: { type: 'LineString', coordinates: d.length > 2 ? [...d, d[0]] : d }, properties: {} }] : [])] });
  map.getSource('draft').setData(S.draft ? { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [S.draft.lon, S.draft.lat] }, properties: {} }] } : EMPTY);
  const all = [...R, ...T];
  if (!fitted && (all.length || X.length)) { fitted = true; const b = new maplibregl.LngLatBounds(); all.forEach(p => b.extend([+p.lon, +p.lat])); X.forEach(s => s.geometry?.coordinates?.[0]?.forEach(c => b.extend(c))); map.fitBounds(b, { padding: 80, maxZoom: 15, duration: 0 }); }
  $('#legend').innerHTML = Object.values(PRIORITY).map(p => `<span><i style="background:${p.color}"></i>${esc(p.label)}</span>`).join('') + Object.values(COVERAGE).map(c => `<span><i style="background:${c.color};opacity:.6"></i>${esc(c.label)}</span>`).join('');
}
function setPlacing(on) { S.place = on; $('#placing').classList.toggle('hidden', !on); map.getCanvas().style.cursor = on ? 'crosshair' : ''; }
function setDrawing(on) { S.drawing = on ? [] : null; $('#drawBar').classList.toggle('hidden', !on); map.getCanvas().style.cursor = on ? 'crosshair' : ''; updateDrawTxt(); drawMap(); }
function updateDrawTxt() { if (S.drawing) $('#drawTxt').textContent = S.drawing.length < 3 ? `Click the map to add corners (${S.drawing.length} so far, 3 or more needed).` : `${S.drawing.length} corners. Finish, or keep adding.`; }
map.on('click', (e) => {
  if (S.drawing) { S.drawing.push([+e.lngLat.lng.toFixed(5), +e.lngLat.lat.toFixed(5)]); updateDrawTxt(); drawMap(); return; }
  if (S.place) { S.draft = { lat: e.lngLat.lat, lon: e.lngLat.lng }; setPlacing(false); const t = $('#placeTxt'); if (t) t.textContent = `${S.draft.lat.toFixed(5)}, ${S.draft.lon.toFixed(5)}`; drawMap(); return; }
  const f = map.queryRenderedFeatures(e.point, { layers: ['req', 'struct', 'sector'].filter(l => map.getLayer(l)) })[0];
  if (f) { setTab({ req: 'req', struct: 'struct', sector: 'sector' }[f.layer.id]); S.open = f.properties.id; render(); document.querySelector(`[data-open="${f.properties.id}"]`)?.scrollIntoView({ block: 'center' }); }
});
for (const l of ['req', 'struct', 'sector']) { map.on('mouseenter', l, () => { if (!S.place && !S.drawing) map.getCanvas().style.cursor = 'pointer'; }); map.on('mouseleave', l, () => { if (!S.place && !S.drawing) map.getCanvas().style.cursor = ''; }); }
$('#bPlaceCancel').addEventListener('click', () => setPlacing(false));
$('#bDraw').addEventListener('click', () => { if (!needInc() || !needMe()) return; closeForm(); setDrawing(true); });
$('#bDrawUndo').addEventListener('click', () => { S.drawing?.pop(); updateDrawTxt(); drawMap(); });
$('#bDrawCancel').addEventListener('click', () => setDrawing(false));
$('#bDrawDone').addEventListener('click', () => {
  if (!S.drawing || S.drawing.length < 3) return toast('A sector needs at least 3 corners.', true);
  const geom = { type: 'Polygon', coordinates: [[...S.drawing, S.drawing[0]]] };
  setDrawing(false); openForm('sector', null, geom);
});

// ── events ──────────────────────────────────────────────────────────────
function setTab(t) { S.tab = t; $$('[data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === t)); $$('.pwtab').forEach(s => s.classList.toggle('hidden', s.id !== `tab-${t}`)); try { localStorage.setItem('emt:sarTab', t); } catch { /* none */ } }
$('#inc').addEventListener('change', (e) => { S.inc = e.target.value || null; S.open = null; closeForm(); setDrawing(false); fitted = false; if (S.inc) store.saveSettings({ lastIncident: S.inc }); const u = new URL(location.href); if (S.inc) u.searchParams.set('incident', S.inc); history.replaceState(null, '', u); render(); });
$('#me').addEventListener('change', (e) => setCurrentUser(e.target.value.trim()));
$('#rFilter').addEventListener('change', renderReqs);
$('#bFromField').addEventListener('click', fromField);
function par(id) { if (!needMe()) return; const t = store.get('sarteams', id); store.put('sarteams', { id, lastPar: now() }); log(`PAR: ${t.name} all accounted for${t.size ? ` (${t.size})` : ''}.`, { sarTeam: id }); render(); }
document.addEventListener('change', (e) => {
  const d = e.target.dataset;
  if (d.assign !== undefined && d.assign) {
    if (!needMe()) { renderReqs(); return; }
    const r = store.get('sarreqs', d.assign), tid = e.target.value; if (!tid) return;
    store.put('sarreqs', { id: r.id, teamId: tid, status: 'assigned', assignedAt: now() });
    const t = store.get('sarteams', tid);
    if (t.status !== 'assigned') store.put('sarteams', { id: tid, status: 'assigned', assignedAt: now() });
    log(`${t.name} assigned to rescue request R${r.n} at ${r.location || 'the marked location'}.`, { sarReq: r.id, sarTeam: tid }); render(); return;
  }
  if (d.tst) {
    if (!needMe()) { renderTeams(); return; }
    const t = store.get('sarteams', d.tst), st = e.target.value;
    store.put('sarteams', { id: t.id, status: st, ...(st === 'assigned' ? { assignedAt: now() } : {}) });
    log(`SAR team ${t.name}: ${TEAM_STATUS[st].label.toLowerCase()}.`, { sarTeam: t.id }); render(); return;
  }
  if (d.cov || d.sst || d.steam !== undefined) {
    if (!needMe()) { renderSectors(); return; }
    const id = d.cov || d.sst || d.steam, s = store.get('sarsectors', id);
    if (d.cov) { store.put('sarsectors', { id, coverage: e.target.value }); log(`Sector ${s.n} (${s.name}): ${COVERAGE[e.target.value].label.toLowerCase()} done.`, { sarSector: id }); }
    if (d.sst) { store.put('sarsectors', { id, status: e.target.value }); log(`Sector ${s.n} (${s.name}): ${SECTOR_STATUS[e.target.value].toLowerCase()}.`, { sarSector: id }); }
    if (d.steam !== undefined) { const tid = e.target.value || null; store.put('sarsectors', { id, teamId: tid, ...(tid && (s.status || 'open') === 'open' ? { status: 'assigned' } : {}) }); if (tid) { const t = store.get('sarteams', tid); if (t.status !== 'assigned') store.put('sarteams', { id: tid, status: 'assigned', assignedAt: now() }); log(`${t.name} assigned to sector ${s.n} (${s.name}).`, { sarSector: id, sarTeam: tid }); } }
    render();
  }
});
document.addEventListener('click', (e) => {
  const tb = e.target.closest('[data-tab]'); if (tb) return setTab(tb.dataset.tab);
  if (e.target.closest('[data-place]')) { setPlacing(true); return; }
  const add = e.target.closest('[data-add]')?.dataset.add; if (add) return openForm(add);
  if (e.target.closest('[data-save]')) return saveForm();
  if (e.target.closest('[data-cancel]')) return closeForm();
  const csv = e.target.closest('[data-csv]')?.dataset.csv; if (csv) return exportCsv(csv);
  const pr = e.target.closest('[data-par]')?.dataset.par; if (pr) return par(pr);
  const rs = e.target.closest('[data-resolve]')?.dataset.resolve; if (rs) { if (!needMe()) return; return openForm('res', null, rs); }
  if (e.target.closest('select, input')) return;
  const card = e.target.closest('[data-open]');
  if (card && !e.target.closest('.cd') && !e.target.closest('.btns')) { S.open = S.open === card.dataset.open ? null : card.dataset.open; render(); return; }
  const id = S.open; if (!id) return;
  const ed = e.target.dataset.edit; if (ed) return openForm(ed, store.get(COL[ed], id));
  if (e.target.closest('[data-cancelreq]')) { if (!needMe()) return; const r = store.get('sarreqs', id); store.put('sarreqs', { id, status: 'cancelled', resolvedAt: now(), resolvedBy: me() }); log(`Rescue request R${r.n} cancelled.`, { sarReq: id }); render(); return; }
  if (e.target.closest('[data-reopen]')) { if (!needMe()) return; const r = store.get('sarreqs', id); store.put('sarreqs', { id, status: r.teamId ? 'assigned' : 'new', resolvedAt: null }); log(`Rescue request R${r.n} reopened.`, { sarReq: id }); render(); return; }
  if (e.target.closest('[data-secdel]')) { const s = store.get('sarsectors', id); if (confirm(`Remove sector ${s.n} (${s.name})? It stays on the log.`)) { store.put('sarsectors', { id, deletedAt: now() }); log(`Sector ${s.n} (${s.name}) removed.`, { sarSector: id }); render(); } }
});
function exportCsv(kind) {
  if (!needInc()) return;
  let rows, name;
  if (kind === 'req') { name = 'rescue_requests'; rows = [['No.', 'Priority', 'Location', 'Lat', 'Lon', 'Situation', 'People', 'Status', 'Team', 'Received', 'Resolved', 'Minutes', 'Rescued', 'Assisted', 'Deceased', 'Outcome', 'Taken to', 'Source', 'Notes', 'Exercise']]; for (const r of reqs().sort((a, b) => a.n - b.n)) rows.push([r.n, PRIORITY[r.priority]?.label, r.location, r.lat ?? '', r.lon ?? '', SITUATIONS[r.situation], r.people, REQ_STATUS[r.status].label, teamName(r.teamId), r.at || r.createdAt, r.resolvedAt || '', waited(r), r.rescued || '', r.assisted || '', r.deceased || '', OUTCOMES[r.outcome] || '', r.takenTo || '', r.source || '', r.note || '', r.exercise ? 'yes' : '']); }
  if (kind === 'team') { name = 'sar_teams'; rows = [['No.', 'Team', 'Kind', 'Agency', 'Request no.', 'Leader', 'People', 'Radio', 'Status', 'Last PAR', 'Exercise']]; for (const t of teams()) rows.push([t.n, t.name, TEAM_KINDS[t.kind], t.agency, t.reqNo, t.leader, t.size, t.radio, TEAM_STATUS[t.status].label, t.lastPar || '', t.exercise ? 'yes' : '']); }
  if (kind === 'struct') { name = 'structures_searched'; rows = [['Address', 'Sector', 'Result', 'Team', 'Time out', 'Hazards', 'Live', 'Deceased', 'Lat', 'Lon', 'Notes', 'Exercise']]; for (const s of structs()) rows.push([s.addr, sectorName(s.sectorId), STRUCT_RESULT[s.result]?.label, s.team, s.at, s.hazards, s.live, s.dead, s.lat ?? '', s.lon ?? '', s.note, s.exercise ? 'yes' : '']); }
  download(`${fileBase()}_${name}.csv`, rows.map(r => r.map(q).join(',')).join('\r\n'), 'text/csv');
}
$('#bStatus').addEventListener('click', () => {
  const box = $('#statusBox'); if (!box.classList.contains('hidden')) { box.classList.add('hidden'); return; }
  const txt = statusText({ incident: inc(), reqs: reqs(), teams: teams(), sectors: sectors(), structs: structs() });
  box.innerHTML = `<h3>Search and rescue status</h3><textarea id="stTxt" rows="${Math.min(16, txt.split('\n').length + 1)}">${esc(txt)}</textarea><div class="btns"><button class="small" id="stCopy">Copy</button><button class="small primary-soft" id="stLog">Put on the log</button><button class="small ghost" id="stClose">Close</button></div>`;
  box.classList.remove('hidden');
});
$('#statusBox').addEventListener('click', async (e) => {
  if (e.target.id === 'stClose') $('#statusBox').classList.add('hidden');
  if (e.target.id === 'stCopy') { try { await navigator.clipboard.writeText($('#stTxt').value); toast('Copied.'); } catch { $('#stTxt').select(); toast('Select all and copy.', true); } }
  if (e.target.id === 'stLog') { if (!needMe()) return; store.put('log', { incidentId: S.inc, kind: 'report', text: $('#stTxt').value, at: now(), from: me(), fromPosition: positionOf(me(), S.inc) || '', esf: 9, exercise: isEx() }); toast('Search and rescue status is on the log.'); $('#statusBox').classList.add('hidden'); }
});
for (const c of ['sarreqs', 'sarteams', 'sarsectors', 'sarstructs', 'incidents']) store.on(c, () => { if (c === 'incidents') renderIncidents(); if (!S.form) render(); });
// Waiting times and PAR clocks move: redraw every minute.
setInterval(() => { if (!S.form && !S.drawing) render(); }, 60000);

// ── start ───────────────────────────────────────────────────────────────
S.inc = new URLSearchParams(location.search).get('incident') || null;
try { const t = localStorage.getItem('emt:sarTab'); if (['req', 'team', 'sector', 'struct'].includes(t)) setTab(t); } catch { /* none */ }
renderIncidents(); render();
