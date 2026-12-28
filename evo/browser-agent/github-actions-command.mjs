const COMMANDS = new Set(["github_dispatch_racing_proposal", "github_racing_proposal_status"]);
const SOURCE_REF = "feat/racing-ai-wet-traffic-braking";
const DISPATCH_URL = "https://api.github.com/repos/Astrion-AGI/astrion-core/actions/workflows/evo-live-racing-proposal.yml/dispatches";

export function createGitHubActionsCommandHandler({
  env = process.env,
  fetchImpl = fetch,
  clock = () => Date.now()
} = {}) {
  let lastDispatchAt = 0;
  return async function handleGitHubActionsCommand(command, payload = {}, requestedBy) {
    if (!COMMANDS.has(command)) return null;
    if (!requestedBy) throw new Error("An authenticated owner is required to dispatch a GitHub workflow.");
    if (payload.sourceRef !== SOURCE_REF) throw new Error("Only the allowlisted ASTRION Racing source branch can be dispatched.");
    if (clock() - lastDispatchAt < 10 * 60_000) {
      throw new Error("E.V.O. dispatch safety cooldown is active; wait before requesting another Racing review.");
    }
    const token = env.GITHUB_TOKEN || "";
    if (!token.trim()) throw new Error("The hosted E.V.O. controller GitHub token is unavailable.");
    const response = await fetchImpl(DISPATCH_URL, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + token,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ ref: "main", inputs: {
        source_ref: SOURCE_REF,
        ...(typeof payload.objective === "string" && payload.objective.trim() ? { objective: payload.objective.trim() } : {})
      } }),
      signal: AbortSignal.timeout(15_000)
    });
    if (response.status !== 204) {
      throw new Error("GitHub workflow dispatch was not accepted (HTTP " + response.status + ").");
    }
    lastDispatchAt = clock();
    return {
      accepted: true,
      workflow: "E.V.O. Live ASTRION Racing Proposal",
      sourceRef: SOURCE_REF,
      dispatchRef: "main",
      acceptedAt: new Date(clock()).toISOString(),
      note: "GitHub accepted the dispatch. E.V.O. should inspect the Actions run before reporting provider results."
    };
  };
}
