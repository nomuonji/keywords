import type {SeoTaskRecord} from '../packages/db/src/site-operations-schema.js';
import {recordedPreparedSubjectProbe} from './seo-prepared-ref-handoff-gate.js';

/** Purely negative fast path (no cache). A snapshot can exclude work, not authorize it.
 * Every eligible task still gets a live registry read and all downstream freshness checks. */
export async function selectDeliverySite<T extends {id:string;status:string;repository:string|null}>(
  task:SeoTaskRecord, readSite:(id:string)=>Promise<T>
) {
  const h=task.deliveryHandoff;
  if(task.status!=='in_progress'||!['push_pending','branch_ready','pr_open'].includes(h?.state??'none'))
    return {kind:'ineligible' as const};
  // Ordinary prepared lastError already fails preflight. Preserve the controller's
  // exact, read-only subject-reconciliation exception; never create a retry right.
  if(h.state==='push_pending' && h.validationSummary?.startsWith('Action-Ref-Handoff: v1\n') &&
     h.lastError && !recordedPreparedSubjectProbe(task)) return {kind:'unresolved_prepared_error' as const};
  const site=await readSite(task.siteId);
  if(site.id!==task.siteId||site.status!=='active'||site.repository!==task.repo) return {kind:'unmapped' as const};
  return {kind:'eligible' as const,site};
}
