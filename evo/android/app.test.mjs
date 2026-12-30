import test from "node:test";
import assert from "node:assert/strict";
import "./share-evidence.test.mjs";
import { readFile } from "node:fs/promises";
const root = new URL("./", import.meta.url);
const read = name => readFile(new URL(name, root), "utf8");

test("PWA manifest declares standalone Android app and a multipart frame-evidence share target", async () => {
  const manifest = JSON.parse(await read("manifest.webmanifest"));
  assert.equal(manifest.display, "standalone");
  assert.ok(manifest.start_url && manifest.scope);
  assert.equal(manifest.share_target.method, "POST");
  assert.equal(manifest.share_target.enctype, "multipart/form-data");
  assert.equal(manifest.share_target.params.url, "url");
  assert.deepEqual(manifest.share_target.params.files, [
    { name: "evidence", accept: ["image/jpeg", "application/json"] }
  ]);
  assert.ok(manifest.icons.some(icon => icon.src === "./icon.svg"));
});

test("mobile shell exposes video intake, frame inbox and truthful local-only boundary", async () => {
  const html = await read("index.html");
  assert.match(html, /manifest\.webmanifest/);
  assert.match(html, /id="videoUrl"/);
  assert.match(html, /id="save"/);
  assert.match(html, /id="evidenceInbox"/);
  assert.match(html, /local-only intake/i);
  assert.match(html, /not upload frames/i);
  assert.match(html, /type="module" src="\.\/app\.js"/);
  assert.match(html, /YouTube → Share → E\.V\.O\./);
});

test("share intake validates public HTTPS links and does not collect credentials or upload", async () => {
  const js = await read("app.js");
  assert.match(js, /url\.protocol!=="https:"/);
  assert.match(js, /url\.username\|\|url\.password/);
  assert.match(js, /localStorage/);
  assert.match(js, /verifyCaptureEvidencePackage/);
  assert.match(js, /indexedDB/);
  assert.match(js, /Nothing has been uploaded or AI-analyzed/);
  assert.doesNotMatch(js, /fetch\s*\(|XMLHttpRequest|authorization|access_token/i);
});

test("service worker receives only bounded same-origin share POSTs and caches same-origin GET assets", async () => {
  const sw = await read("sw.js");
  assert.match(sw, /request\.method==="POST"/);
  assert.match(sw, /new URL\("\.\/share",self\.registration\.scope\)/);
  assert.match(sw, /getAll\("evidence"\)/);
  assert.match(sw, /indexedDB\.open/);
  assert.match(sw, /request\.method!=="GET"/);
  assert.match(sw, /url\.origin!==location\.origin/);
  assert.match(sw, /astrion-evo-android-v2/);
  assert.match(sw, /MAX_STORED_PACKAGES=20/);
  assert.ok(sw.includes('contentType.toLowerCase().startsWith("multipart/form-data;")'));
  assert.ok(sw.includes("!/^\\d+$/.test(declaredLength)"));
  assert.ok(sw.includes("Number(declaredLength)>1_100_000"));
  assert.match(sw,/async function readBoundedMultipartForm/);
  assert.match(sw,/request\.body\.getReader\(\)/);
  assert.match(sw,/total>1_100_000/);
  assert.match(sw,/new Response\(boundedBody\)\.formData\(\)/);
  assert.doesNotMatch(sw,/request\.formData\(\)/);
  assert.ok(sw.includes('shareRedirect(request.url,"request-size")'));
  assert.match(sw, /MAX_STORED_BYTES=10_000_000/);
  assert.match(sw, /existingRequest=store.getAll\(\)/);
  assert.match(sw, /Local evidence inbox capacity reached/);
  assert.match(await read("app.js"), /storage-quota/);
});
