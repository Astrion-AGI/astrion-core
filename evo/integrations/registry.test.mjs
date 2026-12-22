import test from "node:test";
import assert from "node:assert/strict";
import {INTEGRATIONS,listIntegrations,getIntegration,canPerformIntegrationAction} from "./registry.mjs";

test("registry exposes all five earning platforms",()=>{
 assert.deepEqual(listIntegrations().map(x=>x.id).sort(),["contra","fiverr","mindrift","upwork","ypai"]);
});
test("unknown integrations and actions fail closed",()=>{
 assert.equal(getIntegration("unknown"),null);
 assert.equal(canPerformIntegrationAction("unknown","trackEarnings"),false);
 assert.equal(canPerformIntegrationAction("upwork","deleteAccount"),false);
});
test("all platforms support local opportunity and assignment tracking",()=>{
 for(const id of ["upwork","contra","ypai","mindrift","fiverr"]){
  for(const action of ["trackOpportunities","trackApplications","trackAssignments"])
   assert.equal(canPerformIntegrationAction(id,action),true);
 }
});
test("no live site API, submission, or task execution is enabled by default",()=>{
 for(const item of listIntegrations()){
  assert.equal(item.evoNativeConnected,false);
  assert.equal(item.capabilities.readViaApprovedApi,false);
  assert.equal(item.capabilities.submitApplications,false);
  assert.equal(item.capabilities.executeClientWork,false);
 }
});
test("Mindrift execution is denied unless permission is explicit for that task",()=>{
 assert.equal(canPerformIntegrationAction("mindrift","executeClientWork"),false);
 assert.equal(canPerformIntegrationAction("mindrift","executeClientWork",true),true);
 assert.equal(canPerformIntegrationAction("upwork","executeClientWork",true),false);
});
test("YPAI partner API is not confused with contributor API",()=>{
 assert.equal(INTEGRATIONS.ypai.technologyPartnerApiAdvertised,true);
 assert.equal(INTEGRATIONS.ypai.publicContributorApiVerified,false);
});
test("Contra remote MCP support is distinguished from an E.V.O. connection",()=>{
 assert.equal(INTEGRATIONS.contra.remoteMcpOfficiallyAdvertised,true);
 assert.equal(INTEGRATIONS.contra.evoOAuthBridgeImplemented,true);
 assert.equal(INTEGRATIONS.contra.evoOAuthConfigured,false);
 assert.equal(INTEGRATIONS.contra.chatgptConnectorConnected,true);
 assert.equal(INTEGRATIONS.contra.evoNativeConnected,false);
 assert.equal(INTEGRATIONS.contra.oauthRequired,true);
});
test("Fiverr public API still requires provider approval",()=>{
 assert.equal(INTEGRATIONS.fiverr.officialApiAvailable,true);
 assert.equal(INTEGRATIONS.fiverr.apiApprovalRequired,true);
 assert.equal(INTEGRATIONS.fiverr.evoNativeConnected,false);
});
test("Upwork API is blocked by current eligibility gate",()=>{
 assert.equal(INTEGRATIONS.upwork.apiEligibilityCurrentlyMet,false);
 assert.equal(INTEGRATIONS.upwork.apiApprovalRequired,true);
});
test("Mindrift contributor API is not inferred from the separate model-generation API",()=>{
 assert.equal(INTEGRATIONS.mindrift.contributorApiVerified,false);
});
