# ASTRION E.V.O. — Browser Agent

**Status:** experimental. This repository contains two execution modes:
- **Local desktop prototype:** persistent Playwright Chromium, described below.
- **Remote phone-first worker:** short-lived, read-only Chromium on GitHub-hosted runners. See [REMOTE-WORKER.md](./REMOTE-WORKER.md).

## Remote worker for Android users

You do not need a PC. Open the repository's GitHub Actions page from Android and run **E.V.O. Remote Browser Worker** with a public HTTPS URL. It inspects the page and saves a one-day JSON artifact. See [REMOTE-WORKER.md](./REMOTE-WORKER.md) for exact steps.

The remote browser uses a local CONNECT proxy that validates DNS answers and pins each HTTPS connection to the exact validated public IP. It allows standard HTTPS on port 443 only. This reduces DNS-rebinding risk; it does not make the hosted runner a hardened general-purpose network sandbox.

This is a first milestone, not a full TinyFish replacement: it is read-only, has no persistent login sessions, and is subject to GitHub Actions quotas. It does not submit forms, send messages, apply for jobs, or make purchases.

## Local desktop agent

A self-hosted browser-control service designed for carefully supervised website work. It uses a local Playwright-controlled Chromium profile. Cookies and sessions stay on the user's computer; the service does not upload browser storage to ASTRION or a third party.

### Local capabilities

- Launches visible Chromium with a persistent local profile.
- Navigates public HTTPS websites and reuses sign-ins made manually in that browser.
- Inspects visible page text, links, buttons and non-sensitive text fields.
- Supports prepare → explicit approve → execute for uniquely identified click, fill and select actions.
- Keeps short-lived, one-use approvals in memory; approvals expire after 60 seconds.
- Routes browser HTTPS connections through a local DNS-pinned CONNECT proxy. The proxy rejects mixed public/private DNS answers and dials the exact validated public IP, preventing Chromium from re-resolving a checked hostname.
- Blocks submit controls, password/OTP/payment/identity fields and high-impact actions.
- Binds to 127.0.0.1, requires a random bearer token, restricts origins and blocks local/private destinations.
- DNS-pinned proxying materially reduces DNS-rebinding risk; this remains an experimental desktop agent, not a hardened network sandbox.

### Local limitations

Requires Node.js 20+ and desktop Chromium. Android/Termux is not supported by Playwright's browser binaries. The local mode is not a cloud service and must not be exposed to the public internet.

## Local API

All local control routes require `Authorization: Bearer <token>`.
- `GET /health`
- `GET /status`
- `POST /navigate`
- `GET /inspect`
- `POST /prepare`
- `POST /execute`
- `POST /stop`

Run local policy tests with `npm test`.
