# E.V.O. Authenticated Browser Bridge

Chrome/Edge Manifest V3 extension for a local E.V.O. service on port 41739.

1. Start E.V.O. locally on the same desktop, or use the Codespaces forwarded HTTPS address for port 41739. For Codespaces, copy the server address shown beside the pairing code in the dashboard; the extension will request permission for that exact forwarded origin.
2. Open `chrome://extensions` or `edge://extensions`, enable Developer mode, choose **Load unpacked**, and select this folder.
3. Open `http://127.0.0.1:41739/ui`, generate a one-time pairing code, paste it into the extension popup, and pair.
4. Open a public YouTube watch page, sign in normally if needed, start playback, keep the tab visible, then choose **Capture & analyze**.

At most six resized JPEG screenshots are captured from the active tab. Every frame includes a SHA-256 hash and player media timestamp. Capture stops on verification challenges, tab changes, hidden tabs, paused media, or missing video. It never reads cookies, passwords, page storage, or sign-in forms. The user explicitly initiates capture and analysis. Screenshots include the visible tab; close sensitive windows/notifications first.

Pairing codes expire after five minutes and are single-use. Tokens expire after 12 hours, are scoped to frame-evidence submission, and can all be revoked from the dashboard. Restarting E.V.O. also invalidates them. Optional vision-provider processing remains subject to configured free-tier confirmation and Guardian policy. Desktop Chrome/Edge only; not supported in Chrome for Android.
