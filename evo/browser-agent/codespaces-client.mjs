const API = "https://api.github.com";
const SAFE_NAME = /^[a-z0-9][a-z0-9-]{2,100}$/i;
const SAFE_REPO = /^[A-Za-z0-9_.-]{1,100}$/;

export class CodespacesLifecycleClient {
  constructor({ token, owner, repo, codespaceName, fetchImpl = fetch }) {
    if (typeof token !== "string" || !token.trim()) throw new Error("ASTRION_CODESPACES_TOKEN is not configured.");
    if (typeof owner !== "string" || !SAFE_REPO.test(owner) ||
        typeof repo !== "string" || !SAFE_REPO.test(repo)) throw new Error("Allowed GitHub repository is invalid.");
    if (typeof codespaceName !== "string" || !SAFE_NAME.test(codespaceName)) throw new Error("CODESPACE_NAME is missing or invalid.");
    this.token = token.trim();
    this.owner = owner;
    this.repo = repo;
    this.codespaceName = codespaceName;
    this.fetchImpl = fetchImpl;
  }

  async request(path, method = "GET", signal) {
    const response = await this.fetchImpl(API + path, {
      method,
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: "Bearer " + this.token,
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "ASTRION-EVO-Codespaces-Control"
      },
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000)
    });
    if (!response.ok) {
      const status = response.status;
      throw new Error(status === 401 || status === 403
        ? "GitHub denied Codespaces access. Check the token's Codespaces write permission and account access."
        : status === 404
          ? "The configured Codespace was not found or is not accessible."
          : "GitHub Codespaces API request failed (HTTP " + status + ").");
    }
    return response.status === 204 ? null : response.json();
  }

  async status({ signal } = {}) {
    signal?.throwIfAborted();
    const data = await this.request("/user/codespaces/" + encodeURIComponent(this.codespaceName), "GET", signal);
    const repository = String(data?.repository?.full_name || "");
    if (repository.toLowerCase() !== (this.owner + "/" + this.repo).toLowerCase()) {
      throw new Error("Safety check failed: this Codespace belongs to a different repository.");
    }
    return {
      name: String(data.name || this.codespaceName),
      state: String(data.state || "unknown"),
      repository,
      branch: String(data?.git_status?.ref || ""),
      url: typeof data.web_url === "string" ? data.web_url : null
    };
  }

  async waitForState(target, timeoutMs = 45000, signal) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      signal?.throwIfAborted();
      const current = await this.status({ signal });
      if (current.state === target) return current;
      await new Promise((resolve, reject) => {
        const finish = () => {
          signal?.removeEventListener("abort", abort);
          resolve();
        };
        const abort = () => {
          clearTimeout(timer);
          signal?.removeEventListener("abort", abort);
          reject(signal.reason || new Error("Operation aborted."));
        };
        const timer = setTimeout(finish, 1500);
        if (signal?.aborted) abort();
        else signal?.addEventListener("abort", abort, { once: true });
      });
    }
    throw new Error("Codespace did not reach the expected " + target + " state before timeout.");
  }

  async control(action, { signal } = {}) {
    const endpoints = { start: "start", stop: "stop", restart: "start" };
    if (!Object.hasOwn(endpoints, action)) throw new Error("Unsupported Codespaces lifecycle action.");
    signal?.throwIfAborted();
    const before = await this.status({ signal });
    if (action === "stop" && before.state === "Shutdown") return { action, alreadyInTargetState: true, before, after: before };
    if (action === "start" && before.state === "Available") return { action, alreadyInTargetState: true, before, after: before };
    if (action === "restart") {
      if (before.state !== "Shutdown") {
        await this.request("/user/codespaces/" + encodeURIComponent(this.codespaceName) + "/stop", "POST", signal);
        await this.waitForState("Shutdown", 45000, signal);
      }
      await this.request("/user/codespaces/" + encodeURIComponent(this.codespaceName) + "/start", "POST", signal);
      const after = await this.waitForState("Available", 45000, signal);
      return { action, accepted: true, before, after };
    }
    await this.request("/user/codespaces/" + encodeURIComponent(this.codespaceName) + "/" + endpoints[action], "POST", signal);
    return { action, accepted: true, before, message: "GitHub accepted the lifecycle request. Check status again for completion." };
  }
}
