import { createHash } from "node:crypto";
import { runResearchSession } from "./research-session.mjs";
import { classifyResearchAccess } from "./research-crawler.mjs";
import {
  buildGameplayAnalysisPrompt, buildVideoResearchQuery, parseVideoTarget, parseYoutubePlayerResponse,
  selectPreferredCaptionTrack, parseYoutubeCaptionTrackList,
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
      playerErrorText: (document.querySelector(".ytp-error, .ytp-error-content-wrap, .ytp-error-content")?.innerText || "").replace(/\s+/g, " ").slice(0, 500),
      videoState: video ? {
      duration: Number(video.duration), currentTime: Number(video.currentTime), readyState: video.readyState,
      paused: video.paused, networkState: video.networkState, videoWidth: video.videoWidth,
      videoHeight: video.videoHeight, seekableCount: Number(video.seekable.length),
      bufferedCount: Number(video.buffered.length), errorCode: video.error?.code || 0,
      currentSrcHost: (() => { try { return new URL(video.currentSrc).hostname; } catch { return ""; } })()
    } : null
    };
  });
  const childSignals = [];
  for (const frame of (page.frames?.() || []).slice(1, 7)) {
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

async function waitForYouTubePlayerSignals(page, { attempts = 16, intervalMs = 750 } = {}) {
  let latest = null;
  for (let attempt = 0; attempt < attempts; attempt++) {
    latest = await readPageSignals(page);
    const hasPlayerMetadata = Boolean(latest.playerResponse?.videoDetails?.title || latest.playerResponse?.microformat?.playerMicroformatRenderer?.title?.simpleText);
    const hasDecodedFrame = Number(latest.videoState?.readyState) >= 2;
    if (hasPlayerMetadata && hasDecodedFrame) return latest;
    if (attempt < attempts - 1) await page.waitForTimeout?.(intervalMs);
  }
  return latest || readPageSignals(page);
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

async function fetchYoutubeTranscriptViaTimedText(context, videoId, validateUrl, assertPublicResolution, blockWebSockets) {
  const listUrl = new URL("https://www.youtube.com/api/timedtext");
  listUrl.searchParams.set("v", videoId);
  listUrl.searchParams.set("type", "list");
  let parsed;
  try {
    parsed = validateUrl(listUrl.href);
    await assertPublicResolution(parsed.hostname);
  } catch {
    return { status: "blocked_or_unsafe_caption_url", transcript: null, language: "" };
  }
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
    const response = await page.goto(parsed.href, { waitUntil: "domcontentloaded", timeout: 12000 });
    if (!response || !response.ok()) return { status: "unavailable", transcript: null, language: "" };
    const finalUrl = validateUrl(page.url());
    if (!finalUrl || finalUrl.protocol !== "https:" || !isAllowedCaptionRedirect(parsed.hostname, finalUrl.hostname)) {
      return { status: "blocked_or_unsafe_caption_redirect", transcript: null, language: "" };
    }
    await assertPublicResolution(finalUrl.hostname);
    const source = await response.text();
    if (Buffer.byteLength(source, "utf8") > 200_000) return { status: "caption_track_list_too_large", transcript: null, language: "" };
    const tracks = parseYoutubeCaptionTrackList(source);
    const selected = tracks.find(track => /^en(?:-|$)/i.test(track.languageCode)) || tracks[0];
    if (!selected) return { status: "no_public_caption_tracks", transcript: null, language: "" };
    const captionUrl = new URL("https://www.youtube.com/api/timedtext");
    captionUrl.searchParams.set("v", videoId);
    captionUrl.searchParams.set("lang", selected.languageCode);
    captionUrl.searchParams.set("fmt", "srv3");
    if (selected.name) captionUrl.searchParams.set("name", selected.name);
    if (selected.kind) captionUrl.searchParams.set("kind", selected.kind);
    const result = await fetchTranscript(context, captionUrl.href, validateUrl, assertPublicResolution, blockWebSockets);
    return { ...result, language: selected.languageCode };
  } catch {
    return { status: "unavailable", transcript: null, language: "" };
  } finally {
    await page.close().catch(() => {});
  }
}

async function captureFrames(page, durationSeconds, isLive = false, maxFrames = 3) {
  if (maxFrames <= 0) return [];
  let locator = null;
  let playerFrame = null;
  for (const frame of (page.frames?.() || [page.mainFrame()]).slice(0, 7)) {
    const candidate = frame.locator("video").first();
    if (await candidate.count().catch(() => 0) > 0) {
      locator = candidate;
      playerFrame = frame;
      break;
    }
  }
  if (!locator) return [];
  let state = await locator.evaluate(video => ({
    duration: Number(video.duration),
    currentTime: Number(video.currentTime),
    readyState: Number(video.readyState),
    networkState: Number(video.networkState),
    videoWidth: Number(video.videoWidth),
    videoHeight: Number(video.videoHeight),
    currentSrcHost: (() => { try { return new URL(video.currentSrc).hostname; } catch { return ""; } })(),
    seekableCount: Number(video.seekable.length),
    paused: Boolean(video.paused)
  })).catch(() => null);
  if (!state) return [];
  if (state.readyState < 2 || state.networkState === 0 || state.videoWidth === 0 || state.videoHeight === 0) {
    // A YouTube page can expose player metadata before its media element has
    // a source. A real click on YouTube's own play control starts the public
    // player without bypassing any access control or downloading the stream.
    try {
      const playButton = playerFrame.locator("button.ytp-large-play-button").first();
      if (await playButton.count().catch(() => 0) > 0 &&
          await playButton.isVisible().catch(() => false)) {
        await playButton.click({ timeout: 2500 });
        await page.waitForTimeout?.(2500);
      }
    } catch {}
    await locator.evaluate(async video => {
      video.muted = true;
      try {
        await Promise.race([
          video.play().catch(() => {}),
          new Promise(resolve => setTimeout(resolve, 4000))
        ]);
        await new Promise(resolve => setTimeout(resolve, 500));
      } catch {}
      video.pause();
    }).catch(() => {});
    state = await locator.evaluate(video => ({
      duration: Number(video.duration),
      currentTime: Number(video.currentTime),
      readyState: Number(video.readyState),
      networkState: Number(video.networkState),
      videoWidth: Number(video.videoWidth),
      videoHeight: Number(video.videoHeight),
      currentSrcHost: (() => { try { return new URL(video.currentSrc).hostname; } catch { return ""; } })(),
      seekableCount: Number(video.seekable.length),
      paused: Boolean(video.paused)
    })).catch(() => null);
  }
  if (!state || state.readyState < 2 || state.networkState === 0 || state.videoWidth === 0 || state.videoHeight === 0) return [];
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
          await new Promise(resolve => {
            const finish = () => resolve();
            video.addEventListener("seeked", finish, { once: true });
            video.currentTime = Math.min(Math.max(target, 0), Math.max(0, video.duration - 0.25));
            setTimeout(finish, 1800);
          });
        }
        if (typeof video.requestVideoFrameCallback === "function") {
          await Promise.race([
            new Promise(resolve => video.requestVideoFrameCallback(() => resolve())),
            new Promise(resolve => setTimeout(resolve, 1200))
          ]);
        }
        return Number(video.currentTime) || 0;
      }, time);
      const bytes = await locator.screenshot({ type: "jpeg", quality: 48, timeout: 5000 });
      if (!bytes || bytes.length < 100 || bytes.length > 1_000_000) continue;
      const decoded = await locator.evaluate(video => ({
        width: Number(video.videoWidth), height: Number(video.videoHeight),
        readyState: Number(video.readyState), networkState: Number(video.networkState),
        currentSrcHost: (() => { try { return new URL(video.currentSrc).hostname; } catch { return ""; } })()
      })).catch(() => null);
      if (!decoded || decoded.readyState < 2 || decoded.networkState === 0 || decoded.width < 2 || decoded.height < 2) continue;
      frames.push({ timeSeconds: Number(actualTime.toFixed(2)), width: decoded.width, height: decoded.height, sourceHost: decoded.currentSrcHost, sha256: createHash("sha256").update(bytes).digest("hex"), dataUrl: "data:image/jpeg;base64," + bytes.toString("base64") });
    } catch {
      // A protected, unavailable or non-seekable player is not bypassed.
    }
  }
  return frames;
}

export async function runVideoResearchSession({
  context, query = "", targetUrl = "", maxVideos = 2,
  validateUrl, assertPublicResolution, blockWebSockets, env = process.env, fetchImpl = fetch, discover = runResearchSession
} = {}) {
  if (!context || typeof context.newPage !== "function") throw new Error("A live E.V.O. browser context is required.");
  const cleanQuery = String(query || "").trim().slice(0, 180);
  const cleanTarget = String(targetUrl || "").trim().slice(0, 2048);
  if (!cleanQuery && !cleanTarget) throw new Error("Enter a racing-game topic or a public YouTube/Twitch URL.");
  if (cleanTarget && !parseVideoTarget(cleanTarget)) throw new Error("The direct URL must be a supported public YouTube or Twitch video, clip or channel.");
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
  for (const videoUrl of orderedCandidates.slice(0, limit)) {
    const target = parseVideoTarget(videoUrl);
    const safeUrl = validateUrl(videoUrl);
    await assertPublicResolution(safeUrl.hostname);
    let page = await context.newPage();
    const networkFailures = [];
    const guardPage = activePage => {
      if (typeof blockWebSockets === "function") blockWebSockets(activePage);
      activePage.on?.("requestfailed", request => {
        try {
          const failedUrl = new URL(request.url());
          networkFailures.push({
            host: failedUrl.hostname,
            path: failedUrl.pathname.slice(0, 120),
            reason: String(request.failure()?.errorText || "request_failed").slice(0, 160)
          });
          if (networkFailures.length > 30) networkFailures.shift();
        } catch {}
      });
    };
    guardPage(page);
    try {
      let response = await page.goto(safeUrl.href, { waitUntil: "domcontentloaded", timeout: 20000 });
      let finalVideoUrl = validateUrl(page.url());
      // Fresh headless sessions can be redirected to YouTube's cookie-consent
      // interstitial before the player is initialized. Use YouTube's official
      // privacy-enhanced embed host instead of accepting or bypassing consent.
      if (target.platform === "youtube" &&
          (!finalVideoUrl || !parseVideoTarget(finalVideoUrl.href))) {
        const embedUrl = validateUrl(
          "https://www.youtube-nocookie.com/embed/" + encodeURIComponent(target.id) +
          "?autoplay=1&mute=1&playsinline=1&controls=1&rel=0"
        );
        await assertPublicResolution(embedUrl.hostname);
        // Reuse the already-guarded page so the same WebSocket and request
        // policies remain active across the privacy-enhanced embed navigation.
        response = await page.goto(embedUrl.href, { waitUntil: "domcontentloaded", timeout: 20000 });
        finalVideoUrl = validateUrl(page.url());
      }
      if (!finalVideoUrl || !parseVideoTarget(finalVideoUrl.href)) {
        const finalHost = finalVideoUrl?.hostname || "unavailable";
        throw new Error("Video page redirected outside supported public YouTube/Twitch hosts: " + finalHost);
      }
      await assertPublicResolution(finalVideoUrl.hostname);
      await page.waitForTimeout?.(900);
      // YouTube hydrates its player after DOMContentLoaded. Poll for actual
      // player metadata and a decoded frame instead of trusting the generic shell.
      // This remains a bounded, browser-rendered capture; no stream is downloaded.
      let initialSignals = target.platform === "youtube"
        ? await waitForYouTubePlayerSignals(page)
        : await readPageSignals(page);
      const botChallenge = /sign in to confirm you(?:'|’)re not a bot|confirm you(?:'|’)re not a bot/i;
      let platformChallengeSeen = target.platform === "youtube" && botChallenge.test(initialSignals.bodyText || "");
      const originalYoutubeTitleCandidate = target.platform === "youtube"
        ? (parseYoutubePlayerResponse(initialSignals.playerResponse)?.title || String(initialSignals.title || "").trim().slice(0, 300))
        : "";
      const originalYoutubeTitle = /^youtube$/i.test(originalYoutubeTitleCandidate) ? "" : originalYoutubeTitleCandidate;
      if (platformChallengeSeen) {
        // Try the official privacy-enhanced embed endpoint once. This is not a
        // challenge bypass: if YouTube still requires verification, stop safely.
        await page.close().catch(() => {});
        const embedUrl = validateUrl(
          "https://www.youtube-nocookie.com/embed/" + encodeURIComponent(target.id) +
          "?autoplay=1&mute=1&playsinline=1&controls=1&rel=0"
        );
        await assertPublicResolution(embedUrl.hostname);
        page = await context.newPage();
        guardPage(page);
        response = await page.goto(embedUrl.href, { waitUntil: "domcontentloaded", timeout: 20000 });
        finalVideoUrl = validateUrl(page.url());
        if (!finalVideoUrl || !parseVideoTarget(finalVideoUrl.href)) {
          throw new Error("Privacy-enhanced YouTube embed redirected outside supported public video hosts.");
        }
        await assertPublicResolution(finalVideoUrl.hostname);
        await page.waitForTimeout?.(900);
        initialSignals = await waitForYouTubePlayerSignals(page);
        platformChallengeSeen = platformChallengeSeen || botChallenge.test(initialSignals.bodyText || "");
      }
      const embedYoutube = target.platform === "youtube" ? parseYoutubePlayerResponse(initialSignals.playerResponse) : null;
      const embedHasDecodedFrame = Number(initialSignals.videoState?.readyState) >= 2;
      if (target.platform === "youtube" && platformChallengeSeen && !embedYoutube?.title && !embedHasDecodedFrame) {
        // Do not attempt alternate content endpoints after an anti-bot challenge.
        // Respect the platform gate and report metadata-only partial evidence.
        videos.push({
          ...target,
          url: target.canonicalUrl,
          title: originalYoutubeTitle || String(initialSignals.title || "").slice(0, 300),
          accessStatus: "platform_verification_required",
          transcriptStatus: "not_available",
          frameCaptureStatus: "blocked_by_platform_challenge",
          playbackState: initialSignals.videoState || null,
          playerErrorText: initialSignals.playerErrorText || "",
          networkFailures
        });
        errors.push({ url: target.canonicalUrl, error: "YouTube required sign-in verification in both the watch page and privacy-enhanced embed. E.V.O. did not bypass the challenge and did not attempt alternate caption endpoints." });
        continue;
      }
      const initialStatus = classifyResearchAccess({ status: response?.status() ?? 200, text: initialSignals.bodyText || "" });
      if (initialStatus !== "accessible") {
        videos.push({ ...target, url: finalVideoUrl.href, accessStatus: initialStatus, title: "", transcriptStatus: "blocked" });
        continue;
      }
      const signals = initialSignals;
      const youtube = target.platform === "youtube" ? parseYoutubePlayerResponse(signals.playerResponse) : null;
      const pageTitle = String(signals.title || "").trim().slice(0, 300);
      const extractedTitle = youtube?.title || originalYoutubeTitle || (target.platform === "youtube" && /^youtube$/i.test(pageTitle) ? "" : pageTitle);
      if (target.platform === "youtube" && !extractedTitle) {
        videos.push({
          ...target,
          url: finalVideoUrl.href,
          accessStatus: "metadata_incomplete",
          metadataStatus: "player_metadata_unavailable",
          title: "",
          transcriptStatus: "not_available",
          frameCaptureStatus: "not_attempted"
        });
        errors.push({
          url: target.canonicalUrl,
          error: "YouTube player metadata was unavailable; E.V.O. captured no transcript or video frames."
        });
        continue;
      }
      const video = {
        ...target,
        url: finalVideoUrl.href,
        title: extractedTitle,
        channel: youtube?.channel || target.channel || String(signals.siteName || "").slice(0, 160),
        description: youtube?.description || String(signals.description || "").slice(0, 1200),
        durationSeconds: youtube?.durationSeconds || (Number.isFinite(Number(signals.videoState?.duration)) ? Number(signals.videoState.duration) : 0),
        viewCount: youtube?.viewCount || 0,
        category: youtube?.category || "",
        publishedAt: youtube?.publishedAt || "",
        isLive: Boolean(youtube?.isLive || Number(signals.videoState?.duration) === Infinity),
        thumbnail: signals.image || "",
        captionLanguages: (youtube?.captionTracks || []).map(track => ({ languageCode: track.languageCode, name: track.name })),
        playbackState: signals.videoState || null,
        playerErrorText: signals.playerErrorText || "",
        pageText: signals.bodyText || "",
        networkFailures
      };
      let captionResult = { status: "not_available", transcript: null };
      let selectedCaptionTrack = selectPreferredCaptionTrack(youtube?.captionTracks || []) || (
        signals.tracks?.[0]?.src ? { baseUrl: signals.tracks[0].src, languageCode: signals.tracks[0].language || "" } : null
      );
      if (selectedCaptionTrack?.baseUrl) {
        captionResult = await fetchTranscript(context, selectedCaptionTrack.baseUrl, validateUrl, assertPublicResolution, blockWebSockets);
      } else if (target.platform === "youtube") {
        // Best-effort public timed-text fallback is only attempted after the
        // ordinary player page is accessible; never use it to evade a challenge.
        captionResult = await fetchYoutubeTranscriptViaTimedText(
          context, target.id, validateUrl, assertPublicResolution, blockWebSockets
        );
        if (captionResult.transcript) selectedCaptionTrack = { languageCode: captionResult.language || "" };
      }
      video.transcriptStatus = captionResult.status;
      video.accessStatus = initialStatus;
      videos.push(video);
      if (captionResult.transcript) transcripts.push({
        videoUrl: finalVideoUrl.href,
        source: captionResult.language ? "youtube_public_timedtext_fallback" : "youtube_player_caption_track",
        language: selectedCaptionTrack?.languageCode || "unknown",
        sha256: createHash("sha256").update(captionResult.transcript.text, "utf8").digest("hex"),
        text: captionResult.transcript.text,
        segments: captionResult.transcript.segments.slice(0, 100)
      });
      const capturedSoFar = frameSets.reduce((sum, item) => sum + item.frames.length, 0);
      const frameBudget = Math.min(3, 6 - capturedSoFar);
      const frames = await captureFrames(page, video.durationSeconds, video.isLive, frameBudget);
      if (frames.length) frameSets.push({ videoUrl: finalVideoUrl.href, frames });
      video.frameTimestamps = frames.map(frame => frame.timeSeconds);
      video.frameCaptureStatus = frames.length ? "captured" : "no_decoded_frames";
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
    frameEvidence: frameSets.map(item => ({ videoUrl: item.videoUrl, timestampsSeconds: item.frames.map(frame => frame.timeSeconds), frameCount: item.frames.length, frames: item.frames.map(frame => ({ timeSeconds: frame.timeSeconds, sha256: frame.sha256 })) })),
    evidenceManifest,
    analysis,
    tasks: analysis.analysis?.tasks || [],
    errors,
    warning: "Public video metadata, captions and selected frames are research evidence only. No login, CAPTCHA bypass, downloads, chat interaction, stream recording, copying of protected assets, or automatic code changes occur. Vision analysis uses only an explicitly confirmed free OpenRouter model; no paid fallback is attempted."
  };
}
