import test from "node:test";
import assert from "node:assert/strict";
import {
  VILFORGE_SPECIALISTS, VILFORGE_DMP_WORKSTREAMS,
  VILFORGE_SPECIALIST_POLICY, createVilforgeSpecialistWorkstreams
} from "./vilforge-specialist-team.mjs";

test("defines eight distinct specialist disciplines with measurable validation", () => {
  assert.equal(VILFORGE_SPECIALISTS.length, 8);
  assert.equal(new Set(VILFORGE_SPECIALISTS.map(item => item.role)).size, 8);
  assert.ok(VILFORGE_SPECIALISTS.every(item => item.responsibilities.length > 0 && item.outputs.length > 0 && item.validation.length > 0));
  assert.deepEqual(VILFORGE_SPECIALIST_POLICY.specialists, VILFORGE_SPECIALISTS.map(item => item.role));
});

test("creates four stable DMP workstreams covering all eight specialists", () => {
  const options = { sprintId: "dmp-inferno-001" };
  const first = createVilforgeSpecialistWorkstreams(options);
  assert.deepEqual(first, createVilforgeSpecialistWorkstreams(options));
  assert.equal(first.length, 4);
  assert.deepEqual(first.map(item => item.workstreamKey), VILFORGE_DMP_WORKSTREAMS.map(item => item.key));
  assert.equal(new Set(first.map(item => item.sprintTaskId)).size, 4);
  assert.equal(new Set(first.map(item => item.engineeringTaskId)).size, 4);
  assert.ok(first.every(item => item.kind === "engineering_task" && item.domain === "engineering" && item.paths.length > 0));
  assert.deepEqual(first.flatMap(item => VILFORGE_DMP_WORKSTREAMS.find(stream => stream.key === item.workstreamKey).specialists).sort(), VILFORGE_SPECIALISTS.map(item => item.role).sort());
  assert.equal(new Set(first.flatMap(item => item.paths)).size, first.flatMap(item => item.paths).length);
});

test("rejects unsafe sprint, repository, base ref and context", () => {
  assert.throws(() => createVilforgeSpecialistWorkstreams({ sprintId: "../unsafe" }), /stable DMP sprint ID/);
  assert.throws(() => createVilforgeSpecialistWorkstreams({ sprintId: "dmp-inferno-002", repository: "owner/../repo" }), /Repository is invalid/);
  assert.throws(() => createVilforgeSpecialistWorkstreams({ sprintId: "dmp-inferno-003", baseRef: "../main" }), /Base ref is invalid/);
  assert.throws(() => createVilforgeSpecialistWorkstreams({ sprintId: "dmp-inferno-004", context: "" }), /context is invalid/);
});

test("keeps approval, CONTINUUM and independent GUARDIAN gates explicit", () => {
  assert.equal(VILFORGE_SPECIALIST_POLICY.forgeRequiresExactOwnerApproval, true);
  assert.equal(VILFORGE_SPECIALIST_POLICY.continuumRequired, true);
  assert.equal(VILFORGE_SPECIALIST_POLICY.guardianIndependentAndFailClosed, true);
  assert.equal(VILFORGE_SPECIALIST_POLICY.baselinePromotionAutomatic, false);
  assert.equal(VILFORGE_SPECIALIST_POLICY.paidFallback, false);
});
