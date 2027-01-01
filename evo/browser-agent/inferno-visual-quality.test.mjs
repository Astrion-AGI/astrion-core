import test from "node:test";
import assert from "node:assert/strict";
import { evaluateInfernoObservationQuality } from "./inferno-visual-quality.mjs";

const good = [
  { view: "front_three_quarter", observation: ["The paired headlights sit above the outer corners of the front bumper.", "The front splitter projects below the grille across the lower nose."] },
  { view: "side", observation: ["The front and rear wheel assemblies sit inside pronounced wheel arches.", "A sculpted side intake cuts into the lower door panel."] },
  { view: "rear_three_quarter", observation: ["A broad rear wing spans above the rear lamps.", "Twin exhaust outlets sit below the rear bumper and diffuser."] }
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


test("rejects duplicate component statements disguised as two observations", () => {
  const result = evaluateInfernoObservationQuality([
    { view: "front_three_quarter", observation: ["The front headlight sits beside the bumper.", "The headlight housing has a bright rectangular lens."] },
    { view: "side", observation: ["The front wheel sits inside the wheel arch.", "The rear tire and rim form the same wheel assembly."] },
    { view: "rear_three_quarter", observation: ["The rear wing spans the tail.", "The wing endplate rises beside the rear deck."] }
  ], { requiredViews: ["front_three_quarter", "side", "rear_three_quarter"] });
  assert.equal(result.passed, false);
  assert.ok(result.views.every(view => view.separateComponentStatements >= 1));
});

test("requires two separately grounded component statements when structured observations are supplied", () => {
  const result = evaluateInfernoObservationQuality([
    { view: "front_three_quarter", observation: ["The front headlight sits above the outer bumper corner.", "A lower splitter projects beneath the grille."] },
    { view: "side", observation: ["The front and rear wheel assemblies sit within the arches.", "A side intake interrupts the lower door panel."] },
    { view: "rear_three_quarter", observation: ["The rear wing spans above the rear lamps.", "Twin exhaust outlets sit below the rear bumper."] }
  ], { requiredViews: ["front_three_quarter", "side", "rear_three_quarter"] });
  assert.equal(result.passed, true);
  assert.ok(result.views.every(view => view.separateComponentStatements === 2));
});


test("rejects two components collapsed into one unnumbered statement", () => {
  const result = evaluateInfernoObservationQuality([
    { view: "front_three_quarter", observation: "The paired headlights sit above the front splitter and grille." },
    good[1],
    good[2]
  ], { requiredViews: ["front_three_quarter", "side", "rear_three_quarter"] });
  assert.equal(result.passed, false);
});

test("recognizes two numbered component statements preserved in one frame string", () => {
  const result = evaluateInfernoObservationQuality([
    { view: "front_three_quarter", observation: "1. The paired headlights sit above the outer corners of the front bumper. 2. The front splitter projects below the grille across the lower nose." },
    good[1],
    good[2]
  ], { requiredViews: ["front_three_quarter", "side", "rear_three_quarter"] });
  assert.equal(result.passed, true);
  assert.equal(result.views[0].statementCount, 2);
});


test("accepts concise two-part evidence when both components are specifically described", () => {
  const result = evaluateInfernoObservationQuality([
    { view: "front_three_quarter", observation: ["1. front headlight, round and white", "2. hood edge, angled and red"] },
    good[1],
    good[2]
  ], { requiredViews: ["front_three_quarter", "side", "rear_three_quarter"] });
  assert.equal(result.passed, true);
  assert.equal(result.views[0].characterCount, 64);
  assert.equal(result.views[0].separateComponentStatements, 2);
});
