import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  createVerifiedReleaseLookup,
  VERIFIED_RELEASE_LOOKUP_LIMIT,
  verifiedReleaseQueryBody,
  validateVerifiedReleaseTasks,
  extractVerifiedReleaseDocuments,
  type VerifiedReleaseTask,
} from '../packages/commands/src/editorial-release-lookup.js';

const now=Date.parse('2026-12-22T12:00:00Z');
const sha='a'.repeat(40);
const valid=(checkedAt:string, target='https://bungu.antonbase.com/blog/pen-care/')=>({
  status:'completed',
  siteId:'wiki-bungu',
  targetUrls:[target],
  deploymentVerification:{status:'verified',checkedAt,productionUrl:'https://bungu.antonbase.com/',deployedCommitSha:sha},
});
const unrelated=Array.from({length:130},(_,i)=>({
  status:i%2?'completed':'in_progress',siteId:'other-site',
  targetUrls:['https://other.antonbase.com/blog/'+i+'/'],
  deploymentVerification:{status:'pending',checkedAt:null,productionUrl:null,deployedCommitSha:null},
}));
// The production reader uses exactly these two server-side equality filters,
// not the unrelated latest-100 human feed. Simulate Firestore filter+limit.
const query=verifiedReleaseQueryBody();
const filters=query.structuredQuery.where.compositeFilter.filters;
assert.equal(query.structuredQuery.limit,VERIFIED_RELEASE_LOOKUP_LIMIT);
assert.deepEqual(filters.map(f=>[f.fieldFilter.field.fieldPath,f.fieldFilter.op,f.fieldFilter.value.stringValue]),[
  ['status','EQUAL','completed'],
  ['deploymentVerification.status','EQUAL','verified'],
]);
let readCount=0;
const source=[...unrelated,valid('2026-12-20T12:00:00Z'),valid('2026-11-01T12:00:00Z','https://bungu.antonbase.com/blog/old/')];
const read=async(q:typeof query)=>{
  readCount++;
  const matches=source.filter((row:any)=>row.status==='completed'&&row.deploymentVerification.status==='verified');
  return matches.slice(0,q.structuredQuery.limit) as any;
};
const lookup=createVerifiedReleaseLookup(read);
const recent=await lookup(now);
assert.equal(readCount,1);
assert.equal(recent.documentCount,2);
assert.deepEqual(recent.items.map(x=>x.siteId),['wiki-bungu','wiki-bungu']);
const scoreAt=Date.parse('2026-12-19T12:00:00Z');
const releaseAt=Date.parse(recent.items[0].deploymentVerification!.checkedAt as string);
assert.ok(releaseAt>scoreAt,'release newer than the score must remain detectable');
const olderAt=Date.parse(recent.items[1].deploymentVerification!.checkedAt as string);
assert.ok(olderAt<scoreAt,'older release must not be mistaken for a later release');

const emptySentinel=extractVerifiedReleaseDocuments([{readTime:'2026-12-22T12:00:00Z'}]);
assert.deepEqual(emptySentinel,[],'Firestore readTime-only empty result is complete');
assert.throws(()=>extractVerifiedReleaseDocuments([]),/verified_release_lookup_invalid_result/,'undocumented empty transport payload must fail closed');
assert.deepEqual(extractVerifiedReleaseDocuments([{readTime:'2026-12-22T12:00:00Z',done:true}]),[]);
assert.throws(()=>extractVerifiedReleaseDocuments([{readTime:'2026-12-22T12:00:00Z',skippedResults:1}]),/verified_release_lookup_invalid_result/);
assert.throws(()=>extractVerifiedReleaseDocuments([{readTime:'2026-12-22T12:00:00Z',unexpected:true}]),/verified_release_lookup_invalid_result/);
assert.throws(()=>extractVerifiedReleaseDocuments([{readTime:'bad'}]),/verified_release_lookup_invalid_result/);
assert.deepEqual(extractVerifiedReleaseDocuments([{readTime:'2026-12-22T12:00:00Z',document:{name:'projects/p/databases/d/documents/seoTasks/t'}}]),[{name:'projects/p/databases/d/documents/seoTasks/t'}]);
const noVerified=createVerifiedReleaseLookup(async()=>[]);
assert.deepEqual(await noVerified(now),{items:[],documentCount:0});
const malformed=valid('not-a-date') as VerifiedReleaseTask;
assert.throws(()=>validateVerifiedReleaseTasks([malformed],now),/verified_release_lookup_invalid_receipt/);
assert.throws(()=>validateVerifiedReleaseTasks([valid('2026-12-23T00:00:00Z')],now),/verified_release_lookup_invalid_receipt/);
assert.throws(()=>validateVerifiedReleaseTasks([{...valid('2026-12-20T12:00:00Z'),deploymentVerification:{...valid('2026-12-20T12:00:00Z').deploymentVerification,deployedCommitSha:'bad'}}],now),/verified_release_lookup_invalid_receipt/);
assert.throws(()=>validateVerifiedReleaseTasks(Array.from({length:VERIFIED_RELEASE_LOOKUP_LIMIT},()=>valid('2026-12-20T12:00:00Z')),now),/verified_release_lookup_cap/);
const fails=createVerifiedReleaseLookup(async()=>{throw new Error('firestore_unavailable');});
await assert.rejects(()=>fails(now),/firestore_unavailable/);
console.log('editorial verified-release lookup smoke: ok');

import { field,FirestoreError,routeFirestoreRequest,firestoreDocumentNameFor } from '../packages/db/src/firestore.js';
import { canonicalKey } from '../packages/commands/src/editorial-public-triage.js';
import { siteEditorialWorklist } from '../packages/commands/src/editorial-site-worklist.js';
import { readEditorialRepairRouting } from '../packages/commands/src/editorial-repair-queue.js';

// The existing scoped lookup can accept a known canonical key while the
// stricter ownership snapshot rejects its original URL spelling. Reveal one
// already-proved physical Task ID only for this local diagnostic, not a new
// owner/claim/release proof, and preserve the single-read scope contract.
{
 const site='wiki-job-world',repo='nomuonji/job-world',origin='https://job.antonbase.com/';
 const url=origin+'jobs/rope-access-technician',badUrl='https://JOB.antonbase.com/jobs/rope-access-technician',key=canonicalKey(url);
 const capture='2026-12-22T11:00:00Z',seenAt='2026-12-22T10:00:00Z',time='2026-12-22T12:00:00Z',clock=Date.parse(time),sha='a'.repeat(64);
 const raw:any={status:'sampled',inventoryCount:1,capturedAt:capture,queue:[{url,observedAt:seenAt,excerptSha:sha,valueRisk:.2,claimRisk:.1}],
   visits:[{key,at:seenAt,scoredAt:seenAt,fullSha:sha,excerptSha:sha,valueRisk:.2,claimRisk:.1,scoreRubricVersion:'reader-value-v3',routingObservation:{inventorySeenAt:capture}}],
   queueRouting:{policyVersion:'clef-repair-v2',rubricVersion:'reader-value-v3',capturedAt:capture,inventoryComplete:true,heldLookupComplete:false,releaseLookupComplete:false,unscoredInInventory:0,heldInScope:0,heldScoreKeys:[],manualHoldKeys:[]}};
 const parent='projects/fixture/databases/(default)/documents/seoTasks/',id='unit-ordinary-target-1';
 const delivery={state:'none',validationSummary:'',lastError:'',updatedAt:null,handedOffAt:null,baseSha:null,headSha:null,branch:null,prUrl:null,prNumber:null};
 const verification={status:'pending',checkedAt:null,productionUrl:url,deployedCommitSha:null,detail:'pending'};
 const task={siteId:site,repo,status:'ready',targetUrls:[badUrl],resultCommitSha:null,history:[{event:'ready',at:seenAt,actor:'fixture',detail:'ready'}],
   gitOperationCheckpoint:null,deploymentVerification:verification,executionClaim:null,deliveryHandoff:delivery,completedAt:null,acceptanceChecks:[],articleIds:[]};
 const doc=(t:any=task,name=parent+id)=>({document:{name,fields:Object.fromEntries(Object.entries(t).map(([k,v])=>[k,field(v)]))},readTime:time});
 const physicalParent=(names:readonly string[])=>names.length>0&&names.every(n=>n.startsWith(parent)&&/^[^/]+$/.test(n.slice(parent.length)));
 const before=JSON.stringify(raw);
 let calls=0,aliasCalls=0;
 const check=async(rows:any[],proven=true)=>{
   const n=calls;
   const answer:any=await siteEditorialWorklist(site,origin,raw,async q=>{
     calls++;assert.equal(q.structuredQuery.limit,200);
     assert.deepEqual(q.structuredQuery.select.fields.map((f:any)=>f.fieldPath),
       ['siteId','repo','status','targetUrls','resultCommitSha','history','gitOperationCheckpoint','deploymentVerification','executionClaim','deliveryHandoff','completedAt','acceptanceChecks','articleIds']);
     return rows;
   },clock,repo,async()=>{aliasCalls++;return null;},names=>proven&&physicalParent(names));
   assert.equal(calls,n+1,'no additional Firestore read for row diagnostic');
   assert.equal(JSON.stringify(raw),before);
   return answer;
 };
 const bad=await check([doc()]);
 assert.equal(bad.status,'site_tasks_verified');
 assert.equal(bad.taskOwnershipSnapshot,undefined);
 assert.deepEqual(bad.taskOwnershipDiagnostic,{reason:'row_invalid',validatedDocCount:1,rowDiagnostic:'ordinary_target_scope',rowTaskId:id,targetScopeCause:'lexical_host_case'});
 assert.equal(bad.scopedRepairQueue.counts.held,1);assert.deepEqual(bad.activeReviewQueue,[]);
 const valid=await check([doc({...task,targetUrls:[url]})]);
 assert.equal(valid.taskOwnershipDiagnostic,undefined);
 assert.equal(valid.taskOwnershipSnapshot.rows[0].taskId,id);
 assert.equal(valid.taskOwnershipSnapshot.rows[0].protectedScope,true);
 assert.deepEqual(valid.scopedRepairQueue,bad.scopedRepairQueue);assert.deepEqual(valid.activeReviewQueue,bad.activeReviewQueue);
 for(const r of [
   await check([doc()],false),
   await check([doc(task,'projects/foreign/databases/(default)/documents/seoTasks/'+id)]),
   await check([doc(task,parent+'malformed#id')]),
   await check([doc(task,parent+'x'.repeat(101))]),
   await check([doc({...task,id:'stored-alias'})]),
   await check([doc({...task,id})]),
   await check([doc({...task,internalNote:'private raw projected field'})]),
   await check([doc({...task,targetUrls:[badUrl,url]})]),
   await check([{...doc(),done:false}]),
   await check([doc(),doc()]),
   await check([doc({...task,siteId:'foreign-site'})])
 ])assert.equal(r.taskOwnershipDiagnostic?.rowTaskId,undefined);
 // Every returned projection field must be present and valid. Incomplete
 // legacy rows retain the same diagnostic reason but never carry an ID.
 for(const k of ['completedAt','acceptanceChecks','executionClaim','deliveryHandoff','resultCommitSha']){
   const incomplete:any={...task};delete incomplete[k];
   assert.equal((await check([doc(incomplete)])).taskOwnershipDiagnostic?.rowTaskId,undefined);
 }
 // Fully present raw fields can still be malformed decoded shapes. Do not
 // surface the optional Task ID unless the ordinary typed evidence is clean.
 for(const t of [
   {...task,executionClaim:'malformed'},
   {...task,executionClaim:{runId:'missing-owner'}},
   {...task,deliveryHandoff:'malformed'},
   {...task,deliveryHandoff:{state:'none'}},
   {...task,acceptanceChecks:'malformed'},
   {...task,acceptanceChecks:[{url:badUrl,containsText:'valid words',internalLinks:'malformed'}]},
   {...task,gitOperationCheckpoint:{phase:'handed_off'}},
   {...task,completedAt:'not-a-date'},
   {...task,resultCommitSha:'bad-sha'},
   {...task,history:[{event:'ready'}]},
   {...task,deploymentVerification:{...verification,detail:3}}
 ])assert.equal((await check([doc(t)])).taskOwnershipDiagnostic?.rowTaskId,undefined);
 // A well-formed active Task may have real lease/checkpoint/handoff values.
 const branch='seo/'+id,base='1'.repeat(40),head='2'.repeat(40);
 const started={...task,status:'in_progress',
   executionClaim:{runId:'run-fixture',actor:'fixture',claimedAt:seenAt,heartbeatAt:capture,expiresAt:'2026-12-22T13:00:00Z'},
   gitOperationCheckpoint:{phase:'handoff_intent',runId:'run-fixture',transport:'prepared',branch,baseSha:base,headSha:head,paths:['src/article.md'],detail:'ready',updatedAt:capture},
   deliveryHandoff:{...delivery,state:'pr_open',baseSha:base,headSha:head,branch,prNumber:5,prUrl:'https://github.com/'+repo+'/pull/5',updatedAt:capture},
   acceptanceChecks:[{url:badUrl,containsText:'valid phrase',internalLinks:['https://example.com/']}]};
 const startedReply=await check([doc(started)]);
 assert.equal(startedReply.taskOwnershipDiagnostic?.rowTaskId,id);
 assert.equal(startedReply.taskOwnershipSnapshot,undefined);assert.equal(startedReply.scopedRepairQueue.counts.held,1);
 // Only lexical host casing is allowed, not parser repair or an alias.
 for(const u of [
   ' '+badUrl,badUrl+' ',badUrl+'\n','\t'+badUrl,'https://JOB.antonbase.com/jobs\\rope-access-technician',
   'https://JOB.antonbase.com/jobs/./rope-access-technician','https://JOB.antonbase.com/x/../jobs/rope-access-technician',
   'https://JOB.antonbase.com/jobs/%72ope-access-technician','https://JOB.antonbase.com/jobs/%2Frope-access-technician',
   'https://JOB.antonbase.com:443/jobs/rope-access-technician','https://JOB.antonbase.com:8443/jobs/rope-access-technician',
   'https://name:secret@JOB.antonbase.com/jobs/rope-access-technician',badUrl+'?',badUrl+'#',badUrl+'?a=1',badUrl+'#fragment',
   'https://JOB.antonbase.com/jobs//rope-access-technician','HTTPS://JOB.antonbase.com/jobs/rope-access-technician'
 ])assert.equal((await check([doc({...task,targetUrls:[u]})])).taskOwnershipDiagnostic?.rowTaskId,undefined);
 // A valid foreign neutral cancellation can reach the same typed reason
 // (at most one such row admitted in a snapshot). Do not surface its ID.
 const foreign='https://wrong.example.invalid/articles/one/';
 const wrong={...task,status:'cancelled',targetUrls:[foreign],deploymentVerification:{...verification,productionUrl:foreign},
   history:['ready','worker_claimed','cancelled_wrong_target'].map(event=>({event,at:seenAt,actor:'fixture',detail:'proved wrong target'}))};
 const foreignScope=await check([doc(wrong,parent+'foreign-neutral-one'),doc(wrong,parent+'foreign-neutral-two')]);
 assert.equal(foreignScope.status,'site_tasks_verified');assert.equal(foreignScope.taskOwnershipSnapshot,undefined);
 assert.deepEqual(foreignScope.taskOwnershipDiagnostic,{reason:'row_invalid',validatedDocCount:2,rowDiagnostic:'ordinary_target_scope',targetScopeCause:'repeated_neutral_cancel',rowIdOmission:'local_scope'});
 // Fixed reason partition, never a raw URL/other origin or proof. The
 // fingerprint is not a Task lookup key: only compare against known IDs.
 const expectedFingerprint=createHash('sha256').update('my46-ownership-row-task-v1\0').update(JSON.stringify([site,repo,id])).digest('hex');
 for(const [u,reason] of [
   [' '+badUrl,'lexical_parser_normalized'],
   ['https://JOB.antonbase.com/x/../jobs/rope-access-technician','lexical_parser_normalized'],
   ['https://JOB.antonbase.com/jobs\\rope-access-technician','lexical_parser_normalized'],
   [badUrl+'?','raw_query_fragment'],[badUrl+'#','raw_query_fragment'],
   ['https://JOB.antonbase.com/jobs/%2Frope-access-technician','encoded_path'],
   ['https://JOB.antonbase.com/jobs//rope-access-technician','duplicate_separator']
 ]){
   const observed=await check([doc({...task,targetUrls:[u]})]);
   assert.equal(observed.status,'site_tasks_verified');assert.equal(observed.taskOwnershipSnapshot,undefined);
   assert.deepEqual(observed.taskOwnershipDiagnostic,{reason:'row_invalid',validatedDocCount:1,rowDiagnostic:'ordinary_target_scope',
      targetScopeCause:reason,rowIdOmission:'local_scope',rowTaskFingerprint:expectedFingerprint});
   const diagnostic=JSON.stringify(observed.taskOwnershipDiagnostic);
   for(const secret of [u,site,repo,id,'JOB.antonbase.com','rope-access-technician'])assert.ok(!diagnostic.includes(secret));
 }
 // A different physical Task ID uses a different site/repo-domain digest.
 const second=await check([doc({...task,targetUrls:[' '+badUrl]},parent+'unit-other-physical-id')]);
 assert.equal(second.taskOwnershipDiagnostic.rowTaskFingerprint,createHash('sha256').update('my46-ownership-row-task-v1\0')
   .update(JSON.stringify([site,repo,'unit-other-physical-id'])).digest('hex'));
 assert.notEqual(second.taskOwnershipDiagnostic.rowTaskFingerprint,expectedFingerprint);
 const missing:any={...task};delete missing.completedAt;
 const projection=await check([doc(missing)]);
 assert.equal(projection.taskOwnershipDiagnostic.targetScopeCause,'lexical_host_case');
 assert.equal(projection.taskOwnershipDiagnostic.rowIdOmission,'projection');
 assert.equal(projection.taskOwnershipDiagnostic.rowTaskFingerprint,undefined);
 const malformedTyped=await check([doc({...task,executionClaim:'malformed'})]);
 assert.equal(malformedTyped.taskOwnershipDiagnostic.targetScopeCause,'lexical_host_case');
 assert.equal(malformedTyped.taskOwnershipDiagnostic.rowIdOmission,'typed_shape');
 assert.equal(malformedTyped.taskOwnershipDiagnostic.rowTaskFingerprint,undefined);
 const incompleteLocal=await check([doc({...missing,targetUrls:[' '+badUrl]})]);
 assert.equal(incompleteLocal.taskOwnershipDiagnostic.targetScopeCause,'lexical_parser_normalized');
 assert.equal(incompleteLocal.taskOwnershipDiagnostic.rowIdOmission,'local_scope');
 assert.equal(incompleteLocal.taskOwnershipDiagnostic.rowTaskFingerprint,undefined);
 const typedBadLocal=await check([doc({...task,targetUrls:[' '+badUrl],executionClaim:'malformed'})]);
 assert.equal(typedBadLocal.taskOwnershipDiagnostic.rowTaskFingerprint,undefined);
 const duplicateCanonical=await check([doc({...task,targetUrls:[badUrl,url]})]);
 assert.equal(duplicateCanonical.taskOwnershipDiagnostic.rowTaskId,undefined);
 assert.equal(duplicateCanonical.taskOwnershipDiagnostic.rowTaskFingerprint,undefined);
 const tooLong=await check([doc({...task,targetUrls:[origin+'jobs/'+'a'.repeat(2050)]})]);
 assert.equal(tooLong.taskOwnershipDiagnostic?.targetScopeCause,'parse_or_length');
 assert.equal(tooLong.taskOwnershipDiagnostic?.rowTaskFingerprint,undefined);
 const normalizedLong=await check([doc({...task,targetUrls:[' '+origin+'jobs/'+'a'.repeat(2050)]})]);
 assert.equal(normalizedLong.taskOwnershipDiagnostic?.targetScopeCause,'parse_or_length');
 assert.equal(normalizedLong.taskOwnershipDiagnostic?.rowTaskFingerprint,undefined);
 const refusedHistory=[...task.history,{event:'worker_operation_refused',at:capture,actor:'fixture',detail:'authorization denied'}];
 const unknownHistory=[...task.history,{event:'unknown_prior_operation',at:capture,actor:'fixture',detail:'unreviewed legacy event'}];
 for(const protectedTask of [
   {...task,targetUrls:[' '+badUrl],history:refusedHistory},
   {...task,targetUrls:[' '+badUrl],history:unknownHistory},
   {...started,targetUrls:[' '+badUrl],acceptanceChecks:[],gitOperationCheckpoint:{...started.gitOperationCheckpoint,phase:'review_required'}},
   {...started,targetUrls:[' '+badUrl],acceptanceChecks:[],gitOperationCheckpoint:{...started.gitOperationCheckpoint,phase:'refused'}}
 ]){
   const protectedReply=await check([doc(protectedTask)]);
   assert.equal(protectedReply.taskOwnershipDiagnostic?.rowTaskFingerprint,undefined);
   assert.equal(protectedReply.taskOwnershipDiagnostic?.rowTaskId,undefined);
 }
 // The old #510 raw ID route is not loosened OR tightened here.
 const oldRefusedId=await check([doc({...started,gitOperationCheckpoint:{...started.gitOperationCheckpoint,phase:'review_required'}})]);
 assert.equal(oldRefusedId.taskOwnershipDiagnostic?.rowTaskId,id);
 assert.equal(oldRefusedId.taskOwnershipDiagnostic?.rowTaskFingerprint,undefined);


 // The owner-repository identity may be real while the stored target is a
 // foreign, already-recognized neutral cancellation. No external data/hash.
 const boundForeign=await check([doc({...wrong,articleIds:['old-article-id']})]);
 assert.deepEqual(boundForeign.taskOwnershipDiagnostic,{reason:'row_invalid',validatedDocCount:1,rowDiagnostic:'ordinary_target_scope',
   targetScopeCause:'neutral_cancel_with_articles',rowIdOmission:'local_scope'});
 const legacyOrigin='https://job-world.pages.dev',legacyUrl=legacyOrigin+'/jobs/rope-access-technician';
 const legacy={...task,status:'completed',targetUrls:[legacyUrl],resultCommitSha:base,completedAt:seenAt,
   deploymentVerification:{status:'verified',checkedAt:capture,productionUrl:origin,deployedCommitSha:head,detail:'old accepted Pages evidence',
     legacyPagesAliasBinding:{version:1,mode:'identity_only',siteId:site,repository:repo,resultCommitSha:base,deployedCommitSha:head,
       observedDeploymentSha:'3'.repeat(40),productionUrl:origin,checkedAt:capture,observedAt:'2026-12-22T11:30:00Z',aliasOrigin:legacyOrigin,
       targets:[{sourceUrl:legacyUrl,targetUrl:url}]}}};
 // The existing actual binding contract was previously blocked by the
 // optional ownership snapshot despite a successful scoped lookup. Admit
 // only its exact canonical protected projection, not a release or claim.
 const aliasScope=await check([doc(legacy)]);
 assert.equal(aliasScope.status,'site_tasks_verified');
 assert.equal(aliasScope.taskOwnershipDiagnostic,undefined);
 const protectedRow={taskId:id,status:'completed',targetUrls:[url],articleIds:[],targetScope:'verified_bound_legacy_alias_hold',
   legacySourceTargets:[legacyUrl],recordedRefusal:false,priorDenialOrReview:false,priorOperationUnresolved:true,
   checkpoint:{state:'none'},claimState:'none',handoffState:'none',heldTargets:true,protectedScope:true,requiresPathProof:true,requiresIdentityProof:true};
 assert.deepEqual(aliasScope.taskOwnershipSnapshot.rows,[protectedRow]);
 assert.equal(aliasScope.scopedRepairQueue.counts.held,1);
 const ordinary={...task,targetUrls:[origin+'jobs/independent']};
 const both=await check([doc(legacy),doc(ordinary,parent+'independent')]);
 const priorRoute=await check([doc(legacy),doc(ordinary,parent+'independent')],false);
 assert.equal(both.taskOwnershipSnapshot.taskCount,2);
 assert.deepEqual(both.taskOwnershipSnapshot.rows[0],protectedRow);
 assert.equal(both.taskOwnershipSnapshot.rows[1].targetScope,'same_origin');
 assert.deepEqual(both.scopedRepairQueue,priorRoute.scopedRepairQueue);
 assert.deepEqual(both.activeReviewQueue,priorRoute.activeReviewQueue);
 assert.equal(both.claimLeaseDiagnostic,undefined);
 assert.equal(both.sameTaskReclaimHints,undefined);
 const withBinding=(patch:any,targets=[legacyUrl])=>({...legacy,targetUrls:targets,
   deploymentVerification:{...legacy.deploymentVerification,legacyPagesAliasBinding:{...legacy.deploymentVerification.legacyPagesAliasBinding,...patch}}});
 const released=withBinding({mode:'release_verified',observedDeploymentSha:head});
 const releasedScope=await check([doc(released)]);
 assert.deepEqual(releasedScope.taskOwnershipSnapshot.rows,[protectedRow]);
 const releasedPrior=await check([doc(released)],false);
 assert.deepEqual(releasedScope.scopedRepairQueue,releasedPrior.scopedRepairQueue);
 assert.deepEqual(releasedScope.activeReviewQueue,releasedPrior.activeReviewQueue);
 const legacyOther=legacyOrigin+'/jobs/another',otherUrl=origin+'jobs/another';
 const pair=withBinding({targets:[{sourceUrl:legacyUrl,targetUrl:url},{sourceUrl:legacyOther,targetUrl:otherUrl}]},[legacyUrl,legacyOther]);
 const pairScope=await check([doc({...pair,articleIds:['article-1','article-2']})]);
 assert.deepEqual(pairScope.taskOwnershipSnapshot.rows[0],{...protectedRow,targetUrls:[url,otherUrl],
   legacySourceTargets:[legacyUrl,legacyOther],articleIds:['article-1','article-2']});
 const cpLegacy={...legacy,gitOperationCheckpoint:{...started.gitOperationCheckpoint,phase:'handed_off'},deliveryHandoff:{...started.deliveryHandoff,state:'merged',handedOffAt:capture}};
 const cpScope=await check([doc(cpLegacy)]);
 assert.deepEqual(cpScope.taskOwnershipSnapshot.rows[0],{...protectedRow,checkpoint:{state:'recorded',phase:'handed_off',paths:['src/article.md']},handoffState:'merged'});
 // No foreign/ambiguous/incomplete or refusal shape is newly admitted.
 const aliasMissing:any={...legacy};delete aliasMissing.executionClaim;
 const slash=withBinding({targets:[{sourceUrl:legacyUrl,targetUrl:url},{sourceUrl:legacyUrl+'/',targetUrl:url+'/'}]},[legacyUrl,legacyUrl+'/']);
 const encoded=withBinding({targets:[{sourceUrl:legacyOrigin+'/jobs/%72ope-access-technician',targetUrl:origin+'jobs/%72ope-access-technician'}]},[legacyOrigin+'/jobs/%72ope-access-technician']);
 for(const invalidAlias of [
   aliasMissing,{...legacy,id},{...legacy,internalNote:'unexpected'},{...legacy,executionClaim:'malformed'},
   {...legacy,history:refusedHistory},{...legacy,history:unknownHistory},
   {...legacy,gitOperationCheckpoint:{...started.gitOperationCheckpoint,phase:'review_required'}},
   {...legacy,gitOperationCheckpoint:{...started.gitOperationCheckpoint,phase:'refused'}},
   {...legacy,acceptanceChecks:[{url:legacyUrl,containsText:'old acceptance',internalLinks:[]}]},
   {...legacy,deliveryHandoff:{state:'merged'}},
   withBinding({mode:'identity_only',observedDeploymentSha:head}),
   withBinding({repository:'other/repo'}),
   withBinding({aliasOrigin:'https://foreign.example.invalid'}),
   withBinding({targets:[{sourceUrl:legacyUrl,targetUrl:otherUrl}]}),
   withBinding({targets:[{sourceUrl:legacyUrl,targetUrl:url},{sourceUrl:legacyUrl,targetUrl:url}]}),
   withBinding({},[legacyUrl,otherUrl]),slash,encoded,
   {...legacy,targetUrls:['https://foreign.example.invalid/jobs/rope-access-technician']}
 ])assert.equal((await check([doc(invalidAlias)])).taskOwnershipSnapshot,undefined);
 assert.equal((await check([doc(legacy)],false)).taskOwnershipSnapshot,undefined);
 assert.equal((await check([doc(legacy,'projects/foreign/databases/(default)/documents/seoTasks/'+id)])).taskOwnershipSnapshot,undefined);
 // Old abbreviated branch + completed historical delivery, with an existing
 // identity-only binding: protect exactly the canonical target.
 const historicalId='1234abcd-1111-2222-3333-444444444444';
 const historicalBranch='seo/1234abcd-old-roles',historicalPr=19;
 const historicalHistory=[
   ['ready','ready'],['worker_claimed','prior claim'],
   ['delivery_push_pending','Write-ahead before push. branch='+historicalBranch+' headSha='+head+' baseSha='+base+'.'],
   ['delivery_handoff_ready','Remote '+historicalBranch+' HEAD '+head+' matches push_pending. No PR created.'],
   ['delivery_pr_opened','PR #'+historicalPr+' opened for '+historicalBranch+' -> main; waiting for CI.'],
   ['delivery_merged','PR #'+historicalPr+' merged; default-branch resultCommitSha='+base+'. Task completed automatically by central delivery controller.'],
   ['deployment_verification_failed','Exact Cloudflare deployment for result commit '+base.slice(0,8)+' was skipped by [CF-Pages-Skip].'],
   ['later_production_descendant_verified','Verified GitHub ancestry and Cloudflare production descendant; target HTTP/body/canonical still pending.']
 ].map(([event,detail])=>({event,detail,at:seenAt,actor:'fixture'}));
 const historical={...legacy,history:historicalHistory,
   deliveryHandoff:{...delivery,state:'merged',branch:historicalBranch,headSha:head,baseSha:base,
     prNumber:historicalPr,prUrl:'https://github.com/'+repo+'/pull/'+historicalPr,updatedAt:capture,handedOffAt:seenAt}};
 const historicalDoc=(row:any=historical)=>doc(row,parent+historicalId);
 const historicalResult=await check([historicalDoc()]);
 assert.equal(historicalResult.taskOwnershipDiagnostic,undefined);
 assert.deepEqual(historicalResult.taskOwnershipSnapshot.rows,[{...protectedRow,taskId:historicalId,handoffState:'merged'}]);
 assert.equal(historicalResult.scopedRepairQueue.counts.held,1);
 assert.deepEqual(historicalResult.activeReviewQueue,[]);
 assert.equal(historicalResult.sameTaskReclaimHints,undefined);
 const historicalBoth=await check([historicalDoc(),doc(ordinary,parent+'independent')]);
 assert.equal(historicalBoth.taskOwnershipSnapshot.taskCount,2);
 assert.equal(historicalBoth.taskOwnershipSnapshot.rows[1].targetScope,'same_origin');
 assert.deepEqual(historicalBoth.scopedRepairQueue,both.scopedRepairQueue);
 const historicalHandoff=(patch:any)=>({...historical,deliveryHandoff:{...historical.deliveryHandoff,...patch}});
 const historicalBinding=(patch:any)=>({...historical,deploymentVerification:{...historical.deploymentVerification,
   legacyPagesAliasBinding:{...historical.deploymentVerification.legacyPagesAliasBinding,...patch}}});
 for(const invalid of [
   historicalHandoff({branch:'seo/8765abcd-old-roles'}), historicalHandoff({branch:'seo/1234abcd-unproved'}),
   historicalHandoff({prNumber:20,prUrl:'https://github.com/'+repo+'/pull/20'}),historicalHandoff({headSha:'4'.repeat(40)}),
   {...historical,history:historicalHistory.filter(x=>x.event!=='delivery_handoff_ready')},
   {...historical,history:[...historicalHistory,historicalHistory[3]]},
   {...historical,history:[...historicalHistory.slice(0,6),historicalHistory[7],historicalHistory[6]]},
   {...historical,history:[...historicalHistory,{event:'unknown_prior_operation',at:capture,actor:'fixture',detail:'unknown'}]},
   {...historical,history:[...historicalHistory,{event:'worker_operation_refused',at:capture,actor:'fixture',detail:'denied'}]},
   {...historical,status:'in_progress'}, {...historical,executionClaim:started.executionClaim},
   {...historical,gitOperationCheckpoint:{...started.gitOperationCheckpoint,phase:'review_required'}},
   {...historical,gitOperationCheckpoint:{...started.gitOperationCheckpoint,phase:'refused'}},
   {...historical,deploymentVerification:{...historical.deploymentVerification,legacyPagesAliasBinding:null}},
   historicalBinding({mode:'release_verified',observedDeploymentSha:head}),
   historicalBinding({resultCommitSha:'4'.repeat(40)}),historicalBinding({aliasOrigin:'https://foreign.example.invalid'}),
   {...historical,targetUrls:[legacyUrl,otherUrl]},
   {...historical,...pair,history:historical.history,deliveryHandoff:historical.deliveryHandoff},
   {...historical,history:historicalHistory.map(x=>x.event==='deployment_verification_failed'?{...x,detail:'Unclear failure'}:x)}
 ])assert.equal((await check([historicalDoc(invalid)])).taskOwnershipSnapshot,undefined);
 console.log('Legacy completed abbreviated branch: identity-only held target, ordered Git evidence, unknown/active/refused/released/mixed fail closed.');
 console.log('Persisted strict Pages binding: canonical protected identity only; both release modes, multi-target/path proof, unchanged scoped routing, negative cases.');

 for(const r of [
   await check([doc()],false),
   await check([doc(task,'projects/foreign/databases/(default)/documents/seoTasks/'+id)]),
   await check([doc(task,parent+'malformed#id')]),
   await check([doc({...task,id:'untrusted-stored-id'})]),
   await check([doc({...task,internalNote:'secret-not-in-projection'})]),
   await check([doc({...task,siteId:'foreign-site'})]),
   await check([doc(),doc()]),
   await check([{...doc(),done:false}]),
   await check([doc({...task,targetUrls:['https://name:secret@JOB.antonbase.com/jobs/rope-access-technician']})])
 ]){
   assert.equal(r.taskOwnershipDiagnostic?.targetScopeCause,undefined);
   assert.equal(r.taskOwnershipDiagnostic?.rowIdOmission,undefined);
   assert.equal(r.taskOwnershipDiagnostic?.rowTaskFingerprint,undefined);
 }
 assert.equal(foreignScope.taskOwnershipDiagnostic.rowTaskFingerprint,undefined);
 assert.ok(!JSON.stringify(foreignScope.taskOwnershipDiagnostic).includes(foreign));
 assert.equal(aliasCalls,0);
 console.log('ordinary target scope diagnostic: one verified physical local Task ID only, no read/hold/queue/owner change');
}

{
 const origin='https://test.antonbase.com',site='test',url=origin+'/articles/one/',key=canonicalKey(url);
 const seenAt='2026-12-22T10:00:00Z',capture='2026-12-22T11:00:00Z',time='2026-12-22T12:00:00Z',now=Date.parse(time),sha='1'.repeat(64);
 const row={url,observedAt:seenAt,excerptSha:sha,valueRisk:.18,claimRisk:.32};
 const raw:any={status:'sampled',inventoryCount:1,capturedAt:capture,queue:[row],visits:[{key,at:seenAt,scoredAt:seenAt,fullSha:sha,excerptSha:sha,valueRisk:.18,claimRisk:.32,scoreRubricVersion:'reader-value-v3',routingObservation:{inventorySeenAt:capture}}],queueRouting:{policyVersion:'clef-repair-v1',rubricVersion:'reader-value-v3',capturedAt:capture,inventoryComplete:true,heldLookupComplete:false,releaseLookupComplete:false,unscoredInInventory:0,heldInScope:0,heldScoreKeys:[],manualHoldKeys:[]}};
 const task={siteId:site,status:'superseded',targetUrls:[url],history:[{event:'ready'}],gitOperationCheckpoint:null,deploymentVerification:{status:'pending'}};
 const doc=(o:any=task,n=1)=>({document:{name:'projects/p/databases/d/documents/seoTasks/'+n,fields:Object.fromEntries(Object.entries(o).map(([k,v])=>[k,field(v)]))},readTime:time});
 let calls=0;
 const lookup=(response:any,triage=raw)=>siteEditorialWorklist(site,origin,triage,async q=>{
   calls++;assert.equal(q.structuredQuery.where.fieldFilter.value.stringValue,site);assert.equal(q.structuredQuery.limit,200);return response;
 },now);
 assert.equal(readEditorialRepairRouting(raw,canonicalKey,now).counts?.actionable,0);
 assert.deepEqual((await lookup([doc()])).activeReviewQueue,[row]);
 assert.equal(readEditorialRepairRouting(raw,canonicalKey,now).counts?.actionable,0);
 const fail=(result:any)=>assert.equal(result.activeReviewQueue.length,0);
 for(const bad of [[],[{readTime:time}],[{bad:1}],[doc({...task,siteId:'elsewhere'})],[doc({...task,history:null})],
   [doc({...task,deploymentVerification:{status:'unknown'}})],[doc({...task,gitOperationCheckpoint:{phase:'unexpected'}})],
   [doc({...task,status:'completed'})],[doc({...task,gitOperationCheckpoint:{phase:'handed_off'}})],[doc({...task,status:'in_progress'})],[doc({...task,status:'cancelled',history:[{event:'permission_denied'}]})],
   [doc({...task,gitOperationCheckpoint:{phase:'review_required'}})],
   [doc({...task,status:'completed',deploymentVerification:{status:'verified',productionUrl:origin+'/',checkedAt:capture,deployedCommitSha:'1'.repeat(40)}})],
   [doc(),doc()],[{...doc(),skippedResults:1}],Array.from({length:200},(_,i)=>doc(task,i+1))])fail(await lookup(bad));
 // Live legacy shape: a superseded multi-target task keeps its formerly verified deployment.
 const otherUrl=origin+'/articles/two/',otherRow={...row,url:otherUrl},otherKey=canonicalKey(otherUrl);
 const two={...raw,inventoryCount:2,queue:[row,otherRow],visits:[...raw.visits,{...raw.visits[0],key:otherKey}]};
 const legacy={...task,status:'superseded',targetUrls:[url,origin+'/situations/',origin+'/guides/'],deploymentVerification:{
   status:'verified',checkedAt:'2026-10-13T07:30:00Z',deployedCommitSha:'178d933b87606552a8b4afe85ef4a4380fadcc22',productionUrl:origin+'/'}};
 const legacyReply=await lookup([doc(legacy)],two);
 assert.equal(legacyReply.status,'site_tasks_verified');
 assert.deepEqual(legacyReply.activeReviewQueue,[otherRow]);
 const missingOptional=doc({...task});delete missingOptional.document.fields.gitOperationCheckpoint;
 assert.deepEqual((await lookup([missingOptional],two)).activeReviewQueue,[otherRow]);
 for(const unknown of [doc({...legacy,targetUrls:[]}),doc({...legacy,targetUrls:[url,'https://elsewhere.example/']}),
   doc({...legacy,siteId:'elsewhere'}),{...doc(legacy),skippedResults:1}])assert.equal((await lookup([unknown],two)).status,'unavailable');
 const missingIdentity=doc(legacy);delete missingIdentity.document.fields.targetUrls;
 assert.equal((await lookup([missingIdentity],two)).status,'unavailable');
 const malformed=doc();malformed.document.fields.history={arrayValue:{unexpected:[]}};fail(await lookup([malformed]));
 for(const defect of [{pendingScoreReason:'content_changed'},{unavailable:true},{fullSha:'broken'},{at:capture}]){
   fail(await lookup([doc()],{...raw,visits:[{...raw.visits[0],...defect}]}));
 }
 fail(await lookup([doc()],{...raw,queueRouting:{...raw.queueRouting,heldScoreKeys:[key],manualHoldKeys:[key],heldInScope:1}}));
 const before=calls;await lookup([],{...raw,queueRouting:{...raw.queueRouting,heldLookupComplete:true,releaseLookupComplete:true}});
 await lookup([],{...raw,queue:[]});assert.equal(calls,before);
 fail(await siteEditorialWorklist(site,origin,raw,async()=>{throw Error('offline')},now));

 // Diagnostic only: no eligibility or query-budget changes, no raw identities
 // or error text in unavailable responses. Check every diagnostic branch.
 const assertUnavailable=(result:any,reason:string,scopeDiagnostic?:'task_scope_unproven')=>{
   assert.deepEqual(result,{status:'unavailable',activeReviewQueue:[],reason,scopedRepairQueue:null,
     ...(scopeDiagnostic===undefined?{}:{scopeDiagnostic})});
 };
 const oldSnapshot=JSON.stringify(raw);
 const readAt=(d:any,readTime:string)=>({...d,readTime});
 assertUnavailable(await lookup([doc()],{...raw,queueRouting:{...raw.queueRouting,inventoryComplete:false}}),'precheck_invalid');
 const noFail={...raw,queue:[{...row,valueRisk:.15}],visits:[{...raw.visits[0],valueRisk:.15}]};
 assertUnavailable(await lookup([doc()],noFail),'no_failing_rows');
 assertUnavailable(await lookup([{bad:1}]),'invalid_envelope');
 // The terminal continuation marker is optional, but when present must be
 // true and may only appear on the final result. Contradictory responses
 // cannot certify ownership absence, even below the cap.
 assert.deepEqual((await lookup([{...doc(),done:true}])).activeReviewQueue,[row]);
 assert.deepEqual((await lookup([doc(),{...doc(task,2),done:true}])).activeReviewQueue,[row]);
 assertUnavailable(await lookup([{...doc(),done:false}]),'invalid_envelope');
 assertUnavailable(await lookup([doc(),{...doc(task,2),done:false}]),'invalid_envelope');
 assertUnavailable(await lookup([{...doc(),done:true},doc(task,2)]),'invalid_envelope');
 assertUnavailable(await lookup([{...doc(),done:false},doc(task,2)]),'invalid_envelope');
 assertUnavailable(await lookup([{...doc(),done:true},{...doc(task,2),done:true}]),'invalid_envelope');
 assertUnavailable(await lookup([{readTime:time}]),'empty');
 assertUnavailable(await siteEditorialWorklist(site,origin,raw,async()=>[{readTime:time}],now,'fixture/test',
   async()=>{throw Error('empty lookup must not invoke alias');},()=>true),'empty');

 assertUnavailable(await lookup(Array.from({length:200},(_,i)=>doc(task,i+1))),'cap');
 assertUnavailable(await lookup([readAt(doc(),'2026-12-22T09:00:00Z')]),'readtime_invalid');
 assertUnavailable(await lookup([doc(),readAt(doc(task,2),'2026-12-22T12:00:00.000000001Z')]),'readtime_monotonic_distinct');
 assertUnavailable(await lookup([readAt(doc(),'2026-12-22T12:00:00.000000001Z'),doc(task,2)]),'readtime_nonmonotonic');
 assertUnavailable(await lookup([doc(),readAt(doc(task,2),'2026-12-22T12:00:00+00:00')]),'readtime_not_uniform');
 assertUnavailable(await lookup([doc(),doc()]),'duplicate_doc');
 assertUnavailable(await lookup([malformed]),'invalid_task_encoding');
 assertUnavailable(await lookup([doc({...task,siteId:'different-site'})]),'scope_or_alias','task_scope_unproven');
 assertUnavailable(await lookup([doc({...task,targetUrls:['https://unproved.pages.dev/articles/one/']})]),'scope_or_alias','task_scope_unproven');
 assertUnavailable(await siteEditorialWorklist(site,origin,raw,async()=>{throw Error('private exception text')},now),'query_failure');
 for(const [error,expected] of [[new FirestoreError(429,'daily_quota','sites'),'query_daily_quota'],[new FirestoreError(429,undefined,'sites'),'query_rate_limited'],[new DOMException('not exposed','TimeoutError'),'query_timeout']] as const){
   assertUnavailable(await siteEditorialWorklist(site,origin,raw,async()=>{throw error},now),expected);
 }
 const overflow={...raw,queueRouting:{...raw.queueRouting,heldInScope:Number.MAX_SAFE_INTEGER}};
 assertUnavailable(await lookup([doc({...task,status:'in_progress'})],overflow),'repair_invalid');
 assert.equal(JSON.stringify(raw),oldSnapshot);
 assert.deepEqual(await lookup([doc()]),{status:'site_tasks_verified',sourceCapturedAt:capture,taskReadTime:time,activeReviewQueue:[row],
   scopedRepairQueue:{observation:'tracked_rows_as_of_source_capture_not_live_inventory',policyVersion:'clef-repair-v2',rubricVersion:'reader-value-v3',valueRiskMax:.15,capturedAt:capture,coverage:'sampled',
     counts:{actionable:1,recheck:0,clefPassCurrent:0,held:0},
     recheckEvidence:{unscoredInObservedInventory:0,historicalNativeAboveThreshold:0,historicalNativeAtOrBelowThreshold:0,unknownOrIncompatible:0},
     evidenceCoverage:{inventoryComplete:true,heldLookupComplete:true,releaseLookupComplete:true}}});


 // A real terminal cancellation shape had a wholly foreign wrong target
 // and no delivery, checkpoint, claim or verified deployment. It must
 // contribute no alias, release or hold, and must not hide unrelated scope.
 const repo='owner/test',wrongUrl='https://wrong.example.invalid/articles/one/';
 const wrongHistory=['ready','worker_claimed','cancelled_wrong_target'].map(event=>({event,at:seenAt,actor:'test',detail:'test'}));
 const delivery={state:'none',validationSummary:'',updatedAt:null,lastError:'',handedOffAt:null,baseSha:null,headSha:null,branch:null,prUrl:null,prNumber:null};
 const verification={status:'pending',productionUrl:wrongUrl,deployedCommitSha:null,checkedAt:null,detail:'pending'};
 const wrong={siteId:site,repo,status:'cancelled',targetUrls:[wrongUrl],resultCommitSha:null,
   history:wrongHistory,gitOperationCheckpoint:null,executionClaim:null,deliveryHandoff:delivery,deploymentVerification:verification};
 const localActive={...task,repo,status:'in_progress',targetUrls:[otherUrl]};
 const localRefused={...localActive,status:'cancelled',history:[{event:'permission_denied'}]};
 const localRelease={...task,repo,status:'completed',targetUrls:[url],deploymentVerification:{
   status:'verified',productionUrl:origin+'/',checkedAt:capture,deployedCommitSha:'1'.repeat(40)}};
 const scope={id:site,repository:repo,productionUrl:origin+'/'};
 const allSnapshot=JSON.stringify(two);
 const scoped=(rows:any[],input=two)=>siteEditorialWorklist(site,origin,input,async q=>{
   assert.equal(q.structuredQuery.limit,200);
   assert.deepEqual(q.structuredQuery.select.fields.map((f:any)=>f.fieldPath),['siteId','repo','status','targetUrls','resultCommitSha','history','gitOperationCheckpoint','deploymentVerification','executionClaim','deliveryHandoff']);
   return rows;
 },now,repo);
 const neutral=editorialMixedTaskEvidence(wrong,scope,now)!;
 assert.ok(neutral.valid);assert.deepEqual(neutral.keys,[]);
 assert.equal(neutral.blocked.size,0);assert.equal(neutral.manual.size,0);assert.equal(neutral.releases.size,0);
 for(const known of [localActive,localRefused,localRelease]){
   const baseline=await scoped([doc(known)]);
   const added=await scoped([doc(known),doc(wrong,2)]);
   assert.deepEqual(added,baseline);
   const baseC=readEditorialCohort([doc(known)],[scope],now).bySite.get(site)!;
   const addC=readEditorialCohort([doc(known),doc(wrong,2)],[scope],now).bySite.get(site)!;
   assert.deepEqual(addC,baseC);
 }
 const independent=await scoped([doc(localActive),doc(wrong,2)]);
 assert.equal(independent.status,'site_tasks_verified');assert.deepEqual(independent.activeReviewQueue,[row]);
 assert.equal(JSON.stringify(two),allSnapshot);
 const omit=(obj:any,key:string)=>Object.fromEntries(Object.entries(obj).filter(([k])=>k!==key));
 const changeTarget=(u:string)=>({...wrong,targetUrls:[u],deploymentVerification:{...verification,productionUrl:u}});
 const badWrong=[
   {...wrong,repo:'different/repo'}, {...wrong,siteId:'another-site'}, {...wrong,status:'in_progress'},
   {...wrong,targetUrls:[wrongUrl,url]}, {...wrong,targetUrls:[wrongUrl,wrongUrl]},
   changeTarget('https://unproved.pages.dev/articles/one/'),changeTarget('https://unproved.pages.dev./articles/one/'),
   changeTarget(origin+'./articles/one/'),changeTarget('https://wrong.example.invalid./articles/one/'),
   changeTarget('http://wrong.example.invalid/a/'),changeTarget('https://wrong.example.invalid/a/?q=1'),
   changeTarget('https://wrong.example.invalid/a/#x'),changeTarget('https://name:pass@wrong.example.invalid/a/'),
   changeTarget('https://wrong.example.invalid:8443/a/'),changeTarget('https://wrong.example.invalid//a/'),
   {...wrong,history:[...wrongHistory,{event:'worker_operation_refused',at:seenAt,actor:'test',detail:'test'}]},
   {...wrong,history:[wrongHistory[0],wrongHistory[1],{...wrongHistory[2],event:'cancelled'}]},
   {...wrong,history:[wrongHistory[0],wrongHistory[1],{...wrongHistory[2],at:'2099-01-01T00:00:00Z'}]},
   {...wrong,history:[wrongHistory[0],wrongHistory[1],{...wrongHistory[2],unknown:true}]},
   {...wrong,executionClaim:{}},omit(wrong,'executionClaim'),{...wrong,gitOperationCheckpoint:{phase:'started'}},
   omit(wrong,'gitOperationCheckpoint'),{...wrong,resultCommitSha:'1'.repeat(40)},omit(wrong,'resultCommitSha'),
   {...wrong,deliveryHandoff:{...delivery,state:'pending'}},{...wrong,deliveryHandoff:{...delivery,branch:'old'}},
   {...wrong,deliveryHandoff:{...delivery,unknown:true}},omit(wrong,'deliveryHandoff'),
   {...wrong,deploymentVerification:{...verification,status:'verified'}},
   {...wrong,deploymentVerification:{...verification,checkedAt:seenAt}},
   {...wrong,deploymentVerification:{...verification,deployedCommitSha:'1'.repeat(40)}},
   {...wrong,deploymentVerification:{...verification,legacyPagesAliasBinding:{}}},
   {...wrong,deploymentVerification:{...verification,productionUrl:url}},omit(wrong,'deploymentVerification')
 ];
 for(const bad of badWrong){
   assertUnavailable(await scoped([doc(localActive),doc(bad,2)]),'scope_or_alias','task_scope_unproven');
   assert.equal(editorialMixedTaskEvidence(bad,scope,now),null);
   const cohortBad=readEditorialCohort([doc(localActive),doc(bad,2)],[scope],now);
   assert.notEqual(cohortBad.bySite.get(site)?.valid,true);
 }
 // No exception for a local cancelled row: existing local scope/identity
 // treatment stays intact, even if it has the same history spelling.
 const localWrong={...wrong,targetUrls:[url],deploymentVerification:{...verification,productionUrl:url}};
 assert.deepEqual(editorialMixedTaskEvidence(localWrong,scope,now)?.keys,[key]);
 const malformedProof=doc(wrong,2);malformedProof.document.fields.executionClaim={mapValue:{unexpected:[]}};
 assertUnavailable(await scoped([doc(localActive),malformedProof]),'scope_or_alias','task_scope_unproven');
 assert.equal(readEditorialCohort([doc(localActive),malformedProof],[scope],now).bySite.get(site)?.valid,false);
 // An extra malformed proof field must not change pre-existing ordinary
 // local task evidence, where the special exception is never needed.
 const ordinary=doc(localActive);ordinary.document.fields.executionClaim={mapValue:{unexpected:[]}};
 assert.deepEqual(await scoped([ordinary]),await scoped([doc(localActive)]));

 console.log('site-scoped editorial worklist: ok');
}

import { editorialCohortSites, editorialCohortOrder, editorialCohortQuery, readEditorialCohort, editorialMixedTaskEvidence, EDITORIAL_COHORT_LIMIT } from '../packages/commands/src/editorial-site-worklist.js';
import { createEditorialTriage, editorialRequiresLocalReview, editorialNativeCohortSites, refineEditorialNativeCohort, publicArticleUrl, nativeCohortOrigin, rotateSites } from '../packages/commands/src/editorial-public-triage.js';
import { CLEF_REPAIR_RUBRIC, prepareEditorialQueueEvidence } from '../packages/commands/src/editorial-repair-queue.js';

{
 const roster=Array.from({length:26},(_,i)=>({id:'site-'+String(i).padStart(2,'0')}));
 // Each site gets both a group and an independent, singleton turn. Even a
 // permanently capped neighbor cannot prevent a smaller site's own turn.
 const groups=new Set<string>(),solo=new Set<string>();
 for(let day=0;day<52;day++){
   const chosen=editorialCohortSites([...roster].reverse(),day);
   assert.ok(chosen.length<=6);
   for(const site of chosen)(day%2?solo:groups).add(site.id);
 }
 assert.equal(groups.size,26);assert.equal(solo.size,26);
 const scope={id:'wiki-bungu',repository:'owner/bungu',productionUrl:'https://bungu.antonbase.com/'};
 const job={id:'job-world',repository:'owner/job-world',productionUrl:'https://job.antonbase.com/'};
 const other={id:'other-site',repository:'owner/other',productionUrl:'https://other.antonbase.com/'};
 const scopes=[scope,job,other];
 const body=editorialCohortQuery(scopes.map(s=>s.id));
 assert.equal(body.structuredQuery.limit,VERIFIED_RELEASE_LOOKUP_LIMIT);
 assert.equal(EDITORIAL_COHORT_LIMIT,200);
 assert.deepEqual(body.structuredQuery.where.fieldFilter,{field:{fieldPath:'siteId'},op:'IN',value:{arrayValue:{values:scopes.map(s=>({stringValue:s.id}))}}});
 // No extra queries, no status filter: cancelled, active and verified rows
 // must all share the exact snapshot; the existing mixed100 is still bounded.
 assert.deepEqual(body.structuredQuery.select.fields.map(f=>f.fieldPath),['siteId','repo','status','targetUrls','resultCommitSha','history','gitOperationCheckpoint','deploymentVerification','executionClaim','deliveryHandoff','completedAt','acceptanceChecks']);
 assert.throws(()=>editorialCohortQuery(['a','a']));
 const at='2026-12-22T12:00:00Z',now=Date.parse(at);
 const url=scope.productionUrl+'blog/pen-care/',refusal=scope.productionUrl+'blog/refused/',active=scope.productionUrl+'blog/active/';
 const old=scope.productionUrl+'blog/old/',pending=scope.productionUrl+'blog/pending/';
 const base=(target:string,site=scope)=>({siteId:site.id,repo:site.repository,status:'cancelled',targetUrls:[target],history:[],gitOperationCheckpoint:null,deploymentVerification:{status:'pending'}});
 const release=(target:string,checkedAt:string)=>({...base(target),...valid(checkedAt,target)});
 const recent=release(url,'2026-12-21T12:00:00Z'),older=release(old,'2026-12-01T12:00:00Z');
 const hold={...base(refusal),history:[{event:'permission_denied'}]};
 const running={...base(active),status:'in_progress'};
 const unverified={...base(pending),status:'completed'};
 const legacy='https://job-world.pages.dev/jobs/kumihimo-braider',mapped=job.productionUrl+'jobs/kumihimo-braider';
 const receiptAt='2026-12-20T12:00:00Z',rsha='a'.repeat(40),dsha='b'.repeat(40);
 const alias={...base(legacy,job),status:'completed',resultCommitSha:rsha,deploymentVerification:{
   status:'verified',checkedAt:receiptAt,productionUrl:job.productionUrl,deployedCommitSha:dsha,detail:'not authority',
   legacyPagesAliasBinding:{version:1,mode:'identity_only',siteId:job.id,repository:job.repository,
    resultCommitSha:rsha,deployedCommitSha:dsha,observedDeploymentSha:'c'.repeat(40),
    productionUrl:job.productionUrl,checkedAt:receiptAt,observedAt:'2026-12-21T12:00:00Z',
    aliasOrigin:'https://job-world.pages.dev',targets:[{sourceUrl:legacy,targetUrl:mapped}]}}};
 const make=(t:any,id:number,readTime=at)=>({document:{name:'projects/p/databases/d/documents/seoTasks/'+id,
   fields:Object.fromEntries(Object.entries(t).map(([k,v])=>[k,field(v)]))},readTime});
 const rows=[recent,older,hold,running,unverified,alias].map((row,i)=>make(row,i+1));
 const e=readEditorialCohort(rows,scopes,now);
 assert.equal(e.status,'sampled');assert.equal(e.documentCount,6);
 const b=e.bySite.get(scope.id)!,j=e.bySite.get(job.id)!;
 assert.ok(b.valid&&j.valid&&e.bySite.get(other.id)!.valid);
 assert.deepEqual([...b.blocked].sort(),[refusal,active,pending].map(canonicalKey).sort());
 assert.deepEqual([...b.manual],[canonicalKey(refusal)]);
 assert.equal(b.releases.get(canonicalKey(url)),Date.parse(recent.deploymentVerification.checkedAt));
 assert.equal(j.releases.size,0);assert.ok(j.blocked.has(canonicalKey(mapped)));
 assert.equal(editorialMixedTaskEvidence(alias,job,now)?.releases.size,0);
 assert.equal(editorialMixedTaskEvidence({...recent,repo:'wrong/repo'},scope,now),null);
 assert.equal(editorialMixedTaskEvidence({...recent,targetUrls:['https://other.example/blog/pen/']},scope,now),null);
 assert.equal(editorialMixedTaskEvidence({...recent,deploymentVerification:{...recent.deploymentVerification,productionUrl:'https://other.example/'}},scope,now),null);
 const oldCheckpoint={...base(old)} as any;delete oldCheckpoint.gitOperationCheckpoint;
 const oldKnown=readEditorialCohort([make(oldCheckpoint,10)],scopes,now).bySite.get(scope.id)!;
 assert.ok(oldKnown.valid);assert.ok(oldKnown.blocked.has(canonicalKey(old)));assert.equal(oldKnown.releases.size,0);
 // A valid in-progress batch can have a verified deployment for only
 // some targets. All of its targets stay held; no release from that receipt.
 // The real partial shape cannot invalidate unrelated, independently proved rows.
 const partialTargets=[scope.productionUrl+'blog/partial-a/',scope.productionUrl+'blog/partial-b/'];
 const partialDeployment={...base(partialTargets[0]),status:'in_progress',
   targetUrls:partialTargets,resultCommitSha:rsha,
   deploymentVerification:{status:'verified',checkedAt:receiptAt,
     productionUrl:scope.productionUrl,deployedCommitSha:rsha},
   history:[{event:'worker_claimed'},{event:'three_row_deployment_verified'}]};
 const partialKey=partialTargets.map(canonicalKey).sort();
 const partialEvidence=readEditorialCohort([make(recent,90),make(partialDeployment,91)],scopes,now).bySite.get(scope.id)!;
 assert.equal(partialEvidence.valid,true);
 assert.deepEqual([...partialEvidence.blocked].sort(),partialKey);
 assert.deepEqual([...partialEvidence.releases],[[canonicalKey(url),Date.parse(recent.deploymentVerification.checkedAt)]]);
 const partialMixed=editorialMixedTaskEvidence(partialDeployment,scope,now)!;
 assert.deepEqual([...partialMixed.blocked].sort(),partialKey);
 assert.equal(partialMixed.releases.size,0);
 const partialRefused={...partialDeployment,history:[{event:'worker_operation_refused'}]};
 const refusedEvidence=readEditorialCohort([make(partialRefused,92)],scopes,now).bySite.get(scope.id)!;
 assert.ok(refusedEvidence.valid);
 assert.deepEqual([...refusedEvidence.manual].sort(),partialKey);
 assert.deepEqual([...refusedEvidence.blocked].sort(),partialKey);
 assert.equal(refusedEvidence.releases.size,0);
 for(const bad of [
   {...partialDeployment,status:'ready'}, {...partialDeployment,status:'cancelled'},
   {...partialDeployment,status:'unknown'},
   {...partialDeployment,resultCommitSha:null}, {...partialDeployment,resultCommitSha:dsha},
   {...partialDeployment,repo:'different/repo'}, {...partialDeployment,targetUrls:[]},
   {...partialDeployment,targetUrls:[partialTargets[0],'https://other.example/']},
   {...partialDeployment,history:null}, {...partialDeployment,gitOperationCheckpoint:{phase:'unknown'}},
   {...partialDeployment,deploymentVerification:{...partialDeployment.deploymentVerification,checkedAt:'2099-01-01T00:00:00Z'}},
   {...partialDeployment,deploymentVerification:{...partialDeployment.deploymentVerification,productionUrl:'https://other.example/'}},
   {...partialDeployment,deploymentVerification:{...partialDeployment.deploymentVerification,deployedCommitSha:'bad'}},
 ]){
   const invalid=readEditorialCohort([make(bad,93)],scopes,now).bySite.get(scope.id)!;
   assert.equal(invalid.valid,false);
   assert.equal(invalid.releases.size,0);
   assert.equal(editorialMixedTaskEvidence(bad,scope,now),null);
 }

 const empty=readEditorialCohort([{readTime:at}],scopes,now);
 assert.ok(empty.bySite.get(scope.id)?.valid);
 const cap=readEditorialCohort(Array.from({length:200},(_,i)=>make(recent,i+1)),scopes,now);
 assert.equal(cap.status,'capped');assert.equal(cap.bySite.size,0);
 // Fixed, ordered all-status cohort: an exhausted limit is no longer a
 // reason to throw away sites strictly before the last returned site.
 {
  const group=['prefix-a','prefix-az','prefix-b','prefix-c','prefix-z'].map(id=>({id,repository:'owner/'+id,productionUrl:'https://'+id+'.antonbase.com/'}));
  const [a,zero,b,c,last]=group;
  const target=(s:typeof a)=>s.productionUrl+'blog/example/';
  const envKeys=['FIRESTORE_SINGLE_PROJECT','FIREBASE_PROJECT_ID','SITES_FIREBASE_PROJECT_ID','SITES_FIREBASE_SERVICE_ACCOUNT_JSON'];
  const oldEnvironment=Object.fromEntries(envKeys.map(k=>[k,process.env[k]]));
  let sitesParent='',singleParent='';
  try{
    // Route the real query with synthetic process config only. No OAuth or DB call.
    const q=editorialCohortQuery(group.map(s=>s.id),'ASCENDING');
    const init={method:'POST',body:JSON.stringify(q)};
    process.env.FIREBASE_PROJECT_ID='fixture-keywords';process.env.SITES_FIREBASE_PROJECT_ID='fixture-sites';
    process.env.SITES_FIREBASE_SERVICE_ACCOUNT_JSON='{}';process.env.FIRESTORE_SINGLE_PROJECT='0';
    const target=routeFirestoreRequest(':runQuery',init);assert.equal(target,'sites');
    const name=firestoreDocumentNameFor(target,'seoTasks/_cohortProof');sitesParent=name.slice(0,name.lastIndexOf('/'));
    process.env.FIRESTORE_SINGLE_PROJECT='1';
    const single=routeFirestoreRequest(':runQuery',init);assert.equal(single,'keywords');
    const singleName=firestoreDocumentNameFor(single,'seoTasks/_cohortProof');singleParent=singleName.slice(0,singleName.lastIndexOf('/'));
  }finally{for(const k of envKeys){const v=oldEnvironment[k];if(v===undefined)delete process.env[k];else process.env[k]=v;}}
  assert.equal(sitesParent!,'projects/fixture-sites/databases/(default)/documents/seoTasks');
  assert.equal(singleParent!,'projects/fixture-keywords/databases/(default)/documents/seoTasks');
  const inParent=(rows:any[],parent:string)=>rows.map(r=>({...r,document:{...r.document,name:parent+'/'+r.document.name.split('/').at(-1)}}));
  const makeRows=(counts:number[])=>group.flatMap((s,i)=>Array.from({length:counts[i]??0},(_,j)=>
    make({...base(target(s),s),...(j===0?{status:'in_progress'}:
      j===1?{history:[{event:'permission_denied'}]}:
      j===2?{status:'completed',deploymentVerification:{status:'verified',productionUrl:s.productionUrl,checkedAt:receiptAt,deployedCommitSha:dsha}}:{})},1000+i*1000+j)));
  const all=inParent(makeRows([100,0,80,80,0]),sitesParent!);
  type Direction='ASCENDING'|'DESCENDING';
  const id=(r:any)=>r.document.fields.siteId.stringValue;
  const sorted=(docs:any[],direction:Direction)=>[...docs].sort((x,y)=>(id(x)<id(y)?-1:id(x)>id(y)?1:0)*(direction==='ASCENDING'?1:-1));
  const read=(docs:any[],direction:Direction,q=editorialCohortQuery(group.map(s=>s.id),direction))=>readEditorialCohort(docs,group,now,now,q,sitesParent!);
  for(const direction of ['ASCENDING','DESCENDING'] as const){
    const query=editorialCohortQuery(group.map(s=>s.id),direction);
    const withoutOrder=editorialCohortQuery(group.map(s=>s.id));
    const {orderBy,...unchanged}=query.structuredQuery;
    assert.deepEqual(unchanged,withoutOrder.structuredQuery);
    assert.deepEqual(orderBy,[{field:{fieldPath:'siteId'},direction}]);
    const docs=sorted(all,direction).slice(0,query.structuredQuery.limit);
    assert.equal(docs.length,Math.min(all.length,withoutOrder.structuredQuery.limit));
    const got=read(docs,direction);
    assert.equal(got.status,'capped');
    assert.equal(got.documentCount,200);
    const expected=direction==='ASCENDING'?[a.id,zero.id,b.id]:[zero.id,b.id,c.id,last.id];
    // On DESC the boundary is a, so zero-row az before it is complete.
    assert.deepEqual(got.completeSiteIds,[...expected].sort());
    assert.deepEqual([...got.bySite.keys()],[...expected].sort());
    const fullySeen=got.bySite.get(b.id)!;
    assert.ok(fullySeen.valid&&fullySeen.blocked.has(canonicalKey(target(b)))&&fullySeen.manual.has(canonicalKey(target(b))));
    assert.equal(fullySeen.releases.get(canonicalKey(target(b))),Date.parse(receiptAt));
    const z=got.bySite.get(zero.id)!;assert.ok(z.valid);assert.equal(z.blocked.size+z.releases.size+z.manual.size,0);
    assert.deepEqual(readEditorialCohort(docs,group,now).completeSiteIds,[]); // old unordered receipts
    const invalid=(rows:any[],q:any=query)=>{const result=read(rows,direction,q);assert.equal(result.status,'unavailable');assert.equal(result.bySite.size,0);assert.deepEqual(result.completeSiteIds,[]);};
    invalid([...docs.slice(0,199),docs[0]]); // duplicate full document name
    invalid([...docs.slice(0,199),make({...base(target(c),c),siteId:'foreign'},9999)]);
    invalid([...docs.slice(0,199),{...docs[199],readTime:'2026-12-22T12:00:00.1Z'}]); // capped readTime must be equal
    invalid([{...docs[0],done:true},...docs.slice(1)]);
    invalid([...docs.slice(0,199),{...docs[199],done:false}]);
    invalid([...docs.slice(0,199),{...docs[199],skippedResults:1}]);
    invalid([...docs.slice(0,199),{...docs[199],document:{...docs[199].document,name:'projects/foreign/databases/d/documents/seoTasks/last'}}]);
    invalid(inParent(docs,'projects/foreign/databases/(default)/documents/seoTasks'));
    invalid(inParent(docs,'projects/fixture-sites/databases/foreign/documents/seoTasks'));
    invalid(inParent(docs,singleParent!));
    const noParent=readEditorialCohort(docs,group,now,now,query);
    assert.equal(noParent.status,'unavailable');assert.deepEqual(noParent.completeSiteIds,[]);
    const singleProof=readEditorialCohort(inParent(docs,singleParent!),group,now,now,query,singleParent!);
    assert.equal(singleProof.status,'capped');assert.deepEqual(singleProof.completeSiteIds,got.completeSiteIds);
    const missingField={...docs[199],document:{...docs[199].document,fields:{...docs[199].document.fields}}};
    delete missingField.document.fields.siteId;invalid([...docs.slice(0,199),missingField]);
    invalid([...docs].reverse());
    invalid(docs,{structuredQuery:{...query.structuredQuery,limit:199}});
    invalid(docs,{structuredQuery:{...query.structuredQuery,orderBy:[{field:{fieldPath:'status'},direction}]}});
    // A bad known prefix site's row invalidates that site only; all its
    // evidence stays quarantined, and unrelated complete scope survives.
    const corruptAt=docs.findIndex(row=>id(row)===b.id);
    const malformed=[...docs];malformed[corruptAt]=inParent([make({...base(target(b),b),history:null},10000)],sitesParent!)[0];
    const isolated=read(malformed,direction);
    assert.equal(isolated.status,'capped');assert.equal(isolated.bySite.get(b.id)?.valid,false);
    assert.deepEqual(isolated.completeSiteIds,expected.filter(x=>x!==b.id).sort());
    // Under the same hard limit the ordinary complete snapshot still works.
    const small=sorted(makeRows([100,0,40,10,0]),direction);
    assert.deepEqual(read(small,direction).completeSiteIds,group.map(s=>s.id));
    assert.deepEqual(readEditorialCohort(small,group,now,now,query).completeSiteIds,group.map(s=>s.id)); // old uncapped completeness unchanged
  }
  const exact=read(sorted(inParent(makeRows([199,0,1,0,0]),sitesParent!),'ASCENDING'),'ASCENDING');
  assert.deepEqual(exact.completeSiteIds,[a.id,zero.id]); // last site is ambiguous even at exactly 200 total
  const solo=readEditorialCohort(inParent(makeRows([200]),sitesParent!),[a],now,now,editorialCohortQuery([a.id],'ASCENDING'),sitesParent!);
  assert.equal(solo.status,'capped');assert.deepEqual(solo.completeSiteIds,[]);assert.equal(solo.bySite.size,0);
  for(const day of [0,2,4,6,8]){
    const cycleDays=2*Math.ceil(roster.length/6);
    assert.deepEqual(editorialCohortSites(roster,day).map(s=>s.id),editorialCohortSites(roster,day+cycleDays).map(s=>s.id));
    assert.equal(editorialCohortOrder(roster.length,day),'ASCENDING');
    assert.equal(editorialCohortOrder(roster.length,day+cycleDays),'DESCENDING');
  }
  // Full-cycle attendance, including remainder groups. The independent
  // singleton and number of group turns per site are precisely unchanged.
  for(let n=1;n<=80;n++){
    const allSites=Array.from({length:n},(_,i)=>({id:'site-'+String(i).padStart(3,'0')}));
    const groups=Math.ceil(n/6),ids=allSites.map(s=>s.id);
    for(let start=0;start<4*groups;start++){
      const members:string[]=[];
      for(let g=0;g<groups;g++){
        const day=2*(start+g);
        const cohort=editorialCohortSites([...allSites].reverse(),day);
        assert.ok(cohort.length>=1&&cohort.length<=6);
        assert.equal(new Set(cohort.map(s=>s.id)).size,cohort.length);
        members.push(...cohort.map(s=>s.id));
        assert.equal(editorialCohortOrder(n,day),Math.floor((start+g)/groups)%2===0?'ASCENDING':'DESCENDING');
        assert.equal(editorialCohortQuery(cohort.map(s=>s.id),editorialCohortOrder(n,day)).structuredQuery.limit,200);
      }
      assert.deepEqual(members.sort(),ids);
    }
    for(let day=1;day<4*n;day+=2)assert.deepEqual(editorialCohortSites([...allSites].reverse(),day),[allSites[Math.floor(day/2)%n]]);
  }

  // Real December 25 roster and group selection; public workflow logs show
  // the original six wiki sites capped at 200 (completeSites=[] before ordered
  // prefix deployment). Per-site historical evidence: manner 11 on Dec 26,
  // omiyage/shikaku/otona on-demand reached cap. The rest of this distribution
  // is synthetic, deliberately NOT a reconstruction of the production table.
  const actualRoster=['bloom-life','edutoy','free-consult','hobbipedia','kachigumi','kaerimichi','manner','miai-no-atode',
    'moteru-lab','neet','otonano-reset','wiki-book-discovery','wiki-bungu','wiki-job-world','wiki-kampo-wiki',
    'wiki-omiyage','wiki-shikaku-wiki','wiki-whisky-media-en','wiki-whisky-media-jp','yohaku']
    .map(id=>({id,repository:'owner/'+id,productionUrl:'https://'+id+'.antonbase.com/'}));
  const date=Math.floor(Date.parse('2026-12-25T00:00:00Z')/86400000);
  const oldGroup=actualRoster.slice(12,18),newGroup=editorialCohortSites(actualRoster,date);
  assert.deepEqual(oldGroup.map(s=>s.id),['wiki-bungu','wiki-job-world','wiki-kampo-wiki','wiki-omiyage','wiki-shikaku-wiki','wiki-whisky-media-en']);
  assert.deepEqual(newGroup.map(s=>s.id),['free-consult','manner','otonano-reset','wiki-kampo-wiki','wiki-whisky-media-jp']);
  const counts:Record<string,number>={'manner':11,'wiki-omiyage':200,'wiki-shikaku-wiki':200,'otonano-reset':200,'wiki-kampo-wiki':200};
  const ambiguous=new Set(['wiki-bungu','wiki-job-world','free-consult']);
  const sample=(selected:typeof actualRoster,direction:Direction)=>{
    const docs=inParent(selected.flatMap(s=>Array.from({length:counts[s.id]??20},(_,j)=>
      make({...base(target(s),s),...(j===0&&ambiguous.has(s.id)?{history:null}:{})},1000*actualRoster.findIndex(x=>x.id===s.id)+j+1))),sitesParent!);
    const query=editorialCohortQuery(selected.map(s=>s.id),direction);
    const prefix=sorted(docs,direction).slice(0,query.structuredQuery.limit);
    return readEditorialCohort(prefix,selected,now,now,query,sitesParent!);
  };
  const before=sample(oldGroup,'ASCENDING'),after=sample(newGroup,'ASCENDING');
  // The fixed prefix engine alternates directions as before; test the same
  // group in its ASC turn (not a claim about the actual old unordered run).
  const ascTurn=date+2*Math.ceil(actualRoster.length/6);
  assert.equal(editorialCohortOrder(actualRoster.length,ascTurn),'ASCENDING');
  assert.deepEqual(editorialCohortSites(actualRoster,ascTurn),newGroup);
  assert.equal(before.status,'capped');assert.equal(after.status,'capped');
  assert.equal(before.documentCount,200);assert.equal(after.documentCount,200);
  assert.deepEqual(before.completeSiteIds,[]);
  assert.deepEqual(after.completeSiteIds,['manner']);
  assert.equal(after.bySite.get('free-consult')?.valid,false);
  assert.equal(after.bySite.has('otonano-reset'),false); // capped boundary stays excluded
  console.log('Striped cohort layout: actual roster/rotation, synthetic capped ASC fixture 0→1 complete at 200 docs; rolling attendance and singleton unchanged.');
  assert.throws(()=>editorialCohortQuery(['非ASCII'],'ASCENDING'));
  console.log('Ordered capped cohort: exact prior site scopes, zero rows, opposite direction, unchanged read cap and strict boundary isolation passed.');
 }
 for(const invalid of [[],[rows[0],rows[0]],[rows[0],make({...recent,siteId:'unknown'},99)],[{...rows[0],skippedResults:1}],
  [{...rows[0],done:true},rows[1]],[{...rows[0],readTime:'2026-12-22T11:00:00Z'}],
  [{...rows[0],readTime:'2026-12-22T12:00:00.2Z'},rows[1]]]){
   const bad=readEditorialCohort(invalid,scopes,now);assert.equal(bad.status,'unavailable');assert.equal(bad.bySite.size,0);
 }
 assert.equal(readEditorialCohort([rows[0],{...rows[1],readTime:'2026-12-22T12:00:00.1Z'}],scopes,now).status,'sampled');
 for(const bad of [
   {...alias,repo:'wrong/repo'},{...alias,deploymentVerification:{...alias.deploymentVerification,legacyPagesAliasBinding:null}},
   {...alias,history:null},{...alias,status:'unrecognized'},{...alias,targetUrls:[]}
 ]){
   const partial=readEditorialCohort([rows[0],make(bad,99)],scopes,now);
   assert.equal(partial.status,'sampled');assert.ok(partial.bySite.get(scope.id)?.valid);assert.equal(partial.bySite.get(job.id)?.valid,false);
 }
 // Recent release precedence actually restores a cooled-down URL to the
 // existing audit. Unchanged text still reuses its score and older releases
 // cannot cause an additional Clef call. Incomplete site flags never expose
 // actionable rows, while exact cohort flags allow the true current failure.
 let clock=Date.parse('2026-12-20T12:00:00Z'),calls=0;
 const text='Compare opening times and the actual qualification requirements before choosing a course. The official terms determine who can book. '.repeat(10);
 const triage=createEditorialTriage({tokenProvider:async()=> 'test-only',freeOnly:'confirmed-free'},async(input,init)=>{
   if(init?.method==='POST'){calls++;return Response.json({mode:'advisory',advisoryOnly:true,model:'@cf/cloudflare/clef-flash',check:'editorial_quality_check',primaryRisk:'valueRisk',rubricVersion:CLEF_REPAIR_RUBRIC,results:[{valueRisk:.25,claimRisk:.2}]});}
   return new Response('<main><article><p>'+text+'</p></article></main>',{headers:{'content-type':'text/html'}});
 },()=>new Date(clock));
 const partialFlags={heldLookupComplete:false,releaseLookupComplete:false},completeFlags={heldLookupComplete:true,releaseLookupComplete:true};
 const first=await triage(new URL(scope.productionUrl).origin,[url],undefined,{complete:true,queueRouting:partialFlags});
 assert.equal(first.scored,1);assert.equal(calls,1);
 clock=now;
 const cooled=await triage(new URL(scope.productionUrl).origin,[url],first,{complete:true,queueRouting:partialFlags});
 assert.equal(cooled.attempted,0);assert.equal(readEditorialRepairRouting(cooled,canonicalKey,clock).counts?.actionable,0);
 const positive=editorialMixedTaskEvidence(recent,scope,now)!;
 const restored=await triage(new URL(scope.productionUrl).origin,[url],first,{complete:true,recentVerifiedAt:positive.releases,queueRouting:completeFlags});
 assert.equal(restored.recentReleasePriority,1);assert.equal(restored.reused,1);assert.equal(calls,1);
 assert.equal(readEditorialRepairRouting(restored,canonicalKey,clock).counts?.actionable,1);
 const outOfCohort=prepareEditorialQueueEvidence(restored,new Set([canonicalKey(url)]),new Set(),positive.releases,partialFlags,true,canonicalKey);
 assert.equal(readEditorialRepairRouting(outOfCohort,canonicalKey,clock).counts?.actionable,0);
 // A validated partial receipt changes neither the stored digest nor the
 // old aggregate. Only a newly prepared complete scope can use unaffected
 // observation proof; the partial batch itself is never a pass or a release.
 const priorPartial={...restored,inventoryCount:3,
   queue:[...restored.queue,...partialTargets.map(url=>({...restored.queue[0]!,url}))],
   visits:[...restored.visits!,...partialTargets.map(url=>({...restored.visits![0]!,key:canonicalKey(url)}))]};
 const oldSnapshot=JSON.stringify(priorPartial);
 const visible=new Set([url,...partialTargets].map(canonicalKey));
 const incomplete=prepareEditorialQueueEvidence(priorPartial,visible,partialEvidence.blocked,partialEvidence.releases,partialFlags,true,canonicalKey);
 const complete=prepareEditorialQueueEvidence(priorPartial,visible,partialEvidence.blocked,partialEvidence.releases,completeFlags,true,canonicalKey);
 assert.deepEqual(readEditorialRepairRouting(incomplete,canonicalKey,clock).counts,{actionable:0,recheck:1,clefPassCurrent:0,held:2});
 const independentRoute=readEditorialRepairRouting(complete,canonicalKey,clock);
 assert.equal(independentRoute.coverage,'partial');
 assert.deepEqual(independentRoute.counts,{actionable:1,recheck:0,clefPassCurrent:0,held:2});
 assert.deepEqual(independentRoute.activeReviewQueue.map(q=>q.url),[url]);
 assert.equal(JSON.stringify(priorPartial),oldSnapshot);

 const nonRecent=await triage(new URL(scope.productionUrl).origin,[url],first,{complete:true,recentVerifiedAt:new Map([[canonicalKey(url),Date.parse(older.deploymentVerification.checkedAt)]]),queueRouting:completeFlags});
 assert.equal(nonRecent.recentReleasePriority,0);assert.equal(nonRecent.attempted,0);assert.equal(calls,1);
 console.log('daily site cohort: read bounds, fair rotation, exact release priority, hold/refusal/alias and partial evidence tested');
}


// The existing local/sanitized-only policy controls cohort eligibility, not
// the full measurement roster. Exercise the SAME helper used by the batch.
{
 const local=[
   {id:'chonmage-zh-tw',productionUrl:'https://zh-tw.chon-mage.com/'},
   {id:'chonmage-zh-cn',productionUrl:'https://zh-cn.chon-mage.com/'},
   {id:'chonmage-zh-hk',productionUrl:'https://zh-hk.chon-mage.com/'},
   {id:'chonmage-ja',productionUrl:'https://ja.chon-mage.com/'},
   {id:'chonmage-en',productionUrl:'https://en.chon-mage.com/'},
   {id:'learning-os',productionUrl:'https://learning-os.youfree731.workers.dev/'},
 ];
 const regularIds=['bloom-life','edutoy','free-consult','hobbipedia','kachigumi','kaerimichi','manner','miai-no-atode','moteru-lab','neet','otonano-reset','wiki-book-discovery','wiki-bungu','wiki-job-world','wiki-kampo-wiki','wiki-omiyage','wiki-shikaku-wiki','wiki-whisky-media-en','wiki-whisky-media-jp','yohaku'];
 const regular=regularIds.map(id=>({id,productionUrl:'https://'+id+'.antonbase.com/'}));
 const roster=[...local,...regular].reverse();
 const snapshot=JSON.stringify(roster);
 const native=editorialNativeCohortSites(roster);
 assert.deepEqual(native.map(s=>s.id).sort(),[...regularIds].sort());
 assert.equal(JSON.stringify(roster),snapshot,'cohort selection does not mutate the 26-site roster');
 const day=Math.floor(Date.parse('2026-12-24T17:23:00Z')/86400000);
 assert.equal(day,20811);
 assert.deepEqual(editorialCohortSites(roster,day).map(s=>s.id),['chonmage-zh-tw']);
 assert.deepEqual(editorialCohortSites(native,day).map(s=>s.id),['kaerimichi']);
 assert.deepEqual(rotateSites(roster,day).map(s=>s.id).sort(),roster.map(s=>s.id).sort());
 const groups=new Set<string>(),solo=new Set<string>();
 for(let i=0;i<40;i++){
   const turn=day+i,cohort=editorialCohortSites(native,turn);
   assert.ok(cohort.length>=1&&cohort.length<=6);
   const query=editorialCohortQuery(cohort.map(s=>s.id));
   assert.equal(query.structuredQuery.limit,200);
   if(turn%2===1)for(const site of cohort)solo.add(site.id);
   else if(i<8)for(const site of cohort)groups.add(site.id);
 }
 assert.equal(groups.size,20);assert.equal(solo.size,20);
 for(const s of local)assert.equal(editorialRequiresLocalReview(new URL(s.productionUrl).origin),true);
 for(const u of ['https://chon-mage.com/','https://CHON-MAGE.COM/','https://example.chon-mage.com/'])assert.equal(editorialRequiresLocalReview(u),true);
 const retained=[
  'https://notchon-mage.com/','https://chon-mage.com.evil.example/','https://learning-os.youfree731.workers.dev.evil.example/',
  'https://other.youfree731.workers.dev/','https://test.antonbase.com/','bad',
 ].map((productionUrl,i)=>({id:'boundary-'+i,productionUrl}));
 assert.deepEqual(editorialNativeCohortSites(retained),retained,'lookalikes and uncertain registry origins are retained for existing validation');
 const time=Date.parse('2026-12-24T17:23:00Z');
 let fetches=0,posts=0;
 const mock=createEditorialTriage({tokenProvider:async()=> 'test-only',freeOnly:'confirmed-free'},async(_input,init)=>{
   fetches++;
   if(init?.method==='POST'){
     posts++;return Response.json({mode:'advisory',advisoryOnly:true,model:'@cf/cloudflare/clef-flash',check:'editorial_quality_check',primaryRisk:'valueRisk',rubricVersion:CLEF_REPAIR_RUBRIC,results:[{valueRisk:.25,claimRisk:.2}]});
   }
   return new Response('<main><article><p>'+('Compare the original source and the applicable conditions before choosing a service. ').repeat(12)+'</p></article></main>',{headers:{'content-type':'text/html'}});
 },()=>new Date(time));
 const partial={heldLookupComplete:false,releaseLookupComplete:false};
 for(const site of local){
   const origin=new URL(site.productionUrl).origin;
   const result=await mock(origin,[origin+'/articles/one/'],undefined,{complete:true,queueRouting:partial});
   assert.equal(result.reason,'local_or_sanitized_review_required');
   assert.equal(result.attempted,0);assert.equal(result.scored,0);
   assert.equal(readEditorialRepairRouting(result,canonicalKey,time).counts?.actionable,0);
 }
 assert.equal(fetches,0);assert.equal(posts,0,'no actual or mocked native request for local-only origins');
 const origin='https://test.antonbase.com';
 const result=await mock(origin,[origin+'/articles/one/'],undefined,{complete:true,queueRouting:partial});
 assert.equal(result.scored,1);assert.equal(posts,1);
 console.log('daily native cohort: same local-only policy, full roster retained, 20-site rotation, 200 read cap and native refusal tested');
}


// Actual 2026-12-27 run logged IDs and unsupported status only; domains in
// this simulation are synthetic. Preserve the old 22-position rotation.
{
 const oldIds=['kaerimichi','kokeniwa-english','kokeniwa-japanese','learning-os','manner','miai-no-atode','moteru-lab','neet','otonano-reset','wiki-book-discovery','wiki-bungu','wiki-job-world','wiki-kampo-wiki','wiki-omiyage','wiki-shikaku-wiki','wiki-whisky-media-en','wiki-whisky-media-jp','yohaku','bloom-life','chonmage-en','chonmage-ja','chonmage-zh-cn','chonmage-zh-hk','chonmage-zh-tw','edutoy','free-consult','hobbipedia','kachigumi'];
 const unsupportedIds=new Set(['kokeniwa-english','kokeniwa-japanese']);
 const roster=oldIds.map(id=>({id,productionUrl:id==='learning-os'?'https://learning-os.youfree731.workers.dev/':id.startsWith('chonmage-')?'https://'+id+'.chon-mage.com/':unsupportedIds.has(id)?'https://'+id+'.outside.example/':'https://'+id+'.antonbase.com/'}));
 const rosterSnapshot=JSON.stringify(roster),rotation=editorialNativeCohortSites(roster);
 assert.equal(rotation.length,22);
 const oldGroup=editorialCohortSites(rotation,20814);
 assert.deepEqual(oldGroup.map(s=>s.id),['hobbipedia','kokeniwa-japanese','neet','wiki-job-world','wiki-whisky-media-en']);
 const group=refineEditorialNativeCohort(rotation,oldGroup);
 assert.deepEqual(group.sites.map(s=>s.id),['hobbipedia','neet','wiki-job-world','wiki-whisky-media-en']);
 assert.equal(group.excludedUnsupported,1);assert.equal(group.replacedEmpty,false);
 const next=refineEditorialNativeCohort(rotation,editorialCohortSites(rotation,20815));
 assert.deepEqual(next.sites.map(s=>s.id),['edutoy']);assert.equal(next.replacedEmpty,false);
 let emptyBonus=0,multiShrink=0;
 const normalSolo=new Set<string>();
 for(let i=0;i<44;i++){
   const day=20814+i,old=editorialCohortSites(rotation,day),got=refineEditorialNativeCohort(rotation,old);
   const keep=old.filter(s=>!unsupportedIds.has(s.id));
   if(keep.length){
     assert.deepEqual(got.sites,keep);assert.equal(got.replacedEmpty,false);
     if(old.length>1&&got.excludedUnsupported)multiShrink++;
     if(day%2===1)normalSolo.add(keep[0].id);
   }else{
     assert.equal(old.length,1);assert.equal(got.sites.length,1);assert.equal(got.replacedEmpty,true);
     assert.ok(!unsupportedIds.has(got.sites[0].id));emptyBonus++;
   }
   assert.equal(got.excludedUnsupported,old.length-keep.length);
   const query=editorialCohortQuery(got.sites.map(s=>s.id),got.sites.length>1?editorialCohortOrder(rotation.length,day):undefined);
   assert.equal(query.structuredQuery.limit,200);
 }
 assert.equal(emptyBonus,2);assert.ok(multiShrink>0);assert.equal(normalSolo.size,20);
 assert.equal(JSON.stringify(roster),rosterSnapshot);
 assert.deepEqual(rotateSites(roster,20815).map(s=>s.id).sort(),oldIds.slice().sort());

 const cases=[
  ['supported','https://qa.antonbase.com/'],
  ['supported-no-slash','https://qa2.antonbase.com'],
  ['unsupported','https://outside.example.org/'],
  ['unsupported-http','http://qa3.antonbase.com/'],
  ['unsupported-port','https://qa4.antonbase.com:8443/'],
  ['unknown-bad','not-a-url'],
  ['unknown-opaque','file:///tmp/no-site'],
  ['unknown-auth','https://u:p@outside.example.org/'],
  ['unknown-query','https://outside.example.org/?m=1'],
  ['unknown-hash','https://outside.example.org/#x'],
  ['unknown-case','https://OUTSIDE.example.org/'],
  ['unknown-not-absolute','https:outside.example.org'],
  ['unknown-percent','https://outside.example.org/%E0'],
  ['unknown-control','https://outside.example.org/%00'],
  ['unknown-normalized','https://outside.example.org/a/../'],
  ['unknown-space',' https://outside.example.org/'],
 ].map(([id,productionUrl])=>({id,productionUrl}));
 const filtered=refineEditorialNativeCohort(cases,cases);
 assert.deepEqual(filtered.sites,cases.filter(s=>!s.id.startsWith('unsupported')));
 assert.equal(filtered.excludedUnsupported,3);assert.equal(filtered.replacedEmpty,false);
 const one=refineEditorialNativeCohort(cases,[cases[2]]);
 assert.equal(one.replacedEmpty,true);assert.equal(one.sites.length,1);assert.ok(one.sites[0].id.startsWith('supported'));
 const noKnown=refineEditorialNativeCohort([cases[2],cases[5]],[cases[2]]);
 assert.deepEqual(noKnown,{sites:[],excludedUnsupported:1,replacedEmpty:false});
 const uncertain=refineEditorialNativeCohort(cases,[cases[5]]);
 assert.deepEqual(uncertain,{sites:[cases[5]],excludedUnsupported:0,replacedEmpty:false});
 console.log('native origin cohort refinement: original 22 positions, 2 otherwise wasted singleton turns, 200 cap, unknown retention and roster parity PASS');
}

// Two exact owner-managed public origins, not a wildcard. The previous
// synthetic unsupported-origin fixture above still exercises the same refusal.
{
 const ja='https://ja.kokeniwa.net',en='https://en.kokeniwa.net';
 const actual=[
  [ja+'/blog/onsen-with-tattoos/',ja],[en+'/blog/example/',en],
  [ja+'/editorial-check',ja],[en+'/editorial-check',en],
 ];
 for(const [url,origin] of actual)assert.equal(publicArticleUrl(url,origin),url);
 for(const host of ['kokeniwa.net','www.kokeniwa.net','evil.kokeniwa.net','ja.kokeniwa.net.evil.example','en.kokeniwa.net.','sub.ja.kokeniwa.net']){
   const origin='https://'+host;
   assert.equal(publicArticleUrl(origin+'/blog/example/',origin),null);
   assert.equal(nativeCohortOrigin({productionUrl:origin+'/'}),host.endsWith('.')?'unknown':'unsupported');
 }
 for(const [url,origin] of [
  ['http://ja.kokeniwa.net/blog/x/','http://ja.kokeniwa.net'],
  [ja+':8443/blog/x/',ja+':8443'],['https://name:secret@ja.kokeniwa.net/blog/x/',ja],
  [ja+'/blog/x/?q=1',ja],[ja+'/blog/x/#x',ja],[ja+'/',ja],
  [ja+'/blog/x/',en],[en+'/blog/x/',ja],
  [ja+'/login/x/',ja],[ja+'/%70rivate/x/',ja],[en+'/admin/x/',en],
  [ja+'/blog/%5C/',ja],[ja+'/blog/%00/',ja],[ja+'/blog/%E0/',ja],
  [ja+'/blog/'+'a'.repeat(301),ja],
  ['https://127.0.0.1/blog/x/','https://127.0.0.1'],
 ])assert.equal(publicArticleUrl(url,origin),null);
 for(const origin of [ja,en]){
   assert.equal(nativeCohortOrigin({productionUrl:origin+'/'}),'supported');
   assert.equal(editorialRequiresLocalReview(origin),false);
 }
 const regularIds=['bloom-life','edutoy','free-consult','hobbipedia','kachigumi','kaerimichi','manner','miai-no-atode','moteru-lab','neet','otonano-reset','wiki-book-discovery','wiki-bungu','wiki-job-world','wiki-kampo-wiki','wiki-omiyage','wiki-shikaku-wiki','wiki-whisky-media-en','wiki-whisky-media-jp','yohaku'];
 const roster=[...regularIds.map(id=>({id,productionUrl:'https://'+id+'.antonbase.com/'})),
   {id:'kokeniwa-japanese',productionUrl:ja+'/'},{id:'kokeniwa-english',productionUrl:en+'/'},
   {id:'learning-os',productionUrl:'https://learning-os.youfree731.workers.dev/'},
   ...['en','ja','zh-cn','zh-hk','zh-tw'].map(id=>({id:'chonmage-'+id,productionUrl:'https://'+id+'.chon-mage.com/'}))];
 const before=JSON.stringify(roster),rotation=editorialNativeCohortSites(roster);
 assert.equal(rotation.length,22);
 const groups=new Set<string>(),solo=new Set<string>();
 for(let d=20814;d<20858;d++){
   const ordinary=editorialCohortSites(rotation,d);
   const selected=refineEditorialNativeCohort(rotation,ordinary);
   assert.deepEqual(selected,{sites:ordinary,excludedUnsupported:0,replacedEmpty:false});
   assert.equal(editorialCohortQuery(selected.sites.map(s=>s.id),selected.sites.length>1?editorialCohortOrder(rotation.length,d):undefined).structuredQuery.limit,200);
   if(d%2===1)for(const s of selected.sites)solo.add(s.id);
   else if(d<20822)for(const s of selected.sites)groups.add(s.id);
 }
 assert.equal(groups.size,22);assert.equal(solo.size,22);
 assert.ok(solo.has('kokeniwa-japanese')&&solo.has('kokeniwa-english'));
 assert.equal(JSON.stringify(roster),before);
 assert.deepEqual(rotateSites(roster,20814).map(s=>s.id).sort(),roster.map(s=>s.id).sort());
 console.log('exact Kokeniwa public origins: narrow URL admission, refusal preservation, 22-site fairness and 200 read cap PASS');
}


// Owner-managed Pages production hosts verified against their exact registered
// origin, GitHub repository ID and Cloudflare production source. Not a
// pages.dev wildcard: preview/deployment subdomains remain unsupported.
{
 const pages=[
  {id:'english-learner',productionUrl:'https://english-learner.pages.dev/'},
  {id:'inkya-deck',productionUrl:'https://inkya-deck.pages.dev/'},
  {id:'curio',productionUrl:'https://curio-elq.pages.dev/'},
  {id:'the-annotated-world',productionUrl:'https://the-annotated-world.pages.dev/'},
 ];
 const origins=pages.map(s=>new URL(s.productionUrl).origin);
 for(const [i,origin] of origins.entries()){
   const host=new URL(origin).hostname;
   for(const path of ['/editorial-check','/articles/example/'])
     assert.equal(publicArticleUrl(origin+path,origin),origin+path);
   assert.equal(nativeCohortOrigin(pages[i]),'supported');
   assert.equal(editorialRequiresLocalReview(origin),false);
   for(const other of origins.filter(o=>o!==origin))
     assert.equal(publicArticleUrl(origin+'/articles/example/',other),null);
   for(const [url,scope] of [
     ['http://'+host+'/articles/x/','http://'+host],
     [origin+':8443/articles/x/',origin+':8443'],
     ['https://user:secret@'+host+'/articles/x/',origin],
     [origin+'/articles/x/?q=1',origin],[origin+'/articles/x/#anchor',origin],
     [origin+'/',origin],[origin+'/login/x/',origin],[origin+'/api/x/',origin],
     [origin+'/%70rivate/x/',origin],[origin+'/draft/x/',origin],[origin+'/preview/x/',origin],
     [origin+'/articles/%5C/',origin],[origin+'/articles/%00/',origin],
     [origin+'/articles/%E0/',origin],[origin+'/articles/'+'a'.repeat(301),origin],
   ])assert.equal(publicArticleUrl(url,scope),null);
   for(const lookalike of ['deadbeef.'+host,'preview.'+host,host+'.evil.example',host+'.','other-'+host]){
     const foreign='https://'+lookalike;
     assert.equal(publicArticleUrl(foreign+'/articles/x/',foreign),null);
     assert.equal(nativeCohortOrigin({productionUrl:foreign+'/'}),lookalike.endsWith('.')?'unknown':'unsupported');
   }
 }
 for(const host of ['pages.dev','unknown.pages.dev','curio.pages.dev','the-annotated-world-preview.pages.dev','127.0.0.1']){
   const origin='https://'+host;
   assert.equal(publicArticleUrl(origin+'/articles/x/',origin),null);
   assert.equal(nativeCohortOrigin({productionUrl:origin+'/'}),'unsupported');
 }

 // Same synthetic roster as the exact Kokeniwa coverage fixture plus four
 // registered Pages identities. Compare against an unsupported-host analogue
 // with the same IDs: allowing four canonical hosts must restore their slots,
 // not change group selection, query caps, or full-roster measurement.
 const regularIds=['bloom-life','edutoy','free-consult','hobbipedia','kachigumi','kaerimichi','manner','miai-no-atode','moteru-lab','neet','otonano-reset','wiki-book-discovery','wiki-bungu','wiki-job-world','wiki-kampo-wiki','wiki-omiyage','wiki-shikaku-wiki','wiki-whisky-media-en','wiki-whisky-media-jp','yohaku'];
 const roster=[...regularIds.map(id=>({id,productionUrl:'https://'+id+'.antonbase.com/'})),
   {id:'kokeniwa-japanese',productionUrl:'https://ja.kokeniwa.net/'},{id:'kokeniwa-english',productionUrl:'https://en.kokeniwa.net/'},
   {id:'learning-os',productionUrl:'https://learning-os.youfree731.workers.dev/'},
   ...['en','ja','zh-cn','zh-hk','zh-tw'].map(id=>({id:'chonmage-'+id,productionUrl:'https://'+id+'.chon-mage.com/'})),
   ...pages];
 const pageIds=new Set(pages.map(s=>s.id)),snapshot=JSON.stringify(roster);
 const unsupported=roster.map(s=>pageIds.has(s.id)?{...s,productionUrl:'https://preview.'+new URL(s.productionUrl).hostname+'/'}:s);
 const rotation=editorialNativeCohortSites(roster),oldRotation=editorialNativeCohortSites(unsupported);
 assert.equal(rotation.length,26);
 assert.deepEqual(rotation.map(s=>s.id),oldRotation.map(s=>s.id));
 const groups=new Set<string>(),solo=new Set<string>(),restored=new Set<string>();
 for(let d=20814;d<20866;d++){
   const ordinary=editorialCohortSites(rotation,d),oldOrdinary=editorialCohortSites(oldRotation,d);
   assert.deepEqual(ordinary.map(s=>s.id),oldOrdinary.map(s=>s.id));
   const selected=refineEditorialNativeCohort(rotation,ordinary);
   assert.deepEqual(selected,{sites:ordinary,excludedUnsupported:0,replacedEmpty:false});
   const query=editorialCohortQuery(selected.sites.map(s=>s.id),selected.sites.length>1?editorialCohortOrder(rotation.length,d):undefined);
   assert.equal(query.structuredQuery.limit,200);
   assert.ok(selected.sites.length>=1&&selected.sites.length<=6);
   if(d%2===1){
     assert.equal(selected.sites.length,1);
     const id=selected.sites[0].id;solo.add(id);
     if(pageIds.has(id)){
       const previous=refineEditorialNativeCohort(oldRotation,oldOrdinary);
       assert.equal(previous.excludedUnsupported,1);assert.equal(previous.replacedEmpty,true);
       assert.notEqual(previous.sites[0].id,id);
       restored.add(id);
     }
   }else if(d<20824)for(const s of selected.sites)groups.add(s.id);
 }
 assert.equal(groups.size,26);assert.equal(solo.size,26);assert.deepEqual(restored,pageIds);
 assert.equal(JSON.stringify(roster),snapshot);
 assert.deepEqual(rotateSites(roster,20814).map(s=>s.id).sort(),roster.map(s=>s.id).sort());
 console.log('exact four owned Pages origins: reject previews/lookalikes/cross-origin/private URLs, restore four native slots, 200 cap/roster parity PASS');
}

 // Old body-only verification is not a release receipt. It may retain exact
 // same-origin ownership without hiding an unrelated ordinary candidate.
{
 const site='edutoy',repo='nomuonji/educational-toys',origin='https://edutoy.antonbase.com/';
 const urls=['toys/old-delivered/','toys/old-no-edit/','toys/independent/'].map(p=>origin+p);
 const capturedAt='2026-12-22T11:00:00.000Z',seen='2026-12-22T10:00:00.000Z',time='2026-12-22T12:00:00.000Z',clock=Date.parse(time);
 const sha='a'.repeat(64),head='1'.repeat(40),base='2'.repeat(40),merge='3'.repeat(40);
 const parent='projects/fixture/databases/(default)/documents/seoTasks/',branch='seo/body-only-merged';
 const delivery={state:'none',validationSummary:'',lastError:'',updatedAt:null,handedOffAt:null,baseSha:null,headSha:null,branch:null,prUrl:null,prNumber:null};
 const verification={status:'verified',checkedAt:seen,productionUrl:urls[0],deployedCommitSha:null,detail:'Existing public body matched; deployment commit unknown.'};
 const history=(events:string[])=>events.map(event=>({event,at:seen,actor:'fixture',detail:'observed'}));
 const common={siteId:site,repo,status:'completed',resultCommitSha:merge,completedAt:seen,executionClaim:null,acceptanceChecks:[],articleIds:[]};
 const edited={...common,targetUrls:[urls[0]],deploymentVerification:verification,
   gitOperationCheckpoint:{phase:'handed_off',runId:'observed',transport:'prepared',branch,baseSha:base,headSha:head,paths:['src/data/toys.yaml'],detail:'observed',updatedAt:seen},
   deliveryHandoff:{...delivery,state:'merged',validationSummary:'observed',updatedAt:seen,handedOffAt:seen,baseSha:base,headSha:head,branch,prUrl:'https://github.com/'+repo+'/pull/33',prNumber:33},
   history:history(['ready','worker_claimed','git_operation_started','worker_git_handoff_intent','direct_repository_batch_merged','verified_public_article_body'])};
 const noEdit={...common,targetUrls:[urls[1]],deploymentVerification:{...verification,productionUrl:urls[1]},gitOperationCheckpoint:null,deliveryHandoff:delivery,
   history:history(['ready','worker_claimed','public_version_editorial_pass_no_content_change','public_body_reclassified_without_git_change'])};
 const raw:any={status:'sampled',inventoryCount:3,capturedAt,queue:urls.map(url=>({url,observedAt:seen,excerptSha:sha,valueRisk:.2,claimRisk:.1})),
   visits:urls.map(url=>({key:canonicalKey(url),at:seen,scoredAt:seen,fullSha:sha,excerptSha:sha,valueRisk:.2,claimRisk:.1,scoreRubricVersion:'reader-value-v3',routingObservation:{inventorySeenAt:capturedAt}})),
   queueRouting:{policyVersion:'clef-repair-v2',rubricVersion:'reader-value-v3',capturedAt,inventoryComplete:true,heldLookupComplete:false,releaseLookupComplete:false,unscoredInInventory:0,heldInScope:0,heldScoreKeys:[],manualHoldKeys:[]}};
 const doc=(t:any,id:string)=>({document:{name:parent+id,fields:Object.fromEntries(Object.entries(t).map(([k,v])=>[k,field(v)]))},readTime:time});
 const before=JSON.stringify(raw);let calls=0;
 const check=async(a:any=edited,b:any=noEdit,proved=true)=>{
   const n=calls;const r:any=await siteEditorialWorklist(site,origin,raw,async()=>{calls++;return [doc(a,'body-only-merged'),doc(b,'body-only-no-edit')];},clock,repo,async()=>null,names=>proved&&names.every(x=>x.startsWith(parent)));
   assert.equal(calls,n+1);assert.equal(JSON.stringify(raw),before);return r;
 };
 for(const t of [edited,noEdit])assert.throws(()=>validateVerifiedReleaseTasks([t],clock),/verified_release_lookup_invalid_receipt/);
 const held=await check();
 assert.equal(held.taskOwnershipDiagnostic,undefined);assert.equal(held.taskOwnershipSnapshot.taskCount,2);
 assert.deepEqual(held.activeReviewQueue.map((x:any)=>x.url),[urls[2]]);
 assert.equal(held.scopedRepairQueue.counts.held,2);assert.equal(held.sameTaskReclaimHints,undefined);
 for(const row of held.taskOwnershipSnapshot.rows){assert.equal(row.heldTargets,true);assert.equal(row.protectedScope,true);assert.equal(row.priorOperationUnresolved,true);assert.equal(row.requiresPathProof,true);}
 const bads=[
   {...edited,status:'in_progress'},{...edited,executionClaim:{runId:'other'}},{...edited,repo:'nomuonji/other'},
   {...edited,history:[...edited.history,...history(['worker_refused'])]},
   {...edited,history:[...edited.history,...history(['unknown_write'])]},
   {...edited,history:history(['ready|worker_claimed','git_operation_started','worker_git_handoff_intent','direct_repository_batch_merged','verified_public_article_body'])},
   {...edited,deploymentVerification:{...verification,checkedAt:'2026-12-22T10:00:01.000Z'}},
   {...edited,targetUrls:[urls[0],urls[2]]},{...edited,resultCommitSha:'unknown'},
   {...edited,targetUrls:['https://foreign.example.invalid/toys/old-delivered/']},
   {...edited,deploymentVerification:{...verification,deployedCommitSha:'malformed'}},
   {...edited,deploymentVerification:{...verification,productionUrl:urls[1]}},
   {...edited,deploymentVerification:{...verification,checkedAt:'2027-01-01T00:00:00.000Z'}},
   {...edited,deploymentVerification:{...verification,unexpected:true}},
   {...edited,gitOperationCheckpoint:{...edited.gitOperationCheckpoint,phase:'review_required'}},
   {...edited,deliveryHandoff:{...edited.deliveryHandoff,headSha:base}},
   {...edited,gitOperationCheckpoint:null},{...edited,articleIds:['unknown']},{...edited,acceptanceChecks:[{url:urls[0]}]},
   {...edited,targetUrls:[origin+'toys/%6fld-delivered/'],deploymentVerification:{...verification,productionUrl:origin+'toys/%6fld-delivered/'}}
 ];
 for(const invalid of bads)assert.equal((await check(invalid)).taskOwnershipSnapshot,undefined);
 for(const invalid of [{...noEdit,deliveryHandoff:{...delivery,lastError:'unknown'}},{...noEdit,history:history(['ready','worker_claimed','unknown','public_body_reclassified_without_git_change'])},{...noEdit,gitOperationCheckpoint:edited.gitOperationCheckpoint},{...noEdit,history:history(['ready|worker_claimed','public_version_editorial_pass_no_content_change','public_body_reclassified_without_git_change'])},{...noEdit,deploymentVerification:{...noEdit.deploymentVerification,checkedAt:'2026-12-22T10:00:01.000Z'}},{...noEdit,deploymentVerification:{...noEdit.deploymentVerification,checkedAt:'2026-12-22T09:59:59.000Z'}}])
   assert.equal((await check(edited,invalid)).taskOwnershipSnapshot,undefined);
 assert.equal((await check(edited,noEdit,false)).taskOwnershipSnapshot,undefined);
 console.log('Body-only historical verification: two known protected targets; independent candidate retained; malformed/foreign/refused/active evidence fails closed.');
}
