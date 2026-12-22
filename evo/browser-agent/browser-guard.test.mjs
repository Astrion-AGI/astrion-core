import test from "node:test";
import assert from "node:assert/strict";
import { INTERACTIVE_CONTEXT_POLICY, blockPageWebSockets } from "./browser-guard.mjs";

test("interactive browser contexts block downloads and service workers", () => {
  assert.deepEqual(INTERACTIVE_CONTEXT_POLICY, {
    acceptDownloads: false,
    serviceWorkers: "block"
  });
});

test("interactive browser pages close every WebSocket connection", () => {
  let registered;
  blockPageWebSockets({
    routeWebSocket(pattern, handler) {
      registered = { pattern, handler };
    }
  });
  assert.equal(registered.pattern, "**/*");
  let closed = false;
  registered.handler({ close() { closed = true; } });
  assert.equal(closed, true);
});

test("WebSocket guard fails closed when Playwright routing is unavailable", () => {
  assert.throws(() => blockPageWebSockets({}), /WebSocket routing is required/);
});
