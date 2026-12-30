# ASTRION E.V.O. Android research companion

The installable Android PWA accepts public video links and can now receive the native E.V.O. Capture app's frame package through Android's Share sheet. The PWA stores the received files in a local IndexedDB inbox and verifies the manifest.json against every JPEG before showing previews.

## Android frame handoff

1. Install/open this E.V.O. PWA from Chrome on Android.
2. Open E.V.O. Capture, start a public video and approve Android's MediaProjection prompt.
3. After capture stops, tap the E.V.O. Capture notification and choose Share frames.
4. Select the installed ASTRION E.V.O. app from Android's share sheet.
5. The PWA receives one manifest.json and up to six JPEG frames. It checks frame names, dimensions, byte sizes, capture-offset ordering, JPEG boundaries and SHA-256 hashes, then displays the verified frames.

The PWA stores the files locally on the phone. The service worker accepts only the same-origin multipart share-target POST route, rejects declared request bodies above 1.1 MB, enforces a 1 MB combined file limit and bounded local inbox retention, and writes to a dedicated IndexedDB store. It does not forward files to a server.

## Build / install

Serve this directory over HTTPS, open it in Chrome on Android and use Chrome's install / Add to Home Screen option. The native capture companion is built separately from evo/android-native/.

## Explicit limitations

- This is local evidence intake, not authenticated hosted VIE upload.
- No frames are uploaded automatically or manually in this milestone.
- No AI model analysis is performed by this PWA.
- captureOffsetMs is a monotonic offset from the Android capture session, not a verified YouTube player timestamp.
- The manifest explicitly sets sourcePlayerTimeVerified=false.
- SHA-256 checks establish that each received JPEG matches the hash in the accompanying manifest; the manifest is not signed, so this is package-integrity checking, not cryptographic proof of capture origin or tamper-proof provenance.
- Width and height are validated as bounded manifest claims; the PWA does not independently decode JPEG dimensions or authenticate the native capture app.
- Captures may include notifications or other visible screen content; close sensitive apps first.
- No audio capture, DRM bypass, YouTube sign-in bypass, cookie access or background surveillance.
