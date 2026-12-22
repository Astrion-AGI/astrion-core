import test from "node:test";
import assert from "node:assert/strict";
import {INTEGRATIONS,listIntegrations,getIntegration,canPerformIntegrationAction} from "./registry.mjs";

test("registry exposes the three intended platforms",()=>{
 assert.deepEqual(listIntegrations().map(x=>x.id).sort(),["mindrift","upwork","ypai"]);
});
test("unknown integrations and actions fail closed",()=>{
 assert.equal(getIntegration("unknown"),null);
 assert.equal(canPerformIntegrationAction("unknown","trackEarnings"),false);
 assert.equal(canPerformIntegrationAction("upwork","deleteAccount"),false);
});
test("all platforms support local tracking only",()=>{
 for(const id of ["upwork","ypai","mindrift"]){
  for(const action of ["trackOpportunities","trackApplications","trackAssignments","trackEarnings"])
   assert.equal(canPerformIntegrationAction(id,action),true);
 }
});
test("no unapproved API, submission, or task execution is enabled",()=>{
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
