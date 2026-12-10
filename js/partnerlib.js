// Partner View: pure helpers for what the EOC publishes to partner
// organizations and the requests partners send back. No storage or network
// here, so the rules can be tested on their own.
//
// A post is built only from what is safe to share with every partner of the
// agency: the summary the EOC writes, the Operational Period's objectives,
// counts, and map points for road closures, shelters and public health sites.
// People's names are never pulled in; the summary is free text, so the page
// asks the publisher to read it before it goes out.

const live = (r) => r && !r.deletedAt && !r.deleted_at;

export const REQ_STATUS = {
  new: { label: 'New', color: '#ffd166' },
  accepted: { label: 'Accepted', color: '#4ea8ff' },
  declined: { label: 'Declined', color: '#6b7a8c' },
  filled: { label: 'Filled', color: '#2ee6a6' },
};
export const POINT_KINDS = {
  closure: { label: 'Road closed', color: '#ff3b5c' },
  restricted: { label: 'Road restricted', color: '#ff9f1c' },
  shelter: { label: 'Shelter', color: '#80ffdb' },
  pod: { label: 'Point of dispensing', color: '#2ee6a6' },
  cooling: { label: 'Cooling center', color: '#ff9f1c' },
  warming: { label: 'Warming center', color: '#c77dff' },
  vax: { label: 'Vaccination site', color: '#2ee6a6' },
  other: { label: 'Point', color: '#4ea8ff' },
};
const PH_SITES = ['pod', 'cooling', 'warming', 'vax'];
const num = (x) => (x === null || x === undefined || x === '' ? NaN : Number(x));
const hasLL = (o) => Number.isFinite(num(o?.lat)) && Number.isFinite(num(o?.lon)) && Math.abs(num(o.lat)) <= 90 && Math.abs(num(o.lon)) <= 180;

/** What a signed-in member sees on the page: 'staff' (admin, editor) publish and answer; others read and send. */
export const viewOf = (role) => (role === 'admin' || role === 'editor' ? 'staff' : role === 'viewer' ? 'viewer' : role === 'partner' ? 'partner' : 'none');

/**
 * Map points that are safe to share: open road closures and restrictions on the
 * incident, open public health sites, and facilities marked as shelters. Never
 * STEER registrants or any other facility kind (those can be homes).
 */
export function pointsFrom({ closures = [], phactions = [], facilities = [] } = {}) {
  const out = [];
  for (const c of closures.filter(live)) {
    if (c.status === 'reopened' || !hasLL(c)) continue;
    const kind = c.status === 'closed' ? 'closure' : 'restricted';
    out.push({ lat: +c.lat, lon: +c.lon, kind, label: `${POINT_KINDS[kind].label}: ${c.road || 'road'}${c.reason ? ` (${c.reason})` : ''}`, src: `closure:${c.id}` });
  }
  for (const a of phactions.filter(live)) {
    if (a.endedAt || !PH_SITES.includes(a.kind) || !hasLL(a)) continue;
    out.push({ lat: +a.lat, lon: +a.lon, kind: a.kind, label: `${POINT_KINDS[a.kind].label}${a.title || a.where ? `: ${a.title || a.where}` : ''}`, src: `ph:${a.id}` });
  }
  for (const f of facilities) {
    if (f?.cat !== 'shelter' || !hasLL(f)) continue;
    out.push({ lat: +f.lat, lon: +f.lon, kind: 'shelter', label: `Shelter: ${f.name || 'unnamed site'}`, src: `fac:${f.id}` });
  }
  return out;
}

/** Text for a post, from the incident's situation report and Operational Period. Counts only, never names. */
export function prefillPost({ incident, sitrep, period, closures = [], phactions = [] } = {}) {
  const ex = !!incident?.exercise;
  const openC = closures.filter(c => live(c) && c.status !== 'reopened');
  const sites = phactions.filter(a => live(a) && !a.endedAt && PH_SITES.includes(a.kind));
  const parts = [];
  if (ex) parts.push('EXERCISE EXERCISE EXERCISE. This is an exercise, not a real incident.');
  const sum = (sitrep?.summary || period?.situation || '').trim();
  if (sum) parts.push(sum);
  const obj = (period?.objectives || []).map(o => (typeof o === 'string' ? o : o?.text || '')).filter(Boolean);
  if (obj.length) parts.push(`Objectives${period?.n ? ` for Operational Period ${period.n}` : ''}:\n${obj.map(o => `- ${o}`).join('\n')}`);
  const counts = [];
  if (openC.length) { const nc = openC.filter(c => c.status === 'closed').length, nr = openC.length - nc; counts.push(`${nc} road${nc === 1 ? '' : 's'} closed, ${nr} restricted`); }
  const byKind = {}; for (const a of sites) byKind[a.kind] = (byKind[a.kind] || 0) + 1;
  for (const [k, n] of Object.entries(byKind)) counts.push(`${n} ${POINT_KINDS[k].label.toLowerCase()}${n > 1 ? 's' : ''} open`);
  if (counts.length) parts.push(`Now: ${counts.join('; ')}.`);
  const name = incident?.name || 'Incident';
  return { title: `${ex ? 'EXERCISE: ' : ''}${name}${period?.n ? `, Operational Period ${period.n}` : ''}`, body: parts.join('\n\n'), exercise: ex };
}

/** Only http and https links go out to partners. Returns cleaned links or throws. */
export function cleanLinks(list = []) {
  return list.map(l => ({ label: String(l.label || '').trim(), url: String(l.url || '').trim() })).filter(l => l.url).map(l => {
    let u; try { u = new URL(l.url); } catch { throw new Error(`Not a web address: ${l.url}`); }
    if (!/^https?:$/.test(u.protocol)) throw new Error(`Links must start with http or https: ${l.url}`);
    return { label: l.label || u.hostname, url: u.href };
  });
}

export function postProblem(p) {
  if (!String(p?.title || '').trim() || p.title.trim().length < 3) return 'Give the post a title.';
  if (!String(p.body || '').trim() && !(p.points || []).length && !(p.links || []).length) return 'Write something, or add map points or links.';
  if (String(p.body || '').length > 8000) return 'Keep the post under 8,000 characters.';
  return '';
}
export function requestProblem(r) {
  if (!String(r?.from_org || '').trim()) return 'Say which organization is asking.';
  if (!String(r.what || '').trim() || r.what.trim().length < 3) return 'Say what is needed.';
  if (!String(r.contact || '').trim()) return 'Give a contact so the EOC can reach you.';
  if (r.needed_by && !Number.isFinite(Date.parse(r.needed_by))) return 'The needed-by time is not a date.';
  return '';
}

/** A partner request as fields for a local Resource Request (requests.js saveRequest). */
export function toLocalRequest(pr, incidentId) {
  const q = parseInt(String(pr.qty || '').replace(/[^\d]/g, ''), 10);
  return {
    incidentId, qty: Number.isFinite(q) && q > 0 ? q : 1, kind: String(pr.what || '').trim(), priority: 'routine',
    neededBy: pr.needed_by || '', deliverTo: pr.deliver_to || '',
    details: [pr.qty && !/^\d+$/.test(String(pr.qty).trim()) ? `Quantity asked: ${pr.qty}` : '', 'Sent through Partner View'].filter(Boolean).join('. '),
    requestingAgency: pr.from_org || '', poc: pr.contact || '', partnerRequestId: pr.id,
  };
}

/** Partner requests as CSV rows. */
export function requestRows(list = []) {
  const out = [['Sent', 'From', 'What', 'Quantity', 'Needed by', 'Deliver to', 'Contact', 'Status', 'Reply', 'Exercise']];
  for (const r of [...list].filter(live).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))) out.push([r.created_at, r.from_org, r.what, r.qty, r.needed_by || '', r.deliver_to, r.contact, REQ_STATUS[r.status]?.label || r.status, r.reply, r.exercise ? 'yes' : '']);
  return out;
}
const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
export const csv = (rows) => rows.map(r => r.map(q).join(',')).join('\n');
