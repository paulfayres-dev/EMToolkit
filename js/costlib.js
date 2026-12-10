// Cost recovery and grants: pure helpers. Incident costs by FEMA Public
// Assistance category and kind (force account labor and equipment,
// materials, contracts, mutual aid), with the federal and local shares; and
// grant awards with spending, local match, time used and reports due.
// Rates are what the agency enters: check FEMA's current Schedule of
// Equipment Rates and the agency's pay rules before filing.

import { guessMap } from './pwlib.js';
export { guessMap };

export const DAY = 86400000;
export const PA_CATS = {
  A: 'A. Debris removal', B: 'B. Emergency protective measures', C: 'C. Roads and bridges', D: 'D. Water control facilities',
  E: 'E. Public buildings and equipment', F: 'F. Public utilities', G: 'G. Parks, recreation and other',
};
export const KINDS = {
  labor: { label: 'Force account labor', fields: ['hours', 'rate', 'otHours', 'otRate'] },
  equipment: { label: 'Force account equipment', fields: ['hours', 'rate'] },
  material: { label: 'Materials and supplies', fields: ['qty', 'unitCost'] },
  contract: { label: 'Contract', fields: ['amount'] },
  mutualaid: { label: 'Mutual aid', fields: ['amount'] },
  other: { label: 'Other', fields: ['amount'] },
  donated: { label: 'Donated resources (volunteer labor, donated equipment or materials)', fields: ['hours', 'rate', 'amount'], donated: true },
};
export const PROGRAMS = ['EMPG', 'HMGP', 'BRIC', 'FMA', 'SHSP', 'UASI', 'HSGP', 'PA', 'State', 'Local', 'Private', 'Other'];

const n = (x) => (Number.isFinite(+x) ? +x : 0);
const r2 = (x) => Math.round(x * 100) / 100;
/** Dollar amount of one cost line. */
export function lineAmount(l) {
  switch (l.kind) {
    case 'labor': return r2(n(l.hours) * n(l.rate) + n(l.otHours) * n(l.otRate || n(l.rate) * 1.5));
    case 'equipment': return r2(n(l.hours) * n(l.rate));
    case 'material': return r2(n(l.qty) * n(l.unitCost));
    case 'donated': return r2(n(l.hours) * n(l.rate) + n(l.amount));
    default: return r2(n(l.amount));
  }
}
/** Check a line before saving; returns a problem or ''. */
export function lineProblem(l) {
  if (!KINDS[l.kind]) return 'Pick a kind.';
  if (!PA_CATS[l.cat]) return 'Pick a Public Assistance category.';
  if (!String(l.desc || '').trim()) return 'Say what it is.';
  for (const f of KINDS[l.kind].fields) if (n(l[f]) < 0) return 'Amounts cannot be negative.';
  if (lineAmount(l) <= 0) return 'The amount works out to zero.';
  return '';
}
/**
 * Totals by category, kind and Operational Period, and the shares at the federal percent.
 * Donated resources are not money the county paid: they stay out of the total and are
 * reported as a credit that can offset the local (non-federal) share, never below zero.
 * FEMA decides what counts as donated value for a given declaration.
 */
export function costTotals(lines, fedPct = 75) {
  const all = lines.filter(l => !l.deletedAt), live = all.filter(l => l.kind !== 'donated'), don = all.filter(l => l.kind === 'donated');
  const out = { total: 0, byCat: {}, byKind: {}, byPeriod: {}, count: live.length };
  for (const l of live) {
    const a = lineAmount(l);
    out.total += a; out.byCat[l.cat] = r2((out.byCat[l.cat] || 0) + a); out.byKind[l.kind] = r2((out.byKind[l.kind] || 0) + a);
    const p = l.periodN ? `OP ${l.periodN}` : 'No period'; out.byPeriod[p] = r2((out.byPeriod[p] || 0) + a);
  }
  out.total = r2(out.total); out.federal = r2(out.total * n(fedPct) / 100); out.local = r2(out.total - out.federal);
  out.hours = r2(live.filter(l => l.kind === 'labor').reduce((s, l) => s + n(l.hours) + n(l.otHours), 0));
  out.equipHours = r2(live.filter(l => l.kind === 'equipment').reduce((s, l) => s + n(l.hours), 0));
  out.donated = r2(don.reduce((s, l) => s + lineAmount(l), 0)); out.donatedCount = don.length;
  out.donatedHours = r2(don.reduce((s, l) => s + n(l.hours), 0));
  out.credit = r2(Math.min(out.donated, out.local)); out.localAfter = r2(out.local - out.credit);
  return out;
}
/**
 * Approved volunteer hours as donated-resource lines not yet brought in (src 'vh:<id>').
 * The rate is what the user enters: use the volunteer rate FEMA accepts for the work done.
 */
export function linesFromVolunteerHours(hours, existing, { rate, cat = 'B', nameOf = () => 'Volunteer' } = {}) {
  const have = new Set(existing.filter(l => !l.deletedAt).map(l => l.src).filter(Boolean));
  return hours.filter(h => !h.deleted_at && !h.deletedAt && h.approved_at && n(h.hours) > 0 && !have.has(`vh:${h.id}`))
    .map(h => ({ src: `vh:${h.id}`, kind: 'donated', cat, hours: n(h.hours), rate: n(rate), date: String(h.day || '').slice(0, 10), who: nameOf(h.person_id), desc: `Volunteer labor${h.task ? `: ${h.task}` : ''}`, exercise: !!h.exercise }));
}
// ── stored rate lists ──────────────────────────────────────────────────
/** Shown wherever rates are entered. The Toolkit ships no rate numbers. */
export const RATE_NOTE = 'Enter current FEMA Schedule of Equipment Rates yourself. The Toolkit does not ship rates because they change.';
export const RATE_SOURCES = { fema: 'FEMA schedule', local: 'Local' };
/** Labor rates by position (collection 'ratelabor'). */
export const LABOR_FIELDS = {
  position: { label: 'Position', re: /position|title|job|class|role/i },
  rate: { label: 'Straight rate ($/h)', re: /straight|regular|base|^rate|hourly|wage|pay/i },
  otRate: { label: 'Overtime rate ($/h)', re: /over.?time|^ot|o\.t\./i },
  fringe: { label: 'Fringe note', re: /fringe|benefit/i },
  effective: { label: 'Effective date', re: /effective|date|as.?of|from/i },
  notes: { label: 'Notes', re: /note|comment/i },
};
/** Equipment rates (collection 'rateequip'). */
export const EQUIP_FIELDS = {
  code: { label: 'Code', re: /code|cost.?code|^id$|number|no\.?$/i },
  desc: { label: 'Description', re: /desc|equipment|name|item/i },
  size: { label: 'Size or class', re: /size|class|capacity|hp|cap/i },
  rate: { label: 'Hourly rate ($/h)', re: /rate|hourly|\$/i },
  effective: { label: 'Effective date', re: /effective|date|as.?of|from/i },
  source: { label: 'Source', re: /source|schedule|origin/i },
  notes: { label: 'Notes', re: /note|comment/i },
};
/** Overtime rate for a labor rate: the one given, else time and a half. */
export const otRateOf = (r) => (n(r.otRate) > 0 ? n(r.otRate) : r2(n(r.rate) * 1.5));
/** How a rate list entry is named on a cost line. */
export function rateLabel(kind, r) {
  if (!r) return '';
  return kind === 'equipment' ? `${r.code ? `${r.code} ` : ''}${r.desc || ''}${r.size ? ` (${r.size})` : ''}`.trim() : String(r.position || '');
}
const d10 = (x) => String(x || '').slice(0, 10);
/**
 * The rate list entry for a position (labor) or code (equipment) that was in
 * effect on a date: the newest effective date on or before it. Entries with no
 * effective date count as always in effect. Returns null when none applies.
 */
export function matchRate(list, key, onDate = '', kind = 'labor') {
  const k = String(key || '').trim().toLowerCase(); if (!k) return null;
  const day = d10(onDate) || '9999-12-31';
  const hits = list.filter(r => !r.deletedAt && String(kind === 'equipment' ? r.code : r.position || '').trim().toLowerCase() === k && (!r.effective || d10(r.effective) <= day));
  return hits.sort((a, b) => d10(b.effective).localeCompare(d10(a.effective)))[0] || null;
}
/** Rate list records from CSV rows (header first) and a column map. Rows without a position or code, or a rate, are skipped. */
export function ratesFromRows(kind, rows, map) {
  const items = []; let skipped = 0;
  const g = (r, f) => (map[f] >= 0 ? String(r[map[f]] ?? '').trim() : '');
  const money0 = (x) => { const v = parseFloat(String(x).replace(/[$,\s]/g, '')); return Number.isFinite(v) && v >= 0 ? v : null; };
  const date = (x) => { if (/^\d{4}-\d\d-\d\d/.test(x)) return x.slice(0, 10); const t = Date.parse(x); return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : ''; };
  for (const r of rows.slice(1)) {
    const rate = money0(g(r, 'rate'));
    if (kind === 'equipment') {
      const code = g(r, 'code'), desc = g(r, 'desc');
      if ((!code && !desc) || rate == null) { skipped++; continue; }
      items.push({ code, desc, size: g(r, 'size'), rate, effective: date(g(r, 'effective')), source: /fema|schedule/i.test(g(r, 'source')) ? 'fema' : 'local', notes: g(r, 'notes') });
    } else {
      const position = g(r, 'position');
      if (!position || rate == null) { skipped++; continue; }
      items.push({ position, rate, otRate: money0(g(r, 'otRate')), fringe: g(r, 'fringe'), effective: date(g(r, 'effective')), notes: g(r, 'notes') });
    }
  }
  return { items, skipped };
}
/** CSV rows (header first) for a rate list; the import reads the same headers back. */
export function rateRows(kind, list) {
  const F = kind === 'equipment' ? EQUIP_FIELDS : LABOR_FIELDS;
  const rows = [Object.values(F).map(f => f.label)];
  for (const r of list.filter(x => !x.deletedAt)) rows.push(Object.keys(F).map(k => k === 'source' ? RATE_SOURCES[r.source] || r.source || '' : r[k] ?? ''));
  return rows;
}

/**
 * Task time entries as force account labor lines not yet brought in
 * (src 'tt:<taskId>:<entryId>'). Only closed entries with hours count. The
 * rate is the labor rate list entry for the entry's position in effect that
 * day; with none, the line comes in at $0 with needsRate set, to be edited.
 * Exercise tasks only become exercise lines and real tasks only real lines.
 */
export function linesFromTaskTime(tasks, existing, { labor = [], exercise = false, dateOf = d10 } = {}) {
  const have = new Set(existing.filter(l => !l.deletedAt).map(l => l.src).filter(Boolean));
  const out = [];
  for (const t of tasks) {
    if (t.deletedAt || !!t.exercise !== !!exercise) continue;
    for (const e of t.time || []) {
      const src = `tt:${t.id}:${e.id}`;
      if (!e.end || !(n(e.hours) > 0) || have.has(src)) continue;
      const date = dateOf(e.start), r = matchRate(labor, e.position, date);
      out.push({ src, kind: 'labor', cat: t.paCat || 'B', date, hours: n(e.hours), rate: r ? n(r.rate) : 0, otHours: null, otRate: r ? otRateOf(r) : null,
        rateId: r?.id || null, rateRef: r ? rateLabel('labor', r) : '', rateEff: r?.effective || '', needsRate: !r,
        who: `${e.who}${e.position ? `, ${e.position}` : ''}`, desc: `Task ${t.code || ''}: ${t.title || ''}`.trim(), taskId: t.id, exercise: !!t.exercise });
    }
  }
  return out;
}

/** Resource requests with a cost, as lines not yet brought in. */
export function linesFromRequests(requests, existing) {
  const have = new Set(existing.filter(l => !l.deletedAt).map(l => l.src).filter(Boolean));
  return requests.filter(r => !r.deletedAt && n(r.cost) > 0 && ['arrived', 'released', 'ordered'].includes(r.status) && !have.has(`req:${r.id}`))
    .map(r => ({ src: `req:${r.id}`, kind: r.source === 'mutual' ? 'mutualaid' : 'contract', cat: 'B', desc: `Request ${r.n ? `#${r.n}: ` : ''}${Math.max(1, +r.qty || 1)} x ${r.kind || 'resource'}${r.type ? `, ${r.type}` : ''}${r.supplier ? `, ${r.supplier}` : ''}${r.orderNo ? ` (order ${r.orderNo})` : ''}`, amount: n(r.cost), date: String(r.arrivedAt || r.createdAt || '').slice(0, 10) }));
}

// ── grants ─────────────────────────────────────────────────────────────
/** Spending, match, time used, burn and the next report for one grant. */
export function grantStatus(g, now = Date.now()) {
  const sp = (g.spend || []).filter(s => !s.deletedAt);
  const spent = r2(sp.filter(s => !s.match).reduce((s, x) => s + n(x.amount), 0)), match = r2(sp.filter(s => s.match).reduce((s, x) => s + n(x.amount), 0));
  const awarded = n(g.awarded), matchNeed = r2(awarded * n(g.matchPct) / 100);
  const start = Date.parse(g.start), end = Date.parse(`${g.end}T23:59:59`);
  const timePct = start && end && end > start ? Math.max(0, Math.min(100, Math.round(((now - start) / (end - start)) * 100))) : null;
  const spentPct = awarded ? Math.round((spent / awarded) * 100) : 0;
  const reports = (g.reports || []).filter(x => !x.done).sort((a, b) => String(a.due).localeCompare(String(b.due)));
  const next = reports[0] || null, nextDays = next ? Math.floor((Date.parse(`${next.due}T23:59:59`) - now) / DAY) : null;
  const daysLeft = end ? Math.floor((end - now) / DAY) : null;
  const flags = [];
  if (spent > awarded) flags.push('over');
  if (timePct != null && timePct - spentPct >= 25 && daysLeft >= 0) flags.push('behind');
  if (matchNeed && match < matchNeed * Math.min(1, spentPct / 100)) flags.push('match');
  if (next && nextDays < 0) flags.push('reportLate'); else if (next && nextDays <= 14) flags.push('reportSoon');
  if (daysLeft != null && daysLeft >= 0 && daysLeft <= 90 && spent < awarded) flags.push('ending');
  return { spent, match, awarded, remaining: r2(awarded - spent), matchNeed, matchLeft: r2(Math.max(0, matchNeed - match)), spentPct, timePct, next, nextDays, daysLeft, flags };
}
export const FLAG_TEXT = { over: 'Spent more than awarded', behind: 'Spending behind the calendar', match: 'Local match behind spending', reportLate: 'Report late', reportSoon: 'Report due within 14 days', ending: 'Ends within 90 days with money left' };

const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
export const csv = (rows) => rows.map(r => r.map(q).join(',')).join('\r\n');
export const money = (x) => `$${n(x).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
