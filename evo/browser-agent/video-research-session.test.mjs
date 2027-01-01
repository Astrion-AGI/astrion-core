import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { runVideoResearchSession, normalizeVideoResearchLimit, allocateVideoFrameBudget, isAllowedCaptionRedirect, buildFrameLecture, isPlausibleDecodedVideoFrame, isVerifiedFramePresentation, selectFramesForAnalysis } from "./video-research-session.mjs";


test("keeps independent video clocks grouped by source instead of globally interleaving timestamps", () => {
  const firstUrl = "https://www.youtube.com/watch?v=firstABCDE";
  const secondUrl = "https://www.youtube.com/watch?v=secondABCD";
  const videos = [
    { url: firstUrl, title: "First source" },
    { url: secondUrl, title: "Second source" }
  ];
  const frames = [
    { videoUrl: firstUrl, timeSeconds: 12, width: 320, height: 180, sha256: "a".repeat(64) },
    { videoUrl: secondUrl, timeSeconds: 1, width: 320, height: 180, sha256: "b".repeat(64) }
  ];
  const transcripts = [
    { videoUrl: firstUrl, language: "en", segments: [{ startSeconds: 8, text: "First source eight seconds." }] },
    { videoUrl: secondUrl, language: "en", segments: [{ startSeconds: 2, text: "Second source two seconds." }] }
  ];
  const lecture = buildFrameLecture({ videos, frames, transcripts });
  assert.deepEqual(
    lecture.timeline.map(event => [event.videoUrl, event.timestampSeconds]),
    [[firstUrl, 8], [firstUrl, 12], [secondUrl, 1], [secondUrl, 2]]
  );
  assert.ok(lecture.text.indexOf("First source eight seconds.") < lecture.text.indexOf("Second source two seconds."));
});

test("builds a complete timestamped lecture only when every sampled frame has a verified observation", () => {
  const frames = [
    { videoUrl: "https://www.youtube.com/watch?v=abcDEF12345", videoTitle: "Racing demo", timeSeconds: 2.5, width: 1280, height: 720, sha256: "a".repeat(64) },
    { videoUrl: "https://www.youtube.com/watch?v=abcDEF12345", videoTitle: "Racing demo", timeSeconds: 5.0, width: 1280, height: 720, sha256: "b".repeat(64) }
  ];
  const videos = [{
    title: "Racing demo", url: frames[0].videoUrl,
    playbackObservation: { status: "playback_observed", advancedSeconds: 4.8 },
    frameTimestamps: [2.5, 5.0], transcriptStatus: "available"
  }];
  const transcripts = [{ videoUrl: frames[0].videoUrl, language: "en", segments: [
    { startSeconds: 1, durationSeconds: 2, text: "Approach the corner." },
    { startSeconds: 4, durationSeconds: 1, text: "Brake before turning." }
  ] }];
  const complete = buildFrameLecture({
    videos, transcripts, frames,
    analysis: { status: "analyzed", mode: "frames_only_cloudflare", analysis: {
      summary: "The sample shows a racing car approaching and negotiating a right-hand corner.",
      visualObservations: ["A blue car approaches a right-hand corner.", "The car is now positioned near the inside kerb."],
      gameplayObservations: ["The car changes lateral position before the apex."],
      originalDesignLessons: ["Use clear kerb contrast to improve corner readability."],
      hypotheses: [{ claim: "Kerb contrast improves turn-in readability.", reasoning: "The kerb remains visually distinct.", evidence: ["frame-1 at 2.50s"], confidence: "medium" }],
      experimentProposals: [{ title: "Kerb contrast A/B", change: "Increase kerb contrast.", control: "Current kerb material.", metric: "Corner-entry error rate.", acceptanceCriteria: ["Error rate falls by 5%"] }]
    } }
  });
  assert.equal(complete.status, "complete_for_samples");
  assert.equal(complete.coverage, "bounded_frame_samples");
  assert.match(complete.text, /full video is not verified/);
  assert.match(complete.text, /Lecture summary/);
  assert.match(complete.text, /Gameplay observations/);
  assert.match(complete.text, /Original design lessons/);
  assert.match(complete.text, /Hypotheses \(unverified\)/);
  assert.match(complete.text, /Proposed experiments \(not results\)/);
  assert.match(complete.text, /Capture and transcript coverage by source/);
  assert.match(complete.text, /playback=playback_observed, advanced=4\.80s, decoded samples=2/);
  assert.match(complete.text, /AI visual observation — Racing demo \(1280×720\)/);
  assert.equal(complete.frameCount, 2);
  assert.equal(complete.analyzedFrameCount, 2);
  const localOllamaSampled = buildFrameLecture({
    videos, transcripts, frames,
    analysis: { status: "analyzed", mode: "frames_only_ollama_sampled", analysis: {
      summary: "The local vision model described both selected samples.",
      visualObservations: ["A blue car approaches a right-hand corner.", "The car is now positioned near the inside kerb."],
      visualObservationFrameIndexes: [0, 1]
    } }
  });
  assert.equal(localOllamaSampled.status, "complete_for_samples");
  assert.equal(localOllamaSampled.analyzedFrameCount, 2);

  const combinedVision = buildFrameLecture({
    videos, transcripts, frames,
    analysis: { status: "analyzed", mode: "frames_and_transcript", analysis: {
      visualObservations: ["A blue car approaches a right-hand corner.", "The car is now positioned near the inside kerb."]
    } }
  });
  assert.equal(combinedVision.status, "complete_for_samples");
  assert.match(complete.text, /\[2\.50s\].*blue car/);
  assert.match(complete.text, /\[5\.00s\].*inside kerb/);
  assert.ok(complete.text.indexOf("[1.00s] Transcript") < complete.text.indexOf("[2.50s] AI visual observation"));
  assert.ok(complete.text.indexOf("[2.50s] AI visual observation") < complete.text.indexOf("[4.00s] Transcript"));
  assert.deepEqual(complete.timeline.map(event => event.type), ["transcript", "visual", "transcript", "visual"]);
  const transcriptOnly = buildFrameLecture({ videos, transcripts });
  assert.equal(transcriptOnly.status, "transcript_only");
  assert.equal(transcriptOnly.frameCount, 0);
  const partial = buildFrameLecture({ videos, frames, analysis: { status: "analyzed", mode: "frames_only_cloudflare", analysis: { visualObservations: ["Only one observation."] } } });
  assert.equal(partial.status, "partial");
  assert.equal(partial.analyzedFrameCount, 0);
  const invalidEvidence = buildFrameLecture({
    videos, frames: [{ ...frames[0], sha256: "not-a-valid-hash" }],
    analysis: { status: "analyzed", mode: "frames_only_cloudflare", analysis: { visualObservations: ["A visually described frame."] } }
  });
  assert.equal(invalidEvidence.status, "partial");
  assert.equal(invalidEvidence.analyzedFrameCount, 0);
  const noFrames = buildFrameLecture({ videos, transcripts });
  assert.equal(noFrames.status, "transcript_only");
  assert.equal(buildFrameLecture({ videos }).status, "no_frames");
});


test("maps three spaced local Ollama samples to their exact LBD frame entries", () => {
  const videoUrl = "https://www.dailymotion.com/video/x8sue50";
  const frames = Array.from({ length: 6 }, (_, index) => ({
    videoUrl, videoTitle: "GT3 onboard reference", timeSeconds: 2 + index * 2,
    width: 512, height: 288, sha256: String(index + 1).repeat(64)
  }));
  const selectedIndexes = [0, 2, 5];
  const automotiveObservations = selectedIndexes.map(index => ({
    frameTimestampSeconds: frames[index].timeSeconds,
    frameSha256: frames[index].sha256,
    category: "aero_configuration",
    statement: "A rear wing is visible.",
    confidence: 0.7,
    measurements: [],
    unknowns: ["Wing angle and aerodynamic load are not measurable from this frame."]
  }));
  const lecture = buildFrameLecture({
    videos: [{ url: videoUrl, title: "GT3 onboard reference", frameTimestamps: frames.map(frame => frame.timeSeconds) }],
    frames,
    analysis: {
      status: "analyzed",
      mode: "frames_only_ollama_sampled",
      analysis: {
        visualObservations: ["The car enters a bend.", "A rear wing is visible.", "The car exits the bend."],
        visualObservationFrameIndexes: selectedIndexes,
        automotiveObservations
      }
    }
  });
  assert.equal(lecture.status, "partial");
  assert.equal(lecture.analyzedFrameCount, 3);
  assert.deepEqual(lecture.entries.map(entry => entry.status), [
    "analyzed", "not_individually_verified", "analyzed",
    "not_individually_verified", "not_individually_verified", "analyzed"
  ]);
  assert.equal(lecture.automotiveObservations.length, 3);
  assert.equal(lecture.automotiveObservations[2].frameSha256, frames[5].sha256);
});

test("preserves sparse Groq frame observations and automotive evidence for LBD ingestion", () => {
  const videoUrl = "https://www.dailymotion.com/video/xbxj4de";
  const frames = Array.from({ length: 6 }, (_, index) => ({
    videoUrl, videoTitle: "Asphalt Legends reference", timeSeconds: 2 + index * 2,
    width: 360, height: 640, sha256: String(index + 1).repeat(64)
  }));
  const selectedHash = frames[4].sha256;
  const lecture = buildFrameLecture({
    videos: [{ url: videoUrl, title: "Asphalt Legends reference", frameTimestamps: frames.map(frame => frame.timeSeconds) }],
    frames,
    analysis: {
      status: "analyzed",
      mode: "frames_only_groq_sampled",
      analysis: {
        visualObservations: ["A red performance car rotates through the corner."],
        visualObservationFrameIndexes: [4],
        automotiveObservations: [{
          frameTimestampSeconds: frames[4].timeSeconds,
          frameSha256: selectedHash,
          category: "body_dynamics",
          statement: "The car shows visible rotation through the corner.",
          evidenceType: "ai_visual_interpretation",
          confidence: 0.72,
          measurements: [],
          unknowns: ["Exact yaw angle", "Tire slip angle"]
        }]
      }
    }
  });
  assert.equal(lecture.status, "partial");
  assert.equal(lecture.frameCount, 6);
  assert.equal(lecture.analyzedFrameCount, 1);
  assert.equal(lecture.entries[4].status, "analyzed");
  assert.match(lecture.entries[4].observation, /red performance car/);
  assert.equal(lecture.entries[0].status, "not_individually_verified");
  assert.equal(lecture.automotiveObservations.length, 1);
  assert.equal(lecture.automotiveObservations[0].frameSha256, selectedHash);
});

test("builds a user-screen-capture lecture with capture offsets and claimed source provenance", () => {
  const videoUrl = "https://www.youtube.com/watch?v=abcDEF12345";
  const frames = [{
    videoUrl, videoTitle: "User-shared browser tab", timeSeconds: 3,
    timestampKind: "capture_offset", width: 320, height: 180, sha256: "c".repeat(64)
  }];
  const videos = [{
    url: videoUrl, title: "User-shared browser tab", frameCaptureMode: "user_screen_capture",
    timestampKind: "capture_offset", captureSecondsObserved: 3, frameTimestamps: [3],
    sourceUrlVerification: "user_supplied_not_independently_matched_to_shared_tab"
  }];
  const lecture = buildFrameLecture({
    videos, frames,
    analysis: { status: "analyzed", mode: "frames_only_cloudflare", analysis: {
      summary: "A racing scene is visible.",
      visualObservations: ["A car is visible on a track."]
    } }
  });
  assert.equal(lecture.status, "complete_for_samples");
  assert.equal(lecture.coverage, "bounded_frame_samples");
  assert.match(lecture.text, /user-controlled screen capture=3\.00s/);
  assert.match(lecture.text, /capture offsets 3\.00s/);
  assert.match(lecture.text, /source-player time=not independently verified/);
  assert.match(lecture.text, /URL supplied by user; shared tab not independently matched/);
  assert.match(lecture.text, /\[capture \+3\.00s\] AI visual observation/);
  assert.doesNotMatch(lecture.text, /playback=playback_observed/);
});

test("rejects malformed, undersized, paused and dimensionless frame screenshots", () => {
  const jpegWithDimensions = (width, height) => Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08,
      (height >> 8) & 0xff, height & 0xff, (width >> 8) & 0xff, width & 0xff,
      0x03, 0x01, 0x11, 0x00, 0x02, 0x11, 0x00, 0x03, 0x11, 0x00]),
    Buffer.alloc(480, 0x11), Buffer.from([0xff, 0xd9])
  ]);
  const validBytes = jpegWithDimensions(320, 180);
  const validState = { readyState: 4, width: 1280, height: 720, paused: false, currentTime: 2.5, framePresented: true, presentedFrames: 1, mediaTime: 2.5 };
  assert.equal(isPlausibleDecodedVideoFrame(validBytes, validState), true);
  assert.equal(isPlausibleDecodedVideoFrame(Buffer.from("x".repeat(500)), validState), false);
  assert.equal(isPlausibleDecodedVideoFrame(validBytes.subarray(0, 80), validState), false);
  assert.equal(isPlausibleDecodedVideoFrame(validBytes, { ...validState, paused: true }), false);
  assert.equal(isPlausibleDecodedVideoFrame(validBytes, { ...validState, width: 0 }), false);
  assert.equal(isPlausibleDecodedVideoFrame(validBytes, { ...validState, width: 16, height: 9 }), true);
  assert.equal(isPlausibleDecodedVideoFrame(jpegWithDimensions(24, 180), validState), false);
  assert.equal(isPlausibleDecodedVideoFrame(jpegWithDimensions(320, 24), validState), false);
  assert.equal(isPlausibleDecodedVideoFrame(validBytes, { ...validState, readyState: 1 }), false);
  assert.equal(isPlausibleDecodedVideoFrame(validBytes, { ...validState, framePresented: false }), false);
});

test("requires a fresh requestVideoFrameCallback presentation for each captured frame", () => {
  const first = { callbackReceived: true, presentedFrames: 1, mediaTime: 2.5 };
  assert.equal(isVerifiedFramePresentation(first), true);
  assert.equal(isVerifiedFramePresentation({ ...first, callbackReceived: false }), false);
  assert.equal(isVerifiedFramePresentation({ ...first, presentedFrames: 0 }), false);
  assert.equal(isVerifiedFramePresentation({ ...first, presentedFrames: 1 }, 1, 2.5), false);
  assert.equal(isVerifiedFramePresentation({ ...first, presentedFrames: 2, mediaTime: 2.6 }, 1, 2.5), false);
  assert.equal(isVerifiedFramePresentation({ ...first, presentedFrames: 2, mediaTime: 2.8 }, 1, 2.5), true);
});


test("samples visual analysis frames evenly across the full extended playback window", () => {
  const frames = Array.from({ length: 60 }, (_, index) => ({ timeSeconds: index * 10, sha256: String(index) }));
  const selected = selectFramesForAnalysis([{ videoUrl: "https://www.youtube.com/watch?v=abcDEF12345", videoTitle: "Long race", frames }], 6);
  assert.equal(selected.length, 6);
  assert.deepEqual(selected.map(frame => frame.timeSeconds), [0, 120, 240, 350, 470, 590]);
});
test("requires a research topic or a supported direct video URL", async () => {
  await assert.rejects(runVideoResearchSession({ context: { newPage() {} } }), /Enter a racing-game topic/);
  await assert.rejects(runVideoResearchSession({ context: { newPage() {} }, targetUrl: "https://example.com" }), /supported public YouTube, Twitch or Vimeo/);
});

test("checks the public network policy before opening a direct video page", async () => {
  let opened = false;
  await assert.rejects(runVideoResearchSession({
    context: { async newPage() { opened = true; } },
    targetUrl: "https://www.youtube.com/watch?v=abcDEF12345",
    validateUrl: () => { throw new Error("blocked public URL"); },
    assertPublicResolution: async () => {}
  }), /blocked public URL/);
  assert.equal(opened, false);
});

test("runs the full public YouTube metadata, caption and frame evidence pipeline without a paid model", async () => {
  const targetUrl = "https://www.youtube.com/watch?v=abcDEF12345";
  const playerResponse = {
    videoDetails: { title: "Asphalt hypercar race", author: "Racing channel", lengthSeconds: "120", viewCount: "9000", shortDescription: "Public gameplay footage" },
    microformat: { playerMicroformatRenderer: { category: "Gaming", publishDate: "2026-01-01" } },
    captions: { playerCaptionsTracklistRenderer: { captionTracks: [{ languageCode: "en", name: { simpleText: "English" }, baseUrl: "https://www.youtube.com/api/timedtext?v=abcDEF12345" }] } }
  };
  const signals = {
    title: "Asphalt hypercar race",
    description: "Public gameplay footage",
    image: "https://i.ytimg.com/vi/abcDEF12345/hqdefault.jpg",
    siteName: "YouTube",
    playerResponse,
    tracks: [],
    bodyText: "Public racing gameplay video",
    videoState: { duration: 120, currentTime: 0, readyState: 4, paused: true }
  };
  let currentTime = 0;
  let playing = false;
  let presentedFrames = 0;
  const frame = {
    locator() {
      return {
        first() { return this; },
        async count() { return 1; },
        async evaluate(_fn, action) {
          if (action === "start") { playing = true; return true; }
          if (action === "frame") {
            presentedFrames += 1;
            return { callbackReceived: true, presentedFrames, mediaTime: currentTime };
          }
          if (action === "pause") { playing = false; return; }
          return { duration: 120, currentTime, readyState: 4, networkState: 1, seekableCount: 1, paused: !playing, width: 1280, height: 720, presentedFrames };
        },
        async boundingBox() { return { x: 100, y: 100, width: 640, height: 360 }; }
      };
    }
  };
  let pageReads = 0;
  const videoPage = {
    url() { return targetUrl; },
    async goto() { return { status: () => 200 }; },
    async waitForTimeout(ms) { if (playing) currentTime += Number(ms || 0) / 1000; },
    async evaluate(fn) {
      if (String(fn).includes("window.innerWidth")) return { width: 1280, height: 720 };
      pageReads++;
      // Simulate YouTube's delayed client-side player hydration after DOMContentLoaded.
      return pageReads < 3 ? { ...signals, title: "YouTube", playerResponse: null, videoState: null } : signals;
    },
    async screenshot() { return Buffer.concat([Buffer.from([0xff,0xd8,0xff,0xc0,0x00,0x11,0x08,0x02,0xd0,0x05,0x00,0x03,0x01,0x11,0x00,0x02,0x11,0x00,0x03,0x11,0x00]),Buffer.alloc(480,0x11),Buffer.from([0xff,0xd9])]); },
    frames() { return [frame]; },
    async close() {}
  };
  const captionPage = {
    async route(_pattern, handler) {
      await handler({
        request: () => ({ url: () => "https://www.youtube.com/api/timedtext?v=abcDEF12345" }),
        async continue() {},
        async abort() { throw new Error("The trusted YouTube caption request should not be aborted."); }
      });
    },
    url() { return "https://www.youtube.com/api/timedtext?v=abcDEF12345"; },
    async goto() {
      return {
        ok: () => true,
        headers: () => ({ "content-type": "text/xml" }),
        async text() { return '<transcript><text start="1.0" dur="2.0">Brake before the apex</text></transcript>'; }
      };
    },
    async close() {}
  };
  const pages = [videoPage, captionPage];
  const context = { async newPage() { return pages.shift(); } };
  const result = await runVideoResearchSession({
    context,
    targetUrl,
    maxVideos: 1,
    watchSeconds: 60,
    validateUrl: value => new URL(value),
    assertPublicResolution: async () => {},
    blockWebSockets: () => {},
    env: {},
    discover: async () => ({ pages: [{ url: targetUrl, discoveredLinks: [] }], limits: { pagesVisited: 1 } })
  });
  assert.equal(result.videos.length, 1);
  assert.ok(pageReads >= 3, "the session waits for delayed YouTube player hydration");
  assert.equal(result.videos[0].title, "Asphalt hypercar race");
  assert.equal(result.videos[0].transcriptStatus, "available");
  assert.equal(result.transcripts[0].text, "Brake before the apex");
  assert.equal(result.transcripts[0].sha256, createHash("sha256").update("Brake before the apex", "utf8").digest("hex"));
  assert.equal(result.frameEvidence[0].frameCount, 6);
  assert.equal(result.frameEvidence[0].frames.length, 6);
  assert.ok(result.frameEvidence[0].frames.every(item => /^[a-f0-9]{64}$/.test(item.sha256)));
  assert.equal(result.evidenceManifest.hashAlgorithm, "sha256");
  assert.equal(result.evidenceManifest.items.length, 8);
  assert.ok(result.evidenceManifest.items.every(item => /^[a-f0-9]{64}$/.test(item.sha256)));
  assert.equal(result.evidenceManifest.items.filter(item => item.type === "video_frame").length, 6);
  assert.equal(result.analysis.status, "not_configured");
  assert.equal(result.product, "ASTRION E.V.O. Video Intelligence Engine (VIE)");
  assert.equal(result.videoIntelligence.visualFramesCaptured, 6);
  assert.equal(result.videoIntelligence.continuousPlaybackVerified, false);
  assert.equal(result.videoIntelligence.playbackObserved, true);
  assert.equal(result.videoIntelligence.playbackSecondsObserved, 60);
  assert.equal(result.videos[0].playbackObservation.frameIntervalSeconds, 12);
  assert.equal(result.videos[0].playbackObservation.playbackWindowRequestedSeconds, 60);
  assert.equal(result.videos[0].playbackObservation.status, "playback_observed");
  assert.equal(result.videoIntelligence.audioEvidence, "captions_or_subtitles");
  assert.equal(result.tasks.length, 0);
});

test("discovers a public Twitch channel without assuming that it has a playable VOD", async () => {
  const targetUrl = "https://www.twitch.tv/trackmania";
  const frame = { locator() { return { first() { return this; }, async count() { return 0; } }; } };
  const page = {
    url() { return targetUrl; },
    async goto() { return { status: () => 200 }; },
    async waitForTimeout() {},
    async evaluate() {
      return { title: "Trackmania - Twitch", description: "Official racing-game channel", image: "", siteName: "Twitch", playerResponse: null, tracks: [], bodyText: "Trackmania official channel", videoState: null };
    },
    frames() { return [frame]; },
    async close() {}
  };
  const result = await runVideoResearchSession({
    context: { async newPage() { return page; } },
    targetUrl,
    validateUrl: value => new URL(value),
    assertPublicResolution: async () => {},
    blockWebSockets: () => {},
    env: {},
    discover: async () => ({ pages: [{ url: targetUrl, discoveredLinks: [] }], limits: { pagesVisited: 1 } })
  });
  assert.equal(result.videos.length, 1);
  assert.equal(result.videos[0].platform, "twitch");
  assert.equal(result.videos[0].kind, "channel");
  assert.equal(result.videos[0].channel, "trackmania");
  assert.equal(result.videos[0].title, "Trackmania - Twitch");
  assert.equal(result.analysis.status, "insufficient_media");
});

test("stops on YouTube verification challenge without attempting playback", async () => {
  const targetUrl = "https://www.youtube.com/watch?v=abcDEF12345";
  const makePage = url => ({
    url() { return url; },
    async goto(nextUrl) { url = nextUrl; return { status: () => 200 }; },
    async waitForTimeout() {},
    async evaluate() {
      return {
        title: "YouTube",
        description: "",
        image: "",
        siteName: "YouTube",
        playerResponse: { videoDetails: { title: "Public racing video" } },
        tracks: [],
        bodyText: "Sign in to confirm you're not a bot",
        playerErrorText: "",
        videoState: { duration: 120, currentTime: 1, readyState: 4, paused: false, videoWidth: 1280, videoHeight: 720 }
      };
    },
    frames() { return []; },
    async close() {}
  });
  const pages = [makePage(targetUrl), makePage("about:blank")];
  const result = await runVideoResearchSession({
    context: { async newPage() { return pages.shift(); } },
    targetUrl,
    maxVideos: 1,
    validateUrl: value => new URL(value),
    assertPublicResolution: async () => {},
    blockWebSockets: () => {},
    env: { ASTRION_GEMINI_API_KEY: "test-key", ASTRION_GEMINI_FREE_TIER_CONFIRMED: "true" },
    fetchImpl: async endpoint => {
      assert.match(endpoint, /generativelanguage\.googleapis\.com/);
      return {
        ok: true,
        async json() {
          return {
            modelVersion: "gemini-test",
            candidates: [{ content: { parts: [{ text: JSON.stringify({
              title: "Public racing video",
              summary: "A racing car approaches and exits a corner.",
              keyMoments: [{ timestamp: "00:00:12", observation: "The car turns into a corner.", category: "action" }],
              scenes: [{ start: "00:00:00", end: "00:00:30", description: "A race track." }],
              spokenContent: [{ timestamp: "00:00:15", text: "Brake before turn-in.", speaker: "Narrator" }],
              notableDetails: ["A racing car is visible."],
              limitations: ["Timestamps are approximate."]
            }) }] } }],
            usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 50, totalTokenCount: 150 }
          };
        }
      };
    },
    discover: async () => ({ pages: [{ url: targetUrl, discoveredLinks: [] }], limits: { pagesVisited: 1 } })
  });
  assert.equal(result.videos.length, 1);
  assert.equal(result.videos[0].accessStatus, "platform_verification_required");
  assert.equal(result.videos[0].frameCaptureStatus, "blocked_by_platform_challenge");
  assert.equal(result.videos[0].playbackObservation, undefined);
  assert.equal(result.videoIntelligence.playbackObserved, false);
  assert.equal(result.videoIntelligence.visualFramesCaptured, 0);
  assert.equal(result.geminiVideoAnalysis.status, "analyzed");
  assert.equal(result.geminiVideoAnalysis.analysis.keyMoments[0].timestamp, "00:00:12");
  assert.equal(result.videoIntelligence.directVideoAnalysisStatus, "analyzed");
  assert.equal(result.videoIntelligence.directVideoAnalysisKeyMoments, 1);
  assert.equal(result.geminiVideoAnalysis.verification.independentVisualVerification, false);
  assert.equal(result.analysis.status, "insufficient_media");
  assert.match(result.errors[0].error, /did not bypass the challenge/);
});

test("marks incomplete YouTube metadata without claiming playback or frame evidence", async () => {
  const targetUrl = "https://www.youtube.com/watch?v=abcDEF12345";
  const page = {
    url() { return targetUrl; },
    async goto() { return { status: () => 200 }; },
    async waitForTimeout() {},
    async evaluate() {
      return {
        title: "",
        description: "",
        image: "",
        siteName: "YouTube",
        playerResponse: null,
        tracks: [],
        bodyText: "Watch this video",
        playerErrorText: "",
        videoState: null
      };
    },
    frames() { return []; },
    async close() {}
  };
  const result = await runVideoResearchSession({
    context: { async newPage() { return page; } },
    targetUrl,
    maxVideos: 1,
    validateUrl: value => new URL(value),
    assertPublicResolution: async () => {},
    blockWebSockets: () => {},
    env: {},
    discover: async () => ({ pages: [{ url: targetUrl, discoveredLinks: [] }], limits: { pagesVisited: 1 } })
  });
  assert.equal(result.videos.length, 1);
  assert.equal(result.videos[0].accessStatus, "metadata_incomplete");
  assert.equal(result.videos[0].metadataStatus, "player_metadata_unavailable");
  assert.equal(result.videos[0].playbackObservation, undefined);
  assert.equal(result.videoIntelligence.playbackObserved, false);
  assert.equal(result.videoIntelligence.visualFramesCaptured, 0);
  assert.equal(result.analysis.status, "insufficient_media");
});

test("caption redirects stay within supported video platform domains", () => {
  assert.equal(isAllowedCaptionRedirect("www.youtube.com", "youtube.com"), true);
  assert.equal(isAllowedCaptionRedirect("youtube.com", "www.youtube.com"), true);
  assert.equal(isAllowedCaptionRedirect("youtube.com", "googlevideo.com"), false);
  assert.equal(isAllowedCaptionRedirect("www.twitch.tv", "static-cdn.jtvnw.net"), true);
  assert.equal(isAllowedCaptionRedirect("clips.twitch.tv", "usher.ttvnw.net"), true);
  assert.equal(isAllowedCaptionRedirect("player.vimeo.com", "vimeo.com"), true);
  assert.equal(isAllowedCaptionRedirect("vimeo.com", "player.vimeo.com"), true);
  assert.equal(isAllowedCaptionRedirect("vimeo.com", "vimeocdn.com"), false);
  assert.equal(isAllowedCaptionRedirect("media.example.org", "media.example.org"), false);
  assert.equal(isAllowedCaptionRedirect("media.example.org", "evil.example.org"), false);
});


test("bounds multi-video research to five selected videos without changing the six-frame session cap", () => {
  assert.equal(normalizeVideoResearchLimit(1), 1);
  assert.equal(normalizeVideoResearchLimit(2), 2);
  assert.equal(normalizeVideoResearchLimit(5), 5);
  assert.equal(normalizeVideoResearchLimit(6), 5);
  assert.equal(normalizeVideoResearchLimit(99), 5);
  assert.equal(normalizeVideoResearchLimit(0), 5);
  assert.equal(normalizeVideoResearchLimit("invalid"), 5);
});


test("allocates at least two evidence frames to each of up to five videos", () => {
  for (const count of [1, 2, 5]) {
    let remaining = 10;
    const allocations = [];
    for (let videosLeft = count; videosLeft > 0; videosLeft--) {
      const budget = allocateVideoFrameBudget(remaining, videosLeft);
      allocations.push(budget);
      remaining -= budget;
    }
    assert.ok(allocations.every(value => value >= 2 && value <= 6));
    assert.ok(allocations.reduce((sum, value) => sum + value, 0) <= 10);
  }
  let remaining = 10;
  const fiveVideoAllocations = [];
  for (let videosLeft = 5; videosLeft > 0; videosLeft--) {
    const budget = allocateVideoFrameBudget(remaining, videosLeft);
    fiveVideoAllocations.push(budget);
    remaining -= budget;
  }
  assert.deepEqual(fiveVideoAllocations, [2, 2, 2, 2, 2]);
  assert.equal(allocateVideoFrameBudget(0, 5), 0);
  assert.equal(allocateVideoFrameBudget(10, 0), 0);
});

test("selects a representative analysis subset across videos instead of over-sampling the first video", () => {
  const frameSets = Array.from({ length: 5 }, (_, videoIndex) => ({
    videoUrl: `https://www.youtube.com/watch?v=video${videoIndex}`,
    videoTitle: `Video ${videoIndex}`,
    frames: [0, 1].map(frameIndex => ({ timeSeconds: frameIndex * 5, sha256: String(videoIndex) + String(frameIndex) }))
  }));
  const selected = selectFramesForAnalysis(frameSets, 6);
  assert.equal(selected.length, 6);
  assert.deepEqual(selected.slice(0, 5).map(frame => frame.videoTitle), ["Video 0", "Video 1", "Video 2", "Video 3", "Video 4"]);
  assert.equal(selected[5].videoTitle, "Video 0");
});


async function runMockedTwitchPlayback(targetUrl, expectedKind, frameSignalMode = "callback") {
  let currentTime = 0;
  let playing = false;
  let presentedFrames = 0;
  const videoFrame = {
    async evaluate() {
      return {
        tracks: [],
        videoState: {
          duration: 90, currentTime, readyState: 4, paused: !playing,
          videoWidth: 1280, videoHeight: 720
        }
      };
    },
    locator() {
      return {
        first() { return this; },
        async count() { return 1; },
        async evaluate(_fn, action) {
          if (action === "start") {
            playing = true;
            return true;
          }
          if (action === "frame") {
            presentedFrames += 1;
            return frameSignalMode === "callback" ? { callbackReceived: true, presentedFrames, mediaTime: currentTime } : null;
          }
          if (action === "pause") {
            playing = false;
            return;
          }
          return {
            duration: 90, currentTime, readyState: 4, networkState: 1,
            seekableCount: 1, paused: !playing, width: 1280, height: 720,
            presentedFrames: frameSignalMode === "time-progress" ? 0 : presentedFrames
          };
        },
        async boundingBox() { return { x: 100, y: 100, width: 640, height: 360 }; }
      };
    }
  };
  const page = {
    url() { return targetUrl; },
    async goto() { return { status: () => 200 }; },
    async waitForTimeout(ms) {
      if (playing) currentTime += Number(ms || 0) / 1000;
    },
    async evaluate(fn) {
      if (String(fn).includes("window.innerWidth")) return { width: 1280, height: 720 };
      return {
        title: expectedKind === "vod" ? "Public Twitch VOD" : "Public Twitch clip",
        description: "Public racing gameplay",
        image: "",
        siteName: "Twitch",
        playerResponse: null,
        tracks: [],
        bodyText: "Public Twitch video player",
        playerErrorText: "",
        videoState: {
          duration: 90, currentTime, readyState: 4, paused: !playing,
          networkState: 1, videoWidth: 1280, videoHeight: 720,
          seekableCount: 1, bufferedCount: 1
        }
      };
    },
    async screenshot() { return Buffer.concat([Buffer.from([0xff,0xd8,0xff,0xc0,0x00,0x11,0x08,0x02,0xd0,0x05,0x00,0x03,0x01,0x11,0x00,0x02,0x11,0x00,0x03,0x11,0x00]),Buffer.alloc(480,0x11),Buffer.from([0xff,0xd9])]); },
    frames() {
      return [
        { locator() { return { first() { return this; }, async count() { return 0; } }; } },
        videoFrame
      ];
    },
    async close() {}
  };
  const result = await runVideoResearchSession({
    context: { async newPage() { return page; } },
    targetUrl,
    maxVideos: 1,
    watchSeconds: 5,
    validateUrl: value => new URL(value),
    assertPublicResolution: async () => {},
    blockWebSockets: () => {},
    env: {},
    discover: async () => ({ pages: [{ url: targetUrl, discoveredLinks: [] }], limits: { pagesVisited: 1 } })
  });
  assert.equal(result.videos.length, 1);
  assert.equal(result.videos[0].platform, "twitch");
  assert.equal(result.videos[0].kind, expectedKind);
  assert.equal(result.videos[0].title, expectedKind === "vod" ? "Public Twitch VOD" : "Public Twitch clip");
  assert.equal(result.videos[0].playbackObservation.status, "playback_observed");
  assert.ok(result.videos[0].playbackObservation.advancedSeconds > 0);
  assert.ok(result.videos[0].frameTimestamps.length >= 2);
  assert.ok(result.videos[0].frameTimestamps.every(Number.isFinite));
  assert.equal(result.videoIntelligence.playbackObserved, true);
  assert.ok(result.videoIntelligence.playbackSecondsObserved > 0);
  assert.ok(result.videoIntelligence.visualFramesCaptured >= 2);
  assert.equal(result.analysis.status, "not_configured");
  assert.equal(result.videoIntelligence.frameAnalysisStatus, "not_configured");
  assert.equal(result.tasks.length, 0);
}

test("plays a public Twitch VOD and captures verified decoded frames", async () => {
  await runMockedTwitchPlayback("https://www.twitch.tv/videos/123456789", "vod");
});

test("falls back to newly decoded frame counters when requestVideoFrameCallback is unavailable", async () => {
  await runMockedTwitchPlayback("https://www.twitch.tv/videos/123456789", "vod", "counter");
});

test("falls back to advancing media time and decoded dimensions when frame counters are unavailable", async () => {
  await runMockedTwitchPlayback("https://www.twitch.tv/videos/123456789", "vod", "time-progress");
});

test("plays a public Twitch clip and captures verified decoded frames", async () => {
  await runMockedTwitchPlayback("https://clips.twitch.tv/ExampleClipSlug", "clip");
});


test("finds YouTube metadata and decoded playback in a nested player frame", async () => {
  const targetUrl = "https://www.youtube.com/watch?v=abcDEF12345";
  const playerResponse = { videoDetails: { title: "Nested-frame racing video", lengthSeconds: "90" } };
  const makeFrame = (signals = null) => ({
    locator() { return { first() { return this; }, async count() { return 0; } }; },
    async evaluate() { return signals; }
  });
  const placeholder = makeFrame({
    title: "YouTube placeholder",
    playerResponse: null,
    bodyText: "",
    tracks: [],
    videoState: { duration: 0, currentTime: 0, readyState: 0, paused: true, videoWidth: 0, videoHeight: 0 }
  });
  const decodedPlayer = makeFrame({
    title: "Nested-frame racing video",
    playerResponse,
    bodyText: "Public racing video",
    tracks: [],
    videoState: { duration: 90, currentTime: 3, readyState: 4, paused: false, videoWidth: 1280, videoHeight: 720 }
  });
  const mainFrame = makeFrame(null);
  const page = {
    url() { return targetUrl; },
    async goto() { return { status: () => 200 }; },
    async waitForTimeout() {},
    async evaluate() {
      return {
        title: "YouTube", description: "", image: "", siteName: "YouTube",
        playerResponse: null, tracks: [], bodyText: "Public video page",
        playerErrorText: "", videoState: null
      };
    },
    frames() { return [mainFrame, placeholder, decodedPlayer]; },
    async close() {}
  };
  const result = await runVideoResearchSession({
    context: { async newPage() { return page; } },
    targetUrl,
    maxVideos: 1,
    validateUrl: value => new URL(value),
    assertPublicResolution: async () => {},
    blockWebSockets: () => {},
    env: {},
    discover: async () => ({ pages: [{ url: targetUrl, discoveredLinks: [] }], limits: { pagesVisited: 1 } })
  });
  assert.equal(result.videos.length, 1);
  assert.equal(result.videos[0].title, "Nested-frame racing video");
  assert.equal(result.videos[0].durationSeconds, 90);
  assert.equal(result.videos[0].playbackState.readyState, 4);
  assert.equal(result.videos[0].accessStatus, "accessible");
  assert.equal(result.videos[0].metadataStatus, undefined);
  assert.equal(result.videos[0].frameCaptureStatus, "no_decoded_frames");
});


test("preserves explicit camera provenance in VIE lecture frame entries", () => {
  const makeLecture = cameraView => buildFrameLecture({
    videos: [{ url: "https://www.youtube.com/watch?v=sample123", title: "Sample" }],
    frames: [{
      videoUrl: "https://www.youtube.com/watch?v=sample123",
      videoTitle: "Camera angle: front",
      timeSeconds: 12,
      width: 1280,
      height: 720,
      sha256: "a".repeat(64),
      ...(cameraView === undefined ? {} : { cameraView })
    }],
    analysis: {
      status: "analyzed",
      mode: "frames_only_ollama",
      analysis: { visualObservations: ["A red vehicle is visible."] }
    }
  });
  const supportedViews = [
    "onboard", "chase", "trackside", "pit", "studio",
    "gameplay_chase", "front", "front_three_quarter", "side",
    "opposite_side", "rear_three_quarter", "rear", "top"
  ];
  for (const cameraView of supportedViews) {
    const lecture = makeLecture(cameraView);
    assert.equal(lecture.entries[0].cameraView, cameraView);
    assert.equal(lecture.timeline[0].cameraView, cameraView);
  }
  assert.equal(makeLecture(undefined).entries[0].cameraView, "unknown");
  assert.equal(makeLecture("front-ish").entries[0].cameraView, "unknown");
  assert.equal(makeLecture("UNKNOWN").entries[0].cameraView, "unknown");
});
