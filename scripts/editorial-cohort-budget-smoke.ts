import assert from 'node:assert/strict';
import {buildEditorialPortfolioReceipt,editorialCoverageDemand,createPublicScoreObservation,type EditorialPortfolioSiteObservation} from '../packages/commands/src/editorial-portfolio-receipt.js';
import {generateKeyPairSync} from 'node:crypto';
import {field,firestore,firestoreEditorialCohortReadOnce,EDITORIAL_DAILY_COHORT_LIMIT} from '../packages/db/src/firestore.js';
import {canonicalKey,rotateSites,editorialNativeCohortSites,refineEditorialNativeCohort} from '../packages/commands/src/editorial-public-triage.js';
import {canUseFreshFailResidualScope} from '../packages/commands/src/editorial-site-worklist.js';
import {createEditorialCohortReadBudget,editorialCohortQuery,readEditorialCohort,prioritizeDailyEditorialSites,readDailyEditorialCohorts,editorialCohortSites,editorialCohortOrder,editorialCohortSplitGroup,editorialNeutralTaskWitness,editorialMixedNeutralTaskWitness,retainUnprovedEditorialNeutralAliases} from '../packages/commands/src/editorial-site-worklist.js';
const at='2026-12-28T12:00:00Z', now=Date.parse(at),parent='projects/fixture-sites/databases/(default)/documents/seoTasks';
const scope=(id:string)=>({id,repository:'owner/'+id,productionUrl:'https://'+id+'.antonbase.com/'});
const first=['p-a','p-b','p-c','p-d','p-e'].map(scope),second=['s-a','s-b','s-c'].map(scope);
const row=(s:ReturnType<typeof scope>,i:number,patch:Record<string,unknown>={})=>({
  document:{name:parent+'/'+s.id+'-'+i,fields:Object.fromEntries(Object.entries({
    siteId:s.id,repo:s.repository,status:'cancelled',targetUrls:[s.productionUrl+'blog/'+i+'/'],history:[],
    gitOperationCheckpoint:null,deploymentVerification:{status:'pending'},...patch
  }).map(([k,v])=>[k,field(v)]))},readTime:at
});
const primaryRows=first.flatMap((s,i)=>Array.from({length:[31,0,25,20,51][i]},(_,j)=>row(s,j,
  i===3&&j===0?{repo:'wrong/repo'}:{})));
assert.equal(primaryRows.length,127);
const secondaryRows=[
 ...Array.from({length:20},(_,i)=>row(second[1],i,i===0?{history:[{event:'permission_denied'}]}:i===1?{status:'in_progress'}:{})),
 ...Array.from({length:53},(_,i)=>row(second[2],i))
];
const proof=(response:unknown)=>({response,expectedParent:parent});
const signal=()=>new AbortController().signal;
{
 let calls=0;
 const b=createEditorialCohortReadBudget(async q=>{calls++;assert.equal(q.structuredQuery.limit,calls===1?200:73);return proof(calls===1?primaryRows:secondaryRows);},()=>now,signal());
 const a=await b.read(first,'ASCENDING');
 assert.equal(a?.evidence.status,'sampled');assert.equal(a?.evidence.documentCount,127);
 assert.equal(a?.evidence.bySite.get('p-d')?.valid,false);assert.equal(b.state().remaining,73);
 assert.equal(await b.read([first[1]],'ASCENDING'),null); // Never query an already selected site again.
 assert.equal(calls,1);
 const s=await b.read(second,'ASCENDING');
 assert.equal(s?.limit,73);assert.equal(s?.evidence.status,'capped');assert.equal(s?.evidence.documentCount,73);
 assert.deepEqual(s?.evidence.completeSiteIds,['s-a','s-b']);
 const e=s?.evidence.bySite.get('s-b');
 assert.ok(e?.manual.has(canonicalKey(second[1].productionUrl+'blog/0/')));
 assert.ok(e?.blocked.has(canonicalKey(second[1].productionUrl+'blog/1/')));
 assert.equal(s?.evidence.bySite.has('s-c'),false);
 assert.equal(b.state().remaining,0);assert.equal(await b.read([scope('third')]),null);assert.equal(calls,2);
}
for(const n of [0,1,199,200]){
 let calls=0;
 const b=createEditorialCohortReadBudget(async q=>{
   calls++;assert.equal(q.structuredQuery.limit,calls===1?200:200-Math.max(1,n));
   return proof(calls===1?(n===0?[{readTime:at}]:Array.from({length:n},(_,i)=>row(first[0],i))):[{readTime:at}]);
 },()=>now,signal());
 await b.read([first[0]]);
 assert.equal(b.state().remaining,n===200?0:200-Math.max(1,n));
 if(n<200){await b.read([second[0]]);assert.equal(calls,2);assert.equal(await b.read([second[1]]),null);}
 else{assert.equal(await b.read([second[0]]),null);assert.equal(calls,1);}
}
{
 const good=[...primaryRows],foreign=good.map(r=>({...r,document:{...r.document,name:r.document.name.replace('fixture-sites','foreign')}}));
 const malformed=[
  {label:'done false',response:[...good.slice(0,-1),{...good.at(-1),done:false}]},
  {label:'early done',response:[{...good[0],done:true},...good.slice(1)]},
  {label:'offset skipped',response:[...good.slice(0,-1),{...good.at(-1),skippedResults:1}]},
  {label:'foreign parent',response:foreign},{label:'duplicate',response:[...good.slice(0,-1),good[0]]},
  {label:'noncanonical time',response:[...good.slice(0,-1),{...good.at(-1),readTime:'2027-01-01T00:00:00Z'}]},
  {label:'missing envelope',response:[]},{label:'over cap',response:Array.from({length:201},(_,i)=>row(first[0],i))}
 ];
 for(const bad of malformed){
  let calls=0;const b=createEditorialCohortReadBudget(async()=>{calls++;return proof(bad.response);},()=>now,signal());
  await b.read(first,'ASCENDING');assert.equal(b.state().remaining,0,bad.label);
  assert.equal(await b.read(second,'ASCENDING'),null,bad.label);assert.equal(calls,1);
 }
 // The first result's already-established legacy routing contract stays the
 // same when strict refund affinity fails. The second read is never admitted.
 const old=readEditorialCohort(foreign,first,now,now,editorialCohortQuery(first.map(s=>s.id),'ASCENDING'),parent);
 const b=createEditorialCohortReadBudget(async()=>proof(foreign),()=>now,signal());
 const primary=await b.read(first,'ASCENDING');assert.deepEqual(primary?.evidence,old);assert.equal(b.state().remaining,0);
}
for(const fault of ['timeout','429','503','invalid_json']){
 let calls=0;const b=createEditorialCohortReadBudget(async()=>{calls++;throw Error(fault);},()=>now,signal());
 const firstResult=await b.read(first);assert.equal(firstResult?.evidence.status,'unavailable');
 assert.equal(await b.read(second),null);assert.equal(calls,1);assert.equal(b.state().remaining,0);
}
{
 let calls=0;let release!:()=>void;
 const gate=new Promise<void>(r=>release=r);
 const b=createEditorialCohortReadBudget(async()=>{calls++;await gate;return proof(primaryRows);},()=>now,signal());
 const pending=b.read(first,'ASCENDING');assert.equal(b.state().pending,true);
 assert.equal(await b.read(second,'ASCENDING'),null);release();await pending;
 assert.equal(calls,1);assert.equal(b.state().remaining,73);
}
{
 // Actual private transport with synthetic service account and mock fetch;
 // no real OAuth, Firestore or provider call. Prove retries are not global.
 const originalFetch=globalThis.fetch;
 const keys=['SITES_FIREBASE_SERVICE_ACCOUNT_JSON','SITES_FIREBASE_PROJECT_ID','FIRESTORE_SINGLE_PROJECT','KEYWORDS_FIRESTORE_RETRY_ATTEMPTS'];
 const old=Object.fromEntries(keys.map(k=>[k,process.env[k]]));
 const {privateKey}=generateKeyPairSync('rsa',{modulusLength:2048});
 process.env.SITES_FIREBASE_SERVICE_ACCOUNT_JSON=JSON.stringify({client_email:'fixture@example.invalid',private_key:privateKey.export({type:'pkcs8',format:'pem'}),project_id:'fixture-sites'});
 process.env.SITES_FIREBASE_PROJECT_ID='fixture-sites';process.env.FIRESTORE_SINGLE_PROJECT='0';process.env.KEYWORDS_FIRESTORE_RETRY_ATTEMPTS='3';
 let db=0,oauth=0,mode='503';
 globalThis.fetch=(async (u,init)=>{
  if(String(u).startsWith('https://oauth2.googleapis.com/token')){oauth++;return Response.json({access_token:'fixture',expires_in:3600});}
  db++;assert.equal(String(u),'https://firestore.googleapis.com/v1/projects/fixture-sites/databases/(default)/documents:runQuery');
  assert.equal(init?.redirect,mode==='retry'?undefined:'error');
  if(mode==='307'||mode==='308')throw TypeError('redirect errored instead of following POST'); // mimic fetch redirect:error
  assert.equal(init?.method,'POST');const q=JSON.parse(String(init?.body));assert.ok(q.structuredQuery.limit<=200);
  if(mode==='success'||mode==='retry'&&db===2)return Response.json([{readTime:at}]);
  return Response.json({error:{message:'transient'}},{status:mode==='429'?429:503,headers:{'Retry-After':'0'}});
 }) as typeof fetch;
 try{
  const q=editorialCohortQuery(first.map(s=>s.id),'ASCENDING',73);
  for(const bad of [
   {...q,extra:true},{structuredQuery:{...q.structuredQuery,offset:1}},
   {structuredQuery:{...q.structuredQuery,limit:201}},{structuredQuery:{...q.structuredQuery,limit:0}},
   {structuredQuery:{...q.structuredQuery,orderBy:[{field:{fieldPath:'status'},direction:'ASCENDING'}]}},
   {structuredQuery:{...q.structuredQuery,where:{fieldFilter:{...q.structuredQuery.where.fieldFilter,op:'EQUAL'}}}},
   {structuredQuery:{...q.structuredQuery,select:{fields:[]}}}
  ])await assert.rejects(firestoreEditorialCohortReadOnce(bad,signal()),/not_editorial_cohort_read/);
  assert.equal(db,0);assert.equal(oauth,0);
  await assert.rejects(firestoreEditorialCohortReadOnce(q,signal()));assert.equal(db,1);
  mode='429';db=0;await assert.rejects(firestoreEditorialCohortReadOnce(q,signal()));assert.equal(db,1);
  for(const status of ['307','308']){mode=status;db=0;await assert.rejects(firestoreEditorialCohortReadOnce(q,signal()),/redirect errored/);assert.equal(db,1);}
  mode='success';db=0;const r=await firestoreEditorialCohortReadOnce(q,signal());assert.equal(db,1);assert.equal(r.expectedParent,parent);
  mode='retry';db=0;await firestore(':runQuery',{method:'POST',body:JSON.stringify(q)});assert.equal(db,2);
 }finally{globalThis.fetch=originalFetch;for(const k of keys){if(old[k]===undefined)delete process.env[k];else process.env[k]=old[k];}}
}
assert.equal(EDITORIAL_DAILY_COHORT_LIMIT,200);
console.log('bounded daily cohort budget: 127+73, zero-minimum, exact-cap, duplicate/partial/foreign, prior routing preserved, no-retry private transport, ordinary retries unaffected PASS');


// Exercise the SAME daily orchestration called by the real batch with the
// prior actual logged IDs (synthetic domains/docs; no database or native).
{
 const ids=['kaerimichi','kokeniwa-english','kokeniwa-japanese','learning-os','manner','miai-no-atode','moteru-lab','neet','otonano-reset','wiki-book-discovery','wiki-bungu','wiki-job-world','wiki-kampo-wiki','wiki-omiyage','wiki-shikaku-wiki','wiki-whisky-media-en','wiki-whisky-media-jp','yohaku','bloom-life','chonmage-en','chonmage-ja','chonmage-zh-cn','chonmage-zh-hk','chonmage-zh-tw','edutoy','free-consult','hobbipedia','kachigumi'];
 const roster=ids.map(id=>({...scope(id),productionUrl:id==='learning-os'?'https://learning-os.youfree731.workers.dev/':id.startsWith('chonmage-')?'https://'+id+'.chon-mage.com/':id.startsWith('kokeniwa-')?'https://'+id+'.outside.example/':scope(id).productionUrl}));
 const rotation=editorialNativeCohortSites(roster),day=20814;
 const primary=refineEditorialNativeCohort(rotation,editorialCohortSites(rotation,day)).sites;
 const secondary=refineEditorialNativeCohort(rotation,editorialCohortSites(rotation,day+2)).sites;
 assert.deepEqual(primary.map(s=>s.id),['hobbipedia','neet','wiki-job-world','wiki-whisky-media-en']);
 assert.deepEqual(secondary.map(s=>s.id),['bloom-life','kachigumi','manner','otonano-reset','wiki-kampo-wiki','wiki-whisky-media-jp']);
 const primaryOrder=editorialCohortOrder(rotation.length,day),secondaryOrder=editorialCohortOrder(rotation.length,day+2);
 const ordered=(sites:typeof primary,order:string)=>[...sites].sort((a,b)=>order==='DESCENDING'?b.id.localeCompare(a.id):a.id.localeCompare(b.id));
 const pSorted=ordered(primary,primaryOrder),sSorted=ordered(secondary,secondaryOrder);
 const pRows=[...Array.from({length:31},(_,i)=>row(pSorted[0],i)),...Array.from({length:25},(_,i)=>row(pSorted[1],i)),...Array.from({length:20},(_,i)=>row(pSorted[2],i)),...Array.from({length:51},(_,i)=>row(pSorted[3],i))];
 const sRows=[...Array.from({length:10},(_,i)=>row(sSorted[0],i)),...Array.from({length:63},(_,i)=>row(sSorted[1],i))];
 const primaryQuery=editorialCohortQuery(primary.map(s=>s.id),primaryOrder,200);
 const oldPrimary=readEditorialCohort(pRows,primary,now,now,primaryQuery,parent);
 const firstIds=primary.map(s=>s.id),secondIds=secondary.map(s=>s.id);
 const qIds=(q:ReturnType<typeof editorialCohortQuery>)=>q.structuredQuery.where.fieldFilter.value.arrayValue.values.map(v=>v.stringValue);
 for(const mode of ['ok','global-partial','foreign-primary','capped-primary','secondary-fails'] as const){
   const queries:ReturnType<typeof editorialCohortQuery>[]=[];
   const meter=createEditorialCohortReadBudget(async q=>{
     queries.push(q);
     if(queries.length===1){
       assert.deepEqual(q,primaryQuery);
       if(mode==='foreign-primary')return proof(pRows.map(r=>({...r,document:{...r.document,name:r.document.name.replace('fixture-sites','foreign')}})));
       if(mode==='capped-primary')return proof(Array.from({length:200},(_,i)=>row(pSorted[0],i)));
       return proof(pRows);
     }
     assert.equal(queries.length,2);assert.equal(q.structuredQuery.limit,73);assert.deepEqual(qIds(q),secondIds);assert.ok(qIds(q).every(id=>!firstIds.includes(id)));
     if(mode==='secondary-fails')throw Error('secondary unavailable');
     return proof(sRows);
   },()=>now,signal());
   const got=await readDailyEditorialCohorts(meter,rotation,primary,day,mode!=='global-partial');
   assert.deepEqual(got.primary.sites,primary);assert.equal(got.primary.order,primaryOrder);
   if(mode==='ok'||mode==='secondary-fails'||mode==='global-partial')assert.deepEqual(got.primary.read?.evidence,oldPrimary);
   if(mode==='ok'){
     assert.equal(got.primary.read?.limit,200);assert.equal(got.secondary.read?.limit,73);
     assert.equal(got.primary.read?.evidence.documentCount,127);assert.equal(got.secondary.read?.evidence.documentCount,73);
     assert.equal(got.secondary.read?.evidence.status,'capped');assert.ok(got.secondary.read?.evidence.completeSiteIds.includes(sSorted[0].id));assert.ok(!got.secondary.read?.evidence.completeSiteIds.includes(sSorted[1].id));
     assert.equal(got.budget.remaining,0);assert.equal(queries.length,2);
   }else if(mode==='secondary-fails'){
     assert.equal(got.secondary.read?.evidence.status,'unavailable');assert.equal(got.secondary.read?.evidence.completeSiteIds.length,0);assert.equal(queries.length,2);assert.equal(got.budget.remaining,0);
   }else{assert.equal(queries.length,1);assert.equal(got.secondary.read,null);assert.deepEqual(got.secondary.sites,[]);}
 }
 // A #475 bonus occupying the next natural singleton must not be queried
 // twice in the same run. Unknown registry origins are not discretionary bonus.
 const overlap=[scope('a-native'),{...scope('b-unsupported'),productionUrl:'https://outside.example/'},scope('c-native')];
 const bonus=refineEditorialNativeCohort(overlap,editorialCohortSites(overlap,3)).sites;
 assert.deepEqual(bonus.map(s=>s.id),['c-native']);
 let overlapCalls=0;const bm=createEditorialCohortReadBudget(async()=>{overlapCalls++;return proof([{readTime:at}]);},()=>now,signal());
 const ov=await readDailyEditorialCohorts(bm,overlap,bonus,3,true);
 assert.equal(overlapCalls,1);assert.equal(ov.secondary.read,null);
 const unknown=[scope('a-native'),{...scope('b-unknown'),productionUrl:'not-a-url'}];
 let unknownCalls=0;const um=createEditorialCohortReadBudget(async()=>{unknownCalls++;return proof([{readTime:at}]);},()=>now,signal());
 const un=await readDailyEditorialCohorts(um,unknown,[unknown[0]],1,true);
 assert.equal(unknownCalls,1);assert.equal(un.secondary.read,null);
 console.log('daily cohort orchestration: actual old 22 positions, 127+73, disjoint same-parity, primary evidence preserved on fail, global partial/foreign/cap/overlap/unknown stop PASS');
}

// Existing run 52174147301/job161336008906 (UTC 2026-12-27) ordered
// per-site actual results, reduced to [site, requestAttempts, scores].
// This was V1, 48/64 requests, no stop. It measures the opportunity, not
// a claimed improvement in the historical run or any real V3 cost.
{
 const observed:[string,number,number][]=[
  ['kaerimichi',4,4],['kokeniwa-english',0,0],['kokeniwa-japanese',0,0],['learning-os',0,0],['manner',0,0],
  ['miai-no-atode',1,3],['moteru-lab',0,0],['neet',1,4],['otonano-reset',11,26],['wiki-book-discovery',15,59],
  ['wiki-bungu',1,1],['wiki-job-world',0,0],['wiki-kampo-wiki',1,3],['wiki-omiyage',8,32],['wiki-shikaku-wiki',1,3],
  ['wiki-whisky-media-en',3,6],['wiki-whisky-media-jp',0,0],['yohaku',1,1],['bloom-life',1,1],['chonmage-en',0,0],
  ['chonmage-ja',0,0],['chonmage-zh-cn',0,0],['chonmage-zh-hk',0,0],['chonmage-zh-tw',0,0],
  ['edutoy',0,0],['free-consult',0,0],['hobbipedia',0,0],['kachigumi',0,0]
 ];
 const rotated=observed.map(([id,requests,scores])=>({id,requests,scores}));
 const actualComplete=new Set(['kokeniwa-japanese','neet','hobbipedia']);
 const priority=prioritizeDailyEditorialSites(rotated,actualComplete,new Set(),true);
 assert.deepEqual(priority.slice(0,4).map(s=>s.id),['kaerimichi','kokeniwa-japanese','neet','hobbipedia']);
 const hintPriority=new Set(['hobbipedia','wiki-book-discovery']);
 const hintedOrder=prioritizeDailyEditorialSites(rotated,actualComplete,new Set(),true,hintPriority);
 assert.deepEqual(hintedOrder.slice(0,4).map(s=>s.id),['kaerimichi','hobbipedia','kokeniwa-japanese','neet']);
 assert.deepEqual(prioritizeDailyEditorialSites(rotated,actualComplete,new Set(['hobbipedia']),true,hintPriority).slice(0,3).map(s=>s.id),['kaerimichi','kokeniwa-japanese','neet']);
 assert.deepEqual(prioritizeDailyEditorialSites(rotated,actualComplete,new Set(),false,hintPriority),rotated);
 for(let day=0;day<rotated.length;day++){
   const original=rotateSites(rotated,day),ordered=prioritizeDailyEditorialSites(original,actualComplete,new Set(),true,hintPriority);
   assert.equal(ordered[0],original[0]);assert.deepEqual([...ordered].sort((a,b)=>a.id.localeCompare(b.id)),[...original].sort((a,b)=>a.id.localeCompare(b.id)));
 }
 assert.deepEqual(priority.filter(s=>!actualComplete.has(s.id)),rotated.filter(s=>!actualComplete.has(s.id)));
 assert.equal(priority.length,rotated.length);assert.equal(new Set(priority.map(s=>s.id)).size,rotated.length);
 const sum=(list:typeof rotated,k:'requests'|'scores')=>list.reduce((n,s)=>n+s[k],0);
 assert.deepEqual([sum(rotated,'requests'),sum(priority,'requests'),sum(rotated,'scores'),sum(priority,'scores')],[48,48,143,143]);
 const before=(list:typeof rotated,id:string)=>sum(list.slice(0,list.findIndex(s=>s.id===id)),'requests');
 assert.equal(before(rotated,'neet'),5);assert.equal(before(priority,'neet'),4);
 // Explicit synthetic future V3 demand at the last complete site: the
 // original 48 actual preceding request attempts would leave 16 of 64;
 // the new ordering has 5 preceding attempts and leaves 59. This is a
 // request-cap opportunity only, not a measured native score or quota.
 const synthetic=rotated.map(s=>s.id==='hobbipedia'?{...s,requests:64}:s);
 const syntheticPriority=prioritizeDailyEditorialSites(synthetic,actualComplete,new Set(),true);
 assert.equal(64-before(synthetic,'hobbipedia'),16);
 assert.equal(64-before(syntheticPriority,'hobbipedia'),59);
 // If the old first site alone consumes the entire cap, prioritization
 // cannot help that day and must not displace its original chance.
 const heavy=synthetic.map((s,i)=>i===0?{...s,requests:64}:s);
 const heavyPriority=prioritizeDailyEditorialSites(heavy,actualComplete,new Set(),true);
 assert.equal(heavyPriority[0],heavy[0]);assert.ok(before(heavyPriority,'hobbipedia')>=64);
 // All 28 ordinary first chances survive one existing roster cycle, even
 // if a complete site uses the entire budget every day after that anchor.
 const firsts=new Set<string>();
 for(let day=0;day<rotated.length;day++){
  const original=rotateSites(rotated,day);
  const selected=prioritizeDailyEditorialSites(original,actualComplete,new Set(),true);
  assert.equal(selected[0],original[0]);firsts.add(selected[0].id);
  assert.deepEqual([...selected].sort((a,b)=>a.id.localeCompare(b.id)),[...original].sort((a,b)=>a.id.localeCompare(b.id)));
 }
 assert.equal(firsts.size,28);
 assert.deepEqual(prioritizeDailyEditorialSites(rotated,actualComplete,new Set(),false),rotated);
 const alias=new Set(['neet']);
 const unresolved=prioritizeDailyEditorialSites(rotated,actualComplete,alias,true);
 assert.deepEqual(unresolved.slice(0,3).map(s=>s.id),['kaerimichi','kokeniwa-japanese','hobbipedia']);
 assert.deepEqual(unresolved.filter(s=>!actualComplete.has(s.id)||alias.has(s.id)),rotated.filter(s=>!actualComplete.has(s.id)||alias.has(s.id)));
 assert.deepEqual(prioritizeDailyEditorialSites(rotated,new Set(['never-selected']),new Set(),true),rotated);
 assert.deepEqual(prioritizeDailyEditorialSites(rotated.slice(0,1),actualComplete,new Set(),true),rotated.slice(0,1));
 assert.deepEqual(prioritizeDailyEditorialSites([],actualComplete,new Set(),true),[]);
 console.log('daily complete-scope priority: measured 143/48 historical replay unchanged, synthetic late V3 16→59 request opportunity, original 28 first chances and incomplete/alias protection PASS');
}

// 2026-12-31 17:20 JST real reservation: 100 capped + 97 sampled,
// 3 docs left; observed complete sites yohaku, miai, kachigumi and English.
// Synthetic per-site raw documents and a NEW existing hint demand are
// deliberately distinguished from recorded production counts (no hint at
// that real run). The original two query orders and caps are unchanged.
{
 const logged=['english-antonbase-public','english-learner','free-consult','hobbipedia','inkya-deck','judicial-scrivener-public','kachigumi','kaerimichi','kokeniwa-english','kokeniwa-japanese','learning-os','manner','miai-no-atode','moteru-lab','neet','niche-village','otonano-reset','seichi-atlas','the-annotated-world','wiki-book-discovery','wiki-bungu','wiki-job-world','wiki-kampo-wiki','wiki-omiyage','wiki-shikaku-wiki','wiki-whisky-media-en','wiki-whisky-media-jp','yohaku','bloom-life','chonmage-en','chonmage-ja','chonmage-zh-cn','chonmage-zh-hk','chonmage-zh-tw','curio','edutoy'];
 const roster=logged.map(id=>({...scope(id),productionUrl:id==='learning-os'?'https://learning-os.youfree731.workers.dev/':id.startsWith('chonmage-')?'https://'+id+'.chon-mage.com/':scope(id).productionUrl}));
 const rotation=editorialNativeCohortSites(roster),day=20818;
 const primary=refineEditorialNativeCohort(rotation,editorialCohortSites(rotation,day)).sites;
 const split=editorialCohortSplitGroup(rotation,primary,day,true)!;
 assert.deepEqual(split.map(xs=>xs.map(s=>s.id)),[['yohaku','wiki-kampo-wiki','seichi-atlas'],['miai-no-atode','kachigumi','english-learner']]);
 const [yohaku,kampo]=split[0]!,[miai,kachigumi,english]=split[1]!;
 const inkya=rotation.find(s=>s.id==='inkya-deck')!;
 const initial=[...Array.from({length:25},(_,i)=>row(yohaku,i)),...Array.from({length:75},(_,i)=>row(kampo,i))];
 const second=[...Array.from({length:80},(_,i)=>row(miai,i)),...Array.from({length:12},(_,i)=>row(kachigumi,i)),...Array.from({length:5},(_,i)=>row(english,i))];
 const marker=(q:ReturnType<typeof editorialCohortQuery>)=>q.structuredQuery.where.fieldFilter.value.arrayValue.values.map(v=>v.stringValue);
 for(const mode of ['empty','one','two','capped','429','malformed','foreign-parent','no-demand','second-error'] as const){
  const queries:ReturnType<typeof editorialCohortQuery>[]=[];
  const meter=createEditorialCohortReadBudget(async q=>{
   queries.push(q);
   if(queries.length===1){assert.equal(q.structuredQuery.limit,100);assert.deepEqual(marker(q),split[0]!.map(s=>s.id));return proof(initial);}
   if(queries.length===2){assert.equal(q.structuredQuery.limit,100);assert.deepEqual(marker(q),split[1]!.map(s=>s.id));if(mode==='second-error')throw Error('429');return proof(second);}
   assert.equal(queries.length,3);assert.equal(q.structuredQuery.limit,3);assert.deepEqual(marker(q),[inkya.id]);assert.equal(q.structuredQuery.orderBy,undefined);
   if(mode==='429')throw Error('429');
   if(mode==='malformed')return proof([]);
   if(mode==='foreign-parent')return {...proof([row(inkya,0)]),expectedParent:'projects/wrong/databases/(default)/documents/seoTasks'};
   const n=mode==='empty'?0:mode==='one'?1:mode==='two'?2:3;
   return proof(n===0?[{readTime:at,done:true}]:Array.from({length:n},(_,i)=>row(inkya,i)));
  },()=>now,signal());
  const plan=await readDailyEditorialCohorts(meter,rotation,primary,day,true,new Set(),mode==='no-demand'?new Set():new Set([inkya.id]));
  assert.equal(plan.splitGroup,true);assert.equal(plan.primary.read?.evidence.documentCount,100);
  assert.deepEqual(plan.primary.read?.evidence.completeSiteIds,['yohaku']);
  if(mode==='second-error'){assert.equal(queries.length,2);assert.equal(plan.tertiary.read,null);assert.equal(plan.budget.remaining,0);}
  else{
   assert.equal(plan.secondary.read?.evidence.documentCount,97);
   assert.deepEqual(new Set(plan.secondary.read?.evidence.completeSiteIds),new Set(['miai-no-atode','kachigumi','english-learner']));
   if(mode==='no-demand'){assert.equal(queries.length,2);assert.equal(plan.tertiary.read,null);assert.equal(plan.budget.remaining,3);}
   else{
    assert.equal(queries.length,3);
    const complete=['empty','one','two'].includes(mode);
    assert.deepEqual(plan.tertiary.read?.evidence.completeSiteIds,complete?[inkya.id]:[]);
    assert.equal(plan.budget.remaining,mode==='empty'||mode==='one'?2:mode==='two'?1:0);
   }
  }
  if(plan.budget.calls===3||plan.budget.remaining===0)assert.equal(await meter.read([scope('no-fourth')],undefined,undefined,true),null);
  else assert.equal(await meter.read([scope('no-extra-ordinary-query')]),null);
 }
 // A late third candidate may be selected only once, and may not be
 // replaced with an arbitrary or overlapping scope.
 const meter=createEditorialCohortReadBudget(async q=>proof([{readTime:at,done:true}]),()=>now,signal());
 assert.equal(await meter.read([inkya],undefined,undefined,true),null);
 await meter.read([yohaku!]);await meter.read([miai!]);
 assert.equal(await meter.read([inkya,kachigumi!],undefined,undefined,true),null);
 assert.equal(await meter.read([yohaku!],undefined,undefined,true),null);
 assert.equal(await meter.read([inkya]),null);
 assert.equal((await meter.read([inkya],undefined,undefined,true))?.evidence.status,'sampled');
 assert.equal(await meter.read([english!],undefined,undefined,true),null);
 console.log('residual cohort: measured 100+97, 3-doc budget, one disjoint singleton, exact scope or fail closed, no fourth query PASS');
}

// Only unique current accepted-score callbacks can trigger the residual path.
// A stale/history-only row is never passed to observe; duplicate canonicals fail closed.
{
 const observe=createPublicScoreObservation(url=>new URL(url).pathname,'https://scope.test');
 const row=(url:string,valueRisk:number)=>({url,fullSha:'a'.repeat(64),excerptSha:'b'.repeat(64),valueRisk,claimRisk:0.01});
 observe.observe(row('https://scope.test/fresh-fail',0.151));
 assert.deepEqual(observe.freshFailKeys(),['/fresh-fail']);
 const passOnly=createPublicScoreObservation(url=>new URL(url).pathname,'https://scope.test');
 passOnly.observe(row('https://scope.test/pass',0.15));
 assert.deepEqual(passOnly.freshFailKeys(),[]);
 const ambiguous=createPublicScoreObservation(url=>new URL(url).pathname,'https://scope.test');
 ambiguous.observe(row('https://scope.test/duplicate',0.2));
 ambiguous.observe(row('https://scope.test/duplicate?source=second',0.3));
 assert.deepEqual(ambiguous.freshFailKeys(),[]);
 const foreign=createPublicScoreObservation(url=>new URL(url).pathname,'https://scope.test');
 foreign.observe(row('https://foreign.test/not-owned',0.9));
 assert.deepEqual(foreign.freshFailKeys(),[]);
 console.log('residual trigger: fresh fail only; pass, duplicate canonical and foreign origin excluded PASS');
}

{
 const base={calls:2,remaining:3,freshFail:true,taskLookupComplete:true,globalHoldLookupComplete:true,aliasesComplete:true,scopeIncomplete:true};
 const admitted=(firstStatus:'sampled'|'unavailable',secondStatus:'sampled'|'unavailable',overrides:Partial<typeof base>={})=>
   canUseFreshFailResidualScope({firstStatus,secondStatus,...base,...overrides});
 assert.equal(admitted('sampled','sampled'),true);
 assert.equal(admitted('sampled','unavailable'),false); // call count is not proof of two successes
 assert.equal(admitted('unavailable','sampled'),false);
 assert.equal(admitted('sampled','sampled',{calls:3}),false); // #532 already spent the slot
 assert.equal(admitted('sampled','sampled',{remaining:1}),false);
 assert.equal(admitted('sampled','sampled',{freshFail:false}),false);
 assert.equal(admitted('sampled','sampled',{aliasesComplete:false}),false);
 assert.equal(admitted('sampled','sampled',{scopeIncomplete:false}),false);
 console.log('residual admission: two sampled reads + fresh fail + exact headroom only PASS');
}

// Actual 2026-12-29 cohort identity and capped 200/0 result; the
// per-site doc distributions below are synthetic (no raw boundary logged).
// Historical Manner singleton 52007551892 had 11 docs; English's later
// on-demand empty result is not a retrospective task count.
{
 const logged=['english-antonbase-public','english-learner','free-consult','hobbipedia','inkya-deck','judicial-scrivener-public','kachigumi','kaerimichi','kokeniwa-english','kokeniwa-japanese','learning-os','manner','miai-no-atode','moteru-lab','neet','niche-village','otonano-reset','seichi-atlas','the-annotated-world','wiki-book-discovery','wiki-bungu','wiki-job-world','wiki-kampo-wiki','wiki-omiyage','wiki-shikaku-wiki','wiki-whisky-media-en','wiki-whisky-media-jp','yohaku','bloom-life','chonmage-en','chonmage-ja','chonmage-zh-cn','chonmage-zh-hk','chonmage-zh-tw','curio','edutoy'];
 const roster=logged.map(id=>({...scope(id),productionUrl:id==='learning-os'?'https://learning-os.youfree731.workers.dev/':id.startsWith('chonmage-')?'https://'+id+'.chon-mage.com/':scope(id).productionUrl}));
 const rotation=editorialNativeCohortSites(roster),day=20816;
 assert.equal(rotation.length,30);
 const chosen=refineEditorialNativeCohort(rotation,editorialCohortSites(rotation,day)).sites;
 assert.deepEqual(chosen.map(s=>s.id),['english-antonbase-public','judicial-scrivener-public','manner','otonano-reset','wiki-job-world','wiki-whisky-media-jp']);
 const split=editorialCohortSplitGroup(rotation,chosen,day,true)!;
 assert.deepEqual(split.map(xs=>xs.map(s=>s.id)),[['wiki-whisky-media-jp','wiki-job-world','otonano-reset'],['manner','judicial-scrivener-public','english-antonbase-public']]);
 assert.equal(editorialCohortSplitGroup(rotation,chosen,day,false),null);
 const marker=(q:ReturnType<typeof editorialCohortQuery>)=>q.structuredQuery.where.fieldFilter.value.arrayValue.values.map(v=>v.stringValue);
 // Observed public scores, synthetic Task responses explicitly separated.
 const fixtures=roster.map(s=>({...s,status:'active',repository:['english-antonbase-public','judicial-scrivener-public'].includes(s.id)?'owner/learning-os':s.repository}));
 const observed=(siteId:string,returned:number,above:number,recheck:number):EditorialPortfolioSiteObservation=>({
   siteId,status:'partial',coverage:'partial',capturedAt:at,counts:{actionable:0,clefPassCurrent:0,held:0,recheck},
   thisRunPublicScores:{returned,aboveThreshold:above,atOrBelowThreshold:returned-above,unverified:0},
   recheckEvidence:{historicalNativeAboveThreshold:above,historicalNativeAtOrBelowThreshold:returned-above,unscoredInObservedInventory:recheck-returned,unknownOrIncompatible:0},
   evidenceCoverage:{inventoryComplete:true,heldLookupComplete:false,releaseLookupComplete:false}
 });
 const obs=[observed('niche-village',6,4,34),observed('seichi-atlas',15,10,210),observed('english-antonbase-public',12,6,14)];
 const mk=(r=fixtures,o=obs)=>buildEditorialPortfolioReceipt({runId:'fixture',startedAt:at,completedAt:at,roster:r,observations:o});
 const receipt=mk(),demand=editorialCoverageDemand(receipt,fixtures,now);
 assert.deepEqual([...demand].sort(),['niche-village','seichi-atlas']);
 for(const bad of [null,{...receipt,rosterFingerprint:'0'.repeat(64)},{...receipt,activeSiteIds:[...receipt.activeSiteIds].reverse()},{...receipt,sites:[...receipt.sites,receipt.sites[0]]}])
   assert.equal(editorialCoverageDemand(bad,fixtures,now).size,0);
 assert.equal(editorialCoverageDemand(receipt,fixtures,now+2*86400000+1).size,0);
 assert.equal(editorialCoverageDemand(receipt,fixtures,now-1).size,0);
 assert.equal(editorialCoverageDemand(receipt,fixtures.map(x=>x.id==='manner'?{...x,repository:'owner/changed'}:x),now).size,0);
 const aliasRoster=fixtures.map(x=>x.id==='manner'?{...x,productionUrl:scope('niche-village').productionUrl}:x);
 assert.ok(!editorialCoverageDemand(mk(aliasRoster),aliasRoster,now).has('niche-village'));
 const {thisRunPublicScores:_n,recheckEvidence:_e,evidenceCoverage:_g,...noEvidence}=obs[0]!;
 assert.equal(editorialCoverageDemand(mk(fixtures,[noEvidence]),fixtures,now).size,0);
 assert.equal(editorialCoverageDemand(mk(fixtures,[{...obs[0]!,counts:{...obs[0]!.counts!,held:1}}]),fixtures,now).size,0);
 assert.equal(editorialCoverageDemand(mk(fixtures,[{...obs[0]!,evidenceCoverage:{...obs[0]!.evidenceCoverage!,inventoryComplete:false}}]),fixtures,now).size,0);
 for(const n of [0,15,16,-1]){
   const calls:ReturnType<typeof editorialCohortQuery>[]=[];
   const meter=createEditorialCohortReadBudget(async q=>{
     calls.push(q);if(calls.length===1){
       assert.equal(q.structuredQuery.limit,16);assert.deepEqual(marker(q).sort(),[...demand].sort());
       if(n<0)return proof([]);if(n===0)return proof([{readTime:at,done:true}]);
       // Sort direction is DESC; use the leading boundary site for a capped zero-complete case.
       const site=rotation.find(s=>s.id==='seichi-atlas')!;
       return proof(Array.from({length:n},(_,i)=>row(site,i)));
     }
     assert.equal(q.structuredQuery.limit,200-Math.max(1,n));
     assert.deepEqual(marker(q),chosen.map(s=>s.id));return proof([{readTime:at,done:true}]);
   },()=>now,signal());
   const plan=await readDailyEditorialCohorts(meter,rotation,chosen,day,true,demand);
   assert.equal(plan.prioritySplit,true);assert.equal(plan.splitGroup,false);
   assert.equal(calls.length,n<0?1:2);
   assert.deepEqual(new Set(plan.primary.read?.evidence.completeSiteIds),new Set(n>=0&&n<16?demand:[]));
   if(n<0)assert.equal(plan.secondary.read,null);
   else assert.deepEqual(plan.secondary.read?.evidence.completeSiteIds,chosen.map(s=>s.id));
   assert.equal(await meter.read([scope('third')]),null);
 }
 // Preserve full single-site reservations even with eligible demand; only optional refund changes.
 const sing=refineEditorialNativeCohort(rotation,editorialCohortSites(rotation,day+1)).sites;
 let attempts=0;
 const bonus=createEditorialCohortReadBudget(async q=>{
   attempts++;if(attempts===1){assert.equal(q.structuredQuery.limit,200);assert.deepEqual(marker(q),sing.map(s=>s.id));}
   else {assert.equal(q.structuredQuery.limit,199);assert.ok(marker(q).every(id=>demand.has(id)&&!sing.some(s=>s.id===id)));}
   return proof([{readTime:at,done:true}]);
 },()=>now,signal());
 const next=await readDailyEditorialCohorts(bonus,rotation,sing,day+1,true,demand);
 assert.equal(next.prioritySplit,false);assert.ok(next.priorityProbeCount>0);assert.equal(attempts,2);

 // Hint demand outranks ordinary ranking only in the existing disjoint
 // bonus probe and within its same 16/remaining and one-attempt bounds.
 const archived=new Set(['wiki-omiyage','kaerimichi']);
 for(const n of [0,16,-1]){
   const calls:ReturnType<typeof editorialCohortQuery>[]=[];
   const meter=createEditorialCohortReadBudget(async q=>{
     calls.push(q);
     if(calls.length===1){
       assert.equal(q.structuredQuery.limit,16);assert.deepEqual(new Set(marker(q)),archived);
       if(n<0)return proof([]);if(n===0)return proof([{readTime:at,done:true}]);
       const leading=rotation.find(s=>s.id==='wiki-omiyage')!;
       return proof(Array.from({length:16},(_,i)=>row(leading,i)));
     }
     if(calls.length===3){assert.equal(q.structuredQuery.limit,199-Math.max(1,n));assert.equal(marker(q).length,1);assert.ok(demand.has(marker(q)[0]!));return proof([{readTime:at,done:true}]);}
     assert.equal(q.structuredQuery.limit,200-Math.max(1,n));assert.deepEqual(marker(q),chosen.map(s=>s.id));
     return proof([{readTime:at,done:true}]);
   },()=>now,signal());
   const plan=await readDailyEditorialCohorts(meter,rotation,chosen,day,true,demand,archived);
   assert.equal(plan.prioritySplit,true);assert.equal(calls.length,n<0?1:3);
   if(n>=0)assert.equal(Math.max(1,n)+calls[1]!.structuredQuery.limit,200);
   assert.ok(plan.budget.calls<=3);assert.equal(await meter.read([scope('unexpected-third')]),null);
   if(n>=0){assert.deepEqual(plan.secondary.sites,chosen);assert.equal(plan.tertiary.sites.length,1);}
 }
 // Hint-only demand cannot invent the existing bonus-first split.
 for(const failure of [false,true]){
   const calls:ReturnType<typeof editorialCohortQuery>[]=[];
   const meter=createEditorialCohortReadBudget(async q=>{
     calls.push(q);
     if(calls.length===1){
       assert.equal(q.structuredQuery.limit,100);assert.deepEqual(marker(q),split[0]!.map(s=>s.id));
       if(failure)return proof([]);
     }else if(calls.length===2){assert.equal(q.structuredQuery.limit,199);assert.deepEqual(marker(q),split[1]!.map(s=>s.id));}
     else {assert.equal(q.structuredQuery.limit,198);assert.equal(marker(q).length,1);assert.ok(archived.has(marker(q)[0]!));}
     return proof([{readTime:at,done:true}]);
   },()=>now,signal());
   const plan=await readDailyEditorialCohorts(meter,rotation,chosen,day,true,new Set(),archived);
   assert.equal(plan.prioritySplit,false);assert.equal(plan.splitGroup,true);
   assert.deepEqual(plan.primary.sites,split[0]);assert.equal(calls.length,failure?1:3);
   assert.equal(plan.priorityProbeCount,0);assert.equal(await meter.read([scope('unexpected-third')]),null);
   assert.equal(plan.tertiary.sites.length,failure?0:1);
 }
 // Hint-only demand may rank the normal disjoint second slot, but a
 // malformed bonus never displaces a previously proved ordinary primary.
 const hintOnlyCalls:ReturnType<typeof editorialCohortQuery>[]=[];
 const hintOnlyMeter=createEditorialCohortReadBudget(async q=>{
   hintOnlyCalls.push(q);
   if(hintOnlyCalls.length===1){assert.equal(q.structuredQuery.limit,200);assert.deepEqual(marker(q),sing.map(s=>s.id));return proof([{readTime:at,done:true}]);}
   assert.equal(q.structuredQuery.limit,199);assert.ok(marker(q).every(id=>archived.has(id)&&!sing.some(s=>s.id===id)));return proof([]);
 },()=>now,signal());
 const hintOnlyPlan=await readDailyEditorialCohorts(hintOnlyMeter,rotation,sing,day+1,true,new Set(),archived);
 assert.equal(hintOnlyCalls.length,2);assert.deepEqual(hintOnlyPlan.primary.read?.evidence.completeSiteIds,sing.map(s=>s.id));
 assert.equal(hintOnlyPlan.secondary.read?.evidence.status,'unavailable');
 assert.equal(await hintOnlyMeter.read([scope('unexpected-third')]),null);
 let incompleteCalls=0;
 const incomplete=createEditorialCohortReadBudget(async q=>{incompleteCalls++;assert.deepEqual(marker(q),chosen.map(s=>s.id));assert.equal(q.structuredQuery.limit,200);return proof([{readTime:at,done:true}]);},()=>now,signal());
 await readDailyEditorialCohorts(incomplete,rotation,chosen,day,false,demand,archived);
 assert.equal(incompleteCalls,1);
 assert.equal(editorialCohortSplitGroup(rotation,chosen.slice(0,4),day,true),null);
 const heavy=split[0]![0]!,manner=split[1]![0]!;
 const oldRows=Array.from({length:200},(_,i)=>row(heavy,i));
 const old=readEditorialCohort(oldRows,chosen,now,now,editorialCohortQuery(chosen.map(s=>s.id),'DESCENDING',200),parent);
 assert.equal(old.status,'capped');assert.equal(old.completeSiteIds.length,0);
 const lower=Array.from({length:11},(_,i)=>row(manner,i));
 for(const mode of ['capped','sampled','zero','held-refusal','timeout','forbidden','malformed','wrong-parent','done-false','secondary-error'] as const){
   const queries:ReturnType<typeof editorialCohortQuery>[]=[];
   const meter=createEditorialCohortReadBudget(async q=>{
     queries.push(q);
     if(queries.length===1){
       assert.equal(q.structuredQuery.limit,100);assert.deepEqual(marker(q),split[0]!.map(s=>s.id));
       if(mode==='timeout'||mode==='forbidden')throw Error(mode);
       if(mode==='malformed')return proof([]);
       if(mode==='wrong-parent')return {...proof([row(heavy,1)]),expectedParent:'projects/wrong/databases/(default)/documents/seoTasks'};
       if(mode==='done-false')return proof([{...row(heavy,1),done:false}]);
       if(mode==='sampled')return proof(Array.from({length:11},(_,i)=>row(heavy,i)));
       if(mode==='held-refusal')return proof([row(heavy,0,{history:[{event:'permission_denied'}]}),row(heavy,1,{status:'in_progress'})]);
       if(mode==='zero')return proof([{readTime:at}]);
       return proof(oldRows.slice(0,100));
     }
     assert.equal(queries.length,2);assert.deepEqual(marker(q),split[1]!.map(s=>s.id));
     assert.equal(q.structuredQuery.limit,mode==='sampled'?189:mode==='zero'?199:mode==='held-refusal'?198:100);
     if(mode==='secondary-error')throw Error('secondary unavailable');
     return proof(lower);
   },()=>now,signal());
   const got=await readDailyEditorialCohorts(meter,rotation,chosen,day,true);
   assert.equal(got.splitGroup,true);assert.deepEqual(got.primary.sites,split[0]);
   if(['timeout','forbidden','malformed','wrong-parent','done-false'].includes(mode)){
     assert.equal(queries.length,1);assert.equal(got.secondary.read,null);assert.equal(got.primary.read?.evidence.status,'unavailable');assert.equal(got.budget.remaining,0); // abandon second reservation on unknown
   }else{
     assert.equal(queries.length,2);assert.deepEqual(got.secondary.sites,split[1]);
     if(mode==='secondary-error')assert.equal(got.secondary.read?.evidence.status,'unavailable');
     else assert.deepEqual(got.secondary.read?.evidence.completeSiteIds,split[1]!.map(s=>s.id));
     assert.equal(got.primary.read?.evidence.status,['sampled','zero','held-refusal'].includes(mode)?'sampled':'capped');
     if(mode==='capped')assert.deepEqual(got.primary.read?.evidence.completeSiteIds,[]);
     if(mode==='held-refusal'){assert.ok(got.primary.read?.evidence.bySite.get(heavy.id)?.manual.has(canonicalKey(heavy.productionUrl+'blog/0/')));assert.ok(got.primary.read?.evidence.bySite.get(heavy.id)?.blocked.has(canonicalKey(heavy.productionUrl+'blog/1/')));}
     const spent=(got.primary.read?.evidence.status==='sampled'?Math.max(1,got.primary.read?.evidence.documentCount??0):100)+(mode==='secondary-error'?(got.secondary.read?.limit??0):11);
     assert.equal(got.budget.remaining,200-spent);
   }
   assert.equal(await meter.read([scope('third')]),null);
 }
 // Stable roster: each site gets exactly its original full or split group
 // membership on every group cycle, two full modes and one split per 3
 // cycles, both full-200 directions and split directions over six cycles.
 const fullAsc=new Set<string>(),fullDesc=new Set<string>(),splitAsc=new Set<string>(),splitDesc=new Set<string>();
 for(let cycle=0;cycle<6;cycle++){
   const covered=new Set<string>();
   for(let group=0;group<5;group++){
     const d=(cycle*5+group)*2,selected=refineEditorialNativeCohort(rotation,editorialCohortSites(rotation,d)).sites;
     const partition=editorialCohortSplitGroup(rotation,selected,d,true);
     assert.equal(!!partition,cycle%3===2);
     const member=partition?.flat()??selected;
     assert.equal(member.length,selected.length);assert.deepEqual(new Set(member),new Set(selected));
     for(const site of member){assert.ok(!covered.has(site.id));covered.add(site.id);
       const set=partition?(editorialCohortOrder(rotation.length,d)==='ASCENDING'?splitAsc:splitDesc):(editorialCohortOrder(rotation.length,d)==='ASCENDING'?fullAsc:fullDesc);set.add(site.id);}
   }
   assert.equal(covered.size,30);
 }
 for(const s of [fullAsc,fullDesc,splitAsc,splitDesc])assert.equal(s.size,30);
 const singleton=new Set<string>();
 for(let d=1;d<rotation.length*2;d+=2){const sel=refineEditorialNativeCohort(rotation,editorialCohortSites(rotation,d)).sites;assert.equal(sel.length,1);assert.equal(editorialCohortSplitGroup(rotation,sel,d,true),null);singleton.add(sel[0]!.id);}
 assert.equal(singleton.size,30);
 // A 101–199-document site cannot count from a capped split half, but its
 // ordinary whole-group and singleton turns retain the existing full limit.
 const many=Array.from({length:150},(_,i)=>row(heavy,i));
 const full=readEditorialCohort(many,[heavy],now,now,editorialCohortQuery([heavy.id],undefined,200),parent);
 const small=readEditorialCohort(many.slice(0,100),[heavy],now,now,editorialCohortQuery([heavy.id],'DESCENDING',100),parent,true);
 assert.deepEqual(full.completeSiteIds,[heavy.id]);assert.deepEqual(small.completeSiteIds,[]);
 console.log('limited split-group cycle: current real six site identities, synthetic cap0→3 complete, strict100+100/refund, failure-stop, whole/singleton both directions and 101–199 regression PASS');
}

{
 // Existing #434 cancellation: neutral to site scope, never an alias or release.
 // The former batch's normalized human-feed alias failure masked a strict
 // complete cohort, despite the very same cancellation being neutral there.
 const a=scope('neutral-a'),z=scope('neutral-z'),wrong='https://wrong.example.invalid/old/';
 const h={state:'none',validationSummary:'',updatedAt:null,lastError:'',handedOffAt:null,baseSha:null,headSha:null,branch:null,prUrl:null,prNumber:null};
 const task={id:a.id+'-0',siteId:a.id,repo:a.repository,status:'cancelled',targetUrls:[wrong],resultCommitSha:null,
   history:['ready','worker_claimed','cancelled_wrong_target'].map(event=>({event,actor:'test',detail:'exact',at})),
   gitOperationCheckpoint:null,executionClaim:null,deliveryHandoff:h,
   deploymentVerification:{status:'pending',productionUrl:wrong,deployedCommitSha:null,checkedAt:null,detail:'pending'}};
 const {id,...fields}=task,neutralRow=row(a,0,fields),mixed={...neutralRow.document,fields:{...neutralRow.document.fields,id:field(id)}};
 const witness=editorialMixedNeutralTaskWitness(mixed,task,a,parent,now)!;
 assert.ok(witness);assert.equal(witness,editorialNeutralTaskWitness(id,task,a,now));
 const resolve=(pending:ReadonlyArray<readonly [string,string]>,confirmed:ReadonlySet<string>,other:string[]=[])=>{
   const aliases=new Set(other);retainUnprovedEditorialNeutralAliases(aliases,pending,confirmed);
   return [...aliases].sort();
 };
 const pending=[[a.id,witness]] as const;
 const strict=(rows:unknown,sites=[a],limit=200,expectedParent=parent,dir?:'ASCENDING'|'DESCENDING')=>
   readEditorialCohort(rows,sites,now,now,editorialCohortQuery(sites.map(s=>s.id),dir,limit),expectedParent,true);
 const confirmed=strict([neutralRow]);
 assert.deepEqual(confirmed.completeSiteIds,[a.id]);
 assert.deepEqual(confirmed.neutralTaskWitnesses,[witness]);
 assert.equal(confirmed.bySite.get(a.id)?.manual.size,0);
 assert.equal(confirmed.bySite.get(a.id)?.blocked.size,0);
 assert.equal(confirmed.bySite.get(a.id)?.releases.size,0);
 assert.deepEqual(resolve(pending,new Set(confirmed.neutralTaskWitnesses)),[]);
 assert.deepEqual(resolve(pending,new Set(confirmed.neutralTaskWitnesses),[a.id]),[a.id]); // independent active/unknown alias remains
 assert.deepEqual(resolve([...pending,[a.id,'0'.repeat(64)]],new Set(confirmed.neutralTaskWitnesses)),[a.id]); // different doc remains
 assert.deepEqual(resolve(pending,new Set()),[a.id]);
 // A normalized default or overwritten id is not the actual raw mixed doc.
 const omit=(obj:Record<string,unknown>,k:string)=>Object.fromEntries(Object.entries(obj).filter(([n])=>n!==k));
 for(const bad of [
   {...mixed,name:parent+'/different'}, {...mixed,name:mixed.name.replace('fixture-sites','foreign')},
   {...mixed,fields:{...mixed.fields,id:field('spoof')}},
   {...mixed,fields:{...mixed.fields,id:{mapValue:{unexpected:[]}}}},
   {...mixed,fields:omit(mixed.fields,'executionClaim')},
   {...mixed,fields:omit(mixed.fields,'gitOperationCheckpoint')},
   {...mixed,fields:omit(mixed.fields,'deliveryHandoff')},
   {...mixed,fields:{...mixed.fields,gitOperationCheckpoint:{mapValue:{unexpected:[]}}}}
 ])assert.equal(editorialMixedNeutralTaskWitness(bad,task,a,parent,now),null);
 assert.equal(editorialMixedNeutralTaskWitness(mixed,{...task,id:'spoof'},a,parent,now),null);
 assert.equal(editorialMixedNeutralTaskWitness(mixed,{...task,history:[...task.history.slice(0,2),{...task.history[2],detail:'changed'}]},a,parent,now),null);
 assert.equal(editorialMixedNeutralTaskWitness(mixed,{...task,status:'in_progress'},a,parent,now),null);
 assert.equal(editorialMixedNeutralTaskWitness(mixed,task,a,'projects/foreign/databases/(default)/documents/seoTasks',now),null);
 // Exact strict current document identity must occur in a complete site;
 // normalized evidence, an old/other body, a different doc, cap boundary,
 // invalid raw fields, refusal or uncertain transport never closes an alias.
 const changed=row(a,0,{...fields,history:[...task.history.slice(0,2),{...task.history[2],detail:'changed'}]});
 const sameOtherId=row(a,1,fields);
 for(const result of [
   strict([changed]), strict([sameOtherId]), strict([neutralRow],[a],1),
   strict([{...neutralRow,document:{...neutralRow.document,fields:{...neutralRow.document.fields,id:field(id)}}}]),
   strict([{...neutralRow,document:{...neutralRow.document,fields:{...neutralRow.document.fields,id:field('spoof')}}}]),
   strict([{...neutralRow,document:{...neutralRow.document,fields:{...neutralRow.document.fields,id:{mapValue:{unexpected:[]}}}}}]),
   strict([{readTime:at}]), strict([neutralRow,row(a,1,{repo:'wrong/repo'})]),
   strict([{...neutralRow,document:{...neutralRow.document,fields:omit(neutralRow.document.fields,'executionClaim')}}]),
   strict([row(a,0,{...fields,status:'in_progress'})]),
   strict([row(a,0,{...fields,history:[...task.history,{event:'worker_operation_refused',actor:'test',detail:'refused',at}]})]),
   strict([neutralRow,neutralRow]),strict([neutralRow],[a],200,'projects/foreign/databases/(default)/documents/seoTasks'),
   strict([{...neutralRow,done:false}]),strict([{...neutralRow,readTime:'2026-12-27T12:00:00Z'}])
 ])assert.deepEqual(resolve(pending,new Set(result.neutralTaskWitnesses??[])),[a.id]);
 // Capped strict ordered prefix retains only demonstrably complete earlier
 // sites; the same neutral row at the cap boundary earns no proof.
 const capped=strict([neutralRow,row(z,0)],[a,z],2,parent,'ASCENDING');
 assert.deepEqual(capped.completeSiteIds,[a.id]);assert.deepEqual(capped.neutralTaskWitnesses,[witness]);
 const boundary=strict([row(z,0),neutralRow],[a,z],2,parent,'DESCENDING');
 assert.deepEqual(boundary.completeSiteIds,[z.id]);assert.equal(boundary.neutralTaskWitnesses,undefined);
 // The old non-strict primary evidence is unchanged. Even when it samples
 // a foreign-parent response, the strict separately metered proof is absent.
 const budget=createEditorialCohortReadBudget(async()=>proof([neutralRow]),()=>now,signal());
 const result=await budget.read([a]);
 assert.equal(result?.evidence.status,'sampled');assert.equal(result?.evidence.neutralTaskWitnesses,undefined);
 assert.deepEqual(result?.strictNeutralTaskWitnesses,[witness]);assert.equal(budget.state().calls,1);
 const foreignBudget=createEditorialCohortReadBudget(async()=>proof([{...neutralRow,document:{...neutralRow.document,name:mixed.name.replace('fixture-sites','foreign')}}]),()=>now,signal());
 const foreignResult=await foreignBudget.read([a]);
 assert.equal(foreignResult?.evidence.status,'sampled');
 assert.equal(foreignResult?.strictNeutralTaskWitnesses,undefined);assert.equal(foreignBudget.state().remaining,0);
 console.log('strict neutral wrong-target mixed-feed witness: raw source id/fields, same strict cohort complete identity, cap/invalid/refusal/other alias/zero extra read PASS');
}
