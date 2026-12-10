// Agencies page: sign in, your agencies, members and invites (admins), sharing
// agreements between agencies, the audit trail, and agency setup (platform
// admin). Every action here goes to the shared server; its rules decide what
// is allowed, and this page only shows the choices those rules permit.
import { esc } from './store.js';
import { mountShell } from './shell.js';
import * as C from './cloud.js';
import { when } from './when.js';

mountShell({ module: 'agencies' });
const $ = (s, r = document) => r.querySelector(s);
const S = { user: null, list: [], cur: null, platform: false, agencies: [], text: null, sha: '', busy: false };
function toast(msg, err, ms = 5000) { const t = $('#toast'); t.textContent = msg; t.classList.toggle('err', !!err); t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), ms); }
const pill = (c, label) => `<span class="ast" style="border-color:${c};color:${c}">${esc(label)}</span>`;
const isAdmin = () => S.cur?.role === 'admin';
const agName = (id) => S.agencies.find(a => a.id === id)?.name || 'Unknown agency';
async function run(fn, okMsg) { if (S.busy) return; S.busy = true; try { const r = await fn(); if (okMsg) toast(okMsg); await load(); return r; } catch (e) { toast(e.message, true, 8000); } finally { S.busy = false; } }

$('#note').innerHTML = `<b>Shared server.</b> <span>${esc(C.CLOUD_NOTE)}</span>`;

// ── load ────────────────────────────────────────────────────────────────
async function load() {
  try { S.user = await C.user(); } catch (e) { S.user = null; $('#signin').innerHTML = `<p class="cloff">Cannot reach the shared server: ${esc(e.message)}</p>`; return; }
  if (!S.user) { renderSignIn(); for (const id of ['#mine', '#members', '#agreements', '#audit', '#platform']) $(id).classList.add('hidden'); return; }
  let list, ags, plat, prof, texts;
  try { [list, ags, plat, prof, texts] = await Promise.all([C.myAgencies(), C.select('agencies', q => q.order('name')), C.rpc('am_platform_admin').catch(() => false), C.select('profiles', q => q.eq('user_id', S.user.id)), C.select('agreement_texts', q => q.order('created_at', { ascending: false }).limit(1))]);
  } catch (e) { $('#signin').innerHTML = `<p class="cloff">Could not load from the shared server: ${esc(e.message)}. <button class="small" id="bRetry">Try again</button></p>`; return; }
  S.list = list; S.agencies = ags; S.platform = !!plat; S.cur = C.pickAgency(list); S.profile = prof[0] || {};
  S.text = texts[0] || null; S.sha = S.text ? await C.sha256(S.text.body) : '';
  renderSignIn(); renderMine(); await Promise.all([renderMembers(), renderAgreements(), renderAudit()]); renderPlatform();
}

// ── sign in and profile ─────────────────────────────────────────────────
function renderSignIn() {
  const box = $('#signin');
  if (!S.user) {
    box.innerHTML = `<h2>Sign in</h2><div class="row"><label>Work email<input id="email" type="email" autocomplete="email" placeholder="name@agency.gov"></label></div><div class="btns"><button class="primary" id="bSend">Email me a sign-in link</button></div><p class="hint">Open the link on this device, in this browser. The first time, this also makes your account; it gives no access until an agency admin invites or approves you.</p>`;
    return;
  }
  box.innerHTML = `<h2>Signed in</h2><div class="clwho"><span>${esc(S.user.email)}</span>${S.platform ? pill('#c77dff', 'Platform admin') : ''}<button class="small ghost" id="bOut">Sign out</button></div>
    <div class="row" style="grid-template-columns:1fr 1fr;margin-top:10px"><label>Your name<input id="pName" value="${esc(S.profile.display_name || '')}" placeholder="As your agency knows you"></label><label>Title<input id="pTitle" value="${esc(S.profile.title || '')}" placeholder="Fire Chief; EM Coordinator"></label></div>
    <div class="btns"><button class="small" id="bProf">Save name and title</button></div>`;
}

// ── my agencies, ask to join ────────────────────────────────────────────
function renderMine() {
  const box = $('#mine'); box.classList.remove('hidden');
  const act = S.list.filter(m => m.status === 'active'), pend = S.list.filter(m => m.status === 'pending');
  const can = S.agencies.filter(a => a.status === 'active' && !S.list.some(m => m.agency_id === a.id && m.status !== 'removed'));
  box.innerHTML = `<h2>Your agencies</h2>
    ${act.length ? `<div class="clwho">${act.length > 1 ? `<label>Working as<select id="curAg">${act.map(m => `<option value="${m.agency_id}"${m.agency_id === S.cur?.agency_id ? ' selected' : ''}>${esc(m.agency.name)}</option>`).join('')}</select></label>` : `<b>${esc(S.cur.agency.name)}</b>`}<span class="meta">${esc(C.ROLES[S.cur.role])}</span>${S.cur.role === 'partner' ? '<a class="small btnlink" href="partner.html">Open Partner View</a></div><p class="hint">As a partner you see what this agency publishes to partners and can send it requests. Its people, inventory and other records are not shown to partners.</p>' : '<a class="small btnlink" href="inventory.html">Open the resource inventory</a></div>'}` : '<p class="hint">You are not in an agency yet. If your agency admin invited you, sign in with the invited email. Otherwise ask to join below.</p>'}
    ${pend.length ? `<p class="meta">Waiting for approval: ${pend.map(m => esc(m.agency.name)).join(', ')}</p>` : ''}
    ${can.length ? `<details class="clgrp"><summary class="meta">Ask to join an agency</summary><div class="clwho" style="margin-top:6px"><select id="joinAg">${can.map(a => `<option value="${a.id}">${esc(a.name)}${a.county ? ` (${esc(a.county)})` : ''}</option>`).join('')}</select><button class="small" id="bJoin">Ask to join</button></div><p class="hint">An admin of that agency approves you and sets your role.</p></details>` : ''}`;
}

// ── members and invites (admins) ────────────────────────────────────────
async function renderMembers() {
  const box = $('#members');
  if (!S.cur || !isAdmin()) { box.classList.add('hidden'); return; }
  box.classList.remove('hidden');
  const id = S.cur.agency_id;
  const [mem, inv] = await Promise.all([C.rpc('agency_members', { agency: id }), C.select('invites', q => q.eq('agency_id', id).is('accepted_at', null).order('created_at'))]);
  const roleSel = (m) => `<select data-role="${m.user_id}" aria-label="Role">${Object.keys(C.ROLES).map(k => `<option value="${k}"${k === m.role ? ' selected' : ''}>${k[0].toUpperCase() + k.slice(1)}</option>`).join('')}</select>`;
  const order = { pending: 0, active: 1, removed: 2 };
  box.innerHTML = `<h2>People in ${esc(S.cur.agency.name)}</h2>
    <div class="clscroll"><table class="cltab"><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th></th></tr>
    ${(mem || []).sort((a, b) => order[a.status] - order[b.status] || (a.display_name || a.email).localeCompare(b.display_name || b.email)).map(m => `<tr><td>${esc(m.display_name || '')}${m.title ? `<div class="meta">${esc(m.title)}</div>` : ''}</td><td>${esc(m.email)}</td><td>${m.status === 'removed' ? esc(m.role) : roleSel(m)}</td><td>${m.status === 'pending' ? pill('#ffd166', 'Asked to join') : m.status === 'active' ? pill('#2ee6a6', 'Active') : pill('#6b7a8c', 'Removed')}</td>
      <td>${m.status === 'pending' ? `<button class="small primary-soft" data-approve="${m.user_id}">Approve</button> <button class="small ghost" data-mremove="${m.user_id}">Decline</button>` : m.status === 'active' && m.user_id !== S.user.id ? `<button class="small ghost danger" data-mremove="${m.user_id}">Remove</button>` : m.status === 'removed' ? `<button class="small ghost" data-approve="${m.user_id}">Restore</button>` : ''}</td></tr>`).join('')}</table></div>
    <h3 style="font-size:13px;margin:14px 0 6px">Invite by email</h3>
    <div class="clwho"><input id="invEmail" type="email" placeholder="name@agency.gov" style="min-width:220px"><select id="invRole">${Object.entries(C.ROLES).map(([k, v]) => `<option value="${k}"${k === 'editor' ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select><button class="small primary" id="bInvite">Invite</button></div>
    <p class="hint">The page does not send the invitation email. Tell the person to open ${esc(location.origin + location.pathname)} and sign in with that email; the invite takes effect when they do.</p>
    ${inv.length ? `<table class="cltab"><tr><th>Invited</th><th>Role</th><th>When</th><th></th></tr>${inv.map(i => `<tr><td>${esc(i.email)}</td><td>${esc(i.role)}</td><td>${esc(when(i.created_at))}</td><td><button class="small ghost" data-uninvite="${i.id}">Cancel</button></td></tr>`).join('')}</table>` : ''}`;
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
const TBL = { resources: 'Inventory', people: 'People', memberships: 'Access', agreements: 'Agreement', agencies: 'Agency', invites: 'Invite' };
async function renderAudit() {
  const box = $('#audit');
  if (!S.cur || !isAdmin()) { box.classList.add('hidden'); return; }
  const L = await C.select('audit_log', q => q.eq('agency_id', S.cur.agency_id).order('at', { ascending: false }).limit(60));
  box.classList.remove('hidden');
  const what = (l) => { const c = l.changes || {}; if (l.action === 'update') return Object.keys(c).filter(k => !['created_at'].includes(k)).map(k => `${k}: ${JSON.stringify(c[k].from)} → ${JSON.stringify(c[k].to)}`).join('; ').slice(0, 220); return [c.name, c.category, c.type, c.email, c.role, c.status].filter(Boolean).join(' · ').slice(0, 220); };
  box.innerHTML = `<h2>Audit trail <span class="meta" style="text-transform:none;letter-spacing:0">last 60 changes, recorded by the server with the signed-in account</span></h2>
    <div class="clscroll"><table class="cltab"><tr><th>When</th><th>Who</th><th>What</th><th>Change</th></tr>${L.map(l => `<tr><td>${esc(new Date(l.at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))}</td><td>${esc(l.user_email || '')}</td><td>${esc(TBL[l.tbl] || l.tbl)} ${esc(l.action)}</td><td>${esc(what(l))}</td></tr>`).join('') || '<tr><td colspan="4" class="meta">Nothing yet.</td></tr>'}</table></div>`;
}

// ── platform admin ──────────────────────────────────────────────────────
function renderPlatform() {
  const box = $('#platform');
  if (!S.user) { box.classList.add('hidden'); return; }
  box.classList.remove('hidden');
  if (!S.platform) { box.innerHTML = '<details><summary class="meta">Toolkit setup code</summary><div class="clwho" style="margin-top:6px"><input id="code" placeholder="One-time setup code" autocomplete="off"><button class="small" id="bClaim">Use code</button></div><p class="hint">Only the toolkit\'s developer has one. It works once.</p></details>'; return; }
  box.innerHTML = `<h2>Set up agencies <span class="meta" style="text-transform:none;letter-spacing:0">platform admin: you manage access, not agencies' data</span></h2>
    <div class="row" style="grid-template-columns:2fr 1.4fr 1fr"><label>Agency name<input id="nName" placeholder="Crandall Fire Department"></label><label>Kind<select id="nKind">${Object.entries(C.AGENCY_KINDS).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select></label><label>County<input id="nCounty" value="Kaufman"></label></div>
    <div class="row" style="grid-template-columns:2fr 1fr"><label>First admin's email<input id="nAdmin" type="email" placeholder="chief@agency.gov"></label><span></span></div>
    <div class="btns"><button class="primary" id="bNewAg">Add agency and invite its admin</button></div>
    <div class="clscroll"><table class="cltab"><tr><th>Agency</th><th>Kind</th><th>County</th><th>Status</th><th></th></tr>${S.agencies.map(a => `<tr><td>${esc(a.name)}</td><td>${esc(C.AGENCY_KINDS[a.kind] || a.kind)}</td><td>${esc(a.county)}</td><td>${a.status === 'active' ? pill('#2ee6a6', 'Active') : pill('#ff3b5c', 'Suspended')}</td><td><button class="small ghost" data-pmembers="${a.id}">People</button> <button class="small ghost" data-invto="${a.id}">Invite admin</button> <button class="small ghost${a.status === 'active' ? ' danger' : ''}" data-susp="${a.id}" data-to="${a.status === 'active' ? 'suspended' : 'active'}">${a.status === 'active' ? 'Suspend' : 'Restore'}</button></td></tr>`).join('')}</table></div>
    <div id="pMem"></div>`;
}

// ── events ──────────────────────────────────────────────────────────────
document.addEventListener('click', async (e) => {
  const t = e.target, d = t.dataset;
  if (t.id === 'bSend') { const em = $('#email').value.trim(); if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) return toast('Type your work email.', true); try { await C.signIn(em); toast('Check your email for the sign-in link. Open it in this browser.', false, 9000); $('#bSend').disabled = true; } catch (er) { toast(er.message, true, 9000); } return; }
  if (t.id === 'bRetry') { load(); return; }
  if (t.id === 'bOut') { await C.signOut().catch(() => {}); location.reload(); return; }
  if (t.id === 'bProf') return run(() => C.update('profiles', { user_id: S.user.id }, { display_name: $('#pName').value.trim(), title: $('#pTitle').value.trim() }), 'Saved.');
  if (t.id === 'bJoin') return run(() => C.insert('memberships', { agency_id: $('#joinAg').value, user_id: S.user.id }), 'Asked. An admin of that agency will approve you.');
  if (d.approve) return run(() => C.update('memberships', { agency_id: S.cur.agency_id, user_id: d.approve }, { status: 'active', approved_by: S.user.id }), 'Approved.');
  if (d.mremove) { if (!confirm('Remove this person from the agency? They lose access at once.')) return; return run(() => C.update('memberships', { agency_id: S.cur.agency_id, user_id: d.mremove }, { status: 'removed' }), 'Removed.'); }
  if (t.id === 'bInvite') { const em = $('#invEmail').value.trim().toLowerCase(); if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) return toast('Type the email to invite.', true); return run(() => C.insert('invites', { agency_id: S.cur.agency_id, email: em, role: $('#invRole').value, invited_by: S.user.id }), 'Invited. Tell them to sign in with that email.'); }
  if (d.uninvite) return run(() => C.remove('invites', { id: d.uninvite }), 'Invite canceled.');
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
  if (t.id === 'bNewAg') {
    const name = $('#nName').value.trim(), admin = $('#nAdmin').value.trim().toLowerCase();
    if (name.length < 2) return toast('Name the agency.', true);
    if (admin && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(admin)) return toast('Check the admin email.', true);
    return run(async () => { const a = await C.insert('agencies', { name, kind: $('#nKind').value, county: $('#nCounty').value.trim(), created_by: S.user.id }); if (admin) await C.insert('invites', { agency_id: a.id, email: admin, role: 'admin', invited_by: S.user.id }); }, admin ? 'Agency added; its admin is invited.' : 'Agency added.');
  }
  if (d.invto) { const em = (prompt('Email of the admin to invite:') || '').trim().toLowerCase(); if (!em) return; return run(() => C.insert('invites', { agency_id: d.invto, email: em, role: 'admin', invited_by: S.user.id }), 'Invited.'); }
  if (d.susp) { if (d.to === 'suspended' && !confirm('Suspend this agency? Its people lose access to the inventory until restored.')) return; return run(() => C.update('agencies', { id: d.susp }, { status: d.to }), 'Saved.'); }
  if (d.pmembers) { try { const M = await C.rpc('agency_members', { agency: d.pmembers }); $('#pMem').innerHTML = `<h3 style="font-size:13px;margin:12px 0 4px">${esc(agName(d.pmembers))}</h3><table class="cltab"><tr><th>Email</th><th>Name</th><th>Role</th><th>Status</th></tr>${M.map(m => `<tr><td>${esc(m.email)}</td><td>${esc(m.display_name || '')}</td><td>${esc(m.role)}</td><td>${esc(m.status)}</td></tr>`).join('') || '<tr><td colspan="4" class="meta">No one yet.</td></tr>'}</table>`; } catch (er) { toast(er.message, true); } }
});
document.addEventListener('change', (e) => {
  if (e.target.id === 'curAg') { C.setAgency(e.target.value); load(); return; }
  const r = e.target.dataset.role; if (r) run(() => C.update('memberships', { agency_id: S.cur.agency_id, user_id: r }, { role: e.target.value }), 'Role changed.');
});
document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.id === 'email') $('#bSend')?.click(); });

try { C.onAuth((ev) => { if (ev === 'SIGNED_IN' || ev === 'SIGNED_OUT') load(); }); } catch (e) { $('#signin').innerHTML = `<p class="cloff">${esc(e.message)}</p>`; }
load();
