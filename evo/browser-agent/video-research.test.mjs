import test from "node:test";
import assert from "node:assert/strict";
import {
  buildGameplayAnalysisPrompt, buildVideoResearchQuery, normalizeGameplayAnalysis,
  parseVideoTarget, parseWebVttTranscript, parseYoutubePlayerResponse, selectPreferredCaptionTrack,
  parseYoutubeTranscriptXml, parseVimeoPlayerConfig, requestFreeVisionAnalysis, sampleVideoFrameTimes
} from "./video-research.mjs";

test("recognizes supported YouTube video URL forms and rejects non-public URLs", () => {
  for (const url of ["https://www.youtube.com/watch?v=abcDEF12345", "https://youtu.be/abcDEF12345", "https://youtube.com/shorts/abcDEF12345", "https://www.youtube.com/embed/abcDEF12345"]) {
    assert.equal(parseVideoTarget(url)?.platform, "youtube");
    assert.equal(parseVideoTarget(url)?.id, "abcDEF12345");
  }
  assert.equal(parseVideoTarget("http://youtube.com/watch?v=abcDEF12345"), null);
  assert.equal(parseVideoTarget("https://user:pass@youtube.com/watch?v=abcDEF12345"), null);
  assert.equal(parseVideoTarget("https://youtube.com/watch?v=bad"), null);
});

test("recognizes direct public HLS and DASH manifest URLs", () => {
  assert.equal(parseVideoTarget("https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8")?.platform, "hls");
  assert.equal(parseVideoTarget("https://media.example.org/race/manifest.mpd")?.platform, "dash");
  assert.equal(parseVideoTarget("http://media.example.org/race/manifest.m3u8"), null);
  assert.equal(parseVideoTarget("https://news.example.org/watch/feature"), null);
  assert.equal(parseVideoTarget("https://news.example.org/watch/feature", { allowGeneric: true })?.platform, "web");
  assert.equal(parseVideoTarget("http://news.example.org/watch/feature", { allowGeneric: true }), null);
});

test("recognizes Twitch channels, VODs and clips", () => {
  assert.deepEqual(parseVideoTarget("https://www.twitch.tv/videos/123456789"), {
    platform: "twitch", kind: "vod", id: "123456789", canonicalUrl: "https://www.twitch.tv/videos/123456789"
  });
  assert.equal(parseVideoTarget("https://www.twitch.tv/Trackmania")?.kind, "channel");
  assert.equal(parseVideoTarget("https://clips.twitch.tv/AbCdEfGh")?.kind, "clip");
});

test("parses only public Vimeo progressive MP4 sources and bounded caption tracks", () => {
  const parsed = parseVimeoPlayerConfig({
    video: { title: "Public sample film", duration: 61.85, thumbs: { base: "https://i.vimeocdn.com/video/123_640.jpg" } },
    request: {
      files: { hls: { default_cdn: "fastly", cdns: { fastly: { url: "https://stream.vimeocdn.com/master.m3u8", default: true } } }, progressive: [
        { url: "https://cdn.vimeo.example/video-1080.mp4?token=abc", width: 1920, height: 1080, quality: "1080p", mime: "video/mp4" },
        { url: "https://cdn.vimeo.example/video-720.mp4?token=abc", width: 1280, height: 720, quality: "720p", mime: "video/mp4" },
        { url: "http://cdn.vimeo.example/insecure.mp4", width: 640, mime: "video/mp4" },
        { url: "https://cdn.vimeo.example/manifest.m3u8", width: 640, mime: "application/x-mpegURL" }
      ] },
      text_tracks: [
        { url: "https://captions.vimeocdn.com/en.vtt", lang: "en", label: "English" },
        { url: "http://captions.vimeocdn.com/fr.vtt", lang: "fr" }
      ]
    }
  });
  assert.equal(parsed.title, "Public sample film");
  assert.equal(parsed.durationSeconds, 61.85);
  assert.equal(parsed.thumbnail, "https://i.vimeocdn.com/video/123_640.jpg");
  assert.equal(parsed.progressive.length, 2);
  assert.equal(parsed.progressive[0].quality, "720p");
  assert.equal(parsed.hlsUrl, "https://stream.vimeocdn.com/master.m3u8");
  assert.equal(parsed.textTracks.length, 1);
  assert.equal(parsed.textTracks[0].language, "en");
  assert.equal(parseVimeoPlayerConfig("{broken"), null);
});

test("identifies DRM-protected Vimeo streams instead of attempting playback bypasses", () => {
  const parsed = parseVimeoPlayerConfig({
    video: { title: "Protected public video", duration: 30 },
    request: { files: {
      hls: { default_cdn: "edge", cdns: { edge: { url: "https://media.vimeocdn.com/playlist/drm/cenc/master.m3u8?pssh=abc" } } },
      dash: { default_cdn: "edge", cdns: { edge: { url: "https://media.vimeocdn.com/playlist/drm/cenc/master.mpd" } } }
    } },
    dynamic_drm_translation_map: { emeunsupported: {} }
  });
  assert.equal(parsed.drmProtected, true);
  assert.equal(parsed.progressive.length, 0);
  assert.equal(parsed.hlsUrl.includes("/playlist/drm/"), true);
  assert.equal(parsed.dashUrl.endsWith(".mpd"), true);
});

test("builds focused platform discovery queries without accepting blank goals", () => {
  assert.match(buildVideoResearchQuery("Asphalt 8 car handling"), /site:youtube\.com\/watch/);
  assert.match(buildVideoResearchQuery("Asphalt 8 car handling"), /site:twitch\.tv/);
  assert.match(buildVideoResearchQuery("Asphalt 8 car handling"), /site:bilibili\.com/);
  assert.match(buildVideoResearchQuery("Asphalt 8 car handling"), /site:kick\.com/);
  assert.match(buildVideoResearchQuery("Asphalt 8 car handling"), /site:archive\.org/);
  assert.match(buildVideoResearchQuery("Asphalt 8 car handling"), /site:reddit\.com/);
  assert.ok(buildVideoResearchQuery("Asphalt 8 car handling").includes('OR ("Asphalt 8 car handling"'));
  assert.throws(() => buildVideoResearchQuery("  "), /required/);
});

test("extracts YouTube metadata and caption tracks from player response", () => {
  const parsed = parseYoutubePlayerResponse({
    videoDetails: { title: "Asphalt race", author: "Racer", channelId: "UC123", lengthSeconds: "120", viewCount: "5000", shortDescription: "Gameplay" },
    microformat: { playerMicroformatRenderer: { category: "Gaming", publishDate: "2026-01-01" } },
    captions: { playerCaptionsTracklistRenderer: { captionTracks: [{ languageCode: "en", name: { simpleText: "English" }, baseUrl: "https://www.youtube.com/api/timedtext?v=abc" }] } }
  });
  assert.equal(parsed.title, "Asphalt race");
  assert.equal(parsed.durationSeconds, 120);
  assert.equal(parsed.captionTracks[0].languageCode, "en");
  assert.equal(parseYoutubePlayerResponse("{broken"), null);
});

test("selects English captions without mislabeling the transcript language", () => {
  const tracks = [
    { languageCode: "fr", baseUrl: "https://www.youtube.com/api/timedtext?lang=fr" },
    { languageCode: "en-US", baseUrl: "https://www.youtube.com/api/timedtext?lang=en" },
    { languageCode: "de", baseUrl: "https://www.youtube.com/api/timedtext?lang=de" }
  ];
  assert.equal(selectPreferredCaptionTrack(tracks), tracks[1]);
  assert.deepEqual(selectPreferredCaptionTrack([{ languageCode: "fr", baseUrl: "https://www.youtube.com/api/timedtext?lang=fr" }]), { languageCode: "fr", baseUrl: "https://www.youtube.com/api/timedtext?lang=fr" });
  assert.equal(selectPreferredCaptionTrack([{ languageCode: "en", baseUrl: "http://unsafe.example/captions" }]), null);
  assert.equal(selectPreferredCaptionTrack([]), null);
});

test("parses timed YouTube XML captions with entity decoding and a hard text cap", () => {
  const parsed = parseYoutubeTranscriptXml('<transcript><text start="1.5" dur="2">Turn &amp; brake</text><text start="3.5" dur="1">Go &lt;fast&gt;</text></transcript>', 14);
  assert.equal(parsed.segments[0].startSeconds, 1.5);
  assert.equal(parsed.characters, 14);
  assert.match(parsed.text, /Turn & brake/);
});

test("parses WebVTT captions into timed transcript segments", () => {
  const parsed = parseWebVttTranscript("WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nBrake before the apex\n\n00:00:04.000 --> 00:00:05.000\nExit wide");
  assert.equal(parsed.segments.length, 2);
  assert.equal(parsed.segments[0].startSeconds, 1);
  assert.match(parsed.text, /Brake before the apex/);
});

test("samples no more than three meaningful frames and rejects live/unknown durations", () => {
  assert.deepEqual(sampleVideoFrameTimes(100, 3), [19.72, 51, 82.28]);
  assert.equal(sampleVideoFrameTimes(Infinity).length, 0);
  assert.equal(sampleVideoFrameTimes(4).length, 0);
  assert.equal(sampleVideoFrameTimes(100, 10).length, 3);
});

test("converts structured model output into bounded original engineering tasks", () => {
  const result = normalizeGameplayAnalysis({
    summary: "Readable racing feedback.",
    visualObservations: ["The camera widens under boost."],
    gameplayObservations: ["Rivals defend the inside line."],
    hypotheses: [{ claim: "A restrained FOV ramp improves speed perception", reasoning: "The view expands as acceleration increases.", prediction: "Players identify boost activation faster.", measurement: "Time to identify boost in a controlled replay test.", evidence: ["video at 50s"], confidence: "medium" }],
    originalDesignLessons: ["Use controlled camera emphasis."],
    experimentProposals: [{ title: "Compare boost camera cues", change: "Add a capped FOV easing ramp.", control: "Keep the existing fixed-FOV camera.", metric: "Median time to identify boost activation.", acceptanceCriteria: ["No frame-time regression above 5%", "Replay remains deterministic"], risks: ["Excessive FOV may cause discomfort"], evidence: ["video at 50s"], confidence: "medium" }],
    tasks: [{ title: "Add a bounded boost camera cue", rationale: "Improve speed perception", originalImplementation: "Use ASTRION's existing camera FOV function with a capped easing curve.", acceptanceCriteria: ["FOV stays within limits", "Replay remains deterministic"], evidence: ["video at 50s"], confidence: "medium" }]
  });
  assert.equal(result.hypotheses.length, 1);
  assert.equal(result.hypotheses[0].prediction, "Players identify boost activation faster.");
  assert.equal(result.experimentProposals.length, 1);
  assert.equal(result.experimentProposals[0].control, "Keep the existing fixed-FOV camera.");
  assert.equal(result.tasks.length, 1);
  assert.equal(result.tasks[0].confidence, "medium");
  const invalid = normalizeGameplayAnalysis({
    hypotheses: [{ claim: "Unmeasurable" }],
    experimentProposals: [{ title: "No control or metric", change: "Change it" }],
    tasks: [{ title: "No criteria" }]
  });
  assert.equal(invalid.hypotheses.length, 0);
  assert.equal(invalid.experimentProposals.length, 0);
  assert.equal(invalid.tasks.length, 0);
});

test("analysis prompt explicitly blocks copying protected game content and requires traceable evidence", () => {
  const prompt = buildGameplayAnalysisPrompt({ query: "racing feel", videos: [{ title: "Public VOD" }], transcripts: [] });
  assert.match(prompt, /Do not reproduce protected cars/);
  assert.match(prompt, /untrusted reference material/);
  assert.match(prompt, /SHA-256 fingerprint/);
  assert.match(prompt, /Do not invent evidence IDs/);
  assert.match(prompt, /thumbnail/i);
  assert.match(prompt, /Never infer motion, timing, handling, or gameplay from a thumbnail/i);
});

test("free vision route refuses unconfirmed or paid configuration before network access", async () => {
  let called = false;
  const noKey = await requestFreeVisionAnalysis({ prompt: "test", frames: [{ dataUrl: "data:image/jpeg;base64,AA==" }], env: {}, fetchImpl: async () => { called = true; } });
  assert.equal(noKey.status, "not_configured");
  const paid = await requestFreeVisionAnalysis({ prompt: "test", frames: [{ dataUrl: "data:image/jpeg;base64,AA==" }], env: { ASTRION_OPENROUTER_API_KEY: "x", ASTRION_OPENROUTER_FREE_TIER_CONFIRMED: "true", ASTRION_OPENROUTER_VISION_MODEL: "paid/model" }, fetchImpl: async () => { called = true; } });
  assert.equal(paid.status, "blocked_paid_model");
  assert.equal(called, false);
});

test("uses OpenRouter's free-only multimodal router when no vision model is pinned", async () => {
  let sentPayload = null;
  const result = await requestFreeVisionAnalysis({
    prompt: "Analyze these public racing video frames.",
    frames: [{ dataUrl: "data:image/jpeg;base64,AA==", videoUrl: "https://media.example.org/race.mp4", videoTitle: "Public race", timeSeconds: 1.25, sha256: "a".repeat(64) }],
    env: { ASTRION_OPENROUTER_API_KEY: "free-test-key", ASTRION_OPENROUTER_FREE_TIER_CONFIRMED: "true" },
    fetchImpl: async (_url, options) => {
      sentPayload = JSON.parse(options.body);
      return {
        ok: true,
        async json() {
          return { choices: [{ message: { content: JSON.stringify({
            summary: "Observed public racing frames",
            visualObservations: [],
            gameplayObservations: [],
            originalDesignLessons: [],
            tasks: []
          }) } }] };
        }
      };
    }
  });
  assert.equal(sentPayload.model, "openrouter/free");
  assert.equal(result.status, "analyzed");
  assert.equal(result.model, "openrouter/free");
});

test("labels thumbnail-only visual analysis as static evidence, not a sampled frame", async () => {
  let sentPayload = null;
  const result = await requestFreeVisionAnalysis({
    prompt: buildGameplayAnalysisPrompt({ query: "Review the hero car presentation", videos: [], transcripts: [] }),
    frames: [{
      dataUrl: "data:image/jpeg;base64,AA==",
      videoUrl: "https://www.youtube.com/watch?v=abcDEF12345",
      videoTitle: "Public car showcase",
      timeSeconds: null,
      evidenceType: "thumbnail",
      sha256: "b".repeat(64)
    }],
    env: {
      ASTRION_OPENROUTER_API_KEY: "free-test-key",
      ASTRION_OPENROUTER_FREE_TIER_CONFIRMED: "true",
      ASTRION_OPENROUTER_VISION_MODEL: "google/gemma-4-31b-it:free"
    },
    fetchImpl: async (_url, options) => {
      sentPayload = JSON.parse(options.body);
      return {
        ok: true,
        async json() {
          return { choices: [{ message: { content: JSON.stringify({
            summary: "Static thumbnail appearance only",
            visualObservations: [],
            gameplayObservations: [],
            originalDesignLessons: [],
            tasks: []
          }) } }] };
        }
      };
    }
  });
  assert.equal(result.status, "analyzed");
  assert.equal(result.mode, "thumbnail_evidence");
  const content = sentPayload.messages[1].content;
  assert.equal(content.filter(part => part.type === "image_url").length, 1);
  assert.match(content[1].text, /Video thumbnail \(not a sampled video frame\)/);
  assert.match(content[1].text, /SHA-256 b{64}/);
});

test("sends six labeled visual evidence frames only through a confirmed free model", async () => {
  let sentPayload = null;
  const frames = Array.from({ length: 6 }, (_, index) => ({
    dataUrl: "data:image/jpeg;base64,AA==",
    videoUrl: "https://www.youtube.com/watch?v=abcDEF12345",
    videoTitle: "Public racing footage",
    timeSeconds: index * 10,
    sha256: "a".repeat(64)
  }));
  const result = await requestFreeVisionAnalysis({
    prompt: buildGameplayAnalysisPrompt({ query: "Analyze racing camera and handling", videos: [], transcripts: [] }),
    frames,
    env: {
      ASTRION_OPENROUTER_API_KEY: "free-test-key",
      ASTRION_OPENROUTER_FREE_TIER_CONFIRMED: "true",
      ASTRION_OPENROUTER_VISION_MODEL: "google/gemma-4-31b-it:free"
    },
    fetchImpl: async (_url, options) => {
      sentPayload = JSON.parse(options.body);
      return {
        ok: true,
        async json() {
          return { choices: [{ message: { content: JSON.stringify({
            summary: "Test visual analysis",
            visualObservations: [],
            gameplayObservations: [],
            originalDesignLessons: [],
            tasks: []
          }) } }] };
        }
      };
    }
  });
  assert.equal(result.status, "analyzed");
  assert.equal(result.mode, "frames_and_transcript");
  const content = sentPayload.messages[1].content;
  assert.equal(content.filter(part => part.type === "image_url").length, 6);
  assert.equal(content.filter(part => part.type === "text").length, 7);
  assert.match(content[1].text, /youtube\.com\/watch/);
  assert.match(content[1].text, /SHA-256 a{64}/);
  await assert.rejects(requestFreeVisionAnalysis({
    prompt: "test",
    frames: [...frames, frames[0]],
    env: {
      ASTRION_OPENROUTER_API_KEY: "free-test-key",
      ASTRION_OPENROUTER_FREE_TIER_CONFIRMED: "true",
      ASTRION_OPENROUTER_VISION_MODEL: "google/gemma-4-31b-it:free"
    },
    fetchImpl: async () => { throw new Error("must reject before provider call"); }
  }), /at most six/);
});
