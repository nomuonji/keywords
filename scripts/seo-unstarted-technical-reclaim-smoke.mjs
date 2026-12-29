// Synthetic unit-only fixture, no live Task, connector or release actions.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {preflightUnstartedTechnicalReclaim as pre,prepareUnstartedTechnicalReclaimReceipt as stage} from './seo-unstarted-technical-reclaim.mjs';
const S='hobbipedia',R='nomuonji/hobbipedia',O='https://hobbipedia.antonbase.com',T=[O+'/people/rui/',O+'/'],P='scripts/outings.mjs';
const time=Date.now(),dt=x=>new Date(time+x).toISOString(),old=dt(-86400000),expiry=dt(-81000000);
const oldBody='青空文庫で夏目漱石の『夢十夜』を探す。今夜は「第一夜」だけ。最後の一行から、冒頭に戻ってみる。',newBody=oldBody.replace('を探す。','を開く。');
const oldA='青空文庫を開く',newA='青空文庫で「第一夜」を読む',url='https://www.aozora.gr.jp/',deep=url+'cards/000148/files/799_14972.html';
const B='1'.repeat(40),C='2'.repeat(40),taskId='11111111-2222-4333-8444-555555555555',otherId='synthetic-other';
const raw=(request,z,offset=-5000)=>({request,rawResponse:{isError:false,structuredContent:z,content:[{type:'text',text:JSON.stringify(z)}]},receivedAt:dt(offset)});
const git=(request,z)=>({request,rawResponse:{isError:false,structuredContent:z,content:[{type:'text',text:'Action completed.'}]},receivedAt:dt(-5000)});
const hash=x=>createHash('sha256').update(x).digest('hex'),blob=x=>createHash('sha1').update('blob '+Buffer.byteLength(x)+'\0').update(x).digest('hex');
const handoff={state:'none',branch:null,baseSha:null,headSha:null,prNumber:null,prUrl:null,handedOffAt:null,updatedAt:null,validationSummary:'',lastError:''};
const task={id:taskId,siteId:S,repo:R,status:'in_progress',taskType:'revise',revision:2,targetUrls:T,articleIds:[],createdBy:'scheduler',createdAt:dt(-86401000),updatedAt:old,
 gitOperationCheckpointRequired:true,gitOperationCheckpoint:null,completedAt:null,resultCommitSha:null,deliveryHandoff:handoff,
 deploymentVerification:{status:'pending',checkedAt:null,deployedCommitSha:null,productionUrl:T[0]},executionClaim:{actor:'previous-worker',runId:'old-run-01',claimedAt:old,heartbeatAt:old,expiresAt:expiry},
 acceptanceChecks:[{url:T[0],containsText:newA,internalLinks:[]}],evidence:[C+' '+P,deep],history:[{event:'ready',actor:'scheduler',at:dt(-86401000),detail:'Evidence-backed SEO task recorded in Sites Operator for later implementation; no GitHub Issue required.'},{event:'worker_claimed',actor:'previous-worker',at:old,detail:'Claimed execution with ephemeral run old-run-01; lease expires '+expiry+'.'}]};
const own={taskId,status:'in_progress',targetUrls:T,articleIds:[],targetScope:'same_origin',recordedRefusal:false,priorDenialOrReview:false,priorOperationUnresolved:true,checkpoint:{state:'none'},claimState:'present',handoffState:'none',heldTargets:true,protectedScope:true};
const other={...own,taskId:otherId,targetUrls:[O+'/people/tatsu/',O+'/people/sumi/']};
const completed=n=>({...own,taskId:'synthetic-completed-'+n,targetUrls:[O+'/categories/test'+n+'/'],status:'completed',checkpoint:{state:'recorded',phase:'handed_off',paths:['scripts/cast'+n+'.mjs']},claimState:'none',handoffState:'merged',heldTargets:false});
const d={siteId:S,repository:R,productionUrl:O+'/',editorialWorklist:{status:'site_tasks_verified',taskReadTime:dt(-5001),sourceCapturedAt:dt(-60000),scopedRepairQueue:{evidenceCoverage:{inventoryComplete:true,heldLookupComplete:true,releaseLookupComplete:true}},taskOwnershipSnapshot:{version:'verified-site-task-snapshot-v1',purpose:'task_list_projection_only',siteId:S,repository:R,taskReadTime:dt(-5001),sourceCapturedAt:dt(-60000),taskCount:4,rows:[own,other,completed(1),completed(2)]}}};
const otherOwnerPathProof={taskId:otherId,path:'scripts/cast.mjs',baseSha:C,blobSha:'7'.repeat(40)};
const otherTask={id:otherId,siteId:S,repo:R,status:'in_progress',targetUrls:other.targetUrls,articleIds:[],gitOperationCheckpoint:null,deliveryHandoff:{state:'none'},evidence:['synthetic preliminary evidence','Current main '+C+'. cast.mjs blob '+otherOwnerPathProof.blobSha+'. Actual stage(c,true) output matched each live page exact once, and generated candidate stage changes only the target profile. Existing separate Rui task '+taskId.slice(0,8)+' covers /people/rui/ and homepage (outings.mjs), untouched.'],history:[]};
const opt=u=>({site:{id:S,repository:R,productionUrl:O+'/',status:'active'},targetUrl:u,scope:'unregistered_url',articleId:null,articleTrackingAvailable:false,changeAllowed:true,activeOptimization:null,cooldownUntil:null,servedFrom:'exact_url_registry_check'});
const sig='function card([who,tags,id,photo,title,body,source,action],i){',href='href="${resource.url}"';
const src='["'+oldBody+'","aozora","'+oldA+'"]\n'+sig+'\n'+href;
const cand=src.replace(oldBody,newBody).replace(oldA+'"',newA+'","cards/000148/files/799_14972.html"').replace('source,action],i)','source,action,sourcePath],i)').replace(href,'href="${sourcePath?new URL(sourcePath,resource.url).href:resource.url}"');
const resources='["aozora","青空文庫","青空文庫","'+url+'"';
const f=(path,ref)=>({repository_full_name:R,path,ref});
const gitFile=(content,encoding='utf-8')=>({content,encoding,sha:blob(content)});
const html=(u,dest,body,a)=>'<!doctype html><html><head><meta charset="utf-8"><title>Fixture</title><meta name="robots" content="index,follow"><link rel="canonical" href="'+u+'"></head><body>'+ (u===T[1]?'<template>':'')+'<p>'+body+'</p><a href="'+dest+'" rel="noopener noreferrer">'+a+' ↗</a>'+(u===T[1]?'</template>':'')+'</body></html>';
const pages=T.map(u=>{const beforeHtml=html(u,url,oldBody,oldA),afterHtml=html(u,deep,newBody,newA);return {url:u,beforeHtml,afterHtml,beforeSha:hash(beforeHtml),afterSha:hash(afterHtml),indexableBefore:true,indexableAfter:true};});
for(let i=0;i<120;i++){
 const u=O+'/fixture/'+i+'/',indexable=i<23,raw=html(u,url,'fixture '+i,'fixture').replace('index,follow',indexable?'index,follow':'noindex,follow');
 pages.push({url:u,beforeHtml:raw,afterHtml:raw,beforeSha:hash(raw),afterSha:hash(raw),indexableBefore:indexable,indexableAfter:indexable});
}
const report=JSON.stringify(pages.map(p=>({path:new URL(p.url).pathname,title:'Fixture',description:'Synthetic',indexed:p.indexableBefore,canonical:p.url})));
const sitemap='<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+pages.filter(p=>p.indexableBefore).map(p=>'<url><loc>'+p.url+'</loc></url>').join('')+'</urlset>';
const files=pages.map(p=>({path:new URL(p.url).pathname.slice(1)+'index.html',beforeSha:p.beforeSha,afterSha:p.afterSha}));files.push({path:'sitemap.xml',beforeSha:hash(sitemap),afterSha:hash(sitemap)});for(let i=0;i<92;i++)files.push({path:'assets/fixture'+i,beforeSha:hash('asset'+i),afterSha:hash('asset'+i)});
const buildRoot='/tmp/synthetic-isolated-fixture',exec=(command,sourceBlobSha,output)=>({request:{cmd:'test "$(git rev-parse HEAD)" = '+B+' && test "$(git hash-object scripts/outings.mjs)" = '+sourceBlobSha+' && test "$(git diff --name-only)" = "'+(sourceBlobSha===blob(src)?'':P)+'" && SITE_URL='+O+' GA4_MEASUREMENT_ID=G-6Q1M5RRJKK '+command,workdir:buildRoot},rawResponse:{exit_code:0,output},receivedAt:dt(-5000)});
const gb='https://api.github.com/repos/'+R,treeSha='3'.repeat(40);
const jsonGit=(url,z)=>git({url},{content:JSON.stringify(z)});
const gr={main:jsonGit(gb+'/branches/main',{name:'main',commit:{sha:B,commit:{tree:{sha:treeSha}}}}),tree:jsonGit(gb+'/git/trees/'+treeSha+'?recursive=1',{sha:treeSha,truncated:false,tree:[{path:P,type:'blob',sha:blob(src)},{path:'scripts/cast.mjs',type:'blob',sha:otherOwnerPathProof.blobSha},{path:'data/resources.mjs',type:'blob',sha:blob(resources)}]}),
 branch:{request:{url:gb+'/git/ref/heads/seo/'+taskId},rawResponse:{isError:true,structuredContent:{error:'GitHub API error 404',error_code:'NOT_FOUND',error_data:{status:'404',message:'Not Found'}},content:[{type:'text',text:'GitHub API error 404'}]},receivedAt:dt(-5000)},
 taskPrs:jsonGit(gb+'/pulls?state=all&head='+encodeURIComponent('nomuonji:seo/'+taskId)+'&per_page=100',[]),openPrs:jsonGit(gb+'/pulls?state=open&per_page=100',[])};
const checksumCmd='set -o pipefail; LC_ALL=C find . -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum',baselineOutputRoot='/tmp/synthetic-baseline';
const checks=(which,workdir)=>({request:{cmd:checksumCmd,workdir},rawResponse:{exit_code:0,output:files.map(f=>f[which]+'  ./'+f.path).join('\n')+'\n'},receivedAt:dt(-5000)});
const evidence={otherOwnerPathProof,task:raw({id:taskId},task),scope:raw({siteId:S,editorialWorklist:true},d),otherTask:raw({id:otherId},otherTask),
 optimization:T.map(u=>raw({siteId:S,targetUrl:u,metricLimit:1,eventLimit:1},opt(u))),
 source:{baseSha:B,creationBaseSha:C,original:git(f(P,C),gitFile(src)),current:git(f(P,B),gitFile(src)),resources:git(f('data/resources.mjs',B),gitFile(resources)),candidateBytes:cand,candidateBlobSha:blob(cand),gitReadback:{...gr,repository:R,defaultBranch:'main',taskBranch:'seo/'+taskId,baseSha:B,sourcePath:P,sourceBlobSha:blob(src),completeCurrentTree:true,exactTaskBranchNotFound:true,allStateExactTaskPrCount:0,noOtherConflictingRefOrPr:true,receivedAt:dt(-5000)}},
 build:{pages,files,isolatedBuildRoot:buildRoot,baselineOutputRoot,beforeChecksums:checks('beforeSha',baselineOutputRoot),afterChecksums:checks('afterSha',buildRoot+'/dist'),completeDirectoryWalk:true,changedSourcePaths:[P],independentQaConfirmed:true,baseSha:B,candidateBlobSha:blob(cand),beforeReport:report,afterReport:report,beforeSitemap:sitemap,afterSitemap:sitemap,baselineBuild:exec('npm run build',blob(src),'Generated 25 hobbies 13 categories 14 guides'),candidateBuild:exec('npm run build',blob(cand),'Generated 25 hobbies 13 categories 14 guides'),candidateTest:exec('npm test',blob(cand),'pass 48 fail 0 Verified 122 pages, 25 indexable')},
 publicArtifacts:pages.slice(0,2).map(p=>({url:p.url,status:200,contentType:'text/html; charset=utf-8',xRobots:null,rawHtml:p.beforeHtml,rawSha:p.beforeSha,receivedAt:dt(-5000)})),
 primarySource:{url:deep,status:200,firstSection:'第一夜',author:'夏目漱石',title:'夢十夜',receivedAt:dt(-5000)},actualAuthorizedRunner:'new-worker',noPriorDenialOrUncertainWrite:true};
const checkPre=pre(evidence);assert.equal(checkPre.state,'technical_reclaim_preflight_ok',JSON.stringify(checkPre));
const refresh=x=>x.rawResponse.content[0].text=JSON.stringify(x.rawResponse.structuredContent);
const reject=mut=>{const e=structuredClone(evidence);mut(e);assert.equal(pre(e).state,'blocked');};
reject(e=>{e.task.rawResponse.structuredContent.history.push({event:'editorial_review_unmet'});refresh(e.task);});
reject(e=>{e.task.rawResponse.structuredContent.executionClaim.expiresAt=dt(3600000);refresh(e.task);});
reject(e=>{e.task.rawResponse.structuredContent.gitOperationCheckpoint={phase:'started'};refresh(e.task);});
reject(e=>{e.scope.rawResponse.structuredContent.editorialWorklist.taskOwnershipSnapshot.taskCount=5;refresh(e.scope);});
reject(e=>{e.scope.rawResponse.structuredContent.editorialWorklist.taskOwnershipSnapshot.rows[2].checkpoint.paths=[P];refresh(e.scope);});
reject(e=>{e.scope.rawResponse.structuredContent.editorialWorklist.taskOwnershipSnapshot.rows[1].targetUrls=[T[0]];refresh(e.scope);});
reject(e=>{e.otherTask.rawResponse.structuredContent.evidence=['unknown'];refresh(e.otherTask);});reject(e=>{e.otherTask.rawResponse.structuredContent.evidence[1]='Not true: '+e.otherTask.rawResponse.structuredContent.evidence[1];refresh(e.otherTask);});reject(e=>{e.otherTask.rawResponse.structuredContent.evidence[1]+=' Not actually untouched.';refresh(e.otherTask);});reject(e=>{e.otherTask.rawResponse.structuredContent.evidence[1]=e.otherTask.rawResponse.structuredContent.evidence[1].replace(taskId.slice(0,8),taskId);refresh(e.otherTask);});reject(e=>{e.scope.rawResponse.structuredContent.editorialWorklist.taskOwnershipSnapshot.rows[2].taskId=taskId.slice(0,8)+'-9999-4999-8999-999999999999';refresh(e.scope);});reject(e=>e.otherOwnerPathProof.blobSha='8'.repeat(40));
reject(e=>{e.optimization[1].rawResponse.structuredContent.cooldownUntil=dt(3600000);refresh(e.optimization[1]);});
reject(e=>{e.optimization[1].rawResponse.structuredContent.targetUrl=T[1]+'?alias=1';refresh(e.optimization[1]);});
reject(e=>e.source.gitReadback.exactTaskBranchNotFound=false);reject(e=>e.source.gitReadback.branch.rawResponse.structuredContent.error_data.status='403');reject(e=>e.source.gitReadback.openPrs.rawResponse.structuredContent.content='[{}]');reject(e=>e.source.gitReadback.tree.rawResponse.structuredContent.content=JSON.stringify({sha:treeSha,truncated:true,tree:[]}));reject(e=>e.source.gitReadback.taskBranch='seo/other');
reject(e=>e.source.candidateBytes+='anything');reject(e=>{e.source.resources.rawResponse.structuredContent.content+='not actual';e.source.resources.rawResponse.structuredContent.sha=blob(e.source.resources.rawResponse.structuredContent.content);});reject(e=>{e.task.rawResponse.structuredContent.history[1].detail='Never '+e.task.rawResponse.structuredContent.history[1].detail;refresh(e.task);});reject(e=>{e.build.files[122].path='assets/invented';});reject(e=>e.build.pages[3].afterSha=hash('changed'));
reject(e=>e.build.pages[8].afterHtml=e.build.pages[8].afterHtml.replace('index,follow','noindex,follow'));reject(e=>e.build.afterSitemap=e.build.afterSitemap+'x');reject(e=>{delete e.build.pages[8].beforeHtml;});reject(e=>{e.build.pages[8].beforeHtml+='changed';e.build.pages[8].beforeSha=hash(e.build.pages[8].beforeHtml);});reject(e=>{e.build.beforeReport=e.build.afterReport='[]';});reject(e=>{e.build.candidateBuild.rawResponse.exit_code=1;});reject(e=>{e.build.candidateBuild.request.cmd='npm run build';});reject(e=>{e.build.candidateBuild.request.workdir='/tmp/other';});reject(e=>{e.publicArtifacts[0].rawHtml=e.publicArtifacts[0].rawHtml.replace('<title>Fixture','<title>Unrelated');e.publicArtifacts[0].rawSha=hash(e.publicArtifacts[0].rawHtml);});
reject(e=>{e.publicArtifacts[1].rawHtml=e.publicArtifacts[1].rawHtml.replace('content="index,follow"','content="noindex"');e.publicArtifacts[1].rawSha=hash(e.publicArtifacts[1].rawHtml);});
reject(e=>e.publicArtifacts[0].xRobots='noindex');reject(e=>{const p=e.publicArtifacts[0];p.rawHtml=p.rawHtml.replace('</head>','<meta name="googlebot-news" content="noindex"></head>');p.rawSha=hash(p.rawHtml);});reject(e=>{const p=e.publicArtifacts[0];p.rawHtml=p.rawHtml.replace('</head>','<meta http-equiv="X-Robots-Tag" content="noindex"></head>');p.rawSha=hash(p.rawHtml);});reject(e=>e.primarySource.firstSection='第二夜');
reject(e=>e.task.receivedAt=dt(-900001));reject(e=>e.task.rawResponse.content[0].text='{}');
const consistentCrawlerMutation=(e,meta)=>{
 const p=e.build.pages[0],pub=e.publicArtifacts[0],file=e.build.files.find(f=>f.path==='people/rui/index.html');
 p.beforeHtml=p.beforeHtml.replace('</head>',meta+'</head>');p.afterHtml=p.afterHtml.replace('</head>',meta+'</head>');
 pub.rawHtml=p.beforeHtml;pub.rawSha=p.beforeSha=hash(p.beforeHtml);p.afterSha=hash(p.afterHtml);
 file.beforeSha=p.beforeSha;file.afterSha=p.afterSha;
 for(const [receipt,k] of [[e.build.beforeChecksums,'beforeSha'],[e.build.afterChecksums,'afterSha']])receipt.rawResponse.output=e.build.files.map(f=>f[k]+'  ./'+f.path).join('\n')+'\n';
};
for(const meta of ['<meta name="googlebot-news" content="noindex">','<meta http-equiv="X-Robots-Tag" content="noindex">','<meta name="unknowncrawler" content="none">']){
 const e=structuredClone(evidence);consistentCrawlerMutation(e,meta);const q=pre(e);assert.equal(q.state,'blocked');assert.match(q.reason,/actual full DOM canonical and indexing unchanged/);
}
const current={...task,revision:3,updatedAt:dt(-3500),recoveryRequired:false,executionClaim:{actor:'new-worker',runId:'new-run-01',claimedAt:dt(-3500),heartbeatAt:dt(-3500),expiresAt:dt(120*60000-3500)},history:[...task.history,{event:'worker_reclaimed',actor:'new-worker',at:dt(-3500),detail:'Reclaimed stale/unleased in_progress work with run new-run-01; previous claim old-run-01. '}]};
evidence.claim=raw({id:taskId,expectedRevision:2,actor:'new-worker',runId:'new-run-01',leaseMinutes:120},current,-3000);
const baseObserved={note:'synthetic',noPriorDenialOrUncertainWrite:true},startedObs={...baseObserved,baseSha:B,paths:[P],transport:'prepared',verifiedCandidateBlobSha:blob(cand)};
const input={evidence,task:current,claimRunId:'new-run-01',stage:'started',observed:startedObs};
const start=stage(input);assert.equal(start.gitOperationCheckpoint.phase,'started');assert.ok(start.gitOperationCheckpoint.detail.includes('unstarted technical reclaim'));
assert.throws(()=>stage({...input,observed:{...startedObs,authorizedFreshDirectTask:true}}));
assert.throws(()=>stage({...input,claimRunId:'old-run-01'}));
assert.throws(()=>stage({...input,stage:'handoff_intent'}));
const tampered=structuredClone(evidence);tampered.claim.rawResponse.structuredContent.targetUrls=[T[0]];refresh(tampered.claim);
assert.throws(()=>stage({...input,evidence:tampered}));const wrongHistory=structuredClone(evidence);wrongHistory.claim.rawResponse.structuredContent.history[2].detail='Never reclaimed new-run-01 old-run-01';refresh(wrongHistory.claim);assert.throws(()=>stage({...input,evidence:wrongHistory}));
const sleep=ms=>Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,ms);
function applied(before,request){
 sleep(3);const at=new Date().toISOString(),ttl=Date.parse(before.executionClaim.expiresAt)-Date.parse(before.executionClaim.heartbeatAt);
 const after={...before,revision:before.revision+1,updatedAt:at,gitOperationCheckpoint:request.gitOperationCheckpoint,executionClaim:{...before.executionClaim,heartbeatAt:at,expiresAt:new Date(Date.parse(at)+ttl).toISOString()}};
 return {after,receipt:{request,rawResponse:{isError:false,structuredContent:after,content:[{type:'text',text:JSON.stringify(after)}]},receivedAt:at}};
}
const a=applied(current,start),head='4'.repeat(40),merge='5'.repeat(40);
const intentObs={...baseObserved,verifiedHeadSha:head,verifiedParentSha:B,verifiedChangedPaths:[P],verifiedCompleteTreeAndBlobs:true,verifiedCandidateBlobSha:blob(cand)};
const proof1={stage:'started',observed:startedObs,receipt:a.receipt};
const intentInput={...input,task:a.after,stage:'handoff_intent',observed:intentObs,stageProofs:[proof1]};
const intent=stage(intentInput);assert.equal(intent.gitOperationCheckpoint.phase,'handoff_intent');
const b=applied(a.after,intent),proof2={stage:'handoff_intent',observed:intentObs,receipt:b.receipt};
const finalObs={...baseObserved,pr:{merged:true,state:'closed',number:1,html_url:'https://github.com/'+R+'/pull/1',head:{sha:head,ref:'seo/'+taskId,repo:{full_name:R}},base:{repo:{full_name:R},ref:'main'},merge_commit_sha:merge,merged_at:new Date().toISOString()},verifiedDefaultBranch:'main',verifiedBaseBeforeMerge:B,verifiedMainContainsMergeSha:merge,verifiedMergedFileBytes:true,verifiedRequiredChecksAndReleaseConditions:true,verifiedMergedCandidateBlobSha:blob(cand)};
const finalInput={...input,task:b.after,stage:'handed_off',observed:finalObs,stageProofs:[proof1,proof2]};
const final=stage(finalInput);assert.equal(final.status,'completed');assert.equal(final.resultCommitSha,merge);assert.equal(final.deliveryHandoff.state,'merged');
const badProof=structuredClone(proof1);badProof.receipt.rawResponse.structuredContent.executionClaim.expiresAt=dt(99999999);refresh(badProof.receipt);
assert.throws(()=>stage({...intentInput,stageProofs:[badProof]}));assert.throws(()=>stage({...finalInput,stageProofs:[proof2,proof1]}));assert.throws(()=>stage({...finalInput,observed:{...finalObs,verifiedMergedCandidateBlobSha:'6'.repeat(40)}}));
console.log('Unstarted technical reclaim synthetic proof and fail-closed tests passed; no live operations.');
