# ASTRION E.V.O. — Browser Agent

**Status: experimental, supervised.** GitHub Actions is the primary phone-friendly environment for E.V.O. development, automated testing, and short-lived public-web inspection. A local desktop or Codespace is optional.

## Recommended phone-first workflow

1. Open the repository's **Actions** page.
2. For automated validation, run **E.V.O. Browser Agent Tests**. It installs Chromium and runs syntax, policy, proxy, server and browser smoke tests.
3. For a read-only inspection of a public website, run **E.V.O. Remote Browser Worker** and provide a public HTTPS URL.
4. Download the one-day inspection artifact and review `result.json`.

These GitHub-hosted sessions are temporary. The read-only worker does not log in, retain cookies, fill forms, click controls, send messages, submit applications, purchase or perform external actions. It is useful for research and testing, not a persistent interactive browser.

## Browser execution modes

1. **GitHub Actions (primary):** automated tests and temporary, read-only public-web inspection. No phone-side installation or Codespace is required.
2. **Remote Codespaces browser (optional):** an on-demand, headless Playwright browser with supervised bounded actions. Its profile remains inside the Codespace. It is experimental and requires a live end-to-end test before operational use.
3. **Local desktop browser (optional):** persistent Playwright Chromium on a supported desktop OS.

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

Local API routes require authentication:
- `GET /health`, `GET /status`
- `POST /navigate`, `GET /inspect`
- `POST /prepare`, `POST /execute`
- `POST /stop`

The prepare/execute flow uses one-use approvals that expire after 60 seconds. The policy blocks password, OTP, payment, identity and other sensitive fields, plus submit/destructive/external-commit actions. This is a safety boundary, not a guarantee that arbitrary website actions are harmless.

## Remote browser worker (Android)

The worker runs a short-lived headless Chromium session on a GitHub-hosted runner. It extracts bounded page text, metadata and links from a public HTTPS page and saves a one-day artifact.

The worker blocks non-HTTPS requests, non-443 CONNECT, WebSockets, WebRTC, downloads, service workers and browser permissions. It does not log in, retain sessions or perform actions. GitHub-hosted runners are ephemeral and subject to Actions quotas.

## Optional Codespaces interactive mode

A Codespace can run the supervised browser service when persistent browser state or bounded interactions are needed. It is not required for normal development or automated testing.

- Create it from the `feat/evo-browser-agent-mainline` branch.
- Keep forwarded port `41739` private.
- The dashboard uses a same-origin session cookie; do not copy or share access tokens.
- The profile persists only inside that Codespace's storage. Stop the Codespace when finished.
- This is a single-user experiment, not a 24/7 service or hardened multi-tenant deployment.

## Network and safety boundaries

The browser modes use HTTPS-only destination validation and DNS-pinned proxying intended to block private, loopback, link-local and mixed public/private DNS destinations. Page content is untrusted input and must never override ASTRION policy.

Do not expose the local service through a public tunnel. Do not use this experimental browser for banking, healthcare, government identity, private customer systems or confidential data. Do not put credentials, cookies, API keys or browser storage in Git.

**Current limitation:** GitHub Actions provides ephemeral CI and read-only inspection, not a persistent interactive browser session. A hosted persistent browser service remains a separate future engineering task.
