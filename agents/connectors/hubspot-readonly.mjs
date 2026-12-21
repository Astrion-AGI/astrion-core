const API_BASE = "https://api.hubapi.com";
const ALLOWED_PROPERTIES = ["name", "domain", "industry", "numberofemployees", "city", "country"];

export class HubSpotReadOnlyConnector {
  #token;
  #fetch;

  constructor({ accessToken, fetchImpl = globalThis.fetch } = {}) {
    if (typeof accessToken !== "string" || !accessToken.trim()) {
      throw new Error("A HubSpot private-app token or OAuth access token is required from a secret manager.");
    }
    if (typeof fetchImpl !== "function") throw new TypeError("fetchImpl must be a function.");
    this.#token = accessToken;
    this.#fetch = fetchImpl;
  }

  async #get(path) {
    const response = await this.#fetch(new URL(path, API_BASE), {
      method: "GET",
      redirect: "error",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${this.#token}`,
        "User-Agent": "ASTRION-HubSpot-ReadOnly",
      },
    });
    if (!response.ok) throw new Error(`HubSpot read request failed with HTTP ${response.status}.`);
    const raw = await response.text();
    if (new TextEncoder().encode(raw).byteLength > 128 * 1024) {
      throw new Error("HubSpot response exceeded the configured size limit.");
    }
    try { return raw ? JSON.parse(raw) : null; }
    catch { throw new Error("HubSpot returned invalid JSON."); }
  }

  async listCompanies({ limit = 25, after } = {}) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new RangeError("limit must be an integer between 1 and 100.");
    }
    if (after !== undefined && (typeof after !== "string" || after.length > 200 || !/^[A-Za-z0-9_-]+$/.test(after))) {
      throw new TypeError("after must be a valid opaque HubSpot paging cursor.");
    }
    const query = new URLSearchParams({
      limit: String(limit),
      properties: ALLOWED_PROPERTIES.join(","),
      ...(after ? { after } : {}),
    });
    return this.#get(`/crm/v3/objects/companies?${query}`);
  }

  async getCompany(companyId) {
    if (typeof companyId !== "string" || !/^\d{1,20}$/.test(companyId)) {
      throw new TypeError("companyId must be a numeric HubSpot record ID.");
    }
    const query = new URLSearchParams({ properties: ALLOWED_PROPERTIES.join(",") });
    return this.#get(`/crm/v3/objects/companies/${companyId}?${query}`);
  }
}
