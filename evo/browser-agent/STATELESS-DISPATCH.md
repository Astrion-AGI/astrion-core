# E.V.O. stateless public-web dispatcher

This is an opt-in, one-shot dispatcher for the existing read-only public-page workflow. It is **not** a persistent browser, background agent, or replacement for the supervised Codespaces browser.

## Request contract

Call the authenticated Supabase Edge Function `evo-public-research-dispatch` with a signed-in user's access token:

```json
{
  "tenant_id": "<workspace UUID>",
  "target_url": "https://example.org/",
  "max_text_chars": 8000
}
```

The caller must be a member of the requested workspace. Only these fields are accepted; request bodies are streamed with a 3 KB hard limit, the URL is limited to 2,048 characters, and `max_text_chars` must be a JSON integer from 1,000 to 12,000. The dispatcher accepts only HTTPS URLs without credentials or nonstandard ports. The remote worker independently resolves every destination, rejects mixed/private DNS answers, pins the validated IP through its CONNECT proxy, revalidates navigations and redirects, disables Chromium's direct DNS and QUIC paths, and enforces the HTTP-method allowlist. It also independently validates the URL length and extraction limit for manual workflow dispatches. The worker permits only GET and HEAD network requests at its request-routing layer. Page JavaScript is disabled entirely, preventing page scripts, SharedWorkers, and service workers from issuing background requests; service workers are also explicitly blocked. WebSockets are explicitly blocked, downloads are disabled, and no login, clicking, form filling, uploads, purchases, or external submissions are performed. This sacrifices JavaScript-rendered page content in favor of a stronger static-page-only security posture. As with any public-page fetcher, a badly designed website could attach side effects to a GET endpoint; the worker cannot guarantee the behavior of a third-party server.

A successful response means GitHub accepted a workflow dispatch, not that the inspection completed. Results currently remain in a GitHub Actions artifact (one-day retention); they are not written to the E.V.O. command queue or Supabase records. **This artifact is not tenant-private in a public repository and must not contain customer or confidential research. Do not activate this dispatcher for customer workloads.** Each user is limited to one dispatch every 30 minutes. The cooldown is reserved before any GitHub App API calls; if GitHub later rejects or times out, the cooldown can still be consumed.

## Required server-side configuration (not set by this PR)

Configure these secrets only after a separate activation approval:

- `ASTRION_PUBLIC_DISPATCH_ENABLED=true`: explicit opt-in feature flag; the function returns HTTP 503 unless this exact value is configured. Do not set it until all release blockers are resolved.
- `ASTRION_GITHUB_APP_ID`: dedicated GitHub App ID.
- `ASTRION_GITHUB_APP_PRIVATE_KEY`: PEM private key for that App (PKCS#1 or PKCS#8 RSA (minimum 2,048 bits)).
- `SUPABASE_SERVICE_ROLE_KEY`: server-side Supabase service-role key (never expose to the browser).
- Supabase's normal `SUPABASE_URL` and `SUPABASE_ANON_KEY` / `SUPABASE_PUBLISHABLE_KEY`.

The GitHub App must be installed only on `Astrion-AGI/astrion-core` and have **Actions: write** permission. The function mints a short-lived installation token scoped to that one repository and only the Actions permission, then dispatches the existing workflow on `main`. Do not broaden the existing read-only GitHub App integration.

## Activation checklist

1. Review this code and migration; the dedicated Deno type-check, request-validation tests, and generated-key JWT signature tests must pass, then obtain an independent security review (Claude is part of ASTRION's required engineering review set).
2. Apply the migration and deploy the function only after explicit approval.
3. Configure the dedicated GitHub App and server-side secrets only after explicit approval.
4. Test with a public, non-sensitive URL and confirm the artifact is produced.
5. Keep interactive, multi-step browser sessions in Codespaces; this one-shot runner has no persistent page state or approval memory.

No deployment, secret access, GitHub App permission change, or workflow run is performed by this PR.


## Network-boundary hardening (0.4.0)

Every HTTPS CONNECT request is resolved and checked again at the proxy boundary immediately before dialing. The proxy rejects the entire destination set if any returned address is not globally routable, including literal IPv4/IPv6 destinations; this applies to redirected subresources even if browser-level redirect interception is skipped. Regression tests use a fake dialer to prove loopback, RFC1918, link-local, and IPv6 local targets are rejected before a connection is attempted. Chromium is also launched with `--force-webrtc-ip-handling-policy=disable_non_proxied_udp` in addition to `--disable-webrtc`, preventing non-proxied WebRTC UDP candidates from sending direct UDP traffic. This browser flag is defense in depth, not a substitute for host-level egress controls; production activation should additionally validate runner-level network isolation against the exact hosted Chromium build.


## Release blockers discovered during independent review

- GitHub Actions terms may prohibit using Actions as the execution backend for a commercial integrated customer service. Do not use this workflow for customer workloads unless GitHub explicitly confirms the proposed use is permitted. See the [GitHub Additional Product Terms](https://docs.github.com/en/site-policy/github-terms/github-terms-for-additional-products-and-features).
- This repository is public. Workflow artifacts and run metadata must be treated as accessible to repository viewers; tenant-specific research results are not safe to store here. A private, tenant-scoped result store and a compliant execution runtime are prerequisites for a customer-facing research service.
- The stateless worker now disables page JavaScript to prevent SharedWorker/service-worker script-driven network activity. This means dynamic, JavaScript-rendered pages may not be fully extractable.
- The Chromium WebRTC flag is defense in depth only. A host-level egress firewall or equivalent network isolation remains unverified and required for any untrusted browsing runtime.


The dispatcher is **disabled by default**. `ASTRION_PUBLIC_DISPATCH_ENABLED` must equal the exact string `true` before any GitHub API call can occur. This is a safety interlock, not authorization to activate the service.
