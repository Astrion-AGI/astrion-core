export function createRemoteOrigin({ codespaceName, forwardingDomain, port }) {
  if (!codespaceName || !forwardingDomain || !Number.isInteger(Number(port)) || Number(port) < 1 || Number(port) > 65535) {
    return null;
  }
  return `https://${codespaceName}-${Number(port)}.${forwardingDomain}`;
}

export function isAllowedOrigin(origin, { remoteMode, remoteOrigin, localOrigins = new Set() }) {
  if (!origin) return true;
  if (remoteMode) return !!remoteOrigin && origin === remoteOrigin;
  return localOrigins.has(origin);
}
