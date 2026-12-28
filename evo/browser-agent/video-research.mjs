export function buildVideoResearchSeeds(query) {
  const clean = String(query || "").trim().slice(0, 300);
  if (!clean) return [];
  const youtube = new URL("https://www.youtube.com/results");
  youtube.searchParams.set("search_query", clean);
  const twitch = new URL("https://www.twitch.tv/search");
  twitch.searchParams.set("term", clean);
  return [
    { url: youtube.href, source: "youtube_video_search", query: clean },
    { url: twitch.href, source: "twitch_channel_search", query: clean }
  ];
}

export function normalizeVideoCandidate(rawUrl, label = "") {
  let url;
  try { url = new URL(rawUrl); } catch { return null; }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  const host = url.hostname.toLowerCase();
  let platform = null;
  let videoId = null;
  if (host === "youtu.be") {
    platform = "youtube";
    videoId = url.pathname.split("/").filter(Boolean)[0] || null;
  } else if (host === "www.youtube.com" || host === "youtube.com" || host === "m.youtube.com") {
    if (url.pathname === "/watch") videoId = url.searchParams.get("v");
    else if (/^\/(?:shorts|live|embed)\//.test(url.pathname)) videoId = url.pathname.split("/")[2] || null;
    if (videoId) platform = "youtube";
  } else if (host === "www.twitch.tv" || host === "twitch.tv" || host === "m.twitch.tv") {
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts.length === 1 && !["directory", "search", "videos", "downloads", "settings"].includes(parts[0])) {
      platform = "twitch";
    }
  }
  if (!platform) return null;
  return { platform, videoId, url: url.href, title: String(label || "").replace(/\s+/g, " ").trim().slice(0, 180) };
}

export function extractYouTubeCaptionTracks(playerResponse) {
  const tracks = playerResponse?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
  if (!Array.isArray(tracks)) return [];
  return tracks.slice(0, 30).map(track => ({
    languageCode: String(track.languageCode || "").slice(0, 24),
    name: String(track.name?.simpleText || "").slice(0, 100),
    kind: track.kind === "asr" ? "automatic" : "human",
    url: typeof track.baseUrl === "string" && track.baseUrl.startsWith("https://") ? track.baseUrl : null
  })).filter(track => track.url);
}

export function parseCaptionDocument(raw) {
  const text = String(raw || "").replace(/^\uFEFF/, "").replace(/\r/g, "");
  const xmlCues = [...text.matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/gi)].map(match => match[1].replace(/<[^>]*>/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim()).filter(Boolean);
  if (xmlCues.length) return xmlCues.slice(0, 2000).map(cue => cue.slice(0, 500));
  const lines = text.split("\n");
  const cues = [];
  let index = 0;
  while (index < lines.length) {
    const timingIndex = lines[index].includes("-->") ? index : (lines[index + 1]?.includes("-->") ? index + 1 : -1);
    if (timingIndex < 0) { index += 1; continue; }
    const timing = lines[timingIndex].match(/(\d{2}:)?\d{2}:\d{2}[.,]\d{3}\s+-->\s+(\d{2}:)?\d{2}:\d{2}[.,]\d{3}/);
    if (!timing) { index = timingIndex + 1; continue; }
    const cueLines = [];
    index = timingIndex + 1;
    while (index < lines.length && lines[index].trim()) {
      if (!lines[index].includes("-->")) cueLines.push(lines[index].replace(/<[^>]*>/g, " "));
      index += 1;
    }
    const cueText = cueLines.join(" ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim();
    if (cueText) cues.push(cueText.slice(0, 500));
  }
  return cues.slice(0, 2000);
}

export function rankVideoCandidate(candidate, query) {
  const haystack = (String(candidate?.title || "") + " " + String(candidate?.url || "")).toLowerCase();
  const terms = String(query || "").toLowerCase().split(/[^a-z0-9]+/).filter(term => term.length > 2);
  const matches = terms.filter(term => haystack.includes(term)).length;
  const platformBonus = candidate?.platform === "youtube" || candidate?.platform === "twitch" ? 1 : 0;
  return matches * 3 + platformBonus;
}
