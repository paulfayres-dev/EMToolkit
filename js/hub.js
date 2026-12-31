// Toolkit home: the Office. Routine work (Prevent, Protect, Prepare) by phase, with a New incident
// button and the open incidents on top. Everything starts with an incident: a new one opens its
// Incident page (incident.html), where the EOC, a JIC or a MAC Group is activated if it needs one.
// The EOC view by position (Policy Group, Command Staff, Sections with their ESFs) is reached from
// the Incident page as index.html?view=eoc&incident=ID.
import * as store from './store.js';
import { esc } from './store.js';
import { mountShell } from './shell.js';
import { ESFS, workflowFor, esfLabel } from './esf.js';
import { LEVELS, current as eocNow, exerciseStatus, levelText, saPeriod } from './eocstatus.js';
import { hm, zoneAbbr } from './when.js';
import { createIncident, summary as actSummary, duration } from './activation.js';
import { INCIDENT_TYPES } from './fieldlib.js';
import { currentUser, setCurrentUser } from './messaging.js';

mountShell({ module: 'home', header: document.querySelector('.hubhead'), brandSel: '.hbrand' });
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

const PHASES = {
  prevent: 'Stop an incident from happening: hazard identification and fire-danger awareness.',
  protect: 'Reduce harm to people and critical sites before something happens.',
  prepare: 'Watch the jurisdiction and plan, train and exercise: the situational awareness map shows the EOC status and anything above normal this Operational Period; know your facilities, shelters and likely scenarios before the call comes.',
};
const EOC_HINT = 'The EOC organized by position: pick your position or ESF and its job aid and tools follow. ESFs sit under the section that directs them.';

// href null = planned, not built yet.
const MODULES = [
  { id: 'sa', esf: [], icon: '◎', title: 'Situational awareness', href: 'sa.html', phases: ['prepare', 'respond', 'recover'], dynamic: true,
    text: 'The EOC status and everything above normal for your jurisdiction this Operational Period, hazards and operations, on one map. One view for the whole EOC and one for each ESF.' },
  { id: 'hazards', esf: [], icon: '⚠', title: 'Hazard awareness', href: 'hazards.html', phases: ['prepare', 'respond', 'recover'], dynamic: true,
    text: 'Every annex hazard for your area on one board, in the source\'s own terms: severe thunderstorms by SPC category, and tornadoes, damaging winds and large hail by their own SPC probabilities; watches, warnings, mesoscale discussions, radar and storm reports; hurricanes, floods and river gauges, winter, heat, high wind, fire weather, earthquakes, tsunamis and volcanoes. One briefing for the EOC.' },
  { id: 'incidents', esf: [5], icon: '🗂', title: 'Incidents', href: 'ops.html', phases: ['respond', 'recover'], dynamic: true,
    text: 'Open incidents and their next step. The Incident log holds the running log, check-in, plan and radio channels.' },
  { id: 'forms', esf: [5], icon: '📄', title: 'ICS forms', href: 'ops.html#forms', phases: ['respond', 'recover'],
    text: 'ICS 201 to 214 and 309 build themselves from the incident log for any Operational Period: preview, print, or the whole IAP packet.' },
  { id: 'assign', esf: [4, 9, 13], icon: '🚒', title: 'Assignments & resources', href: 'ops.html#assign', phases: ['respond'],
    text: 'Send units and teams to open needs, track en route, on scene and complete, and see who is available. Builds the ICS 204.', note: 'In Incident log' },
  { id: 'policy', esf: [5], icon: '📺', title: 'Policy room dashboard', href: 'policy.html', phases: ['respond', 'recover'],
    text: 'The incident at a glance for elected officials on the policy room TV: map, key numbers, resources by Operational Period, state and federal requests, objectives and decisions.' },
  { id: 'boards', esf: [5], icon: '▦', title: 'Plays & Boards', href: 'boards.html', phases: ['prepare', 'respond', 'recover'],
    text: 'Plays that open an incident already set up, with tasks to the positions, status boards, objectives and a message; template packs for hurricanes, floods, winter storms, wildfire, hazmat, tornadoes, COOP, civil unrest, school emergencies and planned events; status boards anyone in the EOC keeps up together; and snapshots that freeze a board or the whole picture for each Operational Period.' },
  { id: 'control', esf: [5], icon: '🖥', title: 'Control Room', href: 'control.html', phases: ['respond', 'recover'],
    text: 'Every open incident side by side, the one needing most attention first: tasks overdue or needing help, events to approve, unstable lifelines, urgent requests and STARs, declarations, protective actions and board rows in red, with the latest log entries across all of them.' },
  { id: 'sitrep', esf: [5], icon: '📋', title: 'Situation Report', href: 'sitrep.html', phases: ['respond', 'recover'],
    text: 'Significant events approved before they go up the chain; the eight FEMA Community Lifelines set stable, stabilizing or unstable with what the boards show; the situation report for each Operational Period compiled from every ESF\'s status, approved and issued; local, Governor and federal declarations with the 7-day limit on a local declaration, a damage summary worksheet and the TDEM-147 officials list.' },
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
  { id: 'roads', esf: [1, 3, 13], icon: '🚧', title: 'Road closures', href: 'roads.html', phases: ['respond'],
    text: 'Every closure, restriction and reopening on a map, with the time, source and who reported it. Road status in plain words for the EOC and the public; evacuation routing avoids closed roads.' },
  { id: 'transport', esf: [1, 6], icon: '🚌', title: 'Transportation', href: 'transport.html', phases: ['respond'],
    text: 'Buses, paratransit and drivers; pickup points; ride requests for people who cannot leave on their own, tracked to delivery; vehicle hours for reimbursement.' },
  { id: 'publicworks', esf: [3], icon: '🏗', title: 'Public works', href: 'publicworks.html', phases: ['respond', 'recover'],
    text: 'Damaged public roads, bridges, buildings and utilities by FEMA Public Assistance category, with cost estimates against the county threshold; building safety placards; debris sites, load tickets and volumes, on a map.' },
  { id: 'health', esf: [8], icon: '⚕️', title: 'Public Health & Medical', href: 'health.html', phases: ['prepare', 'respond', 'recover'],
    text: 'Hospital status and beds from the ESF 8 desk or each hospital liaison, with stale reports flagged; casualty scenes with START triage counts and where every patient went; nursing homes, assisted living and dialysis centers checked in; people on power-dependent equipment as counts; boil water notices, cooling centers, PODs and the fatality count.' },
  { id: 'sar', esf: [9], icon: '🆘', title: 'Search & Rescue', href: 'sar.html', phases: ['respond'],
    text: 'Rescue requests by priority, from calls or field reports, with how many were rescued, assisted or found deceased; teams and task forces with personnel accountability (PAR) checks that turn red when overdue; search sectors drawn on the map with hasty, primary or secondary coverage; structures searched with the FEMA search marking.' },
  { id: 'hazmat', esf: [10], icon: '☣', title: 'Oil & Hazmat', href: 'hazmat.html', phases: ['respond', 'recover', 'prepare'],
    text: 'Each spill or release with containment and the notifications that apply (National Response Center, TCEQ, LEPC, Railroad Commission, PHMSA) with times and report numbers; air monitoring readings against 10% LEL, oxygen limits, AEGLs and your action level, flagged when above a limit outside the threat area; hazmat teams, hot zone entries on an air clock with backup, decon lines with counts; Tier II facilities near a release.' },
  { id: 'ag', esf: [11], icon: '🌾', title: 'Agriculture & Animals', href: 'ag.html', phases: ['respond', 'recover', 'prepare'],
    text: 'Pet shelters next to people shelters with animals by tag number (no owner names), livestock holding sites with head by species; animal calls from pets left behind to cattle on the road; crop, pasture, livestock, fence and barn losses for the FSA and AgriLife reports with any crop at 30% loss called out; D-SNAP and food sites, animal and plant disease, quarantines, and natural and cultural resources damaged.' },
  { id: 'energy', esf: [12], icon: '⚡', title: 'Energy', href: 'energy.html', phases: ['respond', 'recover', 'prepare'],
    text: 'Customers without power by utility over time with restoration estimates and a trend; hospitals, water plants, 911, shelters, nursing homes and cell sites on utility, generator or no power, with hours of fuel and the restoration priority list for the utility; generators with a fuel countdown; fuel stocks, stations and orders; gas leaks, pipeline incidents and the ERCOT grid condition.' },
  { id: 'safety', esf: [13], icon: '🛡', title: 'Public Safety', href: 'safety.html', phases: ['respond', 'recover'],
    text: 'Traffic control and access control points with the agency staffing each, officers needed and assigned, and a relief clock for each shift; re-entry rules at each access point with counts of residents, contractors and utility crews let in and people turned away; security posts at shelters, PODs and damaged areas, and patrol zones; the curfew with hours, area and order number; security incidents counted by kind; and law enforcement agencies, mutual aid and state requests against what the posts need.' },
  { id: 'business', esf: [14], icon: '🏪', title: 'Business & Infrastructure', href: 'business.html', phases: ['respond', 'recover'],
    text: 'Grocery stores, pharmacies, fuel stations, hardware stores, banks and child care open, limited or closed with what each needs to reopen; water, wastewater, phone, 911, cell, internet, broadcast, rail and pipeline lifelines by provider with customers out and restoration times; business contacts, offers of help and supply chain shortages; and business losses, employees affected and the SBA physical and economic injury declaration counts.' },
  { id: 'inventory', esf: [4, 7, 13], icon: '🚛', title: 'Resource Inventory', href: 'inventory.html', phases: ['prepare', 'respond'],
    text: 'Shared across agencies, with sign-in: each department keeps its apparatus (NWCG engine types, tenders, dozers, aircraft), equipment, capabilities, staffing and people with qualifications and red cards. Agencies with a signed sharing agreement see what is available now for mutual aid and whether the county can fill a wildland engine strike team; people show to them only as counts.' },
  { id: 'readiness', esf: [4, 5, 7, 9], icon: '🧑‍🚒', title: 'Readiness & Callouts', href: 'readiness.html', phases: ['prepare', 'respond'],
    text: 'Shared within your agency, with sign-in: qualification dates with reminders and the qualifications each group must hold; on-call shifts with minimum staffing checked a week ahead; training and exercise attendance with hours, where approval grants the qualification; callouts to groups, qualifications or who is on call, with answers, escalation and text, email and call links; and opt-in live location while the page is open.' },
  { id: 'equipment', esf: [3, 4, 7], icon: '🧰', title: 'Equipment & Supplies', href: 'equipment.html', phases: ['prepare', 'respond'],
    text: 'Shared within your agency, with sign-in: inspection checklists on a schedule with due and overdue items, repairs with cost and out-of-service, kits and what is in them, warranty dates, supplies with lots, expiry and minimum stock, and barcode, QR and NFC lookup with printable labels.' },
  { id: 'agencies', esf: [5, 7], icon: '🤝', title: 'Agencies & Sharing', href: 'agencies.html', phases: ['prepare'],
    text: 'Sign in by emailed link; agency members and roles; invitations; resource sharing agreements that one agency proposes and signs and the other signs or declines, with the signed text, names, times and an audit trail of every change.' },
  { id: 'fire', esf: [4], icon: '🚒', title: 'Firefighting', href: 'firefighting.html', phases: ['respond', 'prepare'],
    text: 'Every fire department and ESD with its units as available, committed, on mutual aid or out of service, and gaps in coverage; mutual aid and TIFMAS requests in and out with times for reimbursement; the burn ban, fire danger and the live fire weather outlook; hydrants out and fill sites on a map.' },
  { id: 'jic', esf: [15], icon: '📣', title: 'Joint Information Center', href: 'jic.html', phases: ['prepare', 'respond', 'recover'],
    text: 'Public messages drafted by the PIO and approved and delivered by the Policy Group, with every version and decision kept; media inquiries with deadlines; rumor control from verified facts; press conferences and briefings with speakers and talking points.' },
  { id: 'affairs', esf: [15], icon: '📢', title: 'External Affairs', href: 'affairs.html', phases: ['prepare', 'respond', 'recover'],
    text: 'Elected officials on a roster with staff contacts, who has been briefed and what they were told, inquiries and requests from their offices with a due time, and visits; canvassing, town halls and booths with doors, people reached, languages, concerns heard and follow-ups owed, on a map; the public inquiry line tallied by topic with one tap a call, topics rising, and questions that need an approved answer; and social media posts by platform, topic, tone and reach, with misinformation sent to rumor control.' },
  { id: 'comms', esf: [2], icon: '📡', title: 'Communications', href: 'comms.html', phases: ['respond', 'recover'],
    text: 'Every system the EOC depends on (radio, 911, phones, cellular, internet, alerting, amateur radio, satellite) as up, degraded or down, with tickets and restoration times; a PACE plan for each link; radios and phones handed out; a status summary for the briefing.' },
  { id: 'evac', esf: [1, 6, 13], icon: '🚗', title: 'Evacuation & shelter', href: 'evacuation.html', phases: ['respond', 'prepare'],
    text: 'Protective action areas for any incident: order and lift evacuations and shelter in place, plan exits, traffic control points and shelters on real roads, and warn the public.' },
  { id: 'fac', esf: [6, 8], icon: '🏫', title: 'Critical facilities & shelters', href: 'plume.html?open=facilities', phases: ['prepare', 'protect', 'respond'],
    text: 'Schools, hospitals, nursing homes, utilities, shelters with capacity, and STEAR registrants. Feeds the ICS 206 hospital list and the Field reports map.' },
  { id: 'wildfire', esf: [4], icon: '🔥', title: 'Wildland fire', href: 'wildfire.html', phases: ['protect', 'prepare', 'respond'],
    text: 'Fire weather and danger for a county or point, red flag status, the response plan category, KBDI, active wildfires, the area scan, and critical facilities and structures exposed near a fire.' },
  { id: 'wfready', esf: [4], icon: '🔥', title: 'Wildland readiness', href: 'wfready.html', phases: ['prepare', 'respond'],
    text: 'The county wildland fire morning: fire weather and the plan category, units in and out of service by department, staffing, who has not checked in, the morning checklist and pre-staging, daily department check-in links, and starting an incident from today.' },
  { id: 'briefings', esf: [4, 5, 15], icon: '✉', title: 'Briefings', href: 'briefings.html', phases: ['prevent', 'prepare', 'respond'],
    text: 'Burn ban updates, the daily Fire Weather Analysis, red flag and response notices, and the bilingual burn ban flyer for departments, dispatch, precincts and partners, as email files, in-system messages or shared bulletins.' },
  { id: 'declarations', esf: [5], icon: '📜', title: 'Declarations', href: 'declarations.html', phases: ['prevent', 'respond', 'recover'],
    text: 'Local disaster declarations (Government Code 418.108) for every hazard with the seven-day and fireworks 60-hour clocks, continuation, termination, filing and publicity; burn ban and fireworks orders from Fire Marshal draft through county attorney review and court adoption.' },
  { id: 'exer', esf: [], icon: '🎯', title: 'Exercises', href: './?new=1&exercise=1', phases: ['prepare'],
    text: 'Run a tabletop or functional exercise with the real tools. Everything it produces is stamped EXERCISE, from the log to every ICS form.', note: 'Starts an exercise incident' },
  { id: 'scen', esf: [10], icon: '🧪', title: 'Hazmat scenarios', href: 'plume.html', phases: ['prepare'],
    text: 'Build and save release scenarios for exercises and planning.', note: 'In Hazmat plume' },
  { id: 'pda', esf: [3, 14], icon: '🏚', title: 'Damage assessment', href: 'field.html', phases: ['recover'],
    text: 'Structures by FEMA damage level from damage-assessment teams; totals roll into the situation summary and ICS 209.', note: 'In Field reports' },
  { id: 'reunify', esf: [6], icon: '🤝', title: 'Family reunification', href: 'reunification.html', planned: true, phases: ['prepare', 'respond', 'recover'],
    text: 'Reunification centers: open a center, take in people who were separated and families looking for them, match, verify ID and authorization, and record every release.' },
  { id: 'tasks', esf: [], icon: '☑', title: 'Tasks', href: 'tasks.html', phases: [], text: 'Give, receive, delegate and follow up: Policy Group to EOC Director, Director to sections, chiefs to their people, as many levels as needed. Search the board; the level above is told when each is done.' },
  { id: 'costs', esf: [5, 7], icon: '💲', title: 'Costs & Grants', href: 'costs.html', phases: ['respond', 'recover', 'prepare'], text: 'Incident costs by FEMA Public Assistance category: force account labor and equipment hours with rates, materials, contracts and mutual aid, by Operational Period, with the federal and local shares; resource requests with a cost brought in once each. Grant awards with spending, local match, time used and reports due, with warnings when spending or match falls behind.' },
  { id: 'shelterops', esf: [6], icon: '🏠', title: 'Shelter operations', href: null, phases: ['respond', 'recover'], text: 'Live shelter population, capacity, pets and access-and-functional-needs counts.' },
  { id: 'risk', esf: [5], icon: '📊', title: 'Risk Management', href: 'risk.html', phases: ['prevent', 'protect', 'prepare', 'recover'],
    text: 'The whole risk cycle for any agency (emergency management, fire, law enforcement, a business or an insurer): a hazard inventory with frequency from the Incident Log, findings or the FEMA National Risk Index; likelihood x consequence with the worst impact type shown; tolerability regions with ALARP; treatment with the hierarchy of controls, the 5 E\'s and a bow-tie; and findings from investigations, inspections and after-action reports that flag risks for review.' },
  { id: 'hira', esf: [5], icon: '⚖', title: 'Hazard Analysis (old page)', href: 'hira.html', phases: ['prevent', 'protect', 'prepare'],
    text: 'Score each hazard for probability, impact on people, property and operations, and how ready the county is, with the relative risk and the method shown. The county\'s own incident counts by hazard and year sit next to each score; the top hazards point to the plays and exercise scenarios to practice.' },
  { id: 'plans', esf: [5], icon: '📚', title: 'Plans & Reviews', href: 'plans.html', phases: ['prepare', 'protect', 'recover'],
    text: 'Shared within your agency, with sign-in: the EOP, annexes, continuity plans, building plans and SOPs, each with an owner, approval, version history and a review date (every six months unless you change it); continuity details with essential functions, recovery times, alternate sites, succession and delegations; committee and LEPC meetings with agenda, attendance, minutes and follow-up actions.' },
  { id: 'aar', esf: [5], icon: '📝', title: 'After-Action & Improvement', href: 'aar.html', phases: ['recover', 'prepare'],
    text: 'Shared within your agency, with sign-in: an after-action report for an incident or exercise with its timeline built from the Incident Log, messages, requests, tasks and decisions; strengths and areas for improvement by core capability; and an improvement plan of corrective actions with owners, due dates and the plan each one changes, with overdue items flagged.' },
  { id: 'daily', esf: [5], icon: '☀', title: 'Daily Operations', href: 'daily.html', phases: ['prepare', 'respond'],
    text: 'The EOC on a normal day: weather and hazard levels, equipment checks due, the EOC sign-in sheet, the county event calendar and the daily log, with one button that turns a daily item into an incident and carries its log entries over.' },
  { id: 'volunteers', esf: [6, 7, 15], icon: '🙋', title: 'Volunteers & CERT', href: 'volunteers.html', phases: ['prepare', 'respond', 'recover'],
    text: 'Shared within your agency, with sign-in: CERT and other volunteers with their status, background check and credentials, training from Readiness, deployment by callout, and hours by day and incident that approve into donated-resource value for Costs & Grants.' },
  { id: 'structures', esf: [3, 5, 14], icon: '🏘', title: 'Structure Inventory', href: 'structures.html', phases: ['prepare', 'recover'],
    text: 'Every structure in the county from the appraisal district\'s GIS export, with address, improvement value, year built and use, so damage assessors pick a structure and Field fills in the rest. Owner names are dropped on import and never stored. Kept on this device, and shared within your agency with sign-in.' },
  { id: 'intake', esf: [5, 14, 15], icon: '📨', title: 'Public Damage Reports', href: 'intake.html', phases: ['respond', 'recover'],
    text: 'Shared within your agency, with sign-in: open a public form residents use to report damage to their home or business, share its link and QR code, and triage what comes in. Send a report to Field for a team to check. Callback numbers stay out of lists and exports.' },
  { id: 'partner', esf: [5, 7], icon: '🔗', title: 'Partner View', href: 'partner.html', phases: ['respond', 'recover'],
    text: 'For partner organizations, with sign-in: what the EOC chooses to publish (situation summary, map points and links) and a place to send requests. Partners see nothing else; the EOC answers requests and copies them into Resource Requests.' },
];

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
/** The Office: New incident, and the open incidents with what is active for each. */
function officeHTML() {
  const open = store.list('incidents', i => i.status !== 'closed').sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  const row = (i) => {
    const sum = actSummary(i.id), start = Date.parse(i.startedAt || i.createdAt);
    return `<a class="oinc${i.exercise ? ' isex' : ''}" href="incident.html?incident=${encodeURIComponent(i.id)}">
      <span class="on">${i.exercise ? '<span class="ex">EX</span>' : ''}${esc(i.name || 'Untitled incident')}</span>
      <span class="om">${esc(i.type || 'Other')} · ${esc(duration(Date.now() - start))}${i.phase === 'recovery' ? ' · Recovery' : ''}</span>
      ${sum ? `<span class="oc">${sum.split(' · ').map(x => `<b>${esc(x)}</b>`).join('')}</span>` : '<span class="oc none">Nothing activated</span>'}</a>`;
  };
  return `<div class="ohead"><div><h2>Office</h2><p class="phasehint">Routine work: prevention, protection and preparedness. When something happens, start an incident.</p></div>
      <button class="primary onew" data-newinc>+ New incident</button></div>
    ${open.length ? `<div class="olist">${open.slice(0, 8).map(row).join('')}</div>${open.length > 8 ? `<p class="hint">${open.length - 8} more open in the <a href="ops.html">Incident Log</a>.</p>` : ''}` : '<p class="hint onone">No open incidents.</p>'}
    <p class="hint olinks"><a href="ops.html">Incident Log</a> · <a href="control.html">Control Room</a> · <a href="./?view=eoc">EOC view by position</a></p>`;
}
const viewEoc = () => new URLSearchParams(location.search).get('view') === 'eoc';
function setPhase(p) {
  const eoc = p === 'eoc';
  $$('[data-phase]').forEach(b => { const on = !eoc && b.dataset.phase === p; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
  const incId = new URLSearchParams(location.search).get('incident'), inc = eoc && incId ? store.get('incidents', incId) : null;
  $('#office').classList.toggle('hidden', eoc);
  if (!eoc) $('#office').innerHTML = officeHTML();
  $('#phaseTitle').innerHTML = eoc ? `EOC view${inc ? `: ${inc.exercise ? '<span class="ex">EX</span> ' : ''}${esc(inc.name)}` : ''}` : p[0].toUpperCase() + p.slice(1);
  $('#phaseHint').innerHTML = eoc ? `${esc(EOC_HINT)} ${inc ? `<a href="incident.html?incident=${encodeURIComponent(inc.id)}">← Back to the Incident page</a>` : '<a href="./">← Office</a>'}` : esc(PHASES[p]);
  $('#cards').classList.toggle('esfmode', eoc);
  document.body.classList.toggle('esfon', eoc);
  document.body.classList.toggle('esfshut', eoc && !esfOpen);
  setHeaderH();
  if (eoc) $('#cards').innerHTML = esfView();
  else {
    const ms = MODULES.filter(m => m.phases.includes(p)).sort((a, b) => (b.id === 'sa') - (a.id === 'sa') || (b.id === 'incidents') - (a.id === 'incidents') || (!a.href || !!a.planned) - (!b.href || !!b.planned));
    $('#cards').innerHTML = ms.map(m => cardHTML(m)).join('');
    try { sessionStorage.setItem('emt:phase', p); } catch { /* storage unavailable */ }
  }
}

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
let phase = 'prepare';
$$('[data-phase]').forEach(b => b.addEventListener('click', () => {
  phase = b.dataset.phase;
  if (viewEoc()) history.replaceState(null, '', location.pathname);
  setPhase(phase);
}));
$('#cards').addEventListener('click', (e) => {
  if (e.target.closest('.esftog')) { esfOpen = !esfOpen; try { localStorage.setItem('emt:esfOpen', esfOpen ? '1' : '0'); } catch { /* storage unavailable */ } setPhase('eoc'); return; }
  const b = e.target.closest('[data-sel]'); if (!b) return;
  rrSel = b.dataset.sel; try { localStorage.setItem('emt:rrSel', rrSel); } catch { /* storage unavailable */ }
  if (matchMedia('(max-width: 960px)').matches) esfOpen = false;
  setPhase('eoc');
});
const cur = () => (viewEoc() ? 'eoc' : phase);
for (const c of ['incidents', 'reports', 'assignments', 'areas', 'log', 'eocstatus', 'activations']) store.on(c, () => { if ($('#newInc').classList.contains('hidden')) setPhase(cur()); });
try { phase = sessionStorage.getItem('emt:phase') || 'prepare'; } catch { /* storage unavailable */ }
if (!PHASES[phase]) phase = 'prepare';
setPhase(cur());
setInterval(() => { if (!viewEoc() && $('#newInc').classList.contains('hidden')) $('#office').innerHTML = officeHTML(); }, 60000);
{ const q = new URLSearchParams(location.search); if (q.get('new') === '1') { openNew(q.get('exercise') === '1'); history.replaceState(null, '', location.pathname); } }
