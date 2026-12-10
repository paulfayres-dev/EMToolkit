// Set a new password, from the link that "Forgot password" emails.
// The request is made in implicit mode (js/cloud.js sendReset), so the link
// brings the session back in the address (#access_token, type=recovery) and
// works on any device. The page takes it, clears the address, and asks for the
// new password.
import { esc } from './store.js';
import * as C from './cloud.js';
import * as M from './mfa.js';
import { passwordProblems, passwordStrength } from './accountlib.js';

const hash = new URLSearchParams(location.hash.slice(1));
const handed = hash.get('access_token') ? { access_token: hash.get('access_token'), refresh_token: hash.get('refresh_token') } : null;
const hashErr = hash.get('error_description');
if (location.hash) history.replaceState(null, '', location.pathname + location.search);

const $ = (s) => document.querySelector(s);
const view = (html) => { $('#view').innerHTML = html; };
const msg = (t, err = true) => { const m = $('#rsMsg'); if (m) { m.textContent = t; m.classList.toggle('err', err); } };
let email = '';

async function main() {
  try { await C.loadLib(); } catch (e) { view(`<div class="acstate bad"><b>Could not load</b><p>${esc(e.message)}</p></div>`); return; }
  if (handed) await C.db().auth.setSession(handed).catch(() => {});
  const s = await C.session().catch(() => null);
  if (!s) {
    view(`<h1>Set a new password</h1><div class="acstate bad"><b>This link is not valid or has expired</b><p>${hashErr ? `${esc(hashErr)}. ` : ''}Reset links work once, for one hour. Ask for a new one: open EM Toolkit, choose Sign in, then Forgot password.</p></div><p><a href="account.html">Sign in</a></p>`);
    return;
  }
  email = s.user.email || '';
  view(`<h1>Set a new password</h1><div class="acsec"><p class="hint">For <b>${esc(email)}</b>.</p>
    <form class="acform" id="fReset" novalidate>
      <label>New password <small>(at least 12 characters)</small><input id="rsPw" type="password" autocomplete="new-password"></label>
      <div class="acmeter" id="rsMeter" data-s="0" aria-hidden="true"><i></i></div><span class="meta" id="rsStr"></span><ul class="acrules" id="rsRules"></ul>
      <label>Type it again<input id="rsPw2" type="password" autocomplete="new-password"></label>
      <button class="primary" type="submit">Save new password</button><p class="acmsg" id="rsMsg" role="alert"></p></form><div id="rsMfa"></div></div>`);
  $('#rsPw').focus();
}
function check() {
  const pw = $('#rsPw').value, probs = passwordProblems(pw, { email }), st = passwordStrength(pw);
  $('#rsMeter').dataset.s = st.score; $('#rsMeter').firstElementChild.style.width = `${st.score * 25}%`;
  $('#rsStr').textContent = pw ? `Strength: ${st.label}` : '';
  $('#rsRules').innerHTML = pw ? probs.map(p => `<li>${esc(p)}</li>`).join('') : '';
  return probs;
}
async function save() {
  const probs = check(), pw = $('#rsPw').value;
  if (probs.length) return msg(probs[0]);
  if (pw !== $('#rsPw2').value) return msg('The two passwords do not match.');
  const { error } = await C.db().auth.updateUser({ password: pw });
  if (error && /aal2|mfa|assurance/i.test(error.message || '')) {
    $('#rsMfa').innerHTML = M.codeFormHTML('rsm', { title: 'Your authenticator code', note: 'Your account uses two-step sign-in. Type the code to save the new password.' });
    $('#rsmCode').focus(); return;
  }
  if (error) return msg(/same/i.test(error.message || '') ? 'That is your current password. Choose a new one.' : error.message);
  view('<h1>Password changed</h1><div class="acstate good"><b>Your new password is saved</b><p>Use it the next time you sign in.</p></div><div class="btns"><a class="btnlink primary-link" href="./">Open EM Toolkit</a></div>');
}
document.addEventListener('input', (e) => { if (e.target.id === 'rsPw') check(); });
document.addEventListener('submit', (e) => { e.preventDefault(); save(); });
document.addEventListener('click', async (e) => {
  if (e.target.id !== 'rsmGo') return;
  try { const { verified } = await M.factors(); await M.verify(verified[0]?.id, $('#rsmCode').value); $('#rsMfa').innerHTML = ''; save(); }
  catch (er) { $('#rsmErr').textContent = er.message; }
});
main();
