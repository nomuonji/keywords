import assert from 'node:assert/strict';
import { interruptedRetirementPacket } from './seo-interrupted-recovery.js';
import type { SeoTaskRecord } from '../packages/db/src/site-operations-schema.js';
const clock=Date.parse('2026-12-12T00:00:00Z'),base='a'.repeat(40),main='b'.repeat(40),blob='c'.repeat(40);
const task={id:'fixture',revision:5,repo:'nomuonji/site',siteId:'site',status:'in_progress',history:[{event:'ready'},{event:'worker_claimed'},{event:'git_checkpoint_started'},{event:'worker_reclaimed_checkpoint_review_required'},{event:'recovery_readonly_diagnosis'}],executionClaim:{expiresAt:'2026-10-26T00:00:00Z'},gitOperationCheckpoint:{phase:'started',transport:'prepared',headSha:null,baseSha:base,branch:'seo/fixture',paths:['src/page.tsx'],updatedAt:'2026-10-22T00:00:00Z',runId:'old-worker'},deliveryHandoff:{state:'none',validationSummary:'',lastError:''}} as unknown as SeoTaskRecord;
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
 assert.equal(packet.disposition,'independent_manager_or_owner_decision_required');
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
console.log('Interrupted recovery packets are read-only, exact-revision observations; active claims, stale/refused operations, remote refs/PRs, changed blobs and uncertain evidence cannot authorize retirement.');
