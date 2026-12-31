// Staging board: what is checked in, where it is, what Operations has asked
// for, and what to ask the EOC for. See staginglib.js for the rules.
import * as store from './store.js';
import { esc } from './store.js';
import { mountShell } from './shell.js';
import { currentUser, setCurrentUser, directory, positionOf } from './messaging.js';
import { ORIGINS } from './eoc.js';
import { RESOURCE_TYPES, datalist, used, knownAgencies } from './lists.js';
import { PLACES, RSTATUS, statusOf, assignmentFor, areasOf, move, setOOS, deploy, askEOC, shortOf, addOutside, arrive, parMinutes, parState, parAssignments, parCheck } from './staginglib.js';
import { RESULT, typingLine } from './typing.js';
import { categoryOf, RES_CATS, resourcesByPeriod, trendText } from './analytics.js';
import { PRIORITY, RR_STATUS, rrNo } from './requests.js';
import { when, localInput } from './when.js';
import { periodsOf } from './periods.js';

mountShell({ module: 'staging', incident: true });
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const S = { inc: null, area: 'all', modal: null, ctx: null };
function toast(msg, err) { const t = $('#toast'); t.innerHTML = msg; t.classList.toggle('err', !!err); t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), 4500); }
const me = () => currentUser();
const who = () => ({ by: me(), position: positionOf(me(), S.inc) || 'Staging Area Manager' });
const needMe = () => { if (me()) return true; toast('Type your name in "You are" first, so each step is credited to you.', true); $('#me').focus(); return false; };
const ago = (iso) => { const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000)); return !isFinite(m) ? '' : m < 60 ? `${m} min` : m < 2880 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}` : `${Math.round(m / 1440)} d`; };

// ── data ────────────────────────────────────────────────────────────────
const incs = () => store.list('incidents').sort((a, b) => (a.status === 'closed') - (b.status === 'closed') || b.updatedAt.localeCompare(a.updatedAt));
const inc = () => S.inc && store.get('incidents', S.inc);
const roster = () => store.list('roster', r => r.incidentId === S.inc);
const units = () => roster().filter(r => r.kind === 'resource');
const asgs = () => store.list('assignments', a => a.incidentId === S.inc);
const asked = () => asgs().filter(a => a.status === 'requested' || (a.ask && shortOf(a) > 0 && !['complete', 'cancelled'].includes(a.status))).sort((a, b) => (a.n || 0) - (b.n || 0));
const inArea = (r) => S.area === 'all' || r.place !== 'staging' || (S.area === '' ? !r.placeName : r.placeName === S.area);
/** How well a unit fits what was asked: 0 same type text, 1 same category, 2 other. */
function fit(r, kind = '') {
  const k = kind.toLowerCase().replace(/[^a-z0-9]/g, ''), t = (r.type || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (k && t && (t === k || t.includes(k) || k.includes(t))) return 0;
  return categoryOf(kind) !== 'other' && categoryOf(r.type, r.name) === categoryOf(kind) ? 1 : 2;
}

// ── render ──────────────────────────────────────────────────────────────
function renderTop() {
  const sel = $('#inc'), list = incs();
  sel.innerHTML = list.length ? list.map(i => `<option value="${i.id}">${i.exercise ? 'EXERCISE · ' : ''}${esc(i.name)}${i.status === 'closed' ? ' (closed)' : ''}</option>`).join('') : '<option value="">No incidents yet</option>';
  if (!list.some(i => i.id === S.inc)) S.inc = list.find(i => i.status !== 'closed')?.id || list[0]?.id || null;
  sel.value = S.inc || '';
  document.body.classList.toggle('exercise', !!inc()?.exercise);
  const areas = areasOf(inc(), roster());
  if (S.area !== 'all' && S.area !== '' && !areas.includes(S.area)) S.area = 'all';
  $('#area').innerHTML = `<option value="all">All areas</option>${areas.map(a => `<option${a === S.area ? ' selected' : ''}>${esc(a)}</option>`).join('')}${units().some(r => r.place === 'staging' && !r.placeName) ? `<option value=""${S.area === '' ? ' selected' : ''}>Staging (no area named)</option>` : ''}`;
  $('#area').value = S.area;
  $('#bCheck').href = `ops.html?incident=${encodeURIComponent(S.inc || '')}#people`;
  $('#dirNames').innerHTML = directory().names.map(n => `<option>${esc(n)}</option>`).join('');
}
function renderSum() {
  const us = units(), A = asgs();
  const by = (st) => us.filter(r => statusOf(r, A) === st && inArea(r));
  const av = by('available');
  const cats = RES_CATS.map(c => [c, av.filter(r => categoryOf(r.type, r.name) === c.id).length]).filter(([, n]) => n);
  const below = us.filter(r => !r.checkOut && r.typing?.result === 'below').length;
  const er = by('enroute').length;
  $('#sum').innerHTML = `${er ? `<span class="kp er"><b>${er}</b> en route</span>` : ''}<span class="kp av"><b>${av.length}</b> available</span><span class="kp as"><b>${by('assigned').length}</b> assigned</span><span class="kp oos"><b>${by('oos').length}</b> out of service</span><span class="kp lod"><b>${by('lodging').length + by('base').length}</b> at lodging or base</span>
    ${cats.length ? `<span class="cats">Available: ${cats.map(([c, n]) => `${esc(c.label)} ${n}`).join(' · ')}</span>` : ''}${below ? `<span class="kp warn">⚠ ${below} below type</span>` : ''}`;
}
function unitCard(r, A) {
  const st = statusOf(r, A), a = assignmentFor(r, A);
  const since = st === 'assigned' ? a?.statusAt || a?.at : st === 'oos' ? r.oosAt : st === 'enroute' ? r.orderedAt || r.placeAt : r.placeAt || r.checkIn;
  const T = r.typing ? RESULT[r.typing.result] : null;
  const btn = (k, label, cls = '') => `<button type="button" class="small ${cls}" data-a="${k}">${label}</button>`;
  const acts = {
    enroute: [btn('arrive', 'Arrived: check in', 'go'), btn('release', 'Cancel')],
    available: [btn('send', 'Send to…', 'go'), btn('move', 'Move'), btn('oos', 'Out of service'), btn('release', 'Release')],
    oos: [btn('ins', 'Back in service', 'go'), btn('move', 'Move'), btn('release', 'Release')],
    lodging: [btn('stage', 'To staging', 'go'), btn('move', 'Move'), btn('release', 'Release')],
    base: [btn('stage', 'To staging', 'go'), btn('move', 'Move'), btn('release', 'Release')],
    assigned: [], out: [],
  }[st];
  return `<div class="rq unit-c st-${st}" data-id="${r.id}">
    <div class="rh"><b>${esc(r.name)}</b>${r.type ? `<span class="pill">${esc(r.type)}</span>` : ''}${T ? `<span class="tyb ${T.cls}" title="${esc(typingLine(r))}${r.typing.note ? ` · ${esc(r.typing.note)}` : ''}">${T.icon} ${esc(r.typing.result === 'meets' ? 'Meets type' : T.label)}</span>` : ''}<span class="st">${since ? ago(since) : ''}</span></div>
    <div class="rl muted small">${esc([r.agency, r.origin && r.origin !== 'local' ? ORIGINS[r.origin]?.replace(/ \(.*\)$/, '') : '', r.leader && `leader ${r.leader}`, r.personnel && `${r.personnel} people`, r.callSign].filter(Boolean).join(' · '))}</div>
    <div class="rl">${st === 'enroute' ? `En route to ${esc(r.placeName || 'staging')}${r.eta ? `, ETA ${esc(when(r.eta))}` : ''}${r.requestId && store.get('requests', r.requestId) ? ` · ${rrNo(store.get('requests', r.requestId))}` : ''}`
      : st === 'assigned' && a ? `On <b>A${a.n}</b>${a.division ? ` <span class="pill">${esc(a.division)}</span>` : ''}${a.status !== 'assigned' ? ` (${esc(({ enroute: 'en route', onscene: 'on scene', requested: 'held for it' })[a.status] || a.status)})` : ''}: ${esc(a.work.slice(0, 80))}${a.location ? ` · ${esc(a.location)}` : ''}`
      : st === 'oos' ? `Out of service${r.oosReason ? `: ${esc(r.oosReason)}` : ''}` : st === 'out' ? `Released ${when(r.checkOut)}`
      : `${esc(r.placeName || PLACES[r.place || 'staging']?.label || 'Staging')}${r.place && r.place !== 'staging' && r.placeName ? ` <span class="muted">(${esc(PLACES[r.place]?.label.toLowerCase())})</span>` : ''}`}</div>
    ${r.typing?.result === 'below' && r.typing.short?.length ? `<div class="rl small warnl">Short: ${esc(r.typing.short.slice(0, 2).join('; '))}${r.typing.short.length > 2 ? '…' : ''}${r.typing.bestFit ? `. Meets ${esc(r.typing.bestFit)}.` : ''}</div>` : ''}
    ${acts.length ? `<div class="ra">${acts.join('')}</div>` : ''}
  </div>`;
}
const COLS = [
  { id: 'enroute', title: 'En route', st: ['enroute'] },
  { id: 'available', title: 'Staged, available', st: ['available'] },
  { id: 'assigned', title: 'Assigned', st: ['assigned'] },
  { id: 'oos', title: 'Out of service', st: ['oos'] },
  { id: 'lodging', title: 'Lodging or base', st: ['lodging', 'base'] },
];
function renderBoard() {
  const A = asgs(), us = units().filter(inArea);
  const sorted = (l) => l.sort((a, b) => categoryOf(a.type, a.name).localeCompare(categoryOf(b.type, b.name)) || (a.type || '').localeCompare(b.type || '') || a.name.localeCompare(b.name));
  const out = us.filter(r => r.checkOut).sort((a, b) => b.checkOut.localeCompare(a.checkOut));
  $('#board').innerHTML = COLS.map(c => { const l = sorted(us.filter(r => c.st.includes(statusOf(r, A)))); return `<div class="col c-${c.id}"><h3>${c.title}<span>${l.length}</span></h3>${l.map(r => unitCard(r, A)).join('') || '<div class="emptycol">None</div>'}</div>`; }).join('')
    + (out.length ? `<details class="col c-out"><summary><h3>Released<span>${out.length}</span></h3></summary>${out.slice(0, 40).map(r => unitCard(r, A)).join('')}</details>` : '');
}
function reqCard(a, av) {
  const short = shortOf(a), kind = a.ask?.kind || '';
  const match = av.filter(r => fit(r, kind) < 2), exact = av.filter(r => fit(r, kind) === 0);
  const rrs = (a.requestIds || []).map(id => store.get('requests', id)).filter(Boolean);
  const sent = (a.resources || []).map(id => store.get('roster', id)?.name).filter(Boolean);
  return `<div class="rq sreqc ${short ? '' : 'done'}" data-asg="${a.id}">
    <div class="rh"><b class="rno">A${a.n}</b>${a.division ? `<span class="pill">${esc(a.division)}</span>` : ''}<span class="st">${ago(a.at || a.createdAt)} ago</span></div>
    <div class="rw">${a.ask?.qty || 1} × ${esc(kind || 'resource')}</div>
    <div class="rl">${esc(a.work)}${a.location ? ` · <span class="muted">${esc(a.location)}</span>` : ''}</div>
    <div class="rl muted small">Asked by ${esc(a.requestedBy || a.assignedBy || '?')} at ${when(a.at || a.createdAt)}</div>
    ${sent.length ? `<div class="rl small">Sent: ${esc(sent.join(', '))}</div>` : ''}
    <div class="rl small ${short ? 'warnl' : 'okl'}">${short ? `Short ${short}. ${exact.length ? `${exact.length} matching available` : match.length ? `${match.length} similar available` : 'None matching available'}.` : 'Filled.'}</div>
    ${rrs.length ? `<div class="units">${rrs.map(r => `<a class="unit rrchip" href="resources.html?incident=${encodeURIComponent(S.inc)}" title="${esc(RR_STATUS[r.status]?.hint || '')}">${rrNo(r)} · ${esc(RR_STATUS[r.status]?.label || r.status)}</a>`).join('')}</div>` : ''}
    <div class="ra">${short ? `<button type="button" class="small go" data-r="deploy">Send resources</button><button type="button" class="small" data-r="eoc">Ask the EOC for ${short}</button>` : ''}<button type="button" class="small" data-r="cancel">Cancel request</button></div>
  </div>`;
}
function renderReqs() {
  const A = asgs(), av = units().filter(r => statusOf(r, A) === 'available'), list = asked();
  $('#reqN').textContent = list.length ? `(${list.length})` : '';
  $('#reqs').innerHTML = list.map(a => reqCard(a, av)).join('') || `<p class="muted small">Nothing asked of staging. Operations asks from the Incident Log (Assign, "Ask staging for").</p>`;
}
function renderTrend() {
  const ps = periodsOf(S.inc);
  if (!ps.length) { $('#trend').innerHTML = '<p class="muted small">No Operational Periods yet.</p>'; return; }
  const rows = resourcesByPeriod(ps, roster()), cats = RES_CATS.filter(c => rows.some(r => r.counts[c.id]));
  const A = asgs().filter(a => a.ask);
  const fromStaging = A.filter(a => (a.history || []).some(h => h.status === 'assigned'));
  const mins = fromStaging.map(a => (Date.parse(a.history.find(h => h.status === 'assigned').at) - Date.parse(a.at || a.createdAt)) / 60000).filter(x => x >= 0).sort((x, y) => x - y);
  const med = mins.length ? Math.round(mins[Math.floor(mins.length / 2)]) : null;
  $('#trend').innerHTML = `<div class="tblwrap"><table class="ttbl"><thead><tr><th>Category</th>${rows.map(r => `<th title="${esc(when(r.start))} to ${esc(when(r.end))}">OP ${r.n}</th>`).join('')}</tr></thead><tbody>
    ${cats.map(c => `<tr><td>${esc(c.label)}</td>${rows.map((r, i) => { const d = i ? r.counts[c.id] - rows[i - 1].counts[c.id] : 0; return `<td>${r.counts[c.id]}${d ? ` <small class="${d > 0 ? 'up' : 'dn'}">${d > 0 ? '+' : '−'}${Math.abs(d)}</small>` : ''}</td>`; }).join('')}</tr>`).join('')}
    <tr class="tot"><td>Total</td>${rows.map(r => `<td>${r.total}</td>`).join('')}</tr></tbody></table></div>
    <p class="muted small">${esc(trendText(rows) || 'Counts are units on the incident at any time in each Operational Period.')}${A.length ? ` Asked of staging: ${A.length}; filled ${fromStaging.length}${med != null ? `, median ${med} min to send` : ''}; ${A.filter(a => (a.requestIds || []).length).length} needed the EOC.` : ''} <a href="policy.html?incident=${encodeURIComponent(S.inc)}">Policy room charts</a></p>`;
}
// PAR checks: every open assignment with resources, time since its last check, and when the next is due.
const parEvery = () => parMinutes(inc(), store.settings().wfready?.parMinutes);
function renderPar() {
  const A = parAssignments(asgs()).sort((a, b) => parState(a, parEvery()).left - parState(b, parEvery()).left), m = parEvery();
  $('#parSec').classList.toggle('hidden', !A.length);
  $('#parEvery').innerHTML = [10, 15, 20, 30, 45, 60].map(n => `<option value="${n}"${n === m ? ' selected' : ''}>${n} min</option>`).join('');
  $('#par').innerHTML = A.map(a => {
    const p = parState(a, m), names = (a.resources || []).map(id => store.get('roster', id)?.name).filter(Boolean);
    const last = (a.parHistory || []).slice(-1)[0];
    const st = p.overdue ? `<b class="pardue">PAR overdue ${p.overdue} min</b>` : p.due ? '<b class="pardue">PAR due now</b>' : `<span class="parok">Next PAR in ${p.left} min</span>`;
    return `<div class="parrow${p.due ? ' due' : ''}" data-asg="${a.id}"><div class="parh"><b>A${a.n}</b>${a.division ? `<span class="pill">${esc(a.division)}</span>` : ''}<span class="muted small">${esc(a.work.slice(0, 60))}</span></div>
      <div class="small">${esc(names.join(', '))}</div>
      <div class="small">${st} <span class="muted">· ${last ? `last PAR ${p.mins} min ago${last.ok ? '' : ' (someone not accounted for)'}` : `assigned ${p.mins} min ago, no PAR yet`}</span></div>
      <div class="ra"><button type="button" class="small go" data-par="ok">PAR: all accounted for</button><button type="button" class="small" data-par="miss">Someone missing</button></div></div>`;
  }).join('');
}
function render() {
  renderTop();
  if (!S.inc) { $('#board').innerHTML = '<div class="emptyhint">Start an incident on the Incident Log first.</div>'; $('#reqs').innerHTML = ''; $('#sum').innerHTML = ''; $('#trend').innerHTML = ''; $('#parSec').classList.add('hidden'); return; }
  renderSum(); renderPar(); renderReqs(); renderBoard(); renderTrend();
}

// ── modals ──────────────────────────────────────────────────────────────
function openModal(mode, ctx) {
  S.modal = mode; S.ctx = ctx;
  const areas = areasOf(inc(), roster());
  const placeFields = (r) => `<div class="g2"><label>Send to<select id="m_place">${Object.entries(PLACES).filter(([k]) => k !== 'assignment').map(([k, x]) => `<option value="${k}"${(r?.place || 'staging') === k ? ' selected' : ''}>${x.label}</option>`).join('')}</select></label>
      <label>Which one<input id="m_name" list="m_areas" value="${esc(r?.placeName || (S.area !== 'all' ? S.area : areas[0] || ''))}" placeholder="Staging Area 1, Hampton Inn, Fairgrounds"></label></div>${datalist('m_areas', [...areas, ...used('roster', 'placeName', [])])}`;
  let title = '', body = '', ok = 'Save';
  const A = asgs();
  if (mode === 'deploy' || mode === 'send') {
    const a = mode === 'deploy' ? store.get('assignments', ctx) : null;
    const av = units().filter(r => statusOf(r, A) === 'available');
    if (mode === 'deploy') {
      const kind = a.ask?.kind || '', l = av.slice().sort((x, y) => fit(x, kind) - fit(y, kind) || x.name.localeCompare(y.name));
      title = `Send to A${a.n}: ${a.ask?.qty || 1} × ${esc(kind)}`;
      body = `<p class="muted">${esc(a.work)}${a.location ? ` · ${esc(a.location)}` : ''}. Short ${shortOf(a)}.</p>
        ${l.length ? `<div class="picklist">${l.map((r, i) => `<label class="pick"><input type="checkbox" data-pick="${r.id}"${i < shortOf(a) && fit(r, kind) === 0 ? ' checked' : ''}> ${esc(r.name)}<span class="pm">${esc([r.type, r.placeName, fit(r, kind) === 0 ? 'matches' : fit(r, kind) === 1 ? 'similar' : ''].filter(Boolean).join(' · '))}${r.typing?.result === 'below' ? ' · ⚠ below type' : ''}</span></label>`).join('')}</div>` : '<p>Nothing available in staging. Ask the EOC instead.</p>'}`;
      ok = 'Send';
    } else {
      const r = store.get('roster', ctx), open = asked().filter(x => shortOf(x) > 0);
      title = `Send ${esc(r.name)} to`;
      body = open.length ? `<div class="picklist">${open.map((x, i) => `<label class="pick"><input type="radio" name="m_asg" value="${x.id}"${i === 0 ? ' checked' : ''}> A${x.n}: ${x.ask?.qty} × ${esc(x.ask?.kind || '')}<span class="pm">${esc(x.work.slice(0, 70))}${fit(r, x.ask?.kind) === 0 ? ' · matches' : ''}</span></label>`).join('')}</div>`
        : `<p>No open requests from Operations. Ask Operations to request it from the Incident Log (Assign, "Ask staging for"), or assign it there directly.</p><p><a href="ops.html?incident=${encodeURIComponent(S.inc)}#assign">Open Assign</a></p>`;
      ok = 'Send';
    }
  } else if (mode === 'eoc') {
    const a = store.get('assignments', ctx);
    title = `Ask the EOC for A${a.n}`;
    body = `<p class="muted">Staging cannot fill this from what is on hand. This makes a resource request for the EOC (Logistics) to approve and order; it arrives back in staging.</p>
      <div class="g3"><label>How many<input id="m_qty" type="number" min="1" value="${shortOf(a) || 1}"></label><label style="grid-column: span 2">Kind and type<input id="m_kind" list="m_types" value="${esc(a.ask?.kind || '')}"></label></div>${datalist('m_types', used('roster', 'type', RESOURCE_TYPES))}
      <label>Details<input id="m_det" placeholder="What would do instead, special needs"></label>
      <div class="g2"><label>Deliver to<input id="m_to" list="m_areas" value="${esc(S.area !== 'all' && S.area ? S.area : areas[0] || 'Staging')}"></label><label>Priority<select id="m_pri">${Object.entries(PRIORITY).map(([k, l]) => `<option value="${k}"${k === 'routine' ? ' selected' : ''}>${l}</option>`).join('')}</select></label></div>${datalist('m_areas', areas)}`;
    ok = 'Send to the EOC';
  } else if (mode === 'move' || mode === 'stage') {
    const r = store.get('roster', ctx);
    title = `Move ${esc(r.name)}`;
    body = placeFields(mode === 'stage' ? { place: 'staging', placeName: '' } : r);
    ok = 'Move';
  } else if (mode === 'oos') {
    const r = store.get('roster', ctx);
    title = `${esc(r.name)} out of service`;
    body = `<label>Why<input id="m_why" placeholder="Mechanical, crew rest, resupply"></label>`; ok = 'Out of service';
  } else if (mode === 'outside') {
    const rrs = store.list('requests', x => x.incidentId === S.inc && !['released', 'cancelled'].includes(x.status)).sort((a, b) => (a.n || 0) - (b.n || 0));
    title = 'Outside resource coming in';
    body = `<p class="muted">State forestry, another county, another state: anything coming that is not checked in yet. It shows under En route until it arrives; then check it in and it is available in staging.</p>
      <div class="g2"><label>Agency<input id="o_ag" list="o_ags" placeholder="State forestry agency, [Neighbor] County"></label><label>Unit<input id="o_name" placeholder="Unit number or name"></label></div>${datalist('o_ags', knownAgencies())}
      <div class="g2"><label>Kind and type<input id="o_type" list="o_types" placeholder="Dozer, Type 2"></label><label>Coming from<select id="o_origin">${Object.entries(ORIGINS).filter(([k]) => k !== 'local').map(([k, l]) => `<option value="${k}"${k === 'state' ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label></div>${datalist('o_types', used('roster', 'type', RESOURCE_TYPES))}
      <div class="g3"><label>People<input id="o_ppl" type="number" min="0" max="999"></label><label>Leader<input id="o_lead" placeholder="Name or call sign"></label><label>ETA<input id="o_eta" type="datetime-local" step="60"></label></div>
      <div class="g2"><label>Reporting to<input id="o_to" list="m_areas" value="${esc(S.area !== 'all' && S.area ? S.area : areas[0] || '')}" placeholder="Staging Area 1"></label>
        <label>Ordered on<select id="o_rr"><option value="">No resource request</option>${rrs.map(x => `<option value="${x.id}">${esc(rrNo(x))}: ${esc(`${x.qty || 1} x ${x.kind || ''}`.slice(0, 50))}</option>`).join('')}</select></label></div>${datalist('m_areas', areas)}`;
    ok = 'Add en route';
  } else if (mode === 'arrive') {
    const r = store.get('roster', ctx);
    title = `${esc(r.name)} arrived`;
    body = `<p class="muted">Checks ${esc(r.name)} in now and makes it available in staging.</p><label>Staging area<input id="m_name" list="m_areas" value="${esc(r.placeName || areas[0] || '')}"></label>${datalist('m_areas', areas)}`;
    ok = 'Check in';
  } else if (mode === 'parmiss') {
    const a = store.get('assignments', ctx);
    title = `PAR A${a.n}: someone not accounted for`;
    body = `<p class="muted">This goes on the incident log as a key event. Say who is missing and what is being done.</p><label>Who and what<input id="m_why" placeholder="Unit and crew member, last known location"></label>`;
    ok = 'Log it';
  } else if (mode === 'release') {
    const r = store.get('roster', ctx);
    title = `Release ${esc(r.name)}`;
    body = r.place === 'enroute' && !r.checkIn ? `<p>${esc(r.name)} has not arrived. This takes it off the board as cancelled; the log keeps the order.</p>`
      : `<p>Check ${esc(r.name)} out of the incident (demobilize).${r.requestId ? ' It came on a resource request: release the whole request from Resource Requests when all its units go.' : ''}</p>`; ok = 'Release';
  } else if (mode === 'areas') {
    const list = inc()?.stagingAreas || [];
    title = 'Staging areas';
    body = `<p class="muted">Name each staging area, where it is, and who manages it. Check-in and moves offer these names.</p>
      <div id="m_rows">${[...list, {}].map(a => `<div class="g3 arow"><input class="a_name" value="${esc(a.name || '')}" placeholder="Staging Area 1"><input class="a_loc" value="${esc(a.location || '')}" placeholder="Where (address, lot)"><input class="a_mgr" value="${esc(a.manager || '')}" list="dirNames" placeholder="Manager"></div>`).join('')}</div>
      <button type="button" class="small" id="m_add">+ Another</button>`;
  }
  $('#sTitle').innerHTML = title; $('#sBody').innerHTML = body; $('#sOk').textContent = ok;
  $('#sModal').classList.remove('hidden');
  setTimeout(() => $('#sBody input:not([type=checkbox]):not([type=radio]), #sBody select')?.focus(), 30);
}
function closeModal() { $('#sModal').classList.add('hidden'); S.modal = null; S.ctx = null; render(); }
function submit() {
  const g = (s) => $(s)?.value.trim() ?? '', id = S.ctx;
  try {
    if (S.modal === 'areas') {
      const rows = $$('.arow').map(r => ({ name: r.querySelector('.a_name').value.trim(), location: r.querySelector('.a_loc').value.trim(), manager: r.querySelector('.a_mgr').value.trim() })).filter(a => a.name);
      store.put('incidents', { id: S.inc, stagingAreas: rows });
      toast(`${rows.length} staging area${rows.length === 1 ? '' : 's'} saved.`); closeModal(); return;
    }
    if (!needMe()) return;
    if (S.modal === 'deploy') {
      const ids = $$('[data-pick]').filter(c => c.checked).map(c => c.dataset.pick);
      const a = deploy(id, ids, who());
      toast(`Sent to A${a.n}.${shortOf(a) ? ` Still short ${shortOf(a)}.` : ''}`);
    } else if (S.modal === 'send') {
      const asg = $('input[name="m_asg"]:checked')?.value; if (!asg) { closeModal(); return; }
      const a = deploy(asg, [id], who());
      toast(`Sent to A${a.n}.`);
    } else if (S.modal === 'eoc') {
      const r = askEOC(id, { qty: Math.max(1, +g('#m_qty') || 1), kind: g('#m_kind'), details: g('#m_det'), deliverTo: g('#m_to'), priority: g('#m_pri'), ...who() });
      toast(`${rrNo(r)} sent to the EOC. <a href="resources.html?incident=${encodeURIComponent(S.inc)}">Resource Requests</a>`);
    } else if (S.modal === 'move' || S.modal === 'stage') {
      move([id], { place: g('#m_place'), placeName: g('#m_name'), ...who() });
    } else if (S.modal === 'oos') setOOS(id, { oos: true, reason: g('#m_why'), ...who() });
    else if (S.modal === 'outside') {
      const eta = g('#o_eta'), r = addOutside(S.inc, { agency: g('#o_ag'), name: g('#o_name'), type: g('#o_type'), origin: g('#o_origin'), personnel: g('#o_ppl'), leader: g('#o_lead'), eta: eta ? new Date(eta).toISOString() : '', reportTo: g('#o_to'), requestId: g('#o_rr') }, who());
      toast(`${esc(r.name)} added en route.`);
    } else if (S.modal === 'arrive') { const r = arrive(id, { placeName: g('#m_name'), ...who() }); toast(`${esc(r.name)} checked in and available.`); }
    else if (S.modal === 'parmiss') { parCheck(id, { ok: false, note: g('#m_why'), ...who() }); toast('PAR logged as a key event.', true); }
    else if (S.modal === 'release') {
      const r = store.get('roster', id);
      store.put('roster', { id, checkOut: new Date().toISOString() });
      store.put('log', { incidentId: S.inc, kind: 'action', text: r.place === 'enroute' && !r.checkIn ? `${r.name} (en route) cancelled.` : `${r.name} released from staging and checked out.`, at: new Date().toISOString(), from: me(), fromPosition: who().position, auto: true, exercise: !!inc()?.exercise, resourceIds: [id] });
    }
    closeModal();
  } catch (err) { toast(esc(err.message), true); }
}
function toCSV() {
  const A = asgs(), q = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const cols = [['Unit', r => r.name], ['Type', r => r.type], ['Status', r => RSTATUS[statusOf(r, A)]?.label], ['Where', r => r.placeName || PLACES[r.place]?.label], ['Assignment', r => { const a = assignmentFor(r, A); return a ? `A${a.n}: ${a.work}` : ''; }],
    ['Typing check', r => typingLine(r)], ['Typing note', r => r.typing?.note], ['Agency', r => r.agency], ['Coming from', r => ORIGINS[r.origin] || r.origin], ['Leader', r => r.leader], ['Personnel', r => r.personnel], ['Call sign', r => r.callSign],
    ['ETA (UTC)', r => r.eta], ['Checked in (UTC)', r => r.checkIn], ['Checked out (UTC)', r => r.checkOut], ['Request', r => r.requestId ? `RR-${store.get('requests', r.requestId)?.n || ''}` : ''], ['Exercise', r => r.exercise ? 'yes' : '']];
  return [cols.map(c => c[0]).join(','), ...units().map(r => cols.map(c => q(c[1](r))).join(','))].join('\n');
}

// ── events ──────────────────────────────────────────────────────────────
$('#inc').addEventListener('change', (e) => { S.inc = e.target.value; S.area = 'all'; store.saveSettings({ lastIncident: S.inc }); const u = new URL(location.href); u.searchParams.set('incident', S.inc); history.replaceState(null, '', u); render(); });
$('#area').addEventListener('change', (e) => { S.area = e.target.value; render(); });
$('#me').addEventListener('change', (e) => setCurrentUser(e.target.value));
$('#bAreas').addEventListener('click', () => { if (S.inc) openModal('areas'); });
$('#bOutside').addEventListener('click', () => { if (S.inc) openModal('outside'); else toast('Start or pick an incident first.', true); });
$('#parEvery').addEventListener('change', (e) => { if (!S.inc) return; store.put('incidents', { id: S.inc, parMinutes: +e.target.value }); render(); });
$('#par').addEventListener('click', (e) => {
  const b = e.target.closest('[data-par]'); if (!b || !needMe()) return;
  const id = b.closest('[data-asg]').dataset.asg;
  if (b.dataset.par === 'ok') { const a = parCheck(id, { ok: true, ...who() }); toast(`PAR A${a.n} logged: all accounted for.`); render(); } else openModal('parmiss', id);
});
$('#bCsv').addEventListener('click', () => {
  if (!units().length) { toast('No resources checked in yet.', true); return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([toCSV()], { type: 'text/csv' }));
  a.download = `${(inc()?.name || 'incident').replace(/[^\w-]+/g, '_')}_staging.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
$('#board').addEventListener('click', (e) => {
  const b = e.target.closest('[data-a]'); if (!b) return;
  const id = b.closest('[data-id]').dataset.id, a = b.dataset.a;
  if (a === 'ins') { if (needMe()) { setOOS(id, { oos: false, ...who() }); render(); } return; }
  openModal(a, id);
});
$('#reqs').addEventListener('click', (e) => {
  const b = e.target.closest('[data-r]'); if (!b) return;
  const id = b.closest('[data-asg]').dataset.asg;
  if (b.dataset.r === 'cancel') {
    if (!needMe() || !confirm('Cancel this request from Operations? It stays in the record as cancelled.')) return;
    const a = store.get('assignments', id), now = new Date().toISOString();
    store.put('assignments', { id, status: 'cancelled', statusAt: now, closedAt: now, history: [...(a.history || []), { status: 'cancelled', at: now, by: me() }] });
    store.put('log', { incidentId: S.inc, kind: 'action', text: `A${a.n} request to staging cancelled.`, at: now, from: me(), fromPosition: who().position, auto: true, exercise: !!inc()?.exercise, assignmentId: id });
    render(); return;
  }
  openModal(b.dataset.r, id);
});
$('#sForm').addEventListener('submit', (e) => { e.preventDefault(); submit(); });
$('#sModal').addEventListener('click', (e) => {
  if (e.target.closest('[data-close]') || e.target.id === 'sModal') closeModal();
  if (e.target.id === 'm_add') $('#m_rows').insertAdjacentHTML('beforeend', '<div class="g3 arow"><input class="a_name" placeholder="Staging Area 2"><input class="a_loc" placeholder="Where (address, lot)"><input class="a_mgr" list="dirNames" placeholder="Manager"></div>');
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && S.modal && !document.querySelector('.dtp-pop')) closeModal(); });
for (const c of ['roster', 'assignments', 'requests', 'incidents', 'periods']) store.on(c, () => { if (!S.modal) render(); });
window.addEventListener('storage', (e) => { if (!S.modal && /^emt:(roster|assignments|requests|incidents)/.test(e.key || '')) render(); });
setInterval(() => { if (!S.modal) render(); }, 30000);   // time in status and PAR timers

S.inc = new URLSearchParams(location.search).get('incident') || store.settings().lastIncident || null;
$('#me').value = me();
render();
