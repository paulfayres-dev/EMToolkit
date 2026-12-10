# accept-invite

Makes the account for someone who opens an EM Toolkit invite link and is new
to the toolkit. Called by `accept.html` with `{ token, password, name }`.

The toolkit sends no email. An inviter downloads an email file (.eml) or
copies the link and sends it from their own email program. Sign-ups stay off
in Supabase Auth, so this function (service role) makes the account, for the
invited email only, and joins it to the agency in one database statement
(`accept_invite_for`). If the email already has an account, it refuses
(409 `account_exists`) and never sets a password; the page asks the person to
sign in, then accepts with the `accept_invite(token)` RPC.

Rate limits (in `private.claim_attempts`, via `claim_check`): 5 tries per
link, ever; 20 an hour per network address (stored only as a salted hash).

## Environment

Set automatically by Supabase for every function:

- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`

Optional (set with `supabase secrets set NAME=value`):

- `IP_HASH_SALT`: a long random string used to hash network addresses. If not
  set, the last 16 characters of the service role key are used.
- `ALLOWED_ORIGINS`: comma-separated origins allowed to call it, for example
  `https://emtoolkit.example.org,https://ocpbrjypciqerbdlchue.supabase.co`.
  If not set, any origin may call it (it needs no sign-in, and the token is
  the proof, so this only limits which sites can show the form).

## Deploy

Needs migration `0009_accounts.sql` applied first.

```
supabase functions deploy accept-invite --project-ref ocpbrjypciqerbdlchue --no-verify-jwt
```

`--no-verify-jwt` is required: the caller is not signed in yet (and the
project's new publishable keys are not JWTs). The function does its own checks.

## Try it

```
curl -s -X POST https://ocpbrjypciqerbdlchue.supabase.co/functions/v1/accept-invite \
  -H 'content-type: application/json' -H 'apikey: <publishable key>' \
  -d '{"token":"<token from an invite link>","password":"<12+ characters>","name":"Test Person"}'
```
