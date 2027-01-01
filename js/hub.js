// Toolkit home. A short briefing for the person signed in on this device:
// today's line for the next 24 hours from what the app saved, four status
// tiles, open incidents, recommended tasks for the hazards and incidents,
// four Start here buttons for the chosen role, what is waiting on you, and
// pinned tools with every other tool one tap away (All tools, or tools.html).
// The rules live in js/homelib.js; the tool list in js/toolindex.js.
//
// The EOC view by position (Policy Group, Command Staff, Sections with their
// ESFs) is index.html?view=eoc, reached from the Incident page as
// index.html?view=eoc&incident=ID. ?new=1 (and &exercise=1) opens New incident.
import * as store from './store.js';
import { esc } from './store.js';
import { mountShell } from './shell.js';
import { ESFS, workflowFor, esfLabel } from './esf.js';
import { LEVELS, current as eocNow, exerciseStatus, levelText, saPeriod } from './eocstatus.js';
import { hm, zoneAbbr } from './when.js';
import { createIncident, summary as actSummary, duration } from './activation.js';
import { INCIDENT_TYPES } from './fieldlib.js';
import { currentUser, setCurrentUser, unreadCount } from './messaging.js';
import { OPEN as TASK_OPEN, isMine, isOverdue, unreadTaskNotes } from './tasks.js';
import { TOOLS as MODULES, tool } from './toolindex.js';
import * as H from './homelib.js';
import * as TU from './toolsui.js';
import { latestByDept, countyTotals, localDay } from './wfreadylib.js';
import { parAssignments, parState, parMinutes } from './staginglib.js';
import { parOverdue as sarParOverdue } from './sarlib.js';
import { reviewState } from './risklib.js';
import { banState } from './firelib.js';
import { currentPeriodOf } from './periods.js';
import { hasStoredSession } from './cloud.js';
import { state as authState, onChange as onAuth, accountInfo } from './authgate.js';
import { usable, ROLE_LABEL } from './accountlib.js';
import * as BB from './burnban.js';
import { checkHazards, checkFireDanger } from './homecheck.js';
import { listUses as sdUses } from './shareddevice.js';

mountShell({ module: 'home', header: document.querySelector('.hubhead'), brandSel: '.hbrand' });
const $ = (s) => document.querySelector(s);

const EOC_HINT = 'The EOC organized by position: pick your position or ESF and its job aid and tools follow. ESFs sit under the section that directs them.';

// ── the EOC view by position (?view=eoc) ─────────────────────────────────
/** One incident row: name to the Incident log, counts, and the next step in its ESF workflow. */
function incidentRow(i) {
  const rs = store.list('reports', r => r.incidentId === i.id);
  const needs = rs.filter(r => r.needsResponse && !r.resolved && r.status !== 'false' && r.status !== 'duplicate').length;
  const asg = store.list('assignments', a => a.incidentId === i.id && !['complete', 'cancelled'].includes(a.status)).length;
  const w = i.status !== 'closed' ? workflowFor(i) : null, n = w?.next;
  return `<div class="inc ${i.status === 'closed' ? 'closed' : ''}">
    <div class="in">${i.exercise ? '<span class="ex">EX</span>' : ''}<a href="incident.html?incident=${encodeURIComponent(i.id)}">${esc(i.name)}</a>${i.status !== 'closed' ? `<span class="iph ${i.phase === 'recovery' ? 'rec' : ''}">${i.phase === 'recovery' ? 'Recovery' : 'Response'}</span>` : ''}</div>
    <div class="im">${esc(i.type || 'Other')}${rs.length ? ` · ${rs.length} report${rs.length === 1 ? '' : 's'}` : ''}${needs ? ` · <span class="needs">${needs} need a response</span>` : ''}${asg ? ` · ${asg} active assignment${asg === 1 ? '' : 's'}` : ''}${i.status === 'closed' ? ' · closed' : ''}</div>
    ${w ? `<div class="im">${n ? `Next: <a href="${n.href}">${esc(n.title)} →</a>` : 'First steps done'} <span class="faint">(${w.steps.filter(x => x.done).length} of ${w.steps.length})</span></div>` : ''}</div>`;
}
/** The Incidents card: open incidents, response and recovery, exercises included (marked EX). */
function incidentsCard() {
  const all = store.list('incidents').sort((a, b) => (a.status === 'closed') - (b.status === 'closed') || b.updatedAt.localeCompare(a.updatedAt));
  const list = all.filter(i => i.status !== 'closed'), closed = all.length - list.length;
  return `<div class="mcard inccard"><div class="ichead"><span class="mi">🗂</span><h3>Incidents</h3><button class="btnlink" data-newinc>+ New incident</button></div>
    <div class="incs">${list.slice(0, 6).map(incidentRow).join('') || `<p class="muted">No open incidents. Create one and pick its type: the first steps follow from it.</p>`}</div>
    ${list.length > 6 ? `<p class="hint">${list.length - 6} more in the Incident log.</p>` : ''}${closed ? `<p class="hint">${closed} closed in the Incident log.</p>` : ''}
    <div class="mfoot"><a class="go" href="ops.html">Incident log →</a></div></div>`;
}
/** Situational awareness card: the EOC status, the period, and what was above normal at the last look. */
function saCard(m, esf = null) {
  const st = eocNow(), ex = exerciseStatus(), L = LEVELS[st.level], sa = store.settings().saLast, p = saPeriod(), now = Date.now();
  const fresh = sa && sa.start <= now && sa.end > now, CL = ['#3a4a5e', '#2ee6a6', '#ffd166', '#ff9f1c', '#ff3b5c'];
  const href = esf ? `sa.html?esf=${esf}` : m.href;
  const list = !esf && fresh ? (sa.items.length ? `<ul class="hzcard">${sa.items.slice(0, 8).map(x => `<li style="--c:${CL[x.level]}"><b>${x.ex ? 'EX ' : ''}${esc(x.icon)} ${esc(x.title)}</b>${x.term && !x.title.toLowerCase().includes(x.term.toLowerCase()) ? ` <span>${esc(x.term)}</span>` : ''}${x.detail && x.detail !== x.term ? `<br><small>${esc(x.detail)}</small>` : ''}</li>`).join('')}</ul>${sa.items.length > 8 ? `<p class="hint">${sa.items.length - 8} more on the map.</p>` : ''}` : '<p>Nothing above normal this Operational Period.</p>') : `<p>${esc(esf ? `Only what bears on ${esfLabel(esf)}: its hazards and its records, on its own map.` : m.text)}</p>`;
  return `<a class="mcard sacard${esf ? '' : ' wide'}" href="${href}" style="--c:${L.color}"><div class="mi">${m.icon}</div><h3>${esc(esf ? `ESF ${esf} dashboard` : m.title)}</h3>
    <div class="saeoc"><i></i><b>${esc(levelText(st.level))}</b>${ex ? ` <span class="saex">EXERCISE: ${esc(levelText(ex.level))}</span>` : ''}</div>
    <p class="hint">Operational Period to ${esc(hm(p.end))} ${esc(zoneAbbr(p.end))}${sa?.area ? ` · ${esc(sa.area)}` : ''}</p>${list}
    <div class="mfoot"><span class="go">Open the map →</span></div></a>`;
}
/** Hazard awareness card: the levels from the last time the Hazard Awareness page looked. */
function hazardsCard(m) {
  const h = store.settings().hzLast, CL = ['#3a4a5e', '#2ee6a6', '#ffd166', '#ff9f1c', '#ff3b5c'];
  const up = (h?.items || []).filter(x => x.level > 0).sort((a, b) => b.level - a.level);
  const mins = h ? Math.round((Date.now() - Date.parse(h.at)) / 60000) : 0;
  const body = !h ? `<p>${m.text}</p>` : `<p class="hzcard-area">${esc(h.area)}, checked ${mins < 1 ? 'just now' : mins < 90 ? `${mins} min ago` : `${Math.round(mins / 60)} h ago`}${mins > 30 ? '. Open it to refresh' : ''}:</p>
    ${up.length ? `<ul class="hzcard">${up.slice(0, 4).map(x => `<li style="--c:${CL[x.level]}"><b>${esc(x.label)}</b>${x.term ? ` <span>${esc(x.term)}</span>` : ''}<br><small>${esc(x.summary)}</small></li>`).join('')}</ul>` : '<p>Nothing above normal.</p>'}`;
  return `<a class="mcard" href="${m.href}"><div class="mi">${m.icon}</div><h3>${m.title}</h3>${body}<div class="mfoot"><span class="go">Open →</span></div></a>`;
}
function cardHTML(m) {
  if (m.id === 'incidents') return incidentsCard();
  if (m.id === 'hazards') return hazardsCard(m);
  if (m.id === 'sa') return saCard(m, m.esfView || null);
  const inner = `<div class="mi">${m.icon}</div><h3>${m.title}</h3><p>${m.text}</p>
    <div class="mfoot">${m.note ? `<span class="tag">${m.note}</span>` : ''}${!m.href || m.planned ? '<span class="tag plan">Planned</span>' : ''}${m.href ? `<span class="go">${m.planned ? 'See the plan' : 'Open'} →</span>` : ''}</div>`;
  return m.href ? `<a class="mcard" href="${m.href}">${inner}</a>` : `<div class="mcard planned" aria-disabled="true">${inner}</div>`;
}
/** The Respond & Recover sidebar follows the EOC organization: Policy Group, Command Staff, then the Sections,
 *  each with its ESFs under it. tools: module ids shown for that position. ESF 15 sits under Operations and
 *  works for the Public Information Officer. */
const ORG = [
  { g: 'Policy Group', items: [
    { k: 'pg', icon: '🏛', t: 'Policy Group', d: 'Elected and appointed officials: declarations, priorities, policy decisions, approving public messages and spending.', tools: ['policy', 'jic'] }] },
  { g: 'Command Staff', items: [
    { k: 'dir', icon: '⭐', t: 'EOC Director', d: 'Runs the EOC: sets objectives, the schedule and staffing, approves the plan and briefs the Policy Group.', tools: ['control', 'planningp', 'sitrep', 'policy', 'forms', 'daily', 'aar'] },
    { k: 'pio', icon: '📢', t: 'Public Information', d: 'One voice to the public and the media: warnings, updates and rumor control. ESF 15 supports this position.', tools: ['jic', 'affairs', 'warn', 'evac', 'intake'] },
    { k: 'safety', icon: '🦺', t: 'Safety', d: 'Watches for hazards to EOC and field staff and can stop unsafe work.', tools: ['field', 'plume'] },
    { k: 'liaison', icon: '🤝', t: 'Liaison', d: 'Point of contact for agency representatives, partners, volunteer groups and mutual aid.', tools: ['staging', 'requests', 'volunteers', 'partner'] }] },
  { g: 'Sections', items: [
    { k: 'ops', icon: '🚒', t: 'Operations', d: 'Directs the ESFs that do the work: field resources, assignments, protective actions.', tools: ['assign', 'field', 'staging', 'publicworks', 'fire', 'health', 'sar', 'hazmat', 'ag', 'energy', 'safety'], esfs: [1, 3, 4, 6, 8, 9, 10, 11, 12, 13, 15] },
    { k: 'plan', icon: '🅿', t: 'Planning', d: 'Situation and resource status, the planning cycle, the Incident Action Plan and documentation.', tools: ['planningp', 'sitrep', 'boards', 'forms', 'field', 'pda', 'structures', 'intake', 'business', 'aar', 'plans'], esfs: [5, 14] },
    { k: 'log', icon: '📦', t: 'Logistics', d: 'Orders, staff, supplies, facilities and communications for the response.', tools: ['requests', 'staging', 'inventory', 'equipment', 'readiness', 'comms'], esfs: [2, 7] },
    { k: 'fin', icon: '💲', t: 'Finance & Admin', d: 'Time, costs, procurement and claims: the records that drive reimbursement.', tools: ['costs'], esfs: [] }] },
];
const POS = Object.fromEntries(ORG.flatMap(g => g.items).map(x => [x.k, x]));
let rrSel = 'esf:1', esfOpen = true;
try {
  const old = localStorage.getItem('emt:esf');
  rrSel = localStorage.getItem('emt:rrSel') || (old ? `esf:${old}` : 'esf:1');
  esfOpen = localStorage.getItem('emt:esfOpen') !== '0';
} catch { /* storage unavailable */ }
const toolsFor = (n) => MODULES.filter(m => m.id !== 'incidents' && m.esf?.includes(n)).sort((a, b) => (!a.href || !!a.planned) - (!b.href || !!b.planned));
const byIds = (ids) => ids.map(id => MODULES.find(m => m.id === id)).filter(Boolean);
const SA = () => MODULES.find(m => m.id === 'sa'), INC = () => MODULES.find(m => m.id === 'incidents'), TASKS = () => MODULES.find(m => m.id === 'tasks'), HAZ = () => MODULES.find(m => m.id === 'hazards');
function navBtn(sel, cls, inner) { return `<button role="option" data-sel="${sel}" class="${cls}${rrSel === sel ? ' on' : ''}" aria-selected="${rrSel === sel}">${inner}</button>`; }
/** Respond & Recover: a collapsible sidebar (Policy Group, Command Staff, Sections with their ESFs); the picked position's Job Aid, the Incidents card, then its tools. */
function esfView() {
  const nav = ORG.map(g => `<div class="esfgh">${g.g}</div>${g.items.map(x => navBtn(x.k, 'pos', `<span class="en">${x.icon}</span><span class="et">${esc(x.t)}</span>`)
    + (x.esfs || []).map(n => { const e = ESFS.find(y => y.n === n), k = toolsFor(n).filter(m => m.href && !m.planned).length;
      return navBtn(`esf:${n}`, `sub${k ? '' : ' empty'}`, `<span class="en">${n}</span><span class="et">${esc(e.short)}</span>${k ? `<span class="ek">${k}</span>` : ''}`); }).join('')).join('')}`).join('');
  const side = `<aside class="esfside" aria-label="EOC positions and Emergency Support Functions">
    <button class="esftog" aria-expanded="${esfOpen}" aria-controls="esfNav" title="${esfOpen ? 'Hide the list' : 'Show the list'}"><span class="car" aria-hidden="true">${esfOpen ? '‹' : '›'}</span><span class="esflbl">Select Position</span></button>
    <nav class="esfnav" id="esfNav" role="listbox" aria-label="EOC position or ESF"${esfOpen ? '' : ' hidden'}>${nav}</nav></aside>`;
  let head, ms, note = '';
  if (rrSel.startsWith('esf:')) {
    const pick = ESFS.find(e => `esf:${e.n}` === rrSel) || ESFS[0], sec = ORG[2].items.find(x => x.esfs.includes(pick.n));
    head = `<h3 class="esfh"><span>${pick.icon}</span>${esc(esfLabel(pick.n))}${sec ? `<small>${esc(sec.t)} Section</small>` : ''}</h3>`;
    ms = [{ id: 'jobaid', icon: '📘', title: 'Job Aid', href: `jobaid.html?esf=${pick.n}`, text: `What ${esfLabel(pick.n)} does, when to activate it, the first actions, who to coordinate with, records to keep and when to stand down. Add your own leads and contacts; print it for the binder.` }, { ...SA(), esfView: pick.n }, INC(), TASKS(), HAZ(), ...toolsFor(pick.n)];
    if (ms.length === 5) note = '<p class="hint">No other tools for this ESF yet. Its work is tracked on the Incident log and in the EOC organization.</p>';
  } else {
    const x = POS[rrSel] || POS.pg, grp = ORG.find(g => g.items.includes(x)).g;
    head = `<h3 class="esfh"><span>${x.icon}</span>${esc(x.t)}<small>${esc(grp === 'Sections' ? 'Section' : grp)}</small></h3><p class="posd">${esc(x.d)}</p>`;
    ms = [{ id: 'jobaid', icon: '📘', title: 'Job Aid', href: null, text: `The ${x.t} job aid: first actions, the Operational Period cycle, who to coordinate with, records and stand-down. Coming after the ESF job aids.` }, SA(), INC(), TASKS(), HAZ(), ...byIds(x.tools)];
    if (x.esfs?.length) note = `<div class="secesfs"><span class="hint">ESFs in this section</span>${x.esfs.map(n => `<button class="small ghost" data-sel="esf:${n}">${n} ${esc(ESFS.find(e => e.n === n).short)}</button>`).join('')}</div>`;
  }
  const body = `${head}${note.startsWith('<div') ? note : ''}<div class="cards">${ms.map(m => cardHTML(m)).join('')}</div>${note.startsWith('<p') ? note : ''}`;
  return `<div class="esfwrap${esfOpen ? '' : ' collapsed'}">${side}<div class="esfbody">${body}</div></div>`;
}

// ── the home ─────────────────────────────────────────────────────────────
const LS = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* storage unavailable */ } } };
const deviceToday = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const openIncidents = () => store.list('incidents', i => i.status !== 'closed').sort((a, b) => (!!a.exercise - !!b.exercise) || (b.updatedAt || '').localeCompare(a.updatedAt || ''));
const startOf = (i) => Date.parse(i.startedAt || i.createdAt) || Date.now();

/** The signed-in membership, when the account check has already run (no extra call). */
function membership() {
  const a = authState()?.access; if (!a) return null;
  const act = usable(a.memberships); if (!act.length) return null;
  const curId = LS.get('emt:cloudAgency');
  return act.find(m => m.agency_id === curId) || act.find(m => m.role !== 'partner') || act[0];
}

/** Facts for each open incident that the recommended tasks read. */
function incidentFacts(i) {
  const p = currentPeriodOf(i.id);
  const issued = p ? store.list('sitreps', r => r.incidentId === i.id && r.periodId === p.id && r.status === 'issued').length : 1;
  const every = parMinutes(i, store.settings().wfready?.parMinutes);
  return {
    id: i.id, name: i.name, type: i.type, exercise: !!i.exercise, ageText: duration(Date.now() - startOf(i)),
    sitrepDue: p && !issued ? { n: p.n } : null,
    rrPending: store.list('requests', r => r.incidentId === i.id && r.status === 'requested').length,
    parOverdue: parAssignments(store.list('assignments', a => a.incidentId === i.id)).filter(a => parState(a, every).overdue > 0).length,
    sarParOverdue: store.list('sarteams', t => t.incidentId === i.id).filter(t => sarParOverdue(t)).length,
  };
}
/** Departments not checked in today on Wildland readiness, from this device's records; null when unknown here. */
function notCheckedIn() {
  if (hasStoredSession()) return null;  // signed in: the morning board reads the shared server
  const depts = store.list('wfdepts').filter(d => !d.exercise);
  if (!depts.length) return null;
  const day = localDay(store.settings().wfready?.tz || undefined);
  return countyTotals(depts, latestByDept(store.list('wfstatus'), day)).notIn.length;
}

function facts() {
  const s = store.settings(), today = deviceToday();
  const hz = H.hazardState(s.hzLast);
  const fire = H.fireState({ settings: s, today, plans: store.list('wfplans'), hz });
  const incs = openIncidents();
  return { s, today, hz, fire, incs, role: TU.role(), notIn: notCheckedIn(), banActive: banState(s.burnBan).active };
}

function briefingHTML(F) {
  const name = currentUser(), m = membership(), h = H.headline({ hz: F.hz, fire: F.fire, incidents: F.incs });
  // A signed-in name is the account's own; only a name typed on this device carries the caution.
  const A = accountInfo(), acct = A.mode === 'in' && A.name && A.name === name;
  const who = [A.developer && A.mode === 'in' ? `${esc(A.agency?.name || 'EM Toolkit')} · Developer` : m ? `${esc(m.name)} · ${esc(A.agency?.roleLabel || ROLE_LABEL[m.role] || m.role)}` : '', name && !acct ? `<span title="The name typed on this device. It is not verified.">${esc(name)} (typed, not verified)</span>` : ''].filter(Boolean).join(' · ');
  // Only developers have Viewing As (the account menu, your avatar): it previews the screens as another kind of account.
  const va = A.mode === 'in' && A.developer ? (A.viewAs ? A.viewAs.roleLabel : 'Developer') : '';
  return `<div class="hbhead"><div class="hbwho"><h1>${esc(H.greeting(new Date().getHours()))}${name ? `, ${esc(name)}` : ''}</h1>${who ? `<p class="hbsub">${who}</p>` : ''}</div>
    ${va ? `<span class="hbrole" id="hmRoleNote" title="Change it in the account menu (your avatar, top right)">Viewing as ${esc(va)}</span>` : ''}</div>
    <p class="hbline" id="hmHeadline"><span class="hbk">Today's Briefing</span>${esc(h.text)}</p>
    <div class="hbtiles">${tilesHTML(F)}</div>
    ${hazListHTML(F)}`;
}
function tile({ href, c, k, v, d }) { return `<a class="hbt" href="${href}" style="--c:${c}"><small>${esc(k)}</small><b>${esc(v)}</b><em>${esc(d)}</em></a>`; }
function tilesHTML(F) {
  // Two tiles: what is going on around us, and what we are working. The EOC level shows only once the EOC is activated.
  const st = eocNow(), ex = exerciseStatus(), L = LEVELS[st.level], active = st.level && st.level !== 'normal';
  const real = F.incs.filter(i => !i.exercise), exn = F.incs.length - real.length;
  const eocWord = active ? `EOC ${levelText(st.level)}` : ex && ex.level !== 'normal' ? `Exercise EOC ${levelText(ex.level)}` : '';
  const inc = { href: 'ops.html', c: active ? L.color : real.length ? '#ff9f1c' : '#2ee6a6', k: 'Active Incidents', v: real.length ? `${real.length} open` : 'None open',
    d: [eocWord, exn ? `${exn} EX open` : '', !eocWord && !exn ? (real.length ? (real[0].name || 'Untitled incident') : 'Incident Log') : ''].filter(Boolean).join(' · ') };
  // Fire danger is one more hazard: it shows here only at High or above.
  const up = H.hazardsUp(F.hz, F.fire, F.s), top = up[0], word = (x) => (x.id === 'firedanger' ? `Fire Danger ${x.term}` : x.term && x.term !== 'None' ? x.term : x.label);
  const sa = !F.hz.have ? { href: 'sa.html', c: top ? top.color || H.HZ_COLORS[top.level] : '#3a4a5e', k: 'Situational Awareness', v: top ? word(top) : CHK.hz === 'busy' ? 'Checking now' : 'Not available', d: CHK.hz === 'busy' ? 'Checking the next 24 hours' : 'The feeds did not answer. Tap Refresh' }
    : { href: 'sa.html', c: top ? top.color || H.HZ_COLORS[top.level] : H.HZ_COLORS[1], k: 'Situational Awareness', v: top ? word(top) : 'Nothing above normal', d: `${up.length > 1 ? `and ${up.length - 1} more. ` : ''}Updated ${H.ago(Date.now() - Date.parse(F.hz.at))}` };
  return [sa, inc].map(tile).join('');
}
/** The hazards above normal, with level color and term; or an honest line and an update button. */
function hazListHTML(F) {
  const z = F.hz, up = H.hazardsUp(z, F.fire, F.s), busy = CHK.hz === 'busy' || CHK.fire === 'busy';
  const when = z.have ? `Updated ${esc(H.ago(Date.now() - Date.parse(z.at)))}${z.area ? ` for ${esc(z.area)}` : ''}${F.s.hzLast?.usedDefault ? ' (a default county: <a href="hazards.html">set your area</a>)' : ''}` : busy ? 'Checking the next 24 hours' : 'Not updated yet';
  const bar = `<div class="hbupd"><span>${when}${busy ? ' <i class="hbspin" aria-hidden="true"></i>' : ''}${CHK.err && !busy ? `. ${esc(CHK.err)}` : ''}</span><button type="button" class="small" id="hmRefresh"${busy ? ' disabled' : ''}>${busy ? 'Checking…' : 'Refresh'}</button></div>`;
  const later = z.have && !z.stale && z.later.length ? `<h3 class="hbhzh">Next 72 Hours</h3><ul class="hbhz">${z.later.slice(0, 4).map(x => `<li style="--c:${x.color || H.HZ_COLORS[x.level] || H.HZ_COLORS[0]}"><b>${esc(H.titleCase(x.label))}</b> <span>${esc(x.term)}</span></li>`).join('')}</ul>` : z.have && !z.stale ? '<h3 class="hbhzh">Next 72 Hours</h3><div class="hbhz none"><span>Nothing rises above today.</span></div>' : '';
  if (!up.length) return `${bar}${z.have ? `<h3 class="hbhzh">Today</h3><div class="hbhz none"><span>Nothing above normal for ${esc(z.area || 'your area')}.</span></div>` : ''}${later}`;
  return `${bar}<h3 class="hbhzh">Today</h3><ul class="hbhz">${up.slice(0, 4).map(x => `<li style="--c:${x.color || H.HZ_COLORS[x.level] || H.HZ_COLORS[0]}"><b>${esc(H.titleCase(x.label))}</b>${x.term && x.term !== 'None' ? ` <span>${esc(x.term)}</span>` : ''}${x.summary && x.summary !== x.term ? `<small>${esc(x.summary)}</small>` : ''}</li>`).join('')}</ul>${up.length > 4 ? `<p class="hbmore"><a href="hazards.html">${up.length - 4} more on Hazard Awareness</a></p>` : ''}${later}`;
}

/** Open incidents at the top: up to 3, with how long and what is active. */
function incidentsHTML(F) {
  if (!F.incs.length) return '';
  const row = (i) => {
    const sum = actSummary(i.id);
    return `<a class="hminc${i.exercise ? ' isex' : ''}" href="incident.html?incident=${encodeURIComponent(i.id)}"><span class="n">${i.exercise ? '<span class="ex">EX</span>' : ''}${esc(i.name || 'Untitled incident')}</span>
      <span class="m">${esc(i.type || 'Other')} · open ${esc(duration(Date.now() - startOf(i)))}${i.phase === 'recovery' ? ' · Recovery' : ''}</span>
      <span class="m">${sum ? esc(sum) : 'Nothing activated'}</span></a>`;
  };
  return `<section class="hmincs" aria-label="Open incidents"><h2>Open Incidents</h2><div class="hmincl">${F.incs.slice(0, 3).map(row).join('')}</div>
    ${F.incs.length > 3 ? `<p class="hbmore">${F.incs.length - 3} more in the <a href="ops.html">Incident Log</a></p>` : ''}</section>`;
}

/** Recommended tasks, open incidents first; each can be marked done for today. */
function recsHTML(F) {
  const done = H.doneToday(readJSON(H.DONE_KEY), F.today);
  const bb = BB.homeTasks({ role: F.role, today: F.today, done });
  const sdTask = SDU.n ? [{ k: 'sd-invite', title: 'Account Invites Recommended', why: `${SDU.n === 1 ? `${SDU.first} used` : `${SDU.n} people used`} a shared device without an account`, href: 'agencies.html#shared' }] : [];
  const list = [...sdTask, ...bb.filter(t => t.urgent), ...H.recommend({ role: F.role, hz: F.hz, fire: F.fire, incidents: F.incs.slice(0, 3).map(incidentFacts), notIn: F.notIn, banActive: F.banActive }, done).filter(t => !(bb.length && t.k === 'wf-burnban')), ...bb.filter(t => !t.urgent)];
  const body = list.length ? `<ul class="hmrec">${list.slice(0, 6).map(t => `<li class="${t.urgent ? 'urg' : ''}${t.incident ? ' inc' : ''}${t.timer ? ` u-${t.timer.urgency}` : ''}"><a href="${esc(t.href)}"><b>${esc(t.title)}</b><span>${esc(t.why)}</span></a><button type="button" class="hmdone" data-done="${esc(t.k)}" aria-label="Mark done for today: ${esc(t.title)}" title="Done for today">✓</button></li>`).join('')}</ul>${list.length > 6 ? `<p class="hbmore">${list.length - 6} more after these</p>` : ''}`
    : `<p class="hmnone">${F.hz.have && !F.hz.stale ? 'Nothing recommended right now.' : (CHK.hz === 'busy' ? 'Checking the next 24 hours…' : 'Nothing to recommend yet: the hazard feeds have not answered. Tap Refresh above.')}</p>`;
  return `<section class="hmsec"><h2>Recommended Tasks</h2>${body}</section>`;
}

function startHTML(F) {
  const r = H.ROLES[F.role], s = F.s, name = currentUser();
  const live = (b) => {
    if (b.k === 'msgs' && name) { const n = unreadCount(name); return n ? `${n} unread` : 'Nothing unread'; }
    if (b.k === 'morning' && F.fire.set) return `${F.fire.danger}, ${F.fire.category}${F.notIn ? `, ${F.notIn} not in` : ''}`;
    if (b.k === 'hazards' && F.hz.have) return `Checked ${H.ago(Date.now() - Date.parse(F.hz.at))}`;
    if (b.k === 'sitrep') { const due = F.incs.map(incidentFacts).filter(x => x.sitrepDue).length; if (due) return `${plural(due, 'incident')} without one this period`; }
    return b.line;
  };
  void s;
  return `<section class="hmsec"><h2>Start Here</h2><div class="hmstart">${r.start.map((b, i) => b.newinc
    ? `<button type="button" class="hmbtn${i === 0 ? ' main' : ''}" data-newinc><b>${esc(b.title)}</b><span>${esc(live(b))}</span></button>`
    : `<a class="hmbtn${i === 0 ? ' main' : ''}" href="${esc(b.href)}"><b>${esc(b.title)}</b><span>${esc(live(b))}</span></a>`).join('')}</div></section>`;
}

/** Waiting on you: only what this device's records show. */
function waitingItems(F) {
  const name = currentUser(), out = [];
  if (name) {
    const mine = store.list('tasks', t => TASK_OPEN.includes(t.status) && isMine(t, name)).sort((a, b) => (isOverdue(b) - isOverdue(a)) || (a.due || 'z').localeCompare(b.due || 'z'));
    for (const t of mine) out.push({ c: isOverdue(t) ? '#ff3b5c' : t.status === 'new' ? '#ffd166' : '#4cc9f0', b: `${t.code ? `${t.code}: ` : ''}${t.title}`, d: `${isOverdue(t) ? 'Overdue, due ' : t.due ? 'Due ' : ''}${t.due ? new Date(t.due).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : t.status === 'new' ? 'New, not accepted yet' : 'Open'} · from ${t.from} (typed)`, a: 'Open', href: `tasks.html?task=${encodeURIComponent(t.id)}` });
    const n = unreadCount(name); if (n) out.push({ c: '#4cc9f0', b: `${plural(n, 'unread message')}`, d: `To ${name} or your positions`, a: 'Read', href: 'messages.html' });
    const tn = unreadTaskNotes(name); if (tn) out.push({ c: '#4cc9f0', b: `${plural(tn, 'task update')} for you`, d: 'Done, needs help or changed', a: 'See', href: 'tasks.html' });
  }
  if (F.notIn && ['fm', 'em'].includes(F.role)) out.push({ c: '#ffd166', b: `${plural(F.notIn, 'department')} not checked in today`, d: 'Wildland readiness, this device', a: 'See who', href: 'wfready.html' });
  if (['fm', 'em', 'admin'].includes(F.role)) {
    const due = store.list('risks', r => !r.exercise).filter(r => { const x = reviewState(r, F.today); return x.overdue || x.flagged; });
    if (due.length) out.push({ c: '#ffd166', b: `${plural(due.length, 'risk review')} due`, d: due.slice(0, 2).map(r => r.label).filter(Boolean).join(', '), a: 'Review', href: 'risk.html' });
  }
  return out;
}
function waitingHTML(F) {
  const it = waitingItems(F), name = currentUser();
  const body = it.length ? `<ul class="hmwait">${it.slice(0, 5).map(x => `<li style="--c:${x.c}"><i class="dot"></i><div><b>${esc(x.b)}</b><span>${esc(x.d)}</span></div><a class="btn" href="${esc(x.href)}">${esc(x.a)}</a></li>`).join('')}</ul>${it.length > 5 ? `<p class="hbmore">${it.length - 5} more</p>` : ''}`
    : `<p class="hmnone">Nothing waiting on you.${name ? '' : ' Tasks and messages for you show here once your name is set in <a href="settings.html">Settings</a> (typed, not verified).'}</p>`;
  return `<section class="hmsec"><h2>Waiting on You</h2>${body}</section>`;
}

function pinsHTML() {
  const ps = TU.pins().map(tool).filter(Boolean);
  const body = ps.length ? `<div class="hmpins">${ps.map(t => `<a class="hmpin${!t.href || t.planned ? ' off' : ''}" href="${esc(t.href || 'tools.html')}"><span class="g" aria-hidden="true">${t.icon}</span><span><b>${esc(t.title)}</b><small>${esc(t.short)}</small></span></a>`).join('')}</div>`
    : '<p class="hmnone">No tools pinned. Open All Tools and tap a pin.</p>';
  return `<section class="hmsec"><h2>Your Tools</h2>
    <div class="hmfind"><input type="search" id="hmQ" placeholder="Find a tool, for example burn ban" aria-label="Find a tool" autocomplete="off"></div>
    ${body}<button type="button" class="hmall" id="hmAll">All Tools (${MODULES.length})</button></section>`;
}

function welcomeHTML(F) {
  if (LS.get(H.WELCOME_KEY)) return '';
  const r = H.ROLES[F.role];
  return `<section class="hmwel" aria-label="Getting started"><div class="hmwelh"><h2>Welcome. Three steps to set up for ${esc(r.label.toLowerCase())}</h2><button type="button" class="hmx" id="hmWelX" aria-label="Dismiss the welcome">Dismiss</button></div>
    <ol>${r.welcome.map(s => `<li>${s.pinPanel ? `<button type="button" class="lnk" data-openall><b>${esc(s.title)}</b></button>` : `<a href="${esc(s.href)}"><b>${esc(s.title)}</b></a>`}<span>${esc(s.line)}</span></li>`).join('')}</ol></section>`;
}

function exBannerHTML(F) {
  const ex = exerciseStatus(), exInc = F.incs.filter(i => i.exercise);
  if (!ex && !exInc.length) return '';
  return `<div class="hmexban" role="note"><b>EXERCISE</b> ${ex ? `EOC exercise status ${esc(levelText(ex.level))}. ` : ''}${exInc.length ? `${plural(exInc.length, 'exercise incident')} open. ` : ''}Exercise records are marked EX and never change real status.</div>`;
}

/** The burn ban in effect, on top of the home (from the Declarations page or the Firefighting card). */
function banBannerHTML() {
  let b = null; try { b = BB.banBanner(); } catch { b = null; }
  if (!b) return '';
  return `<a class="hmban" href="${b.id ? `declarations.html?id=${encodeURIComponent(b.id)}` : 'declarations.html#burnban'}"><b>Burn Ban in Effect</b> <span>${esc(b.text.replace(/^Burn ban in effect /, ''))}, ${b.daysLeft} day${b.daysLeft === 1 ? '' : 's'} left</span></a>`;
}
function readJSON(k) { try { return JSON.parse(LS.get(k) || 'null'); } catch { return null; } }

// ── admins: people who used a shared device without an account ──
const SDU = { n: 0, first: '', at: 0 };
async function checkSharedUses() {
  const A = accountInfo(); if (A.mode !== 'in' || !(A.developer || A.agency?.role === 'admin') || !A.agency?.id) { SDU.n = 0; return; }
  if (Date.now() - SDU.at < 5 * 60000) return;
  SDU.at = Date.now();
  try { const u = await sdUses(A.agency.id); SDU.n = u?.length || 0; SDU.first = u?.[0]?.typed_name || ''; } catch { SDU.n = 0; }
  if (idle() && !viewEoc()) renderHome();
}

// ── the home checks the next 24 hours itself ──
const CHK = { hz: '', fire: '', err: '', at: 0 };
async function runChecks({ force = false } = {}) {
  if (CHK.hz === 'busy' || CHK.fire === 'busy') return;
  const s = store.settings(), hz = H.hazardState(s.hzLast), n = s.wildland?.nfdrs;
  const needHz = force || !hz.have || hz.stale || hz.ageMin > 30 || !s.hzLast?.ahead;  // older records lack the 72-hour split
  const needFire = force || !(n?.date === deviceToday() && n.setBy === 'auto');
  if (!needHz && !needFire) return;
  const m = membership(), sc = m?.county || m?.agency?.county || m?.agencies?.county || '';
  CHK.err = ''; if (needHz) CHK.hz = 'busy'; if (needFire) CHK.fire = 'busy';
  if (idle()) renderHome();
  const errs = [];
  await Promise.all([
    needHz ? checkHazards({ county: sc }).catch(e => errs.push(`Hazard feeds: ${e.message || e}`)) : null,
    needFire ? checkFireDanger({ county: sc }).catch(e => errs.push(`Fire danger: ${e.message || e}`)) : null,
  ]);
  CHK.hz = CHK.fire = ''; CHK.err = errs.join('; '); CHK.at = Date.now();
  if (idle() && !viewEoc()) renderHome();
}
function renderHome() {
  const F = facts();
  $('#home').innerHTML = `${exBannerHTML(F)}${banBannerHTML()}${incidentsHTML(F)}<section class="hbrief" aria-label="Today's briefing">${briefingHTML(F)}</section>
    <div class="hmgrid"><div class="hmcol">${recsHTML(F)}${startHTML(F)}${welcomeHTML(F)}${waitingHTML(F)}</div><div class="hmcol">${pinsHTML()}</div></div>`;
  if (!$('#toolsDlg').classList.contains('hidden')) renderPanel();
}

// ── All tools panel ──────────────────────────────────────────────────────
let panelMode = 'area', opener = null;
function renderPanel() {
  const q = $('#tdQ').value, r = TU.listHTML(q, panelMode);
  $('#tdList').innerHTML = r.html;
  $('#tdCount').textContent = q.trim() ? `${plural(r.count, 'tool')} match` : `${plural(r.count, 'tool')} in six areas`;
  $('#tdFull').href = `tools.html${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ''}`;
  document.querySelectorAll('[data-tdmode]').forEach(b => b.setAttribute('aria-pressed', b.dataset.tdmode === panelMode));
}
function openPanel(q = '') {
  opener = document.activeElement;
  $('#tdQ').value = q; $('#toolsDlg').classList.remove('hidden'); document.body.classList.add('dlgopen');
  renderPanel(); setTimeout(() => { $('#tdQ').focus(); const v = $('#tdQ').value; $('#tdQ').setSelectionRange(v.length, v.length); }, 20);
}
function closePanel() { $('#toolsDlg').classList.add('hidden'); document.body.classList.remove('dlgopen'); renderHome(); (opener && document.contains(opener) ? opener : $('#hmAll'))?.focus(); }
$('#toolsDlg').addEventListener('click', (e) => {
  if (e.target.id === 'toolsDlg' || e.target.closest('[data-tdclose]')) { closePanel(); return; }
  const m = e.target.closest('[data-tdmode]'); if (m) { panelMode = m.dataset.tdmode; renderPanel(); return; }
  const p = e.target.closest('[data-pin]'); if (p) { const id = p.dataset.pin; TU.toggle(id); renderPanel(); document.querySelector(`#tdList [data-pin="${CSS.escape(id)}"]`)?.focus(); }
});
$('#tdQ').addEventListener('input', renderPanel);
$('#toolsDlg').addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { e.preventDefault(); closePanel(); return; }
  if (e.key === 'Tab') {  // keep focus inside the panel
    const f = [...$('#toolsDlg').querySelectorAll('a[href], button, input')].filter(x => x.offsetParent);
    if (!f.length) return;
    if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); } else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
  }
});

$('#home').addEventListener('click', (e) => {
  if (e.target.closest('#hmAll') || e.target.closest('[data-openall]')) { openPanel(''); return; }
  if (e.target.closest('#hmRefresh')) { runChecks({ force: true }); return; }
  if (e.target.closest('#hmWelX')) { LS.set(H.WELCOME_KEY, new Date().toISOString()); renderHome(); $('#hmAll')?.focus(); return; }
  const d = e.target.closest('[data-done]');
  if (d) { const day = deviceToday(); LS.set(H.DONE_KEY, JSON.stringify(H.markDone(readJSON(H.DONE_KEY), day, d.dataset.done))); renderHome(); toast('Marked done for today.'); }
});
// The account menu's Viewing As choice (js/shell.js) changes what the home puts first.
window.addEventListener('emt:homerole', () => renderHome());
$('#home').addEventListener('input', (e) => { if (e.target.id === 'hmQ' && e.target.value.trim()) { const v = e.target.value; e.target.value = ''; openPanel(v); } });
$('#home').addEventListener('keydown', (e) => { if (e.target.id === 'hmQ' && e.key === 'Enter') { e.preventDefault(); openPanel(e.target.value); } });
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), 2500); }

// ── New incident ─────────────────────────────────────────────────────────
function openNew(exercise = false) {
  $('#ni_type').innerHTML = INCIDENT_TYPES.map(t => `<option>${esc(t)}</option>`).join('');
  $('#ni_name').value = ''; $('#ni_loc').value = ''; $('#ni_ic').value = ''; $('#ni_type').value = 'Severe weather';
  $('#ni_by').value = currentUser() || ''; $('#ni_ex').checked = !!exercise;
  $('#newInc').classList.remove('hidden'); setTimeout(() => $('#ni_name').focus(), 30);
}
function closeNew() { $('#newInc').classList.add('hidden'); }
function saveNew() {
  const by = $('#ni_by').value.trim();
  if (!$('#ni_name').value.trim()) { $('#ni_name').focus(); return; }
  if (by && by !== currentUser()) setCurrentUser(by);
  const inc = createIncident({ name: $('#ni_name').value, type: $('#ni_type').value, location: $('#ni_loc').value, exercise: $('#ni_ex').checked, ic: $('#ni_ic').value, by });
  location.href = `incident.html?incident=${encodeURIComponent(inc.id)}`;
}
$('#newInc').addEventListener('click', (e) => { if (e.target.id === 'newInc' || e.target.id === 'ni_cancel') closeNew(); if (e.target.id === 'ni_go') saveNew(); });
$('#newInc').addEventListener('keydown', (e) => { if (e.key === 'Escape') closeNew(); if (e.key === 'Enter' && e.target.matches('input:not([type=checkbox])')) { e.preventDefault(); saveNew(); } });
document.addEventListener('click', (e) => { if (e.target.closest('[data-newinc]')) { e.preventDefault(); openNew(); } });

/** The ESF sidebar runs from the bottom of the header to the bottom of the window. */
function setHeaderH() { const h = document.querySelector('.hubhead'); if (h) document.body.style.setProperty('--hh', `${h.getBoundingClientRect().height}px`); }
window.addEventListener('resize', setHeaderH);

// ── which view ───────────────────────────────────────────────────────────
const viewEoc = () => new URLSearchParams(location.search).get('view') === 'eoc';
function renderEoc() {
  const incId = new URLSearchParams(location.search).get('incident'), inc = incId ? store.get('incidents', incId) : null;
  $('#phaseTitle').innerHTML = `EOC view${inc ? `: ${inc.exercise ? '<span class="ex">EX</span> ' : ''}${esc(inc.name)}` : ''}`;
  $('#phaseHint').innerHTML = `${esc(EOC_HINT)} ${inc ? `<a href="incident.html?incident=${encodeURIComponent(inc.id)}">← Back to the Incident page</a>` : '<a href="./">← Home</a>'}`;
  document.body.classList.toggle('esfshut', !esfOpen);
  setHeaderH();
  $('#cards').innerHTML = esfView();
}
function render() { if (viewEoc()) renderEoc(); else renderHome(); }
{
  const eoc = viewEoc();
  $('#eoc').classList.toggle('hidden', !eoc); $('#home').classList.toggle('hidden', eoc);
  document.body.classList.toggle('esfon', eoc); document.body.classList.toggle('homeon', !eoc);
}
$('#cards').addEventListener('click', (e) => {
  if (e.target.closest('.esftog')) { esfOpen = !esfOpen; try { localStorage.setItem('emt:esfOpen', esfOpen ? '1' : '0'); } catch { /* storage unavailable */ } renderEoc(); return; }
  const b = e.target.closest('[data-sel]'); if (!b) return;
  rrSel = b.dataset.sel; try { localStorage.setItem('emt:rrSel', rrSel); } catch { /* storage unavailable */ }
  if (matchMedia('(max-width: 960px)').matches) esfOpen = false;
  renderEoc();
});
const idle = () => $('#newInc').classList.contains('hidden') && $('#toolsDlg').classList.contains('hidden') && !document.activeElement?.matches?.('#shRole, #hmQ');
for (const c of ['incidents', 'reports', 'assignments', 'areas', 'log', 'eocstatus', 'activations', 'settings', 'tasks', 'messages', 'risks', 'wfstatus', 'wfdepts', 'requests', 'sitreps']) store.on(c, () => { if (idle()) render(); });
onAuth(() => { if (!viewEoc() && idle()) renderHome(); });
render();
if (!viewEoc()) runChecks();
onAuth(() => { if (!viewEoc()) { runChecks(); checkSharedUses(); } });
setInterval(() => { if (idle()) render(); if (!viewEoc()) { runChecks(); checkSharedUses(); } }, 60000);
{ const q = new URLSearchParams(location.search); if (q.get('new') === '1') { openNew(q.get('exercise') === '1'); history.replaceState(null, '', location.pathname); } }
