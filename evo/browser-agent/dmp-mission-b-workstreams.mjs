import { createHash } from "node:crypto";

const ID = /^[a-z0-9][a-z0-9-]{7,63}$/;
const STREAMS = Object.freeze([
  {
    key: "evo-orchestrator",
    objective: "Advance the E.V.O. Engineering Orchestrator and supervised engineering runtime.",
    paths: ["evo/code-agent/engineering-orchestrator.mjs", "evo/code-agent/dual-mission-worker.mjs"],
    suite: "code-agent"
  },
  {
    key: "data-factory",
    objective: "Build the reusable Data Factory and evidence-backed Knowledge Base.",
    paths: ["evo/browser-agent/data-factory.mjs", "evo/browser-agent/research-session.mjs"],
    suite: "browser-agent"
  },
  {
    key: "kse",
    objective: "Develop the Knowledge-to-Skills Engine with traceable source-to-skill provenance.",
    paths: ["evo/code-agent/knowledge-skill-engine.mjs", "evo/code-agent/astrion-agent-registry.mjs"],
    suite: "code-agent"
  },
  {
    key: "vie",
    objective: "Advance VIE video understanding, decoded-frame evidence and timestamped lecture generation.",
    paths: ["evo/browser-agent/video-research-session.mjs", "evo/browser-agent/video-research.mjs"],
    suite: "browser-agent"
  }
]);

export function createMissionBWorkstreamDescriptors({
  sprintId,
  repository = "Astrion-AGI/astrion-core",
  baseRef = "main",
  context = "Mission B workstream. Preserve founder delivery capacity, Law Zero, owner approval gates and evidence-backed checkpoints.",
  evidence = []
} = {}) {
  if (typeof sprintId !== "string" || !ID.test(sprintId)) throw new Error("Mission-B plan requires a stable DMP sprint ID.");
  if (typeof repository !== "string" || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository)) throw new Error("Mission-B plan repository is invalid.");
  if (typeof baseRef !== "string" || !/^[A-Za-z0-9._/-]{1,120}$/.test(baseRef) || baseRef.includes("..") || baseRef.startsWith("-")) throw new Error("Mission-B plan base ref is invalid.");
  if (typeof context !== "string" || !context.trim() || context.length > 2500) throw new Error("Mission-B plan context is invalid.");
  if (!Array.isArray(evidence) || evidence.length > 12 || evidence.some(item => typeof item !== "string" || !item.trim() || item.length > 700)) throw new Error("Mission-B plan evidence is invalid.");
  const suffix = createHash("sha256").update(sprintId, "utf8").digest("hex").slice(0, 10);
  return STREAMS.map(stream => ({
    sprintTaskId: "mission-b-" + stream.key + "-" + suffix,
    workstreamKey: stream.key,
    engineeringTaskId: "engineering-" + stream.key + "-" + suffix,
    objective: stream.objective,
    kind: "engineering_task",
    repository,
    baseRef,
    domain: "engineering",
    paths: [...stream.paths],
    context: context.trim(),
    evidence: [...evidence],
    suite: stream.suite,
    dependencies: []
  }));
}

export const DMP_MISSION_B_WORKSTREAM_KEYS = Object.freeze(STREAMS.map(stream => stream.key));
