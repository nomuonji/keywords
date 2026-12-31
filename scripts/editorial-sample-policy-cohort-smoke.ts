import { MAX_ENCODED_PLANNING_DIGEST_BYTES } from '../packages/commands/src/seo-planning-digest-capacity.js';
import {strict as assert} from 'node:assert';
import {CLEF_SAMPLE_POLICY_V2} from '../packages/commands/src/editorial-sample-policy.js';
import {editorialSampleCohort,matchReviewedEditorialCohort,verifiedEditorialSampleAdmission,admittedEditorialSamplePolicyContext,type EditorialSampleCohortEntry,type EditorialSampleAdmission} from '../packages/commands/src/editorial-sample-policy-cohort.js';
import {canonicalKey,publicArticleUrl,articleRoute} from '../packages/commands/src/editorial-public-triage.js';
import {reserveV2DigestCapacity,editorialV2StorageReserveBound} from '../packages/commands/src/editorial-staged-prefix.js';
import {field} from '../packages/db/src/firestore.js';
const origin='https://example.antonbase.com',url=origin+'/blog/topic/';
const id='test-cohort',repository='nomuonji/test-cohort';
const cutoff='2026-12-25T00:00:00.000Z',at='2026-12-26T00:00:00.000Z',now=Date.parse(at)+60000;
const entry:EditorialSampleCohortEntry={siteId:id,repository,origin,revision:'cohort-1',cutoverAt:cutoff,phase:'public_and_worker'};
const site={id,repository,productionUrl:origin+'/'};
assert.equal(editorialSampleCohort(site,now),null,'real code-owned config stays empty');
assert.deepEqual(matchReviewedEditorialCohort(site,[entry],now),entry);
for(const bad of [{...site,id:'other'},{...site,repository:'nomuonji/other'},{...site,productionUrl:'https://other.antonbase.com'},
  {...site,productionUrl:origin+'/prefix'},{...site,productionUrl:'https://EXAMPLE.antonbase.com/'},{...site,productionUrl:origin+':443/'},
  {...site,productionUrl:origin+'/?x=1'},{...site,productionUrl:'https://example.chon-mage.com'},{...site,productionUrl:'https://x@'+origin.slice(8)}])
  assert.equal(matchReviewedEditorialCohort(bad,[entry],now),null);
for(const bad of [{...entry,cutoverAt:'2026-12-31T00:00:00.000Z'},{...entry,cutoverAt:'2026-02-31T00:00:00.000Z'},{...entry,revision:''},
  {...entry,phase:'bad'},{...entry,origin:origin+'/'}] as any[])
  assert.equal(matchReviewedEditorialCohort(site,[bad],now),null);
for(const duplicate of [entry,{...entry,siteId:'other'},{...entry,repository:'nomuonji/other'},{...entry,origin:'https://other.antonbase.com'}])
  assert.equal(matchReviewedEditorialCohort(site,[entry,duplicate],now),null);
const q={url,observedAt:at,excerptSha:'b'.repeat(64),valueRisk:.2,claimRisk:.1,samplePolicyVersion:CLEF_SAMPLE_POLICY_V2};
const native={cached:false as const,inputTokens:2000,estimatedNeurons:2000*3455/1_000_000,requestSha:'c'.repeat(64),responseSha:'d'.repeat(64),cardinality:2,ordinal:1};
const v={key:canonicalKey(url),at,scoredAt:at,fullSha:'a'.repeat(64),excerptSha:q.excerptSha,valueRisk:q.valueRisk,claimRisk:q.claimRisk,
  scoreRubricVersion:'reader-value-v3',samplePolicyVersion:CLEF_SAMPLE_POLICY_V2,routingObservation:{inventorySeenAt:at},nativeSampleReceipt:native};
const raw:any={status:'sampled',capturedAt:at,queue:[q],visits:[v],attempted:2,scored:2,inputTokens:native.inputTokens,estimatedNeurons:native.estimatedNeurons,scoreRequestAttemptsByCardinality:[0,1,0,0],queueRouting:{capturedAt:at,inventoryComplete:true,heldLookupComplete:true,releaseLookupComplete:true,heldScoreKeys:[],manualHoldKeys:[]}};
const w:EditorialSampleAdmission={version:1,siteId:id,repository,origin,revision:entry.revision,cutoverAt:cutoff,
  policy:CLEF_SAMPLE_POLICY_V2,url,observedAt:at,scoredAt:at,fullSha:v.fullSha,excerptSha:q.excerptSha,
  native};
const valid=(u:string,o:string)=>publicArticleUrl(u,o)===u&&articleRoute(u)!=='utility';
const proof=(r=raw,a:unknown=w,e=entry,t=now)=>verifiedEditorialSampleAdmission(e,r,a,canonicalKey,valid,t);
assert.deepEqual(proof(),w);
for(const bad of [undefined,null,{...w.native,cached:true},{...w.native,inputTokens:0},{...w.native,inputTokens:2.5},{...w.native,estimatedNeurons:0},{...w.native,requestSha:'bad'},{...w.native,responseSha:'bad'},{...w.native,cardinality:5},{...w.native,ordinal:2},{...w.native,extra:true}])assert.equal(proof(raw,{...w,native:bad}),null);
const attempt={at:cutoff,fullSha:'e'.repeat(64),excerptSha:'f'.repeat(64),samplePolicyVersion:CLEF_SAMPLE_POLICY_V2,outcome:'uncertain'};
assert.equal(proof({...raw,visits:[{...v,lastNativeAttempt:attempt}]}),null);
for(const other of [undefined,null,{...native,cached:true},{...native,responseSha:'e'.repeat(64)},{...native,ordinal:0}])assert.equal(proof({...raw,visits:[{...v,nativeSampleReceipt:other}]}),null);
for(const bad of [undefined,null,{}, {...attempt,at}, {...attempt,at:'2026-12-26T00:00:00.0001Z'},{...attempt,fullSha:v.fullSha},{...attempt,excerptSha:v.excerptSha},{...attempt,outcome:'cached_unknown',at},{...attempt,outcome:'bad'},{...attempt,samplePolicyVersion:'bounded-excerpt-v1'}])assert.equal(proof({...raw,visits:[{...v,lastNativeAttempt:bad}]}),null);
for(const bad of [null,{}, {...w,siteId:'other'}, {...w,repository:'nomuonji/other'}, {...w,origin:'https://other.antonbase.com'},
 {...w,revision:'other'}, {...w,cutoverAt:at}, {...w,policy:'bounded-excerpt-v1'}, {...w,fullSha:'c'.repeat(64)},
 {...w,excerptSha:'c'.repeat(64)}, {...w,scoredAt:'2026-12-25T01:00:00.000Z'}, {...w,observedAt:'2026-12-26T00:00:00.0001Z'}, {...w,scoredAt:'2026-12-24T00:00:00.000Z'},
 {...w,url:url.slice(0,-1)}, {...w,extra:true}])assert.equal(proof(raw,bad),null);
for(const bad of [{...raw,queue:[q,q]}, {...raw,queue:[q,{...q,url:url.slice(0,-1)}]}, {...raw,visits:[v,v]},
  {...raw,queue:[{...q,samplePolicyVersion:undefined}]}, {...raw,queue:[{...q,valueRisk:.1}]},
  {...raw,visits:[{...v,samplePolicyVersion:'bounded-excerpt-v1'}]}, {...raw,visits:[{...v,unavailable:true}]},
  {...raw,visits:[{...v,pendingScoreReason:'content_changed'}]}, {...raw,visits:[{...v,bodyExtractorVersion:'unknown'}]},
  {...raw,visits:[{...v,routingObservation:{inventorySeenAt:cutoff}}]},
  {...raw,visits:[{...v,routingObservation:{inventorySeenAt:at,lastKnownReleaseAt:null}}]},
  {...raw,visits:[{...v,routingObservation:{inventorySeenAt:at,lastKnownReleaseAt:now}}]},
  {...raw,capturedAt:'2026-02-31T00:00:00.000Z'}])assert.equal(proof(bad),null);
assert.equal(proof(raw,w,entry,now+3*86400000),null);
for(const bad of [{...raw,status:'failed',scored:0,inputTokens:0,estimatedNeurons:0},{...raw,scored:0},{...raw,scored:1},{...raw,attempted:1},{...raw,inputTokens:0},{...raw,estimatedNeurons:0},{...raw,scoreRequestAttemptsByCardinality:[0,0,0,0]},{...raw,queueRouting:{...raw.queueRouting,heldScoreKeys:[v.key]}},{...raw,queueRouting:{...raw.queueRouting,manualHoldKeys:[v.key]}}])assert.equal(proof(bad),null);
const olderCaptured='2026-03-01T00:00:00.000Z',laterCaptured='2026-05-26T00:00:00.000Z',olderCutoff='2026-01-01T00:00:00.000Z';
const oldEntry={...entry,cutoverAt:olderCutoff},oldWitness={...w,cutoverAt:olderCutoff,observedAt:olderCaptured,scoredAt:olderCaptured};
const oldQueue={...q,observedAt:olderCaptured},oldVisit={...v,at:olderCaptured,scoredAt:olderCaptured,routingObservation:{inventorySeenAt:laterCaptured}};
const oldRaw={...raw,capturedAt:laterCaptured,queue:[oldQueue],visits:[oldVisit],queueRouting:{...raw.queueRouting,capturedAt:laterCaptured}};
assert.equal(proof(oldRaw,oldWitness,oldEntry,Date.parse(laterCaptured)+1000),null);
const scope={status:'digest',activeReviewQueue:[{...q,fullSha:v.fullSha}],scopedRepairQueue:{capturedAt:at,counts:{actionable:1,recheck:0,held:0,clefPassCurrent:0},
  evidenceCoverage:{inventoryComplete:true,heldLookupComplete:true,releaseLookupComplete:true}}};
const ctx=(s:any=scope,fit=true,e=entry)=>admittedEditorialSamplePolicyContext(e,raw,w,s,fit,canonicalKey,valid,now);
assert.equal(ctx()?.candidateSamplePolicyVersion,CLEF_SAMPLE_POLICY_V2);
assert.equal(ctx({...scope,status:'site_tasks_verified',sourceCapturedAt:at})?.sourceCapturedAt,at);
for(const bad of [null,{...scope,status:'unavailable'},{...scope,status:'site_tasks_verified',sourceCapturedAt:cutoff},
  {...scope,scopedRepairQueue:{...scope.scopedRepairQueue,capturedAt:cutoff}},
  {...scope,scopedRepairQueue:{...scope.scopedRepairQueue,evidenceCoverage:{...scope.scopedRepairQueue.evidenceCoverage,heldLookupComplete:false}}},
  {...scope,scopedRepairQueue:{...scope.scopedRepairQueue,evidenceCoverage:{...scope.scopedRepairQueue.evidenceCoverage,inventoryComplete:false}}},
  {...scope,scopedRepairQueue:{...scope.scopedRepairQueue,evidenceCoverage:{...scope.scopedRepairQueue.evidenceCoverage,releaseLookupComplete:false}}}])assert.equal(ctx(bad),null);
assert.equal(ctx({...scope,activeReviewQueue:[]}),null);
assert.equal(ctx({...scope,activeReviewQueue:[{...q,fullSha:'f'.repeat(64)}]}),null);
assert.equal(ctx({...scope,activeReviewQueue:[],scopedRepairQueue:{...scope.scopedRepairQueue,counts:{actionable:0,recheck:1,clefPassCurrent:0,held:0}}}),null);
assert.equal(ctx(scope,false),null);
assert.equal(ctx(scope,true,{...entry,phase:'public_only'}),null);
const passRaw={...raw,queue:[{...q,valueRisk:.1}],visits:[{...v,valueRisk:.1}]};
const passScope={...scope,activeReviewQueue:[],scopedRepairQueue:{...scope.scopedRepairQueue,counts:{actionable:0,recheck:0,clefPassCurrent:1,held:0}}};
assert.equal(admittedEditorialSamplePolicyContext(entry,passRaw,w,passScope,true,canonicalKey,valid,now)?.admission.url,url);
assert.equal(admittedEditorialSamplePolicyContext(entry,passRaw,w,{...passScope,status:'site_tasks_verified',sourceCapturedAt:at},true,canonicalKey,valid,now),null);
const doc={siteId:id,repository,productionUrl:origin,editorialTriage:raw,editorialReviewFeedback:'x'.repeat(1000)};
const bound=editorialV2StorageReserveBound(origin,64,field);
assert.ok(bound!==null&&Number.isSafeInteger(bound)&&bound>0);
const fits=reserveV2DigestCapacity(doc,field,{success:raw,failure:raw},bound);
assert.equal(fits,true);
assert.equal(ctx(scope,fits)?.admission.fullSha,v.fullSha);
assert.equal(reserveV2DigestCapacity({...doc,editorialReviewFeedback:'x'.repeat(MAX_ENCODED_PLANNING_DIGEST_BYTES)},field,{success:raw,failure:raw},bound),false);
assert.equal(ctx(scope,reserveV2DigestCapacity({...doc,editorialReviewFeedback:'x'.repeat(MAX_ENCODED_PLANNING_DIGEST_BYTES)},field,{success:raw,failure:raw},bound)),null);
assert.deepEqual(q.samplePolicyVersion,CLEF_SAMPLE_POLICY_V2,'no mutation');
console.log('sample policy cohort: default empty, exact identity/witness/scope/capacity guards PASS');
