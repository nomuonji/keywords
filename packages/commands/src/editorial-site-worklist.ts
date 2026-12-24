import { value } from '../../db/src/firestore.js';
import { canonicalKey, type EditorialTriage } from './editorial-public-triage.js';
import { isNativeRepairRubric, readEditorialRepairRouting, CLEF_REPAIR_MAX_VALUE_RISK, CLEF_REPAIR_RUBRIC } from './editorial-repair-queue.js';
import { extractVerifiedReleaseDocuments, validateVerifiedReleaseTasks } from './editorial-release-lookup.js';
import { hasRecordedSeoTaskRefusal } from './seo-task-refusal.js';

const CAP=100;
const active=new Set(['proposed','ready','issued','in_progress']);
const states=new Set([...active,'completed','cancelled','superseded']);
const phases=new Set(['started','handoff_intent','handed_off','refused','review_required']);
const verification=new Set(['pending','verified','failed','not_required']);
// Refuse malformed encodings rather than allowing a permissive decoder to turn an unknown history into an empty one.
function validField(x:any):boolean {
  if(!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).length!==1)return false;
  if('nullValue' in x)return x.nullValue===null || x.nullValue==='NULL_VALUE';
  if('stringValue' in x)return typeof x.stringValue==='string';
  if('integerValue' in x)return /^-?\d+$/.test(String(x.integerValue));
  if('booleanValue' in x)return typeof x.booleanValue==='boolean';
  if('doubleValue' in x)return typeof x.doubleValue==='number'&&Number.isFinite(x.doubleValue);
  const t=x.arrayValue??x.mapValue;if(!t||typeof t!=='object'||Array.isArray(t))return false;
  if('arrayValue' in x)return !Object.keys(t).length||(Object.keys(t).length===1&&Array.isArray(t.values)&&t.values.every(validField));
  if('mapValue' in x)return !Object.keys(t).length||(Object.keys(t).length===1&&t.fields&&typeof t.fields==='object'&&!Array.isArray(t.fields)&&Object.values(t.fields).every(validField));
  return false;
}
const unavailable=()=>({status:'unavailable' as const,activeReviewQueue:[]});
const validDate=(s:unknown):s is string=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(s)&&Number.isFinite(Date.parse(s));
const sha256=(s:unknown):s is string=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s);
const sameKeys=(x:any,keys:string[])=>!!x&&typeof x==='object'&&!Array.isArray(x)&&
  Object.keys(x).sort().join('|')===keys.slice().sort().join('|');

// Only a typed receipt tied to the current canonical lease can move one exact
// observed URL out of the editing queue. This is not a public release receipt.
function verifiedPendingEditReceipt(task:any,taskId:string,url:string,row:any,now:number):{valueRisk:number;claimRisk:number}|null {
  const claim=task?.executionClaim, handoff=task?.deliveryHandoff;
  if(task?.status!=='in_progress'||!claim||typeof claim.actor!=='string'||!claim.actor||
    typeof claim.runId!=='string'||!claim.runId||!validDate(claim.claimedAt)||!validDate(claim.expiresAt)||
    Date.parse(claim.claimedAt)>now||Date.parse(claim.expiresAt)<=now||
    !Number.isSafeInteger(task.revision)||!Array.isArray(task.history)||handoff?.state!=='none')return null;
  let found:null|{valueRisk:number;claimRisk:number}=null;
  for(const h of task.history){
    if(h?.event!=='draft_editorial_pass_pending_release'||h.actor!==claim.actor||!validDate(h.at)||
      Date.parse(h.at)<Date.parse(claim.claimedAt)||Date.parse(h.at)>now||typeof h.detail!=='string')continue;
    let p:any;try{p=JSON.parse(h.detail);}catch{continue;}
    if(!sameKeys(p,['schema','siteId','taskId','canonicalUrl','workerRun','claim','taskRevisionBefore','source','final','requestExcerptSha','rubricVersion','clef']))continue;
    const cc=p.claim,src=p.source,fin=p.final,clef=p.clef;
    if(p.schema!=='clef-edit-pass/v1'||p.siteId!==task.siteId||p.taskId!==taskId||p.canonicalUrl!==url||
      p.workerRun!==claim.runId||!sameKeys(cc,['actor','runId','claimedAt','expiresAt'])||
      cc.actor!==claim.actor||cc.runId!==claim.runId||cc.claimedAt!==claim.claimedAt||cc.expiresAt!==claim.expiresAt||
      !Number.isSafeInteger(p.taskRevisionBefore)||p.taskRevisionBefore+1!==task.revision||
      !sameKeys(src,['observedAt','excerptSha'])||src.observedAt!==row.observedAt||src.excerptSha!==row.excerptSha||
      !sameKeys(fin,['fullSha','excerptSha'])||!sha256(fin.fullSha)||!sha256(fin.excerptSha)||
      !sha256(p.requestExcerptSha)||p.requestExcerptSha!==fin.excerptSha||
      p.rubricVersion!==CLEF_REPAIR_RUBRIC||!isNativeRepairRubric(clef)||
      !Array.isArray(clef.results)||clef.results.length!==1)continue;
    const result=clef.results[0];
    if(!sameKeys(result,['valueRisk','claimRisk'])||typeof result.valueRisk!=='number'||!Number.isFinite(result.valueRisk)||
      result.valueRisk<0||result.valueRisk>CLEF_REPAIR_MAX_VALUE_RISK||
      typeof result.claimRisk!=='number'||!Number.isFinite(result.claimRisk)||result.claimRisk<0||result.claimRisk>1)continue;
    found={valueRisk:result.valueRisk,claimRisk:result.claimRisk};
  }
  return found;
}


// On-demand, single-site, read-only worklist. No score/queue write or claim.
export async function siteEditorialWorklist(siteId:string, siteUrl:string, raw:EditorialTriage,
  fetchRows:(body:any)=>Promise<unknown>, now=Date.now()) {
  try {
    const base=readEditorialRepairRouting(raw,canonicalKey,now), e=raw.queueRouting;
    if(!e||!base.counts||!e.inventoryComplete||!Array.isArray(e.manualHoldKeys)||
      e.manualHoldKeys.some(k=>typeof k!=='string'||!/^[a-f0-9]{32}$/.test(k)))return unavailable();
    if(!raw.queue.some(q=>q.valueRisk>base.valueRiskMax))return {status:e.heldLookupComplete&&e.releaseLookupComplete?'digest' as const:'unavailable' as const,activeReviewQueue:base.activeReviewQueue,passedAwaitingRelease:[]};
    if(!Array.isArray(raw.visits))return unavailable();
    const origin=new URL(siteUrl).origin;
    const keyFor=(s:unknown)=>{
      if(typeof s!=='string')throw Error('bad target');
      const u=new URL(s);
      if(u.protocol!=='https:'||u.origin!==origin||u.username||u.password||u.hash||u.search)throw Error('target scope');
      return canonicalKey(u.href);
    };
    const scoredKeys=new Set(raw.queue.map(q=>keyFor(q.url)));
    const fields=['siteId','status','revision','targetUrls','history','executionClaim','deliveryHandoff','gitOperationCheckpoint','deploymentVerification'];
    const response=await fetchRows({structuredQuery:{from:[{collectionId:'seoTasks'}],where:{fieldFilter:{field:{fieldPath:'siteId'},op:'EQUAL',value:{stringValue:siteId}}},
      select:{fields:fields.map(fieldPath=>({fieldPath}))},limit:CAP}});
    const docs=extractVerifiedReleaseDocuments(response);
    if(!Array.isArray(response)||!docs.length||docs.length>=CAP)return unavailable();
    const readTime=response[0]?.readTime;
    if(!validDate(readTime)||Date.parse(readTime)<Date.parse(raw.capturedAt)||Date.parse(readTime)>Date.now()+1000||
      response.some(r=>r.readTime!==readTime))return unavailable();
    const ids=new Set<string>(),holds=new Set([...e.heldScoreKeys,...e.manualHoldKeys.filter(k=>scoredKeys.has(k))]);
    const releases=new Map<string,number>(), passed=new Map<string,{valueRisk:number;claimRisk:number}>();
    for(const d of docs as any[]){
      if(typeof d.name!=='string'||!/^projects\/[^/]+\/databases\/[^/]+\/documents\/seoTasks\/[^/]+$/.test(d.name)||ids.has(d.name))return unavailable();
      ids.add(d.name);
      if(!d.fields||typeof d.fields!=='object'||Array.isArray(d.fields)||
        fields.some(k=>Object.hasOwn(d.fields,k)&&!validField(d.fields[k])))return unavailable();
      // Never infer the scope of an incomplete/legacy receipt. Only exact site and URL identities
      // permit quarantining a row locally; malformed envelopes or unknown targets stop the site.
      if(!['siteId','targetUrls'].every(k=>Object.hasOwn(d.fields,k)))return unavailable();
      const t:any=Object.fromEntries(fields.filter(k=>Object.hasOwn(d.fields,k)).map(k=>[k,value(d.fields[k])]));
      if(t.siteId!==siteId||!Array.isArray(t.targetUrls)||!t.targetUrls.length)return unavailable();
      const keys=t.targetUrls.map(keyFor);
      const quarantine=()=>{for(const k of keys)if(scoredKeys.has(k))holds.add(k);};
      if(!states.has(t.status)||!Array.isArray(t.history)||t.history.some((h:any)=>typeof h?.event!=='string'||!h.event.trim())||
        !(t.gitOperationCheckpoint===null&&Object.hasOwn(d.fields.gitOperationCheckpoint,'nullValue')||phases.has(t.gitOperationCheckpoint?.phase))||
        !verification.has(t.deploymentVerification?.status)){quarantine();continue;}
      if(t.status==='in_progress'&&t.deliveryHandoff?.state==='none'&&Array.isArray(t.history)&&
        !hasRecordedSeoTaskRefusal(t)&&!['review_required','refused','handed_off'].includes(t.gitOperationCheckpoint?.phase)){
        for(const k of keys){
          if(!scoredKeys.has(k))continue;
          const row=raw.queue.find(q=>keyFor(q.url)===k);
          const receipt=row&&verifiedPendingEditReceipt(t,d.name.split('/').at(-1)!,row.url,row,now);
          if(receipt)passed.set(k,receipt);
        }
      }
      if(active.has(t.status)||hasRecordedSeoTaskRefusal(t)||t.gitOperationCheckpoint?.phase==='review_required'||
        ((t.status==='completed'||t.gitOperationCheckpoint?.phase==='handed_off')&&t.deploymentVerification.status!=='verified'))
        for(const k of keys)if(scoredKeys.has(k)&&!passed.has(k))holds.add(k);
      if(t.deploymentVerification.status==='verified'){
        // A superseded task can retain an earlier verified deployment. It is not a release
        // receipt under the completed-only contract and must not disable unrelated targets.
        try { validateVerifiedReleaseTasks([t],Math.min(Date.parse(readTime),Date.now())); }
        catch { quarantine();continue; }
        for(const k of keys)releases.set(k,Math.max(releases.get(k)??0,Date.parse(t.deploymentVerification.checkedAt)));
      }
    }
    const visits=raw.visits.map(v=>{
      const at=releases.get(v.key);if(!at||!v.routingObservation)return v;
      return {...v,routingObservation:{...v.routingObservation,lastKnownReleaseAt:Math.max(at,v.routingObservation.lastKnownReleaseAt??0)}};
    });
    const scoped={...raw,visits,queueRouting:{...e,heldLookupComplete:true,releaseLookupComplete:true,
      heldScoreKeys:[...holds],heldInScope:e.heldInScope+holds.size-e.heldScoreKeys.length}};
    const r=readEditorialRepairRouting(scoped,canonicalKey,now);
    if(!r.counts)return unavailable();
    const passedAwaitingRelease=[...passed.entries()].filter(([k])=>!holds.has(k)).map(([k,result])=>{
      const row=raw.queue.find(q=>keyFor(q.url)===k)!;
      return {url:row.url,valueRisk:result.valueRisk,claimRisk:result.claimRisk};
    });
    const passedKeys=new Set(passedAwaitingRelease.map(x=>keyFor(x.url)));
    const activeReviewQueue=r.activeReviewQueue.filter(row=>!passedKeys.has(keyFor(row.url)));
    return {status:'site_tasks_verified' as const,sourceCapturedAt:raw.capturedAt,taskReadTime:readTime,
      activeReviewQueue,passedAwaitingRelease,counts:{...r.counts,actionable:activeReviewQueue.length}};
  }catch{return unavailable();}
}
