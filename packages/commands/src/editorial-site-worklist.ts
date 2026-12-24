import { value } from '../../db/src/firestore.js';
import { canonicalKey, type EditorialTriage } from './editorial-public-triage.js';
import { readEditorialRepairRouting } from './editorial-repair-queue.js';
import { extractVerifiedReleaseDocuments, validateVerifiedReleaseTasks } from './editorial-release-lookup.js';
import { verifiedLegacyPagesTargets } from './editorial-legacy-pages-binding.js';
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

// On-demand, single-site, read-only worklist. No score/queue write or claim.
export async function siteEditorialWorklist(siteId:string, siteUrl:string, raw:EditorialTriage,
  fetchRows:(body:any)=>Promise<unknown>, now=Date.now(), repository?:string) {
  try {
    const base=readEditorialRepairRouting(raw,canonicalKey,now), e=raw.queueRouting;
    if(!e||!base.counts||!e.inventoryComplete||!Array.isArray(e.manualHoldKeys)||
      e.manualHoldKeys.some(k=>typeof k!=='string'||!/^[a-f0-9]{32}$/.test(k)))return unavailable();
    if(e.heldLookupComplete&&e.releaseLookupComplete)return {status:'digest' as const,activeReviewQueue:base.activeReviewQueue};
    if(!raw.queue.some(q=>q.valueRisk>base.valueRiskMax)||!Array.isArray(raw.visits))return unavailable();
    const origin=new URL(siteUrl).origin;
    const keyFor=(s:unknown)=>{
      if(typeof s!=='string')throw Error('bad target');
      const u=new URL(s);
      if(u.protocol!=='https:'||u.origin!==origin||u.username||u.password||u.hash||u.search)throw Error('target scope');
      return canonicalKey(u.href);
    };
    const scoredKeys=new Set(raw.queue.map(q=>keyFor(q.url)));
    const fields=['siteId','repo','status','targetUrls','resultCommitSha','history','gitOperationCheckpoint','deploymentVerification'];
    const response=await fetchRows({structuredQuery:{from:[{collectionId:'seoTasks'}],where:{fieldFilter:{field:{fieldPath:'siteId'},op:'EQUAL',value:{stringValue:siteId}}},
      select:{fields:fields.map(fieldPath=>({fieldPath}))},limit:CAP}});
    const docs=extractVerifiedReleaseDocuments(response);
    if(!Array.isArray(response)||!docs.length||docs.length>=CAP)return unavailable();
    const readTime=response[0]?.readTime;
    if(!validDate(readTime)||Date.parse(readTime)<Date.parse(raw.capturedAt)||Date.parse(readTime)>Date.now()+1000||
      response.some(r=>r.readTime!==readTime))return unavailable();
    const ids=new Set<string>(),holds=new Set([...e.heldScoreKeys,...e.manualHoldKeys.filter(k=>scoredKeys.has(k))]);
    const releases=new Map<string,number>();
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
      // Off-origin historical HTML targets are admitted only with the exact
      // structured proof supplied by the existing internal publication verifier.
      // Unknown, unverified or legacy prose-only aliases still fail closed.
      const aliasProof=t.targetUrls.some((x:any)=>typeof x==='string'&&new URL(x).origin!==origin)
        ? verifiedLegacyPagesTargets(t,siteId,repository??'',siteUrl,Math.min(Date.parse(readTime),Date.now()))
        : null;
      const keys=t.targetUrls.map((url:string)=>keyFor(aliasProof?.targets.get(url)??url));
      // Identity-only binding proves the current repository/host identity, not
      // the old content or its release. Quarantine the entire mapped target:
      // it must never inherit the old release timestamp or qualify as a pass.
      const identityOnlyKeys=new Set<string>();
      if(aliasProof?.mode==='identity_only')
        for(const target of aliasProof.targets.values()){
          const k=keyFor(target);identityOnlyKeys.add(k);if(scoredKeys.has(k))holds.add(k);
        }
      const quarantine=()=>{for(const k of keys)if(scoredKeys.has(k))holds.add(k);};
      if(!states.has(t.status)||!Array.isArray(t.history)||t.history.some((h:any)=>typeof h?.event!=='string'||!h.event.trim())||
        !(t.gitOperationCheckpoint===null&&Object.hasOwn(d.fields.gitOperationCheckpoint,'nullValue')||phases.has(t.gitOperationCheckpoint?.phase))||
        !verification.has(t.deploymentVerification?.status)){quarantine();continue;}
      if(active.has(t.status)||hasRecordedSeoTaskRefusal(t)||t.gitOperationCheckpoint?.phase==='review_required'||
        ((t.status==='completed'||t.gitOperationCheckpoint?.phase==='handed_off')&&t.deploymentVerification.status!=='verified'))
        for(const k of keys)if(scoredKeys.has(k))holds.add(k);
      if(t.deploymentVerification.status==='verified'){
        // A superseded task can retain an earlier verified deployment. It is not a release
        // receipt under the completed-only contract and must not disable unrelated targets.
        try { validateVerifiedReleaseTasks([t],Math.min(Date.parse(readTime),Date.now())); }
        catch { quarantine();continue; }
        for(const k of keys)if(!identityOnlyKeys.has(k))releases.set(k,Math.max(releases.get(k)??0,Date.parse(t.deploymentVerification.checkedAt)));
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
    return {status:'site_tasks_verified' as const,sourceCapturedAt:raw.capturedAt,taskReadTime:readTime,activeReviewQueue:r.activeReviewQueue};
  }catch{return unavailable();}
}
