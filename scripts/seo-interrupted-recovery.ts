import { preparedHandoffObservation } from './seo-prepared-handoff-observation.js';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { draftReclaimDispatchInputs } from '../packages/commands/src/seo-direct-draft-reclaim.js';
import { verifySeoSiteBuild } from './seo-site-ci.js';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { seoTaskGet, seoTaskUpdate, siteRegistryGet, reclaimVerifiedExpiredDraft } from '../packages/commands/src/remote-site-operations.js';
import { hasRecordedSeoTaskRefusal } from '../packages/commands/src/seo-task-refusal.js';
import type { SeoTaskRecord } from '../packages/db/src/site-operations-schema.js';

type Task = Pick<SeoTaskRecord,'id'|'revision'|'repo'|'siteId'|'status'|'history'|'executionClaim'|'gitOperationCheckpoint'|'deliveryHandoff'>;
type Site = {id:string; status:string; repository:string};
type Read = (path:string)=>Promise<unknown>;
type Obj = Record<string,unknown>;
const obj=(v:unknown):Obj=>v!==null&&typeof v==='object'&&!Array.isArray(v)?v as Obj:{};
const sha=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{40}$/.test(v);
const allowedEvents=new Set(['ready','worker_claimed','git_checkpoint_started','worker_reclaimed_checkpoint_review_required','recovery_readonly_diagnosis','allocation_classified']);
// Historical prepared-start event observed in October records. Accept only its
// explicit preflight form, tied to the original claim; other unknown events fail closed.
function isOrdinaryHistory(task:Task) {
  const cp=task.gitOperationCheckpoint;
  const claims=task.history.filter(e=>e.event==='worker_claimed' && typeof e.detail==='string' && e.detail.includes('run '+cp?.runId+';'));
  const legacy=task.history.filter(e=>e.event==='git_operation_started');
  if (legacy.length===0) return task.history.every(e=>allowedEvents.has(e.event));
  if (legacy.length!==1 || claims.length!==1 || !cp) return false;
  const [event]=legacy, [claim]=claims;
  return event.actor===claim.actor && event.actor==='chatgpt_seo_worker'
    && typeof event.detail==='string' && /^Prepared-commit transport selected before claim\. Base [a-f0-9]{8}; target [^;\n]+ only; central exact-SHA CI and production remain pending\.$/.test(event.detail)
    && event.detail.startsWith('Prepared-commit transport selected before claim. Base '+cp.baseSha.slice(0,8)+';')
    && Number.isFinite(Date.parse(event.at)) && Number.isFinite(Date.parse(claim.at))
    && Date.parse(event.at)>=Date.parse(claim.at)
    && task.history.indexOf(event)>task.history.indexOf(claim)
    && task.history.every(e=>e===event||allowedEvents.has(e.event));
}
// An old verified-branch start may have created exactly its initial ref,
// but no implementation commit. Only retire this exact, ordinary history;
// never re-use/delete the ref or promote the abandoned operation.
function emptyVerifiedStartHistory(task:Task):boolean {
  const cp=task.gitOperationCheckpoint, claim=task.executionClaim;
  if(!cp||!claim||claim.actor!=='seo_worker'||cp.paths.length!==1||!/\.(md|mdx)$/.test(cp.paths[0])
    ||cp.detail!=='Started Git checkpoint for verified_branch transport from main HEAD. Will create seo/<task-id> branch and push one file change.')return false;
  const h=task.history;
  if(h.length!==6||h[0].event!=='ready'||h[1].event!=='cooldown_boundary'||h[1].actor!=='seo_manager'
    ||h[2].event!=='cooldown_deferred'||h[2].actor!=='seo_manager'
    ||h[3].event!=='revalidated_and_reopened'||h[3].actor!=='chatgpt-seo-planner'
    ||h[4].event!=='worker_claimed'||h[4].actor!==claim.actor||!h[4].detail.includes('run '+cp.runId+';')
    ||h[5].event!=='git_checkpoint_started'||h[5].actor!==claim.actor
    ||h[5].detail!=='Started Git operation checkpoint phase=started for verified_branch transport on '+cp.branch+' from base '+cp.baseSha+'. Path: '+cp.paths[0]+'.')return false;
  const times=h.map(e=>Date.parse(e.at));
  return times.every((t,i)=>Number.isFinite(t)&&(i===0||t>=times[i-1]))&&times[4]===Date.parse(claim.claimedAt)
    &&times[5]<=Date.parse(cp.updatedAt)&&Date.parse(cp.updatedAt)<=Date.parse(claim.expiresAt);
}

// Terminal-only retirement of an ordinary prepared intent whose exact old
// source and unreferenced candidate both differ from the current article.
// Do not interpret a later reclaim, delivery attempt, or review as ordinary.
// Job-world's JSON files are collections, not whole-article replacements.
const isJobCollection=(task:Task)=>task.repo==='nomuonji/job-world'&&task.siteId==='wiki-job-world'
  &&task.gitOperationCheckpoint?.paths.length===1
  &&/^src\/data\/jobs\/[a-z-]+\.json$/.test(task.gitOperationCheckpoint.paths[0]);

export function distinctSingleJobRecord(before:string,current:string,prepared:string):string|null {
  try{
    const parse=(s:string)=>{
      const v=obj(JSON.parse(s));
      if(Object.keys(v).sort().join(',')!=='industry,jobs'||!Array.isArray(v.jobs)||!v.jobs.length)return null;
      const jobs=v.jobs.map(obj);
      const ids=jobs.map(j=>j.slug);
      if(ids.some(id=>typeof id!=='string'||! /^[a-z0-9-]+$/.test(id))||new Set(ids).size!==ids.length)return null;
      return {industry:v.industry,jobs,ids};
    };
    const a=parse(before),b=parse(current),c=parse(prepared);
    if(!a||!b||!c||!isDeepStrictEqual(a.industry,c.industry)||!isDeepStrictEqual(a.industry,b.industry)
      ||!isDeepStrictEqual(a.ids,c.ids))return null;
    const changed=a.jobs.map((j,i)=>isDeepStrictEqual(j,c.jobs[i])?-1:i).filter(i=>i!==-1);
    if(changed.length!==1)return null;
    const i=changed[0],slug=a.ids[i],latest=b.jobs.find(j=>j.slug===slug);
    return typeof slug==='string'&&latest&&!isDeepStrictEqual(latest,a.jobs[i])&&!isDeepStrictEqual(latest,c.jobs[i])?slug:null;
  }catch{return null;}
}
function abandonedPreparedIntentHistory(task:Task):boolean {
  const cp=task.gitOperationCheckpoint, claim=task.executionClaim;
  if(!cp||!claim||!sha(cp.headSha)||cp.paths.length!==1)return false;
  const jobCollection=isJobCollection(task);
  if(jobCollection ? claim.actor!=='chatgpt_seo_worker' :
    claim.actor!=='seo_worker'||!/^src\/content\/(?:blog|articles)\/[A-Za-z0-9_-]+\.mdx?$/.test(cp.paths[0]))return false;
  const h=task.history;
  if(h.length!==4||h[0].event!=='ready'||h[0].actor!==(jobCollection?'scheduled_chatgpt_seo_manager':'chatgpt_scheduler')
    ||h[1].event!=='worker_claimed'||h[1].actor!==claim.actor||!h[1].detail.includes('run '+cp.runId+';')
    ||h[2].event!=='git_checkpoint_started'||h[2].actor!==claim.actor
    ||h[3].event!=='git_checkpoint_handoff_intent'||h[3].actor!==claim.actor||!h[3].detail.includes(cp.headSha))return false;
  const times=h.map(e=>Date.parse(e.at)),updated=Date.parse(cp.updatedAt);
  return times.every((t,i)=>Number.isFinite(t)&&(i===0||t>=times[i-1]))
    &&times[1]===Date.parse(claim.claimedAt)&&times[2]<=updated&&updated<=times[3]
    &&times[3]===Date.parse(claim.heartbeatAt)&&times[3]<=Date.parse(claim.expiresAt);
}

const safePath=(p:string)=>!!p&&p.length<=240&&!p.startsWith('/')&&!p.includes('\\')&&p.split('/').every(part=>!!part&&part!=='.'&&part!=='..'&&!/[\u0000-\u001f\u007f]/.test(part));

// Explicit, case-bounded administrative disposition for the historical
// Yohaku time/budget task. This does not authorize any Git write or replay.
// Only a single plain description line may differ; the original erroneous
// fields, all other frontmatter and the entire body must remain byte-identical.
export function onlyYohakuDescriptionDrift(before:string,after:string):boolean {
  const mask=(text:string)=>{
    if (!text.startsWith('---\n') || text.includes('\r') || text.includes('\u0000')) return null;
    const end=text.indexOf('\n---\n',4);
    if(end<0)return null;
    const fm=text.slice(4,end);
    const lines=fm.split('\n');
    if(lines.filter(l=>/^description: /.test(l)).length!==1 ||
       lines.filter(l=>/^time: 5分$/.test(l)).length!==1 ||
       lines.filter(l=>/^budget: 0円$/.test(l)).length!==1 ||
       lines.filter(l=>/^time:/.test(l)).length!==1 ||
       lines.filter(l=>/^budget:/.test(l)).length!==1)return null;
    const i=lines.findIndex(l=>/^description: /.test(l));
    if(!/^description: [^\s"'|>!&*[\]{}][^\n]*$/.test(lines[i]))return null;
    lines[i]='description: <masked>';
    return lines.join('\n')+text.slice(end);
  };
  const a=mask(before), b=mask(after);
  return before!==after && a!==null && a===b;
}
function verifiedText(file:Obj):string|null {
  if(file.encoding!=='base64'||typeof file.content!=='string'||!sha(file.sha)
    ||typeof file.size!=='number'||file.size<1||file.size>200000)return null;
  const encoded=file.content.replace(/\s/g,'');
  if(!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded))return null;
  const bytes=Buffer.from(encoded,'base64');
  if(bytes.length!==file.size||bytes.toString('base64')!==encoded)return null;
  const digest=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
  const text=bytes.toString('utf8');
  return digest===file.sha&&Buffer.from(text,'utf8').equals(bytes)?text:null;
}

/** This packet is NOT an authorization, approval, write receipt or proof
 * that no dangling Git objects exist. It is a bounded read-only observation
 * for bounded administrative retirement under the current owner policy. */
export async function interruptedRetirementPacket(task:Task,site:Site,read:Read,readTask:()=>Promise<Task>,clock:number,allowDescriptionDrift=false,allowStaleSource=false,allowEmptyVerifiedBranch=false,allowAbandonedIntent=false) {
  const cp=task.gitOperationCheckpoint, h=task.deliveryHandoff, claim=task.executionClaim;
  const blocked=(reason:string)=>({kind:'blocked' as const,id:task.id,revision:task.revision,reason});
  if (task.status!=='in_progress'||site.status!=='active'||site.id!==task.siteId||site.repository!==task.repo
      ||!/^nomuonji\/[A-Za-z0-9_.-]+$/.test(task.repo)||task.repo==='nomuonji/moteru-lab'
      ||!(/^[A-Za-z0-9_-]{1,100}$/.test(task.id))) return blocked('inactive, restricted, or mismatched task/site');
  if (!cp||cp.phase!==(allowAbandonedIntent?'handoff_intent':'started')||cp.transport!==(allowEmptyVerifiedBranch?'verified_branch':'prepared')||(allowAbandonedIntent?!sha(cp.headSha)||cp.headSha===cp.baseSha:cp.headSha!==null)||!sha(cp.baseSha)
      ||cp.branch!=='seo/'+task.id||!cp.paths.length||cp.paths.length>50
      ||new Set(cp.paths).size!==cp.paths.length||!cp.paths.every(safePath)) return blocked('not a never-handed-off prepared start');
  if (!claim||claim.runId!==cp.runId||!Number.isFinite(clock)||!Number.isFinite(Date.parse(claim.expiresAt))||Date.parse(claim.expiresAt)>clock
      ||!Number.isFinite(Date.parse(cp.updatedAt))||Date.parse(cp.updatedAt)>clock) return blocked('active or unproven expired claim');
  if (h.state!=='none'||h.branch||h.headSha||h.baseSha||h.prNumber||h.prUrl||h.handedOffAt||h.lastError||h.validationSummary
      ||hasRecordedSeoTaskRefusal(task)
      ||!task.history.some(e=>e.event==='worker_claimed' && typeof e.detail==='string' && e.detail.includes('run '+cp.runId+';'))
      ||!(allowAbandonedIntent?abandonedPreparedIntentHistory(task):allowEmptyVerifiedBranch?emptyVerifiedStartHistory(task):isOrdinaryHistory(task))) return blocked('handoff, refusal, or unclassified history');
  if([allowDescriptionDrift,allowStaleSource,allowEmptyVerifiedBranch,allowAbandonedIntent].filter(Boolean).length>1)return blocked('incompatible retirement modes');
  const prefix='/repos/'+task.repo;
  const repoInfo=obj(await read(prefix));
  if (repoInfo.full_name!==task.repo||repoInfo.archived===true||typeof repoInfo.default_branch!=='string'
      ||!['main','master'].includes(repoInfo.default_branch)) return blocked('repository identity/default branch unproven');
  const mainPath=prefix+'/git/ref/heads/'+repoInfo.default_branch;
  const getMain=async()=>{const r=obj(await read(mainPath));return r.ref==='refs/heads/'+repoInfo.default_branch&&sha(obj(r.object).sha)?obj(r.object).sha as string:null;};
  const refPath=prefix+'/git/matching-refs/heads/'+cp.branch;
  const prPath=prefix+'/pulls?state=all&head='+encodeURIComponent('nomuonji:'+cp.branch)+'&per_page=100';
  const noRemote=async()=> {
    const refs=await read(refPath),prs=await read(prPath);
    return Array.isArray(refs)&&Array.isArray(prs)&&prs.length===0&&(allowEmptyVerifiedBranch
      ? refs.length===1&&obj(refs[0]).ref==='refs/heads/'+cp.branch&&obj(obj(refs[0]).object).sha===cp.baseSha
      : refs.length===0);
  };
  const current=await getMain();
  if (!current||!await noRemote()) return blocked('existing or unproven branch/PR');
  // Stale source is a retirement of an abandoned attempt, not a replay or
  // proof the desired correction was published. Limit to the ordinary single
  // text article case; an actual intent, remote effect, or refusal is excluded
  // by the preceding gates. Require original claim identity and forward ancestry.
  const staleSourceScope=allowStaleSource && cp.paths.length===1
    && /\.(md|mdx)$/.test(cp.paths[0])
    && ['chatgpt_seo_worker','seo_worker'].includes(claim.actor)
    && task.history.filter(e=>e.event==='worker_claimed' && e.actor===claim.actor
      && typeof e.detail==='string' && e.detail.includes('run '+cp.runId+';')).length===1;
  if(allowStaleSource&&!staleSourceScope)return blocked('stale source retirement scope or original claim unproven');
  if((staleSourceScope||allowEmptyVerifiedBranch||allowAbandonedIntent)&&current!==cp.baseSha){
    const ancestry=obj(await read(prefix+'/compare/'+cp.baseSha+'...'+current));
    if(ancestry.status!=='ahead'||ancestry.behind_by!==0||typeof ancestry.ahead_by!=='number'
       ||ancestry.ahead_by<1||obj(ancestry.merge_base_commit).sha!==cp.baseSha)
      return blocked('original base is not proven ancestor of current main');
  }
  let preparedBlob:string|undefined;
  if(allowAbandonedIntent){
    const head=cp.headSha;
    if(!sha(head)||current===cp.baseSha||current===head)return blocked('stale abandoned intent not proven');
    const commit=obj(await read(prefix+'/git/commits/'+head));
    if(commit.sha!==head||!Array.isArray(commit.parents)||commit.parents.length!==1
      ||obj(commit.parents[0]).sha!==cp.baseSha)return blocked('prepared commit identity or sole parent unproven');
    const compare=obj(await read(prefix+'/compare/'+cp.baseSha+'...'+head));
    if(compare.status!=='ahead'||compare.ahead_by!==1||compare.behind_by!==0
      ||obj(compare.merge_base_commit).sha!==cp.baseSha||!Array.isArray(compare.files)||compare.files.length!==1)
      return blocked('prepared commit complete single-file scope unproven');
    const changed=obj(compare.files[0]);
    if(changed.filename!==cp.paths[0]||changed.status!=='modified'||changed.previous_filename||!sha(changed.sha))
      return blocked('prepared file scope unproven');
    preparedBlob=changed.sha;
    const divergence=obj(await read(prefix+'/compare/'+current+'...'+head));
    if(divergence.status!=='diverged'||divergence.ahead_by!==1||typeof divergence.behind_by!=='number'
      ||divergence.behind_by<1||obj(divergence.merge_base_commit).sha!==cp.baseSha)
      return blocked('prepared intent not proven distinct from current main');
  }
  const descriptionScope=allowDescriptionDrift && task.repo==='nomuonji/yohaku-blog' && task.siteId==='yohaku'
    && cp.detail.endsWith('Remove misleading time/budget metadata only.') && cp.paths.length<=2
    && cp.paths.every(p=>/^content\/posts\/[a-zA-Z0-9_-]+\.md$/.test(p));
  const fingerprints:{path:string;blob:string;currentBlob?:string;preparedBlob?:string;recordSlug?:string;drift?:'description_only'|'stale_source'|'abandoned_prepared_intent'}[]=[];
  for (const path of cp.paths) {
    const file=prefix+'/contents/'+path.split('/').map(encodeURIComponent).join('/');
    const before=obj(await read(file+'?ref='+cp.baseSha));
    const after=obj(await read(file+'?ref='+current));
    if(before.type!=='file'||after.type!=='file'||before.path!==path||after.path!==path
       ||!sha(before.sha)||!sha(after.sha)) return blocked('target changed or unproven: '+path);
    if(allowAbandonedIntent){
      const prepared=obj(await read(file+'?ref='+cp.headSha));
      const a=verifiedText(before),b=verifiedText(after),c=verifiedText(prepared);
      if(prepared.type!=='file'||prepared.path!==path||prepared.sha!==preparedBlob
        ||a===null||b===null||c===null||a===b||a===c||b===c)
        return blocked('three distinct verified article versions required: '+path);
      const recordSlug=isJobCollection(task)?distinctSingleJobRecord(a,b,c):null;
      if(isJobCollection(task)&&!recordSlug)return blocked('distinct single job record scope unproven: '+path);
      fingerprints.push({path,blob:before.sha,currentBlob:after.sha,preparedBlob,drift:'abandoned_prepared_intent',...(recordSlug?{recordSlug}:{})});
    } else if(before.sha===after.sha) fingerprints.push({path,blob:before.sha});
    else {
      if(!descriptionScope&&!staleSourceScope)return blocked('target changed or unproven: '+path);
      const a=verifiedText(before), b=verifiedText(after);
      if(a===null||b===null)return blocked('target changed or unproven: '+path);
      if(descriptionScope&&onlyYohakuDescriptionDrift(a,b)){
        fingerprints.push({path,blob:before.sha,currentBlob:after.sha,drift:'description_only'});
      } else if(staleSourceScope&&a!==b){
        fingerprints.push({path,blob:before.sha,currentBlob:after.sha,drift:'stale_source'});
      } else return blocked('target changed or unproven: '+path);
    }
  }
  // Re-read durable identity and Git immediately before returning a packet.
  // A stale packet must never be applied as a state transition.
  const latest=await readTask();
  if(latest.id!==task.id||latest.revision!==task.revision||latest.status!==task.status
     ||latest.repo!==task.repo||latest.siteId!==task.siteId
     ||!isDeepStrictEqual(latest.gitOperationCheckpoint,cp)
     ||!isDeepStrictEqual(latest.executionClaim,claim)
     ||!isDeepStrictEqual(latest.deliveryHandoff,h)
     ||!isDeepStrictEqual(latest.history,task.history)
     ||await getMain()!==current||!await noRemote()) return blocked('task/ref changed during observation');
  return {kind:'retirement_candidate' as const,id:task.id,revision:task.revision,repo:task.repo,siteId:task.siteId,
    observedAt:new Date(clock).toISOString(),checkpointRunId:cp.runId,expiredClaimAt:claim.expiresAt,branch:cp.branch,
    originalBase:cp.baseSha,currentMain:current,paths:fingerprints,branchMatches:allowEmptyVerifiedBranch?1:0,allStatePullRequests:0,
    ...(allowEmptyVerifiedBranch?{emptyBranchHead:cp.baseSha}:{}),
    ...(allowAbandonedIntent?{preparedHead:cp.headSha}:{}),
    disposition:'ordinary_administrative_retirement_eligible',limitations:allowAbandonedIntent
      ? 'Old single article prepared intent has exact sole-parent commit and scope, no task ref or PR, original expired claim, proven forward main ancestry and divergent candidate, three distinct verified blobs. Retire old attempt only; preserve intent; no replay, merge, ref write, or claim of publication.'
      : allowEmptyVerifiedBranch
      ? 'Exact original task ref still equals original base; no PR or implementation commit reachable on it, target source unchanged and main forward ancestry checked. Preserve ref/checkpoint; retire only old attempt, no replay or merge. Replan from current main only if independently eligible.'
      : staleSourceScope
      ? 'No reachable task ref or PR observed; same expired original run, verified forward ancestry and full changed text blob hashes. Dangling objects and historical actions cannot be excluded. Retire the attempt only, not the article defect. Preserve old receipt; independently reassess current main and plan only if still needed. No replay, merge or completion.'
      : 'No reachable task ref or PR observed; unchanged target blobs or explicitly verified disjoint description-only drift. Dangling objects and historical actions cannot be excluded. Preserve old receipt; never restart, replay, hand off or mark complete. Replan only through ordinary scoped intake if the defect independently remains.'};
}

// Only an administrative transition. No Git write, replay or automatic successor.
export async function retireInterruptedStart(
  task:Task, site:Site, read:Read, readTask:()=>Promise<Task>,
  readSite:()=>Promise<Site>, update:(input:Parameters<typeof seoTaskUpdate>[0])=>Promise<unknown>, clock:number,allowDescriptionDrift=false,allowStaleSource=false,allowEmptyVerifiedBranch=false,allowAbandonedIntent=false
) {
  const packet=await interruptedRetirementPacket(task,site,read,readTask,clock,allowDescriptionDrift,allowStaleSource,allowEmptyVerifiedBranch,allowAbandonedIntent);
  if(packet.kind!=='retirement_candidate')return packet;
  const latestSite=await readSite();
  if(latestSite.id!==site.id||latestSite.status!=='active'||latestSite.repository!==site.repository)
    return {kind:'blocked' as const,id:task.id,revision:task.revision,reason:'site changed during observation'};
  await update({id:task.id,expectedRevision:task.revision,status:'superseded',
    appendHistory:{actor:'seo_interrupted_recovery',event:'interrupted_start_retired',
      detail:JSON.stringify(packet)}});
  const result=await readTask();
  if(result.status!=='superseded'||result.revision!==task.revision+1
      ||!isDeepStrictEqual(result.gitOperationCheckpoint,task.gitOperationCheckpoint)
      ||!isDeepStrictEqual(result.deliveryHandoff,task.deliveryHandoff)
      ||result.executionClaim!==null)
    throw Error('Retirement receipt readback mismatch; do not retry or create successor');
  return {...packet,kind:'retired' as const,retiredRevision:result.revision};
}


// Separate terminal disposition for a legacy delivery with a proven destructive
// placeholder. Never repair/relabel the old handoff or delete its remote ref.
export async function invalidLegacyDeliveryPacket(task:Task,site:Site,read:Read,readTask:()=>Promise<Task>,clock:number) {
  const h=task.deliveryHandoff,c=task.executionClaim;
  const blocked=(reason:string)=>({kind:'blocked' as const,id:task.id,revision:task.revision,reason});
  if(task.status!=='in_progress'||site.status!=='active'||site.id!==task.siteId||site.repository!==task.repo
      ||!/^nomuonji\/[A-Za-z0-9_.-]+$/.test(task.repo)||task.repo==='nomuonji/moteru-lab'
      ||!(/^[A-Za-z0-9_-]{1,100}$/.test(task.id)))return blocked('inactive, restricted or mismatched site');
  if(task.gitOperationCheckpoint!==null||h.state!=='push_pending'||h.branch!=='seo/'+task.id
      ||!sha(h.baseSha)||!sha(h.headSha)||h.baseSha===h.headSha||h.prNumber||h.prUrl||h.handedOffAt||h.lastError
      ||!h.validationSummary.startsWith('Action-Branch-Handoff: v1\n')
      ||!h.validationSummary.endsWith('Note on intermediate build.mjs placeholder to be restored.')
      ||hasRecordedSeoTaskRefusal(task))return blocked('not the known unfinished legacy placeholder handoff');
  if(!c||!Number.isFinite(clock)||!Number.isFinite(Date.parse(c.expiresAt))||Date.parse(c.expiresAt)>clock
      ||!Number.isFinite(Date.parse(h.updatedAt??''))||Date.parse(h.updatedAt??'')>clock
      ||!['seo_worker','chatgpt_seo_worker'].includes(c.actor))return blocked('active or unproven expired claim');
  const allowed=new Set(['ready','worker_claimed','worker_reclaimed']);
  if(!task.history.every(e=>allowed.has(e.event))
      ||!task.history.some(e=>e.event==='worker_reclaimed'&&e.actor===c.actor&&e.detail.includes('run '+c.runId+';')))
    return blocked('unclassified history or claim');
  const prefix='/repos/'+task.repo;
  const info=obj(await read(prefix));
  if(info.full_name!==task.repo||info.archived===true||!['main','master'].includes(String(info.default_branch)))
    return blocked('repository identity/default branch unproven');
  const getMain=async()=>{const v=obj(await read(prefix+'/git/ref/heads/'+info.default_branch));return v.ref==='refs/heads/'+info.default_branch&&sha(obj(v.object).sha)?obj(v.object).sha as string:null;};
  const exactRemote=async()=>{
    const refs=await read(prefix+'/git/matching-refs/heads/'+h.branch);
    const prs=await read(prefix+'/pulls?state=all&head='+encodeURIComponent('nomuonji:'+h.branch)+'&per_page=100');
    return Array.isArray(refs)&&refs.length===1&&obj(refs[0]).ref==='refs/heads/'+h.branch
      &&obj(obj(refs[0]).object).sha===h.headSha&&Array.isArray(prs)&&prs.length===0;
  };
  const main=await getMain();
  if(!main||main===h.headSha||!await exactRemote())return blocked('branch/PR/main mismatch');
  const comparison=obj(await read(prefix+'/compare/'+main+'...'+h.headSha));
  if(comparison.status!=='diverged'||typeof comparison.ahead_by!=='number'||comparison.ahead_by<1
      ||typeof comparison.behind_by!=='number'||comparison.behind_by<1
      ||!sha(obj(comparison.merge_base_commit).sha))return blocked('legacy branch ancestry unproven');
  const filePath=prefix+'/contents/build.mjs?ref=';
  const old=obj(await read(filePath+h.headSha)),current=obj(await read(filePath+main)),original=obj(await read(filePath+h.baseSha));
  if([old,current,original].some(v=>v.type!=='file'||v.path!=='build.mjs'))return blocked('file identity unproven');
  const a=verifiedText(old),b=verifiedText(current),d=verifiedText(original);
  if(a!=='DUMMY_FOR_SIZE'||!b||!d||b.length<1000||d.length<1000||old.sha===current.sha||old.sha===original.sha)
    return blocked('exact destructive placeholder not proven');
  const latest=await readTask();
  if(!isDeepStrictEqual(latest,task)||await getMain()!==main||!await exactRemote())
    return blocked('task/ref changed during observation');
  return {kind:'retirement_candidate' as const,id:task.id,revision:task.revision,repo:task.repo,siteId:task.siteId,
    observedAt:new Date(clock).toISOString(),branch:h.branch,headSha:h.headSha,originalBase:h.baseSha,currentMain:main,
    expiredClaimAt:c.expiresAt,allStatePullRequests:0,invalidPath:'build.mjs',invalidBlob:old.sha,
    currentBlob:current.sha,originalBlob:original.sha,disposition:'invalid_legacy_delivery_retirement_eligible',
    limitations:'Exact placeholder proven; preserve existing ref and receipt. No PR exists. No replay, ref deletion, merge or completion. Independently replan only from current main under ordinary eligibility.'};
}
export async function retireInvalidLegacyDelivery(task:Task,site:Site,read:Read,readTask:()=>Promise<Task>,
  readSite:()=>Promise<Site>,update:(input:Parameters<typeof seoTaskUpdate>[0])=>Promise<unknown>,clock:number) {
  const packet=await invalidLegacyDeliveryPacket(task,site,read,readTask,clock);
  if(packet.kind!=='retirement_candidate')return packet;
  const latestSite=await readSite();
  if(latestSite.id!==site.id||latestSite.status!=='active'||latestSite.repository!==site.repository)
    return {kind:'blocked' as const,id:task.id,revision:task.revision,reason:'site changed during observation'};
  await update({id:task.id,expectedRevision:task.revision,status:'superseded',
    appendHistory:{actor:'seo_interrupted_recovery',event:'invalid_legacy_delivery_retired',detail:JSON.stringify(packet)}});
  const result=await readTask();
  if(result.status!=='superseded'||result.revision!==task.revision+1||result.executionClaim!==null
      ||!isDeepStrictEqual(result.gitOperationCheckpoint,task.gitOperationCheckpoint)
      ||!isDeepStrictEqual(result.deliveryHandoff,task.deliveryHandoff))
    throw Error('Invalid legacy delivery retirement receipt mismatch; do not retry or create successor');
  return {...packet,kind:'retired' as const,retiredRevision:result.revision};
}

// Terminal disposition for the observed Manner legacy self-base replay.
// The recorded provenance failure is preserved, never accepted as valid.
export async function selfBaseLegacyPacket(task:Task,site:Site,read:Read,readTask:()=>Promise<Task>,clock:number) {
  const cp=task.gitOperationCheckpoint,h=task.deliveryHandoff,c=task.executionClaim;
  const blocked=(reason:string)=>({kind:'blocked' as const,id:task.id,revision:task.revision,reason});
  if(task.status!=='in_progress'||task.repo!=='nomuonji/manner'||task.siteId!=='manner'||site.id!==task.siteId
    ||site.status!=='active'||site.repository!==task.repo||! /^[a-f0-9-]{36}$/.test(task.id)
    ||hasRecordedSeoTaskRefusal(task))return blocked('ineligible legacy site or refusal');
  if(!cp||!c||cp.phase!=='handed_off'||cp.transport!=='verified_branch'||!sha(cp.headSha)||cp.baseSha!==cp.headSha
    ||cp.branch!=='seo/'+task.id||cp.runId!==c.runId||c.actor!=='seo_worker'
    ||cp.paths.length!==1||!/^src\/content\/articles\/[a-z0-9-]+\.json$/.test(cp.paths[0])
    ||cp.detail!=='Handoff complete. Action-Branch-Handoff: v1. Central to re-validate provenance or handle PR/CI.'
    ||h.state!=='push_pending'||h.branch!==cp.branch||h.headSha!==cp.headSha||h.baseSha!==cp.baseSha
    ||h.prNumber!==null||h.prUrl!==null||h.handedOffAt!==null||h.lastError
    ||!h.validationSummary.startsWith('Action-Branch-Handoff: v1\nRe-verified existing branch '+cp.branch+' HEAD '+cp.headSha+'. Sole changed path '+cp.paths[0]+' ')
    ||!h.validationSummary.endsWith('Note: previous provenance failure; content unchanged.'))return blocked('not the exact legacy self-base handoff');
  const e=task.history, times=e.map(x=>Date.parse(x.at));
  if(e.map(x=>x.event).join(',')!=='ready,worker_claimed,delivery_branch_push_pending,delivery_failed,worker_reclaimed,git_checkpoint_started,git_checkpoint_handoff_intent,delivery_branch_push_pending'
    ||e[0].actor!=='scheduled-seo-manager'||e[3].actor!=='seo_delivery_controller'
    ||e.some((x,i)=>i!==0&&i!==3&&x.actor!==c.actor)
    ||e[3].detail!=='Invalid Worker branch commit provenance '+task.id
    ||!e[2].detail.includes(cp.headSha)||!e[2].detail.includes(cp.branch)
    ||!e[4].detail.includes('run '+c.runId+'; previous claim none.')
    ||e[5].detail!=='Wrote gitOperationCheckpoint phase=started for corrective verified_branch.'
    ||e[6].detail!=='Verified existing branch content for corrective handoff. Source readback complete.'
    ||e[7].detail!=='Re-handoff of verified branch for central re-processing after provenance ci_failed. Action-Branch-Handoff: v1.'
    ||times.some((t,i)=>!Number.isFinite(t)||(i>0&&t<times[i-1]))
    ||times[4]!==Date.parse(c.claimedAt)||times[7]!==Date.parse(c.heartbeatAt)||times[7]!==Date.parse(h.updatedAt??'')
    ||!Number.isFinite(Date.parse(cp.updatedAt))||!Number.isFinite(Date.parse(c.expiresAt))||!Number.isFinite(clock)
    ||Date.parse(cp.updatedAt)<times[7]||Date.parse(cp.updatedAt)>Date.parse(c.expiresAt)||Date.parse(c.expiresAt)>clock)
    return blocked('unclassified legacy history or active claim');
  const prefix='/repos/'+task.repo,head=cp.headSha,path=cp.paths[0];
  const info=obj(await read(prefix));
  if(info.full_name!==task.repo||info.archived===true||info.default_branch!=='main')return blocked('repository identity unproven');
  const getMain=async()=>{const v=obj(await read(prefix+'/git/ref/heads/main'));return v.ref==='refs/heads/main'&&sha(obj(v.object).sha)?obj(v.object).sha as string:null;};
  const exactRemote=async()=>{
    const refs=await read(prefix+'/git/matching-refs/heads/'+cp.branch);
    const prs=await read(prefix+'/pulls?state=all&head='+encodeURIComponent('nomuonji:'+cp.branch)+'&per_page=100');
    return Array.isArray(refs)&&refs.length===1&&obj(refs[0]).ref==='refs/heads/'+cp.branch
      &&obj(obj(refs[0]).object).sha===head&&Array.isArray(prs)&&prs.length===0;
  };
  const main=await getMain();
  if(!main||main===head||!await exactRemote())return blocked('main, ref or PR mismatch');
  const divergence=obj(await read(prefix+'/compare/'+main+'...'+head)),ancestor=obj(divergence.merge_base_commit).sha;
  if(divergence.status!=='diverged'||divergence.ahead_by!==2||typeof divergence.behind_by!=='number'||divergence.behind_by<1||!sha(ancestor))
    return blocked('legacy two-commit branch divergence unproven');
  const old=obj(await read(prefix+'/compare/'+ancestor+'...'+head)),forward=obj(await read(prefix+'/compare/'+ancestor+'...'+main));
  if(old.status!=='ahead'||old.ahead_by!==2||old.behind_by!==0||obj(old.merge_base_commit).sha!==ancestor
    ||!Array.isArray(old.files)||old.files.length!==1||obj(old.files[0]).filename!==path||obj(old.files[0]).status!=='modified'
    ||obj(old.files[0]).previous_filename||!sha(obj(old.files[0]).sha)
    ||forward.status!=='ahead'||typeof forward.ahead_by!=='number'||forward.ahead_by<1||forward.behind_by!==0||obj(forward.merge_base_commit).sha!==ancestor)
    return blocked('branch scope or ancestor unproven');
  const files=await Promise.all([ancestor,main,head].map(ref=>read(prefix+'/contents/'+path+'?ref='+ref).then(obj)));
  const values=files.map(verifiedText);
  if(files.some(f=>f.type!=='file'||f.path!==path)||files[2].sha!==obj(old.files[0]).sha
    ||values.some(v=>v===null)||new Set(values).size!==3)return blocked('three distinct full verified article versions required');
  try {
    const slug=path.split('/').pop()!.replace(/\.json$/,'');
    if(values.some(v=>obj(JSON.parse(v!)).slug!==slug))return blocked('article identity mismatch');
  }catch{return blocked('invalid article JSON');}
  if(!isDeepStrictEqual(await readTask(),task)||await getMain()!==main||!await exactRemote())
    return blocked('task/ref changed during observation');
  return {kind:'retirement_candidate' as const,id:task.id,revision:task.revision,repo:task.repo,siteId:task.siteId,
    observedAt:new Date(clock).toISOString(),branch:cp.branch,invalidRecordedBase:cp.baseSha,headSha:head,
    commonAncestor:ancestor,currentMain:main,expiredClaimAt:c.expiresAt,allStatePullRequests:0,
    path,originalBlob:files[0].sha,currentBlob:files[1].sha,legacyBlob:files[2].sha,
    disposition:'invalid_self_base_retirement_eligible',
    limitations:'Recorded provenance failure preserved; same-base/head handoff invalid, exact two-commit divergent branch changes one JSON article, three distinct verified versions, no PR. Terminal-only, no replay, ref write, merge or completion.'};
}
export async function retireSelfBaseLegacy(task:Task,site:Site,read:Read,readTask:()=>Promise<Task>,
  readSite:()=>Promise<Site>,update:(input:Parameters<typeof seoTaskUpdate>[0])=>Promise<unknown>,clock:number) {
  const packet=await selfBaseLegacyPacket(task,site,read,readTask,clock);
  if(packet.kind!=='retirement_candidate')return packet;
  const latestSite=await readSite();
  if(!isDeepStrictEqual(latestSite,site))return {kind:'blocked' as const,id:task.id,revision:task.revision,reason:'site changed during observation'};
  await update({id:task.id,expectedRevision:task.revision,status:'superseded',
    appendHistory:{actor:'seo_interrupted_recovery',event:'invalid_self_base_retired',detail:JSON.stringify(packet)}});
  const result=await readTask();
  if(result.status!=='superseded'||result.revision!==task.revision+1||result.executionClaim!==null
    ||!isDeepStrictEqual(result.gitOperationCheckpoint,task.gitOperationCheckpoint)||!isDeepStrictEqual(result.deliveryHandoff,task.deliveryHandoff))
    throw Error('Legacy self-base retirement receipt mismatch; do not retry or create successor');
  return {...packet,kind:'retired' as const,retiredRevision:result.revision};
}


/** Read-only reconciliation of an interrupted direct-lane merge. The observed
 * open PR is NOT a recovery authorization. No old claim is renewed, no
 * checkpoint is changed, no PR is closed/merged, and no alternate transport
 * is selected. A fresh, explicitly authorized recovery disposition is needed.
 */
export async function interruptedDirectMergePacket(task:Task,site:Site,read:Read,readTask:()=>Promise<Task>,clock:number) {
  const cp=task.gitOperationCheckpoint, claim=task.executionClaim, h=task.deliveryHandoff;
  const blocked=(reason:string)=>({kind:'blocked' as const,id:task.id,revision:task.revision,reason});
  const marker='Direct-Repo-Batch: v1\n';
  if(task.status!=='in_progress'||site.status!=='active'||site.id!==task.siteId||site.repository!==task.repo
    ||!/^nomuonji\/[A-Za-z0-9_.-]+$/.test(task.repo)||task.repo==='nomuonji/moteru-lab'
    ||!/^[A-Za-z0-9_-]{1,100}$/.test(task.id)||hasRecordedSeoTaskRefusal(task))return blocked('restricted site, mismatch or recorded refusal');
  if(!cp||!claim||cp.phase!=='handoff_intent'||cp.transport!=='prepared'||!cp.detail.startsWith(marker)
    ||!sha(cp.baseSha)||!sha(cp.headSha)||cp.baseSha===cp.headSha||cp.branch!=='seo/'+task.id
    ||cp.runId!==claim.runId||claim.actor!=='chatgpt_seo_worker'||!cp.paths.length||cp.paths.length>50
    ||new Set(cp.paths).size!==cp.paths.length||!cp.paths.every(safePath)
    ||!Number.isFinite(clock)||!Number.isFinite(Date.parse(claim.expiresAt))||Date.parse(claim.expiresAt)>=clock
    ||h.state!=='none'||h.branch||h.headSha||h.baseSha||h.prNumber||h.prUrl||h.handedOffAt||h.lastError||h.validationSummary)
    return blocked('not an expired original direct intent with no central ownership');
  const events=task.history, times=events.map(e=>Date.parse(e.at));
  const open=events[2], failure=events[3];
  const m=open?.detail.match(/^PR(\d+) exact head(?:; require successful preview before merge\.|, preview build active; require successful build before merge\.)$/);
  if(events.length!==4||events.map(e=>e.event).join(',')!=='ready,worker_claimed,direct_repository_batch_pr_open,merge_transport_error'
    ||events.slice(1).some(e=>e.actor!==claim.actor)||!events[1].detail.includes('run '+cp.runId+';')
    ||!m||!Number.isSafeInteger(Number(m[1]))||Number(m[1])<1
    ||failure?.detail!=='Exact preview passed. Merge call returned internal error; readback shows open/unmerged and unchanged base. Preserve checkpoint; no alternate transport.'
    ||times.some((v,i)=>!Number.isFinite(v)||(i>0&&v<times[i-1]))
    ||times[1]!==Date.parse(claim.claimedAt)||times[3]!==Date.parse(claim.heartbeatAt)
    ||times[3]>Date.parse(claim.expiresAt)||!Number.isFinite(Date.parse(cp.updatedAt))
    ||Date.parse(cp.updatedAt)<times[1]||Date.parse(cp.updatedAt)>times[2])
    return blocked('unclassified or changed merge error history');
  const prNumber=Number(m[1]), prefix='/repos/'+task.repo, head=cp.headSha, originalBase=cp.baseSha;
  const info=obj(await read(prefix)), branch=info.default_branch;
  if(info.full_name!==task.repo||info.archived===true||typeof branch!=='string'||!['main','master'].includes(branch))
    return blocked('repository/default branch mismatch');
  const mainPath=prefix+'/git/ref/heads/'+branch;
  const getMain=async()=>{const v=obj(await read(mainPath));return v.ref==='refs/heads/'+branch&&sha(obj(v.object).sha)?obj(v.object).sha as string:null;};
  const prPath=prefix+'/pulls/'+prNumber;
  const exactRemote=async()=>{
    const refs=await read(prefix+'/git/matching-refs/heads/'+cp.branch);
    const prs=await read(prefix+'/pulls?state=all&head='+encodeURIComponent('nomuonji:'+cp.branch)+'&per_page=100');
    const p=obj(await read(prPath)), ph=obj(p.head), pb=obj(p.base);
    return Array.isArray(refs)&&refs.length===1&&obj(refs[0]).ref==='refs/heads/'+cp.branch
      &&obj(obj(refs[0]).object).sha===head&&Array.isArray(prs)&&prs.length===1&&obj(prs[0]).number===prNumber
      &&p.number===prNumber&&p.state==='open'&&p.merged===false&&p.draft===false
      &&p.html_url==='https://github.com/'+task.repo+'/pull/'+prNumber
      &&ph.sha===head&&ph.ref===cp.branch&&obj(ph.repo).full_name===task.repo
      &&pb.ref===branch&&obj(pb.repo).full_name===task.repo&&p.changed_files===cp.paths.length;
  };
  const current=await getMain();
  if(!current||current===head||!await exactRemote())return blocked('exact open unmerged PR/ref not observed');
  const commit=obj(await read(prefix+'/git/commits/'+head));
  if(commit.sha!==head||!Array.isArray(commit.parents)||commit.parents.length!==1||obj(commit.parents[0]).sha!==originalBase)
    return blocked('original single-parent commit not proven');
  const delta=obj(await read(prefix+'/compare/'+originalBase+'...'+head));
  const prFiles=await read(prPath+'/files?per_page=100');
  const scope=(rows:unknown)=>{
    if(!Array.isArray(rows)||rows.length!==cp.paths.length)return null;
    const items=rows.map(obj);
    if(items.some(v=>typeof v.filename!=='string'||v.status!=='modified'||v.previous_filename||!sha(v.sha))
      ||!isDeepStrictEqual(items.map(v=>v.filename).sort(),[...cp.paths].sort()))return null;
    return items.map(v=>({path:v.filename as string,blob:v.sha as string})).sort((a,b)=>a.path.localeCompare(b.path));
  };
  const exactScope=scope(delta.files);
  if(delta.status!=='ahead'||delta.ahead_by!==1||delta.behind_by!==0||obj(delta.merge_base_commit).sha!==originalBase
    ||!exactScope||!isDeepStrictEqual(exactScope,scope(prFiles)))return blocked('complete prepared and PR file scope mismatch');
  let mainPaths:string[]=[];
  if(current!==originalBase){
    const forward=obj(await read(prefix+'/compare/'+originalBase+'...'+current));
    if(forward.status!=='ahead'||forward.behind_by!==0||typeof forward.ahead_by!=='number'||forward.ahead_by<1||forward.ahead_by>50
      ||obj(forward.merge_base_commit).sha!==originalBase||!Array.isArray(forward.files)||forward.files.length<1||forward.files.length>=300)
      return blocked('bounded forward main ancestry not proven');
    const rows=forward.files.map(obj);
    if(rows.some(v=>typeof v.filename!=='string'||!safePath(v.filename)||!['modified','added'].includes(String(v.status))
      ||v.previous_filename||cp.paths.includes(v.filename)))return blocked('main drift overlaps or has unclassified paths');
    mainPaths=rows.map(v=>v.filename as string).sort();
  }
  const fingerprints=[];
  for(const {path,blob} of exactScope){
    const file=prefix+'/contents/'+path.split('/').map(encodeURIComponent).join('/');
    const [a,b,c]=await Promise.all([originalBase,current,head].map(ref=>read(file+'?ref='+ref).then(obj)));
    if([a,b,c].some(v=>v.type!=='file'||v.path!==path||!sha(v.sha))||a.sha!==b.sha||c.sha!==blob||a.sha===c.sha)
      return blocked('target blob changed or unproven: '+path);
    fingerprints.push({path,originalBlob:a.sha,mainBlob:b.sha,preparedBlob:c.sha});
  }
  const noReviews=async()=>{const v=await read(prPath+'/reviews?per_page=100');return Array.isArray(v)&&v.length===0;};
  if(!await noReviews()||!isDeepStrictEqual(await readTask(),task)||await getMain()!==current||!await exactRemote()||!await noReviews())
    return blocked('review present or task/ref changed during inspection');
  return {kind:'direct_merge_recovery_observation' as const,id:task.id,revision:task.revision,repo:task.repo,siteId:task.siteId,
    observedAt:new Date(clock).toISOString(),prNumber,branch:cp.branch,headSha:head,originalBase,currentMain:current,
    mainPaths,fingerprints,expiredClaimAt:claim.expiresAt,disposition:'explicit_recovery_resolution_required',
    limitations:'Exact original direct intent and current open unmerged PR observed; original target blobs unchanged on forward main. No approval, no replay, no ref/PR/Task write, no completed status. The old preview does not validate the current combined tree; fresh authorized resolution and actual required build must precede release.'};
}

/** Diagnostic only: build the actual combined tree under the existing
 * isolated CI profile, then re-observe the unchanged task/ref/PR. No write
 * authority is issued even when the preview passes. */
export async function previewInterruptedDirectMerge(task:SeoTaskRecord,site:Site,read:Read,
  readTask:()=>Promise<SeoTaskRecord>,readSite:()=>Promise<Site>,
  build:typeof verifySeoSiteBuild,clock:number) {
  const first=await interruptedDirectMergePacket(task,site,read,readTask,clock);
  if(first.kind!=='direct_merge_recovery_observation')return first;
  const receipt=await build(task,first.headSha,first.currentMain);
  if(!isDeepStrictEqual(await readSite(),site))return {kind:'blocked' as const,id:task.id,revision:task.revision,reason:'site changed during preview'};
  const after=await interruptedDirectMergePacket(task,site,read,readTask,clock);
  if(after.kind!=='direct_merge_recovery_observation'||!isDeepStrictEqual(after,first))
    return {kind:'blocked' as const,id:task.id,revision:task.revision,reason:'task/PR/main changed during preview'};
  return {...first,kind:'direct_merge_recovery_preview' as const,buildReceipt:receipt,
    limitations:'Actual isolated combined-tree build passed at these exact SHAs. Read-only evidence, not merge approval or a handoff. No claim, ref, PR, checkpoint or Task write; explicit recovery resolution remains required.'};
}

// A successful inspection is not a successful retirement. Keep the JSON packet
// visible to operators and fail closed if the command did not achieve its mode.
export function recoveryExitCode(actual: string, expected: 'retirement_candidate' | 'retired' |
  'prepared_handoff_observation' | 'direct_merge_recovery_observation' | 'direct_merge_recovery_preview'): 0 | 1 {
  return actual === expected ? 0 : 1;
}

async function main() {
  if(process.argv[2]==='--reclaim-unsubmitted-direct-draft'){
    if(process.argv.length!==3||process.env.GITHUB_ACTIONS!=='true'||process.env.GITHUB_EVENT_NAME!=='workflow_dispatch')
      throw Error('Exact draft reclaim requires the manual controller dispatch; HOLD');
    let event:unknown;
    try {event=JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH??'','utf-8'));}
    catch{throw Error('Exact draft reclaim dispatch event unavailable; HOLD');}
    const input=draftReclaimDispatchInputs(event);
    // Like the existing exact publication verifier, mask from the event file
    // before any backend call or diagnostic. No private input is a step env.
    console.log(`::add-mask::${input.id}`);
    console.log(`::add-mask::${input.runId}`);
    const task=await reclaimVerifiedExpiredDraft(input.id,input.revision,input.prNumber,input.runId);
    console.log(JSON.stringify({kind:'direct_draft_reclaimed',revision:task.revision}));
    return;
  }
  const id=process.argv[2],descriptionDrift=process.argv[3]==='--retire-description-drift',invalidLegacy=process.argv[3]==='--retire-invalid-legacy-delivery',staleSource=process.argv[3]==='--retire-stale-source',emptyVerified=process.argv[3]==='--retire-empty-verified-branch',abandonedIntent=process.argv[3]==='--retire-abandoned-prepared-intent',selfBase=process.argv[3]==='--retire-invalid-self-base',apply=process.argv[3]==='--retire'||descriptionDrift||invalidLegacy||staleSource||emptyVerified||abandonedIntent||selfBase;
  const previewDirect=process.argv[3]==='--preview-direct-merge';
  const inspectDirect=process.argv[3]==='--inspect-direct-merge'||previewDirect;
  const inspectPrepared=process.argv[3]==='--inspect-prepared-handoff';
  if(!id||process.argv.length!==((apply||inspectDirect||inspectPrepared)?4:3)||!/^[A-Za-z0-9_-]{1,100}$/.test(id)) throw Error('Usage: tsx scripts/seo-interrupted-recovery.ts <exact task id> [--inspect-prepared-handoff|--preview-direct-merge|--inspect-direct-merge|--retire|--retire-description-drift|--retire-invalid-legacy-delivery|--retire-stale-source|--retire-empty-verified-branch|--retire-abandoned-prepared-intent|--retire-invalid-self-base]');
  const token=process.env.SEO_DELIVERY_GITHUB_TOKEN?.trim();
  if(!token) throw Error('Existing authorized GitHub read credential required');
  const read:Read=async(path)=>{
    const response=await fetch('https://api.github.com'+path,{method:'GET',headers:{accept:'application/vnd.github+json',authorization:'Bearer '+token,'x-github-api-version':'2022-11-28'},redirect:'error',signal:AbortSignal.timeout(12000)});
    if(!response.ok) throw Error('GitHub recovery evidence HTTP '+response.status);
    if(response.headers.get('link')?.includes('rel="next"')) throw Error('GitHub recovery evidence listing incomplete');
    return response.json();
  };
  const task=await seoTaskGet({id});
  const site=await siteRegistryGet({id:task.siteId});
  const packet=inspectPrepared
    ? await preparedHandoffObservation(task,site,read,()=>seoTaskGet({id}),()=>siteRegistryGet({id:task.siteId}),Date.now())
    : previewDirect
    ? await previewInterruptedDirectMerge(task,site,read,()=>seoTaskGet({id}),()=>siteRegistryGet({id:task.siteId}),verifySeoSiteBuild,Date.now())
    : inspectDirect
    ? await interruptedDirectMergePacket(task,site,read,()=>seoTaskGet({id}),Date.now())
    : selfBase
    ? await retireSelfBaseLegacy(task,site,read,()=>seoTaskGet({id}),()=>siteRegistryGet({id:task.siteId}),seoTaskUpdate,Date.now())
    : invalidLegacy
    ? await retireInvalidLegacyDelivery(task,site,read,()=>seoTaskGet({id}),()=>siteRegistryGet({id:task.siteId}),seoTaskUpdate,Date.now())
    : apply
    ? await retireInterruptedStart(task,site,read,()=>seoTaskGet({id}),()=>siteRegistryGet({id:task.siteId}),seoTaskUpdate,Date.now(),descriptionDrift,staleSource,emptyVerified,abandonedIntent)
    : await interruptedRetirementPacket(task,site,read,()=>seoTaskGet({id}),Date.now());
  console.log(JSON.stringify(packet,null,2));
  process.exitCode=recoveryExitCode(packet.kind, inspectPrepared ? 'prepared_handoff_observation'
    : previewDirect ? 'direct_merge_recovery_preview' : inspectDirect ? 'direct_merge_recovery_observation'
    : apply ? 'retired' : 'retirement_candidate');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  main().catch(error=>{console.error(String(error));process.exitCode=1;});
}
