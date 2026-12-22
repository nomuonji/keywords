import assert from 'node:assert/strict';
import {
  createVerifiedReleaseLookup,
  VERIFIED_RELEASE_LOOKUP_LIMIT,
  verifiedReleaseQueryBody,
  validateVerifiedReleaseTasks,
  extractVerifiedReleaseDocuments,
  type VerifiedReleaseTask,
} from '../packages/commands/src/editorial-release-lookup.js';

const now=Date.parse('2026-12-22T12:00:00Z');
const sha='a'.repeat(40);
const valid=(checkedAt:string, target='https://bungu.antonbase.com/blog/pen-care/')=>({
  status:'completed',
  siteId:'wiki-bungu',
  targetUrls:[target],
  deploymentVerification:{status:'verified',checkedAt,productionUrl:'https://bungu.antonbase.com/',deployedCommitSha:sha},
});
const unrelated=Array.from({length:130},(_,i)=>({
  status:i%2?'completed':'in_progress',siteId:'other-site',
  targetUrls:['https://other.antonbase.com/blog/'+i+'/'],
  deploymentVerification:{status:'pending',checkedAt:null,productionUrl:null,deployedCommitSha:null},
}));
// The production reader uses exactly these two server-side equality filters,
// not the unrelated latest-100 human feed. Simulate Firestore filter+limit.
const query=verifiedReleaseQueryBody();
const filters=query.structuredQuery.where.compositeFilter.filters;
assert.equal(query.structuredQuery.limit,VERIFIED_RELEASE_LOOKUP_LIMIT);
assert.deepEqual(filters.map(f=>[f.fieldFilter.field.fieldPath,f.fieldFilter.op,f.fieldFilter.value.stringValue]),[
  ['status','EQUAL','completed'],
  ['deploymentVerification.status','EQUAL','verified'],
]);
let readCount=0;
const source=[...unrelated,valid('2026-12-20T12:00:00Z'),valid('2026-11-01T12:00:00Z','https://bungu.antonbase.com/blog/old/')];
const read=async(q:typeof query)=>{
  readCount++;
  const matches=source.filter((row:any)=>row.status==='completed'&&row.deploymentVerification.status==='verified');
  return matches.slice(0,q.structuredQuery.limit) as any;
};
const lookup=createVerifiedReleaseLookup(read);
const recent=await lookup(now);
assert.equal(readCount,1);
assert.equal(recent.documentCount,2);
assert.deepEqual(recent.items.map(x=>x.siteId),['wiki-bungu','wiki-bungu']);
const scoreAt=Date.parse('2026-12-19T12:00:00Z');
const releaseAt=Date.parse(recent.items[0].deploymentVerification!.checkedAt as string);
assert.ok(releaseAt>scoreAt,'release newer than the score must remain detectable');
const olderAt=Date.parse(recent.items[1].deploymentVerification!.checkedAt as string);
assert.ok(olderAt<scoreAt,'older release must not be mistaken for a later release');

const emptySentinel=extractVerifiedReleaseDocuments([{readTime:'2026-12-22T12:00:00Z'}]);
assert.deepEqual(emptySentinel,[],'Firestore readTime-only empty result is complete');
assert.throws(()=>extractVerifiedReleaseDocuments([]),/verified_release_lookup_invalid_result/,'undocumented empty transport payload must fail closed');
assert.deepEqual(extractVerifiedReleaseDocuments([{readTime:'2026-12-22T12:00:00Z',done:true}]),[]);
assert.throws(()=>extractVerifiedReleaseDocuments([{readTime:'2026-12-22T12:00:00Z',skippedResults:1}]),/verified_release_lookup_invalid_result/);
assert.throws(()=>extractVerifiedReleaseDocuments([{readTime:'2026-12-22T12:00:00Z',unexpected:true}]),/verified_release_lookup_invalid_result/);
assert.throws(()=>extractVerifiedReleaseDocuments([{readTime:'bad'}]),/verified_release_lookup_invalid_result/);
assert.deepEqual(extractVerifiedReleaseDocuments([{readTime:'2026-12-22T12:00:00Z',document:{name:'projects/p/databases/d/documents/seoTasks/t'}}]),[{name:'projects/p/databases/d/documents/seoTasks/t'}]);
const noVerified=createVerifiedReleaseLookup(async()=>[]);
assert.deepEqual(await noVerified(now),{items:[],documentCount:0});
const malformed=valid('not-a-date') as VerifiedReleaseTask;
assert.throws(()=>validateVerifiedReleaseTasks([malformed],now),/verified_release_lookup_invalid_receipt/);
assert.throws(()=>validateVerifiedReleaseTasks([valid('2026-12-23T00:00:00Z')],now),/verified_release_lookup_invalid_receipt/);
assert.throws(()=>validateVerifiedReleaseTasks([{...valid('2026-12-20T12:00:00Z'),deploymentVerification:{...valid('2026-12-20T12:00:00Z').deploymentVerification,deployedCommitSha:'bad'}}],now),/verified_release_lookup_invalid_receipt/);
assert.throws(()=>validateVerifiedReleaseTasks(Array.from({length:VERIFIED_RELEASE_LOOKUP_LIMIT},()=>valid('2026-12-20T12:00:00Z')),now),/verified_release_lookup_cap/);
const fails=createVerifiedReleaseLookup(async()=>{throw new Error('firestore_unavailable');});
await assert.rejects(()=>fails(now),/firestore_unavailable/);
console.log('editorial verified-release lookup smoke: ok');
