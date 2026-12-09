// External Affairs (ESF 15, beyond the JIC): the rules behind the page, free
// of the DOM so they can be tested. Elected officials and the contacts with
// them, community relations (canvassing, town halls, outreach booths), the
// public inquiry line and social media monitoring. Public messages, media and
// rumor control stay on the Joint Information Center page.
//
// No resident or caller names anywhere: calls are tallied by topic, concerns
// heard in the field are written as the concern, and social posts as what was
// said, not who said it.

const live = (r) => r && !r.deletedAt;
const H = 3600000;

// ── elected officials ──────────────────────────────────────────────────
/** Offices in rough order of who is briefed first. `level` groups them. */
export const OFFICES = {
  county_judge: { label: 'County Judge', level: 'county' },
  commissioner: { label: 'County Commissioner', level: 'county' },
  sheriff: { label: 'Sheriff', level: 'county' },
  mayor: { label: 'Mayor', level: 'city' },
  council: { label: 'City Council member', level: 'city' },
  city_manager: { label: 'City Manager', level: 'city' },
  state_rep: { label: 'State Representative', level: 'state' },
  state_sen: { label: 'State Senator', level: 'state' },
  governor: { label: "Governor's office", level: 'state' },
  us_rep: { label: 'U.S. Representative', level: 'federal' },
  us_sen: { label: 'U.S. Senator', level: 'federal' },
  school: { label: 'School board or superintendent', level: 'local' },
  tribal: { label: 'Tribal leader', level: 'tribal' },
  other: { label: 'Other', level: 'local' },
};
export const LEVELS = { county: 'County', city: 'City', state: 'State', federal: 'Federal', tribal: 'Tribal', local: 'Other local' };
export const CONTACT_KINDS = {
  briefing: { label: 'We briefed them', inbound: false },
  inquiry: { label: 'Inquiry from their office', inbound: true },
  request: { label: 'Request for help for a constituent or area', inbound: true },
  visit: { label: 'Visit or tour', inbound: false },
};
export const CONTACT_STATUS = {
  open: { label: 'Waiting on us', color: '#ffd166' },
  answered: { label: 'Answered', color: '#2ee6a6' },
  scheduled: { label: 'Scheduled', color: '#4cc9f0' },
  done: { label: 'Done', color: '#2ee6a6' },
  cancelled: { label: 'Cancelled', color: '#6b7a8c' },
};
export const contactOpen = (c) => live(c) && ['open', 'scheduled'].includes(c.status);
/** An inquiry or request is overdue when it is still waiting on us past its due time. */
export const contactOverdue = (c, now = Date.now()) => live(c) && c.status === 'open' && !!c.due && Date.parse(c.due) < now;
/** The latest briefing for each official on the roster, and who has had none this incident. */
export function briefed(officials = [], contacts = []) {
  const last = new Map();
  for (const c of contacts.filter(live)) if (c.kind === 'briefing' || (c.kind === 'visit' && c.status === 'done')) for (const id of c.officials || []) if (!last.has(id) || c.at > last.get(id)) last.set(id, c.at);
  const O = officials.filter(live);
  return { last, notYet: O.filter(o => !last.has(o.id)) };
}

// ── community relations ────────────────────────────────────────────────
export const OUTREACH_KINDS = {
  canvass: { label: 'Door-to-door canvass' },
  townhall: { label: 'Town hall or community meeting' },
  booth: { label: 'Table or booth (DRC, POD, shelter)' },
  faith: { label: 'Faith or community group' },
  other: { label: 'Other' },
};
export const OUTREACH_STATUS = {
  planned: { label: 'Planned', color: '#a3b1c2' },
  out: { label: 'In the field', color: '#4cc9f0' },
  done: { label: 'Done', color: '#2ee6a6' },
  cancelled: { label: 'Cancelled', color: '#6b7a8c' },
};
export const LANGUAGES = { es: 'Spanish', vi: 'Vietnamese', zh: 'Chinese', ar: 'Arabic', asl: 'ASL', other: 'Other' };
/** Follow-ups still owed from an outreach record. */
export const followOpen = (o) => live(o) ? Math.max(0, (+o.followups || 0) - (+o.followupsDone || 0)) : 0;
export function outreachTotals(list = []) {
  const L = list.filter(o => live(o) && o.status !== 'cancelled');
  const sum = (k) => L.reduce((s, o) => s + (+o[k] || 0), 0);
  const langs = {};
  for (const o of L) for (const l of o.languages || []) langs[l] = (langs[l] || 0) + 1;
  return { n: L.length, out: L.filter(o => o.status === 'out').length, doors: sum('doors'), contacts: sum('contacts'), flyers: sum('flyers'), attendance: sum('attendance'), follow: L.reduce((s, o) => s + followOpen(o), 0), langs };
}

// ── public inquiry line ────────────────────────────────────────────────
export const TOPICS = {
  shelter: 'Shelters and housing',
  evac: 'Evacuation and re-entry',
  roads: 'Roads and closures',
  power: 'Power and utilities',
  water: 'Water (boil notice, supply)',
  debris: 'Debris pickup',
  aid: 'Disaster aid (FEMA, SBA, insurance)',
  missing: 'Missing person or welfare check',
  donate: 'Donating or volunteering',
  animals: 'Pets and livestock',
  health: 'Health and medical',
  rumor: 'Something they heard',
  other: 'Other',
};
/** Calls by topic in the last `hours`, most first: [[topic, count]]. */
export function callsBy(calls = [], { hours = 24, now = Date.now() } = {}) {
  const from = now - hours * H, by = {};
  for (const c of calls.filter(live)) if (Date.parse(c.at) >= from && Date.parse(c.at) <= now) by[c.topic] = (by[c.topic] || 0) + (+c.n || 1);
  return Object.entries(by).sort((a, b) => b[1] - a[1]);
}
/**
 * Topics rising: at least `min` calls in the last hour and at least twice the
 * hour before. Feeds the dashboard and tells the PIO what to answer next.
 */
export function rising(calls = [], { now = Date.now(), min = 5 } = {}) {
  const a = Object.fromEntries(callsBy(calls, { hours: 1, now })), b = Object.fromEntries(callsBy(calls, { hours: 1, now: now - H }));
  return Object.entries(a).filter(([k, n]) => n >= min && n >= 2 * (b[k] || 0)).map(([k, n]) => ({ topic: k, n, before: b[k] || 0 })).sort((x, y) => y.n - x.n);
}
/** Questions the line could not answer that still need an approved answer. */
export const FAQ_STATUS = {
  open: { label: 'Needs an answer', color: '#ffd166' },
  drafted: { label: 'Answer drafted', color: '#4cc9f0' },
  approved: { label: 'Approved for the line', color: '#2ee6a6' },
  retired: { label: 'No longer current', color: '#6b7a8c' },
};
export const faqOpen = (f) => live(f) && ['open', 'drafted'].includes(f.status);

// ── social media monitoring ────────────────────────────────────────────
export const PLATFORMS = { facebook: 'Facebook', x: 'X (Twitter)', nextdoor: 'Nextdoor', instagram: 'Instagram', tiktok: 'TikTok', youtube: 'YouTube', news: 'News site comments', other: 'Other' };
export const SENTIMENT = {
  pos: { label: 'Positive', color: '#2ee6a6', v: 1 },
  neu: { label: 'Neutral or asking', color: '#a3b1c2', v: 0 },
  neg: { label: 'Negative or angry', color: '#ff9f1c', v: -1 },
};
/** Reach estimate to rumor spread for rumor control. */
export const REACH = { few: { label: 'Under 100', spread: 'low' }, some: { label: '100 to 1,000', spread: 'medium' }, wide: { label: 'Over 1,000 or shared by a big account', spread: 'high' } };
/** Misinformation seen but not yet sent to rumor control. */
export const misUnsent = (p) => live(p) && !p.own && !!p.misinfo && !p.rumorId;
export function socialTotals(posts = [], { hours = 24, now = Date.now() } = {}) {
  const P = posts.filter(p => live(p) && !p.own && Date.parse(p.at) >= now - hours * H && Date.parse(p.at) <= now);
  const s = { pos: 0, neu: 0, neg: 0 }, topics = {};
  for (const p of P) { s[p.sentiment || 'neu']++; if (p.topic) topics[p.topic] = (topics[p.topic] || 0) + 1; }
  const own = posts.filter(p => live(p) && p.own && Date.parse(p.at) >= now - hours * H && Date.parse(p.at) <= now);
  return { n: P.length, sentiment: s, net: P.length ? Math.round((s.pos - s.neg) / P.length * 100) : 0, topics: Object.entries(topics).sort((a, b) => b[1] - a[1]), mis: P.filter(p => p.misinfo).length, own: own.length, reach: own.reduce((t, p) => t + (+p.reach || 0), 0) };
}
/** A rumor-control record (Joint Information Center) from a post. */
export function rumorFrom(p) {
  return { heard: p.text, source: `${PLATFORMS[p.platform] || 'Social media'}${p.where ? `, ${p.where}` : ''}`, spread: REACH[p.reach2]?.spread || 'medium', status: 'open', facts: '' };
}

// ── summary ────────────────────────────────────────────────────────────
const n = (x) => Number(Math.round(x || 0)).toLocaleString('en-US');
export function statusText({ incident, officials = [], contacts = [], outreach = [], calls = [], faqs = [], posts = [], now = Date.now() }) {
  const L = [];
  L.push(`External Affairs (ESF 15)${incident ? ` for ${incident.name}` : ''}${incident?.exercise ? ' (EXERCISE)' : ''}, ${new Date(now).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}.`);
  const C = contacts.filter(live), od = C.filter(c => contactOverdue(c, now)), op = C.filter(c => c.status === 'open'), b = briefed(officials, C);
  if (officials.filter(live).length) L.push(`Elected officials: ${b.last.size} briefed, ${b.notYet.length} not yet${b.notYet.length && b.notYet.length <= 6 ? ` (${b.notYet.map(o => o.name).join(', ')})` : ''}; ${op.length} inquiries or requests waiting on us${od.length ? `, ${od.length} PAST DUE` : ''}.`);
  const vis = C.filter(c => c.kind === 'visit' && c.status === 'scheduled').sort((a, b) => (a.at || '').localeCompare(b.at || ''));
  if (vis.length) L.push(`Visits scheduled: ${vis.map(v => `${v.subject || 'visit'}${v.at ? ` ${new Date(v.at).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' })}` : ''}`).join('; ')}.`);
  const t = outreachTotals(outreach);
  if (t.n) L.push(`Community relations: ${t.n} outreach efforts (${t.out} in the field now), ${n(t.doors)} doors, ${n(t.contacts)} people reached, ${n(t.attendance)} at meetings, ${n(t.flyers)} flyers${t.follow ? `; ${t.follow} follow-ups owed` : ''}.`);
  const cb = callsBy(calls, { hours: 24, now }), tot = cb.reduce((s, [, c]) => s + c, 0), rs = rising(calls, { now });
  if (tot) L.push(`Inquiry line, last 24 hours: ${n(tot)} calls; most about ${cb.slice(0, 3).map(([k, c]) => `${(TOPICS[k] || k).toLowerCase()} (${c})`).join(', ')}.${rs.length ? ` Rising: ${rs.map(r => (TOPICS[r.topic] || r.topic).toLowerCase()).join(', ')}.` : ''}`);
  const fo = faqs.filter(faqOpen);
  if (fo.length) L.push(`Questions the line cannot answer yet: ${fo.length}${fo.length <= 4 ? ` (${fo.map(f => f.q).join('; ')})` : ''}.`);
  const s = socialTotals(posts, { hours: 24, now });
  if (s.n || s.own) L.push(`Social media, last 24 hours: ${s.n} posts noted (${s.sentiment.neg} negative, ${s.sentiment.pos} positive)${s.topics.length ? `, mostly about ${s.topics.slice(0, 3).map(([k]) => (TOPICS[k] || k).toLowerCase()).join(', ')}` : ''}; ${s.mis} with misinformation${posts.filter(misUnsent).length ? `, ${posts.filter(misUnsent).length} not yet sent to rumor control` : ''}. County posts: ${s.own}${s.reach ? `, reach about ${n(s.reach)}` : ''}.`);
  return L.join('\n');
}
