// Template packs: plays and status board templates for the hazards a Texas
// county EOC plans for. A play opens an incident already set up: tasks to the
// positions on the org chart, status boards, objectives for the Operational
// Period, a note on the log and a message to the positions that need to know.
// A pack is installed into this agency's library, where each play and board
// can then be changed or copied. Packs never overwrite what an agency edited.
//
// VERIFY: these are starting points written from general Texas practice
// (TDEM planning standards, NWS products, the ERG). Review each task, trigger
// and column against the county's Emergency Management Plan and annexes
// before relying on it.

const G = '#2ee6a6', Y = '#ffd166', O = '#ff9f1c', R = '#ff3b5c', B = '#4cc9f0', N = '#6b7a8c';
const sel = (k, l, o) => ({ k, l, t: 'select', o });
const txt = (k, l) => ({ k, l, t: 'text' });
const num = (k, l) => ({ k, l, t: 'num' });
const date = (k, l) => ({ k, l, t: 'date' });
const chk = (k, l) => ({ k, l, t: 'check' });

/** Status board templates by key. Columns: text, num, select (with colors), date (date and time), check. */
export const BOARDS = {
  shelters: { name: 'Shelters', why: 'Each shelter, open or not, with capacity and who is in it.', cols: [txt('site', 'Shelter'), sel('status', 'Status', [['Opening', Y], ['Open', G], ['Full', O], ['Closed', N]]), num('cap', 'Capacity'), num('occ', 'Occupants'), chk('pets', 'Pets'), chk('gen', 'Generator'), chk('ada', 'Accessible'), txt('notes', 'Notes')] },
  pods: { name: 'Points of distribution (PODs)', why: 'Each POD with its type, status, stock on hand and cars served.', cols: [txt('site', 'POD'), sel('type', 'Type', [['Type I', B], ['Type II', B], ['Type III', B]]), sel('status', 'Status', [['Setting up', Y], ['Open', G], ['Low stock', O], ['Closed', N]]), num('water', 'Water (pallets)'), num('meals', 'Meals (pallets)'), num('ice', 'Ice (pallets)'), num('cars', 'Cars served today'), txt('notes', 'Notes')] },
  decisions: { name: 'Decision support tracker', why: 'Decisions keyed to the storm clock: the trigger, the deadline and who made it.', cols: [txt('decision', 'Decision'), txt('trigger', 'Trigger'), date('deadline', 'Decide by'), sel('status', 'Status', [['Pending', Y], ['Made', G], ['Overdue', R], ['Not needed', N]]), txt('by', 'Made by'), txt('notes', 'Notes')],
    rows: [{ decision: 'Open the EOC to Level II', trigger: 'Tropical storm watch for the county' }, { decision: 'Issue a local disaster declaration', trigger: 'Hurricane watch or expected impacts' }, { decision: 'Request STAR for evacuation buses', trigger: 'Voluntary evacuation of zones' }, { decision: 'Order mandatory evacuation', trigger: 'Hurricane warning for evacuation zones' }, { decision: 'Close county offices and schools', trigger: 'Tropical-storm-force winds within 36 hours' }, { decision: 'Pull crews in for sustained winds', trigger: 'Sustained winds of 39 mph or more' }] },
  crossings: { name: 'Low-water crossings', why: 'Each crossing with its status and when it was last checked.', cols: [txt('site', 'Crossing'), txt('road', 'Road'), sel('status', 'Status', [['Open', G], ['Water over road', Y], ['Barricaded', O], ['Washed out', R]]), date('checked', 'Last checked'), txt('by', 'Checked by'), txt('notes', 'Notes')] },
  dams: { name: 'Dams and levees', why: 'Each dam or levee and its condition against the Emergency Action Plan.', cols: [txt('site', 'Structure'), txt('owner', 'Owner or operator'), sel('status', 'Condition', [['Normal', G], ['Watch', Y], ['Warning', O], ['Failure', R]]), num('level', 'Level (ft)'), date('checked', 'Last report'), txt('notes', 'Notes')] },
  warming: { name: 'Warming and cooling centers', why: 'Each center with hours, capacity and who is in it.', cols: [txt('site', 'Center'), sel('status', 'Status', [['Open', G], ['Full', O], ['Closed', N]]), txt('hours', 'Hours'), num('cap', 'Capacity'), num('occ', 'People now'), chk('gen', 'Generator'), chk('rides', 'Rides offered'), txt('notes', 'Notes')] },
  roadsice: { name: 'Road treatment', why: 'Routes treated, when, and their condition.', cols: [txt('route', 'Route'), sel('cond', 'Condition', [['Clear', G], ['Wet', B], ['Slick spots', Y], ['Ice covered', R], ['Closed', N]]), date('treated', 'Last treated'), txt('crew', 'Crew'), txt('notes', 'Notes')] },
  structures: { name: 'Structures threatened', why: 'Areas or addresses threatened, by threat and protection status. No owner names.', cols: [txt('area', 'Area or address'), sel('threat', 'Threat', [['Low', G], ['Moderate', Y], ['High', O], ['Immediate', R]]), sel('status', 'Status', [['Not assessed', N], ['Triaged', B], ['Prepped', Y], ['Defended', G], ['Lost', R]]), num('count', 'Structures'), txt('notes', 'Notes')] },
  zones: { name: 'Evacuation zones', why: 'Each zone through Ready, Set, Go and repopulation.', cols: [txt('zone', 'Zone'), sel('status', 'Status', [['Normal', G], ['Ready', B], ['Set', Y], ['Go', R], ['Repopulating', O]]), date('since', 'Since'), num('homes', 'Homes'), txt('notes', 'Notes')] },
  monitoring: { name: 'Air monitoring points', why: 'Readings at each point against the action level.', cols: [txt('point', 'Point'), txt('gas', 'Chemical'), num('reading', 'Reading'), txt('unit', 'Unit'), sel('level', 'Against action level', [['Below', G], ['Approaching', Y], ['At or above', R]]), date('at', 'Time'), txt('by', 'Team'), txt('notes', 'Notes')] },
  damage: { name: 'Damage areas (windshield survey)', why: 'Each area with the worst damage seen and whether roads are passable.', cols: [txt('area', 'Area'), sel('damage', 'Worst damage', [['None', G], ['Affected', B], ['Minor', Y], ['Major', O], ['Destroyed', R]]), num('homes', 'Homes seen'), chk('roads', 'Roads passable'), chk('power', 'Power lines down'), txt('team', 'Team'), txt('notes', 'Notes')] },
  essential: { name: 'Essential functions (COOP)', why: 'Each essential function, its recovery time objective and whether it is running.', cols: [txt('func', 'Essential function'), txt('dept', 'Department'), num('rto', 'Recovery time (hours)'), sel('status', 'Status', [['Running', G], ['Degraded', Y], ['Stopped', R], ['At alternate site', B]]), txt('site', 'Where it runs now'), txt('notes', 'Notes')] },
  corrective: { name: 'Corrective action tracker', why: 'What went wrong, what will fix it, who owns it and by when.', cols: [txt('finding', 'Finding'), txt('action', 'Corrective action'), txt('owner', 'Owner'), date('due', 'Due'), sel('status', 'Status', [['Open', Y], ['In progress', B], ['Done', G], ['Overdue', R]]), txt('notes', 'Notes')] },
  tte: { name: 'Tests, training and exercises', why: 'The COOP test, training and exercise schedule.', cols: [txt('event', 'Event'), sel('kind', 'Kind', [['Test', B], ['Training', B], ['Tabletop', B], ['Functional', B], ['Full-scale', B]]), date('when', 'When'), sel('status', 'Status', [['Planned', Y], ['Done', G], ['Cancelled', N]]), txt('notes', 'Notes')] },
  sites: { name: 'Protected sites', why: 'Sites needing protection and the posture at each.', cols: [txt('site', 'Site'), sel('posture', 'Posture', [['Normal', G], ['Increased patrol', Y], ['Posted', O], ['Closed', R]]), num('staff', 'Officers'), date('since', 'Since'), txt('notes', 'Notes')] },
  gatherings: { name: 'Gatherings', why: 'Planned and reported gatherings with size and mood.', cols: [txt('place', 'Place'), date('when', 'When'), num('size', 'Estimated size'), sel('mood', 'Mood', [['Peaceful', G], ['Tense', Y], ['Disorderly', O], ['Violent', R]]), txt('notes', 'Notes')] },
  campus: { name: 'Campus status', why: 'Each campus: lockdown, shelter, evacuate or release, and accountability.', cols: [txt('campus', 'Campus'), sel('status', 'Status', [['Normal', G], ['Secure (lockout)', Y], ['Lockdown', R], ['Shelter', O], ['Evacuated', B], ['Released', N]]), num('pct', 'Accounted for (%)'), txt('notes', 'Notes')] },
  reunify: { name: 'Reunification sites', why: 'Each site with students received and released. No student names here.', cols: [txt('site', 'Site'), sel('status', 'Status', [['Setting up', Y], ['Open', G], ['Closed', N]]), num('recv', 'Students received'), num('rel', 'Students released'), txt('notes', 'Notes')] },
  venue: { name: 'Venue zones', why: 'Each zone of the event with crowd density.', cols: [txt('zone', 'Zone'), sel('crowd', 'Crowd', [['Light', G], ['Moderate', Y], ['Heavy', O], ['Critical', R]]), sel('status', 'Status', [['Open', G], ['Restricted', Y], ['Closed', N]]), txt('notes', 'Notes')] },
  aid: { name: 'First aid and cooling stations', why: 'Each station and patients seen.', cols: [txt('site', 'Station'), sel('status', 'Status', [['Open', G], ['Busy', Y], ['Closed', N]]), num('seen', 'Patients seen'), num('trans', 'Transported'), txt('notes', 'Notes')] },
};

/** Packs: the plays and boards for one hazard. */
export const PACKS = {
  hurricane: { name: 'Hurricane and tropical storm', icon: '🌀', boards: ['decisions', 'shelters', 'zones', 'pods'],
    plays: [{ id: 'hur-watch', name: 'Tropical watch: prepare', types: ['Hurricane / tropical'], why: 'From the first watch: staff the EOC, check shelters and fuel, and start the decision clock.',
      boards: ['decisions', 'shelters', 'zones'], objectives: ['Protect life by warning and moving people out of surge and flood zones before tropical-storm-force winds arrive.', 'Open shelters for evacuees and people without safe housing.', 'Stage resources to restore critical services after landfall.'],
      tasks: [
        { t: 'Brief the Policy Group on the forecast and the decision clock', to: 'EOC Director', pri: 'urgent', due: 120 },
        { t: 'Confirm shelter sites, staffing and supplies with ESF 6 partners', to: 'Human Services Branch Director', pri: 'high', due: 360 },
        { t: 'Fuel, generators and vehicles topped off; check the fuel contract', to: 'Logistics Section Chief', pri: 'high', due: 480 },
        { t: 'Publish preparedness and evacuation zone messages in English and Spanish', to: 'Public Information Officer', pri: 'high', due: 180 },
        { t: 'Identify residents who need transportation to evacuate', to: 'Operations Section Chief', pri: 'high', due: 480 },
        { t: 'Draft the local disaster declaration for the County Judge', to: 'Legal Advisor', pri: 'normal', due: 720 },
        { t: 'Start the situation report and the Disaster Summary Outline worksheet', to: 'Planning Section Chief', pri: 'normal', due: 720 },
      ], alert: { to: ['EOC Director', 'Operations Section Chief', 'Planning Section Chief', 'Logistics Section Chief', 'Public Information Officer'], text: 'Tropical watch play started. Check your tasks.' } },
    { id: 'hur-post', name: 'After landfall: restore', types: ['Hurricane / tropical'], why: 'When winds drop below 39 mph: search, clear roads, open PODs and size up damage.',
      boards: ['damage', 'pods', 'shelters'], objectives: ['Search damaged areas and rescue the trapped.', 'Clear primary roads for emergency access.', 'Distribute water, food and ice where stores are closed.', 'Document damage for the state and federal declaration.'],
      tasks: [
        { t: 'Send damage assessment teams; windshield survey by area', to: 'Infrastructure Branch Director', pri: 'urgent', due: 120 },
        { t: 'Search and rescue in the hardest-hit areas', to: 'Emergency Services Branch Director', pri: 'urgent', due: 60 },
        { t: 'Cut and push: open primary roads', to: 'Infrastructure Branch Director', pri: 'urgent', due: 240 },
        { t: 'Decide POD sites and request commodities by STAR', to: 'Logistics Section Chief', pri: 'high', due: 360 },
        { t: 'Disaster Summary Outline to TDEM', to: 'Planning Section Chief', pri: 'high', due: 1440 },
      ], alert: { to: ['Operations Section Chief', 'Logistics Section Chief', 'Planning Section Chief'], text: 'After-landfall play started. Check your tasks.' } }] },
  flood: { name: 'Flash flood and river flood', icon: '🌊', boards: ['crossings', 'dams', 'shelters'],
    plays: [{ id: 'flood-flash', name: 'Flash flood: protect', types: ['Flood'], why: 'On a flash flood warning: barricade crossings, watch the dams and get people out of low areas.',
      boards: ['crossings', 'dams'], objectives: ['Keep people out of flooded roads and low-water crossings.', 'Warn and move people in areas at risk of flooding.', 'Rescue people trapped by water.'],
      tasks: [
        { t: 'Barricade low-water crossings; report each on the board', to: 'Infrastructure Branch Director', pri: 'urgent', due: 60 },
        { t: 'Check dam and levee conditions with operators against their EAPs', to: 'Operations Section Chief', pri: 'urgent', due: 60 },
        { t: 'Swiftwater teams staged; request more through mutual aid', to: 'Emergency Services Branch Director', pri: 'urgent', due: 60 },
        { t: '"Turn around, don\'t drown" messages and area warnings', to: 'Public Information Officer', pri: 'urgent', due: 30 },
        { t: 'Open a shelter for people flooded out', to: 'Human Services Branch Director', pri: 'high', due: 240 },
      ], alert: { to: ['Operations Section Chief', 'Public Information Officer', 'Infrastructure Branch Director'], text: 'Flash flood play started. Check your tasks.' } }] },
  winter: { name: 'Winter storm and extreme cold', icon: '❄', boards: ['warming', 'roadsice'],
    plays: [{ id: 'winter', name: 'Winter storm: prepare and respond', types: ['Winter storm'], why: 'From the winter storm watch: warming centers, road treatment, power and the people most at risk.',
      boards: ['warming', 'roadsice'], objectives: ['Keep people warm: warming centers and rides to them.', 'Keep primary routes treated and passable.', 'Track power outages and critical facilities on generators.'],
      tasks: [
        { t: 'Open warming centers; confirm generators and staffing', to: 'Human Services Branch Director', pri: 'high', due: 360 },
        { t: 'Pre-treat bridges and overpasses; post the treatment plan', to: 'Infrastructure Branch Director', pri: 'high', due: 360 },
        { t: 'Call nursing homes and dialysis centers about power and supplies', to: 'Operations Section Chief', pri: 'high', due: 480 },
        { t: 'Check with electric providers on load shed plans', to: 'Liaison Officer', pri: 'normal', due: 480 },
        { t: 'Safety messages: carbon monoxide, space heaters, pipes, pets', to: 'Public Information Officer', pri: 'high', due: 180 },
      ], alert: { to: ['Operations Section Chief', 'Public Information Officer', 'Logistics Section Chief'], text: 'Winter storm play started. Check your tasks.' } }] },
  wildfire: { name: 'Wildfire', icon: '🔥', boards: ['zones', 'structures'],
    plays: [{ id: 'wildfire', name: 'Wildfire in the county', types: ['Wildland fire'], why: 'When a fire threatens homes: zones, structure triage, mutual aid and TIFMAS.',
      boards: ['zones', 'structures'], objectives: ['Move people out of the fire\'s path through Ready, Set, Go.', 'Protect structures and critical infrastructure.', 'Order resources early through mutual aid and TIFMAS.'],
      tasks: [
        { t: 'Set evacuation zones to Ready, Set or Go with the IC', to: 'Operations Section Chief', pri: 'urgent', due: 30 },
        { t: 'Structure triage in threatened areas', to: 'Emergency Services Branch Director', pri: 'urgent', due: 120 },
        { t: 'Request mutual aid; TIFMAS through Texas A&M Forest Service', to: 'Logistics Section Chief', pri: 'urgent', due: 60 },
        { t: 'Evacuation and shelter messages; road closures', to: 'Public Information Officer', pri: 'urgent', due: 30 },
        { t: 'Large animal and livestock evacuation sites', to: 'Human Services Branch Director', pri: 'high', due: 240 },
      ], alert: { to: ['Operations Section Chief', 'Logistics Section Chief', 'Public Information Officer'], text: 'Wildfire play started. Check your tasks.' } }] },
  hazmat: { name: 'Hazardous materials release', icon: '☣', boards: ['monitoring', 'zones'],
    plays: [{ id: 'hazmat', name: 'Hazmat release: protect the public', types: ['Hazmat'], why: 'On a release: model the plume with the ERG, decide shelter in place or evacuate, monitor the air and make the notifications.',
      boards: ['monitoring', 'zones'], objectives: ['Protect people downwind: shelter in place or evacuate by the modeled threat area.', 'Contain the release and monitor air against action levels.', 'Make the required regulatory notifications.'],
      tasks: [
        { t: 'Model the threat area from the ERG 2024 and the weather (Hazmat plume)', to: 'Planning Section Chief', pri: 'urgent', due: 15 },
        { t: 'Decide shelter in place or evacuate for each zone', to: 'EOC Director', pri: 'urgent', due: 30 },
        { t: 'NRC 1-800-424-8802 and TCEQ 1-800-832-8224 notified; report numbers logged', to: 'Liaison Officer', pri: 'urgent', due: 30 },
        { t: 'Air monitoring at the points on the board', to: 'Emergency Services Branch Director', pri: 'urgent', due: 60 },
        { t: 'Shelter in place or evacuation message, with when it ends', to: 'Public Information Officer', pri: 'urgent', due: 15 },
      ], alert: { to: ['EOC Director', 'Planning Section Chief', 'Public Information Officer', 'Liaison Officer'], text: 'Hazmat play started. Check your tasks.' } }] },
  tornado: { name: 'Tornado and severe storm damage', icon: '🌪', boards: ['damage', 'shelters'],
    plays: [{ id: 'tornado', name: 'Tornado touchdown: search and size up', types: ['Tornado', 'Severe weather'], why: 'Right after a touchdown: search, the windshield survey, roads and shelter for the displaced.',
      boards: ['damage', 'shelters'], objectives: ['Search damaged structures and rescue the trapped.', 'Size up the damage by area for the declaration.', 'Shelter people displaced from damaged homes.'],
      tasks: [
        { t: 'Primary search of the damage path', to: 'Emergency Services Branch Director', pri: 'urgent', due: 60 },
        { t: 'Windshield survey by area; fill the damage board', to: 'Infrastructure Branch Director', pri: 'urgent', due: 180 },
        { t: 'Gas, power and water shut-offs with the utilities', to: 'Liaison Officer', pri: 'urgent', due: 60 },
        { t: 'Open a shelter or reception center', to: 'Human Services Branch Director', pri: 'high', due: 180 },
        { t: 'Disaster Summary Outline worksheet started', to: 'Planning Section Chief', pri: 'high', due: 720 },
      ], alert: { to: ['Operations Section Chief', 'Planning Section Chief', 'Public Information Officer'], text: 'Tornado play started. Check your tasks.' } }] },
  coop: { name: 'Continuity of operations (COOP)', icon: '🏛', boards: ['essential', 'corrective', 'tte'],
    plays: [{ id: 'coop', name: 'Activate the COOP plan', types: ['Other'], why: 'When a county building, system or staff is lost: run essential functions from the alternate site.',
      boards: ['essential'], objectives: ['Restore each essential function within its recovery time objective.', 'Tell staff and the public where and how services continue.'],
      tasks: [
        { t: 'List the essential functions affected on the board', to: 'Planning Section Chief', pri: 'urgent', due: 60 },
        { t: 'Open the alternate site; IT, phones and records', to: 'Logistics Section Chief', pri: 'urgent', due: 240 },
        { t: 'Account for staff and tell them where to report', to: 'Finance/Admin Section Chief', pri: 'high', due: 120 },
        { t: 'Public notice of where services continue', to: 'Public Information Officer', pri: 'high', due: 240 },
      ], alert: { to: ['EOC Director', 'Logistics Section Chief', 'Planning Section Chief'], text: 'COOP activation play started. Check your tasks.' } }] },
  unrest: { name: 'Civil unrest', icon: '🛡', boards: ['sites', 'gatherings'],
    plays: [{ id: 'unrest', name: 'Civil unrest: protect sites and people', types: ['Other'], why: 'When gatherings may turn disorderly: protected sites, intelligence sharing and messaging.',
      boards: ['sites', 'gatherings'], objectives: ['Protect life and the right to assemble peacefully.', 'Protect critical sites and infrastructure.'],
      tasks: [
        { t: 'Posture for each protected site', to: 'Operations Section Chief', pri: 'urgent', due: 60 },
        { t: 'Share information with the DPS fusion center and neighbors', to: 'Intelligence/Investigations Section Chief', pri: 'high', due: 120 },
        { t: 'Curfew order drafted if the Policy Group asks for one', to: 'Legal Advisor', pri: 'normal', due: 240 },
        { t: 'Rumor control and public safety messages', to: 'Public Information Officer', pri: 'high', due: 60 },
      ], alert: { to: ['EOC Director', 'Operations Section Chief', 'Public Information Officer'], text: 'Civil unrest play started. Check your tasks.' } }] },
  campus: { name: 'School and campus emergency', icon: '🏫', boards: ['campus', 'reunify'],
    plays: [{ id: 'campus', name: 'School emergency: reunify', types: ['Other'], why: 'When a campus is locked down or evacuated: support the district and reunify students with families.',
      boards: ['campus', 'reunify'], objectives: ['Account for every student and staff member.', 'Reunify students with their families safely and on record.'],
      tasks: [
        { t: 'Liaison to the school district command post', to: 'Liaison Officer', pri: 'urgent', due: 30 },
        { t: 'Reunification site, buses and traffic control', to: 'Operations Section Chief', pri: 'urgent', due: 60 },
        { t: 'Parent information: where to go, what to bring (ID)', to: 'Public Information Officer', pri: 'urgent', due: 30 },
        { t: 'Counselors and family assistance', to: 'Human Services Branch Director', pri: 'high', due: 120 },
      ], alert: { to: ['EOC Director', 'Operations Section Chief', 'Public Information Officer'], text: 'School emergency play started. Check your tasks.' } }] },
  event: { name: 'Planned event and mass gathering', icon: '🎪', boards: ['venue', 'aid'],
    plays: [{ id: 'event', name: 'Planned event: monitor', types: ['Other'], why: 'For a parade, festival or game: crowd density, first aid and the weather watch.',
      boards: ['venue', 'aid'], objectives: ['Keep the crowd safe and moving.', 'Warn and move people if severe weather or lightning threatens.'],
      tasks: [
        { t: 'Weather watch with lightning and heat triggers', to: 'Planning Section Chief', pri: 'high', due: 60 },
        { t: 'Crowd density checks by zone every 30 minutes', to: 'Operations Section Chief', pri: 'normal', due: 60 },
        { t: 'First aid and cooling stations open', to: 'Medical Unit Leader', pri: 'normal', due: 60 },
        { t: 'Shelter or evacuation message ready for the venue speakers', to: 'Public Information Officer', pri: 'normal', due: 60 },
      ], alert: { to: ['Operations Section Chief', 'Planning Section Chief'], text: 'Planned event play started. Check your tasks.' } }] },
};
