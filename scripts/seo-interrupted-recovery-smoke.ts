import assert from 'node:assert/strict';
import { interruptedRetirementPacket, retireInterruptedStart } from './seo-interrupted-recovery.js';
import type { SeoTaskRecord } from '../packages/db/src/site-operations-schema.js';
const clock=Date.parse('2026-12-12T00:00:00Z'),base='a'.repeat(40),main='b'.repeat(40),blob='c'.repeat(40);
const task={id:'fixture',revision:5,repo:'nomuonji/site',siteId:'site',status:'in_progress',history:[{event:'ready'},{event:'worker_claimed',detail:'Claimed execution with ephemeral run old-worker; lease expires yesterday.'},{event:'git_checkpoint_started'},{event:'worker_reclaimed_checkpoint_review_required'},{event:'recovery_readonly_diagnosis'}],executionClaim:{expiresAt:'2026-10-26T00:00:00Z'},gitOperationCheckpoint:{phase:'started',transport:'prepared',headSha:null,baseSha:base,branch:'seo/fixture',paths:['src/page.tsx'],updatedAt:'2026-10-22T00:00:00Z',runId:'old-worker'},deliveryHandoff:{state:'none',validationSummary:'',lastError:''}} as unknown as SeoTaskRecord;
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
