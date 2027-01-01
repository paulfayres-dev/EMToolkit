// Plans & Reviews page: the plan library with owners, versions and review
// dates; continuity plan details and readiness; committee meetings with
// minutes and follow-up actions. All of it lives on the shared server and is
// seen only by your own agency.
import { esc } from './store.js';
import * as R from './rolelib.js';
import { mountShell } from './shell.js';
import * as C from './cloud.js';
import {
  PLAN_KINDS, REVIEW, ACTION_STATUS, PRIORITY, reviewState, markReviewed, nextVersion, addVersion, nextReview, openActions,
  coopOf, coopScore, coopGaps, functionGaps, byRto, splitList, localToday, daysUntil, csv,
} from './planlib.js';

mountShell({ module: 'plans' });
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const S = { user: null, list: [], cur: null, plans: [], meetings: [], actions: [], people: [], tab: 'plans', form: null, edit: null, open: null, coopId: null, busy: false };
function toast(msg, err, ms = 5000) { const t = $('#toast'); t.textContent = msg; t.classList.toggle('err', !!err); t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), ms); }
const canEdit = () => R.canEdit(S.cur, 'incidents');
const mineId = () => S.cur?.agency_id;
const pill = (c, l) => `<span class="ast" style="border-color:${c};color:${c}">${esc(l)}</span>`;
const EX = '<span class="cltag ex">EX</span>';
const opts = (o, cur) => Object.entries(o).map(([k, l]) => `<option value="${esc(k)}"${String(k) === String(cur ?? '') ? ' selected' : ''}>${esc(l)}</option>`).join('');
const today = () => localToday();
const stamp = () => new Date().toISOString();
const dt = (t) => new Date(t).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const localInput = (t) => { const d = new Date(t); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
const saveBtns = (l) => `<div class="btns"><button class="primary" data-save>${esc(l)}</button><button class="ghost" data-cancel>Cancel</button></div>`;
const safeUrl = (u) => /^https?:\/\//i.test(u || '') ? u : '';
function download(name, text) { const u = URL.createObjectURL(new Blob([text], { type: 'text/csv' })); const l = document.createElement('a'); l.href = u; l.download = name; l.click(); setTimeout(() => URL.revokeObjectURL(u), 2000); }
async function run(fn, okMsg, keep) { if (S.busy) return; S.busy = true; try { await fn(); if (okMsg) toast(okMsg); if (!keep) closeForm(); await load(); } catch (e) { toast(e.message, true, 8000); } finally { S.busy = false; } }
const personByName = (n) => S.people.find(p => p.name.toLowerCase() === String(n || '').trim().toLowerCase());
const planTitle = (id) => S.plans.find(p => p.id === id)?.title || '';
const actsFor = (k, id) => S.actions.filter(a => a[k] === id);
const coopPlans = () => S.plans.filter(p => p.kind === 'coop');

$('#note').innerHTML = '<b>Shared server.</b> <span>Stored on the shared server and seen only by members of your own agency. Agencies you share inventory with do not see any of this page.</span>';

// ── load ────────────────────────────────────────────────────────────────
async function load() {
  try {
    S.user = await C.user();
    if (!S.user) { renderWho(); return; }
    S.list = await C.myAgencies(); S.cur = C.pickAgency(S.list);
    if (!S.cur) { renderWho(); return; }
    if (S.cur.role === 'partner') { renderWho(); return; }
    const a = mineId(), live = (x) => x.eq('agency_id', a).is('deleted_at', null);
    const [plans, meetings, actions, people] = await Promise.all([
      C.select('plans', x => live(x).order('title')), C.select('meetings', x => live(x).order('starts', { ascending: false })),
      C.select('corrective_actions', x => live(x).order('due', { ascending: true, nullsFirst: false })), C.select('people', x => live(x).order('name')),
    ]);
    Object.assign(S, { plans, meetings, actions, people });
  } catch (e) { $('#who').innerHTML = `<p class="cloff">Cannot reach the shared server: ${esc(e.message)}. Plans and reviews need the connection; nothing here is kept offline.</p>`; hideTabs(); return; }
  render();
}
function renderWho() {
  if (!S.user) { $('#who').innerHTML = '<div class="clsec"><p>Sign in on the <a href="agencies.html">Agencies</a> page to use Plans and reviews.</p></div>'; hideTabs(); return; }
  if (!S.cur) { $('#who').innerHTML = `<div class="clsec"><p>You are signed in as ${esc(S.user.email)} but not active in an agency yet. Ask to join on the <a href="agencies.html">Agencies</a> page.</p></div>`; hideTabs(); return; }
  if (S.cur.role === 'partner') { $('#who').innerHTML = '<div class="clsec"><p>Your account is a partner account. Partners see what the EOC publishes on the <a href="partner.html">Partner View</a> page.</p></div>'; hideTabs(); return; }
  const act = S.list.filter(m => m.status === 'active' && m.role !== 'partner');
  $('#who').innerHTML = `<div class="clwho" style="margin:0 0 10px">${act.length > 1 ? `<label>Working as<select id="curAg">${act.map(m => `<option value="${m.agency_id}"${m.agency_id === mineId() ? ' selected' : ''}>${esc(m.agency.name)}</option>`).join('')}</select></label>` : `<b>${esc(S.cur.agency.name)}</b>`}<span class="meta">${esc(S.cur.role)} · ${esc(S.user.email)}</span><button class="small ghost" id="bReload">Refresh</button></div>`;
  $('.cltabs').classList.remove('hidden');
}
function hideTabs() { $('.cltabs').classList.add('hidden'); $$('.pwtab').forEach(s => s.classList.add('hidden')); $('#dash').innerHTML = ''; }
function render() {
  renderWho(); if (!S.cur || S.cur.role === 'partner') return;
  setTab(S.tab); renderDash(); renderPlans(); renderCoop(); renderMeetings();
}

// ── dashboard ───────────────────────────────────────────────────────────
function renderDash() {
  const t = today(), st = S.plans.map(p => ({ p, r: reviewState(p, t) }));
  const over = st.filter(x => x.r.state === 'overdue'), soon = st.filter(x => x.r.state === 'soon'), never = st.filter(x => x.r.state === 'never');
  const { open, overdue } = openActions(S.actions, t);
  const cp = coopPlans();
  $('#dash').innerHTML = `<div class="rdgrid pldash">
    <div class="clsec"><h2>Reviews <span class="meta">${S.plans.length} plans</span></h2>
      ${over.length ? over.map(x => `<p>${pill(REVIEW.overdue.color, `${-x.r.days} days overdue`)} <a href="#" data-goplan="${x.p.id}">${esc(x.p.title)}</a></p>`).join('') : ''}
      ${soon.length ? soon.map(x => `<p>${pill(REVIEW.soon.color, `Due in ${x.r.days} days`)} <a href="#" data-goplan="${x.p.id}">${esc(x.p.title)}</a></p>`).join('') : ''}
      ${never.length ? `<p>${pill(REVIEW.never.color, 'Never reviewed')} ${never.length} plan${never.length > 1 ? 's' : ''}</p>` : ''}
      ${!over.length && !soon.length && !never.length ? `<p class="hint">${S.plans.length ? 'Every plan is up to date.' : 'No plans listed yet.'}</p>` : ''}</div>
    <div class="clsec"><h2>Open actions <span class="meta">${open.length}</span></h2>
      ${overdue.length ? overdue.slice(0, 8).map(a => `<p>${a.exercise ? EX : ''}${pill('#ff3b5c', `Due ${a.due}`)} ${esc(a.title)} <span class="meta">${esc(a.owner || 'no owner')}${a.plan_id ? ` · ${esc(planTitle(a.plan_id))}` : ''}</span></p>`).join('') : `<p class="hint">${open.length ? 'None overdue.' : 'No open actions.'}</p>`}
      ${overdue.length > 8 ? `<p class="hint">${overdue.length - 8} more overdue.</p>` : ''}${open.length ? '<p class="hint">Actions from after-action reports are managed on <a href="aar.html">After-Action &amp; Improvement</a>.</p>' : ''}</div>
    <div class="clsec"><h2>Continuity readiness</h2>${cp.length ? cp.map(p => { const s = coopScore(coopOf(p)); return `<p><a href="#" data-gocoop="${p.id}">${esc(p.title)}</a> <b>${s == null ? 'no functions yet' : `${s}%`}</b></p>`; }).join('') : '<p class="hint">No continuity plan yet. Add a plan of kind Continuity (COOP).</p>'}</div>
  </div>`;
}

// ── plans ───────────────────────────────────────────────────────────────
function renderPlans() {
  const ed = canEdit(), t = today(), fk = $('#fKind').value, fs = $('#fState').value;
  $('#fKind').innerHTML = `<option value="">All</option>${opts(PLAN_KINDS, fk)}`;
  $('#tnPlans').textContent = S.plans.length ? `(${S.plans.length})` : '';
  $('#planBtns').innerHTML = `${ed ? '<button class="small primary" data-add="plan">+ Plan</button>' : ''}<button class="small" data-csv="plans">CSV</button>`;
  const kids = (id) => S.plans.filter(p => p.parent_id === id);
  const top = S.plans.filter(p => !p.parent_id || !S.plans.some(x => x.id === p.parent_id));
  const keep = (p) => { const r = reviewState(p, t); return (!fk || p.kind === fk) && (!fs || (fs === 'due' ? ['overdue', 'soon'].includes(r.state) : fs === 'never' ? r.state === 'never' : openActions(actsFor('plan_id', p.id), t).open.length)); };
  const rows = []; for (const p of top) { rows.push([p, 0]); for (const k of kids(p.id)) rows.push([k, 1]); }
  const L = rows.filter(([p]) => keep(p));
  $('#plans').innerHTML = L.map(([p, depth]) => planCard(p, depth, ed, t)).join('') || `<p class="hint">${S.plans.length ? 'Nothing matches the filter.' : 'No plans yet. Add the EOP first, then its annexes.'}</p>`;
}
function planCard(p, depth, ed, t) {
  const r = reviewState(p, t), on = S.open === p.id, oa = openActions(actsFor('plan_id', p.id), t), url = safeUrl(p.link);
  const acts = actsFor('plan_id', p.id);
  return `<div class="ccard${on ? ' on' : ''}${depth ? ' plkid' : ''}" style="--c:${REVIEW[r.state].color}" data-open="${p.id}"><div class="ch"><div class="am"><b>${esc(p.title)}</b><span>${esc(PLAN_KINDS[p.kind])}${p.version ? ` · version ${esc(p.version)}` : ''}${p.owner ? ` · ${esc(p.owner)}` : ''}${p.approved_on ? ` · approved ${esc(p.approved_on)}` : ''}</span></div>
      <span>${pill(REVIEW[r.state].color, r.state === 'never' ? REVIEW.never.label : r.state === 'overdue' ? `Overdue since ${r.due}` : `Review ${r.due}`)}${oa.open.length ? ` ${pill(oa.overdue.length ? '#ff3b5c' : '#4cc9f0', `${oa.open.length} open action${oa.open.length > 1 ? 's' : ''}${oa.overdue.length ? `, ${oa.overdue.length} overdue` : ''}`)}` : ''}</span></div>
    ${on ? `<div class="cd">
      <p class="meta">Reviewed every ${p.review_months} months · last review ${esc(p.last_review || 'none recorded')} · next ${esc(nextReview(p) || 'not set')}${p.approved_by ? ` · approved by ${esc(p.approved_by)}` : ''}</p>
      ${url ? `<p><a class="btn" href="${esc(url)}" target="_blank" rel="noopener">Open the document</a></p>` : p.link ? `<p class="meta">Kept at: ${esc(p.link)}</p>` : '<p class="hint">No link to the document yet.</p>'}
      ${p.notes ? `<p class="meta">${esc(p.notes)}</p>` : ''}
      ${ed ? `<div class="btns"><button class="small primary" data-reviewed="${p.id}">Mark reviewed today</button><button class="small" data-pedit="${p.id}">Edit</button>${p.kind === 'coop' ? `<button class="small" data-gocoop="${p.id}">Continuity details</button>` : ''}<button class="small ghost danger" data-pdel="${p.id}">Remove</button></div>` : ''}
      <h3>Versions</h3><div class="clscroll"><table class="cltab"><tr><th>Version</th><th>Date</th><th>By</th><th>What changed</th></tr>${[...(p.versions || [])].reverse().map(v => `<tr><td>${esc(v.v)}</td><td>${esc(v.on)}</td><td>${esc(v.by)}</td><td>${esc(v.note)}</td></tr>`).join('') || '<tr><td colspan="4" class="hint">No versions recorded.</td></tr>'}
        ${ed ? `<tr><td><input id="vv-${p.id}" value="${esc(nextVersion(p.version))}" style="max-width:90px"></td><td><input type="date" id="vd-${p.id}" value="${today()}"></td><td><input id="vb-${p.id}" placeholder="Who"></td><td><span class="plrow"><input id="vn-${p.id}" placeholder="What changed"><button class="small primary" data-newver="${p.id}">Add version</button></span></td></tr>` : ''}</table></div>
      <h3>Corrective actions for this plan</h3>${actionTable(acts, ed, { plan_id: p.id, source: 'plan' })}
    </div>` : ''}</div>`;
}
function actionTable(acts, ed, link) {
  const t = today();
  return `<div class="clscroll"><table class="cltab"><tr><th>Action</th><th>From</th><th>Owner</th><th>Due</th><th>Status</th></tr>${acts.map(a => { const late = ['open', 'doing'].includes(a.status) && a.due && a.due < t;
    return `<tr class="${late ? 'rdbad' : ''}"><td>${a.exercise ? EX : ''}${esc(a.title)}</td><td>${esc(a.source === 'aar' ? 'After-action report' : a.source === 'meeting' ? 'Meeting' : a.source === 'plan' ? 'Plan' : 'Other')}</td><td>${esc(a.owner)}</td><td>${esc(a.due || '')}${late ? ` <span class="meta">(${-daysUntil(a.due, t)} days late)</span>` : ''}</td><td>${ed ? `<select data-astatus="${a.id}">${opts(ACTION_STATUS, a.status)}</select>` : esc(ACTION_STATUS[a.status])}</td></tr>`; }).join('') || '<tr><td colspan="5" class="hint">None.</td></tr>'}
    ${ed ? `<tr><td><input id="na-t-${link.plan_id || link.meeting_id}" placeholder="New action"></td><td></td><td><input id="na-o-${link.plan_id || link.meeting_id}" list="dlPeople" placeholder="Owner"></td><td><input type="date" id="na-d-${link.plan_id || link.meeting_id}"></td><td><button class="small primary" data-addact="${link.plan_id || link.meeting_id}" data-src="${link.source}">Add</button></td></tr>` : ''}</table></div>
    <datalist id="dlPeople">${S.people.map(p => `<option value="${esc(p.name)}">`).join('')}</datalist>`;
}
function openPlan(p = null) {
  closeForm(); setTab('plans'); S.form = 'plan'; S.edit = p?.id || null;
  const v = (k) => esc(p?.[k] ?? ''), eops = S.plans.filter(x => x.id !== p?.id && ['eop', 'coop', 'hmp'].includes(x.kind));
  const f = $('#f-plan');
  f.innerHTML = `<h3>${p ? `Edit ${esc(p.title)}` : 'Plan'}</h3>
    <div class="row" style="grid-template-columns:2fr 1.2fr 1.4fr"><label>Title<input id="p_title" value="${v('title')}" placeholder="ESF 6 Mass Care annex"></label><label>Kind<select id="p_kind">${opts(PLAN_KINDS, p?.kind || 'eop')}</select></label><label>Part of<select id="p_parent"><option value="">None</option>${eops.map(x => `<option value="${x.id}"${x.id === p?.parent_id ? ' selected' : ''}>${esc(x.title)}</option>`).join('')}</select></label></div>
    <div class="row" style="grid-template-columns:1.4fr 2fr"><label>Owner (person or position)<input id="p_owner" list="dlPeople2" value="${v('owner')}"></label><label>Where the document is kept (link or location)<input id="p_link" value="${v('link')}" placeholder="https://... or Shared drive / EM / Plans"></label></div>
    <datalist id="dlPeople2">${S.people.map(x => `<option value="${esc(x.name)}">`).join('')}</datalist>
    <div class="row" style="grid-template-columns:repeat(5,1fr)"><label>Version<input id="p_ver" value="${v('version')}"></label><label>Approved on<input type="date" id="p_appr" value="${v('approved_on')}"></label><label>Approved by<input id="p_apprby" value="${v('approved_by')}" placeholder="Commissioners Court"></label><label>Review every (months)<input type="number" min="1" max="60" id="p_every" value="${esc(p?.review_months ?? 6)}"></label><label>Next review<input type="date" id="p_next" value="${v('next_review')}"></label></div>
    <label>Notes<input id="p_notes" value="${v('notes')}"></label><p class="hint">Leave the next review blank and it is worked out from the last review or the approval date.</p>${saveBtns(p ? 'Save' : 'Add plan')}`;
  f.classList.remove('hidden'); $('#p_title').focus();
}

// ── continuity ──────────────────────────────────────────────────────────
const COOP_COLS = {
  functions: [['name', 'Essential function'], ['priority', 'Priority'], ['rto_hours', 'RTO (hours)'], ['lead', 'Lead position'], ['dependencies', 'Depends on (commas)'], ['alt_site', 'Alternate site'], ['staff_min', 'Minimum staff'], ['notes', 'Notes']],
  sites: [['name', 'Site'], ['address', 'Address'], ['capacity', 'Seats'], ['ready', 'Ready']],
  succession: [['position', 'Position'], ['successors', 'Successors in order (commas)']],
  delegations: [['authority', 'Authority of (position)'], ['to', 'Delegated to'], ['limits', 'Limits'], ['trigger', 'When it applies']],
  records: [['name', 'Vital record'], ['where', 'Where kept'], ['backup', 'Backup']],
};
const COOP_ADD = { functions: 'Essential function', sites: 'Alternate site', succession: 'Order of succession', delegations: 'Delegation', records: 'Vital record' };
const COOP_TITLES = { functions: 'Essential functions', sites: 'Alternate sites', succession: 'Orders of succession', delegations: 'Delegations of authority', records: 'Vital records' };
function cell(sec, i, k, val, ed) {
  const name = `data-cf="${sec}" data-i="${i}" data-k="${k}"`;
  if (!ed) return esc(Array.isArray(val) ? val.join(', ') : k === 'ready' ? (val ? 'Yes' : 'No') : k === 'priority' ? (PRIORITY[val] || '') : (val ?? ''));
  if (k === 'ready') return `<input type="checkbox" ${name}${val ? ' checked' : ''}>`;
  if (k === 'priority') return `<select ${name}><option value=""></option>${opts(PRIORITY, val)}</select>`;
  if (['rto_hours', 'staff_min', 'capacity'].includes(k)) return `<input type="number" min="0" step="any" ${name} value="${esc(val ?? '')}">`;
  return `<input ${name} value="${esc(Array.isArray(val) ? val.join(', ') : val ?? '')}">`;
}
function renderCoop() {
  const cp = coopPlans(), ed = canEdit();
  if (!cp.some(p => p.id === S.coopId)) S.coopId = cp[0]?.id || null;
  $('#tnCoop').textContent = cp.length ? `(${cp.length})` : '';
  $('#coopPick').innerHTML = cp.length > 1 ? `<label>Plan<select id="coopSel">${cp.map(p => `<option value="${p.id}"${p.id === S.coopId ? ' selected' : ''}>${esc(p.title)}</option>`).join('')}</select></label>` : '';
  const p = cp.find(x => x.id === S.coopId);
  $('#coopBtns').innerHTML = p ? '<button class="small" data-csv="coop">CSV</button><button class="small" id="bCoopPrint">Print summary</button>' : '';
  if (!p) { $('#coop').innerHTML = `<p class="hint">No continuity plan yet. On the Plans tab add a plan of kind "Continuity (COOP)"${ed ? '' : ' (editors and admins can add plans)'}.</p>`; return; }
  const c = coopOf(p), score = coopScore(c), gaps = coopGaps(c);
  const fnOrder = byRto(c.functions).map(f => c.functions.indexOf(f));
  $('#coop').innerHTML = `<div class="rdgrid"><div class="clsec"><h2>${esc(p.title)}</h2><p style="font-size:26px;font-weight:700;margin:4px 0">${score == null ? 'No functions yet' : `${score}% ready`}</p><p class="meta">${c.functions.filter(f => !functionGaps(f, c).length).length} of ${c.functions.length} essential functions have an RTO, an alternate site, a dependency, and a successor or delegation for the lead position.</p></div>
    <div class="clsec"><h2>Missing <span class="meta">${gaps.length}</span></h2>${gaps.slice(0, 12).map(g => `<p class="rdgap">${g.fn ? `<b>${esc(g.fn)}</b>: ` : ''}${esc(g.gap)}</p>`).join('') || '<p class="hint">Nothing missing.</p>'}${gaps.length > 12 ? `<p class="hint">${gaps.length - 12} more.</p>` : ''}</div></div>
    ${Object.keys(COOP_COLS).map(sec => { const cols = COOP_COLS[sec], rows = sec === 'functions' ? fnOrder : c[sec].map((_, i) => i);
      return `<div class="clsec"><h2>${COOP_TITLES[sec]} <span class="meta">${c[sec].length}</span></h2>${sec === 'functions' ? '<p class="hint">Listed by recovery time: shortest first.</p>' : ''}<div class="clscroll"><table class="cltab plcoop"><tr>${cols.map(([, l]) => `<th>${esc(l)}</th>`).join('')}${ed ? '<th></th>' : ''}</tr>
        ${rows.map(i => `<tr class="${sec === 'functions' && functionGaps(c.functions[i], c).length ? 'plgap' : ''}">${cols.map(([k]) => `<td>${cell(sec, i, k, c[sec][i][k], ed)}</td>`).join('')}${ed ? `<td><button class="small ghost danger" data-cdel="${sec}" data-i="${i}">Remove</button></td>` : ''}</tr>`).join('') || `<tr><td colspan="${cols.length + 1}" class="hint">None yet.</td></tr>`}</table></div>
        ${ed ? `<button class="small" data-cadd="${sec}">+ ${esc(COOP_ADD[sec])}</button>` : ''}</div>`; }).join('')}`;
}
async function saveCoop(fn) {
  const p = coopPlans().find(x => x.id === S.coopId); if (!p) return;
  const c = coopOf(p); fn(c);
  return run(() => C.update('plans', { id: p.id }, { coop: c }), null, true);
}

// ── meetings ────────────────────────────────────────────────────────────
function renderMeetings() {
  const ed = canEdit(), sh = $('#mShow').value, now = Date.now();
  const L = S.meetings.filter(m => sh === 'all' || (sh === 'up' ? Date.parse(m.starts) >= now - 12 * 3600000 : Date.parse(m.starts) < now)).sort((a, b) => sh === 'up' ? a.starts.localeCompare(b.starts) : b.starts.localeCompare(a.starts));
  $('#tnMeet').textContent = S.meetings.length ? `(${S.meetings.length})` : '';
  $('#meetBtns').innerHTML = `${ed ? '<button class="small primary" data-add="meeting">+ Meeting</button>' : ''}<button class="small" data-csv="meetings">CSV</button>`;
  $('#meetings').innerHTML = L.map(m => { const on = S.open === m.id, acts = actsFor('meeting_id', m.id), oa = openActions(acts, today()), url = safeUrl(m.link);
    return `<div class="ccard${on ? ' on' : ''}" style="--c:#4cc9f0" data-open="${m.id}"><div class="ch"><div class="am"><b>${esc(m.title)}</b><span>${m.committee ? `${esc(m.committee)} · ` : ''}${esc(dt(m.starts))}${m.location ? ` · ${esc(m.location)}` : ''} · ${(m.attendees || []).length} attendees</span></div>${oa.open.length ? pill(oa.overdue.length ? '#ff3b5c' : '#4cc9f0', `${oa.open.length} follow-up${oa.open.length > 1 ? 's' : ''} open`) : ''}</div>
      ${on ? `<div class="cd">${url ? `<p><a class="btn" href="${esc(url)}" target="_blank" rel="noopener">Meeting link</a></p>` : ''}
        <h3>Agenda</h3><p class="plpre">${esc(m.agenda) || '<span class="hint">No agenda.</span>'}</p>
        <h3>Attendees</h3><p>${(m.attendees || []).map(a => `<span class="chip">${esc(a)}</span>`).join(' ') || '<span class="hint">None recorded.</span>'}</p>
        <h3>Minutes</h3><p class="plpre">${esc(m.minutes) || '<span class="hint">No minutes yet.</span>'}</p>
        <h3>Follow-up actions</h3>${actionTable(acts, ed, { meeting_id: m.id, source: 'meeting' })}
        <div class="btns">${ed ? `<button class="small" data-medit="${m.id}">Edit</button>` : ''}<button class="small" data-mprint="${m.id}">Print minutes</button><button class="small" data-mcsv="${m.id}">CSV</button>${ed ? `<button class="small ghost danger" data-mdel="${m.id}">Remove</button>` : ''}</div></div>` : ''}</div>`; }).join('') || `<p class="hint">${S.meetings.length ? 'Nothing in this list.' : 'No meetings yet.'}</p>`;
}
function openMeeting(m = null) {
  closeForm(); setTab('meetings'); S.form = 'meeting'; S.edit = m?.id || null;
  const v = (k) => esc(m?.[k] ?? ''), comms = [...new Set(S.meetings.map(x => x.committee).filter(Boolean).concat(['LEPC', 'EM committee']))];
  const f = $('#f-meet');
  f.innerHTML = `<h3>${m ? `Edit ${esc(m.title)}` : 'Meeting'}</h3>
    <div class="row" style="grid-template-columns:2fr 1.2fr 1.2fr"><label>Title<input id="m_title" value="${v('title')}" placeholder="LEPC quarterly meeting"></label><label>Committee<input id="m_comm" list="dlComm" value="${v('committee')}"></label><label>Starts<input type="datetime-local" id="m_s" value="${m ? localInput(m.starts) : ''}"></label></div>
    <datalist id="dlComm">${comms.map(c => `<option value="${esc(c)}">`).join('')}</datalist>
    <div class="row" style="grid-template-columns:1fr 1.4fr"><label>Location<input id="m_loc" value="${v('location')}"></label><label>Meeting link<input id="m_link" value="${v('link')}" placeholder="https://..."></label></div>
    <label>Agenda<textarea id="m_agenda" rows="4">${v('agenda')}</textarea></label>
    <label>Attendees (commas or one per line)<textarea id="m_att" rows="2">${esc((m?.attendees || []).join(', '))}</textarea></label>
    <label>Minutes<textarea id="m_min" rows="6">${v('minutes')}</textarea></label>${saveBtns(m ? 'Save' : 'Add meeting')}`;
  f.classList.remove('hidden'); $('#m_title').focus();
}

// ── forms ───────────────────────────────────────────────────────────────
function closeForm() { for (const id of ['#f-plan', '#f-meet']) { $(id).classList.add('hidden'); $(id).innerHTML = ''; } S.form = null; S.edit = null; }
function saveForm() {
  const val = (id) => $(`#${id}`)?.value.trim() ?? '';
  if (S.form === 'plan') {
    const owner = val('p_owner'), months = Math.round(+val('p_every') || 6);
    const rec = { title: val('p_title'), kind: val('p_kind'), parent_id: val('p_parent') || null, owner, owner_person: personByName(owner)?.id || null, link: val('p_link'), version: val('p_ver'), approved_on: val('p_appr') || null, approved_by: val('p_apprby'), review_months: months, next_review: val('p_next') || null, notes: val('p_notes') };
    if (rec.title.length < 3) return toast('Give the plan a title.', true);
    if (months < 1 || months > 60) return toast('Review every 1 to 60 months.', true);
    if (rec.link && /^\w+:/.test(rec.link) && !safeUrl(rec.link)) return toast('Links must start with http:// or https://.', true);
    if (!rec.next_review) rec.next_review = nextReview({ ...rec, last_review: S.plans.find(p => p.id === S.edit)?.last_review }) || null;
    return run(() => S.edit ? C.update('plans', { id: S.edit }, rec) : C.insert('plans', { agency_id: mineId(), ...rec, versions: rec.version ? [{ v: rec.version, on: rec.approved_on || today(), by: rec.approved_by, note: 'Recorded when the plan was added' }] : [] }), 'Saved.');
  }
  if (S.form === 'meeting') {
    const s = Date.parse(val('m_s'));
    const rec = { title: val('m_title'), committee: val('m_comm'), starts: Number.isFinite(s) ? new Date(s).toISOString() : '', location: val('m_loc'), link: val('m_link'), agenda: val('m_agenda'), attendees: splitList(val('m_att')), minutes: val('m_min') };
    if (rec.title.length < 3) return toast('Give the meeting a title.', true);
    if (!rec.starts) return toast('Give the date and time.', true);
    if (rec.link && !safeUrl(rec.link)) return toast('Links must start with http:// or https://.', true);
    return run(() => S.edit ? C.update('meetings', { id: S.edit }, rec) : C.insert('meetings', { agency_id: mineId(), ...rec }), 'Saved.');
  }
}

// ── print ───────────────────────────────────────────────────────────────
function printOut(html) { $('#print').innerHTML = html; document.body.classList.add('plprint'); window.print(); setTimeout(() => document.body.classList.remove('plprint'), 500); }
function printMinutes(m) {
  const acts = actsFor('meeting_id', m.id);
  printOut(`<h1>${esc(m.title)}</h1><p>${esc(S.cur.agency.name)}${m.committee ? ` · ${esc(m.committee)}` : ''} · ${esc(dt(m.starts))}${m.location ? ` · ${esc(m.location)}` : ''}</p>
    <h2>Attendees</h2><p>${esc((m.attendees || []).join(', ') || 'None recorded')}</p><h2>Agenda</h2><p class="plpre">${esc(m.agenda)}</p><h2>Minutes</h2><p class="plpre">${esc(m.minutes)}</p>
    <h2>Follow-up actions</h2><table><tr><th>Action</th><th>Owner</th><th>Due</th><th>Status</th></tr>${acts.map(a => `<tr><td>${esc(a.title)}</td><td>${esc(a.owner)}</td><td>${esc(a.due || '')}</td><td>${esc(ACTION_STATUS[a.status])}</td></tr>`).join('')}</table><p>Printed ${esc(new Date().toLocaleString('en-US'))}</p>`);
}
function printCoop(p) {
  const c = coopOf(p), score = coopScore(c);
  const tbl = (sec) => `<h2>${COOP_TITLES[sec]}</h2><table><tr>${COOP_COLS[sec].map(([, l]) => `<th>${esc(l)}</th>`).join('')}</tr>${(sec === 'functions' ? byRto(c.functions) : c[sec]).map(r => `<tr>${COOP_COLS[sec].map(([k]) => `<td>${esc(Array.isArray(r[k]) ? r[k].join(', ') : k === 'ready' ? (r[k] ? 'Yes' : 'No') : k === 'priority' ? (PRIORITY[r[k]] || '') : r[k] ?? '')}</td>`).join('')}</tr>`).join('')}</table>`;
  printOut(`<h1>${esc(p.title)}</h1><p>${esc(S.cur.agency.name)} · version ${esc(p.version || 'not set')} · readiness ${score == null ? 'not scored' : `${score}%`} · next review ${esc(nextReview(p) || 'not set')}</p>${Object.keys(COOP_COLS).map(tbl).join('')}
    <h2>Missing</h2><ul>${coopGaps(c).map(g => `<li>${g.fn ? `${esc(g.fn)}: ` : ''}${esc(g.gap)}</li>`).join('') || '<li>Nothing missing.</li>'}</ul><p>Printed ${esc(new Date().toLocaleString('en-US'))}</p>`);
}

// ── CSV ─────────────────────────────────────────────────────────────────
function exportCsv(which, id) {
  const ag = (S.cur.agency.name || 'agency').replace(/[^\w-]+/g, '_'), t = today();
  if (which === 'plans') { const rows = [['Plan', 'Kind', 'Part of', 'Owner', 'Version', 'Approved on', 'Approved by', 'Review every (months)', 'Last review', 'Next review', 'Review state', 'Open actions', 'Overdue actions', 'Link', 'Notes']];
    for (const p of S.plans) { const r = reviewState(p, t), oa = openActions(actsFor('plan_id', p.id), t); rows.push([p.title, PLAN_KINDS[p.kind], planTitle(p.parent_id), p.owner, p.version, p.approved_on, p.approved_by, p.review_months, p.last_review, nextReview(p), REVIEW[r.state].label, oa.open.length, oa.overdue.length, p.link, p.notes]); }
    return download(`${ag}_plans.csv`, csv(rows)); }
  if (which === 'coop') { const p = coopPlans().find(x => x.id === S.coopId), c = coopOf(p); const rows = [['Section', ...Array.from({ length: 8 }, (_, i) => `Field ${i + 1}`)]];
    for (const sec of Object.keys(COOP_COLS)) { rows.push([COOP_TITLES[sec], ...COOP_COLS[sec].map(([, l]) => l)]); for (const r of sec === 'functions' ? byRto(c.functions) : c[sec]) rows.push(['', ...COOP_COLS[sec].map(([k]) => Array.isArray(r[k]) ? r[k].join('; ') : k === 'ready' ? (r[k] ? 'yes' : 'no') : r[k] ?? '')]); }
    rows.push([], ['Readiness (%)', coopScore(c) ?? '']); for (const g of coopGaps(c)) rows.push(['Missing', g.fn, g.gap]);
    return download(`${ag}_${(p.title || 'coop').replace(/[^\w-]+/g, '_')}_continuity.csv`, csv(rows)); }
  if (which === 'meetings') { const rows = [['Meeting', 'Committee', 'Starts', 'Location', 'Attendees', 'Open follow-ups']]; for (const m of S.meetings) rows.push([m.title, m.committee, m.starts, m.location, (m.attendees || []).join('; '), openActions(actsFor('meeting_id', m.id), t).open.length]); return download(`${ag}_meetings.csv`, csv(rows)); }
  if (which === 'meeting') { const m = S.meetings.find(x => x.id === id); const rows = [['Meeting', m.title], ['Committee', m.committee], ['Starts', m.starts], ['Location', m.location], ['Attendees', (m.attendees || []).join('; ')], ['Agenda', m.agenda], ['Minutes', m.minutes], [], ['Follow-up action', 'Owner', 'Due', 'Status', 'Exercise']];
    for (const a of actsFor('meeting_id', m.id)) rows.push([a.title, a.owner, a.due || '', ACTION_STATUS[a.status], a.exercise ? 'yes' : '']); return download(`${ag}_${m.title.replace(/[^\w-]+/g, '_')}.csv`, csv(rows)); }
}

// ── events ──────────────────────────────────────────────────────────────
function setTab(t) { S.tab = t; $$('[role=tab][data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === t)); $$('.pwtab').forEach(s => s.classList.toggle('hidden', s.id !== `tab-${t}`)); try { localStorage.setItem('emt:plTab', t); } catch { /* none */ } }
document.addEventListener('click', async (e) => {
  const t = e.target, d = t.dataset;
  const tb = t.closest('[role=tab][data-tab]'); if (tb) { closeForm(); return setTab(tb.dataset.tab); }
  if (t.id === 'bReload') return load();
  const add = t.closest('[data-add]')?.dataset.add; if (add) return add === 'plan' ? openPlan() : openMeeting();
  if (t.closest('[data-save]')) return saveForm();
  if (t.closest('[data-cancel]')) return closeForm();
  const cv = t.closest('[data-csv]')?.dataset.csv; if (cv) return exportCsv(cv);
  if (d.goplan) { e.preventDefault(); S.open = d.goplan; setTab('plans'); renderPlans(); return $(`[data-open="${d.goplan}"]`)?.scrollIntoView({ block: 'center' }); }
  if (d.gocoop) { e.preventDefault(); S.coopId = d.gocoop; setTab('coop'); return renderCoop(); }
  if (d.reviewed) { const p = S.plans.find(x => x.id === d.reviewed); if (!confirm(`Record a review of ${p.title} today? The next review is set ${p.review_months} months out.`)) return; return run(() => C.update('plans', { id: p.id }, markReviewed(p, today())), 'Review recorded.', true); }
  if (d.newver) { const p = S.plans.find(x => x.id === d.newver), v = $(`#vv-${p.id}`).value.trim(), note = $(`#vn-${p.id}`).value.trim();
    if (!v) return toast('Give the version number.', true); if (!note) return toast('Say what changed.', true);
    if ((p.versions || []).some(x => x.v === v)) return toast('That version is already in the history.', true);
    return run(() => C.update('plans', { id: p.id }, addVersion(p, { v, on: $(`#vd-${p.id}`).value || today(), by: $(`#vb-${p.id}`).value.trim(), note })), 'Version added.', true); }
  if (d.pedit) return openPlan(S.plans.find(x => x.id === d.pedit));
  if (d.pdel) { if (!confirm('Remove this plan from the library? Its actions stay but lose the link.')) return; return run(() => C.update('plans', { id: d.pdel }, { deleted_at: stamp() }), 'Removed.'); }
  if (d.addact) { const k = d.addact, title = $(`#na-t-${k}`).value.trim(), owner = $(`#na-o-${k}`).value.trim();
    if (title.length < 3) return toast('Say what the action is.', true);
    const rec = { agency_id: mineId(), title, source: d.src, owner, owner_person: personByName(owner)?.id || null, due: $(`#na-d-${k}`).value || null, ...(d.src === 'plan' ? { plan_id: k } : { meeting_id: k }) };
    return run(() => C.insert('corrective_actions', rec), 'Action added.', true); }
  if (t.id === 'bCoopPrint') return printCoop(coopPlans().find(x => x.id === S.coopId));
  if (d.cadd) return saveCoop((c) => { c[d.cadd] = [...c[d.cadd], d.cadd === 'functions' ? { name: 'New function', priority: '', rto_hours: '', lead: '', dependencies: [], alt_site: '', staff_min: '', notes: '' } : Object.fromEntries(COOP_COLS[d.cadd].map(([k]) => [k, k === 'successors' ? [] : k === 'ready' ? false : '']))]; });
  if (d.cdel) { if (!confirm('Remove this row?')) return; return saveCoop((c) => { c[d.cdel] = c[d.cdel].filter((_, i) => i !== +d.i); }); }
  if (d.medit) return openMeeting(S.meetings.find(x => x.id === d.medit));
  if (d.mdel) { if (!confirm('Remove this meeting? Its follow-up actions stay.')) return; return run(() => C.update('meetings', { id: d.mdel }, { deleted_at: stamp() }), 'Removed.'); }
  if (d.mprint) return printMinutes(S.meetings.find(x => x.id === d.mprint));
  if (d.mcsv) return exportCsv('meeting', d.mcsv);
  if (t.closest('select, input, a, button, table, textarea, label')) return;
  const card = t.closest('[data-open]'); if (card && !t.closest('.cd')) { S.open = S.open === card.dataset.open ? null : card.dataset.open; render(); }
});
document.addEventListener('change', (e) => {
  const t = e.target, d = t.dataset;
  if (t.id === 'curAg') { C.setAgency(t.value); load(); return; }
  if (t.id === 'fKind' || t.id === 'fState') return renderPlans();
  if (t.id === 'mShow') return renderMeetings();
  if (t.id === 'coopSel') { S.coopId = t.value; return renderCoop(); }
  if (d.astatus) { const st = t.value; return run(() => C.update('corrective_actions', { id: d.astatus }, { status: st, done_on: st === 'done' ? today() : null }), 'Saved.', true); }
  if (d.cf) { const sec = d.cf, i = +d.i, k = d.k;
    const v = t.type === 'checkbox' ? t.checked : ['dependencies', 'successors'].includes(k) ? splitList(t.value) : ['rto_hours', 'staff_min', 'capacity'].includes(k) ? (t.value === '' ? '' : Math.max(0, +t.value)) : k === 'priority' ? (t.value ? +t.value : '') : t.value.trim();
    if (k === 'name' && sec === 'functions' && !v) { toast('Give the function a name.', true); return renderCoop(); }
    return saveCoop((c) => { c[sec] = c[sec].map((r, j) => j === i ? { ...r, [k]: v } : r); }); }
});
try { const t = localStorage.getItem('emt:plTab'); if (['plans', 'coop', 'meetings'].includes(t)) S.tab = t; } catch { /* none */ }
try { C.onAuth((ev) => { if (ev === 'SIGNED_IN' || ev === 'SIGNED_OUT') load(); }); } catch (e) { $('#who').innerHTML = `<p class="cloff">${esc(e.message)}</p>`; }
load();
