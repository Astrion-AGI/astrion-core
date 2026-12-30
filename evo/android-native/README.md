# E.V.O. Android supervised capture prototype
This native companion uses Android MediaProjection only after the user approves the operating-system screen-sharing prompt. It captures up to six JPEG screen samples during an 18-second foreground session and presents Android's share sheet together with a `manifest.json` provenance record. Each record includes a monotonic capture offset, UTC receipt time, dimensions, byte size and SHA-256 hash. It does not capture audio, read app data, access cookies/passwords, run persistent background surveillance, or upload automatically.

## Build
Open this directory in Android Studio or run `gradle :app:assembleDebug` with Android SDK 35 installed.

## Use
1. Open a public YouTube video in the YouTube app or Chrome.
2. Launch E.V.O. Capture and tap **Start supervised capture**.
3. Approve Android's screen-sharing prompt.
4. Return to YouTube and play the video during the 18-second capture window.
5. Share the generated frames to a receiving app.

## Safety and limitation
Captures may include notifications or other visible screen content; close sensitive apps first. No audio, DRM bypass, bot-challenge bypass, or cookie access. The manifest marks its timestamps as `capture_offset` and explicitly states that source-player time is not independently verified. This prototype still creates local evidence only: it is not yet connected to E.V.O.'s authenticated hosted visual-analysis intake; do not describe a capture as AI analysis until a verified result is returned. The share sheet is the only export path and nothing uploads automatically.
