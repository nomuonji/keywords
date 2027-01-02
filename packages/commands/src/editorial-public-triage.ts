import { publicClefKeys, signedOverlayState, signedOverlayMatchesScope, signedReceiptMatchesCurrentSample, signedObservationReusable, observationToNativeRows, type SignedPublicObservation, type SignedPublicScope } from './editorial-signed-public-observation.js';
import { signedPublicHtmlIdentity, signedPublicNoindex } from './editorial-signed-public-render.js';
import {legacyOwnerObservations,legacyOwnerScopeMatches,currentLegacyOwnerObservation,legacyOwnerObservationReusable,type LegacyOwnerObservation} from './editorial-legacy-public-observation.js';
import { createHash } from 'node:crypto';
import { prioritizeEditorialRecheckHints, type EditorialRecheckHints } from './editorial-recheck-hints.js';
import { CLEF_SAMPLE_POLICY_V1, CLEF_SAMPLE_POLICY_V2, CLEF_SAMPLE_POLICY_V3, knownSamplePolicy, v2ExcerptFromNormalizedBody, v3FullFromNormalizedBody, editorialNativeRequest, clefV3InputTokenCeiling, type ClefSamplePolicy } from './editorial-sample-policy.js';
import { runStagedNativePrefix, classifyV2Observation, validNativeSampleReceipt, type NativePrefixStage, type LegacyV1Receipt, type LastNativeAttempt, type NativeSampleReceipt, type OfflineV2Draft } from './editorial-staged-prefix.js';
import { isReviewedPilotContext, type ReviewedPilotContext, type EditorialSampleAdmission } from './editorial-sample-policy-cohort.js';
import { actualAnnotatedCollection, exactScopeCanonical, exactQualificationCanonical, legacyKokeniwaReadingBodySha } from './editorial-public-canonical.js';
import {jobWorldProfileText} from './editorial-job-profile.js';
import { hasCompatibleRepairEvidence, CLEF_REPAIR_RUBRIC, isNativeRepairRubric, prepareEditorialQueueEvidence, qualificationDocCaseAlias, qualificationDocIdentity, requiredPublicExtractorVersion, verifiedNativeReceiptPolicy, CLEF_REPAIR_MAX_VALUE_RISK, type QueueRoutingEvidence, type QueueRoutingInputs } from './editorial-repair-queue.js';
// Public rendered pages only. Never read or transmit unpublished Git source,
// authenticated pages, user data, credentials, or site analytics.
export type ReviewCandidate={url:string;observedAt:string;excerptSha:string;valueRisk:number;claimRisk:number;bodyExtractorVersion?:string;samplePolicyVersion?:ClefSamplePolicy};
export function adaptiveScanLimit(n:number,backlog:number){
  // Discovery must not slow down merely because editorial work is queued.
  void backlog;
  return Math.min(64,scanLimit(n)*4);
}
type BodySample={excerpt:string;fullSha:string;samplePolicyVersion?:ClefSamplePolicy};
type SampleDeferredCursors={article:string|null;unknown:string|null};
type SamplePolicyDeferral='known_excerpt_without_exact_receipt'|'ambiguous_prior_state'|'unknown_source_policy';
type Visit={key:string;at:string;fullSha?:string;excerptSha?:string;valueRisk?:number;claimRisk?:number;scoredAt?:string;unavailable?:boolean;scoreRubricVersion?:string;bodyExtractorVersion?:string;samplePolicyVersion?:ClefSamplePolicy;signedPublicReceiptId?:string;legacyV1?:LegacyV1Receipt;lastNativeAttempt?:LastNativeAttempt;nativeSampleReceipt?:NativeSampleReceipt;annotatedCollection?:{url:string;observedAt:string};pendingScoreReason?:'render_unavailable'|'content_changed'|'rubric_unconfirmed';routingObservation?:{inventorySeenAt:string;lastKnownReleaseAt?:number}};
type RenderFailure='sensitive_path_excluded'|'http_3xx'|'http_4xx'|'http_5xx'|'http_other'|'non_html'|'noindex'|'body_unavailable'|'body_too_large'|'body_read_error'|'extractor_unavailable_or_insufficient_visible_text'|'fetch_timeout'|'fetch_error'|'non_article_collection';
type RenderFetchResult={ok:true;url:string;excerptSha:string;completeArticle?:BodySample&{excerptSha:string};legacyReadingSha?:string|null}&BodySample|{ok:false;failure:RenderFailure};
export type EditorialTriage={status:'sampled'|'partial'|'skipped'|'failed';capturedAt:string;cursor:string|null;inventoryCount:number;attempted:number;scored:number;queue:ReviewCandidate[];reason?:string;stopCause?:string;visits?:Visit[];eligibleCount?:number;excludedCount?:number;taskSuppressed?:number;reused?:number;deferred?:number;inputTokens?:number;estimatedNeurons?:number;batchLimit?:number;recentReleasePriority?:number;scoreRequestAttemptsByCardinality?:[number,number,number,number];releasePrioritySingletonAttempts?:number;releasePrioritySingletonScored?:number;routeCursors?:{article:string|null;unknown:string|null};queueRouting?:QueueRoutingEvidence;renderDiagnostics?:Partial<Record<RenderFailure,number>>;samplePolicyDeferredCursors?:SampleDeferredCursors;samplePolicyDeferrals?:Partial<Record<SamplePolicyDeferral,number>>;samplePolicyAdmission?:EditorialSampleAdmission;signedPublicScope?:SignedPublicScope;signedPublicObservations?:SignedPublicObservation[];signedPublicReused?:number;legacyPublicObservations?:LegacyOwnerObservation[];legacyOwnerReused?:number};
const PORTAL='https://my-portal-agent.netlify.app/internal/editorial-triage';
export const EDITORIAL_AUDIENCE='my-portal:editorial-triage:v1';
const MAX_PAGES=4, MAX_EXCERPT=1800, MAX_RESPONSE_BYTES=500_000;
const MAX_REQUESTS=80, MAX_INPUT_BYTES=500_000;
// Clef Flash has a 24k input context; at 3455 neurons/M tokens its
// maximum successful request costs <85 neurons. Reserve 100 before each call,
// release only on a valid metered reply; uncertainty/failure keeps the reserve.
export const EDITORIAL_DAILY_NEURONS=1000;
const EDITORIAL_REQUEST_RESERVE=100;
// Owner-approved one-time reconsideration of old public V1 failures. Only the
// existing ordinary bounded rotation can select them; no new allocation.
const V1_FAILURE_FULL_RECHECK_CUTOVER=Date.parse('2026-12-28T08:44:00.000Z');
type Config={freeOnly?:string;tokenProvider?:()=>Promise<string>;budgetDay?:string;ordinaryFullPolicy?:true};
export function editorialBudgetDay(now:Date){return now.toISOString().slice(0,10);}
export function canSpendEditorialBudget(spent:number,day:string,now:Date){
  return Number.isFinite(spent)&&spent>=0&&spent+EDITORIAL_REQUEST_RESERVE<=EDITORIAL_DAILY_NEURONS&&day===editorialBudgetDay(now)&&now.getUTCHours()*60+now.getUTCMinutes()<1439;
}
// A single CAS-protected mutable record in the existing Sites project, shared
// across workflow retries/dispatches. A denied or ambiguous write spends zero AI.
export async function claimEditorialBudgetDay(day:string,read:()=>Promise<{day?:string;version?:string}|null>,write:(day:string,version?:string)=>Promise<void>){
  try{const old=await read();if(old?.day&&old.day>=day)return false;await write(day,old?.version);return true;}catch{return false;}
}
export function createWorkflowTokenProvider(fetcher:typeof fetch=fetch,env=process.env,clock=()=>Date.now()) {
  let cached='',until=0;
  return async()=>{
    if(cached&&clock()<until)return cached;
    const raw=env.ACTIONS_ID_TOKEN_REQUEST_URL,credential=env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
    if(!raw||!credential)throw Error('oidc_unavailable');
    const url=new URL(raw);
    if(url.protocol!=='https:'||!url.hostname.endsWith('.actions.githubusercontent.com')||url.username||url.password||url.port)throw Error('oidc_invalid_origin');
    url.searchParams.set('audience',EDITORIAL_AUDIENCE);
    const res=await fetcher(url,{headers:{authorization:'Bearer '+credential},redirect:'error',signal:AbortSignal.timeout(5000)});
    if(!res.ok)throw Error('oidc_unavailable');
    const json=await res.json();
    if(typeof json?.value!=='string'||json.value.length>12000||!/^[-_A-Za-z0-9]+\.[-_A-Za-z0-9]+\.[-_A-Za-z0-9]+$/.test(json.value))throw Error('oidc_invalid_token');
    cached=json.value;until=clock()+120000;return cached;
  };
}
export function editorialRequiresLocalReview(origin:string):boolean {
  const hostname=new URL(origin).hostname;
  return /(?:^|\.)chon-mage\.com$/.test(hostname)||hostname==='learning-os.youfree731.workers.dev';
}
// This only narrows the daily task-evidence cohort, not the measurement roster.
// Keep malformed registry origins in scope; the existing evidence validator
// must reject uncertain identity instead of treating it as a local-only site.
export function editorialNativeCohortSites<T extends {productionUrl:string}>(sites:T[]):T[] {
  return sites.filter(site=>{
    try{return !editorialRequiresLocalReview(new URL(site.productionUrl).origin);}
    catch{return true;}
  });
}
export function publicArticleUrl(raw:string,origin:string):string|null {
  try {
    const u=new URL(raw);
    if(u.protocol!=='https:'||u.origin!==origin||u.username||u.password||u.search||u.hash||u.port||u.pathname==='/'||u.pathname.length>300)return null;
    if(!/^(?:[a-z0-9-]+\.)+(?:antonbase\.com|chon-mage\.com)$/.test(u.hostname) && u.hostname!=='learning-os.youfree731.workers.dev' && u.hostname!=='ja.kokeniwa.net' && u.hostname!=='en.kokeniwa.net' && u.hostname!=='english-learner.pages.dev' && u.hostname!=='inkya-deck.pages.dev' && u.hostname!=='curio-elq.pages.dev' && u.hostname!=='the-annotated-world.pages.dev')return null;
    const path=decodeURIComponent(u.pathname);
    if(/(?:^|\/)(?:admin|api|login|account|private|draft|preview|search|tag|tags|category|categories|author|authors|profile|users|checkout|cart)(?:\/|$)/i.test(path)||/[\\\\\x00-\x1f]/.test(path))return null;
    return u.toString();
  } catch{return null;}
}
// Keep the ORIGINAL local-only-filtered rotation positions, group sizes,
// order cycle and ordinary measurement roster. This classification is only
// a task-evidence cohort optimization: an uncertain registry URL is never
// interpreted as proof that a site is unsupported or that its tasks are absent.
export function nativeCohortOrigin(site:{productionUrl:string}):'supported'|'unsupported'|'unknown' {
  try{
    const raw=site.productionUrl;
    if(typeof raw!=='string'||raw.trim()!==raw||/[\\\x00-\x20]/.test(raw))return 'unknown';
    const u=new URL(raw);
    if(!['https:','http:'].includes(u.protocol)||u.username||u.password||u.search||u.hash||
      raw!==u.href&&raw!==u.origin||!u.hostname.split('.').every(label=>/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label)))return 'unknown';
    // Reject malformed percent paths; do not normalize a suspect registry URL.
    const decoded=decodeURIComponent(u.pathname);
    if(/[\\\x00-\x20]/.test(decoded))return 'unknown';
    if(editorialRequiresLocalReview(u.origin))return 'unsupported';
    return publicArticleUrl(u.origin+'/editorial-check',u.origin)?'supported':'unsupported';
  }catch{return 'unknown';}
}
export function refineEditorialNativeCohort<T extends {id:string;productionUrl:string}>(rotation:T[],selected:T[]):{sites:T[];excludedUnsupported:number;replacedEmpty:boolean}{
  const retained=selected.filter(s=>nativeCohortOrigin(s)!=='unsupported');
  const excludedUnsupported=selected.length-retained.length;
  // Multi-site groups only shrink: never add a heavy, unmeasured site to
  // the original 200-document query and risk losing complete task evidence.
  if(retained.length||!excludedUnsupported)return {sites:retained,excludedUnsupported,replacedEmpty:false};
  // Only an entirely unusable group (normally the single-site turn) may
  // become one definitely native-capable site. The original rotation is
  // preserved; this bonus turn cannot displace another eligible slot.
  const ordered=[...rotation].sort((a,b)=>a.id.localeCompare(b.id));
  const start=ordered.findIndex(s=>s.id===selected[0].id);
  if(start<0)return {sites:[],excludedUnsupported,replacedEmpty:false};
  for(let i=1;i<ordered.length;i++){
    const s=ordered[(start+i)%ordered.length];
    if(nativeCohortOrigin(s)==='supported')return {sites:[s],excludedUnsupported,replacedEmpty:true};
  }
  return {sites:[],excludedUnsupported,replacedEmpty:false};
}
// Qualification Wiki's CategoryLanding templates are navigation/index hubs, not
// individual qualifications. Exact canonical route identities only; keep all
// detail pages (including /docs/intro/) and other origins on existing lanes.
const qualificationCategoryHubUrls = new Set([
  'business','creative','etc','industry','legal-accounting','lifestyle',
  'medical-welfare','safety-environment','technology',
].flatMap(slug=>[
  'https://shikaku.antonbase.com/docs/'+slug+'/',
  'https://shikaku.antonbase.com/docs/'+slug,
]));
// Exact navigation archives from Kokeniwa English's current site/templates/blog.py.
const kokeniwaEnglishTopicHubUrls = new Set([
  'accounting','reading','legal','vocabulary','study',
].flatMap(slug=>[
  'https://en.kokeniwa.net/blog/topic/'+slug+'/',
  'https://en.kokeniwa.net/blog/topic/'+slug,
]));
// Hobbipedia's six fixed fictional guides have navigation rooms, not
// editorial articles. Source: nomuonji/hobbipedia scripts/cast.mjs,
// scripts/outings.mjs room(c), scripts/build.mjs. Exact emitted canonical
// URLs only; do not exclude other people routes, aliases or guide articles.
const hobbipediaCastRoomUrls = new Set([
  'fumi','tatsu','chiyo','mame','sumi','rui',
].map(slug=>'https://hobbipedia.antonbase.com/people/'+slug+'/'));
// Exclude utility/index routes before spending a page fetch or model call.
export function articleRoute(raw:string):'article'|'unknown'|'utility'{
  try{
    // Bungu's public store directory is a navigation hub (PageLayout with PostCards),
    // not a review. Keep all actual store-guide articles and other origins eligible.
    if(raw==='https://bungu.antonbase.com/stores/'||raw==='https://bungu.antonbase.com/stores')return 'utility';
    // The Kokeniwa Japanese fan-guide index uses CollectionPage with Article
    // hasPart links, not a reading body. Only this exact canonical index is
    // utility; the child fan-guide articles keep their existing unknown lane.
    if(raw==='https://ja.kokeniwa.net/fans/'||raw==='https://ja.kokeniwa.net/fans')return 'utility';
    // Kokeniwa English topic archives render taxonomy and child article cards,
    // not article bodies. Exact current TOPICS identities; no generic prefix.
    if(kokeniwaEnglishTopicHubUrls.has(raw))return 'utility';
    if(qualificationCategoryHubUrls.has(raw))return 'utility';
    if(hobbipediaCastRoomUrls.has(raw))return 'utility';
    const parts=decodeURIComponent(new URL(raw).pathname).toLowerCase().split('/').filter(Boolean);
    const last=parts.at(-1)??'';
    if(!parts.length||(/^(?:about(?:-us)?|contact(?:-us)?|privacy(?:-policy)?|terms(?:-of-(?:use|service))?|disclaimer|affiliate(?:-disclosure)?|advertising|editorial-policy|editorial-guidelines|site-policy|sitemap|search|legal|authors?|tags?|categories?|archives?|feed|rss|faq|glossary-faq|facets?|c|page|tools?|compare|ranking|accessibility|copyright|policy|運営者情報|お問い合わせ|プライバシーポリシー)$/.test(parts[0]))||/^(?:index|404|500)(?:\.html)?$/.test(last))return 'utility';
    if(parts.length===1&&/^(?:blog|articles?|posts?|guides?|reviews?|books?|jobs?|qualifications?|products?|age|awards|glossary|brands?|topics|news|collections|series|all|list)$/.test(last))return 'utility';
    if(parts.length>=2&&/^(?:blog|articles?|posts?|guides?|reviews?|books?|jobs?|qualifications?|products?|age|news)$/.test(parts[0])||/^\d{4}-\d{2}-\d{2}[-_]/.test(last))return 'article';
    return 'unknown';
  }catch{return 'utility';}
}
export function canonicalKey(raw:string):string{
  try{const u=new URL(raw);return createHash('sha256').update(u.origin+u.pathname.replace(/\/+$/,'')).digest('hex').slice(0,32);}catch{return '';}
}
export function scanLimit(n:number){return n<=32?4:n<=100?8:n<=250?12:20;}
export function rotateSites<T extends {id:string}>(sites:T[],day:number):T[]{
  const ordered=[...sites].sort((a,b)=>a.id.localeCompare(b.id));
  const offset=ordered.length?((day%ordered.length)+ordered.length)%ordered.length:0;
  return [...ordered.slice(offset),...ordered.slice(0,offset)];
}
export function selectEligible(urls:string[],cursor:string|null,visits:Visit[],now:number,limit:number,cursors?:{article:string|null;unknown:string|null},deferredCursors?:SampleDeferredCursors){
  const unique=[...new Map(urls.map(u=>[canonicalKey(u),u])).values()].sort();
  const recent=new Map(visits.map(v=>[v.key,v]));
  const due=(u:string)=>{const v=recent.get(canonicalKey(u)),c=v?.annotatedCollection;
    const collectionAt=c?.url===u?Date.parse(c.observedAt):NaN;
    if(Number.isFinite(collectionAt)&&collectionAt<=now)return now-collectionAt>=7*86400000;
    return !v||now-Date.parse(v.at)>=(v.fullSha&&!v.unavailable?30:7)*86400000;};
  const rotate=(kind:'article'|'unknown')=>{
    const lane=unique.filter(u=>articleRoute(u)===kind);
    const c=cursors?cursors[kind]:cursor;
    const i=c?lane.findIndex(u=>u>c):0,offset=i<0?0:i;
    const ordered=[...lane.slice(offset),...lane.slice(0,offset)].filter(due);
    // A completed no-native row was actually fetched, but must not receive
    // an invented visit/cooldown/score. If it is the most recent ordinary
    // cursor, honor the next bounded rotated order on THIS lane once; else
    // first coverage can select that same unseen URL forever. Due, budget,
    // release priority and all other lane/default-V1 rules are unchanged.
    if(c&&deferredCursors?.[kind]===canonicalKey(c))return ordered;
    // First coverage before periodic checks of already observed URLs.
    return [...ordered.filter(u=>!recent.has(canonicalKey(u))),...ordered.filter(u=>recent.has(canonicalKey(u)))];
  };
  const explicit=rotate('article'),unknown=rotate('unknown');
  // With a one-slot V2 window the legacy unknown-lane reservation would
  // otherwise monopolize that slot forever on a permanent no-send URL.
  // Give the eligible article lane the next single turn only when the last
  // ordinary cursor is exactly the locally deferred unknown cursor.
  const yieldUnknownSlot=limit===1&&explicit.length>0&&unknown.length>0&&!!cursor&&cursors?.unknown===cursor&&deferredCursors?.unknown===canonicalKey(cursor);
  const nUnknown=unknown.length&&!yieldUnknownSlot?Math.max(1,Math.floor(limit/4)):0;
  const chosen=[...explicit.slice(0,limit-nUnknown),...unknown.slice(0,nUnknown)];
  for(const u of [...explicit,...unknown]){if(chosen.length>=limit)break;if(!chosen.includes(u))chosen.push(u);}
  return {selected:chosen,deferred:unique.length-explicit.length-unknown.length};
}
// Revisit recently verified releases once even inside the normal cooldown.
 // The ordinary rotation retains at least half of each site's existing slots.
 // Only eligible public inventory URLs can be selected, and a previously
 // observed body hash may still be reused; this is not a new approval gate.
export function prioritizeRecentReleases(eligible:string[],ordinary:string[],visits:Visit[],verifiedAt:ReadonlyMap<string,number>,now:number,limit:number){
  const latest=new Map(visits.map(v=>[v.key,Date.parse(v.at)]));
  const prioritized=eligible.filter(u=>{
    const key=canonicalKey(u),published=verifiedAt.get(key),seen=latest.get(key);
    return typeof published==='number'&&Number.isFinite(published)&&published<=now&&now-published<14*86400000
      &&(!Number.isFinite(seen)||seen!<published);
  }).sort((a,b)=>verifiedAt.get(canonicalKey(a))!-verifiedAt.get(canonicalKey(b))!||a.localeCompare(b)).slice(0,Math.floor(limit/2));
  const priorityKeys=new Set(prioritized.map(canonicalKey));
  const selected=[...prioritized,...ordinary.filter(u=>!priorityKeys.has(canonicalKey(u)))].slice(0,limit);
  return {selected,priorityKeys};
}
export function selectPages(urls:string[],cursor:string|null) {
  const sorted=[...new Set(urls)].sort();
  const i=cursor?sorted.findIndex(s=>s>cursor):0, offset=i<0?0:i;
  return [...sorted.slice(offset),...sorted.slice(0,offset)].slice(0,MAX_PAGES);
}
function decode(s:string, numericAmp=false){
  // Astro can emit the same visible ampersand as &amp;, &#38; or &#x26;.
  // Scope the new spelling to the Otona v2 reading body, after tag removal.
  // One pass: a literal &amp;#x26; must remain &#x26;, not become & again.
  const pattern=numericAmp?/&(?:amp|lt|gt|quot|#39|nbsp|#0*38|#[xX]0*26);/g:/&(?:amp|lt|gt|quot|#39|nbsp);/g;
  return s.replace(pattern,m=>(({ '&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&#39;':"'",'&nbsp;':' ' } as Record<string,string>)[m]??(numericAmp?'&':' ')));
}
function topLevelArticleBodies(html:string):{bodies:string[];ranges:Array<{start:number;end:number}>;malformed:boolean} {
  const bodies:string[]=[],ranges:Array<{start:number;end:number}>=[];
  const tags=/<\/?([a-z][a-z0-9:-]*)(?=[\s/>])(?:[^>"']|"[^"]*"|'[^']*')*>/gi;
  let depth=0,start=-1,elementStart=-1,malformed=false,match:RegExpExecArray|null;
  while((match=tags.exec(html))!==null){
    if(match[1].toLowerCase()!=="article")continue;
    if(/^<\//.test(match[0])){
      if(depth===0){malformed=true;continue;}
      depth--;
      if(depth===0){
        bodies.push(html.slice(start,match.index));
        ranges.push({start:elementStart,end:tags.lastIndex});
        start=-1;elementStart=-1;
      }
    }else{
      if(/\/\s*>$/.test(match[0])){malformed=true;continue;}
      if(depth===0){start=tags.lastIndex;elementStart=match.index;}
      depth++;
    }
  }
  if(depth!==0)malformed=true;
  return {bodies,ranges,malformed};
}

function stripGlobalHeaders(html:string):{html:string;malformed:boolean} {
  const tags=/<\/?([a-z][a-z0-9:-]*)(?=[\s/>])(?:[^>"']|"[^"]*"|'[^']*')*>/gi;
  let out="",last=0,articleDepth=0,headerDepth=0,malformed=false,match:RegExpExecArray|null;
  while((match=tags.exec(html))!==null){
    const name=match[1].toLowerCase();
    const closing=/^<\//.test(match[0]);
    const selfClosing=/\/\s*>$/.test(match[0]);
    if(headerDepth>0){
      if(name==="header"){
        if(closing)headerDepth--;
        else if(!selfClosing)headerDepth++;
        if(headerDepth===0)last=tags.lastIndex;
      }
      continue;
    }
    if(name==="header"&&articleDepth===0){
      if(closing){malformed=true;continue;}
      out+=html.slice(last,match.index);
      if(selfClosing)last=tags.lastIndex;
      else headerDepth=1;
      continue;
    }
    if(name==="article"){
      if(closing){if(articleDepth===0)malformed=true;else articleDepth--;}
      else if(selfClosing)malformed=true;
      else articleDepth++;
    }
  }
  if(headerDepth!==0)malformed=true;
  return {html:out+html.slice(last),malformed};
}

function withoutTopLevelArticleElements(html:string):string|null {
  const parsed=topLevelArticleBodies(html);
  if(parsed.malformed)return null;
  let out="",cursor=0;
  for(const range of parsed.ranges){
    out+=html.slice(cursor,range.start);
    cursor=range.end;
  }
  return out+html.slice(cursor);
}
// The Portal adds two questions per page before its 16,000-byte provider gate.
// Four samples leave 6,000 bytes for that envelope (reader-value-v3 uses 4,946).
// Bound the JSON string *contents*, not raw UTF-8 or the smaller workflow body.
const EXCERPT_JSON_BYTES=2500;
const jsonTextBytes=(s:string)=>Buffer.byteLength(JSON.stringify(s))-2;
function fitEditorialExcerpt(text:string,original:string){
  // Preserve the original sample and cache key wherever possible.
  if(jsonTextBytes(original)<=EXCERPT_JSON_BYTES&&!/[\uD800-\uDFFF]/u.test(original))return original;
  const separator=' … ',part=Math.floor((EXCERPT_JSON_BYTES-2*jsonTextBytes(separator))/3);
  const take=(window:string,tail=false,budget=part)=>{
    // A UTF-16 window can start/end inside a pair. Never send half a code point.
    const chars=Array.from(window.replace(/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/g,''));
    const kept:string[]=[];
    for(const c of tail?chars.reverse():chars){
      budget-=jsonTextBytes(c);
      if(budget<0)break;
      kept.push(c);
    }
    return (tail?kept.reverse():kept).join('');
  };
  let mid=Math.floor(text.length/2);
  if(/[\uDC00-\uDFFF]/.test(text[mid]))mid--;
  const third=Math.floor(text.length/3),half=Math.min(280,Math.floor(third/2));
  return [
    take(text.slice(0,Math.min(650,third))),
    take(text.slice(mid-half,mid),true,part/2)+take(text.slice(mid,mid+half),false,part/2),
    take(text.slice(-Math.min(550,third)),true)
  ].join(separator);
}

// Otona Reset's layout places mutable sharing/recommendation cards inside
// <article><div class="prose"> after the Markdown slot. Select only the H1
// and slot, without removing any nested content or inline reference links.
// Parse direct children rather than using a greedy class-name regex.
type DirectDiv={start:number;bodyStart:number;bodyEnd:number;end:number;classes:string[]};
function directDivs(html:string):DirectDiv[]|null {
  const tags=/<\/?([a-z][a-z0-9:-]*)(?=[\s/>])(?:[^>"']|"[^"]*"|'[^']*')*>/gi;
  const voids=new Set(['area','base','br','col','embed','hr','img','input','link','meta','param','source','track','wbr']);
  const stack:{name:string;start:number;bodyStart:number;classes:string[]}[]=[];
  const out:DirectDiv[]=[];
  let match:RegExpExecArray|null;
  while((match=tags.exec(html))!==null){
    const name=match[1].toLowerCase(),tag=match[0];
    if(/^<\//.test(tag)){
      if(voids.has(name))return null;
      const opening=stack.pop();
      if(!opening||opening.name!==name)return null;
      if(stack.length===0&&name==='div')out.push({...opening,bodyEnd:match.index,end:tags.lastIndex});
      continue;
    }
    if(voids.has(name)||/\/\s*>$/.test(tag))continue;
    const classes:string[]=[];
    if(name==='div'){
      // Read whole attribute tokens, never a tag-looking string inside a quoted value.
      const attrs=tag.slice(match[1].length+1).matchAll(/\s+([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g);
      for(const attr of attrs)if(attr[1].toLowerCase()==='class')classes.push(...(attr[2]??attr[3]??attr[4]??'').split(/\s+/));
    }
    stack.push({name,start:match.index,bodyStart:tags.lastIndex,classes});
  }
  return stack.length===0?out:null;
}
// Only the new Otona marker uses this complete-tag scan. It is not a general
// HTML parser: the existing body selector still establishes the structural
// boundaries. Consume each recognized tag, including quoted attributes, once.
// An apparent tag that cannot be consumed completely fails closed instead of
// turning an attribute fragment into reading text. Ordinary text '>' (or
// '< '), and escaped tag-looking text decoded later, remain visible.
type OtonaVisibleTag={start:number;end:number;name:string;closing:boolean;selfClosing:boolean};
function otonaVisibleTags(html:string):OtonaVisibleTag[]|null {
  const starts=/<(?:\/?[a-z]|!|\?)/gi;
  const tag=/<\/?([a-z][a-z0-9:-]*)(?=[\s/>])(?:[^<>"']|"[^"]*"|'[^']*')*>/iy;
  const out:OtonaVisibleTag[]=[];
  let start:RegExpExecArray|null;
  while((start=starts.exec(html))!==null){
    tag.lastIndex=start.index;
    const complete=tag.exec(html);
    if(!complete)return null;
    out.push({start:start.index,end:tag.lastIndex,name:complete[1].toLowerCase(),closing:/^<\//.test(complete[0]),selfClosing:/\/\s*>$/.test(complete[0])});
    starts.lastIndex=tag.lastIndex;
  }
  return out;
}
function otonaVisibleText(html:string):string|null {
  const tags=otonaVisibleTags(html);
  if(!tags)return null;
  let last=0;
  const out:string[]=[];
  for(const tag of tags){
    out.push(html.slice(last,tag.start),' ');
    last=tag.end;
  }
  out.push(html.slice(last));
  return out.join('');
}
function otonaReadingBody(article:string,v2=false):string|null {
  const containers=directDivs(article);
  if(!containers)return null;
  const prose=containers.filter(d=>d.classes.includes('prose'));
  if(prose.length!==1)return null;
  const inner=article.slice(prose[0].bodyStart,prose[0].bodyEnd), children=directDivs(inner);
  if(!children)return null;
  const titles=children.filter(d=>d.classes.includes('title'));
  const shares=children.filter(d=>d.classes.includes('share-section'));
  const recommendations=children.filter(d=>d.classes.includes('related-posts'));
  if(titles.length!==1||shares.length!==1||recommendations.length>1||
    titles[0].end>=shares[0].start||recommendations.some(d=>d.start<shares[0].end))return null;
  const header=inner.slice(titles[0].bodyStart,titles[0].bodyEnd);
  let headline:string;
  if(v2){
    const tags=otonaVisibleTags(header);
    if(!tags)return null;
    const headings=tags.filter(t=>t.name==='h1');
    if(headings.length!==2||headings[0].closing||headings[0].selfClosing||!headings[1].closing||headings[1].selfClosing)return null;
    headline=header.slice(headings[0].end,headings[1].start);
  }else{
    const headlines=Array.from(header.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1\s*>/gi));
    if(headlines.length!==1)return null;
    headline=headlines[0][1];
  }
  const body=inner.slice(titles[0].end,shares[0].start);
  if(v2){
    const tags=otonaVisibleTags(body);
    if(!tags||!tags.some(t=>!t.closing&&['p','h2','table','ul','ol'].includes(t.name)))return null;
  }else if(!/<(?:p|h2|table|ul|ol)\b/i.test(body))return null;
  return headline+' '+body;
}
// Miai's BlogPost has the H1/date in .title, the Markdown and FAQ in
// the .prose slot, then automatic sharing and related cards. Do not include
// changing card titles in another article's cache identity. Keep date and FAQ.
function miaiReadingBody(article:string):string|null {
  const containers=directDivs(article);
  if(!containers)return null;
  const prose=containers.filter(d=>d.classes.includes('prose'));
  if(prose.length!==1)return null;
  const inner=article.slice(prose[0].bodyStart,prose[0].bodyEnd),children=directDivs(inner);
  if(!children)return null;
  const titles=children.filter(d=>d.classes.includes('title'));
  const shares=children.filter(d=>d.classes.includes('share-section'));
  const recommendations=children.filter(d=>d.classes.includes('related-posts'));
  if(titles.length!==1||shares.length!==1||recommendations.length>1||
    titles[0].end>=shares[0].start||recommendations.some(d=>d.start<shares[0].end)||
    inner.slice(0,titles[0].start).trim())return null;
  const tail=inner.slice(shares[0].end,recommendations[0]?.start??inner.length)
    + (recommendations[0]?inner.slice(recommendations[0].end):'');
  // Any content after the share boundary outside the known related card is
  // unexpected; don't silently drop it.
  if(tail.trim())return null;
  const header=inner.slice(titles[0].bodyStart,titles[0].bodyEnd);
  const headings=Array.from(header.matchAll(/<h1\b[^>]*>[\s\S]*?<\/h1\s*>/gi));
  const headerDivs=directDivs(header);
  if(headings.length!==1||!headerDivs||headerDivs.filter(d=>d.classes.includes('date')).length!==1||
    !/<time\b/i.test(header))return null;
  const body=inner.slice(titles[0].end,shares[0].start);
  if(!/<(?:p|h2|table|ul|ol)\b/i.test(body))return null;
  return header+' '+body;
}
// Known Miai Markdown diagrams are inline SVG role=img with literal text
// labels. Preserve only these visible labels, never SVG attributes or markup.
// If unexpected SVG content or visibility rules appear, keep the existing
// SVG removal behavior rather than guessing at what is visible.
function miaiDiagramLabels(svg:string):string {
  const tags=/<\/?([a-z][a-z0-9:-]*)(?=[\s/>])(?:[^>"']|"[^"]*"|'[^']*')*>/gi;
  const allowed=new Set(['svg','rect','path','text','g','line','circle','polyline','polygon','ellipse']);
  const labels:string[]=[];
  const stack:string[]=[];
  let textStart=-1,match:RegExpExecArray|null,root=false;
  while((match=tags.exec(svg))!==null){
    const name=match[1].toLowerCase(),tag=match[0],closing=/^<\//.test(tag);
    if(!allowed.has(name))return ' ';
    if(closing){
      if(stack.pop()!==name)return ' ';
      if(name==='text'){
        const label=svg.slice(textStart,match.index);
        if(textStart<0||label.includes('<'))return ' ';
        labels.push(label);textStart=-1;
      }
      continue;
    }
    if(textStart>=0)return ' ';
    const attrs=Array.from(tag.slice(match[1].length+1).matchAll(/\s+([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g));
    if(attrs.some(a=>/^(?:display|visibility|opacity|style|hidden|aria-hidden|class|id|clip-path|mask)$/i.test(a[1])))return ' ';
    if(!root){
      if(name!=='svg'||!attrs.some(a=>a[1].toLowerCase()==='role'&&(a[2]??a[3]??a[4])==='img'))return ' ';
      root=true;
    }
    if(/\/\s*>$/.test(tag)){if(name==='text')return ' ';continue;}
    stack.push(name);
    if(name==='text')textStart=tags.lastIndex;
  }
  return root&&stack.length===0&&textStart===-1?' '+labels.join(' ')+' ':' ';
}
// Whisky From Japan's detail pages keep the actual record in main and place
// catalog card articles at the end. The cards must not replace the record.
type WhiskyDirectElement={name:string;start:number;bodyStart:number;bodyEnd:number;end:number;classes:string[]};
function whiskyDirectElements(html:string):WhiskyDirectElement[]|null {
  const tags=/<\/?([a-z][a-z0-9:-]*)(?=[\s/>])(?:[^>"']|"[^"]*"|'[^']*')*>/gi;
  const voids=new Set(['area','base','br','col','embed','hr','img','input','link','meta','param','source','track','wbr']);
  const stack:{name:string;start:number;bodyStart:number;classes:string[]}[]=[];
  const out:WhiskyDirectElement[]=[];
  let match:RegExpExecArray|null, end=0;
  while((match=tags.exec(html))!==null){
    const name=match[1].toLowerCase(),tag=match[0];
    if(stack.length===0&&html.slice(end,match.index).trim())return null;
    if(/^<\//.test(tag)){
      if(voids.has(name))return null;
      const opening=stack.pop();
      if(!opening||opening.name!==name)return null;
      if(stack.length===0){out.push({...opening,bodyEnd:match.index,end:tags.lastIndex});end=tags.lastIndex;}
      continue;
    }
    const classes:string[]=[];
    const attrs=tag.slice(match[1].length+1).matchAll(/\s+([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g);
    for(const attr of attrs)if(attr[1].toLowerCase()==='class')classes.push(...(attr[2]??attr[3]??attr[4]??'').split(/\s+/));
    if(voids.has(name)||/\/\s*>$/.test(tag)){
      if(stack.length===0){out.push({name,start:match.index,bodyStart:tags.lastIndex,bodyEnd:tags.lastIndex,end:tags.lastIndex,classes});end=tags.lastIndex;}
      continue;
    }
    stack.push({name,start:match.index,bodyStart:tags.lastIndex,classes});
  }
  return stack.length===0&&!html.slice(end).trim()?out:null;
}
function whiskyEnDetailBody(html:string,pathname:string):string|null {
  // Preserve only the actual source note and specification panels, not all
  // asides. Remove the same potentially private/active content as publicBody.
  const safe=html.replace(/<!--[\s\S]*?-->/g,' ').replace(/<(script|style|nav|footer|form|iframe|noscript|svg|template|textarea)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,' ');
  const canon=Array.from(safe.matchAll(/<link\s+rel="canonical"\s+href="([^"]+)"\s*\/?\s*>/gi));
  if(canon.length!==1||canon[0][1].replace(/\/+$/,'')!=='https://whisky-en.antonbase.com'+pathname.replace(/\/+$/,''))return null;
  const headers=stripGlobalHeaders(safe);if(headers.malformed)return null;
  const mains=Array.from(headers.html.matchAll(/<main\b[^>]*>([\s\S]*?)<\/main\s*>/gi));
  if(mains.length!==1||!/^<main\s+class="container site-main"\s+id="main">/.test(mains[0][0]))return null;
  const main=mains[0][1],children=whiskyDirectElements(main);if(!children||children[0]?.name!=='p'||!children[0].classes.includes('ad-disclosure'))return null;
  const whole=(body:string,e:WhiskyDirectElement)=>body.slice(e.start,e.end);
  const inner=(body:string,e:WhiskyDirectElement)=>body.slice(e.bodyStart,e.bodyEnd);
  const heading=(body:string,e:WhiskyDirectElement)=>decode(inner(body,e).replace(/<[^>]*>/g,' ')).replace(/\s+/g,' ').trim();
  const firstH2=(body:string)=>{const nodes=whiskyDirectElements(body);return nodes?.[0]?.name==='h2'?heading(body,nodes[0]):null;};
  // An aside inside primary reading content may carry necessary warnings or evidence.
  // Only the explicitly selected top-level source note/panels and known related shelf are handled separately.
  const validPrimary=(body:string)=>!/<\/?(?:article|aside)\b/i.test(body);
  const onlyKnownRelated=(body:string,tail:WhiskyDirectElement[])=>{
    if(tail.length!==1)return false;
    const e=tail[0];
    if(e.name==='p'&&e.classes.includes('empty'))return true;
    if(e.name!=='div'||!e.classes.includes('grid'))return false;
    const cards=whiskyDirectElements(inner(body,e));
    return !!cards&&cards.length>0&&cards.every(card=>card.name==='article'&&card.classes.includes('card')&&card.classes.includes('card--bottle'));
  };
  if(/^\/distillery\/[a-z0-9-]+\/?$/.test(pathname)){
    const locate=(v:string)=>children.map((e,i)=>e.name==='h2'&&heading(main,e)===v?i:-1).filter(i=>i>=0);
    const v=locate('Visiting'),d=locate('Details'),r=locate('Bottles in this database');
    if(children[1]?.name!=='h1'||children.filter(e=>e.name==='h1').length!==1||v.length!==1||d.length!==1||r.length!==1||!(v[0]<d[0]&&d[0]<r[0]))return null;
    const before=children.slice(0,r[0]),notes=before.filter(e=>e.name==='aside');
    if(notes.length!==1||!notes[0].classes.includes('source-note')||notes[0].start>=children[v[0]].start)return null;
    const tail=children.slice(r[0]+1);
    if(!onlyKnownRelated(main,tail))return null;
    const reading=before.map(e=>e===notes[0]?inner(main,e):whole(main,e)).join(' ');
    return validPrimary(reading)?reading:null;
  }
  if(/^\/whisky\/[a-z0-9-]+\/?$/.test(pathname)){
    if(children.length!==4)return null;
    const [disclosure,hero,layout,related]=children;
    if(hero.name!=='div'||!hero.classes.includes('bottle-hero')||layout.name!=='div'||!layout.classes.includes('record-layout')||related.name!=='section'||!related.classes.includes('record-related'))return null;
    const h=inner(main,hero);
    const relatedBody=inner(main,related),relatedChildren=whiskyDirectElements(relatedBody);
    if([...h.matchAll(/<h1\b[^>]*>[\s\S]*?<\/h1\s*>/gi)].length!==1||
      !relatedChildren||relatedChildren[0]?.name!=='h2'||heading(relatedBody,relatedChildren[0])!=='Same region and type'||
      !onlyKnownRelated(relatedBody,relatedChildren.slice(1)))return null;
    const body=inner(main,layout),parts=whiskyDirectElements(body);
    if(!parts||parts.length!==2||parts[0].name!=='div'||!parts[0].classes.includes('record-main')||parts[1].name!=='aside'||!parts[1].classes.includes('record-aside'))return null;
    const side=inner(body,parts[1]),panels=whiskyDirectElements(side);
    if(!panels||panels.length!==3||panels.some(e=>e.name!=='section'||!e.classes.includes('record-panel'))||
      firstH2(inner(side,panels[0]))!=='Specification'||firstH2(inner(side,panels[1]))!=='Official source'||firstH2(inner(side,panels[2]))!=='Where to buy outside Japan')return null;
    const reading=[whole(main,disclosure),h,inner(body,parts[0]),inner(side,panels[0]),inner(side,panels[1])].join(' ');
    return validPrimary(reading)?reading:null;
  }
  return null;
}
// Japanese database records nest related article cards inside their own primary
// article and render source/affiliate qualifications inside asides. Keep the
// primary record and its disclosure, not the mutable related-card shelves.
function whiskyJpDetailBody(html:string,pathname:string):string|null {
  const safe=html.replace(/<!--[\s\S]*?-->/g,' ').replace(/<(script|style|nav|footer|form|iframe|noscript|svg|template|textarea)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,' ');
  const canon=Array.from(safe.matchAll(/<link\s+rel="canonical"\s+href="([^"]+)"\s*\/?\s*>/gi));
  if(canon.length!==1||canon[0][1].replace(/\/+$/,'')!=='https://whisky-jp.antonbase.com'+pathname.replace(/\/+$/,''))return null;
  const headers=stripGlobalHeaders(safe);if(headers.malformed)return null;
  const mains=Array.from(headers.html.matchAll(/<main\b[^>]*>([\s\S]*?)<\/main\s*>/gi));
  if(mains.length!==1||!/^<main\s+class="container site-main"\s+id="main">/.test(mains[0][0]))return null;
  const main=mains[0][1],roots=whiskyDirectElements(main);
  if(!roots||roots.length!==2||roots[0].name!=='article'||!roots[0].classes.includes('whisky-detail')||roots[1].name!=='p'||!roots[1].classes.includes('back-link'))return null;
  const inner=(body:string,e:WhiskyDirectElement)=>body.slice(e.bodyStart,e.bodyEnd);
  const whole=(body:string,e:WhiskyDirectElement)=>body.slice(e.start,e.end);
  const plain=(body:string)=>decode(body.replace(/<[^>]*>/g,' ')).replace(/\s+/g,' ').trim();
  const body=inner(main,roots[0]),parts=whiskyDirectElements(body);
  // Preserve the existing privacy gate even if an excluded shelf contains a
  // sensitive marker. Never use this extraction path to override it.
  if(!parts||parts.length<3||!samplePlainBody(plain(body)))return null;
  const [hero,basic]=parts;
  if(hero.name!=='header'||!hero.classes.includes('whisky-hero')||[...inner(body,hero).matchAll(/<h1\b[^>]*>[\s\S]*?<\/h1\s*>/gi)].length!==1||
    /<\/?(?:article|aside)\b/i.test(inner(body,hero))||basic.name!=='section'||!basic.classes.includes('whisky-section'))return null;
  const b=inner(body,basic),spec=whiskyDirectElements(b);
  if(!spec||spec.length!==3||spec[0].name!=='h2'||plain(inner(b,spec[0]))!=='基本データ'||spec[1].name!=='table'||!spec[1].classes.includes('spec-table')||
    /<\/?(?:article|aside)\b/i.test(inner(b,spec[1]))||spec[2].name!=='aside'||!spec[2].classes.includes('source-note')||/<\/?(?:article|aside)\b/i.test(inner(b,spec[2])))return null;
  const aff=parts.findIndex(e=>e.name==='aside'&&e.classes.includes('affiliate-section'));
  if(aff!==2&&aff!==3)return null;
  if(aff===3){
    const g=parts[2],gh=inner(body,g),gc=whiskyDirectElements(gh);
    if(g.name!=='section'||!g.classes.includes('whisky-section')||!gc||gc[0]?.name!=='h2'||gc.slice(1).some(e=>e.name!=='p')||gc.length<3||
      !gc.at(-1)?.classes.includes('text-secondary')||!plain(inner(gh,gc.at(-1)!)).startsWith('参照:')||
      /<\/?(?:article|aside|h1)\b/i.test(gh))return null;
  }
  const ah=inner(body,parts[aff]),ac=whiskyDirectElements(ah);
  if(!ac||ac.length!==3||ac[0].name!=='h3'||ac[1].name!=='div'||!ac[1].classes.includes('affiliate-list')||ac[2].name!=='p'||!ac[2].classes.includes('affiliate-disclaimer')||!plain(inner(ah,ac[2]))||
    /<\/?(?:article|aside|h1)\b/i.test(ah))return null;
  const tails=parts.slice(aff+1);let seenCatalog=false,seenPosts=false;
  for(const e of tails){
    if(e.name!=='section'||!e.classes.includes('whisky-section'))return null;
    const eh=inner(body,e),ec=whiskyDirectElements(eh);
    if(!ec||ec[0]?.name!=='h2')return null;
    const label=plain(inner(eh,ec[0]));let shelf:WhiskyDirectElement,cardClass:string;
    if(label==='同じ地域・タイプから探す'&&!seenCatalog&&!seenPosts&&ec.length===3&&ec[1].name==='p'&&plain(inner(eh,ec[1]))==='好みの推定ではなく、地域または製品タイプが共通する登録銘柄です。'&&ec[2].name==='div'&&ec[2].classes.includes('whisky-list')){
      seenCatalog=true;shelf=ec[2];cardClass='whisky-card';
    }else if(label==='この銘柄を扱った記事'&&!seenPosts&&ec.length===2&&ec[1].name==='div'&&ec[1].classes.includes('post-list')){
      seenPosts=true;shelf=ec[1];cardClass='post-card';
    }else return null;
    const cards=whiskyDirectElements(inner(eh,shelf));
    if(!cards?.length||cards.some(c=>c.name!=='article'||!c.classes.includes(cardClass)||/<\/?(?:aside|article|h1)\b/i.test(inner(inner(eh,shelf),c))))return null;
  }
  return parts.slice(0,aff+1).map(e=>whole(body,e)).join(' ');
}



// This exact Next renderer emits ordinary quoted attributes. Identify every
// relevant semantic token before trusting one canonical link or facts block.
// Reject ambiguous encodings rather than treating a second variant as absent.
function libraryMarkupProof(html:string,canonical:string):boolean {
  const markup=html.replace(/<!--[\s\S]*?-->/g,' ').replace(/<(script|style|iframe|noscript|template|textarea)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,' ');
  const tags=/<([a-z][a-z0-9:-]*)(?=[\s/>])(?:[^>"']|"[^"]*"|'[^']*')*>/gi;
  const counts={link:0,dl:0};
  let canonicalCount=0,factsCount=0;
  for(const match of markup.matchAll(tags)){
    const name=match[1].toLowerCase(),raw=match[0];
    if(name==='link'||name==='dl')counts[name]++;
    // Parse every element that can carry the facts class, including a
    // mistaken element type. Do not match attribute-looking quoted text.
    const opening=raw.slice(match[1].length+1,-1);
    const attrs=/\s+([^\s"'<>/=&]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>\x60]+)))?/gy;
    const found=new Map<string,{value:string;quoted:boolean}>();
    let at=0;
    while(opening.slice(at).trim()!==''&&opening.slice(at).trim()!=='/'){
      attrs.lastIndex=at;
      const a=attrs.exec(opening);if(!a)return false;
      const key=a[1].toLowerCase();if(found.has(key))return false;
      found.set(key,{value:a[2]??a[3]??a[4]??'',quoted:a[2]!==undefined||a[3]!==undefined});
      at=attrs.lastIndex;
    }
    const cls=found.get('class');
    // Entity references and unquoted class syntax are not part of this
    // renderer's known class contract; the token may disguise a second
    // metadata boundary. Reject instead of normalizing arbitrary markup.
    if(cls&&(!cls.quoted||cls.value.includes('&')))return false;
    if(cls?.value.split(/[\t\n\f\r ]+/).some(v=>v.toLowerCase()==='library-book-facts')){
      factsCount++;
      if(raw!=='<dl class="library-book-facts">')return false;
    }
    if(name==='link'){
      const rel=found.get('rel');
      if(rel&&(!rel.quoted||rel.value.includes('&')))return false;
      if(rel?.value.split(/[\t\n\f\r ]+/).some(v=>v.toLowerCase()==='canonical')){
        canonicalCount++;
        if(!/^<link\s+rel="canonical"\s+href="[^"]+"\s*\/?\s*>$/.test(raw)||found.get('href')?.value!==canonical)return false;
      }
    }
  }
  // Malformed opening tags must not disappear from the semantic count.
  return counts.link===(markup.match(/<link(?=[\s/>])/gi)?.length??0)&&counts.dl===(markup.match(/<dl(?=[\s/>])/gi)?.length??0)&&canonicalCount===1&&factsCount===1;
}

function libraryDossierReadingBody(html:string,pathname:string):string|null {
  const safe=html.replace(/<!--[\s\S]*?-->/g,' ').replace(/<(script|style|nav|footer|aside|form|iframe|noscript|svg|template|textarea)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,' ');
  if(!/^\/library\/[a-z0-9-]+\/$/.test(pathname)||!libraryMarkupProof(html,'https://books.antonbase.com'+pathname))return null;
  const headers=stripGlobalHeaders(safe);if(headers.malformed)return null;
  const articles=topLevelArticleBodies(headers.html);
  const mains=Array.from(headers.html.matchAll(/<main\b[^>]*>([\s\S]*?)<\/main\s*>/gi));
  if(articles.malformed||articles.bodies.length!==1||mains.length!==1)return null;
  const root=articles.ranges[0], article=articles.bodies[0];
  const whole=headers.html.slice(root.start,root.end), outer=whiskyDirectElements(whole);
  const cls=(e:WhiskyDirectElement|undefined,name:string,c:string[])=>!!e&&e.name===name&&e.classes.length===c.length&&c.every(x=>e.classes.includes(x));
  if(!outer||outer.length!==1||!cls(outer[0],'article',['library-shell','reading-interior','library-article'])||mains[0][1].trim()!==whole)return null;
  const parts=whiskyDirectElements(article);if(!parts||parts.length!==2||[...article.matchAll(/<h1\b[^>]*>/gi)].length!==1||!cls(parts[0],'header',['library-hero','library-book-hero'])||!cls(parts[1],'div',['library-reading-layout']))return null;
  const inner=(s:string,e:WhiskyDirectElement)=>s.slice(e.bodyStart,e.bodyEnd);
  const hero=inner(article,parts[0]),headParts=whiskyDirectElements(hero);
  if(!headParts||headParts.length!==3||!cls(headParts[0],'div',['library-book-jacket'])||!cls(headParts[1],'div',['library-book-heading'])||!cls(headParts[2],'div',['library-book-intro']))return null;
  const heading=inner(hero,headParts[1]), headingParts=whiskyDirectElements(heading);
  if(!headingParts||headingParts.length!==7||!cls(headingParts[0],'span',['reading-interior-kicker'])||headingParts[1].name!=='h1'||!cls(headingParts[2],'p',['library-hero-subtitle'])||
     !cls(headingParts[3],'p',['library-book-byline'])||!cls(headingParts[4],'dl',['library-book-facts'])||!cls(headingParts[5],'div',['library-card-actions','library-book-actions'])||!cls(headingParts[6],'small',['library-book-disclaimer']))return null;
  const facts=headingParts[4], metadata=inner(heading,facts),rows=whiskyDirectElements(metadata);
  const labels=['参照した版',null,'原題'];
  if(heading.slice(facts.start,facts.bodyStart)!=='<dl class="library-book-facts">')return null;
  if(!rows||rows.length<2||rows.length>3||rows.some((row,i)=>{
    if(row.name!=='div'||metadata.slice(row.start,row.bodyStart)!=='<div>')return true;
    const rowHTML=inner(metadata,row),cells=whiskyDirectElements(rowHTML);
    if(!cells||cells.length!==2||cells[0].name!=='dt'||cells[1].name!=='dd'||rowHTML.slice(cells[0].start,cells[0].bodyStart)!=='<dt>'||rowHTML.slice(cells[1].start,cells[1].bodyStart)!=='<dd>')return true;
    const rawLabel=inner(rowHTML,cells[0]),label=decode(rawLabel).trim(),value=inner(rowHTML,cells[1]);
    return (i===1?label!=='ISBN'&&label!=='代表巻ISBN':label!==labels[i])||/[<]/.test(rawLabel)||/</.test(value)||!decode(value).trim()||decode(value).length>512;
  }))return null;
  // The metadata shape must exist unchanged in the raw HTML too; the usual
  // sanitization must not silently hide unexpected nested material here.
  const original=[...html.matchAll(/<dl class="library-book-facts">[\s\S]*?<\/dl\s*>/gi)];
  if(original.length!==1||original[0][0]!==heading.slice(facts.start,facts.end))return null;
  const layout=inner(article,parts[1]),layoutParts=whiskyDirectElements(layout);
  if(!layoutParts||layoutParts.length!==1||!cls(layoutParts[0],'div',['library-reading-body'])||!/<h2\b/i.test(layout))return null;
  // Omit the whole bibliographic metadata element, uniformly irrespective of
  // its values, never modify editorial prose, title, links or citations.
  const offset=parts[0].bodyStart+headParts[1].bodyStart;
  return article.slice(0,offset+facts.start)+' '+article.slice(offset+facts.end);
}


// Omiyage moves from historical all-header removal to the current hero-inclusive
// article text. The marker may be issued only when this exact real site layout
// is witnessed; preserve the existing extracted bytes (including disclosures).
// The shared canonical parser also exposes its already validated tree to an
// optional narrowing predicate. An article marker must not attest bytes after
// the generic sanitizer silently erases an unexpected reader-visible panel.
type OmiyageTree = import('parse5').DefaultTreeAdapterMap;
function omiyageKnownArticleTree(document:OmiyageTree['document']):boolean {
  type N=OmiyageTree['node'];type E=OmiyageTree['element'];
  const isElement=(n:N):n is E=>'tagName' in n;
  const children=(n:N):N[]=>'childNodes' in n?n.childNodes:[];
  const elements=(n:N):E[]=>children(n).filter(isElement);
  const collect=(n:N):E[]=>{
    const out:E[]=[],stack:N[]=[n];
    while(stack.length){const t=stack.pop()!;if(isElement(t))out.push(t);stack.push(...children(t));}
    return out;
  };
  const attr=(e:E,name:string)=>e.attrs.find(a=>a.name===name&&!a.namespace)?.value;
  const classIs=(e:E,value:string)=>attr(e,'class')===value;
  const text=(n:N):string=>'value' in n&&n.nodeName==='#text'?String(n.value):children(n).map(text).join('');
  const normalized=(n:N)=>text(n).replace(/\s+/g,' ').trim();
  const ordinaryLeaf=(e:E,attrs:string[])=>e.namespaceURI==='http://www.w3.org/1999/xhtml'&&
    e.attrs.length===attrs.length&&e.attrs.every(a=>!a.namespace&&attrs.includes(a.name))&&
    !elements(e).length;
  const all=collect(document),mains=all.filter(e=>e.tagName==='main'),articles=all.filter(e=>e.tagName==='article');
  if(mains.length!==1||articles.length!==1||attr(mains[0],'id')!=='main'||articles[0].parentNode!==mains[0])return false;
  const article=articles[0],parts=elements(article),hero=parts[0];
  if(parts.length!==2||!hero||hero.tagName!=='header'||!classIs(hero,'article-hero'))return false;
  const first=elements(hero)[0];
  if(!first||first.tagName!=='div'||!classIs(first,'container container--narrow'))return false;
  const headParts=elements(first),crumb=headParts[0],heading=headParts[1],byline=headParts[2];
  if(!crumb||!heading||!byline||crumb.tagName!=='nav'||!classIs(crumb,'breadcrumb')||
    attr(crumb,'aria-label')!=='Breadcrumb'||crumb.attrs.length!==2||
    heading.tagName!=='h1'||!classIs(heading,'article-hero__title')||
    byline.tagName!=='div'||!classIs(byline,'byline'))return false;
  const erased=new Set(['script','style','nav','footer','aside','form','iframe','noscript','svg','template','textarea']);
  const erasedNodes=collect(article).filter(e=>erased.has(e.tagName));
  if(erasedNodes.length!==1||erasedNodes[0]!==crumb)return false;
  // BlogPost.astro's only excluded article child is the exact breadcrumb:
  // Home / [optional category /] title (same as the visible H1/byline).
  // Never ignore arbitrary extra text or reader instructions in that nav.
  if(children(crumb).some(n=>n.nodeName==='#text'&&normalized(n)!==''))return false;
  const items=elements(crumb),category=items.length===5;
  if(items.length!==3&&!category)return false;
  const home=items[0],slash=items[1],title=items.at(-1)!;
  const ordinarySpan=(e:E,v:string)=>e.tagName==='span'&&ordinaryLeaf(e,[])&&normalized(e)===v;
  if(home.tagName!=='a'||!ordinaryLeaf(home,['href'])||attr(home,'href')!=='/'||normalized(home)!=='Home'||
    !ordinarySpan(slash,'/')||!normalized(heading)||!ordinarySpan(title,normalized(heading)))return false;
  if(category){
    const cat=items[2],divider=items[3],label=normalized(cat);
    if(cat.tagName!=='a'||!ordinaryLeaf(cat,['href'])||!/^\/blog\/category\/[a-z0-9-]+\/$/.test(attr(cat,'href')??'')||
      !label||!ordinarySpan(divider,'/')||!normalized(byline).endsWith(' · Filed in '+label))return false;
  }
  return true;
}
function omiyageReadingBody(html:string,clean:string,pathname:string):string|null {
  if(!/^\/blog\/\d{4}-\d{2}-\d{2}-[a-z0-9-]+\/$/.test(pathname)||
      !exactScopeCanonical(html,'https://omiyage.antonbase.com'+pathname,omiyageKnownArticleTree))return null;
  // Unknown nested reading panels must not disappear in the ordinary
  // sanitizer and still be treated as this proven layout.
  const rawMarkup=html.replace(/<!--[\s\S]*?-->/g,' ').replace(/<(script|style|iframe|noscript|template|textarea)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,' ');
  const original=topLevelArticleBodies(rawMarkup);
  if(original.malformed||original.bodies.length!==1||/<aside\b/i.test(original.bodies[0])||
    [...original.bodies[0].matchAll(/<h1\b/gi)].length!==1)return null;
  const mains=Array.from(clean.matchAll(/<main\b[^>]*>([\s\S]*?)<\/main\s*>/gi));
  const articles=topLevelArticleBodies(clean);
  if(articles.malformed||articles.bodies.length!==1||mains.length!==1||!/^<main id="main">/.test(mains[0][0]))return null;
  const range=articles.ranges[0],article=articles.bodies[0],whole=clean.slice(range.start,range.end);
  if(mains[0][1].trim()!==whole||!whole.startsWith('<article>')||/<article\b/i.test(article))return null;
  const open=(body:string,e:WhiskyDirectElement)=>body.slice(e.start,e.bodyStart);
  const inner=(body:string,e:WhiskyDirectElement)=>body.slice(e.bodyStart,e.bodyEnd);
  const parts=whiskyDirectElements(article);
  if(!parts||parts.length!==2||open(article,parts[0])!=='<header class="article-hero">'||
      open(article,parts[1])!=='<div class="section section--tight">')return null;
  const hero=inner(article,parts[0]),section=inner(article,parts[1]);
  const headings=[...hero.matchAll(/<h1 class="article-hero__title">([\s\S]*?)<\/h1\s*>/g)];
  if(headings.length!==1||[...article.matchAll(/<h1\b/gi)].length!==1||!decode(headings[0][1].replace(/<[^>]*>/g,' ')).trim())return null;
  const layout=whiskyDirectElements(section);
  if(!layout||layout.length!==1||open(section,layout[0])!=='<div class="container container--narrow article-body">')return null;
  const body=inner(section,layout[0]),bodyParts=whiskyDirectElements(body);
  if(!bodyParts||!/<p\b/i.test(body)||!/<h2\b/i.test(body))return null;
  const disclosures=bodyParts.filter(e=>open(body,e)==='<div class="disclosure">');
  if(disclosures.length!==1||decode(inner(body,disclosures[0]).replace(/<[^>]*>/g,' ')).replace(/\s+/g,' ').trim()!==
      'This page may contain affiliate links. If OMIYAGE can earn a commission from a link, the link is treated as sponsored and the purchase does not cost you more. A commercial link does not mean OMIYAGE personally bought, tested, or endorses the product unless the article explicitly documents that experience.')return null;
  // A known complete DOM must yield exactly the current generic legacy bytes.
  // Do not claim the marker on malformed or quoted angle-bracket tag leakage.
  const plain=otonaVisibleText(article);
  if(plain===null||plain!==article.replace(/<[^>]*>/g,' '))return null;
  return article;
}

// The three witnessed QualificationWiki Docusaurus detail routes use a
// case-sensitive canonical and a complete DocItem. Preserve the actual
// viewer-visible QuickFacts panel (including its category band) and article
// in publication order. The site-generated related shelf is not the article.
// All selection comes from the one strict canonical parser's actual DOM/spans.
function qualificationReadingSample(html:string,pathname:string,policy:ClefSamplePolicy):BodySample|null {
  let sample:BodySample|null=null;
  const canonical='https://shikaku.antonbase.com'+pathname.replace(/\/+$/,'')+'/';
  const tag=(n:any)=>n?.tagName;
  const attrs=(n:any)=>n?.attrs??[];
  const attr=(n:any,k:string)=>attrs(n).find((a:any)=>a.name===k&&!a.namespace)?.value;
  const cls=(n:any)=>attr(n,'class')??'';
  const text=(n:any):string=>n?.nodeName==='#text'?n.value??'':(n?.childNodes??[]).map((c:any)=>text(c)).join(' ');
  const normalized=(n:any)=>text(n).replace(/\s+/g,' ').trim();
  const elements=(n:any):any[]=>(n?.childNodes??[]).filter((c:any)=>typeof tag(c)==='string');
  const direct=(n:any):any[]|null=>(n?.childNodes??[]).some((c:any)=>typeof tag(c)!=='string'&&(c.nodeName!=='#text'||c.value.trim()))?null:elements(n);
  const noElements=(n:any)=>!!n&&elements(n).length===0&&(n.childNodes??[]).every((c:any)=>c.nodeName==='#text');
  const onlyAttrs=(n:any,expected:Record<string,string>)=>!!n&&attrs(n).length===Object.keys(expected).length&&Object.entries(expected).every(([k,v])=>attr(n,k)===v);
  const is=(n:any,name:string,attributes?:Record<string,string>)=>tag(n)===name&&n.namespaceURI==='http://www.w3.org/1999/xhtml'&&(!attributes||onlyAttrs(n,attributes));
  const walk=(root:any):any[]=>{
    const found:any[]=[],stack=[root];
    while(stack.length){const n=stack.pop();if(!n)continue;found.push(n);stack.push(...(n.childNodes??[]));}
    return found;
  };
  const loc=(n:any)=>{
    const l=n?.sourceCodeLocation;
    if(!l?.startTag||!l.endTag||!Number.isSafeInteger(l.startOffset)||!Number.isSafeInteger(l.endOffset)||
      l.startOffset<0||l.endOffset>html.length||l.startOffset!==l.startTag.startOffset||
      l.endOffset!==l.endTag.endOffset||l.startTag.endOffset>l.endTag.startOffset)return null;
    return l;
  };
  const raw=(n:any)=>{const l=loc(n);return l?html.slice(l.startOffset,l.endOffset):null;};
  const isOne=(n:any,name:string,attributes:Record<string,string>,childName:string)=>{
    const ch=direct(n);return is(n,name,attributes)&&ch?.length===1&&is(ch[0],childName)?ch[0]:null;
  };
  const validHttps=(v:unknown)=>{
    if(typeof v!=='string'||!v.startsWith('https://'))return false;
    try{const u=new URL(v);return u.protocol==='https:'&&!u.username&&!u.password;}catch{return false;}
  };
  const knownBreadcrumb=(n:any)=>{
    const ul=isOne(n,'nav',{'class':'theme-doc-breadcrumbs breadcrumbsContainer_Z_bl','aria-label':'パンくずリストのナビゲーション'},'ul');
    const list=direct(ul);
    if(!ul||!onlyAttrs(ul,{class:'breadcrumbs'})||!list||list.length<3||list.length>8)return false;
    return list.every((li,i)=>{
      const child=direct(li);if(!is(li,'li',{class:i===list.length-1?'breadcrumbs__item breadcrumbs__item--active':'breadcrumbs__item'})||child?.length!==1)return false;
      const item=child[0];
      if(i===0){
        const svg=direct(item);
        return is(item,'a',{'aria-label':'ホームページ',class:'breadcrumbs__link',href:'/'})&&svg?.length===1&&tag(svg[0])==='svg'&&normalized(svg[0])==='';
      }
      if(is(item,'span',{class:'breadcrumbs__link'}))return noElements(item)&&!!normalized(item);
      const ch=direct(item),href=attr(item,'href');
      return is(item,'a')&&attrs(item).length===2&&cls(item)==='breadcrumbs__link'&&typeof href==='string'&&href.startsWith('/docs/')&&
        ch?.length===1&&is(ch[0],'span',{})&&noElements(ch[0])&&!!normalized(ch[0]);
    });
  };
  const knownFooter=(n:any)=>{
    const row=isOne(n,'footer',{class:'theme-doc-footer docusaurus-mt-lg'},'div'),cs=direct(row);
    if(!row||!onlyAttrs(row,{class:'row margin-top--sm theme-doc-footer-edit-meta-row'})||cs?.length!==2||
      !is(cs[0],'div',{class:'col noPrint_WFHX'})||!is(cs[1],'div',{class:'col lastUpdated_JAkA'}))return false;
    const one=direct(cs[0]),two=direct(cs[1]);if(one?.length!==1||two?.length!==1)return false;
    const edit=one[0],update=two[0],svg=elements(edit),bold=elements(update);
    const expected='https://github.com/nomuonji/shikaku-wiki/tree/main'+pathname.replace(/\/+$/,'')+'.md';
    if(!is(edit,'a',{href:expected,target:'_blank',rel:'noopener noreferrer',class:'theme-edit-this-page'})||
      svg.length!==1||tag(svg[0])!=='svg'||normalized(edit)!=='このページを編集'||
      !is(update,'span',{class:'theme-last-updated'})||bold.length!==1||!is(bold[0],'b',{}))return false;
    const when=direct(bold[0]);
    return when?.length===1&&is(when[0],'time')&&attrs(when[0]).length===2&&attr(when[0],'itemprop')==='dateModified'&&
      Number.isFinite(Date.parse(attr(when[0],'datetime')??''))&&noElements(when[0])&&
      /^\d{4}年\d{1,2}月\d{1,2}日$/.test(normalized(when[0]))&&normalized(update)===normalized(when[0])+' に 最終更新';
  };
  // The additional exact legal-document route emits the same QuickFacts
  // structure with its own witnessed category band and compare link.
  const legalQuickFacts=canonical==='https://shikaku.antonbase.com/docs/legal-accounting/Legal/shigyou/shihou-shoshi/';
  const identity=qualificationDocIdentity(canonical);
  if(!identity)return null;
  // Four historical exact cases retain their original rendering conditions;
  // other routes must prove the current fixed ancestor and exact doc id.
  const legacyAncestry=legalQuickFacts||[
    'business/Finance/bunseki/google-analytics-individual-qualification-gaiq',
    'business/Finance/fudousan/fp-ginoushi-3kyuu-2kyuu-1kyuu',
    'business/Finance/fudousan/takuchi-tatemono-torihikishi-takkenshi',
  ].includes(identity.docId);
  const {category,label:categoryLabel,code:categoryCode,english:categoryEnglish}=identity;
  // Actual Illustrator/LinuC/SC/color fixtures contain strong-label nested
  // lists under a markdown-level ul between section headings; AP also emits
  // a plain-label nested ul one level deeper. Match those concrete ancestor
  // and sibling structures, not an arbitrary empty comment or trailing list.
  const witnessedSectionList=(p:any,plain:boolean):boolean=>{
    const listItems=(n:any)=>{
      const li=direct(n);
      return is(n,'ul',{})&&li&&li.length>=2&&li.every(x=>is(x,'li',{class:''}));
    };
    const ul=p?.parentNode;
    if(!listItems(ul))return false;
    let top=ul;
    if(plain){
      const outer=ul.parentNode,cs=outer?.childNodes;
      if(!is(outer,'li',{class:''})||cs?.length!==4||!is(cs[0],'strong',{})||!noElements(cs[0])||
         !normalized(cs[0])||cs[1].nodeName!=='#text'||cs[1].value!=='\n'||
         cs[2]!==ul||cs[3].nodeName!=='#text'||cs[3].value!=='\n')return false;
      top=outer.parentNode;
      if(!listItems(top))return false;
    }
    const markdown=top.parentNode;
    if(!is(markdown,'div',{class:'theme-doc-markdown markdown'}))return false;
    const body=direct(markdown),i=body?.indexOf(top)??-1;
    return !!body&&i>1&&is(body[i-1],'h2')&&is(body[i+1],'h2');
  };
  // Exact source token and visible list structure only, never arbitrary comments.
  const emptyReactListSeparator=(n:any):boolean=>{
    const p=n?.parentNode,l=n?.sourceCodeLocation,cs=p?.childNodes;
    return !legacyAncestry&&n.nodeName==='#comment'&&n.data===' '&&
      !!l&&Number.isSafeInteger(l.startOffset)&&Number.isSafeInteger(l.endOffset)&&
      html.slice(l.startOffset,l.endOffset)==='<!-- -->'&&is(p,'li',{class:''})&&
      ((witnessedSectionList(p,false)&&cs?.length===6&&cs[2]===n&&is(cs[0],'strong',{})&&noElements(cs[0])&&!!normalized(cs[0])&&
       cs[1].nodeName==='#text'&&!!cs[1].value.trim()&&cs[3].nodeName==='#text'&&cs[3].value==='\n'&&
       is(cs[4],'ul',{})&&cs[5].nodeName==='#text'&&cs[5].value==='\n')||
       (witnessedSectionList(p,true)&&cs?.length===5&&cs[1]===n&&
       cs[0].nodeName==='#text'&&!!cs[0].value.trim()&&cs[2].nodeName==='#text'&&cs[2].value==='\n'&&
       is(cs[3],'ul',{})&&cs[4].nodeName==='#text'&&cs[4].value==='\n'));
  };
  const witnessedVisibleAncestry=(article:any):boolean=>{
    // Witness the renderer's actual fixed wrappers; do not permit unknown
    // display classes, inline style, hidden, inert or aria-hidden ancestors.
    const expected:[string,Record<string,string>][]=[
      ['article',{}],['div',{class:'docItemContainer_Djhp'}],['div',{class:'col docItemCol_VOVn'}],['div',{class:'row'}],
      ['div',{class:'container padding-top--md padding-bottom--lg'}],['main',{class:'docMainContainer_TBSr'}],
      ['div',{class:'docRoot_UBD9'}],['div',{class:'docsWrapper_hBAB'}],
      ['div',{id:'__docusaurus_skipToContent_fallback',class:'theme-layout-main main-wrapper mainWrapper_z2l0'}],
      ['div',{id:'__docusaurus'}],['body',{class:'navigation-with-keyboard'}],
      ['html',{lang:'ja',dir:'ltr',class:'docs-wrapper plugin-docs plugin-id-default docs-version-current docs-doc-page docs-doc-id-'+identity.docId,'data-has-hydrated':'false'}],
    ];
    let n=article;
    for(const [name,attributes] of expected){if(!is(n,name,attributes))return false;n=n.parentNode;}
    return n?.nodeName==='#document';
  };
  const knownQuickFacts=(n:any)=>{
    if(!is(n,'aside',{class:'panel_axOf','data-category':category,'aria-label':'資格の要点'}))return false;
    const p=direct(n);if(p?.length!==4)return false;
    if(!is(p[0],'div',{class:'visualBand_S2Bk','aria-hidden':'true'})||!is(p[1],'div',{class:'top_sQ6d'})||
      !is(p[2],'dl',{class:'facts_WDqq'})||!is(p[3],'p',{class:'note_yhia'})||!noElements(p[3])||
      normalized(p[3])!=='表示値は記事の構造化メタを優先し、未定義項目のみ本文から補助抽出しています。受験前は公式情報を確認してください。')return false;
    const band=direct(p[0]);if(band?.length!==3||!is(band[0],'div',{class:'visualMark_z_jH'})||
      !is(band[1],'div',{class:'visualLines_on7U'})||!is(band[2],'span',{class:'visualCategory_OWns'})||!noElements(band[2])||normalized(band[2])!==categoryLabel)return false;
    const logo=direct(band[0]),lines=direct(band[1]);
    if(logo?.length!==2||!is(logo[0],'span',{})||!is(logo[1],'small',{})||!noElements(logo[0])||!noElements(logo[1])||
      normalized(logo[0])!==categoryCode||normalized(logo[1])!==categoryEnglish||lines?.length!==3||lines.some(x=>!is(x,'i',{})||normalized(x)||!noElements(x)))return false;
    const top=direct(p[1]);if(top?.length!==2||!is(top[0],'div',{})||!is(top[1],'div',{class:'actions_uMBr'}))return false;
    const titles=direct(top[0]),actions=direct(top[1]);
    if(titles?.length!==2||!is(titles[0],'span',{class:'kicker_vkYf'})||!is(titles[1],'strong',{})||
      !noElements(titles[0])||!noElements(titles[1])||normalized(titles[0])!=='AT A GLANCE'||normalized(titles[1])!=='資格の要点'||
      actions?.length!==2||!is(actions[0],'a',{href:'/explore/?category='+encodeURIComponent(categoryLabel)})||
      !is(actions[1],'a')||attrs(actions[1]).length!==3||!validHttps(attr(actions[1],'href'))||attr(actions[1],'target')!=='_blank'||attr(actions[1],'rel')!=='noopener noreferrer'||
      !noElements(actions[0])||!noElements(actions[1])||normalized(actions[0])!=='同じ分野を比較'||normalized(actions[1])!=='公式情報 ↗')return false;
    const facts=direct(p[2]);if(!facts||facts.length<1||facts.length>5)return false;
    const labels=['区分','難易度','勉強時間','試験方式','制度確認'];let prior=-1;
    for(const row of facts){
      const pair=direct(row);if(pair?.length!==2||!is(pair[0],'dt',{})||!is(pair[1],'dd',{})||!noElements(pair[0])||!noElements(pair[1])||!normalized(pair[1]))return false;
      const id=labels.indexOf(normalized(pair[0]));if(id<0||id<=prior||!is(row,'div',id===4?{class:'fresh_qpcM'}:{}))return false;
      if(id===4&&!/^\d{4}-\d{2}-\d{2}$/.test(normalized(pair[1])))return false;
      prior=id;
    }
    return true;
  };
  const knownShelf=(n:any)=>{
    if(!is(n,'section',{class:'section_SGtX','aria-labelledby':'related-qualifications'}))return false;
    const p=direct(n);if(p?.length!==2||!is(p[0],'div',{class:'headingRow_D2Ho'})||!is(p[1],'div',{class:'grid_VHM9'}))return false;
    const h=direct(p[0]);if(h?.length!==2||!is(h[0],'div',{})||!is(h[1],'a',{class:'exploreLink_e6wu',href:'/explore/'})||normalized(h[1])!=='条件から探す →')return false;
    const arrow=elements(h[1]),titles=direct(h[0]);
    if(arrow.length!==1||!is(arrow[0],'span',{'aria-hidden':'true'})||!noElements(arrow[0])||normalized(arrow[0])!=='→'||
      titles?.length!==2||!is(titles[0],'span',{class:'kicker_o8ZR'})||normalized(titles[0])!=='NEXT OPTIONS'||!noElements(titles[0])||
      !is(titles[1],'h2',{class:'anchor anchorTargetStickyNavbar_Vzrq',id:'related-qualifications'})||normalized(titles[1])!=='この資格とあわせて見る ​')return false;
    const headingLink=elements(titles[1]);if(headingLink.length!==1||!is(headingLink[0],'a',{href:'#related-qualifications',class:'hash-link','aria-label':'この資格とあわせて見る への直接リンク',title:'この資格とあわせて見る への直接リンク',translate:'no'})||!noElements(headingLink[0])||normalized(headingLink[0])!=='​')return false;
    const cards=direct(p[1]),seen=new Set<string>();if(!cards?.length||cards.length>4)return false;
    for(const card of cards){
      const href=attr(card,'href');
      if(!is(card,'a')||attrs(card).length!==2||cls(card)!=='card__TMI'||typeof href!=='string'||!/^\/docs\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\/?$/.test(href)||href.replace(/\/+$/,'')===pathname.replace(/\/+$/,'')||seen.has(href.replace(/\/+$/,'')))return false;
      seen.add(href.replace(/\/+$/,''));
      const c=direct(card);if(c?.length!==4||!is(c[0],'span',{class:'category_Hnk0'})||!is(c[1],'strong',{})||!is(c[2],'dl',{})||!is(c[3],'span',{class:'arrow_rHJp','aria-hidden':'true'})||
        !noElements(c[0])||!noElements(c[1])||!noElements(c[3])||!normalized(c[0])||!normalized(c[1])||normalized(c[3])!=='→')return false;
      const facts=direct(c[2]);if(facts?.length!==2||facts.some((row,i)=>{
        const pair=direct(row);
        return !is(row,'div',{})||pair?.length!==2||!is(pair[0],'dt',{})||!is(pair[1],'dd',{})||!noElements(pair[0])||!noElements(pair[1])||normalized(pair[0])!==['難易度','勉強時間'][i]||!normalized(pair[1]);
      }))return false;
    }
    return true;
  };
  const primaryAllowed=new Set(['header','h1','h2','h3','h4','h5','h6','p','ol','ul','li','table','thead','tbody','tfoot','tr','th','td','strong','em','a','code','pre','blockquote','br','hr','del','sub','sup']);
  const articleDirectAllowed=new Set(['h2','h3','h4','h5','h6','p','ol','ul','table','pre','blockquote','hr']);
  const primarySafe=(n:any)=>{
    for(const child of walk(n)){
      if(child.nodeName==='#text'||emptyReactListSeparator(child))continue;
      if(!primaryAllowed.has(tag(child))||child.namespaceURI!=='http://www.w3.org/1999/xhtml')return false;
      // Restrict observed heading/list/anchor classes and disallow unknown
      // widgets, hidden text, executable markup and attribute tag boundaries.
      for(const a of attrs(child)){
        // Docusaurus Markdown right-alignment produces this exact inline
        // style on table cells. Only permit literal alignment on cells in an
        // actual table row; all other inline CSS and markup stay rejected.
        const row=child.parentNode,group=row?.parentNode;
        const inTable=is(row,'tr')&&(is(group,'table')||
          (['thead','tbody','tfoot'].includes(tag(group))&&is(group?.parentNode,'table')));
        if(!a.namespace&&a.name==='style'&&['td','th'].includes(tag(child))&&a.value==='text-align:right'&&inTable)continue;
        if(a.namespace||!['class','id','href','target','rel','aria-label','title','translate','colspan','rowspan'].includes(a.name))return false;
        if(a.name==='class'&&a.value!==''&&!(is(child,'a')&&a.value==='hash-link')&&
          !(/^h[2-6]$/.test(tag(child))&&a.value==='anchor anchorTargetStickyNavbar_Vzrq'))return false;
        if(a.name==='href'&&(!is(child,'a')||!(a.value.startsWith('#')||a.value.startsWith('/')&&!a.value.startsWith('//')||validHttps(a.value))))return false;
      }
    }
    return true;
  };
  const plain=(markup:string)=>decode(markup.replace(/<[^>]*>/g,' '));
  const verified=exactQualificationCanonical(html,canonical,document=>{
    const nodes=walk(document);
    // Honor actual DOM metadata, including quoted/encoded attribute variants.
    if(nodes.some(n=>tag(n)==='meta'&&['robots','googlebot'].includes((attr(n,'name')??'').trim().toLowerCase())&&
      (attr(n,'content')??'').toLowerCase().split(/[\s,;]+/).some((x:string)=>x==='noindex'||x==='none')))return false;
    const articles=nodes.filter(n=>tag(n)==='article'),mains=nodes.filter(n=>tag(n)==='main');
    if(articles.length!==1||mains.length!==1||!walk(mains[0]).includes(articles[0]))return false;
    const article=articles[0],parts=direct(article);if(!is(article,'article',{})||parts?.length!==4||!knownBreadcrumb(parts[0])||!knownFooter(parts[3]))return false;
    if(!legacyAncestry&&!witnessedVisibleAncestry(article))return false;
    const toc=parts[1],markdown=parts[2],button=direct(toc);
    if(!is(toc,'div',{class:'tocCollapsible_ETCw theme-doc-toc-mobile tocMobile_ITEo'})||
      button?.length!==1||!is(button[0],'button',{type:'button',class:'clean-btn tocCollapsibleButton_TO0P'})||!noElements(button[0])||normalized(button[0])!=='このページの見出し'||
      !is(markdown,'div',{class:'theme-doc-markdown markdown'}))return false;
    const body=direct(markdown);if(!body||body.length<5||!knownQuickFacts(body[0])||!is(body[1],'header',{})||!knownShelf(body.at(-1)))return false;
    const headings=direct(body[1]);if(headings?.length!==1||!is(headings[0],'h1',{})||!noElements(headings[0])||!normalized(headings[0])||
      walk(article).filter(n=>tag(n)==='h1').length!==1||!body.slice(2,-1).some(n=>tag(n)==='h2')||!body.slice(2,-1).some(n=>tag(n)==='p')||
      !primarySafe(body[1])||body.slice(2,-1).some(n=>!articleDirectAllowed.has(tag(n))||!primarySafe(n)))return false;
    if(nodes.filter(n=>attr(n,'id')==='related-qualifications').length!==1||nodes.filter(n=>(attr(n,'aria-labelledby')??'').split(/\s+/).includes('related-qualifications')).length!==1||
      nodes.filter(n=>attr(n,'href')==='#related-qualifications').length!==1)return false;
    // The exact source slices, not a fabricated replacement HTML document,
    // retain every visible QuickFacts value, warning, H1 and article paragraph.
    // The previous generic path removed all asides; avoid that data loss.
    const shelf=body.at(-1),ml=loc(markdown),sl=loc(shelf),tl=loc(toc);
    const shelfRaw=raw(shelf),tocRaw=raw(toc);
    if(!ml||!sl||!tl||!shelfRaw||!tocRaw||sl.startOffset<ml.startTag.endOffset||sl.endOffset>ml.endTag.startOffset||
      html.indexOf(shelfRaw)!==sl.startOffset||html.indexOf(shelfRaw,sl.startOffset+1)!==-1||
      html.slice(sl.endOffset,ml.endTag.startOffset).trim()!=='')return false;
    // Raw-token projection below is only valid when selected attribute tag
    // boundaries are literal; reject unknown comments/angle syntax instead
    // of making a regex extract potentially displaced attributes as prose.
    for(const n of [...walk(toc),...walk(markdown)]){
      if(n.nodeName==='#text'||emptyReactListSeparator(n))continue;
      const st=n.sourceCodeLocation?.startTag;
      if(!st||/[<>]/.test(html.slice(st.startOffset+1,st.endOffset-1)))return false;
    }
    const complete=tocRaw+' '+html.slice(ml.startTag.endOffset,ml.endTag.startOffset);
    if(!samplePlainBody(plain(complete)))return false; // existing privacy/minimum gate before shelf removal
    const selected=tocRaw+' '+html.slice(ml.startTag.endOffset,sl.startOffset);
    sample=samplePlainBody(plain(selected),policy);
    return sample!==null;
  });
  return verified?sample:null;
}
// Kampo's verified historical extractor removed all headers. The generic
// current body includes its H1. This guard attests only the witnessed layout
// on the exact marker roster; it does not project, remove or rewrite text.
type KampoTree = import('parse5').DefaultTreeAdapterMap;
// The two new header markers attest reader-visible headings only. Their
// actual article-to-document chains contain no hidden/inert or inline-style
// ancestor. Unknown visibility must not be silently treated as a current
// observation. Do not apply this check to the older generic extractors.
function headerWitnessAncestorsVisible(article:KampoTree['element']):boolean {
  type N=KampoTree['node'];
  let current:N|null=article,sawBody=false,sawHtml=false;
  while(current&&'tagName' in current){
    if(current.attrs.some(a=>!a.namespace&&(
      a.name==='hidden'||a.name==='inert'||a.name==='style'||
      a.name==='aria-hidden'&&a.value.trim().toLowerCase()!=='false'
    )))return false;
    if(current.tagName==='body')sawBody=true;
    if(current.tagName==='html')sawHtml=true;
    current=current.parentNode;
  }
  return sawBody&&sawHtml&&current?.nodeName==='#document';
}
function kampoKnownHeaderTree(document:KampoTree['document']):boolean {
  type N=KampoTree['node'];type E=KampoTree['element'];
  const isElement=(n:N):n is E=>'tagName' in n;
  const children=(n:N):N[]=>'childNodes' in n?n.childNodes:[];
  const elements=(n:N):E[]=>children(n).filter(isElement);
  const direct=(n:N):E[]|null=>children(n).some(c=>!isElement(c)&&
    c.nodeName!=='#comment'&&(c.nodeName!=='#text'||('value' in c&&c.value.trim())))?null:elements(n);
  const collect=(n:N):E[]=>{
    const out:E[]=[],stack:N[]=[n];
    while(stack.length){const t=stack.pop()!;if(isElement(t))out.push(t);stack.push(...children(t));}
    return out;
  };
  const attr=(e:E,name:string)=>e.attrs.find(a=>a.name===name&&!a.namespace)?.value;
  const exact=(n:N|null|undefined,name:string,attrs:Record<string,string>={}):n is E=>!!n&&isElement(n)&&
    n.tagName===name&&n.namespaceURI==='http://www.w3.org/1999/xhtml'&&
    n.attrs.length===Object.keys(attrs).length&&Object.entries(attrs).every(([k,v])=>attr(n,k)===v);
  const text=(n:N):string=>n.nodeName==='#text'&&'value' in n?String(n.value):children(n).map(text).join('');
  const norm=(n:N)=>text(n).replace(/\s+/g,' ').trim();
  const all=collect(document),mains=all.filter(e=>e.tagName==='main'),articles=all.filter(e=>e.tagName==='article');
  if(mains.length!==1||articles.length!==1||!exact(mains[0],'main',{class:'docMainContainer_TBSr'})||
    !exact(articles[0],'article'))return false;
  const article=articles[0],container=article.parentNode;
  if(!headerWitnessAncestorsVisible(article))return false;
  if(!exact(container,'div',{class:'docItemContainer_Djhp'}))return false;
  const col=container.parentNode;
  if(!exact(col,'div',{class:'col docItemCol_VOVn'}))return false;
  const row=col.parentNode;
  if(!exact(row,'div',{class:'row'}))return false;
  const outer=row.parentNode;
  if(!exact(outer,'div',{class:'container padding-top--md padding-bottom--lg'})||outer.parentNode!==mains[0])return false;
  const parts=direct(article);
  // The site's normal Docusaurus build deliberately omits the date footer
  // when Git history is unavailable. Accept only the exact witnessed
  // breadcrumb/TOC/prose shape with that optional metadata absent, or the
  // existing exact dated footer. No other article-child omissions are allowed.
  if(!parts||(parts.length!==3&&parts.length!==4))return false;
  const [crumb,toc,prose,footer]=parts;
  if(!exact(crumb,'nav',{class:'theme-doc-breadcrumbs breadcrumbsContainer_Z_bl','aria-label':'パンくずリストのナビゲーション'})||
    !exact(toc,'div',{class:'tocCollapsible_ETCw theme-doc-toc-mobile tocMobile_ITEo'})||
    !exact(prose,'div',{class:'theme-doc-markdown markdown'})||
    (footer!==undefined&&!exact(footer,'footer',{class:'theme-doc-footer docusaurus-mt-lg'})))return false;
  const crumbParts=direct(crumb),tocParts=direct(toc),proseParts=direct(prose);
  if(!crumbParts||crumbParts.length!==1||!exact(crumbParts[0],'ul',{class:'breadcrumbs'})||
    !tocParts||tocParts.length!==1||!exact(tocParts[0],'button',{type:'button',class:'clean-btn tocCollapsibleButton_TO0P'})||
    elements(tocParts[0]).length||norm(tocParts[0])!=='このページの見出し'||
    (footer!==undefined&&!/^\d{4}年\d{1,2}月\d{1,2}日に最終更新$/.test(norm(footer)))||
    !proseParts||proseParts.length<2||!exact(proseParts[0],'header'))return false;
  const header=proseParts[0],head=direct(header);
  if(!head||head.length!==1||!exact(head[0],'h1')||!norm(head[0])||children(head[0]).some(n=>n.nodeName!=='#text'))return false;
  const articleNodes=collect(article);
  if(articleNodes.filter(e=>e.tagName==='header').length!==1||all.filter(e=>e.tagName==='h1').length!==1)return false;
  // Do not label an unexpected ignored reader-visible subtree as this
  // witnessed extraction. Known breadcrumb SVG/footer/nav are unchanged.
  const erased=new Set(['script','style','nav','footer','aside','form','iframe','noscript','svg','template','textarea']);
  const crumbNodes=new Set(collect(crumb));
  const skips=articleNodes.filter(e=>erased.has(e.tagName));
  return skips.every(e=>e===crumb||e===footer||
    (e.tagName==='svg'&&crumbNodes.has(e)&&attr(e,'class')==='breadcrumbHomeIcon_YNFT'&&!norm(e)));
}

// Prove precisely the current generic article selection on the two witnessed
// Whisky EN Journal routes. The returned inner HTML is used only as an exact
// boundary witness; generic decoding/excerpt/hash production is unchanged.
function whiskyEnArticleHeaderWitness(html:string,pathname:string):string|null {
  type T=import('parse5').DefaultTreeAdapterMap;
  type N=T['node'];type E=T['element'];
  const isElement=(n:N):n is E=>'tagName' in n;
  const children=(n:N):N[]=>'childNodes' in n?n.childNodes:[];
  const elements=(n:N):E[]=>children(n).filter(isElement);
  const collect=(n:N):E[]=>[...(isElement(n)?[n]:[]),...children(n).flatMap(collect)];
  const attr=(e:E,name:string)=>e.attrs.find(a=>a.name===name&&!a.namespace)?.value;
  const exact=(e:E|undefined,tag:string,cls?:string)=>!!e&&e.namespaceURI==='http://www.w3.org/1999/xhtml'&&
    e.tagName===tag&&(cls===undefined||attr(e,'class')===cls);
  const onlyAttrs=(e:E,keys:string[])=>e.attrs.length===keys.length&&e.attrs.every(a=>!a.namespace&&keys.includes(a.name));
  const plainText=(n:N)=>children(n).every(t=>t.nodeName==='#text');
  const whitespace=(n:N)=>children(n).every(t=>t.nodeName!=='#text'||('value' in t&&!String(t.value).trim()));
  const content=(n:N):string=>'value' in n&&n.nodeName==='#text'?String(n.value):children(n).map(content).join('');
  const normalized=(n:N)=>content(n).replace(/\s+/g,' ').trim();
  const erased=new Set(['script','style','nav','footer','aside','form','iframe','noscript','svg','template','textarea']);
  const expected='https://whisky-en.antonbase.com'+pathname;
  if(requiredPublicExtractorVersion(expected)!=='whisky-en-article-header-v1')return null;
  let witness:string|null=null;
  if(!exactScopeCanonical(html,expected,doc=>{
    const all=collect(doc),mains=all.filter(e=>e.tagName==='main');
    // Strict parser's decoded attributes; any explicit robots/googlebot
    // noindex/none must not pass this exact article-header witness.
    if(all.some(e=>e.tagName==='meta'&&['robots','googlebot'].includes((attr(e,'name')??'').trim().toLowerCase())&&
      (attr(e,'content')??'').toLowerCase().split(/[\s,;]+/).some(x=>x==='noindex'||x==='none')))return false;
    if(mains.length!==1||!exact(mains[0],'main','container site-main')||attr(mains[0],'id')!=='main'||!onlyAttrs(mains[0],['class','id'])||!whitespace(mains[0]))return false;
    const m=elements(mains[0]);
    if(m.length!==7||!exact(m[0],'p','ad-disclosure')||!exact(m[1],'nav','breadcrumb')||
      !exact(m[2],'article','article')||!exact(m[3],'script')||attr(m[3],'type')!=='application/ld+json'||
      !exact(m[4],'p','source-note article__next')||!exact(m[5],'h2','article__bottles')||!exact(m[6],'div','grid')||!whitespace(m[6])||
      m.some((e,i)=>!onlyAttrs(e,i===1?['class','aria-label']:i===3?['type']:['class']))||attr(m[1],'aria-label')!=='Breadcrumb')return false;
    const article=m[2],parts=elements(article);
    if(!headerWitnessAncestorsVisible(article))return false;
    if(parts.length!==2||!whitespace(article)||!exact(parts[0],'header','article__head')||!exact(parts[1],'div','article__body prose stack')||parts.some(e=>!onlyAttrs(e,['class'])))return false;
    const head=elements(parts[0]),dates=elements(head[2]??parts[0]);
    if(head.length!==3||!whitespace(parts[0])||!exact(head[0],'p','eyebrow')||!exact(head[1],'h1')||
      !exact(head[2],'p','article__date')||normalized(head[0])!=='Journal'||!normalized(head[1])||!onlyAttrs(head[0],['class'])||!onlyAttrs(head[1],[])||!onlyAttrs(head[2],['class'])||
      !plainText(head[0])||!plainText(head[1])||dates.length!==2||dates.some(e=>!exact(e,'time')||!attr(e,'datetime')||!normalized(e)||!onlyAttrs(e,['datetime'])||!plainText(e))||
      children(head[2]).filter(n=>n.nodeName==='#text').map(content).join('').replace(/\s+/g,' ').trim()!=='· updated')return false;
    const reading=collect(article);
    if(all.filter(e=>e.tagName==='h1').length!==1||reading.filter(e=>e.tagName==='header').length!==1||
      reading.some(e=>erased.has(e.tagName)||(e.tagName==='article'&&e!==article)||['hidden','aria-hidden','inert','style'].some(name=>attr(e,name)!==undefined))||
      !collect(parts[1]).some(e=>e.tagName==='p')||!collect(parts[1]).some(e=>e.tagName==='h2'))return false;
    const cards=elements(m[6]),articles=all.filter(e=>e.tagName==='article');
    if(!cards.length||cards.some(e=>e.tagName!=='article'||!(attr(e,'class')??'').split(/\s+/).includes('card--bottle'))||
      articles.length!==cards.length+1||articles.some(e=>e!==article&&!cards.includes(e)))return false;
    const loc=article.sourceCodeLocation;
    if(!loc?.startTag||!loc.endTag)return false;
    const body=html.slice(loc.startTag.endOffset,loc.endTag.startOffset).replace(/<!--[\s\S]*?-->/g,' ');
    // Match the existing generic tag-stripping on every exact byte, not a
    // new decoder; quoted angle brackets or malformed boundaries fail closed.
    const plain=otonaVisibleText(body);
    if(plain===null||plain!==body.replace(/<[^>]*>/g,' '))return false;
    witness=body;
    return true;
  }))return null;
  return witness;
}

// The exact Neet article's Astro visible Q&#x26;A is rendered as Q&A.
// Witness the existing generic article selection, never broaden the scope.
function neetNumericAmpWitness(html:string,expected:string):string|null {
  type T=import('parse5').DefaultTreeAdapterMap;
  type N=T['node'];type E=T['element'];
  const isElement=(n:N):n is E=>'tagName' in n;
  const children=(n:N):N[]=>'childNodes' in n?n.childNodes:[];
  const elements=(n:N):E[]=>children(n).filter(isElement);
  const collect=(n:N):E[]=>[...(isElement(n)?[n]:[]),...children(n).flatMap(collect)];
  const attr=(e:E,name:string)=>e.attrs.find(a=>a.name===name&&!a.namespace)?.value;
  const exact=(e:E|undefined,tag:string,attrs:Record<string,string>={})=>!!e&&
    e.namespaceURI==='http://www.w3.org/1999/xhtml'&&e.tagName===tag&&
    e.attrs.length===Object.keys(attrs).length&&Object.entries(attrs).every(([k,v])=>attr(e,k)===v);
  const onlyElements=(n:N)=>children(n).every(c=>isElement(c)||c.nodeName==='#text'&&'value' in c&&!c.value.trim());
  let witness:string|null=null;
  if(requiredPublicExtractorVersion(expected)!=='neet-article-hex-amp-v1'||
    !exactScopeCanonical(html,expected,doc=>{
      const all=collect(doc),mains=all.filter(e=>e.tagName==='main'),articles=all.filter(e=>e.tagName==='article');
      // Use the strict parser's decoded attributes, not the legacy regex.
      // Any robots/googlebot noindex (including none) is a refusal to index.
      if(all.some(e=>e.tagName==='meta'&&['robots','googlebot'].includes((attr(e,'name')??'').trim().toLowerCase())&&
        (attr(e,'content')??'').toLowerCase().split(/[\s,;]+/).some(x=>x==='noindex'||x==='none')))return false;
      if(mains.length!==1||articles.length!==1||!exact(mains[0],'main',{id:'main'})||
        !exact(articles[0],'article',{class:'article-main'})||!headerWitnessAncestorsVisible(articles[0]))return false;
      const article=articles[0],grid=article.parentNode;
      if(!grid||!isElement(grid)||!exact(grid,'div',{class:'wrap article-page-grid'})||grid.parentNode!==mains[0]||
        !onlyElements(grid)||elements(grid).length!==2||elements(grid)[0]!==article||
        !exact(elements(grid)[1],'aside',{class:'article-sidebar'}))return false;
      const parts=elements(article);
      if(!onlyElements(article)||parts.length!==4||!exact(parts[0],'div',{class:'article-cover tint-red'})||
        !exact(parts[1],'div',{class:'prose'})||!exact(parts[2],'section',{class:'sources','aria-labelledby':'sources-heading'})||
        !exact(parts[3],'div',{class:'article-note'}))return false;
      const cover=elements(parts[0]);
      if(!onlyElements(parts[0])||cover.length!==2||!exact(cover[0],'span',{class:'article-cover-index'})||
        !exact(cover[1],'span',{class:'article-cover-symbol','aria-hidden':'true'})||
        cover.some(e=>children(e).some(c=>c.nodeName!=='#text')))return false;
      const allowed=new Set(['article','div','span','p','h2','ul','ol','li','a','section','strong','em','table','thead','tbody','tr','th','td','blockquote','code','pre','br']);
      const reading=collect(article);
      if(reading.some(e=>!allowed.has(e.tagName)||e.namespaceURI!=='http://www.w3.org/1999/xhtml'||
        e.attrs.some(a=>!a.namespace&&(/^(hidden|inert|style)$/.test(a.name)||
        a.name==='aria-hidden'&&a.value.trim().toLowerCase()!=='false'&&e!==cover[1]))))return false;
      if(!elements(parts[1]).some(e=>e.tagName==='p')||!elements(parts[1]).some(e=>e.tagName==='h2'))return false;
      const loc=article.sourceCodeLocation;
      if(!loc?.startTag||!loc.endTag||loc.startTag.endOffset>loc.endTag.startOffset)return false;
      witness=html.slice(loc.startTag.endOffset,loc.endTag.startOffset);
      return true;
    }))return null;
  return witness;
}

function publicBody(html:string,allowMain=true,origin?:string,pathname?:string,policy:ClefSamplePolicy=CLEF_SAMPLE_POLICY_V1):BodySample|null {
  if(knownSamplePolicy(policy)===null)return null;
  // Only article/main body; no HTML attributes, script, embeds or user comments.
  if(/<meta\b[^>]*(?:name\s*=\s*["']robots["'][^>]*content\s*=\s*["'][^"']*noindex|content\s*=\s*["'][^"']*noindex[^"']*["'][^>]*name\s*=\s*["']robots["'])/i.test(html))return null;
  const requiredExtractor=origin&&pathname!==undefined?requiredPublicExtractorVersion(origin+pathname):undefined;
  if(requiredExtractor==='job-world-profile-v1'){
    if(!origin||!pathname)return null;
    const reading=jobWorldProfileText(html,origin+pathname);
    return reading===null?null:samplePlainBody(reading,policy);
  }
  const neetHexAmp=requiredExtractor==='neet-article-hex-amp-v1';
  const neetWitness=neetHexAmp&&origin&&pathname!==undefined?neetNumericAmpWitness(html,origin+pathname):null;
  if(neetHexAmp&&neetWitness===null)return null;
  const kampoHeading=requiredExtractor==='kampo-doc-header-body-v1';
  if(kampoHeading&&(!origin||!pathname||!exactScopeCanonical(html,origin+pathname,kampoKnownHeaderTree)))return null;
  const whiskyHeaderWitness=requiredExtractor==='whisky-en-article-header-v1'&&pathname!==undefined?
    whiskyEnArticleHeaderWitness(html,pathname):undefined;
  if(requiredExtractor==='whisky-en-article-header-v1'&&whiskyHeaderWitness==null)return null;
  if(requiredExtractor==='qualification-doc-body-v1'){
    if(origin!=='https://shikaku.antonbase.com'||pathname===undefined)return null;
    return qualificationReadingSample(html,pathname,policy);
  }
  if(requiredExtractor==='library-editorial-v1'||requiredExtractor==='whisky-jp-detail-v1'||requiredExtractor==='whisky-en-detail-v1') {
    if(!origin||pathname===undefined)return null;
    const reading=origin==='https://books.antonbase.com'?libraryDossierReadingBody(html,pathname):origin==='https://whisky-jp.antonbase.com'?whiskyJpDetailBody(html,pathname):whiskyEnDetailBody(html,pathname);
    return reading===null?null:samplePlainBody(decode(reading.replace(/<[^>]*>/g,' ')),policy);
  }
  const miaiBlog=origin==='https://miai.antonbase.com'&&allowMain&&(pathname===undefined?/<div\b[^>]*\bclass\s*=\s*["'](?:prose|share-section|related-posts)["']/i.test(html):/^\/blog\/[^/]+\/?$/.test(pathname));
  const safe=html.replace(/<!--[\s\S]*?-->/g,' ').replace(/<(script|style|nav|footer|aside|form|iframe|noscript|svg|template|textarea)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,(match,name:string)=>miaiBlog&&name.toLowerCase()==='svg'?miaiDiagramLabels(match):' ');
  const headerResult=stripGlobalHeaders(safe);
  if(headerResult.malformed)return null;
  const clean=headerResult.html;
  const extracted=topLevelArticleBodies(clean);
  if(extracted.malformed)return null;
  const articles=extracted.bodies;
  const structured=/"@type"\s*:\s*(?:"(?:Article|BlogPosting|NewsArticle|TechArticle|Review|Book)"|\[[^\]]*"(?:Article|BlogPosting|NewsArticle|TechArticle|Review|Book)")/i.test(html)||/<meta\b[^>]*property=["']og:type["'][^>]*content=["']article["']/i.test(html);
  // A listing with multiple cards is not an article. Unknown paths require
  // article markup or explicit article metadata; known detail routes can use main.
  if(articles.length>1&&!structured)return null;
  const mainMatch=clean.match(/<main\b[^>]*>([\s\S]*?)<\/main\s*>/i);
  if(requiredExtractor==='omiyage-blog-body-v1'){
    if(!pathname)return null;
    const reading=omiyageReadingBody(html,clean,pathname);
    return reading===null?null:samplePlainBody(decode(reading.replace(/<[^>]*>/g,' ')),policy);
  }
  if(origin==='https://otonano.antonbase.com'&&allowMain&&articles.length===1&&mainMatch){
    const {start,end}=extracted.ranges[0];
    if(mainMatch[1].includes(clean.slice(start,end))){
      const v2=requiredExtractor==='otona-blog-body-v2',reading=otonaReadingBody(articles[0],v2);
      // Fail closed for this known article layout if its boundaries drift.
      if(reading===null)return null;
      const plain=v2?otonaVisibleText(reading):reading.replace(/<[^>]*>/g,' ');
      return plain===null?null:samplePlainBody(decode(plain,v2),policy);
    }
  }
  // A route carrying the Otona body marker must have actually passed the
  // known body layout above. A generic fallback cannot attest that marker.
  if(requiredExtractor==='otona-blog-body-v2')return null;
  if(miaiBlog){
    if(articles.length!==1||!mainMatch)return null;
    const {start,end}=extracted.ranges[0];
    if(!mainMatch[1].includes(clean.slice(start,end)))return null;
    const reading=miaiReadingBody(articles[0]);
    return reading===null?null:samplePlainBody(decode(reading.replace(/<[^>]*>/g,' ')),policy);
  }
  let mainPrimary:string|undefined;
  if((allowMain||structured)&&mainMatch){
    const noArticles=withoutTopLevelArticleElements(mainMatch[1]);
    if(noArticles===null)return null;
    const mainText=decode(noArticles.replace(/<[^>]*>/g,' '));
    // A Book detail page with a heading but no substantial main-body text may have only recommendation cards as <article>. Never score one of those as the current book.
    const mainH1=noArticles.match(/<h1\b[^>]*>([\s\S]*?)<\/h1\s*>/i);
    const mainHeading=mainH1?decode(mainH1[1].replace(/<[^>]*>/g,' ')).replace(/\s+/g,' ').trim():'';
    const hasBookMetadata=/"@type"\s*:\s*(?:"Book"|\[[^\]]*"Book")/i.test(html);
    const articleMatchesMainHeading=articles.some(article=>{
      const articleH1=article.match(/<h1\b[^>]*>([\s\S]*?)<\/h1\s*>/i);
      return !!articleH1&&decode(articleH1[1].replace(/<[^>]*>/g,' ')).replace(/\s+/g,' ').trim()===mainHeading;
    });
    if(structured&&hasBookMetadata&&mainHeading&&!samplePlainBody(mainText)&&!articleMatchesMainHeading)return null;
    // Some detail layouts put the H1, deck and long recommendations outside a
    // single explicit reading body. Do not score that shell instead of the story.
    // Only prefer the marked article on a detail route, inside this main; keep
    // Book/card ambiguity, noindex, private-text and minimum-length gates intact.
    if(allowMain&&structured&&!hasBookMetadata&&articles.length===1&&mainHeading){
      const {start,end}=extracted.ranges[0];
      const element=clean.slice(start,end);
      const inBodyLayout=/<div\s+class\s*=\s*(["'])article-body-layout(?:\s+container)?\1\s*>\s*$/i.test(clean.slice(Math.max(0,start-120),start));
      if(inBodyLayout&&/^<article\s+class\s*=\s*(["'])article-body\1\s*>/i.test(element)&&mainMatch[1].includes(element)
        &&!/<article\b/i.test(articles[0])&&/<h2\b/i.test(articles[0])&&/<p\b/i.test(articles[0])){
        return samplePlainBody(decode(articles[0].replace(/<[^>]*>/g,' ')),policy);
      }
    }
    if(/<h1\b/i.test(noArticles)&&samplePlainBody(mainText))mainPrimary=noArticles;
  }
  const headlineArticles=articles.filter(body=>/<h1\b/i.test(body));
  let body:string|undefined;
  if(mainPrimary)body=mainPrimary;
  else if(headlineArticles.length===1)body=headlineArticles[0];
  else if(articles.length>1)return null;
  else body=articles[0]??((allowMain||structured)?mainMatch?.[1]:undefined);
  if(!body||kampoHeading&&(articles.length!==1||body!==articles[0]))return null;
  if(kampoHeading){
    const visible=otonaVisibleText(body);
    if(visible===null||visible!==body.replace(/<[^>]*>/g,' '))return null;
  }
  if(requiredExtractor==='whisky-en-article-header-v1'&&body!==whiskyHeaderWitness)return null;
  if(neetHexAmp){
    if(articles.length!==1||body!==neetWitness)return null;
    const visible=otonaVisibleText(body);
    // Reject unknown/malformed quoted-tag boundaries rather than altering
    // the generic article's text. One-pass decode ONLY the witnessed hex amp.
    if(visible===null||visible!==body.replace(/<[^>]*>/g,' '))return null;
    // The actual proof covers the numeric hexadecimal ampersand spelling;
    // an unsupported decimal representation is held for its own evidence.
    if(/&#0*38;/.test(visible))return null;
    const plain=visible.replace(/&(?:amp|lt|gt|quot|#39|nbsp|#[xX]0*26);/g,m=>/^&#[xX]0*26;$/.test(m)?'&':decode(m));
    return samplePlainBody(plain,policy);
  }
  return samplePlainBody(decode(body.replace(/<[^>]*>/g,' ')),policy);
}
// Shared only after the caller has obtained the complete visible reading text.
// No markup parsing or entity decoding here: plain source text is not HTML.
export function samplePlainBody(plain:string,policy:ClefSamplePolicy=CLEF_SAMPLE_POLICY_V1):BodySample|null {
  if(knownSamplePolicy(policy)===null)return null;
  const text=plain.replace(/\s+/g,' ').trim();
  if(text.length<180)return null;
  // Conservative skip for visible contact/identity/secret markers; not a PII detector.
  if(/(?:[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?:api[_ -]?key|password|access[_ -]?token|マイナンバー|電話番号|生年月日|住所|本名|病歴|患者氏名)\s*[:：]|\b(?:\d[ -]?){13,19}\b)/i.test(text))return null;
  // Uniform bounded excerpt, not an entire article. Middle/end reduce lead-only bias.
  const fullSha=createHash('sha256').update(text).digest('hex');
  if(policy===CLEF_SAMPLE_POLICY_V2){const excerpt=v2ExcerptFromNormalizedBody(text);return excerpt===null?null:{excerpt,fullSha,samplePolicyVersion:CLEF_SAMPLE_POLICY_V2};}
  if(policy===CLEF_SAMPLE_POLICY_V3){const excerpt=v3FullFromNormalizedBody(text);return excerpt===null?null:{excerpt,fullSha,samplePolicyVersion:CLEF_SAMPLE_POLICY_V3};}
  const clip=(s:string,max:number)=>{let n=0,out='';for(const char of s){n+=Buffer.byteLength(char);if(n>max)break;out+=char;}return out;};
  const mid=Math.floor(text.length/2);
  const original=text.length<=MAX_EXCERPT&&Buffer.byteLength(text)<=3000?text:
    clip(text.slice(0,650),980)+' … '+clip(text.slice(mid-280,mid+280),980)+' … '+clip(text.slice(-550),980);
  return {excerpt:fitEditorialExcerpt(text,original),fullSha};
}
export function publicExcerpt(html:string,origin?:string,policy:ClefSamplePolicy=CLEF_SAMPLE_POLICY_V1){return publicBody(html,true,origin,undefined,policy)?.excerpt??null;}

// Local editing only: reuse the public selector exactly. This function performs
// no reads, scoring or writes. The caller screens the final build for privacy.
const fullCanonical=(html:string,url:string)=>{
  const version=requiredPublicExtractorVersion(url);
  if(version==='job-world-profile-v1')return jobWorldProfileText(html,url)!==null;
  // Known qualification canonical paths are case-sensitive; the witnessed
  // extractor already validates the exact URL, complete DOM and noindex.
  // Do not relax the general lowercase canonical gate.
  if(version==='qualification-doc-body-v1')return url.endsWith('/')&&qualificationReadingSample(html,new URL(url).pathname,CLEF_SAMPLE_POLICY_V3)!==null;
  // Unknown qualification documentation paths must never fall through to
  // the generic body selector, which would silently drop their QuickFacts.
  const u=new URL(url);
  if(u.origin==='https://shikaku.antonbase.com'&&u.pathname.startsWith('/docs/'))return false;
  return !qualificationDocCaseAlias(url)&&exactScopeCanonical(html,url);
};
export function finalDraftSample(canonicalUrl:string, origin:string, html:string,policy:ClefSamplePolicy=CLEF_SAMPLE_POLICY_V1){
  if(publicArticleUrl(canonicalUrl,origin)!==canonicalUrl||articleRoute(canonicalUrl)==='utility'||actualAnnotatedCollection(html,canonicalUrl)||policy===CLEF_SAMPLE_POLICY_V3&&!fullCanonical(html,canonicalUrl))return null;
  const body=publicBody(html,articleRoute(canonicalUrl)==='article',new URL(canonicalUrl).origin,new URL(canonicalUrl).pathname,policy);
  if(!body)return null;
  // Bind the V3 extractor identity to the successful rendered sample, not to a caller's fallback.
  return {...body,excerptSha:createHash('sha256').update(body.excerpt).digest('hex'),
    ...(policy===CLEF_SAMPLE_POLICY_V3?{bodyExtractorVersion:requiredPublicExtractorVersion(canonicalUrl)??null}:{})};
}
async function readBoundedBytes(res:Response):Promise<Buffer> {
  if(Number(res.headers.get('content-length')||0)>MAX_RESPONSE_BYTES||!res.body)throw Error('body_unavailable');
  const reader=res.body.getReader(), chunks:Uint8Array[]=[];let size=0;
  try{while(true){const r=await reader.read();if(r.done)break;size+=r.value.byteLength;if(size>MAX_RESPONSE_BYTES)throw Error('body_too_large');chunks.push(r.value);}}
  finally{await reader.cancel().catch(()=>{});}
  return Buffer.concat(chunks);
}
async function readBounded(res:Response) {return (await readBoundedBytes(res)).toString('utf8');}
// Existing V1 writer can not safely process a migrated/unknown snapshot.
export function incompatibleV1SampleHistory(previous:EditorialTriage|undefined):boolean {
  return !!previous&&(Object.hasOwn(previous,'samplePolicyDeferredCursors')||Object.hasOwn(previous,'samplePolicyDeferrals')||Object.hasOwn(previous,'samplePolicyAdmission')||(previous.queue??[]).some(q=>knownSamplePolicy(q?.samplePolicyVersion)!==CLEF_SAMPLE_POLICY_V1)||
    (previous.visits??[]).some(v=>v&& (knownSamplePolicy(v.samplePolicyVersion)!==CLEF_SAMPLE_POLICY_V1||
      Object.hasOwn(v,'legacyV1')||Object.hasOwn(v,'lastNativeAttempt')||Object.hasOwn(v,'nativeSampleReceipt'))));
}
// The V2 candidate may not normalize ambiguous retained records through Maps.
// Whole site is held before any public request or token/native attempt.
export function ambiguousV2SampleHistory(previous:EditorialTriage|undefined):boolean {
  if(!previous)return false;
  const seenQ=new Set<string>(),seenV=new Set<string>();
  if(!Array.isArray(previous.queue)||(previous.visits!==undefined&&!Array.isArray(previous.visits)))return true;
  for(const q of previous.queue){
    if(!q||typeof q.url!=='string')return true;
    const k=canonicalKey(q.url);
    if(!k||seenQ.has(k))return true;
    seenQ.add(k);
  }
  for(const v of previous.visits??[]){
    if(!v||typeof v.key!=='string'||!(/^[a-f0-9]{32}$/).test(v.key)||seenV.has(v.key))return true;
    seenV.add(v.key);
  }
  return false;
}
// Ordinary full policy never consumes a reviewed V2 admission or an unknown/ambiguous writer identity.
// Existing legacy records may omit manualHoldKeys; absence/undefined is not a supplied malformed list.
// A supplied null, string, object, duplicate or invalid key must not be normalized away by the new writer.
export function ordinaryFullHoldKeysValid(previous:EditorialTriage|undefined,blocked:unknown,manual:unknown):boolean {
  const key=(k:unknown)=>typeof k==='string'&&/^[a-f0-9]{32}$/.test(k);
  const set=(v:unknown)=>v===undefined||v instanceof Set&&[...v].every(key);
  const prior=previous?.queueRouting?.manualHoldKeys;
  return set(blocked)&&set(manual)&&(prior===undefined||Array.isArray(prior)&&new Set(prior).size===prior.length&&Array.from(prior).every(key));
}
export function incompatibleOrdinaryFullHistory(previous:EditorialTriage|undefined):boolean {
  if(!previous)return false;
  if(Object.hasOwn(previous,'samplePolicyAdmission')||Object.hasOwn(previous,'samplePolicyDeferredCursors')||Object.hasOwn(previous,'samplePolicyDeferrals')||ambiguousV2SampleHistory(previous))return true;
  const allowed=(p:unknown)=>knownSamplePolicy(p)===CLEF_SAMPLE_POLICY_V1||knownSamplePolicy(p)===CLEF_SAMPLE_POLICY_V3;
  const h=(x:unknown)=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x),risk=(n:unknown)=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=1;
  return (previous.queue??[]).some(q=>!allowed(q.samplePolicyVersion))||
    (previous.visits??[]).some(v=>{
      if(!allowed(v.samplePolicyVersion))return true;
      const p=knownSamplePolicy(v.samplePolicyVersion),l=v.legacyV1,a=v.lastNativeAttempt;
      if(p===CLEF_SAMPLE_POLICY_V3&&(v.fullSha!==v.excerptSha||!validNativeSampleReceipt(v.nativeSampleReceipt)||v.nativeSampleReceipt.cardinality!==1||v.nativeSampleReceipt.ordinal!==0||v.nativeSampleReceipt.inputTokens>24576)||p===CLEF_SAMPLE_POLICY_V1&&v.nativeSampleReceipt!==undefined)return true;
      if(l!==undefined&&(!l||p!==CLEF_SAMPLE_POLICY_V3||!h(l.fullSha)||!h(l.excerptSha)||l.scoreRubricVersion!==CLEF_REPAIR_RUBRIC||!risk(l.valueRisk)||!risk(l.claimRisk)||!Number.isFinite(Date.parse(l.at))||!Number.isFinite(Date.parse(l.scoredAt))||Date.parse(l.scoredAt)>Date.parse(l.at)))return true;
      if(a!==undefined&&(!a||a.samplePolicyVersion!==CLEF_SAMPLE_POLICY_V3||!h(a.fullSha)||a.fullSha!==a.excerptSha||!Number.isFinite(Date.parse(a.at))||!['uncertain','cached_unknown'].includes(a.outcome)))return true;
      return false;
    });
}
type OfflinePilotDraft={mode:'offline-target-pilot';context:ReviewedPilotContext};
export function createEditorialTriage(config:Config,fetcher:typeof fetch=fetch,clock=()=>new Date(),draftV2?:OfflineV2Draft|OfflinePilotDraft) {
  // Private test-only integration seam. The production caller supplies no
  // fourth argument and stays on the byte-identical V1 path. Do not enable
  // before mixed reader/worker and actual full-doc storage migration review.
  if(draftV2&&(!['offline-v2-candidate','offline-target-pilot'].includes(draftV2.mode)||fetcher===fetch||!config.budgetDay))throw Error('inactive_sample_policy');
  const offlineAll=draftV2?.mode==='offline-v2-candidate'?draftV2:undefined;
  let requests=0,bytes=0,haltCause:string|undefined,transientFailures=0,spentNeurons=0;
  const v2RunAssessed=new Set(offlineAll?.previouslyAssessedExcerptShas);
  // Only bounded codes, never an upstream body or URL.
  const stopCause=()=>haltCause??(requests>=MAX_REQUESTS?'request_cap':bytes>=MAX_INPUT_BYTES?'input_bytes_cap':undefined);
  return async(origin:string,urls:string[],previous?:EditorialTriage,options:{blockedKeys?:Set<string>;limit?:number;complete?:boolean;recentVerifiedAt?:ReadonlyMap<string,number>;queueRouting?:QueueRoutingInputs;reviewedPilot?:ReviewedPilotContext;reviewedPilotDocumentVersion?:string;reserveFullPolicyStorage?:(prospective:unknown)=>boolean;onFreshPublicScore?:(row:{url:string;fullSha:string;excerptSha:string;valueRisk:number;claimRisk:number})=>void;recheckHints?:EditorialRecheckHints;onRecheckHintObservation?:(url:string,fullSha:string|null)=>void;signedPublicSite?:{siteId:string;repository:string}}={}):Promise<EditorialTriage>=>{
    const now=clock(),at=now.getTime(),capturedAt=now.toISOString();
    const pilot=draftV2?.mode==='offline-target-pilot'?draftV2.context:options.reviewedPilot;
    if(options.reviewedPilot&&(!isReviewedPilotContext(options.reviewedPilot)||draftV2||options.reviewedPilot.entry.origin!==origin||!config.budgetDay))throw Error('inactive_sample_policy');
    if(pilot&&pilot.entry.origin!==origin)throw Error('inactive_sample_policy');
    const mixed=!!pilot,v2Mode=!!offlineAll||mixed,targetKey=pilot?canonicalKey(pilot.proof.url):null;
    const fullWriter=!v2Mode&&config.ordinaryFullPolicy===true&&!incompatibleOrdinaryFullHistory(previous);
    const fullHistory=new Set<string>();
    if(fullWriter){for(const q of previous?.queue??[])if(q.samplePolicyVersion===CLEF_SAMPLE_POLICY_V3)fullHistory.add(canonicalKey(q.url));
      for(const v of previous?.visits??[])if(v.samplePolicyVersion===CLEF_SAMPLE_POLICY_V3||v.lastNativeAttempt?.samplePolicyVersion===CLEF_SAMPLE_POLICY_V3)fullHistory.add(v.key);}
    const fullStorage=typeof options.reserveFullPolicyStorage==='function';
    const fullMode=fullWriter&&!!config.budgetDay&&options.complete===true&&
      options.queueRouting?.heldLookupComplete===true&&options.queueRouting?.releaseLookupComplete===true&&fullStorage;
    // The deployed V3-capable writer need not stop unrelated legacy scoring on partial site scope.
    // No new V3 native request is allowed there; retain its exact existing rows and visit receipts.
    let legacyStorage=false;
    if(!fullMode&&fullWriter&&fullHistory.size&&fullStorage)try{legacyStorage=options.reserveFullPolicyStorage!({success:previous,failure:previous})===true;}catch{}
    const protectedFullKeys=legacyStorage?fullHistory:new Set<string>();
    const rawSigned=previous?.signedPublicObservations;
    const signedState=signedOverlayState(rawSigned,rawSigned===undefined?null:publicClefKeys(),at);
    const expectedSignedScope=options.signedPublicSite?{...options.signedPublicSite,origin}:undefined;
    const signedScopeGood=signedState.kind==='empty'||!!expectedSignedScope&&signedOverlayMatchesScope(signedState,previous?.signedPublicScope,expectedSignedScope);
    const signedUsable=signedState.kind==='verified'&&signedScopeGood&&fullMode;
    const signedByUrl=new Map((signedUsable?signedState.observations:[]).map(o=>[o.receipt.payload.canonicalUrl,o]));
    const signedRemaining=new Map(signedByUrl);
    const signedReserved=new Set((signedUsable?[]:signedState.affectedUrls).map(canonicalKey));
    const signedAssessed=new Set((signedState.kind==='verified'&&signedScopeGood?signedState.observations:[]).flatMap(o=>[o.receipt.payload.excerptSha,...o.previousExcerptShas]));
    const rawOwnerLegacy=previous?.legacyPublicObservations,ownerLegacyRecords=legacyOwnerObservations(rawOwnerLegacy,at);
    const ownerLegacyScopeGood=!!ownerLegacyRecords&&(!ownerLegacyRecords.length||!!expectedSignedScope&&legacyOwnerScopeMatches(ownerLegacyRecords,expectedSignedScope));
    const ownerLegacyByUrl=new Map((fullMode&&ownerLegacyScopeGood?ownerLegacyRecords??[]:[]).filter(o=>!signedState.affectedUrls.includes(o.record.canonicalUrl)).map(o=>[o.record.canonicalUrl,o]));
    const ownerLegacyRemaining=new Map((ownerLegacyRecords??[]).map(o=>[o.record.canonicalUrl,o]));
    const ownerLegacyReserved=new Set((!fullMode?ownerLegacyRecords??[]:[]).map(o=>canonicalKey(o.record.canonicalUrl)));
    const ownerLegacyAssessed=new Set((ownerLegacyRecords??[]).flatMap(o=>[o.record.fullSha,...(o.currentPublicFullSha?[o.currentPublicFullSha]:[])]));
    const ownerLegacyFreshKeys=new Set((ownerLegacyRecords??[]).flatMap(o=>{
      const key=canonicalKey(o.record.canonicalUrl),qs=(previous?.queue??[]).filter(q=>canonicalKey(q.url)===key),vs=(previous?.visits??[]).filter(v=>v.key===key);
      return o.record.valueRisk<=CLEF_REPAIR_MAX_VALUE_RISK&&qs.length<=1&&vs.length<=1&&currentLegacyOwnerObservation(o,qs[0],vs[0],at)?[key]:[];
    }));
    const pilotIdentity=()=>!pilot||pilot.snapshotIdentity(previous,options.reviewedPilotDocumentVersion,origin);
    const preserveSnapshot=():EditorialTriage=>({...(previous??{capturedAt,cursor:null,inventoryCount:0,queue:[],visits:[]}),status:'skipped',attempted:0,scored:0,reused:0,reason:'sample_policy_snapshot_unverified'});
    if(!pilotIdentity()||!v2Mode&&config.ordinaryFullPolicy===true&&!ordinaryFullHoldKeysValid(previous,options.blockedKeys,options.queueRouting?.manuallyHeldKeys)||
      signedState.kind==='malformed'||signedState.kind!=='empty'&&!signedScopeGood||!ownerLegacyScopeGood)return preserveSnapshot();
    const target=(u:string)=>!!targetKey&&canonicalKey(u)===targetKey;
    // Rollback / incompatible writer guard: a V1-only runtime cannot restore,
    // reuse, score or replace any site snapshot containing a V2 or unknown
    // sample policy, including evidence retained only in the visit ledger.
    // The ordinary unchanged V1 cohort (implicit or explicit V1) is untouched.
    // Preserve the complete previous q/visit/hold/source/cursor evidence, rather
    // than normalizing it through a reader intended for a different policy.
    if(!v2Mode&&!fullMode&&previous&&incompatibleV1SampleHistory(previous)&&!legacyStorage){
      return {...previous,status:'skipped',attempted:0,scored:0,reused:0,reason:'sample_policy_writer_incompatible'};
    }
    if(v2Mode&&previous&&ambiguousV2SampleHistory(previous)){
      return {...previous,status:'skipped',attempted:0,scored:0,reused:0,reason:'ambiguous_sample_policy_history'};
    }
    // A configured narrow pilot must never silently downgrade another V2
    // identity, unknown marker or cross-target receipt. Preserve the whole
    // original snapshot rather than normalizing conflicting old data.
    if(pilot&&previous&&(
       (previous.queue??[]).some(q=>!target(q.url)&&knownSamplePolicy(q.samplePolicyVersion)!==CLEF_SAMPLE_POLICY_V1)||
       (previous.visits??[]).some(v=>v.key!==targetKey&&(knownSamplePolicy(v.samplePolicyVersion)!==CLEF_SAMPLE_POLICY_V1||
         Object.hasOwn(v,'nativeSampleReceipt')||Object.hasOwn(v,'lastNativeAttempt')||Object.hasOwn(v,'legacyV1')))||
       (Object.hasOwn(previous,'samplePolicyAdmission')&&(!previous.samplePolicyAdmission||
         previous.samplePolicyAdmission.siteId!==pilot.entry.siteId||previous.samplePolicyAdmission.repository!==pilot.entry.repository||
         previous.samplePolicyAdmission.origin!==pilot.entry.origin||previous.samplePolicyAdmission.url!==pilot.proof.url)))){
      return {...previous,status:'skipped',attempted:0,scored:0,reused:0,reason:'sample_policy_writer_incompatible'};
    }
    const inventory=[...new Map(urls.map(u=>publicArticleUrl(u,origin)).filter((u):u is string=>u!==null).map(u=>[canonicalKey(u),u])).values()];
    const valid=new Set(inventory.map(canonicalKey)), blocked=fullMode?new Set([...(options.blockedKeys??[]),...(options.queueRouting?.manuallyHeldKeys??[]),...(previous?.queueRouting?.manualHoldKeys??[])]):options.blockedKeys??new Set<string>();
    const visible=inventory.filter(u=>articleRoute(u)!=='utility');
    const expectedExtractorByKey=new Map(visible.map(u=>[canonicalKey(u),requiredPublicExtractorVersion(u)]));
    const needsExtractorReview=(v:Visit)=>{const version=expectedExtractorByKey.get(v.key);return !!version&&v.bodyExtractorVersion!==version;};
    const eligible=visible.filter(u=>!blocked.has(canonicalKey(u))&&!protectedFullKeys.has(canonicalKey(u))&&!signedReserved.has(canonicalKey(u))&&!ownerLegacyReserved.has(canonicalKey(u)));
    const pilotVisible=pilot?new Set(visible.map(canonicalKey)):null;
    const pilotPermit=()=>!!pilot&&pilot.permitFreshNative&&pilot.snapshotMatches({previous,documentVersion:options.reviewedPilotDocumentVersion,origin,now:clock().getTime(),budgetDay:config.budgetDay,
      inventoryComplete:options.complete===true,heldLookupComplete:options.queueRouting?.heldLookupComplete,releaseLookupComplete:options.queueRouting?.releaseLookupComplete,
      visibleKeys:pilotVisible!,blockedKeys:blocked,manualHoldKeys:options.queueRouting?.manuallyHeldKeys??new Set(),latestReleaseAt:targetKey?options.recentVerifiedAt?.get(targetKey):undefined});
    const priorCursors=previous?.routeCursors??{article:previous?.cursor??null,unknown:previous?.cursor??null};
    const oldDeferred=previous?.samplePolicyDeferredCursors;
    const deferredCursors:SampleDeferredCursors={article:null,unknown:null};
    if(v2Mode&&oldDeferred)for(const lane of ['article','unknown'] as const){const current=priorCursors[lane],key=oldDeferred[lane];if(current&&typeof key==='string'&&/^[a-f0-9]{32}$/.test(key)&&key===canonicalKey(current))deferredCursors[lane]=key;}
    const finish=(result:EditorialTriage)=>{
      const remaining=signedUsable?[...signedRemaining.values()]:rawSigned;
      const withSigned=remaining?.length?{...result,signedPublicScope:previous?.signedPublicScope,signedPublicObservations:remaining}:result;
      const withLegacy=rawOwnerLegacy!==undefined?{...withSigned,legacyPublicObservations:[...ownerLegacyRemaining.values()]}:withSigned;
      const routed=options.queueRouting?prepareEditorialQueueEvidence(withLegacy,new Set(visible.map(canonicalKey)),blocked,options.recentVerifiedAt,options.queueRouting,options.complete!==false,canonicalKey,previous):withLegacy;
      if(!protectedFullKeys.size)return routed;
      // Keep the old V3 receipt/uncertain row exactly as observed, even though new routing evidence may be incomplete.
      // An old inventory timestamp will therefore be a recheck, never a new same-version proof.
      const prior=new Map((previous?.visits??[]).filter(v=>protectedFullKeys.has(v.key)).map(v=>[v.key,v]));
      return {...routed,visits:routed.visits?.map(v=>prior.get(v.key)??v)};
    };
    const allowed=(u:string)=>Boolean(publicArticleUrl(u,origin))&&articleRoute(u)!=='utility'&&(options.queueRouting||!blocked.has(canonicalKey(u)))&&(options.complete===false||valid.has(canonicalKey(u)));
    const queue=(previous?.queue??[]).filter(q=>protectedFullKeys.has(canonicalKey(q.url))||(pilot&&target(q.url))||(allowed(q.url)&&Number.isFinite(Date.parse(q.observedAt))) );
    const visits=(previous?.visits??[]).filter(v=>protectedFullKeys.has(v.key)||(pilot&&v.key===targetKey)||(Number.isFinite(Date.parse(v.at))&&(options.complete===false||valid.has(v.key))));
    // Restore previously evicted queue entries from the retained per-URL score ledger.
    const saved=new Map(queue.map(q=>[canonicalKey(q.url),q]));
    for(const u of (options.queueRouting?visible:eligible)){const k=canonicalKey(u);if(saved.has(k)||pilot&&target(u)||protectedFullKeys.has(k))continue;const v=visits.find(x=>x.key===k);if(v?.excerptSha&&v.scoredAt&&!v.unavailable&&typeof v.valueRisk==='number'&&typeof v.claimRisk==='number')saved.set(k,{url:u,observedAt:v.at,excerptSha:v.excerptSha,valueRisk:v.valueRisk,claimRisk:v.claimRisk,...(v.bodyExtractorVersion?{bodyExtractorVersion:v.bodyExtractorVersion}:{}),...((v.samplePolicyVersion===CLEF_SAMPLE_POLICY_V1||v.samplePolicyVersion===CLEF_SAMPLE_POLICY_V2||v.samplePolicyVersion===CLEF_SAMPLE_POLICY_V3)?{samplePolicyVersion:v.samplePolicyVersion}:{})});}
    queue.splice(0,queue.length,...saved.values());
    const limit=Math.max(1,Math.min(64,options.limit??adaptiveScanLimit(eligible.length,queue.length)));
    const base:EditorialTriage={status:'skipped',capturedAt,cursor:previous?.cursor??null,inventoryCount:inventory.length,eligibleCount:eligible.length,excludedCount:inventory.filter(u=>articleRoute(u)==='utility').length,taskSuppressed:inventory.filter(u=>blocked.has(canonicalKey(u))).length,attempted:0,scored:0,reused:0,deferred:0,inputTokens:0,estimatedNeurons:0,batchLimit:limit,scoreRequestAttemptsByCardinality:[0,0,0,0],releasePrioritySingletonAttempts:0,releasePrioritySingletonScored:0,routeCursors:previous?.routeCursors??{article:previous?.cursor??null,unknown:previous?.cursor??null},queue,visits,...(v2Mode&&(deferredCursors.article||deferredCursors.unknown)?{samplePolicyDeferredCursors:deferredCursors}:{}),...(pilot&&previous?.samplePolicyAdmission?{samplePolicyAdmission:previous.samplePolicyAdmission}:{})};
    if(editorialRequiresLocalReview(origin))return finish({...base,reason:'local_or_sanitized_review_required'});
    if(config.freeOnly!=='confirmed-free'||!config.tokenProvider)return finish({...base,reason:'free_ai_configuration_unavailable'});
    if(stopCause())return finish({...base,reason:'run_budget_or_provider_stop',stopCause:stopCause()});
    // Make previously successful unversioned rows available to the same bounded
    // rotation. Do not bypass the existing 7-day retry for a recorded failure.
    // Use only exact original stored pairs, not the restored bounded queue.
    // This is an ordinary selection hint, NEVER permission to send. A later
    // exact render must still match the old full AND ordinary excerpt.
    const oldFailureKeys=new Set<string>();
    if(fullMode&&previous){
      const rawQueue=previous.queue??[],rawVisits=previous.visits??[];
      const oldCapture=Date.parse(previous.capturedAt),eligibleExact=new Map(eligible.map(u=>[canonicalKey(u),u]));
      const uniqueRawQueue=new Map<string,ReviewCandidate|null>(),uniqueRawVisits=new Map<string,Visit|null>();
      for(const q of rawQueue){const k=canonicalKey(q.url);uniqueRawQueue.set(k,uniqueRawQueue.has(k)?null:q);}
      for(const v of rawVisits)uniqueRawVisits.set(v.key,uniqueRawVisits.has(v.key)?null:v);
      for(const [key,old] of uniqueRawVisits){
        const u=eligibleExact.get(key),q=uniqueRawQueue.get(key);
        if(!u||!q||!old)continue;
        if(q.url===u&&old.valueRisk!==undefined&&old.valueRisk>CLEF_REPAIR_MAX_VALUE_RISK&&
          old.pendingScoreReason===undefined&&!Object.hasOwn(old,'lastNativeAttempt')&&!Object.hasOwn(old,'legacyV1')&&!Object.hasOwn(old,'nativeSampleReceipt')&&
          Number.isFinite(oldCapture)&&oldCapture<=at&&verifiedNativeReceiptPolicy(q,old,oldCapture)===CLEF_SAMPLE_POLICY_V1)
          oldFailureKeys.add(old.key);
      }
    }
    const earlyRecheck=(v:Visit)=>oldFailureKeys.has(v.key)&&Date.parse(v.at)<V1_FAILURE_FULL_RECHECK_CUTOVER;
    const rotationVisits=visits.map(v=>v.scoredAt&&v.fullSha&&!v.unavailable&&
      ((options.queueRouting&&v.scoreRubricVersion!==CLEF_REPAIR_RUBRIC)||needsExtractorReview(v)||earlyRecheck(v))?
      {...v,at:new Date(Math.min(Date.parse(v.at),at-30*86400000)).toISOString()}:v);
    const selection=selectEligible(eligible,base.cursor,rotationVisits,at,limit,base.routeCursors,v2Mode?deferredCursors:undefined);
    // A verified release may leave the bounded, portfolio-wide Task feed before
    // its page gets a post-release slot. Use already retained positive receipts,
    // not the absence of a Task, to fill the same half-batch priority allowance.
    const priorityReleases=new Map(options.recentVerifiedAt);
    const priorRouting=previous?.queueRouting;
    if(options.queueRouting?.heldLookupComplete&&priorRouting&&hasCompatibleRepairEvidence(priorRouting.policyVersion)&&
      priorRouting.rubricVersion===CLEF_REPAIR_RUBRIC&&priorRouting.capturedAt===previous?.capturedAt&&Array.isArray(priorRouting.manualHoldKeys)){
      const held=new Set([...priorRouting.manualHoldKeys,...(options.queueRouting.manuallyHeldKeys??[])]);
      for(const v of visits){
        const r=v.routingObservation?.lastKnownReleaseAt;
        if(v.scoreRubricVersion!==CLEF_REPAIR_RUBRIC||typeof r!=='number'||!Number.isFinite(r)||
          r>at||at-r>=14*86400000||held.has(v.key))continue;
        priorityReleases.set(v.key,Math.max(priorityReleases.get(v.key)??0,r));
      }
    }
    const {selected:prioritized,priorityKeys}=prioritizeRecentReleases(eligible,selection.selected,visits,priorityReleases,at,limit);
    // The prefix may displace the tail of the original ordinary selection,
    // including every reserved unknown-route slot. Rotate the residual
    // ordinary budget itself (same eligible inventory, cooldown and cursors)
    // so continuous verified releases cannot starve that lane.
    // Reuse already-paid signed observations before old advisory hints,
    // within the very same bounded half-batch and ordinary cursor/limit.
    const signedPriority=eligible.filter(u=>signedByUrl.has(u)&&!priorityKeys.has(canonicalKey(u)))
      .sort((a,b)=>signedByUrl.get(a)!.observedAt.localeCompare(signedByUrl.get(b)!.observedAt)||a.localeCompare(b))
      .slice(0,Math.max(0,Math.floor(limit/2)-priorityKeys.size));
    const signedPriorityKeys=new Set(signedPriority.map(canonicalKey));
    const existingPriorityKeys=new Set([...priorityKeys,...signedPriorityKeys]);
    const ownerLegacyPriority=eligible.filter(u=>ownerLegacyByUrl.has(u)&&!existingPriorityKeys.has(canonicalKey(u))&&!ownerLegacyFreshKeys.has(canonicalKey(u)))
      .sort((a,b)=>ownerLegacyByUrl.get(a)!.observedAt.localeCompare(ownerLegacyByUrl.get(b)!.observedAt)||a.localeCompare(b))
      .slice(0,Math.max(0,Math.floor(limit/2)-existingPriorityKeys.size));
    const priorKeys=new Set([...existingPriorityKeys,...ownerLegacyPriority.map(canonicalKey)]);
    const hintPriority=fullMode&&options.recheckHints?.origin===origin?
      prioritizeEditorialRecheckHints(options.recheckHints,eligible.filter(u=>!ownerLegacyFreshKeys.has(canonicalKey(u))),priorKeys,Math.floor(limit/2)-priorKeys.size,at,canonicalKey):[];
    const hintPriorityKeys=new Set(hintPriority.map(canonicalKey));
    const allPriorityKeys=new Set([...priorKeys,...hintPriorityKeys]);
    const selected=allPriorityKeys.size?[
      ...prioritized.filter(u=>priorityKeys.has(canonicalKey(u))),
      ...signedPriority,
      ...ownerLegacyPriority,
      ...hintPriority,
      ...selectEligible(eligible.filter(u=>!allPriorityKeys.has(canonicalKey(u))),base.cursor,
        rotationVisits,at,limit-allPriorityKeys.size,base.routeCursors,v2Mode?deferredCursors:undefined).selected,
    ]:selection.selected;
    base.recentReleasePriority=priorityKeys.size;
    base.deferred=selection.deferred;
    if(!selected.length)return finish({...base,reason:eligible.length?'recently_checked_or_deferred':protectedFullKeys.size?'full_policy_admission_unavailable':'no_eligible_article_routes'});
    const history=new Map(visits.map(v=>[v.key,v])), qmap=new Map(queue.map(q=>[canonicalKey(q.url),q]));
    const remember=(url:string,v:Omit<Visit,'key'|'at'>={})=>{const key=canonicalKey(url);history.set(key,{...v,key,at:capturedAt});};
    const observeCollection=(url:string)=>{
      const key=canonicalKey(url),old=history.get(key);
      // Preserve the old card observation, timestamp, hashes and receipt as
      // history. A collection proof is a separate local observation, no grade.
      history.set(key,{...(old??{key,at:capturedAt}),annotatedCollection:{url,observedAt:capturedAt}});
      base.excludedCount=(base.excludedCount??0)+1;
      base.eligibleCount=Math.max(0,(base.eligibleCount??0)-1);
    };
    const store=(url:string,s:{excerptSha:string;fullSha:string},valueRisk:number,claimRisk:number,scoredAt:string,scoreRubricVersion?:string)=>{
      // Version is attached only after a real render with a scored (or exact
      // same-version reusable) body. Never backfill a historical card receipt.
      const bodyExtractorVersion=requiredPublicExtractorVersion(url);
      const extraction=bodyExtractorVersion&&scoreRubricVersion===CLEF_REPAIR_RUBRIC?{bodyExtractorVersion}:{};
      remember(url,{fullSha:s.fullSha,excerptSha:s.excerptSha,valueRisk,claimRisk,scoredAt,...extraction,...(scoreRubricVersion?{scoreRubricVersion}:options.queueRouting?{unavailable:true,pendingScoreReason:'rubric_unconfirmed'} as const:{})});
      qmap.set(canonicalKey(url),{url,excerptSha:s.excerptSha,observedAt:capturedAt,valueRisk,claimRisk,...extraction});
    };
    let reason:string|undefined,localStopCause:string|undefined, cursor=base.cursor;
    const routeCursors={...base.routeCursors!};
    // A render miss or a reused page needs no inference. Fill vacant slots only
    // from this site's already selected URLs, never across origins or runs.
    const samples:{url:string;excerpt:string;excerptSha:string;fullSha:string}[]=[],sinceReceipt:string[]=[];
    const renderDiagnostics:Partial<Record<RenderFailure,number>>={};
    const hintCanonicalUrls=new Set<string>();
    const fetchWindow=async(batch:string[],policy:ClefSamplePolicy,includeFull=false)=>{
      // bounded parallel public fetches, no auth headers, no redirects
      return Promise.all(batch.map(async (url):Promise<RenderFetchResult>=>{
        try{
          if(/(?:porn|jav|fuzoku|adult|actress|sexless|cheat|medical|diagnos|patient|personality|症例|人物|医療|病気)/i.test(decodeURIComponent(new URL(url).pathname)))return {ok:false,failure:'sensitive_path_excluded'};
          const res=await fetcher(url,{redirect:'manual',signal:AbortSignal.timeout(10000),headers:{accept:'text/html','user-agent':'editorial-triage/1'}});
          if(!res.ok)return {ok:false,failure:res.status>=300&&res.status<400?'http_3xx':res.status>=400&&res.status<500?'http_4xx':res.status>=500&&res.status<600?'http_5xx':'http_other'};
          if(!res.headers.get('content-type')?.includes('text/html'))return {ok:false,failure:'non_html'};
          if(/noindex/i.test(res.headers.get('x-robots-tag')??''))return {ok:false,failure:'noindex'};
          let html:string;
          try{html=await readBounded(res);}catch(error){
            const code=error instanceof Error?error.message:'';
            return {ok:false,failure:code==='body_unavailable'?'body_unavailable':code==='body_too_large'?'body_too_large':'body_read_error'};
          }
          const synchronized=signedByUrl.get(url),ownerLegacy=ownerLegacyByUrl.get(url);
          if(!synchronized&&!ownerLegacy&&!pilot&&res.status===200&&res.url===url&&!signedPublicNoindex(res.headers.get('x-robots-tag')??'')&&actualAnnotatedCollection(html,url))
            return {ok:false,failure:'non_article_collection'};
          if((synchronized||ownerLegacy)&&(res.status!==200||res.url!==url||signedPublicNoindex(res.headers.get('x-robots-tag')??'')||
            !signedPublicHtmlIdentity(html,url,synchronized?synchronized.receipt.payload.bodyExtractorVersion:ownerLegacy!.bodyExtractorVersion)))return {ok:false,failure:'extractor_unavailable_or_insufficient_visible_text'};
          if(pilot&&target(url)&&policy===CLEF_SAMPLE_POLICY_V2&&!exactScopeCanonical(html,url))return {ok:false,failure:'extractor_unavailable_or_insufficient_visible_text'};
          const body=publicBody(html,articleRoute(url)==='article',new URL(url).origin,new URL(url).pathname,policy);
          if(!body)return {ok:false,failure:'extractor_unavailable_or_insufficient_visible_text'};
          // Same already acquired canonical visible renderer/body selector; no second public fetch.
          const canonicalFull=includeFull&&fullCanonical(html,url);
          if(canonicalFull&&options.recheckHints)hintCanonicalUrls.add(url);
          // A newly requested early revisit cannot grade a different or
          // ambiguous canonical. Ordinary compatibility behavior is intact.
          if(hintPriorityKeys.has(canonicalKey(url))&&!canonicalFull)return {ok:false,failure:'extractor_unavailable_or_insufficient_visible_text'};
          const full=canonicalFull?publicBody(html,articleRoute(url)==='article',new URL(url).origin,new URL(url).pathname,CLEF_SAMPLE_POLICY_V3):null;
          const completeArticle=full&&full.fullSha===body.fullSha&&createHash('sha256').update(full.excerpt).digest('hex')===full.fullSha?{...full,excerptSha:full.fullSha}:undefined;
          return {ok:true,url,...body,excerptSha:createHash('sha256').update(body.excerpt).digest('hex'),...(completeArticle?{completeArticle}:{}),...(ownerLegacy?.record.sourceExtractorVersion?{legacyReadingSha:legacyKokeniwaReadingBodySha(html,url)}:{})};
        }catch(error){
          return {ok:false,failure:error instanceof Error&&error.name==='TimeoutError'?'fetch_timeout':'fetch_error'};
        }
      }));
    };
    if(v2Mode||fullMode){
      // Normal rotation is shared. Only the one reviewed target may enter
      // the staged V2 singleton; all other selected rows stay standard V1.
      const assessed=v2RunAssessed;
      for(const hash of signedAssessed)assessed.add(hash);
      for(const hash of ownerLegacyAssessed)assessed.add(hash);
      if(pilot)for(const sha of pilot.proof.priorAssessedExcerptShas)assessed.add(sha);
      for(const v of visits)for(const h of [v.excerptSha,v.legacyV1?.excerptSha,v.lastNativeAttempt?.excerptSha])if(h)assessed.add(h);
      for(const q of queue)if(q.excerptSha)assessed.add(q.excerptSha);
      const rawOldVisits=previous?.visits??[],rawOldQueue=previous?.queue??[];
      type NativeSample=Extract<RenderFetchResult,{ok:true}>&{legacyV1?:LegacyV1Receipt};
      type LocalStage={kind:'render_miss';url:string;failure:RenderFailure}|{kind:'reuse';sample:NativeSample;policy:ClefSamplePolicy}|{kind:'signed_reuse';sample:NativeSample;observation:SignedPublicObservation}|{kind:'signed_hold';sample:NativeSample}|{kind:'owner_legacy_reuse';sample:NativeSample;observation:LegacyOwnerObservation}|{kind:'no_send';sample:NativeSample;reason:SamplePolicyDeferral;recheckMismatch?:true};
      const samplePolicyDeferrals:Partial<Record<SamplePolicyDeferral,number>>={};
      type Answer={valueRisk:number;claimRisk:number;native:NativeSampleReceipt};
      const advance=(u:string,noSend=false)=>{const key=canonicalKey(u);if(allPriorityKeys.has(key))return;cursor=u;const lane=articleRoute(u);if(lane!=='utility'){routeCursors[lane]=u;deferredCursors[lane]=noSend?key:null;}};
      const newRows=(s:NativeSample,a:Answer,scoreAt:string)=>{
        const key=canonicalKey(s.url),old=history.get(key),bodyExtractorVersion=requiredPublicExtractorVersion(s.url);
        const extraction=bodyExtractorVersion?{bodyExtractorVersion}:{};
        const policy=fullMode?knownSamplePolicy(s.samplePolicyVersion)!:CLEF_SAMPLE_POLICY_V2;
        const marked=policy===CLEF_SAMPLE_POLICY_V1?{}:{samplePolicyVersion:policy};
        const v:Visit={key,at:capturedAt,fullSha:s.fullSha,excerptSha:s.excerptSha,valueRisk:a.valueRisk,claimRisk:a.claimRisk,scoredAt:scoreAt,scoreRubricVersion:CLEF_REPAIR_RUBRIC,...marked,...(policy===CLEF_SAMPLE_POLICY_V1?{}:{nativeSampleReceipt:a.native}),...extraction,
          ...(s.legacyV1?{legacyV1:s.legacyV1}:{}),...(old?.routingObservation?{routingObservation:old.routingObservation}:{})};
        const q:ReviewCandidate={url:s.url,observedAt:capturedAt,excerptSha:s.excerptSha,valueRisk:a.valueRisk,claimRisk:a.claimRisk,...marked,...extraction};
        return {key,v,q};
      };
      const failedVisit=(s:NativeSample,cachedUnknown:boolean):Visit=>{
        const key=canonicalKey(s.url),old=history.get(key);
        return {...old,key,at:capturedAt,unavailable:true,pendingScoreReason:old?.fullSha!==s.fullSha?'content_changed':'rubric_unconfirmed',
          ...(!fullMode||s.samplePolicyVersion===CLEF_SAMPLE_POLICY_V3?{lastNativeAttempt:{at:capturedAt,fullSha:s.fullSha,excerptSha:s.excerptSha,samplePolicyVersion:fullMode?CLEF_SAMPLE_POLICY_V3:CLEF_SAMPLE_POLICY_V2,outcome:cachedUnknown?'cached_unknown':'uncertain'}}:{})};
      };
      const witness=(s:NativeSample,v:Visit):EditorialSampleAdmission=>({version:1,siteId:pilot!.entry.siteId,repository:pilot!.entry.repository,origin:pilot!.entry.origin,revision:pilot!.entry.revision,cutoverAt:pilot!.entry.cutoverAt,policy:CLEF_SAMPLE_POLICY_V2,url:s.url,observedAt:v.at,scoredAt:v.scoredAt!,fullSha:s.fullSha,excerptSha:s.excerptSha,native:v.nativeSampleReceipt!});
      const runV2Segment=async(segment:string[]):Promise<boolean>=>{
      for(let offset=0;offset<segment.length;){
        if(stopCause()){reason='run_budget_or_provider_stop';return false;}
        const releasePriority=priorityKeys.has(canonicalKey(segment[offset]));
        const batch=segment.slice(offset,offset+(releasePriority?1:MAX_PAGES));offset+=batch.length;
        const fetched=await fetchWindow(batch,fullMode?CLEF_SAMPLE_POLICY_V1:CLEF_SAMPLE_POLICY_V2,fullMode);base.attempted+=batch.length;
        const stages:NativePrefixStage<NativeSample,LocalStage>[]=[];
        const windowSeen=new Set(assessed),changedSignedUrls=new Set<string>();
        for(let i=0;i<batch.length;i++){
          const u=batch[i],s=fetched[i],key=canonicalKey(u),old=history.get(key),q=qmap.get(key);
          if(s.ok===false){renderDiagnostics[s.failure]=(renderDiagnostics[s.failure]??0)+1;stages.push({kind:'local',outcome:{kind:'render_miss',url:u,failure:s.failure}});continue;}
          if(pilot&&(s.url!==pilot.proof.url||s.fullSha!==pilot.proof.priorFullSha||s.excerptSha!==pilot.proof.prospectiveV2ExcerptSha||
             jsonTextBytes(s.excerpt)!==pilot.proof.prospectiveV2EscapedBytes||
             !pilotPermit()||editorialBudgetDay(clock())!==pilot.proof.utcDay)){
            stages.push({kind:'local',outcome:{kind:'no_send',sample:s,reason:'ambiguous_prior_state'}});continue;
          }
          if(old?.annotatedCollection&&(old.fullSha===s.fullSha||old.excerptSha===s.excerptSha||
            old.excerptSha!==undefined&&old.excerptSha===s.completeArticle?.excerptSha)){
            stages.push({kind:'local',outcome:{kind:'no_send',sample:s,reason:'ambiguous_prior_state',recheckMismatch:true}});continue;
          }
          const synchronized=signedByUrl.get(u);
          if(synchronized){
            const p=synchronized.receipt.payload,candidate=p.samplePolicyVersion===CLEF_SAMPLE_POLICY_V3?s.completeArticle:s;
            if(!candidate){stages.push({kind:'local',outcome:{kind:'render_miss',url:u,failure:'extractor_unavailable_or_insufficient_visible_text'}});continue;}
            if(signedReceiptMatchesCurrentSample(synchronized.receipt,{siteId:p.siteId,repository:p.repository,canonicalUrl:u,bodyExtractorVersion:requiredPublicExtractorVersion(u)??null},candidate)){
              const originalQs=rawOldQueue.filter(r=>canonicalKey(r.url)===key),originalVs=rawOldVisits.filter(v=>v.key===key),
                rawUnique=originalQs.length===1&&originalVs.length===1;
              const canonicalPolicy=rawUnique?verifiedNativeReceiptPolicy(originalQs[0],originalVs[0],at):null;
              if(canonicalPolicy===p.samplePolicyVersion&&originalVs[0]?.fullSha===p.fullSha&&originalVs[0].excerptSha===p.excerptSha&&old?.fullSha===p.fullSha&&q?.excerptSha===p.excerptSha){
                // A pre-existing formal same-version receipt wins. Never
                // replace or count a second grade for identical native input.
                changedSignedUrls.add(u);
                stages.push({kind:'local',outcome:{kind:'reuse',sample:{...s,...candidate},policy:p.samplePolicyVersion}});continue;
              }
              const sameBodyMigration=old?.fullSha===p.fullSha&&old.excerptSha!==p.excerptSha;
              if(originalQs.length>1||originalVs.length>1||!signedObservationReusable(synchronized,originalQs[0],originalVs[0],at)||sameBodyMigration&&!(canonicalPolicy===CLEF_SAMPLE_POLICY_V1&&p.samplePolicyVersion===CLEF_SAMPLE_POLICY_V3&&old!.valueRisk!>CLEF_REPAIR_MAX_VALUE_RISK)){
                stages.push({kind:'local',outcome:{kind:'signed_hold',sample:{...s,...candidate}}});continue;
              }
              stages.push({kind:'local',outcome:{kind:'signed_reuse',sample:{...s,...candidate},observation:synchronized}});continue;
            }
            // Current canonical body differs. Never transfer the score, and
            // never resend an already signed excerpt. Retire only on completion
            // of this local observation or an actually attempted native group.
            changedSignedUrls.add(u);
            if(candidate.fullSha===p.fullSha||candidate.excerptSha===p.excerptSha){
              stages.push({kind:'local',outcome:{kind:'no_send',sample:s,reason:'ambiguous_prior_state',recheckMismatch:true}});continue;
            }
          }
          const ownerLegacy=ownerLegacyByUrl.get(u);
          if(ownerLegacy){
            const candidate=s.completeArticle;
            if(ownerLegacy.record.sourceExtractorVersion){
              // The archived score covered the historical reading scope, not
              // the official V3 full text. Both current identities must match
              // the synchronization observation; never send an old profile.
              if(!candidate||!s.legacyReadingSha){stages.push({kind:'local',outcome:{kind:'render_miss',url:u,failure:'extractor_unavailable_or_insufficient_visible_text'}});continue;}
              const unchangedReading=s.legacyReadingSha===ownerLegacy.record.fullSha;
              const unchangedPublic=candidate.fullSha===ownerLegacy.currentPublicFullSha&&candidate.excerptSha===candidate.fullSha;
              if(unchangedReading&&unchangedPublic){
                const oq=rawOldQueue.filter(r=>canonicalKey(r.url)===key),ov=rawOldVisits.filter(v=>v.key===key);
                if(oq.length<=1&&ov.length<=1&&legacyOwnerObservationReusable(ownerLegacy,oq[0],ov[0],at)){
                  stages.push({kind:'local',outcome:{kind:'owner_legacy_reuse',sample:{...s,...candidate},observation:ownerLegacy}});continue;
                }
                stages.push({kind:'local',outcome:{kind:'signed_hold',sample:s}});continue;
              }
              if(unchangedPublic){stages.push({kind:'local',outcome:{kind:'render_miss',url:u,failure:'extractor_unavailable_or_insufficient_visible_text'}});continue;}
              ownerLegacyRemaining.set(u,{...ownerLegacy,invalidatedAt:capturedAt,invalidatedFullSha:candidate.fullSha});
              // A header/wrapper change is not a new reading-body assessment.
              if(unchangedReading){stages.push({kind:'local',outcome:{kind:'no_send',sample:{...s,...candidate},reason:'ambiguous_prior_state',recheckMismatch:true}});continue;}
              // Actual distinct reading + official text can use the ordinary
              // new-version lane below.
            }else{
            // Full hash matches the old owner record: never resend that body,
            // regardless of whether the old record is formal or can be renewed.
            if(s.fullSha===ownerLegacy.record.fullSha||candidate?.fullSha===ownerLegacy.record.fullSha){
              const oq=rawOldQueue.filter(r=>canonicalKey(r.url)===key),ov=rawOldVisits.filter(v=>v.key===key);
              if(candidate&&candidate.fullSha===ownerLegacy.record.fullSha&&candidate.excerptSha===ownerLegacy.record.fullSha&&
                oq.length<=1&&ov.length<=1&&legacyOwnerObservationReusable(ownerLegacy,oq[0],ov[0],at)){
                stages.push({kind:'local',outcome:{kind:'owner_legacy_reuse',sample:{...s,...candidate},observation:ownerLegacy}});continue;
              }
              stages.push({kind:'local',outcome:{kind:'signed_hold',sample:s}});continue;
            }
            // A real changed public body invalidates current owner quality;
            // keep the historical record and allow ordinary distinct samples.
            ownerLegacyRemaining.set(u,{...ownerLegacy,invalidatedAt:capturedAt,invalidatedFullSha:candidate?.fullSha??s.fullSha});
            }
          }
          const vCount=rawOldVisits.filter(v=>v.key===key).length,qCount=rawOldQueue.filter(r=>canonicalKey(r.url)===key).length;
          // Exact old q/visit authority is not synthesized from a restored q.
          const actualOldQ=qCount===1?q:undefined;
          if(fullMode){
            const oldPolicy=knownSamplePolicy(old?.samplePolicyVersion),expectedExtractor=requiredPublicExtractorVersion(u);
            const sameLegacy=oldPolicy===CLEF_SAMPLE_POLICY_V1&&old?.fullSha===s.fullSha&&old.excerptSha===s.excerptSha&&(!expectedExtractor||old.bodyExtractorVersion===expectedExtractor)&&old.scoredAt&&typeof old.valueRisk==='number'&&typeof old.claimRisk==='number'&&old.scoreRubricVersion===CLEF_REPAIR_RUBRIC&&!old.lastNativeAttempt;
            const exact=old&&actualOldQ?verifiedNativeReceiptPolicy(actualOldQ,old,at):null;
            const sameFull=oldPolicy===CLEF_SAMPLE_POLICY_V3&&exact===CLEF_SAMPLE_POLICY_V3&&!!old&&!!s.completeArticle&&s.completeArticle.fullSha===old.fullSha&&old.excerptSha===s.completeArticle.excerptSha&&!old.lastNativeAttempt&&old.pendingScoreReason===undefined;
            // An early slot is ONLY for the previously failed exact live body.
            // A different body may use the normal due/release lane later.
            if(old&&earlyRecheck(old)&&at-Date.parse(old.at)<30*86400000&&!allPriorityKeys.has(key)&&!sameLegacy){
              stages.push({kind:'local',outcome:{kind:'no_send',sample:s,reason:'ambiguous_prior_state',recheckMismatch:true}});continue;
            }
            // An unchanged public V1 FAIL may enter exactly one distinct full
            // V3 evaluation. The previous grade remains as a legacy witness.
            // Ineligible/identical/oversize/known text reuses the old grade;
            // its actual render refreshes visit.at, ending early selection.
            const recheck=!!sameLegacy&&oldFailureKeys.has(key)&&!!s.completeArticle&&
              s.completeArticle.excerptSha!==s.excerptSha&&!windowSeen.has(s.completeArticle.excerptSha);
            if((sameLegacy&&!recheck)||sameFull){stages.push({kind:'local',outcome:{kind:'reuse',sample:s,policy:sameFull?CLEF_SAMPLE_POLICY_V3:CLEF_SAMPLE_POLICY_V1}});continue;}
            // Otherwise normal fresh-native indication remains unchanged.
            if(oldPolicy===CLEF_SAMPLE_POLICY_V3&&!s.completeArticle){stages.push({kind:'local',outcome:{kind:'no_send',sample:s,reason:'ambiguous_prior_state'}});continue;}
            const full=s.completeArticle;
            const useFull=!!full&&(oldPolicy===CLEF_SAMPLE_POLICY_V3||full.excerptSha!==s.excerptSha)&&(!old?.scoredAt||oldPolicy===CLEF_SAMPLE_POLICY_V3||!!old.legacyV1||exact===CLEF_SAMPLE_POLICY_V1)&&(!old||oldPolicy===CLEF_SAMPLE_POLICY_V3||old.valueRisk===undefined||old.valueRisk>CLEF_REPAIR_MAX_VALUE_RISK||old.fullSha!==s.fullSha);
            const chosen:NativeSample=useFull?{ok:true,url:u,...full}:s;
            // Known attempted/observed text, including retained legacy witnesses, is not a new provider request.
            if(windowSeen.has(chosen.excerptSha)||old?.lastNativeAttempt?.excerptSha===chosen.excerptSha){stages.push({kind:'local',outcome:{kind:'no_send',sample:chosen,reason:'known_excerpt_without_exact_receipt'}});continue;}
            let legacy=old?.legacyV1;
            if(useFull&&oldPolicy===CLEF_SAMPLE_POLICY_V1&&old&&actualOldQ&&exact===CLEF_SAMPLE_POLICY_V1&&!legacy){legacy={at:old.at,scoredAt:old.scoredAt!,fullSha:old.fullSha!,excerptSha:old.excerptSha!,valueRisk:old.valueRisk!,claimRisk:old.claimRisk!,scoreRubricVersion:old.scoreRubricVersion!,...(old.bodyExtractorVersion?{bodyExtractorVersion:old.bodyExtractorVersion}:{})};}
            if(useFull&&oldPolicy===CLEF_SAMPLE_POLICY_V1&&old?.scoredAt&&!legacy){stages.push({kind:'local',outcome:{kind:'no_send',sample:chosen,reason:'ambiguous_prior_state'}});continue;}
            stages.push({kind:'native',sample:{...chosen,...(legacy?{legacyV1:legacy}:{})}});windowSeen.add(chosen.excerptSha);continue;
          }
          const decision=classifyV2Observation(s,old,actualOldQ,requiredPublicExtractorVersion(u),capturedAt,vCount<=1&&qCount<=1,windowSeen);
          if(decision.kind==='blocked'){
            if(decision.reason==='invalid_v2_sample'){stages.push({kind:'blocked',reason:decision.reason});continue;}
            // Known-no-send is a completed local observation, not an eligible
            // unattempted inference. No score or cooldown is fabricated.
            stages.push({kind:'local',outcome:{kind:'no_send',sample:s,reason:decision.reason}});continue;
          }
          if(decision.kind==='reuse'){stages.push({kind:'local',outcome:{kind:'reuse',sample:s,policy:decision.policy}});continue;}
          stages.push({kind:'native',sample:{...s,...(decision.legacyV1?{legacyV1:decision.legacyV1}:{})}});
          // Never score equivalent standardized samples twice within one window.
          windowSeen.add(s.excerptSha);
        }
        const attempt=async(group:readonly NativeSample[],expanded:number,size:number)=>{
          const stop=stopCause();if(stop)return {kind:'unattempted' as const,reason:stop};
          if(bytes+size>MAX_INPUT_BYTES){localStopCause='remaining_input_bytes';return {kind:'unattempted' as const,reason:localStopCause};}
          if(!config.budgetDay||!canSpendEditorialBudget(spentNeurons,config.budgetDay,clock())){haltCause='editorial_daily_budget';return {kind:'unattempted' as const,reason:haltCause};}
          // Existing full-document proof must reserve possible new rows and
          // failure tuples before invoking the provider. This is a pure
          // callback over already-read state, not another database request.
          const worstSuccess=new Map(history),worstQueue=new Map(qmap),worstFailure=new Map(history);
          let prospectiveAdmission:EditorialSampleAdmission|undefined;
          for(let ordinal=0;ordinal<group.length;ordinal++){const s=group[ordinal];const r=newRows(s,{valueRisk:0.12345678901234567,claimRisk:0.12345678901234567,native:{cached:false,inputTokens:9007199254740991,estimatedNeurons:0.0000012345678901234567,requestSha:'f'.repeat(64),responseSha:'f'.repeat(64),cardinality:group.length,ordinal}},capturedAt);worstSuccess.set(r.key,r.v);worstQueue.set(r.key,r.q);worstFailure.set(r.key,failedVisit(s,true));if(pilot)prospectiveAdmission=witness(s,r.v);}
          let capacity=false;
          try{
            const success={...base,queue:[...worstQueue.values()],visits:[...worstSuccess.values()],...(prospectiveAdmission?{samplePolicyAdmission:prospectiveAdmission}:{})};
            const failure={...base,queue:[...qmap.values()],visits:[...worstFailure.values()]};
            capacity=pilot?pilotPermit()&&group.length===1&&group[0].url===pilot.proof.url&&
              pilot.reserveStorage({success:finish(success),failure:finish(failure)}):
              fullMode?options.reserveFullPolicyStorage!({success:finish(success),failure:finish(failure)})===true:offlineAll!.reserveStorage(origin,{success,failure})===true;
          }catch{}
          if(!capacity){
            localStopCause='digest_capacity_unverified';return {kind:'unattempted' as const,reason:localStopCause};
          }
          const policy=fullMode?knownSamplePolicy(group[0].samplePolicyVersion)!:CLEF_SAMPLE_POLICY_V2;
          const body=JSON.stringify(editorialNativeRequest(group.map(s=>s.excerpt),policy));
          // Recheck time and stop after synchronous preflight, then reserve
          // exactly once for the actual existing workflow attempt.
          if(stopCause()||!canSpendEditorialBudget(spentNeurons,config.budgetDay,clock())){haltCause=stopCause()??'editorial_daily_budget';return {kind:'unattempted' as const,reason:haltCause};}
          let token:string;
          try{token=await config.tokenProvider!();}catch{haltCause='portal_or_oidc_unavailable';return {kind:'unattempted' as const,reason:haltCause};}
          // OIDC may have crossed the UTC boundary. No native group has
          // started yet; record neither request count nor pending visits.
          if(stopCause()||!canSpendEditorialBudget(spentNeurons,config.budgetDay,clock())){haltCause=stopCause()??'editorial_daily_budget';return {kind:'unattempted' as const,reason:haltCause};}
          if(!pilotIdentity())return {kind:'unattempted' as const,reason:'sample_policy_snapshot_unverified'};
          if(pilot&&!pilotPermit())return {kind:'unattempted' as const,reason:'sample_policy_scope_changed'};
          requests++;bytes+=size;spentNeurons+=EDITORIAL_REQUEST_RESERVE;
          for(const sample of group)assessed.add(sample.excerptSha);
          const count=base.scoreRequestAttemptsByCardinality!;count[group.length-1]=(count[group.length-1]??0)+1;
          if(releasePriority)base.releasePrioritySingletonAttempts!++;
          try{
            const res=await fetcher(PORTAL,{method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),headers:{authorization:'Bearer '+token,'content-type':'application/json'},body});
            if(!res.ok){
              const allowedReasons=new Set(['FREE_CONFIGURATION_REQUIRED','FREE_LIMIT_OR_RATE_LIMIT','PROVIDER_UNAVAILABLE','INVALID_PROVIDER_RESPONSE','BUSY','INVALID_OR_UNSANITIZED_INPUT','INPUT_LIMIT','run_budget','busy']);let code='';
              try{const raw=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await readBoundedBytes(res)));const candidate=raw?.reason??raw?.error;if(typeof candidate==='string'&&allowedReasons.has(candidate))code=candidate;}catch{}
              const error='portal_http_'+res.status+(code?'_'+code:'');
              if(res.status===503&&['PROVIDER_UNAVAILABLE','BUSY','INVALID_PROVIDER_RESPONSE'].includes(code)){transientFailures++;if(transientFailures>=2)haltCause=error;}
              else if([401,402,403,429,503].includes(res.status))haltCause=error;
              return {kind:'attempted_failure' as const,reason:error};
            }
            const reject=(reason:string,cachedUnknown=false)=>{haltCause=reason;return {kind:'attempted_failure' as const,reason,cachedUnknown};};
            let responseBytes:Buffer,json:any;
            try{responseBytes=await readBoundedBytes(res);json=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(responseBytes));}catch{return reject('invalid_portal_response');}
            const answers=json?.results;
            if(!Array.isArray(answers)||answers.length!==group.length||Array.from(answers).some(a=>!a||![a.valueRisk,a.claimRisk].every(n=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=1)))return reject('invalid_portal_response');
            if(!isNativeRepairRubric(json)||(policy===CLEF_SAMPLE_POLICY_V3?json.samplePolicyVersion!==CLEF_SAMPLE_POLICY_V3||Object.keys(json).length!==11||!['mode','model','advisoryOnly','cached','inputTokens','estimatedNeurons','check','rubricVersion','primaryRisk','results','samplePolicyVersion'].every(k=>Object.hasOwn(json,k))||answers.some(a=>Object.keys(a).length!==2):Object.hasOwn(json,'samplePolicyVersion')))return reject('rubric_unconfirmed');
            if(json.cached!==false)return reject('cached_or_unknown_receipt',json.cached===true);
            if(!Number.isSafeInteger(json.inputTokens)||json.inputTokens<=0||(policy===CLEF_SAMPLE_POLICY_V3&&json.inputTokens>clefV3InputTokenCeiling(expanded,size))||typeof json.estimatedNeurons!=='number'||!Number.isFinite(json.estimatedNeurons)||json.estimatedNeurons<0||json.estimatedNeurons!==json.inputTokens*3455/1_000_000)return reject('native_meter_unconfirmed');
            base.inputTokens!+=json.inputTokens;base.estimatedNeurons!+=json.estimatedNeurons;
            spentNeurons+=Math.max(json.estimatedNeurons,json.inputTokens*3455/1_000_000)-EDITORIAL_REQUEST_RESERVE;
            transientFailures=0;
            const dayChanged=editorialBudgetDay(clock())!==config.budgetDay;
            if(dayChanged)haltCause='editorial_daily_budget';
            // Bind every fresh row to this actual uncached metered group.
            // Hash exact wire request JSON and response bytes; no raw provider
            // text or private payload is stored in the digest.
            const requestSha=createHash('sha256').update(body).digest('hex');
            const responseSha=createHash('sha256').update(responseBytes).digest('hex');
            const boundAnswers:Answer[]=answers.map((a:any,ordinal:number)=>({valueRisk:a.valueRisk,claimRisk:a.claimRisk,native:{cached:false,inputTokens:json.inputTokens,estimatedNeurons:json.estimatedNeurons,requestSha,responseSha,cardinality:group.length,ordinal}}));
            if(boundAnswers.some(a=>!validNativeSampleReceipt(a.native)))return reject('native_meter_unconfirmed');
            return {kind:'success' as const,answers:boundAnswers,...(dayChanged?{stopAfter:haltCause}:{})};
          }catch{haltCause='portal_or_oidc_unavailable';return {kind:'attempted_failure' as const,reason:haltCause};}
        };
        // Only completed local observations and actually attempted native
        // groups can advance hint cooldown. A fetched but budget-unattempted
        // row stays immediately eligible for the next normal allocation.
        const observeHint=(u:string,sha:string|null)=>{if(fullMode&&options.recheckHints)options.onRecheckHintObservation?.(u,hintCanonicalUrls.has(u)?sha:null);};
        const prefix=await runStagedNativePrefix(stages,attempt,local=>{
          if(local.kind==='signed_hold'){samplePolicyDeferrals.ambiguous_prior_state=(samplePolicyDeferrals.ambiguous_prior_state??0)+1;return;}
          observeHint(local.kind==='render_miss'?local.url:local.sample.url,local.kind==='render_miss'?null:local.sample.fullSha);
          if(local.kind==='owner_legacy_reuse'){
            ownerLegacyRemaining.set(local.sample.url,{...local.observation,observedAt:capturedAt,invalidatedAt:null,invalidatedFullSha:null});
            base.legacyOwnerReused=(base.legacyOwnerReused??0)+1;return;
          }
          if(local.kind==='render_miss'){if(local.failure==='non_article_collection'){observeCollection(local.url);return;}const key=canonicalKey(local.url),old=history.get(key);if(pilot&&old)history.set(key,{...old,unavailable:true,pendingScoreReason:'render_unavailable'});else remember(local.url,{...old,unavailable:true,pendingScoreReason:'render_unavailable'});return;}
          if(changedSignedUrls.has(local.sample.url))signedRemaining.delete(local.sample.url);
          if(local.kind==='signed_reuse'){
            const key=canonicalKey(local.sample.url),prior=history.get(key),priorQ=qmap.get(key),p=local.observation.receipt.payload;
            const rows=observationToNativeRows({...local.observation,observedAt:capturedAt},key);
            const legacy=p.samplePolicyVersion===CLEF_SAMPLE_POLICY_V3&&prior&&priorQ&&prior.fullSha===p.fullSha&&prior.excerptSha!==p.excerptSha&&
              prior.valueRisk!>CLEF_REPAIR_MAX_VALUE_RISK&&verifiedNativeReceiptPolicy(priorQ,prior,at)===CLEF_SAMPLE_POLICY_V1&&!prior.lastNativeAttempt?
              {at:prior.at,scoredAt:prior.scoredAt!,fullSha:prior.fullSha,excerptSha:prior.excerptSha!,valueRisk:prior.valueRisk!,claimRisk:prior.claimRisk!,scoreRubricVersion:CLEF_REPAIR_RUBRIC,...(prior.bodyExtractorVersion?{bodyExtractorVersion:prior.bodyExtractorVersion}:{})}:undefined;
            history.set(key,{...rows.v,signedPublicReceiptId:p.receiptId,...(prior?.routingObservation?{routingObservation:prior.routingObservation}:{}),...(legacy?{legacyV1:legacy}:{})});
            qmap.set(key,rows.q);signedRemaining.delete(local.sample.url);base.reused!++;base.signedPublicReused=(base.signedPublicReused??0)+1;return;
          }
          if(local.kind==='no_send'){
            samplePolicyDeferrals[local.reason]=(samplePolicyDeferrals[local.reason]??0)+1;
            const s=local.sample,key=canonicalKey(s.url),old=history.get(key);
            // This exact source observation proved changed full text with an
            // already assessed excerpt. Preserve the old timestamp/risk and
            // grade as history; mark pending without starting a new cooldown.
            if(old&&local.recheckMismatch)history.set(key,{...old,unavailable:true,pendingScoreReason:old.fullSha!==s.fullSha?'content_changed':'rubric_unconfirmed'});
            else if(old&&old.fullSha!==s.fullSha&&(fullMode||pilot||old.excerptSha===s.excerptSha))history.set(key,{...old,unavailable:true,pendingScoreReason:'content_changed'});
            return;
          }
          const s=local.sample,k=canonicalKey(s.url),old=history.get(k)!,q=qmap.get(k)!;
          // Preserve V1 absence/identity and original historic grade; do not
          // turn identical standardized text into a new V2 receipt.
          if(fullMode&&local.policy===CLEF_SAMPLE_POLICY_V1){store(s.url,s,old.valueRisk!,old.claimRisk!,old.scoredAt!,old.scoreRubricVersion);}
          else {remember(s.url,{...old});qmap.set(k,{...q,observedAt:capturedAt});}
          base.reused!++;
        },(group,answers)=>{
          for(let i=0;i<group.length;i++){const s=group[i],r=newRows(s,answers[i],capturedAt);observeHint(s.url,s.fullSha);if(changedSignedUrls.has(s.url))signedRemaining.delete(s.url);history.set(r.key,r.v);qmap.set(r.key,r.q);assessed.add(s.excerptSha);if(pilot)base.samplePolicyAdmission=witness(s,r.v);
            options.onFreshPublicScore?.({url:s.url,fullSha:s.fullSha,excerptSha:s.excerptSha,valueRisk:answers[i].valueRisk,claimRisk:answers[i].claimRisk});}
          base.scored+=group.length;if(releasePriority)base.releasePrioritySingletonScored!+=group.length;
        },(group,failure)=>{
          for(const s of group){observeHint(s.url,s.fullSha);if(changedSignedUrls.has(s.url))signedRemaining.delete(s.url);history.set(canonicalKey(s.url),failedVisit(s,!!failure.cachedUnknown));assessed.add(s.excerptSha);}
        },i=>{const stage=stages[i];advance(batch[i],stage.kind==='local'&&stage.outcome.kind==='no_send');});
        if(prefix.reason){reason=prefix.reason;return false;}
      }
      return true;
      };
      if(pilot){
        for(let i=0;i<selected.length;){
          if(stopCause()){reason='run_budget_or_provider_stop';break;}
          if(target(selected[i])){
            const u=selected[i++];
            if(!pilotPermit()||u!==pilot.proof.url||editorialBudgetDay(clock())!==pilot.proof.utcDay||reason==='rubric_unconfirmed'){
              samplePolicyDeferrals.ambiguous_prior_state=(samplePolicyDeferrals.ambiguous_prior_state??0)+1;advance(u,true);continue;
            }
            if(!await runV2Segment([u]))break;
          }else{
            const start=i;while(i<selected.length&&!target(selected[i]))i++;
            if(!await runV1Segment(selected.slice(start,i)))break;
          }
        }
      }else await runV2Segment(selected);
      if(!pilotIdentity())return preserveSnapshot();
      const done=base.scored+(base.reused??0);
      return finish({...base,status:reason?(done?'partial':'failed'):done===selected.length?'sampled':'partial',cursor,routeCursors,
        queue:[...qmap.values()].sort((a,b)=>b.valueRisk-a.valueRisk||b.claimRisk-a.claimRisk||a.url.localeCompare(b.url)),
        visits:[...history.values()].sort((a,b)=>b.at.localeCompare(a.at)),
        // A null pair clears the previous lane marker; it is not a visit,
        // score, hold or authority. Keep this diagnostic bounded to two keys.
        ...(!fullMode&&(offlineAll||previous&&Object.hasOwn(previous,'samplePolicyDeferredCursors')||deferredCursors.article||deferredCursors.unknown||Object.keys(samplePolicyDeferrals).length)?{samplePolicyDeferredCursors:{...deferredCursors}}:{}),...(!fullMode&&Object.keys(samplePolicyDeferrals).length?{samplePolicyDeferrals}:{}),
        ...(Object.keys(renderDiagnostics).length?{renderDiagnostics}:{}),...((localStopCause??stopCause())?{stopCause:localStopCause??stopCause()}:{}),...(reason?{reason}:done?{}:{reason:'no_eligible_rendered_text'})});
    }

    async function runV1Segment(segment:string[]):Promise<boolean>{
    for(let offset=0;offset<segment.length;){
      if(stopCause()){reason='run_budget_or_provider_stop';return false;}
      // Verified recent releases form a bounded prefix of segment URLs.
      // When a changed prefix page actually needs a new score, use the same
      // one-excerpt input as the editing check. This is not another check:
      // exact-text reuse below still wins, and all ordinary pages stay packed.
      const releasePriority=priorityKeys.has(canonicalKey(segment[offset]));
      const width=releasePriority?1:MAX_PAGES;
      const batch=segment.slice(offset,offset+width-samples.length);
      offset+=batch.length;sinceReceipt.push(...batch);
      const fetched=await fetchWindow(batch,CLEF_SAMPLE_POLICY_V1);
      base.attempted+=batch.length;
      for(let i=0;i<batch.length;i++){
        const u=batch[i],s=fetched[i],old=history.get(canonicalKey(u));
        if(s.ok===false){
          renderDiagnostics[s.failure]=(renderDiagnostics[s.failure]??0)+1;
          if(s.failure==='non_article_collection'){observeCollection(u);continue;}
          remember(u,{...old,unavailable:true,...(options.queueRouting?{pendingScoreReason:'render_unavailable'} as const:{})});continue;
        }
        const expectedExtractor=requiredPublicExtractorVersion(u);
        const sameText=old?.fullSha===s.fullSha&&old.excerptSha===s.excerptSha&&(!expectedExtractor||old.bodyExtractorVersion===expectedExtractor);
        if(old?.annotatedCollection&&(old.fullSha===s.fullSha||old.excerptSha===s.excerptSha)){
          history.set(canonicalKey(u),{...old,unavailable:true,pendingScoreReason:'rubric_unconfirmed'});continue;
        }
        if(sameText&&old.scoredAt&&typeof old.valueRisk==='number'&&typeof old.claimRisk==='number'&&
          (!options.queueRouting||old.scoreRubricVersion===CLEF_REPAIR_RUBRIC)){
          store(u,s,old.valueRisk,old.claimRisk,old.scoredAt,old.scoreRubricVersion);base.reused!++;continue;
        }
        if(options.queueRouting){
          // Preserve the old grade; an unsampled current text must not inherit it.
          remember(u,{...old,unavailable:true,pendingScoreReason:old?.fullSha&&!sameText?'content_changed':'rubric_unconfirmed'});
        }else if(old?.fullSha&&!sameText){
          qmap.delete(canonicalKey(u));history.delete(canonicalKey(u));
        }
        samples.push(s);
      }
      // Flush a short tail, and retain the old small-batch opportunity near
      // the byte cap rather than holding it for a request that might not fit.
      if(!releasePriority&&samples.length>0&&samples.length<MAX_PAGES&&offset<segment.length&&bytes+16000<=MAX_INPUT_BYTES)continue;
      if(samples.length){
        const body=JSON.stringify({nonSensitive:true,excerpts:samples.map(s=>s.excerpt)}),size=Buffer.byteLength(body);
        if(size>16000||bytes+size>MAX_INPUT_BYTES){reason='run_budget';localStopCause=size>16000?'request_body_size':'remaining_input_bytes';return false;}
        if(config.budgetDay&&!canSpendEditorialBudget(spentNeurons,config.budgetDay,clock())){haltCause=reason='editorial_daily_budget';return false;}
        requests++;bytes+=size;spentNeurons+=EDITORIAL_REQUEST_RESERVE;
        const attemptsBySize=base.scoreRequestAttemptsByCardinality!;
        attemptsBySize[samples.length-1]=(attemptsBySize[samples.length-1]??0)+1;
        if(releasePriority)base.releasePrioritySingletonAttempts!++;
        try{
          const token=await config.tokenProvider!();
          const res=await fetcher(PORTAL,{method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),headers:{authorization:'Bearer '+token,'content-type':'application/json'},body});
          if(!res.ok){
            // Only fixed reason codes are persisted; never store response bodies or credentials.
            const allowedReasons=new Set(['FREE_CONFIGURATION_REQUIRED','FREE_LIMIT_OR_RATE_LIMIT','PROVIDER_UNAVAILABLE','INVALID_PROVIDER_RESPONSE','BUSY','INVALID_OR_UNSANITIZED_INPUT','INPUT_LIMIT','run_budget','busy']);
            let code='';
            try{const raw=await res.json();const candidate=raw?.reason??raw?.error;if(typeof candidate==='string'&&allowedReasons.has(candidate))code=candidate;}catch{}
            reason='portal_http_'+res.status+(code?'_'+code:'');
            // Never retry permission, free-quota or run-budget denials. A transient provider
            // failure may be retried once by the next ordinary site, within the same caps.
            if(res.status===503&&['PROVIDER_UNAVAILABLE','BUSY','INVALID_PROVIDER_RESPONSE'].includes(code)){
              transientFailures++;
              if(transientFailures>=2)haltCause=reason;
            }else if([401,402,403,429,503].includes(res.status))haltCause=reason;
            return false;
          }
          const json=await res.json(),answers=json?.results;
          if(json?.mode!=='advisory'||json?.advisoryOnly!==true||!Array.isArray(answers)||answers.length!==samples.length||answers.some(a=>!a||![a.valueRisk,a.claimRisk].every(n=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=1))){reason='invalid_portal_response';return false;}
          const rubric=options.queueRouting&&isNativeRepairRubric(json)?CLEF_REPAIR_RUBRIC:undefined;
          for(let i=0;i<samples.length;i++){
            const s=samples[i];
            // Do not let an older/mismatched provider replace a known historic v3 receipt.
            if(options.queueRouting&&!rubric&&history.get(canonicalKey(s.url))?.scoreRubricVersion===CLEF_REPAIR_RUBRIC)continue;
            store(s.url,s,answers[i].valueRisk,answers[i].claimRisk,capturedAt,rubric);
            // Observation only. V1 review semantics and old/cached accounting stay unchanged.
            if(rubric&&json.cached===false&&Number.isSafeInteger(json.inputTokens)&&json.inputTokens>0&&
              json.estimatedNeurons===json.inputTokens*3455/1_000_000)
              options.onFreshPublicScore?.({url:s.url,fullSha:s.fullSha,excerptSha:s.excerptSha,valueRisk:answers[i].valueRisk,claimRisk:answers[i].claimRisk});
          }
          transientFailures=0;
          // A syntactically valid advisory reply may come from an older or
          // different rubric. Keep its accounting/history as before, but in repair
          // mode don't report it as a newly scored current check (or a sampled run).
          if(!options.queueRouting||rubric){
            base.scored+=samples.length;
            if(releasePriority)base.releasePrioritySingletonScored!+=samples.length;
          }else reason='rubric_unconfirmed';
          if(Number.isSafeInteger(json.inputTokens)&&json.inputTokens>=0)base.inputTokens!+=json.inputTokens;
          if(typeof json.estimatedNeurons==='number'&&Number.isFinite(json.estimatedNeurons)&&json.estimatedNeurons>=0){
            base.estimatedNeurons!+=json.estimatedNeurons;
            // Use the larger of reported neurons and the token-price conversion;
            // missing metering never refunds the reservation.
            if(Number.isSafeInteger(json.inputTokens)&&json.inputTokens>=0)spentNeurons+=Math.max(json.estimatedNeurons,json.inputTokens*3455/1_000_000)-EDITORIAL_REQUEST_RESERVE;
          }
        }catch{haltCause=reason='portal_or_oidc_unavailable';return false;}
      }
      // Priority revisits must not jump the ordinary rotation cursor.
      for(const u of sinceReceipt){
        if(allPriorityKeys.has(canonicalKey(u)))continue;
        cursor=u;
        const lane=articleRoute(u);if(lane!=='utility'){routeCursors[lane]=u;if(mixed)deferredCursors[lane]=null;}
      }
      samples.length=0;sinceReceipt.length=0;
    }
      return true;
    }
    await runV1Segment(selected);
    const sorted=[...qmap.values()].sort((a,b)=>b.valueRisk-a.valueRisk||b.claimRisk-a.claimRisk||a.url.localeCompare(b.url));
    const latest=[...history.values()].sort((a,b)=>b.at.localeCompare(a.at));
    const done=base.scored+(base.reused??0);
    return finish({...base,status:reason?(done?'partial':'failed'):done===selected.length?'sampled':'partial',cursor,routeCursors,queue:sorted,visits:latest,...(Object.keys(renderDiagnostics).length?{renderDiagnostics}:{ }),...((localStopCause??stopCause())?{stopCause:localStopCause??stopCause()}:{}),...(reason?{reason}:done?{}:{reason:'no_eligible_rendered_text'})});
  }
}
