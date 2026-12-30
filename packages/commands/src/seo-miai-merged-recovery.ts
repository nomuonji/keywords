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
function completedInstant(raw:unknown):number|null {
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

/** Bounded, read-only verification; dependencies are constructed from existing
 * internal controller credentials, deliberately absent from the public MCP.
 * Failure/429/partial results never produce a receipt or a retry. */
export async function observeMiaiMergedRecovery(task:SeoTaskRecord,site:Site,read:Read,
  production:(task:Pick<SeoTaskRecord,'id'|'repo'|'resultCommitSha'>,site:Site)=>Promise<Production|null>,
  publicAcceptance:(task:SeoTaskRecord,origin:string)=>Promise<string>,clock:number):Promise<Proof|null> {
  if(!exactMiaiRecoveryCandidate(task,clock)||!exactMiaiRecoverySite(site))return null;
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
  // The exact same Git tree was squash-merged; nonetheless check each actual
  // named file, including the current main. Current production below must use
  // that very main SHA, so another file read for its identical ref is redundant.
  const checks=await Promise.all([base,head,merge,main].map(ref=>read(f+'?ref='+ref)));
  if(!fileAt(checks[0],baseBlob)||!checks.slice(1).every(x=>fileAt(x,blob)))return null;
  const reviews=await read('/pulls/'+prNumber+'/reviews?per_page=100');
  if(!Array.isArray(reviews)||reviews.length!==0)return null;
  const p=await production({...task,resultCommitSha:merge},site);
  if(!exactProduction(p,main)||completedInstant(p.at)!>clock)return null;
  const accepted=await publicAcceptance(task,site.productionUrl);
  if(accepted!==publicDetail)return null;
  // Affirm stable current main and still-canonical production, not merely a
  // historical successful build or an old published body.
  if(!atRef(await read('/git/ref/heads/main'),'refs/heads/main',main)||
    !exactPr(await read('/pulls/'+prNumber)))return null;
  const again=await production({...task,resultCommitSha:merge},site);
  if(!exactProduction(again,main)||again.pagesDeploymentId!==p.pagesDeploymentId||again.at!==p.at)return null;
  return {version:1,mainSha:main,deploymentSha:main,pagesDeploymentId:p.pagesDeploymentId,
    deployedAt:p.at,publicDetail:accepted,mergeSha:merge,path,blob,prNumber};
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
function fields(proof:Proof,at:string) {
  const digest=receiptDigest(proof,at);
  const cp={...ORIGINAL.gitOperationCheckpoint,paths:[...ORIGINAL.gitOperationCheckpoint.paths],
    phase:'handed_off' as const,updatedAt:at};
  const handoff={state:'merged' as const,baseSha:base,headSha:head,branch,prNumber,prUrl,
    handedOffAt:at,updatedAt:at,lastError:'',validationSummary:'Direct-Repo-Batch: v1\n'+marker+' '+digest};
  const verification={status:'verified' as const,checkedAt:at,productionUrl,deployedCommitSha:proof.deploymentSha,
    detail:publicDetail+'; deployment='+proof.deploymentSha+'; '+marker+' '+digest};
  const history=[...ORIGINAL.history.map(e=>({...e})),{actor,event:MIAI_MERGED_RECOVERY_EVENT,at,
    detail:JSON.stringify(proof)}];
  return {status:'completed' as const,resultCommitSha:merge,executionClaim:null,gitOperationCheckpoint:cp,
    deliveryHandoff:handoff,deploymentVerification:verification,history,completedAt:at,updatedAt:at,
    revision:ORIGINAL.revision+1};
}
/** No score fields, no new claim, no release of unverified source. */
export function settledMiaiRecoveryRecord(task:SeoTaskRecord,proof:Proof,at:string):SeoTaskRecord|null {
  if(!exactMiaiRecoveryCandidate(task,Date.parse(at))||!exactProof(proof,at))return null;
  return {...task,...fields(proof,at)};
}
/** Only the reserved exact, completed receipt allows a verified descendant in
 * the ownership projection. Arbitrary descendant publication is not enough. */
function exactRecoveredCompletion(task:SeoTaskRecord,articleIdentityRequired:boolean):boolean {
  if(task.id!==ORIGINAL.id||task.repo!==repo||task.siteId!==ORIGINAL.siteId||task.status!=='completed'||
    hasRecordedSeoTaskRefusal(task)||!exact(task.targetUrls,ORIGINAL.targetUrls)||!exact(task.acceptanceChecks,ORIGINAL.acceptanceChecks)||
    (articleIdentityRequired||task.articleIds!==undefined)&&!exact(task.articleIds,ORIGINAL.articleIds)||!Array.isArray(task.history)||task.history.length!==5||
    !exact(task.history.slice(0,4),ORIGINAL.history))return false;
  const event=task.history[4],at=event.at;
  if(event.event!==MIAI_MERGED_RECOVERY_EVENT||event.actor!==actor)return false;
  let proof:unknown;try{proof=JSON.parse(event.detail)}catch{return false}
  if(!exactProof(proof,at))return false;
  const expected=fields(proof,at);
  return exact(task.resultCommitSha,expected.resultCommitSha)&&task.executionClaim===null&&
    exact(task.gitOperationCheckpoint,expected.gitOperationCheckpoint)&&exact(task.deliveryHandoff,expected.deliveryHandoff)&&
    exact(task.deploymentVerification,expected.deploymentVerification)&&task.completedAt===expected.completedAt&&
    (task.revision===undefined||(Number.isSafeInteger(task.revision)&&task.revision>=expected.revision))&&exact(task.history,expected.history);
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
