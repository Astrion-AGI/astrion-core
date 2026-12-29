import test from "node:test";
import assert from "node:assert/strict";
import { getFreeTierPlannerReadiness } from "./planner-readiness.mjs";

test("reports Groq ready only when free-tier confirmation and a nonblank key exist", () => {
  assert.deepEqual(getFreeTierPlannerReadiness({
    ASTRION_EVO_FREE_PROVIDER: "groq",
    ASTRION_GROQ_FREE_TIER_CONFIRMED: "true",
    ASTRION_GROQ_API_KEY: " free-key "
  }), { provider: "groq", ready: true });
  assert.deepEqual(getFreeTierPlannerReadiness({
    ASTRION_EVO_FREE_PROVIDER: "groq",
    ASTRION_GROQ_FREE_TIER_CONFIRMED: "true",
    ASTRION_GROQ_API_KEY: "   "
  }), { provider: "groq", ready: false });
});

test("reports OpenRouter ready only when free-tier confirmation and a nonblank key exist", () => {
  assert.deepEqual(getFreeTierPlannerReadiness({
    ASTRION_EVO_FREE_PROVIDER: "openrouter",
    ASTRION_OPENROUTER_FREE_TIER_CONFIRMED: "true",
    ASTRION_OPENROUTER_API_KEY: "free-key"
  }), { provider: "openrouter", ready: true });
  assert.deepEqual(getFreeTierPlannerReadiness({
    ASTRION_EVO_FREE_PROVIDER: "openrouter",
    ASTRION_OPENROUTER_FREE_TIER_CONFIRMED: "false",
    ASTRION_OPENROUTER_API_KEY: "free-key"
  }), { provider: "openrouter", ready: false });
});

test("does not report unsupported or absent providers as ready", () => {
  assert.deepEqual(getFreeTierPlannerReadiness({ ASTRION_EVO_FREE_PROVIDER: "gemini" }), { provider: null, ready: false });
  assert.deepEqual(getFreeTierPlannerReadiness({}), { provider: null, ready: false });
});
