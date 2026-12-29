# ASTRION E.V.O. — Secure phone-based YouTube connection

## Architecture

The Android browser opens the authenticated E.V.O. dashboard and then `/youtube`. The flow uses two independent identity checks:

1. Supabase Auth sends a passwordless email code to an **existing** ASTRION Supabase account. Account creation is explicitly disabled (`create_user: false`).
2. After the Supabase JWT is verified, E.V.O. proxies requests to the existing `evo-youtube-oauth` Edge Function. The function validates the JWT with Supabase Auth and binds the OAuth state and encrypted token record to that authenticated Supabase user.
3. Google consent opens directly on Google's page. E.V.O. never handles the Google password or Google client secret.
4. The deployed Edge Function stores refresh tokens encrypted with AES-GCM in the existing owner-scoped Supabase table. The E.V.O. page keeps the Supabase access/refresh session in JavaScript memory only; it is not written to localStorage, cookies, files, or logs.

The E.V.O. proxy uses only the Supabase **publishable** key. It must never use or expose the Supabase service-role/backend key. All browser requests go to the same-origin E.V.O. server, which forwards them server-to-server to avoid dynamic Codespaces CORS origins.

## Existing Supabase Edge Function configuration

The existing function is `evo-youtube-oauth`. Its Google OAuth callback is:

`https://jrkcehrkgqxueveklpsw.supabase.co/functions/v1/evo-youtube-oauth/callback`

Register that exact URI in the Google Cloud OAuth Web client. Do not register an E.V.O. Codespaces URL as the callback.

The following secrets must exist in the Supabase Edge Function secret store:

- `ASTRION_YOUTUBE_OAUTH_CLIENT_ID`
- `ASTRION_YOUTUBE_OAUTH_CLIENT_SECRET`
- `ASTRION_YOUTUBE_OAUTH_REDIRECT_URI`

The client secret previously pasted into chat must be rotated before connecting any Google account. Update the Supabase Edge Function secret with the newly rotated value. The token encryption key is derived from this secret; rotate before the first real connection, not after tokens have been stored.

YouTube Data API v3 must be enabled in the same Google Cloud project, and the Google OAuth consent screen must include the account as a test user while the app remains in Testing.

## Supabase Auth email OTP

The bridge signs in only an existing Supabase user. It does not create a new Supabase account.

For the page to display a six-to-eight-digit code, configure the Supabase Auth **Magic Link** email template to include `{{ .Token }}`, for example:

`<p>Your ASTRION sign-in code is {{ .Token }}</p>`

The user enters that code on the E.V.O. YouTube page. The code is never used for Google sign-in.

## Phone flow

1. Open the E.V.O. dashboard and sign in to the E.V.O. session.
2. Open **YouTube account · secure Supabase bridge**.
3. Enter the email address on the existing ASTRION Supabase account and request a code.
4. Enter the code received by email.
5. Tap **Connect YouTube with Google** and approve the YouTube read-only permission on Google's own page.
6. Return to the E.V.O. YouTube page and tap **Refresh connection**, then **Read my channel**.

The Google callback page confirms completion. Return to the E.V.O. page and refresh the connection status.

## Security boundaries

- Only `https://www.googleapis.com/auth/youtube.readonly` is requested.
- No upload, edit, delete, live-chat, or account-management permission is requested.
- OAuth state is random, hashed in storage, expires after ten minutes, and is consumed once.
- Supabase Auth validates the user JWT. The Edge Function derives the owner from the verified JWT; no user ID is accepted from the browser.
- Refresh tokens are encrypted at rest in Supabase; the service-role key and Google client secret remain in Supabase Edge Function secrets.
- The E.V.O. proxy accepts only allowlisted auth and YouTube operations, rejects extra request fields, and never returns server-side credentials.
- Supabase session tokens stay in page memory only. Reloading the page requires signing in again.
- Disconnect removes the owner-scoped connection and requests Google token revocation.
- No Google account is connected by code deployment alone; the owner must complete Google's consent screen.

## Current limits

The integration reads the authenticated account's own channel profile. It does not yet import playlists, subscriptions, watch history, or video content. Public YouTube research remains separate and can operate without connecting a personal account.
