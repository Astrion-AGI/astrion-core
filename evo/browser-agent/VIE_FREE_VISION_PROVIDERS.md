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
