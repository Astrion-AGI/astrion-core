import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");

test("E.V.O. exposes a usable mainline Codespace start control", () => {
  assert.match(html, /<button id="codespacesStart" class="btn primary">Start mainline Codespace<\/button>/);
  assert.doesNotMatch(html, /id="codespacesStart"[^>]*\bdisabled\b/);
});

test("start action requires cost-aware confirmation and uses the authenticated queue", () => {
  const startHandler = html.match(/async function runCodespacesStart\(\) \{([\s\S]*?)\n\}/)?.[1] || "";
  assert.match(startHandler, /confirm\(/);
  assert.match(startHandler, /current remaining allowance has not been verified/i);
  assert.match(startHandler, /await enqueueWorkspace\("codespaces_start"\)/);
  assert.match(startHandler, /backup Codespace will not be touched/i);
  assert.doesNotMatch(startHandler, /fetch\(|\/rest\/v1|service.role|ASTRION_SUPABASE/);
});

test("start control does not claim the Codespace started before controller completion", () => {
  const startHandler = html.match(/async function runCodespacesStart\(\) \{([\s\S]*?)\n\}/)?.[1] || "";
  assert.match(startHandler, /status: "queued"/);
  assert.match(startHandler, /Refresh command result/);
  assert.doesNotMatch(startHandler, /status\([^\n]*"Codespace started"/);
});
