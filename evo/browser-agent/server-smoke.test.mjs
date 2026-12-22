import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import path from "node:path";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

async function freePort() {
  const server = createServer();
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  await new Promise(resolve => server.close(resolve));
  return port;
}

test("Codespaces server serves dashboard and permits only its exact forwarded origin", async () => {
  const port = await freePort();
  const origin = `https://astrion-ci-${port}-${port}.app.github.dev`;
  const child = spawn(process.execPath, ["server.mjs"], {
    cwd: here,
    env: {
      ...process.env,
      ASTRION_BROWSER_REMOTE: "1",
      ASTRION_BROWSER_PORT: String(port),
      CODESPACES: "true",
      CODESPACE_NAME: `astrion-ci-${port}`,
      GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN: "app.github.dev"
    },
    stdio: ["ignore", "pipe", "pipe"]
  });
  let stdout = "";
  child.stdout.on("data", chunk => { stdout += chunk.toString(); });

  const base = `http://127.0.0.1:${port}`;
  try {
    let health;
    for (let i = 0; i < 30; i++) {
      try {
        health = await fetch(`${base}/health`);
        if (health.ok) break;
      } catch {}
      await new Promise(resolve => setTimeout(resolve, 250));
    }
    assert.ok(health?.ok, "server should start and answer its health endpoint");
    const healthInfo = await health.json();
    assert.equal(healthInfo.service, "ASTRION E.V.O. Browser Agent");
    assert.equal(healthInfo.version, "0.3.2");
    assert.equal((await fetch(base + "/diagnostics")).status, 401);
    const internal = (await readFile("/tmp/astrion-evo-api-token", "utf8")).trim();
    const diagnosticsResponse = await fetch(base + "/diagnostics", { headers: { authorization: "Bearer " + internal } });
    assert.equal(diagnosticsResponse.status, 200);
    const diagnostics = await diagnosticsResponse.json();
    assert.equal(diagnostics.status, "online");
    assert.equal(diagnostics.mode, "codespaces");
    assert.equal(diagnostics.host, "0.0.0.0");
    assert.equal(diagnostics.port, port);
    assert.equal(diagnostics.codespacesEnvironmentDetected, true);
    assert.equal(diagnostics.codespaceNamePresent, true);
    assert.equal(diagnostics.forwardingDomainPresent, true);
    assert.equal(diagnostics.dashboardOriginConfigured, true);
    assert.equal(diagnostics.portListening, true);
    let token;
    for (let i = 0; i < 20 && !token; i++) {
      try { token = (await readFile("/tmp/astrion-evo-api-token", "utf8")).trim(); } catch {}
      if (!token) await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.match(token || "", /^[a-f0-9]{64}$/, "server should create a private worker API token file");

    const dashboard = await fetch(base + "/ui");
    assert.equal(dashboard.status, 200);
    assert.match(await dashboard.text(), /ASTRION \/ E\.V\.O\./);
    assert.equal(dashboard.headers.get("set-cookie"), null, "anonymous visitors must not receive a session");
    const login = key => fetch(base + "/login", { method: "POST", headers: { Origin: origin, "Content-Type": "application/json" }, body: JSON.stringify({ key }) });
    const wrong = await login("wrong");
    assert.equal(wrong.status, 401);
    assert.equal(wrong.headers.get("set-cookie"), null);
    const right = await login((await readFile("/tmp/astrion-evo-access-key", "utf8")).trim());
    assert.equal(right.status, 200);
    const setCookie = right.headers.get("set-cookie") || "";
    const sessionCookie = setCookie.match(/(?:^|,\\s*)evo_session=([^;]+)/)?.[1];
    assert.ok(sessionCookie, "dashboard should issue an HttpOnly session cookie");
    assert.match(setCookie, /HttpOnly/i);
    assert.match(setCookie, /SameSite=Strict/i);
    assert.match(setCookie, /Secure/i);

    const unauthenticated = await fetch(base + "/status");
    assert.equal(unauthenticated.status, 401, "private API should reject requests without a session");
    const cookieStatus = await fetch(base + "/status", {
      headers: { Cookie: `evo_session=${sessionCookie}` }
    });
    assert.equal(cookieStatus.status, 200, "session cookie should authenticate the dashboard API");
    const cookieStatusBody = await cookieStatus.json();
    assert.equal(cookieStatusBody.status, "ready");

    const navigation = await fetch(base + "/navigate", {
      method: "POST",
      headers: { Origin: origin, Cookie: `evo_session=${sessionCookie}`, "Content-Type": "application/json" },
      body: JSON.stringify({ url: "https://example.com/" })
    });
    const navigationText = await navigation.text();
    assert.equal(navigation.status, 200, navigationText);
    const navigationResult = JSON.parse(navigationText);
    assert.equal(navigationResult.page.url, "https://example.com/");
    assert.match(navigationResult.page.title, /Example Domain/);

    const preflight = await fetch(base + "/status", {
      method: "OPTIONS",
      headers: {
        Origin: origin,
        "Access-Control-Request-Method": "GET",
        "Access-Control-Request-Headers": "authorization,content-type"
      }
    });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get("access-control-allow-origin"), origin);
    assert.match(preflight.headers.get("access-control-allow-headers") || "", /authorization/i);

    const rejected = await fetch(base + "/status", {
      headers: { Origin: "https://untrusted.example" }
    });
    assert.equal(rejected.status, 403);
    const rejectedBody = await rejected.json();
    assert.equal(rejectedBody.receivedOrigin, "https://untrusted.example");
    assert.equal(rejectedBody.expectedOrigin, origin);
    assert.equal(rejectedBody.remoteMode, true);
  } finally {
    child.kill("SIGTERM");
    await new Promise(resolve => child.once("exit", resolve));
  }
});
