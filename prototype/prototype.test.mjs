import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";

const html = readFileSync(new URL("./index.html", import.meta.url), "utf8");
const match = html.match(/<script type="module">([\s\S]*?)<\/script>/);
assert.ok(match, "prototype module script must exist");

const source = match[1].replace(/^import\s+\{[^}]+\}\s+from\s+["'][^"']+["'];\s*/m, "");

test("prototype module has valid JavaScript syntax", () => {
  assert.doesNotThrow(() => new vm.Script(source));
});

test("Save button handler is executable code, not swallowed by a comment", () => {
  assert.match(source, /\n\s*\$\(["']save["']\)\.onclick\s*=\s*\(\)\s*=>/);
});
