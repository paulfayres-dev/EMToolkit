// Resource Requests page: a status board per incident, from request to release.
import * as store from './store.js';
import { esc } from './store.js';
import { mountShell } from './shell.js';
import { currentUser, setCurrentUser, directory, positionOf } from './messaging.js';
import { ORIGINS } from './eoc.js';
import { RESOURCE_TYPES, CHECKIN_PLACES, datalist, used, knownAgencies } from './lists.js';
import { phoneInput, readPhone } from './phone.js';
import { buildContext, packet } from './icsforms.js';
import * as RQ from './requests.js';
import { when, localInput } from './when.js';

mountShell({ module: 'resources', incident: true });
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const S = { inc: null, show: 'open', modal: null };
const pad2 = (n) => String(n).padStart(2, '0');
const isoOf = (v) => { const t = Date.parse(v); return isFinite(t) ? new Date(t).toISOString() : ''; };
function toast(msg, err) { const t = $('#toast'); t.innerHTML = msg; t.classList.toggle('err', !!err); t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), 4500); }
const me = () => currentUser();
const who = () => ({ by: me(), position: positionOf(me(), S.inc) });

// ── data ────────────────────────────────────────────────────────────────
const incs = () => store.list('incidents').sort((a, b) => (a.status === 'closed') - (b.status === 'closed') || b.updatedAt.localeCompare(a.updatedAt));
const reqs = () => store.list('requests', r => r.incidentId === S.inc).sort((a, b) => b.n - a.n);
const shown = () => reqs().filter(r => S.show === 'all' || RQ.isOpen(r));
const late = (r) => r.neededBy && Date.parse(r.neededBy) < Date.now() && ['requested', 'approved', 'ordered', 'enroute'].includes(r.status);
const PR_ORDER = { urgent: 0, routine: 1, low: 2 };
/** What a unit that arrived is doing now, from the Incident Log assignments. */
function unitState(u) {
  if (u.checkOut) return 'released';
  const a = store.list('assignments', a => a.incidentId === S.inc && (a.resources || []).includes(u.id) && !['complete', 'cancelled'].includes(a.status)).sort((x, y) => (y.n || 0) - (x.n || 0))[0];
  return a ? `A${a.n} ${({ assigned: 'assigned', enroute: 'en route', onscene: 'on scene' })[a.status] || a.status}` : 'available';
}

// ── render ──────────────────────────────────────────────────────────────
const COLS = [
  { id: 'requested', title: 'Requested', st: ['requested'] },
  { id: 'approved', title: 'Approved, to order', st: ['approved'] },
  { id: 'moving', title: 'Ordered and en route', st: ['ordered', 'enroute'] },
  { id: 'arrived', title: 'Arrived', st: ['arrived'] },
  { id: 'closed', title: 'Released and cancelled', st: ['released', 'cancelled'], all: true },
];
function renderTop() {
  const sel = $('#inc'), list = incs();
  sel.innerHTML = list.length ? list.map(i => `<option value="${i.id}">${i.exercise ? 'EXERCISE · ' : ''}${esc(i.name)}${i.status === 'closed' ? ' (closed)' : ''}</option>`).join('') : '<option value="">No incidents yet</option>';
  if (!list.some(i => i.id === S.inc)) S.inc = list.find(i => i.status !== 'closed')?.id || list[0]?.id || null;
  sel.value = S.inc || '';
  const inc = S.inc && store.get('incidents', S.inc);
  document.body.classList.toggle('exercise', !!inc?.exercise);
  $('#dirNames').innerHTML = directory().names.map(n => `<option>${esc(n)}</option>`).join('');
}
function card(r) {
  const units = (r.units || []).map(id => store.get('roster', id)).filter(Boolean);
  const st = RQ.RR_STATUS[r.status] || { label: r.status };
  const partial = units.length && units.length < RQ.qtyOf(r) && r.status !== 'arrived';
  const btn = (a, label, cls = '') => `<button class="small ${cls}" data-a="${a}">${label}</button>`;
  const acts = {
    requested: [btn('approve', 'Approve', 'go'), btn('edit', 'Edit'), btn('cancel', 'Cancel')],
    approved: [btn('order', 'Order…', 'go'), btn('edit', 'Edit'), btn('cancel', 'Cancel')],
    ordered: [btn('enroute', 'En route', 'go'), btn('arrive', 'Arrived…'), btn('unable', 'Unable to fill'), btn('cancel', 'Cancel')],
    enroute: [btn('arrive', 'Arrived…', 'go'), btn('unable', 'Unable to fill'), btn('cancel', 'Cancel')],
    arrived: [btn('release', 'Release', 'go')],
  }[r.status] || [];
  const tried = !(r.tried || []).length ? '' : r.status === 'approved' ? `<div class="rl muted">Could not fill from ${esc(r.tried.map(RQ.sourceLabel).join(', '))}. Next: <b>${esc(RQ.sourceLabel(RQ.nextSource(r)))}</b></div>`
    : `<div class="rl muted small">Tried first: ${esc(r.tried.map(RQ.sourceLabel).join(', '))}</div>`;
  return `<article class="rq pr-${r.priority} ${late(r) ? 'late' : ''}" data-id="${r.id}">
    <div class="rh"><b class="rno">${esc(RQ.rrNo(r))}</b><span class="pri">${esc(RQ.PRIORITY[r.priority] || r.priority)}</span>${late(r) ? '<span class="lt">Overdue</span>' : ''}<span class="st">${esc(st.label)}</span></div>
    <div class="rw">${esc(RQ.qtyOf(r))} × ${esc(r.kind)}${r.type ? ` <span class="muted">${esc(r.type)}</span>` : ''}</div>
    ${r.details ? `<div class="rl">${esc(r.details)}</div>` : ''}
    ${r.mission ? `<div class="rl muted">For: ${esc(r.mission)}</div>` : ''}
    <div class="rl">${r.deliverTo ? `To <b>${esc(r.deliverTo)}</b>` : ''}${r.neededBy ? ` by <b>${esc(when(r.neededBy))}</b>` : ''}</div>
    ${r.source ? `<div class="rl">${esc(RQ.sourceLabel(r.source))}${r.supplier ? `: ${esc(r.supplier)}` : ''}${r.orderNo ? ` · ${esc(RQ.ORDER_LABEL[r.source] || 'Order')} ${esc(r.orderNo)}` : ''}${r.eta && ['ordered', 'enroute'].includes(r.status) ? ` · ETA ${esc(when(r.eta))}` : ''}</div>` : ''}
    ${tried}
    ${RQ.isStar(r) ? `<div class="rl star">STAR${r.star?.no ? ` <b>${esc(r.star.no)}</b>` : ''}: ${r.star ? `${esc(RQ.STAR_STATUS[r.star.status]?.label || '')} · ${esc(RQ.STAR_LEVELS[r.star.level] || '')}${(r.star.actions || []).length ? ` · ${r.star.actions.filter(a => !['complete', 'cancelled'].includes(a.status)).length} of ${r.star.actions.length} actions open` : ''}` : 'not tracked yet'}</div>` : ''}
    ${partial ? `<div class="rl"><b>${units.length} of ${RQ.qtyOf(r)}</b> arrived</div>` : ''}
    ${units.length ? `<div class="units">${units.map(u => `<span class="unit ${u.checkOut ? 'out' : ''}">${esc(u.name)} <i>${esc(unitState(u))}</i></span>`).join('')}</div>` : ''}
    <div class="rl muted small">Asked by ${esc(r.requestedBy || '?')}${r.requestedPosition ? `, ${esc(r.requestedPosition)}` : ''} at ${esc(when(r.requestedAt))}${r.approvedBy ? ` · approved by ${esc(r.approvedBy)}` : ''}
      ${r.requestedBy ? ` · <a href="messages.html?to=${encodeURIComponent(r.requestedBy)}&incident=${encodeURIComponent(r.incidentId)}">message</a>` : ''}</div>
    <div class="ra">${acts.join('')}${RQ.isStar(r) || r.status === 'approved' ? '<button class="small ghost" data-a="star" title="Track the STAR to TDEM: route, status and the state actions">STAR</button>' : ''}<button class="small ghost" data-a="print" title="Print this request as an ICS 213RR">213RR</button></div>
  </article>`;
}
function render() {
  renderTop();
  const b = $('#board');
  if (!S.inc) { b.innerHTML = '<div class="emptyhint">Start an incident in the Incident Log first. Resource requests belong to an incident.</div>'; $('#sum').textContent = ''; return; }
  const all = reqs(), open = all.filter(RQ.isOpen);
  $('#sum').innerHTML = `${open.length} open${open.filter(r => r.priority === 'urgent').length ? ` · <b class="u">${open.filter(r => r.priority === 'urgent').length} urgent</b>` : ''}${open.filter(late).length ? ` · <b class="lt">${open.filter(late).length} overdue</b>` : ''}${all.length - open.length ? ` · ${all.length - open.length} closed` : ''}`;
  const list = shown();
  b.innerHTML = COLS.filter(c => !c.all || S.show === 'all').map(c => {
    const rs = list.filter(r => c.st.includes(r.status)).sort((x, y) => (PR_ORDER[x.priority] ?? 1) - (PR_ORDER[y.priority] ?? 1) || late(y) - late(x) || x.n - y.n);
    return `<section class="col"><h3>${esc(c.title)} <span>${rs.length}</span></h3>${rs.map(card).join('') || '<div class="emptycol">None</div>'}</section>`;
  }).join('');
}

// ── modal forms ─────────────────────────────────────────────────────────
function lists() {
  $('#lists').innerHTML = datalist('rTypes', used('requests', 'kind', RESOURCE_TYPES)) + datalist('rPlaces', used('requests', 'deliverTo', CHECKIN_PLACES))
    + datalist('rAg', knownAgencies()) + datalist('rSupp', used('requests', 'supplier'));
}
function open(mode, id) {
  if (!S.inc) { toast('Pick an incident first.', true); return; }
  if (!me()) { toast('Type your name in "You are" first, so each step is credited to you.', true); $('#me').focus(); return; }
  S.modal = { mode, id };
  const r = id ? store.get('requests', id) : null;
  const f = (lab, html, cls = '') => `<label class="${cls}">${lab}${html}</label>`;
  const v = (k) => esc(r?.[k] ?? '');
  lists();
  let title = '', body = '', ok = 'Save';
  if (mode === 'new' || mode === 'edit') {
    title = mode === 'new' ? 'New resource request' : `Edit ${RQ.rrNo(r)}`; ok = mode === 'new' ? 'Request' : 'Save';
    body = `<div class="g3">${f('Quantity', `<input id="q_qty" type="number" min="1" value="${v('qty') || 1}">`)}${f('What is needed', `<input id="q_kind" list="rTypes" value="${v('kind')}" placeholder="Ambulance (ALS), generator, sandbags">`, 'span2')}</div>
      <div class="g3">${f('Type or size', `<input id="q_type" value="${v('type')}" placeholder="Type 1, 100 kW">`)}${f('Priority', `<select id="q_pri">${Object.entries(RQ.PRIORITY).map(([k, l]) => `<option value="${k}"${(r?.priority || 'routine') === k ? ' selected' : ''}>${l}</option>`).join('')}</select>`)}${f('Needed by', `<input id="q_need" type="datetime-local" value="${localInput(r?.neededBy && Date.parse(r.neededBy))}">`)}</div>
      ${f('Details: specs, capabilities, staffing', `<textarea id="q_det" rows="2">${v('details')}</textarea>`)}
      ${f('What it is for (mission)', `<input id="q_mis" value="${v('mission')}" placeholder="Transport patients from the nursing home to Baylor Scott &amp; White">`)}
      <div class="g2">${f('Deliver or report to', `<input id="q_to" list="rPlaces" value="${v('deliverTo') || 'Staging area'}">`)}${f('Cost estimate', `<input id="q_cost" value="${v('cost')}" placeholder="$">`)}</div>
      ${f('Would also do, or suggested sources', `<input id="q_sub" value="${v('substitutes')}">`)}
      <div class="g2">${f('Requested by', `<input id="q_by" list="dirNames" value="${esc(r?.requestedBy || me())}">`)}${f('Requesting agency', `<input id="q_ag" list="rAg" value="${v('requestingAgency')}">`)}</div>
      <div class="g2">${f('Point of contact on arrival', `<input id="q_poc" value="${v('poc')}">`)}${f('Contact phone', phoneInput('q_ph', r?.pocPhone || ''))}</div>`;
  } else if (mode === 'order') {
    const sug = r.source || RQ.nextSource(r);
    title = `Order ${RQ.rrNo(r)}: ${RQ.describe(r)}`; ok = 'Order placed';
    body = `${f('Source', `<select id="o_src">${Object.entries(ORIGINS).map(([k, l]) => `<option value="${k}"${k === sug ? ' selected' : ''}>${esc(l)}${(r.tried || []).includes(k) ? ' (tried)' : ''}</option>`).join('')}</select>`)}
      <p class="hint" id="o_how">${esc(RQ.SOURCE_HOW[sug] || '')}</p>
      <div class="g2">${f(`<span id="o_nol">${esc(RQ.ORDER_LABEL[sug] || 'Order or PO number')}</span>`, '<input id="o_no">')}${f('ETA', `<input id="o_eta" type="datetime-local" value="${localInput(r.neededBy && Date.parse(r.neededBy))}">`)}</div>
      <div class="g2">${f('Supplier or sending agency', '<input id="o_sup" list="rSupp">')}${f('Supplier phone or email', '<input id="o_sc">')}</div>
      <div class="g2">${f('Cost estimate', `<input id="o_cost" value="${v('cost')}">`)}${f('Note', '<input id="o_note">')}</div>`;
  } else if (mode === 'star') {
    const st = r.star || { status: 'submitted', level: 'county', actions: [] };
    title = `STAR for ${RQ.rrNo(r)}: ${RQ.describe(r)}`; ok = 'Save STAR';
    body = `<p class="hint">Enter and work the STAR on TDEM's WebEOC STAR board. Track it here so the county sees where it stands. Copy the text below into the STAR.</p>
      <div class="g3">${f('STAR number', `<input id="s_no" value="${esc(st.no || r.orderNo || '')}">`)}${f('Where it is', `<select id="s_lv">${Object.entries(RQ.STAR_LEVELS).map(([k, l]) => `<option value="${k}"${k === st.level ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`)}${f('STAR status', `<select id="s_st">${Object.entries(RQ.STAR_STATUS).map(([k, x]) => `<option value="${k}"${k === st.status ? ' selected' : ''}>${esc(x.label)}</option>`).join('')}</select>`)}</div>
      ${f('Note', '<input id="s_note" placeholder="DDC filling from district resources; SOC tasked TxDOT">')}
      <h4>Actions the state opened</h4>
      ${(st.actions || []).map(a => `<div class="g2 urow"><span>${a.n}. ${esc(a.text)}${a.agency ? ` <i>${esc(a.agency)}</i>` : ''}</span><select data-act="${a.id}">${Object.entries(RQ.ACTION_STATUS).map(([k, l]) => `<option value="${k}"${k === a.status ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></div>`).join('') || '<p class="hint">None yet.</p>'}
      <div class="g2">${f('New action', '<input id="s_at" placeholder="Deliver 2 pallets of water to the POD">')}${f('Agency', '<input id="s_ag" placeholder="TxDOT, TDEM, TPWD">')}</div>
      <details><summary>STAR text to copy</summary><textarea id="s_txt" rows="12" readonly>${esc(RQ.starText(r, { incident: store.get('incidents', S.inc) }))}</textarea><button type="button" class="small" id="s_copy">Copy</button></details>
      ${(st.history || []).length ? `<details><summary>STAR history</summary>${st.history.slice().reverse().map(h => `<div class="rl small">${esc(when(h.at))}: ${esc(RQ.STAR_STATUS[h.status]?.label || '')}, ${esc(RQ.STAR_LEVELS[h.level] || '')}${h.by ? ` (${esc(h.by)})` : ''}${h.note ? `: ${esc(h.note)}` : ''}</div>`).join('')}</details>` : ''}`;
  } else if (mode === 'arrive') {
    const left = Math.max(1, Math.min(20, RQ.qtyOf(r) - RQ.filled(r)));
    title = `Arrived: ${RQ.rrNo(r)} ${r.kind}`; ok = 'Check in';
    body = `<p class="hint">Name each unit or person as they check in (unit ID, call sign or name). They go on the incident roster linked to this request, ready to assign.</p>
      ${Array.from({ length: left }, (_, i) => `<div class="g2 urow"><input class="u_name" placeholder="${esc(r.kind)} ${i + 1} ID or name"><input class="u_lead" placeholder="Leader (optional)"></div>`).join('')}
      ${f('Checked in at', `<input id="a_loc" list="rPlaces" value="${v('deliverTo')}">`)}
      <p class="hint">Leave rows blank if only some have arrived; the rest can be checked in later.</p>`;
  } else if (mode === 'unable') {
    title = `Unable to fill ${RQ.rrNo(r)} from ${RQ.sourceLabel(r.source)}`; ok = 'Send back to Logistics';
    body = `${f('Why (optional)', '<input id="n_note" placeholder="None available, committed elsewhere">')}<p class="hint">It goes back to Approved with the next source to try: <b>${esc(RQ.sourceLabel(RQ.nextSource({ tried: [...(r.tried || []), r.source] })))}</b>.</p>`;
  } else if (mode === 'cancel') {
    title = `Cancel ${RQ.rrNo(r)}`; ok = 'Cancel request';
    body = `${f('Why', '<input id="n_note" placeholder="No longer needed, filled locally">')}<p class="hint">It stays in the record as cancelled.${['ordered', 'enroute'].includes(r.status) ? ' Tell the source too: it has been ordered.' : ''}</p>`;
  } else if (mode === 'release') {
    const units = (r.units || []).map(i => store.get('roster', i)).filter(u => u && !u.checkOut);
    title = `Release ${RQ.rrNo(r)}`; ok = 'Release';
    body = `<p>${units.length ? `Check out ${esc(units.map(u => u.name).join(', '))}.` : 'Nothing is still checked in.'}</p>${units.some(u => unitState(u).startsWith('A')) ? '<p class="hint warn">Some are still on an open assignment. Complete it in the Incident Log first, or release anyway.</p>' : ''}${f('Note (optional)', '<input id="n_note">')}`;
  }
  $('#rrTitle').textContent = title; $('#rrOk').textContent = ok; $('#rrBody').innerHTML = body;
  $('#rrModal').classList.remove('hidden');
  setTimeout(() => $('#rrBody input:not([type=hidden]), #rrBody select')?.focus(), 20);
}
function close() { $('#rrModal').classList.add('hidden'); S.modal = null; }
function submit() {
  const { mode, id } = S.modal || {}, g = (s) => ($(s)?.value || '').trim(), w = who();
  try {
    if (mode === 'new' || mode === 'edit') {
      const rec = { incidentId: S.inc, qty: Math.max(1, +g('#q_qty') || 1), kind: g('#q_kind'), type: g('#q_type'), priority: g('#q_pri'), neededBy: isoOf(g('#q_need')), details: g('#q_det'), mission: g('#q_mis'),
        deliverTo: g('#q_to'), cost: g('#q_cost'), substitutes: g('#q_sub'), requestedBy: g('#q_by') || me(), requestingAgency: g('#q_ag'), poc: g('#q_poc'), pocPhone: readPhone('q_ph') };
      if (mode === 'edit') rec.id = id; else rec.requestedPosition = positionOf(rec.requestedBy, S.inc);
      const r = RQ.saveRequest(rec, w);
      toast(mode === 'new' ? `${RQ.rrNo(r)} requested. It is in the incident log.` : `${RQ.rrNo(r)} saved.`);
    } else if (mode === 'order') {
      const r = RQ.order(id, { source: g('#o_src'), orderNo: g('#o_no'), supplier: g('#o_sup'), supplierContact: g('#o_sc'), eta: isoOf(g('#o_eta')), cost: g('#o_cost'), note: g('#o_note'), ...w });
      if (r.source === 'state' && !r.star) RQ.starUpdate(id, { no: r.orderNo || '', status: 'submitted', level: 'county', quiet: true, ...w }); // the order entry already says it went to the state
      toast(`${RQ.rrNo(r)} ordered from ${esc(RQ.sourceLabel(r.source))}.${r.source === 'state' ? ' Track the STAR with the STAR button.' : ''}`);
    } else if (mode === 'arrive') {
      const units = $$('.urow').map(row => ({ name: row.querySelector('.u_name').value.trim(), leader: row.querySelector('.u_lead').value.trim() }));
      const r = RQ.arrive(id, { units, location: g('#a_loc'), ...w });
      toast(`Checked in. ${RQ.rrNo(r)}: ${RQ.filled(r)} of ${RQ.qtyOf(r)} arrived. They are available in <a href="staging.html?incident=${encodeURIComponent(S.inc)}">Staging</a>.`);
    } else if (mode === 'star') {
      const st0 = store.get('requests', id).star || {};
      RQ.starUpdate(id, { no: g('#s_no'), status: g('#s_st'), level: g('#s_lv'), note: g('#s_note'), ...w });
      for (const sel of $$('[data-act]')) { const a = (st0.actions || []).find(x => x.id === sel.dataset.act); if (a && a.status !== sel.value) RQ.starAction(id, { actionId: a.id, status: sel.value, ...w }); }
      if (g('#s_at')) RQ.starAction(id, { text: g('#s_at'), agency: g('#s_ag'), ...w });
    } else if (mode === 'unable') RQ.unable(id, { note: g('#n_note'), ...w });
    else if (mode === 'cancel') RQ.cancel(id, { note: g('#n_note'), ...w });
    else if (mode === 'release') RQ.release(id, { note: g('#n_note'), ...w });
    close(); render();
  } catch (err) { toast(esc(err.message), true); }
}
function print(list) {
  const inc = store.get('incidents', S.inc); if (!inc) return;
  const c = buildContext({ incident: inc, period: null, from: 0, to: Date.now() + 60000, requests: list, roster: store.list('roster', p => p.incidentId === S.inc), preparer: { name: me(), position: positionOf(me(), S.inc) } });
  c.requests = list; // print exactly what is shown, open or closed
  const w = window.open('', '_blank'); if (!w) { toast('Allow pop-ups to open the form.', true); return; }
  w.document.write(packet(['213RR'], c)); w.document.close();
}

// ── events ──────────────────────────────────────────────────────────────
$('#inc').addEventListener('change', (e) => { S.inc = e.target.value; store.saveSettings({ lastIncident: S.inc }); const u = new URL(location.href); u.searchParams.set('incident', S.inc); history.replaceState(null, '', u); render(); });
$('#me').addEventListener('change', (e) => setCurrentUser(e.target.value));
$('#show').addEventListener('click', (e) => { const b = e.target.closest('[data-show]'); if (!b) return; S.show = b.dataset.show; $$('#show button').forEach(x => x.classList.toggle('on', x === b)); render(); });
$('#bNew').addEventListener('click', () => open('new'));
$('#bRR').addEventListener('click', () => { const l = shown().sort((a, b) => a.n - b.n); if (!l.length) { toast('No requests to print.', true); return; } print(l); });
$('#bCsv').addEventListener('click', () => {
  const l = shown().sort((a, b) => a.n - b.n); if (!l.length) { toast('No requests to download.', true); return; }
  const inc = store.get('incidents', S.inc), a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([RQ.toCSV(l)], { type: 'text/csv' }));
  a.download = `${(inc?.name || 'incident').replace(/[^\w-]+/g, '_')}_resource_requests.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
$('#board').addEventListener('click', (e) => {
  const b = e.target.closest('[data-a]'); if (!b) return;
  const id = b.closest('[data-id]').dataset.id, a = b.dataset.a;
  if (a === 'print') return print([store.get('requests', id)]);
  if (a === 'approve' || a === 'enroute') {
    if (!me()) { toast('Type your name in "You are" first, so each step is credited to you.', true); $('#me').focus(); return; }
    const r = a === 'approve' ? RQ.approve(id, who()) : RQ.enroute(id, who());
    toast(`${RQ.rrNo(r)} ${a === 'approve' ? 'approved' : 'en route'}.`); render(); return;
  }
  open(a, id);
});
$('#rrForm').addEventListener('submit', (e) => { e.preventDefault(); submit(); });
$('#rrModal').addEventListener('click', async (e) => {
  if (e.target.id === 's_copy') { try { await navigator.clipboard.writeText($('#s_txt').value); toast('STAR text copied.'); } catch { $('#s_txt').select(); toast('Select the text and copy.', true); } return; }
  if (e.target.closest('[data-close]') || e.target.id === 'rrModal') close();
});
$('#rrModal').addEventListener('change', (e) => {
  if (e.target.id === 'o_src') { $('#o_how').textContent = RQ.SOURCE_HOW[e.target.value] || ''; $('#o_nol').textContent = RQ.ORDER_LABEL[e.target.value] || 'Order or PO number'; }
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && S.modal) close(); });
for (const c of ['requests', 'incidents', 'roster', 'assignments', 'settings']) store.on(c, () => { if (!S.modal) render(); });
setInterval(() => { if (!S.modal) render(); }, 60000);

// Boot: ?incident=<id>, else the last incident used.
S.inc = new URLSearchParams(location.search).get('incident') || store.settings().lastIncident || null;
$('#me').value = me();
render();
if (new URLSearchParams(location.search).get('new')) open('new');
