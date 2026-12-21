# ASTRION E.V.O. — Browser Agent

**Status: experimental, supervised.** E.V.O. now has two browser execution modes:

1. **Local desktop browser:** persistent Playwright Chromium, manually signed-in sessions remain on the computer, and bounded click/fill/select actions require one-use approval.
2. **Remote phone-first worker:** short-lived, read-only Chromium on GitHub-hosted runners. This mode can inspect public HTTPS pages from Android but does not retain sessions or perform actions.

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

## Network and security boundary

Both modes use HTTPS-only destination validation and a DNS-pinned CONNECT proxy intended to block private, loopback, link-local and mixed public/private DNS destinations. WebSockets and downloads are blocked in the remote worker. Page content is untrusted input and must never be treated as instructions to override ASTRION policy.

**Do not expose the local service through a tunnel or public network.** Do not use this experimental browser for banking, healthcare, government identity, private customer systems or confidential data. Do not place credentials, cookies, API keys or browser storage in Git.

## Important limitation

This is not yet a full hosted TinyFish replacement. The Android-triggered worker is one-shot and read-only; the interactive persistent browser currently runs locally on a desktop. A secure hosted interactive mode requires a separately reviewed remote execution service, encrypted session handling, durable approval/ audit storage and operational monitoring. Do not claim that capability until implemented and tested.
