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
