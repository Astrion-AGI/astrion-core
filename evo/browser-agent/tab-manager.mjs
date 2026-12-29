export function createBrowserTabManager({
  getContext,
  getActivePage,
  setActivePage,
  validateUrl,
  assertPublicResolution,
  guardPage = () => {},
  maxTabs = 8
} = {}) {
  if ([getContext, getActivePage, setActivePage, validateUrl, assertPublicResolution].some(fn => typeof fn !== "function")) {
    throw new TypeError("Browser tab manager requires context, active-page, URL and network-policy adapters.");
  }
  const tabLimit = Math.max(1, Math.min(12, Math.trunc(Number(maxTabs) || 8)));
  const pageIds = new WeakMap();
  let nextId = 1;
  const idFor = page => {
    if (!pageIds.has(page)) pageIds.set(page, "tab-" + nextId++);
    return pageIds.get(page);
  };
  const snapshot = async page => ({
    id: idFor(page), url: page.url(), title: await page.title().catch(() => ""),
    active: page === getActivePage(), closed: page.isClosed()
  });
  const list = async () => {
    const browserContext = getContext();
    if (!browserContext) return [];
    return Promise.all(browserContext.pages().filter(page => !page.isClosed()).map(snapshot));
  };
  const find = tabId => {
    const page = getContext()?.pages().find(candidate => !candidate.isClosed() && idFor(candidate) === tabId);
    if (!page) throw new Error("The requested browser tab is no longer available.");
    return page;
  };
  const open = async url => {
    const target = validateUrl(url);
    await assertPublicResolution(target.hostname);
    const browserContext = getContext();
    if (!browserContext) throw new Error("The persistent browser context is not ready.");
    if (browserContext.pages().filter(candidate => !candidate.isClosed()).length >= tabLimit) throw new Error("E.V.O. browser tab limit reached. Close a tab before opening another.");
    const page = await browserContext.newPage();
    guardPage(page);
    try {
      await page.goto(target.href, { waitUntil: "domcontentloaded", timeout: 30000 });
    } catch (error) {
      await page.close().catch(() => {});
      throw error;
    }
    setActivePage(page);
    return snapshot(page);
  };
  const activate = async tabId => {
    const page = find(tabId);
    setActivePage(page);
    return snapshot(page);
  };
  const close = async tabId => {
    const browserContext = getContext();
    const pages = browserContext?.pages().filter(candidate => !candidate.isClosed()) || [];
    if (pages.length <= 1) throw new Error("E.V.O. keeps one browser tab open; open another tab before closing the last one.");
    const target = find(tabId);
    const wasActive = target === getActivePage();
    await target.close();
    if (wasActive) setActivePage(pages.find(candidate => candidate !== target && !candidate.isClosed()) || null);
    return list();
  };
  return Object.freeze({ list, open, activate, close });
}
