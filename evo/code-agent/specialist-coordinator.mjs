import { createHash } from "node:crypto";

export const SPECIALIST_SCHEMA_VERSION = 1;
export const SPECIALIST_ROLES = Object.freeze({
  coordinator: { provider: null, purpose: "synthesize findings and preserve disagreement" },
  security: { provider: "anthropic", purpose: "security, privacy, prompt-injection and trust-boundary review" },
  research: { provider: "gemini", purpose: "research alternatives, source quality and missing evidence" },
  architecture: { provider: "deepseek", purpose: "systems design, reliability and trade-off review" },
  challenger: { provider: "qwen", purpose: "challenge assumptions and derive adversarial tests" }
});
const MAX_CONTEXT_BYTES = 48_000;
const MAX_RESPONSE_BYTES = 12_000;
const MAX_TASK_BYTES = 4_000;
const DEFAULT_DEADLINE_MS = 20_000;

function canonical(value) {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.keys(value).sort().map(k => JSON.stringify(k) + ":" + canonical(value[k])).join(",") + "}";
  }
  return JSON.stringify(value);
}
function digest(value) { return createHash("sha256").update(canonical(value)).digest("hex"); }
function boundedText(value, max, label) {
  if (typeof value !== "string" || !value.trim() || Buffer.byteLength(value, "utf8") > max) {
    throw new TypeError(label + " is missing or exceeds its size limit.");
  }
  return value.trim();
}
function safeClone(value) { return JSON.parse(JSON.stringify(value)); }

export function buildSpecialistAssignments({ providerMap = {}, enabledRoles = ["security", "research", "architecture", "challenger"] } = {}) {
  if (!Array.isArray(enabledRoles) || enabledRoles.length > 4) throw new TypeError("At most four specialist roles may be enabled.");
  const seen = new Set();
  return enabledRoles.map(role => {
    if (!Object.hasOwn(SPECIALIST_ROLES, role) || role === "coordinator" || seen.has(role)) throw new TypeError("Unknown or duplicate specialist role.");
    seen.add(role);
    const provider = providerMap[role] ?? SPECIALIST_ROLES[role].provider;
    if (!["openai", "anthropic", "gemini", "deepseek", "qwen"].includes(provider)) throw new TypeError("Unsupported specialist provider.");
    return Object.freeze({ role, provider, purpose: SPECIALIST_ROLES[role].purpose });
  });
}

export function createSpecialistBrief({ taskId, objective, repository = null, baseRef = null, constraints = [], sources = [], context = {}, untrustedInputs = [] } = {}) {
  const id = boundedText(taskId, 80, "Task ID");
  const goal = boundedText(objective, 2_000, "Objective");
  const safeContext = safeClone(context);
  const safeConstraints = safeClone(constraints);
  const safeSources = safeClone(sources);
  const safeUntrusted = safeClone(untrustedInputs);
  const snapshot = { schemaVersion: SPECIALIST_SCHEMA_VERSION, taskId: id, objective: goal,
    repository, baseRef, constraints: safeConstraints, sources: safeSources,
    context: safeContext, untrustedInputs: safeUntrusted };
  if (Buffer.byteLength(canonical(snapshot), "utf8") > MAX_CONTEXT_BYTES) throw new TypeError("Specialist context exceeds 48 KB.");
  return Object.freeze({ ...snapshot, contextHash: digest(snapshot) });
}

function validateFinding(value, role) {
  let parsed = value;
  if (typeof value === "string") {
    if (Buffer.byteLength(value, "utf8") > MAX_RESPONSE_BYTES) throw new Error("Specialist response exceeded 12 KB.");
    parsed = JSON.parse(value);
  } else if (Buffer.byteLength(canonical(value), "utf8") > MAX_RESPONSE_BYTES) throw new Error("Specialist response exceeded 12 KB.");
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) ||
      !Array.isArray(parsed.findings) || !Array.isArray(parsed.disagreements) ||
      typeof parsed.confidence !== "number" || parsed.confidence < 0 || parsed.confidence > 1 ||
      typeof parsed.limitations !== "string") throw new Error("Specialist response schema is invalid.");
  return { role, findings: parsed.findings.slice(0, 12), disagreements: parsed.disagreements.slice(0, 12),
    evidenceNeeded: Array.isArray(parsed.evidenceNeeded) ? parsed.evidenceNeeded.slice(0, 12) : [],
    confidence: parsed.confidence, limitations: parsed.limitations.slice(0, 1000) };
}

async function runOne(assignment, brief, invoke, { timeoutMs, signal }) {
  const controller = new AbortController();
  const abort = () => controller.abort(signal?.reason);
  if (signal?.aborted) abort();
  else signal?.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(() => controller.abort(new Error("specialist deadline exceeded")), timeoutMs);
  try {
    const response = await Promise.race([
      Promise.resolve().then(() => invoke({ ...assignment, brief, signal: controller.signal,
        responseSchema: { findings: "array", disagreements: "array", evidenceNeeded: "array", confidence: "number 0..1", limitations: "string" } })),
      new Promise((_, reject) => controller.signal.addEventListener("abort", () =>
        reject(controller.signal.reason || new Error("specialist deadline exceeded")), { once: true }))
    ]);
    return { ...validateFinding(response, assignment.role), provider: assignment.provider, model: assignment.model || null, outcome: "success" };
  } catch (error) {
    return { role: assignment.role, provider: assignment.provider, model: assignment.model || null, outcome: controller.signal.aborted ? "timeout_or_cancelled" : "failed",
      error: String(error?.message || "provider failure").slice(0, 300) };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}

export async function runSpecialistReview({ brief, assignments, invokeSpecialist, signal,
  maxProviderCalls = 4, timeoutMs = DEFAULT_DEADLINE_MS, maxConcurrency = 4 } = {}) {
  if (!brief || brief.schemaVersion !== SPECIALIST_SCHEMA_VERSION || !/^[a-f0-9]{64}$/.test(brief.contextHash || "")) throw new TypeError("A versioned, hashed specialist brief is required.");
  if (digest(Object.fromEntries(Object.entries(brief).filter(([k]) => k !== "contextHash"))) !== brief.contextHash) throw new Error("Specialist brief hash mismatch.");
  if (typeof invokeSpecialist !== "function") throw new TypeError("A specialist provider adapter is required.");
  if (!Array.isArray(assignments) || assignments.length > 4 || assignments.length > maxProviderCalls) throw new Error("Per-task provider-call budget exceeded.");
  if (!Number.isInteger(maxConcurrency) || maxConcurrency < 1 || maxConcurrency > 4) throw new TypeError("Invalid specialist concurrency limit.");
  if (!Number.isInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 60_000) throw new TypeError("Invalid specialist deadline.");
  const queue = [...assignments];
  const outcomes = [];
  const workers = Array.from({ length: Math.min(maxConcurrency, queue.length) }, async () => {
    while (queue.length && !signal?.aborted) {
      const assignment = queue.shift();
      outcomes.push(await runOne(assignment, brief, invokeSpecialist, { timeoutMs, signal }));
    }
  });
  await Promise.all(workers);
  const ordered = assignments.map(a => outcomes.find(o => o.role === a.role) || ({
    role: a.role, provider: a.provider, outcome: "cancelled", error: "Run cancelled before this specialist started."
  }));
  const successful = ordered.filter(x => x.outcome === "success");
  const failed = ordered.filter(x => x.outcome !== "success");
  const disagreement = successful.flatMap(x => x.disagreements.map(item => ({ role: x.role, item })));
  const run = {
    schemaVersion: SPECIALIST_SCHEMA_VERSION, taskId: brief.taskId, contextHash: brief.contextHash,
    assignments: assignments.map(({ role, provider }) => ({ role, provider })),
    outcomes: ordered, successfulCount: successful.length, failedCount: failed.length,
    disagreements: disagreement, evidenceNeeded: successful.flatMap(x => x.evidenceNeeded),
    synthesisInput: successful.map(({ role, provider, findings, confidence, limitations }) =>
      ({ role, provider, findings, confidence, limitations })),
    replayable: false
  };
  run.runHash = digest(run);
  return Object.freeze(run);
}

export function buildSpecialistSynthesis({ run, synthesis }) {
  if (!run || !/^[a-f0-9]{64}$/.test(run.runHash || "")) throw new TypeError("A completed specialist run is required.");
  if (!synthesis || typeof synthesis !== "object" || !Array.isArray(synthesis.findings) ||
      !Array.isArray(synthesis.disagreements) || !Array.isArray(synthesis.evidenceNeeded) ||
      typeof synthesis.recommendedNextStep !== "string" || typeof synthesis.confidence !== "number" ||
      synthesis.confidence < 0 || synthesis.confidence > 1 || typeof synthesis.limitations !== "string") {
    throw new TypeError("Coordinator synthesis schema is invalid.");
  }
  return Object.freeze({ schemaVersion: SPECIALIST_SCHEMA_VERSION, taskId: run.taskId, runHash: run.runHash,
    findings: synthesis.findings.slice(0, 20), disagreements: [...run.disagreements, ...synthesis.disagreements].slice(0, 30),
    evidenceNeeded: [...run.evidenceNeeded, ...synthesis.evidenceNeeded].slice(0, 30),
    recommendedNextStep: synthesis.recommendedNextStep.slice(0, 1000),
    confidence: synthesis.confidence, limitations: synthesis.limitations.slice(0, 2000),
    authority: "advisory_only", mayAuthorizeWrites: false, mayCertifyCompletion: false });
}

export const SPECIALIST_LIMITS = Object.freeze({ maxContextBytes: MAX_CONTEXT_BYTES, maxResponseBytes: MAX_RESPONSE_BYTES,
  maxTaskBytes: MAX_TASK_BYTES, maxProviderCalls: 4, maxConcurrency: 4, defaultDeadlineMs: DEFAULT_DEADLINE_MS });
