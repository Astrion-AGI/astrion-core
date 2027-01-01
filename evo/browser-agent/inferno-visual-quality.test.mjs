import test from "node:test";
import assert from "node:assert/strict";
import { evaluateInfernoObservationQuality } from "./inferno-visual-quality.mjs";

const weakHistoricalObservations = [
  { view: "gameplay_chase", observation: "The car is red and has a sleek, aerodynamic design." },
  { view: "side", observation: "The car has a sleek, aerodynamic design with a prominent front splitter and a rear wing." },
  { view: "rear_three_quarter", observation: "The vehicle has a prominent rear wing and a large rear diffuser." }
];

test("rejects historical generic VIE descriptions", () => {
  const result = evaluateInfernoObservationQuality(weakHistoricalObservations);
  assert.equal(result.passed, false);
  assert.equal(result.views.length, 3);
});

test("rejects missing camera observations", () => {
  const result = evaluateInfernoObservationQuality([
    { view: "gameplay_chase", observation: "The front headlights and lower splitter are visible with distinct shapes and placement." },
    { view: "side", observation: "The front wheel and rear wheel are visible beneath the side body panels, with clear separation." }
  ]);
  assert.equal(result.passed, false);
  assert.equal(result.views.find(item => item.view === "rear_three_quarter").characterCount, 0);
});

test("accepts substantive multi-component observations for every required view", () => {
  const observations = [
    { view: "gameplay_chase", observation: "The paired headlights sit low beside a wide central grille, while the front splitter projects forward beneath the bumper." },
    { view: "side", observation: "The large front and rear wheels sit inside pronounced arches, and a sculpted side intake interrupts the lower door panel." },
    { view: "rear_three_quarter", observation: "A broad rear wing spans the tail above the rear lamps, while twin exhaust outlets sit below the bumper and diffuser." }
  ];
  const result = evaluateInfernoObservationQuality(observations);
  assert.equal(result.passed, true);
  assert.ok(result.views.every(item => item.distinctVisibleFeatures.length >= 2));
});
