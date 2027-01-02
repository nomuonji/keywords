import { publicClefKeys, signedOverlayState, signedOverlayMatchesScope, observationToNativeRows, currentSignedObservation } from './editorial-signed-public-observation.js';
import type { EditorialTriage, ReviewCandidate } from './editorial-public-triage.js';
import {type LegacyOwnerObservation,legacyOwnerObservations,currentLegacyOwnerObservation} from './editorial-legacy-public-observation.js';
import { CLEF_SAMPLE_POLICY_V1, CLEF_SAMPLE_POLICY_V2, CLEF_SAMPLE_POLICY_V3, knownSamplePolicy, type ClefSamplePolicy } from './editorial-sample-policy.js';
import { validNativeSampleReceipt } from './editorial-staged-prefix.js';

export const CLEF_REPAIR_POLICY = 'clef-repair-v2';
// v1/v2 share the same native observation and hold schema; only the decision threshold changed.
// Never apply this compatibility check to aggregate counts, which lack the per-row evidence.
export const hasCompatibleRepairEvidence = (version: unknown): boolean => version === 'clef-repair-v1' || version === CLEF_REPAIR_POLICY;
export const CLEF_REPAIR_RUBRIC = 'reader-value-v3';
export const CLEF_REPAIR_MAX_VALUE_RISK = 0.15;
// The hostname/path is only a candidate for a live collection proof; never a
// static non-article exclusion. The canonical parser must inspect the actual body.
export function annotatedCollectionRoute(raw:unknown):'people'|'concepts'|null {
  if(typeof raw!=='string'||!/^https:\/\/the-annotated-world\.pages\.dev\/(?:people|concepts)\//.test(raw))return null;
  try{const u=new URL(raw),m=/^\/(people|concepts)\/[a-z0-9]+(?:-[a-z0-9]+)*\/$/.exec(u.pathname);
    return raw===u.href&&u.origin==='https://the-annotated-world.pages.dev'&&!u.username&&!u.password&&!u.port&&!u.search&&!u.hash&&m?m[1] as 'people'|'concepts':null;
  }catch{return null;}
}
type CollectionObservation={url:string;observedAt:string};
const validCollectionObservation=(v:any,keyForUrl:KeyForUrl,at?:string):v is {annotatedCollection:CollectionObservation}=>{
  const c=v?.annotatedCollection;
  return !!c&&Object.keys(c).length===2&&annotatedCollectionRoute(c.url)!==null&&keyForUrl(c.url)===v.key&&
    canonicalNativeDate(c.observedAt)&&(at===undefined||c.observedAt===at);
};

// The old Whisky EN detail extractor could select a related card instead of
// the requested record. Historic receipts on these routes cannot prove the
// current body until the corrected extractor actually observes and scores it.
// Exact canonical old failing job profiles from the bounded verified scope.
// Guides, old passes, held/unknown and new routes keep the existing extractor.
const jobWorldProfileSlugs=new Set([
  'actuary',
  'ai-annotator',
  'air-traffic-controller',
  'airline-pilot',
  'airport-ramp-agent',
  'ama-diver',
  'antique-dealer',
  'archaeological-excavator',
  'archivist',
  'astronomer',
  'bamboo-artisan',
  'bankruptcy-trustee',
  'barrel-maker',
  'beekeeper',
  'book-editor',
  'braille-transcriber',
  'bread-baker',
  'brush-maker',
  'buddhist-monk',
  'career-counselor',
  'cargo-handler',
  'ceramicist',
  'cheese-maker',
  'chick-sexer',
  'circus-performer',
  'clinical-engineer',
  'clockmaker',
  'coffee-roaster',
  'crane-operator',
  'cultural-property-restorer',
  'customs-inspector',
  'data-center-technician',
  'department-store-buyer',
  'detective',
  'digital-archivist',
  'document-conservator',
  'electrician',
  'elevator-inspector',
  'embalmer',
  'estate-cleaner',
  'financial-advisor',
  'fire-investigator',
  'fisherman',
  'fishmonger',
  'flower-artist',
  'foley-artist',
  'forensic-scientist',
  'forester',
  'fossil-preparator',
  'funeral-director',
  'game-programmer',
  'glassblower',
  'golf-greenkeeper',
  'hair-stylist',
  'harbor-pilot',
  'jockey',
  'judge',
  'katsuobushi-maker',
  'kimono-dresser',
  'koji-maker',
  'literary-translator',
  'long-haul-truck-driver',
  'make-up-artist',
  'manga-assistant',
  'memorial-portrait-painter',
  'midwife',
  'mountain-rescue',
  'museum-curator',
  'mushroom-forager',
  'nail-artist',
  'noh-mask-carver',
  'oceanographer',
  'paleontologist',
  'pearl-culturist',
  'penetration-tester',
  'perfumer',
  'physiotherapist',
  'plumber',
  'power-line-worker',
  'power-plant-operator',
  'proofreader',
  'prosthetist',
  'puppeteer',
  'railway-signal-maintainer',
  'rice-farmer',
  'rocket-launch-technician',
  'roof-tile-maker',
  'rope-access-technician',
  'saddler',
  'sake-brewmaster',
  'salt-maker',
  'satellite-controller',
  'scroll-mounter',
  'sericulturist',
  'service-dog-trainer',
  'sewer-pipe-inspector',
  'shoemaker',
  'silversmith',
  'sommelier',
  'speech-therapist',
  'stage-lighting-designer',
  'stagehand',
  'stunt-person',
  'substation-engineer',
  'sumo-referee',
  'sushi-chef',
  'sword-polisher',
  'swordsmith',
  'tatami-maker',
  'tattoo-artist',
  'taxonomist',
  'tea-master',
  'train-driver',
  'tree-doctor',
  'tugboat-captain',
  'urushi-lacquerer',
  'veterinarian',
  'voice-actor',
  'washi-papermaker',
  'weather-forecaster',
  'wig-maker',
  'wildlife-rehabilitator',
  'winemaker',
]);
// QualificationWiki's actual qualification-index generator uses a non-index
// Markdown relative path as docId and /docs/<path>/ as its default route;
// QuickFacts resolves exactly by metadata.permalink and emits noindex when
// the catalogue entry is not indexReady. These are the *directory families*
// witnessed in its public sitemap, with the generator's category constants.
// A family match requests the strict DOM extractor; it is not a sitemap,
// publication, owner, or scoring admission. Unknown leaves still must prove
// the exact canonical, matching docId/edit link and complete visible article.
const qualificationDocFamilies:Readonly<Record<string,{label:string;code:string;english:string;dirs:readonly string[]}>>={
  'business':{label:'ビジネス',code:'BIZ',english:'Business',dirs:["Finance","Finance/bunseki","Finance/fudousan","Finance/yoshin","General","HR/jitsumu","Health/anzen-eisei","Health/kenkou","Legal/houritsu","Management/keiei","Marketing","Marketing/koukoku"]},
  'creative':{label:'クリエイティブ',code:'CREATE',english:'Creative',dirs:["","Design","Design/dtp","Design/shikisai","Media/gijutsu","Media/kousei"]},
  'etc':{label:'その他',code:'OTHER',english:'Other',dirs:["General","General/anzen","General/butsuryuu","General/shidou"]},
  'industry':{label:'業界別',code:'FIELD',english:'Industry',dirs:["Construction","Construction/sekkei","Construction/shiage","Construction/shikou","Construction/sokuryou","General","General/setsubi","Manufacturing/seibi","Safety/kanri"]},
  'legal-accounting':{label:'法律・会計',code:'LAW',english:'Legal & Accounting',dirs:["Accounting","Accounting/kaikei","General","General/kensetsu","Legal/chizai","Legal/shigyou"]},
  'lifestyle':{label:'ライフスタイル',code:'LIFE',english:'Lifestyle',dirs:["Culture","Food","Food/chouri","General","Health/kenkou","Language","Language/eigo"]},
  'medical-welfare':{label:'医療・福祉',code:'MED',english:'Medical & Welfare',dirs:["","Medical","Welfare","Welfare/kaigo"]},
  'safety-environment':{label:'安全・環境',code:'SAFE',english:'Safety & Environment',dirs:["Environment","Environment/kagaku","General","General/gogaku","General/shisetsu","Safety/bousai"]},
  'technology':{label:'IT・技術',code:'TECH',english:'Technology',dirs:["Construction","Construction/denki","Data/toukei","Development","Development/ajairu","Development/kaihatsu","General","General/bi","General/crm","General/crowd","General/crowd-neitibu","General/digital","General/gyoumu-kaizen","General/netsugen","Infrastructure/network","Infrastructure/tsuushin","Management/pm"]},
};
// Preserve the existing explicit noindex/unsupported exclusions.
const qualificationDocExcluded=new Set(['technology/General/jouhou-security-management-sg','technology/General/kihon-jouhou-gijutsusha-fe']);
function qualificationDocParts(url:string){
  try{
    const u=new URL(url);
    if(u.origin!=='https://shikaku.antonbase.com'||u.href!==url||u.search||u.hash||u.username||u.password||!u.pathname.startsWith('/docs/')||
      !/^\/docs\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)+\/?$/.test(u.pathname))return null;
    const parts=u.pathname.slice('/docs/'.length).replace(/\/$/,'').split('/');
    return {category:parts[0],dir:parts.slice(1,-1).join('/'),leaf:parts.at(-1)!,docId:parts.join('/')};
  }catch{return null;}
}
export function qualificationDocIdentity(url:string){
  const p=qualificationDocParts(url);
  if(!p||!Object.hasOwn(qualificationDocFamilies,p.category)||
    !/^[a-z0-9][a-z0-9_-]*$/.test(p.leaf)||/^(?:index|intro|404|500)$/.test(p.leaf)||qualificationDocExcluded.has(p.docId))return null;
  const {label,code,english,dirs}=qualificationDocFamilies[p.category]!;
  if(!dirs.includes(p.dir))return null;
  return {category:p.category,label,code,english,docId:p.docId};
}
// Do not let a case-swapped alias escape the required strict extractor.
export function qualificationDocCaseAlias(url:string):boolean{
  const p=qualificationDocParts(url);
  if(!p||qualificationDocIdentity(url))return false;
  const category=p.category.toLowerCase();
  return Object.hasOwn(qualificationDocFamilies,category)&&/^[a-z0-9][a-z0-9_-]*$/i.test(p.leaf)&&
    qualificationDocFamilies[category]!.dirs.some(dir=>dir.toLowerCase()===p.dir.toLowerCase());
}
export function requiredPublicExtractorVersion(url:string):string|undefined {
  try{
    const u=new URL(url);
    if(u.origin==='https://job.antonbase.com'&&u.href===url&&!u.search&&!u.hash&&!u.username&&!u.password&&/^\/jobs\/[a-z0-9-]+$/.test(u.pathname)&&jobWorldProfileSlugs.has(u.pathname.slice('/jobs/'.length)))return 'job-world-profile-v1';
    // #421 and #422 repaired the known blog-body selectors. Their old
    // card-including receipts have no extraction identity; keep these routes
    // in the ordinary version-refresh rotation until a real native score.
    // No inference from dates or retrospective marker backfill.
    if(!u.search&&!u.hash&&!u.username&&!u.password&&/^\/blog\/[a-z0-9-]+\/?$/.test(u.pathname)){
      // v2 interprets semicolon-terminated numeric ampersands in the same
      // visible reading body. V1 observations cannot attest a V2 render.
      if(u.origin==='https://otonano.antonbase.com')return 'otona-blog-body-v2';
      if(u.origin==='https://miai.antonbase.com')return 'miai-blog-body-v1';
    }
    // One witnessed raw Astro numeric ampersand spelling; no alias or prior receipt transfer.
    if(url==='https://neet.antonbase.com/articles/jobless-today/')return 'neet-article-hex-amp-v1';
    // The explicitly witnessed Kampo pages have historic scores from the old
    // all-header extractor. Today the generic selector retains their article
    // H1. Treat only exact canonical URLs with confirmed layout and historic
    // full/excerpt evidence as a new extraction identity.
    if([
      'https://kampo.antonbase.com/herbs/chinpi/',
      'https://kampo.antonbase.com/herbs/sojutsu/',
      'https://kampo.antonbase.com/prescriptions/choreito/',
      'https://kampo.antonbase.com/herbs/saishin/',
      'https://kampo.antonbase.com/herbs/ougon/',
      'https://kampo.antonbase.com/herbs/keihi/',
      'https://kampo.antonbase.com/herbs/botanpi/',
      'https://kampo.antonbase.com/prescriptions/kakkontokasenkyushini/',
      'https://kampo.antonbase.com/prescriptions/keishikaryukotsuboreito/',
      'https://kampo.antonbase.com/prescriptions/kamikihito/',
      'https://kampo.antonbase.com/prescriptions/juzentaihoto/',
      'https://kampo.antonbase.com/herbs/bushi/',
      'https://kampo.antonbase.com/prescriptions/goshajinkigan/',
      'https://kampo.antonbase.com/prescriptions/jumihaidokuto/',
      'https://kampo.antonbase.com/prescriptions/hochuekkito/',
      'https://kampo.antonbase.com/symptoms/lower-back-pain/',
      'https://kampo.antonbase.com/prescriptions/bofutsushosan/',
      'https://kampo.antonbase.com/prescriptions/keishikajutsubuto/',
      'https://kampo.antonbase.com/prescriptions/jijinmeimokuto/',
      'https://kampo.antonbase.com/prescriptions/makyoyokukanto/',
      'https://kampo.antonbase.com/prescriptions/makyokansekitou/',
      'https://kampo.antonbase.com/prescriptions/boibukuryoto/',
      'https://kampo.antonbase.com/prescriptions/orengedokuto/',
      'https://kampo.antonbase.com/prescriptions/saikokaryukotsuboreito/',
      'https://kampo.antonbase.com/symptoms/snoring-throat-discomfort/',
      'https://kampo.antonbase.com/symptoms/numbness-from-cold/',
      'https://kampo.antonbase.com/prescriptions/keigairengyoto/',
      'https://kampo.antonbase.com/prescriptions/jidabokuippo/',
      'https://kampo.antonbase.com/prescriptions/nyoshinsan/',
      'https://kampo.antonbase.com/prescriptions/tokakujokito/',
      'https://kampo.antonbase.com/prescriptions/hainosankyuto/',
      'https://kampo.antonbase.com/symptoms/autonomic-imbalance/',
      'https://kampo.antonbase.com/prescriptions/keishikashakuyakudaioto/',
      'https://kampo.antonbase.com/prescriptions/mashiningan/',
    ].includes(url))return 'kampo-doc-header-body-v1';
    // Two actual Whisky EN article pages prove the historic all-header
    // extractor omitted the visible Journal/H1/date. Refresh via the existing
    // ordinary rotation; no retrospective score/marker backfill.
    if(u.origin==='https://whisky-en.antonbase.com'&&u.href===url&&!u.search&&!u.hash&&!u.username&&!u.password&&[
      '/article/japanese-whisky-bottle-sizes/',
      '/article/japanese-whisky-markup-abroad/',
      '/article/japanese-whisky-vs-scotch/',
    ].includes(u.pathname))return 'whisky-en-article-header-v1';
    // The Dec 19–20 Omiyage observations used the old all-header removal;
    // current actual article-hero text is part of the same complete article.
    // Require a fresh witnessed extraction, never infer a marker from dates.
    if(u.origin==='https://omiyage.antonbase.com'&&!u.search&&!u.hash&&!u.username&&!u.password&&/^\/blog\/\d{4}-\d{2}-\d{2}-[a-z0-9-]+\/?$/.test(u.pathname))return 'omiyage-blog-body-v1';
    // The existing public fixtures and exactly witnessed legal-document layout prove this renderer.
    // Other docs may emit a legitimate empty or no-related branch; keep their
    // existing scores/extraction untouched until their own layout is verified.
    if(qualificationDocIdentity(url))return 'qualification-doc-body-v1';
    if(u.origin==='https://books.antonbase.com'&&!u.search&&!u.hash&&!u.username&&!u.password&&/^\/library\/[a-z0-9-]+\/?$/.test(u.pathname))return 'library-editorial-v1';
    if(u.origin==='https://whisky-jp.antonbase.com'&&!u.search&&!u.hash&&!u.username&&!u.password&&/^\/whisky\/[a-z0-9-]+\/?$/.test(u.pathname))return 'whisky-jp-detail-v1';
    if(u.origin==='https://whisky-en.antonbase.com'&&!u.search&&!u.hash&&!u.username&&!u.password&&/^\/(?:distillery|whisky)\/[a-z0-9-]+\/?$/.test(u.pathname))return 'whisky-en-detail-v1';
  }catch{}
  return undefined;
}
const DAY = 86_400_000;
const deferrals = new Set(['render_unavailable','content_changed','rubric_unconfirmed']);
const hash = /^[0-9a-f]{64}$/;
const keyShape = /^[0-9a-f]{32}$/;
type KeyForUrl = (url: string) => string;
export type QueueRoutingInputs = { heldLookupComplete: boolean; releaseLookupComplete: boolean; manuallyHeldKeys?: ReadonlySet<string> };
// Only observation and hold facts are stored. Candidate lists and their totals
// are derived from the same historic rows and receipt ledger at read time.
export type QueueRoutingEvidence = {
  policyVersion: 'clef-repair-v1' | typeof CLEF_REPAIR_POLICY;
  rubricVersion: typeof CLEF_REPAIR_RUBRIC;
  capturedAt: string;
  inventoryComplete: boolean;
  heldLookupComplete: boolean;
  releaseLookupComplete: boolean;
  unscoredInInventory: number;
  heldInScope: number;
  heldScoreKeys: string[];
  manualHoldKeys: string[];
};
type Reason = 'not_in_observed_inventory' | 'hold_lookup_incomplete' | 'rubric_unconfirmed' | 'public_text_unverified' | 'render_unavailable' | 'content_changed' | 'release_after_observation' | 'release_lookup_incomplete' | 'sample_policy_unverified';
export type QueueCounts = { actionable: number; recheck: number; clefPassCurrent: number; held: number };
// Partition the already-classified actionable/pass rows only. V1 is a valid
// historical policy, not a V2 pass; migrationPending overlaps these V1 rows
// and is neither a new queue member nor a reason to request a new observation.
export type SamplePolicyBreakdown = { v1Actionable:number; v1Pass:number; v2Actionable:number; v2Pass:number; v3Actionable?:number; v3Pass?:number; migrationPending:number };
export type RecheckEvidence = { unscoredInObservedInventory: number; historicalNativeAboveThreshold: number; historicalNativeAtOrBelowThreshold: number; unknownOrIncompatible: number };
export type RoutingEvidenceCoverage = { inventoryComplete: boolean; heldLookupComplete: boolean; releaseLookupComplete: boolean };
type Routing = {
  policyVersion: typeof CLEF_REPAIR_POLICY; rubricVersion: typeof CLEF_REPAIR_RUBRIC; valueRiskMax: number;
  coverage: 'sampled' | 'partial' | 'unavailable';
  capturedAt: string | null; counts: QueueCounts | null; activeReviewQueue: ReviewCandidate[];
  recheckSample: {url:string; reason:Reason}[];
  // Informational only, never a current pass/fail or an editorial authorization.
  recheckEvidence: RecheckEvidence | null;
  evidenceCoverage: RoutingEvidenceCoverage | null;
  samplePolicyBreakdown: SamplePolicyBreakdown | null;
  signedPublicCurrent?: {observed:number;latestAt:string|null;newInventory:number;newInventoryFail:number;heldNewInventoryEvidence:number};
  // held overlaps quality pass/fail when edit scope is held or incomplete.
  legacyOwnerCurrent?:{status:'observed'|'unavailable';legacy_owner_pass_current:number;legacy_owner_fail_current:number;held:number;other:number;passUrls:string[];readingProfilePassCurrent?:number;readingProfileFailCurrent?:number};
};

export function isNativeRepairRubric(json: any): boolean {
  return json?.mode === 'advisory' && json.advisoryOnly === true &&
    json.model === '@cf/cloudflare/clef-flash' && json.check === 'editorial_quality_check' &&
    json.primaryRisk === 'valueRisk' && json.rubricVersion === CLEF_REPAIR_RUBRIC;
}

export function prepareEditorialQueueEvidence(
  raw: EditorialTriage, visibleKeys: ReadonlySet<string>, blockedKeys: ReadonlySet<string>,
  recentVerifiedAt: ReadonlyMap<string, number> | undefined, flags: QueueRoutingInputs,
  inventoryComplete: boolean, keyForUrl: KeyForUrl, previous?: EditorialTriage,
): EditorialTriage {
  const at = Date.parse(raw.capturedAt);
  const scoredKeys = new Set(raw.queue.map(q => keyForUrl(q.url)));
  const knownKeys = new Set([...visibleKeys, ...scoredKeys]);
  // A missing entry in a bounded recent feed cannot clear a prior manual hold.
  // Only the site's observed score/eligible set influences its current held count.
  const evidence = hasCompatibleRepairEvidence(previous?.queueRouting?.policyVersion) ? previous?.queueRouting : undefined;
  const rememberedHolds = Array.isArray(evidence?.manualHoldKeys) ? evidence.manualHoldKeys : [];
  const manualHolds = new Set([...rememberedHolds,...(flags.manuallyHeldKeys??[])].filter(k=>keyShape.test(k)));
  const held = new Set([...knownKeys].filter(k => blockedKeys.has(k) || manualHolds.has(k)));
  const priorObservations = new Map((evidence ? previous?.visits ?? [] : []).map(v=>[v.key,v.routingObservation]));
  const visits = raw.visits?.map(v => {
    const { routingObservation: priorDuringWrite, ...receipt } = v;
    if (v.scoreRubricVersion !== CLEF_REPAIR_RUBRIC) return receipt;
    const prior = priorObservations.get(v.key);
    // A bounded or later complete feed omitting a prior deployment cannot unpublish it.
    const lastKnownReleaseAt = [prior?.lastKnownReleaseAt,priorDuringWrite?.lastKnownReleaseAt,recentVerifiedAt?.get(v.key)]
      .reduce<number|undefined>((max,t)=>typeof t==='number'&&Number.isFinite(t)&&t>0&&t<=at?Math.max(max??0,t):max,undefined);
    const inventorySeenAt = visibleKeys.has(v.key) ? raw.capturedAt : priorDuringWrite?.inventorySeenAt ?? prior?.inventorySeenAt;
    if(!inventorySeenAt)return receipt;
    return {...receipt,routingObservation:{inventorySeenAt,...(lastKnownReleaseAt!==undefined?{lastKnownReleaseAt}:{})}};
  });
  // A fresh local collection observation is not a Clef result. Keep every
  // old queue/receipt row; only the current classification changes.
  const currentCollectionKeys=new Set<string>();
  if(inventoryComplete&&flags.heldLookupComplete&&flags.releaseLookupComplete&&visits?.some(v=>v.annotatedCollection)){
    const collectionVisitCounts=new Map<string,number>();
    for(const v of visits)collectionVisitCounts.set(v.key,(collectionVisitCounts.get(v.key)??0)+1);
    for(const v of visits)if(collectionVisitCounts.get(v.key)===1&&validCollectionObservation(v,keyForUrl,raw.capturedAt))currentCollectionKeys.add(v.key);
  }
  return {
    ...raw, ...(visits ? {visits} : {}),
    queueRouting: {
      policyVersion: CLEF_REPAIR_POLICY, rubricVersion: CLEF_REPAIR_RUBRIC, capturedAt: raw.capturedAt,
      inventoryComplete: inventoryComplete && visibleKeys.size > 0,
      heldLookupComplete: flags.heldLookupComplete,
      releaseLookupComplete: flags.releaseLookupComplete,
      unscoredInInventory: [...visibleKeys].filter(k => !scoredKeys.has(k) && !held.has(k) && !currentCollectionKeys.has(k)).length,
      heldInScope: held.size, heldScoreKeys: [...held].filter(k => scoredKeys.has(k)).sort(), manualHoldKeys:[...manualHolds].sort(),
    },
  };
}

const unitRisk = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1;
const nonnegativeInt = (n: unknown) => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
type ReceiptVisit = NonNullable<EditorialTriage['visits']>[number];
// A missing marker is legacy V1, never a new sample. Explicit V2 must be
// independently present in both the queue and native visit. Invalid or mixed
// markers cannot be repaired by a body extractor, a legacyV1 snapshot, or a
// prospective policy setting.
export function matchedEditorialSamplePolicy(q:Pick<ReviewCandidate,'samplePolicyVersion'>, v:Pick<ReceiptVisit,'samplePolicyVersion'>|undefined):ClefSamplePolicy|null {
  if(!q||!v)return null;
  const qp=knownSamplePolicy(q.samplePolicyVersion),vp=knownSamplePolicy(v.samplePolicyVersion);
  return qp!==null&&qp===vp?qp:null;
}
const canonicalNativeDate=(value:unknown):value is string=>typeof value==='string'&&
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)&&
  Number.isFinite(Date.parse(value))&&new Date(Date.parse(value)).toISOString()===value;
// Identity only (not inventory/hold/release/currentness proof). The caller
// must also establish one unique queue/visit pair in the original snapshot.
export function verifiedNativeReceiptPolicy(q:ReviewCandidate,v:ReceiptVisit|undefined,captured:number):ClefSamplePolicy|null {
  if(!v||!Number.isFinite(captured)||(v.unavailable!==undefined&&v.unavailable!==false)||v.scoreRubricVersion!==CLEF_REPAIR_RUBRIC||
    typeof v.at!=='string'||typeof v.scoredAt!=='string')return null;
  const policy=matchedEditorialSamplePolicy(q,v), required=requiredPublicExtractorVersion(q.url);
  if(policy===null||q.bodyExtractorVersion!==required||v.bodyExtractorVersion!==required)return null;
  // No V2 production observations preceded this rollout. A marker alone is
  // not evidence of a real uncached request; require the new writer's bounded
  // meter/byte identity, without retrofitting the legacy V1 receipt contract.
  const native=(v as ReceiptVisit&{nativeSampleReceipt?:unknown}).nativeSampleReceipt;
  if((policy===CLEF_SAMPLE_POLICY_V2||policy===CLEF_SAMPLE_POLICY_V3)&&!validNativeSampleReceipt(native))return null;
  if(policy===CLEF_SAMPLE_POLICY_V3&&(!validNativeSampleReceipt(native)||native.cardinality!==1||native.ordinal!==0||native.inputTokens>24576||v.fullSha!==v.excerptSha))return null;
  const visited=Date.parse(v.at??''),scored=Date.parse(v.scoredAt??'');
  if(!canonicalNativeDate(v.at)||!canonicalNativeDate(v.scoredAt))return null;
  if(!Number.isFinite(visited)||!Number.isFinite(scored)||scored>visited||visited>captured||
    typeof v.fullSha!=='string'||typeof v.excerptSha!=='string'||!hash.test(v.fullSha)||!hash.test(v.excerptSha)||q.observedAt!==v.at||q.excerptSha!==v.excerptSha||
    !unitRisk(q.valueRisk)||!unitRisk(q.claimRisk)||q.valueRisk!==v.valueRisk||q.claimRisk!==v.claimRisk)return null;
  return policy;
}

export function readEditorialRepairRouting(raw: EditorialTriage, keyForUrl: KeyForUrl, now = Date.now()): Routing {
  const head = { policyVersion: CLEF_REPAIR_POLICY, rubricVersion: CLEF_REPAIR_RUBRIC, valueRiskMax: CLEF_REPAIR_MAX_VALUE_RISK } as const;
  const unknown: Routing = {...head, coverage:'unavailable', capturedAt:null, counts:null, activeReviewQueue:[], recheckSample:[], recheckEvidence:null, evidenceCoverage:null, samplePolicyBreakdown:null};
  const e = raw.queueRouting, captured = Date.parse(raw.capturedAt);
  if (!e || !hasCompatibleRepairEvidence(e.policyVersion) || e.rubricVersion !== CLEF_REPAIR_RUBRIC ||
      e.capturedAt !== raw.capturedAt || !Number.isFinite(captured) || now < captured ||
      typeof e.inventoryComplete !== 'boolean' || typeof e.heldLookupComplete !== 'boolean' ||
      typeof e.releaseLookupComplete !== 'boolean' || !nonnegativeInt(e.unscoredInInventory) || !nonnegativeInt(e.heldInScope) ||
      !Array.isArray(e.heldScoreKeys) || e.heldScoreKeys.length > e.heldInScope ||
      e.heldScoreKeys.some(k => typeof k !== 'string' || !keyShape.test(k)) || new Set(e.heldScoreKeys).size !== e.heldScoreKeys.length ||
      !Array.isArray(raw.queue) || !Array.isArray(raw.visits) || raw.inventoryCount === 0) return unknown;
  const held = new Set(e.heldScoreKeys);
  const visits = new Map<string,ReceiptVisit>(), duplicateVisitKeys=new Set<string>(), ambiguousPolicyKeys=new Set<string>();
  for(const visit of raw.visits){
    const prior=visits.get(visit.key);
    if(prior){
      duplicateVisitKeys.add(visit.key);
      // Preserve old V1-only raw routing compatibility, not an ambiguous V2
      // or mixed/unknown-policy receipt. Strict diagnostics never use any duplicate.
      if(knownSamplePolicy(prior.samplePolicyVersion)!==CLEF_SAMPLE_POLICY_V1||
         knownSamplePolicy(visit.samplePolicyVersion)!==CLEF_SAMPLE_POLICY_V1)ambiguousPolicyKeys.add(visit.key);
    }
    visits.set(visit.key,visit);
  }
  const signedRaw=(raw as EditorialTriage&{signedPublicObservations?:unknown}).signedPublicObservations;
  const signedState=signedOverlayState(signedRaw,signedRaw===undefined?null:publicClefKeys(),now);
  if(signedState.kind==='malformed'||signedState.kind!=='empty'&&!signedOverlayMatchesScope(signedState,(raw as any).signedPublicScope))return unknown;
  const legacyRaw=raw.legacyPublicObservations,legacy=legacyOwnerObservations(legacyRaw,now);
  const inventoryStale=now-captured>2*DAY;
  if(inventoryStale&&signedState.kind!=='verified'&&!legacy?.length)return unknown;
  const signedByUrl=new Map(signedState.observations.map(o=>[o.receipt.payload.canonicalUrl,o]));
  const signedAffected=new Set(signedState.affectedUrls);
  const legacyByUrl=new Map((legacy??[]).map(o=>[o.record.canonicalUrl,o]));
  const legacyPassUrls:string[]=[];let legacyFails=0,legacyHeld=0,legacyOther=0,readingProfilePass=0,readingProfileFail=0;
  const noteLegacyQuality=(o:LegacyOwnerObservation)=>{const pass=o.record.valueRisk<=CLEF_REPAIR_MAX_VALUE_RISK;if(pass)legacyPassUrls.push(o.record.canonicalUrl);else legacyFails++;if(o.record.sourceExtractorVersion){if(pass)readingProfilePass++;else readingProfileFail++;}};
  let signedCurrent=0,latestSignedAt:string|null=null,signedNewInventory=0,signedNewInventoryFail=0;
  // A fresh signed first observation may have no historical q or visit.
  // It is independent per-URL evidence, not a rewrite of old aggregate
  // unscored inventory/coverage or a claim to edit ownership.
  const rawKeys=new Set(raw.queue.map(q=>keyForUrl(q.url)));
  const newSignedKeys=new Set<string>();
  const manual=e.manualHoldKeys;
  const signedManualHolds=Array.isArray(manual)&&manual.every(k=>typeof k==='string'&&keyShape.test(k))&&new Set(manual).size===manual.length?new Set(manual):null;
  const unscoredHoldUncertain=!e.heldLookupComplete||e.heldInScope>e.heldScoreKeys.length||!signedManualHolds;
  let heldNewInventoryEvidence=0;
  const newSignedQueue=signedState.observations.flatMap(o=>{
   const key=keyForUrl(o.receipt.payload.canonicalUrl);
   if(o.scopeKind!=='current_sitemap'||!key||rawKeys.has(key)||newSignedKeys.has(key)||visits.has(key)&&!currentSignedObservation(o,undefined,visits.get(key),now))return [];
   // Unscored held remainder has no exact per-URL scored-key attribution.
   // Preserve independently observed quality but never double-count it as
   // canonical pass/actionable or erase the pre-existing held aggregate.
   if(unscoredHoldUncertain||signedManualHolds?.has(key)||held.has(key)){
    if(currentSignedObservation(o,undefined,visits.get(key),now))heldNewInventoryEvidence++;
    return [];
   }
   newSignedKeys.add(key);return [observationToNativeRows(o,key).q];
  });
  // Current owner quality is independent of edit ownership. The held
  // diagnostic overlaps pass/fail; it does not revoke a verified body match.
  // First sitemap observations never consume opaque held/unscored counts.
  for(const o of legacy??[]){
    const u=o.record.canonicalUrl,key=keyForUrl(u);
    if(!key||rawKeys.has(key))continue;
    if(signedAffected.has(u)||!currentLegacyOwnerObservation(o,undefined,visits.get(key),now)){legacyOther++;continue;}
    if(unscoredHoldUncertain||signedManualHolds?.has(key)||held.has(key))legacyHeld++;
    noteLegacyQuality(o);
  }
  const seen = new Set<string>(), activeReviewQueue: ReviewCandidate[] = [], recheckSample: Routing['recheckSample'] = [];
  let recheck = e.unscoredInInventory, clefPassCurrent = 0;
  let samplePolicyVerifiable=true;
  const samplePolicyBreakdown:SamplePolicyBreakdown={v1Actionable:0,v1Pass:0,v2Actionable:0,v2Pass:0,migrationPending:0};
  const recheckEvidence: RecheckEvidence = {unscoredInObservedInventory:e.unscoredInInventory,historicalNativeAboveThreshold:0,historicalNativeAtOrBelowThreshold:0,unknownOrIncompatible:0};
  for (const original of [...raw.queue,...newSignedQueue]) {
    let q=original;
    const key = keyForUrl(q.url);
    if (!key || seen.has(key)) return unknown;
    seen.add(key);
    const ownerLegacy=legacyByUrl.get(q.url),vOriginal=visits.get(key);
    const ownerCurrent=ownerLegacy&&!duplicateVisitKeys.has(key)&&!signedAffected.has(q.url)&&currentLegacyOwnerObservation(ownerLegacy,q,vOriginal,now);
    const editHeld=held.has(key)||!!signedManualHolds?.has(key);
    if(ownerCurrent&&ownerLegacy){
      noteLegacyQuality(ownerLegacy);
      if(editHeld||!e.heldLookupComplete||!signedManualHolds)legacyHeld++;
    }
    if(held.has(key)||ownerCurrent&&editHeld)continue;
    if(ownerLegacy){
      if(!ownerCurrent)legacyOther++;
      else if(ownerLegacy.record.valueRisk<=CLEF_REPAIR_MAX_VALUE_RISK)continue;
      else {
        // The exact current owner record fails, so the old native score is
        // historical even when it was a pass. Do not claim a new native fail
        // either; retain the separate owner fail and recheck classification.
        recheck++;
        const oldPolicy=verifiedNativeReceiptPolicy(q,vOriginal,captured);
        if(oldPolicy===null)recheckEvidence.unknownOrIncompatible++;
        else if(q.valueRisk>CLEF_REPAIR_MAX_VALUE_RISK)recheckEvidence.historicalNativeAboveThreshold++;
        else recheckEvidence.historicalNativeAtOrBelowThreshold++;
        if(recheckSample.length<24)recheckSample.push({url:q.url,reason:'rubric_unconfirmed'});
        continue;
      }
    }
    const collectionKnown=validCollectionObservation(vOriginal,keyForUrl)&&vOriginal.annotatedCollection.url===q.url;
    const collectionRelease=vOriginal?.routingObservation?.lastKnownReleaseAt;
    if(collectionKnown&&vOriginal.annotatedCollection.observedAt===e.capturedAt&&!inventoryStale&&e.inventoryComplete&&e.heldLookupComplete&&e.releaseLookupComplete&&
      !editHeld&&!duplicateVisitKeys.has(key)&&vOriginal.routingObservation?.inventorySeenAt===e.capturedAt&&!signedAffected.has(q.url)&&!ownerLegacy&&
      (!Object.hasOwn(vOriginal.routingObservation,'lastKnownReleaseAt')||typeof collectionRelease==='number'&&Number.isSafeInteger(collectionRelease)&&collectionRelease>0&&collectionRelease<=captured))continue;
    let v = vOriginal;
    const scoped=signedByUrl.get(q.url);
    const signed=!duplicateVisitKeys.has(key)&&currentSignedObservation(scoped,newSignedKeys.has(key)?undefined:q,v,now)?scoped:undefined;
    // Keep the actual remembered release observation, never synthesize a
    // whole-site inventory capture. Only this exact target's grade is replaced
    // in the *review view*; the original raw historical score stays untouched.
    if(signed){
      const rows=observationToNativeRows(signed,key);
      q=rows.q;
      v={...rows.v,routingObservation:v?.routingObservation};
    }
    const observation=v?.routingObservation;
    const visited = Date.parse(v?.at ?? ''),scored=Date.parse(v?.scoredAt??'');
    const gradeCapture=signed?visited:captured;
    const requiredExtractorVersion=requiredPublicExtractorVersion(q.url),matchedPolicy=matchedEditorialSamplePolicy(q,v);
    const identityPolicy=duplicateVisitKeys.has(key)?null:verifiedNativeReceiptPolicy(q,v,gradeCapture);
    const receiptPolicy=identityPolicy!==null&&canonicalNativeDate(raw.capturedAt)?identityPolicy:null;
    const released=observation?.lastKnownReleaseAt,releasePresent=!!observation&&Object.hasOwn(observation,'lastKnownReleaseAt');
    const exactReleaseForCurrent=!releasePresent||(typeof released==='number'&&Number.isSafeInteger(released)&&released>0&&released<=visited&&released<=gradeCapture);
    // The pre-marker V1 route had a deliberately weaker legacy selection
    // than the optional exact fullSha proof (#459). Never shrink that old
    // actionable/pass set solely because the new policy diagnostics are stricter.
    const legacyNative=!!v&&!v.unavailable&&v.scoreRubricVersion===CLEF_REPAIR_RUBRIC&&
      (!requiredExtractorVersion||q.bodyExtractorVersion===requiredExtractorVersion&&v.bodyExtractorVersion===requiredExtractorVersion)&&
      Number.isFinite(visited)&&Number.isFinite(scored)&&scored<=visited&&visited<=gradeCapture&&
      hash.test(v.fullSha??'')&&hash.test(v.excerptSha??'')&&q.observedAt===v.at&&q.excerptSha===v.excerptSha&&
      unitRisk(q.valueRisk)&&unitRisk(q.claimRisk)&&q.valueRisk===v.valueRisk&&q.claimRisk===v.claimRisk;
    const matchedNative=matchedPolicy===CLEF_SAMPLE_POLICY_V1&&!ambiguousPolicyKeys.has(key)?legacyNative:
      (receiptPolicy===CLEF_SAMPLE_POLICY_V2||receiptPolicy===CLEF_SAMPLE_POLICY_V3)&&exactReleaseForCurrent&&v?.pendingScoreReason===undefined&&
      !!v&&!Object.hasOwn(v,'lastNativeAttempt');

    let reason: Reason | undefined;
    if(signed){
      // This target was independently fetched by the canonical writer at
      // signed.observedAt. A complete-site capture is not implied. Known
      // holds still win above; an unproved owner scope never schedules a FAIL.
      if(!matchedNative||receiptPolicy===null||!exactReleaseForCurrent)reason=Number.isFinite(released)&&released!>visited?'release_after_observation':'public_text_unverified';
      else if(Number.isFinite(released)&&released!>visited)reason='release_after_observation';
      else if(q.valueRisk>CLEF_REPAIR_MAX_VALUE_RISK&&(!e.heldLookupComplete||inventoryStale||newSignedKeys.has(key)))reason='hold_lookup_incomplete';
    }else if(collectionKnown)reason='public_text_unverified'; // stale or incomplete: never transfer a card score to a future article
    else if(inventoryStale)reason='not_in_observed_inventory';
    else if(signedAffected.has(q.url)&&!(scoped&&identityPolicy!==null&&visited>Date.parse(scoped.observedAt)))reason='public_text_unverified';
    else if (!e.heldLookupComplete) reason = 'hold_lookup_incomplete';
    else if (v?.pendingScoreReason && deferrals.has(v.pendingScoreReason)) reason = v.pendingScoreReason;
    else if (requiredExtractorVersion&&(q.bodyExtractorVersion!==requiredExtractorVersion||v?.bodyExtractorVersion!==requiredExtractorVersion)) reason = 'public_text_unverified';
    else if (v?.scoreRubricVersion !== CLEF_REPAIR_RUBRIC) reason = 'rubric_unconfirmed';
    else if (matchedPolicy===null||ambiguousPolicyKeys.has(key)) reason = 'sample_policy_unverified';
    else if (observation?.inventorySeenAt !== e.capturedAt) reason = 'not_in_observed_inventory';
    else if (Number.isFinite(observation.lastKnownReleaseAt) && observation.lastKnownReleaseAt! > visited) reason = 'release_after_observation';
    else if (visited !== captured && !e.releaseLookupComplete) reason = 'release_lookup_incomplete';
    else if (!matchedNative || captured - visited >= 30*DAY) reason = 'public_text_unverified';
    // A failed or unattempted run cannot carry historical public-content proof,
    // except a normal (fully observed) cooldown. Exact fresh reads can still count.
    else if (visited !== captured && (raw.status === 'failed' || raw.reason && raw.reason !== 'recently_checked_or_deferred')) reason = 'public_text_unverified';
    if(signed&&newSignedKeys.has(key)&&matchedNative&&receiptPolicy!==null&&exactReleaseForCurrent){signedNewInventory++;if(q.valueRisk>CLEF_REPAIR_MAX_VALUE_RISK)signedNewInventoryFail++;}
    if (reason) {
      recheck++;
      // Validate stored native score identity separately from current scope, release and inventory.
      // A missing/mismatched marker or receipt is UNKNOWN, never a historic equivalent score.
      if(receiptPolicy===null) recheckEvidence.unknownOrIncompatible++;
      else if(q.valueRisk > CLEF_REPAIR_MAX_VALUE_RISK) recheckEvidence.historicalNativeAboveThreshold++;
      else recheckEvidence.historicalNativeAtOrBelowThreshold++;
      if (recheckSample.length < 24) recheckSample.push({url:q.url,reason});
    } else {
      // A legacy route may still count its pre-existing grade when optional
      // full-body identity is unproven. In that case the *new* partition is
      // unknown, not a fabricated exact V1 count and not an old queue departure.
      const pass=q.valueRisk<=CLEF_REPAIR_MAX_VALUE_RISK;
      if(signed){signedCurrent++;if(!latestSignedAt||signed.observedAt>latestSignedAt)latestSignedAt=signed.observedAt;}
      if(receiptPolicy===null||!exactReleaseForCurrent||v?.pendingScoreReason!==undefined)samplePolicyVerifiable=false;
      else if(receiptPolicy===CLEF_SAMPLE_POLICY_V1){
        if(pass)samplePolicyBreakdown.v1Pass++;else samplePolicyBreakdown.v1Actionable++;
        samplePolicyBreakdown.migrationPending++;
      }else if(receiptPolicy===CLEF_SAMPLE_POLICY_V2){
        if(pass)samplePolicyBreakdown.v2Pass++;else samplePolicyBreakdown.v2Actionable++;
      }else if(receiptPolicy===CLEF_SAMPLE_POLICY_V3){
        samplePolicyBreakdown.v3Actionable??=0;samplePolicyBreakdown.v3Pass??=0;
        if(pass)samplePolicyBreakdown.v3Pass++;else samplePolicyBreakdown.v3Actionable++;
      }
      if(pass)clefPassCurrent++;else activeReviewQueue.push(signed?{...q,fullSha:signed.receipt.payload.fullSha} as ReviewCandidate:q);
    }
  }
  if ([...held].some(k => !seen.has(k))) return unknown;
  activeReviewQueue.sort((a,b) => b.valueRisk-a.valueRisk || a.url.localeCompare(b.url));
  return {
    ...head, capturedAt: e.capturedAt,
    coverage: recheck > 0 || e.heldInScope > 0 || !e.inventoryComplete || !e.heldLookupComplete || !e.releaseLookupComplete || signedState.kind!=='empty'||legacyRaw!==undefined ? 'partial' : 'sampled',
    counts: {actionable:activeReviewQueue.length, recheck, clefPassCurrent, held:e.heldInScope},
    activeReviewQueue, recheckSample, recheckEvidence, samplePolicyBreakdown:samplePolicyVerifiable?samplePolicyBreakdown:null,
    evidenceCoverage:{inventoryComplete:!inventoryStale&&e.inventoryComplete,heldLookupComplete:!inventoryStale&&e.heldLookupComplete,releaseLookupComplete:!inventoryStale&&e.releaseLookupComplete},
    ...(legacyRaw!==undefined?{legacyOwnerCurrent:{status:legacy?'observed':'unavailable',legacy_owner_pass_current:legacyPassUrls.length,legacy_owner_fail_current:legacyFails,held:legacyHeld,other:legacyOther,passUrls:legacyPassUrls,...(legacy?.some(o=>o.record.sourceExtractorVersion)?{readingProfilePassCurrent:readingProfilePass,readingProfileFailCurrent:readingProfileFail}:{})}}:{}),
    ...(signedState.kind!=='empty'?{signedPublicCurrent:{observed:signedCurrent,latestAt:latestSignedAt,newInventory:signedNewInventory,newInventoryFail:signedNewInventoryFail,heldNewInventoryEvidence}}:{}) ,
  };
}
