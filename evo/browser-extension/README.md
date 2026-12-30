# E.V.O. Authenticated Browser Bridge

A supervised Chrome/Edge Manifest V3 extension for sending user-consented visual evidence from an already-authenticated YouTube tab to E.V.O. on a desktop.

1. Start E.V.O. locally on the same desktop, or use the current Codespaces forwarded HTTPS origin for port 41739.
2. Load this folder using `chrome://extensions` or `edge://extensions` with Developer mode enabled.
3. Open the E.V.O. dashboard, generate a one-time pairing code, and enter the server origin and code in the extension popup.
4. Open a public YouTube watch page, sign in normally if needed, start playback, keep the tab visible, and choose **Capture & analyze**.

Capture is user-initiated and limited to six resized JPEG screenshots. Every frame includes a SHA-256 hash and playback timestamp. Capture fails closed on known verification/challenge screens, paused or non-advancing playback, hidden tabs, tab changes, and missing video elements. The extension does not read cookies, passwords, page storage, or sign-in forms. Screenshots show the visible tab; close sensitive windows and notifications before capture.

Pairing codes are single-use and expire after five minutes. Tokens expire after 12 hours, are scoped to frame-evidence submission, and can be revoked from the dashboard. Restarting E.V.O. invalidates in-memory tokens. Optional vision analysis remains subject to ASTRION's free-tier confirmation and Guardian policy.

Desktop Chrome/Edge only. Chrome on Android does not support desktop extensions; Android capture remains on the separate MediaProjection companion.
