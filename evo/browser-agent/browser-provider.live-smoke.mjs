import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";
import { connectBrowserSession } from "./browser-provider.mjs";

const token = process.env.ASTRION_BROWSERLESS_TOKEN;
assert.ok(token, "ASTRION_BROWSERLESS_TOKEN is required for the live smoke test.");

const dir = await mkdtemp(path.join(os.tmpdir(), "astrion-evo-browserless-"));
let session;
try {
  session = await connectBrowserSession(chromium, {
    browserlessToken: token,
    browserlessApiOrigin: process.env.ASTRION_BROWSERLESS_API_ORIGIN,
    sessionFile: path.join(dir, "session.json"),
    ttlMs: 120_000
  });
  const page = await session.context.newPage();
  await page.goto("https://example.com", { waitUntil: "domcontentloaded", timeout: 30_000 });
  assert.match(await page.title(), /Example Domain/);
  console.log("Browserless live smoke test passed: session created, CDP connected, public page loaded.");
} finally {
  if (session?.browser) await session.browser.close().catch(() => {});
  await rm(dir, { recursive: true, force: true });
}
