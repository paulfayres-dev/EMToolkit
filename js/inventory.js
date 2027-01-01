// Resource Inventory page: each agency keeps its apparatus, equipment,
// capabilities, staffing and people on the shared server; agencies with a
// signed sharing agreement see each other's (people as counts only). What
// this page shows comes back from the server already filtered by its rules.
import * as store from './store.js';
import * as R from './rolelib.js';
import { esc } from './store.js';
import { mountShell } from './shell.js';
import * as C from './cloud.js';
import { when } from './when.js';
import {
  APPARATUS, EQUIPMENT, CAPABILITIES, QUALS, STATUS, AVAIL, PERSON_STATUS,
  label, isWild, availableNow, offerEnding, availableBoard, strikeTeams, staffingNow, qualCounts, redCardDue, fromFireUnit, problem,
} from './invlib.js';

mountShell({ module: 'inventory' });
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const S = { user: null, list: [], cur: null, agencies: [], res: [], people: [], quals: [], tab: 'board', form: null, edit: null, target: null, open: null, asOf: null, offline: false, busy: false };
function toast(msg, err, ms = 5000) { const t = $('#toast'); t.textContent = msg; t.classList.toggle('err', !!err); t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), ms); }
const pill = (c, l) => `<span class="ast" style="border-color:${c};color:${c}">${esc(l)}</span>`;
const canEdit = () => !S.offline && R.canEdit(S.cur, 'resources');
const mineId = () => S.cur?.agency_id;
const agName = (id) => S.agencies.find(a => a.id === id)?.name || 'Agency';
const N = (x) => Number(x || 0).toLocaleString('en-US');
const opts = (o, cur, lab = (x) => x.label ?? x) => Object.entries(o).map(([k, x]) => `<option value="${k}"${String(k) === String(cur) ? ' selected' : ''}>${esc(lab(x))}</option>`).join('');
const localInput = (t) => { const d = new Date(t); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
function download(name, text) { const u = URL.createObjectURL(new Blob([text], { type: 'text/csv' })); const l = document.createElement('a'); l.href = u; l.download = name; l.click(); setTimeout(() => URL.revokeObjectURL(u), 2000); }
const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
async function run(fn, okMsg) { if (S.busy) return; S.busy = true; try { await fn(); if (okMsg) toast(okMsg); closeForm(); await load(); } catch (e) { toast(e.message, true, 8000); } finally { S.busy = false; } }

$('#note').innerHTML = `<b>Shared server.</b> <span>${esc(C.CLOUD_NOTE)}</span>`;

// ── load ────────────────────────────────────────────────────────────────
async function load() {
  try {
    S.user = await C.user();
    if (!S.user) { renderWho(); return; }
    S.list = await C.myAgencies(); S.cur = C.pickAgency(S.list);
    if (!S.cur) { renderWho(); return; }
    const [ags, res, people, quals] = await Promise.all([C.select('agencies', x => x.order('name')), C.select('resources', x => x.is('deleted_at', null)), C.select('people', x => x.eq('agency_id', mineId()).is('deleted_at', null).order('name')), C.rpc('qual_counts')]);
    Object.assign(S, { agencies: ags, res, people, quals: quals || [], offline: false, asOf: new Date().toISOString() });
    C.cache(`inv:${mineId()}`, { agencies: ags, res, quals: S.quals });
  } catch (e) {
    const c = S.cur && C.cache(`inv:${S.cur.agency_id}`);
    if (c) { Object.assign(S, c.value, { people: [], offline: true, asOf: c.at }); toast(`Cannot reach the server (${e.message}). Showing the copy from ${when(c.at)}.`, true, 9000); }
    else { $('#who').innerHTML = `<p class="cloff">Cannot reach the shared server: ${esc(e.message)}</p>`; return; }
  }
  render();
}

// ── render ──────────────────────────────────────────────────────────────
function renderWho() {
  if (!S.user) { $('#who').innerHTML = '<div class="clsec"><p>Sign in on the <a href="agencies.html">Agencies</a> page to use the shared inventory.</p></div>'; hideTabs(); return; }
  if (!S.cur) { $('#who').innerHTML = `<div class="clsec"><p>You are signed in as ${esc(S.user.email)} but not active in an agency yet. Ask to join on the <a href="agencies.html">Agencies</a> page, or ask your agency admin to invite you.</p></div>`; hideTabs(); return; }
  const act = S.list.filter(m => m.status === 'active'), linked = new Set(S.res.map(r => r.agency_id)); linked.delete(mineId());
  $('#who').innerHTML = `<div class="clwho" style="margin:0 0 10px">${act.length > 1 ? `<label>Working as<select id="curAg">${act.map(m => `<option value="${m.agency_id}"${m.agency_id === mineId() ? ' selected' : ''}>${esc(m.agency.name)}</option>`).join('')}</select></label>` : `<b>${esc(S.cur.agency.name)}</b>`}<span class="meta">${esc(S.cur.role)} · ${esc(S.user.email)}</span><span class="meta">Seeing ${linked.size ? `${linked.size} linked ${linked.size === 1 ? 'agency' : 'agencies'} too` : 'your agency only'} · <a href="agencies.html">Agencies and sharing</a></span>${S.offline ? `<span class="cloff">Offline: copy from ${esc(when(S.asOf))}</span>` : `<button class="small ghost" id="bReload">Refresh</button>`}</div>`;
  $('.cltabs').classList.remove('hidden');
}
function hideTabs() { $('.cltabs').classList.add('hidden'); $$('.pwtab').forEach(s => s.classList.add('hidden')); }
function render() {
  renderWho(); if (!S.cur) return;
  setTab(S.tab);
  renderBoard(); renderOurs(); renderPeople(); renderAll();
}
const resLine = (r, { agency = true } = {}) => {
  const st = STATUS[r.status] || STATUS.in_service, av = AVAIL[r.availability] || AVAIL.local, d = r.details || {};
  const bits = [r.kind === 'apparatus' ? label(r) : r.kind === 'capability' ? '' : label(r), r.qty > 1 || r.kind !== 'apparatus' ? `qty ${N(r.qty)}` : '', d.gallons ? `${N(d.gallons)} gal` : '', d.crew ? `crew ${d.crew}` : '', r.station, r.response_min != null ? `${r.response_min} min to respond` : '', agency ? agName(r.agency_id) : ''].filter(Boolean);
  return { st, av, bits };
};
function resCard(r, editable) {
  const { st, av, bits } = resLine(r, { agency: !editable }), on = S.open === r.id, t = Date.now();
  return `<div class="ccard${on ? ' on' : ''}" style="--c:${r.status !== 'in_service' ? st.color : av.color}" data-open="${r.id}">
    <div class="ch"><div class="am"><b>${esc(r.name || label(r))}${isWild(r) ? '<span class="cltag">wildland</span>' : ''}</b><span>${esc(bits.join(' · '))}</span></div>
      ${editable ? `<select data-avail="${r.id}" aria-label="Availability">${opts(AVAIL, r.availability)}</select>` : pill(r.status !== 'in_service' ? st.color : av.color, r.status !== 'in_service' ? st.label : av.label)}</div>
    ${r.status !== 'in_service' || r.available_until || r.notes ? `<p class="srsub${offerEnding(r, t) ? ' warnl' : ''}">${r.status !== 'in_service' ? esc(st.label) : ''}${r.available_until && availableNow(r, t) ? `${r.status !== 'in_service' ? ' · ' : ''}offered until ${esc(new Date(r.available_until).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))}` : ''}${r.notes ? ` · ${esc(r.notes)}` : ''}</p>` : ''}
    ${on ? `<div class="cd"><p class="meta">Updated ${esc(when(r.updated_at))}</p>${editable ? `<div class="btns"><button class="small" data-redit="${r.id}">Edit</button><button class="small ghost danger" data-rdel="${r.id}">Remove</button></div>` : ''}</div>` : ''}</div>`;
}
function renderBoard() {
  const t = Date.now(), only = $('#bWild').value === 'only';
  const B = availableBoard(S.res, t).filter(g => !only || g.wild);
  $('#tnBoard').textContent = B.length ? `(${N(B.reduce((s, g) => s + g.qty, 0))})` : '';
  const st = strikeTeams(S.res, S.quals, t);
  $('#strike').innerHTML = st.rows.length || st.leaders ? `<div class="clsec"><h2>Wildland engine strike teams</h2><table class="cltab"><tr><th>Engine type</th><th class="num">Available</th><th class="num">Agencies</th><th class="num">Teams of 5</th><th class="num">With a leader</th></tr>${st.rows.map(r => `<tr><td>${esc(r.type)}</td><td class="num">${r.engines}</td><td class="num">${r.agencies}</td><td class="num">${r.byEngines}</td><td class="num">${r.teams}</td></tr>`).join('')}</table><p class="hint">${st.leaders} Strike Team Leaders, Engine (STEN) and ${st.tfld} Task Force Leaders (TFLD) available. Leaders are counted once for all types: assign each one to a single team.</p></div>` : '';
  $('#board').innerHTML = B.map(g => `<div class="clgrp"><h3>${esc(g.label)}${g.wild ? '<span class="cltag">wildland</span>' : ''} <span>${N(g.qty)} available from ${[...g.agencies].map(([a, n]) => `${esc(agName(a))} ${N(n)}`).join(', ')}</span></h3>${g.items.map(r => resCard(r, false)).join('')}</div>`).join('') || `<p class="hint">Nothing is marked available for mutual aid right now${only ? ' in wildland resources' : ''}. Each agency marks its items available on Our inventory.</p>`;
  const sn = staffingNow(S.res);
  $('#staffing').innerHTML = Object.keys(sn).length ? `<div class="clsec"><h2>Staffing</h2><table class="cltab"><tr><th>Agency</th><th class="num">Day</th><th class="num">Night</th><th class="hide-s">For</th><th class="hide-s">Updated</th></tr>${Object.values(sn).sort((a, b) => agName(a.agency_id).localeCompare(agName(b.agency_id))).map(r => `<tr><td>${esc(agName(r.agency_id))}</td><td class="num">${N(r.details?.day)}</td><td class="num">${N(r.details?.night)}</td><td class="hide-s">${esc(r.details?.date || '')}</td><td class="hide-s">${esc(when(r.updated_at))}</td></tr>`).join('')}</table></div>` : '';
  const Q = S.quals.filter(x => !only || QUALS[x.qual]?.wild), ags = [...new Set(Q.map(x => x.agency_id))];
  const codes = Object.keys(QUALS).filter(k => Q.some(x => x.qual === k)).concat([...new Set(Q.map(x => x.qual))].filter(k => !QUALS[k]));
  $('#quals').innerHTML = Q.length ? `<div class="clsec"><h2>Qualified people available (total)</h2><div class="clscroll"><table class="cltab"><tr><th>Qualification</th>${ags.map(a => `<th class="num">${esc(agName(a))}</th>`).join('')}<th class="num">All</th></tr>${codes.map(k => { const row = ags.map(a => Q.find(x => x.agency_id === a && x.qual === k)); return `<tr><td><b>${esc(k)}</b> <span class="meta">${esc(QUALS[k]?.label || '')}</span></td>${row.map(x => `<td class="num">${x ? `${x.available} (${x.total})` : ''}</td>`).join('')}<td class="num">${row.reduce((s, x) => s + (x ? +x.available : 0), 0)} (${row.reduce((s, x) => s + (x ? +x.total : 0), 0)})</td></tr>`; }).join('')}</table></div><p class="hint">Counts only; names stay with each agency.</p></div>` : '';
}
function renderOurs() {
  const R = S.res.filter(r => r.agency_id === mineId()), ed = canEdit();
  $('#oursTitle').textContent = `${S.cur.agency.name} inventory`;
  $('#tnOurs').textContent = R.length ? `(${R.filter(r => r.kind !== 'staffing').length})` : '';
  $('#oursBtns').innerHTML = ed ? `<button class="small primary" data-add="apparatus">+ Apparatus</button><button class="small" data-add="equipment">+ Equipment</button><button class="small" data-add="capability">+ Capability</button><button class="small" data-add="staffing">Staffing today</button><button class="small" id="bFire">From the Firefighting page</button><button class="small" data-csv="ours">CSV</button>` : '<button class="small" data-csv="ours">CSV</button>';
  const groups = [['apparatus', 'Apparatus'], ['equipment', 'Equipment'], ['capability', 'Capabilities']];
  const sn = staffingNow(R)[mineId()];
  $('#ours').innerHTML = (sn ? `<p class="meta">Staffing${sn.details?.date ? ` for ${esc(sn.details.date)}` : ''}: <b>${N(sn.details?.day)}</b> day, <b>${N(sn.details?.night)}</b> night · updated ${esc(when(sn.updated_at))}</p>` : '')
    + groups.map(([k, l]) => { const x = R.filter(r => r.kind === k).sort((a, b) => label(a).localeCompare(label(b)) || (a.name || '').localeCompare(b.name || '')); return x.length ? `<div class="clgrp"><h3>${l} <span>${x.length}</span></h3>${x.map(r => resCard(r, ed)).join('')}</div>` : ''; }).join('')
    || `<p class="hint">Nothing in the inventory yet.${ed ? ' Add apparatus, equipment and capabilities, or bring in the units from the Firefighting page.' : ' Your agency\'s editors and admins keep it.'}</p>`;
}
function renderPeople() {
  const P = S.people, ed = canEdit(), fq = $('#pQual').value;
  $('#tnPeople').textContent = P.length ? `(${P.length})` : '';
  $('#peopleBtns').innerHTML = `${ed ? '<button class="small primary" data-add="person">+ Person</button>' : ''}<button class="small" data-csv="people">CSV</button>`;
  const have = [...new Set(P.flatMap(p => p.quals))].sort();
  $('#pQual').innerHTML = `<option value="">All</option>${have.map(k => `<option value="${esc(k)}"${k === fq ? ' selected' : ''}>${esc(k)}${QUALS[k] ? ` ${esc(QUALS[k].label)}` : ''}</option>`).join('')}`;
  const L = P.filter(p => !fq || p.quals.includes(fq));
  $('#people').innerHTML = S.offline ? '<p class="hint">People are not kept offline. Reconnect to see them.</p>' : L.map(p => { const rc = redCardDue(p), on = S.open === p.id;
    return `<div class="ccard${on ? ' on' : ''}" style="--c:${p.status === 'available' ? '#2ee6a6' : p.status === 'deployed' ? '#ff9f1c' : '#6b7a8c'}" data-open="${p.id}"><div class="ch"><div class="am"><b>${esc(p.name)}</b><span class="chips">${p.quals.map(k => `<span class="chip${QUALS[k]?.wild ? ' w' : ''}" title="${esc(QUALS[k]?.label || '')}">${esc(k)}</span>`).join('')}</span></div>${ed ? `<select data-pstat="${p.id}" aria-label="Status">${opts(PERSON_STATUS, p.status, x => x)}</select>` : pill('#6b7a8c', PERSON_STATUS[p.status])}</div>
      ${p.red_card ? `<p class="srsub${rc ? ' warnl' : ''}">Red card: ${esc(p.red_card)}${p.red_card_expires ? `, expires ${esc(p.red_card_expires)}` : ''}${rc === 'expired' ? ' (past the date)' : rc === 'soon' ? ' (within 30 days)' : ''}</p>` : ''}
      ${on ? `<div class="cd">${p.phone ? `<p class="meta">Phone: <a href="tel:${esc(p.phone)}">${esc(p.phone)}</a></p>` : ''}${p.notes ? `<p class="meta">${esc(p.notes)}</p>` : ''}${ed ? `<div class="btns"><button class="small" data-pedit="${p.id}">Edit</button><button class="small ghost danger" data-pdel="${p.id}">Remove</button></div>` : ''}</div>` : ''}</div>`; }).join('') || `<p class="hint">${P.length ? 'No one with that qualification.' : 'No people yet.'}</p>`;
}
function renderAll() {
  const fa = $('#aAg').value, fk = $('#aKind').value, ags = [...new Set(S.res.map(r => r.agency_id))];
  $('#aAg').innerHTML = `<option value="">All I can see</option>${ags.map(a => `<option value="${a}"${a === fa ? ' selected' : ''}>${esc(agName(a))}</option>`).join('')}`;
  const L = S.res.filter(r => r.kind !== 'staffing' && (!fa || r.agency_id === fa) && (!fk || r.kind === fk)).sort((a, b) => agName(a.agency_id).localeCompare(agName(b.agency_id)) || label(a).localeCompare(label(b)));
  $('#tnAll').textContent = ags.length > 1 ? `(${ags.length} agencies)` : '';
  $('#all').innerHTML = L.length ? `<div class="clscroll"><table class="cltab"><tr><th>Agency</th><th>What</th><th>Unit or name</th><th class="num">Qty</th><th>Status</th><th>Mutual aid</th><th class="hide-s">Station</th></tr>${L.map(r => `<tr><td>${esc(agName(r.agency_id))}</td><td>${esc(label(r))}${isWild(r) ? '<span class="cltag">wildland</span>' : ''}</td><td>${esc(r.name)}</td><td class="num">${N(r.qty)}</td><td>${esc(STATUS[r.status]?.label)}</td><td>${esc(AVAIL[r.availability]?.label)}</td><td class="hide-s">${esc(r.station)}</td></tr>`).join('')}</table></div>` : '<p class="hint">Nothing to show.</p>';
}

// ── forms ───────────────────────────────────────────────────────────────
function closeForm() { for (const id of ['#f-res', '#f-staff', '#f-person']) { $(id).classList.add('hidden'); $(id).innerHTML = ''; } S.form = null; S.edit = null; S.target = null; }
const save = (t) => `<div class="btns"><button class="primary" data-save>${t}</button><button class="ghost" data-cancel>Cancel</button></div>`;
function openRes(kind, r = null) {
  closeForm(); setTab('ours'); S.form = 'res'; S.edit = r?.id || null; S.target = kind;
  const f = $('#f-res'), v = (k) => esc(r?.[k] ?? ''), d = r?.details || {}, cat = r?.category || (kind === 'apparatus' ? 'engine' : kind === 'equipment' ? 'generator' : 'st_engine');
  const catOpts = kind === 'apparatus' ? opts(APPARATUS, cat) : kind === 'equipment' ? opts(EQUIPMENT, cat, x => x) : opts(CAPABILITIES, cat);
  f.innerHTML = `<h3>${r ? 'Edit' : { apparatus: 'Apparatus', equipment: 'Equipment', capability: 'Capability' }[kind]}</h3>
    <div class="row" style="grid-template-columns:1.4fr 1fr 1fr"><label>${kind === 'capability' ? 'Capability' : 'Kind'}<select id="r_cat">${catOpts}</select></label>${kind === 'apparatus' ? `<label>Type<select id="r_type"></select></label><label>Unit number or name<input id="r_name" value="${v('name')}" placeholder="Brush 21"></label>` : `<label>${kind === 'capability' ? 'Name or detail' : 'Description'}<input id="r_name" value="${v('name')}" placeholder="${kind === 'capability' ? '5 Type 6 engines and a STEN' : '25 kW towable'}"></label><label>Quantity<input id="r_qty" type="number" min="0" step="1" value="${r?.qty ?? 1}"></label>`}</div>
    <div class="row" style="grid-template-columns:1fr 1fr 1fr"><label>Status<select id="r_st">${opts(STATUS, r?.status || 'in_service')}</select></label><label>Mutual aid<select id="r_av">${opts(AVAIL, r?.availability || 'local')}</select></label><label>Offered until<input id="r_until" type="datetime-local" value="${r?.available_until ? esc(localInput(r.available_until)) : ''}"></label></div>
    <div class="row" style="grid-template-columns:1.4fr 1fr${kind === 'apparatus' ? ' 1fr 1fr' : ''}"><label>Home station<input id="r_sta" value="${v('station')}" placeholder="Station 1, Crandall"></label><label>Response time (min)<input id="r_resp" type="number" min="0" step="1" value="${v('response_min')}"></label>${kind === 'apparatus' ? `<label>Tank (gal)<input id="r_gal" type="number" min="0" step="50" value="${esc(d.gallons ?? '')}"></label><label>Crew<input id="r_crew" type="number" min="0" step="1" value="${esc(d.crew ?? '')}"></label>` : ''}</div>
    <label>Notes<input id="r_notes" value="${v('notes')}" placeholder="4x4, foam, 300 ft of 1 in. hose"></label>${save(r ? 'Save' : 'Add')}`;
  f.classList.remove('hidden');
  if (kind === 'apparatus') { const fill = () => { const T = APPARATUS[$('#r_cat').value]?.types || []; $('#r_type').innerHTML = `<option value="">${T.length ? 'Pick a type' : 'No type'}</option>${T.map(t => `<option${t === r?.type ? ' selected' : ''}>${esc(t)}</option>`).join('')}`; }; fill(); $('#r_cat').addEventListener('change', fill); }
  f.querySelector('input, select')?.focus();
}
function openStaff() {
  closeForm(); setTab('ours'); S.form = 'staff'; const cur = staffingNow(S.res.filter(r => r.agency_id === mineId()))[mineId()];
  const f = $('#f-staff'); S.edit = cur?.id || null;
  f.innerHTML = `<h3>Staffing</h3><div class="row" style="grid-template-columns:1fr 1fr 1fr"><label>On duty, day<input id="s_day" type="number" min="0" step="1" value="${esc(cur?.details?.day ?? '')}"></label><label>On duty, night<input id="s_night" type="number" min="0" step="1" value="${esc(cur?.details?.night ?? '')}"></label><label>For<input id="s_date" type="date" value="${esc(new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10))}"></label></div>${save('Save staffing')}`;
  f.classList.remove('hidden');
}
function openPerson(p = null) {
  closeForm(); setTab('people'); S.form = 'person'; S.edit = p?.id || null;
  const f = $('#f-person'), v = (k) => esc(p?.[k] ?? ''), has = new Set(p?.quals || []);
  f.innerHTML = `<h3>${p ? `Edit ${esc(p.name)}` : 'Person'}</h3>
    <div class="row" style="grid-template-columns:1.5fr 1fr 1fr"><label>Name<input id="p_name" value="${v('name')}" autocomplete="off"></label><label>Phone<input id="p_phone" type="tel" value="${v('phone')}"></label><label>Status<select id="p_st">${opts(PERSON_STATUS, p?.status || 'available', x => x)}</select></label></div>
    <p class="meta" style="margin:6px 0 4px">Qualifications</p><div class="qualpick">${Object.entries(QUALS).map(([k, x]) => `<label><input type="checkbox" data-q="${k}"${has.has(k) ? ' checked' : ''}><b>${esc(k)}</b> <span class="meta">${esc(x.label)}</span></label>`).join('')}</div>
    <div class="row" style="grid-template-columns:1fr 1fr 1.5fr;margin-top:8px"><label>Red card<select id="p_rc"><option value="">Not tracked</option><option value="current"${p?.red_card === 'current' ? ' selected' : ''}>Current</option><option value="expired"${p?.red_card === 'expired' ? ' selected' : ''}>Expired</option><option value="none"${p?.red_card === 'none' ? ' selected' : ''}>None</option></select></label><label>Red card expires<input id="p_rcx" type="date" value="${v('red_card_expires')}"></label><label>Notes<input id="p_notes" value="${v('notes')}"></label></div>${save(p ? 'Save' : 'Add person')}`;
  f.classList.remove('hidden'); $('#p_name').focus();
}
function saveForm() {
  const val = (id) => $(`#${id}`)?.value.trim() ?? '', numOrNull = (x) => x === '' ? null : Math.max(0, Math.round(+x));
  if (S.form === 'res') {
    const kind = S.target, rec = { kind, category: val('r_cat'), type: kind === 'apparatus' ? val('r_type') : '', name: val('r_name'), qty: kind === 'apparatus' ? 1 : (numOrNull(val('r_qty')) ?? 1), status: val('r_st'), availability: val('r_av'), available_until: val('r_until') ? new Date(val('r_until')).toISOString() : null, station: val('r_sta'), response_min: numOrNull(val('r_resp')), notes: val('r_notes') };
    if (kind === 'apparatus') rec.details = { ...(S.edit ? S.res.find(r => r.id === S.edit)?.details : {}), gallons: numOrNull(val('r_gal')), crew: numOrNull(val('r_crew')) };
    if (kind === 'capability' && !rec.name) rec.name = CAPABILITIES[rec.category]?.label || '';
    const err = problem(rec); if (err) return toast(err, true);
    return run(() => S.edit ? C.update('resources', { id: S.edit }, rec) : C.insert('resources', { agency_id: mineId(), ...rec }), 'Saved.');
  }
  if (S.form === 'staff') {
    const rec = { kind: 'staffing', category: 'staffing', name: 'Staffing', qty: 0, availability: 'local', details: { day: numOrNull(val('s_day')) ?? 0, night: numOrNull(val('s_night')) ?? 0, date: val('s_date') } };
    return run(() => S.edit ? C.update('resources', { id: S.edit }, rec) : C.insert('resources', { agency_id: mineId(), ...rec }), 'Staffing saved.');
  }
  if (S.form === 'person') {
    const rec = { name: val('p_name'), phone: val('p_phone'), status: val('p_st'), quals: $$('[data-q]').filter(x => x.checked).map(x => x.dataset.q), red_card: val('p_rc'), red_card_expires: val('p_rcx') || null, notes: val('p_notes') };
    if (rec.name.length < 2) return toast('Give the name.', true);
    return run(() => S.edit ? C.update('people', { id: S.edit }, rec) : C.insert('people', { agency_id: mineId(), ...rec }), 'Saved.');
  }
}
async function fromFire() {
  const depts = store.list('firedepts'); if (!depts.length) return toast('No departments on the Firefighting page in this browser.', true);
  const pick = depts.length === 1 ? depts[0] : depts.find(d => d.name.toLowerCase() === S.cur.agency.name.toLowerCase()) || null;
  const dept = pick || depts.find(d => d.name === prompt(`Which department's units?\n${depts.map(d => d.name).join('\n')}`));
  if (!dept) return;
  const have = new Set(S.res.filter(r => r.agency_id === mineId()).map(r => r.details?.fromFireUnit).filter(Boolean));
  const U = (dept.units || []).filter(u => !have.has(u.id));
  if (!U.length) return toast('Those units are already in the inventory.');
  if (!confirm(`Add ${U.length} units from ${dept.name} to ${S.cur.agency.name}'s inventory as local use only? Mark each available when it can go.`)) return;
  return run(async () => { for (const u of U) await C.insert('resources', { agency_id: mineId(), ...fromFireUnit(u, dept) }); }, `${U.length} units added.`);
}

// ── csv ─────────────────────────────────────────────────────────────────
function exportCsv(which) {
  let rows, name;
  if (which === 'people') { name = 'people'; rows = [['Name', 'Phone', 'Status', 'Qualifications', 'Red card', 'Red card expires', 'Notes']]; for (const p of S.people) rows.push([p.name, p.phone, PERSON_STATUS[p.status], p.quals.join(' '), p.red_card, p.red_card_expires || '', p.notes]); }
  else { const L = which === 'ours' ? S.res.filter(r => r.agency_id === mineId()) : which === 'board' ? S.res.filter(r => availableNow(r)) : S.res; name = which === 'board' ? 'available_now' : which === 'ours' ? 'inventory' : 'inventory_all';
    rows = [['Agency', 'Kind', 'What', 'Type', 'Unit or name', 'Qty', 'Status', 'Mutual aid', 'Offered until', 'Station', 'Response (min)', 'Tank (gal)', 'Crew', 'Day staffing', 'Night staffing', 'Notes', 'Updated']];
    for (const r of L) rows.push([agName(r.agency_id), r.kind, label(r), r.type, r.name, r.qty, STATUS[r.status]?.label, AVAIL[r.availability]?.label, r.available_until || '', r.station, r.response_min ?? '', r.details?.gallons ?? '', r.details?.crew ?? '', r.details?.day ?? '', r.details?.night ?? '', r.notes, r.updated_at]); }
  download(`${(S.cur.agency.name || 'agency').replace(/[^\w-]+/g, '_')}_${name}.csv`, rows.map(r => r.map(q).join(',')).join('\r\n'));
}

// ── events ──────────────────────────────────────────────────────────────
function setTab(t) { S.tab = t; $$('[role=tab][data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === t)); $$('.pwtab').forEach(s => s.classList.toggle('hidden', s.id !== `tab-${t}`)); try { localStorage.setItem('emt:invTab', t); } catch { /* none */ } }
document.addEventListener('click', (e) => {
  const t = e.target, d = t.dataset;
  const tb = t.closest('[role=tab][data-tab]'); if (tb) return setTab(tb.dataset.tab);
  if (t.id === 'bReload') return load();
  const add = t.closest('[data-add]')?.dataset.add;
  if (add) return add === 'staffing' ? openStaff() : add === 'person' ? openPerson() : openRes(add);
  if (t.id === 'bFire') return fromFire();
  if (t.closest('[data-save]')) return saveForm();
  if (t.closest('[data-cancel]')) return closeForm();
  const csv = t.closest('[data-csv]')?.dataset.csv; if (csv) return exportCsv(csv);
  if (d.redit) { const r = S.res.find(x => x.id === d.redit); return openRes(r.kind, r); }
  if (d.rdel) { if (!confirm('Remove this from the inventory?')) return; return run(() => C.update('resources', { id: d.rdel }, { deleted_at: new Date().toISOString() }), 'Removed.'); }
  if (d.pedit) return openPerson(S.people.find(p => p.id === d.pedit));
  if (d.pdel) { if (!confirm('Remove this person from the list?')) return; return run(() => C.update('people', { id: d.pdel }, { deleted_at: new Date().toISOString() }), 'Removed.'); }
  if (t.closest('select, input, a, button, table')) return;
  const card = t.closest('[data-open]'); if (card && !t.closest('.cd')) { S.open = S.open === card.dataset.open ? null : card.dataset.open; render(); }
});
document.addEventListener('change', (e) => {
  const t = e.target, d = t.dataset;
  if (t.id === 'curAg') { C.setAgency(t.value); load(); return; }
  if (t.id === 'bWild') return renderBoard();
  if (t.id === 'pQual') return renderPeople();
  if (t.id === 'aAg' || t.id === 'aKind') return renderAll();
  if (d.avail) return run(() => C.update('resources', { id: d.avail }, { availability: t.value, ...(['local', 'unavailable'].includes(t.value) ? { available_until: null } : {}) }), 'Saved.');
  if (d.pstat) return run(() => C.update('people', { id: d.pstat }, { status: t.value }), 'Saved.');
});

// Live changes from other agencies (the server sends only rows this account may see).
let chan = null;
function live() { try { if (chan) return; chan = C.db().channel('inv').on('postgres_changes', { event: '*', schema: 'public', table: 'resources' }, () => { if (!S.form) { clearTimeout(live.t); live.t = setTimeout(load, 400); } }).subscribe(); } catch { /* offline */ } }
// Offers run out: redraw every minute.
setInterval(() => { if (!S.form && S.cur) render(); }, 60000);
try { const t = localStorage.getItem('emt:invTab'); if (['board', 'ours', 'people', 'all'].includes(t)) S.tab = t; } catch { /* none */ }
try { C.onAuth((ev) => { if (ev === 'SIGNED_IN' || ev === 'SIGNED_OUT') load(); }); live(); } catch (e) { $('#who').innerHTML = `<p class="cloff">${esc(e.message)}</p>`; }
load();
