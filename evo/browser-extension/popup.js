const $ = id => document.getElementById(id);

async function init() {
  const state = await chrome.storage.local.get(["server", "bridgeToken"]);
  if (state.server) $("server").value = state.server;
  $("status").textContent = state.bridgeToken ? "Paired · token stored locally in this extension." : "Not paired.";
}

function validServer(value) {
  try {
    const url = new URL(value);
    const local = url.protocol === "http:" && ["127.0.0.1", "localhost"].includes(url.hostname) && url.port === "41739";
    const remote = url.protocol === "https:" && /^[a-z0-9-]+-41739\.app\.github\.dev$/i.test(url.hostname);
    return local || remote ? url.origin : null;
  } catch {
    return null;
  }
}

$("pair").onclick = async () => {
  try {
    const server = validServer($("server").value.trim());
    const pairingCode = $("code").value.trim();
    if (!server) throw new Error("Use local port 41739 or the exact E.V.O. Codespaces forwarded HTTPS address.");
    if (server.startsWith("https://")) {
      const granted = await chrome.permissions.request({ origins: [server + "/*"] });
      if (!granted) throw new Error("Permission to connect to this Codespaces address was not granted.");
    }
    if (!/^[a-f0-9]{32}$/i.test(pairingCode)) throw new Error("Enter the 32-character one-time pairing code.");
    const response = await fetch(server + "/browser-bridge/pair", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ pairingCode })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Pairing failed.");
    await chrome.storage.local.set({ server, bridgeToken: result.token });
    $("code").value = "";
    $("status").textContent = "Paired. Token expires in 12 hours; revoke it from the dashboard.";
  } catch (error) {
    $("status").textContent = error.message || String(error);
  }
};

$("capture").onclick = async () => {
  try {
    const state = await chrome.storage.local.get(["bridgeToken"]);
    if (!state.bridgeToken) throw new Error("Pair the extension first.");
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (!tab?.id || !/^https:\/\/(?:www\.|m\.)?youtube\.com\/watch\?v=[A-Za-z0-9_-]{11}/.test(tab.url || "")) {
      throw new Error("Open a YouTube watch tab and start playback first.");
    }
    await chrome.tabs.sendMessage(tab.id, { type: "EVO_START_CAPTURE" });
    $("status").textContent = "Capture started. Keep this YouTube tab visible and playing for about 15 seconds.";
  } catch (error) {
    $("status").textContent = error.message || String(error);
  }
};

init();
