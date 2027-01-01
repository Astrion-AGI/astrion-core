export const INFERNO_VIE_REQUIRED_VIEWS = Object.freeze([
  "gameplay_chase",
  "side",
  "rear_three_quarter"
]);

// Count actual component families, not orientation words or synonyms for the
// same assembly. This prevents "front bumper" or "wheel and tire" from passing
// as two separate visible components.
const VISIBLE_COMPONENTS = Object.freeze([
  ["wheel_assembly", /\\b(?:wheels?|tires?|rims?)\\b/],
  ["roof", /\\broof\\b/],
  ["glass", /\\b(?:glass|cabin|windshield|windows?)\\b/],
  ["hood", /\\b(?:hood|bonnet)\\b/],
  ["splitter", /\\bsplitters?\\b/],
  ["wing", /\\bwings?\\b/],
  ["diffuser", /\\bdiffusers?\\b/],
  ["headlights", /\\bheadlights?\\b/],
  ["rear_lamps", /\\b(?:tail|rear) lamps?\\b|\\btaillights?\\b/],
  ["bumper", /\\bbumpers?\\b/],
  ["mirror", /\\bmirrors?\\b/],
  ["fender", /\\bfenders?\\b/],
  ["wheel_arch", /\\b(?:wheel )?arches\\b|\\barch\\b/],
  ["intake", /\\bintakes?\\b/],
  ["exhaust", /\\b(?:exhausts?|exhaust outlets?|tailpipes?)\\b/],
  ["grille", /\\bgrilles?\\b/]
]);

export function evaluateInfernoObservationQuality(observations, options = {}) {
  const requiredViews = options.requiredViews || INFERNO_VIE_REQUIRED_VIEWS;
  const minimumCharacters = options.minimumCharacters ?? 70;
  const minimumDistinctFeatures = options.minimumDistinctFeatures ?? 2;
  const byView = new Map((Array.isArray(observations) ? observations : [])
    .map(item => [item?.view, item]));
  const views = requiredViews.map(view => {
    const observation = String(byView.get(view)?.observation || "").toLowerCase();
    const features = VISIBLE_COMPONENTS
      .filter(([, pattern]) => pattern.test(observation))
      .map(([name]) => name);
    return {
      view,
      characterCount: observation.length,
      distinctVisibleFeatures: features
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
