// Exact, private in-process recovery of CURIO #97 after independent test-only #98.
// This calculator validates real connector readbacks; it makes no Git, Task,
// native or public writes. Fixtures and pasted success booleans grant nothing.
import {isDeepStrictEqual as equal} from 'node:util';
import {finalDraftSample} from '../packages/commands/src/editorial-public-triage.js';
import {signedOrdinaryNativeProjection,signedPublicSha} from '../packages/commands/src/editorial-signed-public-observation.js';
import {signedPublicHtmlIdentity} from '../packages/commands/src/editorial-signed-public-render.js';
import {verifyGeneratedPage} from './seo-generated-page-evidence.js';
import {hasRecordedSeoTaskRefusal} from '../packages/commands/src/seo-task-refusal.js';

const repo='nomuonji/curio',api='https://api.github.com/repos/'+repo,siteId='curio',origin='https://curio-elq.pages.dev',
 url=origin+'/p/goldfish-two-views/',article='src/content/entries/goldfish-two-views.md',test='scripts/browser-smoke.mjs',
 old='d60ac301bbafc21d67f6586a759d4623c1aaeb9a',head='b09d0c9aa55b6dc8c0466ea0f7eff22b79e6766f',
 corrected='0e5358da5df3c604f43fa1a459529c04fc141d81',repair='4308ae1ee3fecef4825c9a88c0a67c275ca39e7f',
 articleBlob='1289fe79b8fd63c99da5dc423e19be32bffcdd73',testBlob='896776789f7a279109ae1783495f8ed75a3d8cf7',
 combinedTree='1f247a458ec3bd8bd9ae247205cf07458f0056ff',testedPreview='5a70cc61128805be1b68d79af24e4833d7af941b',
 gradeHash='4b15d331c0d736e97be1a665f7a9e29b9f3cd861734a6586da757735ec6a8630',
 checkpointTag='Direct-Repo-Batch: v1\nFresh direct receipt plan: v1\n',version='full-article-if-fits-v3',
 scope={siteId,repository:repo,canonicalUrl:url,bodyExtractorVersion:null},repoId=1476570202,
 maxAge=15*60_000;
const sha=x=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x);
const at=x=>typeof x==='string'?Date.parse(x):NaN;
const ok=(v,msg)=>{if(!v)throw Error('CURIO gallery repair HOLD: '+msg)};
const one=(xs,p)=>Array.isArray(xs)&&xs.length===1&&p(xs[0]);
const branch=t=>'seo/'+t.id;
const validTask=(t,now)=>t?.id==='my46-curio-goldfish-reader-value-20270101'&&t.revision===6&&t.repo===repo&&t.siteId===siteId&&t.taskType==='revise'&&t.status==='in_progress'&&
 t.targetUrls?.length===1&&t.targetUrls[0]===url&&t.gitOperationCheckpointRequired===true&&
 !t.recoveryRequired&&t.completedAt===null&&t.resultCommitSha===null&&t.deliveryHandoff?.state==='none'&&
 ['branch','baseSha','headSha','prNumber','prUrl','handedOffAt'].every(k=>t.deliveryHandoff[k]===null)&&!t.deliveryHandoff.lastError&&!t.deliveryHandoff.validationSummary&&
 t.deploymentVerification?.status==='pending'&&t.deploymentVerification.checkedAt===null&&t.deploymentVerification.deployedCommitSha===null&&
 Array.isArray(t.history)&&t.history.every(h=>h&&typeof h.event==='string'&&!/refus|denied|rejected|review_required|recovery_|direct_draft_revis/i.test(h.event))&&!hasRecordedSeoTaskRefusal(t)&&
 t.gitOperationCheckpoint?.phase==='handoff_intent'&&t.gitOperationCheckpoint.transport==='verified_branch'&&
 t.gitOperationCheckpoint.branch===branch(t)&&t.gitOperationCheckpoint.baseSha===old&&t.gitOperationCheckpoint.headSha===head&&
 one(t.gitOperationCheckpoint.paths,p=>p===article)&&t.gitOperationCheckpoint.detail.startsWith(checkpointTag)&&
 t.executionClaim?.actor==='seo_worker'&&t.executionClaim.runId==='my46-curio-goldfish-water-comparison-20270102'&&t.executionClaim.runId===t.gitOperationCheckpoint.runId&&
 at(t.executionClaim.claimedAt)<=at(t.gitOperationCheckpoint.updatedAt)&&at(t.gitOperationCheckpoint.updatedAt)<=now&&now<at(t.executionClaim.expiresAt);
function readbacks(rows,clock){
 ok(Array.isArray(rows)&&rows.length<=15,'bounded actual GitHub readbacks');
 return suffix=>{
  const request={url:api+suffix}, matches=rows.filter(e=>equal(e.request,request));
  ok(matches.length===1,'unique exact GitHub request '+suffix);
  const e=matches[0],s=e.rawResponse?.structuredContent,t=at(e.receivedAt);
  ok(e.rawResponse?.isError===false&&Number.isFinite(t)&&t<=clock&&clock-t<=maxAge&&
   s?.display_url===request.url&&s.url===request.url&&typeof s.content==='string'&&
   s.structuredContent?.content===s.content&&s.structuredContent?.display_url===request.url,'actual successful GitHub envelope '+suffix);
  return {data:JSON.parse(s.content),receivedAt:t};
 };
}
const exactRef=(r,b,h)=>r.ref==='refs/heads/'+b&&r.object?.sha===h;
const prShape=(p,n,h,b)=>p.number===n&&p.head?.sha===h&&p.head?.ref===b&&p.head?.repo?.full_name===repo&&p.base?.ref==='main'&&p.base?.repo?.full_name===repo&&p.html_url==='https://github.com/'+repo+'/pull/'+n;
function diff(d,base,ahead,path,blob){
 return d.status==='ahead'&&d.behind_by===0&&d.ahead_by===ahead&&d.total_commits===ahead&&d.merge_base_commit?.sha===base&&
 Array.isArray(d.commits)&&d.commits.length===ahead&&one(d.files,f=>f.filename===path&&f.sha===blob&&f.status==='modified'&&!Object.hasOwn(f,'previous_filename'));
}
const parents=(c,h,wanted)=>c.sha===h&&equal(c.parents?.map(p=>p.sha),wanted)&&sha(c.tree?.sha);
const requiredSteps=['Run actions/checkout@v4','Run actions/setup-node@v4','Run npm install --no-audit --no-fund','Run npm run build',
 'Run npm run verify:catalog','Run node scripts/verify-publication-order.mjs','Run node scripts/test-intake.mjs',
 'Run npm run editorial -- inventory','Run node scripts/review-similarity.mjs','Install Chromium and check runtime dependencies','Run npm run test:browser','Run actions/upload-artifact@v4'];
function originalNative(t,n,sample,now){
 const scored=at(n?.response?.publicReceipt?.payload?.scoredAt);
 ok(n?.request?.receiptContext?.fullSha===gradeHash&&sample?.fullSha===gradeHash&&sample?.excerptSha===gradeHash&&
  scored<at(t.gitOperationCheckpoint.updatedAt),'exact prior candidate receipt');
 const checked=signedOrdinaryNativeProjection(n.request,n.response,scope,sample,version,[{from:at(t.executionClaim.claimedAt),to:at(t.executionClaim.expiresAt)}],now);
 ok(checked?.response?.results?.[0]?.valueRisk===0.1477,'authentic original formal pass, never re-score');
}
function verifyCI(g,log,runId,preview,prRepairedAt,clock){
 const r=g('/actions/runs/'+runId).data;
 ok(r.id===runId&&runId===53275558665&&r.event==='pull_request'&&r.path==='.github/workflows/build.yml'&&r.workflow_id===434582507&&
  r.run_attempt===1&&r.head_sha===head&&r.head_branch==='seo/my46-curio-goldfish-reader-value-20270101'&&r.status==='completed'&&r.conclusion==='success'&&
  r.repository?.id===repoId&&r.repository?.full_name===repo&&at(r.created_at)>prRepairedAt&&at(r.updated_at)<=clock&&
  one(r.pull_requests,p=>p.number===97&&p.head?.sha===head&&p.head?.ref===r.head_branch&&p.head?.repo?.id===repoId&&p.base?.repo?.id===repoId&&p.base?.ref==='main'&&p.base?.sha===corrected),'fresh ordinary combined CI, not old failed run or rerun');
 const jobs=g('/actions/runs/'+runId+'/jobs?per_page=100').data;
 ok(jobs.total_count===1&&one(jobs.jobs,j=>j.name==='build'),'exact ordinary CI job');
 const j=jobs.jobs[0];
 ok(Number.isSafeInteger(j.id)&&j.run_id===runId&&j.run_attempt===1&&j.head_sha===head&&j.status==='completed'&&j.conclusion==='success'&&
  at(j.started_at)>=at(r.created_at)&&at(j.completed_at)<=clock&&at(j.completed_at)>=at(j.started_at)&&
  Array.isArray(j.steps)&&j.steps.every(s=>s.status==='completed'&&['success','skipped'].includes(s.conclusion))&&
  requiredSteps.every(n=>one(j.steps.filter(s=>s.name===n),s=>s.conclusion==='success')),'all ordinary build/catalog/ledger/intake/inventory/similarity/browser steps passed');
 const l=log?.rawResponse?.structuredContent?.content;
 ok(equal(log?.request,{repo_full_name:repo,job_id:j.id})&&log.rawResponse.isError===false&&at(j.completed_at)<=at(log.receivedAt)&&at(log.receivedAt)<=clock&&clock-at(log.receivedAt)<=maxAge&&
  typeof l==='string'&&l.length<=1_500_000,'actual completed job log');
 const lines=l.split('\n'),setup=lines.findIndex(s=>s.includes('##[group]Run actions/setup-node@v4')),checkout=lines.slice(0,setup);
 const match=checkout.findIndex(s=>s.includes('[command]/usr/bin/git log -1 --format=%H'));
 ok(setup>0&&match>=0&&checkout.filter(s=>s.includes('[command]/usr/bin/git log -1 --format=%H')).length===1&&
  checkout.some(s=>s.endsWith('[command]/usr/bin/git checkout --progress --force refs/remotes/pull/97/merge'))&&
  checkout[match+1]?.trim().endsWith(' '+preview),'actual checkout log names tested synthetic merge SHA');
 return {runId,jobId:j.id,finishedAt:at(j.completed_at)};
}
// Read-only proposal; preflight readbacks were actually captured before any
// article merge. A fixture or calculation cannot confer Git authority.
export function verifyCurioGalleryCombinedPreview(task,evidence,clock=Date.now()){
 ok(validTask(task,clock),'unchanged owned original Task and checkpoint');
 const g=readbacks(evidence?.github,clock);
 const rp=g('/pulls/98').data;
 ok(prShape(rp,98,repair,'fix/my46-goldfish-gallery-test-20270102')&&rp.state==='closed'&&rp.merged===true&&rp.merge_commit_sha===corrected&&at(rp.merged_at)<clock,'exact independent successful test repair merge');
 const ref=g('/git/ref/heads/main').data,href=g('/git/ref/heads/'+branch(task)).data;
 ok(exactRef(ref,'main',corrected)&&exactRef(href,branch(task),head),'current test-only main and unchanged exact Task ref');
 const oldHead=g('/git/commits/'+head).data,newBase=g('/git/commits/'+corrected).data;
 ok(parents(oldHead,head,[old])&&parents(newBase,corrected,[old]),'original unchanged head and sole test-repair parent');
 ok(diff(g('/compare/'+old+'...'+head).data,old,1,article,articleBlob)&&diff(g('/compare/'+old+'...'+corrected).data,old,1,test,testBlob),'bounded one article and test-only path; all renderer/application bytes unchanged');
 const p=g('/pulls/97').data,current=p.merge_commit_sha,preview=testedPreview;
 const mergeRef=g('/git/ref/pull/97/merge').data;
 ok(prShape(p,97,head,branch(task))&&p.state==='open'&&p.merged===false&&p.mergeable===true&&p.base.sha===corrected&&sha(current)&&mergeRef.ref==='refs/pull/97/merge'&&mergeRef.object?.sha===current,'exact open combined PR/ref');
 const live=current===preview?g('/git/commits/'+preview).data:g('/git/commits/'+current).data;
 ok(parents(live,current,[corrected,head])&&live.tree.sha===combinedTree,'current GitHub synthetic merge has same tested parents/tree');
 const c=g('/git/commits/'+preview).data;
 ok(parents(c,preview,[corrected,head])&&c.tree.sha===combinedTree&&
  diff(g('/compare/'+corrected+'...'+preview).data,corrected,2,article,articleBlob)&&
  diff(g('/compare/'+head+'...'+preview).data,head,2,test,testBlob),'exact combined preview parents/tree and two independent single-file comparisons');
 const ci=verifyCI(g,evidence.log,evidence.runId,preview,at(rp.merged_at),clock);
 originalNative(task,evidence.native,{fullSha:gradeHash,excerptSha:gradeHash,excerpt:evidence.native?.request?.excerpts?.[0],bodyExtractorVersion:null},clock);
 const observedAt=Math.max(...evidence.github.map(e=>at(e.receivedAt)),at(evidence.log.receivedAt));
 ok(observedAt>=ci.finishedAt&&observedAt<=clock,'actual completed preview evidence observation');
 return {status:'combined_preview_proposal_only',base:corrected,head,preview,tree:combinedTree,observedAt,...ci};
}
export function verifyCurioGalleryMergedReceipt(task,evidence,now=Date.now()){
 const g=readbacks(evidence?.github,now),pr=g('/pulls/97').data,mergedAt=at(pr.merged_at);
 ok(prShape(pr,97,head,branch(task))&&pr.state==='closed'&&pr.merged===true&&sha(pr.merge_commit_sha)&&mergedAt<=now,'exact actual merged PR');
 // Repeat the actual pre-merge proof as of its own captured time; preserve
 // its original base and head. No new test-only or disjoint scope is admitted.
 const pre=verifyCurioGalleryCombinedPreview(task,evidence.preview,mergedAt);
 ok(pre.observedAt<mergedAt&&pre.finishedAt<mergedAt,'fresh full normal CI before actual merge');
 const merge=pr.merge_commit_sha,commit=g('/git/commits/'+merge).data,main=g('/git/ref/heads/main').data;
 ok(parents(commit,merge,[corrected,head])&&commit.tree.sha===pre.tree&&exactRef(main,'main',merge),'actual same tested merge tree on current main');
 ok(diff(g('/compare/'+corrected+'...'+merge).data,corrected,2,article,articleBlob),'only exact intended article on tested corrected base');
 const publicPage=evidence.publicArtifact;
 ok(publicPage?.url===url&&publicPage.status===200&&/^text\/html(?:\s*;|$)/i.test(publicPage.contentType)&&
  (publicPage.xRobots===null||typeof publicPage.xRobots==='string'&&!/noindex|none/i.test(publicPage.xRobots))&&
  typeof publicPage.rawHtml==='string'&&signedPublicSha(publicPage.rawHtml)===publicPage.rawSha&&
  mergedAt<at(publicPage.receivedAt)&&at(publicPage.receivedAt)<=now&&now-at(publicPage.receivedAt)<=maxAge&&
  signedPublicHtmlIdentity(publicPage.rawHtml,url,null),'actual canonical public body and robots');
 verifyGeneratedPage(publicPage.rawHtml,url,task.acceptanceChecks??[]);
 originalNative(task,evidence.preview.native,finalDraftSample(url,origin,publicPage.rawHtml,version),now);
 return {pr,base:corrected,merge,ci:pre};
}
