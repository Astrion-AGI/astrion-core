import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { coordinateTask, createCoordinatorStore } from "./multi-ai-coordinator.mjs";

const required = [
  "ASTRION_GROQ_API_KEY",
  "ASTRION_OPENROUTER_API_KEY",
  "ASTRION_CLOD_API_KEY",
  "ASTRION_CLOUDFLARE_API_TOKEN",
  "ASTRION_CLOUDFLARE_ACCOUNT_ID"
];
const missing = required.filter((name) => !process.env[name]?.trim());
if (missing.length) {
  throw new Error("Four-provider smoke test blocked: missing configured credentials: " + missing.join(", "));
}
const confirmationNames = [
  "ASTRION_GROQ_FREE_TIER_CONFIRMED",
  "ASTRION_OPENROUTER_FREE_TIER_CONFIRMED",
  "ASTRION_CLOD_FREE_TIER_CONFIRMED",
  "ASTRION_CLOUDFLARE_FREE_TIER_CONFIRMED"
];
const unconfirmed = confirmationNames.filter((name) => process.env[name] !== "true");
if (unconfirmed.length) {
  throw new Error("Four-provider smoke test blocked: explicit free-tier confirmation is missing for " + unconfirmed.join(", "));
}

const tempDir = await mkdtemp(path.join(tmpdir(), "astrion-evo-four-provider-"));
const startedAt = Date.now();
try {
  const store = createCoordinatorStore({
    filePath: path.join(tempDir, "ledger.jsonl"),
    usagePath: path.join(tempDir, "clod-usage.jsonl"),
    cloudflareUsagePath: path.join(tempDir, "cloudflare-usage.jsonl")
  });
  const record = await coordinateTask({
    store,
    task: {
      domain: "racing",
      objective: "Plan a bounded investigation and proposed fix for the reported left/right touch-steering direction inversion in ASTRION Racing on the Samsung Galaxy A07. Identify the most useful source inspection and deterministic regression test; do not claim the cause is known or that code was changed.",
      context: "ASTRION Racing is an original Godot Android racing game. Existing work includes three AI opponents, race-position and lap HUD, deterministic whole-race simulation, bicycle vehicle dynamics and mobile visual optimization. The founder's first Galaxy A07 test reported left/right touch steering in the opposite direction. No source snapshot is attached to this connectivity test, so the exact cause and affected script are unknown. Preserve low-end Android performance, batch regression tests, avoid repeated APK installs, and require owner approval for code writes and release actions.",
      evidence: ["Founder phone-test observation: left/right triangle touch controls steer opposite to the expected direction.", "Target device: Samsung Galaxy A07; prefer deterministic headless regression coverage before another physical-device test."]
    }
  });
  const pendingByProvider = new Map((record.decision?.pendingProviders || []).map(item => [item.provider, item]));
  const workers = Object.entries(record.workers || {}).map(([role, worker]) => {
    const output = worker?.output;
    const pending = pendingByProvider.get(worker?.provider);
    return {
      role,
      provider: worker?.provider || "unknown",
      model: worker?.model || "unknown",
      status: worker?.status || (output ? "completed" : "pending"),
      responseValidated: Boolean(output && typeof output.summary === "string" && output.summary.length > 0),
      summary: typeof output?.summary === "string" ? output.summary : null,
      ...(pending ? { failureClass: pending.failureClass, statusCode: pending.statusCode, quotaExhausted: pending.quotaExhausted } : {})
    };
  });
  if (workers.length !== 4 || workers.some(worker => !worker.responseValidated)) {
    const diagnostics = {
      result: "INCOMPLETE",
      coordinatorStatus: record.status,
      workers,
      pendingProviders: record.decision?.pendingProviders || [],
      authority: record.authority
    };
    console.log(JSON.stringify(diagnostics, null, 2));
    throw new Error("Four-provider smoke test returned an incomplete provider panel; see per-provider diagnostics above.");
  }
  console.log(JSON.stringify({
    result: "PASS",
    durationMs: Date.now() - startedAt,
    status: record.status,
    plannerCompleteness: {
      complete: record.plannerCompleteness?.complete === true,
      missingFields: Array.isArray(record.plannerCompleteness?.missingFields)
        ? record.plannerCompleteness.missingFields.slice(0, 12)
        : []
    },
    workers,
    reviewDecisions: Object.fromEntries(
      Object.entries(record.workers).map(([role, worker]) => [role, {
        approvedForHumanReview: worker.output?.approvedForHumanReview === true,
        corrections: Array.isArray(worker.output?.corrections) ? worker.output.corrections.slice(0, 3) : [],
        recommendedNextSteps: Array.isArray(worker.output?.recommendedNextSteps) ? worker.output.recommendedNextSteps.slice(0, 3) : []
      }])
    ),
    authority: record.authority
  }, null, 2));
} catch (error) {
  console.error("Four-provider smoke test failed:", String(error?.message || error).slice(0, 500));
  process.exitCode = 1;
} finally {
  await rm(tempDir, { recursive: true, force: true });
}
