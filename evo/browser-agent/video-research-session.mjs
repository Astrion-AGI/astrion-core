import { createHash } from "node:crypto";
import { runResearchSession } from "./research-session.mjs";
import { classifyResearchAccess } from "./research-crawler.mjs";
import {
  buildGameplayAnalysisPrompt, buildVideoResearchQuery, parseVideoTarget, parseYoutubePlayerResponse, parseVimeoPlayerConfig,
  selectPreferredCaptionTrack, parseYoutubeOembed,
  parseYoutubeTranscriptXml, parseWebVttTranscript, sampleVideoFrameTimes,
  requestFreeVisionAnalysis
} from "./video-research.mjs";

async function readPageSignals(page) {
  const mainSignals = await page.evaluate(() => {
    const meta = key => document.querySelector('meta[property="' + key + '"],meta[name="' + key + '"]')?.content || "";
    let playerResponse = window.ytInitialPlayerResponse || null;
    if (!playerResponse) {
      const player = document.querySelector("ytd-player");
      try { playerResponse = player?.getPlayerResponse?.() || null; } catch {}
    }
    const video = document.querySelector("video");
    const tracks = video ? [...video.querySelectorAll('track[kind="captions"],track[kind="subtitles"],track')].map(track => ({
      src: track.src || track.getAttribute("src") || "",
      language: track.srclang || "",
      label: track.label || ""
    })).filter(track => track.src.startsWith("https://")).slice(0, 6) : [];
    return {
      title: document.title || meta("og:title"),
      description: meta("og:description") || meta("description"),
      image: meta("og:image"),
      siteName: meta("og:site_name"),
      playerResponse: playerResponse ? { videoDetails: playerResponse.videoDetails || {}, microformat: playerResponse.microformat || {}, captions: playerResponse.captions || {} } : null,
      tracks,
      bodyText: (document.body?.innerText || "").replace(/\s+/g, " ").slice(0, 1600),
      videoState: video ? { duration: Number(video.duration), currentTime: Number(video.currentTime), readyState: video.readyState, paused: video.paused } : null
    };
  });
  const childSignals = [];
  for (const frame of (page.frames?.() || []).slice(1, 16)) {
    const child = await frame.evaluate(() => {
      const video = document.querySelector("video");
      const tracks = video ? [...video.querySelectorAll("track")].map(track => ({
        src: track.src || track.getAttribute("src") || "",
        language: track.srclang || "",
        label: track.label || ""
      })).filter(track => track.src.startsWith("https://")).slice(0, 4) : [];
      return {
        tracks,
        videoState: video ? { duration: Number(video.duration), currentTime: Number(video.currentTime), readyState: video.readyState, paused: video.paused } : null
      };
    }).catch(() => null);
    if (child) childSignals.push(child);
  }
  return {
    ...mainSignals,
    tracks: [...(mainSignals.tracks || []), ...childSignals.flatMap(item => item.tracks || [])].slice(0, 8),
    videoState: mainSignals.videoState || childSignals.find(item => item.videoState)?.videoState || null
  };
}

export function isAllowedCaptionRedirect(initialHost, finalHost) {
  const normalize = value => String(value || "").toLowerCase().replace(/\\.$/, "").replace(/^www\\./, "");
  const initial = normalize(initialHost);
  const final = normalize(finalHost);
  if (!initial || !final) return false;
  const families = [
    ["youtube.com", "youtube-nocookie.com", "googlevideo.com", "ytimg.com"],
    ["twitch.tv", "jtvnw.net", "ttvnw.net"],
    ["vimeo.com", "vimeocdn.com", "akamaized.net"],
    ["dailymotion.com", "dmcdn.net"],
    ["tiktok.com", "tiktokcdn.com", "byteoversea.com"],
    ["instagram.com", "cdninstagram.com", "fbcdn.net"],
    ["facebook.com", "fbcdn.net", "fbsbx.com"],
    ["x.com", "twitter.com", "twimg.com"],
    ["rumble.com", "rumble.cloud"],
    ["streamable.com", "streamableusercontent.com"],
    ["bilibili.com", "bilivideo.com", "bilivideo.cn", "hdslb.com"],
    ["kick.com", "kickcdn.com"],
    ["archive.org"],
    ["reddit.com", "redd.it"]
  ];
  const matches = (host, root) => host === root || host.endsWith("." + root);
  const family = families.find(roots => roots.some(root => matches(initial, root)));
  if (family) return family.some(root => matches(final, root));
  // PeerTube and independent hosts may serve captions from the same origin only.
  return final === initial || final.endsWith("." + initial);
}
async function fetchTranscript(context, url, validateUrl, assertPublicResolution, blockWebSockets) {
  let parsed;
  try { parsed = validateUrl(url); }
  catch { return { status: "blocked_or_unsafe_caption_url", transcript: null }; }
  if (!isAllowedCaptionRedirect(parsed.hostname, parsed.hostname)) return { status: "blocked_or_unsafe_caption_url", transcript: null };
  try { await assertPublicResolution(parsed.hostname); }
  catch { return { status: "blocked_or_unsafe_caption_url", transcript: null }; }
  const page = await context.newPage();
  if (typeof blockWebSockets === "function") blockWebSockets(page);
  if (typeof page.route === "function") {
    await page.route("**/*", async route => {
      try {
        const requestUrl = validateUrl(route.request().url());
        if (!isAllowedCaptionRedirect(parsed.hostname, requestUrl.hostname)) return route.abort();
        await assertPublicResolution(requestUrl.hostname);
        return route.continue();
      } catch {
        return route.abort();
      }
    });
  }
  try {
    const response = await page.goto(parsed.href, { waitUntil: "domcontentloaded", timeout: 15000 });
    if (!response || !response.ok()) return { status: "unavailable", transcript: null };
    const finalCaptionUrl = validateUrl(page.url());
    if (!finalCaptionUrl || finalCaptionUrl.protocol !== "https:" || !isAllowedCaptionRedirect(parsed.hostname, finalCaptionUrl.hostname)) {
      return { status: "blocked_or_unsafe_caption_redirect", transcript: null };
    }
    await assertPublicResolution(finalCaptionUrl.hostname);
    const contentType = response.headers()["content-type"] || "";
    if (!/(?:xml|vtt|text\/plain)/i.test(contentType + " " + parsed.pathname)) return { status: "unsupported_caption_format", transcript: null };
    const raw = await response.text();
    if (Buffer.byteLength(raw, "utf8") > 2_000_000) return { status: "caption_too_large", transcript: null };
    const transcript = /\.vtt(?:$|\?)/i.test(parsed.href) || /WEBVTT/i.test(raw.slice(0, 100))
      ? parseWebVttTranscript(raw)
      : parseYoutubeTranscriptXml(raw);
    return transcript.characters
      ? { status: "available", transcript }
      : { status: "empty", transcript: null };
  } catch {
    return { status: "unavailable", transcript: null };
  } finally {
    await page.close().catch(() => {});
  }
}

async function captureFrames(page, durationSeconds, isLive = false, maxFrames = 3, allowShortVideos = false) {
  if (maxFrames <= 0) return [];
  let locator = null;
  for (const frame of (page.frames?.() || [page.mainFrame()]).slice(0, 16)) {
    const candidate = frame.locator("video").first();
    if (await candidate.count().catch(() => 0) > 0) {
      locator = candidate;
      break;
    }
  }
  if (!locator) return [];
  let state = await locator.evaluate(video => ({
    duration: Number(video.duration),
    currentTime: Number(video.currentTime),
    readyState: Number(video.readyState),
    seekableCount: Number(video.seekable.length),
    paused: Boolean(video.paused)
  })).catch(() => null);
  if (!state) return [];
  if (state.readyState < 2) {
    await locator.evaluate(async video => {
      video.muted = true;
      try {
        await Promise.race([
          video.play().catch(() => {}),
          new Promise(resolve => setTimeout(resolve, 1200))
        ]);
        await new Promise(resolve => setTimeout(resolve, 250));
      } catch {}
      video.pause();
    }).catch(() => {});
    state = await locator.evaluate(video => ({
      duration: Number(video.duration),
      currentTime: Number(video.currentTime),
      readyState: Number(video.readyState),
      seekableCount: Number(video.seekable.length),
      paused: Boolean(video.paused)
    })).catch(() => null);
  }
  if (!state || state.readyState < 2) return [];
  const duration = durationSeconds || state.duration;
  const times = isLive || state.seekableCount < 1
    ? [state.currentTime]
    : allowShortVideos && Number.isFinite(duration) && duration > 0 && duration < 8
      ? Array.from({ length: Math.max(1, Math.min(3, maxFrames)) }, (_, index) => Number((duration * (index + 1) / (Math.max(1, Math.min(3, maxFrames)) + 1)).toFixed(2)))
      : sampleVideoFrameTimes(duration, maxFrames);
  const frames = [];
  for (const time of times) {
    try {
      const actualTime = await locator.evaluate(async (video, target) => {
        video.muted = true;
        video.pause();
        if (Number.isFinite(target) && Number.isFinite(video.duration) && video.seekable.length > 0) {
          video.currentTime = Math.min(Math.max(target, 0), Math.max(0, video.duration - 0.25));
          await new Promise(resolve => {
            const finish = () => resolve();
            video.addEventListener("seeked", finish, { once: true });
            setTimeout(finish, 900);
          });
        }
        return Number(video.currentTime) || 0;
      }, time);
      const bytes = await locator.screenshot({ type: "jpeg", quality: 48, timeout: 5000 });
      if (!bytes || bytes.length < 100 || bytes.length > 1_000_000) continue;
      frames.push({ timeSeconds: Number(actualTime.toFixed(2)), sha256: createHash("sha256").update(bytes).digest("hex"), dataUrl: "data:image/jpeg;base64," + bytes.toString("base64") });
    } catch {
      // A protected, unavailable or non-seekable player is not bypassed.
    }
  }
  return frames;
}

async function captureDirectHlsFrames({
  context, manifestUrl, durationSeconds = 0, maxFrames = 3,
  validateUrl, assertPublicResolution, blockWebSockets
} = {}) {
  let safeUrl;
  try {
    safeUrl = validateUrl(manifestUrl);
    await assertPublicResolution(safeUrl.hostname);
  } catch {
    return { frames: [], durationSeconds: 0, reason: "direct_hls_url_rejected" };
  }
  const page = await context.newPage();
  if (typeof blockWebSockets === "function") blockWebSockets(page);
  if (typeof page.route === "function") {
    await page.route("**/*", async route => {
      try {
        if (!["GET", "HEAD"].includes(route.request().method())) return route.abort();
        const requestUrl = validateUrl(route.request().url());
        await assertPublicResolution(requestUrl.hostname);
        return route.continue();
      } catch {
        return route.abort();
      }
    });
  }
  try {
    return await captureHlsOnPage({
      page, manifestUrl: safeUrl.href, durationSeconds, maxFrames,
      validateUrl, assertPublicResolution
    });
  } finally {
    await page.close().catch(() => {});
  }
}

async function captureDirectDashFrames({
  context, manifestUrl, durationSeconds = 0, maxFrames = 3,
  validateUrl, assertPublicResolution, blockWebSockets
} = {}) {
  let safeUrl;
  try {
    safeUrl = validateUrl(manifestUrl);
    await assertPublicResolution(safeUrl.hostname);
  } catch {
    return { frames: [], durationSeconds: 0, reason: "direct_dash_url_rejected" };
  }
  const page = await context.newPage();
  if (typeof blockWebSockets === "function") blockWebSockets(page);
  if (typeof page.route === "function") {
    await page.route("**/*", async route => {
      try {
        if (!["GET", "HEAD"].includes(route.request().method())) return route.abort();
        const requestUrl = validateUrl(route.request().url());
        await assertPublicResolution(requestUrl.hostname);
        return route.continue();
      } catch {
        return route.abort();
      }
    });
  }
  try {
    return await captureDashOnPage({
      page, manifestUrl: safeUrl.href, durationSeconds, maxFrames,
      validateUrl, assertPublicResolution
    });
  } finally {
    await page.close().catch(() => {});
  }
}

async function captureDirectHtml5Frames({
  context, mediaUrl, maxFrames = 3, validateUrl, assertPublicResolution, blockWebSockets
} = {}) {
  let safeUrl;
  try {
    safeUrl = validateUrl(mediaUrl);
    await assertPublicResolution(safeUrl.hostname);
  } catch {
    return { frames: [], durationSeconds: 0, reason: "direct_media_url_rejected" };
  }
  const page = await context.newPage();
  if (typeof blockWebSockets === "function") blockWebSockets(page);
  if (typeof page.route === "function") {
    await page.route("**/*", async route => {
      try {
        if (!["GET", "HEAD"].includes(route.request().method())) return route.abort();
        const requestUrl = validateUrl(route.request().url());
        await assertPublicResolution(requestUrl.hostname);
        return route.continue();
      } catch {
        return route.abort();
      }
    });
  }
  try {
    const escapedSource = safeUrl.href.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
    await page.setContent(
      '<!doctype html><html><head><meta name="referrer" content="no-referrer"></head><body style="margin:0;background:#000"><video id="evo-direct-video" muted playsinline controls preload="auto" src="' + escapedSource + '" style="width:100%;height:100%;object-fit:contain"></video></body></html>',
      { waitUntil: "domcontentloaded", timeout: 10000 }
    );
    await page.waitForFunction(() => {
      const video = document.querySelector("video");
      return Boolean(video && video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0);
    }, null, { timeout: 15000 }).catch(() => {});
    const state = await page.locator("video").evaluate(video => ({
      duration: Number(video.duration),
      readyState: Number(video.readyState),
      width: Number(video.videoWidth),
      height: Number(video.videoHeight)
    })).catch(() => null);
    if (!state || state.readyState < 2 || state.width < 1 || state.height < 1) {
      return { frames: [], durationSeconds: state?.duration || 0, reason: "direct_media_not_playable" };
    }
    const frames = await captureFrames(page, state.duration, false, Math.min(3, maxFrames), true);
    return { frames, durationSeconds: state.duration, reason: frames.length ? "captured" : "direct_media_frame_capture_failed" };
  } catch {
    return { frames: [], durationSeconds: 0, reason: "direct_media_playback_error" };
  } finally {
    await page.close().catch(() => {});
  }
}

async function captureHlsOnPage({
  page, manifestUrl, durationSeconds = 0, maxFrames = 3,
  validateUrl, assertPublicResolution
} = {}) {
  let safeManifest;
  let libraryUrl;
  try {
    safeManifest = validateUrl(manifestUrl);
    await assertPublicResolution(safeManifest.hostname);
    libraryUrl = validateUrl("https://cdn.jsdelivr.net/npm/hls.js@1.7.5/dist/hls.min.js");
    await assertPublicResolution(libraryUrl.hostname);
  } catch {
    return { frames: [], reason: "hls_manifest_or_player_library_url_rejected" };
  }
  try {
    await page.setContent(
      '<!doctype html><html><head><meta name="referrer" content="origin"></head><body style="margin:0;background:#000"><video id="evo-hls-video" muted playsinline controls preload="auto" style="width:100vw;height:100vh;object-fit:contain"></video></body></html>',
      { waitUntil: "domcontentloaded", timeout: 10000 }
    );
    await page.addScriptTag({ url: libraryUrl.href, timeout: 12000 });
    await page.evaluate(streamUrl => {
      const video = document.querySelector("video");
      if (!video) throw new Error("The isolated HLS video element is missing.");
      video.muted = true;
      if (window.Hls && window.Hls.isSupported()) {
        const hls = new window.Hls({
          enableWorker: false,
          lowLatencyMode: false,
          maxBufferLength: 18,
          maxMaxBufferLength: 36,
          backBufferLength: 6,
          capLevelToPlayerSize: true
        });
        window.__evoHls = hls;
        hls.on(window.Hls.Events.MEDIA_ATTACHED, () => hls.loadSource(streamUrl));
        hls.on(window.Hls.Events.MANIFEST_PARSED, () => video.play().catch(() => {}));
        hls.attachMedia(video);
      } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
        video.src = streamUrl;
        video.play().catch(() => {});
      } else {
        throw new Error("This browser does not support HLS playback.");
      }
    }, safeManifest.href);
    await page.waitForFunction(() => {
      const video = document.querySelector("video");
      return Boolean(video && video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0);
    }, null, { timeout: 20000 }).catch(() => {});
    const state = await page.locator("video").evaluate(video => ({
      duration: Number(video.duration),
      readyState: Number(video.readyState),
      width: Number(video.videoWidth),
      height: Number(video.videoHeight)
    })).catch(() => null);
    if (!state || state.readyState < 2 || state.width < 1 || state.height < 1) {
      return { frames: [], reason: "hls_manifest_not_playable", durationSeconds: state?.duration || 0 };
    }
    const frames = await captureFrames(page, durationSeconds || state.duration, false, Math.min(3, maxFrames), true);
    return { frames, durationSeconds: state.duration, reason: frames.length ? "captured_hls" : "hls_frame_capture_failed" };
  } catch {
    return { frames: [], reason: "hls_playback_error" };
  }
}

async function captureDashOnPage({
  page, manifestUrl, durationSeconds = 0, maxFrames = 3,
  validateUrl, assertPublicResolution
} = {}) {
  let safeManifest;
  let libraryUrl;
  try {
    safeManifest = validateUrl(manifestUrl);
    await assertPublicResolution(safeManifest.hostname);
    libraryUrl = validateUrl("https://cdn.dashjs.org/latest/dash.all.min.js");
    await assertPublicResolution(libraryUrl.hostname);
  } catch {
    return { frames: [], reason: "dash_manifest_or_player_library_url_rejected" };
  }
  try {
    await page.setContent(
      '<!doctype html><html><head><meta name="referrer" content="origin"></head><body style="margin:0;background:#000"><video id="evo-dash-video" muted playsinline controls preload="auto" style="width:100vw;height:100vh;object-fit:contain"></video></body></html>',
      { waitUntil: "domcontentloaded", timeout: 10000 }
    );
    await page.addScriptTag({ url: libraryUrl.href, timeout: 12000 });
    await page.evaluate(streamUrl => {
      const video = document.querySelector("video");
      if (!video || !window.dashjs?.MediaPlayer) throw new Error("The isolated DASH player is unavailable.");
      const player = window.dashjs.MediaPlayer().create();
      window.__evoDash = player;
      player.updateSettings({
        streaming: {
          lowLatencyEnabled: false,
          buffer: { stableBufferTime: 8, bufferTimeAtTopQuality: 12, bufferToKeep: 4 }
        }
      });
      player.initialize(video, streamUrl, true);
    }, safeManifest.href);
    await page.waitForFunction(() => {
      const video = document.querySelector("video");
      return Boolean(video && video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0);
    }, null, { timeout: 20000 }).catch(() => {});
    const state = await page.locator("video").evaluate(video => ({
      duration: Number(video.duration),
      readyState: Number(video.readyState),
      width: Number(video.videoWidth),
      height: Number(video.videoHeight)
    })).catch(() => null);
    if (!state || state.readyState < 2 || state.width < 1 || state.height < 1) {
      return { frames: [], reason: "dash_manifest_not_playable", durationSeconds: state?.duration || 0 };
    }
    const frames = await captureFrames(page, durationSeconds || state.duration, false, Math.min(3, maxFrames), true);
    return { frames, durationSeconds: state.duration, reason: frames.length ? "captured_dash" : "dash_frame_capture_failed" };
  } catch {
    return { frames: [], reason: "dash_playback_error" };
  }
}

async function captureVimeoProgressiveFrames({
  context, videoId, durationSeconds = 0, maxFrames = 3,
  validateUrl, assertPublicResolution, blockWebSockets
} = {}) {
  if (!/^[0-9]{6,15}$/.test(String(videoId || "")) || maxFrames <= 0) return { frames: [], config: null, reason: "invalid_or_unsupported_video_id" };
  let configUrl;
  try {
    configUrl = validateUrl("https://player.vimeo.com/video/" + videoId + "/config");
    await assertPublicResolution(configUrl.hostname);
  } catch {
    return { frames: [], config: null, reason: "public_config_url_rejected" };
  }
  const page = await context.newPage();
  if (typeof blockWebSockets === "function") blockWebSockets(page);
  if (typeof page.route === "function") {
    await page.route("**/*", async route => {
      try {
        if (!["GET", "HEAD"].includes(route.request().method())) return route.abort();
        const requestUrl = validateUrl(route.request().url());
        await assertPublicResolution(requestUrl.hostname);
        return route.continue();
      } catch {
        return route.abort();
      }
    });
  }
  try {
    const response = await page.goto(configUrl.href, { waitUntil: "domcontentloaded", timeout: 15000 });
    if (!response?.ok()) return { frames: [], config: null, reason: "public_config_http_" + (response?.status?.() || "unavailable") };
    const finalConfigUrl = validateUrl(page.url());
    if (!finalConfigUrl || !isAllowedCaptionRedirect(configUrl.hostname, finalConfigUrl.hostname)) return { frames: [], config: null, reason: "public_config_redirect_rejected" };
    await assertPublicResolution(finalConfigUrl.hostname);
    const raw = await response.text();
    if (Buffer.byteLength(raw, "utf8") > 2_000_000) return { frames: [], config: null, reason: "public_config_too_large" };
    const config = parseVimeoPlayerConfig(raw);
    if (!config) return { frames: [], config: null, reason: "public_config_unreadable" };
    if (!config.progressive.length && !config.hlsUrl) return { frames: [], config, reason: "no_public_playable_stream", progressiveCount: 0 };
    if (config.drmProtected) return { frames: [], config, reason: "drm_protected_stream", progressiveCount: config.progressive.length, hasHls: Boolean(config.hlsUrl), hasDash: Boolean(config.dashUrl) };
    for (const candidate of config.progressive.slice(0, 4)) {
      let mediaUrl;
      try {
        mediaUrl = validateUrl(candidate.url);
        await assertPublicResolution(mediaUrl.hostname);
      } catch {
        continue;
      }
      const escapedSource = mediaUrl.href.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
      await page.setContent(
        '<!doctype html><html><head><meta name="referrer" content="origin"></head><body style="margin:0;background:#000"><video id="evo-vimeo-video" muted playsinline controls preload="auto" src="' + escapedSource + '" style="width:100%;height:100%;object-fit:contain"></video></body></html>',
        { waitUntil: "domcontentloaded", timeout: 10000 }
      );
      await page.waitForFunction(() => {
        const video = document.querySelector("video");
        return Boolean(video && video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0);
      }, null, { timeout: 12000 }).catch(() => {});
      const frames = await captureFrames(page, durationSeconds || config.durationSeconds, false, Math.min(3, maxFrames));
      if (frames.length) return { frames, config, mediaQuality: candidate.quality || String(candidate.width || "") + "px", reason: "captured" };
    }
    if (config.hlsUrl) {
      let hlsUrl;
      let hlsLibraryUrl;
      try {
        hlsUrl = validateUrl(config.hlsUrl);
        await assertPublicResolution(hlsUrl.hostname);
        hlsLibraryUrl = validateUrl("https://cdn.jsdelivr.net/npm/hls.js@1.7.5/dist/hls.min.js");
        await assertPublicResolution(hlsLibraryUrl.hostname);
        await page.setContent(
          '<!doctype html><html><head><meta name="referrer" content="origin"></head><body style="margin:0;background:#000"><video id="evo-vimeo-video" muted playsinline controls preload="auto" style="width:100%;height:100%;object-fit:contain"></video></body></html>',
          { waitUntil: "domcontentloaded", timeout: 10000 }
        );
        await page.addScriptTag({ url: hlsLibraryUrl.href, timeout: 12000 });
        await page.evaluate(streamUrl => {
          const video = document.querySelector("video");
          if (!video) throw new Error("The isolated video element is missing.");
          video.muted = true;
          if (window.Hls && window.Hls.isSupported()) {
            const hls = new window.Hls({
              enableWorker: false,
              lowLatencyMode: false,
              maxBufferLength: 18,
              maxMaxBufferLength: 36,
              backBufferLength: 6,
              capLevelToPlayerSize: true
            });
            window.__evoHls = hls;
            hls.on(window.Hls.Events.MEDIA_ATTACHED, () => hls.loadSource(streamUrl));
            hls.on(window.Hls.Events.MANIFEST_PARSED, () => video.play().catch(() => {}));
            hls.attachMedia(video);
          } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
            video.src = streamUrl;
            video.play().catch(() => {});
          } else {
            throw new Error("This browser does not support HLS playback.");
          }
        }, hlsUrl.href);
        await page.waitForFunction(() => {
          const video = document.querySelector("video");
          return Boolean(video && video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0);
        }, null, { timeout: 20000 }).catch(() => {});
        const frames = await captureFrames(page, durationSeconds || config.durationSeconds, false, Math.min(3, maxFrames));
        if (frames.length) return { frames, config, mediaQuality: "HLS", reason: "captured_hls" };
      } catch {
        // A public HLS manifest that cannot be played without bypassing access controls is not usable evidence.
      }
    }
    return { frames: [], config, reason: config.progressive.length ? "progressive_and_hls_sources_unplayable" : config.hlsUrl ? "hls_source_unplayable" : "no_public_playable_stream", progressiveCount: config.progressive.length, hasHls: Boolean(config.hlsUrl) };
  } catch {
    return { frames: [], config: null, reason: "public_progressive_playback_error" };
  } finally {
    await page.close().catch(() => {});
  }
}

export function isGenericYoutubePageTitle(value, videoId = "") {
  const title = String(value || "").trim();
  return !title || title === String(videoId || "") ||
    /^(?:youtube(?:\s*[-|:·].*)?|[-|:·]\s*youtube)$/i.test(title);
}

export async function fetchYoutubeOembedMetadata({
  context, videoUrl, validateUrl, assertPublicResolution, blockWebSockets
} = {}) {
  const target = parseVideoTarget(videoUrl);
  if (!target || target.platform !== "youtube") return null;
  const endpoint = new URL("https://www.youtube.com/oembed");
  endpoint.searchParams.set("url", target.canonicalUrl);
  endpoint.searchParams.set("format", "json");
  let safeUrl;
  try {
    safeUrl = validateUrl(endpoint.href);
    await assertPublicResolution(safeUrl.hostname);
  } catch {
    return null;
  }
  const page = await context.newPage();
  if (typeof blockWebSockets === "function") blockWebSockets(page);
  try {
    const response = await page.goto(safeUrl.href, { waitUntil: "domcontentloaded", timeout: 10000 });
    if (!response?.ok()) return null;
    const finalUrl = validateUrl(page.url());
    if (!finalUrl || finalUrl.protocol !== "https:" || !isAllowedCaptionRedirect(safeUrl.hostname, finalUrl.hostname)) return null;
    await assertPublicResolution(finalUrl.hostname);
    const raw = await page.locator("body").innerText({ timeout: 3000 }).catch(() => "");
    return parseYoutubeOembed(raw);
  } catch {
    return null;
  } finally {
    await page.close().catch(() => {});
  }
}

export async function captureYoutubeEmbedFrames({
  context, videoId, durationSeconds = 0, maxFrames = 3,
  validateUrl, assertPublicResolution, blockWebSockets, diagnostics = []
} = {}) {
  if (!/^[A-Za-z0-9_-]{6,20}$/.test(String(videoId || ""))) return [];
  const candidates = [
    "https://www.youtube-nocookie.com/embed/" + videoId + "?autoplay=1&controls=1&mute=1&playsinline=1",
    "https://www.youtube.com/embed/" + videoId + "?autoplay=1&controls=1&mute=1&playsinline=1"
  ];
  for (const candidate of candidates) {
    let embedUrl;
    try {
      embedUrl = validateUrl(candidate);
      if (embedUrl.protocol !== "https:" || !["youtube-nocookie.com", "www.youtube-nocookie.com"].includes(embedUrl.hostname) && !["youtube.com", "www.youtube.com"].includes(embedUrl.hostname)) continue;
      await assertPublicResolution(embedUrl.hostname);
    } catch {
      continue;
    }
    const page = await context.newPage();
    if (typeof blockWebSockets === "function") blockWebSockets(page);
    try {
      const response = await page.goto(embedUrl.href, { waitUntil: "domcontentloaded", timeout: 20000 });
      if (!response?.ok()) continue;
      const finalUrl = validateUrl(page.url());
      if (!finalUrl || finalUrl.protocol !== "https:" || !isAllowedCaptionRedirect(embedUrl.hostname, finalUrl.hostname)) continue;
      await assertPublicResolution(finalUrl.hostname);
      await page.waitForTimeout?.(3500);
      const frameStates = [];
      for (const frame of (page.frames?.() || [page.mainFrame()]).slice(0, 16)) {
        const video = frame.locator("video").first();
        const count = await video.count().catch(() => 0);
        if (!count) {
          frameStates.push({ frameUrl: frame.url?.() || "", videoCount: 0 });
          continue;
        }
        let state = await video.evaluate(element => ({
          duration: Number(element.duration),
          currentTime: Number(element.currentTime),
          readyState: Number(element.readyState),
          networkState: Number(element.networkState),
          width: Number(element.videoWidth),
          height: Number(element.videoHeight),
          paused: Boolean(element.paused)
        })).catch(() => null);
        if (state && state.readyState < 2) {
          await video.evaluate(async element => {
            element.muted = true;
            try {
              await Promise.race([
                element.play().catch(() => {}),
                new Promise(resolve => setTimeout(resolve, 1800))
              ]);
            } catch {}
          }).catch(() => {});
          await page.waitForTimeout?.(700);
          state = await video.evaluate(element => ({
            duration: Number(element.duration),
            currentTime: Number(element.currentTime),
            readyState: Number(element.readyState),
            networkState: Number(element.networkState),
            width: Number(element.videoWidth),
            height: Number(element.videoHeight),
            paused: Boolean(element.paused)
          })).catch(() => state);
        }
        frameStates.push({ frameUrl: frame.url?.() || "", videoCount: count, videoState: state });
      }
      const frames = await captureFrames(page, durationSeconds, false, Math.min(3, maxFrames));
      diagnostics.push({
        host: embedUrl.hostname,
        finalUrl: finalUrl.href,
        title: await page.title?.().catch(() => "") || "",
        frameStates
      });
      if (frames.length) return frames;
    } catch {
      // Try the other official public embed host; never bypass a blocked player.
    } finally {
      await page.close().catch(() => {});
    }
  }
  return [];
}

export async function captureYoutubeThumbnail({
  context, thumbnailUrl = "", videoId = "", validateUrl, assertPublicResolution, blockWebSockets
} = {}) {
  const candidate = thumbnailUrl || ("https://i.ytimg.com/vi/" + String(videoId || "") + "/hqdefault.jpg");
  let safeUrl;
  try {
    safeUrl = validateUrl(candidate);
    if (safeUrl.protocol !== "https:" || !safeUrl.hostname.toLowerCase().endsWith(".ytimg.com")) return null;
    await assertPublicResolution(safeUrl.hostname);
  } catch {
    return null;
  }
  const page = await context.newPage();
  if (typeof blockWebSockets === "function") blockWebSockets(page);
  try {
    const response = await page.goto(safeUrl.href, { waitUntil: "domcontentloaded", timeout: 10000 });
    if (!response?.ok() || !/^image\//i.test(response.headers()["content-type"] || "")) return null;
    const finalUrl = validateUrl(page.url());
    if (!finalUrl || finalUrl.protocol !== "https:" || !finalUrl.hostname.toLowerCase().endsWith(".ytimg.com")) return null;
    await assertPublicResolution(finalUrl.hostname);
    const image = page.locator("img").first();
    if (await image.count().catch(() => 0) < 1) return null;
    const bytes = await image.screenshot({ type: "jpeg", quality: 48, timeout: 5000 });
    if (!bytes || bytes.length < 100 || bytes.length > 1_000_000) return null;
    return {
      timeSeconds: null,
      evidenceType: "thumbnail",
      sha256: createHash("sha256").update(bytes).digest("hex"),
      dataUrl: "data:image/jpeg;base64," + bytes.toString("base64")
    };
  } catch {
    return null;
  } finally {
    await page.close().catch(() => {});
  }
}

export async function runVideoResearchSession({
  context, query = "", targetUrl = "", maxVideos = 2,
  validateUrl, assertPublicResolution, blockWebSockets, env = process.env, fetchImpl = fetch, discover = runResearchSession
} = {}) {
  if (!context || typeof context.newPage !== "function") throw new Error("A live E.V.O. browser context is required.");
  const cleanQuery = String(query || "").trim().slice(0, 180);
  const cleanTarget = String(targetUrl || "").trim().slice(0, 2048);
  if (!cleanQuery && !cleanTarget) throw new Error("Enter a research topic or a public HTTPS video URL.");
  if (cleanTarget) {
    let parsedUrl;
    try { parsedUrl = new URL(cleanTarget); } catch {}
    if (!parsedUrl || parsedUrl.protocol !== "https:" || parsedUrl.username || parsedUrl.password) {
      throw new Error("The direct URL must be a supported public HTTPS video page or media URL.");
    }
  }
  const directTarget = cleanTarget ? parseVideoTarget(cleanTarget, { allowGeneric: true }) : null;
  if (cleanTarget && !directTarget) throw new Error("The direct URL must be a supported public HTTPS video page or media URL.");
  const limit = Math.max(1, Math.min(2, Math.trunc(Number(maxVideos) || 2)));
  const searchQuery = cleanQuery ? buildVideoResearchQuery(cleanQuery) : "";
  const discovery = await discover({
    context,
    query: searchQuery,
    targetUrl: cleanTarget,
    maxPages: cleanQuery ? 12 : 1,
    maxTextChars: cleanQuery ? 12000 : 4000,
    validateUrl,
    assertPublicResolution,
    blockWebSockets
  });
  const candidateUrls = [];
  const addCandidate = (value, allowGeneric = false) => {
    const parsed = parseVideoTarget(value || "", { allowGeneric });
    if (parsed && !candidateUrls.includes(parsed.canonicalUrl)) candidateUrls.push(parsed.canonicalUrl);
  };
  if (cleanTarget) addCandidate(cleanTarget, true);
  const videoLinkHint = /\b(?:video|watch|play|clip|gameplay|stream|replay|vod|highlights|trailer|livestream|live stream|full match|race footage)\b/i;
  for (const record of discovery.pages || []) {
    const recordHint = [record.title, record.description, record.discoveredByLinkText].filter(Boolean).join(" ");
    if (videoLinkHint.test(recordHint)) addCandidate(record.url, true);
    for (const link of record.discoveredLinks || []) {
      const label = String(link.text || link.title || "");
      addCandidate(link.url || link.href, videoLinkHint.test(label));
    }
  }

  const videos = [];
  const transcripts = [];
  const frameSets = [];
  const errors = [];
  const orderedCandidates = cleanTarget ? candidateUrls : candidateUrls.sort((left, right) => Number(parseVideoTarget(left)?.kind === "channel") - Number(parseVideoTarget(right)?.kind === "channel"));
  for (const videoUrl of orderedCandidates.slice(0, limit)) {
    let target = parseVideoTarget(videoUrl, { allowGeneric: true }) || (directTarget?.canonicalUrl === videoUrl ? directTarget : null);
    if (!target) continue;
    const safeUrl = validateUrl(videoUrl);
    await assertPublicResolution(safeUrl.hostname);
    const page = await context.newPage();
    if (typeof blockWebSockets === "function") blockWebSockets(page);
    try {
      let response;
      let finalVideoUrl;
      let finalTarget;
      if (target.platform === "dash") {
        await page.setContent('<!doctype html><html><body></body></html>', { waitUntil: "domcontentloaded", timeout: 10000 });
        response = { status: () => 200 };
        finalVideoUrl = safeUrl;
        finalTarget = target;
      } else {
        response = await page.goto(safeUrl.href, { waitUntil: "domcontentloaded", timeout: 20000 });
        finalVideoUrl = validateUrl(page.url());
        finalTarget = finalVideoUrl ? parseVideoTarget(finalVideoUrl.href, { allowGeneric: target.platform === "web" }) : null;
        if (!finalVideoUrl || !finalTarget) throw new Error("Video page redirected outside the supported public HTTPS video URL set.");
        target = finalTarget;
        await assertPublicResolution(finalVideoUrl.hostname);
      }
      await page.waitForTimeout?.(900);
      const initialSignals = await readPageSignals(page);
      const initialStatus = classifyResearchAccess({ status: response?.status() ?? 200, text: initialSignals.bodyText || "" });
      if (initialStatus !== "accessible") {
        videos.push({ ...target, url: finalVideoUrl.href, accessStatus: initialStatus, title: "", transcriptStatus: "blocked" });
        continue;
      }
      const signals = initialSignals;
      if (target.platform === "web" && !signals.videoState && !(signals.tracks || []).length) {
        errors.push({ url: finalVideoUrl.href, error: "The public page did not expose an accessible HTML5 video element or caption track." });
        continue;
      }
      const youtube = target.platform === "youtube" ? parseYoutubePlayerResponse(signals.playerResponse) : null;
      const pageTitle = String(signals.title || "").trim().slice(0, 300);
      const playerTitle = String(youtube?.title || "").trim().slice(0, 300);
      const candidateTitle = String(playerTitle || pageTitle).trim().slice(0, 300);
      const extractedTitle = isGenericYoutubePageTitle(candidateTitle, target.id) ? "" : candidateTitle;
      const oembed = target.platform === "youtube" && !extractedTitle
        ? await fetchYoutubeOembedMetadata({ context, videoUrl: finalVideoUrl.href, validateUrl, assertPublicResolution, blockWebSockets })
        : null;
      const resolvedTitle = extractedTitle || oembed?.title || "";
      const metadataSource = extractedTitle ? (playerTitle ? "player" : "watch_page") : oembed?.title ? "oembed" : "placeholder";
      const video = {
        ...target,
        url: finalVideoUrl.href,
        title: resolvedTitle || (target.platform === "youtube" ? "YouTube video " + target.id : target.platform === "twitch" ? "Twitch video " + target.id : target.platform.toUpperCase() + " video " + target.id),
        metadataStatus: resolvedTitle ? "available" : "player_metadata_unavailable",
        metadataSource,
        accessStatus: resolvedTitle ? initialStatus : "metadata_incomplete",
        channel: youtube?.channel || oembed?.authorName || target.channel || String(signals.siteName || "").slice(0, 160),
        description: youtube?.description || String(signals.description || "").slice(0, 1200),
        durationSeconds: youtube?.durationSeconds || (Number.isFinite(Number(signals.videoState?.duration)) ? Number(signals.videoState.duration) : 0),
        viewCount: youtube?.viewCount || 0,
        category: youtube?.category || "",
        publishedAt: youtube?.publishedAt || "",
        isLive: Boolean(youtube?.isLive || Number(signals.videoState?.duration) === Infinity),
        thumbnail: signals.image || oembed?.thumbnailUrl || "",
        captionLanguages: (youtube?.captionTracks || []).map(track => ({ languageCode: track.languageCode, name: track.name }))
      };
      let captionResult = { status: "not_available", transcript: null };
      const selectedCaptionTrack = selectPreferredCaptionTrack(youtube?.captionTracks || []) || (
        signals.tracks?.[0]?.src ? { baseUrl: signals.tracks[0].src, languageCode: signals.tracks[0].language || "" } : null
      );
      if (selectedCaptionTrack?.baseUrl) captionResult = await fetchTranscript(context, selectedCaptionTrack.baseUrl, validateUrl, assertPublicResolution, blockWebSockets);
      video.transcriptStatus = captionResult.status;
      video.accessStatus = initialStatus;
      videos.push(video);
      if (captionResult.transcript) transcripts.push({
        videoUrl: finalVideoUrl.href,
        language: selectedCaptionTrack?.languageCode || "unknown",
        sha256: createHash("sha256").update(captionResult.transcript.text, "utf8").digest("hex"),
        text: captionResult.transcript.text,
        segments: captionResult.transcript.segments.slice(0, 100)
      });
      const capturedSoFar = frameSets.reduce((sum, item) => sum + item.frames.length, 0);
      const frameBudget = Math.min(3, 6 - capturedSoFar);
      let frames = await captureFrames(page, video.durationSeconds, video.isLive, frameBudget);
      let frameSource = frames.length ? "watch_page" : "";
      if (!frames.length && target.platform === "hls" && frameBudget > 0) {
        const hlsCapture = await captureDirectHlsFrames({
          context, manifestUrl: finalVideoUrl.href, durationSeconds: video.durationSeconds, maxFrames: frameBudget,
          validateUrl, assertPublicResolution, blockWebSockets
        });
        frames = hlsCapture.frames;
        video.durationSeconds = video.durationSeconds || hlsCapture.durationSeconds;
        video.frameFallbackStatus = hlsCapture.reason;
        if (frames.length) frameSource = "direct_hls_manifest";
        else errors.push({ url: finalVideoUrl.href, error: "Direct HLS frame fallback: " + hlsCapture.reason });
      }
      if (!frames.length && target.platform === "dash" && frameBudget > 0) {
        const dashCapture = await captureDirectDashFrames({
          context, manifestUrl: finalVideoUrl.href, durationSeconds: video.durationSeconds, maxFrames: frameBudget,
          validateUrl, assertPublicResolution, blockWebSockets
        });
        frames = dashCapture.frames;
        video.durationSeconds = video.durationSeconds || dashCapture.durationSeconds;
        video.frameFallbackStatus = dashCapture.reason;
        if (frames.length) frameSource = "direct_dash_manifest";
        else errors.push({ url: finalVideoUrl.href, error: "Direct DASH frame fallback: " + dashCapture.reason });
      }
      if (!frames.length && target.platform === "html5" && frameBudget > 0) {
        const directCapture = await captureDirectHtml5Frames({
          context, mediaUrl: finalVideoUrl.href, maxFrames: frameBudget,
          validateUrl, assertPublicResolution, blockWebSockets
        });
        frames = directCapture.frames;
        video.durationSeconds = video.durationSeconds || directCapture.durationSeconds;
        video.frameFallbackStatus = directCapture.reason;
        if (frames.length) frameSource = "direct_html5_video";
        else errors.push({ url: finalVideoUrl.href, error: "Direct HTML5 frame fallback: " + directCapture.reason });
      }
      if (!frames.length && target.platform === "vimeo" && frameBudget > 0) {
        const vimeoCapture = await captureVimeoProgressiveFrames({
          context, videoId: target.id, durationSeconds: video.durationSeconds, maxFrames: frameBudget,
          validateUrl, assertPublicResolution, blockWebSockets
        });
        frames = vimeoCapture.frames;
        video.frameFallbackStatus = vimeoCapture.reason || "unknown";
        video.publicProgressiveSourceCount = vimeoCapture.config?.progressive?.length || 0;
        if (!frames.length) errors.push({
          url: finalVideoUrl.href,
          error: "Vimeo public frame fallback: " + String(vimeoCapture.reason || "unavailable")
        });
        if (vimeoCapture.config) {
          if (vimeoCapture.config.title) { video.title = vimeoCapture.config.title; video.metadataStatus = "available"; video.metadataSource = "player_config"; }
          video.durationSeconds = video.durationSeconds || vimeoCapture.config.durationSeconds || 0;
          video.thumbnail = video.thumbnail || vimeoCapture.config.thumbnail || "";
          if (!captionResult.transcript && vimeoCapture.config.textTracks.length) {
            const track = vimeoCapture.config.textTracks.find(item => /^en(?:-|$)/i.test(item.language)) || vimeoCapture.config.textTracks[0];
            captionResult = await fetchTranscript(context, track.url, validateUrl, assertPublicResolution, blockWebSockets);
            video.transcriptStatus = captionResult.status;
            if (captionResult.transcript) transcripts.push({
              videoUrl: finalVideoUrl.href,
              language: track.language || "unknown",
              sha256: createHash("sha256").update(captionResult.transcript.text, "utf8").digest("hex"),
              text: captionResult.transcript.text,
              segments: captionResult.transcript.segments.slice(0, 100)
            });
          }
        }
        if (frames.length) frameSource = "vimeo_public_progressive";
      }
      if (!frames.length && target.platform === "youtube" && frameBudget > 0) {
        const youtubeEmbedDiagnostics = [];
        frames = await captureYoutubeEmbedFrames({
          context, videoId: target.id, durationSeconds: video.durationSeconds, maxFrames: frameBudget,
          validateUrl, assertPublicResolution, blockWebSockets, diagnostics: youtubeEmbedDiagnostics
        });
        video.youtubeEmbedDiagnostics = youtubeEmbedDiagnostics;
        video.frameFallbackStatus = frames.length ? "captured_from_official_embed" : "official_embed_unavailable";
        if (frames.length) frameSource = "public_embed_fallback";
        else errors.push({ url: finalVideoUrl.href, error: "Official YouTube embeds did not expose a playable moving frame." });
      }
      if (!frames.length && target.platform === "youtube") {
        const thumbnail = await captureYoutubeThumbnail({
          context, thumbnailUrl: oembed?.thumbnailUrl || "", videoId: target.id,
          validateUrl, assertPublicResolution, blockWebSockets
        });
        if (thumbnail) { frames = [thumbnail]; frameSource = "oembed_thumbnail"; }
      }
      if (frames.length) frameSets.push({ videoUrl: finalVideoUrl.href, frames, source: frameSource });
      video.frameSource = frameSource || "unavailable";
      video.frameTimestamps = frames.filter(frame => Number.isFinite(frame.timeSeconds)).map(frame => frame.timeSeconds);
    } catch (error) {
      errors.push({ url: safeUrl.href, error: String(error?.message || error).slice(0, 240) });
    } finally {
      await page.close().catch(() => {});
    }
  }

  const prompt = buildGameplayAnalysisPrompt({ query: cleanQuery || "Analyze this selected racing-game reference", videos, transcripts });
  const frames = frameSets.flatMap(item => item.frames.map(frame => ({ ...frame, videoUrl: item.videoUrl, videoTitle: videos.find(video => video.url === item.videoUrl)?.title || "" }))).slice(0, 6);
  const analysis = videos.length && (transcripts.length || frames.length)
    ? await requestFreeVisionAnalysis({ prompt, frames, env, fetchImpl })
    : { status: "insufficient_media", analysis: null, message: "No accessible transcript or playable video frames were found." };
  const evidenceManifest = {
    version: 1,
    hashAlgorithm: "sha256",
    items: [
      ...videos.map((video, index) => ({
        id: "video-metadata-" + (index + 1),
        type: "video_metadata",
        sourceUrl: video.url,
        sha256: createHash("sha256").update(JSON.stringify(video), "utf8").digest("hex")
      })),
      ...transcripts.map((transcript, index) => ({
        id: "transcript-" + (index + 1),
        type: "transcript",
        sourceUrl: transcript.videoUrl,
        language: transcript.language,
        sha256: transcript.sha256,
        segmentCount: transcript.segments.length
      })),
      ...frameSets.flatMap((set, videoIndex) => set.frames.map((frame, frameIndex) => ({
        id: "frame-" + (videoIndex + 1) + "-" + (frameIndex + 1),
        type: frame.evidenceType === "thumbnail" ? "video_thumbnail" : "video_frame",
        source: set.source,
        sourceUrl: set.videoUrl,
        ...(Number.isFinite(frame.timeSeconds) ? { timestampSeconds: frame.timeSeconds } : {}),
        sha256: frame.sha256
      })))
    ]
  };
  return {
    product: "ASTRION E.V.O. Video Gameplay Research",
    completedAt: new Date().toISOString(),
    query: cleanQuery,
    discovery: { pagesVisited: discovery.limits?.pagesVisited || 0, candidateVideos: candidateUrls.length, selectedVideos: videos.length },
    videos,
    transcripts,
    frameEvidence: frameSets.map(item => ({ videoUrl: item.videoUrl, source: item.source, evidenceType: item.source === "oembed_thumbnail" ? "thumbnail" : "video_frames", timestampsSeconds: item.frames.filter(frame => Number.isFinite(frame.timeSeconds)).map(frame => frame.timeSeconds), frameCount: item.frames.filter(frame => frame.evidenceType !== "thumbnail").length, evidenceCount: item.frames.length, frames: item.frames.map(frame => ({ timeSeconds: frame.timeSeconds, evidenceType: frame.evidenceType || "video_frame", sha256: frame.sha256 })) })),
    evidenceManifest,
    analysis,
    tasks: analysis.analysis?.tasks || [],
    errors,
    warning: "Public video metadata, captions and selected frames are research evidence only. E.V.O. recognizes public YouTube, Twitch, Vimeo, Dailymotion, TikTok, Instagram, Facebook, X, Rumble, Streamable, Bilibili, Kick, Internet Archive, Reddit, PeerTube-style pages, direct HTML5 media, public HLS/DASH manifests, and any public HTTPS page that exposes an accessible HTML5 video element or caption track. Native HTML5 video and embedded player frames are sampled only when the public page exposes a playable video element. If watch-page player metadata is unavailable, E.V.O. may use YouTube oEmbed metadata and the official privacy-enhanced embed as a bounded frame fallback. If frames remain unavailable, an official thumbnail may be analyzed as a separately labeled thumbnail, never as a sampled video frame. Blocked players are not bypassed. No login, CAPTCHA bypass, downloads, chat interaction, stream recording, copying of protected assets, or automatic code changes occur. Vision analysis uses only an explicitly confirmed free OpenRouter model; no paid fallback is attempted."
  };
}
