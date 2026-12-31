import { readFile } from "node:fs/promises";
import { requestFreeSpeechTranscription } from "./video-speech-transcription.mjs";

const apiKey = String(process.env.ASTRION_GROQ_API_KEY || "").trim();
const freeTierConfirmed = process.env.ASTRION_GROQ_FREE_TIER_CONFIRMED === "true";
if (!apiKey || !freeTierConfirmed) {
  console.log(JSON.stringify({
    status: "not_verified",
    reason: "Groq key or explicit free-tier confirmation is not configured; no provider request was sent.",
    provider: "groq_free",
    billing: "not_verified"
  }, null, 2));
  process.exit(0);
}

const audio = await readFile("./fixtures/nasa-nascar-video.webm");
if (!audio.length || audio.length > 25 * 1024 * 1024) throw new Error("The public-domain video file exceeded Groq's 25 MB free-tier limit.");
const result = await requestFreeSpeechTranscription({
  audioBase64: audio.toString("base64"),
  mimeType: "video/webm",
  videoTitle: "NASA: The Space Race — NASCAR and Kennedy Space Center",
  videoUrl: "https://commons.wikimedia.org/wiki/File:KSC-04-S-00220_(ksc_070704_nasacar).webm",
  timeOffsetSeconds: 0,
  durationSeconds: 86.291,
  language: "en",
  env: { ASTRION_GROQ_API_KEY: apiKey, ASTRION_GROQ_FREE_TIER_CONFIRMED: "true" }
});
const report = {
  status: result.status,
  provider: result.provider || null,
  model: result.model || null,
  sourceVideo: result.videoUrl,
  sourceLicense: "NASA-created U.S. government work, public domain in the United States",
  audioEvidence: result.audioEvidence || null,
  language: result.transcript?.language || null,
  transcript: result.transcript?.text || "",
  timestampedSegments: result.transcript?.segments || [],
  timestampWarnings: result.transcript?.timestampWarnings || [],
  providerReportedDurationSeconds: result.transcript?.providerReportedDurationSeconds ?? null,
  billing: result.billing || "not_verified",
  message: result.message || null
};
console.log(JSON.stringify(report, null, 2));
if (result.status !== "transcribed" || !result.transcript?.text ||
    !Array.isArray(result.transcript.segments) || result.transcript.segments.length === 0) {
  throw new Error("Live Groq free-tier speech transcription did not return timestamped speech segments: " + result.status + ". " + String(result.message || ""));
}
if (!/NASA|NASCAR|engine|Fedewa/i.test(result.transcript.text)) {
  throw new Error("The live transcript did not contain expected speech from the NASA/NASCAR sample; inspect transcript quality.");
}
