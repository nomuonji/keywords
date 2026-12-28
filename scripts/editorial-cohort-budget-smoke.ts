import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {field,firestore,firestoreEditorialCohortReadOnce,EDITORIAL_DAILY_COHORT_LIMIT} from '../packages/db/src/firestore.js';
import {canonicalKey,editorialNativeCohortSites,refineEditorialNativeCohort} from '../packages/commands/src/editorial-public-triage.js';
import {createEditorialCohortReadBudget,editorialCohortQuery,readEditorialCohort,readDailyEditorialCohorts,editorialCohortSites,editorialCohortOrder} from '../packages/commands/src/editorial-site-worklist.js';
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
