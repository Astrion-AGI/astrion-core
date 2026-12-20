# ASTRION Local Browser Agent (Free)

A local browser automation foundation using the official Playwright MCP server. It avoids a paid hosted-browser subscription. The browser runs on the computer where this project is installed.

## Important connection limitation

This is **not automatically a ChatGPT connector**. ChatGPT custom remote MCP connections are not available on every plan/workspace; a local stdio/localhost MCP server cannot be reached by ChatGPT's cloud service without a supported bridge. Do not expose this browser server publicly or paste API keys/passwords into chat.

Use this local MCP server with a compatible local MCP client (for example, a supported IDE/desktop agent). For ChatGPT Free, continue using connected ChatGPT apps and the available built-in tools; this repository integration does not bypass plan restrictions.

## Requirements

- Node.js 20 or newer
- npm
- A computer that can stay powered on while automation runs

## Install

From this directory:

```bash
npm install
npx playwright install chromium
```

## Start the browser MCP server

```bash
npm run browser:mcp
```

The server listens on port 8931. Keep it bound to localhost unless you have deliberately configured a secure, authenticated remote deployment. Do not port-forward it to the public internet.

## Safe operating rules

- Use a separate browser profile for ASTRION automation.
- Never commit `data/`, browser cookies, session databases, credentials, or API keys.
- Start with public, read-only pages and synthetic test data.
- Ask the account owner to complete passwords, MFA, identity checks, qualification tests, purchases, legal acceptance, and final submissions.
- Do not send messages, apply for jobs, publish content, make purchases, or change account security without explicit approval.
- Respect each website's terms, rate limits, and anti-automation controls.
- Stop if a site blocks automation or requests a CAPTCHA; do not evade it.

## Current status

This is a minimal, local proof-of-concept scaffold. It has not yet been installed or tested on the user's computer. It does not provide cloud execution or unattended operation when the computer is off.
