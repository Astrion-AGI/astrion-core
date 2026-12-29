import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const root = new URL("./", import.meta.url);
const read = name => readFile(new URL(name, root), "utf8");
test("PWA manifest declares standalone Android app and share target", async () => {
  const manifest = JSON.parse(await read("manifest.webmanifest"));
  assert.equal(manifest.display, "standalone");
  assert.ok(manifest.start_url && manifest.scope);
  assert.equal(manifest.share_target.method, "GET");
  assert.equal(manifest.share_target.params.url, "url");
  assert.ok(manifest.icons.some(icon => icon.src === "./icon.svg"));
});
test("mobile shell exposes video intake and explicit capability boundary", async () => {
  const html = await read("index.html");
  assert.match(html, /manifest\.webmanifest/);
  assert.match(html, /id="videoUrl"/);
  assert.match(html, /id="save"/);
  assert.match(html, /not yet the video-watching engine/i);
  assert.match(html, /YouTube → Share → E\.V\.O\./);
});
test("share intake validates public HTTPS links and does not collect credentials", async () => {
  const js = await read("app.js");
  assert.match(js, /u\.protocol!=="https:"/);
  assert.match(js, /u\.username\|\|u\.password/);
  assert.match(js, /localStorage/);
  assert.doesNotMatch(js, /(?:type|autocomplete)\s*=\s*["\x27]password|authorization|access_token/i);
});
test("service worker caches only same-origin GET app assets", async () => {
  const sw = await read("sw.js");
  assert.match(sw, /e\.request\.method!=="GET"/);
  assert.match(sw, /u\.origin!==location\.origin/);
  assert.match(sw, /astrion-evo-android-v1/);
});
