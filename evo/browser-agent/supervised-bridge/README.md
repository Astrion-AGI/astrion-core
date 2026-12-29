# E.V.O. Supervised Browser Bridge (experimental)

This first bridge milestone is **explicit, one-way evidence capture** from the browser tab you click on. It does not remotely browse, click, type, submit, or export cookies/passwords.

## Data flow
1. User opens a public HTTPS page in Chrome.
2. User clicks the extension toolbar icon.
3. Extension captures only the visible tab screenshot and its title/URL.
4. Chrome Native Messaging launches the local Node host.
5. The host reads the local E.V.O. API token file and posts to the fixed loopback endpoint `127.0.0.1:41739`.
6. The local E.V.O. service places the bounded evidence in an in-memory inbox.

No screenshot is sent to a cloud service. The host has no arbitrary URL, shell, filesystem, or browser-control command.

## Install (desktop Chrome)
1. Start the local E.V.O. browser agent on the same computer (Node 20+).
2. Open `chrome://extensions`, enable Developer mode, choose **Load unpacked**, and select this directory.
3. Copy the extension ID shown by Chrome.
4. From this directory run: `node install-native-host.mjs YOUR_EXTENSION_ID`.
5. Restart Chrome. Open a public HTTPS page and click the E.V.O. extension icon.

The extension requires the local agent's token file at `/tmp/astrion-evo-api-token` by default. Override with `ASTRION_EVO_API_TOKEN_FILE` for other setups. The local agent must be running on port 41739. On Windows, the installer registers the native host under the current user's `HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts` key and does not require administrator privileges.

## Android
Chrome for Android does not support desktop Chrome extensions or Native Messaging. This package is a desktop bridge milestone; it does not enable extension installation on the Samsung phone. A native Android MediaProjection companion would be a separate implementation and requires Android's explicit screen-capture consent.

## Safety
- User click required for every capture.
- HTTPS pages only.
- Screenshot capped at approximately 1 MB.
- Native host connects only to the fixed loopback E.V.O. endpoint.
- No cookies, credentials, DOM form contents, or browser profile files are read.
- No remote command channel or background tab monitoring.
- Inbox is memory-only and cleared when E.V.O. restarts.
