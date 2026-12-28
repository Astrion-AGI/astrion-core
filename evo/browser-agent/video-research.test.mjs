import test from "node:test";
import assert from "node:assert/strict";
import { buildVideoResearchSeeds, normalizeVideoCandidate, extractYouTubeCaptionTracks, parseCaptionDocument, rankVideoCandidate } from "./video-research.mjs";

test("creates dedicated YouTube and Twitch discovery seeds", () => {
  const seeds = buildVideoResearchSeeds("Asphalt Legends car handling review");
  assert.equal(seeds.length, 2);
  assert.equal(new URL(seeds[0].url).hostname, "www.youtube.com");
  assert.equal(new URL(seeds[1].url).hostname, "www.twitch.tv");
  assert.equal(seeds[0].source, "youtube_video_search");
});

test("recognizes public YouTube video and Twitch channel URLs only", () => {
  assert.deepEqual(normalizeVideoCandidate("https://youtu.be/abc123"), {
    platform: "youtube", videoId: "abc123", url: "https://youtu.be/abc123", title: ""
  });
  assert.equal(normalizeVideoCandidate("https://www.youtube.com/watch?v=vid42").videoId, "vid42");
  assert.equal(normalizeVideoCandidate("https://www.twitch.tv/racingchannel").platform, "twitch");
  assert.equal(normalizeVideoCandidate("http://www.youtube.com/watch?v=vid42"), null);
  assert.equal(normalizeVideoCandidate("https://www.twitch.tv/directory"), null);
});

test("extracts only safe HTTPS caption tracks with human/automatic labels", () => {
  const tracks = extractYouTubeCaptionTracks({ captions: { playerCaptionsTracklistRenderer: { captionTracks: [
    { languageCode: "en", name: { simpleText: "English" }, baseUrl: "https://www.youtube.com/api/timedtext?v=x" },
    { languageCode: "fr", name: { simpleText: "French" }, kind: "asr", baseUrl: "https://www.youtube.com/api/timedtext?v=x" },
    { languageCode: "xx", baseUrl: "http://invalid.test/caption" }
  ] } } });
  assert.equal(tracks.length, 2);
  assert.equal(tracks[0].kind, "human");
  assert.equal(tracks[1].kind, "automatic");
});

test("parses WebVTT and timed-text caption cues into bounded readable text", () => {
  const cues = parseCaptionDocument("WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nWelcome to the race\n\n00:00:02.000 --> 00:00:03.000\n<font color=white>Turn left</font>");
  assert.deepEqual(cues, ["Welcome to the race", "Turn left"]);
});

test("ranks title matches above unrelated videos", () => {
  assert.ok(rankVideoCandidate({ platform: "youtube", title: "Asphalt Legends handling guide" }, "Asphalt handling") >
    rankVideoCandidate({ platform: "twitch", title: "Cooking stream" }, "Asphalt handling"));
});


test("parses YouTube XML timed-text captions", () => {
  const cues = parseCaptionDocument('<transcript><text start="0" dur="1">Welcome &amp; race</text><text start="1" dur="1">Brake now</text></transcript>');
  assert.deepEqual(cues, ["Welcome & race", "Brake now"]);
});
