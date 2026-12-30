const DEFAULT_SERVER = "http://127.0.0.1:41739";

async function cfg() {
  const state = await chrome.storage.local.get(["server", "bridgeToken"]);
  return { server: (state.server || DEFAULT_SERVER).replace(/\/$/, ""), token: state.bridgeToken || "" };
}

async function encode(dataUrl) {
  const bitmap = await createImageBitmap(await (await fetch(dataUrl)).blob());
  const scale = Math.min(1, 960 / bitmap.width);
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale)));
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  let quality = 0.58;
  let blob = await canvas.convertToBlob({ type: "image/jpeg", quality });
  while (blob.size > 250000 && quality > 0.20) {
    quality -= 0.08;
    blob = await canvas.convertToBlob({ type: "image/jpeg", quality });
  }
  if (blob.size > 290000) throw new Error("Screenshot exceeds the safe size limit.");
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 32768) binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return {
    dataUrl: "data:image/jpeg;base64," + btoa(binary),
    sha256: [...new Uint8Array(hash)].map(value => value.toString(16).padStart(2, "0")).join("")
  };
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message?.type === "EVO_CAPTURE_FRAME") {
    (async () => {
      try {
        const id = sender.tab?.id;
        const senderUrl = sender.url || "";
        const [active] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        if (!id || active?.id !== id || !/^https:\/\/(?:www\.|m\.)?youtube\.com\/watch\?v=[A-Za-z0-9_-]{11}/.test(senderUrl) ||
            !/^https:\/\/(?:www\.|m\.)?youtube\.com\/watch\?v=[A-Za-z0-9_-]{11}/.test(active.url || "")) {
          throw new Error("The selected YouTube tab is no longer active.");
        }
        const screenshot = await chrome.tabs.captureVisibleTab(active.windowId, { format: "jpeg", quality: 78 });
        const [stillActive] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        if (stillActive?.id !== id) throw new Error("The active tab changed during screenshot capture; the image was discarded.");
        const frame = await encode(screenshot);
        reply({ ok: true, frame: {
          ...frame,
          timeSeconds: message.timeSeconds,
          videoTitle: String(message.videoTitle || "").slice(0, 180),
          videoUrl: String(message.videoUrl || "").slice(0, 2048)
        }});
      } catch (error) {
        reply({ ok: false, error: error.message || String(error) });
      }
    })();
    return true;
  }

  if (message?.type === "EVO_SUBMIT_FRAMES") {
    (async () => {
      try {
        const state = await cfg();
        if (!state.token) throw new Error("Extension is not paired.");
        const response = await fetch(state.server + "/video-research", {
          method: "POST",
          headers: { "content-type": "application/json", authorization: "Bearer " + state.token },
          body: JSON.stringify({
            query: "Analyze user-consented video frames from the authenticated YouTube tab.",
            targetUrl: message.videoUrl,
            maxVideos: 1,
            frameEvidence: message.frames
          })
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "E.V.O. rejected the frames.");
        reply({ ok: true, result });
      } catch (error) {
        reply({ ok: false, error: error.message || String(error) });
      }
    })();
    return true;
  }
});
