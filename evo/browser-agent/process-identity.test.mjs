import test from "node:test";
import assert from "node:assert/strict";
import { splitProcField, isExpectedServerProcess } from "./process-identity.mjs";

test("splits Linux proc fields on actual NUL bytes", () => {
  assert.deepEqual(splitProcField("node\0server.mjs\0"), ["node", "server.mjs"]);
});

test("accepts only the E.V.O. server in its expected workspace and port", () => {
  const base = {
    cmdline: "node\0server.mjs\0",
    cwd: "/workspaces/astrion-core/evo/browser-agent",
    environment: "PATH=/usr/bin\0ASTRION_BROWSER_PORT=41739\0",
    app: "/workspaces/astrion-core/evo/browser-agent",
    server: "/workspaces/astrion-core/evo/browser-agent/server.mjs",
    port: 41739
  };
  assert.equal(isExpectedServerProcess(base), true);
  assert.equal(isExpectedServerProcess({ ...base, cwd: "/tmp" }), false);
  assert.equal(isExpectedServerProcess({ ...base, environment: "ASTRION_BROWSER_PORT=9999\0" }), false);
  assert.equal(isExpectedServerProcess({ ...base, cmdline: "node\0other.mjs\0" }), false);
});
