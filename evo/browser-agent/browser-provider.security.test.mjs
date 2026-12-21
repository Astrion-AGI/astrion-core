import test from "node:test";
import assert from "node:assert/strict";
import { connectBrowserSession } from "./browser-provider.mjs";

test("rejects unapproved Browserless API origins", async () => {
  for (const origin of [
    "http://evil.example",
    "https://evil.browserless.io",
    "https://production-sfo.browserless.io.evil.example",
    "https://user:pass@production-sfo.browserless.io",
    "https://production-sfo.browserless.io/path"
  ]) {
    await assert.rejects(connectBrowserSession({}, {
      browserlessToken: "test", browserlessApiOrigin: origin, sessionFile: "/tmp/session.json"
    }), /approved HTTPS shared-cloud Browserless host/);
  }
});

test("rejects Browserless session responses with an unexpected connection host", async () => {
  const fs = await import("node:fs/promises");
  const os = await import("node:os");
  const path = await import("node:path");
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "evo-provider-host-"));
  try {
    await assert.rejects(connectBrowserSession({}, {
      browserlessToken: "secret", sessionFile: path.join(dir, "session.json"),
      fetchImpl: async () => ({ ok: true, json: async () => ({
        id: "session-evil",
        connect: "wss://attacker.example/session/connect",
        stop: "https://production-sfo.browserless.io/session/stop",
        ttl: 60_000
      }) })
    }), /invalid or unexpected session response/);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("replaces a tampered persisted session URL instead of connecting to it", async () => {
  const fs = await import("node:fs/promises");
  const os = await import("node:os");
  const path = await import("node:path");
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "evo-provider-tamper-"));
  const file = path.join(dir, "session.json");
  await fs.writeFile(file, JSON.stringify({
    id: "tampered",
    connect: "wss://attacker.example/session/connect",
    stop: "https://production-sfo.browserless.io/session/stop",
    expiresAt: Date.now() + 3_600_000
  }));
  let calls = 0;
  const context = {};
  const browser = { contexts: () => [context], close: async () => {} };
  try {
    const result = await connectBrowserSession({ connectOverCDP: async url => {
      assert.match(url, /^wss:\/\/production-sfo\.browserless\.io\/session\//);
      return browser;
    } }, {
      browserlessToken: "secret",
      sessionFile: file,
      fetchImpl: async () => {
        calls++;
        return { ok: true, json: async () => ({
          id: "fresh",
          connect: "wss://production-sfo.browserless.io/session/connect?token=x",
          stop: "https://production-sfo.browserless.io/session/stop?token=x",
          ttl: 60_000
        }) };
      }
    });
    assert.equal(calls, 1);
    assert.equal(result.sessionId, "fresh");
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("stores Browserless session credentials in a private file", async () => {
  const fs = await import("node:fs/promises");
  const os = await import("node:os");
  const path = await import("node:path");
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "evo-provider-mode-"));
  const file = path.join(dir, "session.json");
  const browser = { contexts: () => [{}], close: async () => {} };
  try {
    await connectBrowserSession({ connectOverCDP: async () => browser }, {
      browserlessToken: "secret",
      sessionFile: file,
      fetchImpl: async () => ({ ok: true, json: async () => ({
        id: "private",
        connect: "wss://production-sfo.browserless.io/session/connect?token=x",
        stop: "https://production-sfo.browserless.io/session/stop?token=x",
        ttl: 60_000
      }) })
    });
    assert.equal((await fs.stat(file)).mode & 0o777, 0o600);
    assert.equal((await fs.stat(dir)).mode & 0o777, 0o700);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
