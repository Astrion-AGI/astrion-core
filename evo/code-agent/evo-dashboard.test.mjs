import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

test("E.V.O. dashboard inline module has valid JavaScript syntax", async () => {
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  const match = html.match(/<script type="module">([\\s\\S]*?)<\\/script>/);
  assert.ok(match, "E.V.O. dashboard module script must exist");
  const source = match[1].replace(/^import \\{ createAuthClient \} from ["'][^"']+["'];?\\s*/m, "");
  assert.doesNotThrow(() => new vm.Script(source, { filename: "evo/index.html:inline-module" }));
});
