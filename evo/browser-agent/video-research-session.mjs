import { createHash } from "node:crypto";
import { runResearchSession } from "./research-session.mjs";
import { classifyResearchAccess } from "./research-crawler.mjs";
import {
  buildAutomotiveAnalysisPrompt, buildGameplayAnalysisPrompt, buildVideoResearchQuery, detectVideoAnalysisProfile, parseVideoTarget, parseYoutubePlayerResponse,
  selectPreferredCaptionTrack,
  parseYoutubeTranscriptXml, parseWebVttTranscript,
  requestFreeVisionAnalysis
} from "./video-research.mjs";
import { requestGeminiYoutubeAnalysis } from "./gemini-video-analysis.mjs";
import { extractPublicYoutubeFrames } from "./youtube-playback-adapters.mjs";

async function readPageSignals(page) {
  const mainSignals = await page.evaluate(() => {
    const meta = key => document.querySelector('meta[property="' + key + '"],meta[name="' + key + '"]')?.content || "";
    let playerResponse = window.ytInitialPlayerResponse || window.__astrionVIEPlayerData || null;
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
  for (const frame of (page.frames?.() || []).slice(1, 65)) {
    const frameUrl = (() => { try { return frame.url?.() || ""; } catch { return ""; } })();
    const child = await frame.evaluate(() => {
      const meta = key => document.querySelector('meta[property="' + key + '"],meta[name="' + key + '"]')?.content || "";
      let playerResponse = window.ytInitialPlayerResponse || null;
      if (!playerResponse) {
        const player = document.querySelector("ytd-player");
        try { playerResponse = player?.getPlayerResponse?.() || null; } catch {}
      }
      const video = document.querySelector("video");
      const tracks = video ? [...video.querySelectorAll("track")].map(track => ({
        src: track.src || track.getAttribute("src") || "",
        language: track.srclang || "",
        label: track.label || ""
      })).filter(track => track.src.startsWith("https://")).slice(0, 4) : [];
      return {
        title: document.title || meta("og:title"),
        playerResponse: playerResponse ? { videoDetails: playerResponse.videoDetails || {}, microformat: playerResponse.microformat || {}, captions: playerResponse.captions || {} } : null,
        bodyText: (document.body?.innerText || "").replace(/\\s+/g, " ").slice(0, 800),
        tracks,
        videoState: video ? {
          duration: Number(video.duration), currentTime: Number(video.currentTime), readyState: Number(video.readyState),
          paused: video.paused, videoWidth: Number(video.videoWidth), videoHeight: Number(video.videoHeight),
          networkState: Number(video.networkState)
        } : null
      };
    }).catch(() => null);
    if (child) childSignals.push({ ...child, frameUrl });
  }
  const playerResponse = mainSignals.playerResponse ||
    childSignals.find(item => item.playerResponse?.videoDetails?.title || item.playerResponse?.microformat?.playerMicroformatRenderer?.title?.simpleText)?.playerResponse || null;
  // YouTube can expose placeholder video elements before its actual player
  // iframe hydrates. Prefer the most decoded child video instead of allowing
  // an earlier readyState=0 element to mask it.
  const videoCandidates = [mainSignals.videoState, ...childSignals.map(item => item.videoState)]
    .filter(Boolean)
    .sort((a, b) => (Number(b.readyState) - Number(a.readyState)) ||
      ((Number(b.videoWidth) * Number(b.videoHeight)) - (Number(a.videoWidth) * Number(a.videoHeight))) ||
      (Number(b.currentTime) - Number(a.currentTime)));
  const childBodyText = childSignals.map(item => item.bodyText || "").filter(Boolean).join(" ").slice(0, 1600);
  return {
    ...mainSignals,
    playerResponse,
    bodyText: [mainSignals.bodyText, childBodyText].filter(Boolean).join(" ").slice(0, 2400),
    tracks: [...(mainSignals.tracks || []), ...childSignals.flatMap(item => item.tracks || [])].slice(0, 8),
    videoState: videoCandidates[0] || null,
    childFrameDiagnostics: childSignals.map(item => ({
      frameUrl: item.frameUrl,
      title: item.title,
      readyState: item.videoState?.readyState ?? null,
      videoWidth: item.videoState?.videoWidth ?? null,
      videoHeight: item.videoState?.videoHeight ?? null,
      playerTitle: item.playerResponse?.videoDetails?.title || item.playerResponse?.microformat?.playerMicroformatRenderer?.title?.simpleText || ""
    }))
  };
}

async function waitForDecodedVideoSignals(page, maxWaitMs = 10000, pollMs = 1000) {
  let signals = await readPageSignals(page);
  const maximum = Math.max(0, Math.min(15000, Number(maxWaitMs) || 0));
  const interval = Math.max(250, Math.min(2000, Number(pollMs) || 1000));
  for (let elapsed = 0; elapsed < maximum; elapsed += interval) {
    if (Number(signals.videoState?.readyState) >= 2) return signals;
    await page.waitForTimeout?.(interval);
    signals = await readPageSignals(page);
  }
  return signals;
}

function buildOfficialVideoEmbedUrl(target, parentHost = "www.twitch.tv") {
  if (target.platform === "vimeo" && target.kind === "video") {
    return "https://player.vimeo.com/video/" + encodeURIComponent(target.id) + "?autoplay=1&muted=1&playsinline=1";
  }
  if (target.platform === "dailymotion" && target.kind === "video") {
    return "https://www.dailymotion.com/embed/video/" + encodeURIComponent(target.id);
  }
  if (target.platform === "twitch" && target.kind === "vod") {
    return "https://player.twitch.tv/?video=v" + encodeURIComponent(target.id) + "&parent=" + encodeURIComponent(parentHost) + "&autoplay=true&muted=true";
  }
  if (target.platform === "twitch" && target.kind === "clip") {
    return "https://clips.twitch.tv/embed?clip=" + encodeURIComponent(target.id) + "&parent=" + encodeURIComponent(parentHost) + "&autoplay=true&muted=true";
  }
  return "";
}

function readJpegDimensions(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 12 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  const startOfFrame = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
  let offset = 2;
  while (offset + 4 < bytes.length) {
    if (bytes[offset] !== 0xff) { offset++; continue; }
    while (offset < bytes.length && bytes[offset] === 0xff) offset++;
    const marker = bytes[offset++];
    if (marker === 0xd9 || marker === 0xda) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (offset + 2 > bytes.length) return null;
    const segmentLength = bytes.readUInt16BE(offset);
    if (segmentLength < 2 || offset + segmentLength > bytes.length) return null;
    if (startOfFrame.has(marker)) {
      if (segmentLength < 7) return null;
      return { height: bytes.readUInt16BE(offset + 3), width: bytes.readUInt16BE(offset + 5) };
    }
    offset += segmentLength;
  }
  return null;
}

export function isPlausibleDecodedVideoFrame(bytes, state = {}) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 128 || bytes.length > 1_000_000) return false;
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff ||
      bytes[bytes.length - 2] !== 0xff || bytes[bytes.length - 1] !== 0xd9) return false;
  const image = readJpegDimensions(bytes);
  return Boolean(image && image.width >= 32 && image.height >= 32) &&
    Number(state.readyState) >= 2 && Number(state.width) >= 1 && Number(state.height) >= 1 &&
    state.paused === false && Number.isFinite(Number(state.currentTime)) &&
    state.framePresented === true && Number(state.presentedFrames) >= 1 &&
    Number.isFinite(Number(state.mediaTime));
}

export function isVerifiedFramePresentation(signal, previousPresentedFrames = 0, previousMediaTime = 0) {
  if (!signal || signal.callbackReceived !== true ||
      !Number.isFinite(Number(signal.presentedFrames)) || Number(signal.presentedFrames) < 1 ||
      !Number.isFinite(Number(signal.mediaTime))) return false;
  if (Number(previousPresentedFrames) > 0 && Number(signal.presentedFrames) <= Number(previousPresentedFrames)) return false;
  if (Number(previousPresentedFrames) > 0 && Number(signal.mediaTime) < Number(previousMediaTime) + 0.2) return false;
  return true;
}

export function buildFrameLecture({ videos = [], transcripts = [], frames = [], analysis = null } = {}) {
  const observations = Array.isArray(analysis?.analysis?.visualObservations)
    ? analysis.analysis.visualObservations
    : [];
  const sampledMode = ["frames_only_groq_sampled", "frames_only_ollama_sampled"].includes(analysis?.mode);
  const sampledIndexes = Array.isArray(analysis?.analysis?.visualObservationFrameIndexes)
    ? analysis.analysis.visualObservationFrameIndexes
    : [];
  const analyzedFrames = analysis?.status === "analyzed" &&
    ["frames_only_cloudflare", "frames_only_openrouter", "frames_only_ollama", "frames_only_ollama_multi_frame", "frames_only_ollama_sampled", "frames_only_groq", "frames_only_groq_sampled", "frames_and_transcript"].includes(analysis?.mode) &&
    frames.length > 0 && (sampledMode
      ? observations.length > 0 && sampledIndexes.length === observations.length &&
        sampledIndexes.every(index => Number.isInteger(index) && index >= 0 && index < frames.length)
      : observations.length === frames.length);
  const transcriptSegments = transcripts.flatMap(transcript =>
    (transcript.segments || []).map(segment => ({
      videoUrl: transcript.videoUrl,
      language: transcript.language,
      startSeconds: Number(segment.startSeconds || 0),
      durationSeconds: Number(segment.durationSeconds || 0),
      text: String(segment.text || "")
    }))
  ).sort((a, b) => a.startSeconds - b.startSeconds);
  const entries = frames.map((frame, index) => {
    const validFrameEvidence = typeof frame.videoUrl === "string" && /^https:\/\//i.test(frame.videoUrl) &&
      Number.isFinite(Number(frame.timeSeconds)) && Number(frame.timeSeconds) >= 0 &&
      Number(frame.width) >= 16 && Number(frame.height) >= 16 &&
      /^[a-f0-9]{64}$/i.test(String(frame.sha256 || ""));
    const sampledObservationIndex = sampledMode ? sampledIndexes.indexOf(index) : index;
    const observation = analyzedFrames && sampledObservationIndex >= 0
      ? String(observations[sampledObservationIndex] || "").trim()
      : "";
    return {
      index: index + 1,
      videoUrl: frame.videoUrl,
      videoTitle: frame.videoTitle,
      // Preserve camera provenance only when the frame producer supplied a supported label.
      cameraView: ["onboard", "chase", "trackside", "pit", "studio", "gameplay_chase", "front", "front_three_quarter", "side", "opposite_side", "rear_three_quarter", "rear", "top"].includes(String(frame.cameraView || "").trim().toLowerCase())
        ? String(frame.cameraView).trim().toLowerCase()
        : "unknown",
      timestampSeconds: frame.timeSeconds,
      timestampKind: frame.timestampKind === "capture_offset" ? "capture_offset" : "player_time",
      width: frame.width || null,
      height: frame.height || null,
      sha256: frame.sha256,
      observation: validFrameEvidence && observation ? observation : null,
      status: validFrameEvidence && analyzedFrames && observation ? "analyzed" : "not_individually_verified"
    };
  });
  const complete = entries.length > 0 && entries.every(entry => entry.status === "analyzed");
  const sourceOrder = new Map(videos.map((video, index) => [video.url, index]));
  const timeline = [
    ...entries.map(entry => ({
      type: "visual",
      videoUrl: entry.videoUrl,
      timestampSeconds: Number(entry.timestampSeconds),
      timestampKind: entry.timestampKind,
      // Keep view provenance attached to visual events as well as frame entries.
      cameraView: entry.cameraView,
      text: entry.observation || "No verified visual description is available for this sampled frame.",
      sha256: entry.sha256,
      status: entry.status
    })),
    ...transcriptSegments.map(segment => ({
      type: "transcript",
      videoUrl: segment.videoUrl,
      timestampSeconds: segment.startSeconds,
      language: segment.language,
      text: segment.text,
      status: "transcribed"
    }))
  ].sort((a, b) => {
    // Each source video has its own clock. Keep videos in requested order and
    // sort timestamps only within the same source; cross-video timestamps are
    // not comparable and must never be interleaved as one shared timeline.
    const aSource = sourceOrder.has(a.videoUrl) ? sourceOrder.get(a.videoUrl) : videos.length;
    const bSource = sourceOrder.has(b.videoUrl) ? sourceOrder.get(b.videoUrl) : videos.length;
    if (aSource !== bSource) return aSource - bSource;
    const timeOrder = a.timestampSeconds - b.timestampSeconds;
    if (timeOrder !== 0) return timeOrder;
    if (a.type === b.type) return 0;
    return a.type === "visual" ? -1 : 1;
  });
  const analysisContent = analysis?.analysis && typeof analysis.analysis === "object" ? analysis.analysis : {};
  const summary = typeof analysisContent.summary === "string" ? analysisContent.summary.trim() : "";
  const gameplayObservations = Array.isArray(analysisContent.gameplayObservations)
    ? analysisContent.gameplayObservations.filter(item => typeof item === "string" && item.trim())
    : [];
  const designLessons = Array.isArray(analysisContent.originalDesignLessons)
    ? analysisContent.originalDesignLessons.filter(item => typeof item === "string" && item.trim())
    : [];
  const hypotheses = Array.isArray(analysisContent.hypotheses) ? analysisContent.hypotheses : [];
  const automotiveObservations = Array.isArray(analysisContent.automotiveObservations) ? analysisContent.automotiveObservations : [];
  const experiments = Array.isArray(analysisContent.experimentProposals) ? analysisContent.experimentProposals : [];
  const coverageRecords = videos.map(video => {
    const timestamps = Array.isArray(video.frameTimestamps) ? video.frameTimestamps : [];
    const playback = video.playbackObservation || {};
    if (video.frameCaptureMode === "user_screen_capture") {
      return "• " + String(video.title || "User-shared video") +
        ": user-controlled screen capture=" + Number(video.captureSecondsObserved || 0).toFixed(2) + "s" +
        ", sampled frames=" + timestamps.length +
        (timestamps.length ? " at capture offsets " + timestamps.map(value => Number(value).toFixed(2) + "s").join(", ") : "") +
        ", source-player time=not independently verified, transcript=" + String(video.transcriptStatus || "not_available") + ".";
    }
    return "• " + String(video.title || "Untitled video") +
      ": playback=" + String(playback.status || "not_observed") +
      ", advanced=" + Number(playback.advancedSeconds || 0).toFixed(2) + "s" +
      ", decoded samples=" + timestamps.length +
      (timestamps.length ? " at " + timestamps.map(value => Number(value).toFixed(2) + "s").join(", ") : "") +
      ", transcript=" + String(video.transcriptStatus || "not_available") + ".";
  });
  const lecture = [
    "ASTRION VIE — timestamped sampled-video lecture",
    "Coverage: bounded sampled frames; continuous review of the full video is not verified.",
    ...videos.map(video => "Source: " + String(video.title || "Untitled video") + " (" + String(video.url || "") + ")." + (video.sourceUrlVerification === "user_supplied_not_independently_matched_to_shared_tab" ? " URL supplied by user; shared tab not independently matched." : "")),
    ...(coverageRecords.length ? ["\nCapture and transcript coverage by source", ...coverageRecords] : []),
    ...(summary ? ["\nLecture summary", summary] : []),
    ...(gameplayObservations.length ? ["\nGameplay observations", ...gameplayObservations.map(item => "• " + item)] : []),
    "\nTimestamped visual and transcript evidence",
    ...timeline.map(event => {
      const sourceTitle = videos.find(video => video.url === event.videoUrl)?.title || "Video";
      const timestampLabel = event.timestampKind === "capture_offset" ? "capture +" + Number(event.timestampSeconds).toFixed(2) + "s" : Number(event.timestampSeconds).toFixed(2) + "s";
      return "[" + timestampLabel + "] " +
        (event.type === "visual" ? "AI visual observation — " + sourceTitle + " (" +
          String(frames.find(frame => frame.sha256 === event.sha256)?.width || "unknown") + "×" +
          String(frames.find(frame => frame.sha256 === event.sha256)?.height || "unknown") + "): " :
          "Transcript (" + String(event.language || "unknown") + ") — " + sourceTitle + ": ") +
        event.text + (event.sha256 ? " [SHA-256 " + event.sha256 + "]" : "");
    }),
    ...(designLessons.length ? ["\nOriginal design lessons (interpretations)", ...designLessons.map(item => "• " + item)] : []),
    ...(hypotheses.length ? ["\nHypotheses (unverified)", ...hypotheses.map(item =>
      "• " + String(item.claim || "") + " — " + String(item.reasoning || "") +
      " Evidence: " + (Array.isArray(item.evidence) ? item.evidence.join("; ") : "") +
      " Confidence: " + String(item.confidence || "low") + "."
    )] : []),
    ...(experiments.length ? ["\nProposed experiments (not results)", ...experiments.map(item =>
      "• " + String(item.title || "") + ": " + String(item.change || "") +
      " Control: " + String(item.control || "") + " Metric: " + String(item.metric || "") +
      " Acceptance: " + (Array.isArray(item.acceptanceCriteria) ? item.acceptanceCriteria.join("; ") : "") + "."
    )] : [])
  ].join("\n");
  return {
    status: complete ? "complete_for_samples" : entries.length ? "partial" : transcriptSegments.length ? "transcript_only" : "no_frames",
    coverage: "bounded_frame_samples",
    frameCount: entries.length,
    analyzedFrameCount: entries.filter(entry => entry.status === "analyzed").length,
    entries,
    timeline,
    transcriptSegmentCount: transcriptSegments.length,
    automotiveObservations,
    text: lecture
  };
}

export function isAllowedCaptionRedirect(initialHost, finalHost) {
  const normalize = value => String(value || "").toLowerCase().replace(/\.$/, "");
  const initial = normalize(initialHost);
  const final = normalize(finalHost);
  const isYoutubeHost = host => host === "youtube.com" || host.endsWith(".youtube.com") || host === "youtube-nocookie.com" || host.endsWith(".youtube-nocookie.com");
  const isTwitchHost = host => host === "twitch.tv" || host.endsWith(".twitch.tv") || host === "jtvnw.net" || host.endsWith(".jtvnw.net") || host === "ttvnw.net" || host.endsWith(".ttvnw.net");
  const isVimeoHost = host => host === "vimeo.com" || host.endsWith(".vimeo.com");
  const isDailymotionHost = host => host === "dailymotion.com" || host.endsWith(".dailymotion.com") || host === "dai.ly";
  if (isYoutubeHost(initial)) return isYoutubeHost(final);
  if (isTwitchHost(initial)) return isTwitchHost(final);
  if (isVimeoHost(initial)) return isVimeoHost(final);
  if (isDailymotionHost(initial)) return isDailymotionHost(final);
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

async function captureFrames(page, durationSeconds, isLive = false, maxFrames = 6, watchSeconds = 15) {
  if (maxFrames <= 0) return { frames: [], playbackObservation: { started: false, advancedSeconds: 0, status: "not_attempted" } };
  let locator = null;
  let playerFrame = null;
  let bestScore = -Infinity;
  let inspectedVideos = 0;
  // Player pages can contain hidden, unhydrated and active video elements in
  // different nested frames. Select the decoded, visible candidate rather than
  // allowing the first placeholder to mask the real player.
  for (const frame of (page.frames?.() || [page.mainFrame()]).slice(0, 25)) {
    const videoLocator = frame.locator("video");
    let candidates = [];
    if (typeof videoLocator.all === "function") {
      candidates = await videoLocator.all().catch(() => []);
    } else if (typeof videoLocator.first === "function") {
      // Some test doubles and locator adapters expose first() but not all()
      // or count(). Evaluate the first candidate and let its state decide;
      // empty-frame candidates are discarded by the guarded evaluation below.
      candidates = [videoLocator.first()];
    }
    for (const candidate of candidates) {
      if (++inspectedVideos > 60) break;
      if (typeof candidate?.evaluate !== "function") continue;
      const state = await candidate.evaluate(video => {
        const rect = video.getBoundingClientRect();
        const style = getComputedStyle(video);
        const visible = style.display !== "none" && style.visibility !== "hidden" &&
          rect.width > 1 && rect.height > 1;
        return {
          readyState: Number(video.readyState),
          width: Number(video.videoWidth),
          height: Number(video.videoHeight),
          currentTime: Number(video.currentTime),
          paused: Boolean(video.paused),
          presentedFrames: Number(video.getVideoPlaybackQuality?.().totalVideoFrames || video.webkitDecodedFrameCount || 0),
          visible,
          area: Math.max(0, rect.width) * Math.max(0, rect.height)
        };
      }).catch(() => null);
      if (!state) continue;
      const decoded = state.readyState >= 2 && state.width > 0 && state.height > 0;
      const score = (decoded ? 1_000_000 : 0) +
        (state.visible ? 100_000 : 0) +
        (!state.paused ? 10_000 : 0) +
        Math.min(9_000, Math.max(0, Number(state.presentedFrames) || 0)) +
        Math.min(999, Math.round(Math.max(0, Number(state.area) || 0) / 1000));
      if (score > bestScore) {
        bestScore = score;
        locator = candidate;
        playerFrame = frame;
      }
    }
    if (inspectedVideos > 60) break;
  }
  if (!locator) return { frames: [], playbackObservation: { started: false, advancedSeconds: 0, status: "video_element_missing" } };
  const readState = () => locator.evaluate(video => ({
    duration: Number(video.duration),
    currentTime: Number(video.currentTime),
    readyState: Number(video.readyState),
    networkState: Number(video.networkState),
    seekableCount: Number(video.seekable.length),
    paused: Boolean(video.paused),
    width: Number(video.videoWidth),
    height: Number(video.videoHeight),
    presentedFrames: Number(video.getVideoPlaybackQuality?.().totalVideoFrames || video.webkitDecodedFrameCount || 0)
  }), "state").catch(() => null);
  let state = await readState();
  if (!state) return { frames: [], playbackObservation: { started: false, advancedSeconds: 0, status: "video_state_unavailable" } };
  if (state.readyState < 2 || state.width === 0) {
    try {
      const playButton = playerFrame.locator("button.ytp-large-play-button").first();
      if (await playButton.count().catch(() => 0) > 0 && await playButton.isVisible().catch(() => false)) {
        await playButton.click({ timeout: 2500 });
        await page.waitForTimeout?.(1200);
      }
    } catch {}
  }
  const started = await locator.evaluate(async video => {
    video.muted = true;
    video.playsInline = true;
    const playStarted = await Promise.race([
      video.play().then(() => true, () => false),
      new Promise(resolve => setTimeout(() => resolve(false), 4000))
    ]);
    return Boolean(playStarted && !video.paused && video.readyState >= 2 && video.videoWidth > 0);
  }, "start").catch(() => false);
  if (!started) {
    state = await readState();
    return {
      frames: [],
      playbackObservation: {
        started: false,
        advancedSeconds: 0,
        status: state?.readyState >= 2 ? "autoplay_or_platform_blocked" : "media_not_ready",
        initialTimeSeconds: Number(state?.currentTime || 0),
        durationSeconds: Number.isFinite(Number(durationSeconds)) ? Number(durationSeconds) : 0
      }
    };
  }

  const frames = [];
  let lastFrameSignalDiagnostics = null;
  let lastScreenshotDiagnostics = null;
  let lastCaptureError = "";
  const frameLimit = Math.max(1, Math.min(60, Math.trunc(Number(maxFrames) || 0)));
  const frameIntervalMs = frameLimit > 1 ? Math.max(1500, Math.min(12000, Math.round((Math.max(5, Math.min(600, Number(watchSeconds) || 15)) * 1000) / (frameLimit - 1)))) : 0;
  const startTime = Number((await readState())?.currentTime || 0);
  let lastTime = startTime;
  let lastPresentedFrames = 0;
  let lastPresentedMediaTime = startTime;
  for (let index = 0; index < frameLimit; index++) {
    if (index > 0) await page.waitForTimeout?.(frameIntervalMs);
    const current = await readState();
    if (!current || current.paused || current.readyState < 2 || current.width === 0) break;
    if (isLive && index > 0 && current.currentTime <= lastTime) {
      // A live stream can briefly report the same media time while its next
      // decoded frame is pending; allow one additional short observation.
      await page.waitForTimeout?.(700);
    }
    try {
      const callbackSignal = await locator.evaluate(async video => {
        if (typeof video.requestVideoFrameCallback !== "function") return null;
        return await Promise.race([
          new Promise(resolve => video.requestVideoFrameCallback((_now, metadata) => resolve({
            callbackReceived: true,
            presentedFrames: Number(metadata?.presentedFrames || 0),
            mediaTime: Number(metadata?.mediaTime)
          }))),
          new Promise(resolve => setTimeout(() => resolve(null), 1200))
        ]);
      }, "frame").catch(() => null);
      // Some embedded HLS players expose decoded-frame counters but do not
      // deliver requestVideoFrameCallback reliably. Use only a newly advanced
      // decoded-frame count as the fallback; never infer a frame from time alone.
      let frameSignal = callbackSignal;
      if (!isVerifiedFramePresentation(frameSignal, lastPresentedFrames, lastPresentedMediaTime)) {
        const counterSignal = Number(current.presentedFrames) > 0 ? {
          callbackReceived: true,
          presentedFrames: Number(current.presentedFrames),
          mediaTime: Number(current.currentTime)
        } : null;
        const timeProgressSignal = Number(current.readyState) >= 2 &&
          Number(current.width) > 0 && Number(current.height) > 0 &&
          Number(current.currentTime) >= lastPresentedMediaTime + (lastPresentedFrames > 0 ? 0.2 : 0)
          ? {
            callbackReceived: true,
            presentedFrames: Math.max(1, lastPresentedFrames + 1),
            mediaTime: Number(current.currentTime),
            evidence: "advancing_media_time_and_decoded_video_dimensions"
          } : null;
        frameSignal = isVerifiedFramePresentation(counterSignal, lastPresentedFrames, lastPresentedMediaTime)
          ? counterSignal : timeProgressSignal;
      }
      if (!isVerifiedFramePresentation(frameSignal, lastPresentedFrames, lastPresentedMediaTime)) {
        lastFrameSignalDiagnostics = {
          callbackReceived: Boolean(callbackSignal?.callbackReceived),
          currentTime: Number(current.currentTime), readyState: Number(current.readyState),
          width: Number(current.width), height: Number(current.height),
          presentedFrames: Number(current.presentedFrames || 0),
          previousPresentedFrames: lastPresentedFrames,
          previousMediaTime: Number(lastPresentedMediaTime)
        };
        continue;
      }
      // Some embedded players render their video element in a tiny CSS box even
      // when the underlying stream is HD. Temporarily give the element a useful
      // capture box so the screenshot sent to vision providers is not sub-32px.
      const originalStyle = await locator.evaluate(video => {
        const properties = ["width", "height", "min-width", "min-height", "max-width", "max-height", "object-fit"];
        const saved = Object.fromEntries(properties.map(property => [property, video.style.getPropertyValue(property)]));
        const sourceWidth = Math.max(32, Number(video.videoWidth) || 640);
        const sourceHeight = Math.max(32, Number(video.videoHeight) || 360);
        const scale = Math.min(1, 960 / sourceWidth, 540 / sourceHeight);
        const width = Math.max(320, Math.round(sourceWidth * scale));
        const height = Math.max(180, Math.round(sourceHeight * scale));
        video.style.setProperty("width", width + "px", "important");
        video.style.setProperty("height", height + "px", "important");
        video.style.setProperty("min-width", "320px", "important");
        video.style.setProperty("min-height", "180px", "important");
        video.style.setProperty("max-width", "none", "important");
        video.style.setProperty("max-height", "none", "important");
        video.style.setProperty("object-fit", "contain", "important");
        return saved;
      }, "prepare-frame").catch(() => null);
      let bytes;
      try {
        // A nested player's own video locator can scroll only inside its
        // iframe. Scroll every ancestor iframe from the outer document inward
        // before scrolling the video itself; otherwise the page screenshot
        // clip can remain outside the top-level viewport.
        const ancestorFrames = [];
        let currentFrame = playerFrame;
        while (currentFrame && typeof currentFrame.parentFrame === "function") {
          const parentFrame = currentFrame.parentFrame();
          if (!parentFrame) break;
          if (typeof currentFrame.frameElement === "function") {
            const frameElement = await currentFrame.frameElement().catch(() => null);
            if (frameElement) ancestorFrames.push(frameElement);
          }
          currentFrame = parentFrame;
        }
        for (const frameElement of ancestorFrames.reverse()) {
          if (typeof frameElement.scrollIntoViewIfNeeded === "function") {
            await frameElement.scrollIntoViewIfNeeded({ timeout: 2500 }).catch(() => {});
          }
        }
        if (typeof locator.scrollIntoViewIfNeeded === "function") {
          await locator.scrollIntoViewIfNeeded({ timeout: 2500 }).catch(() => {});
        }
        const bounds = await locator.boundingBox({ timeout: 2500 }).catch(() => null);
        if (!bounds || bounds.width < 1 || bounds.height < 1) throw new Error("video element has no visible capture bounds");
        const viewport = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight })).catch(() => null);
        if (!viewport || bounds.x + bounds.width <= 0 || bounds.y + bounds.height <= 0 ||
            bounds.x >= viewport.width || bounds.y >= viewport.height) {
          throw new Error("video element is outside the visible viewport");
        }
        const x = Math.max(0, bounds.x), y = Math.max(0, bounds.y);
        const width = Math.min(bounds.x + bounds.width, viewport.width) - x;
        const height = Math.min(bounds.y + bounds.height, viewport.height) - y;
        bytes = await page.screenshot({
          type: "jpeg", quality: 70, timeout: 5000, scale: "css",
          clip: { x, y, width, height }
        });
      } finally {
        if (originalStyle) await locator.evaluate((video, saved) => {
          for (const [property, value] of Object.entries(saved)) {
            if (value) video.style.setProperty(property, value);
            else video.style.removeProperty(property);
          }
        }, originalStyle, "restore-frame").catch(() => {});
      }
      const afterCapture = await readState();
      const timeSeconds = Number(afterCapture?.currentTime);
      const previousFrameTime = frames.length ? frames[frames.length - 1].timeSeconds : startTime;
      const minimumAdvance = frames.length ? 0.2 : 0;
      const verifiedState = afterCapture ? {
        ...afterCapture,
        framePresented: true,
        presentedFrames: frameSignal.presentedFrames,
        mediaTime: frameSignal.mediaTime
      } : null;
      const plausibleFrame = isPlausibleDecodedVideoFrame(bytes, verifiedState);
      lastScreenshotDiagnostics = {
        byteLength: Buffer.isBuffer(bytes) ? bytes.length : 0,
        jpegDimensions: readJpegDimensions(bytes),
        plausibleFrame,
        timeSeconds: Number.isFinite(timeSeconds) ? timeSeconds : null,
        previousFrameTime
      };
      if (plausibleFrame && timeSeconds >= previousFrameTime + minimumAdvance) {
        lastPresentedFrames = frameSignal.presentedFrames;
        lastPresentedMediaTime = frameSignal.mediaTime;
        frames.push({
          timeSeconds: Number(timeSeconds.toFixed(2)),
          width: Number(afterCapture.width),
          height: Number(afterCapture.height),
          sha256: createHash("sha256").update(bytes).digest("hex"),
          dataUrl: "data:image/jpeg;base64," + bytes.toString("base64")
        });
        lastTime = timeSeconds;
      }
    } catch (error) {
      lastCaptureError = String(error?.message || error).slice(0, 240);
      // A protected, unavailable or non-decodable frame is not bypassed.
    }
  }
  const finalState = await readState();
  const advancedSeconds = Math.max(0, Number(finalState?.currentTime || lastTime) - startTime);
  await locator.evaluate(video => video.pause(), "pause").catch(() => {});
  return {
    frames,
    playbackObservation: {
      started: true,
      advancedSeconds: Number(advancedSeconds.toFixed(2)),
      status: advancedSeconds > 0 ? "playback_observed" : "started_without_time_advance",
      initialTimeSeconds: Number(startTime.toFixed(2)),
      finalTimeSeconds: Number((finalState?.currentTime || lastTime).toFixed(2)),
      durationSeconds: Number.isFinite(Number(durationSeconds)) ? Number(durationSeconds) : Number(finalState?.duration || 0),
      frameIntervalSeconds: Number((frameIntervalMs / 1000).toFixed(2)),
      playbackWindowRequestedSeconds: Math.max(0, Number((frameIntervalMs * Math.max(0, frameLimit - 1) / 1000).toFixed(2))),
      framesCaptured: frames.length,
      captureDiagnostics: frames.length ? null : {
        lastFrameSignal: lastFrameSignalDiagnostics,
        lastScreenshot: lastScreenshotDiagnostics,
        lastCaptureError
      }
    }
  };
}

export function normalizeVideoResearchLimit(value = 5) {
  const parsed = Math.trunc(Number(value) || 5);
  return Math.max(1, Math.min(5, parsed));
}

export function allocateVideoFrameBudget(remainingBudget, remainingVideos) {
  const budget = Math.max(0, Math.min(60, Math.trunc(Number(remainingBudget) || 0)));
  const videos = Math.max(0, Math.min(5, Math.trunc(Number(remainingVideos) || 0)));
  if (budget === 0 || videos === 0 || budget < videos * 2) return 0;
  // Keep the historical multi-video evidence budget bounded. A single-video
  // extended session may use the full 60-frame capture allowance.
  if (videos === 1 && budget >= 60) return 60;
  return Math.min(6, budget, Math.max(2, Math.floor(budget / videos)));
}

export function selectFramesForAnalysis(frameSets, limit = 6) {
  const sets = (frameSets || []).map(item => ({
    videoUrl: item.videoUrl,
    videoTitle: item.videoTitle || "",
    frames: (item.frames || []).map(frame => ({ ...frame, videoUrl: item.videoUrl, videoTitle: item.videoTitle || "" }))
  })).filter(item => item.frames.length);
  const candidates = sets.flatMap(item => item.frames);
  const maximum = Math.max(0, Math.min(6, Math.trunc(Number(limit) || 0)));
  if (!maximum || !candidates.length) return [];
  if (candidates.length <= maximum) return candidates;
  // For one long video, distribute vision samples across the complete watch
  // window. For multiple videos, round-robin so every source is represented.
  if (sets.length > 1) {
    const selected = [];
    for (let index = 0; selected.length < maximum; index++) {
      let added = false;
      for (const set of sets) {
        if (set.frames[index] && selected.length < maximum) {
          selected.push(set.frames[index]);
          added = true;
        }
      }
      if (!added) break;
    }
    return selected;
  }
  return Array.from({ length: maximum }, (_, index) =>
    candidates[Math.round(index * (candidates.length - 1) / Math.max(1, maximum - 1))]
  );
}

export async function runVideoResearchSession({
  context, query = "", targetUrl = "", maxVideos = 5, watchSeconds = 15, analysisProfile = "auto",
  validateUrl, assertPublicResolution, blockWebSockets, env = process.env, fetchImpl = fetch, discover = runResearchSession
} = {}) {
  if (!context || typeof context.newPage !== "function") throw new Error("A live E.V.O. browser context is required.");
  const cleanQuery = String(query || "").trim().slice(0, 180);
  const cleanTarget = String(targetUrl || "").trim().slice(0, 2048);
  if (!cleanQuery && !cleanTarget) throw new Error("Enter a racing-game topic or a public YouTube, Twitch or Vimeo URL.");
  if (cleanTarget && !parseVideoTarget(cleanTarget)) throw new Error("The direct URL must be a supported public YouTube, Twitch or Vimeo video, clip or channel.");
  const parsedDirectTarget = cleanTarget ? parseVideoTarget(cleanTarget) : null;
  const geminiVideoAnalysisPromise = parsedDirectTarget?.platform === "youtube" && parsedDirectTarget.kind === "video"
    ? requestGeminiYoutubeAnalysis({ targetUrl: cleanTarget, query: cleanQuery, env, fetchImpl })
    : Promise.resolve(null);
  const limit = normalizeVideoResearchLimit(maxVideos);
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
  const selectedCandidates = orderedCandidates.slice(0, limit);
  for (let videoIndex = 0; videoIndex < selectedCandidates.length; videoIndex++) {
    const videoUrl = selectedCandidates[videoIndex];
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
        throw new Error("Video page redirected outside supported public video-platform hosts: " + finalHost);
      }
      await assertPublicResolution(finalVideoUrl.hostname);
      await page.waitForTimeout?.(900);
      // YouTube hydrates its player after DOMContentLoaded. Poll for actual
      // player metadata and a decoded frame instead of trusting the generic shell.
      // This remains a bounded, browser-rendered capture; no stream is downloaded.
      let initialSignals = target.platform === "youtube"
        ? await waitForYouTubePlayerSignals(page)
        : await waitForDecodedVideoSignals(page, target.platform === "twitch" || target.platform === "vimeo" || target.platform === "dailymotion" ? 10000 : 0);
      const botChallenge = /sign in to confirm you(?:'|’)re not a bot|confirm you(?:'|’)re not a bot/i;
      let platformChallengeSeen = target.platform === "youtube" && botChallenge.test(initialSignals.bodyText || "");
      const originalYoutubeTitleCandidate = target.platform === "youtube"
        ? (parseYoutubePlayerResponse(initialSignals.playerResponse)?.title || String(initialSignals.title || "").trim().slice(0, 300))
        : "";
      const originalYoutubeTitle = /^youtube$/i.test(originalYoutubeTitleCandidate) ? "" : originalYoutubeTitleCandidate;
      const initialHasPlayerMetadata = Boolean(
        initialSignals.playerResponse?.videoDetails?.title ||
        initialSignals.playerResponse?.microformat?.playerMicroformatRenderer?.title?.simpleText
      );
      const initialHasDecodedFrame = Number(initialSignals.videoState?.readyState) >= 2;
      if ((target.platform === "twitch" || target.platform === "vimeo" || target.platform === "dailymotion") && !initialHasDecodedFrame) {
        const embedHref = buildOfficialVideoEmbedUrl(target, safeUrl.hostname);
        if (embedHref) {
          const embedUrl = validateUrl(embedHref);
          await assertPublicResolution(embedUrl.hostname);
          await page.evaluate(src => {
            const existing = document.querySelector("[data-astrion-vie-official-embed]");
            if (existing) existing.remove();
            const frame = document.createElement("iframe");
            frame.dataset.astrionVieOfficialEmbed = "true";
            frame.src = src;
            frame.title = "Official video player";
            frame.allow = "autoplay; fullscreen; picture-in-picture";
            frame.allowFullscreen = true;
            frame.referrerPolicy = "strict-origin-when-cross-origin";
            frame.style.cssText = "display:block;width:100%;height:720px;border:0;position:relative;z-index:2147483000";
            (document.body || document.documentElement).appendChild(frame);
          }, embedUrl.href);
          await page.waitForTimeout?.(900);
          initialSignals = await waitForDecodedVideoSignals(page, 12000);
        }
      }
      if (target.platform === "youtube" && platformChallengeSeen &&
          env.ASTRION_VIE_SUPERVISED_CHALLENGE_WAIT_SECONDS) {
        // Visible, owner-supervised browser sessions may pause for the human
        // to complete YouTube's own verification. No automated challenge
        // interaction or credential import is performed.
        const supervisedWait = Math.max(0, Math.min(180,
          Number(env.ASTRION_VIE_SUPERVISED_CHALLENGE_WAIT_SECONDS) || 0));
        for (let elapsed = 0; elapsed < supervisedWait; elapsed += 3) {
          await page.waitForTimeout?.(3000);
          initialSignals = await readPageSignals(page);
          platformChallengeSeen = botChallenge.test(initialSignals.bodyText || "");
          if (!platformChallengeSeen && Number(initialSignals.videoState?.readyState) >= 2) break;
        }
      }
      if (target.platform === "youtube" && (platformChallengeSeen || !initialHasPlayerMetadata || !initialHasDecodedFrame)) {
        // If the watch page does not hydrate, use the official YouTube IFrame
        // Player API inside a neutral parent page. This is normal embed playback,
        // not a challenge bypass; a detected challenge remains a hard stop.
        if (!platformChallengeSeen &&
            typeof page.addScriptTag === "function" &&
            typeof page.waitForFunction === "function" &&
            typeof page.evaluate === "function") {
          const parentUrl = validateUrl("https://example.com/");
          const apiUrl = validateUrl("https://www.youtube.com/iframe_api");
          await assertPublicResolution(parentUrl.hostname);
          await assertPublicResolution(apiUrl.hostname);
          response = await page.goto(parentUrl.href, { waitUntil: "domcontentloaded", timeout: 20000 });
          await page.addScriptTag({ url: apiUrl.href });
          await page.waitForFunction(() => Boolean(window.YT?.Player), null, { timeout: 15000 });
          await page.evaluate(videoId => new Promise((resolve, reject) => {
            const host = "https://www.youtube-nocookie.com";
            const container = document.createElement("div");
            container.id = "astrion-vie-youtube-player";
            container.style.cssText = "width:min(960px,100%);height:540px;margin:0 auto;background:#000";
            document.body.replaceChildren(container);
            window.__astrionVIEPlayerData = { videoDetails: { videoId, title: "" } };
            const readyTimer = setTimeout(() => reject(new Error("Official YouTube IFrame API did not become ready.")), 15000);
            const player = new YT.Player(container, {
              width: "960", height: "540", videoId, host,
              playerVars: { autoplay: 1, controls: 1, playsinline: 1, rel: 0, enablejsapi: 1, origin: location.origin },
              events: {
                onReady(event) {
                  clearTimeout(readyTimer);
                  try { event.target.mute(); event.target.playVideo(); } catch {}
                  resolve(true);
                },
                onStateChange(event) {
                  try {
                    const data = event.target.getVideoData() || {};
                    window.__astrionVIEPlayerData = {
                      videoDetails: {
                        videoId: data.video_id || videoId,
                        title: data.title || "",
                        lengthSeconds: String(event.target.getDuration() || 0)
                      },
                      currentTime: event.target.getCurrentTime(),
                      playerState: event.data
                    };
                  } catch {}
                },
                onError(event) {
                  window.__astrionVIEPlayerError = Number(event.data || 0);
                }
              }
            });
            window.__astrionVIEPlayer = player;
          }), target.id);
          finalVideoUrl = safeUrl;
          await page.waitForTimeout?.(1500);
          initialSignals = await waitForYouTubePlayerSignals(page, { attempts: 20, intervalMs: 750 });
          platformChallengeSeen = botChallenge.test(initialSignals.bodyText || "");
        }
      }
      const embedYoutube = target.platform === "youtube" ? parseYoutubePlayerResponse(initialSignals.playerResponse) : null;
      const embedHasDecodedFrame = Number(initialSignals.videoState?.readyState) >= 2;
      if (target.platform === "youtube" && platformChallengeSeen) {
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
        errors.push({ url: target.canonicalUrl, error: "YouTube required sign-in verification in both the watch page and privacy-enhanced embed. E.V.O. did not bypass the challenge." });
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
          transcriptStatus: "not_available"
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
      const remainingVideos = selectedCandidates.length - videoIndex;
      const requestedWatchSeconds = Math.max(5, Math.min(600, Number(watchSeconds) || 15));
      const totalFrameBudget = requestedWatchSeconds > 60 ? 60 : 10;
      const frameBudget = allocateVideoFrameBudget(totalFrameBudget - capturedSoFar, remainingVideos);
      const capture = await captureFrames(page, video.durationSeconds, video.isLive, frameBudget, watchSeconds);
      let frames = capture.frames;
      let playbackObservation = capture.playbackObservation;
      // Optional public-stream adapter: disabled by default, never runs after
      // a YouTube verification challenge, and never reads browser credentials.
      if (!frames.length && target.platform === "youtube" &&
          env.ASTRION_VIE_ENABLE_YTDLP_FFMPEG === "true" &&
          !platformChallengeSeen) {
        const extracted = await extractPublicYoutubeFrames({
          targetUrl: finalVideoUrl.href,
          validateUrl,
          assertPublicResolution,
          maxFrames: Math.max(1, Math.min(6, frameBudget || 2)),
          intervalSeconds: 3,
          ytDlpPath: env.ASTRION_YTDLP_PATH || "yt-dlp",
          ffmpegPath: env.ASTRION_FFMPEG_PATH || "ffmpeg",
          env
        });
        if (extracted.frames?.length) {
          frames = extracted.frames.map(frame => ({
            ...frame,
            videoUrl: finalVideoUrl.href,
            videoTitle: video.title,
            timestampKind: "capture_offset"
          }));
          playbackObservation = {
            ...extracted.playbackObservation,
            started: true,
            advancedSeconds: 0,
            status: "frames_extracted_from_public_stream"
          };
          video.frameExtractionAdapter = "yt_dlp_ffmpeg";
        } else {
          video.frameExtractionAdapterStatus = extracted.status;
        }
      }
      video.playbackObservation = playbackObservation;
      video.frameCaptureDiagnostics = playbackObservation?.captureDiagnostics || null;
      if (frames.length) frameSets.push({ videoUrl: finalVideoUrl.href, frames, playbackObservation });
      video.frameTimestamps = frames.map(frame => frame.timeSeconds);
      video.frameCaptureStatus = frames.length
        ? (video.frameExtractionAdapter ? "captured_from_public_stream" : "captured_during_playback")
        : "no_decoded_frames";
    } catch (error) {
      errors.push({ url: safeUrl.href, error: String(error?.message || error).slice(0, 240) });
    } finally {
      await page.close().catch(() => {});
    }
  }

  const selectedProfile = detectVideoAnalysisProfile([cleanQuery, ...videos.map(video => video.title || "")].join(" "), analysisProfile);
  const prompt = selectedProfile === "automotive"
    ? buildAutomotiveAnalysisPrompt({ query: cleanQuery || "Analyze this selected automotive reference", videos, transcripts })
    : buildGameplayAnalysisPrompt({ query: cleanQuery || "Analyze this selected racing-game reference", videos, transcripts });
  const allFrames = frameSets.flatMap(item => item.frames.map(frame => ({ ...frame, videoUrl: item.videoUrl, videoTitle: videos.find(video => video.url === item.videoUrl)?.title || "" })));
  const frames = selectFramesForAnalysis(frameSets.map(item => ({
    ...item,
    videoTitle: videos.find(video => video.url === item.videoUrl)?.title || ""
  })), 6);
  const analysis = videos.length && (transcripts.length || frames.length)
    ? await requestFreeVisionAnalysis({ prompt, frames, hasTranscript: transcripts.length > 0, env, fetchImpl })
    : { status: "insufficient_media", analysis: null, message: "No accessible transcript or playable video frames were found." };
  const geminiVideoAnalysis = await geminiVideoAnalysisPromise;
  const lecture = buildFrameLecture({ videos, transcripts, frames, analysis });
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
        width: frame.width,
        height: frame.height,
        sha256: frame.sha256
      })))
    ]
  };
  return {
    product: "ASTRION E.V.O. Video Intelligence Engine (VIE)",
    completedAt: new Date().toISOString(),
    query: cleanQuery,
    analysisProfile: selectedProfile,
    discovery: { pagesVisited: discovery.limits?.pagesVisited || 0, candidateVideos: candidateUrls.length, selectedVideos: videos.length },
    videos,
    transcripts,
    lecture,
    frameEvidence: frameSets.map(item => ({ videoUrl: item.videoUrl, timestampsSeconds: item.frames.map(frame => frame.timeSeconds), frameCount: item.frames.length, frames: item.frames.map(frame => ({ timeSeconds: frame.timeSeconds, width: frame.width, height: frame.height, sha256: frame.sha256 })) })),
    capturedFrames: frames.filter(frame => typeof frame.dataUrl === "string" && frame.dataUrl.length <= 400000).map(frame => ({
      videoUrl: frame.videoUrl, videoTitle: frame.videoTitle, timeSeconds: frame.timeSeconds,
      width: frame.width, height: frame.height, sha256: frame.sha256, dataUrl: frame.dataUrl
    })),
    videoIntelligence: {
      observationMode: geminiVideoAnalysis?.status === "analyzed"
        ? "extended_live_playback_sampling_plus_direct_gemini"
        : "extended_live_playback_sampling",
      playbackObserved: videos.some(video => video.playbackObservation?.status === "playback_observed"),
      playbackSecondsObserved: Number(videos.reduce((sum, video) => sum + Number(video.playbackObservation?.advancedSeconds || 0), 0).toFixed(2)),
      playbackWindowRequestedSeconds: Number(videos.reduce((sum, video) => sum + Number(video.playbackObservation?.playbackWindowRequestedSeconds || 0), 0).toFixed(2)),
      continuousPlaybackVerified: false,
      visualFramesCaptured: allFrames.length,
      visualFrameLimit: allFrames.length > 6 ? 60 : 6,
      visualFramesSubmittedForAnalysis: frames.length,
      analysisCoverage: frames.length
        ? (allFrames.length > frames.length ? "representative_subset_of_captured_frames" : "all_captured_frames_submitted")
        : (geminiVideoAnalysis?.status === "analyzed" ? "direct_gemini_model_attested_video_analysis" : "no_visual_frames_submitted"),
      visualCoverage: frames.length
        ? "sequential_frames_captured_during_playback"
        : (geminiVideoAnalysis?.status === "analyzed" ? "gemini_model_attested_video_analysis_without_independent_frame_capture" : "no_visual_frames"),
      audioEvidence: transcripts.length
        ? "captions_or_subtitles"
        : (geminiVideoAnalysis?.analysis?.spokenContent?.length ? "gemini_model_attested_spoken_content" : "not_available"),
      analysisStatus: geminiVideoAnalysis?.status === "analyzed" ? "analyzed" : analysis.status,
      frameAnalysisStatus: analysis.status,
      directVideoAnalysisStatus: geminiVideoAnalysis?.status || "not_attempted",
      directVideoAnalysisKeyMoments: geminiVideoAnalysis?.analysis?.keyMoments?.length || 0,
      directVideoAnalysisScenes: geminiVideoAnalysis?.analysis?.scenes?.length || 0,
      directVideoAnalysisSpeechSegments: geminiVideoAnalysis?.analysis?.spokenContent?.length || 0,
      directVideoAnalysisVerification: geminiVideoAnalysis?.verification || null,
      limitation: "VIE can observe up to ten minutes of browser playback and sample up to 60 decoded frames in extended single-video sessions; hosted queue requests are bounded to 120 seconds. Standard and multi-video sessions retain a bounded six-frame-per-video capture budget. This is sampled review, not frame-by-frame continuous understanding. For direct public YouTube URLs, an explicitly confirmed free Gemini route can separately analyze video and audio and return model-attested approximate timestamps. Those observations are not independently verified frame captures. The browser frame pipeline itself does not transcribe raw audio; it uses captions/subtitles when available."
    },
    evidenceManifest,
    analysis,
    geminiVideoAnalysis,
    tasks: analysis.analysis?.tasks || [],
    errors,
    warning: "Public video metadata, captions and selected frames are research evidence only. No login, CAPTCHA bypass, downloads, chat interaction, stream recording, copying of protected assets, or automatic code changes occur. Frame vision analysis uses only explicitly confirmed free OpenRouter or Cloudflare routes. Direct public YouTube video analysis uses Gemini only when its free-tier confirmation is enabled. No paid fallback is attempted."
  };
}
