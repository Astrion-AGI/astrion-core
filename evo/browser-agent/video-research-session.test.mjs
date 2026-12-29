import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { runVideoResearchSession, isAllowedCaptionRedirect, fetchYoutubeOembedMetadata, captureYoutubeEmbedFrames, isGenericYoutubePageTitle, captureYoutubeThumbnail } from "./video-research-session.mjs";
import { parseVideoTarget, buildVideoResearchQuery } from "./video-research.mjs";



test("allows caption redirects only within the recognized platform delivery family", () => {
  assert.equal(isAllowedCaptionRedirect("www.vimeo.com", "player.vimeo.com"), true);
  assert.equal(isAllowedCaptionRedirect("vimeo.com", "vimeocdn.com"), true);
  assert.equal(isAllowedCaptionRedirect("www.dailymotion.com", "www.dailymotion.com"), true);
  assert.equal(isAllowedCaptionRedirect("www.tiktok.com", "v16m.tiktokcdn.com"), true);
  assert.equal(isAllowedCaptionRedirect("www.instagram.com", "scontent.cdninstagram.com"), true);
  assert.equal(isAllowedCaptionRedirect("www.facebook.com", "video.xx.fbcdn.net"), true);
  assert.equal(isAllowedCaptionRedirect("x.com", "video.twimg.com"), true);
  assert.equal(isAllowedCaptionRedirect("peertube.example.org", "captions.attacker.example"), false);
  assert.equal(isAllowedCaptionRedirect("vimeo.com", "attacker.example"), false);
  assert.equal(isAllowedCaptionRedirect("www.bilibili.com", "i0.hdslb.com"), true);
  assert.equal(isAllowedCaptionRedirect("kick.com", "files.kickcdn.com"), true);
  assert.equal(isAllowedCaptionRedirect("archive.org", "ia800.archive.org"), true);
  assert.equal(isAllowedCaptionRedirect("reddit.com", "v.redd.it"), true);
});

test("recognizes public video URLs across major platforms and direct HTML5 media", () => {
  const cases = [
    ["https://vimeo.com/123456789", "vimeo"],
    ["https://www.dailymotion.com/video/x8abcde", "dailymotion"],
    ["https://www.tiktok.com/@creator/video/1234567890123456789", "tiktok"],
    ["https://www.instagram.com/reel/ABCdef_1234/", "instagram"],
    ["https://www.facebook.com/watch/?v=1234567890123", "facebook"],
    ["https://x.com/creator/status/1234567890123456789", "x"],
    ["https://rumble.com/v123abc-race.html", "rumble"],
    ["https://streamable.com/abcd12", "streamable"],
    ["https://www.bilibili.com/video/BV1xx411c7mD", "bilibili"],
    ["https://www.kick.com/streamer/videos/abc12345", "kick"],
    ["https://archive.org/details/BigBuckBunny_328", "archive"],
    ["https://www.reddit.com/r/videos/comments/abc1234/short_clip/", "reddit"],
    ["https://video.example.org/media/race.mp4", "html5"],
    ["https://peertube.example.org/videos/watch/abcdef12", "peertube"]
  ];
  for (const [url, platform] of cases) assert.equal(parseVideoTarget(url)?.platform, platform, url);
  assert.equal(parseVideoTarget("https://example.org/article/about-racing"), null);
  assert.equal(parseVideoTarget("http://vimeo.com/123456789"), null);
  assert.equal(parseVideoTarget("https://user:pass@vimeo.com/123456789"), null);
});

test("video discovery query covers multiple public platforms, not YouTube alone", () => {
  const query = buildVideoResearchQuery("mobile racing gameplay");
  for (const domain of ["youtube.com", "twitch.tv", "vimeo.com", "dailymotion.com", "tiktok.com", "instagram.com", "facebook.com", "x.com", "rumble.com", "streamable.com"]) {
    assert.ok(query.includes(domain), "Missing discovery domain: " + domain);
  }
});

test("rejects generic YouTube shell titles and preserves actual video titles", () => {
  for (const title of ["YouTube", "- YouTube", "YouTube - Home", "YQSrGKi_hFE"]) {
    assert.equal(isGenericYoutubePageTitle(title, "YQSrGKi_hFE"), true, title);
  }
  assert.equal(isGenericYoutubePageTitle("Asphalt 9: Legends — Car Showcase Trailer", "YQSrGKi_hFE"), false);
});

test("falls back to public YouTube oEmbed metadata when the watch page omits player metadata", async () => {
  const raw = JSON.stringify({
    title: "ASTRION reference car showcase",
    author_name: "Official Racing Channel",
    provider_name: "YouTube",
    thumbnail_url: "https://i.ytimg.com/vi/abcDEF12345/hqdefault.jpg"
  });
  let closed = false;
  let checkedHost = "";
  const page = {
    async goto(url) { this.current = url; return { ok: () => true }; },
    url() { return this.current; },
    locator() { return { async innerText() { return raw; } }; },
    async close() { closed = true; }
  };
  const result = await fetchYoutubeOembedMetadata({
    context: { async newPage() { return page; } },
    videoUrl: "https://www.youtube.com/watch?v=abcDEF12345",
    validateUrl: value => new URL(value),
    assertPublicResolution: async host => { checkedHost = host; },
    blockWebSockets: () => {}
  });
  assert.equal(result.title, "ASTRION reference car showcase");
  assert.equal(result.authorName, "Official Racing Channel");
  assert.equal(result.thumbnailUrl, "https://i.ytimg.com/vi/abcDEF12345/hqdefault.jpg");
  assert.equal(checkedHost, "www.youtube.com");
  assert.equal(closed, true);
});

test("tries the standard public YouTube embed when the privacy-enhanced player has no frames", async () => {
  const navigations = [];
  let closed = 0;
  let pageIndex = 0;
  const makePage = playable => {
    const video = {
      first() { return this; },
      async count() { return playable ? 1 : 0; },
      async evaluate(_fn, target) {
        return target === undefined
          ? { duration: 90, currentTime: 0, readyState: 4, seekableCount: 1, paused: true }
          : target;
      },
      async screenshot() { return Buffer.from("x".repeat(500)); }
    };
    return {
      async goto(url) { this.current = url; navigations.push(url); return { ok: () => true }; },
      url() { return this.current; },
      async waitForTimeout() {},
      frames: () => [{ locator: () => video }],
      async close() { closed++; }
    };
  };
  const frames = await captureYoutubeEmbedFrames({
    context: { async newPage() { return makePage(pageIndex++ === 1); } },
    videoId: "abcDEF12345",
    durationSeconds: 90,
    maxFrames: 1,
    validateUrl: value => new URL(value),
    assertPublicResolution: async host => assert.ok(["www.youtube-nocookie.com", "www.youtube.com"].includes(host)),
    blockWebSockets: () => {}
  });
  assert.equal(navigations.length, 2);
  assert.equal(new URL(navigations[0]).hostname, "www.youtube-nocookie.com");
  assert.equal(new URL(navigations[1]).hostname, "www.youtube.com");
  assert.equal(frames.length, 1);
  assert.equal(closed, 2);
});

test("captures a validated public YouTube thumbnail as distinct non-frame evidence", async () => {
  let closed = false;
  let guarded = false;
  let screenshotOptions;
  const page = {
    async goto(url) { this.current = url; return { ok: () => true, headers: () => ({ "content-type": "image/jpeg" }) }; },
    url() { return this.current; },
    locator() { return { first() { return this; }, async count() { return 1; }, async screenshot(options) { screenshotOptions = options; return Buffer.from("x".repeat(400)); } }; },
    async close() { closed = true; }
  };
  const evidence = await captureYoutubeThumbnail({
    context: { async newPage() { return page; } },
    thumbnailUrl: "https://i.ytimg.com/vi/abcDEF12345/hqdefault.jpg",
    validateUrl: value => new URL(value),
    assertPublicResolution: async host => assert.equal(host, "i.ytimg.com"),
    blockWebSockets: () => { guarded = true; }
  });
  assert.equal(evidence.evidenceType, "thumbnail");
  assert.equal(evidence.timeSeconds, null);
  assert.equal(Buffer.from(evidence.dataUrl.split(",")[1], "base64").length, 400);
  assert.equal(screenshotOptions.quality, 48);
  assert.equal(guarded, true);
  assert.equal(closed, true);
});

test("rejects thumbnail URLs outside the validated YouTube image host", async () => {
  let opened = false;
  const evidence = await captureYoutubeThumbnail({
    context: { async newPage() { opened = true; throw new Error("must not open"); } },
    thumbnailUrl: "https://evil.example/thumbnail.jpg",
    validateUrl: value => new URL(value),
    assertPublicResolution: async () => {},
    blockWebSockets: () => {}
  });
  assert.equal(evidence, null);
  assert.equal(opened, false);
});

test("samples public YouTube embed frames when the watch page has no video element", async () => {
  let navigated = "";
  let closed = false;
  let guarded = false;
  const video = {
    first() { return this; },
    async count() { return 1; },
    async evaluate(_fn, target) {
      return target === undefined
        ? { duration: 120, currentTime: 0, readyState: 4, seekableCount: 1, paused: true }
        : target;
    },
    async screenshot() { return Buffer.from("x".repeat(500)); }
  };
  const frame = { locator: () => video };
  const page = {
    async goto(url) { navigated = url; return { ok: () => true }; },
    url() { return navigated; },
    async waitForTimeout() {},
    frames: () => [frame],
    async close() { closed = true; }
  };
  const frames = await captureYoutubeEmbedFrames({
    context: { async newPage() { return page; } },
    videoId: "abcDEF12345",
    durationSeconds: 120,
    maxFrames: 2,
    validateUrl: value => new URL(value),
    assertPublicResolution: async host => assert.ok(["www.youtube-nocookie.com", "www.youtube.com"].includes(host)),
    blockWebSockets: () => { guarded = true; }
  });
  assert.equal(new URL(navigated).hostname, "www.youtube-nocookie.com");
  assert.equal(frames.length, 2);
  assert.equal(guarded, true);
  assert.equal(closed, true);
});

test("requires a research topic or a supported direct video URL", async () => {
  await assert.rejects(runVideoResearchSession({ context: { newPage() {} } }), /Enter a research topic/);
  await assert.rejects(runVideoResearchSession({ context: { newPage() {} }, targetUrl: "http://example.com" }), /public HTTPS video page/);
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
  assert.equal(result.frameEvidence[0].frameCount, 3);
  assert.equal(result.frameEvidence[0].frames.length, 3);
  assert.ok(result.frameEvidence[0].frames.every(item => /^[a-f0-9]{64}$/.test(item.sha256)));
  assert.equal(result.evidenceManifest.hashAlgorithm, "sha256");
  assert.equal(result.evidenceManifest.items.length, 5);
  assert.ok(result.evidenceManifest.items.every(item => /^[a-f0-9]{64}$/.test(item.sha256)));
  assert.equal(result.evidenceManifest.items.filter(item => item.type === "video_frame").length, 3);
  assert.equal(result.analysis.status, "not_configured");
  assert.equal(result.tasks.length, 0);
});


test("samples actual HTML5 video frames from a supported non-YouTube platform", async () => {
  const targetUrl = "https://vimeo.com/123456789";
  const signals = {
    title: "Public racing test clip",
    description: "A public HTML5 video test",
    image: "",
    siteName: "Vimeo",
    playerResponse: null,
    tracks: [],
    bodyText: "Public video player",
    videoState: { duration: 45, currentTime: 0, readyState: 4, paused: true }
  };
  const video = {
    first() { return this; },
    async count() { return 1; },
    async evaluate(_fn, target) {
      return target === undefined
        ? { duration: 45, currentTime: 0, readyState: 4, seekableCount: 1, paused: true }
        : target;
    },
    async screenshot() { return Buffer.from("real-frame-evidence".repeat(40)); }
  };
  const frame = { locator: () => video };
  const page = {
    async goto() { return { status: () => 200 }; },
    url() { return targetUrl; },
    async waitForTimeout() {},
    async evaluate() { return signals; },
    frames() { return [frame]; },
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
  assert.equal(result.videos[0].platform, "vimeo");
  assert.equal(result.videos[0].title, "Public racing test clip");
  assert.equal(result.videos[0].frameSource, "watch_page");
  assert.equal(result.frameEvidence[0].frameCount, 3);
  assert.ok(result.frameEvidence[0].frames.every(frame => /^[a-f0-9]{64}$/.test(frame.sha256)));
  assert.equal(result.analysis.status, "not_configured");
});

test("watches an arbitrary public HTTPS page when it exposes an accessible HTML5 video element", async () => {
  const targetUrl = "https://news.example.org/watch/feature";
  const signals = {
    title: "News report with embedded video",
    description: "A public report",
    image: "",
    siteName: "Example News",
    playerResponse: null,
    tracks: [],
    bodyText: "Watch the report",
    videoState: { duration: 45, currentTime: 0, readyState: 4, paused: true }
  };
  const video = {
    first() { return this; },
    async count() { return 1; },
    async evaluate(_fn, target) {
      return target === undefined
        ? { duration: 45, currentTime: 0, readyState: 4, seekableCount: 1, paused: true }
        : target;
    },
    async screenshot() { return Buffer.from("public-page-video-frame".repeat(40)); }
  };
  const frame = { locator: () => video };
  const page = {
    async goto() { return { status: () => 200 }; },
    url() { return targetUrl; },
    async waitForTimeout() {},
    async evaluate() { return signals; },
    frames() { return [frame]; },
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
  assert.equal(result.videos[0].platform, "web");
  assert.equal(result.videos[0].title, "News report with embedded video");
  assert.equal(result.frameEvidence[0].frameCount, 3);
});

test("discovers an unlisted public video host from a video-labelled search result", async () => {
  const targetUrl = "https://media.example.org/story/embedded-player";
  const signals = {
    title: "Independent racing film",
    description: "Public race footage",
    image: "",
    siteName: "Independent Media",
    playerResponse: null,
    tracks: [],
    bodyText: "Watch the full race video",
    videoState: { duration: 32, currentTime: 0, readyState: 4, paused: true }
  };
  const video = {
    first() { return this; },
    async count() { return 1; },
    async evaluate(_fn, target) {
      return target === undefined
        ? { duration: 32, currentTime: 0, readyState: 4, seekableCount: 1, paused: true }
        : target;
    },
    async screenshot() { return Buffer.from("discovered-video-frame".repeat(40)); }
  };
  const frame = { locator: () => video };
  const page = {
    async goto() { return { status: () => 200 }; },
    url() { return targetUrl; },
    async waitForTimeout() {},
    async evaluate() { return signals; },
    frames() { return [frame]; },
    async close() {}
  };
  const result = await runVideoResearchSession({
    context: { async newPage() { return page; } },
    query: "independent racing film",
    maxVideos: 1,
    validateUrl: value => new URL(value),
    assertPublicResolution: async () => {},
    blockWebSockets: () => {},
    env: {},
    discover: async () => ({
      pages: [{
        url: "https://search.example.org/results",
        discoveredLinks: [{ text: "Watch the full race video", url: targetUrl }]
      }],
      limits: { pagesVisited: 1 }
    })
  });
  assert.equal(result.videos.length, 1);
  assert.equal(result.videos[0].platform, "web");
  assert.equal(result.videos[0].title, "Independent racing film");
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

test("caption redirects stay within the recognized video platform delivery domains", () => {
  assert.equal(isAllowedCaptionRedirect("www.youtube.com", "youtube.com"), true);
  assert.equal(isAllowedCaptionRedirect("youtube.com", "www.youtube.com"), true);
  assert.equal(isAllowedCaptionRedirect("youtube.com", "googlevideo.com"), true);
  assert.equal(isAllowedCaptionRedirect("www.twitch.tv", "static-cdn.jtvnw.net"), true);
  assert.equal(isAllowedCaptionRedirect("clips.twitch.tv", "usher.ttvnw.net"), true);
  assert.equal(isAllowedCaptionRedirect("media.example.org", "media.example.org"), true);
  assert.equal(isAllowedCaptionRedirect("media.example.org", "evil.example.org"), false);
});
