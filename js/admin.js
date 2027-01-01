// Developer console: every agency, its people, invites and audit log; users
// across agencies; the developers; and "View as". For the developer only.
//
// Who may use it is decided by the server, every time the page opens: the
// account must be in private.platform_admins (my_access().developer) and the
// session must be verified with an authenticator app (aal2). Every call this
// page makes is refused by the database for anyone else, so a page edited in
// the browser gains nothing. Until the server answers, the page shows nothing
// but its title.
import { esc } from './store.js';
import { mountShell } from './shell.js';
import * as C from './cloud.js';
import * as G from './authgate.js';
import * as M from './mfa.js';
import * as I from './invites.js';
import { ROLE_LABEL, emailOk } from './accountlib.js';

mountShell({ module: 'admin', requireLogin: true, allowUnlinked: true });
const $ = (s, r = document) => r.querySelector(s);
const S = { access: null, agencies: [], open: null, tab: 'agencies', busy: false, out: {}, users: null, devs: null, footprint: null };
function toast(msg, err, ms = 5000) { const t = $('#toast'); t.textContent = msg; t.classList.toggle('err', !!err); t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), ms); }
const pill = (c, label) => `<span class="ast" style="border-color:${c};color:${c}">${esc(label)}</span>`;
const day = (iso) => (iso ? new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '');
const stamp = (iso) => (iso ? new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
async function run(fn, okMsg) { if (S.busy) return; S.busy = true; try { const r = await fn(); if (okMsg) toast(okMsg); return r; } catch (e) { toast(e.message, true, 9000); } finally { S.busy = false; } }

// ── who may use it ──────────────────────────────────────────────────────
function refuse(why) {
  $('#main').innerHTML = `<h1>Developer console</h1><div class="acstate bad"><b>Not available</b>${esc(why || 'This page is for the EM Toolkit developer. Your account does not have developer access.')}</div><p><a href="./">Go to the toolkit</a></p>`;
}
async function boot() {
  const st = await G.ready();
  if (st.decision !== 'open' && st.decision !== 'offline') return;      // the gate's own screen is showing
  let a;
  try { a = await C.access({ fresh: true }); } catch (e) { refuse(`Could not check your access with the server: ${e.message}`); return; }
  if (!a?.developer) { refuse(); return; }
  if (!a.developer_ready) { await mfaStep(); return; }
  S.access = a;
  renderFrame();
  await loadAgencies();
}

/** Developers need a sign-in verified with an authenticator app. Set one up here if there is none. */
async function mfaStep() {
  let f;
  try { f = await M.factors(); } catch (e) { refuse(e.message); return; }
  const intro = '<h1>Developer console</h1><p class="hint">Developer access reads and changes every agency\'s data, so it needs two-step sign-in. A password alone is not enough: the database refuses developer calls until this sign-in is verified with your authenticator app.</p>';
  if (f.verified.length) {
    $('#main').innerHTML = `${intro}<div class="acsec">${M.codeFormHTML('cm', { title: 'Verify to open the console' })}</div>`;
    $('#main').dataset.factor = f.verified[0].id;
  } else {
    $('#main').innerHTML = `${intro}<div class="acsec"><p>Your account has no authenticator set up yet.</p><div class="btns"><button class="primary" id="cmStart">Set up my authenticator</button></div><div id="cmEnroll"></div></div>`;
  }
  setTimeout(() => $('#cmCode')?.focus(), 0);
}
async function mfaGo() {
  const btn = $('#cmGo'), code = $('#cmCode')?.value, factor = btn?.dataset.factor || $('#main').dataset.factor;
  btn.disabled = true;
  try { await M.verify(factor, code); C.access.p = null; location.reload(); }
  catch (e) { $('#cmErr').textContent = e.message; btn.disabled = false; }
}

// ── layout ──────────────────────────────────────────────────────────────
function switchNote() {
  const on = G.EMT_REQUIRE_LOGIN;
  return `<div class="adswitch ${on ? 'on' : 'off'}"><b>Sign-in required: ${on ? 'On' : 'Off'}</b>
    <span>${on ? 'Every toolkit page asks people to sign in, and a new account sets up its profile (name and title) first. ?local=1 is ignored. The public report form, department check-in links, invite and password reset pages stay open. On localhost the switch is off so pages can be tested.' : 'Toolkit pages still open without sign-in. Only Your account and this console need it. ?local=1 skips sign-in and the server entirely.'}</span>
    <details><summary>How to switch it ${on ? 'off' : 'on'}</summary><p>In <code>js/authgate.js</code>, change <code>export const EMT_REQUIRE_LOGIN = ${on ? 'true' : 'false'};</code> to <code>${on ? 'false' : 'true'}</code>, then publish the site. ${on ? '' : 'Before you do, make sure every person who uses the toolkit has an account (an invite link) and that Auth email and redirect URLs are set (see README, Accounts).'}</p></details></div>`;
}
function renderFrame() {
  const a = S.access;
  $('#main').innerHTML = `<h1>Developer console</h1>
    <p class="hint">Signed in as <b>${esc(a.email)}</b> · developer, verified with your authenticator. What you change in an agency is written to that agency's audit log, marked Developer, and opening an agency here is logged too.</p>
    ${switchNote()}
    <div class="adtabs" role="tablist">${[['agencies', 'Agencies'], ['users', 'Users'], ['devs', 'Developers'], ['viewas', 'View as']].map(([k, l]) => `<button role="tab" data-tab="${k}" aria-selected="${S.tab === k}" class="${S.tab === k ? 'on' : ''}">${l}</button>`).join('')}</div>
    <section id="t-agencies" class="adtab"></section><section id="t-users" class="adtab hidden"></section><section id="t-devs" class="adtab hidden"></section><section id="t-viewas" class="adtab hidden"></section>`;
  showTab(S.tab);
}
function showTab(k) {
  S.tab = k;
  document.querySelectorAll('.adtabs [data-tab]').forEach(b => { b.classList.toggle('on', b.dataset.tab === k); b.setAttribute('aria-selected', String(b.dataset.tab === k)); });
  document.querySelectorAll('.adtab').forEach(s => s.classList.toggle('hidden', s.id !== `t-${k}`));
  if (k === 'agencies') renderAgencies();
  if (k === 'users') renderUsers();
  if (k === 'devs') loadDevs();
  if (k === 'viewas') renderViewAs();
}

// ── agencies ────────────────────────────────────────────────────────────
async function loadAgencies() {
  try { S.agencies = await C.rpc('dev_agencies'); } catch (e) { toast(e.message, true, 9000); S.agencies = []; }
  if (S.tab === 'agencies') renderAgencies();
}
function renderAgencies() {
  const box = $('#t-agencies'); if (!box) return;
  const kinds = Object.entries(C.AGENCY_KINDS);
  box.innerHTML = `<div class="clsec"><h2>New agency</h2>
      <div class="adgrid"><label>Name<input id="nName" placeholder="Crandall Fire Department" maxlength="120"></label>
        <label>Kind<select id="nKind">${kinds.map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select></label>
        <label>County<input id="nCounty" placeholder="Kaufman"></label><label>State<input id="nState" value="TX" maxlength="40"></label></div>
      <div class="adgrid two"><label>First admin's email <small>(optional; makes an invite)</small><input id="nAdmin" type="email" placeholder="chief@agency.gov"></label><label>First admin's name <small>(optional)</small><input id="nAdminName"></label></div>
      <div class="btns"><button class="primary" id="bNewAg">Create agency</button></div><div id="newOut">${S.out.newAg || ''}</div></div>
    <div class="clsec"><h2>Agencies <span class="meta">${S.agencies.length}</span></h2>
      <div class="clscroll"><table class="cltab adtable"><tr><th>Agency</th><th class="hide-s">Where</th><th>Status</th><th>People</th><th class="hide-s">Open invites</th><th class="hide-s">Created</th><th></th></tr>
      ${S.agencies.map(a => `<tr class="${S.open === a.id ? 'sel' : ''}"><td><b>${esc(a.name)}</b><div class="meta">${esc(C.AGENCY_KINDS[a.kind] || a.kind)}${a.my_role ? ` · you: ${esc(ROLE_LABEL[a.my_role] || a.my_role)}` : ''}</div></td>
        <td class="hide-s">${esc([a.county, a.state].filter(Boolean).join(', '))}</td>
        <td>${a.status === 'active' ? pill('#2ee6a6', 'Active') : pill('#ff3b5c', 'Suspended')}</td>
        <td>${a.members}${a.admins ? '' : ` ${pill('#ffd166', 'no admin')}`}</td><td class="hide-s">${a.pending_invites}</td><td class="hide-s">${esc(day(a.created_at))}</td>
        <td><button class="small${S.open === a.id ? ' primary' : ''}" data-open="${esc(a.id)}">Open</button></td></tr>`).join('') || '<tr><td colspan="7" class="meta">No agencies yet.</td></tr>'}</table></div></div>
    <div id="agDetail"></div>`;
  if (S.open) renderDetail();
}
const agOf = (id) => S.agencies.find(a => a.id === id);

async function openAgency(id) {
  S.open = id; S.footprint = null; S.out.inv = '';
  await C.rpc('open_agency', { agency: id }).catch((e) => toast(`Could not log the opening: ${e.message}`, true));
  renderAgencies();
  $('#agDetail')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
async function renderDetail() {
  const box = $('#agDetail'), a = agOf(S.open); if (!box || !a) return;
  box.innerHTML = `<div class="clsec addetail"><h2>${esc(a.name)} ${a.status === 'active' ? pill('#2ee6a6', 'Active') : pill('#ff3b5c', 'Suspended')}
      <span class="btns"><button class="small" data-rename="${esc(a.id)}">Rename</button><button class="small${a.status === 'active' ? ' danger' : ''}" data-status="${a.status === 'active' ? 'suspended' : 'active'}">${a.status === 'active' ? 'Suspend' : 'Reactivate'}</button><button class="small ghost danger" data-del>Delete…</button><button class="small ghost" data-close>Close</button></span></h2>
    <div id="delBox"></div>
    <h3>People</h3><div id="dMembers" class="meta">Loading…</div>
    <h3>Invite someone</h3>${I.formHTML({ id: 'dinv', dev: true, role: a.admins ? 'editor' : 'admin' })}
    <h3>Open invites</h3><div id="dInvites" class="meta">Loading…</div>
    <h3>Audit log <span class="meta">latest 100</span></h3><div id="dAudit" class="meta">Loading…</div></div>`;
  $('#dinvOut').innerHTML = S.out.inv || '';
  const id = a.id;
  try {
    const [mem, inv, log] = await Promise.all([
      C.rpc('agency_members', { agency: id }),
      C.select('invites', q => q.eq('agency_id', id).is('accepted_at', null).is('revoked_at', null).order('created_at', { ascending: false })),
      C.select('audit_log', q => q.eq('agency_id', id).order('at', { ascending: false }).limit(100))]);
    if (S.open !== id) return;
    const order = { active: 0, pending: 1, removed: 2 };
    const roleSel = (m) => `<select data-mrole="${esc(m.user_id)}" aria-label="Role">${Object.keys(ROLE_LABEL).map(k => `<option value="${k}"${k === m.role ? ' selected' : ''}>${ROLE_LABEL[k]}</option>`).join('')}</select>`;
    $('#dMembers').innerHTML = mem.length ? `<div class="clscroll"><table class="cltab"><tr><th>Email</th><th class="hide-s">Name</th><th>Role</th><th>Status</th><th></th></tr>${mem.sort((x, y) => order[x.status] - order[y.status] || x.email.localeCompare(y.email)).map(m => `<tr>
      <td>${esc(m.email)}</td><td class="hide-s">${esc(m.display_name || '')}${m.title ? `<div class="meta">${esc(m.title)}</div>` : ''}</td>
      <td>${m.status === 'removed' ? esc(ROLE_LABEL[m.role] || m.role) : roleSel(m)}</td>
      <td>${m.status === 'active' ? pill('#2ee6a6', 'Active') : m.status === 'pending' ? pill('#ffd166', 'Asked to join') : pill('#6b7a8c', 'Removed')}</td>
      <td>${m.status === 'pending' ? `<button class="small" data-mset="active" data-u="${esc(m.user_id)}">Approve</button> ` : ''}${m.status === 'removed' ? `<button class="small ghost" data-mset="active" data-u="${esc(m.user_id)}">Restore</button>` : `<button class="small ghost danger" data-mset="removed" data-u="${esc(m.user_id)}">Remove</button>`}</td></tr>`).join('')}</table></div>
      <p class="hint">The last active admin cannot be removed or demoted: make someone else an admin first.</p>` : '<p class="hint">No one yet. Invite the first admin below.</p>';
    $('#dInvites').innerHTML = I.rowsHTML(inv);
    $('#dAudit').innerHTML = auditHTML(log);
  } catch (e) { $('#dMembers').textContent = e.message; }
}
const TBL = { resources: 'Inventory', people: 'People', memberships: 'Access', agreements: 'Agreement', agencies: 'Agency', invites: 'Invite', platform_admins: 'Developers' };
function auditHTML(L) {
  const what = (l) => { const c = l.changes || {}; if (l.action === 'update') return Object.keys(c).filter(k => k !== 'created_at').map(k => `${k}: ${JSON.stringify(c[k]?.from)} → ${JSON.stringify(c[k]?.to)}`).join('; ').slice(0, 220);
    if (l.action === 'purge') return `deleted ${Object.entries(c.deleted_rows || {}).map(([k, n]) => `${n} ${k}`).join(', ')}`;
    return [c.name, c.category, c.type, c.email, c.role, c.status, c.via].filter(Boolean).join(' · ').slice(0, 220); };
  return `<div class="clscroll"><table class="cltab"><tr><th>When</th><th>Who</th><th>What</th><th class="hide-s">Change</th></tr>${L.map(l => `<tr><td class="nowrap">${esc(stamp(l.at))}</td><td>${esc(l.user_email || '')}${l.as_developer ? ` ${pill('#c77dff', 'Developer')}` : ''}</td><td>${esc(TBL[l.tbl] || l.tbl)} ${esc(l.action)}</td><td class="hide-s">${esc(what(l))}</td></tr>`).join('') || '<tr><td colspan="4" class="meta">Nothing yet.</td></tr>'}</table></div>`;
}

async function showDelete() {
  const a = agOf(S.open), box = $('#delBox'); if (!a) return;
  let fp = [];
  try { fp = await C.rpc('dev_agency_footprint', { agency: a.id }); } catch (e) { toast(e.message, true); return; }
  const rows = fp.filter(f => Number(f.n) > 0);
  box.innerHTML = `<div class="addel"><b>Delete ${esc(a.name)} for good</b>
    <p>This removes the agency and everything that belongs to it. It cannot be undone. To stop access but keep everything, use Suspend instead.</p>
    ${rows.length ? `<ul>${rows.map(f => `<li>${esc(f.n)} ${esc(f.tbl.replace(/_/g, ' '))}${f.col !== 'agency_id' ? ` (${esc(f.col.replace(/_/g, ' '))})` : ''}</li>`).join('')}</ul>` : '<p class="hint">It owns no other rows.</p>'}
    <p class="hint">The audit log keeps its record, including this deletion. You cannot delete the only agency your own account belongs to.</p>
    <label>Type the agency's name exactly to confirm<input id="delName" autocomplete="off" placeholder="${esc(a.name)}"></label>
    <div class="btns"><button class="danger" id="bDel" disabled>Delete agency</button><button class="ghost" data-delcancel>Cancel</button></div></div>`;
}

// ── users ───────────────────────────────────────────────────────────────
function renderUsers() {
  const box = $('#t-users');
  box.innerHTML = `<div class="clsec"><h2>Find a person</h2><div class="clwho"><input id="uq" type="search" placeholder="Part of their email (3 or more letters)" value="${esc(S.uq || '')}"><button class="small primary" id="bFind">Find</button></div>
    <div id="uOut">${S.users ? usersHTML(S.users) : ''}</div></div>`;
}
const usersHTML = (U) => (U.length ? `<div class="clscroll"><table class="cltab"><tr><th>Email</th><th class="hide-s">Name</th><th>Agencies</th><th class="hide-s">Account</th></tr>${U.map(u => `<tr>
  <td>${esc(u.email)}${u.developer ? ` ${pill('#c77dff', 'Developer')}` : ''}</td><td class="hide-s">${esc(u.display_name || '')}</td>
  <td>${(u.memberships || []).map(m => `<div>${esc(m.agency)} · ${esc(ROLE_LABEL[m.role] || m.role)}${m.status !== 'active' ? ` (${esc(m.status)})` : ''}${m.agency_status !== 'active' ? ' (agency suspended)' : ''}</div>`).join('') || '<span class="meta">none</span>'}</td>
  <td class="hide-s meta">made ${esc(day(u.created_at))}<br>${u.last_sign_in_at ? `last sign-in ${esc(day(u.last_sign_in_at))}` : 'never signed in'}</td></tr>`).join('')}</table></div>` : '<p class="hint">No account matches.</p>');

// ── developers ──────────────────────────────────────────────────────────
async function loadDevs() {
  try { S.devs = await C.rpc('dev_developers'); } catch (e) { toast(e.message, true); S.devs = []; }
  const box = $('#t-devs');
  box.innerHTML = `<div class="clsec"><h2>Developers <span class="meta">${S.devs.length}</span></h2>
    <p class="hint">Developers can read and change every agency's data (with two-step sign-in), create and delete agencies, and add other developers. Keep this list short.</p>
    <div class="clscroll"><table class="cltab"><tr><th>Email</th><th class="hide-s">Name</th><th>Two-step</th><th class="hide-s">Added</th><th></th></tr>${S.devs.map(d => `<tr><td>${esc(d.email)}</td><td class="hide-s">${esc(d.display_name || '')}</td>
      <td>${d.mfa ? pill('#2ee6a6', 'On') : pill('#ffd166', 'Not set up')}</td><td class="hide-s">${esc(day(d.added_at))}${d.added_by_email ? `<div class="meta">by ${esc(d.added_by_email)}</div>` : ''}</td>
      <td>${S.devs.length > 1 ? `<button class="small ghost danger" data-rmdev="${esc(d.user_id)}" data-email="${esc(d.email)}">Remove</button>` : '<span class="meta">last developer</span>'}</td></tr>`).join('')}</table></div></div>
    <div class="clsec"><h2>Add a developer</h2>
      <p class="hint">They need an account already (an invite to any agency makes one). Type their sign-in email twice.</p>
      <div class="adgrid two"><label>Email<input id="dEmail" type="email" autocomplete="off"></label><label>Type it again<input id="dEmail2" type="email" autocomplete="off"></label></div>
      <label class="clcheck"><input type="checkbox" id="dOk"> I understand this account will be able to read and change every agency's data.</label>
      <div class="btns"><button class="primary" id="bAddDev">Add developer</button></div></div>`;
}

// ── view as ─────────────────────────────────────────────────────────────
function renderViewAs() {
  const va = C.viewAs(), act = S.agencies.filter(a => a.status === 'active');
  $('#t-viewas').innerHTML = `<div class="clsec"><h2>View as</h2>
    <p class="hint">See the toolkit's screens as a role in one agency, to check what its people see. Only the screens change, in this tab: the database still applies your own developer access, and nothing here gives any account more than it has. A banner shows on every page while it is on.</p>
    ${va ? `<div class="acstate"><b>On: ${esc(ROLE_LABEL[va.role] || va.role)} in ${esc(va.agency_name)}</b><div class="btns"><a class="small btnlink" href="./">Open the toolkit</a><button class="small" data-emt-acct="stopva">Stop</button></div></div>` : ''}
    <div class="adgrid two"><label>Agency<select id="vaAg">${act.map(a => `<option value="${esc(a.id)}"${va?.agency_id === a.id ? ' selected' : ''}>${esc(a.name)}</option>`).join('')}</select></label>
      <label>Role<select id="vaRole">${Object.keys(ROLE_LABEL).map(k => `<option value="${k}"${va?.role === k ? ' selected' : ''}>${ROLE_LABEL[k]}</option>`).join('')}</select></label></div>
    <div class="btns"><button class="primary" id="bVa"${act.length ? '' : ' disabled'}>Start viewing as</button></div></div>`;
}

// ── events ──────────────────────────────────────────────────────────────
document.addEventListener('click', async (e) => {
  const t = e.target.closest('button, a') || e.target, d = t.dataset || {};
  if (t.id === 'cmGo') return mfaGo();
  if (t.id === 'cmStart') { try { const en = await M.enroll(); $('#cmEnroll').innerHTML = M.enrollHTML('cm', en); $('#cmCode')?.focus(); } catch (er) { toast(er.message, true, 9000); } return; }
  if (!S.access) return;
  if (d.tab) return showTab(d.tab);
  if (d.open) return openAgency(d.open);
  if (d.close !== undefined) { S.open = null; renderAgencies(); return; }
  if (t.id === 'bNewAg') {
    const name = $('#nName').value.trim(), admin = $('#nAdmin').value.trim().toLowerCase();
    if (name.length < 2) return toast('Name the agency.', true);
    if (admin && !emailOk(admin)) return toast('Check the first admin\'s email.', true);
    return run(async () => {
      const a = await C.insert('agencies', { name, kind: $('#nKind').value, county: $('#nCounty').value.trim(), state: $('#nState').value.trim(), created_by: S.access.user_id });
      S.out.newAg = `<div class="invres"><p><b>${esc(a.name)}</b> created.</p></div>`;
      if (admin) {
        try { const r = await I.createInvite({ agency: a.id, email: admin, role: 'admin', name: $('#nAdminName').value.trim() }); S.out.newAg = `<div class="invres"><p><b>${esc(a.name)}</b> created. First admin invite:</p></div>${I.resultHTML(r)}`; }
        catch (er) { S.out.newAg += `<p class="acmsg err">The agency was made, but the invite failed: ${esc(er.message)}. Open the agency to try again.</p>`; }
      }
      await loadAgencies();
    }, 'Agency created.');
  }
  if (d.rename) {
    const a = agOf(d.rename), n = (prompt('New name for the agency:', a.name) || '').trim();
    if (!n || n === a.name) return;
    return run(async () => { await C.update('agencies', { id: a.id }, { name: n }); await loadAgencies(); }, 'Renamed.');
  }
  if (d.status) {
    const a = agOf(S.open);
    if (d.status === 'suspended' && !confirm(`Suspend ${a.name}?\n\nIts members lose access right away: they cannot sign in to it, and agencies that share with it stop seeing its data. Nothing is deleted. Reactivate to restore access.`)) return;
    return run(async () => { await C.update('agencies', { id: a.id }, { status: d.status }); await loadAgencies(); }, d.status === 'suspended' ? 'Suspended. Its members have lost access.' : 'Reactivated.');
  }
  if (d.del !== undefined) return showDelete();
  if (d.delcancel !== undefined) { $('#delBox').innerHTML = ''; return; }
  if (t.id === 'bDel') {
    const a = agOf(S.open), typed = $('#delName').value;
    if (typed !== a.name) return toast('Type the name exactly.', true);
    return run(async () => { const r = await C.rpc('dev_delete_agency', { agency: a.id, typed_name: typed }); S.open = null; await loadAgencies(); toast(`Deleted ${r.name}.`); });
  }
  if (d.mset) {
    const a = agOf(S.open);
    if (d.mset === 'removed' && !confirm('Remove this person from the agency? They lose access to it right away.')) return;
    return run(async () => { await C.update('memberships', { agency_id: a.id, user_id: d.u }, { status: d.mset, ...(d.mset === 'active' ? { approved_by: S.access.user_id } : {}) }); await loadAgencies(); }, 'Saved.');
  }
  if (d.invmake) { const f = I.readForm('dinv'); return run(async () => { S.out.inv = I.resultHTML(await I.createInvite({ agency: S.open, ...f })); await loadAgencies(); }); }
  if (d.invnew) { if (!confirm('Make a new link for this invite? The old link stops working.')) return; return run(async () => { S.out.inv = I.resultHTML(await I.newLink(d.invnew)); await loadAgencies(); }); }
  if (d.invrevoke) { if (!confirm('Revoke this invite? Its link stops working.')) return; return run(async () => { await I.revokeInvite(d.invrevoke); await loadAgencies(); }, 'Invite revoked.'); }
  if (d.copylink !== undefined || d.eml) { I.handleClick(t); return; }
  if (t.id === 'bFind') {
    S.uq = $('#uq').value.trim();
    if (S.uq.length < 3) return toast('Type at least 3 letters of the email.', true);
    return run(async () => { S.users = await C.rpc('dev_find_user', { q: S.uq }); $('#uOut').innerHTML = usersHTML(S.users); });
  }
  if (t.id === 'bAddDev') {
    const e1 = $('#dEmail').value.trim(), e2 = $('#dEmail2').value.trim();
    if (!emailOk(e1) || e1.toLowerCase() !== e2.toLowerCase()) return toast('Type the same email in both boxes.', true);
    if (!$('#dOk').checked) return toast('Check the box to confirm.', true);
    if (!confirm(`Make ${e1} a developer?`)) return;
    return run(async () => { await C.rpc('add_developer', { email: e1, confirm_email: e2 }); await loadDevs(); }, 'Developer added.');
  }
  if (d.rmdev) {
    if (!confirm(`Remove ${d.email} as a developer? They keep their account and agency memberships.`)) return;
    return run(async () => { await C.rpc('remove_developer', { dev_user: d.rmdev }); await loadDevs(); }, 'Removed.');
  }
  if (t.id === 'bVa') {
    const a = agOf($('#vaAg').value), role = $('#vaRole').value;
    C.setViewAs({ agency_id: a.id, agency_name: a.name, role });
    location.reload();
  }
});
document.addEventListener('change', (e) => {
  if (!S.access) return;
  const r = e.target.dataset?.mrole;
  if (r) run(async () => { await C.update('memberships', { agency_id: S.open, user_id: r }, { role: e.target.value }); await loadAgencies(); }, 'Role changed.').then(() => renderDetail());
});
document.addEventListener('input', (e) => { if (e.target.id === 'delName') $('#bDel').disabled = e.target.value !== agOf(S.open)?.name; });
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  if (e.target.id === 'cmCode') { e.preventDefault(); mfaGo(); }
  if (e.target.id === 'uq') $('#bFind')?.click();
});

boot();
