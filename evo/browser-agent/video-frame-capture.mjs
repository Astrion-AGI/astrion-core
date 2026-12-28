const MAX_FRAMES = 4;
const MAX_FRAME_BYTES = 1_500_000;
const MAX_VIDEO_SECONDS = 3600;

export async function capturePublicVideoFrames({ context, videoUrl, timestampsSeconds = [], validateUrl, assertPublicResolution, blockWebSockets } = {}) {
  if (!context || typeof context.newPage !== "function") throw new TypeError("A live E.V.O. browser context is required.");
  if (typeof validateUrl !== "function" || typeof assertPublicResolution !== "function") throw new TypeError("Public-network validation is required.");
  if (!Array.isArray(timestampsSeconds) || timestampsSeconds.length < 1 || timestampsSeconds.length > MAX_FRAMES) throw new TypeError("Select between one and four timestamps.");
  const timestamps = timestampsSeconds.map(Number);
  if (timestamps.some(value => !Number.isFinite(value) || value < 0 || value > MAX_VIDEO_SECONDS)) throw new TypeError("Video timestamps must be between 0 and 3600 seconds.");
  if (new Set(timestamps).size !== timestamps.length) throw new TypeError("Video timestamps must be unique.");
  const target = validateUrl(videoUrl);
  const hosts = ["youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be"];
  if (!target || target.protocol !== "https:" || !hosts.includes(target.hostname)) throw new TypeError("Only public YouTube HTTPS video pages are supported for frame capture.");
  await assertPublicResolution(target.hostname);
  const page = await context.newPage();
  const frames = [];
  try {
    if (typeof blockWebSockets === "function") await blockWebSockets(page);
    await page.goto(target.href, { waitUntil: "domcontentloaded", timeout: 20000 });
    const finalUrl = validateUrl(page.url());
    if (!finalUrl || finalUrl.protocol !== "https:" || !hosts.includes(finalUrl.hostname)) throw new Error("Video navigation redirected outside the approved YouTube host set.");
    await assertPublicResolution(finalUrl.hostname);
    const video = page.locator("video").first();
    await video.waitFor({ state: "attached", timeout: 15000 });
    for (const timestampSeconds of timestamps) {
      const metadata = await video.evaluate(async (element, requestedTime) => {
        const player = element;
        if (player.readyState < 2) await new Promise((resolve, reject) => {
          const timeout = setTimeout(() => reject(new Error("Video frame did not become available.")), 10000);
          player.addEventListener("loadeddata", () => { clearTimeout(timeout); resolve(); }, { once: true });
          player.addEventListener("error", () => { clearTimeout(timeout); reject(new Error("Video media is unavailable.")); }, { once: true });
        });
        if (!Number.isFinite(player.duration) || player.duration <= 0 || player.duration > 21600) throw new Error("Live, unavailable or unsupported video duration.");
        if (requestedTime > player.duration) throw new Error("Requested timestamp is beyond the video duration.");
        player.pause();
        player.currentTime = Math.min(requestedTime, Math.max(0, player.duration - 0.05));
        if (Math.abs(player.currentTime - requestedTime) > 0.15) await new Promise((resolve, reject) => {
          const timeout = setTimeout(() => reject(new Error("Video seek did not complete at the requested timestamp.")), 8000);
          player.addEventListener("seeked", () => { clearTimeout(timeout); resolve(); }, { once: true });
        });
        player.pause();
        return { durationSeconds: player.duration, currentTimeSeconds: player.currentTime, width: player.videoWidth, height: player.videoHeight };
      }, timestampSeconds);
      if (!metadata.width || !metadata.height || metadata.width < 160 || metadata.height < 90) throw new Error("Video frame dimensions are unavailable or too small.");
      const bytes = await video.screenshot({ type: "jpeg", quality: 72, timeout: 10000 });
      if (!bytes || bytes.length < 100 || bytes.length > MAX_FRAME_BYTES) throw new Error("Captured video frame is empty or exceeds the 1.5 MB limit.");
      frames.push({ sourceUrl: finalUrl.href, timestampSeconds: Number(metadata.currentTimeSeconds.toFixed(2)), durationSeconds: Number(metadata.durationSeconds.toFixed(2)), width: metadata.width, height: metadata.height, mimeType: "image/jpeg", data: Buffer.from(bytes).toString("base64") });
    }
    return { sourceUrl: finalUrl.href, frames };
  } finally {
    await page.close().catch(() => {});
  }
}
