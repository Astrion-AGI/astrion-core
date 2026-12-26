import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, createVerify } from "node:crypto";
import { GitHubAppReadOnlyClient } from "./github-app-client.mjs";

function fixture() {
  const { privateKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
    publicKeyEncoding: { type: "spki", format: "pem" },
  });
  let now = Date.parse("2026-12-22T12:00:00.000Z");
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url: String(url), options });
    if (String(url).includes("/access_tokens")) {
      return new Response(JSON.stringify({
        token: "ghs_test_installation_token",
        expires_at: new Date(now + 60 * 60_000).toISOString(),
      }), { status: 201, headers: { "content-type": "application/json" } });
    }
    if (String(url).includes("/issues?")) {
      return new Response(JSON.stringify([
        { number: 7, title: "Bug", state: "open", html_url: "https://github.com/Astrion-AGI/astrion-core/issues/7", labels: [{ name: "bug" }] },
        { number: 8, title: "PR is not an issue", state: "open", pull_request: {}, labels: [] },
      ]), { status: 200, headers: { "content-type": "application/json" } });
    }
    return new Response(JSON.stringify({ total_count: 1, repositories: [] }), {
      status: 200, headers: { "content-type": "application/json" },
    });
  };
  const client = new GitHubAppReadOnlyClient({
    appId: "12345", installationId: "67890", privateKey, fetchImpl, clock: () => now,
  });
  return { client, calls, advance: (ms) => { now += ms; } };
}

test("GitHub App client mints an installation token and reads only issue metadata", async () => {
  const { client, calls } = fixture();
  const issues = await client.listIssues("Astrion-AGI", "astrion-core");
  assert.equal(issues.length, 1);
  assert.equal(issues[0].number, 7);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].options.method, "POST");
  assert.match(calls[0].url, /\/app\/installations\/67890\/access_tokens$/);
  assert.equal(calls[1].options.method, "GET");
  assert.match(calls[1].url, /\/repos\/Astrion-AGI\/astrion-core\/issues\?state=open/);
  assert.equal(calls[1].options.headers.Authorization, "Bearer ghs_test_installation_token");
});

test("installation token is reused until near expiry", async () => {
  const { client, calls } = fixture();
  await client.listIssues("Astrion-AGI", "astrion-core");
  await client.listRepositories();
  assert.equal(calls.filter((call) => call.options.method === "POST").length, 1);
});

test("rejects invalid repository and path traversal before making requests", async () => {
  const { client, calls } = fixture();
  await assert.rejects(() => client.listIssues("../evil", "repo"), /invalid characters/i);
  await assert.rejects(() => client.readFile("Astrion-AGI", "astrion-core", "../secrets"), /invalid/i);
  assert.equal(calls.length, 0);
});

test("app JWT has a bounded lifetime and identifies the app", () => {
  const { client } = fixture();
  const [header, payload, signature] = client.createAppJwt().split(".");
  assert.equal(JSON.parse(Buffer.from(header, "base64url").toString()).alg, "RS256");
  const claims = JSON.parse(Buffer.from(payload, "base64url").toString());
  assert.equal(claims.iss, "12345");
  assert.ok(claims.exp - claims.iat <= 8 * 60 + 30);
  assert.ok(signature.length > 100);
});


test("normalizes escaped LF and CRLF private-key environment values", () => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
    publicKeyEncoding: { type: "spki", format: "pem" },
  });
  const escapedPrivateKey = privateKey.replace(/\n/g, "\\r\\n");
  const client = new GitHubAppReadOnlyClient({
    appId: "12345", installationId: "67890", privateKey: escapedPrivateKey,
  });
  const jwt = client.createAppJwt();
  const [header, payload, signature] = jwt.split(".");
  const verifier = createVerify("RSA-SHA256");
  verifier.update(header + "." + payload);
  verifier.end();
  assert.equal(verifier.verify(publicKey, Buffer.from(signature, "base64url")), true);
});


test("dispatches only the fixed Racing proposal workflow on main", async () => {
  const { privateKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
    publicKeyEncoding: { type: "spki", format: "pem" },
  });
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url: String(url), options });
    if (String(url).includes("/access_tokens")) {
      return new Response(JSON.stringify({
        token: "ghs_dispatch_test",
        expires_at: "2026-12-27T12:00:00.000Z"
      }), { status: 201, headers: { "content-type": "application/json" } });
    }
    return new Response(null, { status: 204 });
  };
  const client = new GitHubAppReadOnlyClient({
    appId: "12345", installationId: "67890", privateKey,
    fetchImpl, clock: () => Date.parse("2026-12-26T12:00:00.000Z")
  });
  const result = await client.dispatchRacingProposal("feat/astrion-racing-foundation");
  assert.equal(result.accepted, true);
  const dispatch = calls.find(call => call.options.method === "POST" && call.url.includes("/dispatches"));
  assert.ok(dispatch);
  assert.match(dispatch.url, /evo-live-racing-proposal\.yml\/dispatches$/);
  assert.deepEqual(JSON.parse(dispatch.options.body), {
    ref: "main", inputs: { source_ref: "feat/astrion-racing-foundation" }
  });
  await assert.rejects(() => client.dispatchRacingProposal("main"), /allowlisted/i);
});
