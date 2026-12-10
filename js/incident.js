// The Incident page: one incident from the incident command (ICS) side, its
// tools, and the buttons that activate the EOC (with the Policy Group), a
// Joint Information Center or a MAC Group. See activation.js.
import { mountShell } from './shell.js';
import * as store from './store.js';
import { esc } from './store.js';
import { currentUser, setCurrentUser, directory, groupsFor, currentPeriodOf as msgPeriod } from './messaging.js';
import { currentPeriodOf } from './periods.js';
import { LEVELS, levelText, meansOf } from './eocstatus.js';
import { hm, md, zoneAbbr } from './when.js';
import * as A from './activation.js';
import { LIFELINES, LL_STATUS, lifelinesNow } from './sitreplib.js';

mountShell({ module: 'incident' });
const $ = (s, r = document) => r.querySelector(s);
const S = { inc: null, modal: null };

function toast(msg, err = false) {
  const t = $('#toast'); t.innerHTML = msg; t.classList.toggle('err', err); t.classList.remove('hidden');
  clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), 5000);
}
const incs = () => store.list('incidents').sort((a, b) => (a.status === 'closed') - (b.status === 'closed') || (b.updatedAt || '').localeCompare(a.updatedAt || ''));
const cur = () => (S.inc ? store.get('incidents', S.inc) : null);
const me = () => $('#me').value.trim();
const withInc = (href) => { if (!S.inc) return href; const [p, h] = href.split('#'); return `${p}${p.includes('?') ? '&' : '?'}incident=${encodeURIComponent(S.inc)}${h ? `#${h}` : ''}`; };
const EX = '<span class="icextag">EX</span>';
const at = (t) => t ? `${md(t)} ${hm(t)} ${zoneAbbr(t)}` : '';

// ── tiles ───────────────────────────────────────────────────────────────
const ICS = [
  ['🗂', 'Incident Log', 'ops.html', 'Running log, check-in, plan and radio channels.'],
  ['📄', 'ICS forms and IAP', 'ops.html#forms', 'ICS 201 to 214 built from the log; print the IAP.'],
  ['🅿', 'Planning P', 'planning.html', 'Meetings for each Operational Period and IAP approval.'],
  ['📻', 'Field Reports', 'field.html', 'Calls, radio traffic and spotter reports on a map.'],
  ['☑', 'Tasks', 'tasks.html', 'Give, take and follow up on tasks.'],
  ['🚒', 'Assignments and resources', 'ops.html#assign', 'Send units to needs; builds the ICS 204.'],
  ['📦', 'Resource Requests', 'resources.html', 'Request, approve and track outside resources.'],
  ['🅢', 'Staging', 'staging.html', 'Check resources in and fill what Operations asks for.'],
  ['📋', 'Situation Report', 'sitrep.html', 'Significant events, lifelines and declarations.'],
  ['▦', 'Plays and Boards', 'boards.html', 'Run a play; keep status boards together.'],
  ['🚗', 'Evacuation and Shelter', 'evacuation.html', 'Protective actions, routes, shelters and warnings.'],
];
const REC = [
  ['🏚', 'Damage assessment', 'field.html', 'Structures by FEMA damage level from field teams.'],
  ['📨', 'Public Damage Reports', 'intake.html', 'Reports from residents, triaged for field checks.'],
  ['🏘', 'Structure Inventory', 'structures.html', 'Appraisal district structures for damage teams.'],
  ['🏗', 'Public Works', 'publicworks.html', 'Damaged public sites, placards and debris.'],
  ['💲', 'Costs and Grants', 'costs.html', 'Labor, equipment and contracts for reimbursement.'],
  ['📝', 'After-Action', 'aar.html', 'After-action report and improvement plan.'],
];
const tile = ([icon, t, href, d]) => `<a class="ictile" href="${esc(withInc(href))}"><span class="ti">${icon}</span><span class="tt"><b>${esc(t)}</b><small>${esc(d)}</small></span></a>`;

/** Tools to open while an activation is running. */
function toolsFor(a) {
  const L = {
    eoc: [['Open the EOC view', `index.html?view=eoc`], ['Situation Report', 'sitrep.html'], ['Control Room', 'control.html']],
    policy: [['Policy Room', 'policy.html'], ['Declarations', 'declarations.html']],
    jic: [['Joint Information Center', 'jic.html'], ['External Affairs', 'affairs.html'], ['Public Damage Reports', 'intake.html']],
    mac: [['MAC tools: Policy Room', 'policy.html'], ['Partner View', 'partner.html'], ['Agencies and Sharing', 'agencies.html'], ['Resource Requests', 'resources.html']],
  }[a.kind] || [];
  return L.map(([t, h]) => `<a class="btnlink" href="${esc(withInc(h))}">${esc(t)} →</a>`).join('');
}

// ── render ──────────────────────────────────────────────────────────────
function renderPick() {
  const list = incs();
  $('#inc').innerHTML = list.length ? list.map(i => `<option value="${i.id}">${i.exercise ? 'EXERCISE · ' : ''}${esc(i.name || 'Untitled incident')}${i.status === 'closed' ? ' (closed)' : ''}</option>`).join('') : '<option value="">No incidents yet</option>';
  if (!S.inc || !list.some(i => i.id === S.inc)) {
    const q = new URLSearchParams(location.search).get('incident'), last = store.settings().lastIncident;
    S.inc = [q, last].find(id => id && list.some(i => i.id === id)) || list.find(i => i.status !== 'closed')?.id || list[0]?.id || null;
  }
  $('#inc').value = S.inc || '';
  if (document.activeElement !== $('#me')) $('#me').value = currentUser() || '';
  $('#dirNames').innerHTML = directory().names.map(n => `<option>${esc(n)}</option>`).join('');
}
function icOf(inc) {
  const p = currentPeriodOf(inc.id);
  const o = p && store.list('org', o => o.incidentId === inc.id && o.periodId === p.id && o.position === 'Incident Commander' && o.name?.trim());
  if (o?.length) return { names: o.map(x => `${x.name.trim()}${x.agency ? ` (${x.agency})` : ''}`).join(', '), src: 'org' };
  return inc.ic ? { names: inc.ic, src: 'typed' } : null;
}
function renderHead() {
  const inc = cur();
  $('#exNote').innerHTML = inc?.exercise ? '<p class="icex"><b>EXERCISE.</b> This is an exercise incident. Its activations set only the exercise status and never the real EOC status.</p>' : '';
  document.body.classList.toggle('exercise', !!inc?.exercise);
  $('#body').classList.toggle('hidden', !inc);
  if (!inc) { $('#head').innerHTML = '<div class="icempty"><h1>No incident yet</h1><p>Everything starts with an incident. Start one from the Office home, then activate what it needs.</p><a class="btnlink" href="./?new=1">+ New incident</a></div>'; return; }
  const start = Date.parse(inc.startedAt || inc.createdAt), p = currentPeriodOf(inc.id), ic = icOf(inc), sum = A.active(inc.id);
  const status = inc.status === 'closed' ? ['closed', 'Closed'] : inc.phase === 'recovery' ? ['rec', 'Recovery'] : ['resp', 'Response'];
  $('#head').innerHTML = `<div class="ihtop"><h1>${inc.exercise ? EX : ''}${esc(inc.name || 'Untitled incident')}</h1><span class="ihst ${status[0]}">${status[1]}</span>
      ${sum.length ? `<span class="ihchips">${sum.map(a => `<span class="ihchip k-${a.kind}">${esc(A.shortOf(a))}</span>`).join('')}</span>` : ''}</div>
    <div class="ihmeta"><span>${esc(inc.type || 'Other')}</span>${inc.location ? `<span>${esc(inc.location)}</span>` : ''}${[inc.city, inc.county && `${inc.county} County`].filter(Boolean).length ? `<span>${esc([inc.city, inc.county && `${inc.county} County`].filter(Boolean).join(', '))}</span>` : ''}
      <span>Started ${esc(at(start))} · <b data-since="${start}">${esc(A.duration(Date.now() - start))}</b> ago</span></div>
    <div class="ihrow">
      <div><small>Operational Period</small>${p ? `<b>Operational Period ${p.n}</b> <span class="faint">${esc(hm(p.start))} to ${esc(hm(p.end))} ${esc(zoneAbbr(p.end))}</span>` : `<span class="faint">Not set yet.</span> <a href="${esc(withInc('ops.html'))}">Set it on the Incident Log</a>`}</div>
      <div class="ihic"><small>Incident Commander</small>${ic ? `<b>${esc(ic.names)}</b> <span class="faint">${ic.src === 'org' ? 'from the org chart' : 'typed, not verified'}</span>${ic.src === 'typed' ? ' <button class="linkb" id="icEdit">change</button>' : ''}` : ''}
        <span class="icset${ic ? ' hidden' : ''}"><input id="icName" placeholder="Name the Incident Commander" value="${esc(inc.ic || '')}" autocomplete="off"><button class="small" id="icSave">Save</button></span></div>
      <div class="ihlinks"><a class="btnlink" href="${esc(withInc('ops.html'))}">Edit in the Incident Log</a></div>
    </div>`;
}
function checklistHTML(a) {
  const done = (a.checklist || []).filter(c => c.done).length;
  return `<details class="acck"${done < (a.checklist || []).length ? ' open' : ''}><summary>Checklist <span class="faint">${done} of ${(a.checklist || []).length} done</span></summary>
    <ul>${(a.checklist || []).map(c => `<li><label class="chk"><input type="checkbox" data-ck="${a.id}|${c.id}"${c.done ? ' checked' : ''}> <span>${esc(c.text)}</span></label>${c.done ? `<small>${esc(at(c.at))}${c.by ? ` · ${esc(c.by)} (typed)` : ''}</small>` : ''}</li>`).join('')}</ul>
    <div class="acadd"><input placeholder="Add an item" data-addck="${a.id}" aria-label="Add a checklist item"><button class="small" data-addckb="${a.id}">Add</button></div></details>`;
}
function notifiedHTML(a) {
  const n = a.notified || [];
  return `<div class="acnot"><small>Notified</small>${n.length ? `<ul>${n.map(x => `<li>${esc(at(x.at))} · ${x.kind === 'callout' ? 'Readiness callout opened' : `In-app message to ${esc(x.to)}`}</li>`).join('')}</ul>` : '<p class="faint">No one yet.</p>'}
    <div class="btns"><button class="small" data-notify="${a.id}">Send an in-app notice</button><a class="btnlink" data-callout="${a.id}" href="${esc(A.calloutHref(a, cur()))}">Readiness callout →</a></div></div>`;
}
function activeHTML(a) {
  const lv = a.kind === 'eoc' ? LEVELS[a.level] : null;
  return `<div class="acrun"${lv ? ` style="--c:${lv.color}"` : ''}>
    <div class="acclock"><span class="dot"></span><b data-clock="${a.id}">${esc(A.elapsed(a))}</b><span class="faint">active since ${esc(at(a.activatedAt))}</span></div>
    ${lv ? `<div class="aclevel"><b>${esc(levelText(a.level))}</b><span class="acchg"><select data-lvsel="${a.id}" aria-label="New EOC level">${A.ACT_LEVELS.slice().reverse().map(k => `<option value="${k}"${k === a.level ? ' selected' : ''}>${esc(levelText(k))}</option>`).join('')}</select><button class="small" data-lv="${a.id}">Change level</button></span></div>` : ''}
    <dl class="acdl"><dt>By</dt><dd>${esc(a.activatedBy)} <span class="faint">(typed, not verified)</span></dd>${a.location ? `<dt>Where</dt><dd>${esc(a.location)}</dd>` : ''}${a.authority ? `<dt>Authorized by</dt><dd>${esc(a.authority)}</dd>` : ''}${a.reason ? `<dt>Reason</dt><dd>${esc(a.reason)}</dd>` : ''}</dl>
    ${checklistHTML(a)}${notifiedHTML(a)}
    <div class="actools">${toolsFor(a)}</div>
    <div class="acend"><button class="small acoff" data-off="${a.id}">${a.kind === 'policy' ? 'Stand down the Policy Group' : `Deactivate the ${esc(A.KINDS[a.kind].noun)}`}</button></div></div>`;
}
function cardHTML(kind, inner = '') {
  const a = A.activeOf(S.inc, kind), K = A.KINDS[kind];
  const icon = { eoc: '🏛', policy: '⚖', jic: '📣', mac: '🤝' }[kind];
  const pill = a ? `<span class="acpill on">${kind === 'eoc' ? esc(levelText(a.level).replace(':', '')) : kind === 'policy' ? 'Convened' : 'Active'}</span>` : '<span class="acpill">Not active</span>';
  return `<div class="accard k-${kind}${a ? ' on' : ''}${kind === 'policy' ? ' sub' : ''}">
    <div class="achead"><span class="aci">${icon}</span><h3>${esc(kind === 'policy' ? 'Policy Group' : K.label)}</h3>${pill}</div>
    <p class="acmeans">${esc(K.means)}</p>
    ${a ? activeHTML(a) : `<button class="${kind === 'policy' ? 'acgo sm' : 'acgo'}" data-act="${kind}"${cur()?.status === 'closed' ? ' disabled' : ''}>${esc(K.verb)}</button>`}
    ${inner}</div>`;
}
function renderActs() {
  if (!S.inc) return;
  $('#acts').innerHTML = cardHTML('eoc', cardHTML('policy')) + cardHTML('jic') + cardHTML('mac');
}
function renderHist() {
  const h = A.history(S.inc);
  $('#hist').innerHTML = h.length ? `<div class="clscroll"><table class="cltab ichist"><thead><tr><th>Activation</th><th>Activated</th><th>Ended</th><th>Duration</th><th class="hide-s">By (typed)</th></tr></thead><tbody>
    ${h.map(a => `<tr><td>${a.exercise ? EX : ''}<b>${esc(A.shortOf(a))}</b>${a.kind === 'eoc' && a.levelChanges?.length ? ` <span class="faint">${a.levelChanges.length} level change${a.levelChanges.length === 1 ? '' : 's'}</span>` : ''}</td><td>${esc(at(a.activatedAt))}</td><td>${a.deactivatedAt ? esc(at(a.deactivatedAt)) : '<b class="okl">Active</b>'}</td><td data-hclock="${a.deactivatedAt ? '' : a.id}">${esc(A.elapsed(a))}</td><td class="hide-s">${esc(a.activatedBy)}${a.deactivatedBy ? ` / ${esc(a.deactivatedBy)}` : ''}</td></tr>`).join('')}</tbody></table></div>`
    : '<p class="hint">Nothing activated for this incident yet.</p>';
}
// The ESF pages that work each lifeline (FEMA Community Lifelines Toolkit 2.1 crosswalk, simplified).
const LL_ESF = {
  safety: [['Firefighting', 'firefighting.html', 4], ['Search & Rescue', 'sar.html', 9], ['Public Safety', 'safety.html', 13]],
  food: [['Evacuation & Shelter', 'evacuation.html', 6], ['Agriculture & Animals', 'ag.html', 11], ['Business', 'business.html', 14]],
  health: [['Public Health & Medical', 'health.html', 8]],
  energy: [['Energy', 'energy.html', 12]],
  comms: [['Communications', 'comms.html', 2]],
  transport: [['Road Closures', 'roads.html', 1], ['Transportation', 'transport.html', 1]],
  hazmat: [['Oil & Hazmat', 'hazmat.html', 10], ['Hazmat Plume', 'plume.html', 10]],
  water: [['Public Works', 'publicworks.html', 3]],
};
function renderLifelines() {
  const inc = cur(); if (!inc) return;
  const now = lifelinesNow(store.list('lifelines', r => r.incidentId === inc.id));
  const q = `?incident=${encodeURIComponent(inc.id)}`;
  $('#llSet').href = `sitrep.html${q}`;
  $('#ll').innerHTML = Object.entries(LIFELINES).map(([k, L]) => {
    const r = now[k], st = LL_STATUS[r?.status] || LL_STATUS.unknown;
    const when = r ? `${md(new Date(r.at))} ${hm(new Date(r.at))}` : '';
    return `<div class="llcard" style="--c:${st.color}"><div class="llhead"><span class="llic" aria-hidden="true">${L.icon}</span><b>${esc(L.label)}</b></div>
      <div class="llst"><i></i>${esc(st.label)}${when ? ` <small>${esc(when)}</small>` : ''}</div>
      ${r?.note ? `<div class="llnote">${esc(r.note)}</div>` : ''}
      <div class="llesf">${(LL_ESF[k] || []).map(([t, h, n]) => `<a href="${h}${q}" title="ESF ${n}">${esc(t)}</a>`).join('')}</div></div>`;
  }).join('');
}
function render() {
  renderPick(); renderHead();
  if (!S.inc) return;
  $('#ics').innerHTML = ICS.map(tile).join('');
  $('#rec').innerHTML = REC.map(tile).join('');
  renderLifelines(); renderActs(); renderHist();
}
function tick() {
  const now = Date.now();
  document.querySelectorAll('[data-clock]').forEach(el => { const a = store.get('activations', el.dataset.clock); if (a) el.textContent = A.elapsed(a, now); });
  document.querySelectorAll('[data-hclock]').forEach(el => { const a = el.dataset.hclock && store.get('activations', el.dataset.hclock); if (a) el.textContent = A.elapsed(a, now); });
  document.querySelectorAll('[data-since]').forEach(el => { el.textContent = A.duration(now - +el.dataset.since); });
}
setInterval(tick, 30000);
store.on('lifelines', () => { if (S.inc) renderLifelines(); });

// ── the modal: activate, notify, deactivate ──────────────────────────────
function notifyOptions(kind) {
  const inc = cur(), per = msgPeriod(inc.id)?.id || null;
  const seen = new Set(), out = [];
  for (const g of groupsFor(inc.id, per)) if (!seen.has(g.label)) { seen.add(g.label); out.push(g.label); }
  for (const s of ['EOC Director', 'Emergency Management Director', 'Public Information Officer', 'Liaison Officer', 'Operations Section Chief', 'Planning Section Chief']) if (!seen.has(s)) { seen.add(s); out.push(s); }
  const want = A.SUGGEST_TO[kind] || [];
  return `<fieldset class="amto"><legend>Notify in the app</legend><div class="amchecks">${out.map(o => `<label class="chk"><input type="checkbox" data-to value="${esc(o)}"${want.includes(o) ? ' checked' : ''}> ${esc(o)}</label>`).join('')}</div>
    <label>Others <small>names, separated by commas</small><input id="amOthers" autocomplete="off" placeholder="e.g. Dana Cho, Lee Park"></label>
    <p class="hint">Seats and groups reach whoever holds them on the org chart this Operational Period. In-app messages only: no texts or calls are sent.</p></fieldset>`;
}
function openModal(html, focus) {
  const m = $('#actModal'); m.querySelector('.modal-card').innerHTML = html; m.classList.remove('hidden');
  setTimeout(() => (focus ? m.querySelector(focus) : m.querySelector('input, select, button'))?.focus(), 30);
}
function closeModal() { $('#actModal').classList.add('hidden'); S.modal = null; }
function openActivate(kind) {
  const inc = cur(); if (!inc) return;
  S.modal = { mode: 'act', kind };
  const K = A.KINDS[kind], lastLoc = (store.settings().actLoc || {})[kind] || '';
  openModal(`<h3 id="amT">${esc(K.verb)}</h3><p class="hint amsub">${inc.exercise ? `${EX} Exercise: ` : ''}${esc(inc.name)}. ${esc(K.means)}</p>
    ${kind === 'eoc' ? `<label>Level<select id="amLevel">${A.ACT_LEVELS.slice().reverse().map(k => `<option value="${k}"${k === 'escalated' ? ' selected' : ''}>${esc(levelText(k))}</option>`).join('')}</select></label><p class="hint" id="amMeans">${esc(meansOf('escalated'))}</p>` : ''}
    <label>Where <input id="amLoc" value="${esc(lastLoc)}" placeholder="${kind === 'eoc' ? 'County EOC, 100 N Washington' : kind === 'jic' ? 'EOC media room, or virtual' : kind === 'policy' ? 'Commissioners Court room' : 'Meeting place, or virtual'}" autocomplete="off"></label>
    <label>Reason <input id="amReason" placeholder="Why now, in a line" autocomplete="off"></label>
    <div class="row two"><label>Authorized by <input id="amAuth" placeholder="${kind === 'policy' ? 'County Judge' : 'EOC Director, County Judge'}" autocomplete="off"></label>
    <label>Your name <input id="amBy" list="dirNames" value="${esc(me() || currentUser())}" autocomplete="off"></label></div>
    ${notifyOptions(kind)}
    <label>Message <small>optional; a standard notice is sent if blank</small><textarea id="amText" rows="2"></textarea></label>
    <p class="hint">${esc(A.TYPED_NOTE)}</p>
    <div class="row btns"><button class="primary" id="amGo">${esc(K.verb)}</button><button id="amCancel">Cancel</button></div>`, '#amLoc');
}
function recipientsFromModal() {
  const m = $('#actModal');
  return [...m.querySelectorAll('[data-to]:checked')].map(x => x.value).concat(($('#amOthers')?.value || '').split(',').map(s => s.trim()).filter(Boolean));
}
function doActivate() {
  const { kind } = S.modal, inc = cur(), by = $('#amBy').value.trim();
  let rec;
  try {
    rec = A.activate({ incidentId: inc.id, kind, level: $('#amLevel')?.value, location: $('#amLoc').value, reason: $('#amReason').value, authority: $('#amAuth').value, by });
  } catch (e) { toast(esc(e.message), true); return; }
  if (by && by !== currentUser()) { setCurrentUser(by); $('#me').value = by; }
  if (rec.location) store.saveSettings({ actLoc: { ...(store.settings().actLoc || {}), [kind]: rec.location } });
  const to = recipientsFromModal();
  let sent = null, err = '';
  if (to.length) { try { sent = A.notify(rec.id, { to, from: by, text: $('#amText').value.trim() }); } catch (e) { err = e.message; } }
  render();
  showResult(rec, sent, err, to);
}
function showResult(rec, sent, err, to) {
  const K = A.KINDS[rec.kind];
  S.modal = { mode: 'done', id: rec.id };
  openModal(`<h3 id="amT">✓ ${esc(rec.kind === 'eoc' ? `EOC activated at ${levelText(rec.level)}` : rec.kind === 'policy' ? 'Policy Group convened' : `${K.noun} activated`)}</h3>
    <p>Logged as a key decision on the incident log${rec.kind === 'eoc' ? `, and the ${rec.exercise ? 'exercise ' : ''}EOC status is set` : ''}. The clock has started.</p>
    ${sent ? `<p><b>In-app message sent</b> to ${esc(to.join(', '))}${sent.reached.length ? ` (reaches ${sent.reached.length} ${sent.reached.length === 1 ? 'person' : 'people'} seated now)` : ' (no one is seated in those positions yet; it waits for whoever takes the seat)'}.</p><p class="hint">${esc(A.NOTIFY_NOTE)}</p>`
    : err ? `<p class="amerr">Not sent: ${esc(err)}</p>` : '<p class="hint">No one was notified. You can send a notice from the card.</p>'}
    <div class="row btns"><a class="btnlink amcall" data-callout="${rec.id}" href="${esc(A.calloutHref(rec, cur()))}">Open a Readiness callout →</a><button class="primary" id="amDone">Done</button></div>`, '#amDone');
}
function openNotify(id) {
  const a = store.get('activations', id); if (!a) return;
  S.modal = { mode: 'notify', id };
  openModal(`<h3 id="amT">Notice: ${esc(A.KINDS[a.kind].noun)}</h3>${notifyOptions(a.kind)}
    <label>Message<textarea id="amText" rows="3">${esc(A.noticeText(a, cur()))}</textarea></label>
    <label>Your name <input id="amBy" list="dirNames" value="${esc(me() || currentUser())}" autocomplete="off"></label>
    <div class="row btns"><button class="primary" id="amSend">Send in the app</button><button id="amCancel">Cancel</button></div>`);
}
function doNotify() {
  const by = $('#amBy').value.trim(), to = recipientsFromModal();
  try {
    const r = A.notify(S.modal.id, { to, from: by, text: $('#amText').value.trim() });
    if (by && by !== currentUser()) setCurrentUser(by);
    closeModal(); render();
    toast(`${esc(A.NOTIFY_NOTE)}${r.reached.length ? ` Reaches ${r.reached.length} seated now.` : ''}`);
  } catch (e) { toast(esc(e.message), true); }
}
function openOff(id) {
  const a = store.get('activations', id); if (!a) return;
  S.modal = { mode: 'off', id };
  const pg = a.kind === 'eoc' && A.activeOf(a.incidentId, 'policy');
  openModal(`<h3 id="amT">${a.kind === 'policy' ? 'Stand down the Policy Group?' : `Deactivate the ${esc(A.KINDS[a.kind].noun)}?`}</h3>
    <p>Active for <b>${esc(A.elapsed(a))}</b>, since ${esc(at(a.activatedAt))}. The time is logged as a key decision.</p>
    ${a.kind === 'eoc' ? `<p class="hint">The ${a.exercise ? 'exercise ' : ''}EOC status goes back to Level IV Normal Conditions unless another incident still has the EOC open.${pg ? ' The Policy Group stays convened until you stand it down.' : ''}</p>` : ''}
    <label>Note <input id="amNote" placeholder="e.g. Recovery handed to the county; final situation report issued" autocomplete="off"></label>
    <label>Your name <input id="amBy" list="dirNames" value="${esc(me() || currentUser())}" autocomplete="off"></label>
    <div class="row btns"><button class="primary acoffgo" id="amOff">${a.kind === 'policy' ? 'Stand down' : 'Deactivate'}</button><button id="amCancel">Cancel</button></div>`, '#amNote');
}
function doOff() {
  const by = $('#amBy').value.trim();
  try {
    const r = A.deactivate(S.modal.id, { by, note: $('#amNote').value });
    if (by && by !== currentUser()) setCurrentUser(by);
    closeModal(); render();
    toast(`${esc(A.KINDS[r.kind].noun)} ${r.kind === 'policy' ? 'stood down' : 'deactivated'} after ${esc(A.elapsed(r))}. Logged.`);
  } catch (e) { toast(esc(e.message), true); }
}

// ── events ──────────────────────────────────────────────────────────────
$('#actModal').addEventListener('click', (e) => {
  if (e.target.id === 'actModal' || e.target.id === 'amCancel' || e.target.id === 'amDone') return closeModal();
  if (e.target.id === 'amGo') return doActivate();
  if (e.target.id === 'amSend') return doNotify();
  if (e.target.id === 'amOff') return doOff();
  const c = e.target.closest('[data-callout]'); if (c) { A.recordCallout(c.dataset.callout, c.getAttribute('href')); }
});
$('#actModal').addEventListener('change', (e) => { if (e.target.id === 'amLevel') $('#amMeans').textContent = meansOf(e.target.value); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#actModal').classList.contains('hidden')) closeModal(); });
$('#acts').addEventListener('click', (e) => {
  const t = e.target.closest('[data-act], [data-lv], [data-notify], [data-off], [data-addckb], [data-callout]'); if (!t) return;
  if (t.dataset.act) return openActivate(t.dataset.act);
  if (t.dataset.notify) return openNotify(t.dataset.notify);
  if (t.dataset.off) return openOff(t.dataset.off);
  if (t.dataset.callout) { A.recordCallout(t.dataset.callout, t.getAttribute('href')); return; }
  if (t.dataset.lv) {
    if (!me()) { $('#me').focus(); return toast('Type your name in "You are" first, so the change says who made it.', true); }
    try { A.setLevel(t.dataset.lv, $(`[data-lvsel="${t.dataset.lv}"]`).value, me()); setCurrentUser(me()); render(); toast('EOC level changed. Logged.'); } catch (err) { toast(esc(err.message), true); }
    return;
  }
  if (t.dataset.addckb) {
    const inp = $(`[data-addck="${t.dataset.addckb}"]`);
    try { A.addCheckItem(t.dataset.addckb, inp.value); render(); } catch (err) { toast(esc(err.message), true); }
  }
});
$('#acts').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.dataset.addck) { e.preventDefault(); $(`[data-addckb="${e.target.dataset.addck}"]`).click(); } });
$('#acts').addEventListener('change', (e) => {
  const ck = e.target.dataset.ck; if (!ck) return;
  if (!me()) { e.target.checked = !e.target.checked; $('#me').focus(); return toast('Type your name in "You are" first, so the checklist says who did it.', true); }
  const [id, item] = ck.split('|');
  A.checkItem(id, item, e.target.checked, me()); setCurrentUser(me()); renderActs();
});
$('#head').addEventListener('click', (e) => {
  if (e.target.id === 'icEdit') { $('.icset').classList.remove('hidden'); $('#icName').focus(); }
  if (e.target.id === 'icSave') {
    const v = $('#icName').value.trim(), inc = cur(); if (!inc) return;
    store.put('incidents', { id: inc.id, ic: v, icTyped: !!v });
    if (v !== (inc.ic || '')) store.put('log', { incidentId: inc.id, kind: 'update', text: `${inc.exercise ? 'EXERCISE: ' : ''}Incident Commander ${v ? `named: ${v} (typed)` : 'name cleared'}.`, at: new Date().toISOString(), from: me(), fromPosition: '', auto: true, esf: 5, exercise: !!inc.exercise });
    render();
  }
});
$('#inc').addEventListener('change', (e) => {
  S.inc = e.target.value || null;
  if (S.inc) store.saveSettings({ lastIncident: S.inc });
  const u = new URL(location.href); if (S.inc) u.searchParams.set('incident', S.inc); history.replaceState(null, '', u);
  render();
});
$('#me').addEventListener('change', () => setCurrentUser(me()));
$('#csv').addEventListener('click', () => {
  const inc = cur(); if (!inc) return;
  const u = URL.createObjectURL(new Blob([A.activationCsv(A.history(inc.id))], { type: 'text/csv' }));
  const l = document.createElement('a'); l.href = u; l.download = `${(inc.name || 'incident').replace(/[^\w-]+/g, '_')}_activations${inc.exercise ? '_EXERCISE' : ''}.csv`; l.click(); setTimeout(() => URL.revokeObjectURL(u), 2000);
});
// Changes from another tab, or from the header: redraw unless someone is typing on the page.
const redraw = () => { const f = document.activeElement; if (f && f.closest?.('#acts, #head, #actModal') && f.matches('input, textarea, select')) return; render(); };
for (const c of ['activations', 'incidents', 'org', 'periods']) store.on(c, redraw);

render();
if (S.inc) { store.saveSettings({ lastIncident: S.inc }); const u = new URL(location.href); u.searchParams.set('incident', S.inc); history.replaceState(null, '', u); }
