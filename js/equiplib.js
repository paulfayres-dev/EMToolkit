// Equipment and supplies: pure helpers for scheduled inspections, repairs,
// kits, warranty, supply stock and expiry, scan codes, and Code 128 labels.
// No storage or network here, so the rules can be tested on their own.

export const DAY = 86400000;
const ms = (d) => (d instanceof Date ? d.getTime() : typeof d === 'number' ? d : Date.parse(d));
const dayEnd = (d) => ms(`${String(d).slice(0, 10)}T23:59:59`);

/** Starter checklists an agency can add and change. */
export const PLAN_TEMPLATES = [
  { name: 'Apparatus daily check', every_days: 1, remind_days: 0, kind: 'apparatus', steps: ['Fuel at least 3/4', 'Fluids (oil, coolant) OK', 'Lights and siren work', 'Tires and body: no damage', 'Radios on and checked', 'Pump engages (engines)', 'Tank full (engines and tenders)'] },
  { name: 'Generator monthly run', every_days: 30, remind_days: 5, kind: 'equipment', category: 'generator', steps: ['Fuel level and no leaks', 'Oil level', 'Battery and starts', 'Run under load 30 min', 'Outlets and cords OK'] },
  { name: 'SCBA monthly', every_days: 30, remind_days: 5, kind: 'equipment', steps: ['Cylinder full and in hydro date', 'Facepiece and straps', 'Regulator and low-air alarm', 'PASS device works'] },
  { name: 'Swiftwater kit quarterly', every_days: 90, remind_days: 14, kind: 'equipment', steps: ['PFDs: no tears, buckles work', 'Throw bags packed', 'Helmets', 'Rope: inspect and log use', 'Hardware: carabiners and pulleys'] },
  { name: 'Shelter trailer quarterly', every_days: 90, remind_days: 14, kind: 'equipment', steps: ['Cots count', 'Blankets count', 'Lighting works', 'Trailer lights, hitch and tires'] },
];

// ── inspections ─────────────────────────────────────────────────────────
/** Does this plan cover this item: picked by name, or by kind and category. */
export function covers(plan, r) {
  if (!r || r.deleted_at) return false;
  if ((plan.resource_ids || []).includes(r.id)) return true;
  return !!plan.kind && r.kind === plan.kind && (!plan.category || r.category === plan.category) && !(plan.resource_ids || []).length;
}
export const outcomeOf = (results = []) => (results.some(x => x.result === 'fail') ? 'fail' : 'pass');

/** Every item a plan covers, when it is next due, and whether it is ok, soon, overdue, or never inspected. */
export function dueList(resources, plans, inspections, now = Date.now()) {
  const out = [];
  for (const pl of plans) {
    if (pl.deleted_at || pl.paused) continue;
    for (const r of resources.filter(x => covers(pl, x))) {
      const last = inspections.filter(i => !i.deleted_at && i.resource_id === r.id && i.plan_id === pl.id).sort((a, b) => ms(b.at) - ms(a.at))[0] || null;
      const due = last ? ms(last.at) + pl.every_days * DAY : ms(now);
      const left = (due - ms(now)) / DAY;
      const state = !last ? 'never' : left < 0 ? 'overdue' : left <= pl.remind_days ? 'soon' : 'ok';
      out.push({ plan: pl, resource: r, last, due, daysLeft: Math.floor(left), state, failed: last?.outcome === 'fail' });
    }
  }
  const rank = { overdue: 0, never: 1, soon: 2, ok: 3 };
  return out.sort((a, b) => rank[a.state] - rank[b.state] || a.due - b.due);
}
/** Items to take out of service: overdue on a plan that says so, still in service. */
export function autoOutOfService(due) {
  const ids = new Set();
  for (const d of due) if (d.plan.auto_oos && (d.state === 'overdue' || d.state === 'never') && d.resource.status === 'in_service') ids.add(d.resource.id);
  return [...ids];
}

// ── repairs ─────────────────────────────────────────────────────────────
export function repairSummary(repairs, now = Date.now()) {
  const open = repairs.filter(r => !r.deleted_at && r.status === 'open');
  return {
    open, overdue: open.filter(r => r.due && dayEnd(r.due) < ms(now)), oos: open.filter(r => r.out_of_service),
    cost: Math.round(repairs.filter(r => !r.deleted_at && r.status !== 'cancelled').reduce((s, r) => s + (Number(r.cost) || 0), 0) * 100) / 100,
  };
}
/** Status an item should have after its repairs change: out of service while any open repair says so. */
export function statusAfterRepairs(resource, repairs) {
  const hold = repairs.some(r => !r.deleted_at && r.resource_id === resource.id && r.status === 'open' && r.out_of_service);
  if (hold) return 'out_of_service';
  return resource.status === 'out_of_service' ? 'in_service' : resource.status;
}

// ── kits and warranty ──────────────────────────────────────────────────
/** Items inside each kit or vehicle, and the top-level items. Loops are broken. */
export function kitTree(resources) {
  const live = resources.filter(r => !r.deleted_at), ids = new Set(live.map(r => r.id)), kids = new Map();
  for (const r of live) if (r.parent_id && ids.has(r.parent_id) && r.parent_id !== r.id) { if (!kids.has(r.parent_id)) kids.set(r.parent_id, []); kids.get(r.parent_id).push(r); }
  const top = live.filter(r => !r.parent_id || !ids.has(r.parent_id) || inLoop(r, live));
  return { kids, top };
}
function inLoop(r, all) { const seen = new Set([r.id]); let p = r.parent_id; while (p) { if (seen.has(p)) return true; seen.add(p); p = all.find(x => x.id === p)?.parent_id; } return false; }
/** Would putting item into parent make a loop? */
export function makesLoop(itemId, parentId, resources) { let p = parentId; const seen = new Set(); while (p) { if (p === itemId) return true; if (seen.has(p)) return true; seen.add(p); p = resources.find(x => x.id === p)?.parent_id; } return false; }
export function warrantyAlerts(resources, now = Date.now(), days = 60) {
  return resources.filter(r => !r.deleted_at && r.warranty_ends).map(r => ({ resource: r, daysLeft: Math.floor((dayEnd(r.warranty_ends) - ms(now)) / DAY) })).filter(x => x.daysLeft <= days).sort((a, b) => a.daysLeft - b.daysLeft);
}

// ── supplies ───────────────────────────────────────────────────────────
/** Low (at or under the minimum), expired, and expiring within `days`. */
export function supplyAlerts(supplies, now = Date.now(), days = 30) {
  const live = supplies.filter(s => !s.deleted_at), left = (s) => Math.floor((dayEnd(s.expires) - ms(now)) / DAY);
  return {
    low: live.filter(s => Number(s.min_qty) > 0 && Number(s.qty) <= Number(s.min_qty)),
    expired: live.filter(s => s.expires && left(s) < 0 && Number(s.qty) > 0),
    expiring: live.filter(s => s.expires && left(s) >= 0 && left(s) <= days && Number(s.qty) > 0).map(s => ({ ...s, daysLeft: left(s) })),
  };
}
/** New quantity after a move; refuses going below zero. */
export function applyMove(qty, delta) {
  const n = Math.round((Number(qty) + Number(delta)) * 100) / 100;
  if (!Number.isFinite(n)) throw new Error('Give a number.');
  if (n < 0) throw new Error(`That would leave ${n}. Only ${qty} on hand.`);
  return n;
}
/** How much each incident used, by supply. */
export function usageByIncident(moves, supplies) {
  const out = {};
  for (const m of moves) {
    if (m.deleted_at || Number(m.delta) >= 0 || !m.incident) continue;
    const s = supplies.find(x => x.id === m.supply_id), k = m.incident;
    out[k] ||= {}; const key = s ? `${s.name} (${s.unit})` : 'Removed supply';
    out[k][key] = Math.round(((out[k][key] || 0) - Number(m.delta)) * 100) / 100;
  }
  return out;
}

// ── scan codes ─────────────────────────────────────────────────────────
/** Clean a scanned value: trims, and takes ?code= from a label URL. */
export function normalizeCode(raw) {
  let s = String(raw || '').trim();
  const m = s.match(/[?#&]code=([^&#\s]+)/); if (m) s = decodeURIComponent(m[1]);
  return s.replace(/\s+/g, ' ').toUpperCase();
}
export function findCode(code, { resources = [], supplies = [] } = {}) {
  const c = normalizeCode(code); if (!c) return null;
  const r = resources.find(x => !x.deleted_at && normalizeCode(x.code) === c); if (r) return { type: 'resource', item: r };
  const s = supplies.find(x => !x.deleted_at && normalizeCode(x.code) === c); if (s) return { type: 'supply', item: s };
  return null;
}
/** A short code not already used, from a prefix: EQ-0001, SUP-0002. */
export function nextCode(prefix, used) {
  const have = new Set(used.map(normalizeCode)); let i = 1;
  while (have.has(`${prefix}-${String(i).padStart(4, '0')}`)) i++;
  return `${prefix}-${String(i).padStart(4, '0')}`;
}

// Code 128 (set B): what most phone and handheld scanners read.
const C128 = ['212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213', '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132', '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211', '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313', '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331', '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111', '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214', '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111', '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141', '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141', '114131', '311141', '411131', '211412', '211214', '211232', '2331112'];
/** Bar and space widths for a Code 128 B symbol (with checksum and stop). Printable ASCII only. */
export function code128(text) {
  const s = String(text);
  if (!s || /[^\x20-\x7e]/.test(s)) throw new Error('Codes use letters, digits and common symbols only.');
  const vals = [104, ...[...s].map(ch => ch.charCodeAt(0) - 32)];
  const check = vals.reduce((sum, v, i) => sum + v * (i || 1), 0) % 103;
  return [...vals, check].map(v => C128[v]).join('') + C128[106];
}
/** SVG for a label barcode, with quiet zones. */
export function barcodeSvg(text, h = 50) {
  const w = code128(text); let x = 10, bars = '';
  [...w].forEach((n, i) => { const k = +n; if (i % 2 === 0) bars += `<rect x="${x}" y="0" width="${k}" height="${h}"/>`; x += k; });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${x + 10} ${h}" preserveAspectRatio="none" role="img" aria-label="Barcode ${String(text).replace(/[<&"]/g, '')}"><rect width="100%" height="100%" fill="#fff"/><g fill="#000">${bars}</g></svg>`;
}

const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
export const csv = (rows) => rows.map(r => r.map(q).join(',')).join('\n');

// ── funding, disposition and custody ────────────────────────────────────
/** Why an item left the inventory. A disposed item leaves active lists but its record stays. */
export const DISPOSITIONS = { transferred: 'Transferred', sold: 'Sold', scrapped: 'Scrapped', lost: 'Lost or stolen', returned: 'Returned to owner' };
export const isDisposed = (r) => !!r?.disposition;
/** Who holds an item now: the latest custody row for it, if that row is a check-out. */
export function currentHolder(rows = [], resourceId) {
  const mine = rows.filter(x => x.resource_id === resourceId && !x.deleted_at).sort((a, b) => ms(b.at) - ms(a.at) || String(b.created_at || '').localeCompare(String(a.created_at || '')));
  const last = mine[0];
  return last && last.action === 'out' ? { holder: last.holder, person_id: last.person_id || null, since: last.at, incident: last.incident || '', row: last } : null;
}
/** Items out longer than `days`, oldest first. */
export function overdueOut(rows = [], resources = [], now = Date.now(), days = 14) {
  const out = [];
  for (const r of resources) { const h = currentHolder(rows, r.id); if (h && (ms(now) - ms(h.since)) / DAY > days) out.push({ resource: r, ...h, daysOut: Math.floor((ms(now) - ms(h.since)) / DAY) }); }
  return out.sort((a, b) => b.daysOut - a.daysOut);
}
/** Check in only what is out; check out only what is in. Returns an error message or ''. */
export function custodyProblem(rows, resourceId, action, holder) {
  const h = currentHolder(rows, resourceId);
  if (action === 'out' && h) return `Already checked out to ${h.holder}. Check it in first.`;
  if (action === 'out' && !String(holder || '').trim()) return 'Say who has it.';
  if (action === 'in' && !h) return 'It is not checked out.';
  return '';
}
/** Custody log as CSV rows, newest first. nameOf(resource_id) gives the item name. */
export function custodyRows(rows = [], nameOf = (id) => id) {
  const out = [['When', 'Item', 'Action', 'Holder', 'Incident', 'Note']];
  for (const x of [...rows].filter(r => !r.deleted_at).sort((a, b) => ms(b.at) - ms(a.at))) out.push([x.at, nameOf(x.resource_id), x.action === 'out' ? 'Checked out' : 'Checked in', x.holder, x.incident, x.note]);
  return out;
}
