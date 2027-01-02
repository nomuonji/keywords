// Private, no-I/O verifier for fully settled, unstarted same-Task editorial runs.
// The caller is the existing authorized worker/coordinator, not arbitrary stdin.
// Raw envelopes are evidence captured from that caller's actual connector calls;
// this calculator does not authenticate connector responses from pasted JSON.
import { createHash } from 'node:crypto';
import { isDeepStrictEqual as equal } from 'node:util';
import { canonicalKey,publicArticleUrl,finalDraftSample } from './editorial-public-triage.js';
import { exactScopeCanonical } from './editorial-public-canonical.js';
import { hasRecordedSeoTaskRefusal } from './seo-task-refusal.js';
import { exactJobWorldNoEditOwnershipRow } from './seo-descendant-publication.js';
import { CLEF_REPAIR_MAX_VALUE_RISK,requiredPublicExtractorVersion } from './editorial-repair-queue.js';
import { knownSamplePolicy,CLEF_SAMPLE_POLICY_V1,CLEF_SAMPLE_POLICY_V3 } from './editorial-sample-policy.js';

type Envelope={request:any;rawResponse:{content:readonly {type:string;text:string}[];structuredContent:any;isError:boolean};receivedAt:string};
type Attempt={sampleInput:any;sampleOutput:any;native:Envelope;recordInput:any;recordOutput:any;recordReceivedAt?:string;cas:Envelope};
type SourceIdentity={siteId:string;repository:string;canonicalUrl:string;origin:string;path:string;baseSha:string;blobSha:string;sourceBytes:string;
 publicFullSha:string;publicExcerptSha:string;publicSamplePolicyVersion?:typeof CLEF_SAMPLE_POLICY_V3;bodyExtractorVersion:string|null;publicSourceConfirmed:true};
type OwnerScope={snapshot:any;knownOwnedPaths:readonly string[];ownershipScopeInspected:true;pathAndIdentityProofComplete:true;
 registryConfirmed:true;noConflictingRefOrPr:true;exactCurrentInventoryObserved:true};
type ResumePreflightLive={ready:Envelope;source:SourceIdentity;sourceReceivedAt:string;ownerScope:OwnerScope;
 publicArtifact:{url:string;status:number;contentType:string;xRobots:string|null;rawHtml:string;rawSha:string;receivedAt:string;inventoryCanonicalMatch:true};
 optimization:Envelope;actualAuthorizedRunner:string;noPriorDenialOrUncertainWrite:true;newValueEvidence:string;independentQaConfirmed:true};
// Reuse the actual previous live preflight and its successful claim/failed
// attempts/ready release. Immutable source identity is shared, not duplicated.
type SettledCycle=Omit<ResumePreflightLive,'source'>&{claim:Envelope;attempts:readonly Attempt[];release?:Envelope};
export type TrustedResumeEvidence={
 historical:{initialReady:Envelope;claim:Envelope;attempts:readonly Attempt[];release?:Envelope;source:SourceIdentity;ownerScope:OwnerScope;settledCycles?:readonly SettledCycle[]};
 live:ResumePreflightLive&{claim:Envelope;attempts:readonly Attempt[];
  candidate:{version:any;rawArtifactSha:string;sourcePath:string;sourceBytes:string;artifactConfirmedFromSource:true;native?:Envelope}};
};
const isObj=(x:any)=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const exact=(x:any,ks:string[])=>isObj(x)&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const str=(x:any)=>typeof x==='string'&&x.trim()===x&&x.length>0;
const hex=(x:any,n=64)=>typeof x==='string'&&new RegExp('^[0-9a-f]{'+n+'}$').test(x);
const digest=(x:string)=>createHash('sha256').update(x).digest('hex');
const gitBlob=(s:string)=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');
const iso=(x:any)=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x?Date.parse(x):NaN;
const pathOK=(p:any)=>str(p)&&p.length<=240&&!p.startsWith('/')&&!p.includes('\\')&&!p.includes('\0')&&!p.split('/').some((x:string)=>!x||x==='.'||x==='..');
const repoOK=(r:any)=>str(r)&&/^[-.\w]+\/[-.\w]+$/.test(r)&&r!=='nomuonji/moteru-lab';
const sameExcept=(a:any,b:any,fields:string[])=>{const remove=(v:any)=>Object.fromEntries(Object.entries(v).filter(([k])=>!fields.includes(k)&&k!=='runId'&&k!=='auditRunId'&&k!=='recoveryRequired'));return equal(remove(a),remove(b));};
const noRecovery=(t:any)=>!Object.hasOwn(t,'recoveryRequired')||t.recoveryRequired===false;
const CURRENT_PREFLIGHT_MAX_MS=15*60_000;
const unmetEvents=new Set(['editorial_review_unmet','editorial_review_below_quality_target','editorial_needs_rewrite_ready']);
const readyEvents=new Set(['ready','editorial_needs_rewrite_ready']);
const emptyDelivery=(t:any)=>t?.gitOperationCheckpoint===null&&t?.gitOperationCheckpointRequired===true&&t.deliveryHandoff?.state==='none'&&
 ['branch','headSha','baseSha','prNumber','prUrl','handedOffAt','updatedAt'].every(k=>t.deliveryHandoff[k]===null)&&
 t.deliveryHandoff.lastError===''&&t.deliveryHandoff.validationSummary===''&&t.completedAt===null&&t.resultCommitSha===null&&
 t.deploymentVerification?.status==='pending'&&t.deploymentVerification.checkedAt===null&&t.deploymentVerification.deployedCommitSha===null&&noRecovery(t);
const noRefusal=(t:any,verifiedPass?:Readonly<{event:string;actor:string;at:string;detail:string}>)=>{
 const created=iso(t?.createdAt),updated=iso(t?.updatedAt);
 if(!(created<=updated)||!Array.isArray(t?.history)||!t.history.length||t.history.length>=100)return false;
 let prev=created;
 for(const h of t.history){
   const at=iso(h?.at);
   if(!isObj(h)||!str(h.event)||!str(h.actor)||!str(h.detail)||!(prev<=at&&at<=updated))return false;
   prev=at;
 }
 // The optional exception is one exact typed event already proved by the
 // same-run PASS CAS below. All other callers retain the old strict predicate.
 if(verifiedPass&&(verifiedPass.event!=='draft_editorial_pass_pending_release'||t.history.filter((h:any)=>equal(h,verifiedPass)).length!==1))return false;
 return !hasRecordedSeoTaskRefusal(t)&&!t.history.some((h:any)=>/refus|denied|rejected|recovery_|worker_reclaimed|review_required|editorial.*pass|clef.*pass/i.test(h.event)&&(!verifiedPass||!equal(h,verifiedPass)));
};
const pathConflict=(a:string,b:string)=>a===b||a.startsWith(b+'/')||b.startsWith(a+'/');
const identity=(t:any,s:SourceIdentity)=>isObj(s)&&str(t?.id)&&t.siteId===s.siteId&&t.repo===s.repository&&repoOK(s.repository)&&
 Array.isArray(t.targetUrls)&&equal(t.targetUrls,[s.canonicalUrl])&&publicArticleUrl(s.canonicalUrl,s.origin)===s.canonicalUrl&&
 Array.isArray(t.articleIds)&&t.articleIds.length===1&&str(t.articleIds[0])&&t.taskType==='revise'&&
 pathOK(s.path)&&hex(s.baseSha,40)&&hex(s.blobSha,40)&&typeof s.sourceBytes==='string'&&gitBlob(s.sourceBytes)===s.blobSha&&
 hex(s.publicFullSha)&&hex(s.publicExcerptSha)&&(s.publicSamplePolicyVersion===undefined||s.publicSamplePolicyVersion===CLEF_SAMPLE_POLICY_V3)&&
 s.bodyExtractorVersion===(requiredPublicExtractorVersion(s.canonicalUrl)??null)&&s.publicSourceConfirmed===true;
function receipt(e:Envelope|undefined,now:number) {
 if(!e||!exact(e,['request','rawResponse','receivedAt'])||!Number.isFinite(iso(e.receivedAt))||iso(e.receivedAt)>now||
    e.rawResponse?.isError!==false||!Array.isArray(e.rawResponse.content)||e.rawResponse.content.length!==1||
    e.rawResponse.content[0]?.type!=='text'||typeof e.rawResponse.content[0].text!=='string'||!Object.hasOwn(e.rawResponse,'structuredContent'))return null;
 try{return equal(JSON.parse(e.rawResponse.content[0].text),e.rawResponse.structuredContent)?e.rawResponse.structuredContent:null;}catch{return null;}
}
export function ownedScope(s:SourceIdentity,t:any,o:OwnerScope,sameTask:boolean,observedAt:number){
 const a=o?.snapshot;
 if(!o||o.ownershipScopeInspected!==true||o.pathAndIdentityProofComplete!==true||o.registryConfirmed!==true||
   o.noConflictingRefOrPr!==true||o.exactCurrentInventoryObserved!==true||!Array.isArray(o.knownOwnedPaths)||
   new Set(o.knownOwnedPaths).size!==o.knownOwnedPaths.length||o.knownOwnedPaths.some(p=>!pathOK(p)||pathConflict(p,s.path))||
   a?.version!=='verified-site-task-snapshot-v1'||a.purpose!=='task_list_projection_only'||a.siteId!==s.siteId||
   a.repository!==s.repository||!Array.isArray(a.rows)||a.rows.length!==a.taskCount||a.taskCount>=100||
   !Number.isFinite(Date.parse(a.sourceCapturedAt))||!Number.isFinite(Date.parse(a.taskReadTime))||Date.parse(a.sourceCapturedAt)>Date.parse(a.taskReadTime)||Date.parse(a.taskReadTime)>observedAt)return false;
 const noEdit=(r:any)=>r.taskId!==t.id&&exactJobWorldNoEditOwnershipRow(r,s.siteId,s.repository,Date.parse(a.taskReadTime));
 if(a.rows.some((r:any)=>r.taskId!==t.id&&!noEdit(r))&&o.knownOwnedPaths.length===0)return false;
 const ids=new Set<string>();let owner=0;
 // Only the separate protected row emitted by the existing strict persisted
 // Pages binding projection is accepted here. It can never be the resumed
 // Task itself. The trusted caller's ordinary complete path/identity proof
 // still applies to both the old source and mapped canonical identities.
 const boundAlias=(r:any)=>{
   if(!exact(r,['taskId','status','targetUrls','articleIds','targetScope','legacySourceTargets','recordedRefusal','priorDenialOrReview',
     'priorOperationUnresolved','checkpoint','claimState','handoffState','heldTargets','protectedScope','requiresPathProof','requiresIdentityProof'])||
     typeof r.taskId!=='string'||!/^[A-Za-z0-9_-]{1,100}$/.test(r.taskId)||r.taskId===t.id||r.status!=='completed'||r.targetScope!=='verified_bound_legacy_alias_hold'||
     r.recordedRefusal!==false||r.priorDenialOrReview!==false||
     !['priorOperationUnresolved','heldTargets','protectedScope','requiresPathProof','requiresIdentityProof'].every(k=>r[k]===true)||
     !['none','present'].includes(r.claimState)||r.handoffState==='unknown'||
     !Array.isArray(r.articleIds)||r.articleIds.some((x:any)=>typeof x!=='string'||!/^[A-Za-z0-9_-]{1,100}$/.test(x))||
     !Array.isArray(r.targetUrls)||!r.targetUrls.length||!Array.isArray(r.legacySourceTargets)||
     r.legacySourceTargets.length!==r.targetUrls.length||new Set(r.legacySourceTargets).size!==r.legacySourceTargets.length)return false;
   // A global list of unrelated paths is not an authoritative per-row
   // path proof. A bound legacy row with no recorded checkpoint remains
   // visible in the snapshot, but cannot establish a resumable owner scope.
   const cp=r.checkpoint;
   if(!exact(cp,['state','phase','paths'])||cp.state!=='recorded'||!['handoff_intent','handed_off','started'].includes(cp.phase)||
     !Array.isArray(cp.paths)||!cp.paths.length||cp.paths.length>50||new Set(cp.paths).size!==cp.paths.length||
     cp.paths.some((p:any)=>!pathOK(p)||/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(p)||/[\x00-\x1f\x7f]/.test(p)||p.split('/').some((part:string)=>part.toLowerCase()==='.git')||!o.knownOwnedPaths.includes(p))||
     cp.paths.some((p:string,i:number)=>cp.paths.some((q:string,j:number)=>i!==j&&q.startsWith(p+'/'))))return false;
   try{
     const sourceOrigins=new Set<string>(),paths=new Set<string>(),keys=new Set<string>();
     for(const [i,old] of r.legacySourceTargets.entries()){
       const mapped=r.targetUrls[i];
       if(typeof old!=='string'||old.length>2048||typeof mapped!=='string'||mapped.length>2048)return false;
       const x=new URL(old),y=new URL(mapped);
       if(x.href!==old||y.href!==mapped||!/^https:\/\/[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.pages\.dev$/.test(x.origin)||x.origin===s.origin||
         x.protocol!=='https:'||y.protocol!=='https:'||y.origin!==s.origin||x.username||x.password||x.port||x.search||x.hash||/[?#]/.test(old)||
         y.username||y.password||y.port||y.search||y.hash||/[?#]/.test(mapped)||x.pathname!==y.pathname||
         /%|\/{2,}/.test(y.pathname)||/\.xml(?:\.gz)?\/?$/i.test(x.pathname))return false;
       const key=canonicalKey(mapped);if(!hex(key,32))return false;
       sourceOrigins.add(x.origin);paths.add(y.pathname.replace(/\/+$/,''));keys.add(key);
     }
     return sourceOrigins.size===1&&paths.size===r.targetUrls.length&&keys.size===r.targetUrls.length;
   }catch{return false;}
 };
 for(const r of a.rows){
   if(noEdit(r)){if(ids.has(r.taskId))return false;ids.add(r.taskId);continue;}
   const protectedAlias=boundAlias(r);
   if(Object.hasOwn(r,'legacySourceTargets')&&!protectedAlias)return false;
   if(!str(r.taskId)||ids.has(r.taskId)||!Array.isArray(r.targetUrls)||r.targetUrls.length===0||new Set(r.targetUrls).size!==r.targetUrls.length||!r.targetUrls.every((u:any)=>{try{const x=new URL(u);return typeof u==='string'&&x.href===u&&x.origin===s.origin&&x.protocol==='https:'&&!x.username&&!x.password&&!x.search&&!x.hash&&!/%(?![0-9a-f]{2})|%(?:2f|5c|25)/i.test(x.pathname)&&!/[\\\x00-\x1f]/.test(decodeURIComponent(x.pathname));}catch{return false;}})||
      !Array.isArray(r.articleIds)||!protectedAlias&&r.articleIds.length===0||new Set(r.articleIds).size!==r.articleIds.length||!r.articleIds.every(str)||r.targetScope!=='same_origin'&&!protectedAlias||
      !['ready','issued','proposed','in_progress','completed','cancelled','superseded'].includes(r.status)||
      !['recordedRefusal','priorDenialOrReview','priorOperationUnresolved','heldTargets','protectedScope','requiresPathProof','requiresIdentityProof'].every(k=>typeof r[k]==='boolean')||
      !r.checkpoint||!['none','recorded','unknown'].includes(r.checkpoint.state)||
      !['none','present','unknown'].includes(r.claimState)||!['none','push_pending','branch_ready','pr_open','ci_failed','merged','unknown'].includes(r.handoffState))return false;
   ids.add(r.taskId);
   // All other rows, including ambiguous root/shared-file rows, are held until
   // independently resolved by the caller's complete exact path proof. No
   // missing/unknown target identity is inferred to be unowned.
   const collision=[...r.targetUrls,...(protectedAlias?r.legacySourceTargets:[])].some((u:string)=>canonicalKey(u)===canonicalKey(s.canonicalUrl)||decodeURIComponent(new URL(u).pathname).replace(/\/+$/,'')===decodeURIComponent(new URL(s.canonicalUrl).pathname).replace(/\/+$/,''))||
       r.articleIds.some((id:string)=>t.articleIds.includes(id));
   if(r.taskId===t.id){if(!sameTask||++owner!==1||!equal(r.targetUrls,t.targetUrls)||!equal(r.articleIds,t.articleIds)||
      r.status!=='ready'||r.recordedRefusal||r.priorDenialOrReview||r.checkpoint.state!=='none'||r.claimState!=='none'||r.handoffState!=='none')return false;}
   else if(collision)return false;
 }
 return owner===(sameTask?1:0);
}
function checkClaim(before:any,e:Envelope,afterPrevious:number,now:number){
 const t=receipt(e,now),r=e?.request,c=t?.executionClaim,entry=t?.history?.at(-1),when=iso(e?.receivedAt);
 if(!t||!exact(r,['id','expectedRevision','actor','runId','leaseMinutes'])||r.id!==before.id||r.expectedRevision!==before.revision||!str(r.actor)||!str(r.runId)||
    !Number.isInteger(r.leaseMinutes)||r.leaseMinutes<15||r.leaseMinutes>180||!(afterPrevious<when)||
    t.revision!==before.revision+1||t.status!=='in_progress'||!emptyDelivery(t)||!noRefusal(t)||
    !sameExcept(before,t,['status','executionClaim','history','revision','updatedAt'])||!equal(t.history.slice(0,-1),before.history)||
    c?.runId!==r.runId||c.actor!==r.actor||c.claimedAt!==t.updatedAt||c.heartbeatAt!==c.claimedAt||
    !(afterPrevious<=iso(c.claimedAt)&&iso(c.claimedAt)<=when&&when<iso(c.expiresAt)&&iso(c.expiresAt)-iso(c.claimedAt)===r.leaseMinutes*60000)||
    entry?.event!=='worker_claimed'||entry.actor!==c.actor||entry.at!==c.claimedAt||
    entry.detail!=='Claimed execution with ephemeral run '+c.runId+'; lease expires '+c.expiresAt+'.')return null;
 return t;
}
function checkCas(before:any,e:Envelope,lower:number,now:number,allowReady:boolean,releaseOnly=false){
 const req=e?.request,t=receipt(e,now),event=req?.appendHistory,entry=t?.history?.at(-1),c=before.executionClaim,when=iso(e?.receivedAt);
 if(!t||!exact(req,req.status===undefined?['id','expectedRevision','claimRunId','appendHistory']:['id','expectedRevision','claimRunId','appendHistory','status'])||
   req.id!==before.id||req.expectedRevision!==before.revision||req.claimRunId!==c?.runId||
   !exact(event,['actor','event','detail'])||event.actor!==c.actor||!str(event.detail)||!(releaseOnly?readyEvents:unmetEvents).has(event.event)||
   !(lower<when&&lower<=iso(t.updatedAt)&&iso(t.updatedAt)<=when&&when<iso(c.expiresAt))||
   t.revision!==before.revision+1||t.status!==((req.status==='ready'&&allowReady)?'ready':'in_progress')||
   (req.status!==undefined&&req.status!=='in_progress'&&(!allowReady||req.status!=='ready'))||releaseOnly&&req.status!=='ready'||
   !emptyDelivery(t)||!noRefusal(t)||!sameExcept(before,t,['status','executionClaim','history','revision','updatedAt'])||
   !equal(t.history.slice(0,-1),before.history)||!equal(entry,{...event,at:t.updatedAt}))return null;
 if(t.status==='ready'){if(t.executionClaim!==null)return null;}
 else if(t.executionClaim?.runId!==c.runId||t.executionClaim.actor!==c.actor||t.executionClaim.claimedAt!==c.claimedAt||
         t.executionClaim.heartbeatAt!==t.updatedAt||!(when<iso(t.executionClaim.expiresAt))||
         iso(t.executionClaim.expiresAt)-iso(t.executionClaim.heartbeatAt)!==iso(c.expiresAt)-iso(c.heartbeatAt))return null;
 return t;
}
type Replay=(input:any,at:number,priorClaimCount:number)=>{proof:any;record:any}|null;
function validateAttempts(before:any,attempts:readonly Attempt[],previousAt:number,now:number,prior:any[],replay:Replay,priorClaimCount:number,allowReady:boolean) {
 if(!Array.isArray(attempts)||attempts.length+prior.length>64)return null;
 let t=before,lower=previousAt;const attemptsOut=[...prior];
 for(const [index,a] of attempts.entries()){
   if(t.status!=='in_progress'||!a||!a.sampleInput||!a.recordInput||!a.sampleOutput||!a.recordOutput)return null;
   const native=receipt(a.native,now),at=iso(a.native?.receivedAt),policy=knownSamplePolicy(a.native?.request?.samplePolicyVersion),
   {request,response,...recordSample}=a.recordInput;
   if(!native||!(lower<at&&iso(t.executionClaim.claimedAt)<=at&&at<iso(t.executionClaim.expiresAt))||
      !equal(a.sampleInput,recordSample)||!equal(a.sampleInput.currentTask,t)||
      a.sampleInput.expectedTaskRevision!==t.revision||a.sampleInput.workerActor!==t.executionClaim.actor||
      a.sampleInput.version?.workerRun!==t.executionClaim.runId||!equal(a.sampleInput.normalPriorAttempts,attemptsOut)||
      !equal(request,a.native.request)||!equal(response,native)||!equal(a.sampleOutput.request,request)||
      !native.results?.[0]||!(native.results[0].valueRisk>CLEF_REPAIR_MAX_VALUE_RISK)||
      (a.recordReceivedAt!==undefined&&!(at<=iso(a.recordReceivedAt)&&iso(a.recordReceivedAt)<iso(a.cas?.receivedAt))))return null;
   const result=replay(a.recordInput,at,priorClaimCount),q=result?.proof;
   if(!q||!equal(result?.record,a.recordOutput)||a.sampleOutput.fullSha!==q.archivedFullSha||a.sampleOutput.excerptSha!==q.archivedExcerptSha||
      a.sampleOutput.basis!==q.archivedBasis||a.sampleOutput.candidateSamplePolicyVersion!==q.archivedCandidatePolicy||
      !policy||!equal(request,q.expectedNativeRequest)||
      attemptsOut.some(x=>x.fullSha===q.archivedFullSha||x.excerptSha===q.archivedExcerptSha))return null;
   // The sample's advisory acceptance structure is deterministic too.
   const targetChecks=t.acceptanceChecks.filter((c:any)=>c.url===a.sampleInput.version.canonicalUrl);
   const expectedAcceptance=t.acceptanceChecks.length===0?undefined:!targetChecks.length?{status:'no_assertions_for_target'}:
      q.archivedBasis==='source_text'?{status:targetChecks.some((c:any)=>!a.sampleInput.finalText.includes(c.containsText))?'source_literal_absent_render_unverified':'source_literal_present_render_unverified',
      assertions:targetChecks.length,missingSourceLiterals:targetChecks.filter((c:any)=>!a.sampleInput.finalText.includes(c.containsText)).length}:
      {status:'local_generated_assertions_satisfied',assertions:targetChecks.length};
   if(!equal(a.sampleOutput,{basis:q.archivedBasis,fullSha:q.archivedFullSha,excerptSha:q.archivedExcerptSha,request,
      candidateSamplePolicyVersion:q.archivedCandidatePolicy,...(expectedAcceptance?{acceptance:expectedAcceptance}:{})}))return null;
   t=checkCas(t,a.cas,a.recordReceivedAt===undefined?at:iso(a.recordReceivedAt),now,allowReady&&index===attempts.length-1);
   if(!t)return null;
   attemptsOut.push({fullSha:q.archivedFullSha,excerptSha:q.archivedExcerptSha,request,response});
   lower=iso(a.cas.receivedAt);
 }
 return {task:t,prior:attemptsOut,last:lower};
}
type VerifiedHistory={settled:any;settledAt:number;priorRuns:Set<string>;historical:NonNullable<ReturnType<typeof validateAttempts>>;oldSource:any;oldRow:any;sourceRevisions:Set<string>};
function verifiedHistory(h:TrustedResumeEvidence['historical'],replay:Replay,now:number):VerifiedHistory|null{
 try{
 const s=h?.source,ready=receipt(h?.initialReady,now);
 if(!h||!ready||!isObj(h.initialReady.request)||!['siteId','repo','targetUrls','articleIds','taskType','acceptanceChecks','dedupeKey','createdBy','title','rationale','evidence','priority'].every(k=>Object.hasOwn(h.initialReady.request,k)&&equal(h.initialReady.request[k],ready[k]))||Object.hasOwn(h.initialReady.request,'id')&&h.initialReady.request.id!==ready.id||ready.status!=='ready'||ready.executionClaim!==null||!emptyDelivery(ready)||!noRefusal(ready)||
    ready.revision!==1||ready.createdAt!==ready.updatedAt||!(iso(ready.updatedAt)<=iso(h.initialReady.receivedAt))||ready.history.length!==1||
    !equal(ready.history[0],{event:'ready',actor:ready.createdBy,at:ready.createdAt,detail:'Evidence-backed SEO task recorded in Sites Operator for later implementation; no GitHub Issue required.'})||!identity(ready,s)||
    !ownedScope(s,ready,h.ownerScope,false,iso(h.initialReady.receivedAt))||
    !Array.isArray(h.attempts)||h.attempts.length===0)return null;
 let priorClaim=checkClaim(ready,h.claim,iso(h.initialReady.receivedAt),now);
 if(!priorClaim)return null;
 let historical=validateAttempts(priorClaim,h.attempts,iso(h.claim.receivedAt),now,[],replay,0,!h.release);
 if(!historical)return null;
 let settled=historical.task,settledAt=historical.last;
 if(h.release){settled=checkCas(settled,h.release,settledAt,now,true,true);settledAt=iso(h.release.receivedAt);}
 if(!settled||settled.status!=='ready'||settled.executionClaim!==null)return null;
 // The old scored observation may differ from the actual source, as in the
 // explicitly authorized independent factual lane. Preserve both identities.
 const oldSource=h.attempts[0].sampleInput.source,oldRow=h.attempts[0].sampleInput.normalReviewSource;
 if(oldSource?.sourceRevision!==s.baseSha||oldRow?.url!==s.canonicalUrl||
    !h.attempts.every(a=>equal(a.sampleInput.source,oldSource)&&equal(a.sampleInput.normalReviewSource,oldRow)))return null;
 const priorRuns=new Set<string>([priorClaim.executionClaim.runId]),sourceRevisions=new Set<string>();
 for(const a of h.attempts)sourceRevisions.add(a.sampleInput.version.revision);
 const cycles=h.settledCycles??[];
 if(!Array.isArray(cycles)||cycles.length>63)return null;
 // Each older cycle was the ordinary previous live preflight. Recheck it
 // at its actual timestamps, and replay only its genuine distinct misses.
 for(const [i,cycle] of cycles.entries()){
   if(!exact(cycle,['ready','sourceReceivedAt','ownerScope','publicArtifact','optimization','actualAuthorizedRunner','noPriorDenialOrUncertainWrite',
      'newValueEvidence','independentQaConfirmed','claim','attempts',...(Object.hasOwn(cycle??{},'release')?['release']:[])])||
      !Array.isArray(cycle.attempts)||!cycle.attempts.length)return null;
   const history={settled,settledAt,priorRuns,historical,oldSource,oldRow,sourceRevisions};
   const preflight=currentReadyForHistory(s,history,{...cycle,source:s},now);
   if(!preflight)return null;
   const c=checkClaim(preflight.currentReady,cycle.claim,preflight.readyTime,now);
   if(!c||iso(c.executionClaim.claimedAt)-preflight.earliest>CURRENT_PREFLIGHT_MAX_MS||
      priorRuns.has(c.executionClaim.runId)||c.executionClaim.actor!==cycle.actualAuthorizedRunner)return null;
   const next=validateAttempts(c,cycle.attempts,iso(cycle.claim.receivedAt),now,historical.prior,replay,i+1,!cycle.release);
   if(!next)return null;
   settled=next.task;settledAt=next.last;
   if(cycle.release){settled=checkCas(settled,cycle.release,settledAt,now,true,true);settledAt=iso(cycle.release.receivedAt);}
   if(!settled||settled.status!=='ready'||settled.executionClaim!==null)return null;
   for(const a of cycle.attempts){
     if(!equal(a.sampleInput.source,oldSource)||!equal(a.sampleInput.normalReviewSource,oldRow)||
        sourceRevisions.has(a.sampleInput.version.revision))return null;
     sourceRevisions.add(a.sampleInput.version.revision);
   }
   historical=next;priorRuns.add(c.executionClaim.runId);
 }
 return {settled,settledAt,priorRuns,historical,oldSource,oldRow,sourceRevisions};
 }catch{return null;}
}
export function verifyHistoricalResumeEvidence(h:TrustedResumeEvidence['historical'],replay:Replay):boolean{return verifiedHistory(h,replay,Date.now())!==null;}

// Reuse the exact existing parse5 canonical document, not the older body
// extractor's narrow robots regex. Parsed attrs are HTML-decoded and include
// quoted/unquoted syntax. Only this resume admission is narrowed.
function indexableResumeDocument(document:any):boolean {
 const pending=[document];
 while(pending.length){
   const node=pending.pop();
   if(node?.tagName==='meta'){
     const attr=(name:string)=>String(node.attrs?.find((a:any)=>a.name===name)?.value??'').trim().toLowerCase();
     const name=attr('name'),http=attr('http-equiv');
     const crawler=name==='robots'||name==='googlebot'||name.startsWith('googlebot-')||name==='bingbot'||name.startsWith('bingbot-')||http==='x-robots-tag';
     if(crawler&&attr('content').split(/[\s,;]+/).some((d:string)=>d==='noindex'||d==='none'))return false;
   }
   if(Array.isArray(node?.childNodes))pending.push(...node.childNodes);
   if(Array.isArray(node?.content?.childNodes))pending.push(...node.content.childNodes);
 }
 return true;
}
const exactOptTarget=(target:any,source:SourceIdentity)=>typeof target==='string'&&publicArticleUrl(target,source.origin)===target&&
 (target===source.canonicalUrl||target.replace(/\/$/,'')===source.canonicalUrl.replace(/\/$/,''));

function currentReadyForHistory(s:SourceIdentity,history:VerifiedHistory,l:ResumePreflightLive,now:number){
 try{
 if(!history||!l||!equal(s,l.source))return null;
 const {settled,settledAt}=history;
 const currentReady=receipt(l.ready,now),readyTime=iso(l.ready?.receivedAt),p=l.publicArtifact,
  sourceAt=iso(l.sourceReceivedAt),publicAt=iso(p?.receivedAt),optAt=iso(l.optimization?.receivedAt),ownerAt=Date.parse(l.ownerScope?.snapshot?.taskReadTime),
  opt=receipt(l.optimization,now),optReq=l.optimization?.request;
 if(!currentReady||!exact(l.ready.request,['id'])||l.ready.request.id!==settled.id||
    ![sourceAt,publicAt,optAt,ownerAt,readyTime].every(t=>settledAt<t&&t<=readyTime)||
    !sameExcept(settled,currentReady,[])||!identity(currentReady,l.source)||!noRefusal(currentReady)||!emptyDelivery(currentReady)||
    !ownedScope(l.source,currentReady,l.ownerScope,true,readyTime)||
    !p||p.inventoryCanonicalMatch!==true||p.url!==s.canonicalUrl||p.status!==200||typeof p.contentType!=='string'||!/^text\/html(?:;|$)/i.test(p.contentType)||
    !(p.xRobots===null||typeof p.xRobots==='string'&&!/noindex|none/i.test(p.xRobots))||typeof p.rawHtml!=='string'||!hex(p.rawSha)||digest(p.rawHtml)!==p.rawSha||!exactScopeCanonical(p.rawHtml,s.canonicalUrl,indexableResumeDocument)||
    !isObj(optReq)||!Object.keys(optReq).every(k=>['siteId','articleId','targetUrl','metricLimit','eventLimit'].includes(k))||
    optReq.siteId!==currentReady.siteId||(!Object.hasOwn(optReq,'articleId')&&!Object.hasOwn(optReq,'targetUrl'))||
    Object.hasOwn(optReq,'articleId')&&optReq.articleId!==currentReady.articleIds[0]||
    Object.hasOwn(optReq,'targetUrl')&&optReq.targetUrl!==s.canonicalUrl||
    ['metricLimit','eventLimit'].some(k=>Object.hasOwn(optReq,k)&&(!Number.isSafeInteger(optReq[k])||optReq[k]<1||optReq[k]>100))||
    opt?.site?.id!==currentReady.siteId||opt.site.repository!==s.repository||opt.site.productionUrl!==s.origin+'/'||opt.site.status!=='active'||
    opt.articleId!==currentReady.articleIds[0]||!exactOptTarget(opt.targetUrl,s)||
    opt.scope!=='article'||opt.articleTrackingAvailable!==true||opt.changeAllowed!==true||opt.activeOptimization!==null||opt.cooldownUntil!==null||
    l.noPriorDenialOrUncertainWrite!==true||!str(l.actualAuthorizedRunner)||!str(l.newValueEvidence)||l.independentQaConfirmed!==true)return null;
 const policy=s.publicSamplePolicyVersion??CLEF_SAMPLE_POLICY_V1;
 const actual=finalDraftSample(s.canonicalUrl,s.origin,p.rawHtml,policy);
 if(!actual||actual.fullSha!==s.publicFullSha||actual.excerptSha!==s.publicExcerptSha||knownSamplePolicy(actual.samplePolicyVersion)!==policy)return null;
 const earliest=Math.min(sourceAt,publicAt,optAt,ownerAt,readyTime);
 return {history,currentReady,readyTime,earliest};

 }catch{return null;}
}
function verifiedCurrentReady(h:TrustedResumeEvidence['historical'],l:ResumePreflightLive,replay:Replay,now:number){
 const history=verifiedHistory(h,replay,now);
 return history?currentReadyForHistory(h.source,history,l,now):null;
}
export function verifyResumePreflight(h:TrustedResumeEvidence['historical'],l:ResumePreflightLive,replay:Replay):boolean{
 const now=Date.now(),p=verifiedCurrentReady(h,l,replay,now);return !!p&&now-p.earliest<=CURRENT_PREFLIGHT_MAX_MS;
}
export function checkResumedEditingBinding(e:TrustedResumeEvidence,input:any,replay:Replay):boolean {
 try{
 const now=Date.now(),h=e?.historical,l=e?.live,s=h?.source,preflight=verifiedCurrentReady(h,l,replay,now);
 if(!preflight)return false;
 const {history,currentReady,readyTime,earliest}=preflight,{priorRuns,historical,oldSource,oldRow,sourceRevisions}=history;
 const activeClaim=checkClaim(currentReady,l.claim,readyTime,now);
 if(!activeClaim||iso(activeClaim.executionClaim.claimedAt)-earliest>CURRENT_PREFLIGHT_MAX_MS||priorRuns.has(activeClaim.executionClaim.runId)||activeClaim.executionClaim.actor!==l.actualAuthorizedRunner)return false;
 const active=validateAttempts(activeClaim,l.attempts,iso(l.claim.receivedAt),now,historical.prior,replay,priorRuns.size,false);
 if(!active||active.prior.length>=64||active.task.status!=='in_progress'||iso(active.task.executionClaim.expiresAt)<=now||
    !equal(input?.currentTask,active.task)||input.expectedTaskRevision!==active.task.revision||input.workerActor!==l.actualAuthorizedRunner||
    !equal(input.normalPriorAttempts,active.prior)||!equal(input.source,oldSource)||!equal(input.normalReviewSource,oldRow)||
    !l.attempts.every(a=>equal(a.sampleInput.source,oldSource)&&equal(a.sampleInput.normalReviewSource,oldRow))||
    input.version?.siteId!==s.siteId||input.version.taskId!==active.task.id||input.version.canonicalUrl!==s.canonicalUrl||input.version.origin!==s.origin||
    input.version.workerRun!==active.task.executionClaim.runId||input.version.revision===s.blobSha||!equal(input.version,l.candidate?.version)||l.candidate.sourcePath!==s.path||
    !hex(l.candidate.rawArtifactSha)||l.candidate.artifactConfirmedFromSource!==true||typeof l.candidate.sourceBytes!=='string'||gitBlob(l.candidate.sourceBytes)!==input.version.revision||typeof (input.basis==='source_text'?input.finalText:input.finalHtml)!=='string'||
    digest(input.basis==='source_text'?input.finalText:input.finalHtml)!==l.candidate.rawArtifactSha||
    sourceRevisions.has(input.version.revision)||l.attempts.some(a=>a.sampleInput.version.revision===input.version.revision))return false;
 return true;
 }catch{return false;}
}

// A positive release requires the actual new invocation envelope, not a score in the candidate.
export function matchingResumedNative(e:TrustedResumeEvidence,input:any):boolean {
 try{const n=e.live.candidate.native,r=receipt(n!,Date.now()),t=input.currentTask,at=iso(n?.receivedAt),previous=e.live.attempts.at(-1)?.cas.receivedAt??e.live.claim.receivedAt;
 return !!r&&iso(previous)<at&&iso(t.executionClaim.claimedAt)<=at&&at<iso(t.executionClaim.expiresAt)&&equal(n?.request,input.request)&&equal(r,input.response);
 }catch{return false;}
}

// Keep the exact typed pass proof private to the verified receipt chain. A
// caller cannot opt into ignoring history with a flag or arbitrary event.
// The expected request is derived by the trusted direct plan from the actual
// witnessed native review, not parsed from free-form history text.
const verifiedPassTasks=new WeakMap<object,Readonly<{event:string;actor:string;at:string;detail:string}>>();
export function verifyResumedPassReceipt(before:any,e:Envelope,expected:any,after:number):any|null {
 try{
 const t=receipt(e,Date.now()),at=iso(e.receivedAt),c=before?.executionClaim,ev=expected?.appendHistory;
 if(!t||!exact(expected,['id','expectedRevision','claimRunId','appendHistory'])||
    !exact(ev,['actor','event','detail'])||ev.event!=='draft_editorial_pass_pending_release'||!str(ev.detail)||ev.detail.length>2000||
    before?.status!=='in_progress'||!emptyDelivery(before)||!noRefusal(before)||
    expected.id!==before.id||expected.expectedRevision!==before.revision||expected.claimRunId!==c?.runId||ev.actor!==c?.actor||
    !equal(e.request,expected)||!(iso(c.claimedAt)<=after&&after<at&&after<=iso(t.updatedAt)&&iso(t.updatedAt)<=at&&at<iso(c.expiresAt))||
    t.revision!==before.revision+1||t.status!=='in_progress'||!emptyDelivery(t)||
    !sameExcept(before,t,['revision','updatedAt','executionClaim','history'])||
    // The claim and update endpoints expose different non-durable audit
    // wrappers; sameExcept ignores only these existing fields. emptyDelivery
    // above still rejects recoveryRequired:true on either receipt.
    !Array.isArray(t.history)||!equal(t.history.slice(0,-1),before.history)||!equal(t.history.at(-1),{...ev,at:t.updatedAt})||
    !noRefusal(t,t.history.at(-1))||
    !equal(t.executionClaim,{...c,heartbeatAt:t.updatedAt,expiresAt:new Date(iso(t.updatedAt)+iso(c.expiresAt)-iso(c.heartbeatAt)).toISOString()})||
    !(at<iso(t.executionClaim.expiresAt)))return null;
 verifiedPassTasks.set(t,Object.freeze({...t.history.at(-1)}));
 return t;
 }catch{return null;}
}

// Check only an actual successful write-ahead CAS for the existing direct
// server contract. It is not a merge, release, or permission assertion.
export function verifyResumedCheckpointReceipt(before:any,e:Envelope,expected:any,after:number):any|null {
 try{const t=receipt(e,Date.now()),at=iso(e.receivedAt),c=before.executionClaim,pass=verifiedPassTasks.get(before);
 if(!t||!equal(e.request,expected)||!(after<=iso(expected.gitOperationCheckpoint.updatedAt)&&iso(expected.gitOperationCheckpoint.updatedAt)<=at)||!(after<at&&after<=iso(t.updatedAt)&&iso(t.updatedAt)<=at&&at<iso(c.expiresAt))||
    t.revision!==before.revision+1||t.status!=='in_progress'||!emptyDelivery({...t,gitOperationCheckpoint:null})||!noRefusal(t,pass)||
    !sameExcept(before,t,['gitOperationCheckpoint','revision','updatedAt','executionClaim'])||!equal(t.gitOperationCheckpoint,expected.gitOperationCheckpoint)||
    t.executionClaim?.runId!==c.runId||t.executionClaim.actor!==c.actor||t.executionClaim.claimedAt!==c.claimedAt||
    t.executionClaim.heartbeatAt!==t.updatedAt||!(at<iso(t.executionClaim.expiresAt))||
    iso(t.executionClaim.expiresAt)-iso(t.executionClaim.heartbeatAt)!==iso(c.expiresAt)-iso(c.heartbeatAt))return null;
 if(pass)verifiedPassTasks.set(t,pass);
 return t;
 }catch{return null;}
}
