// The EOC model: how a county or city EOC is organized and where outside
// resources come from. Built for the EOC and its interface with incident
// command in the field, not to run field command itself: local dispatch
// keeps managing local resources. Texas first.

/** EOC organization, top to bottom. `extra` slots take any number of people. */
export const ORG = [
  { id: 'policy', title: 'Policy group', slots: ['Emergency Management Director'], extra: 'Policy Group Member',
    note: 'Elected officials. In Texas the county judge or mayor is the emergency management director (Gov. Code §418.1015).' },
  { id: 'mgmt', title: 'EOC management', slots: ['EOC Director', 'Deputy EOC Director'] },
  { id: 'command', title: 'Command staff', slots: ['Public Information Officer', 'Liaison Officer', 'Safety Officer', 'Legal Advisor'] },
  { id: 'reps', title: 'Agency representatives and ESF desks', extra: 'Agency Representative', withAgency: true,
    note: 'Work through the Liaison Officer. Pick the ESF they cover, if any.' },
  { id: 'ops', title: 'Operations Section', slots: ['Operations Section Chief', 'Deputy Operations Section Chief', 'Emergency Services Branch Director', 'Human Services Branch Director', 'Infrastructure Branch Director', 'Staging Area Manager'] },
  { id: 'plans', title: 'Planning Section', slots: ['Planning Section Chief', 'Deputy Planning Section Chief', 'Situation Unit Leader', 'Resources Unit Leader', 'Documentation Unit Leader', 'Demobilization Unit Leader'], extra: 'Technical Specialist' },
  { id: 'log', title: 'Logistics Section', slots: ['Logistics Section Chief', 'Deputy Logistics Section Chief', 'Supply Unit Leader', 'Facilities Unit Leader', 'Communications Unit Leader', 'Ground Support Unit Leader', 'Food Unit Leader', 'Medical Unit Leader'] },
  { id: 'fin', title: 'Finance/Administration Section', slots: ['Finance/Admin Section Chief', 'Time Unit Leader', 'Procurement Unit Leader', 'Comp/Claims Unit Leader', 'Cost Unit Leader'] },
  { id: 'intel', title: 'Intelligence/Investigations Section', optional: true, slots: ['Intelligence/Investigations Section Chief', 'Intelligence Unit Leader', 'Investigative Operations Group Supervisor'],
    note: 'Activate when the incident needs it: criminal or terrorist cause, a disease outbreak investigation, a large fatality count.' },
  { id: 'field', title: 'Field incident command the EOC supports', extra: 'Incident Commander', withAgency: true, agencyLabel: 'Incident or location',
    note: 'On-scene incident commanders. The EOC supports them with outside resources, information and coordination; it does not run the scene.' },
];
// Groups and teams inside a section (Fire Suppression, Shelter Team) are org
// records with `unit` and `section`; the lead is 'Group Supervisor'.
const GROUP_END = /\b(group|team|unit|branch|task force|strike team|division)$/i;
/** What an org record's seat is called: a group lead or member reads "Fire Suppression Group Supervisor". */
export function seatOf(o) {
  if (!o.unit) return o.position;
  const u = o.unit.trim();
  if (o.position === 'Group Supervisor') return GROUP_END.test(u) ? `${u} Leader` : `${u} Group Supervisor`;
  return `${GROUP_END.test(u) ? u : `${u} Group`} member`;
}
export const groupName = (unit) => GROUP_END.test(unit.trim()) ? unit.trim() : `${unit.trim()} Group`;
export const SECTION_OF = Object.fromEntries(ORG.flatMap(g => [...(g.slots || []), g.extra].filter(Boolean).map(p => [p, g.id])));

/** Emergency Support Functions (National Response Framework numbering). */
export const ESF = [
  'ESF 1 Transportation', 'ESF 2 Communications', 'ESF 3 Public Works and Engineering', 'ESF 4 Firefighting', 'ESF 5 Information and Planning',
  'ESF 6 Mass Care, Housing and Human Services', 'ESF 7 Logistics', 'ESF 8 Public Health and Medical', 'ESF 9 Search and Rescue',
  'ESF 10 Oil and Hazardous Materials', 'ESF 11 Agriculture and Natural Resources', 'ESF 12 Energy', 'ESF 13 Public Safety and Security',
  'ESF 14 Cross-Sector Business and Infrastructure', 'ESF 15 External Affairs',
];

/** Where a resource came from. The EOC is activated when outside resources are coming in. */
export const ORIGINS = {
  local: 'Local (in the jurisdiction)',
  mutual: 'Mutual aid (neighboring jurisdiction)',
  regional: 'Regional (COG or regional team)',
  state: 'State (TDEM or a state agency)',
  federal: 'Federal',
  emac: 'Another state (EMAC)',
  ngo: 'Private sector or volunteer organization',
};
