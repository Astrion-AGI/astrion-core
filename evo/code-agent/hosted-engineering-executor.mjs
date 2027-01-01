import { createHash, randomBytes } from "node:crypto";
import { validateCodeTask, validateCodeBranch } from "./write-policy.mjs";
import { transitionEngineeringTask } from "./engineering-orchestrator.mjs";
import { createAutonomyMission, evaluateAutonomyAction } from "./autonomy-kernel.mjs";
import { isVilforgeEngineeringTask, updateVilforgeContinuumForTask, assertVilforgeContinuumIntegrity, getVilforgeVIEEvidencePackage } from "./vilforge-continuum.mjs";
import { assertVilforgeQuadraReview } from "./vilforge-quadra.mjs";

const MAX_TEST_OUTPUT_BYTES = 24_000;
const MAX_TEST_SUITES = 4;
const EXECUTOR_ACTOR = "evo-hosted-engineering-runner";

function assertLeaseActive(signal) {
  if (signal?.aborted) throw signal.reason instanceof Error ? signal.reason : new Error("Hosted engineering task lease was lost.");
}

function shortOutput(value) {
  if (typeof value !== "string") return "";
  let output = value;
  while (Buffer.byteLength(output, "utf8") > MAX_TEST_OUTPUT_BYTES) {
    output = output.slice(Math.ceil(output.length / 8));
  }
  return output;
}

function approvalFor(task) {
  if (!Array.isArray(task.approvals)) return null;
  return task.approvals.findLast(item =>
    item?.scope === "exact-code-task" &&
    item.approvedBy === task.requestedBy &&
    item.taskHash === task.proposalHash &&
    (item.baseRef === undefined || item.baseRef === task.baseRef) &&
    item.baseSha === (task.proposalBaseSha || task.baseSha) &&
    item.consumed === true
  ) || null;
}

function taskMission(task) {
  const suffix = createHash("sha256").update(task.taskId).digest("hex").slice(0, 16);
  return createAutonomyMission({
    missionId: "evo-exec-" + suffix,
    repository: task.repository,
    baseRef: task.baseRef,
    objective: task.objective
  });
}

export function selectHostedTestSuites(proposal) {
  const validated = validateCodeTask(proposal);
  const paths = validated.files.map(file => file.path);
  const suites = new Set(["code-agent"]);
  if (paths.some(path => path.startsWith("evo/") || path.startsWith("agents/") || path.startsWith("research/"))) {
    suites.add("browser-agent");
  }
  if (paths.some(path => path.startsWith("product/"))) suites.add("product");
  if (paths.some(path => path.startsWith("prototype/"))) suites.add("prototype");
  const result = [...suites];
  if (result.length > MAX_TEST_SUITES) throw new Error("Hosted test-suite limit exceeded.");
  return result;
}

function validateStoredTask(stored) {
  if (!stored || !stored.snapshot || !Number.isInteger(stored.revision) ||
      stored.snapshot.schemaVersion !== 1 || stored.snapshot.revision !== stored.revision ||
      typeof stored.snapshot.taskId !== "string") {
    throw new Error("A consistent persisted E.V.O. task snapshot is required.");
  }
  return stored.snapshot;
}

export function validatePersistedHostedCheckpoint(task) {
  const result = task?.result;
  const evidence = result?.hostedExecution;
  if (!evidence || typeof evidence !== "object") return { valid: false, reason: "missing_evidence" };
  if (task.repository !== "Astrion-AGI/astrion-core" ||
      typeof (task.proposalBaseSha || task.baseSha) !== "string" || !/^[a-f0-9]{40}$/i.test(task.proposalBaseSha || task.baseSha) ||
      !approvalFor(task)) return { valid: false, reason: "task_binding_mismatch" };

  let proposal;
  let requiredSuites;
  try {
    proposal = validateCodeTask(task.proposal);
    requiredSuites = selectHostedTestSuites(proposal);
  } catch {
    return { valid: false, reason: "proposal_invalid" };
  }
  const computedProposalHash = createHash("sha256").update(JSON.stringify(proposal)).digest("hex");
  if (computedProposalHash !== task.proposalHash) return { valid: false, reason: "proposal_hash_mismatch" };

  const expectedBranch = "evo/task-" + createHash("sha256").update(task.taskId).digest("hex").slice(0, 20);
  const expectedFiles = proposal.files.map(file => file.path).sort();
  const changedFiles = Array.isArray(evidence.changedFiles) ? evidence.changedFiles : [];
  if (evidence.baseRef !== task.baseRef || evidence.baseSha !== (task.proposalBaseSha || task.baseSha) ||
      evidence.branch !== expectedBranch ||
      changedFiles.length !== expectedFiles.length ||
      changedFiles.some((path, index) => typeof path !== "string") ||
      [...changedFiles].sort().some((path, index) => path !== expectedFiles[index]) ||
      evidence.commitCreated !== false || evidence.pullRequestCreated !== false) {
    return { valid: false, reason: "execution_binding_mismatch" };
  }

  const tests = evidence.tests;
  if (!Array.isArray(tests) || tests.length !== requiredSuites.length) {
    return { valid: false, reason: "test_suite_coverage_incomplete" };
  }
  const bySuite = new Map();
  for (const item of tests) {
    if (!item || typeof item.suite !== "string" || bySuite.has(item.suite) ||
        typeof item.passed !== "boolean" || item.sandboxVerified !== true ||
        item.sandboxed !== true || item.testIdentity !== "uid:65534" ||
        item.network !== "loopback-only" ||
        typeof item.output !== "string" ||
        Buffer.byteLength(item.output, "utf8") > MAX_TEST_OUTPUT_BYTES) {
      return { valid: false, reason: "test_evidence_invalid" };
    }
    bySuite.set(item.suite, item);
  }
  if (requiredSuites.some(suite => !bySuite.has(suite)) ||
      [...bySuite.keys()].some(suite => !requiredSuites.includes(suite))) {
    return { valid: false, reason: "test_suite_coverage_incomplete" };
  }

  const allPassed = tests.every(item => item.passed === true);
  const expectedTestOutput = tests.filter(item => !item.passed)
    .map(item => "[" + item.suite + "]\n" + item.output).join("\n\n");
  if (evidence.sandboxVerified !== true ||
      typeof evidence.testsPassed !== "boolean" ||
      evidence.testsPassed !== allPassed ||
      evidence.status !== (allPassed ? "verified" : "tests_failed") ||
      !Array.isArray(result.passedSuites) ||
      JSON.stringify([...result.passedSuites].sort()) !== JSON.stringify(tests.filter(item => item.passed).map(item => item.suite).sort()) ||
      !Number.isInteger(result.repairAttempt) || result.repairAttempt < 0 || result.repairAttempt > 2 ||
      typeof result.testOutput !== "string" ||
      Buffer.byteLength(result.testOutput, "utf8") > MAX_TEST_OUTPUT_BYTES ||
      result.testOutput !== shortOutput(expectedTestOutput)) {
    return { valid: false, reason: "checkpoint_summary_inconsistent" };
  }

  const started = Date.parse(evidence.startedAt);
  const completed = Date.parse(evidence.completedAt);
  if (!Number.isFinite(started) || !Number.isFinite(completed) || completed < started) {
    return { valid: false, reason: "checkpoint_timestamps_invalid" };
  }
  return { valid: true, evidence, repairAttempt: result.repairAttempt };
}

async function saveTransition(store, task, to, message, evidence, revision, at) {
  let next = transitionEngineeringTask(task, {
    to, actor: EXECUTOR_ACTOR, message, evidence, at
  });
  if (isVilforgeEngineeringTask(next)) {
    const hosted = evidence?.hostedExecution || next.result?.hostedExecution || null;
    const baseSha = hosted?.baseSha || next.proposalBaseSha || next.baseSha;
    if (next.vilforgeContinuum?.events) assertVilforgeContinuumIntegrity(next.vilforgeContinuum);
    const stageUpdates = [];
    const vieEvidence = getVilforgeVIEEvidencePackage(next.evolutionaryResearchRun, { taskId: next.taskId, ownerId: next.requestedBy });
    if (vieEvidence) {
      stageUpdates.push({
        type: "vie_observation_package_recorded", stage: "VIE", status: vieEvidence.sourceBytesIndependentlyVerified ? "completed" : "in_progress",
        artifactHash: vieEvidence.artifactHash, sourceCommit: baseSha,
        details: vieEvidence
      });
    }
    if (next.vilforgeContinuum?.stages?.LBD?.artifactHash !== next.proposalHash && Array.isArray(next.plan) && next.plan.length > 0 &&
        approvalFor(next) && /^[a-f0-9]{64}$/i.test(next.proposalHash || "")) {
      stageUpdates.push({
        type: "lbd_design_bound", stage: "LBD", status: "completed",
        artifactHash: next.proposalHash, sourceCommit: baseSha,
        details: {
          proposalHash: next.proposalHash,
          approvedPlanStepIds: next.plan.map(step => step.id),
          ownerApprovalRequiredForForge: true
        }
      });
    }
    if (hosted?.status === "execution_started") {
      stageUpdates.push(
        {
          type: "validation_reset_for_task", stage: "VALIDATION", status: "pending",
          sourceCommit: hosted.baseSha || baseSha,
          details: { taskId: next.taskId, reason: "A new approved FORGE attempt requires fresh regression evidence." }
        },
        {
          type: "rendered_inspection_reset_for_task", stage: "RENDERED_INSPECTION", status: "pending",
          sourceCommit: hosted.baseSha || baseSha,
          details: { taskId: next.taskId, freshDesktopAndMobileCapturesRequired: true }
        },
        {
          type: "independent_review_reset_for_task", stage: "INDEPENDENT_REVIEW", status: "pending",
          sourceCommit: hosted.baseSha || baseSha,
          details: { taskId: next.taskId, previousReviewDoesNotCarryForward: true }
        }
      );
      stageUpdates.push({
        type: "forge_execution_started", stage: "FORGE", status: "in_progress",
        artifactHash: next.proposalHash, sourceCommit: hosted.baseSha || baseSha,
        details: { branch: hosted.branch, changedFiles: hosted.changedFiles || [], commitCreated: false }
      });
    } else if (hosted && ["verified", "tests_failed", "sandbox_unverified", "execution_failed"].includes(hosted.status)) {
      const forgeHash = createHash("sha256").update(JSON.stringify(hosted)).digest("hex");
      const proposalArtifactHash = /^[a-f0-9]{64}$/i.test(next.proposalHash || "") ? next.proposalHash : forgeHash;
      stageUpdates.push({
        type: "forge_artifact_persisted", stage: "FORGE",
        status: Array.isArray(hosted.changedFiles) && hosted.changedFiles.length ? "completed" : "blocked",
        ...(Array.isArray(hosted.changedFiles) && hosted.changedFiles.length ? { artifactHash: proposalArtifactHash } : {}),
        sourceCommit: hosted.baseSha || baseSha,
        details: { status: hosted.status, changedFiles: hosted.changedFiles || [], commitCreated: hosted.commitCreated === true }
      });
      stageUpdates.push({
        type: hosted.testsPassed === true ? "validation_passed" : "validation_blocked",
        stage: "VALIDATION", status: hosted.testsPassed === true ? "completed" : "blocked",
        ...(hosted.testsPassed === true ? { artifactHash: forgeHash } : {}),
        sourceCommit: hosted.baseSha || baseSha,
        details: { testsPassed: hosted.testsPassed === true, sandboxVerified: hosted.sandboxVerified === true, suites: (hosted.tests || []).map(item => ({ suite: item.suite, passed: item.passed })) }
      });
      stageUpdates.push({
        type: hosted.testsPassed === true ? "rendered_inspection_pending" : "rendered_inspection_blocked",
        stage: "RENDERED_INSPECTION",
        status: hosted.testsPassed === true ? "awaiting_evidence" : "blocked",
        sourceCommit: hosted.baseSha || baseSha,
        details: {
          desktopCaptureRequired: true,
          mobileCaptureRequired: true,
          captureEvidenceAttached: false,
          automatedRegressionIsNotRenderedInspection: true
        }
      });
    } else if (hosted?.status === "interrupted" || hosted?.status === "checkpoint_rejected") {
      stageUpdates.push({
        type: "forge_recovery_blocked", stage: "FORGE", status: "blocked",
        sourceCommit: hosted.baseSha || baseSha,
        details: { reason: hosted.status, automaticWriteReplay: false }
      });
    }
    if (to === "ready_for_review") {
      stageUpdates.push({
        type: "independent_review_required", stage: "INDEPENDENT_REVIEW",
        status: "awaiting_evidence", sourceCommit: baseSha,
        details: { ownerReviewRequired: true, guardianReviewVerified: false, baselinePromotionAllowed: false }
      });
    }
    if (store.missionStore) {
      const mission = await store.missionStore.appendStageUpdates({
        taskId: next.taskId, baseSha, stageUpdates, at
      });
      next.vilforgeContinuum = {
        schemaVersion: 1,
        missionId: mission.missionId,
        vehicleId: mission.vehicleId,
        baselineCommit: mission.baselineCommit,
        revision: mission.revision,
        headHash: mission.events.at(-1)?.hash || null,
        stages: mission.stages
      };
    } else if (stageUpdates.length || !next.vilforgeContinuum) {
      next = updateVilforgeContinuumForTask(next, { baseSha, stageUpdates, at });
    }
  }
  const saved = await store.save(next, revision);
  return {
    snapshot: saved?.snapshot || next,
    revision: saved?.revision ?? next.revision
  };
}

/**
 * Executes only a persisted, already-consumed exact owner-approved proposal.
 * It never commits, pushes, opens a PR, merges, deploys or calls a model.
 *
 * The runner must check out task.baseRef before calling this function so
 * createWorkspaceTask can verify that its HEAD equals the supplied baseSha.
 */
export async function executeApprovedEngineeringTask({
  stored,
  store,
  workspace,
  runTests,
  baseSha,
  now = Date.now(),
  nonceFactory = () => randomBytes(16).toString("hex"),
  actor = EXECUTOR_ACTOR,
  signal
} = {}) {
  if (!store || typeof store.save !== "function" ||
      !workspace || typeof workspace.createWorkspaceTask !== "function" || typeof workspace.removeWorkspaceTask !== "function" ||
      typeof runTests !== "function") {
    throw new Error("The hosted executor requires task storage, isolated workspace and fixed test adapters.");
  }

  if (signal !== undefined && (!signal || typeof signal.aborted !== "boolean")) {
    throw new Error("Hosted engineering execution requires a valid lease-abort signal.");
  }
  assertLeaseActive(signal);
  let task = validateStoredTask(stored);

  // A crash after test evidence was saved must not force a second write.
  if (task.state === "testing") {
    const persistedEvidence = task.result?.hostedExecution;
    const interrupted = !persistedEvidence || persistedEvidence.status === "execution_started";
    const checkpoint = interrupted ? { valid: false, reason: "execution_interrupted" } : validatePersistedHostedCheckpoint(task);
    if (!checkpoint.valid) {
      const repairAttempt = Number.isInteger(task.result?.repairAttempt) && task.result.repairAttempt >= 0 && task.result.repairAttempt <= 2
        ? task.result.repairAttempt : 0;
      const reason = checkpoint.reason;
      const blocked = await saveTransition(
        store, task, "blocked",
        interrupted
          ? "Hosted execution was interrupted before verifiable test evidence was persisted."
          : "Persisted hosted execution checkpoint failed integrity validation and was blocked for owner review.",
        {
          repairAttempt,
          testOutput: interrupted
            ? "Hosted execution was interrupted before test evidence could be recovered."
            : "Persisted checkpoint rejected: " + reason + ". Owner review is required.",
          passedSuites: [],
          hostedExecution: {
            status: interrupted ? "interrupted" : "checkpoint_rejected",
            reason,
            testsPassed: false,
            tests: []
          }
        },
        stored.revision, new Date(now).toISOString()
      );
      return { status: "blocked", ...blocked, checkpoint };
    }
    const repairAttempt = checkpoint.repairAttempt;
    const verifiedEvidence = checkpoint.evidence;
    const outcome = verifiedEvidence.testsPassed ? "ready_for_review" : (repairAttempt < 2 ? "repairing" : "blocked");
    const finalized = await saveTransition(
      store, task, outcome,
      verifiedEvidence.testsPassed
        ? "Hosted execution recovered from persisted passing test evidence."
        : (repairAttempt < 2 ? "Hosted execution recovered; a bounded repair proposal may now be prepared." : "Hosted execution recovered from failing evidence after the repair limit was reached."),
      task.result, stored.revision, new Date(now).toISOString()
    );
    return { status: outcome, ...finalized, evidence: verifiedEvidence };
  }

  if (task.state !== "executing") {
    throw new Error("Only an owner-approved task in executing state can enter hosted execution.");
  }

  if (isVilforgeEngineeringTask(task)) assertVilforgeQuadraReview(task);
  const proposal = validateCodeTask(task.proposal);
  const approval = approvalFor(task);
  const mission = taskMission(task);
  const authorization = evaluateAutonomyAction({
    action: "write_isolated_worktree",
    mission,
    task,
    approval,
    now
  });
  if (authorization.decision !== "allow") {
    const blocked = await saveTransition(
      store, task, "blocked",
      "Hosted execution denied by E.V.O. autonomy policy: " + authorization.reason + ".",
      { hostedExecution: { status: "denied", reason: authorization.reason, testsPassed: false, tests: [] } },
      stored.revision, new Date(now).toISOString()
    );
    return { status: "blocked", ...blocked, authorization };
  }

  if (typeof baseSha !== "string" || !/^[a-f0-9]{40}$/i.test(baseSha) ||
      baseSha !== (task.proposalBaseSha || task.baseSha) || (approval.baseRef && approval.baseRef !== task.baseRef) || approval.baseSha !== (task.proposalBaseSha || task.baseSha)) {
    const blocked = await saveTransition(
      store, task, "blocked",
      "The hosted runner base commit no longer matches the exact owner-approved task base.",
      { repairAttempt: Number.isInteger(task.result?.repairAttempt) ? task.result.repairAttempt : 0, testOutput: "", passedSuites: [], hostedExecution: { status: "blocked", reason: "base_commit_mismatch", testsPassed: false, tests: [] } },
      stored.revision, new Date(now).toISOString()
    );
    return { status: "blocked", ...blocked };
  }

  const branch = validateCodeBranch("evo/task-" + createHash("sha256").update(task.taskId).digest("hex").slice(0, 20));
  const nonce = nonceFactory();
  if (typeof nonce !== "string" || !/^[a-f0-9]{32}$/.test(nonce)) {
    throw new Error("Hosted workspace nonce generation failed.");
  }

  const executionStartedAt = new Date(now).toISOString();
  const repairAttempt = Number.isInteger(task.result?.repairAttempt) ? task.result.repairAttempt : 0;

  // Persist the execution boundary BEFORE any workspace write. If a runner is
  // interrupted after this point, the next invocation sees testing + started
  // (without test evidence) and blocks for owner review instead of replaying
  // the same write under an already-consumed approval.
  const started = await saveTransition(
    store, task, "testing",
    "Exact approved execution started in an isolated worktree; recovery now requires persisted test evidence.",
    {
      repairAttempt,
      testOutput: "",
      passedSuites: [],
      hostedExecution: {
        status: "execution_started",
        testsPassed: false,
        baseRef: task.baseRef,
        baseSha,
        branch,
        changedFiles: proposal.files.map(file => file.path),
        tests: [],
        startedAt: executionStartedAt
      }
    },
    stored.revision,
    new Date(now).toISOString()
  );
  task = started.snapshot;
  let revision = started.revision;
  let writeResult;
  const tests = [];
  try {
    assertLeaseActive(signal);
    writeResult = await workspace.createWorkspaceTask({
      taskId: task.taskId,
      task: proposal,
      requestedBy: task.requestedBy,
      allowFetchedBase: true,
      baseRef: task.baseRef,
      approval: {
        taskId: task.taskId,
        branch,
        baseSha,
        taskHash: task.proposalHash,
        approvedBy: task.requestedBy,
        expiresAt: now + 120_000,
        nonce
      }
    });
    assertLeaseActive(signal);

    const suites = selectHostedTestSuites(proposal);
    const testResults = await Promise.all(suites.map(async suite => {
      let result;
      try {
        result = await runTests({ taskId: task.taskId, suite, signal });
      } catch (error) {
        if (signal?.aborted) throw error;
        result = {
          taskId: task.taskId,
          suite,
          passed: false,
          output: String(error?.message || error)
        };
      }
      if (!result || typeof result.passed !== "boolean") {
        result = { taskId: task.taskId, suite, passed: false, output: "Test adapter returned an invalid result." };
      }
      const sandboxVerified = result.sandboxed === true &&
        result.testIdentity === "uid:65534" &&
        result.network === "loopback-only";
      return {
        suite,
        passed: result.passed === true && sandboxVerified,
        sandboxVerified,
        durationMs: Number.isFinite(result.durationMs) ? Math.max(0, Math.floor(result.durationMs)) : null,
        ...(typeof result.sandboxed === "boolean" ? { sandboxed: result.sandboxed } : {}),
        ...(typeof result.testIdentity === "string" ? { testIdentity: result.testIdentity } : {}),
        ...(typeof result.network === "string" ? { network: result.network } : {}),
        output: shortOutput(result.output || (sandboxVerified ? "" : "Test result rejected: required unprivileged identity and isolated network evidence are missing."))
      };
    }));
    tests.push(...testResults);
    assertLeaseActive(signal);
    await workspace.removeWorkspaceTask({ taskId: task.taskId });
    assertLeaseActive(signal);
  } catch (error) {
    if (signal?.aborted) throw signal.reason instanceof Error ? signal.reason : error;
    const evidence = {
      hostedExecution: {
        status: "execution_failed",
        testsPassed: false,
        baseRef: task.baseRef,
        baseSha,
        branch,
        changedFiles: proposal.files.map(file => file.path),
        tests,
        error: String(error?.message || error).slice(0, 500),
        startedAt: executionStartedAt,
        completedAt: new Date().toISOString()
      }
    };
    const blocked = await saveTransition(
      store, task, "blocked",
      "Hosted isolated execution failed: " + evidence.hostedExecution.error,
      evidence, revision, new Date(now).toISOString()
    );
    return { status: "blocked", ...blocked, evidence: evidence.hostedExecution };
  }

  const sandboxVerified = tests.length > 0 && tests.every(item =>
    item.sandboxVerified === true &&
    item.sandboxed === true &&
    item.testIdentity === "uid:65534" &&
    item.network === "loopback-only"
  );
  const testsPassed = sandboxVerified && tests.every(item => item.passed);
  const testOutput = shortOutput(tests.filter(item => !item.passed).map(item => "[" + item.suite + "]\n" + item.output).join("\n\n"));
  const passedSuites = tests.filter(item => item.passed).map(item => item.suite);
  const evidence = {
    repairAttempt,
    testOutput,
    passedSuites,
    hostedExecution: {
      status: testsPassed ? "verified" : (sandboxVerified ? "tests_failed" : "sandbox_unverified"),
      testsPassed,
      sandboxVerified,
      baseRef: task.baseRef,
      baseSha,
      branch,
      changedFiles: Array.isArray(writeResult.changedFiles)
        ? writeResult.changedFiles.slice(0, 20)
        : proposal.files.map(file => file.path),
      diffStat: typeof writeResult.diffStat === "string" ? writeResult.diffStat.slice(0, 4000) : "",
      tests,
      startedAt: executionStartedAt,
      completedAt: new Date().toISOString(),
      commitCreated: false,
      pullRequestCreated: false
    }
  };

  assertLeaseActive(signal);
  const testing = await saveTransition(
    store, task, "testing",
    "Approved proposal was applied only in an isolated hosted worktree; fixed tests completed and evidence was persisted.",
    evidence, revision, new Date(now).toISOString()
  );
  assertLeaseActive(signal);
  const outcome = !sandboxVerified ? "blocked" : (testsPassed ? "ready_for_review" : (repairAttempt < 2 ? "repairing" : "blocked"));
  const finalized = await saveTransition(
    store, testing.snapshot, outcome,
    !sandboxVerified
      ? "Hosted test evidence did not prove the required unprivileged identity and isolated network; execution is blocked."
      : (testsPassed
        ? "All required hosted test suites passed in the verified sandbox. Changes are ready for owner review; no commit or pull request was published."
        : (repairAttempt < 2 ? "Hosted tests failed in the verified sandbox. Evidence is saved; a bounded repair proposal may now be prepared." : "Hosted tests failed after the repair limit. Evidence is saved and the task is blocked.")),
    evidence, testing.revision, new Date(now).toISOString()
  );
  return { status: outcome, ...finalized, evidence: evidence.hostedExecution };
}

export const HOSTED_ENGINEERING_EXECUTOR_LIMITS = Object.freeze({
  maxTestOutputBytes: MAX_TEST_OUTPUT_BYTES,
  maxTestSuites: MAX_TEST_SUITES,
  maxWorkspaceApprovalMs: 120_000,
  createsCommit: false,
  pushesBranch: false,
  createsPullRequest: false,
  merges: false,
  deploys: false
});
