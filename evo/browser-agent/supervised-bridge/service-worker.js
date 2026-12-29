const HOST = "com.astrion.evo_bridge";
chrome.action.onClicked.addListener(async tab => {
  try {
    if (!tab?.id || typeof tab.windowId !== "number" || !/^https:\/\//i.test(tab.url || "")) {
      throw new Error("Open a public HTTPS page first.");
    }
    const screenshot = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "jpeg", quality: 55 });
    const port = chrome.runtime.connectNative(HOST);
    const response = await new Promise((resolve, reject) => {
      let settled = false;
      const finish = (fn, value) => { if (settled) return; settled = true; clearTimeout(timer); fn(value); };
      const timer = setTimeout(() => { port.disconnect(); finish(reject, new Error("E.V.O. bridge timed out.")); }, 10000);
      port.onMessage.addListener(message => { finish(resolve, message); port.disconnect(); });
      port.onDisconnect.addListener(() => {
        if (chrome.runtime.lastError) finish(reject, new Error(chrome.runtime.lastError.message));
      });
      port.postMessage({ action: "capture_active_tab", title: String(tab.title || "").slice(0, 300), url: tab.url, screenshot });
    });
    if (!response?.ok) throw new Error(response?.error || "Bridge rejected the evidence.");
    await chrome.action.setBadgeBackgroundColor({ color: "#b91c1c" });
    await chrome.action.setBadgeText({ text: "OK" });
  } catch (error) {
    await chrome.action.setBadgeBackgroundColor({ color: "#b91c1c" });
    await chrome.action.setBadgeText({ text: "ERR" });
    console.error("ASTRION E.V.O. bridge:", error?.message || error);
  }
});
