import { randomUUID } from 'node:crypto';
import { EDITORIAL_RECHECK_HINT_FIELD,MAX_EDITORIAL_RECHECK_HINTS,prioritizeEditorialRecheckHints,readEditorialRecheckHints,settleEditorialRecheckHints,editorialRecheckResolvedPairsMatch,type FreshRecheckObservation,type EditorialRecheckHints } from '../packages/commands/src/editorial-recheck-hints.js';
import { editorialCoverageDemand, createPublicScoreObservation, buildEditorialPortfolioReceipt, EDITORIAL_PORTFOLIO_RECEIPT_PATH, persistEditorialPortfolioReceipt, type EditorialPortfolioSiteObservation,type EditorialRecheckHintDemand } from '../packages/commands/src/editorial-portfolio-receipt.js';
import { fetchSitemapUrls } from '@keywords/research/sitemap';
import { siteRegistryList, siteArticleList, seoTaskEditorialMixedRead, seoTaskEditorialHoldsRead } from '../packages/commands/src/remote-site-operations.js';
import type { SiteRecord } from '../packages/db/src/site-operations-schema.js';
import { firestore, firestoreEditorialCohortReadOnce, field, value, routeFirestoreRequest, firestoreDocumentNameFor } from '../packages/db/src/firestore.js';
import { createEditorialTriage, createWorkflowTokenProvider, publicArticleUrl, canonicalKey, articleRoute, rotateSites, editorialBudgetDay, claimEditorialBudgetDay, editorialNativeCohortSites,nativeCohortOrigin, refineEditorialNativeCohort, incompatibleV1SampleHistory, incompatibleOrdinaryFullHistory, ordinaryFullHoldKeysValid, adaptiveScanLimit, type EditorialTriage } from '../packages/commands/src/editorial-public-triage.js';
import { editorialSampleCohort, scheduledReviewedEditorialPilot } from '../packages/commands/src/editorial-sample-policy-cohort.js';
import { reserveV2DigestCapacity, editorialV2StorageReserveBound } from '../packages/commands/src/editorial-staged-prefix.js';
import { MAX_ENCODED_PLANNING_DIGEST_BYTES } from '../packages/commands/src/seo-planning-digest-capacity.js';
import { readEditorialRepairRouting, prepareEditorialQueueEvidence } from '../packages/commands/src/editorial-repair-queue.js';
import { CLEF_SAMPLE_POLICY_V3 } from '../packages/commands/src/editorial-sample-policy.js';
import { verifiedLegacyPagesTargets } from '../packages/commands/src/editorial-legacy-pages-binding.js';
import { addRecordedSeoTaskHolds } from '../packages/commands/src/editorial-task-holds.js';
import { editorialCohortSites, createEditorialCohortReadBudget, readDailyEditorialCohorts, prioritizeDailyEditorialSites, editorialMixedTaskEvidence, editorialMixedNeutralTaskWitness, retainUnprovedEditorialNeutralAliases, canUseFreshFailResidualScope } from '../packages/commands/src/editorial-site-worklist.js';
import { createEditorialSourceScanner, type EditorialSourceScan } from '../packages/commands/src/editorial-source-scan.js';
// Existing daily measurement workflow, independent of GSC enrollment.
// One automated audit allocation per UTC day, including retries. This nested
// state document is not a planning digest and is not included in digest lists.
const budgetDay=editorialBudgetDay(new Date());
// An explicit owner dispatch may advance the existing allocation, never
// claim the next UTC day if the queued run arrived too late.
if(process.env.GITHUB_EVENT_NAME==='workflow_dispatch'&&
   (process.env.GITHUB_REPOSITORY!=='nomuonji/keywords'||process.env.GITHUB_REF!=='refs/heads/main'||
    process.env.GITHUB_ACTOR!=='nomuonji'||process.env.EDITORIAL_TRIGGERING_ACTOR!=='nomuonji'||
    process.env.EDITORIAL_EXPECTED_UTC_DAY!==budgetDay)){
  console.log(JSON.stringify({event:'editorial_triage_skip',reason:'manual_allocation_identity_or_day_mismatch',budgetDay}));process.exit(0);
}
const budgetPath='/seoPlanningDigests/_editorialBudget/state/current';
let priorReceipt:unknown;
const admitted=await claimEditorialBudgetDay(budgetDay,async()=>{
  try{const doc=await firestore(budgetPath);if(!doc.updateTime)throw Error('missing_budget_version');try{priorReceipt=doc.fields?.portfolioReceipt?value(doc.fields.portfolioReceipt):undefined;}catch{priorReceipt=undefined;}
    return {day:doc.fields?.day?String(value(doc.fields.day)):undefined,version:doc.updateTime};}
  catch(e:any){if(Number(e?.status)===404)return null;throw e;}
},async(day,version)=>{
  if(process.env.GITHUB_EVENT_NAME==='workflow_dispatch'&&editorialBudgetDay(new Date())!==budgetDay)throw Error('manual_allocation_day_changed');
  const precondition=version?'currentDocument.updateTime='+encodeURIComponent(version):'currentDocument.exists=false';
  await firestore(budgetPath+'?updateMask.fieldPaths=day&'+precondition,{method:'PATCH',body:JSON.stringify({fields:{day:field(day)}})});
});
if(!admitted){console.log(JSON.stringify({event:'editorial_triage_skip',reason:'daily_allocation_already_claimed_or_unavailable',budgetDay}));process.exit(0);}
const runId=randomUUID(), runStartedAt=new Date().toISOString();
const receiptObservations: EditorialPortfolioSiteObservation[] = [];
const hintDemandObservations=new Map<string,EditorialRecheckHintDemand>();
const triage=createEditorialTriage({tokenProvider:createWorkflowTokenProvider(),freeOnly:process.env.EDITORIAL_CF_FREE_ONLY,budgetDay,ordinaryFullPolicy:true});
const scanSource=createEditorialSourceScanner();
const seen=new Set<string>();let pageToken:string|undefined;
const registrySites:SiteRecord[]=[];
do{
  const page=await siteRegistryList({status:'active',limit:100,...(pageToken?{pageToken}:{})});
  registrySites.push(...page.items);pageToken=page.nextPageToken??undefined;
  if(pageToken&&seen.has(pageToken))throw Error('repeated_site_registry_page');
  if(pageToken)seen.add(pageToken);
}while(pageToken&&seen.size<100);
if(pageToken)throw Error('site_registry_page_limit');
const sites=registrySites;
const blocked=new Map<string,Set<string>>(), manualHolds=new Map<string,Set<string>>();
const aliasIncomplete=new Set<string>(),sitesById=new Map(sites.map(site=>[site.id,site]));
const holdTaskTargets=(map:Map<string,Set<string>>,t:{siteId:string;targetUrls:string[]})=>{
  const set=map.get(t.siteId)??new Set<string>();
  for(const u of t.targetUrls){const key=canonicalKey(u);if(key)set.add(key);}
  map.set(t.siteId,set);
};
// Reuse the already-read task rows only. A binding with identity-only proof
// is a canonical hold, not a release timestamp. Unknown alias scope makes
// that site's routing incomplete; it must not silently clear a hold.
function taskAliasProof(t:Parameters<typeof verifiedLegacyPagesTargets>[0]&{siteId:string;targetUrls:string[];repo?:unknown}){
  const site=sitesById.get(t.siteId);
  if(!site)return null;
  try{
    const origin=new URL(site.productionUrl).origin;
    if(!t.targetUrls.some(url=>new URL(url).origin!==origin))return null;
    const proof=verifiedLegacyPagesTargets(t,site.id,site.repository,site.productionUrl);
    if(proof.mode==='identity_only')holdTaskTargets(blocked,{siteId:t.siteId,targetUrls:[...proof.targets.values()]});
    return proof;
  }catch{aliasIncomplete.add(t.siteId);return null;}
}
let taskLookup='complete';
// Read the existing active queue once for the entire portfolio, not per page/site.
for(const status of ['proposed','ready','issued','in_progress'] as const){
  try{
    // No other Task query is added: use the full result of the existing capped status query.
    const tasks=await seoTaskEditorialHoldsRead(status);for(const t of tasks){holdTaskTargets(blocked,t);taskAliasProof(t);}
    addRecordedSeoTaskHolds(manualHolds,tasks,canonicalKey);
  }catch{taskLookup='partial';}
}

const recentVerified=new Map<string,Map<string,number>>();
const completeSites=new Set<string>();
function absorbEvidence(id:string,e:NonNullable<ReturnType<typeof editorialMixedTaskEvidence>>,now=Date.now()){
  const b=blocked.get(id)??new Set<string>(),m=manualHolds.get(id)??new Set<string>();
  for(const k of e.blocked)b.add(k);
  for(const k of e.manual)m.add(k);
  if(b.size)blocked.set(id,b);
  if(m.size)manualHolds.set(id,m);
  const releases=recentVerified.get(id)??new Map<string,number>();
  // Preserve exact positive freshness evidence across incomplete feeds for
  // the existing 30-day score window (14-day prioritization is unchanged).
  for(const [key,at] of e.releases)if(now-at<=30*86400000)
    releases.set(key,Math.max(releases.get(key)??0,at));
  if(releases.size)recentVerified.set(id,releases);
}
// Existing 100-row mixed feed: positive verified receipts and actual holds
// are useful, but absence from this human feed is never completeness.
let holdFeedCount=0,mixedLookupSucceeded=false;
const pendingNeutralAliases:Array<readonly [string,string]>=[],strictNeutralWitnesses=new Set<string>();
try{
  const holdFeed=await seoTaskEditorialMixedRead();
  holdFeedCount=holdFeed.items.length;
  addRecordedSeoTaskHolds(manualHolds,holdFeed.items.map(t=>{
    // A recognized terminal wrong-target cancellation is not an alias, but
    // the normalized human feed alone cannot prove the negative. Defer only
    // this exact row until the existing strict raw cohort confirms identity.
    const site=sitesById.get(t.siteId),neutral=site&&editorialMixedNeutralTaskWitness(holdFeed.sourceDocuments.get(t),t,site,holdFeed.expectedParent);
    if(neutral){pendingNeutralAliases.push([t.siteId,neutral]);return t;}
    const proof=taskAliasProof(t);
    return proof?{...t,targetUrls:t.targetUrls.map(u=>proof.targets.get(u)??u)}:t;
  }),canonicalKey);
  for(const t of holdFeed.items){
    const site=sitesById.get(t.siteId);if(!site)continue;
    const e=editorialMixedTaskEvidence(t,site,Date.now(),holdFeed.sourceDocuments.get(t),holdFeed.expectedParent);if(e)absorbEvidence(site.id,e);
  }
  mixedLookupSucceeded=true;
}catch{holdFeedCount=100;}
// Replace the capped all-history release query with bounded all-status
// siteId IN queries inside the same reservation. Rows prove holds and releases;
// the global active lookup remains unchanged. Out-of-cohort sites are partial.
const nativeCohortSites=editorialNativeCohortSites(sites);
const cohortDay=Math.floor(Date.now()/86400000);
const cohortSelection=refineEditorialNativeCohort(nativeCohortSites,editorialCohortSites(nativeCohortSites,cohortDay));
const cohort=cohortSelection.sites;
type CohortStatus='sampled'|'capped'|'unavailable';
let cohortStatus:CohortStatus='unavailable',cohortCount:number|null=null,cohortLimit:number|null=null;
let cohortOrder:'ASCENDING'|'DESCENDING'|undefined,cohortPrimary=cohort,cohortSplitGroup=false,priorityProbeCount=0;
let secondaryCohort:SiteRecord[]=[],secondaryCohortStatus:CohortStatus='unavailable',secondaryCohortCount:number|null=null,secondaryCohortLimit:number|null=null;
let secondaryCohortOrder:'ASCENDING'|'DESCENDING'|undefined;
let tertiaryCohort:SiteRecord[]=[],tertiaryCohortStatus:CohortStatus='unavailable',tertiaryCohortCount:number|null=null,tertiaryCohortLimit:number|null=null;
const cohortSiteStatus=new Map<string,CohortStatus>(cohort.map(s=>[s.id,'unavailable']));
const cohortReadBudget=createEditorialCohortReadBudget(firestoreEditorialCohortReadOnce);
let hintDemand=new Set<string>();
try{
  let demand=new Set<string>();
  if(mixedLookupSucceeded&&taskLookup==='complete')try{
    const observedNow=Date.now();
    demand=editorialCoverageDemand(priorReceipt,sites,observedNow);
    hintDemand=editorialCoverageDemand(priorReceipt,sites,observedNow,'recheckHints');
    // Keep the existing global hold/alias exclusions for BOTH bonus lanes.
    for(const id of [...aliasIncomplete,...pendingNeutralAliases.map(row=>row[0]),...blocked.keys(),...manualHolds.keys()]){demand.delete(id);hintDemand.delete(id);}
  }catch{/* a bad optional ranking hint never aborts the normal cohort */demand.clear();hintDemand.clear();}
  const daily=await readDailyEditorialCohorts(cohortReadBudget,nativeCohortSites,cohort,cohortDay,taskLookup==='complete',demand,hintDemand);
  priorityProbeCount=daily.priorityProbeCount;
  cohortOrder=daily.primary.order;cohortPrimary=daily.primary.sites;cohortSplitGroup=daily.splitGroup;cohortLimit=daily.primary.read?.limit??null;
  cohortStatus=daily.primary.read?.evidence.status??'unavailable';cohortCount=daily.primary.read?.evidence.documentCount??null;
  secondaryCohort=daily.secondary.sites;secondaryCohortOrder=daily.secondary.order;secondaryCohortLimit=daily.secondary.read?.limit??null;
  secondaryCohortStatus=daily.secondary.read?.evidence.status??'unavailable';secondaryCohortCount=daily.secondary.read?.evidence.documentCount??null;
  tertiaryCohort=daily.tertiary.sites;tertiaryCohortLimit=daily.tertiary.read?.limit??null;
  tertiaryCohortStatus=daily.tertiary.read?.evidence.status??'unavailable';tertiaryCohortCount=daily.tertiary.read?.evidence.documentCount??null;
  for(const group of [daily.primary,daily.secondary,daily.tertiary]){
    const evidence=group.read?.evidence;
    if(!evidence)continue;
    for(const witness of group.read?.strictNeutralTaskWitnesses??[])strictNeutralWitnesses.add(witness);
    for(const site of group.sites)cohortSiteStatus.set(site.id,evidence.status);
    for(const [siteId,e] of evidence.bySite){
      absorbEvidence(siteId,e);
      if(evidence.completeSiteIds.includes(siteId)&&e.valid)completeSites.add(siteId);
    }
  }
}catch{/* no fallback or retry; never infer negative coverage */}
retainUnprovedEditorialNeutralAliases(aliasIncomplete,pendingNeutralAliases,strictNeutralWitnesses);
const rotatedEditorialSites=rotateSites(sites,Math.floor(Date.now()/86400000));
const editorialProcessingSites=prioritizeDailyEditorialSites(rotatedEditorialSites,completeSites,aliasIncomplete,taskLookup==='complete',hintDemand);
console.log(JSON.stringify({event:'editorial_triage_plan',activeSites:sites.length,taskLookup,holdFeedComplete:false,holdFeedCount,
  releaseLookup:'site_scoped',cohortStatus,cohortCount,cohortOrder:cohortOrder??null,cohortSites:cohortPrimary.map(s=>s.id),
  originalCohortSites:cohort.map(s=>s.id),cohortSplitGroup,priorityProbeCount,recheckHintDemandSites:hintDemand.size,
  cohortEligibleSites:nativeCohortSites.length,cohortExcludedLocalSites:sites.length-nativeCohortSites.length,
  cohortExcludedUnsupportedSlots:cohortSelection.excludedUnsupported,cohortReplacedEmpty:cohortSelection.replacedEmpty,
  cohortLimit,secondaryCohortStatus,secondaryCohortCount,secondaryCohortLimit,secondaryCohortOrder:secondaryCohortOrder??null,secondaryCohortSites:secondaryCohort.map(s=>s.id),
  tertiaryCohortStatus,tertiaryCohortCount,tertiaryCohortLimit,tertiaryCohortSites:tertiaryCohort.map(s=>s.id),
  cohortReadAttempts:cohortReadBudget.state().calls,cohortRemainingDocumentBudget:cohortReadBudget.state().remaining,
  completeSites:[...completeSites].filter(id=>!aliasIncomplete.has(id)&&taskLookup==='complete'),
  editorialProcessingOrder:editorialProcessingSites.map(s=>s.id),rotationFirstSite:rotatedEditorialSites[0]?.id??null,
  recentVerifiedSites:recentVerified.size}));
for(const site of editorialProcessingSites){
    try{
      const origin=new URL(site.productionUrl).origin;
      const path='/seoPlanningDigests/'+site.id;
      let doc:any=null;
      try{doc=await firestore(path);}catch(e:any){if(Number(e?.status)!==404)throw e;}
      if(doc&&!doc.updateTime)throw Error('missing_digest_update_time');
      const previous=doc?.fields?.editorialTriage?value(doc.fields.editorialTriage) as EditorialTriage:undefined;
      // Incompatible writer (including rollback after a V2 cohort) must
      // preserve the original digest exactly. No relabel, new native request,
      // source-scan fallback or PATCH of the old site's evidence. Only the
      // existing portfolio receipt observes this bounded partial reason.
      // An explicitly reviewed future cohort cannot accidentally fall back to
      // the V1 writer before a target-scoped trusted producer is integrated.
      // The reviewed compile-time cohort is empty in this compatibility release.
      const configuredV2=site.repository&&site.productionUrl?editorialSampleCohort({id:site.id,repository:site.repository,productionUrl:site.productionUrl},Date.now()):null;
      if(!configuredV2&&(!ordinaryFullHoldKeysValid(previous,blocked.get(site.id),manualHolds.get(site.id))||previous&&incompatibleV1SampleHistory(previous)&&incompatibleOrdinaryFullHistory(previous))){
        if(previous){
          const repair=readEditorialRepairRouting(previous,canonicalKey);
          receiptObservations.push({siteId:site.id,status:'partial',capturedAt:repair.capturedAt,coverage:repair.coverage,counts:repair.counts,...(repair.recheckEvidence&&repair.evidenceCoverage?{recheckEvidence:repair.recheckEvidence,evidenceCoverage:repair.evidenceCoverage}:{}),...(repair.samplePolicyBreakdown?{samplePolicyBreakdown:repair.samplePolicyBreakdown}:{})});
        }else receiptObservations.push({siteId:site.id,status:'partial',capturedAt:null,coverage:'unavailable',counts:null});
        console.log(JSON.stringify({event:'editorial_triage',siteId:site.id,status:'skipped',reason:'sample_policy_writer_incompatible',attempted:0,scored:0}));
        continue;
      }
      const previousSource=doc?.fields?.editorialSourceScan?value(doc.fields.editorialSourceScan) as EditorialSourceScan:undefined;
      let urls:string[]=[],complete=false,inventoryReason:string|undefined;
      if(!publicArticleUrl(origin+'/editorial-check',origin))inventoryReason='unsupported_public_origin';
      else{
        try{
          let inventory;
          try{inventory=await fetchSitemapUrls({sitemapUrl:origin+'/sitemap.xml',targetOrigin:origin,discover:true});}
          catch{inventory=await fetchSitemapUrls({sitemapUrl:origin+'/sitemap-index.xml',targetOrigin:origin});}
          urls=inventory.urls;complete=inventory.complete;
        }catch{
          // Only actually registered published canonical URLs; never invent routes.
          inventoryReason='sitemap_unavailable';
          try{const articles=await siteArticleList({siteId:site.id,status:'published',limit:100});urls=articles.items.flatMap(a=>typeof a.canonicalUrl==='string'?[a.canonicalUrl]:[]);}
          catch{/* record unavailable inventory */}
        }
      }
      let result:EditorialTriage;
      const scopedComplete=completeSites.has(site.id)&&!aliasIncomplete.has(site.id)&&taskLookup==='complete';
      const observedCohortStatus=cohortSiteStatus.get(site.id);
      const releaseLookup=scopedComplete?'complete':observedCohortStatus==='capped'?'capped':'unavailable';
      const releaseLookupReason=scopedComplete?null:!observedCohortStatus?'outside_daily_site_cohort':observedCohortStatus!=='sampled'?('site_cohort_'+observedCohortStatus):'site_task_evidence_incomplete';
      const scopeFlags={heldLookupComplete:scopedComplete,releaseLookupComplete:scopedComplete,manuallyHeldKeys:manualHolds.get(site.id)};
      const validArticle=(url:string,expectedOrigin:string)=>publicArticleUrl(url,expectedOrigin)===url&&articleRoute(url)!=='utility'&&!/\/{2,}/.test(new URL(url).pathname);
      // Hints are private bounded selection metadata in this same digest.
      // Neither a caller URL nor a saved prior score can expand inventory,
      // establish ownership or grant an extra native allocation.
      const hintIdentity={siteId:site.id,repository:site.repository??'',origin};
      const allHints=(()=>{try{
        if(!doc||!complete||inventoryReason||configuredV2||nativeCohortOrigin(site)!=='supported'||
          doc.name!==firestoreDocumentNameFor(routeFirestoreRequest(path),path.slice(1))||
          value(doc.fields.siteId)!==site.id||value(doc.fields.repository)!==site.repository||
          ![origin,origin+'/'].includes(value(doc.fields.productionUrl))||![origin,origin+'/'].includes(site.productionUrl)||!doc.fields[EDITORIAL_RECHECK_HINT_FIELD])return null;
        return readEditorialRecheckHints(value(doc.fields[EDITORIAL_RECHECK_HINT_FIELD]),hintIdentity,validArticle,canonicalKey,Date.now());
      }catch{return null;}})();
      // Capture ONLY a bounded due count from the already read field and
      // complete public sitemap, even if this site's Task scope did not fit
      // today. This can rank the next existing bonus scope, never open it.
      const hintInventory=allHints?[...new Map(urls.map(u=>publicArticleUrl(u,origin)).filter((u):u is string=>u!==null&&articleRoute(u)!=='utility').map(u=>[canonicalKey(u),u])).values()]:[];
      const hintHeld=allHints?new Set([...(blocked.get(site.id)??[]),...(manualHolds.get(site.id)??[]),...(previous?.queueRouting?.manualHoldKeys??[])]):new Set<string>();
      const captureHintDemand=(metadata:EditorialRecheckHints)=>{
        const now=new Date();
        hintDemandObservations.set(site.id,{observedAt:now.toISOString(),pending:metadata.targets.length,
          due:prioritizeEditorialRecheckHints(metadata,hintInventory,hintHeld,MAX_EDITORIAL_RECHECK_HINTS,now.getTime(),canonicalKey).length});
      };
      if(allHints)captureHintDemand(allHints);
      const hints=scopedComplete?allHints:null;
      const hintObservations=new Map<string,string|null>(),hintFresh=new Map<string,FreshRecheckObservation>(),hintUrls=new Set(hints?.targets.map(h=>h.url)??[]);
      let pilot:ReturnType<typeof scheduledReviewedEditorialPilot>=null,fullPilotDoc:Record<string,unknown>|undefined;
      if(configuredV2){
        // Reuse the exact one existing document and immutable current Task
        // snapshot. No extra query, public fetch, auth, or caller-controlled
        // selector. Capacity includes fields excluded from the display view.
        fullPilotDoc=doc?Object.fromEntries(Object.entries(doc.fields??{}).map(([k,v])=>[k,value(v)])):undefined;
        const visibleKeys=new Set(urls.map(u=>publicArticleUrl(u,origin)).filter((u):u is string=>u!==null&&articleRoute(u)!=='utility').map(canonicalKey));
        pilot=scheduledReviewedEditorialPilot({site:{id:site.id,repository:site.repository!,productionUrl:site.productionUrl},registeredActive:site.status==='active',
          gscRegistered:typeof site.searchConsoleProperty==='string'&&site.searchConsoleProperty.length>0,now:Date.now(),budgetDay,
          previous,documentVersion:doc?.updateTime,fullDecodedDoc:fullPilotDoc,rawEncodedFields:doc?.fields,encodedDocBytes:doc?Buffer.byteLength(JSON.stringify({fields:doc.fields}),'utf8'):undefined,
          inventoryComplete:complete&&!inventoryReason,heldLookupComplete:scopeFlags.heldLookupComplete,releaseLookupComplete:scopeFlags.releaseLookupComplete,
          visibleKeys,blockedKeys:blocked.get(site.id)??new Set<string>(),manualHoldKeys:manualHolds.get(site.id)??new Set<string>(),
          latestReleaseAt:configuredV2.pilot?recentVerified.get(site.id)?.get(canonicalKey(configuredV2.pilot.url)):undefined,
          keyForUrl:canonicalKey,validArticle,encodeField:field});
        if(!pilot){
          if(previous){const repair=readEditorialRepairRouting(previous,canonicalKey);receiptObservations.push({siteId:site.id,status:'partial',capturedAt:repair.capturedAt,coverage:repair.coverage,counts:repair.counts,...(repair.recheckEvidence&&repair.evidenceCoverage?{recheckEvidence:repair.recheckEvidence,evidenceCoverage:repair.evidenceCoverage}:{}),...(repair.samplePolicyBreakdown?{samplePolicyBreakdown:repair.samplePolicyBreakdown}:{})});}
          else receiptObservations.push({siteId:site.id,status:'partial',capturedAt:null,coverage:'unavailable',counts:null});
          console.log(JSON.stringify({event:'editorial_triage',siteId:site.id,status:'skipped',reason:'sample_policy_cohort_not_admitted',attempted:0,scored:0}));
          continue;
        }
      }
      // Ordinary full evaluation uses only the already-read whole digest with the same encoder and scope. No extra DB query or write.
      // Source-scan additions have no bound here; leave their legacy path unchanged.
      let fullDoc:Record<string,unknown>|undefined;
      let reserveFullPolicyStorage:((prospective:unknown)=>boolean)|undefined;
      const previousFull=!!previous&&(Array.isArray(previous.queue)&&previous.queue.some(q=>q.samplePolicyVersion===CLEF_SAMPLE_POLICY_V3)||Array.isArray(previous.visits)&&previous.visits.some(v=>v.samplePolicyVersion===CLEF_SAMPLE_POLICY_V3||v.lastNativeAttempt?.samplePolicyVersion===CLEF_SAMPLE_POLICY_V3));
      if(!configuredV2&&doc&&site.searchConsoleProperty&&urls.length&&(previousFull||scopedComplete&&complete&&!inventoryReason)&&!incompatibleOrdinaryFullHistory(previous)){
        fullDoc=Object.fromEntries(Object.entries(doc.fields??{}).map(([k,v])=>[k,value(v)]));
        // Reserve the largest possible same-CAS attempt timestamp shape before any native call.
        if(hints?.targets.length)fullDoc[EDITORIAL_RECHECK_HINT_FIELD]={...hints,targets:hints.targets.map(h=>({...h,lastAttemptAt:new Date().toISOString()}))};
        const bound=editorialV2StorageReserveBound(origin,adaptiveScanLimit(urls.length,previous?.queue.length??0),field);
        const snapshot=previous??{status:'skipped',capturedAt:new Date().toISOString(),cursor:null,inventoryCount:0,attempted:0,scored:0,queue:[],visits:[]};
        if(bound!==null&&reserveV2DigestCapacity(fullDoc,field,{success:snapshot,failure:snapshot},bound)){
          reserveFullPolicyStorage=(prospective)=>reserveV2DigestCapacity(fullDoc,field,prospective,bound);
        }
      }
      const publicScoreObservation=createPublicScoreObservation(canonicalKey,origin,previous);
      result=await triage(origin,urls,previous,{signedPublicSite:{siteId:site.id,repository:site.repository??''},onFreshPublicScore:row=>{publicScoreObservation.observe(row);if(hintUrls.has(row.url))hintFresh.set(row.url,row);},blockedKeys:blocked.get(site.id),complete,recentVerifiedAt:recentVerified.get(site.id),queueRouting:scopeFlags,...(reserveFullPolicyStorage?{reserveFullPolicyStorage}:{}),...(hints?.targets.length&&reserveFullPolicyStorage?{recheckHints:hints,onRecheckHintObservation:(url:string,sha:string|null)=>{if(hintUrls.has(url))hintObservations.set(url,sha);}}:{}),...(pilot?{reviewedPilot:pilot,reviewedPilotDocumentVersion:doc?.updateTime}:{})});
      // A fresh formal fail is the only event allowed to consume #532's spare
      // third query. This runs before the ordinary digest CAS and reuses the
      // one exact singleton scope; no new native score or write is introduced.
      const freshFailKeys=publicScoreObservation.freshFailKeys();
      const knownHolds=new Set([...(blocked.get(site.id)??[]),...(manualHolds.get(site.id)??[])]);
      const budgetState=cohortReadBudget.state();
      if(canUseFreshFailResidualScope({
        firstStatus:cohortStatus,secondStatus:secondaryCohortStatus,calls:budgetState.calls,remaining:budgetState.remaining,
        freshFail:result.scored>0&&freshFailKeys.some(key=>!knownHolds.has(key)),
        taskLookupComplete:taskLookup==='complete',globalHoldLookupComplete:mixedLookupSucceeded,
        aliasesComplete:!aliasIncomplete.has(site.id)&&!pendingNeutralAliases.some(([id])=>id===site.id),
        scopeIncomplete:!completeSites.has(site.id),
      })){
        const residual=await cohortReadBudget.read([site],undefined,undefined,true);
        const proof=residual?.evidence.bySite.get(site.id);
        if(residual?.evidence.status==='sampled'&&residual.evidence.completeSiteIds.includes(site.id)&&proof?.valid===true){
          absorbEvidence(site.id,proof);
          cohortSiteStatus.set(site.id,'sampled');completeSites.add(site.id);
          scopeFlags.heldLookupComplete=true;scopeFlags.releaseLookupComplete=true;
          scopeFlags.manuallyHeldKeys=manualHolds.get(site.id);
          const visibleKeys=new Set(urls.map(url=>publicArticleUrl(url,origin))
            .filter((url):url is string=>url!==null&&articleRoute(url)!=='utility').map(canonicalKey));
          result=prepareEditorialQueueEvidence(result,visibleKeys,blocked.get(site.id)??new Set<string>(),
            recentVerified.get(site.id),scopeFlags,complete,canonicalKey,previous);
          console.log(JSON.stringify({event:'editorial_triage_residual_scope',siteId:site.id,status:'sampled',
            documentCount:residual!.evidence.documentCount,remaining:cohortReadBudget.state().remaining,
            freshFailCount:freshFailKeys.length,complete:true}));
        }else{
          console.log(JSON.stringify({event:'editorial_triage_residual_scope',siteId:site.id,
            status:residual?.evidence.status??'budget_unavailable',documentCount:residual?.evidence.documentCount??null,
            remaining:cohortReadBudget.state().remaining,freshFailCount:freshFailKeys.length,complete:false}));
        }
      }
      if(['sample_policy_writer_incompatible','ambiguous_sample_policy_history','sample_policy_snapshot_unverified'].includes(result.reason??'')){
        // No mutation or source fallback on an ambiguous migrated snapshot.
        if(previous){const repair=readEditorialRepairRouting(previous,canonicalKey);receiptObservations.push({siteId:site.id,status:'partial',capturedAt:repair.capturedAt,coverage:repair.coverage,counts:repair.counts,...(repair.recheckEvidence&&repair.evidenceCoverage?{recheckEvidence:repair.recheckEvidence,evidenceCoverage:repair.evidenceCoverage}:{}),...(repair.samplePolicyBreakdown?{samplePolicyBreakdown:repair.samplePolicyBreakdown}:{})});}
        else receiptObservations.push({siteId:site.id,status:'partial',capturedAt:null,coverage:'unavailable',counts:null});
        console.log(JSON.stringify({event:'editorial_triage',siteId:site.id,status:'skipped',reason:result.reason,attempted:0,scored:0}));
        continue;
      }
      if(!urls.length){result.status='partial';result.reason=inventoryReason??'empty_public_inventory';}
      if(!complete&&result.status==='sampled')result.status='partial';
      if(inventoryReason&&!result.reason)result.reason=inventoryReason;
      // Non-GSC sites and sites with no usable rendered inventory also receive
      // the existing read-only local Git source rotation; no raw Git text is sent.
      const source=(!site.searchConsoleProperty||!urls.length)?await scanSource(String(site.repository??''),previousSource):undefined;
      const nextHints=hints&&hintObservations.size?settleEditorialRecheckHints(hints,result,hintObservations,canonicalKey,previous,hintFresh):null;
      const hintPatch=nextHints&&JSON.stringify(nextHints)!==JSON.stringify(hints)?{[EDITORIAL_RECHECK_HINT_FIELD]:nextHints}:{};
      const patch=doc?{editorialTriage:result,...hintPatch,...(source?{editorialSourceScan:source}:{})}:{siteId:site.id,repository:site.repository??'',productionUrl:site.productionUrl,generatedAt:result.capturedAt,measurementUnavailable:true,inventoryCount:null,selectedCount:0,pages:[],statuses:{},editorialTriage:result,...(source?{editorialSourceScan:source}:{})};
      // Defensive final size check for a real attempted pilot. Conservative
      // preflight reserves the whole bounded remaining run; an unexpected
      // overflow or CAS failure must never lead to a second pilot send. Its
      // reviewed UTC day and existing day allocation already prohibit replay.
      const freshPilotAttempt=!!pilot&&result.visits?.some(v=>v.key===canonicalKey(pilot!.proof.url)&&
        (v.nativeSampleReceipt&&v.scoredAt===result.capturedAt||v.lastNativeAttempt?.at===result.capturedAt));
      if(freshPilotAttempt&&(!fullPilotDoc||
        !reserveV2DigestCapacity(fullPilotDoc,field,{success:result,failure:result},0)||
        Buffer.byteLength(JSON.stringify({fields:{...doc?.fields,...Object.fromEntries(Object.entries(patch).map(([k,v])=>[k,field(v)]))}}),'utf8')>MAX_ENCODED_PLANNING_DIGEST_BYTES)){
        console.log(JSON.stringify({event:'editorial_triage',siteId:site.id,status:'failed',reason:'pilot_digest_capacity_unverified_after_attempt',attempted:result.attempted,scored:0}));
        receiptObservations.push({siteId:site.id,status:'failed',capturedAt:null,coverage:'unavailable',counts:null});
        continue;
      }
      if(reserveFullPolicyStorage&&(!fullDoc||!reserveV2DigestCapacity(fullDoc,field,{success:result,failure:result},0)||
        Buffer.byteLength(JSON.stringify({fields:{...doc?.fields,...Object.fromEntries(Object.entries(patch).map(([k,v])=>[k,field(v)]))}}),'utf8')>MAX_ENCODED_PLANNING_DIGEST_BYTES)){
        console.log(JSON.stringify({event:'editorial_triage',siteId:site.id,status:'failed',reason:'full_policy_digest_capacity_unverified_after_attempt',attempted:result.attempted,scored:0}));
        receiptObservations.push({siteId:site.id,status:'failed',capturedAt:null,coverage:'unavailable',counts:null});continue;
      }
      const mask=Object.keys(patch).map(k=>'updateMask.fieldPaths='+encodeURIComponent(k)).join('&');
      const precondition=doc?.updateTime?'&currentDocument.updateTime='+encodeURIComponent(doc.updateTime):'&currentDocument.exists=false';
      const saved=await firestore(path+'?'+mask+precondition,{method:'PATCH',body:JSON.stringify({fields:Object.fromEntries(Object.entries(patch).map(([k,v])=>[k,field(v)]))})});
      const repair=readEditorialRepairRouting(result,canonicalKey);
      // The same CAS PATCH must return our exact document/version; no extra read if its response is inconclusive.
      let confirmedPublicScores:ReturnType<typeof publicScoreObservation.confirmedDetailed>;
      if(result.scored>0)try{
        const expectedName=firestoreDocumentNameFor(routeFirestoreRequest(path,{method:'PATCH'}),path.slice(1));
        if(saved?.name===expectedName&&(!doc||doc.name===expectedName)&&Number.isFinite(Date.parse(saved.updateTime))&&
          saved.updateTime!==doc?.updateTime&&saved.fields?.editorialTriage)
          confirmedPublicScores=publicScoreObservation.confirmedDetailed(result,value(saved.fields.editorialTriage));
      }catch{/* Optional observation only: missing readback never discards the ordinary routing receipt. */}
      // A successful hint CAS readback is only a routing diagnostic, never
      // a new score or queue departure. Misses remain in the same field.
      if(nextHints&&Object.hasOwn(hintPatch,EDITORIAL_RECHECK_HINT_FIELD))try{
        const expectedName=firestoreDocumentNameFor(routeFirestoreRequest(path,{method:'PATCH'}),path.slice(1));
        const stored=readEditorialRecheckHints(value(saved.fields[EDITORIAL_RECHECK_HINT_FIELD]),hintIdentity,validArticle,canonicalKey,Date.now());
        if(stored&&saved.name===expectedName&&doc.name===expectedName&&Number.isFinite(Date.parse(saved.updateTime))&&saved.updateTime!==doc.updateTime&&
          JSON.stringify(stored)===JSON.stringify(nextHints)&&JSON.stringify(settleEditorialRecheckHints(hints!,value(saved.fields.editorialTriage),hintObservations,canonicalKey,previous,hintFresh))===JSON.stringify(nextHints)&&
          editorialRecheckResolvedPairsMatch(hints!,nextHints,result,value(saved.fields.editorialTriage),canonicalKey)){
          captureHintDemand(stored);
          console.log(JSON.stringify({event:'editorial_recheck_hints',siteId:site.id,attempted:hintObservations.size,remaining:nextHints.targets.length,settled:hints!.targets.length-nextHints.targets.length,writeReadback:'confirmed'}));
        }
      }catch{/* normal editorial results and receipt are unaffected */}
      receiptObservations.push({siteId:site.id,...(confirmedPublicScores??{}),status:result.status==='failed'?'failed':result.status==='sampled'&&repair.coverage==='sampled'&&repair.counts?'sampled':'partial',capturedAt:repair.capturedAt,coverage:repair.coverage,counts:repair.counts,...(repair.recheckEvidence&&repair.evidenceCoverage?{recheckEvidence:repair.recheckEvidence,evidenceCoverage:repair.evidenceCoverage}:{}),...(repair.samplePolicyBreakdown?{samplePolicyBreakdown:repair.samplePolicyBreakdown}:{})});
      console.log(JSON.stringify({event:'editorial_triage',siteId:site.id,status:result.status,inventory:result.inventoryCount,eligible:result.eligibleCount,excluded:result.excludedCount,taskSuppressed:result.taskSuppressed,recentReleasePriority:result.recentReleasePriority??0,scoreRequestAttemptsByCardinality:result.scoreRequestAttemptsByCardinality??[0,0,0,0],releasePrioritySingletonAttempts:result.releasePrioritySingletonAttempts??0,releasePrioritySingletonScored:result.releasePrioritySingletonScored??0,deferred:result.deferred,attempted:result.attempted,scored:result.scored,reused:result.reused,inputTokens:result.inputTokens,estimatedNeurons:result.estimatedNeurons,historicalScoredRows:result.queue.length,queued:repair.counts?.actionable??null,repairQueue:repair.counts,repairCoverage:repair.coverage,releaseLookup,releaseLookupReason,reason:result.reason??null,stopCause:result.stopCause??null,renderDiagnostics:result.renderDiagnostics??null,sourceFallback:source?.status??null}));
    }catch{receiptObservations.push({siteId:site.id,status:'failed',capturedAt:null,coverage:'unavailable',counts:null});console.log(JSON.stringify({event:'editorial_triage',siteId:site.id,status:'failed',reason:'inventory_or_persistence_unavailable'}));}
}
try {
  const completedAt=new Date().toISOString();
  const receipt=buildEditorialPortfolioReceipt({
    runId,startedAt:runStartedAt,completedAt,
    roster:registrySites.map(site=>({id:String(site.id),status:String(site.status),repository:site.repository??null,productionUrl:site.productionUrl??null})),
    observations:receiptObservations.map(o=>hintDemandObservations.has(o.siteId)?{...o,recheckHintDemand:hintDemandObservations.get(o.siteId)!}:o),
  });
  // One compact end-of-run summary write; it is not a per-site mirror and does
  // not enter the top-level digest list. If this CAS fails, retain the previous
  // observation rather than claiming that this run was recorded.
  const saved=await persistEditorialPortfolioReceipt(receipt,
    async path=>{const doc=await firestore(path);return {updateTime:doc.updateTime};},
    async(path,updateTime,next)=>{
      const precondition='currentDocument.updateTime='+encodeURIComponent(updateTime);
      const doc=await firestore(path+'?updateMask.fieldPaths=portfolioReceipt&'+precondition,{method:'PATCH',body:JSON.stringify({fields:{portfolioReceipt:field(next)}})});
      return {updateTime:doc.updateTime,receipt:doc.fields?.portfolioReceipt?value(doc.fields.portfolioReceipt):null};
    });
  console.log(JSON.stringify({event:'editorial_portfolio_receipt',runId,status:receipt.status,siteCount:receipt.siteCount,activeSiteCount:receipt.activeSiteCount,rosterScope:receipt.rosterScope,rosterFingerprint:receipt.rosterFingerprint,completedAt:receipt.completedAt,writeReadback:'confirmed',storageReads:saved.readDocuments,storageWrites:saved.writes}));
}catch(error){
  console.log(JSON.stringify({event:'editorial_portfolio_receipt',runId,status:'not_written',reason:error instanceof Error?error.message:'unknown'}));
}
