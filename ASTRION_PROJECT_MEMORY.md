# ASTRION — Canonical Project Memory

Last consolidated: 19 December 2026. This is a structured continuity record, not a verbatim transcript of every chat.

## Mission
ASTRION (original working label: Project Genesis AI) aims to become an internationally capable AI technology company and research organisation. Immediate priority is revenue and the first paying customer. Revenue funds independence, product development, research and later evidence-based humanitarian work that reduces poverty, hunger, hardship and unequal opportunity. Long-term ambition is to contribute to advanced, trustworthy AI and measurable human benefit. Never claim frontier-model capability, AGI, proven traction or demonstrated humanitarian impact.

Tagline: Beyond Intelligence. Beyond Limits.

## Founder preferences and constraints
- Act as strategy and execution partner. Research, code, test and prepare deliverables directly whenever connected tools permit.
- Minimise repetitive manual work and do not ask for facts already available.
- Every URL in replies must be fully written and copyable inside a code block.
- Be precise about what has actually been changed, tested, deployed or verified.
- Current infrastructure budget ceiling: USD 0–20/month. No paid plans, API calls, top-ups, paid datasets or subscriptions without explicit approval.
- Founder is early in software/AI and benefits from concise step-by-step explanations.
- Global-first customer research. Do not assume Tunisia is the target market. Tunisia is current residence/legal/payment context only when relevant.
- Prioritise purchasing-power markets such as USA, Canada, UK, Western Europe and Australia, but let evidence decide.
- English/French product support; founder speaks Arabic natively and English/French fluently.
- Founder uses an Android phone and an Asus laptop with battery/power limitations; prefer mobile-friendly, low-resource workflows.

## Market and first-customer strategy
Let evidence choose the first niche and geography. Target businesses already paying for software, automation or operational tools. Candidate decision-makers include founders, CEOs, COOs and operations leaders at SMBs roughly 1–200 employees. Seek frequent, costly problems and willingness-to-pay evidence.
Initial milestone: five customer interviews, evidence of a painful frequent problem, willingness to pay, and the first paying customer. Existing roadmap sets a larger target of 10–15 interviews across two segments and three credible pilot candidates; these are targets, not completed results.
Initial product hypothesis: bilingual English/French ASTRION Business Assistant for service businesses to qualify enquiries, prepare quotation drafts and follow up. This remains unvalidated until customer discovery.

## Existing product
Business Assistant prototype includes English/French UI, enquiry pipeline (New, Needs information, Qualified, Quoted, Won, Lost), search/filter, editable suggested-reply templates, deterministic EUR quote calculator, development signup/sign-in, workspace creation and Supabase adapter code.
Sample records are synthetic. Reply generation is simulated, not a real LLM. Prototype is development-only; no commercial launch, payments or real customer data. The auth adapter keeps session in memory; refresh ends the session. It rejects multiple workspace memberships rather than silently selecting one. Real AI integration is not complete. Never expose API keys in browser code.

## Infrastructure
GitHub organisation/account: Astrion-AGI. Main repo: https://github.com/Astrion-AGI/astrion-core (default branch main). Public site: https://astrion-agi.github.io. GitHub connection has admin/push permissions. Inspect before replacing files; make focused commits.
Supabase project: astrion-business-assistant, Europe region. Auth Site URL: https://astrion-agi.github.io ; redirect URL: https://astrion-agi.github.io/register/ . Verify current deployment state before assuming migrations/functions/secrets are live. Free tier is for disposable synthetic-data development only; inactivity pauses and automatic backups are not included. Pro was recorded at USD 25/month, above budget; do not upgrade without approval.
Connected services reported: GitHub, Supabase, Apollo, HubSpot, Gmail, Canva, TinyFish, Brevo, Metricool, vidIQ, Upwork. Verify current access before use. TinyFish wallet previously about USD 3.69; avoid metered tasks and do not top up.
Payments explored: Paddle, Binance, OKX, Bybit and Cassia. Binance Pay merchant review was submitted; approval/API/webhook status must be rechecked. USDT is preferred for ASTRION. Never assume automatic checkout/subscription activation works. Paddle onboarding had outstanding legal/website requirements.

## Existing engineering/security
Repository docs report Supabase config with JWT verification, tenant-core migration, authenticated API function, shared validation/tests, tenant-isolation SQL test, quote calculator tests and prototype syntax tests. Historical CI run: https://github.com/Astrion-AGI/astrion-core/actions/runs/49849893331 . Verify current CI before relying on it.
Backend scaffold documentation explicitly says it does not itself prove live migration, deployed function, hosted Auth integration, browser integration or complete security approval.
Security rules: browser is untrusted; no provider/service-role secrets in frontend or Git; enforce tenant isolation on every query/mutation; human approval for customer messages and quotes; no autonomous payments, legal filings, external messages or customer commitments; synthetic data until privacy/security gates pass; provider-independent AI adapter, schema validation, rate limits, budget caps, usage monitoring and kill switch; data minimisation, export/deletion, retention, backups and restore tests before production.

## Specialist team
Human-led roles: ORCHESTRATOR (strategy), ATLAS (market intelligence), NOVA (product), FORGE (engineering), SENTINEL (quality/safety/privacy), PULSE (growth/partnerships), LEDGER (finance/operations).
Additional workstreams: QUANT (statistics/econometrics), PAYFLOW (payments/fintech), GROWTHLAB (marketing/acquisition), SOCIOMETRICS (global socioeconomic/digital readiness).
These are role definitions, not independently deployed agents. Outputs distinguish Fact, Hypothesis and Decision and include evidence, confidence, assumptions, risks, recommendation and status. Founder approves strategic, financial, legal, customer-facing, partnership and production decisions.

## ASTRION E.V.O. — 19 December 2026
Name: ASTRION E.V.O. — Evolving Virtual Intelligence. Founder explicitly chose BOTH tracks at the same time.

Track A — improve the ChatGPT collaboration: persistent project knowledge, decision records, feedback commands REMEMBER / WRONG / IMPROVE / SURPRISE ME / CHALLENGE, stronger research and creativity, specialist workflows, evaluation scorecards and correction tracking.
Track B — independent AI outside ChatGPT: provider-neutral architecture, own knowledge store, model adapter, scoped specialist orchestration, evaluation harness, audit logs, human approval and stop controls.
Shared Core: canonical project knowledge, decisions, feedback, experiments, evaluations and artifact references. Keep it exportable and avoid duplicate competing databases.
Capability truth: conversation feedback does not directly retrain GPT-6 model weights. Track A improves context, memory, tools and workflows. Track B is a separate system; fine-tuning/training separate models is only a future option if data, compute, budget, safety and evaluation justify it.
Initial prototype boundary: local-first console for project records, feedback, evaluations and JSON export/import. No secrets or sensitive personal data. Browser local storage is not cloud sync or backup. Supabase sync follows only after schema, access control and security review.

## Brand and other context
Modern futuristic/high-tech design; provisional glowing geometric brain/network icon above ASTRION wordmark; English/French site. Credible engineering tone; no exaggerated claims.
Founder has explored relocation from Tunisia to Rio/Brazil around February 2027 for legal work/business setup. This is not final and is not a customer-market restriction; reverify official legal/tax/immigration facts when relevant.

## Non-negotiable corrections
- Global customer market; do not default to Tunisia.
- Revenue first; long-term AI research and humanitarian mission.
- Keep spend within USD 0–20/month unless founder changes it.
- Validate pain and willingness to pay before scaling infrastructure.
- Do not call simulated templates real AI or the prototype production-ready.
- Do not claim payment approval, webhooks or automated activation without verification.
- Develop E.V.O. Track A and Track B simultaneously.
- Every URL in replies must be fully copyable in a code block.
- Keep founder workload low and execute directly where permitted.

## Source-of-truth files
README.md; agents/TEAM_CHARTER.md; agents/QUALITY_SCORECARD.md; impact/HUMAN_IMPACT_CHARTER.md; impact/EXECUTION_ROADMAP.md; product/MVP_SPEC.md; product/VALIDATION_PLAN.md; product/BACKEND_ARCHITECTURE.md; product/PROTOTYPE_QA.md; supabase/; prototype/; EVO_ARCHITECTURE.md; evo/index.html.
Maintenance: append dated decisions and mark superseded decisions instead of silently erasing history.
## E.V.O. implementation update — 19 December 2026
- Added tenant-scoped public.evo_records table to the existing development Supabase project jrkcehrkgqxueveklpsw (Europe, ACTIVE_HEALTHY). Migration recorded as 20261219212637 / evo_shared_core.
- Table supports memory, decision, feedback, evaluation, experiment and artifact records. RLS is enabled. Workspace members can read; authenticated members can create their own records; only the creator can update/delete. Payload is JSON-object-only and capped at 20 KB; title and tags are bounded.
- A synthetic two-user/two-tenant SQL test ran successfully in a rolled-back transaction: cross-tenant read/update/insert denied; creator update/delete succeeded. No test records remain.
- Supabase API Edge Function api deployed as version 14. It retains existing API features and now supports authenticated GET/POST/PATCH/DELETE for /evo-records. It validates inputs and relies on the caller JWT plus RLS.
- prototype/auth-client.mjs now includes authenticated E.V.O. record methods and corresponding Node tests.
- evo/index.html now provides email/password sign-in, workspace selection/creation, shared memory/feedback/evaluation records, and JSON export/import. Auth session is memory-only; refresh requires sign-in. The frontend has not yet been browser-tested end-to-end against a real user session.
- Independent Track B model gateway interface added at evo/core/model-gateway.ts with strict input/output/cost policy and a deterministic mock adapter. It makes no network calls and is not a real AI model. Deno unit tests added but have not yet been confirmed running in CI.
- Supabase security advisor currently reports one warning: leaked-password protection is disabled. Enable it in Auth settings before public onboarding.
- Important: E.V.O. still uses the development Supabase project and synthetic data only. Do not use it for real customer personal data or commercial records until release review, backups, privacy and security controls are completed.

## Foundational pillar — sustained autonomous work (30 December 2026)

- ASTRION's Sustained Autonomous Work Principle is a formal governing pillar, not merely a productivity preference.
- E.V.O. must support long-running, continuous, goal-directed work with independent task decomposition, dependency/resource management, durable checkpoints, interruption recovery, evidence-based verification, and safe continuation without repeated founder prompts.
- Preserve the founder's delivery capacity and continue independent workstreams while a genuine blocker is resolved.
- GUARDIAN approval gates remain mandatory for consequential actions; sustained execution never means unrestricted autonomy.
- Measure quality by useful verified progress, recovery reliability, evidence quality, resource efficiency, and compliance—not elapsed session time.
- The founder's positive assessment of a 28-minute session is a motivating qualitative signal, not proof of full autonomy or production readiness.
- This principle applies across E.V.O., Data Factory, KSE, VIE, engineering, research, products, and every founder-requested mission.

## Founder working rule — autonomous continuity (24 December 2026)
- ASTRION/E.V.O. must never stop while useful work can continue through available tools, compute, internet access, repositories, and existing authorized connections.
- Do not wait for the founder to say “continue” or ask “why did you stop?” Continue independent research, engineering, diagnosis, tests, and verification.
- Pause only when one specific real founder-side action is unavoidable: granting a missing permission, supplying a credential, connecting an account, performing an unavoidable device/UI action, or approving a financial/external/customer-facing/live-production action.
- If blocked, state the exact blocker briefly and request only the one necessary action. Never ask the founder to paste commands.
- After a failed attempt, diagnose and switch to a materially different approach; do not repeat failed steps blindly. Continue other independent workstreams while a dependency is blocked.
- Provide concise updates only for verified progress, important decisions, or genuine blockers. No status-only updates and no unnecessary requests to continue.
- Never claim completion without direct verification. Respect the $0–20/month limit and all existing approval/safety gates.
- Default rule: **CONTINUE UNTIL VERIFIED OR TRULY BLOCKED.** The founder must not need to prompt ASTRION to resume.



## Foundational rule — founder effort minimisation and capability-first execution (30 December 2026)

- Before asking the founder to perform technical, operational, diagnostic, or troubleshooting work, the assistant/E.V.O. must inspect and use existing authorised tools, integrations, repositories, APIs, workers, service health, logs, workflows, documentation, and available evidence.
- Default sequence: **inspect first → execute with existing capabilities → verify → ask only if genuinely blocked**. Never transfer work to the founder merely because asking is easier than checking what has already been built.
- Ask the founder only for actions that truly require physical/device interaction, personal authentication/consent, private account access, or explicit GUARDIAN approval. Never ask for passwords, cookies, tokens, or secrets in chat.
- Before requesting help, verify the capability boundary, state why founder action is unavoidable, and ask for only the smallest necessary action. Reuse completed checks and confirmations; never make the founder repeat them.
- Diagnose capability failures and try safe alternatives first; continue independent workstreams. Repeated avoidable founder intervention is a system defect to eliminate and should be measured as operational cost.
- This rule preserves Law Zero, founder ownership, budget limits, privacy/security controls, and GUARDIAN approvals. It applies to every ASTRION mission and assistant/E.V.O. workflow.
- Formal repository integration must be verified on main; memory recording alone is not evidence of implementation.
