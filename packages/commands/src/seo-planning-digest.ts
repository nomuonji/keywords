import { siteEditorialWorklist } from './editorial-site-worklist.js';
import { describePlanningDigestCapacity, MAX_ENCODED_PLANNING_DIGEST_BYTES } from './seo-planning-digest-capacity.js';
import { createHash } from 'node:crypto';
import { settleEditorialScope } from './editorial-scope-deadline.js';
import { z } from 'zod';
import { firestore, firestoreEditorialScopeRead, FirestoreError, field, value, routeFirestoreRequest, firestoreDocumentNameFor, markEditorialScopeHardTimeout, EDITORIAL_OWNERSHIP_SCOPE_TASK_PROJECTION, EDITORIAL_SCOPE_TASK_LIMIT } from '../../db/src/firestore.js';
import { canonicalKey, publicArticleUrl, articleRoute } from './editorial-public-triage.js';
import { readEditorialRepairRouting } from './editorial-repair-queue.js';
import { editorialSampleCohort, admittedEditorialSamplePolicyContext } from './editorial-sample-policy-cohort.js';
import { reserveV2DigestCapacity, editorialV2StorageReserveBound } from './editorial-staged-prefix.js';
import { EDITORIAL_PORTFOLIO_RECEIPT_PATH, readEditorialPortfolioReceipt } from './editorial-portfolio-receipt.js';

function decode(doc: any) {
  return {
    id: String(doc.name ?? '').split('/').pop(),
    ...Object.fromEntries(Object.entries(doc.fields ?? {}).filter(([key]) => key !== 'editorialReviewFeedback' && key !== 'editorialDigestCapacity').map(([key, item]) => [key, value(item)]))
  } as any;
}

export const seoPlanningDigestGetShape = {
  siteId: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/),
  editorialWorklist: z.boolean().optional()
};
export const seoPlanningDigestListShape = {
  limit: z.number().int().min(1).max(100).default(50)
};

type ScopePhase='digest_read'|'digest_decode'|'scope_verify'|'task_query'|'alias_check'|'digest_finish';
const noScopeTrace=(_phase:ScopePhase)=>{};
const noHistoricalDigest=(_digest:Record<string,unknown>)=>{};
export async function seoPlanningDigestGet(input: unknown) {
  const { siteId, editorialWorklist } = z.object(seoPlanningDigestGetShape).strict().parse(input);
  if(editorialWorklist!==true)return readPlanningDigest(siteId,false,undefined,noScopeTrace,noHistoricalDigest);
  // Same one shared elapsed budget and signal: a hard completion fallback
  // never grants a retry or allows late I/O to continue into another read.
  const scopeSignal=AbortSignal.timeout(60_000);
  const started=performance.now(),durations:Partial<Record<ScopePhase,number>>={};
  let phase:ScopePhase='digest_read',last=started,done=false,hardFallback=false;
  let historicalDigest:Record<string,unknown>|undefined;
  // Preserve the existing historical-only digest shape if the later scope
  // hangs. Detach its top-level object before any scoped result is assigned;
  // a late completion cannot mutate this fallback into fresh ownership proof.
  const retainHistorical=(digest:Record<string,unknown>)=>{if(!done)historicalDigest={...digest};};
  const trace=(next:ScopePhase)=>{
    if(done)return;
    const at=performance.now();durations[phase]=(durations[phase]??0)+Math.round(at-last);
    phase=next;last=at;
  };
  const unavailable=()=>{
    hardFallback=true;markEditorialScopeHardTimeout(scopeSignal);
    const reason=phase==='digest_read'||phase==='digest_decode'?'digest_timeout':phase==='alias_check'?'scope_or_alias':'query_timeout';
    const editorialWorklist={status:'unavailable' as const,activeReviewQueue:[],reason,scopedRepairQueue:null,
      ...(reason==='scope_or_alias'?{scopeDiagnostic:'deadline' as const}:{})};
    return historicalDigest?{...historicalDigest,editorialWorklist}:{siteId,status:'unavailable' as const,editorialWorklist};
  };
  let outcome:'error'|'available'|'unavailable'|'no_worklist'='error';
  try{
    let result=await settleEditorialScope(scopeSignal,()=>readPlanningDigest(siteId,true,scopeSignal,trace,retainHistorical),unavailable);
    // Never accept a late positive scope, even if an underlying implementation
    // managed to resolve after cancellation but before the completion grace.
    if(scopeSignal.aborted&&(result?.editorialWorklist?.status==='site_tasks_verified'||result?.editorialWorklist?.status==='digest'))result=unavailable();
    outcome=result?.editorialWorklist?.status==='site_tasks_verified'||result?.editorialWorklist?.status==='digest'?'available':
      result?.editorialWorklist?.status==='unavailable'?'unavailable':'no_worklist';
    return result;
  }finally{
    const at=performance.now();durations[phase]=(durations[phase]??0)+Math.round(at-last);done=true;
    // Bounded diagnostic only: no raw document, URL, request, credentials,
    // task identity or upstream error. Does not affect the returned result.
    try{console.info(JSON.stringify({event:'editorial_scope_timing',siteKey:createHash('sha256').update(siteId).digest('hex').slice(0,12),
      phase,elapsedMs:Math.round(at-started),phaseMs:durations,hardFallback,signalAborted:scopeSignal.aborted,outcome}));}catch{}
  }
}

async function readPlanningDigest(siteId:string,editorialWorklist:boolean,scopeSignal:AbortSignal|undefined,trace:(phase:ScopePhase)=>void,retainHistorical:(digest:Record<string,unknown>)=>void){
  let readingDigest=true;
  try {
    const path=`/seoPlanningDigests/${siteId}`;
    const doc = scopeSignal?await firestoreEditorialScopeRead(path,undefined,scopeSignal):await firestore(path);
    readingDigest=false;trace('digest_decode');
    const digest = decode(doc);
    // The same existing exact document read supplies the encoded byte budget,
    // even for private fields excluded from decode(). Never return contents.
    try{
      if(digest.siteId===siteId&&doc?.fields&&doc.name===firestoreDocumentNameFor(routeFirestoreRequest(path),path.slice(1)))
        digest.editorialDigestCapacity=describePlanningDigestCapacity(doc.fields);
    }catch{/* diagnostic unavailable; never return a stored/spoofed diagnostic */}
    if (digest.editorialTriage) {
      const triage = digest.editorialTriage;
      digest.editorialTriage = {...triage, historicalScoredRows:triage.queue?.length ?? 0, repairQueue:readEditorialRepairRouting(triage,canonicalKey)};
      if(editorialWorklist===true && digest.siteId===siteId) {
        let taskQueryInit:RequestInit|undefined;
        let completedTaskQuery:{query:unknown;response:unknown;parent:string;digestName:string}|undefined;
        const proveTaskParent=(names:readonly string[])=>{
          if(!taskQueryInit)return false;
          const routed=routeFirestoreRequest(':runQuery',taskQueryInit);
          const expectedParent=firestoreDocumentNameFor(routed,'seoTasks/_scopeProof').slice(0,-'_scopeProof'.length);
          return names.length>0&&names.every(name=>name.startsWith(expectedParent)&&
            /^[^/]+$/.test(name.slice(expectedParent.length)));
        };
        // A zero-row response has no document names. Bind it instead to
        // the successful authenticated, exact-site Task query and the digest
        // returned from the very same routed project/default database.
        const proveEmptyTaskQuery=(query:unknown,response:unknown)=>{
          const q=(query as any)?.structuredQuery;
          const proof=completedTaskQuery;
          return !!proof&&proof.query===query&&proof.response===response&&!scopeSignal!.aborted&&
            taskQueryInit?.body===JSON.stringify(query)&&doc.name===proof.digestName&&
            /^projects\/[^/]+\/databases\/\(default\)\/documents\/seoTasks$/.test(proof.parent)&&
            q?.where?.fieldFilter?.value?.stringValue===siteId&&q.limit===EDITORIAL_SCOPE_TASK_LIMIT&&
            JSON.stringify(q.select?.fields)===JSON.stringify(EDITORIAL_OWNERSHIP_SCOPE_TASK_PROJECTION.map(fieldPath=>({fieldPath})));
        };
        retainHistorical(digest);trace('scope_verify');
        digest.editorialWorklist=await siteEditorialWorklist(siteId,digest.productionUrl,triage,
          async body=>{
            const init={method:'POST',body:JSON.stringify(body)};
            taskQueryInit=init;trace('task_query');
            const routed=routeFirestoreRequest(':runQuery',init);
            const parent=firestoreDocumentNameFor(routed,'seoTasks/_scopeProof').replace(/\/_scopeProof$/,'');
            const digestName=firestoreDocumentNameFor(routed,'seoPlanningDigests/'+siteId);
            const rows=await firestoreEditorialScopeRead(':runQuery',init,scopeSignal!);
            completedTaskQuery={query:body,response:rows,parent,digestName};trace('scope_verify');return rows;
          },Date.now(),digest.repository,async(source,scope,names,report)=>{
            // No extra DB call: bind the complete task snapshot to the actual
            // routed project/database before a single read-only alias probe.
            if(!proveTaskParent(names))return null;
            trace('alias_check');
            try{
              scopeSignal!.throwIfAborted();
              report('alias_source_unproven');
              const {verifyLivePagesAliasScope}=await import('./editorial-live-pages-alias.js');
              return await verifyLivePagesAliasScope(source,scope,scopeSignal!,report);
            }finally{if(scopeSignal!.aborted)report('deadline');trace('scope_verify');}
          },proveTaskParent,proveEmptyTaskQuery);
        trace('digest_finish');
        // The context is optional, derived only in this existing authenticated
        // scoped response. Empty cohort produces no new output or read. Use
        // every actual persisted field for the capacity proof (decode() omits
        // editorialReviewFeedback for presentation, not for storage).
        const now=Date.now(),entry=editorialSampleCohort({id:siteId,repository:digest.repository,productionUrl:digest.productionUrl},now);
        if(entry?.phase==='public_and_worker'&&triage.samplePolicyAdmission!==undefined&&doc.updateTime&&!scopeSignal!.aborted){
          try{
            const full=Object.fromEntries(Object.entries(doc.fields??{}).map(([k,v])=>[k,value(v)]));
            const reserve=editorialV2StorageReserveBound(entry.origin,64,field);
            const fits=reserve!==null&&Number.isSafeInteger(reserve)&&reserve>0&&
              Buffer.byteLength(JSON.stringify({fields:doc.fields}),'utf8')+reserve<=MAX_ENCODED_PLANNING_DIGEST_BYTES&&
              reserveV2DigestCapacity(full,field,{success:triage,failure:triage},reserve);
            const context=admittedEditorialSamplePolicyContext(entry,triage,triage.samplePolicyAdmission,digest.editorialWorklist,fits,canonicalKey,
              (url,origin)=>publicArticleUrl(url,origin)===url&&articleRoute(url)!=='utility',now);
            if(context)digest.editorialWorklist={...digest.editorialWorklist,editorialSamplePolicyContext:context};
          }catch{/* advisory context unavailable; leave ordinary scoped response unchanged */}
        }
      }
    }
    return digest;
  } catch (error: any) {
    if (Number(error?.status) === 404) return { siteId, digest: null };
    if(scopeSignal&&readingDigest){
      const reason=error instanceof FirestoreError&&error.status===429?(error.kind==='daily_quota'?'digest_daily_quota':'digest_rate_limited'):
        error instanceof DOMException&&error.name==='TimeoutError'?'digest_timeout':null;
      if(reason)return {siteId,status:'unavailable' as const,editorialWorklist:{status:'unavailable' as const,activeReviewQueue:[],reason,scopedRepairQueue:null}};
    }
    throw error;
  }
}

export async function seoPlanningDigestList(input: unknown) {
  const args = z.object(seoPlanningDigestListShape).strict().parse(input);
  const result = await firestore(`/seoPlanningDigests?pageSize=${args.limit}&orderBy=generatedAt%20desc`);
  const items = (result.documents ?? []).map((doc: any) => {
    const digest = decode(doc);
    const triage = digest.editorialTriage;
    const repair = triage ? readEditorialRepairRouting(triage,canonicalKey) : null;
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
      ...(digest.editorialTriage ? { editorialTriage: {status: digest.editorialTriage.status, capturedAt: digest.editorialTriage.capturedAt, inventoryCount: digest.editorialTriage.inventoryCount, attempted: digest.editorialTriage.attempted, scored: digest.editorialTriage.scored, eligibleCount: digest.editorialTriage.eligibleCount ?? null, excludedCount: digest.editorialTriage.excludedCount ?? null, taskSuppressed: digest.editorialTriage.taskSuppressed ?? null, reused: digest.editorialTriage.reused ?? 0, deferred: digest.editorialTriage.deferred ?? 0, inputTokens: digest.editorialTriage.inputTokens ?? null, estimatedNeurons: digest.editorialTriage.estimatedNeurons ?? null, batchLimit: digest.editorialTriage.batchLimit ?? null, queued: repair?.counts?.actionable ?? null, historicalScoredRows: triage.queue?.length ?? 0, repairQueue:repair&&{policyVersion:repair.policyVersion,rubricVersion:repair.rubricVersion,valueRiskMax:repair.valueRiskMax,coverage:repair.coverage,capturedAt:repair.capturedAt,counts:repair.counts,recheckEvidence:repair.recheckEvidence,evidenceCoverage:repair.evidenceCoverage,...(repair.samplePolicyBreakdown?{samplePolicyBreakdown:repair.samplePolicyBreakdown}:{})}, highestRisk: Math.max(0,...(digest.editorialTriage.queue??[]).map((q:any)=>Math.max(q.valueRisk,q.claimRisk))), reason: digest.editorialTriage.reason ?? null} } : {}),
      ...(digest.editorialSourceScan ? { editorialSourceScan: { status: digest.editorialSourceScan.status, capturedAt: digest.editorialSourceScan.capturedAt, candidateFiles: digest.editorialSourceScan.candidateFiles, sampledFiles: digest.editorialSourceScan.sampledFiles, readFiles: digest.editorialSourceScan.readFiles, flaggedFiles: digest.editorialSourceScan.flagged?.length ?? 0, reason: digest.editorialSourceScan.reason ?? null } } : {}),
      ...(digest.bing ? { bing: { status: digest.bing.status, capturedAt: digest.bing.capturedAt, reason: digest.bing.reason ?? null, enrollment: digest.bing.enrollment ?? null, crawl: digest.bing.crawl?.data?.latest ?? null, lastDate: digest.bing.rank?.data?.lastDate ?? null, windows: Object.fromEntries(['current7','previous7','current28','previous28','trailing90'].flatMap(key => { const w = digest.bing.rank?.data?.windows?.[key]; return w ? [[key, { status: w.status, start: w.start, end: w.end, observedDays: w.observedDays, expectedDays: w.expectedDays, metrics: w.metrics ? { clicks: w.metrics.clicks, impressions: w.metrics.impressions, ctr: w.metrics.ctr } : null }]] : []; })) } } : {})
    };
  });
  return { items };
}


/** One-document, read-only snapshot of the latest completed daily editorial triage.
 * This is explicitly historical/as-of data, not a live queue query.
 */
export async function seoPlanningPortfolioReceiptGet() {
  return readEditorialPortfolioReceipt(async path => {
    const doc = await firestore(path);
    return { fields: { portfolioReceipt: doc.fields?.portfolioReceipt ? value(doc.fields.portfolioReceipt) : null } };
  });
}
