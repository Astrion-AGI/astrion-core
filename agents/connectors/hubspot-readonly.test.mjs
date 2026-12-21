import test from "node:test";
import assert from "node:assert/strict";
import { HubSpotReadOnlyConnector } from "./hubspot-readonly.mjs";

test("lists only an allowlisted set of company properties", async () => {
  let request;
  const connector = new HubSpotReadOnlyConnector({
    accessToken: "secret-token",
    fetchImpl: async (url, options) => {
      request = { url: new URL(url), options };
      return new Response(JSON.stringify({ results: [] }), { status: 200 });
    },
  });
  assert.deepEqual(await connector.listCompanies({ limit: 10 }), { results: [] });
  assert.equal(request.url.origin, "https://api.hubapi.com");
  assert.equal(request.url.pathname, "/crm/v3/objects/companies");
  assert.equal(request.url.searchParams.get("limit"), "10");
  assert.equal(request.url.searchParams.get("properties"), "name,domain,industry,numberofemployees,city,country");
  assert.equal(request.options.method, "GET");
  assert.equal(request.options.redirect, "error");
  assert.equal(request.options.headers.Authorization, "Bearer secret-token");
});

test("validates company ID and page cursor", async () => {
  const connector = new HubSpotReadOnlyConnector({ accessToken: "x", fetchImpl: async () => new Response("{}") });
  await assert.rejects(connector.getCompany("1/../contacts"), /numeric/);
  await assert.rejects(connector.listCompanies({ after: "../admin" }), /cursor/);
  await assert.rejects(connector.listCompanies({ limit: 101 }), /limit/);
});

test("does not expose response body or access token in errors", async () => {
  const connector = new HubSpotReadOnlyConnector({
    accessToken: "secret-token",
    fetchImpl: async () => new Response("sensitive body", { status: 403 }),
  });
  await assert.rejects(connector.listCompanies(), error =>
    !error.message.includes("secret-token") && !error.message.includes("sensitive body") && error.message.includes("403"));
});
