import type { ThemeDiscovery } from './remote-keyword-schema.js';
/**
 * Firestore control-plane models for deployed sites.
 *
 * SiteConcepts remain in siteStructures. These records describe real sites and
 * their operating history. Article bodies intentionally do not live here: the
 * Git repository + repoPath/currentCommitSha are the source of truth.
 */
export type SiteStatus = 'planned' | 'building' | 'active' | 'paused' | 'archived';
export type SiteDeploymentProvider = 'vercel' | 'cloudflare_pages' | 'github_pages' | 'other';
export type SiteShape = 'article' | 'database' | 'product' | 'hybrid' | 'other';

export type SiteRecord = {
  id: string;
  siteConceptId: string | null;
  /** Existing SQLite `projects.id`; explicit bridge, never inferred from names. */
  localProjectId: string | null;
  name: string;
  repository: string;
  productionUrl: string;
  deploymentProvider: SiteDeploymentProvider;
  siteShape: SiteShape;
  ga4PropertyId: string | null;
  searchConsoleProperty: string | null;
  status: SiteStatus;
  revision: number;
  createdAt: string;
  updatedAt: string;
};

export type SiteArticleStatus = 'draft' | 'published' | 'paused' | 'archived';
export type SiteArticleRecord = {
  id: string;
  siteId: string;
  /** Existing SQLite `pages.id`; optional explicit identity bridge for local measurement and optimization evidence. */
  localPageId: string | null;
  canonicalUrl: string | null;
  repo: string;
  repoPath: string;
  currentCommitSha: string | null;
  slug: string;
  title: string;
  primaryKeywordId: string | null;
  secondaryKeywordIds: string[];
  status: SiteArticleStatus;
  publishedAt: string | null;
  lastUpdatedAt: string | null;
  revision: number;
  createdAt: string;
  updatedAt: string;
};

export type MetricProvider = 'gsc' | 'ga4';
/** Legacy read-only Firestore compatibility model. Current durable analytics live in one seoPlanningDigests document per site. */
export type MetricSnapshot = {
  id: string;
  siteId: string;
  articleId: string | null;
  provider: MetricProvider;
  periodStart: string;
  periodEnd: string;
  metrics: Record<string, number | null>;
  queries: Array<{
    query: string;
    clicks: number | null;
    impressions: number | null;
    ctr: number | null;
    averagePosition: number | null;
  }>;
  completeness: 'complete' | 'partial' | 'failed';
  sourceVersion: string;
  capturedAt: string;
  createdAt: string;
};

export type OptimizationActionType =
  | 'content_expand'
  | 'title_snippet'
  | 'internal_links'
  | 'cta_ui'
  | 'freshness'
  | 'indexing'
  | 'new_article'
  | 'other';
export type OptimizationPhase = 'proposed' | 'implemented' | 'evaluated' | 'cancelled';
export type OptimizationResult = 'pending' | 'improved' | 'neutral' | 'worsened' | 'inconclusive';

export type OptimizationEvent = {
  id: string;
  siteId: string;
  articleId: string;
  observation: string;
  diagnosis: string;
  hypothesis: string;
  actionType: OptimizationActionType;
  beforeCommit: string | null;
  afterCommit: string | null;
  baselinePeriod: { start: string; end: string };
  changedAt: string | null;
  evaluateAfter: string | null;
  phase: OptimizationPhase;
  result: OptimizationResult;
  evaluationMetrics: Record<string, number | null>;
  notes: string;
  revision: number;
  createdAt: string;
  updatedAt: string;
};


export type SiteDirectionStatus = 'open' | 'monitor' | 'decided' | 'rejected' | 'superseded';
export type SiteDirectionTopic =
  | 'positioning'
  | 'audience'
  | 'consolidation'
  | 'content_scope'
  | 'monetization_model'
  | 'page_family'
  | 'other';

export type SiteDirectionHistoryEntry = {
  at: string;
  actor: string;
  event: string;
  detail: string;
};

export type SiteDirectionRecord = {
  id: string;
  siteId: string;
  status: SiteDirectionStatus;
  topic: SiteDirectionTopic;
  title: string;
  observation: string;
  evidence: string[];
  uncertainty: string;
  proposedOptions: string[];
  decisionQuestion: string;
  decision: string;
  decisionRationale: string;
  constraints: string[];
  dedupeKey: string;
  history: SiteDirectionHistoryEntry[];
  openedBy: string;
  openedAt: string;
  decidedAt: string | null;
  revision: number;
  createdAt: string;
  updatedAt: string;
};


export type SeoRecoveryPortfolioMode = 'normal' | 'recovery';
/** Search-operations incidents can have different causes; the current response is a bounded freeze on new growth only. */
export type SeoIncidentCategory = 'search_visibility' | 'content_quality' | 'technical_integrity' | 'measurement_integrity' | 'other';
export type SeoRecoverySiteState = 'suspected' | 'confirmed' | 'recovering' | 'cleared';
export type SeoRecoveryStrategy = 'unassessed' | 'protect' | 'consolidate' | 'shrink' | 'special_review';

export type SeoRecoveryPortfolioRecord = {
  id: 'organic-search';
  mode: SeoRecoveryPortfolioMode;
  incidentCategory: SeoIncidentCategory;
  incidentId: string | null;
  title: string;
  reason: string;
  evidence: string[];
  /** Evidence for the most recent explicit recovery -> normal transition; never inferred from an automatic watchdog. */
  resolutionEvidence: string[];
  startedAt: string | null;
  resolvedAt: string | null;
  revision: number;
  createdAt: string;
  updatedAt: string;
};

export type SeoRecoverySiteRecord = {
  id: string;
  siteId: string;
  incidentId: string | null;
  state: SeoRecoverySiteState;
  strategy: SeoRecoveryStrategy;
  reason: string;
  evidence: string[];
  releaseCriteria: string[];
  revision: number;
  createdAt: string;
  updatedAt: string;
};

export type SeoTaskType = 'revise' | 'merge' | 'delete' | 'internal_links' | 'technical' | 'new_article' | 'site_expansion' | 'data_expansion' | 'schema_expansion';
/** ready is the record-only planner handoff; proposed/issued are retained for historical records. */
export type SeoTaskStatus = 'proposed' | 'ready' | 'issued' | 'in_progress' | 'completed' | 'cancelled' | 'superseded';
export type SeoTaskPriority = 'high' | 'medium' | 'low';
export type SeoTaskDeploymentVerificationStatus = 'pending' | 'verified' | 'failed' | 'not_required';
/** Internal publication-verifier proof. Not accepted by the public Task update schema. */
export type SeoTaskLegacyPagesAliasBinding = {
  version: 1;
  mode: 'release_verified' | 'identity_only';
  siteId: string;
  repository: string;
  resultCommitSha: string;
  deployedCommitSha: string;
  /** Canonical production SHA actually observed when proving the alias. */
  observedDeploymentSha: string;
  productionUrl: string;
  checkedAt: string;
  /** Actual binding observation; may be later than an unchanged release receipt. */
  observedAt: string;
  aliasOrigin: string;
  targets: { sourceUrl: string; targetUrl: string }[];
};
/** Internal ownership-only proof from the existing authenticated publication verifier. */
export type SeoTaskDescendantPublicationBinding = {
  version:1;
  mode:'release_verified'|'historical_ownership_only';
  observedAt:string;
  observedDeploymentSha:string;
  pagesDeploymentId:string;
  deployedAt:string;
  sourceScope:'unchanged_paths'|'improv_day_row';
  sourceDigest:string;
  scopeDigest:string;
};
/** One exact reviewed historical post-publication audit; not a Clef receipt. */
export type SeoTaskNoEditPublicationBinding={
  version:1;
  mode:'reviewed_no_edit_ownership';
  observedAt:string;
  observedDeploymentSha:string;
  pagesDeploymentId:string;
  deployedAt:string;
  defaultBranch:'main';
  defaultHeadSha:string;
  scopeDigest:string;
};
export type SeoTaskDeploymentVerification = {
  status: SeoTaskDeploymentVerificationStatus;
  checkedAt: string | null;
  productionUrl: string | null;
  deployedCommitSha: string | null;
  detail: string;
  legacyPagesAliasBinding?: SeoTaskLegacyPagesAliasBinding | null;
  descendantPublicationBinding?: SeoTaskDescendantPublicationBinding | null;
  noEditPublicationBinding?: SeoTaskNoEditPublicationBinding | null;
};

export type SeoTaskExecutionClaim = {
  /** Ephemeral execution-run identifier. A new ChatGPT/session run may reclaim after expiry. */
  runId: string;
  actor: string;
  claimedAt: string;
  heartbeatAt: string;
  expiresAt: string;
};

/** Persisted write-ahead checkpoint; a recovered lease is for readback, not blind replay. */
export type SeoTaskGitOperationCheckpoint = {
  phase: 'started' | 'handoff_intent' | 'handed_off' | 'refused' | 'review_required';
  runId: string;
  transport: 'prepared' | 'verified_branch';
  branch: string;
  baseSha: string;
  headSha: string | null;
  paths: string[];
  detail: string;
  updatedAt: string;
};

export type SeoTaskDeliveryState = 'none' | 'push_pending' | 'branch_ready' | 'pr_open' | 'ci_failed' | 'merged';
export type SeoTaskDeliveryHandoff = {
  state: SeoTaskDeliveryState;
  branch: string | null;
  headSha: string | null;
  baseSha: string | null;
  validationSummary: string;
  handedOffAt: string | null;
  prNumber: number | null;
  prUrl: string | null;
  lastError: string;
  updatedAt: string | null;
};

export type SeoTaskHistoryEntry = {
  at: string;
  actor: string;
  event: string;
  detail: string;
};

export type SeoTaskEvaluationConfidence = 'low' | 'low_to_medium' | 'medium' | 'medium_to_high' | 'high';
export type SeoTaskEvaluationReference = {
  evaluatorId: string;
  evaluatorVersion: string;
  decision: 'proceed' | 'proceed_with_caveat';
  confidence: SeoTaskEvaluationConfidence;
  evidenceSourceIds: string[];
  /** Case-specific inference. Evaluator definitions and generic source caveats remain in the Git registry. */
  inference: string;
};

export type SeoTaskAcceptanceCheck = {
  url: string;
  /** Optional exact phrase assertion for a meaningful targeted regression. */
  containsText: string;
  internalLinks: string[];
};

export type SeoTaskRecord = {
  id: string;
  siteId: string;
  articleIds: string[];
  targetUrls: string[];
  acceptanceChecks?: SeoTaskAcceptanceCheck[];
  repo: string;
  taskType: SeoTaskType;
  status: SeoTaskStatus;
  priority: SeoTaskPriority;
  title: string;
  rationale: string;
  evidence: string[];
  /** Optional strategy decision that authorizes/materially constrains this implementation. */
  directionId: string | null;
  /** Optional provenance for the versioned Sites Operator evaluator used to justify this task. */
  evaluation: SeoTaskEvaluationReference | null;
  /** Exact research revision and evidence snapshot; later candidate edits cannot rewrite the task basis. */
  research?: { sessionId: string; candidateId: string; candidateRevision: number; discovery: ThemeDiscovery } | null;
  dedupeKey: string;
  /** Policy identity at task creation. Historical task policy is not silently rewritten. */
  policyRevisionAtCreation?: number;
  /** The revision that last assigned this task's investment bucket (creation revision remains immutable). */
  allocationPolicyRevision?: number;
  /** Manager's policy bucket and estimated capacity, not Worker instructions. */
  allocationBucket?: string | null;
  estimatedEffortUnits?: number | null;
  /** Optional historical GitHub Issue reference; no longer required for newly planned tasks. */
  issueNumber: number | null;
  issueUrl: string | null;
  issueState: 'open' | 'closed' | null;
  resultCommitSha: string | null;
  executionSummary: string;
  /** Separate from implementation status: completed means merged to main; this records optional production verification. */
  deploymentVerification: SeoTaskDeploymentVerification;
  /** Temporary run lease. It is not a persistent worker identity and may be reclaimed after expiry. */
  executionClaim: SeoTaskExecutionClaim | null;
  /** Required on new claims; existing in-flight Tasks retain legacy compatibility. */
  gitOperationCheckpointRequired?: boolean;
  gitOperationCheckpoint?: SeoTaskGitOperationCheckpoint | null;
  /** Structured handoff from unattended Worker branch delivery to the centralized GitHub delivery controller. */
  deliveryHandoff: SeoTaskDeliveryHandoff;
  history: SeoTaskHistoryEntry[];
  createdBy: string;
  revision: number;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
};
