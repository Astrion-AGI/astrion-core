import { dispatchHostedWorkerWake, validateWorkerWakeCommandId, HOSTED_WORKER_DISPATCH_POLICY } from "./worker-wake.ts";

const commandId = "6c5f9a24-8e6c-4d39-8db6-7a2c91e5c04f";

Deno.test("validates canonical UUID command identifiers", () => {
  if (!validateWorkerWakeCommandId(commandId)) throw new Error("Valid command ID was rejected.");
  for (const invalid of ["", "../main", "not-a-uuid", "6c5f9a24-8e6c-4d39-8db6-7a2c91e5c04", null, 42]) {
    if (validateWorkerWakeCommandId(invalid)) throw new Error("Invalid command ID was accepted.");
  }
});

Deno.test("dispatches only the fixed ASTRION worker workflow on main", async () => {
  let capturedUrl = "";
  let capturedInit: RequestInit | undefined;
  await dispatchHostedWorkerWake(commandId, "test-token", async (input, init) => {
    capturedUrl = String(input);
    capturedInit = init;
    return new Response(null, { status: 204 });
  });
  if (capturedUrl !== "https://api.github.com/repos/Astrion-AGI/astrion-core/actions/workflows/evo-hosted-control-worker.yml/dispatches") {
    throw new Error("Unexpected GitHub workflow dispatch URL.");
  }
  if (capturedInit?.method !== "POST") throw new Error("Workflow dispatch must use POST.");
  const headers = new Headers(capturedInit.headers);
  if (headers.get("Authorization") !== "Bearer test-token") throw new Error("Dispatch token was not sent as a bearer credential.");
  const body = JSON.parse(String(capturedInit.body));
  if (body.ref !== "main" || body.inputs?.command_id !== commandId || Object.keys(body.inputs).length !== 1) {
    throw new Error("Workflow dispatch escaped its fixed ref or command-ID payload.");
  }
  if (HOSTED_WORKER_DISPATCH_POLICY.requiredPermission !== "actions:write") throw new Error("Unexpected token permission contract.");
});

Deno.test("refuses to dispatch without a token or with an invalid command ID", async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls++;
    return new Response(null, { status: 204 });
  };
  for (const [id, token] of [[commandId, ""], ["bad-id", "token"]] as const) {
    let rejected = false;
    try { await dispatchHostedWorkerWake(id, token, fetchImpl); } catch { rejected = true; }
    if (!rejected) throw new Error("Unsafe workflow dispatch was accepted.");
  }
  if (calls !== 0) throw new Error("GitHub was called for an invalid wake request.");
});

Deno.test("does not expose GitHub response bodies or credentials on dispatch failure", async () => {
  let message = "";
  try {
    await dispatchHostedWorkerWake(commandId, "test-token", async () =>
      new Response("private response body must not leak", { status: 403 })
    );
  } catch (error) {
    message = error instanceof Error ? error.message : String(error);
  }
  if (!message.includes("HTTP 403") || message.includes("private response body") || message.includes("test-token")) {
    throw new Error("Dispatch error was not safely sanitized.");
  }
});
