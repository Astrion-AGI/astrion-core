/**
 * ASTRION E.V.O. integration registry.
 * No credentials, browser cookies, or live site clients belong in this module.
 */
const freeze = (value) => Object.freeze(value);
export const INTEGRATIONS = freeze({
  upwork: freeze({
    id:"upwork", label:"Upwork", url:"https://www.upwork.com/",
    connectionMode:"chatgpt_connector_plus_api_gate",
    evoNativeConnected:false, chatgptConnectorConnected:true, apiApprovalRequired:true, apiEligibilityCurrentlyMet:false, automationAllowed:false,
    capabilities:freeze({trackOpportunities:true,trackApplications:true,trackAssignments:true,trackEarnings:true,readViaApprovedApi:false,submitApplications:false,executeClientWork:false}),
    blockers:freeze([
      "The connected ChatGPT Upwork connector is separate from the independent E.V.O. application.",
      "Upwork's published API criteria include $25,000 lifetime earnings/spend, a verified payment method, identity verification and a 90% Job Success Score for freelancers/agencies; the current profile has no completed jobs or feedback.",
      "Upwork API access is approval-gated and its published policy says API use is for personal/internal use, not commercial use.",
      "Unapproved bots, scraping and automated proposals can put the account at risk."
    ]),
    nextStep:"Keep using the authenticated ChatGPT connector for supervised discovery; do not pursue an API key unless eligibility changes and Upwork approves the use case."
  }),
  contra: freeze({
    id:"contra", label:"Contra", url:"https://contra.com/",
    connectionMode:"official_remote_mcp_oauth",
    evoNativeConnected:false, chatgptConnectorConnected:true, remoteMcpOfficiallyAdvertised:true, oauthRequired:true, evoOAuthBridgeImplemented:true, evoOAuthConfigured:false, automationAllowed:false,
    capabilities:freeze({trackOpportunities:true,trackApplications:true,trackAssignments:true,trackEarnings:false,readViaApprovedApi:false,submitApplications:false,executeClientWork:false}),
    blockers:freeze([
      "The user's Contra account is authenticated in ChatGPT, but that session cannot be transferred into E.V.O.",
      "The E.V.O. server-side OAuth/PKCE and read-only MCP bridge is implemented in the draft PR, but is not deployed or configured.",
      "Contra has not yet supplied the exact hosted endpoint, OAuth client registration, endpoints, redirect approval, or read-only scopes for ASTRION. The connector remains fail-closed until these are verified.",
      "No E.V.O. OAuth connection has been completed; account changes still require explicit user approval."
    ]),
    nextStep:"Obtain Contra-issued OAuth client registration and exact read-only scopes, then configure the server-side secrets and deploy only after explicit approval."
  }),
  ypai: freeze({
    id:"ypai", label:"YPAI", url:"https://freelancer.ypai.ai/",
    connectionMode:"contributor_portal_manual",
    evoNativeConnected:false, publicContributorApiVerified:false, technologyPartnerApiAdvertised:true, automationAllowed:false,
    capabilities:freeze({trackOpportunities:true,trackApplications:true,trackAssignments:true,trackEarnings:true,readViaApprovedApi:false,submitApplications:false,executeClientWork:false}),
    blockers:freeze([
      "No public API for individual contributor accounts has been verified.",
      "YPAI advertises API/SDK integration through its technology-partner programme; this is not evidence of contributor-account API access.",
      "A read-only contributor API access request was emailed to YPAI on 2026-12-23; response is pending."
    ]),
    nextStep:"Wait for YPAI's written response; if no contributor API is offered, use only approved notifications or exports."
  }),
  mindrift: freeze({
    id:"mindrift", label:"Mindrift", url:"https://mindrift.ai/",
    connectionMode:"contributor_portal_manual",
    evoNativeConnected:false, contributorApiVerified:false, automationAllowed:false,
    capabilities:freeze({trackOpportunities:true,trackApplications:true,trackAssignments:true,trackEarnings:true,readViaApprovedApi:false,submitApplications:false,executeClientWork:false}),
    blockers:freeze([
      "No official contributor-facing API for the Mindrift AI-training marketplace has been verified.",
      "The separate mindrift.art developer API is for paid model-generation services, not contributor opportunities or task management.",
      "Website scraping or browser automation must not be used to bypass platform controls."
    ]),
    nextStep:"Track tasks and deadlines in E.V.O.; use the contributor portal personally unless Mindrift publishes an approved integration."
  }),
  fiverr: freeze({
    id:"fiverr", label:"Fiverr", url:"https://www.fiverr.com/",
    connectionMode:"official_api_application_required",
    evoNativeConnected:false, officialApiAvailable:true, apiApprovalRequired:true, automationAllowed:false,
    capabilities:freeze({trackOpportunities:true,trackApplications:true,trackAssignments:true,trackEarnings:false,readViaApprovedApi:false,submitApplications:false,executeClientWork:false}),
    blockers:freeze([
      "Fiverr's public API requires an application review; credentials and permitted OAuth scopes are issued only after approval.",
      "No Fiverr developer credentials or OAuth authorization have been established for E.V.O."
    ]),
    nextStep:"Prepare a least-privilege read-only API request for Fiverr and wait for approval before implementing live account reads."
  })
});
export function listIntegrations(){return Object.values(INTEGRATIONS);}
export function getIntegration(id){return INTEGRATIONS[String(id||"").toLowerCase()]||null;}
export function canPerformIntegrationAction(id,action,taskPermission=false){
  const integration=getIntegration(id);
  if(!integration)return false;
  if(["trackOpportunities","trackApplications","trackAssignments","trackEarnings"].includes(action))return integration.capabilities[action]===true;
  if(action==="executeClientWork"&&id==="mindrift"&&taskPermission===true)return true;
  if(["executeClientWork","submitApplications","readViaApprovedApi"].includes(action))return integration.capabilities[action]===true;
  return false;
}
