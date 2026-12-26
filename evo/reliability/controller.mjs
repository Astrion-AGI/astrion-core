const MAX_GOAL_LENGTH = 2000;
const MAX_STRATEGY_LENGTH = 300;
const MAX_ATTEMPTS = 8;

function requiredText(value, name, max) {
  if (typeof value !== "string" || !value.trim() || value.length > max) {
    throw new TypeError(`${name} must be a non-empty string of at most ${max} characters.`);
  }
  return value.trim();
}

export function createReliabilityState({ goal, constraints = [], maxAttempts = 5 } = {}) {
  const normalizedGoal = requiredText(goal, "goal", MAX_GOAL_LENGTH);
  if (!Array.isArray(constraints) || constraints.some(item => typeof item !== "string" || !item.trim())) {
    throw new TypeError("constraints must be an array of non-empty strings.");
  }
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > MAX_ATTEMPTS) {
    throw new RangeError(`maxAttempts must be an integer from 1 to ${MAX_ATTEMPTS}.`);
  }
  return Object.freeze({
    goal: normalizedGoal,
    constraints: Object.freeze(constraints.map(item => item.trim())),
    maxAttempts,
    attempts: Object.freeze([]),
    status: "active"
  });
}

export function recordAttempt(state, { strategy, outcome, evidence = null, note = "" } = {}) {
  assertActiveState(state);
  const strategyKey = requiredText(strategy, "strategy", MAX_STRATEGY_LENGTH).toLowerCase().replace(/\\s+/g, " ");
  if (!["failed", "blocked", "succeeded"].includes(outcome)) {
    throw new TypeError("outcome must be failed, blocked, or succeeded.");
  }
  if (typeof note !== "string" || note.length > 1000) throw new TypeError("note must be a string of at most 1000 characters.");
  if (outcome === "succeeded" && !isVerifiableEvidence(evidence)) {
    throw new Error("A successful attempt requires verifiable evidence: verified=true, an artifact reference, and at least one check.");
  }

  const attempts = [...state.attempts, Object.freeze({
    strategy: strategyKey,
    outcome,
    note: note.trim(),
    evidence: evidence ? Object.freeze({ ...evidence, checks: Object.freeze([...evidence.checks]) }) : null
  })];
  const repeated = attempts.filter(item => item.strategy === strategyKey && item.outcome !== "succeeded").length;
  let status = "active";
  let directive = "continue";
  if (outcome === "succeeded") {
    status = "completed";
    directive = "report_verified_result";
  } else if (outcome === "blocked") {
    status = "blocked";
    directive = "report_concrete_blocker";
  } else if (attempts.length >= state.maxAttempts) {
    status = "blocked";
    directive = "stop_attempt_limit";
  } else if (repeated >= 2) {
    directive = "change_strategy";
  } else if (attempts.length >= 2 && attempts.at(-1).strategy === attempts.at(-2).strategy) {
    directive = "change_strategy";
  }

  return Object.freeze({
    ...state,
    attempts: Object.freeze(attempts),
    status,
    directive
  });
}

export function validateCompletion({ goal, result, evidence } = {}) {
  const normalizedGoal = requiredText(goal, "goal", MAX_GOAL_LENGTH);
  const normalizedResult = requiredText(result, "result", 2000);
  if (!isVerifiableEvidence(evidence)) {
    return Object.freeze({
      complete: false,
      status: "unverified",
      reason: "Completion is not established: provide a verified artifact reference and at least one recorded check."
    });
  }
  return Object.freeze({
    complete: true,
    status: "verified",
    goal: normalizedGoal,
    result: normalizedResult,
    evidence: Object.freeze({ artifact: evidence.artifact, checks: Object.freeze([...evidence.checks]) })
  });
}

export function getCommunicationRules() {
  return Object.freeze([
    "Keep the user's objective and constraints explicit throughout the task.",
    "Separate verified facts from assumptions and unknowns.",
    "Never report an action, test, or completion without direct evidence.",
    "Do not repeat an unchanged failed strategy; switch strategy after a repeated failure.",
    "Ask no more than one essential clarification at a time.",
    "Prefer concise outcomes and concrete blockers over progress narration."
  ]);
}

function isVerifiableEvidence(value) {
  return Boolean(
    value &&
    value.verified === true &&
    typeof value.artifact === "string" &&
    value.artifact.trim() &&
    Array.isArray(value.checks) &&
    value.checks.length > 0 &&
    value.checks.every(check => typeof check === "string" && check.trim())
  );
}

function assertActiveState(state) {
  if (!state || state.status !== "active" || !Array.isArray(state.attempts)) {
    throw new Error("Only an active reliability state can accept another attempt.");
  }
}
