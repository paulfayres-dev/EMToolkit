// The sign-in gate. mountShell (js/shell.js) calls startGate() on every page
// before the page draws. When sign-in is required, the page stays hidden
// under a sign-in screen until the server says this account may use the
// toolkit: a developer, or an active member of an active agency.
//
// The switch is EMT_REQUIRE_LOGIN below.
//   false:       pages open without sign-in, as they always have. A signed-in
//                person still sees who they are, their agency and Sign out in
//                the header. ?local=1 skips every server call (today's
//                behavior exactly).
//   true (now):  every toolkit page asks for sign-in. ?local=1 is ignored.
//                A signed-in account whose profile (name, title) is not set up
//                sees the profile screen first.
// To switch: set EMT_REQUIRE_LOGIN = true in this file and publish the site.
// Pages that always need sign-in (Account, Developer console) pass force.
//
// Hiding the page is not what protects data. The data on most pages lives
// in this browser (js/store.js), and the server's row level security rules
// protect everything stored on the server. The gate decides who gets the
// toolkit's screens.
import * as C from './cloud.js';
import { esc } from './store.js';
import { gateDecision, usable, ROLE_LABEL, emailOk, profileProblems, profileComplete } from './accountlib.js';
import * as MFA from './mfa.js';
import * as US from './usersync.js';
import * as SD from './shareddevice.js';
import * as RS from './recordsync.js';
import * as R from './rolelib.js';
import * as TU from './toolsui.js';
import * as store from './store.js';

/** The switch. false: pages open without sign-in. true: every toolkit page asks for it. */
export const EMT_REQUIRE_LOGIN = true;

const st = { profile: undefined, required: false, allowUnlinked: false, decision: null, session: null, access: null, aal: null, error: null, busy: false, painters: new Set(), ready: null, listening: false };

/** Login is required: the switch (off on localhost), or the test hook. */
// On this computer (localhost) the switch is off so pages can be built and tested;
// a test turns the gate on with globalThis.__EMT_TEST_REQUIRE_LOGIN = true.
const localDev = () => typeof location !== 'undefined' && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
export function loginRequired() { return globalThis.__EMT_TEST_REQUIRE_LOGIN === true || (EMT_REQUIRE_LOGIN && !localDev()); }
/** The gate's current state: decision, session, access (from the server), aal. */
export function state() { return st; }
/** Resolves when the first check is done. */
export function ready() { return st.ready || Promise.resolve(st); }
/** Call fn whenever the signed-in state changes (the header repaints its account part). */
export function onChange(fn) { st.painters.add(fn); }
const paint = () => st.painters.forEach(f => { try { f(); } catch { /* never break the page */ } });

/** Start the gate for this page. force: the page always needs sign-in. allowUnlinked: any signed-in account may use it. */
export function startGate({ force = false, allowUnlinked = false } = {}) {
  if (st.ready) return st.ready;
  st.required = force || loginRequired(); st.allowUnlinked = allowUnlinked;
  injectCss();
  const local = new URLSearchParams(location.search).get('local') === '1';
  if (st.required) document.documentElement.classList.add('emt-gated');
  else if (local) { st.decision = 'local'; return (st.ready = Promise.resolve(st)); }
  else if (!C.hasStoredSession() && !SD.isShared()) { st.decision = 'open'; return (st.ready = Promise.resolve(st)); }
  return (st.ready = check());
}

const isNetwork = (e) => (typeof navigator !== 'undefined' && navigator.onLine === false) || /failed to fetch|networkerror|load failed|network request failed/i.test(e?.message || '');

async function check() {
  try { await C.loadLib(); } catch (e) {
    st.error = e;
    // A shared device keeps working when the server cannot be reached.
    if (SD.isShared() && !C.hasStoredSession()) { st.decision = 'shared'; reveal(); sharedStart(); return st; }
    if (st.required) show('error');
    return st;
  }
  listen();
  try { st.session = await C.within(C.session(), 15000, 'Checking your sign-in'); }
  catch (e) { st.session = null; if (C.hasStoredSession()) { st.error = e; if (st.required) { show('error'); return st; } } }
  st.access = null; st.aal = null; st.error = null;
  let offline = false;
  if (st.session) {
    st.aal = await C.within(MFA.level(), 15000).catch(() => null);
    try { st.access = await C.within(C.access({ fresh: true }), 20000); } catch (e) { st.error = e; offline = isNetwork(e); }
    // The profile: undefined when it cannot be read (then it does not block the page).
    st.profile = undefined;
    if (st.access && !(st.aal && st.aal.nextLevel === 'aal2' && st.aal.currentLevel !== 'aal2')) {
      try { st.profile = (await C.within(C.select('profiles', q => q.eq('user_id', st.session.user.id)), 15000))[0] || {}; } catch { st.profile = undefined; }
    }
  }
  st.decision = gateDecision({ require: st.required, session: st.session, aal: st.aal, access: st.access, offline, allowUnlinked: st.allowUnlinked, profile: st.profile, shared: SD.isShared() });
  if (st.decision === 'shared') { reveal(); sharedStart(); }
  else if (['open', 'offline', 'local'].includes(st.decision)) { store.setStamp(null); reveal(); syncProfile(); } else show(st.decision);
  if (!st.access?.developer && C.viewAs()) C.setViewAs(null);   // never honored for anyone else
  banner();
  paint();
  return st;
}

function listen() {
  if (st.listening) return; st.listening = true;
  // Sign out in one tab signs out every tab (Supabase tells the others; the storage event is a backstop).
  const out = () => {
    if (st.busy) return;
    C.access.p = null; st.session = null; st.access = null;
    if (st.required) { document.documentElement.classList.add('emt-gated'); show('signin', { note: 'You were signed out.' }); }
    banner(); paint();
  };
  try {
    C.onAuth((ev) => {
      if (ev === 'SIGNED_OUT') out();
      else if (ev === 'SIGNED_IN' && !st.busy && document.getElementById('emtGate')?.dataset.screen === 'signin') location.reload();
    });
  } catch { /* the library is missing: nothing to listen to */ }
  window.addEventListener('storage', (e) => { if (e.key === C.AUTH_KEY && !e.newValue) out(); });
}

// ── the screen over the page ────────────────────────────────────────────
function injectCss() {
  if (document.getElementById('emtGateCss')) return;
  const s = document.createElement('style');
  s.id = 'emtGateCss';   // the hiding rule must apply at once, before css/auth.css arrives
  s.textContent = 'html.emt-gated body > *:not(.emtgate):not(.emtbanner){visibility:hidden!important}';
  document.head.append(s);
  const l = document.createElement('link');
  l.rel = 'stylesheet'; l.href = new URL('css/auth.css', document.baseURI).href;
  document.head.append(l);
}
function reveal() {
  document.documentElement.classList.remove('emt-gated');
  document.getElementById('emtGate')?.remove();
  if (st.decision === 'offline') toastNote('Offline: could not check your access with the server. Working from this device.');
}
function toastNote(msg) {
  const n = document.createElement('div');
  n.className = 'emtbanner emtoffline'; n.setAttribute('role', 'status'); n.textContent = msg;
  document.body.append(n); setTimeout(() => n.remove(), 8000);
}

const LOGO = `<img src="${new URL('../icons/icon-64.png', import.meta.url).href}" width="40" height="40" alt="" style="border-radius:22%">`;

/** Show a screen: signin, mfa, notlinked, pending, suspended, error. optional: a sign-in the person can close. */
function show(screen, { optional = false, note = '', shared = false } = {}) {
  let g = document.getElementById('emtGate');
  if (!g) {
    g = document.createElement('div');
    g.id = 'emtGate'; g.className = 'emtgate'; g.setAttribute('role', 'dialog'); g.setAttribute('aria-modal', 'true'); g.setAttribute('aria-labelledby', 'emtGateT');
    document.body.append(g);
    g.addEventListener('click', onClick); g.addEventListener('keydown', onKey);
  }
  g.dataset.screen = screen; g.dataset.optional = optional ? '1' : '';
  const email = st.access?.email || st.session?.user?.email || '';
  const who = email ? `<p class="emtwho">Signed in as <b>${esc(email)}</b></p>` : '';
  const out = '<div class="emtbtns"><button data-g="signout">Sign out</button><button data-g="recheck">Check again</button></div>';
  const body = {
    signin: () => `<h1 id="emtGateT">Sign in to EM Toolkit</h1>
      ${note ? `<p class="emtnote">${esc(note)}</p>` : ''}
      <form class="emtform" data-g="pwform" novalidate>
        <label>Email address<input id="emtEmail" type="email" inputmode="email" autocomplete="email" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="name@agency.gov" required></label>
        <label>Password<input id="emtPw" type="password" autocomplete="current-password" required></label>
        <button class="primary" type="submit" id="emtSignIn">Sign in</button>
        <p class="emtmsg" id="emtMsg" role="alert" aria-live="assertive"></p>
      </form>
      <div class="emtlinks"><button class="linkish" data-g="otp">Email me a sign-in link</button><button class="linkish" data-g="forgot">Forgot password</button></div>
      <p class="emtsmall">${shared && SD.device() ? 'Have an account? Sign in here, so your work is recorded under your account.' : 'No account? Accounts come only from an invite. Ask your agency\'s admin to send you one.'}</p>
      ${optional ? '<div class="emtbtns"><button data-g="close">Not now</button></div>' : ''}`,
    mfa: () => `<h1 id="emtGateT">One more step</h1>${who}${MFA.codeFormHTML('emtMfa', { title: 'Authenticator code', note: 'Your account uses two-step sign-in. Type the 6-digit code your authenticator app shows for EM Toolkit.' })}${out}`,
    notlinked: () => `<h1 id="emtGateT">Your account is not linked to an agency yet</h1>${who}
      <p>To use EM Toolkit, your agency's admin sends you an invite link. Open it while signed in with this email, and your account joins the agency.</p>${out}`,
    pending: () => `<h1 id="emtGateT">Waiting for approval</h1>${who}
      <p>You asked to join ${esc((st.access?.memberships || []).filter(m => m.status === 'pending').map(m => m.name).join(', '))}. An admin of that agency has to approve you, or send you an invite link.</p>${out}`,
    suspended: () => `<h1 id="emtGateT">Your agency's access is paused</h1>${who}
      <p>${esc((st.access?.memberships || []).filter(m => m.status === 'active').map(m => m.name).join(', '))} is suspended in EM Toolkit, so its members cannot sign in to it. Contact your agency's leadership or the EM Toolkit developer.</p>${out}`,
    profile: () => `<h1 id="emtGateT">Set up your profile</h1>${who}
      <p>Before you use EM Toolkit, tell the people you work with who you are. Your name and title show on your work, messages and the agency roster.</p>
      <form class="emtform" data-g="profform" novalidate>
        <label>Full name<input id="emtPName" autocomplete="name" maxlength="120" required value="${esc(st.profile?.display_name || '')}"></label>
        <label>Title or position<input id="emtPTitle" autocomplete="organization-title" maxlength="120" required placeholder="Fire Marshal; EM Coordinator; Firefighter" value="${esc(st.profile?.title || '')}"></label>
        <button class="primary" type="submit" id="emtPSave">Save and Continue</button>
      </form>
      <p class="emtmsg" id="emtMsg" role="status"></p>
      <p class="emtsmall">You can change these later on Your Account.</p>
      <div class="emtbtns"><button data-g="signout">Sign out</button></div>`,
    error: () => `<h1 id="emtGateT">Could not check your access</h1>${who}
      <p class="emtnote">${esc(st.error?.message || 'The server did not answer.')}</p>${out}`,
  }[screen]();
  const sd = shared && screen === 'signin' ? SD.device() : null;
  g.classList.toggle('emtsplit', !!sd);
  g.innerHTML = sd ? `<div class="emtcard emtcard2"><div class="emtmain">${LOGO}${body}</div>${sdPanelHTML(sd)}</div>` : `<div class="emtcard">${LOGO}${body}</div>`;
  setTimeout(() => (g.querySelector('#emtEmail') || g.querySelector('#emtPName') || g.querySelector('#emtMfaCode') || g.querySelector('button'))?.focus(), 0);
}
const msg = (t, err) => {
  const m = document.getElementById('emtMsg') || document.getElementById('emtMfaErr'); if (!m) return;
  m.textContent = t; m.classList.toggle('err', !!err); m.classList.toggle('shown', !!t);
  // Replay the flash so the same error on a second tap still visibly answers.
  m.classList.remove('flash'); void m.offsetWidth; if (t) m.classList.add('flash');
  if (t) m.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
};

async function onClick(e) {
  if (e.target.closest('#emtMfaGo')) { mfaGo(); return; }
  const b = e.target.closest('[data-g]'); if (!b || b.tagName === 'FORM') return;
  const g = b.dataset.g, email = document.getElementById('emtEmail')?.value.trim() || '';
  if (g === 'close') { document.getElementById('emtGate')?.remove(); return; }
  if (g === 'signout') { st.busy = true; await C.signOut().catch(() => {}); location.reload(); return; }
  if (g === 'recheck') { location.reload(); return; }
  if (g === 'otp' || g === 'forgot') {
    if (!emailOk(email)) { msg('Type your email first.', true); document.getElementById('emtEmail')?.focus(); return; }
    b.disabled = true;
    try {
      if (g === 'otp') { await C.signIn(email, location.href.split('#')[0]); msg('If this email has an account, a sign-in link is on its way. Open it in this browser.'); }
      else { await C.sendReset(email); msg('If this email has an account, a link to set a new password is on its way. It works for one hour.'); }
    } catch (er) { msg(er.message, true); } finally { b.disabled = false; }
  }
}
function onKey(e) {
  if (e.key === 'Enter' && e.target.id === 'emtMfaCode') { e.preventDefault(); mfaGo(); }
  if (e.key === 'Escape' && document.getElementById('emtGate')?.dataset.optional) document.getElementById('emtGate').remove();
}
document.addEventListener('submit', async (e) => {
  if (e.target.matches?.('form[data-g="profform"]')) { e.preventDefault(); saveProfile(); return; }
  if (!e.target.matches?.('form[data-g="pwform"]')) return;
  e.preventDefault();
  const email = document.getElementById('emtEmail').value.trim(), pw = document.getElementById('emtPw').value;
  if (!emailOk(email)) { msg(email ? `The Email box has "${email.slice(0, 40)}", which is not an email address. Type the email your invite went to (like name@agency.gov).` : 'Type your email address.', true); document.getElementById('emtEmail').focus(); document.getElementById('emtEmail').select?.(); return; }
  if (!pw) { msg('Type your password.', true); document.getElementById('emtPw').focus(); return; }
  const btn = document.getElementById('emtSignIn'); btn.disabled = true; st.busy = true;
  msg(''); btn.textContent = 'Signing in…'; btn.setAttribute('aria-busy', 'true');
  try {
    await C.within(C.signInPassword(email, pw), 20000, 'Sign-in');
    const lv = await C.within(MFA.level(), 15000).catch(() => null);
    if (lv && lv.nextLevel === 'aal2' && lv.currentLevel !== 'aal2') { st.session = await C.session(); show('mfa', { optional: document.getElementById('emtGate')?.dataset.optional === '1' }); st.busy = false; return; }
    done();
  } catch (er) { msg(er.message, true); st.busy = false; document.getElementById('emtPw')?.select?.(); } finally { btn.disabled = false; btn.textContent = 'Sign in'; btn.removeAttribute('aria-busy'); }
});
async function saveProfile() {
  const p = { display_name: document.getElementById('emtPName').value.trim(), title: document.getElementById('emtPTitle').value.trim() };
  const probs = profileProblems(p);
  if (probs.length) { msg(probs.join(' '), true); return; }
  const btn = document.getElementById('emtPSave'); btn.disabled = true;
  const uid = st.session?.user?.id;
  try {
    try { await C.update('profiles', { user_id: uid }, p); }
    catch (er) { if (!/Not saved/.test(er.message)) throw er; await C.insert('profiles', { user_id: uid, ...p }); }
    location.reload();
  } catch (er) { msg(er.message, true); btn.disabled = false; }
}
async function mfaGo() {
  const code = document.getElementById('emtMfaCode')?.value;
  st.busy = true;
  try {
    const { verified } = await MFA.factors();
    if (!verified.length) throw new Error('No authenticator is set up for this account.');
    await MFA.verify(verified[0].id, code);
    done();
  } catch (er) { msg(er.message, true); st.busy = false; }
}
/** Signed in: a required gate reloads the page so it draws for this account; an optional one just closes. */
function done() {
  if (st.required) { location.reload(); return; }
  document.getElementById('emtGate')?.remove();
  st.ready = null; st.busy = false; startGate({ allowUnlinked: st.allowUnlinked });
}

/** Open the sign-in screen from the header (when sign-in is optional). */
export async function openSignIn() {
  try { await C.loadLib(); } catch (e) { alert(e.message); return; }
  listen();
  show('signin', { optional: !st.required });
}

// ── the header's account part (inside the profile menu) ─────────────────
/** HTML for the top of the profile menu: who is signed in, the agency (with a switcher), links, Sign out. */
/**
 * Signed in with a profile on the server: the name and title are the account's,
 * so this device uses them and nobody types a name to say who they are.
 */
// ── shared device (js/shareddevice.js) ──
// Collections whose changes count as working on the incident.
const SD_COLS = ['incidents', 'log', 'reports', 'assignments', 'requests', 'sitreps', 'tasks', 'messages', 'lifelines', 'areas', 'activations', 'eocstatus', 'structures'];
function sdIncident() {
  const id = store.settings().lastIncident, inc = id ? store.get('incidents', id) : null;
  return inc && inc.status !== 'closed' ? `${inc.exercise ? 'EX ' : ''}${inc.name || 'Untitled incident'}` : '';
}
function sdApply(name) {
  document.querySelectorAll('input#me').forEach((i) => {
    (i.closest('label') || i).classList.add('emt-mehide');
    if (i.value !== name) { i.value = name; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); }
  });
}
function sdBanner() {
  document.getElementById('emtShared')?.remove();
  const d = SD.device(); if (!d || st.session) return;
  const name = SD.person(); if (!name) return;   // the split sign-in screen says it all until someone starts
  const b = document.createElement('div');
  b.id = 'emtShared'; b.className = 'emtbanner emtshared'; b.setAttribute('role', 'status');
  b.innerHTML = `<span><b>${esc(d.name)}</b> · shared device${d.agencyName ? ` for ${esc(d.agencyName)}` : ''}${name ? ` · <b>${esc(name)}</b> (typed, not verified)` : ''}</span>
    <button type="button" data-sd="switch">${name ? 'Switch Person' : 'Start'}</button><button type="button" data-sd="signin">Sign In</button>`;
  document.body.append(b);
}
/** On a shared device the sign-in screen gains a "No account? Use now" side. */
function sdAsk(note = '') {
  if (!SD.device() || st.session) return;
  st.decision = 'shared';
  show('signin', { note, shared: true });
}
/** The right-hand side of the split sign-in screen. */
function sdPanelHTML(d) {
  const p = SD.personInfo();
  return `<div class="emtside"><h2>No account? Use now</h2>
    <p>This is <b>${esc(d.name)}</b>, a shared device${d.agencyName ? ` for ${esc(d.agencyName)}` : ''}. Fill in all five to start working right away: they go on everything you enter, so others know who did what and how to reach you. It is marked typed, not verified, with the name of this device.</p>
    <form class="emtform" data-sd="who" novalidate>
      <label>Your name<input id="emtWhoName" autocomplete="off" autocapitalize="words" maxlength="80" placeholder="First Last" value="${esc(p.name || '')}" required></label>
      <label>Agency<input id="emtWhoAg" autocomplete="off" maxlength="80" placeholder="e.g. Forney Fire Department" value="${esc(p.agency || '')}" required></label>
      <label>Title or position<input id="emtWhoTitle" autocomplete="off" maxlength="80" placeholder="e.g. Firefighter, PIO" value="${esc(p.title || '')}" required></label>
      <label>Email<input id="emtWhoEmail" type="email" inputmode="email" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="120" placeholder="name@agency.gov" value="${esc(p.email || '')}" required></label>
      <label>Phone<input id="emtWhoPhone" type="tel" inputmode="tel" autocomplete="off" maxlength="30" placeholder="972-555-0100" value="${esc(p.phone || '')}" required></label>
      <p id="emtWhoMsg" class="emtmsg" role="alert"></p>
      <button class="primary" type="submit">Use Now</button>
    </form>
    <p class="emtsmall">Your agency's admins see who used this device and may invite you to make an account.</p></div>`;
}
function sdStart(info) {
  const n = SD.setPerson(info); if (!n) return false;
  document.getElementById('emtGate')?.remove(); document.documentElement.classList.remove('emt-gated');
  sdApply(n); sdBanner(); paint();
  SD.report(SD.personInfo(), sdIncident());
  return true;
}
let sdOn = false;
function sharedStart() {
  const d = SD.device(); if (!d) return;
  store.setStamp(SD.stampFor(d));
  document.documentElement.classList.add('emt-shared');
  const name = SD.person();
  if (name) { store.saveSettings({ operator: name }); sdApply(name); } else { document.documentElement.classList.add('emt-gated'); sdAsk(); }
  sdBanner();
  if (sdOn) return; sdOn = true;
  const rsGo = (x) => { if (x?.agencyId && !st.session) RS.start({ mode: 'device', aid: x.agencyId, agencyName: x.agencyName || '', token: x.token, person: () => SD.person() }); };
  C.loadLib().then(() => { rsGo(d); return SD.check(); }).then((dd) => {
    if (dd) { store.setStamp(SD.stampFor(dd)); sdBanner(); rsGo(dd); return; }
    RS.stop();
    // An admin stopped this device: back to signing in.
    store.setStamp(null); document.documentElement.classList.remove('emt-shared');
    document.getElementById('emtShared')?.remove(); document.getElementById('emtGate')?.remove();
    store.saveSettings({ operator: '' });
    if (st.required) { st.decision = 'signin'; document.documentElement.classList.add('emt-gated'); show('signin', { note: 'This device is no longer shared. Sign in to continue.' }); }
  }).catch(() => { /* offline: keep working */ });
  for (const ev of ['pointerdown', 'keydown']) document.addEventListener(ev, () => SD.touch(), { passive: true, capture: true });
  setInterval(() => {
    if (!SD.isShared() || st.session || document.getElementById('emtGate')) return;
    if (!SD.person()) { store.saveSettings({ operator: '' }); sdApply(''); sdBanner(); document.documentElement.classList.add('emt-gated'); sdAsk(`No one used this device for ${SD.IDLE_MIN} minutes, so it asks again who is using it.`); }
  }, 60000);
  for (const c of SD_COLS) store.on(c, () => { if (!RS.merging() && SD.person() && SD.isShared() && !st.session) SD.report(SD.personInfo(), sdIncident()); });
}
document.addEventListener('submit', (e) => {
  if (e.target.dataset?.sd !== 'who') return;
  e.preventDefault();
  const f = { name: 'emtWhoName', agency: 'emtWhoAg', title: 'emtWhoTitle', email: 'emtWhoEmail', phone: 'emtWhoPhone' }, v = {};
  for (const [k, id] of Object.entries(f)) v[k] = document.getElementById(id).value.trim();
  const bad = SD.personProblem(v);
  if (bad) { const m = document.getElementById('emtWhoMsg'); m.textContent = bad.text; m.classList.remove('flash'); void m.offsetWidth; m.classList.add('shown', 'err', 'flash'); document.getElementById(f[bad.field]).focus(); return; }
  sdStart(v);
});
document.addEventListener('click', (e) => {
  const b = e.target.closest?.('[data-sd]'); if (!b || b.tagName === 'FORM') return;
  if (b.dataset.sd === 'switch') { SD.setPerson(''); sdApply(''); sdBanner(); document.documentElement.classList.add('emt-gated'); sdAsk(); }
  if (b.dataset.sd === 'signin') sdAsk();
});

function syncProfile() {
  const p = st.profile; if (!st.session || !p || !profileComplete(p)) return;
  const name = p.display_name.trim(), email = st.access?.email || st.session.user?.email || '';
  document.documentElement.classList.add('emt-signed');
  // The whole profile and the agency's settings come from the server (js/usersync.js).
  const A = accountInfo(), cur = A.agency;
  US.start({ uid: st.session.user.id, email, row: p, agencyId: cur?.id || null, agencyName: cur?.name || '', admin: cur?.role === 'admin' || !!A.developer })
    .catch(() => {}).finally(() => window.dispatchEvent(new CustomEvent('emt:usersynced')));
  // Incident records: shared with the agency through the server (js/recordsync.js). Partners see only what is published to them.
  if (cur && cur.role !== 'partner') C.loadLib().then(() => RS.start({ mode: 'account', aid: cur.id, agencyName: cur.name || '', role: cur.role, membership: A.membership, developer: !!A.developer && !A.viewAs })).catch(() => {});
  // What the home puts first follows the account: a developer's Viewing As, else the custom role or the agency kind.
  const va = A.viewAs, m = A.membership;
  const focus = A.developer ? (va ? R.homeFocus({ role: va.role, agency: { kind: m?.kind } }) : 'em') : R.homeFocus(m ? { ...m, agency: { kind: m.kind } } : null);
  if (focus !== TU.role()) { TU.setRole(focus); window.dispatchEvent(new CustomEvent('emt:homerole', { detail: focus })); }
  // Pages read the name from their "You are" box: fill it, tell the page, and hide it.
  document.querySelectorAll('input#me').forEach((i) => {
    (i.closest('label') || i).classList.add('emt-mehide');
    if (i.value !== name) { i.value = name; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); }
  });
}
/** The signed-in account for the header: mode 'local', 'out' or 'in', with name, email, agencies and developer state. */
export function accountInfo() {
  if (st.decision === 'local') return { mode: 'local' };
  if (!st.session) return { mode: 'out', required: st.required };
  const a = st.access, act = usable(a?.memberships);
  let curId = null; try { curId = localStorage.getItem('emt:cloudAgency'); } catch { /* none */ }
  const cur = act.find(m => m.agency_id === curId) || act.find(m => m.role !== 'partner') || act[0] || null;
  const va = a?.developer ? C.viewAs() : null;
  const ag = (m) => m && { id: m.agency_id, name: m.name, kind: m.kind, role: m.role, customRole: m.custom_role || null, roleLabel: R.roleLabel(m) };
  return {
    mode: 'in', reached: !!a, email: a?.email || st.session.user?.email || '',
    name: st.profile?.display_name || '', title: st.profile?.title || '',
    developer: !!a?.developer, developerReady: !!a?.developer_ready, membership: cur,
    agencies: act.map(ag), agency: ag(cur),
    viewAs: va ? { role: va.role, roleLabel: ROLE_LABEL[va.role] || va.role, agency: va.agency_name || '' } : null,
  };
}
document.addEventListener('click', async (e) => {
  const b = e.target.closest?.('[data-emt-acct]'); if (!b || b.tagName === 'SELECT') return;
  if (b.dataset.emtAcct === 'signin') { e.preventDefault(); openSignIn(); }
  if (b.dataset.emtAcct === 'signout') { e.preventDefault(); st.busy = true; await C.signOut().catch(() => {}); C.setViewAs(null); location.reload(); }
  if (b.dataset.emtAcct === 'stopva') { C.setViewAs(null); location.reload(); }
});
document.addEventListener('change', (e) => {
  if (e.target.matches?.('select[data-emt-acct="agency"]')) { C.setAgency(e.target.value); location.reload(); }
});

/** The "View as" banner: shown only for a developer the server confirmed this page load. */
function banner() {
  document.getElementById('emtVa')?.remove();
  const va = st.access?.developer ? C.viewAs() : null;
  if (!va) return;
  const b = document.createElement('div');
  b.id = 'emtVa'; b.className = 'emtbanner emtva'; b.setAttribute('role', 'status');
  b.innerHTML = `<b>Viewing as ${esc(ROLE_LABEL[va.role] || va.role)} in ${esc(va.agency_name || 'an agency')}.</b> <span>Screens show what that role would see. The server still applies your own developer access.</span> <button data-emt-acct="stopva">Stop</button>`;
  document.body.append(b);
}
