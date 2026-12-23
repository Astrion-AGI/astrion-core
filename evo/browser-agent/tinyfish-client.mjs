const SEARCH_ENDPOINT = "https://api.search.tinyfish.ai/";
const FETCH_ENDPOINT = "https://api.fetch.tinyfish.ai/";
const MAX_RESPONSE_BYTES = 2_000_000;

function apiKeyFrom(env) {
  const key = String(env.TINYFISH_API_KEY || "").trim();
  if (key.length < 16 || key.length > 512 || /[\r\n\0]/.test(key)) return "";
  return key;
}

function requireText(value, name, max) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max) {
    throw new Error(name + " must be between 1 and " + max + " characters.");
  }
  return value.trim();
}

async function readJson(response) {
  const raw = await response.text();
  if (raw.length > MAX_RESPONSE_BYTES) throw new Error("TinyFish response exceeded the 2 MB safety limit.");
  let data;
  try { data = raw ? JSON.parse(raw) : {}; }
  catch { throw new Error("TinyFish returned an invalid JSON response."); }
  if (!response.ok) {
    const error = new Error("TinyFish request failed with HTTP " + response.status + ".");
    error.statusCode = response.status === 402 ? 402 : response.status === 401 ? 401 : response.status >= 500 ? 502 : 400;
    throw error;
  }
  return data;
}

async function request(endpoint, payload, { env = process.env, fetchImpl = fetch } = {}) {
  const key = apiKeyFrom(env);
  if (!key) {
    const error = new Error("TinyFish API key is not configured on the E.V.O. server.");
    error.statusCode = 503;
    throw error;
  }
  let response;
  try {
    response = await fetchImpl(endpoint, {
      method: payload ? "POST" : "GET",
      headers: {
        "X-API-Key": key,
        accept: "application/json",
        ...(payload ? { "content-type": "application/json" } : {})
      },
      ...(payload ? { body: JSON.stringify(payload) } : {}),
      signal: AbortSignal.timeout(25000),
      redirect: "error"
    });
  } catch (error) {
    if (error?.name === "TimeoutError" || error?.name === "AbortError") {
      const timeout = new Error("TinyFish request timed out.");
      timeout.statusCode = 504;
      throw timeout;
    }
    const network = new Error("TinyFish could not be reached. Check server connectivity.");
    network.statusCode = 502;
    throw network;
  }
  return readJson(response);
}

export function getTinyFishStatus(env = process.env) {
  const configured = Boolean(apiKeyFrom(env));
  return {
    provider: "tinyfish",
    configured,
    mode: "read-only-search-and-fetch",
    capabilities: ["public_web_search", "public_page_fetch"],
    writesEnabled: false,
    authenticatedBrowserEnabled: false,
    agentAutomationEnabled: false,
    message: configured
      ? "TinyFish Search and Fetch are configured. Browser automation, login, form filling and website writes are not enabled."
      : "Add TINYFISH_API_KEY as a server-side Codespaces secret to enable read-only Search and Fetch."
  };
}

export async function tinyFishSearch(input, options = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("A search request is required.");
  const query = requireText(input.query, "query", 500);
  const page = input.page === undefined ? 0 : Number(input.page);
  if (!Number.isInteger(page) || page < 0 || page > 10) throw new Error("page must be an integer from 0 to 10.");
  const url = new URL(SEARCH_ENDPOINT);
  url.searchParams.set("query", query);
  if (page) url.searchParams.set("page", String(page));
  if (input.location !== undefined) url.searchParams.set("location", requireText(input.location, "location", 8));
  if (input.language !== undefined) url.searchParams.set("language", requireText(input.language, "language", 12));
  return request(url, null, options);
}

export async function tinyFishFetch(input, options = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("A fetch request is required.");
  if (!Array.isArray(input.urls) || input.urls.length < 1 || input.urls.length > 5) {
    throw new Error("urls must contain between 1 and 5 public HTTPS URLs.");
  }
  const urls = input.urls.map((raw, index) => {
    if (typeof raw !== "string" || raw.length > 2048) throw new Error("URL " + (index + 1) + " is invalid or too long.");
    let url;
    try { url = new URL(raw); } catch { throw new Error("URL " + (index + 1) + " is invalid."); }
    if (url.protocol !== "https:" || url.username || url.password || url.port) {
      throw new Error("Only public HTTPS URLs on the default port, without embedded credentials, are allowed.");
    }
    const host = url.hostname.toLowerCase().replace(/\\.$/, "");
    if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") ||
        host.endsWith(".internal") || host.endsWith(".test")) {
      throw new Error("Private and local network destinations are blocked.");
    }
    return url.href;
  });
  const format = input.format === undefined ? "markdown" : input.format;
  if (!["markdown", "html", "json"].includes(format)) throw new Error("format must be markdown, html, or json.");
  return request(FETCH_ENDPOINT, { urls, format, links: false, image_links: false }, options);
}
