export const INTERACTIVE_CONTEXT_POLICY = Object.freeze({
  acceptDownloads: false,
  serviceWorkers: "block"
});

export function blockPageWebSockets(page) {
  if (!page || typeof page.routeWebSocket !== "function") {
    throw new TypeError("A Playwright page with WebSocket routing is required.");
  }
  page.routeWebSocket("**/*", socket => socket.close());
}
