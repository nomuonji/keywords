import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {runDraftWorklist} from './editorial-draft-worklist-cli.js';
import { finalDraftSample } from '../packages/commands/src/editorial-public-triage.js';
import { currentEditingSample, currentDispatchSamples, editingWorkReceipt, splitEditorialWorklist } from '../packages/commands/src/editorial-draft-worklist.js';
const origin='https://fixture.antonbase.com',url=origin+'/articles/example/';
const html='<article>'+('具体的な作業手順を紹介します。'.repeat(115))+'</article>';
const sample=finalDraftSample(url,origin,html)!;
const version={siteId:'site1',taskId:'t1',canonicalUrl:url,origin,revision:'a'.repeat(40),workerRun:'actual-worker'};
const source={observedAt:'2026-12-18T00:00:00Z',excerptSha:'9'.repeat(64)};
const request={nonSensitive:true,excerpts:[sample.excerpt]};
const response={mode:'advisory',advisoryOnly:true,model:'@cf/cloudflare/clef-flash',check:'editorial_quality_check',primaryRisk:'valueRisk',rubricVersion:'reader-value-v3',results:[{valueRisk:.15,claimRisk:.9}]};
const input={version,source,sample,request,response};
const proof=editingWorkReceipt(input)!;assert.ok(proof);
for(const change of [
 {request:{...request,excerpts:['a hand-picked sentence']}},{request:{...request,nonSensitive:false}},
 {request:{...request,excerpts:[sample.excerpt,sample.excerpt]}},{response:{...response,rubricVersion:'old'}},
 {response:{...response,model:'other'}},{response:{...response,results:[{valueRisk:.1501,claimRisk:.1}]}},
 {response:{...response,results:[]}},{response:{...response,results:[{valueRisk:.06,claimRisk:NaN}]}},
 {source:{...source,excerptSha:'unknown'}},{version:{...version,revision:'mutable-main'}}
])assert.equal(editingWorkReceipt({...input,...change}),null);
const row={url,...source,valueRisk:.3,claimRisk:.4},raw=[row,{...row,url:origin+'/articles/other/'}];
const before=JSON.stringify(raw);
const cap={state:'awaiting_release' as const,current:version,currentSample:sample,review:proof};
const apply=(rec:any,site='site1')=>splitEditorialWorklist(raw,site,new Map([[url,rec]]));
assert.deepEqual(apply(cap).counts,{needsRewrite:1,passedAwaitingRelease:1});
for(const stale of [
 {state:'changed'},{state:'withdrawn'},{state:'failed'},{current:{...version,revision:'b'.repeat(40)}},
 {current:{...version,workerRun:'other'}},{current:{...version,taskId:'other'}},
 {currentSample:{...sample,fullSha:'0'.repeat(64)}},{currentSample:{...sample,excerptSha:'2'.repeat(64)}},
 {review:{...proof,source:{...source,observedAt:'2026-12-21T00:00:00Z'}}},{review:null}
])assert.deepEqual(apply({...cap,...stale}).counts,{needsRewrite:2,passedAwaitingRelease:0});
assert.equal(apply(cap,'different-site').counts.passedAwaitingRelease,0);
assert.equal(JSON.stringify(raw),before);
assert.equal(finalDraftSample(url,origin,'<meta name="robots" content="noindex">'+html),null);
assert.equal(finalDraftSample(origin+'/other/',origin,'<main>'+('X '.repeat(300))+'</main>'),null);
assert.equal(finalDraftSample(origin+'/search/',origin,html),null);
assert.equal(finalDraftSample('https://other.test/articles/x/',origin,html),null);
console.log('Editing worklist: threshold, native single-sample receipt, 10 receipt failures, 10 stale states, site separation and extractor parity passed; no model/DB/network.');

const plain='一番目の段落です。\n\n'+('具体的な条件を比較する。'.repeat(120))+'\n結論。';
const sha=(s:string)=>createHash('sha256').update(s).digest('hex');
const sourceProof={version:{...version},publicArticleConfirmed:true,completeInPublicationOrder:true,
 rawTextSha:sha(plain),fullSha:sha(plain.replace(/\s+/g,' ').trim())};
const workerActor='authorized-worker',expectedTaskRevision=4;
const currentTask={id:version.taskId,siteId:version.siteId,targetUrls:[url],status:'in_progress',revision:expectedTaskRevision,
 history:[],gitOperationCheckpoint:null,deliveryHandoff:{state:'none'},executionClaim:{runId:version.workerRun,actor:workerActor,
 claimedAt:new Date(Date.now()-60_000).toISOString(),expiresAt:new Date(Date.now()+600_000).toISOString()}};
const draft={nonSensitive:true,basis:'source_text',version,finalText:plain,sourceProof,currentTask,expectedTaskRevision,workerActor};
const ss=currentEditingSample(draft)!;
assert.ok(ss);assert.equal(ss.basis,'source_text');assert.equal(ss.rawTextSha,sourceProof.rawTextSha);
const rendered=finalDraftSample(url,origin,'<article>'+plain+'</article>')!;
assert.equal(ss.fullSha,rendered.fullSha);assert.equal(ss.excerptSha,rendered.excerptSha);assert.equal(ss.excerpt,rendered.excerpt);
const srcInput={...input,sample:ss,request:{nonSensitive:true,excerpts:[ss.excerpt]}};
const receipt=editingWorkReceipt(srcInput)!;assert.ok(receipt);assert.equal(receipt.basis,'source_text');
const srcRec={...cap,currentSample:ss,review:receipt};
assert.equal(apply(srcRec).counts.passedAwaitingRelease,1);
for(const extra of [{basis:'other'},{basis:undefined},{sourceProof:undefined},{finalHtml:html},{nonSensitive:false},
 {finalText:'changed '+plain},{sourceProof:{...sourceProof,rawTextSha:'0'.repeat(64)}},{sourceProof:{...sourceProof,fullSha:'0'.repeat(64)}},
 {sourceProof:{...sourceProof,completeInPublicationOrder:false}},{sourceProof:{...sourceProof,publicArticleConfirmed:false}},
 {sourceProof:{...sourceProof,version:{...version,revision:'b'.repeat(40)}}},{sourceProof:{...sourceProof,version:{...version,workerRun:'other'}}}
])assert.equal(currentEditingSample({...draft,...extra}),null);
for(const delta of [{state:'withdrawn'},{current:{...version,taskId:'wrong'}},{current:{...version,revision:'b'.repeat(40)}},
 {review:null},{currentSample:null},{review:{...receipt,source:{...source,observedAt:'2026-12-21T00:00:00Z'}}},
 {review:{...receipt,excerptSha:'0'.repeat(64)}},{review:{...receipt,valueRisk:.1501}},
 {currentSample:rendered},{review:{...receipt,basis:undefined}},{review:{...receipt,rawTextSha:'0'.repeat(64)}}])
 assert.equal(apply({...srcRec,...delta}).counts.passedAwaitingRelease,0);
assert.equal(editingWorkReceipt({...srcInput,request}),null);
for(const bad of ['---\ntitle: test\n---\n'+plain,'<article>'+plain+'</article>',plain+' user@example.com']){
 assert.equal(currentEditingSample({...draft,finalText:bad,sourceProof:{...sourceProof,rawTextSha:sha(bad),fullSha:sha(bad.replace(/\s+/g,' ').trim())}}),null);
}
console.log('Private source-text worklist: deterministic parity, version, scope, provenance, cross-basis and rejection cases passed.');

for(const delta of [{currentTask:undefined},{workerActor:'different'},{expectedTaskRevision:3},
 ...[{status:'cancelled'},{id:'wrong'},{siteId:'wrong'},{targetUrls:[]},{revision:0},
 {executionClaim:{...currentTask.executionClaim,expiresAt:'2000-01-01T00:00:00Z'}},
 {executionClaim:{...currentTask.executionClaim,runId:'different'}},{executionClaim:{...currentTask.executionClaim,actor:'different'}},
 {history:[{event:'authorization_denied'}]},{gitOperationCheckpoint:undefined},
 {gitOperationCheckpoint:{phase:'review_required',runId:version.workerRun}},{gitOperationCheckpoint:{phase:'started',runId:'different'}},
 {deliveryHandoff:{state:'ci_failed'}},{deliveryHandoff:{state:'push_pending'}}].map(patch=>({currentTask:{...currentTask,...patch}}))])
 assert.equal(currentEditingSample({...draft,...delta}),null);
const reassigned={...draft,currentTask:{...currentTask,executionClaim:{...currentTask.executionClaim,actor:'new-worker'}},workerActor:'new-worker'};
assert.equal(apply({...srcRec,currentSample:currentEditingSample(reassigned)}).counts.passedAwaitingRelease,0);
const refreshed=currentEditingSample({...draft,currentTask:{...currentTask,revision:5},expectedTaskRevision:5});
assert.equal(apply({...srcRec,currentSample:refreshed}).counts.passedAwaitingRelease,1);
console.log('Current task/claim input: absent, expired, refused, different owner/run/target/revision and changed handoff fail closed.');


// Otona's source-text basis is unchanged by numeric HTML amp decoding. A
// historical V1 record may remain in its ledger but is never relabeled V2 or
// accepted by current record / dispatch merely because the draft body matches.
{
  const otonaOrigin='https://otonano.antonbase.com',otonaUrl=otonaOrigin+'/blog/ampersand-fixture/';
  const v={...version,siteId:'otona-fixture',canonicalUrl:otonaUrl,origin:otonaOrigin};
  const t={...currentTask,siteId:v.siteId,targetUrls:[otonaUrl]};
  const txt='Fixture Q&A. '+plain;
  const p={...sourceProof,version:v,rawTextSha:sha(txt),fullSha:sha(txt.replace(/\s+/g,' ').trim())};
  const sample=currentEditingSample({...draft,version:v,currentTask:t,sourceProof:p,finalText:txt})!;
  assert.ok(sample);assert.equal(sample.fullSha,p.fullSha);
  const fhtml='<main><article><div class="prose"><div class="title"><h1>Fixture Q&#x26;A.</h1></div>'+
    '<p>'+plain+'</p><div class="share-section">share</div></div></article></main>';
  const render=finalDraftSample(otonaUrl,otonaOrigin,fhtml)!;
  assert.ok(render);assert.equal(render.fullSha,sample.fullSha);assert.equal(render.excerptSha,sample.excerptSha);
  const v1={...source,bodyExtractorVersion:'otona-blog-body-v1'},v2={...source,bodyExtractorVersion:'otona-blog-body-v2'};
  const input={version:v,sample,request:{nonSensitive:true,excerpts:[sample.excerpt]},response};
  assert.equal(editingWorkReceipt({...input,source:v1}),null);
  const good=editingWorkReceipt({...input,source:v2})!;assert.ok(good);
  const historical={...good,source:v1},snapshot=JSON.stringify(historical);
  const row={url:otonaUrl,...v2,valueRisk:.20,claimRisk:.30};
  const state={state:'awaiting_release' as const,current:v,currentSample:sample};
  const dispatch=(r:any,review:any)=>splitEditorialWorklist([r],v.siteId,new Map([[otonaUrl,{...state,review}]]));
  assert.equal(dispatch(row,good).counts.passedAwaitingRelease,1);
  assert.equal(dispatch({...row,...v1},historical).counts.passedAwaitingRelease,0);
  assert.equal(dispatch(row,historical).counts.passedAwaitingRelease,0);
  assert.equal(dispatch({...row,...v1},good).counts.passedAwaitingRelease,0);
  assert.equal(JSON.stringify(historical),snapshot);
  assert.equal(currentEditingSample({...draft,version:v,currentTask:{...t,history:[{event:'authorization_denied'}]},sourceProof:p,finalText:txt}),null);
  console.log('Otona V2 direct receipt: source/body hash parity, no V1 receipt transfer, existing owner/refusal gate');
}

// A direct #411 caller must prove the corrected source version for these two
// routes, not create a receipt using an older related-card observation.
{
  const whiskyOrigin='https://whisky-en.antonbase.com',whiskyUrl=whiskyOrigin+'/whisky/nikka-miyagikyo/';
  const whiskyVersion={...version,siteId:'wiki-whisky-media-en',canonicalUrl:whiskyUrl,origin:whiskyOrigin};
  const whiskyTask={...currentTask,siteId:whiskyVersion.siteId,targetUrls:[whiskyUrl]};
  const whiskyDraft={...draft,version:whiskyVersion,currentTask:whiskyTask,sourceProof:{...sourceProof,version:whiskyVersion}};
  const whiskySample=currentEditingSample(whiskyDraft)!;assert.ok(whiskySample);
  const oldSource={...source,excerptSha:'8415886a0ba9650bd2394678fb1e96e14a412a340e616c37fa6ab046dab6138a'};
  const base={version:whiskyVersion,sample:whiskySample,request:{nonSensitive:true,excerpts:[whiskySample.excerpt]},response};
  assert.equal(editingWorkReceipt({...base,source:oldSource}),null);
  assert.equal(editingWorkReceipt({...base,source:{...oldSource,bodyExtractorVersion:'wrong'}}),null);
  const newSource={...source,excerptSha:'020aa3264314ed9a7b25e7cdf32632c1b52a443245165cc4e05789de58dbc5d0',bodyExtractorVersion:'whisky-en-detail-v1'};
  const good=editingWorkReceipt({...base,source:newSource})!;assert.ok(good);
  const row={url:whiskyUrl,...newSource,valueRisk:.20,claimRisk:.30};
  const current={state:'awaiting_release' as const,current:whiskyVersion,currentSample:whiskySample,review:good};
  const dispatch=(row:any,review:any=good)=>splitEditorialWorklist([row],whiskyVersion.siteId,new Map([[whiskyUrl,{...current,review}]]));
  assert.deepEqual(dispatch(row).counts,{needsRewrite:0,passedAwaitingRelease:1});
  const {bodyExtractorVersion:_,...unmarked}=row;
  assert.deepEqual(dispatch(unmarked).counts,{needsRewrite:1,passedAwaitingRelease:0});
  assert.deepEqual(dispatch({...row,bodyExtractorVersion:'wrong'}).counts,{needsRewrite:1,passedAwaitingRelease:0});
  assert.deepEqual(dispatch(row,{...good,source:{...newSource,bodyExtractorVersion:'wrong'}}).counts,{needsRewrite:1,passedAwaitingRelease:0});
  assert.deepEqual(dispatch(row,{...good,source:oldSource}).counts,{needsRewrite:1,passedAwaitingRelease:0});
  console.log('Whisky EN direct editing receipts require the new source extraction version; legacy or mismatched source remains in review');
}

// A direct #411 caller must prove the corrected source version for these two
// routes, not create a receipt using an older related-card observation.
{
  const whiskyOrigin='https://whisky-jp.antonbase.com',whiskyUrl=whiskyOrigin+'/whisky/jameson/';
  const whiskyVersion={...version,siteId:'wiki-whisky-media-jp',canonicalUrl:whiskyUrl,origin:whiskyOrigin};
  const whiskyTask={...currentTask,siteId:whiskyVersion.siteId,targetUrls:[whiskyUrl]};
  const whiskyDraft={...draft,version:whiskyVersion,currentTask:whiskyTask,sourceProof:{...sourceProof,version:whiskyVersion}};
  const whiskySample=currentEditingSample(whiskyDraft)!;assert.ok(whiskySample);
  const oldSource={...source,excerptSha:'a0d499f485e1d775efa9503bcc0ad5489876c424e37363b90aa00f5e52cd226b'};
  const base={version:whiskyVersion,sample:whiskySample,request:{nonSensitive:true,excerpts:[whiskySample.excerpt]},response};
  assert.equal(editingWorkReceipt({...base,source:oldSource}),null);
  assert.equal(editingWorkReceipt({...base,source:{...oldSource,bodyExtractorVersion:'wrong'}}),null);
  const newSource={...source,excerptSha:'885dfb98a35da93f22b40be6061588e117e885c87883d70e338300bae9b8ed70',bodyExtractorVersion:'whisky-jp-detail-v1'};
  const good=editingWorkReceipt({...base,source:newSource})!;assert.ok(good);
  const row={url:whiskyUrl,...newSource,valueRisk:.20,claimRisk:.30};
  const current={state:'awaiting_release' as const,current:whiskyVersion,currentSample:whiskySample,review:good};
  const dispatch=(row:any,review:any=good)=>splitEditorialWorklist([row],whiskyVersion.siteId,new Map([[whiskyUrl,{...current,review}]]));
  assert.deepEqual(dispatch(row).counts,{needsRewrite:0,passedAwaitingRelease:1});
  const {bodyExtractorVersion:_,...unmarked}=row;
  assert.deepEqual(dispatch(unmarked).counts,{needsRewrite:1,passedAwaitingRelease:0});
  assert.deepEqual(dispatch({...row,bodyExtractorVersion:'wrong'}).counts,{needsRewrite:1,passedAwaitingRelease:0});
  assert.deepEqual(dispatch(row,{...good,source:{...newSource,bodyExtractorVersion:'wrong'}}).counts,{needsRewrite:1,passedAwaitingRelease:0});
  assert.deepEqual(dispatch(row,{...good,source:oldSource}).counts,{needsRewrite:1,passedAwaitingRelease:0});
  console.log('Whisky JP direct editing receipts require the new source extraction version; legacy or mismatched source remains in review');
}


// The library boundary is a renderer-derived selector, not a manually
// trimmed text input. Even a correct-looking source-text assignment and
// receipt cannot authorize this route; older source observations stay stale.
{
  const libraryOrigin='https://books.antonbase.com',libraryUrl=libraryOrigin+'/library/editorial-fixture/';
  const v={...version,siteId:'wiki-book-discovery',canonicalUrl:libraryUrl,origin:libraryOrigin};
  const task={...currentTask,siteId:v.siteId,targetUrls:[libraryUrl]};
  const fakePlain={...draft,version:v,currentTask:task,sourceProof:{...sourceProof,version:v}};
  assert.equal(currentEditingSample(fakePlain),null);
  const html=readFileSync(new URL('./fixtures/library-dossier-shell.html',import.meta.url),'utf8');
  const rendered=currentEditingSample({nonSensitive:true,basis:'rendered_html',version:v,finalHtml:html});
  assert.ok(rendered);
  const sourceNew={...source,bodyExtractorVersion:'library-editorial-v1'};
  const req={nonSensitive:true,excerpts:[rendered.excerpt]};
  assert.equal(editingWorkReceipt({version:v,source,sample:rendered,request:req,response}),null);
  const good=editingWorkReceipt({version:v,source:sourceNew,sample:rendered,request:req,response});assert.ok(good);
  assert.equal(editingWorkReceipt({version:v,source:sourceNew,sample:ss,request:{nonSensitive:true,excerpts:[ss.excerpt]},response}),null);
  const row={url:libraryUrl,...sourceNew,valueRisk:.2,claimRisk:.3};
  const rec={state:'awaiting_release' as const,current:v,currentSample:rendered,review:good};
  assert.equal(splitEditorialWorklist([row],v.siteId,new Map([[libraryUrl,rec]])).counts.passedAwaitingRelease,1);
  const spoof={...receipt,...v,source:sourceNew};
  assert.equal(splitEditorialWorklist([row],v.siteId,new Map([[libraryUrl,{...rec,currentSample:ss,review:spoof}]])).counts.passedAwaitingRelease,0);
  console.log('Library dossier editing requires actual rendered HTML and exact fresh source marker, not hand-trimmed text');
}

 // A saved exact same-version editorial pass does not become bad writing when
 // its lease expires. Keep the old dispatch/release gate and add a diagnostic.
 {
 const now=Date.now();
 const claimedAt=new Date(now-180000).toISOString(),expiredAt=new Date(now-60000).toISOString(),renewedAt=new Date(now+600000).toISOString();
 // Simulate the same authorized run before expiry; preserve its real receipt.
 const initial={...currentTask,revision:4,completedAt:null,resultCommitSha:null,gitOperationCheckpoint:null,
   deploymentVerification:{status:'pending',checkedAt:null,deployedCommitSha:null},
   deliveryHandoff:{state:'none',headSha:null,baseSha:null,prNumber:null,prUrl:null,branch:null,handedOffAt:null},
   executionClaim:{...currentTask.executionClaim,claimedAt,expiresAt:renewedAt}};
 const init={...draft,currentTask:initial,expectedTaskRevision:4};
 const initialSample=currentEditingSample(init)!;assert.ok(initialSample);
 const saved=editingWorkReceipt({...srcInput,sample:initialSample,request:{nonSensitive:true,excerpts:[initialSample.excerpt]}})!;assert.ok(saved);
 // Fixture clock passes the recorded expiry, without changing the lease itself.
 const originalNow=Date.now;
 try {
  Date.now=()=>now+601000;
  const expired={...init,currentTask:{...initial,revision:5},expectedTaskRevision:5};
  const ex=currentDispatchSamples(expired);
  assert.equal(currentEditingSample(expired),null);assert.equal(ex.currentSample,null);
  assert.ok(ex.expiredLeaseSample);assert.equal(ex.expiredLeaseSample.assignment?.expiresAt,renewedAt);
  assert.equal(editingWorkReceipt({...srcInput,sample:ex.expiredLeaseSample!,request:{nonSensitive:true,excerpts:[initialSample.excerpt]}}),null);
  const route=(entry:any=expired,review:any=saved,recordOverride:any={},rowOverride:any=row)=>{
   const x={...currentDispatchSamples(entry),current:entry.version,review,state:'awaiting_release' as const,...recordOverride};
   return splitEditorialWorklist([rowOverride],version.siteId,new Map([[url,x]]));
  };
  const held=route();
  assert.deepEqual(held.counts,{needsRewrite:1,passedAwaitingRelease:0});
  assert.deepEqual(held.editorialDisposition.counts,{needsRewriteOrReview:0,passedAwaitingLeaseRecovery:1,passedAwaitingRelease:0});
  assert.deepEqual(held.editorialDisposition.passedAwaitingLeaseRecovery,[row]);
  // Same-run normal renewal, same claimedAt and receipt. No new score.
  const live={...expired,currentTask:{...expired.currentTask,revision:6,executionClaim:{...initial.executionClaim,expiresAt:new Date(now+1200000).toISOString()}},expectedTaskRevision:6};
  const resumed=route(live);assert.deepEqual(resumed.counts,{needsRewrite:0,passedAwaitingRelease:1});
  assert.deepEqual(resumed.editorialDisposition.counts,{needsRewriteOrReview:0,passedAwaitingLeaseRecovery:0,passedAwaitingRelease:1});
  // All task targets must be canonical local public URLs, even other members
  // of the same fixed batch. Valid distinct same-origin targets still work.
  const otherUrl=version.origin+'/other-public-article/';
  const multi=route({...expired,currentTask:{...expired.currentTask,targetUrls:[url,otherUrl]}});
  assert.deepEqual(multi.editorialDisposition.counts,{needsRewriteOrReview:0,passedAwaitingLeaseRecovery:1,passedAwaitingRelease:0});
  // Percent-encoded aliases of the same decoded path are ambiguous.
  // A single valid encoded path, and distinct decoded paths, remain eligible.
  for(const targets of [[url,version.origin+'/articles/%6fther/'],[url,version.origin+'/articles/%E3%81%82/']]){
    const valid=route({...expired,currentTask:{...expired.currentTask,targetUrls:targets}});
    assert.equal(valid.editorialDisposition.counts.passedAwaitingLeaseRecovery,1);
  }
  const encodedUrl=version.origin+'/articles/%E3%81%82/';
  const encodedVersion={...version,canonicalUrl:encodedUrl};
  const encodedInput={...init,version:encodedVersion,sourceProof:{...sourceProof,version:encodedVersion},currentTask:{...initial,targetUrls:[encodedUrl]}};
  Date.now=()=>now;
  const encodedSample=currentEditingSample(encodedInput)!;
  assert.ok(encodedSample);
  const encodedReceipt=editingWorkReceipt({...srcInput,version:encodedVersion,sample:encodedSample,request:{nonSensitive:true,excerpts:[encodedSample.excerpt]}})!;
  assert.ok(encodedReceipt);
  Date.now=()=>now+601000;
  const encodedDispatch=currentDispatchSamples(encodedInput);
  const encodedRoute=splitEditorialWorklist([{...row,url:encodedUrl}],version.siteId,new Map([[encodedUrl,{...encodedDispatch,state:'awaiting_release' as const,current:encodedVersion,review:encodedReceipt}]]));
  assert.deepEqual(encodedRoute.editorialDisposition.counts,{needsRewriteOrReview:0,passedAwaitingLeaseRecovery:1,passedAwaitingRelease:0});
  const patches:any[]=[
   {history:[{event:'authorization_denied'}]}, {gitOperationCheckpoint:{phase:'started',runId:version.workerRun}},
   {gitOperationCheckpoint:undefined}, {deliveryHandoff:{...initial.deliveryHandoff,state:'push_pending'}},
   {deliveryHandoff:{...initial.deliveryHandoff,headSha:'a'.repeat(40)}}, {completedAt:'2026-12-25T00:00:00Z'},
   {resultCommitSha:'b'.repeat(40)}, {deploymentVerification:{status:'verified',checkedAt:'2026-12-25T00:00:00Z',deployedCommitSha:'c'.repeat(40)}},
   {deploymentVerification:undefined}, {targetUrls:[]}, 
   {targetUrls:[url,'https://other.antonbase.com/other-public-article/']},
   {targetUrls:[url,url]}, {targetUrls:[url,url.replace(/\/$/,'')]},
   {targetUrls:[url,version.origin+'/articles/%65xample/']},
   {targetUrls:[url,version.origin+'/articles/%65xample']},
   {targetUrls:[url,version.origin+'/articles/%E3%81%82/',version.origin+'/articles/%e3%81%82/']},
   {targetUrls:[url,version.origin+'/articles/%E3%81/']},
   {targetUrls:[url,'http://'+new URL(otherUrl).host+'/other-public-article/']},
   {targetUrls:[url,otherUrl+'?x=1']}, {targetUrls:[url,otherUrl+'#fragment']},
   {targetUrls:[url,'not-a-url']}, {targetUrls:[url,null]}, {targetUrls:[url,version.origin+'/x/../other-public-article/']}, {siteId:'other'}, {id:'other'}, {status:'cancelled'}, {revision:6},
   {executionClaim:{...initial.executionClaim,actor:'other'}}, {executionClaim:{...initial.executionClaim,runId:'other'}},
   {executionClaim:{...initial.executionClaim,expiresAt:'invalid'}}, {executionClaim:{...initial.executionClaim,expiresAt:new Date(now-200000).toISOString()}},
   {executionClaim:{...initial.executionClaim,expiresAt:expiredAt}}
  ];
  const fail=(r:any)=>{assert.deepEqual(r.counts,{needsRewrite:1,passedAwaitingRelease:0});assert.deepEqual(r.editorialDisposition.counts,{needsRewriteOrReview:1,passedAwaitingLeaseRecovery:0,passedAwaitingRelease:0})};
  for(const patch of patches)fail(route({...expired,currentTask:{...expired.currentTask,...patch}}));
  for(const change of [{workerActor:'another'},{expectedTaskRevision:4},{version:{...version,revision:'b'.repeat(40)}},{finalText:plain+' changed'}, {basis:'rendered_html'}])fail(route({...expired,...change}));
  for(const change of [{valueRisk:.1501},{claimRisk:NaN},{rawTextSha:'0'.repeat(64)},{fullSha:'0'.repeat(64)},{excerptSha:'0'.repeat(64)},{source:{...source,excerptSha:'0'.repeat(64)}},{workerRun:'other'},{assignment:{...saved.assignment,claimedAt:'2000-01-01T00:00:00Z'}},{assignment:{...saved.assignment,taskRevision:6}},{assignment:{...saved.assignment,expiresAt:'invalid'}}])fail(route(expired,{...saved,...change}));
  fail(route(expired,null));fail(route(expired,saved,{state:'withdrawn'}));fail(route(expired,saved,{}, {...row,observedAt:'2026-12-24T00:00:00Z'}));
  fail(route(expired,saved,{expiredLeaseSample:{...ex.expiredLeaseSample}}));
  fail(route(expired,saved,{}, {...row,bodyExtractorVersion:'optional-new'}));
  fail(route(expired,{...saved,source:{...source,bodyExtractorVersion:'optional-old'}}));
  const optRow={...row,bodyExtractorVersion:'optional-v1'};
  const optReceipt={...saved,source:{...source,bodyExtractorVersion:'optional-v1'}};
  assert.equal(route(expired,optReceipt,{},optRow).editorialDisposition.counts.passedAwaitingLeaseRecovery,1);
  fail(route(expired,optReceipt,{}, {...optRow,bodyExtractorVersion:'optional-v2'}));
  fail(route(expired,{...saved,source:{...source,bodyExtractorVersion:null}}, {}, {...row,bodyExtractorVersion:null}));
  const duplicate=splitEditorialWorklist([row,{...row}],version.siteId,new Map([[url,{...ex,state:'awaiting_release' as const,current:version,review:saved}]]));
  assert.deepEqual(duplicate.counts,{needsRewrite:2,passedAwaitingRelease:0});
  assert.deepEqual(duplicate.editorialDisposition.counts,{needsRewriteOrReview:2,passedAwaitingLeaseRecovery:0,passedAwaitingRelease:0});
  // Existing active-lease release behavior is not altered by the diagnostic.
  const dupeLive=splitEditorialWorklist([row,{...row}],version.siteId,new Map([[url,{...currentDispatchSamples(live),state:'awaiting_release' as const,current:version,review:saved}]]));
  assert.deepEqual(dupeLive.counts,{needsRewrite:0,passedAwaitingRelease:2});
  assert.equal(dupeLive.editorialDisposition.counts.passedAwaitingRelease,2);
  // Equal URL but different observation must not be silently removed by the diagnostic.
  const otherRow={...row,observedAt:'2026-12-24T00:00:00Z'};
  const mixed=splitEditorialWorklist([row,otherRow],version.siteId,new Map([[url,{...ex,state:'awaiting_release' as const,current:version,review:saved}]]));
  assert.deepEqual(mixed.counts,{needsRewrite:2,passedAwaitingRelease:0});
  assert.deepEqual(mixed.editorialDisposition.counts,{needsRewriteOrReview:1,passedAwaitingLeaseRecovery:1,passedAwaitingRelease:0});
  assert.deepEqual(mixed.editorialDisposition.needsRewriteOrReview,[otherRow]);
  const markerOrigin='https://whisky-jp.antonbase.com',markerURL=markerOrigin+'/whisky/jameson/';
  const markerVersion={...version,canonicalUrl:markerURL,origin:markerOrigin};
  const markerEntry={...expired,version:markerVersion,sourceProof:{...sourceProof,version:markerVersion},currentTask:{...expired.currentTask,targetUrls:[markerURL]}};
  const markerEvidence=currentDispatchSamples(markerEntry);
  const markerSource={...source,bodyExtractorVersion:'whisky-jp-detail-v1'};
  const markerReview={...saved,...markerVersion,source:markerSource};
  const markerRow={...row,url:markerURL,...markerSource};
  const markRoute=(r:any,p:any)=>splitEditorialWorklist([r],version.siteId,new Map([[markerURL,{...markerEvidence,state:'awaiting_release' as const,current:markerVersion,review:p}]]));
  assert.equal(markRoute(markerRow,markerReview).editorialDisposition.counts.passedAwaitingLeaseRecovery,1);
  assert.equal(markRoute({...markerRow,bodyExtractorVersion:undefined},markerReview).editorialDisposition.counts.passedAwaitingLeaseRecovery,0);
  assert.equal(markRoute(markerRow,{...markerReview,source:{...markerSource,bodyExtractorVersion:'wrong'}}).editorialDisposition.counts.passedAwaitingLeaseRecovery,0);
  const libraryOrigin='https://books.antonbase.com',libraryURL=libraryOrigin+'/library/editorial-fixture/';
  const libraryVersion={...version,canonicalUrl:libraryURL,origin:libraryOrigin};
  const libraryEntry={...expired,version:libraryVersion,sourceProof:{...sourceProof,version:libraryVersion},currentTask:{...expired.currentTask,targetUrls:[libraryURL]}};
  assert.equal(currentDispatchSamples(libraryEntry).expiredLeaseSample,null);
 } finally {Date.now=originalNow;}
 console.log('Expired exact editorial pass: no record/release authorization, legacy counts unchanged, explicit renewal diagnostic, same-run renewal and strict stale/refusal/ownership negatives passed.');
 }


// Acceptance diagnostics use the same final sample (no provider, DB or writes).
// A missing literal in actual generated HTML is caught before a request exists;
// source text remains advisory because normal HTML rendering may differ.
{
 const wanted='from the date of manufacture',other=url.replace('example','other');
 const target=(text:string)=>'<html><head><link rel="canonical" href="'+url+'"></head><body><article>'+plain+' '+text+' <a href="'+other+'">Related</a></article></body></html>';
 const checks=[{url,containsText:wanted,internalLinks:[other]}];
 const completeTask={...currentTask,completedAt:null,resultCommitSha:null,
  deploymentVerification:{status:'pending',checkedAt:null,deployedCommitSha:null},
  deliveryHandoff:{state:'none',headSha:null,baseSha:null,prNumber:null,prUrl:null,branch:null,handedOffAt:null}};
 const t={...completeTask,targetUrls:[url,other],acceptanceChecks:checks};
 const base={version,nonSensitive:true,finalHtml:target(wanted)};
 const sameTask={currentTask:t,expectedTaskRevision,workerActor};
 const observed={...base,...sameTask};
 const legacy:any=runDraftWorklist('sample',base);
 const newGood:any=runDraftWorklist('sample',observed);
 assert.deepEqual(newGood,{...legacy,acceptance:{status:'local_generated_assertions_satisfied',assertions:1}});
 const missing={...observed,finalHtml:target('Dates run from manufacture:')};
 const blocked:any=runDraftWorklist('sample',missing);
 assert.equal(blocked.reason,'acceptance_preflight_failed');
 assert.equal(blocked.acceptance.status,'local_generated_assertions_failed');
 assert.equal(blocked.request,undefined);
 for(const finalHtml of [target(wanted).replace('href="'+other+'"','href="https://other.invalid/"'),
   target(wanted).replace('href="'+url+'"','href="'+other+'"'),
   target('Dates run from manufacture:').replace('</body>','<!--'+'x'.repeat(2_000_000)+wanted+'--></body>')]){
  assert.equal((runDraftWorklist('sample',{...observed,finalHtml}) as any).reason,'acceptance_preflight_failed');
 }
 // The existing sample/record/dispatch shape stays unchanged without checks.
 assert.deepEqual(runDraftWorklist('sample',{...base,...sameTask,currentTask:{...t,acceptanceChecks:[]}}),legacy);
 const elsewhere={...t,acceptanceChecks:[{...checks[0],url:other}]};
 assert.deepEqual(runDraftWorklist('sample',{...missing,currentTask:elsewhere}),{
   ...runDraftWorklist('sample',{...base,finalHtml:missing.finalHtml}),acceptance:{status:'no_assertions_for_target'}});
 for(const change of [
  {currentTask:{...t,id:'wrong'}},{currentTask:{...t,revision:99}},{currentTask:{...t,siteId:'other'}},
  {currentTask:{...t,targetUrls:[other]}},{currentTask:{...t,targetUrls:[url,url]}},
  {currentTask:{...t,targetUrls:[url,url.slice(0,-1)]}},
  {currentTask:{...t,targetUrls:[url,url.replace('/example/','/%65xample/')]}},
  {currentTask:{...t,targetUrls:[url,'https://other.antonbase.com/articles/example/']}},
  {currentTask:{...t,targetUrls:[url,url+'?x=1']}},{currentTask:{...t,targetUrls:[url,url+'#x']}},
  {currentTask:{...t,completedAt:new Date().toISOString()}},{currentTask:{...t,resultCommitSha:'a'.repeat(40)}},
  {currentTask:{...t,completedAt:undefined}},{currentTask:{...t,resultCommitSha:undefined}},
  {currentTask:{...t,deploymentVerification:{...t.deploymentVerification,status:'verified'}}},
  {currentTask:{...t,deploymentVerification:{...t.deploymentVerification,checkedAt:new Date().toISOString()}}},
  {currentTask:{...t,deploymentVerification:{...t.deploymentVerification,deployedCommitSha:'a'.repeat(40)}}},
  {currentTask:{...t,deliveryHandoff:{...t.deliveryHandoff,headSha:'a'.repeat(40)}}},
  {currentTask:{...t,recoveryRequired:true}},
  {currentTask:{...t,acceptanceChecks:[{...checks[0],url:'https://other.invalid/'}]}},
  {currentTask:{...t,acceptanceChecks:[{...checks[0],internalLinks:null}]}},
  {currentTask:{...t,history:[{event:'worker_operation_refused'}]}},
  {currentTask:{...t,gitOperationCheckpoint:{phase:'started',runId:version.workerRun}}},
  {currentTask:{...t,deliveryHandoff:{state:'pr_open'}}},{workerActor:'different-worker'}
 ]){
  const unverified:any=runDraftWorklist('sample',{...observed,...change});
  assert.deepEqual(unverified,{...legacy,acceptance:{status:'task_scope_unverified'}});
 }
 // Both sides of a missing/blank identity must not qualify by equality.
 for(const bad of [undefined,'',' ','\t']){
  for(const field of ['taskId','siteId','workerRun'] as const){
   const task=field==='workerRun'?{...t,executionClaim:{...t.executionClaim,runId:bad}}:
    {...t,[field==='taskId'?'id':'siteId']:bad};
   const input={...observed,currentTask:task,version:{...version,[field]:bad}};
   const result:any=runDraftWorklist('sample',input);
   assert.deepEqual(result,{...legacy,acceptance:{status:'task_scope_unverified'}});
  }
 }
 assert.deepEqual(runDraftWorklist('sample',{...observed,version:{...version,revision:'mutable-main'}}),
  {...legacy,acceptance:{status:'task_scope_unverified'}});
 for(const [literal,status] of [
  [wanted,'source_literal_absent_render_unverified'],
  ['具体的な条件','source_literal_present_render_unverified'],
  ['A &amp; B','source_literal_absent_render_unverified']
 ]){
  const result:any=runDraftWorklist('sample',{...draft,currentTask:{...completeTask,acceptanceChecks:[{url,containsText:literal,internalLinks:[other]}]}});
  assert.equal(result.acceptance.status,status);
  assert.deepEqual(result.request,{nonSensitive:true,excerpts:[ss.excerpt]});
 }
 // Encoded and literal source can legitimately differ from final HTML.
 const encodedText=plain+' A & B';
 const encodedDraft={...draft,finalText:encodedText,sourceProof:{...sourceProof,rawTextSha:sha(encodedText),fullSha:sha(encodedText.replace(/\s+/g,' ').trim())},
  currentTask:{...completeTask,acceptanceChecks:[{url,containsText:'A &amp; B',internalLinks:[]}]}};
 assert.equal((runDraftWorklist('sample',encodedDraft) as any).acceptance.status,'source_literal_absent_render_unverified');
 const encodedHtml={...observed,finalHtml:target('A &amp; B'),currentTask:encodedDraft.currentTask};
 assert.equal((runDraftWorklist('sample',encodedHtml) as any).acceptance.status,'local_generated_assertions_satisfied');
 // Native results previously obtained by an exact sample still go through the
 // old record path; the new local diagnostic cannot change their receipt.
 const oldMissingSample:any=runDraftWorklist('sample',{...base,finalHtml:missing.finalHtml});
 const rec={...missing,source,request:oldMissingSample.request,response};
 assert.deepEqual(runDraftWorklist('record',rec),runDraftWorklist('record',{...rec,currentTask:undefined}));
 const dispatchInput={active:raw,siteId:version.siteId,current:[{...rec,state:'awaiting_release',review:(runDraftWorklist('record',rec) as any).review}]};
 const dispatchBefore=runDraftWorklist('dispatch',dispatchInput);
 assert.deepEqual(runDraftWorklist('dispatch',{...dispatchInput,current:dispatchInput.current.map(c=>({...c,currentTask:undefined}))}),dispatchBefore);
 // The actual CLI entry point parses stdin and returns the same block result.
 const child=spawnSync(process.execPath,[...process.execArgv,fileURLToPath(new URL('./editorial-draft-worklist-cli.ts',import.meta.url)),'sample'],
  {input:JSON.stringify(missing),encoding:'utf8',timeout:20000});
 assert.equal(child.status,0,child.stderr);
 assert.deepEqual(JSON.parse(child.stdout),blocked);
 console.log('Pre-native same-target acceptance diagnostic: exact generated literal/links, source-only warning, scope/owner/refusal, old records, CLI stdin passed.');
}

// Qualification detail marker also requires real rendered HTML. Fixture data
// and synthetic scores below are local tests, never live source or receipts.
{
  const qualificationOrigin='https://shikaku.antonbase.com',marker='qualification-doc-body-v1';
  const fixture=JSON.parse(readFileSync(new URL('./fixtures/qualification-docs-public-html.json',import.meta.url),'utf8')) as {
    cases:{url:string;htmlGzipBase64:string;oldExcerptSha:string;expectedFullSha:string;expectedExcerptSha:string}[]
  };
  for(const c of fixture.cases){
    const v={...version,siteId:'wiki-shikaku-wiki',canonicalUrl:c.url,origin:qualificationOrigin};
    const task={...currentTask,siteId:v.siteId,targetUrls:[c.url]};
    const fakePlain={...draft,version:v,currentTask:task,sourceProof:{...sourceProof,version:v}};
    assert.equal(currentEditingSample(fakePlain),null);
    const rendered=currentEditingSample({nonSensitive:true,basis:'rendered_html',version:v,
      finalHtml:gunzipSync(Buffer.from(c.htmlGzipBase64,'base64')).toString('utf8')});
    assert.ok(rendered);assert.equal(rendered.fullSha,c.expectedFullSha);assert.equal(rendered.excerptSha,c.expectedExcerptSha);
    const newSource={...source,excerptSha:c.expectedExcerptSha,bodyExtractorVersion:marker};
    const oldSource={...source,excerptSha:c.oldExcerptSha};
    const req={nonSensitive:true,excerpts:[rendered.excerpt]};
    assert.equal(editingWorkReceipt({version:v,source:oldSource,sample:rendered,request:req,response}),null);
    assert.equal(editingWorkReceipt({version:v,source:{...newSource,bodyExtractorVersion:'unknown'},sample:rendered,request:req,response}),null);
    assert.equal(editingWorkReceipt({version:v,source:newSource,sample:ss,request:{nonSensitive:true,excerpts:[ss.excerpt]},response}),null);
    const good=editingWorkReceipt({version:v,source:newSource,sample:rendered,request:req,response});
    assert.ok(good);
    const row={url:c.url,...newSource,valueRisk:.2,claimRisk:.3};
    const rec={state:'awaiting_release' as const,current:v,currentSample:rendered,review:good};
    const dispatch=(r:any,record:any)=>splitEditorialWorklist([r],v.siteId,new Map([[c.url,record]]));
    assert.equal(dispatch(row,rec).counts.passedAwaitingRelease,1);
    assert.equal(dispatch({...row,bodyExtractorVersion:undefined},rec).counts.passedAwaitingRelease,0);
    assert.equal(dispatch({...row,...oldSource},rec).counts.passedAwaitingRelease,0);
    assert.equal(dispatch(row,{...rec,review:{...receipt,...v,source:newSource},currentSample:ss}).counts.passedAwaitingRelease,0);
    const now=Date.now(),expired={...fakePlain,currentTask:{...task,completedAt:null,resultCommitSha:null,
      deploymentVerification:{status:'pending',checkedAt:null,deployedCommitSha:null},
      deliveryHandoff:{state:'none',headSha:null,baseSha:null,prNumber:null,prUrl:null,branch:null,handedOffAt:null},
      executionClaim:{...task.executionClaim,claimedAt:new Date(now-180000).toISOString(),expiresAt:new Date(now-60000).toISOString()}}};
    assert.equal(currentDispatchSamples(expired).currentSample,null);
    assert.equal(currentDispatchSamples(expired).expiredLeaseSample,null);
  }
  console.log('Qualification doc marker is renderer-only: actual three bodies, stale native source, fabricated source receipt, active/expired dispatch blocked');
}

 // Fair sample-policy Phase E. Normal CLI remains V1; this block's code-owned
 // context stands for an independently authenticated cohort assignment.
 {
 const {
   CLEF_SAMPLE_POLICY_V1: v1,CLEF_SAMPLE_POLICY_V2: v2
 }=await import('../packages/commands/src/editorial-sample-policy.js');
 const run=(...args:Parameters<typeof runDraftWorklist>):any=>runDraftWorklist(...args);
 const now=Date.now(),iso=(ms:number)=>new Date(ms).toISOString();
 const cutoverAt=iso(now-60_000),oldChecked=iso(now-90_000),oldHistoryAt=iso(now-80_000);
 const origin='https://fixture.antonbase.com',url=origin+'/articles/fair-policy/';
 const v={siteId:'fair-fixture',taskId:'fair-task',canonicalUrl:url,origin,revision:'a'.repeat(40),workerRun:'fair-run'};
 const actor='fixture-worker',taskRevision=4,repository='fixture-org/article-repo',sourceRevision='b'.repeat(40);
 const task=(old=false)=>({id:v.taskId,siteId:v.siteId,repo:repository,targetUrls:[url],status:'in_progress',revision:taskRevision,
  history:old?[{event:'draft_editorial_pass_pending_release',actor,at:oldHistoryAt,detail:'not an authority'}]:[],
  executionClaim:{actor,runId:v.workerRun,claimedAt:iso(now-(old?120_000:30_000)),expiresAt:iso(now+600_000)},
  acceptanceChecks:[],gitOperationCheckpoint:null,deliveryHandoff:{state:'none',headSha:null,baseSha:null,prNumber:null,prUrl:null,branch:null,handedOffAt:null},
  deploymentVerification:{status:'pending',checkedAt:null,deployedCommitSha:null},completedAt:null,resultCommitSha:null});
 const h=(s:string)=>createHash('sha256').update(s).digest('hex');
 const row={url,observedAt:iso(now-86_400_000),excerptSha:'9'.repeat(64),fullSha:'8'.repeat(64),valueRisk:.2,claimRisk:.2};
 const source={observedAt:row.observedAt,excerptSha:row.excerptSha,sourceFullSha:row.fullSha,sourceRevision,sourceSamplePolicyVersion:v1};
 const text='実際の比較条件を具体例で説明します。'.repeat(80);
 const html='<link rel="canonical" href="'+url+'"><article><h1>現行比較</h1><p>'+text+'</p></article>';
 const base={version:v,finalHtml:html,nonSensitive:true,currentTask:task(),expectedTaskRevision:taskRevision,workerActor:actor};
 const v2Input={...base,source,candidateSamplePolicyVersion:v2};
 const binding=(input:any)=>({version:structuredClone(input.version),repository,currentTask:structuredClone(input.currentTask),expectedTaskRevision:input.expectedTaskRevision,workerActor:input.workerActor,basis:(input.basis??'rendered_html') as 'rendered_html'|'source_text',candidateArtifactSha:h(input.basis==='source_text'?input.finalText:input.finalHtml),sourceRevision});
 const evidence={binding:binding(v2Input),sourceRow:row,priorAssessmentComplete:true as const,assessedExcerptShas:[row.excerptSha],assessedFullShas:[row.fullSha]};
 const context={candidatePolicy:v2,siteId:v.siteId,cutoverAt,byUrl:new Map([[url,evidence]])} as const;
 const native={mode:'advisory',advisoryOnly:true,model:'@cf/cloudflare/clef-flash',check:'editorial_quality_check',
  primaryRisk:'valueRisk',rubricVersion:'reader-value-v3',cached:false,inputTokens:900,estimatedNeurons:900*3455/1000000,results:[{valueRisk:.15,claimRisk:.2}]};
 const sampleV1=run('sample',base);
 assert.ok(sampleV1.request);assert.ok(!Object.hasOwn(sampleV1,'candidateSamplePolicyVersion'));
 assert.equal(run('sample',{...v2Input,context}).request,undefined,'stdin cannot select V2');
 const sample=run('sample',v2Input,context);assert.equal(sample.candidateSamplePolicyVersion,v2);
 assert.ok(sample.request);assert.notEqual(sample.excerptSha,sampleV1.excerptSha);
 assert.equal(sample.fullSha,sampleV1.fullSha);
 assert.equal(sample.request.excerpts.length,1);
 assert.equal(run('record',{...v2Input,request:sample.request,response:native},context).review,undefined,'no independent native invocation witness');
 const assignment={actor,claimedAt:v2Input.currentTask.executionClaim.claimedAt,expiresAt:v2Input.currentTask.executionClaim.expiresAt,taskRevision};
 const witness={version:structuredClone(v),repository,candidateArtifactSha:h(html),sourceRevision,sourceFullSha:row.fullSha,sourceExcerptSha:row.excerptSha,sourceSamplePolicyVersion:v1,
  fullSha:sample.fullSha,excerptSha:sample.excerptSha,checkedAt:iso(now-1000),assignment:structuredClone(assignment),request:structuredClone(sample.request),response:structuredClone(native)};
 const recordContext={...context,byUrl:new Map([[url,{...evidence,native:witness}]])};
 const r=run('record',{...v2Input,request:sample.request,response:native},recordContext);
 assert.equal(r.state,'editorial_pass_pending_release');const review=r.review!;
 assert.equal(review.source.sourceSamplePolicyVersion,v1);assert.equal(review.candidateSamplePolicyVersion,v2);
 assert.equal(review.source.sourceFullSha,row.fullSha);assert.equal(review.source.sourceRevision,sourceRevision);assert.equal(review.assignment?.actor,actor);assert.equal(review.repository,repository);assert.equal(review.candidateArtifactSha,h(html));
 assert.ok(!Object.hasOwn(sampleV1,'candidateSamplePolicyVersion'));
 // Independent QA repro: a genuine URL context cannot authorize any
 // different self-consistent task/run/actor/revision or changed artifact.
 const forgedV={...v,taskId:'forged-task',workerRun:'forged-run',revision:'c'.repeat(40)};
 const forgedTask={...task(),id:forgedV.taskId,revision:99,executionClaim:{...task().executionClaim,actor:'forged-worker',runId:forgedV.workerRun}};
 const forged={...v2Input,version:forgedV,currentTask:forgedTask,expectedTaskRevision:99,workerActor:'forged-worker'};
 assert.equal(run('sample',forged,context).request,undefined);
 assert.equal(run('record',{...forged,request:sample.request,response:native},recordContext).review,undefined);
 for(const bad of [
  {...v2Input,finalHtml:html+' changed'},{...v2Input,version:{...v,revision:'d'.repeat(40)}},
  {...v2Input,currentTask:{...task(),repo:'other/repo'}},
  {...v2Input,currentTask:{...task(),revision:taskRevision+1},expectedTaskRevision:taskRevision+1},
  {...v2Input,currentTask:{...task(),executionClaim:{...task().executionClaim,expiresAt:iso(now+900_000)}}},
  {...v2Input,source:{...source,sourceRevision:'d'.repeat(40)}}
 ])assert.equal(run('sample',bad,context).request,undefined);
 const directSample=currentEditingSample(v2Input,context)!;assert.ok(directSample);
 assert.equal(editingWorkReceipt({version:v,source,sample:directSample,request:sample.request,response:native}),null,'genuine bound sample is not an independently witnessed invocation');
 // CP started is forbidden for fresh V2 even if acceptanceChecks is empty
 // and the CP comes from the independently established current snapshot.
 const cpInput={...v2Input,currentTask:{...task(),gitOperationCheckpoint:{phase:'started',runId:v.workerRun}}};
 const cpContext={...context,byUrl:new Map([[url,{...evidence,binding:binding(cpInput)}]])};
 assert.equal(run('sample',cpInput,cpContext).request,undefined);
 assert.equal(currentEditingSample(cpInput,cpContext),null);
 // Raw request and response are not authority: actual witness required,
 // exact keys, exact metering, assignment/version/source/artifact.
 assert.equal(run('record',{...v2Input,request:{...sample.request,unexpected:'other'},response:native},recordContext).review,undefined);
 assert.equal(run('record',{...v2Input,request:sample.request,response:{...native,results:[{valueRisk:.01,claimRisk:.01}]}},recordContext).review,undefined);
 for(const badWitness of [
  {...witness,version:forgedV},{...witness,repository:'other/repo'},{...witness,candidateArtifactSha:'0'.repeat(64)},
  {...witness,sourceRevision:'e'.repeat(40)},{...witness,sourceFullSha:'0'.repeat(64)},{...witness,sourceSamplePolicyVersion:v2},
  {...witness,checkedAt:oldChecked},{...witness,assignment:{...assignment,actor:'other'}},
  {...witness,response:{...native,estimatedNeurons:0}},{...witness,response:{...native,extra:'unexpected'}},
  {...witness,request:{...sample.request,extra:'unexpected'}}
 ])assert.equal(run('record',{...v2Input,request:badWitness.request,response:badWitness.response},
  {...recordContext,byUrl:new Map([[url,{...evidence,native:badWitness}]])}).review,undefined);
 // Same full source with policy V2 is a distinct trusted assignment; V1 is
 // not reinterpreted merely by copying a marker into stdin.
 const v2Row={...row,samplePolicyVersion:v2} as const,v2Source={...source,sourceSamplePolicyVersion:v2};
 const currentContext={...context,byUrl:new Map([[url,{...evidence,sourceRow:v2Row}]])};
 assert.ok(runDraftWorklist('sample',{...v2Input,source:v2Source},currentContext).request);
 assert.equal(run('sample',v2Input,currentContext).request,undefined);
 for(const bad of [null,'future',false,v1,undefined])assert.equal(run('sample',{...v2Input,candidateSamplePolicyVersion:bad},context).request,undefined);
 for(const src of [{...source,sourceSamplePolicyVersion:null},{...source,sourceSamplePolicyVersion:'future'},
  {...source,sourceSamplePolicyVersion:v2},{...source,sourceFullSha:undefined},{...source,sourceFullSha:'7'.repeat(64)},
  {...source,samplePolicyVersion:v2}, {...source,bodyExtractorVersion:'wrong'}])
  assert.equal(run('sample',{...v2Input,source:src},context).request,undefined);
 for(const bad of [
  {...evidence,priorAssessmentComplete:false},{...evidence,assessedExcerptShas:[]},
  {...evidence,assessedExcerptShas:[row.excerptSha,row.excerptSha]},
  {...evidence,assessedExcerptShas:[row.excerptSha,sample.excerptSha]},
  {...evidence,assessedFullShas:[row.fullSha,sample.fullSha]}, {...evidence,assessedFullShas:[]},
  {...evidence,sourceRow:{...row,samplePolicyVersion:null}},{...evidence,sourceRow:{...row,fullSha:undefined}}
 ])assert.equal(run('sample',v2Input,{...context,byUrl:new Map([[url,bad]])} as any).request,undefined);
 for(const t of [
  {...task(),executionClaim:{...task().executionClaim,actor:'different'}},{...task(),executionClaim:{...task().executionClaim,expiresAt:iso(now-1)}},
  task(true),{...task(),history:[{event:'authorization_denied'}]},{...task(),gitOperationCheckpoint:{phase:'refused',runId:v.workerRun}},
  {...task(),targetUrls:[url,url]},{...task(),targetUrls:[url,origin+'/articles/fair-policy']},{...task(),resultCommitSha:'a'.repeat(40)},
  {...task(),deploymentVerification:{status:'verified',checkedAt:iso(now),deployedCommitSha:'a'.repeat(40)}}
 ])assert.equal(run('sample',{...v2Input,currentTask:t},context).request,undefined);
 for(const bad of [{...native,cached:true},{...native,cached:undefined},{...native,inputTokens:0},{...native,inputTokens:1.5},
  {...native,estimatedNeurons:-1},{...native,estimatedNeurons:0},{...native,estimatedNeurons:NaN},{...native,extra:'unexpected'},{...native,results:[]},
  {...native,results:[{valueRisk:.1501,claimRisk:.1}]},{...native,rubricVersion:'old'}])
  assert.equal(run('record',{...v2Input,request:sample.request,response:bad},{...recordContext,byUrl:new Map([[url,{...evidence,native:{...witness,response:bad}}]])}).review,undefined);
 assert.equal(run('record',{...v2Input,request:{...sample.request,excerpts:['custom excerpt']},response:native},recordContext).review,undefined);
 const rhtml=finalDraftSample(url,origin,html,v2)!;
 assert.equal(editingWorkReceipt({version:v,source,sample:{...rhtml,candidateSamplePolicyVersion:v2},request:sample.request,response:native}),null,'unbound standalone V2 sample cannot create receipt');
 const missing={...v2Input,currentTask:{...task(),acceptanceChecks:[{url,containsText:'literal not present',internalLinks:[]}]}};
 const missingContext={...context,byUrl:new Map([[url,{...evidence,binding:binding(missing),native:witness}]])};
 assert.equal(run('sample',missing,missingContext).request,undefined);
 assert.equal(currentEditingSample(missing,missingContext),null);
 assert.equal(run('record',{...missing,request:sample.request,response:native},missingContext).review,undefined);
 const goodAcceptance={...v2Input,currentTask:{...task(),acceptanceChecks:[{url,containsText:'現行比較',internalLinks:[]}]}};
 const acceptanceContext={...context,byUrl:new Map([[url,{...evidence,binding:binding(goodAcceptance)}]])};
 assert.ok(run('sample',goodAcceptance,acceptanceContext).request);
 assert.equal(currentEditingSample(goodAcceptance,acceptanceContext),null,'direct API requires actual pure acceptance verifier');
 const txt='現行比較 '+text,sourceProof={version:v,rawTextSha:h(txt),fullSha:h(txt),completeInPublicationOrder:true,
  publicArticleConfirmed:true,candidateSamplePolicyVersion:v2};
 const sourceInput={...v2Input,basis:'source_text',finalHtml:undefined,finalText:txt,sourceProof};
 const sourceContext={...context,byUrl:new Map([[url,{...evidence,binding:binding(sourceInput)}]])};
 const srcSample=run('sample',sourceInput,sourceContext);
 assert.equal(srcSample.fullSha,sample.fullSha);assert.equal(srcSample.excerptSha,sample.excerptSha);
 assert.equal(run('sample',{...sourceInput,sourceProof:{...sourceProof,candidateSamplePolicyVersion:v1}},sourceContext).request,undefined);
 const saved={review,request:sample.request,response:native,repository,candidateArtifactSha:h(html),sourceRevision,sourceFullSha:row.fullSha,checkedAt:iso(now-1000),assignment:review.assignment!};
 const dispatched={...evidence,assessedExcerptShas:[row.excerptSha,sample.excerptSha],assessedFullShas:[row.fullSha,sample.fullSha],saved};
 const dispatchContext={...context,byUrl:new Map([[url,dispatched]])};
 const rec={...v2Input,state:'awaiting_release',review};
 const dispatch=(entry:any,ctx:any,active:any[]=[row])=>run('dispatch',{siteId:v.siteId,active,current:[entry]},ctx);
 assert.equal(dispatch(rec,dispatchContext).counts.passedAwaitingRelease,1);
 assert.equal(dispatch(rec,undefined).counts.passedAwaitingRelease,0);
 assert.equal(dispatch({...rec,review:{...review,valueRisk:.01}},dispatchContext).counts.passedAwaitingRelease,0);
 assert.equal(dispatch(rec,dispatchContext,[row,row]).counts.passedAwaitingRelease,0);
 assert.equal(dispatch(rec,dispatchContext,[{...row,samplePolicyVersion:v2}]).counts.passedAwaitingRelease,0);
 assert.equal(dispatch(rec,dispatchContext,[{...row,fullSha:'2'.repeat(64)}]).counts.passedAwaitingRelease,0);
 for(const s of [{...saved,response:{...native,cached:true}},{...saved,sourceFullSha:'2'.repeat(64)},
  {...saved,checkedAt:oldChecked},{...saved,request:sampleV1.request},
  {...saved,assignment:{...saved.assignment,actor:'other'}}])
  assert.equal(dispatch(rec,{...dispatchContext,byUrl:new Map([[url,{...dispatched,saved:s}]])}).counts.passedAwaitingRelease,0);
 // Actual pre-cutover V1 receipt: old legacy rendered records did not have
 // an assignment in the review itself. Exact protected saved raw/check time,
 // original assignment and canonical typed history event are separate facts.
 const oldBase={...base,currentTask:task(true),source:{observedAt:row.observedAt,excerptSha:row.excerptSha}};
 const oldSample=run('sample',oldBase);
 const oldReview=run('record',{...oldBase,request:oldSample.request,response:native}).review!;
 assert.ok(oldReview);assert.equal(oldReview.candidateSamplePolicyVersion,undefined);
 const oldAssignment={actor,claimedAt:oldBase.currentTask.executionClaim.claimedAt,expiresAt:oldBase.currentTask.executionClaim.expiresAt,taskRevision:taskRevision-1};
 const frozen={review:oldReview,request:oldSample.request,response:{...native,cached:undefined},repository,candidateArtifactSha:h(html),sourceRevision,sourceFullSha:row.fullSha,checkedAt:oldChecked,
  historyAt:oldHistoryAt,assignment:oldAssignment};
 const oldEvidence={...evidence,binding:binding(oldBase),assessedExcerptShas:[row.excerptSha,oldSample.excerptSha],assessedFullShas:[row.fullSha,oldSample.fullSha],saved:frozen};
 const frozenContext={...context,byUrl:new Map([[url,oldEvidence]])};
 const oldRec={...oldBase,state:'awaiting_release',review:oldReview};
 assert.equal(dispatch(oldRec,frozenContext).counts.passedAwaitingRelease,1);
 assert.equal(run('sample',oldBase,frozenContext).request,undefined);
 assert.equal(run('record',{...oldBase,request:oldSample.request,response:native},frozenContext).review,undefined);
 for(const bad of [{...frozen,checkedAt:iso(now-1)},{...frozen,historyAt:undefined},{...frozen,repository:'wrong/repo'},{...frozen,sourceRevision:'f'.repeat(40)},{...frozen,candidateArtifactSha:'0'.repeat(64)},
  {...frozen,historyAt:iso(now-79_999)},{...frozen,sourceFullSha:'2'.repeat(64)},
  {...frozen,request:sample.request},{...frozen,assignment:{...oldAssignment,actor:'different'}}])
  assert.equal(dispatch(oldRec,{...frozenContext,byUrl:new Map([[url,{...oldEvidence,saved:bad}]])}).counts.passedAwaitingRelease,0);
 assert.equal(dispatch({...oldRec,currentTask:{...task(true),history:[{event:'draft_editorial_pass_pending_release',actor:'other',at:oldHistoryAt}] }},frozenContext).counts.passedAwaitingRelease,0);
 assert.equal(dispatch({...oldRec,currentTask:{...task(true),history:[...task(true).history,{event:'authorization_denied'}]}},frozenContext).counts.passedAwaitingRelease,0);
 assert.equal(dispatch(oldRec,frozenContext,[v2Row]).counts.passedAwaitingRelease,0);
 assert.equal(dispatch({...oldRec,review:{...oldReview,candidateSamplePolicyVersion:v2}},frozenContext).counts.passedAwaitingRelease,0);
 console.log('Fair sample-policy Phase E: default V1, trusted V2 source policy, exact fresh native, same-excerpt ban, private frozen V1 and current dispatch proof PASS.');
 }

// Separate synthetic verified-resume regression; no production evidence.
await import('./editorial-resume-smoke.js');
