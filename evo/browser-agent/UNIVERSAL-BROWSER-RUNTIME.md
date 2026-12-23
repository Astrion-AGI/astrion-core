# E.V.O. Universal Browser Runtime — staged implementation

## Objective

Give E.V.O. one supervised browser interface that can work across multiple websites, while preferring official APIs/MCP connectors where they are available. The browser is the compatibility layer, not permission to bypass a site's rules.

## What this change implements

- A provider selection point in the running supervised server: local Playwright remains the default; Browserless is an explicit optional cloud provider.
- Browserless uses Playwright's CDP connection flow and a fresh non-persistent browser context.
- Provider credentials are read only from server-side environment variables. They are never sent to dashboard JavaScript, E.V.O. records, logs, or browser page content.
- Browserless sessions are ephemeral. No browser profile, cookies, local storage, or credentials are persisted by this adapter.
- Browserless navigation, redirects, and subresources are intercepted and restricted to HTTPS hosts in the configured platform domain allowlist. Defaults cover Contra, Upwork, YPAI, Mindrift, and Fiverr; additional verified domains may be configured server-side.
- Existing E.V.O. action preparation, one-use approvals, sensitive-field blocks, and WebSocket/download restrictions remain in force.

## Configuration (not activated by this change)

Set these only in the trusted browser-agent server environment:

- `ASTRION_BROWSER_PROVIDER=browserless`
- `ASTRION_BROWSERLESS_TOKEN` — the Browserless API token, server-side only
- `ASTRION_BROWSERLESS_REGION=sfo` (or `lon` / `ams`)
- Optional `ASTRION_BROWSERLESS_TIMEOUT_MS` (clamped to 30–115 seconds)
- Optional `ASTRION_BROWSER_ALLOWED_HOSTS` — comma-separated exact domains for legitimate login redirects

Do not place these in GitHub workflow inputs, browser JavaScript, Supabase public config, or chat. The default provider remains local. Selecting Browserless without a valid token fails closed; there is no silent fallback. The server status endpoint reports the active provider.

## Important limits

- Browserless is a third-party hosted browser. Website content and any manually entered login session are processed by that provider. Do not use this mode for banking, payment settings, government identity, healthcare, or confidential customer data.
- The default allowlist is deliberately limited to the five revenue platforms. A login flow may need additional exact identity-provider domains; add only domains verified for that platform.
- This remote adapter uses Playwright request interception plus a hostname allowlist. Unlike the existing local pinned CONNECT proxy, it does not provide DNS-pinned outbound connections inside Browserless' infrastructure. This is a residual network-security limitation; do not expand the allowlist to arbitrary domains or treat the cloud mode as hardened production isolation. OAuth identity-provider and asset domains must be individually verified and added to the server-side allowlist if required.
- Browserless session duration and monthly usage depend on the account plan. Its documented free tier has a short session limit; this code defaults to a 110-second session and closes the remote browser on stop.
- This is not an always-on agent. The E.V.O. server still needs a trusted host to run. It does not deploy itself, create secrets, spend money, or log into any site automatically. The Browserless provider is wired into the supervised server, but remains inactive until a trusted server environment is configured.

## Approval model

E.V.O. may inspect a page and prepare a bounded action. The exact action must be reviewed and explicitly approved through the existing one-use approval mechanism. This does not override CAPTCHA, MFA, platform terms, or human-only task requirements. Applications, messages, contracts, submissions, purchases, payout changes, and other consequential actions remain blocked or require a separate explicit approval design.

## Verification

Run `npm test` in `evo/browser-agent`. Tests cover provider selection, secret gating, region validation, URL construction, domain allowlisting, and token redaction. A passing unit test does not prove that an account token is configured or that a live Browserless session is available.
