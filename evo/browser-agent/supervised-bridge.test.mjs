import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const root = new URL("./supervised-bridge/", import.meta.url);
const read = name => readFile(new URL(name, root), "utf8");

test("supervised extension requests evidence capture only after toolbar activation", async () => {
  const source = await read("service-worker.js");
  assert.match(source, /chrome\.action\.onClicked/);
  assert.match(source, /captureVisibleTab/);
  assert.match(source, /action: "capture_active_tab"/);
  assert.doesNotMatch(source, /chrome\.cookies|executeScript|tabs\.update|tabs\.create/);
});

test("extension has least-privilege browser permissions", async () => {
  const manifest = JSON.parse(await read("manifest.json"));
  assert.deepEqual(new Set(manifest.permissions), new Set(["activeTab", "nativeMessaging", "notifications"]));
  assert.deepEqual(manifest.host_permissions, ["http://127.0.0.1:41739/*"]);
  assert.equal(manifest.manifest_version, 3);
});

test("native host accepts only fixed loopback evidence forwarding", async () => {
  const source = await read("native-host.mjs");
  assert.match(source, /const API = "http:\/\/127\.0\.0\.1:41739"/);
  assert.match(source, /message\.action !== "capture_active_tab"/);
  assert.match(source, /ASTRION_EVO_API_TOKEN_FILE/);
  assert.match(source, /authorization: "Bearer " \+ token/);
  assert.doesNotMatch(source, /child_process|exec\(|spawn\(|chrome\.cookies/);
});

test("native host installer binds one exact extension ID and launches the fixed host script", async () => {
  const source = await read("install-native-host.mjs");
  assert.match(source, /\[a-p\]\{32\}/);
  assert.match(source, /allowed_origins/);
  assert.match(source, /args: \[hostPath\]/);
  assert.match(source, /reg\\.exe/);
  assert.match(source, /HKCU/);
});

test("bridge documentation states Android and credential limitations", async () => {
  const source = await read("README.md");
  assert.match(source, /Chrome for Android does not support/);
  assert.match(source, /No cookies, credentials, DOM form contents/);
});
