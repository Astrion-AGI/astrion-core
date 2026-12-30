import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const root = new URL("../browser-extension/", import.meta.url);
const read = path => readFile(new URL(path, root), "utf8");

test("extension requests only narrow tab, scripting, storage and explicit host permissions", async () => {
  const manifest = JSON.parse(await read("manifest.json"));
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.permissions, ["activeTab", "scripting", "tabs", "storage"]);
  assert.equal(manifest.host_permissions.includes("<all_urls>"), false);
  assert.equal(manifest.host_permissions.includes("https://www.youtube.com/*"), true);
  assert.equal(manifest.optional_host_permissions.includes("https://*.app.github.dev/*"), true);
  assert.equal(manifest.permissions.includes("cookies"), false);
});

test("capture is user-triggered, bounded and refuses verification challenges", async () => {
  const content = await read("content.js");
  assert.match(content, /EVO_START_CAPTURE/);
  assert.match(content, /i<6/);
  assert.match(content, /verification is required/);
  assert.match(content, /video\.paused/);
  assert.match(content, /document\.visibilityState!==\"visible\"/);
  assert.match(content, /frames\.length<2/);
});

test("extension never reads cookies, credentials, local storage or sign-in fields", async () => {
  const files = await Promise.all(["content.js", "service-worker.js", "popup.js"].map(read));
  const source = files.join("\n");
  assert.doesNotMatch(source, /chrome\.cookies|document\.cookie|localStorage|sessionStorage|password|passwd|credential/i);
  assert.match(source, /captureVisibleTab/);
  assert.match(source, /SHA-256/);
});

test("frame uploads use the scoped bearer token and the active YouTube URL", async () => {
  const worker = await read("service-worker.js");
  assert.match(worker, /authorization.*Bearer/);
  assert.match(worker, /\/video-research/);
  assert.match(worker, /active\?\.id!==id/);
  assert.match(worker, /blob\.size>290000/);
});
