import { createHash } from "node:crypto";
import { createEngineeringTask, transitionEngineeringTask } from "../code-agent/engineering-orchestrator.mjs";
import { createDmpSprintFromFounderTask } from "../code-agent/dual-mission-runtime.mjs";
import { createDualMissionWorker, runActiveDmpSprints } from "../code-agent/dual-mission-worker.mjs";
import { createAstrionRuntimeCapabilityRegistry } from "../code-agent/astrion-agent-registry.mjs";
import { parsePublicHttpsUrl } from "./remote-policy.mjs";

const ID = /^[a-z0-9][a-z0-9-]{7,63}$/;
const OWNER = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MISSION_B_WORKSTREAM_KEYS = new Set([
  "evo-orchestrator", "dmp-runtime", "data-factory", "kse", "vie",
  "quadra-coordination", "continuum-ledger", "guardian-integrity",
  "capability-registry", "vilforge-specialists",
  "vilforge-aero-dynamics", "vilforge-power-structure",
  "vilforge-telemetry-simulation", "vilforge-visual-validation"
]);
const ALLOWED_EXTENSIONS = new Set([".gd", ".tscn", ".tres", ".gdshader", ".js", ".mjs", ".cjs", ".ts", ".tsx", ".jsx", ".json", ".md", ".html", ".css", ".yml", ".yaml"]);

function text(value, label, max = 1000) {
  if (typeof value !== "string" || !value.trim() || value.length > max) throw new Error("DMP " + label + " is missing or invalid.");
  return value.trim();
}
function validateDescriptor(value, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("DMP " + label + " descriptor is required.");
  const common = ["sprintTaskId", "objective", "kind", "context", "dependencies"];
  const kind = value.kind ?? (value.domain === "racing" ? "racing_task" : value.domain === "product" ? "product_task" : "engineering_task");
  if (!["engineering_task", "product_task", "racing_task", "research_task", "browser_task"].includes(kind)) {
    throw new Error("DMP " + label + " task kind is not supported.");
  }
  if (!ID.test(value.sprintTaskId || "")) throw new Error("DMP " + label + " requires a stable sprint task ID.");
  const objective = text(value.objective, label + " objective");
  const context = value.context === undefined ? "" : text(value.context, label + " context", 2500);
  const dependencies = value.dependencies ?? [];
  if (!Array.isArray(dependencies) || dependencies.length > 4 || new Set(dependencies).size !== dependencies.length || dependencies.some(id => !ID.test(id) || id === value.sprintTaskId)) throw new Error("DMP " + label + " dependencies are invalid.");
  if (kind === "research_task" || kind === "browser_task") {
    const allowed = new Set([...common, ...(kind === "research_task" ? ["urls"] : ["url"])]);
    if (Object.keys(value).some(key => !allowed.has(key))) throw new Error("DMP " + label + " browser descriptor contains unsupported fields.");
    const urls = kind === "research_task" ? value.urls : [value.url];
    if (!Array.isArray(urls) || urls.length < 1 || urls.length > (kind === "research_task" ? 5 : 1) ||
        urls.some(url => {
          if (typeof url !== "string" || !/^https:\/\//i.test(url) || url.length > 2048) return true;
          try { parsePublicHttpsUrl(url); return false; } catch { return true; }
        }) ||
        new Set(urls).size !== urls.length) {
      throw new Error("DMP " + label + " requires 1–5 unique public HTTPS URL(s).");
    }
    return { sprintTaskId: value.sprintTaskId, objective, kind, context, dependencies: [...dependencies], urls: [...urls] };
  }

  const allowed = new Set([...common, "engineeringTaskId", "repository", "baseRef", "domain", "paths", "evidence", "suite", "workstreamKey"]);
  if (Object.keys(value).some(key => !allowed.has(key))) throw new Error("DMP " + label + " engineering descriptor contains unsupported fields.");
  if (!ID.test(value.engineeringTaskId || "")) throw new Error("DMP " + label + " requires a stable engineering task ID.");
  const workstreamKey = value.workstreamKey === undefined ? null : text(value.workstreamKey, label + " workstream key", 40);
  if (workstreamKey !== null && !MISSION_B_WORKSTREAM_KEYS.has(workstreamKey)) throw new Error("DMP " + label + " workstream key is not registered.");
  const repository = text(value.repository, label + " repository", 200);
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository)) throw new Error("DMP " + label + " repository is invalid.");
  const baseRef = text(value.baseRef, label + " base ref", 120);
  if (!/^[A-Za-z0-9._/-]+$/.test(baseRef) || baseRef.includes("..") || baseRef.startsWith("-")) throw new Error("DMP " + label + " base ref is unsafe.");
  const domain = kind === "product_task" ? "product" : kind === "racing_task" ? "racing" : (value.domain ?? "engineering");
  if (!["engineering", "product", "racing"].includes(domain) ||
      (kind === "product_task" && domain !== "product") || (kind === "racing_task" && domain !== "racing") ||
      (kind === "engineering_task" && domain !== "engineering")) throw new Error("DMP " + label + " engineering domain does not match its task kind.");
  if (!Array.isArray(value.paths) || value.paths.length < 1 || value.paths.length > 8 || new Set(value.paths).size !== value.paths.length) {
    throw new Error("DMP " + label + " requires 1–8 unique source paths.");
  }
  for (const filePath of value.paths) {
    if (typeof filePath !== "string" || !/^(?:agents|evo|product|research|prototype|games)\/[A-Za-z0-9._/-]+$/.test(filePath) ||
        filePath.startsWith("/") || filePath.includes("\\") ||
        filePath.split("/").some(part => !part || part === "." || part === "..") ||
        /(?:^|\/)(?:\.git|\.github|\.devcontainer|node_modules|dist|build|coverage|\.env(?:\.|$)|secrets?)(?:\/|$)/i.test(filePath) ||
        !ALLOWED_EXTENSIONS.has(filePath.slice(filePath.lastIndexOf("."))) ||
        ["package.json", "package-lock.json", "pnpm-lock.yaml", "yarn.lock"].includes(filePath.split("/").at(-1))) {
      throw new Error("DMP " + label + " contains a non-allowlisted source path.");
    }
    if (domain === "racing" && !filePath.startsWith("games/astrion-racing/")) throw new Error("DMP racing tasks are restricted to the ASTRION Racing workspace.");
    if (domain === "product" && !filePath.startsWith("product/")) throw new Error("DMP product tasks are restricted to the product workspace.");
  }
  if (value.evidence !== undefined && (!Array.isArray(value.evidence) || value.evidence.length > 12 ||
      value.evidence.some(item => typeof item !== "string" || !item.trim() || item.length > 700))) throw new Error("DMP " + label + " evidence is invalid.");
  if (!["code-agent", "browser-agent"].includes(value.suite)) throw new Error("DMP " + label + " test suite is invalid.");
  return {
    sprintTaskId: value.sprintTaskId, engineeringTaskId: value.engineeringTaskId, objective, repository, baseRef,
    domain, kind, workstreamKey, paths: [...value.paths], context, evidence: value.evidence ?? [], suite: value.suite, dependencies: [...dependencies]
  };
}

function digest(value) { return createHash("sha256").update(JSON.stringify(value)).digest("hex"); }
function canonicalJson(value) {
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.keys(value).sort().map(key => JSON.stringify(key) + ":" + canonicalJson(value[key])).join(",") + "}";
  }
  return JSON.stringify(value);
}
function sameTaskIntent(left, right) {
  const fields = ["taskId", "track", "objective", "kind", "agentRole", "payload", "dependencies", "resourceClaims", "baseCommit"];
  return fields.every(field => canonicalJson(left[field] ?? null) === canonicalJson(right[field] ?? null));
}

export function createDmpControlBridge({
  sprintStore, guardianAuditStore, engineeringTaskStore, executeControlCommand,
  guardianReviewer,
  ownerId = null, backgroundOnly = false, repository = "Astrion-AGI/astrion-core", workerId = "astrion-evo-hosted-dmp",
  capabilityRegistry = createAstrionRuntimeCapabilityRegistry({ evoWorkerRunnable: true })
} = {}) {
  if (ownerId !== null && !OWNER.test(ownerId)) throw new Error("DMP bridge owner UUID is invalid.");
  if (ownerId === null && backgroundOnly !== true) throw new Error("DMP command bridge requires an authenticated owner UUID.");
  if (!sprintStore || typeof sprintStore.create !== "function" || typeof sprintStore.get !== "function" ||
      typeof sprintStore.listActive !== "function" || typeof sprintStore.save !== "function") {
    throw new Error("DMP bridge requires persistent sprint storage.");
  }
  if (!guardianAuditStore || typeof guardianAuditStore.append !== "function" ||
      typeof guardianAuditStore.verify !== "function" || typeof guardianAuditStore.hasRecordHash !== "function") {
    throw new Error("DMP bridge requires persistent independent GUARDIAN audit storage.");
  }
  if (!engineeringTaskStore || typeof engineeringTaskStore.get !== "function" ||
      typeof engineeringTaskStore.create !== "function" || typeof engineeringTaskStore.save !== "function") {
    throw new Error("DMP bridge requires the existing E.V.O. engineering task store.");
  }
  if (typeof executeControlCommand !== "function") throw new Error("DMP bridge requires the existing guarded E.V.O. command executor.");
  if (typeof guardianReviewer !== "function") throw new Error("DMP bridge requires a separately supervised GUARDIAN review process.");
  if (!capabilityRegistry || capabilityRegistry.schemaVersion !== 1 || !Array.isArray(capabilityRegistry.agents)) throw new Error("DMP bridge requires a live capability registry.");

  async function saveEngineeringTransition(taskId, to, message, evidence = null, requestedBy = ownerId) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const stored = await engineeringTaskStore.get(taskId);
      if (!stored || stored.requested_by !== requestedBy) throw new Error("Linked engineering task was not found for this owner.");
      const next = transitionEngineeringTask(stored.snapshot, { to, actor: "dmp-orchestrator", message, evidence });
      try { return await engineeringTaskStore.save(next, stored.revision); }
      catch (error) {
        if (attempt === 2 || !String(error?.message || error).toLowerCase().includes("revision conflict")) throw error;
      }
    }
    throw new Error("DMP engineering task transition exhausted bounded retries.");
  }

  async function ensureEngineeringTask(descriptor) {
    const existing = await engineeringTaskStore.get(descriptor.engineeringTaskId);
    if (existing) {
      if (existing.requested_by !== ownerId ||
          existing.snapshot.objective !== descriptor.objective ||
          existing.snapshot.repository !== descriptor.repository ||
          existing.snapshot.baseRef !== descriptor.baseRef) {
        throw new Error("Existing engineering task ID is bound to different owner or task content.");
      }
      return existing;
    }
    const task = createEngineeringTask({
      taskId: descriptor.engineeringTaskId,
      objective: descriptor.objective,
      requestedBy: ownerId,
      repository: descriptor.repository,
      baseRef: descriptor.baseRef
    });
    return engineeringTaskStore.create(task);
  }

  async function handleEngineeringTask(task, context) {
    const descriptor = task.payload;
    const taskId = descriptor?.engineeringTaskId;
    if (!ID.test(taskId || "")) return { status: "blocked", message: "DMP task lacks a valid linked engineering task." };
    let stored = await engineeringTaskStore.get(taskId);
    if (!stored || stored.requested_by !== context.ownerId) return { status: "blocked", message: "Linked engineering task is unavailable to this owner." };
    let state = stored.snapshot.state;

    if (state === "queued") {
      await saveEngineeringTransition(taskId, "inspecting", "DMP resumed the owner-scoped engineering task.", null, context.ownerId);
      stored = await engineeringTaskStore.get(taskId);
      state = stored.snapshot.state;
    }
    if (state === "inspecting") {
      await saveEngineeringTransition(taskId, "planning", "DMP prepared the task for a reviewed proposal.", null, context.ownerId);
      stored = await engineeringTaskStore.get(taskId);
      state = stored.snapshot.state;
    }
    if (state === "planning") {
      const result = await executeControlCommand({
        command: "engineering_task_coordinate_proposal",
        requested_by: context.ownerId,
        payload: {
          taskId,
          domain: descriptor.domain,
          paths: descriptor.paths,
          context: descriptor.context,
          evidence: descriptor.evidence
        }
      });
      if (!result?.attached) return { status: "blocked", message: result?.message || "The coordinated proposal did not pass independent review." };
      return {
        status: "checkpointed",
        checkpoint: { phase: "awaiting_owner_approval", engineeringTaskId: taskId, retryAfter: Date.now() + 300_000, proposalHash: result.task?.proposalHash ?? null }
      };
    }
    if (state === "awaiting_approval") {
      return { status: "checkpointed", checkpoint: { phase: "awaiting_owner_approval", engineeringTaskId: taskId, retryAfter: Date.now() + 300_000 } };
    }
    if (state === "executing") {
      return { status: "checkpointed", checkpoint: { phase: "awaiting_approved_workspace_apply", engineeringTaskId: taskId, retryAfter: Date.now() + 60_000 } };
    }
    if (state === "testing") {
      const tests = await executeControlCommand({
        command: "workspace_test",
        requested_by: context.ownerId,
        payload: { taskId, suite: descriptor.suite }
      });
      const evidence = {
        tests: [{ name: descriptor.suite + " suite", status: tests?.passed === true ? "passed" : "failed" }],
        durationMs: Number.isFinite(tests?.durationMs) ? tests.durationMs : null,
        outputHash: digest(String(tests?.output ?? ""))
      };
      if (tests?.passed !== true) {
        await saveEngineeringTransition(taskId, "blocked", "DMP test suite failed; owner review is required before further repair.", evidence, context.ownerId);
        return { status: "blocked", message: "The approved workspace test suite failed." };
      }
      await saveEngineeringTransition(taskId, "ready_for_review", "DMP verified the approved test suite; result is ready for owner review.", evidence, context.ownerId);
      return { status: "completed", evidence };
    }
    if (state === "ready_for_review") {
      const readyEvent = stored.snapshot.events.findLast(event => event.to === "ready_for_review");
      const evidence = readyEvent?.evidence;
      if (evidence?.tests?.length && evidence.tests.every(item => item.status === "passed")) {
        return { status: "completed", evidence };
      }
      return { status: "blocked", message: "Engineering task reached review state without complete passing test evidence." };
    }
    if (["blocked", "failed", "cancelled"].includes(state)) {
      return { status: "blocked", message: "Linked engineering task is " + state + "; owner intervention is required." };
    }
    return { status: "checkpointed", checkpoint: { phase: state, engineeringTaskId: taskId, retryAfter: Date.now() + 60_000 } };
  }

  async function handleReadOnlyBrowserTask(task, context) {
    const descriptor = task.payload;
    const urls = descriptor?.urls;
    if (!Array.isArray(urls) || urls.length < 1 || urls.length > 5) {
      return { status: "blocked", message: "DMP browser task lacks a bounded URL list." };
    }
    const prior = context.verifyCheckpoint() ? context.checkpoint?.data : null;
    const pages = Array.isArray(prior?.pages) ? [...prior.pages] : [];
    const nextIndex = Number.isInteger(prior?.nextIndex) ? prior.nextIndex : 0;
    if (nextIndex < 0 || nextIndex > urls.length || pages.length !== nextIndex) {
      return { status: "blocked", message: "DMP browser checkpoint is inconsistent; GUARDIAN-safe recovery requires owner review." };
    }
    const url = urls[nextIndex];
    const result = await executeControlCommand({
      command: "navigate",
      requested_by: context.ownerId,
      payload: { url }
    });
    const page = result?.page;
    if (!page || typeof page.url !== "string" || typeof page.title !== "string" || typeof page.text !== "string") {
      throw new Error("E.V.O. returned an incomplete read-only page snapshot.");
    }
    // Revalidate the final URL as well as the requested URL. Redirects are
    // untrusted navigation results; never persist evidence from a local,
    // private, credentialed or otherwise disallowed destination.
    try { parsePublicHttpsUrl(page.url); }
    catch { throw new Error("E.V.O. returned a non-public or invalid final navigation URL."); }
    pages.push({
      requestedUrl: url,
      finalUrl: page.url.slice(0, 2048),
      title: page.title.slice(0, 300),
      text: page.text.slice(0, 5000)
    });
    if (pages.length < urls.length) {
      return {
        status: "checkpointed",
        checkpoint: {
          phase: "read_only_research",
          pages,
          nextIndex: pages.length,
          retryAfter: Date.now() + 1_000
        }
      };
    }
    return {
      status: "completed",
      evidence: {
        tests: pages.map(item => ({ name: "Read-only public page inspected: " + item.finalUrl.slice(0, 110), status: "passed" })),
        pages,
        mode: "read_only_public_web",
        ownerApprovalRequiredForAnyInteraction: true
      }
    };
  }

  const missionBPolicies = {
    "evo-orchestrator": { suite: "code-agent", paths: ["evo/code-agent/engineering-orchestrator.mjs", "evo/code-agent/orchestrator-agent.mjs"] },
    "dmp-runtime": { suite: "code-agent", paths: ["evo/code-agent/dual-mission-runtime.mjs", "evo/code-agent/dual-mission-worker.mjs"] },
    "data-factory": { suite: "browser-agent", paths: ["evo/browser-agent/data-factory.mjs", "evo/browser-agent/research-session.mjs"] },
    "kse": { suite: "code-agent", paths: ["evo/code-agent/knowledge-skill-engine.mjs", "evo/code-agent/knowledge-skill-engine.test.mjs"] },
    "vie": { suite: "browser-agent", paths: ["evo/browser-agent/video-research-session.mjs", "evo/browser-agent/video-research.mjs"] },
    "quadra-coordination": { suite: "code-agent", paths: ["evo/code-agent/vilforge-quadra.mjs", "evo/code-agent/vilforge-quadra.test.mjs"] },
    "continuum-ledger": { suite: "code-agent", paths: ["evo/code-agent/vilforge-continuum.mjs", "evo/code-agent/vilforge-continuum-store.mjs"] },
    "guardian-integrity": { suite: "code-agent", paths: ["evo/code-agent/vilforge-guardian-review.mjs", "evo/security/dmp-guardian-worker.mjs"] },
    "capability-registry": { suite: "code-agent", paths: ["evo/code-agent/astrion-agent-registry.mjs"] },
    "vilforge-specialists": { suite: "code-agent", paths: ["evo/code-agent/vilforge-specialist-team.mjs", "evo/code-agent/vilforge-specialist-team.test.mjs"] },
    "vilforge-aero-dynamics": { suite: "code-agent", paths: ["games/astrion-racing/scripts/lab/bicycle_dynamics.gd", "games/astrion-racing/scripts/research/lbd_vehicle_candidate_builder.gd", "games/astrion-racing/tests/bicycle_dynamics_regression.gd"] },
    "vilforge-power-structure": { suite: "code-agent", paths: ["games/astrion-racing/scripts/main.gd", "games/astrion-racing/tests/racing_regression.gd"] },
    "vilforge-telemetry-simulation": { suite: "code-agent", paths: ["games/astrion-racing/tests/racing_simulation.gd", "games/astrion-racing/tests/vehiclebody_benchmark.gd"] },
    "vilforge-visual-validation": { suite: "browser-agent", paths: ["games/astrion-racing/scripts/spectral_gt_rs_studio.gd", "games/astrion-racing/tests/car_studio_regression.gd"] }
  };
  const missionBHandler = (key, policy) => async (task, context) => {
    const payload = task.payload ?? {};
    const requestedPaths = Array.isArray(payload.paths) ? [...payload.paths].sort() : [];
    const allowedPaths = [...policy.paths].sort();
    if (payload.workstreamKey !== key || payload.domain !== "engineering" ||
        payload.suite !== policy.suite || requestedPaths.length !== allowedPaths.length ||
        requestedPaths.some((path, index) => path !== allowedPaths[index])) {
      throw new Error("Mission-B " + key + " handler rejected a task outside its registered capability scope.");
    }
    return handleEngineeringTask(task, context);
  };
  const handlers = {
    engineering_task: handleEngineeringTask,
    product_task: (task, context) => handleEngineeringTask(task, context),
    racing_task: (task, context) => handleEngineeringTask(task, context),
    research_task: handleReadOnlyBrowserTask,
    browser_task: handleReadOnlyBrowserTask,
    ...Object.fromEntries(Object.entries(missionBPolicies).map(([key, policy]) => [
      "workstream:" + key, missionBHandler(key, policy)
    ]))
  };

  async function makeWorker(owner = ownerId) {
    return createDualMissionWorker({
      store: sprintStore,
      workerId,
      ownerId: owner,
      handlers,
      capabilityRegistry,
      guardianAuditStore,
      guardianReviewer,
      maxClaims: 5,
      leaseMs: 120_000,
      conflictRetries: 5
    });
  }

  return Object.freeze({
    async start({ sprintId, founderMissionId, agentImprovementMissionId, founder, agentImprovement, agentImprovements = null, maxConcurrency = 2 } = {}) {
      if (!ownerId) throw new Error("DMP start requires an authenticated owner UUID.");
      const founderTask = validateDescriptor(founder, "founder");
      const requestedImprovements = agentImprovements ?? [agentImprovement];
      if (!Array.isArray(requestedImprovements) || requestedImprovements.length < 1 || requestedImprovements.length > 16) {
        throw new Error("DMP accepts one legacy improvement task or up to sixteen registered Mission-B workstreams.");
      }
      const improvementTasks = requestedImprovements.map((item, index) => validateDescriptor(item, "agent-improvement-" + index));
      if (requestedImprovements.length > 1 &&
          (!Number.isInteger(maxConcurrency) || maxConcurrency < requestedImprovements.length + 1 || maxConcurrency > 16)) {
        throw new Error("The Mission-B portfolio requires one reserved founder slot plus capacity for every registered workstream (maximum concurrency 16).");
      }
      if ((founderTask.repository && founderTask.repository !== repository) ||
          improvementTasks.some(task => task.repository !== repository)) {
        throw new Error("DMP engineering tasks are restricted to the configured ASTRION repository.");
      }
      if (improvementTasks.some(task => task.kind !== "engineering_task" || task.domain !== "engineering")) {
        throw new Error("Mission B workstreams must target the implemented E.V.O. engineering agent until specialized handlers are registered.");
      }
      if (new Set(improvementTasks.map(task => task.sprintTaskId)).size !== improvementTasks.length ||
          new Set(improvementTasks.map(task => task.engineeringTaskId)).size !== improvementTasks.length) {
        throw new Error("Mission-B workstream and engineering task IDs must be unique.");
      }
      if (founderTask.engineeringTaskId) await ensureEngineeringTask(founderTask);
      for (const task of improvementTasks) await ensureEngineeringTask(task);
      const improvementTask = improvementTasks[0];
      const built = createDmpSprintFromFounderTask({
        sprintId,
        ownerId,
        founderMission: {
          missionId: founderMissionId,
          tasks: [{
            taskId: founderTask.sprintTaskId,
            objective: founderTask.objective,
            agentRole: "ORCHESTRATOR",
            kind: founderTask.kind,
            dependencies: founderTask.dependencies,
            resourceClaims: founderTask.paths ?? [],
            payload: founderTask.engineeringTaskId ? {
              engineeringTaskId: founderTask.engineeringTaskId,
              domain: founderTask.domain,
              paths: founderTask.paths,
              context: founderTask.context,
              evidence: founderTask.evidence,
              suite: founderTask.suite,
              workstreamKey: founderTask.workstreamKey
            } : {
              urls: founderTask.urls,
              context: founderTask.context
            }
          }]
        },
        registry: capabilityRegistry,
        agentImprovementMissionId,
        agentImprovementTaskId: improvementTask.sprintTaskId,
        agentImprovementObjective: improvementTask.objective,
        agentImprovementKind: "engineering_task",
        agentImprovementPayload: {
          engineeringTaskId: improvementTask.engineeringTaskId,
          domain: improvementTask.domain,
          paths: improvementTask.paths,
          context: improvementTask.context,
          evidence: improvementTask.evidence,
          suite: improvementTask.suite,
          workstreamKey: improvementTask.workstreamKey
        },
        agentImprovementTasks: improvementTasks.map(task => ({
          taskId: task.sprintTaskId,
          objective: task.objective,
          kind: "engineering_task",
          dependencies: task.dependencies,
          resourceClaims: task.paths,
          payload: {
            engineeringTaskId: task.engineeringTaskId,
            domain: task.domain,
            paths: task.paths,
            context: task.context,
            evidence: task.evidence,
            suite: task.suite,
            workstreamKey: task.workstreamKey
          }
        })),
        maxConcurrency
      });
      try {
        await sprintStore.create(built.sprint);
      } catch (error) {
        if (error?.databaseCode !== "23505") throw error;
        const existing = await sprintStore.get(sprintId, ownerId);
        const existingTasks = existing.snapshot.tasks.slice().sort((a, b) => a.taskId.localeCompare(b.taskId));
        const requestedTasks = built.sprint.tasks.slice().sort((a, b) => a.taskId.localeCompare(b.taskId));
        const sameTasks = existingTasks.length === requestedTasks.length &&
          existingTasks.every((task, index) => sameTaskIntent(task, requestedTasks[index]));
        if (existing.snapshot.ownerId !== ownerId ||
            existing.snapshot.missionIds.founder !== founderMissionId ||
            existing.snapshot.missionIds.agentImprovement !== agentImprovementMissionId || !sameTasks) {
          throw new Error("Existing DMP sprint ID is bound to different missions or tasks.");
        }
      }
      const worker = await makeWorker();
      const result = await worker.runSprint(sprintId);
      return {
        sprintId,
        selectedAgentRole: built.selectedAgentRole,
        skippedAgentRoles: built.skippedAgentRoles,
        result
      };
    },

    async resume(sprintId, options = {}) {
      if (!ownerId) throw new Error("DMP resume requires an authenticated owner UUID.");
      const row = await sprintStore.get(sprintId, ownerId);
      const worker = await makeWorker();
      return worker.runSprint(row.snapshot.sprintId, options);
    },

    async status(sprintId) {
      if (!ownerId) throw new Error("DMP status requires an authenticated owner UUID.");
      const row = await sprintStore.get(sprintId, ownerId);
      return {
        sprintId: row.snapshot.sprintId,
        revision: row.revision,
        ownerId: row.requested_by,
        rotationCursor: row.snapshot.rotationCursor,
        agentImprovementSelection: row.snapshot.agentImprovementSelection,
        tasks: row.snapshot.tasks.map(task => ({
          taskId: task.taskId,
          objective: task.objective,
          engineeringTaskId: task.payload?.engineeringTaskId ?? null,
          workstreamKey: task.payload?.workstreamKey ?? null,
          dependencies: task.dependencies ?? [],
          resourceClaims: task.resourceClaims ?? [],
          track: task.track,
          agentRole: task.agentRole,
          kind: task.kind,
          status: task.status,
          attempts: task.attempts,
          checkpoint: task.checkpoint ? { recordedAt: task.checkpoint.recordedAt, sourceHash: task.checkpoint.sourceHash } : null,
          latestEvidence: task.testEvidence.at(-1) ?? null
        }))
      };
    },

    async runActive({ maxSprintsPerCycle = 5, now = Date.now() } = {}) {
      return runActiveDmpSprints({
        store: sprintStore,
        workerId,
        handlers,
        capabilityRegistry,
        guardianAuditStore,
        guardianReviewer,
        maxSprintsPerCycle,
        maxClaims: 5,
        leaseMs: 120_000,
        now
      });
    }
  });
}
