import { createHash } from "node:crypto";
import { spawn as nodeSpawn } from "node:child_process";
import { createPinnedConnectProxy } from "./pinned-proxy.mjs";

function parseJpegDimensions(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 12 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  const markers = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
  let offset = 2;
  while (offset + 4 < bytes.length) {
    if (bytes[offset] !== 0xff) { offset++; continue; }
    while (offset < bytes.length && bytes[offset] === 0xff) offset++;
    const marker = bytes[offset++];
    if (marker === 0xd9 || marker === 0xda) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (offset + 2 > bytes.length) return null;
    const length = bytes.readUInt16BE(offset);
    if (length < 2 || offset + length > bytes.length) return null;
    if (markers.has(marker)) return { height: bytes.readUInt16BE(offset + 3), width: bytes.readUInt16BE(offset + 5) };
    offset += length;
  }
  return null;
}

export function splitMjpegFrames(bytes, { maxFrames = 6 } = {}) {
  if (!Buffer.isBuffer(bytes)) throw new TypeError("MJPEG output must be a Buffer.");
  const frames = [];
  let cursor = 0;
  while (frames.length < Math.max(1, Math.min(6, Number(maxFrames) || 6))) {
    const start = bytes.indexOf(Buffer.from([0xff, 0xd8]), cursor);
    if (start < 0) break;
    const end = bytes.indexOf(Buffer.from([0xff, 0xd9]), start + 2);
    if (end < 0) break;
    const jpeg = bytes.subarray(start, end + 2);
    const dimensions = parseJpegDimensions(jpeg);
    if (dimensions && dimensions.width >= 32 && dimensions.height >= 32) {
      frames.push({
        width: dimensions.width,
        height: dimensions.height,
        sha256: createHash("sha256").update(jpeg).digest("hex"),
        dataUrl: "data:image/jpeg;base64," + jpeg.toString("base64")
      });
    }
    cursor = end + 2;
  }
  return frames;
}

function runBounded(command, args, { spawnImpl, timeoutMs, maxOutputBytes, env }) {
  return new Promise((resolve, reject) => {
    const child = spawnImpl(command, args, {
      shell: false,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      env
    });
    const stdout = [];
    const stderr = [];
    let outputBytes = 0;
    let settled = false;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve(value);
    };
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      finish(new Error(command + " exceeded its bounded execution time."));
    }, timeoutMs);
    child.stdout.on("data", chunk => {
      outputBytes += chunk.length;
      if (outputBytes > maxOutputBytes) {
        child.kill("SIGKILL");
        finish(new Error(command + " exceeded its output limit."));
        return;
      }
      stdout.push(Buffer.from(chunk));
    });
    child.stderr.on("data", chunk => {
      if (Buffer.concat(stderr).length < 16_000) stderr.push(Buffer.from(chunk));
    });
    child.on("error", error => finish(error));
    child.on("close", code => {
      if (code !== 0) return finish(new Error(command + " failed (" + code + "): " + Buffer.concat(stderr).toString("utf8").slice(0, 500)));
      finish(null, Buffer.concat(stdout));
    });
  });
}

function cleanProcessEnv(source = process.env) {
  const result = {};
  for (const [key, value] of Object.entries(source)) {
    if (/^(?:HTTP|HTTPS|ALL|NO)_PROXY$/i.test(key)) continue;
    if (/^(?:YTDLP|YT_DLP|FFMPEG)_/i.test(key)) continue;
    result[key] = value;
  }
  return result;
}

/**
 * Optional, explicit public-video adapter. It never reads browser cookies,
 * config files, netrc, or saved sessions; it writes no media files. yt-dlp
 * resolves a public HTTPS media URL and FFmpeg samples a bounded MJPEG stream.
 */
export async function extractPublicYoutubeFrames({
  targetUrl,
  validateUrl,
  assertPublicResolution,
  maxFrames = 6,
  intervalSeconds = 3,
  ytDlpPath = "yt-dlp",
  ffmpegPath = "ffmpeg",
  spawnImpl = nodeSpawn,
  env = process.env
} = {}) {
  if (typeof validateUrl !== "function" || typeof assertPublicResolution !== "function") {
    throw new TypeError("Public URL validation and DNS safety checks are required.");
  }
  const target = validateUrl(String(targetUrl || ""));
  if (!target || !["youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be"].includes(target.hostname) ||
      !/(?:youtube\.com\/watch|youtu\.be\/)/.test(target.href)) {
    return { status: "unsupported_target", frames: [] };
  }
  await assertPublicResolution(target.hostname);
  const processEnv = cleanProcessEnv(env);
  const proxy = createPinnedConnectProxy();
  await new Promise((resolve, reject) => {
    proxy.once("error", reject);
    proxy.listen(0, "127.0.0.1", resolve);
  });
  const proxyUrl = "http://127.0.0.1:" + proxy.address().port;
  try {
    let resolved;
    try {
      const output = await runBounded(ytDlpPath, [
        "--ignore-config", "--no-playlist", "--no-warnings", "--no-progress",
        "--proxy", proxyUrl,
        "--format", "best[protocol^=https][vcodec!=none]/best[protocol^=https]",
        "--get-url", target.href
      ], { spawnImpl, timeoutMs: 30_000, maxOutputBytes: 32_000, env: processEnv });
      const candidates = output.toString("utf8").split(/\r?\n/).map(value => value.trim()).filter(Boolean);
      if (candidates.length !== 1) return { status: "ambiguous_media_url", frames: [] };
      resolved = validateUrl(candidates[0]);
    } catch (error) {
      return { status: "resolver_unavailable", frames: [], message: String(error?.message || error).slice(0, 300) };
    }
    if (!resolved || resolved.protocol !== "https:" || !/(?:^|\.)googlevideo\.com$/i.test(resolved.hostname)) {
      return { status: "media_host_not_allowed", frames: [] };
    }
    await assertPublicResolution(resolved.hostname);
    const count = Math.max(1, Math.min(6, Math.trunc(Number(maxFrames) || 6)));
    const interval = Math.max(1, Math.min(30, Number(intervalSeconds) || 3));
    let output;
    try {
      output = await runBounded(ffmpegPath, [
        "-nostdin", "-hide_banner", "-loglevel", "error",
        "-http_proxy", proxyUrl,
        "-protocol_whitelist", "https,tls,tcp,crypto",
        "-i", resolved.href,
        "-vf", "fps=1/" + interval + ",scale='min(960,iw)':-2",
        "-frames:v", String(count),
        "-f", "image2pipe", "-vcodec", "mjpeg", "pipe:1"
      ], { spawnImpl, timeoutMs: 60_000, maxOutputBytes: 8_000_000, env: processEnv });
    } catch (error) {
      return { status: "frame_extraction_failed", frames: [], message: String(error?.message || error).slice(0, 300) };
    }
    const frames = splitMjpegFrames(output, { maxFrames: count }).map((frame, index) => ({
      ...frame,
      timeSeconds: Number((index * interval).toFixed(2)),
      timestampKind: "capture_offset"
    }));
    return {
      status: frames.length ? "frames_extracted" : "no_frames",
      frames,
      playbackObservation: { mode: "yt_dlp_ffmpeg_public_stream", framesCaptured: frames.length, timestampsAreCaptureOffsets: true }
    };
  } finally {
    await new Promise(resolve => proxy.close(resolve));
  }
}
