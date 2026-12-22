/**
 * ASTRION E.V.O. integration registry.
 * No credentials, browser cookies, or live site clients belong in this module.
 */
const freeze = (value) => Object.freeze(value);
export const INTEGRATIONS = freeze({
  upwork: freeze({
    id:"upwork", label:"Upwork", url:"https://www.upwork.com/",
    connectionMode:"chatgpt_connector_plus_api_gate",
    evoNativeConnected:false, publicContributorApiVerified:false, automationAllowed:false,
    capabilities:freeze({trackOpportunities:true,trackApplications:true,trackAssignments:true,trackEarnings:true,readViaApprovedApi:false,submitApplications:false,executeClientWork:false}),
    blockers:freeze([
      "E.V.O. has no approved Upwork API credentials.",
      "Upwork API access has account eligibility requirements and is not a general commercial integration.",
      "The existing ChatGPT Upwork connector is separate from the independent E.V.O. application.",
      "Unapproved bots, scraping, and automated proposals can put the account at risk."
    ]),
    nextStep:"Use the existing approved ChatGPT connector for supervised discovery; revisit a native API only if Upwork approves access."
  }),
  ypai: freeze({
    id:"ypai", label:"YPAI", url:"https://freelancer.ypai.ai/",
    connectionMode:"contributor_portal_manual",
    evoNativeConnected:false, publicContributorApiVerified:false, technologyPartnerApiAdvertised:true, automationAllowed:false,
    capabilities:freeze({trackOpportunities:true,trackApplications:true,trackAssignments:true,trackEarnings:true,readViaApprovedApi:false,submitApplications:false,executeClientWork:false}),
    blockers:freeze([
      "No public API for individual contributor accounts has been verified.",
      "YPAI advertises API/SDK integration through its technology-partner programme; this is not evidence of contributor-account API access."
    ]),
    nextStep:"Use the contributor portal manually; investigate the technology-partner route separately only if ASTRION has a concrete partnership case."
  }),
  mindrift: freeze({
    id:"mindrift", label:"Mindrift", url:"https://mindrift.ai/",
    connectionMode:"human_performed_tasks",
    evoNativeConnected:false, publicContributorApiVerified:false, automationAllowed:false,
    capabilities:freeze({trackOpportunities:true,trackApplications:true,trackAssignments:true,trackEarnings:true,readViaApprovedApi:false,submitApplications:false,executeClientWork:false}),
    blockers:freeze([
      "Mindrift prohibits automated task completion unless the specific task expressly permits it.",
      "E.V.O. must not use bots, scripts, or AI agents to perform or submit contributor tasks by default."
    ]),
    nextStep:"E.V.O. may track tasks and deadlines; the contributor performs the work and submission personally unless task-specific rules explicitly allow assistance."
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
