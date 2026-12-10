// Two-step sign-in (TOTP authenticator apps) through Supabase Auth's MFA API.
// Used by the sign-in gate (asks for the code when an account has it), the
// Account page (turn it on or off) and the developer console (required there).
import { esc } from './store.js';
import { db } from './cloud.js';

const fail = (error) => { if (error) throw new Error(error.message || String(error)); };

/** { currentLevel, nextLevel }: aal1 or aal2. nextLevel aal2 with currentLevel aal1 means a code is due. */
export async function level() { const { data, error } = await db().auth.mfa.getAuthenticatorAssuranceLevel(); fail(error); return data; }
/** Verified authenticator factors, and any left half-enrolled. */
export async function factors() {
  const { data, error } = await db().auth.mfa.listFactors(); fail(error);
  const all = data?.all || [];
  return { verified: all.filter(f => f.factor_type === 'totp' && f.status === 'verified'), unverified: all.filter(f => f.status !== 'verified') };
}
/** Start enrolling: returns { id, qr (an SVG data URL from Supabase), secret }. Clears half-finished tries first. */
export async function enroll() {
  const { unverified } = await factors();
  for (const f of unverified) await db().auth.mfa.unenroll({ factorId: f.id }).catch(() => {});
  const { data, error } = await db().auth.mfa.enroll({ factorType: 'totp', friendlyName: `EM Toolkit ${new Date().toISOString().slice(0, 16)}` }); fail(error);
  return { id: data.id, qr: data.totp.qr_code, secret: data.totp.secret };
}
/** Check a 6-digit code. On success the session becomes aal2. */
export async function verify(factorId, code) {
  const c = String(code || '').replace(/\D/g, '');
  if (c.length !== 6) throw new Error('Type the 6-digit code from your authenticator app.');
  const { error } = await db().auth.mfa.challengeAndVerify({ factorId, code: c });
  if (error) throw new Error(/invalid|expired/i.test(error.message || '') ? 'That code did not match. Codes change every 30 seconds: try the current one.' : error.message);
}
export async function unenroll(factorId) { const { error } = await db().auth.mfa.unenroll({ factorId }); fail(error); }

/** The code form: one field and a button. `id` prefixes element ids. */
export function codeFormHTML(id, { title = 'Enter your authenticator code', note = 'Open your authenticator app and type the 6-digit code it shows for EM Toolkit.' } = {}) {
  return `<div class="mfabox"><h3>${esc(title)}</h3><p class="hint">${esc(note)}</p>
    <div class="mfarow"><input id="${id}Code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="123456" aria-label="6-digit code"><button class="primary" id="${id}Go">Verify</button></div>
    <p class="mfaerr" id="${id}Err" role="alert"></p></div>`;
}
/** The enrollment panel: the QR code, the secret to type instead, and the code form. */
export function enrollHTML(id, e) {
  return `<div class="mfabox"><h3>Set up your authenticator app</h3>
    <ol class="mfasteps"><li>Open an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password, Authy or similar).</li>
    <li>Scan this code, or type the key below.</li><li>Type the 6-digit code the app shows.</li></ol>
    <div class="mfaqr"><img src="${esc(e.qr)}" alt="QR code for your authenticator app" width="180" height="180"></div>
    <p class="mfasecret">Key: <code>${esc(e.secret)}</code></p>
    <div class="mfarow"><input id="${id}Code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="123456" aria-label="6-digit code"><button class="primary" id="${id}Go" data-factor="${esc(e.id)}">Turn on</button></div>
    <p class="mfaerr" id="${id}Err" role="alert"></p></div>`;
}
