import { CodespacesLifecycleClient } from "./codespaces-client.mjs";

const ACTIONS = Object.freeze({
  codespaces_start: "start",
  codespaces_stop: "stop",
  codespaces_restart: "restart"
});
const COMMANDS = new Set(["codespaces_status", ...Object.keys(ACTIONS)]);

export function createCodespacesCommandHandler({
  env = process.env,
  clientFactory = options => new CodespacesLifecycleClient(options)
} = {}) {
  let client;
  function getClient() {
    if (client) return client;
    const token = env.ASTRION_CODESPACES_TOKEN || "";
    const codespaceName = env.ASTRION_CODESPACE_NAME || "";
    if (!token.trim()) throw new Error("ASTRION_CODESPACES_TOKEN is not configured in the hosted worker.");
    if (!codespaceName.trim()) throw new Error("ASTRION_CODESPACE_NAME is not configured in the hosted worker.");
    client = clientFactory({
      token,
      owner: env.ASTRION_GITHUB_OWNER || "Astrion-AGI",
      repo: env.ASTRION_GITHUB_REPO || "astrion-core",
      codespaceName
    });
    return client;
  }
  return async function handleCodespacesCommand(command, requestedBy) {
    if (!COMMANDS.has(command)) return null;
    if (!requestedBy) throw new Error("An authenticated owner is required for Codespaces lifecycle commands.");
    // GUARDIAN budget gate: never start/restart a metered Codespace when the
    // current allowance is unknown or the owner has not explicitly enabled it.
    // Stop and status remain available so a running instance can be shut down.
    if ((command === "codespaces_start" || command === "codespaces_restart") &&
        (env.ASTRION_CODESPACES_BUDGET_VERIFIED !== "true" ||
         env.ASTRION_CODESPACES_START_APPROVED !== "true")) {
      throw new Error("GUARDIAN blocked Codespaces start: verified remaining budget and explicit owner approval are both required.");
    }
    const api = getClient();
    if (command === "codespaces_status") return api.status();
    return api.control(ACTIONS[command]);
  };
}
