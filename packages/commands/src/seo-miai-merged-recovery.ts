import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { SeoTaskRecord } from '../../db/src/site-operations-schema.js';
import { hasRecordedSeoTaskRefusal } from './seo-task-refusal.js';

// One explicitly reviewed historical receipt, not general interrupted-write
// authority. Never change this tuple to admit another Task without a separate
// review. History, CP, original revision and expired original lease are exact.
const ORIGINAL = {
  "id": "seo-miai-werewolf-first-table-20261216",
  "title": "人狼の初対面3場面を描き分け、カフェの相席・人狼卓・予約の違いを明示",
  "siteId": "miai-no-atode",
  "repo": "nomuonji/miai-no-atode",
  "status": "in_progress",
  "revision": 4,
  "executionClaim": {
    "expiresAt": "2026-12-16T00:04:51.368Z",
    "claimedAt": "2026-12-15T23:30:02.251Z",
    "heartbeatAt": "2026-12-15T23:34:51.368Z",
    "actor": "chatgpt_seo_worker",
    "runId": "miai-3s-20261216-direct-04475a0"
  },
  "gitOperationCheckpoint": {
    "branch": "seo/seo-miai-werewolf-first-table-20261216",
    "detail": "Direct-Repo-Batch: v1\nVerified one exact commit e2d438e6971ff5ebcfe05f35b1c5e1df46ba1b2f tree 415f5337d0240dc011932110c01c09504cf17a5f parent 04475a093cdc2d6c7624e1a6012babe5a95fc3c0, 1 file src/data/worstEncounters.json @ 800b534a0154ec3885f247a57e0c34fb3a9282e4, 3 entries. Final Clef and native content checks recorded in executionSummary. PR and public build pending.",
    "headSha": "e2d438e6971ff5ebcfe05f35b1c5e1df46ba1b2f",
    "updatedAt": "2026-12-15T23:34:49.328Z",
    "phase": "handoff_intent",
    "transport": "verified_branch",
    "baseSha": "04475a093cdc2d6c7624e1a6012babe5a95fc3c0",
    "paths": [
      "src/data/worstEncounters.json"
    ],
    "runId": "miai-3s-20261216-direct-04475a0"
  },
  "deliveryHandoff": {
    "baseSha": null,
    "state": "none",
    "validationSummary": "",
    "lastError": "",
    "updatedAt": null,
    "handedOffAt": null,
    "branch": null,
    "prUrl": null,
    "prNumber": null,
    "headSha": null
  },
  "resultCommitSha": null,
  "completedAt": null,
  "deploymentVerification": {
    "detail": "Production verification has not been recorded yet.",
    "deployedCommitSha": null,
    "status": "pending",
    "checkedAt": null,
    "productionUrl": "https://miai.antonbase.com/deai-wa-saiaku/jinrou-sunday/"
  },
  "targetUrls": [
    "https://miai.antonbase.com/deai-wa-saiaku/jinrou-sunday/",
    "https://miai.antonbase.com/deai-wa-saiaku/jinrou-ajitobell/",
    "https://miai.antonbase.com/deai-wa-saiaku/werewolf/",
    "https://miai.antonbase.com/deai/werewolf/",
    "https://miai.antonbase.com/deai-wa-saiaku/"
  ],
  "acceptanceChecks": [
    {
      "containsText": "人狼卓の予約ではない",
      "url": "https://miai.antonbase.com/deai-wa-saiaku/jinrou-sunday/",
      "internalLinks": []
    },
    {
      "containsText": "水曜・日曜の19〜23時",
      "internalLinks": [],
      "url": "https://miai.antonbase.com/deai-wa-saiaku/jinrou-ajitobell/"
    },
    {
      "containsText": "店からの連絡で予約確定",
      "url": "https://miai.antonbase.com/deai-wa-saiaku/werewolf/",
      "internalLinks": []
    },
    {
      "containsText": "人狼卓の予約ではない",
      "url": "https://miai.antonbase.com/deai/werewolf/",
      "internalLinks": [
        "https://miai.antonbase.com/deai-wa-saiaku/jinrou-sunday/",
        "https://miai.antonbase.com/deai-wa-saiaku/jinrou-ajitobell/",
        "https://miai.antonbase.com/deai-wa-saiaku/werewolf/"
      ]
    },
    {
      "containsText": "人狼HOUSE梅田店",
      "internalLinks": [
        "https://miai.antonbase.com/deai-wa-saiaku/werewolf/"
      ],
      "url": "https://miai.antonbase.com/deai-wa-saiaku/"
    }
  ],
  "history": [
    {
      "event": "ready",
      "detail": "Evidence-backed SEO task recorded in Sites Operator for later implementation; no GitHub Issue required.",
      "at": "2026-12-15T23:29:47.675Z",
      "actor": "chatgpt_seo_worker"
    },
    {
      "detail": "Claimed execution with ephemeral run miai-3s-20261216-direct-04475a0; lease expires 2026-12-16T00:00:02.251Z.",
      "event": "worker_claimed",
      "at": "2026-12-15T23:30:02.251Z",
      "actor": "chatgpt_seo_worker"
    },
    {
      "at": "2026-12-15T23:32:54.623Z",
      "detail": "Direct-Repo-Batch: v1\nAuthorized one-file three-row repair on 04475a093cdc2d6c7624e1a6012babe5a95fc3c0; direction 008661e6-bbe8-43d6-9454-fcddc3ffdac0. Production not yet changed.",
      "event": "git_operation_started",
      "actor": "chatgpt_seo_worker"
    },
    {
      "detail": "Read back e2d438e6971ff5ebcfe05f35b1c5e1df46ba1b2f, exact one-file diff and native gate; ready for seo/seo-miai-werewolf-first-table-20261216 at this SHA only.",
      "event": "git_handoff_intent",
      "actor": "chatgpt_seo_worker",
      "at": "2026-12-15T23:34:51.368Z"
    }
  ],
  "articleIds": [],
  "gitOperationCheckpointRequired": true
} as const;
export const MIAI_MERGED_RECOVERY_ID = ORIGINAL.id;
export const MIAI_MERGED_RECOVERY_EVENT = 'direct_repository_batch_reconciled';
const actor = 'seo_interrupted_recovery';
const repo = ORIGINAL.repo;
const branch = ORIGINAL.gitOperationCheckpoint.branch;
const base = ORIGINAL.gitOperationCheckpoint.baseSha;
const head = ORIGINAL.gitOperationCheckpoint.headSha;
const path = ORIGINAL.gitOperationCheckpoint.paths[0];
const merge = '814477b80f97507adc951f8165e32b35a46a34a5';
const tree = '415f5337d0240dc011932110c01c09504cf17a5f';
const blob = '800b534a0154ec3885f247a57e0c34fb3a9282e4';
const baseBlob = '3f295fe39e9d073fa9fc140baf75b4f8f40b680c';
const prNumber = 52;
const prUrl = 'https://github.com/'+repo+'/pull/'+prNumber;
const mergedAt = '2026-12-15T23:35:34Z';
const productionUrl = 'https://miai.antonbase.com/';
const publicDetail = 'public HTTP/body/canonical passed for 5 HTML target(s); 0 sitemap XML target(s) checked; explicit text/link acceptance checked';
const marker = 'Miai-Expired-Merged-Recovery: v1';
const sha = (v:unknown): v is string => typeof v==='string'&&/^[a-f0-9]{40}$/.test(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
const obj=(v:unknown):Record<string,any>=>v!==null&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,any>:{};
const exact=(a:unknown,b:unknown)=>isDeepStrictEqual(a,b);
const parsedDate=(v:unknown):number=>typeof v==='string'?Date.parse(v):NaN;
const strictNow=(v:string)=>Number.isFinite(Date.parse(v))&&new Date(Date.parse(v)).toISOString()===v;
export function completedInstant(raw:unknown):number|null {
  if(typeof raw!=='string')return null;
  const m=/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,9}))?Z$/.exec(raw);
  if(!m)return null;
  const fractional=m[2]??'';
  const iso=m[1]+'.'+fractional.padEnd(3,'0').slice(0,3)+'Z',ms=Date.parse(iso);
  if(!Number.isFinite(ms)||new Date(ms).toISOString()!==iso)return null;
  // Native observations have millisecond clocks. Do not accept a same-ms
  // observation that could precede a deployment's fractional completion.
  return ms+(/[1-9]/.test(fractional.slice(3))?1:0);
}
type Site = {id:string;repository:string;status:string;productionUrl:string;deploymentProvider:string};
type Production={sha:string;at:string;pagesDeploymentId?:string;pagesCompletedAt?:string};
type Read=(path:string)=>Promise<unknown>;
type Proof={version:1;mainSha:string;deploymentSha:string;pagesDeploymentId:string;deployedAt:string;publicDetail:string;mergeSha:string;path:string;blob:string;prNumber:number};
export const miaiRecoveryFixture=()=>JSON.parse(JSON.stringify(ORIGINAL)) as SeoTaskRecord;
export function exactMiaiRecoveryCandidate(task:SeoTaskRecord, now=Date.now()):boolean {
  return Number.isFinite(now)&&now>parsedDate(ORIGINAL.executionClaim.expiresAt)&&
    Object.keys(ORIGINAL).every(k=>exact(obj(task)[k],obj(ORIGINAL)[k]))&&!hasRecordedSeoTaskRefusal(task);
}
export const exactMiaiRecoverySite=(site:Site)=>site.id===ORIGINAL.siteId&&site.status==='active'&&
  site.repository===repo&&site.productionUrl===productionUrl&&site.deploymentProvider==='cloudflare_pages';
const exactParentTree=(v:unknown,wanted:string)=>{
  const c=obj(v);return c.sha===wanted&&obj(c.tree).sha===tree&&Array.isArray(c.parents)&&c.parents.length===1&&obj(c.parents[0]).sha===base;
};
const exactFiles=(v:unknown)=>Array.isArray(v)&&v.length===1&&obj(v[0]).filename===path&&
  obj(v[0]).status==='modified'&&obj(v[0]).sha===blob&&!obj(v[0]).previous_filename;
const exactPr=(v:unknown)=>{
  const p=obj(v),h=obj(p.head),b=obj(p.base);
  return p.number===prNumber&&p.html_url===prUrl&&p.state==='closed'&&p.merged===true&&p.merged_at===mergedAt&&
    p.merge_commit_sha===merge&&p.draft===false&&p.changed_files===1&&
    typeof p.body==='string'&&p.body.startsWith('Sites Operator implementation task: '+ORIGINAL.id+'\n')&&
    h.sha===head&&h.ref===branch&&obj(h.repo).full_name===repo&&
    b.sha===base&&b.ref==='main'&&obj(b.repo).full_name===repo;
};
const atRef=(v:unknown,ref:string,wanted:string)=>{
  const f=obj(v);return f.ref===ref&&obj(f.object).type==='commit'&&obj(f.object).sha===wanted;
};
const fileAt=(v:unknown,wanted:string)=>obj(v).type==='file'&&obj(v).path===path&&obj(v).sha===wanted;
const ancestor=(v:unknown,main:string)=>{
  const c=obj(v);return obj(c.merge_base_commit).sha===merge&&c.behind_by===0&&
    (main===merge?c.status==='identical'&&c.ahead_by===0:c.status==='ahead'&&Number.isSafeInteger(c.ahead_by)&&c.ahead_by>0);
};
const exactProduction=(p:Production|null,main:string):p is Production&{pagesDeploymentId:string}=>
  !!p&&p.sha===main&&uuid(p.pagesDeploymentId)&&p.pagesCompletedAt===p.at&&completedInstant(p.at)!==null&&completedInstant(p.at)!>=parsedDate(mergedAt);

type ObservationPolicy<E extends object> = {
  repo:string; branch:string; base:string; head:string; merge:string; path:string; blob:string; prNumber:number;
  exactPr:(v:unknown)=>boolean; exactParentTree:(v:unknown,wanted:string)=>boolean;
  exactFiles:(v:unknown)=>boolean; ancestor:(v:unknown,main:string)=>boolean;
  exactProduction:(p:Production|null,main:string)=>p is Production&{pagesDeploymentId:string};
  publicDetail:string; contents:(checks:unknown[])=>E|null;
  additionalGit?: (read:Read)=>Promise<boolean>;
};
type PublicAcceptance=(task:SeoTaskRecord,origin:string)=>Promise<string>;
type ProductionReader=(task:Pick<SeoTaskRecord,'id'|'repo'|'resultCommitSha'>,site:Site)=>Promise<Production|null>;
/** Private common observer. Its two callers select fixed reviewed policies;
 * neither provider input nor an external caller can supply a policy. */
async function observeReviewedMerge<E extends object>(task:SeoTaskRecord,site:Site,read:Read,
  production:ProductionReader,publicAcceptance:PublicAcceptance,clock:number,policy:ObservationPolicy<E>):Promise<(Proof&E)|null> {
  const {repo,branch,base,head,merge,path,blob,prNumber,exactPr,exactParentTree,exactFiles,ancestor,exactProduction,publicDetail}=policy;
  const info=obj(await read(''));
  if(info.full_name!==repo||info.default_branch!=='main'||info.archived!==false)return null;
  const mainRef=obj(await read('/git/ref/heads/main'));
  const main=obj(mainRef.object).sha;
  if(!sha(main)||!atRef(mainRef,'refs/heads/main',main))return null;
  const branchRefs=await read('/git/matching-refs/heads/'+branch);
  const prs=await read('/pulls?state=all&head='+encodeURIComponent('nomuonji:'+branch)+'&base=main&per_page=100');
  if(!Array.isArray(branchRefs)||branchRefs.length!==1||!atRef(branchRefs[0],'refs/heads/'+branch,head)||
    !Array.isArray(prs)||prs.length!==1||obj(prs[0]).number!==prNumber)return null;
  if(!exactPr(await read('/pulls/'+prNumber)))return null;
  if(!exactParentTree(await read('/git/commits/'+head),head)||
    !exactParentTree(await read('/git/commits/'+merge),merge))return null;
  const original=obj(await read('/compare/'+base+'...'+head));
  if(original.status!=='ahead'||original.behind_by!==0||original.ahead_by!==1||
    obj(original.merge_base_commit).sha!==base||!exactFiles(original.files)||
    !exactFiles(await read('/pulls/'+prNumber+'/files?per_page=100')))return null;
  if(!ancestor(await read('/compare/'+merge+'...'+main),main))return null;
  const f='/contents/'+path;
  const checks=await Promise.all([base,head,merge,main].map(ref=>read(f+'?ref='+ref)));
  const contents=policy.contents(checks);
  if(contents===null)return null;
  const reviews=await read('/pulls/'+prNumber+'/reviews?per_page=100');
  if(!Array.isArray(reviews)||reviews.length!==0)return null;
  if(policy.additionalGit&&!await policy.additionalGit(read))return null;
  const p=await production({...task,resultCommitSha:merge},site);
  if(!exactProduction(p,main)||completedInstant(p.at)!>clock)return null;
  const accepted=await publicAcceptance(task,site.productionUrl);
  if(accepted!==publicDetail)return null;
  if(!atRef(await read('/git/ref/heads/main'),'refs/heads/main',main)||
    !exactPr(await read('/pulls/'+prNumber)))return null;
  const again=await production({...task,resultCommitSha:merge},site);
  if(!exactProduction(again,main)||again.pagesDeploymentId!==p.pagesDeploymentId||again.at!==p.at)return null;
  // Preserve the original Miai proof property order and digest; its extras are empty.
  return {version:1,mainSha:main,deploymentSha:main,pagesDeploymentId:p.pagesDeploymentId,
    deployedAt:p.at,publicDetail:accepted,mergeSha:merge,path,blob,prNumber,...contents};
}
/** Original Miai read-only verifier: exact unchanged blob and receipt shape. */
export async function observeMiaiMergedRecovery(task:SeoTaskRecord,site:Site,read:Read,
  production:ProductionReader,publicAcceptance:PublicAcceptance,clock:number):Promise<Proof|null> {
  if(!exactMiaiRecoveryCandidate(task,clock)||!exactMiaiRecoverySite(site))return null;
  return observeReviewedMerge(task,site,read,production,publicAcceptance,clock,
    {repo,branch,base,head,merge,path,blob,prNumber,exactPr,exactParentTree,exactFiles,ancestor,exactProduction,
     publicDetail,contents:checks=>fileAt(checks[0],baseBlob)&&checks.slice(1).every(x=>fileAt(x,blob))?{}:null});
}
function exactProof(value:unknown,at:string):value is Proof {
  const p=obj(value);
  return strictNow(at)&&Object.keys(p).sort().join(',')==='blob,deployedAt,deploymentSha,mainSha,mergeSha,pagesDeploymentId,path,prNumber,publicDetail,version'&&
    p.version===1&&sha(p.mainSha)&&p.deploymentSha===p.mainSha&&uuid(p.pagesDeploymentId)&&
    completedInstant(p.deployedAt)!==null&&completedInstant(p.deployedAt)!>=parsedDate(mergedAt)&&completedInstant(p.deployedAt)!<=parsedDate(at)&&
    p.publicDetail===publicDetail&&p.mergeSha===merge&&p.path===path&&p.blob===blob&&p.prNumber===prNumber;
}
const receiptDigest=(proof:Proof,at:string)=>createHash('sha256').update(JSON.stringify([
  ORIGINAL.id,ORIGINAL.revision,ORIGINAL.gitOperationCheckpoint.runId,base,head,branch,merge,path,blob,
  prNumber,at,proof.mainSha,proof.deploymentSha,proof.pagesDeploymentId,proof.deployedAt,publicDetail,
  ORIGINAL.targetUrls,ORIGINAL.acceptanceChecks
])).digest('hex');
// Shared receipt materialization; callers bind the exact original, marker and digest.
function reviewedFields(original:any,p:Proof,at:string,options:{base:string;head:string;branch:string;merge:string;prNumber:number;prUrl:string;productionUrl:string;publicDetail:string;marker:string;event:string;digest:string}) {
  const {base,head,branch,merge,prNumber,prUrl,productionUrl,publicDetail,marker,event,digest}=options;
  const cp={...original.gitOperationCheckpoint,paths:[...original.gitOperationCheckpoint.paths],
    phase:'handed_off' as const,updatedAt:at};
  const handoff={state:'merged' as const,baseSha:base,headSha:head,branch,prNumber,prUrl,
    handedOffAt:at,updatedAt:at,lastError:'',validationSummary:'Direct-Repo-Batch: v1\n'+marker+' '+digest};
  const verification={status:'verified' as const,checkedAt:at,productionUrl,deployedCommitSha:p.deploymentSha,
    detail:publicDetail+'; deployment='+p.deploymentSha+'; '+marker+' '+digest};
  const history=[...original.history.map((e:any)=>({...e})),{actor,event,at,detail:JSON.stringify(p)}];
  return {status:'completed' as const,resultCommitSha:merge,executionClaim:null,gitOperationCheckpoint:cp,
    deliveryHandoff:handoff,deploymentVerification:verification,history,completedAt:at,updatedAt:at,revision:original.revision+1};
}
function fields(proof:Proof,at:string) {
  return reviewedFields(ORIGINAL,proof,at,{base,head,branch,merge,prNumber,prUrl,productionUrl,publicDetail,marker,event:MIAI_MERGED_RECOVERY_EVENT,digest:receiptDigest(proof,at)});
}
/** No score fields, no new claim, no release of unverified source. */
export function settledMiaiRecoveryRecord(task:SeoTaskRecord,proof:Proof,at:string):SeoTaskRecord|null {
  if(!exactMiaiRecoveryCandidate(task,Date.parse(at))||!exactProof(proof,at))return null;
  return {...task,...fields(proof,at)};
}
/** Only the reserved exact, completed receipt allows a verified descendant in
 * the ownership projection. Arbitrary descendant publication is not enough. */
function exactReviewedCompletion(task:SeoTaskRecord,articleIdentityRequired:boolean,original:any,
  eventName:string,proofValid:(value:unknown,at:string)=>value is Proof,materialize:(proof:any,at:string)=>ReturnType<typeof reviewedFields>):boolean {
  if(task.id!==original.id||task.repo!==original.repo||task.siteId!==original.siteId||task.status!=='completed'||
    hasRecordedSeoTaskRefusal(task)||!exact(task.targetUrls,original.targetUrls)||!exact(task.acceptanceChecks,original.acceptanceChecks)||
    (articleIdentityRequired||task.articleIds!==undefined)&&!exact(task.articleIds,original.articleIds)||!Array.isArray(task.history)||task.history.length!==5||
    !exact(task.history.slice(0,4),original.history))return false;
  const event=task.history[4],at=event.at;
  if(event.event!==eventName||event.actor!==actor)return false;
  let proof:unknown;try{proof=JSON.parse(event.detail)}catch{return false}
  if(!proofValid(proof,at))return false;
  const expected=materialize(proof,at);
  return exact(task.resultCommitSha,expected.resultCommitSha)&&task.executionClaim===null&&
    exact(task.gitOperationCheckpoint,expected.gitOperationCheckpoint)&&exact(task.deliveryHandoff,expected.deliveryHandoff)&&
    exact(task.deploymentVerification,expected.deploymentVerification)&&task.completedAt===expected.completedAt&&
    (task.revision===undefined||(Number.isSafeInteger(task.revision)&&task.revision>=expected.revision))&&exact(task.history,expected.history);
}
function exactRecoveredCompletion(task:SeoTaskRecord,articleIdentityRequired:boolean):boolean {
  return exactReviewedCompletion(task,articleIdentityRequired,ORIGINAL,MIAI_MERGED_RECOVERY_EVENT,exactProof,fields);
}

/** The actual currently canonical successful deployment time, never the old
 * Git merge time or the new audit checkedAt. Absent exact scoped proof, use
 * the existing conservative release observation time. */
export function witnessedMiaiRecoveredCompletion(task:SeoTaskRecord):boolean {
  return exactRecoveredCompletion(task,true);
}
export function witnessedMiaiRecoveredReleaseAt(task:SeoTaskRecord,exactDailyProjection=false):number|null {
  // The strict 12-field daily query omits articleIds intentionally. This
  // narrower positive time proof never grants an ownership/path decision.
  if(!exactRecoveredCompletion(task,!exactDailyProjection))return null;
  const proof=JSON.parse(task.history[4]!.detail) as Proof;
  return completedInstant(proof.deployedAt);
}

/** Wake hint only. GitHub Actions' push payload intentionally omits the
 * changed-file arrays. Use only the unique introduction commit title as a
 * cheap hint, then require exact commit/file metadata from GitHub GET.
 * This avoids any Task/Git poll on later unrelated pushes. */
const introductionTitle='Settle one proven Miai historical merge without replaying expired ownership';
type Introduction={sha:string;before:string};
export function miaiRecoveryIntroduction(event:unknown):Introduction|null {
  const e=obj(event),headCommit=obj(e.head_commit);
  const title=typeof headCommit.message==='string'?headCommit.message.split('\n')[0]:'';
  return e.ref==='refs/heads/main'&&obj(e.repository).full_name==='nomuonji/keywords'&&
    sha(e.before)&&sha(e.after)&&e.before!==e.after&&headCommit.id===e.after&&
    (title===introductionTitle||title===introductionTitle+' (#507)')?
    {sha:e.after,before:e.before}:null;
}
const introducedFiles={
  'packages/commands/src/seo-miai-merged-recovery.ts':'added',
  'scripts/seo-miai-merged-recovery-smoke.ts':'added',
  'packages/commands/src/remote-site-operations.ts':'modified',
  'packages/commands/src/editorial-site-worklist.ts':'modified',
  'scripts/seo-delivery-controller.ts':'modified',
  'scripts/seo-publication-verifier.ts':'modified',
  'scripts/seo-publication-evidence.ts':'modified',
  'scripts/editorial-public-triage-batch.ts':'modified',
  'packages/db/src/firestore.ts':'modified',
  'scripts/editorial-release-lookup-smoke.ts':'modified',
  'package.json':'modified'
};
export function miaiRecoveryIntroductionCommit(hint:Introduction,meta:unknown):boolean {
  const c=obj(meta),files=c.files;
  return sha(hint.sha)&&sha(hint.before)&&c.sha===hint.sha&&Array.isArray(c.parents)&&c.parents.length===1&&
    obj(c.parents[0]).sha===hint.before&&Array.isArray(files)&&files.length===Object.keys(introducedFiles).length&&
    new Set(files.map(x=>obj(x).filename)).size===files.length&&files.every(x=>{
      const f=obj(x);
      return typeof f.filename==='string'&&Object.hasOwn(introducedFiles,f.filename)&&
        f.status===introducedFiles[f.filename as keyof typeof introducedFiles]&&!f.previous_filename&&sha(f.sha);
    });
}

/** Second separately reviewed exact historical Task. It never authorizes
 * another record or a general shared-file exception. Both old full profile
 * hashes are delivery identity only, not fresh score evidence. */
const J82_ORIGINAL = {
  "id": "1e8dd14d-0f62-42e7-a14a-c740019d56dc",
  "title": "ロープ高所作業と下水道管路調査の安全条件・資格を修正",
  "siteId": "wiki-job-world",
  "repo": "nomuonji/job-world",
  "status": "in_progress",
  "revision": 4,
  "executionClaim": {
    "runId": "my46-jobworld-rope-sewer-20261229",
    "actor": "chatgpt_seo_worker_jobworld",
    "heartbeatAt": "2026-12-29T16:54:24.515Z",
    "claimedAt": "2026-12-29T16:53:46.184Z",
    "expiresAt": "2026-12-29T17:54:24.515Z"
  },
  "gitOperationCheckpoint": {
    "paths": [
      "src/data/jobs/infrastructure.json"
    ],
    "headSha": "962d54758f36a5cc198d15c2402ebda9c0c1467a",
    "transport": "prepared",
    "baseSha": "57ff0f7f667e2d588f0f5acd647c37b66c6bdd2e",
    "branch": "seo/1e8dd14d-0f62-42e7-a14a-c740019d56dc",
    "detail": "Direct-Repo-Batch: v1\nFresh direct receipt plan: v1\nGitHub commit の親、完全 tree 136f0671c579dde00a6ce47519e1c56387007c63、infrastructure.json blob e521dd325c55018aa3c9c5115d2bfeac1b2e48bb と単一変更パスを照合。2件の全文 Clef valueRisk 0.1073 / 0.0830。",
    "phase": "handoff_intent",
    "updatedAt": "2026-12-29T16:54:22.393Z",
    "runId": "my46-jobworld-rope-sewer-20261229"
  },
  "deliveryHandoff": {
    "validationSummary": "",
    "state": "none",
    "branch": null,
    "handedOffAt": null,
    "headSha": null,
    "baseSha": null,
    "lastError": "",
    "updatedAt": null,
    "prNumber": null,
    "prUrl": null
  },
  "resultCommitSha": null,
  "completedAt": null,
  "deploymentVerification": {
    "status": "pending",
    "detail": "Production verification has not been recorded yet.",
    "productionUrl": "https://job.antonbase.com/jobs/rope-access-technician",
    "deployedCommitSha": null,
    "checkedAt": null
  },
  "targetUrls": [
    "https://job.antonbase.com/jobs/rope-access-technician",
    "https://job.antonbase.com/jobs/sewer-pipe-inspector"
  ],
  "acceptanceChecks": [
    {
      "internalLinks": [
        "https://anzeninfo.mhlw.go.jp/yougo/yougo100_1.html"
      ],
      "url": "https://job.antonbase.com/jobs/rope-access-technician",
      "containsText": "労働安全衛生規則の「ロープ高所作業」には、高さや作業床を設けにくいことなどの定義がある。"
    },
    {
      "url": "https://job.antonbase.com/jobs/rope-access-technician",
      "internalLinks": [
        "https://www.mhlw.go.jp/file/06-Seisakujouhou-11300000-Roudoukijunkyokuanzeneiseibu/0000093175.pdf"
      ],
      "containsText": "一定の作業には、定められた危険防止措置を講じた場合の適用上の例外がある。"
    },
    {
      "internalLinks": [
        "https://www.mhlw.go.jp/file/06-Seisakujouhou-11300000-Roudoukijunkyokuanzeneiseibu/0000093175.pdf"
      ],
      "url": "https://job.antonbase.com/jobs/rope-access-technician",
      "containsText": "法令上のロープ高所作業に労働者を就かせる場合、事業者には特別教育の義務がある。"
    },
    {
      "internalLinks": [
        "https://www.mlit.go.jp/mizukokudo/sewerage/content/001977754.pdf"
      ],
      "url": "https://job.antonbase.com/jobs/sewer-pipe-inspector",
      "containsText": "管路用テレビカメラの映像を使う方法や、条件に応じて調査員が目視する方法がある。"
    },
    {
      "url": "https://job.antonbase.com/jobs/sewer-pipe-inspector",
      "containsText": "マンホールなどでは酸素欠乏や硫化水素による事故の危険があり、作業には安全管理が欠かせない。",
      "internalLinks": [
        "https://jsite.mhlw.go.jp/shizuoka-roudoukyoku/content/contents/002364125.pdf"
      ]
    },
    {
      "internalLinks": [
        "https://www.jascoma.com/system/certificate/index.html"
      ],
      "containsText": "日本下水道管路管理業協会は、調査や清掃などの技能を認定する下水道管路管理技士の制度を設けている。",
      "url": "https://job.antonbase.com/jobs/sewer-pipe-inspector"
    }
  ],
  "history": [
    {
      "actor": "chatgpt_seo_worker_jobworld",
      "detail": "Evidence-backed SEO task recorded in Sites Operator for later implementation; no GitHub Issue required.",
      "event": "ready",
      "at": "2026-12-29T16:53:39.159Z"
    },
    {
      "detail": "Claimed execution with ephemeral run my46-jobworld-rope-sewer-20261229; lease expires 2026-12-29T17:53:46.184Z.",
      "actor": "chatgpt_seo_worker_jobworld",
      "at": "2026-12-29T16:53:46.184Z",
      "event": "worker_claimed"
    },
    {
      "at": "2026-12-29T16:53:56.800Z",
      "event": "git_checkpoint_started",
      "actor": "chatgpt_seo_worker_jobworld",
      "detail": "Direct-Repo-Batch: v1\nFresh direct receipt plan: v1\nロープ高所作業者・下水道管路管理技士の2件を改稿。厚生労働省・国土交通省の資料と資格認定団体の資料、全文 Clef v3 の同版証拠を確認。infrastructure.json の対象2レコードのみ。検証 ERROR 0 / WARN 15。"
    },
    {
      "event": "git_checkpoint_handoff_intent",
      "at": "2026-12-29T16:54:24.515Z",
      "detail": "Direct-Repo-Batch: v1\nFresh direct receipt plan: v1\nGitHub commit の親、完全 tree 136f0671c579dde00a6ce47519e1c56387007c63、infrastructure.json blob e521dd325c55018aa3c9c5115d2bfeac1b2e48bb と単一変更パスを照合。2件の全文 Clef valueRisk 0.1073 / 0.0830。",
      "actor": "chatgpt_seo_worker_jobworld"
    }
  ],
  "articleIds": [],
  "gitOperationCheckpointRequired": true,
  "executionSummary": "Direct-Repo-Batch: v1\nFresh direct receipt plan: v1\nGitHub commit の親、完全 tree 136f0671c579dde00a6ce47519e1c56387007c63、infrastructure.json blob e521dd325c55018aa3c9c5115d2bfeac1b2e48bb と単一変更パスを照合。2件の全文 Clef valueRisk 0.1073 / 0.0830。",
  "evidence": [
    "https://job.antonbase.com/jobs/rope-access-technician 公開予定全文SHA256 30766ad0c88c6dcbfd517da017dc9d55e1ed16f70a4ab3bbc51910f765d1c6f4、Clef v3 valueRisk 0.1073。原典別途確認。",
    "https://job.antonbase.com/jobs/sewer-pipe-inspector 公開予定全文SHA256 bea06fc07f77a4fde08def9c7523e21e736a433698737b2d2144caf2f68e9a08、Clef v3 valueRisk 0.083。原典別途確認。",
    "https://anzeninfo.mhlw.go.jp/yougo/yougo100_1.html",
    "https://www.mhlw.go.jp/file/06-Seisakujouhou-11300000-Roudoukijunkyokuanzeneiseibu/0000093175.pdf",
    "https://www.mlit.go.jp/mizukokudo/sewerage/content/001977754.pdf",
    "https://jsite.mhlw.go.jp/shizuoka-roudoukyoku/content/contents/002364125.pdf",
    "https://www.jascoma.com/system/certificate/index.html",
    "基準 main 57ff0f7f667e2d588f0f5acd647c37b66c6bdd2e。infrastructure.json blob 45b540e5475ddd08167bbdbc86ac5470fd90f4cb → e521dd325c55018aa3c9c5115d2bfeac1b2e48bb。他レコード同一。"
  ]
} as const;
export const JOBWORLD_J82_RECOVERY_ID=J82_ORIGINAL.id;
export const JOBWORLD_J82_RECOVERY_EVENT='direct_repository_batch_reconciled_jobworld_j82';
const j82Repo=J82_ORIGINAL.repo, j82Path=J82_ORIGINAL.gitOperationCheckpoint.paths[0];
const j82Branch=J82_ORIGINAL.gitOperationCheckpoint.branch, j82Base=J82_ORIGINAL.gitOperationCheckpoint.baseSha;
const j82Head=J82_ORIGINAL.gitOperationCheckpoint.headSha;
const j82Merge='ecffb654a7dd8f733e536dc539174ba23908ab1e', j82Tree='136f0671c579dde00a6ce47519e1c56387007c63';
const j82OldBlob='45b540e5475ddd08167bbdbc86ac5470fd90f4cb',j82NewBlob='e521dd325c55018aa3c9c5115d2bfeac1b2e48bb';
const j82CurrentBlob='512f5696a6261ea69390273bf3f96d4786467ede';
const j82PrNumber=82, j82PrUrl='https://github.com/'+j82Repo+'/pull/82',j82MergedAt='2026-12-29T16:57:09Z';
const j82Production='https://job.antonbase.com/',j82Marker='JobWorld-J82-Expired-Merged-Recovery: v1';
const j82Detail='public HTTP/body/canonical passed for 2 HTML target(s); 0 sitemap XML target(s) checked; explicit text/link acceptance checked';
const j82Roster=['bridge-inspector','crane-operator','electrician','elevator-inspector','plumber','power-line-worker','rope-access-technician','sewer-pipe-inspector','underwater-welder'];
const j82Targets=['rope-access-technician','sewer-pipe-inspector'];
const j82Siblings=['electrician','power-line-worker'];
const j82OldRecords={'rope-access-technician':'38a9be1a3122c2eaa225e47edc5d4c3080a39ad72f6331cc2d7718c152d78704','sewer-pipe-inspector':'67664499bbcd8426c10d2f1a134e77a37cd46ffdfb50b6e9cbee920306749773'};
const j82Records={'rope-access-technician':'db3f174b005997ba03d33f0f97802e338af4891580fa342a90516795095d68eb','sewer-pipe-inspector':'52b459d3ea1c57b09d5e10415114bdb0cd5f639e809978f67f2ba11b27e7d4ed'};
const j82Bodies={'https://job.antonbase.com/jobs/rope-access-technician':'30766ad0c88c6dcbfd517da017dc9d55e1ed16f70a4ab3bbc51910f765d1c6f4','https://job.antonbase.com/jobs/sewer-pipe-inspector':'bea06fc07f77a4fde08def9c7523e21e736a433698737b2d2144caf2f68e9a08'};
const j82Extractor='job-world-profile-v1' as const;
const hash256=(value:string)=>createHash('sha256').update(value).digest('hex');
type J82Extras={currentSharedBlob:string;targetRecordShas:Record<string,string>;targetBodyShas:Record<string,string>;bodyExtractorVersion:typeof j82Extractor};
type J82Proof=Proof&J82Extras;
export type JobWorldJ82PublicEvidence={detail:string;bodyHashes:Record<string,string>;bodyExtractorVersion:typeof j82Extractor};
export const jobWorldJ82RecoveryFixture=()=>JSON.parse(JSON.stringify(J82_ORIGINAL)) as SeoTaskRecord;
export function exactJobWorldJ82RecoveryCandidate(task:SeoTaskRecord,now=Date.now()):boolean {
  return Number.isFinite(now)&&now>parsedDate(J82_ORIGINAL.executionClaim.expiresAt)&&
    Object.keys(J82_ORIGINAL).every(k=>exact(obj(task)[k],obj(J82_ORIGINAL)[k]))&&!hasRecordedSeoTaskRefusal(task);
}
export const exactJobWorldJ82RecoverySite=(site:Site)=>site.id===J82_ORIGINAL.siteId&&site.status==='active'&&
  site.repository===j82Repo&&site.productionUrl===j82Production&&site.deploymentProvider==='cloudflare_pages';
const j82ExactParentTree=(v:unknown,wanted:string)=>{const c=obj(v);return c.sha===wanted&&obj(c.tree).sha===j82Tree&&
  Array.isArray(c.parents)&&c.parents.length===1&&obj(c.parents[0]).sha===j82Base;};
const j82ExactFiles=(v:unknown)=>Array.isArray(v)&&v.length===1&&obj(v[0]).filename===j82Path&&
  obj(v[0]).status==='modified'&&obj(v[0]).sha===j82NewBlob&&!obj(v[0]).previous_filename;
const j82ExactPr=(v:unknown)=>{
  const p=obj(v),h=obj(p.head),b=obj(p.base);
  return p.number===j82PrNumber&&p.html_url===j82PrUrl&&p.state==='closed'&&p.merged===true&&p.merged_at===j82MergedAt&&
    p.merge_commit_sha===j82Merge&&p.draft===false&&p.changed_files===1&&typeof p.body==='string'&&
    hash256(p.body)==='e665b96a22e5eea760677f75f7233fdb06f8db4577439ad9b41d5aee15bf8911'&&
    h.sha===j82Head&&h.ref===j82Branch&&obj(h.repo).full_name===j82Repo&&
    b.sha===j82Base&&b.ref==='main'&&obj(b.repo).full_name===j82Repo;
};
const j82Ancestor=(v:unknown,main:string)=>{const c=obj(v);return obj(c.merge_base_commit).sha===j82Merge&&c.behind_by===0&&
  main!==j82Merge&&c.status==='ahead'&&Number.isSafeInteger(c.ahead_by)&&c.ahead_by>0;};
const j82ExactProduction=(p:Production|null,main:string):p is Production&{pagesDeploymentId:string}=>
  !!p&&p.sha===main&&uuid(p.pagesDeploymentId)&&p.pagesCompletedAt===p.at&&completedInstant(p.at)!==null&&completedInstant(p.at)!>=parsedDate(j82MergedAt);
function exactJ82Contents(value:unknown,wanted:string){
  const f=obj(value);
  if(f.type!=='file'||f.path!==j82Path||f.sha!==wanted||f.encoding!=='base64'||typeof f.content!=='string'||
    !Number.isSafeInteger(f.size)||f.size<=0||f.size>100_000)return null;
  const encoded=f.content.replace(/\n/g,'');
  if(!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)||encoded.length%4!==0)return null;
  const bytes=Buffer.from(encoded,'base64');
  if(bytes.length!==f.size||bytes.toString('base64')!==encoded||
     createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex')!==wanted)return null;
  try{
    const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
    if(!data||typeof data!=='object'||Array.isArray(data)||!Array.isArray(data.jobs)||data.jobs.length!==j82Roster.length||
      !data.jobs.every((j:any,i:number)=>j&&typeof j==='object'&&!Array.isArray(j)&&j.slug===j82Roster[i]))return null;
    // Actual source roster/order is fixed; duplicate or missing IDs cannot be
    // silently collapsed. All non-job root fields stay identical.
    return {jobs:new Map<string,any>(data.jobs.map((j:any)=>[j.slug,j])),
      rest:Object.fromEntries(Object.entries(data).filter(([k])=>k!=='jobs'))};
  }catch{return null;}
}
function j82ContentWitness(checks:unknown[]):J82Extras|null {
  if(checks.length!==4)return null;
  const [old,head,merged,current]=checks.map((x,i)=>exactJ82Contents(x,[j82OldBlob,j82NewBlob,j82NewBlob,j82CurrentBlob][i]!));
  if(!old||!head||!merged||!current||![head,merged,current].every(x=>exact(x.rest,old.rest)))return null;
  const changed=(a:typeof old,b:typeof old)=>j82Roster.filter(slug=>!exact(a!.jobs.get(slug),b!.jobs.get(slug)));
  if(!exact(changed(old,head),j82Targets)||changed(head,merged).length!==0||!exact(changed(head,current),j82Siblings))return null;
  for(const slug of j82Targets as (keyof typeof j82Records)[]){
    if(hash256(JSON.stringify(old.jobs.get(slug)))!==j82OldRecords[slug]||
      hash256(JSON.stringify(head.jobs.get(slug)))!==j82Records[slug]||
      !exact(head.jobs.get(slug),merged.jobs.get(slug))||!exact(head.jobs.get(slug),current.jobs.get(slug)))return null;
  }
  return {currentSharedBlob:j82CurrentBlob,targetRecordShas:{...j82Records},targetBodyShas:{...j82Bodies},bodyExtractorVersion:j82Extractor};
}
async function j82AdditionalGit(read:Read):Promise<boolean>{
  const comments=await read('/issues/82/comments?per_page=100');
  if(!Array.isArray(comments)||comments.length!==0)return false;
  const runs=obj(await read('/commits/'+j82Head+'/check-runs?per_page=100'));
  const r=Array.isArray(runs.check_runs)?obj(runs.check_runs[0]):{};
  return runs.total_count===1&&Array.isArray(runs.check_runs)&&runs.check_runs.length===1&&r.name==='build-and-check'&&r.head_sha===j82Head&&
    r.status==='completed'&&r.conclusion==='success';
}
export async function observeJobWorldJ82MergedRecovery(task:SeoTaskRecord,site:Site,read:Read,production:ProductionReader,
  publicAcceptance:(task:SeoTaskRecord,origin:string)=>Promise<JobWorldJ82PublicEvidence>,clock:number):Promise<J82Proof|null>{
  if(!exactJobWorldJ82RecoveryCandidate(task,clock)||!exactJobWorldJ82RecoverySite(site))return null;
  return observeReviewedMerge(task,site,read,production,async(t,origin)=>{
    const observed=await publicAcceptance(t,origin);
    return observed?.bodyExtractorVersion===j82Extractor&&exact(observed.bodyHashes,j82Bodies)?observed.detail:'body_hash_mismatch';
  },clock,{repo:j82Repo,branch:j82Branch,base:j82Base,head:j82Head,merge:j82Merge,path:j82Path,blob:j82NewBlob,prNumber:j82PrNumber,
    exactPr:j82ExactPr,exactParentTree:j82ExactParentTree,exactFiles:j82ExactFiles,ancestor:j82Ancestor,exactProduction:j82ExactProduction,
    publicDetail:j82Detail,contents:j82ContentWitness,additionalGit:j82AdditionalGit});
}
function exactJ82Proof(value:unknown,at:string):value is J82Proof {
  const p=obj(value);
  return strictNow(at)&&Object.keys(p).sort().join(',')==='blob,bodyExtractorVersion,currentSharedBlob,deployedAt,deploymentSha,mainSha,mergeSha,pagesDeploymentId,path,prNumber,publicDetail,targetBodyShas,targetRecordShas,version'&&
    p.version===1&&sha(p.mainSha)&&p.deploymentSha===p.mainSha&&uuid(p.pagesDeploymentId)&&
    completedInstant(p.deployedAt)!==null&&completedInstant(p.deployedAt)!>=parsedDate(j82MergedAt)&&completedInstant(p.deployedAt)!<=parsedDate(at)&&
    p.publicDetail===j82Detail&&p.mergeSha===j82Merge&&p.path===j82Path&&p.blob===j82NewBlob&&p.prNumber===j82PrNumber&&
    p.currentSharedBlob===j82CurrentBlob&&p.bodyExtractorVersion===j82Extractor&&exact(p.targetBodyShas,j82Bodies)&&exact(p.targetRecordShas,j82Records);
}
const j82ReceiptDigest=(p:J82Proof,at:string)=>hash256(JSON.stringify([
  JOBWORLD_J82_RECOVERY_ID,J82_ORIGINAL.revision,J82_ORIGINAL.gitOperationCheckpoint.runId,j82Base,j82Head,j82Branch,j82Merge,j82Path,j82NewBlob,j82PrNumber,
  at,p.mainSha,p.deploymentSha,p.pagesDeploymentId,p.deployedAt,j82Detail,p.currentSharedBlob,p.targetRecordShas,p.targetBodyShas,p.bodyExtractorVersion,
  J82_ORIGINAL.targetUrls,J82_ORIGINAL.acceptanceChecks
]));
function j82Fields(p:J82Proof,at:string){return reviewedFields(J82_ORIGINAL,p,at,{base:j82Base,head:j82Head,branch:j82Branch,merge:j82Merge,
  prNumber:j82PrNumber,prUrl:j82PrUrl,productionUrl:j82Production,publicDetail:j82Detail,marker:j82Marker,event:JOBWORLD_J82_RECOVERY_EVENT,digest:j82ReceiptDigest(p,at)});}
export function settledJobWorldJ82RecoveryRecord(task:SeoTaskRecord,p:J82Proof,at:string):SeoTaskRecord|null{
  if(!exactJobWorldJ82RecoveryCandidate(task,Date.parse(at))||!exactJ82Proof(p,at))return null;
  return {...task,...j82Fields(p,at)};
}
export function witnessedJobWorldJ82RecoveredCompletion(task:SeoTaskRecord):boolean{
  return exactReviewedCompletion(task,true,J82_ORIGINAL,JOBWORLD_J82_RECOVERY_EVENT,exactJ82Proof,j82Fields);
}
export function witnessedJobWorldJ82RecoveredReleaseAt(task:SeoTaskRecord,exactDailyProjection=false):number|null{
  if(!exactReviewedCompletion(task,!exactDailyProjection,J82_ORIGINAL,JOBWORLD_J82_RECOVERY_EVENT,exactJ82Proof,j82Fields))return null;
  return completedInstant((JSON.parse(task.history[4]!.detail) as J82Proof).deployedAt);
}
// Closed registry, never accepts an unreviewed task/marker or generic proof.
export const isReviewedMergedRecoveryId=(id:unknown)=>id===MIAI_MERGED_RECOVERY_ID||id===JOBWORLD_J82_RECOVERY_ID;
export const isReservedMergedRecoveryEvent=(event:unknown)=>event===MIAI_MERGED_RECOVERY_EVENT||event===JOBWORLD_J82_RECOVERY_EVENT;
export const witnessedReviewedRecoveredCompletion=(task:SeoTaskRecord)=>
  task.id===MIAI_MERGED_RECOVERY_ID?witnessedMiaiRecoveredCompletion(task):
    task.id===JOBWORLD_J82_RECOVERY_ID?witnessedJobWorldJ82RecoveredCompletion(task):false;
export const witnessedReviewedRecoveredReleaseAt=(task:SeoTaskRecord,exactDailyProjection=false):number|null=>
  task.id===MIAI_MERGED_RECOVERY_ID?witnessedMiaiRecoveredReleaseAt(task,exactDailyProjection):
    task.id===JOBWORLD_J82_RECOVERY_ID?witnessedJobWorldJ82RecoveredReleaseAt(task,exactDailyProjection):null;
const j82IntroductionTitle='Settle one proven Job World historical merge using exact sibling and public text proof';
export function j82RecoveryIntroduction(event:unknown):Introduction|null{
  const e=obj(event),h=obj(e.head_commit);
  return e.ref==='refs/heads/main'&&obj(e.repository).full_name==='nomuonji/keywords'&&sha(e.before)&&sha(e.after)&&e.before!==e.after&&h.id===e.after&&
    typeof h.message==='string'&&h.message.split('\n')[0]===j82IntroductionTitle?{sha:e.after,before:e.before}:null;
}
const j82IntroducedFiles={
  'packages/commands/src/seo-miai-merged-recovery.ts':'modified',
  'packages/commands/src/remote-site-operations.ts':'modified',
  'packages/commands/src/editorial-site-worklist.ts':'modified',
  'scripts/seo-delivery-controller.ts':'modified',
  'scripts/seo-publication-verifier.ts':'modified',
  'scripts/seo-jobworld-j82-recovery-smoke.ts':'added',
  'scripts/fixtures/jobworld-j82-recovery-source.json':'added',
  'package.json':'modified'
};
export function j82RecoveryIntroductionCommit(hint:Introduction,meta:unknown):boolean{
  const c=obj(meta),files=c.files;
  return sha(hint.sha)&&sha(hint.before)&&c.sha===hint.sha&&Array.isArray(c.parents)&&c.parents.length===1&&
    obj(c.parents[0]).sha===hint.before&&Array.isArray(files)&&files.length===Object.keys(j82IntroducedFiles).length&&
    new Set(files.map(x=>obj(x).filename)).size===files.length&&files.every(x=>{
      const f=obj(x);return typeof f.filename==='string'&&Object.hasOwn(j82IntroducedFiles,f.filename)&&
        f.status===j82IntroducedFiles[f.filename as keyof typeof j82IntroducedFiles]&&!f.previous_filename&&sha(f.sha);
    });
}
