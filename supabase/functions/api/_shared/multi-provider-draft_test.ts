import { coordinateSyntheticBusinessDraft } from "./multi-provider-draft.ts";

const env = {
  ASTRION_GROQ_API_KEY: "groq-test-key", ASTRION_GROQ_FREE_TIER_CONFIRMED: "true",
  ASTRION_OPENROUTER_API_KEY: "openrouter-test-key", ASTRION_OPENROUTER_FREE_TIER_CONFIRMED: "true",
  ASTRION_CLOD_API_KEY: "clod-test-key", ASTRION_CLOD_FREE_TIER_CONFIRMED: "true",
  ASTRION_CLOUDFLARE_API_TOKEN: "cloudflare-test-token", ASTRION_CLOUDFLARE_FREE_TIER_CONFIRMED: "true",
  ASTRION_CLOUDFLARE_ACCOUNT_ID: "0123456789abcdef0123456789abcdef",
};
const input = { customerLabel: "Demo Customer", enquiry: "Please explain your service. No price has been provided.", pipelineStatus: "New", language: "English" as const };

function fixtureFetch(calls: string[]) {
  return async (url: string | URL | Request, init?: RequestInit) => {
    const target = new URL(String(url));
    calls.push(target.hostname);
    const body = JSON.parse(String(init?.body || "{}"));
    const system = body.messages?.[0]?.content || "";
    const isGroq = target.hostname === "api.groq.com";
    const isSynthesis = isGroq && system.includes("Reconcile the independent provider reviews");
    const content = isGroq
      ? (isSynthesis ? "Hello Demo Customer, thank you for your enquiry. We can explain the service and confirm scope and pricing before preparing a quote. Best regards." : "Hello Demo Customer, thank you for your enquiry. We can explain the service and confirm scope before a quote. Best regards.")
      : target.hostname === "openrouter.ai" ? "The reply is clear; retain the explicit scope confirmation."
        : target.hostname === "api.clod.io" ? "No unsupported price or availability claim was found."
          : "The tone is professional; preserve the human-review step.";
    return new Response(JSON.stringify({ model: body.model, choices: [{ message: { content } }] }), { status: 200, headers: { "Content-Type": "application/json" } });
  };
}

Deno.test("Business Assistant uses all four free-confirmed providers and Groq synthesizes their reviews", async () => {
  const calls: string[] = [];
  const result = await coordinateSyntheticBusinessDraft({ ...input, env, fetchImpl: fixtureFetch(calls) });
  if (result.status !== "completed" || typeof result.draft !== "string") throw new Error("A complete four-provider draft was not produced.");
  if (result.providerCount !== 4 || result.sent !== false || result.humanReviewRequired !== true || result.estimatedMaxCostUsd !== 0) throw new Error("Draft safety metadata is incorrect.");
  for (const host of ["api.groq.com", "openrouter.ai", "api.clod.io", "api.cloudflare.com"]) {
    if (!calls.includes(host)) throw new Error("Missing provider contribution: " + host);
  }
  if (calls.filter(host => host === "api.groq.com").length !== 2) throw new Error("Groq must draft and reconcile reviews.");
});

Deno.test("missing reviewer configuration preserves partial contributions and releases no draft", async () => {
  const calls: string[] = [];
  const partialEnv = { ...env, ASTRION_CLOD_API_KEY: "" };
  const result = await coordinateSyntheticBusinessDraft({ ...input, env: partialEnv, fetchImpl: fixtureFetch(calls) });
  if (result.status !== "awaiting_provider_review" || result.draft !== null) throw new Error("Incomplete provider panel must not release a draft.");
  const pending = result.pendingProviders as Array<{ provider: string }>;
  if (!pending.some(item => item.provider === "clod")) throw new Error("Missing CLōD provider must remain pending.");
  const contributions = result.contributions as Array<{ provider: string }>;
  for (const provider of ["groq", "openrouter", "cloudflare"]) {
    if (!contributions.some(item => item.provider === provider)) throw new Error("Completed contribution was not preserved: " + provider);
  }
  if (calls.includes("api.clod.io") || calls.filter(host => host === "api.groq.com").length !== 1) throw new Error("Unavailable CLōD must not be called and synthesis must wait.");
});

Deno.test("Groq planning is blocked without its explicit free-tier confirmation", async () => {
  let calls = 0;
  const result = await coordinateSyntheticBusinessDraft({
    ...input, env: { ...env, ASTRION_GROQ_FREE_TIER_CONFIRMED: "false" },
    fetchImpl: async () => { calls++; throw new Error("Provider must not be called."); },
  });
  if (calls !== 0 || result.status !== "awaiting_provider_configuration" || result.draft !== null) {
    throw new Error("Unconfirmed Groq must block all provider calls.");
  }
});

Deno.test("Cloudflare account configuration must be valid before it can contribute", async () => {
  const calls: string[] = [];
  const result = await coordinateSyntheticBusinessDraft({
    ...input, env: { ...env, ASTRION_CLOUDFLARE_ACCOUNT_ID: "invalid" },
    fetchImpl: fixtureFetch(calls),
  });
  if (result.status !== "awaiting_provider_review" || result.draft !== null) throw new Error("Invalid Cloudflare configuration must keep the panel pending.");
  if ((result.pendingProviders as Array<{ provider: string }>).every(item => item.provider !== "cloudflare")) throw new Error("Cloudflare must be reported pending.");
  if (calls.includes("api.cloudflare.com")) throw new Error("Invalid Cloudflare account ID must prevent a provider call.");
});
