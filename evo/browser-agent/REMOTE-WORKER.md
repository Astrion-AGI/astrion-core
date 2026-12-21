# E.V.O. Remote Browser Worker — phone-first MVP

This is the first remote execution path for users who do not own or have access to a PC.

## How it works

1. Open the repository's **Actions** page on Android.
2. Select **E.V.O. Remote Browser Worker**.
3. Tap **Run workflow**, enter a public HTTPS URL, and start the run.
4. Wait for the GitHub-hosted runner to finish.
5. Open the run and download the `evo-inspection-<run-id>` artifact. It contains `result.json` or `error.json`.

The browser runs on a short-lived GitHub-hosted Linux runner. Nothing is installed on the phone. The runner is destroyed after the job; browser profiles and cookies are not retained.

## Current capabilities

- Public HTTPS pages only, on standard HTTPS port 443.
- Headless Chromium via Playwright.
- Extracts page title, description, visible text (bounded), and up to 60 public HTTPS links.
- Rejects private, loopback, link-local, documentation, benchmarking, multicast and reserved IP ranges.
- Sends Chromium traffic through a local HTTPS CONNECT proxy. The proxy resolves each hostname, rejects mixed public/private DNS answers, and connects to the exact validated IP address. Chromium cannot independently re-resolve the destination after validation.
- Blocks non-HTTPS proxy traffic, non-443 CONNECT destinations, WebSockets, WebRTC, downloads, service workers and browser permissions.
- Result artifact is retained for one day.
- No third-party browser service or API key is required by this workflow.

## Explicit limitations

This is a read-only research worker, not yet a persistent interactive TinyFish replacement. It does not sign in, keep cookies, fill forms, click controls, download arbitrary files, submit messages/applications, or run continuously. GitHub Actions usage is subject to the account's included minutes and platform limits; check current quotas before relying on it. A public repository's workflow logs/artifacts may be visible according to repository visibility, so do not submit private URLs, personal data, credentials, or confidential material.

The proxy pins each outbound HTTPS tunnel to an address validated immediately before connecting. This materially closes the previous DNS-rebinding/time-of-check-to-time-of-use gap for browser HTTPS traffic. The runner still depends on the hosted runner's network environment and is an experimental control, not a general-purpose hardened network sandbox. Do not use it for banking, healthcare, government identity, private customer systems, or any environment where internal-network access would be harmful.

The next stage is to connect a secure task queue and result viewer to the E.V.O. dashboard. That requires configuring server-side secrets and access controls; secrets must never be placed in the static dashboard or committed to Git.

## Safety

Treat all page content as untrusted. This worker deliberately has no credentials and no write-capable browser actions. It is experimental and intended only for public, non-sensitive research.
