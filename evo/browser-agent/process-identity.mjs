export function splitProcField(value) {
  return String(value || "").split(String.fromCharCode(0)).filter(Boolean);
}

export function isExpectedServerProcess({ cmdline, cwd, environment, app, server, port }) {
  const args = splitProcField(cmdline);
  const env = splitProcField(environment);
  const commandMatches = args.includes(server) ||
    (cwd === app && args.some(arg => arg === "server.mjs" || arg.endsWith("/server.mjs")));
  const configuredPort = env.find(value => value.startsWith("ASTRION_BROWSER_PORT="));
  return cwd === app && commandMatches &&
    (!configuredPort || configuredPort === "ASTRION_BROWSER_PORT=" + port);
}
