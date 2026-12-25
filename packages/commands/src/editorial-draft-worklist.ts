import { hasRecordedSeoTaskRefusal } from './seo-task-refusal.js';
import { createHash } from 'node:crypto';
import { articleRoute, publicArticleUrl, samplePlainBody, finalDraftSample, type ReviewCandidate } from './editorial-public-triage.js';
import { CLEF_REPAIR_MAX_VALUE_RISK, isNativeRepairRubric, requiredPublicExtractorVersion } from './editorial-repair-queue.js';

type Version = { siteId:string; taskId:string; canonicalUrl:string; origin:string; revision:string; workerRun:string };
type Source = { observedAt:string; excerptSha:string; bodyExtractorVersion?:string };
type Basis = 'source_text'|'rendered_html';
type Assignment = {actor:string; claimedAt:string; expiresAt:string; taskRevision:number};
type Sample = NonNullable<ReturnType<typeof finalDraftSample>> & {basis?:Basis; rawTextSha?:string; assignment?:Assignment};
export type WorkerDraftReview = Version & {basis?:Basis; rawTextSha?:string; assignment?:Assignment; source:Source; fullSha:string; excerptSha:string; valueRisk:number; claimRisk:number};
const risk=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=1;
const hex=(v:string)=>/^[0-9a-f]{64}$/.test(v);
const same=(a:Version,b:Version)=>a.siteId===b.siteId&&a.taskId===b.taskId&&a.canonicalUrl===b.canonicalUrl&&a.origin===b.origin&&a.revision===b.revision&&a.workerRun===b.workerRun;
const sourceMatches=(a:Source,b:Source,requiredVersion?:string)=>!!a&&!!b&&a.observedAt===b.observedAt&&a.excerptSha===b.excerptSha&&(!requiredVersion||(a.bodyExtractorVersion===requiredVersion&&b.bodyExtractorVersion===requiredVersion));

// Check facts from an already-authorized caller's CURRENT canonical task read.
 // An stdin envelope cannot authenticate the caller or establish a service role.
function activeSourceAssignment(input:any):Assignment|null {
 const t=input.currentTask,v=input.version,c=t?.executionClaim,cp=t?.gitOperationCheckpoint,now=Date.now();
 if(!t||t.id!==v.taskId||t.siteId!==v.siteId||!Array.isArray(t.targetUrls)||!t.targetUrls.includes(v.canonicalUrl)
    ||t.status!=='in_progress'||!Number.isSafeInteger(t.revision)||t.revision<1||t.revision!==input.expectedTaskRevision
    ||!Array.isArray(t.history)||t.history.some((h:any)=>typeof h?.event!=='string')||hasRecordedSeoTaskRefusal(t)
    ||!Object.hasOwn(t,'gitOperationCheckpoint')||(cp!==null&&(!cp||cp.runId!==v.workerRun||!['started','handoff_intent'].includes(cp.phase)))
    ||t.deliveryHandoff?.state!=='none'||!c||typeof input.workerActor!=='string'||!input.workerActor.trim()
    ||c.actor!==input.workerActor||c.runId!==v.workerRun||!(Date.parse(c.claimedAt)<=now)||!(Date.parse(c.expiresAt)>now))return null;
 return {actor:c.actor,claimedAt:c.claimedAt,expiresAt:c.expiresAt,taskRevision:t.revision};
}

// A local worker attestation, not proof that a caller is the active worker. The
// coordinator must separately obtain the real current version/claim and an
// independently resolved source snapshot; do not populate these from the receipt.
export function currentEditingSample(input:any):Sample|null {
 const v=input?.version;
 if(!v||typeof v.canonicalUrl!=='string'||typeof v.origin!=='string'||input.nonSensitive!==true||publicArticleUrl(v.canonicalUrl,v.origin)!==v.canonicalUrl||articleRoute(v.canonicalUrl)==='utility')return null;
 if(input.basis===undefined||input.basis==='rendered_html'){
   if(typeof input.finalHtml!=='string'||input.finalText!==undefined||input.sourceProof!==undefined)return null;
   return finalDraftSample(v.canonicalUrl,v.origin,input.finalHtml);
 }
 if(input.basis!=='source_text'||input.finalHtml!==undefined||typeof input.finalText!=='string')return null;
 // The library dossier boundary is established by the actual renderer, not a hand-prepared plain-text excerpt.
 if(requiredPublicExtractorVersion(v.canonicalUrl)==='library-editorial-v1')return null;
 const p=input.sourceProof, txt=input.finalText, assignment=activeSourceAssignment(input);
 if(!assignment)return null;
 if(!p?.version||!same(v,p.version)||![v.siteId,v.taskId,v.workerRun].every(id=>typeof id==='string'&&id.trim())||!/^([0-9a-f]{40}|[0-9a-f]{64})$/.test(v.revision)
    ||p.completeInPublicationOrder!==true||p.publicArticleConfirmed!==true||Buffer.byteLength(txt)>500000
    ||/^\s*---(?:\r?\n|$)/.test(txt)||/<\/?[a-z][\w:-]*(?:\s|\/?>)/i.test(txt))return null;
 const rawTextSha=createHash('sha256').update(txt).digest('hex');
 if(!hex(p.rawTextSha??'')||rawTextSha!==p.rawTextSha)return null;
 const body=samplePlainBody(txt);if(!body||body.fullSha!==p.fullSha)return null;
 return {...body,basis:'source_text',rawTextSha,assignment,excerptSha:createHash('sha256').update(body.excerpt).digest('hex')};
}

// Only the normal authorized editorial worker calls this after reading the whole
// article and its sources, checking privacy/publication intent, and receiving the
// REAL response to its single exact editing sample. Never use pasted scores or
// individual excerpts chosen by the author in place of that call. It is a worker
// editorial decision, not a signed model receipt, public quality result or merge gate.
export function editingWorkReceipt(args:{version:Version; source:Source; sample:Sample; request:{nonSensitive:boolean;excerpts:string[]}; response:any}):WorkerDraftReview|null{
 const {version:v,source,sample,request,response}=args;
 const requiredExtractorVersion=v?requiredPublicExtractorVersion(v.canonicalUrl):undefined;
 if(requiredExtractorVersion&&source?.bodyExtractorVersion!==requiredExtractorVersion)return null;
 if(requiredExtractorVersion==='library-editorial-v1'&&(sample?.basis??'rendered_html')!=='rendered_html')return null;
 if(!v||!source||!v.siteId||!v.taskId||!v.workerRun||!/^([0-9a-f]{40}|[0-9a-f]{64})$/.test(v.revision)||!hex(source.excerptSha)||!Number.isFinite(Date.parse(source.observedAt))||
    !sample||!hex(sample.fullSha)||!hex(sample.excerptSha)||request?.nonSensitive!==true||request?.excerpts?.length!==1||
    request.excerpts[0]!==sample.excerpt||!isNativeRepairRubric(response)||!Array.isArray(response.results)||response.results.length!==1)return null;
 const r=response.results[0];
 if(sample.basis==='source_text'&&(!sample.rawTextSha||!hex(sample.rawTextSha)||!sample.assignment||!(Date.parse(sample.assignment.expiresAt)>Date.now())))return null;
 if(!risk(r?.valueRisk)||!risk(r?.claimRisk)||r.valueRisk>CLEF_REPAIR_MAX_VALUE_RISK)return null;
 return {...v,...(sample.basis==='source_text'?{basis:'source_text' as const,rawTextSha:sample.rawTextSha,assignment:sample.assignment}:{}),source:{...source},fullSha:sample.fullSha,excerptSha:sample.excerptSha,valueRisk:r.valueRisk,claimRisk:r.claimRisk};
}

// Operational view. The input entries come from the coordinator/authorized worker's
// own authenticated execution records only, NOT from user-editable article text,
// PR descriptions or arbitrary SEO history entries. One existing site/repo batch at
// a time. No Firestore scan, model call or persisted deletion. Parent can run this
// against its private, verified staging entries while the canonical ledger is down.
export function splitEditorialWorklist(
 active:readonly ReviewCandidate[], siteId:string,
 byUrl:ReadonlyMap<string,{state:'awaiting_release'|'withdrawn'|'changed'|'failed'; current:Version;
    currentSample:Sample|null; review:WorkerDraftReview|null}>){
 const needsRewrite:ReviewCandidate[]=[],passedAwaitingRelease:ReviewCandidate[]=[];
 for(const row of active){
  const r=byUrl.get(row.url),p=r?.review,s=r?.currentSample;
  const requiredExtractorVersion=requiredPublicExtractorVersion(row.url);
  if((!requiredExtractorVersion||row.bodyExtractorVersion===requiredExtractorVersion)&&r?.state==='awaiting_release'&&r.current.siteId===siteId&&r.current.canonicalUrl===row.url&&p&&s&&same(p,r.current)&&
    (p.basis??'rendered_html')===(s.basis??'rendered_html')&&
    (requiredExtractorVersion!=='library-editorial-v1'||(s.basis??'rendered_html')==='rendered_html')&&
    (s.basis!=='source_text'||(!!s.rawTextSha&&hex(s.rawTextSha)&&p.rawTextSha===s.rawTextSha&&s.assignment&&p.assignment&&
      s.assignment.actor===p.assignment.actor&&s.assignment.claimedAt===p.assignment.claimedAt&&
      Number.isSafeInteger(p.assignment.taskRevision)&&p.assignment.taskRevision>0&&p.assignment.taskRevision<=s.assignment.taskRevision&&Date.parse(s.assignment.expiresAt)>Date.now()))&&
    sourceMatches(p.source,row,requiredExtractorVersion)&&hex(s.fullSha)&&p.fullSha===s.fullSha&&p.excerptSha===s.excerptSha&&
    risk(p.valueRisk)&&p.valueRisk<=CLEF_REPAIR_MAX_VALUE_RISK&&risk(p.claimRisk))passedAwaitingRelease.push(row);
  else needsRewrite.push(row);
 }
 return {needsRewrite,passedAwaitingRelease,counts:{needsRewrite:needsRewrite.length,passedAwaitingRelease:passedAwaitingRelease.length}};
}
