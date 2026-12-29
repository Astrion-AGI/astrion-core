import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";

const html = readFileSync(new URL("./index.html", import.meta.url), "utf8");
const businessHtml = readFileSync(new URL("../business-assistant.html", import.meta.url), "utf8");
const match = html.match(/<script type="module">([\s\S]*?)<\/script>/);
assert.ok(match, "prototype module script must exist");
const source = match[1].split("\n").filter(line => !line.trimStart().startsWith("import ")).join("\n");

test("prototype module has valid JavaScript syntax", () => {
  assert.doesNotThrow(() => new vm.Script(source));
});

test("Save button handler is executable code, not swallowed by a comment", () => {
  assert.match(source, /\n\s*\$\(["']save["']\)\.onclick\s*=\s*async\s*\(\)\s*=>/);
});

test("authenticated workspace controls and explicit demo fallback exist", () => {
  assert.match(html, /id="accountSignIn"/);
  assert.match(html, /id="accountSignUp"/);
  assert.match(html, /id="accountSignOut"/);
  assert.match(html, /backend-config\.js/);
  assert.match(source, /Backend not configured/);
});


test("Business Assistant AI reply requires the authenticated four-provider synthetic-only workflow", () => {
  assert.match(businessHtml, /id="geminiDraft"/);
  assert.match(businessHtml, /4-provider panel/);
  assert.match(businessHtml, /generateFourProviderSyntheticDraft/);
  assert.match(businessHtml, /fourProviderDraftConfirm/);
  assert.match(businessHtml, /providerCount!==4/);
  assert.match(businessHtml, /humanReviewRequired!==true/);
  assert.match(businessHtml, /sent!==false/);
  assert.doesNotMatch(businessHtml, /ASTRION_(?:GROQ|OPENROUTER|CLOD|CLOUDFLARE)_API_KEY/);
});
