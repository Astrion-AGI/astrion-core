import { createGitHubAtomicAdapter } from "./github-atomic-adapter.mjs";

const MAX_FILES = 10;
const MAX_FILE_BYTES = 12_000;
const MAX_TOTAL_BYTES = 48_000;
const ALLOWED_ROOT = /^(?:agents|evo|product|research|prototype)\/[A-Za-z0-9._/-]+$/;
const BLOCKED = /(?:^|\/)(?:\.git|\.github|\.devcontainer|node_modules|dist|build|coverage|\.env(?:\.|$)|secrets?)(?:\/|$)/i;

function safePath(path) {
  return typeof path === "string" && !path.startsWith("/") && !path.includes("\\") &&
    !path.split("/").some(part => !part || part === "." || part === "..") &&
    ALLOWED_ROOT.test(path) && !BLOCKED.test(path) &&
    !/(?:^|\/)(?:package\.json|package-lock\.json|pnpm-lock\.yaml|yarn\.lock|config\.toml)$/i.test(path);
}

function keywords(objective) {
  return [...new Set(String(objective).toLowerCase().match(/[a-z0-9_-]{3,}/g) || [])]
    .filter(word => !new Set(["the","and","for","with","from","into","that","this","fix","add","make","build","update","create"]).has(word))
    .slice(0, 20);
}

function rankPath(path, words) {
  const normalized = path.toLowerCase();
  let score = 0;
  for (const word of words) if (normalized.includes(word)) score += word.length > 6 ? 4 : 2;
  if (normalized.endsWith(".test.mjs") || normalized.endsWith(".spec.mjs")) score += 1;
  if (normalized.startsWith("evo/code-agent/")) score += 1;
  return score;
}

export function createEngineeringRepositoryInspector({
  adapterFactory = createGitHubAtomicAdapter,
  maxFiles = MAX_FILES,
  maxFileBytes = MAX_FILE_BYTES,
  maxTotalBytes = MAX_TOTAL_BYTES
} = {}) {
  if (typeof adapterFactory !== "function" ||
      !Number.isInteger(maxFiles) || maxFiles < 1 || maxFiles > MAX_FILES ||
      !Number.isInteger(maxFileBytes) || maxFileBytes < 1 || maxFileBytes > MAX_FILE_BYTES ||
      !Number.isInteger(maxTotalBytes) || maxTotalBytes < 1 || maxTotalBytes > MAX_TOTAL_BYTES) {
    throw new Error("Engineering repository inspector limits are invalid.");
  }

  return async function inspectRepository({ repository, baseRef, objective, token } = {}) {
    if (typeof objective !== "string" || !objective.trim() || objective.length > 1000) {
      throw new Error("A bounded engineering objective is required for repository inspection.");
    }
    const adapter = adapterFactory({ token });
    if (typeof adapter.listTree !== "function" || typeof adapter.readFile !== "function") {
      throw new Error("The repository adapter does not support read-only tree and file inspection.");
    }
    const tree = await adapter.listTree(repository, baseRef);
    if (!tree || tree.truncated === true || !Array.isArray(tree.entries) ||
        !/^[a-f0-9]{40}$/.test(tree.commitSha || "") ||
        !/^[a-f0-9]{40}$/.test(tree.treeSha || "")) {
      throw new Error("GitHub repository tree is truncated or invalid; refusing incomplete engineering inspection.");
    }
    const words = keywords(objective);
    const candidates = tree.entries
      .filter(entry => safePath(entry.path) && entry.size <= maxFileBytes)
      .map(entry => ({ ...entry, score: rankPath(entry.path, words) }))
      .sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));

    const files = [];
    let totalBytes = 0;
    for (const entry of candidates) {
      if (files.length >= maxFiles || totalBytes >= maxTotalBytes) break;
      const file = await adapter.readFile(repository, baseRef, entry.path);
      if (!file || file.sha !== entry.sha) continue;
      const size = Buffer.byteLength(file.content, "utf8");
      if (size > maxFileBytes || totalBytes + size > maxTotalBytes) continue;
      files.push({ path: entry.path, sha: file.sha, content: file.content });
      totalBytes += size;
    }
    if (!files.length) throw new Error("No eligible source files could be safely inspected for this engineering objective.");

    const repositoryContext = JSON.stringify({
      repository,
      baseRef,
      commitSha: tree.commitSha,
      files: files.map(file => ({
        path: file.path,
        sha: file.sha,
        excerpt: file.content.slice(0, 700)
      }))
    });
    if (Buffer.byteLength(repositoryContext, "utf8") > 12_000) {
      throw new Error("Repository planning summary exceeds the bounded context limit.");
    }
    return Object.freeze({
      repository,
      baseRef,
      commitSha: tree.commitSha,
      treeSha: tree.treeSha,
      files,
      repositoryContext,
      inspectedFileCount: files.length,
      inspectedBytes: totalBytes,
      writesPerformed: false,
      externalOperationsAllowed: false
    });
  };
}

export const ENGINEERING_REPOSITORY_INSPECTION_LIMITS = Object.freeze({
  maxFiles: MAX_FILES,
  maxFileBytes: MAX_FILE_BYTES,
  maxTotalBytes: MAX_TOTAL_BYTES,
  maxPlanningContextBytes: 12_000,
  allowedRoots: Object.freeze(["agents/", "evo/", "product/", "research/", "prototype/"]),
  writesPerformed: false,
  externalOperationsAllowed: false
});
