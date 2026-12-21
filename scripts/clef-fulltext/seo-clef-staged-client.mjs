export const CLEF_PREFLIGHT_AUDIENCE='my-portal:editorial-fulltext-preflight:v1';
const root='/internal/editorial-fulltext-preflight';
const fields=['taskId','canonicalUrl','headSha','baseSha','renderTreeSha','fullSha','fullTextUtf8Bytes','fullText','nonSensitive'];
const readKeys=['taskId','canonicalUrl','headSha','baseSha','renderTreeSha','fullSha','fullTextUtf8Bytes','rubricVersion','policyVersion','policyDigest','requestSha'];
export function createStagedClefClient({approvedServiceOrigin,mintOidcForTrustedRunner,transport=globalThis.fetch, allowQualifiedPass=false}){
 const target=new URL(approvedServiceOrigin);
 if(target.protocol!=='https:'||target.origin!==approvedServiceOrigin||typeof mintOidcForTrustedRunner!=='function')throw Error('Invalid protected Clef origin/issuer configuration');
 // Obtain OIDC only in immutable trusted ci context, never workflows executing PR code.
 const post=async(path,body)=>{
  const token=await mintOidcForTrustedRunner(CLEF_PREFLIGHT_AUDIENCE);
  if(typeof token!=='string'||!token)throw Error('Missing authenticated Clef caller');
  const response=await transport(new URL(path,target),{method:'POST',redirect:'error',cache:'no-store',headers:{'content-type':'application/json',authorization:'Bearer '+token},body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw Error('Clef transport unavailable');
  return response.json();
 };
 return {
  async scoreExactDraft(request,policy){
   try{
    const result=await post(root,Object.fromEntries(fields.map(k=>[k,request[k]])));
    const r=result?.receipt;
    if(result?.mode!=='full_draft_scored'||result.check!=='editorial_fulltext_preflight'||(!['hold','pass'].includes(result.releaseDecision)||result.releaseDecision==='pass'&&allowQualifiedPass!==true)||r?.decision!==result.releaseDecision||
       r.coverageProof!=='exact_request_sent_provider_state_unattested'||r.submittedUtf8Bytes!==request.fullTextUtf8Bytes||
       r.policyVersion!==policy.policyVersion||r.policyDigest!==policy.policyDigest||typeof r.id!=='string'||!r.id||
       fields.slice(0,7).some(k=>r[k]!==request[k]))return {state:'hold',reason:'unverified_staged_result'};
    const expected=Object.fromEntries(readKeys.map(k=>[k,r[k]]));
    const stored=(await post(root+'/receipt',{receiptId:r.id,expected}))?.receipt;
    if(!stored||stored.id!==r.id||stored.evidenceSha!==r.evidenceSha||
       stored.coverageProof!==r.coverageProof||stored.decision!==r.decision||readKeys.some(k=>stored[k]!==r[k]))
      return {state:'hold',reason:'unverified_staged_readback'};
    return {state:stored.decision==='pass'?'qualified_pass_observed':'scored_advisory',releaseDecision:stored.decision,receiptId:r.id,receipt:stored};
   }catch{return {state:'hold',reason:'clef_unavailable'};}
  }
 };
}
