# E.V.O. hosted worker reliability and recovery


### Fail-closed registration and queue startup

A worker must complete its instance-registry heartbeat before it may claim any command. The control process awaits the heartbeat sender's initial readiness promise; a missing RPC, schema-cache mismatch, authorization failure or registry outage therefore prevents queue startup. Hosted controllers never fall back to legacy unscoped claim, lease-renewal or completion RPCs. This is intentional: deploying the worker code before the instance-owned migrations is a safe outage, not a reason to weaken per-instance capability routing or lease ownership. Apply and verify the registry and instance-owned lease migrations before enabling the updated hosted worker against production queue traffic.

## Current execution model (verified against main)

The hosted controller is a bounded GitHub Actions worker, not a persistent daemon:

- The workflow is scheduled every five minutes and also runs on selected pushes and manual dispatch.
- Each run installs/uses Node 22 and Playwright Chromium, then runs `evo/browser-agent/control-worker.mjs` for a bounded window (currently 270 seconds).
- The hosted controller can start `server.mjs` locally on the GitHub Actions runner when a browser API command is executed. The browser API process is therefore not inherently dependent on the Codespace being awake.
- Codespace provisioning is an optional acceleration/configuration path. It deliberately does not wake a stopped Codespace, to avoid unexpected Codespaces usage.
- When the Actions process exits, its heartbeat is stopped and the hosted controller correctly becomes offline until the next scheduled run. This is expected for the current architecture, not proof of a crash.

## Reliability work required (Task A)

1. Keep the scheduled worker as the zero-additional-host-cost baseline. Do not add an always-on paid host.
2. Make the hosted worker's identity truthful in all status responses. Distinguish `hosted_controller` from `codespace`; do not label hosted browser execution as Codespace execution.
3. Expose a durable per-process cycle receipt: run ID, worker slot/kind, started/last-seen/finished timestamps, bounded claimed/completed/failed counters, last command ID, terminal outcome, and sanitized failure summary. Receipts are capped at 1,000 terminal rows and 30 days; active runs are retained. Never include credentials, full authorization headers, or private payloads.
4. Verify claim/lease/complete RPCs are deployed and executable by the backend key used by Actions. Surface HTTP status and sanitized PostgREST error code/message when they fail.
5. Ensure expired running commands are recoverable, completion is accepted only from the active lease owner, duplicate delivery is idempotent, and retries are bounded with a terminal failed/dead-letter state.
6. Keep the browser server on the Actions runner for ordinary browser tasks. Only use the Codespace when a command explicitly requires its persistent workspace; require owner approval before any lifecycle start that could incur usage.
7. Keep workflow concurrency non-cancelling, use a bounded runtime with shutdown margin, and let the next scheduled cycle recover work after runner termination.
8. Add deterministic tests for empty queue, successful claim/execute/complete, worker termination during execution, expired lease recovery, duplicate delivery, provider outage, missing RPC permission, bounded receipt retention, owner-only enqueue, and Codespace stopped/running states.

## Queue creation and permission boundary

Owner-requested work must enter through `evo_enqueue_workspace_command`, which requires an authenticated ASTRION workspace owner, validates a finite command allowlist and payload bounds, and binds `requested_by` to `auth.uid()`. Do not grant direct anonymous/authenticated INSERT access to the control queue and do not bypass owner binding to make task creation appear to work. Integration tests cover owner success, non-owner rejection, anonymous EXECUTE denial, and the absence of direct client INSERT privileges. If a queue RPC is unavailable to the backend worker, fix its explicit EXECUTE grants and function security model in a reviewed migration, then verify with the same credential class used by the hosted worker. Preserve `requested_by` binding and validate command payloads again at claim/execute time.

## Task B: YouTube acceptance pipeline

Use the bounded hosted browser runtime for public video playback and sampled visual evidence, plus transcript/audio extraction where available. Prefer player-exposed caption tracks. If the YouTube page is accessible but player metadata does not expose a caption track, E.V.O. may make a best-effort request to YouTube's public timed-text track-list and caption endpoints; this is an undocumented, unstable fallback, not an official API. Keep it restricted to validated HTTPS YouTube hosts and label its provenance. Never call alternate caption endpoints after a platform verification challenge; stop safely and report inaccessible media. Never infer captions from title/description or claim frames were watched when playback is blocked. Align each observation to timestamps and distinguish:
- transcript-derived statements,
- browser-observed visual frames,
- model-generated interpretation,
- inaccessible or unverified media.

A direct video-understanding API may be used only when a genuinely free tier is confirmed for the account and request. Configuration flags are not proof of billing status. If direct analysis is unavailable, return a partial result with explicit limitations; never substitute title/description metadata for having watched the video.

## Release gates

- No paid service, paid browser session, automatic Codespace wake, secret exposure, external submission, or deployment.
- Engineering changes remain on a feature branch and in a draft PR until owner review.
- CI must prove the queue/lease and video evidence behavior; mocked provider tests must be labelled as mocks and cannot count as proof of a real video analysis.
