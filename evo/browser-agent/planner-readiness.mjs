export function getFreeTierPlannerReadiness(env = process.env) {
  const provider = ["groq", "openrouter"].includes(env.ASTRION_EVO_FREE_PROVIDER)
    ? env.ASTRION_EVO_FREE_PROVIDER
    : null;
  if (!provider) return { provider: null, ready: false };
  const confirmed = provider === "openrouter"
    ? env.ASTRION_OPENROUTER_FREE_TIER_CONFIRMED === "true"
    : env.ASTRION_GROQ_FREE_TIER_CONFIRMED === "true";
  const credential = provider === "openrouter"
    ? env.ASTRION_OPENROUTER_API_KEY
    : env.ASTRION_GROQ_API_KEY;
  return { provider, ready: confirmed && typeof credential === "string" && credential.trim().length > 0 };
}
