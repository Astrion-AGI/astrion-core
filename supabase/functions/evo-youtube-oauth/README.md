# ASTRION YouTube OAuth token encryption — operator runbook

## State and safety

The deployed `evo-youtube-oauth` function was inspected at version 7. Its legacy AES-GCM key is deterministically derived from the Google OAuth client secret. This couples token confidentiality and recoverability to a credential whose primary purpose is OAuth client authentication.

The repository now carries a versioned encryption implementation, but it is **not deployed**. Do not rotate, delete or replace the existing Google client secret until the migration has been explicitly scheduled and verified. No access token, refresh token, OAuth client secret or encryption key belongs in Git, issue comments, browser code, logs or chat.

## Required Edge Function secrets

Configure these in the Supabase Edge Function secret manager before deploying the new function version:

- `ASTRION_YOUTUBE_TOKEN_ENCRYPTION_KEYS` — JSON object mapping key IDs to independent high-entropy secrets. Each secret must contain at least 32 characters. Example shape only: `{"2026-12":"<independent-secret-1>","2027-01":"<independent-secret-2>"}`.
- `ASTRION_YOUTUBE_TOKEN_ENCRYPTION_KEY_ID` — key ID used for all new writes, e.g. `2026-12`.
- Preserve the existing `ASTRION_YOUTUBE_OAUTH_CLIENT_ID`, `ASTRION_YOUTUBE_OAUTH_CLIENT_SECRET` and `ASTRION_YOUTUBE_OAUTH_REDIRECT_URI` until legacy rows have been re-encrypted and the OAuth integration has been verified.

Generate the independent keys outside the repository using a cryptographically secure random generator. Store an offline recovery copy under founder control, separate from GitHub, Supabase database backups and the Supabase project itself. The JSON secret is a keyring: retain old key IDs while any row may still use them.

## Format and migration behavior

- New records use `v2.<key-id>.<base64>` AES-256-GCM ciphertext.
- Authenticated additional data binds the ciphertext to the format, key ID and owning Supabase user ID. Moving a ciphertext between user rows therefore fails authentication.
- Decryption supports the legacy unversioned v1 format using the existing OAuth client secret.
- When a legacy row or a row encrypted with a non-active v2 key is read, the function attempts a compare-and-set update to re-encrypt it using the active independent key. Concurrent reads cannot overwrite a newer ciphertext.
- Unknown key IDs, malformed records, authentication failures and missing active keys fail closed.
- `configured()` reports OAuth unavailable until the independent active key is present. Existing rows remain encrypted; the new code never writes new tokens using the legacy derivation.

## Controlled rotation sequence

1. Confirm an independent backup of the encrypted token table and an offline recovery copy of every key in the keyring. Do not export plaintext tokens.
2. Add a new random key under a new ID while retaining the old key(s); set the new active ID.
3. Deploy the reviewed function version only after a separate deployment approval.
4. Verify health/configuration, owner-only status, channel refresh, reconnect and disconnect behavior. Do not connect a new Google account as a test without explicit account-owner approval.
5. Allow normal owner-authorized reads to re-encrypt rows. Verify the count of ciphertext prefixes by key ID using metadata-only SQL; never select or print ciphertext values.
6. Keep the old keys until all relevant rows are confirmed migrated and a restore drill proves the new keyring decrypts the recovered encrypted rows. Remove a key only under a separately reviewed rotation change.
7. Retain the previous function source and keyring version for rollback. Rollback must not remove keys needed by records already written under the new format.

## Verification

The Node tests cover v2 round-trip, rotation across key IDs, legacy compatibility, owner binding, tamper detection, wrong keys, unknown key IDs and invalid key material. They are source-level tests only; deployment, secret configuration, production re-encryption and restore have not been performed.

The OAuth scope remains `youtube.readonly`. This integration provides authorized channel metadata; it does not grant video-stream access and does not prove VIE watched a video.