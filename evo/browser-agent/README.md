# ASTRION E.V.O. — Local Browser Agent

**Release:** 0.1.0 · **Status:** experimental local prototype · **Cost:** free/open-source runtime (uses local compute)

A self-hosted browser-control service designed to replace metered browser automation for carefully supervised website work. It uses a local Playwright-controlled Chromium profile. Cookies and sessions stay on the user's computer; the service does not upload browser storage to ASTRION or a third party.

## What it does now

- Launches a visible Chromium browser using a persistent local profile.
- Navigates to public HTTPS websites and reuses sign-ins made manually in that browser.
- Inspects visible page text, links, buttons and non-sensitive text fields.
- Supports a two-step prepare → explicit approve → execute flow for uniquely identified click, fill and select actions.
- Keeps a short-lived, one-use approval in memory; approvals expire after 60 seconds.
- Blocks submit controls, password/OTP/payment/identity fields, and actions with high-impact terms such as send, apply, purchase, delete, publish, pay and confirm.
- Binds the API to 127.0.0.1 only, requires a random bearer token on every control endpoint, restricts browser origins, and blocks non-HTTPS, local/private destinations and DNS answers resolving to private IPs.
- Provides a stop endpoint and clears pending approvals on stop.

## Deliberate limitations

This is not yet a remote cloud browser, multi-user service, autonomous AI agent, or production security boundary. It has no model/API key, no remote access, no cloud session sync, no background worker, no CAPTCHA bypass, and no guarantee every site is compatible. It deliberately cannot submit applications, send messages, post content, purchase, pay, delete, sign, book, or perform other externally committing actions. A human must operate the browser and approve every supported interaction.

A page can still contain malicious instructions. Treat page content as untrusted data. Never paste secrets or sensitive personal information into the agent. Do not use it for banking, payments, medical portals, government identity workflows, or confidential customer data.

## Install on a computer

Requires Node.js 20+ and a desktop operating system. Android/Termux is not supported by Playwright's browser binaries; run this on the Asus laptop or another supported computer.

1. Install Node.js 20 or newer.
2. Download/clone this repository and open the `evo/browser-agent` folder in PowerShell or Terminal.
3. On Windows run `powershell -ExecutionPolicy Bypass -File .\\setup-windows.ps1`. On macOS/Linux run `bash ./setup-unix.sh`. These scripts install dependencies, install Chromium, run policy tests, and start the service.
4. Keep the terminal open. Open `http://127.0.0.1:41739/ui` on the same computer and paste the one-time access token printed in the terminal.
5. The first navigation opens a visible Chromium window. Sign in to each work platform manually in that window. The browser profile persists under `~/.astrion/browser-profile` between runs.

Open the dashboard locally at `http://127.0.0.1:41739/ui`. The UI and API share the same loopback origin, avoiding cross-origin browser permissions. The hosted GitHub Pages copy is a static preview only; use the local UI to control the local browser.

## API

All control routes require `Authorization: Bearer <token>`.

- `GET /health` — unauthenticated health check.
- `GET /status` — browser state.
- `POST /navigate` — `{"url":"https://example.com"}`
- `GET /inspect` — bounded visible page snapshot.
- `POST /prepare` — `{"type":"click","target":"Open details"}`, or fill/select with `value`.
- `POST /execute` — `{"approvalId":"..." }` after the dashboard user explicitly approves the prepared action.
- `POST /stop` — close browser and clear approvals.

The API is intentionally loopback-only. Do not expose the port to a LAN, reverse proxy, tunnel, or public internet.

## Local verification

`npm test`

The policy tests do not launch a browser. A full browser smoke test requires installing Chromium on the target computer.

## Next engineering gates

1. Run unit tests and a local browser smoke test on a supported desktop.
2. Add a reviewed domain policy and safer element targeting from real target sites.
3. Add an explicit, separate human approval mechanism for any high-impact external action; never remove the default deny.
4. Add task templates for YPAI and other AI evaluation platforms only after the local browser is proven stable.
5. Review threat model, update cadence, dependency pinning and audit persistence before real account use.
