import test from "node:test";
import assert from "node:assert/strict";
import { createBrowserBridgeAuth } from "./browser-bridge-auth.mjs";

test("pairing is one-use and creates an expiring session", () => {
  let now = 1000;
  const auth = createBrowserBridgeAuth({ now: () => now, pairingTtlMs: 500, sessionTtlMs: 1000 });
  const code = auth.issuePairingCode();
  assert.match(code, /^[a-f0-9]{32}$/);
  const token = auth.pair(code);
  assert.match(token, /^[a-f0-9]{64}$/);
  assert.equal(auth.authenticate(token), true);
  assert.throws(() => auth.pair(code));
  now += 1000;
  assert.equal(auth.authenticate(token), false);
});

test("expired codes, wrong codes and malformed tokens fail closed", () => {
  let now = 10;
  const auth = createBrowserBridgeAuth({ now: () => now, pairingTtlMs: 10 });
  const code = auth.issuePairingCode();
  assert.throws(() => auth.pair("0".repeat(32)));
  now = 20;
  assert.throws(() => auth.pair(code));
  assert.equal(auth.authenticate("bad"), false);
});

test("revocation clears active sessions and pending pairing", () => {
  const auth = createBrowserBridgeAuth();
  const token = auth.pair(auth.issuePairingCode());
  auth.issuePairingCode();
  auth.revokeAll();
  assert.equal(auth.authenticate(token), false);
  assert.equal(auth.activeSessions, 0);
});
