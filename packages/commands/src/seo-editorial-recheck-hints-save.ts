import {z} from 'zod';
import {firestoreEditorialRecheckHintOnce,firestoreDocumentNameFor,routeFirestoreRequest,field,value} from '../../db/src/firestore.js';
import {articleRoute,canonicalKey,editorialRequiresLocalReview,publicArticleUrl} from './editorial-public-triage.js';
import {appendEditorialRecheckHints,readEditorialRecheckHints,EDITORIAL_RECHECK_HINT_FIELD,MAX_EDITORIAL_RECHECK_HINTS,type EditorialRecheckHints} from './editorial-recheck-hints.js';

import { MAX_ENCODED_PLANNING_DIGEST_BYTES } from './seo-planning-digest-capacity.js';

const hintShape=z.object({url:z.string().min(1).max(512),expectedBodySha:z.string().regex(/^[a-f0-9]{64}$/).optional()}).strict();
export const seoEditorialRecheckHintsSaveShape={
  siteId:z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/),
  repository:z.string().regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/).max(200),
  origin:z.string().max(200),
  targets:z.array(hintShape).min(1).max(MAX_EDITORIAL_RECHECK_HINTS)
};
const schema=z.object(seoEditorialRecheckHintsSaveShape).strict();
const originOf=(raw:unknown):string|null=>{
  try{if(typeof raw!=='string')return null;const u=new URL(raw);
    return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&!u.search&&!u.hash&&u.pathname==='/'&&
      (raw===u.origin||raw===u.origin+'/')?u.origin:null;
  }catch{return null;}
};
export const validEditorialRecheckTarget=(url:string,origin:string)=>publicArticleUrl(url,origin)===url&&articleRoute(url)!=='utility'&&
  !/\/{2,}/.test(new URL(url).pathname);

const time=(x:unknown)=>typeof x==='string'&&Number.isFinite(Date.parse(x));
function exactDoc(doc:any,path:string,init?:RequestInit){
  return !!doc&&doc.name===firestoreDocumentNameFor(routeFirestoreRequest(path,init),path.split('?')[0].slice(1))&&time(doc.updateTime)&&
    !!doc.fields&&typeof doc.fields==='object'&&!Array.isArray(doc.fields);
}
const get=(doc:any,key:string)=>Object.hasOwn(doc.fields,key)?value(doc.fields[key]):undefined;

// Only two point reads (active registry + existing compact digest), and one
// field-masked CAS. This is not an arbitrary Firestore/digest writer and
// cannot change grades, task ownership, inventory or release evidence.
export async function seoEditorialRecheckHintsSave(input:unknown) {
  const a=schema.parse(input),now=new Date().toISOString(),timestamp=Date.parse(now);
  const id={siteId:a.siteId,repository:a.repository,origin:a.origin};
  if(originOf(a.origin)!==a.origin||!publicArticleUrl(a.origin+'/editorial-check',a.origin)||editorialRequiresLocalReview(a.origin))throw Error('Unsupported editorial recheck origin');
  // Reject malformed input before any database call.
  if(a.targets.some(t=>!validEditorialRecheckTarget(t.url,a.origin))||new Set(a.targets.map(t=>canonicalKey(t.url))).size!==a.targets.length)throw Error('Invalid or duplicate editorial recheck target');
  const signal=AbortSignal.timeout(40_000);
  const sitePath='/sites/'+a.siteId,site=await firestoreEditorialRecheckHintOnce(a.siteId,'registry',signal);
  if(!exactDoc(site,sitePath)||get(site,'id')!==undefined&&get(site,'id')!==a.siteId||
    get(site,'status')!=='active'||get(site,'repository')!==a.repository||originOf(get(site,'productionUrl'))!==a.origin)throw Error('Active registered editorial site identity mismatch');
  const path='/seoPlanningDigests/'+a.siteId,doc=await firestoreEditorialRecheckHintOnce(a.siteId,'digest',signal);
  if(!exactDoc(doc,path)||get(doc,'siteId')!==a.siteId||get(doc,'repository')!==a.repository||originOf(get(doc,'productionUrl'))!==a.origin)throw Error('Existing editorial digest identity mismatch');
  const prior:EditorialRecheckHints|null=Object.hasOwn(doc.fields,EDITORIAL_RECHECK_HINT_FIELD)?
    readEditorialRecheckHints(get(doc,EDITORIAL_RECHECK_HINT_FIELD),id,validEditorialRecheckTarget,canonicalKey,timestamp):{version:1,...id,targets:[]};
  if(!prior)throw Error('Invalid existing editorial recheck hints');
  const next=appendEditorialRecheckHints(prior,a.targets,validEditorialRecheckTarget,canonicalKey,now);
  if(JSON.stringify(prior)===JSON.stringify(next))return {siteId:a.siteId,pending:next.targets.length,added:0,updateTime:doc.updateTime};
  const fields={[EDITORIAL_RECHECK_HINT_FIELD]:field(next)};
  if(Buffer.byteLength(JSON.stringify({fields:{...doc.fields,...fields}}),'utf8')>MAX_ENCODED_PLANNING_DIGEST_BYTES)throw Error('Editorial recheck hint digest capacity exceeded');
  const patch=path+'?updateMask.fieldPaths='+EDITORIAL_RECHECK_HINT_FIELD+'&currentDocument.updateTime='+encodeURIComponent(doc.updateTime);
  const init:RequestInit={method:'PATCH',body:JSON.stringify({fields})};
  const saved=await firestoreEditorialRecheckHintOnce(a.siteId,'save',signal,{expectedUpdateTime:doc.updateTime,hints:next});
  if(!exactDoc(saved,patch,init)||Date.parse(saved.updateTime)<Date.parse(doc.updateTime)||saved.updateTime===doc.updateTime||
    get(saved,'siteId')!==a.siteId||get(saved,'repository')!==a.repository||originOf(get(saved,'productionUrl'))!==a.origin||
    JSON.stringify(readEditorialRecheckHints(get(saved,EDITORIAL_RECHECK_HINT_FIELD),id,validEditorialRecheckTarget,canonicalKey,Date.now()))!==JSON.stringify(next))throw Error('Editorial recheck hint write outcome unconfirmed; read the digest before retrying');
  return {siteId:a.siteId,pending:next.targets.length,added:next.targets.length-prior.targets.length,updateTime:saved.updateTime};
}
