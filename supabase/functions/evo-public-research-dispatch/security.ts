export function isDispatchExplicitlyEnabled(value: string | undefined): boolean {
  return value === "true";
}

export type DispatchInput = {
  tenantId: string;
  targetUrl: URL;
  maxTextChars: number;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ALLOWED_FIELDS = new Set(["tenant_id", "target_url", "max_text_chars"]);

export function parseDispatchInput(value: unknown): DispatchInput {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Invalid request.");
  }
  const input = value as Record<string, unknown>;
  if (Object.keys(input).some((key) => !ALLOWED_FIELDS.has(key))) {
    throw new Error("Unsupported request fields.");
  }
  if (typeof input.tenant_id !== "string" || !UUID.test(input.tenant_id)) {
    throw new Error("A valid workspace is required.");
  }
  if (typeof input.target_url !== "string" || input.target_url.length > 2048) {
    throw new Error("A valid public HTTPS URL is required.");
  }

  let targetUrl: URL;
  try {
    targetUrl = new URL(input.target_url);
  } catch {
    throw new Error("A valid public HTTPS URL is required.");
  }
  const hostname = targetUrl.hostname.toLowerCase().replace(/\.$/, "");
  if (
    targetUrl.protocol !== "https:" ||
    targetUrl.username ||
    targetUrl.password ||
    (targetUrl.port && targetUrl.port !== "443") ||
    !hostname ||
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal") ||
    hostname.endsWith(".test")
  ) {
    throw new Error("Only public HTTPS URLs are accepted.");
  }

  const maxTextChars = input.max_text_chars === undefined ? 8000 : input.max_text_chars;
  if (
    typeof maxTextChars !== "number" ||
    !Number.isSafeInteger(maxTextChars) ||
    maxTextChars < 1000 ||
    maxTextChars > 12000
  ) {
    throw new Error("max_text_chars must be an integer from 1000 to 12000.");
  }

  return { tenantId: input.tenant_id, targetUrl, maxTextChars };
}

export async function readBoundedBody(request: Request, maxBytes = 3000): Promise<string> {
  const declaredLength = request.headers.get("content-length");
  if (declaredLength !== null) {
    const parsedLength = Number(declaredLength);
    if (!Number.isSafeInteger(parsedLength) || parsedLength < 0 || parsedLength > maxBytes) {
      throw new Error("Request body too large.");
    }
  }
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error("Request body too large.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}
