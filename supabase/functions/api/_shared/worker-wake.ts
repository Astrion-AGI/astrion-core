const COMMAND_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const WORKFLOW_DISPATCH_URL = "https://api.github.com/repos/Astrion-AGI/astrion-core/actions/workflows/evo-hosted-control-worker.yml/dispatches";

export function validateWorkerWakeCommandId(value: unknown): value is string {
  return typeof value === "string" && COMMAND_ID.test(value);
}

export async function dispatchHostedWorkerWake(
  commandId: string,
  token: string,
  fetchImpl: typeof fetch = fetch
): Promise<void> {
  if (!validateWorkerWakeCommandId(commandId)) throw new Error("A valid queued command ID is required.");
  if (typeof token !== "string" || !token.trim()) throw new Error("Hosted worker dispatch is not configured.");

  const response = await fetchImpl(WORKFLOW_DISPATCH_URL, {
    method: "POST",
    headers: {
      "Accept": "application/vnd.github+json",
      "Authorization": "Bearer " + token,
      "X-GitHub-Api-Version": "2026-03-10",
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      ref: "main",
      inputs: { command_id: commandId }
    })
  });
  if (!response.ok) {
    throw new Error("GitHub workflow dispatch failed with HTTP " + response.status + ".");
  }
}

export const HOSTED_WORKER_DISPATCH_POLICY = Object.freeze({
  repository: "Astrion-AGI/astrion-core",
  workflow: "evo-hosted-control-worker.yml",
  ref: "main",
  requiredPermission: "actions:write"
});
