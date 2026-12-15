import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const REQUIRED_APPROVALS = [
  "external_communication",
  "financial_commitment",
  "legal_commitment",
  "sensitive_data_access",
  "production_release",
];

export function validateRegistry(registry) {
  const errors = [];
  if (!registry || typeof registry !== "object" || Array.isArray(registry)) {
    return ["Registry must be a JSON object."];
  }
  if (registry.schema_version !== "1.0.0") errors.push("schema_version must be 1.0.0.");
  if (registry.registry_status !== "design_only") {
    errors.push('registry_status must remain "design_only" until runtime evidence exists.');
  }
  if (!Array.isArray(registry.agents) || registry.agents.length === 0) {
    return [...errors, "agents must be a non-empty array."];
  }

  const ids = new Set();
  for (const [index, agent] of registry.agents.entries()) {
    const label = `agents[${index}]`;
    if (!agent || typeof agent !== "object" || Array.isArray(agent)) {
      errors.push(`${label} must be an object.`);
      continue;
    }
    for (const field of ["id", "mission", "group", "purpose", "status"]) {
      if (typeof agent[field] !== "string" || !agent[field].trim()) {
        errors.push(`${label}.${field} must be a non-empty string.`);
      }
    }
    if (typeof agent.id === "string") {
      if (ids.has(agent.id)) errors.push(`Duplicate agent id: ${agent.id}.`);
      ids.add(agent.id);
    }
    if (!["documented", "proposed", "implemented", "tested", "operational"].includes(agent.status)) {
      errors.push(`${label}.status is not an allowed lifecycle status.`);
    }
    for (const field of ["allowed_actions", "prohibited_actions", "approval_required_for"]) {
      if (!Array.isArray(agent[field]) || agent[field].some(item => typeof item !== "string" || !item.trim())) {
        errors.push(`${label}.${field} must be an array of non-empty strings.`);
      }
    }
    if (Array.isArray(agent.approval_required_for)) {
      for (const approval of REQUIRED_APPROVALS) {
        if (!agent.approval_required_for.includes(approval)) {
          errors.push(`${label} is missing mandatory approval gate: ${approval}.`);
        }
      }
    }
  }
  return errors;
}

async function main() {
  const registryPath = path.join(path.dirname(fileURLToPath(import.meta.url)), "agent-registry.json");
  const registry = JSON.parse(await readFile(registryPath, "utf8"));
  const errors = validateRegistry(registry);
  if (errors.length) {
    for (const error of errors) process.stderr.write(`ERROR: ${error}\\n`);
    process.exitCode = 1;
    return;
  }
  process.stdout.write(`Agent registry valid: ${registry.agents.length} roles; design-only status preserved.\\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    process.stderr.write(`Registry validation failed: ${error.message}\\n`);
    process.exitCode = 1;
  });
}
