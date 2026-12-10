// Situation Report page (ESF 5): significant events, Community Lifelines, the
// compiled situation report for each Operational Period, and declarations
// with the TDEM-147 officials list and the DSO worksheet.
import * as store from './store.js';
import { esc } from './store.js';
import { mountShell } from './shell.js';
import { currentUser, setCurrentUser, directory, positionOf } from './messaging.js';
import { when, localInput, toUTC } from './when.js';
import { periodsOf, currentPeriodOf } from './periods.js';
import { current as eocNow, levelText } from './eocstatus.js';
import { agency } from './agency.js';
import { ESFS } from './esf.js';
import { opsItems } from './salib.js';
import { outageNow } from './energylib.js';
import { isOpen, starOpen, isStar } from './requests.js';
import {
  SIG_STATUS, sigOf, sigPending, sigApproved, LIFELINES, LL_STATUS, indicators, lifelinesNow,
  DECL_KINDS, SIT_FIELDS, boardSuggests, declEnds, declActive, hoursLeft, expiring, ROLES_147, dsoFigures, dsoText, esfReports, SR_STATUS, sitrepText,
} from './sitreplib.js';

mountShell({ module: 'sitrep' });
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const S = { inc: null, tab: 'sig', per: null, sigPer: 'cur', form: null, edit: null };
function toast(msg, err, ms = 4500) { const t = $('#toast'); t.innerHTML = msg; t.classList.toggle('err', !!err); t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), ms); }
const me = () => currentUser();
const needMe = () => { if (me()) return true; toast('Type your name in "You are" first, so the entry is credited to you.', true); $('#me').focus(); return false; };
const needInc = () => { if (S.inc) return true; toast('Pick an incident first.', true); return false; };
const incs = () => store.list('incidents').sort((a, b) => (a.status === 'closed') - (b.status === 'closed') || b.updatedAt.localeCompare(a.updatedAt));
const inc = () => S.inc && store.get('incidents', S.inc);
const isEx = () => !!inc()?.exercise;
const now = () => new Date().toISOString();
const pos = () => positionOf(me(), S.inc) || '';
function log(text, extra = {}) { store.put('log', { incidentId: S.inc, kind: 'action', text, at: now(), from: me() || '', fromPosition: pos(), auto: true, esf: 5, exercise: isEx(), ...extra }); }
const pill = (c, l) => `<span class="ast" style="border-color:${c};color:${c}">${esc(l)}</span>`;
function download(name, rows) { const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`; const u = URL.createObjectURL(new Blob([rows.map(r => r.map(q).join(',')).join('\r\n')], { type: 'text/csv' })); const l = document.createElement('a'); l.href = u; l.download = name; l.click(); setTimeout(() => URL.revokeObjectURL(u), 2000); }
const fileBase = () => (inc()?.name || 'sitrep').replace(/[^\w-]+/g, '_');
let pend = null;
const later = () => { if (pend) return; pend = setTimeout(() => { pend = null; if (!S.form) render(); }, 0); };

// ── data ────────────────────────────────────────────────────────────────
const mine = (col) => S.inc ? store.list(col, r => r.incidentId === S.inc) : [];
const logs = () => mine('log');
const periods = () => S.inc ? periodsOf(S.inc) : [];
const perOf = () => periods().find(p => p.id === S.per) || (S.inc ? currentPeriodOf(S.inc) : null);
const winOf = (p) => p ? { from: Date.parse(p.start), to: Date.parse(p.end) } : { from: 0, to: Infinity };
const decls = () => mine('declarations').sort((a, b) => (b.signedAt || '').localeCompare(a.signedAt || ''));
const sitreps = () => mine('sitreps').sort((a, b) => (b.n || 0) - (a.n || 0));
const draftOf = (p) => sitreps().find(r => r.periodId === (p?.id || 'none') && r.status !== 'issued') || null;
const llNow = () => lifelinesNow(mine('lifelines'));
const DASH_COLS = ['areas', 'closures', 'rides', 'commsys', 'pwsites', 'pwinsp', 'debrissites', 'debrisloads', 'reports', 'requests', 'firedepts', 'firestatus', 'firemutual', 'hospitals', 'hospstatus', 'medfacs', 'medfacstatus', 'mciscenes', 'mcitransports', 'phactions', 'sarreqs', 'sarteams', 'hzreleases', 'hzreadings', 'hzentries', 'agsites', 'agintake', 'agcalls', 'agdamage', 'agactions', 'utilities', 'enoutages', 'enfacs', 'engens', 'engas', 'pspoints', 'pscurfews', 'pssec', 'psunits', 'bizsites', 'bizlife', 'bizsupply', 'bizecon'];
function dashItems() {
  const i = inc(); if (!i) return [];
  const data = { incidents: [{ ...i, status: i.status === 'closed' ? 'active' : i.status }] };
  for (const c of DASH_COLS) data[c] = store.list(c);
  try { return opsItems(data); } catch (err) { console.warn('dashboard items', err); return []; }
}
function reqSummary() { const R = mine('requests'), O = R.filter(isOpen); return { open: O.length, urgent: O.filter(r => r.priority === 'urgent').length, star: R.filter(isStar).length, starOpen: R.filter(starOpen).length }; }

// ── render ──────────────────────────────────────────────────────────────
function renderTop() {
  const list = incs();
  $('#inc').innerHTML = list.length ? list.map(i => `<option value="${i.id}">${i.exercise ? 'EXERCISE · ' : ''}${esc(i.name || 'Untitled incident')}${i.status === 'closed' ? ' (closed)' : ''}</option>`).join('') : '<option value="">No incidents yet</option>';
  if (!S.inc || !list.some(i => i.id === S.inc)) S.inc = store.settings().lastIncident && list.some(i => i.id === store.settings().lastIncident) ? store.settings().lastIncident : list.find(i => i.status !== 'closed')?.id || list[0]?.id || null;
  $('#inc').value = S.inc || '';
  $('#me').value = me() || '';
  $('#dirNames').innerHTML = directory().names.map(n => `<option>${esc(n)}</option>`).join('');
  $('#lnOps').href = `ops.html${S.inc ? `?incident=${S.inc}` : ''}`;
  for (const a of $$('#lnDecl, #lnDecl2')) a.href = `declarations.html${S.inc ? `?incident=${S.inc}` : ''}`;
  $('#exNote').innerHTML = isEx() ? '<p class="ffex"><b>EXERCISE.</b> Everything here belongs to this exercise.</p>' : '';
  const P = periods(), opt = P.map(p => `<option value="${p.id}">Operational Period ${p.n}: ${esc(when(p.start))} to ${esc(when(p.end))}</option>`).join('');
  if (!P.some(p => p.id === S.per)) S.per = (S.inc && currentPeriodOf(S.inc)?.id) || null;
  $('#per').innerHTML = opt || '<option value="">Whole incident (no Operational Periods yet)</option>'; $('#per').value = S.per || '';
  $('#sigPer').innerHTML = `<option value="cur">This Operational Period</option><option value="all">Whole incident</option>`; $('#sigPer').value = S.sigPer;
}
function render() {
  renderTop(); renderOfficials();
  if (!S.inc) { for (const id of ['#pending', '#approved', '#lifelines', '#esfTab', '#issued', '#decls', '#repState']) $(id).innerHTML = '<p class="hint">Create an incident on the Incident Log first.</p>'; $('#srAlert').innerHTML = ''; return; }
  renderAlert(); renderSig(); renderLife(); renderRep(); renderDecl();
}
function renderAlert() {
  const L = [], t = Date.now();
  for (const d of decls().filter(d => expiring(d, t))) L.push(`<span>${esc(DECL_KINDS[d.kind].label)} lapses in ${hoursLeft(d, t)} hours (${esc(when(declEnds(d)))}) unless it is continued</span>`);
  const p = sigPending(logs()).length; if (p) L.push(`<span class="w">${p} significant ${p === 1 ? 'event' : 'events'} awaiting approval</span>`);
  $('#srAlert').innerHTML = L.length ? `<div class="srbar">${L.join('')}</div>` : '';
}
function renderSig() {
  const P = sigPending(logs()).sort((a, b) => a.at.localeCompare(b.at)), R = sigOf(logs()).filter(x => x.sig === 'returned');
  $('#tnSig').textContent = P.length ? `(${P.length})` : '';
  $('#pending').innerHTML = [...P, ...R].map(x => `<div class="ccard" style="--c:${SIG_STATUS[x.sig].color}" data-id="${x.id}"><div class="ch"><div class="am"><b>${esc(x.text)}</b><span>${esc(when(x.at))}${x.from ? ` · ${esc(x.from)}${x.fromPosition ? `, ${esc(x.fromPosition)}` : ''}` : ''}${x.sigNote ? ` · returned: ${esc(x.sigNote)}` : ''}</span></div>${x.exercise ? '<span class="ex">EX</span>' : ''}${pill(SIG_STATUS[x.sig].color, SIG_STATUS[x.sig].label)}</div>
    <div class="btns"><button class="small primary-soft" data-sig="approve">Approve</button>${x.sig === 'pending' ? '<button class="small ghost" data-sig="return">Return</button>' : ''}<button class="small ghost" data-sig="unkey">Not significant</button></div></div>`).join('') || '<p class="hint">Nothing waiting.</p>';
  const w = S.sigPer === 'cur' ? winOf(perOf()) : { from: 0, to: Infinity }, A = sigApproved(logs(), w).reverse();
  $('#approved').innerHTML = A.map(x => `<div class="ccard" style="--c:#2ee6a6" data-id="${x.id}"><div class="ch"><div class="am"><b>${esc(x.text)}</b><span>${esc(when(x.at))}${x.from ? ` · ${esc(x.from)}` : ''} · approved by ${esc(x.sigBy || '')}</span></div>${x.exercise ? '<span class="ex">EX</span>' : ''}<button class="small ghost" data-sig="pending">Undo</button></div></div>`).join('') || '<p class="hint">None approved yet.</p>';
}
function renderLife() {
  const ind = indicators(dashItems()), cur = llNow();
  const unstable = Object.keys(LIFELINES).filter(k => cur[k]?.status === 'unstable').length;
  $('#tnLife').textContent = unstable ? `(${unstable} unstable)` : '';
  $('#lifelines').innerHTML = `<div class="srll">${Object.entries(LIFELINES).map(([k, L]) => { const c = cur[k], st = LL_STATUS[c?.status] || LL_STATUS.unknown, I = ind[k], sg = LL_STATUS[I.suggest];
    return `<div class="ccard" style="--c:${st.color}" data-ll="${k}"><div class="ch"><div class="am"><b>${L.icon} ${esc(L.label)}</b><span>${esc(L.parts)}</span></div><select data-lls="${k}" aria-label="Status of ${esc(L.label)}">${Object.entries(LL_STATUS).map(([s, x]) => `<option value="${s}"${s === (c?.status || 'unknown') ? ' selected' : ''}>${esc(x.label)}</option>`).join('')}</select></div>
      <input data-lln="${k}" value="${esc(c?.note || '')}" placeholder="Note: what is down, what is being done" aria-label="Note for ${esc(L.label)}" style="width:100%;margin-top:6px">
      ${I.items.length ? `<ul>${I.items.slice(0, 5).map(i => `<li>${i.exercise ? '<b>EX</b> ' : ''}${esc(i.title)}</li>`).join('')}${I.items.length > 5 ? `<li>and ${I.items.length - 5} more</li>` : ''}</ul>` : ''}
      <div class="sug">Boards suggest: <b style="color:${sg.color}">${esc(sg.label)}</b>${I.items.length ? '' : ' (nothing reported)'}${c ? ` · set ${esc(when(c.at))} by ${esc(c.by || '')}` : ''}</div></div>`; }).join('')}</div>`;
}
function renderRep() {
  const p = perOf(), w = winOf(p), reps = esfReports(logs(), w), d = draftOf(p);
  const have = ESFS.filter(e => reps[e.n]).length;
  $('#tnRep').textContent = `(${have} of 15)`;
  $('#esfTab').innerHTML = `<table class="cltab"><tr><th>ESF</th><th>Latest status this period</th><th></th></tr>${ESFS.map(e => { const r = reps[e.n];
    return `<tr><td>${e.icon} ESF ${e.n} ${esc(e.short)}</td><td>${r ? `<span class="esfok">✓</span> ${esc(when(r.at))}, ${esc(r.from || '')}` : '<span class="esfno">Not reported</span>'}</td><td><button class="small ghost" data-esf="${e.n}">${r ? 'Replace' : 'Write it'}</button></td></tr>`; }).join('')}</table>`;
  if (document.activeElement?.id !== 'summary') $('#summary').value = d?.summary ?? p?.situation ?? '';
  if (!document.activeElement?.closest?.('#srFields')) renderFields(p);
  $('#repState').innerHTML = d ? `<p class="hint">Draft${d.n ? ` #${d.n}` : ''}: ${pill(SR_STATUS[d.status].color, SR_STATUS[d.status].label)}${d.approvedBy ? ` by ${esc(d.approvedBy)} ${esc(when(d.approvedAt))}` : ''}</p>` : '';
  $('#issued').innerHTML = sitreps().filter(r => r.status === 'issued').map(r => `<div class="ccard" style="--c:#2ee6a6" data-sr="${r.id}"><div class="ch"><div class="am"><b>Situation Report #${r.n}</b><span>${r.periodN ? `Operational Period ${r.periodN} · ` : ''}issued ${esc(when(r.issuedAt))} by ${esc(r.issuedBy || '')}${r.approvedBy ? ` · approved by ${esc(r.approvedBy)}` : ''}</span></div>${r.exercise ? '<span class="ex">EX</span>' : ''}<button class="small" data-print="${r.id}">Print</button></div></div>`).join('') || '<p class="hint">None issued yet.</p>';
}
function renderFields(p) {
  if (!p) { $('#srFields').innerHTML = '<p class="hint">Start an Operational Period on the Incident Log to keep these.</p>'; return; }
  const sug = boardSuggests(mine('boards'), mine('boardrows'));
  $('#srFields').innerHTML = `<div class="srfg">${SIT_FIELDS.map(f => { const v = p[f.k] ?? '', s = sug[f.k];
    return `<label class="${f.long ? 'wide' : ''}">${esc(f.l)} <span class="hint">${esc(f.forms)}</span>${f.long ? `<textarea data-pf="${f.k}" rows="2">${esc(v)}</textarea>` : `<input data-pf="${f.k}"${f.n ? ' type="number" min="0" inputmode="numeric"' : ''} value="${esc(v)}">`}${s && String(s.v) !== String(v) ? `<button class="small ghost" data-sug="${f.k}" data-v="${s.v}">Use ${s.v} from ${esc(s.from)}</button>` : ''}</label>`; }).join('')}</div>`;
}
function renderDecl() {
  const t = Date.now(), D = decls();
  $('#tnDecl').textContent = D.filter(d => declActive(d, t)).length ? `(${D.filter(d => declActive(d, t)).length} in effect)` : '';
  $('#decls').innerHTML = D.map(d => { const K = DECL_KINDS[d.kind], act = declActive(d, t), e = declEnds(d), hl = hoursLeft(d, t), col = !act ? '#6b7a8c' : expiring(d, t) ? '#ff3b5c' : '#2ee6a6';
    return `<div class="ccard" style="--c:${col}" data-dc="${d.id}"><div class="ch"><div class="am"><b>${esc(K.label)}${d.number ? ` ${esc(d.number)}` : ''}</b><span>${d.signer ? `${esc(d.signer)} · ` : ''}signed ${d.signedAt ? esc(when(d.signedAt)) : 'date not entered'}${K.local && e ? ` · ${act ? 'runs to' : 'ended'} ${esc(when(e))}${act && hl != null ? ` (${hl} hours left)` : ''}` : ''}${(d.programs || []).length ? ` · ${esc(d.programs.join(', '))}` : ''}${(d.renewals || []).length ? ` · continued ${d.renewals.length} ${d.renewals.length === 1 ? 'time' : 'times'}` : ''}</span></div>${d.exercise ? '<span class="ex">EX</span>' : ''}${pill(col, act ? 'In effect' : d.endedAt ? 'Ended' : 'Not in effect')}</div>
      ${d.note ? `<p class="hint">${esc(d.note)}</p>` : ''}
      <div class="btns">${K.local && act ? '<button class="small primary-soft" data-dca="renew">Continued by the governing body…</button>' : ''}<button class="small" data-dca="edit">Edit</button>${act ? '<button class="small ghost" data-dca="end">Ended or rescinded</button>' : ''}</div></div>`; }).join('') || '<p class="hint">No declarations recorded for this incident.</p>';
  const f = dsoFigures({ reports: mine('reports'), pwsites: mine('pwsites'), biz: mine('bizsites'), closures: mine('closures'), outage: outageNow(store.list('utilities'), mine('enoutages')), areas: mine('areas'), sarreqs: mine('sarreqs') });
  $('#dso').value = dsoText(f, { incident: inc(), county: agency().county || '', decls: D });
}
function renderOfficials() {
  const O = store.list('officials147').sort((a, b) => Object.keys(ROLES_147).indexOf(a.role) - Object.keys(ROLES_147).indexOf(b.role));
  const filed = O.map(o => o.filedAt).filter(Boolean).sort().pop();
  $('#off147').innerHTML = O.length ? `<table class="cltab"><tr><th>Role</th><th>Name and title</th><th>Phone</th><th class="hide-s">24-hour phone</th><th class="hide-s">Email</th><th>Filed</th><th></th></tr>${O.map(o => `<tr data-o="${o.id}"><td>${esc(ROLES_147[o.role] || o.role)}</td><td>${esc(o.name)}${o.title ? `, ${esc(o.title)}` : ''}</td><td>${esc(o.phone || '')}</td><td class="hide-s">${esc(o.phone24 || '')}</td><td class="hide-s">${esc(o.email || '')}</td><td>${o.filedAt ? esc(new Date(o.filedAt).toLocaleDateString('en-US')) : '<span class="esfno">Not filed</span>'}</td><td><button class="small ghost" data-oe="${o.id}">Edit</button></td></tr>`).join('')}</table>${filed ? `<p class="hint">Last filed ${esc(new Date(filed).toLocaleDateString('en-US'))}.</p>` : ''}` : '<p class="hint">No officials yet. Add the Emergency Management Director (the County Judge or Mayor) and the Emergency Management Coordinator first.</p>';
}

// ── forms ───────────────────────────────────────────────────────────────
const opts = (o, cur) => Object.entries(o).map(([k, x]) => `<option value="${k}"${k === cur ? ' selected' : ''}>${esc(x.label ?? x)}</option>`).join('');
function openForm(kind, rec = null, extra = {}) {
  if (kind !== 'off147' && !needInc()) return;
  if (!needMe()) return;
  closeForm(); S.form = kind; S.edit = rec?.id || null; S.extra = extra;
  const f = $(`#f-${kind === 'renew' ? 'decl' : kind}`); f.classList.remove('hidden');
  const r = rec || {}, v = (k) => esc(r[k] ?? '');
  const save = (t) => `<div class="btns"><button class="primary" data-save>${t}</button><button class="ghost" data-cancel>Cancel</button></div>`;
  if (kind === 'sig') f.innerHTML = `<h3>Significant event</h3><label>What happened<textarea id="g_txt" rows="2"></textarea></label><div class="row"><label>When<input id="g_at" type="datetime-local" value="${localInput(Date.now())}"></label></div><p class="hint">Goes on the incident log as a key entry, awaiting approval.</p>${save('Add')}`;
  else if (kind === 'esf') { const e = ESFS.find(x => x.n === extra.n); f.innerHTML = `<h3>ESF ${e.n} ${esc(e.short)}: status for this period</h3><label>Status<textarea id="e_txt" rows="6" placeholder="Where things stand, what was done, what is next, what is needed.">${esc(extra.text || '')}</textarea></label><p class="hint">Goes on the incident log as this ESF's status report. The ESF's own page writes a fuller one with its Status button.</p>${save('Put on the log')}`; }
  else if (kind === 'decl') f.innerHTML = `<h3>${rec ? 'Edit declaration' : 'Declaration'}</h3>
    <div class="row"><label>Kind<select id="d_k">${opts(DECL_KINDS, r.kind || 'county')}</select></label><label>Signed by<input id="d_by" value="${v('signer')}" placeholder="County Judge"></label><label>Signed<input id="d_at" type="datetime-local" value="${r.signedAt ? localInput(r.signedAt) : localInput(Date.now())}"></label></div>
    <div class="row"><label>Number<input id="d_no" value="${v('number')}" placeholder="DR-4800-TX; order number"></label><label>Programs or scope<input id="d_pr" value="${esc((r.programs || []).join(', '))}" placeholder="IA, PA Categories A-B, HM"></label><label>Runs to (if set)<input id="d_until" type="datetime-local" value="${r.until ? localInput(r.until) : ''}"></label></div>
    <label>Note<input id="d_note" value="${v('note')}" placeholder="Burn ban included; price gouging provisions in effect"></label>${save(rec ? 'Save' : 'Add declaration')}`;
  else if (kind === 'renew') f.innerHTML = `<h3>Continued by the governing body</h3><div class="row"><label>Order or meeting<input id="n_by" placeholder="Commissioners court order 2026-12"></label><label>Continued to<input id="n_until" type="datetime-local"></label></div>${save('Record the renewal')}`;
  else if (kind === 'off147') f.innerHTML = `<h3>${rec ? 'Edit official' : 'Key emergency official'}</h3>
    <div class="row"><label>Role<select id="o_r">${opts(ROLES_147, r.role || 'coordinator')}</select></label><label>Name<input id="o_n" value="${v('name')}"></label><label>Title<input id="o_t" value="${v('title')}" placeholder="County Judge; Fire Marshal"></label></div>
    <div class="row"><label>Office phone<input id="o_p" type="tel" value="${v('phone')}"></label><label>24-hour phone<input id="o_p24" type="tel" value="${v('phone24')}"></label><label>Email<input id="o_e" type="email" value="${v('email')}"></label></div>${save(rec ? 'Save' : 'Add official')}${rec ? '<button class="small ghost danger" data-odel>Remove</button>' : ''}`;
  f.querySelector('input, select, textarea')?.focus();
}
function closeForm() { for (const k of ['sig', 'esf', 'decl', 'off147']) { $(`#f-${k}`).classList.add('hidden'); $(`#f-${k}`).innerHTML = ''; } S.form = null; S.edit = null; S.extra = null; }
function saveForm() {
  const val = (id) => $(`#${id}`)?.value.trim() ?? '', k = S.form;
  if (k === 'sig') { const t = val('g_txt'); if (!t) return toast('Write what happened.', true); store.put('log', { incidentId: S.inc, kind: 'update', text: t, at: toUTC(val('g_at')) || now(), from: me(), fromPosition: pos(), key: true, exercise: isEx() }); }
  else if (k === 'esf') { const t = val('e_txt'); if (!t) return toast('Write the status.', true); const e = ESFS.find(x => x.n === S.extra.n); store.put('log', { incidentId: S.inc, kind: 'report', text: `${e.short} (ESF ${e.n}) status${inc() ? ` for ${inc().name}` : ''}.\n${t}`, at: now(), from: me(), fromPosition: pos(), esf: e.n, exercise: isEx() }); }
  else if (k === 'decl') {
    const rec = { kind: val('d_k'), signer: val('d_by'), signedAt: toUTC(val('d_at')) || null, number: val('d_no'), programs: val('d_pr').split(',').map(x => x.trim()).filter(Boolean), until: toUTC(val('d_until')) || null, note: val('d_note') };
    if (S.edit) store.put('declarations', { id: S.edit, ...rec });
    else { const d = store.put('declarations', { incidentId: S.inc, renewals: [], by: me(), exercise: isEx(), ...rec }); log(`${DECL_KINDS[d.kind].label}${d.number ? ` ${d.number}` : ''}${d.signer ? ` signed by ${d.signer}` : ''}${d.signedAt ? ` ${when(d.signedAt)}` : ''}${DECL_KINDS[d.kind].local && declEnds(d) ? `; lapses ${when(declEnds(d))} unless continued` : ''}.`, { declaration: d.id, kind: 'decision' }); }
  } else if (k === 'renew') {
    const until = toUTC(val('n_until')); if (!until) return toast('Give the date it is continued to.', true);
    const d = store.get('declarations', S.edit); store.put('declarations', { id: d.id, renewals: [...(d.renewals || []), { at: now(), until, order: val('n_by'), by: me() }] });
    log(`${DECL_KINDS[d.kind].label} continued to ${when(until)}${val('n_by') ? ` (${val('n_by')})` : ''}.`, { declaration: d.id, kind: 'decision' });
  } else if (k === 'off147') {
    const rec = { role: val('o_r'), name: val('o_n'), title: val('o_t'), phone: val('o_p'), phone24: val('o_p24'), email: val('o_e') };
    if (!rec.name) return toast('Give the name.', true);
    if (S.edit) store.put('officials147', { id: S.edit, ...rec, filedAt: null }); else store.put('officials147', rec);
  }
  closeForm(); render();
}

// ── situation report ───────────────────────────────────────────────────
function compile(d = null) {
  const p = perOf(), w = winOf(p), reps = esfReports(logs(), w);
  const n = d?.n || (Math.max(0, ...sitreps().filter(r => r.status === 'issued').map(r => r.n || 0)) + 1);
  return sitrepText({ incident: inc(), period: p, n, eoc: levelText(eocNow().level), summary: $('#summary').value, decls: decls(), sig: sigApproved(logs(), w), lifelines: llNow(), reports: reps, esfs: ESFS.map(e => ({ n: e.n, name: e.short })), requests: reqSummary() });
}
function saveDraft(extra = {}) {
  const p = perOf(), d = draftOf(p);
  const rec = { summary: $('#summary').value, ...extra };
  if (p) store.put('periods', { id: p.id, situation: $('#summary').value });
  return d ? store.put('sitreps', { id: d.id, ...rec }) : store.put('sitreps', { incidentId: S.inc, periodId: p?.id || 'none', periodN: p?.n || null, status: 'draft', exercise: isEx(), ...rec });
}
function printText(title, text) {
  const w = window.open('', '_blank'); if (!w) { toast('Allow pop-ups to open the report.', true); return; }
  w.document.write(`<!doctype html><title>${esc(title)}</title><style>body{font:13px/1.5 Inter,Arial,sans-serif;max-width:760px;margin:24px auto;padding:0 16px;color:#111;white-space:pre-wrap}</style><body>${esc(text)}</body>`); w.document.close();
}

// ── events ──────────────────────────────────────────────────────────────
function setTab(t) { S.tab = t; $$('[role=tab][data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === t)); $$('.pwtab').forEach(s => s.classList.toggle('hidden', s.id !== `tab-${t}`)); try { localStorage.setItem('emt:sitrepTab', t); } catch { /* none */ } }
$('#inc').addEventListener('change', (e) => { S.inc = e.target.value || null; S.per = null; closeForm(); if (S.inc) store.saveSettings({ lastIncident: S.inc }); const u = new URL(location.href); if (S.inc) u.searchParams.set('incident', S.inc); history.replaceState(null, '', u); render(); });
$('#me').addEventListener('change', (e) => setCurrentUser(e.target.value.trim()));
$('#per').addEventListener('change', (e) => { S.per = e.target.value || null; render(); });
$('#sigPer').addEventListener('change', (e) => { S.sigPer = e.target.value; renderSig(); });
document.addEventListener('change', (e) => {
  const d = e.target.dataset;
  if (d.pf) { const p = perOf(); if (!p || !needMe()) return; const v = e.target.type === 'number' ? (e.target.value === '' ? '' : +e.target.value) : e.target.value.trim(); store.put('periods', { id: p.id, [d.pf]: v }); return; }
  if (d.lls || d.lln) { if (!needInc() || !needMe()) { renderLife(); return; } const k = d.lls || d.lln, c = llNow()[k], status = d.lls ? e.target.value : c?.status || 'unknown', note = d.lln ? e.target.value.trim() : c?.note || '';
    store.put('lifelines', { incidentId: S.inc, key: k, status, note, at: now(), by: me(), exercise: isEx() });
    if (d.lls) log(`Lifeline ${LIFELINES[k].label}: ${LL_STATUS[status].label.toLowerCase()}${note ? ` (${note})` : ''}.`); later(); }
});
document.addEventListener('click', async (e) => {
  const tb = e.target.closest('[role=tab][data-tab]'); if (tb) return setTab(tb.dataset.tab);
  const add = e.target.closest('[data-add]')?.dataset.add; if (add) return openForm(add);
  if (e.target.closest('[data-save]')) return saveForm();
  if (e.target.closest('[data-cancel]')) return closeForm();
  const sg = e.target.closest('[data-sig]')?.dataset.sig;
  if (sg) { if (!needMe()) return; const id = e.target.closest('[data-id]').dataset.id, x = store.get('log', id);
    if (sg === 'approve') { store.put('log', { id, sigStatus: 'approved', sigBy: me(), sigAt: now(), sigNote: '' }); log(`Significant event approved: ${x.text}`, { logRef: id }); }
    else if (sg === 'return') { const why = prompt('Why is it returned?') || ''; store.put('log', { id, sigStatus: 'returned', sigBy: me(), sigAt: now(), sigNote: why }); }
    else if (sg === 'unkey') store.put('log', { id, key: false, sigStatus: null });
    else if (sg === 'pending') store.put('log', { id, sigStatus: 'pending', sigBy: '', sigAt: null });
    render(); return; }
  const sg2 = e.target.closest('[data-sug]'); if (sg2) { const p = perOf(); if (!p || !needMe()) return; store.put('periods', { id: p.id, [sg2.dataset.sug]: +sg2.dataset.v }); renderFields(store.get('periods', p.id)); return; }
  const esf = e.target.closest('[data-esf]')?.dataset.esf; if (esf) return openForm('esf', null, { n: +esf });
  const dc = e.target.closest('[data-dca]')?.dataset.dca;
  if (dc) { const id = e.target.closest('[data-dc]').dataset.dc, d = store.get('declarations', id);
    if (dc === 'edit') return openForm('decl', d);
    if (dc === 'renew') { openForm('renew', d); return; }
    if (dc === 'end') { if (!needMe()) return; if (!confirm('Record this declaration as ended or rescinded now?')) return; store.put('declarations', { id, endedAt: now() }); log(`${DECL_KINDS[d.kind].label}${d.number ? ` ${d.number}` : ''} ended.`, { declaration: id, kind: 'decision' }); render(); return; } }
  const oe = e.target.closest('[data-oe]')?.dataset.oe; if (oe) return openForm('off147', store.get('officials147', oe));
  if (e.target.closest('[data-odel]')) { if (confirm('Remove this official?')) { store.put('officials147', { id: S.edit, deletedAt: now() }); closeForm(); render(); } return; }
  const pr = e.target.closest('[data-print]')?.dataset.print; if (pr) { const r = store.get('sitreps', pr); return printText(`Situation Report #${r.n}`, r.text); }
  const csv = e.target.closest('[data-csv]')?.dataset.csv; if (csv) return exportCsv(csv);
  if (e.target.id === 'bDraft') { if (!needInc() || !needMe()) return; saveDraft(); toast('Summary saved.'); render(); }
  if (e.target.id === 'bApprove') { if (!needInc() || !needMe()) return; saveDraft({ status: 'approved', approvedBy: me(), approvedAt: now() }); log(`Situation report for Operational Period ${perOf()?.n ?? ''} approved.`.replace(' Period  approved', ' approved')); toast('Approved. Issue it when it goes out.'); render(); }
  if (e.target.id === 'bIssue') {
    if (!needInc() || !needMe()) return;
    const d0 = draftOf(perOf());
    if (d0?.status !== 'approved' && !confirm('This report has not been approved. Issue it anyway?')) return;
    const n = Math.max(0, ...sitreps().filter(r => r.status === 'issued').map(r => r.n || 0)) + 1;
    const d = saveDraft({ n }); const text = compile({ n });
    store.put('sitreps', { id: d.id, status: 'issued', issuedAt: now(), issuedBy: me(), text });
    store.put('log', { incidentId: S.inc, kind: 'report', text, at: now(), from: me(), fromPosition: pos(), esf: 5, exercise: isEx(), sitrep: n });
    toast(`Situation Report #${n} issued and on the log.`); render(); printText(`Situation Report #${n}`, text);
  }
  if (e.target.id === 'bPreview') { if (!needInc()) return; printText('Situation Report (draft)', compile(draftOf(perOf()))); }
  if (e.target.id === 'bDsoCopy') { try { await navigator.clipboard.writeText($('#dso').value); toast('Copied.'); } catch { $('#dso').select(); toast('Select all and copy.', true); } }
  if (e.target.id === 'bDsoLog') { if (!needInc() || !needMe()) return; store.put('log', { incidentId: S.inc, kind: 'report', text: $('#dso').value, at: now(), from: me(), fromPosition: pos(), esf: 5, exercise: isEx() }); toast('DSO worksheet is on the log.'); }
  if (e.target.id === 'bFiled') { if (!needMe()) return; const O = store.list('officials147'); if (!O.length) return toast('Add the officials first.', true); for (const o of O) store.put('officials147', { id: o.id, filedAt: now(), filedBy: me() }); toast('Marked as filed today.'); render(); }
});
function exportCsv(kind) {
  if (kind !== 'off147' && !needInc()) return;
  if (kind === 'sig') { const rows = [['When', 'Event', 'By', 'Position', 'Status', 'Approved or returned by', 'Note', 'Exercise']]; for (const x of sigOf(logs()).sort((a, b) => a.at.localeCompare(b.at))) rows.push([x.at, x.text, x.from, x.fromPosition, SIG_STATUS[x.sig].label, x.sigBy, x.sigNote, x.exercise ? 'yes' : '']); download(`${fileBase()}_significant_events.csv`, rows); }
  if (kind === 'life') { const rows = [['When', 'Lifeline', 'Status', 'Note', 'Set by', 'Exercise']]; for (const r of mine('lifelines').sort((a, b) => a.at.localeCompare(b.at))) rows.push([r.at, LIFELINES[r.key]?.label, LL_STATUS[r.status]?.label, r.note, r.by, r.exercise ? 'yes' : '']); download(`${fileBase()}_lifelines.csv`, rows); }
  if (kind === 'decl') { const rows = [['Kind', 'Number', 'Signed by', 'Signed', 'Runs to', 'Renewals', 'Programs', 'Ended', 'Note', 'Exercise']]; for (const d of decls()) rows.push([DECL_KINDS[d.kind]?.label, d.number, d.signer, d.signedAt, declEnds(d) || '', (d.renewals || []).map(r => `${r.until}${r.order ? ` (${r.order})` : ''}`).join('; '), (d.programs || []).join('; '), d.endedAt || '', d.note, d.exercise ? 'yes' : '']); download(`${fileBase()}_declarations.csv`, rows); }
  if (kind === 'off147') { const rows = [['Role', 'Name', 'Title', 'Phone', '24-hour phone', 'Email', 'Filed with TDEM']]; for (const o of store.list('officials147')) rows.push([ROLES_147[o.role], o.name, o.title, o.phone, o.phone24, o.email, o.filedAt || '']); download('tdem147_officials.csv', rows); }
}
for (const c of ['boards', 'boardrows', 'log', 'lifelines', 'sitreps', 'declarations', 'officials147', 'incidents', 'periods', 'requests']) store.on(c, () => later());
setInterval(() => { if (!S.form) renderAlert(); }, 60000);

// ── start ───────────────────────────────────────────────────────────────
S.inc = new URLSearchParams(location.search).get('incident') || null;
try { const t = localStorage.getItem('emt:sitrepTab'); if (['sig', 'life', 'rep', 'decl'].includes(t)) setTab(t); } catch { /* none */ }
render();
