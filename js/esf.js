// The toolkit organized by Emergency Support Function: what the work is,
// not what the hazard is. An incident type only decides which ESFs lead and
// the order of the first steps: what to learn first, and what it feeds.
import * as store from './store.js';

/** The 15 federal ESFs (National Response Framework). */
export const ESFS = [
  { n: 1, short: 'Transportation', icon: '🚌' },
  { n: 2, short: 'Communications', icon: '📡' },
  { n: 3, short: 'Public Works and Engineering', icon: '🏗' },
  { n: 4, short: 'Firefighting', icon: '🔥' },
  { n: 5, short: 'Information and Planning', icon: '🅿' },
  { n: 6, short: 'Mass Care, Housing and Human Services', icon: '⛺' },
  { n: 7, short: 'Logistics', icon: '📦' },
  { n: 8, short: 'Public Health and Medical', icon: '⚕' },
  { n: 9, short: 'Search and Rescue', icon: '🔎' },
  { n: 10, short: 'Oil and Hazardous Materials', icon: '☣' },
  { n: 11, short: 'Agriculture and Natural Resources', icon: '🌾' },
  { n: 12, short: 'Energy', icon: '⚡' },
  { n: 13, short: 'Public Safety and Security', icon: '🛡' },
  { n: 14, short: 'Cross-Sector Business and Infrastructure', icon: '🏢' },
  { n: 15, short: 'External Affairs', icon: '📣' },
];
export const esfLabel = (n) => { const e = ESFS.find(x => x.n === n); return e ? `ESF ${n} ${e.short}` : `ESF ${n}`; };

/** Tools, each under the ESFs it serves. `inc` tools take ?incident=. */
export const TOOLS = {
  sa: { label: 'Situational Awareness', href: 'sa.html', icon: '◎', esf: [5, 15] },
  hazards: { label: 'Hazard Awareness', href: 'hazards.html', icon: '⚠', esf: [5, 15] },
  incident: { label: 'Incident', href: 'incident.html', icon: '🧭', esf: [5], inc: true },
  ops: { label: 'Incident Log', href: 'ops.html', icon: '🗂', esf: [5], inc: true },
  planning: { label: 'Planning P', href: 'planning.html', icon: '🅿', esf: [5], inc: true },
  policy: { label: 'Policy Room', href: 'policy.html', icon: '📺', esf: [5], inc: true },
  field: { label: 'Field Reports', href: 'field.html', icon: '📻', esf: [3, 9, 5], inc: true },
  plume: { label: 'Hazmat Plume', href: 'plume.html', icon: '☁', esf: [10], inc: true },
  wildfire: { label: 'Wildland Fire', href: 'wildfire.html', icon: '🔥', esf: [4] },
  wfready: { label: 'Wildland Readiness', href: 'wfready.html', icon: '🔥', esf: [4] },
  wildland: { label: 'Wildland Fire (old page)', href: 'wildland.html', icon: '🔥', esf: [4] },
  declarations: { label: 'Declarations', href: 'declarations.html', icon: '📜', esf: [5] },
  evac: { label: 'Evacuation & Shelter', href: 'evacuation.html', icon: '🚗', esf: [1, 6, 13], inc: true },
  roads: { label: 'Road Closures', href: 'roads.html', icon: '🚧', esf: [1, 3, 13], inc: true },
  transport: { label: 'Transportation', href: 'transport.html', icon: '🚌', esf: [1, 6], inc: true },
  staging: { label: 'Staging', href: 'staging.html', icon: '🅢', esf: [7], inc: true },
  resources: { label: 'Resource Requests', href: 'resources.html', icon: '📦', esf: [7], inc: true },
  inventory: { label: 'Resource Inventory', href: 'inventory.html', icon: '🚛', esf: [4, 7, 13] },
  boards: { label: 'Plays & Boards', href: 'boards.html', icon: '▦', esf: [5], inc: true },
  control: { label: 'Control Room', href: 'control.html', icon: '🖥', esf: [5] },
  sitrep: { label: 'Situation Report', href: 'sitrep.html', icon: '📋', esf: [5], inc: true },
  readiness: { label: 'Readiness & Callouts', href: 'readiness.html', icon: '🧑‍🚒', esf: [4, 5, 7, 9] },
  equipment: { label: 'Equipment & Supplies', href: 'equipment.html', icon: '🧰', esf: [3, 4, 7] },
  costs: { label: 'Costs & Grants', href: 'costs.html', icon: '💲', esf: [5, 7], inc: true },
  daily: { label: 'Daily Operations', href: 'daily.html', icon: '☀', esf: [5] },
  aar: { label: 'After-Action & Improvement', href: 'aar.html', icon: '📝', esf: [5] },
  plans: { label: 'Plans & Reviews', href: 'plans.html', icon: '📚', esf: [5] },
  risk: { label: 'Risk Management', href: 'risk.html', icon: '📊', esf: [5] },
  hira: { label: 'Hazard Analysis (old page)', href: 'hira.html', icon: '⚖', esf: [5] },
  volunteers: { label: 'Volunteers & CERT', href: 'volunteers.html', icon: '🙋', esf: [6, 7, 15] },
  partner: { label: 'Partner View', href: 'partner.html', icon: '🔗', esf: [5, 7] },
  facilities: { label: 'Facilities', href: 'facilities.html', icon: '🏥', esf: [5, 6, 8, 12] },
  structures: { label: 'Structure Inventory', href: 'structures.html', icon: '🏘', esf: [3, 5, 14] },
  intake: { label: 'Public Damage Reports', href: 'intake.html', icon: '📨', esf: [5, 14, 15] },
  agencies: { label: 'Agencies & Sharing', href: 'agencies.html', icon: '🤝', esf: [5, 7] },
  assign: { label: 'Assignments', href: 'ops.html#assign', icon: '🚒', esf: [4, 9, 13], inc: true },
  publicworks: { label: 'Public Works', href: 'publicworks.html', icon: '🏗', esf: [3], inc: true },
  fire: { label: 'Firefighting', href: 'firefighting.html', icon: '🚒', esf: [4], inc: true },
  health: { label: 'Public Health & Medical', href: 'health.html', icon: '⚕️', esf: [8], inc: true },
  sar: { label: 'Search & Rescue', href: 'sar.html', icon: '🆘', esf: [9], inc: true },
  hazmat: { label: 'Oil & Hazmat', href: 'hazmat.html', icon: '☣', esf: [10], inc: true },
  ag: { label: 'Agriculture & Animals', href: 'ag.html', icon: '🌾', esf: [11], inc: true },
  energy: { label: 'Energy', href: 'energy.html', icon: '⚡', esf: [12], inc: true },
  safety: { label: 'Public Safety', href: 'safety.html', icon: '🛡', esf: [13], inc: true },
  business: { label: 'Business & Infrastructure', href: 'business.html', icon: '🏪', esf: [14], inc: true },
  jic: { label: 'Joint Information Center', href: 'jic.html', icon: '📣', esf: [15], inc: true },
  affairs: { label: 'External Affairs', href: 'affairs.html', icon: '📢', esf: [15], inc: true },
  comms: { label: 'Communications', href: 'comms.html', icon: '📡', esf: [2], inc: true },
  messages: { label: 'Messages', href: 'messages.html', icon: '✉', esf: [2] },
  reunify: { label: 'Family Reunification', href: 'reunification.html', icon: '🤝', esf: [6] },
};
export const toolHref = (id, incId) => {
  const t = TOOLS[id]; if (!t) return '#';
  if (!t.inc || !incId) return t.href;
  const [p, h] = t.href.split('#');
  return `${p}?incident=${encodeURIComponent(incId)}${h ? `#${h}` : ''}`;
};

// Steps reuse these definitions. `done` reads the incident's records.
const has = (col, incId, f = () => true) => store.list(col, x => x.incidentId === incId && f(x)).length;
const STEP = {
  sizeHaz: { title: 'Size up the release', esf: 10, tool: 'plume', why: 'Pick the chemical and the release. The model gives the threat area that drives every protective action.', done: (i) => has('areas', i, a => a.source === 'hazmat') },
  release: { title: 'Track the release and notifications', esf: 10, tool: 'hazmat', why: 'Containment, the regulatory calls with report numbers, air monitoring against the limits, hot zone entries on air, and decon.', done: (i) => has('hzreleases', i) },
  animals: { title: 'Pets, livestock and agriculture', esf: 11, tool: 'ag', why: 'Pet shelters next to people shelters, livestock holding, animal calls, and crop and livestock losses for the USDA reports.', done: (i) => has('agsites', i) || has('agcalls', i) || has('agdamage', i) },
  power: { title: 'Power, generators and fuel', esf: 12, tool: 'energy', why: 'Customers out by utility, critical facilities without power or low on generator fuel, the restoration priority list, generators and fuel, and the ERCOT grid.', done: (i) => has('enoutages', i) || has('enfacs', i) || has('engens', i) },
  security: { title: 'Traffic control, security and law enforcement', esf: 13, tool: 'safety', why: 'Traffic and access control points staffed and relieved, re-entry counts, security at shelters and damaged areas, the curfew, and officers on duty against what the posts need.', done: (i) => has('pspoints', i) || has('psunits', i) },
  business: { title: 'Businesses, lifelines and economic impact', esf: 14, tool: 'business', why: 'Which grocery stores, pharmacies, fuel stations and banks are open, water, phone and internet providers out, what businesses offer, supply shortages, and losses toward the SBA declaration.', done: (i) => has('bizsites', i) || has('bizlife', i) },
  sizeFire: { title: 'Size up the fire', esf: 4, tool: 'wildfire', why: 'Fire behavior, spread and the perimeter. Draw what is threatened as an area.', done: (i) => has('areas', i, a => a.source === 'wildfire') },
  inform: { title: 'Keep the public and media informed', esf: 15, tool: 'jic', why: 'The PIO drafts updates, the Policy Group approves and delivers them; media inquiries, rumor control and the briefing schedule.', done: (i) => has('jicmsgs', i, m => m.status === 'released') },
  affairs: { title: 'Officials, community and public inquiries', esf: 15, tool: 'affairs', why: 'Brief elected officials and answer their offices on time, send canvass teams and hold town halls, tally the inquiry line by topic, and watch social media for misinformation to send to rumor control.', done: (i) => has('eacontacts', i) || has('eacalls', i) || has('easocial', i) },
  fireres: { title: 'Fire departments and mutual aid', esf: 4, tool: 'fire', why: 'Which units are committed and which are free, gaps in coverage, mutual aid and TIFMAS requests in and out, water supply and the burn ban.', done: (i) => has('firestatus', i) || has('firemutual', i) },
  medical: { title: 'Hospitals, patients and medical facilities', esf: 8, tool: 'health', why: 'Hospital status and beds, casualty counts and where patients went, nursing homes and dialysis centers, people on power-dependent equipment, and public health actions.', done: (i) => has('hospstatus', i) || has('mciscenes', i) || has('medfacstatus', i) || has('phactions', i) },
  sizeDamage: { title: 'Find out what is damaged', esf: 3, tool: 'field', why: 'Field reports of damage, trapped people and road closures, on the map.', done: (i) => has('reports', i) },
  sizeFlood: { title: 'Size up the flooding', esf: 3, tool: 'field', why: 'Field reports of high water and closed roads. Draw what is flooding or will flood as an area.', done: (i) => has('reports', i) || has('areas', i, a => a.source === 'flood') },
  sizeGen: { title: 'Size up the situation', esf: 5, tool: 'field', why: 'What happened, where, and who is affected.', done: (i) => has('reports', i) || has('log', i) },
  sar: { title: 'Search and rescue', esf: 9, tool: 'sar', why: 'Rescue requests by priority, teams with PAR checks, search sectors with the coverage reached, and structures searched.', done: (i) => has('sarreqs', i) || has('sarteams', i) || has('sarsectors', i) },
  protect: { title: 'Decide protective actions', esf: 13, tool: 'evac', why: 'Which areas evacuate and which shelter in place. Order it, and the order is logged.', done: (i) => has('areas', i, a => a.status === 'ordered' || a.status === 'lifted') },
  evac: { title: 'Evacuation routes and shelters', esf: 6, tool: 'evac', why: 'Exits and traffic control points, and which shelters take how many.', done: (i) => has('areas', i, a => !!a.plan) },
  shelter: { title: 'Open shelters', esf: 6, tool: 'evac', why: 'Shelters for people displaced from damaged homes, with capacity.', done: (i) => has('areas', i, a => !!a.plan) },
  warn: { title: 'Warn the public', esf: 15, tool: 'evac', why: 'Who must act, what to do, where to go, until when. In English and Spanish.', done: (i) => has('log', i, x => x.kind === 'warning') },
  resources: { title: 'Get the resources', esf: 7, tool: 'staging', why: 'Check resources in, stage them, and ask the EOC for what is short.', done: (i) => has('roster', i, r => r.kind === 'resource') },
  roads: { title: 'Track road closures', esf: 1, tool: 'roads', why: 'Every closed and restricted road on the map, with who reported it. Evacuation routing avoids them; road status goes to the EOC and the public.', done: (i) => has('closures', i) },
  transport: { title: 'Move people who cannot leave', esf: 1, tool: 'transport', why: 'Buses and paratransit, pickup points, and ride requests tracked until each person is delivered.', done: (i) => has('rides', i) || has('vehicles', i) },
  comms: { title: 'Check communications', esf: 2, tool: 'comms', why: 'Every system up, degraded or down, with restoration times, and the backup way to talk for each link.', done: (i) => has('commsys', i, s => s.status !== 'unknown') },
  debris: { title: 'Public works damage and debris', esf: 3, tool: 'publicworks', why: 'Damaged public sites with cost estimates against the county threshold, unsafe buildings, and debris sites and loads.', done: (i) => has('pwsites', i) || has('debrisloads', i) || has('pwinsp', i) },
  runplay: { title: 'Run a play', esf: 5, tool: 'boards', why: 'Open the incident already set up: tasks to the positions with due times, the status boards for this hazard, objectives for the Operational Period and a message to the positions that need to know.', done: (i) => has('playruns', i) },
  sitrep: { title: 'Situation report, lifelines and declarations', esf: 5, tool: 'sitrep', why: 'Approve significant events, set each Community Lifeline, compile the ESF reports into the situation report for the period, and track the disaster declaration with its 7-day limit.', done: (i) => has('sitreps', i) || has('declarations', i) },
  plan: { title: 'Plan the next Operational Period', esf: 5, tool: 'planning', why: 'Objectives, the IAP, and the briefing.', done: (i) => has('meetings', i, m => m.status === 'held') },
};
/** Incident types (the Incident Log's list), each with its first steps and lead ESFs. */
export const PLAYBOOKS = {
  Hazmat: { lead: [10, 13, 6, 15], steps: ['sizeHaz', 'runplay', 'release', 'protect', 'medical', 'evac', 'security', 'warn', 'inform', 'affairs', 'resources', 'sitrep', 'plan'] },
  'Wildland fire': { lead: [4, 13, 6, 15], steps: ['sizeFire', 'runplay', 'fireres', 'protect', 'evac', 'security', 'warn', 'inform', 'affairs', 'resources', 'sitrep', 'plan'] },
  Tornado: { lead: [9, 3, 6, 5], steps: ['sizeDamage', 'runplay', 'sar', 'medical', 'power', 'shelter', 'animals', 'security', 'warn', 'inform', 'affairs', 'business', 'debris', 'resources', 'sitrep', 'plan'] },
  'Severe weather': { lead: [3, 9, 6, 5], steps: ['sizeDamage', 'runplay', 'sar', 'medical', 'power', 'shelter', 'animals', 'security', 'warn', 'inform', 'affairs', 'business', 'debris', 'resources', 'sitrep', 'plan'] },
  Flood: { lead: [3, 9, 13, 6], steps: ['sizeFlood', 'runplay', 'roads', 'protect', 'evac', 'security', 'transport', 'warn', 'inform', 'affairs', 'sar', 'medical', 'animals', 'business', 'debris', 'resources', 'sitrep', 'plan'] },
  'Winter storm': { lead: [12, 3, 6, 8], steps: ['sizeGen', 'runplay', 'roads', 'shelter', 'power', 'animals', 'medical', 'warn', 'inform', 'affairs', 'business', 'resources', 'sitrep', 'plan'] },
  'Hurricane / tropical': { lead: [5, 13, 6, 1], steps: ['sizeGen', 'runplay', 'protect', 'evac', 'security', 'transport', 'medical', 'power', 'animals', 'warn', 'inform', 'affairs', 'roads', 'comms', 'business', 'debris', 'resources', 'sitrep', 'plan'] },
  Earthquake: { lead: [9, 3, 6, 8], steps: ['sizeDamage', 'runplay', 'sar', 'medical', 'power', 'shelter', 'animals', 'security', 'comms', 'warn', 'inform', 'affairs', 'business', 'debris', 'resources', 'sitrep', 'plan'] },
  Other: { lead: [5], steps: ['sizeGen', 'runplay', 'protect', 'warn', 'inform', 'affairs', 'resources', 'sitrep', 'plan'] },
};
export const playbookOf = (type) => PLAYBOOKS[type] || PLAYBOOKS.Other;
/** The workflow for an incident: steps with done flags, and the first one not done. */
export function workflowFor(inc) {
  if (!inc) return null;
  const pb = playbookOf(inc.type);
  const steps = pb.steps.map(id => ({ id, ...STEP[id], href: toolHref(STEP[id].tool, inc.id), done: !!STEP[id].done(inc.id) }));
  return { type: inc.type || 'Other', lead: pb.lead, steps, next: steps.find(s => !s.done) || null };
}
/** Compact HTML strip: numbered steps, done ones ticked, the next one highlighted. */
export function workflowHTML(inc, { esc = (s) => s, compact = false } = {}) {
  const w = workflowFor(inc); if (!w) return '';
  return `<nav class="wflow${compact ? ' compact' : ''}" aria-label="${esc(w.type)} workflow"><span class="wft">${esc(w.type)}</span>${w.steps.map((s, k) => `<a class="wfs${s.done ? ' done' : ''}${w.next?.id === s.id ? ' next' : ''}" href="${s.href}" title="${esc(`${esfLabel(s.esf)}. ${s.why}`)}"><b>${s.done ? '✓' : k + 1}</b><span>${esc(s.title)}</span></a>`).join('<span class="wfa" aria-hidden="true">›</span>')}</nav>`;
}
