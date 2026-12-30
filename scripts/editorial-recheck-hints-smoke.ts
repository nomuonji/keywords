import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {createEditorialTriage,canonicalKey,finalDraftSample,publicArticleUrl,articleRoute} from '../packages/commands/src/editorial-public-triage.js';
import {CLEF_SAMPLE_POLICY_V3} from '../packages/commands/src/editorial-sample-policy.js';
import {appendEditorialRecheckHints,readEditorialRecheckHints,prioritizeEditorialRecheckHints,settleEditorialRecheckHints,EDITORIAL_RECHECK_HINT_FIELD,type EditorialRecheckHints} from '../packages/commands/src/editorial-recheck-hints.js';
import {field,value} from '../packages/db/src/firestore.js';
import {seoEditorialRecheckHintsSave} from '../packages/commands/src/seo-editorial-recheck-hints-save.js';
const origin='https://hint.antonbase.com',siteId='hint-site',repository='nomuonji/example';
const id={siteId,repository,origin},url=origin+'/articles/recheck/',other=origin+'/articles/other/',sha='a'.repeat(64);
const date=new Date('2026-12-30T12:00:00.000Z'),at=date.toISOString(),before=new Date(date.getTime()-86400000),oldAt=before.toISOString();
const valid=(u:string,o:string)=>publicArticleUrl(u,o)===u&&articleRoute(u)!=='utility';
const empty:EditorialRecheckHints={version:1,...id,targets:[]};
const add=(rows:{url:string;expectedBodySha?:string}[])=>appendEditorialRecheckHints(empty,rows,valid,canonicalKey,oldAt);
const h=add([{url,expectedBodySha:sha},{url:other}]);
assert.deepEqual(readEditorialRecheckHints(h,id,valid,canonicalKey,date.getTime()),h);
assert.deepEqual(appendEditorialRecheckHints(h,[{url,expectedBodySha:sha}],valid,canonicalKey,at),h);
assert.throws(()=>appendEditorialRecheckHints(h,[{url,expectedBodySha:'b'.repeat(64)}],valid,canonicalKey,at),/Conflicting/);
for(const bad of [
 {...h,version:2},{...h,repository:'foreign/repo'},{...h,origin:'https://foreign.example'},{...h,score:0},
 {...h,targets:[{url,expectedBodySha:'bad',requestedAt:oldAt}]},
 {...h,targets:[{url,requestedAt:'2026-12-31T12:00:00.000Z'}]},
 {...h,targets:[{url,requestedAt:oldAt,valueRisk:.01}]},
 {...h,targets:[{url:origin+'/account/',requestedAt:oldAt}]},
 {...h,targets:[{url:'https://foreign.example/a/',requestedAt:oldAt}]},
 {...h,targets:[{url,requestedAt:oldAt},{url:url.slice(0,-1),requestedAt:oldAt}]},
 {...h,targets:Array.from({length:65},(_,i)=>({url:origin+'/articles/'+i+'/',requestedAt:oldAt}))}
])assert.equal(readEditorialRecheckHints(bad,id,valid,canonicalKey,date.getTime()),null);
assert.deepEqual(prioritizeEditorialRecheckHints(h,[other,url],new Set(),1,date.getTime(),canonicalKey),[url]);
assert.deepEqual(prioritizeEditorialRecheckHints(h,[other,url],new Set([canonicalKey(url)]),1,date.getTime(),canonicalKey),[other]);
assert.deepEqual(prioritizeEditorialRecheckHints(h,[url.slice(0,-1)],new Set(),1,date.getTime(),canonicalKey),[]);
const cooling={...h,targets:[{...h.targets[0],lastAttemptAt:oldAt}]};
assert.deepEqual(prioritizeEditorialRecheckHints(cooling,[url],new Set(),1,date.getTime(),canonicalKey),[]);
assert.deepEqual(prioritizeEditorialRecheckHints(cooling,[url],new Set(),1,date.getTime()+7*86400000,canonicalKey),[url]);

const body='Concrete reader situation with substantive distinct source-based decision details for this example. '.repeat(40).trim();
const html=(u:string,text=body)=>'<!doctype html><html><head><link rel="canonical" href="'+u+'"></head><body><article><h1>Reader task</h1><p>'+text+'</p></article></body></html>';
const full=finalDraftSample(url,origin,html(url),CLEF_SAMPLE_POLICY_V3)!;
assert.ok(full);
const complete={complete:true,limit:4,queueRouting:{heldLookupComplete:true,releaseLookupComplete:true},reserveFullPolicyStorage:()=>true};
function fixture(d:Date,render=(u:string)=>html(u,body+' '+u),risk=.2,fullPolicy=true){
 const fetched:string[]=[],requests:any[]=[],observed=new Map<string,string|null>(),fresh=new Map<string,any>();
 const fetcher:typeof fetch=async(input,init)=>{const u=String(input);if(u.startsWith(origin+'/')){
  fetched.push(u);return new Response(render(u),{headers:{'content-type':'text/html'}});
 }
 const r=JSON.parse(String(init?.body));requests.push(r);
 return Response.json({mode:'advisory',model:'@cf/cloudflare/clef-flash',advisoryOnly:true,cached:false,inputTokens:1000,estimatedNeurons:3.455,check:'editorial_quality_check',rubricVersion:'reader-value-v3',primaryRisk:'valueRisk',results:r.excerpts.map(()=>({valueRisk:risk,claimRisk:.1})),...(r.samplePolicyVersion?{samplePolicyVersion:r.samplePolicyVersion}:{})});
 };
 const run=createEditorialTriage({freeOnly:'confirmed-free',tokenProvider:async()=> 'test',budgetDay:d.toISOString().slice(0,10),ordinaryFullPolicy:fullPolicy},fetcher,()=>d);
 return {fetched,requests,observed,fresh,run:(urls:string[],previous?:any,options:any=complete)=>run(origin,urls,previous,{...options,onFreshPublicScore:(r:any)=>fresh.set(r.url,r),onRecheckHintObservation:(u:string,s:string|null)=>observed.set(u,s)})};
}
const prior=fixture(before,()=>html(url)),initial=await prior.run([url]);
assert.equal(initial.scored,1);assert.equal(initial.visits![0].fullSha,full.fullSha);
const same=add([{url,expectedBodySha:full.fullSha}]);
const regular=fixture(date,()=>html(url));await regular.run([url],initial);
assert.deepEqual(regular.fetched,[]);
const reused=fixture(date,()=>html(url));
const reusedResult=await reused.run([url],initial,{...complete,recheckHints:same});
assert.deepEqual(reused.fetched,[url]);assert.equal(reused.requests.length,0);assert.equal(reusedResult.reused,1);
assert.deepEqual(settleEditorialRecheckHints(same,reusedResult,reused.observed,canonicalKey,initial,reused.fresh).targets,[]);
assert.equal(settleEditorialRecheckHints(same,reusedResult,new Map(),canonicalKey,initial,reused.fresh).targets.length,1);
for(const capturedAt of ['2026-12-31T12:00:00.000Z','2026-12-29T21:00:00.000+09:00','2026-12-29 12:00:00Z','2026-12-29T12:00:00Z']){
 assert.equal(settleEditorialRecheckHints(same,reusedResult,reused.observed,canonicalKey,{...initial,capturedAt},reused.fresh).targets.length,1);
}
const duplicateV3=structuredClone(initial);duplicateV3.visits!.push(duplicateV3.visits![0]);
assert.equal(settleEditorialRecheckHints(same,reusedResult,reused.observed,canonicalKey,duplicateV3,reused.fresh).targets.length,1);
const legacy=fixture(before,()=>html(url),.14,false),legacyPrior=await legacy.run([url]);
assert.equal(legacyPrior.scored,1);assert.equal(legacyPrior.queue[0].samplePolicyVersion,undefined);
const legacyReuse=fixture(date,()=>html(url),.14),legacyResult=await legacyReuse.run([url],legacyPrior,{...complete,recheckHints:same});
assert.equal(legacyResult.reused,1);assert.equal(legacyReuse.requests.length,0);
assert.equal(settleEditorialRecheckHints(same,legacyResult,legacyReuse.observed,canonicalKey,legacyPrior,legacyReuse.fresh).targets.length,0);
for(const bad of [{...legacyPrior,queue:[]},{...legacyPrior,queue:[...legacyPrior.queue,...legacyPrior.queue]}]){
 assert.equal(settleEditorialRecheckHints(same,legacyResult,legacyReuse.observed,canonicalKey,bad,legacyReuse.fresh).targets.length,1);
}
const loneLegacy={...legacyPrior,queue:[]},loneFixture=fixture(date,()=>html(url),.14),loneResult=await loneFixture.run([url],loneLegacy,{...complete,recheckHints:same});
assert.equal(loneFixture.requests.length,0);assert.equal(loneResult.reused,1);
assert.equal(settleEditorialRecheckHints(same,loneResult,loneFixture.observed,canonicalKey,loneLegacy,loneFixture.fresh).targets.length,1);
for(const invalidCanonical of [html(url).replace('<link rel="canonical" href="'+url+'">',''),html(url).replace(url,other),html(url).replace('</head>','<link rel="canonical" href="'+url+'"></head>')]){
 const f=fixture(date,()=>invalidCanonical,.14),r=await f.run([url],legacyPrior,{...complete,recheckHints:same});
 assert.equal(f.requests.length,0);assert.deepEqual(f.fetched,[url]);assert.equal(f.observed.get(url),null);
 assert.equal(settleEditorialRecheckHints(same,r,f.observed,canonicalKey,legacyPrior,f.fresh).targets.length,1);
}
const forged=structuredClone(reusedResult);forged.visits![0].nativeSampleReceipt!.cardinality=2;
assert.equal(settleEditorialRecheckHints(same,forged,reused.observed,canonicalKey,initial,reused.fresh).targets.length,1);
const changed=fixture(date,()=>html(url,body+' Genuinely different public version.'),.12);
const changedResult=await changed.run([url],initial,{...complete,recheckHints:same});
assert.equal(changed.requests.length,1);assert.equal(changedResult.scored,1);assert.equal(changedResult.queue.find(q=>q.url===url)?.valueRisk,.12);
assert.equal(settleEditorialRecheckHints(same,changedResult,changed.observed,canonicalKey,initial,changed.fresh).targets[0].lastAttemptAt,at);
for(const options of [
 {...complete,blockedKeys:new Set([canonicalKey(url)])},
 {...complete,queueRouting:{heldLookupComplete:true,releaseLookupComplete:true,manuallyHeldKeys:new Set([canonicalKey(url)])}},
 {...complete,queueRouting:{heldLookupComplete:false,releaseLookupComplete:false}}
]){
 const f=fixture(date,()=>html(url));await f.run([url],initial,{...options,recheckHints:same});
 assert.deepEqual(f.fetched,[]);assert.equal(f.requests.length,0);assert.equal(f.observed.size,0);
}
const noCapacity=fixture(date,()=>html(url,body+' New public correction.'));const unattempted=await noCapacity.run([url],initial,{...complete,recheckHints:same,reserveFullPolicyStorage:()=>false});
assert.deepEqual(noCapacity.fetched,[url]);assert.equal(noCapacity.requests.length,0);assert.equal(noCapacity.observed.size,0);
assert.deepEqual(settleEditorialRecheckHints(same,unattempted,noCapacity.observed,canonicalKey,initial,noCapacity.fresh),same);
const urls=['a','b','c','d','z1','z2'].map(u=>origin+'/articles/'+u+'/');
const selected=fixture(date),selectedHints=add([{url:urls[5]},{url:urls[4]}]);
const selectedResult=await selected.run(urls,undefined,{...complete,recheckHints:selectedHints});
assert.deepEqual(selected.fetched.slice(0,2),[urls[5],urls[4]]);
assert.equal(selected.fetched.length,4);assert.equal(selectedResult.scored,4);
assert.equal(settleEditorialRecheckHints(selectedHints,selectedResult,selected.observed,canonicalKey,undefined,selected.fresh).targets.length,0);
assert.equal(settleEditorialRecheckHints(selectedHints,selectedResult,selected.observed,canonicalKey,undefined,new Map()).targets.length,2);
let reservations=0;const partialBudget=fixture(date);
await partialBudget.run(urls,undefined,{...complete,recheckHints:selectedHints,reserveFullPolicyStorage:()=>++reservations===1});
assert.ok(partialBudget.fetched.includes(urls[4]));assert.equal(partialBudget.requests.length,1);
assert.ok(partialBudget.observed.has(urls[5]));assert.ok(!partialBudget.observed.has(urls[4]));
const release=fixture(date);await release.run(urls,undefined,{...complete,recheckHints:selectedHints,recentVerifiedAt:new Map([[canonicalKey(urls[0]),before.getTime()]])});
assert.deepEqual(release.fetched.slice(0,2),[urls[0],urls[5]]);assert.equal(release.fetched.length,4);

// Actual authenticated writer path with deterministic Firestore REST double;
// no network beyond this isolated fixture, no arbitrary document mutation.
const {privateKey}=generateKeyPairSync('rsa',{modulusLength:2048});
process.env.FIREBASE_SERVICE_ACCOUNT_JSON=JSON.stringify({client_email:'test@example.com',private_key:privateKey.export({type:'pkcs8',format:'pem'}),project_id:'test'});
process.env.FIREBASE_PROJECT_ID='test';process.env.KEYWORDS_FIRESTORE_RETRY_ATTEMPTS='3';
const root='projects/test/databases/(default)/documents/',sitePath=root+'sites/'+siteId,path=root+'seoPlanningDigests/'+siteId;
const fields=(x:Record<string,unknown>)=>Object.fromEntries(Object.entries(x).map(([k,v])=>[k,field(v)]));
const docs=new Map<string,any>([
 [sitePath,{name:sitePath,updateTime:oldAt,fields:fields({id:siteId,status:'active',repository,productionUrl:origin+'/'})}],
 [path,{name:path,updateTime:oldAt,fields:fields({siteId,repository,productionUrl:origin,editorialTriage:{sentinel:true},unknownField:'preserve'})}]
]);
const calls:string[]=[],originalFetch=globalThis.fetch;
let failOnce:{path:string;status:number;afterPatch?:boolean}|null=null;
globalThis.fetch=async(input,init)=>{
 const u=String(input);if(u==='https://oauth2.googleapis.com/token')return Response.json({access_token:'test',expires_in:3600});
 const parsed=new URL(u);assert.equal(parsed.hostname,'firestore.googleapis.com');const p=parsed.pathname.replace('/v1/','');
 calls.push((init?.method??'GET')+' '+p);
 assert.equal(init?.redirect,'error');
 if(failOnce?.path===p&&!failOnce.afterPatch){const status=failOnce.status;failOnce=null;return Response.json({error:{message:'temporarily unavailable'}},{status});}
 const doc=docs.get(p);if(!doc)return Response.json({}, {status:404});
 if(init?.method==='PATCH'){
  assert.equal(p,path);assert.deepEqual(parsed.searchParams.getAll('updateMask.fieldPaths'),[EDITORIAL_RECHECK_HINT_FIELD]);
  assert.equal(parsed.searchParams.get('currentDocument.updateTime'),doc.updateTime);
  const payload=JSON.parse(String(init.body));assert.deepEqual(Object.keys(payload.fields),[EDITORIAL_RECHECK_HINT_FIELD]);
  const next={...doc,updateTime:new Date(Date.parse(doc.updateTime)+1).toISOString(),fields:{...doc.fields,...payload.fields}};docs.set(p,next);
  if(failOnce?.path===p&&failOnce.afterPatch){const status=failOnce.status;failOnce=null;return Response.json({error:{message:'temporarily unavailable'}},{status});}
  return Response.json(next);
 }
 return Response.json(doc);
};
try{
 const input={...id,targets:[{url,expectedBodySha:full.fullSha}]};
 const r=await seoEditorialRecheckHintsSave(input);
 assert.equal(r.added,1);assert.equal(r.pending,1);
 assert.deepEqual(calls,['GET '+sitePath,'GET '+path,'PATCH '+path]);calls.length=0;
 assert.deepEqual(value(docs.get(path).fields.editorialTriage),{sentinel:true});assert.equal(value(docs.get(path).fields.unknownField),'preserve');
 assert.equal((await seoEditorialRecheckHintsSave(input)).added,0);
 assert.deepEqual(calls,['GET '+sitePath,'GET '+path]);calls.length=0;
 await assert.rejects(()=>seoEditorialRecheckHintsSave({...input,targets:[{url,valueRisk:.01}]}),/unrecognized|Unrecognized/);
 await assert.rejects(()=>seoEditorialRecheckHintsSave({...input,targets:[{url:'https://evil.example/a/'}]}),/Invalid/);
 assert.deepEqual(calls,[]);
 await assert.rejects(()=>seoEditorialRecheckHintsSave({...input,repository:'foreign/repo'}),/identity mismatch/);assert.deepEqual(calls,['GET '+sitePath]);calls.length=0;
 await assert.rejects(()=>seoEditorialRecheckHintsSave({...input,targets:[{url,expectedBodySha:'b'.repeat(64)}]}),/Conflicting/);assert.deepEqual(calls,['GET '+sitePath,'GET '+path]);calls.length=0;
 failOnce={path:sitePath,status:503};await assert.rejects(()=>seoEditorialRecheckHintsSave(input),/503/);
 assert.deepEqual(calls,['GET '+sitePath]);calls.length=0;
 failOnce={path,status:429};await assert.rejects(()=>seoEditorialRecheckHintsSave(input),/429/);
 assert.deepEqual(calls,['GET '+sitePath,'GET '+path]);calls.length=0;
 failOnce={path,status:503,afterPatch:true};await assert.rejects(()=>seoEditorialRecheckHintsSave({...input,targets:[{url:other}]}),/503/);
 assert.deepEqual(calls,['GET '+sitePath,'GET '+path,'PATCH '+path]);calls.length=0;
 assert.equal(value(docs.get(path).fields[EDITORIAL_RECHECK_HINT_FIELD]).targets.length,2,'unknown response must not replay applied CAS');
}finally{globalThis.fetch=originalFetch;}
console.log('editorial recheck hints smoke passed');
