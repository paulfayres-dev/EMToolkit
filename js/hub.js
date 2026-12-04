// Toolkit home: tools by Emergency Support Function or by emergency-management phase. Incidents show only
// where they belong (Respond, Recover).
import * as store from './store.js';
import { esc } from './store.js';
import { mountShell } from './shell.js';
import { ESFS, workflowFor, esfLabel } from './esf.js';

mountShell({ module: 'home', header: document.querySelector('.hubhead'), brandSel: '.hbrand' });
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

const PHASES = {
  prevent: 'Stop an incident from happening: hazard identification and fire-danger awareness.',
  protect: 'Reduce harm to people and critical sites before something happens.',
  prepare: 'Plan, train and exercise: know your facilities, shelters and likely scenarios before the call comes.',
  respond: 'During an incident: keep the log, track what the field is reporting, assign resources, model the hazard and warn the public.',
  recover: 'After the event: document damage, close out assignments and finish the incident record.',
  esf: 'Tools by Emergency Support Function: plan for the work, not the hazard. An incident\'s type picks which ESFs lead and the first steps; the steps hand off from one tool to the next.',
};

// href null = planned, not built yet.
const ALL = ['prevent', 'protect', 'prepare', 'respond', 'recover'];
const MODULES = [
  { id: 'activity', esf: [5], icon: '✎', title: 'My activity', href: 'activity.html', phases: ALL,
    text: 'Calls, emails, meetings and site visits, day to day or on an incident. Log one from the ✎ button in the header on any page; print your ICS 214 for any dates.' },
  { id: 'messages', esf: [2], icon: '✉', title: 'Messages', href: 'messages.html', phases: ALL,
    text: 'Message people by name or ICS position. Every message and its reply is kept as an ICS 213 for the incident or for day-to-day work.' },
  { id: 'incidents', esf: [5], icon: '🗂', title: 'Incidents', href: 'ops.html', phases: ['respond', 'recover'], dynamic: true,
    text: 'Open incidents and their next step. The Incident log holds the running log, check-in, plan and radio channels.' },
  { id: 'forms', esf: [5], icon: '📄', title: 'ICS forms', href: 'ops.html#forms', phases: ['respond', 'recover'],
    text: 'ICS 201 to 214 and 309 build themselves from the incident log for any Operational Period: preview, print, or the whole IAP packet.' },
  { id: 'assign', esf: [4, 9, 13], icon: '🚒', title: 'Assignments & resources', href: 'ops.html#assign', phases: ['respond'],
    text: 'Send units and teams to open needs, track en route, on scene and complete, and see who is available. Builds the ICS 204.', note: 'In Incident log' },
  { id: 'policy', esf: [5], icon: '📺', title: 'Policy room dashboard', href: 'policy.html', phases: ['respond', 'recover'],
    text: 'The incident at a glance for elected officials on the policy room TV: map, key numbers, resources by Operational Period, state and federal requests, objectives and decisions.' },
  { id: 'planningp', esf: [5], icon: '🅿', title: 'Planning P and meetings', href: 'planning.html', phases: ['respond', 'recover'],
    text: 'Walk the EOC through the planning cycle: each meeting scheduled from the Operational Period, with its agenda, who attends from the org chart, notes, decisions and IAP approval.' },
  { id: 'staging', esf: [7], icon: '🅢', title: 'Check-in and staging', href: 'staging.html', phases: ['respond', 'recover'],
    text: 'Check resources in, with optional NIMS / NWCG and TIFMAS typing checklists. Staging sees everything available, fills what Operations asks for, and asks the EOC for the rest.' },
  { id: 'requests', esf: [7], icon: '📦', title: 'Resource requests', href: 'resources.html', phases: ['respond', 'recover'],
    text: 'Request, approve and order outside resources: local, mutual aid, regional, then a STAR to the state. Track them to arrival and release. Each prints as an ICS 213RR.' },
  { id: 'field', esf: [3, 9, 5], icon: '📻', title: 'Field reports', href: 'field.html', phases: ['respond', 'recover'],
    text: 'Log 911 calls, responder and amateur radio traffic and spotter reports. See damage areas, estimated tornado tracks and open needs on a map.' },
  { id: 'plume', esf: [10], icon: '☁', title: 'Hazmat plume', href: 'plume.html', phases: ['respond', 'prepare', 'protect'],
    text: 'Toxic, fire and explosion threat zones for chemical releases with live weather, terrain and buildings. ERG lookup, AEGL/ERPG levels and indoor exposure.' },
  { id: 'warn', esf: [15], icon: '📢', title: 'Public warning', href: 'evacuation.html', phases: ['respond'],
    text: 'Draft WEA, EAS, social and Spanish messages for any protective action area, following warning research, with a CAP 1.2 file for IPAWS. Logged when sent.', note: 'In Evacuation & shelter' },
  { id: 'evac', esf: [1, 6, 13], icon: '🚗', title: 'Evacuation & shelter', href: 'evacuation.html', phases: ['respond', 'prepare'],
    text: 'Protective action areas for any incident: order and lift evacuations and shelter in place, plan exits, traffic control points and shelters on real roads, and warn the public.' },
  { id: 'fac', esf: [6, 8], icon: '🏫', title: 'Critical facilities & shelters', href: 'plume.html?open=facilities', phases: ['prepare', 'protect', 'respond'],
    text: 'Schools, hospitals, nursing homes, utilities, shelters with capacity, and STEER registrants. Feeds the ICS 206 hospital list and the Field reports map.' },
  { id: 'wfms', esf: [4], icon: '🔥', title: 'Wildland fire', href: 'wildland.html', phases: ['prevent', 'protect', 'prepare', 'respond', 'recover'],
    text: 'Fire weather and danger, assets, response tools and disaster declaration support (WFMS).' },
  { id: 'exer', esf: [], icon: '🎯', title: 'Exercises', href: 'ops.html?new=1&exercise=1', phases: ['prepare'],
    text: 'Run a tabletop or functional exercise with the real tools. Everything it produces is stamped EXERCISE, from the log to every ICS form.', note: 'Starts an exercise incident' },
  { id: 'scen', esf: [10], icon: '🧪', title: 'Hazmat scenarios', href: 'plume.html', phases: ['prepare'],
    text: 'Build and save release scenarios for exercises and planning.', note: 'In Hazmat plume' },
  { id: 'pda', esf: [3, 14], icon: '🏚', title: 'Damage assessment', href: 'field.html', phases: ['recover'],
    text: 'Structures by FEMA damage level from damage-assessment teams; totals roll into the situation summary and ICS 209.', note: 'In Field reports' },
  { id: 'reunify', esf: [6], icon: '🤝', title: 'Family reunification', href: 'reunification.html', planned: true, phases: ['prepare', 'respond', 'recover'],
    text: 'Reunification centers: open a center, take in people who were separated and families looking for them, match, verify ID and authorization, and record every release.' },
  { id: 'shelterops', esf: [6], icon: '🏠', title: 'Shelter operations', href: null, phases: ['respond', 'recover'], text: 'Live shelter population, capacity, pets and access-and-functional-needs counts.' },
  { id: 'hira', esf: [5], icon: '📋', title: 'Hazard analysis (HIRA)', href: null, phases: ['prevent', 'protect', 'prepare'], text: 'Hazard and risk assessment worksheet feeding exercise scenarios.' },
];

/** One incident row: name to the Incident log, counts, and the next step in its ESF workflow. */
function incidentRow(i) {
  const rs = store.list('reports', r => r.incidentId === i.id);
  const needs = rs.filter(r => r.needsResponse && !r.resolved && r.status !== 'false' && r.status !== 'duplicate').length;
  const asg = store.list('assignments', a => a.incidentId === i.id && !['complete', 'cancelled'].includes(a.status)).length;
  const w = i.status !== 'closed' ? workflowFor(i) : null, n = w?.next;
  return `<div class="inc ${i.status === 'closed' ? 'closed' : ''}">
    <div class="in">${i.exercise ? '<span class="ex">EX</span>' : ''}<a href="ops.html?incident=${encodeURIComponent(i.id)}">${esc(i.name)}</a>${i.status !== 'closed' ? `<span class="iph ${i.phase === 'recovery' ? 'rec' : ''}">${i.phase === 'recovery' ? 'Recovery' : 'Response'}</span>` : ''}</div>
    <div class="im">${esc(i.type || 'Other')}${rs.length ? ` · ${rs.length} report${rs.length === 1 ? '' : 's'}` : ''}${needs ? ` · <span class="needs">${needs} need a response</span>` : ''}${asg ? ` · ${asg} active assignment${asg === 1 ? '' : 's'}` : ''}${i.status === 'closed' ? ' · closed' : ''}</div>
    ${w ? `<div class="im">${n ? `Next: <a href="${n.href}">${esc(n.title)} →</a>` : 'First steps done'} <span class="faint">(${w.steps.filter(x => x.done).length} of ${w.steps.length})</span></div>` : ''}</div>`;
}
/** The Incidents card. Respond: open incidents; Recover: in recovery, then open, then closed; ESFs: open, exercises included. */
function incidentsCard(view) {
  const all = store.list('incidents').sort((a, b) => (a.status === 'closed') - (b.status === 'closed') || b.updatedAt.localeCompare(a.updatedAt));
  const real = all.filter(i => !i.exercise), open = real.filter(i => i.status !== 'closed');
  const list = view === 'esf' ? all.filter(i => i.status !== 'closed')
    : view === 'recover' ? [...open.filter(i => i.phase === 'recovery'), ...open.filter(i => i.phase !== 'recovery'), ...real.filter(i => i.status === 'closed')] : open;
  const exOpen = view !== 'esf' && all.some(i => i.exercise && i.status !== 'closed');
  return `<div class="mcard inccard"><div class="ichead"><span class="mi">🗂</span><h3>Incidents</h3><a class="btnlink" href="ops.html?new=1">+ New incident</a></div>
    <div class="incs">${list.slice(0, 6).map(incidentRow).join('') || `<p class="muted">${view === 'recover' ? 'No incidents yet.' : 'No open incidents. Create one and pick its type: the first steps follow from it.'}</p>`}</div>
    ${list.length > 6 ? `<p class="hint">${list.length - 6} more in the Incident log.</p>` : ''}${exOpen ? '<p class="hint">Exercises in progress are in the Incident log.</p>' : ''}
    <div class="mfoot"><a class="go" href="ops.html">Incident log →</a></div></div>`;
}
function cardHTML(m, view) {
  if (m.id === 'incidents') return incidentsCard(view);
  const inner = `<div class="mi">${m.icon}</div><h3>${m.title}</h3><p>${m.text}</p>
    <div class="mfoot">${m.note ? `<span class="tag">${m.note}</span>` : ''}${!m.href || m.planned ? '<span class="tag plan">Planned</span>' : ''}${m.href ? `<span class="go">${m.planned ? 'See the plan' : 'Open'} →</span>` : ''}</div>`;
  return m.href ? `<a class="mcard" href="${m.href}">${inner}</a>` : `<div class="mcard planned" aria-disabled="true">${inner}</div>`;
}
let esfSel = 'all';
try { esfSel = sessionStorage.getItem('emt:esf') || 'all'; } catch { /* storage unavailable */ }
const toolsFor = (n) => MODULES.filter(m => m.esf?.includes(n)).sort((a, b) => (a.id !== 'incidents') - (b.id !== 'incidents') || (!a.href || !!a.planned) - (!b.href || !!b.planned));
/** ESFs view: a list of the 15 ESFs on the left; the cards for the one picked. */
function esfView() {
  const pick = esfSel === 'all' ? null : ESFS.find(e => String(e.n) === esfSel);
  const nav = `<nav class="esfnav" role="listbox" aria-label="Emergency Support Function">
    <button role="option" data-esf="all" class="${!pick ? 'on' : ''}" aria-selected="${!pick}"><span class="en">All</span><span class="et">Every ESF</span></button>
    ${ESFS.map(e => { const k = toolsFor(e.n).filter(m => m.href && !m.planned).length; return `<button role="option" data-esf="${e.n}" class="${pick?.n === e.n ? 'on' : ''}${k ? '' : ' empty'}" aria-selected="${pick?.n === e.n}"><span class="en">${e.n}</span><span class="et">${esc(e.short)}</span>${k ? `<span class="ek">${k}</span>` : ''}</button>`; }).join('')}
  </nav>`;
  let body;
  if (pick) {
    const ms = toolsFor(pick.n);
    body = `<h3 class="esfh"><span>${pick.icon}</span>${esc(esfLabel(pick.n))}</h3>${ms.length ? `<div class="cards">${ms.map(m => cardHTML(m, 'esf')).join('')}</div>` : '<p class="muted">No tools for this ESF yet. Its work is tracked on the Incident log and in the EOC organization.</p>'}`;
  } else {
    const seen = new Set();
    body = ESFS.map(e => { const ms = toolsFor(e.n).filter(m => !seen.has(m.id)); ms.forEach(m => seen.add(m.id)); return ms.length ? `<section class="esfg"><h3 class="esfh"><span>${e.icon}</span>${esc(esfLabel(e.n))}</h3><div class="cards">${ms.map(m => cardHTML(m, 'esf')).join('')}</div></section>` : ''; }).join('')
      + '<p class="hint">Each tool shows under the first ESF it serves. Pick an ESF on the left to see every tool for it.</p>';
  }
  return `<div class="esfwrap">${nav}<div class="esfbody">${body}</div></div>`;
}
function setPhase(p) {
  $$('[data-phase]').forEach(b => { const on = b.dataset.phase === p; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
  $('#phaseTitle').textContent = p === 'esf' ? 'Emergency Support Functions' : p[0].toUpperCase() + p.slice(1);
  $('#phaseHint').textContent = PHASES[p];
  $('#cards').classList.toggle('esfmode', p === 'esf');
  if (p === 'esf') $('#cards').innerHTML = esfView();
  else {
    const ms = MODULES.filter(m => m.phases.includes(p)).sort((a, b) => (b.id === 'incidents') - (a.id === 'incidents') || (!a.href || !!a.planned) - (!b.href || !!b.planned));
    $('#cards').innerHTML = ms.map(m => cardHTML(m, p)).join('');
  }
  try { sessionStorage.setItem('emt:phase', p); } catch { /* storage unavailable */ }
}

let phase = 'esf';
$$('[data-phase]').forEach(b => b.addEventListener('click', () => { phase = b.dataset.phase; setPhase(phase); }));
$('#cards').addEventListener('click', (e) => { const b = e.target.closest('[data-esf]'); if (!b) return; esfSel = b.dataset.esf; try { sessionStorage.setItem('emt:esf', esfSel); } catch { /* storage unavailable */ } setPhase('esf'); });
for (const c of ['incidents', 'reports', 'assignments', 'areas', 'log']) store.on(c, () => setPhase(phase));
try { phase = sessionStorage.getItem('emt:phase') || 'esf'; } catch { /* storage unavailable */ }
setPhase(PHASES[phase] ? phase : 'respond');
