import { evaluateAiProposal } from "../security/ai-security-guardian.mjs";

const YOUTUBE_HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be", "www.youtu.be", "youtube-nocookie.com", "www.youtube-nocookie.com"]);
const TWITCH_HOSTS = new Set(["twitch.tv", "www.twitch.tv", "m.twitch.tv", "clips.twitch.tv", "player.twitch.tv"]);
const VIMEO_HOSTS = new Set(["vimeo.com", "www.vimeo.com", "player.vimeo.com"]);
const DAILYMOTION_HOSTS = new Set(["dailymotion.com", "www.dailymotion.com", "geo.dailymotion.com", "m.dailymotion.com", "dai.ly"]);
const INTERNET_ARCHIVE_HOSTS = new Set(["archive.org", "www.archive.org"]);
const MAX_TRANSCRIPT_CHARS = 12000;

export function parseVideoTarget(raw) {
  let url;
  try { url = new URL(raw); } catch { return null; }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  const host = url.hostname.toLowerCase();
  if (INTERNET_ARCHIVE_HOSTS.has(host)) {
    const parts = url.pathname.split("/").filter(Boolean);
    let itemId = "";
    if (parts[0] === "details" && /^[A-Za-z0-9][A-Za-z0-9._-]{1,99}$/.test(parts[1] || "")) {
      itemId = parts[1];
    } else if (parts[0] === "download" &&
      /^[A-Za-z0-9][A-Za-z0-9._-]{1,99}$/.test(parts[1] || "") &&
      /\.(?:mp4|webm|ogv|mpeg)$/i.test(parts[2] || "")) {
      itemId = parts[1];
    }
    if (itemId) {
      return {
        platform: "internet_archive",
        kind: "video",
        id: itemId,
        canonicalUrl: "https://archive.org/details/" + encodeURIComponent(itemId)
      };
    }
    return null;
  }
  if (YOUTUBE_HOSTS.has(host)) {
    let videoId = "";
    if (host.endsWith("youtu.be")) videoId = url.pathname.split("/").filter(Boolean)[0] || "";
    else if (["/watch", "/live"].includes(url.pathname)) videoId = url.searchParams.get("v") || "";
    else if (/^\/(?:embed|shorts)\//.test(url.pathname)) videoId = url.pathname.split("/")[2] || "";
    if (videoId && /^[A-Za-z0-9_-]{6,20}$/.test(videoId)) {
      return { platform: "youtube", kind: "video", id: videoId, canonicalUrl: "https://www.youtube.com/watch?v=" + videoId };
    }
    return null;
  }
  if (VIMEO_HOSTS.has(host)) {
    const parts = url.pathname.split("/").filter(Boolean);
    const videoIndex = parts.findIndex((part, index) => /^\d{5,15}$/.test(part) && (index === parts.length - 1 || parts[index - 1] === "video"));
    const videoId = videoIndex >= 0 ? parts[videoIndex] : "";
    if (!videoId) return null;
    const privacyHash = url.searchParams.get("h");
    const canonicalUrl = "https://vimeo.com/" + videoId + (privacyHash && /^[A-Za-z0-9]{4,32}$/.test(privacyHash) ? "?h=" + encodeURIComponent(privacyHash) : "");
    return { platform: "vimeo", kind: "video", id: videoId, canonicalUrl };
  }
  if (DAILYMOTION_HOSTS.has(host)) {
    const parts = url.pathname.split("/").filter(Boolean);
    if (host === "dai.ly" && /^[A-Za-z0-9]{5,20}$/.test(parts[0] || "")) {
      return { platform: "dailymotion", kind: "video", id: parts[0], canonicalUrl: "https://www.dailymotion.com/video/" + parts[0] };
    }
    const videoIndex = parts.findIndex((part, index) =>
      (part === "video" && /^[A-Za-z0-9]{5,20}$/.test(parts[index + 1] || "")) ||
      (part === "embed" && parts[index + 1] === "video" && /^[A-Za-z0-9]{5,20}$/.test(parts[index + 2] || "")));
    const videoId = videoIndex < 0 ? "" : parts[videoIndex] === "embed" ? parts[videoIndex + 2] : parts[videoIndex + 1];
    if (videoId) return { platform: "dailymotion", kind: "video", id: videoId, canonicalUrl: "https://www.dailymotion.com/video/" + videoId };
    return null;
  }
  if (TWITCH_HOSTS.has(host)) {
    if (host === "player.twitch.tv") {
      const rawVideoId = url.searchParams.get("video") || "";
      const videoId = rawVideoId.replace(/^v/i, "");
      return /^\d{5,20}$/.test(videoId)
        ? { platform: "twitch", kind: "vod", id: videoId, canonicalUrl: "https://www.twitch.tv/videos/" + videoId }
        : null;
    }
    if (host === "clips.twitch.tv") {
      const embedSlug = url.pathname === "/embed" ? url.searchParams.get("clip") || "" : "";
      if (url.pathname === "/embed" && !embedSlug) return null;
      const slug = embedSlug || url.pathname.split("/").filter(Boolean)[0] || "";
      return /^[A-Za-z0-9_-]{4,80}$/.test(slug) ? { platform: "twitch", kind: "clip", id: slug, canonicalUrl: "https://clips.twitch.tv/" + slug } : null;
    }
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts[0] === "videos" && /^\d{5,20}$/.test(parts[1] || "")) {
      return { platform: "twitch", kind: "vod", id: parts[1], canonicalUrl: "https://www.twitch.tv/videos/" + parts[1] };
    }
    if (parts.length >= 3 && parts[1] === "clip" && /^[A-Za-z0-9_-]{4,80}$/.test(parts[2])) {
      return { platform: "twitch", kind: "clip", id: parts[2], channel: parts[0], canonicalUrl: "https://www.twitch.tv/" + parts[0] + "/clip/" + parts[2] };
    }
    if (parts.length === 1 && /^[A-Za-z0-9_]{3,25}$/.test(parts[0])) {
      return { platform: "twitch", kind: "channel", id: parts[0].toLowerCase(), channel: parts[0].toLowerCase(), canonicalUrl: "https://www.twitch.tv/" + parts[0].toLowerCase() };
    }
  }
  return null;
}
