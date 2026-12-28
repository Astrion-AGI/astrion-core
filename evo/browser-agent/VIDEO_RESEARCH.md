# E.V.O. video research

Status: staged implementation on feat/evo-video-research-pipeline.

## Current capabilities

- General web research seeds include dedicated YouTube video and Twitch channel search pages.
- Public YouTube video and Twitch channel URLs can be normalized as research candidates.
- Available YouTube caption-track metadata can be identified from a public player response; WebVTT and XML timed-text can be parsed.
- The browser dashboard exposes a video-frame research panel at POST /research/video.
- The endpoint accepts one public YouTube URL and one to four selected timestamps (0–3600 seconds), seeks the visible video element, captures JPEG stills in memory, and closes its temporary tab.
- Captured stills are sent to the pinned free OpenRouter model google/gemma-4-31b-it:free only when ASTRION_OPENROUTER_API_KEY and ASTRION_OPENROUTER_FREE_TIER_CONFIRMED=true are present.
- Model output is structured into observations, visual lessons, mobile optimizations, original Racing tasks and uncertainty. It is research only; no code, files, commits or deployments are authorized.

## Safety and cost bounds

- Public HTTPS YouTube hosts only; redirect host is revalidated and DNS is checked through the existing public-network policy.
- WebSockets are blocked; no account login, CAPTCHA bypass, form submission, upload or external commitment.
- At most four selected frames; each JPEG is capped at 1.5 MB, and model input is bounded.
- Vision requests are restricted to OpenRouter and an explicitly free :free model. Paid provider fallback is rejected.
- One video-analysis request per minute per server process.
- If the free provider key or explicit free-tier confirmation is missing, frame capture and model submission do not start.
- Twitch channel discovery is present; Twitch live/VOD frame capture is not implemented yet.
- YouTube video seeking can fail if the platform blocks playback, the media is unavailable, or the selected timestamp is not seekable. The endpoint reports failure rather than bypassing access controls.

## Validation

Unit tests cover URL/timestamp bounds, redirects, tab cleanup, frame limits, free-only multimodal request construction, structured analysis validation and missing credentials. CI must pass before this staged work is treated as validated.