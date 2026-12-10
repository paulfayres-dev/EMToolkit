// Your account: name and title, password, two-step sign-in (an authenticator
// app), your agencies and roles, and signing out here or everywhere.
// Works for any signed-in account, linked to an agency or not.
import { esc } from './store.js';
import { mountShell } from './shell.js';
import * as C from './cloud.js';
import * as G from './authgate.js';
import * as M from './mfa.js';
import { passwordProblems, passwordStrength, ROLE_LABEL } from './accountlib.js';

mountShell({ module: 'account', requireLogin: true, allowUnlinked: true });
const $ = (s) => document.querySelector(s);
const S = { access: null, profile: {}, factors: { verified: [] }, aal: null, enroll: null, pendingOff: null };
function toast(m, err, ms = 5000) { const t = $('#toast'); t.textContent = m; t.classList.toggle('err', !!err); t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), ms); }
const pill = (c, l) => `<span class="ast" style="border-color:${c};color:${c}">${esc(l)}</span>`;

async function load() {
  const st = await G.ready();
  if (!['open', 'offline'].includes(st.decision)) return;
  try {
    const [a, prof, f, lv] = await Promise.all([C.access({ fresh: true }), C.select('profiles', q => q.eq('user_id', st.session.user.id)), M.factors(), M.level()]);
    S.access = a; S.profile = prof[0] || {}; S.factors = f; S.aal = lv;
  } catch (e) { $('#view').innerHTML = `<p class="cloff">Could not load your account: ${esc(e.message)}</p>`; return; }
  render();
}

function render() {
  const a = S.access, on = S.factors.verified.length > 0;
  $('#view').innerHTML = `
  <section class="acsec"><h2>You</h2><p>Signed in as <b>${esc(a.email)}</b>${a.developer ? ` ${pill('#c77dff', 'Developer')}` : ''}</p>
    <form class="acform" id="fProf"><div class="two"><label>Name<input id="pName" maxlength="120" value="${esc(S.profile.display_name || '')}" autocomplete="name"></label>
      <label>Title<input id="pTitle" maxlength="120" value="${esc(S.profile.title || '')}" placeholder="Fire Marshal; EM Coordinator"></label></div>
      <div class="btns"><button class="small primary" type="submit">Save name and title</button></div></form></section>

  <section class="acsec"><h2>Password</h2>
    <form class="acform" id="fPw" novalidate>
      <label>New password <small>(at least 12 characters)</small><input id="pwNew" type="password" autocomplete="new-password"></label>
      <div class="acmeter" id="pwMeter" data-s="0" aria-hidden="true"><i></i></div><span class="meta" id="pwStr"></span><ul class="acrules" id="pwRules"></ul>
      <label>Type it again<input id="pwNew2" type="password" autocomplete="new-password"></label>
      <div class="btns"><button class="small primary" type="submit">Change password</button></div><p class="acmsg" id="pwMsg" role="alert"></p></form><div id="pwMfa"></div></section>

  <section class="acsec" id="mfa"><h2>Two-step sign-in</h2>
    ${on ? `<p>${pill('#2ee6a6', 'On')} Signing in asks for a code from your authenticator app.${S.aal?.currentLevel === 'aal2' ? ' This sign-in is verified.' : ''}</p>
      ${a.developer ? '<p class="hint">Required for developer access. If you turn it off, the developer console and your access to agencies\' data stop until you set it up again.</p>' : ''}
      <div class="btns"><button class="small ghost danger" id="bMfaOff">Turn off</button></div><div id="mfaOff"></div>`
    : `<p>Off. ${a.developer ? '<b>Developers must turn this on</b> before the developer console works.' : 'Turn it on so a stolen password alone cannot open your account.'}</p>
      <div class="btns"><button class="small primary" id="bMfaOn">Set up my authenticator</button></div><div id="mfaEnroll"></div>`}</section>

  <section class="acsec"><h2>Your agencies</h2>
    ${(a.memberships || []).length ? `<div class="clscroll"><table class="actab"><tr><th>Agency</th><th>Role</th><th>Status</th></tr>${a.memberships.map(m => `<tr><td>${esc(m.name)}</td><td>${esc(ROLE_LABEL[m.role] || m.role)}</td>
      <td>${m.agency_status !== 'active' ? pill('#ff3b5c', 'Agency suspended') : m.status === 'active' ? pill('#2ee6a6', 'Active') : m.status === 'pending' ? pill('#ffd166', 'Waiting for approval') : pill('#6b7a8c', 'Removed')}</td></tr>`).join('')}</table></div>
      <p class="hint">With more than one agency, switch between them from the menu in the header. <a href="agencies.html">Agencies and sharing</a></p>`
    : '<p class="hint">Your account is not linked to an agency yet. Your agency\'s admin sends you an invite link; open it while signed in with this email.</p>'}</section>

  <section class="acsec"><h2>Sign out</h2>
    <div class="btns"><button class="small" id="bOut">Sign out on this device</button><button class="small ghost danger" id="bOutAll">Sign out everywhere</button></div>
    <p class="hint">Everywhere ends every sign-in to this account, on every device and browser. Other tabs in this browser sign out with this one. Automatic sign-out after a period of no use is not built yet.</p></section>`;
}

function pwCheck() {
  const pw = $('#pwNew').value, probs = passwordProblems(pw, { email: S.access.email, name: S.profile.display_name, agency: (S.access.memberships || [])[0]?.name }), st = passwordStrength(pw);
  $('#pwMeter').dataset.s = st.score; $('#pwMeter').firstElementChild.style.width = `${st.score * 25}%`;
  $('#pwStr').textContent = pw ? `Strength: ${st.label}` : '';
  $('#pwRules').innerHTML = pw ? probs.map(p => `<li>${esc(p)}</li>`).join('') : '';
  return probs;
}
const pwMsg = (t, err = true) => { const m = $('#pwMsg'); m.textContent = t; m.classList.toggle('err', err); };
async function savePw() {
  const probs = pwCheck(), pw = $('#pwNew').value;
  if (probs.length) return pwMsg(probs[0]);
  if (pw !== $('#pwNew2').value) return pwMsg('The two passwords do not match.');
  const { error } = await C.db().auth.updateUser({ password: pw });
  if (error && /aal2|mfa|assurance/i.test(error.message || '')) { $('#pwMfa').innerHTML = M.codeFormHTML('pwm', { title: 'Your authenticator code', note: 'Type the code to change the password.' }); return; }
  if (error) return pwMsg(/same/i.test(error.message || '') ? 'That is your current password.' : error.message);
  $('#pwNew').value = ''; $('#pwNew2').value = ''; pwCheck(); pwMsg('Password changed.', false);
}

document.addEventListener('input', (e) => { if (e.target.id === 'pwNew') pwCheck(); });
document.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (e.target.id === 'fProf') {
    try { await C.update('profiles', { user_id: S.access.user_id }, { display_name: $('#pName').value.trim(), title: $('#pTitle').value.trim() }); toast('Saved.'); }
    catch (er) { toast(er.message, true); }
  }
  if (e.target.id === 'fPw') savePw();
});
document.addEventListener('click', async (e) => {
  const t = e.target;
  try {
    if (t.id === 'bMfaOn') { S.enroll = await M.enroll(); $('#mfaEnroll').innerHTML = M.enrollHTML('en', S.enroll); $('#enCode').focus(); }
    if (t.id === 'enGo') {
      await M.verify(S.enroll.id, $('#enCode').value);
      C.access.p = null; toast('Two-step sign-in is on.');
      S.factors = await M.factors(); S.aal = await M.level(); render();
    }
    if (t.id === 'bMfaOff') {
      if (!confirm('Turn off two-step sign-in? A password alone will then open your account.')) return;
      // Removing a verified factor needs a verified sign-in first.
      if (S.aal?.currentLevel !== 'aal2') { $('#mfaOff').innerHTML = M.codeFormHTML('off', { title: 'Confirm with your authenticator code' }); $('#offCode').focus(); return; }
      await M.unenroll(S.factors.verified[0].id); await afterOff();
    }
    if (t.id === 'offGo') { await M.verify(S.factors.verified[0].id, $('#offCode').value); await M.unenroll(S.factors.verified[0].id); await afterOff(); }
    if (t.id === 'pwmGo') { await M.verify(S.factors.verified[0]?.id, $('#pwmCode').value); $('#pwMfa').innerHTML = ''; savePw(); }
    if (t.id === 'bOut') { await C.signOut('local'); location.href = './'; }
    if (t.id === 'bOutAll') { if (!confirm('Sign out on every device?')) return; await C.signOut('global'); location.href = './'; }
  } catch (er) {
    const errBox = { enGo: '#enErr', offGo: '#offErr', pwmGo: '#pwmErr' }[t.id];
    if (errBox && $(errBox)) $(errBox).textContent = er.message; else toast(er.message, true, 8000);
  }
});
async function afterOff() { C.access.p = null; await C.db().auth.refreshSession().catch(() => {}); S.factors = await M.factors(); S.aal = await M.level(); toast('Two-step sign-in is off.'); render(); }

load();
