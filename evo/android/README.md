# E.V.O. Android companion (PWA)

First phone-installable shell for E.V.O. It targets Android Chrome and supports Android Web Share Target so a user can share a public video link from YouTube into E.V.O.

## Current capability
- Installable web app when served from HTTPS with manifest and service worker.
- Offline app-shell caching.
- Receives shared title, text and URL from Android's share sheet.
- Validates supported public HTTPS video links.
- Stores up to 50 links in local browser storage on the phone.
- Opens saved links in the user's normal browser or YouTube app.

## Explicit limitations
This is not yet the Android E.V.O. browser agent. It does not sign in to Google, access YouTube cookies, play videos inside a controlled browser, capture screen/audio, extract moving frames, or run visual AI analysis. A saved link is intake metadata only. Never represent it as watched or analyzed.

Google authentication must happen in a user-controlled first-party browser or a purpose-built native flow. Never collect Google passwords, OTPs, session cookies, or exported browser profiles in this app.

## Install after deployment
1. Open the deployed HTTPS URL ending in /evo/android/ in Chrome on Android.
2. Use Chrome's menu → Install app (or Add to Home screen, depending on Chrome version).
3. To add a video, use YouTube → Share → E.V.O.; alternatively paste a supported public video URL into the app.

## Next engineering gates
1. Implement a native Android bridge using MediaProjection only with Android's explicit system consent, or a user-authorized playback surface.
2. Connect the mobile app to an authenticated E.V.O. analysis service without exposing bearer tokens to page JavaScript.
3. Verify actual moving-frame extraction and timestamped evidence on-device.
4. Add Google sign-in only through a supported browser-based OAuth flow; never embed Google login in an untrusted WebView.
5. Run Android install, share-target, offline, privacy, and video playback tests on the target device.

The mobile PWA can be hosted under the repository's GitHub Pages root at /evo/android/ once this branch is merged and Pages deployment is confirmed.