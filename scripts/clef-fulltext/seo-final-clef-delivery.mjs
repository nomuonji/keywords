import {checkFinalArticles} from './seo-final-clef-admission.mjs';

// Configure only in a protected controller; callbacks are deployment-owned.
// The admission checker performs a read. Only the official broker can atomically
// consume the receipt, verify fresh policy/base and operate on the Git target.
// Do not wire this adapter to GitHub's HEAD-only merge API.
export function createFinalDelivery({issuer, broker, artifacts}) {
  return async function finalDelivery(snapshot, phase) {
    if (!issuer || !broker || !artifacts || typeof broker.executeIfCurrent !== 'function') {
      return {state:'hold',reason:'unconfigured_authority'};
    }
    const deps={
      readBuiltHtml:(s,u)=>artifacts.readExactHtml(s,u),
      readFinalCandidate:(s,u)=>artifacts.readApprovedExactArticle(s,u),
      readCurrentSnapshot:()=>artifacts.readCurrentSnapshot(),
      readAuthoritativePolicy:q=>issuer.readCurrentPolicy(q),
      readAuthoritativeDecision:(q,p)=>issuer.readVerifiedDecision(q,p),
      verifyProviderCoverage:(r,i)=>issuer.verifyWholeInput(r,i)
    };
    const result=await checkFinalArticles(snapshot,deps,phase);
    if(result.state!=='evidence_current')return result;
    try {
      const action=await broker.executeIfCurrent({
        phase,taskId:snapshot.taskId,revision:snapshot.revision,headSha:snapshot.headSha,
        baseSha:snapshot.baseSha,renderTreeSha:snapshot.renderTreeSha,policyVersion:snapshot.policyVersion,
        policyDigest:snapshot.policyDigest,htmlUrls:[...snapshot.htmlUrls],receiptIds:[...result.receiptIds]
      });
      // Transport errors/ambiguous writes must be reconciled read-only, not retried.
      if(action?.state==='committed'&&typeof action.operationId==='string'&&action.operationId)
        return {state:'committed',operationId:action.operationId};
      if(action?.state==='held')return {state:'hold',reason:'broker_stale_or_unready'};
      return {state:'unknown',reason:'broker_write_unconfirmed'};
    }catch{return {state:'unknown',reason:'broker_write_unconfirmed'};}
  };
}
