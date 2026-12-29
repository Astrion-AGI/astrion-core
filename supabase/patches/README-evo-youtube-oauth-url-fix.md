# YouTube OAuth Edge Function URL-shadowing fix

## Incident

The deployed `evo-youtube-oauth` Edge Function returned HTTP 500 for `GET /health`. The function log identified:

```
TypeError: URL is not a constructor
```

The module declared `const URL = Deno.env.get("SUPABASE_URL")!`, shadowing the JavaScript/Deno global `URL` constructor. The handler later executes `new URL(req.url)`, which therefore attempts to construct a URL using the Supabase project URL string.

## Minimal correction

Rename the environment-variable constant to `SUPABASE_URL` and update the two Supabase client initializations to use that identifier. Keep calls to `new URL(...)` unchanged so they resolve to the built-in constructor.

The exact minimal diff is in `evo-youtube-oauth-url-shadowing-fix.patch`.

## Verification required before deployment

1. Run the Edge Function typecheck/lint and tests.
2. Deploy to a non-production/staging Supabase project first.
3. Request `GET /functions/v1/evo-youtube-oauth/health`; expect HTTP 200 and JSON with `status: "ok"`.
4. Confirm `configured: true` without returning any secret values.
5. Test authenticated `/start`, callback state replay rejection, token encryption/decryption, and owner-only `/status` / `/channel` / `/disconnect`.
6. Confirm the new Google client secret is accepted before any production secret retirement.

## Safety

This is a source-level correction only. It does not deploy the Edge Function, alter Supabase secrets, connect a Google account, or revoke any credential.
