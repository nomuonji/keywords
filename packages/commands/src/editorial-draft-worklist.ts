import { finalDraftSample, type ReviewCandidate } from './editorial-public-triage.js';
import { CLEF_REPAIR_MAX_VALUE_RISK, isNativeRepairRubric } from './editorial-repair-queue.js';

type Version = { siteId:string; taskId:string; canonicalUrl:string; origin:string; revision:string; workerRun:string };
type Source = { observedAt:string; excerptSha:string };
type Sample = NonNullable<ReturnType<typeof finalDraftSample>>;
export type WorkerDraftReview = Version & {source:Source; fullSha:string; excerptSha:string; valueRisk:number; claimRisk:number};
const risk=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=1;
const hex=(v:string)=>/^[0-9a-f]{64}$/.test(v);
const same=(a:Version,b:Version)=>a.siteId===b.siteId&&a.taskId===b.taskId&&a.canonicalUrl===b.canonicalUrl&&a.origin===b.origin&&a.revision===b.revision&&a.workerRun===b.workerRun;
const sourceMatches=(a:Source,b:Source)=>a.observedAt===b.observedAt&&a.excerptSha===b.excerptSha;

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
 if(!risk(r?.valueRisk)||!risk(r?.claimRisk)||r.valueRisk>CLEF_REPAIR_MAX_VALUE_RISK)return null;
 return {...v,source:{...source},fullSha:sample.fullSha,excerptSha:sample.excerptSha,valueRisk:r.valueRisk,claimRisk:r.claimRisk};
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
    sourceMatches(p.source,row)&&hex(s.fullSha)&&p.fullSha===s.fullSha&&p.excerptSha===s.excerptSha&&
    risk(p.valueRisk)&&p.valueRisk<=CLEF_REPAIR_MAX_VALUE_RISK&&risk(p.claimRisk))passedAwaitingRelease.push(row);
  else needsRewrite.push(row);
 }
 return {needsRewrite,passedAwaitingRelease,counts:{needsRewrite:needsRewrite.length,passedAwaitingRelease:passedAwaitingRelease.length}};
}
