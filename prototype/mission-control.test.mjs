import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("./mission-control.html", import.meta.url), "utf8");

test("Mission Control concept is clearly marked as synthetic and non-live", () => {
  assert.match(html, /CONCEPT PREVIEW/);
  assert.match(html, /No live accounts, tasks or AI systems are connected/);
  assert.match(html, /NOT A LIVE OPERATIONS CONSOLE/);
  assert.match(html, /SYNTHETIC DATA/);
});

test("Mission Control has responsive and accessible safety affordances", () => {
  assert.match(html, /@media\(max-width:600px\)/);
  assert.match(html, /prefers-reduced-motion:reduce/);
  assert.match(html, /aria-live="polite"/);
  assert.match(html, /id="lang"/);
});

test("Mission Control interaction is local-only and contains no network APIs", () => {
  assert.match(html, /synthetic\.task\.created/);
  assert.match(html, /no network/);
  assert.doesNotMatch(html, /fetch\s*\(|XMLHttpRequest|WebSocket|navigator\.sendBeacon/);
});

test("Mission Control inline JavaScript parses without executing it", () => {
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.equal(scripts.length, 1);
  assert.doesNotThrow(() => new Function(scripts[0][1]));
});
