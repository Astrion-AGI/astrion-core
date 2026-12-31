const OWNER_REPO = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,98}[A-Za-z0-9])?$/;
const DEFAULT_GITHUB_OWNER = process.env.ASTRION_GITHUB_OWNER || "Astrion-AGI";
const DEFAULT_GITHUB_REPO = process.env.ASTRION_GITHUB_REPO || "astrion-core";

const EMPTY_COMMANDS = new Set(["start","status","stop","inspect","browser_health","github_status","github_repositories","codespaces_status","codespaces_start","codespaces_stop","codespaces_restart"]);
const GITHUB_REPO_COMMANDS = new Set(["github_issues","github_pulls","github_workflows"]);
const GITHUB_ACTION_COMMANDS = new Set(["github_dispatch_racing_proposal","github_racing_proposal_status"]);
const DMP_COMMANDS = new Set(["dmp_start", "dmp_resume", "dmp_status"]);
const WORKSPACE_COMMANDS = new Set(["workspace_status","workspace_read","workspace_apply","workspace_test","code_generate","code_repair" ,"engineering_task_create","engineering_task_get","engineering_task_transition","engineering_task_attach","engineering_task_coordinate_proposal","engineering_task_approve"]);
const COMMANDS = new Set([...EMPTY_COMMANDS,...GITHUB_REPO_COMMANDS,...GITHUB_ACTION_COMMANDS,...WORKSPACE_COMMANDS,...DMP_COMMANDS,"navigate","research","video_research","plan","prepare","execute"]);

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
  } else if (DMP_COMMANDS.has(row.command)) {
    if (row.command === "dmp_resume" || row.command === "dmp_status") {
      exact("sprintId");
      if (typeof payload.sprintId !== "string" || !/^[a-z0-9][a-z0-9-]{7,63}$/.test(payload.sprintId)) {
        throw new Error("DMP resume/status requires a valid sprint ID.");
      }
    } else {
      exact("sprintId", "founderMissionId", "agentImprovementMissionId", "founder", "agentImprovement", "agentImprovements", "agentImprovementPlan", "maxConcurrency");
      const owner = row.requested_by;
      if (typeof owner !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(owner)) {
        throw new Error("DMP start requires an authenticated owner UUID.");
      }
      const id = value => typeof value === "string" && /^[a-z0-9][a-z0-9-]{7,63}$/.test(value);
      const validateTask = (task, label) => {
        if (!task || typeof task !== "object" || Array.isArray(task) || !id(task.sprintTaskId) ||
            typeof task.objective !== "string" || !task.objective.trim() || task.objective.length > 1000 ||
            (task.context !== undefined && (typeof task.context !== "string" || task.context.length > 2500))) {
          throw new Error("DMP " + label + " requires bounded engineering-task validation.");
        }
        const kind = task.kind ?? (task.domain === "racing" ? "racing_task" : task.domain === "product" ? "product_task" : "engineering_task");
        const dependencies = task.dependencies ?? [];
        if (!Array.isArray(dependencies) || dependencies.length > 4 || new Set(dependencies).size !== dependencies.length ||
            dependencies.some(dependency => !id(dependency) || dependency === task.sprintTaskId)) {
          throw new Error("DMP " + label + " dependencies are invalid.");
        }
        if (["research_task", "browser_task"].includes(kind)) {
          const urls = kind === "research_task" ? task.urls : [task.url];
          if (!Array.isArray(urls) || urls.length < 1 || urls.length > (kind === "research_task" ? 5 : 1) ||
              urls.some(url => typeof url !== "string" || url.length > 2048 || !/^https:\/\//i.test(url)) ||
              Object.keys(task).some(key => !["sprintTaskId","objective","kind","context","dependencies",kind === "research_task" ? "urls" : "url"].includes(key))) {
            throw new Error("DMP " + label + " requires bounded public HTTPS URLs.");
          }
          return { ...task, kind, dependencies: [...dependencies], urls: [...urls] };
        }
        const domain = kind === "product_task" ? "product" : kind === "racing_task" ? "racing" : (task.domain ?? "engineering");
        const paths = task.paths;
        const allowedFields = new Set(["sprintTaskId","engineeringTaskId","objective","repository","baseRef","domain","paths","context","evidence","suite","kind","dependencies"]);
        const allowedExtensions = new Set([".gd",".tscn",".tres",".gdshader",".js",".mjs",".cjs",".ts",".tsx",".jsx",".json",".md",".html",".css",".yml",".yaml"]);
        if (Object.keys(task).some(key => !allowedFields.has(key)) ||
            !["engineering_task","product_task","racing_task"].includes(kind) ||
            !id(task.engineeringTaskId) || typeof task.repository !== "string" ||
            !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(task.repository) ||
            typeof task.baseRef !== "string" || !/^[A-Za-z0-9._/-]{1,120}$/.test(task.baseRef) || task.baseRef.includes("..") || task.baseRef.startsWith("-") ||
            !Array.isArray(paths) || paths.length < 1 || paths.length > 8 || new Set(paths).size !== paths.length ||
            !["engineering","product","racing"].includes(domain) ||
            (kind === "product_task" && domain !== "product") || (kind === "racing_task" && domain !== "racing") ||
            (kind === "engineering_task" && domain !== "engineering") ||
            paths.some(p => typeof p !== "string" || !/^(?:agents|evo|product|research|prototype|games)\/[A-Za-z0-9._/-]+$/.test(p) ||
              p.startsWith("/") || p.includes("\\") || p.split("/").some(part => !part || part === "." || part === "..") ||
              /(?:^|\/)(?:\.git|\.github|\.devcontainer|node_modules|dist|build|coverage|\.env(?:\.|$)|secrets?)(?:\/|$)/i.test(p) ||
              !allowedExtensions.has(p.slice(p.lastIndexOf("."))) ||
              ["package.json","package-lock.json","pnpm-lock.yaml","yarn.lock"].includes(p.split("/").at(-1)) ||
              (domain === "racing" && !p.startsWith("games/astrion-racing/")) ||
              (domain === "product" && !p.startsWith("product/"))) ||
            (task.evidence !== undefined && (!Array.isArray(task.evidence) || task.evidence.length > 12 ||
              task.evidence.some(item => typeof item !== "string" || !item.trim() || item.length > 700))) ||
            !["code-agent","browser-agent"].includes(task.suite)) {
          throw new Error("DMP " + label + " requires bounded engineering-task validation.");
        }
        return { ...task, kind, domain, paths: [...paths], dependencies: [...dependencies] };
      };
      if (payload.agentImprovements !== undefined && !Array.isArray(payload.agentImprovements)) {
        throw new Error("DMP agentImprovements must be an array of four bounded descriptors.");
      }
      const hasMissionBPlan = payload.agentImprovementPlan === "mission_b_default";
      if (payload.agentImprovementPlan !== undefined && !hasMissionBPlan) {
        throw new Error("DMP start accepts only the registered mission_b_default workstream plan.");
      }
      const hasFourWorkstreams = Array.isArray(payload.agentImprovements) || hasMissionBPlan;
      if (hasMissionBPlan && (payload.agentImprovements !== undefined || payload.agentImprovement !== undefined)) {
        throw new Error("DMP mission_b_default plan cannot be combined with manual improvement descriptors.");
      }
      if (hasFourWorkstreams === (payload.agentImprovement !== undefined)) {
        throw new Error("DMP start requires one legacy improvement task or four Mission-B workstreams.");
      }
      const expectedConcurrency = hasFourWorkstreams ? 5 : 2;
      if (!id(payload.sprintId) || !id(payload.founderMissionId) || !id(payload.agentImprovementMissionId) ||
          payload.founderMissionId === payload.agentImprovementMissionId ||
          !Number.isInteger(payload.maxConcurrency ?? 2) || (payload.maxConcurrency ?? 2) !== expectedConcurrency) {
        throw new Error("DMP start requires unique sprint/mission IDs and concurrency of " + expectedConcurrency + ".");
      }
      const founder = validateTask(payload.founder, "founder");
      const requested = hasMissionBPlan ? [] : hasFourWorkstreams ? payload.agentImprovements : [payload.agentImprovement];
      if (hasFourWorkstreams && !hasMissionBPlan && requested.length !== 4) {
        throw new Error("DMP Mission B requires exactly four independently tracked workstreams.");
      }
      const agentImprovements = requested.map(task => validateTask(task, "agent improvement"));
      if (agentImprovements.some(task => task.domain !== "engineering" ||
          task.paths.some(path => !(path.startsWith("evo/") || path.startsWith("agents/"))))) {
        throw new Error("Mission B must target allowlisted ASTRION E.V.O. agent workspaces.");
      }
      const taskIds = agentImprovements.map(task => task.sprintTaskId);
      const engineeringIds = agentImprovements.map(task => task.engineeringTaskId);
      if (new Set(taskIds).size !== taskIds.length || new Set(engineeringIds).size !== engineeringIds.length ||
          taskIds.includes(founder.sprintTaskId) || engineeringIds.includes(founder.engineeringTaskId)) {
        throw new Error("DMP workstream task IDs and engineering task IDs must be unique.");
      }
      return {
        ...payload,
        founder,
        ...(hasMissionBPlan ? {} : hasFourWorkstreams ? { agentImprovements, agentImprovement: agentImprovements[0] } : { agentImprovement: agentImprovements[0] })
      };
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
        !["engineering", "racing"].includes(payload.domain) ||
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
    exact("query", "targetUrl", "maxVideos", "watchSeconds", "frameEvidence");
    const query = payload.query ?? "";
    const targetUrl = payload.targetUrl ?? "";
    if (typeof query !== "string" || query.length > 180 ||
        typeof targetUrl !== "string" || targetUrl.length > 2048 ||
        (!query.trim() && !targetUrl.trim() && !Array.isArray(payload.frameEvidence))) {
      throw new Error("video_research requires a topic, supported public video URL, or captured frame evidence.");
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
    if (payload.watchSeconds !== undefined && (!Number.isInteger(payload.watchSeconds) || payload.watchSeconds < 5 || payload.watchSeconds > 120)) {
      throw new Error("video_research watchSeconds must be an integer from 5 to 120.");
    }
    let frameEvidence;
    if (payload.frameEvidence !== undefined) {
      if (!Array.isArray(payload.frameEvidence) || payload.frameEvidence.length < 1 || payload.frameEvidence.length > 6) throw new Error("video_research accepts one to six captured frames.");
      let total = 0;
      frameEvidence = payload.frameEvidence.map(frame => {
        if (!frame || typeof frame !== "object" || Array.isArray(frame) ||
            Object.keys(frame).some(key => !["videoTitle","videoUrl","timeSeconds","sha256","dataUrl"].includes(key)) ||
            typeof frame.dataUrl !== "string" || frame.dataUrl.length > 600000 ||
            !/^data:image\/(?:jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(frame.dataUrl) ||
            !Number.isFinite(frame.timeSeconds) || frame.timeSeconds < 0 || frame.timeSeconds > 86400 ||
            typeof frame.sha256 !== "string" || !/^[a-f0-9]{64}$/i.test(frame.sha256) ||
            (frame.videoTitle !== undefined && (typeof frame.videoTitle !== "string" || frame.videoTitle.length > 180)) ||
            (frame.videoUrl !== undefined && (typeof frame.videoUrl !== "string" || frame.videoUrl.length > 2048))) {
          throw new Error("video_research frame evidence failed bounded validation.");
        }
        total += frame.dataUrl.length;
        return { ...frame };
      });
      if (total > 2400000) throw new Error("video_research frame evidence exceeds the 2.4 MB limit.");
    }
    return { query: query.trim(), targetUrl: targetUrl.trim(), ...(payload.maxVideos === undefined ? {} : { maxVideos: payload.maxVideos }), ...(payload.watchSeconds === undefined ? {} : { watchSeconds: payload.watchSeconds }), ...(frameEvidence ? { frameEvidence } : {}) };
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

