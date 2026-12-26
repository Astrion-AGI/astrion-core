import { GitHubAppReadOnlyClient } from "./github-app-client.mjs";

const COMMANDS = new Set(["github_dispatch_racing_proposal"]);
const SOURCE_REF = "feat/astrion-racing-foundation";

export function createGitHubActionsCommandHandler({
  env = process.env,
  clientFactory = options => new GitHubAppReadOnlyClient(options),
  clock = () => Date.now()
} = {}) {
  let client;
  let lastDispatchAt = 0;
  function getClient() {
    if (client) return client;
    const appId = env.ASTRION_GITHUB_APP_ID || "";
    const privateKey = env.ASTRION_GITHUB_PRIVATE_KEY || "";
    const installationId = env.ASTRION_GITHUB_INSTALLATION_ID || "";
    if (!appId || !privateKey || !installationId) {
      throw new Error("E.V.O. GitHub App credentials are not configured in the Codespaces worker.");
    }
    client = clientFactory({ appId, privateKey, installationId });
    return client;
  }
  return async function handleGitHubActionsCommand(command, payload = {}, requestedBy) {
    if (!COMMANDS.has(command)) return null;
    if (!requestedBy) throw new Error("An authenticated owner is required to dispatch a GitHub workflow.");
    if (payload.sourceRef !== SOURCE_REF) throw new Error("Only the allowlisted ASTRION Racing source branch can be dispatched.");
    if (clock() - lastDispatchAt < 10 * 60_000) {
      throw new Error("E.V.O. dispatch safety cooldown is active; wait before requesting another Racing review.");
    }
    const result = await getClient().dispatchRacingProposal(SOURCE_REF);
    lastDispatchAt = clock();
    return { ...result, requestedBy };
  };
}
