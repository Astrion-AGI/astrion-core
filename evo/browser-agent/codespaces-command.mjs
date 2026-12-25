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
  return async function handleCodespacesCommand(command, requestedBy, signal) {
    if (!COMMANDS.has(command)) return null;
    if (!requestedBy) throw new Error("An authenticated owner is required for Codespaces lifecycle commands.");
    const api = getClient();
    if (command === "codespaces_status") return api.status({ signal });
    return api.control(ACTIONS[command], { signal });
  };
}
