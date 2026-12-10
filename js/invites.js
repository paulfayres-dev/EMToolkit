// Invite links: make one, then either download it as an email file (.eml) to
// send from your own email program, or copy the link. Shared by the Agencies
// page (an agency's admins) and the developer console.
//
// The Toolkit does not send email. The .eml opens in Outlook (or another
// email program) as a new message, addressed and ready; the inviter presses
// Send. The server stores only a hash of the link's token, so a link can be
// shown only right after it is made; "New link" makes a fresh one and the old
// one stops working.
import * as C from './cloud.js';
import { esc } from './store.js';
import { buildEml } from './brieflib.js';   // the briefings page's .eml builder (read only here)
import { inviteLink, emailOk, ROLE_LABEL, inviteRowState, expiresText, inviteEmail, emlName } from './accountlib.js';
import { SITE_URL } from './site.js';

export const NOTE = 'The Toolkit does not send this email. Download the email file, open it in Outlook or your email program, and press Send. Or copy the link and send it any way you like.';
const viaText = { eml: 'email file', link: 'link copied' };
const made = new Map();   // invite id -> the invite with its link, for this page only

async function inviter() {
  if (inviter.v) return inviter.v;
  const a = await C.access().catch(() => null);
  let name = '';
  if (a?.user_id) name = (await C.select('profiles', q => q.eq('user_id', a.user_id)).catch(() => []))[0]?.display_name || '';
  return (inviter.v = { name, email: a?.email || '' });
}
const keep = (inv) => { const r = { ...inv, link: inviteLink(SITE_URL, inv.token) }; made.set(r.invite_id, r); return r; };

/** Make an invite. Returns it with its link. */
export async function createInvite({ agency, email, role, name = '', anyEmail = false }) {
  email = String(email || '').trim().toLowerCase();
  if (!emailOk(email)) throw new Error('Check the email address.');
  return keep(await C.rpc('create_invite', { agency, email, role, name, any_email: anyEmail }));
}
/** A fresh link for an open invite (the old link stops working). */
export async function newLink(invite) { return keep(await C.rpc('resend_invite', { invite })); }
export const revokeInvite = (invite) => C.rpc('revoke_invite', { invite });

/** The result box: the link with Copy, and Download email (.eml). */
export function resultHTML(r) {
  return `<div class="invres" role="status"><p><b>Invite ready for ${esc(r.email)}</b> (${esc(ROLE_LABEL[r.role] || r.role)}, ${esc(expiresText(r.expires_at))}).</p>
    <p class="hint">${esc(NOTE)}</p>
    <div class="invlink"><input readonly value="${esc(r.link)}" aria-label="Invite link"><button class="small" data-copylink="${esc(r.invite_id)}">Copy invite link</button></div>
    <div class="btns"><button class="small primary" data-eml="${esc(r.invite_id)}">Download email (.eml)</button></div></div>`;
}

/** The invite form. dev: show the developer-only "any email" choice. */
export function formHTML({ id = 'inv', dev = false, roles = ['admin', 'editor', 'viewer', 'partner'], role = 'editor' } = {}) {
  return `<div class="invform">
    <div class="invrow"><label>Email<input id="${id}Email" type="email" autocomplete="off" placeholder="name@agency.gov"></label>
      <label><span>Name <small>(optional)</small></span><input id="${id}Name" autocomplete="off" placeholder="Jordan Smith"></label>
      <label>Role<select id="${id}Role">${roles.map(k => `<option value="${k}"${k === role ? ' selected' : ''}>${esc(ROLE_LABEL[k])}</option>`).join('')}</select></label></div>
    ${dev ? `<label class="invcheck"><input type="checkbox" id="${id}Any"> Any signed-in email may accept this link (developer only; use when their sign-in email differs)</label>` : ''}
    <div class="btns"><button class="small primary" data-invmake="${id}">Make invite</button></div>
    <div id="${id}Out"></div></div>`;
}
export function readForm(id) {
  const v = (s) => document.getElementById(id + s);
  return { email: v('Email').value.trim(), name: v('Name').value.trim(), role: v('Role').value, anyEmail: !!v('Any')?.checked };
}

/** Open invites as table rows, with New link and Revoke. */
export function rowsHTML(list) {
  if (!list.length) return '<p class="hint">No open invites.</p>';
  return `<div class="clscroll"><table class="cltab"><tr><th>Invited</th><th>Role</th><th class="hide-s">Handed out</th><th>Link</th><th></th></tr>${list.map(i => {
    const st = inviteRowState(i);
    return `<tr><td>${esc(i.email)}${i.invited_name ? `<div class="meta">${esc(i.invited_name)}</div>` : ''}</td><td>${esc(ROLE_LABEL[i.role] || i.role)}</td>
      <td class="hide-s">${i.sent_count ? `${i.sent_count}× · ${esc(viaText[i.last_sent_via] || i.last_sent_via || '')}` : (i.token_hash ? 'not yet' : 'old email invite')}</td>
      <td>${st === 'open' ? esc(expiresText(i.expires_at)) : esc(st)}</td>
      <td class="nowrap"><button class="small ghost" data-invnew="${esc(i.id)}" title="Make a new link (the old one stops working)">New link</button> <button class="small ghost danger" data-invrevoke="${esc(i.id)}">Revoke</button></td></tr>`;
  }).join('')}</table></div>`;
}

/** The .eml for an invite made on this page. */
export async function emlFor(r) {
  const me = await inviter();
  const m = inviteEmail({ agency: r.agency_name, role: r.role, link: r.link, expiresAt: r.expires_at, inviter: me.name, inviterEmail: me.email, name: r.invited_name });
  return buildEml({ to: [r.invited_name ? { name: r.invited_name, email: r.email } : r.email], subject: m.subject, text: m.text, html: m.html, id: r.invite_id });
}

/** Copy and download buttons in a result box. Returns true when it handled the click. */
export async function handleClick(t) {
  const d = t.dataset || {};
  if (d.copylink !== undefined) {
    const inp = t.closest('.invres')?.querySelector('.invlink input'); if (!inp) return true;
    try { await navigator.clipboard.writeText(inp.value); } catch { inp.select(); document.execCommand?.('copy'); }
    t.textContent = 'Copied'; setTimeout(() => { t.textContent = 'Copy invite link'; }, 2000);
    if (d.copylink) C.rpc('invite_sent', { invite: d.copylink, via: 'link' }).catch(() => {});
    return true;
  }
  if (d.eml) {
    const r = made.get(d.eml); if (!r) return true;
    const blob = new Blob([await emlFor(r)], { type: 'message/rfc822' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = emlName(r.agency_name, r.email);
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    C.rpc('invite_sent', { invite: r.invite_id, via: 'eml' }).catch(() => {});
    return true;
  }
  return false;
}
