// Accounts: link tokens, email masking, password rules, role merge, invite state text, the sign-in gate's decisions, view as.
const L = await import('../js/accountlib.js');
let fail = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail++; };

// tokens
const toks = Array.from({ length: 200 }, () => L.newToken());
ok(toks.every(t => /^[A-Za-z0-9_-]{43}$/.test(t)), 'token: 43 url-safe characters (32 bytes)');
ok(new Set(toks).size === toks.length, 'token: 200 made, no repeats');
const chars = new Set(toks.join(''));
ok(chars.size >= 60, `token: uses the whole alphabet (${chars.size} of 64 seen)`);
const bits = toks.slice(0, 50).map(t => [...t].map(c => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'.indexOf(c).toString(2).padStart(6, '0')).join('').slice(0, 256)).join('');
const ones = [...bits].filter(b => b === '1').length / bits.length;
ok(ones > 0.47 && ones < 0.53, `token: about half the bits are ones (${ones.toFixed(3)})`);
ok(L.b64url(new Uint8Array([0xfb, 0xff, 0xbf])) === '-_-_', 'base64url: + and / become - and _');
ok(L.b64url(new Uint8Array([0x66, 0x6f])) === 'Zm8', 'base64url: no padding');
ok(L.newToken(32, (n) => new Uint8Array(n)) === 'A'.repeat(43), 'token: length from 32 bytes, with a fixed source');

// masking (same as private.mask_email)
ok(L.maskEmail('pat@dallascounty.org') === 'p***@d***.org', 'mask: p***@d***.org');
ok(L.maskEmail('T9-A-Admin@test.invalid') === 'T***@t***.invalid', 'mask: keeps the first letters and the last label');
ok(L.maskEmail('a@localhost') === 'a***@l***', 'mask: domain with no dot');
ok(L.maskEmail('nobody') === '***' && L.maskEmail('') === '***' && L.maskEmail('@x.com') === '***', 'mask: not an email');

// passwords
const ctx = { email: 'jordan.smith@crandallfd.org', agency: 'Crandall Fire Department', name: 'Jordan Smith' };
ok(L.passwordProblems('short', ctx).some(p => /12 characters/.test(p)), 'password: under 12 refused');
ok(L.passwordProblems('aaaaaaaaaaaaaaa', ctx).some(p => /repeat/.test(p)), 'password: one repeated character refused');
ok(L.passwordProblems('Password1234!', ctx).some(p => /common/.test(p)), 'password: common password refused');
ok(L.passwordProblems('jordan.smith-2026', ctx).some(p => /email/.test(p)), 'password: email name refused');
ok(L.passwordProblems('Crandall-Engine-21', ctx).some(p => /agency/.test(p)), 'password: agency name refused');
ok(L.passwordProblems('crandallfd!!2026x', ctx).some(p => /email|agency/.test(p)), 'password: email domain refused');
ok(L.passwordProblems('x'.repeat(40) + 'é'.repeat(20), {}).some(p => /72/.test(p)), 'password: over 72 bytes refused');
ok(L.passwordProblems('tangerine-Bicycle-49-harbor', ctx).length === 0, 'password: a good one passes');
ok(L.passwordStrength('short').score === 0 && L.passwordStrength('abcdefghijkl').score >= 1, 'strength: too short, then weak');
ok(L.passwordStrength('tangerine-Bicycle-49-harbor').score === 4, 'strength: long mixed passphrase is strong');
ok(L.passwordStrength('abababababab').score === 1, 'strength: few distinct characters stays weak');

// role merge: an invite never lowers
ok(L.mergeRole('admin', 'active', 'viewer') === 'admin', 'merge: active admin keeps admin on a viewer invite');
ok(L.mergeRole('viewer', 'active', 'editor') === 'editor', 'merge: viewer goes up to editor');
ok(L.mergeRole('viewer', 'active', 'partner') === 'viewer', 'merge: partner invite does not lower a viewer');
ok(L.mergeRole('admin', 'removed', 'viewer') === 'viewer', 'merge: a removed admin comes back as invited, not admin');
ok(L.mergeRole(undefined, undefined, 'editor') === 'editor', 'merge: no membership takes the invited role');

// invite state text
for (const s of ['used', 'expired', 'revoked', 'unknown']) ok(!L.inviteStateText(s).ok && /admin/.test(L.inviteStateText(s).body), `state text: ${s} says to ask the agency admin`);
ok(L.inviteStateText('valid').ok, 'state text: valid');
ok(!L.inviteStateText('whatever').ok, 'state text: anything else is not valid');
ok(L.inviteRowState({ accepted_at: 'x' }) === 'used' && L.inviteRowState({ revoked_at: 'x' }) === 'revoked'
  && L.inviteRowState({ expires_at: '2000-01-01T00:00:00Z' }) === 'expired' && L.inviteRowState({ expires_at: '2999-01-01T00:00:00Z' }) === 'open', 'invite row state');
ok(L.expiresText('2026-12-17T12:00:00Z', Date.parse('2026-12-10T12:00:00Z')) === 'expires in 7 days', 'expires text: days');
ok(L.expiresText('2026-12-10T15:00:00Z', Date.parse('2026-12-10T12:00:00Z')) === 'expires in 3 hours', 'expires text: hours');

// links
ok(L.inviteLink('https://emt.example.org/tk/agencies.html?x=1#y', 'ab-_c') === 'https://emt.example.org/tk/accept.html?t=ab-_c', 'link: next to the page it was made on');
ok(L.siteBase('https://emt.example.org/') === 'https://emt.example.org/', 'link: site root');
ok(L.emailOk('a@b.co') && !L.emailOk('a@b') && !L.emailOk('a b@c.d'), 'email check');

// the gate
const m = (status, agency_status, role = 'editor') => ({ agency_id: 'a', status, agency_status, role });
ok(L.gateDecision({ require: false }) === 'open' && L.gateDecision({ require: false, local: true }) === 'local', 'gate: login not required: open; ?local=1 stays local');
ok(L.gateDecision({ require: true, local: true }) === 'signin', 'gate: ?local=1 is ignored when login is required');
ok(L.gateDecision({ require: true, session: {}, aal: { currentLevel: 'aal1', nextLevel: 'aal2' } }) === 'mfa', 'gate: enrolled MFA asks for the code');
ok(L.gateDecision({ require: true, session: {}, access: { memberships: [m('active', 'active')] } }) === 'open', 'gate: active member in an active agency');
ok(L.gateDecision({ require: true, session: {}, access: { memberships: [] } }) === 'notlinked', 'gate: no membership: not linked');
{ const act = { memberships: [m('active', 'active')] }, good = { display_name: 'Pat Sample', title: 'Fire Marshal' };
  ok(L.gateDecision({ require: true, session: {}, access: act, profile: {} }) === 'profile', 'gate: profile not set up: set it up first');
  ok(L.gateDecision({ require: true, session: {}, access: act, profile: { display_name: 'Pat Sample', title: '' } }) === 'profile', 'gate: a name without a title is not set up');
  ok(L.gateDecision({ require: true, session: {}, access: act, profile: good }) === 'open', 'gate: profile set up: open');
  ok(L.gateDecision({ require: true, session: {}, access: act }) === 'open', 'gate: profile could not be read: does not block');
  ok(L.gateDecision({ require: true, session: {}, access: act, profile: {}, allowUnlinked: true }) === 'open', 'gate: the Account page stays open to fix the profile');
  ok(L.gateDecision({ require: true, session: {}, access: { developer: true }, profile: {} }) === 'profile', 'gate: the developer sets up a profile too');
  ok(L.gateDecision({ require: true, session: {}, access: { memberships: [] }, profile: {} }) === 'notlinked', 'gate: not linked comes before the profile');
  ok(L.gateDecision({ require: false, session: {}, access: act, profile: {} }) === 'open', 'gate: login not required: the profile does not block');
  ok(L.profileProblems({ display_name: 'P', title: 'x' }).length === 2 && L.profileComplete(good), 'profile: 2 characters or more for name and title'); }
ok(L.gateDecision({ require: true, session: {}, access: { memberships: [m('active', 'suspended')] } }) === 'suspended', 'gate: suspended agency');
ok(L.gateDecision({ require: true, session: {}, access: { memberships: [m('pending', 'active')] } }) === 'pending', 'gate: asked to join, waiting');
ok(L.gateDecision({ require: true, session: {}, access: { memberships: [m('removed', 'active')] } }) === 'notlinked', 'gate: removed: not linked');
ok(L.gateDecision({ require: true, session: {}, access: { developer: true, memberships: [] } }) === 'open', 'gate: developer with no agency');
ok(L.gateDecision({ require: true, session: {}, access: null, offline: true }) === 'offline', 'gate: cannot reach the server: offline (page opens with a note)');
ok(L.gateDecision({ require: true, session: {}, access: null, offline: false }) === 'error', 'gate: server error: shown, page stays hidden');
ok(L.gateDecision({ require: true, session: {}, access: { memberships: [] }, allowUnlinked: true }) === 'open', 'gate: the Account page works for any account');

// view as
const va = { agency_id: 'x', agency_name: 'Alpha FD', role: 'viewer' };
ok(L.viewAsMembership({ developer: false }, va) === null, 'view as: never for a non-developer');
ok(L.viewAsMembership(null, va) === null, 'view as: never without a server answer');
ok(L.viewAsMembership({ developer: true }, { ...va, role: 'owner' }) === null, 'view as: only known roles');
const vm = L.viewAsMembership({ developer: true }, va);
ok(vm.role === 'viewer' && vm.viewAs && vm.agency.name === 'Alpha FD', 'view as: a developer gets the chosen role');

// the invite email (the inviter sends it from their own email program)
const em = L.inviteEmail({ agency: 'Crandall Fire Department', role: 'editor', link: 'https://emt.example.org/accept.html?t=abc', expiresAt: '2026-12-17T18:00:00Z',
  inviter: 'Alex Admin', inviterEmail: 'alex@crandallfd.org', name: 'Jordan <b>Smith</b>', utc: true });
ok(em.subject === "You're invited to Crandall Fire Department on EM Toolkit", 'email: subject');
ok(/Alex Admin \(alex@crandallfd.org\) invited you to join Crandall Fire Department on EM Toolkit as Agency User/.test(em.text), 'email: who, agency, role');
ok(em.text.includes('https://emt.example.org/accept.html?t=abc') && /December 17, 2026/.test(em.text) && /If you did not expect this, ignore it\./.test(em.text), 'email: link, expiry date, ignore line');
ok(em.html.includes('Jordan &lt;b&gt;Smith&lt;/b&gt;') && !em.html.includes('<b>Smith'), 'email: names are escaped in the HTML');
ok(!/\u2014/.test(em.text + em.html + em.subject), 'email: no em dashes');
ok(L.emlName('Crandall Fire Department', 'jordan.smith@x.org') === 'invite-crandall-fire-department-jordan-smith.eml', 'email: file name');
const B = await import('../js/brieflib.js');
const eml = B.buildEml({ to: ['jordan@crandallfd.org'], subject: em.subject, text: em.text, html: em.html, id: 'inv1' });
ok(/^To: jordan@crandallfd.org\r$/m.test(eml) && /^X-Unsent: 1\r$/m.test(eml) && /multipart\/alternative/.test(eml) && /text\/plain; charset=UTF-8/.test(eml) && /text\/html; charset=UTF-8/.test(eml), 'eml: To, X-Unsent, plain and HTML parts');
ok(/^Subject: =\?UTF-8\?B\?|^Subject: You're invited/m.test(eml), 'eml: subject header');

if (fail) { console.log(`\n${fail} FAILED`); process.exit(1); }
console.log('\nall passed');
