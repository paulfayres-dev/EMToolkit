// Incident analytics: resources by category over Operational Periods, and
// the requests that went outside the jurisdiction. Pure functions over
// records, so the policy room dashboard and tests share them.

/** Resource categories, in fixed color order. Anything unmatched is Other. */
export const RES_CATS = [
  { id: 'fire', label: 'Fire', re: /engine|tender|ladder|quint|brush|tifmas|fire|truck co/i },
  { id: 'ems', label: 'EMS', re: /ambul|ambus|medic|\bems\b|medical/i },
  { id: 'sar', label: 'Search & rescue', re: /search|rescue|usar|swift ?water|k-?9/i },
  { id: 'law', label: 'Law enforcement', re: /law|police|sheriff|\bdps\b|patrol|trooper/i },
  { id: 'air', label: 'Aircraft', re: /aircraft|helicopter|\bhelo\b|\bair\b|airtanker|\buas\b|drone|fixed.?wing/i },
  { id: 'works', label: 'Public works & equipment', re: /dozer|excavat|loader|dump|generator|public works|utility|debris|chainsaw|heavy|backhoe|crane|pump/i },
  { id: 'other', label: 'Other', re: null },
];
export function categoryOf(type = '', name = '') {
  const s = `${type} ${name}`;
  for (const c of RES_CATS) if (c.re && c.re.test(s)) return c.id;
  return 'other';
}
const onDuring = (r, a, b) => Date.parse(r.checkIn) < b && (!r.checkOut || Date.parse(r.checkOut) >= a);

/** Resource units on the incident at any time in each Operational Period, by category. */
export function resourcesByPeriod(periods, roster) {
  const res = roster.filter(r => r.kind === 'resource' && !r.deletedAt && r.checkIn);
  return periods.map(p => {
    const a = Date.parse(p.start), b = Date.parse(p.end);
    const counts = Object.fromEntries(RES_CATS.map(c => [c.id, 0]));
    for (const r of res) if (onDuring(r, a, b)) counts[categoryOf(r.type, r.name)]++;
    return { id: p.id, n: p.n, start: p.start, end: p.end, counts, total: Object.values(counts).reduce((x, y) => x + y, 0) };
  });
}
/** Plain-language trend: last Operational Period against the one before, by category. */
export function trendText(rows) {
  if (rows.length < 2) return '';
  const [a, b] = rows.slice(-2);
  const ch = RES_CATS.map(c => [c.label, b.counts[c.id] - a.counts[c.id]]).filter(([, d]) => d);
  const tot = b.total - a.total;
  const head = `Operational Period ${b.n} against ${a.n}: ${tot === 0 ? 'no change overall' : `${tot > 0 ? 'up' : 'down'} ${Math.abs(tot)} overall`} (${a.total} to ${b.total})`;
  return ch.length ? `${head}. ${ch.map(([l, d]) => `${l} ${d > 0 ? '+' : '−'}${Math.abs(d)}`).join(', ')}.` : `${head}.`;
}
/** Sources that mean help from outside the jurisdiction. */
export const OUTSIDE = ['mutual', 'regional', 'state', 'federal', 'emac', 'ngo'];
const stepAt = (r, st) => (r.history || []).find(h => h.status === st)?.at || null;
/**
 * Requests that went (or are going) outside: ordered from an outside source,
 * or tried locally and now heading up the ladder. Milestones for a timeline.
 */
export function outsideHelp(requests) {
  return requests.filter(r => !r.deletedAt && (OUTSIDE.includes(r.source) || (r.tried || []).length))
    .map(r => ({ r, asked: r.requestedAt, approved: r.approvedAt || null, ordered: r.orderedAt || null, enroute: stepAt(r, 'enroute'), arrived: r.arrivedAt || stepAt(r, 'arrived'), released: r.releasedAt || null }))
    .sort((a, b) => (a.r.n || 0) - (b.r.n || 0));
}
