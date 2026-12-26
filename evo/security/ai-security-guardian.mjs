/**
 * Compatibility re-export. The canonical Guardian implementation lives beside
 * the Supabase Edge Function so the complete dependency can be deployed as a
 * self-contained function bundle without importing files outside its directory.
 */
export { evaluateAiProposal, AI_GUARDIAN_POLICY } from "../../supabase/functions/api/_shared/ai-security-guardian.mjs";
