import type {SeoTaskRecord, SiteArticleRecord, SiteRecord} from '../../db/src/site-operations-schema.js';
import {hasRecordedSeoTaskRefusal} from './seo-task-refusal.js';

export function draftReclaimControllerAllowed(env:NodeJS.ProcessEnv,revision:number,pr:number,runId:string):boolean {
  return env.GITHUB_ACTIONS==='true'&&env.GITHUB_REPOSITORY==='nomuonji/keywords'&&
    env.GITHUB_WORKFLOW==='seo-delivery-controller'&&env.GITHUB_EVENT_NAME==='workflow_dispatch'&&
    env.GITHUB_REF==='refs/heads/main'&&env.GITHUB_RUN_ATTEMPT==='1'&&env.SEO_DIRECT_DRAFT_RECLAIM_MODE==='true'&&
    env.SEO_DELIVERY_DRY_RUN!=='1'&&Number.isSafeInteger(revision)&&revision>0&&Number.isSafeInteger(pr)&&pr>0&&/^[A-Za-z0-9_-]{8,120}$/.test(runId);
}

/** GitHub's dispatch event is the source of private execution correlation.
 * Do not put it in step environment variables, shell arguments, or error text. */
export function draftReclaimDispatchInputs(event:unknown):{id:string;revision:number;prNumber:number;runId:string} {
  const i=obj(obj(event).inputs);
  const id=i.task_id,runId=i.draft_reclaim_run_id,revision=i.draft_reclaim_expected_revision,prNumber=i.draft_reclaim_pr_number;
  const positive=(v:unknown):boolean=>typeof v==='string'&&/^[1-9][0-9]*$/.test(v)&&Number.isSafeInteger(Number(v));
  if(typeof id!=='string'||!/^[A-Za-z0-9_-]{1,100}$/.test(id)||
    typeof runId!=='string'||!/^[A-Za-z0-9_-]{8,120}$/.test(runId)||!positive(revision)||!positive(prNumber)||
    ![false,'false'].includes(i.recovery_preview_only)||![false,'false'].includes(i.verification_only))
    throw Error('Exact draft reclaim dispatch inputs invalid or incompatible; HOLD');
  return {id,revision:Number(revision),prNumber:Number(prNumber),runId};
}

export const DIRECT_DRAFT_RECLAIM_EVENT = 'direct_draft_reclaimed';
const marker = 'Direct-Repo-Batch: v1\n';
type Read = (suffix: string) => Promise<unknown>;
const obj = (v: unknown): Record<string, any> => v && typeof v === 'object' && !Array.isArray(v) ? v : {};
const sha = (v: unknown) => typeof v === 'string' && /^[a-f0-9]{40}$/.test(v);
const canonical = (v: unknown) => {
  try { if(typeof v!=='string')return null; const u=new URL(v); if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash)return null;
    u.pathname=u.pathname.replace(/\/+$/, '')||'/';return u.href;
  } catch {return null;}
};
const cleanHistory = (t: SeoTaskRecord) => !hasRecordedSeoTaskRefusal(t) &&
  Array.isArray(t.history) && !t.history.some(e => !e || typeof e.event!=='string' || /refus|deni|reject|review_required|direct_draft_revision/i.test(e.event));
export function canObserveExpiredDirectDraft(t: SeoTaskRecord, actor: string, newRun: string, clock: number): boolean {
  const c=t.executionClaim,p=t.gitOperationCheckpoint,h=t.deliveryHandoff,last=t.history?.at(-1);
  return !!(t.status==='in_progress' && t.taskType==='revise' && t.gitOperationCheckpointRequired===true &&
    /^nomuonji\/[A-Za-z0-9_.-]+$/.test(t.repo) && t.repo!=='nomuonji/moteru-lab' &&
    t.targetUrls?.length===1 && canonical(t.targetUrls[0]) && t.articleIds?.length===1 &&
    c && ['seo_worker','chatgpt_seo_worker'].includes(c.actor) && c.actor===actor &&
    p && p.phase==='handoff_intent' && ['prepared','verified_branch'].includes(p.transport) && p.detail.startsWith(marker) && p.runId===c.runId &&
    newRun!==c.runId && p.branch==='seo/'+t.id && sha(p.baseSha) && sha(p.headSha) && p.baseSha!==p.headSha &&
    p.paths.length===1 && /^src\/content\/(?:blog|articles)\/[A-Za-z0-9_/-]+\.mdx?$/.test(p.paths[0]) &&
    !p.paths[0].split('/').some(x=>x==='.'||x==='..'||!x) &&
    Number.isFinite(clock) && Number.isFinite(Date.parse(c.expiresAt)) && Date.parse(c.expiresAt)<clock &&
    Number.isFinite(Date.parse(c.claimedAt)) && Number.isFinite(Date.parse(p.updatedAt)) &&
    Date.parse(c.claimedAt)<=Date.parse(p.updatedAt) && Date.parse(p.updatedAt)<=Date.parse(c.expiresAt) &&
    h.state==='none' && !h.branch && !h.headSha && !h.baseSha && !h.prNumber && !h.prUrl &&
    !h.handedOffAt && !h.lastError && !h.validationSummary && !t.resultCommitSha && !t.completedAt &&
    cleanHistory(t) && last?.event==='draft_pr_ci_verified' && last.actor===actor &&
    t.history.some(e=>['worker_claimed','worker_reclaimed'].includes(e.event)&&e.actor===actor&&e.detail.includes('run '+c.runId+';')));
}
/** Read-only proof of one exact, still-unpublished, already-built draft before a
 * fresh execution lease. Never accepts a caller-provided GitHub witness.
 * Registry and competing owner observations use the existing authoritatively
 * read records. Scoring/revision/merge are not performed here. */
export async function observeExpiredDirectDraft(t:SeoTaskRecord,site:SiteRecord,article:SiteArticleRecord,
  tasks:readonly SeoTaskRecord[],actor:string,newRun:string,prNumber:number,clock:number,read:Read):Promise<boolean> {
  if(!canObserveExpiredDirectDraft(t,actor,newRun,clock))return false;
  const p=t.gitOperationCheckpoint!, target=canonical(t.targetUrls[0]), path=p.paths[0], origin=canonical(site.productionUrl);
  if(site.id!==t.siteId||site.status!=='active'||site.repository!==t.repo||!origin||!target||
      new URL(origin).origin!==new URL(target).origin||article.id!==t.articleIds[0]||article.siteId!==site.id||
      article.repo!==t.repo||article.repoPath!==path||canonical(article.canonicalUrl)!==target||
      tasks.length>=100||!tasks.some(x=>x.id===t.id&&x.revision===t.revision))return false;
  for(const other of tasks) {
    if(other.id===t.id)continue;
    if(other.repo!==t.repo||!Array.isArray(other.targetUrls)||!Array.isArray(other.articleIds)||typeof other.status!=='string')return false;
    if(!['ready','issued','in_progress','proposed'].includes(other.status)&&!hasRecordedSeoTaskRefusal(other)&&other.gitOperationCheckpoint?.phase!=='review_required')continue;
    if(!other.targetUrls.length||other.targetUrls.some(u=>!canonical(u))||other.targetUrls.some(u=>canonical(u)===target)||other.articleIds.includes(article.id)||
       other.gitOperationCheckpoint?.paths.includes(path))return false;
  }
  const info=obj(await read(''));
  if(info.full_name!==t.repo||info.archived!==false||info.default_branch!=='main')return false;
  const ref=(v:unknown,name:string,head:string|null)=>obj(v).ref==='refs/heads/'+name&&obj(obj(v).object).sha===head;
  const exactPr=(v:unknown)=>{const x=obj(v); return x.number===prNumber&&x.state==='open'&&x.draft===true&&
    !x.merged_at&&x.head?.repo?.full_name===t.repo&&x.base?.repo?.full_name===t.repo&&x.head?.ref===p.branch&&
    x.head?.sha===p.headSha&&x.base?.ref==='main'&&x.base?.sha===p.baseSha&&x.user?.login==='nomuonji';};
  const listPath='/pulls?state=all&head='+encodeURIComponent('nomuonji:'+p.branch)+'&per_page=100';
  const mainPath='/git/ref/heads/main',branchPath='/git/ref/heads/'+p.branch,prPath='/pulls/'+prNumber;
  const [main,branch,prs,pr,changes,reviews,open]=await Promise.all([
    read(mainPath),read(branchPath),read(listPath),read(prPath),read(prPath+'/files?per_page=100'),read(prPath+'/reviews?per_page=100'),read('/pulls?state=open&per_page=100')]);
  if(!ref(main,'main',p.baseSha)||!ref(branch,p.branch,p.headSha)||!exactPr(pr)||obj(pr).merged!==false||
    !Array.isArray(prs)||prs.length!==1||!exactPr(prs[0])||!Array.isArray(changes)||changes.length!==1||
    obj(changes[0]).filename!==path||obj(changes[0]).status!=='modified'||obj(changes[0]).previous_filename||
    !sha(obj(changes[0]).sha)||!Array.isArray(reviews)||reviews.length!==0||!Array.isArray(open)||open.length>20||
    !open.some(exactPr))return false;
  const [commit,compare]=await Promise.all([read('/git/commits/'+p.headSha),read('/compare/'+p.baseSha+'...'+p.headSha)]);
  const c=obj(commit),d=obj(compare);
  if(c.sha!==p.headSha||!Array.isArray(c.parents)||c.parents.length!==1||c.parents[0]?.sha!==p.baseSha||
    d.status!=='ahead'||d.ahead_by!==1||d.behind_by!==0||d.total_commits!==1||d.merge_base_commit?.sha!==p.baseSha||
    !Array.isArray(d.files)||d.files.length!==1||d.files[0]?.filename!==path||d.files[0]?.sha!==obj(changes[0]).sha||
    d.files[0]?.status!=='modified'||d.files[0]?.previous_filename)return false;
  for(const other of open){
    const n=obj(other).number;
    if(!Number.isSafeInteger(n)||n<=0)return false;
    if(n===prNumber)continue;
    const files=await read('/pulls/'+n+'/files?per_page=100');
    if(!Array.isArray(files)||!files.length||files.some(f=>typeof obj(f).filename!=='string'||obj(f).filename===path||obj(f).previous_filename===path))return false;
  }
  const [afterMain,afterBranch,afterPr,afterOpen]=await Promise.all([read(mainPath),read(branchPath),read(prPath),read('/pulls?state=open&per_page=100')]);
  const openIds=(rows:any[])=>rows.map(v=>[v.number,v.head?.sha,v.base?.sha,v.draft]).sort((a,b)=>a[0]-b[0]);
  return ref(afterMain,'main',p.baseSha)&&ref(afterBranch,p.branch,p.headSha)&&exactPr(afterPr)&&obj(afterPr).merged===false&&
    Array.isArray(afterOpen)&&JSON.stringify(openIds(afterOpen))===JSON.stringify(openIds(open));
}
