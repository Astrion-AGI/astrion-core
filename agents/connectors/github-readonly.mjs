const API_BASE = "https://api.github.com";
const API_VERSION = "2022-11-28";
const REPO_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

function assertRepo(repo) {
  if (typeof repo !== "string" || !REPO_PATTERN.test(repo) || repo.includes("..")) {
    throw new TypeError("repo must be an owner/name repository identifier.");
  }
}

export class GitHubReadOnlyConnector {
  #token;
  #fetch;

  constructor({ token, fetchImpl = globalThis.fetch } = {}) {
    if (typeof token !== "string" || !token.trim()) {
      throw new Error("A GitHub token is required; provide it through a secret manager.");
    }
    if (typeof fetchImpl !== "function") throw new TypeError("fetchImpl must be a function.");
    this.#token = token;
    this.#fetch = fetchImpl;
  }

  async #get(path) {
    const response = await this.#fetch(new URL(path, API_BASE), {
      method: "GET",
      redirect: "error",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${this.#token}`,
        "X-GitHub-Api-Version": API_VERSION,
        "User-Agent": "ASTRION-ReadOnly-Agent",
      },
    });
    if (!response.ok) {
      // Never include request headers, token, or raw response body in thrown errors.
      throw new Error(`GitHub read request failed with HTTP ${response.status}.`);
    }
    return response.json();
  }

  async getRepository(repo) {
    assertRepo(repo);
    return this.#get(`/repos/${repo}`);
  }

  async listOpenPullRequests(repo, { limit = 20 } = {}) {
    assertRepo(repo);
    if (!Number.isInteger(limit) || limit < 1 || limit > 30) {
      throw new RangeError("limit must be an integer between 1 and 30.");
    }
    const query = new URLSearchParams({ state: "open", per_page: String(limit), sort: "updated", direction: "desc" });
    return this.#get(`/repos/${repo}/pulls?${query}`);
  }

  async listOpenIssues(repo, { limit = 20 } = {}) {
    assertRepo(repo);
    if (!Number.isInteger(limit) || limit < 1 || limit > 30) {
      throw new RangeError("limit must be an integer between 1 and 30.");
    }
    const query = new URLSearchParams({ state: "open", per_page: String(limit), sort: "updated", direction: "desc" });
    const items = await this.#get(`/repos/${repo}/issues?${query}`);
    return items.filter(item => !item.pull_request);
  }
}
