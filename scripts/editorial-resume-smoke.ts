// Synthetic-only, no connectors, no private article/Task/evidence, no I/O writes.
import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,sign} from 'node:crypto';
import {PUBLIC_CLEF_RECEIPT_VERSION,PUBLIC_CLEF_RECEIPT_ISSUER,PUBLIC_CLEF_MODEL,PUBLIC_CLEF_RUBRIC,PUBLIC_CLEF_KEYS_ENV,signedPublicCanonicalJson,signedProviderPayload,signedPublicSha} from '../packages/commands/src/editorial-signed-public-observation.js';
import {runDraftWorklist,runResumedDraftWorklist,preflightResumedDraftWorklist} from './editorial-draft-worklist-cli.js';
import {replayArchivedOrdinaryUnmet,currentResumedEditingSample,editingWorkReceipt} from '../packages/commands/src/editorial-draft-worklist.js';
import {verifyHistoricalResumeEvidence,ownedScope} from '../packages/commands/src/editorial-resume-evidence.js';
import {verifyGeneratedPage} from './seo-generated-page-evidence.js';
import {prepareDirectReceipt,prepareResumedDirectReceipt,prepareResumedPassHistory,preflightFreshDelivery} from './seo-direct-receipt-plan.mjs';
const now=Date.now(),ts=(offset:number)=>new Date(now+offset).toISOString(),sha=(s:string)=>createHash('sha256').update(s).digest('hex');
const blob=(s:string)=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');
const origin='https://fixture.antonbase.com',url=origin+'/articles/resume-unit/',repo='fixture-owner/fixture-repo',siteId='fixture-site',id='synthetic-resume-task',articleId='synthetic-article';
const actor='synthetic-fixture-worker',path='content/synthetic.md',baseSha='a'.repeat(40),original='Original synthetic publication text only. '.repeat(110).trim();
const source={siteId,repository:repo,canonicalUrl:url,origin,path,baseSha,blobSha:blob(original),sourceBytes:original,publicFullSha:sha(original),publicExcerptSha:sha(original),publicSamplePolicyVersion:'full-article-if-fits-v3' as const,bodyExtractorVersion:null,publicSourceConfirmed:true as const};
const row={url,valueRisk:.3,claimRisk:.14,observedAt:ts(-1000000),fullSha:source.publicFullSha,excerptSha:source.publicExcerptSha};
const observation={observedAt:row.observedAt,excerptSha:row.excerptSha,sourceFullSha:row.fullSha,sourceRevision:baseSha};
const env=(request:any,response:any,receivedAt:string)=>({request,rawResponse:{content:[{type:'text',text:JSON.stringify(response)}],structuredContent:response,isError:false},receivedAt});
const sync=(e:any)=>e.rawResponse.content[0].text=JSON.stringify(e.rawResponse.structuredContent);
const initial:any={id,siteId,repo,taskType:'revise',targetUrls:[url],articleIds:[articleId],acceptanceChecks:[],dedupeKey:'synthetic-only',status:'ready',revision:1,
  executionClaim:null,gitOperationCheckpoint:null,gitOperationCheckpointRequired:true,deliveryHandoff:{state:'none',branch:null,headSha:null,baseSha:null,prNumber:null,prUrl:null,handedOffAt:null,updatedAt:null,lastError:'',validationSummary:''},
  deploymentVerification:{status:'pending',checkedAt:null,deployedCommitSha:null,productionUrl:url,detail:'fixture only'},
  resultCommitSha:null,completedAt:null,createdAt:ts(-900000),updatedAt:ts(-900000),history:[{event:'ready',actor,detail:'Evidence-backed SEO task recorded in Sites Operator for later implementation; no GitHub Issue required.',at:ts(-900000)}],
  title:'Synthetic',rationale:'Synthetic test only',evidence:['Synthetic fixture only'],priority:'high',createdBy:actor};
const create=env(Object.fromEntries(['id','siteId','repo','taskType','targetUrls','articleIds','acceptanceChecks','dedupeKey','title','rationale','evidence','priority','createdBy'].map(k=>[k,initial[k]])),initial,ts(-899000));
const claim=(before:any,runId:string,offset:number)=>{
 const at=ts(offset),expiresAt=ts(offset+120*60000),{runId:_priorAudit,...durable}=before,t={...durable,auditRunId:'fixture-claim-audit-'+runId,recoveryRequired:false,status:'in_progress',revision:before.revision+1,updatedAt:at,
 executionClaim:{runId,actor,claimedAt:at,heartbeatAt:at,expiresAt},history:[...before.history,{event:'worker_claimed',actor,at,detail:'Claimed execution with ephemeral run '+runId+'; lease expires '+expiresAt+'.'}]};
 return env({id,expectedRevision:before.revision,actor,runId,leaseMinutes:120},t,ts(offset+100));
};
const oldClaim=claim(initial,'fixture-only-old-run',-890000);
const inputFor=(task:any,body:string,prior:any[])=>{
 const candidateBytes='Synthetic immutable source for '+body,version={siteId,taskId:id,canonicalUrl:url,origin,revision:blob(candidateBytes),workerRun:task.executionClaim.runId};
 const input:any={version,source:observation,basis:'source_text',nonSensitive:true,finalText:body,sourceProof:{version,completeInPublicationOrder:true,publicArticleConfirmed:true,rawTextSha:sha(body),fullSha:sha(body)},
 currentTask:task,expectedTaskRevision:task.revision,workerActor:actor,normalReviewSource:row,normalPriorAttempts:prior};
 return {input,candidate:{version,rawArtifactSha:sha(body),sourcePath:path,sourceBytes:candidateBytes,artifactConfirmedFromSource:true}};
};
const body=(n:number)=>('Synthetic distinct candidate number '+n+' for local tests only. ').repeat(100).trim();
const nativeResponse=(request:any,valueRisk:number)=>({mode:'advisory',model:'@cf/cloudflare/clef-flash',advisoryOnly:true,cached:false,inputTokens:100,estimatedNeurons:100*3455/1000000,check:'editorial_quality_check',rubricVersion:'reader-value-v3',primaryRisk:'valueRisk',...(request.samplePolicyVersion?{samplePolicyVersion:request.samplePolicyVersion}:{}),results:[{valueRisk,claimRisk:.1}]});
const missed=(input:any,output:any,offset:number,ready:boolean,response:any=nativeResponse(output.request,.27))=>{
 const native=env(output.request,response,ts(offset)),recordInput={...input,request:output.request,response};
 const old=input.currentTask,event={actor,event:'editorial_review_unmet',detail:'Synthetic unmet receipt only'},at=ts(offset+1000);
 const {auditRunId:_claimAudit,recoveryRequired:_recovery,runId:_priorAudit,...durable}=old;
 const t={...durable,runId:'fixture-update-audit-'+offset,revision:old.revision+1,status:ready?'ready':'in_progress',updatedAt:at,
    executionClaim:ready?null:{...old.executionClaim,heartbeatAt:at,expiresAt:ts(offset+1000+120*60000)},history:[...old.history,{...event,at}]};
 const cas=env({id,expectedRevision:old.revision,claimRunId:old.executionClaim.runId,appendHistory:event,...(ready?{status:'ready'}:{})},t,ts(offset+1100));
 return {sampleInput:input,sampleOutput:output,native,recordInput,recordOutput:{state:'needs_rewrite_or_review',reason:'matching_work_threshold_not_verified'},recordReceivedAt:ts(offset+100),cas};
};
const first=inputFor(oldClaim.rawResponse.structuredContent,body(1),[]),oldSample:any=runDraftWorklist('sample',first.input);
assert.ok(oldSample.request);
const oldAttempt=missed(first.input,oldSample,-880000,true);
assert.deepEqual(runDraftWorklist('record',oldAttempt.recordInput),oldAttempt.recordOutput);
const oldSettled=oldAttempt.cas.rawResponse.structuredContent;
const snapshot=(rows:any[],offset:number)=>({version:'verified-site-task-snapshot-v1',siteId,repository:repo,sourceCapturedAt:ts(-950000),taskReadTime:ts(offset),taskCount:rows.length,purpose:'task_list_projection_only',rows});
const scope=(rows:any[],offset:number)=>({snapshot:snapshot(rows,offset),knownOwnedPaths:[],ownershipScopeInspected:true,pathAndIdentityProofComplete:true,registryConfirmed:true,noConflictingRefOrPr:true,exactCurrentInventoryObserved:true});
const own={taskId:id,status:'ready',targetUrls:[url],articleIds:[articleId],targetScope:'same_origin',recordedRefusal:false,priorDenialOrReview:false,priorOperationUnresolved:true,checkpoint:{state:'none'},claimState:'none',handoffState:'none',heldTargets:true,protectedScope:true,requiresPathProof:true,requiresIdentityProof:true};
 // A persisted verified Pages alias remains protected, with both original
 // source and canonical identity. It never owns a resumed candidate;
 // a separate ordinary row may proceed only after the same complete path
 // and identity proof already required by this trusted consumer.
 {
   const candidate={id,targetUrls:[url],articleIds:[articleId]};
   const priorPath='content/prior.md',old='https://fixture-repo.pages.dev/articles/prior/',mapped=origin+'/articles/prior/';
   const alias={...own,taskId:'old-bound-alias',status:'completed',targetUrls:[mapped],legacySourceTargets:[old],articleIds:[],
     targetScope:'verified_bound_legacy_alias_hold',checkpoint:{state:'recorded',phase:'handed_off',paths:[priorPath]},handoffState:'merged'};
   const proof=(r:any,knownOwnedPaths=[priorPath])=>({...scope([own,r],-1000),knownOwnedPaths});
   const accept=(r:any,knownOwnedPaths=[priorPath])=>ownedScope(source,candidate,proof(r,knownOwnedPaths),true,now);
   assert.equal(ownedScope(source,candidate,scope([own],-1000),true,now),true);
   assert.equal(accept(alias),true);
   assert.equal(accept({...alias,articleIds:['another-article']}),true);
   // A prior alias with no checkpoint may use the exact same shared source
   // as this candidate. An unrelated globally listed path cannot resolve it.
   assert.equal(accept({...alias,checkpoint:{state:'none'}},['content/unrelated.md']),false);
   assert.equal(accept({...alias,checkpoint:{state:'none'},articleIds:['different-id']},[priorPath]),false);
   const pair={...alias,targetUrls:[mapped,origin+'/articles/another/'],legacySourceTargets:[old,'https://fixture-repo.pages.dev/articles/another/']};
   assert.equal(accept(pair),true);
   assert.equal(ownedScope(source,candidate,{...scope([alias],-1000),knownOwnedPaths:[priorPath]},false,now),true);
   for(const r of [
     {...alias,taskId:id},{...alias,status:'ready'},{...alias,recordedRefusal:true},{...alias,priorDenialOrReview:true},
     ...['priorOperationUnresolved','heldTargets','protectedScope','requiresPathProof','requiresIdentityProof'].map(k=>({...alias,[k]:false})),
     {...alias,claimState:'unknown'},{...alias,handoffState:'unknown'},{...alias,checkpoint:{state:'unknown'}},
     {...alias,checkpoint:{state:'recorded',phase:'review_required',paths:[priorPath]}},
     {...alias,checkpoint:{state:'recorded',phase:'handed_off',paths:[path]}},
     {...alias,checkpoint:{state:'recorded',phase:'handed_off',paths:['content/unproved.md']}},
     {...alias,targetUrls:[url],legacySourceTargets:['https://fixture-repo.pages.dev/articles/resume-unit/']},
     {...alias,articleIds:[articleId]},
     {...alias,legacySourceTargets:[]},{...alias,legacySourceTargets:[mapped]},
     {...alias,legacySourceTargets:['https://unknown.example.invalid/articles/prior/']},
     {...alias,legacySourceTargets:['https://fixture-repo.pages.dev/articles/different/']},
     {...alias,legacySourceTargets:['https://fixture-repo.pages.dev/articles/prior/?']},
     {...alias,legacySourceTargets:['https://fixture-repo.pages.dev/articles/%70rior/'],targetUrls:[origin+'/articles/%70rior/']},
     {...pair,legacySourceTargets:[old,'https://other-project.pages.dev/articles/another/']},
     {...alias,targetUrls:[mapped,mapped.replace(/\/$/,'')],legacySourceTargets:[old,old.replace(/\/$/,'')]},
     {...alias,targetScope:'same_origin'},{...alias,targetScope:'verified_live_legacy_alias_hold'},
     {...alias,extra:'not an ownership projection'}
   ])assert.equal(accept(r),false);
   assert.equal(accept(alias,[]),false);
   assert.equal(accept(alias,['content/different.md']),false);
   assert.equal(accept(alias,[path,priorPath]),false);
   assert.equal(ownedScope(source,candidate,{...proof(alias),pathAndIdentityProofComplete:false},true,now),false);
   assert.equal(ownedScope(source,candidate,{...proof(alias),noConflictingRefOrPr:false},true,now),false);
   console.log('Bound legacy ownership: unique canonical/source mapping, protected other row only, ordinary path/identity proof unchanged.');
 }

const archive:any={initialReady:create,claim:oldClaim,attempts:[oldAttempt],source,ownerScope:scope([],-910000)};
const replay=(i:any,at:number,n:number)=>replayArchivedOrdinaryUnmet(i,at,n,verifyGeneratedPage);
assert.equal(verifyHistoricalResumeEvidence(archive,replay),true);
const archiveActive=missed(first.input,oldSample,-880000,false);
archiveActive.cas.request.status='in_progress';
const archivedTask=archiveActive.cas.rawResponse.structuredContent,releaseAt=ts(-870000),releaseEvent={actor,event:'ready',detail:'Synthetic settled separate release'};
const separateReady={...archivedTask,status:'ready',revision:archivedTask.revision+1,updatedAt:releaseAt,executionClaim:null,history:[...archivedTask.history,{...releaseEvent,at:releaseAt}]};
const release=env({id,expectedRevision:archivedTask.revision,claimRunId:archivedTask.executionClaim.runId,status:'ready',appendHistory:releaseEvent},separateReady,ts(-869900));
assert.equal(verifyHistoricalResumeEvidence({...archive,attempts:[archiveActive],release},replay),true);
// Real renderer contract is reused, not substituted by a fabricated source-text sample.
const renderedInput:any={...first.input,basis:'rendered_html',finalHtml:'<!doctype html><html><head><link rel="canonical" href="'+url+'"></head><body><article><p>'+body(1)+'</p></article></body></html>'};
delete renderedInput.finalText;delete renderedInput.sourceProof;
const renderedSample:any=runDraftWorklist('sample',renderedInput);assert.ok(renderedSample.request);
assert.equal(verifyHistoricalResumeEvidence({...archive,attempts:[missed(renderedInput,renderedSample,-880000,true)]},replay),true);
// Archive V1 output is a checked request summary, never a Sample/receipt.
const v1Input:any={...renderedInput,finalHtml:'<!doctype html><html><head><link rel="canonical" href="'+url+'"></head><body><article><p>'+body(1).repeat(10)+'</p></article></body></html>'};
const v1Sample:any=runDraftWorklist('sample',v1Input);assert.equal(v1Sample.candidateSamplePolicyVersion,'bounded-excerpt-v1');
const v1Miss=missed(v1Input,v1Sample,-880000,true),v1Replay:any=replayArchivedOrdinaryUnmet(v1Miss.recordInput,Date.parse(v1Miss.native.receivedAt),0,verifyGeneratedPage);
assert.ok(v1Replay?.proof);assert.equal(v1Replay.sample,undefined);assert.equal(v1Replay.proof.excerpt,undefined);assert.equal(v1Replay.proof.fullSha,undefined);assert.equal(v1Replay.proof.candidateSamplePolicyVersion,undefined);
const unauthorizedPositive=nativeResponse(v1Sample.request,.1);
assert.equal(editingWorkReceipt({version:v1Input.version,source:v1Input.source,sample:v1Replay.proof,request:v1Sample.request,response:unauthorizedPositive}),null);
const legacyDispatch:any=runDraftWorklist('dispatch',{siteId,active:[row],current:[{...v1Input,state:'awaiting_release',review:v1Replay.proof,request:v1Sample.request,response:unauthorizedPositive}]});
assert.equal(legacyDispatch.counts.passedAwaitingRelease,0);
const coherent=structuredClone(archive);
const future=ts(1000);
const changeFirstHistory=(t:any)=>{t.history[0].at=future;};
changeFirstHistory(coherent.initialReady.rawResponse.structuredContent);sync(coherent.initialReady);
changeFirstHistory(coherent.claim.rawResponse.structuredContent);sync(coherent.claim);
changeFirstHistory(coherent.attempts[0].sampleInput.currentTask);changeFirstHistory(coherent.attempts[0].recordInput.currentTask);
changeFirstHistory(coherent.attempts[0].cas.rawResponse.structuredContent);sync(coherent.attempts[0].cas);
assert.equal(verifyHistoricalResumeEvidence(coherent,replay),false);
const archivedBad=[
 (x:any)=>delete x.claim.receivedAt,(x:any)=>delete x.attempts[0].native.receivedAt,(x:any)=>delete x.attempts[0].cas.receivedAt,
 (x:any)=>x.attempts[0].native.receivedAt=ts(-890500),(x:any)=>x.attempts[0].native.rawResponse.content[0].text='{}',
 (x:any)=>{x.attempts[0].native.rawResponse.structuredContent.cached=true;sync(x.attempts[0].native);},
 (x:any)=>x.attempts[0].recordInput.response.results[0].valueRisk=.1,
 (x:any)=>x.attempts[0].sampleOutput.fullSha='f'.repeat(64),(x:any)=>x.attempts[0].sampleOutput.extra='unknown',
 (x:any)=>{x.initialReady.rawResponse.structuredContent.history[0].at=ts(1000);sync(x.initialReady);},(x:any)=>x.attempts[0].recordReceivedAt=ts(-910000),
 (x:any)=>x.source.sourceBytes+='mutated',(x:any)=>x.ownerScope.pathAndIdentityProofComplete=false,
 (x:any)=>{x.attempts[0].cas.rawResponse.structuredContent.gitOperationCheckpoint={phase:'refused'};sync(x.attempts[0].cas);},
 (x:any)=>{x.attempts[0].cas.rawResponse.structuredContent.history.at(-1).event='authorization_denied';sync(x.attempts[0].cas);},
 (x:any)=>x.attempts[0].cas.request.expectedRevision=1,
 (x:any)=>x.attempts.push(structuredClone(x.attempts[0]))
];
for(const change of archivedBad){const x=structuredClone(archive);change(x);assert.equal(verifyHistoricalResumeEvidence(x,replay),false);}
const newClaim=claim(oldSettled,'fixture-only-new-run',-45000);
const lastPrior={fullSha:oldSample.fullSha,excerptSha:oldSample.excerptSha,request:oldAttempt.native.request,response:oldAttempt.native.rawResponse.structuredContent};
const next=inputFor(newClaim.rawResponse.structuredContent,body(2),[lastPrior]);
const baseEvidence:any={historical:archive,live:{ready:env({id},oldSettled,ts(-46000)),claim:newClaim,attempts:[],source,sourceReceivedAt:ts(-49000),ownerScope:scope([own],-48000),
 publicArtifact:{url,status:200,inventoryCanonicalMatch:true,contentType:'text/html; charset=utf-8',xRobots:null,rawHtml:'<!doctype html><html><head><link rel="canonical" href="'+url+'"></head><body><article><p>'+original+'</p></article></body></html>',rawSha:sha('<!doctype html><html><head><link rel="canonical" href="'+url+'"></head><body><article><p>'+original+'</p></article></body></html>'),receivedAt:ts(-48500)},
 optimization:env({siteId,targetUrl:url},{site:{id:siteId,repository:repo,productionUrl:origin+'/',status:'active'},articleId,targetUrl:url.replace(/\/$/,''),scope:'article',articleTrackingAvailable:true,changeAllowed:true,activeOptimization:null,cooldownUntil:null},ts(-47500)),actualAuthorizedRunner:actor,noPriorDenialOrUncertainWrite:true,newValueEvidence:'Synthetic-only distinct user decision test',independentQaConfirmed:true,candidate:next.candidate}};
assert.equal(preflightResumedDraftWorklist(archive,baseEvidence.live).state,'resume_claim_proposal_only');
assert.equal(preflightResumedDraftWorklist(archive,{...baseEvidence.live,sourceReceivedAt:ts(-900000)}).state,'needs_rewrite_or_review');
const resumed:any=runResumedDraftWorklist('sample',next.input,baseEvidence);assert.ok(resumed.request);

// Two released formal signed misses, then a genuinely different third run.
// Reuse previous live preflight as archived cycle; no new provider or Task writes.
{
 const {privateKey,publicKey}=generateKeyPairSync('ed25519'),keyBytes=publicKey.export({format:'der',type:'spki'}),keyId=signedPublicSha(keyBytes);
 const priorEnv=process.env[PUBLIC_CLEF_KEYS_ENV];
 process.env[PUBLIC_CLEF_KEYS_ENV]=JSON.stringify({[keyId]:keyBytes.toString('base64')});
 try{
  const actual=(task:any,n:number,prior:any[])=>{
   const x=inputFor(task,body(n),prior),i=x.input;
   const finalHtml='<!doctype html><html><head><link rel="canonical" href="'+url+'"></head><body><article><p>'+body(n)+'</p></article></body></html>';
   delete i.finalText;delete i.sourceProof;
   Object.assign(i,{basis:'rendered_html',finalHtml,requestPublicReceipt:true});
   return {...x,candidate:{...x.candidate,rawArtifactSha:sha(finalHtml)}};
  };
  const signedResponse=(sample:any,risk:number,offset:number)=>{
   const r=sample.request,policy=sample.candidateSamplePolicyVersion,base=nativeResponse(r,risk),ctx=r.receiptContext;
   assert.ok(ctx&&policy==='full-article-if-fits-v3');
   const identity={version:PUBLIC_CLEF_RECEIPT_VERSION,issuer:PUBLIC_CLEF_RECEIPT_ISSUER,model:PUBLIC_CLEF_MODEL,rubricVersion:PUBLIC_CLEF_RUBRIC,
    samplePolicyVersion:policy,siteId:ctx.siteId,repository:ctx.repository,canonicalUrl:ctx.canonicalUrl,fullSha:sample.fullSha,excerptSha:sample.excerptSha,bodyExtractorVersion:ctx.bodyExtractorVersion};
   const standard={nonSensitive:true,excerpts:r.excerpts,samplePolicyVersion:policy};
   const payload={...identity,receiptId:signedPublicSha(signedPublicCanonicalJson(identity)),scoredAt:ts(offset-1),cached:false,inputTokens:base.inputTokens,estimatedNeurons:base.estimatedNeurons,valueRisk:risk,claimRisk:.1,
    standardRequestSha:signedPublicSha(JSON.stringify(standard)),standardResponseSha:signedPublicSha(JSON.stringify(base)),providerRequestSha:signedPublicSha(JSON.stringify(signedProviderPayload(standard.excerpts))),
    providerResponseJsonSha:sha('synthetic result'),portalArgumentsSha:sha(JSON.stringify(r))};
   return {...base,publicReceipt:{payload,keyId,signature:sign(null,Buffer.from(signedPublicCanonicalJson(payload)),privateKey).toString('base64url')}};
  };
  const signedFirst=actual(oldClaim.rawResponse.structuredContent,101,[]),fSample:any=runDraftWorklist('sample',signedFirst.input);
  const fMiss=missed(signedFirst.input,fSample,-880000,true,signedResponse(fSample,.27,-880000));
  assert.deepEqual(runDraftWorklist('record',fMiss.recordInput),fMiss.recordOutput);
  const fArchive={...archive,attempts:[fMiss]},fReady=fMiss.cas.rawResponse.structuredContent;
  const journal=(x:any)=>({fullSha:x.sampleOutput.fullSha,excerptSha:x.sampleOutput.excerptSha,request:x.native.request,response:x.native.rawResponse.structuredContent});
  const fPrior=[journal(fMiss)];
  // Use fresh claim windows for two independent historical submissions. The
  // first original lease may still have had time left when explicitly released.
  const sClaim=claim(fReady,'fixture-second-signed-run',-45000),sEdit=actual(sClaim.rawResponse.structuredContent,102,fPrior);
  const sLive={...baseEvidence.live,ready:env({id},fReady,ts(-46000)),claim:sClaim,candidate:sEdit.candidate};
  const sEvidence={historical:fArchive,live:sLive};
  const sSample:any=runResumedDraftWorklist('sample',sEdit.input,sEvidence);assert.ok(sSample.request);
  const sMiss=missed(sEdit.input,sSample,-40000,true,signedResponse(sSample,.27,-40000));
  const sReady=sMiss.cas.rawResponse.structuredContent;
  const {source:_source,candidate:_candidate,...previousLive}=sLive;
  const chain={...fArchive,settledCycles:[{...previousLive,attempts:[sMiss]}]};
  assert.equal(verifyHistoricalResumeEvidence(chain,replay),true);
  const tClaim=claim(sReady,'fixture-third-signed-run',-15000),tEdit=actual(tClaim.rawResponse.structuredContent,103,[...fPrior,journal(sMiss)]);
  const tLive={...baseEvidence.live,ready:env({id},sReady,ts(-16000)),claim:tClaim,sourceReceivedAt:ts(-19000),ownerScope:scope([own],-18000),
   publicArtifact:{...baseEvidence.live.publicArtifact,receivedAt:ts(-18500)},optimization:{...baseEvidence.live.optimization,receivedAt:ts(-17500)},candidate:tEdit.candidate};
  const tEvidence={historical:chain,live:tLive};
  assert.equal(preflightResumedDraftWorklist(chain,tLive).state,'resume_claim_proposal_only');
  const tSample:any=runResumedDraftWorklist('sample',tEdit.input,tEvidence);assert.ok(tSample.request);
  const tResponse=signedResponse(tSample,.149,-10000),tRecord={...tEdit.input,request:tSample.request,response:tResponse};
  tEvidence.live.candidate={...tEdit.candidate,native:env(tSample.request,tResponse,ts(-10000))};
  assert.equal((runResumedDraftWorklist('record',tRecord,tEvidence) as any).state,'editorial_pass_pending_release');
  assert.equal((runResumedDraftWorklist('dispatch',tRecord,tEvidence) as any).state,'resume_release_proposal_only');
  const passNote=await prepareResumedPassHistory({reviewInput:tRecord,evidence:tEvidence});
  assert.equal(passNote.appendHistory.event,'draft_editorial_pass_pending_release');
  const start=await prepareResumedDirectReceipt({task:tEdit.input.currentTask,claimRunId:tClaim.request.runId,stage:'started',reviewInput:tRecord,evidence:tEvidence,stageProofs:[],
    observed:{noPriorDenialOrUncertainWrite:true,baseSha,paths:[path],transport:'prepared',verifiedCandidateBlobSha:tEdit.input.version.revision,note:'Multi-cycle synthetic pre-Git start proof only'}});
  assert.equal(start.gitOperationCheckpoint.phase,'started');
  assert.equal(start.gitOperationCheckpoint.headSha,null);
  const repeat=actual(tClaim.rawResponse.structuredContent,101,[...fPrior,journal(sMiss)]);
  assert.equal((runResumedDraftWorklist('sample',repeat.input,{...tEvidence,live:{...tEvidence.live,candidate:repeat.candidate}}) as any).request,undefined);
  for(const change of [
    (x:any)=>x.historical.settledCycles=[],
    (x:any)=>delete x.historical.settledCycles[0].claim.receivedAt,
    (x:any)=>x.historical.settledCycles[0].claim.request.runId=oldClaim.request.runId,
    (x:any)=>x.historical.settledCycles[0].ownerScope.snapshot.rows[0].recordedRefusal=true,
    (x:any)=>{const a=x.historical.settledCycles[0].attempts[0];a.cas.rawResponse.structuredContent.gitOperationCheckpoint={phase:'started'};sync(a.cas);},
    (x:any)=>{const a=x.historical.settledCycles[0].attempts[0];a.native.rawResponse.structuredContent.publicReceipt.signature='A'.repeat(86);sync(a.native);},
    (x:any)=>x.historical.settledCycles[0].attempts[0].native.receivedAt=ts(-880000),
    (x:any)=>x.historical.settledCycles.push(x.historical.settledCycles[0]),
    (x:any)=>x.live.candidate.sourceBytes+='tampered',
  ]){
   const bad=structuredClone(tEvidence);change(bad);
   assert.equal((runResumedDraftWorklist('sample',tEdit.input,bad) as any).request,undefined);
  }
  console.log('Two genuinely settled signed misses -> third distinct formal pass proposal; no replay, missing receipt, refusal, CP, owner or chronology relaxation.');
 }finally{
  if(priorEnv===undefined)delete process.env[PUBLIC_CLEF_KEYS_ENV];else process.env[PUBLIC_CLEF_KEYS_ENV]=priorEnv;
 }
}
const unchanged=inputFor(newClaim.rawResponse.structuredContent,original,[lastPrior]),unchangedEvidence=structuredClone(baseEvidence);unchangedEvidence.live.candidate=unchanged.candidate;
assert.equal((runResumedDraftWorklist('sample',unchanged.input,unchangedEvidence) as any).request,undefined);
assert.equal((runDraftWorklist('sample',next.input) as any).request,undefined); // old single-claim gate unchanged
assert.throws(()=>runDraftWorklist('resume',next.input));
assert.equal(preflightFreshDelivery({task:oldSettled,observed:{authorizedRunnerObserved:true,noPriorDenialOrUncertainWrite:true}}).status,'blocked');
const liveBad=[
 (x:any)=>delete x.live.claim,(x:any)=>delete x.live.ready.receivedAt,(x:any)=>delete x.live.claim.receivedAt,
 (x:any)=>x.live.claim.request.runId=oldClaim.request.runId,(x:any)=>x.live.source.baseSha='f'.repeat(40),
 (x:any)=>x.live.sourceReceivedAt=ts(-900000),(x:any)=>x.live.ownerScope.snapshot.taskReadTime=ts(-900000),
 (x:any)=>x.live.ownerScope.knownOwnedPaths=[path],(x:any)=>x.live.ownerScope.knownOwnedPaths=['content'],
 (x:any)=>x.live.ownerScope.snapshot.rows[0].recordedRefusal=true,(x:any)=>x.live.ownerScope.snapshot.rows[0].checkpoint={state:'unknown'},
 (x:any)=>{x.live.ownerScope.snapshot.rows.push({...own,taskId:'other',targetUrls:[url.replace(/\/$/,'')]});x.live.ownerScope.snapshot.taskCount++;},
 (x:any)=>{x.live.optimization.rawResponse.structuredContent.changeAllowed=false;sync(x.live.optimization);},
 (x:any)=>{x.live.optimization.rawResponse.structuredContent.cooldownUntil=ts(1000);sync(x.live.optimization);},
 (x:any)=>{x.live.optimization.rawResponse.structuredContent.site.repository='other/repo';sync(x.live.optimization);},
 (x:any)=>{x.live.optimization.rawResponse.structuredContent.site.status='paused';sync(x.live.optimization);},
 (x:any)=>{x.live.optimization.rawResponse.structuredContent.targetUrl=url+'?private=true';sync(x.live.optimization);},
 (x:any)=>{x.live.optimization.rawResponse.structuredContent.targetUrl=url.replace('https://','https://user:pass@');sync(x.live.optimization);},
 (x:any)=>{x.live.optimization.rawResponse.structuredContent.targetUrl=url+'#other';sync(x.live.optimization);},
 (x:any)=>{x.live.publicArtifact.rawHtml+='tampered';},(x:any)=>x.live.publicArtifact.xRobots='noindex',
 (x:any)=>delete x.live.publicArtifact.xRobots,(x:any)=>x.live.publicArtifact.inventoryCanonicalMatch=false,(x:any)=>x.live.publicArtifact.status=302,(x:any)=>x.live.publicArtifact.url='https://foreign.test/x/',
 (x:any)=>{x.live.publicArtifact.rawHtml=x.live.publicArtifact.rawHtml.replace(url,'https://other.antonbase.com/x/');x.live.publicArtifact.rawSha=sha(x.live.publicArtifact.rawHtml);},
 (x:any)=>{x.live.publicArtifact.rawHtml=x.live.publicArtifact.rawHtml.replace('</head>','<meta name="robots" content="noindex"></head>');x.live.publicArtifact.rawSha=sha(x.live.publicArtifact.rawHtml);},
 ...['<meta name=robots content=noindex>','<meta name="googlebot" content="noindex">','<meta name="robots" content="none">','<meta name="GoogleBot-News" content="follow,NO&#73;NDEX">','<meta name=bingbot content=none>','<meta http-equiv="X-Robots-Tag" content="noindex">'].map(meta=>(x:any)=>{x.live.publicArtifact.rawHtml=x.live.publicArtifact.rawHtml.replace('</head>',meta+'</head>');x.live.publicArtifact.rawSha=sha(x.live.publicArtifact.rawHtml);}),
 (x:any)=>x.live.publicArtifact.receivedAt=ts(-900000),
 (x:any)=>x.live.ownerScope.snapshot.taskReadTime=ts(-1000),
 (x:any)=>x.live.optimization.receivedAt=ts(-900000),(x:any)=>x.live.optimization.receivedAt=ts(-1000),
 (x:any)=>x.live.ownerScope.snapshot.rows[0].articleIds=['mismatched'],
 (x:any)=>delete x.live.optimization.receivedAt,(x:any)=>x.live.independentQaConfirmed=false,(x:any)=>x.live.candidate.sourceBytes+='changed',
 (x:any)=>x.live.candidate.artifactConfirmedFromSource=false,(x:any)=>x.live.noPriorDenialOrUncertainWrite=false,
 (x:any)=>x.live.newValueEvidence='',(x:any)=>x.live.claim.rawResponse.structuredContent.executionClaim.expiresAt=ts(-1)
];
for(const change of liveBad){const x=structuredClone(baseEvidence);change(x);assert.equal((runResumedDraftWorklist('sample',next.input,x) as any).request,undefined);}
const miss=missed(next.input,resumed,-40000,false);
const missEvidence=structuredClone(baseEvidence);missEvidence.live.candidate.native=miss.native;
assert.deepEqual(runResumedDraftWorklist('record',miss.recordInput,missEvidence),miss.recordOutput);
const pending=miss.cas.rawResponse.structuredContent;
const thirdPrior=[lastPrior,{fullSha:resumed.fullSha,excerptSha:resumed.excerptSha,request:miss.native.request,response:miss.native.rawResponse.structuredContent}];
const third=inputFor(pending,body(3),thirdPrior);
const e=structuredClone(baseEvidence);e.live.attempts=[miss];e.live.candidate=third.candidate;
const sample:any=runResumedDraftWorklist('sample',third.input,e);assert.ok(sample.request);
const badLease=structuredClone(e);badLease.live.attempts[0].cas.rawResponse.structuredContent.executionClaim.expiresAt=ts(179*60000);sync(badLease.live.attempts[0].cas);
assert.equal((runResumedDraftWorklist('sample',third.input,badLease) as any).request,undefined);
const passResponse=nativeResponse(sample.request,.149),record={...third.input,request:sample.request,response:passResponse};
assert.equal((runResumedDraftWorklist('record',record,e) as any).state,'needs_rewrite_or_review');
const preview=currentResumedEditingSample(record,e,verifyGeneratedPage)!;
assert.ok(preview);assert.equal(editingWorkReceipt({version:record.version,source:record.source,sample:preview,request:record.request,response:record.response}),null);
e.live.candidate.native=env(sample.request,passResponse,ts(-30000));
assert.equal((runResumedDraftWorklist('record',record,e) as any).state,'editorial_pass_pending_release');
assert.equal((runResumedDraftWorklist('dispatch',record,e) as any).state,'resume_release_proposal_only');
const witnessed=currentResumedEditingSample(record,e,verifyGeneratedPage)!;
assert.ok(editingWorkReceipt({version:record.version,source:record.source,sample:witnessed,request:record.request,response:record.response}));
assert.equal(editingWorkReceipt({version:record.version,source:record.source,sample:witnessed,request:record.request,response:{...record.response,results:[{valueRisk:.01,claimRisk:.05}]}}),null);
for(const response of [{...passResponse,cached:true},{...passResponse,model:'unbound-provider'},{...passResponse,results:[{valueRisk:.1,claimRisk:.1}]}]){
 assert.notEqual((runResumedDraftWorklist('record',{...record,response},e) as any).state,'editorial_pass_pending_release');
}
const start:any={task:pending,claimRunId:newClaim.request.runId,stage:'started',reviewInput:record,evidence:e,stageProofs:[],
 observed:{noPriorDenialOrUncertainWrite:true,baseSha,paths:[path],transport:'prepared',verifiedCandidateBlobSha:third.input.version.revision,note:'Synthetic direct checkpoint only'}};
assert.throws(()=>prepareDirectReceipt(start)); // no fresh flag
const startArgs:any=await prepareResumedDirectReceipt(start);
assert.ok(startArgs.gitOperationCheckpoint.detail.startsWith('Direct-Repo-Batch: v1\nVerified same-task editorial resume: v1\n'));
assert.equal(startArgs.expectedRevision,pending.revision);
assert.equal(startArgs.gitOperationCheckpoint.paths[0],path);
await assert.rejects(prepareResumedDirectReceipt({...start,observed:{...start.observed,authorizedFreshDirectTask:true}}));
await assert.rejects(prepareResumedDirectReceipt({...start,observed:{...start.observed,verifiedCandidateBlobSha:'e'.repeat(40)}}));
async function syntheticCheckpoint(before:any,args:any){
 await new Promise(r=>setTimeout(r,10));
 const at=new Date().toISOString(),{auditRunId:_claimAudit,recoveryRequired:_recovery,runId:_priorAudit,...durable}=before,t={...durable,runId:'fixture-checkpoint-audit-'+at,revision:before.revision+1,updatedAt:at,gitOperationCheckpoint:args.gitOperationCheckpoint,
 executionClaim:{...before.executionClaim,heartbeatAt:at,expiresAt:new Date(Date.parse(at)+120*60000).toISOString()}};
 return env(args,t,at);
}
const startReceipt=await syntheticCheckpoint(pending,startArgs),started=startReceipt.rawResponse.structuredContent,head='b'.repeat(40);
const intent:any={...start,task:started,stage:'handoff_intent',stageProofs:[{stage:'started',observed:start.observed,receipt:startReceipt}],
 observed:{noPriorDenialOrUncertainWrite:true,verifiedHeadSha:head,verifiedParentSha:baseSha,verifiedChangedPaths:[path],verifiedCompleteTreeAndBlobs:true,verifiedCandidateBlobSha:third.input.version.revision,note:'Synthetic intent only'}};
const intentArgs:any=await prepareResumedDirectReceipt(intent);assert.equal(intentArgs.gitOperationCheckpoint.headSha,head);
await assert.rejects(prepareResumedDirectReceipt({...intent,stageProofs:[]}));
const invalid=structuredClone(intent);delete invalid.stageProofs[0].receipt.receivedAt;await assert.rejects(prepareResumedDirectReceipt(invalid));
const intentReceipt=await syntheticCheckpoint(started,intentArgs),intended=intentReceipt.rawResponse.structuredContent,merge='c'.repeat(40),prUrl='https://github.com/'+repo+'/pull/1';
const finish:any={...intent,task:intended,stage:'handed_off',stageProofs:[...intent.stageProofs,{stage:'handoff_intent',observed:intent.observed,receipt:intentReceipt}],
 observed:{noPriorDenialOrUncertainWrite:true,pr:{number:1,merged:true,state:'closed',html_url:prUrl,head:{sha:head,ref:'seo/'+id,repo:{full_name:repo}},base:{ref:'main',repo:{full_name:repo}},merge_commit_sha:merge,merged_at:new Date().toISOString()},
 verifiedDefaultBranch:'main',verifiedBaseBeforeMerge:baseSha,verifiedMainContainsMergeSha:merge,verifiedMergedFileBytes:true,verifiedMergedCandidateBlobSha:third.input.version.revision,verifiedRequiredChecksAndReleaseConditions:true,note:'Synthetic merge-only preview'}};
const done:any=await prepareResumedDirectReceipt(finish);
assert.equal(done.resultCommitSha,merge);assert.equal(done.status,'completed');assert.equal(done.deploymentVerification,undefined);
await assert.rejects(prepareResumedDirectReceipt({...finish,observed:{...finish.observed,verifiedRequiredChecksAndReleaseConditions:false}}));
await assert.rejects(prepareResumedDirectReceipt({...finish,observed:{...finish.observed,verifiedMergedCandidateBlobSha:'e'.repeat(40)}}));
assert.throws(()=>prepareDirectReceipt({...intent,observed:{...intent.observed,authorizedFreshDirectTask:true}})); // distinct tag
// Real ordering: the authorized worker records the typed PASS with its
// ordinary task CAS before the first direct checkpoint. Use the returned
// envelope, not a new native call, a guessed revision or a new task read.
const passRequest:any=await prepareResumedPassHistory({reviewInput:record,evidence:e});
assert.equal(passRequest.id,id);assert.equal(passRequest.expectedRevision,pending.revision);
assert.equal(passRequest.claimRunId,pending.executionClaim.runId);
assert.equal(passRequest.appendHistory.actor,actor);
assert.equal(passRequest.appendHistory.event,'draft_editorial_pass_pending_release');
const passDetail=JSON.parse(passRequest.appendHistory.detail);
assert.equal(passDetail.valueRisk,.149);assert.equal(passDetail.claimRisk,.1);
assert.equal(passDetail.fullSha,sample.fullSha);assert.equal(passDetail.excerptSha,sample.excerptSha);
assert.equal(passDetail.draftRevision,record.version.revision);
assert.equal(passDetail.nativeReceivedAt,e.live.candidate.native.receivedAt);
const noNative=structuredClone(e);delete noNative.live.candidate.native;
await assert.rejects(prepareResumedPassHistory({reviewInput:record,evidence:noNative}));
await assert.rejects(prepareResumedPassHistory({reviewInput:{...record,response:{...passResponse,results:[{valueRisk:.01,claimRisk:.1}]}},evidence:e}));
await new Promise(r=>setTimeout(r,10));
const passAt=new Date().toISOString();
const {auditRunId:_pendingClaimAudit,recoveryRequired:_pendingRecovery,runId:_pendingAudit,...pendingDurable}=pending;
const passTask={...pendingDurable,runId:'fixture-pass-update-audit-'+passAt,revision:pending.revision+1,updatedAt:passAt,
  executionClaim:{...pending.executionClaim,heartbeatAt:passAt,expiresAt:new Date(Date.parse(passAt)+120*60000).toISOString()},
  history:[...pending.history,{...passRequest.appendHistory,at:passAt}]};
const passReceipt=env(passRequest,passTask,passAt);
const typedStart={...start,task:passTask,passReceipt};
// Both real endpoint wrapper shapes are non-durable: claim returns
// auditRunId/recoveryRequired:false; an update returns a new runId and
// omits both claim fields. Durable executionClaim.runId must still match.
assert.equal(Object.hasOwn(newClaim.rawResponse.structuredContent,'auditRunId'),true);
assert.equal(newClaim.rawResponse.structuredContent.recoveryRequired,false);
assert.equal(Object.hasOwn(pending,'auditRunId'),false);
assert.equal(Object.hasOwn(pending,'recoveryRequired'),false);
assert.notEqual(pending.runId,passTask.runId);
const claimNative=nativeResponse(resumed.request,.149),claimEvidence=structuredClone(baseEvidence);
claimEvidence.live.candidate.native=env(resumed.request,claimNative,ts(-40000));
const claimRecord={...next.input,request:resumed.request,response:claimNative};
const claimPassReq:any=await prepareResumedPassHistory({reviewInput:claimRecord,evidence:claimEvidence});
const claimBefore=claimRecord.currentTask;
const {auditRunId:_claimAudit,recoveryRequired:_claimRecovery,runId:_claimPriorAudit,...claimDurable}=claimBefore;
const claimPassTask={...claimDurable,runId:'fixture-first-pass-update-audit',revision:claimBefore.revision+1,updatedAt:passAt,
 executionClaim:{...claimBefore.executionClaim,heartbeatAt:passAt,expiresAt:new Date(Date.parse(passAt)+120*60000).toISOString()},
 history:[...claimBefore.history,{...claimPassReq.appendHistory,at:passAt}]};
const claimPassReceipt=env(claimPassReq,claimPassTask,passAt);
const claimTypedStart={...start,reviewInput:claimRecord,evidence:claimEvidence,task:claimPassTask,passReceipt:claimPassReceipt,
 observed:{...start.observed,verifiedCandidateBlobSha:next.input.version.revision}};
const claimTypedStartArgs:any=await prepareResumedDirectReceipt(claimTypedStart);
assert.equal(claimTypedStartArgs.expectedRevision,claimPassTask.revision);
const typedStartArgs:any=await prepareResumedDirectReceipt(typedStart);
assert.equal(typedStartArgs.expectedRevision,passTask.revision);
assert.equal(typedStartArgs.claimRunId,passTask.executionClaim.runId);
assert.equal(typedStartArgs.gitOperationCheckpoint.paths[0],path);
await assert.rejects(prepareResumedDirectReceipt({...typedStart,passReceipt:undefined}));
await assert.rejects(prepareResumedDirectReceipt({...typedStart,passReceipt:null}));
await assert.rejects(prepareResumedDirectReceipt({...typedStart,task:pending}));
const passBad=[
 (p:any)=>{const d=JSON.parse(p.request.appendHistory.detail);d.valueRisk=.01;p.request.appendHistory.detail=JSON.stringify(d);p.rawResponse.structuredContent.history.at(-1).detail=p.request.appendHistory.detail;},
 (p:any)=>{const d=JSON.parse(p.request.appendHistory.detail);d.fullSha='f'.repeat(64);p.request.appendHistory.detail=JSON.stringify(d);p.rawResponse.structuredContent.history.at(-1).detail=p.request.appendHistory.detail;},
 (p:any)=>{p.request.appendHistory.event='editorial_pass_pending_release';p.rawResponse.structuredContent.history.at(-1).event=p.request.appendHistory.event;},
 (p:any)=>{p.request.expectedRevision--;},
 (p:any)=>{p.request.claimRunId='foreign-run';},
 (p:any)=>{p.request.appendHistory.actor='other-worker';p.rawResponse.structuredContent.history.at(-1).actor='other-worker';},
 (p:any)=>{p.receivedAt=e.live.candidate.native.receivedAt;},
 (p:any)=>{p.rawResponse.isError=true;},
 (p:any)=>{p.rawResponse.structuredContent.revision++;},
 (p:any)=>{p.rawResponse.structuredContent.executionClaim.runId='other-run';},
 (p:any)=>{p.rawResponse.structuredContent.executionClaim.actor='other-worker';},
 (p:any)=>{p.rawResponse.structuredContent.executionClaim.expiresAt=ts(-1);},
 (p:any)=>{p.rawResponse.structuredContent.status='ready';p.rawResponse.structuredContent.executionClaim=null;},
 (p:any)=>{p.rawResponse.structuredContent.gitOperationCheckpoint={phase:'refused'};},
 (p:any)=>{p.rawResponse.structuredContent.history.push({...p.rawResponse.structuredContent.history.at(-1)});},
 (p:any)=>{p.rawResponse.structuredContent.history.push({event:'authorization_denied',actor,detail:'Synthetic refusal',at:passAt});},
 (p:any)=>{p.rawResponse.structuredContent.recoveryRequired=true;},
 (p:any)=>{p.rawResponse.structuredContent.targetUrls=[url+'other/'];},
 (p:any)=>{p.rawResponse.structuredContent.acceptanceChecks=[{url,containsText:'Unrelated',internalLinks:[]}];}
];
for(const alter of passBad){
 const x=structuredClone(passReceipt);alter(x);sync(x);
 await assert.rejects(prepareResumedDirectReceipt({...typedStart,task:x.rawResponse.structuredContent,passReceipt:x}));
}
const brokenPass=structuredClone(passReceipt);brokenPass.rawResponse.content[0].text='{}';
await assert.rejects(prepareResumedDirectReceipt({...typedStart,passReceipt:brokenPass}));
const typedStartReceipt=await syntheticCheckpoint(passTask,typedStartArgs),typedStarted=typedStartReceipt.rawResponse.structuredContent;
const typedIntent={...intent,passReceipt,task:typedStarted,stageProofs:[{stage:'started',observed:typedStart.observed,receipt:typedStartReceipt}]};
const typedIntentArgs:any=await prepareResumedDirectReceipt(typedIntent);
assert.equal(typedIntentArgs.expectedRevision,typedStarted.revision);
const typedIntentReceipt=await syntheticCheckpoint(typedStarted,typedIntentArgs),typedIntended=typedIntentReceipt.rawResponse.structuredContent;
const typedFinish={...finish,passReceipt,task:typedIntended,stageProofs:[...typedIntent.stageProofs,{stage:'handoff_intent',observed:typedIntent.observed,receipt:typedIntentReceipt}]};
const typedDone:any=await prepareResumedDirectReceipt(typedFinish);
assert.equal(typedDone.expectedRevision,typedIntended.revision);assert.equal(typedDone.status,'completed');assert.equal(typedDone.resultCommitSha,merge);
await assert.rejects(prepareResumedDirectReceipt({...typedFinish,passReceipt:undefined}));
await assert.rejects(prepareResumedDirectReceipt({...typedFinish,observed:{...typedFinish.observed,verifiedRequiredChecksAndReleaseConditions:false}}));
const badTypedChain=structuredClone(typedIntent);
badTypedChain.stageProofs[0].receipt.rawResponse.structuredContent.history.at(-1).detail='Tampered pass';
sync(badTypedChain.stageProofs[0].receipt);badTypedChain.task=badTypedChain.stageProofs[0].receipt.rawResponse.structuredContent;
await assert.rejects(prepareResumedDirectReceipt(badTypedChain));
const unknownTypedChain=structuredClone(typedIntent);
unknownTypedChain.stageProofs[0].receipt.rawResponse.structuredContent.history.push({...unknownTypedChain.task.history.at(-1),event:'worker_operation_refused'});
sync(unknownTypedChain.stageProofs[0].receipt);unknownTypedChain.task=unknownTypedChain.stageProofs[0].receipt.rawResponse.structuredContent;
await assert.rejects(prepareResumedDirectReceipt(unknownTypedChain));
console.log('Synthetic one-settled-run resume: archived proof + new live claim, iterative miss, exact native pass, dispatch/direct start+intent+merge preview, negative source/owner/refusal/claim/receipt paths. No connector or publication.');
