import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { firestore, firestoreEditorialScopeRead, FirestoreError, field, EDITORIAL_SCOPE_TASK_LIMIT, EDITORIAL_OWNERSHIP_SCOPE_TASK_PROJECTION } from '../packages/db/src/firestore.js';
import { seoPlanningDigestGet } from '../packages/commands/src/seo-planning-digest.js';
import { canonicalKey } from '../packages/commands/src/editorial-public-triage.js';
import { exactScopeCanonical } from '../packages/commands/src/editorial-live-pages-alias.js';
import { paceCloudWrite } from '../packages/commands/src/remote-site-operations.js';


// Standard HTML parser regression: old handcrafted tokenization failures,
// implicit/late head, hidden canonical, malformed comments/raw text, Unicode
// whitespace, duplicate attributes and canonical relations all fail closed.
{
 const expected='https://site.example/whisky/one/';
 const link='<link rel="canonical" href="'+expected+'">';
 const doc=(s:string)=>'<!doctype html><html><head>'+s+'</head><body><p>x</p></body></html>';
 assert.equal(exactScopeCanonical(doc(link),expected),true);
 assert.equal(exactScopeCanonical(doc(link+'<script>const example = \'<link rel="canonical" href="/not-a-real-tag/">\';</script>'),expected),true);
 assert.equal(exactScopeCanonical(doc('<link rel="CANONICAL" href="'+expected+'">'),expected),true);
 assert.equal(exactScopeCanonical('<!doctype html><html><head>'+link+'</head><body><table><tr><td>x</td></tr></table><svg><linearGradient id="x"></linearGradient></svg></body></html>',expected),true);
 for(const u of [expected+'?q=1',expected+'#fragment',expected.replace('https:','http:'),expected.replace('/whisky/one/','/%77hisky/one/'),'/whisky/one/'])
  assert.equal(exactScopeCanonical(doc('<link rel="canonical" href="'+u+'">'),u),false);
 for(const html of [
   doc(link+link),doc(link+'<link rel="c&#97;nonical" href="'+expected+'">'),
   doc(link+'<script>x</script x>'+link+'<script>x</script>'),
   doc(link+'<!-->'+link+'<!-- -->'),doc(link+'<!--->'+link+'<!-- -->'),
   doc(link+'<!-- foo --!>'+link+'<!-- -->'),doc(link+'<!-- <!-- '+link+' -->'),
   doc('<template><template></template>'+link+'</template>'),doc(link+'<template>'+link+'</template>'),
   doc(link+'<noscript>'+link+'</noscript>'),
   doc('<link rel="canonical\u00a0" href="'+expected+'">'),
   doc('<link\u00a0rel="canonical" href="'+expected+'">'),
   doc('<link rel="canonical" rel="other" href="'+expected+'">'),
   doc(link+'<base href="https://foreign.example/">'),
   doc(link+'<meta http-equiv="refresh" content="1;url=https://foreign.example/">'),
   doc('<link rel="canonical" href="'+expected.replace(':','&#58;')+'">'),
   doc('<link rel="canonical canonical" href="'+expected+'">'),
   '<!doctype html><html><head>'+link+'</head><body><select>'+link+'<option>choice</option></select></body></html>',
   '<!doctype html><html><head>'+link+'</head><body><select><base href="https://foreign.example/"><option>choice</option></select></body></html>',
   '<!doctype html><html><head>'+link+'</head><body><select><div>ignored markup</div><option>choice</option></select></body></html>',
   '<!doctype html><html><head>'+link+'</head><body><body>x</body></body></html>',
   '<!doctype html><html><head>'+link+'</head><body><html>x</html></body></html>',
   '<!doctype html><html><head>'+link+'</head><body><head></head>x</body></html>',
   '<!doctype html><html><head>'+link+'</head><body>x</body></body></html>',
   '<!doctype html><html><head>'+link+'</head><body>x</body></html></html>',
   '<!doctype html><html><html><head>'+link+'</head><body>x</body></html></html>',
   '<!doctype html><html><head>'+link+'</head><body>x</not-real></body></html>',
   '<!doctype html><html><head>'+link+'</head><body>x</body></html><head></head>',
   doc('<link rel="canonical" href="/whisky/one/">'),
   '<!doctype html><html><body><head>'+link+'</head><p>x</p></body></html>',
   '<!doctype html><html><head><body>'+link+'</head><p>x</p></body></html>',
   '<!doctype html><html><head\u00a0>'+link+'</head><body>x</body></html>',
   '<!doctype html><html>\u00a0<head>'+link+'</head><body>x</body></html>',
   '<!doctype html><html><head></head><body>'+link+'</body></html>',
   '<!doctype html><html><head>'+link+'</head><body>x</body>',
   '<!doctype html><html><head>'+link+'</head><body>'+link+'</body></html>'
 ])assert.equal(exactScopeCanonical(html,expected),false,html.slice(0,120));
}

// Deterministic Firestore retry double. Never loads .env or touches production data.
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify({ client_email: 'test@example.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }), project_id: 'test' });
process.env.FIREBASE_PROJECT_ID = 'test';
delete process.env.KEYWORDS_FIRESTORE_RETRY_ATTEMPTS;
const originalFetch = globalThis.fetch;
const originalNow = Date.now;
let calls: string[] = [];
let script: Array<{ status: number; body?: unknown; retryAfter?: string }> = [];

globalThis.fetch = async (input, init) => {
  const url = String(input);
  if (url === 'https://oauth2.googleapis.com/token') return Response.json({ access_token: 'test-access-token', expires_in: 3600 });
  assert.ok(url.startsWith('https://firestore.googleapis.com/'), `Unexpected network: ${url}`);
  calls.push(url);
  const step = script.shift() ?? { status: 200, body: {} };
  const headers = step.retryAfter !== undefined ? { 'retry-after': step.retryAfter } : undefined;
  return Response.json(step.body ?? {}, { status: step.status, headers });
};

try {
  // 429 with Retry-After: 0, then 503, then success: three attempts, one result.
  script = [
    { status: 429, retryAfter: '0' },
    { status: 503 },
    { status: 200, body: { ok: true } },
  ];
  calls = [];
  assert.deepEqual(await firestore('/sites?pageSize=1'), { ok: true });
  assert.equal(calls.length, 3);

  // Non-retryable status fails immediately without another attempt.
  script = [{ status: 400, body: {} }, { status: 200, body: {} }];
  calls = [];
  await assert.rejects(firestore('/sites?pageSize=1'), (error: unknown) => error instanceof FirestoreError && error.status === 400);
  assert.equal(calls.length, 1);

  // Retry budget exhausted: three retries (four attempts) then the last 429 surfaces.
  script = [{ status: 429 }, { status: 429 }, { status: 429 }, { status: 429 }, { status: 200, body: {} }];
  calls = [];
  await assert.rejects(firestore('/sites?pageSize=1'), (error: unknown) => error instanceof FirestoreError && error.status === 429);
  assert.equal(calls.length, 4);

  // Retries can be disabled entirely through the environment.
  process.env.KEYWORDS_FIRESTORE_RETRY_ATTEMPTS = '0';
  script = [{ status: 429 }, { status: 200, body: {} }];
  calls = [];
  await assert.rejects(firestore('/sites?pageSize=1'), (error: unknown) => error instanceof FirestoreError && error.status === 429);
  assert.equal(calls.length, 1);
  delete process.env.KEYWORDS_FIRESTORE_RETRY_ATTEMPTS;

  // Bulk control-plane writes can be paced to stay under Firestore throttling.
  process.env.KEYWORDS_FIRESTORE_WRITE_DELAY_MS = '0';
  const fastStart = Date.now();
  await paceCloudWrite();
  assert.ok(Date.now() - fastStart < 1000, 'zero delay must not wait');
  delete process.env.KEYWORDS_FIRESTORE_WRITE_DELAY_MS;
  const slowStart = Date.now();
  await paceCloudWrite();
  const elapsed = Date.now() - slowStart;
  assert.ok(elapsed >= 300 && elapsed < 5000, `default delay should wait ~400ms (waited ${elapsed}ms)`);

  // Daily quota exhaustion is terminal for this invocation and short-circuits
  // further calls in the same warm worker; generic 429 retry remains tested above.
  script = [{ status: 429, body: {error: {status:'RESOURCE_EXHAUSTED',message:'Quota exceeded for daily free-tier reads'}}}, {status:200,body:{ok:true}}];
  calls = [];
  await assert.rejects(firestore('/sites?pageSize=1'), (error: unknown) => error instanceof FirestoreError && error.status === 429);
  assert.equal(calls.length, 1, 'known daily quota exhaustion must not retry');
  await assert.rejects(firestore('/sites?pageSize=1'), (error: unknown) => error instanceof FirestoreError && error.status === 429);
  assert.equal(calls.length, 1, 'quota cooldown must reject before issuing another request');
  const quotaAt = Date.now();
  Date.now = () => quotaAt + 31_000;
  await assert.rejects(firestore('/sites?pageSize=1'), (error: unknown) => error instanceof FirestoreError && error.status === 429);
  assert.equal(calls.length, 1, 'daily quota must not be probed again after only 30 seconds');
  Date.now = () => quotaAt + 301_000;
  assert.deepEqual(await firestore('/sites?pageSize=1'), { ok: true }, 'a later request can recover after cooldown');

  console.log('firestore retry smoke passed: transient retries, daily quota fail-fast/circuit, and bulk write pacing');
} finally {
  globalThis.fetch = originalFetch;
  Date.now = originalNow;
}

// Scope worklist only: a single elapsed deadline cancels actual I/O and
// backoff, rather than returning early while more billed reads can start.
// All requests use generated fixture credentials and a synthetic fetch.
{
 const keys=['SITES_FIREBASE_SERVICE_ACCOUNT_JSON','SITES_FIREBASE_PROJECT_ID','FIRESTORE_SINGLE_PROJECT','KEYWORDS_FIRESTORE_RETRY_ATTEMPTS','CLOUDFLARE_ACCOUNT_ID','CLOUDFLARE_API_TOKEN'] as const;
 const saved=Object.fromEntries(keys.map(k=>[k,process.env[k]]));
 const realFetch=globalThis.fetch,realTimeout=AbortSignal.timeout;
 const path='/seoPlanningDigests/synthetic',siteId='synthetic',origin='https://synthetic.antonbase.com',repo='fixture/synthetic',url=origin+'/blog/article/';
 const query={method:'POST',body:JSON.stringify({structuredQuery:{from:[{collectionId:'seoTasks'}],
   where:{fieldFilter:{field:{fieldPath:'siteId'},op:'EQUAL',value:{stringValue:siteId}}},limit:200}})};
 assert.equal(EDITORIAL_SCOPE_TASK_LIMIT,200);
 const digestDoc=()=>{
   const at=new Date(Date.now()-1000).toISOString(),h='a'.repeat(64),key=canonicalKey(url);
   const triage={status:'sampled',capturedAt:at,cursor:null,inventoryCount:1,attempted:1,scored:1,
     queue:[{url,observedAt:at,excerptSha:h,valueRisk:.25,claimRisk:.2}],
     visits:[{key,at,scoredAt:at,fullSha:h,excerptSha:h,valueRisk:.25,claimRisk:.2,scoreRubricVersion:'reader-value-v3',routingObservation:{inventorySeenAt:at}}],
     queueRouting:{policyVersion:'clef-repair-v2',rubricVersion:'reader-value-v3',capturedAt:at,inventoryComplete:true,
       heldLookupComplete:false,releaseLookupComplete:false,unscoredInInventory:0,heldInScope:0,heldScoreKeys:[],manualHoldKeys:[]}};
   return {fields:Object.fromEntries(Object.entries({siteId,productionUrl:origin,repository:repo,editorialTriage:triage}).map(([k,v])=>[k,field(v)]))};
 };
 const taskRows=(count=1)=>{
   const readTime=new Date().toISOString();
   return Array.from({length:count},(_,i)=>({document:{name:'projects/fixture/databases/(default)/documents/seoTasks/row-'+i,
     fields:Object.fromEntries(Object.entries({siteId,repo,status:'in_progress',
       // Only the last row is relevant. It must still hold our target after the former 100-row boundary.
       targetUrls:[i===count-1?url:origin+'/blog/unrelated-'+i+'/'],history:[],gitOperationCheckpoint:null,deploymentVerification:{status:'pending'}
     }).map(([k,v])=>[k,field(v)]))},readTime}));
 };
 let mode='',controller=new AbortController(),dbCalls=0;
 let observed:Array<{kind:'token'|'db'|'provider'|'public';method:string;signal?:AbortSignal|null}>=[];
 let requestedTimeouts:number[]=[],observedTaskLimits:number[]=[];
 const timeout=()=>controller.abort(new DOMException('fixture deadline','TimeoutError'));
 const pending=(signal?:AbortSignal|null)=>new Promise<never>((_,reject)=>{
   assert.ok(signal);if(signal.aborted){reject(signal.reason);return;}
   signal.addEventListener('abort',()=>reject(signal.reason),{once:true});queueMicrotask(timeout);
 });
 const reset=(name:string)=>{
   mode=name;controller=new AbortController();dbCalls=0;observed=[];requestedTimeouts=[];observedTaskLimits=[];
   delete process.env.FIRESTORE_SINGLE_PROJECT;delete process.env.KEYWORDS_FIRESTORE_RETRY_ATTEMPTS;
   process.env.SITES_FIREBASE_SERVICE_ACCOUNT_JSON=JSON.stringify({client_email:name+'@example.invalid',private_key:privateKey.export({type:'pkcs8',format:'pem'}),project_id:'fixture-'+name});
   process.env.SITES_FIREBASE_PROJECT_ID='fixture-'+name;
 };
 const isTimeout=(e:unknown)=>e instanceof DOMException&&e.name==='TimeoutError';
 const tokenBody={access_token:'scope-fixture',expires_in:3600};
 const cfAlias='synthetic.pages.dev',aliasTarget='https://'+cfAlias+'/blog/other';
 const aliasRow=(foreignDb=false,held=false)=>{
   const readTime=new Date().toISOString(),src=held?'https://'+cfAlias+'/blog/article':aliasTarget;
   const t={siteId,repo,status:'proposed',targetUrls:[src],resultCommitSha:null,executionClaim:null,gitOperationCheckpoint:null,completedAt:null,acceptanceChecks:[],
     history:[{event:'ready',at:readTime,actor:'fixture',detail:'legacy old target'}],
     deliveryHandoff:{state:'none',validationSummary:'',lastError:'',updatedAt:null,handedOffAt:null,baseSha:null,headSha:null,branch:null,prUrl:null,prNumber:null},
     deploymentVerification:{status:'pending',productionUrl:src,deployedCommitSha:null,checkedAt:null,detail:'pending'}};
   const rows=[{document:{name:'projects/fixture-'+(foreignDb?'wrong':mode)+'/databases/(default)/documents/seoTasks/legacy',
     fields:Object.fromEntries(Object.entries(t).map(([k,v])=>[k,field(v)]))},readTime}];
   if(mode==='routeAliasMissingFields')delete rows[0]!.document.fields.completedAt;
   if(mode==='routeAliasMissingResult')delete rows[0]!.document.fields.resultCommitSha;
   const missing=[['routeAliasMissingClaim','executionClaim'],['routeAliasMissingCheckpoint','gitOperationCheckpoint'],
     ['routeAliasMissingAcceptance','acceptanceChecks'],['routeAliasMissingHandoff','deliveryHandoff'],
     ['routeAliasMissingDeployment','deploymentVerification']] as const;
   for(const [fixture,key] of missing)if(mode===fixture||(mode==='routeAliasLegacyDefaults'||mode==='routeAliasLegacyDefaultsHold'))delete rows[0]!.document.fields[key];
   if(mode==='routeAliasMalformedClaim')rows[0]!.document.fields.executionClaim={mapValue:{unexpected:[]}};
   if(mode==='routeAliasMalformedAcceptance')rows[0]!.document.fields.acceptanceChecks={arrayValue:{unexpected:[]}};
   if(mode==='routeAliasPresentNullHandoff')rows[0]!.document.fields.deliveryHandoff=field(null);
   if(mode==='routeAliasPresentNullDeployment')rows[0]!.document.fields.deploymentVerification=field(null);
   if(mode==='routeAliasOwner')rows[0]!.document.fields.executionClaim=field({runId:'old-owner'});
   if(mode==='routeAliasRefused')rows[0]!.document.fields.history=field([...t.history,{event:'worker_operation_refused',at:readTime,actor:'fixture',detail:'prior refusal'}]);
   if(mode==='routeAliasNonProposed')rows[0]!.document.fields.status=field('in_progress');
   if(mode==='routeAliasAcceptance')rows[0]!.document.fields.acceptanceChecks=field([{url:src,containsText:'fixture'}]);
   if(mode==='routeAliasMultiple')rows.push({...rows[0]!,document:{...rows[0]!.document,name:rows[0]!.document.name+'-second'}});
   if(mode==='routeAliasOtherTask'){
     const other=taskRows(1)[0]!;other.readTime=readTime;other.document.fields.repo=field('fixture/different');rows.push(other);
   }
   return rows;
 };
 const providerProject=()=>({id:'a0000000-0000-0000-0000-000000000001',name:'synthetic',subdomain:cfAlias,
   domains:[cfAlias,'synthetic.antonbase.com'],source:{type:'github',config:{owner:'fixture',repo_name:'synthetic'}},
   production_branch:'main',canonical_deployment:{id:'a0000000-0000-0000-0000-000000000002',environment:'production',
     is_skipped:false,latest_stage:{name:'deploy',status:'success',ended_on:new Date(Date.now()-1000).toISOString()},
     deployment_trigger:{type:'github:push',metadata:{branch:'main',commit_hash:'a'.repeat(40),commit_dirty:false}}}});
 const docHtml=(canonical:string)=>'<!doctype html><html><head><link rel="canonical" href="'+canonical+'"></head><body><p>fixture</p></body></html>';
 const quotaBody={error:{status:'RESOURCE_EXHAUSTED',message:'Quota exceeded for daily free-tier reads'}};
 const assertSameSignal=()=>assert.ok(observed.every(x=>x.signal===controller.signal));
 try{
   globalThis.fetch=async(input,init)=>{
     const u=String(input),token=u==='https://oauth2.googleapis.com/token',signal=init?.signal;
     if(mode.startsWith('routeAlias')&&u.startsWith('https://api.cloudflare.com/client/v4/accounts/fixture-account/pages/projects')){
       observed.push({kind:'provider',method:init?.method??'GET',signal});
       assert.equal(init?.method,'GET');assert.equal(init?.redirect,'error');assert.equal(new Headers(init?.headers).get('authorization'),'Bearer fixture-cf-token');
       if(mode==='routeAliasProvider429')return Response.json({success:false},{status:429});
       if(mode==='routeAliasTimeout')return pending(signal);
       const project=providerProject();
       if(u.includes('?')){
         assert.ok(u.endsWith('/pages/projects?page=1&per_page=10'));
         if(mode==='routeAliasWrongRepo')project.source.config.repo_name='different';
         const list=mode==='routeAliasAmbiguous'?[project,{...project,name:'other',subdomain:'other.pages.dev',domains:[cfAlias.toUpperCase()]}]:[project];
         return Response.json({success:true,result:list,result_info:{page:1,per_page:10,count:list.length,total_count:list.length,total_pages:1}});
       }
       assert.ok(u.endsWith('/pages/projects/synthetic'));
       if(mode==='routeAliasWrongDetail')project.production_branch='different';
       if(mode==='routeAliasWrongCommit')project.canonical_deployment.deployment_trigger.metadata.commit_dirty=true;
       return Response.json({success:true,result:project});
     }
     if(mode.startsWith('routeAlias')&&(u.startsWith('https://'+cfAlias+'/')||u.startsWith(origin+'/'))){
       observed.push({kind:'public',method:init?.method??'GET',signal});
       assert.equal(init?.method,'GET');assert.equal(init?.redirect,'manual');assert.equal(new Headers(init?.headers).get('authorization'),null);
       if(mode==='routeAliasPublic429'||(mode==='routeAliasCurrent429'&&u.startsWith(origin+'/')))return new Response('',{status:429});
       const target=(mode==='routeAliasHold'||mode==='routeAliasLegacyDefaultsHold')?url:origin+'/blog/other/';
       const oldTarget=(mode==='routeAliasHold'||mode==='routeAliasLegacyDefaultsHold')?'https://'+cfAlias+'/blog/article':aliasTarget;
       if(u===oldTarget)return new Response(null,{status:308,headers:{location:mode==='routeAliasBadRedirect'?'/blog/different/':new URL(oldTarget).pathname+'/'}});
       assert.ok(u===oldTarget+'/'||u===target);
       const canonical=mode==='routeAliasBadCanonical'||(mode==='routeAliasCurrentCanonical'&&u===target)?'https://foreign.example/blog/other/':target;
       return new Response(docHtml(canonical),{status:200,headers:{'content-type':'text/html; charset=utf-8',link:mode==='routeAliasBadHeader'?'<'+target+'>; rel="canonical"':'<https://fonts.googleapis.com>; rel="preconnect"'}});
     }
     assert.ok(token||u.startsWith('https://firestore.googleapis.com/'));
     observed.push({kind:token?'token':'db',method:init?.method??'GET',signal});
     if(token){
       if(mode==='token')return pending(signal);
       if(mode==='tokenBody')return {ok:true,json:()=>pending(signal)} as unknown as Response;
       return Response.json(tokenBody);
     }
     dbCalls++;
     if(u.endsWith(':runQuery')){
       const q=JSON.parse(String(init?.body)).structuredQuery;observedTaskLimits.push(q.limit);
       if(mode.startsWith('route'))assert.deepEqual(q.select?.fields?.map((x:any)=>x.fieldPath),EDITORIAL_OWNERSHIP_SCOPE_TASK_PROJECTION);
     }
     if(mode==='db'||mode==='routeDigestTimeout'||(mode==='routeQueryTimeout'&&u.endsWith(':runQuery')))return pending(signal);
     if(mode==='dbBody')return {ok:true,json:()=>pending(signal)} as unknown as Response;
     if(mode==='rateBody')return {ok:false,status:429,clone:()=>({json:()=>pending(signal)})} as unknown as Response;
     if(mode==='retryWait'&&dbCalls===1)return {ok:false,status:429,headers:new Headers({'Retry-After':'0.04'}),
       clone:()=>({json:async()=>{setTimeout(timeout,0);return {error:{message:'fixture transient'}};}})} as unknown as Response;
     if((mode==='transient'||mode==='write'||mode==='commit')&&dbCalls===1)return Response.json({}, {status:mode==='transient'?429:503,headers:{'Retry-After':'0'}});
     if(mode==='rate'||mode==='routeRate')return Response.json({error:{message:'fixture transient'}},{status:429});
     if(mode==='daily'||mode==='routeDaily')return Response.json(quotaBody,{status:429});
     // Even when a deadline races a completed 429 parse, known daily quota
     // remains a daily circuit; timeout cannot invent a daily quota from a failed parse.
     if(mode==='dailyRace')return {ok:false,status:429,clone:()=>({json:async()=>{timeout();return quotaBody;}})} as unknown as Response;
     if(mode==='routeMissing')return Response.json({}, {status:404});
     if(mode.startsWith('routeAlias'))return Response.json(u.endsWith(':runQuery')?aliasRow(mode==='routeAliasForeignDb',mode==='routeAliasHold'||mode==='routeAliasLegacyDefaultsHold'):digestDoc());
     if(mode.startsWith('route'))return Response.json(u.endsWith(':runQuery')?taskRows(mode.startsWith('routeCount')?Number(mode.slice('routeCount'.length)):1):digestDoc());
     return Response.json({ok:true});
   };
   for(const name of ['token','tokenBody','db','dbBody','rateBody','retryWait']){
     reset(name);
     if(name==='rateBody')process.env.KEYWORDS_FIRESTORE_RETRY_ATTEMPTS='0';
     await assert.rejects(firestoreEditorialScopeRead(path,undefined,controller.signal),isTimeout);
     assertSameSignal();assert.equal(dbCalls,name.startsWith('token')?0:1);
     await new Promise(r=>setTimeout(r,55)); // beyond synthetic Retry-After
     assert.equal(dbCalls,name.startsWith('token')?0:1);
   }
   reset('success');
   assert.deepEqual(await firestoreEditorialScopeRead(path,undefined,controller.signal),{ok:true});
   assert.deepEqual(await firestoreEditorialScopeRead(':runQuery',query,controller.signal),{ok:true});
   assertSameSignal();assert.equal(dbCalls,2);
   reset('transient');
   assert.deepEqual(await firestoreEditorialScopeRead(path,undefined,controller.signal),{ok:true});
   assertSameSignal();assert.equal(dbCalls,2);
   reset('rate');process.env.KEYWORDS_FIRESTORE_RETRY_ATTEMPTS='0';
   await assert.rejects(firestoreEditorialScopeRead(path,undefined,controller.signal),e=>e instanceof FirestoreError&&e.status===429&&!e.kind);
   assert.equal(dbCalls,1);assertSameSignal();
   reset('write');
   assert.deepEqual(await firestore(path,{method:'PATCH',body:'{}'}),{ok:true});
   assert.equal(dbCalls,2);assert.ok(observed.every(x=>!x.signal));
   reset('commit');
   assert.deepEqual(await firestore(':commit',{method:'POST',body:JSON.stringify({writes:[{update:{name:'projects/fixture/databases/(default)/documents/seoTasks/one'}}]})}),{ok:true});
   assert.equal(dbCalls,2);assert.ok(observed.every(x=>!x.signal));
   reset('wrong');
   await assert.rejects(firestoreEditorialScopeRead(path,{method:'PATCH',body:'{}'},controller.signal),/not_editorial_scope_read/);
   await assert.rejects(firestoreEditorialScopeRead(':commit',{method:'POST',body:'{}'},controller.signal),/not_editorial_scope_read/);
   await assert.rejects(firestoreEditorialScopeRead(path,{headers:{authorization:'not-allowed'}},controller.signal),/not_editorial_scope_read/);
   const q0=JSON.parse(query.body).structuredQuery;
   for(const bad of [
     {...q0,offset:10000},{...q0,startAt:{values:[]}},{...q0,endAt:{values:[]}},{...q0,orderBy:[]},{...q0,limit:201},
     {...q0,from:[{collectionId:'articles'}]},{...q0,from:[{collectionId:'seoTasks',allDescendants:true}]},
     {...q0,where:{...q0.where,compositeFilter:{}}},{...q0,where:{fieldFilter:{...q0.where.fieldFilter,op:'NOT_EQUAL'}}},
     {...q0,where:{fieldFilter:{...q0.where.fieldFilter,value:{stringValue:siteId,integerValue:'1'}}}},
     {...q0,select:{fields:Array.from({length:11},()=>({fieldPath:'siteId'}))}},
   ]) await assert.rejects(firestoreEditorialScopeRead(':runQuery',{method:'POST',body:JSON.stringify({structuredQuery:bad})},controller.signal),/not_editorial_scope_read/);
   await assert.rejects(firestoreEditorialScopeRead(':runQuery',{method:'POST',body:JSON.stringify({structuredQuery:q0,newTransaction:{}})},controller.signal),/not_editorial_scope_read/);
   assert.equal(observed.length,0);
   reset('expired');timeout();await assert.rejects(firestoreEditorialScopeRead(path,undefined,controller.signal),isTimeout);assert.equal(observed.length,0);
   for(const name of ['daily','dailyRace']){
     reset(name);const check=(e:unknown)=>e instanceof FirestoreError&&e.status===429&&e.kind==='daily_quota';
     await assert.rejects(firestoreEditorialScopeRead(path,undefined,controller.signal),check);
     assert.equal(dbCalls,1);controller=new AbortController();
     await assert.rejects(firestoreEditorialScopeRead(path,undefined,controller.signal),check);
     assert.equal(dbCalls,1);
   }

   // The actual GET adapter starts the configured deadline exactly once and
   // shares it across both reads. No deadline is allocated for ordinary GET.
   AbortSignal.timeout=(ms)=>{requestedTimeouts.push(ms);return controller.signal;};
   reset('routeSuccess');
   const success=await seoPlanningDigestGet({siteId,editorialWorklist:true});
   assert.deepEqual(requestedTimeouts,[60_000]);assertSameSignal();assert.equal(dbCalls,2);
   assert.equal(success.editorialWorklist.status,'site_tasks_verified');assert.equal(success.editorialWorklist.scopedRepairQueue.counts.held,1);
   assert.deepEqual(observedTaskLimits,[200]);
   // Same user-facing boolean and two existing operations. Complete snapshots
   // of 100..199 rows now work, even when the last row carries the actual owner.
   // At/full beyond 200, never use partial evidence or issue a second query.
   for(const count of [99,100,101,199,200,201]){
     reset('routeCount'+count);
     const scoped=await seoPlanningDigestGet({siteId,editorialWorklist:true});
     assert.deepEqual(requestedTimeouts,[60_000]);assertSameSignal();assert.equal(dbCalls,2);
     assert.deepEqual(observedTaskLimits,[200]);
     if(count>=200)assert.deepEqual(scoped.editorialWorklist,{status:'unavailable',activeReviewQueue:[],reason:'cap',scopedRepairQueue:null});
     else{
       assert.equal(scoped.editorialWorklist.status,'site_tasks_verified');
       assert.equal(scoped.editorialWorklist.scopedRepairQueue.counts.held,1);
       assert.deepEqual(scoped.editorialWorklist.activeReviewQueue,[]);
     }
   }
   process.env.CLOUDFLARE_ACCOUNT_ID='fixture-account';process.env.CLOUDFLARE_API_TOKEN='fixture-cf-token';
   for(const [name,provider,publicCount,success,diagnostic,candidate] of [
     ['routeAliasGood',2,3,true,undefined,undefined],['routeAliasHold',2,3,true,undefined,undefined],
     ['routeAliasMissingClaim',2,3,true,undefined,undefined],['routeAliasMissingCheckpoint',2,3,true,undefined,undefined],
     ['routeAliasMissingAcceptance',2,3,true,undefined,undefined],['routeAliasMissingHandoff',2,3,true,undefined,undefined],
     ['routeAliasMissingDeployment',2,3,true,undefined,undefined],['routeAliasLegacyDefaults',2,3,true,undefined,undefined],['routeAliasLegacyDefaultsHold',2,3,true,undefined,undefined],
     ['routeAliasMissingFields',0,0,false,'legacy_candidate_ineligible','proof_field_missing'],
     ['routeAliasMissingResult',0,0,false,'legacy_candidate_ineligible','proof_field_missing'],
     ['routeAliasMalformedClaim',0,0,false,'legacy_candidate_ineligible','proof_field_invalid_encoding'],
     ['routeAliasMalformedAcceptance',0,0,false,'legacy_candidate_ineligible','proof_field_invalid_encoding'],
     ['routeAliasPresentNullHandoff',0,0,false,'legacy_candidate_ineligible','handoff_shape'],
     ['routeAliasPresentNullDeployment',0,0,false,'legacy_candidate_ineligible','deployment_shape'],
     ['routeAliasOwner',0,0,false,'legacy_candidate_ineligible','ownership_or_completion_unproven'],
     ['routeAliasRefused',0,0,false,'legacy_candidate_ineligible','history_or_refusal'],
     ['routeAliasNonProposed',0,0,false,'legacy_candidate_ineligible','status_not_proposed'],
     ['routeAliasAcceptance',0,0,false,'legacy_candidate_ineligible','acceptance_unproven'],
     ['routeAliasMultiple',0,0,false,'legacy_candidate_multiple',undefined],
     ['routeAliasOtherTask',0,0,false,'other_task_unproven',undefined],['routeAliasForeignDb',0,0,false,'task_parent_unproven',undefined],
     ['routeAliasConfigMissing',0,0,false,'provider_config_unproven',undefined],
     ['routeAliasWrongRepo',1,0,false,'provider_list_unproven',undefined],['routeAliasAmbiguous',1,0,false,'provider_list_unproven',undefined],
     ['routeAliasWrongDetail',2,0,false,'provider_detail_unproven',undefined],['routeAliasWrongCommit',2,0,false,'provider_deployment_unproven',undefined],
     ['routeAliasProvider429',1,0,false,'provider_list_unproven',undefined],['routeAliasTimeout',1,0,false,'deadline',undefined],
     ['routeAliasPublic429',2,1,false,'legacy_public_read_unproven',undefined],['routeAliasBadRedirect',2,1,false,'legacy_public_read_unproven',undefined],
     ['routeAliasBadCanonical',2,2,false,'legacy_public_canonical_unproven',undefined],['routeAliasBadHeader',2,2,false,'legacy_public_read_unproven',undefined],
     ['routeAliasCurrent429',2,3,false,'current_public_read_unproven',undefined],['routeAliasCurrentCanonical',2,3,false,'current_public_canonical_unproven',undefined],
   ] as const){
     reset(name);
     if(name==='routeAliasConfigMissing')delete process.env.CLOUDFLARE_API_TOKEN;
     else process.env.CLOUDFLARE_API_TOKEN='fixture-cf-token';
     const scoped=await seoPlanningDigestGet({siteId,editorialWorklist:true});
     assert.deepEqual(requestedTimeouts,[60_000]);assertSameSignal();assert.equal(dbCalls,2);
     assert.deepEqual(observedTaskLimits,[200]);
     assert.equal(observed.filter(x=>x.kind==='provider').length,provider,name);
     assert.equal(observed.filter(x=>x.kind==='public').length,publicCount,name);
     if(success){
       assert.equal(scoped.editorialWorklist.status,'site_tasks_verified',name);
       assert.equal(scoped.editorialWorklist.scopedRepairQueue.counts.held,(name==='routeAliasHold'||name==='routeAliasLegacyDefaultsHold')?1:0,name);
       assert.equal(scoped.editorialWorklist.activeReviewQueue.length,(name==='routeAliasHold'||name==='routeAliasLegacyDefaultsHold')?0:1,name);
     }else{
       assert.equal(scoped.editorialWorklist.status,'unavailable',name);
       assert.equal(scoped.editorialWorklist.reason,'scope_or_alias',name);
       assert.deepEqual(scoped.editorialWorklist.activeReviewQueue,[],name);
     }
     assert.equal(scoped.editorialWorklist.scopeDiagnostic,diagnostic,name);
     assert.equal(scoped.editorialWorklist.candidateDiagnostic,candidate,name);
   }
   reset('routeAliasOrdinary');
   const aliasOrdinary=await seoPlanningDigestGet({siteId,editorialWorklist:false});
   assert.ok(aliasOrdinary.editorialTriage);assert.equal(aliasOrdinary.editorialWorklist,undefined);
   assert.deepEqual(requestedTimeouts,[]);assert.equal(dbCalls,1);
   assert.equal(observed.filter(x=>x.kind==='provider'||x.kind==='public').length,0);
   console.log('Live Pages alias scope: existing GET, same 2 DB reads and shared deadline, exact provider/canonical/parent, one held alias only and no writes passed');
   reset('routeQueryTimeout');
   const queryTimeout=await seoPlanningDigestGet({siteId,editorialWorklist:true});
   assert.deepEqual(requestedTimeouts,[60_000]);assertSameSignal();assert.equal(dbCalls,2);
   assert.ok(queryTimeout.editorialTriage);
   assert.deepEqual(queryTimeout.editorialWorklist,{status:'unavailable',activeReviewQueue:[],reason:'query_timeout',scopedRepairQueue:null});
   reset('routeDigestTimeout');
   const digestTimeout=await seoPlanningDigestGet({siteId,editorialWorklist:true});
   assert.deepEqual(requestedTimeouts,[60_000]);assertSameSignal();assert.equal(dbCalls,1);
   assert.deepEqual(digestTimeout,{siteId,status:'unavailable',editorialWorklist:{status:'unavailable',activeReviewQueue:[],reason:'digest_timeout',scopedRepairQueue:null}});
   reset('routeMissing');
   assert.deepEqual(await seoPlanningDigestGet({siteId,editorialWorklist:true}),{siteId,digest:null});
   assert.deepEqual(requestedTimeouts,[60_000]);assertSameSignal();assert.equal(dbCalls,1);
   for(const [name,reason] of [['routeRate','digest_rate_limited'],['routeDaily','digest_daily_quota']]){
     reset(name);if(name==='routeRate')process.env.KEYWORDS_FIRESTORE_RETRY_ATTEMPTS='0';
     const unavailable=await seoPlanningDigestGet({siteId,editorialWorklist:true});
     assert.deepEqual(unavailable,{siteId,status:'unavailable',editorialWorklist:{status:'unavailable',activeReviewQueue:[],reason,scopedRepairQueue:null}});
     assert.deepEqual(requestedTimeouts,[60_000]);assertSameSignal();assert.equal(dbCalls,1);
   }
   reset('routeOrdinary');
   const ordinary=await seoPlanningDigestGet({siteId,editorialWorklist:false});
   assert.ok(ordinary.editorialTriage);assert.equal(ordinary.editorialWorklist,undefined);
   assert.deepEqual(requestedTimeouts,[]);assert.equal(dbCalls,1);assert.deepEqual(observedTaskLimits,[]);assert.ok(observed.every(x=>!x.signal));
   console.log('Editorial scoped deadline: OAuth/body/fetch/backoff/expiry/query, daily quota race, normal GET/PATCH/commit and explicit unavailable adapter passed');
 }finally{
   globalThis.fetch=realFetch;AbortSignal.timeout=realTimeout;
   for(const k of keys){const v=saved[k];if(v===undefined)delete process.env[k];else process.env[k]=v;}
 }
}
