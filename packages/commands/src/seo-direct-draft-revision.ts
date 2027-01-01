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
  run:z.unknown(),jobs:z.unknown(),artifact:z.unknown(),
  zipDigest:z.string().max(64),artifactEntries:z.array(z.string().max(300)).length(1),
  html:z.string().max(128_000),htmlSha:z.string().max(64),
  rawRequest:z.unknown(),rawResponse:z.unknown(),stashBlob:z.string().max(40),
  oldSource:source,newSource:source,newCommit:z.unknown(),
  incrementalCompare:z.unknown(),cumulativeCompare:z.unknown(),
  rationale:z.string().trim().min(20).max(240)
}).strict();
type Proof=z.infer<typeof directDraftRevisionEvidenceShape>;
type CP=NonNullable<SeoTaskRecord['gitOperationCheckpoint']>;
type RevisionHistory={
  version:'direct-draft-revision-v1';previous:CP;newHead:string;newUpdatedAt:string;prNumber:number;receiptId:string;fullSha:string;providerRequestSha:string;
  htmlSha:string;artifactDigest:string;runId:number;artifactId:number;stashBlob:string;oldSourceBlob:string;newSourceBlob:string;rationale:string;
};
const previousEvents=new Set(['ready','worker_claimed','git_operation_started','git_checkpoint_started','worker_git_handoff_intent','git_checkpoint_handoff_intent','direct_repository_batch_pr_open','editorial_review_unmet','editorial_review_below_quality_target']);
function safePath(t:SeoTaskRecord,cp:CP):string|null{
  if(t.siteId!==SITE||t.repo!==REPO||t.taskType!=='revise'||t.targetUrls?.length!==1||cp.paths.length!==1)return null;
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
      !(at(d.previous.updatedAt)<=at(d.newUpdatedAt)&&at(d.newUpdatedAt)<=at(e.at))||e.actor!==actor||out.length>0&&(d.previous.headSha!==out.at(-1)!.newHead||d.previous.updatedAt!==out.at(-1)!.newUpdatedAt||d.prNumber!==out[0].prNumber)||
      out.some(x=>x.receiptId===d.receiptId||x.fullSha===d.fullSha||x.providerRequestSha===d.providerRequestSha||x.newHead===d.newHead||x.previous.headSha===d.newHead))return null;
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
function oldBuild(p:Proof,cp:CP,scoredAt:number):boolean{
  const run=p.run,artifact=p.artifact,jobs=p.jobs;
  if(!obj(run)||!Number.isSafeInteger(run.id)||run.id<1||run.repository?.full_name!==REPO||run.head_repository?.full_name!==REPO||run.path!=='.github/workflows/editorial-check.yml'||run.name!=='Editorial checks'||run.event!=='pull_request'||run.head_sha!==cp.headSha||
    run.head_branch!==cp.branch||run.status!=='completed'||run.conclusion!=='success'||!(at(run.updated_at)<=scoredAt)||
    !obj(artifact)||!Number.isSafeInteger(artifact.id)||artifact.id<1||artifact.expired!==false||
    !/^editorial-pages-[a-f0-9]{40}$/.test(artifact.name??'')||artifact.digest!=='sha256:'+p.zipDigest||!hex(p.zipDigest,64)||
    artifact.workflow_run?.id!==run.id||artifact.workflow_run?.repository_id!==run.repository?.id||artifact.workflow_run?.head_repository_id!==run.repository?.id||artifact.workflow_run?.head_branch!==cp.branch||artifact.workflow_run?.head_sha!==cp.headSha||
    !(at(artifact.created_at)<=scoredAt)||!obj(jobs)||!arr(jobs.jobs)||jobs.jobs.length!==1)return false;
  const j=jobs.jobs[0],needed=['Run existing content audit','Build static site','Select exact changed public pages','Retain only the changed public editorial pages'];
  return j?.status==='completed'&&j.conclusion==='success'&&arr(j.steps)&&needed.every(name=>j.steps.filter((s:any)=>s?.name===name&&s.conclusion==='success').length===1);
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
  if(!n||!obj(commit)||commit.sha!==next.headSha||!hex(commit.tree?.sha)||!arr(commit.parents)||commit.parents.length!==1||commit.parents[0]?.sha!==cp.headSha||
    !compare(p.incrementalCompare,cp.headSha,next.headSha,cp.paths[0],1)||!compare(p.cumulativeCompare,cp.baseSha,next.headSha,cp.paths[0],chain.length+2))return null;
  const route=target.replace(ORIGIN,''),zipEntry=p.artifactEntries[0];
  if(zipEntry!=='index.html'&&zipEntry!=='dist'+route+'index.html'||!hex(p.htmlSha,64)||sha(p.html)!==p.htmlSha||!hex(p.stashBlob))return null;
  const sample=finalDraftSample(target,ORIGIN,p.html,CLEF_SAMPLE_POLICY_V3);
  if(!sample||!sample.excerpt.includes(n.old.replace(/\s+/g,' ').trim()))return null;
  const receipt=(p.rawResponse as any)?.publicReceipt,scoredAt=at(receipt?.payload?.scoredAt);
  if(!(at(cp.updatedAt)<=scoredAt&&scoredAt<=at(p.observedAt))||!oldBuild(p,cp,scoredAt))return null;
  const scope={siteId:SITE,repository:REPO,canonicalUrl:target,bodyExtractorVersion:requiredPublicExtractorVersion(target)??null};
  const native=signedOrdinaryNativeProjection(p.rawRequest,p.rawResponse,scope,sample,CLEF_SAMPLE_POLICY_V3,[{from:at(c.claimedAt),to:at(c.expiresAt)}],now);
  if(!native||receipt.payload.valueRisk<=CLEF_REPAIR_MAX_VALUE_RISK||chain.some(x=>x.receiptId===receipt.payload.receiptId||x.fullSha===sample.fullSha||x.providerRequestSha===receipt.payload.providerRequestSha))return null;
  const detail=JSON.stringify({version:'direct-draft-revision-v1',previous:cp,newHead:next.headSha,newUpdatedAt:next.updatedAt,prNumber:(p.pr as any).number,receiptId:receipt.payload.receiptId,fullSha:sample.fullSha,
    providerRequestSha:receipt.payload.providerRequestSha,htmlSha:p.htmlSha,artifactDigest:p.zipDigest,runId:(p.run as any).id,artifactId:(p.artifact as any).id,stashBlob:p.stashBlob,oldSourceBlob:p.oldSource.sha,newSourceBlob:p.newSource.sha,rationale:p.rationale});
  return detail.length<=2000?{detail,prNumber:(p.pr as any).number}:null;
 }catch{return null;}
}
// Existing normal merge remains unchanged except a revised direct chain may
// only complete its original independently verified draft PR.
export function directDraftRevisionPrNumber(t:SeoTaskRecord,settled=false):number|null|undefined{
  if(!t.history.some(h=>h.event===DIRECT_DRAFT_REVISION_EVENT))return undefined;
  if(!t.gitOperationCheckpoint||settled&&(t.status!=='completed'||t.gitOperationCheckpoint.phase!=='handed_off'||t.deliveryHandoff.state!=='merged'))return null;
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
