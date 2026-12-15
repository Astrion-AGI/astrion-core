import test from "node:test";
import assert from "node:assert/strict";
import { calculateQuote } from "./quote-calculator.mjs";

test("calculates a simple untaxed quote", () => {
  assert.deepEqual(calculateQuote({ quantity: 2, unitPrice: 25 }), { subtotal: 50, taxAmount: 0, total: 50 });
});
test("calculates tax on the subtotal", () => {
  assert.deepEqual(calculateQuote({ quantity: 3, unitPrice: 19.99, taxPercent: 20 }), { subtotal: 59.97, taxAmount: 11.99, total: 71.96 });
});
test("supports zero quantity and zero price", () => {
  assert.deepEqual(calculateQuote({ quantity: 0, unitPrice: 0, taxPercent: 0 }), { subtotal: 0, taxAmount: 0, total: 0 });
});
test("rejects negative values", () => {
  assert.throws(() => calculateQuote({ quantity: -1, unitPrice: 10 }), RangeError);
  assert.throws(() => calculateQuote({ quantity: 1, unitPrice: -10 }), RangeError);
});
test("rejects tax above 100 percent", () => {
  assert.throws(() => calculateQuote({ quantity: 1, unitPrice: 10, taxPercent: 101 }), RangeError);
});
test("rejects non-finite input", () => {
  assert.throws(() => calculateQuote({ quantity: "nope", unitPrice: 10 }), TypeError);
});
