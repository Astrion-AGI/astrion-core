import test from "node:test";
import assert from "node:assert/strict";
import { normalizeSupabaseRestBase } from "./supabase-url.mjs";

test("keeps a plain Supabase project URL unchanged", () => {
  assert.equal(
    normalizeSupabaseRestBase("https://example.supabase.co"),
    "https://example.supabase.co"
  );
});

test("removes a trailing REST API path", () => {
  assert.equal(
    normalizeSupabaseRestBase("https://example.supabase.co/rest/v1"),
    "https://example.supabase.co"
  );
});

test("removes a trailing REST API path and extra slashes", () => {
  assert.equal(
    normalizeSupabaseRestBase("https://example.supabase.co/rest/v1///"),
    "https://example.supabase.co"
  );
});

test("normalizes the REST path case-insensitively", () => {
  assert.equal(
    normalizeSupabaseRestBase("https://example.supabase.co/REST/V1/"),
    "https://example.supabase.co"
  );
});

test("handles missing configuration as an empty string", () => {
  assert.equal(normalizeSupabaseRestBase(undefined), "");
});
