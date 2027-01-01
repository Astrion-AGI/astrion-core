export const INFERNO_VIE_REQUIRED_VIEWS = Object.freeze([
  "gameplay_chase",
  "side",
  "rear_three_quarter"
]);

const VISIBLE_FEATURE_TERMS = Object.freeze([
  "wheel", "tire", "roof", "glass", "cabin", "hood", "bonnet", "splitter",
  "wing", "diffuser", "headlight", "lamp", "body", "panel", "bumper",
  "mirror", "fender", "arch", "side", "rear", "front", "windshield",
  "window", "intake", "exhaust", "grille"
]);

export function evaluateInfernoObservationQuality(observations, options = {}) {
  const requiredViews = options.requiredViews || INFERNO_VIE_REQUIRED_VIEWS;
  const minimumCharacters = options.minimumCharacters ?? 70;
  const minimumDistinctFeatures = options.minimumDistinctFeatures ?? 2;
  const byView = new Map((Array.isArray(observations) ? observations : [])
    .map(item => [item?.view, item]));
  const views = requiredViews.map(view => {
    const observation = String(byView.get(view)?.observation || "").toLowerCase();
    const features = VISIBLE_FEATURE_TERMS.filter(term =>
      new RegExp("\\\\b" + term + "\\\\b").test(observation));
    return {
      view,
      characterCount: observation.length,
      distinctVisibleFeatures: [...new Set(features)]
    };
  });
  const passed = views.length === requiredViews.length && views.every(item =>
    item.characterCount >= minimumCharacters &&
    item.distinctVisibleFeatures.length >= minimumDistinctFeatures);
  return {
    passed,
    minimumCharactersPerView: minimumCharacters,
    minimumDistinctVisibleFeaturesPerView: minimumDistinctFeatures,
    views
  };
}
