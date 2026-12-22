// Keywords delivery side, MY-46. No tokens, destinations, network fallback or fixture provider.
import {createHash} from 'node:crypto';
export const digest=s=>createHash('sha256').update(s,'utf8').digest('hex');
const H40=/^[a-f0-9]{40}$/,H64=/^[a-f0-9]{64}$/;
const text=v=>typeof v==='string'&&v.trim().length>0;
const hex=(v,re)=>typeof v==='string'&&re.test(v);
const risk=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=1;
const required=(v,msg)=>{if(!v)throw Error(msg);};
const coords=['taskId','canonicalUrl','headSha','baseSha','renderTreeSha','fullSha','fullTextUtf8Bytes'];
const match=(a,b,keys)=>a&&b&&keys.every(k=>Object.hasOwn(a,k)&&Object.hasOwn(b,k)&&a[k]===b[k]);
const okUrl=(s,origin)=>{try{let u=new URL(s);return u.protocol==='https:'&&u.origin===origin&&!u.search&&!u.hash&&!u.username&&!u.password&&u.href===s;}catch{return false;}};
// deps are trusted controller code, never workflow dispatch/task/article-supplied.
// readFinalCandidate returns protected artifact metadata, readBuiltHtml is exact-build capture.
// Ids are not bearer capabilities. readAuthoritativeDecision must authenticate to the trusted issuer,
// validate persisted decision integrity/expiry/revocation, return the current decision, never an HTTP cache.
// No fallback to arbitrary candidate text, excerpts, self-reviews or a previous round's CI.
export function checkFinalArticles(snapshot,deps,phase){ return validate(snapshot,deps,phase); }
async function validate(snapshot,deps,phase,repairUrl){
 try {
  required(repairUrl === undefined ? ['direct_merge','central_handoff','central_merge'].includes(phase) : phase==='rewrite_queue','phase');
  const {taskId,headSha,baseSha,renderTreeSha,revision,origin,htmlUrls,policyVersion,policyDigest}=snapshot;
  required(text(taskId)&&[headSha,baseSha,renderTreeSha].every(v=>hex(v,H40))&&Number.isSafeInteger(revision)&&revision>0&&text(policyVersion)&&hex(policyDigest,H64),'identity');
  required(deps&&typeof deps.readFinalCandidate==='function'&&typeof deps.readBuiltHtml==='function'&&typeof deps.readAuthoritativeDecision==='function'&&typeof deps.readCurrentSnapshot==='function'&&typeof deps.verifyProviderCoverage==='function'&&typeof deps.readAuthoritativePolicy==='function','trusted_dependency_unavailable');
  required(Array.isArray(htmlUrls)&&htmlUrls.length>0&&htmlUrls.length<=4&&new Set(htmlUrls).size===htmlUrls.length&&htmlUrls.every(u=>okUrl(u,origin)),'html_target_set');
  const currentPolicy=await deps.readAuthoritativePolicy({taskId,origin,phase});
  required(currentPolicy?.policyVersion===policyVersion&&currentPolicy?.policyDigest===policyDigest,'policy_not_current');
  if(repairUrl!==undefined)required(htmlUrls.includes(repairUrl),'html_target_set');
  const ids=[];
  for(const url of repairUrl===undefined?htmlUrls:[repairUrl]){
   const f=await deps.readFinalCandidate(snapshot,url);
   required(f&&f.nonSensitive===true&&f.canonicalUrl===url&&match(f,snapshot,['taskId','headSha','baseSha','renderTreeSha'])&&hex(f.renderedHtmlSha,H64)&&typeof f.fullText==='string'&&f.fullText.isWellFormed()&&text(f.fullText)&&hex(f.fullSha,H64)&&digest(f.fullText)===f.fullSha,'final_artifact');
   const n=Buffer.byteLength(f.fullText,'utf8');
   required(n>0&&n<=12000&&f.fullTextUtf8Bytes===n,'fulltext_bytes');
   const h=await deps.readBuiltHtml(snapshot,url);
   required(h&&h.canonicalUrl===url&&typeof h.html==='string'&&h.html.isWellFormed()&&digest(h.html)===f.renderedHtmlSha,'built_html_mismatch');
   // Re-read per target, per attempt, including when central_ci_passed is cached.
   const d=await deps.readAuthoritativeDecision(Object.fromEntries(coords.map(k=>[k,f[k]])),{policyVersion,policyDigest});
   const r=d?.receipt;required(['fulltext_evaluated','full_draft_scored'].includes(d?.mode)&&d.check==='editorial_fulltext_preflight'&&d.releaseDecision==='pass'&&r?.decision==='pass'&&match(r,f,coords),'formal_pass_missing');
   const staged=d.mode==='full_draft_scored';
   required((staged ? r.submittedUtf8Bytes===n&&Number.isSafeInteger(r.localInputTokensUpperBound)&&r.localInputTokensUpperBound>=r.inputTokens&&r.coverageProof==='exact_request_sent_provider_state_unattested' : r.scoredUtf8Bytes===n&&r.providerProof==='service-observed-exact-request-not-provider-attestation')&&r.rubricVersion==='clef-complete-rendered-article-v1'&&r.policyVersion===policyVersion&&r.policyDigest===policyDigest&&r.model==='@cf/cloudflare/clef-flash'&&text(r.id)&&hex(r.evidenceSha,H64)&&hex(r.requestSha,H64)&&risk(r.claimRisk)&&risk(r.valueRisk)&&Number.isSafeInteger(r.inputTokens)&&r.inputTokens>0&&text(r.reservationId)&&!ids.includes(r.id),'incomplete_receipt');
   required(await deps.verifyProviderCoverage(r,{requestSha:r.requestSha,fullSha:f.fullSha,fullTextUtf8Bytes:n,policyVersion,policyDigest})===true,'provider_full_coverage_unverified');
   // Preserve the public queue's <=0.10 reader-value rule in addition to the issuer's formal decision.
   if(repairUrl!==undefined)required(r.valueRisk<=0.10,'draft_value_risk');
   ids.push(r.id);
  }
  const latestPolicy=await deps.readAuthoritativePolicy({taskId,origin,phase});
  required(match(latestPolicy,currentPolicy,['policyVersion','policyDigest']),'policy_not_current');
  const now=await deps.readCurrentSnapshot();
  required(match(now,snapshot,['taskId','headSha','baseSha','renderTreeSha','revision','origin','policyVersion','policyDigest'])&&Array.isArray(now.htmlUrls)&&now.htmlUrls.length===htmlUrls.length&&htmlUrls.every((v,i)=>now.htmlUrls[i]===v),'stale_candidate');
  return {state:'evidence_current',phase,receiptIds:ids}; // not a merge grant; existing policy/leases still apply
 }catch(e){const known=new Set(['phase','identity','trusted_dependency_unavailable','html_target_set','final_artifact','fulltext_bytes','built_html_mismatch','formal_pass_missing','incomplete_receipt','provider_full_coverage_unverified','policy_not_current','stale_candidate','draft_value_risk']);return {state:'hold',reason:known.has(e?.message)?e.message:'dependency_unavailable'};}
}


// Read-only overlay on the actionable candidates. Never mutate the public queue, delete
// score history, declare a release or grant a merge. Call for dispatch on fresh data;
// no persisted exclusion remains when a draft changes or a delivery is withdrawn.
// revisionsByUrl is the bounded list of in-flight drafts from the authorized project
// controller. It is just a hint: readCurrentRewrite must independently read the current,
// authenticated, nonwithdrawn draft, bound to the same public observation. It returns
// {snapshot, deliveryState, publicObservedAt, publicExcerptSha} or null. The completion
// revision must change whenever content, task ownership, state or evidence changes.
export async function projectDraftRepairQueue(publicRouting,revisionsByUrl,deps){
 const active=[],passedAwaitingRelease=[];
 const candidates=publicRouting?.activeReviewQueue;
 if(!Array.isArray(candidates)||!publicRouting?.counts||publicRouting.coverage==='unavailable'||
    candidates.length!==publicRouting.counts.actionable||
    new Set(candidates.map(q=>q.url)).size!==candidates.length)
   return {state:'unavailable',activeReviewQueue:null,passedAwaitingRelease:[]};
 for(const q of candidates){
  let current=null;
  try{
   const id=revisionsByUrl?.get(q.url);
   if(!text(id)||!hashable(q.excerptSha)||!Number.isFinite(Date.parse(q.observedAt))||typeof deps?.readCurrentRewrite!=='function')throw Error();
   const read=()=>deps.readCurrentRewrite(id,q.url);
   const applicable=r=>r?.snapshot?.taskId===id&&r.deliveryState==='ready_to_publish'&&
    r.publicObservedAt===q.observedAt&&r.publicExcerptSha===q.excerptSha;
   const before=await read();
   if(!applicable(before))throw Error();
   const snapshot=before.snapshot;
   const verdict=await validate(snapshot,{...deps,readCurrentSnapshot:async()=>{const r=await read();return applicable(r)?r.snapshot:null;}},'rewrite_queue',q.url);
   if(verdict.state==='evidence_current')current={url:q.url,taskId:id,headSha:snapshot.headSha,
    renderTreeSha:snapshot.renderTreeSha,revision:snapshot.revision,receiptId:verdict.receiptIds[0]};
  }catch{/* fail open to editorial work, never hide a row on a read or schema failure */}
  if(current)passedAwaitingRelease.push(current);else active.push(q);
 }
 return {state:'available',activeReviewQueue:active,passedAwaitingRelease};
}
const hashable=v=>typeof v==='string'&&H64.test(v);

// Adapter for the staged publisher: the protected authoring controller provides the
// CURRENT rewrite (with version, lifecycle, public-source observation and receipt pin)
// and render. The only scoring-service call here is its authoritative receipt read.
// Never bind these ports to worker comments, request fields, PR-controlled workflows,
// or public CMS approvals. Missing registration leaves every article in the worklist.
export function createDraftQueueReader({artifacts,issuer,receiptClient}={}){
 return (publicRouting,hints)=>projectDraftRepairQueue(publicRouting,hints,{
  readCurrentRewrite:(taskId,url)=>artifacts.readCurrentRewrite(taskId,url),
  readFinalCandidate:(snapshot,url)=>artifacts.readApprovedExactArticle(snapshot,url),
  readBuiltHtml:(snapshot,url)=>artifacts.readExactHtml(snapshot,url),
  readAuthoritativePolicy:q=>issuer.readCurrentPolicy(q),
  verifyProviderCoverage:(receipt,identity)=>issuer.verifyWholeInput(receipt,identity),
  readAuthoritativeDecision:async (coords,policy)=>{
   const row=await artifacts.readCurrentRewrite(coords.taskId,coords.canonicalUrl);
   const pin=row?.receiptPins?.find(x=>x?.expected?.canonicalUrl===coords.canonicalUrl);
   const e=pin?.expected;
   if(!e||row.deliveryState!=='ready_to_publish'||!match(e,coords,Object.keys(coords))||
      !match(e,policy,['policyVersion','policyDigest']))return null;
   return receiptClient.readQualifiedDraftDecision(pin);
  }
 });
}
