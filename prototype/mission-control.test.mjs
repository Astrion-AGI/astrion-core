import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const html = await readFile(new URL("./mission-control.html", import.meta.url), "utf8");
test("concept is clearly synthetic and non-live", () => {
  assert.match(html, /CONCEPT PREVIEW/);
  assert.match(html, /No live accounts, tasks or AI systems are connected/);
  assert.match(html, /NOT A LIVE OPERATIONS CONSOLE/);
  assert.match(html, /SYNTHETIC DATA/);
});
test("concept has responsive and accessible affordances", () => {
  assert.match(html, /@media\(max-width:600px\)/);
  assert.match(html, /prefers-reduced-motion:reduce/);
  assert.match(html, /aria-live="polite"/);
  assert.match(html, /id="lang"/);
});
test("sandbox interaction is local-only", () => {
  assert.match(html, /synthetic\.task\.created/);
  assert.match(html, /no network/i);
  assert.doesNotMatch(html, /fetch\s*\(|XMLHttpRequest|WebSocket|navigator\.sendBeacon/);
});
test("inline JavaScript parses without executing", () => {
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.equal(scripts.length, 1);
  assert.doesNotThrow(() => new Function(scripts[0][1]));
});
