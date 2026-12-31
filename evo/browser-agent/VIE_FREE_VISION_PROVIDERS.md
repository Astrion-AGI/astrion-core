# VIE independent free vision providers

VIE can analyze sampled evidence frames captured by E.V.O. from a permitted public video session. These adapters analyze supplied frames and transcript context; they do not independently fetch or decode a YouTube URL.

## Provider order

1. OpenRouter free vision model, when its key and free-tier confirmation are configured.
2. Cloudflare Workers AI Moondream, when OpenRouter is absent/unavailable and Cloudflare's free-tier confirmation is configured.
3. Groq Vision, when earlier routes are unavailable and Groq's free-tier confirmation is configured.
4. If no confirmed provider succeeds, VIE reports the provider/quota failure. It never silently switches to a paid model.

Gemini's direct public-YouTube URL route remains separate from this frame-based fallback chain.

## Groq configuration

- `ASTRION_GROQ_VISION_API_KEY` (or existing `GROQ_API_KEY`): server-side key.
- `ASTRION_GROQ_FREE_TIER_CONFIRMED=true`: explicit owner confirmation that this key/model is to be used only under an available free allocation.
- `ASTRION_GROQ_VISION_MODEL`: optional; currently allowlisted value is `qwen/qwen3.8-27b`.

The Groq route accepts at most six validated JPEG/PNG evidence frames per analysis, sends them in batches of three to match Groq's current per-request image limit, attaches source URL, timestamp and SHA-256 provenance, and passes prompts through the ASTRION Guardian. It returns structured analysis and identifies the provider/model.

## Important limits

Free allocations, supported models and provider availability can change. A free-tier confirmation flag is a policy gate, not proof of a provider's current billing status or guaranteed quota. Confirm current allocation in the provider dashboard before enabling it. HTTP 429 is reported as quota-limited. No paid fallback is permitted.

A successful frame-analysis response is not proof that the entire video was watched continuously. VIE must preserve sampling coverage, transcript availability, frame hashes and timestamp type in its final evidence report.
