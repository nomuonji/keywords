import { createHash } from 'node:crypto';
import { articleRoute, publicArticleUrl, samplePlainBody, finalDraftSample, type ReviewCandidate } from './editorial-public-triage.js';
import { CLEF_REPAIR_MAX_VALUE_RISK, isNativeRepairRubric } from './editorial-repair-queue.js';

type Version = { siteId:string; taskId:string; canonicalUrl:string; origin:string; revision:string; workerRun:string };
type Source = { observedAt:string; excerptSha:string };
type Basis = 'source_text'|'rendered_html';
type Sample = NonNullable<ReturnType<typeof finalDraftSample>> & {basis?:Basis; rawTextSha?:string};
export type WorkerDraftReview = Version & {basis?:Basis; rawTextSha?:string; source:Source; fullSha:string; excerptSha:string; valueRisk:number; claimRisk:number};
const risk=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=1;
const hex=(v:string)=>/^[0-9a-f]{64}$/.test(v);
const same=(a:Version,b:Version)=>a.siteId===b.siteId&&a.taskId===b.taskId&&a.canonicalUrl===b.canonicalUrl&&a.origin===b.origin&&a.revision===b.revision&&a.workerRun===b.workerRun;
const sourceMatches=(a:Source,b:Source)=>a.observedAt===b.observedAt&&a.excerptSha===b.excerptSha;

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
 const p=input.sourceProof, txt=input.finalText;
 if(!p?.version||!same(v,p.version)||![v.siteId,v.taskId,v.workerRun].every(id=>typeof id==='string'&&id.trim())||!/^([0-9a-f]{40}|[0-9a-f]{64})$/.test(v.revision)
    ||p.completeInPublicationOrder!==true||p.publicArticleConfirmed!==true||Buffer.byteLength(txt)>500000
    ||/^\s*---(?:\r?\n|$)/.test(txt)||/<\/?[a-z][\w:-]*(?:\s|\/?>)/i.test(txt))return null;
 const rawTextSha=createHash('sha256').update(txt).digest('hex');
 if(!hex(p.rawTextSha??'')||rawTextSha!==p.rawTextSha)return null;
 const body=samplePlainBody(txt);if(!body||body.fullSha!==p.fullSha)return null;
 return {...body,basis:'source_text',rawTextSha,excerptSha:createHash('sha256').update(body.excerpt).digest('hex')};
}

// Only the normal authorized editorial worker calls this after reading the whole
// article and its sources, checking privacy/publication intent, and receiving the
// REAL response to its single exact editing sample. Never use pasted scores or
// individual excerpts chosen by the author in place of that call. It is a worker
// editorial decision, not a signed model receipt, public quality result or merge gate.
export function editingWorkReceipt(args:{version:Version; source:Source; sample:Sample; request:{nonSensitive:boolean;excerpts:string[]}; response:any}):WorkerDraftReview|null{
 const {version:v,source,sample,request,response}=args;
 if(!v.siteId||!v.taskId||!v.workerRun||!/^([0-9a-f]{40}|[0-9a-f]{64})$/.test(v.revision)||!hex(source.excerptSha)||!Number.isFinite(Date.parse(source.observedAt))||
    !sample||!hex(sample.fullSha)||!hex(sample.excerptSha)||request?.nonSensitive!==true||request?.excerpts?.length!==1||
    request.excerpts[0]!==sample.excerpt||!isNativeRepairRubric(response)||!Array.isArray(response.results)||response.results.length!==1)return null;
 const r=response.results[0];
 if(sample.basis==='source_text'&&(!sample.rawTextSha||!hex(sample.rawTextSha)))return null;
 if(!risk(r?.valueRisk)||!risk(r?.claimRisk)||r.valueRisk>CLEF_REPAIR_MAX_VALUE_RISK)return null;
 return {...v,...(sample.basis==='source_text'?{basis:'source_text' as const,rawTextSha:sample.rawTextSha}:{}),source:{...source},fullSha:sample.fullSha,excerptSha:sample.excerptSha,valueRisk:r.valueRisk,claimRisk:r.claimRisk};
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
  if(r?.state==='awaiting_release'&&r.current.siteId===siteId&&r.current.canonicalUrl===row.url&&p&&s&&same(p,r.current)&&
    (p.basis??'rendered_html')===(s.basis??'rendered_html')&&
    (s.basis!=='source_text'||(!!s.rawTextSha&&hex(s.rawTextSha)&&p.rawTextSha===s.rawTextSha))&&
    sourceMatches(p.source,row)&&hex(s.fullSha)&&p.fullSha===s.fullSha&&p.excerptSha===s.excerptSha&&
    risk(p.valueRisk)&&p.valueRisk<=CLEF_REPAIR_MAX_VALUE_RISK&&risk(p.claimRisk))passedAwaitingRelease.push(row);
  else needsRewrite.push(row);
 }
 return {needsRewrite,passedAwaitingRelease,counts:{needsRewrite:needsRewrite.length,passedAwaitingRelease:passedAwaitingRelease.length}};
}
