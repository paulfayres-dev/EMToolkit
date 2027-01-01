// Accept an invite link: accept.html?t=<token>.
//
// The page asks the server what the link is for (invite_info, which anyone
// holding the link may ask: the agency, the role, the masked email, and
// whether the link still works). Then:
//
//  * New to the toolkit: name and password. Sign-ups are off in Supabase Auth,
//    so the browser cannot make an account (auth.signUp is refused). The
//    accept-invite edge function makes it, for the invited email only, and
//    joins it to the agency in one step (the link is the proof the person got
//    the invite). The page then signs in with that email and password.
//  * Already has an account (the function answers account_exists, or the
//    person says so): sign in, then accept with the accept_invite(token) RPC.
//  * Already signed in: one button to accept.
//
// accept_invite() on the server does the real checks: single use, not expired
// or revoked, and the signed-in email must be the invited one.
import { esc } from './store.js';
import * as C from './cloud.js';
import * as M from './mfa.js';
import { inviteStateText, passwordProblems, passwordStrength, ROLE_LABEL, emailOk, profileProblems } from './accountlib.js';

const token = new URLSearchParams(location.search).get('t') || '';
const $ = (s) => document.querySelector(s);
const S = { info: null, session: null, busy: false };
const view = (html) => { $('#view').innerHTML = html; };
const state = (cls, title, body) => `<div class="acstate ${cls}"><b>${esc(title)}</b>${body}</div>`;
const msg = (id, t, err = true) => { const m = document.getElementById(id); if (m) { m.textContent = t; m.classList.toggle('err', err); } };
const roleText = () => ROLE_LABEL[S.info.role] || S.info.role;

function pwFields(id, ctx) {
  return `<label>Password <small>(at least 12 characters)</small><input id="${id}Pw" type="password" autocomplete="new-password" data-ctx="${esc(JSON.stringify(ctx))}"></label>
    <div class="acmeter" id="${id}Meter" data-s="0" aria-hidden="true"><i></i></div><span class="meta" id="${id}Str"></span>
    <ul class="acrules" id="${id}Rules"></ul>
    <label>Type it again<input id="${id}Pw2" type="password" autocomplete="new-password"></label>`;
}
function checkPw(id) {
  const pw = $(`#${id}Pw`).value, ctx = JSON.parse($(`#${id}Pw`).dataset.ctx || '{}');
  const probs = passwordProblems(pw, ctx), s = passwordStrength(pw);
  $(`#${id}Meter`).dataset.s = s.score; $(`#${id}Meter`).firstElementChild.style.width = `${s.score * 25}%`;
  $(`#${id}Str`).textContent = pw ? `Strength: ${s.label}` : '';
  $(`#${id}Rules`).innerHTML = pw ? probs.map(p => `<li>${esc(p)}</li>`).join('') : '';
  return probs;
}
function readPw(id) {
  const probs = checkPw(id), pw = $(`#${id}Pw`).value;
  if (probs.length) throw new Error(probs[0]);
  if (pw !== $(`#${id}Pw2`).value) throw new Error('The two passwords do not match.');
  return pw;
}

async function main() {
  if (!token) { view(state('bad', 'This page needs the link from your invite', '<p>Open the invite link from your email. If you no longer have it, ask your agency admin for a new link.</p>')); return; }
  try { await C.loadLib(); } catch (e) { view(state('bad', 'Could not load', `<p>${esc(e.message)}</p>`)); return; }
  S.session = await C.session().catch(() => null);
  try { S.info = await C.rpc('invite_info', { token }); }
  catch (e) { view(state('bad', 'Could not reach the server', `<p>${esc(e.message)}</p><div class="btns"><button id="bRetry">Try again</button></div>`)); return; }
  const st = inviteStateText(S.info.state);
  if (!st.ok) {
    view(`<h1>${esc(st.title)}</h1>${state('bad', S.info.agency_name ? `Invite to ${S.info.agency_name}` : 'Invite link', `<p>${esc(st.body)}</p>`)}
      ${S.info.state === 'used' ? '<p><a href="./">Open EM Toolkit</a></p>' : ''}`);
    return;
  }
  if (S.session) renderSignedIn(); else renderChoice();
}

const head = () => `<h1>Join ${esc(S.info.agency_name)}</h1>${state('', `You are invited as ${roleText()}`, `<p>For ${esc(S.info.email_masked)}.</p>`)}`;

function renderSignedIn() {
  view(`${head()}<div class="acsec"><p>Signed in as <b>${esc(S.session.user.email || '')}</b>.</p>
    <div class="btns"><button class="primary" id="bAccept">Accept and join ${esc(S.info.agency_name)}</button><button id="bSwitch">Use another account</button></div>
    <p class="acmsg" id="acMsg" role="alert"></p></div>`);
}
function renderChoice(note = '') {
  view(`${head()}<div class="acchoice">
    <div class="acsec" id="secNew"><h2>New to EM Toolkit</h2>
      <form class="acform" id="fNew" novalidate>
        <label>Your full name<input id="nwName" autocomplete="name" maxlength="120"></label>
        <label>Title or position<input id="nwTitle" autocomplete="organization-title" maxlength="120" placeholder="Fire Marshal; EM Coordinator; Firefighter"></label>
        ${pwFields('nw', { agency: S.info.agency_name })}
        <button class="primary" type="submit">Create my account and join</button><p class="acmsg" id="nwMsg" role="alert"></p></form>
      <p class="hint">Your account uses the invited email (${esc(S.info.email_masked)}). You sign in with it and this password.</p></div>
    <div class="acsec" id="secOld"><h2>I already have an account</h2>
      <form class="acform" id="fOld" novalidate>
        <label>Email address<input id="olEmail" type="email" inputmode="email" autocomplete="email" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="name@agency.gov"></label>
        <label>Password<input id="olPw" type="password" autocomplete="current-password"></label>
        <button class="primary" type="submit">Sign in and join</button></form>
      <div class="emtlinks"><button class="linkish" id="bOtp">Email me a sign-in link</button><button class="linkish" id="bForgot">Forgot password</button></div>
      <p class="acmsg${note ? '' : ' err'}" id="olMsg" role="alert">${esc(note)}</p><div id="olMfa"></div></div></div>`);
}

async function accept(msgId) {
  try { const agency = await C.rpc('accept_invite', { token }); C.setAgency(agency); done(); }
  catch (e) { msg(msgId, /This invite is for/.test(e.message) ? `${e.message} Sign out, then sign in with the invited email.` : e.message); }
}
function done() {
  view(`<h1>You are in</h1>${state('good', `You joined ${S.info.agency_name} as ${roleText()}`, '<p>Your account is ready. If you belong to more than one agency, switch between them from the menu in the header.</p>')}
    <div class="btns"><a class="btnlink primary-link" href="./">Open EM Toolkit</a><a class="btnlink" href="account.html">Your account (two-step sign-in)</a></div>`);
}

async function createAccount() {
  let pw; try { pw = readPw('nw'); } catch (er) { msg('nwMsg', er.message); return; }
  const name = $('#nwName').value.trim();
  const title = $('#nwTitle').value.trim();
  const probs = profileProblems({ display_name: name, title });
  if (probs.length) { msg('nwMsg', probs.join(' ')); return; }
  let r;
  try { r = await C.fn('accept-invite', { token, password: pw, name }, { anon: true }); } catch { r = { status: 0, body: null }; }
  if (r.status === 200 && r.body?.ok) {
    try { await C.signInPassword(r.body.email, pw); } catch (e) { msg('nwMsg', `Your account is made and joined, but signing in failed: ${e.message} Sign in from the toolkit.`); return; }
    C.setAgency(r.body.agency_id);
    // The profile: the server saved the name; add the title. If this fails, the toolkit asks for it at sign-in.
    try { const u = (await C.session())?.user?.id; if (u) await C.update('profiles', { user_id: u }, { display_name: name, title }); } catch { /* asked again at sign-in */ }
    done();
  } else if (r.body?.code === 'account_exists') {
    renderChoice('This email already has an account. Sign in here to accept the invite.');
    $('#olEmail').focus();
  } else if (r.status === 404 || r.status === 0) {
    msg('nwMsg', 'Accounts cannot be made from invite links yet: the toolkit\'s accept-invite service is not set up. Tell your agency admin.');
  } else msg('nwMsg', r.body?.error || `The server answered ${r.status}.`);
}

document.addEventListener('input', (e) => { if (e.target.id === 'nwPw') checkPw('nw'); });
document.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (S.busy) return; S.busy = true;
  const btn = e.target.querySelector('button[type=submit]'); if (btn) btn.disabled = true;
  try {
    if (e.target.id === 'fNew') await createAccount();
    if (e.target.id === 'fOld') {
      const email = $('#olEmail').value.trim(), pw = $('#olPw').value;
      if (!emailOk(email) || !pw) { msg('olMsg', 'Type your email and password.'); return; }
      try { await C.signInPassword(email, pw); } catch (er) { msg('olMsg', er.message); return; }
      S.session = await C.session();
      const lv = await M.level().catch(() => null);
      if (lv && lv.nextLevel === 'aal2' && lv.currentLevel !== 'aal2') { $('#olMfa').innerHTML = M.codeFormHTML('olm'); $('#olmCode').focus(); return; }
      await accept('olMsg');
    }
  } finally { S.busy = false; if (btn) btn.disabled = false; }
});
document.addEventListener('click', async (e) => {
  const t = e.target;
  if (t.id === 'bRetry') location.reload();
  if (t.id === 'bAccept') { t.disabled = true; await accept('acMsg'); t.disabled = false; }
  if (t.id === 'bSwitch') { await C.signOut().catch(() => {}); S.session = null; renderChoice(); }
  if (t.id === 'olmGo') {
    try { const { verified } = await M.factors(); await M.verify(verified[0]?.id, $('#olmCode').value); await accept('olMsg'); }
    catch (er) { msg('olmErr', er.message); }
  }
  if (t.id === 'bOtp' || t.id === 'bForgot') {
    const email = $('#olEmail').value.trim();
    if (!emailOk(email)) { msg('olMsg', 'Type your email first.'); return; }
    try {
      if (t.id === 'bOtp') { await C.signIn(email, location.href.split('#')[0]); msg('olMsg', 'If this email has an account, a sign-in link is on its way. Open it in this browser; it comes back to this page.', false); }
      else { await C.sendReset(email); msg('olMsg', 'If this email has an account, a link to set a new password is on its way. Then come back to this invite link.', false); }
    } catch (er) { msg('olMsg', er.message); }
  }
});

main();
