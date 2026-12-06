// Joint Information Center (ESF 15): the rules behind the page, free of the
// DOM so they can be tested. Public messages drafted by the PIO and approved
// and delivered by the Policy Group, media inquiries, rumor control and the
// briefing schedule.

export const MSG_KINDS = {
  release: { label: 'News release', limit: null },
  social: { label: 'Social media post', limit: 280, limitNote: 'X (Twitter) allows 280 characters; Facebook and Nextdoor allow more' },
  alert: { label: 'Wireless or broadcast alert text', limit: 360, limitNote: 'WEA allows 360 characters (90 on older phones); draft and send the alert itself from Evacuation & Shelter' },
  web: { label: 'Website update', limit: null },
  talking: { label: 'Talking points', limit: null },
  script: { label: 'Phone line or call center script', limit: null },
};
/** Message status, in workflow order. The PIO drafts; the Policy Group approves and delivers. */
export const MSG_STATUS = {
  draft: { label: 'Draft', color: '#a3b1c2' },
  review: { label: 'Awaiting Policy Group', color: '#ffd166' },
  returned: { label: 'Changes requested', color: '#ff9f1c' },
  approved: { label: 'Approved, not yet delivered', color: '#4cc9f0' },
  released: { label: 'Delivered', color: '#2ee6a6' },
  withdrawn: { label: 'Withdrawn', color: '#6b7a8c' },
};
const live = (r) => r && !r.deletedAt;
export const awaiting = (m) => live(m) && m.status === 'review';

/** Exercise messages start and end with this line, so a copy can never pass for a real one. */
export const EX_LINE = 'EXERCISE EXERCISE EXERCISE';
/** The text as it goes out: wrapped in the exercise line for an exercise. */
export function outText(body, exercise) {
  const b = String(body || '').trim();
  if (!exercise) return b;
  const core = b.replace(new RegExp(`^${EX_LINE}\\s*`, 'i'), '').replace(new RegExp(`\\s*${EX_LINE}$`, 'i'), '').trim();
  return `${EX_LINE}\n${core}\n${EX_LINE}`;
}
/** Character count against the kind's limit: { n, limit, over }. */
export function charCheck(kind, body) {
  const limit = MSG_KINDS[kind]?.limit || null, n = [...String(body || '')].length;
  return { n, limit, over: !!limit && n > limit, legacyOver: kind === 'alert' && n > 90 };
}

/**
 * Save an edit. A change to the words of a message that is awaiting approval,
 * approved or returned makes a new version and sends it back to Draft: an
 * approval is for the words approved, not for what they become later.
 * Returns the fields to store and whether approval was cleared.
 */
export function editMessage(m, { title, kind, audience, body, bodyEs }, by, at) {
  const changed = (body ?? m.body) !== m.body || (bodyEs ?? m.bodyEs) !== m.bodyEs;
  const versions = [...(m.versions || [])];
  if (changed) versions.push({ v: versions.length + 1, body, bodyEs: bodyEs || '', by, at });
  const reset = changed && ['review', 'approved', 'returned'].includes(m.status);
  return { fields: { title, kind, audience, body, bodyEs: bodyEs || '', versions, ...(reset ? { status: 'draft' } : {}) }, reset, changed };
}
/** A decision by a Policy Group member. */
export function decide(m, { decision, by, title, comment = '' }, at) {
  const approvals = [...(m.approvals || []), { decision, by, title, comment, at, v: (m.versions || []).length }];
  return { approvals, status: decision === 'approve' ? 'approved' : 'returned' };
}
/** The approval that stands for the current words, if any. */
export function standingApproval(m) {
  const v = (m.versions || []).length, a = (m.approvals || []).filter(x => x.v === v);
  const last = a[a.length - 1];
  return last?.decision === 'approve' ? last : null;
}
/** Whether a message can be delivered: approved, and the approval is for the current version. */
export const canDeliver = (m) => m.status === 'approved' && !!standingApproval(m);

// ── media inquiries ────────────────────────────────────────────────────
export const MEDIA_STATUS = {
  new: { label: 'New', color: '#ffd166' },
  assigned: { label: 'Assigned', color: '#4cc9f0' },
  answered: { label: 'Answered', color: '#2ee6a6' },
  declined: { label: 'Declined or referred', color: '#6b7a8c' },
};
export const mediaOpen = (q) => live(q) && ['new', 'assigned'].includes(q.status);
/** Minutes to the deadline (negative when past), or null. */
export function minsLeft(q, now = Date.now()) { return q.deadline ? Math.round((Date.parse(q.deadline) - now) / 60000) : null; }
export const overdue = (q, now = Date.now()) => mediaOpen(q) && q.deadline && Date.parse(q.deadline) < now;

// ── rumors ─────────────────────────────────────────────────────────────
export const SPREAD = {
  low: { label: 'A few people', color: '#4cc9f0', rank: 1 },
  medium: { label: 'Spreading', color: '#ffd166', rank: 2 },
  high: { label: 'Widespread or harmful', color: '#ff3b5c', rank: 3 },
};
export const RUMOR_STATUS = {
  open: { label: 'Checking the facts', color: '#ffd166' },
  verified: { label: 'Facts verified', color: '#4cc9f0' },
  responded: { label: 'Response out', color: '#2ee6a6' },
  closed: { label: 'Closed', color: '#6b7a8c' },
};
export const rumorOpen = (r) => live(r) && r.status !== 'closed';
/** A message draft that answers a rumor with the verified facts. */
export function rumorDraft(r) {
  return { title: `Rumor control: ${r.heard.slice(0, 60)}`, kind: 'social', audience: 'Public',
    body: `We have heard reports that ${r.heard.replace(/\.$/, '')}. ${r.facts ? `The facts: ${r.facts.replace(/\.$/, '')}.` : 'Here are the facts:'} Please share information only from official sources.` };
}

// ── briefings ──────────────────────────────────────────────────────────
export const BRIEF_KINDS = { press: 'Press conference', media: 'Media briefing', live: 'Social media live', community: 'Community meeting', internal: 'Briefing for officials' };
export const BRIEF_STATUS = { scheduled: { label: 'Scheduled', color: '#4cc9f0' }, held: { label: 'Held', color: '#2ee6a6' }, cancelled: { label: 'Cancelled', color: '#6b7a8c' } };
/** The next scheduled briefing at or after now. */
export function nextBriefing(bs, now = Date.now()) {
  return bs.filter(b => live(b) && b.status === 'scheduled' && Date.parse(b.at) >= now - 15 * 60000).sort((a, b) => a.at.localeCompare(b.at))[0] || null;
}

// ── summary ────────────────────────────────────────────────────────────
/** The JIC picture in plain words for the briefing. */
export function statusText({ incident, msgs = [], media = [], rumors = [], briefings = [], now = Date.now() }) {
  const L = [], M = msgs.filter(live);
  L.push(`Joint Information Center (ESF 15)${incident ? ` for ${incident.name}` : ''}${incident?.exercise ? ' (EXERCISE)' : ''}, ${new Date(now).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}.`);
  const by = (s) => M.filter(m => m.status === s);
  L.push(`Messages: ${by('released').length} delivered, ${by('approved').length} approved and waiting to go out, ${by('review').length} awaiting the Policy Group, ${by('returned').length} returned for changes, ${by('draft').length} in draft.`);
  if (by('review').length) L.push(`Awaiting approval: ${by('review').map(m => m.title).join('; ')}.`);
  const lastOut = by('released').sort((a, b) => (b.release?.at || '').localeCompare(a.release?.at || ''))[0];
  if (lastOut) L.push(`Last delivered: ${lastOut.title}${lastOut.release?.at ? ` at ${new Date(lastOut.release.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}` : ''}${lastOut.release?.channels?.length ? ` (${lastOut.release.channels.join(', ')})` : ''}.`);
  const mo = media.filter(mediaOpen), od = media.filter(q => overdue(q, now));
  L.push(`Media inquiries: ${mo.length} open${od.length ? `, ${od.length} past deadline (${od.map(q => q.outlet).join(', ')})` : ''}.`);
  const ro = rumors.filter(rumorOpen).sort((a, b) => (SPREAD[b.spread]?.rank || 0) - (SPREAD[a.spread]?.rank || 0));
  if (ro.length) L.push(`Rumors being worked: ${ro.map(r => `${r.heard} (${SPREAD[r.spread]?.label.toLowerCase() || 'spread unknown'}; ${RUMOR_STATUS[r.status].label.toLowerCase()})`).join('; ')}.`);
  else L.push('No open rumors.');
  const nb = nextBriefing(briefings, now);
  if (nb) L.push(`Next: ${BRIEF_KINDS[nb.kind] || 'Briefing'} at ${new Date(nb.at).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' })}${nb.place ? `, ${nb.place}` : ''}${nb.speakers ? `; speakers ${nb.speakers}` : ''}.`);
  return L.join('\n');
}
