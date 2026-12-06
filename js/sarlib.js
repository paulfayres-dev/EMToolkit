// Search and Rescue (ESF 9): the rules behind the page, free of the DOM so
// they can be tested. Rescue requests and their outcomes, teams with
// personnel accountability (PAR) checks, search sectors with the coverage
// reached, and structures searched with the FEMA search assessment marking.

const live = (r) => r && !r.deletedAt;

// ── teams ──────────────────────────────────────────────────────────────
export const TEAM_KINDS = {
  usar: 'US&R task force (Texas Task Force 1 or 2)',
  swift: 'Swiftwater or flood rescue team (boat)',
  local: 'Local fire or rescue company',
  ground: 'Ground search team',
  k9: 'Search dog (K9) team',
  uas: 'Drone (UAS) team',
  air: 'Helicopter hoist rescue',
  vol: 'Volunteer search group',
  other: 'Other',
};
export const TEAM_STATUS = {
  requested: { label: 'Requested', color: '#ffd166' },
  staged: { label: 'Staged', color: '#4cc9f0' },
  assigned: { label: 'Assigned', color: '#ff9f1c' },
  rest: { label: 'Rest or rehab', color: '#c77dff' },
  oos: { label: 'Out of service', color: '#ff3b5c' },
  released: { label: 'Released', color: '#6b7a8c' },
};
export const teamOpen = (t) => live(t) && t.status !== 'released';
/** Minutes between personnel accountability (PAR) checks for a team in the field. */
export const PAR_MIN = 60;
/** Minutes since the last PAR (or since assignment) for an assigned team; null when not in the field. */
export function parAge(t, now = Date.now()) {
  if (!live(t) || t.status !== 'assigned') return null;
  const last = [t.lastPar, t.assignedAt].filter(Boolean).sort().pop();
  return last ? Math.floor((now - Date.parse(last)) / 60000) : null;
}
export const parOverdue = (t, now = Date.now()) => { const a = parAge(t, now); return a != null && a >= (+t.parMin || PAR_MIN); };

// ── rescue requests ────────────────────────────────────────────────────
export const SITUATIONS = {
  water: 'In water or a flooded vehicle',
  roof: 'On a roof or in an attic, water rising',
  collapse: 'Trapped in a collapsed building or debris',
  vehicle: 'Trapped in a vehicle (not water)',
  medical: 'Cannot get out without help (medical, mobility)',
  missing: 'Missing person',
  welfare: 'Welfare check',
  other: 'Other',
};
/** Priority: 1 an immediate threat to life, 2 urgent, 3 a welfare check or not life-threatening. */
export const PRIORITY = {
  1: { label: 'P1 Life threat now', color: '#ff3b5c', level: 4 },
  2: { label: 'P2 Urgent', color: '#ff9f1c', level: 3 },
  3: { label: 'P3 Check', color: '#ffd166', level: 2 },
};
/** A default priority from the situation. */
export const defaultPriority = (sit) => ['water', 'roof', 'collapse'].includes(sit) ? 1 : ['vehicle', 'medical', 'missing'].includes(sit) ? 2 : 3;
export const REQ_STATUS = {
  new: { label: 'Waiting', color: '#ff3b5c' },
  assigned: { label: 'Team assigned', color: '#ff9f1c' },
  resolved: { label: 'Resolved', color: '#2ee6a6' },
  cancelled: { label: 'Cancelled', color: '#6b7a8c' },
};
export const OUTCOMES = {
  rescued: 'Rescued (removed from danger)',
  assisted: 'Assisted or safe in place',
  deceased: 'Deceased',
  notfound: 'Not found at the location',
  duplicate: 'Duplicate of another request',
};
export const reqOpen = (r) => live(r) && ['new', 'assigned'].includes(r.status);
/** Waiting longest first within each priority. */
export const reqOrder = (a, b) => (+a.priority || 3) - (+b.priority || 3) || (a.at || a.createdAt || '').localeCompare(b.at || b.createdAt || '');
/** Minutes a request has waited (to now, or to when it was resolved). */
export function waited(r, now = Date.now()) { const s = Date.parse(r.at || r.createdAt); const e = r.resolvedAt ? Date.parse(r.resolvedAt) : now; return Number.isFinite(s) ? Math.max(0, Math.round((e - s) / 60000)) : 0; }
/** A rescue request from a field report (trapped, water rescue, injuries). */
export function fromReport(rep) {
  const sit = rep.type === 'water_rescue' ? 'water' : rep.type === 'rescue' ? (rep.trapped ? 'collapse' : 'other') : rep.type === 'injury' ? 'medical' : rep.trapped ? 'collapse' : 'other';
  return { location: rep.location || '', lat: rep.lat ?? null, lon: rep.lon ?? null, people: Math.max(1, +rep.trapped || +rep.injured || 1), situation: sit, priority: defaultPriority(sit), note: (rep.narrative || '').slice(0, 300), fromReport: rep.id, at: rep.observedAt || rep.createdAt };
}

// ── sectors ────────────────────────────────────────────────────────────
/** Search coverage, in the order a sector is worked (FEMA US&R terms). */
export const COVERAGE = {
  none: { label: 'Not searched', color: '#ff3b5c', rank: 0 },
  hasty: { label: 'Hasty search', color: '#ff9f1c', rank: 1, means: 'A fast pass for obvious victims and calls for help' },
  primary: { label: 'Primary search', color: '#ffd166', rank: 2, means: 'Every structure checked for live victims, by voice and sight' },
  secondary: { label: 'Secondary search', color: '#2ee6a6', rank: 3, means: 'A systematic, thorough search, including voids and debris' },
};
export const SECTOR_STATUS = { open: 'Not assigned', assigned: 'Team assigned', working: 'Being searched', done: 'Done to this coverage' };

// ── structures ─────────────────────────────────────────────────────────
export const STRUCT_RESULT = {
  clear: { label: 'Searched, no victims', color: '#2ee6a6' },
  live: { label: 'Live victims found', color: '#ff9f1c' },
  dead: { label: 'Deceased found', color: '#8d99ae' },
  both: { label: 'Live and deceased found', color: '#ff9f1c' },
  nosearch: { label: 'Not entered (unsafe)', color: '#ff3b5c' },
};
/**
 * The FEMA search assessment marking ("X code") for a structure, as text crews
 * paint it: left the team, top the date and time out, right the hazards,
 * bottom live and dead victims (L/D).
 */
export function xCode(s) {
  const d = s.at ? new Date(s.at) : null, p = (n) => String(n).padStart(2, '0');
  const dt = d ? `${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}${p(d.getMinutes())}` : '';
  return { left: s.team || '', top: dt, right: s.hazards || 'None', bottom: s.result === 'nosearch' ? 'Not entered' : `${+s.live || 0}L-${+s.dead || 0}D` };
}

// ── totals and status text ─────────────────────────────────────────────
export function totals({ reqs = [], structs = [] }) {
  const R = reqs.filter(live), out = { rescued: 0, assisted: 0, deceased: 0, waiting: 0, assigned: 0, resolved: 0, people: 0, structs: 0, structLive: 0, structDead: 0 };
  for (const r of R) {
    if (r.status === 'new') { out.waiting++; out.people += +r.people || 0; }
    if (r.status === 'assigned') { out.assigned++; out.people += +r.people || 0; }
    if (r.status === 'resolved') out.resolved++;
    out.rescued += +r.rescued || 0; out.assisted += +r.assisted || 0; out.deceased += +r.deceased || 0;
  }
  for (const s of structs.filter(live)) { out.structs++; out.structLive += +s.live || 0; out.structDead += +s.dead || 0; }
  return out;
}
/** Search and Rescue status in plain words for the briefing. */
export function statusText({ incident, reqs = [], teams = [], sectors = [], structs = [], now = Date.now() }) {
  const L = [], t = totals({ reqs, structs });
  L.push(`Search and Rescue (ESF 9) status${incident ? ` for ${incident.name}` : ''}${incident?.exercise ? ' (EXERCISE)' : ''}, ${new Date(now).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}.`);
  const open = reqs.filter(reqOpen).sort(reqOrder);
  L.push(`Rescue requests: ${t.waiting} waiting for a team, ${t.assigned} with a team assigned (${t.people} people), ${t.resolved} resolved.`);
  const p1 = open.filter(r => +r.priority === 1);
  if (p1.length) L.push(`Life threat now: ${p1.map(r => `${r.location || 'location not given'} (${r.people} ${+r.people === 1 ? 'person' : 'people'}, ${SITUATIONS[r.situation]?.toLowerCase() || 'other'}, waiting ${waited(r, now)} min)`).join('; ')}.`);
  L.push(`So far: ${t.rescued} rescued, ${t.assisted} assisted or safe in place, ${t.deceased} deceased.`);
  const tm = teams.filter(teamOpen);
  if (tm.length) L.push(`Teams: ${Object.entries(TEAM_STATUS).filter(([k]) => k !== 'released').map(([k, v]) => [tm.filter(x => x.status === k).length, v.label.toLowerCase()]).filter(([n]) => n).map(([n, l]) => `${n} ${l}`).join(', ')}.`);
  const od = tm.filter(x => parOverdue(x, now));
  if (od.length) L.push(`PAR overdue: ${od.map(x => `${x.name} (${parAge(x, now)} min)`).join(', ')}. Make contact now.`);
  const S = sectors.filter(live);
  if (S.length) L.push(`Sectors: ${Object.entries(COVERAGE).map(([k, v]) => [S.filter(s => (s.coverage || 'none') === k).length, v.label.toLowerCase()]).filter(([n]) => n).map(([n, l]) => `${n} ${l}`).join(', ')} (of ${S.length}).`);
  if (t.structs) L.push(`Structures searched: ${t.structs}; ${t.structLive} live and ${t.structDead} deceased victims found in them.`);
  return L.join('\n');
}
