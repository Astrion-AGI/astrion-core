import test from "node:test";
import assert from "node:assert/strict";
import { createContinuumExecutionClock } from "./continuum-execution-clock.mjs";

test("CONTINUUM clock measures awaited work and excludes idle time", async () => {
  let now = 100;
  const clock = createContinuumExecutionClock({ now: () => now });
  now += 5000;
  const value = await clock.measure("control_command", async () => {
    now += 17.25;
    return "ok";
  });
  now += 9000;
  await clock.measure("dmp_recovery", async () => { now += 4.5; });
  const snapshot = clock.snapshot();
  assert.equal(value, "ok");
  assert.equal(snapshot.activeExecutionTimeMeasured, true);
  assert.equal(snapshot.operationCount, 2);
  assert.equal(snapshot.activeExecutionTimeMs, 21.75);
  assert.deepEqual(snapshot.breakdown, {
    control_command: { count: 1, durationMs: 17.25 },
    dmp_recovery: { count: 1, durationMs: 4.5 }
  });
});

test("CONTINUUM clock records failed work duration", async () => {
  let now = 0;
  const clock = createContinuumExecutionClock({ now: () => now });
  await assert.rejects(clock.measure("hosted_engineering", async () => {
    now += 12;
    throw new Error("expected failure");
  }), /expected failure/);
  assert.equal(clock.snapshot().activeExecutionTimeMs, 12);
  assert.equal(clock.snapshot().operationCount, 1);
});

test("CONTINUUM clock rejects invalid labels and non-monotonic time", async () => {
  const clock = createContinuumExecutionClock({ now: () => 1 });
  await assert.rejects(clock.measure("bad label", async () => {}), /safe label/);
  let now = 2;
  const backwards = createContinuumExecutionClock({ now: () => now-- });
  await assert.rejects(backwards.measure("task", async () => {}), /moved backwards/);
});
