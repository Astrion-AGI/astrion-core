import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createServer } from "node:net";
import path from "node:path";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { Script } from "node:vm";

const here = path.dirname(fileURLToPath(import.meta.url));

async function freePort() {
  const server = createServer();
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  await new Promise(resolve => server.close(resolve));
  return port;
}

test("Codespaces dashboard accepts rewritten same-origin POSTs only with CSRF proof and rejects hostile origins", async () => {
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
      GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN: "app.github.dev",
      ASTRION_OPENROUTER_API_KEY: "test-openrouter-secret-never-return-this",
      ASTRION_EVO_TEST_MODE: "true",
      ASTRION_EVO_FREE_PROVIDER: "openrouter",
      ASTRION_OPENROUTER_FREE_TIER_CONFIRMED: "true"
    },
    stdio: ["ignore", "pipe", "pipe"]
  });
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", chunk => { stdout += chunk.toString(); });
  child.stderr.on("data", chunk => { stderr += chunk.toString(); });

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
    assert.ok(health?.ok, "server should start and answer its health endpoint; stderr=" + stderr.slice(-2000) + "; stdout=" + stdout.slice(-1000));
    const healthInfo = await health.json();
    assert.equal(healthInfo.service, "ASTRION E.V.O. Browser Agent");
    assert.equal(healthInfo.version, "0.5.0");
    assert.deepEqual(healthInfo.planner, {
      provider: "openrouter",
      supported: true,
      configured: true,
      model: "openrouter/free"
    }, "public health should expose only non-sensitive provider readiness metadata");
    assert.doesNotMatch(JSON.stringify(healthInfo), /test-openrouter-secret-never-return-this/, "public health must never expose provider secrets");
    assert.equal((await fetch(base + "/diagnostics")).status, 401);
    const internal = (await readFile("/tmp/astrion-evo-api-token", "utf8")).trim();
    const diagnosticsResponse = await fetch(base + "/diagnostics", { headers: { authorization: "Bearer " + internal } });
    assert.equal(diagnosticsResponse.status, 200);
    const diagnostics = await diagnosticsResponse.json();
    assert.equal(diagnostics.status, "online");
    assert.equal(diagnostics.mode, "codespaces");
    assert.equal(diagnostics.browserHeadless, true);
    assert.equal(diagnostics.interactiveAuthentication, "unavailable_in_codespaces_headless_mode");
    assert.equal(diagnostics.remoteAuthenticationBridge, "not_implemented");
    assert.equal(diagnostics.host, "0.0.0.0");
    assert.equal(diagnostics.port, port);
    assert.equal(diagnostics.codespacesEnvironmentDetected, true);
    assert.equal(diagnostics.codespaceNamePresent, true);
    assert.equal(diagnostics.forwardingDomainPresent, true);
    assert.equal(diagnostics.dashboardOriginConfigured, true);
    assert.equal(diagnostics.portListening, true);
    assert.equal(diagnostics.plannerConfigured, true);
    assert.deepEqual(diagnostics.freeTierPlanner, { provider: "openrouter", ready: true });
    assert.doesNotMatch(JSON.stringify(diagnostics), /test-openrouter-secret-never-return-this/);
    assert.equal(diagnostics.plannerProvider, "openrouter");
    assert.equal(diagnostics.plannerProviderSupported, true);
    assert.equal(diagnostics.plannerModel, "openrouter/free");
    assert.equal(diagnostics.plannerCredentialVariable, "ASTRION_OPENROUTER_API_KEY");
    let token;
    for (let i = 0; i < 20 && !token; i++) {
      try { token = (await readFile("/tmp/astrion-evo-api-token", "utf8")).trim(); } catch {}
      if (!token) await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.match(token || "", /^[a-f0-9]{64}$/, "server should create a private worker API token file");

    let pairingMatch;
    for (let i = 0; i < 30 && !pairingMatch; i++) {
      pairingMatch = stdout.match(/Phone pairing link \(one use, expires in 10 minutes; do not share\): (https:\/\/[^\s#]+\/ui#evo_pair=([a-f0-9]{64}))/);
      if (!pairingMatch) await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.ok(pairingMatch, "remote startup should print a one-tap pairing link");
    assert.equal(new URL(pairingMatch[1]).origin, origin, "pairing link must target the configured Codespaces origin");
    const pairingToken = pairingMatch[2];

    const dashboard = await fetch(base + "/ui");
    assert.equal(dashboard.status, 200);
    const dashboardText = await dashboard.text();
    const scriptStart = dashboardText.indexOf("<script>") + "<script>".length;
    const scriptEnd = dashboardText.indexOf("</script>", scriptStart);
    const dashboardScript = scriptStart >= "<script>".length && scriptEnd > scriptStart ? dashboardText.slice(scriptStart, scriptEnd) : "";
    assert.ok(dashboardScript, "dashboard must contain its inline controller script");
    assert.doesNotThrow(() => new Script(dashboardScript), "dashboard JavaScript must parse before it is served");
    assert.match(dashboardText, /ASTRION \/ E\.V\.O\./);
    assert.match(dashboardText, /getDisplayMedia/, "VIE should expose a user-controlled video-tab capture fallback");
    assert.match(dashboardText, /timestampKind/, "The dashboard must distinguish capture offsets from player timestamps");
    assert.match(dashboardText, /verifiedPlayback/, "VIE must report completion only after observed media-time playback");
    assert.match(dashboardText, /VIE partial · no verified playback/, "Metadata-only sessions must not be labeled complete");
    assert.equal(dashboard.headers.get("set-cookie"), null, "anonymous visitors must not receive a session");
    assert.match(dashboard.headers.get("permissions-policy") || "", /display-capture=\(self\)/);
    assert.match(dashboard.headers.get("content-security-policy") || "", /media-src 'self' blob:/);
    const loginCsrf = dashboardText.match(/const LOGIN_CSRF_TOKEN="([a-f0-9]{64})"/)?.[1];
    assert.ok(loginCsrf, "dashboard must receive a fresh pre-login CSRF token");
    assert.doesNotMatch(dashboardText, /__EVO_LOGIN_CSRF_TOKEN__/);
    assert.doesNotMatch(dashboardText, new RegExp(pairingToken), "pairing token must stay in the URL fragment, not the HTML response");
    assert.match(dashboardText, /get\("evo_pair"\)/, "dashboard should consume a pairing token from the URL fragment");
    const rewrittenOrigin = `https://localhost:${port}`;
    const login = (key, csrf = loginCsrf) => fetch(base + "/login", { method: "POST", headers: { Origin: rewrittenOrigin, "Content-Type": "application/json", "x-evo-csrf": csrf }, body: JSON.stringify({ key }) });
    const missingLoginCsrf = await fetch(base + "/login", { method: "POST", headers: { Origin: rewrittenOrigin, "Content-Type": "application/json" }, body: JSON.stringify({ key: "wrong" }) });
    assert.equal(missingLoginCsrf.status, 403, "login must reject requests without the pre-login CSRF proof");
    const wrong = await login("wrong");
    assert.equal(wrong.status, 401);
    assert.equal(wrong.headers.get("set-cookie"), null);
    const paired = await fetch(base + "/login", { method: "POST", headers: { Origin: rewrittenOrigin, "Content-Type": "application/json", "x-evo-csrf": loginCsrf }, body: JSON.stringify({ pairingToken }) });
    assert.equal(paired.status, 200, "one-tap pairing token should authenticate once");
    const reusedPairing = await fetch(base + "/login", { method: "POST", headers: { Origin: rewrittenOrigin, "Content-Type": "application/json", "x-evo-csrf": loginCsrf }, body: JSON.stringify({ pairingToken }) });
    assert.equal(reusedPairing.status, 401, "pairing token must be one-use");
    const right = await login((await readFile("/tmp/astrion-evo-access-key", "utf8")).trim());
    assert.equal(right.status, 200, "manual access-key login should remain available as fallback");
    const loginBody = await right.json();
    assert.match(loginBody.csrfToken, /^[a-f0-9]{64}$/);
    const setCookie = right.headers.get("set-cookie") || "";
    const sessionCookie = setCookie.match(/evo_session=([^;]+)/)?.[1];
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
    assert.equal(cookieStatusBody.aiPlannerConfigured, true);
    assert.equal(cookieStatusBody.aiProvider, "openrouter");
    assert.equal(cookieStatusBody.aiProviderSupported, true);
    assert.equal(cookieStatusBody.aiModel, "openrouter/free");
    assert.equal(cookieStatusBody.aiCredentialVariable, "ASTRION_OPENROUTER_API_KEY");
    assert.doesNotMatch(JSON.stringify({ diagnostics, cookieStatusBody }), /test-openrouter-secret-never-return-this/);

    const csrfResponse = await fetch(base + "/csrf", { headers: { Cookie: `evo_session=${sessionCookie}` } });
    assert.equal(csrfResponse.status, 200);
    const sessionCsrf = (await csrfResponse.json()).csrfToken;
    const coordinatorStatusResponse = await fetch(base + "/coordinator/status", { headers: { Cookie: `evo_session=${sessionCookie}` } });
    assert.equal(coordinatorStatusResponse.status, 200);
    const coordinatorStatus = await coordinatorStatusResponse.json();
    assert.equal(coordinatorStatus.ready, false, "all four free-tier workers must be configured before coordination");
    assert.equal(coordinatorStatus.groqReady, false);
    assert.equal(coordinatorStatus.openrouterReady, true);
    assert.equal(coordinatorStatus.clodReady, false);
    assert.equal(coordinatorStatus.cloudflareReady, false);
    assert.equal(coordinatorStatus.clodDailySafetyCap, 10);
    assert.equal(coordinatorStatus.providers.auditor, "clod/gemma-4-31b-it");
    assert.equal(coordinatorStatus.cloudflareDailySafetyCap, 10);
    assert.equal(coordinatorStatus.executionEnabled, false);
    const coordinatorHistory = await fetch(base + "/coordinator/history", { headers: { Cookie: `evo_session=${sessionCookie}` } });
    assert.deepEqual((await coordinatorHistory.json()).records, []);
    const coordinatorWithoutCsrf = await fetch(base + "/coordinator", {
      method: "POST", headers: { Origin: rewrittenOrigin, Cookie: `evo_session=${sessionCookie}`, "Content-Type": "application/json" },
      body: JSON.stringify({ task: { domain: "research", objective: "test" } })
    });
    assert.equal(coordinatorWithoutCsrf.status, 403, "coordinator mutations must require the same CSRF protection as other writes");
    const coordinatorLocked = await fetch(base + "/coordinator", {
      method: "POST", headers: { Origin: rewrittenOrigin, Cookie: `evo_session=${sessionCookie}`, "Content-Type": "application/json", "x-evo-csrf": sessionCsrf },
      body: JSON.stringify({ task: { domain: "research", objective: "test" } })
    });
    assert.equal(coordinatorLocked.status, 400, "coordinator must fail closed when the Groq worker is not confirmed");
    assert.match((await coordinatorLocked.json()).error, /free_tier_not_confirmed/);
    assert.equal(sessionCsrf, loginBody.csrfToken, "CSRF token must be bound to the authenticated session");
    const missingMutationCsrf = await fetch(base + "/navigate", {
      method: "POST", headers: { Origin: rewrittenOrigin, Cookie: `evo_session=${sessionCookie}`, "Content-Type": "application/json" },
      body: JSON.stringify({ url: "https://example.com/" })
    });
    assert.equal(missingMutationCsrf.status, 403, "authenticated mutations must reject missing CSRF proof");
    const wrongMutationCsrf = await fetch(base + "/navigate", {
      method: "POST", headers: { Origin: rewrittenOrigin, Cookie: `evo_session=${sessionCookie}`, "Content-Type": "application/json", "x-evo-csrf": "0".repeat(64) },
      body: JSON.stringify({ url: "https://example.com/" })
    });
    assert.equal(wrongMutationCsrf.status, 403, "authenticated mutations must reject forged CSRF proof");
    const firstInspect = await fetch(base + "/inspect", { headers: { authorization: "Bearer " + internal } });
    const firstInspectText = await firstInspect.text();
    assert.equal(firstInspect.status, 200, firstInspectText);
    const firstInspectResult = JSON.parse(firstInspectText);
    assert.equal(firstInspectResult.page.url, "about:blank", "a first inspect should initialize and inspect a fresh browser page");

    const navigation = await fetch(base + "/navigate", {
      method: "POST",
      headers: { Origin: rewrittenOrigin, Cookie: `evo_session=${sessionCookie}`, "Content-Type": "application/json", "x-evo-csrf": sessionCsrf },
      body: JSON.stringify({ url: "https://example.com/" })
    });
    const navigationText = await navigation.text();
    assert.equal(navigation.status, 200, navigationText);
    const navigationResult = JSON.parse(navigationText);
    const navigationUrl = new URL(navigationResult.page.url);
    assert.equal(navigationUrl.origin, "https://example.com");
    assert.equal(navigationUrl.pathname, "/");
    assert.match(navigationResult.page.title, /Example Domain/);
    const researchWithoutCsrf = await fetch(base + "/research", {
      method: "POST",
      headers: { Origin: rewrittenOrigin, Cookie: `evo_session=${sessionCookie}`, "Content-Type": "application/json" },
      body: JSON.stringify({ targetUrl: "https://example.com/", maxPages: 1, maxTextChars: 1000 })
    });
    assert.equal(researchWithoutCsrf.status, 403, "Research must require the same authenticated CSRF proof as other browser mutations.");
    const researchResponse = await fetch(base + "/research", {
      method: "POST",
      headers: { Origin: rewrittenOrigin, Cookie: `evo_session=${sessionCookie}`, "Content-Type": "application/json", "x-evo-csrf": sessionCsrf },
      body: JSON.stringify({ targetUrl: "https://example.com/", maxPages: 1, maxTextChars: 1000 })
    });
    const researchText = await researchResponse.text();
    assert.equal(researchResponse.status, 200, researchText);
    const researchResult = JSON.parse(researchText);
    assert.equal(researchResult.mode, "bounded_read_only_persistent_profile_research");
    assert.equal(researchResult.limits.pagesVisited, 1);
    assert.match(researchResult.pages[0].title, /Example Domain/);
    assert.equal(researchResult.pages[0].accessStatus, "accessible");

    const videoResearchWithoutCsrf = await fetch(base + "/video-research", {
      method: "POST",
      headers: { Origin: rewrittenOrigin, Cookie: `evo_session=${sessionCookie}`, "Content-Type": "application/json" },
      body: JSON.stringify({ targetUrl: "https://www.youtube.com/watch?v=abcDEF12345", maxVideos: 1 })
    });
    assert.equal(videoResearchWithoutCsrf.status, 403, "Video research must require authenticated CSRF proof.");

    const videoResearchResponse = await fetch(base + "/video-research", {
      signal: AbortSignal.timeout(90000),
      method: "POST",
      headers: { Origin: rewrittenOrigin, Cookie: `evo_session=${sessionCookie}`, "Content-Type": "application/json", "x-evo-csrf": sessionCsrf },
      body: JSON.stringify({ targetUrl: "https://www.youtube.com/watch?v=qiVAppv8mic", maxVideos: 1 })
    });
    const videoResearchText = await videoResearchResponse.text();
    assert.equal(videoResearchResponse.status, 200, videoResearchText);
    const videoResearchResult = JSON.parse(videoResearchText);
    assert.equal(videoResearchResult.product, "ASTRION E.V.O. Video Intelligence Engine (VIE)");
    assert.equal(videoResearchResult.discovery.candidateVideos, 1, "A direct public YouTube URL must enter the video research pipeline.");
    assert.ok(Array.isArray(videoResearchResult.videos) && Array.isArray(videoResearchResult.frameEvidence));
    assert.ok(videoResearchResult.analysis.status === "disabled_in_test_mode" || videoResearchResult.analysis.status === "insufficient_media", "Automated video smoke tests must never call an external AI provider.");
    assert.ok(videoResearchResult.videos.length === 1 || videoResearchResult.errors.length > 0, "The direct YouTube target must be recorded or have a visible access error.");
    if (videoResearchResult.videos[0]?.accessStatus === "accessible") {
      assert.notEqual(videoResearchResult.videos[0].title, "YouTube", "An accessible YouTube video should expose its real title, not only the site shell.");
    }
    console.log("[video-research-live-smoke]", JSON.stringify({
      discovery: videoResearchResult.discovery,
      videos: videoResearchResult.videos.map(video => ({
        platform: video.platform, kind: video.kind, title: video.title,
        channel: video.channel, accessStatus: video.accessStatus,
        transcriptStatus: video.transcriptStatus, frameTimestamps: video.frameTimestamps
      })),
      transcripts: videoResearchResult.transcripts.length,
      frameEvidence: videoResearchResult.frameEvidence,
      analysisStatus: videoResearchResult.analysis.status,
      errors: videoResearchResult.errors.length
    }));
    const frameBytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0]);
    const frameSha = createHash("sha256").update(frameBytes).digest("hex");
    const frameResponse = await fetch(base + "/video-research", {
      method: "POST",
      headers: { Origin: rewrittenOrigin, Cookie: `evo_session=${sessionCookie}`, "Content-Type": "application/json", "x-evo-csrf": sessionCsrf },
      body: JSON.stringify({ query: "Analyze this captured gameplay frame", targetUrl: "https://www.youtube.com/watch?v=abcDEF12345", frameEvidence: [{
        videoTitle: "Mobile capture smoke test", timeSeconds: 3, width: 320, height: 180, sha256: frameSha,
        dataUrl: "data:image/png;base64," + frameBytes.toString("base64")
      }] })
    });
    const frameResult = await frameResponse.json();
    assert.equal(frameResponse.status, 200, JSON.stringify(frameResult));
    assert.equal(frameResult.source, "android_screen_capture");
    assert.equal(frameResult.frameCaptureStatus, "user_screen_capture");
    assert.equal(frameResult.timestampKind, "capture_offset");
    assert.equal(frameResult.frameEvidence[0].sha256, frameSha);
    assert.equal(frameResult.frameEvidence[0].timestampKind, "capture_offset");
    assert.equal(frameResult.videos[0].platform, "youtube");
    assert.equal(frameResult.videos[0].url, "https://www.youtube.com/watch?v=abcDEF12345");
    assert.equal(frameResult.videoIntelligence.playbackSecondsObserved, 0, "screen capture must not claim player-time playback");
    assert.equal(frameResult.videoIntelligence.captureSecondsObserved, 3);
    assert.equal(frameResult.videoIntelligence.visualFramesCaptured, 1);
    assert.equal(frameResult.videos[0].timestampKind, "capture_offset");
    assert.equal(frameResult.tasks.length, 0, "test mode must not invent vision-generated task drafts");
    assert.equal(frameResult.lecture.status, "partial", "without a vision provider, the capture lecture must remain partial");
    assert.match(frameResult.lecture.text, /capture \+3\.00s/, "screen capture lecture timestamps must be labelled as capture offsets");
    assert.match(frameResult.lecture.text, /shared tab not independently matched/, "the user-supplied URL must not be presented as independently verified provenance");
    assert.equal(frameResult.analysisStatus, "disabled_in_test_mode", "Mobile frame tests must never call an external AI provider.");

    const invalidTimelineResponse = await fetch(base + "/video-research", {
      method: "POST",
      headers: { Origin: rewrittenOrigin, Cookie: `evo_session=${sessionCookie}`, "Content-Type": "application/json", "x-evo-csrf": sessionCsrf },
      body: JSON.stringify({ targetUrl: "https://www.youtube.com/watch?v=abcDEF12345", frameEvidence: [
        { timeSeconds: 3, width: 320, height: 180, sha256: frameSha, dataUrl: "data:image/png;base64," + frameBytes.toString("base64") },
        { timeSeconds: 3, width: 320, height: 180, sha256: frameSha, dataUrl: "data:image/png;base64," + frameBytes.toString("base64") }
      ] })
    });
    assert.equal(invalidTimelineResponse.status, 400, "VIE must reject duplicate or non-chronological capture offsets.");

    const outOfWindowResponse = await fetch(base + "/video-research", {
      method: "POST",
      headers: { Origin: rewrittenOrigin, Cookie: `evo_session=${sessionCookie}`, "Content-Type": "application/json", "x-evo-csrf": sessionCsrf },
      body: JSON.stringify({ targetUrl: "https://www.youtube.com/watch?v=abcDEF12345", frameEvidence: [
        { timeSeconds: 66, width: 320, height: 180, sha256: frameSha, dataUrl: "data:image/png;base64," + frameBytes.toString("base64") }
      ] })
    });
    assert.equal(outOfWindowResponse.status, 400, "VIE must reject capture offsets beyond its bounded 65-second window.");

    const duplicateFramesResponse = await fetch(base + "/video-research", {
      method: "POST",
      headers: { Origin: rewrittenOrigin, Cookie: `evo_session=${sessionCookie}`, "Content-Type": "application/json", "x-evo-csrf": sessionCsrf },
      body: JSON.stringify({ targetUrl: "https://www.youtube.com/watch?v=abcDEF12345", frameEvidence: [
        { timeSeconds: 3, width: 320, height: 180, sha256: frameSha, dataUrl: "data:image/png;base64," + frameBytes.toString("base64") },
        { timeSeconds: 4, width: 320, height: 180, sha256: frameSha, dataUrl: "data:image/png;base64," + frameBytes.toString("base64") }
      ] })
    });
    assert.equal(duplicateFramesResponse.status, 400, "VIE must reject repeated identical images presented as multiple visual samples.");

    assert.match(researchResult.pages[0].contentSha256, /^[a-f0-9]{64}$/);
    for (const field of ["metadata", "headings", "tables", "structuredData"]) assert.ok(Array.isArray(researchResult.pages[0][field]));

    assert.equal(navigationResult.page.accessStatus, "accessible");
    for (const field of ["metadata", "headings", "tables", "structuredData"]) assert.ok(Array.isArray(navigationResult.page[field]), "Persistent browser inspect must expose " + field);
    assert.ok(navigationResult.page.text.length > 50, "Persistent browser inspection must return meaningful visible page text.");
    const liveDiagnosticsResponse = await fetch(base + "/diagnostics", { headers: { authorization: "Bearer " + internal } });
    const liveDiagnostics = await liveDiagnosticsResponse.json();
    assert.equal(liveDiagnostics.browserOpen, true);
    assert.equal(liveDiagnostics.currentUrl, navigationResult.page.url);
    const linkPrepare = await fetch(base + "/prepare", {
      method: "POST",
      headers: { authorization: "Bearer " + internal, "Content-Type": "application/json" },
      body: JSON.stringify({ action: { type: "open_link", target: "Learn more" } })
    });
    const linkPrepareText = await linkPrepare.text();
    assert.equal(linkPrepare.status, 200, linkPrepareText);
    const linkApproval = JSON.parse(linkPrepareText);
    assert.equal(linkApproval.action.type, "open_link");
    assert.equal(linkApproval.action.target, "Learn more");
    assert.equal(linkApproval.action.destination, "https://iana.org/help/example-domains");
    const statusBeforeLinkApproval = await fetch(base + "/status", { headers: { Cookie: `evo_session=${sessionCookie}` } });
    assert.equal((await statusBeforeLinkApproval.json()).currentUrl, "https://example.com/", "preparing a link must not navigate before explicit approval");
    const linkExecution = await fetch(base + "/execute", {
      method: "POST",
      headers: { authorization: "Bearer " + internal, "Content-Type": "application/json" },
      body: JSON.stringify({ approvalId: linkApproval.approvalId })
    });
    const linkExecutionText = await linkExecution.text();
    assert.equal(linkExecution.status, 200, linkExecutionText);
    const executedLink = JSON.parse(linkExecutionText);
    const executedUrl = new URL(executedLink.page.url);
    assert.equal(executedUrl.hostname.endsWith("iana.org"), true, "approved link should navigate to its validated public HTTPS destination");
    assert.equal(executedUrl.pathname, "/help/example-domains");

    const legacyPrepare = await fetch(base + "/prepare", {
      method: "POST",
      headers: { authorization: "Bearer " + internal, "Content-Type": "application/json" },
      body: JSON.stringify({ action: { type: "fill", target: "Missing test field", value: "ASTRION compatibility test" } })
    });
    assert.equal(legacyPrepare.status, 400);
    const legacyPrepareBody = await legacyPrepare.json();
    assert.match(legacyPrepareBody.error, /Could not identify exactly one visible element/);

    const preflight = await fetch(base + "/status", {
      method: "OPTIONS",
      headers: {
        Origin: origin,
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "authorization,content-type,x-evo-csrf"
      }
    });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get("access-control-allow-origin"), origin);
    assert.match(preflight.headers.get("access-control-allow-headers") || "", /x-evo-csrf/i);
    const hostilePreflight = await fetch(base + "/navigate", {
      method: "OPTIONS", headers: { Origin: "https://untrusted.example", "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type,x-evo-csrf" }
    });
    assert.equal(hostilePreflight.status, 403, "untrusted cross-origin preflights must be denied");

    const rejected = await fetch(base + "/status", {
      headers: { Origin: "https://untrusted.example" }
    });
    assert.equal(rejected.status, 403);
    const rejectedBody = await rejected.json();
    assert.equal(rejectedBody.receivedOrigin, "https://untrusted.example");
    assert.equal(rejectedBody.expectedOrigin, origin);
    assert.equal(rejectedBody.remoteMode, true);
    const internalStop = await fetch(base + "/stop", {
      method: "POST", headers: { authorization: "Bearer " + internal, "Content-Type": "application/json" }, body: "{}"
    });
    assert.equal(internalStop.status, 200, "private bearer-authenticated control-worker requests must remain supported");

    // A healthy HTTP process must recover its browser after the underlying context
    // has been closed, rather than returning "Browser is not ready" indefinitely.
    const recoveredInspect = await fetch(base + "/inspect", { headers: { authorization: "Bearer " + internal } });
    const recoveredInspectText = await recoveredInspect.text();
    assert.equal(recoveredInspect.status, 200, recoveredInspectText);
    assert.equal(JSON.parse(recoveredInspectText).page.url, "about:blank");
    const recoveredDiagnostics = await fetch(base + "/diagnostics", { headers: { authorization: "Bearer " + internal } });
    assert.equal((await recoveredDiagnostics.json()).browserOpen, true);

    // Every endpoint that consumes the current page must run browser recovery first.
    const recoveredPrepare = await fetch(base + "/prepare", {
      method: "POST",
      headers: { authorization: "Bearer " + internal, "Content-Type": "application/json" },
      body: JSON.stringify({ action: { type: "fill", target: "Missing recovery test field", value: "safe test" } })
    });
    assert.equal(recoveredPrepare.status, 400);
    assert.match((await recoveredPrepare.json()).error, /Could not identify exactly one visible element/);

    const recoveredExecute = await fetch(base + "/execute", {
      method: "POST",
      headers: { authorization: "Bearer " + internal, "Content-Type": "application/json" },
      body: JSON.stringify({ approvalId: "invalid-recovery-test-approval" })
    });
    assert.equal(recoveredExecute.status, 400);
    assert.match((await recoveredExecute.json()).error, /Approval is missing or expired/);
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = new Promise(resolve => child.once("exit", resolve));
      child.kill("SIGTERM");
      await Promise.race([exited, new Promise(resolve => setTimeout(resolve, 2000))]);
    }
  }
});
