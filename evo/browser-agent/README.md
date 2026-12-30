# ASTRION E.V.O. — Browser Agent

**Status: experimental, supervised, and not production-ready.** E.V.O. has two hosted execution paths: a persistent Codespaces browser (only while that Codespace is running) and a bounded GitHub Actions controller that polls the private Supabase queue on a best-effort five-minute schedule. The hosted controller can start a temporary local Playwright browser for queued browser and research tasks; its profile, cookies and in-memory approvals do not persist between runs. The Codespaces browser keeps its profile inside the Codespace. Neither mode is a guaranteed 24/7 service. A local desktop browser is also supported.

## Phone-friendly validation

Open the repository's **Actions** page and run **E.V.O. Browser Agent Tests**. It installs Chromium and runs syntax, policy, proxy, server and browser smoke tests. The workflow can also run automatically when relevant code changes.

## Browser execution modes

1. **GitHub Actions hosted controller:** automated tests plus a best-effort five-minute queue consumer. For a queued browser command, the worker starts a temporary headless Playwright server in that runner. It is bounded and ephemeral; cookies, browser profile and approvals do not survive the run. Tasks may wait for the next scheduled invocation.
2. **Remote Codespaces browser:** persistent-profile headless Playwright browser with supervised bounded actions. Its profile stays inside the Codespace, but it is available only while the Codespace is running. The controller does not automatically wake a stopped Codespace when billing visibility is unavailable.

The dedicated **E.V.O. Video Intelligence Engine (VIE)** panel and authenticated `POST /video-research` endpoint discover public YouTube videos and Twitch channels/VODs/clips from racing-game topics or a direct supported URL. It extracts public YouTube player metadata and available caption tracks, parses YouTube XML captions and WebVTT tracks, and starts a bounded muted playback window (60 seconds by default, configurable from 5 to 60 seconds) in the same persistent browser context used by the E.V.O. dashboard on each selected public video. It captures up to six rendered frames while playback advances, rather than seeking to unrelated stills. This is a bounded excerpt, not a claim that the entire video was watched continuously. Speech evidence comes from available captions/subtitles; raw audio transcription is not yet implemented. The caption selector prefers a safe HTTPS English track when available and otherwise preserves the language metadata of the exact safe track selected. When an explicitly confirmed free OpenRouter key and free-tier confirmation are configured, the captured frames plus available transcript are sent to the pinned `google/gemma-4-31b-it:free` vision model for structured visual/gameplay analysis; arbitrary model overrides and paid fallbacks are blocked. Without that route, metadata/captions and frame evidence are still returned. The model output is normalized into bounded original ASTRION Racing task proposals with acceptance criteria and evidence references. Every selected video metadata record, transcript and playback-captured frame receives a SHA-256 fingerprint in a returned evidence manifest; transcript language, frame timestamps and source URLs remain attached so later reviews can identify exactly which evidence informed a proposal. The analysis also separates direct observations from testable hypotheses and experiment proposals: each hypothesis needs evidence, a measurable prediction and a measurement signal; each experiment needs a proposed change, explicit control, metric, acceptance criteria and risks. These are proposals only—not fabricated validation results. The video-research endpoint does not run experiments, persist validation outcomes or merge code; those steps require the separate supervised engineering/test workflow and durable outcome storage is not yet part of this endpoint. The EIRP learning loop is therefore **observe → understand → predict → invent → propose experiment → validate with real deterministic tests → record the outcome → evolve**; code changes and experiment approval remain separate owner-controlled steps. Video research is rate-limited to one session per minute and two selected videos per session. It does not record or download full videos, interact with chat, bypass login/CAPTCHA/access controls, or apply code changes. The hosted `video_research` command is staged in the same Supabase migration and remains unavailable from the durable queue until that migration is explicitly approved and applied.
The hosted read-only research worker, persistent-profile dashboard panel and finite hosted `research` command support bounded multi-page discovery from a direct HTTPS source URL, a research question, or both (DuckDuckGo, Bing, Google, Brave, Yahoo, Mojeek, Ecosia and Startpage public search results). The dashboard's `POST /research` route and the owner-queued `research` command run inside the browser context used for that execution. The persistent Codespaces/local dashboard reuses the user's existing profile and signed-in sessions; the ephemeral hosted controller has no persistent user cookies. It prioritizes useful same-site links, follows public HTTPS links to other domains, records per-page titles, canonical URLs, author/date/site metadata, descriptions, headings, tables, JSON-LD structured data, readable HTML, JSON, CSV, XML/RSS and plain-text sources, source paths and SHA-256 evidence hashes, and enforces page/text budgets. Search pages that present bot checks or access challenges are explicitly marked instead of being treated as useful evidence. It skips unsupported binary responses (including PDFs in this version), never automates login, never clicks or fills forms during research, does not download files, and does not bypass CAPTCHAs or access controls. The separate interactive browser can inspect a user-authorized signed-in session and offers explicit prepare/approve gates for supported actions.
3. **Local desktop browser:** persistent Playwright Chromium on a supported desktop OS.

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

The persistent dashboard's **Live multi-site research** panel searches across the configured public providers, follows relevant external source links, and displays structured evidence (metadata, headings, tables, JSON-LD, text, source URLs and SHA-256 hashes). Page and text budgets are capped; challenge pages are marked rather than treated as evidence. Research is read-only and shares the persistent browser profile. The public `GET /health` endpoint exposes only service liveness and non-sensitive planner metadata (selected provider, model, and whether its credential is configured). It never exposes credentials, browser state, visited URLs, host details, or actions. All operational diagnostics and browser APIs remain authenticated:
- `GET /status`, `GET /diagnostics`
- `POST /navigate`, `GET /inspect`, `POST /research`
- `POST /prepare`, `POST /execute`
- `POST /stop`

The hosted `research` command is a bounded read-only operation (query up to 300 characters, up to 12 pages and 12,000 text characters) and is not automatically retried after a lease failure. The prepare/execute flow uses one-use approvals that expire after 60 seconds. Visible HTTPS links have a separate `open_link` action: E.V.O. validates and displays the exact destination, resolves it against the public-network policy, then re-checks it before navigation. It navigates directly rather than running link click handlers. Download links and links whose labels or destinations imply submissions, payments, deletion or other external commitments are blocked. The policy also blocks password, OTP, payment, identity and other sensitive fields, plus submit/destructive controls. This is a safety boundary, not a guarantee that arbitrary website actions are harmless.

## Remote Codespaces browser (Android)

A Codespace can run the supervised browser service on demand so it can be controlled from an Android browser.

- Create it from the current `main` branch. Do not use the legacy `feat/evo-browser-agent-mainline` branch; it predates the current dashboard authentication hardening.
- Keep forwarded port `41739` private.
- The dashboard uses an HttpOnly, SameSite=Strict session cookie and a session-bound CSRF token for every state-changing request. To avoid phone clipboard problems, remote startup prints a one-tap pairing URL in the Codespaces terminal. Tap it directly; its URL-fragment token expires after 10 minutes and works once. The dashboard removes the fragment before making the login request. The original access-key login remains as a fallback. Never share the pairing URL.
- Codespaces may rewrite the browser `Origin` header. E.V.O. does not trust forwarded-host headers: it validates a secret CSRF proof and JSON content type for POST requests, while denying untrusted CORS preflights. Private server-to-server calls using the protected bearer token remain supported without a browser CSRF proof.
- The browser profile persists only inside that Codespace's storage.
- Stop the Codespace when finished. It is not a 24/7 service.

The Codespaces startup script runs on container start and attach, checks whether the service is already healthy, repairs missing Playwright/Chromium dependencies, and records startup logs at `/tmp/astrion-evo.log`. A live phone-to-Codespaces pairing and public-page navigation smoke test has succeeded. That verifies the basic connection path, not the security of every possible website or action.

## Supabase remote control bridge (experimental)

The bridge is a small Codespaces worker that polls a private Supabase command queue. Its finite command allowlist includes `status`, `start`, `stop`, `inspect`, `navigate`, `plan`, `prepare`, and `execute`. The hosted controller claims bounded browser commands (`inspect`, `navigate`, `plan`, `prepare`, `execute`), Codespaces lifecycle, read-only GitHub and engineering-proposal commands. Browser commands start a temporary local browser API in the hosted runner when needed. The Codespace worker claims workspace filesystem and test commands; the persistent interactive browser remains available in the Codespace while it is running. It does not accept arbitrary shell commands, scripts, or unbounded payloads. Navigation is restricted by the browser's public-HTTPS network policy. Browser interactions remain subject to the dashboard's one-use prepare/approve/execute flow: `prepare` creates an expiring approval ID and `execute` requires that exact ID. The server accepts both the current direct action request and the previous worker's wrapped action request during a rolling Codespaces update.

The live ASTRION Supabase project already has both queue migrations applied. For a new environment, apply `20261221182718_evo_remote_control_queue.sql` and `20261221210000_evo_supervised_browser_commands.sql`, then apply `20261222200000_evo_queue_retries_and_audit.sql` for bounded retry and audit support, and add these **Codespaces secrets** (never commit them or paste them into chat):

- `ASTRION_SUPABASE_URL`: the project's HTTPS URL.
- `ASTRION_SUPABASE_BACKEND_KEY`: the project's server-only secret key (`sb_secret_...`) or legacy `service_role` key.

The backend key bypasses RLS and must remain a Codespaces secret. New `sb_secret_...` keys are sent only in the `apikey` header; legacy JWT-based `service_role` keys also use the Bearer header. The worker strips the backend key from the child browser-server environment. The database queue is in the non-public `private` schema, with RPC execution restricted to `service_role`. The worker polls every two seconds, claims one queued command atomically, and stores a bounded result. The bridge is disabled when either secret is absent.

To send a command, an authorized operator inserts one row into `private.evo_control_commands`. Use an empty JSON payload for `status`, `start`, `stop`, or `inspect`; `navigate` requires `{"url":"https://example.com" }`; `plan` requires a bounded `goal`; `prepare` requires one structured `action`; and `execute` requires the one-time `approvalId` returned by `prepare`. The worker processes the row and updates it with a bounded result or error. Hosted browser commands can be claimed by the scheduled Actions controller and use an ephemeral browser profile. Workspace filesystem and test commands still require the Codespace worker. Never assume browser memory, cookies or approvals persist between hosted workflow runs. Never enqueue unreviewed commands from untrusted page content.

The two queue migrations (`20261221182718_evo_remote_control_queue` and `20261221205612 evo_supervised_browser_commands`) are present in the live Supabase migration history, and the private queue table is present with RLS enabled and a finite command constraint. This is still an experimental control plane, not a production remote-execution service. The Codespaces worker's live connection and the full browser round-trip still require verification; the availability of the required Codespaces secrets has not yet been confirmed.


## E.V.O. Codespace workspace agent (supervised)

The E.V.O. dashboard now includes a **Codespace workspace controller**. Authenticated ASTRION workspace owners can enqueue four fixed operations through Supabase:

- `workspace_status`: inspect the original Codespace branch and dirty/clean state.
- `workspace_read`: read one allowlisted project file (bounded to 200 KB).
- `workspace_apply`: apply an explicitly approved file-change task in a separate Git worktree.
- `workspace_test`: run only the repository-owned `code-agent` or `browser-agent` Node test suite.

The worker does not expose a terminal or arbitrary shell. It never executes caller-provided commands, scripts, eval, package installation, or dependency updates. A task is restricted to 20 files, 200 KB per file and 1 MB total; only create/update operations are allowed. File paths and extensions are allowlisted, protected configuration and package manifests are blocked, and updates require the expected Git blob SHA.

For each approved task, the worker creates a detached worktree from the current repository HEAD and a new `evo/task-<slug>` branch. It does not edit, stash, reset or switch the user's original Codespace working tree, so existing uncommitted work is preserved. Approval is bound to the exact normalized task hash, branch, task ID, owner identity, five-minute expiry and one-use nonce. Changes remain uncommitted for review. No commit, push, PR, merge or deployment is performed.

The live Supabase project has migration `20261223115759_evo_codespace_workspace_agent.sql` applied. It adds owner-only authenticated RPCs for enqueueing a workspace command and retrieving its result; the command table remains private and the worker uses its server-only key. The dashboard exposes status, file read, approved task submission and the two fixed test suites.

**Runtime requirement:** the Codespace must be running this branch's updated `control-worker.mjs` and `workspace-agent.mjs`. The existing `.devcontainer/start-evo.sh` starts the worker only when `ASTRION_SUPABASE_URL` and `ASTRION_SUPABASE_BACKEND_KEY` (or the legacy service-role secret) are configured as Codespaces secrets. Restart the Codespace after updating the branch or secrets. Until a compatible worker claims the command, the dashboard will show it as queued. The migration being applied does not itself update an already-running Codespace.

This remains experimental. A live phone-to-Codespace workspace write and test round-trip has not yet been verified. Do not use it for sensitive files or production data.

## GitHub App connector (read-only first phase)

The connector is an API integration, not browser automation. It signs a short-lived GitHub App JWT on the Codespaces server, exchanges it for an installation token, caches that token until shortly before expiry, and exposes only bounded GET operations for installed repositories, issues, pull requests, workflow runs and small text files. The only POST is GitHub's required installation-token exchange. No issue creation, comments, commits, branch writes, workflow dispatch, PR creation or merges are implemented.

Create a GitHub App with:
- Homepage URL: `https://github.com/Astrion-AGI/astrion-core`
- Callback URL: blank (no user OAuth callback is used).
- Webhook: inactive; no webhook secret is required for this read-only polling design.
- Repository permissions: **Metadata (read-only), Contents (read-only), Issues (read-only), Pull requests (read-only), Actions (read-only)**.
- Install it on **Only select repositories**, choosing `Astrion-AGI/astrion-core` only.

After installing, add these as **Codespaces secrets** for the ASTRION repository/Codespace (not repository Actions secrets and never in Git):
- `ASTRION_GITHUB_APP_ID`: numeric App ID from the GitHub App settings.
- `ASTRION_GITHUB_INSTALLATION_ID`: numeric installation ID for the `Astrion-AGI` installation.
- `ASTRION_GITHUB_PRIVATE_KEY`: the complete PEM private key generated for the App.

The server reads these environment variables only at startup. Restart the Codespace after adding or rotating them. Do not paste the private key into ChatGPT, source files, issue comments, logs, or browser JavaScript. The integration status endpoint reports whether the three variables are present but never returns their values.

The supervised command queue adds `github_status`, `github_repositories`, `github_issues`, `github_pulls` and `github_workflows`. These commands have exact payload validation and route only to GET endpoints. The queue constraint change is in migration `20261222153000_evo_github_readonly_commands.sql`; apply it only when deploying this branch's matching worker code. The Codespaces worker must be restarted onto the matching branch before queueing these new commands.

## Network and safety boundaries

The interactive browser uses HTTPS-only destination validation and a DNS-pinned CONNECT proxy intended to block private, loopback, link-local and mixed public/private DNS destinations. It also blocks WebSockets, service workers and browser downloads. Page content is untrusted input and must never override ASTRION policy.

Do not expose the local service through a public tunnel. Do not use this experimental browser for banking, healthcare, government identity, private customer systems or confidential data. Do not put credentials, cookies, API keys or browser storage in Git.

## Current limitations

The dashboard now includes an optional OpenAI Responses API task planner. It interprets a natural-language goal and current page snapshot, then proposes exactly one next step. The proposal must match an exact visible button, link or field; links are restricted to validated public HTTPS destinations and are never opened automatically. The user must still prepare and approve each action. Set `ASTRION_OPENAI_API_KEY` in the Codespace environment to enable planning. Planner requests are limited to 8 per minute, sent with `store: false`, and use low reasoning effort by default; optionally set `ASTRION_EVO_MODEL` (default `gpt-6.2-sol`). The key is read only by the E.V.O. server and must never be committed to Git or exposed in browser JavaScript. GitHub Actions is ephemeral and read-only for public-web inspection. Codespaces is on-demand and single-user, not a persistent hosted production service. The AI planner remains disabled unless a server-side API key is configured; a ChatGPT subscription is not an API key. No API spending is required for the deterministic browser controls. Remaining release gates: broader adversarial SSRF/DNS-rebinding tests, full supervised action regression coverage (including live link navigation), live planner tests only if an API key is separately approved, and independent security review. Do not describe this prototype as autonomous or production-ready.


## Provider-neutral AI planner (experimental)

The server-side planner supports four independently configured providers:

| Provider | Environment secret | Default model |
|---|---|---|
| OpenAI | `ASTRION_OPENAI_API_KEY` (or `OPENAI_API_KEY`) | `gpt-6.2-sol` |
| Anthropic / Claude | `ASTRION_ANTHROPIC_API_KEY` | `claude-sonnet-5-6` |
| DeepSeek | `ASTRION_DEEPSEEK_API_KEY` | `deepseek-flash` |
| Qwen | `ASTRION_QWEN_API_KEY` | `qwen3.7-plus` |
| Groq (optional execution backend, not a fifth core research-team member) | `ASTRION_GROQ_API_KEY` | `openai/gpt-oss-20b` |

Select one provider with `ASTRION_EVO_PROVIDER=openai|anthropic|deepseek|qwen|groq`. Groq is an optional execution backend; the core independent research team remains ChatGPT, Claude, DeepSeek and Qwen. Each provider accepts its own model override (`ASTRION_OPENAI_MODEL`, `ASTRION_ANTHROPIC_MODEL`, `ASTRION_DEEPSEEK_MODEL`, `ASTRION_QWEN_MODEL`, or `ASTRION_GROQ_MODEL`); the shared `ASTRION_EVO_MODEL` remains a fallback override. Keep all keys in the trusted server environment only; never put them in browser JavaScript, GitHub Pages, workflow inputs, source control or chat.

The primary planner still proposes one next action. When the optional independent review gate is configured below, up to three other providers can challenge that proposal before it is returned. This is sequential independent review, not a free-form multi-model debate or autonomous execution. All proposals remain subject to exact-target validation, the browser safety policy and human approval. Provider calls require the corresponding server-side credential and available quota. No provider is called by CI tests.


### Independent model review gate (opt-in)

The planner can require independent model approval before it returns a proposed browser action. Set `ASTRION_EVO_REVIEW_PROVIDERS` to a comma-separated list of up to three providers, excluding the primary planner provider. Example:

```text
ASTRION_EVO_PROVIDER=openai
ASTRION_EVO_REVIEW_PROVIDERS=anthropic,deepseek,qwen
```

The primary model proposes one action. Each reviewer independently checks the goal, bounded page snapshot and proposed action. A rejection, malformed response, unavailable credential or provider error fails closed: E.V.O. returns an `ask` result or an error and does not return the proposed action. Reviewers cannot execute or replace actions. The existing exact-target validation and human prepare/approve/execute boundary remain mandatory.

This review gate is disabled by default to avoid unexpected API calls or costs. Each enabled reviewer causes one additional provider request per proposed action; configure only providers with approved credentials and budget. No provider credentials or live API calls are used in CI. A ChatGPT subscription is not an API key. The four-provider configuration is a capability, not evidence that all providers are connected or funded.


## Queue recovery and audit (migration pending)

The queue reliability migration `20261222200000_evo_queue_retries_and_audit.sql` adds a bounded attempt budget (three attempts by default), delayed retry scheduling, explicit lease expiry, a terminal `dead_letter` state, and an append-only service-role-only event table. It does not start a hosted worker or change the existing human approval requirement.

Automatic retry is deliberately limited to transient failures on idempotent read-only commands: status, inspect, and the GitHub read operations. HTTP 408, 425, 429 and 5xx responses, plus network/timeout failures, may be retried with bounded exponential delay. Browser navigation, AI planning, lifecycle changes, prepare and execute are never automatically retried. Once the attempt budget is exhausted, the command is dead-lettered. Expired leases are automatically requeued only for those same read-only commands. If a worker disappears during navigation, planning, lifecycle changes, prepare or execute, the command fails closed and is not replayed automatically.

The event table records claims, completions, retry scheduling, lease recovery, failures and dead-letter outcomes. It does not copy command payloads, page content or credentials. The event table is not exposed to anon/authenticated roles.

**Deployment status:** this migration and worker update are proposed code until merged and applied to Supabase. The existing live queue does not gain these fields or behaviors merely because this code is in Git. The worker still runs in Codespaces; a durable Codespaces-independent queue consumer remains a separate release gate.

## E.V.O. multi-AI coordinator

The authenticated dashboard includes a bounded four-provider coordinator for three workstreams: **research**, **skills**, and **engineering**. Groq (pinned to `openai/gpt-oss-20b`) creates the evidence-first proposal. OpenRouter (pinned to `openrouter/free`) independently challenges it. CLōD (pinned to the free `clod/gemma-4-31b-it` model) performs the independent audit. Cloudflare Workers AI (pinned to `@cf/zai-org/glm-4.7-flash`) performs the final independent audit through the account-scoped REST API. The coordinator stores all four outputs in an append-only JSONL ledger under `~/.astrion/coordinator/ledger.jsonl` in the Codespace or local home directory.

All four workers must be explicitly enabled in the trusted server environment:

- `ASTRION_GROQ_API_KEY` and `ASTRION_GROQ_FREE_TIER_CONFIRMED=true`
- `ASTRION_OPENROUTER_API_KEY` and `ASTRION_OPENROUTER_FREE_TIER_CONFIRMED=true`
- `ASTRION_CLOD_API_KEY` and `ASTRION_CLOD_FREE_TIER_CONFIRMED=true`
- `ASTRION_CLOUDFLARE_API_TOKEN`, `ASTRION_CLOUDFLARE_ACCOUNT_ID`, and `ASTRION_CLOUDFLARE_FREE_TIER_CONFIRMED=true`

CLōD documents 50 free text requests and 200,000 tokens per team per day without a payment method; each free request is limited to 8,000 input tokens and 2,000 output tokens. E.V.O. pins the free Gemma 4 31B IT model, caps CLōD at 10 requests per UTC day, caps output at 1,200 tokens, and rejects prompts over a conservative local size limit. Use a CLōD $0 sandbox key so billed models cannot run. If CLōD reports a human-check or free-allowance issue, stop; do not add a payment method or top up. Commercial use follows the underlying model provider's terms, so verify the Gemma license before commercial deployment. SambaNova was removed from the active path after its live API returned HTTP 402 requiring a payment method.

The dashboard exposes readiness booleans only. The coordinator refuses to run if any provider is missing or not explicitly confirmed. Cloudflare requests are capped locally at 10 per UTC day; each attempted audit reserves a slot before its provider request, including failed requests. Cloudflare uses the documented Workers Free model `@cf/zai-org/glm-4.7-flash`, not paid-only DeepSeek V4.1 Flash. The 10-call cap is a conservative local guard, not a meter of Cloudflare Neurons; monitor the Cloudflare usage dashboard and keep the account on Workers Free. Cloudflare documents 10,000 free Neurons per day and states that over-limit requests on Workers Free fail rather than being billed. It does not switch providers, retry against paid models, or execute code. It is rate-limited to three runs per five minutes. AI outputs remain untrusted proposals: positive reviews mean **ready for owner review only**. File writes, engineering task approval, commits, merges and deployments remain outside the coordinator and require their existing explicit owner gates.

Authenticated API routes: `GET /coordinator/status`, `GET /coordinator/history`, and `POST /coordinator` with a JSON body containing a `task` object (`domain`, `objective`, optional `context`, optional `evidence`). The dashboard is the preferred interface.


## Video gameplay research core (staged)

The isolated `video-research.mjs` and `video-research-session.mjs` modules provide bounded public-video metadata, caption/transcript extraction, timestamped frame sampling, structured gameplay observations and hypotheses, controlled-experiment proposals, original task drafts, and SHA-256 evidence fingerprints. Optional vision analysis requires explicit free-tier confirmation and has no paid fallback. This core is not yet exposed through the browser server or dashboard; integration is a separate validated step.


## Authenticated local browser bridge (Chrome/Edge)

The optional Manifest V3 extension connects either to the local E.V.O. service at `http://127.0.0.1:41739` or to the current Codespaces forwarded HTTPS origin for port 41739 (shown next to the pairing code in the dashboard). The extension requests permission for the exact Codespaces origin before connecting. It uses the browser's active authenticated YouTube tab; it never exports cookies, reads passwords, or automates sign-in. Pair it from the local E.V.O. dashboard using a one-use code (five-minute expiry), then enter that code in the extension popup. Pairing issues a 12-hour token scoped to the bounded `POST /video-research` frame-evidence route. Revoke all extension tokens from the dashboard at any time; restarting E.V.O. also invalidates in-memory tokens.

Capture is user-initiated, limited to six screenshots from the currently active YouTube watch tab, and requires the video to already be playing. The extension refuses platform verification challenges, tab switches, paused media, and missing video elements. It submits only resized JPEG frames, SHA-256 hashes, visible video URL/title and media timestamps. Close sensitive windows/notifications before capture because screenshots represent the visible tab. Optional vision-provider processing remains subject to ASTRION's configured free-tier confirmation and Guardian policy. Chrome/Edge desktop only; Chrome on Android does not support desktop extensions; use the separate Android MediaProjection companion there.
