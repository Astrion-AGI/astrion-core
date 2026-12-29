const HOST = "com.astrion.evo.youtube_bridge";
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!["ASTRION_YT_FORWARD_CAPTURE", "ASTRION_YT_DISCONNECT"].includes(message?.type)) return;
  const port = chrome.runtime.connectNative(HOST);
  let finished = false;
  const finish = result => { if (finished) return; finished = true; try { port.disconnect(); } catch {} sendResponse(result); };
  port.onMessage.addListener(finish);
  port.onDisconnect.addListener(() => { if (!finished) finish({ok:false,error:chrome.runtime.lastError?.message || "Native E.V.O. host disconnected."}); });
  port.postMessage(message.type === "ASTRION_YT_DISCONNECT" ? {operation:"disconnect"} : {operation:"capture",capture:message.capture});
  return true;
});
