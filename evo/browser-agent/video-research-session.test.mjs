import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { runVideoResearchSession, isAllowedCaptionRedirect, analyzeFrameBatches } from "./video-research-session.mjs";

test("requires a research topic or a supported direct video URL", async () => {
  await assert.rejects(runVideoResearchSession({ context: { newPage() {} } }), /Enter a racing-game topic/);
  await assert.rejects(runVideoResearchSession({ context: { newPage() {} }, targetUrl: "https://example.com" }), /supported public YouTube or Twitch/);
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
  const frame = {
    locator() {
      return {
        first() { return this; },
        async count() { return 1; },
        async evaluate(_fn, target) {
          if (target === undefined) return { duration: 120, currentTime: 0, readyState: 4, seekableCount: 1, paused: true };
          return target;
        },
        async screenshot() { return Buffer.from("x".repeat(500)); }
      };
    }
  };
  const videoPage = {
    url() { return targetUrl; },
    async goto() { return { status: () => 200 }; },
    async waitForTimeout() {},
    async evaluate() { return signals; },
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
    validateUrl: value => new URL(value),
    assertPublicResolution: async () => {},
    blockWebSockets: () => {},
    env: {},
    discover: async () => ({ pages: [{ url: targetUrl, discoveredLinks: [] }], limits: { pagesVisited: 1 } })
  });
  assert.equal(result.videos.length, 1);
  assert.equal(result.videos[0].title, "Asphalt hypercar race");
  assert.equal(result.videos[0].transcriptStatus, "available");
  assert.equal(result.transcripts[0].text, "Brake before the apex");
  assert.equal(result.transcripts[0].sha256, createHash("sha256").update("Brake before the apex", "utf8").digest("hex"));
  assert.equal(result.frameEvidence[0].frameCount, 24);
  assert.equal(result.frameEvidence[0].frames.length, 24);
  assert.ok(result.frameEvidence[0].frames.every(item => /^[a-f0-9]{64}$/.test(item.sha256)));
  assert.equal(result.evidenceManifest.hashAlgorithm, "sha256");
  assert.equal(result.evidenceManifest.items.length, 26);
  assert.ok(result.evidenceManifest.items.every(item => /^[a-f0-9]{64}$/.test(item.sha256)));
  assert.equal(result.evidenceManifest.items.filter(item => item.type === "video_frame").length, 24);
  assert.equal(result.frameSampling.sessionLimit, 24);
  assert.equal(result.frameSampling.visionBatchSize, 6);
  assert.equal(result.analysis.status, "not_configured");
  assert.equal(result.tasks.length, 0);
});

test("retries the YouTube embed with the original watch-page referrer when the watch shell has no decoded frames", async () => {
  const targetUrl = "https://www.youtube.com/watch?v=abcDEF12345";
  const embedUrl = "https://www.youtube.com/embed/abcDEF12345?autoplay=1&mute=1&controls=0&rel=0";
  const signals = {
    title: "Asphalt hypercar race",
    description: "Public gameplay footage",
    image: "",
    siteName: "YouTube",
    playerResponse: { videoDetails: { title: "Asphalt hypercar race", author: "Racing channel", lengthSeconds: "20" } },
    tracks: [],
    bodyText: "Public racing gameplay video",
    videoState: null
  };
  let embedLoaded = false;
  let embedNavigationOptions = null;
  const locator = {
    first() { return this; },
    async count() { return 1; },
    async evaluate(_fn, target) {
      if (typeof target === "number") return target;
      return { duration: 20, currentTime: 0, readyState: embedLoaded ? 4 : 0, seekableCount: 1, paused: true };
    },
    async screenshot() { return Buffer.from("x".repeat(500)); }
  };
  const frame = {
    url() { return embedLoaded ? embedUrl : targetUrl; },
    locator() { return locator; },
    async evaluate() {
      return { title: "YouTube", documentReferrer: targetUrl, videoCount: 1, videos: [], playerError: "", bodyHint: "" };
    }
  };
  const page = {
    url() { return embedLoaded ? embedUrl : targetUrl; },
    async goto(url, options) {
      if (url.includes("/embed/")) {
        embedLoaded = true;
        embedNavigationOptions = options;
      }
      return { status: () => 200 };
    },
    async waitForFunction() {},
    async waitForTimeout() {},
    async evaluate() { return signals; },
    frames() { return [frame]; },
    async close() {}
  };
  const result = await runVideoResearchSession({
    context: { async newPage() { return page; } },
    targetUrl,
    maxVideos: 1,
    maxFramesPerVideo: 3,
    validateUrl: value => new URL(value),
    assertPublicResolution: async () => {},
    blockWebSockets: () => {},
    env: { ASTRION_EVO_TEST_MODE: "true" },
    discover: async () => ({ pages: [{ url: targetUrl, discoveredLinks: [] }], limits: { pagesVisited: 1 } })
  });
  assert.equal(embedNavigationOptions.referer, targetUrl);
  assert.equal(result.videos[0].captureDiagnostics.frames[0].documentReferrer, targetUrl);
  assert.equal(result.videos[0].frameTimestamps.length, 3);
  assert.equal(result.frameEvidence[0].frameCount, 3);
});

test("falls back to the ordinary public mobile watch page when YouTube embedding is unavailable", async () => {
  const targetUrl = "https://www.youtube.com/watch?v=abcDEF12345";
  const mobileUrl = "https://m.youtube.com/watch?v=abcDEF12345";
  const navigation = [];
  let currentUrl = targetUrl;
  const locator = {
    first() { return this; },
    async count() { return 1; },
    async evaluate(_fn, target) {
      if (typeof target === "number") return target;
      const ready = currentUrl.startsWith("https://m.youtube.com/watch");
      return { duration: 12, currentTime: 0, readyState: ready ? 4 : 0, seekableCount: ready ? 1 : 0, paused: true };
    },
    async screenshot() { return Buffer.from("x".repeat(500)); }
  };
  const frame = {
    url() { return currentUrl; },
    locator() { return locator; },
    async evaluate() {
      return { title: "YouTube mobile", documentReferrer: targetUrl, videoCount: 1, videos: [{ duration: 12, currentTime: 0, readyState: 4, networkState: 1, paused: true, seekableCount: 1, sourceHost: "googlevideo.com", mediaErrorCode: 0, mediaErrorMessage: "" }], playerError: "", bodyHint: "" };
    }
  };
  const page = {
    url() { return currentUrl; },
    async goto(url, options) { currentUrl = url; navigation.push({ url, options }); return { status: () => 200 }; },
    async waitForFunction() {},
    async waitForTimeout() {},
    async evaluate() {
      return { title: "Asphalt hypercar race", description: "Public gameplay footage", image: "", siteName: "YouTube", playerResponse: { videoDetails: { title: "Asphalt hypercar race", author: "Racing channel", lengthSeconds: "12" } }, tracks: [], bodyText: "Public racing gameplay video", videoState: null };
    },
    frames() { return [frame]; },
    async close() {}
  };
  const result = await runVideoResearchSession({
    context: { async newPage() { return page; } },
    targetUrl,
    maxVideos: 1,
    maxFramesPerVideo: 3,
    validateUrl: value => new URL(value),
    assertPublicResolution: async () => {},
    blockWebSockets: () => {},
    env: { ASTRION_EVO_TEST_MODE: "true" },
    discover: async () => ({ pages: [{ url: targetUrl, discoveredLinks: [] }], limits: { pagesVisited: 1 } })
  });
  assert.equal(navigation.length, 4);
  assert.equal(navigation[1].url, "https://www.youtube.com/embed/abcDEF12345?autoplay=1&mute=1&controls=0&rel=0");
  assert.match(navigation[2].url, /^https:\/\/www\.youtube-nocookie\.com\/embed\//);
  assert.equal(new URL(navigation[2].url).searchParams.get("origin"), "https://www.youtube-nocookie.com");
  assert.match(navigation[3].url, /^https:\/\/m\.youtube\.com\/watch\?/);
  assert.equal(navigation[3].options.referer, targetUrl);
  assert.equal(result.videos[0].captureDiagnostics.pageUrl, "m.youtube.com/watch");
  assert.equal(result.videos[0].frameTimestamps.length, 3);
  assert.equal(result.frameEvidence[0].frameCount, 3);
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

test("caption redirects stay within YouTube or Twitch platform domains", () => {
  assert.equal(isAllowedCaptionRedirect("www.youtube.com", "youtube.com"), true);
  assert.equal(isAllowedCaptionRedirect("youtube.com", "www.youtube.com"), true);
  assert.equal(isAllowedCaptionRedirect("youtube.com", "googlevideo.com"), false);
  assert.equal(isAllowedCaptionRedirect("www.twitch.tv", "static-cdn.jtvnw.net"), true);
  assert.equal(isAllowedCaptionRedirect("clips.twitch.tv", "usher.ttvnw.net"), true);
  assert.equal(isAllowedCaptionRedirect("media.example.org", "media.example.org"), false);
  assert.equal(isAllowedCaptionRedirect("media.example.org", "evil.example.org"), false);
});

test("analyses a complete frame set in six-frame batches and merges the evidence", async () => {
  let calls = 0;
  const frames = Array.from({ length: 24 }, (_, index) => ({
    dataUrl: "data:image/jpeg;base64,AA==",
    videoUrl: "https://www.youtube.com/watch?v=abcDEF12345",
    videoTitle: "Full video",
    timeSeconds: index * 5,
    sha256: createHash("sha256").update(String(index)).digest("hex")
  }));
  const result = await analyzeFrameBatches("Analyze the video", frames, {
    ASTRION_OPENROUTER_API_KEY: "test-key",
    ASTRION_OPENROUTER_FREE_TIER_CONFIRMED: "true",
    ASTRION_OPENROUTER_VISION_MODEL: "google/gemma-4-31b-it:free"
  }, async (_url, options) => {
    calls += 1;
    const frameCount = options.body ? JSON.parse(options.body).messages[1].content.filter(item => item.type === "image_url").length : 0;
    return {
      ok: true,
      async json() {
        return { choices: [{ message: { content: JSON.stringify({
          summary: "Observed batch " + calls,
          visualObservations: ["Distinct visual observation " + calls]
        }) } }] };
      }
    };
  });
  assert.equal(calls, 4);
  assert.equal(result.status, "analyzed");
  assert.equal(result.batchesCompleted, 4);
  assert.equal(result.analysis.visualObservations.length, 4);
  assert.match(result.analysis.summary, /Observed batch 4/);
});
