// The existing planner digest is an overwrite-only analytics view. Its
// low-priority selected-page tail is already disposable (minimum 10 pages).
// Measure the *encoded* whole document, not the decoded display JSON.
export const MAX_ENCODED_PLANNING_DIGEST_BYTES=500_000;
export const encodedPlanningDigestBytes=(fields:Record<string,unknown>)=>Buffer.byteLength(JSON.stringify({fields}),'utf8');
export type PlanningPageCompaction={pages:unknown;selectedCount:unknown};
const obj=(x:unknown):x is Record<string,any>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const single=(x:unknown,key:string)=>obj(x)&&Object.keys(x).length===1&&Object.hasOwn(x,key);
const map=(x:unknown)=>single(x,'mapValue')&&single((x as any).mapValue,'fields')&&obj((x as any).mapValue.fields)?(x as any).mapValue.fields as Record<string,unknown>:null;
const array=(x:unknown):unknown[]|null=>{
  if(!single(x,'arrayValue')||!obj((x as any).arrayValue))return null;
  const a=(x as any).arrayValue;
  // Firestore may omit an empty repeated values field.
  return Object.keys(a).length===0?[]:single(a,'values')&&Array.isArray(a.values)?a.values:null;
};
const str=(x:unknown)=>single(x,'stringValue')&&typeof (x as any).stringValue==='string';
const nil=(x:unknown)=>single(x,'nullValue')&&((x as any).nullValue===null||(x as any).nullValue==='NULL_VALUE');
const num=(x:unknown)=>nil(x)||
  single(x,'doubleValue')&&typeof (x as any).doubleValue==='number'&&Number.isFinite((x as any).doubleValue)||
  single(x,'integerValue')&&typeof (x as any).integerValue==='string'&&/^-?\d+$/.test((x as any).integerValue)&&Number.isFinite(Number((x as any).integerValue));
const gscFields=['clicks','impressions','ctr','averagePosition'];
const gaFields=['organicSessions','organicActiveUsers','organicEngagement','organicViews'];
const only=(r:Record<string,unknown>,keys:string[])=>Object.keys(r).every(k=>keys.includes(k));
const metric=(x:unknown,keys:string[])=>{const r=map(x);return nil(x)||!!r&&Object.keys(r).length>0&&only(r,keys)&&Object.values(r).every(num);};
const query=(x:unknown)=>{const r=map(x);return !!r&&str(r.query)&&only(r,['query',...gscFields])&&Object.entries(r).every(([k,v])=>k==='query'||num(v));};
const windows=['current7','previous7','current28','previous28','trailing90'];
function isSelectedAnalyticsPage(x:unknown):boolean{
  const r=map(x);
  if(!r||!str(r.url)||!only(r,['pageId','url','title','source',...windows,'organicGa4','topQueries28','topQueries90','notObservedInComplete90dGsc']))return false;
  try{const u=new URL((r.url as any).stringValue);if(!['https:','http:'].includes(u.protocol)||!u.hostname||u.username||u.password)return false;}catch{return false;}
  // Older ordinary selections may omit a known metric window, but a row
  // must still contain actual selected analytics, never an unknown payload.
  if(![...windows,'organicGa4','topQueries28','topQueries90','notObservedInComplete90dGsc'].some(k=>Object.hasOwn(r,k)))return false;
  return Object.entries(r).every(([k,v])=>{
    if(['url','title','source','pageId'].includes(k))return str(v);
    if(windows.includes(k))return metric(v,gscFields);
    if(k==='organicGa4'){const g=map(v);return nil(v)||!!g&&only(g,['current7','current28','trailing90'])&&Object.values(g).every(m=>metric(m,gaFields));}
    if(k==='topQueries28'||k==='topQueries90'){const q=array(v);return !!q&&q.length<=3&&q.every(query);}
    return k==='notObservedInComplete90dGsc'&&single(v,'booleanValue')&&typeof (v as any).booleanValue==='boolean';
  });
}

export function fitEncodedPlanningDigestPages(fields:Record<string,unknown>):{analyticsPatch?:PlanningPageCompaction}|null{
  if(encodedPlanningDigestBytes(fields)<=MAX_ENCODED_PLANNING_DIGEST_BYTES)return {};
  const pages=fields.pages,count=fields.selectedCount,policy=fields.policy;
  // Only the known analytics selection may be shortened. Never normalize,
  // delete or re-encode other fields, including private editorial evidence.
  if(!obj(pages)||Object.keys(pages).length!==1||!obj(pages.arrayValue)||
    Object.keys(pages.arrayValue).length!==1||!Array.isArray(pages.arrayValue.values)||
    !obj(count)||Object.keys(count).length!==1||
    !obj(policy)||!obj(policy.mapValue)||!obj(policy.mapValue.fields))return null;
  const values=pages.arrayValue.values,contract=policy.mapValue.fields;
  if(values.length<=10||values.length>60||!values.every(isSelectedAnalyticsPage)||count.integerValue!==String(values.length)||
    contract.purpose?.stringValue!=='article_driven_issue_planning'||
    contract.overwriteLatestOnly?.booleanValue!==true||
    contract.durableAnalyticsRecord?.stringValue!=='one_site_digest_only'||
    contract.durableUrlAnalytics?.booleanValue!==false||
    contract.maxPages?.integerValue!=='60')return null;
  for(let n=values.length-1;n>=10;n--){
    const analyticsPatch={pages:{arrayValue:{values:values.slice(0,n)}},selectedCount:{integerValue:String(n)}};
    if(encodedPlanningDigestBytes({...fields,...analyticsPatch})<=MAX_ENCODED_PLANNING_DIGEST_BYTES)return {analyticsPatch};
  }
  return null;
}
