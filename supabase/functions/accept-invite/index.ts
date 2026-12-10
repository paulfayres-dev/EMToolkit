// accept-invite: makes the account for a person who opens an EM Toolkit
// invite link and is new to the toolkit. Deno, Supabase Edge Functions.
// See README.md here.
//
// Why a function: "Allow new users to sign up" is off in Supabase Auth, so a
// browser cannot make an account (auth.signUp is refused). The toolkit sends
// no email either: the inviter sends the link from their own email program.
// So the link itself is the proof that the person got the invite, and this
// function, with the service role key, makes the account for the invited
// email only.
//
// POST JSON { token, password, name } (no sign-in; the token is the proof)
//   200 { ok, email, agency_id }      the account exists and joined; the page signs in with email + password
//   400 { error }                     bad input (password under 12 characters, and so on)
//   409 { error, code: "account_exists" }  the email already has an account: the page asks them to
//                                     sign in and accepts with the normal accept_invite(token) RPC.
//                                     This function never sets a password on an existing account.
//   410 { error, code: <state> }      used, expired, revoked, inactive or unknown link
//   429 { error }                     too many tries: 5 per link, 20 an hour per network address
//
// Steps: count the try (claim_check), read the invite (invite_claim_info),
// make the user (auth.admin.createUser, email_confirm true), then mark the
// invite used and add the membership in one database statement
// (accept_invite_for). If that last step fails, the new user is deleted again.
import { createClient } from 'npm:@supabase/supabase-js@2.49.4';

const env = (k: string) => Deno.env.get(k) ?? '';
const SUPABASE_URL = env('SUPABASE_URL');
const SERVICE_KEY = env('SUPABASE_SERVICE_ROLE_KEY');
const IP_SALT = env('IP_HASH_SALT') || SERVICE_KEY.slice(-16);
const ALLOWED_ORIGINS = env('ALLOWED_ORIGINS').split(',').map((s) => s.trim()).filter(Boolean);

const cors = (req: Request) => {
  const o = req.headers.get('origin') ?? '';
  const allow = !ALLOWED_ORIGINS.length ? '*' : ALLOWED_ORIGINS.includes(o) ? o : ALLOWED_ORIGINS[0];
  return { 'access-control-allow-origin': allow, 'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info',
    'access-control-allow-methods': 'POST, OPTIONS', vary: 'origin' };
};
const json = (req: Request, status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(req), 'content-type': 'application/json' } });

async function sha256hex(s: string) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
const clientIp = (req: Request) =>
  req.headers.get('cf-connecting-ip') ?? (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() ?? '';
const STATE_TEXT: Record<string, string> = {
  used: 'This invite was already used. If it was you, sign in.',
  expired: 'This invite has expired. Ask your agency admin for a new link.',
  revoked: 'This invite was canceled. Ask your agency admin for a new link.',
  inactive: 'This agency is not active. Contact your agency admin.',
  unknown: 'This invite link is not valid. Ask your agency admin for a new link.',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(req) });
  if (req.method !== 'POST') return json(req, 405, { error: 'POST only' });
  if (!SUPABASE_URL || !SERVICE_KEY) return json(req, 500, { error: 'The function is missing its Supabase keys.' });
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json(req, 400, { error: 'Send JSON.' }); }
  const token = String(body.token ?? ''), password = String(body.password ?? ''), name = String(body.name ?? '').trim().slice(0, 120);

  // Cheap checks first, so a typo does not use up one of the link's 5 tries.
  if (token.length < 20 || token.length > 200) return json(req, 410, { error: STATE_TEXT.unknown, code: 'unknown' });
  if (password.length < 12) return json(req, 400, { error: 'Use at least 12 characters.' });
  if (new TextEncoder().encode(password).length > 72) return json(req, 400, { error: 'Use at most 72 characters.' });

  const sa = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  try {
    const ip = clientIp(req);
    const { error: rl } = await sa.rpc('claim_check', { token, ip_hash: ip ? await sha256hex(`${IP_SALT}:${ip}`) : '' });
    if (rl) return json(req, 429, { error: rl.message });

    const { data: ci, error: ie } = await sa.rpc('invite_claim_info', { token });
    if (ie) return json(req, 500, { error: 'Could not read the invite. Try again.' });
    if (ci.state !== 'valid') return json(req, 410, { error: STATE_TEXT[ci.state] ?? STATE_TEXT.unknown, code: ci.state });
    if (ci.account_exists) {
      return json(req, 409, { error: 'This email already has an account. Sign in to accept the invite.', code: 'account_exists' });
    }

    const { data: made, error: ce } = await sa.auth.admin.createUser({
      email: ci.email, password, email_confirm: true,   // the invite link, sent to this email, is the proof
      user_metadata: { name: name || ci.invited_name || '', display_name: name || ci.invited_name || '' },
    });
    if (ce || !made?.user) {
      if (/already|exists|registered/i.test(ce?.message ?? '')) return json(req, 409, { error: 'This email already has an account. Sign in to accept the invite.', code: 'account_exists' });
      return json(req, 400, { error: ce?.message ?? 'Could not make the account.' });
    }
    const { data: agency, error: ae } = await sa.rpc('accept_invite_for', { token, user_id: made.user.id });
    if (ae) {
      await sa.auth.admin.deleteUser(made.user.id).catch(() => {});
      return json(req, 410, { error: ae.message });
    }
    console.log(JSON.stringify({ event: 'invite_accepted_new_account', invite: ci.invite_id, agency }));
    return json(req, 200, { ok: true, email: ci.email, agency_id: agency });
  } catch (e) {
    console.log(JSON.stringify({ event: 'error', error: String((e as Error).message) }));
    return json(req, 500, { error: 'Something went wrong. Try again in a minute.' });
  }
});
