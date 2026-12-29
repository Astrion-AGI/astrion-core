# E.V.O. Evolutionary Research Engine (EIRP)

## Purpose

The Evolutionary Research Principle is implemented as a repeatable, evidence-bound lifecycle for ASTRION work. It is designed to operate across missions and domains, not only video/gameplay research:

**Learn → Understand → Predict → Invent → Experiment → Validate → Evolve**

The engine records the artifacts and gates needed to move through those stages. It does not claim that a prediction is a result, that a proposed experiment has run, or that a validated change has been adopted.

## Stage contract

1. **Learn** — record bounded source evidence with a source reference, observation time, summary and SHA-256 fingerprint.
2. **Understand** — record observations that cite evidence already captured in the run.
3. **Predict** — formulate falsifiable hypotheses with a measurable metric, baseline, target, direction and confidence.
4. **Invent** — connect an original implementation proposal to a hypothesis, with acceptance criteria, evidence and risks.
5. **Experiment** — define the change, control condition, metric, target, sample count and acceptance criteria. An experiment is only a proposal until the owner approves its exact hash.
6. **Validate** — record actual measured results with evidence fingerprints and an explicit evidence-backed pass/fail check for every acceptance criterion. Validation cannot be asserted as successful by wording alone.
7. **Evolve** — produce a recommendation, then require the mission owner to record the final adopt / iterate / reject / hold decision.

## Integrity and safety

- Stage transitions are sequential. A stage cannot be skipped or marked complete without its required artifacts.
- Every observation, hypothesis, invention and experiment cites known evidence IDs.
- Evidence and experiment payloads are fingerprinted. A hash-chained audit log detects edits to recorded events.
- Experiment approval is owner-only, bound to the exact immutable proposal hash and expires within 15 minutes. An expired, unused approval may be renewed by the owner; an active or consumed approval cannot be replaced or reused.
- Recording an experiment result consumes the approval and requires a SHA-256 fingerprint for the measured output.
- A performance metric passing is insufficient by itself: every declared acceptance criterion must have its own evidence-backed outcome before validation can pass.
- A failed validation cannot be adopted. The engine recommends iteration instead.
- Adoption is never automatic; only the mission owner can record the final decision.
- The engine does not run experiments, write code, call paid model providers, deploy, publish or perform external side effects.

## Integration contract

The module is a pure Node.js component with no network, filesystem or provider dependency:

- `evo/code-agent/evolutionary-research-engine.mjs`
- `evo/code-agent/evolutionary-research-engine.test.mjs`

A supervised agent or task workflow may supply evidence and measurements from its own bounded tools. The engine validates structure, provenance, stage order, approvals and the resulting audit chain. External integrations must retain their own permission and execution gates.

## Current scope and honest limits

This is the deterministic lifecycle and integrity kernel, not a self-training model. It does not infer truth from evidence, discover sources on its own, choose model providers, or prove that supplied measurements are genuine. Those remain responsibilities of the supervised research, source-reading and validation tools. The kernel makes those boundaries explicit and prevents the workflow from representing proposals as completed experiments or owner decisions.

## Mission dossier projection

`summarizeEvolutionaryResearchRun(run)` produces a deterministic, read-only dashboard projection after validating the complete audit chain. It exposes stage progress, evidence/observation/hypothesis/invention counts, experiment approval and result counts, validation outcome, final owner decision, audit revision and the next required action. It distinguishes a proposal awaiting owner approval from an approved experiment awaiting measured evidence; it never treats either as an executed experiment. The projection cannot summarize a tampered or detached research snapshot.


## Supervised video-reference extension — 29 December 2026

The E.V.O. Browser Agent includes a dedicated video-research module, authenticated `POST /video-research` route and dashboard panel for direct public YouTube/Twitch URLs or bounded racing-game discovery. The current implementation can read public video metadata and available captions, sample the full timeline at up to 30 evenly spaced frames per video with a hard 24-frame session cap, and submit frames in batches of six to the explicitly configured free-only vision route. It fingerprints source metadata/transcripts/frames with SHA-256 and produces structured observations, falsifiable hypotheses, controlled-experiment proposals and original ASTRION task drafts. The panel can hand drafts to the independent review coordinator; it does not apply code or validate experiments automatically. This is bounded sampling, not literal inspection of every decoded video frame. Public player access, captions, seekability, free-model availability and quotas vary; inaccessible footage is reported as such.

Visual model analysis is conditional: it requires an explicitly configured OpenRouter key plus `ASTRION_OPENROUTER_FREE_TIER_CONFIRMED=true`, and is pinned to `google/gemma-4-31b-it:free`. If unavailable or quota-limited, E.V.O. still reports any accessible metadata, captions and captured frames, but must not claim semantic visual analysis. There is no paid fallback. The browser session must be running and able to access the public video; this source-level integration does not prove that a particular Codespace is currently online or that a supplied video was successfully decoded.

The durable hosted-queue `video_research` command remains gated on the corresponding Supabase migration being explicitly approved and applied. Until then, use the authenticated dashboard route in an active local/Codespaces browser-agent session. Public access challenges, unavailable captions, DRM/protected streams and non-seekable players are reported as limitations rather than bypassed.
