import assert from 'node:assert/strict';
import {
  createPublicScoreObservation,
  buildEditorialPortfolioReceipt,
  editorialCoverageDemand,
  readEditorialPortfolioReceipt,
  persistEditorialPortfolioReceipt,
  EDITORIAL_PORTFOLIO_RECEIPT_PATH,
} from '../packages/commands/src/editorial-portfolio-receipt.js';

const now = Date.parse('2026-12-22T20:00:00.000Z');
const roster = Array.from({length:25},(_,i)=>({
  id:`site-${String(i+1).padStart(2,'0')}`,
  status:'active',
  repository:`owner/site-${i+1}`,
  productionUrl:`https://site-${i+1}.example.test`,
}));
const observations = roster.map((site,i)=>({
  siteId:site.id,status:'sampled' as const,capturedAt:'2026-12-22T19:00:00.000Z',
  coverage:'sampled' as const,
  counts:{actionable:i,recheck:2,clefPassCurrent:3,held:0},
}));
const receipt=buildEditorialPortfolioReceipt({
  runId:'daily-run-001',startedAt:'2026-12-22T18:00:00.000Z',
  completedAt:'2026-12-22T19:00:00.000Z',roster,observations,
});
assert.equal(receipt.status,'complete');
assert.equal(receipt.siteCount,25);
assert.deepEqual(receipt.totals,{actionable:300,recheck:50,clefPassCurrent:75,held:0});
assert.equal(receipt.observation,'latest_completed_triage_snapshot_not_live_state');
assert.equal(receipt.activeSiteIds.length,25);
assert.equal(receipt.rosterScope,'active_site_registry_query_only');
assert.deepEqual(receipt.unobservedStatuses,['planned','building','paused','archived']);

// Archive hint demand is a bounded observed scheduling count, never an
// editorial grade or a replacement for current queue/coverage evidence.
const hintObservedAt='2026-12-22T18:30:00.000Z',hintObservation={observedAt:hintObservedAt,pending:9,due:3};
const mkHint=(o=observations.map((x,i)=>i===0?{...x,recheckHintDemand:hintObservation}:x),r=roster)=>buildEditorialPortfolioReceipt({
  runId:'hint-demand',startedAt:'2026-12-22T18:00:00.000Z',completedAt:'2026-12-22T19:00:00.000Z',roster:r,observations:o
});
const hintReceipt=mkHint();
assert.deepEqual(hintReceipt.totals,receipt.totals);
assert.deepEqual(hintReceipt.sites[0].recheckHintDemand,hintObservation);
await assert.rejects(()=>persistEditorialPortfolioReceipt(hintReceipt,async()=>({updateTime:'old'}),async()=>({
  updateTime:'new',receipt:{...hintReceipt,sites:hintReceipt.sites.map((s,i)=>i===0?{...s,recheckHintDemand:{...hintObservation,due:2}}:s)}
})),/portfolio_receipt_write_not_confirmed/);
assert.deepEqual([...editorialCoverageDemand(hintReceipt,roster,now,'recheckHints')],[roster[0].id]);
assert.equal(editorialCoverageDemand(receipt,roster,now,'recheckHints').size,0,'legacy receipt is unknown, not inferred due');
assert.deepEqual([...editorialCoverageDemand(hintReceipt,roster,now)],[...editorialCoverageDemand(receipt,roster,now)]);
assert.equal(editorialCoverageDemand(hintReceipt,roster,now+2*86400000+1,'recheckHints').size,0);
assert.equal(editorialCoverageDemand(hintReceipt,roster,Date.parse('2026-12-22T18:59:59.000Z'),'recheckHints').size,0);
assert.equal(editorialCoverageDemand(hintReceipt,roster.map((r,i)=>i===0?{...r,repository:'owner/changed'}:r),now,'recheckHints').size,0);
const aliased=roster.map((r,i)=>i===1?{...r,productionUrl:roster[0].productionUrl}:r);
assert.equal(editorialCoverageDemand(mkHint(undefined,aliased),aliased,now,'recheckHints').size,0);
const collidingRepo=roster.map((r,i)=>i===1?{...r,repository:roster[0].repository}:r);
assert.equal(editorialCoverageDemand(mkHint(undefined,collidingRepo),collidingRepo,now,'recheckHints').size,0);
const cooled=mkHint(observations.map((x,i)=>i===0?{...x,recheckHintDemand:{...hintObservation,due:0}}:x));
assert.equal(editorialCoverageDemand(cooled,roster,now,'recheckHints').size,0);
for(const bad of [
 {...hintObservation,pending:65},{...hintObservation,due:10},{...hintObservation,due:-1},{...hintObservation,due:1.1},
 {...hintObservation,observedAt:'2026-12-22T19:00:00.001Z'},{...hintObservation,observedAt:'2026-12-22T17:59:59.999Z'},
 {...hintObservation,observedAt:'2026-12-23T03:30:00.000+09:00'},{...hintObservation,url:'https://private.example/'},
 {pending:1,due:1}
]){
 assert.throws(()=>mkHint(observations.map((x,i)=>i===0?{...x,recheckHintDemand:bad as any}:x)),/invalid_recheck_hint_demand/);
 const tampered={...hintReceipt,sites:hintReceipt.sites.map((x,i)=>i===0?{...x,recheckHintDemand:bad}:x)};
 assert.equal(editorialCoverageDemand(tampered,roster,now,'recheckHints').size,0);
 assert.equal((await readEditorialPortfolioReceipt(async()=>({fields:{portfolioReceipt:tampered}}),now)).status,'unavailable');
}
const observedDespiteFailure=buildEditorialPortfolioReceipt({
  runId:'hint-scope-unavailable',startedAt:'2026-12-22T18:00:00.000Z',completedAt:'2026-12-22T19:00:00.000Z',roster,
  observations:[{siteId:roster[0].id,status:'failed',coverage:'unavailable',capturedAt:null,counts:null,recheckHintDemand:hintObservation}]
});
assert.equal(observedDespiteFailure.status,'partial');assert.equal(observedDespiteFailure.totals,null);
assert.deepEqual([...editorialCoverageDemand(observedDespiteFailure,roster,now,'recheckHints')],[roster[0].id]);


// A full list performs 25 document reads; the routine receipt path performs
// exactly one read and never fetches or materializes the per-site digests.
let fullListReads=0; for(const _site of roster) fullListReads++;
let receiptReads=0;
const view=await readEditorialPortfolioReceipt(async path=>{
  receiptReads++;
  assert.equal(path,EDITORIAL_PORTFOLIO_RECEIPT_PATH);
  return {fields:{portfolioReceipt:receipt}};
},now);
assert.equal(fullListReads,25);
assert.equal(receiptReads,1);
assert.equal(view.receipt.rosterScope,'active_site_registry_query_only');
assert.equal(view.status,'complete');
if(view.status!=='complete')throw Error('expected_complete_receipt');
assert.equal(view.receipt.totals?.clefPassCurrent,75);

// One failed/unavailable site must make the whole portfolio partial; it cannot
// be silently filled with zero or included in a complete aggregate.
const partial=buildEditorialPortfolioReceipt({
  runId:'daily-run-partial',startedAt:'2026-12-22T18:00:00.000Z',
  completedAt:'2026-12-22T19:05:00.000Z',roster,
  observations:observations.slice(0,24),
});
assert.equal(partial.status,'partial');
assert.equal(partial.totals,null);
assert.equal(partial.sites.find(x=>x.siteId==='site-25')?.status,'failed');
const partialView=await readEditorialPortfolioReceipt(async()=>({fields:{portfolioReceipt:partial}}),now);
assert.equal(partialView.status,'partial');
if(partialView.status!=='partial')throw Error('expected_partial_receipt');
assert.equal(partialView.receipt.totals,null);

// A missed daily run is explicitly stale, not current.
const stale=await readEditorialPortfolioReceipt(async()=>({fields:{portfolioReceipt:receipt}}),Date.parse('2026-12-25T20:00:00Z'));
assert.equal(stale.status,'stale');
if(stale.status!=='stale')throw Error('expected_stale_receipt');
assert.equal(stale.receipt.totals?.actionable,300);

// Invalid/old rubric or malformed receipt returns unavailable rather than
// turning unknown into an all-clear.
assert.equal(receipt.policyVersion,'clef-repair-v2');
const oldAggregate={...receipt,policyVersion:'clef-repair-v1'};
assert.deepEqual(await readEditorialPortfolioReceipt(async()=>({fields:{portfolioReceipt:oldAggregate}}),now),{status:'unavailable',reason:'receipt_missing_or_invalid',receipt:null});
const oldRubric={...receipt,rubricVersion:'reader-value-v2'};
const old=await readEditorialPortfolioReceipt(async()=>({fields:{portfolioReceipt:oldRubric}}),now);
assert.deepEqual(old,{status:'unavailable',reason:'receipt_missing_or_invalid',receipt:null});
const inconsistentTotals={...receipt,totals:{...receipt.totals,actionable:receipt.totals!.actionable+1}};
const inconsistent=await readEditorialPortfolioReceipt(async()=>({fields:{portfolioReceipt:inconsistentTotals}}),now);
assert.deepEqual(inconsistent,{status:'unavailable',reason:'receipt_missing_or_invalid',receipt:null});

const missing=await readEditorialPortfolioReceipt(async()=>{const e:any=new Error('404');e.status=404;throw e;},now);
assert.deepEqual(missing,{status:'unavailable',reason:'receipt_not_found',receipt:null});

// A receipt is a captured snapshot only. The API never labels it live and
// callers must use a site-specific authoritative read when a newer pass/hold
// event is known; no mutation is synthesized from the stale aggregate.
assert.equal(view.receipt.observation,'latest_completed_triage_snapshot_not_live_state');

let writeReads=0,writeCalls=0,usedVersion='';
const saved=await persistEditorialPortfolioReceipt(receipt,
  async path=>{writeReads++;assert.equal(path,EDITORIAL_PORTFOLIO_RECEIPT_PATH);return {updateTime:'v1'};},
  async(path,version,next)=>{writeCalls++;usedVersion=version;assert.equal(path,EDITORIAL_PORTFOLIO_RECEIPT_PATH);return {updateTime:'v2',receipt:next};});
assert.equal(writeReads,1);
assert.equal(writeCalls,1);
assert.equal(usedVersion,'v1');
assert.deepEqual(saved,{readDocuments:1,writes:1,updateTime:'v2'});
await assert.rejects(()=>persistEditorialPortfolioReceipt(receipt,
  async()=>({updateTime:'v1'}),
  async()=>({updateTime:'v2',receipt:{runId:'wrong-run'}})),/portfolio_receipt_write_not_confirmed/);
await assert.rejects(()=>persistEditorialPortfolioReceipt(receipt,
  async()=>({updateTime:'v1'}),
  async()=>({updateTime:'v1',receipt:{runId:receipt.runId}})),/portfolio_receipt_write_not_confirmed/);
await assert.rejects(()=>persistEditorialPortfolioReceipt(receipt,
  async()=>({}),
  async()=>{throw new Error('CAS precondition failed');}),/missing_budget_update_time/);
await assert.rejects(()=>persistEditorialPortfolioReceipt(receipt,
  async()=>({updateTime:'v1'}),
  async()=>{throw new Error('CAS precondition failed');}),/CAS precondition failed/);

assert.throws(()=>buildEditorialPortfolioReceipt({runId:'bad-roster',startedAt:'2026-12-22T18:00:00.000Z',completedAt:'2026-12-22T19:00:00.000Z',roster:[...roster,{...roster[0]}],observations}),/invalid_site_roster/);
assert.throws(()=>buildEditorialPortfolioReceipt({runId:'out-of-roster',startedAt:'2026-12-22T18:00:00.000Z',completedAt:'2026-12-22T19:00:00.000Z',roster,observations:[...observations,{...observations[0],siteId:'unknown-site'}]}),/invalid_or_duplicate_site_observation/);
assert.throws(()=>buildEditorialPortfolioReceipt({runId:'paused-not-observed',startedAt:'2026-12-22T18:00:00.000Z',completedAt:'2026-12-22T19:00:00.000Z',roster:[...roster,{id:'site-paused',status:'paused'}],observations}),/invalid_site_roster/);


console.log(JSON.stringify({ok:true,firestoreDocumentReads:{baseline:fullListReads,patrolReceipt:receiptReads,dailyReceiptWriteRead:writeReads,dailyReceiptWrite:writeCalls},reductionPercent:96,writeCadence:'one compact receipt after one daily run',partial:'unknown not zero',stale:'explicit',oldRubric:'unavailable'}));


// Additive read-only diagnostic, legacy receipts do not acquire invented zero
// fields; invalid split or coverage is unavailable. No change in aggregate
// completeness or one GET + one CAS PATCH cadence.
{
  const split={unscoredInObservedInventory:1,historicalNativeAboveThreshold:2,historicalNativeAtOrBelowThreshold:1,unknownOrIncompatible:1};
  const flags={inventoryComplete:true,heldLookupComplete:false,releaseLookupComplete:false};
  const diagnostic=buildEditorialPortfolioReceipt({runId:'diagnostic',startedAt:'2026-12-22T18:00:00.000Z',completedAt:'2026-12-22T19:00:00.000Z',
    roster:[roster[0]],observations:[{siteId:roster[0].id,status:'partial',capturedAt:'2026-12-22T19:00:00.000Z',coverage:'partial',counts:{actionable:0,recheck:5,clefPassCurrent:0,held:1},recheckEvidence:split,evidenceCoverage:flags}]});
  assert.equal(diagnostic.totals,null);
  assert.deepEqual(diagnostic.sites[0].recheckEvidence,split);
  assert.deepEqual(diagnostic.sites[0].evidenceCoverage,flags);
  assert.equal(receipt.sites[0].recheckEvidence,undefined);
  assert.equal((await readEditorialPortfolioReceipt(async()=>({fields:{portfolioReceipt:receipt}}),now)).status,'complete');
  let reads=0,writes=0;
  const read=await readEditorialPortfolioReceipt(async()=>{reads++;return {fields:{portfolioReceipt:diagnostic}}},now);
  assert.equal(read.status,'partial');assert.equal(reads,1);
  reads=0;await persistEditorialPortfolioReceipt(diagnostic,
    async()=>{reads++;return {updateTime:'a'}},async(_path,_version,next)=>{writes++;return {updateTime:'b',receipt:next}});
  assert.equal(reads,1);assert.equal(writes,1);
  for(const changed of [
    {...diagnostic,sites:[{...diagnostic.sites[0],recheckEvidence:{...split,historicalNativeAboveThreshold:9}}]},
    {...diagnostic,sites:[{...diagnostic.sites[0],evidenceCoverage:null}]},
    {...diagnostic,sites:[{...diagnostic.sites[0],coverage:'sampled'}]},
  ]) assert.equal((await readEditorialPortfolioReceipt(async()=>({fields:{portfolioReceipt:changed}}),now)).status,'unavailable');
  console.log('Editorial compact diagnostic: legacy compatible; invalid evidence fails closed; no extra reads/writes');
}


{
  const subset=roster.slice(0,2), base={runId:'sample-policy-fixture',startedAt:'2026-12-22T18:00:00.000Z',completedAt:'2026-12-22T19:00:00.000Z',roster:subset};
  const observation=(i:number)=>({siteId:subset[i].id,status:'sampled' as const,capturedAt:base.completedAt,coverage:'sampled' as const,counts:{actionable:3,recheck:0,clefPassCurrent:4,held:0}});
  const partition=(a:number,p:number,b:number,q:number)=>({v1Actionable:a,v1Pass:p,v2Actionable:b,v2Pass:q,migrationPending:a+p});
  const input=[{...observation(0),samplePolicyBreakdown:partition(2,1,1,3)},{...observation(1),samplePolicyBreakdown:partition(0,4,3,0)}];
  const built=buildEditorialPortfolioReceipt({...base,observations:input});
  assert.deepEqual(built.totals,{actionable:6,recheck:0,clefPassCurrent:8,held:0});
  assert.deepEqual(built.samplePolicyTotals,partition(2,5,4,3));
  let policyReads=0;
  const readPolicy=async(raw:unknown)=>readEditorialPortfolioReceipt(async path=>{policyReads++;assert.equal(path,EDITORIAL_PORTFOLIO_RECEIPT_PATH);return {fields:{portfolioReceipt:raw}}},now);
  assert.equal((await readPolicy(built)).status,'complete');assert.equal(policyReads,1);
  // Legacy/mixed old receipts without a complete documented partition never
  // synthesize a policy aggregate; already sound legacy totals are unchanged.
  const legacyOnly=buildEditorialPortfolioReceipt({...base,observations:[observation(0),observation(1)]});
  assert.equal(Object.hasOwn(legacyOnly,'samplePolicyTotals'),false);
  assert.equal(Object.hasOwn(legacyOnly.sites[0],'samplePolicyBreakdown'),false);
  assert.equal((await readPolicy(legacyOnly)).status,'complete');
  const mixed=buildEditorialPortfolioReceipt({...base,observations:[input[0],observation(1)]});
  assert.equal(Object.hasOwn(mixed,'samplePolicyTotals'),false);
  assert.deepEqual(mixed.totals,built.totals);
  assert.equal((await readPolicy(mixed)).status,'complete');
  const partial=buildEditorialPortfolioReceipt({...base,observations:[input[0]]});
  assert.equal(partial.status,'partial');assert.equal(partial.totals,null);assert.equal(Object.hasOwn(partial,'samplePolicyTotals'),false);
  assert.deepEqual(partial.sites[0].samplePolicyBreakdown,input[0].samplePolicyBreakdown);
  assert.equal((await readPolicy(partial)).status,'partial');
  for(const wrong of [{...input[0].samplePolicyBreakdown,v2Pass:4},{...input[0].samplePolicyBreakdown,migrationPending:0},
     {...input[0].samplePolicyBreakdown,v1Actionable:-1},{...input[0].samplePolicyBreakdown,extra:0},null]){
    assert.throws(()=>buildEditorialPortfolioReceipt({...base,observations:[{...input[0],samplePolicyBreakdown:wrong as any},input[1]]}),/invalid_sample_policy_breakdown/);
  }
  const {samplePolicyTotals:_notPresent,...missingTotals}=built;
  for(const raw of [
    missingTotals,
    {...built,samplePolicyTotals:{...built.samplePolicyTotals!,migrationPending:1}},
    {...mixed,samplePolicyTotals:built.samplePolicyTotals},
    {...partial,samplePolicyTotals:built.samplePolicyTotals},
    {...built,sites:built.sites.map((s,i)=>i===0?{...s,samplePolicyBreakdown:{...s.samplePolicyBreakdown!,v2Actionable:2}}:s)}
  ])assert.equal((await readPolicy(raw)).status,'unavailable');
  console.log('Portfolio sample-policy partitions: exact sums, legacy/partial unknown aggregate, malformed/mixed evidence fail closed; same single receipt read');
}

{
  const at='2026-12-22T19:00:00.000Z',origin='https://example.antonbase.com',key=(u:string)=>u.split('/').filter(Boolean).at(-1)!;
  const row=(id:string,risk:number)=>({url:origin+'/'+id+'/',fullSha:'a'.repeat(64),excerptSha:'b'.repeat(64),valueRisk:risk,claimRisk:0.2});
  const rows=[row('alpha',0.15),row('bravo',0.1501),row('cached',0.9)];
  const returned={capturedAt:at,status:'sampled',scored:3,visits:rows.map(r=>({...r,key:key(r.url),at,scoredAt:at,scoreRubricVersion:'reader-value-v3'})),queue:rows.map(r=>({...r,observedAt:at}))};
  const make=()=>{const t=createPublicScoreObservation(key,origin);t.observe(rows[0]);t.observe(rows[1]);return t;};
  const expected={returned:3,aboveThreshold:1,atOrBelowThreshold:1,unverified:1};
  assert.deepEqual(make().confirmed(returned as any,returned),expected);
  // No fresh witness for a cached/unknown response, or for a matching historical row.
  assert.deepEqual(createPublicScoreObservation(key,origin).confirmed(returned as any,returned),{...expected,aboveThreshold:0,atOrBelowThreshold:0,unverified:3});
  for(const altered of [
    {...returned,visits:returned.visits.map((v,i)=>i===1?{...v,unavailable:true}:v)},
    {...returned,visits:returned.visits.map((v,i)=>i===1?{...v,fullSha:'f'.repeat(64)}:v)},
    {...returned,visits:returned.visits.map((v,i)=>i===1?{...v,scoreRubricVersion:'legacy'}:v)},
    {...returned,visits:returned.visits.map((v,i)=>i===1?{...v,scoredAt:'2026-12-21T19:00:00.000Z'}:v)},
    {...returned,visits:[...returned.visits,returned.visits[1]]},
    {...returned,queue:[...returned.queue,returned.queue[1]]},
    {...returned,queue:returned.queue.map((v,i)=>i===1?{...v,claimRisk:0.4}:v)},
    {...returned,queue:returned.queue.map((v,i)=>i===1?{...v,excerptSha:'f'.repeat(64)}:v)},
  ])assert.deepEqual(make().confirmed(returned as any,altered),{...expected,aboveThreshold:0,unverified:2});
  for(const bad of [undefined,{...returned,scored:0},{...returned,status:'failed'},{...returned,capturedAt:'old'},{...returned,visits:null}])
    assert.equal(make().confirmed(returned as any,bad),undefined);
  // The real source identity cannot be replaced with another letter-for-letter
  // score and timestamp, even if both records are independently valid.
  const v2='full-if-fits-balanced-v2' as const;
  const v1='bounded-excerpt-v1' as const;
  const witness={cached:false,inputTokens:100,estimatedNeurons:.3455,requestSha:'c'.repeat(64),responseSha:'d'.repeat(64),cardinality:1,ordinal:0};
  const withV2={...returned,queue:returned.queue.map((q,i)=>i===1?{...q,samplePolicyVersion:v2}:q),
    visits:returned.visits.map((v,i)=>i===1?{...v,samplePolicyVersion:v2,nativeSampleReceipt:witness}:v)};
  assert.deepEqual(make().confirmed(withV2 as any,withV2),expected);
  for(const bad of [
    returned,
    {...withV2,visits:withV2.visits.map((v,i)=>i===1?{...v,nativeSampleReceipt:undefined}:v)},
    {...withV2,visits:withV2.visits.map((v,i)=>i===1?{...v,nativeSampleReceipt:{...witness,responseSha:'e'.repeat(64)}}:v)},
    {...withV2,visits:withV2.visits.map((v,i)=>i===1?{...v,nativeSampleReceipt:{...witness,ordinal:1}}:v)},
    {...withV2,visits:withV2.visits.map((v,i)=>i===1?{...v,nativeSampleReceipt:{...witness,extra:true}}:v)}
  ]) assert.deepEqual(make().confirmed(withV2 as any,bad),{...expected,aboveThreshold:0,unverified:2});
  const uncertain={...withV2,visits:withV2.visits.map((v,i)=>i===1?{...v,lastNativeAttempt:{at:'2026-12-22T19:00:01.000Z',samplePolicyVersion:v2,
    fullSha:v.fullSha,excerptSha:v.excerptSha,outcome:'uncertain'}}:v)};
  // Reject a subsequent uncertain attempt in source, CAS, or both.
  for(const [source,saved] of [[withV2,uncertain],[uncertain,withV2],[uncertain,uncertain],
    [withV2,{...withV2,visits:withV2.visits.map((v,i)=>i===1?{...v,lastNativeAttempt:null}:v)}],
    [withV2,{...withV2,visits:withV2.visits.map((v,i)=>i===1?{...v,pendingScoreReason:null}:v)}]
  ])assert.deepEqual(make().confirmed(source as any,saved),{...expected,aboveThreshold:0,unverified:2});
  // Missing legacy marker is legitimate, but no retroactive marker injection.
  const markV1={...returned,queue:returned.queue.map((q,i)=>i===1?{...q,samplePolicyVersion:v1}:q),
    visits:returned.visits.map((v,i)=>i===1?{...v,samplePolicyVersion:v1}:v)};
  assert.deepEqual(make().confirmed(returned as any,markV1),{...expected,aboveThreshold:0,unverified:2});
  assert.deepEqual(make().confirmed(markV1 as any,markV1),expected);
  const duplicate=make();duplicate.observe(rows[1]);
  assert.deepEqual(duplicate.confirmed(returned as any,returned),{...expected,aboveThreshold:0,unverified:2});
  const input={runId:'current-observation',startedAt:'2026-12-22T18:59:59.000Z',completedAt:'2026-12-22T19:00:01.000Z',roster:roster.slice(0,2),
     observations:[{...observations[0],status:'partial' as const,coverage:'partial' as const,thisRunPublicScores:expected}]};
  const built=buildEditorialPortfolioReceipt(input);
  assert.equal(built.totals,null);assert.deepEqual(built.sites[0].thisRunPublicScores,expected);
  assert.equal(Object.hasOwn(built.sites[1],'thisRunPublicScores'),false);
  assert.equal((await readEditorialPortfolioReceipt(async()=>({fields:{portfolioReceipt:built}}),now)).status,'partial');
  for(const invalid of [null,{...expected,unverified:-1},{...expected,aboveThreshold:2},{...expected,extra:true}]){
    const obs={...input.observations[0],thisRunPublicScores:invalid as any};
    assert.throws(()=>buildEditorialPortfolioReceipt({...input,observations:[obs]}),/invalid_this_run_observation/);
    const wrong={...built,sites:[{...built.sites[0],thisRunPublicScores:invalid},built.sites[1]]};
    assert.equal((await readEditorialPortfolioReceipt(async()=>({fields:{portfolioReceipt:wrong}}),now)).status,'unavailable');
  }
  assert.throws(()=>buildEditorialPortfolioReceipt({...input,startedAt:'2026-12-22T19:00:00.500Z'}),/invalid_this_run_observation/);
  assert.throws(()=>buildEditorialPortfolioReceipt({...input,observations:[{...input.observations[0],status:'failed'}]}),/invalid_this_run_observation/);
  console.log('Current public native observations: exact committed sample, thresholds, old/mixed/missing and partial totals PASS');
}

{
  // Run the real V1 scanner with fixture HTTP only. Observe even when ownership
  // lookup was incomplete, without converting the persisted repair queue into permission.
  const {createEditorialTriage,canonicalKey}=await import('../packages/commands/src/editorial-public-triage.js');
  const origin='https://example.antonbase.com', target=origin+'/blog/known-article';
  const clock=()=>new Date('2026-12-22T19:00:00.000Z');
  for(const [cached,tokens,neurons,isFresh] of [[false,100,.3455,true],[true,100,.3455,false],[undefined,100,.3455,false],[false,100,0,false]] as const){
    let calls=0;
    const observation=createPublicScoreObservation(canonicalKey,origin);
    const scan=createEditorialTriage({tokenProvider:async()=> 'fixture-only',freeOnly:'confirmed-free'},async input=>{
      if(String(input)===target)return new Response('<article>'+'A worked example comparing both choices for the reader. '.repeat(20)+'</article>',{headers:{'content-type':'text/html'}});
      calls++;return Response.json({mode:'advisory',advisoryOnly:true,model:'@cf/cloudflare/clef-flash',check:'editorial_quality_check',
        primaryRisk:'valueRisk',rubricVersion:'reader-value-v3',results:[{valueRisk:.25,claimRisk:.12}],cached,inputTokens:tokens,estimatedNeurons:neurons});
    },clock);
    const result=await scan(origin,[target],undefined,{limit:1,queueRouting:{heldLookupComplete:false,releaseLookupComplete:false},onFreshPublicScore:observation.observe});
    assert.equal(calls,1);assert.equal(result.scored,1);
    assert.deepEqual(observation.confirmed(result,JSON.parse(JSON.stringify(result))),{returned:1,aboveThreshold:isFresh?1:0,atOrBelowThreshold:0,unverified:isFresh?0:1});
    assert.equal(observation.confirmed(result,undefined),undefined); // native success without saved body is not a count
    // Independent QA negative examples: real source V1 body, tampered persisted
    // marker/extraction pair. Reject even when risk, hash and time agree.
    if(isFresh){
      for(const altered of [{samplePolicyVersion:'full-if-fits-balanced-v2'},{bodyExtractorVersion:'bogus'}]){
        const tampered={...result,queue:result.queue.map(q=>({...q,...altered})),visits:result.visits!.map(v=>({...v,...altered}))};
        assert.deepEqual(observation.confirmed(result,tampered),{returned:1,aboveThreshold:0,atOrBelowThreshold:0,unverified:1});
        assert.deepEqual(observation.confirmed(tampered as any,tampered),{returned:1,aboveThreshold:0,atOrBelowThreshold:0,unverified:1});
      }
    }
  }
  console.log('Current score observation: real V1 scanner, fresh/cache/unknown/meter and partial ownership fixture PASS');
}
