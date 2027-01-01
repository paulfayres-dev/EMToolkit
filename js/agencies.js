// Agencies page: your agencies, members and invite links (admins), sharing
// agreements between agencies, and the audit trail. Setting up agencies is in
// the developer console (admin.html). Every action here goes to the shared
// server; its rules decide what is allowed, and this page only shows the
// choices those rules permit.
import { esc } from './store.js';
import { mountShell } from './shell.js';
import * as C from './cloud.js';
import * as I from './invites.js';
import * as SD from './shareddevice.js';
import * as R from './rolelib.js';

mountShell({ module: 'agencies' });
const $ = (s, r = document) => r.querySelector(s);
const S = { user: null, list: [], cur: null, platform: false, agencies: [], text: null, sha: '', busy: false, invOut: '', roles: null, rolesErr: '', roleEdit: null };
function toast(msg, err, ms = 5000) { const t = $('#toast'); t.textContent = msg; t.classList.toggle('err', !!err); t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), ms); }
const pill = (c, label) => `<span class="ast" style="border-color:${c};color:${c}">${esc(label)}</span>`;
// A developer may run any agency (the server agrees); a developer Viewing As sees what that role would.
const isAdmin = () => S.cur?.role === 'admin' || (S.platform && !!S.cur && !S.cur.viewAs);
const agName = (id) => S.agencies.find(a => a.id === id)?.name || 'Unknown agency';
async function run(fn, okMsg) { if (S.busy) return; S.busy = true; try { const r = await fn(); if (okMsg) toast(okMsg); await load(); return r; } catch (e) { toast(e.message, true, 8000); } finally { S.busy = false; } }

$('#note').innerHTML = `<b>Shared server.</b> <span>${esc(C.CLOUD_NOTE)}</span>`;

// ── load ────────────────────────────────────────────────────────────────
async function load() {
  try { S.user = await C.user(); } catch (e) { S.user = null; $('#signin').innerHTML = `<p class="cloff">Cannot reach the shared server: ${esc(e.message)}</p>`; return; }
  if (!S.user) { renderSignIn(); for (const id of ['#mine', '#members', '#roles', '#agreements', '#audit', '#platform']) $(id).classList.add('hidden'); return; }
  let list, ags, plat, prof, texts;
  try { [list, ags, plat, prof, texts] = await Promise.all([C.myAgencies(), C.select('agencies', q => q.order('name')), C.access().then(a => !!a?.developer).catch(() => false), C.select('profiles', q => q.eq('user_id', S.user.id)), C.select('agreement_texts', q => q.order('created_at', { ascending: false }).limit(1))]);
  } catch (e) { $('#signin').innerHTML = `<p class="cloff">Could not load from the shared server: ${esc(e.message)}. <button class="small" id="bRetry">Try again</button></p>`; return; }
  S.list = list; S.agencies = ags; S.platform = !!plat; S.cur = C.pickAgency(list); S.profile = prof[0] || {};
  S.text = texts[0] || null; S.sha = S.text ? await C.sha256(S.text.body) : '';
  // Custom roles (server change 0013): admins define them; a server without them says so.
  S.roles = null; S.rolesErr = '';
  if (S.cur && isAdmin()) { try { S.roles = await C.select('agency_roles', q => q.eq('agency_id', S.cur.agency_id).order('name')); } catch (e) { S.rolesErr = e.message; } }
  renderSignIn(); renderMine(); renderRoles(); await Promise.all([renderMembers(), renderShared(), renderAgreements(), renderAudit()]); renderPlatform();
}

// ── sign in and profile ─────────────────────────────────────────────────
function renderSignIn() {
  const box = $('#signin');
  if (!S.user) {
    box.innerHTML = `<h2>Sign in</h2><div class="btns"><button class="primary" data-emt-acct="signin">Sign in</button></div><p class="hint">Sign in with your email and password, or have a sign-in link emailed to you. Accounts come only from an invite: your agency's admin sends you a link that sets up your account and joins you to the agency.</p>`;
    return;
  }
  box.innerHTML = `<h2>Signed in</h2><div class="clwho"><span>${esc(S.user.email)}</span>${S.platform ? pill('#c77dff', 'Developer') : ''}<button class="small ghost" id="bOut">Sign out</button></div>
    <div class="row" style="grid-template-columns:1fr 1fr;margin-top:10px"><label>Your name<input id="pName" value="${esc(S.profile.display_name || '')}" placeholder="As your agency knows you"></label><label>Title<input id="pTitle" value="${esc(S.profile.title || '')}" placeholder="Fire Chief; EM Coordinator"></label></div>
    <div class="btns"><button class="small" id="bProf">Save name and title</button></div>`;
}

// ── my agencies, ask to join ────────────────────────────────────────────
function renderMine() {
  const box = $('#mine'); box.classList.remove('hidden');
  const act = S.list.filter(m => m.status === 'active'), pend = S.list.filter(m => m.status === 'pending');
  const can = S.agencies.filter(a => a.status === 'active' && !S.list.some(m => m.agency_id === a.id && m.status !== 'removed'));
  box.innerHTML = `<h2>Your agencies</h2>
    ${act.length ? `<div class="clwho">${act.length > 1 ? `<label>Working as<select id="curAg">${act.map(m => `<option value="${m.agency_id}"${m.agency_id === S.cur?.agency_id ? ' selected' : ''}>${esc(m.agency.name)}</option>`).join('')}</select></label>` : `<b>${esc(S.cur.agency.name)}</b>`}<span class="meta">${esc(R.roleLabel(S.cur, { developer: S.platform && !S.cur.viewAs }))}</span>${S.cur.role === 'partner' ? '<a class="small btnlink" href="partner.html">Open Partner View</a></div><p class="hint">As a partner you see what this agency publishes to partners and can send it requests. Its people, inventory and other records are not shown to partners.</p>' : '<a class="small btnlink" href="inventory.html">Open the resource inventory</a></div>'}` : '<p class="hint">You are not in an agency yet. If your agency admin invited you, sign in with the invited email. Otherwise ask to join below.</p>'}
    ${pend.length ? `<p class="meta">Waiting for approval: ${pend.map(m => esc(m.agency.name)).join(', ')}</p>` : ''}
    ${can.length ? `<details class="clgrp"><summary class="meta">Ask to join an agency</summary><div class="clwho" style="margin-top:6px"><select id="joinAg">${can.map(a => `<option value="${a.id}">${esc(a.name)}${a.county ? ` (${esc(a.county)})` : ''}</option>`).join('')}</select><button class="small" id="bJoin">Ask to join</button></div><p class="hint">An admin of that agency approves you and sets your role.</p></details>` : ''}`;
}

// ── members and invites (admins) ────────────────────────────────────────
async function renderMembers() {
  const box = $('#members');
  if (!S.cur || !isAdmin()) { box.classList.add('hidden'); return; }
  box.classList.remove('hidden');
  const id = S.cur.agency_id;
  const [mem, inv] = await Promise.all([C.rpc('agency_members', { agency: id }), C.select('invites', q => q.eq('agency_id', id).is('accepted_at', null).is('revoked_at', null).order('created_at'))]);
  const roleSel = (m) => `<select data-role="${m.user_id}" aria-label="Role">${R.BASE_ROLES.map(r => `<option value="${r.k}"${r.k === m.role ? ' selected' : ''}>${esc(r.label)}</option>`).join('')}</select>${
    ['editor', 'viewer'].includes(m.role) && S.roles?.length ? `<select data-crole="${m.user_id}" aria-label="Custom role" style="margin-top:4px;max-width:100%"><option value="">No custom role</option>${S.roles.map(r => `<option value="${r.id}"${r.id === m.custom_role_id ? ' selected' : ''}>${esc(r.name)}</option>`).join('')}</select>` : ''}`;
  const order = { pending: 0, active: 1, removed: 2 };
  box.innerHTML = `<h2>People in ${esc(S.cur.agency.name)}</h2>
    <div class="clscroll"><table class="cltab"><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th></th></tr>
    ${(mem || []).sort((a, b) => order[a.status] - order[b.status] || (a.display_name || a.email).localeCompare(b.display_name || b.email)).map(m => `<tr><td>${esc(m.display_name || '')}${m.title ? `<div class="meta">${esc(m.title)}</div>` : ''}</td><td>${esc(m.email)}</td><td>${m.status === 'removed' ? esc(m.role) : roleSel(m)}</td><td>${m.status === 'pending' ? pill('#ffd166', 'Asked to join') : m.status === 'active' ? pill('#2ee6a6', 'Active') : pill('#6b7a8c', 'Removed')}</td>
      <td>${m.status === 'pending' ? `<button class="small primary-soft" data-approve="${m.user_id}">Approve</button> <button class="small ghost" data-mremove="${m.user_id}">Decline</button>` : m.status === 'active' && m.user_id !== S.user.id ? `<button class="small ghost danger" data-mremove="${m.user_id}">Remove</button>` : m.status === 'removed' ? `<button class="small ghost" data-approve="${m.user_id}">Restore</button>` : ''}</td></tr>`).join('')}</table></div>
    <h3 style="font-size:13px;margin:14px 0 6px">Invite someone</h3>
    ${I.formHTML({ id: 'inv', dev: S.platform })}
    <p class="hint">You get the link and an email file to send from your own email program; the Toolkit does not send email. The link opens a page where they set a password (or sign in) and join ${esc(S.cur.agency.name)} with the role you chose. Each link works once, for 7 days, and only for the email you typed. A new link for the same person replaces the old one.</p>
    <h3 style="font-size:13px;margin:14px 0 6px">Open invites</h3>
    ${I.rowsHTML(inv)}`;
  $('#invOut').innerHTML = S.invOut || '';
}

// ── custom roles (admins) ──
const lvlPill = { none: ['#6b7a8c', 'None'], view: ['#4cc9f0', 'View'], edit: ['#2ee6a6', 'Change'] };
function renderRoles() {
  const box = $('#roles');
  if (!S.cur || !isAdmin()) { box.classList.add('hidden'); return; }
  box.classList.remove('hidden');
  if (S.rolesErr) { box.innerHTML = `<h2>Roles</h2><p class="hint">Custom roles are not on the shared server yet (${esc(S.rolesErr)}).</p>`; return; }
  const list = S.roles || [], ed = S.roleEdit;
  const sum = (r) => R.AREAS.map(a => { const v = R.roleDraft(r).perms[a.k]; return v === 'none' ? '' : `${a.label}: ${R.LEVELS[v]}`; }).filter(Boolean).join(' · ') || 'No areas';
  box.innerHTML = `<h2>Roles</h2>
    <p class="hint">Three kinds of account: the <b>Developer</b> (EM Toolkit itself; every agency), <b>Agency Admins</b> (everything for ${esc(S.cur.agency.name)}, including people and roles), and <b>Agency Users</b>, who get what you allow here. Make a role for each kind of work (Logistics, PIO, Volunteer), set None, View or Change for each area, then give it to people in the list above. The server enforces it.</p>
    ${list.length ? `<div class="clscroll"><table class="cltab"><tr><th>Role</th><th>Areas</th><th class="hide-s">Home puts first</th><th></th></tr>
    ${list.map(r => `<tr><td><b>${esc(r.name)}</b></td><td><span class="meta">${esc(sum(r))}</span></td><td class="hide-s">${esc(R.HOME_FOCUS[r.home] || '')}</td>
      <td class="nowrap"><button class="small ghost" data-redit="${r.id}">Edit</button> <button class="small ghost danger" data-rdel="${r.id}" data-rname="${esc(r.name)}">Delete</button></td></tr>`).join('')}</table></div>` : '<p class="hint">No custom roles yet. Without one, an Agency User may change every area, and an Agency User, view only, may view every area.</p>'}
    ${ed ? roleFormHTML(ed) : '<div class="btns"><button class="small primary-soft" id="rNew">+ New Role</button></div>'}`;
}
function roleFormHTML(r) {
  return `<div class="rform"><h3 style="font-size:13px;margin:14px 0 6px">${r.id ? `Edit ${esc(r.name)}` : 'New Role'}</h3>
    <div class="clwho"><label>Name<input id="rName" maxlength="40" value="${esc(r.name)}" placeholder="Logistics, PIO, Volunteer"></label>
      <label>Home puts first<select id="rHome">${Object.entries(R.HOME_FOCUS).map(([k, v]) => `<option value="${k}"${k === r.home ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select></label></div>
    <div class="clscroll"><table class="cltab"><tr><th>Area</th><th>Level</th></tr>
    ${R.AREAS.map(a => `<tr><td><b>${esc(a.label)}</b><div class="meta">${esc(a.hint)}</div></td><td><select data-rarea="${a.k}" aria-label="${esc(a.label)}">${Object.entries(R.LEVELS).map(([k, v]) => `<option value="${k}"${k === r.perms[a.k] ? ' selected' : ''}>${v}</option>`).join('')}</select></td></tr>`).join('')}</table></div>
    <p id="rMsg" class="hint" role="alert"></p>
    <div class="btns"><button class="small primary" id="rSave">Save Role</button> <button class="small ghost" id="rCancel">Cancel</button></div></div>`;
}
function readRole() {
  const r = { ...S.roleEdit, name: $('#rName').value.trim(), home: $('#rHome').value, perms: {} };
  document.querySelectorAll('[data-rarea]').forEach(x => { r.perms[x.dataset.rarea] = x.value; });
  return r;
}

// ── shared devices (admins) ──
const when = (t) => (t ? new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'never');
async function renderShared() {
  const box = $('#shared');
  if (!S.cur || !isAdmin()) { box.classList.add('hidden'); return; }
  let devs = [], uses = [];
  try { [devs, uses] = await Promise.all([SD.listDevices(S.cur.agency_id), SD.listUses(S.cur.agency_id)]); }
  catch (e) { box.classList.remove('hidden'); box.innerHTML = `<h2>Shared Devices</h2><p class="hint">Not available yet: ${esc(e.message)}</p>`; return; }
  box.classList.remove('hidden');
  const live = (devs || []).filter(d => !d.revoked_at);
  box.innerHTML = `<h2>Shared Devices</h2>
    <p class="hint">Computers, laptops or tablets anyone can use for ${esc(S.cur.agency.name)} without signing in. Set one up on the device itself: Settings, This Device.</p>
    ${(uses || []).length ? `<h3 style="font-size:13px;margin:12px 0 6px">Used Without an Account</h3>
    <div class="clscroll"><table class="cltab"><tr><th>Name (typed, not verified)</th><th>Device</th><th>Incident</th><th>Last used</th><th></th></tr>
    ${uses.map(u => `<tr><td>${esc(u.typed_name)}${u.typed_title || u.typed_agency ? `<div class="meta">${esc([u.typed_title, u.typed_agency].filter(Boolean).join(', '))}</div>` : ''}${u.typed_email || u.typed_phone ? `<div class="meta">${esc([u.typed_email, u.typed_phone].filter(Boolean).join(' · '))}</div>` : ''}</td><td>${esc(u.device_name)}</td><td>${esc(u.incident || 'No incident open')}</td><td>${esc(when(u.last_at))}${u.reports > 1 ? ` <span class="meta">(${u.reports} times)</span>` : ''}</td>
      <td><button class="small primary-soft" data-sdinvite="${u.id}" data-sdname="${esc(u.typed_name)}" data-sdemail="${esc(u.typed_email || '')}">Invite</button> <button class="small ghost" data-sddismiss="${u.id}">Dismiss</button></td></tr>`).join('')}</table></div>` : '<p class="hint">No one has used a shared device without an account since the last review.</p>'}
    <h3 style="font-size:13px;margin:12px 0 6px">Devices</h3>
    ${live.length ? `<div class="clscroll"><table class="cltab"><tr><th>Device</th><th>Set up</th><th>Last used</th><th></th></tr>
    ${live.map(d => `<tr><td>${esc(d.name)}</td><td>${esc(when(d.created_at))}</td><td>${esc(when(d.last_seen_at))}</td><td><button class="small ghost" data-sdrevoke="${d.id}" data-sdname="${esc(d.name)}">Stop Sharing</button></td></tr>`).join('')}</table></div>` : '<p class="hint">No shared devices.</p>'}`;
}

// ── agreements ──────────────────────────────────────────────────────────
const AG_STATUS = { proposed: ['#ffd166', 'Waiting for signature'], active: ['#2ee6a6', 'Active: sharing'], declined: ['#6b7a8c', 'Declined'], withdrawn: ['#6b7a8c', 'Withdrawn'], revoked: ['#6b7a8c', 'Ended'] };
const sig = (g, s) => g[`${s}_signed_at`] ? `<p class="clsig">Signed for <b>${esc(agName(g[`agency_${s}`]))}</b> by <b>${esc(g[`${s}_signer_name`])}</b>${g[`${s}_signer_title`] ? `, ${esc(g[`${s}_signer_title`])}` : ''} (${esc(g[`${s}_signer_email`] || '')}), ${esc(new Date(g[`${s}_signed_at`]).toLocaleString('en-US'))}</p>` : `<p class="clsig">Not yet signed for <b>${esc(agName(g[`agency_${s}`]))}</b></p>`;
async function renderAgreements() {
  const box = $('#agreements');
  if (!S.cur || S.cur.role === 'partner') { box.classList.add('hidden'); return; }
  box.classList.remove('hidden');
  const me = S.cur.agency_id;
  const G = (await C.select('agreements', q => q.or(`agency_a.eq.${me},agency_b.eq.${me}`).order('created_at', { ascending: false })));
  const live = G.filter(g => ['proposed', 'active'].includes(g.status)), past = G.filter(g => !live.includes(g));
  const busyWith = new Set(live.map(g => g.agency_a === me ? g.agency_b : g.agency_a));
  const others = S.agencies.filter(a => a.id !== me && a.status === 'active' && !busyWith.has(a.id));
  const card = (g) => { const other = g.agency_a === me ? g.agency_b : g.agency_a, st = AG_STATUS[g.status], toSign = g.status === 'proposed' && g.agency_b === me;
    return `<div class="ccard" style="--c:${st[0]}"><div class="ch"><div class="am"><b>${esc(agName(other))}</b><span>${g.agency_a === me ? 'Proposed by your agency' : 'Proposed by them'} · version ${esc(g.text_version)} · fingerprint ${esc(g.text_sha256.slice(0, 12))}…</span></div>${pill(st[0], st[1])}</div>
      <div style="padding:0 10px 8px">${sig(g, 'a')}${sig(g, 'b')}${g.ended_at ? `<p class="clsig">${esc(st[1])} ${esc(new Date(g.ended_at).toLocaleString('en-US'))}${g.ended_reason ? `: ${esc(g.ended_reason)}` : ''}</p>` : ''}
      ${isAdmin() ? `<div class="btns">${toSign ? `<button class="small primary" data-sign="${g.id}">Read and sign</button><button class="small ghost" data-act="decline" data-g="${g.id}">Decline</button>` : ''}${g.status === 'proposed' && g.agency_a === me ? `<button class="small ghost" data-act="withdraw" data-g="${g.id}">Withdraw</button>` : ''}${g.status === 'active' ? `<button class="small ghost danger" data-act="revoke" data-g="${g.id}">End sharing</button>` : ''}</div>` : ''}
      <div id="signbox-${g.id}"></div></div></div>`; };
  box.innerHTML = `<h2>Sharing agreements<span class="btns">${isAdmin() && others.length && S.text ? '<button class="small primary" id="bPropose">Propose sharing with an agency</button>' : ''}</span></h2>
    <div id="proposeBox"></div>
    ${live.map(card).join('') || '<p class="hint">No agreements yet. Your agency sees only its own resources until it links with another agency.</p>'}
    ${past.length ? `<details><summary class="meta">${past.length} ended, declined or withdrawn</summary>${past.map(card).join('')}</details>` : ''}
    ${!isAdmin() ? '<p class="hint">Only your agency\'s admins can propose, sign or end agreements.</p>' : ''}`;
  box.dataset.others = JSON.stringify(others.map(a => [a.id, a.name]));
}
function signForm({ agency, title, action }) {
  return `<div class="cform" style="margin-top:8px"><h3>${esc(title)}</h3><div class="cltext">${esc(S.text.body)}</div>
    <p class="clsig">Version ${esc(S.text.version)}, fingerprint (SHA-256) ${esc(S.sha)}</p>
    <label class="clcheck"><input type="checkbox" id="sgOk"> I have read this agreement and I am authorized to sign it for ${esc(agency)}.</label>
    <div class="row" style="grid-template-columns:1fr 1fr"><label>Your full name<input id="sgName" value="${esc(S.profile.display_name || '')}" autocomplete="name"></label><label>Title<input id="sgTitle" value="${esc(S.profile.title || '')}"></label></div>
    <div class="btns"><button class="primary" data-dosign="${action}">Sign</button><button class="ghost" data-nosign>Cancel</button></div></div>`;
}

// ── audit (admins) ──────────────────────────────────────────────────────
const TBL = { resources: 'Inventory', people: 'People', memberships: 'Access', agreements: 'Agreement', agencies: 'Agency', invites: 'Invite', platform_admins: 'Developers' };
async function renderAudit() {
  const box = $('#audit');
  if (!S.cur || !isAdmin()) { box.classList.add('hidden'); return; }
  const L = await C.select('audit_log', q => q.eq('agency_id', S.cur.agency_id).order('at', { ascending: false }).limit(60));
  box.classList.remove('hidden');
  const what = (l) => { const c = l.changes || {}; if (l.action === 'update') return Object.keys(c).filter(k => !['created_at'].includes(k)).map(k => `${k}: ${JSON.stringify(c[k].from)} → ${JSON.stringify(c[k].to)}`).join('; ').slice(0, 220); return [c.name, c.category, c.type, c.email, c.role, c.status].filter(Boolean).join(' · ').slice(0, 220); };
  box.innerHTML = `<h2>Audit trail <span class="meta" style="text-transform:none;letter-spacing:0">last 60 changes, recorded by the server with the signed-in account</span></h2>
    <div class="clscroll"><table class="cltab"><tr><th>When</th><th>Who</th><th>What</th><th>Change</th></tr>${L.map(l => `<tr><td>${esc(new Date(l.at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))}</td><td>${esc(l.user_email || '')}${l.as_developer ? ` ${pill('#c77dff', 'Developer')}` : ''}</td><td>${esc(TBL[l.tbl] || l.tbl)} ${esc(l.action)}</td><td>${esc(what(l))}</td></tr>`).join('') || '<tr><td colspan="4" class="meta">Nothing yet.</td></tr>'}</table></div>`;
}

// ── platform admin ──────────────────────────────────────────────────────
function renderPlatform() {
  const box = $('#platform');
  if (!S.user) { box.classList.add('hidden'); return; }
  box.classList.remove('hidden');
  if (!S.platform) { box.innerHTML = '<details><summary class="meta">Toolkit setup code</summary><div class="clwho" style="margin-top:6px"><input id="code" placeholder="One-time setup code" autocomplete="off"><button class="small" id="bClaim">Use code</button></div><p class="hint">Only the toolkit\'s developer has one. It works once.</p></details>'; return; }
  box.innerHTML = `<h2>Developer</h2><div class="clwho"><a class="small btnlink" href="admin.html">Open the developer console</a><span class="meta">Create, rename, suspend and delete agencies; invite their first admins; manage developers.</span></div>`;
}

// ── events ──────────────────────────────────────────────────────────────
document.addEventListener('click', async (e) => {
  const t = e.target, d = t.dataset;
  if (t.id === 'bRetry') { load(); return; }
  if (t.id === 'bOut') { await C.signOut().catch(() => {}); location.reload(); return; }
  if (t.id === 'bProf') return run(() => C.update('profiles', { user_id: S.user.id }, { display_name: $('#pName').value.trim(), title: $('#pTitle').value.trim() }), 'Saved.');
  if (t.id === 'bJoin') return run(() => C.insert('memberships', { agency_id: $('#joinAg').value, user_id: S.user.id }), 'Asked. An admin of that agency will approve you.');
  if (d.approve) return run(() => C.update('memberships', { agency_id: S.cur.agency_id, user_id: d.approve }, { status: 'active', approved_by: S.user.id }), 'Approved.');
  if (d.mremove) { if (!confirm('Remove this person from the agency? They lose access at once.')) return; return run(() => C.update('memberships', { agency_id: S.cur.agency_id, user_id: d.mremove }, { status: 'removed' }), 'Removed.'); }
  if (d.sdinvite) {
    // Start an invite with the typed name filled in; mark the use handled once the invite is made.
    const nm = $('#invName'); if (nm) { nm.value = d.sdname || ''; if ($('#invEmail')) $('#invEmail').value = d.sdemail || ''; $('#invEmail')?.focus(); nm.closest('.invform')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
    S.sdPending = d.sdinvite; toast(d.sdemail ? `Check the role, then press Make invite for ${d.sdname}.` : `Type ${d.sdname}'s email and press Make invite.`);
    return;
  }
  if (t.id === 'rNew') { S.roleEdit = R.roleDraft({}); renderRoles(); $('#rName')?.focus(); return; }
  if (d.redit) { S.roleEdit = R.roleDraft((S.roles || []).find(r => r.id === d.redit)); renderRoles(); $('#rName')?.focus(); return; }
  if (t.id === 'rCancel') { S.roleEdit = null; renderRoles(); return; }
  if (t.id === 'rSave') {
    const r = readRole(), bad = R.roleProblem(r, S.roles || []);
    if (bad) { $('#rMsg').textContent = bad; $('#rName').focus(); return; }
    const row = { name: r.name, home: r.home, perms: r.perms };
    return run(async () => { if (r.id) await C.update('agency_roles', { id: r.id }, row); else await C.insert('agency_roles', { ...row, agency_id: S.cur.agency_id }); S.roleEdit = null; }, `Saved ${r.name}.`);
  }
  if (d.rdel) { if (!confirm(`Delete the role ${d.rname}? People who had it can view every area but change nothing until you give them another role.`)) return; return run(() => C.remove('agency_roles', { id: d.rdel }), 'Role deleted.'); }
  if (d.sddismiss) return run(() => SD.handleUse(+d.sddismiss, 'dismissed'), 'Dismissed.');
  if (d.sdrevoke) { if (!confirm(`Stop sharing ${d.sdname}? It will need sign-in again.`)) return; return run(() => SD.revoke(d.sdrevoke), 'Stopped.'); }
  if (d.invmake) { const f = I.readForm('inv'); return run(async () => { S.invOut = I.resultHTML(await I.createInvite({ agency: S.cur.agency_id, ...f })); if (S.sdPending) { await SD.handleUse(+S.sdPending, 'invited').catch(() => {}); S.sdPending = null; } }); }
  if (d.invnew) { if (!confirm('Make a new link for this invite? The old link stops working.')) return; return run(async () => { S.invOut = I.resultHTML(await I.newLink(d.invnew)); }); }
  if (d.invrevoke) { if (!confirm('Revoke this invite? Its link stops working.')) return; return run(() => I.revokeInvite(d.invrevoke), 'Invite revoked.'); }
  if (d.copylink !== undefined || d.eml) { I.handleClick(t); return; }
  if (t.id === 'bPropose') { const others = JSON.parse($('#agreements').dataset.others || '[]'); $('#proposeBox').innerHTML = `<div class="clwho"><label>Share with<select id="pOther">${others.map(([id, n]) => `<option value="${id}">${esc(n)}</option>`).join('')}</select></label></div>${signForm({ agency: S.cur.agency.name, title: 'Propose and sign the sharing agreement', action: 'propose' })}`; return; }
  if (d.sign) { $(`#signbox-${d.sign}`).innerHTML = signForm({ agency: S.cur.agency.name, title: 'Sign the sharing agreement', action: `sign:${d.sign}` }); return; }
  if (d.nosign !== undefined) { $('#proposeBox').innerHTML = ''; document.querySelectorAll('[id^="signbox-"]').forEach(x => { x.innerHTML = ''; }); return; }
  if (d.dosign) {
    if (!$('#sgOk').checked) return toast('Check the box to confirm you read it and may sign for your agency.', true);
    const name = $('#sgName').value.trim(), title = $('#sgTitle').value.trim();
    if (name.length < 3) return toast('Type your full name to sign.', true);
    if (d.dosign === 'propose') return run(() => C.rpc('propose_agreement', { mine: S.cur.agency_id, other: $('#pOther').value, version: S.text.version, signer_name: name, signer_title: title, sha: S.sha }), 'Signed and sent. Their admin will see it to sign.');
    const id = d.dosign.split(':')[1];
    return run(() => C.rpc('act_on_agreement', { agreement: id, act: 'sign', signer_name: name, signer_title: title, sha: S.sha }), 'Signed. The two agencies now share their inventories.');
  }
  if (d.act) { const verb = { decline: 'Decline this agreement?', withdraw: 'Withdraw your proposal?', revoke: 'End sharing with this agency? Each side stops seeing the other at once.' }[d.act]; if (!confirm(verb)) return; const reason = d.act === 'revoke' ? (prompt('Reason (optional, recorded with the agreement):') || '') : ''; return run(() => C.rpc('act_on_agreement', { agreement: d.g, act: d.act, reason }), 'Done.'); }
  if (t.id === 'bClaim') return run(async () => { const ok = await C.rpc('claim_platform_admin', { code: $('#code').value.trim() }); if (!ok) throw new Error('That code did not work. It may have been used already.'); }, 'You are the platform admin.');
});
document.addEventListener('change', (e) => {
  if (e.target.id === 'curAg') { C.setAgency(e.target.value); load(); return; }
  const r = e.target.dataset.role; if (r) run(() => C.update('memberships', { agency_id: S.cur.agency_id, user_id: r }, { role: e.target.value }), 'Role changed.');
  const cr = e.target.dataset.crole; if (cr) run(() => C.update('memberships', { agency_id: S.cur.agency_id, user_id: cr }, { custom_role_id: e.target.value || null }), e.target.value ? 'Custom role given.' : 'Custom role removed.');
});

try { C.onAuth((ev) => { if (ev === 'SIGNED_IN' || ev === 'SIGNED_OUT') load(); }); } catch (e) { $('#signin').innerHTML = `<p class="cloff">${esc(e.message)}</p>`; }
load();
