export const INFERNO_VIE_REQUIRED_VIEWS = Object.freeze([
  "gameplay_chase",
  "side",
  "rear_three_quarter"
]);

const VISIBLE_COMPONENTS = Object.freeze([
  ["wheel_assembly", /\b(?:wheels?|tires?|rims?)\b/],
  ["roof", /\broof\b/],
  ["glass", /\b(?:glass|cabin|windshield|windows?)\b/],
  ["hood", /\b(?:hood|bonnet)\b/],
  ["splitter", /\bsplitters?\b/],
  ["wing", /\bwings?\b/],
  ["diffuser", /\bdiffusers?\b/],
  ["headlights", /\bheadlights?\b/],
  ["rear_lamps", /\b(?:tail|rear) lamps?\b|\btaillights?\b/],
  ["bumper", /\bbumpers?\b/],
  ["mirror", /\bmirrors?\b/],
  ["fender", /\bfenders?\b/],
  ["wheel_arch", /\b(?:wheel )?arches\b|\barch\b/],
  ["intake", /\bintakes?\b/],
  ["exhaust", /\b(?:exhausts?|exhaust outlets?|tailpipes?)\b/],
  ["grille", /\bgrilles?\b/],
  ["side_body", /\b(?:door|side panel|side body|side skirt|rocker panel)\b/]
]);

const VIEW_REQUIREMENTS = Object.freeze({
  gameplay_chase: {
    features: ["wheel_assembly", "roof", "glass", "hood", "splitter", "headlights", "bumper", "grille", "wing", "diffuser", "rear_lamps", "exhaust"],
    minimum: 2,
    contradictions: []
  },
  front_three_quarter: {
    features: ["hood", "splitter", "headlights", "bumper", "grille", "fender", "wheel_assembly"],
    minimum: 2,
    contradictions: [/\b(?:rear diffuser|tail lamps|rear wing)\b/]
  },
  side: {
    features: ["wheel_assembly", "roof", "glass", "mirror", "fender", "wheel_arch", "intake", "side_body"],
    minimum: 2,
    requiredAny: ["side_body", "wheel_arch", "intake", "mirror", "roof", "glass"],
    contradictions: [/\bfront facing (?:the )?camera\b/, /\b(?:head-on|directly facing the camera)\b/]
  },
  rear_three_quarter: {
    features: ["wing", "diffuser", "rear_lamps", "exhaust", "bumper", "wheel_assembly"],
    minimum: 2,
    requiredAny: ["wing", "diffuser", "rear_lamps", "exhaust"],
    contradictions: [/\bfront splitter\b/, /\bfront grille\b/]
  }
});

export function evaluateInfernoObservationQuality(observations, options = {}) {
  const requiredViews = options.requiredViews || INFERNO_VIE_REQUIRED_VIEWS;
  const minimumCharacters = options.minimumCharacters ?? 70;
  const minimumDistinctFeatures = options.minimumDistinctFeatures ?? 2;
  const byView = new Map((Array.isArray(observations) ? observations : [])
    .map(item => [item?.view, item]));
  const views = requiredViews.map(view => {
    const raw = byView.get(view)?.observation;
    const statements = (Array.isArray(raw) ? raw : [raw])
      .flatMap(value => {
        const text = String(value || "").trim();
        // The local vision adapter currently joins the model's two numbered
        // component strings into one frame-level string. Recover those explicit
        // statement boundaries so one sentence cannot satisfy the two-part gate.
        const numbered = text.split(/(?:^|\\s)\\d+[.)]\\s*/).filter(Boolean);
        return numbered.length > 1 ? numbered : [text];
      })
      .map(value => value.trim().toLowerCase())
      .filter(Boolean);
    const observation = statements.join(" ");
    const featuresByStatement = statements.map(statement => VISIBLE_COMPONENTS
      .filter(([, pattern]) => pattern.test(statement))
      .map(([name]) => name));
    const features = [...new Set(featuresByStatement.flat())];
    const requirement = VIEW_REQUIREMENTS[view];
    const viewFeatures = requirement
      ? features.filter(name => requirement.features.includes(name))
      : features;
    const contradictions = requirement
      ? requirement.contradictions.filter(pattern => pattern.test(observation)).map(pattern => pattern.source)
      : [];
    const hasRequiredViewFeature = !requirement?.requiredAny ||
      requirement.requiredAny.some(name => viewFeatures.includes(name));
    const separateComponentStatements = featuresByStatement.filter(items => items.length > 0).length;
    return {
      view,
      characterCount: observation.length,
      statementCount: statements.length,
      separateComponentStatements,
      distinctVisibleFeatures: features,
      viewSpecificFeatures: viewFeatures,
      hasRequiredViewFeature,
      contradictions
    };
  });
  const passed = views.length === requiredViews.length && views.every(item => {
    const requirement = VIEW_REQUIREMENTS[item.view];
    return item.characterCount >= minimumCharacters &&
      item.distinctVisibleFeatures.length >= minimumDistinctFeatures &&
      item.viewSpecificFeatures.length >= (requirement?.minimum ?? minimumDistinctFeatures) &&
      (item.statementCount < 2 || item.separateComponentStatements >= 2) &&
      item.hasRequiredViewFeature &&
      item.contradictions.length === 0;
  });
  return {
    passed,
    minimumCharactersPerView: minimumCharacters,
    minimumDistinctVisibleFeaturesPerView: minimumDistinctFeatures,
    viewSpecificRequirements: true,
    views
  };
}
