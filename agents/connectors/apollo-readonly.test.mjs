import test from "node:test";
import assert from "node:assert/strict";
import { ApolloReadOnlyConnector } from "./apollo-readonly.mjs";

test("searches people through the fixed Apollo endpoint with bounded filters", async () => {
  let request;
  const connector = new ApolloReadOnlyConnector({
    apiKey: "apollo-secret",
    fetchImpl: async (url, options) => {
      request = { url: new URL(url), options };
      return new Response(JSON.stringify({
        people: [{
          id: "person-1",
          first_name: "Ada",
          last_name: "Lovelace",
          title: "Founder",
          linkedin_url: "https://www.linkedin.com/in/example",
          email: "must-not-leak@example.com",
          phone_numbers: [{ raw_number: "+10000000000" }],
          organization: {
            name: "Analytical Engines",
            primary_domain: "example.com",
            industry: "Software",
            estimated_num_employees: 12,
            city: "London",
            country: "United Kingdom",
          },
        }],
        pagination: { page: 1, per_page: 10, total_entries: 1, total_pages: 1 },
      }), { status: 200 });
    },
  });
  const result = await connector.searchPeople({
    personTitles: ["Founder", "CEO"],
    personSeniorities: ["owner"],
    organizationLocations: ["United States"],
    employeeRanges: ["1,10"],
    perPage: 10,
  });
  assert.equal(request.url.origin, "https://api.apollo.io");
  assert.equal(request.url.pathname, "/api/v1/mixed_people/api_search");
  assert.equal(request.options.method, "POST");
  assert.equal(request.options.redirect, "error");
  assert.equal(request.options.headers["x-api-key"], "apollo-secret");
  const body = JSON.parse(request.options.body);
  assert.deepEqual(body.person_titles, ["Founder", "CEO"]);
  assert.deepEqual(body.person_seniorities, ["owner"]);
  assert.deepEqual(body.organization_locations, ["United States"]);
  assert.deepEqual(body.organization_num_employees_ranges, ["1,10"]);
  assert.equal(body.per_page, 10);
  assert.equal(result.people[0].organization.name, "Analytical Engines");
  assert.equal("email" in result.people[0], false);
  assert.equal("phone_numbers" in result.people[0], false);
  assert.equal(JSON.stringify(result).includes("must-not-leak"), false);
});

test("rejects excessive or malformed search filters", async () => {
  const connector = new ApolloReadOnlyConnector({ apiKey: "x", fetchImpl: async () => new Response('{"people":[]}') });
  await assert.rejects(connector.searchPeople({ personTitles: "Founder" }), /personTitles/);
  await assert.rejects(connector.searchPeople({ personLocations: Array(11).fill("US") }), /personLocations/);
  await assert.rejects(connector.searchPeople({ perPage: 100 }), /perPage/);
  await assert.rejects(connector.searchPeople({ page: 21 }), /page/);
  await assert.rejects(connector.searchPeople({ keywords: "x".repeat(201) }), /keywords/);
});

test("redacts API response bodies and API keys from errors", async () => {
  const connector = new ApolloReadOnlyConnector({
    apiKey: "apollo-secret",
    fetchImpl: async () => new Response("private server details", { status: 403 }),
  });
  await assert.rejects(connector.searchPeople(), error =>
    error.message.includes("403") && !error.message.includes("apollo-secret") && !error.message.includes("private server details"));
});

test("enforces response size while streaming", async () => {
  const connector = new ApolloReadOnlyConnector({
    apiKey: "x",
    fetchImpl: async () => new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(150 * 1024));
        controller.enqueue(new Uint8Array(120 * 1024));
        controller.close();
      },
    }), { status: 200 }),
  });
  await assert.rejects(connector.searchPeople(), /response exceeded the configured size limit/);
});
