import { createHash } from "node:crypto";
import { runResearchSession } from "./research-session.mjs";
import { classifyResearchAccess } from "./research-crawler.mjs";
import {
  buildGameplayAnalysisPrompt, buildVideoResearchQuery, parseVideoTarget, parseYoutubePlayerResponse,
  selectPreferredCaptionTrack,
  parseYoutubeTranscriptXml, parseWebVttTranscript, sampleVideoFrameTimes,
  requestFreeVisionAnalysis
} from "./video-research.mjs";

async function readPageSignals(page) {
  const mainSignals = await page.evaluate(async () => {
    const meta = key => document.querySelector('meta[property="' + key + '"],meta[name="' + key + '"]')?.content || "";
    let playerResponse = window.ytInitialPlayerResponse || null;
    if (!playerResponse) {
      const player = document.querySelector("#movie_player") || document.querySelector("ytd-player");
      try { playerResponse = player?.getPlayerResponse?.() || null; } catch {}
    }
    if (!playerResponse) {
      try { playerResponse = window.ytplayer?.config?.args?.player_response || null; } catch {}
    }
    if (typeof playerResponse === "string") {
      try { playerResponse = JSON.parse(playerResponse); } catch { playerResponse = null; }
    }
    let oembed = null;
    if (location.hostname === "www.youtube.com" || location.hostname === "youtube.com" || location.hostname === "youtu.be") {
      try {
        const current = new URL(location.href);
        const videoId = current.searchParams.get("v") || current.pathname.match(/\/(?:shorts|embed)\/([A-Za-z0-9_-]{11})/)?.[1];
        if (videoId) {
          const endpoint = "https://www.youtube.com/oembed?format=json&url=" + encodeURIComponent("https://www.youtube.com/watch?v=" + videoId);
          const response = await fetch(endpoint, { credentials: "omit" });
          if (response.ok) oembed = await response.json();
        }
      } catch {}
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
      oembed,
      tracks,
      bodyText: (document.body?.innerText || "").replace(/\s+/g, " ").slice(0, 1600),
      videoState: video ? { duration: Number(video.duration), currentTime: Number(video.currentTime), readyState: video.readyState, paused: video.paused } : null
    };
  });
  const childSignals = [];
  for (const frame of (page.frames?.() || []).slice(1, 12)) {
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
  const normalize = value => String(value || "").toLowerCase().replace(/\.$/, "");
  const initial = normalize(initialHost);
  const final = normalize(finalHost);
  const isYoutubeHost = host => host === "youtube.com" || host.endsWith(".youtube.com") || host === "youtube-nocookie.com" || host.endsWith(".youtube-nocookie.com");
  const isTwitchHost = host => host === "twitch.tv" || host.endsWith(".twitch.tv") || host === "jtvnw.net" || host.endsWith(".jtvnw.net") || host === "ttvnw.net" || host.endsWith(".ttvnw.net");
  if (isYoutubeHost(initial)) return isYoutubeHost(final);
  if (isTwitchHost(initial)) return isTwitchHost(final);
  return false;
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

async function captureFrames(page, durationSeconds, isLive = false, maxFrames = 24) {
  if (maxFrames <= 0) return [];
  let locator = null;
  const deadline = Date.now() + 10000;
  while (!locator && Date.now() < deadline) {
    for (const frame of (page.frames?.() || [page.mainFrame()]).slice(0, 12)) {
      const candidate = frame.locator("video").first();
      if (await candidate.count().catch(() => 0) > 0) {
        locator = candidate;
        break;
      }
    }
    if (!locator) await page.waitForTimeout?.(400);
  }
  if (!locator) return [];
  const readState = () => locator.evaluate(video => ({
    duration: Number(video.duration),
    currentTime: Number(video.currentTime),
    readyState: Number(video.readyState),
    seekableCount: Number(video.seekable.length),
    paused: Boolean(video.paused)
  })).catch(() => null);
  let state = await readState();
  if (!state) return [];
  if (state.readyState < 2) {
    await locator.evaluate(async video => {
      video.muted = true;
      video.playsInline = true;
      video.setAttribute("playsinline", "");
      const decoded = new Promise(resolve => {
        if (video.readyState >= 2) return resolve();
        const finish = () => { clearTimeout(timer); resolve(); };
        const timer = setTimeout(finish, 8000);
        video.addEventListener("loadeddata", finish, { once: true });
        video.addEventListener("canplay", finish, { once: true });
      });
      await Promise.race([
        video.play().catch(() => {}),
        new Promise(resolve => setTimeout(resolve, 2500))
      ]);
      await decoded;
      video.pause();
    }).catch(() => {});
    state = await readState();
  }
  if (!state || state.readyState < 2) return [];
  const times = isLive || state.seekableCount < 1
    ? [state.currentTime]
    : sampleVideoFrameTimes(durationSeconds || state.duration, maxFrames);
  const frames = [];
  for (const time of times) {
    try {
      const actualTime = await locator.evaluate(async (video, target) => {
        video.muted = true;
        video.pause();
        if (Number.isFinite(target) && Number.isFinite(video.duration) && video.seekable.length > 0) {
          const desired = Math.min(Math.max(target, 0), Math.max(0, video.duration - 0.25));
          if (Math.abs(Number(video.currentTime) - desired) > 0.35) {
            await new Promise(resolve => {
              let finished = false;
              const finish = () => {
                if (finished) return;
                finished = true;
                clearTimeout(timer);
                resolve();
              };
              const timer = setTimeout(finish, 5000);
              video.addEventListener("seeked", finish, { once: true });
              video.currentTime = desired;
            });
          }
          if (typeof video.requestVideoFrameCallback === "function") {
            await Promise.race([
              new Promise(resolve => video.requestVideoFrameCallback(() => resolve())),
              new Promise(resolve => setTimeout(resolve, 1500))
            ]);
          }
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


async function readPlayerCaptureDiagnostics(page, networkFailures = []) {
  const frames = [];
  for (const frame of (page.frames?.() || []).slice(0, 16)) {
    const url = String(typeof frame.url === "function" ? frame.url() : "");
    if (typeof frame.evaluate !== "function") {
      let host = "";
      let pathname = "";
      try { const parsed = new URL(url); host = parsed.hostname; pathname = parsed.pathname.slice(0, 100); } catch {}
      frames.push({ host, pathname, inspectionUnavailable: true });
      continue;
    }
    const state = await frame.evaluate(() => {
      const videos = [...document.querySelectorAll("video")].slice(0, 4).map(video => {
        let sourceHost = "";
        try { sourceHost = video.currentSrc ? new URL(video.currentSrc).hostname : ""; } catch {}
        const error = video.error;
        return {
          duration: Number.isFinite(video.duration) ? Number(video.duration) : null,
          currentTime: Number(video.currentTime) || 0,
          readyState: Number(video.readyState),
          networkState: Number(video.networkState),
          paused: Boolean(video.paused),
          seekableCount: Number(video.seekable?.length || 0),
          sourceHost,
          mediaErrorCode: error ? Number(error.code) : 0,
          mediaErrorMessage: String(error?.message || "").slice(0, 120)
        };
      });
      return {
        title: String(document.title || "").slice(0, 140),
        documentReferrer: String(document.referrer || "").slice(0, 180),
        videoCount: document.querySelectorAll("video").length,
        videos,
        playerError: String(document.querySelector(".ytp-error, .html5-video-player .ytp-error, .player-error")?.textContent || "").replace(/\\s+/g, " ").trim().slice(0, 180),
        bodyHint: String(document.body?.innerText || "").replace(/\\s+/g, " ").trim().slice(0, 260)
      };
    }).catch(error => ({ inspectionError: String(error?.message || error).slice(0, 120) }));
    let host = "";
    let pathname = "";
    try { const parsed = new URL(url); host = parsed.hostname; pathname = parsed.pathname.slice(0, 100); } catch {}
    frames.push({ host, pathname, ...state });
  }
  return {
    pageUrl: (() => { try { const parsed = new URL(page.url()); return parsed.hostname + parsed.pathname; } catch { return ""; } })(),
    frameCount: page.frames?.().length || 1,
    frames,
    networkFailures: networkFailures.slice(0, 16)
  };
}


function mergeFrameBatchAnalyses(results) {
  const analyses = results.map(item => item.analysis).filter(Boolean);
  const collect = (key, cap) => {
    const seen = new Set();
    const values = [];
    for (const analysis of analyses) for (const item of analysis[key] || []) {
      const fingerprint = JSON.stringify(item);
      if (!seen.has(fingerprint)) { seen.add(fingerprint); values.push(item); }
      if (values.length >= cap) return values;
    }
    return values;
  };
  return {
    summary: analyses.map(item => item.summary).filter(Boolean).join(" ").slice(0, 800),
    visualObservations: collect("visualObservations", 8),
    gameplayObservations: collect("gameplayObservations", 8),
    hypotheses: collect("hypotheses", 6),
    originalDesignLessons: collect("originalDesignLessons", 8),
    experimentProposals: collect("experimentProposals", 4),
    tasks: collect("tasks", 5)
  };
}

export async function analyzeFrameBatches(prompt, frames, env, fetchImpl) {
  if (!frames.length) return requestFreeVisionAnalysis({ prompt, frames: [], env, fetchImpl });
  const batches = [];
  for (let offset = 0; offset < frames.length; offset += 6) {
    const batchNumber = Math.floor(offset / 6) + 1;
    const batch = frames.slice(offset, offset + 6);
    const result = await requestFreeVisionAnalysis({
      prompt: prompt + "\\nAnalyze frame batch " + batchNumber + " of " + Math.ceil(frames.length / 6) +
        ". Focus only on supplied frames; preserve timestamps and source fingerprints exactly.",
      frames: batch, env, fetchImpl
    });
    if (result.status !== "analyzed") {
      if (!batches.length) return { ...result, batchesCompleted: 0, batchesAttempted: batchNumber };
      return {
        status: "partially_analyzed",
        analysis: mergeFrameBatchAnalyses(batches),
        batchesCompleted: batches.length,
        batchesAttempted: batchNumber,
        message: "Some frame batches were analysed; later batches stopped: " + result.status + ". " + (result.message || "")
      };
    }
    batches.push(result);
  }
  return {
    status: "analyzed",
    analysis: mergeFrameBatchAnalyses(batches),
    batchesCompleted: batches.length,
    batchesAttempted: batches.length,
    mode: "full_video_frame_batches"
  };
}

export async function runVideoResearchSession({
  context, query = "", targetUrl = "", maxVideos = 2, maxFramesPerVideo = 24,
  validateUrl, assertPublicResolution, blockWebSockets, env = process.env, fetchImpl = fetch, discover = runResearchSession
} = {}) {
  if (!context || typeof context.newPage !== "function") throw new Error("A live E.V.O. browser context is required.");
  const cleanQuery = String(query || "").trim().slice(0, 180);
  const cleanTarget = String(targetUrl || "").trim().slice(0, 2048);
  if (!cleanQuery && !cleanTarget) throw new Error("Enter a racing-game topic or a public YouTube/Twitch URL.");
  if (cleanTarget && !parseVideoTarget(cleanTarget)) throw new Error("The direct URL must be a supported public YouTube or Twitch video, clip or channel.");
  const limit = Math.max(1, Math.min(2, Math.trunc(Number(maxVideos) || 2)));
  const requestedFrameLimit = Math.max(1, Math.min(30, Math.trunc(Number(maxFramesPerVideo) || 24)));
  const frameLimit = env.ASTRION_EVO_TEST_MODE === "true" ? Math.min(3, requestedFrameLimit) : requestedFrameLimit;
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
  const addCandidate = value => {
    const parsed = parseVideoTarget(value || "");
    if (parsed && !candidateUrls.includes(parsed.canonicalUrl)) candidateUrls.push(parsed.canonicalUrl);
  };
  if (cleanTarget) addCandidate(cleanTarget);
  for (const record of discovery.pages || []) {
    addCandidate(record.url);
    for (const link of record.discoveredLinks || []) addCandidate(link.url || link.href);
  }

  const videos = [];
  const transcripts = [];
  const frameSets = [];
  const errors = [];
  const orderedCandidates = cleanTarget ? candidateUrls : candidateUrls.sort((left, right) => Number(parseVideoTarget(left)?.kind === "channel") - Number(parseVideoTarget(right)?.kind === "channel"));
  for (const [videoIndex, videoUrl] of orderedCandidates.slice(0, limit).entries()) {
    const target = parseVideoTarget(videoUrl);
    const safeUrl = validateUrl(videoUrl);
    await assertPublicResolution(safeUrl.hostname);
    const page = await context.newPage();
    if (typeof blockWebSockets === "function") blockWebSockets(page);
    const videoNetworkFailures = [];
    if (typeof page.on === "function") page.on("requestfailed", request => {
      try {
        const parsed = new URL(request.url());
        if (/youtube|googlevideo|ytimg/i.test(parsed.hostname) && videoNetworkFailures.length < 16) {
          videoNetworkFailures.push({ host: parsed.hostname, path: parsed.pathname.slice(0, 100), error: String(request.failure()?.errorText || "request failed").slice(0, 100) });
        }
      } catch {}
    });
    try {
      const response = await page.goto(safeUrl.href, { waitUntil: "domcontentloaded", timeout: 20000 });
      const finalVideoUrl = validateUrl(page.url());
      if (!finalVideoUrl || !parseVideoTarget(finalVideoUrl.href)) throw new Error("Video page redirected outside the supported public YouTube/Twitch URL set.");
      await assertPublicResolution(finalVideoUrl.hostname);
      if (typeof page.waitForFunction === "function") {
        await page.waitForFunction(() => Boolean(document.querySelector("video")?.readyState >= 2 || window.ytInitialPlayerResponse?.videoDetails?.lengthSeconds), null, { timeout: 8000 }).catch(() => {});
      }
      await page.waitForTimeout?.(1200);
      const initialSignals = await readPageSignals(page);
      const initialStatus = classifyResearchAccess({ status: response?.status() ?? 200, text: initialSignals.bodyText || "" });
      if (initialStatus !== "accessible") {
        videos.push({ ...target, url: finalVideoUrl.href, accessStatus: initialStatus, title: "", transcriptStatus: "blocked" });
        continue;
      }
      const signals = initialSignals;
      const youtube = target.platform === "youtube" ? parseYoutubePlayerResponse(signals.playerResponse) : null;
      const pageTitle = String(signals.title || "").trim().slice(0, 300);
      const extractedTitle = youtube?.title || signals.oembed?.title || (target.platform === "youtube" && /^youtube$/i.test(pageTitle) ? "" : pageTitle);
      if (target.platform === "youtube" && !extractedTitle) {
        videos.push({
          ...target,
          url: finalVideoUrl.href,
          accessStatus: "metadata_incomplete",
          metadataStatus: "player_metadata_unavailable",
          title: "",
          transcriptStatus: "not_available"
        });
        continue;
      }
      const video = {
        ...target,
        url: finalVideoUrl.href,
        title: extractedTitle,
        channel: youtube?.channel || signals.oembed?.author_name || target.channel || String(signals.siteName || "").slice(0, 160),
        description: youtube?.description || String(signals.description || "").slice(0, 1200),
        durationSeconds: youtube?.durationSeconds || (Number.isFinite(Number(signals.videoState?.duration)) ? Number(signals.videoState.duration) : 0),
        viewCount: youtube?.viewCount || 0,
        category: youtube?.category || "",
        publishedAt: youtube?.publishedAt || "",
        isLive: Boolean(youtube?.isLive || Number(signals.videoState?.duration) === Infinity),
        thumbnail: signals.image || signals.oembed?.thumbnail_url || "",
        captionLanguages: (youtube?.captionTracks || []).map(track => ({ languageCode: track.languageCode, name: track.name })),
        playerDiagnostics: { videoState: signals.videoState, iframeCount: page.frames?.().length || 1, frameUrls: (page.frames?.() || []).slice(0, 12).map(frame => String(typeof frame.url === "function" ? frame.url() : "").slice(0, 240)) }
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
      const remainingVideos = Math.max(1, Math.min(limit, orderedCandidates.length) - videoIndex);
      const remainingFrameBudget = Math.max(0, 24 - capturedSoFar);
      const frameBudget = Math.min(frameLimit, Math.floor(remainingFrameBudget / remainingVideos));
      let frames = await captureFrames(page, video.durationSeconds, video.isLive, frameBudget);
      if (!frames.length && target.platform === "youtube" && target.kind === "video") {
        // Retry the public embed player with the required, truthful watch-page referrer.
        const embedUrl = "https://www.youtube.com/embed/" + encodeURIComponent(target.id) + "?autoplay=1&mute=1&controls=0&rel=0";
        try {
          await page.goto(embedUrl, { waitUntil: "domcontentloaded", timeout: 20000, referer: finalVideoUrl.href });
          await page.waitForTimeout?.(1800);
          const embedFinalUrl = validateUrl(page.url());
          const embedDiagnostics = await readPlayerCaptureDiagnostics(page, videoNetworkFailures);
          const embedHint = embedDiagnostics.frames.map(frame => String(frame.playerError || "") + " " + String(frame.bodyHint || "")).join(" ");
          const embedRejected = /error code:\\s*(?:152|153)|video (?:is )?unavailable|sign in to confirm/i.test(embedHint);
          if (embedFinalUrl.hostname === "www.youtube.com" && embedFinalUrl.pathname.startsWith("/embed/") && !embedRejected) {
            frames = await captureFrames(page, video.durationSeconds, video.isLive, frameBudget);
          }
        } catch {
          // Continue with YouTube's standard privacy-enhanced embed below.
        }
      }
      if (!frames.length && target.platform === "youtube" && target.kind === "video") {
        // The official privacy-enhanced player is a standard YouTube embed domain.
        // It does not bypass any video-owner or account access restrictions.
        try {
          const privacyEmbed = new URL("https://www.youtube-nocookie.com/embed/" + encodeURIComponent(target.id));
          privacyEmbed.searchParams.set("autoplay", "1");
          privacyEmbed.searchParams.set("mute", "1");
          privacyEmbed.searchParams.set("controls", "0");
          privacyEmbed.searchParams.set("rel", "0");
          privacyEmbed.searchParams.set("origin", "https://www.youtube-nocookie.com");
          privacyEmbed.searchParams.set("widget_referrer", finalVideoUrl.href);
          await page.goto(privacyEmbed.href, { waitUntil: "domcontentloaded", timeout: 20000, referer: finalVideoUrl.href });
          await page.waitForTimeout?.(1800);
          const privacyFinalUrl = validateUrl(page.url());
          const privacyDiagnostics = await readPlayerCaptureDiagnostics(page, videoNetworkFailures);
          const privacyHint = privacyDiagnostics.frames.map(frame => String(frame.playerError || "") + " " + String(frame.bodyHint || "")).join(" ");
          const privacyRejected = /error code:\\s*(?:152|153)|video (?:is )?unavailable|sign in to confirm/i.test(privacyHint);
          if (privacyFinalUrl.hostname === "www.youtube-nocookie.com" && privacyFinalUrl.pathname.startsWith("/embed/") && !privacyRejected) {
            frames = await captureFrames(page, video.durationSeconds, video.isLive, frameBudget);
          }
        } catch {
          // Continue to the ordinary mobile watch page.
        }
      }
      if (!frames.length && target.platform === "youtube" && target.kind === "video") {
        // If both public embed modes fail, try YouTube's ordinary mobile watch page.
        // This is normal public playback, not an alternate extractor or restriction bypass.
        try {
          const mobileWatchUrl = "https://m.youtube.com/watch?v=" + encodeURIComponent(target.id);
          await page.goto(mobileWatchUrl, { waitUntil: "domcontentloaded", timeout: 20000, referer: finalVideoUrl.href });
          await page.waitForTimeout?.(1800);
          const mobileFinalUrl = validateUrl(page.url());
          if (["m.youtube.com", "www.youtube.com"].includes(mobileFinalUrl.hostname) && mobileFinalUrl.pathname === "/watch") {
            const mobileDiagnostics = await readPlayerCaptureDiagnostics(page, videoNetworkFailures);
            const mobileHint = mobileDiagnostics.frames.map(frame => String(frame.playerError || "") + " " + String(frame.bodyHint || "")).join(" ");
            const mobileBlocked = /sign in to confirm|unusual traffic|verify you(?:'| a)re (?:human|not a bot)|captcha|bot detection/i.test(mobileHint);
            if (!mobileBlocked) frames = await captureFrames(page, video.durationSeconds, video.isLive, frameBudget);
          }
        } catch {
          // Keep the original metadata and explicit unavailable-media diagnostics.
        }
      }
      video.captureDiagnostics = await readPlayerCaptureDiagnostics(page, videoNetworkFailures);
      video.captureDiagnostics.captureFrameCount = frames.length;
      if (frames.length) frameSets.push({ videoUrl: finalVideoUrl.href, frames });
      video.frameTimestamps = frames.map(frame => frame.timeSeconds);
    } catch (error) {
      errors.push({ url: safeUrl.href, error: String(error?.message || error).slice(0, 240) });
    } finally {
      await page.close().catch(() => {});
    }
  }

  const prompt = buildGameplayAnalysisPrompt({ query: cleanQuery || "Analyze this selected racing-game reference", videos, transcripts });
  const frames = frameSets.flatMap(item => item.frames.map(frame => ({ ...frame, videoUrl: item.videoUrl, videoTitle: videos.find(video => video.url === item.videoUrl)?.title || "" }))).slice(0, 24);
  const verificationRequired = videos.some(video => video.platform === "youtube" && video.accessStatus === "challenge");
  const analysis = videos.length && (transcripts.length || frames.length)
    ? await analyzeFrameBatches(prompt, frames, env, fetchImpl)
    : {
      status: "insufficient_media",
      analysis: null,
      message: verificationRequired
        ? "YouTube presented an access or verification challenge. Complete any required verification in the authorized browser session and retry; E.V.O. will not bypass it."
        : "No accessible transcript or playable video frames were found."
    };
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
        type: "video_frame",
        sourceUrl: set.videoUrl,
        timestampSeconds: frame.timeSeconds,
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
    frameSampling: { strategy: "uniform full-duration sampling", perVideoLimit: frameLimit, sessionLimit: 24, visionBatchSize: 6 },
    frameEvidence: frameSets.map(item => ({ videoUrl: item.videoUrl, timestampsSeconds: item.frames.map(frame => frame.timeSeconds), frameCount: item.frames.length, frames: item.frames.map(frame => ({ timeSeconds: frame.timeSeconds, sha256: frame.sha256 })) })),
    evidenceManifest,
    analysis,
    tasks: analysis.analysis?.tasks || [],
    errors,
    warning: "Public video metadata, captions and selected frames are research evidence only. No login, CAPTCHA bypass, downloads, chat interaction, stream recording, copying of protected assets, or automatic code changes occur. Vision analysis uses only an explicitly confirmed free OpenRouter model; no paid fallback is attempted."
  };
}
