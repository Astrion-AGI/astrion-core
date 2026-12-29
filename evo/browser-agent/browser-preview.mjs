export async function captureBrowserPreview(page, { maxBytes = 1_000_000, quality = 58 } = {}) {
  if (!page || typeof page.screenshot !== "function" || typeof page.isClosed !== "function" || page.isClosed()) {
    throw new Error("The active browser page is not available for preview.");
  }
  const bytes = await page.screenshot({
    type: "jpeg",
    quality: Math.max(35, Math.min(75, Math.trunc(Number(quality) || 58))),
    fullPage: false,
    animations: "disabled",
    timeout: 5000
  });
  if (!Buffer.isBuffer(bytes) || bytes.length === 0 || bytes.length > maxBytes) {
    throw new Error("The browser preview is empty or exceeds its bounded image size.");
  }
  return { mimeType: "image/jpeg", encoding: "base64", data: bytes.toString("base64"), bytes: bytes.length };
}
