const MAX_FILE_BYTES = 200_000;
const MAX_TASK_BYTES = 1_000_000;
const SAFE_BRANCH = /^evo\/task-[a-z0-9][a-z0-9-]{0,47}$/;
const SAFE_PATH = /^(?:agents|evo|product|research|prototype)\/[A-Za-z0-9._/-]+$/;
const ALLOWED_EXTENSIONS = new Set([".js", ".mjs", ".cjs", ".ts", ".tsx", ".jsx", ".json", ".md", ".html", ".css", ".yml", ".yaml"]);
const BLOCKED_PATH = /(?:^|\/)(?:\.git|\.github|\.devcontainer|node_modules|dist|build|coverage|\.env(?:\.|$)|secrets?)(?:\/|$)/i;
const BLOCKED_FILES = new Set(["package.json", "package-lock.json", "pnpm-lock.yaml", "yarn.lock", "supabase/config.toml"]);

function assertString(value, label, max) {
  if (typeof value !== "string" || !value.trim() || value.length > max) throw new Error(label + " is missing or invalid.");
  return value;
}

export function validateCodeTask(task) {
  if (!task || typeof task !== "object" || Array.isArray(task)) throw new Error("A code task object is required.");
  const objective = assertString(task.objective, "Task objective", 1000).trim();
  if (!Array.isArray(task.files) || task.files.length < 1 || task.files.length > 20) {
    throw new Error("A code task must contain between 1 and 20 proposed file changes.");
  }
  const seen = new Set();
  let totalBytes = 0;
  const files = task.files.map(file => {
    if (!file || typeof file !== "object" || Array.isArray(file)) throw new Error("Each file change must be an object.");
    const path = assertString(file.path, "File path", 300);
    if (path.startsWith("/") || path.includes("\\") || path.split("/").some(part => !part || part === "." || part === "..")) {
      throw new Error("File path is unsafe.");
    }
    if (!SAFE_PATH.test(path) || BLOCKED_PATH.test(path) || BLOCKED_FILES.has(path) || BLOCKED_FILES.has(path.split("/").at(-1))) {
      throw new Error("File path is outside the E.V.O. coding allowlist: " + path);
    }
    const extension = path.slice(path.lastIndexOf("."));
    if (!ALLOWED_EXTENSIONS.has(extension)) throw new Error("File type is not allowed: " + path);
    if (seen.has(path)) throw new Error("A task cannot change the same path more than once.");
    seen.add(path);
    const operation = file.operation;
    if (!["create", "update"].includes(operation)) throw new Error("Only create and update operations are allowed.");
    if (operation === "update" && /\\.test\\.mjs$/i.test(path)) {
      throw new Error("Existing repository tests are immutable to autonomous proposals; add a new test file instead.");
    }
    if (typeof file.content !== "string" || !file.content.trim()) throw new Error("File content is missing or invalid.");
    if (file.content.length > MAX_FILE_BYTES) throw new Error("File content exceeds the 200 KB limit.");
    const content = file.content;
    const size = Buffer.byteLength(content, "utf8");
    if (size > MAX_FILE_BYTES) throw new Error("File content exceeds the 200 KB limit.");
    totalBytes += size;
    if (totalBytes > MAX_TASK_BYTES) throw new Error("Task content exceeds the 1 MB aggregate limit.");
    if (operation === "update" && (typeof file.expectedSha !== "string" || !/^[a-f0-9]{40}$/i.test(file.expectedSha))) throw new Error("Expected file SHA must be a 40-character Git blob SHA.");
    return { path, operation, content, ...(operation === "update" ? { expectedSha: file.expectedSha } : {}) };
  });
  return { objective, files };
}

export function validateCodeReadPaths(paths) {
  if (!Array.isArray(paths) || paths.length < 1 || paths.length > 20) {
    throw new Error("A repository read must contain between 1 and 20 file paths.");
  }
  const seen = new Set();
  return paths.map(value => {
    const path = assertString(value, "File path", 300);
    if (path.startsWith("/") || path.includes("\\") || path.split("/").some(part => !part || part === "." || part === "..") ||
        !SAFE_PATH.test(path) || BLOCKED_PATH.test(path) ||
        BLOCKED_FILES.has(path) || BLOCKED_FILES.has(path.split("/").at(-1))) {
      throw new Error("File path is outside the E.V.O. read allowlist: " + path);
    }
    const extension = path.slice(path.lastIndexOf("."));
    if (!ALLOWED_EXTENSIONS.has(extension)) throw new Error("File type is not allowed for reading: " + path);
    if (seen.has(path)) throw new Error("A repository read cannot repeat the same path.");
    seen.add(path);
    return path;
  });
}

export function validateCodeBranch(branch) {
  const value = assertString(branch, "Code task branch", 80);
  if (!SAFE_BRANCH.test(value)) throw new Error("Code task branch must use evo/task-<lowercase-slug>.");
  return value;
}

export function assertCodeTaskApproval(approval, taskId, now = Date.now()) {
  if (!approval || typeof approval !== "object" || approval.taskId !== taskId ||
      typeof approval.expiresAt !== "number" || approval.expiresAt <= now ||
      typeof approval.approvedBy !== "string" || !approval.approvedBy.trim()) {
    throw new Error("A valid, unexpired human approval for this exact code task is required.");
  }
  return true;
}

export const CODE_AGENT_LIMITS = Object.freeze({
  maxFiles: 20,
  maxFileBytes: MAX_FILE_BYTES,
  maxTaskBytes: MAX_TASK_BYTES,
  branchPrefix: "evo/task-",
  allowedOperations: ["create", "update"],
  forbiddenOperations: ["delete", "merge", "deploy", "workflow_dispatch", "secret_write", "permission_change"],
});
