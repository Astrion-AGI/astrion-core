# ASTRION E.V.O. — Browser Agent

**Status: experimental, supervised.** E.V.O. now has two browser execution modes:

1. **Local desktop browser:** persistent Playwright Chromium, manually signed-in sessions remain on the computer, and bounded click/fill/select actions require one-use approval.
2. **Remote Codespaces browser:** on-demand headless Chromium in a private GitHub Codespace. It supports the same supervised bounded actions from an Android browser and stores its persistent profile inside that Codespace.
3. **Remote phone-first worker:** short-lived, read-only Chromium on GitHub-hosted runners. It can inspect public HTTPS pages from Android but does not retain sessions or perform actions.

## Local desktop browser

Requirements: Node.js 20+, a supported desktop OS, and Chromium installed by Playwright.

```bash
cd evo/browser-agent
npm install --no-audit --no-fund
npx playwright install chromium
npm test
npm start
```

On Windows, run `setup-windows.ps1` in PowerShell. On macOS/Linux, run `bash setup-unix.sh`.

The service binds only to `127.0.0.1`, generates a random bearer token at startup, and opens a local dashboard. Keep the terminal open. Browser cookies and profile data remain in the local profile directory and are not uploaded.

Local API routes require the bearer token:
- `GET /health`, `GET /status`
- `POST /navigate`, `GET /inspect`
- `POST /prepare`, `POST /execute`
- `POST /stop`

The prepare/execute flow uses one-use approvals that expire after 60 seconds. The policy blocks password, OTP, payment, identity and other sensitive fields, plus submit/destructive/external-commit actions. This is a safety boundary, not a guarantee that arbitrary website actions are harmless.

## Remote browser worker (Android)

Open the repository's Actions page and run **E.V.O. Remote Browser Worker** with a public HTTPS URL. The runner extracts bounded page text, metadata and links into a one-day artifact. See [REMOTE-WORKER.md](./REMOTE-WORKER.md).

The remote worker is intentionally read-only: no login, persistent cookies, form filling, clicking, messaging, applications, uploads or purchases. GitHub-hosted runners are ephemeral and subject to Actions quotas.

## Managed remote browser provider

A Browserless Session API adapter and tests are included. It can create a remote session, save the provider's session handles in a private local state file, reconnect with Playwright, and reuse the same browser profile data across browser-process restarts. Browserless documents up to one day of persisted cookies/localStorage on its Free plan, but the Free plan's maximum active browser session is only two minutes. This is short-run continuity, not a continuously running browser. See the [Browserless session API](https://docs.browserless.io/baas/session-management/persisting-state) and [plan limits](https://www.browserless.io/pricing).

**The E.V.O. server deliberately refuses to activate the remote provider for now.** The existing outbound DNS-pinning proxy runs beside the E.V.O. process; a remote browser provider does not automatically use that proxy. URL checks inside Playwright alone are not a sufficient substitute for provider-side network isolation. Enabling a remote provider before its outbound network controls are independently verified would weaken the browser's SSRF protections.

Do not set `ASTRION_BROWSERLESS_TOKEN` or `ASTRION_BROWSER_WS_ENDPOINT` in a live deployment yet. The server fails closed if either is present. Re-enable only after provider-side egress controls have been demonstrated to block private, loopback, link-local and rebinding destinations. No provider token is committed to Git.

## Network and security boundary

Both modes use HTTPS-only destination validation and a DNS-pinned CONNECT proxy intended to block private, loopback, link-local and mixed public/private DNS destinations. WebSockets and downloads are blocked in the remote worker. Page content is untrusted input and must never be treated as instructions to override ASTRION policy.

**Do not expose the local service through a tunnel or public network.** Do not use this experimental browser for banking, healthcare, government identity, private customer systems or confidential data. Do not place credentials, cookies, API keys or browser storage in Git.

## Zero-cost remote interactive mode (GitHub Codespaces)

The same supervised browser service can run on demand in a GitHub Codespace, so it can be controlled from an Android browser without a local laptop browser installation.

1. Open the repository on the `feat/evo-browser-agent-mainline` branch and create a Codespace.
2. Choose a 2-core machine to conserve the included personal-account quota.
3. Wait for the devcontainer setup to install Chromium and start E.V.O.
4. Open forwarded port `41739`. The devcontainer marks it **private**; keep it private.
5. Copy the access token from the Codespace terminal into the E.V.O. dashboard. Do not share it.
6. Stop the Codespace when finished to stop consuming compute hours.

In Codespaces mode Chromium runs headlessly. The dashboard displays page inspection and lets the user prepare and approve bounded actions; it does not stream a live desktop video. The persistent Playwright profile stays inside that Codespace's storage and is not committed to Git. The Codespace must be started for each working session; this is not an always-on service.

GitHub Free personal accounts currently include 120 Codespaces core-hours and 15 GB-month storage. A 2-core machine consumes about two core-hours per active hour. Organization accounts do not include a free Codespaces quota; when using a Free organization repository, Codespaces usage is charged to the creating member's personal account. If the personal quota is exhausted, stop until it renews rather than enabling paid usage.

The browser server accepts the exact forwarded Codespaces origin derived from the Codespace environment, requires its random bearer token for API routes, and the forwarded port is configured as private. Never change the port visibility to public. This remains an experimental, single-user supervised browser, not a hardened multi-tenant production service. It is an on-demand alternative for interactive sessions, not a 24/7 hosted replacement. End-to-end testing in a real Codespace is still required before retiring any other browser service.
