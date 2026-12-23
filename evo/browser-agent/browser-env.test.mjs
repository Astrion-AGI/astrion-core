import test from "node:test";
import assert from "node:assert/strict";
import { getBrowserChildEnvironment } from "./browser-env.mjs";

test("browser child environment strips API keys, tokens, passwords and signing secrets", () => {
  const safe = getBrowserChildEnvironment({
    PATH: "/usr/bin",
    NODE_ENV: "test",
    TINYFISH_API_KEY: "tinyfish-secret",
    OPENAI_API_KEY: "openai-secret",
    ASTRION_GITHUB_PRIVATE_KEY: "pem-secret",
    ASTRION_SUPABASE_BACKEND_KEY: "supabase-secret",
    SESSION_TOKEN: "session-secret",
    DB_PASSWORD: "password-secret",
    ASTRION_ACCESS_KEY_FILE: "/tmp/access-key",
    SUPABASE_KEY: "legacy-key",
    NORMAL_SETTING: "kept"
  });
  assert.deepEqual(safe, {
    PATH: "/usr/bin",
    NODE_ENV: "test",
    NORMAL_SETTING: "kept"
  });
  assert.equal(JSON.stringify(safe).includes("secret"), false);
});

test("browser child environment does not mutate the parent environment", () => {
  const input = { TINYFISH_API_KEY: "secret", PATH: "/bin" };
  const safe = getBrowserChildEnvironment(input);
  assert.deepEqual(input, { TINYFISH_API_KEY: "secret", PATH: "/bin" });
  assert.deepEqual(safe, { PATH: "/bin" });
});
