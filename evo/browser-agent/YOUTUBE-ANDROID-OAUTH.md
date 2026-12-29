# ASTRION E.V.O. — Phone-based YouTube connection

## What this adds

The E.V.O. dashboard can be opened in an Android browser and start Google's hosted OAuth consent flow. It requests exactly:

- `https://www.googleapis.com/auth/youtube.readonly`

After consent, E.V.O. can make an authenticated, read-only YouTube Data API request for the account's own channel profile. It does not request upload, edit, delete, live-chat, or account-management permissions.

## Google Cloud setup required

This repository does not contain a Google OAuth client, and no client secret is included in source control.

1. In a Google Cloud project, enable **YouTube Data API v3**.
2. Configure the OAuth consent screen. While the app is in Testing, add the Google account that will authorize it as a test user. Google may require verification before broad production use of sensitive scopes.
3. Create an OAuth client of type **Web application**.
4. Add the exact E.V.O. callback URL as an authorized redirect URI:
   `https://YOUR-EVO-HOST/integrations/youtube/oauth/callback`
5. Configure these server environment variables (use the host's secret manager; never commit or paste the secret into chat):
   - `ASTRION_YOUTUBE_OAUTH_CLIENT_ID`
   - `ASTRION_YOUTUBE_OAUTH_CLIENT_SECRET`
   - `ASTRION_YOUTUBE_OAUTH_REDIRECT_URI`

The redirect URI must match Google Cloud exactly and use HTTPS except for localhost development.

## Phone flow

1. Open the authenticated E.V.O. dashboard on Android.
2. Tap **Connect YouTube with Google**.
3. Review Google's consent screen and approve the read-only scope.
4. Return to E.V.O. and tap **Read my channel** to verify the connection.

## Security and current limitations

- Google credentials are entered only on Google's own page. E.V.O. never receives the Google password, cookies, or verification codes.
- OAuth state is random, expires after ten minutes, and is single-use.
- Access and refresh tokens are held in server process memory only. They are not written to disk or database and are lost on server restart. This means the user may need to reconnect after a restart.
- Disconnect clears the in-memory tokens and attempts to revoke the refresh/access token with Google.
- Only the authenticated E.V.O. dashboard can start OAuth or read channel data. The callback validates the one-time state.
- The current API integration verifies the channel profile only. It does not yet import playlists, subscriptions, watch history, or video content.
- This is a server-side web OAuth flow usable from a phone browser, not a packaged Android application.
