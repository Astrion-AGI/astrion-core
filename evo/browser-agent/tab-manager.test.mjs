import test from "node:test";
import assert from "node:assert/strict";
import { createBrowserTabManager } from "./tab-manager.mjs";

function makePage(url = "about:blank") {
  return {
    currentUrl: url, closed: false,
    url() { return this.currentUrl; },
    async title() { return this.currentUrl; },
    isClosed() { return this.closed; },
    async goto(url) { this.currentUrl = url; },
    async close() { this.closed = true; }
  };
}
function harness() {
  const pages = [makePage("https://example.com/")];
  let active = pages[0];
  const context = {
    pages: () => pages.filter(page => !page.closed),
    async newPage() { const page = makePage(); pages.push(page); return page; }
  };
  const manager = createBrowserTabManager({
    getContext: () => context, getActivePage: () => active, setActivePage: page => { active = page; },
    validateUrl: value => {
      const url = new URL(value);
      if (url.protocol !== "https:") throw new Error("HTTPS required");
      return url;
    },
    assertPublicResolution: async hostname => {
      if (hostname === "private.example") throw new Error("Private network blocked");
    }
  });
  return { manager, pages, getActive: () => active };
}

test("browser tabs keep stable identities while opening, switching and closing", async () => {
  const { manager, pages, getActive } = harness();
  const initial = await manager.list();
  const opened = await manager.open("https://example.org/research");
  assert.equal(opened.url, "https://example.org/research");
  assert.equal(opened.active, true);
  assert.equal((await manager.list()).length, 2);
  await manager.activate(initial[0].id);
  assert.equal(getActive(), pages[0]);
  const remaining = await manager.close(opened.id);
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].id, initial[0].id);
  assert.equal(getActive(), pages[0]);
});

test("browser tab manager blocks unsafe destinations before creating a tab", async () => {
  const { manager, pages } = harness();
  await assert.rejects(manager.open("http://example.org/"), /HTTPS required/);
  await assert.rejects(manager.open("https://private.example/"), /Private network blocked/);
  assert.equal(pages.length, 1);
});

test("browser tab manager enforces a bounded workspace size", async () => {
  const pages = [makePage("https://example.com/")];
  const context = { pages: () => pages.filter(page => !page.closed), async newPage() { const page = makePage(); pages.push(page); return page; } };
  let active = pages[0];
  const manager = createBrowserTabManager({
    getContext: () => context, getActivePage: () => active, setActivePage: page => { active = page; },
    validateUrl: value => new URL(value), assertPublicResolution: async () => {}, maxTabs: 2
  });
  await manager.open("https://example.org/");
  await assert.rejects(manager.open("https://example.net/"), /tab limit reached/);
  assert.equal(pages.length, 2);
});

test("browser tab manager never closes the final remaining tab", async () => {
  const { manager } = harness();
  const [tab] = await manager.list();
  await assert.rejects(manager.close(tab.id), /keeps one browser tab open/);
});
