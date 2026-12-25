import test from "node:test";
import assert from "node:assert/strict";
import { CodespacesLifecycleClient } from "./codespaces-client.mjs";

function fixture({ state = "Available", repository = "Astrion-AGI/astrion-core" } = {}) {
  const calls = [];
  let currentState = state;
  const fetchImpl = async (url, options) => {
    calls.push({ url: String(url), method: options.method });
    if (options.method === "GET") return new Response(JSON.stringify({
      name: "probable-space-goggles-r7v5gv79wpq5c55qw",
      state: currentState, repository: { full_name: repository }, git_status: { ref: "feat/evo-workspace-agent-runtime" },
      web_url: "https://github.com/codespaces/probable-space-goggles-r7v5gv79wpq5c55qw"
    }), { status: 200, headers: { "content-type": "application/json" } });
    if (String(url).endsWith("/stop")) currentState = "Shutdown";
    if (String(url).endsWith("/start")) currentState = "Available";
    return new Response(null, { status: 204 });
  };
  return { calls, client: new CodespacesLifecycleClient({
    token: "github_pat_test", owner: "Astrion-AGI", repo: "astrion-core",
    codespaceName: "probable-space-goggles-r7v5gv79wpq5c55qw", fetchImpl
  }) };
}

test("status is restricted to the configured Codespace repository", async () => {
  const { client } = fixture();
  const result = await client.status();
  assert.equal(result.state, "Available");
  assert.equal(result.repository, "Astrion-AGI/astrion-core");
  await assert.rejects(() => fixture({ repository: "other/repo" }).client.status(), /different repository/);
});

test("stop issues only the Codespaces stop endpoint", async () => {
  const { client, calls } = fixture();
  const result = await client.control("stop");
  assert.equal(result.accepted, true);
  assert.equal(calls.length, 2);
  assert.match(calls[1].url, /\/user\/codespaces\/probable-space-goggles-r7v5gv79wpq5c55qw\/stop$/);
  assert.equal(calls[1].method, "POST");
});

test("restart stops and starts the exact configured Codespace", async () => {
  const { client, calls } = fixture();
  await client.control("restart");
  assert.equal(calls.length, 5);
  assert.match(calls[1].url, /\/stop$/);
  assert.match(calls[2].url, /probable-space-goggles-r7v5gv79wpq5c55qw$/);
  assert.equal(calls[2].method, "GET");
  assert.match(calls[3].url, /\/start$/);
  assert.equal(calls[3].method, "POST");
  assert.equal(calls[4].method, "GET");
});

test("rejects missing credentials, unsafe names, and arbitrary actions", async () => {
  assert.throws(() => new CodespacesLifecycleClient({ token: "", owner: "Astrion-AGI", repo: "astrion-core", codespaceName: "probable-space-goggles" }), /not configured/);
  assert.throws(() => new CodespacesLifecycleClient({ token: "x", owner: "Astrion-AGI", repo: "astrion-core", codespaceName: "../other" }), /invalid/);
  const { client } = fixture();
  await assert.rejects(() => client.control("delete"), /Unsupported/);
});

test("status refuses to start a request after its lease signal is already aborted", async () => {
  let calls = 0;
  const client = new CodespacesLifecycleClient({
    token: "github_pat_test", owner: "Astrion-AGI", repo: "astrion-core",
    codespaceName: "probable-space-goggles-r7v5gv79wpq5c55qw",
    fetchImpl: async () => { calls++; return new Response("{}", { status: 200 }); }
  });
  const controller = new AbortController();
  controller.abort(new Error("lease lost"));
  await assert.rejects(() => client.status({ signal: controller.signal }), /lease lost/);
  assert.equal(calls, 0);
});

test("an in-flight Codespaces request is cancelled when its lease signal aborts", async () => {
  let receivedSignal;
  const client = new CodespacesLifecycleClient({
    token: "github_pat_test", owner: "Astrion-AGI", repo: "astrion-core",
    codespaceName: "probable-space-goggles-r7v5gv79wpq5c55qw",
    fetchImpl: async (_url, options) => {
      receivedSignal = options.signal;
      return await new Promise((resolve, reject) => {
        if (options.signal.aborted) return reject(options.signal.reason);
        options.signal.addEventListener("abort", () => reject(options.signal.reason), { once: true });
      });
    }
  });
  const controller = new AbortController();
  const pending = client.status({ signal: controller.signal });
  await Promise.resolve();
  controller.abort(new Error("command lease expired"));
  await assert.rejects(() => pending, /command lease expired/);
  assert.equal(receivedSignal.aborted, true);
});
