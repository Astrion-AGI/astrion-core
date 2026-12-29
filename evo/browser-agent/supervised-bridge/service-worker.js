const HOST = "com.astrion.evo_bridge";
chrome.action.onClicked.addListener(async tab => {
  try {
    if (!tab?.id || !tab.windowId || !/^https:\/\//i.test(tab.url || "")) {
      throw new Error("Open a public HTTPS page first.");
    }
    const screenshot = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "jpeg", quality: 55 });
    const port = chrome.runtime.connectNative(HOST);
    const response = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("E.V.O. bridge timed out.")), 10000);
      port.onMessage.addListener(message => { clearTimeout(timer); resolve(message); port.disconnect(); });
      port.onDisconnect.addListener(() => {
        if (chrome.runtime.lastError) { clearTimeout(timer); reject(new Error(chrome.runtime.lastError.message)); }
      });
      port.postMessage({ action: "capture_active_tab", title: String(tab.title || "").slice(0, 300), url: tab.url, screenshot });
    });
    if (!response?.ok) throw new Error(response?.error || "Bridge rejected the evidence.");
    await chrome.notifications.create({ type: "basic", iconUrl: "icon.png", title: "E.V.O. evidence captured", message: "A screenshot was sent to your local E.V.O. browser agent." });
  } catch (error) {
    await chrome.notifications.create({ type: "basic", iconUrl: "icon.png", title: "E.V.O. bridge", message: String(error?.message || error).slice(0, 180) });
  }
});
