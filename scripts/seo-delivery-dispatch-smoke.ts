import {selectDeliverySite} from './seo-delivery-site-selection.js';
import './seo-direct-receipt-plan-smoke.mjs';
import { readWrittenPreparedRef } from './seo-prepared-ref-readback.js';
import assert from 'node:assert/strict';
import { centralCheckpointAdmissionError, centralHandoffAdmissionError, preparedRefWriteRequest } from '../packages/commands/src/seo-handoff-admission.js';
import { preparedHandoffErrorAmendment } from '../packages/commands/src/seo-delivery-error.js';
import type { SeoTaskRecord, SeoTaskDeliveryHandoff } from '../packages/db/src/site-operations-schema.js';
import { dispatchSeoDelivery } from '../packages/commands/src/seo-delivery-dispatch.js';

const prior = process.env.SEO_DELIVERY_DISPATCH_TOKEN;
const originalFetch = globalThis.fetch;
try {
  delete process.env.SEO_DELIVERY_DISPATCH_TOKEN;
  globalThis.fetch = (async () => { throw Error('No request expected without token'); }) as typeof fetch;
  await dispatchSeoDelivery('task_1', 2);

  process.env.SEO_DELIVERY_DISPATCH_TOKEN = 'test-secret';
  let calls = 0;
  globalThis.fetch = (async (url, init) => {
    calls += 1;
    assert.equal(url, 'https://api.github.com/repos/nomuonji/keywords/dispatches');
    assert.equal(init?.method, 'POST');
    assert.deepEqual(JSON.parse(String(init?.body)), {
      event_type: 'seo_push_pending',
      client_payload: { task_id: 'task_1', revision: 2 }
    });
    return { status: 204 } as Response;
  }) as typeof fetch;
  await dispatchSeoDelivery('task_1', 2);
  assert.equal(calls, 1);

  globalThis.fetch = (async () => ({ status: 503 }) as Response) as typeof fetch;
  await dispatchSeoDelivery('task_1', 3); // durable save remains authoritative
  assert.rejects(dispatchSeoDelivery('bad/task', 4), /Invalid SEO delivery/);
} finally {
  globalThis.fetch = originalFetch;
  if (prior === undefined) delete process.env.SEO_DELIVERY_DISPATCH_TOKEN;
  else process.env.SEO_DELIVERY_DISPATCH_TOKEN = prior;
}
console.log('SEO delivery dispatch smoke passed');

const stamp='2026-12-11T00:00:00.000Z';
const h: SeoTaskDeliveryHandoff = { state:'push_pending', branch:'seo/fixture-scope',
  headSha:'a'.repeat(40), baseSha:'b'.repeat(40), validationSummary:'Action-Ref-Handoff: v1\nExact source checked',
  handedOffAt:stamp, updatedAt:stamp, prNumber:null, prUrl:null, lastError:'' };
const current = { id:'fixture-scope', status:'in_progress', gitOperationCheckpointRequired:true,
  executionClaim:{runId:'fixture-run',actor:'chatgpt_seo_worker',claimedAt:stamp,heartbeatAt:stamp,expiresAt:stamp},
  deliveryHandoff:h, gitOperationCheckpoint:{phase:'handed_off', transport:'prepared', runId:'fixture-run',
    branch:h.branch,headSha:h.headSha,baseSha:h.baseSha, paths:['package.json'],detail:'exact receipt',updatedAt:stamp}
} as SeoTaskRecord;
const detail='Unsafe prepared commit fixture-scope: Changed path requires an independent authorized review: package.json';
const event={actor:'seo_delivery_controller',event:'delivery_controller_error',detail};
const errorOnly={...h,lastError:detail};
const check=(next:SeoTaskDeliveryHandoff, record=current, claim='fixture-run', entry=event, other=false)=>
  preparedHandoffErrorAmendment(record,next,claim,entry,other);
assert.equal(check(errorOnly),true,'terminal error can be recorded without replaying Git checkpoint');
for(const bad of [
  {...errorOnly,state:'ci_failed'}, {...errorOnly,state:'branch_ready'},
  {...errorOnly,headSha:'c'.repeat(40)}, {...errorOnly,baseSha:'c'.repeat(40)},
  {...errorOnly,branch:'seo/another-task'}, {...errorOnly,validationSummary:'different receipt'},
  {...errorOnly,handedOffAt:null}, {...errorOnly,prNumber:1}, {...errorOnly,prUrl:'https://example.com/pr/1'},
  {...errorOnly,lastError:''}
] as SeoTaskDeliveryHandoff[]) assert.equal(check(bad),false);
assert.equal(check(errorOnly,{...current,gitOperationCheckpoint:null}),false);
assert.equal(check(errorOnly,{...current,gitOperationCheckpoint:{...current.gitOperationCheckpoint!,phase:'review_required'}}),false);
assert.equal(check(errorOnly,{...current,gitOperationCheckpoint:{...current.gitOperationCheckpoint!,headSha:'c'.repeat(40)}}),false);
assert.equal(check(errorOnly,{...current,deliveryHandoff:{...h,lastError:'existing denial'}}),false);
assert.equal(check(errorOnly,current,'wrong-run'),false);
assert.equal(check(errorOnly,current,'fixture-run',{...event,actor:'seo_worker'}),false);
assert.equal(check(errorOnly,current,'fixture-run',{...event,detail:'unrelated'}),false);
assert.equal(check(errorOnly,current,'fixture-run',event,true),false);
console.log('Prepared terminal error amendment: record exact failure; never change state, receipt, scope, claim or clear denial');

const exactBase='a'.repeat(40),exactHead='b'.repeat(40),otherHead='c'.repeat(40);
const branch='seo/atomic-ref';
assert.deepEqual(preparedRefWriteRequest(branch,null,exactBase,exactHead), { path:'/git/refs',method:'POST',body:{ref:'refs/heads/'+branch,sha:exactHead} }, 'A new branch must be created directly at the verified commit, not its base');
assert.deepEqual(preparedRefWriteRequest(branch,exactBase,exactBase,exactHead), {path:'/git/refs/heads/seo%2Fatomic-ref',method:'PATCH',body:{sha:exactHead,force:false}});
assert.equal(preparedRefWriteRequest(branch,exactHead,exactBase,exactHead),null);
assert.throws(()=>preparedRefWriteRequest(branch,otherHead,exactBase,exactHead),/Concurrent/);
assert.throws(()=>preparedRefWriteRequest(branch,null,exactBase,exactBase),/Invalid exact/);
assert.throws(()=>preparedRefWriteRequest('main',null,exactBase,exactHead),/Invalid exact/);
const admission = {phase:'started',baseSha:exactBase,headSha:null,paths:['docs/article.md'],detail:'central'};
assert.match(centralCheckpointAdmissionError(admission,'legacy-worker')!,/canonical/);
assert.equal(centralCheckpointAdmissionError(admission,'seo_worker'),null);
assert.equal(centralCheckpointAdmissionError({...admission,detail:'Direct-Repo-Batch: v1\nsource verified'},'direct-runner'),null);
const verified = {...admission,transport:'verified_branch',headSha:exactHead};
const handoff = {validationSummary:'Action-Branch-Handoff: v1\nVerified branch',lastError:''};
assert.match(centralHandoffAdmissionError(verified,handoff,'seo_worker')!,/structured receipt/);
assert.match(centralHandoffAdmissionError(verified,handoff,'seo_worker',{actor:'chatgpt_seo_worker',event:'delivery_branch_push_pending'})!,/structured receipt/);
assert.equal(centralHandoffAdmissionError(verified,handoff,'seo_worker',{actor:'seo_worker',event:'delivery_branch_push_pending'}),null);
assert.match(centralHandoffAdmissionError(verified,{...handoff,lastError:'unresolved'},'seo_worker',{actor:'seo_worker',event:'delivery_branch_push_pending'})!,/unresolved error/);
console.log('Early handoff admission and atomic exact-head ref creation regressions passed');

const readbackExpected='b'.repeat(40), readbackMissing=()=>Error('GitHub 404 Not Found: Not Found');
let readbackReads=0, readbackDelays:number[]=[];
const readbackSleep=async (ms:number)=>{readbackDelays.push(ms);};
assert.equal(await readWrittenPreparedRef(async()=>{if(++readbackReads===1)throw readbackMissing();return readbackExpected;},readbackExpected,readbackSleep),readbackExpected);
assert.equal(readbackReads,2);assert.deepEqual(readbackDelays,[250]);
readbackReads=0;readbackDelays=[];
await assert.rejects(readWrittenPreparedRef(async()=>{readbackReads++;throw readbackMissing();},readbackExpected,readbackSleep),/GitHub 404/);
assert.equal(readbackReads,4);assert.deepEqual(readbackDelays,[250,750,1500]);
readbackReads=0;readbackDelays=[];
await assert.rejects(readWrittenPreparedRef(async()=>{readbackReads++;throw Error('GitHub 403 Forbidden: Forbidden');},readbackExpected,readbackSleep),/403/);
assert.equal(readbackReads,1);assert.deepEqual(readbackDelays,[]);
readbackReads=0;
await assert.rejects(readWrittenPreparedRef(async()=>{readbackReads++;return 'c'.repeat(40);},readbackExpected,readbackSleep),/mismatch/);
assert.equal(readbackReads,1);assert.deepEqual(readbackDelays,[]);
console.log('Prepared ref post-write readback: bounded 404 recovery, persistent 404, 403 and concurrent SHA fail closed');

const siteFixture={id:'s',status:'active',repository:'org/repo'};
const wakeFixture={id:'pending-1',repo:siteFixture.repository,siteId:'s',status:'in_progress',history:[],deliveryHandoff:{state:'push_pending',lastError:'',validationSummary:'Action-Ref-Handoff: v1\nobserved'}};
const errMsg='Invalid prepared commit pending-1';
const oldLookup=(t:typeof wakeFixture,lane:'exact'|'sweep')=>lane==='exact'||(t.status==='in_progress'&&['push_pending','branch_ready','pr_open'].includes(t.deliveryHandoff.state))?1:0;
for(const row of [
  {state:'completed',handoff:'merged',kind:'ineligible',reads:0,oldExact:1,oldSweep:0},
  {state:'cancelled',handoff:'branch_ready',kind:'ineligible',reads:0,oldExact:1,oldSweep:0},
  {state:'in_progress',handoff:'none',kind:'ineligible',reads:0,oldExact:1,oldSweep:0},
  {state:'in_progress',handoff:'push_pending',kind:'eligible',reads:1,oldExact:1,oldSweep:1},
  {state:'in_progress',handoff:'branch_ready',kind:'eligible',reads:1,oldExact:1,oldSweep:1},
  {state:'in_progress',handoff:'pr_open',kind:'eligible',reads:1,oldExact:1,oldSweep:1},
  {state:'in_progress',handoff:'push_pending',err:'ordinary unresolved error',kind:'unresolved_prepared_error',reads:0,oldExact:1,oldSweep:1}
]){
  const t={...wakeFixture,status:row.state,deliveryHandoff:{...wakeFixture.deliveryHandoff,state:row.handoff,lastError:row.err??''}};
  let reads=0;
  const gate=await selectDeliverySite(t as unknown as SeoTaskRecord,async id=>{reads++;assert.equal(id,siteFixture.id);return siteFixture});
  assert.equal(gate.kind,row.kind);assert.equal(reads,row.reads);assert.equal(oldLookup(t,'exact'),row.oldExact);assert.equal(oldLookup(t,'sweep'),row.oldSweep);
}
const probe={...wakeFixture,history:[{actor:'seo_delivery_controller',event:'delivery_controller_error',detail:errMsg}],deliveryHandoff:{...wakeFixture.deliveryHandoff,lastError:errMsg}};
let probeReads=0;
assert.equal((await selectDeliverySite(probe as unknown as SeoTaskRecord,async()=>{probeReads++;return siteFixture})).kind,'eligible');assert.equal(probeReads,1);
for(const h of [{...wakeFixture.deliveryHandoff,lastError:'old error',state:'pr_open'},{...wakeFixture.deliveryHandoff,lastError:'old error',validationSummary:'legacy'}]){
  let n=0;assert.equal((await selectDeliverySite({...wakeFixture,deliveryHandoff:h} as unknown as SeoTaskRecord,async()=>{n++;return siteFixture})).kind,'eligible');assert.equal(n,1);
}
for(const wrong of [{...siteFixture,status:'inactive'},{...siteFixture,repository:'another/repo'},{...siteFixture,id:'other'}]){
  assert.equal((await selectDeliverySite(wakeFixture as unknown as SeoTaskRecord,async()=>wrong)).kind,'unmapped');
}
const quotaError=Object.assign(Error('rate limited'),{status:429});
await assert.rejects(selectDeliverySite(wakeFixture as unknown as SeoTaskRecord,async()=>{throw quotaError}),e=>e===quotaError);
console.log('Exact wake/sweep: stale and ordinary unresolved reads skipped; eligible and diagnostic live reads, site mapping and 429 preserved.');
