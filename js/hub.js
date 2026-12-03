// Toolkit home: tools by Emergency Support Function or by emergency-management phase. Incidents show only
// where they belong (Respond, Recover); exercises live under Prepare.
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
  prepare: 'Plan, train and exercise: know your facilities, shelters and likely scenarios before the call comes. Exercises live here.',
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
  { id: 'ops', esf: [5], icon: '🗂', title: 'Incident log & ICS forms', href: 'ops.html', phases: ['respond', 'recover'],
    text: 'Post updates, decisions, messages and radio traffic; check people in. ICS 201–214 and 309 build themselves from the log for any Operational Period.' },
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

function incidentRows(list) {
  const reps = store.list('reports');
  return list.slice(0, 8).map(i => {
    const rs = reps.filter(r => r.incidentId === i.id);
    const needs = rs.filter(r => r.needsResponse && !r.resolved && r.status !== 'false' && r.status !== 'duplicate').length;
    const asg = store.list('assignments', a => a.incidentId === i.id && !['complete', 'cancelled'].includes(a.status)).length;
    return `<a class="inc ${i.status === 'closed' ? 'closed' : ''}" href="ops.html?incident=${encodeURIComponent(i.id)}">
      <div class="in">${i.exercise ? '<span class="ex">EX</span>' : ''}${esc(i.name)}${i.status !== 'closed' ? `<span class="iph ${i.phase === 'recovery' ? 'rec' : ''}">${i.phase === 'recovery' ? 'Recovery' : 'Response'}</span>` : ''}</div>
      <div class="im">${esc(i.type || '')} · ${rs.length} report${rs.length === 1 ? '' : 's'}${needs ? ` · <span class="needs">${needs} need a response</span>` : ''}${asg ? ` · ${asg} active assignment${asg === 1 ? '' : 's'}` : ''}${i.status === 'closed' ? ' · closed' : ''}</div></a>`;
  }).join('') + (list.length > 8 ? `<p class="hint">${list.length - 8} more in the Incident log.</p>` : '');
}
function nextSteps() {
  const open = store.list('incidents', i => i.status !== 'closed').sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 8);
  return open.map(i => { const w = workflowFor(i), n = w?.next, done = w ? w.steps.filter(s => s.done).length : 0;
    return `<div class="inc"><div class="in">${i.exercise ? '<span class="ex">EX</span>' : ''}<a href="ops.html?incident=${encodeURIComponent(i.id)}">${esc(i.name)}</a></div>
      <div class="im">${esc(i.type || 'Other')} · ${done} of ${w?.steps.length || 0} steps${n ? ` · next: <a href="${n.href}">${esc(n.title)} →</a>` : ' · first steps done'}</div></div>`; }).join('');
}
function cardHTML(m) {
  const inner = `<div class="mi">${m.icon}</div><h3>${m.title}</h3><p>${m.text}</p>
    <div class="mfoot">${m.note ? `<span class="tag">${m.note}</span>` : ''}${!m.href || m.planned ? '<span class="tag plan">Planned</span>' : ''}${m.href ? `<span class="go">${m.planned ? 'See the plan' : 'Open'} →</span>` : ''}</div>`;
  return m.href ? `<a class="mcard" href="${m.href}">${inner}</a>` : `<div class="mcard planned" aria-disabled="true">${inner}</div>`;
}
function esfCards() {
  const byE = ESFS.map(e => ({ e, ms: MODULES.filter(m => m.esf?.includes(e.n)).sort((a, b) => (!a.href || !!a.planned) - (!b.href || !!b.planned)) }));
  const none = byE.filter(x => !x.ms.length).map(x => esfLabel(x.e.n));
  return byE.filter(x => x.ms.length).map(({ e, ms }) => `<section class="esfg"><h3 class="esfh"><span>${e.icon}</span>ESF ${e.n} <b>${esc(e.short)}</b></h3><div class="cards">${ms.map(cardHTML).join('')}</div></section>`).join('')
    + (none.length ? `<p class="hint">No tools yet for ${esc(none.join('; '))}. Their work is tracked on the Incident log and in the EOC organization.</p>` : '');
}
function renderSide(phase) {
  const all = store.list('incidents').sort((a, b) => (a.status === 'closed') - (b.status === 'closed') || b.updatedAt.localeCompare(a.updatedAt));
  const real = all.filter(i => !i.exercise), ex = all.filter(i => i.exercise);
  let html = '';
  if (phase === 'esf') {
    html = `<div class="hbox"><div class="hboxhead"><h3>Open incidents: next step</h3><a class="small btnlink" href="ops.html?new=1">+ New incident</a></div>
      ${nextSteps() || '<p class="muted">No open incidents. Create one on the Incident log and pick its type: the first steps follow from it.</p>'}</div>`;
  } else if (phase === 'respond' || phase === 'recover') {
    // An open incident is reachable from both Respond and Recover; Recover also lists closed ones.
    const open = real.filter(i => i.status !== 'closed');
    const list = phase === 'respond' ? open : [...open.filter(i => i.phase === 'recovery'), ...open.filter(i => i.phase !== 'recovery'), ...real.filter(i => i.status === 'closed')];
    html = `<div class="hbox"><div class="hboxhead"><h3>${phase === 'respond' ? 'Active incidents' : 'Incidents'}</h3><a class="small btnlink" href="ops.html?new=1">+ New incident</a></div>
      ${list.length ? incidentRows(list) : `<p class="muted">${phase === 'respond' ? 'No active incidents.' : 'No incidents yet.'}</p>`}
      ${ex.some(i => i.status !== 'closed') ? `<p class="hint">Exercises in progress are under <a href="#" data-goto="prepare">Prepare</a>.</p>` : ''}</div>`;
  } else if (phase === 'prepare') {
    html = `<div class="hbox"><div class="hboxhead"><h3>Exercises</h3><a class="small btnlink" href="ops.html?new=1&exercise=1">+ New exercise</a></div>
      ${ex.length ? incidentRows(ex) : '<p class="muted">No exercises yet. An exercise uses the same log, field reports and forms as a real incident, all marked EXERCISE.</p>'}</div>`;
  }
  $('#hSide').innerHTML = html;
  $('#hubMain').classList.toggle('noside', !html);
}
function setPhase(p) {
  $$('[data-phase]').forEach(b => { const on = b.dataset.phase === p; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
  $('#phaseTitle').textContent = p === 'esf' ? 'By Emergency Support Function' : p[0].toUpperCase() + p.slice(1);
  $('#phaseHint').textContent = PHASES[p];
  if (p === 'esf') { $('#cards').innerHTML = esfCards(); $('#cards').classList.add('esfmode'); renderSide(p); try { sessionStorage.setItem('emt:phase', p); } catch { /* storage unavailable */ } return; }
  $('#cards').classList.remove('esfmode');
  const ms = MODULES.filter(m => m.phases.includes(p)).sort((a, b) => (!a.href || !!a.planned) - (!b.href || !!b.planned));
  $('#cards').innerHTML = ms.map(cardHTML).join('');
  renderSide(p);
  try { sessionStorage.setItem('emt:phase', p); } catch { /* storage unavailable */ }
}

let phase = 'esf';
$$('[data-phase]').forEach(b => b.addEventListener('click', () => { phase = b.dataset.phase; setPhase(phase); }));
$('#hSide').addEventListener('click', (e) => { const g = e.target.closest('[data-goto]'); if (g) { e.preventDefault(); phase = g.dataset.goto; setPhase(phase); } });
for (const c of ['incidents', 'reports', 'assignments', 'areas', 'log']) store.on(c, () => renderSide(phase));
try { phase = sessionStorage.getItem('emt:phase') || 'esf'; } catch { /* storage unavailable */ }
setPhase(PHASES[phase] ? phase : 'respond');
