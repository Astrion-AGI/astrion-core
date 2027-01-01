import test from "node:test";
import assert from "node:assert/strict";
import { evaluateInfernoObservationQuality } from "./inferno-visual-quality.mjs";

const good = [
  { view: "front_three_quarter", observation: "The paired headlights flank a broad grille, while the hood slopes toward a projecting front splitter beneath the bumper." },
  { view: "side", observation: "The front and rear wheel assemblies sit inside pronounced wheel arches, and a sculpted side intake cuts into the door panel." },
  { view: "rear_three_quarter", observation: "A broad rear wing spans above the rear lamps, while twin exhaust outlets sit below the rear bumper and diffuser." }
];

test("accepts distinct, view-specific component evidence", () => {
  const result = evaluateInfernoObservationQuality(good, {
    requiredViews: ["front_three_quarter", "side", "rear_three_quarter"]
  });
  assert.equal(result.passed, true);
  assert.ok(result.views.every(view => view.viewSpecificFeatures.length >= 2));
});

test("rejects generic component lists that do not establish the requested view", () => {
  const result = evaluateInfernoObservationQuality([
    { view: "front_three_quarter", observation: "A red vehicle is visible with a wheel, a body panel, and a roof under bright lighting." },
    { view: "side", observation: "A red race car is stationary on a racetrack, with its front facing the camera. The car's body panels, wheels, and headlights are clearly visible." },
    { view: "rear_three_quarter", observation: "A red vehicle has wheels, a hood, a bumper and a roof, with the camera looking at the car." }
  ], { requiredViews: ["front_three_quarter", "side", "rear_three_quarter"] });
  assert.equal(result.passed, false);
  assert.equal(result.views[1].hasRequiredViewFeature, false);
  assert.ok(result.views[1].contradictions.length > 0);
});

test("rejects missing camera observations", () => {
  const result = evaluateInfernoObservationQuality([
    { view: "front_three_quarter", observation: "The front headlights and lower splitter are visible with distinct shapes and placement." },
    { view: "side", observation: "The front wheel and rear wheel are visible beneath the side body panels, with clear separation." }
  ], { requiredViews: ["front_three_quarter", "side", "rear_three_quarter"] });
  assert.equal(result.passed, false);
  assert.equal(result.views.find(item => item.view === "rear_three_quarter").characterCount, 0);
});

test("rejects one assembly described with multiple synonyms", () => {
  const result = evaluateInfernoObservationQuality([
    { view: "front_three_quarter", observation: "The car's front bumper is visible, showing a solid, rectangular shape integrated with the bodywork." },
    { view: "side", observation: "The car's front wheel, tire and rim are prominently visible with a detailed appearance." },
    { view: "rear_three_quarter", observation: "The rear wing is prominently visible, extending horizontally from the car's rear with a sleek shape." }
  ], { requiredViews: ["front_three_quarter", "side", "rear_three_quarter"] });
  assert.equal(result.passed, false);
});
