import { MAX_ENCODED_PLANNING_DIGEST_BYTES } from '../packages/commands/src/seo-planning-digest-capacity.js';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {createEditorialTriage,finalDraftSample,samplePlainBody,canonicalKey} from '../packages/commands/src/editorial-public-triage.js';
import {CLEF_SAMPLE_POLICY_V1 as V1,CLEF_SAMPLE_POLICY_V2 as V2,readerValueV3ExpandedBytes} from '../packages/commands/src/editorial-sample-policy.js';
import {readEditorialRepairRouting} from '../packages/commands/src/editorial-repair-queue.js';
import {runStagedNativePrefix,classifyV2Observation,reserveV2DigestCapacity,editorialV2StorageReserveBound} from '../packages/commands/src/editorial-staged-prefix.js';
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
const fixture={"contractVersion":"clef-reader-value-v3-json-v1","rubricVersion":"reader-value-v3","providerModel":"clef-flash","maxExcerptCodePoints":1800,"maxExcerpts":4,"maxExpandedProviderJsonBytes":16000,"maxWorkflowJsonBytes":16000,"expandedOverheadByCardinality":[1271,2496,3721,4946],"workflowOverheadByCardinality":[37,40,43,46],"canonicalExcerpts":["Contract fixture ASCII 01","日本語の引用符「例」と漢字。","quote \" and backslash \\ — 例","Unicode 😀 space line paragraph"],"canonicalPrefixFixtures":[{"cardinality":1,"providerSha256":"269818a08fd0228f2b8427761f6f0ebb721cfdc5fe6b66f1de03b3f98364911f","expandedBytes":1296,"workflowBodySha256":"2e7b5386420051587ffd58a4d4de1bd9c617d4d05dfc53e429296211ca7b32dd","workflowBytes":62},{"cardinality":2,"providerSha256":"50df0feadc9298da3fc86d2f1ff97a18342417480c19c023c601c502d080696e","expandedBytes":2563,"workflowBodySha256":"299bb008ea2025e62352896ab3972227c2623b23b45828542326b0465ca9bbf7","workflowBytes":107},{"cardinality":3,"providerSha256":"73fd9d33338018aefef3b2027144ed8c3c45f248f7cc34f055117c8754b6f854","expandedBytes":3821,"workflowBodySha256":"1360764cd127a8a92b09052ea6090b7c3022bbbfaa5c8e7a9a8e24a5e82cdc52","workflowBytes":143},{"cardinality":4,"providerSha256":"0a61ce0c4942e4048bc7da4fab003cbba276a14ac3be134fbfa635b2142d61fa","expandedBytes":5083,"workflowBodySha256":"bca6f3da5a8893f7f91773f851b2b52890ea62800400d7a3470a30d205490c7d","workflowBytes":183}],"notes":["Bytes are UTF-8 JSON.stringify() output. Per-excerpt contribution is Buffer.byteLength(JSON.stringify(excerpt),'utf8') - 2; array/object punctuation and unchanged rubric questions are in the overhead.","The fixture is a test contract for the current native payload only, not an API, scoring policy, new provider request, authority or cache-key change. A changed rubric or payload shape needs explicit version validation and corresponding caller changes.","Fingerprints recorded offline from unchanged functions/cloudDecision.js blob f35d281928f26c9b1170c35e40846de40fe76b56 using the actual editorialRank transport with a mock provider."]};
for(const f of fixture.canonicalPrefixFixtures){
 const excerpts=fixture.canonicalExcerpts.slice(0,f.cardinality),wire=JSON.stringify({nonSensitive:true,excerpts});
 assert.equal(readerValueV3ExpandedBytes(excerpts),f.expandedBytes);
 assert.equal(Buffer.byteLength(wire),f.workflowBytes);assert.equal(hash(wire),f.workflowBodySha256);
}
// Real saved public layouts, official exact body selector, no live fetch. V2
// only changes the sample envelope; full source SHA/marker/privacy controls
// remain those of the actual V1 production extraction.
const qualification=JSON.parse(readFileSync(new URL('./fixtures/qualification-docs-public-html.json',import.meta.url),'utf8'));
for(const c of qualification.cases){
 const raw=gunzipSync(Buffer.from(c.htmlGzipBase64,'base64')),html=raw.toString();
 assert.equal(createHash('sha256').update(raw).digest('hex'),c.rawSha256);
 const a=finalDraftSample(c.url,new URL(c.url).origin,html),b=finalDraftSample(c.url,new URL(c.url).origin,html,V2);
 assert.ok(a&&b);assert.equal(a.fullSha,c.expectedFullSha);assert.equal(a.excerptSha,c.expectedExcerptSha);assert.equal(b.fullSha,a.fullSha);
 assert.equal(b.samplePolicyVersion,V2);assert.ok(Array.from(b.excerpt).length<=1800);assert.ok(b.excerpt.length>=a.excerpt.length);
}
for(const slug of ['hakushu-12','jameson','glenlivet-12']){
 const u='https://whisky-jp.antonbase.com/whisky/'+slug+'/',html=readFileSync(new URL('./fixtures/whisky-jp-'+slug+'-main.html',import.meta.url),'utf8');
 const a=finalDraftSample(u,new URL(u).origin,html),b=finalDraftSample(u,new URL(u).origin,html,V2);
 assert.ok(a&&b);assert.equal(b.fullSha,a.fullSha);assert.equal(b.samplePolicyVersion,V2);assert.equal(finalDraftSample(u,new URL(u).origin,'<meta name="robots" content="noindex">'+html,V2),null);
}
const origin='https://example.antonbase.com',urls=['a','b','c','d'].map(x=>origin+'/blog/'+x+'/'),at='2026-12-27T10:00:00.000Z',oldAt='2026-10-01T10:00:00.000Z',day=at.slice(0,10);
const oldText='prior exact editorial source '.repeat(15).trim(),oldSample=samplePlainBody(oldText)!;
const oldVisit=(url:string)=>({key:canonicalKey(url),at:oldAt,scoredAt:oldAt,fullSha:oldSample.fullSha,excerptSha:hash(oldSample.excerpt+url),valueRisk:.4,claimRisk:.2,scoreRubricVersion:'reader-value-v3',routingObservation:{inventorySeenAt:oldAt,lastKnownReleaseAt:Date.parse(oldAt)-100}});
const oldQ=(url:string)=>({url,observedAt:oldAt,excerptSha:hash(oldSample.excerpt+url),valueRisk:.4,claimRisk:.2});
const previous={status:'sampled' as const,capturedAt:oldAt,cursor:null,inventoryCount:4,attempted:4,scored:4,queue:urls.map(oldQ),visits:urls.map(oldVisit),routeCursors:{article:null,unknown:null}};
const body=(index:number,c='日')=>'<html><head></head><body><main><article><h1>'+['Alpha','Beta','Gamma','Delta'][index]+'</h1><p>'+c.repeat(1780)+'</p></article></main></body></html>';
const stagedSamples=urls.map((u,i)=>finalDraftSample(u,origin,body(i,'😀'),V2)!);
assert.ok(stagedSamples.every(x=>x.samplePolicyVersion===V2));
assert.ok(stagedSamples.every(x=>Array.from(x.excerpt).length<=1800));
const v1=finalDraftSample(urls[0],origin,body(0))!,v2=finalDraftSample(urls[0],origin,body(0),V2)!;
assert.equal(v1.fullSha,v2.fullSha);assert.equal(v1.samplePolicyVersion,undefined);
assert.ok(Array.from(v2.excerpt).length>Array.from(v1.excerpt).length);
assert.deepEqual(finalDraftSample(urls[0],origin,body(0),V1),v1);
assert.equal(samplePlainBody('日'.repeat(200)+' reader@example.com',V2),null);
assert.equal(samplePlainBody('日'.repeat(200)+String.fromCharCode(0xd800),V2),null);
assert.equal(finalDraftSample(urls[0],origin,'<meta name="robots" content="noindex">'+body(0),V2),null);
const native=(n:number,extra={})=>new Response(JSON.stringify({mode:'advisory',advisoryOnly:true,model:'@cf/cloudflare/clef-flash',check:'editorial_quality_check',primaryRisk:'valueRisk',rubricVersion:'reader-value-v3',cached:false,inputTokens:1000,estimatedNeurons:3.455,results:Array.from({length:n},()=>({valueRisk:.14,claimRisk:.1})),...extra}),{status:200,headers:{'content-type':'application/json'}});
async function invoke(opts:{second?:'402'|'429'|'cardinality'|'meter'|'rubric'|'cache'|'utc'|'capacity'|'oidc'|'oidc-utc';glyph?:string;storageActual?:boolean;blocked?:Set<string>;localMiss?:number;limit?:number;initial?:any;previouslyAssessed?:Set<string>}={}){
 let requests=0,gets=0,when=new Date(at);const sent:string[][]=[];const traces:number[]=[];
 const f=async(u:string|URL|Request,init?:RequestInit)=>{
  if(init?.method==='POST'){const parsed=JSON.parse(String(init.body));sent.push(parsed.excerpts);requests++;if(requests===2){
   if(opts.second==='402'||opts.second==='429')return new Response(JSON.stringify({reason:'FREE_LIMIT_OR_RATE_LIMIT'}),{status:+opts.second});
   if(opts.second==='cardinality')return native(0);
   if(opts.second==='meter')return native(parsed.excerpts.length,{inputTokens:null});
   if(opts.second==='rubric')return native(parsed.excerpts.length,{rubricVersion:'unknown'});
   if(opts.second==='cache')return native(parsed.excerpts.length,{cached:true});
   if(opts.second==='utc')when=new Date('2026-12-28T00:00:00.000Z');
  }return native(parsed.excerpts.length);}
  const i=urls.indexOf(String(u));assert.ok(i>=0);gets++;if(i===opts.localMiss)return new Response('',{status:404});
  return new Response(body(i,opts.glyph??'😀'),{headers:{'content-type':'text/html'}});
 };
 const trial=createEditorialTriage({freeOnly:'confirmed-free',budgetDay:day,tokenProvider:async()=> {if(requests===1&&opts.second==='oidc')throw Error('fixture');if(requests===1&&opts.second==='oidc-utc')when=new Date('2026-12-28T00:00:00.000Z');return 'fixture-only';}},f as typeof fetch,()=>when,{mode:'offline-v2-candidate',previouslyAssessedExcerptShas:opts.previouslyAssessed??new Set(),reserveStorage:(_origin,x)=>{traces.push(requests);return opts.storageActual?reserveV2DigestCapacity({analytics:'x'.repeat(MAX_ENCODED_PLANNING_DIGEST_BYTES-20)},field,x,0):opts.second!=='capacity'||requests===0;}});
 const result=await trial(origin,urls,opts.initial??previous,{limit:opts.limit??4,blockedKeys:opts.blocked,complete:true,queueRouting:{heldLookupComplete:true,releaseLookupComplete:true}});
 return {result,requests,gets,sent,traces};
}
const by=(r:any,u:string)=>r.visits.find((v:any)=>v.key===canonicalKey(u));
const qby=(r:any,u:string)=>r.queue.find((v:any)=>v.url===u);
const suffix=(r:any,start:number)=>{for(let i=start;i<urls.length;i++){const actual=by(r,urls[i]),original=oldVisit(urls[i]);assert.deepEqual(actual,{...original,routingObservation:{...original.routingObservation,inventorySeenAt:at}});assert.deepEqual(qby(r,urls[i]),oldQ(urls[i]));}};
const ok=await invoke({glyph:'日'});assert.equal(ok.requests,2);assert.deepEqual(ok.sent.map(s=>s.length),[2,2]);assert.equal(ok.gets,4);assert.equal(ok.result.scored,4);assert.equal(ok.result.cursor,urls[3]);assert.ok(ok.result.visits!.every(v=>v.samplePolicyVersion===V2&&v.legacyV1));assert.ok(ok.result.queue.every(q=>q.samplePolicyVersion===V2));
for(let i=0;i<urls.length;i++){
 const n=by(ok.result,urls[i]).nativeSampleReceipt,group=Math.floor(i/2);
 assert.deepEqual(n,{cached:false,inputTokens:1000,estimatedNeurons:3.455,requestSha:hash(JSON.stringify({nonSensitive:true,excerpts:ok.sent[group]})),responseSha:hash(await native(2).text()),cardinality:2,ordinal:i%2});
}
// Raw duplicate q / visit ambiguity must not disappear on repeat execution.
for(const duplicate of [
 {...ok.result,queue:[...ok.result.queue,ok.result.queue[0]]},
 {...ok.result,visits:[...ok.result.visits!,ok.result.visits![0]]},
 {...ok.result,queue:[...ok.result.queue,{...ok.result.queue[0],valueRisk:.95}]},
 {...ok.result,visits:[...ok.result.visits!,{...ok.result.visits![0],samplePolicyVersion:V1}]}
] as any[]){
 const first=await invoke({initial:duplicate});assert.equal(first.requests,0);assert.equal(first.gets,0);assert.equal(first.result.reason,'ambiguous_sample_policy_history');
 assert.deepEqual(first.result.queue,duplicate.queue);assert.deepEqual(first.result.visits,duplicate.visits);assert.equal(first.result.cursor,duplicate.cursor);assert.equal(first.result.capturedAt,duplicate.capturedAt);assert.deepEqual(first.result.queueRouting,duplicate.queueRouting);
 const second=await invoke({initial:first.result});assert.equal(second.requests,0);assert.equal(second.gets,0);assert.equal(second.result.reused,0);assert.deepEqual(second.result.queue,duplicate.queue);assert.deepEqual(second.result.visits,duplicate.visits);
}
const routing=readEditorialRepairRouting(ok.result,canonicalKey,Date.parse(at));assert.deepEqual(routing.counts,{actionable:0,recheck:0,clefPassCurrent:4,held:0});assert.deepEqual(routing.samplePolicyBreakdown,{v1Actionable:0,v1Pass:0,v2Actionable:0,v2Pass:4,migrationPending:0});
// Default V1 runtime cannot rate, restore missing q marker, or overwrite V2 or
// unknown data after a rollback. No actual public/provider call, no cursor,
// at/score/hold/marker change, including an evicted queue row with a V2 visit.
const forbidden=async()=>{throw Error('writer downgrade must not fetch');};
const v1Only=createEditorialTriage({freeOnly:'confirmed-free',budgetDay:day,tokenProvider:async()=>{throw Error('must not request token');}},forbidden as typeof fetch,()=>new Date(at));
for(const prev of [ok.result,{...ok.result,queue:ok.result.queue.slice(1)},{...previous,visits:previous.visits.map((v,i)=>i? v:{...v,samplePolicyVersion:'unknown'})},{...previous,queue:previous.queue.map((q,i)=>i?q:{...q,samplePolicyVersion:null})},{...previous,visits:previous.visits.map((v,i)=>i?v:{...v,lastNativeAttempt:{}})}] as any[]){
 const r=await v1Only(origin,urls,prev,{limit:4});assert.equal(r.reason,'sample_policy_writer_incompatible');assert.equal(r.attempted,0);assert.equal(r.scored,0);assert.deepEqual(r.queue,prev.queue);assert.deepEqual(r.visits,prev.visits);assert.deepEqual(r.queueRouting,prev.queueRouting);assert.equal(r.cursor,prev.cursor);assert.deepEqual(r.routeCursors,prev.routeCursors);
}
// Actual limit1 liveness: permanently unassessed known excerpt a must not
// starve already-due b/d or never-observed c. No invented visit/cooldown.
async function noSendLiveness(laneMix=false){
 const roster=laneMix?[origin+'/blog/b/',origin+'/misc-a/']:[...urls];
 const knownUrl=laneMix?roster[1]:roster[0],article=laneMix?roster[0]:roster[1];
 const localBody=(u:string)=>'<main><article><h1>fixture '+u.split('/').filter(Boolean).at(-1)+'</h1><p>'+('日'.repeat(1780))+'</p></article></main>';
 const known=finalDraftSample(knownUrl,origin,localBody(knownUrl),V2)!;
 const historical=laneMix?[article]:[roster[1],roster[3]];
 let state:any={...previous,inventoryCount:roster.length,queue:historical.map(oldQ),visits:historical.map(oldVisit)};
 const gets:string[]=[],posts:string[][]=[];
 const f=async(u:string|URL|Request,init?:RequestInit)=>{
  if(init?.method==='POST'){const x=JSON.parse(String(init.body)).excerpts;posts.push(x);return native(x.length);}
  const url=String(u);assert.ok(roster.includes(url));gets.push(url);return new Response(localBody(url),{headers:{'content-type':'text/html'}});
 };
 const runner=createEditorialTriage({freeOnly:'confirmed-free',budgetDay:day,tokenProvider:async()=> 'fixture'},f as typeof fetch,()=>new Date(at),{mode:'offline-v2-candidate',previouslyAssessedExcerptShas:new Set([known.excerptSha]),reserveStorage:()=>true});
 const run=async()=>{state=await runner(origin,roster,state,{limit:1,queueRouting:{heldLookupComplete:true,releaseLookupComplete:true}});return state;};
 const first=await run();assert.deepEqual(gets,[knownUrl]);assert.equal(posts.length,0);assert.equal(first.scored,0);assert.equal(first.reused,0);assert.equal(first.samplePolicyDeferrals.known_excerpt_without_exact_receipt,1);
 const lane=laneMix?'unknown':'article';assert.equal(first.samplePolicyDeferredCursors[lane],canonicalKey(knownUrl));assert.equal(first.routeCursors[lane],knownUrl);
 assert.equal(by(first,knownUrl),undefined);assert.equal(qby(first,knownUrl),undefined);
 const second=await run();assert.equal(gets[1],article);assert.equal(posts.length,1);assert.equal(second.scored,1);assert.equal(second.samplePolicyDeferredCursors.article,null);
 if(!laneMix){
  for(let i=0;i<4;i++)await run();
  for(const u of roster.slice(1)){assert.ok(gets.includes(u));assert.equal(by(state,u)?.samplePolicyVersion,V2);}
  assert.equal(posts.length,3);
 }
 assert.equal(by(state,knownUrl),undefined);assert.equal(qby(state,knownUrl),undefined);assert.equal(posts.flat().some(e=>e===known.excerpt),false);
 return {gets,posts:posts.length};
}
const live1=await noSendLiveness();assert.equal(live1.posts,3);
const mixed=await noSendLiveness(true);assert.equal(mixed.posts,1);
// Already assessed same standardized excerpt but new full body: no grade
// transfer, no new at/scoredAt. Only pending content_changed is recorded.
{
 const u=urls[0],html=body(0,'日'),sample=finalDraftSample(u,origin,html,V2)!;
 const priorQ={...oldQ(u),excerptSha:sample.excerptSha},priorV={...oldVisit(u),excerptSha:sample.excerptSha,fullSha:'a'.repeat(64)};
 // Force exact one-URL site, so no other coverage slot can intervene.
 const f=async(_u:string|URL|Request,init?:RequestInit)=>{assert.notEqual(init?.method,'POST');return new Response(html,{headers:{'content-type':'text/html'}});};
 const runner=createEditorialTriage({freeOnly:'confirmed-free',budgetDay:day,tokenProvider:async()=>{throw Error('no send');}},f as typeof fetch,()=>new Date(at),{mode:'offline-v2-candidate',previouslyAssessedExcerptShas:new Set(),reserveStorage:()=>true});
 const out=await runner(origin,[u],{...previous,inventoryCount:1,queue:[priorQ],visits:[priorV]},{limit:1,queueRouting:{heldLookupComplete:true,releaseLookupComplete:true}});
 assert.equal(out.scored,0);const v=by(out,u);assert.equal(v.at,oldAt);assert.equal(v.scoredAt,oldAt);assert.equal(v.fullSha,priorV.fullSha);assert.equal(v.valueRisk,.4);assert.equal(v.pendingScoreReason,'content_changed');assert.equal(v.unavailable,true);assert.deepEqual(qby(out,u),priorQ);
}
const noRoom=await invoke({storageActual:true});assert.equal(noRoom.requests,0);assert.equal(noRoom.result.scored,0);assert.equal(noRoom.result.cursor,null);assert.equal(noRoom.result.reason,'digest_capacity_unverified');suffix(noRoom.result,0);
const cap=await invoke({second:'capacity'});assert.equal(cap.requests,1);assert.equal(cap.gets,4);assert.equal(cap.result.scored,1);assert.equal(cap.result.cursor,urls[0]);assert.equal(cap.result.reason,'digest_capacity_unverified');suffix(cap.result,1);
for(const second of ['402','429','cardinality','meter','rubric','cache'] as const){
 const r=await invoke({second});assert.equal(r.requests,2);assert.equal(r.gets,4);assert.equal(r.result.scored,1);assert.equal(r.result.cursor,urls[0]);assert.equal(by(r.result,urls[0]).samplePolicyVersion,V2);
 assert.equal(by(r.result,urls[1]).lastNativeAttempt.outcome,second==='cache'?'cached_unknown':'uncertain');assert.equal(qby(r.result,urls[1]).valueRisk,.4);suffix(r.result,2);
}
for(const second of ['oidc','oidc-utc'] as const){const r=await invoke({second});assert.equal(r.requests,1);assert.equal(r.result.scored,1);assert.equal(r.result.cursor,urls[0]);assert.deepEqual(r.result.scoreRequestAttemptsByCardinality,[1,0,0,0]);suffix(r.result,1);}
const utc=await invoke({second:'utc'});assert.equal(utc.requests,2);assert.equal(utc.result.scored,2);assert.equal(utc.result.cursor,urls[1]);suffix(utc.result,2);
const blocked=await invoke({blocked:new Set([canonicalKey(urls[3])])});assert.equal(blocked.gets,3);assert.equal(blocked.requests,3);assert.equal(blocked.result.scored,3);
const miss=await invoke({second:'capacity',localMiss:1});assert.equal(miss.result.scored,1);assert.equal(miss.result.cursor,urls[1]);assert.equal(by(miss.result,urls[1]).pendingScoreReason,'render_unavailable');suffix(miss.result,2);
// Same observed excerpt, same full and exact V1 receipt: reuse V1, not V2.
const short='English body with a concrete description. '.repeat(10).trim(),shortOne=samplePlainBody(short,V2)!;const q={...oldQ(urls[0]),excerptSha:hash(shortOne.excerpt)},v={...oldVisit(urls[0]),excerptSha:q.excerptSha,fullSha:shortOne.fullSha};
const x=classifyV2Observation({...shortOne,url:urls[0],excerptSha:q.excerptSha},v,q,undefined,at,true,new Set([q.excerptSha]));assert.equal(x.kind,'reuse');if(x.kind==='reuse')assert.equal(x.policy,V1);
assert.equal(classifyV2Observation({...shortOne,url:urls[0],excerptSha:q.excerptSha,fullSha:'a'.repeat(64)},v,q,undefined,at,true,new Set()).kind,'blocked');
assert.equal(classifyV2Observation({...shortOne,url:urls[0],excerptSha:q.excerptSha},v,{...q,samplePolicyVersion:V2},undefined,at,true,new Set()).kind,'blocked');
assert.equal(classifyV2Observation({...shortOne,url:urls[0],excerptSha:q.excerptSha},undefined,undefined,undefined,at,true,new Set([q.excerptSha])).kind,'blocked');
// Pure prefix: only actual members marked on failed group; interleaved local
// rows remain pending unless an earlier completed group reaches them.
const calls:string[]=[],local:string[]=[],failed:string[]=[],indices:number[]=[];
const stages=[{kind:'local' as const,outcome:'front'},{kind:'native' as const,sample:{excerpt:'😀'.repeat(1800),id:'1'}},{kind:'local' as const,outcome:'middle'},{kind:'native' as const,sample:{excerpt:'🎉'.repeat(1800),id:'2'}},{kind:'local' as const,outcome:'tail'}];
const pr=await runStagedNativePrefix(stages,async g=>{calls.push(g[0].id);return g[0].id==='1'?{kind:'success',answers:[1]}:{kind:'attempted_failure',reason:'429'};},l=>local.push(l),()=>{},g=>failed.push(...g.map(s=>s.id)),i=>indices.push(i));
assert.deepEqual(calls,['1','2']);assert.deepEqual(local,['front','middle']);assert.deepEqual(failed,['2']);assert.deepEqual(indices,[0,1,2]);assert.equal(pr.prefix,3);
function field(value: unknown): any {
  if (value === null || value === undefined) return { nullValue: null };
  if (typeof value === 'string') return { stringValue: value };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number') return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(field) } };
  if (typeof value === 'object') return { mapValue: { fields: Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, item]) => [key, field(item)])) } };
  return { stringValue: String(value) };
}
const encode=field;
const minimal={success:{queue:[],visits:[]},failure:{queue:[],visits:[]}};
const bound1=editorialV2StorageReserveBound(origin,1,field)!,bound64=editorialV2StorageReserveBound(origin,64,field)!;assert.ok(bound1>0&&bound64>bound1);assert.equal(editorialV2StorageReserveBound(origin,65,field),null);assert.equal(editorialV2StorageReserveBound('http://example.antonbase.com',4,field),null);assert.equal(reserveV2DigestCapacity({analytics:'x'.repeat(MAX_ENCODED_PLANNING_DIGEST_BYTES-1)},field,minimal,bound1),false);assert.equal(reserveV2DigestCapacity({},field,minimal,bound64),true);
assert.equal(reserveV2DigestCapacity({analytics:'x'.repeat(MAX_ENCODED_PLANNING_DIGEST_BYTES-20)},encode,minimal,0),false);
assert.equal(reserveV2DigestCapacity({analytics:'x'.repeat(100)},encode,minimal,undefined),false);
assert.equal(reserveV2DigestCapacity({analytics:'x'.repeat(100)},encode,minimal,200),true);
// Exact serialized full-document boundary, using the existing Firestore field()
// implementation, not a patch-size estimate.
const sizeFor=(n:number)=>{const x={analytics:'x'.repeat(n),editorialTriage:minimal.success};return Math.max(Buffer.byteLength(JSON.stringify(x)),Buffer.byteLength(JSON.stringify({fields:Object.fromEntries(Object.entries(x).map(([k,v])=>[k,encode(v)]))})));};
const overhead=sizeFor(0);for(const [delta,expected] of [[-1,true],[0,true],[1,false]] as const)assert.equal(reserveV2DigestCapacity({analytics:'x'.repeat(MAX_ENCODED_PLANNING_DIGEST_BYTES-overhead+delta)},encode,minimal,0),expected);
// Across multiple independent sites, existing global 80 request and 500k
// workflow-byte counters remain the final gate. No later suffix is mutated.
async function capRun(glyph:string,maxSites:number,priorSpent=false,repeat=1780){
 let post=0,wire=0,gets=0;let currentOrigin='',counter=0;const responseSizes:number[]=[];
 const f=async(u:string|URL|Request,init?:RequestInit)=>{
  if(init?.method==='POST'){const b=String(init.body),excerpts=JSON.parse(b).excerpts;post++;wire+=Buffer.byteLength(b);responseSizes.push(excerpts.length);return native(excerpts.length,priorSpent?{inputTokens:27500,estimatedNeurons:27500*3455/1_000_000}:{});}
  assert.ok(String(u).startsWith(currentOrigin));gets++;const ix=counter++;return new Response('<main><article><h1>unique '+ix+'</h1><p>'+glyph.repeat(repeat)+'</p></article></main>',{headers:{'content-type':'text/html'}});
 };
 const runner=createEditorialTriage({freeOnly:'confirmed-free',budgetDay:day,tokenProvider:async()=> 'fixture'},f as typeof fetch,()=>new Date(at),{mode:'offline-v2-candidate',previouslyAssessedExcerptShas:new Set(),reserveStorage:()=>true});
 let stop:string|undefined;
 for(let i=0;i<maxSites;i++){currentOrigin='https://test'+i+'.antonbase.com';const paths=['a','b','c','d'].map(x=>currentOrigin+'/blog/'+x+'/');const r=await runner(currentOrigin,paths,undefined,{limit:4});if(r.stopCause){stop=r.stopCause;if(stop==='request_cap'||stop==='remaining_input_bytes'||stop==='editorial_daily_budget')break;}}
 return {post,wire,gets,stop,responseSizes};
}
const requestCap=await capRun('x',81,false,1000);assert.equal(requestCap.post,80);assert.equal(requestCap.stop,'request_cap');assert.ok(requestCap.wire<=500000);
const largeRequestByteCap=await capRun('😀',20);assert.ok(largeRequestByteCap.post>64&&largeRequestByteCap.post<80&&largeRequestByteCap.wire<=500000);assert.equal(largeRequestByteCap.stop,'remaining_input_bytes');
const byteCap=await capRun('日',40);assert.ok(byteCap.post<64&&byteCap.wire<=500000);assert.equal(byteCap.stop,'remaining_input_bytes');
const dailyCap=await capRun('😀',10,true);assert.equal(dailyCap.post,10);assert.equal(dailyCap.stop,'editorial_daily_budget');
console.log('Phase B/C actual triage offline staged-prefix regression PASS');
