// Sentry is optional at runtime: no DSN means no telemetry is sent.
// Loaded through Node's --import hook before the E.V.O. server modules.
const dsn = process.env.SENTRY_DSN?.trim();
if (dsn) {
  const Sentry = await import("@sentry/node");
  Sentry.init({
    dsn,
    environment: process.env.SENTRY_ENVIRONMENT || (process.env.CODESPACES === "true" ? "development" : "production"),
    release: process.env.SENTRY_RELEASE || undefined,
    sendDefaultPii: false,
    tracesSampleRate: 0,
    beforeSend(event) {
      // Do not attach user identity or request payloads to error events.
      if (event.user) delete event.user;
      if (event.request) {
        delete event.request.data;
        delete event.request.cookies;
        delete event.request.headers;
      }
      return event;
    }
  });
  globalThis.__ASTRION_SENTRY__ = Sentry;
  console.log("ASTRION E.V.O. Sentry error monitoring enabled.");
}
