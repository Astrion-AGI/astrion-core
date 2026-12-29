(() => {
  "use strict";
  if (globalThis.__astrionYoutubeBridgeInstalled) return;
  globalThis.__astrionYoutubeBridgeInstalled = true;

  const clean = value => String(value || "").replace(/\\s+/g, " ").trim().slice(0, 12000);
  const readCaptions = () => {
    const tracks = [...document.querySelectorAll("video track[kind='captions'],video track[kind='subtitles']")];
    const activeTrack = tracks.find(track => track.track?.mode === "showing" || track.track?.mode === "hidden");
    const cues = activeTrack?.track?.activeCues;
    if (!cues) return [];
    return [...cues].slice(0, 40).map(cue => ({
      start: Number(cue.startTime.toFixed(2)),
      end: Number(cue.endTime.toFixed(2)),
      text: clean(cue.text).slice(0, 180)
    })).filter(cue => cue.text);
  };

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type !== "ASTRION_YT_READ_CURRENT_TAB") return;
    const video = document.querySelector("video.html5-main-video, ytd-player video, video");
    const title = clean(document.querySelector("h1 yt-formatted-string")?.textContent ||
      document.querySelector("h1")?.textContent || document.title);
    const channel = clean(document.querySelector("#channel-name a")?.textContent ||
      document.querySelector("ytd-channel-name a")?.textContent);
    const description = clean(document.querySelector("#description-inline-expander")?.innerText ||
      document.querySelector("#description")?.innerText).slice(0, 2500);
    sendResponse({
      ok: true,
      source: "active-youtube-tab",
      url: location.href,
      title,
      channel,
      description,
      video: video ? {
        durationSeconds: Number.isFinite(video.duration) ? video.duration : null,
        currentTimeSeconds: Number.isFinite(video.currentTime) ? Number(video.currentTime.toFixed(2)) : null,
        paused: video.paused,
        readyState: video.readyState
      } : null,
      captions: readCaptions(),
      capturedAt: new Date().toISOString(),
      limitations: ["Reads only the active tab after an explicit click.", "Does not read cookies, passwords, account data, private messages, or browser storage.", "No media download or access-control bypass."]
    });
    return true;
  });
})();
