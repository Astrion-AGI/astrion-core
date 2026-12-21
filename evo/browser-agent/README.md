# ASTRION E.V.O. — Browser Agent

**Status: experimental, supervised; not production-ready or fully autonomous.** E.V.O. has three browser execution modes:

1. **Local desktop browser:** persistent Playwright Chromium; manually signed-in sessions remain on the computer. Bounded click/fill/select actions require one-use approval.
2. **Remote Browserless session:** verified live Playwright/CDP connection to Browserless Cloud. Browser profile state is held by the provider for its supported persistence window; it is not stored locally and it is not a continuously running browser.
3. **Remote Codespaces browser:** on-demand headless Chromium in a private GitHub Codespace. It supports supervised actions from an Android browser and stores its profile inside that Codespace.
4. **Remote phone-first worker:** short-lived, read-only Chromium on GitHub-hosted runners. It can inspect public HTTPS pages from Android but does not retain sessions or perform actions.

The Browserless live smoke test has passed: E.V.O. created a remote session, connected over CDP, loaded a public page, and closed the test browser. Automated policy and provider tests are run separately. This verifies provider connectivity, not full production security or autonomous task completion.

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

The Browserless Session API adapter creates a remote session, saves the provider's session handles in a private local state file (mode 0600), reconnects with Playwright, and reuses cookies/localStorage/cache across browser-process restarts. Browserless documents up to one day of persisted session data on its Free plan, while the Free plan's maximum active browser session is two minutes. This supports short, repeatable tasks with preserved login state; it is not a continuously running browser or a live-page-preserving disconnect. See the [Browserless session API](https://docs.browserless.io/baas/session-management/persisting-state) and [plan limits](https://www.browserless.io/pricing).

Configure `ASTRION_BROWSERLESS_TOKEN` as a secret environment variable to enable the provider. Do not use a static `ASTRION_BROWSER_WS_ENDPOINT`. Remote sessions do not use E.V.O.'s local DNS-pinning proxy. Instead, the code validates destination URLs and performs DNS checks before navigation/request continuation, while Browserless Cloud documents a managed URL policy and browser egress rejects for private, loopback, link-local and metadata destinations. Browserless notes that its managed egress rules have exceptions for DNS and local TCP ports; treat this as defense-in-depth, not a guarantee against every network attack. See the [Browserless Cloud security policy changelog](https://docs.browserless.io/enterprise/changelog).

Do not use real credentials or sensitive accounts until the first live session has passed explicit tests for private IPs, metadata addresses, DNS rebinding, and session reconnect. No provider token is committed to Git.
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

## Current activation boundary

The Browserless credential used by GitHub Actions is a **repository Actions secret**. GitHub does not automatically expose Actions secrets to a Codespace. To run the interactive E.V.O. server inside a Codespace with Browserless enabled, add the same credential separately as a **Codespaces secret** named `ASTRION_BROWSERLESS_TOKEN` (and make it available to this repository), then restart/rebuild that Codespace. Keep the forwarded port private.

No OpenAI/LLM task planner is connected in this version. The dashboard is a supervised browser-control interface: navigation, inspection, and individually approved bounded actions. The Browserless live smoke test proves remote browser connectivity only; it does not prove a full Android-to-Codespaces session or autonomous task execution.
