import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { requestFreeVisionAnalysis } from "./video-research.mjs";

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
  const wantedViews = ["gameplay_chase", "side", "rear_three_quarter"];
  const chaseView = manifest.views.find(view => view.view === "gameplay_chase");
  if (chaseView?.hud_visible !== true || wantedViews.slice(1).some(name =>
    manifest.views.find(view => view.view === name)?.hud_visible !== false)) {
    fail("gameplay chase must retain its HUD while orbit inspection views must be captured without HUD overlays.");
  }
  const selected = [];
  for (const name of wantedViews) {
    const entry = manifest.views.find(view => view.view === name);
    if (!entry || typeof entry.analysis_image !== "string" ||
        path.basename(entry.analysis_image) !== entry.analysis_image ||
        !entry.analysis_image.endsWith(".jpg")) {
      fail("required in-game camera view is missing or unsafe: " + name);
      break;
    }
    const imagePath = path.join(path.dirname(manifestPath), entry.analysis_image);
    const bytes = await readFile(imagePath);
    const dataUrl = "data:image/jpeg;base64," + bytes.toString("base64");
    if (dataUrl.length > 1_400_000) {
      fail("compressed analysis frame exceeds the VIE image-size limit: " + name);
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
    const prompt = [
      "ASTRION AUTOMOTIVE VIDEO ANALYSIS.",
      "ASTRION IN-GAME VISUAL REVIEW.",
      "These images are synthetic real-time 3D renders captured from the actual playable ASTRION INFERNO R game scene.",
      "Review only the visible in-game design and image quality. This is not a physical prototype or real-world vehicle evidence.",
      "For each camera angle, write 2-3 concrete sentences and identify at least two separate visible components from body panels, wheels/tires, roof/glass, lights, splitter, wing, diffuser, mirrors, fenders, intakes or exhausts. Describe their visible shape, placement or integration; do not repeat one generic sentence across views. If two components cannot be distinguished, explicitly say the image lacks sufficient detail.",
      "Do not infer physical materials, dimensions, mass, stiffness, aerodynamic performance, grip, speed, handling or other real-world engineering properties.",
      "Treat each camera angle independently and mark hidden or uncertain features as unknown. These are review observations only; do not propose or apply code changes."
    ].join(" ");

    const frames = selected.map(frame => ({
      dataUrl: frame.dataUrl,
      videoTitle: "ASTRION INFERNO R in-game camera angle: " + frame.view,
      videoUrl: "",
      timeSeconds: 0,
      sha256: frame.sha256
    }));
    const result = await requestFreeVisionAnalysis({
      prompt,
      frames,
      env: {
        ...process.env,
        ASTRION_OPENROUTER_API_KEY: "",
        ASTRION_OPENROUTER_FREE_TIER_CONFIRMED: "false",
        ASTRION_CLOUDFLARE_API_TOKEN: "",
        ASTRION_CLOUDFLARE_FREE_TIER_CONFIRMED: "false",
        ASTRION_GROQ_API_KEY: "",
        ASTRION_GROQ_FREE_TIER_CONFIRMED: "false",
        ASTRION_OLLAMA_LOCAL_CONFIRMED: "true",
        ASTRION_OLLAMA_BASE_URL: "http://127.0.0.1:11434",
        ASTRION_OLLAMA_VISION_MODEL: "qwen2.5vl:3b",
        ASTRION_OLLAMA_SAMPLE_COUNT: "3",
        ASTRION_OLLAMA_TIMEOUT_MS: "180000"
      }
    });

    const analyzedIndexes = result?.analysis?.visualObservationFrameIndexes || [];
    const observations = selected.map((frame, index) => {
      const observationIndex = analyzedIndexes.indexOf(index);
      return {
        view: frame.view,
        image: frame.image,
        analysis_image: frame.analysisImage,
        sha256: frame.sha256,
        status: observationIndex >= 0 ? "ai_visual_interpretation" : "not_analyzed",
        observation: observationIndex >= 0
          ? String(result.analysis.visualObservations[observationIndex] || "")
          : null
      };
    });
    const visibleFeatureTerms = ["wheel", "tire", "roof", "glass", "cabin", "hood", "bonnet", "splitter", "wing", "diffuser", "headlight", "lamp", "body", "panel", "bumper", "mirror", "fender", "arch", "side", "rear", "front", "windshield", "window", "intake", "exhaust", "grille"];
    const specificity = observations.map(item => {
      const text = String(item.observation || "").toLowerCase();
      const features = visibleFeatureTerms.filter(term => new RegExp("\\b" + term + "\\b").test(text));
      return { view: item.view, characterCount: text.length, distinctVisibleFeatures: [...new Set(features)] };
    });
    const observationQualityPassed = specificity.length === wantedViews.length && specificity.every(item =>
      item.characterCount >= 70 && item.distinctVisibleFeatures.length >= 2);
    const report = {
      schema: "astrion.inferno.gameplay-visual-review.v1",
      vehicle: manifest.vehicle,
      source_scene: manifest.scene,
      source_commit: manifest.source_commit || null,
      capture_mode: manifest.capture_mode,
      review_status: result.status,
      review_provider: result.provider || null,
      review_model: result.model || null,
      review_only: true,
      automatic_design_changes: false,
      lbd_ingestion: false,
      summary: result.analysis?.summary || null,
      observations,
      hypotheses: result.analysis?.hypotheses || [],
      observation_quality_gate: { passed: observationQualityPassed, minimumCharactersPerView: 70, minimumDistinctVisibleFeaturesPerView: 2, views: specificity },
      limitations: [
        "AI observations describe synthetic game-render pixels, not a physical vehicle.",
        "Visual appearance cannot establish real aerodynamic performance, dimensions, materials, mass, stiffness or handling.",
        "Human review is required before any design decision; no FORGE changes are authorized."
      ],
      provider_message: result.message || null
    };
    await writeFile(outputPath, JSON.stringify(report, null, 2) + "\n");
    console.log(JSON.stringify({
      status: report.review_status,
      model: report.review_model,
      analyzedViews: observations.filter(item => item.status === "ai_visual_interpretation").map(item => item.view),
      output: outputPath,
      reviewOnly: true,
      lbdIngestion: false
    }));
    if (result.status !== "analyzed" || observations.every(item => item.status !== "ai_visual_interpretation")) {
      fail("local VIE did not produce a grounded observation for any selected game view.");
    } else if (!observationQualityPassed) {
      fail("local VIE observations are too generic: each selected view must name at least two distinct visible components in a specific observation.");
    } else {
      console.log("ASTRION IN-GAME VIE VISUAL REVIEW PASSED.");
    }
  }
}
