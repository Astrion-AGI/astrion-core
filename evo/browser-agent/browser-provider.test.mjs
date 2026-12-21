import test from "node:test";
import assert from "node:assert/strict";
import { connectBrowserSession } from "./browser-provider.mjs";

test("local mode launches persistent profile when no remote provider is configured", async () => {
  let args;
  const context = {};
  const result = await connectBrowserSession({ launchPersistentContext: async (...a) => { args = a; return context; } }, {
    profile: "/tmp/evo-profile", headless: true, viewport: { width: 1440, height: 900 }, proxy: { server: "http://127.0.0.1:1" }
  });
  assert.equal(result.context, context);
  assert.equal(result.browser, null);
  assert.equal(result.mode, "local");
  assert.equal(args[0], "/tmp/evo-profile");
});

test("rejects non-HTTPS or non-Browserless API origins", async () => {
  await assert.rejects(connectBrowserSession({}, {
    browserlessToken: "test", browserlessApiOrigin: "http://evil.example", sessionFile: "/tmp/session.json"
  }), /HTTPS Browserless host/);
});

test("creates a Browserless session and connects using its secure CDP URL", async () => {
  let requestedUrl;
  let requestedBody;
  let connectedUrl;
  const context = {};
  const browser = { contexts: () => [context], close: async () => {} };
  const fetchImpl = async (url, init) => {
    requestedUrl = String(url);
    requestedBody = JSON.parse(init.body);
    return { ok: true, json: async () => ({ id: "session-1", connect: "wss://production-sfo.browserless.io/session/connect?token=x", stop: "https://production-sfo.browserless.io/session/stop?token=x", ttl: 86_400_000 }) };
  };
  const fs = await import("node:fs/promises");
  const os = await import("node:os");
  const path = await import("node:path");
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "evo-provider-test-"));
  try {
    const result = await connectBrowserSession({ connectOverCDP: async url => { connectedUrl = url; return browser; } }, {
      browserlessToken: "secret", sessionFile: path.join(dir, "session.json"), fetchImpl
    });
    assert.match(requestedUrl, /^https:\/\/production-sfo\.browserless\.io\/session\?token=secret$/);
    assert.equal(requestedBody.ttl, 86_400_000);
    assert.equal(connectedUrl, "wss://production-sfo.browserless.io/session/connect?token=x");
    assert.equal(result.context, context);
    assert.equal(result.mode, "browserless-session");
    const saved = JSON.parse(await fs.readFile(path.join(dir, "session.json"), "utf8"));
    assert.equal(saved.id, "session-1");
    assert.ok(saved.expiresAt > Date.now());
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("reuses a valid persisted Browserless session without creating another", async () => {
  const fs = await import("node:fs/promises");
  const os = await import("node:os");
  const path = await import("node:path");
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "evo-provider-reuse-"));
  const file = path.join(dir, "session.json");
  await fs.writeFile(file, JSON.stringify({ id: "saved", connect: "wss://production-sfo.browserless.io/connect", stop: "https://production-sfo.browserless.io/stop", expiresAt: Date.now() + 3_600_000 }));
  const context = {};
  const browser = { contexts: () => [context], close: async () => {} };
  let calls = 0;
  try {
    const result = await connectBrowserSession({ connectOverCDP: async () => browser }, {
      browserlessToken: "secret", sessionFile: file, fetchImpl: async () => { calls++; throw new Error("should not create"); }
    });
    assert.equal(result.sessionId, "saved");
    assert.equal(calls, 0);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("rejects static remote WebSocket configuration in favor of session lifecycle", async () => {
  await assert.rejects(connectBrowserSession({}, { remoteEndpoint: "wss://browser.example.test" }), /deprecated/);
});
