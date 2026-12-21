import test from "node:test";
import assert from "node:assert/strict";
import { createRemoteOrigin, isAllowedOrigin } from "./origin-policy.mjs";

test("builds the expected GitHub Codespaces forwarded origin", () => {
  assert.equal(
    createRemoteOrigin({ codespaceName: "silver-space", forwardingDomain: "app.github.dev", port: 41739 }),
    "https://silver-space-41739.app.github.dev"
  );
});

test("does not invent a remote origin when Codespaces metadata is incomplete", () => {
  assert.equal(createRemoteOrigin({ codespaceName: "silver-space", forwardingDomain: "", port: 41739 }), null);
  assert.equal(createRemoteOrigin({ codespaceName: "silver-space", forwardingDomain: "app.github.dev", port: 0 }), null);
});

test("remote mode accepts only the exact configured forwarded origin", () => {
  const policy = { remoteMode: true, remoteOrigin: "https://silver-space-41739.app.github.dev" };
  assert.equal(isAllowedOrigin(policy.remoteOrigin, policy), true);
  assert.equal(isAllowedOrigin("https://another-space-41739.app.github.dev", policy), false);
  assert.equal(isAllowedOrigin("https://silver-space-41739.app.github.dev.evil.test", policy), false);
  assert.equal(isAllowedOrigin("https://silver-space-41739.app.github.dev/", policy), false);
  assert.equal(isAllowedOrigin("https://silver-space-41739.app.github.dev", { ...policy, remoteOrigin: null }), false);
});

test("local mode accepts only explicitly listed local origins", () => {
  const policy = { remoteMode: false, localOrigins: new Set(["http://127.0.0.1:41739"]) };
  assert.equal(isAllowedOrigin("http://127.0.0.1:41739", policy), true);
  assert.equal(isAllowedOrigin("http://localhost:41739", policy), false);
  assert.equal(isAllowedOrigin("https://example.com", policy), false);
});

test("requests without an Origin header remain valid for direct health checks", () => {
  assert.equal(isAllowedOrigin(undefined, { remoteMode: true, remoteOrigin: null }), true);
});
