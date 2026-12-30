import { legacyOwnerScopeUrl, signedPublicCanonicalJson, signedPublicSha, publicObservationOriginalScope, publicObservationScopeReusable, type RawSignedQ, type RawSignedV, type PublicObservationScope } from './editorial-signed-public-observation.js';
import { CLEF_SAMPLE_POLICY_V3 } from './editorial-sample-policy.js';

// Owner's migrated historical summary, explicitly NOT a signed/native receipt.
// This lane accepts only exact V3 full-body records (known old sample identity).
export const LEGACY_OWNER_KIND='legacy_owner_summary_v1' as const;
export const LEGACY_KOKENIWA_READING_PROFILE='kokeniwa-ja-reading-body-v1' as const;
export const LEGACY_OWNER_LIMIT=64;
export const LEGACY_OWNER_BYTES=96*1024;
const hex=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const obj=(v:unknown):v is Record<string,any>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:unknown,keys:string[])=>obj(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const risk=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=1;
const instant=(v:unknown):number=>typeof v==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(Date.parse(v)).toISOString()===v?Date.parse(v):NaN;
const optionalPast=(v:unknown,now:number)=>v===null||Number.isFinite(instant(v))&&instant(v)<=now;
const keys=['kind','siteId','repository','canonicalUrl','fullSha','samplePolicyVersion','valueRisk','claimRisk','sourcePageId','sourceBlockId','sourceCheckedAt','sourceScoredAt','sourceExcerptSha','sourceRubricVersion'];
export type LegacyOwnerRecord={kind:typeof LEGACY_OWNER_KIND;siteId:string;repository:string;canonicalUrl:string;fullSha:string;samplePolicyVersion:typeof CLEF_SAMPLE_POLICY_V3|null;
 valueRisk:number;claimRisk:number|null;sourcePageId:string;sourceBlockId:string;sourceCheckedAt:string|null;sourceScoredAt:string|null;sourceExcerptSha:string|null;sourceRubricVersion:string|null;sourceExtractorVersion?:typeof LEGACY_KOKENIWA_READING_PROFILE};
export type LegacyOwnerObservation={record:LegacyOwnerRecord;legacyId:string;observedAt:string;bodyExtractorVersion:string|null;scopeKind:PublicObservationScope['scopeKind'];priorIdentitySha:string|null;invalidatedAt:string|null;invalidatedFullSha:string|null;currentPublicFullSha?:string};
export function legacyOwnerRecord(raw:unknown,now=Date.now()):LegacyOwnerRecord|null{
 const hasProfile=obj(raw)&&Object.hasOwn(raw,'sourceExtractorVersion');
 if(!exact(raw,hasProfile?[...keys,'sourceExtractorVersion']:keys)||!obj(raw)||raw.kind!==LEGACY_OWNER_KIND||!(raw.samplePolicyVersion===CLEF_SAMPLE_POLICY_V3||raw.samplePolicyVersion===null)||
  typeof raw.siteId!=='string'||!/^[A-Za-z0-9_-]{1,100}$/.test(raw.siteId)||typeof raw.repository!=='string'||!/^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/.test(raw.repository)||raw.repository.split('/').some((x:string)=>x==='.'||x==='..')||
  hasProfile&&(raw.sourceExtractorVersion!==LEGACY_KOKENIWA_READING_PROFILE||raw.siteId!=='kokeniwa-japanese'||raw.repository!=='nomuonji/kokeniwa-japanese'||typeof raw.canonicalUrl!=='string'||!/^https:\/\/ja\.kokeniwa\.net\/blog\/[a-z0-9_-]+\/$/.test(raw.canonicalUrl))||
  !legacyOwnerScopeUrl({siteId:raw.siteId,repository:raw.repository,canonicalUrl:raw.canonicalUrl})||!hex(raw.fullSha)||!risk(raw.valueRisk)||!(raw.claimRisk===null||risk(raw.claimRisk))||
  typeof raw.sourcePageId!=='string'||!/^page_[A-Za-z0-9_-]{1,100}$/.test(raw.sourcePageId)||typeof raw.sourceBlockId!=='string'||!/^[A-Za-z0-9_-]{1,120}$/.test(raw.sourceBlockId)||
  !optionalPast(raw.sourceCheckedAt,now)||!optionalPast(raw.sourceScoredAt,now)||raw.sourceCheckedAt!==null&&raw.sourceScoredAt!==null&&instant(raw.sourceScoredAt)>instant(raw.sourceCheckedAt)||
  !(raw.sourceExcerptSha===null||raw.sourceExcerptSha===raw.fullSha)||!(raw.sourceRubricVersion===null||typeof raw.sourceRubricVersion==='string'&&/^[A-Za-z0-9_.-]{1,100}$/.test(raw.sourceRubricVersion)))return null;
 return structuredClone(raw) as LegacyOwnerRecord;
}
export const legacyOwnerId=(r:LegacyOwnerRecord)=>signedPublicSha(signedPublicCanonicalJson(r));
const scope=(o:LegacyOwnerObservation):PublicObservationScope=>({canonicalUrl:o.record.canonicalUrl,observedAt:o.observedAt,scopeKind:o.scopeKind,priorIdentitySha:o.priorIdentitySha});
export function legacyOwnerObservations(raw:unknown,now=Date.now()):LegacyOwnerObservation[]|null{
 if(raw===undefined)return [];
 try{
  if(!Array.isArray(raw)||raw.length>LEGACY_OWNER_LIMIT||Buffer.byteLength(JSON.stringify(raw))>LEGACY_OWNER_BYTES)return null;
  const urls=new Set<string>(),ids=new Set<string>(),sources=new Set<string>();let siteScope:string|undefined;
  const out:LegacyOwnerObservation[]=[];
  for(const v of raw){
   if(!obj(v))return null;
   const hasPublicSha=Object.hasOwn(v,'currentPublicFullSha');
   if(!exact(v,['record','legacyId','observedAt','bodyExtractorVersion','scopeKind','priorIdentitySha','invalidatedAt','invalidatedFullSha',...(hasPublicSha?['currentPublicFullSha']:[])]))return null;
   const record=legacyOwnerRecord(v.record,now),at=instant(v.observedAt);
   if(!record||hasPublicSha!==!!record.sourceExtractorVersion||hasPublicSha&&(!hex(v.currentPublicFullSha)||v.currentPublicFullSha===record.fullSha)||v.legacyId!==legacyOwnerId(record)||!Number.isFinite(at)||at>now||record.sourceCheckedAt!==null&&instant(record.sourceCheckedAt)>at||
    !['existing_queue','current_sitemap'].includes(v.scopeKind)||!(v.scopeKind==='existing_queue'?hex(v.priorIdentitySha):v.priorIdentitySha===null)||
    !(v.bodyExtractorVersion===null||typeof v.bodyExtractorVersion==='string'&&/^[a-z0-9-]{1,100}$/.test(v.bodyExtractorVersion))||
    !(v.invalidatedAt===null&&v.invalidatedFullSha===null||Number.isFinite(instant(v.invalidatedAt))&&instant(v.invalidatedAt)>=at&&instant(v.invalidatedAt)<=now&&hex(v.invalidatedFullSha)&&v.invalidatedFullSha!==(v.currentPublicFullSha??record.fullSha))||
    urls.has(record.canonicalUrl)||ids.has(v.legacyId)||sources.has(record.sourcePageId+'/'+record.sourceBlockId+'/'+record.canonicalUrl))return null;
   const thisScope=JSON.stringify([record.siteId,record.repository,new URL(record.canonicalUrl).origin]);
   if(siteScope!==undefined&&thisScope!==siteScope)return null;siteScope=thisScope;
   urls.add(record.canonicalUrl);ids.add(v.legacyId);sources.add(record.sourcePageId+'/'+record.sourceBlockId+'/'+record.canonicalUrl);
   out.push({...v,record} as LegacyOwnerObservation);
  }
  return out;
 }catch{return null;}
}
export function legacyOwnerScopeMatches(observations:readonly LegacyOwnerObservation[],site:{siteId:string;repository:string;origin:string}):boolean{
 return observations.every(o=>o.record.siteId===site.siteId&&o.record.repository===site.repository&&new URL(o.record.canonicalUrl).origin===site.origin);
}
// A publication check time is not a scoring timestamp. Unknown chronology
// cannot displace an actual native attempt, even when full body hash matches.
export function legacyNativeAttemptSafe(r:LegacyOwnerRecord,v:RawSignedV|undefined):boolean{
 if(v?.lastNativeAttempt===undefined)return true;
 if(!obj(v.lastNativeAttempt)||r.sourceScoredAt===null)return false;
 const attempted=instant(v.lastNativeAttempt.at),scored=instant(r.sourceScoredAt);
 return Number.isFinite(attempted)&&Number.isFinite(scored)&&attempted<scored;
}
export function currentLegacyOwnerObservation(o:LegacyOwnerObservation|undefined,q:RawSignedQ|undefined,v:RawSignedV|undefined,now:number):boolean{
 if(!o||o.invalidatedAt!==null||!legacyNativeAttemptSafe(o.record,v)||!publicObservationOriginalScope(scope(o),q,v))return false;
 const observed=instant(o.observedAt);return observed<=now&&now-observed<2*86400000;
}
export function legacyOwnerObservationReusable(o:LegacyOwnerObservation,q:RawSignedQ|undefined,v:RawSignedV|undefined,now:number):boolean{
 return legacyNativeAttemptSafe(o.record,v)&&publicObservationScopeReusable(scope(o),q,v,now);
}
