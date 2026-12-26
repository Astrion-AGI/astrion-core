import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { coordinateTask, createCoordinatorStore } from "./multi-ai-coordinator.mjs";

const required = [
  "ASTRION_GROQ_API_KEY",
  "ASTRION_OPENROUTER_API_KEY",
  "ASTRION_SAMBANOVA_API_KEY",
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
  "ASTRION_SAMBANOVA_FREE_TIER_CONFIRMED",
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
    usagePath: path.join(tempDir, "sambanova-usage.jsonl"),
    cloudflareUsagePath: path.join(tempDir, "cloudflare-usage.jsonl")
  });
  const record = await coordinateTask({
    store,
    task: {
      domain: "research",
      objective: "Synthetic integration check: assess whether ASTRION can safely use a four-provider AI review pipeline. Do not execute tasks, modify files, contact external parties, or make purchases.",
      context: "This is a provider connectivity and response-validation test only. Use no external evidence. Clearly state any unknowns."
    }
  });
  const workers = Object.entries(record.workers).map(([role, worker]) => ({
    role,
    provider: worker.provider,
    model: worker.model,
    responseValidated: Boolean(worker.output && typeof worker.output.summary === "string" && worker.output.summary.length > 0),
    summary: worker.output.summary
  }));
  if (workers.length !== 4 || workers.some((worker) => !worker.responseValidated)) {
    throw new Error("Four-provider smoke test returned an incomplete or invalid provider response set.");
  }
  console.log(JSON.stringify({
    result: "PASS",
    durationMs: Date.now() - startedAt,
    status: record.status,
    workers,
    authority: record.authority
  }, null, 2));
} catch (error) {
  console.error("Four-provider smoke test failed:", String(error?.message || error).slice(0, 500));
  process.exitCode = 1;
} finally {
  await rm(tempDir, { recursive: true, force: true });
}
