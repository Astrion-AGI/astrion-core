import { validateCodeBranch, validateCodeTask } from "./write-policy.mjs";

const API_ROOT = "https://api.github.com";
const API_VERSION = "2022-11-28";

function repositoryPath(repository) {
  if (typeof repository !== "string" || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository) || repository.split("/").some(part => part === "." || part === "..")) {
    throw new Error("GitHub repository must use owner/name form.");
  }
  return repository.split("/").map(encodeURIComponent).join("/");
}

function encodePath(path) {
  if (typeof path !== "string" || !path || path.startsWith("/") ||
      path.split("/").some(part => !part || part === "." || part === "..") || path.includes("\\")) {
    throw new Error("GitHub file path is unsafe.");
  }
  return path.split("/").map(encodeURIComponent).join("/");
}

export function createGitHubAtomicAdapter({
  token = process.env.GITHUB_TOKEN,
  fetchImpl = fetch,
  apiBase = API_ROOT
} = {}) {
  if (typeof token !== "string" || !token.trim()) throw new Error("A GitHub token is required by the approved execution adapter.");
  if (typeof fetchImpl !== "function") throw new Error("A fetch implementation is required.");
  const root = new URL(apiBase);
  if (root.protocol !== "https:" || root.hostname !== "api.github.com" || root.pathname !== "/") {
    throw new Error("The GitHub execution adapter only permits the official HTTPS GitHub API.");
  }

  async function request(path, { method = "GET", body } = {}) {
    const response = await fetchImpl(API_ROOT + path, {
      method,
      redirect: "error",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: "Bearer " + token,
        "X-GitHub-Api-Version": API_VERSION,
        ...(body === undefined ? {} : { "Content-Type": "application/json" })
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) })
    });
    let payload = null;
    try { payload = await response.json(); } catch { /* empty or non-JSON response */ }
    if (!response.ok) {
      const message = typeof payload?.message === "string" ? payload.message : "GitHub API request failed.";
      const error = new Error("GitHub API " + response.status + ": " + message);
      error.status = response.status;
      throw error;
    }
    return payload;
  }

  return Object.freeze({
    async resolveRef(repository, ref) {
      if (typeof ref !== "string" || !/^[A-Za-z0-9._/-]{1,120}$/.test(ref) || ref.includes("..") || ref.startsWith("-")) {
        throw new Error("GitHub base ref is unsafe.");
      }
      const repo = repositoryPath(repository);
      const refPath = ref.split("/").map(encodeURIComponent).join("/");
      const reference = await request("/repos/" + repo + "/git/ref/heads/" + refPath);
      const sha = reference?.object?.sha;
      if (typeof sha !== "string" || !/^[a-f0-9]{40}$/i.test(sha)) throw new Error("GitHub returned an invalid base commit SHA.");
      const commit = await request("/repos/" + repo + "/git/commits/" + sha);
      const treeSha = commit?.tree?.sha;
      if (typeof treeSha !== "string" || !/^[a-f0-9]{40}$/i.test(treeSha)) throw new Error("GitHub returned an invalid base tree SHA.");
      const parentShas = Array.isArray(commit.parents)
        ? commit.parents.map(parent => {
          if (typeof parent?.sha !== "string" || !/^[a-f0-9]{40}$/i.test(parent.sha)) {
            throw new Error("GitHub returned an invalid commit parent SHA.");
          }
          return parent.sha.toLowerCase();
        })
        : [];
      return { sha: sha.toLowerCase(), treeSha: treeSha.toLowerCase(), parentShas };
    },

    async listTree(repository, ref) {
      const repo = repositoryPath(repository);
      const base = await this.resolveRef(repository, ref);
      const result = await request("/repos/" + repo + "/git/trees/" + base.treeSha + "?recursive=1");
      if (result?.truncated === true || !Array.isArray(result?.tree)) {
        throw new Error("GitHub repository tree is truncated or invalid; refusing incomplete engineering inspection.");
      }
      return {
        commitSha: base.sha,
        treeSha: base.treeSha,
        entries: result.tree.filter(entry => entry?.type === "blob" && typeof entry.path === "string" &&
          typeof entry.sha === "string" && /^[a-f0-9]{40}$/i.test(entry.sha) &&
          Number.isSafeInteger(entry.size) && entry.size >= 0)
          .map(entry => ({ path: entry.path, sha: entry.sha.toLowerCase(), size: entry.size }))
      };
    },

    async readFile(repository, ref, path) {
      const repo = repositoryPath(repository);
      const file = await request("/repos/" + repo + "/contents/" + encodePath(path) + "?ref=" + encodeURIComponent(ref))
        .catch(error => {
          if (error.status === 404) return null;
          throw error;
        });
      if (file === null) return null;
      if (file?.encoding !== "base64" || typeof file.content !== "string" ||
          typeof file.sha !== "string" || !/^[a-f0-9]{40}$/i.test(file.sha)) {
        throw new Error("GitHub returned an unsupported or incomplete file representation.");
      }
      return { sha: file.sha.toLowerCase(), content: Buffer.from(file.content.replace(/\s/g, ""), "base64").toString("utf8") };
    },

    async createTree(repository, treeElements, baseTreeSha) {
      const repo = repositoryPath(repository);
      if (!Array.isArray(treeElements) || treeElements.length < 1 || treeElements.length > 20) {
        throw new Error("An atomic Git tree must contain 1–20 file changes.");
      }
      if (typeof baseTreeSha !== "string" || !/^[a-f0-9]{40}$/i.test(baseTreeSha)) {
        throw new Error("The atomic Git tree needs a valid base tree SHA.");
      }
      const validated = validateCodeTask({
        objective: "Apply approved E.V.O. code proposal.",
        files: treeElements.map(entry => {
          if (!entry || entry.mode !== "100644" || entry.type !== "blob") {
            throw new Error("The atomic Git tree contains an unsupported entry.");
          }
          return { path: entry.path, operation: "create", content: entry.content };
        })
      });
      const tree = validated.files.map(entry => ({
        path: entry.path, mode: "100644", type: "blob", content: entry.content
      }));
      const result = await request("/repos/" + repo + "/git/trees", {
        method: "POST", body: { base_tree: baseTreeSha, tree }
      });
      if (typeof result?.sha !== "string" || !/^[a-f0-9]{40}$/i.test(result.sha)) throw new Error("GitHub did not return a valid tree SHA.");
      return { sha: result.sha.toLowerCase() };
    },

    async createCommit(repository, message, treeSha, parentSha) {
      const repo = repositoryPath(repository);
      if (typeof message !== "string" || !message.trim() || message.length > 120 ||
          !/^[a-f0-9]{40}$/i.test(treeSha || "") || !/^[a-f0-9]{40}$/i.test(parentSha || "")) {
        throw new Error("The atomic Git commit metadata is invalid.");
      }
      const result = await request("/repos/" + repo + "/git/commits", {
        method: "POST", body: { message, tree: treeSha, parents: [parentSha] }
      });
      if (typeof result?.sha !== "string" || !/^[a-f0-9]{40}$/i.test(result.sha)) throw new Error("GitHub did not return a valid commit SHA.");
      return { sha: result.sha.toLowerCase() };
    },

    async createBranch(repository, branch, sha) {
      const repo = repositoryPath(repository);
      const safeBranch = validateCodeBranch(branch);
      if (!/^[a-f0-9]{40}$/i.test(sha || "")) throw new Error("The new task branch needs a valid commit SHA.");
      const result = await request("/repos/" + repo + "/git/refs", {
        method: "POST", body: { ref: "refs/heads/" + safeBranch, sha }
      });
      if (result?.ref !== "refs/heads/" + safeBranch) throw new Error("GitHub did not confirm creation of the expected task branch.");
      return { branch: safeBranch };
    }
  });
}
