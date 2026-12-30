# E.V.O. hosted operations — current capability and next gates

## Why this exists

ASTRION should not depend on a founder's laptop or an active Codespace for routine repository monitoring. This first hosted operations capability runs on GitHub-hosted runners and can be started manually or on a weekday schedule.

## Available in the current main branch

The **E.V.O. Hosted Repository Operations** workflow:

- runs on GitHub Actions, independently of any Codespace;
- inventories open pull requests and issues;
- checks the latest 30 GitHub Actions workflow runs and highlights unsuccessful runs;
- publishes a Markdown summary and JSON report as a seven-day artifact;
- uses the workflow's short-lived GitHub token with read-only repository, issue, pull-request and Actions permissions;
- does not require a personal access token, private key, Supabase secret, paid API, or local computer.

This is deterministic repository monitoring, not an LLM agent. It does not write to GitHub, merge pull requests, deploy software, access private third-party websites, or send messages. A scheduled GitHub Actions run is temporary compute, not a continuously running service.

## How to use it

After the pull request is merged:

1. Open the repository's Actions tab.
2. Select **E.V.O. Hosted Repository Operations**.
3. Choose **Run workflow** for an immediate report.
4. Open the completed run summary or download its artifact.

The workflow also runs on weekdays. GitHub may delay scheduled workflows during periods of high load.

## Independence roadmap

### Gate 1 — hosted repository monitoring

- [x] Implement bounded, read-only GitHub inventory.
- [x] Add deterministic tests with a mocked API.
- [x] Run from GitHub-hosted Actions without Codespaces.
- [x] Merge the hosted monitoring implementation into `main`.
- [x] Pass hosted reporter tests and ASTRION quality checks in CI.
- [ ] Trigger one real scheduled or manually dispatched report and verify its artifact.

### Gate 2 — autonomous engineering preparation

- [ ] Add a task planner that converts a founder-approved objective into a bounded task contract.
- [x] Add provider adapters for ChatGPT/OpenAI, Claude/Anthropic, DeepSeek and Qwen; keep credentials server-side.
- [x] Add optional independent action review with fail-closed behavior; reviewers cannot execute actions.
- [x] Pass mocked provider, reviewer, browser-agent, remote-worker and ASTRION quality tests.
- [ ] Configure approved provider credentials and verify one live planning call; no API call is made until explicitly authorized.
- [ ] Verify Claude as an enabled independent reviewer using approved credentials; the code supports this, but it is not yet live-verified.
- [ ] Add a multi-model engineering review workflow that challenges implementation and math, not only browser-action safety.
- [ ] Prepare branches and pull requests only; no auto-merge.

### Gate 3 — independent hosted worker

- [x] Establish GitHub-hosted Actions for read-only repository monitoring and one-shot public-page inspection.
- [ ] Choose and verify a durable queue-triggered hosted runtime; current queue polling still depends on the Codespaces control worker.
- [x] Implement service-role-only queue claims and a two-minute worker lease in Supabase.
- [x] Implement bounded retries for transient failures on idempotent read-only queue commands, lease recovery, dead-lettering, and service-role-only audit events (migration proposed; not yet applied).
- [ ] Verify the complete approval issuer and one-use approval-proof lifecycle end-to-end before enabling remote execution.
- [ ] Test tenant isolation and worker identity in a non-production environment.
- [ ] Deploy only after explicit founder approval.

### Gate 4 — controlled operations

- [ ] Read-only monitoring may run on a schedule.
- [ ] Code changes may be proposed in pull requests.
- [ ] Merging, production deployment, customer communication, external submissions, spending, and access to sensitive accounts remain founder-approved actions.

## Release rule

Do not describe E.V.O. as fully autonomous or always-on until the hosted worker, authenticated approval service, provider adapters, durable queue, security tests and recovery behavior are implemented and independently verified. Codespaces can remain an optional debugging environment, not a dependency for routine operation.


### Queue reliability implementation note (proposed)

The proposed migration `20261222200000_evo_queue_retries_and_audit.sql` adds three attempts by default, bounded exponential retry delays, two-minute lease recovery (read-only requeue only; unsafe in-flight commands fail closed), terminal dead-letter handling, and append-only operational events. A transactional PostgreSQL CI test now exercises retry scheduling, success completion, unsafe-command no-replay, lease recovery, dead-lettering and role permissions. The worker retries only transient failures for status, inspect and GitHub read commands. It does not retry navigation, AI planning, lifecycle changes, prepare or execute. This implementation is covered by CI once the PR is opened; it remains inactive in the live Supabase project until separately approved and applied.

The durable hosted queue consumer is still unresolved. GitHub Actions cron polling is not being introduced because a frequent schedule could consume included runner minutes without providing a true persistent worker. The next architecture decision must select an event-driven trigger/runtime, establish narrowly scoped credentials, and verify end-to-end one-use approval and audit behavior before deployment.


## Racing engineering handoff — 28 December 2026

- The hosted E.V.O. controller already polls the owner-scoped command queue on a best-effort five-minute schedule. Its live configuration and scheduled run were verified; the Codespace may be stopped, so this lane must not depend on waking Codespaces or consuming uncertain compute.
- The E.V.O. Live ASTRION Racing Proposal workflow now targets the active Racing source branch `feat/racing-ai-wet-traffic-braking`, accepts a bounded owner-supplied objective through the supervised dispatch command, and runs automatically when that branch receives a Racing source update.
- The hosted proposal lane checks exact source commit CI evidence, generates a bounded proposal, and requires independent model review. It preserves the proposal as an artifact only.
- The workflow retains read-only GitHub permissions. It does not write files, create branches or pull requests, commit, merge, publish, release or deploy. Code application remains behind the existing one-use owner approval and isolated workspace controls.
- No periodic model polling was added: repeated scheduled model calls without a new source revision would waste free-tier quotas and regenerate duplicate proposals. Source changes and explicit owner dispatches are the event triggers.
- Activation requires this integration PR to be reviewed and merged to `main`; until then the default-branch workflow continues to use its prior branch allowlist.


## Codespaces-independent engineering recovery and CONTINUUM — 30 December 2026

### Staged in draft PR #538

- [x] Port the hosted engineering executor, durable worker, isolated worktree, fixed regression suites and unprivileged network-isolated test sandbox into current mainline.
- [x] Add per-claim UUID lease fencing for heartbeat, release and task persistence; reject partial lease context rather than falling back to unfenced writes.
- [x] Add recovery supervision from the append-only task event chain and complete lease history; preserve prior evidence and quarantine ambiguous/corrupt recovery states.
- [x] Require a durable CONTINUUM session-start receipt and healthy GUARDIAN before a hosted engineering task can be claimed.
- [x] Add distinct append-only session events and a versioned performance-record ledger with measurement method, environment, resource use, limitations, evidence hash and independent-review fields.
- [x] Add the CONTINUUM challenge planner for the 1/3/6/12-hour progression. It blocks without a verified safe 28-minute baseline, measured affordability, continuous-runtime capability, checkpoint recovery and independent monitoring. It never starts a challenge or authorises spend.
- [x] Add PostgreSQL role/migration integration, recovery, sandbox, lease, ledger and challenge-policy tests to CI.

### Explicitly not activated

- The PR is draft and unmerged; no production code or database schema has been changed by it.
- The fencing/CONTINUUM migration is staged only. The live project still lacks the lease-token column/RPCs, CONTINUUM tables/RPCs, and DMP tables/RPCs observed during the 30 December inspection.
- The hosted engineering feature flag remains off. The worker requires the migration preflight, a separately healthy GUARDIAN process, and the approved DMP Guardian persistence/readiness path before it can claim a task.
- Production backup/isolated restore has not been independently verified. The existing encrypted restore test is a CI fixture, not a production backup.
- Codespaces usage visibility still returns HTTP 403. The hosted worker does not wake a blocked Codespace and no paid runner/provider fallback is authorised.
- Each hosted controller invocation is bounded to at most four minutes. Runner cost, provider spend, remaining quota, and active CPU time are not currently measured. No 1-hour endurance attempt is eligible, and separate scheduled invocations must never be combined into a continuous record.
- CI's synthetic CONTINUUM performance records are test fixtures only, not ASTRION achievements.

### Remaining release gates

1. Review the full migration against the current production schema, migration ledger, privileges, and rollback behavior.
2. Create an independent production backup and prove an isolated restore to an owner-controlled destination.
3. Verify the independent GUARDIAN/DMP audit process and the exact owner-approval lifecycle.
4. Obtain explicit founder approval before applying the migration or changing production variables.
5. After activation, run one low-risk owner-approved engineering task, verify its full lease/task/evidence chain, then independently review the result. Only then consider longer bounded operation or CONTINUUM challenges.
