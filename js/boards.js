// Plays & Boards page: status boards for an incident, plays that set an
// incident up in one step, template packs, and snapshots per Operational Period.
import * as store from './store.js';
import { esc } from './store.js';
import { mountShell } from './shell.js';
import { currentUser, setCurrentUser, directory, positionOf, toRecipient, sendMessage } from './messaging.js';
import { when } from './when.js';
import { periodsOf, currentPeriodOf } from './periods.js';
import { ORG } from './eoc.js';
import { createTask, tasksOf, OPEN, T_STATUS } from './tasks.js';
import { PACKS } from './packs.js';
import { COL_TYPES, cellColor, boardSummary, boardText, boardRows, colsToText, textToCols, tasksToText, textToTasks, packAdds, packInstalled, playPlan, playsFor, cellText } from './boardlib.js';
import { lifelinesNow, LIFELINES, LL_STATUS } from './sitreplib.js';

mountShell({ module: 'boards' });
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const S = { inc: null, tab: 'boards', form: null, edit: null, plan: null };
function toast(msg, err, ms = 4500) { const t = $('#toast'); t.innerHTML = msg; t.classList.toggle('err', !!err); t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), ms); }
const me = () => currentUser();
const needMe = () => { if (me()) return true; toast('Type your name in "You are" first, so the change is credited to you.', true); $('#me').focus(); return false; };
const needInc = () => { if (S.inc) return true; toast('Pick an incident first.', true); return false; };
const incs = () => store.list('incidents').sort((a, b) => (a.status === 'closed') - (b.status === 'closed') || b.updatedAt.localeCompare(a.updatedAt));
const inc = () => S.inc && store.get('incidents', S.inc);
const isEx = () => !!inc()?.exercise;
const now = () => new Date().toISOString();
const pos = () => positionOf(me(), S.inc) || '';
const log = (text, extra = {}) => store.put('log', { incidentId: S.inc, kind: 'action', text, at: now(), from: me() || '', fromPosition: pos(), auto: true, esf: 5, exercise: isEx(), ...extra });
function download(name, rows) { const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`; const u = URL.createObjectURL(new Blob([rows.map(r => r.map(q).join(',')).join('\r\n')], { type: 'text/csv' })); const l = document.createElement('a'); l.href = u; l.download = name; l.click(); setTimeout(() => URL.revokeObjectURL(u), 2000); }
const fileBase = (s) => (s || 'board').replace(/[^\w-]+/g, '_');
let pend = null;
const later = () => { if (pend) return; pend = setTimeout(() => { pend = null; if (!S.form && !document.activeElement?.closest?.('.bdt')) render(); }, 0); };

const tpls = () => store.list('boardtpls').sort((a, b) => a.name.localeCompare(b.name));
const plays = () => store.list('plays');
const boards = () => S.inc ? store.list('boards', b => b.incidentId === S.inc).sort((a, b) => a.createdAt.localeCompare(b.createdAt)) : [];
const rowsOf = (bid) => store.list('boardrows', r => r.boardId === bid).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
const snaps = () => S.inc ? store.list('snapshots', s => s.incidentId === S.inc).sort((a, b) => b.at.localeCompare(a.at)) : [];
const per = () => S.inc ? currentPeriodOf(S.inc) : null;

// ── render ──────────────────────────────────────────────────────────────
function renderTop() {
  const list = incs();
  $('#inc').innerHTML = list.length ? list.map(i => `<option value="${i.id}">${i.exercise ? 'EXERCISE · ' : ''}${esc(i.name || 'Untitled incident')}${i.status === 'closed' ? ' (closed)' : ''}</option>`).join('') : '<option value="">No incidents yet</option>';
  if (!S.inc || !list.some(i => i.id === S.inc)) { const last = store.settings().lastIncident; S.inc = list.some(i => i.id === last) ? last : list.find(i => i.status !== 'closed')?.id || list[0]?.id || null; }
  $('#inc').value = S.inc || '';
  $('#me').value = me() || '';
  $('#dirNames').innerHTML = directory().names.map(n => `<option>${esc(n)}</option>`).join('');
  $('#seatNames').innerHTML = [...new Set(ORG.flatMap(g => g.slots || []))].map(n => `<option>${esc(n)}</option>`).join('');
  $('#exNote').innerHTML = isEx() ? '<p class="ffex"><b>EXERCISE.</b> Boards, plays run and snapshots here belong to this exercise.</p>' : '';
}
function render() { renderTop(); renderBoards(); renderPlays(); renderPacks(); renderSnaps(); }

function cellInput(b, r, c) {
  const v = r.cells?.[c.k], a = `data-row="${r.id}" data-col="${c.k}" aria-label="${esc(c.l)}"`;
  if (c.t === 'select') { const col = cellColor(c, v); return `<select ${a} class="chip"${col ? ` style="color:${col}"` : ''}><option value=""></option>${(c.o || []).map(([x, cc]) => `<option value="${esc(x)}" style="color:${cc}"${x === v ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select>`; }
  if (c.t === 'check') return `<input type="checkbox" ${a}${v ? ' checked' : ''}>`;
  if (c.t === 'num') return `<input type="number" inputmode="decimal" ${a} value="${v ?? ''}">`;
  if (c.t === 'date') { let lv = ''; if (v) { const d = new Date(v); if (!isNaN(d)) lv = new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); } return `<input type="datetime-local" ${a} value="${lv}">`; }
  return `<input ${a} value="${esc(v ?? '')}">`;
}
const sumHTML = (counts) => counts.map(c => `<span style="border-color:${c.color};color:${c.color}">${esc(c.v)} ${c.n}</span>`).join('');
function renderBoards() {
  const B = boards();
  $('#tnBoards').textContent = B.length ? `(${B.length})` : '';
  if (!S.inc) { $('#boards').innerHTML = '<p class="hint">Create an incident on the Incident Log first.</p>'; $('#boardNav').innerHTML = ''; return; }
  $('#boardNav').innerHTML = B.length > 1 ? B.map(b => `<a href="#b-${b.id}">${esc(b.name)} <span class="n">${rowsOf(b.id).length}</span></a>`).join('') : '';
  $('#boards').innerHTML = B.map(b => { const R = rowsOf(b.id), { counts } = boardSummary(b, R);
    return `<div class="bdb" id="b-${b.id}" data-b="${b.id}"><h3>${esc(b.name)}${b.exercise ? ' <span class="ex">EX</span>' : ''}<span class="btns"><button class="small primary-soft" data-ba="row">+ Row</button><button class="small" data-ba="snap" title="Freeze a copy for this Operational Period">Snapshot</button><button class="small" data-ba="print">Print</button><button class="small" data-ba="csv">CSV</button><button class="small ghost" data-ba="edit">Edit</button></span></h3>
      ${b.why ? `<p class="hint">${esc(b.why)}</p>` : ''}<div class="sum">${sumHTML(counts)}</div>
      <div class="bdscroll"><table class="bdt"><tr>${b.cols.map(c => `<th>${esc(c.l)}</th>`).join('')}<th></th></tr>${R.map(r => `<tr>${b.cols.map(c => `<td>${cellInput(b, r, c)}</td>`).join('')}<td class="x"><button data-delrow="${r.id}" title="Remove row" aria-label="Remove row">✕</button></td></tr>`).join('') || `<tr><td colspan="${b.cols.length + 1}" class="hint">No rows yet. + Row adds one.</td></tr>`}</table></div></div>`; }).join('') || '<p class="hint">No boards on this incident. Add one, or run a play.</p>';
}
function renderPlays() {
  const type = inc()?.type || '', P = playsFor(plays(), type), T = tpls();
  $('#tnPlays').textContent = P.length ? `(${P.length})` : '';
  $('#plays').innerHTML = P.map(p => { const fits = (p.types || []).includes(type), plan = S.plan === p.id && S.inc ? playPlan(p, { tpls: T, boards: boards(), period: per() }) : null;
    return `<div class="ccard" style="--c:${fits ? '#4cc9f0' : '#3a4a5e'}" data-p="${p.id}"><div class="ch"><div class="am"><b>${esc(p.name)}</b><span>${(p.types || []).map(esc).join(', ') || 'Any incident'}${p.pack ? ` · ${esc(PACKS[p.pack]?.name || p.pack)} pack` : ''} · ${(p.tasks || []).length} tasks, ${(p.boards || []).length} boards, ${(p.objectives || []).length} objectives</span></div>${fits ? '<span class="ast" style="border-color:#4cc9f0;color:#4cc9f0">Fits this incident</span>' : ''}</div>
      ${p.why ? `<p class="hint">${esc(p.why)}</p>` : ''}
      ${plan ? `<div class="bdplan"><b>Running it will:</b><ul>${plan.tasks.map(x => `<li>Task to ${esc(x.to)}: ${esc(x.t)}${x.due != null ? `, due in ${x.due >= 60 ? `${Math.round(x.due / 60 * 10) / 10} hours` : `${x.due} minutes`}` : ''}${x.pri !== 'normal' ? ` (${x.pri})` : ''}</li>`).join('')}${plan.boards.map(t => `<li>Open the ${esc(t.name)} board</li>`).join('')}${plan.skipped.map(t => `<li>${esc(t.name)} board already open; left as is</li>`).join('')}${plan.objectives.map(o => `<li>Objective: ${esc(o)}</li>`).join('')}${plan.alert ? `<li>Message ${esc(plan.alert.to.join(', '))}</li>` : ''}<li>Log that the play ran</li></ul>${per() ? '' : '<p class="esfno">This incident has no Operational Period yet. Start one on the Incident Log first.</p>'}
        <div class="btns"><button class="small primary" data-pa="go"${per() ? '' : ' disabled'}>Run it now</button><button class="small ghost" data-pa="cancel">Cancel</button></div></div>` : ''}
      <div class="btns">${plan ? '' : '<button class="small primary-soft" data-pa="plan">Run on this incident…</button>'}<button class="small" data-pa="edit">Edit</button><button class="small ghost" data-pa="copy">Copy</button></div></div>`; }).join('') || '<p class="hint">No plays yet. Install a template pack, or write one.</p>';
  $('#tpls').innerHTML = T.length ? `<table class="cltab"><tr><th>Template</th><th>Columns</th><th class="hide-s">Pack</th><th></th></tr>${T.map(t => `<tr><td>${esc(t.name)}</td><td>${esc(t.cols.map(c => c.l).join(', '))}</td><td class="hide-s">${esc(PACKS[t.pack]?.name || '')}</td><td><button class="small ghost" data-te="${t.id}">Edit</button></td></tr>`).join('')}</table>` : '<p class="hint">No templates yet.</p>';
  if (S.ran && S.ran.inc === S.inc) $('#plays').insertAdjacentHTML('afterbegin', `<div class="clsec" style="border-left:3px solid #2ee6a6;margin-bottom:10px"><p><b>Play ran.</b> To call people in as well, start a callout in Readiness: it opens with this play's name filled in, you pick who to send it to, and nothing is sent until you do.</p><div class="btns"><a class="small btnlink primary" href="${esc(S.ran.url)}" data-ranlink>Start a callout in Readiness</a><button class="small ghost" data-randone>Dismiss</button></div></div>`);
}
function renderPacks() {
  const lib = { tpls: store.list('boardtpls'), plays: store.list('plays') };
  $('#packs').innerHTML = Object.entries(PACKS).map(([k, P]) => { const done = packInstalled(k, lib);
    return `<div class="ccard" style="--c:${done ? '#2ee6a6' : '#4cc9f0'}"><h4>${P.icon} ${esc(P.name)}</h4><ul>${P.plays.map(p => `<li>Play: ${esc(p.name)}</li>`).join('')}<li>Boards: ${[...new Set([...P.boards, ...P.plays.flatMap(p => p.boards)])].length}</li></ul>
      <div class="btns">${done ? '<span class="ast" style="border-color:#2ee6a6;color:#2ee6a6">Installed</span>' : `<button class="small primary-soft" data-pack="${k}">Install</button>`}</div></div>`; }).join('');
}
function renderSnaps() {
  const X = snaps(); $('#tnSnaps').textContent = X.length ? `(${X.length})` : '';
  $('#snaps').innerHTML = !S.inc ? '<p class="hint">Pick an incident.</p>' : X.map(s => `<div class="ccard" style="--c:#4cc9f0" data-s="${s.id}"><div class="ch"><div class="am"><b>${esc(s.title)}</b><span>${s.periodN ? `Operational Period ${s.periodN} · ` : ''}${esc(when(s.at))}${s.by ? ` · ${esc(s.by)}` : ''}</span></div>${s.exercise ? '<span class="ex">EX</span>' : ''}<button class="small" data-sprint="${s.id}">Print</button>${s.table ? `<button class="small ghost" data-scsv="${s.id}">CSV</button>` : ''}</div></div>`).join('') || '<p class="hint">No snapshots yet.</p>';
}

// ── forms ───────────────────────────────────────────────────────────────
const save = (t, del) => `<div class="btns"><button class="primary" data-save>${t}</button><button class="ghost" data-cancel>Cancel</button>${del ? '<button class="small ghost danger" data-del>Remove</button>' : ''}</div>`;
function openForm(kind, rec = null) {
  if (kind === 'board' && !needInc()) return;
  if (!needMe()) return;
  closeForm(); S.form = kind; S.edit = rec?.id || null;
  const f = $(`#f-${kind}`); f.classList.remove('hidden'); const r = rec || {};
  const colHelp = `<p class="hint">One column per line: <code>Label | type | Choice:color, Choice:color</code>. Types: ${Object.entries(COL_TYPES).map(([k, l]) => `<code>${k}</code> ${esc(l.toLowerCase())}`).join(', ')}. Colors: green, yellow, orange, red, blue, gray.</p>`;
  if (kind === 'board') f.innerHTML = `<h3>${rec ? 'Edit board' : 'New board'}</h3>${rec ? '' : `<label>From a template<select id="b_tpl"><option value="">Blank board</option>${tpls().map(t => `<option value="${t.id}">${esc(t.name)}</option>`).join('')}</select></label>`}
    <label>Name<input id="b_name" value="${esc(r.name || '')}" placeholder="Shelters"></label><label>Columns<textarea id="b_cols" rows="6" class="mono">${esc(colsToText(r.cols || [{ l: 'Item', t: 'text' }, { l: 'Status', t: 'select', o: [['OK', '#2ee6a6'], ['Watch', '#ffd166'], ['Problem', '#ff3b5c']] }, { l: 'Notes', t: 'text' }]))}</textarea></label>${colHelp}${save(rec ? 'Save' : 'Add board', !!rec)}`;
  else if (kind === 'tpl') f.innerHTML = `<h3>${rec ? 'Edit template' : 'New board template'}</h3><label>Name<input id="t_name" value="${esc(r.name || '')}"></label><label>What it is for<input id="t_why" value="${esc(r.why || '')}"></label><label>Columns<textarea id="t_cols" rows="6" class="mono">${esc(colsToText(r.cols || []))}</textarea></label>${colHelp}${save(rec ? 'Save' : 'Add template', !!rec)}`;
  else if (kind === 'play') f.innerHTML = `<h3>${rec ? 'Edit play' : 'New play'}</h3>
    <div class="row"><label>Name<input id="p_name" value="${esc(r.name || '')}"></label><label>Incident types (comma separated)<input id="p_types" value="${esc((r.types || []).join(', '))}" placeholder="Flood, Severe weather"></label></div>
    <label>When to run it<input id="p_why" value="${esc(r.why || '')}"></label>
    <label>Tasks, one per line: <code>Position | task | urgent, high or normal | due in minutes</code><textarea id="p_tasks" rows="6" class="mono">${esc(tasksToText(r.tasks || []))}</textarea></label>
    <label>Objectives, one per line<textarea id="p_obj" rows="3">${esc((r.objectives || []).join('\n'))}</textarea></label>
    <fieldset class="clcheck"><legend>Boards to open</legend>${tpls().map(t => `<label><input type="checkbox" data-pb="${esc(t.src || t.id)}"${(r.boards || []).includes(t.src || t.id) ? ' checked' : ''}> ${esc(t.name)}</label>`).join('') || '<span class="hint">No templates yet.</span>'}</fieldset>
    <div class="row"><label>Message these positions (comma separated)<input id="p_to" list="seatNames" value="${esc((r.alert?.to || []).join(', '))}"></label><label>Message<input id="p_msg" value="${esc(r.alert?.text || '')}" placeholder="Play started. Check your tasks."></label></div>${save(rec ? 'Save' : 'Add play', !!rec)}`;
  f.querySelector('input, select, textarea')?.focus();
}
function closeForm() { for (const k of ['board', 'tpl', 'play']) { $(`#f-${k}`).classList.add('hidden'); $(`#f-${k}`).innerHTML = ''; } S.form = null; S.edit = null; }
function saveForm() {
  const val = (id) => $(`#${id}`)?.value.trim() ?? '';
  if (S.form === 'board') {
    const old = S.edit ? store.get('boards', S.edit) : null, cols = textToCols(val('b_cols'), old?.cols || []);
    if (!val('b_name')) return toast('Name the board.', true); if (!cols.length) return toast('Give it at least one column.', true);
    if (old) store.put('boards', { id: old.id, name: val('b_name'), cols });
    else { const t = val('b_tpl') ? store.get('boardtpls', val('b_tpl')) : null; openBoard({ name: val('b_name'), cols, why: t?.why || '', tplSrc: t ? (t.src || t.id) : null, rows: t?.rows || [] }); }
  } else if (S.form === 'tpl') {
    const old = S.edit ? store.get('boardtpls', S.edit) : null, cols = textToCols(val('t_cols'), old?.cols || []);
    if (!val('t_name') || !cols.length) return toast('Give the template a name and at least one column.', true);
    store.put('boardtpls', { ...(old ? { id: old.id } : { src: '' }), name: val('t_name'), why: val('t_why'), cols });
  } else if (S.form === 'play') {
    if (!val('p_name')) return toast('Name the play.', true);
    const rec = { name: val('p_name'), types: val('p_types').split(',').map(s => s.trim()).filter(Boolean), why: val('p_why'), tasks: textToTasks($('#p_tasks').value), objectives: $('#p_obj').value.split('\n').map(s => s.trim()).filter(Boolean), boards: $$('[data-pb]').filter(x => x.checked).map(x => x.dataset.pb), alert: val('p_to') ? { to: val('p_to').split(',').map(s => s.trim()).filter(Boolean), text: val('p_msg') || 'Play started. Check your tasks.' } : null };
    store.put('plays', S.edit ? { id: S.edit, ...rec } : { src: '', ...rec });
  }
  closeForm(); render();
}
function openBoard({ name, cols, why = '', tplSrc = null, rows = [] }) {
  const b = store.put('boards', { incidentId: S.inc, name, cols, why, tplSrc, exercise: isEx(), by: me() });
  for (const cells of rows) store.put('boardrows', { incidentId: S.inc, boardId: b.id, cells: { ...cells }, by: me(), exercise: isEx() });
  log(`Status board opened: ${name}.`, { boardId: b.id });
  return b;
}

// ── plays ───────────────────────────────────────────────────────────────
/** Readiness link that opens a callout form prefilled for this play. Nothing is sent from here. */
function calloutUrl(playName, incident, incId) {
  const q = new URLSearchParams({ callout: 'new', title: `${playName}: ${incident?.name || 'Incident'}`, incident: incId || '' });
  if (incident?.exercise) q.set('exercise', '1');
  q.set('groups', '');
  return `readiness.html?${q.toString()}`;
}
function runPlay(p) {
  const P = per(); if (!P) return toast('Start an Operational Period on the Incident Log first.', true);
  const plan = playPlan(p, { tpls: tpls(), boards: boards(), period: P }), errs = [];
  let made = 0;
  for (const x of plan.tasks) {
    try { createTask({ incidentId: S.inc, title: x.t, detail: `From the play "${p.name}".`, priority: x.pri || 'normal', due: x.dueAt, to: toRecipient(x.to, S.inc, P.id) }, me()); made++; } catch (err) { errs.push(`${x.t}: ${err.message}`); }
  }
  for (const t of plan.boards) openBoard({ name: t.name, cols: t.cols, why: t.why, tplSrc: t.src || t.id, rows: t.rows || [] });
  if (plan.objectives.length) store.put('periods', { id: P.id, objectives: [...(P.objectives || []), ...plan.objectives] });
  if (plan.alert) { try { sendMessage({ from: me(), recipients: plan.alert.to.map(x => toRecipient(x, S.inc, P.id)), subject: `Play: ${p.name}`, text: `${plan.alert.text}\n${made} tasks given, ${plan.boards.length} boards opened.`, incidentId: S.inc }); } catch (err) { errs.push(`Message: ${err.message}`); } }
  store.put('playruns', { incidentId: S.inc, playId: p.id, name: p.name, at: now(), by: me(), tasks: made, boards: plan.boards.length, objectives: plan.objectives.length, exercise: isEx() });
  log(`Play run: ${p.name}. ${made} tasks given, ${plan.boards.length} boards opened, ${plan.objectives.length} objectives added for Operational Period ${P.n}.`, { kind: 'decision' });
  S.ran = { inc: S.inc, url: calloutUrl(p.name, inc(), S.inc) };
  S.plan = null; render();
  toast(errs.length ? `Ran with problems: ${esc(errs.join('; '))}` : `Play run: ${made} tasks, ${plan.boards.length} boards, ${plan.objectives.length} objectives.`, !!errs.length, 7000);
}

// ── snapshots ──────────────────────────────────────────────────────────
function snapBoard(b) {
  const P = per(), R = rowsOf(b.id);
  return store.put('snapshots', { incidentId: S.inc, periodId: P?.id || null, periodN: P?.n || null, kind: 'board', boardId: b.id, title: `${b.name}${P ? `, Operational Period ${P.n}` : ''}`, text: boardText(b, R, { incident: inc(), period: P }), table: boardRows(b, R), at: now(), by: me(), exercise: isEx() });
}
function snapAll() {
  const P = per(), i = inc(), L = [`SNAPSHOT: ${i.name}${i.exercise ? ' (EXERCISE)' : ''}`, P ? `Operational Period ${P.n}: ${when(P.start)} to ${when(P.end)}` : '', `Taken ${when(now())} by ${me()}`, ''];
  if (P?.objectives?.length) { L.push('OBJECTIVES'); P.objectives.forEach((o, n) => L.push(`${n + 1}. ${o}`)); L.push(''); }
  const sr = store.list('sitreps', r => r.incidentId === S.inc && r.periodId === (P?.id || 'none')).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  if (sr?.summary) { L.push('SITUATION'); L.push(sr.summary); L.push(''); }
  const ll = lifelinesNow(store.list('lifelines', r => r.incidentId === S.inc));
  if (Object.keys(ll).length) { L.push('COMMUNITY LIFELINES'); for (const [k, x] of Object.entries(LIFELINES)) L.push(`${x.label}: ${(LL_STATUS[ll[k]?.status] || LL_STATUS.unknown).label}${ll[k]?.note ? `. ${ll[k].note}` : ''}`); L.push(''); }
  const T = tasksOf(S.inc).filter(t => OPEN.includes(t.status));
  L.push(`OPEN TASKS (${T.length})`); for (const t of T.sort((a, b) => (a.code || '').localeCompare(b.code || '', undefined, { numeric: true }))) L.push(`${t.code} ${t.title} (${T_STATUS[t.status].label}${t.due ? `, due ${when(t.due)}` : ''})`); L.push('');
  for (const b of boards()) { L.push(boardText(b, rowsOf(b.id), { bare: true })); L.push(''); }
  const s = store.put('snapshots', { incidentId: S.inc, periodId: P?.id || null, periodN: P?.n || null, kind: 'period', title: `Everything${P ? `, Operational Period ${P.n}` : ''}`, text: L.filter((x, n) => x !== '' || L[n - 1] !== '').join('\n'), at: now(), by: me(), exercise: isEx() });
  log(`Snapshot taken of the whole incident${P ? ` for Operational Period ${P.n}` : ''}.`, { snapshotId: s.id });
  return s;
}
function printSnap(s) {
  const w = window.open('', '_blank'); if (!w) return toast('Allow pop-ups to print.', true);
  const tbl = s.table ? `<table>${s.table.map((r, n) => `<tr>${r.map(c => n ? `<td>${esc(c)}</td>` : `<th>${esc(c)}</th>`).join('')}</tr>`).join('')}</table>` : '';
  w.document.write(`<!doctype html><title>${esc(s.title)}</title><style>body{font:13px/1.5 Inter,Arial,sans-serif;max-width:900px;margin:24px auto;padding:0 16px;color:#111}pre{white-space:pre-wrap;font:inherit}table{border-collapse:collapse;width:100%;margin-top:12px}td,th{border:1px solid #999;padding:3px 6px;text-align:left;font-size:12px}</style><body><pre>${esc(s.kind === 'board' ? s.text.split('\n\n')[0] : s.text)}</pre>${tbl}<p style="font-size:11px;color:#555">Snapshot ${esc(when(s.at))}${s.by ? `, ${esc(s.by)}` : ''}. This copy does not change.</p></body>`); w.document.close();
}

// ── events ──────────────────────────────────────────────────────────────
function setTab(t) { S.tab = t; $$('[role=tab][data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === t)); $$('.pwtab').forEach(s => s.classList.toggle('hidden', s.id !== `tab-${t}`)); try { localStorage.setItem('emt:boardsTab', t); } catch { /* none */ } }
$('#inc').addEventListener('change', (e) => { S.inc = e.target.value || null; S.plan = null; closeForm(); if (S.inc) store.saveSettings({ lastIncident: S.inc }); const u = new URL(location.href); if (S.inc) u.searchParams.set('incident', S.inc); history.replaceState(null, '', u); render(); });
$('#me').addEventListener('change', (e) => setCurrentUser(e.target.value.trim()));
document.addEventListener('change', (e) => {
  if (e.target.id === 'b_tpl') { const t = store.get('boardtpls', e.target.value); if (t) { $('#b_name').value = t.name; $('#b_cols').value = colsToText(t.cols); } return; }
  const d = e.target.dataset; if (!d.row) return;
  if (!needMe()) { renderBoards(); return; }
  const r = store.get('boardrows', d.row), b = store.get('boards', r.boardId), c = b.cols.find(x => x.k === d.col);
  let v = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
  if (c.t === 'num') v = v === '' ? null : +v; if (c.t === 'date') v = v ? new Date(v).toISOString() : null;
  store.put('boardrows', { id: r.id, cells: { ...r.cells, [c.k]: v }, by: me() });
  if (c.t === 'select') { const col = cellColor(c, v); e.target.style.color = col || ''; const sm = e.target.closest('.bdb')?.querySelector('.sum'); if (sm) sm.innerHTML = sumHTML(boardSummary(b, rowsOf(b.id)).counts); const first = b.cols[0]; if (v) log(`${b.name}: ${cellText(first, r.cells?.[first.k]) || 'row'} ${c.l.toLowerCase()} set to ${v}.`, { boardId: b.id }); }
});
document.addEventListener('click', (e) => {
  const tb = e.target.closest('[role=tab][data-tab]'); if (tb) return setTab(tb.dataset.tab);
  if (e.target.closest('[data-randone]')) { S.ran = null; return render(); }
  if (e.target.closest('[data-ranlink]')) return;
  const add = e.target.closest('[data-add]')?.dataset.add; if (add) return openForm(add);
  if (e.target.closest('[data-save]')) return saveForm();
  if (e.target.closest('[data-cancel]')) return closeForm();
  if (e.target.closest('[data-del]')) {
    if (!confirm('Remove it?')) return;
    const col = { board: 'boards', tpl: 'boardtpls', play: 'plays' }[S.form]; store.put(col, { id: S.edit, deletedAt: now() });
    if (S.form === 'board') log(`Status board removed: ${store.get('boards', S.edit)?.name || ''}.`);
    closeForm(); render(); return;
  }
  const ba = e.target.closest('[data-ba]')?.dataset.ba;
  if (ba) { const b = store.get('boards', e.target.closest('[data-b]').dataset.b);
    if (ba === 'row') { if (!needMe()) return; const r = store.put('boardrows', { incidentId: S.inc, boardId: b.id, cells: {}, by: me(), exercise: isEx() }); renderBoards(); $(`[data-row="${r.id}"]`)?.focus(); return; }
    if (ba === 'edit') return openForm('board', b);
    if (ba === 'csv') return download(`${fileBase(inc()?.name)}_${fileBase(b.name)}.csv`, boardRows(b, rowsOf(b.id)));
    if (ba === 'print') return printSnap({ title: b.name, kind: 'board', text: boardText(b, rowsOf(b.id), { incident: inc(), period: per() }), table: boardRows(b, rowsOf(b.id)), at: now(), by: me() });
    if (ba === 'snap') { if (!needMe()) return; const s = snapBoard(b); log(`Snapshot of ${b.name}${s.periodN ? ` for Operational Period ${s.periodN}` : ''}.`, { snapshotId: s.id }); toast('Snapshot saved under Snapshots.'); render(); return; } }
  const dr = e.target.closest('[data-delrow]')?.dataset.delrow; if (dr) { if (confirm('Remove this row?')) { store.put('boardrows', { id: dr, deletedAt: now() }); renderBoards(); } return; }
  const pa = e.target.closest('[data-pa]')?.dataset.pa;
  if (pa) { const p = store.get('plays', e.target.closest('[data-p]').dataset.p);
    if (pa === 'plan') { if (!needInc() || !needMe()) return; S.plan = p.id; renderPlays(); return; }
    if (pa === 'cancel') { S.plan = null; renderPlays(); return; }
    if (pa === 'go') return runPlay(p);
    if (pa === 'edit') return openForm('play', p);
    if (pa === 'copy') { const { id, createdAt, updatedAt, src, ...rest } = p; store.put('plays', { ...rest, src: '', name: `${p.name} (copy)` }); render(); return; } }
  const te = e.target.closest('[data-te]')?.dataset.te; if (te) return openForm('tpl', store.get('boardtpls', te));
  const pk = e.target.closest('[data-pack]')?.dataset.pack;
  if (pk) { const a = packAdds(pk, { tpls: store.list('boardtpls'), plays: store.list('plays') }); for (const t of a.tpls) store.put('boardtpls', t); for (const p of a.plays) store.put('plays', p); toast(`${esc(PACKS[pk].name)}: added ${a.plays.length} plays and ${a.tpls.length} board templates.`); render(); return; }
  if (e.target.id === 'bSnapAll') { if (!needInc() || !needMe()) return; snapAll(); toast('Snapshot saved.'); render(); return; }
  const sp = e.target.closest('[data-sprint]')?.dataset.sprint; if (sp) return printSnap(store.get('snapshots', sp));
  const sc = e.target.closest('[data-scsv]')?.dataset.scsv; if (sc) { const s = store.get('snapshots', sc); return download(`${fileBase(s.title)}.csv`, s.table); }
});
for (const c of ['boards', 'boardrows', 'boardtpls', 'plays', 'snapshots', 'incidents', 'periods']) store.on(c, () => later());

// ── start ───────────────────────────────────────────────────────────────
S.inc = new URLSearchParams(location.search).get('incident') || null;
try { const t = localStorage.getItem('emt:boardsTab'); if (['boards', 'plays', 'packs', 'snaps'].includes(t)) setTab(t); } catch { /* none */ }
render();
