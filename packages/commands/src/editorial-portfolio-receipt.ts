import { createHash } from 'node:crypto';
import type { EditorialTriage } from './editorial-public-triage.js';
import { CLEF_SAMPLE_POLICY_V1, CLEF_SAMPLE_POLICY_V2, CLEF_SAMPLE_POLICY_V3 } from './editorial-sample-policy.js';
import { MAX_EDITORIAL_RECHECK_HINTS } from './editorial-recheck-hints.js';
import { CLEF_REPAIR_MAX_VALUE_RISK, CLEF_REPAIR_POLICY, CLEF_REPAIR_RUBRIC, verifiedNativeReceiptPolicy, readEditorialRepairRouting, type RecheckEvidence, type RoutingEvidenceCoverage, type SamplePolicyBreakdown } from './editorial-repair-queue.js';

export const EDITORIAL_PORTFOLIO_RECEIPT_PATH = '/seoPlanningDigests/_editorialBudget/state/current';
export const EDITORIAL_PORTFOLIO_RECEIPT_VERSION = 1 as const;
export const EDITORIAL_PORTFOLIO_POLICY = CLEF_REPAIR_POLICY;
export const EDITORIAL_PORTFOLIO_RUBRIC = CLEF_REPAIR_RUBRIC;
export const EDITORIAL_PORTFOLIO_ROSTER_SCOPE = 'active_site_registry_query_only' as const;
export const EDITORIAL_PORTFOLIO_UNOBSERVED_STATUSES = ['planned','building','paused','archived'] as const;
const siteStatuses = new Set(['planned','building','active','paused','archived']);

/** Point-in-time public page observations, never inventory, edit permission, or queue departures. */
type SameVersionFullRechecks={aboveThreshold:number;atOrBelowThreshold:number;priorActionablePassed:number};
export type ThisRunPublicScores={returned:number;aboveThreshold:number;atOrBelowThreshold:number;unverified:number};
type ConfirmedPublicScores={thisRunPublicScores:ThisRunPublicScores;sameVersionFullRechecks?:SameVersionFullRechecks};
type FreshPublicRow={url:string;fullSha:string;excerptSha:string;valueRisk:number;claimRisk:number};
function validThisRunPublicScores(x:unknown):x is ThisRunPublicScores {
  if(!isRecord(x)||Object.keys(x).length!==4||
    !['returned','aboveThreshold','atOrBelowThreshold','unverified'].every(k=>validCount(x[k])))return false;
  const n=x as ThisRunPublicScores;
  return n.returned>0&&n.returned<=64&&n.returned===n.aboveThreshold+n.atOrBelowThreshold+n.unverified;
}
function validSameVersionFullRechecks(r:unknown,n:unknown):r is SameVersionFullRechecks {
  if(!validThisRunPublicScores(n)||!isRecord(r)||Object.keys(r).length!==3||!['aboveThreshold','atOrBelowThreshold','priorActionablePassed'].every(k=>validCount(r[k])))return false;
  const q=r as SameVersionFullRechecks;
  return (!!q.aboveThreshold||!!q.atOrBelowThreshold)&&q.aboveThreshold<=n.aboveThreshold&&q.atOrBelowThreshold<=n.atOrBelowThreshold&&q.priorActionablePassed<=q.atOrBelowThreshold;
}
// Only the accepted, uncached, metered native response path calls observe. Store no text or URLs in the receipt.
// Match canonical target, current source/excerpt/grade and capture time in the existing successful PATCH response.
// Old site rows, a no-score run, a failed CAS, an unavailable/ambiguous write never create a score observation.
export function createPublicScoreObservation(canonical:(url:string)=>string,origin:string,previous?:EditorialTriage){
  const rows=new Map<string,FreshPublicRow|null>();
  const confirmedDetailed=(result:EditorialTriage,saved:unknown):ConfirmedPublicScores|undefined=>{
      try{
        if(!validCount(result.scored)||!result.scored||result.scored>64||!['sampled','partial'].includes(result.status)||
          !isRecord(saved)||saved.status!==result.status||saved.capturedAt!==result.capturedAt||saved.scored!==result.scored||
          !Array.isArray(saved.visits)||!Array.isArray(saved.queue)||!Array.isArray(result.visits)||!Array.isArray(result.queue))return;
        let aboveThreshold=0,atOrBelowThreshold=0;
        const rechecks:SameVersionFullRechecks={aboveThreshold:0,atOrBelowThreshold:0,priorActionablePassed:0};
        const captureAt=Date.parse(result.capturedAt);
        const priorRouting=previous?readEditorialRepairRouting(previous,canonical,captureAt):null;
        const currentRouting=readEditorialRepairRouting(saved as unknown as EditorialTriage,canonical,captureAt);
        const equalRecord=(a:unknown,b:unknown)=>isRecord(a)&&isRecord(b)&&Object.keys(a).length===Object.keys(b).length&&Object.entries(a).every(([key,val])=>Object.hasOwn(b,key)&&b[key]===val);
        const validUnheld=(route:unknown,key:string)=>isRecord(route)&&['heldScoreKeys','manualHoldKeys'].every(name=>{
          const list=route[name];return Array.isArray(list)&&Array.from(list).every(x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x))&&new Set(list).size===list.length&&!list.includes(key);
        });
        const sameCurrentRouting=(a:unknown,b:unknown)=>isRecord(a)&&isRecord(b)&&
          ['policyVersion','rubricVersion','capturedAt','inventoryComplete','heldLookupComplete','releaseLookupComplete','unscoredInInventory','heldInScope'].every(k=>a[k]===b[k])&&
          ['heldScoreKeys','manualHoldKeys'].every(k=>Array.isArray(a[k])&&Array.isArray(b[k])&&JSON.stringify(a[k])===JSON.stringify(b[k]));
        for(const [k,row] of rows){
          if(!row)continue;
          const sourceVs=result.visits.filter(v=>v.key===k);
          const sourceQs=result.queue.filter(q=>canonical(q.url)===k);
          const vs=saved.visits.filter(v=>isRecord(v)&&v.key===k);
          const qs=saved.queue.filter(q=>isRecord(q)&&typeof q.url==='string'&&canonical(q.url)===k);
          if(sourceVs.length!==1||sourceQs.length!==1||vs.length!==1||qs.length!==1)continue;
          const [sv]=sourceVs,[sq]=sourceQs,[v]=vs,[q]=qs;
          const capture=Date.parse(result.capturedAt);
          // Both the current in-memory result AND its persisted pair must satisfy
          // the normal native-policy and extractor gate, with identical markers.
          const originalPolicy=verifiedNativeReceiptPolicy(sq,sv,capture);
          if(originalPolicy===null||verifiedNativeReceiptPolicy(q,v,capture)!==originalPolicy||
            q.samplePolicyVersion!==sq.samplePolicyVersion||v.samplePolicyVersion!==sv.samplePolicyVersion||
            q.bodyExtractorVersion!==sq.bodyExtractorVersion||v.bodyExtractorVersion!==sv.bodyExtractorVersion)continue;
          // As in normal V2 routing, an uncertain attempt means no current
          // verified observation even if an earlier receipt is still present.
          if((originalPolicy===CLEF_SAMPLE_POLICY_V2||originalPolicy===CLEF_SAMPLE_POLICY_V3)&&(sv.pendingScoreReason!==undefined||v.pendingScoreReason!==undefined||
            Object.hasOwn(sv,'lastNativeAttempt')||Object.hasOwn(v,'lastNativeAttempt')))continue;
          // V2 carries a bounded native meter/witness; reject a replacement
          // even if the replacement independently satisfies the native schema.
          const originalWitness=sv.nativeSampleReceipt,savedWitness=v.nativeSampleReceipt;
          if(originalWitness!==undefined||savedWitness!==undefined){
            if(!isRecord(originalWitness)||!isRecord(savedWitness)||
              Object.keys(originalWitness).length!==Object.keys(savedWitness).length||
              Object.entries(originalWitness).some(([key,originalValue])=>!Object.hasOwn(savedWitness,key)||originalValue!==savedWitness[key]))continue;
          }
          const matches=(candidate:typeof sq,visit:typeof sv)=>candidate.url===row.url&&visit.at===result.capturedAt&&
            visit.scoredAt===result.capturedAt&&candidate.observedAt===result.capturedAt&&!visit.unavailable&&!visit.pendingScoreReason&&
            visit.scoreRubricVersion===CLEF_REPAIR_RUBRIC&&visit.fullSha===row.fullSha&&visit.excerptSha===row.excerptSha&&
            candidate.excerptSha===row.excerptSha&&visit.valueRisk===row.valueRisk&&candidate.valueRisk===row.valueRisk&&
            visit.claimRisk===row.claimRisk&&candidate.claimRisk===row.claimRisk;
          if(!matches(sq,sv)||!matches(q,v))continue;
          if(row.valueRisk>CLEF_REPAIR_MAX_VALUE_RISK)aboveThreshold++;else atOrBelowThreshold++;
          // Count only a confirmed SAME-body old V1 fail → V3 evaluation.
          // The original store, current result and successful CAS response
          // must all agree on the exact old legacy witness. No edit/release.
          if(originalPolicy===CLEF_SAMPLE_POLICY_V3&&previous&&sv.legacyV1){
            const oldQ=previous.queue.filter(c=>canonical(c.url)===k),oldV=(previous.visits??[]).filter(c=>c.key===k);
            if(oldQ.length!==1||oldV.length!==1)continue;
            const [pq]=oldQ,[pv]=oldV;
            if(pq.url!==row.url||verifiedNativeReceiptPolicy(pq,pv,Date.parse(previous.capturedAt))!==CLEF_SAMPLE_POLICY_V1||
              pq.valueRisk<=CLEF_REPAIR_MAX_VALUE_RISK||pv.fullSha!==row.fullSha||pq.excerptSha===row.excerptSha||
              pv.pendingScoreReason!==undefined||Object.hasOwn(pv,'lastNativeAttempt')||Object.hasOwn(pv,'legacyV1')||Object.hasOwn(pv,'nativeSampleReceipt'))continue;
            const expectedLegacy={at:pv.at,scoredAt:pv.scoredAt,fullSha:pv.fullSha,excerptSha:pv.excerptSha,valueRisk:pv.valueRisk,claimRisk:pv.claimRisk,scoreRubricVersion:pv.scoreRubricVersion,...(pv.bodyExtractorVersion?{bodyExtractorVersion:pv.bodyExtractorVersion}:{})};
            if(!equalRecord(sv.legacyV1,expectedLegacy)||!equalRecord(v.legacyV1,expectedLegacy))continue;
            if(row.valueRisk>CLEF_REPAIR_MAX_VALUE_RISK)rechecks.aboveThreshold++;
            else {
              rechecks.atOrBelowThreshold++;
              const flags=currentRouting.evidenceCoverage,route=saved.queueRouting,observation=v.routingObservation;
              // This subset alone has an actual previously active queue
              // member, plus a currently verified unheld V3 pass in the
              // same successful CAS. Unknown/partial evidence is never exit.
              if(priorRouting?.activeReviewQueue.some(c=>c.url===pq.url&&c.observedAt===pq.observedAt&&c.excerptSha===pq.excerptSha&&c.valueRisk===pq.valueRisk&&c.claimRisk===pq.claimRisk&&c.samplePolicyVersion===pq.samplePolicyVersion)&&
                flags?.inventoryComplete&&flags.heldLookupComplete&&flags.releaseLookupComplete&&currentRouting.counts&&
                validUnheld(previous.queueRouting,k)&&validUnheld(result.queueRouting,k)&&validUnheld(route,k)&&sameCurrentRouting(result.queueRouting,route)&&
                isRecord(observation)&&equalRecord(sv.routingObservation,observation)&&observation.inventorySeenAt===result.capturedAt&&
                (!Object.hasOwn(observation,'lastKnownReleaseAt')||typeof observation.lastKnownReleaseAt==='number'&&Number.isSafeInteger(observation.lastKnownReleaseAt)&&observation.lastKnownReleaseAt>0&&observation.lastKnownReleaseAt<=captureAt))
                rechecks.priorActionablePassed++;
            }
          }
        }
        const n:ThisRunPublicScores={returned:result.scored,aboveThreshold,atOrBelowThreshold,unverified:result.scored-aboveThreshold-atOrBelowThreshold};
        if(!validThisRunPublicScores(n))return undefined;
        return {thisRunPublicScores:n,...(validSameVersionFullRechecks(rechecks,n)?{sameVersionFullRechecks:rechecks}:{})};
      }catch{return undefined;}
  };
  return {
    observe(row:FreshPublicRow){
      try{
        if(new URL(row.url).origin!==origin||![row.fullSha,row.excerptSha].every(x=>/^[a-f0-9]{64}$/.test(x))||
          ![row.valueRisk,row.claimRisk].every(n=>Number.isFinite(n)&&n>=0&&n<=1))return;
        const k=canonical(row.url);
        if(k)rows.set(k,rows.has(k)?null:{...row});
      }catch{/* no evidence */}
    },
    // Exact, unique rows observed only on this run's accepted native-score path.
    // A duplicate canonical key is ambiguous and deliberately excluded.
    freshFailKeys():string[]{return [...rows].filter(([,row])=>row!==null&&row.valueRisk>CLEF_REPAIR_MAX_VALUE_RISK).map(([key])=>key);},
    confirmed(result:EditorialTriage,saved:unknown):ThisRunPublicScores|undefined{return confirmedDetailed(result,saved)?.thisRunPublicScores;},
    confirmedDetailed,
  };
}

// Routing demand only, sampled from the site's already-read digest and
// sitemap. Never a native grade, release/owner receipt or live queue total.
export type EditorialRecheckHintDemand={observedAt:string;pending:number;due:number};
export type EditorialPortfolioSiteObservation = {
  siteId: string;
  status: 'sampled' | 'partial' | 'failed' | 'excluded';
  capturedAt: string | null;
  coverage: 'sampled' | 'partial' | 'unavailable';
  counts: { actionable: number; recheck: number; clefPassCurrent: number; held: number } | null;
  // Absent on legacy receipts; unknown rather than zero. This is only an observed-score split.
  recheckEvidence?: RecheckEvidence;
  evidenceCoverage?: RoutingEvidenceCoverage;
  // Readers of legacy receipts do not infer these counts from aggregate scores.
  samplePolicyBreakdown?: SamplePolicyBreakdown;
  thisRunPublicScores?: ThisRunPublicScores;
  // Optional separate site observation, preserving the old 4-key reader contract.
  sameVersionFullRechecks?: SameVersionFullRechecks;
  recheckHintDemand?: EditorialRecheckHintDemand;
};
export type EditorialPortfolioReceipt = {
  schemaVersion: typeof EDITORIAL_PORTFOLIO_RECEIPT_VERSION;
  policyVersion: typeof EDITORIAL_PORTFOLIO_POLICY;
  rubricVersion: typeof EDITORIAL_PORTFOLIO_RUBRIC;
  runId: string;
  startedAt: string;
  completedAt: string;
  observation: 'latest_completed_triage_snapshot_not_live_state';
  status: 'complete' | 'partial';
  rosterScope: typeof EDITORIAL_PORTFOLIO_ROSTER_SCOPE;
  unobservedStatuses: typeof EDITORIAL_PORTFOLIO_UNOBSERVED_STATUSES;
  rosterCapturedAt: string;
  rosterFingerprint: string;
  activeSiteIds: string[];
  siteCount: number;
  activeSiteCount: number;
  sites: Array<EditorialPortfolioSiteObservation & { siteStatus: string }>;
  totals: { actionable: number; recheck: number; clefPassCurrent: number; held: number } | null;
  // Present only for a complete roster with an exact per-site partition.
  samplePolicyTotals?: SamplePolicyBreakdown;
};
export type EditorialPortfolioReceiptView =
  | { status: 'unavailable'; reason: string; receipt: null }
  | { status: 'stale' | 'partial' | 'complete'; asOf: string; ageMs: number; receipt: EditorialPortfolioReceipt };

const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const validTime = (s: unknown): s is string => typeof s === 'string' && Number.isFinite(Date.parse(s));
const validCount = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
const isRecord = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
function validRecheckHintDemand(x:unknown,started:number,completed:number):x is EditorialRecheckHintDemand {
  if(!isRecord(x)||Object.keys(x).length!==3||!validCount(x.pending)||!validCount(x.due)||x.pending>MAX_EDITORIAL_RECHECK_HINTS||x.due>x.pending||
    typeof x.observedAt!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(x.observedAt)||!validTime(x.observedAt))return false;
  const observed=Date.parse(x.observedAt);
  return new Date(observed).toISOString()===x.observedAt&&observed>=started&&observed<=completed;
}
const validId = (id: unknown): id is string => typeof id === 'string' && /^[A-Za-z0-9-][A-Za-z0-9_-]{0,99}$/.test(id) && !id.startsWith('_');

function validRoutingEvidence(recheck:unknown,coverage:unknown,counts:unknown,classifiedCoverage:unknown):boolean {
  if(!isRecord(recheck)||!isRecord(coverage)||!isRecord(counts))return false;
  const keys=['unscoredInObservedInventory','historicalNativeAboveThreshold','historicalNativeAtOrBelowThreshold','unknownOrIncompatible'];
  const flagKeys=['inventoryComplete','heldLookupComplete','releaseLookupComplete'];
  if(Object.keys(recheck).length!==keys.length||!keys.every(k=>validCount(recheck[k]))||Object.keys(coverage).length!==flagKeys.length||!flagKeys.every(k=>typeof coverage[k]==='boolean'))return false;
  const total=keys.reduce((n,k)=>n+Number(recheck[k]),0);
  if(!validCount(total)||!validCount(counts.recheck)||!validCount(counts.held)||total!==counts.recheck)return false;
  const expectedCoverage=counts.recheck>0||counts.held>0||!coverage.inventoryComplete||!coverage.heldLookupComplete||!coverage.releaseLookupComplete?'partial':'sampled';
  return classifiedCoverage===expectedCoverage;
}

const policyKeys=['v1Actionable','v1Pass','v2Actionable','v2Pass','migrationPending'] as const;
function validSamplePolicyBreakdown(x:unknown,counts:unknown):x is SamplePolicyBreakdown {
  if(!isRecord(x)||!isRecord(counts)||!policyKeys.every(k=>validCount(x[k])))return false;
  const v3=Object.hasOwn(x,'v3Actionable')||Object.hasOwn(x,'v3Pass');
  if(Object.keys(x).length!==policyKeys.length+(v3?2:0)||v3&&(!validCount(x.v3Actionable)||!validCount(x.v3Pass)))return false;
  const a=Number(x.v1Actionable)+Number(x.v2Actionable)+(v3?Number(x.v3Actionable):0),p=Number(x.v1Pass)+Number(x.v2Pass)+(v3?Number(x.v3Pass):0),
    migration=Number(x.v1Actionable)+Number(x.v1Pass);
  return validCount(a)&&validCount(p)&&validCount(migration)&&a===counts.actionable&&p===counts.clefPassCurrent&&migration===x.migrationPending;
}
function summedSamplePolicies(rows:readonly SamplePolicyBreakdown[]):SamplePolicyBreakdown|null {
  const sum:SamplePolicyBreakdown={v1Actionable:0,v1Pass:0,v2Actionable:0,v2Pass:0,migrationPending:0};
  for(const row of rows){
    for(const k of policyKeys){sum[k]+=row[k];if(!validCount(sum[k]))return null;}
    if(row.v3Actionable!==undefined||row.v3Pass!==undefined){
      sum.v3Actionable=(sum.v3Actionable??0)+(row.v3Actionable??0);sum.v3Pass=(sum.v3Pass??0)+(row.v3Pass??0);
      if(!validCount(sum.v3Actionable)||!validCount(sum.v3Pass))return null;
    }
  }
  return sum;
}

export function buildEditorialPortfolioReceipt(input: {
  runId: string; startedAt: string; completedAt: string;
  roster: Array<{ id: string; status: string; repository?: string | null; productionUrl?: string | null }>;
  observations: EditorialPortfolioSiteObservation[];
}): EditorialPortfolioReceipt {
  if (!input.runId.trim() || !validTime(input.startedAt) || !validTime(input.completedAt) || Date.parse(input.completedAt) < Date.parse(input.startedAt)) {
    throw new Error('invalid_portfolio_run_metadata');
  }
  const roster = input.roster.map(s => ({
    id: s.id, status: s.status,
    repository: s.repository ?? null, productionUrl: s.productionUrl ?? null,
  })).sort((a,b) => a.id.localeCompare(b.id));
  if (!roster.length || roster.some(s => !validId(s.id) || s.status !== 'active') || new Set(roster.map(s => s.id)).size !== roster.length) {
    throw new Error('invalid_site_roster');
  }
  const rosterIds = new Set(roster.map(s=>s.id));
  const observations = new Map<string, EditorialPortfolioSiteObservation>();
  for (const o of input.observations) {
    if (!validId(o.siteId) || !rosterIds.has(o.siteId) || observations.has(o.siteId)) throw new Error('invalid_or_duplicate_site_observation');
    observations.set(o.siteId, o);
  }
  const sites = roster.map(site => {
    if (site.status !== 'active') return {siteId:site.id,siteStatus:site.status,status:'excluded' as const,capturedAt:null,coverage:'unavailable' as const,counts:null};
    const o = observations.get(site.id);
    if (!o) return { siteId: site.id, siteStatus:site.status, status: 'failed' as const, capturedAt: null, coverage: 'unavailable' as const, counts: null };
    const counts = o.counts && Object.values(o.counts).every(validCount) ? o.counts : null;
    const timestamp = validTime(o.capturedAt) ? o.capturedAt : null;
    const status = o.status === 'sampled' && o.coverage === 'sampled' && counts && timestamp ? 'sampled' as const : o.status === 'failed' ? 'failed' as const : 'partial' as const;
    const hasRunScores=Object.hasOwn(o,'thisRunPublicScores');
    if(hasRunScores&&(!validThisRunPublicScores(o.thisRunPublicScores)||status==='failed'||!timestamp||
      Date.parse(timestamp)<Date.parse(input.startedAt)||Date.parse(timestamp)>Date.parse(input.completedAt)))throw Error('invalid_this_run_observation');
    const hasRunRechecks=Object.hasOwn(o,'sameVersionFullRechecks');
    if(hasRunRechecks&&(!hasRunScores||!validSameVersionFullRechecks(o.sameVersionFullRechecks,o.thisRunPublicScores)))throw Error('invalid_same_version_full_rechecks');
    const hasHintDemand=Object.hasOwn(o,'recheckHintDemand');
    if(hasHintDemand&&!validRecheckHintDemand(o.recheckHintDemand,Date.parse(input.startedAt),Date.parse(input.completedAt)))throw Error('invalid_recheck_hint_demand');
    const hasRoutingEvidence=o.recheckEvidence!==undefined||o.evidenceCoverage!==undefined;
    if(hasRoutingEvidence&&!validRoutingEvidence(o.recheckEvidence,o.evidenceCoverage,counts,o.coverage))throw Error('invalid_routing_evidence');
    const hasSamplePolicyBreakdown=o.samplePolicyBreakdown!==undefined;
    if(hasSamplePolicyBreakdown&&!validSamplePolicyBreakdown(o.samplePolicyBreakdown,counts))throw Error('invalid_sample_policy_breakdown');
    return { siteId: site.id, siteStatus:site.status, status, capturedAt: timestamp, coverage: status === 'sampled' ? 'sampled' as const : o.coverage, counts: status === 'failed' ? null : counts,
      ...(status!=='failed'&&hasRoutingEvidence?{recheckEvidence:o.recheckEvidence,evidenceCoverage:o.evidenceCoverage}:{}),
      ...(status!=='failed'&&hasSamplePolicyBreakdown?{samplePolicyBreakdown:o.samplePolicyBreakdown}:{}),
      ...(hasRunScores?{thisRunPublicScores:o.thisRunPublicScores}:{}),...(hasRunRechecks?{sameVersionFullRechecks:o.sameVersionFullRechecks}:{}),...(hasHintDemand?{recheckHintDemand:o.recheckHintDemand}:{}) };
  });
  const activeSiteIds=roster.filter(s=>s.status==='active').map(s=>s.id);
  const activeSites=sites.filter(s=>s.siteStatus==='active');
  const complete = activeSites.length>0 && activeSites.every(s => s.status === 'sampled' && s.counts !== null);
  const totals = complete ? activeSites.reduce((sum,s) => ({
    actionable: sum.actionable + s.counts!.actionable,
    recheck: sum.recheck + s.counts!.recheck,
    clefPassCurrent: sum.clefPassCurrent + s.counts!.clefPassCurrent,
    held: sum.held + s.counts!.held,
  }), {actionable:0,recheck:0,clefPassCurrent:0,held:0}) : null;
  const partitions=activeSites.flatMap(s=>'samplePolicyBreakdown' in s&&s.samplePolicyBreakdown?[s.samplePolicyBreakdown]:[]);
  const samplePolicyTotals=complete&&partitions.length===activeSites.length?summedSamplePolicies(partitions):null;
  if(complete&&partitions.length===activeSites.length&&(!samplePolicyTotals||!validSamplePolicyBreakdown(samplePolicyTotals,totals)))throw Error('invalid_sample_policy_totals');
  const rosterFingerprint = hash(JSON.stringify(roster));
  return {
    schemaVersion: EDITORIAL_PORTFOLIO_RECEIPT_VERSION,
    policyVersion: EDITORIAL_PORTFOLIO_POLICY,
    rubricVersion: EDITORIAL_PORTFOLIO_RUBRIC,
    runId: input.runId,
    startedAt: input.startedAt,
    completedAt: input.completedAt,
    observation: 'latest_completed_triage_snapshot_not_live_state',
    status: complete ? 'complete' : 'partial',
    rosterScope: EDITORIAL_PORTFOLIO_ROSTER_SCOPE,
    unobservedStatuses: EDITORIAL_PORTFOLIO_UNOBSERVED_STATUSES,
    rosterCapturedAt: input.completedAt,
    rosterFingerprint,
    activeSiteIds,
    siteCount: roster.length,
    activeSiteCount: activeSiteIds.length,
    sites,
    totals,
    ...(samplePolicyTotals?{samplePolicyTotals}:{}),
  };
}

function isReceipt(raw: unknown): raw is EditorialPortfolioReceipt {
  if (!isRecord(raw) || raw.schemaVersion !== EDITORIAL_PORTFOLIO_RECEIPT_VERSION ||
      raw.policyVersion !== EDITORIAL_PORTFOLIO_POLICY || raw.rubricVersion !== EDITORIAL_PORTFOLIO_RUBRIC ||
      typeof raw.runId !== 'string' || !raw.runId || !validTime(raw.startedAt) || !validTime(raw.completedAt) ||
      Date.parse(raw.completedAt) < Date.parse(raw.startedAt) ||
      raw.observation !== 'latest_completed_triage_snapshot_not_live_state' ||
      (raw.status !== 'complete' && raw.status !== 'partial') ||
      raw.rosterScope !== EDITORIAL_PORTFOLIO_ROSTER_SCOPE || JSON.stringify(raw.unobservedStatuses)!==JSON.stringify(EDITORIAL_PORTFOLIO_UNOBSERVED_STATUSES) ||
      !validTime(raw.rosterCapturedAt) || typeof raw.rosterFingerprint !== 'string' || !/^[0-9a-f]{64}$/.test(raw.rosterFingerprint) ||
      !Array.isArray(raw.activeSiteIds) || !validCount(raw.activeSiteCount) || !validCount(raw.siteCount) ||
      raw.activeSiteIds.length !== raw.activeSiteCount || raw.activeSiteCount !== raw.siteCount ||
      raw.activeSiteIds.some((id: unknown) => !validId(id)) || new Set(raw.activeSiteIds).size !== raw.activeSiteIds.length ||
      !Array.isArray(raw.sites) || raw.sites.length !== raw.siteCount) return false;
  const activeSiteIds = raw.activeSiteIds as string[];
  const siteRows = raw.sites as unknown[];
  const byId = new Map<string, Record<string, unknown>>();
  for (const item of siteRows) {
    if (!isRecord(item) || !validId(item.siteId)) return false;
    byId.set(item.siteId, item);
  }
  if (byId.size !== raw.siteCount || activeSiteIds.some(id => byId.get(id)?.siteStatus !== 'active')) return false;
  if (siteRows.filter(item=>isRecord(item)&&item.siteStatus==='active').length!==raw.activeSiteCount || siteRows.some(item=>isRecord(item)&&item.siteStatus!=='active')) return false;
  for (const item of siteRows) {
    if (!isRecord(item)) return false;
    const site=item;
    if (!validId(site.siteId) || typeof site.siteStatus!=='string' || !siteStatuses.has(site.siteStatus) ||
        (site.status !== 'sampled' && site.status !== 'partial' && site.status !== 'failed' && site.status !== 'excluded') ||
        (site.coverage !== 'sampled' && site.coverage !== 'partial' && site.coverage !== 'unavailable') ||
        (site.capturedAt !== null && !validTime(site.capturedAt))) return false;
    if (site.counts !== null && (!isRecord(site.counts) || !validCount(site.counts.actionable) || !validCount(site.counts.recheck) ||
        !validCount(site.counts.clefPassCurrent) || !validCount(site.counts.held))) return false;
    if ((site.status === 'failed' || site.status === 'excluded') && site.counts !== null) return false;
    if(Object.hasOwn(site,'thisRunPublicScores')&&(!validThisRunPublicScores(site.thisRunPublicScores)||
      site.status==='failed'||site.status==='excluded'||!validTime(site.capturedAt)||
      Date.parse(site.capturedAt)<Date.parse(raw.startedAt)||Date.parse(site.capturedAt)>Date.parse(raw.completedAt)))return false;
    if(Object.hasOwn(site,'recheckHintDemand')&&!validRecheckHintDemand(site.recheckHintDemand,Date.parse(raw.startedAt),Date.parse(raw.completedAt)))return false;
    if(Object.hasOwn(site,'sameVersionFullRechecks')&&(!Object.hasOwn(site,'thisRunPublicScores')||!validSameVersionFullRechecks(site.sameVersionFullRechecks,site.thisRunPublicScores)))return false;
    if((Object.hasOwn(site,'recheckEvidence')||Object.hasOwn(site,'evidenceCoverage'))&&!validRoutingEvidence(site.recheckEvidence,site.evidenceCoverage,site.counts,site.coverage))return false;
    if(Object.hasOwn(site,'samplePolicyBreakdown')&&(!validSamplePolicyBreakdown(site.samplePolicyBreakdown,site.counts)||site.status==='failed'||site.status==='excluded'))return false;
    if (site.siteStatus !== 'active' && site.status !== 'excluded') return false;
    if (site.siteStatus === 'active' && site.status === 'excluded') return false;
    if (site.status === 'sampled' && site.counts === null) return false;
  }
  if (raw.status === 'complete' && (!isRecord(raw.totals) || raw.activeSiteCount === 0 ||
      siteRows.some(item=>isRecord(item)&&item.siteStatus==='active'&&(item.status!=='sampled'||item.coverage!=='sampled'||item.counts===null)))) return false;
  if (raw.totals !== null && (!isRecord(raw.totals) || !validCount(raw.totals.actionable) || !validCount(raw.totals.recheck) ||
      !validCount(raw.totals.clefPassCurrent) || !validCount(raw.totals.held))) return false;
  if (raw.status === 'complete') {
    const summed = siteRows.reduce<{actionable:number;recheck:number;clefPassCurrent:number;held:number}>((sum, item) => {
      if (!isRecord(item) || item.siteStatus !== 'active' || !isRecord(item.counts)) return sum;
      return {
        actionable: sum.actionable + Number(item.counts.actionable),
        recheck: sum.recheck + Number(item.counts.recheck),
        clefPassCurrent: sum.clefPassCurrent + Number(item.counts.clefPassCurrent),
        held: sum.held + Number(item.counts.held),
      };
    }, {actionable:0,recheck:0,clefPassCurrent:0,held:0});
    if (!isRecord(raw.totals) || raw.totals.actionable !== summed.actionable || raw.totals.recheck !== summed.recheck ||
        raw.totals.clefPassCurrent !== summed.clefPassCurrent || raw.totals.held !== summed.held) return false;
  }
  const partitions=siteRows.flatMap(item=>isRecord(item)&&validSamplePolicyBreakdown(item.samplePolicyBreakdown,item.counts)?[item.samplePolicyBreakdown]:[]);
  const completePartition=raw.status==='complete'&&partitions.length===siteRows.length;
  if(completePartition){
    const sum=summedSamplePolicies(partitions),supplied=raw.samplePolicyTotals;
    if(!sum||!validSamplePolicyBreakdown(supplied,raw.totals)||
      !policyKeys.every(k=>supplied[k]===sum[k])||supplied.v3Actionable!==sum.v3Actionable||supplied.v3Pass!==sum.v3Pass)return false;
  }else if(Object.hasOwn(raw,'samplePolicyTotals'))return false;
  if (raw.status === 'partial' && (raw.totals !== null ||
      siteRows.filter(item=>isRecord(item)&&item.siteStatus==='active').every(item=>isRecord(item)&&item.status==='sampled'&&item.coverage==='sampled'&&item.counts!==null))) return false;
  return true;
}

// The day admission already reads this document. A prior receipt may select a
// fresh query, never establish ownership, clear a hold or authorize an edit.
export function editorialCoverageDemand(raw:unknown,roster:ReadonlyArray<{id:string;status:string;repository?:string|null;productionUrl?:string|null}>,now:number,kind:'ordinary'|'recheckHints'='ordinary'):Set<string>{
  const none=new Set<string>();
  if(!Number.isFinite(now)||!isReceipt(raw))return none;
  const end=Date.parse(raw.completedAt),maxAge=2*86400000;
  if(end>now||now-end>maxAge)return none;
  const current=roster.map(s=>({id:s.id,status:s.status,repository:s.repository??null,productionUrl:s.productionUrl??null})).sort((a,b)=>a.id.localeCompare(b.id));
  if(current.length!==raw.activeSiteCount||new Set(current.map(s=>s.id)).size!==current.length||
    current.some((s,i)=>s.status!=='active'||s.id!==raw.activeSiteIds[i])||hash(JSON.stringify(current))!==raw.rosterFingerprint)return none;
  const repos=new Map<string,number>(),origins=new Map<string,number>();
  const identity=current.map(s=>{
    const repo=(s.repository??'').trim().toLowerCase().replace(/^https?:\/\/github\.com\//,'').replace(/\/$/,'').replace(/\.git$/,'');
    let origin='';try{origin=new URL(s.productionUrl??'').origin;}catch{/* omitted or malformed is not a candidate */}
    if(repo)repos.set(repo,(repos.get(repo)??0)+1);
    if(origin)origins.set(origin,(origins.get(origin)??0)+1);
    return [s.id,{repo,origin}] as const;
  });
  const byId=new Map(identity);
  for(const s of raw.sites){
    const id=byId.get(s.siteId),c=s.counts,g=s.evidenceCoverage,at=Date.parse(s.capturedAt??'');
    const independent=!!id&&/^[a-z0-9-]+\/[a-z0-9._-]+$/.test(id.repo)&&repos.get(id.repo)===1&&origins.get(id.origin)===1;
    if(kind==='recheckHints'){
      const h=s.recheckHintDemand;
      if(independent&&h&&h.due>0&&now-Date.parse(h.observedAt)<=maxAge)none.add(s.siteId);
      continue;
    }
    if(independent&&
      s.status==='partial'&&s.coverage==='partial'&&Number.isFinite(at)&&at<=end&&now-at<=maxAge&&
      c&&c.actionable===0&&c.held===0&&c.recheck>0&&g?.inventoryComplete===true&&(!g.heldLookupComplete||!g.releaseLookupComplete)&&
      ((s.thisRunPublicScores?.aboveThreshold??0)>0||(s.recheckEvidence?.historicalNativeAboveThreshold??0)>0))none.add(s.siteId);
  }
  return none;
}
export async function readEditorialPortfolioReceipt(
  readDocument: (path: string) => Promise<{ fields?: Record<string, unknown> }>,
  now = Date.now(),
): Promise<EditorialPortfolioReceiptView> {
  let doc: { fields?: Record<string, unknown> };
  try { doc = await readDocument(EDITORIAL_PORTFOLIO_RECEIPT_PATH); }
  catch (error: unknown) {
    if (isRecord(error) && Number(error.status) === 404) return {status:'unavailable',reason:'receipt_not_found',receipt:null};
    throw error;
  }
  const raw = doc?.fields?.portfolioReceipt;
  if (!raw || !isReceipt(raw)) return {status:'unavailable',reason:'receipt_missing_or_invalid',receipt:null};
  const ageMs = now - Date.parse(raw.completedAt);
  if (!Number.isFinite(ageMs) || ageMs < 0) return {status:'unavailable',reason:'invalid_receipt_time',receipt:null};
  if (ageMs > 2*86_400_000) return {status:'stale',asOf:raw.completedAt,ageMs,receipt:raw};
  return {status:raw.status,asOf:raw.completedAt,ageMs,receipt:raw};
}


function stableJson(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(stableJson).join(',') + ']';
  if (isRecord(value)) return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + stableJson(value[key])).join(',') + '}';
  return JSON.stringify(value);
}

/** One receipt GET plus one compare-and-set PATCH; verify the PATCH response itself. */
export async function persistEditorialPortfolioReceipt(
  receipt: EditorialPortfolioReceipt,
  readDocument: (path: string) => Promise<{ updateTime?: string }>,
  patchDocument: (path: string, updateTime: string, receipt: EditorialPortfolioReceipt) => Promise<{ updateTime?: string; receipt?: unknown }>,
) {
  const current = await readDocument(EDITORIAL_PORTFOLIO_RECEIPT_PATH);
  if (!current?.updateTime) throw new Error('missing_budget_update_time');
  const saved = await patchDocument(EDITORIAL_PORTFOLIO_RECEIPT_PATH,current.updateTime,receipt);
  if (!saved?.updateTime || saved.updateTime === current.updateTime ||
      !isReceipt(saved.receipt) || stableJson(saved.receipt) !== stableJson(receipt)) throw new Error('portfolio_receipt_write_not_confirmed');
  return {readDocuments:1,writes:1,updateTime:saved.updateTime};
}
