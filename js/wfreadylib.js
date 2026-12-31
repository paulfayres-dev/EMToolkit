// Wildland readiness: the rules behind the county morning board, free of the
// DOM and the network so they can be tested.
//
// The morning: today's fire danger and plan category (worked out by the
// Wildland Fire page's own functions in firewxlib.js, not copied here), the
// checklist that goes with the category, what each department has in
// service today, staffing by qualification, who has not checked in, the
// pre-staging plan, and turning today's units into an incident.
//
// Typed names are never identities: anything a person types as "who" is
// shown as typed, not verified, and anything sent by a check-in link as sent
// by link, not verified.
import { NFDRS, KAUFMAN_PLAN, responseOf, bumpReasons, redFlagCriteria } from './firewxlib.js';
import { siteBase } from './accountlib.js';
import { UNIT_KINDS, UNIT_STATUS, DEFAULT_QUALS, kindOf, parseTime, checkinProblem, checkinPayload } from './checkinlib.js';
export { UNIT_KINDS, UNIT_STATUS, DEFAULT_QUALS, kindOf, parseTime, checkinProblem, checkinPayload };

export const TZ = 'America/Chicago';
export const DEPT_KINDS = {
  volunteer: 'Volunteer', career: 'Career', combination: 'Combination', esd: 'Emergency services district',
  state: 'State agency', other_county: 'Other county', other: 'Other',
};
export const KIND_ORDER = Object.keys(UNIT_KINDS);
export const SOURCES = { link: 'sent by link, not verified', portal: 'department portal', fmo: 'entered by the FMO' };
export const DEFAULT_PAR = 30;
export const ITEM_STATES = { done: 'Done', not: 'Not done', na: 'Not applicable' };
export const STATE_AGENCY = 'State forestry agency (e.g. Texas A&M Forest Service)';

// ── dates ───────────────────────────────────────────────────────────────
/** The local date YYYY-MM-DD in a time zone. */
export function localDay(tz = TZ, now = Date.now()) {
  try {
    const p = new Intl.DateTimeFormat('en-CA', { timeZone: tz || TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(now));
    const g = (t) => p.find(x => x.type === t)?.value;
    return `${g('year')}-${g('month')}-${g('day')}`;
  } catch { return new Date(now).toISOString().slice(0, 10); }
}
// ── fire weather (the Wildland Fire page's rules) ───────────────────────
/** Today's fire danger level index (0 Low to 4 Extreme), as the Wildland Fire page reads it, or null. */
export function dangerIdxOf(settings = {}, today) {
  const w = settings.wildland?.nfdrs; if (w && w.date === today && Number.isInteger(w.i)) return w.i;
  const fd = settings.fireDanger; if (fd?.date === today && NFDRS.keys.includes(fd.rating)) return NFDRS.keys.indexOf(fd.rating);
  return null;
}
/**
 * The plan response for today: { danger, level, category, catIdx, reasons, response }.
 * rfAuto: an NWS Red Flag Warning is in effect (from the alerts feed).
 */
export function morningCategory({ settings = {}, today, rfAuto = false, plan = KAUFMAN_PLAN } = {}) {
  const w = settings.wildland || {}, di = dangerIdxOf(settings, today);
  const reasons = bumpReasons({ rfOverride: w.rfOverride ?? null, rfAuto: !!rfAuto, circ: w.circ || {} }, plan);
  const r = responseOf(plan, di, reasons.length > 0);
  return { danger: di == null ? '' : NFDRS.levels[di], dangerIdx: di, level: r ? NFDRS.levels[r.level] : '', category: r ? r.cat.n : '', catIdx: r ? r.idx : null, reasons, response: r };
}
/** Hours (first n) where the local red flag check is met or near: [{t, RH, W, rf}]. A Toolkit check, never the plan trigger. */
export function redFlagHours(hours = [], n = 24) {
  return hours.slice(0, n).map(h => ({ t: h.t, RH: h.RH, W: Number.isFinite(h.W20) ? h.W20 : h.W, rf: redFlagCriteria(h.RH, h.W, h.W20 ?? null) })).filter(h => h.rf);
}

// ── the morning checklist ───────────────────────────────────────────────
/** Default items by plan category index (0 Routine to 3 Enhanced). Each category adds to the ones below it. */
export const DEFAULT_CHECKLIST = [
  [{ id: 'equip', text: 'Equipment checks done (brush trucks, tenders, wildland PPE).' },
    { id: 'brief', text: "Read today's fire weather briefing." }],
  [{ id: 'brush', text: 'Confirm brush units are in service.' },
    { id: 'share', text: 'Share the fire weather briefing with the departments.' }],
  [{ id: 'precinct', text: 'Notify road and bridge precincts that road graders and dozers may be requested.' },
    { id: 'operators', text: 'Confirm heavy equipment operators and the contact path.' },
    { id: 'prestage', text: 'Identify pre-staging locations.' },
    { id: 'state', text: `Give the ${STATE_AGENCY} a heads-up.` },
    { id: 'burnban', text: 'Consider a burn ban.' }],
  [{ id: 'stage', text: 'Pre-stage heavy equipment and brush units at the chosen locations.' },
    { id: 'staff', text: 'Staff stations.' },
    { id: 'statepre', text: 'Request state resources pre-positioning.' },
    { id: 'public', text: 'Public messaging (fire danger, burn ban, outdoor burning).' }],
];
/** The agency's checklist (custom lists replace the default for a category). */
export function checklistLevels(custom = {}) {
  return DEFAULT_CHECKLIST.map((d, i) => (Array.isArray(custom?.[i]) ? custom[i].filter(x => x && x.id && x.text) : d));
}
/** Items for a category: its own and every lower category's, each with the level it came from. */
export function checklistFor(catIdx, custom = {}) {
  const lv = checklistLevels(custom), top = Number.isInteger(catIdx) ? Math.max(0, Math.min(3, catIdx)) : 0;
  return lv.slice(0, top + 1).flatMap((items, level) => items.map(it => ({ ...it, level })));
}
/** Checklist text (one item a line, "id: text" optional) to items. */
export function itemsFromText(text) {
  const out = [], seen = new Set();
  for (const line of String(text || '').split(/\r?\n/)) {
    const t = line.trim(); if (!t) continue;
    const m = t.match(/^([a-z0-9_-]{1,20}):\s+(.+)$/i);
    let id = m ? m[1].toLowerCase() : t.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 12) || 'item';
    while (seen.has(id)) id += 'x';
    seen.add(id); out.push({ id, text: (m ? m[2] : t).slice(0, 200) });
  }
  return out;
}
/** Done, not done and not applicable counts. */
export function checklistProgress(items, marks = {}) {
  const c = { done: 0, not: 0, na: 0, open: 0, total: items.length };
  for (const it of items) { const s = marks[it.id]?.state; if (s && c[s] != null) c[s]++; else c.open++; }
  return c;
}

// ── department status ───────────────────────────────────────────────────
const T = (s) => Date.parse(s || '') || 0;
/** The latest live status row of the day for each department: Map(deptId, row). */
export function latestByDept(rows = [], day) {
  const m = new Map();
  for (const r of rows) {
    if (r.deletedAt || r.day !== day) continue;
    const cur = m.get(r.deptId);
    if (!cur || T(r.submittedAt) > T(cur.submittedAt)) m.set(r.deptId, r);
  }
  return m;
}
/** A department's units today: the status row's units, else its saved roster with no status. */
export function unitsToday(dept, row) {
  if (row) return (row.units || []).map(u => ({ ...u, kind: u.kind || kindOf(`${u.type} ${u.unit}`) }));
  return (dept.roster || []).map(u => ({ unit: u.unit, kind: u.kind || kindOf(`${u.type} ${u.unit}`), type: u.type || '', status: '', reason: '' }));
}
/**
 * County totals for the day.
 * Returns { kinds: {kind: {in, out, committed, unknown, types: {type: {in, out, committed}}}}, staffing: {available, quals}, depts: [...], notIn: [...] }.
 * Units of a department that has not checked in count as unknown, never as in service.
 */
export function countyTotals(depts = [], latest = new Map()) {
  const kinds = {}, staffing = { available: 0, quals: {} }, list = [], notIn = [];
  const bump = (k, type, st) => {
    const K = kinds[k] ||= { in: 0, out: 0, committed: 0, unknown: 0, types: {} };
    const key = st === 'in_service' ? 'in' : st === 'out_of_service' ? 'out' : st === 'committed' ? 'committed' : 'unknown';
    K[key]++;
    if (type && key !== 'unknown') { const t = K.types[type] ||= { in: 0, out: 0, committed: 0 }; t[key]++; }
  };
  for (const d of depts.filter(x => !x.deletedAt)) {
    const row = latest.get(d.id), us = unitsToday(d, row);
    for (const u of us) bump(u.kind || 'other', u.type || '', row ? u.status : '');
    if (row) {
      staffing.available += +row.staffing?.available || 0;
      for (const [q, n] of Object.entries(row.staffing?.quals || {})) staffing.quals[q] = (staffing.quals[q] || 0) + (+n || 0);
    } else notIn.push(d);
    list.push({ dept: d, row, units: us, inService: us.filter(u => u.status === 'in_service').length });
  }
  return { kinds, staffing, depts: list, notIn };
}
/** "3 in, 1 out" style line for a kind's counts. */
export const countLine = (k) => [k.in && `${k.in} in service`, k.committed && `${k.committed} committed`, k.out && `${k.out} out of service`, k.unknown && `${k.unknown} not reported`].filter(Boolean).join(', ') || 'none';
/** How a status row says who sent it. */
export function sentBy(row) {
  if (!row) return '';
  const name = row.submittedName ? `${row.submittedName} (${row.source === 'link' ? 'sent by link, not verified' : 'typed, not verified'})` : '';
  return [name, row.source === 'link' ? '' : SOURCES[row.source] || ''].filter(Boolean).join(', ');
}

/** A server status row (snake case) to the shape the page uses. */
export function fromServerRow(r) {
  return { id: r.id, deptId: r.department_id, agencyId: r.agency_id, day: r.day, units: r.units || [], staffing: r.staffing || {}, availableUntil: r.available_until ? String(r.available_until).slice(0, 5) : '',
    note: r.note || '', source: r.source, submittedName: r.submitted_name || '', submittedAt: r.submitted_at, exercise: !!r.exercise, deletedAt: r.deleted_at || null, createdAt: r.created_at, updatedAt: r.updated_at };
}
export function fromServerDept(d) {
  return { id: d.id, agencyId: d.agency_id, name: d.name, kind: d.kind, linkedAgencyId: d.linked_agency_id || null, email: d.email || '', roster: d.roster || [], sort: d.sort_order || 0,
    linkEnabled: !!d.link_enabled, linkRotatedAt: d.link_rotated_at || null, exercise: !!d.exercise, deletedAt: d.deleted_at || null, createdAt: d.created_at, updatedAt: d.updated_at, cloud: true };
}

// ── links and the morning request ───────────────────────────────────────
export const checkinLink = (base, key) => `${siteBase(base)}checkin.html?k=${encodeURIComponent(key)}`;
/** The morning request email for one department: { subject, text, html }. No link: a reminder to use the saved one. */
export function requestEmail({ dept, link = '', county = '', day = '', category = '', danger = '', from = '' } = {}) {
  const when = day ? ` for ${day}` : '';
  const lines = [
    `${dept?.name || 'Department'},`,
    '',
    `Please send your department's status${when}: units in service and out of service, staffing, and how long you are available.${danger ? ` Fire danger today is ${danger}${category ? ` (${category})` : ''}.` : ''}`,
    '',
    link ? `Your department's private check-in link (no login needed; please do not forward it): ${link}` : 'Use the check-in link the fire marshal\'s office sent your department before (no login needed). If you no longer have it, reply and ask for a new one.',
    '',
    'It takes about a minute on a phone. Sending again later today replaces today\'s status.',
    '',
    from ? `Thank you,\n${from}` : 'Thank you,',
    county ? county : '',
  ];
  const text = lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  const e = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const html = text.split('\n\n').map(p => `<p>${e(p).replace(/\n/g, '<br>').replace(e(link || '\u0000'), link ? `<a href="${e(link)}">${e(link)}</a>` : '')}</p>`).join('');
  return { subject: `Daily department check-in${when}${dept?.name ? `: ${dept.name}` : ''}`, text, html };
}
export const emlName = (dept, day = '') => `checkin-${`${dept?.name || 'department'}-${day}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 70)}.eml`;

// ── pre-staging ─────────────────────────────────────────────────────────
/** Pre-staged items: [{ id, locationId, unit, deptId, dept, kind, type, nonFire }]. */
export function prestageList(prestage = []) { return (Array.isArray(prestage) ? prestage : []).filter(p => p && p.unit && p.locationId); }
export const locationName = (locations, id) => (locations || []).find(l => l.id === id)?.name || '';

// ── CSV ─────────────────────────────────────────────────────────────────
const q = (v) => { const s = String(v ?? ''); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const csv = (rows) => rows.map(r => r.map(q).join(',')).join('\n');
/** The day's county status: one line per unit, departments that have not checked in included. */
export function statusCsv(totals, { day = '', exercise = false } = {}) {
  const rows = [['Day', 'Department', 'Kind', 'Unit', 'Unit kind', 'Type', 'Status', 'Reason', 'People available', 'Available until', 'Note', 'Sent by', 'Source', 'Sent at (UTC)', 'Exercise']];
  for (const { dept, row, units } of totals.depts) {
    const base = (u) => [day, dept.name, DEPT_KINDS[dept.kind] || dept.kind, u?.unit || '', u ? UNIT_KINDS[u.kind]?.label || u.kind : '', u?.type || '', u ? (UNIT_STATUS[u.status]?.label || 'Not reported') : 'Not reported', u?.reason || '',
      row?.staffing?.available ?? '', row?.availableUntil || '', row?.note || '', row?.submittedName || '', row ? row.source : '', row?.submittedAt || '', exercise || row?.exercise ? 'yes' : ''];
    if (!units.length) rows.push(base(null)); else for (const u of units) rows.push(base(u));
  }
  return csv(rows);
}
/** Every check-in row (history), newest first. */
export function historyCsv(rows = [], depts = []) {
  const name = (id) => depts.find(d => d.id === id)?.name || '';
  const out = [['Day', 'Department', 'Sent at (UTC)', 'Source', 'Sent by (not verified)', 'In service', 'Out of service', 'Committed', 'People available', 'Qualifications', 'Available until', 'Note', 'Exercise']];
  for (const r of [...rows].filter(x => !x.deletedAt).sort((a, b) => T(b.submittedAt) - T(a.submittedAt))) {
    const c = (s) => (r.units || []).filter(u => u.status === s).map(u => u.unit + (u.reason ? ` (${u.reason})` : '')).join('; ');
    out.push([r.day, name(r.deptId), r.submittedAt, r.source, r.submittedName, c('in_service'), c('out_of_service'), c('committed'), r.staffing?.available ?? '',
      Object.entries(r.staffing?.quals || {}).map(([k, v]) => `${k} ${v}`).join('; '), r.availableUntil || '', r.note || '', r.exercise ? 'yes' : '']);
  }
  return csv(out);
}

// ── readiness to incident ───────────────────────────────────────────────
/**
 * An incident from today's readiness, and its roster: every in-service unit
 * on it as Available (not assigned). Pre-staged units and heavy equipment go
 * to their staging area; the rest are at their stations.
 * Returns { incident, roster: (incidentId, now) => [roster records], text }.
 */
export function incidentFromToday({ day, name = '', totals, prestage = [], locations = [], exercise = false, category = '', danger = '', county = '' } = {}) {
  const pre = prestageList(prestage);
  const stagingAreas = (locations || []).filter(l => l.name).map(l => ({ name: l.name, location: l.desc || (Number.isFinite(+l.lat) && Number.isFinite(+l.lon) && l.lat !== '' && l.lon !== '' ? `${l.lat}, ${l.lon}` : ''), manager: '' }));
  const incident = {
    name: name.trim() || `Wildland fire ${day}`, type: 'Wildland fire', status: 'active', phase: 'response', county, state: '', startedAt: new Date().toISOString(), nextSeq: 1, nextMsg: 1,
    exercise: !!exercise, stagingAreas, fromReadiness: { day, category, danger },
  };
  const units = [];
  const seen = new Set();
  for (const { dept, units: us } of totals?.depts || []) {
    for (const u of us) {
      if (u.status !== 'in_service') continue;
      const p = pre.find(x => x.deptId === dept.id && x.unit.toLowerCase() === String(u.unit).toLowerCase());
      seen.add(`${dept.id}|${String(u.unit).toLowerCase()}`);
      units.push({ name: u.unit, type: [UNIT_KINDS[u.kind]?.label, u.type].filter(Boolean).join(', '), agency: dept.name, staged: p ? locationName(locations, p.locationId) : '' });
    }
  }
  // Pre-staged items not on a department's in-service list: precinct graders, dozers and the like.
  for (const p of pre) {
    if (p.deptId && seen.has(`${p.deptId}|${p.unit.toLowerCase()}`)) continue;
    if (p.deptId && (totals?.depts || []).some(x => x.dept.id === p.deptId && x.units.some(u => u.unit.toLowerCase() === p.unit.toLowerCase() && u.status !== 'in_service'))) continue;
    units.push({ name: p.unit, type: [UNIT_KINDS[p.kind]?.label, p.type].filter(Boolean).join(', '), agency: p.dept || '', staged: locationName(locations, p.locationId) });
  }
  const roster = (incidentId, now = new Date().toISOString()) => units.map(u => ({
    incidentId, kind: 'resource', name: u.name, type: u.type, agency: u.agency, origin: 'local', checkIn: now, checkInLocation: u.staged || (u.agency ? `${u.agency} station` : ''),
    place: u.staged ? 'staging' : 'other', placeName: u.staged || (u.agency ? `${u.agency} station` : 'Station'), placeAt: now, exercise: !!exercise, fromReadiness: day,
  }));
  const staged = units.filter(u => u.staged).length;
  const text = `Incident started from Wildland Readiness for ${day}${category ? ` (${category}${danger ? `, ${danger} fire danger` : ''})` : ''}: ${units.length} unit${units.length === 1 ? '' : 's'} on the roster as available${staged ? `, ${staged} pre-staged` : ''}.`;
  return { incident, roster, text, count: units.length, staged };
}
