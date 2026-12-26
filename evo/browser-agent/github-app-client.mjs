import { createSign } from "node:crypto";

const API = "https://api.github.com";
const APP_JWT_TTL_SECONDS = 8 * 60;
const MAX_PAGE_SIZE = 50;
const OWNER_REPO = /^[A-Za-z0-9_.-]{1,100}$/;

function required(value, name, max = 200) {
  if (typeof value !== "string" || !value.trim() || value.length > max) {
    throw new Error(name + " is missing or invalid.");
  }
  return value.trim();
}

function encode(value) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function safeRepo(owner, repo) {
  const o = required(owner, "GitHub owner", 100);
  const r = required(repo, "GitHub repository", 100);
  if (!OWNER_REPO.test(o) || !OWNER_REPO.test(r) || o === "." || o === ".." || r === "." || r === "..") {
    throw new Error("GitHub owner or repository contains invalid characters.");
  }
  return { owner: o, repo: r };
}

export class GitHubAppReadOnlyClient {
  constructor({ appId, privateKey, installationId, fetchImpl = fetch, clock = () => Date.now() }) {
    this.appId = required(appId, "ASTRION_GITHUB_APP_ID", 80);
    this.privateKey = required(privateKey, "ASTRION_GITHUB_PRIVATE_KEY", 20_000)
      .replace(/\\r\\n/g, "\n")
      .replace(/\\n/g, "\n")
      .replace(/\\r/g, "\n")
      .replace(/\r\n/g, "\n")
      .trim();
    this.installationId = required(installationId, "ASTRION_GITHUB_INSTALLATION_ID", 80);
    if (!/^\d+$/.test(this.appId) || !/^\d+$/.test(this.installationId)) {
      throw new Error("GitHub App ID and installation ID must be numeric.");
    }
    this.fetchImpl = fetchImpl;
    this.clock = clock;
    this.installationToken = null;
    this.installationTokenExpiresAt = 0;
  }

  createAppJwt() {
    const now = Math.floor(this.clock() / 1000);
    const header = encode({ alg: "RS256", typ: "JWT" });
    const payload = encode({ iat: now - 30, exp: now + APP_JWT_TTL_SECONDS, iss: this.appId });
    const unsigned = header + "." + payload;
    const signer = createSign("RSA-SHA256");
    signer.update(unsigned);
    signer.end();
    return unsigned + "." + signer.sign(this.privateKey, "base64url");
  }

  async request(path, { method = "GET", token, body } = {}) {
    let parsedPath;
    try { parsedPath = new URL(path, API); } catch { throw new Error("GitHub API path is invalid."); }
    if (parsedPath.origin !== API || !parsedPath.pathname.startsWith("/")) {
      throw new Error("GitHub API path is invalid.");
    }
    if (parsedPath.pathname.split("/").some((part) => part === "." || part === "..")) {
      throw new Error("GitHub API path is invalid.");
    }
    const headers = {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "ASTRION-EVO-GitHub-App",
    };
    if (token) headers.Authorization = "Bearer " + token;
    const response = await this.fetchImpl(API + path, {
      method,
      headers: { ...headers, ...(body ? { "Content-Type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        this.installationToken = null;
        this.installationTokenExpiresAt = 0;
      }
      throw new Error("GitHub API request failed (HTTP " + response.status + ").");
    }
    return response.status === 204 ? null : response.json();
  }

  async getInstallationToken() {
    if (this.installationToken && this.installationTokenExpiresAt - this.clock() > 60_000) {
      return this.installationToken;
    }
    const jwt = this.createAppJwt();
    const result = await this.request(
      "/app/installations/" + encodeURIComponent(this.installationId) + "/access_tokens",
      { method: "POST", token: jwt, body: {} },
    );
    if (!result || typeof result.token !== "string" || typeof result.expires_at !== "string") {
      throw new Error("GitHub did not return a valid installation token.");
    }
    const expires = Date.parse(result.expires_at);
    if (!Number.isFinite(expires) || expires <= this.clock()) {
      throw new Error("GitHub returned an invalid installation-token expiry.");
    }
    this.installationToken = result.token;
    this.installationTokenExpiresAt = expires;
    return this.installationToken;
  }

  async get(path) {
    const token = await this.getInstallationToken();
    return this.request(path, { token });
  }

  async dispatchRacingProposal(sourceRef = "feat/astrion-racing-foundation") {
    if (sourceRef !== "feat/astrion-racing-foundation") {
      throw new Error("E.V.O. may dispatch only the allowlisted ASTRION Racing source branch.");
    }
    const token = await this.getInstallationToken();
    const result = await this.request(
      "/repos/Astrion-AGI/astrion-core/actions/workflows/evo-live-racing-proposal.yml/dispatches",
      { method: "POST", token, body: { ref: "main", inputs: { source_ref: sourceRef } } },
    );
    return {
      accepted: true,
      workflow: "E.V.O. Live ASTRION Racing Proposal",
      sourceRef,
      dispatchRef: "main",
      acceptedAt: new Date(this.clock()).toISOString(),
      note: "GitHub accepted the dispatch request; E.V.O. must monitor the resulting run before reporting its outcome."
    };
  }

  async listRepositories() {
    const data = await this.get("/installation/repositories?per_page=" + MAX_PAGE_SIZE);
    return {
      total_count: Number(data?.total_count || 0),
      repositories: (Array.isArray(data?.repositories) ? data.repositories : []).map((repo) => ({
        full_name: String(repo.full_name || ""),
        private: Boolean(repo.private),
        default_branch: String(repo.default_branch || ""),
        html_url: String(repo.html_url || ""),
      })),
    };
  }

  async listIssues(owner, repo, state = "open") {
    const target = safeRepo(owner, repo);
    if (!["open", "closed", "all"].includes(state)) throw new Error("Issue state is invalid.");
    const rows = await this.get("/repos/" + encodeURIComponent(target.owner) + "/" + encodeURIComponent(target.repo) +
      "/issues?state=" + state + "&per_page=" + MAX_PAGE_SIZE);
    return (Array.isArray(rows) ? rows : []).filter((row) => !row.pull_request).map((row) => ({
      number: row.number,
      title: String(row.title || "").slice(0, 300),
      state: row.state,
      html_url: row.html_url,
      updated_at: row.updated_at,
      labels: (Array.isArray(row.labels) ? row.labels : []).map((label) => String(label.name || "")).slice(0, 20),
    }));
  }

  async listPullRequests(owner, repo, state = "open") {
    const target = safeRepo(owner, repo);
    if (!["open", "closed", "all"].includes(state)) throw new Error("Pull request state is invalid.");
    const rows = await this.get("/repos/" + encodeURIComponent(target.owner) + "/" + encodeURIComponent(target.repo) +
      "/pulls?state=" + state + "&per_page=" + MAX_PAGE_SIZE);
    return (Array.isArray(rows) ? rows : []).map((row) => ({
      number: row.number,
      title: String(row.title || "").slice(0, 300),
      state: row.state,
      draft: Boolean(row.draft),
      html_url: row.html_url,
      updated_at: row.updated_at,
      head_branch: String(row.head?.ref || ""),
      base_branch: String(row.base?.ref || ""),
    }));
  }

  async listWorkflowRuns(owner, repo) {
    const target = safeRepo(owner, repo);
    const data = await this.get("/repos/" + encodeURIComponent(target.owner) + "/" + encodeURIComponent(target.repo) +
      "/actions/runs?per_page=" + MAX_PAGE_SIZE);
    return (Array.isArray(data?.workflow_runs) ? data.workflow_runs : []).map((run) => ({
      id: run.id,
      name: String(run.name || "").slice(0, 200),
      status: run.status,
      conclusion: run.conclusion,
      html_url: run.html_url,
      created_at: run.created_at,
      head_branch: run.head_branch,
    }));
  }

  async readFile(owner, repo, filePath, ref) {
    const target = safeRepo(owner, repo);
    const path = required(filePath, "Repository file path", 500);
    if (path.startsWith("/") || path.split("/").some((part) => part === ".." || part === ".")) {
      throw new Error("Repository file path is invalid.");
    }
    const query = ref ? "?ref=" + encodeURIComponent(required(ref, "Git ref", 200)) : "";
    const data = await this.get("/repos/" + encodeURIComponent(target.owner) + "/" + encodeURIComponent(target.repo) +
      "/contents/" + path.split("/").map(encodeURIComponent).join("/") + query);
    if (!data || data.type !== "file" || typeof data.content !== "string" || data.encoding !== "base64") {
      throw new Error("GitHub did not return a supported file.");
    }
    const content = Buffer.from(data.content.replace(/\s/g, ""), "base64");
    if (content.length > 200_000) throw new Error("Repository file exceeds the 200 KB read limit.");
    return { path: data.path, sha: data.sha, size: data.size, content: content.toString("utf8") };
  }
}
