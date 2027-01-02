import { bindDescendantObservation, descendantDigest, exactImprovHistoricalCandidate, type DescendantObservation, exactJobWorldNoEditCandidate, bindJobWorldNoEditObservation, type NoEditObservation } from './seo-descendant-publication.js';
import { createHash, randomUUID } from 'node:crypto';
import { dispatchSeoDelivery } from './seo-delivery-dispatch.js';
import { MIAI_MERGED_RECOVERY_ID, JOBWORLD_J82_RECOVERY_ID, isReservedMergedRecoveryEvent, exactMiaiRecoveryCandidate, exactMiaiRecoverySite, observeMiaiMergedRecovery, settledMiaiRecoveryRecord, witnessedMiaiRecoveredCompletion, exactJobWorldJ82RecoveryCandidate, exactJobWorldJ82RecoverySite, observeJobWorldJ82MergedRecovery, settledJobWorldJ82RecoveryRecord, witnessedJobWorldJ82RecoveredCompletion } from './seo-miai-merged-recovery.js';
import { preparedHandoffErrorAmendment } from './seo-delivery-error.js';
import { centralCheckpointAdmissionError, centralHandoffAdmissionError } from './seo-handoff-admission.js';
import { hasRecordedSeoTaskRefusal } from './seo-task-refusal.js';
import { DIRECT_DRAFT_RECLAIM_EVENT, draftReclaimControllerAllowed, canObserveExpiredDirectDraft, observeExpiredDirectDraft } from './seo-direct-draft-reclaim.js';
import { DIRECT_DRAFT_REVISION_EVENT, directDraftRevisionEvidenceShape, validateDirectDraftRevision, directDraftRevisionPrNumber, directDraftCompletionEvidenceShape, validateDirectDraftCompletion, DIRECT_DRAFT_RETIREMENT_EVENT, directDraftRetirementEvidenceShape, validateDirectDraftRetirement } from './seo-direct-draft-revision.js';
import { defaultDeploymentVerification, defaultDeliveryHandoff } from './seo-task-defaults.js';
import { z } from 'zod';
import { field, value, firestore, firestoreDocumentName, FirestoreError, firestoreRoutingStatus, firestoreTargetConfiguration } from '../../db/src/firestore.js';
import type { MetricSnapshot, OptimizationEvent, SeoRecoveryPortfolioRecord, SeoRecoverySiteRecord, SeoTaskRecord, SiteArticleRecord, SiteDirectionRecord, SiteRecord } from '../../db/src/site-operations-schema.js';
import { themeCandidateForTask } from './theme-research.js';
import { assertSeoTaskEvaluation, seoTaskEvaluationShape } from './seo-evaluation-registry.js';
import { seoPlanningDigestGet } from './seo-planning-digest.js';
import { validField as validEditorialTaskField } from './editorial-site-worklist.js';
import { verifiedLegacyPagesTargets, type LegacyPagesAliasBinding } from './editorial-legacy-pages-binding.js';
import { createVerifiedReleaseLookup, extractVerifiedReleaseDocuments } from './editorial-release-lookup.js';
import { seoPortfolioPolicyDefinition, defaultSeoPortfolioPolicyRecord, growthIntakeDecision, allocationSnapshot } from './seo-portfolio-policy.js';
import type { SeoPortfolioPolicyRecord } from './seo-portfolio-policy.js';
import { SEO_UNREGISTERED_URL_REVISION_POLICY } from './seo-agent-policy.js';
import { MAX_ENCODED_PLANNING_DIGEST_BYTES } from './seo-planning-digest-capacity.js';

const entityId = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/);
const note = z.string().max(4000);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const isoTime = z.string().datetime({ offset: true });
const repository = z.string().trim().regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/).max(200);
const webUrl = z.string().url().refine(value => /^https?:\/\//i.test(value), 'URL must use http or https');
const commitSha = z.string().regex(/^[a-f0-9]{7,64}$/i);
const keywordId = z.string().regex(/^[a-f0-9]{32}$/);
const metrics = z.record(z.string().min(1).max(100), z.number().finite().nullable()).default({});
const period = z.object({ start: isoDate, end: isoDate }).strict();
const deploymentProvider = z.enum(['vercel', 'cloudflare_pages', 'github_pages', 'other']);
const siteStatus = z.enum(['planned', 'building', 'active', 'paused', 'archived']);
const siteShape = z.enum(['article', 'database', 'product', 'hybrid', 'other']);
const articleStatus = z.enum(['draft', 'published', 'paused', 'archived']);
const actionType = z.enum(['content_expand', 'title_snippet', 'internal_links', 'cta_ui', 'freshness', 'indexing', 'new_article', 'other']);
const optimizationPhase = z.enum(['proposed', 'implemented', 'evaluated', 'cancelled']);
const optimizationResult = z.enum(['pending', 'improved', 'neutral', 'worsened', 'inconclusive']);
const siteDirectionStatus = z.enum(['open', 'monitor', 'decided', 'rejected', 'superseded']);
const siteDirectionTopic = z.enum(['positioning', 'audience', 'consolidation', 'content_scope', 'monetization_model', 'page_family', 'other']);
const seoRecoveryPortfolioMode = z.enum(['normal', 'recovery']);
const seoIncidentCategory = z.enum(['search_visibility', 'content_quality', 'technical_integrity', 'measurement_integrity', 'other']);
const seoRecoverySiteState = z.enum(['suspected', 'confirmed', 'recovering', 'cleared']);
const seoRecoveryStrategy = z.enum(['unassessed', 'protect', 'consolidate', 'shrink', 'special_review']);
const seoTaskType = z.enum(['revise', 'merge', 'delete', 'internal_links', 'technical', 'new_article', 'site_expansion', 'data_expansion', 'schema_expansion']);
const seoTaskStatus = z.enum(['proposed', 'ready', 'issued', 'in_progress', 'completed', 'cancelled', 'superseded']);
const seoTaskDeploymentVerificationStatus = z.enum(['pending', 'verified', 'failed', 'not_required']);
const seoTaskDeliveryState = z.enum(['none', 'push_pending', 'branch_ready', 'pr_open', 'ci_failed', 'merged']);
const seoTaskDeliveryHandoffShape = z.object({
  state: seoTaskDeliveryState,
  branch: z.string().trim().regex(/^seo\/[A-Za-z0-9._\/-]+$/).max(240).nullable(),
  headSha: commitSha.nullable(),
  baseSha: commitSha.nullable(),
  validationSummary: note,
  handedOffAt: isoTime.nullable(),
  prNumber: z.number().int().positive().nullable(),
  prUrl: webUrl.nullable(),
  lastError: note,
  updatedAt: isoTime.nullable()
}).strict();
const seoTaskRunId = z.string().trim().min(8).max(120);
const seoGitOperationCheckpoint = z.object({
  phase: z.enum(['started', 'handoff_intent', 'handed_off', 'refused', 'review_required']),
  runId: seoTaskRunId,
  transport: z.enum(['prepared', 'verified_branch']).optional().describe('Required except for an ordinary same-run handoff_intent: omit to inherit the unchanged transport from the active started checkpoint. Explicit mismatches are rejected.'),
  branch: z.string().trim().regex(/^seo\/[A-Za-z0-9_-]{1,100}$/),
  baseSha: commitSha,
  headSha: commitSha.nullable(),
  paths: z.array(z.string().trim().min(1).max(240)).min(1).max(50),
  detail: z.string().trim().max(2000),
  updatedAt: isoTime
}).strict();
const seoTaskLeaseMinutes = z.number().int().min(15).max(180).default(75);
const seoTaskDeploymentVerificationPatch = z.object({
  status: seoTaskDeploymentVerificationStatus,
  checkedAt: isoTime.nullable().optional(),
  productionUrl: webUrl.nullable().optional(),
  deployedCommitSha: commitSha.nullable().optional(),
  detail: note.optional()
}).strict();
const seoTaskPriority = z.enum(['high', 'medium', 'low']);
const issueState = z.enum(['open', 'closed']);
const historyEntry = z.object({
  at: isoTime.optional(),
  actor: z.string().trim().min(1).max(120),
  event: z.string().trim().min(1).max(120),
  detail: z.string().trim().min(1).max(2000)
}).strict();

export const siteRegistryListShape = { status: siteStatus.optional(), limit: z.number().int().min(1).max(100).default(50), pageToken: z.string().max(4000).optional() };
export const siteRegistryGetShape = { id: entityId };
export const siteRegistryResolveShape = {
  localProjectId: entityId.optional(),
  productionUrl: webUrl.optional()
};
const siteResolveSchema = z.object(siteRegistryResolveShape).strict().refine(input => Boolean(input.localProjectId || input.productionUrl), 'localProjectId or productionUrl is required');
export const siteRegistrySaveShape = {
  id: entityId, expectedRevision: z.number().int().min(0),
  siteConceptId: entityId.nullable().optional(), localProjectId: entityId.nullable().optional(), name: z.string().trim().min(1).max(200).optional(),
  repository: repository.optional(), productionUrl: webUrl.optional(), deploymentProvider: deploymentProvider.optional(), siteShape: siteShape.optional(),
  ga4PropertyId: z.string().trim().min(1).max(200).nullable().optional(),
  searchConsoleProperty: z.string().trim().min(1).max(500).nullable().optional(), status: siteStatus.optional()
};
const siteSaveSchema = z.object(siteRegistrySaveShape).strict();

export const siteArticleListShape = { siteId: entityId, status: articleStatus.optional(), limit: z.number().int().min(1).max(100).default(50) };
export const siteArticleGetShape = { id: entityId };
export const siteArticleSaveShape = {
  id: entityId, expectedRevision: z.number().int().min(0), siteId: entityId,
  localPageId: entityId.nullable().optional(), canonicalUrl: webUrl.nullable().optional(), repo: repository.optional(),
  repoPath: z.string().trim().min(1).max(1000).refine(path => !path.startsWith('/') && !path.includes('\\') && !path.split('/').includes('..'), 'repoPath must be a safe repository-relative path').optional(),
  currentCommitSha: commitSha.nullable().optional(), slug: z.string().trim().min(1).max(300).regex(/^[^\s?#]+$/).optional(),
  title: z.string().trim().min(1).max(300).optional(), primaryKeywordId: keywordId.nullable().optional(),
  secondaryKeywordIds: z.array(keywordId).max(100).optional(), status: articleStatus.optional(),
  publishedAt: isoTime.nullable().optional(), lastUpdatedAt: isoTime.nullable().optional()
};
const articleSaveSchema = z.object(siteArticleSaveShape).strict();

const queryRow = z.object({
  query: z.string().trim().min(1).max(500), clicks: z.number().finite().min(0).nullable().default(null),
  impressions: z.number().finite().min(0).nullable().default(null), ctr: z.number().finite().min(0).max(1).nullable().default(null),
  averagePosition: z.number().finite().min(0).nullable().default(null)
}).strict();
export const metricSnapshotSaveShape = {
  id: entityId.optional(), siteId: entityId, articleId: entityId.nullable().optional(), provider: z.enum(['gsc', 'ga4']),
  periodStart: isoDate, periodEnd: isoDate, metrics, queries: z.array(queryRow).max(200).default([]),
  completeness: z.enum(['complete', 'partial', 'failed']).default('complete'), sourceVersion: z.string().trim().min(1).max(500),
  capturedAt: isoTime.optional()
};
const metricSaveSchema = z.object(metricSnapshotSaveShape).strict();
export const metricSnapshotListShape = {
  siteId: entityId, articleId: entityId.optional(), provider: z.enum(['gsc', 'ga4']).optional(),
  limit: z.number().int().min(1).max(100).default(50)
};

export const siteDirectionGetShape = { id: entityId };
export const siteDirectionCreateShape = {
  id: entityId.optional(),
  siteId: entityId,
  status: z.enum(['open', 'monitor']).default('open'),
  topic: siteDirectionTopic,
  title: z.string().trim().min(1).max(300),
  observation: note.refine(value => value.trim().length > 0),
  evidence: z.array(z.string().trim().min(1).max(1200)).min(1).max(30),
  uncertainty: note.default(''),
  proposedOptions: z.array(z.string().trim().min(1).max(1200)).max(10).default([]),
  decisionQuestion: z.string().trim().min(1).max(2000),
  constraints: z.array(z.string().trim().min(1).max(1200)).max(20).default([]),
  dedupeKey: z.string().trim().min(1).max(300),
  openedBy: z.string().trim().min(1).max(120).default('chatgpt_planner')
};
const siteDirectionCreateSchema = z.object(siteDirectionCreateShape).strict();
export const siteDirectionListShape = {
  siteId: entityId.optional(),
  status: siteDirectionStatus.optional(),
  topic: siteDirectionTopic.optional(),
  limit: z.number().int().min(1).max(100).default(50)
};
export const siteDirectionUpdateShape = {
  id: entityId,
  expectedRevision: z.number().int().min(1),
  status: siteDirectionStatus.optional(),
  observation: note.optional(),
  evidence: z.array(z.string().trim().min(1).max(1200)).min(1).max(30).optional(),
  uncertainty: note.optional(),
  proposedOptions: z.array(z.string().trim().min(1).max(1200)).max(10).optional(),
  decisionQuestion: z.string().trim().min(1).max(2000).optional(),
  decision: note.optional(),
  decisionRationale: note.optional(),
  constraints: z.array(z.string().trim().min(1).max(1200)).max(20).optional(),
  appendHistory: historyEntry.optional()
};
const siteDirectionUpdateSchema = z.object(siteDirectionUpdateShape).strict();

export const seoPortfolioPolicyGetShape = {};
export const seoPortfolioPolicyUpdateShape = {
  expectedRevision: z.number().int().min(0),
  policy: seoPortfolioPolicyDefinition,
  decisionReason: z.string().trim().min(20).max(2000),
  updatedBy: z.string().trim().min(1).max(120)
};
const portfolioPolicyUpdateSchema = z.object(seoPortfolioPolicyUpdateShape).strict();
export const seoPortfolioAllocationStatusShape = {};
export const seoRecoveryStatusShape = { siteId: entityId.optional() };
export const seoRecoveryPortfolioUpdateShape = {
  expectedRevision: z.number().int().min(0),
  mode: seoRecoveryPortfolioMode,
  incidentId: entityId.nullable().optional(),
  incidentCategory: seoIncidentCategory.optional(),
  title: z.string().trim().max(300).optional(),
  reason: note.optional(),
  evidence: z.array(z.string().trim().min(1).max(1200)).max(30).optional(),
  resolutionEvidence: z.array(z.string().trim().min(1).max(1200)).min(1).max(30).optional()
};
const seoRecoveryPortfolioUpdateSchema = z.object(seoRecoveryPortfolioUpdateShape).strict();

export const seoRecoverySiteUpdateShape = {
  siteId: entityId,
  expectedRevision: z.number().int().min(0),
  state: seoRecoverySiteState,
  strategy: seoRecoveryStrategy.default('unassessed'),
  reason: note.refine(value => value.trim().length > 0),
  evidence: z.array(z.string().trim().min(1).max(1200)).min(1).max(30),
  releaseCriteria: z.array(z.string().trim().min(1).max(1200)).min(1).max(20)
};
const seoRecoverySiteUpdateSchema = z.object(seoRecoverySiteUpdateShape).strict();

export const seoTaskGetShape = { id: entityId };
const seoTaskAcceptanceCheck = z.object({
  url: webUrl,
  containsText: z.string().trim().min(8).max(300),
  internalLinks: z.array(webUrl).max(10).default([])
}).strict();
export const seoTaskCreateShape = {
  id: entityId.optional(),
  siteId: entityId,
  articleIds: z.array(entityId).max(20).default([]),
  targetUrls: z.array(webUrl).max(20).default([]),
  acceptanceChecks: z.array(seoTaskAcceptanceCheck).max(20).default([]),
  repo: repository,
  taskType: seoTaskType,
  priority: seoTaskPriority.default('medium'),
  title: z.string().trim().min(1).max(300),
  rationale: note.refine(value => value.trim().length > 0),
  evidence: z.array(z.string().trim().min(1).max(1200)).min(1).max(30),
  directionId: entityId.nullable().optional(),
  evaluation: seoTaskEvaluationShape.optional(),
  research: z.object({ sessionId: entityId, candidateId: entityId, candidateRevision: z.number().int().positive() }).strict().optional(),
  dedupeKey: z.string().trim().min(1).max(300),
  allocationBucket: z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/).nullable().optional().describe('Explicit ID of an active allocation bucket in the current portfolio policy. Required when estimatedEffortUnits is non-null or the policy disallows unallocated tasks. Never invent a bucket.'),
  estimatedEffortUnits: z.number().int().min(1).max(40).nullable().optional().describe('Optional effort estimate; a non-null value requires an explicit active allocationBucket and must not exceed the current policy per-task effort cap. Omit or use null when not estimating.'),
  createdBy: z.string().trim().min(1).max(120).default('chatgpt_scheduler')
};
const seoTaskCreateSchema = z.object(seoTaskCreateShape).strict();
export const seoTaskListShape = {
  siteId: entityId.optional(),
  articleId: entityId.optional(),
  taskType: seoTaskType.optional(),
  status: seoTaskStatus.optional(),
  deploymentVerificationStatus: seoTaskDeploymentVerificationStatus.optional(),
  limit: z.number().int().min(1).max(100).default(50)
};
export const seoTaskClaimShape = {
  id: entityId,
  expectedRevision: z.number().int().min(1),
  runId: seoTaskRunId.optional(),
  actor: z.string().trim().min(1).max(120).default('seo_worker'),
  leaseMinutes: seoTaskLeaseMinutes
};
const seoTaskClaimSchema = z.object(seoTaskClaimShape).strict();
export const seoTaskHeartbeatShape = {
  id: entityId,
  expectedRevision: z.number().int().min(1),
  runId: seoTaskRunId,
  leaseMinutes: seoTaskLeaseMinutes
};
const seoTaskHeartbeatSchema = z.object(seoTaskHeartbeatShape).strict();
export const seoTaskUpdateShape = {
  id: entityId,
  expectedRevision: z.number().int().min(1),
  status: seoTaskStatus.optional(),
  priority: seoTaskPriority.optional(),
  allocationBucket: z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/).nullable().optional(),
  estimatedEffortUnits: z.number().int().min(1).max(40).nullable().optional(),
  issueNumber: z.number().int().positive().nullable().optional(),
  issueUrl: webUrl.nullable().optional(),
  issueState: issueState.nullable().optional(),
  resultCommitSha: commitSha.nullable().optional(),
  executionSummary: note.optional(),
  deploymentVerification: seoTaskDeploymentVerificationPatch.optional(),
  acceptanceChecks: z.array(seoTaskAcceptanceCheck).max(20).optional(),
  deliveryHandoff: seoTaskDeliveryHandoffShape.optional(),
  claimRunId: seoTaskRunId.optional(),
  gitOperationCheckpoint: seoGitOperationCheckpoint.optional(),
  directDraftRevision: directDraftRevisionEvidenceShape.optional().describe('Exact current same-run witnessed unpublished single-record draft revision proof. Transient only; never stored as Task body. No new release or ownership.'),
  directDraftCompletion: directDraftCompletionEvidenceShape.optional().describe('Exact latest revised direct head native pass and build evidence; transient, required only for revised completion.'),
  directDraftRetirement: directDraftRetirementEvidenceShape.optional().describe('Exact closed-unmerged unpublished revised direct draft and authenticated last native miss; transient terminal supersede only.'),
  appendHistory: historyEntry.optional()
};
const seoTaskUpdateSchema = z.object(seoTaskUpdateShape).strict();

// This is only the existing failed-publication heartbeat introduced by the
// verifier's bounded recheck. It does not link an article, change publication
// state, recover authority, or grant any permission. A genuine later update
// (especially verified publication) still reconciles late registry matches.
function articleLinkNeutralSettledFailureRenewal(raw:SeoTaskRecord,args:z.infer<typeof seoTaskUpdateSchema>,operationAt:string):boolean{
  const p=args.deploymentVerification,v=raw.deploymentVerification;
  if(!p||!v||Object.keys(args).length!==3||!Object.keys(args).every(k=>['id','expectedRevision','deploymentVerification'].includes(k))||
    Object.keys(p).length!==5||!Object.keys(p).every(k=>['status','checkedAt','productionUrl','deployedCommitSha','detail'].includes(k))||
    raw.status!=='completed'||raw.id!==args.id||raw.revision!==args.expectedRevision||
    raw.executionClaim!==null||raw.deliveryHandoff?.state!=='merged'||
    (raw.gitOperationCheckpoint!==null&&raw.gitOperationCheckpoint?.phase!=='handed_off')||
    !Array.isArray(raw.history)||!raw.history.every(h=>h&&typeof h.event==='string')||hasRecordedSeoTaskRefusal(raw)||
    v.status!=='failed'||p.status!=='failed'||p.productionUrl!==v.productionUrl||p.deployedCommitSha!==v.deployedCommitSha||
    p.detail!==v.detail||v.legacyPagesAliasBinding!=null||typeof v.detail!=='string'||
    !/^[a-f0-9]{40}$/.test(v.deployedCommitSha??'')||!(/^[a-f0-9]{40}$/.test(raw.resultCommitSha??''))||
    !Array.isArray(raw.articleIds)||new Set(raw.articleIds).size!==raw.articleIds.length||
    !raw.articleIds.every(id=>typeof id==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(id))||
    !Array.isArray(raw.targetUrls)||raw.targetUrls.length!==1||!Array.isArray(raw.acceptanceChecks)||!raw.acceptanceChecks.length)return false;
  const ms=(x:unknown):number|null=>{
    if(typeof x!=='string')return null;
    const d=new Date(x);
    return Number.isFinite(d.getTime())&&d.toISOString()===x?d.getTime():null;
  };
  const before=ms(v.checkedAt),after=ms(p.checkedAt),nowMs=ms(operationAt),completed=ms(raw.completedAt);
  if(before===null||after===null||nowMs===null||completed===null||completed>before||
    after-before<48*60*60*1000||after>nowMs)return false;
  const match=/^public_acceptance_text_missing; pagesDeployment=[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}; deployedAt=(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{9}Z); scope=([a-f0-9]{64})$/.exec(v.detail);
  if(!match||ms(match[1].slice(0,23)+'Z')===null||
    match[1]>(v.checkedAt!.slice(0,23)+'000000Z'))return false;
  try{
    const url=raw.targetUrls[0],target=new URL(url),origin=new URL(v.productionUrl!);
    if(target.href!==url||target.protocol!=='https:'||target.origin!==origin.origin||target.host!==target.hostname||target.username||target.password||
      target.search||target.hash||/[?#]/.test(url)||target.pathname==='/'||target.pathname.startsWith('//')||/\.xml(?:\.gz)?\/?$/i.test(target.pathname)||
      origin.protocol!=='https:'||origin.host!==origin.hostname||origin.username||origin.password||origin.pathname!=='/'||origin.search||origin.hash||
      !raw.acceptanceChecks.every(c=>c&&c.url===url&&typeof c.containsText==='string'&&c.containsText.trim()&&
        Array.isArray(c.internalLinks)&&c.internalLinks.every(l=>typeof l==='string')))return false;
    return createHash('sha256').update(JSON.stringify([raw.id,raw.siteId,raw.repo,raw.resultCommitSha,raw.completedAt,v.productionUrl,
      url,raw.acceptanceChecks.map(c=>[c.url,c.containsText,c.internalLinks])])).digest('hex')===match[2];
  }catch{return false;}
}


function seoTaskCheckpointClaimRunId(claimRunId: string | undefined, checkpointRunId: string): string {
  if (claimRunId !== undefined && claimRunId !== checkpointRunId) {
    throw new Error('claimRunId must match gitOperationCheckpoint.runId');
  }
  return checkpointRunId;
}

export const optimizationEventCreateShape = {
  id: entityId.optional(), siteId: entityId, articleId: entityId,
  observation: note.refine(value => value.trim().length > 0), diagnosis: note.refine(value => value.trim().length > 0),
  hypothesis: note.refine(value => value.trim().length > 0), actionType,
  beforeCommit: commitSha.nullable().optional(), afterCommit: commitSha.nullable().optional(), baselinePeriod: period,
  changedAt: isoTime.nullable().optional(), evaluateAfter: isoTime.nullable().optional(), phase: optimizationPhase.default('proposed'),
  notes: note.default('')
};
const optimizationCreateSchema = z.object(optimizationEventCreateShape).strict();
export const optimizationEventListShape = {
  siteId: entityId, articleId: entityId.optional(), phase: optimizationPhase.optional(), result: optimizationResult.optional(),
  limit: z.number().int().min(1).max(100).default(50)
};
export const optimizationEventUpdateShape = {
  id: entityId, expectedRevision: z.number().int().min(1), beforeCommit: commitSha.nullable().optional(), afterCommit: commitSha.nullable().optional(),
  changedAt: isoTime.nullable().optional(), evaluateAfter: isoTime.nullable().optional(), phase: optimizationPhase.optional(),
  result: optimizationResult.optional(), evaluationMetrics: metrics.optional(), notes: note.optional()
};
const optimizationUpdateSchema = z.object(optimizationEventUpdateShape).strict();
export const optimizationContextShape = { siteId: entityId, articleId: entityId.optional(), targetUrl: webUrl.optional(), metricLimit: z.number().int().min(1).max(100).default(30), eventLimit: z.number().int().min(1).max(100).default(30) };

const encodeFields = (data: object) => Object.fromEntries(Object.entries(data).map(([key, item]) => [key, field(item)]));
const decoded = (doc: any) => ({ id: doc.name.split('/').pop(), ...Object.fromEntries(Object.entries(doc.fields ?? {}).map(([key, item]) => [key, value(item)])) });
const siteRecord = (doc: any) => ({ localProjectId: null, siteShape: 'other', ...decoded(doc) }) as SiteRecord;
const articleRecord = (doc: any) => ({ localPageId: null, canonicalUrl: null, ...decoded(doc) }) as SiteArticleRecord;
const now = () => new Date().toISOString();
const sha = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

function normalizeWebIdentity(value: string) {
  const url = new URL(value);
  url.hash = '';
  url.search = '';
  if ((url.protocol === 'https:' && url.port === '443') || (url.protocol === 'http:' && url.port === '80')) url.port = '';
  if (url.pathname !== '/') url.pathname = url.pathname.replace(/\/+$/, '') || '/';
  return url.toString();
}

async function readDocument(collection: string, idValue: string) {
  try { return await firestore(`/${collection}/${entityId.parse(idValue)}`); }
  catch (error) { if (error instanceof FirestoreError && error.status === 404) return null; throw error; }
}

async function listDocuments(collection: string, input: { limit: number; pageToken?: string; orderBy?: string }) {
  const params = new URLSearchParams({ pageSize: String(input.limit) });
  if (input.pageToken) params.set('pageToken', input.pageToken);
  if (input.orderBy) params.set('orderBy', input.orderBy);
  return firestore(`/${collection}?${params}`);
}

async function queryByField(collection: string, fieldPath: string, expected: unknown, limit = 500) {
  return queryByEqualities(collection, [[fieldPath, expected]], limit);
}

// REST RunQuery can finish with a control row, optionally carrying readTime.
// This guard requests neither an offset, transaction nor explain metrics.
// Accept only complete, typed document/progress responses for this query.
function strictPendingOptimizationDocuments(result: unknown): any[] {
  const invalid = () => { throw new Error('Invalid pending optimization query response'); };
  if (!Array.isArray(result) || !result.length) return invalid();
  const documents: any[] = [];
  let hasReadTime = false;
  for (let index = 0; index < result.length; index++) {
    const row = result[index];
    if (!row || typeof row !== 'object' || Array.isArray(row) ||
        Object.keys(row).some(key => !['document', 'readTime', 'skippedResults', 'done'].includes(key))) return invalid();
    if ('done' in row && (row.done !== true || index !== result.length - 1)) return invalid();
    if ('skippedResults' in row && row.skippedResults !== 0) return invalid();
    const validTime = 'readTime' in row && isoTime.safeParse(row.readTime).success && Number.isFinite(Date.parse(row.readTime));
    if ('readTime' in row && !validTime) return invalid();
    hasReadTime ||= validTime;
    if ('document' in row) {
      if (!row.document || typeof row.document !== 'object' || Array.isArray(row.document) || !validTime) return invalid();
      documents.push(row.document);
    } else if (!validTime && row.done !== true) return invalid();
  }
  // An empty answer still requires the documented readTime witness.
  if (!hasReadTime) return invalid();
  return documents;
}

async function queryByEqualities(collection: string, matches: Array<[string, unknown]>, limit = 500, strictResult = false) {
  const filters = matches.map(([fieldPath, expected]) => ({
    fieldFilter: { field: { fieldPath }, op: 'EQUAL', value: field(expected) }
  }));
  const result = await firestore(':runQuery', { method: 'POST', body: JSON.stringify({ structuredQuery: {
    from: [{ collectionId: collection }],
    // Equality-only AND uses Firestore index merging without requiring a new
    // composite index. Keep updatedAt sorting local; adding orderBy here would
    // require provisioning compound indexes before this can be deployed.
    where: filters.length === 1 ? filters[0] : { compositeFilter: { op: 'AND', filters } },
    limit: Math.max(1, Math.min(limit, 1000))
  } }) });
  if (strictResult) return strictPendingOptimizationDocuments(result);
  return (Array.isArray(result) ? result : []).flatMap((row: any) => row.document ? [row.document] : []);
}

async function sitesByProductionUrl(productionUrl: string): Promise<SiteRecord[]> {
  const result = await listDocuments('sites', { limit: 500 });
  if (result.nextPageToken) throw new Error('Site registry is too large for a complete productionUrl identity check; resolve by localProjectId or migrate to an indexed identity key');
  return (result.documents ?? []).map(siteRecord).filter((site: SiteRecord) => site.productionUrl && normalizeWebIdentity(site.productionUrl) === productionUrl);
}

async function queryBySite(collection: string, siteId: string, limit = 500) {
  return (await queryByField(collection, 'siteId', siteId, limit)).map(decoded);
}

async function ensureSite(siteId: string) {
  const doc = await readDocument('sites', siteId);
  if (!doc) throw new Error('Site not found: create it with site_registry_save first');
  return siteRecord(doc);
}

async function ensureArticle(articleId: string, siteId?: string) {
  const doc = await readDocument('articles', articleId);
  if (!doc) throw new Error('Article not found: create it with site_article_save first');
  const article = articleRecord(doc);
  if (siteId && article.siteId !== siteId) throw new Error('Article does not belong to the requested site');
  return article;
}

const RECOVERY_PORTFOLIO_ID = 'organic-search';
const RECOVERY_GROWTH_TASK_TYPES = new Set(['new_article', 'site_expansion', 'data_expansion', 'schema_expansion']);
const RECOVERY_REPAIR_TASK_TYPES = ['revise', 'merge', 'delete', 'internal_links', 'technical'] as const;

function defaultRecoveryPortfolio(): SeoRecoveryPortfolioRecord {
  return {
    id: RECOVERY_PORTFOLIO_ID, mode: 'normal', incidentCategory: 'search_visibility', incidentId: null, title: '', reason: '', evidence: [],
    resolutionEvidence: [], startedAt: null, resolvedAt: null, revision: 0, createdAt: '', updatedAt: ''
  };
}

async function readRecoveryPortfolio(): Promise<{ record: SeoRecoveryPortfolioRecord; doc: any | null }> {
  const doc = await readDocument('seoRecoveryControls', RECOVERY_PORTFOLIO_ID);
  return { record: doc ? ({ ...defaultRecoveryPortfolio(), ...decoded(doc) } as SeoRecoveryPortfolioRecord) : defaultRecoveryPortfolio(), doc };
}

async function readSeoPortfolioPolicy(): Promise<{ record: SeoPortfolioPolicyRecord; doc: any | null }> {
  const doc = await readDocument('seoPortfolioPolicies', 'organic-search');
  if (!doc) return { record: defaultSeoPortfolioPolicyRecord(), doc: null };
  const record = decoded(doc) as SeoPortfolioPolicyRecord;
  const { objective, allocation, risk, constraints, evaluation } = record;
  return { record: { ...record, ...seoPortfolioPolicyDefinition.parse({ objective, allocation, risk, constraints, evaluation }) }, doc };
}

export async function seoPortfolioPolicyGet(input: unknown = {}) {
  z.object(seoPortfolioPolicyGetShape).strict().parse(input);
  const { record, doc } = await readSeoPortfolioPolicy();
  return { policy: record, persisted: Boolean(doc), policyVersion: record.revision,
    activeManager: { role: 'seo_manager', runtime: 'scheduled_chatgpt', contractAlias: 'seo_agent_context(role=planner)', legacyMyPortalJob: 'archived' },
    activeWorker: { role: 'seo_executor', runtime: 'separate_execution_agent', macroPolicyNotRequired: true } };
}

export async function seoPortfolioPolicyUpdate(input: unknown) {
  const args = portfolioPolicyUpdateSchema.parse(input);
  const { record: current, doc } = await readSeoPortfolioPolicy();
  if (current.revision !== args.expectedRevision)
    throw new Error('Portfolio policy revision conflict: re-read seo_portfolio_policy_get before updating');
  const time = now();
  const record: SeoPortfolioPolicyRecord = {
    ...args.policy, id: 'organic-search', revision: current.revision + 1,
    decisionReason: args.decisionReason, updatedBy: args.updatedBy,
    createdAt: current.createdAt || time, updatedAt: time
  };
  const runId = await auditWrite('seo_portfolio_policy_update', record.id,
    { __write: { collection: 'seoPortfolioPolicies', id: record.id, fields: record } }, doc);
  return { ...record, runId };
}

export async function seoPortfolioAllocationStatus(input: unknown = {}) {
  z.object(seoPortfolioAllocationStatusShape).strict().parse(input);
  const { record: policy } = await readSeoPortfolioPolicy();
  // Only active/queued tasks enter allocationSnapshot; reading every historical
  // completed/cancelled task on each 2-hour Manager run wastes Firestore reads.
  const statuses = ['ready', 'issued', 'in_progress'];
  const pages = await Promise.all(statuses.map(status => queryByField('seoTasks', 'status', status, 1000)));
  if (pages.some(rows => rows.length >= 1000)) {
    throw new Error('More than 999 tasks share one active status; use a paginated allocation query rather than reporting truncated totals');
  }
  const active = pages.flatMap(rows => rows.map(doc => decoded(doc) as SeoTaskRecord));
  return { policyRevision: policy.revision, objective: policy.objective,
    allocation: allocationSnapshot(policy, active),
    evaluation: policy.evaluation,
    taskCountObserved: active.length,
    taskCountScope: 'active_only' as const };
}

async function readRecoverySite(siteId: string): Promise<{ record: SeoRecoverySiteRecord | null; doc: any | null }> {
  const doc = await readDocument('seoRecoverySites', siteId);
  return { record: doc ? (decoded(doc) as SeoRecoverySiteRecord) : null, doc };
}

async function assertSeoRecoveryTaskAllowed(siteId: string, taskType: string) {
  const { record: portfolio } = await readRecoveryPortfolio();
  if (portfolio.mode !== 'recovery') return;
  const { record: policy } = await readSeoPortfolioPolicy();
  const { record: site } = await readRecoverySite(siteId);
  const clearedForIncident = Boolean(site && site.state === 'cleared' && site.incidentId && site.incidentId === portfolio.incidentId);
  const decision = growthIntakeDecision(policy, portfolio.mode, portfolio.incidentCategory, taskType, clearedForIncident);
  if (!decision.allowed) throw new Error(`SEO recovery mode blocks taskType=${taskType} for site ${siteId} until the site is explicitly cleared for incident ${portfolio.incidentId ?? 'active'} (policyRevision=${policy.revision})`);
}

async function commitAuditWrites(command: string, targetId: string, items: Array<{ data: object; previous?: any | null }>, auditDetail?: object) {
  const runId = randomUUID();
  const createdAt = now();
  const writes: any[] = items.map(item => {
    const update = (item.data as any).__write as { collection: string; id: string; fields: object };
    return { update: { name: firestoreDocumentName(`${update.collection}/${update.id}`), fields: encodeFields(update.fields) }, currentDocument: item.previous ? { updateTime: item.previous.updateTime } : { exists: false } };
  });
  writes.push({ update: { name: firestoreDocumentName(`runs/${runId}`), fields: encodeFields({ id: runId, command, targetId, actor: 'sites_remote_mcp', createdAt, outcome: 'succeeded', ...(auditDetail ?? {}) }) }, currentDocument: { exists: false } });
  try { await firestore(':commit', { method: 'POST', body: JSON.stringify({ writes }) }); }
  catch (error) {
    if (error instanceof FirestoreError && [400, 409, 412].includes(error.status)) throw new Error('Save failed or revision changed: read the current record and retry with its revision');
    throw error;
  }
  return runId;
}

async function auditWrite(command: string, targetId: string, data: object, previous?: any | null) {
  return commitAuditWrites(command, targetId, [{ data, previous }]);
}

const MAX_BATCH_WRITES = 200;

/**
 * Persist several records in one commit to survive tight Firestore quotas
 * during backfills. Records keep their individual documents, revisions, and
 * preconditions; only the transport is shared, with one audit record for the
 * batch. On a batch-level conflict the caller should retry items singly so
 * each record still fails honestly on its own revision.
 */
export async function auditWriteBatch(command: string, targetId: string, items: Array<{ data: object; previous?: any | null }>): Promise<string[]> {
  const runIds: string[] = [];
  for (let offset = 0; offset < items.length; offset += MAX_BATCH_WRITES) {
    const chunk = items.slice(offset, offset + MAX_BATCH_WRITES);
    const runId = await commitAuditWrites(command, `${targetId}+${chunk.length}`, chunk, { batched: chunk.length });
    await paceCloudWrite();
    runIds.push(runId);
  }
  return runIds;
}

function cloudWriteDelayMs() {
  const configured = Number(process.env.KEYWORDS_FIRESTORE_WRITE_DELAY_MS ?? 400);
  return Number.isFinite(configured) ? Math.max(0, Math.min(Math.floor(configured), 10_000)) : 400;
}

/**
 * Space out bulk control-plane writes so article-registry/projection bursts
 * stay under Firestore throttling. Reads are unaffected; throttled responses
 * still surface as errors after the bounded retry in the Firestore client.
 */
export async function paceCloudWrite() {
  const delay = cloudWriteDelayMs();
  if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay));
}

function assertPeriod(start: string, end: string) {
  if (Date.parse(`${start}T00:00:00Z`) > Date.parse(`${end}T00:00:00Z`)) throw new Error('Period start must be on or before period end');
}

function normalizeImplementedEvent<T extends OptimizationEvent>(event: T, forcePending = true): T {
  if (event.phase !== 'implemented') return event;
  const changedAt = event.changedAt ?? now();
  const evaluateAfter = event.evaluateAfter ?? new Date(Date.parse(changedAt) + 14 * 86_400_000).toISOString();
  if (Date.parse(evaluateAfter) <= Date.parse(changedAt)) throw new Error('evaluateAfter must be later than changedAt');
  return { ...event, changedAt, evaluateAfter, result: forcePending ? 'pending' : event.result };
}

function optimizationEventDocumentId(doc: any): string {
  const prefix = firestoreDocumentName('optimizationEvents') + '/';
  if (!doc || typeof doc.name !== 'string' || !doc.name.startsWith(prefix)) throw new Error('Invalid optimization event document identity');
  const id = doc.name.slice(prefix.length);
  if (!entityId.safeParse(id).success || !doc.fields || typeof doc.fields !== 'object' || Array.isArray(doc.fields))
    throw new Error('Invalid optimization event document identity');
  // A legacy missing ID decodes to the physical name. A conflicting payload
  // ID must never exclude another physical document or redirect a mutation.
  const storedId = doc.fields.id;
  if (storedId !== undefined && (!storedId || Object.keys(storedId).length !== 1 || storedId.stringValue !== id))
    throw new Error('Optimization event stored ID does not match its document identity');
  return id;
}

async function assertNoPendingImplementedChange(siteId: string, articleId: string, excludeId?: string) {
  // Read only exact potentially conflicting events; malformed or capped
  // responses must never silently authorize another implemented change.
  const limit = 500;
  const matches: Array<[string, unknown]> = [['siteId', siteId], ['articleId', articleId], ['phase', 'implemented'], ['result', 'pending']];
  const docs = await queryByEqualities('optimizationEvents', matches, limit, true);
  const seen = new Set<string>();
  for (const doc of docs) {
    const id = optimizationEventDocumentId(doc);
    if (seen.has(id)) throw new Error('Duplicate optimization event document identity');
    seen.add(id);
    if (matches.some(([key, expected]) => {
      const v = doc.fields[key as string];
      return !v || Object.keys(v).length !== 1 || v.stringValue !== expected;
    })) throw new Error('Invalid pending optimization query match');
  }
  const pending = [...seen].find(id => id !== excludeId);
  if (pending) throw new Error(`Article has an unevaluated optimization (${pending}); evaluate or cancel it before another implemented change`);
  if (docs.length >= limit) throw new Error('Pending optimization coverage incomplete; review matching events before another implemented change');
}

export function remoteSitesStatus() {
  return {
    // Sites data lives in the Sites Firebase project (docs/firestore-project-split.md).
    firestoreConfigured: firestoreTargetConfiguration('sites').projectConfigured,
    projectConfigured: firestoreTargetConfiguration('sites').credentialsConfigured,
    sourceOfTruth: { articleBody: 'git_repository', operations: 'firestore', localExecution: 'sqlite' },
    firestoreRouting: firestoreRoutingStatus(),
    collections: ['sites', 'articles', 'optimizationEvents', 'seoPlanningDigests', 'siteDirections', 'seoTasks', 'growthInitiatives', 'distributionExperiments', 'seoRecoveryControls', 'seoRecoverySites', 'sites/{siteId}/indexationBundle', 'sites/{siteId}/sitemapSubmission', 'indexationSnapshots', 'indexationQuotaDays'],
    legacyCollections: {
      metricSnapshots: 'read_only_compatibility_for_historical_optimization_evidence',
      siteDigests: 'deprecated_no_new_reads_or_writes',
      indexationUrls: 'migrated_lazily_and_retained_read_only_for_rollback'
    },
    analyticsStoragePolicy: {
      rawMeasurementRows: 'ephemeral_sqlite_only',
      durableAnalytics: 'seoPlanningDigests/{siteId}',
      durableUrlAnalytics: 'none',
      planningDigest: 'one_overwrite_document_per_site',
      legacyMetricSnapshots: 'read_only_compatibility_only',
      legacySiteDigests: 'unused',
      maxPlannerPages: 60,
      maxQueriesPerWindowPerPage: 3,
      maxSerializedBytes: MAX_ENCODED_PLANNING_DIGEST_BYTES,
      durableGrowth: 'SEO implementation uses seoTasks; growthInitiatives record marketing hypotheses and proof; distributionExperiments record independent channel plans and actual publication receipts'
    },
    indexationStoragePolicy: {
      urlCache: 'one_compressed_site_bundle_document_default',
      maxCompressedPayloadBytes: 750000,
      largeSiteFallback: 'deterministic_hash_shards',
      legacyMigration: 'on_first_access_non_destructive',
      inspectionPersistence: 'one_atomic_write_per_site_batch',
      urlCachePurpose: 'current_inventory_and_indexation_state_not_access_analytics_history',
      history: 'weekly_site_and_page_family_snapshot_only',
      inspectionAcquisition: 'search_console_url_inspection_on_due_or_explicit_urls_only',
      defaultDailyInspectionBudgetPerProperty: Math.max(1, Math.min(Number(process.env.SITES_INDEXATION_DAILY_BUDGET ?? 1900) || 1900, 1900)),
      googleOfficialDailyLimitPerProperty: 2000,
      scheduledDailyMaxPerProperty: 1800,
      scheduledRunsPerDay: 4,
      scheduledMaxPerRunPerProperty: 450,
      scheduledMaxAllPropertiesPerRun: 3600,
      stablePassCadenceDays: 60,
      ordinaryPassCadenceDays: 21,
      nonPassCadenceDays: 3,
      repeatedNonPassCadenceDays: [7, 14],
      newUrlDelayDays: 0.25,
      changedUrlDelayDays: 0.25,
      newUrlGraceHours: 6,
      changedUrlGraceHours: 6
    },
    optimizationPolicy: { oneImplementedChangePerArticle: true, defaultEvaluationWaitDays: 14 }
  };
}

export async function siteRegistryList(input: unknown = {}) {
  const args = z.object(siteRegistryListShape).strict().parse(input);
  const result = await listDocuments('sites', { limit: args.limit, pageToken: args.pageToken, orderBy: 'updatedAt desc' });
  const items = (result.documents ?? []).map(siteRecord).filter((item: SiteRecord) => !args.status || item.status === args.status);
  return { items, nextPageToken: result.nextPageToken ?? null };
}

export async function siteRegistryGet(input: unknown) {
  const args = z.object(siteRegistryGetShape).strict().parse(input);
  const doc = await readDocument('sites', args.id); if (!doc) throw new Error('Site not found');
  return siteRecord(doc);
}

export async function siteRegistryResolve(input: unknown) {
  const args = siteResolveSchema.parse(input);
  const matches = args.localProjectId
    ? (await queryByField('sites', 'localProjectId', args.localProjectId, 3)).map(siteRecord)
    : await sitesByProductionUrl(normalizeWebIdentity(args.productionUrl!));
  if (matches.length > 1) throw new Error('Site registry mapping is ambiguous; each local project/production URL must map to one site');
  return { site: matches[0] ?? null };
}

export async function siteRegistrySave(input: unknown) {
  const args = siteSaveSchema.parse(input);
  const previous = await readDocument('sites', args.id); const current = previous ? siteRecord(previous) : null;
  if ((current?.revision ?? 0) !== args.expectedRevision) throw new Error('Revision conflict: call site_registry_get and reapply the edit');
  if (!current && (!args.name || !args.repository || !args.productionUrl)) throw new Error('name, repository and productionUrl are required for a new site');
  if (args.siteConceptId) {
    const concept = await readDocument('siteStructures', args.siteConceptId);
    if (!concept) throw new Error('Unknown siteConceptId: create the Site Concept before registering a real site');
  }
  if (args.localProjectId) {
    const linked = (await queryByField('sites', 'localProjectId', args.localProjectId, 3)).map(siteRecord).find(site => site.id !== args.id);
    if (linked) throw new Error(`localProjectId is already linked to site ${linked.id}`);
  }
  const productionUrl = typeof args.productionUrl === 'string' ? normalizeWebIdentity(args.productionUrl) : args.productionUrl;
  if (productionUrl) {
    const linked = (await sitesByProductionUrl(productionUrl)).find(site => site.id !== args.id);
    if (linked) throw new Error(`productionUrl is already linked to site ${linked.id}`);
  }
  const t = now(); const { expectedRevision, ...rawPatch } = args;
  const patch = args.productionUrl === undefined ? rawPatch : { ...rawPatch, productionUrl };
  const base: SiteRecord = current ?? {
    id: args.id, siteConceptId: null, localProjectId: null, name: '', repository: '', productionUrl: '', deploymentProvider: 'other', siteShape: 'other',
    ga4PropertyId: null, searchConsoleProperty: null, status: 'planned', revision: 0, createdAt: t, updatedAt: t
  };
  const record: SiteRecord = {
    ...base, ...Object.fromEntries(Object.entries(patch).filter(([, item]) => item !== undefined)),
    id: args.id, revision: expectedRevision + 1, createdAt: current?.createdAt ?? t, updatedAt: t
  } as SiteRecord;
  const runId = await auditWrite('site_registry_save', record.id, { __write: { collection: 'sites', id: record.id, fields: record } }, previous);
  return { ...record, runId };
}

export async function siteArticleList(input: unknown) {
  const args = z.object(siteArticleListShape).strict().parse(input); await ensureSite(args.siteId);
  const items = (await queryBySite('articles', args.siteId, 500)).map(item => ({ localPageId: null, canonicalUrl: null, ...item }) as SiteArticleRecord)
    .filter(item => !args.status || item.status === args.status)
    .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))).slice(0, args.limit);
  return { items };
}

export async function siteArticleGet(input: unknown) {
  const args = z.object(siteArticleGetShape).strict().parse(input); return ensureArticle(args.id);
}

export async function siteArticleSave(input: unknown) {
  const args = articleSaveSchema.parse(input); await ensureSite(args.siteId);
  const previous = await readDocument('articles', args.id); const current = previous ? articleRecord(previous) : null;
  if ((current?.revision ?? 0) !== args.expectedRevision) throw new Error('Revision conflict: call site_article_get and reapply the edit');
  if (current && current.siteId !== args.siteId) throw new Error('An existing article cannot be moved to another site');
  if (!current && (!args.repo || !args.repoPath || !args.slug || !args.title)) throw new Error('repo, repoPath, slug and title are required for a new article');
  const canonicalUrl = typeof args.canonicalUrl === 'string' ? normalizeWebIdentity(args.canonicalUrl) : args.canonicalUrl;
  const siblings = (args.localPageId || canonicalUrl) ? (await queryBySite('articles', args.siteId, 500)).map(item => ({ localPageId: null, canonicalUrl: null, ...item }) as SiteArticleRecord) : [];
  if (args.localPageId) {
    const linked = siblings.find(article => article.id !== args.id && article.localPageId === args.localPageId);
    if (linked) throw new Error(`localPageId is already linked to article ${linked.id}`);
  }
  if (canonicalUrl) {
    const linked = siblings.find(article => article.id !== args.id && article.canonicalUrl && normalizeWebIdentity(article.canonicalUrl) === canonicalUrl);
    if (linked) throw new Error(`canonicalUrl is already linked to article ${linked.id}`);
  }
  const t = now(); const { expectedRevision, ...rawPatch } = args;
  const patch = args.canonicalUrl === undefined ? rawPatch : { ...rawPatch, canonicalUrl };
  const base: SiteArticleRecord = current ?? {
    id: args.id, siteId: args.siteId, localPageId: null, canonicalUrl: null, repo: '', repoPath: '', currentCommitSha: null, slug: '', title: '', primaryKeywordId: null,
    secondaryKeywordIds: [], status: 'draft', publishedAt: null, lastUpdatedAt: null, revision: 0, createdAt: t, updatedAt: t
  };
  const record: SiteArticleRecord = {
    ...base, ...Object.fromEntries(Object.entries(patch).filter(([, item]) => item !== undefined)),
    id: args.id, siteId: args.siteId, revision: expectedRevision + 1, createdAt: current?.createdAt ?? t, updatedAt: t
  } as SiteArticleRecord;
  const runId = await auditWrite('site_article_save', record.id, { __write: { collection: 'articles', id: record.id, fields: record } }, previous);
  return { ...record, runId };
}

const articleCreateManyShape = {
  siteId: entityId,
  records: z.array(z.object({
    id: entityId,
    localPageId: entityId.nullable().optional(),
    canonicalUrl: webUrl.nullable().optional(),
    repo: repository,
    repoPath: z.string().trim().min(1).max(1000).refine(path => !path.startsWith('/') && !path.includes('\\') && !path.split('/').includes('..'), 'repoPath must be a safe repository-relative path'),
    slug: z.string().trim().min(1).max(300).regex(/^[^\s?#]+$/),
    title: z.string().trim().min(1).max(300),
    status: articleStatus.optional()
  }).strict()).min(1).max(500)
};

/**
 * Create many new articles in as few commits as possible (backfills).
 * Records keep individual documents and exists-preconditions; only transport
 * is shared. Validation mirrors siteArticleSave for new records, checked
 * against the current registry plus within-batch duplicates. On a batch
 * conflict the caller should retry items singly so each record still fails
 * honestly on its own revision.
 */
export async function siteArticleCreateMany(input: unknown) {
  const args = z.object(articleCreateManyShape).strict().parse(input);
  await ensureSite(args.siteId);
  const t = now();
  const siblings = (await queryBySite('articles', args.siteId, 500)).map(item => ({ localPageId: null, canonicalUrl: null, ...item }) as SiteArticleRecord);
  if (siblings.some(article => args.records.some(record => record.id === article.id))) {
    throw new Error('Article already exists: create it with site_article_save first or retry with its revision');
  }
  const seenPage = new Set<string>();
  const seenUrl = new Set<string>();
  const prepared = args.records.map(record => {
    if (!record.repo || !record.repoPath || !record.slug || !record.title) throw new Error('repo, repoPath, slug and title are required for a new article');
    const canonicalUrl = typeof record.canonicalUrl === 'string' ? normalizeWebIdentity(record.canonicalUrl) : record.canonicalUrl;
    if (record.localPageId) {
      if (siblings.some(article => article.localPageId === record.localPageId) || seenPage.has(record.localPageId)) {
        throw new Error(`localPageId is already linked to article ${record.localPageId}`);
      }
      seenPage.add(record.localPageId);
    }
    if (canonicalUrl) {
      const key = canonicalUrl;
      if (siblings.some(article => article.canonicalUrl && normalizeWebIdentity(article.canonicalUrl) === key) || seenUrl.has(key)) {
        throw new Error(`canonicalUrl is already linked to article ${key}`);
      }
      seenUrl.add(key);
    }
    const entry: SiteArticleRecord = {
      id: record.id, siteId: args.siteId, localPageId: record.localPageId ?? null, canonicalUrl: canonicalUrl ?? null,
      repo: record.repo, repoPath: record.repoPath, currentCommitSha: null, slug: record.slug, title: record.title,
      primaryKeywordId: null, secondaryKeywordIds: [], status: record.status ?? 'draft',
      publishedAt: null, lastUpdatedAt: null, revision: 1, createdAt: t, updatedAt: t
    } as SiteArticleRecord;
    return { entry, previous: null as null };
  });
  const runIds = await auditWriteBatch('site_article_save', args.siteId, prepared.map(item => ({
    data: { __write: { collection: 'articles', id: item.entry.id, fields: item.entry } },
    previous: item.previous
  })));
  return { created: prepared.map(item => item.entry), runIds };
}

export async function metricSnapshotSave(input: unknown) {
  const args = metricSaveSchema.parse(input); assertPeriod(args.periodStart, args.periodEnd); await ensureSite(args.siteId);
  if (args.articleId) await ensureArticle(args.articleId, args.siteId);
  const capturedAt = args.capturedAt ?? now();
  const idValue = args.id ?? sha({ siteId: args.siteId, articleId: args.articleId ?? null, provider: args.provider, periodStart: args.periodStart, periodEnd: args.periodEnd, sourceVersion: args.sourceVersion }).slice(0, 40);
  const existing = await readDocument('metricSnapshots', idValue);
  if (existing) {
    const saved = decoded(existing) as MetricSnapshot;
    if (saved.sourceVersion !== args.sourceVersion) throw new Error('Metric snapshot ID already exists with a different sourceVersion');
    return { ...saved, reused: true };
  }
  const record: MetricSnapshot = { id: idValue, siteId: args.siteId, articleId: args.articleId ?? null, provider: args.provider, periodStart: args.periodStart, periodEnd: args.periodEnd,
    metrics: args.metrics, queries: args.queries, completeness: args.completeness, sourceVersion: args.sourceVersion, capturedAt, createdAt: now() };
  const runId = await auditWrite('site_metric_snapshot_save', record.id, { __write: { collection: 'metricSnapshots', id: record.id, fields: record } }, null);
  return { ...record, reused: false, runId };
}

export async function metricSnapshotList(input: unknown) {
  const args = z.object(metricSnapshotListShape).strict().parse(input); await ensureSite(args.siteId);
  const items = (await queryBySite('metricSnapshots', args.siteId, 1000)).filter((item: any) => (!args.articleId || item.articleId === args.articleId) && (!args.provider || item.provider === args.provider))
    .sort((a: any, b: any) => String(b.capturedAt).localeCompare(String(a.capturedAt))).slice(0, args.limit) as MetricSnapshot[];
  return { items };
}

const normalizeSiteDirection = (direction: SiteDirectionRecord): SiteDirectionRecord => ({
  ...direction,
  status: direction.status ?? 'open',
  uncertainty: direction.uncertainty ?? '',
  proposedOptions: direction.proposedOptions ?? [],
  decision: direction.decision ?? '',
  decisionRationale: direction.decisionRationale ?? '',
  constraints: direction.constraints ?? [],
  history: direction.history ?? [],
  decidedAt: direction.decidedAt ?? null
});

// The scheduled Manager/Worker needs portfolio-level gates at bootstrap, not
// a list of every recovery-site document. Keep the full public recovery tool
// unchanged; the internal bootstrap shares its two point reads without a
// collection scan or a second macro-policy read.
export async function seoRecoveryStatus(input: unknown = {}, options: { agentBootstrap?: boolean } = {}) {
  const args = z.object(seoRecoveryStatusShape).strict().parse(input);
  const [{ record: portfolio }, { record: macroPolicy, doc: policyDoc }] = await Promise.all([
    readRecoveryPortfolio(),
    readSeoPortfolioPolicy()
  ]);
  let sites: SeoRecoverySiteRecord[] = [];
  if (!options.agentBootstrap) {
    if (args.siteId) {
      await ensureSite(args.siteId);
      const { record } = await readRecoverySite(args.siteId);
      if (record) sites = [record];
    } else {
      const listed = await listDocuments('seoRecoverySites', { limit: 100, orderBy: 'updatedAt desc' });
      sites = (listed.documents ?? []).map((doc: any) => decoded(doc) as SeoRecoverySiteRecord);
    }
  }
  const policyPermitsGrowth = portfolio.mode === 'recovery' &&
    macroPolicy.constraints.incidentGrowthIntake[portfolio.incidentCategory] === 'allow';
  return {
    portfolio,
    sites,
    ...(options.agentBootstrap ? {
      sitesOmitted: true,
      policySnapshot: {
        policy: macroPolicy,
        persisted: Boolean(policyDoc),
        policyVersion: macroPolicy.revision,
        activeManager: { role: 'seo_manager', runtime: 'scheduled_chatgpt', contractAlias: 'seo_agent_context(role=planner)', legacyMyPortalJob: 'archived' },
        activeWorker: { role: 'seo_executor', runtime: 'separate_execution_agent', macroPolicyNotRequired: true }
      }
    } : {}),
    macroPolicyRevision: macroPolicy.revision,
    allocation: macroPolicy.allocation,
    risk: macroPolicy.risk,
    evaluation: macroPolicy.evaluation,
    effectivePolicy: policyPermitsGrowth ? {
      growthFrozenByDefault: false,
      blockedTaskTypesUntilSiteClearance: [],
      allowedRecoveryTaskTypes: [...RECOVERY_REPAIR_TASK_TYPES, ...RECOVERY_GROWTH_TASK_TYPES],
      existingBlockedGrowthTasksAreNotClaimable: false,
      inFlightPolicy: 'continue_existing_claims_and_delivery_handoffs',
      scope: 'policy_permitted_recovery_intake',
      incidentCategory: portfolio.incidentCategory,
      investmentAllocation: { buckets: macroPolicy.allocation.buckets, unit: macroPolicy.allocation.unit, mode: macroPolicy.allocation.mode },
      investmentCadence: { portfolioReviewDays: macroPolicy.evaluation.portfolioReviewDays, pilotWindowDays: macroPolicy.evaluation.pilotWindowDays, reallocationWindowDays: macroPolicy.evaluation.reallocationWindowDays, searchResultsNotGuaranteed: true },
      queueRule: 'Use the complete current same-run seo_agent_context.macroPolicy.policy for objective, allocation, risk and evaluation windows, checking the policy revision against recovery and allocation status. Read seo_portfolio_policy_get when required by missing, inconsistent, changed or stale evidence. Allocate capacity by policy buckets. Do not manufacture tasks to fill targets.',
      clearanceRule: 'Current policy permits growth in this incident category without site clearance; incident resolution and major Site Direction decisions still require independent evidence.'
    } : portfolio.mode === 'recovery' ? {
      growthFrozenByDefault: true,
      blockedTaskTypesUntilSiteClearance: [...macroPolicy.constraints.protectedTaskTypes],
      allowedRecoveryTaskTypes: [...RECOVERY_REPAIR_TASK_TYPES],
      existingBlockedGrowthTasksAreNotClaimable: true,
      inFlightPolicy: 'continue_existing_claims_and_delivery_handoffs',
      scope: 'policy_requires_clearance_for_growth_intake',
      incidentCategory: portfolio.incidentCategory,
      queueRule: 'Active policy blocks new growth intake for this incident category; continue permitted repair tasks and in-flight delivery.',
      clearanceRule: 'Site state must be cleared for the current incident before growth task types become creatable or claimable.'
    } : {
      growthFrozenByDefault: false,
      blockedTaskTypesUntilSiteClearance: [],
      allowedRecoveryTaskTypes: [...RECOVERY_REPAIR_TASK_TYPES],
      existingBlockedGrowthTasksAreNotClaimable: false,
      inFlightPolicy: 'continue_existing_claims_and_delivery_handoffs',
      scope: 'normal_task_acquisition',
      incidentCategory: portfolio.incidentCategory,
      queueRule: 'Normal SEO operating policy applies.',
      clearanceRule: 'No recovery clearance is required while portfolio mode is normal.'
    }
  };
}

export async function seoRecoveryPortfolioUpdate(input: unknown) {
  const args = seoRecoveryPortfolioUpdateSchema.parse(input);
  const { record: current, doc: previous } = await readRecoveryPortfolio();
  if (current.revision !== args.expectedRevision) throw new Error('Revision conflict: read seo_recovery_status and retry the portfolio recovery update');
  const t = now();
  if (args.mode === 'recovery' && current.mode !== 'recovery' &&
      (!args.incidentId || args.incidentId === current.incidentId)) {
    throw new Error('A new, distinct incidentId is required when entering recovery mode from normal');
  }
  if (args.mode === 'recovery' && !args.incidentId && !current.incidentId) throw new Error('incidentId is required when entering recovery mode');
  if (current.mode === 'recovery' && args.mode === 'normal' && !args.resolutionEvidence?.length) {
    throw new Error('Returning to normal mode requires fresh resolutionEvidence; existing site clearance is not a prerequisite for a scoped policy decision.');
  }
  if (args.mode === 'recovery' && args.resolutionEvidence) {
    throw new Error('resolutionEvidence may be supplied only when returning to normal mode');
  }
  const incidentId = args.incidentId === undefined ? current.incidentId : args.incidentId;
  const startsNewIncident = args.mode === 'recovery' && (current.mode !== 'recovery' || incidentId !== current.incidentId);
  const record: SeoRecoveryPortfolioRecord = {
    ...current,
    mode: args.mode,
    incidentCategory: args.incidentCategory ?? (startsNewIncident ? 'other' : current.incidentCategory),
    incidentId,
    title: args.title === undefined ? current.title : args.title,
    reason: args.reason === undefined ? current.reason : args.reason,
    evidence: args.evidence === undefined ? current.evidence : args.evidence,
    resolutionEvidence: args.mode === 'normal' && current.mode === 'recovery'
      ? args.resolutionEvidence!
      : startsNewIncident ? [] : current.resolutionEvidence,
    startedAt: args.mode === 'recovery' ? (startsNewIncident ? t : current.startedAt) : current.startedAt,
    resolvedAt: args.mode === 'normal' ? (current.mode === 'recovery' ? t : current.resolvedAt) : null,
    revision: args.expectedRevision + 1,
    createdAt: current.createdAt || t,
    updatedAt: t
  };
  if (record.mode === 'recovery' && (!record.reason.trim() || !record.evidence.length)) throw new Error('Recovery mode requires a concrete reason and evidence');
  const runId = await auditWrite('seo_recovery_portfolio_update', record.id, { __write: { collection: 'seoRecoveryControls', id: record.id, fields: record } }, previous);
  return { ...record, runId };
}

export async function seoRecoverySiteUpdate(input: unknown) {
  const args = seoRecoverySiteUpdateSchema.parse(input);
  await ensureSite(args.siteId);
  const { record: portfolio } = await readRecoveryPortfolio();
  const { record: current, doc: previous } = await readRecoverySite(args.siteId);
  if ((current?.revision ?? 0) !== args.expectedRevision) throw new Error('Revision conflict: read seo_recovery_status for the site and retry');
  if (args.state === 'cleared' && portfolio.mode === 'recovery' && !portfolio.incidentId) throw new Error('Cannot clear a site while the active recovery incident has no incidentId');
  const t = now();
  const record: SeoRecoverySiteRecord = {
    id: args.siteId,
    siteId: args.siteId,
    incidentId: portfolio.mode === 'recovery' ? portfolio.incidentId : (current?.incidentId ?? null),
    state: args.state,
    strategy: args.strategy,
    reason: args.reason,
    evidence: args.evidence,
    releaseCriteria: args.releaseCriteria,
    revision: args.expectedRevision + 1,
    createdAt: current?.createdAt ?? t,
    updatedAt: t
  };
  const runId = await auditWrite('seo_recovery_site_update', record.id, { __write: { collection: 'seoRecoverySites', id: record.id, fields: record } }, previous);
  return { ...record, runId };
}

export async function siteDirectionGet(input: unknown) {
  const args = z.object(siteDirectionGetShape).strict().parse(input);
  const doc = await readDocument('siteDirections', args.id);
  if (!doc) throw new Error('Site direction record not found');
  return normalizeSiteDirection(decoded(doc) as SiteDirectionRecord);
}

export async function siteDirectionCreate(input: unknown) {
  const args = siteDirectionCreateSchema.parse(input);
  await ensureSite(args.siteId);
  const existing = (await queryBySite('siteDirections', args.siteId, 1000)).map(item => normalizeSiteDirection(item as SiteDirectionRecord));
  const duplicate = existing.find(direction =>
    direction.dedupeKey === args.dedupeKey &&
    ['open', 'monitor'].includes(direction.status)
  );
  if (duplicate) throw new Error(`Open site direction already exists for dedupeKey: ${duplicate.id}`);
  const idValue = args.id ?? randomUUID();
  if (await readDocument('siteDirections', idValue)) throw new Error('Site direction record already exists');
  const t = now();
  const record: SiteDirectionRecord = {
    id: idValue,
    siteId: args.siteId,
    status: args.status,
    topic: args.topic,
    title: args.title,
    observation: args.observation,
    evidence: args.evidence,
    uncertainty: args.uncertainty,
    proposedOptions: args.proposedOptions,
    decisionQuestion: args.decisionQuestion,
    decision: '',
    decisionRationale: '',
    constraints: args.constraints,
    dedupeKey: args.dedupeKey,
    history: [{ at: t, actor: args.openedBy, event: args.status === 'monitor' ? 'monitoring_started' : 'discussion_opened', detail: args.decisionQuestion }],
    openedBy: args.openedBy,
    openedAt: t,
    decidedAt: null,
    revision: 1,
    createdAt: t,
    updatedAt: t
  };
  const runId = await auditWrite('site_direction_create', record.id, { __write: { collection: 'siteDirections', id: record.id, fields: record } }, null);
  return { ...record, runId };
}

export async function siteDirectionList(input: unknown = {}) {
  const args = z.object(siteDirectionListShape).strict().parse(input);
  let items: SiteDirectionRecord[];
  if (args.siteId) {
    await ensureSite(args.siteId);
    items = (await queryBySite('siteDirections', args.siteId, 1000)).map(item => normalizeSiteDirection(item as SiteDirectionRecord));
  } else {
    const listed = await listDocuments('siteDirections', { limit: Math.min(args.limit * 5, 500), orderBy: 'updatedAt desc' });
    items = (listed.documents ?? []).map((doc: any) => normalizeSiteDirection(decoded(doc) as SiteDirectionRecord));
  }
  items = items
    .filter(direction => (!args.status || direction.status === args.status) && (!args.topic || direction.topic === args.topic))
    .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
    .slice(0, args.limit);
  return { items };
}

export async function siteDirectionUpdate(input: unknown) {
  const args = siteDirectionUpdateSchema.parse(input);
  const previous = await readDocument('siteDirections', args.id);
  if (!previous) throw new Error('Site direction record not found');
  const current = normalizeSiteDirection(decoded(previous) as SiteDirectionRecord);
  if (current.revision !== args.expectedRevision) throw new Error('Revision conflict: read the current site direction and reapply the edit');
  if (current.status === 'superseded') throw new Error('Superseded site direction records are immutable');
  if (['decided', 'rejected'].includes(current.status) && args.status !== 'superseded') {
    throw new Error('Decided/rejected site direction records are immutable; create a new direction and supersede this record');
  }
  const t = now();
  const { id: _id, expectedRevision, appendHistory, ...patch } = args;
  const nextStatus = patch.status ?? current.status;
  const record: SiteDirectionRecord = {
    ...current,
    ...Object.fromEntries(Object.entries(patch).filter(([, item]) => item !== undefined)),
    status: nextStatus,
    revision: expectedRevision + 1,
    updatedAt: t
  };
  if (nextStatus === 'decided') {
    if (!record.decision.trim()) throw new Error('decided site direction requires decision');
    if (!record.decisionRationale.trim()) throw new Error('decided site direction requires decisionRationale');
    record.decidedAt = current.decidedAt ?? t;
  }
  if (nextStatus === 'rejected' && !record.decisionRationale.trim()) {
    throw new Error('rejected site direction requires decisionRationale');
  }
  const history = [...(current.history ?? [])];
  if (appendHistory) history.push({ ...appendHistory, at: appendHistory.at ?? t });
  if (nextStatus !== current.status) {
    history.push({
      at: t,
      actor: appendHistory?.actor ?? 'site_direction_update',
      event: `status_${nextStatus}`,
      detail: nextStatus === 'decided' ? record.decision : record.decisionRationale || record.decisionQuestion
    });
  }
  record.history = history.slice(-100);
  const runId = await auditWrite('site_direction_update', record.id, { __write: { collection: 'siteDirections', id: record.id, fields: record } }, previous);
  return { ...record, runId };
}

async function ensureDecidedDirection(directionId: string, siteId: string) {
  const direction = await siteDirectionGet({ id: directionId });
  if (direction.siteId !== siteId) throw new Error('Site direction does not belong to the requested site');
  if (direction.status !== 'decided') throw new Error('SEO task directionId must reference a decided site direction');
  return direction;
}

const SEO_TASK_CLAIM_DEFAULT_MINUTES = 75;
const claimIsActive = (claim: SeoTaskRecord['executionClaim'] | null | undefined, at = Date.now()) =>
  Boolean(claim?.expiresAt && Date.parse(claim.expiresAt) > at);
const claimLeaseMs = (claim: SeoTaskRecord['executionClaim'] | null | undefined) => {
  if (!claim) return SEO_TASK_CLAIM_DEFAULT_MINUTES * 60_000;
  const parsed = Date.parse(claim.expiresAt) - Date.parse(claim.heartbeatAt);
  if (!Number.isFinite(parsed)) return SEO_TASK_CLAIM_DEFAULT_MINUTES * 60_000;
  return Math.max(15 * 60_000, Math.min(180 * 60_000, parsed));
};
const executionClaim = (runId: string, actor: string, claimedAt: string, heartbeatAt: string, leaseMinutes: number) => ({
  runId,
  actor,
  claimedAt,
  heartbeatAt,
  expiresAt: new Date(Date.parse(heartbeatAt) + leaseMinutes * 60_000).toISOString()
});

const normalizeSeoTask = (task: SeoTaskRecord): SeoTaskRecord => ({
  ...task,
  directionId: task.directionId ?? null,
  evaluation: task.evaluation ?? null,
  research: task.research ?? null,
  acceptanceChecks: task.acceptanceChecks ?? [],
  deploymentVerification: task.deploymentVerification ?? defaultDeploymentVerification(task),
  executionClaim: task.executionClaim ?? null,
  gitOperationCheckpointRequired: task.gitOperationCheckpointRequired ?? false,
  gitOperationCheckpoint: task.gitOperationCheckpoint ?? null,
  deliveryHandoff: task.deliveryHandoff ?? defaultDeliveryHandoff()
});

export async function seoTaskGet(input: unknown) {
  const args = z.object(seoTaskGetShape).strict().parse(input);
  const doc = await readDocument('seoTasks', args.id);
  if (!doc) throw new Error('SEO task not found');
  return normalizeSeoTask(decoded(doc) as SeoTaskRecord);
}

/** Connect URL-only tasks to verified registry records without inventing article metadata. */
async function taskArticleIds(task: { siteId: string; repo: string; targetUrls: string[]; articleIds: string[] }) {
  if (!task.targetUrls.length) return task.articleIds;
  const urls = new Set(task.targetUrls.map(normalizeWebIdentity));
  const articles = (await queryBySite('articles', task.siteId, 500)) as SiteArticleRecord[];
  const matched = articles.filter(article => article.repo === task.repo && article.canonicalUrl && urls.has(normalizeWebIdentity(article.canonicalUrl))).map(article => article.id);
  return [...new Set([...task.articleIds, ...matched])];
}

export async function seoTaskCreate(input: unknown) {
  const args = seoTaskCreateSchema.parse(input);
  const evaluation = args.evaluation ? assertSeoTaskEvaluation(args.evaluation, args.taskType) : null;
  const { record: macroPolicy } = await readSeoPortfolioPolicy();
  if (args.allocationBucket && !macroPolicy.allocation.buckets.some(b => b.id === args.allocationBucket))
    throw new Error('SEO task allocationBucket is not an active policy bucket');
  if (!args.allocationBucket && args.estimatedEffortUnits)
    throw new Error('Estimated effort requires an explicit allocationBucket');
  if (!args.allocationBucket && !macroPolicy.allocation.unallocatedAllowed)
    throw new Error('Active portfolio policy requires an allocation bucket');
  if (args.estimatedEffortUnits && args.estimatedEffortUnits > macroPolicy.risk.maxEstimatedEffortUnitsPerTask)
    throw new Error('SEO task exceeds active policy per-task effort cap');
  await ensureSite(args.siteId);
  await assertSeoRecoveryTaskAllowed(args.siteId, args.taskType);
  if (args.directionId) await ensureDecidedDirection(args.directionId, args.siteId);
  const research = args.research ? await themeCandidateForTask(args.research.sessionId, args.research.candidateId, args.research.candidateRevision, args.siteId) : null;
  for (const articleId of args.articleIds) await ensureArticle(articleId, args.siteId);
  const siteLevelExpansion = ['data_expansion', 'schema_expansion'].includes(args.taskType);
  if (!siteLevelExpansion && !args.articleIds.length && !args.targetUrls.length) {
    throw new Error('articleIds or targetUrls is required unless taskType is data_expansion or schema_expansion');
  }
  // A dedupe-key equality avoids reading the entire site's Task history for each new candidate.
  const matchingDocs = await queryByField('seoTasks', 'dedupeKey', args.dedupeKey, 30);
  if (matchingDocs.length >= 30) throw new Error('Dedupe-key lookup is incomplete; review historical duplicates before creating a Task');
  const existing = matchingDocs.map((doc: any) => decoded(doc) as SeoTaskRecord)
    .filter(task => task.siteId === args.siteId);
  // A safety-denied implementation is not ordinary cancelled work: changing
  // task ID or allowing a new active record with the same dedupe key would
  // silently route the rejected action back to another scheduled Worker.
  const safetyRefusedDuplicate = existing.find(task =>
    task.dedupeKey === args.dedupeKey &&
    hasRecordedSeoTaskRefusal(task)
  );
  if (safetyRefusedDuplicate) {
    throw new Error(`Safety-rejected SEO task ${safetyRefusedDuplicate.id} cannot be recreated under the same dedupeKey; independent review is required`);
  }
  const duplicate = existing.find(task =>
    task.dedupeKey === args.dedupeKey &&
    !['completed', 'cancelled', 'superseded'].includes(task.status)
  );
  if (duplicate) throw new Error(`Open SEO task already exists for dedupeKey: ${duplicate.id}`);
  const t = now();
  const idValue = args.id ?? randomUUID();
  if (await readDocument('seoTasks', idValue)) throw new Error('SEO task already exists');
  const record: SeoTaskRecord = {
    id: idValue,
    siteId: args.siteId,
    articleIds: await taskArticleIds(args),
    targetUrls: args.targetUrls,
    acceptanceChecks: args.acceptanceChecks,
    repo: args.repo,
    taskType: args.taskType,
    status: 'ready',
    priority: args.priority,
    title: args.title,
    rationale: args.rationale,
    evidence: args.evidence,
    directionId: args.directionId ?? null,
    evaluation,
    research,
    dedupeKey: args.dedupeKey,
    allocationBucket: args.allocationBucket ?? null,
    estimatedEffortUnits: args.estimatedEffortUnits ?? null,
    policyRevisionAtCreation: macroPolicy.revision,
    allocationPolicyRevision: macroPolicy.revision,
    issueNumber: null,
    issueUrl: null,
    issueState: null,
    resultCommitSha: null,
    executionSummary: '',
    deploymentVerification: defaultDeploymentVerification({ targetUrls: args.targetUrls }),
    executionClaim: null,
    deliveryHandoff: defaultDeliveryHandoff(),
    gitOperationCheckpointRequired: true,
    gitOperationCheckpoint: null,
    history: [{ at: t, actor: args.createdBy, event: 'ready', detail: 'Evidence-backed SEO task recorded in Sites Operator for later implementation; no GitHub Issue required.' }],
    createdBy: args.createdBy,
    revision: 1,
    createdAt: t,
    updatedAt: t,
    completedAt: null
  };
  const runId = await auditWrite('seo_task_create', record.id, { __write: { collection: 'seoTasks', id: record.id, fields: record } }, null);
  return { ...record, runId };
}

export async function seoTaskList(input: unknown) {
  const result = await readSeoTaskList(input);
  return { items: result.items.slice(0, result.limit) };
}

/** Existing stash snapshot CLI only: a single bounded, complete all-status
 * site read replaces seven status scans and seven repeated site reads.
 * Keep the old <100 per-status bound in collectSnapshot and fail closed on
 * incomplete/malformed evidence. Not a public MCP query or mutation gate. */
export async function seoTaskStashSnapshotRead(input: unknown) {
  const {siteId,repo}=z.object({siteId:entityId,repo:repository}).strict().parse(input);
  const site=await ensureSite(siteId);
  if(site.id!==siteId||site.repository!==repo)throw Error('Task site/repository identity mismatch');
  // At most 7 × 99 valid rows could pass the previous snapshot contract.
  const limit=seoTaskStatus.options.length*100;
  const docs=await queryByEqualities('seoTasks',[['siteId',siteId]],limit,true);
  if(docs.length>=limit)throw Error('Incomplete task list');
  const parent=firestoreDocumentName('seoTasks')+'/';
  const seen=new Set<string>();
  const items=docs.map(doc=>{
    const id=typeof doc.name==='string'&&doc.name.startsWith(parent)?doc.name.slice(parent.length):'';
    if(!entityId.safeParse(id).success||seen.has(id)||!doc.fields)throw Error('Task identity mismatch');
    seen.add(id);
    const task=decoded(doc) as SeoTaskRecord;
    if(task.id!==id||task.siteId!==siteId||task.repo!==repo||!seoTaskStatus.safeParse(task.status).success)throw Error('Task identity mismatch');
    return normalizeSeoTask(task);
  }).sort((a,b)=>String(b.updatedAt).localeCompare(String(a.updatedAt)));
  return {items};
}

/**
 * Complete bounded feed of verified production releases for editorial freshness.
 * The equality-only query is independent of unrelated tasks in the human feed;
 * hitting the hard cap or encountering an invalid legacy receipt fails closed.
 */
export const seoTaskVerifiedReleaseList = createVerifiedReleaseLookup(async query => {
  // Do not reuse queryByEqualities here: its general-purpose normalization
  // intentionally drops non-document RunQuery rows. Release completeness must
  // fail closed if the response shape is not exactly the expected document feed.
  const result = await firestore(':runQuery', {
    method: 'POST',
    body: JSON.stringify(query),
  });
  const docs = extractVerifiedReleaseDocuments(result);
  return docs.map((doc: any) => normalizeSeoTask(decoded(doc) as SeoTaskRecord));
});

// Internal daily classifier only. The existing status query has already read,
// normalized and validated these rows before applying the public output limit.
// Do not turn this into a public MCP action or add Task reads.
export async function seoTaskEditorialHoldsRead(status:'proposed'|'ready'|'issued'|'in_progress') {
  return (await readSeoTaskList({status,limit:100})).items;
}

// Internal daily-only sidecar of the existing unfiltered human feed. Retain
// original document keys/fields before normalization; no new read or public
// Task-list output. Do not use this as authorization or negative coverage.
export async function seoTaskEditorialMixedRead() {
  const result=await readSeoTaskList({limit:100},true);
  return {items:result.items.slice(0,result.limit),sourceDocuments:result.sourceDocuments,
    expectedParent:firestoreDocumentName('seoTasks')};
}
async function readSeoTaskList(input: unknown,retainSourceDocuments=false) {
  const args = z.object(seoTaskListShape).strict().parse(input);
  let items: SeoTaskRecord[];
  const sourceDocuments=new Map<SeoTaskRecord,unknown>();
  const matches: Array<[string, unknown]> = [];
  if (args.siteId) { await ensureSite(args.siteId); matches.push(['siteId', args.siteId]); }
  if (args.status) matches.push(['status', args.status]);
  if (args.deploymentVerificationStatus) matches.push(['deploymentVerification.status', args.deploymentVerificationStatus]);
  if (args.taskType) matches.push(['taskType', args.taskType]);
  if (matches.length) {
    // Apply ALL equality predicates before billable document reads. In
    // particular, completed+pending must not read ready/cancelled Tasks whose
    // default deployment state is also pending, or the site's entire history.
    const docs = await queryByEqualities('seoTasks', matches, 1000);
    if (docs.length >= 1000) throw new Error('SEO Task filtered query exceeds 999 matches; pagination is required');
    items = docs.map((doc: any) => normalizeSeoTask(decoded(doc) as SeoTaskRecord));
  } else {
    // The unfiltered human feed already has server-side updatedAt ordering.
    // Only article membership still needs the legacy bounded local filtering.
    const limit = args.articleId ? Math.min(args.limit * 5, 500) : args.limit;
    const listed = await listDocuments('seoTasks', { limit, orderBy: 'updatedAt desc' });
    items = (listed.documents ?? []).map((doc: any) => {
      const task=normalizeSeoTask(decoded(doc) as SeoTaskRecord);
      if(retainSourceDocuments)sourceDocuments.set(task,doc);
      return task;
    });
  }
  items = items.filter(task =>
    (!args.articleId || task.articleIds.includes(args.articleId)) &&
    (!args.taskType || task.taskType === args.taskType) &&
    (!args.status || task.status === args.status) &&
    (!args.deploymentVerificationStatus || task.deploymentVerification.status === args.deploymentVerificationStatus)
  ).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  return { items, limit:args.limit, sourceDocuments };
}

export async function seoTaskClaim(input: unknown) {
  return claimSeoTask(input);
}

/** Existing controller's explicit main-branch manual recovery mode only.
 * Reuse its GitHub/Firestore credentials; no additional MCP authorization. */
export async function reclaimVerifiedExpiredDraft(id:string,expectedRevision:number,prNumber:number,runId:string) {
  if(!draftReclaimControllerAllowed(process.env,expectedRevision,prNumber,runId))
    throw Error('Exact expired draft reclaim requires the existing authorized manual controller mode; HOLD');
  const original=await seoTaskGet({id});
  if(original.revision!==expectedRevision||!original.executionClaim)throw Error('Exact expired draft original claim changed; HOLD');
  return claimSeoTask({id,expectedRevision,actor:original.executionClaim.actor,runId},prNumber);
}

async function claimSeoTask(input: unknown,resumeDraftPrNumber?:number) {
  const args = seoTaskClaimSchema.parse(input);
  const previous = await readDocument('seoTasks', args.id);
  if (!previous) throw new Error('SEO task not found');
  const current = normalizeSeoTask(decoded(previous) as SeoTaskRecord);
  if (current.revision !== args.expectedRevision) throw new Error('Revision conflict: read the current SEO task and retry the claim');
  if (hasRecordedSeoTaskRefusal(current)) {
    throw new Error('Safety-rejected SEO task cannot be reclaimed or continued by a scheduled Worker');
  }
  if (!['ready', 'issued', 'in_progress'].includes(current.status)) {
    throw new Error('SEO task is not claimable in its current status');
  }
  // Central delivery owns reconciled branches and open PRs, not Worker leases.
  // A runId/actor is not an authorization to reclaim a pending prepared ref.
  // Preserve the existing legacy push_pending recovery contract.
  if (current.status === 'in_progress' && (
      ['branch_ready', 'pr_open'].includes(current.deliveryHandoff.state)
      || (current.deliveryHandoff.state === 'push_pending'
          && current.deliveryHandoff.validationSummary?.startsWith('Action-Ref-Handoff: v1\n'))
  )) {
    throw new Error('Pending centralized Actions handoff cannot be reclaimed by any Worker lane');
  }

  // Recovery gates new work intake, not a continuation/reclaim of work that
  // was already in_progress before the incident. Normal lease safety follows.
  if (current.status !== 'in_progress') await assertSeoRecoveryTaskAllowed(current.siteId, current.taskType);

  const t = now();
  const requestedRunId = args.runId ?? randomUUID();
  const active = claimIsActive(current.executionClaim);
  if (active && current.executionClaim?.runId !== requestedRunId) {
    throw new Error(`SEO task has an active execution claim until ${current.executionClaim?.expiresAt}`);
  }

  const sameRun = current.executionClaim?.runId === requestedRunId;
  if(sameRun&&current.history?.some(e=>e.event===DIRECT_DRAFT_RECLAIM_EVENT)&&current.executionClaim?.actor!==args.actor)
    throw Error('Resumed direct draft retains its original claim actor; HOLD');
  const reclaimed = current.status === 'in_progress' && !sameRun;
  const checkpoint = current.gitOperationCheckpoint;
  const unresolved = ['started', 'handoff_intent', 'refused', 'review_required'].includes(checkpoint?.phase ?? '');
  // Internal manual controller mode only. The original expired run stays expired. Rebind exactly the
  // already-existing unpublished draft to a fresh ordinary execution lease,
  // after the server (not the caller) proves the current repository state.
  let resumedDraft = false;
  if(resumeDraftPrNumber!==undefined){
    const raw=decoded(previous) as SeoTaskRecord;
    const fields=['id','revision','siteId','repo','taskType','status','targetUrls','articleIds','history','executionClaim','deliveryHandoff','deploymentVerification','gitOperationCheckpointRequired','gitOperationCheckpoint','completedAt','resultCommitSha','updatedAt'];
    if(previous.name!==firestoreDocumentName('seoTasks/'+args.id)||typeof previous.updateTime!=='string'||
      !previous.fields||!fields.every(k=>Object.hasOwn(previous.fields,k)&&validEditorialTaskField(previous.fields[k]))||
      raw.id!==args.id||raw.revision!==args.expectedRevision)
      throw Error('Existing draft claim requires the exact current Task; HOLD');
    if(!canObserveExpiredDirectDraft(current,args.actor,requestedRunId,Date.now()))
      throw Error('Existing draft is not eligible for same-scope reclaim; HOLD');
    const token=process.env.SEO_DELIVERY_GITHUB_TOKEN?.trim();
    if(!token)throw Error('Existing authorized GitHub read credential unavailable; HOLD');
    const site=await siteRegistryGet({id:current.siteId});
    const article=await siteArticleGet({id:current.articleIds[0]});
    const docs=await queryByEqualities('seoTasks',[['repo',current.repo]],100,true);
    const tasks=docs.map(decoded) as SeoTaskRecord[];
    const read=async(suffix:string):Promise<unknown>=>{
      const r=await fetch('https://api.github.com/repos/'+current.repo+suffix,{method:'GET',headers:{
        accept:'application/vnd.github+json',authorization:'Bearer '+token,'x-github-api-version':'2022-11-28'
      },redirect:'error',signal:AbortSignal.timeout(12_000)});
      if(!r.ok||r.headers.get('link')?.includes('rel="next"'))throw Error('Existing draft GitHub read unavailable or incomplete; HOLD');
      return r.json();
    };
    resumedDraft=await observeExpiredDirectDraft(current,site,article,tasks,args.actor,requestedRunId,resumeDraftPrNumber,Date.now(),read);
    if(!resumedDraft)throw Error('Existing draft proof or scope mismatch; HOLD');
    const latestSite=await siteRegistryGet({id:current.siteId});
    const latestArticle=await siteArticleGet({id:current.articleIds[0]});
    if(latestSite.revision!==site.revision||latestArticle.revision!==article.revision)
      throw Error('Existing draft site or article changed during observation; HOLD');
  }
  // Reusing an expired original run ID is not proof that its interrupted
  // operation is safe to replay. Require a distinct read-only recovery run.
  if (unresolved && checkpoint?.runId === requestedRunId && (!sameRun || !active)) {
    throw new Error('Unresolved Git checkpoint: use a fresh read-only recovery run; do not reuse the interrupted run ID');
  }
  // A recovery run stays read-only on a subsequent same-run claim refresh.
  // Never clear the signal just because its diagnostic lease already exists.
  const recoveryRequired = !resumedDraft && unresolved && (reclaimed || checkpoint?.runId !== requestedRunId
    || ['refused', 'review_required'].includes(checkpoint?.phase ?? ''));
  const claimedAt = sameRun ? current.executionClaim!.claimedAt : t;
  const claim = executionClaim(requestedRunId, args.actor, claimedAt, t, args.leaseMinutes);
  const history = [...(current.history ?? []), {
    at: t,
    actor: args.actor,
    event: resumedDraft ? DIRECT_DRAFT_RECLAIM_EVENT : sameRun ? 'worker_claim_refreshed' : recoveryRequired ? 'worker_reclaimed_checkpoint_review_required' : reclaimed ? 'worker_reclaimed' : 'worker_claimed',
    detail: resumedDraft ? `Verified existing unpublished draft PR ${resumeDraftPrNumber}; unchanged head ${checkpoint!.headSha}; expired run ${checkpoint!.runId}; fresh run ${requestedRunId}. No merge or scoring performed.` : reclaimed
      ? `Reclaimed stale/unleased in_progress work with run ${requestedRunId}; previous claim ${current.executionClaim?.runId ?? 'none'}. ${recoveryRequired ? 'Unresolved Git checkpoint; READ-ONLY audit required; no replay.' : ''}`
      : `Claimed execution with ephemeral run ${requestedRunId}; lease expires ${claim.expiresAt}.`
  }];

  const record: SeoTaskRecord = {
    ...current,
    status: 'in_progress',
    executionClaim: claim,
    history: history.slice(-100),
    gitOperationCheckpointRequired: current.gitOperationCheckpointRequired || current.status !== 'in_progress',
    ...(resumedDraft ? {gitOperationCheckpoint:{...checkpoint!,runId:requestedRunId,updatedAt:t}} : {}),
    revision: args.expectedRevision + 1,
    updatedAt: t
  };
  const auditRunId = await auditWrite('seo_task_claim', record.id, { __write: { collection: 'seoTasks', id: record.id, fields: record } }, previous);
  return { ...record, auditRunId, recoveryRequired: Boolean(recoveryRequired) };
}

export async function seoTaskHeartbeat(input: unknown) {
  const args = seoTaskHeartbeatSchema.parse(input);
  const previous = await readDocument('seoTasks', args.id);
  if (!previous) throw new Error('SEO task not found');
  const current = normalizeSeoTask(decoded(previous) as SeoTaskRecord);
  if (current.revision !== args.expectedRevision) throw new Error('Revision conflict: read the current SEO task before heartbeat');
  if (current.status !== 'in_progress' || !current.executionClaim) throw new Error('SEO task has no active execution claim to heartbeat');
  if (current.executionClaim.runId !== args.runId) throw new Error('Execution claim belongs to a different run');
  if (!claimIsActive(current.executionClaim)
      && current.gitOperationCheckpoint?.runId === args.runId
      && ['started', 'handoff_intent', 'refused', 'review_required'].includes(current.gitOperationCheckpoint.phase)) {
    throw new Error('Unresolved Git checkpoint: expired interrupted run cannot be renewed by heartbeat');
  }

  const t = now();
  const claim = executionClaim(args.runId, current.executionClaim.actor, current.executionClaim.claimedAt, t, args.leaseMinutes);
  const record: SeoTaskRecord = {
    ...current,
    executionClaim: claim,
    revision: args.expectedRevision + 1,
    updatedAt: t
  };
  const auditRunId = await auditWrite('seo_task_heartbeat', record.id, { __write: { collection: 'seoTasks', id: record.id, fields: record } }, previous);
  return { ...record, auditRunId };
}

/** Internal-only exact existing merged receipt recovery. Not a MCP command.
 * The proof is derived by the current authorized delivery controller runtime,
 * never accepted from input, never renews an expired lease, and makes no Git
 * writes. The same-document Firestore precondition is the only mutation. */
export async function reconcileExactMiaiMergedRecovery(id:string, expectedRevision:number) {
  if(id!==MIAI_MERGED_RECOVERY_ID)return null;
  return reconcileReviewedMergedRecovery(id,expectedRevision);
}
export async function reconcileExactJobWorldJ82MergedRecovery(id:string, expectedRevision:number) {
  if(id!==JOBWORLD_J82_RECOVERY_ID)return null;
  return reconcileReviewedMergedRecovery(id,expectedRevision);
}
/** Same runtime, credentials and exact same-document CAS for two code-owned
 * reviewed IDs only. No caller may choose a repository or proof. */
async function reconcileReviewedMergedRecovery(id:string, expectedRevision:number) {
  if((id!==MIAI_MERGED_RECOVERY_ID&&id!==JOBWORLD_J82_RECOVERY_ID)||expectedRevision!==4||
    process.env.GITHUB_ACTIONS!=='true'||process.env.GITHUB_REPOSITORY!=='nomuonji/keywords'||
    process.env.GITHUB_WORKFLOW!=='seo-delivery-controller'||process.env.GITHUB_EVENT_NAME!=='push'||
    process.env.GITHUB_REF!=='refs/heads/main'||process.env.SEO_DELIVERY_DRY_RUN==='1')return null;
  const j82=id===JOBWORLD_J82_RECOVERY_ID;
  const exactCandidate=j82?exactJobWorldJ82RecoveryCandidate:exactMiaiRecoveryCandidate;
  const exactSite=j82?exactJobWorldJ82RecoverySite:exactMiaiRecoverySite;
  const witnessed=j82?witnessedJobWorldJ82RecoveredCompletion:witnessedMiaiRecoveredCompletion;
  const label=j82?'Job World J82':'Miai';
  const token=process.env.SEO_DELIVERY_GITHUB_TOKEN?.trim();
  if(!token)return null;
  const previous=await readDocument('seoTasks',id);
  if(!previous||previous.name!==firestoreDocumentName('seoTasks/'+id)||typeof previous.updateTime!=='string')return null;
  const current=decoded(previous) as SeoTaskRecord;
  if(current.revision!==expectedRevision||!exactCandidate(current))return null;
  const site=await siteRegistryGet({id:current.siteId});
  if(!exactSite(site))return null;
  const {productionDeployment,publicEvidence,jobWorldJ82PublicEvidence}=await import('../../../scripts/seo-publication-verifier.js');
  const read=async (suffix:string):Promise<unknown>=>{
    const response=await fetch('https://api.github.com/repos/'+(j82?'nomuonji/job-world':'nomuonji/miai-no-atode')+suffix,{
      method:'GET',headers:{accept:'application/vnd.github+json',authorization:'Bearer '+token,'x-github-api-version':'2022-11-28'},
      redirect:'error',signal:AbortSignal.timeout(12_000)
    });
    if(!response.ok)throw Error(label+' exact recovery GitHub HTTP '+response.status);
    if(response.headers.get('link')?.includes('rel="next"'))throw Error(label+' recovery GitHub evidence incomplete');
    return response.json();
  };
  let record:SeoTaskRecord|null;
  if(j82){
    const proof=await observeJobWorldJ82MergedRecovery(current,site,read,(task,s)=>productionDeployment(task,s,true),jobWorldJ82PublicEvidence,Date.now());
    if(!proof||!exactSite(await siteRegistryGet({id:current.siteId})))return null;
    record=settledJobWorldJ82RecoveryRecord(current,proof,now());
  }else{
    const proof=await observeMiaiMergedRecovery(current,site,read,(task,s)=>productionDeployment(task,s,true),publicEvidence,Date.now());
    if(!proof||!exactSite(await siteRegistryGet({id:current.siteId})))return null;
    record=settledMiaiRecoveryRecord(current,proof,now());
  }
  if(!record||!witnessed(record))return null;
  // No article-link expansion, new claim or score. The original raw Task's
  // entire updateTime is the CAS precondition, including any concurrent hold.
  await auditWrite(j82?'seo_jobworld_j82_merged_recovery':'seo_miai_merged_recovery',record.id,{__write:{collection:'seoTasks',id:record.id,fields:record}},previous);
  const saved=await seoTaskGet({id:record.id});
  if(saved.revision!==record.revision||!witnessed(saved))
    throw Error(label+' exact recovery receipt changed after CAS');
  return saved;
}

export async function seoTaskUpdate(input: unknown, internalAliasBinding?: LegacyPagesAliasBinding, internalDescendantObservation?: DescendantObservation, internalNoEditObservation?: NoEditObservation) {
  const args = seoTaskUpdateSchema.parse(input);
  if(isReservedMergedRecoveryEvent(args.appendHistory?.event))
    throw Error('This historical merged recovery receipt is reserved for the internal verified controller');
  if(args.appendHistory?.event===DIRECT_DRAFT_RECLAIM_EVENT)throw Error('Direct draft reclaim history is reserved for the verified claim transition');
  if(args.appendHistory?.event===DIRECT_DRAFT_REVISION_EVENT||args.appendHistory?.event===DIRECT_DRAFT_RETIREMENT_EVENT)
    throw Error('Direct draft revision history is reserved for the verified transition');
  const previous = await readDocument('seoTasks', args.id);
  if (!previous) throw new Error('SEO task not found');
  const rawCurrent = decoded(previous) as SeoTaskRecord;
  if((internalDescendantObservation!==undefined||internalNoEditObservation!==undefined)&&(previous.name!==firestoreDocumentName('seoTasks/'+args.id)||typeof previous.updateTime!=='string'||rawCurrent.id!==args.id))
    throw Error('descendant publication binding requires exact routed current Task document');
  const current = normalizeSeoTask(rawCurrent);
  if (current.revision !== args.expectedRevision) throw new Error('Revision conflict: read the current SEO task and reapply the edit');
  if(current.history?.some(e=>e.event===DIRECT_DRAFT_RETIREMENT_EVENT))throw Error('Retired direct draft Task is immutable; replan independently');
  // A capability gap in an external runner does not change the Task. Its
  // identical preflight report must not write another document revision every
  // hour (and churn the queue) while the connector is still unavailable.
  // Limit this no-op to pure history-only updates: never swallow real state,
  // claim, handoff, priority or deployment changes.
  if (args.appendHistory?.event === 'preflight_git_objects_unavailable'
      && Object.keys(args).every(key => ['id', 'expectedRevision', 'appendHistory'].includes(key))
      && (current.history ?? []).some(entry =>
        entry.event === 'preflight_git_objects_unavailable' && entry.actor === args.appendHistory?.actor)) {
    return current;
  }
  const t = now();
  const changingAllocation = args.allocationBucket !== undefined || args.estimatedEffortUnits !== undefined;
  let allocationPolicyRevision = current.allocationPolicyRevision ?? current.policyRevisionAtCreation ?? 0;
  if (changingAllocation) {
    if (!['ready', 'issued', 'proposed'].includes(current.status))
      throw new Error('Portfolio allocation can only be revised before Worker execution starts');
    const { record: macroPolicy } = await readSeoPortfolioPolicy();
    const bucket = args.allocationBucket === undefined ? current.allocationBucket : args.allocationBucket;
    const effort = args.estimatedEffortUnits === undefined ? current.estimatedEffortUnits : args.estimatedEffortUnits;
    if (bucket && !macroPolicy.allocation.buckets.some(b => b.id === bucket))
      throw new Error('SEO task allocationBucket is not in active policy');
    if (!bucket && (effort || !macroPolicy.allocation.unallocatedAllowed))
      throw new Error('Active portfolio policy requires a bucket for estimated effort');
    if (effort && effort > macroPolicy.risk.maxEstimatedEffortUnitsPerTask)
      throw new Error('Allocation effort exceeds active policy cap');
    allocationPolicyRevision = macroPolicy.revision;
  }
  const { id: _id, expectedRevision, appendHistory, deploymentVerification: deploymentPatch, deliveryHandoff: deliveryPatch, gitOperationCheckpoint: checkpointInput, claimRunId, directDraftRevision, directDraftCompletion, directDraftRetirement, ...patch } = args;
  // The mode was already chosen and saved before the Git operation. Let an
  // ordinary intent inherit that exact mode instead of asking the Worker to
  // restate it. Never infer a mode at started or after an unclear transition.
  // Explicit input still runs the historical mismatch check below unchanged.
  const checkpointPatch = (() => {
    if (!checkpointInput) return undefined;
    if (checkpointInput.transport !== undefined) return { ...checkpointInput, transport: checkpointInput.transport };
    const cp = current.gitOperationCheckpoint;
    const claim = current.executionClaim;
    if (checkpointInput.phase !== 'handoff_intent' || directDraftRevision !== undefined ||
        current.status !== 'in_progress' || !claim || !claimIsActive(claim) ||
        cp?.phase !== 'started' || cp.runId !== checkpointInput.runId || claim.runId !== checkpointInput.runId ||
        (cp.transport !== 'prepared' && cp.transport !== 'verified_branch') ||
        hasRecordedSeoTaskRefusal(current)) {
      throw new Error('Git checkpoint transport can be omitted only for the active same-run started to handoff_intent transition');
    }
    return { ...checkpointInput, transport: cp.transport };
  })();
  const effectiveClaimRunId = checkpointPatch
    ? seoTaskCheckpointClaimRunId(claimRunId, checkpointPatch.runId)
    : claimRunId;
  if (hasRecordedSeoTaskRefusal(current) &&
      patch.status && !['cancelled', 'superseded'].includes(patch.status)) {
    throw new Error('Safety-rejected SEO task cannot be restarted by changing its status; independent review is required');
  }
  if (args.acceptanceChecks && !['ready', 'proposed', 'issued'].includes(current.status)) {
    throw new Error('Acceptance checks must be fixed before Worker execution');
  }
  if (current.status !== 'in_progress' && patch.status === 'in_progress') {
    throw new Error('Use seo_task_claim to enter in_progress so execution ownership is time-bounded');
  }

  // Intent is saved BEFORE touching Git. A denied metadata update cannot erase
  // that intent, so a later Worker may reclaim only for read-only recovery.
  const previousCheckpoint = current.gitOperationCheckpoint;
  // Ordinary updates renew leases too. An expired interrupted run must not
  // use a metadata-only update (or late handoff) to restore write authority.
  // Independent retirement without rewriting the Git receipt remains valid.
  if (current.status === 'in_progress' && current.executionClaim
      && !claimIsActive(current.executionClaim)
      && effectiveClaimRunId === current.executionClaim.runId
      && previousCheckpoint?.runId === effectiveClaimRunId
      && ['started', 'handoff_intent', 'refused', 'review_required'].includes(previousCheckpoint.phase)
      && !((patch.status === 'cancelled' || patch.status === 'superseded') && !checkpointPatch && !deliveryPatch)) {
    throw new Error('Unresolved Git checkpoint: expired interrupted run cannot be renewed by update');
  }
  const directMarker = 'Direct-Repo-Batch: v1\n';
  const directIntent = previousCheckpoint?.detail.startsWith(directMarker) === true;
  // A fresh authenticated old native miss and exact same draft/ref/record are
  // required before replacing the prior head. The proof itself is not stored.
  let revisionReceipt:ReturnType<typeof validateDirectDraftRevision>=null;
  if(directDraftRevision!==undefined){
    if(!checkpointPatch||appendHistory||deliveryPatch||deploymentPatch||directDraftCompletion!==undefined||directDraftRetirement!==undefined||!claimRunId||claimRunId!==current.executionClaim?.runId||
      Object.values(patch).some(value=>value!==undefined))
      throw Error('Direct draft revision requires an isolated same-claim checkpoint update');
    revisionReceipt=validateDirectDraftRevision(current,{...checkpointPatch,headSha:checkpointPatch.headSha??null},directDraftRevision,Date.parse(t));
    if(!revisionReceipt)throw Error('Direct draft revision evidence incomplete or conflicting; HOLD');
    const site=await siteRegistryGet({id:current.siteId});
    if(site.status!=='active'||site.repository!==current.repo||site.productionUrl!=='https://whisky-en.antonbase.com/'||site.deploymentProvider!=='cloudflare_pages')
      throw Error('Direct draft revision current site registry mismatch; HOLD');
  }
  let retirementReceipt:ReturnType<typeof validateDirectDraftRetirement>=null;
  if(directDraftRetirement!==undefined){
    if(Object.keys(args).some(k=>!['id','expectedRevision','status','directDraftRetirement'].includes(k))||patch.status!=='superseded')
      throw Error('Direct draft retirement requires an isolated terminal superseded transition; HOLD');
    // Legacy normalization is for ordinary reads, never positive retirement
    // evidence. Bind the actual physical Task and require the raw fields.
    const fields=['id','revision','siteId','repo','taskType','status','targetUrls','articleIds','history','executionClaim','deliveryHandoff','deploymentVerification',
      'gitOperationCheckpointRequired','gitOperationCheckpoint','completedAt','resultCommitSha','updatedAt'];
    if(previous.name!==firestoreDocumentName('seoTasks/'+args.id)||typeof previous.updateTime!=='string'||!previous.updateTime.trim()||
      !previous.fields||!fields.every(k=>Object.hasOwn(previous.fields,k)&&validEditorialTaskField(previous.fields[k]))||
      rawCurrent.id!==args.id||rawCurrent.revision!==args.expectedRevision)
      throw Error('Direct draft retirement requires exact routed current Task; HOLD');
    retirementReceipt=validateDirectDraftRetirement(rawCurrent,directDraftRetirement,Date.parse(t));
    if(!retirementReceipt)throw Error('Direct draft retirement evidence incomplete or conflicting; HOLD');
    const site=await siteRegistryGet({id:current.siteId});
    if(site.status!=='active'||site.repository!==current.repo||site.productionUrl!=='https://whisky-en.antonbase.com/'||site.deploymentProvider!=='cloudflare_pages')
      throw Error('Direct draft retirement current site registry mismatch; HOLD');
  }
  const revisedPr=directDraftRevisionPrNumber(current);
  // Direct release is preselected before a Git write. Completion is an
  // observation receipt from the actual runner, not a GitHub attestation.
  const directMerged = directIntent && checkpointPatch?.phase === 'handed_off'
    && checkpointPatch.detail.startsWith(directMarker)
    && previousCheckpoint?.phase === 'handoff_intent'
    && previousCheckpoint.runId === effectiveClaimRunId
    && current.executionClaim?.runId === effectiveClaimRunId
    && !!current.executionClaim && claimIsActive(current.executionClaim)
    && current.status === 'in_progress' && current.deliveryHandoff.state === 'none'
    && patch.status === 'completed' && deliveryPatch?.state === 'merged'
    && !!patch.resultCommitSha && /^[a-f0-9]{40}$/.test(patch.resultCommitSha)
    && !!deliveryPatch.prNumber && deliveryPatch.prUrl === `https://github.com/${current.repo}/pull/${deliveryPatch.prNumber}`
    && (revisedPr===undefined?directDraftCompletion===undefined:revisedPr===deliveryPatch.prNumber&&validateDirectDraftCompletion(current,directDraftCompletion,patch.resultCommitSha,Date.parse(t)))
    && !!deliveryPatch.handedOffAt && !deliveryPatch.lastError
    && deliveryPatch.validationSummary.startsWith(directMarker)
    && appendHistory?.event === 'direct_repository_batch_merged'
    && current.repo !== 'nomuonji/moteru-lab'
    && !hasRecordedSeoTaskRefusal(current)
    && !current.history?.some(event => /refus|denied|safety_write_rejected|authorization_denied/i.test(event.event));
  if(directDraftCompletion!==undefined&&!directMerged)throw Error('Direct repository batch revised completion requires exact latest signed pass and build evidence; HOLD');
  if (directIntent && (patch.status === 'completed' || deliveryPatch) && !directMerged) {
    throw new Error('Direct repository batch requires matching same-run merged receipt; no central dispatch or bare completion');
  }
  if (checkpointPatch?.detail.startsWith(directMarker) && checkpointPatch.phase !== 'started' && !directIntent) {
    throw new Error('Direct repository batch transport must be selected at started checkpoint');
  }
  if (checkpointPatch) {
    if (current.status !== 'in_progress' || !current.executionClaim
        || effectiveClaimRunId !== current.executionClaim.runId || checkpointPatch.runId !== effectiveClaimRunId) {
      throw new Error('Git checkpoint requires the active Worker claim');
    }
    if (checkpointPatch.branch !== `seo/${current.id}`) {
      throw new Error('Git checkpoint requires the exact task-bound branch');
    }
    const admissionError = centralCheckpointAdmissionError(checkpointPatch, current.executionClaim.actor);
    if (admissionError) throw new Error(admissionError);
    const sameIdentity = previousCheckpoint
      && previousCheckpoint.transport === checkpointPatch.transport
      && previousCheckpoint.branch === checkpointPatch.branch
      && previousCheckpoint.baseSha === checkpointPatch.baseSha
      && JSON.stringify(previousCheckpoint.paths) === JSON.stringify(checkpointPatch.paths);
    if (checkpointPatch.phase === 'started') {
      if (checkpointPatch.detail.startsWith(directMarker) &&
          (current.deliveryHandoff.state !== 'none' || previousCheckpoint || current.repo === 'nomuonji/moteru-lab' ||
          hasRecordedSeoTaskRefusal(current) ||
          current.history?.some(event => /refus|denied|safety_write_rejected|authorization_denied/i.test(event.event)))) {
        throw new Error('Direct repository batch requires fresh unrefused unowned scope');
      }
      if (checkpointPatch.headSha !== null || !(
        previousCheckpoint == null
        || (previousCheckpoint.phase === 'handed_off' && current.deliveryHandoff.state === 'ci_failed')
      )) throw new Error('Unresolved Git checkpoint; do not overwrite an uncertain operation');
    } else if (checkpointPatch.phase === 'handoff_intent') {
      if (!revisionReceipt && (!previousCheckpoint || previousCheckpoint.phase !== 'started'
          || previousCheckpoint.runId !== checkpointPatch.runId || !sameIdentity
          || directIntent !== checkpointPatch.detail.startsWith(directMarker)
          || !checkpointPatch.headSha || deliveryPatch)) {
        throw new Error('Git readback intent requires the same-run started checkpoint');
      }
    } else if (checkpointPatch.phase === 'handed_off') {
      if (!previousCheckpoint || previousCheckpoint.phase !== 'handoff_intent'
          || previousCheckpoint.runId !== checkpointPatch.runId || !sameIdentity
          || !checkpointPatch.headSha || checkpointPatch.headSha !== previousCheckpoint.headSha
          || (!directMerged && deliveryPatch?.state !== 'push_pending')
          || deliveryPatch?.headSha !== checkpointPatch.headSha
          || deliveryPatch?.baseSha !== checkpointPatch.baseSha
          || deliveryPatch?.branch !== checkpointPatch.branch) {
        throw new Error('Handoff requires matching saved exact-SHA intent');
      }
    } else if (checkpointPatch.phase === 'refused' || checkpointPatch.phase === 'review_required') {
      if (!previousCheckpoint || !['started', 'handoff_intent', 'review_required'].includes(previousCheckpoint.phase)
          || !sameIdentity || deliveryPatch || checkpointPatch.headSha !== previousCheckpoint.headSha
          || (checkpointPatch.phase === 'refused' && patch.status !== 'cancelled')) {
        throw new Error('Unresolved/refused operation may only be recorded, not delivered');
      }
    }
  }
  const errorAmendment = preparedHandoffErrorAmendment(
    current, deliveryPatch, effectiveClaimRunId, appendHistory,
    checkpointPatch !== undefined || deploymentPatch !== undefined
      || Object.values(patch).some(value => value !== undefined)
  );
  if (deliveryPatch?.state === 'push_pending' && current.gitOperationCheckpointRequired
      && checkpointPatch?.phase !== 'handed_off' && !errorAmendment) {
    throw new Error('New claims require durable started, handoff_intent and handed_off receipts');
  }
  if (deliveryPatch?.state === 'push_pending'
      && (hasRecordedSeoTaskRefusal(current)
          || previousCheckpoint?.phase === 'refused' || previousCheckpoint?.phase === 'review_required')) {
    throw new Error('Unresolved safety or authorization review prohibits handoff');
  }

  // Reject deterministic malformed fallback handoffs before persisting a dispatchable queue record.
  // Historical error amendments preserve immutable receipts; direct merges and old checkpoint-less deliveries retain their existing contract.
  if (deliveryPatch?.state === 'push_pending' && checkpointPatch?.phase === 'handed_off' && !errorAmendment) {
    const admissionError = centralHandoffAdmissionError(checkpointPatch, deliveryPatch, current.executionClaim?.actor, appendHistory);
    if (admissionError) throw new Error(admissionError);
  }

  const terminalTransition = Boolean(patch.status && ['completed', 'cancelled', 'superseded'].includes(patch.status));
  const deliveryLaneUpdate = current.status === 'in_progress' && !current.executionClaim && deliveryPatch !== undefined && current.deliveryHandoff.state !== 'none';
  if (current.status === 'in_progress' && current.executionClaim) {
    const matchesClaim = effectiveClaimRunId === current.executionClaim.runId;
    if (claimIsActive(current.executionClaim) && !matchesClaim) {
      throw new Error(`SEO task has an active execution claim until ${current.executionClaim.expiresAt}; use its claimRunId`);
    }
    if (!claimIsActive(current.executionClaim) && !matchesClaim && !terminalTransition) {
      throw new Error('SEO task execution claim expired; reclaim it with seo_task_claim before continuing');
    }
  } else if (current.status === 'in_progress' && !current.executionClaim && !terminalTransition && !deliveryLaneUpdate) {
    throw new Error('Legacy in_progress task has no execution claim; reclaim it with seo_task_claim before continuing');
  }

  const history = [...(current.history ?? [])];
  if(revisionReceipt)history.push({actor:current.executionClaim!.actor,event:DIRECT_DRAFT_REVISION_EVENT,detail:revisionReceipt.detail,at:t});
  else if(retirementReceipt)history.push({actor:retirementReceipt.actor,event:DIRECT_DRAFT_RETIREMENT_EVENT,detail:retirementReceipt.detail,at:t});
  else if (appendHistory) history.push({ ...appendHistory, at: appendHistory.at ?? t });
  const status = patch.status ?? current.status;
  const deploymentVerification: SeoTaskRecord['deploymentVerification'] = deploymentPatch === undefined
    ? { ...current.deploymentVerification }
    : { ...current.deploymentVerification, ...Object.fromEntries(Object.entries(deploymentPatch).filter(([, value]) => value !== undefined)) };
  // A caller of the public Task tool cannot supply internalAliasBinding: its
  // input schema remains strict and does not declare this field. Invalidate a
  // structured proof when ordinary receipt or release identity changes.
  if(internalAliasBinding!==undefined){
    if(current.status!=='completed'||status!=='completed'||deploymentPatch?.status!=='verified'
      ||current.acceptanceChecks?.length||hasRecordedSeoTaskRefusal(current)||current.gitOperationCheckpoint?.phase==='review_required'
      ||Object.keys(args).some(k=>!['id','expectedRevision','deploymentVerification'].includes(k)))
      throw Error('legacy Pages binding requires internal verified-only update');
    const candidate={...deploymentVerification,legacyPagesAliasBinding:internalAliasBinding};
    verifiedLegacyPagesTargets({...current,deploymentVerification:candidate},
      current.siteId,current.repo,internalAliasBinding.productionUrl,Date.parse(t));
    deploymentVerification.legacyPagesAliasBinding=internalAliasBinding;
  }else if(current.deploymentVerification.legacyPagesAliasBinding
      &&(deploymentPatch!==undefined||status!==current.status
        ||(patch.resultCommitSha!==undefined&&patch.resultCommitSha!==current.resultCommitSha))){
    // Preserve immutable current receipt object until the record copy is made.
    Object.assign(deploymentVerification,{legacyPagesAliasBinding:null});
  }
  // Private existing verifier only. The nested public patch schema remains
  // strict. Any ordinary metadata write invalidates a previous binding.
  const historicalDescendantOnly=internalDescendantObservation?.mode==='historical_ownership_only';
  const historicalNoEditOnly=internalNoEditObservation!==undefined;
  if(historicalNoEditOnly){
    if(internalAliasBinding!==undefined||internalDescendantObservation!==undefined||!exactJobWorldNoEditCandidate(rawCurrent)||!exactJobWorldNoEditCandidate(current)||
      Object.keys(args).length!==3||Object.keys(args).some(k=>!['id','expectedRevision','deploymentVerification'].includes(k))||
      descendantDigest(deploymentPatch)!==descendantDigest(current.deploymentVerification))
      throw Error('reviewed no-edit ownership requires exact unchanged historical verification');
  }else if(current.deploymentVerification.noEditPublicationBinding!=null){
    deploymentVerification.noEditPublicationBinding=null;
  }
  if(internalDescendantObservation!==undefined){
    if(internalAliasBinding!==undefined||current.status!=='completed'||status!=='completed'||deploymentPatch?.status!=='verified'||
      Object.keys(args).length!==3||Object.keys(args).some(k=>!['id','expectedRevision','deploymentVerification'].includes(k))||
      hasRecordedSeoTaskRefusal(current)||current.gitOperationCheckpoint?.phase==='review_required')
      throw Error('descendant publication binding requires an internal verified-only update');
    if(historicalDescendantOnly){
      if(!exactImprovHistoricalCandidate(current)||
        descendantDigest(deploymentPatch)!==descendantDigest(current.deploymentVerification))
        throw Error('historical descendant enrichment must preserve the exact old receipt');
    }else if(current.deploymentVerification.status==='verified')throw Error('existing verified receipt requires exact historical enrichment');
  }else if(current.deploymentVerification.descendantPublicationBinding!=null){
    deploymentVerification.descendantPublicationBinding=null;
  }
  const deliveryHandoff: SeoTaskRecord['deliveryHandoff'] = deliveryPatch === undefined
    ? current.deliveryHandoff
    : { ...defaultDeliveryHandoff(), ...deliveryPatch, updatedAt: t };
  // The controller may reject an invalid handoff after the Worker lease expires.
  // Release on ci_failed as well as branch_ready so corrective work can be
  // claimed promptly instead of holding a renewed stale Worker lease.
  const releasingToDelivery = current.status === 'in_progress'
    && (deliveryPatch?.state === 'branch_ready' || deliveryPatch?.state === 'ci_failed');

  if (deliveryPatch?.state === 'push_pending') {
    if (!deliveryPatch.branch || !deliveryPatch.headSha || !deliveryPatch.baseSha) {
      throw new Error('push_pending delivery handoff requires branch, expected headSha and baseSha before remote push');
    }
    if (!effectiveClaimRunId || effectiveClaimRunId !== current.executionClaim?.runId) {
      throw new Error('push_pending delivery handoff must be written by the active Worker claim');
    }
  }

  if (deliveryPatch?.state === 'branch_ready') {
    if (!deliveryPatch.branch || !deliveryPatch.headSha || !deliveryPatch.baseSha || !deliveryPatch.handedOffAt) {
      throw new Error('branch_ready delivery handoff requires branch, headSha, baseSha and handedOffAt');
    }
    if (!effectiveClaimRunId || effectiveClaimRunId !== current.executionClaim?.runId) {
      throw new Error('branch_ready delivery handoff must be written by the active Worker claim');
    }
  }
  if (deliveryPatch?.state === 'pr_open' && (!deliveryPatch.prNumber || !deliveryPatch.prUrl)) {
    throw new Error('pr_open delivery handoff requires prNumber and prUrl');
  }
  if (deliveryPatch?.state === 'merged' && !patch.resultCommitSha) {
    throw new Error('merged delivery handoff requires resultCommitSha');
  }

  let nextExecutionClaim = current.executionClaim;
  if (status !== 'in_progress' || releasingToDelivery) {
    nextExecutionClaim = null;
  } else if (!errorAmendment && current.executionClaim && effectiveClaimRunId === current.executionClaim.runId) {
    // push_pending is a short write-ahead critical section: the next action should only be the remote push/readback.
    // Keep the lease bounded so a crashed Worker cannot strand the task for the normal full execution lease.
    const leaseMinutes = deliveryPatch?.state === 'push_pending'
      ? 15
      : Math.round(claimLeaseMs(current.executionClaim) / 60_000);
    nextExecutionClaim = executionClaim(
      current.executionClaim.runId,
      current.executionClaim.actor,
      current.executionClaim.claimedAt,
      t,
      leaseMinutes
    );
  }

  // The two write-ahead receipt-only updates do not change article identity or
  // publish/evaluate the Task. Reconcile late registry matches at the subsequent
  // handed_off update (or any normal state/metadata update), not twice before it.
  const checkpointOnly = (checkpointPatch?.phase === 'started' || checkpointPatch?.phase === 'handoff_intent')
    && deliveryPatch === undefined && deploymentPatch === undefined
    && Object.values(patch).every(value => value === undefined);
  const settledRefreshOnly = internalAliasBinding===undefined && articleLinkNeutralSettledFailureRenewal(rawCurrent,args,t);
  const record: SeoTaskRecord = {
    ...current,
    ...Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined)),
    articleIds: errorAmendment || checkpointOnly || settledRefreshOnly || historicalDescendantOnly || historicalNoEditOnly || retirementReceipt ? current.articleIds : await taskArticleIds(current),
    status,
    allocationPolicyRevision,
    deploymentVerification,
    executionClaim: nextExecutionClaim,
    deliveryHandoff,
    gitOperationCheckpoint: checkpointPatch
      ? { ...checkpointPatch, headSha: checkpointPatch.headSha ?? null }
      : current.gitOperationCheckpoint,
    history: history.slice(-100),
    completedAt: status === 'completed' ? (current.completedAt ?? t) : current.completedAt,
    revision: expectedRevision + 1,
    updatedAt: t
  };
  if(internalDescendantObservation!==undefined){
    const binding=bindDescendantObservation(record,internalDescendantObservation,Date.parse(t));
    if(binding)record.deploymentVerification.descendantPublicationBinding=binding;
    else if(historicalDescendantOnly)throw Error('historical descendant proof does not bind the current exact Task');
  }
  if(internalNoEditObservation!==undefined){
    const binding=bindJobWorldNoEditObservation(record,internalNoEditObservation,Date.parse(t));
    if(!binding)throw Error('reviewed no-edit ownership proof does not bind exact current Task');
    record.deploymentVerification.noEditPublicationBinding=binding;
  }
  // Preserve validation for historical issued records; new work uses ready without any Issue.
  if (record.status === 'issued' && (!record.issueNumber || !record.issueUrl)) throw new Error('Legacy issued SEO task requires issueNumber and issueUrl');
  if (record.status === 'completed' && current.status !== 'completed' && !record.resultCommitSha) throw new Error('completed SEO task requires resultCommitSha from main');
  if (record.deploymentVerification.status === 'verified' && !record.deploymentVerification.checkedAt) throw new Error('verified deployment requires checkedAt');
  if (record.deploymentVerification.status === 'failed' && !record.deploymentVerification.detail.trim()) throw new Error('failed deployment verification requires detail');
  const runId = await auditWrite('seo_task_update', record.id, { __write: { collection: 'seoTasks', id: record.id, fields: record } }, previous);
  // Wake central Actions only after the durable write. Delivery remains recoverable by cron.
  if (deliveryPatch?.state === 'push_pending'
      && (current.deliveryHandoff.state !== 'push_pending' || current.deliveryHandoff.headSha !== deliveryPatch.headSha)) {
    await dispatchSeoDelivery(record.id, record.revision);
  }
  return { ...record, runId };
}

export async function optimizationEventCreate(input: unknown) {
  const args = optimizationCreateSchema.parse(input); assertPeriod(args.baselinePeriod.start, args.baselinePeriod.end); await ensureSite(args.siteId); await ensureArticle(args.articleId, args.siteId);
  const idValue = args.id ?? randomUUID();
  if (await readDocument('optimizationEvents', idValue)) throw new Error('Optimization event already exists');
  if (args.phase === 'implemented' || args.changedAt) await assertNoPendingImplementedChange(args.siteId, args.articleId);
  const t = now();
  let event: OptimizationEvent = { id: idValue, siteId: args.siteId, articleId: args.articleId, observation: args.observation, diagnosis: args.diagnosis, hypothesis: args.hypothesis,
    actionType: args.actionType, beforeCommit: args.beforeCommit ?? null, afterCommit: args.afterCommit ?? null, baselinePeriod: args.baselinePeriod,
    changedAt: args.changedAt ?? null, evaluateAfter: args.evaluateAfter ?? null, phase: args.phase, result: 'pending', evaluationMetrics: {}, notes: args.notes, revision: 1, createdAt: t, updatedAt: t };
  if (event.changedAt && event.phase === 'proposed') event.phase = 'implemented';
  event = normalizeImplementedEvent(event, true);
  const runId = await auditWrite('optimization_event_create', event.id, { __write: { collection: 'optimizationEvents', id: event.id, fields: event } }, null);
  return { ...event, runId };
}

export async function optimizationEventList(input: unknown) {
  const args = z.object(optimizationEventListShape).strict().parse(input); await ensureSite(args.siteId);
  const matches: Array<[string, unknown]> = [['siteId', args.siteId]];
  if (args.articleId) matches.push(['articleId', args.articleId]);
  if (args.phase) matches.push(['phase', args.phase]);
  if (args.result) matches.push(['result', args.result]);
  const docs = await queryByEqualities('optimizationEvents', matches, 1000);
  // Keep the unfiltered human feed unchanged. A filtered result at the
  // hard cap is ambiguous; never silently hide a matching event.
  if (matches.length > 1 && docs.length >= 1000) throw new Error('Optimization Event filtered query exceeds 999 matches; pagination is required');
  const items = docs.map(decoded).filter((item: any) => (!args.articleId || item.articleId === args.articleId) && (!args.phase || item.phase === args.phase) && (!args.result || item.result === args.result))
    .sort((a: any, b: any) => String(b.updatedAt).localeCompare(String(a.updatedAt))).slice(0, args.limit) as OptimizationEvent[];
  return { items };
}

export async function optimizationEventUpdate(input: unknown) {
  const args = optimizationUpdateSchema.parse(input); const previous = await readDocument('optimizationEvents', args.id); if (!previous) throw new Error('Optimization event not found');
  if (optimizationEventDocumentId(previous) !== args.id) throw new Error('Optimization event document identity does not match the requested ID');
  const current = decoded(previous) as OptimizationEvent; if (current.revision !== args.expectedRevision) throw new Error('Revision conflict: list optimization events and reapply the edit');
  const t = now(); const { expectedRevision, id: _id, ...patch } = args;
  let event: OptimizationEvent = { ...current, ...Object.fromEntries(Object.entries(patch).filter(([, item]) => item !== undefined)), revision: expectedRevision + 1, updatedAt: t } as OptimizationEvent;
  const becomingImplemented = event.phase === 'implemented' && current.phase !== 'implemented';
  if (becomingImplemented || (event.phase === 'implemented' && current.result !== 'pending')) await assertNoPendingImplementedChange(event.siteId, event.articleId, args.id);
  event = normalizeImplementedEvent(event, becomingImplemented);
  if (event.result !== 'pending') {
    if (!event.changedAt || !event.evaluateAfter) throw new Error('Implemented/evaluation timestamps are required before recording a result');
    if (Date.now() < Date.parse(event.evaluateAfter)) throw new Error('Evaluation window has not matured yet; keep the event pending');
    event.phase = 'evaluated';
  }
  if (event.phase === 'cancelled') event.result = event.result === 'pending' ? 'inconclusive' : event.result;
  const runId = await auditWrite('optimization_event_update', event.id, { __write: { collection: 'optimizationEvents', id: event.id, fields: event } }, previous);
  return { ...event, runId };
}

export async function optimizationContext(input: unknown) {
  const args = z.object(optimizationContextShape).strict().parse(input); const site = await ensureSite(args.siteId);
  if (args.articleId && args.targetUrl) throw new Error('Specify articleId or targetUrl, not both');
  let articleId = args.articleId;
  // A site summary is not a cooldown decision for an unrelated URL. Resolve
  // existing registry identity without creating metadata or inventing events.
  // Bounded lookups fail closed on ambiguity, incomplete coverage or orphaned
  // pending experiments whose target cannot be ruled out.
  if (args.targetUrl) {
    const targetUrl = normalizeWebIdentity(args.targetUrl);
    if (new URL(targetUrl).origin !== new URL(site.productionUrl).origin) throw new Error('Target URL must match the registered site origin');
    const articles = (await queryBySite('articles', args.siteId, 500)) as SiteArticleRecord[];
    if (articles.length >= 500) throw new Error('Article registry coverage incomplete; use exact articleId');
    const matching = articles.filter(a => a.canonicalUrl && normalizeWebIdentity(a.canonicalUrl) === targetUrl);
    if (matching.length > 1 || matching.some(a => a.repo !== site.repository)) throw new Error('Target URL article identity ambiguous or repository mismatch');
    if (matching.length === 1) articleId = matching[0].id;
    else {
      const pending = (await queryByEqualities('optimizationEvents', [['siteId', args.siteId], ['phase', 'implemented'], ['result', 'pending']], 500)).map(decoded) as OptimizationEvent[];
      if (pending.length >= 500) throw new Error('Pending optimization coverage incomplete; resolve article identity');
      const byId = new Map(articles.map(a => [a.id, a]));
      const unresolved = pending.filter(event => {
        const a = byId.get(event.articleId);
        return !a?.canonicalUrl || a.repo !== site.repository || new URL(a.canonicalUrl).origin !== new URL(site.productionUrl).origin;
      });
      const active = unresolved[0];
      return {
        site, articleId: null, scope: 'unregistered_url' as const, targetUrl, articleTrackingAvailable: false,
        changeAllowed: !active, activeOptimization: active ?? null, cooldownUntil: active?.evaluateAfter ?? null,
        latestMetrics: { gsc: null, ga4: null }, metricSnapshots: [], optimizationEvents: unresolved.slice(0, args.eventLimit),
        servedFrom: 'exact_url_registry_check' as const,
        policy: { oneImplementedChangePerArticle: true, defaultEvaluationWaitDays: 14,
          note: SEO_UNREGISTERED_URL_REVISION_POLICY }
      };
    }
  }
  if (articleId) await ensureArticle(articleId, args.siteId);

  // Site-level analytics are served from the canonical overwrite-only planning
  // digest. The old siteDigests cache is intentionally no longer read.
  if (!articleId) {
    try {
      const digest: any = await seoPlanningDigestGet({ siteId: args.siteId });
      if (digest?.generatedAt && digest.siteMetrics?.current7) {
        const eventRows = (await queryBySite('optimizationEvents', args.siteId, 500))
          .sort((a: any, b: any) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
        const active = eventRows.find((event: any) => event.phase === 'implemented' && event.result === 'pending') as OptimizationEvent | undefined;
        const period = digest.periods?.current7;
        const statuses = digest.statuses?.current7 ?? {};
        const snapshotFromDigest = (provider: 'gsc' | 'ga4', metricValue: Record<string, number | null> | null | undefined): MetricSnapshot | null => {
          if (!metricValue || !period) return null;
          const providerStatus = statuses?.[provider] ?? null;
          return {
            id: `seo-planning-digest-${provider}-${args.siteId}`,
            siteId: args.siteId,
            articleId: null,
            provider,
            periodStart: period.start,
            periodEnd: period.end,
            metrics: metricValue,
            queries: provider === 'gsc' ? (digest.siteQueries?.current7 ?? []) : [],
            completeness: providerStatus?.completeness === 'complete' ? 'complete' : providerStatus?.completeness === 'failed' ? 'failed' : 'partial',
            sourceVersion: `seoPlanningDigest:${digest.generatedAt}:current7:${provider}`,
            capturedAt: providerStatus?.capturedAt ?? digest.generatedAt,
            createdAt: digest.generatedAt
          };
        };
        const latestGsc = snapshotFromDigest('gsc', digest.siteMetrics?.current7?.gsc);
        const latestGa4 = snapshotFromDigest('ga4', digest.siteMetrics?.current7?.ga4);
        const snapshots = [latestGsc, latestGa4].filter((item): item is MetricSnapshot => Boolean(item));
        return {
          site, articleId: null, scope: 'site_summary' as const, changeAllowed: !active, activeOptimization: active ?? null,
          cooldownUntil: active?.evaluateAfter ?? null,
          latestMetrics: { gsc: latestGsc, ga4: latestGa4 },
          metricSnapshots: snapshots.slice(0, args.metricLimit),
          optimizationEvents: eventRows.slice(0, args.eventLimit),
          articleCount: digest.inventoryCount ?? null,
          deferredCount: 0,
          servedFrom: 'seo_planning_digest' as const,
          digestGeneratedAt: digest.generatedAt,
          policy: {
            oneImplementedChangePerArticle: true,
            defaultEvaluationWaitDays: 14,
            analyticsStorage: 'seoPlanningDigests_latest_only',
            note: 'Site aggregate changeAllowed is not an individual URL gate; use articleId or targetUrl. URL-level access analytics remain ephemeral SQLite evidence. Historical metricSnapshots are legacy read-only compatibility evidence only.'
          }
        };
      }
    } catch {
      // Fall through to legacy compatibility reads only when the canonical
      // planning digest is unavailable.
    }
  }

  const scopedRows = async (collection: string) => articleId
    ? (await queryByEqualities(collection, [['siteId', args.siteId], ['articleId', articleId]], 1000)).map(decoded)
    : queryBySite(collection, args.siteId, 1000);
  const [metricRows, eventRows] = await Promise.all([scopedRows('metricSnapshots'), scopedRows('optimizationEvents')]);
  const metricsForTarget = metricRows.sort((a: any, b: any) => String(b.capturedAt).localeCompare(String(a.capturedAt))).slice(0, args.metricLimit);
  const eventsForTarget = eventRows.sort((a: any, b: any) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  // A presentation limit must never hide an older active experiment.
  // At the query cap, separately check active state instead of claiming no cooldown.
  let active = eventsForTarget.find((event: any) => event.phase === 'implemented' && event.result === 'pending') as OptimizationEvent | undefined;
  if (!active && eventRows.length >= 1000) {
    const filters: Array<[string, unknown]> = [['siteId', args.siteId], ['phase','implemented'], ['result','pending']];
    if (articleId) filters.push(['articleId', articleId]);
    active = (await queryByEqualities('optimizationEvents', filters, 1)).map(decoded)[0] as OptimizationEvent | undefined;
  }
  return {
    site, articleId: articleId ?? null, scope: articleId ? 'article' as const : 'site_summary' as const,
    ...(args.targetUrl ? { targetUrl: normalizeWebIdentity(args.targetUrl), articleTrackingAvailable: true } : {}),
    changeAllowed: !active, activeOptimization: active ?? null,
    cooldownUntil: active?.evaluateAfter ?? null,
    latestMetrics: {
      gsc: metricsForTarget.find((snapshot: any) => snapshot.provider === 'gsc') ?? null,
      ga4: metricsForTarget.find((snapshot: any) => snapshot.provider === 'ga4') ?? null
    },
    metricSnapshots: metricsForTarget, optimizationEvents: eventsForTarget.slice(0, args.eventLimit),
    servedFrom: 'legacy_metric_snapshot_fallback' as const,
    policy: {
      oneImplementedChangePerArticle: true,
      defaultEvaluationWaitDays: 14,
      analyticsStorage: 'legacy_read_only_fallback',
      note: 'Site aggregate changeAllowed is not an individual URL gate; use articleId or targetUrl. This fallback exists only for historical optimization evidence and is not a current analytics write path.'
    }
  };
}

