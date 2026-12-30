import { createHash } from 'node:crypto';
import type { SeoTaskRecord, SeoTaskDescendantPublicationBinding, SeoTaskNoEditPublicationBinding } from '../../db/src/site-operations-schema.js';
import { hasRecordedSeoTaskRefusal } from './seo-task-refusal.js';

export type DescendantObservation = Omit<SeoTaskDescendantPublicationBinding,'scopeDigest'>;
export const IMPROV_HISTORICAL_ID='seo-miai-improv-day-archive-decision-20261215';
const sha=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{40}$/.test(v);
const digest=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
const obj=(v:unknown):v is Record<string,any>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:unknown,keys:string[])=>obj(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const text=(v:unknown):v is string=>typeof v==='string'&&v.trim()===v&&v.length>0;
export const descendantPath=(p:unknown):p is string=>text(p)&&p.length<=240&&!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(p)&&!p.startsWith('/')&&!p.includes('%')&&!/[\\\x00-\x1f\x7f]/.test(p)&&p.split('/').every(s=>!!s&&s!=='.'&&s!=='..'&&s.toLowerCase()!=='.git');
export const descendantPathConflict=(a:string,b:string)=>a===b||a.startsWith(b+'/')||b.startsWith(a+'/');
const canonical=(v:any):any=>{if(v===null||typeof v==='string'||typeof v==='boolean'||typeof v==='number'&&Number.isFinite(v))return v;
 if(Array.isArray(v))return v.map(canonical);
 if(obj(v))return Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])]));
 throw Error('non-JSON proof value');};
export const descendantDigest=(v:unknown)=>createHash('sha256').update(JSON.stringify(canonical(v))).digest('hex');
export const descendantInstant=(raw:unknown):number=>{
 if(typeof raw!=='string')return NaN;
 const m=/^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d{1,9}))?Z$/.exec(raw);
 if(!m)return NaN;
 const normalized=m[1]+'.'+(m[2]??'').padEnd(3,'0').slice(0,3)+'Z',at=Date.parse(normalized);
 return Number.isFinite(at)&&new Date(at).toISOString()===normalized?at:NaN;
};
const scopeOrigin=(u:unknown):string|null=>{try{if(typeof u!=='string')return null;const x=new URL(u);return x.href===u&&x.protocol==='https:'&&!x.port&&!x.username&&!x.password&&!x.search&&!x.hash&&x.pathname==='/'?x.origin:null;}catch{return null;}};
const target=(u:unknown,origin:string):string|null=>{try{if(typeof u!=='string'||/%|[?#]/.test(u))return null;const x=new URL(u);return x.href===u&&x.origin===origin&&!x.username&&!x.password&&x.pathname!=='/'&&!x.pathname.startsWith('//')?x.pathname.replace(/\/+$/,''):null;}catch{return null;}};

// The same Git compare HTTP response already used for ancestry must be
// complete and refer to the exact commits before its changed-file list is
// useful. The documented 300-file cap is ambiguous at exactly 300.
export function completeDescendantPaths(raw:unknown,base:string,head:string):string[]|null{
 if(!obj(raw)||!sha(base)||!sha(head)||base===head||raw.status!=='ahead'||!Number.isSafeInteger(raw.ahead_by)||raw.ahead_by<=0||raw.behind_by!==0||
  raw.base_commit?.sha!==base||raw.merge_base_commit?.sha!==base||!Array.isArray(raw.commits)||!raw.commits.length||
  !Number.isSafeInteger(raw.total_commits)||raw.total_commits!==raw.ahead_by||raw.commits.length!==raw.ahead_by||raw.commits.length>=250||
  raw.commits.some((x:any)=>!obj(x)||!sha(x.sha)||x.sha===base)||new Set(raw.commits.map((x:any)=>x.sha)).size!==raw.commits.length||
  raw.commits.at(-1)?.sha!==head||!Array.isArray(raw.files)||raw.files.length>=300)return null;
 const files:string[]=[];
 for(const f of raw.files){
  if(!obj(f)||!descendantPath(f.filename)||!sha(f.sha)||!['added','modified','removed'].includes(f.status)||f.previous_filename!=null||files.some(p=>descendantPathConflict(p,f.filename)))return null;
  files.push(f.filename);
 }
 return files.sort();
}
export function descendantScopeUnchanged(paths:unknown,changes:unknown):boolean{
 return Array.isArray(paths)&&paths.length>0&&paths.length<=50&&paths.every(descendantPath)&&new Set(paths).size===paths.length&&!paths.some((p,i)=>paths.some((q,j)=>i!==j&&descendantPathConflict(p,q)))&&
  Array.isArray(changes)&&changes.length<300&&changes.every(descendantPath)&&new Set(changes).size===changes.length&&
  !paths.some(p=>changes.some(c=>descendantPathConflict(p,c)));
}

// Verify the actual GitHub PR metadata and complete first-page files on the
// exact Task handoff. Only an already-merged exact scope can be settled.
export function descendantPrScope(t:any,p:unknown,files:unknown,defaultBranch:string):boolean{
 if(!obj(p)||!Array.isArray(files)||!t?.gitOperationCheckpoint||!t?.deliveryHandoff)return false;
 const cp=t.gitOperationCheckpoint,h=t.deliveryHandoff;
 return p.number===h.prNumber&&p.state==='closed'&&p.merged===true&&p.draft===false&&p.html_url===h.prUrl&&
  p.head?.sha===cp.headSha&&p.head.ref===cp.branch&&p.head.repo?.full_name===t.repo&&p.base?.repo?.full_name===t.repo&&p.base.sha===cp.baseSha&&
  text(defaultBranch)&&p.base.ref===defaultBranch&&p.base.ref!==cp.branch&&p.merge_commit_sha===t.resultCommitSha&&Number.isFinite(descendantInstant(p.merged_at))&&
  descendantInstant(p.merged_at)<=descendantInstant(t.completedAt)&&Number.isSafeInteger(p.changed_files)&&p.changed_files===cp.paths.length&&files.length===cp.paths.length&&
  files.every(f=>obj(f)&&descendantPath(f.filename)&&sha(f.sha)&&['added','modified','removed'].includes(f.status)&&f.previous_filename==null)&&
  new Set(files.map(f=>f.filename)).size===files.length&&cp.paths.every((path:string)=>files.some(f=>f.filename===path));
}

// This is only a pre-filter for the existing strict ownership receipt, not
// authority to settle anything. Do not introduce proof requests on same-SHA,
// refused, foreign, unknown, reserved-recovery or in-flight Tasks.
const ordinaryHistory=new Set(['ready','worker_claimed','cancelled_wrong_target','superseded_duplicate','worker_reclaimed','draft_editorial_pass_pending_release','worker_git_handoff_intent','direct_repository_batch_merged','production_rendered_body_verified','git_operation_started','delivery_push_reconciled','delivery_pr_opened','central_ci_passed','delivery_merged','deployment_verified','direct_pr_open','git_handoff_intent','production_verified','delivery_push_pending','git_checkpoint_started','git_checkpoint_handoff_intent','delivery_failed','central_ci_target_verifier_retry','delivery_branch_push_pending','clef_native_retrospective','direct_repository_batch_pr_open']);
export function descendantCandidate(t:any,productionUrl:string,projection=false):boolean{
 try{
  const origin=scopeOrigin(productionUrl),cp=t?.gitOperationCheckpoint,h=t?.deliveryHandoff,v=t?.deploymentVerification;
  if(!origin||!t||t.status!=='completed'||t.executionClaim!==null||(!projection&&t.gitOperationCheckpointRequired!==true)||!text(t.id)||!text(t.siteId)||
   !/^[-.\w]+\/[-.\w]+$/.test(t.repo)||!sha(t.resultCommitSha)||!Number.isFinite(descendantInstant(t.completedAt))||
   hasRecordedSeoTaskRefusal(t)||cp?.phase!=='handed_off'||!sha(cp.baseSha)||!sha(cp.headSha)||!text(cp.runId)||cp.branch!=='seo/'+t.id||
   !Array.isArray(cp.paths)||!cp.paths.length||cp.paths.length>50||!cp.paths.every(descendantPath)||new Set(cp.paths).size!==cp.paths.length||
   h?.state!=='merged'||h.branch!==cp.branch||h.headSha!==cp.headSha||h.baseSha!==cp.baseSha||h.lastError!==''||
   !Number.isInteger(h.prNumber)||h.prNumber<=0||h.prUrl!=='https://github.com/'+t.repo+'/pull/'+h.prNumber||
   !Array.isArray(t.history)||!t.history.length||t.history.length>=100||t.history[0]?.event!=='ready'||
   t.history.some((e:any)=>!obj(e)||!ordinaryHistory.has(e.event)||/refus|denied|reject|review_required|recovery_/i.test(e.event))||
   t.history.filter((e:any)=>['delivery_merged','direct_repository_batch_merged'].includes(e.event)&&e.at===t.completedAt).length!==1||
   !Array.isArray(t.articleIds)||!Array.isArray(t.targetUrls)||!t.targetUrls.length||t.targetUrls.length>20||
   !Array.isArray(t.acceptanceChecks)||!['pending','failed','verified'].includes(v?.status)||v?.legacyPagesAliasBinding!=null||
   (v?.status==='verified'&&v.productionUrl!==productionUrl))return false;
  const keys=t.targetUrls.map((u:string)=>target(u,origin));
  if(keys.some((k:any)=>!k)||new Set(keys).size!==keys.length)return false;
  // Explicit target acceptance, not a weaker bare HTTP observation. Never
  // adopt an alias. All checks must refer to exactly declared targets.
  return t.targetUrls.every((u:string)=>t.acceptanceChecks.some((c:any)=>c.url===u))&&t.acceptanceChecks.every((c:any)=>
   obj(c)&&t.targetUrls.includes(c.url)&&typeof c.containsText==='string'&&c.containsText.trim().length>0&&Array.isArray(c.internalLinks)&&c.internalLinks.every((l:any)=>typeof l==='string'));
 }catch{return false;}
}
const keys=['version','mode','observedAt','observedDeploymentSha','pagesDeploymentId','deployedAt','sourceScope','sourceDigest'];
function observationOK(t:any,o:unknown,now:number):o is DescendantObservation{
 if(!exact(o,keys)||!obj(o)||o.version!==1||!['release_verified','historical_ownership_only'].includes(o.mode)||
   !['unchanged_paths','improv_day_row'].includes(o.sourceScope)||!digest(o.sourceDigest)||!sha(o.observedDeploymentSha)||!uuid(o.pagesDeploymentId)||
   !descendantCandidate(t,t?.deploymentVerification?.productionUrl,true))return false;
 const v=t.deploymentVerification,observed=descendantInstant(o.observedAt),checked=descendantInstant(v.checkedAt),deployed=descendantInstant(o.deployedAt),completed=descendantInstant(t.completedAt);
 if(deployed===observed&&typeof o.deployedAt==='string'&&/[1-9]/.test((o.deployedAt.match(/\.(\d+)Z$/)?.[1]??'').slice(3)))return false;
 if(v.status!=='verified'||!sha(v.deployedCommitSha)||v.deployedCommitSha===t.resultCommitSha||o.observedDeploymentSha===t.resultCommitSha||
  !(completed<=checked&&checked<=observed&&completed<=deployed&&deployed<=observed&&observed<=now)||typeof v.detail!=='string'||!v.detail.includes('deployment='+v.deployedCommitSha))return false;
 if(o.mode==='release_verified')return o.sourceScope==='unchanged_paths'&&o.observedDeploymentSha===v.deployedCommitSha&&o.observedAt===v.checkedAt;
 return o.sourceScope==='improv_day_row'&&t.id===IMPROV_HISTORICAL_ID&&o.observedAt!==v.checkedAt&&
  t.resultCommitSha==='f9128e43ed376be58caa8b18fbe04fe25eca710e'&&v.deployedCommitSha==='9c0dae04251a129ad3e04ebff9204403ccbc9cdb'&&v.checkedAt==='2026-12-15T15:57:52.324Z'&&o.observedDeploymentSha==='979e725714a5179a6b6068b6f2f28ddfac103a0e'&&
  t.siteId==='miai-no-atode'&&t.repo==='nomuonji/miai-no-atode'&&t.targetUrls.length===1&&t.targetUrls[0]==='https://miai.antonbase.com/deai-wa-saiaku/improv-day/';
}
function scopedTask(t:any){
 const v=t.deploymentVerification,{descendantPublicationBinding:_ignored,...receipt}=v;
 return {id:t.id,siteId:t.siteId,repo:t.repo,status:t.status,resultCommitSha:t.resultCommitSha,completedAt:t.completedAt,
  articleIds:t.articleIds,targetUrls:t.targetUrls,acceptanceChecks:t.acceptanceChecks,history:t.history,
  executionClaim:t.executionClaim,
  gitOperationCheckpoint:t.gitOperationCheckpoint,deliveryHandoff:t.deliveryHandoff,deploymentVerification:receipt};
}
// Internal caller has just independently acquired real Git/provider/public
// evidence; this helper merely binds that observation to the exact Task
// record in the existing CAS. Public tool input never accepts this field.
export function bindDescendantObservation(t:SeoTaskRecord,o:DescendantObservation,now=Date.now()):SeoTaskDescendantPublicationBinding|null{
 if(!descendantCandidate(t,t.deploymentVerification.productionUrl??'')||!observationOK(t,o,now))return null;
 return {...o,scopeDigest:descendantDigest({task:scopedTask(t),observation:o})};
}
export function witnessedDescendantPublication(t:any,now=Date.now()):boolean{
 try{const p=t?.deploymentVerification?.descendantPublicationBinding;
  if(!exact(p,[...keys,'scopeDigest'])||!digest(p.scopeDigest))return false;
  const {scopeDigest,...o}=p;
  return observationOK(t,o,now)&&scopeDigest===descendantDigest({task:scopedTask(t),observation:o});
 }catch{return false;}
}

// One pre-reviewed historical completed task. This is a one-time observation
// hint only; no caller metadata or old display receipt can create authority.
export function exactImprovHistoricalCandidate(t:any):boolean{
 try{return t?.id===IMPROV_HISTORICAL_ID&&t.revision===10&&t.gitOperationCheckpointRequired===true&&
  t.deploymentVerification?.descendantPublicationBinding==null&&descendantCandidate(t,'https://miai.antonbase.com/')&&
  descendantDigest({revision:t.revision,updatedAt:t.updatedAt,executionSummary:t.executionSummary,task:scopedTask(t)})==='bd81566b12ceab36fd3e10984ef221ef16c82cfd5f1962beb30d6aa79347d45d';}catch{return false;}
}
const improvBlobs=['57e80d237e499f8f60f726a802a5a96db4c79cb2','23418a549338b9a12c2515d654ce805811c27f54','800b534a0154ec3885f247a57e0c34fb3a9282e4'];
export function improvRowsDigest(rows:unknown[],blobs:unknown[]):string|null{
 try{if(!Array.isArray(rows)||rows.length!==3||!Array.isArray(blobs)||JSON.stringify(blobs)!==JSON.stringify(improvBlobs))return null;
 const ds=rows.map(descendantDigest);return ds.every(d=>d==='a40e9a5167ced27a8c96241ca046cdf6fbb88d82602f17f622d94b30462a3da2')?descendantDigest({path:'src/data/worstEncounters.json',blobs,rowDigest:ds[0]}):null;}catch{return null;}
}
export function improvHistoricalRowProof(files:unknown[]):string|null{
 try{
  const blobs=improvBlobs;
  if(!Array.isArray(files)||files.length!==3)return null;
  const rows:unknown[]=[];
  for(let i=0;i<files.length;i++){
   const f=files[i] as any;
   if(!obj(f)||f.type!=='file'||f.path!=='src/data/worstEncounters.json'||f.sha!==blobs[i]||f.encoding!=='base64'||typeof f.content!=='string')return null;
   const b64=f.content.replace(/\s/g,'');
   if(!/^[A-Za-z0-9+/]*={0,2}$/.test(b64)||b64.length%4!==0||b64.length>700000)return null;
   const bytes=Buffer.from(b64,'base64');
   if(bytes.length!==f.size||bytes.toString('base64')!==b64||createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex')!==f.sha)return null;
   const json=JSON.parse(bytes.toString('utf8'));
   if(!obj(json)||json.version!==1||!Array.isArray(json.entries)||json.entries.length!==42||
      json.entries.some((r:any)=>!obj(r)||typeof r.id!=='string')||new Set(json.entries.map((r:any)=>r.id)).size!==42)return null;
   const r=json.entries.find((r:any)=>r.id==='improv-day');
   if(!r)return null;rows.push(r);
  }
  return improvRowsDigest(rows,blobs);
 }catch{return null;}
}

// Introduction push only. The actual central commit metadata must confirm the
// reviewed single-parent squash and exact file set before one exact lookup.
export const DESCENDANT_INTRO_TITLE='Bind verified descendant publication and settle one historic Improv day ownership';
export function descendantIntroduction(event:unknown):{sha:string;before:string}|null{
 if(!obj(event)||!obj(event.head_commit)||!obj(event.repository))return null;
 return event.ref==='refs/heads/main'&&event.repository.full_name==='nomuonji/keywords'&&sha(event.after)&&sha(event.before)&&event.before!==event.after&&
  event.head_commit.id===event.after&&typeof event.head_commit.message==='string'&&event.head_commit.message.split('\n')[0]===DESCENDANT_INTRO_TITLE?
  {sha:event.after,before:event.before}:null;
}
const introductionFiles:Record<string,string>={
 'packages/commands/src/seo-descendant-publication.ts':'added',
 'scripts/seo-descendant-publication-smoke.ts':'added',
 'packages/commands/src/remote-site-operations.ts':'modified',
 'packages/commands/src/editorial-site-worklist.ts':'modified',
 'packages/db/src/site-operations-schema.ts':'modified',
 'scripts/seo-publication-evidence.ts':'modified',
 'scripts/seo-publication-verifier.ts':'modified',
 'scripts/seo-delivery-controller.ts':'modified',
 'package.json':'modified'
};
export function descendantIntroductionCommit(h:{sha:string;before:string},metadata:unknown):boolean{
 if(!obj(metadata)||!sha(h.sha)||!sha(h.before)||metadata.sha!==h.sha||!Array.isArray(metadata.parents)||metadata.parents.length!==1||
  metadata.parents[0]?.sha!==h.before||!Array.isArray(metadata.files)||metadata.files.length!==Object.keys(introductionFiles).length)return false;
 return new Set(metadata.files.map((f:any)=>f?.filename)).size===metadata.files.length&&metadata.files.every((f:any)=>obj(f)&&
  Object.hasOwn(introductionFiles,f.filename)&&f.status===introductionFiles[f.filename]&&f.previous_filename==null&&sha(f.sha));
}

// The exact Dec 30 read-only Job World verification Task is a reviewed
// historical case, not a general technical-task exemption. Caller-supplied
// taskType/history/claim/commit fields are insufficient; the already existing
// provider/managed-Git verifier must observe this exact pre-Task deployment.
export const JOBWORLD_NO_EDIT_ID='my46-pubverify-job-world-20261230';
export const JOBWORLD_NO_EDIT_SHA='9515b7afbf87cb4abc020d8999ad2352bd6e564a';
export const JOBWORLD_NO_EDIT_DEPLOYMENT='693615cb-ca32-4551-9c57-33c200261997';
export const JOBWORLD_NO_EDIT_DEPLOYED_AT='2026-12-30T08:56:22.786102Z';
const jobWorldNoEditScopeSha='6cd321f06166b3755c06bba51c6318607721f642e6589ccdf796e9e3d3d28c87';
const jobWorldNoEditFullSha='db357130c1d1f85b3032e1b1c5337d1d920adf871bb1f252590d895057ac3b99';
const jobWorldNoEditCreatedAt='2026-12-30T10:40:42.668Z';
const jobWorldNoEditCompletedAt='2026-12-30T10:40:51.041Z';
const jobWorldNoEditTargets=["https://job.antonbase.com/jobs/hair-stylist","https://job.antonbase.com/jobs/career-counselor","https://job.antonbase.com/jobs/harbor-pilot","https://job.antonbase.com/jobs/manga-assistant","https://job.antonbase.com/jobs/kimono-dresser","https://job.antonbase.com/jobs/perfumer","https://job.antonbase.com/jobs/nail-artist","https://job.antonbase.com/jobs/tattoo-artist","https://job.antonbase.com/jobs/taxonomist","https://job.antonbase.com/jobs/data-center-technician","https://job.antonbase.com/jobs/jockey","https://job.antonbase.com/jobs/bread-baker","https://job.antonbase.com/jobs/golf-greenkeeper","https://job.antonbase.com/jobs/mushroom-forager","https://job.antonbase.com/jobs/cheese-maker","https://job.antonbase.com/jobs/fossil-preparator","https://job.antonbase.com/jobs/cultural-property-restorer","https://job.antonbase.com/jobs/tea-master","https://job.antonbase.com/jobs/document-conservator","https://job.antonbase.com/jobs/pearl-culturist"];
export type NoEditObservation=Omit<SeoTaskNoEditPublicationBinding,'scopeDigest'>;
function noEditScope(t:any,projectionWithoutArticleIds=false){
 const {noEditPublicationBinding:_ignored,...deploymentVerification}=t.deploymentVerification;
 return {id:t.id,siteId:t.siteId,repo:t.repo,status:t.status,resultCommitSha:t.resultCommitSha,completedAt:t.completedAt,
  articleIds:projectionWithoutArticleIds?[]:t.articleIds,targetUrls:t.targetUrls,acceptanceChecks:t.acceptanceChecks,history:t.history,
  executionClaim:t.executionClaim,gitOperationCheckpoint:t.gitOperationCheckpoint,deliveryHandoff:t.deliveryHandoff,deploymentVerification};
}
function noEditScopeMatches(t:any,projectionWithoutArticleIds=false):boolean{
 try{return t?.id===JOBWORLD_NO_EDIT_ID&&t.siteId==='wiki-job-world'&&t.repo==='nomuonji/job-world'&&
  (!projectionWithoutArticleIds||!Object.hasOwn(t,'articleIds'))&&
  descendantDigest(noEditScope(t,projectionWithoutArticleIds))===jobWorldNoEditScopeSha&&
  !hasRecordedSeoTaskRefusal(t);}catch{return false;}
}
function noEditFullMatches(t:any):boolean{
 try{return noEditScopeMatches(t)&&t.taskType==='technical'&&t.createdBy==='my46-recovery'&&
  t.dedupeKey==='my46-published-verification:job-world:20261230'&&t.createdAt===jobWorldNoEditCreatedAt&&
  t.gitOperationCheckpointRequired===true&&t.evaluation===null&&
  descendantDigest({...noEditScope(t),evidence:t.evidence,executionSummary:t.executionSummary})===jobWorldNoEditFullSha;}catch{return false;}
}
export function exactJobWorldNoEditCandidate(t:any):boolean{
 return t?.revision===3&&t.updatedAt===jobWorldNoEditCompletedAt&&
  t.deploymentVerification?.noEditPublicationBinding==null&&noEditFullMatches(t);
}
const noEditKeys=['version','mode','observedAt','observedDeploymentSha','pagesDeploymentId','deployedAt','defaultBranch','defaultHeadSha'];
function noEditObservationOK(o:unknown,now:number):o is NoEditObservation{
 return exact(o,noEditKeys)&&obj(o)&&o.version===1&&o.mode==='reviewed_no_edit_ownership'&&
  o.observedDeploymentSha===JOBWORLD_NO_EDIT_SHA&&o.defaultHeadSha===JOBWORLD_NO_EDIT_SHA&&o.defaultBranch==='main'&&
  o.pagesDeploymentId===JOBWORLD_NO_EDIT_DEPLOYMENT&&o.deployedAt===JOBWORLD_NO_EDIT_DEPLOYED_AT&&
  descendantInstant(o.deployedAt)<descendantInstant(jobWorldNoEditCreatedAt)&&
  descendantInstant(jobWorldNoEditCompletedAt)<=descendantInstant(o.observedAt)&&descendantInstant(o.observedAt)<=now;
}
function noEditProofMatches(p:unknown,now:number):p is SeoTaskNoEditPublicationBinding{
 try{if(!exact(p,[...noEditKeys,'scopeDigest'])||!obj(p)||!digest(p.scopeDigest))return false;
  const {scopeDigest,...o}=p;
  return noEditObservationOK(o,now)&&scopeDigest===descendantDigest({taskScopeSha:jobWorldNoEditScopeSha,observation:o});
 }catch{return false;}
}
// Only the internal caller can supply this observation to the existing Task
// CAS after re-reading the real provider and exact managed default Git ref.
export function bindJobWorldNoEditObservation(t:SeoTaskRecord,o:NoEditObservation,now=Date.now()):SeoTaskNoEditPublicationBinding|null{
 if(t.revision!==4||!noEditFullMatches(t)||!noEditObservationOK(o,now)||t.deploymentVerification.noEditPublicationBinding!=null)return null;
 return {...o,scopeDigest:descendantDigest({taskScopeSha:jobWorldNoEditScopeSha,observation:o})};
}
export function witnessedJobWorldNoEdit(t:any,now=Date.now(),projectionWithoutArticleIds=false):SeoTaskNoEditPublicationBinding|null{
 const p=t?.deploymentVerification?.noEditPublicationBinding;
 return noEditScopeMatches(t,projectionWithoutArticleIds)&&noEditProofMatches(p,now)?p:null;
}
// The private resume calculator consumes a genuine scoped connector result.
// It cannot authenticate pasted JSON. This exact projected row alone may
// carry zero articleIds without implying unknown ownership; all other rows
// retain the existing path/identity/collision protections.
export function exactJobWorldNoEditOwnershipRow(r:any,siteId:string,repository:string,at:number):boolean{
 return exact(r,['taskId','status','targetUrls','articleIds','targetScope','recordedRefusal','priorDenialOrReview','priorOperationUnresolved','checkpoint','claimState','handoffState','heldTargets','protectedScope','requiresPathProof','requiresIdentityProof','reviewedNoEditOwnership'])&&
  siteId==='wiki-job-world'&&repository==='nomuonji/job-world'&&r?.taskId===JOBWORLD_NO_EDIT_ID&&
  r.status==='completed'&&JSON.stringify(r.targetUrls)===JSON.stringify(jobWorldNoEditTargets)&&Array.isArray(r.articleIds)&&r.articleIds.length===0&&
  r.targetScope==='same_origin'&&r.recordedRefusal===false&&r.priorDenialOrReview===false&&r.priorOperationUnresolved===false&&
  r.heldTargets===false&&r.protectedScope===false&&r.requiresPathProof===false&&r.requiresIdentityProof===false&&
  exact(r.checkpoint,['state'])&&r.checkpoint.state==='none'&&r.claimState==='none'&&r.handoffState==='none'&&
  noEditProofMatches(r.reviewedNoEditOwnership,at);
}
export const JOBWORLD_NO_EDIT_INTRO_TITLE='Bind one reviewed Job World post-publication no-edit ownership receipt';
export function noEditIntroduction(event:unknown):{sha:string;before:string}|null{
 if(!obj(event)||!obj(event.head_commit)||!obj(event.repository))return null;
 return event.ref==='refs/heads/main'&&event.repository.full_name==='nomuonji/keywords'&&sha(event.after)&&sha(event.before)&&event.before!==event.after&&
  event.head_commit.id===event.after&&typeof event.head_commit.message==='string'&&event.head_commit.message.split('\n')[0]===JOBWORLD_NO_EDIT_INTRO_TITLE?
  {sha:event.after,before:event.before}:null;
}
const noEditIntroFiles=[
 'packages/commands/src/seo-descendant-publication.ts','packages/db/src/site-operations-schema.ts','packages/commands/src/remote-site-operations.ts',
 'scripts/seo-publication-verifier.ts','scripts/seo-delivery-controller.ts','packages/commands/src/editorial-site-worklist.ts',
 'packages/commands/src/editorial-resume-evidence.ts','scripts/seo-descendant-publication-smoke.ts',
 'packages/commands/src/seo-miai-merged-recovery.ts','scripts/editorial-draft-coordinator-smoke.ts'
];
export function noEditIntroductionCommit(h:{sha:string;before:string},metadata:unknown):boolean{
 if(!obj(metadata)||!sha(h.sha)||!sha(h.before)||metadata.sha!==h.sha||!Array.isArray(metadata.parents)||metadata.parents.length!==1||
  metadata.parents[0]?.sha!==h.before||!Array.isArray(metadata.files)||metadata.files.length!==noEditIntroFiles.length)return false;
 return new Set(metadata.files.map((f:any)=>f?.filename)).size===metadata.files.length&&metadata.files.every((f:any)=>obj(f)&&
  noEditIntroFiles.includes(f.filename)&&f.status==='modified'&&f.previous_filename==null&&sha(f.sha));
}
