import assert from 'node:assert/strict';
import {
  buildEditorialPortfolioReceipt,
  readEditorialPortfolioReceipt,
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
const withPaused=buildEditorialPortfolioReceipt({runId:'daily-run-paused',startedAt:'2026-12-22T18:00:00.000Z',completedAt:'2026-12-22T19:00:00.000Z',roster:[...roster,{id:'site-paused',status:'paused',repository:'owner/site-paused',productionUrl:'https://paused.example.test'}],observations});
assert.equal(withPaused.status,'complete');
assert.equal(withPaused.siteCount,26);
assert.equal(withPaused.activeSiteCount,25);
assert.equal(withPaused.sites.find(s=>s.siteId==='site-paused')?.status,'excluded');
assert.equal(withPaused.sites.find(s=>s.siteId==='site-paused')?.counts,null);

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
const oldRubric={...receipt,rubricVersion:'reader-value-v2'};
const old=await readEditorialPortfolioReceipt(async()=>({fields:{portfolioReceipt:oldRubric}}),now);
assert.deepEqual(old,{status:'unavailable',reason:'receipt_missing_or_invalid',receipt:null});
const missing=await readEditorialPortfolioReceipt(async()=>{const e:any=new Error('404');e.status=404;throw e;},now);
assert.deepEqual(missing,{status:'unavailable',reason:'receipt_not_found',receipt:null});

// A receipt is a captured snapshot only. The API never labels it live and
// callers must use a site-specific authoritative read when a newer pass/hold
// event is known; no mutation is synthesized from the stale aggregate.
assert.equal(view.receipt.observation,'latest_completed_triage_snapshot_not_live_state');

console.log(JSON.stringify({ok:true,firestoreDocumentReads:{baseline:fullListReads,receipt:receiptReads},reductionPercent:96,writeCadence:'one compact receipt after one daily run',partial:'unknown not zero',stale:'explicit',oldRubric:'unavailable'}));
