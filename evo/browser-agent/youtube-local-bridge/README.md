# ASTRION E.V.O. YouTube Local Bridge (prototype)

This is the first, deliberately read-only browser-side component of the local YouTube integration.

## Install for development

1. Use desktop Chrome or Edge (the extension workflow is not supported by the standard Android Chrome app).
2. Open the browser's extensions page and enable Developer mode.
3. Choose **Load unpacked** and select this directory.
4. Open a YouTube video, click the ASTRION extension, then choose **Read this video**.

## Current capability

- Reads the active YouTube tab only after a user click.
- Collects visible video title/channel/description, playback state and currently available caption cues.
- Uses only `activeTab` and scripting; it does not request cookies, browsing history, account identity, passwords, or broad browser access.
- Does not download media, bypass sign-in/verification/age/region restrictions, or attempt to access private videos.
- Displays results locally in the popup. **This prototype does not yet transmit data to the E.V.O. server.** The authenticated Native Messaging / local-agent handoff and server-side consent/revocation controls are the next integration stage.

## Security boundary

The extension is not an account-login integration. You sign in directly on YouTube in your own browser. E.V.O. must never receive Google credentials, cookies, session tokens, recovery codes, or verification codes. Only explicitly requested video research data may cross the local bridge, with a visible user-controlled connection and disconnect mechanism before server integration is enabled.
