let running = false;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function assertCaptureAllowed(videoUrl) {
  if (location.href !== videoUrl) throw new Error("The YouTube video or tab changed during capture.");
  if (document.visibilityState !== "visible") throw new Error("The YouTube tab is no longer visible.");
  const text = document.body?.innerText || "";
  const challenge = /sign\s*in\s+to\s+confirm|confirm\s+(?:that\s+)?you(?:'|’)re\s+not\s+a\s+bot|verify\s+(?:that\s+)?you(?:'|’)re\s+human|unusual\s+traffic|captcha|robot\s+check|verification\s+required/i.test(text);
  const challengeNode = document.querySelector("#captcha-container, ytd-enforcement-message-view-model, form[action*='challenge']");
  if (challenge || challengeNode) throw new Error("A YouTube verification challenge was detected. Resolve it normally; E.V.O. will not bypass it.");
  const video = document.querySelector("video");
  if (!video || video.paused || video.readyState < 2) throw new Error("Playback is paused or the video element is unavailable.");
  return video;
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message?.type !== "EVO_START_CAPTURE") return;
  if (running) {
    reply({ ok: false, error: "Capture already running." });
    return true;
  }
  running = true;
  (async () => {
    try {
      if (!/^https:\/\/(?:www\.|m\.)?youtube\.com\/watch\?v=[A-Za-z0-9_-]{11}/.test(location.href)) {
        throw new Error("An active YouTube watch tab is required.");
      }
      const videoUrl = location.href;
      const videoTitle = document.title.slice(0, 180);
      const frames = [];
      let previousTime = -1;
      for (let i = 0; i < 6; i++) {
        const video = assertCaptureAllowed(videoUrl);
        const timeSeconds = Number(video.currentTime.toFixed(2));
        if (timeSeconds <= previousTime) {
          if (frames.length < 2) throw new Error("Playback timestamps did not advance.");
          break;
        }
        const result = await chrome.runtime.sendMessage({
          type: "EVO_CAPTURE_FRAME", timeSeconds, videoTitle, videoUrl
        });
        if (!result?.ok) throw new Error(result?.error || "Frame capture failed.");
        frames.push(result.frame);
        previousTime = timeSeconds;
        if (i < 5) await sleep(2500);
      }
      if (frames.length < 2) throw new Error("Fewer than two advancing frame samples were captured.");
      assertCaptureAllowed(videoUrl);
      const result = await chrome.runtime.sendMessage({ type: "EVO_SUBMIT_FRAMES", frames, videoUrl, videoTitle });
      if (!result?.ok) throw new Error(result?.error || "E.V.O. rejected frame evidence.");
      alert("E.V.O. received " + frames.length + " frame samples. Analysis status: " + result.result.analysisStatus + ". Open the E.V.O. dashboard for the result.");
    } catch (error) {
      alert("E.V.O. bridge: " + (error?.message || String(error)));
    } finally {
      running = false;
    }
  })();
  reply({ ok: true, started: true });
  return true;
});
