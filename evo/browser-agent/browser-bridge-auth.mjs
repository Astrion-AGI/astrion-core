import { createHash, randomBytes } from "node:crypto";
const digest = value => createHash("sha256").update(String(value), "utf8").digest("hex");
export function createBrowserBridgeAuth({ now = () => Date.now(), pairingTtlMs = 300000, sessionTtlMs = 43200000 } = {}) {
  let pairing = null; const sessions = new Map();
  return {
    issuePairingCode() { const code = randomBytes(16).toString("hex"); pairing = { hash: digest(code), expiresAt: now() + pairingTtlMs }; return code; },
    pair(code) { if (typeof code !== "string" || !/^[a-f0-9]{32}$/i.test(code) || !pairing || pairing.expiresAt < now() || digest(code) !== pairing.hash) throw new Error("Invalid or expired pairing code."); pairing = null; const token = randomBytes(32).toString("hex"); sessions.set(digest(token), now() + sessionTtlMs); return token; },
    authenticate(token) { if (typeof token !== "string" || !/^[a-f0-9]{64}$/i.test(token)) return false; const hash = digest(token), expires = sessions.get(hash); if (!expires) return false; if (expires < now()) { sessions.delete(hash); return false; } return true; },
    revokeAll() { pairing = null; sessions.clear(); },
    get activeSessions() { return sessions.size; }
  };
}
