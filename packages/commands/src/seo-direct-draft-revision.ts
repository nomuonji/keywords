import {createHash} from 'node:crypto';
import {isDeepStrictEqual as equal} from 'node:util';
import {z} from 'zod';
import type {SeoTaskRecord} from '../../db/src/site-operations-schema.js';
import {finalDraftSample} from './editorial-public-triage.js';
import {CLEF_SAMPLE_POLICY_V3} from './editorial-sample-policy.js';
import {CLEF_REPAIR_MAX_VALUE_RISK,requiredPublicExtractorVersion} from './editorial-repair-queue.js';
import {signedOrdinaryNativeProjection,signedProviderPayload} from './editorial-signed-public-observation.js';
import {hasRecordedSeoTaskRefusal} from './seo-task-refusal.js';

// Existing direct delivery uses actual same-run Worker observations, not a
// server GitHub attestation. This narrow write-ahead extension preserves that
// trust model and verifies the real native receipt and deterministic render.
export const DIRECT_DRAFT_REVISION_EVENT='direct_draft_revision_intent';
export const DIRECT_DRAFT_RETIREMENT_EVENT='direct_draft_revision_retired';
const MARK='Direct-Repo-Batch: v1\n';
const SITE='wiki-whisky-media-en',REPO='nomuonji/whisky-media-en',ORIGIN='https://whisky-en.antonbase.com';
const str=(v:unknown):v is string=>typeof v==='string';
const hex=(v:unknown,n=40):v is string=>str(v)&&new RegExp('^[a-f0-9]{'+n+'}$').test(v);
const obj=(v:unknown):v is Record<string,any>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const arr=(v:unknown):v is any[]=>Array.isArray(v);
const at=(v:unknown)=>str(v)?Date.parse(v):NaN;
const sha=(s:string)=>createHash('sha256').update(s).digest('hex');
const blob=(s:string)=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');
const exactKeys=(v:unknown,keys:string[])=>obj(v)&&equal(Object.keys(v).sort(),[...keys].sort());

const source=z.object({path:z.string().max(240),ref:z.string().max(40),sha:z.string().max(40),content:z.string().max(128_000)}).strict();
export const directDraftRevisionEvidenceShape=z.object({
  observedAt:z.string().max(40),
  repository:z.unknown(),pr:z.unknown(),allPrs:z.array(z.unknown()).length(1),
  // Deliberately no adverse/positive/unknown reviews for this first scope.
  reviews:z.array(z.unknown()).length(0),reviewThreads:z.array(z.unknown()).length(0),
  branchRef:z.unknown(),mainRef:z.unknown(),preview:z.unknown(),
  run:z.unknown(),jobs:z.unknown(),artifact:z.unknown(),buildMergeCommit:z.unknown(),
  zipDigest:z.string().max(64),artifactEntries:z.array(z.string().max(300)).length(1),
  html:z.string().max(128_000),htmlSha:z.string().max(64),
  rawRequest:z.unknown(),rawResponse:z.unknown(),stashBlob:z.string().max(40),
  oldSource:source,newSource:source,newCommit:z.unknown(),
  incrementalCompare:z.unknown(),cumulativeCompare:z.unknown(),
  rationale:z.string().trim().min(20).max(240)
}).strict();
type Proof=z.infer<typeof directDraftRevisionEvidenceShape>;
export const directDraftCompletionEvidenceShape=directDraftRevisionEvidenceShape.pick({observedAt:true,pr:true,run:true,jobs:true,artifact:true,buildMergeCommit:true,zipDigest:true,artifactEntries:true,html:true,htmlSha:true,rawRequest:true,rawResponse:true,stashBlob:true}).extend({source}).strict();
export const directDraftRetirementEvidenceShape=directDraftCompletionEvidenceShape.extend({
  repository:z.unknown(),allPrs:z.array(z.unknown()).length(1),reviews:z.array(z.unknown()).length(0),reviewThreads:z.array(z.unknown()).length(0),
  branchRef:z.unknown(),mainRef:z.unknown(),preview:z.unknown(),cumulativeCompare:z.unknown()
}).strict();
type BuildProof=Pick<Proof,'run'|'jobs'|'artifact'|'buildMergeCommit'|'zipDigest'>;
type CP=NonNullable<SeoTaskRecord['gitOperationCheckpoint']>;
type RevisionHistory={
  version:'direct-draft-revision-v1';previous:CP;newHead:string;newUpdatedAt:string;prNumber:number;receiptId:string;fullSha:string;providerRequestSha:string;
  htmlSha:string;artifactDigest:string;runId:number;artifactId:number;stashBlob:string;oldSourceBlob:string;newSourceBlob:string;rationale:string;
};
const previousEvents=new Set(['ready','worker_claimed','git_operation_started','git_checkpoint_started','worker_git_handoff_intent','git_checkpoint_handoff_intent','direct_repository_batch_pr_open','editorial_review_unmet','editorial_review_below_quality_target']);
function safePath(t:SeoTaskRecord,cp:CP,requireTaskType=true):string|null{
  if(t.siteId!==SITE||t.repo!==REPO||requireTaskType&&t.taskType!=='revise'||t.targetUrls?.length!==1||!arr(cp.paths)||cp.paths.length!==1)return null;
  const m=/^src\/content\/(whiskies|distilleries)\/([a-z0-9]+(?:-[a-z0-9]+)*)\.json$/.exec(cp.paths[0]);
  if(!m)return null;
  const route=ORIGIN+'/'+(m[1]==='whiskies'?'whisky':'distillery')+'/'+m[2]+'/';
  return t.targetUrls[0]===route?route:null;
}
function readHistory(t:SeoTaskRecord,cp:CP,settled=false):RevisionHistory[]|null{
  if(!arr(t.history)||!t.history.length||t.history.length>100||t.history[0]?.event!=='ready'||t.history.filter(h=>h.event==='worker_claimed').length!==1||
    t.history.filter(h=>['git_operation_started','git_checkpoint_started'].includes(h.event)).length>1||
    t.history.filter(h=>['worker_git_handoff_intent','git_checkpoint_handoff_intent'].includes(h.event)).length>1||
    t.history.filter(h=>h.event==='direct_repository_batch_pr_open').length>1||
    t.history.some((h,i)=>!Number.isFinite(at(h.at))||i>0&&at(h.at)<at(t.history[i-1].at))||
    t.history.some(h=>!previousEvents.has(h.event)&&h.event!==DIRECT_DRAFT_REVISION_EVENT&&!(settled&&['direct_repository_batch_merged','production_rendered_body_verified','deployment_verified','production_verified','clef_native_retrospective'].includes(h.event))))return null;
  const actor=t.executionClaim?.actor??(settled?t.history.find(h=>h.event==='worker_claimed')?.actor:undefined);
  if(!actor)return null;
  const out:RevisionHistory[]=[];
  for(const e of t.history){
    if(e.event!==DIRECT_DRAFT_REVISION_EVENT)continue;
    let d:any;try{d=JSON.parse(e.detail);}catch{return null;}
    if(!exactKeys(d,['version','previous','newHead','newUpdatedAt','prNumber','receiptId','fullSha','providerRequestSha','htmlSha','artifactDigest','runId','artifactId','stashBlob','oldSourceBlob','newSourceBlob','rationale'])||
      d.version!=='direct-draft-revision-v1'||!obj(d.previous)||d.previous.phase!=='handoff_intent'||d.previous.baseSha!==cp.baseSha||d.previous.runId!==cp.runId||d.previous.branch!==cp.branch||
      d.previous.transport!==cp.transport||!equal(d.previous.paths,cp.paths)||!str(d.previous.detail)||!d.previous.detail.startsWith(MARK)||
      !hex(d.previous.headSha)||!hex(d.newHead)||d.previous.headSha===d.newHead||
      !Number.isSafeInteger(d.prNumber)||d.prNumber<1||!Number.isSafeInteger(d.runId)||d.runId<1||!Number.isSafeInteger(d.artifactId)||d.artifactId<1||
      ![d.receiptId,d.fullSha,d.providerRequestSha,d.htmlSha,d.artifactDigest].every(x=>hex(x,64))||!hex(d.stashBlob)||!hex(d.oldSourceBlob)||!hex(d.newSourceBlob)||d.oldSourceBlob===d.newSourceBlob||!str(d.rationale)||!d.rationale.trim()||d.rationale.length>240||
      !(at(d.previous.updatedAt)<=at(d.newUpdatedAt)&&at(d.newUpdatedAt)<=at(e.at))||e.actor!==actor||out.length>0&&(d.previous.headSha!==out.at(-1)!.newHead||d.previous.updatedAt!==out.at(-1)!.newUpdatedAt||d.prNumber!==out[0].prNumber||d.oldSourceBlob!==out.at(-1)!.newSourceBlob)||
      out.some(x=>x.artifactDigest===d.artifactDigest||x.htmlSha===d.htmlSha||x.artifactId===d.artifactId||x.runId===d.runId||x.oldSourceBlob===d.newSourceBlob||x.newSourceBlob===d.newSourceBlob||x.receiptId===d.receiptId||x.fullSha===d.fullSha||x.providerRequestSha===d.providerRequestSha||x.newHead===d.newHead||x.previous.headSha===d.newHead))return null;
    out.push(d as RevisionHistory);
  }
  if(out.length&&(out.at(-1)!.newHead!==cp.headSha||!settled&&out.at(-1)!.newUpdatedAt!==cp.updatedAt))return null;
  return out;
}
function refMatches(v:unknown,ref:string,head:string):boolean {
  return obj(v)&&v.ref==='refs/heads/'+ref&&v.object?.type==='commit'&&v.object.sha===head;
}
function sameDraft(v:unknown,t:SeoTaskRecord,cp:CP,detailed=true):boolean {
  return obj(v)&&Number.isSafeInteger(v.number)&&v.number>0&&v.state==='open'&&v.draft===true&&v.merged_at===null&&(!detailed||v.merged===false)&&
    v.html_url==='https://github.com/'+t.repo+'/pull/'+v.number&&v.head?.repo?.full_name===t.repo&&v.head?.ref===cp.branch&&v.head.sha===cp.headSha&&
    v.base?.repo?.full_name===t.repo&&v.base.ref==='main'&&v.base.sha===cp.baseSha&&(!detailed||v.changed_files===1);
}
function compare(v:unknown,base:string,head:string,path:string,count:number):boolean{
  return obj(v)&&v.repository_full_name===REPO&&v.base===base&&v.head===head&&v.status==='ahead'&&v.ahead_by===count&&v.behind_by===0&&v.total_commits===count&&v.too_large!==true&&
    v.base_commit?.sha===base&&v.merge_base_commit?.sha===base&&arr(v.files)&&v.files.length===1&&v.files[0]?.filename===path&&v.files[0]?.status==='modified'&&v.files[0]?.previous_filename==null&&Number.isSafeInteger(v.files[0]?.changes)&&v.files[0].changes>0;
}
function skippedPreview(v:unknown,cp:CP):boolean{
  if(!obj(v)||v.site?.id!==SITE||v.site.repository!==REPO||v.site.registryDeploymentProvider!=='cloudflare_pages')return false;
  const project=v.cloudflare?.project,s=project?.source,ds=v.cloudflare?.deployments;
  if(!project||project.name!=='whisky-media-en'||project.productionBranch!=='main'||!arr(project.domains)||!project.domains.includes('whisky-en.antonbase.com')||
    s?.type!=='github'||s.owner!=='nomuonji'||s.repoName!=='whisky-media-en'||s.previewDeploymentSetting!=='custom'||
    !arr(s.previewBranchExcludes)||!s.previewBranchExcludes.includes('seo/*')||!arr(ds))return false;
  const matches=ds.filter(d=>d?.trigger?.branch===cp.branch&&d.trigger.commitHash===cp.headSha);
  return matches.length===1&&matches[0].environment==='preview'&&matches[0].skipped===true&&matches[0].skipReason==='branch_config'&&
    arr(matches[0].aliases)&&matches[0].aliases.length===0&&arr(matches[0].stages)&&matches[0].stages.length>0&&matches[0].stages.every((s:any)=>s?.status==='idle');
}
function oldBuild(p:BuildProof,cp:CP,scoredAt:number,prNumber:number):boolean{
  const run=p.run,artifact=p.artifact,jobs=p.jobs;
  if(!obj(run)||!Number.isSafeInteger(run.id)||run.id<1||run.repository?.full_name!==REPO||run.head_repository?.full_name!==REPO||run.path!=='.github/workflows/editorial-check.yml'||run.name!=='Editorial checks'||run.event!=='pull_request'||run.head_sha!==cp.headSha||
    run.head_branch!==cp.branch||run.status!=='completed'||run.conclusion!=='success'||!(at(run.updated_at)<=scoredAt)||
    !obj(artifact)||!Number.isSafeInteger(artifact.id)||artifact.id<1||artifact.expired!==false||
    !/^editorial-pages-[a-f0-9]{40}$/.test(artifact.name??'')||artifact.digest!=='sha256:'+p.zipDigest||!hex(p.zipDigest,64)||
    artifact.workflow_run?.id!==run.id||artifact.workflow_run?.repository_id!==run.repository?.id||artifact.workflow_run?.head_repository_id!==run.repository?.id||artifact.workflow_run?.head_branch!==cp.branch||artifact.workflow_run?.head_sha!==cp.headSha||
    !(at(artifact.created_at)<=scoredAt)||!obj(jobs)||!arr(jobs.jobs)||jobs.jobs.length!==1||
    !obj(p.buildMergeCommit)||p.buildMergeCommit.sha!==artifact.name.slice('editorial-pages-'.length)||
    !arr(p.buildMergeCommit.parents)||p.buildMergeCommit.parents.length!==2||p.buildMergeCommit.parents[0]?.sha!==cp.baseSha||p.buildMergeCommit.parents[1]?.sha!==cp.headSha||
    !arr(run.pull_requests)||run.pull_requests.length>1)return false;
  // GitHub legitimately returns [] on some pull_request runs. The actual
  // merge object above binds the checkout to the original base in either case.
  if(run.pull_requests.length){
    const pr=run.pull_requests[0],side=(v:any,ref:string,head:string)=>v?.ref===ref&&v.sha===head&&v.repo?.id===run.repository.id&&v.repo?.url==='https://api.github.com/repos/'+REPO;
    if(pr?.number!==prNumber||!side(pr.head,cp.branch,cp.headSha!)||!side(pr.base,'main',cp.baseSha))return false;
  }
  const j=jobs.jobs[0],needed=['Run existing content audit','Build static site','Select exact changed public pages','Retain only the changed public editorial pages'];
  return j?.run_id===run.id&&j.head_sha===cp.headSha&&(run.run_attempt===undefined&&j.run_attempt===undefined||Number.isSafeInteger(run.run_attempt)&&run.run_attempt>0&&j.run_attempt===run.run_attempt)&&j.status==='completed'&&j.conclusion==='success'&&arr(j.steps)&&needed.every(name=>j.steps.filter((s:any)=>s?.name===name&&s.conclusion==='success').length===1);
}
function sourceNotes(p:Proof,cp:CP,next:CP):{old:string;next:string}|null{
  const path=cp.paths[0],a=p.oldSource,b=p.newSource;
  if(a.path!==path||b.path!==path||a.ref!==cp.headSha||b.ref!==next.headSha||!hex(a.sha)||!hex(b.sha)||a.sha===b.sha||blob(a.content)!==a.sha||blob(b.content)!==b.sha)return null;
  let x:any,y:any;try{x=JSON.parse(a.content);y=JSON.parse(b.content);}catch{return null;}
  if(!obj(x)||!obj(y)||!str(x.notes)||!str(y.notes)||!y.notes.trim()||x.notes.replace(/\s+/g,' ').trim()===y.notes.replace(/\s+/g,' ').trim())return null;
  const {notes:old,...others}=x,{notes:nextNote,...newOthers}=y;
  // No price/stock/labels/keys/IDs/hub effects in this witnessed single-record scope.
  const oldLiteral=JSON.stringify(old),newLiteral=JSON.stringify(nextNote),pieces=a.content.split(oldLiteral);
  if(pieces.length!==2||pieces[0]+newLiteral+pieces[1]!==b.content||!equal(others,newOthers)||/[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?:api[_ -]?key|password|access[_ -]?token|マイナンバー|電話番号|生年月日|住所|本名|病歴|患者氏名)\s*[:：]|\b(?:\d[ -]?){13,19}\b|[\u0000-\u0008\u000b\u000c\u000e-\u001f]/i.test(nextNote))return null;
  return {old,next:nextNote};
}
export function validateDirectDraftRevision(t:SeoTaskRecord,next:CP,raw:unknown,now=Date.now()):{detail:string;prNumber:number}|null{
 try{
  if(Buffer.byteLength(JSON.stringify(raw),'utf8')>256_000)return null;
  const p=directDraftRevisionEvidenceShape.parse(raw),cp=t.gitOperationCheckpoint,c=t.executionClaim,d=t.deliveryHandoff;
  if(!cp||!c||!d||t.status!=='in_progress'||(t as SeoTaskRecord&{recoveryRequired?:boolean}).recoveryRequired||!t.gitOperationCheckpointRequired||
    t.completedAt!==null||t.resultCommitSha!==null||t.deploymentVerification?.status!=='pending'||t.deploymentVerification.checkedAt!==null||t.deploymentVerification.deployedCommitSha!==null||
    d.state!=='none'||d.validationSummary!==''||d.lastError!==''||[d.branch,d.headSha,d.baseSha,d.handedOffAt,d.prNumber,d.prUrl,d.updatedAt].some(x=>x!==null)||
    hasRecordedSeoTaskRefusal(t)||t.history.some(h=>/refus|denied|safety_write_rejected|authorization_denied|review_required/i.test(h.event))||
    cp.phase!=='handoff_intent'||next.phase!=='handoff_intent'||cp.transport!=='prepared'||next.transport!==cp.transport||
    cp.branch!=='seo/'+t.id||next.branch!==cp.branch||cp.runId!==c.runId||next.runId!==c.runId||cp.baseSha!==next.baseSha||!equal(cp.paths,next.paths)||
    !cp.detail.startsWith(MARK)||!next.detail.startsWith(MARK)||!hex(cp.baseSha)||!hex(cp.headSha)||!hex(next.headSha)||next.headSha===cp.headSha||next.headSha===cp.baseSha||
    !(at(c.claimedAt)<=at(cp.updatedAt)&&at(cp.updatedAt)<=now&&now<at(c.expiresAt))||
    !(at(cp.updatedAt)<=at(p.observedAt)&&at(p.observedAt)<=now&&now-at(p.observedAt)<=5*60_000)||
    !(at(p.observedAt)<=at(next.updatedAt)&&at(next.updatedAt)<=now))return null;
  const target=safePath(t,cp),chain=readHistory(t,cp);
  if(!target||!chain||t.history.length>96||chain.some(x=>x.newHead===next.headSha)||!obj(p.repository)||p.repository.full_name!==REPO||p.repository.private!==true||p.repository.visibility!=='private'||p.repository.archived!==false||p.repository.default_branch!=='main'||
    !sameDraft(p.pr,t,cp)||!sameDraft(p.allPrs[0],t,cp,false)||(p.pr as any).number!==(p.allPrs[0] as any).number||chain.length>0&&(p.pr as any).number!==chain[0].prNumber||
    !refMatches(p.branchRef,cp.branch,cp.headSha)||!refMatches(p.mainRef,'main',cp.baseSha)||!skippedPreview(p.preview,cp))return null;
  const n=sourceNotes(p,cp,next),commit=p.newCommit;
  if(!n||chain.length>0&&p.oldSource.sha!==chain.at(-1)!.newSourceBlob||chain.some(x=>x.oldSourceBlob===p.newSource.sha||x.newSourceBlob===p.newSource.sha)||!obj(commit)||commit.sha!==next.headSha||!hex(commit.tree?.sha)||!arr(commit.parents)||commit.parents.length!==1||commit.parents[0]?.sha!==cp.headSha||
    !compare(p.incrementalCompare,cp.headSha,next.headSha,cp.paths[0],1)||!compare(p.cumulativeCompare,cp.baseSha,next.headSha,cp.paths[0],chain.length+2))return null;
  const route=target.replace(ORIGIN,''),zipEntry=p.artifactEntries[0];
  if(zipEntry!=='index.html'&&zipEntry!=='dist'+route+'index.html'||!hex(p.htmlSha,64)||sha(p.html)!==p.htmlSha||!hex(p.stashBlob))return null;
  const sample=finalDraftSample(target,ORIGIN,p.html,CLEF_SAMPLE_POLICY_V3);
  if(!sample||!sample.excerpt.includes(n.old.replace(/\s+/g,' ').trim()))return null;
  const receipt=(p.rawResponse as any)?.publicReceipt,scoredAt=at(receipt?.payload?.scoredAt);
  if(!(at(cp.updatedAt)<=scoredAt&&scoredAt<=at(p.observedAt))||!oldBuild(p,cp,scoredAt,(p.pr as any).number)||
    chain.some(x=>x.artifactDigest===p.zipDigest||x.htmlSha===p.htmlSha||x.artifactId===(p.artifact as any).id||x.runId===(p.run as any).id))return null;
  const scope={siteId:SITE,repository:REPO,canonicalUrl:target,bodyExtractorVersion:requiredPublicExtractorVersion(target)??null};
  const native=signedOrdinaryNativeProjection(p.rawRequest,p.rawResponse,scope,sample,CLEF_SAMPLE_POLICY_V3,[{from:at(c.claimedAt),to:at(c.expiresAt)}],now);
  if(!native||receipt.payload.valueRisk<=CLEF_REPAIR_MAX_VALUE_RISK||chain.some(x=>x.receiptId===receipt.payload.receiptId||x.fullSha===sample.fullSha||x.providerRequestSha===receipt.payload.providerRequestSha))return null;
  const detail=JSON.stringify({version:'direct-draft-revision-v1',previous:cp,newHead:next.headSha,newUpdatedAt:next.updatedAt,prNumber:(p.pr as any).number,receiptId:receipt.payload.receiptId,fullSha:sample.fullSha,
    providerRequestSha:receipt.payload.providerRequestSha,htmlSha:p.htmlSha,artifactDigest:p.zipDigest,runId:(p.run as any).id,artifactId:(p.artifact as any).id,stashBlob:p.stashBlob,oldSourceBlob:p.oldSource.sha,newSourceBlob:p.newSource.sha,rationale:p.rationale});
  return detail.length<=2000?{detail,prNumber:(p.pr as any).number}:null;
 }catch{return null;}
}
// A revised head may not be merged on a generic "checked" flag. Reuse
// exact current build, source and native verification before merge, then
// verify the same transient proof against the actual merged PR on completion.
export function validateDirectDraftCompletion(t:SeoTaskRecord,raw:unknown,mergedSha?:string,now=Date.now()):boolean{
 try{
  if(Buffer.byteLength(JSON.stringify(raw),'utf8')>256_000)return false;
  const p=directDraftCompletionEvidenceShape.parse(raw),cp=t.gitOperationCheckpoint,c=t.executionClaim;
  if(!cp||!c||t.status!=='in_progress'||t.deliveryHandoff.state!=='none'||cp.phase!=='handoff_intent'||cp.runId!==c.runId||
    hasRecordedSeoTaskRefusal(t)||!(at(c.claimedAt)<=now&&now<at(c.expiresAt))||
    !(at(cp.updatedAt)<=at(p.observedAt)&&at(p.observedAt)<=now&&now-at(p.observedAt)<=5*60_000))return false;
  const target=safePath(t,cp),chain=readHistory(t,cp),pr=p.pr;
  if(!target||!chain?.length||!obj(pr)||pr.number!==chain[0].prNumber)return false;
  if(mergedSha===undefined){if(!sameDraft(pr,t,cp))return false;}
  else if(!hex(mergedSha)||!sameDraft({...pr,state:'open',draft:true,merged:false,merged_at:null},t,cp)||
    pr.state!=='closed'||pr.merged!==true||pr.merge_commit_sha!==mergedSha||
    !(at(pr.merged_at)<=at(p.observedAt)))return false;
  const src=p.source;
  if(src.path!==cp.paths[0]||src.ref!==cp.headSha||src.sha!==chain.at(-1)!.newSourceBlob||blob(src.content)!==src.sha||
    !hex(p.stashBlob)||!hex(p.htmlSha,64)||sha(p.html)!==p.htmlSha||
    !['index.html','dist'+target.replace(ORIGIN,'')+'index.html'].includes(p.artifactEntries[0]))return false;
  const parsed=JSON.parse(src.content),sample=finalDraftSample(target,ORIGIN,p.html,CLEF_SAMPLE_POLICY_V3);
  if(!str(parsed?.notes)||!parsed.notes.trim()||!sample||!sample.excerpt.includes(parsed.notes.replace(/\s+/g,' ').trim()))return false;
  const receipt=(p.rawResponse as any)?.publicReceipt,scoredAt=at(receipt?.payload?.scoredAt);
  if(!(at(cp.updatedAt)<=scoredAt&&scoredAt<=at(p.observedAt))||mergedSha!==undefined&&!(scoredAt<=at(pr.merged_at))||
    !oldBuild(p,cp,scoredAt,pr.number)||chain.some(x=>x.artifactDigest===p.zipDigest||x.htmlSha===p.htmlSha||x.artifactId===(p.artifact as any).id||x.runId===(p.run as any).id||
      x.receiptId===receipt?.payload?.receiptId||x.fullSha===sample.fullSha||x.providerRequestSha===receipt?.payload?.providerRequestSha))return false;
  const scope={siteId:SITE,repository:REPO,canonicalUrl:target,bodyExtractorVersion:requiredPublicExtractorVersion(target)??null};
  return !!signedOrdinaryNativeProjection(p.rawRequest,p.rawResponse,scope,sample,CLEF_SAMPLE_POLICY_V3,[{from:at(c.claimedAt),to:at(c.expiresAt)}],now)&&receipt.payload.valueRisk<=CLEF_REPAIR_MAX_VALUE_RISK;
 }catch{return false;}
}
// The ordinary release-only proposed CAS has already removed the claim. The
// original exact claim event, prior server-reserved revision chain and explicit
// final unmet event are the only accepted unpublished retirement history.
function retirementChain(t:SeoTaskRecord,retired=false){
  const cp=t.gitOperationCheckpoint,d=t.deliveryHandoff,v=t.deploymentVerification;
  if(!exactKeys(cp,['phase','runId','transport','branch','baseSha','headSha','paths','detail','updatedAt'])||
    !exactKeys(d,['state','validationSummary','updatedAt','lastError','handedOffAt','baseSha','headSha','branch','prUrl','prNumber'])||
    !exactKeys(v,['status','productionUrl','deployedCommitSha','checkedAt','detail'])||
    !arr(t.targetUrls)||!arr(t.articleIds)||!t.articleIds.every(x=>str(x)&&/^[A-Za-z0-9_-]{1,100}$/.test(x))||new Set(t.articleIds).size!==t.articleIds.length||
    !cp||!d||!v||!str(cp.detail)||!str(v.detail)||!safePath(t,cp,!retired)||cp.phase!=='handoff_intent'||cp.transport!=='prepared'||!cp.detail.startsWith(MARK)||
    cp.branch!=='seo/'+t.id||!hex(cp.baseSha)||!hex(cp.headSha)||t.status!==(retired?'superseded':'proposed')||
    t.executionClaim!==null||t.completedAt!==null||t.resultCommitSha!==null||v.status!=='pending'||v.productionUrl!==t.targetUrls[0]||v.checkedAt!==null||v.deployedCommitSha!==null||
    d.state!=='none'||d.validationSummary!==''||d.lastError!==''||[d.branch,d.headSha,d.baseSha,d.handedOffAt,d.prNumber,d.prUrl,d.updatedAt].some(x=>x!==null)||
    !arr(t.history)||hasRecordedSeoTaskRefusal(t))return null;
  const h=retired?t.history.slice(0,-1):t.history;
  const misses=['editorial_review_unmet','editorial_review_below_quality_target'];
  if(h.length<4||h[0]?.event!=='ready'||h[1]?.event!=='worker_claimed'||!misses.includes(h.at(-1)?.event??''))return null;
  const c=h[1],unmet=h.at(-1)!,from=at(c.at),prefix='Claimed execution with ephemeral run '+cp.runId+'; lease expires ';
  // The existing direct lane can also record its ordinary start/intent/PR
  // history and each typed prior miss. Permit only their original order,
  // same actor and an immediate reserved revision after any recorded miss.
  const middle=h.slice(2,-1);
  if(middle.some(e=>e?.actor!==c.actor))return null;
  for(const allowed of [['git_operation_started','git_checkpoint_started'],['worker_git_handoff_intent','git_checkpoint_handoff_intent'],['direct_repository_batch_pr_open']]){
    if(allowed.includes(middle[0]?.event??''))middle.shift();
  }
  for(let i=0;i<middle.length;i++){
    if(misses.includes(middle[i]?.event??''))i++;
    if(middle[i]?.event!==DIRECT_DRAFT_REVISION_EVENT)return null;
  }
  if(!str(c.actor)||!c.actor.trim()||unmet.actor!==c.actor||!str(c.detail)||!c.detail.startsWith(prefix)||!c.detail.endsWith('.'))return null;
  const expiryText=c.detail.slice(prefix.length,-1),to=at(expiryText),lease=(to-from)/60_000;
  if(!Number.isFinite(to)||new Date(to).toISOString()!==expiryText||!Number.isSafeInteger(lease)||lease<15||lease>180||
    !(at(h[0].at)<=from&&from<=at(cp.updatedAt)&&at(cp.updatedAt)<=at(unmet.at)&&at(unmet.at)<to)||
    !retired&&t.updatedAt!==unmet.at)return null;
  const chain=readHistory({...t,history:h},cp,true);
  if(!chain?.length||chain.at(-1)!.newUpdatedAt!==cp.updatedAt||chain.some(r=>!(from<=at(r.previous.updatedAt)&&at(r.newUpdatedAt)<=at(unmet.at))))return null;
  return {cp,chain,actor:c.actor,from,to,unmetAt:unmet.at};
}
const retirementKeys=['version','prNumber','headSha','sourceBlob','closedAt','receiptId','fullSha','providerRequestSha','htmlSha','artifactDigest','runId','artifactId','stashBlob'];
function distinctFinal(chain:RevisionHistory[],v:any){
  return !chain.some(x=>x.receiptId===v.receiptId||x.fullSha===v.fullSha||x.providerRequestSha===v.providerRequestSha||
    x.htmlSha===v.htmlSha||x.artifactDigest===v.artifactDigest||x.artifactId===v.artifactId||x.runId===v.runId||x.stashBlob===v.stashBlob);
}
// Existing closed-draft retirement is a terminal disposition, not a release
// or permission to rescore. The exact same proof can be checked while the
// PR is still open before the authorized Manager closes it. The server
// accepts only the later actually closed-unmerged state.
export function validateDirectDraftRetirement(t:SeoTaskRecord,raw:unknown,now=Date.now(),beforeClose=false):{detail:string;actor:string}|null{
 try{
  if(t.gitOperationCheckpointRequired!==true||Buffer.byteLength(JSON.stringify(raw),'utf8')>256_000)return null;
  const p=directDraftRetirementEvidenceShape.parse(raw),base=retirementChain(t);
  if(!base)return null;
  const {cp,chain,actor,from,to,unmetAt}=base,pr=p.pr,one=p.allPrs[0];
  if(!(at(unmetAt)<=at(p.observedAt)&&at(p.observedAt)<=now&&now-at(p.observedAt)<=5*60_000)||
    !obj(p.repository)||p.repository.full_name!==REPO||p.repository.private!==true||p.repository.visibility!=='private'||p.repository.archived!==false||p.repository.default_branch!=='main'||
    !obj(pr)||!obj(one)||pr.number!==chain[0].prNumber||one.number!==pr.number||
    !refMatches(p.branchRef,cp.branch,cp.headSha!)||!refMatches(p.mainRef,'main',cp.baseSha)||!skippedPreview(p.preview,cp)||
    !compare(p.cumulativeCompare,cp.baseSha,cp.headSha!,cp.paths[0],chain.length+1))return null;
  if(beforeClose){
    if(!sameDraft(pr,t,cp)||!sameDraft(one,t,cp,false)||pr.closed_at!==null||one.closed_at!==null)return null;
  }else if(pr.state!=='closed'||one.state!=='closed'||pr.merged!==false||pr.merged_at!==null||one.merged_at!==null||
    pr.closed_at!==one.closed_at||!(at(unmetAt)<=at(pr.closed_at)&&at(pr.closed_at)<=at(p.observedAt))||
    !sameDraft({...pr,state:'open'},t,cp)||!sameDraft({...one,state:'open'},t,cp,false))return null;
  const target=safePath(t,cp)!,src=p.source;
  if(src.path!==cp.paths[0]||src.ref!==cp.headSha||src.sha!==chain.at(-1)!.newSourceBlob||blob(src.content)!==src.sha||
    !hex(p.stashBlob)||!hex(p.htmlSha,64)||sha(p.html)!==p.htmlSha||
    !['index.html','dist'+target.replace(ORIGIN,'')+'index.html'].includes(p.artifactEntries[0]))return null;
  const parsed=JSON.parse(src.content),sample=finalDraftSample(target,ORIGIN,p.html,CLEF_SAMPLE_POLICY_V3);
  if(!str(parsed?.notes)||!parsed.notes.trim()||!sample||!sample.excerpt.includes(parsed.notes.replace(/\s+/g,' ').trim()))return null;
  const receipt=(p.rawResponse as any)?.publicReceipt,scoredAt=at(receipt?.payload?.scoredAt);
  if(!(at(cp.updatedAt)<=scoredAt&&scoredAt<=at(unmetAt))||!oldBuild(p,cp,scoredAt,pr.number))return null;
  const scope={siteId:SITE,repository:REPO,canonicalUrl:target,bodyExtractorVersion:requiredPublicExtractorVersion(target)??null};
  if(!signedOrdinaryNativeProjection(p.rawRequest,p.rawResponse,scope,sample,CLEF_SAMPLE_POLICY_V3,[{from,to}],now)||
    receipt.payload.valueRisk<=CLEF_REPAIR_MAX_VALUE_RISK)return null;
  const record={version:'direct-draft-retirement-v1',prNumber:pr.number,headSha:cp.headSha,sourceBlob:src.sha,closedAt:beforeClose?null:pr.closed_at,
    receiptId:receipt.payload.receiptId,fullSha:sample.fullSha,providerRequestSha:receipt.payload.providerRequestSha,
    htmlSha:p.htmlSha,artifactDigest:p.zipDigest,runId:(p.run as any).id,artifactId:(p.artifact as any).id,stashBlob:p.stashBlob};
  return distinctFinal(chain,record)?{detail:JSON.stringify(record),actor}:null;
 }catch{return null;}
}
// Read only the existing projected Task fields. A generic supersede, cancelled
// PR, false/malformed history or an unrelated target never releases ownership.
export function witnessedDirectDraftRetirement(t:SeoTaskRecord):boolean{
 try{
  if(!arr(t.history)||t.history.at(-1)?.event!==DIRECT_DRAFT_RETIREMENT_EVENT)return false;
  const base=retirementChain(t,true),event=t.history.at(-1)!;
  if(!base||event.actor!==base.actor)return false;
  const {cp,chain,unmetAt}=base,r=JSON.parse(event.detail);
  return exactKeys(r,retirementKeys)&&r.version==='direct-draft-retirement-v1'&&r.prNumber===chain[0].prNumber&&
    r.headSha===cp.headSha&&r.sourceBlob===chain.at(-1)!.newSourceBlob&&
    Number.isSafeInteger(r.runId)&&r.runId>0&&Number.isSafeInteger(r.artifactId)&&r.artifactId>0&&hex(r.stashBlob)&&
    [r.receiptId,r.fullSha,r.providerRequestSha,r.htmlSha,r.artifactDigest].every(x=>hex(x,64))&&
    at(unmetAt)<=at(r.closedAt)&&at(r.closedAt)<=at(event.at)&&distinctFinal(chain,r);
 }catch{return false;}
}

// Existing normal merge remains unchanged except a revised direct chain may
// only complete its original independently verified draft PR.
export function directDraftRevisionPrNumber(t:SeoTaskRecord,settled=false):number|null|undefined{
  if(!t.history.some(h=>h.event===DIRECT_DRAFT_REVISION_EVENT))return undefined;
  if(!t.gitOperationCheckpoint||!safePath(t,t.gitOperationCheckpoint,!settled)||settled&&(t.status!=='completed'||t.gitOperationCheckpoint.phase!=='handed_off'||t.deliveryHandoff.state!=='merged'))return null;
  const chain=readHistory(t,t.gitOperationCheckpoint,settled);
  return chain?.[0]?.prNumber??null;
}

// Called by the private Worker only after exact new PR/ref/artifact readback
// and complete prior-attempt exclusion evidence (public/history/stash). The
// existing scorer still owns quota and authentic native result admission.
export function directDraftRevisionSample(t:SeoTaskRecord,html:string,prior:{fullShas:readonly string[];providerRequestShas:readonly string[]},now=Date.now()){
 try{
  const cp=t.gitOperationCheckpoint,c=t.executionClaim;
  if(!cp||!c||t.status!=='in_progress'||t.deliveryHandoff.state!=='none'||cp.phase!=='handoff_intent'||cp.runId!==c.runId||
    !(at(c.claimedAt)<=now&&now<at(c.expiresAt))||hasRecordedSeoTaskRefusal(t))return null;
  const target=safePath(t,cp),chain=readHistory(t,cp);
  if(!target||!chain?.length||!arr(prior.fullShas)||!prior.fullShas.length||!prior.fullShas.every(x=>hex(x,64))||
    !arr(prior.providerRequestShas)||!prior.providerRequestShas.every(x=>hex(x,64)))return null;
  const sample=finalDraftSample(target,ORIGIN,html,CLEF_SAMPLE_POLICY_V3);
  if(!sample)return null;
  const providerRequestSha=sha(JSON.stringify(signedProviderPayload([sample.excerpt])));
  if(chain.some(x=>x.fullSha===sample.fullSha||x.providerRequestSha===providerRequestSha)||
    prior.fullShas.includes(sample.fullSha)||prior.providerRequestShas.includes(providerRequestSha))return null;
  return {sample,providerRequestSha};
 }catch{return null;}
}
