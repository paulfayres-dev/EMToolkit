// Public Safety and Security (ESF 13): the rules behind the page, free of the
// DOM so they can be tested. Traffic and access control points with staffing,
// shifts and relief, re-entry counts; security posts and patrols; curfews;
// security incidents as counts by kind; law enforcement resources and the
// officers the posts need against those on duty.

const live = (r) => r && !r.deletedAt;
const T = (s) => Date.parse(s || '') || 0;

// ── points and posts ───────────────────────────────────────────────────
export const POINT_KINDS = {
  tcp: { label: 'Traffic control point', short: 'TCP', need: 2 },
  acp: { label: 'Access control point', short: 'ACP', need: 2 },
  post: { label: 'Security post', short: 'Post', need: 1 },
  patrol: { label: 'Patrol zone', short: 'Patrol', need: 2 },
};
export const POST_SITES = { shelter: 'Shelter', pod: 'POD or distribution site', eoc: 'EOC or government building', business: 'Damaged business district', neighborhood: 'Evacuated or damaged neighborhood', hospital: 'Hospital', other: 'Other' };
export const POINT_STATUS = {
  planned: { label: 'Planned, not staffed', color: '#ffd166' },
  staffed: { label: 'Staffed', color: '#2ee6a6' },
  unstaffed: { label: 'Needs staff now', color: '#ff3b5c' },
  closed: { label: 'Closed (no longer needed)', color: '#6b7a8c' },
};
export const ENTRY = { resident: 'Residents', contractor: 'Contractors', utility: 'Utility crews', insurance: 'Insurance adjusters', media: 'Media', other: 'Other' };
export const pointOpen = (p) => live(p) && p.status !== 'closed';
/** Minutes until relief is due (negative once past); null without a shift end or when not staffed. */
export function reliefIn(p, now = Date.now()) {
  if (!live(p) || p.status !== 'staffed' || !p.shiftEnd) return null;
  return Math.round((T(p.shiftEnd) - now) / 60000);
}
/** 'overdue', 'soon' (within 30 minutes), 'ok' or null. */
export function reliefState(p, now = Date.now()) {
  const m = reliefIn(p, now);
  return m == null ? null : m < 0 ? 'overdue' : m <= 30 ? 'soon' : 'ok';
}
/** Attention level 0-4 for a point. */
export function pointLevel(p, now = Date.now()) {
  if (!pointOpen(p)) return 0;
  if (p.status === 'unstaffed') return ['tcp', 'acp'].includes(p.kind) ? 4 : 3;
  const r = reliefState(p, now);
  return r === 'overdue' ? 3 : r === 'soon' ? 2 : p.status === 'planned' ? 2 : 1;
}
/** People let in and turned away at an access control point. */
export function entryTotals(p) {
  const by = Object.fromEntries(Object.keys(ENTRY).map(k => [k, Math.max(0, +p?.inBy?.[k] || 0)]));
  return { by, in: Object.values(by).reduce((a, b) => a + b, 0), turned: Math.max(0, +p?.turned || 0) };
}
/** Officers the open points need now (each point's own number, or the kind's default) and those assigned. */
export function staffing(points = []) {
  let need = 0, have = 0;
  for (const p of points.filter(pointOpen)) {
    if (p.status === 'planned') continue;
    need += +p.need || POINT_KINDS[p.kind]?.need || 1;
    if (p.status === 'staffed') have += +p.officers || 0;
  }
  return { need, have, short: Math.max(0, need - have) };
}

// ── curfews ────────────────────────────────────────────────────────────
/** Minutes after midnight from "HH:MM". */
const hm = (s) => { const m = /^(\d{1,2}):(\d{2})/.exec(s || ''); return m ? +m[1] * 60 + +m[2] : null; };
/**
 * Is a curfew in effect at `now`? Inside its dates (from and until) and inside
 * its daily hours, which may run overnight (22:00 to 06:00). Local time.
 */
export function curfewActive(c, now = Date.now()) {
  if (!live(c) || c.liftedAt) return false;
  if (c.from && now < T(c.from)) return false;
  if (c.until && now > T(c.until)) return false;
  const s = hm(c.start), e = hm(c.end);
  if (s == null || e == null) return true;
  const d = new Date(now), m = d.getHours() * 60 + d.getMinutes();
  return s <= e ? m >= s && m < e : m >= s || m < e;
}
export const curfewOpen = (c) => live(c) && !c.liftedAt && (!c.until || T(c.until) > Date.now());

// ── security incidents ─────────────────────────────────────────────────
export const SEC_KINDS = {
  looting: { label: 'Looting or burglary', level: 3 },
  theft: { label: 'Theft (generators, fuel, copper)', level: 2 },
  trespass: { label: 'Trespass in a closed area', level: 2 },
  fraud: { label: 'Contractor fraud or scam', level: 2 },
  gouging: { label: 'Price gouging', level: 2 },
  disturbance: { label: 'Disturbance at a shelter or site', level: 2 },
  assault: { label: 'Assault', level: 3 },
  other: { label: 'Other', level: 1 },
};
/** Counts by kind (each record can carry a count), arrests, within the last `hours` if given. */
export function secTotals(recs = [], { hours = null, now = Date.now() } = {}) {
  const by = {}; let n = 0, arrests = 0;
  for (const r of recs.filter(live)) {
    if (hours != null && T(r.at || r.createdAt) < now - hours * 3600000) continue;
    const c = Math.max(1, +r.count || 1);
    by[r.kind] = (by[r.kind] || 0) + c; n += c; arrests += +r.arrests || 0;
  }
  return { by, n, arrests };
}

// ── law enforcement resources ─────────────────────────────────────────
export const LE_KINDS = { sheriff: 'Sheriff', police: 'City police', constable: 'Constable', dps: 'Texas DPS', ma: 'Mutual aid (other county or city)', state: 'Other state (TPWD game wardens, TABC)', federal: 'Federal', guard: 'Texas National Guard (support)', other: 'Other' };
export const LE_STATUS = {
  requested: { label: 'Requested', color: '#ffd166' },
  committed: { label: 'Committed', color: '#ff9f1c' },
  available: { label: 'Available', color: '#2ee6a6' },
  released: { label: 'Released', color: '#6b7a8c' },
};
export const SHIFTS = { day: 'Day', night: 'Night', both: 'Day and night', '12a': '12-hour A', '12b': '12-hour B' };
export const leOpen = (u) => live(u) && u.status !== 'released';
/** Officers on duty for the incident now (committed and available), and requested still to come. */
export function officers(units = []) {
  const U = units.filter(leOpen);
  const on = U.filter(u => ['committed', 'available'].includes(u.status)), byShift = { day: 0, night: 0 };
  for (const u of on) { const k = +u.officers || 0; if (u.shift === 'night' || u.shift === '12b') byShift.night += k; else if (u.shift === 'both') { byShift.day += k; byShift.night += k; } else byShift.day += k; }
  return { onDuty: on.reduce((s, u) => s + (+u.officers || 0), 0), requested: U.filter(u => u.status === 'requested').reduce((s, u) => s + (+u.officers || 0), 0), agencies: new Set(on.map(u => (u.agency || '').trim().toLowerCase()).filter(Boolean)).size, byShift };
}

// ── status text ────────────────────────────────────────────────────────
const n = (x) => Number(x).toLocaleString('en-US');
export function statusText({ incident, points = [], curfews = [], incidents = [], units = [], now = Date.now() }) {
  const L = [];
  L.push(`Public Safety and Security (ESF 13) status${incident ? ` for ${incident.name}` : ''}${incident?.exercise ? ' (EXERCISE)' : ''}, ${new Date(now).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}.`);
  const C = curfews.filter(c => live(c) && !c.liftedAt && (!c.until || T(c.until) > now));
  for (const c of C) L.push(`Curfew${curfewActive(c, now) ? ' IN EFFECT NOW' : ''}: ${c.area || 'area not given'}, ${c.start || '?'} to ${c.end || '?'} daily${c.order ? `, order ${c.order}` : ''}${c.authority ? ` by ${c.authority}` : ''}${c.until ? `, until ${new Date(T(c.until)).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : ''}.`);
  const P = points.filter(pointOpen);
  for (const k of Object.keys(POINT_KINDS)) {
    const x = P.filter(p => p.kind === k); if (!x.length) continue;
    L.push(`${POINT_KINDS[k].label}s: ${x.length} (${x.filter(p => p.status === 'staffed').length} staffed${x.filter(p => p.status === 'unstaffed').length ? `, ${x.filter(p => p.status === 'unstaffed').length} NEED STAFF` : ''}${x.filter(p => reliefState(p, now) === 'overdue').length ? `, ${x.filter(p => reliefState(p, now) === 'overdue').length} past relief` : ''}).`);
  }
  const acp = P.filter(p => p.kind === 'acp'), et = acp.map(entryTotals);
  if (acp.length) L.push(`Re-entry at access control points: ${n(et.reduce((s, e) => s + e.in, 0))} let in, ${n(et.reduce((s, e) => s + e.turned, 0))} turned away.`);
  const st = staffing(points), of = officers(units);
  L.push(`Officers: ${n(of.onDuty)} on duty from ${of.agencies} ${of.agencies === 1 ? 'agency' : 'agencies'}${of.requested ? `, ${n(of.requested)} requested` : ''}; points and posts need ${n(st.need)}, ${n(st.have)} assigned${st.short ? `, SHORT ${n(st.short)}` : ''}.`);
  const s24 = secTotals(incidents, { hours: 24, now }), all = secTotals(incidents);
  if (all.n) L.push(`Security incidents in the last 24 hours: ${s24.n ? Object.entries(s24.by).map(([k, c]) => `${c} ${SEC_KINDS[k]?.label.toLowerCase() || k}`).join(', ') : 'none'}; ${all.n} since the incident began, ${all.arrests} ${all.arrests === 1 ? 'arrest' : 'arrests'}.`);
  return L.join('\n');
}
