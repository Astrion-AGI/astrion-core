import { createHash } from "node:crypto";
import { validateCodeTask, validateCodeBranch } from "./write-policy.mjs";

export const GITHUB_PR_PUBLISHER_LIMITS = Object.freeze({
  maxFiles: 20,
  maxTaskBytes: 1_000_000,
  maxFileBytes: 200_000,
  draft: true
});

const OWNER = "Astrion-AGI";
const REPOSITORY = "astrion-core";
const API_ROOT = "https://api.github.com/repos/Astrion-AGI/astrion-core";

function assertBaseRef(value) {
  const forbidden = [" ", "\t", "\n", "~", "^", ":", "?", "*", "[", "]", "\\"];
  if (typeof value !== "string" || value.length < 1 || value.length > 100 ||
      value.startsWith("/") || value.endsWith("/") || value.includes("..") ||
      forbidden.some(character => value.includes(character)) || value.endsWith(".lock")) {
    throw new Error("The task base ref is not a safe Git branch name.");
  }
  return value;
}

function proposalHash(proposal) {
  return createHash("sha256").update(JSON.stringify(proposal)).digest("hex");
}

function shortText(value, max = 2000) {
  return String(value || "").replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ").trim().slice(0, max);
}

export function buildEngineeringPullRequestBranch(task) {
  const taskSlug = String(task?.taskId || "").replace(/^task-/, "").toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(-16);
  const branch = "evo/task-" + (taskSlug || "engineering") + "-" + String(task?.proposalHash || "").slice(0, 8);
  return validateCodeBranch(branch);
}

function validatePublishableTask(task, now = Date.now()) {
  if (!task || task.repository !== OWNER + "/" + REPOSITORY || task.state !== "ready_for_review") {
    throw new Error("Only an ASTRION task in ready_for_review can be published.");
  }
  if (typeof task.baseSha !== "string" || !/^[a-f0-9]{40}$/i.test(task.baseSha)) {
    throw new Error("The task has no exact pinned base commit.");
  }
  const baseRef = assertBaseRef(task.baseRef);
  if (task.result?.hostedExecution?.testsPassed !== true) {
    throw new Error("Pull-request publication requires passing hosted test evidence.");
  }
  const proposal = validateCodeTask(task.proposal);
  if (proposalHash(proposal) !== task.proposalHash) {
    throw new Error("The saved proposal hash does not match its exact file contents.");
  }
  const approval = Array.isArray(task.approvals) ? task.approvals.findLast(item =>
    item.scope === "publish-pull-request" &&
    item.approvedBy === task.requestedBy &&
    item.taskHash === task.proposalHash &&
    item.baseRef === baseRef &&
    item.baseSha === task.baseSha &&
    item.consumed === true &&
    typeof item.consumedAt === "string" &&
    Number.isFinite(Date.parse(item.consumedAt)) &&
    Number.isFinite(item.expiresAt) &&
    item.expiresAt > now
  ) : null;
  if (!approval) throw new Error("A current one-time owner approval for pull-request publication is required.");
  return { baseRef, proposal };
}

export async function publishEngineeringPullRequest({
  task, token, fetchImpl = globalThis.fetch, now = Date.now()
}) {
  const { baseRef, proposal } = validatePublishableTask(task, now);
  if (task.result?.pullRequest?.url) {
    return { ...task.result.pullRequest, alreadyPublished: true };
  }
  if (typeof token !== "string" || token.trim().length < 20) {
    throw new Error("GitHub publication token is unavailable.");
  }
  if (typeof fetchImpl !== "function") throw new Error("A GitHub API fetch implementation is required.");

  const branch = buildEngineeringPullRequestBranch(task);
  const api = async (path, { method = "GET", body, allow404 = false } = {}) => {
    const response = await fetchImpl(API_ROOT + path, {
      method,
      headers: {
        Authorization: "Bearer " + token,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        ...(body ? { "Content-Type": "application/json" } : {})
      },
      ...(body ? { body: JSON.stringify(body) } : {})
    });
    if (allow404 && response.status === 404) return null;
    let data = null;
    try { data = await response.json(); } catch {}
    if (!response.ok) {
      const detail = shortText(data?.message || response.statusText || "GitHub API error", 300);
      throw new Error("GitHub publication request failed (" + response.status + "): " + detail);
    }
    return data;
  };

  const encodeBranch = value => value.split("/").map(encodeURIComponent).join("/");
  const encodePath = value => value.split("/").map(encodeURIComponent).join("/");
  const base = await api("/branches/" + encodeBranch(baseRef));
  if (base?.commit?.sha !== task.baseSha) {
    throw new Error("The target base branch moved after testing. Recreate and retest the task before publishing.");
  }

  const headQuery = encodeURIComponent(OWNER + ":" + branch);
  const existingPulls = await api("/pulls?head=" + headQuery + "&state=all&per_page=100");
  const branchPullRequest = Array.isArray(existingPulls)
    ? existingPulls.find(item => item.head?.ref === branch && item.base?.ref === baseRef)
    : null;
  if (branchPullRequest) {
    const matchesTask = String(branchPullRequest.body || "").includes("ASTRION_EVO_TASK=" + task.taskId) &&
      String(branchPullRequest.body || "").includes("ASTRION_EVO_PROPOSAL=" + task.proposalHash);
    if (!matchesTask) throw new Error("A pull request already exists for the deterministic E.V.O. branch but does not match this task.");
    return {
      number: branchPullRequest.number,
      url: branchPullRequest.html_url,
      branch,
      commitSha: branchPullRequest.head?.sha,
      baseRef,
      baseSha: task.baseSha,
      proposalHash: task.proposalHash,
      draft: Boolean(branchPullRequest.draft),
      alreadyPublished: true
    };
  }

  const refPath = "/git/ref/heads/" + encodeBranch(branch);
  const existingRef = await api(refPath, { allow404: true });
  let commitSha;
  if (existingRef?.object?.sha) {
    const existingCommit = await api("/git/commits/" + encodeURIComponent(existingRef.object.sha));
    const message = String(existingCommit?.message || "");
    const parents = Array.isArray(existingCommit?.parents) ? existingCommit.parents.map(item => item.sha) : [];
    if (!message.includes("ASTRION_EVO_TASK=" + task.taskId) ||
        !message.includes("ASTRION_EVO_PROPOSAL=" + task.proposalHash) ||
        !parents.includes(task.baseSha)) {
      throw new Error("The deterministic E.V.O. branch already exists with different content; refusing to overwrite it.");
    }
    commitSha = existingRef.object.sha;
  } else {
    const baseCommit = await api("/git/commits/" + encodeURIComponent(task.baseSha));
    const treeEntries = [];
    for (const file of proposal.files) {
      const path = encodePath(file.path);
      const current = await api("/contents/" + path + "?ref=" + encodeURIComponent(task.baseSha), { allow404: true });
      if (file.operation === "create") {
        if (current) throw new Error("A proposed new file already exists at the pinned base: " + file.path);
      } else if (!current || current.sha !== file.expectedSha) {
        throw new Error("A proposed file changed since its source snapshot: " + file.path);
      }
      if (file.operation === "delete") {
        treeEntries.push({ path: file.path, mode: "100644", type: "blob", sha: null });
      } else {
        const blob = await api("/git/blobs", {
          method: "POST",
          body: { content: file.content, encoding: "utf-8" }
        });
        treeEntries.push({ path: file.path, mode: "100644", type: "blob", sha: blob.sha });
      }
    }
    const tree = await api("/git/trees", {
      method: "POST",
      body: { base_tree: baseCommit.tree.sha, tree: treeEntries }
    });
    const objective = shortText(task.objective, 140);
    const message = [
      "E.V.O. engineering: " + objective,
      "",
      "ASTRION_EVO_TASK=" + task.taskId,
      "ASTRION_EVO_PROPOSAL=" + task.proposalHash
    ].join("\n");
    const commit = await api("/git/commits", {
      method: "POST",
      body: { message, tree: tree.sha, parents: [task.baseSha] }
    });
    commitSha = commit.sha;
    try {
      await api("/git/refs", {
        method: "POST",
        body: { ref: "refs/heads/" + branch, sha: commitSha }
      });
    } catch (error) {
      const racedRef = await api(refPath, { allow404: true });
      if (racedRef?.object?.sha !== commitSha) throw error;
    }
  }

  const title = "E.V.O.: " + shortText(task.objective, 110);
  const suites = (task.result.hostedExecution.tests || []).map(item =>
    "- " + shortText(item.suite, 80) + ": " + (item.passed ? "passed" : "failed")
  ).join("\n");
  const body = [
    "## ASTRION E.V.O. engineering result",
    "",
    shortText(task.objective, 2000),
    "",
    "**Owner-approved proposal:** " + task.proposalHash,
    "**Engineering task:** " + task.taskId,
    "**Pinned base:** " + baseRef + "@" + task.baseSha,
    "",
    "### Hosted test evidence",
    suites || "- Passing hosted test evidence recorded.",
    "",
    "This pull request was created only after a separate owner approval bound to the exact proposal and base commit. It is a draft for human review. E.V.O. did not merge or deploy it.",
    "",
    "ASTRION_EVO_TASK=" + task.taskId,
    "ASTRION_EVO_PROPOSAL=" + task.proposalHash
  ].join("\n");
  const pullRequest = await api("/pulls", {
    method: "POST",
    body: { title, head: branch, base: baseRef, body, draft: true, maintainer_can_modify: false }
  });
  return {
    number: pullRequest.number,
    url: pullRequest.html_url,
    branch,
    commitSha,
    baseRef,
    baseSha: task.baseSha,
    proposalHash: task.proposalHash,
    draft: Boolean(pullRequest.draft),
    alreadyPublished: false
  };
}
