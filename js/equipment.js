// Equipment and Supplies page: inspection checklists on a schedule, repairs
// that hold items out of service, kits, warranty, supplies with expiry and
// minimum stock, scan lookup (typed, handheld scanner, camera, NFC), and
// printable barcode labels. Stored on the shared server; own agency only.
import * as store from './store.js';
import * as R from './rolelib.js';
import { esc } from './store.js';
import { mountShell } from './shell.js';
import * as C from './cloud.js';
import { when } from './when.js';
import { STATUS, label } from './invlib.js';
import {
  DAY, PLAN_TEMPLATES, covers, outcomeOf, dueList, autoOutOfService, repairSummary, statusAfterRepairs, kitTree, makesLoop, warrantyAlerts,
  supplyAlerts, applyMove, usageByIncident, normalizeCode, findCode, nextCode, barcodeSvg, csv,
  DISPOSITIONS, currentHolder, overdueOut, custodyProblem, custodyRows,
} from './equiplib.js';

mountShell({ module: 'equipment' });
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const OUT_DAYS = 14;
const S = { user: null, list: [], cur: null, me: null, all: [], gone: [], custody: [], people: [], res: [], plans: [], insp: [], repairs: [], supplies: [], moves: [], tab: 'due', form: null, edit: null, ctx: null, open: null, busy: false, steps: [] };
function toast(msg, err, ms = 5000) { const t = $('#toast'); t.textContent = msg; t.classList.toggle('err', !!err); t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), ms); }
const canEdit = () => R.canEdit(S.cur, 'equipment');
const mineId = () => S.cur?.agency_id;
const pill = (c, l) => `<span class="ast" style="border-color:${c};color:${c}">${esc(l)}</span>`;
const stamp = () => new Date().toISOString();
const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const dd = (t) => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const nm = (r) => r ? (r.name || label(r)) : 'Removed item';
const rname = (id) => nm(S.all.find(r => r.id === id));
const money = (n) => `$${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const N = (n) => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
const STATE = { overdue: ['#ff3b5c', 'Overdue'], never: ['#ff9f1c', 'Never inspected'], soon: ['#ffd23f', 'Due soon'], ok: ['#2ee6a6', 'Current'] };
function download(name, text) { const u = URL.createObjectURL(new Blob([text], { type: 'text/csv' })); const l = document.createElement('a'); l.href = u; l.download = name; l.click(); setTimeout(() => URL.revokeObjectURL(u), 2000); }
async function run(fn, okMsg, keep) { if (S.busy) return; S.busy = true; try { await fn(); if (okMsg) toast(okMsg); if (!keep) closeForm(); await load(); } catch (e) { toast(e.message, true, 8000); } finally { S.busy = false; } }
const incidents = () => store.list('incidents').map(i => i.name).filter(Boolean);

$('#note').innerHTML = '<b>Shared server.</b> <span>Stored on the shared server and seen only by members of your own agency.</span>';

// ── load ────────────────────────────────────────────────────────────────
async function load() {
  try {
    S.user = await C.user();
    if (!S.user) return renderWho();
    S.list = await C.myAgencies(); S.cur = C.pickAgency(S.list);
    if (!S.cur || S.cur.role === 'partner') return renderWho();
    const a = mineId(), live = (x) => x.eq('agency_id', a).is('deleted_at', null);
    const [res, plans, insp, repairs, supplies, moves, me, custody, people] = await Promise.all([
      C.select('resources', x => live(x).neq('kind', 'staffing')), C.select('inspect_plans', x => live(x).order('name')), C.select('inspections', x => live(x).order('at', { ascending: false }).limit(2000)),
      C.select('repairs', x => live(x).order('created_at', { ascending: false })), C.select('supplies', x => live(x).order('name')), C.select('supply_moves', x => live(x).order('at', { ascending: false }).limit(2000)),
      C.rpc('my_person').catch(() => []), C.select('custody', x => live(x).order('at', { ascending: false }).limit(3000)), C.select('people', x => live(x).order('name')),
    ]);
    const all = res; S.custody = custody; S.people = people;
    Object.assign(S, { all, res: all.filter(r => !r.disposition), gone: all.filter(r => r.disposition), plans, insp, repairs, supplies, moves, me: (me || []).find(p => p.agency_id === a) || null });
  } catch (e) { $('#who').innerHTML = `<p class="cloff">Cannot reach the shared server: ${esc(e.message)}. This page needs the connection.</p>`; hideTabs(); return; }
  render();
  const h = location.hash.match(/code=([^&]+)/); if (h) { setTab('scan'); $('#scanIn').value = decodeURIComponent(h[1]); lookup(); history.replaceState(null, '', location.pathname); }
}
function renderWho() {
  if (!S.user) { $('#who').innerHTML = '<div class="clsec"><p>Sign in on the <a href="agencies.html">Agencies</a> page to use Equipment and supplies.</p></div>'; hideTabs(); return; }
  if (!S.cur) { $('#who').innerHTML = `<div class="clsec"><p>You are signed in as ${esc(S.user.email)} but not active in an agency yet.</p></div>`; hideTabs(); return; }
  if (S.cur.role === 'partner') { $('#who').innerHTML = `<div class="clsec"><p>You are a partner of ${esc(S.cur.agency.name)}. Partners see only what the EOC publishes on <a href="partner.html">Partner View</a>; equipment records are not shared with partners.</p></div>`; hideTabs(); return; }
  const act = S.list.filter(m => m.status === 'active');
  $('#who').innerHTML = `<div class="clwho" style="margin:0 0 10px">${act.length > 1 ? `<label>Working as<select id="curAg">${act.map(m => `<option value="${m.agency_id}"${m.agency_id === mineId() ? ' selected' : ''}>${esc(m.agency.name)}</option>`).join('')}</select></label>` : `<b>${esc(S.cur.agency.name)}</b>`}<span class="meta">${esc(S.cur.role)} · ${esc(S.user.email)}</span><button class="small ghost" id="bReload">Refresh</button></div>`;
  $('.cltabs').classList.remove('hidden');
}
function hideTabs() { $('.cltabs').classList.add('hidden'); $$('.pwtab').forEach(s => s.classList.add('hidden')); }
function render() { renderWho(); if (!S.cur) return; setTab(S.tab); renderDue(); renderItems(); renderPlans(); renderRepairs(); renderSupplies(); renderLabels(); }

// ── due ────────────────────────────────────────────────────────────────
function renderDue() {
  const now = Date.now(), D = dueList(S.res, S.plans, S.insp, now), bad = D.filter(d => d.state !== 'ok'), oos = autoOutOfService(D), R = repairSummary(S.repairs, now), A = supplyAlerts(S.supplies, now), W = warrantyAlerts(S.res, now);
  const n = bad.filter(d => d.state !== 'soon').length + R.overdue.length + A.low.length + A.expired.length;
  $('#tnDue').textContent = n ? `(${n})` : '';
  const ed = canEdit();
  $('#due').innerHTML = `<div class="rdgrid">
    <div class="clsec"><h2>Inspections <span class="meta">${bad.length} need attention</span></h2>
      ${oos.length && ed ? `<p class="rdgap">${oos.length} overdue on a checklist that takes items out of service. <button class="small danger" id="bOos">Take ${oos.length} out of service</button></p>` : ''}
      ${bad.slice(0, 25).map(d => `<p>${pill(...STATE[d.state])} <b>${esc(nm(d.resource))}</b> <span class="meta">${esc(d.plan.name)}${d.last ? ` · last ${esc(dd(d.last.at))}${d.failed ? ' (failed)' : ''}` : ''}${d.state === 'overdue' ? ` · ${-d.daysLeft} days late` : d.state === 'soon' ? ` · due ${esc(dd(d.due))}` : ''}</span> ${ed ? `<button class="small" data-inspect="${d.resource.id}" data-plan="${d.plan.id}">Inspect</button>` : ''}</p>`).join('') || `<p class="hint">${S.plans.length ? 'Every inspection is current.' : 'No checklists yet. Start one on the Checklists tab.'}</p>`}</div>
    <div class="clsec"><h2>Repairs <span class="meta">${R.open.length} open</span></h2>${R.open.slice(0, 12).map(r => `<p>${r.out_of_service ? pill('#ff3b5c', 'Out of service') : ''}${R.overdue.includes(r) ? pill('#ff9f1c', 'Late') : ''} <b>${esc(rname(r.resource_id))}</b> ${esc(r.problem)} <span class="meta">${r.assignee ? esc(r.assignee) : 'unassigned'}${r.due ? ` · due ${esc(r.due)}` : ''}</span></p>`).join('') || '<p class="hint">None open.</p>'}</div>
    <div class="clsec"><h2>Supplies <span class="meta">${A.low.length + A.expired.length + A.expiring.length}</span></h2>
      ${A.low.map(s => `<p>${pill('#ff9f1c', 'Low')} <b>${esc(s.name)}</b> <span class="meta">${N(s.qty)} of minimum ${N(s.min_qty)} ${esc(s.unit)}${s.location ? ` · ${esc(s.location)}` : ''}</span></p>`).join('')}
      ${A.expired.map(s => `<p>${pill('#ff3b5c', 'Expired')} <b>${esc(s.name)}</b> <span class="meta">${N(s.qty)} ${esc(s.unit)} · lot ${esc(s.lot || 'not given')} · ${esc(s.expires)}</span></p>`).join('')}
      ${A.expiring.map(s => `<p>${pill('#ffd23f', `${s.daysLeft} days`)} <b>${esc(s.name)}</b> <span class="meta">${N(s.qty)} ${esc(s.unit)} · expires ${esc(s.expires)}</span></p>`).join('')}
      ${!A.low.length && !A.expired.length && !A.expiring.length ? '<p class="hint">Nothing low or expiring in 30 days.</p>' : ''}</div>
    <div class="clsec"><h2>Checked out <span class="meta">${S.res.filter(r => currentHolder(S.custody, r.id)).length}</span></h2>${(() => { const O = overdueOut(S.custody, S.res, now, OUT_DAYS), L = S.res.map(r => ({ r, h: currentHolder(S.custody, r.id) })).filter(x => x.h); return L.slice(0, 15).map(({ r, h }) => { const late = O.find(o => o.resource.id === r.id); return `<p>${late ? pill('#ff9f1c', `${late.daysOut} days out`) : ''} <b>${esc(nm(r))}</b> <span class="meta">${esc(h.holder)} since ${esc(dd(h.since))}${h.incident ? ` · ${esc(h.incident)}` : ''}</span></p>`; }).join('') || '<p class="hint">Nothing checked out.</p>'; })()}</div>
    <div class="clsec"><h2>Warranty <span class="meta">${W.length}</span></h2>${W.map(w => `<p>${pill(w.daysLeft < 0 ? '#6b7a8c' : '#ffd23f', w.daysLeft < 0 ? 'Ended' : `${w.daysLeft} days`)} <b>${esc(nm(w.resource))}</b> <span class="meta">${esc(w.resource.warranty_ends)}</span></p>`).join('') || '<p class="hint">No warranty ending in 60 days.</p>'}</div>
  </div>`;
}

// ── items and kits ────────────────────────────────────────────────────
function itemCard(r, depth = 0) {
  const on = S.open === r.id, st = STATUS[r.status] || STATUS.in_service, ed = canEdit(), { kids } = kitTree(S.res);
  const hold = currentHolder(S.custody, r.id);
  const hist = on ? [...S.custody.filter(c => c.resource_id === r.id).map(c => ({ at: c.at, t: `${c.action === 'out' ? `Checked out to ${c.holder}` : `Checked in from ${c.holder}`}${c.incident ? ` (${c.incident})` : ''}${c.note ? `: ${c.note}` : ''}` })), ...S.insp.filter(i => i.resource_id === r.id).map(i => ({ at: i.at, t: `Inspection ${i.outcome === 'fail' ? 'FAILED' : 'passed'}${i.by_name ? ` by ${i.by_name}` : ''}${S.plans.find(p => p.id === i.plan_id) ? ` (${S.plans.find(p => p.id === i.plan_id).name})` : ''}${i.notes ? `: ${i.notes}` : ''}`, fail: i.outcome === 'fail' })), ...S.repairs.filter(x => x.resource_id === r.id).map(x => ({ at: x.created_at, t: `Repair ${x.status}: ${x.problem}${x.cost != null ? `, ${money(x.cost)}` : ''}` }))].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, 15) : [];
  return `<div class="ccard${on ? ' on' : ''}" style="--c:${st.color}" data-open="${r.id}"><div class="ch"><div class="am"><b>${esc(nm(r))}${r.critical ? '<span class="cltag">critical</span>' : ''}</b><span>${esc(label(r))}${r.qty > 1 ? ` · qty ${r.qty}` : ''}${r.station ? ` · ${esc(r.station)}` : ''}${r.code ? ` · <code>${esc(r.code)}</code>` : ''}${kids.get(r.id)?.length ? ` · holds ${kids.get(r.id).length}` : ''}${r.warranty_ends ? ` · warranty to ${esc(r.warranty_ends)}` : ''}${hold ? ` · out to ${esc(hold.holder)} since ${esc(dd(hold.since))}` : ''}</span></div>${r.disposition ? pill('#6b7a8c', DISPOSITIONS[r.disposition] || r.disposition) : `${hold ? pill('#c77dff', 'Checked out') : ''}${pill(st.color, st.label)}`}</div>
    ${on ? `<div class="cd">${r.funding_source || r.use_restriction ? `<p class="meta">${r.funding_source ? `Funded by ${esc(r.funding_source)}` : ''}${r.funding_source && r.use_restriction ? ' · ' : ''}${r.use_restriction ? `Use: ${esc(r.use_restriction)}` : ''}</p>` : ''}${r.disposition ? `<p class="meta">${esc(DISPOSITIONS[r.disposition] || r.disposition)}${r.disposed_on ? ` on ${esc(r.disposed_on)}` : ''}${r.disposed_note ? `: ${esc(r.disposed_note)}` : ''}</p>` : ''}${hist.length ? hist.map(h => `<p class="meta${h.fail ? ' warnl' : ''}">${esc(dd(h.at))}: ${esc(h.t)}</p>`).join('') : '<p class="meta">No inspections or repairs yet.</p>'}
      ${ed ? `<div class="btns"><button class="small" data-iedit="${r.id}">Code, kit, funding, disposal</button>${r.disposition ? '' : `${hold ? `<button class="small primary" data-cin="${r.id}">Check in</button>` : `<button class="small" data-cout="${r.id}">Check out</button>`}<button class="small" data-inspect="${r.id}">Inspect</button><button class="small" data-addrep="${r.id}">Report a problem</button>`}</div>` : ''}</div>` : ''}</div>
    ${kids.get(r.id)?.length ? `<div class="eqkit">${kids.get(r.id).map(k => itemCard(k, depth + 1)).join('')}</div>` : ''}`;
}
function renderItems() {
  const f = $('#iFind').value.trim().toLowerCase(), show = $('#iShow').value, { top } = kitTree(S.res);
  $('#tnItems').textContent = S.res.length ? `(${S.res.length})` : '';
  $('#itemBtns').innerHTML = '<button class="small" data-csv="items">CSV</button><button class="small" data-csv="custody">Custody CSV</button>';
  const flat = f || show;
  const base = show === 'gone' ? S.gone : show === 'out' ? S.res.filter(r => currentHolder(S.custody, r.id)) : S.res;
  const L = flat ? base.filter(r => !f || `${nm(r)} ${label(r)} ${r.code} ${r.station} ${r.funding_source || ''}`.toLowerCase().includes(f)) : top;
  $('#items').innerHTML = L.map(r => flat ? itemCard({ ...r }, 0).replace(/<div class="eqkit">[\s\S]*$/, '') : itemCard(r)).join('') || `<p class="hint">${show === 'gone' ? 'Nothing has been disposed of.' : show === 'out' ? 'Nothing is checked out.' : S.res.length ? 'Nothing matches.' : 'No items yet. Add apparatus and equipment on the Resource Inventory page.'}</p>`;
}
function openItem(r) {
  closeForm(); S.form = 'item'; S.edit = r.id;
  const others = S.res.filter(x => x.id !== r.id && !makesLoop(r.id, x.id, S.res));
  $('#f-main').innerHTML = `<h3>${esc(nm(r))}</h3><div class="row" style="grid-template-columns:1fr 1.4fr 1fr"><label>Scan code<input id="i_code" value="${esc(r.code || '')}" placeholder="${esc(nextCode('EQ', S.res.map(x => x.code).concat(S.supplies.map(x => x.code))))}"></label><label>Inside kit or vehicle<select id="i_parent"><option value="">Not in a kit</option>${others.map(x => `<option value="${x.id}"${x.id === r.parent_id ? ' selected' : ''}>${esc(nm(x))}</option>`).join('')}</select></label><label>Warranty ends<input id="i_war" type="date" value="${esc(r.warranty_ends || '')}"></label></div>
    <div class="row" style="grid-template-columns:1fr 1.4fr"><label>Funding source<input id="i_fund" value="${esc(r.funding_source || '')}" placeholder="SHSP FY2024, county general fund"></label><label>Use restrictions<input id="i_use" value="${esc(r.use_restriction || '')}" placeholder="Grant-funded: keep for its purpose 5 years"></label></div>
    <label class="clcheck"><input type="checkbox" id="i_crit"${r.critical ? ' checked' : ''}> Critical: flag it when it is out of service</label>
    <details class="rdpick"${r.disposition ? ' open' : ''}><summary>Disposal</summary><div class="row" style="grid-template-columns:1fr 1fr 2fr"><label>Disposition<select id="i_disp"><option value="">Still in use</option>${Object.entries(DISPOSITIONS).map(([k, v]) => `<option value="${k}"${k === r.disposition ? ' selected' : ''}>${v}</option>`).join('')}</select></label><label>Date<input id="i_dispd" type="date" value="${esc(r.disposed_on || '')}"></label><label>Note<input id="i_dispn" value="${esc(r.disposed_note || '')}" placeholder="Sold at auction, transferred to the city"></label></div><p class="hint">Equipment bought with federal grant money usually needs the grantor's approval before it is sold, transferred or scrapped. A disposed item leaves the active lists; its record stays under Show: Disposed.</p></details>${saveBtns('Save')}`;
  showForm();
}

// ── checklists ────────────────────────────────────────────────────────
function renderPlans() {
  const ed = canEdit();
  $('#tnPlans').textContent = S.plans.length ? `(${S.plans.length})` : '';
  $('#planBtns').innerHTML = ed ? `<button class="small primary" data-add="plan">+ Checklist</button><select id="tplPick" aria-label="Start from a template"><option value="">From a template</option>${PLAN_TEMPLATES.map((t, i) => `<option value="${i}">${esc(t.name)}</option>`).join('')}</select>` : '';
  $('#plans').innerHTML = S.plans.map(p => { const n = S.res.filter(r => covers(p, r)).length, on = S.open === p.id;
    return `<div class="ccard${on ? ' on' : ''}" style="--c:${p.paused ? '#6b7a8c' : '#4ea8ff'}" data-open="${p.id}"><div class="ch"><div class="am"><b>${esc(p.name)}</b><span>every ${p.every_days} day${p.every_days > 1 ? 's' : ''} · warn ${p.remind_days} days ahead · ${n} item${n === 1 ? '' : 's'} · ${p.steps.length} steps${p.auto_oos ? ' · overdue goes out of service' : ''}</span></div>${p.paused ? pill('#6b7a8c', 'Paused') : ''}</div>
      ${on ? `<div class="cd"><ol class="meta">${p.steps.map(s => `<li>${esc(s)}</li>`).join('')}</ol><p class="meta">Covers: ${esc(S.res.filter(r => covers(p, r)).map(nm).join(', ') || 'nothing yet')}</p>${ed ? `<div class="btns"><button class="small" data-pledit="${p.id}">Edit</button><button class="small" data-plpause="${p.id}">${p.paused ? 'Resume' : 'Pause'}</button><button class="small ghost danger" data-pldel="${p.id}">Remove</button></div>` : ''}</div>` : ''}</div>`; }).join('') || '<p class="hint">No checklists yet. Start from a template, then change the steps to match your equipment.</p>';
}
function openPlan(p = null, tpl = null) {
  closeForm(); S.form = 'plan'; S.edit = p?.id || null; const x = p || tpl || { name: '', every_days: 30, remind_days: 7, steps: [], kind: '', category: '' };
  const kinds = [...new Set(S.res.map(r => r.kind))], cats = [...new Set(S.res.map(r => r.category).filter(Boolean))];
  $('#f-main').innerHTML = `<h3>${p ? 'Edit checklist' : 'Checklist'}</h3><div class="row" style="grid-template-columns:1.6fr 1fr 1fr"><label>Name<input id="pl_name" value="${esc(x.name)}"></label><label>Every (days)<input id="pl_every" type="number" min="1" step="1" value="${x.every_days}"></label><label>Warn (days ahead)<input id="pl_rem" type="number" min="0" step="1" value="${x.remind_days}"></label></div>
    <label>Steps, one per line<textarea id="pl_steps" rows="6">${esc((x.steps || []).join('\n'))}</textarea></label>
    <div class="row" style="grid-template-columns:1fr 1fr"><label>Covers every item of kind<select id="pl_kind"><option value="">Only the items picked below</option>${['apparatus', 'equipment', 'capability'].map(k => `<option${k === x.kind ? ' selected' : ''}>${k}</option>`).join('')}</select></label><label>And category<input id="pl_cat" list="dlCat" value="${esc(x.category || '')}" placeholder="Any"></label></div><datalist id="dlCat">${cats.map(c => `<option value="${esc(c)}">`).join('')}</datalist>
    <details class="rdpick"${(x.resource_ids || []).length ? ' open' : ''}><summary>Or pick items by name</summary><div class="qualpick">${S.res.map(r => `<label><input type="checkbox" data-plr="${r.id}"${(x.resource_ids || []).includes(r.id) ? ' checked' : ''}>${esc(nm(r))}</label>`).join('')}</div></details>
    <label class="clcheck"><input type="checkbox" id="pl_oos"${x.auto_oos ? ' checked' : ''}> Overdue items go out of service</label>${saveBtns(p ? 'Save' : 'Add checklist')}`;
  void kinds; showForm();
}

// ── inspect ───────────────────────────────────────────────────────────
function openInspect(resId, planId) {
  const r = S.res.find(x => x.id === resId), plans = S.plans.filter(p => covers(p, r) || p.id === planId);
  closeForm(); S.form = 'inspect'; S.ctx = { resId, planId: planId || plans[0]?.id || '' };
  const pl = S.plans.find(p => p.id === S.ctx.planId), steps = pl?.steps?.length ? pl.steps : ['General condition'];
  S.steps = steps.map(s => ({ step: s, result: '', note: '' }));
  $('#f-main').innerHTML = `<h3>Inspect ${esc(nm(r))}</h3><div class="row" style="grid-template-columns:1.4fr 1fr"><label>Checklist<select id="in_plan">${plans.map(p => `<option value="${p.id}"${p.id === S.ctx.planId ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}<option value=""${!pl ? ' selected' : ''}>No checklist (one-off)</option></select></label><label>Inspected by<input id="in_by" value="${esc(S.me?.name || '')}" placeholder="Name"></label></div>
    <div class="eqsteps">${S.steps.map((s, i) => `<label><span>${esc(s.step)}<input data-snote="${i}" placeholder="Note" style="display:block;margin-top:4px;width:100%"></span><span class="seg">${['pass', 'fail', 'na'].map(v => `<button type="button" class="small" data-step="${i}" data-r="${v}">${v === 'na' ? 'N/A' : v === 'pass' ? 'Pass' : 'Fail'}</button>`).join('')}</span></label>`).join('')}</div>
    <div class="btns" style="margin:8px 0"><button class="small" id="bAllPass">All pass</button></div>
    <label>Notes<input id="in_notes"></label><label class="clcheck"><input type="checkbox" id="in_rep" checked> If anything fails, open a repair and take the item out of service</label>${saveBtns('Save inspection')}`;
  showForm();
}

// ── repairs ───────────────────────────────────────────────────────────
function renderRepairs() {
  const ed = canEdit(), all = $('#rShow').value === 'all', R = repairSummary(S.repairs);
  $('#tnRepairs').textContent = R.open.length ? `(${R.open.length})` : '';
  $('#repBtns').innerHTML = `${ed ? '<button class="small primary" data-addrep="">+ Repair</button>' : ''}<button class="small" data-csv="repairs">CSV</button>`;
  const L = S.repairs.filter(r => all || r.status === 'open');
  $('#repairs').innerHTML = (L.map(r => { const on = S.open === r.id;
    return `<div class="ccard${on ? ' on' : ''}" style="--c:${r.status !== 'open' ? '#6b7a8c' : r.out_of_service ? '#ff3b5c' : '#ff9f1c'}" data-open="${r.id}"><div class="ch"><div class="am"><b>${esc(rname(r.resource_id))}: ${esc(r.problem)}</b><span>${esc(dd(r.created_at))}${r.assignee ? ` · ${esc(r.assignee)}` : ''}${r.due ? ` · due ${esc(r.due)}` : ''}${r.cost != null ? ` · ${money(r.cost)}` : ''}</span></div>${r.status === 'open' ? (r.out_of_service ? pill('#ff3b5c', 'Out of service') : pill('#ff9f1c', 'Open')) : pill('#6b7a8c', r.status === 'done' ? 'Done' : 'Cancelled')}</div>
      ${on ? `<div class="cd">${r.cause ? `<p class="meta">Cause: ${esc(r.cause)}</p>` : ''}${r.notes ? `<p class="meta">${esc(r.notes)}</p>` : ''}${r.done_at ? `<p class="meta">Done ${esc(dd(r.done_at))}</p>` : ''}${ed && r.status === 'open' ? `<div class="btns"><button class="small primary" data-repdone="${r.id}">Done</button><button class="small" data-repedit="${r.id}">Edit</button><button class="small ghost" data-repcancel="${r.id}">Cancel repair</button></div>` : ''}</div>` : ''}</div>`; }).join('') || '<p class="hint">No repairs.</p>') + (R.cost ? `<p class="meta">Repair cost recorded: ${money(R.cost)}</p>` : '');
}
function openRepair(resId = '', rep = null) {
  closeForm(); S.form = 'repair'; S.edit = rep?.id || null; const x = rep || {};
  $('#f-main').innerHTML = `<h3>${rep ? 'Edit repair' : 'Repair'}</h3><div class="row" style="grid-template-columns:1.2fr 2fr"><label>Item<select id="rp_res">${S.res.map(r => `<option value="${r.id}"${r.id === (rep?.resource_id || resId) ? ' selected' : ''}>${esc(nm(r))}</option>`).join('')}</select></label><label>Problem<input id="rp_prob" value="${esc(x.problem || '')}" placeholder="Pump will not engage"></label></div>
    <div class="row" style="grid-template-columns:1.4fr 1fr 1fr 1fr"><label>Cause<input id="rp_cause" value="${esc(x.cause || '')}"></label><label>Assigned to<input id="rp_who" value="${esc(x.assignee || '')}" placeholder="Shop or person"></label><label>Due<input id="rp_due" type="date" value="${esc(x.due || '')}"></label><label>Cost ($)<input id="rp_cost" type="number" min="0" step="0.01" value="${esc(x.cost ?? '')}"></label></div>
    <label>Notes<input id="rp_notes" value="${esc(x.notes || '')}"></label><label class="clcheck"><input type="checkbox" id="rp_oos"${x.out_of_service ?? true ? ' checked' : ''}> Out of service until done</label>${saveBtns(rep ? 'Save' : 'Open repair')}`;
  showForm();
}
async function syncStatus(resId) {
  const r = S.res.find(x => x.id === resId); if (!r) return;
  const reps = (await C.select('repairs', x => x.eq('resource_id', resId).is('deleted_at', null)));
  const st = statusAfterRepairs(r, reps); if (st !== r.status) await C.update('resources', { id: r.id }, { status: st });
}

// ── supplies ──────────────────────────────────────────────────────────
function renderSupplies() {
  const ed = canEdit(), f = $('#sFind').value.trim().toLowerCase(), show = $('#sShow').value, A = supplyAlerts(S.supplies), flag = new Set([...A.low, ...A.expired, ...A.expiring].map(s => s.id));
  $('#tnSupplies').textContent = flag.size ? `(${flag.size})` : '';
  $('#supBtns').innerHTML = `${ed ? '<button class="small primary" data-add="supply">+ Supply</button>' : ''}<button class="small" data-csv="supplies">CSV</button><button class="small" data-csv="moves">Moves CSV</button>`;
  const L = S.supplies.filter(s => (!f || `${s.name} ${s.lot} ${s.location} ${s.code}`.toLowerCase().includes(f)) && (!show || flag.has(s.id)));
  $('#supplies').innerHTML = L.map(s => { const on = S.open === s.id, low = A.low.some(x => x.id === s.id), exp = A.expired.some(x => x.id === s.id), soon = A.expiring.find(x => x.id === s.id);
    return `<div class="ccard${on ? ' on' : ''}" style="--c:${exp ? '#ff3b5c' : low ? '#ff9f1c' : soon ? '#ffd23f' : '#2ee6a6'}" data-open="${s.id}"><div class="ch"><div class="am"><b>${esc(s.name)}</b><span>${N(s.qty)} ${esc(s.unit)}${Number(s.min_qty) ? ` · min ${N(s.min_qty)}` : ''}${s.location ? ` · ${esc(s.location)}` : ''}${s.lot ? ` · lot ${esc(s.lot)}` : ''}${s.expires ? ` · expires ${esc(s.expires)}` : ''}${s.code ? ` · <code>${esc(s.code)}</code>` : ''}</span></div>${exp ? pill('#ff3b5c', 'Expired') : low ? pill('#ff9f1c', 'Low') : soon ? pill('#ffd23f', `${soon.daysLeft} days`) : ''}</div>
      ${ed ? `<div class="btns sbtn"><button class="small" data-move="${s.id}" data-dir="-1">Use or remove</button><button class="small" data-move="${s.id}" data-dir="1">Add stock</button></div>` : ''}
      ${on ? `<div class="cd">${S.moves.filter(m => m.supply_id === s.id).slice(0, 12).map(m => `<p class="meta">${esc(dd(m.at))}: ${Number(m.delta) > 0 ? '+' : ''}${N(m.delta)} ${esc(s.unit)}${m.reason ? ` · ${esc(m.reason)}` : ''}${m.incident ? ` · ${esc(m.incident)}` : ''}</p>`).join('') || '<p class="meta">No moves yet.</p>'}${s.notes ? `<p class="meta">${esc(s.notes)}</p>` : ''}${ed ? `<div class="btns"><button class="small" data-sedit="${s.id}">Edit</button><button class="small ghost danger" data-sdel="${s.id}">Remove</button></div>` : ''}</div>` : ''}</div>`; }).join('') || `<p class="hint">${S.supplies.length ? 'Nothing matches.' : 'No supplies yet.'}</p>`;
  const U = usageByIncident(S.moves, S.supplies);
  $('#usage').innerHTML = Object.keys(U).length ? `<div class="clsec"><h2>Used on incidents</h2><table class="cltab"><tr><th>Incident</th><th>Supply</th><th class="num">Used</th></tr>${Object.entries(U).flatMap(([i, x]) => Object.entries(x).map(([k, n]) => `<tr><td>${esc(i)}</td><td>${esc(k)}</td><td class="num">${N(n)}</td></tr>`)).join('')}</table></div>` : '';
}
function openSupply(s = null) {
  closeForm(); S.form = 'supply'; S.edit = s?.id || null; const x = s || {};
  $('#f-main').innerHTML = `<h3>${s ? 'Edit supply' : 'Supply'}</h3><div class="row" style="grid-template-columns:2fr 1fr 1fr 1fr"><label>Name<input id="su_name" value="${esc(x.name || '')}" placeholder="Bottled water, 16.9 oz case"></label><label>Unit<input id="su_unit" value="${esc(x.unit || 'each')}"></label><label>${s ? 'Quantity (use moves to change)' : 'Quantity on hand'}<input id="su_qty" type="number" min="0" step="any" value="${esc(x.qty ?? 0)}"${s ? ' disabled' : ''}></label><label>Minimum<input id="su_min" type="number" min="0" step="any" value="${esc(x.min_qty ?? 0)}"></label></div>
    <div class="row" style="grid-template-columns:1.4fr 1fr 1fr 1fr"><label>Location<input id="su_loc" value="${esc(x.location || '')}" placeholder="Warehouse bay 2"></label><label>Lot<input id="su_lot" value="${esc(x.lot || '')}"></label><label>Expires<input id="su_exp" type="date" value="${esc(x.expires || '')}"></label><label>Scan code<input id="su_code" value="${esc(x.code || '')}" placeholder="${esc(nextCode('SUP', S.supplies.map(y => y.code).concat(S.res.map(y => y.code))))}"></label></div>
    <label>Notes<input id="su_notes" value="${esc(x.notes || '')}"></label>${saveBtns(s ? 'Save' : 'Add supply')}`;
  showForm();
}
function openMove(id, dir) {
  const s = S.supplies.find(x => x.id === id); closeForm(); S.form = 'move'; S.ctx = { id, dir };
  $('#f-main').innerHTML = `<h3>${dir < 0 ? 'Use or remove' : 'Add stock'}: ${esc(s.name)}</h3><p class="meta">${N(s.qty)} ${esc(s.unit)} on hand</p><div class="row" style="grid-template-columns:1fr 1.5fr 1.5fr"><label>How many (${esc(s.unit)})<input id="mv_n" type="number" min="0" step="any" value="1"></label><label>Reason<input id="mv_r" list="dlReason" value="${dir < 0 ? 'Issued' : 'Received'}"></label><label>Incident<input id="mv_i" list="dlInc" placeholder="Optional"></label></div>
    <datalist id="dlReason">${(dir < 0 ? ['Issued', 'Used on response', 'Expired, thrown out', 'Damaged', 'Count correction'] : ['Received', 'Donated', 'Returned', 'Count correction']).map(r => `<option value="${r}">`).join('')}</datalist><datalist id="dlInc">${incidents().map(i => `<option value="${esc(i)}">`).join('')}</datalist>${saveBtns('Save')}`;
  showForm(); $('#mv_n').select();
}

// ── scan and labels ───────────────────────────────────────────────────
function lookup(raw) {
  const code = normalizeCode(raw ?? $('#scanIn').value), hit = findCode(code, { resources: S.all, supplies: S.supplies }), ed = canEdit();
  if (!code) return;
  if (!hit) { $('#scanOut').innerHTML = `<p class="rdgap">No item or supply has the code <code>${esc(code)}</code>.${ed ? ' Give it to one from Items and kits or Supplies.' : ''}</p>`; return; }
  S.open = hit.item.id;
  if (hit.type === 'resource') $('#scanOut').innerHTML = `<h3>Item</h3>${itemCard(hit.item)}`;
  else $('#scanOut').innerHTML = `<h3>Supply</h3><div class="ccard on"><div class="ch"><div class="am"><b>${esc(hit.item.name)}</b><span>${N(hit.item.qty)} ${esc(hit.item.unit)}${hit.item.location ? ` · ${esc(hit.item.location)}` : ''}${hit.item.expires ? ` · expires ${esc(hit.item.expires)}` : ''}</span></div></div>${ed ? `<div class="btns"><button class="small primary" data-move="${hit.item.id}" data-dir="-1">Use or remove</button><button class="small" data-move="${hit.item.id}" data-dir="1">Add stock</button></div>` : ''}</div>`;
}
let camStream = null;
async function camera() {
  if (camStream) return stopCam();
  if (!('BarcodeDetector' in window)) return toast('This browser cannot read barcodes from the camera. Type the code, or use a handheld scanner.', true, 8000);
  try {
    const det = new window.BarcodeDetector({ formats: ['code_128', 'qr_code', 'code_39', 'ean_13', 'upc_a', 'data_matrix'] });
    camStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    const v = $('#cam'); v.srcObject = camStream; v.classList.remove('hidden'); await v.play(); $('#bCam').textContent = 'Stop camera';
    const tick = async () => { if (!camStream) return; try { const r = await det.detect(v); if (r[0]) { $('#scanIn').value = r[0].rawValue; stopCam(); lookup(); return; } } catch { /* frame not ready */ } requestAnimationFrame(tick); };
    tick();
  } catch (e) { stopCam(); toast(`Camera: ${e.message}`, true); }
}
function stopCam() { camStream?.getTracks().forEach(t => t.stop()); camStream = null; $('#cam').classList.add('hidden'); $('#bCam').textContent = 'Camera'; }
async function nfc() {
  if (!('NDEFReader' in window)) return toast('This browser cannot read NFC tags (Chrome on Android can).', true, 8000);
  try {
    const r = new window.NDEFReader(); await r.scan(); toast('Hold the tag to the back of the phone.');
    r.onreading = (ev) => { for (const rec of ev.message.records) { if (rec.recordType === 'text' || rec.recordType === 'url') { const t = new TextDecoder(rec.encoding || 'utf-8').decode(rec.data); $('#scanIn').value = t; lookup(); return; } } toast('The tag has no text on it.', true); };
  } catch (e) { toast(`NFC: ${e.message}`, true); }
}
async function writeNfc(code) {
  if (!('NDEFReader' in window)) return toast('This browser cannot write NFC tags (Chrome on Android can).', true, 8000);
  try { toast('Hold a blank tag to the back of the phone.'); await new window.NDEFReader().write({ records: [{ recordType: 'text', data: code }] }); toast(`Wrote ${code} to the tag.`); } catch (e) { toast(`NFC: ${e.message}`, true); }
}
function renderLabels() {
  const L = $('#lWhich').value === 'supplies' ? S.supplies : S.res;
  const withCode = L.filter(x => x.code);
  $('#labels').innerHTML = withCode.map(x => { let svg = ''; try { svg = barcodeSvg(x.code); } catch { svg = '<p>Code has characters a barcode cannot hold</p>'; } return `<div class="eqlabel">${svg}<span>${esc(x.code)}</span><b>${esc(x.name || nm(x))}</b>${canEdit() && 'NDEFReader' in window ? `<button class="small" data-nfcw="${esc(x.code)}">Write to NFC tag</button>` : ''}</div>`; }).join('') || `<p class="hint">Nothing has a code yet. ${canEdit() ? 'Use Give codes to those without.' : ''}</p>`;
}

// ── custody ───────────────────────────────────────────────────────────
function openCustody(id, action) {
  const r = S.all.find(x => x.id === id), h = currentHolder(S.custody, id); closeForm(); S.form = 'custody'; S.ctx = { id, action };
  $('#f-main').innerHTML = `<h3>${action === 'out' ? 'Check out' : 'Check in'}: ${esc(nm(r))}</h3>${h ? `<p class="meta">Out to ${esc(h.holder)} since ${esc(dd(h.since))}${h.incident ? ` for ${esc(h.incident)}` : ''}</p>` : ''}
    <div class="row" style="grid-template-columns:1.3fr 1fr 1.4fr">${action === 'out' ? '<label>Who has it<input id="cu_who" list="dlWho" placeholder="Person, crew or agency"></label>' : ''}<label>Incident<input id="cu_inc" list="dlInc" value="${esc(h?.incident || '')}" placeholder="Optional"></label><label>Note<input id="cu_note" placeholder="${action === 'out' ? 'Condition when issued' : 'Condition when returned'}"></label></div>
    <datalist id="dlWho">${S.people.map(p => `<option value="${esc(p.name)}">`).join('')}</datalist><datalist id="dlInc">${incidents().map(i => `<option value="${esc(i)}">`).join('')}</datalist>${saveBtns(action === 'out' ? 'Check out' : 'Check in')}`;
  showForm();
}

// ── forms ─────────────────────────────────────────────────────────────
const saveBtns = (t) => `<div class="btns"><button class="primary" data-save>${t}</button><button class="ghost" data-cancel>Cancel</button></div>`;
function showForm() { const f = $('#f-main'); f.classList.remove('hidden'); f.scrollIntoView({ block: 'nearest' }); f.querySelector('input:not([disabled]), select, textarea')?.focus(); }
function closeForm() { $('#f-main').classList.add('hidden'); $('#f-main').innerHTML = ''; S.form = null; S.edit = null; S.ctx = null; }
const codeTaken = (code, selfId) => code && [...S.all, ...S.supplies].some(x => x.id !== selfId && normalizeCode(x.code) === normalizeCode(code));
function saveForm() {
  const val = (id) => $(`#${id}`)?.value.trim() ?? '';
  if (S.form === 'item') {
    const code = normalizeCode(val('i_code'));
    if (codeTaken(code, S.edit)) return toast('Another item or supply already has that code.', true);
    try { if (code) barcodeSvg(code); } catch (e) { return toast(e.message, true); }
    const disp = val('i_disp');
    if (disp && !val('i_dispd')) return toast('Give the date it was disposed of.', true);
    if (disp && currentHolder(S.custody, S.edit)) return toast('Check it in before disposing of it.', true);
    return run(() => C.update('resources', { id: S.edit }, { code, parent_id: val('i_parent') || null, warranty_ends: val('i_war') || null, critical: $('#i_crit').checked, funding_source: val('i_fund'), use_restriction: val('i_use'), disposition: disp, disposed_on: disp ? val('i_dispd') : null, disposed_note: disp ? val('i_dispn') : '' }), disp ? 'Saved. The item is now under Disposed.' : 'Saved.');
  }
  if (S.form === 'custody') {
    const { id, action } = S.ctx, holder = action === 'out' ? val('cu_who') : currentHolder(S.custody, id)?.holder || '';
    const err = custodyProblem(S.custody, id, action, holder); if (err) return toast(err, true);
    const pid = S.people.find(p => p.name.toLowerCase() === holder.toLowerCase())?.id || null;
    return run(() => C.insert('custody', { agency_id: mineId(), resource_id: id, action, holder, person_id: action === 'out' ? pid : currentHolder(S.custody, id)?.person_id || null, incident: val('cu_inc'), note: val('cu_note'), at: stamp() }), action === 'out' ? `Checked out to ${holder}.` : 'Checked in.');
  }
  if (S.form === 'plan') {
    const rec = { name: val('pl_name'), every_days: Math.max(1, Math.round(+val('pl_every') || 1)), remind_days: Math.max(0, Math.round(+val('pl_rem') || 0)), steps: val('pl_steps').split('\n').map(x => x.trim()).filter(Boolean), kind: val('pl_kind'), category: val('pl_cat'), resource_ids: $$('[data-plr]').filter(x => x.checked).map(x => x.dataset.plr), auto_oos: $('#pl_oos').checked };
    if (rec.name.length < 3) return toast('Give it a name.', true);
    if (!rec.steps.length) return toast('Give at least one step.', true);
    if (!rec.kind && !rec.resource_ids.length) return toast('Pick a kind it covers, or pick items by name.', true);
    if (rec.resource_ids.length) { rec.kind = ''; rec.category = ''; }
    return run(() => S.edit ? C.update('inspect_plans', { id: S.edit }, rec) : C.insert('inspect_plans', { agency_id: mineId(), ...rec }), 'Saved.');
  }
  if (S.form === 'inspect') {
    S.steps.forEach((s, i) => { s.note = $(`[data-snote="${i}"]`)?.value.trim() || ''; });
    if (S.steps.some(s => !s.result)) return toast('Mark every step pass, fail or N/A.', true);
    const outcome = outcomeOf(S.steps), resId = S.ctx.resId, rep = $('#in_rep').checked;
    const fails = S.steps.filter(s => s.result === 'fail').map(s => s.step + (s.note ? ` (${s.note})` : ''));
    return run(async () => {
      await C.insert('inspections', { agency_id: mineId(), resource_id: resId, plan_id: val('in_plan') || null, by_name: val('in_by'), results: S.steps, outcome, notes: val('in_notes'), at: stamp() });
      if (outcome === 'fail' && rep) { await C.insert('repairs', { agency_id: mineId(), resource_id: resId, problem: `Failed inspection: ${fails.join('; ')}`.slice(0, 500), out_of_service: true }); await syncStatus(resId); }
    }, outcome === 'pass' ? 'Inspection passed.' : rep ? 'Inspection failed: repair opened, item out of service.' : 'Inspection failed.');
  }
  if (S.form === 'repair') {
    const resId = val('rp_res'), rec = { resource_id: resId, problem: val('rp_prob'), cause: val('rp_cause'), assignee: val('rp_who'), due: val('rp_due') || null, cost: val('rp_cost') === '' ? null : Math.max(0, +val('rp_cost')), notes: val('rp_notes'), out_of_service: $('#rp_oos').checked };
    if (rec.problem.length < 3) return toast('Say what is wrong.', true);
    return run(async () => { if (S.edit) await C.update('repairs', { id: S.edit }, rec); else await C.insert('repairs', { agency_id: mineId(), ...rec }); await syncStatus(resId); }, 'Saved.');
  }
  if (S.form === 'supply') {
    const code = normalizeCode(val('su_code'));
    const rec = { name: val('su_name'), unit: val('su_unit') || 'each', min_qty: Math.max(0, +val('su_min') || 0), location: val('su_loc'), lot: val('su_lot'), expires: val('su_exp') || null, code, notes: val('su_notes') };
    if (rec.name.length < 2) return toast('Give the name.', true);
    if (codeTaken(code, S.edit)) return toast('Another item or supply already has that code.', true);
    if (S.edit) return run(() => C.update('supplies', { id: S.edit }, rec), 'Saved.');
    const qty = Math.max(0, +val('su_qty') || 0);
    return run(async () => { const s = await C.insert('supplies', { agency_id: mineId(), ...rec, qty }); if (qty) await C.insert('supply_moves', { agency_id: mineId(), supply_id: s.id, delta: qty, reason: 'Opening count' }); }, 'Added.');
  }
  if (S.form === 'move') {
    const { id, dir } = S.ctx, n = Math.abs(+val('mv_n'));
    if (!n) return toast('Give how many.', true);
    return run(async () => {
      const cur = (await C.select('supplies', x => x.eq('id', id)))[0], qty = applyMove(cur.qty, dir * n);
      await C.update('supplies', { id }, { qty });
      await C.insert('supply_moves', { agency_id: mineId(), supply_id: id, delta: dir * n, reason: val('mv_r'), incident: val('mv_i') });
    }, 'Saved.');
  }
}

// ── CSV ───────────────────────────────────────────────────────────────
function exportCsv(which) {
  const ag = (S.cur.agency.name || 'agency').replace(/[^\w-]+/g, '_'); let rows;
  if (which === 'items') { const D = dueList(S.res, S.plans, S.insp); rows = [['Item', 'Kind', 'Status', 'Code', 'In kit', 'Warranty ends', 'Critical', 'Funding source', 'Use restrictions', 'Disposition', 'Disposed on', 'Checked out to', 'Checklist', 'Last inspected', 'Last result', 'Next due', 'Inspection state']]; const ex = (r) => [r.funding_source || '', r.use_restriction || '', DISPOSITIONS[r.disposition] || '', r.disposed_on || '', currentHolder(S.custody, r.id)?.holder || '']; for (const r of S.all) { const ds = D.filter(d => d.resource.id === r.id); if (!ds.length) rows.push([nm(r), label(r), STATUS[r.status]?.label, r.code, r.parent_id ? rname(r.parent_id) : '', r.warranty_ends || '', r.critical ? 'yes' : '', ...ex(r), '', '', '', '', '']); for (const d of ds) rows.push([nm(r), label(r), STATUS[r.status]?.label, r.code, r.parent_id ? rname(r.parent_id) : '', r.warranty_ends || '', r.critical ? 'yes' : '', ...ex(r), d.plan.name, d.last?.at || '', d.last?.outcome || '', new Date(d.due).toISOString().slice(0, 10), d.state]); } }
  if (which === 'repairs') { rows = [['Item', 'Problem', 'Cause', 'Assigned', 'Due', 'Cost', 'Out of service', 'Status', 'Opened', 'Done']]; for (const r of S.repairs) rows.push([rname(r.resource_id), r.problem, r.cause, r.assignee, r.due || '', r.cost ?? '', r.out_of_service ? 'yes' : 'no', r.status, r.created_at, r.done_at || '']); }
  if (which === 'supplies') { rows = [['Name', 'Unit', 'Quantity', 'Minimum', 'Location', 'Lot', 'Expires', 'Code', 'Notes']]; for (const s of S.supplies) rows.push([s.name, s.unit, s.qty, s.min_qty, s.location, s.lot, s.expires || '', s.code, s.notes]); }
  if (which === 'moves') { rows = [['When', 'Supply', 'Unit', 'Change', 'Reason', 'Incident']]; for (const m of S.moves) { const s = S.supplies.find(x => x.id === m.supply_id); rows.push([m.at, s?.name || 'Removed supply', s?.unit || '', m.delta, m.reason, m.incident]); } }
  if (which === 'custody') rows = custodyRows(S.custody, rname);
  download(`${ag}_${which}.csv`, csv(rows));
}

// ── events ────────────────────────────────────────────────────────────
function setTab(t) { S.tab = t; $$('[role=tab][data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === t)); $$('.pwtab').forEach(s => s.classList.toggle('hidden', s.id !== `tab-${t}`)); try { localStorage.setItem('emt:eqTab', t); } catch { /* none */ } if (t !== 'scan' && camStream) stopCam(); }
document.addEventListener('click', async (e) => {
  const t = e.target, d = t.dataset;
  const tb = t.closest('[role=tab][data-tab]'); if (tb) return setTab(tb.dataset.tab);
  if (t.id === 'bReload') return load();
  const add = t.closest('[data-add]')?.dataset.add; if (add) return add === 'plan' ? openPlan() : openSupply();
  if (t.closest('[data-save]')) return saveForm();
  if (t.closest('[data-cancel]')) return closeForm();
  const cv = t.closest('[data-csv]')?.dataset.csv; if (cv) return exportCsv(cv);
  if (d.step != null && d.r) { S.steps[+d.step].result = d.r; $$(`[data-step="${d.step}"]`).forEach(b => b.classList.toggle('on', b.dataset.r === d.r)); return; }
  if (t.id === 'bAllPass') { S.steps.forEach((s, i) => { s.result = 'pass'; $$(`[data-step="${i}"]`).forEach(b => b.classList.toggle('on', b.dataset.r === 'pass')); }); return; }
  if (d.inspect) return openInspect(d.inspect, d.plan);
  if (d.addrep != null) return openRepair(d.addrep);
  if (d.iedit) return openItem(S.all.find(r => r.id === d.iedit));
  if (d.cout) return openCustody(d.cout, 'out');
  if (d.cin) return openCustody(d.cin, 'in');
  if (d.pledit) return openPlan(S.plans.find(p => p.id === d.pledit));
  if (d.plpause) { const p = S.plans.find(x => x.id === d.plpause); return run(() => C.update('inspect_plans', { id: p.id }, { paused: !p.paused }), p.paused ? 'Resumed.' : 'Paused.', true); }
  if (d.pldel) { if (!confirm('Remove this checklist? Past inspections stay.')) return; return run(() => C.update('inspect_plans', { id: d.pldel }, { deleted_at: stamp() }), 'Removed.', true); }
  if (d.repedit) return openRepair('', S.repairs.find(r => r.id === d.repedit));
  if (d.repdone || d.repcancel) { const id = d.repdone || d.repcancel, r = S.repairs.find(x => x.id === id); return run(async () => { await C.update('repairs', { id }, d.repdone ? { status: 'done', done_at: stamp() } : { status: 'cancelled' }); await syncStatus(r.resource_id); }, d.repdone ? 'Done; the item is back in service if nothing else holds it.' : 'Cancelled.', true); }
  if (d.move) return openMove(d.move, +d.dir);
  if (d.sedit) return openSupply(S.supplies.find(s => s.id === d.sedit));
  if (d.sdel) { if (!confirm('Remove this supply? Its moves stay in the record.')) return; return run(() => C.update('supplies', { id: d.sdel }, { deleted_at: stamp() }), 'Removed.', true); }
  if (t.id === 'bOos') { const ids = autoOutOfService(dueList(S.res, S.plans, S.insp)); if (!confirm(`Take ${ids.length} overdue item${ids.length > 1 ? 's' : ''} out of service: ${ids.map(rname).join(', ')}?`)) return; return run(async () => { for (const id of ids) await C.update('resources', { id }, { status: 'out_of_service' }); }, 'Taken out of service.', true); }
  if (t.id === 'bLook') return lookup();
  if (t.id === 'bCam') return camera();
  if (t.id === 'bNfc') return nfc();
  if (d.nfcw) return writeNfc(d.nfcw);
  if (t.id === 'bCodes') { const sup = $('#lWhich').value === 'supplies', L = (sup ? S.supplies : S.res).filter(x => !x.code); if (!L.length) return toast('Everything already has a code.'); if (!confirm(`Give codes to ${L.length}?`)) return;
    return run(async () => { const used = [...S.res, ...S.supplies].map(x => x.code).filter(Boolean); for (const x of L) { const c = nextCode(sup ? 'SUP' : 'EQ', used); used.push(c); await C.update(sup ? 'supplies' : 'resources', { id: x.id }, { code: c }); } }, 'Codes given.', true); }
  if (t.id === 'bPrint') { document.body.classList.add('eqprint'); window.print(); setTimeout(() => document.body.classList.remove('eqprint'), 500); return; }
  if (t.closest('select, input, a, button, table, textarea, label, code')) return;
  const card = t.closest('[data-open]'); if (card && !t.closest('.cd')) { S.open = S.open === card.dataset.open ? null : card.dataset.open; render(); }
});
document.addEventListener('change', (e) => {
  const t = e.target;
  if (t.id === 'curAg') { C.setAgency(t.value); load(); return; }
  if (t.id === 'rShow') return renderRepairs();
  if (t.id === 'iShow') return renderItems();
  if (t.id === 'sShow') return renderSupplies();
  if (t.id === 'lWhich') return renderLabels();
  if (t.id === 'tplPick' && t.value !== '') { const tp = PLAN_TEMPLATES[+t.value]; t.value = ''; return openPlan(null, tp); }
  if (t.id === 'in_plan') { const r = S.ctx.resId; return openInspect(r, t.value); }
});
document.addEventListener('input', (e) => { if (e.target.id === 'iFind') renderItems(); if (e.target.id === 'sFind') renderSupplies(); });
document.addEventListener('keydown', (e) => { if (e.target.id === 'scanIn' && e.key === 'Enter') { e.preventDefault(); lookup(); } });
try { const t = localStorage.getItem('emt:eqTab'); if (['due', 'items', 'plans', 'repairs', 'supplies', 'scan'].includes(t)) S.tab = t; } catch { /* none */ }
try { C.onAuth((ev) => { if (ev === 'SIGNED_IN' || ev === 'SIGNED_OUT') load(); }); } catch (e) { $('#who').innerHTML = `<p class="cloff">${esc(e.message)}</p>`; }
setInterval(() => { if (!S.form && S.cur && S.tab === 'due') renderDue(); }, 60000);
void DAY;
load();
