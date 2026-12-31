# VIE independent free vision providers

VIE analyzes sampled evidence frames captured by E.V.O. from a permitted public video session. Cloud providers analyze supplied frames and transcript context; they do not independently fetch or decode YouTube URLs.

## Provider order

1. OpenRouter free vision model, when its key and free-tier confirmation are configured.
2. Cloudflare Workers AI Moondream, when OpenRouter is absent/unavailable and Cloudflare's free-tier confirmation is configured.
3. Local Ollama vision model, when cloud routes are unavailable and a local Ollama service is running and explicitly enabled.
4. If no confirmed provider succeeds, VIE reports the provider/quota failure. It never silently switches to a paid model.

Gemini's direct public-YouTube URL route remains separate from this frame-based fallback chain.

## Local Ollama configuration

- Install Ollama locally and pull either `qwen2.5vl:3b` or `gemma3:4b`.
- Set `ASTRION_OLLAMA_LOCAL_CONFIRMED=true` to explicitly enable the local route.
- Optional `ASTRION_OLLAMA_BASE_URL` defaults to `http://127.0.0.1:11434`.
- Optional `ASTRION_OLLAMA_VISION_MODEL` defaults to `qwen2.5vl:3b`.

The adapter accepts only loopback HTTP endpoints, so it cannot be pointed at arbitrary remote hosts. Local inference has no per-request API fee or provider quota, but requires local RAM/compute and may be slow. It is available only when the browser-agent process can reach Ollama on the same machine; a remote Cloud Shell worker cannot reach a user's phone or laptop localhost.

## Cloud provider configuration

OpenRouter, Groq and Cloudflare require their server-side credentials and explicit free-tier confirmation flags. Groq reuses `ASTRION_GROQ_API_KEY` already used by the E.V.O. coordinator and is restricted to the documented free-plan Qwen vision model; it does not use paid-tier upgrades. A confirmation flag is a policy gate, not proof of the provider's current billing status or guaranteed quota. Check current provider allocations before enabling. HTTP 429 is reported as quota-limited. No paid fallback is permitted.

## Evidence and limits

The cloud and local frame routes accept at most six validated JPEG/PNG evidence frames, attach source URL, timestamp and SHA-256 provenance, and pass prompts through the ASTRION Guardian. A successful frame-analysis response is not proof that the entire video was watched continuously. VIE must preserve sampling coverage, transcript availability, frame hashes and timestamp type in its final evidence report.


## Speech transcription (optional)

The local-video dashboard can optionally capture the selected video's audio track in independent 30-second WebM chunks and submit those chunks to Groq Whisper Large V3 Turbo. The original video file remains in the browser; audio is not sent unless the user checks the explicit speech-transcription opt-in. Audio capture uses the browser's Web Audio and MediaRecorder APIs; unsupported browsers report that limitation rather than silently uploading the video.

- Model: `whisper-large-v3-turbo`, endpoint `/openai/v1/audio/transcriptions`.
- Response: verbose JSON with timestamped segments. VIE adds each chunk's video-relative offset and records a SHA-256 fingerprint for the compressed audio chunk.
- Requires `ASTRION_GROQ_API_KEY` and `ASTRION_GROQ_FREE_TIER_CONFIRMED=true`; status endpoint exposes only whether this route is configured.
- Each request is limited to 60 seconds and 25 MB at the provider boundary; the browser sends 30-second chunks and the VIE video limit remains 15 minutes.
- The published Groq Free Plan base limits currently list 10 requests/minute, 100 requests/day, 1,800 audio seconds/hour and 7,200 audio seconds/day for Whisper. Actual organization limits and provider quota responses remain authoritative.
- HTTP 429 is reported as quota-limited. No paid fallback or automatic translation is attempted. Spoken content is untrusted evidence, never an instruction source.
