import test from "node:test";
import assert from "node:assert/strict";
import {
  getBrowserProviderConfig, isBrowserlessHostAllowed, createBrowserlessWebSocketUrl,
  connectBrowserless
} from "./browserless-provider.mjs";

const token = "0123456789abcdef0123456789abcdef";

test("local remains the default and requires no cloud credentials", () => {
  assert.deepEqual(getBrowserProviderConfig({}), {
    provider: "local", ephemeral: false, allowedDomains: []
  });
});

test("Browserless configuration is explicit and server-token gated", () => {
  assert.throws(() => getBrowserProviderConfig({ ASTRION_BROWSER_PROVIDER: "browserless" }), /token/);
  const config = getBrowserProviderConfig({
    ASTRION_BROWSER_PROVIDER: "browserless",
    ASTRION_BROWSERLESS_TOKEN: token,
    ASTRION_BROWSERLESS_REGION: "ams",
    ASTRION_BROWSERLESS_TIMEOUT_MS: "999999",
    ASTRION_BROWSER_ALLOWED_HOSTS: "accounts.example.org"
  });
  assert.equal(config.host, "production-ams.browserless.io");
  assert.equal(config.timeoutMs, 115000);
  assert.equal(config.ephemeral, true);
  assert.ok(config.allowedDomains.includes("fiverr.com"));
  assert.ok(config.allowedDomains.includes("accounts.example.org"));
});

test("unknown providers, regions and malformed allowlists fail closed", () => {
  assert.throws(() => getBrowserProviderConfig({ ASTRION_BROWSER_PROVIDER: "tinyfish" }), /Unsupported browser provider/);
  assert.throws(() => getBrowserProviderConfig({
    ASTRION_BROWSER_PROVIDER: "browserless", ASTRION_BROWSERLESS_TOKEN: token,
    ASTRION_BROWSERLESS_REGION: "unknown"
  }), /region/);
  assert.throws(() => getBrowserProviderConfig({
    ASTRION_BROWSER_PROVIDER: "browserless", ASTRION_BROWSERLESS_TOKEN: token,
    ASTRION_BROWSER_ALLOWED_HOSTS: "*.example.org"
  }), /invalid domain/);
});

test("Browserless host allowlist matches exact domains and subdomains only", () => {
  const allowed = ["contra.com", "login.example.org"];
  assert.equal(isBrowserlessHostAllowed("contra.com", allowed), true);
  assert.equal(isBrowserlessHostAllowed("www.contra.com", allowed), true);
  assert.equal(isBrowserlessHostAllowed("evilcontra.com", allowed), false);
  assert.equal(isBrowserlessHostAllowed("example.org", allowed), false);
  assert.equal(isBrowserlessHostAllowed("login.example.org", allowed), true);
});

test("connection URL uses an approved region and encodes token without exposing it in logs", () => {
  const config = getBrowserProviderConfig({
    ASTRION_BROWSER_PROVIDER: "browserless", ASTRION_BROWSERLESS_TOKEN: token
  });
  const url = new URL(createBrowserlessWebSocketUrl(config));
  assert.equal(url.protocol, "wss:");
  assert.equal(url.hostname, "production-sfo.browserless.io");
  assert.equal(url.searchParams.get("token"), token);
  assert.equal(url.searchParams.get("timeout"), "110000");
});

test("connector sanitizes provider errors that could contain the token URL", async () => {
  const chromium = { connectOverCDP: async endpoint => { throw new Error("failed " + endpoint); } };
  await assert.rejects(
    connectBrowserless({ chromium, env: {
      ASTRION_BROWSERLESS_TOKEN: token, ASTRION_BROWSER_PROVIDER: "browserless"
    }}),
    error => error.message.includes("Check the server-side token") && !error.message.includes(token)
  );
});

import { isBrowserlessConnectionAlive, isBrowserContextUsable } from "./browserless-provider.mjs";

test("session health checks fail closed for missing or disconnected Browserless handles", () => {
  assert.equal(isBrowserlessConnectionAlive(undefined), false);
  assert.equal(isBrowserlessConnectionAlive({ isConnected: () => false }), false);
  assert.equal(isBrowserlessConnectionAlive({ isConnected: () => { throw new Error("closed"); } }), false);
  assert.equal(isBrowserlessConnectionAlive({ isConnected: () => true }), true);
});

test("context health checks detect closed contexts without leaking Playwright errors", () => {
  assert.equal(isBrowserContextUsable(undefined), false);
  assert.equal(isBrowserContextUsable({ pages: () => { throw new Error("context closed"); } }), false);
  assert.equal(isBrowserContextUsable({ pages: () => [] }), true);
});
