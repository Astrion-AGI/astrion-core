import test from "node:test";
import assert from "node:assert/strict";
import { captureBrowserPreview } from "./browser-preview.mjs";

test("captures only a bounded viewport JPEG preview", async () => {
  let options;
  const result = await captureBrowserPreview({
    isClosed: () => false,
    async screenshot(value) { options = value; return Buffer.from("preview-image"); }
  });
  assert.equal(result.mimeType, "image/jpeg");
  assert.equal(result.encoding, "base64");
  assert.equal(Buffer.from(result.data, "base64").toString(), "preview-image");
  assert.equal(options.fullPage, false);
  assert.equal(options.animations, "disabled");
  assert.equal(options.quality, 58);
});

test("rejects closed pages and oversized preview images", async () => {
  await assert.rejects(captureBrowserPreview({ isClosed: () => true, screenshot() {} }), /not available/);
  await assert.rejects(captureBrowserPreview({
    isClosed: () => false, async screenshot() { return Buffer.alloc(1024); }
  }, { maxBytes: 100 }), /bounded image size/);
});
