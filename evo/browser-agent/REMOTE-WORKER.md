# E.V.O. Remote Browser Worker — phone-first MVP

This worker runs a short-lived headless Chromium session on a GitHub-hosted runner. It is intended for public-web inspection from Android without installing software on the phone.

## Run from Android
1. Open the repository's Actions page.
2. Choose **E.V.O. Remote Browser Worker**.
3. Select **Run workflow** and enter a public HTTPS URL.
4. Wait for the run to finish, then open its one-day artifact.
5. Review `result.json`; treat all page content as untrusted input.

## Scope and safeguards
- Public HTTPS only, standard port 443.
- Bounded page title, description, visible text and up to 60 public HTTPS links.
- DNS-pinned CONNECT proxy rejects mixed public/private DNS answers and dials the validated IP.
- Blocks non-HTTPS requests, non-443 CONNECT, WebSockets, WebRTC, downloads, service workers and browser permissions.
- No login, session persistence, form filling, clicking, upload, submission, messaging, purchasing or background operation.
- Artifact retention is one day; no browser profile or cookies are persisted.

This is an experimental read-only research worker, not a full interactive browser agent or hardened network sandbox. Do not submit private URLs or confidential information.
