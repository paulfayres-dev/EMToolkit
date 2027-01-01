// Declarations page: local disaster declarations for every hazard, their
// continuation and termination, burn ban, fireworks and other orders. The
// rules are in decllib.js; this file is the page.
import * as store from './store.js';
import { esc } from './store.js';
import { mountShell } from './shell.js';
import { currentUser, setCurrentUser, directory, positionOf } from './messaging.js';
import { localInput, toUTC } from './when.js';
import { agency } from './agency.js';
import { pdfBytes } from './pdflib.js';
import { migrateWfmsDeclarations } from './declmigrate.js';
import { caseHTML, mountCase } from './bbcase.js';
import * as BBW from './burnban.js';
import {
  DECL_KINDS, PAGE_KINDS, HAZARDS, FIRE_HAZARDS, STATUS, DRAFT_BANNER, TEMPLATE_VERSION,
  kindOf, isLocal, declEnds, declActive, declStatus, statusLabel, statusText, clocks, declGaps, leftText,
  fireworksOn, banEnds, newDeclaration, templateId, TEMPLATE_LABELS, reviewOf, buildDoc, docText, docHtml, declPdf,
  fileName, declTitle, csvRows, toCsv, icsFor, logText, fmt, isCourtOrder, attorneyApproved,
} from './decllib.js';

mountShell({ module: 'declarations' });
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const S = { filter: 'all', inc: '', open: null, doc: 'declaration', preview: false, newForm: false };
const now = () => new Date().toISOString();
const me = () => currentUser();
function toast(msg, err, ms = 5000) { const t = $('#toast'); t.textContent = msg; t.classList.toggle('err', !!err); t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), ms); }
const needMe = () => { if (me()) return true; toast('Type your name in "You are" first, so the step is credited to you.', true); $('#me').focus(); return false; };
const incidents = () => store.list('incidents').sort((a, b) => (a.status === 'closed') - (b.status === 'closed') || (b.updatedAt || '').localeCompare(a.updatedAt || ''));
const incOf = (id) => id ? store.get('incidents', id) : null;
const decls = () => store.list('declarations');
const cur = () => S.open ? store.get('declarations', S.open) : null;
const reviews = () => store.settings().declReviews || {};
const pill = (c, l) => `<span class="ast" style="border-color:${c};color:${c}">${esc(l)}</span>`;
const dtv = (t) => t ? localInput(t) : '';
const val = (id) => ($(`#${id}`)?.value ?? '').trim();

// ── log: every step is a key decision on the incident, or a day-to-day entry ──
function logStep(step, d, x = {}) {
  store.put('log', { incidentId: d.incidentId || null, kind: 'decision', text: logText(step, d, x), at: now(), from: me() || '', fromPosition: positionOf(me(), d.incidentId || null) || '', key: !!d.incidentId, auto: true, esf: 5, exercise: !!d.exercise, declaration: d.id });
}
function save(d, patch, step, x) {
  const r = store.put('declarations', { id: d.id, ...patch });
  if (step) logStep(step, r, x);
  return r;
}

// ── burn ban: keep the Firefighting page's card in step with a real order ──
const ymd = (t) => { const x = new Date(t); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
function syncBurnBan(d) {
  if (d.kind !== 'burnban' || d.exercise) return;
  const s = store.settings();
  if (d.endedAt || !d.signedAt) { if (s.burnBan?.declarationId === d.id) store.saveSettings({ burnBan: { ...s.burnBan, active: false, liftedAt: now(), liftedBy: me() } }); return; }
  store.saveSettings({ burnBan: { active: true, ordered: ymd(d.signedAt), expires: ymd(declEnds(d)), by: 'Commissioners Court', note: [d.number, d.restriction].filter(Boolean).join('; '), setBy: me(), setAt: now(), declarationId: d.id } });
}

// ── top bar ────────────────────────────────────────────────────────────
function renderTop() {
  const list = incidents();
  $('#inc').innerHTML = `<option value="">Everything</option><option value="none">Not tied to an incident</option>${list.map(i => `<option value="${i.id}">${i.exercise ? 'EXERCISE · ' : ''}${esc(i.name || 'Untitled incident')}${i.status === 'closed' ? ' (closed)' : ''}</option>`).join('')}`;
  if (S.inc && S.inc !== 'none' && !list.some(i => i.id === S.inc)) S.inc = '';
  $('#inc').value = S.inc;
  $('#me').value = me() || '';
  $('#dirNames').innerHTML = directory().names.map(n => `<option>${esc(n)}</option>`).join('');
}
function renderAlert() {
  const t = Date.now(), L = [];
  for (const d of decls().filter(d => !d.exercise && declActive(d, t))) {
    const e = declEnds(d), f = fireworksOn(d) ? clocks(d, t).find(c => c.key === 'sixty') : null;
    if (e && Date.parse(e) - t <= 24 * 3600000) L.push(`<span>${esc(declTitle(d))} ${isLocal(d) ? 'lapses' : 'expires'} in ${esc(leftText(Date.parse(e) - t))} (${esc(fmt(e))})</span>`);
    if (f?.state === 'warn') L.push(`<span class="w">${esc(declTitle(d))}: fireworks restriction ends in ${esc(leftText(f.left))}</span>`);
  }
  $('#alert').innerHTML = L.length ? `<div class="dcbar">${L.join('')}</div>` : '';
}

// ── list ───────────────────────────────────────────────────────────────
const bucket = (d, t) => { const s = declStatus(d, t); return s === 'draft' || s === 'sent' ? 'draft' : s === 'ended' || s === 'lapsed' ? 'ended' : 'active'; };
const ORDER = { lapsed: 0, signed: 1, publicized: 1, filed: 2, published: 2, continued: 2, sent: 3, draft: 4, ended: 5 };
function shown(t = Date.now()) {
  return decls().filter(d => (S.filter === 'all' || bucket(d, t) === S.filter) && (!S.inc || (S.inc === 'none' ? !d.incidentId : d.incidentId === S.inc || !d.incidentId)))
    .sort((a, b) => (ORDER[declStatus(a, t)] ?? 9) - (ORDER[declStatus(b, t)] ?? 9) || (b.signedAt || b.createdAt || '').localeCompare(a.signedAt || a.createdAt || ''));
}
function clockLine(d, t) {
  return clocks(d, t).map(c => {
    const cls = c.state === 'lapsed' ? 'bad' : c.state === 'warn' ? 'warn' : '';
    const v = c.state === 'not-running' ? 'Not running' : c.state === 'stopped' ? 'Stopped' : c.state === 'lapsed' ? (isLocal(d) || c.key === 'sixty' ? 'Lapsed' : 'Expired') : c.ends ? `${leftText(c.left)} left` : 'Until ended';
    return `<span class="dck ${cls}"><b>${esc(c.label)}:</b> ${esc(v)}${c.ends && c.state !== 'not-running' ? ` <span class="faint">(${esc(fmt(c.ends))})</span>` : ''}</span>`;
  }).join('');
}
function renderList() {
  const t = Date.now(), L = shown(t);
  $('#list').innerHTML = L.map(d => {
    const s = declStatus(d, t), col = STATUS[s].color, inc = incOf(d.incidentId), gaps = declGaps(d, { reviewed: !!reviewOf(reviews(), templateId(d)), now: t }).filter(g => !/not reviewed/.test(g));
    return `<div class="ccard" style="--c:${col}" data-open="${d.id}"><div class="ch"><div class="am"><b>${d.exercise ? '<span class="ex">EXERCISE</span> ' : ''}${esc(declTitle(d))}</b>
      <span>${esc(kindOf(d).label)}${d.signer ? ` · ${esc(d.signer)}` : ''}${inc ? ` · ${esc(inc.name || 'incident')}` : ' · no incident'}${d.src === 'wfms' ? ' · from Wildland Fire' : ''}</span></div>${pill(col, statusLabel(d, t))}</div>
      <div class="dcks">${clockLine(d, t)}</div>
      ${gaps.length && s !== 'ended' ? `<div class="dcgapsm">${gaps.slice(0, 3).map(g => `<span>⚠ ${esc(g)}</span>`).join('')}</div>` : ''}
      <div class="btns"><button class="small primary-soft" data-open-btn="${d.id}">Open</button></div></div>`;
  }).join('') || `<p class="hint">${decls().length ? 'Nothing matches this filter.' : 'No declarations or orders yet. Press + New to draft one.'}</p>`;
}

// ── new ────────────────────────────────────────────────────────────────
const KIND_HELP = {
  county: 'Signed by the County Judge. Lapses after 7 days unless the commissioners court consents to continue it (418.108).',
  city: 'Signed by the Mayor. Lapses after 7 days unless the city council consents to continue it (418.108).',
  burnban: 'Prepared by the County Fire Marshal, reviewed by the county attorney, then adopted by Commissioners Court order. Runs 90 days from adoption unless it sets an earlier end (Local Government Code 352.081).',
  fireworks: 'Prepared by the County Fire Marshal, reviewed by the county attorney, then adopted by Commissioners Court order for a fireworks period (Local Government Code 352.051). A broader restriction needs a 418.108 declaration and lasts 60 hours.',
  other: 'Any other order, written free form.',
  renew: 'Record the commissioners court (or city council) consent to continue a declaration already signed.',
  end: 'Record the order ending a declaration or order already in effect.',
};
const opt = (v, l, sel) => `<option value="${esc(v)}"${v === sel ? ' selected' : ''}>${esc(l)}</option>`;
function openNew(pre = {}) {
  if (!needMe()) return;
  S.newForm = true;
  const f = $('#f-new'); f.classList.remove('hidden');
  const incDefault = pre.incidentId ?? (S.inc && S.inc !== 'none' ? S.inc : new URLSearchParams(location.search).get('incident') || store.settings().lastIncident || '');
  const list = incidents().filter(i => i.status !== 'closed');
  const signedLocal = decls().filter(d => (isLocal(d) || kindOf(d).order) && d.signedAt && !d.endedAt);
  f.innerHTML = `<h3>New declaration or order</h3>
    <div class="row"><label>What<select id="n_kind">${PAGE_KINDS.map(k => opt(k, DECL_KINDS[k].label, pre.kind || 'county')).join('')}${opt('renew', 'Continuation or renewal of a declaration', pre.kind)}${opt('end', 'Termination of a declaration or order', pre.kind)}</select></label>
      <label id="n_hzL">Hazard<select id="n_hz">${Object.entries(HAZARDS).map(([k, h]) => opt(k, h.label, pre.hazard || 'wildfire')).join('')}</select></label></div>
    <p class="hint" id="n_help"></p>
    <div id="n_main"><div class="row"><label id="n_jL">County<input id="n_j" value="${esc(pre.jurisdiction || agency().county?.replace(/\s+County$/i, '') || '')}" placeholder="Kaufman" autocomplete="off"></label>
      <label>Incident (optional)<select id="n_inc"><option value="">None (county-wide order)</option>${list.map(i => opt(i.id, `${i.exercise ? 'EXERCISE · ' : ''}${i.name || 'Untitled incident'}`, incDefault)).join('')}</select></label></div>
      <label class="chk"><input type="checkbox" id="n_ex"> This is an exercise (it cannot be changed later)</label></div>
    <div id="n_pick" class="hidden"><label>Which one<select id="n_which">${signedLocal.map(d => opt(d.id, `${d.exercise ? 'EXERCISE · ' : ''}${declTitle(d)}, ${statusLabel(d)}`, pre.which)).join('') || '<option value="">Nothing signed and in effect</option>'}</select></label></div>
    <div class="btns"><button class="primary" id="n_go">Create draft</button><button class="ghost" id="n_cancel">Cancel</button></div>`;
  syncNew();
  f.querySelector('select').focus();
}
function syncNew() {
  const k = $('#n_kind').value, pick = k === 'renew' || k === 'end';
  $('#n_help').textContent = KIND_HELP[k] || '';
  $('#n_pick').classList.toggle('hidden', !pick); $('#n_main').classList.toggle('hidden', pick);
  $('#n_hzL').classList.toggle('hidden', pick || k === 'burnban' || k === 'fireworks');
  $('#n_jL').firstChild.textContent = k === 'city' ? 'City' : 'County';
  $('#n_go').textContent = pick ? 'Open it' : 'Create draft';
  const inc = incOf($('#n_inc').value);
  $('#n_ex').disabled = !!inc; if (inc) $('#n_ex').checked = !!inc.exercise;
}
function createNew() {
  const k = $('#n_kind').value;
  if (k === 'renew' || k === 'end') {
    const id = $('#n_which').value; if (!id) return toast('Nothing signed and in effect to pick.', true);
    closeNew(); openDetail(id); setTimeout(() => $(k === 'renew' ? '#st-renew' : '#st-end')?.scrollIntoView({ block: 'start' }), 50); return;
  }
  const inc = incOf($('#n_inc').value), J = val('n_j');
  if (!J) return toast(`Name the ${k === 'city' ? 'city' : 'county'}.`, true);
  const hazard = k === 'burnban' || k === 'fireworks' ? 'drought' : $('#n_hz').value;
  const rec = newDeclaration({ kind: k, hazard, jurisdiction: J, incident: inc, exercise: $('#n_ex').checked, by: me() });
  rec.template = templateId(rec); rec.templateVersion = TEMPLATE_VERSION;
  if (k === 'other') rec.signerTitle = '';
  const d = store.put('declarations', rec);
  logStep('created', d);
  if (inc) store.saveSettings({ lastIncident: inc.id });
  closeNew(); openDetail(d.id);
}
function closeNew() { S.newForm = false; $('#f-new').classList.add('hidden'); $('#f-new').innerHTML = ''; }

// ── detail ─────────────────────────────────────────────────────────────
function openDetail(id) {
  S.open = id; S.preview = false; S.doc = 'declaration';
  const u = new URL(location.href); if (id) u.searchParams.set('id', id); else u.searchParams.delete('id'); history.replaceState(null, '', u);
  render(); window.scrollTo(0, 0);
}
const locked = (d) => !!d.signedAt || (isCourtOrder(d) && attorneyApproved(d));
function field(d, k, label, { type = 'text', ph = '', hint = '', wide = false, keep = false, rows = 0 } = {}) {
  const dis = locked(d) && !keep ? ' disabled' : '';
  const v = type === 'datetime-local' ? dtv(d[k]) : (d[k] ?? '');
  const inp = rows ? `<textarea data-f="${k}" rows="${rows}" placeholder="${esc(ph)}"${dis}>${esc(v)}</textarea>` : `<input data-f="${k}" type="${type}" value="${esc(v)}" placeholder="${esc(ph)}"${dis} autocomplete="off">`;
  return `<label class="${wide ? 'wide' : ''}">${esc(label)}${hint ? ` <span class="hint">${esc(hint)}</span>` : ''}${inp}</label>`;
}
function formHTML(d) {
  const K = kindOf(d), c = d.clauses || {}, fire = FIRE_HAZARDS.includes(d.hazard), dis = locked(d) ? ' disabled' : '';
  const chk = (k, label, hint, show = true) => show ? `<label class="chk dctog"><input type="checkbox" data-c="${k}"${c[k] ? ' checked' : ''}${dis}><span>${esc(label)} <span class="hint">${esc(hint)}</span></span></label>` : '';
  const incs = incidents().filter(i => !!i.exercise === !!d.exercise);
  const parts = [`<div class="dcgrid">`,
    field(d, 'jurisdiction', d.kind === 'city' ? 'City' : 'County', { ph: 'Kaufman' }),
    `<label>Incident <span class="hint">can be linked later</span><select data-f="incidentId"><option value="">None</option>${incs.map(i => opt(i.id, i.name || 'Untitled incident', d.incidentId || '')).join('')}</select></label>`];
  if (isLocal(d) || d.kind === 'other') parts.push(`<label>Hazard<select data-f="hazard"${dis}>${Object.entries(HAZARDS).map(([k, h]) => opt(k, h.label, d.hazard)).join('')}</select></label>`);
  parts.push(field(d, 'signer', K.local ? `Signing official (${d.kind === 'city' ? 'Mayor' : 'County Judge'})` : 'Presiding officer or signer', { ph: 'Full name as signed' }),
    field(d, 'signerTitle', 'Title', { ph: K.by || 'Title' }),
    field(d, 'signerEmail', 'Their email', { type: 'email', hint: 'for routing only; nothing is sent' }),
    field(d, 'number', 'Order number', { ph: 'Order 2026-41', keep: true }));
  if (d.kind !== 'other') parts.push(field(d, 'basis', 'Conditions relied on', { ph: d.kind === 'burnban' || FIRE_HAZARDS.includes(d.hazard) ? 'KBDI 704, no wetting rain in 12 days' : 'River at 28 ft and rising; 40 homes flooded', wide: true, hint: 'optional; goes in the first WHEREAS' }));
  if (isLocal(d) && d.hazard !== 'wildfire') parts.push(`<label>The disaster<select data-f="threat"${dis}>${opt('imminent', 'Threat is imminent', d.threat)}${opt('occurred', 'Has occurred', d.threat)}</select></label>`);
  if (d.kind === 'burnban') parts.push(field(d, 'restriction', 'Restriction', { ph: 'Leave blank to prohibit outdoor burning', wide: true }), field(d, 'exceptions', 'Exceptions', { ph: 'Welding with a spotter and water; [VERIFY against 352.081]', wide: true }), field(d, 'area', 'Area covered', { ph: 'the unincorporated area of Kaufman County', wide: true }), field(d, 'until', 'Ends', { type: 'datetime-local', keep: true, hint: d.signedAt ? '90 days after adoption at most' : 'set from adoption + 90 days when adopted' }));
  if (d.kind === 'fireworks') parts.push(field(d, 'period', 'Fireworks period', { ph: 'June 24 to July 4, 2027', wide: true }), field(d, 'items', 'Fireworks restricted', { ph: 'skyrockets with sticks and missiles with fins', wide: true }), field(d, 'area', 'Area covered', { ph: 'the unincorporated area of the county', wide: true }), field(d, 'until', 'Ends (end of the fireworks period)', { type: 'datetime-local', keep: true }));
  if (d.kind === 'other') parts.push(field(d, 'title', 'Title of the order', { ph: 'Order on price gouging', wide: true }), field(d, 'body', 'Text of the order', { rows: 8, wide: true, ph: 'Write the order. Leave blanks in [brackets] for the county attorney.' }), field(d, 'until', 'Runs to (if it has an end)', { type: 'datetime-local', keep: true }));
  if (d.kind === 'burnban') parts.push(field(d, 'bbKbdi', 'Average KBDI for the (c)(1) basis', { ph: '[average KBDI] as of [date]', wide: true, hint: 'from the Forest Service; the order cites the 575 guideline' }),
    field(d, 'bbC2Facts', 'Facts for a (c)(2) public safety hazard finding', { ph: 'wildfires in the last 14 days, Red Flag days, fire danger', wide: true, hint: 'used only when (c)(2) is checked' }),
    `<label>Who may end a (c)(2) order early <span class="hint">352.081(e)</span><select data-f="bbDesignate"${dis}>${opt('', 'The Commissioners Court only', d.bbDesignate || '')}${opt('judge', 'Also the County Judge', d.bbDesignate || '')}${opt('marshal', 'Also the County Fire Marshal', d.bbDesignate || '')}${opt('both', 'Also the County Judge or Fire Marshal', d.bbDesignate || '')}</select></label>`,
    field(d, 'graceDays', 'Grace period (days after adoption)', { ph: '0', hint: 'optional; blank takes effect on adoption' }),
    field(d, 'renewalOf', 'Order it follows (renewal)', { type: 'date', hint: 'with the renewal box: takes effect when that order expires' }));
  parts.push(field(d, 'note', 'Note', { keep: true, wide: true }), '</div>');
  if (d.kind === 'burnban') parts.push(`<div class="flbl">Basis and options (Local Government Code 352.081)</div><div class="dctogs">
    <label class="chk dctog"><input type="checkbox" data-c="bbC1"${c.bbC1 !== false ? ' checked' : ''}${dis}><span>(c)(1) Drought conditions <span class="hint">Forest Service KBDI determination</span></span></label>
    ${chk('bbC2', '(c)(2) Public safety hazard finding', 'the court finds circumstances that outdoor burning would make worse')}
    ${chk('bbRenewal', 'Renewal: takes effect when the current order expires', '352.081(d)')}
    ${chk('exGrills', 'Local exception: enclosed grills and smokers', 'the court\'s choice; VERIFY with the county attorney')}
    ${chk('exWelding', 'Local exception: welding with a fire watch', 'the court\'s choice; VERIFY with the county attorney')}</div>`);
  if (isLocal(d)) parts.push(`<div class="flbl">Restrictions and authorities</div><div class="dctogs">
    ${chk('burning', 'Restrict outdoor burning', 'the core wildfire restriction', fire)}
    ${chk('fireworks', 'Restrict sale and use of fireworks', 'adds the separate 60-hour clock (418.108(i))', fire && d.kind === 'county')}
    ${chk('evacuation', 'Reserve evacuation authority', '418.108(f)')}
    ${chk('ingress', 'Control ingress and egress', '418.108(g)')}
    ${chk('plan418173', 'Plan adopts the 418.173 penalty', 'changes the penalty paragraph; depends on the emergency management plan')}</div>`);
  if (locked(d)) parts.push(`<p class="hint">${isCourtOrder(d) && !d.signedAt ? 'The text is fixed once the county attorney approves it. Use Reopen for changes in Steps to edit it; it then needs review again.' : `The text is fixed once ${K.order ? 'adopted' : 'signed'}. Undo the ${K.order ? 'adoption' : 'signature'} record to change it.`}</p>`);
  return parts.join('');
}

function stepBlock(id, title, done, body, note = '') {
  return `<div class="dcstep${done ? ' done' : ''}" id="${id}"><div class="dcsh"><span class="dcdot">${done ? '✓' : ''}</span><b>${esc(title)}</b></div>${body}${note ? `<p class="hint">${note}</p>` : ''}</div>`;
}
const whenBy = (whenK, byK, ph = 'Who did it', extra = '') => `<div class="row"><label>When<input type="datetime-local" id="${whenK}" value="${localInput(Date.now())}"></label><label>Who<input id="${byK}" value="${esc(me() || '')}" placeholder="${esc(ph)}" autocomplete="off"></label>${extra}</div>`;
function stepsHTML(d) {
  if (isCourtOrder(d)) return orderStepsHTML(d);
  const K = kindOf(d), t = Date.now(), out = [], signWord = K.order ? 'Adopted' : 'Signed', ended = !!d.endedAt;
  // 1. sent
  out.push(stepBlock('st-sent', 'Sent for signature', !!d.sentAt || !!d.signedAt,
    d.sentAt ? `<p>Sent ${esc(fmt(d.sentAt))}${d.sentTo ? ` to ${esc(d.sentTo)}` : ''}. ${d.generated ? `Text kept as sent (${esc(fmt(d.generated.at))}).` : ''}</p>`
      : d.signedAt ? '<p class="hint">Not recorded.</p>' : `<div class="row"><label>Sent to<input id="s_to" value="${esc(d.signerEmail || d.signer || '')}" placeholder="Name or email" autocomplete="off"></label></div><div class="btns"><button class="small primary-soft" data-act="send">Mark sent for signature</button></div>`,
    'Nothing is emailed. Print it or send it yourself; this records that it went.'));
  // 2. signature
  out.push(stepBlock('st-sign', K.order ? 'Adopted by the Commissioners Court' : 'Signature', !!d.signedAt,
    d.signedAt ? `<p>${signWord} ${esc(fmt(d.signedAt))}${d.signer ? ` by <b>${esc(d.signer)}</b>${d.signerTitle ? `, ${esc(d.signerTitle)}` : ''} <span class="typed">typed, not verified</span>` : ''}${d.signedBy ? `. Recorded by ${esc(d.signedBy)}` : ''}.</p>${ended ? '' : `<div class="btns"><button class="small ghost" data-act="unsign">Undo ${K.order ? 'adoption' : 'signature'} record</button></div>`}`
      : `<div class="row"><label>Date and time ${K.order ? 'adopted' : 'signed'}<input type="datetime-local" id="g_at"></label><label>${K.order ? 'Presiding officer' : 'Signed by'}<input id="g_signer" value="${esc(d.signer || '')}" placeholder="Full name as signed" autocomplete="off"></label><label>Title<input id="g_title" value="${esc(d.signerTitle || K.by || '')}" autocomplete="off"></label><label>Recorded by<input id="g_by" value="${esc(me() || '')}" autocomplete="off"></label></div>
        <div class="btns"><button class="small primary" data-act="sign">Record ${K.order ? 'adoption' : 'signature'}</button></div>`,
    d.signedAt ? '' : `Recording the ${K.order ? 'adoption' : 'signature'} starts the clock${K.local ? 's' : ''}. Only do it once the order has actually been ${K.order ? 'adopted' : 'signed'}. Names are typed, not verified. There is no electronic signature: print it, sign in ink, then record it here.`));
  if (!d.signedAt) return out.join('');
  // 3. filed and 4. published
  out.push(stepBlock('st-file', `Filed with the ${K.filedWith || 'clerk'}`, !!d.filedAt,
    d.filedAt ? `<p>Filed ${esc(fmt(d.filedAt))}${d.filedBy ? ` by ${esc(d.filedBy)}` : ' <span class="faint">no name recorded</span>'}.</p><div class="btns"><button class="small ghost" data-act="unfile">Clear</button></div>`
      : `${whenBy('f_at', 'f_by')}<div class="btns"><button class="small primary-soft" data-act="file">Record filing</button></div>`, K.local ? 'Required promptly by 418.108(c).' : ''));
  out.push(stepBlock('st-pub', 'Published', !!d.publicizedAt,
    d.publicizedAt ? `<p>Given publicity ${esc(fmt(d.publicizedAt))}${d.publicizedWhere ? ` (${esc(d.publicizedWhere)})` : ''}${d.publicizedBy ? ` by ${esc(d.publicizedBy)}` : ''}.</p><div class="btns"><button class="small ghost" data-act="unpub">Clear</button></div>`
      : `${whenBy('p_at', 'p_by', 'Who did it', '<label>Where<input id="p_where" placeholder="County website, news release, posted at the courthouse" autocomplete="off"></label>')}<div class="btns"><button class="small primary-soft" data-act="pub">Record publicity</button></div>`, K.local ? 'Prompt and general publicity is required by 418.108(c).' : ''));
  // 5. continuation
  if (K.local && !ended) {
    const R = d.renewals || [], e = declEnds(d), late = e && Date.parse(e) <= t;
    out.push(stepBlock('st-renew', `Continued by the ${K.body}`, R.length > 0,
      `${R.map(r => `<p>Consent ${esc(fmt(r.consentAt || r.at))}${r.body ? ` by the ${esc(r.body)}` : ''}${r.order ? ` (${esc(r.order)})` : ''}: continued to <b>${esc(fmt(r.until))}</b>${r.by ? `. Recorded by ${esc(r.by)}` : ''}.</p>`).join('')}
      <div class="row"><label>Meeting to consider it<input type="datetime-local" id="h_at" value="${dtv(d.hearingAt)}"></label><div class="btns dcbtnrow"><button class="small" data-act="hearing">Save meeting</button></div></div>
      ${late ? `<p class="dcwarn">This declaration lapsed ${esc(fmt(e))}. A continuation after it lapsed may not be valid: ask the county attorney.</p>` : ''}
      <div class="row"><label>Consent given<input type="datetime-local" id="r_at" value="${localInput(Date.now())}"></label><label>By<select id="r_body">${opt(K.body, K.body, K.body)}${opt('Governing body', 'Governing body', '')}</select></label><label>Order or meeting<input id="r_order" placeholder="Order 2026-12, court of Dec 14" autocomplete="off"></label><label>Continued to<input type="datetime-local" id="r_until"></label></div>
      <div class="btns"><button class="small primary-soft" data-act="renew">Record continuation</button><button class="small ghost" data-act="doc-renewal">Continuation order</button></div>`,
      `Without consent it lapses seven days after signature (418.108(b)). The meeting date goes in the calendar file.`));
  }
  // 6. fireworks extension
  if (fireworksOn(d) && !ended) {
    const x = d.fireworksExtension || {};
    out.push(stepBlock('st-fw', 'Fireworks extension from the governor', !!x.grantedAt,
      x.grantedAt ? `<p>Requested ${esc(fmt(x.requestedAt))}${x.requestedBy ? ` by ${esc(x.requestedBy)}` : ''}. Granted ${esc(fmt(x.grantedAt))}, to <b>${esc(fmt(x.until))}</b>.</p>`
        : x.requestedAt ? `<p>Requested ${esc(fmt(x.requestedAt))}${x.requestedBy ? ` by ${esc(x.requestedBy)}` : ''}. Not granted yet.</p><div class="row"><label>Granted<input type="datetime-local" id="x_at" value="${localInput(Date.now())}"></label><label>Extended to<input type="datetime-local" id="x_until"></label></div><div class="btns"><button class="small primary-soft" data-act="fwgrant">Record the extension</button></div>`
          : `${whenBy('x_req', 'x_by', 'County Judge')}<div class="btns"><button class="small" data-act="fwreq">Record the request</button></div>`,
      'Only the part of the fireworks restriction beyond Local Government Code 352.051 is limited to 60 hours (418.108(i)).'));
  }
  // 7. end
  if (!ended) out.push(stepBlock('st-end', K.local ? 'Terminate' : 'End the order', false,
    `<div class="row"><label>Effective<input type="datetime-local" id="e_at" value="${localInput(Date.now())}"></label><label>${K.local ? 'Signed by' : 'Ended by'}<input id="e_signer" value="${esc(d.signer || '')}" autocomplete="off"></label><label>Recorded by<input id="e_by" value="${esc(me() || '')}" autocomplete="off"></label></div>
    <div class="btns"><button class="small ghost danger" data-act="end">${K.local ? 'Record termination' : 'Record the end'}</button><button class="small ghost" data-act="doc-termination">${K.local ? 'Termination order' : 'Order ending it'}</button></div>`,
    K.local ? 'An order ending a local state of disaster needs the same publicity and filing as the declaration (418.108(c)).' : ''));
  else {
    const T = d.termination || {};
    out.push(stepBlock('st-end', K.local ? 'Terminated' : 'Ended', true, `<p>Effective ${esc(fmt(d.endedAt))}${T.signer ? `, signed by <b>${esc(T.signer)}</b> <span class="typed">typed, not verified</span>` : ''}${d.endedBy ? `. Recorded by ${esc(d.endedBy)}` : ''}.</p><div class="btns"><button class="small ghost" data-act="doc-termination">${K.local ? 'Termination order' : 'Order ending it'}</button></div>`));
    if (K.local) {
      out.push(stepBlock('st-tfile', `Termination filed with the ${K.filedWith}`, !!T.filedAt, T.filedAt ? `<p>Filed ${esc(fmt(T.filedAt))}${T.filedBy ? ` by ${esc(T.filedBy)}` : ''}.</p>` : `${whenBy('tf_at', 'tf_by')}<div class="btns"><button class="small primary-soft" data-act="tfile">Record filing</button></div>`, '418.108(c).'));
      out.push(stepBlock('st-tpub', 'Termination published', !!T.publicizedAt, T.publicizedAt ? `<p>Given publicity ${esc(fmt(T.publicizedAt))}${T.publicizedBy ? ` by ${esc(T.publicizedBy)}` : ''}.</p>` : `${whenBy('tp_at', 'tp_by')}<div class="btns"><button class="small primary-soft" data-act="tpub">Record publicity</button></div>`, '418.108(c).'));
    }
  }
  return out.join('');
}

/** Burn ban and fireworks orders: prepared, attorney review, agenda, adopted by court order, filed, published, expired or rescinded. */
function orderStepsHTML(d) {
  const K = kindOf(d), out = [], r = d.attorneyReview || {}, hist = d.reviewHistory || [], ended = !!d.endedAt, adopted = !!d.signedAt;
  out.push(stepBlock('st-prep', 'Prepared', !!d.preparedAt,
    d.preparedAt ? `<p>Prepared by <b>${esc(d.preparedBy || 'no name given')}</b>${d.preparedTitle ? `, ${esc(d.preparedTitle)}` : ''} <span class="typed">typed, not verified</span>, ${esc(fmt(d.preparedAt))}.</p>`
      : `<div class="row"><label>Prepared by<input id="pr_by" value="${esc(me() || '')}" autocomplete="off"></label><label>Title<input id="pr_title" value="${esc(d.preparedTitle || 'County Fire Marshal')}" autocomplete="off"></label></div><div class="btns"><button class="small primary-soft" data-act="prepare">Record prepared</button></div>`,
    'Usually the County Fire Marshal prepares the order.'));
  const past = hist.map(h => `<p class="faint">${esc(fmt(h.reviewedAt))}: ${h.reopenedAt ? `approval set aside to reopen for changes ${esc(fmt(h.reopenedAt))}` : 'returned with changes'}${h.reviewer ? ` (${esc(h.reviewer)})` : ''}${h.comments ? `: ${esc(h.comments)}` : ''}.</p>`).join('');
  let rb;
  if (r.reviewedAt && r.result === 'approved') rb = `<p>Sent ${esc(fmt(r.sentAt))}. <b>Approved</b> ${esc(fmt(r.reviewedAt))}${r.reviewer ? ` by <b>${esc(r.reviewer)}</b> <span class="typed">typed, not verified</span>` : ''}${r.comments ? `. Comments: ${esc(r.comments)}` : ''}.</p>${adopted ? '' : '<div class="btns"><button class="small ghost" data-act="reopen">Reopen for changes</button></div>'}`;
  else if (r.sentAt && !r.reviewedAt) rb = `<p>Sent to the county attorney ${esc(fmt(r.sentAt))}. Waiting for review.</p>
    <div class="row"><label>Reviewed<input type="datetime-local" id="ar_at" value="${localInput(Date.now())}"></label><label>Reviewer<input id="ar_by" placeholder="County attorney" autocomplete="off"></label><label>Result<select id="ar_res">${opt('approved', 'Approved', '')}${opt('returned', 'Returned with changes', '')}</select></label></div>
    <label>Comments<input id="ar_com" placeholder="Any changes asked for" autocomplete="off"></label><div class="btns"><button class="small primary-soft" data-act="areview">Record the review</button></div>`;
  else rb = `${r.result === 'returned' ? `<p class="dcwarn">Returned with changes ${esc(fmt(r.reviewedAt))}${r.reviewer ? ` by ${esc(r.reviewer)}` : ''}${r.comments ? `: ${esc(r.comments)}` : ''}. Make the changes in Details, then send it again.</p>` : ''}
    <div class="row"><label>Sent to the county attorney<input type="datetime-local" id="ar_sent" value="${localInput(Date.now())}"></label></div><div class="btns"><button class="small primary-soft" data-act="tosend">Record sent for review</button></div>`;
  out.push(stepBlock('st-review', 'County attorney review', attorneyApproved(d), past + rb, 'The DRAFT mark stays on this order until the review is recorded here as approved. Names are typed, not verified.'));
  if (!d.bbCase) out.push(stepBlock('st-agenda', 'On the Commissioners Court agenda', !!d.agendaAt,
    `${d.agendaAt ? `<p>Meeting ${esc(fmt(d.agendaAt))}.</p>` : ''}${adopted ? '' : `<div class="row"><label>Meeting date<input type="datetime-local" id="ag_at" value="${dtv(d.agendaAt)}"></label><div class="btns dcbtnrow"><button class="small" data-act="agenda">Save meeting</button></div></div>`}`));
  if (!d.bbCase || adopted) out.push(stepBlock('st-sign', 'Adopted by court order', adopted,
    adopted ? `<p>Adopted ${esc(fmt(d.signedAt))}${d.number ? `, <b>${esc(d.number)}</b>` : ''}${d.signedBy ? `. Recorded by ${esc(d.signedBy)}` : ''}.</p>${ended ? '' : '<div class="btns"><button class="small ghost" data-act="unadopt">Undo adoption record</button></div>'}`
      : `<div class="row"><label>Date and time adopted<input type="datetime-local" id="g_at" value="${d.agendaAt ? dtv(d.agendaAt) : ''}"></label><label>Order or minute number<input id="g_no" value="${esc(d.number || '')}" placeholder="Court Order 2026-41" autocomplete="off"></label><label>Recorded by<input id="g_by" value="${esc(me() || '')}" autocomplete="off"></label></div>
        <div class="btns"><button class="small primary" data-act="adopt">Record adoption</button></div>`,
    adopted ? '' : 'The clock starts at adoption by the court, not at a signature.'));
  if (!adopted) return out.join('');
  out.push(stepBlock('st-file', `Filed with the ${K.filedWith}`, !!d.filedAt,
    d.filedAt ? `<p>Filed ${esc(fmt(d.filedAt))}${d.filedBy ? ` by ${esc(d.filedBy)}` : ''}.</p><div class="btns"><button class="small ghost" data-act="unfile">Clear</button></div>` : `${whenBy('f_at', 'f_by')}<div class="btns"><button class="small primary-soft" data-act="file">Record filing</button></div>`));
  out.push(stepBlock('st-pub', 'Published', !!d.publicizedAt,
    d.publicizedAt ? `<p>Given publicity ${esc(fmt(d.publicizedAt))}${d.publicizedWhere ? ` (${esc(d.publicizedWhere)})` : ''}${d.publicizedBy ? ` by ${esc(d.publicizedBy)}` : ''}.</p><div class="btns"><button class="small ghost" data-act="unpub">Clear</button></div>`
      : `${whenBy('p_at', 'p_by', 'Who did it', '<label>Where<input id="p_where" placeholder="County website, news release" autocomplete="off"></label>')}<div class="btns"><button class="small primary-soft" data-act="pub">Record publicity</button></div>`));
  out.push(ended ? stepBlock('st-end', 'Rescinded', true, `<p>Rescinded effective ${esc(fmt(d.endedAt))}${d.termination?.order ? ` (${esc(d.termination.order)})` : ''}${d.endedBy ? `. Recorded by ${esc(d.endedBy)}` : ''}.</p>`)
    : stepBlock('st-end', 'Rescind before it expires', false, `<div class="row"><label>Effective<input type="datetime-local" id="e_at" value="${localInput(Date.now())}"></label><label>Court order<input id="e_signer" placeholder="Court Order 2026-55" autocomplete="off"></label><label>Recorded by<input id="e_by" value="${esc(me() || '')}" autocomplete="off"></label></div><div class="btns"><button class="small ghost danger" data-act="end">Record rescission</button><button class="small ghost" data-act="doc-termination">Order ending it</button></div>`, 'Otherwise it expires on its own at the end date.'));
  return out.join('');
}

function docBoxHTML(d) {
  const id = templateId(d, S.doc), rv = reviewOf(reviews(), id), docs = [['declaration', isLocal(d) ? 'Declaration' : 'Order']];
  if (isLocal(d) && d.signedAt) docs.push(['renewal', 'Continuation order']);
  if (d.signedAt) docs.push(['termination', isLocal(d) ? 'Termination order' : 'Order ending it']);
  const order = isCourtOrder(d) && S.doc === 'declaration', ap = attorneyApproved(d);
  const revBox = order ? (ap ? `<p>Approved by the county attorney${d.attorneyReview.reviewer ? `, <b>${esc(d.attorneyReview.reviewer)}</b>` : ''}, ${esc(fmt(d.attorneyReview.reviewedAt))} <span class="typed">typed, not verified</span>.</p>` : '<p class="hint">This order carries DRAFT until its county attorney review is recorded as approved (Steps).</p>') : null;
  return `${order && ap ? '' : `<div class="dcbanner">${esc(DRAFT_BANNER)}</div>`}
    <div class="row"><label>Document<select id="docSel">${docs.map(([k, l]) => opt(k, l, S.doc)).join('')}</select></label><label>Template<input value="${esc(TEMPLATE_LABELS(id))}" disabled></label></div>
    <div class="dcrev">${revBox ?? (rv ? `<p>Reviewed by <b>${esc(rv.name)}</b> on ${esc(rv.date)} <span class="typed">typed on this device, not verified</span>. <button class="small ghost" data-act="unreview">Clear</button></p>`
      : `<p class="hint">Until someone records the county attorney's review of this template on this device, its PDF and print carry DRAFT, NOT REVIEWED.</p><div class="row"><label>Reviewed by (name)<input id="rv_name" placeholder="County attorney" autocomplete="off"></label><label>Date<input type="date" id="rv_date"></label></div><div class="btns"><button class="small" data-act="review">Record review of this template</button></div>`)}</div>
    <div class="btns"><button class="small primary" data-act="gen">Generate for review</button><button class="small" data-act="print">Print</button><button class="small" data-act="pdf">Download PDF</button><button class="small" data-act="ics">Add deadlines to calendar</button>${d.signedAt ? '' : '<button class="small ghost danger" data-act="del">Remove draft</button>'}</div>
    <div id="docPrev" class="${S.preview ? '' : 'hidden'}"><div class="dcprevh">Preview <span class="ast">NOT SENT</span></div><div class="legaldoc${d.exercise ? ' ex' : ''}">${S.preview ? docHtml(buildDoc(d, { doc: S.doc, reviews: reviews() })) : ''}</div></div>`;
}

/** Full rebuild, or with mode 'head' only the status, clocks and gaps (so typing in the form or steps is never lost). */
function renderDetail(mode = 'full') {
  const d = cur();
  if (!d) { S.open = null; $('#detail').classList.add('hidden'); $('#listView').classList.remove('hidden'); return; }
  $('#listView').classList.add('hidden'); $('#detail').classList.remove('hidden');
  const t = Date.now(), s = declStatus(d, t), inc = incOf(d.incidentId);
  const gaps = declGaps(d, { reviewed: !!reviewOf(reviews(), templateId(d)), now: t });
  const soft = mode === 'head' && $('#dHead') && $('#detail').dataset.id === d.id;
  $('#detail').dataset.id = d.id;
  const head = `<div id="dHead"><div class="btns"><button class="small ghost" data-act="back">← All declarations and orders</button></div>
    ${d.exercise ? '<p class="dcex"><b>EXERCISE.</b> This record belongs to an exercise. Its documents carry EXERCISE and it never shows on real dashboards.</p>' : ''}
    <section class="clsec"><h2>${esc(declTitle(d))} ${pill(STATUS[s].color, statusLabel(d, t))}</h2>
    <p class="dcstat ${s === 'lapsed' ? 'bad' : gaps.some(g => /within 24 hours/.test(g)) ? 'warn' : ''}">${esc(statusText(d, t))}</p>
    <div class="dcmetrics">${clocks(d, t).map(c => `<div class="dcm ${c.state}"><div class="n">${esc(c.label)}</div><div class="v">${c.state === 'not-running' ? 'Not running' : c.state === 'stopped' ? 'Stopped' : c.state === 'lapsed' ? (isLocal(d) || c.key === 'sixty' ? 'Lapsed' : 'Expired') : c.ends ? esc(leftText(c.left)) : 'Until ended'}</div><div class="note">${esc(c.note)}</div></div>`).join('')}</div>
    ${gaps.length ? `<div class="dcgaps">${gaps.map(g => `<div>⚠ ${esc(g)}</div>`).join('')}</div>` : ''}
    <p class="hint">${esc(kindOf(d).label)}${kindOf(d).authority ? `, ${esc(kindOf(d).authority)}` : ''}${inc ? ` · incident: ${esc(inc.name || '')}` : ' · not tied to an incident'}${d.src === 'wfms' ? ' · brought in from the Wildland Fire tool' : ''}</p></section></div>`;
  if (soft) { $('#dHead').outerHTML = head; if (!S.preview) $('#docPrev')?.classList.add('hidden'); return; }
  {
    $('#detail').innerHTML = `${head}${d.kind === 'burnban' && d.bbCase ? `<section class="clsec bbcase" id="bbCase">${caseHTML(d)}</section>` : ''}
      <div class="dccols"><section class="clsec"><h2>Details</h2><div id="dForm">${formHTML(d)}</div></section>
      <section class="clsec"><h2>Steps</h2><div id="dSteps">${stepsHTML(d)}</div></section></div>
      <section class="clsec"><h2>Document</h2><div id="dDoc">${docBoxHTML(d)}</div></section>`;
  }
}

function render() {
  renderTop(); renderAlert();
  if (S.open) renderDetail(); else { $('#detail').classList.add('hidden'); $('#listView').classList.remove('hidden'); renderList(); }
}

// ── actions ────────────────────────────────────────────────────────────
function generated(d) { const doc = buildDoc(d, { reviews: reviews() }); return { at: now(), by: me(), templateId: doc.id, version: doc.version, reviewed: doc.reviewed, text: docText(doc) }; }
function download(name, data, type) { const u = URL.createObjectURL(new Blob([data], { type })); const a = document.createElement('a'); a.href = u; a.download = name; document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(u); a.remove(); }, 2000); }
function printDoc(d) {
  const doc = buildDoc(d, { doc: S.doc, reviews: reviews() });
  const w = window.open('', '_blank'); if (!w) return toast('Allow pop-ups to print.', true);
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(fileName(d, 'pdf', S.doc).replace(/\.pdf$/, ''))}</title><style>
    body{font:12pt/1.5 Georgia,'Times New Roman',serif;color:#111;max-width:7in;margin:0.6in auto;padding:0 16px;position:relative}
    p{margin:0 0 10px} p.c{text-align:center;margin:0 0 2px}
    .ldex{color:#b00;font:700 11pt Arial,sans-serif;text-align:center;border:2px solid #b00;padding:4px;margin-bottom:12px}
    .lddraft{color:#b45f00;font:700 10pt Arial,sans-serif;text-align:center;margin-bottom:12px}
    .ldwm{position:fixed;top:40%;left:0;right:0;text-align:center;font:700 120px Arial,sans-serif;color:rgba(200,0,0,.12);transform:rotate(-35deg);pointer-events:none;z-index:0}
    @media print{body{margin:0 auto}}</style></head><body>${docHtml(doc)}</body></html>`);
  w.document.close(); setTimeout(() => { try { w.focus(); w.print(); } catch { /* the window was closed */ } }, 300);
}

function act(a, d) {
  const K = kindOf(d);
  if (a === 'back') return openDetail(null);
  if (a === 'gen') { S.preview = true; if (!d.signedAt) d = save(d, { generated: generated(d) }); renderDetail(); $('#docPrev')?.scrollIntoView({ block: 'start' }); return; }
  if (a === 'print') return printDoc(d);
  if (a === 'pdf') { download(fileName(d, 'pdf', S.doc), pdfBytes(declPdf(d, { doc: S.doc, reviews: reviews() })), 'application/pdf'); return toast(`Downloaded ${fileName(d, 'pdf', S.doc)}.`); }
  if (a === 'ics') { if (!d.signedAt && !d.hearingAt) return toast('Record the signature first. The clocks do not start until it is signed.', true); download(fileName(d, 'ics').replace(/\.ics$/, '-deadlines.ics'), icsFor([d]), 'text/calendar'); return; }
  if (a === 'doc-renewal' || a === 'doc-termination') { S.doc = a.slice(4); S.preview = true; renderDetail(); $('#docPrev')?.scrollIntoView({ block: 'start' }); return; }
  if (a === 'review') {
    const name = val('rv_name'), date = val('rv_date'); if (!name || !date) return toast('Give the reviewer name and the date.', true);
    const id = templateId(d, S.doc); store.saveSettings({ declReviews: { ...reviews(), [id]: { name, date, typed: true, version: TEMPLATE_VERSION, recordedBy: me() || '', recordedAt: now() } } });
    toast(`Review recorded for ${TEMPLATE_LABELS(id)} on this device (typed, not verified).`); return renderDetail();
  }
  if (a === 'unreview') { const id = templateId(d, S.doc), r = { ...reviews() }; delete r[id]; store.saveSettings({ declReviews: r }); return renderDetail(); }
  if (!needMe()) return;
  if (a === 'send') { const to = val('s_to'); save(d, { sentAt: now(), sentTo: to, generated: d.generated || generated(d) }, 'sent'); toast('Marked sent for signature. Nothing was emailed.'); }
  else if (a === 'sign') {
    const at = toUTC(val('g_at')); if (!at) return toast(`Enter the date and time it was ${K.order ? 'adopted' : 'signed'}.`, true);
    if (Date.parse(at) > Date.now() + 5 * 60000) return toast('That time is in the future. Record it once it has happened.', true);
    const signer = val('g_signer'), by = val('g_by');
    if (!by) return toast('Give the name of the person recording it.', true);
    if (!signer && !confirm('No signing official is named. Record it anyway?')) return;
    const patch = { signedAt: at, signer, signerTitle: val('g_title'), signedBy: by, generated: d.generated || generated({ ...d, signedAt: at, signer }) };
    if (d.kind === 'burnban' && !d.until) patch.until = banEnds(at);
    const r = save(d, patch, 'signed'); syncBurnBan(r);
    toast(`${K.order ? 'Adoption' : 'Signature'} recorded. ${statusText(r)}`);
  } else if (a === 'prepare') { const by = val('pr_by'); if (!by) return toast('Give the name of the person who prepared it.', true); save(d, { preparedAt: now(), preparedBy: by, preparedTitle: val('pr_title') }, 'prepared');
  } else if (a === 'tosend') { if (!d.preparedAt) return toast('Record who prepared it first.', true); const at = toUTC(val('ar_sent')); if (!at) return toast('Enter the date sent.', true); save(d, { attorneyReview: { sentAt: at, reviewedAt: null, reviewer: '', comments: '', result: null }, generated: generated(d) }, 'tosent');
  } else if (a === 'areview') {
    const at = toUTC(val('ar_at')), res = $('#ar_res').value, reviewer = val('ar_by'), comments = val('ar_com');
    if (!at || !reviewer) return toast('Give the review date and the reviewer name.', true);
    const ar = { ...d.attorneyReview, reviewedAt: at, reviewer, comments, result: res, recordedBy: me() };
    const patch = { attorneyReview: ar };
    if (res === 'returned') patch.reviewHistory = [...(d.reviewHistory || []), ar];
    save(d, patch, res === 'approved' ? 'approved' : 'returned');
  } else if (a === 'reopen') {
    if (!confirm('Reopen this order for changes? The approval no longer applies and the county attorney must review it again.')) return;
    save(d, { attorneyReview: null, reviewHistory: [...(d.reviewHistory || []), { ...d.attorneyReview, reopenedAt: now(), reopenedBy: me() }] }, 'reopened');
  } else if (a === 'agenda') { const at = toUTC(val('ag_at')); if (!at) return toast('Enter the meeting date.', true); save(d, { agendaAt: at }, 'agenda');
  } else if (a === 'adopt') {
    const at = toUTC(val('g_at')); if (!at) return toast('Enter the date and time the court adopted it.', true);
    if (Date.parse(at) > Date.now() + 5 * 60000) return toast('That time is in the future. Record it once the court has adopted it.', true);
    const no = val('g_no'), by = val('g_by'); if (!by) return toast('Give the name of the person recording it.', true);
    if (!attorneyApproved(d) && !confirm('The county attorney approval is not recorded on this order. Record the adoption anyway?')) return;
    if (!no && !confirm('No court order or minute number. Record the adoption anyway?')) return;
    const patch = { signedAt: at, adoptedAt: at, number: no, signedBy: by };
    if (d.kind === 'burnban' && !d.until) patch.until = banEnds(at);
    const r = save(d, patch, 'signed'); syncBurnBan(r);
    toast(`Adoption recorded. ${statusText(r)}`);
  } else if (a === 'unadopt') {
    if (!confirm('Undo the adoption record? The clock stops. This is logged.')) return;
    const r = save(d, { signedAt: null, adoptedAt: null, signedBy: '', until: d.kind === 'burnban' ? null : d.until }, 'unadopted', { by: me() }); syncBurnBan(r);
  } else if (a === 'unsign') {
    if (!confirm(`Undo the ${K.order ? 'adoption' : 'signature'} record? The clocks stop. This is logged.`)) return;
    const r = save(d, { signedAt: null, signedBy: '', until: d.kind === 'burnban' ? null : d.until }, 'unsigned', { by: me() }); syncBurnBan(r);
  } else if (a === 'file') { const at = toUTC(val('f_at')); if (!at) return toast('Enter the date and time.', true); save(d, { filedAt: at, filedBy: val('f_by') }, 'filed'); }
  else if (a === 'unfile') { if (!confirm('Clear the filing record?')) return; save(d, { filedAt: null, filedBy: '' }); logStep('filing record cleared', d); }
  else if (a === 'pub') { const at = toUTC(val('p_at')); if (!at) return toast('Enter the date and time.', true); save(d, { publicizedAt: at, publicizedBy: val('p_by'), publicizedWhere: val('p_where') }, 'published'); }
  else if (a === 'unpub') { if (!confirm('Clear the publicity record?')) return; save(d, { publicizedAt: null, publicizedBy: '', publicizedWhere: '' }); logStep('publicity record cleared', d); }
  else if (a === 'hearing') { const at = toUTC(val('h_at')); save(d, { hearingAt: at }, at ? 'hearing' : null); }
  else if (a === 'renew') {
    const consentAt = toUTC(val('r_at')), until = toUTC(val('r_until'));
    if (!consentAt || !until) return toast('Give when consent was given and the date it is continued to.', true);
    if (Date.parse(until) <= Date.parse(consentAt)) return toast('The new end must be after the consent.', true);
    const e = declEnds(d);
    if (e && Date.parse(consentAt) > Date.parse(e) && !confirm(`It lapsed ${fmt(e)}, before this consent. A continuation after it lapsed may not be valid. Record it anyway?`)) return;
    const r = { at: consentAt, consentAt, until, order: val('r_order'), body: $('#r_body').value, by: me(), recordedAt: now() };
    save(d, { renewals: [...(d.renewals || []), r] }, 'continued', r);
  } else if (a === 'fwreq') { const at = toUTC(val('x_req')); if (!at) return toast('Enter the date and time.', true); save(d, { fireworksExtension: { requestedAt: at, requestedBy: val('x_by'), grantedAt: null, until: null } }, 'fwrequested'); }
  else if (a === 'fwgrant') { const at = toUTC(val('x_at')), until = toUTC(val('x_until')); if (!at || !until) return toast('Give when it was granted and the new end.', true); save(d, { fireworksExtension: { ...(d.fireworksExtension || {}), grantedAt: at, until } }, 'fwgranted'); }
  else if (a === 'end') {
    const at = toUTC(val('e_at')); if (!at) return toast('Enter when it takes effect.', true);
    if (!confirm(isCourtOrder(d) ? 'Record that the Commissioners Court rescinded this order?' : K.local ? 'Record the termination? 418.108(c) requires the order ending a local state of disaster to be given prompt and general publicity and filed promptly, the same as the declaration.' : 'Record that this order has ended?')) return;
    const r = save(d, { endedAt: at, endedBy: val('e_by') || me(), termination: { signer: isCourtOrder(d) ? '' : val('e_signer'), order: isCourtOrder(d) ? val('e_signer') : '', signedAt: at, filedAt: null, filedBy: '', publicizedAt: null, publicizedBy: '' } }, 'ended'); syncBurnBan(r);
  } else if (a === 'tfile') { const at = toUTC(val('tf_at')); if (!at) return toast('Enter the date and time.', true); save(d, { termination: { ...(d.termination || {}), filedAt: at, filedBy: val('tf_by') } }, 'tfiled'); }
  else if (a === 'tpub') { const at = toUTC(val('tp_at')); if (!at) return toast('Enter the date and time.', true); save(d, { termination: { ...(d.termination || {}), publicizedAt: at, publicizedBy: val('tp_by') } }, 'tpublished'); }
  else if (a === 'del') { if (d.signedAt) return toast('A signed record can only be ended, not removed.', true); if (!confirm('Remove this draft? It is kept as a deleted record for sync.')) return; logStep('deleted', d); store.remove('declarations', d.id); return openDetail(null); }
  renderDetail();
}

// ── events ─────────────────────────────────────────────────────────────
$('#inc').addEventListener('change', (e) => { S.inc = e.target.value; if (S.inc && S.inc !== 'none') store.saveSettings({ lastIncident: S.inc }); const u = new URL(location.href); if (S.inc && S.inc !== 'none') u.searchParams.set('incident', S.inc); else u.searchParams.delete('incident'); history.replaceState(null, '', u); render(); });
$('#me').addEventListener('change', (e) => { setCurrentUser(e.target.value.trim()); });
document.addEventListener('change', (e) => {
  if (e.target.id === 'n_kind' || e.target.id === 'n_inc') return syncNew();
  if (e.target.id === 'docSel') { S.doc = e.target.value; S.preview = false; return renderDetail(); }
  const d = cur(); if (!d) return;
  const f = e.target.dataset.f, c = e.target.dataset.c;
  if (f) {
    if (locked(d) && !['incidentId', 'number', 'note', 'until'].includes(f)) return;
    let v = e.target.type === 'datetime-local' ? toUTC(e.target.value) : e.target.value.trim();
    if (f === 'incidentId') { v = v || null; const i = incOf(v); if (i && !!i.exercise !== !!d.exercise) return toast('An exercise record links only to an exercise incident, and a real one only to a real incident.', true); }
    if (f === 'until' && d.kind === 'burnban' && v && d.signedAt && Date.parse(v) > Date.parse(banEnds(d.signedAt)) + 60000) toast('That is more than 90 days after adoption (Local Government Code 352.081).', true);
    const patch = { [f]: v };
    if (f === 'hazard') { patch.clauses = { ...d.clauses, burning: FIRE_HAZARDS.includes(v) && isLocal(d), fireworks: FIRE_HAZARDS.includes(v) && d.kind === 'county' }; patch.template = templateId({ ...d, hazard: v }); }
    const r = store.put('declarations', { id: d.id, ...patch });
    if (f === 'incidentId' && v) logStep('linked to this incident', r);
    if (f === 'until') syncBurnBan(r);
    if (f === 'hazard') { $('#dForm').innerHTML = formHTML(r); $('#dDoc').innerHTML = docBoxHTML(r); }
    S.preview = false; renderDetail('head');
  } else if (c) {
    if (locked(d)) return;
    store.put('declarations', { id: d.id, clauses: { ...d.clauses, [c]: e.target.checked } });
    S.preview = false; renderDetail('head');
  }
});
document.addEventListener('click', (e) => {
  const fb = e.target.closest('[data-filter]'); if (fb) { S.filter = fb.dataset.filter; $$('[data-filter]').forEach(b => b.classList.toggle('on', b === fb)); return renderList(); }
  if (e.target.id === 'bNew') return openNew();
  if (e.target.id === 'n_go') return createNew();
  if (e.target.id === 'n_cancel') return closeNew();
  if (e.target.id === 'bCsv') { const I = Object.fromEntries(store.list('incidents').map(i => [i.id, i])); return download(`declarations-${ymd(Date.now())}.csv`, toCsv(csvRows(shown(), { incidents: I })), 'text/csv'); }
  if (e.target.id === 'bIcs') { const L = shown().filter(d => d.signedAt || d.hearingAt); if (!L.length) return toast('Nothing signed yet, so there are no deadlines.', true); return download(`declaration-deadlines-${ymd(Date.now())}.ics`, icsFor(L), 'text/calendar'); }
  const o = e.target.closest('[data-open-btn]')?.dataset.openBtn || (!e.target.closest('button, a, input, select') && e.target.closest('[data-open]')?.dataset.open);
  if (o) return openDetail(o);
  const a = e.target.closest('[data-act]')?.dataset.act; if (a) { const d = cur(); if (d) act(a, d); }
});
let pend = null;
const later = () => { if (pend) return; pend = setTimeout(() => { pend = null; if (S.newForm) return; if (S.open && $('#detail').dataset.id === S.open) { renderTop(); renderAlert(); return renderDetail('head'); } render(); }, 0); };
for (const c of ['declarations', 'incidents', 'settings']) store.on(c, later);
setInterval(() => { if (document.activeElement?.closest?.('#dSteps, #dDoc, #dForm, #f-new, #bbCase')) return renderAlert(); render(); }, 30000);

// ── start ──────────────────────────────────────────────────────────────
const q = new URLSearchParams(location.search);
S.inc = q.get('incident') || '';
S.open = q.get('id') && store.get('declarations', q.get('id')) ? q.get('id') : null;
try {
  const m = migrateWfmsDeclarations();
  if (m.imported) $('#migNote').innerHTML = `<p class="dcmig">Imported ${m.imported} declaration${m.imported === 1 ? '' : 's'} from the Wildland Fire tool. The old copies are left as they were; Settings can remove them once you have checked these.</p>`;
  else if (m.errors.length) $('#migNote').innerHTML = `<p class="dcmig err">Could not bring in some Wildland Fire declarations: ${esc(m.errors.join('; '))}</p>`;
} catch (err) { console.warn('Wildland Fire import', err); }
import('./burnban.js').then(({ mountPanel }) => { mountPanel($('#bbPanel'), toast); if (location.hash === '#burnban') $('#bbPanel').scrollIntoView(); });
mountCase($('#detail'), { cur, save, toast, syncBurnBan, rerender: () => { const y = window.scrollY; renderDetail(); window.scrollTo(0, y); } });
setInterval(() => BBW.tickTimers(document), 60000);
if (q.has('bbstart')) {
  const d = BBW.startCase(q.get('bbstart'));
  const u = new URL(location.href); u.searchParams.delete('bbstart'); history.replaceState(null, '', u);
  if (d) { if (d.createdAt === d.updatedAt) logStep('burn ban case started', d); openDetail(d.id); setTimeout(() => $('#bbCase')?.scrollIntoView({ block: 'start' }), 60); } else { render(); toast('No burn ban recommendation to start from. Check the Burn Ban Watch below.', true); }
} else if (q.get('new')) { render(); openNew({ kind: q.get('new'), hazard: q.get('hazard') || undefined }); } else render();
