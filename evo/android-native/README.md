# E.V.O. Android supervised video capture + analysis bridge

This native Android companion requests Android MediaProjection permission before sampling up to six JPEG screen frames during an 18-second foreground session. Permission and recording are deliberately separate: granting permission does not start capture. The user starts sampling only after opening and playing the target video.

## Build

Open this directory in Android Studio or run `gradle :app:assembleDebug` with Android SDK 35 installed. GitHub Actions builds an APK artifact. For repeatable updates, configure the four repository Actions secrets `ANDROID_SIGNING_KEYSTORE_BASE64`, `ANDROID_SIGNING_STORE_PASSWORD`, `ANDROID_SIGNING_KEY_ALIAS`, and `ANDROID_SIGNING_KEY_PASSWORD` using the owner-held signing bundle. With those secrets configured, CI signs each APK with the same persistent key; without them, CI labels the artifact as temporary-debug-key and it is not suitable for in-place updates. Never commit the keystore or its passwords.

## Capture and analyze

1. Open the public YouTube video in Chrome and pause it at the desired starting point.
2. Open E.V.O. Capture. Enter the E.V.O. server's HTTPS base URL, the existing E.V.O. access key, the video URL, and an optional research question.
3. Tap **Allow screen capture** and approve Android's own screen-sharing prompt. This only grants permission; it does not record.
4. Switch to Chrome, open the target video, and start playback.
5. Return to E.V.O. Capture and tap **I'm at the video — Start capture**. Only this second button starts the 18-second sampling session. Immediately switch back to the playing video; the first sample is delayed briefly to allow the app switch.
6. Return to E.V.O. Capture from its notification. Review the captured-frame count, then tap **Send captured frames to E.V.O. for analysis**.

The app signs in through the E.V.O. login flow, uploads only the six-or-fewer JPEG samples, and displays the returned analysis or an explicit provider-unavailable result.

The access key is used in memory for the login request and is not written to app preferences. The app stores captured images only in its private cache directory. No cookies from Chrome or YouTube are accessed or copied.

## Network reachability and security

The Android app requires an HTTPS URL that the phone can reach. A GitHub Codespaces port configured as **Private** is not reachable by this standalone app without GitHub's browser authentication. Do not change the port to Public merely to make this work: public exposure requires a separate owner-approved security review. The service's `/mobile-bootstrap` endpoint exposes only the same login CSRF bootstrap already embedded in the public dashboard; the video upload endpoint still requires the E.V.O. access key, an authenticated session cookie, and a session CSRF proof.

## Evidence and limitations

- The app captures visible screen pixels only after explicit Android permission and the user's separate Start capture action. Close notifications and sensitive apps first.
- Captured timestamps are elapsed time from the beginning of the capture session, not verified YouTube player timestamps. The AI must treat them as approximate sample times.
- Android/YouTube may blank protected video surfaces. If the resulting images do not contain decoded video pixels, E.V.O. must report that limitation rather than invent visual observations.
- This build does not capture audio, extract DRM-protected streams, bypass sign-in/CAPTCHA challenges, or copy browser cookies.
- Successful upload is not the same as successful AI analysis. A verified analysis response is required before claiming E.V.O. watched and understood the video.
