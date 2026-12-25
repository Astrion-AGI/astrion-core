import { appendFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const DEFAULT_MAX_AGE_MS = 25 * 60 * 1000;
const MAX_ACTIVE_AGE_MS = 12 * 60 * 1000;
const REPO = /^[A-Za-z0-9_.-]+\\/[A-Za-z0-9_.-]+$/;
const REF = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,199}$/;

function validRef(value) {
  return typeof value === "string" && REF.test(value) &&
    !value.includes("..") && !value.includes("//") && !value.endsWith("/");
}

function timestamp(value) {
  const parsed = typeof value === "string" ? Date.parse(value) : NaN;
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Pure health policy. It never claims work or reads/writes task data.
 * A disabled worker is reported as disabled, not healthy.
 */
export function evaluateHostedEngineeringHealth({
  enabled,
  runs,
  now = Date.now(),
  maxAgeMs = DEFAULT_MAX_AGE_MS,
  activeAgeMs = MAX_ACTIVE_AGE_MS
} = {}) {
  if (enabled !== true) {
    return { status: "disabled", healthy: true, shouldAlert: false, message: "Hosted engineering is intentionally disabled." };
  }
  if (!Array.isArray(runs)) {
    return { status: "unknown", healthy: false, shouldAlert: true, reason: "invalid_run_history", message: "Worker run history could not be read." };
  }
  const latest = runs[0];
  if (!latest) {
    return { status: "never_ran", healthy: false, shouldAlert: true, reason: "no_worker_runs", message: "Hosted engineering is enabled but no worker invocation has been recorded." };
  }
  const runStatus = String(latest.status || "");
  const conclusion = latest.conclusion == null ? null : String(latest.conclusion);
  const referenceTime = timestamp(runStatus === "completed" ? latest.completed_at : (latest.run_started_at || latest.created_at));
  if (referenceTime === null || !Number.isFinite(now)) {
    return { status: "unknown", healthy: false, shouldAlert: true, reason: "invalid_run_timestamp", message: "Latest worker invocation has no trustworthy timestamp." };
  }
  const ageMs = Math.max(0, now - referenceTime);
  if (runStatus === "completed") {
    if (conclusion !== "success") {
      return {
        status: "failed", healthy: false, shouldAlert: true,
        reason: "worker_" + (conclusion || "incomplete"),
        runId: Number.isSafeInteger(latest.id) ? latest.id : null,
        ageMs,
        message: "Latest hosted engineering invocation did not succeed (" + (conclusion || "unknown") + ")."
      };
    }
    if (ageMs > maxAgeMs) {
      return {
        status: "stale", healthy: false, shouldAlert: true, reason: "worker_run_stale",
        runId: Number.isSafeInteger(latest.id) ? latest.id : null, ageMs,
        message: "No successful hosted engineering invocation has completed within the freshness window."
      };
    }
    return {
      status: "healthy", healthy: true, shouldAlert: false,
      runId: Number.isSafeInteger(latest.id) ? latest.id : null, ageMs,
      message: "Latest hosted engineering invocation completed successfully."
    };
  }
  if (runStatus === "queued" || runStatus === "in_progress") {
    if (ageMs > activeAgeMs) {
      return {
        status: "stale", healthy: false, shouldAlert: true, reason: "worker_invocation_stuck",
        runId: Number.isSafeInteger(latest.id) ? latest.id : null, ageMs,
        message: "Latest hosted engineering invocation has remained active beyond its expected runtime."
      };
    }
    return {
      status: "running", healthy: true, shouldAlert: false,
      runId: Number.isSafeInteger(latest.id) ? latest.id : null, ageMs,
      message: "A hosted engineering invocation is currently active."
    };
  }
  return {
    status: "unknown", healthy: false, shouldAlert: true, reason: "unknown_worker_status",
    runId: Number.isSafeInteger(latest.id) ? latest.id : null, ageMs,
    message: "Latest hosted engineering invocation has an unrecognized status."
  };
}

export function formatHostedEngineeringHealthSummary(result) {
  const status = ["disabled", "healthy", "running", "never_ran", "failed", "stale", "unknown"].includes(result?.status)
    ? result.status
    : "unknown";
  const message = typeof result?.message === "string" ? result.message.slice(0, 300) : "Health status unavailable.";
  const runLine = Number.isSafeInteger(result?.runId) ? "\\n\\nWorker run: " + result.runId : "";
  return "## E.V.O. Hosted Engineering Health\\n\\nStatus: **" + status + "**\\n\\n" + message + runLine + "\\n";
}

export async function fetchHostedEngineeringHealth({
  repository,
  token,
  enabled,
  ref = "main",
  fetchImpl = fetch,
  now = Date.now()
} = {}) {
  if (enabled !== true) return evaluateHostedEngineeringHealth({ enabled: false, now });
  if (typeof repository !== "string" || !REPO.test(repository) ||
      typeof token !== "string" || !token.trim() ||
      !validRef(ref) || typeof fetchImpl !== "function") {
    return evaluateHostedEngineeringHealth({ enabled: true, runs: null, now });
  }
  const url = "https://api.github.com/repos/" + repository +
    "/actions/workflows/evo-hosted-engineering-worker.yml/runs?branch=" +
    encodeURIComponent(ref) + "&per_page=1";
  let response;
  try {
    response = await fetchImpl(url, {
      headers: {
        accept: "application/vnd.github+json",
        authorization: "Bearer " + token.trim(),
        "x-github-api-version": "2022-11-28"
      },
      signal: AbortSignal.timeout(10_000)
    });
  } catch {
    return {
      status: "unknown", healthy: false, shouldAlert: true,
      reason: "github_api_unreachable",
      message: "GitHub Actions run history could not be reached."
    };
  }
  if (!response.ok) {
    return {
      status: "unknown", healthy: false, shouldAlert: true,
      reason: "github_api_http_" + response.status,
      message: "GitHub Actions run history returned HTTP " + response.status + "."
    };
  }
  let payload;
  try { payload = await response.json(); } catch {
    return evaluateHostedEngineeringHealth({ enabled: true, runs: null, now });
  }
  return evaluateHostedEngineeringHealth({ enabled: true, runs: payload.workflow_runs, now });
}

const isMain = process.argv[1] &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (isMain) {
  const enabled = process.env.ASTRION_EVO_HOSTED_ENGINEERING_ENABLED === "true";
  const result = await fetchHostedEngineeringHealth({
    repository: process.env.GITHUB_REPOSITORY,
    token: process.env.GITHUB_TOKEN,
    enabled,
    ref: process.env.GITHUB_REF_NAME || "main"
  });
  process.stdout.write(JSON.stringify(result) + "\\n");
  if (process.env.GITHUB_STEP_SUMMARY) {
    try { appendFileSync(process.env.GITHUB_STEP_SUMMARY, formatHostedEngineeringHealthSummary(result), { encoding: "utf8" }); }
    catch { process.stderr.write("E.V.O. health summary could not be written.\\n"); }
  }
  if (!result.healthy) process.exitCode = 1;
}

export const HOSTED_ENGINEERING_HEALTH_POLICY = Object.freeze({
  readOnly: true,
  claimsTasks: false,
  changesTaskState: false,
  requiresModelProvider: false,
  disabledByDefault: true,
  freshnessWindowMs: DEFAULT_MAX_AGE_MS,
  activeInvocationWindowMs: MAX_ACTIVE_AGE_MS
});
