/**
 * ASTRION quote arithmetic.
 * Deterministic helper only; this does not calculate legally applicable taxes.
 */

function parseFiniteInput(value, field) {
  if (typeof value !== "number" && typeof value !== "string") {
    throw new TypeError(`${field} must be a number or numeric string.`);
  }
  if (typeof value === "string" && value.trim() === "") {
    throw new TypeError(`${field} must not be empty.`);
  }
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    throw new TypeError(`${field} must be a finite number.`);
  }
  return parsed;
}

function round2(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function calculateQuote({ quantity, unitPrice, taxPercent = 0 }) {
  const q = parseFiniteInput(quantity, "Quantity");
  const p = parseFiniteInput(unitPrice, "Unit price");
  const tax = parseFiniteInput(taxPercent, "Tax percent");

  if (q < 0 || p < 0 || tax < 0 || tax > 100) {
    throw new RangeError("Quantity, price and tax are outside allowed bounds.");
  }

  const subtotal = q * p;
  const taxAmount = subtotal * tax / 100;
  const total = subtotal + taxAmount;
  const values = [subtotal, taxAmount, total];

  if (!values.every(Number.isFinite)) {
    throw new RangeError("Quote total is outside the supported numeric range.");
  }
  if (!values.every((value) => Math.abs(value * 100) <= Number.MAX_SAFE_INTEGER)) {
    throw new RangeError("Quote total exceeds safe two-decimal currency precision.");
  }

  return {
    subtotal: round2(subtotal),
    taxAmount: round2(taxAmount),
    total: round2(total),
  };
}
