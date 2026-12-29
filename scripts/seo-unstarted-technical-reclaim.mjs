// Narrow no-I/O preflight and release receipts for the existing HOBBIPEDIA
// Rui/root unstarted technical Task only. Trusted caller captures real connector
// receipts; this is not an API, an auth grant, or a JSON/stdin route.
import {createHash} from 'node:crypto';
import {isDeepStrictEqual as eq} from 'node:util';
import {parse} from 'parse5';
import {hasRecordedSeoTaskRefusal} from '../packages/commands/src/seo-task-refusal.ts';

const site='hobbipedia',repo='nomuonji/hobbipedia',origin='https://hobbipedia.antonbase.com',
 targets=[origin+'/people/rui/',origin+'/'],path='scripts/outings.mjs',otherPath='scripts/cast.mjs';
const oldBody='青空文庫で夏目漱石の『夢十夜』を探す。今夜は「第一夜」だけ。最後の一行から、冒頭に戻ってみる。';
const newBody=oldBody.replace('を探す。','を開く。');
const oldAction='青空文庫を開く',newAction='青空文庫で「第一夜」を読む';
const oldUrl='https://www.aozora.gr.jp/',linkPath='cards/000148/files/799_14972.html',newUrl=oldUrl+linkPath;
const tag='Direct-Repo-Batch: v1\nVerified same-task unstarted technical reclaim: v1\n';
const oldTuple='"'+oldBody+'","aozora","'+oldAction+'"';
const newTuple='"'+newBody+'","aozora","'+newAction+'","'+linkPath+'"';
const oldSignature='function card([who,tags,id,photo,title,body,source,action],i){';
const newSignature='function card([who,tags,id,photo,title,body,source,action,sourcePath],i){';
const oldHref='href="${resource.url}"',newHref='href="${sourcePath?new URL(sourcePath,resource.url).href:resource.url}"';
const phaseOrder=['started','handoff_intent','handed_off'];
function prepareDirectReceiptStages({task:t,claimRunId,stage,observed:o,now=new Date().toISOString()},tag) {
  ok(t.status==='in_progress' && t.deliveryHandoff?.state==='none' && !t.recoveryRequired &&
    t.gitOperationCheckpointRequired===true && t.repo!=='nomuonji/moteru-lab' && !hasRecordedSeoTaskRefusal(t) &&
    !(t.history??[]).some(e=>/refus|denied|safety_write_rejected|authorization_denied/i.test(e.event)),'state, ownership, hold or refusal');
  ok(t.executionClaim?.runId===claimRunId && typeof claimRunId==='string' && claimRunId.length>=8 && t.executionClaim.actor &&
    Number.isFinite(Date.parse(now)) && Date.parse(t.executionClaim.expiresAt)>Date.parse(now),'current, unexpired claim');
  ok(/^[a-zA-Z0-9_-]{1,100}$/.test(t.id) && Number.isSafeInteger(t.revision)&&t.revision>0,'identity and current revision');
  ok(str(o.note)&&o.note.length<=1800,'concise verified evidence summary');
  const args={id:t.id,expectedRevision:t.revision,claimRunId};
  const prev=t.gitOperationCheckpoint;
  const body=tag+o.note;
  for(const key of ['status','deliveryHandoff','gitOperationCheckpoint','appendHistory','runId','claimRunId','resultCommitSha','expectedRevision'])
    ok(!(key in o),'observations cannot override '+key);
  const cp=(phase,head)=>({...prev,phase,headSha:head,detail:body,updatedAt:now,paths:[...prev.paths]});
  if(stage==='started'){
    ok(!prev && hex(o.baseSha) && Array.isArray(o.paths)&&o.paths.length>=1&&o.paths.length<=50&&
      new Set(o.paths).size===o.paths.length &&o.paths.every(p=>typeof p==='string'&&p.trim()===p&&p.length>=1&&p.length<=240)&&
      ['prepared','verified_branch'].includes(o.transport),'fresh task, base, bounded exact paths and preselected transport');
    return {...args,gitOperationCheckpoint:{phase:'started',runId:claimRunId,transport:o.transport,branch:'seo/'+t.id,
      baseSha:o.baseSha,headSha:null,paths:[...o.paths],detail:body,updatedAt:now}};
  }
  ok(prev && prev.detail.startsWith(tag) && prev.runId===claimRunId&&prev.branch==='seo/'+t.id&&hex(prev.baseSha),'saved fresh same-run checkpoint: no adoption of an older task');
  ok(o.transport===undefined && o.paths===undefined && o.branch===undefined && o.baseSha===undefined,'do not override saved transport, paths, branch or base');
  if(stage==='handoff_intent'){
    ok(prev.phase==='started' && prev.headSha===null && hex(o.verifiedHeadSha) && o.verifiedHeadSha!==prev.baseSha &&
      o.verifiedParentSha===prev.baseSha && Array.isArray(o.verifiedChangedPaths)&&
      eq([...o.verifiedChangedPaths].sort(),[...prev.paths].sort()) && o.verifiedCompleteTreeAndBlobs===true,'started checkpoint and exact verified commit/parent/path/tree/blob readbacks');
    return {...args,gitOperationCheckpoint:cp('handoff_intent',o.verifiedHeadSha)};
  }
  ok(stage==='handed_off'&&prev.phase==='handoff_intent'&&hex(prev.headSha),'saved intent required; no bare completion');
  const p=o.pr, n=p?.number,canonical='https://github.com/'+t.repo+'/pull/'+n;
  ok(p?.merged===true && p.state==='closed' && Number.isSafeInteger(n)&&n>0 && p.html_url===canonical &&
    p.head?.sha===prev.headSha&&p.head.ref===prev.branch&&p.head.repo?.full_name===t.repo&&
    p.base?.repo?.full_name===t.repo&&p.base.ref===o.verifiedDefaultBranch&&o.verifiedDefaultBranch &&
    hex(p.merge_commit_sha)&&typeof p.merged_at==='string'&&Number.isFinite(Date.parse(p.merged_at))&&Date.parse(p.merged_at)<=Date.parse(now),
    'exact merged same-repo PR, head, branch, real merge SHA and time');
  ok(o.verifiedBaseBeforeMerge===prev.baseSha && o.verifiedMainContainsMergeSha===p.merge_commit_sha &&
    o.verifiedMergedFileBytes===true&&o.verifiedRequiredChecksAndReleaseConditions===true,'verified original base, current main ancestry, final bytes and required checks');
  return {...args,status:'completed',resultCommitSha:p.merge_commit_sha,gitOperationCheckpoint:cp('handed_off',prev.headSha),
    deliveryHandoff:{state:'merged',branch:prev.branch,baseSha:prev.baseSha,headSha:prev.headSha,prNumber:n,prUrl:canonical,
      validationSummary:tag+o.note,handedOffAt:now,lastError:'',updatedAt:now},
    appendHistory:{actor:t.executionClaim.actor,event:'direct_repository_batch_merged',detail:o.note}};
}

const ok=(x,msg)=>{if(!x)throw Error('Unstarted reclaim blocked: '+msg);};
const str=x=>typeof x==='string'&&x.trim()===x&&x.length>0;
const hex=(x,n=40)=>typeof x==='string'&&new RegExp('^[a-f0-9]{'+n+'}$').test(x);
const hash=x=>createHash('sha256').update(x).digest('hex');
const blob=x=>createHash('sha1').update('blob '+Buffer.byteLength(x)+'\0').update(x).digest('hex');
const ms=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x?Date.parse(x):NaN;
const flexibleMs=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))?Date.parse(x):NaN;
const exact=(x,ks)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const except=(x,ks)=>Object.fromEntries(Object.entries(x).filter(([k])=>![...ks,'runId','auditRunId','recoveryRequired'].includes(k)));
const unique=(s,x)=>s.indexOf(x)>=0&&s.indexOf(x)===s.lastIndexOf(x);
const rep=(s,a,b)=>(ok(unique(s,a),'exact unique original content'),s.replace(a,b));
function expectedCandidate(s){
 return rep(rep(rep(s,oldTuple,newTuple),oldSignature,newSignature),oldHref,newHref);
}
// Exact old card text/href only; no body rewrites or SEO changes.
function patchHtml(s){return rep(rep(s,oldBody,newBody),'href="'+oldUrl+'" rel="noopener noreferrer">'+oldAction,'href="'+newUrl+'" rel="noopener noreferrer">'+newAction);}
const pathOK=p=>str(p)&&!p.startsWith('/')&&!p.includes('\\')&&!p.includes('\0')&&!p.split('/').some(x=>!x||x==='.'||x==='..');
const conflict=(a,b)=>a===b||a.startsWith(b+'/')||b.startsWith(a+'/');
const targetKey=u=>{try{const x=new URL(u);if(x.href!==u||x.origin!==origin||x.protocol!=='https:'||x.username||x.password||x.search||x.hash||x.pathname.includes('%'))return null;return x.pathname.replace(/\/+$/,'')||'/';}catch{return null;}};
const noRefusal=t=>!hasRecordedSeoTaskRefusal(t)&&Array.isArray(t?.history)&&!t.history.some(h=>!str(h?.event)||!str(h?.actor)||!str(h?.detail)||/refus|denied|reject|review_required|recovery_|editorial_|clef_/i.test(h.event));
function raw(e,request,at,maxAge=15*60000){
 ok(exact(e,['request','rawResponse','receivedAt'])&&eq(e.request,request)&&ms(e.receivedAt)<=at&&at-ms(e.receivedAt)<=maxAge,'actual current recorded request and timestamp');
 const r=e.rawResponse;
 ok(r?.isError===false&&r.structuredContent&&Array.isArray(r.content)&&r.content.length===1&&r.content[0].type==='text','actual success envelope');
 ok(eq(JSON.parse(r.content[0].text),r.structuredContent),'raw and structured disagree');
 return r.structuredContent;
}
function github(e,request,at){
 ok(exact(e,['request','rawResponse','receivedAt'])&&eq(e.request,request)&&ms(e.receivedAt)<=at&&at-ms(e.receivedAt)<=15*60000,'actual current GitHub receipt');
 const r=e.rawResponse;
 ok(r?.isError===false&&r.structuredContent&&Array.isArray(r.content)&&r.content.length===1&&r.content[0].type==='text','actual GitHub success');
 return r.structuredContent;
}
const empty=t=>t.gitOperationCheckpointRequired===true&&t.gitOperationCheckpoint===null&&t.completedAt===null&&t.resultCommitSha===null&&
 t.deliveryHandoff?.state==='none'&&['branch','baseSha','headSha','prNumber','prUrl','handedOffAt','updatedAt'].every(k=>t.deliveryHandoff[k]===null)&&t.deliveryHandoff.validationSummary===''&&t.deliveryHandoff.lastError===''&&
 t.deploymentVerification?.status==='pending'&&t.deploymentVerification.checkedAt===null&&t.deploymentVerification.deployedCommitSha===null&&t.deploymentVerification.productionUrl===targets[0]&&(!Object.hasOwn(t,'recoveryRequired')||t.recoveryRequired===false);
const lease=(c,at,active)=>c&&str(c.actor)&&str(c.runId)&&ms(c.claimedAt)<=ms(c.heartbeatAt)&&ms(c.claimedAt)===ms(c.heartbeatAt)&&
 (active?at<ms(c.expiresAt):ms(c.expiresAt)<at)&&Number.isInteger((ms(c.expiresAt)-ms(c.heartbeatAt))/60000)&&
 ms(c.expiresAt)-ms(c.heartbeatAt)>=15*60000&&ms(c.expiresAt)-ms(c.heartbeatAt)<=180*60000;
function stale(t,at){
 ok(t?.siteId===site&&t.repo===repo&&str(t.id)&&t.taskType==='revise'&&t.status==='in_progress'&&t.revision===2&&eq(t.targetUrls,targets)&&eq(t.articleIds,[])&&empty(t)&&noRefusal(t),'exact existing unstarted task');
 ok(t.history.length===2&&t.history[0].event==='ready'&&t.history[0].at===t.createdAt&&t.history[1].event==='worker_claimed'&&t.history[1].actor===t.executionClaim.actor&&t.history[1].at===t.updatedAt&&t.updatedAt===t.executionClaim.claimedAt&&ms(t.createdAt)<ms(t.updatedAt)&&lease(t.executionClaim,at,false),'only one expired claim, never a prior write, review or reclaim');
 ok(t.history[1].detail.includes(t.executionClaim.runId)&&t.history[1].detail.includes(t.executionClaim.expiresAt),'original claim detail');
 ok(eq(t.acceptanceChecks,[{url:targets[0],containsText:newAction,internalLinks:[]}])&&Array.isArray(t.evidence)&&t.evidence.some(x=>typeof x==='string'&&x.includes(newUrl))&&t.evidence.some(x=>typeof x==='string'&&x.includes(path)),'original acceptance and factual source');
}
function ownerScope(t,e,at){
 const d=raw(e.scope,{siteId:site,editorialWorklist:true},at),w=d.editorialWorklist,o=w?.taskOwnershipSnapshot;
 ok(d.siteId===site&&d.repository===repo&&d.productionUrl===origin+'/'&&w?.status==='site_tasks_verified'&&w.scopedRepairQueue?.evidenceCoverage?.inventoryComplete===true&&w.scopedRepairQueue.evidenceCoverage.heldLookupComplete===true&&w.scopedRepairQueue.evidenceCoverage.releaseLookupComplete===true,'complete current authoritative scope');
 ok(o?.version==='verified-site-task-snapshot-v1'&&o.purpose==='task_list_projection_only'&&o.siteId===site&&o.repository===repo&&o.taskReadTime===w.taskReadTime&&o.sourceCapturedAt===w.sourceCapturedAt&&flexibleMs(o.sourceCapturedAt)<=flexibleMs(o.taskReadTime)&&flexibleMs(o.taskReadTime)<=ms(e.scope.receivedAt)&&at-flexibleMs(o.taskReadTime)<=15*60000&&Array.isArray(o.rows)&&o.taskCount===4&&o.rows.length===4,'exact complete four-row snapshot');
 const ids=new Set();let own=0,active=0,completed=0;
 for(const r of o.rows){
  ok(str(r.taskId)&&!ids.has(r.taskId)&&r.targetScope==='same_origin'&&Array.isArray(r.targetUrls)&&r.targetUrls.length>0&&r.targetUrls.every(u=>targetKey(u)!==null)&&eq(r.articleIds,[])&&r.recordedRefusal===false&&r.priorDenialOrReview===false,'known exact owner/identity/no refusal');ids.add(r.taskId);
  if(r.taskId===t.id){own++;ok(r.status===t.status&&eq(r.targetUrls,targets)&&r.checkpoint?.state==='none'&&r.claimState==='present'&&r.handoffState==='none'&&r.heldTargets===true&&r.protectedScope===true,'same stale owner retained');continue;}
  ok(!r.targetUrls.some(u=>targets.some(x=>targetKey(x)===targetKey(u))),'foreign same-target owner');
  if(r.status==='completed'){
   completed++;ok(r.checkpoint?.state==='recorded'&&r.checkpoint.phase==='handed_off'&&r.claimState==='none'&&r.handoffState==='merged'&&r.heldTargets===false&&Array.isArray(r.checkpoint.paths)&&r.checkpoint.paths.length&&r.checkpoint.paths.every(p=>pathOK(p)&&!conflict(p,path)),'preserve every completed protected source');
  }else{
   active++;const q=raw(e.otherTask,{id:r.taskId},at);
   ok(r.status==='in_progress'&&r.checkpoint?.state==='none'&&r.claimState==='present'&&r.handoffState==='none'&&r.heldTargets===true&&q.id===r.taskId&&q.siteId===site&&q.repo===repo&&q.status===r.status&&eq(q.targetUrls,r.targetUrls)&&eq(q.articleIds,[])&&q.gitOperationCheckpoint===null&&q.deliveryHandoff?.state==='none'&&Array.isArray(q.evidence)&&!hasRecordedSeoTaskRefusal(q)&&q.evidence.some(x=>str(x)&&x.includes(otherPath)&&x.includes(path)&&x.includes(t.id)&&x.includes('untouched')),'exact other active Task explicitly excludes Rui source; unknown ownership is held');
  }
 }
 ok(own===1&&active===1&&completed===2,'no scope expansion');
}
function optimization(e,at){
 ok(Array.isArray(e.optimization)&&e.optimization.length===2,'both exact target optimization receipts');
 for(let i=0;i<2;i++){
  const u=targets[i],q=raw(e.optimization[i],{siteId:site,targetUrl:u,metricLimit:1,eventLimit:1},at),s=q.site;
  ok(s?.id===site&&s.repository===repo&&s.productionUrl===origin+'/'&&s.status==='active'&&targetKey(q.targetUrl)===targetKey(u)&&q.scope==='unregistered_url'&&q.articleId===null&&q.articleTrackingAvailable===false&&q.changeAllowed===true&&q.activeOptimization===null&&q.cooldownUntil===null&&q.servedFrom==='exact_url_registry_check','exact active site unregistered factual lane, no optimization/cooldown');
 }
}
function canonical(html,url){
 if(typeof html!=='string'||Buffer.byteLength(html)>256*1024)return false;
 let errors=0;const d=parse(html,{sourceCodeLocationInfo:true,onParseError:()=>errors++});
 if(errors||d.mode!=='no-quirks')return false;const h=d.childNodes.filter(n=>n.tagName==='html');
 if(h.length!==1||!h[0].sourceCodeLocation?.startTag||!h[0].sourceCodeLocation?.endTag)return false;
 const head=h[0].childNodes.filter(n=>n.tagName==='head'),body=h[0].childNodes.filter(n=>n.tagName==='body');
 if(head.length!==1||body.length!==1||!head[0].sourceCodeLocation?.startTag||!head[0].sourceCodeLocation?.endTag||!body[0].sourceCodeLocation?.startTag||!body[0].sourceCodeLocation?.endTag)return false;
 const nodes=[],walk=n=>{nodes.push(n);for(const c of n.childNodes??[])walk(c);if(n.content)walk(n.content);};walk(d);
 const attr=(n,k)=>n.attrs?.find(a=>a.name===k)?.value;
 const canon=nodes.filter(n=>n.tagName==='link'&&(attr(n,'rel')??'').toLowerCase().split(/\s+/).includes('canonical'));
 if(canon.length!==1||canon[0].parentNode!==head[0]||attr(canon[0],'href')!==url||nodes.some(n=>n.tagName==='base'))return false;
 const robots=nodes.filter(n=>n.tagName==='meta'&&['robots','googlebot','bingbot'].includes((attr(n,'name')??'').trim().toLowerCase()));
 return robots.length===1&&robots[0].parentNode===head[0]&&(attr(robots[0],'name')??'').toLowerCase()==='robots'&&(attr(robots[0],'content')??'').trim().toLowerCase()==='index,follow';
}
function verifyGitReadbacks(s,t,at){
 const g=s.gitReadback,b='https://api.github.com/repos/'+repo;
 const get=(e,url)=>JSON.parse(github(e,{url},at).content);
 const m=get(g.main,b+'/branches/main');
 ok(m.name==='main'&&m.commit?.sha===s.baseSha&&hex(m.commit.commit?.tree?.sha),'exact current default branch head/tree');
 const tr=get(g.tree,b+'/git/trees/'+m.commit.commit.tree.sha+'?recursive=1');
 ok(tr.sha===m.commit.commit.tree.sha&&tr.truncated===false&&Array.isArray(tr.tree)&&tr.tree.filter(x=>x.path===path&&x.type==='blob'&&x.sha===g.sourceBlobSha).length===1&&tr.tree.filter(x=>x.path===path).length===1,'exact complete current tree and source blob');
 const missing=g.branch,r=missing?.rawResponse,err=r?.structuredContent;
 ok(exact(missing,['request','rawResponse','receivedAt'])&&eq(missing.request,{url:b+'/git/ref/heads/seo/'+t.id})&&ms(missing.receivedAt)<=at&&at-ms(missing.receivedAt)<=15*60000&&r?.isError===true&&err?.error_code==='NOT_FOUND'&&err.error_data?.status==='404'&&err.error_data?.message==='Not Found'&&r.content?.length===1&&r.content[0].type==='text'&&r.content[0].text===err.error,'actual exact Task-bound ref not found, not generic denial');
 const prs=get(g.taskPrs,b+'/pulls?state=all&head='+encodeURIComponent('nomuonji:seo/'+t.id)+'&per_page=100'),open=get(g.openPrs,b+'/pulls?state=open&per_page=100');
 ok(eq(prs,[])&&eq(open,[]),'no prior exact Task PR and no currently open PR');
}
function sourceAndBuild(e,t,at){
 const s=e.source,b=e.build;
 ok(s&&hex(s.baseSha)&&hex(s.creationBaseSha)&&s.baseSha!==s.creationBaseSha&&t.evidence.some(x=>str(x)&&x.includes(s.creationBaseSha)),'exact current and original Task source revisions');
 const f=(p,ref)=>({repository_full_name:repo,path:p,ref});
 const old=github(s.original,f(path,s.creationBaseSha),at),cur=github(s.current,f(path,s.baseSha),at),resources=github(s.resources,f('data/resources.mjs',s.baseSha),at);
 ok(old.encoding==='utf-8'&&cur.encoding==='utf-8'&&old.sha===cur.sha&&old.content===cur.content&&blob(cur.content)===cur.sha&&resources.encoding==='utf-8'&&blob(resources.content)===resources.sha&&unique(resources.content,'["aozora","青空文庫","青空文庫","'+oldUrl+'"'),'actual unchanged original source blob and provider exactly');
 verifyGitReadbacks(s,t,at);
 const candidate=expectedCandidate(cur.content);ok(s.candidateBytes===candidate&&s.candidateBlobSha===blob(candidate)&&s.candidateBlobSha!==cur.sha,'only exact link-only source transformation');
 // Current main tree/branch/PR observations are trusted caller's actual readbacks,
 // never a claim of permission inferred from this calculator. No branch creation.
 ok(s.gitReadback?.repository===repo&&s.gitReadback?.defaultBranch==='main'&&s.gitReadback?.taskBranch==='seo/'+t.id&&s.gitReadback?.baseSha===s.baseSha&&s.gitReadback?.sourcePath===path&&s.gitReadback?.sourceBlobSha===cur.sha&&s.gitReadback?.completeCurrentTree===true&&s.gitReadback?.exactTaskBranchNotFound===true&&s.gitReadback?.allStateExactTaskPrCount===0&&s.gitReadback?.noOtherConflictingRefOrPr===true&&ms(s.gitReadback.receivedAt)<=at&&at-ms(s.gitReadback.receivedAt)<=15*60000,'actual current Git tree and absent exact task ref/PR');
 ok(Array.isArray(e.publicArtifacts)&&e.publicArtifacts.length===2&&Array.isArray(b?.pages)&&b.pages.length===122&&Array.isArray(b?.changedSourcePaths)&&eq(b.changedSourcePaths,[path])&&b.normalBaselineBuildExit===0&&b.normalCandidateBuildExit===0&&b.normalCandidateTestExit===0&&b.independentQaConfirmed===true&&b.baseSha===s.baseSha&&b.candidateBlobSha===s.candidateBlobSha&&b.sitemapShaBefore===b.sitemapShaAfter&&hex(b.sitemapShaBefore,64),'normal complete build, tests, sitemap and independent QA');
 const seen=new Set(),changed=[];let indexable=0;
 for(const p of b.pages){
  ok(str(p.url)&&targetKey(p.url)!==null&&!seen.has(targetKey(p.url))&&hex(p.beforeSha,64)&&hex(p.afterSha,64)&&typeof p.indexableBefore==='boolean'&&p.indexableBefore===p.indexableAfter,'exact unique output manifest/index intent unchanged');seen.add(targetKey(p.url));
  if(p.indexableBefore)indexable++;
  if(p.beforeSha!==p.afterSha)changed.push(p.url);
 }
 ok(indexable===25&&eq([...changed].sort(),[...targets].sort()),'only both target HTML bytes differ; every other route unchanged');
 for(let i=0;i<2;i++){
  const p=e.publicArtifacts[i],u=targets[i],m=b.pages.find(x=>x.url===u);
  ok(p?.url===u&&p.status===200&&typeof p.contentType==='string'&&/^text\/html(?:\s*;|$)/i.test(p.contentType)&&p.xRobots===null&&ms(p.receivedAt)<=at&&at-ms(p.receivedAt)<=15*60000&&p.rawSha===hash(p.rawHtml)&&canonical(p.rawHtml,u)&&unique(p.rawHtml,oldBody)&&unique(p.rawHtml,'href="'+oldUrl+'" rel="noopener noreferrer">'+oldAction),'actual current indexed source card');
  ok(m.indexableBefore&&m.beforeSha===hash(m.beforeHtml)&&m.afterSha===hash(m.afterHtml)&&canonical(m.beforeHtml,u)&&canonical(m.afterHtml,u)&&m.afterHtml===patchHtml(m.beforeHtml),'exact normal generated output link-only diff, not SEO change');
 }
 ok(e.primarySource?.url===newUrl&&e.primarySource.status===200&&e.primarySource.firstSection==='第一夜'&&e.primarySource.author==='夏目漱石'&&e.primarySource.title==='夢十夜'&&ms(e.primarySource.receivedAt)<=at&&at-ms(e.primarySource.receivedAt)<=15*60000,'actual primary text landing verification');
 return s;
}
// Not executable or a claim argument. Only the normal caller can submit the
// current stale Task's ordinary seo_task_claim after this verification.
function preflightAt(e,at){
 try{
  const t=raw(e.task,{id:e.task?.request?.id},at);
  stale(t,at);ownerScope(t,e,at);optimization(e,at);sourceAndBuild(e,t,at);
  ok(e.noPriorDenialOrUncertainWrite===true&&str(e.actualAuthorizedRunner),'actual known distinct authorized runner, no uncertain write');
  return {state:'technical_reclaim_preflight_ok',taskId:t.id,expectedRevision:t.revision,baseSha:e.source.baseSha,path};
 }catch(err){return {state:'blocked',reason:String(err.message??err)};}
}
export function preflightUnstartedTechnicalReclaim(e){return preflightAt(e,Date.now());}
function claimReceipt(e,t,at){
 const r=e.claim?.request,c=raw(e.claim,r,at,180*60000),n=c.executionClaim,when=ms(e.claim.receivedAt);
 ok(exact(r,['id','expectedRevision','actor','runId','leaseMinutes'])&&r.id===t.id&&r.expectedRevision===t.revision&&r.actor===e.actualAuthorizedRunner&&str(r.runId)&&r.runId!==t.executionClaim.runId&&Number.isInteger(r.leaseMinutes)&&r.leaseMinutes>=15&&r.leaseMinutes<=180,'actual normal new distinct run CAS request');
 ok(c.revision===t.revision+1&&c.status==='in_progress'&&empty(c)&&c.recoveryRequired===false&&lease(n,at,true)&&n.actor===r.actor&&n.runId===r.runId&&n.claimedAt===c.updatedAt&&n.expiresAt&&ms(n.expiresAt)-ms(n.claimedAt)===r.leaseMinutes*60000&&ms(e.task.receivedAt)<=ms(n.claimedAt)&&ms(n.claimedAt)<=when&&noRefusal(c),'actual successful normal reclaim');
 ok(eq(except(t,['revision','updatedAt','executionClaim','history']),except(c,['revision','updatedAt','executionClaim','history']))&&eq(c.history.slice(0,-1),t.history)&&c.history.length===3&&c.history[2].event==='worker_reclaimed'&&c.history[2].actor===n.actor&&c.history[2].at===n.claimedAt&&c.history[2].detail.includes(r.runId)&&c.history[2].detail.includes(t.executionClaim.runId),'immutable stale Task identity and exact reclaimed history');
 const proofTimes=[e.task,e.scope,e.otherTask,...e.optimization,e.source.original,e.source.current,e.source.resources,e.source.gitReadback,...['main','tree','branch','taskPrs','openPrs'].map(k=>e.source.gitReadback[k]),...e.publicArtifacts,e.primarySource];
 ok(proofTimes.every(p=>ms(p.receivedAt)<=ms(n.claimedAt)&&ms(n.claimedAt)-ms(p.receivedAt)<=15*60000),'all current preflight observations acquired before actual new claim');
 return c;
}
function checkpointReceipt(before,p,expected,at,after){
 const t=raw(p,expected,at,180*60000),c=before.executionClaim,n=t.executionClaim,w=ms(p.receivedAt);
 ok(after< w&&after<=ms(t.updatedAt)&&ms(t.updatedAt)<=w&&w<ms(c.expiresAt)&&t.revision===before.revision+1&&t.status==='in_progress'&&empty({...t,gitOperationCheckpoint:null})&&noRefusal(t)&&eq(t.gitOperationCheckpoint,expected.gitOperationCheckpoint)&&eq(except(before,['gitOperationCheckpoint','revision','updatedAt','executionClaim']),except(t,['gitOperationCheckpoint','revision','updatedAt','executionClaim'])),'actual exact same-run checkpoint CAS');
 ok(n?.actor===c.actor&&n.runId===c.runId&&n.claimedAt===c.claimedAt&&n.heartbeatAt===t.updatedAt&&ms(n.expiresAt)>w&&ms(n.expiresAt)-ms(n.heartbeatAt)===ms(c.expiresAt)-ms(c.heartbeatAt),'unchanged lease TTL');
 return t;
}
// Existing normal server direct marker and three stages. The separate local
// marker prevents mixing this proof into fresh or #483 editorial release.
export function prepareUnstartedTechnicalReclaimReceipt({evidence:e,task,claimRunId,stage,observed,stageProofs=[]}){
 const at=Date.now(),claimAt=ms(e.claim?.receivedAt);ok(claimAt<=at&&at-claimAt<=180*60000,'actual current claim receipt chronology');
 const pre=preflightAt(e,claimAt);
 ok(pre.state==='technical_reclaim_preflight_ok',pre.reason??'preflight');
 const old=raw(e.task,{id:pre.taskId},claimAt);let current=claimReceipt(e,old,at),after=ms(e.claim.receivedAt);
 const i=phaseOrder.indexOf(stage);
 ok(i>=0&&stageProofs.length===i&&claimRunId===current.executionClaim.runId,'exact current same-task run and stage chain');
 const check=(phase,o)=>{
  ok(o?.noPriorDenialOrUncertainWrite===true&&!Object.hasOwn(o,'authorizedFreshDirectTask'),'no fresh flag or uncertain/denied operation');
  if(phase==='started')ok(o.baseSha===e.source.baseSha&&eq(o.paths,[path])&&o.verifiedCandidateBlobSha===e.source.candidateBlobSha,'exact source path/base/candidate');
  else if(phase==='handoff_intent')ok(eq(o.verifiedChangedPaths,[path])&&o.verifiedCandidateBlobSha===e.source.candidateBlobSha,'exact candidate tree');
  else ok(o.verifiedMergedCandidateBlobSha===e.source.candidateBlobSha,'exact merged candidate');
 };
 for(let j=0;j<i;j++){
  const p=stageProofs[j],phase=phaseOrder[j],when=p?.receipt?.request?.gitOperationCheckpoint?.updatedAt;
  ok(p?.stage===phase&&after<=ms(when)&&ms(when)<=ms(p.receipt.receivedAt),'actual ordered same-run checkpoint');
  check(phase,p.observed);
  const expected=prepareDirectReceiptStages({task:current,claimRunId,stage:phase,observed:p.observed,now:when},tag);
  current=checkpointReceipt(current,p.receipt,expected,at,after);after=ms(p.receipt.receivedAt);
 }
 ok(eq(task,current),'latest exact actual Task, no revision drift');check(stage,observed);
 return prepareDirectReceiptStages({task,claimRunId,stage,observed},tag);
}
