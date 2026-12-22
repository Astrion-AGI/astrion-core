import test from "node:test";
import assert from "node:assert/strict";
import { createCsrfToken, isJsonContentType, isValidCsrfToken } from "./csrf-policy.mjs";

test("creates a stable session-bound CSRF token", () => {
  const first = createCsrfToken("a".repeat(64));
  assert.match(first, /^[a-f0-9]{64}$/);
  assert.equal(first, createCsrfToken("a".repeat(64)));
  assert.notEqual(first, createCsrfToken("b".repeat(64)));
});

test("validates CSRF tokens in constant-time comparison and rejects malformed values", () => {
  const expected = createCsrfToken("a".repeat(64));
  assert.equal(isValidCsrfToken(expected, expected), true);
  assert.equal(isValidCsrfToken("b".repeat(64), expected), false);
  assert.equal(isValidCsrfToken(undefined, expected), false);
  assert.equal(isValidCsrfToken("not-a-token", expected), false);
  assert.equal(isValidCsrfToken(expected, "not-a-token"), false);
});

test("accepts JSON content types with optional parameters only", () => {
  assert.equal(isJsonContentType("application/json"), true);
  assert.equal(isJsonContentType("application/json; charset=utf-8"), true);
  assert.equal(isJsonContentType("Application/JSON"), true);
  assert.equal(isJsonContentType("text/plain"), false);
  assert.equal(isJsonContentType("application/x-www-form-urlencoded"), false);
  assert.equal(isJsonContentType(undefined), false);
});
