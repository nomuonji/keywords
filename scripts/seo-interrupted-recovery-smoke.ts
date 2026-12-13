import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { previewInterruptedDirectMerge, interruptedDirectMergePacket, interruptedRetirementPacket, retireInterruptedStart, onlyYohakuDescriptionDrift, distinctSingleJobRecord, invalidLegacyDeliveryPacket, retireInvalidLegacyDelivery, selfBaseLegacyPacket, retireSelfBaseLegacy } from './seo-interrupted-recovery.js';
import type { SeoTaskRecord } from '../packages/db/src/site-operations-schema.js';
const clock=Date.parse('2026-12-12T00:00:00Z'),base='a'.repeat(40),main='b'.repeat(40),blob='c'.repeat(40);
const task={id:'fixture',revision:5,repo:'nomuonji/site',siteId:'site',status:'in_progress',history:[{event:'ready'},{event:'worker_claimed',detail:'Claimed execution with ephemeral run old-worker; lease expires yesterday.'},{event:'git_checkpoint_started'},{event:'worker_reclaimed_checkpoint_review_required'},{event:'recovery_readonly_diagnosis'}],executionClaim:{expiresAt:'2026-10-26T00:00:00Z',runId:'old-worker',actor:'chatgpt_seo_worker'},gitOperationCheckpoint:{phase:'started',transport:'prepared',headSha:null,baseSha:base,branch:'seo/fixture',paths:['src/page.tsx'],updatedAt:'2026-10-22T00:00:00Z',runId:'old-worker'},deliveryHandoff:{state:'none',validationSummary:'',lastError:''}} as unknown as SeoTaskRecord;
const site={id:'site',status:'active',repository:'nomuonji/site'};
function reader(mode='clean') {
  let mainReads=0,refReads=0;
  return async(path:string):Promise<unknown>=>{
    if(path==='/repos/nomuonji/site')return{full_name:'nomuonji/site',default_branch:'main'};
    if(path.endsWith('/git/ref/heads/main'))return{ref:'refs/heads/main',object:{sha:++mainReads===2&&mode==='main-race'?base:main}};
    if(path.endsWith('/git/matching-refs/heads/seo/fixture'))return mode==='ref'||(++refReads===2&&mode==='ref-race')?[{ref:'refs/heads/seo/fixture'}]:[];
    if(path.includes('/pulls?state=all'))return mode==='closed-pr'?[{number:1,state:'closed'}]:[];
    if(path.includes('/contents/src/page.tsx?ref='))return{type:'file',path:'src/page.tsx',sha:mode==='changed'&&path.endsWith(main)?main:blob};
    throw Error('unexpected read '+path);
  };
}
const packet=await interruptedRetirementPacket(task,site,reader(),async()=>task,clock);
assert.equal(packet.kind,'retirement_candidate');
if(packet.kind==='retirement_candidate'){
 assert.equal(packet.disposition,'ordinary_administrative_retirement_eligible');
 assert.deepEqual(packet.paths,[{path:'src/page.tsx',blob}]);
}
for(const mode of ['ref','ref-race','closed-pr','changed','main-race'])assert.equal((await interruptedRetirementPacket(task,site,reader(mode),async()=>task,clock)).kind,'blocked',mode);
assert.equal((await interruptedRetirementPacket(task,site,reader(),async()=>({...task,revision:6}),clock)).kind,'blocked');
for(const patch of [
 {executionClaim:{...task.executionClaim!,expiresAt:'2026-12-13T00:00:00Z'}},
 {executionClaim:{...task.executionClaim!,runId:'different-worker'}},
 {gitOperationCheckpoint:{...task.gitOperationCheckpoint!,headSha:main}},
 {gitOperationCheckpoint:{...task.gitOperationCheckpoint!,phase:'handoff_intent'}},
 {deliveryHandoff:{...task.deliveryHandoff,state:'push_pending'}},
 {history:[...task.history,{event:'worker_operation_refused'}]},
 {history:[...task.history,{event:'merge_transport_error'}]}
])assert.equal((await interruptedRetirementPacket({...task,...patch} as SeoTaskRecord,site,async()=>{throw Error('must not read Git')},async()=>task,clock)).kind,'blocked');
assert.equal((await interruptedRetirementPacket(task,{...site,status:'paused'},async()=>{throw Error('must not read Git')},async()=>task,clock)).kind,'blocked');
await assert.rejects(interruptedRetirementPacket(task,site,async()=>{throw Error('HTTP 403')},async()=>task,clock),/HTTP 403/);
const legacy={...task,history:task.history.filter(e=>e.event!=='git_checkpoint_started')};
assert.equal((await interruptedRetirementPacket(legacy,site,reader(),async()=>legacy,clock)).kind,'retirement_candidate');
// The legacy spelling is not a generic allowlist entry. Its actor, claim,
// exact preflight form, base prefix, timing and absence of other events are required.
const oldClaim={event:'worker_claimed',actor:'chatgpt_seo_worker',detail:'Claimed execution with ephemeral run old-worker; lease expires yesterday.',at:'2026-10-22T00:00:00Z'};
const oldStart={event:'git_operation_started',actor:'chatgpt_seo_worker',detail:'Prepared-commit transport selected before claim. Base aaaaaaaa; target fixture only; central exact-SHA CI and production remain pending.',at:'2026-10-22T00:00:01Z'};
const legacyStart={...task,history:[{event:'ready'},oldClaim,oldStart]} as unknown as SeoTaskRecord;
assert.equal((await interruptedRetirementPacket(legacyStart,site,reader(),async()=>legacyStart,clock)).kind,'retirement_candidate');
for(const patch of [
 {history:[{event:'ready'},oldClaim,{...oldStart,actor:'unknown'}]},
 {history:[{event:'ready'},oldClaim,{...oldStart,detail:oldStart.detail.replace('aaaaaaaa','bbbbbbbb')}]},
 {history:[{event:'ready'},oldClaim,{...oldStart,detail:'Uncertain Git mutation'}]},
 {history:[{event:'ready'},oldClaim,{...oldStart,at:'2026-10-21T23:59:59Z'}]},
 {history:[{event:'ready'},oldStart,oldClaim]},
 {history:[{event:'ready'},oldClaim,oldStart,oldStart]},
 {history:[...legacyStart.history,{event:'worker_operation_refused'}]},
 {history:[...legacyStart.history,{event:'merge_transport_error'}]},
]) {
 const invalid={...legacyStart,...patch} as unknown as SeoTaskRecord;
 assert.equal((await interruptedRetirementPacket(invalid,site,async()=>{throw Error('must not read Git')},async()=>invalid,clock)).kind,'blocked');
}
for(const mode of ['ref','ref-race','closed-pr','changed','main-race'])assert.equal((await interruptedRetirementPacket(legacyStart,site,reader(mode),async()=>legacyStart,clock)).kind,'blocked',mode);
const noClaim={...task,history:task.history.filter(e=>e.event!=='worker_claimed')};
assert.equal((await interruptedRetirementPacket(noClaim,site,reader(),async()=>noClaim,clock)).kind,'blocked');
let current=legacy;
let writes=0;
const retired=await retireInterruptedStart(legacy,site,reader(),async()=>current,async()=>site,async(input)=>{
  writes++;
  assert.deepEqual(Object.keys(input as object).sort(),['appendHistory','expectedRevision','id','status']);
  assert.equal((input as {expectedRevision:number}).expectedRevision,legacy.revision);
  assert.equal((input as {status:string}).status,'superseded');
  current={...legacy,status:'superseded',revision:legacy.revision+1,executionClaim:null,
    gitOperationCheckpoint:Object.fromEntries(Object.entries(legacy.gitOperationCheckpoint!).reverse()) as typeof legacy.gitOperationCheckpoint,
    deliveryHandoff:Object.fromEntries(Object.entries(legacy.deliveryHandoff).reverse()) as typeof legacy.deliveryHandoff};
},clock);
assert.equal(retired.kind,'retired');
assert.equal(writes,1);
for(const mode of ['ref','ref-race','closed-pr','changed','main-race']){
  const result=await retireInterruptedStart(task,site,reader(mode),async()=>task,async()=>site,async()=>{throw Error('must not write')},clock);
  assert.equal(result.kind,'blocked');
}
assert.equal((await retireInterruptedStart(task,site,reader(),async()=>task,async()=>({...site,status:'paused'}),async()=>{throw Error('must not write')},clock)).kind,'blocked');
await assert.rejects(retireInterruptedStart(task,site,reader(),async()=>task,async()=>site,async()=>{throw Error('revision conflict')},clock),/revision conflict/);
console.log('Ordinary interrupted-start retirement: exact evidence, legacy claim provenance, CAS and immutable receipt readback; no routine Manager gate, replay, refused or uncertain retirement.');

const post='---\ntitle: A\ndescription: old description\ntime: 5分\nbudget: 0円\n---\nbody\n';
const updated=post.replace('old description','new description');
assert.equal(onlyYohakuDescriptionDrift(post,updated),true);
for(const bad of [
 updated.replace('5分','10分'),updated.replace('0円','2000円'),updated.replace('body','different body'),
 updated.replace('title: A','title: B'),updated.replace('description: new description','description: |\n  new description'),
 updated.replace('description: new description','description: new description\ndescription: second'),
 updated.replace('budget: 0円','budget: 0円\nbudget: 0円'),updated.replaceAll('\n','\r\n')
]) assert.equal(onlyYohakuDescriptionDrift(post,bad),false);
const driftPath='content/posts/fixture.md';
const driftTask={...task,repo:'nomuonji/yohaku-blog',siteId:'yohaku',
 gitOperationCheckpoint:{...task.gitOperationCheckpoint!,paths:[driftPath],detail:'Preflight. Remove misleading time/budget metadata only.'}};
const driftSite={id:'yohaku',status:'active',repository:'nomuonji/yohaku-blog'};
function file(text:string){
 const bytes=Buffer.from(text,'utf8');
 return {type:'file',path:driftPath,encoding:'base64',content:bytes.toString('base64'),size:bytes.length,
   sha:createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex')};
}
function driftReader(mode='clean'){
 let mainReads=0,refReads=0;
 return async(path:string):Promise<unknown>=>{
  if(path==='/repos/nomuonji/yohaku-blog')return {full_name:'nomuonji/yohaku-blog',default_branch:'main'};
  if(path.endsWith('/git/ref/heads/main'))return{ref:'refs/heads/main',object:{sha:++mainReads===2&&mode==='main-race'?base:main}};
  if(path.endsWith('/git/matching-refs/heads/seo/fixture'))return mode==='ref'||(++refReads===2&&mode==='ref-race')?[{ref:'refs/heads/seo/fixture'}]:[];
  if(path.includes('/pulls?state=all'))return mode==='closed-pr'?[{number:1,state:'closed'}]:[];
  if(path.includes('/contents/'+driftPath+'?ref=')){
   if(path.endsWith(base))return file(post);
   if(mode==='body')return file(updated.replace('body','changed'));
   if(mode==='bad-blob')return {...file(updated),sha:blob};
   if(mode==='missing-content')return {...file(updated),content:undefined};
   return file(updated);
  }
  throw Error('unexpected read '+path);
 };
}
assert.equal((await interruptedRetirementPacket(driftTask,driftSite,driftReader(),async()=>driftTask,clock)).kind,'blocked');
const driftPacket=await interruptedRetirementPacket(driftTask,driftSite,driftReader(),async()=>driftTask,clock,true);
assert.equal(driftPacket.kind,'retirement_candidate');
if(driftPacket.kind==='retirement_candidate')assert.deepEqual(driftPacket.paths,[{path:driftPath,blob:file(post).sha,currentBlob:file(updated).sha,drift:'description_only'}]);
for(const mode of ['ref','ref-race','closed-pr','main-race','body','bad-blob','missing-content'])assert.equal((await interruptedRetirementPacket(driftTask,driftSite,driftReader(mode),async()=>driftTask,clock,true)).kind,'blocked',mode);
const wrongScope={...driftTask,gitOperationCheckpoint:{...driftTask.gitOperationCheckpoint!,detail:'Update description.'}};
assert.equal((await interruptedRetirementPacket(wrongScope,driftSite,driftReader(),async()=>wrongScope,clock,true)).kind,'blocked');
let driftCurrent=driftTask,driftWrites=0;
const driftResult=await retireInterruptedStart(driftTask,driftSite,driftReader(),async()=>driftCurrent,async()=>driftSite,async input=>{
 driftWrites++;
 assert.deepEqual(Object.keys(input as object).sort(),['appendHistory','expectedRevision','id','status']);
 driftCurrent={...driftTask,status:'superseded',revision:driftTask.revision+1,executionClaim:null};
},clock,true);
assert.equal(driftResult.kind,'retired');
assert.equal(driftWrites,1);

// Ordinary stale article: explicit terminal-only disposition after newer
// main changed the old target. No rewriting old operations or Git state.
const staleTask={...driftTask,history:[{event:'ready'},oldClaim,{event:'git_checkpoint_started'}],
 gitOperationCheckpoint:{...driftTask.gitOperationCheckpoint!,detail:'Old single article preflight.'}} as SeoTaskRecord;
function staleReader(mode='clean'){
 const next=driftReader(mode==='content-changed'?'body':mode);
 return async(path:string)=>{
   if(path.includes('/compare/'))return {status:mode==='diverged'?'diverged':'ahead',behind_by:mode==='diverged'?1:0,ahead_by:2,merge_base_commit:{sha:mode==='wrong-ancestor'?blob:base}};
   return next(path);
 };
}
assert.equal((await interruptedRetirementPacket(staleTask,driftSite,staleReader(),async()=>staleTask,clock)).kind,'blocked');
const stalePacket=await interruptedRetirementPacket(staleTask,driftSite,staleReader('content-changed'),async()=>staleTask,clock,false,true);
assert.equal(stalePacket.kind,'retirement_candidate');
if(stalePacket.kind==='retirement_candidate')assert.deepEqual(stalePacket.paths,[{path:driftPath,blob:file(post).sha,currentBlob:file(updated.replace('body','changed')).sha,drift:'stale_source'}]);
for(const mode of ['ref','ref-race','closed-pr','main-race','diverged','wrong-ancestor','bad-blob','missing-content'])
 assert.equal((await interruptedRetirementPacket(staleTask,driftSite,staleReader(mode),async()=>staleTask,clock,false,true)).kind,'blocked',mode);
for(const patch of [
 {executionClaim:{...staleTask.executionClaim!,runId:'new-run'}},
 {executionClaim:{...staleTask.executionClaim!,actor:'different-actor'}},
 {history:[...staleTask.history,{event:'merge_transport_error'}]},
 {gitOperationCheckpoint:{...staleTask.gitOperationCheckpoint!,paths:['build.mjs']}},
 {gitOperationCheckpoint:{...staleTask.gitOperationCheckpoint!,headSha:main}},
 {gitOperationCheckpoint:{...staleTask.gitOperationCheckpoint!,phase:'handoff_intent'}}
]){
 const invalid={...staleTask,...patch} as SeoTaskRecord;
 assert.equal((await interruptedRetirementPacket(invalid,driftSite,staleReader(),async()=>invalid,clock,false,true)).kind,'blocked');
}
let staleCurrent=staleTask,staleWrites=0;
const staleResult=await retireInterruptedStart(staleTask,driftSite,staleReader('content-changed'),async()=>staleCurrent,async()=>driftSite,async input=>{
 staleWrites++;
 assert.deepEqual(Object.keys(input as object).sort(),['appendHistory','expectedRevision','id','status']);
 assert.equal((input as {status:string}).status,'superseded');
 staleCurrent={...staleTask,status:'superseded',revision:staleTask.revision+1,executionClaim:null};
},clock,false,true);
assert.equal(staleResult.kind,'retired');
assert.equal(staleWrites,1);

const invalidHead='d'.repeat(40),legacyBuild='import fs from "node:fs";\n'+('console.log("build");\n'.repeat(60));
const invalidTask={...task,gitOperationCheckpoint:null,
 history:[{event:'ready'},{event:'worker_claimed'},{event:'worker_reclaimed',actor:'seo_worker',detail:'Reclaimed stale work with run old-worker; previous claim earlier.'}],
 executionClaim:{...task.executionClaim!,actor:'seo_worker',runId:'old-worker'},
 deliveryHandoff:{state:'push_pending',branch:'seo/fixture',baseSha:base,headSha:invalidHead,prNumber:null,prUrl:null,handedOffAt:null,lastError:'',
 updatedAt:'2026-10-26T00:00:00Z',validationSummary:'Action-Branch-Handoff: v1\nNote on intermediate build.mjs placeholder to be restored.'}} as unknown as SeoTaskRecord;
function invalidReader(mode='clean'){
 let refReads=0;
 const bfile=(s:string)=>({...file(s),path:'build.mjs'});
 return async(p:string):Promise<unknown>=>{
  if(p==='/repos/nomuonji/site')return{full_name:'nomuonji/site',default_branch:'main'};
  if(p.endsWith('/git/ref/heads/main'))return{ref:'refs/heads/main',object:{sha:main}};
  if(p.endsWith('/git/matching-refs/heads/seo/fixture'))return [{ref:'refs/heads/seo/fixture',object:{sha:mode==='wrong-head'||(++refReads===2&&mode==='ref-race')?base:invalidHead}}];
  if(p.includes('/pulls?state=all'))return mode==='pr'?[{number:1,state:'closed'}]:[];
  if(p.includes('/compare/'))return{status:mode==='not-diverged'?'behind':'diverged',ahead_by:2,behind_by:3,merge_base_commit:{sha:base}};
  if(p.includes('/contents/build.mjs?ref=')){
   if(p.endsWith(invalidHead))return mode==='bad-blob'?{...bfile('DUMMY_FOR_SIZE'),sha:blob}:bfile(mode==='not-placeholder'?'legitimate file':'DUMMY_FOR_SIZE');
   return bfile(mode==='current-placeholder'?'DUMMY_FOR_SIZE':legacyBuild);
  }
  throw Error('unexpected read '+p);
 };
}
assert.equal((await invalidLegacyDeliveryPacket(invalidTask,site,invalidReader(),async()=>invalidTask,clock)).kind,'retirement_candidate');
for(const mode of ['wrong-head','ref-race','pr','not-diverged','bad-blob','not-placeholder','current-placeholder'])
 assert.equal((await invalidLegacyDeliveryPacket(invalidTask,site,invalidReader(mode),async()=>invalidTask,clock)).kind,'blocked',mode);
for(const patch of [
 {gitOperationCheckpoint:task.gitOperationCheckpoint},
 {history:[...invalidTask.history,{event:'worker_operation_refused'}]},
 {history:[...invalidTask.history,{event:'delivery_pr_opened'}]},
 {executionClaim:{...invalidTask.executionClaim!,expiresAt:'2026-12-13T00:00:00Z'}},
 {deliveryHandoff:{...invalidTask.deliveryHandoff,validationSummary:'Action-Branch-Handoff: v1\nNo placeholder'}},
]) {
 const invalid={...invalidTask,...patch} as SeoTaskRecord;
 assert.equal((await invalidLegacyDeliveryPacket(invalid,site,async()=>{throw Error('must not read Git')},async()=>invalid,clock)).kind,'blocked');
}
assert.equal((await invalidLegacyDeliveryPacket(invalidTask,site,invalidReader(),async()=>({...invalidTask,revision:6}),clock)).kind,'blocked');
let legacyCurrent=invalidTask,legacyWrites=0;
const invalidRetired=await retireInvalidLegacyDelivery(invalidTask,site,invalidReader(),async()=>legacyCurrent,async()=>site,async input=>{
 legacyWrites++;
 assert.deepEqual(Object.keys(input as object).sort(),['appendHistory','expectedRevision','id','status']);
 legacyCurrent={...invalidTask,status:'superseded',revision:invalidTask.revision+1,executionClaim:null};
},clock);
assert.equal(invalidRetired.kind,'retired');
assert.equal(legacyWrites,1);

const emptyPath='docs/fixture.md';
const emptyClaim={...task.executionClaim!,actor:'seo_worker',claimedAt:'2026-10-22T00:00:00Z',expiresAt:'2026-10-22T01:00:00Z'};
const emptyCp={...task.gitOperationCheckpoint!,transport:'verified_branch' as const,paths:[emptyPath],updatedAt:'2026-10-22T00:00:02Z',detail:'Started Git checkpoint for verified_branch transport from main HEAD. Will create seo/<task-id> branch and push one file change.'};
const emptyTask={...task,executionClaim:emptyClaim,gitOperationCheckpoint:emptyCp,history:[
 {event:'ready',at:'2026-10-14T00:00:00Z'},
 {event:'cooldown_boundary',actor:'seo_manager',at:'2026-10-14T00:01:00Z'},
 {event:'cooldown_deferred',actor:'seo_manager',at:'2026-10-14T00:02:00Z'},
 {event:'revalidated_and_reopened',actor:'chatgpt-seo-planner',at:'2026-10-21T00:00:00Z'},
 {...oldClaim,actor:'seo_worker'},
 {event:'git_checkpoint_started',actor:'seo_worker',at:'2026-10-22T00:00:01Z',detail:'Started Git operation checkpoint phase=started for verified_branch transport on seo/fixture from base '+base+'. Path: '+emptyPath+'.'}
]} as unknown as SeoTaskRecord;
function emptyReader(mode='clean'){
 let refReads=0,mainReads=0;
 return async(p:string)=>{
   if(p==='/repos/nomuonji/site')return {full_name:'nomuonji/site',default_branch:'main'};
   if(p.endsWith('/git/ref/heads/main'))return{ref:'refs/heads/main',object:{sha:++mainReads===2&&mode==='main-race'?blob:main}};
   if(p.endsWith('/git/matching-refs/heads/seo/fixture')){
     refReads++;
     return mode==='missing'?[]:[{ref:'refs/heads/seo/fixture',object:{sha:mode==='nonempty'||(mode==='ref-race'&&refReads===2)?blob:base}},...(mode==='extra-ref'?[{ref:'refs/heads/seo/fixture-extra',object:{sha:base}}]:[])];
   }
   if(p.includes('/pulls?state=all'))return mode==='closed-pr'?[{number:1,state:'closed'}]:[];
   if(p.includes('/compare/'))return{status:mode==='diverged'?'diverged':'ahead',behind_by:mode==='diverged'?1:0,ahead_by:2,merge_base_commit:{sha:base}};
   if(p.includes('/contents/'+emptyPath+'?ref='))return{type:'file',path:emptyPath,sha:mode==='changed'&&p.endsWith(main)?main:blob};
   throw Error('unexpected '+p);
 };
}
assert.equal((await interruptedRetirementPacket(emptyTask,site,emptyReader(),async()=>emptyTask,clock)).kind,'blocked');
const emptyPacket=await interruptedRetirementPacket(emptyTask,site,emptyReader(),async()=>emptyTask,clock,false,false,true);
assert.equal(emptyPacket.kind,'retirement_candidate');
if(emptyPacket.kind==='retirement_candidate'){assert.equal(emptyPacket.branchMatches,1);assert.equal(emptyPacket.emptyBranchHead,base);}
for(const mode of ['missing','nonempty','ref-race','extra-ref','closed-pr','main-race','diverged','changed'])
 assert.equal((await interruptedRetirementPacket(emptyTask,site,emptyReader(mode),async()=>emptyTask,clock,false,false,true)).kind,'blocked',mode);
for(const patch of [
 {executionClaim:{...emptyClaim,runId:'other'}},
 {executionClaim:{...emptyClaim,expiresAt:'2026-12-13T00:00:00Z'}},
 {gitOperationCheckpoint:{...emptyCp,phase:'handoff_intent'}},
 {gitOperationCheckpoint:{...emptyCp,headSha:blob}},
 {history:[...emptyTask.history,{event:'worker_operation_refused'}]},
 {history:[...emptyTask.history,{event:'merge_transport_error'}]},
 {history:emptyTask.history.map((e,i)=>i===5?{...e,detail:'Uncertain write'}:e)},
 {deliveryHandoff:{...emptyTask.deliveryHandoff,state:'push_pending'}}
]){
 const invalid={...emptyTask,...patch} as SeoTaskRecord;
 assert.equal((await interruptedRetirementPacket(invalid,site,async()=>{throw Error('must not read Git')},async()=>invalid,clock,false,false,true)).kind,'blocked');
}
let emptyCurrent=emptyTask,emptyWrites=0;
const emptyRetired=await retireInterruptedStart(emptyTask,site,emptyReader(),async()=>emptyCurrent,async()=>site,async input=>{
 emptyWrites++;
 assert.deepEqual(Object.keys(input as object).sort(),['appendHistory','expectedRevision','id','status']);
 assert.equal((input as {status:string}).status,'superseded');
 emptyCurrent={...emptyTask,status:'superseded',revision:emptyTask.revision+1,executionClaim:null};
},clock,false,false,true);
assert.equal(emptyRetired.kind,'retired');assert.equal(emptyWrites,1);
console.log('Empty verified-branch start: preserved exact base ref, unchanged article, no all-state PR, same original expired claim; terminal-only recovery.');

const intentPath='src/content/blog/fixture.mdx',intentHead='e'.repeat(40);
const intentClaim={...emptyClaim,heartbeatAt:'2026-10-22T00:00:03Z'};
const intentCp={...emptyCp,phase:'handoff_intent' as const,transport:'prepared' as const,paths:[intentPath],headSha:intentHead,detail:'Verified source-backed candidate; no ref created.'};
const intentTask={...task,executionClaim:intentClaim,gitOperationCheckpoint:intentCp,history:[
 {event:'ready',actor:'chatgpt_scheduler',at:'2026-10-14T00:00:00Z'},
 {...oldClaim,actor:'seo_worker'},
 {event:'git_checkpoint_started',actor:'seo_worker',at:'2026-10-22T00:00:01Z'},
 {event:'git_checkpoint_handoff_intent',actor:'seo_worker',at:'2026-10-22T00:00:03Z',detail:'Verified prepared commit '+intentHead}
]} as unknown as SeoTaskRecord;
const version=(s:string)=>({...file(s),path:intentPath});
const originalVersion=version('old article'),currentVersion=version('current article'),candidateVersion=version('old prepared candidate');
function intentReader(mode='clean'){
 let mainReads=0,refReads=0;
 return async(p:string)=>{
  if(p==='/repos/nomuonji/site')return{full_name:'nomuonji/site',default_branch:'main'};
  if(p.endsWith('/git/ref/heads/main'))return{ref:'refs/heads/main',object:{sha:++mainReads===2&&mode==='main-race'?base:main}};
  if(p.endsWith('/git/matching-refs/heads/seo/fixture'))return mode==='ref'||(++refReads===2&&mode==='ref-race')?[{ref:'refs/heads/seo/fixture'}]:[];
  if(p.includes('/pulls?state=all'))return mode==='closed-pr'?[{number:1,state:'closed'}]:[];
  if(p.endsWith('/git/commits/'+intentHead))return{sha:intentHead,parents:mode==='two-parents'?[{sha:base},{sha:main}]:[{sha:mode==='wrong-parent'?main:base}]};
  if(p.endsWith('/compare/'+base+'...'+main))return{status:mode==='main-diverged'?'diverged':'ahead',behind_by:mode==='main-diverged'?1:0,ahead_by:5,merge_base_commit:{sha:base}};
  if(p.endsWith('/compare/'+base+'...'+intentHead))return{status:'ahead',ahead_by:1,behind_by:0,merge_base_commit:{sha:base},files:[
    {filename:mode==='wrong-path'?'other.mdx':intentPath,status:mode==='renamed'?'renamed':'modified',sha:mode==='wrong-blob'?blob:candidateVersion.sha},...(mode==='extra-file'?[{filename:'other.mdx',status:'modified',sha:blob}]:[])]};
  if(p.endsWith('/compare/'+main+'...'+intentHead))return{status:mode==='merged'?'behind':'diverged',ahead_by:mode==='merged'?0:1,behind_by:5,merge_base_commit:{sha:base}};
  if(p.includes('/contents/'+intentPath+'?ref=')){
    if(p.endsWith(base))return originalVersion;
    if(p.endsWith(intentHead))return mode==='bad-bytes'?{...candidateVersion,content:originalVersion.content}:candidateVersion;
    return mode==='unchanged'?originalVersion:mode==='already-applied'?candidateVersion:currentVersion;
  }
  throw Error('unexpected '+p);
 };
}
assert.equal((await interruptedRetirementPacket(intentTask,site,intentReader(),async()=>intentTask,clock)).kind,'blocked');
const intentPacket=await interruptedRetirementPacket(intentTask,site,intentReader(),async()=>intentTask,clock,false,false,false,true);
assert.equal(intentPacket.kind,'retirement_candidate');
if(intentPacket.kind==='retirement_candidate'){
 assert.equal(intentPacket.preparedHead,intentHead);
 assert.deepEqual(intentPacket.paths,[{path:intentPath,blob:originalVersion.sha,currentBlob:currentVersion.sha,preparedBlob:candidateVersion.sha,drift:'abandoned_prepared_intent'}]);
}
for(const mode of ['ref','ref-race','closed-pr','main-race','two-parents','wrong-parent','main-diverged','wrong-path','renamed','wrong-blob','extra-file','merged','bad-bytes','unchanged','already-applied']){
 const v=await retireInterruptedStart(intentTask,site,intentReader(mode),async()=>intentTask,async()=>site,async()=>{throw Error('must not write')},clock,false,false,false,true);
 assert.equal(v.kind,'blocked',mode);
}
for(const patch of [
 {executionClaim:{...intentClaim,runId:'other'}},
 {executionClaim:{...intentClaim,expiresAt:'2026-12-13T00:00:00Z'}},
 {executionClaim:{...intentClaim,heartbeatAt:'2026-10-22T00:00:04Z'}},
 {gitOperationCheckpoint:{...intentCp,transport:'verified_branch'}},
 {gitOperationCheckpoint:{...intentCp,paths:['build.mjs']}},
 {history:[...intentTask.history,{event:'worker_operation_refused'}]},
 {history:[...intentTask.history,{event:'merge_transport_error'}]},
 {history:intentTask.history.map((e,i)=>i===3?{...e,detail:'Uncertain handoff'}:e)},
 {deliveryHandoff:{...intentTask.deliveryHandoff,state:'push_pending'}}
]){
 const invalid={...intentTask,...patch} as SeoTaskRecord;
 assert.equal((await interruptedRetirementPacket(invalid,site,async()=>{throw Error('must not read Git')},async()=>invalid,clock,false,false,false,true)).kind,'blocked');
}
assert.equal((await interruptedRetirementPacket(intentTask,site,intentReader(),async()=>({...intentTask,revision:6}),clock,false,false,false,true)).kind,'blocked');
let intentCurrent=intentTask,intentWrites=0;
const intentRetired=await retireInterruptedStart(intentTask,site,intentReader(),async()=>intentCurrent,async()=>site,async input=>{
 intentWrites++;
 assert.deepEqual(Object.keys(input as object).sort(),['appendHistory','expectedRevision','id','status']);
 assert.equal((input as {status:string}).status,'superseded');
 intentCurrent={...intentTask,status:'superseded',revision:intentTask.revision+1,executionClaim:null};
},clock,false,false,false,true);
assert.equal(intentRetired.kind,'retired');assert.equal(intentWrites,1);
console.log('Abandoned prepared intent: exact original run, sole-parent candidate, three distinct verified versions, no ref/PR; terminal-only, no replay.');

const jobPath='src/data/jobs/infrastructure.json';
const jobTask={...intentTask,repo:'nomuonji/job-world',siteId:'wiki-job-world',
 executionClaim:{...intentClaim,actor:'chatgpt_seo_worker'},
 gitOperationCheckpoint:{...intentCp,paths:[jobPath]},
 history:intentTask.history.map((e,i)=>({...e,actor:i===0?'scheduled_chatgpt_seo_manager':'chatgpt_seo_worker'}))} as SeoTaskRecord;
const jobSite={id:'wiki-job-world',repository:'nomuonji/job-world',status:'active'};
const collection=(jobs:unknown[],industry='infrastructure')=>JSON.stringify({industry,jobs});
const originalJobs=[{slug:'elevator-inspector',descriptionJa:'old'},{slug:'other',descriptionJa:'other'}];
const latestJobs=[{slug:'elevator-inspector',descriptionJa:'new main'},{slug:'other',descriptionJa:'new other'}];
const preparedJobs=[{slug:'elevator-inspector',descriptionJa:'candidate'},{slug:'other',descriptionJa:'other'}];
assert.equal(distinctSingleJobRecord(collection(originalJobs),collection(latestJobs),collection(preparedJobs)),'elevator-inspector');
for(const [latest,candidate] of [
 [latestJobs,[...preparedJobs,{slug:'extra'}]],[latestJobs,[...preparedJobs].reverse()],
 [latestJobs,[preparedJobs[0],{slug:'other',descriptionJa:'changed'}]],
 [latestJobs,[preparedJobs[0],preparedJobs[0]]],
 [latestJobs,originalJobs],[originalJobs,preparedJobs],
 [[preparedJobs[0],latestJobs[1]],preparedJobs],[[latestJobs[1]],preparedJobs]
])assert.equal(distinctSingleJobRecord(collection(originalJobs),collection(latest),collection(candidate)),null);
assert.equal(distinctSingleJobRecord(collection(originalJobs),collection(latestJobs),collection(preparedJobs,'changed')),null);
assert.equal(distinctSingleJobRecord(collection(originalJobs),collection(latestJobs),'not JSON'),null);
function jobReader(mode='clean'){
 const fallback=intentReader(mode);
 const original={...file(collection(originalJobs)),path:jobPath};
 const current={...file(collection(latestJobs)),path:jobPath};
 const candidate={...file(collection(mode==='two-records'?[preparedJobs[0],latestJobs[1]]:preparedJobs)),path:jobPath};
 return async(p:string)=>{
  if(p==='/repos/nomuonji/job-world')return{full_name:'nomuonji/job-world',default_branch:'main'};
  if(p.endsWith('/compare/'+base+'...'+intentHead))return{status:'ahead',ahead_by:1,behind_by:0,merge_base_commit:{sha:base},files:[{filename:jobPath,status:'modified',sha:candidate.sha}]};
  if(p.includes('/contents/'+jobPath+'?ref='))return p.endsWith(base)?original:p.endsWith(intentHead)?candidate:current;
  return fallback(p.replace('/repos/nomuonji/job-world','/repos/nomuonji/site'));
 };
}
const jobPacket=await interruptedRetirementPacket(jobTask,jobSite,jobReader(),async()=>jobTask,clock,false,false,false,true);
assert.equal(jobPacket.kind,'retirement_candidate');
if(jobPacket.kind==='retirement_candidate')assert.equal(jobPacket.paths[0].recordSlug,'elevator-inspector');
for(const mode of ['two-records','ref','ref-race','closed-pr','main-race','wrong-parent','merged'])assert.equal((await interruptedRetirementPacket(jobTask,jobSite,jobReader(mode),async()=>jobTask,clock,false,false,false,true)).kind,'blocked',mode);
const unknownCollection={...jobTask,repo:'nomuonji/site',siteId:'site'};
assert.equal((await interruptedRetirementPacket(unknownCollection,site,async()=>{throw Error('must not read Git')},async()=>unknownCollection,clock,false,false,false,true)).kind,'blocked');
let jobCurrent=jobTask,jobWrites=0;
const jobRetired=await retireInterruptedStart(jobTask,jobSite,jobReader(),async()=>jobCurrent,async()=>jobSite,async input=>{
 jobWrites++;
 assert.deepEqual(Object.keys(input as object).sort(),['appendHistory','expectedRevision','id','status']);
 jobCurrent={...jobTask,status:'superseded',revision:jobTask.revision+1,executionClaim:null};
},clock,false,false,false,true);
assert.equal(jobRetired.kind,'retired');assert.equal(jobWrites,1);
console.log('Abandoned job collection intent: bounded single-record structural diff, distinct current target, no arbitrary JSON scope.');

const selfId='34c4ab81-c512-4568-bf0d-e8591ea86185',selfBranch='seo/'+selfId,selfPath='src/content/articles/new-year-card-farewell.json',selfHead='d'.repeat(40),selfRun='legacy-corrective';
const selfClaim={actor:'seo_worker',runId:selfRun,claimedAt:'2026-10-19T09:14:29.941Z',heartbeatAt:'2026-10-19T09:15:19.658Z',expiresAt:'2026-10-19T09:30:19.658Z'};
const selfEvents=[
 {event:'ready',actor:'scheduled-seo-manager',detail:'ready',at:'2026-10-17T21:21:36Z'},
 {event:'worker_claimed',actor:'seo_worker',detail:'old claim',at:'2026-10-17T22:15:30Z'},
 {event:'delivery_branch_push_pending',actor:'seo_worker',detail:'Verified branch '+selfBranch+' at '+selfHead,at:'2026-10-17T22:18:15Z'},
 {event:'delivery_failed',actor:'seo_delivery_controller',detail:'Invalid Worker branch commit provenance '+selfId,at:'2026-10-18T01:31:56Z'},
 {event:'worker_reclaimed',actor:'seo_worker',detail:'Reclaimed stale/unleased in_progress work with run '+selfRun+'; previous claim none. ',at:selfClaim.claimedAt},
 {event:'git_checkpoint_started',actor:'seo_worker',detail:'Wrote gitOperationCheckpoint phase=started for corrective verified_branch.',at:'2026-10-19T09:14:49Z'},
 {event:'git_checkpoint_handoff_intent',actor:'seo_worker',detail:'Verified existing branch content for corrective handoff. Source readback complete.',at:'2026-10-19T09:15:11Z'},
 {event:'delivery_branch_push_pending',actor:'seo_worker',detail:'Re-handoff of verified branch for central re-processing after provenance ci_failed. Action-Branch-Handoff: v1.',at:selfClaim.heartbeatAt}
];
const selfTask={...task,id:selfId,repo:'nomuonji/manner',siteId:'manner',executionClaim:selfClaim,history:selfEvents,
 gitOperationCheckpoint:{phase:'handed_off',transport:'verified_branch',branch:selfBranch,baseSha:selfHead,headSha:selfHead,runId:selfRun,paths:[selfPath],updatedAt:'2026-10-19T09:19:00Z',detail:'Handoff complete. Action-Branch-Handoff: v1. Central to re-validate provenance or handle PR/CI.'},
 deliveryHandoff:{state:'push_pending',branch:selfBranch,baseSha:selfHead,headSha:selfHead,prNumber:null,prUrl:null,handedOffAt:null,lastError:'',updatedAt:selfClaim.heartbeatAt,validationSummary:'Action-Branch-Handoff: v1\nRe-verified existing branch '+selfBranch+' HEAD '+selfHead+'. Sole changed path '+selfPath+' old content. Note: previous provenance failure; content unchanged.'}
} as SeoTaskRecord;
const selfSite={id:'manner',status:'active',repository:'nomuonji/manner'};
function selfReader(mode='clean'){
 let mainReads=0,refReads=0;
 const v=(body:string,slug='new-year-card-farewell')=>({...file(JSON.stringify({slug,body})),path:selfPath});
 const original=v('old'),current=v('current'),candidate=v('legacy',mode==='wrong-slug'?'wrong':'new-year-card-farewell');
 return async(p:string)=>{
  if(p==='/repos/nomuonji/manner')return{full_name:'nomuonji/manner',default_branch:'main'};
  if(p.endsWith('/git/ref/heads/main'))return{ref:'refs/heads/main',object:{sha:++mainReads===2&&mode==='main-race'?base:main}};
  if(p.endsWith('/git/matching-refs/heads/'+selfBranch))return mode==='no-ref'?[]:[{ref:'refs/heads/'+selfBranch,object:{sha:mode==='wrong-ref'||(++refReads===2&&mode==='ref-race')?base:selfHead}}];
  if(p.includes('/pulls?state=all'))return mode==='closed-pr'?[{number:1,state:'closed'}]:[];
  if(p.endsWith('/compare/'+main+'...'+selfHead))return{status:mode==='merged'?'behind':'diverged',ahead_by:2,behind_by:8,merge_base_commit:{sha:base}};
  if(p.endsWith('/compare/'+base+'...'+selfHead))return{status:'ahead',ahead_by:2,behind_by:0,merge_base_commit:{sha:base},files:[{filename:selfPath,status:'modified',sha:candidate.sha},...(mode==='extra-file'?[{filename:'package.json',status:'modified',sha:blob}]:[])]};
  if(p.endsWith('/compare/'+base+'...'+main))return{status:'ahead',ahead_by:8,behind_by:0,merge_base_commit:{sha:base}};
  if(p.includes('/contents/'+selfPath+'?ref='))return p.endsWith(base)?original:p.endsWith(selfHead)?(mode==='bad-hash'?{...candidate,content:original.content}:candidate):mode==='unchanged'?original:mode==='already-applied'?candidate:current;
  throw Error('unexpected '+p);
 };
}
assert.equal((await selfBaseLegacyPacket(selfTask,selfSite,selfReader(),async()=>selfTask,clock)).kind,'retirement_candidate');
for(const mode of ['no-ref','wrong-ref','ref-race','closed-pr','main-race','merged','extra-file','bad-hash','wrong-slug','unchanged','already-applied']){
 assert.equal((await retireSelfBaseLegacy(selfTask,selfSite,selfReader(mode),async()=>selfTask,async()=>selfSite,async()=>{throw Error('must not write')},clock)).kind,'blocked',mode);
}
for(const patch of [
 {executionClaim:{...selfClaim,expiresAt:'2026-12-13T00:00:00Z'}},
 {gitOperationCheckpoint:{...selfTask.gitOperationCheckpoint!,baseSha:base}},
 {history:[...selfEvents,{event:'worker_operation_refused'}]},
 {history:selfEvents.map((e,i)=>i===3?{...e,detail:'Permission denied'}:e)},
 {deliveryHandoff:{...selfTask.deliveryHandoff,prNumber:12}}
]){
 const invalid={...selfTask,...patch} as SeoTaskRecord;
 assert.equal((await selfBaseLegacyPacket(invalid,selfSite,async()=>{throw Error('must not read Git')},async()=>invalid,clock)).kind,'blocked');
}
assert.equal((await selfBaseLegacyPacket(selfTask,selfSite,selfReader(),async()=>({...selfTask,revision:6}),clock)).kind,'blocked');
let selfCurrent=selfTask,selfWrites=0;
assert.equal((await retireSelfBaseLegacy(selfTask,selfSite,selfReader(),async()=>selfCurrent,async()=>selfSite,async input=>{
 selfWrites++;assert.deepEqual(Object.keys(input as object).sort(),['appendHistory','expectedRevision','id','status']);
 selfCurrent={...selfTask,status:'superseded',revision:selfTask.revision+1,executionClaim:null};
},clock)).kind,'retired');assert.equal(selfWrites,1);
console.log('Legacy self-base: explicit terminal-only Manner recovery, provenance failure and exact remote preserved.');

const directHead='d'.repeat(40), directPath='docs/article.md', directId='direct-fixture';
const directBranch='seo/'+directId, directRepo='nomuonji/site';
const directClaim={runId:'direct-worker',actor:'chatgpt_seo_worker',claimedAt:'2026-12-10T17:01:32.788Z',heartbeatAt:'2026-12-10T17:05:58.738Z',expiresAt:'2026-12-10T18:20:58.738Z'};
const directTask={...task,id:directId,executionClaim:directClaim,gitOperationCheckpoint:{...task.gitOperationCheckpoint!,phase:'handoff_intent',transport:'prepared',runId:directClaim.runId,headSha:directHead,baseSha:base,branch:directBranch,paths:[directPath],detail:'Direct-Repo-Batch: v1\nExact verified source.',updatedAt:directClaim.claimedAt},
history:[
 {event:'ready',actor:'planner',at:'2026-12-10T17:01:20.189Z',detail:'ready'},
 {event:'worker_claimed',actor:directClaim.actor,at:directClaim.claimedAt,detail:'Claimed execution with ephemeral run direct-worker; lease expires.'},
 {event:'direct_repository_batch_pr_open',actor:directClaim.actor,at:'2026-12-10T17:03:33.597Z',detail:'PR35 exact head; require successful preview before merge.'},
 {event:'merge_transport_error',actor:directClaim.actor,at:directClaim.heartbeatAt,detail:'Exact preview passed. Merge call returned internal error; readback shows open/unmerged and unchanged base. Preserve checkpoint; no alternate transport.'}
]} as SeoTaskRecord;
function directReader(mode='clean'){
 let mainReads=0,refReads=0,reviewReads=0;
 const file={filename:directPath,status:'modified',sha:directHead};
 const pr={number:35,state:'open',merged:mode==='merged',draft:false,html_url:'https://github.com/'+directRepo+'/pull/35',head:{sha:directHead,ref:directBranch,repo:{full_name:directRepo}},base:{ref:'main',repo:{full_name:directRepo}},changed_files:1};
 return async(p:string):Promise<unknown>=>{
  if(p==='/repos/'+directRepo)return {full_name:directRepo,default_branch:'main'};
  if(p.endsWith('/git/ref/heads/main'))return {ref:'refs/heads/main',object:{sha:++mainReads===2&&mode==='main-race'?base:main}};
  if(p.endsWith('/git/matching-refs/heads/'+directBranch))return [{ref:'refs/heads/'+directBranch,object:{sha:mode==='wrong-ref'||(++refReads===2&&mode==='ref-race')?base:directHead}}];
  if(p.includes('/pulls?state=all'))return mode==='duplicate-pr'?[pr,{...pr,number:36}]:[pr];
  if(p.endsWith('/pulls/35'))return pr;
  if(p.endsWith('/pulls/35/files?per_page=100'))return mode==='scope'?[]:[file];
  if(p.endsWith('/pulls/35/reviews?per_page=100'))return mode==='review'||(++reviewReads===2&&mode==='review-race')?[{state:'CHANGES_REQUESTED'}]:[];
  if(p.endsWith('/git/commits/'+directHead))return {sha:directHead,parents:[{sha:mode==='wrong-parent'?main:base}]};
  if(p.endsWith('/compare/'+base+'...'+directHead))return {status:'ahead',ahead_by:1,behind_by:0,merge_base_commit:{sha:base},files:[file]};
  if(p.endsWith('/compare/'+base+'...'+main))return {status:'ahead',ahead_by:5,behind_by:0,merge_base_commit:{sha:base},files:[{filename:mode==='overlap'?directPath:'docs/unrelated.md',status:'modified'}]};
  if(p.includes('/contents/'+directPath+'?ref='))return {type:'file',path:directPath,sha:p.endsWith(directHead)?directHead:p.endsWith(main)&&mode==='blob-drift'?main:blob};
  throw Error('unexpected read '+p);
 };
}
const directObservation=await interruptedDirectMergePacket(directTask,site,directReader(),async()=>directTask,clock);
assert.equal(directObservation.kind,'direct_merge_recovery_observation');
if(directObservation.kind==='direct_merge_recovery_observation'){
 assert.equal(directObservation.disposition,'explicit_recovery_resolution_required');
 assert.equal(directObservation.prNumber,35);
 assert.deepEqual(directObservation.mainPaths,['docs/unrelated.md']);
 assert.equal(directObservation.fingerprints[0].preparedBlob,directHead);
}
for(const mode of ['merged','wrong-ref','ref-race','main-race','duplicate-pr','scope','review','review-race','wrong-parent','overlap','blob-drift']){
 assert.equal((await interruptedDirectMergePacket(directTask,site,directReader(mode),async()=>directTask,clock)).kind,'blocked',mode);
}
for(const bad of [
 {...directTask,history:[...directTask.history,{event:'worker_operation_refused'}]},
 {...directTask,history:directTask.history.map((e,i)=>i===3?{...e,detail:'Permission denied'}:e)},
 {...directTask,executionClaim:{...directClaim,expiresAt:'2026-12-13T00:00:00Z'}},
 {...directTask,deliveryHandoff:{...directTask.deliveryHandoff,state:'push_pending'}}
]){
 const invalid=bad as SeoTaskRecord;
 assert.equal((await interruptedDirectMergePacket(invalid,site,async()=>{throw Error('must not read Git')},async()=>invalid,clock)).kind,'blocked');
}
assert.equal((await interruptedDirectMergePacket(directTask,site,directReader(),async()=>({...directTask,revision:directTask.revision+1}),clock)).kind,'blocked');
console.log('Interrupted direct merge: exact open-PR observation only, refusal and immutable intent preserved.');

let previewCalls=0;
const preview=await previewInterruptedDirectMerge(directTask,site,directReader(),async()=>directTask,async()=>site,async(t,h,m)=>{
 previewCalls++;
 assert.equal(t,directTask);assert.equal(h,directHead);assert.equal(m,main);return 'fixture isolated combined build';
},clock);
assert.equal(preview.kind,'direct_merge_recovery_preview');assert.equal(previewCalls,1);
if(preview.kind==='direct_merge_recovery_preview')assert.equal(preview.disposition,'explicit_recovery_resolution_required');
const mustNotBuild=async()=>{throw Error('must not build')};
assert.equal((await previewInterruptedDirectMerge(directTask,site,directReader('review'),async()=>directTask,async()=>site,mustNotBuild,clock)).kind,'blocked');
await assert.rejects(previewInterruptedDirectMerge(directTask,site,directReader(),async()=>directTask,async()=>site,async()=>{throw Error('actual build failed')},clock),/actual build failed/);
let changedDuringBuild=false;
assert.equal((await previewInterruptedDirectMerge(directTask,site,directReader(),async()=>changedDuringBuild?{...directTask,revision:directTask.revision+1}:directTask,async()=>site,async()=>{changedDuringBuild=true;return 'fixture';},clock)).kind,'blocked');
assert.equal((await previewInterruptedDirectMerge(directTask,site,directReader(),async()=>directTask,async()=>({...site,status:'paused'}),async()=> 'fixture',clock)).kind,'blocked');
console.log('Interrupted direct merge preview: actual builder invocation, failure and stale receipts rejected; no mutation.');

const qualificationHistory={...directTask,history:directTask.history.map((e,i)=>i===2?{...e,detail:'PR35 exact head, preview build active; require successful build before merge.'}:e)};
assert.equal((await interruptedDirectMergePacket(qualificationHistory,site,directReader(),async()=>qualificationHistory,clock)).kind,'direct_merge_recovery_observation');
for(const detail of ['PR35 exact head, require successful preview before merge.','PR35 exact head; preview build active; require successful build before merge.','PR35 exact head; merge approved.','PR35 exact head; require successful preview before merge. Permission denied.']){
 const invalid={...directTask,history:directTask.history.map((e,i)=>i===2?{...e,detail}:e)};
 assert.equal((await interruptedDirectMergePacket(invalid,site,async()=>{throw Error('must not read Git')},async()=>invalid,clock)).kind,'blocked',detail);
}
console.log('Exact historical Book and qualification preview phrases accepted; unrecorded variants rejected.');

import { reserveNonAppliedRecovery, beginRecoveryWrite, recordRecoveryOutcome, type RecoveryDecision, type BuildEvidence, type MergeReadback } from './seo-direct-recovery-protocol.js';
const recoveryId='seo-books-migration-reading-guides-20261211', recoveryRepo='nomuonji/book-discovery', recoverySite='wiki-book-discovery';
const recoveryHead='52a51dd8e9fb49416cac64054453675f52ad4ce8', recoveryMain='fcf1d9a31bf062b37de723d34e3f309fee219145', recoveryBase='c06a43ea60939624a6e9ab300afd88525479601d';
const recoveryPaths=['src/data/categories/contemporary-fiction.json','src/data/categories/world-fiction.json'];
const recoveryTask={...directTask,id:recoveryId,repo:recoveryRepo,siteId:recoverySite,revision:6,
 gitOperationCheckpoint:{...directTask.gitOperationCheckpoint!,branch:'seo/'+recoveryId,baseSha:recoveryBase,headSha:recoveryHead,paths:recoveryPaths}} as SeoTaskRecord;
const recoveryObs={kind:'direct_merge_recovery_observation' as const,id:recoveryId,repo:recoveryRepo,siteId:recoverySite,revision:6,
 observedAt:new Date(clock).toISOString(),prNumber:35,branch:'seo/'+recoveryId,headSha:recoveryHead,originalBase:recoveryBase,currentMain:recoveryMain,
 mainPaths:['src/lib/data.ts'],fingerprints:recoveryPaths.map(path=>({path,originalBlob:blob,mainBlob:blob,preparedBlob:directHead})),
 expiredClaimAt:directClaim.expiresAt,disposition:'explicit_recovery_resolution_required',limitations:'fixture'};
const recoveryDecision:RecoveryDecision={decisionId:'fixture-authenticated-decision',id:recoveryId,revision:6,prNumber:35,headSha:recoveryHead,currentMain:recoveryMain,action:'resolve_non_applied_then_new_merge'};
const recoveryBuild:BuildEvidence={run:49157863912,job:151219515622,headSha:recoveryHead,currentMain:recoveryMain,result:'passed',htmlCanonicalTargets:2};
const reservation=reserveNonAppliedRecovery(recoveryTask,recoveryObs,recoveryDecision,recoveryBuild,clock,null);
assert.equal(reservation.state,'reserved');assert.deepEqual(reservation.original.checkpoint,recoveryTask.gitOperationCheckpoint);
assert.deepEqual(reservation.original.history,recoveryTask.history);assert.notEqual(reservation.original.history,recoveryTask.history);
for(const bad of [
 {...recoveryTask,revision:7},
 {...recoveryTask,history:[...recoveryTask.history,{event:'worker_operation_refused',detail:'denied'}]},
 {...recoveryTask,deliveryHandoff:{...recoveryTask.deliveryHandoff,state:'push_pending'}},
 {...recoveryTask,executionClaim:{...directClaim,expiresAt:'2026-12-13T00:00:00Z'}}
] as SeoTaskRecord[])assert.throws(()=>reserveNonAppliedRecovery(bad,recoveryObs,recoveryDecision,recoveryBuild,clock,null));
assert.throws(()=>reserveNonAppliedRecovery(recoveryTask,recoveryObs,{...recoveryDecision,decisionId:''},recoveryBuild,clock,null));
assert.throws(()=>reserveNonAppliedRecovery(recoveryTask,recoveryObs,{...recoveryDecision,currentMain:base},recoveryBuild,clock,null));
assert.throws(()=>reserveNonAppliedRecovery(recoveryTask,recoveryObs,recoveryDecision,{...recoveryBuild,job:1},clock,null));
assert.throws(()=>reserveNonAppliedRecovery(recoveryTask,recoveryObs,recoveryDecision,recoveryBuild,clock+120001,null));
assert.throws(()=>reserveNonAppliedRecovery(recoveryTask,recoveryObs,recoveryDecision,recoveryBuild,clock,reservation));
assert.throws(()=>beginRecoveryWrite(reservation,2,recoveryTask,recoveryObs,clock));
assert.throws(()=>beginRecoveryWrite(reservation,1,recoveryTask,{...recoveryObs,currentMain:base},clock));
const consumed=beginRecoveryWrite(reservation,1,recoveryTask,recoveryObs,clock);
assert.equal(consumed.state,'write_started');assert.deepEqual(consumed.original,reservation.original);
assert.throws(()=>beginRecoveryWrite(consumed,2,recoveryTask,recoveryObs,clock));
const mergedCommit='e'.repeat(40);
const readback:MergeReadback={prNumber:35,headSha:recoveryHead,merged:true,commitSha:mergedCommit,parentSha:recoveryMain,actualMain:mergedCommit,
 files:recoveryObs.fingerprints.map(f=>({path:f.path,blob:f.preparedBlob}))};
const merged=recordRecoveryOutcome(consumed,2,readback);
assert.equal(merged.state,'merged_observed');assert.equal(merged.resultCommitSha,mergedCommit);
for(const bad of [null,{...readback,merged:false},{...readback,parentSha:base},{...readback,actualMain:base},{...readback,files:[]},{...readback,files:[...readback.files,{path:'other',blob}]}]){
 const uncertain=recordRecoveryOutcome(consumed,2,bad);
 assert.equal(uncertain.state,'uncertain');assert.equal(uncertain.resultCommitSha,null);
 assert.throws(()=>beginRecoveryWrite(uncertain,3,recoveryTask,recoveryObs,clock));
}
assert.throws(()=>recordRecoveryOutcome(merged,3,readback));
console.log('Dormant direct recovery protocol: exact scope/decision/build, old receipt preservation, one-use reservation and ambiguous merge fail closed.');

import { reserveRecoveryCommit, consumeRecoveryCommit, observeRecoveryCommit, ordinaryRecoveryMutationBlocked,
 type TaskSnapshot, type RecoveryCommit } from './seo-direct-recovery-store.js';
const taskDoc='projects/fixture/databases/(default)/documents/seoTasks/'+recoveryId;
let persisted:TaskSnapshot={name:taskDoc,updateTime:new Date(clock-1000).toISOString(),task:structuredClone(recoveryTask)};
function applyRecoveryFixture(c:RecoveryCommit,time:number) {
 // Model Firestore atomic compare-and-swap, not a live storage connection.
 if(c.write.currentDocument.updateTime!==persisted.updateTime||c.write.update.name!==persisted.name)throw Error('CAS conflict');
 assert.deepEqual(c.write.updateMask.fieldPaths.sort(),['directRecovery','revision','updatedAt']);
 assert.equal(c.next.revision,persisted.task.revision+1);
 assert.deepEqual(c.next.gitOperationCheckpoint,persisted.task.gitOperationCheckpoint);
 assert.deepEqual(c.next.history,persisted.task.history);
 assert.deepEqual(c.next.deliveryHandoff,persisted.task.deliveryHandoff);
 assert.deepEqual(c.next.executionClaim,persisted.task.executionClaim);
 persisted={name:taskDoc,updateTime:new Date(time).toISOString(),task:structuredClone(c.next)};
}
assert.equal(ordinaryRecoveryMutationBlocked(persisted.task),false);
const p1=reserveRecoveryCommit(persisted,recoveryObs,recoveryDecision,recoveryBuild,clock);
const p2=reserveRecoveryCommit(persisted,recoveryObs,recoveryDecision,recoveryBuild,clock);
applyRecoveryFixture(p1,clock);
assert.throws(()=>applyRecoveryFixture(p2,clock+1),/CAS conflict/);
assert.equal(ordinaryRecoveryMutationBlocked(persisted.task),true);
assert.throws(()=>reserveRecoveryCommit(persisted,recoveryObs,recoveryDecision,recoveryBuild,clock+1));
const ready=structuredClone(persisted);
const p3=consumeRecoveryCommit(ready,1,recoveryObs,clock+1);
const p4=consumeRecoveryCommit(ready,1,recoveryObs,clock+1);
applyRecoveryFixture(p3,clock+1);
assert.throws(()=>applyRecoveryFixture(p4,clock+2),/CAS conflict/);
assert.throws(()=>consumeRecoveryCommit(persisted,2,recoveryObs,clock+2));
assert.throws(()=>observeRecoveryCommit({...persisted,task:{...persisted.task,revision:99}},2,readback,clock+2));
assert.throws(()=>observeRecoveryCommit({...persisted,task:{...persisted.task,history:[...persisted.task.history,{event:'worker_operation_refused'}]} as SeoTaskRecord},2,readback,clock+2));
assert.throws(()=>reserveRecoveryCommit({...ready,name:'projects/fixture/databases/(default)/documents/seoTasks/other'},recoveryObs,recoveryDecision,recoveryBuild,clock+2));
const unknown=observeRecoveryCommit(persisted,2,null,clock+2);
applyRecoveryFixture(unknown,clock+2);
assert.equal(persisted.task.directRecovery?.state,'uncertain');
assert.equal(persisted.task.status,'in_progress');
assert.throws(()=>consumeRecoveryCommit(persisted,3,recoveryObs,clock+3));
assert.throws(()=>observeRecoveryCommit(persisted,3,readback,clock+3));
assert.equal(ordinaryRecoveryMutationBlocked(persisted.task),true);
console.log('Dormant same-document CAS write plans: racing reserve/consume blocked; original receipts retained; ambiguous result never completes or retries.');

import { assertNoOrdinaryRecoveryMutation } from '../packages/commands/src/seo-direct-recovery-guard.js';
assert.doesNotThrow(()=>assertNoOrdinaryRecoveryMutation({}));
assert.doesNotThrow(()=>assertNoOrdinaryRecoveryMutation({directRecovery:null}));
for(const directRecovery of [p1.next.directRecovery,p3.next.directRecovery,unknown.next.directRecovery,{},false,'unexpected']){
 assert.throws(()=>assertNoOrdinaryRecoveryMutation({directRecovery}),/ordinary mutation is blocked/);
}
console.log('Ordinary recovery guard rejects reserved, consumed, uncertain and malformed records.');

for(const invalid of [null,undefined,42,'bad',[]])assert.throws(()=>assertNoOrdinaryRecoveryMutation(invalid),/ordinary mutation is blocked/);
assert.doesNotThrow(()=>assertNoOrdinaryRecoveryMutation({id:'ordinary-task'}));
