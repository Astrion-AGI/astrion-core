import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

test("E.V.O. dashboard inline module has valid JavaScript syntax", async () => {
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  const match = html.match(/<script type="module">([\s\S]*?)<\/script>/);
  assert.ok(match, "E.V.O. dashboard module script must exist");
  const source = match[1].replace(/^import \{ createAuthClient \} from ["'][^"']+["'];?\s*/m, "");
  assert.doesNotThrow(() => new vm.Script(source, { filename: "evo/index.html:inline-module" }));
});

test("E.V.O. dashboard exposes the fixed Twitch VOD Cloud Shell task", async () => {
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  assert.match(html, /id="cloudShellTwitch"/);
  assert.match(html, /queueCloudShellTask\("twitch_vod_research_2973127974"\)/);
});
