import { z } from 'zod';
import { firestore, value, field } from '../../db/src/firestore.js';

import { canonicalKey, currentFeedback, visibleEditorialQueue, buildFeedback, type EditorialFeedback } from './editorial-public-triage.js';
import { seoTaskGet } from './remote-site-operations.js';
function reviewView(digest:any){
  if(!digest.editorialTriage)return digest;
  const feedback=currentFeedback(Array.isArray(digest.editorialReviewFeedback)?digest.editorialReviewFeedback:[],Date.now());
  const triage=digest.editorialTriage;
  const queue=visibleEditorialQueue(triage,feedback,Date.now());
  return {...digest,editorialTriage:{...triage,queue,reviewFeedback:{total:feedback.length,noMaterialDefect:feedback.filter(r=>r.outcome==='no_material_defect').length,deferred:feedback.filter(r=>r.outcome==='deferred').length,taskCreated:feedback.filter(r=>r.outcome==='task_created').length}},editorialReviewFeedback:feedback};
}
function decode(doc: any) {
  return {
    id: String(doc.name ?? '').split('/').pop(),
    ...Object.fromEntries(Object.entries(doc.fields ?? {}).map(([key, item]) => [key, value(item)]))
  } as any;
}

export const seoPlanningDigestGetShape = {
  siteId: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/)
};
export const seoPlanningDigestListShape = {
  limit: z.number().int().min(1).max(100).default(50)
};

export async function seoPlanningDigestGet(input: unknown) {
  const { siteId } = z.object(seoPlanningDigestGetShape).strict().parse(input);
  try {
    const doc = await firestore(`/seoPlanningDigests/${siteId}`);
    return reviewView(decode(doc));
  } catch (error: any) {
    if (Number(error?.status) === 404) return { siteId, digest: null };
    throw error;
  }
}

export async function seoPlanningDigestList(input: unknown) {
  const args = z.object(seoPlanningDigestListShape).strict().parse(input);
  const result = await firestore(`/seoPlanningDigests?pageSize=${args.limit}&orderBy=generatedAt%20desc`);
  const items = (result.documents ?? []).map((doc: any) => {
    const digest = reviewView(decode(doc));
    return {
      siteId: digest.siteId,
      repository: digest.repository,
      productionUrl: digest.productionUrl,
      generatedAt: digest.generatedAt,
      measurementEnd: digest.measurementEnd,
      ...(digest.measurementUnavailable ? {measurementUnavailable:true} : {}),
      inventoryCount: digest.inventoryCount,
      selectedCount: digest.selectedCount,
      notObservedInComplete90dGscCount: digest.notObservedInComplete90dGscCount,
      statuses: digest.statuses,
      ...(digest.editorialTriage ? { editorialTriage: {status: digest.editorialTriage.status, capturedAt: digest.editorialTriage.capturedAt, inventoryCount: digest.editorialTriage.inventoryCount, attempted: digest.editorialTriage.attempted, scored: digest.editorialTriage.scored, eligibleCount: digest.editorialTriage.eligibleCount ?? null, excludedCount: digest.editorialTriage.excludedCount ?? null, taskSuppressed: digest.editorialTriage.taskSuppressed ?? null, feedbackSuppressed: digest.editorialTriage.feedbackSuppressed ?? 0, reviewFeedback: digest.editorialTriage.reviewFeedback, reused: digest.editorialTriage.reused ?? 0, deferred: digest.editorialTriage.deferred ?? 0, inputTokens: digest.editorialTriage.inputTokens ?? null, estimatedNeurons: digest.editorialTriage.estimatedNeurons ?? null, batchLimit: digest.editorialTriage.batchLimit ?? null, queued: digest.editorialTriage.queue?.length ?? 0, highestRisk: Math.max(0,...(digest.editorialTriage.queue??[]).map((q:any)=>Math.max(q.valueRisk,q.claimRisk))), reason: digest.editorialTriage.reason ?? null} } : {}),
      ...(digest.editorialSourceScan ? { editorialSourceScan: { status: digest.editorialSourceScan.status, capturedAt: digest.editorialSourceScan.capturedAt, candidateFiles: digest.editorialSourceScan.candidateFiles, sampledFiles: digest.editorialSourceScan.sampledFiles, readFiles: digest.editorialSourceScan.readFiles, flaggedFiles: digest.editorialSourceScan.flagged?.length ?? 0, reason: digest.editorialSourceScan.reason ?? null } } : {}),
      ...(digest.bing ? { bing: { status: digest.bing.status, capturedAt: digest.bing.capturedAt, reason: digest.bing.reason ?? null, enrollment: digest.bing.enrollment ?? null, crawl: digest.bing.crawl?.data?.latest ?? null, lastDate: digest.bing.rank?.data?.lastDate ?? null, windows: Object.fromEntries(['current7','previous7','current28','previous28','trailing90'].flatMap(key => { const w = digest.bing.rank?.data?.windows?.[key]; return w ? [[key, { status: w.status, start: w.start, end: w.end, observedDays: w.observedDays, expectedDays: w.expectedDays, metrics: w.metrics ? { clicks: w.metrics.clicks, impressions: w.metrics.impressions, ctr: w.metrics.ctr } : null }]] : []; })) } } : {})
    };
  });
  return { items };
}

export const seoEditorialCandidateReviewShape={
  siteId:z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/),
  url:z.string().url().max(600),
  excerptSha:z.string().regex(/^[a-f0-9]{64}$/),
  fullSha:z.string().regex(/^[a-f0-9]{64}$/),
  outcome:z.enum(['no_material_defect','deferred','task_created']),
  sourceSha:z.string().regex(/^[a-f0-9]{40,64}$/).optional(),
  sourcePath:z.string().min(1).max(240).optional(),
  reason:z.string().trim().min(40).max(700),
  taskId:z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/).optional()
};
export async function seoEditorialCandidateReview(input:unknown){
  const args=z.object(seoEditorialCandidateReviewShape).strict().parse(input);
  if(args.outcome!=='deferred'&&(!args.sourceSha||!args.sourcePath))throw Error('Exact reviewed Git source commit and file are required');
  if(args.outcome==='task_created'){
    if(!args.taskId)throw Error('Existing Task ID required');
    const task=await seoTaskGet({id:args.taskId});
    if(!task||task.siteId!==args.siteId||!['ready','issued','in_progress','completed'].includes(task.status)||!task.targetUrls.some((u:string)=>canonicalKey(u)===canonicalKey(args.url)))throw Error('Task does not match candidate');
  }else if(args.taskId)throw Error('Unexpected Task ID');
  const path='/seoPlanningDigests/'+args.siteId;
  const doc=await firestore(path);
  const d=decode(doc);
  if(d.siteId!==args.siteId||!d.editorialTriage||!doc.updateTime)throw Error('Current candidate digest unavailable');
  const origin=new URL(d.productionUrl).origin,u=new URL(args.url);
  if(u.origin!==origin||u.protocol!=='https:'||u.username||u.password||u.search||u.hash)throw Error('Candidate origin mismatch');
  const records=buildFeedback(d.editorialTriage,Array.isArray(d.editorialReviewFeedback)?d.editorialReviewFeedback:[],args,Date.now());
  // Compare-and-set; never overwrite a newer observation or analytics.
  await firestore(path+'?updateMask.fieldPaths=editorialReviewFeedback&currentDocument.updateTime='+encodeURIComponent(doc.updateTime),{method:'PATCH',body:JSON.stringify({fields:{editorialReviewFeedback:field(records)}})});
  return {siteId:args.siteId,record:records[0],queueRemaining:visibleEditorialQueue(d.editorialTriage,records,Date.now()).length,advisoryOnly:true};
}
