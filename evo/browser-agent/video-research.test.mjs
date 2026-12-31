import test from "node:test";
import assert from "node:assert/strict";
import {
  buildGameplayAnalysisPrompt, buildVideoResearchQuery, normalizeGameplayAnalysis,
  parseVideoTarget, parseWebVttTranscript, parseYoutubePlayerResponse, selectPreferredCaptionTrack,
  parseYoutubeTranscriptXml, requestFreeVisionAnalysis, sampleVideoFrameTimes
} from "./video-research.mjs";
import { requestFreeSpeechTranscription } from "./video-speech-transcription.mjs";

test("recognizes supported YouTube video URL forms and rejects non-public URLs", () => {
  for (const url of ["https://www.youtube.com/watch?v=abcDEF12345", "https://youtu.be/abcDEF12345", "https://youtube.com/shorts/abcDEF12345", "https://www.youtube.com/embed/abcDEF12345"]) {
    assert.equal(parseVideoTarget(url)?.platform, "youtube");
    assert.equal(parseVideoTarget(url)?.id, "abcDEF12345");
  }
  assert.equal(parseVideoTarget("http://youtube.com/watch?v=abcDEF12345"), null);
  assert.equal(parseVideoTarget("https://user:pass@youtube.com/watch?v=abcDEF12345"), null);
  assert.equal(parseVideoTarget("https://youtube.com/watch?v=bad"), null);
});

test("recognizes public Dailymotion videos and their official embed URLs", () => {
  assert.deepEqual(parseVideoTarget("https://www.dailymotion.com/video/x9uahje"), {
    platform: "dailymotion", kind: "video", id: "x9uahje", canonicalUrl: "https://www.dailymotion.com/video/x9uahje"
  });
  assert.equal(parseVideoTarget("https://www.dailymotion.com/embed/video/x9uahje")?.id, "x9uahje");
  assert.equal(parseVideoTarget("https://dai.ly/x9uahje")?.platform, "dailymotion");
  assert.equal(parseVideoTarget("http://dailymotion.com/video/x9uahje"), null);
});

test("recognizes public Vimeo videos and preserves valid unlisted hashes", () => {
  assert.deepEqual(parseVideoTarget("https://vimeo.com/317371400"), { platform: "vimeo", kind: "video", id: "317371400", canonicalUrl: "https://vimeo.com/317371400" });
  assert.deepEqual(parseVideoTarget("https://player.vimeo.com/video/317371400?h=AbCd1234"), { platform: "vimeo", kind: "video", id: "317371400", canonicalUrl: "https://vimeo.com/317371400?h=AbCd1234" });
  assert.equal(parseVideoTarget("http://vimeo.com/317371400"), null);
  assert.equal(parseVideoTarget("https://vimeo.com/123"), null);
});

test("recognizes Twitch channels, VODs and clips", () => {
  assert.deepEqual(parseVideoTarget("https://www.twitch.tv/videos/123456789"), {
    platform: "twitch", kind: "vod", id: "123456789", canonicalUrl: "https://www.twitch.tv/videos/123456789"
  });
  assert.equal(parseVideoTarget("https://www.twitch.tv/Trackmania")?.kind, "channel");
  assert.equal(parseVideoTarget("https://clips.twitch.tv/AbCdEfGh")?.kind, "clip");
  assert.deepEqual(parseVideoTarget("https://player.twitch.tv/?video=v123456789&parent=twitch.tv"), {
    platform: "twitch", kind: "vod", id: "123456789", canonicalUrl: "https://www.twitch.tv/videos/123456789"
  });
  assert.deepEqual(parseVideoTarget("https://clips.twitch.tv/embed?clip=AbCdEfGh&parent=twitch.tv"), {
    platform: "twitch", kind: "clip", id: "AbCdEfGh", canonicalUrl: "https://clips.twitch.tv/AbCdEfGh"
  });
  assert.equal(parseVideoTarget("https://clips.twitch.tv/embed?parent=twitch.tv"), null);
});

test("builds focused platform discovery queries without accepting blank goals", () => {
  assert.match(buildVideoResearchQuery("Asphalt 8 car handling"), /site:youtube\.com\/watch/);
  assert.match(buildVideoResearchQuery("Asphalt Ferrari gameplay"), /site:dailymotion\.com\/video/);
  assert.match(buildVideoResearchQuery("Asphalt 8 car handling"), /site:twitch\.tv/);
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

test("samples up to six distributed visual evidence frames and rejects live/unknown durations", () => {
  assert.deepEqual(sampleVideoFrameTimes(100, 3), [19.72, 51, 82.28]);
  assert.equal(sampleVideoFrameTimes(Infinity).length, 0);
  assert.equal(sampleVideoFrameTimes(4).length, 0);
  const six = sampleVideoFrameTimes(100, 6);
  assert.equal(six.length, 6);
  assert.ok(six.every((time, index) => time > 0 && time < 100 && (index === 0 || time > six[index - 1])));
  assert.equal(sampleVideoFrameTimes(100, 10).length, 6);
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
});

test("free vision route refuses unconfirmed or paid configuration before network access", async () => {
  let called = false;
  const noKey = await requestFreeVisionAnalysis({ prompt: "test", frames: [{ dataUrl: "data:image/jpeg;base64,AA==" }], env: {}, fetchImpl: async () => { called = true; } });
  assert.equal(noKey.status, "not_configured");
  const paid = await requestFreeVisionAnalysis({ prompt: "test", frames: [{ dataUrl: "data:image/jpeg;base64,AA==" }], env: { ASTRION_OPENROUTER_API_KEY: "x", ASTRION_OPENROUTER_FREE_TIER_CONFIRMED: "true", ASTRION_OPENROUTER_VISION_MODEL: "paid/model" }, fetchImpl: async () => { called = true; } });
  assert.equal(paid.status, "blocked_paid_model");
  assert.equal(called, false);
});

test("sends six labeled visual evidence frames only through a confirmed free model", async () => {
  let sentPayload = null;
  const requestUrls = [];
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
    fetchImpl: async (url, options) => {
      requestUrls.push(url);
      sentPayload = JSON.parse(options.body);
      return {
        ok: true,
        async json() {
          return { choices: [{ message: { content: JSON.stringify({
            summary: "Test visual analysis",
            visualObservations: [
              "Frame 1 shows a racing vehicle on track.",
              "Frame 2 shows a racing vehicle approaching a bend.",
              "Frame 3 shows the track environment and race HUD.",
              "Frame 4 shows a vehicle from a rear camera view.",
              "Frame 5 shows a vehicle near track barriers.",
              "Frame 6 shows the race scene from another sampled moment."
            ],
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
  assert.deepEqual(requestUrls, ["https://openrouter.ai/api/v1/chat/completions"],
    "a successful OpenRouter response must not call Cloudflare");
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




test("local Ollama provides an independent no-API-quota vision route", async () => {
  let request = null;
  const result = await requestFreeVisionAnalysis({
    prompt: "Describe visible video evidence and distinguish observation from inference.",
    frames: [{
      dataUrl: "data:image/jpeg;base64,AA==",
      videoUrl: "https://www.youtube.com/watch?v=abcDEF12345",
      videoTitle: "Public racing footage",
      timeSeconds: 12.5,
      sha256: "d".repeat(64)
    }],
    env: { ASTRION_OLLAMA_LOCAL_CONFIRMED: "true" },
    fetchImpl: async (url, options) => {
      request = { url, options };
      return {
        ok: true,
        status: 200,
        async json() {
          return { message: { content: JSON.stringify({
            summary: "A vehicle is visible on a paved circuit.",
            visualObservations: ["A vehicle is visible on a paved circuit."],
            gameplayObservations: [],
            originalDesignLessons: [],
            tasks: []
          }) } };
        }
      };
    }
  });
  assert.equal(result.status, "analyzed");
  assert.equal(result.provider, "ollama_local");
  assert.equal(result.mode, "frames_only_ollama_per_frame");
  assert.equal(request.url, "http://127.0.0.1:11434/api/chat");
  const payload = JSON.parse(request.options.body);
  assert.equal(payload.model, "moondream:latest");
  assert.deepEqual(payload.messages[0].images, ["AA=="]);
  assert.match(payload.messages[0].content, /SHA-256 d{64}/);
});

test("explicit local Ollama vision is preferred over quota-limited remote providers", async () => {
  let cloudflareCalls = 0;
  const result = await requestFreeVisionAnalysis({
    prompt: "Describe visible racing-game evidence.",
    frames: [{
      dataUrl: "data:image/jpeg;base64,AA==",
      videoUrl: "https://www.dailymotion.com/video/xbxj4de",
      videoTitle: "Public racing footage",
      timeSeconds: 4.5,
      sha256: "e".repeat(64)
    }],
    env: {
      ASTRION_OLLAMA_LOCAL_CONFIRMED: "true",
      ASTRION_CLOUDFLARE_API_TOKEN: "cloudflare-test-token",
      ASTRION_CLOUDFLARE_ACCOUNT_ID: "a".repeat(32),
      ASTRION_CLOUDFLARE_FREE_TIER_CONFIRMED: "true"
    },
    fetchImpl: async (url, options) => {
      if (url.includes("127.0.0.1:11434")) {
        const payload = JSON.parse(options.body);
        assert.equal(payload.model, "moondream:latest");
        return {
          ok: true,
          async json() {
            return { message: { content: JSON.stringify({
              summary: "A racing vehicle is visible.",
              visualObservations: ["A racing vehicle is visible on a paved circuit."],
              gameplayObservations: [], originalDesignLessons: [], tasks: []
            }) } };
          }
        };
      }
      cloudflareCalls++;
      throw new Error("remote providers must not be called when local vision succeeds");
    }
  });
  assert.equal(result.status, "analyzed");
  assert.equal(result.provider, "ollama_local");
  assert.equal(result.mode, "frames_only_ollama_per_frame");
  assert.equal(cloudflareCalls, 0);
});

test("local Ollama rejects a frame when its independent caption is empty", async () => {
  let calls = 0;
  const result = await requestFreeVisionAnalysis({
    prompt: "Describe visible evidence.",
    frames: [
      { dataUrl: "data:image/jpeg;base64,AA==", timeSeconds: 1 },
      { dataUrl: "data:image/jpeg;base64,AA==", timeSeconds: 2 }
    ],
    env: { ASTRION_OLLAMA_LOCAL_CONFIRMED: "true" },
    fetchImpl: async () => ({
      ok: true,
      async json() {
        calls++;
        return { message: { content: calls === 1 ? "A racing vehicle is visible on a paved circuit." : "" } };
      }
    })
  });
  assert.equal(calls, 3);
  assert.equal(result.status, "invalid_model_output");
  assert.equal(result.analysis, null);
});
test("local Ollama captions every frame independently and preserves provenance", async () => {
  const requests = [];
  const result = await requestFreeVisionAnalysis({
    prompt: "Describe visible racing-game evidence.",
    frames: [
      { dataUrl: "data:image/jpeg;base64,AA==", videoUrl: "https://www.dailymotion.com/video/xbxj4de", videoTitle: "Asphalt Legends", timeSeconds: 1.5, sha256: "a".repeat(64) },
      { dataUrl: "data:image/jpeg;base64,Qg==", videoUrl: "https://www.dailymotion.com/video/xbxj4de", videoTitle: "Asphalt Legends", timeSeconds: 4.5, sha256: "b".repeat(64) }
    ],
    env: { ASTRION_OLLAMA_LOCAL_CONFIRMED: "true" },
    fetchImpl: async (_url, options) => {
      requests.push(JSON.parse(options.body));
      return {
        ok: true,
        async json() {
          return { message: { content: requests.length === 1
            ? "A blue sports car is centered on a paved desert circuit."
            : "A racing vehicle approaches a bend with a small HUD visible." } };
        }
      };
    }
  });
  assert.equal(result.status, "analyzed");
  assert.equal(result.mode, "frames_only_ollama_per_frame");
  assert.equal(requests.length, 2);
  assert.deepEqual(requests.map(item => item.messages[0].images.length), [1, 1]);
  assert.deepEqual(result.analysis.visualObservationFrameIndexes, [0, 1]);
  assert.match(result.analysis.visualObservations[0], /SHA-256 a{64}/);
  assert.match(result.analysis.visualObservations[1], /SHA-256 b{64}/);
});

test("local Ollama samples three spaced frames from six and preserves exact indexes", async () => {
  const requests = [];
  const frames = Array.from({ length: 6 }, (_, index) => ({
    dataUrl: "data:image/jpeg;base64,AA==",
    videoUrl: "https://www.dailymotion.com/video/xbxj4de",
    videoTitle: "Asphalt Legends",
    timeSeconds: index * 3,
    sha256: String(index + 1).repeat(64)
  }));
  const result = await requestFreeVisionAnalysis({
    prompt: "Analyze visible racing footage.",
    frames,
    env: { ASTRION_OLLAMA_LOCAL_CONFIRMED: "true" },
    fetchImpl: async (_url, options) => {
      requests.push(JSON.parse(options.body));
      return {
        ok: true,
        async json() {
          return { message: { content: "A racing car is visible on a paved circuit with track barriers." } };
        }
      };
    }
  });
  assert.equal(result.status, "analyzed");
  assert.equal(result.mode, "frames_only_ollama_sampled");
  assert.equal(requests.length, 3);
  assert.deepEqual(requests.map(item => item.messages[0].images.length), [1, 1, 1]);
  assert.deepEqual(result.analysis.visualObservationFrameIndexes, [0, 2, 5]);
  assert.equal(result.analysis.visualObservations.length, 3);
  assert.match(result.analysis.visualObservations[0], /SHA-256 1{64}/);
  assert.match(result.analysis.visualObservations[1], /SHA-256 3{64}/);
  assert.match(result.analysis.visualObservations[2], /SHA-256 6{64}/);
});

test("local Ollama requires explicit enablement and rejects non-loopback endpoints", async () => {
  let calls = 0;
  const disabled = await requestFreeVisionAnalysis({
    prompt: "Describe visible evidence.",
    frames: [{ dataUrl: "data:image/jpeg;base64,AA==", timeSeconds: 1 }],
    env: {},
    fetchImpl: async () => { calls++; throw new Error("unexpected provider call"); }
  });
  assert.equal(disabled.status, "not_configured");
  const blocked = await requestFreeVisionAnalysis({
    prompt: "Describe visible evidence.",
    frames: [{ dataUrl: "data:image/jpeg;base64,AA==", timeSeconds: 1 }],
    env: { ASTRION_OLLAMA_LOCAL_CONFIRMED: "true", ASTRION_OLLAMA_BASE_URL: "http://example.com:11434" },
    fetchImpl: async () => { calls++; throw new Error("unexpected provider call"); }
  });
  assert.equal(blocked.status, "invalid_configuration");
  assert.equal(calls, 0);
});

test("Groq free-tier vision analyzes one frame and records its exact source index", async () => {
  const requests = [];
  const frames = Array.from({ length: 6 }, (_, index) => ({
    dataUrl: "data:image/jpeg;base64,AA==",
    videoTitle: "Local racing clip",
    timeSeconds: index * 10 + 1,
    sha256: String(index + 1).repeat(64)
  }));
  const result = await requestFreeVisionAnalysis({
    prompt: "Return grounded observations for each supplied frame.",
    frames,
    env: {
      ASTRION_GROQ_API_KEY: "groq-free-test-key",
      ASTRION_GROQ_FREE_TIER_CONFIRMED: "true"
    },
    fetchImpl: async (url, options) => {
      const payload = JSON.parse(options.body);
      requests.push({ url, payload });
      const frameCount = payload.messages[1].content.filter(part => part.type === "image_url").length;
      return {
        ok: true,
        status: 200,
        async json() {
          return { choices: [{ message: { content: JSON.stringify({
            summary: "Observed frames.",
            visualObservations: Array.from({ length: frameCount }, (_, index) => "Visible evidence " + index + "."),
            gameplayObservations: [],
            originalDesignLessons: [],
            tasks: []
          }) } }] };
        }
      };
    }
  });
  assert.equal(result.status, "analyzed");
  assert.equal(result.provider, "groq_free");
  assert.equal(result.mode, "frames_only_groq_sampled");
  assert.equal(result.analysis.visualObservations.length, 1);
  assert.deepEqual(result.analysis.visualObservationFrameIndexes, [0]);
  assert.equal(requests.length, 1);
  for (const request of requests) {
    assert.equal(request.url, "https://api.groq.com/openai/v1/chat/completions");
    assert.equal(request.payload.model, "qwen/qwen3.8-27b");
    assert.equal(request.payload.messages[1].content.filter(part => part.type === "image_url").length, 1);
    assert.equal(request.payload.response_format, undefined);
    assert.equal(request.payload.max_completion_tokens, 512);
    assert.equal(request.payload.reasoning_effort, "none");
  }
});

test("Groq vision requires explicit free-tier confirmation and never sends frames otherwise", async () => {
  let calls = 0;
  const result = await requestFreeVisionAnalysis({
    prompt: "Describe evidence.",
    frames: [{ dataUrl: "data:image/jpeg;base64,AA==" }],
    env: { ASTRION_GROQ_API_KEY: "test-key" },
    fetchImpl: async () => { calls++; throw Error("must not call provider"); }
  });
  assert.equal(result.status, "not_configured");
  assert.equal(calls, 0);
});

const cloudflareVisionEnv = {
  ASTRION_OPENROUTER_API_KEY: "openrouter-test-key",
  ASTRION_OPENROUTER_FREE_TIER_CONFIRMED: "true",
  ASTRION_OPENROUTER_VISION_MODEL: "google/gemma-4-31b-it:free",
  ASTRION_CLOUDFLARE_API_TOKEN: "cloudflare-test-token",
  ASTRION_CLOUDFLARE_ACCOUNT_ID: "a".repeat(32),
  ASTRION_CLOUDFLARE_FREE_TIER_CONFIRMED: "true"
};
const cloudflareFrames = [
  {
    dataUrl: "data:image/jpeg;base64,AA==",
    videoUrl: "https://www.twitch.tv/videos/43000206",
    videoTitle: "Asphalt 8 multiplayer",
    timeSeconds: 4.4,
    sha256: "b".repeat(64)
  },
  {
    dataUrl: "data:image/png;base64,AA==",
    videoUrl: "https://www.twitch.tv/videos/479254619",
    videoTitle: "Asphalt 8 Airborne",
    timeSeconds: 7.3,
    sha256: "c".repeat(64)
  }
];

test("empty primary vision output activates an independent free NVIDIA vision model", async () => {
  const requests = [];
  const result = await requestFreeVisionAnalysis({
    prompt: "Describe visible racing-game details.",
    frames: cloudflareFrames,
    env: { ...cloudflareVisionEnv, ASTRION_CLOUDFLARE_FREE_TIER_CONFIRMED: "false" },
    fetchImpl: async (url, options) => {
      requests.push({ url, options });
      const body = JSON.parse(options.body);
      if (requests.length === 1) {
        assert.equal(body.model, "google/gemma-4-31b-it:free");
        return {
          ok: true, status: 200,
          async json() {
            return { choices: [{ message: { content: JSON.stringify({
              summary: "A racing scene is visible.",
              visualObservations: [], gameplayObservations: [], hypotheses: [],
              originalDesignLessons: [], experimentProposals: [], tasks: []
            }) } }] };
          }
        };
      }
      assert.equal(body.model, "nvidia/nemotron-3.5-super-vl:free");
      assert.equal(body.messages[1].content.filter(part => part.type === "image_url").length, 2);
      return {
        ok: true, status: 200,
        async json() {
          return { choices: [{ message: { content: JSON.stringify({
            summary: "Two racing frames were inspected.",
            visualObservations: ["A sports car is centered on a paved track.", "A rival car follows through a bend."],
            gameplayObservations: [], hypotheses: [], originalDesignLessons: [],
            experimentProposals: [], tasks: []
          }) } }] };
        }
      };
    }
  });
  assert.equal(result.status, "analyzed");
  assert.equal(result.provider, "openrouter_free_alternative");
  assert.equal(result.model, "nvidia/nemotron-3.5-super-vl:free");
  assert.equal(result.mode, "frames_only_openrouter");
  assert.equal(result.analysis.visualObservations.length, 2);
  assert.equal(requests.length, 2);
});

test("OpenRouter quota exhaustion falls back to free Cloudflare Moondream with frame provenance", async () => {
  const requests = [];
  const result = await requestFreeVisionAnalysis({
    prompt: "Describe only visible racing-game elements.",
    frames: cloudflareFrames,
    env: cloudflareVisionEnv,
    fetchImpl: async (url, options) => {
      requests.push({ url, options });
      if (url.includes("openrouter.ai")) return { ok: false, status: 429 };
      return {
        ok: true,
        status: 200,
        async json() {
          return { success: true, result: { caption: "A racing car is visible on a paved circuit; the HUD appears near the top of the frame." } };
        }
      };
    }
  });
  assert.equal(result.status, "analyzed");
  assert.equal(result.model, "@cf/moondream/moondream3.1-9B-A2B");
  assert.equal(result.mode, "frames_only_cloudflare");
  assert.equal(result.analysis.visualObservations.length, 2);
  assert.match(result.analysis.visualObservations[0], /twitch\.tv\/videos\/43000206/);
  assert.match(result.analysis.visualObservations[0], /4\.40s/);
  assert.match(result.analysis.visualObservations[0], /SHA-256 b{64}/);
  assert.match(result.analysis.visualObservations[0], /racing car is visible/);
  assert.equal(requests.length, 4, "primary and independent OpenRouter attempts, followed by one sequential Moondream request per frame");
  for (const request of requests.slice(2)) {
    assert.match(request.url, /\/ai\/run\/@cf\/moondream\/moondream3\.1-9B-A2B$/);
    assert.equal(request.options.headers.authorization, "Bearer cloudflare-test-token");
    const body = JSON.parse(request.options.body);
    assert.equal(body.task, "caption");
    assert.equal(body.caption_length, "normal");
    assert.match(body.image, /^data:image\//);
    assert.equal(body.question, undefined, "caption mode uses the model's native caption contract");
  }
});

test("OpenRouter 429 does not call Cloudflare without explicit free-tier confirmation", async () => {
  let cloudflareCalls = 0;
  const env = { ...cloudflareVisionEnv, ASTRION_CLOUDFLARE_FREE_TIER_CONFIRMED: "false" };
  const result = await requestFreeVisionAnalysis({
    prompt: "Describe visible gameplay.",
    frames: [cloudflareFrames[0]],
    env,
    fetchImpl: async url => {
      if (url.includes("openrouter.ai")) return { ok: false, status: 429 };
      cloudflareCalls++;
      throw new Error("Cloudflare must not be called");
    }
  });
  assert.equal(result.status, "quota_limited");
  assert.equal(cloudflareCalls, 0);
});

test("OpenRouter 429 does not call Cloudflare when its credentials are incomplete", async () => {
  let cloudflareCalls = 0;
  const env = { ...cloudflareVisionEnv, ASTRION_CLOUDFLARE_ACCOUNT_ID: "invalid" };
  const result = await requestFreeVisionAnalysis({
    prompt: "Describe visible gameplay.",
    frames: [cloudflareFrames[0]],
    env,
    fetchImpl: async url => {
      if (url.includes("openrouter.ai")) return { ok: false, status: 429 };
      cloudflareCalls++;
      throw new Error("Cloudflare must not be called");
    }
  });
  assert.equal(result.status, "quota_limited");
  assert.equal(cloudflareCalls, 0);
});

test("Cloudflare Moondream quota exhaustion remains quota_limited without paid fallback", async () => {
  let cloudflareCalls = 0;
  const result = await requestFreeVisionAnalysis({
    prompt: "Describe visible gameplay.",
    frames: [cloudflareFrames[0]],
    env: cloudflareVisionEnv,
    fetchImpl: async url => {
      if (url.includes("openrouter.ai")) return { ok: false, status: 429 };
      cloudflareCalls++;
      return { ok: false, status: 429 };
    }
  });
  assert.equal(result.status, "quota_limited");
  assert.equal(cloudflareCalls, 1);
});

test("malformed Cloudflare Moondream output is rejected", async () => {
  const result = await requestFreeVisionAnalysis({
    prompt: "Describe visible gameplay.",
    frames: [cloudflareFrames[0]],
    env: cloudflareVisionEnv,
    fetchImpl: async url => {
      if (url.includes("openrouter.ai")) return { ok: false, status: 429 };
      return { ok: true, status: 200, async json() { return { success: true, result: {} }; } };
    }
  });
  assert.equal(result.status, "invalid_model_output");
  assert.equal(result.analysis, null);
});

test("Cloudflare can run when OpenRouter is not configured, but still requires its own free-tier gate", async () => {
  const env = {
    ASTRION_CLOUDFLARE_API_TOKEN: "cloudflare-test-token",
    ASTRION_CLOUDFLARE_ACCOUNT_ID: "a".repeat(32),
    ASTRION_CLOUDFLARE_FREE_TIER_CONFIRMED: "true"
  };
  const result = await requestFreeVisionAnalysis({
    prompt: "Describe visible gameplay.",
    frames: [cloudflareFrames[0]],
    env,
    fetchImpl: async (url, options) => {
      assert.match(url, /api\.cloudflare\.com/);
      const body = JSON.parse(options.body);
      assert.equal(body.task, "caption");
      assert.equal(body.caption_length, "normal");
      return { ok: true, status: 200, async json() { return { success: true, result: { caption: "A vehicle is visible on a race track." } }; } };
    }
  });
  assert.equal(result.status, "analyzed");
  assert.equal(result.mode, "frames_only_cloudflare");
});


test("Groq free-tier speech transcription preserves language, segment timestamps and audio provenance", async () => {
  let request;
  const result = await requestFreeSpeechTranscription({
    audioBase64: Buffer.from("synthetic audio bytes").toString("base64"),
    mimeType: "audio/webm",
    videoTitle: "CC0 racing clip",
    videoUrl: "https://upload.wikimedia.org/example.webm",
    timeOffsetSeconds: 30,
    durationSeconds: 20,
    language: "en",
    env: { ASTRION_GROQ_API_KEY: "groq-free-test-key", ASTRION_GROQ_FREE_TIER_CONFIRMED: "true" },
    fetchImpl: async (url, options) => {
      request = { url, options };
      return {
        ok: true, status: 200,
        async json() {
          return {
            text: "The cars are approaching the corner.",
            language: "english",
            duration: 18.4,
            segments: [{ start: 1.25, end: 3.75, text: " The cars are approaching the corner. " }]
          };
        }
      };
    }
  });
  assert.equal(result.status, "transcribed");
  assert.equal(result.provider, "groq_free");
  assert.equal(result.model, "whisper-large-v3-turbo");
  assert.equal(result.transcript.language, "english");
  assert.deepEqual(result.transcript.segments, [{
    startSeconds: 31.25, endSeconds: 33.75, text: "The cars are approaching the corner."
  }]);
  assert.match(result.audioEvidence.sha256, /^[a-f0-9]{64}$/);
  assert.equal(request.url, "https://api.groq.com/openai/v1/audio/transcriptions");
  assert.equal(request.options.headers.authorization, "Bearer groq-free-test-key");
  assert.equal(request.options.body.get("model"), "whisper-large-v3-turbo");
  assert.equal(request.options.body.get("response_format"), "verbose_json");
  assert.equal(request.options.body.get("timestamp_granularities[]"), "segment");
  assert.equal(request.options.body.get("language"), "en");
  assert.equal(request.options.body.get("file").type, "audio/webm");
});

test("Groq speech transcription is disabled in E.V.O. test mode", async () => {
  let calls = 0;
  const result = await requestFreeSpeechTranscription({
    audioBase64: Buffer.from("audio").toString("base64"),
    durationSeconds: 10,
    env: { ASTRION_EVO_TEST_MODE: "true", ASTRION_GROQ_API_KEY: "test", ASTRION_GROQ_FREE_TIER_CONFIRMED: "true" },
    fetchImpl: async () => { calls++; throw new Error("must not call provider"); }
  });
  assert.equal(result.status, "disabled_in_test_mode");
  assert.equal(calls, 0);
});

test("Groq Whisper accepts supported video containers and transcribes their audio tracks", async () => {
  let uploaded;
  const result = await requestFreeSpeechTranscription({
    audioBase64: Buffer.from("small video container").toString("base64"),
    mimeType: "video/webm",
    durationSeconds: 86.291,
    env: { ASTRION_GROQ_API_KEY: "groq-free-test-key", ASTRION_GROQ_FREE_TIER_CONFIRMED: "true" },
    fetchImpl: async (_url, options) => {
      uploaded = options.body.get("file");
      return {
        ok: true, status: 200,
        async json() { return { text: "The engine and NASCAR are both here.", language: "english", duration: 86.2, segments: [{ start: 1, end: 3, text: "The engine and NASCAR are both here." }] }; }
      };
    }
  });
  assert.equal(result.status, "transcribed");
  assert.equal(uploaded.type, "video/webm");
  assert.equal(uploaded.name, "vie-audio.webm");
  assert.equal(result.transcript.segments[0].startSeconds, 1);
});

test("Groq speech transcription excludes timestamps beyond the source duration", async () => {
  const result = await requestFreeSpeechTranscription({
    audioBase64: Buffer.from("audio").toString("base64"),
    timeOffsetSeconds: 10,
    durationSeconds: 20,
    env: { ASTRION_GROQ_API_KEY: "groq-free-test-key", ASTRION_GROQ_FREE_TIER_CONFIRMED: "true" },
    fetchImpl: async () => ({
      ok: true, status: 200,
      async json() {
        return {
          text: "Valid phrase. Unbounded tail.",
          language: "english",
          duration: 25,
          segments: [
            { start: 1, end: 2, text: "Valid phrase." },
            { start: 18, end: 24, text: "Unbounded tail." }
          ]
        };
      }
    })
  });
  assert.equal(result.status, "transcribed");
  assert.equal(result.transcript.durationSeconds, 20);
  assert.equal(result.transcript.providerReportedDurationSeconds, 25);
  assert.deepEqual(result.transcript.segments, [{ startSeconds: 11, endSeconds: 12, text: "Valid phrase." }]);
  assert.equal(result.transcript.timestampWarnings.length, 2);
});

test("Groq speech transcription sends no audio without explicit free-tier confirmation", async () => {
  let calls = 0;
  const result = await requestFreeSpeechTranscription({
    audioBase64: Buffer.from("audio").toString("base64"),
    durationSeconds: 10,
    env: { ASTRION_GROQ_API_KEY: "test-key" },
    fetchImpl: async () => { calls++; throw new Error("must not call provider"); }
  });
  assert.equal(result.status, "not_configured");
  assert.equal(calls, 0);
});

test("Groq speech transcription rejects invalid media and timing before provider access", async () => {
  let calls = 0;
  const env = { ASTRION_GROQ_API_KEY: "test-key", ASTRION_GROQ_FREE_TIER_CONFIRMED: "true" };
  const fetchImpl = async () => { calls++; throw new Error("must not call provider"); };
  const badMime = await requestFreeSpeechTranscription({
    audioBase64: Buffer.from("audio").toString("base64"), mimeType: "application/octet-stream",
    durationSeconds: 10, env, fetchImpl
  });
  const badOffset = await requestFreeSpeechTranscription({
    audioBase64: Buffer.from("audio").toString("base64"), timeOffsetSeconds: -1,
    durationSeconds: 10, env, fetchImpl
  });
  assert.equal(badMime.status, "unsupported_audio");
  assert.equal(badOffset.status, "invalid_audio_timing");
  assert.equal(calls, 0);
});

test("Groq speech transcription reports quota limits without paid fallback", async () => {
  const result = await requestFreeSpeechTranscription({
    audioBase64: Buffer.from("audio").toString("base64"), durationSeconds: 10,
    env: { ASTRION_GROQ_API_KEY: "test-key", ASTRION_GROQ_FREE_TIER_CONFIRMED: "true" },
    fetchImpl: async () => ({ ok: false, status: 429 })
  });
  assert.equal(result.status, "quota_limited");
  assert.match(result.message, /no paid fallback/);
});
