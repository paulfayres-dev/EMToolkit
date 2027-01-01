// Who may do what: Developer, Agency Admin, Agency User (server change 0013).
//
//   Developer     every agency, every area (the server's platform admin).
//   Agency Admin  everything for the agency, and sets what its users may do.
//   Agency User   what the admin allows, area by area, through a custom role.
//                 Without one, a user may change every area ("Agency User") or
//                 view every area ("Agency User, view only").
// The server enforces the same rules; these only decide what the screens offer.

/** The areas a custom role sets, in the order the Roles screen lists them. */
export const AREAS = [
  { k: 'incidents', label: 'Incidents', hint: 'Incident Log, tasks, requests, assignments, situation reports, plans, after-action reviews, public reports' },
  { k: 'resources', label: 'Inventory and Sharing', hint: 'Resource inventory and bulletins to linked agencies' },
  { k: 'people', label: 'Personnel and Readiness', hint: 'People, qualifications, shifts, trainings, callouts, volunteer hours' },
  { k: 'equipment', label: 'Equipment', hint: 'Inspections, repairs, supplies, custody' },
  { k: 'facilities', label: 'Facilities', hint: 'The facilities register' },
  { k: 'wildland', label: 'Wildland Readiness', hint: 'Departments, daily status, the morning board' },
  { k: 'damage', label: 'Damage Assessment', hint: 'Structures and assessments' },
];
export const LEVELS = { none: 'None', view: 'View', edit: 'Change' };
/** What the home page puts first (homelib ROLES keys). */
export const HOME_FOCUS = { member: 'Department member', fm: 'Fire marshal or chief', em: 'Emergency manager', admin: 'Administration' };

/** The level a membership has in an area: 'none' | 'view' | 'edit'. */
export function levelIn(m, area) {
  if (!m || m.status && m.status !== 'active') return 'none';
  if (m.role === 'admin') return 'edit';
  if (m.role !== 'editor' && m.role !== 'viewer') return 'none';
  if (m.custom_role) { const v = m.custom_role.perms?.[area]; return v === 'edit' || v === 'view' ? v : 'none'; }
  return m.role === 'editor' ? 'edit' : 'view';
}
export const canEdit = (m, area) => levelIn(m, area) === 'edit';
export const canView = (m, area) => levelIn(m, area) !== 'none';

/** How a membership is named on screen. */
export function roleLabel(m, { developer = false } = {}) {
  if (developer) return 'Developer';
  if (!m) return '';
  if (m.role === 'admin') return 'Agency Admin';
  if (m.role === 'partner') return 'Partner';
  if (m.custom_role?.name) return `Agency User: ${m.custom_role.name}`;
  return m.role === 'viewer' ? 'Agency User, view only' : 'Agency User';
}
/** The choices an admin has for a person in the Members list and on an invite. */
export const BASE_ROLES = [
  { k: 'admin', label: 'Agency Admin' },
  { k: 'editor', label: 'Agency User' },
  { k: 'viewer', label: 'Agency User, view only' },
  { k: 'partner', label: 'Partner (another agency\'s staff)' },
];

/** What the home puts first for this account. */
export function homeFocus(m) {
  if (!m) return 'em';
  if (m.custom_role?.home) return m.custom_role.home;
  if (m.role === 'admin') {
    const k = m.agency?.kind || m.kind || '';
    return k === 'em' ? 'em' : ['fire', 'esd', 'forestry'].includes(k) ? 'fm' : 'admin';
  }
  return 'member';
}

/** The developer's Viewing As choices, in order. */
export const VIEW_AS = [
  { k: 'developer', label: 'Developer' },
  { k: 'admin', label: 'Agency Admin' },
  { k: 'editor', label: 'Agency User' },
];

/** A custom role as the Roles screen edits it, with every area filled in. */
export function roleDraft(r = {}) {
  const perms = {};
  for (const a of AREAS) perms[a.k] = ['none', 'view', 'edit'].includes(r.perms?.[a.k]) ? r.perms[a.k] : 'none';
  return { id: r.id || null, name: String(r.name || '').trim(), home: HOME_FOCUS[r.home] ? r.home : 'member', perms };
}
/** What is wrong with a role before saving, or ''. */
export function roleProblem(r, others = []) {
  const n = String(r.name || '').trim();
  if (!n) return 'Give the role a name.';
  if (n.length > 40) return 'Keep the name to 40 characters.';
  if (others.some(o => o.id !== r.id && String(o.name).trim().toLowerCase() === n.toLowerCase())) return `There is already a role named ${n}.`;
  return '';
}
