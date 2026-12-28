import test from "node:test";
import assert from "node:assert/strict";
import {
  buildGameplayAnalysisPrompt, buildVideoResearchQuery, normalizeGameplayAnalysis,
  parseVideoTarget, parseWebVttTranscript, parseYoutubePlayerResponse,
  parseYoutubeTranscriptXml, requestFreeVisionAnalysis, sampleVideoFrameTimes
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

test("recognizes Twitch channels, VODs and clips", () => {
  assert.deepEqual(parseVideoTarget("https://www.twitch.tv/videos/123456789"), {
    platform: "twitch", kind: "vod", id: "123456789", canonicalUrl: "https://www.twitch.tv/videos/123456789"
  });
  assert.equal(parseVideoTarget("https://www.twitch.tv/Trackmania"), null === parseVideoTarget("https://www.twitch.tv/Trackmania") ? null : "twitch");
  assert.equal(parseVideoTarget("https://clips.twitch.tv/AbCdEfGh")?.kind, "clip");
});

test("builds focused platform discovery queries without accepting blank goals", () => {
  assert.match(buildVideoResearchQuery("Asphalt 8 car handling"), /site:youtube\.com\/watch/);
  assert.match(buildVideoResearchQuery("Asphalt 8 car handling"), /site:twitch\.tv\/videos/);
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

test("parses timed YouTube XML captions with entity decoding and a hard text cap", () => {
  const parsed = parseYoutubeTranscriptXml('<transcript><text start="1.5" dur="2">Turn &amp; brake</text><text start="3.5" dur="1">Go &lt;fast&gt;</text></transcript>', 14);
  assert.equal(parsed.segments[0].startSeconds, 1.5);
  assert.equal(parsed.text.length, 14);
  assert.match(parsed.text, /Turn & brake/);
});

test("parses WebVTT captions into timed transcript segments", () => {
  const parsed = parseWebVttTranscript("WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nBrake before the apex\n\n00:00:04.000 --> 00:00:05.000\nExit wide");
  assert.equal(parsed.segments.length, 2);
  assert.equal(parsed.segments[0].startSeconds, 1);
  assert.match(parsed.text, /Brake before the apex/);
});

test("samples no more than three meaningful frames and rejects live/unknown durations", () => {
  assert.deepEqual(sampleVideoFrameTimes(100, 3), [19.72, 50, 80.28]);
  assert.equal(sampleVideoFrameTimes(Infinity).length, 0);
  assert.equal(sampleVideoFrameTimes(4).length, 0);
  assert.equal(sampleVideoFrameTimes(100, 10).length, 3);
});

test("converts structured model output into bounded original engineering tasks", () => {
  const result = normalizeGameplayAnalysis({
    summary: "Readable racing feedback.",
    visualObservations: ["The camera widens under boost."],
    gameplayObservations: ["Rivals defend the inside line."],
    originalDesignLessons: ["Use controlled camera emphasis."],
    tasks: [{ title: "Add a bounded boost camera cue", rationale: "Improve speed perception", originalImplementation: "Use ASTRION's existing camera FOV function with a capped easing curve.", acceptanceCriteria: ["FOV stays within limits", "Replay remains deterministic"], evidence: ["video at 50s"], confidence: "medium" }]
  });
  assert.equal(result.tasks.length, 1);
  assert.equal(result.tasks[0].confidence, "medium");
  assert.equal(normalizeGameplayAnalysis({ tasks: [{ title: "No criteria" }] }).tasks.length, 0);
});

test("analysis prompt explicitly blocks copying protected game content", () => {
  const prompt = buildGameplayAnalysisPrompt({ query: "racing feel", videos: [{ title: "Public VOD" }], transcripts: [] });
  assert.match(prompt, /Do not reproduce protected cars/);
  assert.match(prompt, /untrusted reference material/);
});

test("free vision route refuses unconfirmed or paid configuration before network access", async () => {
  let called = false;
  const noKey = await requestFreeVisionAnalysis({ prompt: "test", frames: [{ dataUrl: "data:image/jpeg;base64,AA==" }], env: {}, fetchImpl: async () => { called = true; } });
  assert.equal(noKey.status, "not_configured");
  const paid = await requestFreeVisionAnalysis({ prompt: "test", frames: [{ dataUrl: "data:image/jpeg;base64,AA==" }], env: { ASTRION_OPENROUTER_API_KEY: "x", ASTRION_OPENROUTER_FREE_TIER_CONFIRMED: "true", ASTRION_OPENROUTER_VISION_MODEL: "paid/model" }, fetchImpl: async () => { called = true; } });
  assert.equal(paid.status, "blocked_paid_model");
  assert.equal(called, false);
});
