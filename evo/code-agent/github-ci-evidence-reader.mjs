const API_ROOT = "https://api.github.com";

function repoPath(repository) {
  if (typeof repository !== "string" || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository) || repository.split("/").some(part => part === "." || part === "..")) {
    throw new Error("GitHub repository must use owner/name form.");
  }
  return repository.split("/").map(encodeURIComponent).join("/");
}

export function createGitHubCiEvidenceReader({
  token = process.env.GITHUB_TOKEN,
  fetchImpl = fetch,
  apiBase = API_ROOT
} = {}) {
  if (typeof token !== "string" || !token.trim()) throw new Error("A GitHub token is required by the CI evidence reader.");
  if (typeof fetchImpl !== "function") throw new Error("A fetch implementation is required.");
  const root = new URL(apiBase);
  if (root.protocol !== "https:" || root.hostname !== "api.github.com" || root.pathname !== "/") {
    throw new Error("The CI evidence reader only permits the official HTTPS GitHub API.");
  }

  async function get(path) {
    const response = await fetchImpl(API_ROOT + path, {
      method: "GET",
      redirect: "error",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: "Bearer " + token,
        "X-GitHub-Api-Version": "2022-11-28"
      }
    });
    let payload = null;
    try { payload = await response.json(); } catch { /* invalid response */ }
    if (!response.ok) {
      const message = typeof payload?.message === "string" ? payload.message : "GitHub API request failed.";
      const error = new Error("GitHub CI evidence API " + response.status + ": " + message);
      error.status = response.status;
      throw error;
    }
    return payload;
  }

  return Object.freeze({
    async findLatestQualityRun({ repository, commitSha } = {}) {
      if (typeof commitSha !== "string" || !/^[a-f0-9]{40}$/i.test(commitSha)) throw new Error("A valid execution commit SHA is required to find CI evidence.");
      const repo = repoPath(repository);
      const payload = await get("/repos/" + repo + "/actions/runs?head_sha=" + encodeURIComponent(commitSha) + "&per_page=100");
      if (!Array.isArray(payload?.workflow_runs) || payload.workflow_runs.length > 100) throw new Error("GitHub returned an invalid workflow run list.");
      const matches = payload.workflow_runs.filter(run =>
        run && run.name === "ASTRION quality checks" &&
        run.workflow_id === 455643523 && run.path === ".github/workflows/quality.yml" &&
        run.repository?.full_name?.toLowerCase() === repository.toLowerCase() &&
        typeof run.head_sha === "string" && run.head_sha.toLowerCase() === commitSha.toLowerCase() &&
        ["push", "pull_request"].includes(run.event)
      );
      if (!matches.length) {
        const error = new Error("No ASTRION quality workflow run exists yet for the exact execution commit.");
        error.code = "ASTRION_CI_PENDING";
        error.statusCode = 503;
        throw error;
      }
      matches.sort((a,b) => String(b.created_at || "").localeCompare(String(a.created_at || "")));
      return { runId: matches[0].id, status: matches[0].status, conclusion: matches[0].conclusion };
    },
    async fetchEvidence({ repository, runId } = {}) {
      if (!Number.isSafeInteger(runId) || runId < 1) throw new Error("A valid GitHub Actions run ID is required.");
      const repo = repoPath(repository);
      const [run, jobPayload] = await Promise.all([
        get("/repos/" + repo + "/actions/runs/" + runId),
        get("/repos/" + repo + "/actions/runs/" + runId + "/jobs?per_page=100")
      ]);
      if (!Array.isArray(jobPayload?.jobs) || jobPayload.jobs.length > 100) {
        throw new Error("GitHub returned an invalid or oversized CI job list.");
      }
      return Object.freeze({ run, jobs: jobPayload.jobs });
    }
  });
}
