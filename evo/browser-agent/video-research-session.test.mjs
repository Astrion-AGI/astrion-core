import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { runVideoResearchSession, isAllowedCaptionRedirect } from "./video-research-session.mjs";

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
  let pageReads = 0;
  const videoPage = {
    url() { return targetUrl; },
    async goto() { return { status: () => 200 }; },
    async waitForTimeout() {},
    async evaluate() {
      pageReads++;
      // Simulate YouTube's delayed client-side player hydration after DOMContentLoaded.
      return pageReads < 3 ? { ...signals, title: "YouTube", playerResponse: null, videoState: null } : signals;
    },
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
  assert.ok(pageReads >= 3, "the session waits for delayed YouTube player hydration");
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

test("does not try alternate caption endpoints after a YouTube verification challenge", async () => {
  const targetUrl = "https://www.youtube.com/watch?v=abcDEF12345";
  const challengeSignals = {
    title: "YouTube", description: "", image: "", siteName: "YouTube",
    playerResponse: null, tracks: [], bodyText: "Sign in to confirm you're not a bot",
    playerErrorText: "", videoState: null
  };
  const makePage = pageUrl => ({
    url() { return pageUrl; },
    on() {},
    async goto() { return { status: () => 200 }; },
    async waitForTimeout() {},
    async evaluate() { return challengeSignals; },
    frames() { return []; },
    async close() {}
  });
  const pages = [
    makePage(targetUrl),
    makePage("https://www.youtube-nocookie.com/embed/abcDEF12345")
  ];
  const result = await runVideoResearchSession({
    context: { async newPage() { return pages.shift(); } },
    targetUrl,
    maxVideos: 1,
    validateUrl: value => new URL(value),
    assertPublicResolution: async () => {},
    blockWebSockets: () => {},
    env: {},
    discover: async () => ({ pages: [], limits: { pagesVisited: 0 } })
  });
  assert.equal(pages.length, 0);
  assert.equal(result.videos[0].accessStatus, "platform_verification_required");
  assert.equal(result.videos[0].frameCaptureStatus, "blocked_by_platform_challenge");
  assert.equal(result.videos[0].transcriptStatus, "not_available");
  assert.equal(result.transcripts.length, 0);
  assert.equal(result.frameEvidence.length, 0);
});

test("uses the best-effort public timed-text fallback only when the YouTube page is accessible", async () => {
  const targetUrl = "https://www.youtube.com/watch?v=abcDEF12345";
  const publicSignals = {
    title: "Public racing video", description: "", image: "", siteName: "YouTube",
    playerResponse: null, tracks: [], bodyText: "Public video page",
    playerErrorText: "", videoState: null
  };
  const makePage = ({ pageUrl, signals, response }) => ({
    url() { return pageUrl; },
    on() {},
    async goto() { return response || { status: () => 200 }; },
    async waitForTimeout() {},
    async evaluate() { return signals || {}; },
    frames() { return []; },
    async route() {},
    async close() {}
  });
  const listUrl = "https://www.youtube.com/api/timedtext?v=abcDEF12345&type=list";
  const captionUrl = "https://www.youtube.com/api/timedtext?v=abcDEF12345&lang=en&fmt=srv3&name=English";
  const pages = [
    makePage({ pageUrl: targetUrl, signals: publicSignals }),
    makePage({
      pageUrl: listUrl,
      response: { ok: () => true, async text() {
        return '<transcript_list><track id="0" name="English" lang_code="en"/></transcript_list>';
      } }
    }),
    makePage({
      pageUrl: captionUrl,
      response: {
        ok: () => true,
        headers: () => ({ "content-type": "text/xml" }),
        async text() { return '<transcript><text start="1.5" dur="2.0">Brake before the apex</text></transcript>'; }
      }
    })
  ];
  const result = await runVideoResearchSession({
    context: { async newPage() { return pages.shift(); } },
    targetUrl,
    maxVideos: 1,
    validateUrl: value => new URL(value),
    assertPublicResolution: async () => {},
    blockWebSockets: () => {},
    env: {},
    discover: async () => ({ pages: [], limits: { pagesVisited: 0 } })
  });
  assert.equal(result.videos[0].accessStatus, "accessible");
  assert.equal(result.videos[0].transcriptStatus, "available");
  assert.equal(result.transcripts[0].language, "en");
  assert.equal(result.transcripts[0].source, "youtube_public_timedtext_fallback");
  assert.equal(result.transcripts[0].text, "Brake before the apex");
  assert.equal(result.transcripts[0].segments[0].startSeconds, 1.5);
  assert.equal(result.frameEvidence.length, 0);
  assert.equal(result.analysis.status, "not_configured");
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
