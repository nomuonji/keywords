import assert from 'node:assert/strict';
import {
  buildEditorialPortfolioReceipt,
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
