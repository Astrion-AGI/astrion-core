import { randomBytes } from "node:crypto";
import { promisify } from "node:util";
import { execFile as execFileCallback } from "node:child_process";
import { cp, chmod, lstat, mkdir, realpath, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const execFile = promisify(execFileCallback);
const SANDBOX_ROOT = path.join(os.tmpdir(), "astrion-evo-test-sandboxes");
const SAFE_PATH = "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin";
const RESOURCE_LIMITS = Object.freeze({
  maxMemoryBytes: 2_147_483_648,
  maxProcesses: 64,
  maxOpenFiles: 256,
  maxFileBytes: 16_777_216,
  maxTimeoutMs: 180_000
});

export function buildIsolatedTestEnvironment({
  home,
  tmp,
  playwrightBrowsersPath,
  pathValue = SAFE_PATH
} = {}) {
  if (typeof home !== "string" || !home || typeof tmp !== "string" || !tmp) {
    throw new Error("An isolated test HOME and temporary directory are required.");
  }
  const env = {
    PATH: pathValue,
    HOME: home,
    TMPDIR: tmp,
    TMP: tmp,
    TEMP: tmp,
    CI: "true",
    NODE_ENV: "test"
  };
  if (typeof playwrightBrowsersPath === "string" && playwrightBrowsersPath) {
    env.PLAYWRIGHT_BROWSERS_PATH = playwrightBrowsersPath;
  }
  return env;
}

async function prepareSandboxRoot() {
  await mkdir(SANDBOX_ROOT, { recursive: true, mode: 0o755 });
  const info = await lstat(SANDBOX_ROOT);
  if (info.isSymbolicLink() || !info.isDirectory()) {
    throw new Error("The E.V.O. test sandbox root is unsafe.");
  }
  await chmod(SANDBOX_ROOT, 0o755);
}

const SENSITIVE_ENTRY = /^(?:\.env(?:\..*)?|\.npmrc|\.netrc|\.pypirc|\.ssh|\.aws|\.azure|\.kube|\.gnupg|\.config|\.vscode|\.devcontainer|\.github|secrets?(?:\..*)?|credentials?(?:\..*)?|tokens?(?:\..*)?|id_(?:rsa|ed25519)|.*\.(?:pem|key|p12|pfx|jks))$/i;

function runSandboxCommand(args, { cwd, timeoutMs, maxBuffer, signal }) {
  return new Promise((resolve, reject) => {
    let timedOut = false;
    const child = execFileCallback("sudo", args, {
      cwd,
      detached: true,
      maxBuffer,
      encoding: "utf8",
      windowsHide: true
    }, (error, stdout, stderr) => {
      clearTimeout(timer);
      if (signal) signal.removeEventListener("abort", abort);
      if (error) {
        error.stdout = String(stdout || "");
        error.stderr = String(stderr || "");
        error.timedOut = timedOut;
        reject(error);
      } else {
        resolve({ stdout: String(stdout || ""), stderr: String(stderr || "") });
      }
    });

    const terminateGroup = () => {
      if (!Number.isInteger(child.pid)) return;
      // The original sudo/unshare process may run as root, so the runner user
      // cannot reliably signal its process group directly. Ask sudo to kill
      // the detached process group, then signal the direct child as fallback.
      execFileCallback("sudo", ["-n", "kill", "-KILL", "--", "-" + child.pid], {
        timeout: 5_000, maxBuffer: 2_000, encoding: "utf8", windowsHide: true
      }, () => {});
      try { child.kill("SIGKILL"); } catch {}
    };
    const abort = () => terminateGroup();
    if (signal) {
      if (signal.aborted) terminateGroup();
      else signal.addEventListener("abort", abort, { once: true });
    }
    const timer = setTimeout(() => {
      timedOut = true;
      terminateGroup();
    }, timeoutMs);
    timer.unref?.();
  });
}

async function copyUntrustedWorkspace(sourceDirectory, destination) {
  const sourceInfo = await lstat(sourceDirectory);
  if (sourceInfo.isSymbolicLink() || !sourceInfo.isDirectory()) {
    throw new Error("The untrusted test source must be a real directory, not a symlink.");
  }
  const canonicalSource = await realpath(sourceDirectory);
  if (canonicalSource !== path.resolve(sourceDirectory)) {
    throw new Error("The untrusted test source path must not traverse a symlink.");
  }
  await cp(canonicalSource, destination, {
    recursive: true,
    force: false,
    errorOnExist: true,
    filter: async sourcePath => {
      if (sourcePath === canonicalSource) return true;
      const base = path.basename(sourcePath);
      if (SENSITIVE_ENTRY.test(base) || base === ".git" || base === "secrets") return false;
      const info = await lstat(sourcePath);
      return !info.isSymbolicLink() && (info.isDirectory() || info.isFile());
    }
  });
}

export async function runUntrustedTestsInSandbox({
  sourceDirectory,
  taskId,
  testFiles,
  nodePath = process.execPath,
  timeoutMs = 60_000,
  playwrightBrowsersPath = path.join(os.homedir(), ".cache", "ms-playwright"),
  signal
} = {}) {
  if (process.platform !== "linux") {
    throw new Error("E.V.O. refuses to run proposed tests without the Linux unprivileged-user sandbox.");
  }
  if (signal?.aborted) throw signal.reason instanceof Error ? signal.reason : new Error("Engineering task lease was lost.");
  if (typeof sourceDirectory !== "string" || !path.isAbsolute(sourceDirectory) ||
      typeof taskId !== "string" || !/^[a-z0-9][a-z0-9-]{7,63}$/.test(taskId) ||
      !Number.isInteger(timeoutMs) || timeoutMs < 1_000 || timeoutMs > RESOURCE_LIMITS.maxTimeoutMs ||
      (signal !== undefined && (!signal || typeof signal.aborted !== "boolean" || typeof signal.addEventListener !== "function")) ||
      !Array.isArray(testFiles) || testFiles.length < 1 || testFiles.length > 500 ||
      testFiles.some(file => typeof file !== "string" || path.isAbsolute(file) || file.split(/[\\/]/).some(part => !part || part === "." || part === ".."))) {
    throw new Error("The E.V.O. test sandbox requires a bounded source directory, timeout, task ID and relative test-file list.");
  }

  const sourceInfo = await lstat(sourceDirectory).catch(error => {
    if (error.code === "ENOENT") throw new Error("The untrusted test source directory does not exist.");
    throw error;
  });
  if (sourceInfo.isSymbolicLink() || !sourceInfo.isDirectory()) {
    throw new Error("The untrusted test source must be a real directory, not a symlink.");
  }

  await prepareSandboxRoot();
  const sandboxDirectory = path.join(SANDBOX_ROOT, taskId + "-" + randomBytes(8).toString("hex"));
  const home = path.join(sandboxDirectory, ".home");
  const tmp = path.join(sandboxDirectory, ".tmp");
  let created = false;

  try {
    created = true;
    await copyUntrustedWorkspace(sourceDirectory, sandboxDirectory);
    await mkdir(home, { recursive: true, mode: 0o700 });
    await mkdir(tmp, { recursive: true, mode: 0o700 });

    // The copied worktree belongs to an unprivileged account. It contains no
    // .git metadata, environment files, symlinks or worker credentials.
    await execFile("sudo", ["-n", "chown", "-R", "65534:65534", sandboxDirectory], {
      timeout: 30_000, maxBuffer: 20_000, encoding: "utf8", windowsHide: true
    });
    const env = buildIsolatedTestEnvironment({ home, tmp, playwrightBrowsersPath });
    const cpuSeconds = Math.ceil(timeoutMs / 1000) + 5;
    const sandboxShell = `ip link set lo up && exec sudo -n -u '#65534' -g '#65534' -- sh -c 'echo ASTRION_EVO_TEST_SANDBOX_READY; exec "$@"' sandbox-test "$@"`;
    const args = [
      "-n", "unshare", "--net", "--",
      "sh", "-c", sandboxShell, "astrion-evo-test-sandbox",
      "prlimit",
      "--cpu=" + cpuSeconds,
      "--as=" + RESOURCE_LIMITS.maxMemoryBytes,
      "--nproc=" + RESOURCE_LIMITS.maxProcesses,
      "--nofile=" + RESOURCE_LIMITS.maxOpenFiles,
      "--fsize=" + RESOURCE_LIMITS.maxFileBytes,
      "--",
      "env", "-i",
      ...Object.entries(env).flatMap(([key, value]) => [key + "=" + value]),
      nodePath, "--test", ...testFiles
    ];
    const result = await runSandboxCommand(args, {
      cwd: sandboxDirectory,
      timeoutMs,
      maxBuffer: 120_000,
      signal
    });
    return {
      passed: true,
      exitCode: 0,
      stdout: String(result.stdout || ""),
      stderr: String(result.stderr || ""),
      sandboxed: true,
      identity: "uid:65534", network: "loopback-only"
    };
  } catch (error) {
    if (signal?.aborted) throw signal.reason instanceof Error ? signal.reason : error;
    if (error.code === "ENOENT" && /sudo/.test(String(error.message || ""))) {
      throw new Error("E.V.O. cannot find sudo; proposed tests are blocked rather than run with worker credentials.");
    }
    const sandboxMarker = (String(error.stdout || "") + String(error.stderr || "")).includes("ASTRION_EVO_TEST_SANDBOX_READY");
    return {
      passed: false,
      exitCode: Number.isInteger(error.code) ? error.code : null,
      timedOut: Boolean(error.timedOut || error.killed || error.signal === "SIGTERM" || error.signal === "SIGKILL"),
      stdout: String(error.stdout || ""),
      stderr: String(error.stderr || ""),
      error: String(error.message || error).slice(0, 500),
      sandboxed: sandboxMarker,
      identity: sandboxMarker ? "uid:65534" : null, network: sandboxMarker ? "loopback-only" : null
    };
  } finally {
    if (created) await rm(sandboxDirectory, { recursive: true, force: true }).catch(() => {});
  }
}

export const TEST_SANDBOX_POLICY = Object.freeze({
  platform: "linux",
  uid: 65534,
  networkIsolation: "isolated network namespace; loopback only",
  environment: ["PATH", "HOME", "TMPDIR", "TMP", "TEMP", "CI", "NODE_ENV", "PLAYWRIGHT_BROWSERS_PATH"],
  excludedEntries: [".git", ".github", ".devcontainer", ".vscode", ".env", ".env.*", ".npmrc", ".netrc", ".pypirc", ".ssh", ".aws", ".azure", ".kube", ".gnupg", ".config", "secrets", "credentials", "tokens", "private-key-files", "symlinks"],
  resourceLimits: RESOURCE_LIMITS
});
