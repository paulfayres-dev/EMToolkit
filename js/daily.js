// Daily Operations page: the EOC on a normal day. Weather and hazard levels
// from the last Hazard Awareness check, equipment checks due (from the
// shared server when signed in), the EOC sign-in sheet, the county event
// calendar and the day-to-day log, with a button that turns daily items
// into an incident. Everything except the equipment list is saved in this
// browser (store.js).
import * as store from './store.js';
import { esc } from './store.js';
import { mountShell, profile } from './shell.js';
import { currentUser, setCurrentUser, directory } from './messaging.js';
import { ACT_MODES } from './icsforms.js';
import { INCIDENT_TYPES } from './fieldlib.js';
import { agency } from './agency.js';
import { dueList } from './equiplib.js';
import * as C from './cloud.js';
import { SIGNIN_ROLES, dayOf, dayRange, signinsOn, signinProblem, eventsBetween, eventProblem, dailyLogOn, dailyEntry, guessType, incidentFromDaily, csv } from './dailylib.js';

mountShell({ module: 'daily' });
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const S = { day: dayOf(), form: null, edit: null, pick: new Set(), src: null, eq: null };
function toast(msg, err, ms = 5000) { const t = $('#toast'); t.innerHTML = msg; t.classList.toggle('err', !!err); t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), ms); }
const me = () => currentUser();
const needMe = () => { if (me()) return true; toast('Type your name in "You are" first, so the entry is credited to you.', true); $('#me').focus(); return false; };
const pill = (c, l) => `<span class="ast" style="border-color:${c};color:${c}">${esc(l)}</span>`;
const EX = '<span class="cltag ex">EX</span>';
const hm = (t) => new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const dt = (t) => new Date(t).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const localInput = (t) => { const d = new Date(t); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
const isToday = () => S.day === dayOf();
function download(name, text) { const u = URL.createObjectURL(new Blob([text], { type: 'text/csv' })); const l = document.createElement('a'); l.href = u; l.download = name; l.click(); setTimeout(() => URL.revokeObjectURL(u), 2000); }
const LV = ['#3a4a5e', '#2ee6a6', '#ffd166', '#ff9f1c', '#ff3b5c'];

function render() {
  $('#note').textContent = 'The sign-in sheet, events and daily log are saved in this browser on this device only. Equipment checks come from the shared server when you are signed in. Use Backup in Settings to keep a copy.';
  $('#day').value = S.day; $('#me').value = me() || '';
  $('#dirNames').innerHTML = directory().names.map(n => `<option>${esc(n)}</option>`).join('');
  renderWx(); renderEq(); renderSignin(); renderEvents(); renderLog();
}

// ── weather and hazards ────────────────────────────────────────────────
function renderWx() {
  const h = store.settings().hzLast;
  if (!h) { $('#wx').innerHTML = '<p class="hint">No hazard check saved yet. Open <a href="hazards.html">Hazard Awareness</a> once and the levels for your area show here.</p>'; return; }
  const mins = Math.round((Date.now() - Date.parse(h.at)) / 6e4), up = (h.items || []).filter(x => x.level > 0).sort((a, b) => b.level - a.level);
  $('#wx').innerHTML = `<p class="meta">${esc(h.area)}, checked ${mins < 90 ? `${mins} min` : `${Math.round(mins / 60)} h`} ago${mins > 60 ? ' (may be out of date)' : ''}. <a href="hazards.html">Open Hazard Awareness</a></p>
    ${up.length ? up.slice(0, 6).map(x => `<p class="dyhz" style="--c:${LV[x.level] || LV[0]}"><b>${esc(x.label)}</b>${x.term ? ` ${pill(LV[x.level], x.term)}` : ''}${x.summary ? `<br><span class="meta">${esc(x.summary)}</span>` : ''}</p>`).join('') : '<p class="hint">Nothing above the lowest level at the last check.</p>'}`;
}

// ── equipment checks (shared server, when signed in) ───────────────────
async function loadEq() {
  try {
    if (!globalThis.supabase?.createClient) { S.eq = { off: 'nolib' }; return renderEq(); }
    const u = await C.user(); if (!u) { S.eq = { off: 'signin' }; return renderEq(); }
    const cur = C.pickAgency(await C.myAgencies()); if (!cur || !['admin', 'editor', 'viewer'].includes(cur.role)) { S.eq = { off: 'agency' }; return renderEq(); }
    const a = cur.agency_id, live = (x) => x.eq('agency_id', a).is('deleted_at', null);
    const [resources, plans, inspections] = await Promise.all([C.select('resources', live), C.select('inspect_plans', live), C.select('inspections', x => live(x).order('at', { ascending: false }).limit(2000))]);
    const end = dayRange(S.day).to;
    S.eq = { agency: cur.agency.name, due: dueList(resources.filter(r => !r.disposition), plans, inspections).filter(d => d.state === 'overdue' || d.state === 'never' || d.due < end) };
  } catch (e) { S.eq = { off: 'error', msg: e.message }; }
  renderEq();
}
function renderEq() {
  const E = S.eq;
  if (!E) { $('#eq').innerHTML = '<p class="hint">Checking the shared server...</p>'; return; }
  if (E.off) { $('#eq').innerHTML = `<p class="hint">${E.off === 'error' ? `Cannot reach the shared server: ${esc(E.msg)}.` : E.off === 'signin' ? 'Sign in on the <a href="agencies.html">Agencies</a> page to see the checks due here.' : E.off === 'agency' ? 'Not an active member of an agency yet.' : 'The sign-in library did not load.'} Inspections live on <a href="equipment.html">Equipment &amp; Supplies</a>.</p>`; return; }
  const C2 = { overdue: '#ff3b5c', never: '#ff9f1c', soon: '#ffd23f', ok: '#2ee6a6' }, L = { overdue: 'Overdue', never: 'Never checked', soon: 'Due', ok: 'Due' };
  $('#eq').innerHTML = `<p class="meta">${esc(E.agency)} · ${E.due.length} due by the end of ${isToday() ? 'today' : esc(S.day)} · <a href="equipment.html">Open Equipment</a></p>${E.due.slice(0, 8).map(d => `<p>${pill(C2[d.state], L[d.state])} <b>${esc(d.resource.name || d.resource.code || 'Item')}</b> <span class="meta">${esc(d.plan.name || '')}${d.last ? ` · last ${esc(new Date(d.last.at).toLocaleDateString('en-US'))}` : ''}</span></p>`).join('')}${E.due.length > 8 ? `<p class="hint">${E.due.length - 8} more on Equipment.</p>` : ''}${!E.due.length ? '<p class="hint">Nothing due.</p>' : ''}`;
}

// ── sign-in sheet ──────────────────────────────────────────────────────
const signins = () => signinsOn(store.list('eocsignin'), S.day);
function renderSignin() {
  const L = signins(), inNow = L.filter(s => s.still).length;
  $('#tnSign').textContent = L.length ? `(${inNow} in)` : '';
  $('#signBtns').innerHTML = '<button class="small primary" data-add="sign">+ Sign in</button><button class="small" data-csv="sign">CSV</button><button class="small" data-print="sign">Print</button>';
  $('#sign').innerHTML = L.length ? `<div class="clscroll"><table class="cltab"><tr><th>Name</th><th>Organization</th><th>Role</th><th>In</th><th>Out</th><th></th></tr>${L.map(s => `<tr${s.still ? ' class="dyin"' : ''}><td><b>${esc(s.name)}</b>${s.purpose ? `<br><span class="meta">${esc(s.purpose)}</span>` : ''}</td><td>${esc(s.org || '')}</td><td>${esc(SIGNIN_ROLES[s.role] || '')}</td><td>${esc(hm(s.in))}</td><td>${s.out ? esc(hm(s.out)) : '<b>In</b>'}</td>
      <td class="btns">${s.still ? `<button class="small" data-out="${s.id}">Sign out</button>` : ''}<button class="small ghost" data-sedit="${s.id}">Edit</button></td></tr>`).join('')}</table></div>` : `<p class="hint">No one signed in ${isToday() ? 'today' : 'on this day'}.</p>`;
  renderPrint();
}
function openSign(s = null) {
  S.form = 'sign'; S.edit = s?.id || null; const x = s || { role: 'staff', in: new Date().toISOString() };
  $('#f-main').innerHTML = `<h3>${s ? 'Edit sign-in' : 'Sign in to the EOC'}</h3><div class="row" style="grid-template-columns:1.4fr 1.4fr 1fr"><label>Name<input id="s_name" value="${esc(x.name || '')}" list="dirNames"></label><label>Organization<input id="s_org" value="${esc(x.org || '')}"></label><label>Role<select id="s_role">${Object.entries(SIGNIN_ROLES).map(([k, l]) => `<option value="${k}"${k === x.role ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label></div>
    <div class="row" style="grid-template-columns:1fr 1fr 2fr"><label>In<input id="s_in" type="datetime-local" value="${esc(localInput(x.in))}"></label><label>Out<input id="s_out" type="datetime-local" value="${x.out ? esc(localInput(x.out)) : ''}"></label><label>Purpose<input id="s_pur" value="${esc(x.purpose || '')}" placeholder="Weekly radio check"></label></div>
    <div class="btns"><button class="primary" data-save>${s ? 'Save' : 'Sign in'}</button><button class="ghost" data-cancel>Cancel</button>${s ? '<button class="ghost danger" data-sdel>Remove</button>' : ''}</div>`;
  showForm('#s_name');
}

// ── events ─────────────────────────────────────────────────────────────
function renderEvents() {
  const { from } = dayRange(S.day), L = eventsBetween(store.list('events'), from, from + 30 * 864e5);
  $('#tnEv').textContent = L.length ? `(${L.length})` : '';
  $('#evBtns').innerHTML = '<button class="small primary" data-add="event">+ Event</button><button class="small" data-csv="events">CSV</button>';
  $('#events').innerHTML = L.map(e => `<div class="ccard" style="--c:${e.exercise ? '#b18cff' : '#4cc9f0'}"><div class="ch"><div class="am"><b>${e.exercise ? EX : ''}${esc(e.title)}</b><span>${esc(dt(e.start))}${e.end ? ` to ${esc(dt(e.end))}` : ''}${e.location ? ` · ${esc(e.location)}` : ''}${e.attendance ? ` · about ${Number(e.attendance).toLocaleString('en-US')} expected` : ''}</span></div></div>
    ${e.notes ? `<p class="meta">${esc(e.notes)}</p>` : ''}<div class="btns"><button class="small" data-evinc="${e.id}">Make an incident</button><button class="small ghost" data-evedit="${e.id}">Edit</button></div></div>`).join('') || '<p class="hint">No events in the next 30 days. Add fairs, parades, games, races and anything that draws a crowd or closes roads.</p>';
}
function openEvent(ev = null) {
  S.form = 'event'; S.edit = ev?.id || null; const x = ev || { start: `${S.day}T09:00` };
  $('#f-main').innerHTML = `<h3>${ev ? 'Edit event' : 'County event'}</h3><div class="row" style="grid-template-columns:2fr 1fr 1fr"><label>Event<input id="e_title" value="${esc(x.title || '')}" placeholder="County fair"></label><label>Starts<input id="e_s" type="datetime-local" value="${esc(x.start ? localInput(x.start) : '')}"></label><label>Ends<input id="e_e" type="datetime-local" value="${esc(x.end ? localInput(x.end) : '')}"></label></div>
    <div class="row" style="grid-template-columns:2fr 1fr"><label>Location<input id="e_loc" value="${esc(x.location || '')}"></label><label>Expected attendance<input id="e_att" type="number" min="0" step="1" value="${esc(x.attendance ?? '')}"></label></div>
    <label>Notes<input id="e_notes" value="${esc(x.notes || '')}" placeholder="Road closures, organizer contact role, medical tent"></label><label class="clcheck"><input type="checkbox" id="e_ex"${x.exercise ? ' checked' : ''}> This is an exercise</label>
    <div class="btns"><button class="primary" data-save>${ev ? 'Save' : 'Add event'}</button><button class="ghost" data-cancel>Cancel</button>${ev ? '<button class="ghost danger" data-evdel>Remove</button>' : ''}</div>`;
  showForm('#e_title');
}

// ── daily log ──────────────────────────────────────────────────────────
const logs = () => dailyLogOn(store.list('log'), S.day);
function renderLog() {
  const L = logs();
  for (const id of [...S.pick]) if (!L.some(x => x.id === id)) S.pick.delete(id);
  $('#tnLog').textContent = L.length ? `(${L.length})` : '';
  $('#qMode').innerHTML = Object.entries(ACT_MODES).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('');
  $('#logBtns').innerHTML = `<button class="small" data-mkinc${S.pick.size ? '' : ' disabled'}>Make an incident${S.pick.size ? ` from ${S.pick.size}` : ''}</button><a class="btnlink" href="activity.html">My activity</a>`;
  $('#log').innerHTML = L.map(x => `<div class="dylog${x.struck ? ' struck' : ''}"><label class="clcheck"><input type="checkbox" data-pick="${x.id}"${S.pick.has(x.id) ? ' checked' : ''} aria-label="Pick this entry"></label><span class="tm">${esc(hm(x.at))}</span><div><b>${esc(x.from || 'Unknown')}</b>${x.mode && ACT_MODES[x.mode] ? ` <span class="meta">${esc(ACT_MODES[x.mode])}</span>` : ''}<br>${esc(x.text)}</div></div>`).join('') || `<p class="hint">Nothing logged ${isToday() ? 'today' : 'on this day'}. Add a line below, or use Log activity in the header.</p>`;
}
function quickAdd() {
  if (!needMe()) return;
  const text = $('#qText').value.trim(); if (!text) return toast('Say what happened.', true);
  const at = isToday() ? new Date().toISOString() : new Date(`${S.day}T12:00`).toISOString();
  const pos = profile().name.trim().toLowerCase() === me().toLowerCase() ? profile().title : '';
  store.put('log', dailyEntry({ text, mode: $('#qMode').value, at, from: me(), fromPosition: pos }));
  $('#qText').value = ''; toast('Logged as day-to-day.'); renderLog();
}

// ── make an incident ───────────────────────────────────────────────────
function openIncident(src) {
  if (!needMe()) return;
  S.form = 'inc'; S.src = src;
  const ents = src.event ? [] : logs().filter(x => S.pick.has(x.id)), ev = src.event;
  const text = ev ? `${ev.title} ${ev.notes || ''}` : ents.map(x => x.text).join(' ');
  $('#f-main').innerHTML = `<h3>Make an incident</h3><p class="meta">${ev ? `From the event "${esc(ev.title)}".` : `${ents.length} daily log entr${ents.length === 1 ? 'y' : 'ies'} will be copied into the new incident's log, marked as from daily operations. The originals stay in the daily log.`}</p>
    <div class="row" style="grid-template-columns:2fr 1.2fr 1.2fr"><label>Incident name<input id="i_name" value="${esc(ev ? ev.title : '')}" placeholder="FM 148 low-water crossing flooding"></label><label>Type<select id="i_type">${INCIDENT_TYPES.map(t => `<option${t === guessType(text, INCIDENT_TYPES) ? ' selected' : ''}>${t}</option>`).join('')}</select></label><label>Started<input id="i_start" type="datetime-local" value="${esc(localInput(ev ? ev.start : ents[0]?.at || Date.now()))}"></label></div>
    <label>Note for the log (optional)<input id="i_note"></label><label class="clcheck"><input type="checkbox" id="i_ex"${ev?.exercise ? ' checked' : ''}> This is an exercise</label>
    <div class="btns"><button class="primary" data-save>Create incident</button><button class="ghost" data-cancel>Cancel</button></div>`;
  showForm('#i_name');
}
function makeIncident() {
  const src = S.src, ents = src.event ? [] : logs().filter(x => S.pick.has(x.id)), a = agency();
  const { incident, log } = incidentFromDaily({ name: $('#i_name').value, type: $('#i_type').value, startedAt: $('#i_start').value ? new Date($('#i_start').value).toISOString() : '', exercise: $('#i_ex').checked, city: a.city || '', county: a.county || '', state: a.state || '' }, ents, { by: me(), note: $('#i_note').value.trim() });
  const inc = store.put('incidents', src.event ? { ...incident, eventId: src.event.id } : incident);
  store.putMany('log', log.map(l => ({ ...l, incidentId: inc.id })));
  store.saveSettings({ lastIncident: inc.id });
  S.pick.clear(); closeForm(); render();
  toast(`Incident "${esc(inc.name)}" started${inc.exercise ? ' (exercise)' : ''}. <a href="ops.html?incident=${encodeURIComponent(inc.id)}">Open the Incident Log</a>`, false, 9000);
}

// ── forms, CSV, print ──────────────────────────────────────────────────
function showForm(focus) { $('#f-main').classList.remove('hidden'); $('#f-main').scrollIntoView({ block: 'nearest' }); $(focus)?.focus(); }
function closeForm() { $('#f-main').classList.add('hidden'); $('#f-main').innerHTML = ''; S.form = null; S.edit = null; S.src = null; }
function saveForm() {
  if (S.form === 'inc') return makeIncident();
  if (!needMe()) return;
  if (S.form === 'sign') {
    const r = { name: $('#s_name').value.trim(), org: $('#s_org').value.trim(), role: $('#s_role').value, in: $('#s_in').value ? new Date($('#s_in').value).toISOString() : '', out: $('#s_out').value ? new Date($('#s_out').value).toISOString() : '', purpose: $('#s_pur').value.trim() };
    const err = signinProblem(r); if (err) return toast(err, true);
    store.put('eocsignin', { ...(S.edit ? { id: S.edit } : {}), ...r, day: dayOf(r.in), by: me() }); closeForm(); toast('Saved.'); return render();
  }
  if (S.form === 'event') {
    const r = { title: $('#e_title').value.trim(), start: $('#e_s').value ? new Date($('#e_s').value).toISOString() : '', end: $('#e_e').value ? new Date($('#e_e').value).toISOString() : '', location: $('#e_loc').value.trim(), attendance: $('#e_att').value === '' ? '' : +$('#e_att').value, notes: $('#e_notes').value.trim(), exercise: $('#e_ex').checked };
    const err = eventProblem(r); if (err) return toast(err, true);
    store.put('events', { ...(S.edit ? { id: S.edit } : {}), ...r, by: me() }); closeForm(); toast('Saved.'); return render();
  }
}
function exportCsv(which) {
  if (which === 'sign') { const rows = [['Day', 'Name', 'Organization', 'Role', 'Purpose', 'In', 'Out', 'Hours']]; for (const s of signins()) rows.push([s.day, s.name, s.org, SIGNIN_ROLES[s.role] || '', s.purpose, s.in, s.out || '', s.hours ?? '']); return download(`eoc_signin_${S.day}.csv`, csv(rows)); }
  if (which === 'events') { const rows = [['Event', 'Exercise', 'Starts', 'Ends', 'Location', 'Expected attendance', 'Notes']]; for (const e of store.list('events').sort((a, b) => String(a.start).localeCompare(String(b.start)))) rows.push([e.title, e.exercise ? 'yes' : '', e.start, e.end, e.location, e.attendance, e.notes]); return download('county_events.csv', csv(rows)); }
}
function renderPrint() {
  const L = signins(), a = agency(), blank = Math.max(0, 18 - L.length);
  $('#printArea').innerHTML = `<h2>${esc(a.name || 'EOC')} sign-in sheet</h2><p>${esc(new Date(`${S.day}T12:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }))}</p>
    <table><tr><th>Name</th><th>Organization</th><th>Role</th><th>Purpose</th><th>In</th><th>Out</th></tr>${L.map(s => `<tr><td>${esc(s.name)}</td><td>${esc(s.org || '')}</td><td>${esc(SIGNIN_ROLES[s.role] || '')}</td><td>${esc(s.purpose || '')}</td><td>${esc(hm(s.in))}</td><td>${s.out ? esc(hm(s.out)) : ''}</td></tr>`).join('')}${'<tr><td>&nbsp;</td><td></td><td></td><td></td><td></td><td></td></tr>'.repeat(blank)}</table>`;
}

document.addEventListener('click', (e) => {
  const t = e.target, d = t.dataset;
  const add = t.closest('[data-add]')?.dataset.add; if (add) return add === 'sign' ? openSign() : openEvent();
  if (t.closest('[data-save]')) return saveForm();
  if (t.closest('[data-cancel]')) return closeForm();
  const cv = t.closest('[data-csv]')?.dataset.csv; if (cv) return exportCsv(cv);
  if (t.closest('[data-print]')) { document.body.classList.add('dyprint'); window.print(); setTimeout(() => document.body.classList.remove('dyprint'), 500); return; }
  if (t.id === 'qAdd') return quickAdd();
  if (t.closest('[data-mkinc]')) { if (!S.pick.size) return toast('Tick the log entries the incident grew from.', true); return openIncident({}); }
  if (d.evinc) return openIncident({ event: store.get('events', d.evinc) });
  if (d.out) { if (!needMe()) return; store.put('eocsignin', { id: d.out, out: new Date().toISOString() }); return renderSignin(); }
  if (d.sedit) return openSign(store.get('eocsignin', d.sedit));
  if (t.closest('[data-sdel]')) { if (!confirm('Remove this sign-in?')) return; store.remove('eocsignin', S.edit); closeForm(); return render(); }
  if (d.evedit) return openEvent(store.get('events', d.evedit));
  if (t.closest('[data-evdel]')) { if (!confirm('Remove this event?')) return; store.remove('events', S.edit); closeForm(); return render(); }
  if (t.id === 'dToday') { S.day = dayOf(); render(); loadEq(); }
});
document.addEventListener('change', (e) => {
  const t = e.target, d = t.dataset;
  if (t.id === 'day') { S.day = t.value || dayOf(); S.pick.clear(); render(); return loadEq(); }
  if (t.id === 'me') return setCurrentUser(t.value.trim());
  if (d.pick) { if (t.checked) S.pick.add(d.pick); else S.pick.delete(d.pick); return renderLog(); }
});
document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.id === 'qText') { e.preventDefault(); quickAdd(); } });
for (const c of ['log', 'eocsignin', 'events']) store.on(c, () => { if (!S.form && document.activeElement?.id !== 'qText') render(); });
render(); loadEq();
