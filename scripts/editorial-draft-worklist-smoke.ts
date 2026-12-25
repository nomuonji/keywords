import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { finalDraftSample } from '../packages/commands/src/editorial-public-triage.js';
import { currentEditingSample, editingWorkReceipt, splitEditorialWorklist } from '../packages/commands/src/editorial-draft-worklist.js';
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
