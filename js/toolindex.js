// The list of every tool in the toolkit, in one place: the home page's
// All tools panel, the Tools index page (tools.html) and the EOC view by
// position (index.html?view=eoc) all read it. Pure: no DOM, no storage.
//
// Each tool: id, icon, title, href (null = planned, not built yet), area
// (one of AREAS), short (one line of plain words, shown in lists), text
// (the long description, used for search and on the EOC view cards),
// keywords (plain words people might type), esf (the ESFs it serves, for
// the EOC view), note (where it lives when it is part of another page).

export const AREAS = [
  { k: 'today', label: 'Today' },
  { k: 'incidents', label: 'Incidents' },
  { k: 'prepare', label: 'Prepare' },
  { k: 'resources', label: 'Resources' },
  { k: 'public', label: 'Public and partners' },
  { k: 'admin', label: 'Admin' },
];
export const areaLabel = (k) => AREAS.find(a => a.k === k)?.label || '';

export const TOOLS = [
  // ── Today ──
  { id: 'daily', area: 'today', esf: [5], icon: '☀', title: 'Daily Operations', href: 'daily.html', short: 'The EOC on a normal day: weather, checks due, sign-in and the daily log',
    keywords: 'normal day, daily log, sign in, calendar',
    text: 'The EOC on a normal day: weather and hazard levels, equipment checks due, the EOC sign-in sheet, the county event calendar and the daily log, with one button that turns a daily item into an incident and carries its log entries over.' },
  { id: 'hazards', area: 'today', esf: [], icon: '⚠', title: 'Hazard awareness', href: 'hazards.html', short: 'Watches, warnings and outlooks for your area on one board',
    keywords: 'weather, warnings, watches, nws, spc, red flag, tornado, flood, storm, alerts',
    text: 'Every annex hazard for your area on one board, in the source\'s own terms: severe thunderstorms by SPC category, and tornadoes, damaging winds and large hail by their own SPC probabilities; watches, warnings, mesoscale discussions, radar and storm reports; hurricanes, floods and river gauges, winter, heat, high wind, fire weather, earthquakes, tsunamis and volcanoes. One briefing for the EOC.' },
  { id: 'sa', area: 'today', esf: [], icon: '◎', title: 'Situational awareness', href: 'sa.html', short: 'The EOC status and everything above normal, on one map',
    keywords: 'map, common operating picture, cop, eoc level, dashboard',
    text: 'The EOC status and everything above normal for your jurisdiction this Operational Period, hazards and operations, on one map. One view for the whole EOC and one for each ESF.' },
  { id: 'wfready', area: 'today', esf: [4], icon: '🔥', title: 'Wildland readiness', href: 'wfready.html', short: 'The wildland fire morning: plan category, units and department check-ins',
    keywords: 'morning, check in, departments, units in service, pre-stage, fire marshal',
    text: 'The county wildland fire morning: fire weather and the plan category, units in and out of service by department, staffing, who has not checked in, the morning checklist and pre-staging, daily department check-in links, and starting an incident from today.' },
  { id: 'wildfire', area: 'today', esf: [4], icon: '🔥', title: 'Wildland fire', href: 'wildfire.html', short: 'Fire weather, fire danger, red flag status and the plan category',
    keywords: 'fire weather, fire danger, red flag, kbdi, nfdrs, grass fire, brush fire',
    text: 'Fire weather and danger for a county or point, red flag status, the response plan category, KBDI, active wildfires, the area scan, and critical facilities and structures exposed near a fire.' },
  { id: 'briefings', area: 'today', esf: [4, 5, 15], icon: '✉', title: 'Briefings', href: 'briefings.html', short: 'Burn ban updates, fire weather and red flag notices to send out',
    keywords: 'send, notice, email, flyer, red flag briefing, fire weather analysis',
    text: 'Burn ban updates, the daily Fire Weather Analysis, red flag and response notices, and the bilingual burn ban flyer for departments, dispatch, precincts and partners, as email files, in-system messages or shared bulletins.' },
  { id: 'tasks', area: 'today', esf: [], icon: '☑', title: 'Tasks', href: 'tasks.html', short: 'Give, receive and follow up on tasks, at any level',
    keywords: 'to do, assign, assigned to me, follow up, delegate',
    text: 'Give, receive, delegate and follow up: Policy Group to EOC Director, Director to sections, chiefs to their people, as many levels as needed. Search the board; the level above is told when each is done.' },
  { id: 'messages', area: 'today', esf: [], icon: '✉', title: 'Messages', href: 'messages.html', short: 'Messages to and from people and positions in the toolkit',
    keywords: 'inbox, mail, chat, unread',
    text: 'In-app messages to people, positions and groups, with threads and unread counts.' },
  { id: 'activity', area: 'today', esf: [], icon: '✎', title: 'My Activity', href: 'activity.html', short: 'Your own log of calls, emails and meetings, with your ICS 214',
    keywords: 'activity log, ics 214, calls, quick add',
    text: 'Your Activity Log: calls, emails, meetings and posts for any dates, with your ICS 214.' },

  // ── Incidents ──
  { id: 'incidents', area: 'incidents', esf: [5], icon: '🗂', title: 'Incident Log', href: 'ops.html', short: 'Open incidents with their running log, check-in, plan and radio channels',
    keywords: 'incidents, log, open incident, check in',
    text: 'Open incidents and their next step. The Incident Log holds the running log, check-in, plan and radio channels.' },
  { id: 'eocview', area: 'incidents', esf: [], icon: '🏛', title: 'EOC view by position', href: './?view=eoc', short: 'Pick your EOC position or ESF and see its job aid and tools',
    keywords: 'esf, position, section, policy group, command staff, job aid',
    text: 'The EOC organized by position: pick your position or ESF and its job aid and tools follow. ESFs sit under the section that directs them.' },
  { id: 'control', area: 'incidents', esf: [5], icon: '🖥', title: 'Control Room', href: 'control.html', short: 'Every open incident side by side, the one needing most attention first',
    keywords: 'overview, all incidents, wall, dashboard',
    text: 'Every open incident side by side, the one needing most attention first: tasks overdue or needing help, events to approve, unstable lifelines, urgent requests and STARs, declarations, protective actions and board rows in red, with the latest log entries across all of them.' },
  { id: 'forms', area: 'incidents', esf: [5], icon: '📄', title: 'ICS forms', href: 'ops.html#forms', short: 'ICS 201 to 214 and 309, built from the Incident Log', note: 'In Incident Log',
    keywords: 'iap, 201, 202, 204, 205, 206, 213, 214, print',
    text: 'ICS 201 to 214 and 309 build themselves from the incident log for any Operational Period: preview, print, or the whole IAP packet.' },
  { id: 'assign', area: 'incidents', esf: [4, 9, 13], icon: '🚒', title: 'Assignments & resources', href: 'ops.html#assign', short: 'Send units and teams to open needs and track them', note: 'In Incident Log',
    keywords: 'assign, dispatch, units, 204',
    text: 'Send units and teams to open needs, track en route, on scene and complete, and see who is available. Builds the ICS 204.' },
  { id: 'staging', area: 'incidents', esf: [7], icon: '🅢', title: 'Check-in and staging', href: 'staging.html', short: 'Check resources in and fill what Operations asks for',
    keywords: 'check in, arrive, outside units, staging area, par, accountability',
    text: 'Check resources in, with optional NIMS / NWCG and TIFMAS typing checklists. Staging sees everything available, fills what Operations asks for, and asks the EOC for the rest.' },
  { id: 'requests', area: 'incidents', esf: [7], icon: '📦', title: 'Resource requests', href: 'resources.html', short: 'Request, approve and track outside resources, with the ICS 213RR',
    keywords: 'order, star, mutual aid, 213rr, need help',
    text: 'Request, approve and order outside resources: local, mutual aid, regional, then a STAR to the state. Track them to arrival and release. Each prints as an ICS 213RR.' },
  { id: 'field', area: 'incidents', esf: [3, 9, 5], icon: '📻', title: 'Field reports', href: 'field.html', short: 'Log calls, radio traffic and spotter reports, and see them on a map',
    keywords: 'report, 911, radio, spotter, damage, report something',
    text: 'Log 911 calls, responder and amateur radio traffic and spotter reports. See damage areas, estimated tornado tracks and open needs on a map.' },
  { id: 'pda', area: 'incidents', esf: [3, 14], icon: '🏚', title: 'Damage assessment', href: 'field.html', short: 'Structures by FEMA damage level, rolled into the ICS 209', note: 'In Field reports',
    keywords: 'damage, pda, ida, assessment',
    text: 'Structures by FEMA damage level from damage-assessment teams; totals roll into the situation summary and ICS 209.' },
  { id: 'sitrep', area: 'incidents', esf: [5], icon: '📋', title: 'Situation Report', href: 'sitrep.html', short: 'Significant events, lifelines and the sitrep for each Operational Period',
    keywords: 'sitrep, lifelines, significant events, report up the chain',
    text: 'Significant events approved before they go up the chain; the eight FEMA Community Lifelines set stable, stabilizing or unstable with what the boards show; the situation report for each Operational Period compiled from every ESF\'s status, approved and issued; local, Governor and federal declarations with the 7-day limit on a local declaration, a damage summary worksheet and the TDEM-147 officials list.' },
  { id: 'planningp', area: 'incidents', esf: [5], icon: '🅿', title: 'Planning P and meetings', href: 'planning.html', short: 'The planning cycle: each meeting with agenda, notes and IAP approval',
    keywords: 'iap, planning meeting, tactics, briefing, operational period',
    text: 'Walk the EOC through the planning cycle: each meeting scheduled from the Operational Period, with its agenda, who attends from the org chart, notes, decisions and IAP approval.' },
  { id: 'boards', area: 'incidents', esf: [5], icon: '▦', title: 'Plays & Boards', href: 'boards.html', short: 'Plays that set up an incident, and status boards everyone keeps up',
    keywords: 'play, template, status board, snapshot',
    text: 'Plays that open an incident already set up, with tasks to the positions, status boards, objectives and a message; template packs for hurricanes, floods, winter storms, wildfire, hazmat, tornadoes, COOP, civil unrest, school emergencies and planned events; status boards anyone in the EOC keeps up together; and snapshots that freeze a board or the whole picture for each Operational Period.' },
  { id: 'policy', area: 'incidents', esf: [5], icon: '📺', title: 'Policy room dashboard', href: 'policy.html', short: 'The incident at a glance for elected officials on the policy room TV',
    keywords: 'elected officials, judge, tv, policy group',
    text: 'The incident at a glance for elected officials on the policy room TV: map, key numbers, resources by Operational Period, state and federal requests, objectives and decisions.' },
  { id: 'evac', area: 'incidents', esf: [1, 6, 13], icon: '🚗', title: 'Evacuation & shelter', href: 'evacuation.html', short: 'Order and lift evacuations and shelter in place, on real roads',
    keywords: 'evacuate, shelter in place, protective action, traffic control',
    text: 'Protective action areas for any incident: order and lift evacuations and shelter in place, plan exits, traffic control points and shelters on real roads, and warn the public.' },
  { id: 'roads', area: 'incidents', esf: [1, 3, 13], icon: '🚧', title: 'Road closures', href: 'roads.html', short: 'Closures, restrictions and reopenings on a map',
    keywords: 'road closed, low water crossing, barricade, detour',
    text: 'Every closure, restriction and reopening on a map, with the time, source and who reported it. Road status in plain words for the EOC and the public; evacuation routing avoids closed roads.' },
  { id: 'plume', area: 'incidents', esf: [10], icon: '☁', title: 'Hazmat plume', href: 'plume.html', short: 'Threat zones for a chemical release, with live weather and the ERG',
    keywords: 'chemical, release, erg, aegl, toxic, gas leak, model',
    text: 'Toxic, fire and explosion threat zones for chemical releases with live weather, terrain and buildings. ERG lookup, AEGL/ERPG levels and indoor exposure.' },
  { id: 'hazmat', area: 'incidents', esf: [10], icon: '☣', title: 'Oil & Hazmat', href: 'hazmat.html', short: 'Spills and releases with notifications, air monitoring and decon',
    keywords: 'spill, nrc, notifications, air monitoring, decon, tier ii',
    text: 'Each spill or release with containment and the notifications that apply (National Response Center, TCEQ, LEPC, Railroad Commission, PHMSA) with times and report numbers; air monitoring readings against 10% LEL, oxygen limits, AEGLs and your action level, flagged when above a limit outside the threat area; hazmat teams, hot zone entries on an air clock with backup, decon lines with counts; Tier II facilities near a release.' },
  { id: 'sar', area: 'incidents', esf: [9], icon: '🆘', title: 'Search & Rescue', href: 'sar.html', short: 'Rescue requests, teams with PAR checks, and search sectors',
    keywords: 'rescue, swift water, par, search, missing',
    text: 'Rescue requests by priority, from calls or field reports, with how many were rescued, assisted or found deceased; teams and task forces with personnel accountability (PAR) checks that turn red when overdue; search sectors drawn on the map with hasty, primary or secondary coverage; structures searched with the FEMA search marking.' },
  { id: 'health', area: 'incidents', esf: [8], icon: '⚕️', title: 'Public Health & Medical', href: 'health.html', short: 'Hospitals, casualties, care facilities, cooling centers and PODs',
    keywords: 'hospital, triage, cooling center, warming center, boil water, pod',
    text: 'Hospital status and beds from the ESF 8 desk or each hospital liaison, with stale reports flagged; casualty scenes with START triage counts and where every patient went; nursing homes, assisted living and dialysis centers checked in; people on power-dependent equipment as counts; boil water notices, cooling centers, PODs and the fatality count.' },
  { id: 'safety', area: 'incidents', esf: [13], icon: '🛡', title: 'Public Safety', href: 'safety.html', short: 'Traffic and access control points, security posts and curfews',
    keywords: 'law enforcement, curfew, access control, re-entry, security',
    text: 'Traffic control and access control points with the agency staffing each, officers needed and assigned, and a relief clock for each shift; re-entry rules at each access point with counts of residents, contractors and utility crews let in and people turned away; security posts at shelters, PODs and damaged areas, and patrol zones; the curfew with hours, area and order number; security incidents counted by kind; and law enforcement agencies, mutual aid and state requests against what the posts need.' },
  { id: 'costs', area: 'incidents', esf: [5, 7], icon: '💲', title: 'Costs & Grants', href: 'costs.html', short: 'Incident costs by FEMA category, and grants with match and reports due',
    keywords: 'reimbursement, fema pa, force account, grant, money',
    text: 'Incident costs by FEMA Public Assistance category: force account labor and equipment hours with rates, materials, contracts and mutual aid, by Operational Period, with the federal and local shares; resource requests with a cost brought in once each. Grant awards with spending, local match, time used and reports due, with warnings when spending or match falls behind.' },
  { id: 'shelterops', area: 'incidents', esf: [6], icon: '🏠', title: 'Shelter operations', href: null, short: 'Live shelter population, capacity, pets and access needs',
    keywords: 'shelter, population, capacity',
    text: 'Live shelter population, capacity, pets and access-and-functional-needs counts.' },

  // ── Prepare ──
  { id: 'risk', area: 'prepare', esf: [5], icon: '📊', title: 'Risk Management', href: 'risk.html', short: 'Hazard register, likelihood and consequence, controls and reviews due',
    keywords: 'risk register, hira, hazard analysis, mitigation, review',
    text: 'The whole risk cycle for any agency (emergency management, fire, law enforcement, a business or an insurer): a hazard inventory with frequency from the Incident Log, findings or the FEMA National Risk Index; likelihood x consequence with the worst impact type shown; tolerability regions with ALARP; treatment with the hierarchy of controls, the 5 E\'s and a bow-tie; and findings from investigations, inspections and after-action reports that flag risks for review.' },
  { id: 'hira', area: 'prepare', esf: [5], icon: '⚖', title: 'Hazard Analysis (old page)', href: 'hira.html', short: 'The earlier hazard scoring page, kept while Risk Management takes over',
    keywords: 'hira, hazard score',
    text: 'Score each hazard for probability, impact on people, property and operations, and how ready the county is, with the relative risk and the method shown. The county\'s own incident counts by hazard and year sit next to each score; the top hazards point to the plays and exercise scenarios to practice.' },
  { id: 'plans', area: 'prepare', esf: [5], icon: '📚', title: 'Plans & Reviews', href: 'plans.html', short: 'EOP, annexes, continuity plans and SOPs, with review dates',
    keywords: 'eop, annex, coop, sop, lepc, plan review',
    text: 'Shared within your agency, with sign-in: the EOP, annexes, continuity plans, building plans and SOPs, each with an owner, approval, version history and a review date (every six months unless you change it); continuity details with essential functions, recovery times, alternate sites, succession and delegations; committee and LEPC meetings with agenda, attendance, minutes and follow-up actions.' },
  { id: 'declarations', area: 'prepare', esf: [5], icon: '📜', title: 'Declarations', href: 'declarations.html', short: 'Local disaster declarations, burn bans and fireworks orders',
    keywords: 'burn ban, disaster declaration, fireworks, order, commissioners court',
    text: 'Local disaster declarations (Government Code 418.108) for every hazard with the seven-day and fireworks 60-hour clocks, continuation, termination, filing and publicity; burn ban and fireworks orders from Fire Marshal draft through county attorney review and court adoption.' },
  { id: 'readiness', area: 'prepare', esf: [4, 5, 7, 9], icon: '🧑‍🚒', title: 'Readiness & Callouts', href: 'readiness.html', short: 'Qualifications, on-call shifts, training hours and callouts',
    keywords: 'qualifications, red card, training, on call, callout, certifications',
    text: 'Shared within your agency, with sign-in: qualification dates with reminders and the qualifications each group must hold; on-call shifts with minimum staffing checked a week ahead; training and exercise attendance with hours, where approval grants the qualification; callouts to groups, qualifications or who is on call, with answers, escalation and text, email and call links; and opt-in live location while the page is open.' },
  { id: 'equipment', area: 'prepare', esf: [3, 4, 7], icon: '🧰', title: 'Equipment & Supplies', href: 'equipment.html', short: 'Inspection checklists, repairs, kits and supplies with expiry',
    keywords: 'inspection, truck check, maintenance, repair, supplies, barcode',
    text: 'Shared within your agency, with sign-in: inspection checklists on a schedule with due and overdue items, repairs with cost and out-of-service, kits and what is in them, warranty dates, supplies with lots, expiry and minimum stock, and barcode, QR and NFC lookup with printable labels.' },
  { id: 'aar', area: 'prepare', esf: [5], icon: '📝', title: 'After-Action & Improvement', href: 'aar.html', short: 'After-action reports and the improvement plan, with owners and dates',
    keywords: 'aar, improvement plan, lessons learned, hotwash',
    text: 'Shared within your agency, with sign-in: an after-action report for an incident or exercise with its timeline built from the Incident Log, messages, requests, tasks and decisions; strengths and areas for improvement by core capability; and an improvement plan of corrective actions with owners, due dates and the plan each one changes, with overdue items flagged.' },
  { id: 'exer', area: 'prepare', esf: [], icon: '🎯', title: 'Exercises', href: './?new=1&exercise=1', short: 'Start an exercise incident; everything it makes is stamped EXERCISE', note: 'Starts an exercise incident',
    keywords: 'tabletop, drill, functional exercise, training',
    text: 'Run a tabletop or functional exercise with the real tools. Everything it produces is stamped EXERCISE, from the log to every ICS form.' },
  { id: 'scen', area: 'prepare', esf: [10], icon: '🧪', title: 'Hazmat scenarios', href: 'plume.html', short: 'Build and save chemical release scenarios for exercises', note: 'In Hazmat plume',
    keywords: 'scenario, exercise, chemical',
    text: 'Build and save release scenarios for exercises and planning.' },
  { id: 'volunteers', area: 'prepare', esf: [6, 7, 15], icon: '🙋', title: 'Volunteers & CERT', href: 'volunteers.html', short: 'CERT and other volunteers, their training, deployments and hours',
    keywords: 'cert, volunteer hours, donated resources',
    text: 'Shared within your agency, with sign-in: CERT and other volunteers with their status, background check and credentials, training from Readiness, deployment by callout, and hours by day and incident that approve into donated-resource value for Costs & Grants.' },
  { id: 'structures', area: 'prepare', esf: [3, 5, 14], icon: '🏘', title: 'Structure Inventory', href: 'structures.html', short: 'Every structure from the appraisal district, for damage assessment',
    keywords: 'buildings, parcels, appraisal, cad',
    text: 'Every structure in the county from the appraisal district\'s GIS export, with address, improvement value, year built and use, so damage assessors pick a structure and Field fills in the rest. Owner names are dropped on import and never stored. Kept on this device, and shared within your agency with sign-in.' },

  // ── Resources ──
  { id: 'inventory', area: 'resources', esf: [4, 7, 13], icon: '🚛', title: 'Resource Inventory', href: 'inventory.html', short: 'Apparatus, equipment and qualified people across agencies',
    keywords: 'apparatus, engines, strike team, mutual aid, resources',
    text: 'Shared across agencies, with sign-in: each department keeps its apparatus (NWCG engine types, tenders, dozers, aircraft), equipment, capabilities, staffing and people with qualifications and red cards. Agencies with a signed sharing agreement see what is available now for mutual aid and whether the county can fill a wildland engine strike team; people show to them only as counts.' },
  { id: 'fire', area: 'resources', esf: [4], icon: '🚒', title: 'Firefighting', href: 'firefighting.html', short: 'Fire departments and units, mutual aid, burn ban and hydrants',
    keywords: 'fire department, esd, units, mutual aid, tifmas, hydrant, burn ban',
    text: 'Every fire department and ESD with its units as available, committed, on mutual aid or out of service, and gaps in coverage; mutual aid and TIFMAS requests in and out with times for reimbursement; the burn ban, fire danger and the live fire weather outlook; hydrants out and fill sites on a map.' },
  { id: 'fac', area: 'resources', esf: [6, 8], icon: '🏫', title: 'Critical facilities & shelters', href: 'facilities.html', short: 'Schools, hospitals, nursing homes, utilities and shelters',
    keywords: 'shelters, schools, hospitals, nursing homes, critical infrastructure, stear',
    text: 'Schools, hospitals, nursing homes, utilities, shelters with capacity, and STEAR registrants. Feeds the ICS 206 hospital list and the Field reports map.' },
  { id: 'transport', area: 'resources', esf: [1, 6], icon: '🚌', title: 'Transportation', href: 'transport.html', short: 'Buses, drivers, pickup points and rides for people who need them',
    keywords: 'bus, paratransit, ride, evacuation transport',
    text: 'Buses, paratransit and drivers; pickup points; ride requests for people who cannot leave on their own, tracked to delivery; vehicle hours for reimbursement.' },
  { id: 'publicworks', area: 'resources', esf: [3], icon: '🏗', title: 'Public works', href: 'publicworks.html', short: 'Damaged roads, bridges and buildings, placards, and debris',
    keywords: 'debris, bridges, roads, placards, damage, downed trees',
    text: 'Damaged public roads, bridges, buildings and utilities by FEMA Public Assistance category, with cost estimates against the county threshold; building safety placards; debris sites, load tickets and volumes, on a map.' },
  { id: 'energy', area: 'resources', esf: [12], icon: '⚡', title: 'Energy', href: 'energy.html', short: 'Power outages, generators and fuel, and critical sites without power',
    keywords: 'power outage, utility, generator, fuel, ercot, gas leak',
    text: 'Customers without power by utility over time with restoration estimates and a trend; hospitals, water plants, 911, shelters, nursing homes and cell sites on utility, generator or no power, with hours of fuel and the restoration priority list for the utility; generators with a fuel countdown; fuel stocks, stations and orders; gas leaks, pipeline incidents and the ERCOT grid condition.' },
  { id: 'ag', area: 'resources', esf: [11], icon: '🌾', title: 'Agriculture & Animals', href: 'ag.html', short: 'Pet shelters, livestock, animal calls and crop losses',
    keywords: 'pets, livestock, animals, crops, fsa',
    text: 'Pet shelters next to people shelters with animals by tag number (no owner names), livestock holding sites with head by species; animal calls from pets left behind to cattle on the road; crop, pasture, livestock, fence and barn losses for the FSA and AgriLife reports with any crop at 30% loss called out; D-SNAP and food sites, animal and plant disease, quarantines, and natural and cultural resources damaged.' },
  { id: 'business', area: 'resources', esf: [14], icon: '🏪', title: 'Business & Infrastructure', href: 'business.html', short: 'Stores, pharmacies, fuel and lifelines open or closed, and losses',
    keywords: 'business, grocery, pharmacy, lifelines, sba',
    text: 'Grocery stores, pharmacies, fuel stations, hardware stores, banks and child care open, limited or closed with what each needs to reopen; water, wastewater, phone, 911, cell, internet, broadcast, rail and pipeline lifelines by provider with customers out and restoration times; business contacts, offers of help and supply chain shortages; and business losses, employees affected and the SBA physical and economic injury declaration counts.' },
  { id: 'comms', area: 'resources', esf: [2], icon: '📡', title: 'Communications', href: 'comms.html', short: 'Radio, 911, phones and internet status, with a PACE plan',
    keywords: 'radio, 911, phones, pace, internet down',
    text: 'Every system the EOC depends on (radio, 911, phones, cellular, internet, alerting, amateur radio, satellite) as up, degraded or down, with tickets and restoration times; a PACE plan for each link; radios and phones handed out; a status summary for the briefing.' },

  // ── Public and partners ──
  { id: 'jic', area: 'public', esf: [15], icon: '📣', title: 'Joint Information Center', href: 'jic.html', short: 'Public messages drafted, approved and sent, media and rumor control',
    keywords: 'pio, press release, media, rumor, public message',
    text: 'Public messages drafted by the PIO and approved and delivered by the Policy Group, with every version and decision kept; media inquiries with deadlines; rumor control from verified facts; press conferences and briefings with speakers and talking points.' },
  { id: 'warn', area: 'public', esf: [15], icon: '📢', title: 'Public warning', href: 'evacuation.html', short: 'Draft WEA, EAS, social and Spanish warnings, with a CAP file', note: 'In Evacuation & shelter',
    keywords: 'wea, eas, ipaws, alert the public, warning message',
    text: 'Draft WEA, EAS, social and Spanish messages for any protective action area, following warning research, with a CAP 1.2 file for IPAWS. Logged when sent.' },
  { id: 'affairs', area: 'public', esf: [15], icon: '📢', title: 'External Affairs', href: 'affairs.html', short: 'Elected officials, community outreach, the inquiry line and social media',
    keywords: 'elected officials, town hall, canvassing, social media, call line',
    text: 'Elected officials on a roster with staff contacts, who has been briefed and what they were told, inquiries and requests from their offices with a due time, and visits; canvassing, town halls and booths with doors, people reached, languages, concerns heard and follow-ups owed, on a map; the public inquiry line tallied by topic with one tap a call, topics rising, and questions that need an approved answer; and social media posts by platform, topic, tone and reach, with misinformation sent to rumor control.' },
  { id: 'intake', area: 'public', esf: [5, 14, 15], icon: '📨', title: 'Public Damage Reports', href: 'intake.html', short: 'A public form residents use to report damage, and the triage list',
    keywords: 'damage report, resident form, qr code, self report',
    text: 'Shared within your agency, with sign-in: open a public form residents use to report damage to their home or business, share its link and QR code, and triage what comes in. Send a report to Field for a team to check. Callback numbers stay out of lists and exports.' },
  { id: 'partner', area: 'public', esf: [5, 7], icon: '🔗', title: 'Partner View', href: 'partner.html', short: 'What the EOC publishes to partner organizations, and their requests',
    keywords: 'partners, ngo, red cross, share',
    text: 'For partner organizations, with sign-in: what the EOC chooses to publish (situation summary, map points and links) and a place to send requests. Partners see nothing else; the EOC answers requests and copies them into Resource Requests.' },
  { id: 'reunify', area: 'public', esf: [6], icon: '🤝', title: 'Family reunification', href: 'reunification.html', planned: true, short: 'Reunification centers: intake, matching and verified releases',
    keywords: 'reunification, missing family, school',
    text: 'Reunification centers: open a center, take in people who were separated and families looking for them, match, verify ID and authorization, and record every release.' },

  // ── Admin ──
  { id: 'account', area: 'admin', esf: [], icon: '👤', title: 'Your account', href: 'account.html', short: 'Sign in, your agency membership and your role',
    keywords: 'sign in, login, password, my account, people',
    text: 'Sign in by emailed link or password, see the agency you belong to and your role.' },
  { id: 'agencies', area: 'admin', esf: [5, 7], icon: '🤝', title: 'Agencies & Sharing', href: 'agencies.html', short: 'Agency members and roles, invitations and sharing agreements',
    keywords: 'invite, people, members, roles, sharing agreement',
    text: 'Sign in by emailed link; agency members and roles; invitations; resource sharing agreements that one agency proposes and signs and the other signs or declines, with the signed text, names, times and an audit trail of every change.' },
  { id: 'settings', area: 'admin', esf: [], icon: '⚙', title: 'Settings', href: 'settings.html', short: 'Your profile, preferences, agency settings and backups',
    keywords: 'profile, name, preferences, backup, restore, agency settings',
    text: 'Your profile and preferences on this device, agency settings, typing checklists, and data backup and restore.' },
];

const norm = (s) => String(s || '').toLowerCase();
const hay = (t) => norm(`${t.title} ${t.short} ${t.keywords || ''} ${t.text} ${areaLabel(t.area)} ${t.note || ''}`);
/** Tools matching every word of the query, best first: title, then short line and keywords, then the long text. */
export function search(q, tools = TOOLS) {
  const words = norm(q).trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [...tools];
  const out = [];
  for (const t of tools) {
    const h = hay(t);
    if (!words.every(w => h.includes(w))) continue;
    const ti = norm(t.title), sk = norm(`${t.short} ${t.keywords || ''}`);
    const score = words.every(w => ti.includes(w)) ? 0 : words.every(w => ti.includes(w) || sk.includes(w)) ? 1 : 2;
    out.push({ t, score });
  }
  return out.sort((a, b) => a.score - b.score).map(x => x.t);
}
/** Tools A to Z by title. */
export const az = (tools = TOOLS) => [...tools].sort((a, b) => a.title.localeCompare(b.title, 'en', { sensitivity: 'base' }));
/** The tools in each area, in list order: [{ k, label, tools }], empty areas left out. */
export const byArea = (tools = TOOLS) => AREAS.map(a => ({ ...a, tools: tools.filter(t => t.area === a.k) })).filter(a => a.tools.length);
export const tool = (id) => TOOLS.find(t => t.id === id) || null;
export const isPlanned = (t) => !t?.href || !!t.planned;
