import test from "node:test";
import assert from "node:assert/strict";
import { connectBrowserSession } from "./browser-provider.mjs";

test("remote provider connects over secure CDP and reuses default context", async () => {
  const context = {};
  let received;
  const browser = { contexts: () => [context], close: async () => {} };
  const result = await connectBrowserSession({ connectOverCDP: async (...args) => { received = args; return browser; } }, {
    remoteEndpoint: "wss://browser.example.test/?token=secret"
  });
  assert.equal(received[0], "wss://browser.example.test/?token=secret");
  assert.equal(result.context, context);
  assert.equal(result.browser, browser);
  assert.equal(result.mode, "remote");
});

test("rejects insecure remote endpoints", async () => {
  await assert.rejects(
    connectBrowserSession({}, { remoteEndpoint: "ws://browser.example.test" }),
    /must use wss/
  );
});

test("rejects a remote provider with no default context", async () => {
  const browser = { contexts: () => [], close: async () => {} };
  await assert.rejects(
    connectBrowserSession({ connectOverCDP: async () => browser }, { remoteEndpoint: "wss://browser.example.test" }),
    /no default browser context/
  );
});

test("local mode launches a persistent profile when no remote endpoint is configured", async () => {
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
