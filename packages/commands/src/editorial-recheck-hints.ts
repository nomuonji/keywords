import type { EditorialTriage } from './editorial-public-triage.js';
import { verifiedNativeReceiptPolicy } from './editorial-repair-queue.js';

export const EDITORIAL_RECHECK_HINT_FIELD='editorialRecheckHints';
export const MAX_EDITORIAL_RECHECK_HINTS=64;
const DAY=86400000;
type Identity={siteId:string;repository:string;origin:string};
export type RecheckHint={url:string;expectedBodySha?:string;requestedAt:string;lastAttemptAt?:string};
export type EditorialRecheckHints=Identity&{version:1;targets:RecheckHint[]};
type RouteCheck=(url:string,origin:string)=>boolean;
type Key=(url:string)=>string;
export type FreshRecheckObservation={url:string;fullSha:string;excerptSha:string;valueRisk:number;claimRisk:number};
const stable=(v:unknown):string=>JSON.stringify(v&&typeof v==='object'?Array.isArray(v)?v.map(x=>JSON.parse(stable(x))):Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b)).map(([k,x])=>[k,JSON.parse(stable(x))])):v??null);
const isObject=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const exactKeys=(x:Record<string,unknown>,required:string[],optional:string[]=[])=>required.every(k=>Object.hasOwn(x,k))&&Object.keys(x).every(k=>required.includes(k)||optional.includes(k));
const hash=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const iso=(x:unknown,now:number):x is string=>typeof x==='string'&&/^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{3}Z$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(Date.parse(x)).toISOString()===x&&Date.parse(x)<=now;

// Selection metadata only; not a score, owner/release witness, authority to
// fetch arbitrary URLs, or evidence that a previous draft was really graded.
export function readEditorialRecheckHints(raw:unknown,id:Identity,valid:RouteCheck,key:Key,now:number):EditorialRecheckHints|null {
  if(!isObject(raw)||!exactKeys(raw,['version','siteId','repository','origin','targets'])||raw.version!==1||
    raw.siteId!==id.siteId||raw.repository!==id.repository||raw.origin!==id.origin||
    !Array.isArray(raw.targets)||raw.targets.length>MAX_EDITORIAL_RECHECK_HINTS)return null;
  const seen=new Set<string>(), targets:RecheckHint[]=[];
  for(const h of raw.targets){
    if(!isObject(h)||!exactKeys(h,['url','requestedAt'],['expectedBodySha','lastAttemptAt'])||typeof h.url!=='string'||!valid(h.url,id.origin)||
      !iso(h.requestedAt,now)||(Object.hasOwn(h,'expectedBodySha')&&!hash(h.expectedBodySha))||
      (Object.hasOwn(h,'lastAttemptAt')&&(!iso(h.lastAttemptAt,now)||Date.parse(h.lastAttemptAt)<Date.parse(h.requestedAt))))return null;
    const k=key(h.url);if(!k||seen.has(k))return null;seen.add(k);
    targets.push({url:h.url,...(typeof h.expectedBodySha==='string'?{expectedBodySha:h.expectedBodySha}:{}),requestedAt:h.requestedAt,...(typeof h.lastAttemptAt==='string'?{lastAttemptAt:h.lastAttemptAt}:{})});
  }
  return {version:1,...id,targets};
}

export function appendEditorialRecheckHints(prior:EditorialRecheckHints,incoming:readonly {url:string;expectedBodySha?:string}[],valid:RouteCheck,key:Key,now:string):EditorialRecheckHints {
  const at=Date.parse(now);
  if(!iso(now,at)||!readEditorialRecheckHints(prior,prior,valid,key,at))throw Error('Invalid existing editorial recheck hints');
  const rows=new Map(prior.targets.map(h=>[key(h.url),h])), seen=new Set<string>();
  for(const h of incoming){
    const k=key(h.url);
    if(!valid(h.url,prior.origin)||!k||seen.has(k)||h.expectedBodySha!==undefined&&!hash(h.expectedBodySha))throw Error('Invalid or duplicate editorial recheck target');
    seen.add(k);const old=rows.get(k);
    if(old){
      if(old.url!==h.url||old.expectedBodySha!==h.expectedBodySha)throw Error('Conflicting editorial recheck target; retain prior hint');
      continue;
    }
    rows.set(k,{url:h.url,...(h.expectedBodySha?{expectedBodySha:h.expectedBodySha}:{}),requestedAt:now});
  }
  if(rows.size>MAX_EDITORIAL_RECHECK_HINTS)throw Error('Editorial recheck hint capacity exceeded');
  return {...prior,targets:[...rows.values()]};
}

// Only exact already discovered, currently eligible URLs may receive the
// bounded half-batch space left by trusted release priority. A render miss
// or known-no-send is not completion; retry on ordinary seven-day cadence.
export function prioritizeEditorialRecheckHints(hints:EditorialRecheckHints|null,eligible:readonly string[],excluded:ReadonlySet<string>,capacity:number,now:number,key:Key):string[] {
  if(!hints||capacity<=0)return [];
  const exact=new Set(eligible);
  return hints.targets.filter(h=>exact.has(h.url)&&!excluded.has(key(h.url))&&Date.parse(h.requestedAt)<=now&&
    (!h.lastAttemptAt||now-Date.parse(h.lastAttemptAt)>=7*DAY)).slice(0,capacity).map(h=>h.url);
}

// A same-CAS edit to this metadata is allowed only after actual normal public
// fetch and an exact formal q/visit witness, including the normal reuse path.
// A hash mismatch stays pending (the score is current, not the archived
// body's score). Never import a caller-provided old score or forge a visit.
export function settleEditorialRecheckHints(hints:EditorialRecheckHints,result:EditorialTriage,observed:ReadonlyMap<string,string|null>,key:Key,previous:EditorialTriage|undefined,fresh:ReadonlyMap<string,FreshRecheckObservation>):EditorialRecheckHints {
  const at=Date.parse(result.capturedAt);
  if(!iso(result.capturedAt,at)||!Array.isArray(result.queue)||!Array.isArray(result.visits))return hints;
  const targets=hints.targets.flatMap(h=>{
    if(!observed.has(h.url)||at<Date.parse(h.requestedAt))return [h];
    const k=key(h.url),qs=result.queue.filter(q=>key(q.url)===k),vs=result.visits!.filter(v=>v.key===k);
    const q=qs.length===1?qs[0]:undefined,v=vs.length===1?vs[0]:undefined,full=observed.get(h.url);
    const policy=q&&v?verifiedNativeReceiptPolicy(q,v,at):null;
    if(q&&v&&q.url===h.url&&v.at===result.capturedAt&&hash(full)&&v.fullSha===full&&
      (!h.expectedBodySha||full===h.expectedBodySha)&&v.pendingScoreReason===undefined&&!Object.hasOwn(v,'lastNativeAttempt')&&policy!==null){
      const f=fresh.get(h.url);
      if(f&&f.url===q.url&&v.scoredAt===result.capturedAt&&f.fullSha===v.fullSha&&f.excerptSha===v.excerptSha&&f.valueRisk===v.valueRisk&&f.claimRisk===v.claimRisk)return [];
      // Reuse is only authoritative if the ORIGINAL persisted snapshot had
      // the exact unambiguous formal pair. Ordinary compatibility can restore
      // missing q rows from visits; that is not a new formal witness.
      const oldQs=Array.isArray(previous?.queue)?previous.queue.filter(x=>key(x.url)===k):[],oldVs=Array.isArray(previous?.visits)?previous.visits.filter(x=>x.key===k):[];
      const oq=oldQs.length===1?oldQs[0]:undefined,ov=oldVs.length===1?oldVs[0]:undefined;
      if(!f&&oq&&ov&&iso(previous?.capturedAt,at)&&oq.url===q.url&&ov.pendingScoreReason===undefined&&!Object.hasOwn(ov,'lastNativeAttempt')&&
        verifiedNativeReceiptPolicy(oq,ov,Date.parse(previous!.capturedAt))===policy&&ov.fullSha===v.fullSha&&ov.excerptSha===v.excerptSha&&
        ov.scoredAt===v.scoredAt&&ov.valueRisk===v.valueRisk&&ov.claimRisk===v.claimRisk&&
        stable(ov.nativeSampleReceipt)===stable(v.nativeSampleReceipt)&&stable(ov.legacyV1)===stable(v.legacyV1))return [];
    }
    return [{...h,lastAttemptAt:result.capturedAt}];
  });
  return {...hints,targets};
}

// Readback must retain the actual selected result's exact formal pair, not
// merely another syntactically valid score or replacement native witness.
export function editorialRecheckResolvedPairsMatch(before:EditorialRecheckHints,after:EditorialRecheckHints,result:EditorialTriage,saved:EditorialTriage,key:Key):boolean {
  if(!Array.isArray(saved?.queue)||!Array.isArray(saved?.visits)||!Array.isArray(result.queue)||!Array.isArray(result.visits))return false;
  const remaining=new Set(after.targets.map(t=>key(t.url)));
  return before.targets.filter(t=>!remaining.has(key(t.url))).every(t=>{
    const k=key(t.url),q1=result.queue.filter(q=>key(q.url)===k),q2=saved.queue.filter(q=>key(q.url)===k),
      v1=result.visits!.filter(v=>v.key===k),v2=saved.visits!.filter(v=>v.key===k);
    return q1.length===1&&q2.length===1&&v1.length===1&&v2.length===1&&stable(q1[0])===stable(q2[0])&&stable(v1[0])===stable(v2[0]);
  });
}
