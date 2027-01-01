// Accounts: pure helpers shared by the sign-in gate, the accept page, the
// account page and the developer console. No DOM, storage or network here,
// so the rules can be tested on their own (test/accounts.test.mjs).

export const ROLE_RANK = { partner: 1, viewer: 2, editor: 3, admin: 4 };
export const ROLE_LABEL = { admin: 'Agency Admin', editor: 'Agency User', viewer: 'Agency User, view only', partner: 'Partner' };
export const MIN_PASSWORD = 12;

const B64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
/** Base64url without padding. */
export function b64url(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    const left = bytes.length - i;
    out += B64URL[(n >> 18) & 63] + B64URL[(n >> 12) & 63] + (left > 1 ? B64URL[(n >> 6) & 63] : '') + (left > 2 ? B64URL[n & 63] : '');
  }
  return out;
}
/** A link token like the server's: 32 random bytes, base64url (43 characters). The server makes the real ones; this is for tests and tools. */
export function newToken(bytes = 32, rand = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n))) {
  return b64url(rand(bytes));
}

/** p***@d***.com, the same as private.mask_email on the server. */
export function maskEmail(e) {
  const s = String(e || '');
  const at = s.indexOf('@');
  if (at < 1) return '***';
  const local = s.slice(0, at), domain = s.slice(at + 1);
  const tld = /\.([^.]+)$/.exec(domain);
  return `${local[0]}***@${domain.slice(0, 1)}***${tld ? `.${tld[1]}` : ''}`;
}

export const emailOk = (e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(e || '').trim()) && String(e).trim().length <= 254;

const COMMON = ['password', 'passw0rd', '123456', '12345678', 'qwerty', 'letmein', 'welcome', 'iloveyou', 'admin', 'firefighter', 'emergency', 'changeme', 'abc123', 'monkey', 'dragon'];
const compact = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * What is wrong with a new password, as short sentences; an empty list means it is fine.
 * Checked: at least 12 characters, at most 72 (the server's limit), not the
 * same character over and over, not a common password, and not built from the
 * person's email or the agency's name.
 */
export function passwordProblems(pw, { email = '', agency = '', name = '' } = {}) {
  const p = String(pw || ''), out = [];
  if (p.length < MIN_PASSWORD) out.push(`Use at least ${MIN_PASSWORD} characters.`);
  if (new TextEncoder().encode(p).length > 72) out.push('Use at most 72 characters.');
  const c = compact(p);
  if (p && /^(.)\1*$/.test(p)) out.push('Do not repeat one character.');
  if (c && COMMON.some(w => c.includes(w) && c.length - w.length < 6)) out.push('That is too close to a common password.');
  const local = compact(String(email).split('@')[0]), dom = compact(String(email).split('@')[1]?.split('.')[0]);
  if ((local.length >= 3 && c.includes(local)) || (dom.length >= 4 && c.includes(dom))) out.push('Do not use your email address in it.');
  const ag = compact(agency), words = String(agency || '').toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length >= 5);
  if ((ag.length >= 4 && c.includes(ag)) || words.some(w => c.includes(w))) out.push('Do not use the agency name in it.');
  const nm = String(name || '').toLowerCase().split(/[^a-z]+/).filter(w => w.length >= 4);
  if (nm.some(w => c.includes(w))) out.push('Do not use your name in it.');
  return out;
}

/** A rough strength hint (0 to 4) for the meter. The rules above decide what is allowed. */
export function passwordStrength(pw) {
  const p = String(pw || '');
  if (p.length < MIN_PASSWORD) return { score: 0, label: 'Too short' };
  const kinds = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter(r => r.test(p)).length;
  const unique = new Set(p).size;
  let s = 1 + (p.length >= 16) + (p.length >= 20) + (kinds >= 3) + (unique >= 10);
  if (unique < 6) s = 1;
  s = Math.min(4, s);
  return { score: s, label: ['Too short', 'Weak', 'Fair', 'Good', 'Strong'][s] };
}

/**
 * The role a person ends up with when they accept an invite. An invite adds a
 * role and never lowers a higher one they already hold actively; a removed or
 * pending membership takes the invited role. Same rule as accept_invite().
 */
export function mergeRole(existingRole, existingStatus, invitedRole) {
  if (existingStatus === 'active' && (ROLE_RANK[existingRole] || 0) >= (ROLE_RANK[invitedRole] || 0)) return existingRole;
  return invitedRole;
}

/** What the accept page says for each state invite_info() can return. */
export function inviteStateText(state) {
  const ask = 'Ask your agency admin for a new link.';
  return ({
    valid: { ok: true, title: 'You are invited', body: '' },
    used: { ok: false, title: 'This invite was already used', body: `If you used it, sign in to EM Toolkit. If not, ${ask[0].toLowerCase()}${ask.slice(1)}` },
    expired: { ok: false, title: 'This invite has expired', body: `Invite links work for 7 days. ${ask}` },
    revoked: { ok: false, title: 'This invite was canceled', body: `A newer link may have replaced it. ${ask}` },
    inactive: { ok: false, title: 'This agency is not active', body: 'Its access is paused. Contact your agency admin.' },
    unknown: { ok: false, title: 'This invite link is not valid', body: `Check that you opened the whole link from the email. ${ask}` },
  })[state] || { ok: false, title: 'This invite link is not valid', body: ask };
}

/** The folder the toolkit is served from, from a page URL (drops the page, query and hash). */
export function siteBase(href) {
  const u = String(href || '').split('#')[0].split('?')[0];
  return u.endsWith('/') ? u : u.slice(0, u.lastIndexOf('/') + 1);
}
export const inviteLink = (base, token) => `${siteBase(base)}accept.html?t=${encodeURIComponent(token)}`;

/** Memberships that give access: active, in an active agency. */
export const usable = (memberships) => (memberships || []).filter(m => m.status === 'active' && m.agency_status === 'active');

/** A profile is set up when it has a name and a title or position (2 to 120 characters each). */
export function profileProblems(p) {
  const out = [], n = String(p?.display_name || '').trim(), t = String(p?.title || '').trim();
  if (n.length < 2) out.push('Type your full name.');
  if (t.length < 2) out.push('Type your title or position.');
  if (n.length > 120 || t.length > 120) out.push('Keep each answer to 120 characters.');
  return out;
}
export const profileComplete = (p) => !profileProblems(p).length;

/**
 * What the sign-in gate does with a page.
 *   require  login is required (EMT_REQUIRE_LOGIN, a page that always needs it, or the test hook)
 *   local    ?local=1 was asked for (honored only when login is not required)
 *   session  there is a signed-in session on this device
 *   aal      { currentLevel, nextLevel } from Supabase MFA
 *   access   my_access() from the server, or null
 *   offline  the server could not be reached to check
 *   allowUnlinked  the page works for any signed-in account (the Account page)
 *   profile  the account's profile row; an unfinished one gives 'profile' (set it up first)
 * Returns 'local' | 'open' | 'signin' | 'mfa' | 'offline' | 'error' | 'notlinked' | 'pending' | 'suspended' | 'profile'.
 * 'offline' opens the page with a note (a signed-in device in the field keeps working);
 * 'error' (the server answered, but not with access) shows the error with Try again.
 */
export function gateDecision({ require, local, session, aal, access, offline, allowUnlinked, profile, shared = false } = {}) {
  if (local && !require) return 'local';
  // A shared EOC device an admin opened to anyone: no sign-in, a typed name instead (js/shareddevice.js).
  if (!session && shared) return 'shared';
  if (!require) return 'open';
  if (!session) return 'signin';
  if (aal && aal.nextLevel === 'aal2' && aal.currentLevel !== 'aal2') return 'mfa';
  if (!access) return offline ? 'offline' : 'error';
  // profile: the account's profile row, or undefined when it could not be read (then it does not block).
  // The Account page (allowUnlinked) stays open so the person can fix it there.
  const open = () => (!allowUnlinked && profile !== undefined && !profileComplete(profile) ? 'profile' : 'open');
  if (allowUnlinked) return 'open';
  if (access.developer) return open();
  const m = access.memberships || [];
  if (usable(m).length) return open();
  if (m.some(x => x.status === 'active')) return 'suspended';
  if (m.some(x => x.status === 'pending')) return 'pending';
  return 'notlinked';
}

/**
 * "View as": a developer sees the screens as a role in one agency. Client side
 * only, and only for an account the server said is a developer this session.
 * Returns the membership to show, or null when it does not apply.
 */
export function viewAsMembership(access, viewAs) {
  if (!access?.developer || !viewAs?.agency_id || !ROLE_RANK[viewAs.role]) return null;
  return { agency_id: viewAs.agency_id, role: viewAs.role, status: 'active', viewAs: true, custom_role: viewAs.custom_role || null,
    agency: { id: viewAs.agency_id, name: viewAs.agency_name || 'Agency', kind: viewAs.kind || '', county: '', status: 'active' } };
}

/** "3 days ago"-style text for an invite's expiry. */
export function expiresText(iso, now = Date.now()) {
  if (!iso) return 'no expiry';
  const ms = Date.parse(iso) - now;
  if (ms <= 0) return 'expired';
  const h = Math.round(ms / 3600000);
  return h < 24 ? `expires in ${Math.max(1, h)} hour${h === 1 ? '' : 's'}` : `expires in ${Math.round(h / 24)} day${Math.round(h / 24) === 1 ? '' : 's'}`;
}

/** An open, used, revoked or expired invite row, as a word for tables. */
export function inviteRowState(i, now = Date.now()) {
  if (i.accepted_at) return 'used';
  if (i.revoked_at) return 'revoked';
  if (i.expires_at && Date.parse(i.expires_at) <= now) return 'expired';
  return 'open';
}

const escH = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** "December 17, 2026" for an ISO time, in the inviter's time zone (or UTC in tests). */
export function longDay(iso, utc = false) {
  const d = new Date(iso); if (Number.isNaN(d.getTime())) return '';
  return utc ? `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}` : `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
}

/**
 * The invite email the inviter sends from their own email program: subject,
 * plain text and simple HTML. Says who invited them, the agency, the role,
 * the link and when it stops working.
 */
export function inviteEmail({ agency, role, link, expiresAt, inviter = '', inviterEmail = '', name = '', utc = false }) {
  const r = ROLE_LABEL[role] || role, until = longDay(expiresAt, utc);
  const who = inviter && inviterEmail && inviter !== inviterEmail ? `${inviter} (${inviterEmail})` : (inviter || inviterEmail || 'Your agency admin');
  const subject = `You're invited to ${agency} on EM Toolkit`;
  const text = [name ? `${name},` : 'Hello,', '',
    `${who} invited you to join ${agency} on EM Toolkit as ${r}.`, '',
    'Open this link to set up your account and join:', link, '',
    `The link works once and stops working on ${until}.`, '',
    'If you did not expect this, ignore it.'].join('\n');
  const html = `<p>${escH(name ? `${name},` : 'Hello,')}</p>
<p>${escH(who)} invited you to join <b>${escH(agency)}</b> on EM Toolkit as <b>${escH(r)}</b>.</p>
<p><a href="${escH(link)}">Set up your account and join</a></p>
<p style="color:#555;font-size:13px">Or copy this link: ${escH(link)}</p>
<p style="color:#555;font-size:13px">The link works once and stops working on ${escH(until)}.</p>
<p style="color:#555;font-size:13px">If you did not expect this, ignore it.</p>`;
  return { subject, text, html };
}
/** A file name for the email: invite-agency-name-person.eml */
export const emlName = (agency, email) => `invite-${`${agency}-${String(email).split('@')[0]}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60)}.eml`;
