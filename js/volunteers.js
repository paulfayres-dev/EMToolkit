// Volunteers page: CERT and other volunteers on the shared roster (people
// with kind 'volunteer'), their status, credentials and background checks,
// deployment through a Readiness callout, and hours that approve into
// donated-resource value on the Costs and Grants page (saved in this browser).
import * as store from './store.js';
import * as R from './rolelib.js';
import { esc } from './store.js';
import { mountShell } from './shell.js';
import * as C from './cloud.js';
import { qualState } from './readinesslib.js';
import { VOL_STATUS, VOL_COLOR, BG_MONTHS, bgState, volSummary, filterHours, hoursTotals, hoursProblem, calloutLink, csv } from './vollib.js';
import { PA_CATS, linesFromVolunteerHours, lineAmount, money } from './costlib.js';

mountShell({ module: 'volunteers' });
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const S = { user: null, list: [], cur: null, vols: [], defs: [], hours: [], tab: 'roster', form: null, edit: null, open: null, busy: false };
function toast(msg, err, ms = 5000) { const t = $('#toast'); t.textContent = msg; t.classList.toggle('err', !!err); t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), ms); }
const canEdit = () => R.canEdit(S.cur, 'people');
const mineId = () => S.cur?.agency_id;
const pill = (c, l) => `<span class="ast" style="border-color:${c};color:${c}">${esc(l)}</span>`;
const EX = '<span class="cltag ex">EX</span>';
const STATE_C = { ok: '#2ee6a6', soon: '#ffd23f', expired: '#ff3b5c', nodate: '#6b7a8c' };
const opts = (o, cur) => Object.entries(o).map(([k, l]) => `<option value="${esc(k)}"${String(k) === String(cur) ? ' selected' : ''}>${esc(l)}</option>`).join('');
const stamp = () => new Date().toISOString();
const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const vname = (id) => S.vols.find(v => v.id === id)?.name || 'Removed volunteer';
const groups = () => [...new Set(S.vols.flatMap(v => v.groups || []))].sort();
const splitList = (s) => [...new Set(String(s || '').split(',').map(x => x.trim()).filter(Boolean))];
const incidents = () => store.list('incidents').sort((a, b) => (a.status === 'closed') - (b.status === 'closed') || b.updatedAt.localeCompare(a.updatedAt));
const incOpts = (cur, none = 'No incident') => `<option value="">${esc(none)}</option>${incidents().map(i => `<option value="${i.id}"${i.id === cur ? ' selected' : ''}>${i.exercise ? 'EXERCISE · ' : ''}${esc(i.name || 'Untitled incident')}</option>`).join('')}`;
function bgMonths() { try { return Math.max(1, +localStorage.getItem('emt:volBgMonths') || BG_MONTHS); } catch { return BG_MONTHS; } }
function download(name, text) { const u = URL.createObjectURL(new Blob([text], { type: 'text/csv' })); const l = document.createElement('a'); l.href = u; l.download = name; l.click(); setTimeout(() => URL.revokeObjectURL(u), 2000); }
async function run(fn, okMsg, keep) { if (S.busy) return; S.busy = true; try { await fn(); if (okMsg) toast(okMsg); if (!keep) closeForm(); await load(); } catch (e) { toast(e.message, true, 8000); } finally { S.busy = false; } }

$('#note').innerHTML = '<b>Shared server.</b> <span>Stored on the shared server and seen only by members of your own agency. Volunteer names, phone numbers and email addresses are never published.</span>';

async function load() {
  try {
    S.user = await C.user();
    if (!S.user) return renderWho();
    S.list = await C.myAgencies(); S.cur = C.pickAgency(S.list);
    if (!S.cur || S.cur.role === 'partner') return renderWho();
    const a = mineId(), live = (x) => x.eq('agency_id', a).is('deleted_at', null);
    const [vols, defs, hours] = await Promise.all([
      C.select('people', x => live(x).eq('kind', 'volunteer').order('name')), C.select('qual_defs', live), C.select('volunteer_hours', x => live(x).order('day', { ascending: false })),
    ]);
    Object.assign(S, { vols, defs, hours });
  } catch (e) { $('#who').innerHTML = `<p class="cloff">Cannot reach the shared server: ${esc(e.message)}. This page needs the connection; nothing here is kept offline.</p>`; hide(); return; }
  render();
}
function hide() { $('.cltabs').classList.add('hidden'); $$('.pwtab').forEach(s => s.classList.add('hidden')); $('#sum').innerHTML = ''; }
function renderWho() {
  hide();
  if (!S.user) { $('#who').innerHTML = '<div class="clsec"><p>Sign in on the <a href="agencies.html">Agencies</a> page to use Volunteers.</p></div>'; return; }
  if (!S.cur) { $('#who').innerHTML = `<div class="clsec"><p>You are signed in as ${esc(S.user.email)} but not active in an agency yet. Ask to join on the <a href="agencies.html">Agencies</a> page.</p></div>`; return; }
  if (S.cur.role === 'partner') { $('#who').innerHTML = '<div class="clsec"><p>Partner accounts do not see the volunteer roster. Use the <a href="partner.html">Partner View</a>.</p></div>'; return; }
  const act = S.list.filter(m => m.status === 'active' && m.role !== 'partner');
  $('#who').innerHTML = `<div class="clwho" style="margin:0 0 10px">${act.length > 1 ? `<label>Working as<select id="curAg">${act.map(m => `<option value="${m.agency_id}"${m.agency_id === mineId() ? ' selected' : ''}>${esc(m.agency.name)}</option>`).join('')}</select></label>` : `<b>${esc(S.cur.agency.name)}</b>`}<span class="meta">${esc(S.cur.role)} · ${esc(S.user.email)}</span><button class="small ghost" id="bReload">Refresh</button></div>`;
  $('.cltabs').classList.remove('hidden');
}
function render() { renderWho(); if (!S.cur || S.cur.role === 'partner') return; setTab(S.tab); renderSum(); renderRoster(); renderDeploy(); renderHours(); $('#bgMonths').value = bgMonths(); }

function renderSum() {
  const s = volSummary(S.vols, S.defs, S.hours, { months: bgMonths() });
  const box = (n, l, cls = '') => `<div class="clsec ${n && cls ? cls : ''}"><b>${n}</b><span>${esc(l)}</span></div>`;
  $('#sum').innerHTML = `<div class="vsum">${box(s.active, 'Active volunteers')}${box(s.applied, 'Applied, waiting', 'warn')}${box(s.credExpired, 'Credentials expired', 'bad')}${box(s.credSoon, 'Credentials due soon', 'warn')}${box(s.bgDue, `Background checks due or missing (${bgMonths()} months)`, 'warn')}${box(s.hoursMonth, 'Hours this month')}${box(s.unapproved, 'Hours entries waiting approval', 'warn')}</div>`;
  $('#tnRoster').textContent = S.vols.length ? `(${S.vols.length})` : '';
  $('#tnHours').textContent = s.unapproved ? `(${s.unapproved} to approve)` : '';
}

function renderRoster() {
  const ed = canEdit(), now = Date.now(), fs = $('#vSt').value, fg = $('#vGrp').value, show = $('#vShow').value, M = bgMonths();
  $('#vSt').innerHTML = `<option value="">All</option>${opts(VOL_STATUS, fs)}`;
  $('#vGrp').innerHTML = `<option value="">All</option>${groups().map(g => `<option${g === fg ? ' selected' : ''}>${esc(g)}</option>`).join('')}`;
  $('#rosterBtns').innerHTML = `${ed ? '<button class="small primary" data-add="vol">+ Volunteer</button>' : ''}<button class="small" data-csv="roster">CSV</button>`;
  const T = hoursTotals(S.hours.filter(h => h.approved_at));
  const L = S.vols.filter(v => (!fs || v.vol_status === fs) && (!fg || (v.groups || []).includes(fg)) && (!show || (show === 'cred' ? (v.quals || []).some(k => ['expired', 'soon'].includes(qualState(v, k, S.defs, now).state)) : bgState(v, M, now).state !== 'ok')));
  $('#vols').innerHTML = L.map(v => { const on = S.open === v.id, st = (v.quals || []).map(k => qualState(v, k, S.defs, now)), bg = bgState(v, M, now);
    const worst = st.some(s => s.state === 'expired') ? 'expired' : st.some(s => s.state === 'soon') ? 'soon' : 'ok';
    return `<div class="ccard${on ? ' on' : ''}" style="--c:${v.vol_status === 'active' ? STATE_C[worst] : VOL_COLOR[v.vol_status] || '#6b7a8c'}" data-open="${v.id}"><div class="ch"><div class="am"><b>${esc(v.name)}</b><span class="chips">${(v.groups || []).map(g => `<span class="chip g">${esc(g)}</span>`).join('')}${st.map(s => `<span class="chip" style="border-color:${STATE_C[s.state]}" title="${s.expires ? `expires ${esc(s.expires)}` : 'no date'}">${esc(s.code)}</span>`).join('')}${bg.state !== 'ok' ? `<span class="chip w">${bg.state === 'none' ? 'No background check' : `Background check ${bg.months} months old`}</span>` : ''}</span></div>${pill(VOL_COLOR[v.vol_status] || '#6b7a8c', VOL_STATUS[v.vol_status] || 'No status')}</div>
      ${on ? `<div class="cd">${v.phone ? `<p class="meta">Phone: <a href="tel:${esc(v.phone)}">${esc(v.phone)}</a></p>` : ''}${v.email ? `<p class="meta">Email: ${esc(v.email)}</p>` : '<p class="meta">No email: cannot answer callouts or check in to training in the app.</p>'}
        <p class="meta">Joined ${esc(v.joined_on || 'not recorded')} · last background check ${esc(v.background_on || 'not recorded')} · ${T.byPerson[v.id] || 0} approved hours</p>
        ${st.length ? `<table class="cltab"><tr><th>Credential</th><th>Expires</th><th>State</th></tr>${st.map(s => `<tr><td><b>${esc(s.code)}</b></td><td>${esc(s.expires || '')}</td><td>${pill(STATE_C[s.state], s.state === 'ok' ? 'Current' : s.state === 'soon' ? `${s.daysLeft} days left` : s.state === 'expired' ? 'Expired' : 'Needs a date')}</td></tr>`).join('')}</table><p class="hint">Enter credential dates on the person's card in <a href="readiness.html?tab=people">Readiness</a>.</p>` : ''}
        ${v.notes ? `<p class="meta">${esc(v.notes)}</p>` : ''}${ed ? `<div class="btns"><button class="small" data-vedit="${v.id}">Edit</button><button class="small" data-vhours="${v.id}">Log hours</button><button class="small ghost danger" data-vdel="${v.id}">Remove</button></div>` : ''}</div>` : ''}</div>`; }).join('') || `<p class="hint">${S.vols.length ? 'No one matches.' : 'No volunteers yet.'}</p>`;
}
function openVol(v = null) {
  closeForm(); setTab('roster'); S.form = 'vol'; S.edit = v?.id || null;
  const x = v || { vol_status: 'applied', groups: ['CERT'], joined_on: today() }, val = (k) => esc(x[k] ?? '');
  $('#f-vol').innerHTML = `<h3>${v ? `Edit ${esc(v.name)}` : 'Volunteer'}</h3>
    <div class="row" style="grid-template-columns:1.4fr 1fr 1.4fr 1fr"><label>Name<input id="v_name" value="${val('name')}" autocomplete="off"></label><label>Phone<input id="v_phone" type="tel" value="${val('phone')}"></label><label>Email (to answer callouts)<input id="v_email" type="email" value="${val('email')}" autocomplete="off"></label><label>Status<select id="v_st">${opts(VOL_STATUS, x.vol_status || 'applied')}</select></label></div>
    <div class="row" style="grid-template-columns:1.2fr 1.4fr 1fr 1fr"><label>Groups (commas)<input id="v_grp" value="${esc((x.groups || []).join(', '))}" placeholder="CERT, CERT Team 2"></label><label>Credentials (commas)<input id="v_q" value="${esc((x.quals || []).join(', '))}" placeholder="CERT, CPR, ICS-100"></label><label>Joined<input id="v_join" type="date" value="${val('joined_on')}"></label><label>Last background check<input id="v_bg" type="date" value="${val('background_on')}"></label></div>
    <label>Notes<input id="v_notes" value="${val('notes')}" placeholder="Skills, languages, ham radio call sign"></label>
    <div class="btns"><button class="primary" data-save>${v ? 'Save' : 'Add volunteer'}</button><button class="ghost" data-cancel>Cancel</button></div>`;
  $('#f-vol').classList.remove('hidden'); $('#v_name').focus();
}
function renderDeploy() {
  const gs = groups();
  $('#deploy').innerHTML = `<label>Group<select id="dGrp">${gs.map(g => `<option>${esc(g)}</option>`).join('') || '<option value="">No groups yet</option>'}</select></label><label>Title<input id="dTitle" placeholder="CERT report to the EOC"></label><label>Incident<select id="dInc">${incOpts('', 'None')}</select></label><button class="small primary" id="bDeploy">Start the callout</button>`;
}

function renderHours() {
  const ed = canEdit(), fp = $('#hP').value, fm = $('#hM').value, fi = $('#hI').value;
  $('#hP').innerHTML = `<option value="">All</option>${S.vols.map(v => `<option value="${v.id}"${v.id === fp ? ' selected' : ''}>${esc(v.name)}</option>`).join('')}`;
  const incNames = [...new Set(S.hours.map(h => h.incident_name).filter(Boolean))].sort();
  $('#hI').innerHTML = `<option value="">All</option>${incNames.map(n => `<option${n === fi ? ' selected' : ''}>${esc(n)}</option>`).join('')}`;
  $('#hoursBtns').innerHTML = `${ed ? '<button class="small primary" data-add="hours">+ Hours</button>' : ''}<button class="small" data-csv="hours">CSV</button>`;
  const L = filterHours(S.hours, { person: fp, month: fm, incident: fi });
  $('#hours').innerHTML = L.length ? `<div class="clscroll"><table class="cltab vht"><tr><th>Day</th><th>Volunteer</th><th class="num">Hours</th><th>Task</th><th>Incident</th><th>Approved</th>${ed ? '<th></th>' : ''}</tr>${L.map(h => `<tr><td>${esc(h.day)}</td><td>${esc(vname(h.person_id))}</td><td class="num">${+h.hours}</td><td class="task">${esc(h.task)}</td><td>${h.exercise ? EX : ''}${esc(h.incident_name)}</td><td>${h.approved_at ? 'Yes' : '<span class="meta">Waiting</span>'}</td>${ed ? `<td>${h.approved_at ? `<button class="small ghost" data-hun="${h.id}">Undo</button>` : `<button class="small" data-happ="${h.id}">Approve</button>`}<button class="small ghost danger" data-hdel="${h.id}">Remove</button></td>` : ''}</tr>`).join('')}</table></div>${ed && L.some(h => !h.approved_at) ? `<div class="btns"><button class="small" id="bApproveAll">Approve all ${L.filter(h => !h.approved_at).length} shown</button></div>` : ''}` : '<p class="hint">No hours match.</p>';
  const T = hoursTotals(L), tab = (title, o, nameFn = (k) => k) => `<div class="clsec"><h3>${title}</h3><table class="cltab">${Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<tr><td>${esc(nameFn(k))}</td><td class="num">${v}</td></tr>`).join('')}</table></div>`;
  $('#totals').innerHTML = L.length ? `<p class="meta">${T.total} hours shown: ${T.approved} approved, ${T.waiting} waiting.</p><div class="rdgrid">${tab('By volunteer', T.byPerson, vname)}${tab('By month', T.byMonth)}${tab('By incident', T.byIncident)}</div>` : '';
  $('#toCosts').innerHTML = `<h2>Send approved hours to Costs and Grants</h2><p class="hint">Adds each approved hours entry for the chosen incident once, as a donated resources line on that incident (saved in this browser). Use the volunteer rate FEMA accepts for the work done; FEMA decides what counts. Keep the signed sign-in sheets.</p>
    <div class="row" style="grid-template-columns:1.6fr 1fr 1.4fr auto;align-items:end"><label>Incident<select id="cInc">${incOpts('', 'Pick an incident')}</select></label><label>Rate ($/h)<input id="cRate" type="number" min="0" step="0.01" placeholder="Enter the rate"></label><label>Category<select id="cCat">${opts(PA_CATS, 'B')}</select></label><button class="small primary" id="bToCosts">Send</button></div>`;
}
function openHours(pid = '') {
  closeForm(); setTab('hours'); S.form = 'hours';
  const act = S.vols.filter(v => v.vol_status !== 'inactive');
  $('#f-hours').innerHTML = `<h3>Hours</h3><div class="row" style="grid-template-columns:1.4fr 1fr .8fr"><label>Volunteer<select id="h_p">${act.map(v => `<option value="${v.id}"${v.id === pid ? ' selected' : ''}>${esc(v.name)}</option>`).join('')}</select></label><label>Day<input id="h_d" type="date" value="${today()}"></label><label>Hours<input id="h_h" type="number" min="0.25" max="24" step="0.25"></label></div>
    <div class="row" style="grid-template-columns:1.4fr 1.4fr"><label>Task<input id="h_t" placeholder="Sandbag distribution, shelter support"></label><label>Incident<select id="h_i">${incOpts(store.settings().lastIncident || '')}</select></label></div>
    <label class="clcheck"><input type="checkbox" id="h_ex"> Exercise or training (tagged EX, never counted as a real response)</label>
    <div class="btns"><button class="primary" data-save>Add hours</button><button class="ghost" data-cancel>Cancel</button></div>`;
  $('#f-hours').classList.remove('hidden'); $('#h_h').focus();
}
function closeForm() { for (const id of ['#f-vol', '#f-hours']) { $(id).classList.add('hidden'); $(id).innerHTML = ''; } S.form = null; S.edit = null; }
function saveForm() {
  const val = (id) => $(`#${id}`)?.value.trim() ?? '';
  if (S.form === 'vol') {
    const rec = { name: val('v_name'), phone: val('v_phone'), email: val('v_email').toLowerCase(), vol_status: val('v_st'), groups: splitList(val('v_grp')), quals: splitList(val('v_q')).map(q => q.toUpperCase()), joined_on: val('v_join') || null, background_on: val('v_bg') || null, notes: val('v_notes') };
    if (rec.name.length < 2) return toast('Give the name.', true);
    if (rec.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(rec.email)) return toast('That email does not look right.', true);
    const prev = S.vols.find(v => v.id === S.edit);
    if (prev) rec.qual_dates = Object.fromEntries(Object.entries(prev.qual_dates || {}).filter(([k]) => rec.quals.includes(k)));
    return run(() => S.edit ? C.update('people', { id: S.edit }, rec) : C.insert('people', { agency_id: mineId(), kind: 'volunteer', status: 'available', ...rec }), 'Saved.');
  }
  if (S.form === 'hours') {
    const inc = store.get('incidents', val('h_i'));
    const rec = { person_id: val('h_p'), day: val('h_d'), hours: +val('h_h'), task: val('h_t'), incident: inc?.id || '', incident_name: inc?.name || '', exercise: $('#h_ex').checked || !!inc?.exercise };
    const err = hoursProblem(rec); if (err) return toast(err, true);
    return run(() => C.insert('volunteer_hours', { agency_id: mineId(), ...rec }), 'Hours added, waiting approval.');
  }
}
function sendToCosts() {
  const incId = $('#cInc').value, inc = store.get('incidents', incId), rate = +$('#cRate').value;
  if (!inc) return toast('Pick the incident to send the hours to.', true);
  if (!(rate > 0)) return toast('Enter the rate per hour.', true);
  const rows = S.hours.filter(h => h.incident === incId);
  const N = linesFromVolunteerHours(rows, store.list('costlines', l => l.incidentId === incId), { rate, cat: $('#cCat').value, nameOf: vname });
  const waiting = rows.filter(h => !h.approved_at).length;
  if (!N.length) return toast(`No approved hours for ${inc.name || 'this incident'} that are not already on Costs and Grants.${waiting ? ` ${waiting} still waiting approval.` : ''}`, true);
  const total = N.reduce((s, l) => s + lineAmount(l), 0);
  if (!confirm(`Add ${N.length} donated labor line${N.length > 1 ? 's' : ''} (${N.reduce((s, l) => s + l.hours, 0)} hours, ${money(total)}) to ${inc.name || 'this incident'} on Costs and Grants?`)) return;
  for (const l of N) store.put('costlines', { ...l, incidentId: incId, exercise: !!inc.exercise || l.exercise, by: S.user.email });
  toast(`${N.length} added to Costs and Grants.${waiting ? ` ${waiting} still waiting approval.` : ''}`);
}
function exportCsv(which) {
  const ag = (S.cur.agency.name || 'agency').replace(/[^\w-]+/g, '_'), M = bgMonths();
  if (which === 'roster') { const rows = [['Name', 'Status', 'Groups', 'Phone', 'Email', 'Joined', 'Last background check', 'Background check', 'Credential', 'Expires', 'State']]; for (const v of S.vols) { const st = (v.quals || []).map(k => qualState(v, k, S.defs)), bg = bgState(v, M); const base = [v.name, VOL_STATUS[v.vol_status] || '', (v.groups || []).join(' '), v.phone, v.email, v.joined_on || '', v.background_on || '', bg.state === 'ok' ? 'Current' : bg.state === 'due' ? 'Due' : 'None on file']; if (!st.length) rows.push([...base, '', '', '']); for (const s of st) rows.push([...base, s.code, s.expires, s.state]); } return download(`${ag}_volunteers.csv`, csv(rows)); }
  if (which === 'hours') { const L = filterHours(S.hours, { person: $('#hP').value, month: $('#hM').value, incident: $('#hI').value }); const rows = [['Day', 'Volunteer', 'Hours', 'Task', 'Incident', 'Exercise', 'Approved']]; for (const h of L) rows.push([h.day, vname(h.person_id), +h.hours, h.task, h.incident_name, h.exercise ? 'yes' : '', h.approved_at ? 'yes' : 'no']); return download(`${ag}_volunteer_hours.csv`, csv(rows)); }
}
function setTab(t) { S.tab = t; $$('[role=tab][data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === t)); $$('.pwtab').forEach(s => s.classList.toggle('hidden', s.id !== `tab-${t}`)); }

document.addEventListener('click', (e) => {
  const t = e.target, d = t.dataset;
  const tb = t.closest('[role=tab][data-tab]'); if (tb) return setTab(tb.dataset.tab);
  if (t.id === 'bReload') return load();
  const add = t.closest('[data-add]')?.dataset.add; if (add) return add === 'vol' ? openVol() : openHours();
  if (t.closest('[data-save]')) return saveForm();
  if (t.closest('[data-cancel]')) return closeForm();
  const cv = t.closest('[data-csv]')?.dataset.csv; if (cv) return exportCsv(cv);
  if (d.vedit) return openVol(S.vols.find(v => v.id === d.vedit));
  if (d.vhours) return openHours(d.vhours);
  if (d.vdel) { if (!confirm('Remove this volunteer? Their hours stay in the record.')) return; return run(() => C.update('people', { id: d.vdel }, { deleted_at: stamp() }), 'Removed.'); }
  if (d.happ) return run(() => C.update('volunteer_hours', { id: d.happ }, { approved_at: stamp(), approved_by: S.user.id }), 'Approved.', true);
  if (d.hun) return run(() => C.update('volunteer_hours', { id: d.hun }, { approved_at: null, approved_by: null }), 'Approval undone.', true);
  if (d.hdel) { if (!confirm('Remove this hours entry?')) return; return run(() => C.update('volunteer_hours', { id: d.hdel }, { deleted_at: stamp() }), 'Removed.', true); }
  if (t.id === 'bApproveAll') { const L = filterHours(S.hours, { person: $('#hP').value, month: $('#hM').value, incident: $('#hI').value }).filter(h => !h.approved_at); if (!confirm(`Approve ${L.length} hours entries?`)) return; return run(async () => { for (const h of L) await C.update('volunteer_hours', { id: h.id }, { approved_at: stamp(), approved_by: S.user.id }); }, `${L.length} approved.`, true); }
  if (t.id === 'bToCosts') return sendToCosts();
  if (t.id === 'bDeploy') { const g = $('#dGrp').value; if (!g) return toast('Put volunteers in a group first (for example CERT).', true); const inc = store.get('incidents', $('#dInc').value); location.href = calloutLink({ title: $('#dTitle').value.trim() || `${g}: report for duty`, groups: [g], incident: inc?.name || '', exercise: !!inc?.exercise }); return; }
  if (t.closest('select, input, a, button, table, textarea, label')) return;
  const card = t.closest('[data-open]'); if (card && !t.closest('.cd')) { S.open = S.open === card.dataset.open ? null : card.dataset.open; renderRoster(); }
});
document.addEventListener('change', (e) => {
  const t = e.target;
  if (t.id === 'curAg') { C.setAgency(t.value); load(); return; }
  if (['vSt', 'vGrp', 'vShow'].includes(t.id)) return renderRoster();
  if (['hP', 'hM', 'hI'].includes(t.id)) return renderHours();
  if (t.id === 'bgMonths') { try { localStorage.setItem('emt:volBgMonths', String(Math.max(1, Math.round(+t.value || BG_MONTHS)))); } catch { /* none */ } renderSum(); return renderRoster(); }
});
try { C.onAuth((ev) => { if (ev === 'SIGNED_IN' || ev === 'SIGNED_OUT') load(); }); } catch (e) { $('#who').innerHTML = `<p class="cloff">${esc(e.message)}</p>`; }
load();
