// Offline coordinator acceptance fixture. Production cohort remains empty;
// positive path runs ONLY in an isolated test module graph with the actual
// helper's static empty cohort replaced by one synthetic reviewed entry.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

const h=(s:string)=>createHash('sha256').update(s).digest('hex');
const blob=(s:string)=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0'+s).digest('hex');
const iso=(n:number)=>new Date(n).toISOString();
const v2='full-if-fits-balanced-v2';
export const fixtureCohort={siteId:'coordinator-fixture',repository:'nomuonji/coordinator-fixture',origin:'https://fixture.antonbase.com',
 revision:'fixture-cohort-1',cutoverAt:iso(Date.now()-120_000),phase:'public_and_worker'} as const;

export function runCoordinatorFixtures(adapter:any,helper:any,triage:any,production?:any,fresh?:any){
 const now=Date.now(),entry=fixtureCohort,{siteId,repository,origin}=entry;
 const target=origin+'/articles/source/',admissionUrl=origin+'/articles/admission/';
 const captured=iso(now-15_000),observed=iso(now-180_000),claimAt=iso(now-6_000),readAt=iso(now-4_000),optAt=iso(now-10_000);
 const baseCommit='a'.repeat(40),sourcePath='content/source.md',actor='private-fixture-worker';
 const taskId='fixture-task',workerRun='fixture-worker-run';
 const html=(url:string,txt:string)=>'<link rel="canonical" href="'+url+'"><article><h1>比較</h1><p>'+txt+'</p></article>';
 const oldHtml=html(target,'公開されている具体的な資料を読者の条件で比較します。'.repeat(75));
 const sourceBytes='# original pinned source\n'+oldHtml,sourceSha=blob(sourceBytes);
 const sourceSample=triage.finalDraftSample(target,origin,oldHtml);
 const witnessHtml=html(admissionUrl,'新たな公的資料の条件と例を具体的に検討します。'.repeat(80));
 const admitted=triage.finalDraftSample(admissionUrl,origin,witnessHtml,v2);
 const sourceRow={url:target,observedAt:observed,excerptSha:sourceSample.excerptSha,valueRisk:.21,claimRisk:.18};
 const activeRow={...sourceRow,fullSha:sourceSample.fullSha};
 const admissionRow={url:admissionUrl,observedAt:captured,excerptSha:admitted.excerptSha,valueRisk:.19,claimRisk:.15,samplePolicyVersion:v2};
 const nativeMeter={cached:false,inputTokens:700,estimatedNeurons:700*3455/1000000,requestSha:h('fixture actual request bytes'),responseSha:h('fixture actual response bytes'),cardinality:1,ordinal:0};
 const visit=(row:any,sample:any,at:string)=>({key:triage.canonicalKey(row.url),at,scoredAt:at,fullSha:sample.fullSha,excerptSha:sample.excerptSha,valueRisk:row.valueRisk,claimRisk:row.claimRisk,scoreRubricVersion:'reader-value-v3',routingObservation:{inventorySeenAt:captured}});
 const raw={status:'sampled',capturedAt:captured,queue:[sourceRow,admissionRow],
  visits:[visit(sourceRow,sourceSample,observed),{...visit(admissionRow,admitted,captured),samplePolicyVersion:v2,nativeSampleReceipt:nativeMeter}],
  queueRouting:{capturedAt:captured,inventoryComplete:true,heldScoreKeys:[],manualHoldKeys:[]},
  attempted:1,scored:1,inputTokens:nativeMeter.inputTokens,estimatedNeurons:nativeMeter.estimatedNeurons,scoreRequestAttemptsByCardinality:[1,0,0,0]};
 const admission={version:1,siteId,repository,origin,revision:entry.revision,cutoverAt:entry.cutoverAt,policy:v2,url:admissionUrl,
  observedAt:captured,scoredAt:captured,fullSha:admitted.fullSha,excerptSha:admitted.excerptSha,native:nativeMeter};
 const scope={status:'site_tasks_verified',sourceCapturedAt:captured,taskReadTime:captured,activeReviewQueue:[activeRow,{...admissionRow,fullSha:admitted.fullSha}],
  scopedRepairQueue:{capturedAt:captured,counts:{actionable:2,recheck:0,clefPassCurrent:0,held:0},evidenceCoverage:{inventoryComplete:true,heldLookupComplete:true,releaseLookupComplete:true}}};
 const context=helper.admittedEditorialSamplePolicyContext(entry,raw,admission,scope,true,triage.canonicalKey,(u:string,o:string)=>triage.publicArticleUrl(u,o)===u&&triage.articleRoute(u)!=='utility',now);
 assert.ok(context,'actual committed native admission fixture');
 const actual=(args:any,structuredContent:any,receivedAt=optAt)=>({args,result:{isError:false,structuredContent},receivedAt});
 const digest=actual({siteId,editorialWorklist:true},{siteId,repository,productionUrl:origin+'/',editorialTriage:raw,editorialWorklist:{...scope,editorialSamplePolicyContext:context}});
 const optimization=actual({siteId,targetUrl:target},{site:{id:siteId,repository,productionUrl:origin+'/',status:'active'},targetUrl:target.replace(/\/$/,''),changeAllowed:true,activeOptimization:null,cooldownUntil:null});
 const task=(run=workerRun)=>({id:taskId,siteId,repo:repository,status:'in_progress',revision:2,targetUrls:[target],
  history:[{event:'ready',actor:'creator',at:iso(now-30_000),detail:'fixture'},{event:'worker_claimed',actor,at:claimAt,detail:'fixture'}],
  executionClaim:{actor,runId:run,claimedAt:claimAt,expiresAt:iso(now+600_000)},gitOperationCheckpoint:null,
  deliveryHandoff:{state:'none',headSha:null,baseSha:null,prNumber:null,prUrl:null,branch:null,handedOffAt:null},
  deploymentVerification:{status:'pending',checkedAt:null,deployedCommitSha:null},completedAt:null,resultCommitSha:null,
  recoveryRequired:false,acceptanceChecks:[{url:target,containsText:'新規',internalLinks:[]}]});
 const sourceFile=actual({repository_full_name:repository,path:sourcePath,ref:baseCommit},{content:sourceBytes,sha:sourceSha,encoding:'utf-8'});
 const publicArtifact={url:target,status:200,type:'text/html; charset=utf-8',xRobots:null,rawHtml:oldHtml,rawSha:h(oldHtml)};
 const evidence=(variant:string='甲',run:string=workerRun)=>{
  const t=task(run),candidateHtml=html(target,('新規の実用的な判断を'+variant+'で明確に説明します。').repeat(80)),candidateSource='# candidate '+variant+'\n'+candidateHtml;
  const sample=triage.finalDraftSample(target,origin,candidateHtml,v2);
  return {worker:{actor,runId:run},digest:structuredClone(digest),optimization:structuredClone(optimization),
   task:{kind:'claim',...actual({id:taskId,expectedRevision:1,actor,runId:run,leaseMinutes:90},t,readAt)},
   sourceFile:structuredClone(sourceFile),publicArtifact:structuredClone(publicArtifact),nonSensitive:true,publicationIntended:true,
   candidateHtml,candidateSource,renderProof:{repository,sourcePath,baseCommit,original:{sourceBlob:sourceSha,fullSha:sourceSample.fullSha},
    candidate:{sourceSha:h(candidateSource),fullSha:sample.fullSha,renderedHtmlSha:h(candidateHtml)},sourcePublicRawSha:publicArtifact.rawSha},
   history:{taskHistory:structuredClone(t.history),records:[],groups:[],priorClaims:[],currentRunRecordIds:[]}};
 };
 const state=(e:any)=>adapter.beginDotDraftReview(e).state;
 if(production)assert.equal(production.beginDotDraftReview(evidence()).reason,'worker_cohort_not_admitted','default reviewed configuration is empty; no fixture mode through envelope');
 for(const mutate of [
  (e:any)=>{e.policy=v2;},(e:any)=>{e.nonSensitive=false;},(e:any)=>{e.digest.result.structuredContent.repository='other/repo';},
  (e:any)=>{delete e.digest.result.structuredContent.editorialWorklist.editorialSamplePolicyContext;},
  (e:any)=>{e.digest.result.structuredContent.editorialWorklist.editorialSamplePolicyContext.admission.native.inputTokens++;},
  (e:any)=>{e.digest.result.structuredContent.editorialWorklist.scopedRepairQueue.evidenceCoverage.heldLookupComplete=false;},
  (e:any)=>{e.digest.result.structuredContent.editorialWorklist.scopedRepairQueue.capturedAt=observed;},
  (e:any)=>{e.digest.result.structuredContent.editorialTriage.queueRouting.manualHoldKeys=[triage.canonicalKey(target)];},
  (e:any)=>{e.digest.result.structuredContent.editorialWorklist.activeReviewQueue[0].samplePolicyVersion=v2;},
  (e:any)=>{e.digest.result.structuredContent.editorialWorklist.activeReviewQueue[0].fullSha='0'.repeat(64);},
  (e:any)=>{e.optimization.result.structuredContent.site.repository='other/repo';},
  (e:any)=>{e.optimization.result.structuredContent.changeAllowed=false;},
  (e:any)=>{e.optimization.result.structuredContent.cooldownUntil=iso(now+1_000);},
  (e:any)=>{e.task.result.structuredContent.repo='other/repo';},
  (e:any)=>{e.worker.actor='another worker';},
  (e:any)=>{e.worker.runId='another run';},
  (e:any)=>{e.task.kind='get';e.task.args={id:taskId};},
  (e:any)=>{e.task.kind='heartbeat';e.task.args={id:taskId,runId:workerRun,expectedRevision:1};},
  (e:any)=>{e.task.result.structuredContent.executionClaim.actor='other';},
  (e:any)=>{e.task.result.structuredContent.executionClaim.expiresAt=iso(now-1);},
  (e:any)=>{e.task.result.structuredContent.revision++;},
  (e:any)=>{e.task.result.structuredContent.gitOperationCheckpoint={phase:'started',runId:workerRun};},
  (e:any)=>{e.task.result.structuredContent.acceptanceChecks[0].containsText='not present';},
  (e:any)=>{e.task.result.structuredContent.history.push({event:'editorial_review_unmet',actor,at:readAt,detail:'arbitrary score text'});e.history.taskHistory=structuredClone(e.task.result.structuredContent.history);},
  (e:any)=>{e.history.taskHistory=[];},
  (e:any)=>{e.sourceFile.args.path='other.md';},
  (e:any)=>{e.sourceFile.result.structuredContent.content+=' altered';},
  (e:any)=>{e.publicArtifact.rawHtml+=' altered';},
  (e:any)=>{e.candidateHtml+=' altered';},
  (e:any)=>{e.renderProof.original.fullSha='f'.repeat(64);},
  (e:any)=>{e.renderProof.candidate.fullSha='f'.repeat(64);},
 ]){const e=evidence();mutate(e);assert.equal(state(e),'unavailable');}
 const native={mode:'advisory',model:'@cf/cloudflare/clef-flash',advisoryOnly:true,cached:false,inputTokens:900,estimatedNeurons:900*3455/1000000,
  check:'editorial_quality_check',rubricVersion:'reader-value-v3',primaryRisk:'valueRisk',results:[{valueRisk:.14,claimRisk:.18}]};
 // A separate eligible active V2 source in the same actual scoped digest,
 // independent task/artifact, targets the same worker run.
 const otherEvidence=(run:string)=>{
   const e=evidence('別の対象',run),t=e.task.result.structuredContent,otherId='other-fixture-task';
   e.optimization.args.targetUrl=admissionUrl;e.optimization.result.structuredContent.targetUrl=admissionUrl;
   e.task.args.id=otherId;t.id=otherId;t.targetUrls=[admissionUrl];t.acceptanceChecks[0].url=admissionUrl;
   const oldSource='# other pinned source\n'+witnessHtml,oldBlob=blob(oldSource);
   e.sourceFile.args.path='content/other.md';e.sourceFile.result.structuredContent.content=oldSource;e.sourceFile.result.structuredContent.sha=oldBlob;
   e.publicArtifact={url:admissionUrl,status:200,type:'text/html; charset=utf-8',xRobots:null,rawHtml:witnessHtml,rawSha:h(witnessHtml)};
   e.candidateHtml=html(admissionUrl,'新規の別対象向け具体的な判断を説明します。'.repeat(80));e.candidateSource='# other candidate\n'+e.candidateHtml;
   e.renderProof={repository,sourcePath:'content/other.md',baseCommit,original:{sourceBlob:oldBlob,fullSha:admitted.fullSha},candidate:{sourceSha:h(e.candidateSource),fullSha:triage.finalDraftSample(admissionUrl,origin,e.candidateHtml,v2).fullSha,renderedHtmlSha:h(e.candidateHtml)},sourcePublicRawSha:h(witnessHtml)};
   return e;
 };
 const passRun='pass-run',firstPass=evidence('甲',passRun);
 const success=adapter.beginDotDraftReview(firstPass);assert.equal(success.state,'sample_ready');
 assert.equal(adapter.beginDotDraftReview(firstPass).reason,'attempt_already_prepared');
 assert.equal(adapter.beginDotDraftReview(evidence('pending other body',passRun)).reason,'attempt_already_prepared');
 assert.equal(adapter.beginDotDraftReview(otherEvidence(passRun)).reason,'native_run_pending','no concurrent different targets in one worker run');
 assert.equal(adapter.finishDotDraftReview({kind:'dot_editorial_v2_session'},actual(success.sample.request,native,iso(Date.now()))).reason,'unknown_or_consumed_session');
 const actualResult=actual(success.sample.request,native,iso(Date.now()));
 const result=adapter.finishDotDraftReview(success.session,actualResult);
 assert.equal(result.state,'editorial_pass_pending_release');assert.equal(result.review.candidateSamplePolicyVersion,v2);
 assert.equal(result.review.repository,repository);assert.equal(result.review.source.sourceRevision,sourceSha);
 assert.equal(result.dispatch.counts.passedAwaitingRelease,1);
 assert.equal(adapter.finishDotDraftReview(success.session,actualResult).reason,'unknown_or_consumed_session');
 const afterPass=evidence('乙',passRun),passRecord={id:'actual-pass-record',siteId,repository,url:target,taskId,workerRun:passRun,actor,checkedAt:actualResult.receivedAt,
  samplePolicyVersion:v2,fullSha:success.sample.fullSha,excerptSha:success.sample.excerptSha,basis:'rendered_html',body:firstPass.candidateHtml,call:actualResult};
 afterPass.history.records=[passRecord] as never[];afterPass.history.currentRunRecordIds=[passRecord.id] as never[];
 assert.equal(adapter.beginDotDraftReview(afterPass).reason,'target_pass_pending_release','cannot rescore a passing target while release pending');
 if(fresh)assert.equal(fresh.beginDotDraftReview(afterPass).reason,'target_pass_pending_release','fresh-process actual protected pass journal is terminal');
 // A genuine below-target result, in a separate run, may continue only after
 // retaining its complete actual protected native record and changed body.
 const firstE=evidence(),miss=adapter.beginDotDraftReview(firstE);assert.equal(miss.state,'sample_ready');
 const missResult=actual(miss.sample.request,{...native,results:[{valueRisk:.24,claimRisk:.17}]},iso(Date.now()));
 assert.equal(adapter.finishDotDraftReview(miss.session,missResult).state,'needs_rewrite_or_review');
 assert.equal(adapter.beginDotDraftReview(evidence('乙')).reason,'prior_history_unproven','same-run actual prior attempt must not disappear');
 const priorE=evidence('乙'),record={id:'actual-private-record',siteId,repository,url:target,taskId,workerRun,actor,checkedAt:missResult.receivedAt,
  samplePolicyVersion:v2,fullSha:miss.sample.fullSha,excerptSha:miss.sample.excerptSha,basis:'rendered_html',body:firstE.candidateHtml,call:missResult};
 priorE.history.records=[record] as never[];priorE.history.currentRunRecordIds=[record.id] as never[];
 const next=adapter.beginDotDraftReview(priorE);assert.equal(next.state,'sample_ready','genuine miss with independently retained same-run raw record allows changed draft');
 assert.equal(adapter.beginDotDraftReview(otherEvidence(workerRun)).reason,'native_run_pending');
 const inaccurate=actual(next.sample.request,{...native,cached:true,inputTokens:0,estimatedNeurons:0},iso(Date.now()));
 assert.notEqual(adapter.finishDotDraftReview(next.session,inaccurate).state,'editorial_pass_pending_release');
 assert.equal(adapter.finishDotDraftReview(next.session,actual(next.sample.request,native,iso(Date.now()))).reason,'unknown_or_consumed_session');
 assert.equal(adapter.beginDotDraftReview(otherEvidence(workerRun)).reason,'native_run_stopped','uncertain result stops every other target in same run');
 const afterCache=evidence('third candidate'),cachedRecord={id:'actual-cached-attempt',siteId,repository,url:target,taskId,workerRun,actor,checkedAt:inaccurate.receivedAt,
  samplePolicyVersion:v2,fullSha:next.sample.fullSha,excerptSha:next.sample.excerptSha,basis:'rendered_html',body:priorE.candidateHtml,call:inaccurate};
 afterCache.history.records=[record,cachedRecord] as never[];afterCache.history.currentRunRecordIds=[record.id,cachedRecord.id] as never[];
 if(fresh){assert.equal(fresh.beginDotDraftReview(afterCache).reason,'native_run_stopped','fresh-process actual cached attempt is terminal');
  assert.equal(fresh.beginDotDraftReview(otherEvidence(workerRun)).reason,'native_run_stopped','known stop shuts all later target sessions after restart');}
 for(const status of [402,429]){
   const quotaRun='quota-'+status,quotaE=evidence('limit',quotaRun),q=adapter.beginDotDraftReview(quotaE);assert.equal(q.state,'sample_ready');
   assert.equal(adapter.beginDotDraftReview(otherEvidence(quotaRun)).reason,'native_run_pending');
   const rejected={args:q.sample.request,result:{isError:true,structuredContent:{status}},receivedAt:iso(Date.now())};
   assert.equal(adapter.finishDotDraftReview(q.session,rejected).reason,'native_result_unavailable');
   assert.equal(adapter.beginDotDraftReview(otherEvidence(quotaRun)).reason,'native_run_stopped');
   assert.equal(adapter.finishDotDraftReview(q.session,actual(q.sample.request,native,iso(Date.now()))).reason,'unknown_or_consumed_session');
   const afterQuota=evidence('different after quota',quotaRun),quotaRecord={id:'actual-error-'+status,siteId,repository,url:target,taskId,workerRun:quotaRun,actor,
    checkedAt:rejected.receivedAt,samplePolicyVersion:v2,fullSha:q.sample.fullSha,excerptSha:q.sample.excerptSha,basis:'rendered_html',body:quotaE.candidateHtml,call:rejected};
   afterQuota.history.records=[quotaRecord] as never[];afterQuota.history.currentRunRecordIds=[quotaRecord.id] as never[];
   if(fresh){
    for(const mutate of [
     (e:any)=>{e.history.records[0].call.result.structuredContent.status=String(status);},
     (e:any)=>{e.history.records[0].call.args.excerpts=['wrong request'];},
     (e:any)=>{e.history.records[0].workerRun='other run';},
     (e:any)=>{e.history.records[0].actor='another actor';},
    ]){const invalid=structuredClone(afterQuota);mutate(invalid);assert.equal(fresh.beginDotDraftReview(invalid).reason,'prior_history_unproven');}
    assert.equal(fresh.beginDotDraftReview(afterQuota).reason,'native_run_stopped','fresh-module exact protected actual typed error stops run without a score');
    assert.equal(fresh.beginDotDraftReview(otherEvidence(quotaRun)).reason,'native_run_stopped','known retained actual quota stop is run-wide after restart');
   }
 }
 // Old prior worker event must be covered by actual protected raw records;
 // arbitrary event detail neither grants a receipt nor repairs missing history.
 const old=evidence('丙','new-run');
 const olderHtml=html(target,'以前の異なる読者価値の実際の候補です。'.repeat(80)),olderSample=triage.finalDraftSample(target,origin,olderHtml);
 const olderChecked=iso(now-90_000),earlierActor='earlier-worker',earlierRun='earlier-run';
 const olderCall=actual({nonSensitive:true,excerpts:[olderSample.excerpt]},{...native,results:[{valueRisk:.24,claimRisk:.17}]},olderChecked);
 const historyEvent={event:'editorial_review_unmet',actor:earlierActor,at:iso(now-85_000),detail:'protected prior proof exists'};
 const oldT=old.task.result.structuredContent;
 oldT.history=[{event:'ready',actor:'creator',at:iso(now-110_000),detail:'fixture'},
  {event:'worker_claimed',actor:earlierActor,at:iso(now-100_000),detail:'fixture'},historyEvent,oldT.history[1]];
 oldT.revision=4;old.task.args.expectedRevision=3;
 old.history.taskHistory=structuredClone(oldT.history);
 assert.equal(adapter.beginDotDraftReview(old).reason,'prior_history_unproven');
 const older={id:'protected-old',siteId,repository,url:target,taskId,workerRun:earlierRun,actor:earlierActor,checkedAt:olderChecked,fullSha:olderSample.fullSha,excerptSha:olderSample.excerptSha,basis:'rendered_html',body:olderHtml,call:olderCall};
 old.history.records=[older] as never[];old.history.groups=[{eventIndex:2,event:historyEvent,recordIds:[older.id]}] as never[];
 // Even genuine old request/results do not bind a lease from free-form detail.
 assert.equal(adapter.beginDotDraftReview(old).reason,'prior_history_unproven');
 const claimed=structuredClone(oldT);claimed.revision=2;claimed.history=oldT.history.slice(0,2);
 claimed.executionClaim={actor:earlierActor,runId:earlierRun,claimedAt:oldT.history[1].at,expiresAt:iso(now-70_000)};
 old.history.priorClaims=[{eventIndex:1,call:{kind:'claim',...actual({id:taskId,expectedRevision:1,actor:earlierActor,runId:earlierRun,leaseMinutes:90},claimed,iso(now-99_000))}}] as never[];
 for(const mutate of [
  (e:any)=>{e.history.records[0].workerRun='unbound-run';},
  (e:any)=>{e.history.priorClaims[0].call.result.structuredContent.executionClaim.claimedAt=iso(now-101_000);},
  (e:any)=>{e.history.records[0].checkedAt=iso(now-101_000);e.history.records[0].call.receivedAt=e.history.records[0].checkedAt;},
  (e:any)=>{e.history.priorClaims[0].call.result.structuredContent.history[0].detail='different prefix';},
  (e:any)=>{const t=e.task.result.structuredContent;t.history.splice(3,0,{...historyEvent,at:iso(now-80_000)});e.history.taskHistory=structuredClone(t.history);e.history.groups.push({eventIndex:3,event:t.history[3],recordIds:[older.id]});},
  (e:any)=>{e.history.records.push({...e.history.records[0],id:'duplicate invocation'});},
 ]){const e=structuredClone(old);mutate(e);assert.equal(adapter.beginDotDraftReview(e).reason,'prior_history_unproven');}
 const oldReady=adapter.beginDotDraftReview(old);assert.equal(oldReady.state,'sample_ready');
 const wrongRequest=actual({nonSensitive:true,excerpts:['different request']},native,iso(Date.now()));
 assert.equal(adapter.finishDotDraftReview(oldReady.session,wrongRequest).reason,'native_invocation_unverified');
 assert.equal(adapter.finishDotDraftReview(oldReady.session,actual(oldReady.sample.request,native,iso(Date.now()))).reason,'unknown_or_consumed_session');
 const differentAfterFailure=structuredClone(old);differentAfterFailure.candidateHtml=html(target,'新規の別判断です。'.repeat(200));differentAfterFailure.candidateSource='different';differentAfterFailure.renderProof.candidate={sourceSha:h('different'),fullSha:triage.finalDraftSample(target,origin,differentAfterFailure.candidateHtml,v2).fullSha,renderedHtmlSha:h(differentAfterFailure.candidateHtml)};
 assert.equal(adapter.beginDotDraftReview(differentAfterFailure).reason,'native_run_stopped');
 console.log('Dot worker adapter fixture: dormant default, reviewed cohort actual scoped native admission, source/repo/task/owner/renderer/history and actual native witness, retained same-run receipts, no repeat PASS');
}

async function main(){
 const production=await import('./editorial-draft-coordinator.js');
 // Fresh synthetic module graph; only the test process's reviewed config
 // literal is substituted. No production export, env override or file write.
 const mod:any=await import('node:module'),paths=[
  'scripts/editorial-draft-coordinator.ts','scripts/editorial-draft-worklist-cli.ts','scripts/seo-generated-page-evidence.ts','scripts/seo-anchor-evidence.ts',
  'packages/commands/src/editorial-draft-worklist.ts','packages/commands/src/editorial-resume-evidence.ts','packages/commands/src/editorial-public-triage.ts','packages/commands/src/editorial-repair-queue.ts','packages/commands/src/editorial-recheck-hints.ts','packages/commands/src/editorial-signed-public-observation.ts','packages/commands/src/editorial-signed-public-render.ts','packages/commands/src/editorial-legacy-public-observation.ts',
  'packages/commands/src/editorial-public-canonical.ts','packages/commands/src/editorial-job-profile.ts','packages/commands/src/seo-task-refusal.ts','packages/commands/src/seo-descendant-publication.ts','packages/commands/src/editorial-sample-policy.ts',
  'packages/commands/src/editorial-staged-prefix.ts','packages/commands/src/editorial-sample-policy-cohort.ts','packages/commands/src/seo-planning-digest-capacity.ts'];
 const files:Record<string,string>=Object.fromEntries(paths.map(p=>[p,readFileSync(new URL('../'+p,import.meta.url),'utf8')]));
 const cohortPath='packages/commands/src/editorial-sample-policy-cohort.ts',needle='const COHORT:readonly EditorialSampleCohortEntry[]=Object.freeze([]);';
 if(files[cohortPath].split(needle).length!==2)throw Error('Fixture expected dormant reviewed cohort; never patch active configuration');
 files[cohortPath]=files[cohortPath].replace(needle,'const COHORT:readonly EditorialSampleCohortEntry[]=Object.freeze('+JSON.stringify([fixtureCohort])+');');
 const root='file:///__dot_cohort_fixture__/',freshRoot='file:///__dot_cohort_restart_fixture__/';
 const hook=mod.registerHooks({resolve(s:string,c:any,next:any){
  for(const r of [root,freshRoot]){const u=s.startsWith(r)?s:s.startsWith('.')&&c.parentURL?.startsWith(r)?new URL(s,c.parentURL).href.replace(/\.js$/,'.ts'):'';
    if(u.startsWith(r)&&Object.hasOwn(files,u.slice(r.length)))return {url:u,shortCircuit:true};}
  if([root,freshRoot].some(r=>c.parentURL?.startsWith(r)))return next(s,{...c,parentURL:import.meta.url});
  return next(s,c);
 },load(u:string,c:any,next:any){
  for(const r of [root,freshRoot])if(u.startsWith(r))return {format:'module',source:mod.stripTypeScriptTypes(files[u.slice(r.length)],{mode:'transform'}),shortCircuit:true};
  return next(u,c);
 }});
 try{
  const [adapter,helper,triage,fresh]=await Promise.all([import(root+'scripts/editorial-draft-coordinator.ts'),import(root+cohortPath),import(root+'packages/commands/src/editorial-public-triage.ts'),import(freshRoot+'scripts/editorial-draft-coordinator.ts')]);
  runCoordinatorFixtures(adapter,helper,triage,production,fresh);
 }finally{hook.deregister();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();
