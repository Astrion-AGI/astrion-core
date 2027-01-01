import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { requestFreeVisionAnalysis } from "./video-research.mjs";
import { evaluateInfernoObservationQuality } from "./inferno-visual-quality.mjs";

const manifestPath = path.resolve(process.env.ASTRION_INFERNO_GAMEPLAY_MANIFEST ||
  "build/astrion-inferno-r-gameplay-manifest.json");
const outputPath = path.resolve(process.env.ASTRION_INFERNO_GAMEPLAY_REVIEW_OUTPUT ||
  "build/astrion-inferno-r-gameplay-review.json");

function fail(message) {
  console.error("ASTRION IN-GAME VIE REVIEW FAILED: " + message);
  process.exitCode = 1;
}

const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
if (manifest?.schema !== "astrion.inferno.gameplay-visual-inspection.v1" ||
    manifest?.evidence_only !== true ||
    manifest?.scene !== "res://scenes/main.tscn" ||
    !Array.isArray(manifest.views)) {
  fail("capture manifest is not a verified playable-scene evidence manifest.");
} else {
  const wantedViews = ["front_three_quarter", "side", "rear_three_quarter"];
  const chaseView = manifest.views.find(view => view.view === "gameplay_chase");
  if (chaseView?.hud_visible !== true || wantedViews.slice(1).some(name =>
    manifest.views.find(view => view.view === name)?.hud_visible !== false)) {
    fail("gameplay chase must retain its HUD while orbit inspection views must be captured without HUD overlays.");
  }
  const selected = [];
  for (const name of wantedViews) {
    const entry = manifest.views.find(view => view.view === name);
    if (!entry || typeof entry.image !== "string" ||
        path.basename(entry.image) !== entry.image ||
        !entry.image.endsWith(".png") ||
        typeof entry.analysis_image !== "string" ||
        path.basename(entry.analysis_image) !== entry.analysis_image ||
        !entry.analysis_image.endsWith(".jpg")) {
      fail("required in-game camera view or its full-resolution JPEG analysis frame is missing or unsafe: " + name);
      break;
    }
    // The paired JPEG is also a full-resolution 1280x720 capture, not a thumbnail.
    // It preserves the full camera framing while staying under the shared VIE
    // transport's 1.4 MB per-frame bound; the lossless PNG remains the archive.
    const imagePath = path.join(path.dirname(manifestPath), entry.analysis_image);
    const bytes = await readFile(imagePath);
    const dataUrl = "data:image/jpeg;base64," + bytes.toString("base64");
    if (dataUrl.length > 1_400_000) {
      fail("full-resolution JPEG exceeds the VIE image-size limit: " + name);
      break;
    }
    selected.push({
      view: name,
      image: entry.image,
      analysisImage: entry.analysis_image,
      sha256: createHash("sha256").update(bytes).digest("hex"),
      dataUrl
    });
  }

  if (process.exitCode !== 1 && selected.length === wantedViews.length) {
    // The chase view is retained as gameplay context, but its large HUD overlays
    // are not useful for component identification. VIE reviews three clean,
    // independently framed inspection angles instead of asking a small model
    // to compare multiple images in one crowded prompt.
    const inspectionViews = ["front_three_quarter", "side", "rear_three_quarter"];
    const promptForView = view => {
      const checks = {
        front_three_quarter: "Verify the visible front headlight, grille, hood edge, front bumper/splitter, front fender and near-side front wheel. Name two distinct parts and describe where they sit relative to each other. Do not describe rear parts.",
        side: "Verify the long side body/door panel, both visible wheel-and-tire assemblies, wheel arches, side skirt, side intake, mirror and roof/glass. Name two distinct parts and describe their positions along the side. Do not describe the front as facing the camera.",
        rear_three_quarter: "Verify the rear wing, rear lamp, rear bumper, diffuser, exhaust outlet and near-side rear wheel. Name two distinct rear-area parts and describe their placement. Do not describe front-only parts."
      };
      return [
        "ASTRION IN-GAME VISUAL REVIEW — COMPONENT INSPECTION. One still image from the playable ASTRION INFERNO R game.",
        "Do not summarize the car. Identify actual parts visible in the pixels.",
        "Return exactly two separate component observations in the visualObservations array. Each must name one specific part and describe its visible shape plus its precise position relative to another visible feature. Each observation must be a complete, specific sentence; together they must contain at least 70 characters. Do not combine components or use generic appearance adjectives.",
        "Camera: " + view + ". " + checks[view],
        "Only name a part after visually verifying it. If fewer than two parts are identifiable, state that evidence is insufficient instead of guessing.",
        "This is a synthetic render. Do not infer physical materials, dimensions, mass, stiffness, aerodynamics, grip, speed or handling. Do not propose code changes."
      ].join(" ");
    };

    const env = {
      ...process.env,
      ASTRION_OPENROUTER_API_KEY: "",
      ASTRION_OPENROUTER_FREE_TIER_CONFIRMED: "false",
      ASTRION_CLOUDFLARE_API_TOKEN: "",
      ASTRION_CLOUDFLARE_FREE_TIER_CONFIRMED: "false",
      ASTRION_GROQ_API_KEY: "",
      ASTRION_GROQ_FREE_TIER_CONFIRMED: "false",
      ASTRION_OLLAMA_LOCAL_CONFIRMED: "true",
      ASTRION_OLLAMA_BASE_URL: "http://127.0.0.1:11434",
      ASTRION_OLLAMA_VISION_MODEL: "gemma3:4b",
      ASTRION_OLLAMA_SAMPLE_COUNT: "1",
      ASTRION_OLLAMA_TIMEOUT_MS: "180000"
    };
    const reviewResults = [];
    for (const view of inspectionViews) {
      const frame = selected.find(item => item.view === view);
      const result = await requestFreeVisionAnalysis({
        prompt: promptForView(view),
        frames: [{
          dataUrl: frame.dataUrl,
          videoTitle: "ASTRION INFERNO R in-game camera angle: " + view,
          videoUrl: "",
          timeSeconds: 0,
          sha256: frame.sha256
        }],
        env
      });
      const analyzed = result?.status === "analyzed" &&
        (result.analysis?.visualObservationFrameIndexes || []).includes(0);
      reviewResults.push({
        frame,
        result,
        observation: analyzed ? (Array.isArray(result.analysis.visualObservations) ? result.analysis.visualObservations.map(value => String(value || "")) : [String(result.analysis.visualObservations || "")]) : null,
        status: analyzed ? "ai_visual_interpretation" : "not_analyzed"
      });
    }

    const observations = reviewResults.map(({ frame, observation, status }) => ({
      view: frame.view,
      image: frame.image,
      analysis_image: frame.analysisImage,
      sha256: frame.sha256,
      status,
      observation
    }));
    const qualityGate = evaluateInfernoObservationQuality(observations, { requiredViews: inspectionViews });
    const observationQualityPassed = qualityGate.passed;
    const successfulReviews = reviewResults.filter(item => item.status === "ai_visual_interpretation");
    const lastResult = reviewResults[reviewResults.length - 1]?.result || {};
    const report = {
      schema: "astrion.inferno.gameplay-visual-review.v1",
      vehicle: manifest.vehicle,
      source_scene: manifest.scene,
      source_commit: manifest.source_commit || null,
      capture_mode: manifest.capture_mode,
      review_status: successfulReviews.length === inspectionViews.length ? "analyzed" : successfulReviews.length > 0 ? "partial" : "unavailable",
      review_provider: lastResult.provider || null,
      review_model: lastResult.model || null,
      review_only: true,
      automatic_design_changes: false,
      lbd_ingestion: false,
      summary: reviewResults.map(item => item.result?.analysis?.summary).filter(Boolean).join(" "),
      observations,
      hypotheses: [],
      observation_quality_gate: qualityGate,
      per_view_diagnostics: reviewResults.map(item => ({
        view: item.frame.view,
        status: item.status,
        provider: item.result?.provider || null,
        model: item.result?.model || null,
        message: item.result?.message || null
      })),
      limitations: [
        "AI observations describe synthetic game-render pixels, not a physical vehicle.",
        "Visual appearance cannot establish real aerodynamic performance, dimensions, materials, mass, stiffness or handling.",
        "Human review is required before any design decision; no FORGE changes are authorized."
      ],
      provider_message: successfulReviews.length === 0 ? lastResult.message || null : null
    };
    await writeFile(outputPath, JSON.stringify(report, null, 2) + "\n");
    console.log(JSON.stringify({
      status: report.review_status,
      model: report.review_model,
      analyzedViews: observations.filter(item => item.status === "ai_visual_interpretation").map(item => item.view),
      failedViews: report.per_view_diagnostics.filter(item => item.status !== "ai_visual_interpretation").map(item => ({ view: item.view, message: item.message })),
      output: outputPath,
      reviewOnly: true,
      lbdIngestion: false
    }));
    if (successfulReviews.length !== inspectionViews.length || observations.every(item => item.status !== "ai_visual_interpretation")) {
      fail("local VIE did not analyze every selected game view; inspect per-view diagnostics for the incomplete angles.");
    } else if (!observationQualityPassed) {
      fail("local VIE observations are too generic: each selected view must name at least two distinct visible components in a specific observation.");
    } else {
      console.log("ASTRION IN-GAME VIE VISUAL REVIEW PASSED.");
    }
  }
}
