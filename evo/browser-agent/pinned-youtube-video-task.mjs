// Deliberately pinned: this task cannot be repurposed to browse arbitrary URLs.
export const YOUTUBE_VIDEO_TARGET = "https://www.youtube.com/watch?v=ZieW_OSkuiQ";
const MAX_RESULT_CHARS = 18_000;

export async function runPinnedYoutubeVideoResearch({ env = {}, logger = () => {} } = {}) {
  const [{ chromium }, { createPinnedConnectProxy }, network, guard, session] = await Promise.all([
    import("playwright"),
    import("./pinned-proxy.mjs"),
    import("./network-policy.mjs"),
    import("./browser-guard.mjs"),
    import("./video-research-session.mjs")
  ]);
  const { validatePublicUrl, assertPublicResolution, isBrowserInternalUrl } = network;
  const { INTERACTIVE_CONTEXT_POLICY, blockPageWebSockets } = guard;
  const { runVideoResearchSession } = session;
  const proxy = createPinnedConnectProxy();
  let browser;
  let context;
  try {
    await new Promise((resolve, reject) => {
      proxy.once("error", reject);
      proxy.listen(0, "127.0.0.1", resolve);
    });
    browser = await chromium.launch({
      headless: true,
      args: ["--no-sandbox", "--disable-background-networking", "--disable-sync", "--no-first-run", "--disable-webrtc"],
      proxy: { server: "http://127.0.0.1:" + proxy.address().port, bypass: "<-loopback>" }
    });
    context = await browser.newContext({
      ...INTERACTIVE_CONTEXT_POLICY,
      viewport: { width: 1280, height: 800 }
    });
    const blockedRequests = [];
    await context.route("**/*", async route => {
      const rawUrl = route.request().url();
      try {
        if (isBrowserInternalUrl(rawUrl)) return route.continue();
        const url = validatePublicUrl(rawUrl);
        await assertPublicResolution(url.hostname);
        return route.continue();
      } catch (error) {
        try {
          const failedUrl = new URL(rawUrl);
          blockedRequests.push({
            host: failedUrl.hostname,
            path: failedUrl.pathname.slice(0, 100),
            reason: String(error?.message || error).slice(0, 120)
          });
          if (blockedRequests.length > 20) blockedRequests.shift();
        } catch {}
        return route.abort("blockedbyclient");
      }
    });

    const result = await runVideoResearchSession({
      context,
      targetUrl: YOUTUBE_VIDEO_TARGET,
      maxVideos: 1,
      watchSeconds: 60,
      validateUrl: validatePublicUrl,
      assertPublicResolution,
      blockWebSockets: blockPageWebSockets,
      env,
      discover: async () => ({ pages: [], limits: { pagesVisited: 0 } })
    });
    const video = result.videos?.[0] || null;
    const playback = video?.playbackObservation || null;
    const frames = (result.frameEvidence || []).flatMap(set => set.frames || []);
    const safeFrames = frames.slice(0, 6).map(frame => ({
      timeSeconds: Number(frame.timeSeconds),
      width: Number(frame.width),
      height: Number(frame.height),
      sha256: String(frame.sha256 || "").slice(0, 64)
    }));
    const report = {
      taskId: "youtube_video_research_ZieW_OSkuiQ",
      targetUrl: YOUTUBE_VIDEO_TARGET,
      title: String(video?.title || "").slice(0, 300),
      accessStatus: video?.accessStatus || "not_found",
      playbackStatus: playback?.status || "not_attempted",
      playbackStarted: Boolean(playback?.started),
      playbackSecondsObserved: Number(playback?.advancedSeconds || 0),
      frameCount: safeFrames.length,
      frames: safeFrames,
      transcriptStatus: String(video?.transcriptStatus || "not_available"),
      analysisStatus: String(result.analysis?.status || "not_run"),
      analysis: result.analysis?.analysis || null,
      frameCaptureStatus: String(video?.frameCaptureStatus || "not_attempted"),
      playerErrorText: String(video?.playerErrorText || "").slice(0, 400),
      blockedRequests: blockedRequests.slice(0, 20),
      errors: (result.errors || []).slice(0, 8).map(item => ({
        error: String(item.error || "").slice(0, 300)
      })),
      coverage: "bounded_frame_samples; not continuous full-video review",
      completedAt: new Date().toISOString()
    };
    const serialized = JSON.stringify(report);
    if (serialized.length > MAX_RESULT_CHARS) {
      report.analysis = null;
      report.blockedRequests = report.blockedRequests.slice(0, 5);
      report.errors = report.errors.slice(0, 3);
    }
    logger({ type: "youtube_video_report", status: report.playbackStatus, frameCount: report.frameCount });
    return report;
  } finally {
    await context?.close().catch(() => {});
    await browser?.close().catch(() => {});
    await new Promise(resolve => proxy.close(() => resolve()));
  }
}
