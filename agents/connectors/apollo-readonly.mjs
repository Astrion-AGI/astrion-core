const API_BASE = "https://api.apollo.io";
const MAX_RESPONSE_BYTES = 256 * 1024;
const MAX_FILTER_VALUES = 10;

function validateStringList(value, label, maxLength = 100) {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > MAX_FILTER_VALUES ||
      value.some(item => typeof item !== "string" || !item.trim() || item.length > maxLength)) {
    throw new TypeError(`${label} must be an array of at most ${MAX_FILTER_VALUES} non-empty strings (max ${maxLength} characters each).`);
  }
  return [...new Set(value.map(item => item.trim()))];
}

async function readLimitedText(response) {
  const declaredLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_RESPONSE_BYTES) {
    await response.body?.cancel();
    throw new Error("Apollo response exceeded the configured size limit.");
  }
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_RESPONSE_BYTES) {
        await reader.cancel();
        throw new Error("Apollo response exceeded the configured size limit.");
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
  return new TextDecoder().decode(bytes);
}

function sanitizePerson(person) {
  const org = person?.organization && typeof person.organization === "object"
    ? person.organization : {};
  return {
    id: typeof person.id === "string" ? person.id : null,
    first_name: typeof person.first_name === "string" ? person.first_name : null,
    last_name: typeof person.last_name === "string" ? person.last_name : null,
    title: typeof person.title === "string" ? person.title : null,
    linkedin_url: typeof person.linkedin_url === "string" ? person.linkedin_url : null,
    organization: {
      name: typeof org.name === "string" ? org.name : null,
      domain: typeof org.primary_domain === "string" ? org.primary_domain : null,
      industry: typeof org.industry === "string" ? org.industry : null,
      estimated_num_employees: Number.isFinite(org.estimated_num_employees) ? org.estimated_num_employees : null,
      city: typeof org.city === "string" ? org.city : null,
      state: typeof org.state === "string" ? org.state : null,
      country: typeof org.country === "string" ? org.country : null,
    },
  };
}

/**
 * Apollo People Search is a read-only discovery endpoint. It does not return
 * email addresses or phone numbers and Apollo documents it as zero-credit.
 */
export class ApolloReadOnlyConnector {
  #apiKey;
  #fetch;

  constructor({ apiKey, fetchImpl = globalThis.fetch } = {}) {
    if (typeof apiKey !== "string" || !apiKey.trim()) {
      throw new Error("A scoped Apollo API key is required from a server-side secret manager.");
    }
    if (typeof fetchImpl !== "function") throw new TypeError("fetchImpl must be a function.");
    this.#apiKey = apiKey;
    this.#fetch = fetchImpl;
  }

  async searchPeople({
    personTitles,
    personSeniorities,
    personLocations,
    organizationLocations,
    employeeRanges,
    keywords,
    page = 1,
    perPage = 25,
  } = {}) {
    const titles = validateStringList(personTitles, "personTitles");
    const seniorities = validateStringList(personSeniorities, "personSeniorities", 40);
    const peopleLocations = validateStringList(personLocations, "personLocations");
    const companyLocations = validateStringList(organizationLocations, "organizationLocations");
    const employees = validateStringList(employeeRanges, "employeeRanges", 30);
    if (keywords !== undefined && (typeof keywords !== "string" || keywords.length > 200)) {
      throw new TypeError("keywords must be a string no longer than 200 characters.");
    }
    if (!Number.isInteger(page) || page < 1 || page > 20) throw new RangeError("page must be an integer from 1 to 20.");
    if (!Number.isInteger(perPage) || perPage < 1 || perPage > 25) throw new RangeError("perPage must be an integer from 1 to 25.");

    const payload = {
      ...(titles ? { person_titles: titles } : {}),
      ...(seniorities ? { person_seniorities: seniorities } : {}),
      ...(peopleLocations ? { person_locations: peopleLocations } : {}),
      ...(companyLocations ? { organization_locations: companyLocations } : {}),
      ...(employees ? { organization_num_employees_ranges: employees } : {}),
      ...(keywords?.trim() ? { q_keywords: keywords.trim() } : {}),
      page,
      per_page: perPage,
    };
    const response = await this.#fetch(new URL("/api/v1/mixed_people/api_search", API_BASE), {
      method: "POST",
      redirect: "error",
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-cache",
        "x-api-key": this.#apiKey,
        Accept: "application/json",
        "User-Agent": "ASTRION-Apollo-ReadOnly",
      },
      body: JSON.stringify(payload),
    });
    if (!response.ok) throw new Error(`Apollo People Search failed with HTTP ${response.status}.`);
    const raw = await readLimitedText(response);
    let data;
    try { data = raw ? JSON.parse(raw) : null; }
    catch { throw new Error("Apollo returned invalid JSON."); }
    if (!data || !Array.isArray(data.people)) throw new Error("Apollo People Search returned an unexpected response shape.");
    return {
      people: data.people.slice(0, perPage).map(sanitizePerson),
      pagination: data.pagination && typeof data.pagination === "object"
        ? {
            page: Number.isInteger(data.pagination.page) ? data.pagination.page : page,
            per_page: Number.isInteger(data.pagination.per_page) ? data.pagination.per_page : perPage,
            total_entries: Number.isInteger(data.pagination.total_entries) ? data.pagination.total_entries : null,
            total_pages: Number.isInteger(data.pagination.total_pages) ? data.pagination.total_pages : null,
          }
        : null,
    };
  }
}
