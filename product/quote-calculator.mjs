/**
 * ASTRION quote arithmetic.
 * Deterministic helper only; this does not calculate legally applicable taxes.
 */
export function calculateQuote({ quantity, unitPrice, taxPercent = 0 }) {
  const q = Number(quantity);
  const p = Number(unitPrice);
  const tax = Number(taxPercent);
  if (![q, p, tax].every(Number.isFinite)) throw new TypeError("Quote inputs must be finite numbers.");
  if (q < 0 || p < 0 || tax < 0 || tax > 100) throw new RangeError("Quantity, price and tax are outside allowed bounds.");
  const subtotal = q * p;
  const taxAmount = subtotal * tax / 100;
  const total = subtotal + taxAmount;
  if (![subtotal, taxAmount, total].every(Number.isFinite)) throw new RangeError("Quote total is outside the supported numeric range.");
  return { subtotal: round2(subtotal), taxAmount: round2(taxAmount), total: round2(total) };
}
function round2(value) { return Math.round((value + Number.EPSILON) * 100) / 100; }
