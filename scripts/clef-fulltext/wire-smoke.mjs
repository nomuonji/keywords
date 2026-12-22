import assert from 'node:assert/strict';
import {createStagedClefClient,CLEF_PREFLIGHT_AUDIENCE} from './seo-clef-staged-client.mjs';
import {createFinalDelivery} from './seo-final-clef-delivery.mjs';
const req={taskId:'t',canonicalUrl:'https://x.invalid/a/',headSha:'a'.repeat(40),baseSha:'b'.repeat(40),renderTreeSha:'c'.repeat(40),fullSha:'d'.repeat(64),fullTextUtf8Bytes:3,fullText:'古',nonSensitive:true};
const p={policyVersion:'test',policyDigest:'e'.repeat(64)};
const r={...req,...p,id:'one',evidenceSha:'f'.repeat(64),rubricVersion:'clef-complete-rendered-article-v1',requestSha:'1'.repeat(64),decision:'hold',submittedUtf8Bytes:3,coverageProof:'exact_request_sent_provider_state_unattested'};
delete r.fullText;delete r.nonSensitive;
let writes=0;
assert.equal((await createFinalDelivery({broker:{executeIfCurrent:async()=>writes++}})(req,'central_merge')).state,'hold');
assert.equal(writes,0);
for(const forged of ['none','pass','qualified','stale','missing']){
 let n=0;
 const c=createStagedClefClient({approvedServiceOrigin:'https://example.invalid',allowQualifiedPass:forged==='qualified',mintOidcForTrustedRunner:async aud=>{assert.equal(aud,CLEF_PREFLIGHT_AUDIENCE);return 'test-only';},
 transport:async(u,o)=>{n++;assert.equal(o.redirect,'error');const body=JSON.parse(o.body);const served=forged==='qualified'?{...r,decision:'pass'}:r;if(n===1){assert.equal(u.pathname,'/internal/editorial-fulltext-preflight');assert.deepEqual(body,req);return {ok:true,json:async()=>({mode:'full_draft_scored',check:'editorial_fulltext_preflight',releaseDecision:['pass','qualified'].includes(forged)?'pass':'hold',receipt:served})};}
 assert.equal(u.pathname,'/internal/editorial-fulltext-preflight/receipt');assert.equal(body.expected.policyDigest,p.policyDigest);assert.equal(body.expected.fullText,undefined);
 return {ok:true,json:async()=>({receipt:forged==='missing'?null:{...served, ...(forged==='stale'?{policyDigest:'wrong'}:{})}})};}});
 const out=await c.scoreExactDraft(req,p);assert.equal(out.state,forged==='none'?'scored_advisory':forged==='qualified'?'qualified_pass_observed':'hold');if(forged==='none')assert.equal(out.releaseDecision,'hold');
}
console.log('5 wire cases plus unconfigured broker hold passed; no live call.');

import {projectDraftRepairQueue,checkFinalArticles,digest} from './seo-final-clef-admission.mjs';
const a=req.canonicalUrl,b='https://x.invalid/b/',sourceAt='2026-12-21T00:00:00Z',sourceSha=digest('old excerpt'),html='<article>承認済み本文候補</article>',body='承認済み本文候補';
const publicInput={coverage:'partial',counts:{actionable:2,clefPassCurrent:0},activeReviewQueue:[a,b].map(url=>({url,observedAt:sourceAt,excerptSha:sourceSha,valueRisk:.32,claimRisk:.3}))};
const original=JSON.stringify(publicInput);
const snap={...req,...p,revision:3,htmlUrls:[a,b],origin:'https://x.invalid'};
const final={...req,fullText:body,fullSha:digest(body),fullTextUtf8Bytes:Buffer.byteLength(body),renderedHtmlSha:digest(html)};
const receipt={...final,...p,decision:'pass',id:'earned',model:'@cf/cloudflare/clef-flash',rubricVersion:'clef-complete-rendered-article-v1',evidenceSha:'4'.repeat(64),requestSha:'5'.repeat(64),reservationId:'reserved',inputTokens:500,scoredUtf8Bytes:final.fullTextUtf8Bytes,providerProof:'service-observed-exact-request-not-provider-attestation',claimRisk:.2,valueRisk:.1};
const result={mode:'fulltext_evaluated',check:'editorial_fulltext_preflight',releaseDecision:'pass',receipt};
for(const mode of ['pass','risk','excerpt','unverified','stale_sha','draft_changed','policy_changed','released','failed','withdrawn','ledger_error','wrong_observation','no_hint','revoked']){
 let reads=0,policies=0;
 const deps={
  readCurrentRewrite:async()=>{reads++;if(mode==='ledger_error')throw Error('sample');
   return {snapshot:{...snap,revision:mode==='draft_changed'&&reads>1?4:3},deliveryState:['failed','released','withdrawn'].includes(mode)&&reads>1?mode:'ready_to_publish',publicObservedAt:sourceAt,publicExcerptSha:mode==='wrong_observation'?digest('new'):sourceSha};},
  readFinalCandidate:async()=>final,readBuiltHtml:async()=>({canonicalUrl:a,html}),
  readAuthoritativePolicy:async()=>({...p,policyDigest:mode==='policy_changed'&&++policies>1?'0'.repeat(64):p.policyDigest}),
  readAuthoritativeDecision:async()=>({...result,releaseDecision:mode==='revoked'?'hold':'pass',mode:mode==='excerpt'?'advisory':result.mode,receipt:{...receipt,valueRisk:mode==='risk'?.101:.1,fullSha:mode==='stale_sha'?digest('stale'):final.fullSha}}),
  verifyProviderCoverage:async()=>mode!=='unverified'
 };
 const hint=new Map(mode==='no_hint'?[]:[[a,'t']]);
 const view=await projectDraftRepairQueue(publicInput,hint,deps);
 assert.equal(view.state,'available');assert.equal(view.passedAwaitingRelease.length,mode==='pass'?1:0,mode);
 assert.deepEqual(view.activeReviewQueue.map(q=>q.url),mode==='pass'?[b]:[a,b],mode);
 assert.equal(JSON.stringify(publicInput),original,mode);
}
assert.equal((await projectDraftRepairQueue({...publicInput,coverage:'unavailable'},new Map(),{})).state,'unavailable');
assert.equal((await checkFinalArticles(snap,{},'rewrite_queue')).reason,'phase');
console.log('14 revision queue cases passed; original public counts unmodified, no live calls.');

import {createDraftQueueReader} from './seo-final-clef-admission.mjs';
const expected=Object.fromEntries(['taskId','canonicalUrl','headSha','baseSha','renderTreeSha','fullSha','fullTextUtf8Bytes','rubricVersion','policyVersion','policyDigest','requestSha'].map(k=>[k,receipt[k]]));
let nfetch=0;
for(const mode of ['qualified','unregistered','denied','mismatched_pin','revoked','unknown_issuer','limit']){
 const readCurrentRewrite=async()=>({snapshot:snap,deliveryState:'ready_to_publish',publicObservedAt:sourceAt,publicExcerptSha:sourceSha,
  receiptPins:[{id:receipt.id,expected:{...expected, ...(mode==='mismatched_pin'?{fullSha:'7'.repeat(64)}:{})}}]});
 const stored={...receipt,submittedUtf8Bytes:final.fullTextUtf8Bytes,localInputTokensUpperBound:700,coverageProof:'exact_request_sent_provider_state_unattested',decision:mode==='revoked'?'hold':'pass'};
 const start=nfetch;
 const receiptClient=createStagedClefClient({approvedServiceOrigin:'https://example.invalid',allowQualifiedPass:mode!=='denied',mintOidcForTrustedRunner:async audience=>{assert.equal(audience,CLEF_PREFLIGHT_AUDIENCE);return 'test-only';},transport:async(url,req)=>{
  nfetch++;assert.equal(url.pathname,'/internal/editorial-fulltext-preflight/receipt');assert.equal(req.redirect,'error');assert.equal(req.method,'POST');
  assert.deepEqual(JSON.parse(req.body),{receiptId:receipt.id,expected}); // No article, score request or fallback.
  return {ok:mode!=='limit',status:mode==='limit'?429:200,json:async()=>({receipt:stored})};
 }});
 const lookup=createDraftQueueReader(mode==='unregistered'?{}:{
  artifacts:{readCurrentRewrite,readApprovedExactArticle:async()=>final,readExactHtml:async()=>({canonicalUrl:a,html})},
  issuer:{readCurrentPolicy:async()=>p,verifyWholeInput:async()=>mode!=='unknown_issuer'},receiptClient
 });
 const v=await lookup(publicInput,new Map([[a,'t']]));
 assert.equal(v.passedAwaitingRelease.length,mode==='qualified'?1:0,mode);
 assert.equal(nfetch-start,['qualified','revoked','unknown_issuer','limit'].includes(mode)?1:0,mode);
}
console.log('7 receipt-only adapter cases passed, with zero score calls and zero retries.');
