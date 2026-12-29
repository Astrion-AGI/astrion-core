const OWNER_REPO = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,98}[A-Za-z0-9])?$/;
const DEFAULT_GITHUB_OWNER = process.env.ASTRION_GITHUB_OWNER || "Astrion-AGI";
const DEFAULT_GITHUB_REPO = process.env.ASTRION_GITHUB_REPO || "astrion-core";

const EMPTY_COMMANDS = new Set(["start","status","stop","inspect","browser_health","github_status","github_repositories","codespaces_status","codespaces_start","codespaces_stop","codespaces_restart"]);
const GITHUB_REPO_COMMANDS = new Set(["github_issues","github_pulls","github_workflows"]);
const GITHUB_ACTION_COMMANDS = new Set(["github_dispatch_racing_proposal","github_racing_proposal_status"]);
const WORKSPACE_COMMANDS = new Set(["workspace_status","workspace_read","workspace_apply","workspace_test","code_generate","code_repair" ,"engineering_task_create","engineering_task_get","engineering_task_transition","engineering_task_attach","engineering_task_coordinate_proposal","engineering_task_approve","dmp_start","dmp_resume","dmp_status"]);
const COMMANDS = new Set([...EMPTY_COMMANDS,...GITHUB_REPO_COMMANDS,...GITHUB_ACTION_COMMANDS,...WORKSPACE_COMMANDS,"navigate","research","video_research","plan","prepare","execute"]);

function validateDmpTaskDescriptor(value, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("DMP " + label + " descriptor is required.");
  const kind = value.kind ?? (value.domain === "racing" ? "racing_task" : value.domain === "product" ? "product_task" : "engineering_task");
  if (!["engineering_task", "product_task", "racing_task", "research_task", "browser_task"].includes(kind) ||
      typeof value.sprintTaskId !== "string" || !/^[a-z0-9][a-z0-9-]{7,63}$/.test(value.sprintTaskId) ||
      typeof value.objective !== "string" || !value.objective.trim() || value.objective.length > 1000 ||
      (value.context !== undefined && (typeof value.context !== "string" || value.context.length > 2500))) {
    throw new Error("DMP " + label + " descriptor failed bounded task validation.");
  }
  if (kind === "research_task" || kind === "browser_task") {
    const allowed = new Set(["sprintTaskId", "objective", "kind", "context", ...(kind === "research_task" ? ["urls"] : ["url"])]);
    if (Object.keys(value).some(key => !allowed.has(key))) throw new Error("DMP " + label + " browser descriptor contains unsupported fields.");
    const urls = kind === "research_task" ? value.urls : [value.url];
    if (!Array.isArray(urls) || urls.length < 1 || urls.length > (kind === "research_task" ? 5 : 1) ||
        urls.some(url => typeof url !== "string" || !/^https:\/\//i.test(url) || url.length > 2048) ||
        new Set(urls).size !== urls.length) throw new Error("DMP " + label + " requires 1–5 unique public HTTPS URL(s).");
    return { sprintTaskId: value.sprintTaskId, objective: value.objective.trim(), kind, context: value.context ?? "", urls: [...urls] };
  }
  const allowed = new Set(["sprintTaskId", "engineeringTaskId", "objective", "repository", "baseRef", "domain", "kind", "paths", "context", "evidence", "suite"]);
  const paths = value.paths;
  const domain = kind === "product_task" ? "product" : kind === "racing_task" ? "racing" : (value.domain ?? "engineering");
  const extensions = new Set([".gd", ".tscn", ".tres", ".gdshader", ".js", ".mjs", ".cjs", ".ts", ".tsx", ".jsx", ".json", ".md", ".html", ".css", ".yml", ".yaml"]);
  if (Object.keys(value).some(key => !allowed.has(key)) ||
      typeof value.engineeringTaskId !== "string" || !/^[a-z0-9][a-z0-9-]{7,63}$/.test(value.engineeringTaskId) ||
      typeof value.repository !== "string" || value.repository !== DEFAULT_GITHUB_OWNER + "/" + DEFAULT_GITHUB_REPO ||
      typeof value.baseRef !== "string" || !/^[A-Za-z0-9._/-]{1,120}$/.test(value.baseRef) || value.baseRef.includes("..") ||
      !["engineering", "product", "racing"].includes(domain) ||
      (kind === "product_task" && domain !== "product") || (kind === "racing_task" && domain !== "racing") ||
      (kind === "engineering_task" && domain !== "engineering") ||
      !Array.isArray(paths) || paths.length < 1 || paths.length > 8 || new Set(paths).size !== paths.length ||
      paths.some(filePath => typeof filePath !== "string" ||
        !/^(?:agents|evo|product|research|prototype|games)\/[A-Za-z0-9._/-]+$/.test(filePath) ||
        filePath.startsWith("/") || filePath.includes("\\") ||
        filePath.split("/").some(part => !part || part === "." || part === "..") ||
        /(?:^|\/)(?:\.git|\.github|\.devcontainer|node_modules|dist|build|coverage|\.env(?:\.|$)|secrets?)(?:\/|$)/i.test(filePath) ||
        !extensions.has(filePath.slice(filePath.lastIndexOf("."))) ||
        ["package.json", "package-lock.json", "pnpm-lock.yaml", "yarn.lock"].includes(filePath.split("/").at(-1)) ||
        (domain === "racing" && !filePath.startsWith("games/astrion-racing/")) ||
        (domain === "product" && !filePath.startsWith("product/"))) ||
      (value.evidence !== undefined && (!Array.isArray(value.evidence) || value.evidence.length > 12 ||
        value.evidence.some(item => typeof item !== "string" || !item.trim() || item.length > 700))) ||
      !["code-agent", "browser-agent"].includes(value.suite)) {
    throw new Error("DMP " + label + " descriptor failed bounded engineering-task validation.");
  }
  return {
    sprintTaskId: value.sprintTaskId, engineeringTaskId: value.engineeringTaskId, objective: value.objective.trim(),
    repository: value.repository, baseRef: value.baseRef, domain, kind, paths: [...paths],
    context: value.context ?? "", evidence: value.evidence ?? [], suite: value.suite
  };
}

export function validateControlCommand(row) {
  if (!row || typeof row !== "object" || !COMMANDS.has(row.command)) {
    throw new Error("Unsupported remote command.");
  }
  const payload = row.payload && typeof row.payload === "object" && !Array.isArray(row.payload) ? row.payload : {};
  const keys = Object.keys(payload);
  const exact = (...allowed) => {
    if (keys.some(key => !allowed.includes(key))) throw new Error("Command contains unsupported payload fields.");
  };
  if (EMPTY_COMMANDS.has(row.command)) {
    exact();
  } else if (GITHUB_ACTION_COMMANDS.has(row.command)) {
    if (row.command === "github_racing_proposal_status") { exact(); return {}; }
    exact("sourceRef", "objective");
    if (payload.sourceRef !== undefined && payload.sourceRef !== "feat/racing-ai-wet-traffic-braking") {
      throw new Error("E.V.O. may dispatch only the current allowlisted ASTRION Racing source branch.");
    }
    if (payload.objective !== undefined && (typeof payload.objective !== "string" || !payload.objective.trim() || payload.objective.length > 1000)) {
      throw new Error("Racing proposal objective must contain 1–1000 characters.");
    }
    return {
      sourceRef: "feat/racing-ai-wet-traffic-braking",
      ...(payload.objective === undefined ? {} : { objective: payload.objective.trim() })
    };
  } else if (GITHUB_REPO_COMMANDS.has(row.command)) {
    exact("owner", "repo", "state");
    const owner = payload.owner ?? DEFAULT_GITHUB_OWNER;
    const repo = payload.repo ?? DEFAULT_GITHUB_REPO;
    if (typeof owner !== "string" || !OWNER_REPO.test(owner) ||
        typeof repo !== "string" || !OWNER_REPO.test(repo)) {
      throw new Error(row.command + " requires a valid owner and repository.");
    }
    if (payload.state !== undefined && !["open", "closed", "all"].includes(payload.state)) {
      throw new Error("GitHub state must be open, closed, or all.");
    }
    return { ...payload, owner, repo };
  } else if (row.command === "dmp_start") {
    exact("sprintId", "founderMissionId", "agentImprovementMissionId", "founder", "agentImprovement", "maxConcurrency");
    if (typeof payload.sprintId !== "string" || !/^[a-z0-9][a-z0-9-]{7,63}$/.test(payload.sprintId) ||
        typeof payload.founderMissionId !== "string" || !/^[a-z0-9][a-z0-9-]{7,63}$/.test(payload.founderMissionId) ||
        typeof payload.agentImprovementMissionId !== "string" || !/^[a-z0-9][a-z0-9-]{7,63}$/.test(payload.agentImprovementMissionId) ||
        (payload.maxConcurrency !== undefined && (!Number.isInteger(payload.maxConcurrency) || payload.maxConcurrency < 1 || payload.maxConcurrency > 4))) {
      throw new Error("dmp_start requires valid sprint/mission IDs and bounded concurrency.");
    }
    const founder = validateDmpTaskDescriptor(payload.founder, "founder");
    const agentImprovement = validateDmpTaskDescriptor(payload.agentImprovement, "agent-improvement");
    if (agentImprovement.domain !== "engineering") throw new Error("Mission B must target the implemented E.V.O. engineering agent.");
    return {
      sprintId: payload.sprintId,
      founderMissionId: payload.founderMissionId,
      agentImprovementMissionId: payload.agentImprovementMissionId,
      founder,
      agentImprovement,
      maxConcurrency: payload.maxConcurrency ?? 2
    };
  } else if (row.command === "dmp_resume" || row.command === "dmp_status") {
    exact("sprintId");
    if (typeof payload.sprintId !== "string" || !/^[a-z0-9][a-z0-9-]{7,63}$/.test(payload.sprintId)) {
      throw new Error(row.command + " requires a valid sprint ID.");
    }
    return { sprintId: payload.sprintId };
} else if (row.command === "engineering_task_create") {
    exact("taskId", "objective", "repository", "baseRef");
    if (typeof payload.taskId !== "string" || !/^[a-z0-9][a-z0-9-]{7,63}$/.test(payload.taskId) ||
        typeof payload.objective !== "string" || !payload.objective.trim() || payload.objective.length > 1000 ||
        typeof payload.repository !== "string" || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(payload.repository) ||
        typeof payload.baseRef !== "string" || !/^[A-Za-z0-9._/-]{1,120}$/.test(payload.baseRef) || payload.baseRef.includes("..")) {
      throw new Error("engineering_task_create requires a bounded objective, safe repository, base ref and task ID.");
    }
  } else if (row.command === "engineering_task_get") {
    exact("taskId");
    if (typeof payload.taskId !== "string" || !/^[a-z0-9][a-z0-9-]{7,63}$/.test(payload.taskId)) throw new Error("engineering_task_get requires a valid task ID.");
  } else if (row.command === "engineering_task_transition") {
    exact("taskId", "to", "message", "evidence");
    if (typeof payload.taskId !== "string" || !/^[a-z0-9][a-z0-9-]{7,63}$/.test(payload.taskId) ||
        !["inspecting", "planning", "testing", "repairing", "ready_for_review", "blocked", "failed", "cancelled"].includes(payload.to) ||
        typeof payload.message !== "string" || !payload.message.trim() || payload.message.length > 2000 ||
        (payload.evidence !== undefined && (!payload.evidence || typeof payload.evidence !== "object" || Array.isArray(payload.evidence) || JSON.stringify(payload.evidence).length > 30000))) {
      throw new Error("engineering_task_transition requires a valid task ID, allowed state, bounded message and optional bounded evidence object.");
    }
  } else if (row.command === "engineering_task_attach") {
    exact("taskId", "plan", "proposal", "repairAttempt");
    if (typeof payload.taskId !== "string" || !/^[a-z0-9][a-z0-9-]{7,63}$/.test(payload.taskId) ||
        !Array.isArray(payload.plan) || !payload.proposal || typeof payload.proposal !== "object" || Array.isArray(payload.proposal) ||
        (payload.repairAttempt !== undefined && (!Number.isInteger(payload.repairAttempt) || payload.repairAttempt < 0 || payload.repairAttempt > 2)) ||
        JSON.stringify(payload).length > 2_000_000) throw new Error("engineering_task_attach requires a bounded plan, code proposal and repair count.");
  } else if (row.command === "engineering_task_coordinate_proposal") {
    exact("taskId", "domain", "paths", "context", "evidence", "previousProposal", "testOutput", "attempt");
    const allowedExtensions = new Set([".gd", ".tscn", ".tres", ".gdshader", ".js", ".mjs", ".cjs", ".ts", ".tsx", ".jsx", ".json", ".md", ".html", ".css", ".yml", ".yaml"]);
    const paths = payload.paths;
    if (typeof payload.taskId !== "string" || !/^[a-z0-9][a-z0-9-]{7,63}$/.test(payload.taskId) ||
        !["engineering", "product", "racing"].includes(payload.domain) ||
        !Array.isArray(paths) || paths.length < 1 || paths.length > 8 ||
        paths.some(filePath => typeof filePath !== "string" ||
          !/^(?:agents|evo|product|research|prototype|games)\/[A-Za-z0-9._/-]+$/.test(filePath) ||
          filePath.startsWith("/") || filePath.includes("\\") ||
          filePath.split("/").some(part => !part || part === "." || part === "..") ||
          /(?:^|\/)(?:\.git|\.github|\.devcontainer|node_modules|dist|build|coverage|\.env(?:\.|$)|secrets?)(?:\/|$)/i.test(filePath) ||
          !allowedExtensions.has(filePath.slice(filePath.lastIndexOf("."))) ||
          ["package.json", "package-lock.json", "pnpm-lock.yaml", "yarn.lock"].includes(filePath.split("/").at(-1))) ||
        new Set(paths).size !== paths.length ||
        (payload.domain === "racing" && paths.some(filePath => !filePath.startsWith("games/astrion-racing/"))) ||
        (payload.domain === "product" && paths.some(filePath => !filePath.startsWith("product/"))) ||
        (payload.context !== undefined && (typeof payload.context !== "string" || payload.context.length > 2500)) ||
        (payload.evidence !== undefined && (!Array.isArray(payload.evidence) || payload.evidence.length > 12 ||
          payload.evidence.some(item => typeof item !== "string" || !item.trim() || item.length > 700))) ||
        ((payload.previousProposal !== undefined || payload.testOutput !== undefined || payload.attempt !== undefined) &&
          (!payload.previousProposal || typeof payload.previousProposal !== "object" || Array.isArray(payload.previousProposal) ||
           !Array.isArray(payload.previousProposal.files) || payload.previousProposal.files.length < 1 || payload.previousProposal.files.length > 20 ||
           payload.previousProposal.files.some(file => !file || typeof file.path !== "string" || !paths.includes(file.path) ||
             !["update", "replace"].includes(file.operation) || (file.operation === "update" && typeof file.content !== "string") || (file.operation === "replace" && (typeof file.search !== "string" || !file.search.trim() || typeof file.replace !== "string" || !file.replace.trim() || typeof file.resultSha !== "string" || !/^[a-f0-9]{40}$/i.test(file.resultSha))) || typeof file.expectedSha !== "string" || !/^[a-f0-9]{40}$/i.test(file.expectedSha)) ||
           typeof payload.testOutput !== "string" || !payload.testOutput.trim() || payload.testOutput.length > 24000 ||
           !Number.isInteger(payload.attempt) || payload.attempt < 1 || payload.attempt > 2 ||
           new Set(payload.previousProposal.files.map(file => file.path)).size !== payload.previousProposal.files.length ||
           payload.previousProposal.files.length !== paths.length)) ||
        JSON.stringify(payload).length > 1_100_000) {
      throw new Error("engineering_task_coordinate_proposal requires a valid task ID, domain, 1–8 allowlisted source paths and bounded context/evidence.");
    }
  } else if (row.command === "engineering_task_approve") {
    exact("taskId", "taskHash");
    if (typeof payload.taskId !== "string" || !/^[a-z0-9][a-z0-9-]{7,63}$/.test(payload.taskId) ||
        typeof payload.taskHash !== "string" || !/^[a-f0-9]{64}$/.test(payload.taskHash)) {
      throw new Error("engineering_task_approve requires a task ID and exact proposal hash.");
    }
  } else if (row.command === "workspace_status") {
    exact("taskId");
    if (payload.taskId !== undefined && (typeof payload.taskId !== "string" || !/^[a-z0-9][a-z0-9-]{7,63}$/.test(payload.taskId))) throw new Error("workspace_status taskId is invalid.");
  } else if (row.command === "workspace_read") {
    exact("taskId", "path");
    if (payload.taskId !== undefined && (typeof payload.taskId !== "string" || !/^[a-z0-9][a-z0-9-]{7,63}$/.test(payload.taskId))) throw new Error("workspace_read taskId is invalid.");
    if (typeof payload.path !== "string" || !/^(?:agents|evo|product|research|prototype|games)\/[A-Za-z0-9._/-]+$/.test(payload.path) ||
        payload.path.split("/").some(part => !part || part === "." || part === "..") ||
        payload.path.includes("\\") || /(?:^|\/)(?:\.git|\.github|\.devcontainer|node_modules|\.env(?:\.|$)|secrets?)(?:\/|$)/i.test(payload.path) ||
        ["package.json", "package-lock.json", "pnpm-lock.yaml", "yarn.lock"].includes(payload.path.split("/").at(-1))) {
      throw new Error("workspace_read requires one allowlisted relative path.");
    }
  } else if (row.command === "workspace_apply") {
    exact("taskId", "task", "approval");
    if (typeof payload.taskId !== "string" || !/^[a-z0-9][a-z0-9-]{7,63}$/.test(payload.taskId) ||
        !payload.task || typeof payload.task !== "object" || Array.isArray(payload.task) ||
        !payload.approval || typeof payload.approval !== "object" || Array.isArray(payload.approval) ||
        JSON.stringify(payload).length > 1_100_000) throw new Error("workspace_apply requires a bounded task and its exact approval.");
  } else if (row.command === "code_generate") {
    exact("goal", "files");
    if (typeof payload.goal !== "string" || !payload.goal.trim() || payload.goal.length > 1000 || !Array.isArray(payload.files)) throw new Error("code_generate requires a bounded goal and source snapshots.");
  } else if (row.command === "code_repair") {
    exact("goal", "previousTask", "files", "testOutput", "attempt");
    if (typeof payload.goal !== "string" || payload.goal.length > 1000 || !Array.isArray(payload.files) || typeof payload.testOutput !== "string" || payload.testOutput.length > 24000 || !Number.isInteger(payload.attempt) || payload.attempt < 1 || payload.attempt > 2) throw new Error("code_repair requires bounded task, source and test-failure evidence.");
  } else if (row.command === "workspace_test") {
    exact("taskId", "suite");
    if (typeof payload.taskId !== "string" || !/^[a-z0-9][a-z0-9-]{7,63}$/.test(payload.taskId) ||
        !["code-agent", "browser-agent"].includes(payload.suite)) throw new Error("workspace_test requires a valid task ID and approved test suite.");
  } else if (row.command === "navigate") {
    exact("url");
    if (typeof payload.url !== "string" || !payload.url.trim() || payload.url.length > 2048) {
      throw new Error("navigate requires one URL up to 2048 characters.");
    }
  } else if (row.command === "plan") {
    exact("goal");
    if (typeof payload.goal !== "string" || !payload.goal.trim() || payload.goal.length > 1000) {
      throw new Error("plan requires a task between 1 and 1000 characters.");
    }
  } else if (row.command === "prepare") {
    exact("action");
    if (!payload.action || typeof payload.action !== "object" || Array.isArray(payload.action) ||
        JSON.stringify(payload.action).length > 4000) {
      throw new Error("prepare requires one bounded structured action.");
    }
  } else if (row.command === "execute") {
    exact("approvalId");
    if (typeof payload.approvalId !== "string" || !/^[a-f0-9]{36}$/.test(payload.approvalId)) {
      throw new Error("execute requires a valid one-time approval ID.");
    }
  }
  return payload;
}

export function createBrowserApiRequest(command, payload) {
  if (command === "github_dispatch_racing_proposal" || command === "github_racing_proposal_status") return { githubAction: command, payload };
  if (command === "engineering_task_create") return { workspace: "engineering-task-create", payload };
  if (command === "engineering_task_get") return { workspace: "engineering-task-get", payload };
  if (command === "engineering_task_transition") return { workspace: "engineering-task-transition", payload };
  if (command === "engineering_task_attach") return { workspace: "engineering-task-attach", payload };
  if (command === "engineering_task_coordinate_proposal") return { workspace: "engineering-task-coordinate-proposal", payload };
  if (command === "engineering_task_approve") return { workspace: "engineering-task-approve", payload };
  if (command === "workspace_status") return { workspace: "status", payload };
  if (command === "workspace_read") return { workspace: "read", payload };
  if (command === "workspace_apply") return { workspace: "apply", payload };
  if (command === "workspace_test") return { workspace: "test", payload };
  if (command === "code_generate") return { workspace: "code-generate", payload };
  if (command === "code_repair") return { workspace: "code-repair", payload };
  if (command === "codespaces_status") return { path: "/integrations/codespaces/status", method: "GET" };
  if (command === "codespaces_start") return { path: "/integrations/codespaces/control", method: "POST", body: { action: "start", confirmation: "START" } };
  if (command === "codespaces_stop") return { path: "/integrations/codespaces/control", method: "POST", body: { action: "stop", confirmation: "STOP" } };
  if (command === "codespaces_restart") return { path: "/integrations/codespaces/control", method: "POST", body: { action: "restart", confirmation: "RESTART" } };
  if (command === "github_status") return { path: "/integrations/github/status", method: "GET" };
  if (command === "github_repositories") return { path: "/integrations/github/repositories", method: "GET" };
  if (command === "github_issues") return { path: "/integrations/github/repos/" + encodeURIComponent(payload.owner) + "/" + encodeURIComponent(payload.repo) + "/issues" + (payload.state ? "?state=" + encodeURIComponent(payload.state) : ""), method: "GET" };
  if (command === "github_pulls") return { path: "/integrations/github/repos/" + encodeURIComponent(payload.owner) + "/" + encodeURIComponent(payload.repo) + "/pulls" + (payload.state ? "?state=" + encodeURIComponent(payload.state) : ""), method: "GET" };
  if (command === "github_workflows") return { path: "/integrations/github/repos/" + encodeURIComponent(payload.owner) + "/" + encodeURIComponent(payload.repo) + "/workflows", method: "GET" };
  if (command === "navigate") return { path: "/navigate", method: "POST", body: { url: payload.url } };
  if (command === "inspect") return { path: "/inspect", method: "GET" };
  if (command === "plan") return { path: "/plan", method: "POST", body: { goal: payload.goal } };
  if (command === "prepare") return { path: "/prepare", method: "POST", body: payload.action };
  if (command === "execute") return { path: "/execute", method: "POST", body: { approvalId: payload.approvalId } };
  return null;
}

export const CONTROL_COMMANDS = Object.freeze([...COMMANDS]);

const RETRYABLE_READ_COMMANDS = new Set([
  "status", "inspect", "github_status", "github_repositories", "codespaces_status",
  "github_issues", "github_pulls", "github_workflows", "github_racing_proposal_status"
]);

export function isRetryableControlFailure(command, error) {
  if (!RETRYABLE_READ_COMMANDS.has(command)) return false;
  const status = Number(error?.statusCode);
  if ([408, 425, 429].includes(status) || (status >= 500 && status <= 599)) return true;
  if (error?.name === "AbortError" || error?.name === "TimeoutError") return true;
  if (error instanceof TypeError) {
    return /fetch|network|socket|connect|econn|enotfound|timed out/i.test(String(error.message || ""));
  }
  return false;
}
  } else if (row.command === "engineering_task_create") {
    exact("taskId", "objective", "repository", "baseRef");
    if (typeof payload.taskId !== "string" || !/^[a-z0-9][a-z0-9-]{7,63}$/.test(payload.taskId) ||
        typeof payload.objective !== "string" || !payload.objective.trim() || payload.objective.length > 1000 ||
        typeof payload.repository !== "string" || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(payload.repository) ||
        typeof payload.baseRef !== "string" || !/^[A-Za-z0-9._/-]{1,120}$/.test(payload.baseRef) || payload.baseRef.includes("..")) {
      throw new Error("engineering_task_create requires a bounded objective, safe repository, base ref and task ID.");
    }
  } else if (row.command === "engineering_task_get") {
    exact("taskId");
    if (typeof payload.taskId !== "string" || !/^[a-z0-9][a-z0-9-]{7,63}$/.test(payload.taskId)) throw new Error("engineering_task_get requires a valid task ID.");
  } else if (row.command === "engineering_task_transition") {
    exact("taskId", "to", "message", "evidence");
    if (typeof payload.taskId !== "string" || !/^[a-z0-9][a-z0-9-]{7,63}$/.test(payload.taskId) ||
        !["inspecting", "planning", "testing", "repairing", "ready_for_review", "blocked", "failed", "cancelled"].includes(payload.to) ||
        typeof payload.message !== "string" || !payload.message.trim() || payload.message.length > 2000 ||
        (payload.evidence !== undefined && (!payload.evidence || typeof payload.evidence !== "object" || Array.isArray(payload.evidence) || JSON.stringify(payload.evidence).length > 30000))) {
      throw new Error("engineering_task_transition requires a valid task ID, allowed state, bounded message and optional bounded evidence object.");
    }
  } else if (row.command === "engineering_task_attach") {
    exact("taskId", "plan", "proposal", "repairAttempt");
    if (typeof payload.taskId !== "string" || !/^[a-z0-9][a-z0-9-]{7,63}$/.test(payload.taskId) ||
        !Array.isArray(payload.plan) || !payload.proposal || typeof payload.proposal !== "object" || Array.isArray(payload.proposal) ||
        (payload.repairAttempt !== undefined && (!Number.isInteger(payload.repairAttempt) || payload.repairAttempt < 0 || payload.repairAttempt > 2)) ||
        JSON.stringify(payload).length > 2_000_000) throw new Error("engineering_task_attach requires a bounded plan, code proposal and repair count.");
  } else if (row.command === "engineering_task_coordinate_proposal") {
    exact("taskId", "domain", "paths", "context", "evidence", "previousProposal", "testOutput", "attempt");
    const allowedExtensions = new Set([".gd", ".tscn", ".tres", ".gdshader", ".js", ".mjs", ".cjs", ".ts", ".tsx", ".jsx", ".json", ".md", ".html", ".css", ".yml", ".yaml"]);
    const paths = payload.paths;
    if (typeof payload.taskId !== "string" || !/^[a-z0-9][a-z0-9-]{7,63}$/.test(payload.taskId) ||
        !["engineering", "product", "racing"].includes(payload.domain) ||
        !Array.isArray(paths) || paths.length < 1 || paths.length > 8 ||
        paths.some(filePath => typeof filePath !== "string" ||
          !/^(?:agents|evo|product|research|prototype|games)\/[A-Za-z0-9._/-]+$/.test(filePath) ||
          filePath.startsWith("/") || filePath.includes("\\") ||
          filePath.split("/").some(part => !part || part === "." || part === "..") ||
          /(?:^|\/)(?:\.git|\.github|\.devcontainer|node_modules|dist|build|coverage|\.env(?:\.|$)|secrets?)(?:\/|$)/i.test(filePath) ||
          !allowedExtensions.has(filePath.slice(filePath.lastIndexOf("."))) ||
          ["package.json", "package-lock.json", "pnpm-lock.yaml", "yarn.lock"].includes(filePath.split("/").at(-1))) ||
        new Set(paths).size !== paths.length ||
        (payload.domain === "racing" && paths.some(filePath => !filePath.startsWith("games/astrion-racing/"))) ||
        (payload.context !== undefined && (typeof payload.context !== "string" || payload.context.length > 2500)) ||
        (payload.evidence !== undefined && (!Array.isArray(payload.evidence) || payload.evidence.length > 12 ||
          payload.evidence.some(item => typeof item !== "string" || !item.trim() || item.length > 700))) ||
        ((payload.previousProposal !== undefined || payload.testOutput !== undefined || payload.attempt !== undefined) &&
          (!payload.previousProposal || typeof payload.previousProposal !== "object" || Array.isArray(payload.previousProposal) ||
           !Array.isArray(payload.previousProposal.files) || payload.previousProposal.files.length < 1 || payload.previousProposal.files.length > 20 ||
           payload.previousProposal.files.some(file => !file || typeof file.path !== "string" || !paths.includes(file.path) ||
             !["update", "replace"].includes(file.operation) || (file.operation === "update" && typeof file.content !== "string") || (file.operation === "replace" && (typeof file.search !== "string" || !file.search.trim() || typeof file.replace !== "string" || !file.replace.trim() || typeof file.resultSha !== "string" || !/^[a-f0-9]{40}$/i.test(file.resultSha))) || typeof file.expectedSha !== "string" || !/^[a-f0-9]{40}$/i.test(file.expectedSha)) ||
           typeof payload.testOutput !== "string" || !payload.testOutput.trim() || payload.testOutput.length > 24000 ||
           !Number.isInteger(payload.attempt) || payload.attempt < 1 || payload.attempt > 2 ||
           new Set(payload.previousProposal.files.map(file => file.path)).size !== payload.previousProposal.files.length ||
           payload.previousProposal.files.length !== paths.length)) ||
        JSON.stringify(payload).length > 1_100_000) {
      throw new Error("engineering_task_coordinate_proposal requires a valid task ID, domain, 1–8 allowlisted source paths and bounded context/evidence.");
    }
  } else if (row.command === "engineering_task_approve") {
    exact("taskId", "taskHash");
    if (typeof payload.taskId !== "string" || !/^[a-z0-9][a-z0-9-]{7,63}$/.test(payload.taskId) ||
        typeof payload.taskHash !== "string" || !/^[a-f0-9]{64}$/.test(payload.taskHash)) {
      throw new Error("engineering_task_approve requires a task ID and exact proposal hash.");
    }
  } else if (row.command === "workspace_status") {
    exact("taskId");
    if (payload.taskId !== undefined && (typeof payload.taskId !== "string" || !/^[a-z0-9][a-z0-9-]{7,63}$/.test(payload.taskId))) throw new Error("workspace_status taskId is invalid.");
  } else if (row.command === "workspace_read") {
    exact("taskId", "path");
    if (payload.taskId !== undefined && (typeof payload.taskId !== "string" || !/^[a-z0-9][a-z0-9-]{7,63}$/.test(payload.taskId))) throw new Error("workspace_read taskId is invalid.");
    if (typeof payload.path !== "string" || !/^(?:agents|evo|product|research|prototype|games)\/[A-Za-z0-9._/-]+$/.test(payload.path) ||
        payload.path.split("/").some(part => !part || part === "." || part === "..") ||
        payload.path.includes("\\") || /(?:^|\/)(?:\.git|\.github|\.devcontainer|node_modules|\.env(?:\.|$)|secrets?)(?:\/|$)/i.test(payload.path) ||
        ["package.json", "package-lock.json", "pnpm-lock.yaml", "yarn.lock"].includes(payload.path.split("/").at(-1))) {
      throw new Error("workspace_read requires one allowlisted relative path.");
    }
  } else if (row.command === "workspace_apply") {
    exact("taskId", "task", "approval");
    if (typeof payload.taskId !== "string" || !/^[a-z0-9][a-z0-9-]{7,63}$/.test(payload.taskId) ||
        !payload.task || typeof payload.task !== "object" || Array.isArray(payload.task) ||
        !payload.approval || typeof payload.approval !== "object" || Array.isArray(payload.approval) ||
        JSON.stringify(payload).length > 1_100_000) throw new Error("workspace_apply requires a bounded task and its exact approval.");
  } else if (row.command === "code_generate") {
    exact("goal", "files");
    if (typeof payload.goal !== "string" || !payload.goal.trim() || payload.goal.length > 1000 || !Array.isArray(payload.files)) throw new Error("code_generate requires a bounded goal and source snapshots.");
  } else if (row.command === "code_repair") {
    exact("goal", "previousTask", "files", "testOutput", "attempt");
    if (typeof payload.goal !== "string" || payload.goal.length > 1000 || !Array.isArray(payload.files) || typeof payload.testOutput !== "string" || payload.testOutput.length > 24000 || !Number.isInteger(payload.attempt) || payload.attempt < 1 || payload.attempt > 2) throw new Error("code_repair requires bounded task, source and test-failure evidence.");
  } else if (row.command === "workspace_test") {
    exact("taskId", "suite");
    if (typeof payload.taskId !== "string" || !/^[a-z0-9][a-z0-9-]{7,63}$/.test(payload.taskId) ||
        !["code-agent", "browser-agent"].includes(payload.suite)) throw new Error("workspace_test requires a valid task ID and approved test suite.");
  } else if (row.command === "video_research") {
    exact("query", "targetUrl", "maxVideos");
    const query = payload.query ?? "";
    const targetUrl = payload.targetUrl ?? "";
    if (typeof query !== "string" || query.length > 180 ||
        typeof targetUrl !== "string" || targetUrl.length > 2048 ||
        (!query.trim() && !targetUrl.trim())) {
      throw new Error("video_research requires a topic up to 180 characters or a supported public video URL.");
    }
    if (targetUrl.trim()) {
      let url;
      try { url = new URL(targetUrl); } catch { throw new Error("video_research target URL must be valid HTTPS."); }
      const host = url.hostname.toLowerCase();
      const supported = ["youtube.com","www.youtube.com","m.youtube.com","youtu.be","www.youtu.be","youtube-nocookie.com","www.youtube-nocookie.com","twitch.tv","www.twitch.tv","m.twitch.tv","clips.twitch.tv"].includes(host);
      if (url.protocol !== "https:" || url.username || url.password || !supported) throw new Error("video_research target must be a public YouTube or Twitch URL.");
    }
    if (payload.maxVideos !== undefined && (!Number.isInteger(payload.maxVideos) || payload.maxVideos < 1 || payload.maxVideos > 2)) {
      throw new Error("video_research maxVideos must be 1 or 2.");
    }
    return { query: query.trim(), targetUrl: targetUrl.trim(), ...(payload.maxVideos === undefined ? {} : { maxVideos: payload.maxVideos }) };
  } else if (row.command === "research") {
    exact("query", "targetUrl", "maxPages", "maxTextChars");
    const query = payload.query ?? "";
    const targetUrl = payload.targetUrl ?? "";
    if (typeof query !== "string" || query.length > 300 ||
        typeof targetUrl !== "string" || targetUrl.length > 2048 ||
        (!query.trim() && !targetUrl.trim())) {
      throw new Error("research requires a question up to 300 characters or a public HTTPS start URL.");
    }
    if (targetUrl.trim()) {
      let url;
      try { url = new URL(targetUrl); } catch { throw new Error("research start URL must be valid HTTPS."); }
      if (url.protocol !== "https:" || url.username || url.password) throw new Error("research start URL must be public HTTPS without embedded credentials.");
    }
    if (payload.maxPages !== undefined && (!Number.isInteger(payload.maxPages) || payload.maxPages < 1 || payload.maxPages > 12)) {
      throw new Error("research maxPages must be an integer from 1 to 12.");
    }
    if (payload.maxTextChars !== undefined && (!Number.isInteger(payload.maxTextChars) || payload.maxTextChars < 1000 || payload.maxTextChars > 12000)) {
      throw new Error("research maxTextChars must be an integer from 1000 to 12000.");
    }
    return { query: query.trim(), targetUrl: targetUrl.trim(), ...(payload.maxPages === undefined ? {} : { maxPages: payload.maxPages }), ...(payload.maxTextChars === undefined ? {} : { maxTextChars: payload.maxTextChars }) };
  } else if (row.command === "navigate") {
    exact("url");
    if (typeof payload.url !== "string" || !payload.url.trim() || payload.url.length > 2048) {
      throw new Error("navigate requires one URL up to 2048 characters.");
    }
  } else if (row.command === "plan") {
    exact("goal");
    if (typeof payload.goal !== "string" || !payload.goal.trim() || payload.goal.length > 1000) {
      throw new Error("plan requires a task between 1 and 1000 characters.");
    }
  } else if (row.command === "prepare") {
    exact("action");
    if (!payload.action || typeof payload.action !== "object" || Array.isArray(payload.action) ||
        JSON.stringify(payload.action).length > 4000) {
      throw new Error("prepare requires one bounded structured action.");
    }
  } else if (row.command === "execute") {
    exact("approvalId");
    if (typeof payload.approvalId !== "string" || !/^[a-f0-9]{36}$/.test(payload.approvalId)) {
      throw new Error("execute requires a valid one-time approval ID.");
    }
  }
  return payload;
}

export function createBrowserApiRequest(command, payload) {
  if (command === "github_dispatch_racing_proposal" || command === "github_racing_proposal_status") return { githubAction: command, payload };
  if (command === "engineering_task_create") return { workspace: "engineering-task-create", payload };
  if (command === "engineering_task_get") return { workspace: "engineering-task-get", payload };
  if (command === "engineering_task_transition") return { workspace: "engineering-task-transition", payload };
  if (command === "engineering_task_attach") return { workspace: "engineering-task-attach", payload };
  if (command === "engineering_task_coordinate_proposal") return { workspace: "engineering-task-coordinate-proposal", payload };
  if (command === "engineering_task_approve") return { workspace: "engineering-task-approve", payload };
  if (command === "workspace_status") return { workspace: "status", payload };
  if (command === "workspace_read") return { workspace: "read", payload };
  if (command === "workspace_apply") return { workspace: "apply", payload };
  if (command === "workspace_test") return { workspace: "test", payload };
  if (command === "code_generate") return { workspace: "code-generate", payload };
  if (command === "code_repair") return { workspace: "code-repair", payload };
  if (command === "codespaces_status") return { path: "/integrations/codespaces/status", method: "GET" };
  if (command === "codespaces_start") return { path: "/integrations/codespaces/control", method: "POST", body: { action: "start", confirmation: "START" } };
  if (command === "codespaces_stop") return { path: "/integrations/codespaces/control", method: "POST", body: { action: "stop", confirmation: "STOP" } };
  if (command === "codespaces_restart") return { path: "/integrations/codespaces/control", method: "POST", body: { action: "restart", confirmation: "RESTART" } };
  if (command === "github_status") return { path: "/integrations/github/status", method: "GET" };
  if (command === "github_repositories") return { path: "/integrations/github/repositories", method: "GET" };
  if (command === "github_issues") return { path: "/integrations/github/repos/" + encodeURIComponent(payload.owner) + "/" + encodeURIComponent(payload.repo) + "/issues" + (payload.state ? "?state=" + encodeURIComponent(payload.state) : ""), method: "GET" };
  if (command === "github_pulls") return { path: "/integrations/github/repos/" + encodeURIComponent(payload.owner) + "/" + encodeURIComponent(payload.repo) + "/pulls" + (payload.state ? "?state=" + encodeURIComponent(payload.state) : ""), method: "GET" };
  if (command === "github_workflows") return { path: "/integrations/github/repos/" + encodeURIComponent(payload.owner) + "/" + encodeURIComponent(payload.repo) + "/workflows", method: "GET" };
  if (command === "navigate") return { path: "/navigate", method: "POST", body: { url: payload.url } };
  if (command === "research") return { path: "/research", method: "POST", body: payload };
  if (command === "video_research") return { path: "/video-research", method: "POST", body: payload };
  if (command === "inspect") return { path: "/inspect", method: "GET" };
  if (command === "plan") return { path: "/plan", method: "POST", body: { goal: payload.goal } };
  if (command === "prepare") return { path: "/prepare", method: "POST", body: payload.action };
  if (command === "execute") return { path: "/execute", method: "POST", body: { approvalId: payload.approvalId } };
  return null;
}

export const CONTROL_COMMANDS = Object.freeze([...COMMANDS]);

const RETRYABLE_READ_COMMANDS = new Set([
  "status", "inspect", "github_status", "github_repositories", "codespaces_status",
  "github_issues", "github_pulls", "github_workflows", "github_racing_proposal_status"
]);

export function isRetryableControlFailure(command, error) {
  if (!RETRYABLE_READ_COMMANDS.has(command)) return false;
  const status = Number(error?.statusCode);
  if ([408, 425, 429].includes(status) || (status >= 500 && status <= 599)) return true;
  if (error?.name === "AbortError" || error?.name === "TimeoutError") return true;
  if (error instanceof TypeError) {
    return /fetch|network|socket|connect|econn|enotfound|timed out/i.test(String(error.message || ""));
  }
  return false;
}

