import assert from 'node:assert/strict';
import {completeDescendantPaths,descendantScopeUnchanged,descendantPrScope,descendantCandidate,bindDescendantObservation,witnessedDescendantPublication,exactImprovHistoricalCandidate,improvRowsDigest,improvHistoricalRowProof,descendantInstant,descendantIntroduction,descendantIntroductionCommit,DESCENDANT_INTRO_TITLE,type DescendantObservation} from '../packages/commands/src/seo-descendant-publication.js';
// Exact earlier actual Task identity/receipt, not a live authorization.
// Synthetic observations below exercise the pure binding only.
const old:any={
  "id": "seo-miai-improv-day-archive-decision-20261215",
  "siteId": "miai-no-atode",
  "repo": "nomuonji/miai-no-atode",
  "status": "completed",
  "resultCommitSha": "f9128e43ed376be58caa8b18fbe04fe25eca710e",
  "completedAt": "2026-12-15T14:43:51.232Z",
  "articleIds": [],
  "targetUrls": [
    "https://miai.antonbase.com/deai-wa-saiaku/improv-day/"
  ],
  "acceptanceChecks": [
    {
      "url": "https://miai.antonbase.com/deai-wa-saiaku/improv-day/",
      "internalLinks": [],
      "containsText": "2026年12月1日"
    }
  ],
  "history": [
    {
      "at": "2026-12-15T14:40:47.374Z",
      "detail": "Evidence-backed SEO task recorded in Sites Operator for later implementation; no GitHub Issue required.",
      "actor": "chatgpt_owner_directed_planner",
      "event": "ready"
    },
    {
      "detail": "Claimed execution with ephemeral run my46-miai-improv-day-20261215; lease expires 2026-12-15T15:12:18.573Z.",
      "event": "worker_claimed",
      "actor": "chatgpt_seo_worker",
      "at": "2026-12-15T14:42:18.573Z"
    },
    {
      "detail": "Prepared exact base 8104cd326936e6f69fb6080a09858fcd08eb73f4; one existing data record.",
      "actor": "chatgpt_seo_worker",
      "event": "git_operation_started",
      "at": "2026-12-15T14:42:21.528Z"
    },
    {
      "detail": "af78c3bf2c32088673aff63ad5e417f41360c5ef verified exact scope and source.",
      "event": "git_handoff_intent",
      "actor": "chatgpt_seo_worker",
      "at": "2026-12-15T14:42:33.516Z"
    },
    {
      "actor": "chatgpt_seo_worker",
      "event": "delivery_push_pending",
      "detail": "af78c3bf2c32088673aff63ad5e417f41360c5ef central build and delivery requested.",
      "at": "2026-12-15T14:42:38.971Z"
    },
    {
      "at": "2026-12-15T14:43:09.363Z",
      "actor": "seo_delivery_controller",
      "event": "delivery_push_reconciled",
      "detail": "Exact remote HEAD matched write-ahead checkpoint; promoted push_pending -> branch_ready for seo/seo-miai-improv-day-archive-decision-20261215@af78c3bf2c32088673aff63ad5e417f41360c5ef."
    },
    {
      "actor": "seo_delivery_controller",
      "event": "delivery_pr_opened",
      "detail": "PR #41 opened for seo/seo-miai-improv-day-archive-decision-20261215 -> main; central delivery will verify exact Git ref and mergeability without peripheral Actions.",
      "at": "2026-12-15T14:43:12.854Z"
    },
    {
      "event": "central_ci_passed",
      "actor": "seo_delivery_controller",
      "at": "2026-12-15T14:43:44.178Z",
      "detail": "head=af78c3bf2c32088673aff63ad5e417f41360c5ef;urls=https://miai.antonbase.com/deai-wa-saiaku/improv-day/;acceptanceSha256=75a5932b40bf5fd21707e1b47f722bd87351ae6ba5aa209146c9fdd95feff06d;Central CI passed at exact af78c3bf2c32088673aff63ad5e417f41360c5ef: approved Astro build and 1 generated target checks (HTML/canonical and 0 sitemap XML)."
    },
    {
      "at": "2026-12-15T14:43:51.232Z",
      "detail": "PR #41 merged; default-branch resultCommitSha=f9128e43ed376be58caa8b18fbe04fe25eca710e. Task completed automatically by central delivery controller.",
      "event": "delivery_merged",
      "actor": "seo_delivery_controller"
    }
  ],
  "executionClaim": null,
  "gitOperationCheckpoint": {
    "phase": "handed_off",
    "headSha": "af78c3bf2c32088673aff63ad5e417f41360c5ef",
    "updatedAt": "2026-12-15T14:42:36.172Z",
    "paths": [
      "src/data/worstEncounters.json"
    ],
    "transport": "prepared",
    "branch": "seo/seo-miai-improv-day-archive-decision-20261215",
    "detail": "Verified exact one-parent commit, single path, final JSON readback and source-level checks.",
    "runId": "my46-miai-improv-day-20261215",
    "baseSha": "8104cd326936e6f69fb6080a09858fcd08eb73f4"
  },
  "deliveryHandoff": {
    "baseSha": "8104cd326936e6f69fb6080a09858fcd08eb73f4",
    "prNumber": 41,
    "prUrl": "https://github.com/nomuonji/miai-no-atode/pull/41",
    "lastError": "",
    "updatedAt": "2026-12-15T14:43:51.232Z",
    "handedOffAt": "2026-12-15T14:43:08.515Z",
    "branch": "seo/seo-miai-improv-day-archive-decision-20261215",
    "validationSummary": "Action-Ref-Handoff: v1\nOne existing worstEncounters.json record improv-day only, exact parent, changed path, blob and final full source readback. Fictional invisible-object scene differentiated from other improv entry; no dating guarantee. Primary source https://setagaya-pt.jp/programs/36575/ confirms Dec 1 archive, time, age rules, 1000 yen, indoor shoes, stairs and recording restriction; next session unknown. Existing record keys, other records, URL, top-level date and source URL preserved. Record minimums and changed-row pairwise 4-gram similarity checked, no duplicate; inspected existing validator, not native run. Final representative Clef valueRisk .1369 claimRisk .0623, estimated 2.27339 Neurons; advisory. Exact central build/render and public verification pending.",
    "state": "merged",
    "headSha": "af78c3bf2c32088673aff63ad5e417f41360c5ef"
  },
  "deploymentVerification": {
    "checkedAt": "2026-12-15T15:57:52.324Z",
    "detail": "public HTTP/body/canonical passed for 1 HTML target(s); 0 sitemap XML target(s) checked; explicit text/link acceptance checked; deployment=9c0dae04251a129ad3e04ebff9204403ccbc9cdb",
    "status": "verified",
    "deployedCommitSha": "9c0dae04251a129ad3e04ebff9204403ccbc9cdb",
    "productionUrl": "https://miai.antonbase.com/"
  },
  "revision": 10,
  "updatedAt": "2026-12-15T15:57:52.557Z",
  "executionSummary": "Action-Ref-Handoff: v1\nOne existing worstEncounters.json record improv-day only, exact parent, changed path, blob and final full source readback. Fictional invisible-object scene differentiated from other improv entry; no dating guarantee. Primary source https://setagaya-pt.jp/programs/36575/ confirms Dec 1 archive, time, age rules, 1000 yen, indoor shoes, stairs and recording restriction; next session unknown. Existing record keys, other records, URL, top-level date and source URL preserved. Record minimums and changed-row pairwise 4-gram similarity checked, no duplicate; inspected existing validator, not native run. Final representative Clef valueRisk .1369 claimRisk .0623, estimated 2.27339 Neurons; advisory. Exact central build/render and public verification pending.\nCentral delivery verified remote branch seo/seo-miai-improv-day-archive-decision-20261215@af78c3bf2c32088673aff63ad5e417f41360c5ef exactly matches the pre-push checkpoint and promoted push_pending to branch_ready.\nCentral delivery merged PR #41 to main/default branch at f9128e43ed376be58caa8b18fbe04fe25eca710e. Production verification remains pending.",
  "gitOperationCheckpointRequired": true
};
const row={
  "id": "improv-day",
  "category": "embarrassment",
  "label": "台本がない",
  "firstLine": "「私たち、今どこにいる設定ですか？」",
  "title": "初対面で、何も決まっていない芝居を始める。",
  "situation": "架空の遭遇シーン：相手が見えない荷物を手渡し、自分は何を受け取った設定なのか分からない。軽く扱えば相手の重そうな動きと食い違う。台本のない劇づくりでは、言葉だけでなく相手の動きから場面を一緒に決めることになる。",
  "bad": "自己紹介で自分の印象を整える前に、相手の提案にどう反応するかが見えてしまう。",
  "turn": "後で「あれは何を渡したつもりだったんですか」と場面を振り返る余地はあるが、仲が深まる保証はない。",
  "realWorld": "世田谷パブリックシアターの市民参加演劇ワークショップ。2026年12月1日回は受付終了。",
  "entry": "次回は劇場のワークショップ一覧で対象年齢と募集状況を確認する。過去回の費用・条件を次回にも適用できるとは限らない。室内履きと飲み物が必要だった。階段利用が難しい場合は事前相談。",
  "limit": "参加者による写真・動画・録音は禁止されていた。成人限定の婚活イベントではないため、演劇体験を目的として参加し、他の参加者の意思と境界線を尊重する。",
  "source": {
    "name": "世田谷パブリックシアター・デイインザシアター",
    "url": "https://setagaya-pt.jp/programs/36575/",
    "kind": "事例・検索の入口"
  },
  "area": "東京",
  "location": "東京都世田谷区",
  "evidence": "2026年12月1日回は19時から21時、参加費は1人1000円。小学生以上は一人で参加でき、未就学児は保護者と参加する形式だった。",
  "checkedAt": "2026-12-15",
  "mode": "現地参加",
  "availability": "2026年12月1日回は受付終了・次回は要確認"
};
const blobs=["57e80d237e499f8f60f726a802a5a96db4c79cb2","23418a549338b9a12c2515d654ce805811c27f54","800b534a0154ec3885f247a57e0c34fb3a9282e4"];
const now=Date.parse('2026-12-30T09:10:00.000Z');
const result=old.resultCommitSha,observed='979e725714a5179a6b6068b6f2f28ddfac103a0e';
const relation={status:'ahead',ahead_by:3,behind_by:0,total_commits:3,base_commit:{sha:result},merge_base_commit:{sha:result},commits:[{sha:'d'.repeat(40)},{sha:'e'.repeat(40)},{sha:observed}],files:[{filename:'src/content/blog/other.md',status:'modified',sha:'a'.repeat(40)}]};
assert.deepEqual(completeDescendantPaths(relation,result,observed),['src/content/blog/other.md']);
assert.equal(descendantScopeUnchanged(old.gitOperationCheckpoint.paths,completeDescendantPaths(relation,result,observed)),true);
for(const x of [
 {...relation,status:'diverged'}, {...relation,behind_by:1}, {...relation,ahead_by:0},
 {...relation,base_commit:{sha:'a'.repeat(40)}}, {...relation,merge_base_commit:{sha:'b'.repeat(40)}},
 {...relation,commits:[{sha:'c'.repeat(40)}]}, {...relation,commits:[]}, {...relation,commits:[{sha:observed}]},
 {...relation,total_commits:4}, {...relation,total_commits:undefined}, {...relation,commits:[{sha:'bad'},relation.commits[1],relation.commits[2]]},
 {...relation,commits:[relation.commits[0],relation.commits[0],relation.commits[2]]},
 {...relation,ahead_by:250,total_commits:250,commits:Array.from({length:250},(_,i)=>({sha:i===249?observed:i.toString(16).padStart(40,'0')}))}, {...relation,files:undefined},
 {...relation,files:[{filename:'x',status:'renamed',sha:'a'.repeat(40),previous_filename:'src/data/worstEncounters.json'}]},
 {...relation,files:[{filename:'x',status:'modified'}]},{...relation,files:[{filename:'x',status:'modified',sha:'invalid'}]},
 {...relation,files:[{filename:'../x',status:'modified'}]},
 {...relation,files:[{filename:'x',status:'modified'},{filename:'x',status:'added'}]},
 {...relation,files:Array.from({length:300},(_,i)=>({filename:'x'+i,status:'modified'}))}
])assert.equal(completeDescendantPaths(x,result,observed),null);
for(const paths of [['src/data/worstEncounters.json'],['src/data'],['src/data/worstEncounters.json/child']])
 assert.equal(descendantScopeUnchanged(old.gitOperationCheckpoint.paths,paths),false);
assert.equal(descendantScopeUnchanged([],['other']),false);
assert.equal(descendantScopeUnchanged(old.gitOperationCheckpoint.paths,null),false);
const cp=old.gitOperationCheckpoint,h=old.deliveryHandoff;
const pr={number:41,state:'closed',merged:true,draft:false,html_url:h.prUrl,head:{sha:cp.headSha,ref:cp.branch,repo:{full_name:old.repo}},base:{sha:cp.baseSha,ref:'main',repo:{full_name:old.repo}},merge_commit_sha:result,merged_at:'2026-12-15T14:43:47Z',changed_files:1};
const files=[{filename:cp.paths[0],status:'modified',sha:'a'.repeat(40)}];
assert.equal(descendantPrScope(old,pr,files,'main'),true);
for(const p of [{...pr,merged:false},{...pr,merge_commit_sha:'a'.repeat(40)},{...pr,base:{...pr.base,ref:'other'}},{...pr,head:{...pr.head,sha:'b'.repeat(40)}},{...pr,changed_files:2}])
 assert.equal(descendantPrScope(old,p,files,'main'),false);
assert.equal(descendantPrScope(old,pr,[{filename:'other',status:'modified',sha:'a'.repeat(40)}],'main'),false);
assert.equal(descendantPrScope(old,pr,[{filename:cp.paths[0],status:'modified'}],'main'),false);
assert.equal(descendantPrScope(old,pr,[{filename:cp.paths[0],status:'renamed'}],'main'),false);
assert.equal(descendantCandidate(old,'https://miai.antonbase.com/'),true);
assert.equal(descendantCandidate({...old,deploymentVerification:{...old.deploymentVerification,productionUrl:'https://miai.antonbase.com:8443/'},targetUrls:['https://miai.antonbase.com:8443/deai-wa-saiaku/improv-day/'],acceptanceChecks:[{...old.acceptanceChecks[0],url:'https://miai.antonbase.com:8443/deai-wa-saiaku/improv-day/'}]},'https://miai.antonbase.com:8443/'),false);
assert.equal(exactImprovHistoricalCandidate(old),true);
assert.equal(exactImprovHistoricalCandidate({...old,revision:11}),false);
assert.equal(exactImprovHistoricalCandidate({...old,executionSummary:old.executionSummary+' changed'}),false);
assert.equal(improvRowsDigest([row,row,row],blobs)?.length,64);
assert.equal(improvRowsDigest([row,{...row,turn:'changed'},row],blobs),null);
assert.equal(improvRowsDigest([row,row,row],[blobs[0],blobs[1],'a'.repeat(40)]),null);
assert.equal(improvHistoricalRowProof([{}, {}, {}]),null);
const sourceDigest=improvRowsDigest([row,row,row],blobs)!;
const history:DescendantObservation={version:1,mode:'historical_ownership_only',observedAt:'2026-12-30T09:05:00.000Z',observedDeploymentSha:observed,pagesDeploymentId:'68863dc5-6064-4d77-a27b-d73a516ba1bc',deployedAt:'2026-12-28T12:28:29.532664Z',sourceScope:'improv_day_row',sourceDigest};
const historicProof=bindDescendantObservation(old,history,now)!;assert.ok(historicProof);
const historical={...old,deploymentVerification:{...old.deploymentVerification,descendantPublicationBinding:historicProof}};
assert.equal(witnessedDescendantPublication(historical,now),true);
assert.equal(historical.deploymentVerification.checkedAt,old.deploymentVerification.checkedAt);
assert.equal(historical.deploymentVerification.deployedCommitSha,old.deploymentVerification.deployedCommitSha);
const {gitOperationCheckpointRequired:_omitted,...projection}=historical;
assert.equal(witnessedDescendantPublication(projection,now),true);
for(const mutated of [
 {...historical,id:'other'}, {...historical,siteId:'other'}, {...historical,status:'in_progress'}, {...historical,executionClaim:{actor:'other'}},
 {...historical,targetUrls:[...historical.targetUrls,'https://miai.antonbase.com/other/']},
 {...historical,acceptanceChecks:[{...historical.acceptanceChecks[0],containsText:'changed'}]},
 {...historical,gitOperationCheckpoint:{...cp,paths:['other']}},
 {...historical,history:[...historical.history,{event:'authorization_denied',actor:'other',detail:'refused',at:'2026-12-15T16:00:00.000Z'}]},
 {...historical,history:[...historical.history,{event:'unknown',actor:'other',detail:'unknown',at:'2026-12-15T16:00:00.000Z'}]},
 {...historical,deploymentVerification:{...historical.deploymentVerification,checkedAt:'2026-12-30T09:05:00.000Z'}},
 {...historical,deploymentVerification:{...historical.deploymentVerification,descendantPublicationBinding:{...historicProof,scopeDigest:'0'.repeat(64)}}}
])assert.equal(witnessedDescendantPublication(mutated,now),false);
for(const obs of [
 {...history,observedAt:'2026-12-30T10:00:00.000Z'}, {...history,deployedAt:'2026-02-30T00:00:00Z'},
 {...history,observedDeploymentSha:'a'.repeat(40)}, {...history,sourceScope:'unchanged_paths'}, {...history,deployedAt:'2026-12-30T09:05:00.000999Z'}
])assert.equal(bindDescendantObservation(old,obs as any,now),null);
assert.equal(Number.isFinite(descendantInstant('2026-02-30T00:00:00Z')),false);
const normal={...old,id:'generic-task',gitOperationCheckpoint:{...cp,branch:'seo/generic-task'},deliveryHandoff:{...h,branch:'seo/generic-task'},
 deploymentVerification:{...old.deploymentVerification,deployedCommitSha:observed,checkedAt:'2026-12-30T09:05:00.000Z',detail:'public acceptance passed; deployment='+observed}};
const normalObs:DescendantObservation={...history,mode:'release_verified',sourceScope:'unchanged_paths'};
const normalProof=bindDescendantObservation(normal,normalObs,now)!;assert.ok(normalProof);
assert.equal(witnessedDescendantPublication({...normal,deploymentVerification:{...normal.deploymentVerification,descendantPublicationBinding:normalProof}},now),true);
assert.equal(bindDescendantObservation(normal,history,now),null);
assert.equal(bindDescendantObservation({...normal,deploymentVerification:{...normal.deploymentVerification,deployedCommitSha:result}},normalObs,now),null);

// Metadata key order must not alter a receipt. Array order remains bound.
const reorder=(v:any):any=>Array.isArray(v)?v.map(reorder):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).reverse().map(k=>[k,reorder(v[k])])):v;
assert.equal(witnessedDescendantPublication(reorder(historical),now),true);
assert.equal(witnessedDescendantPublication({...historical,history:[...historical.history].reverse()},now),false);

import { sameDescendantPagesDeployment } from './seo-publication-evidence.js';
const project={name:'miai-no-atode',domains:['miai.antonbase.com'],source:{type:'github',config:{owner:'nomuonji',repo_name:'miai-no-atode'}},production_branch:'main',canonical_deployment:{id:history.pagesDeploymentId,environment:'production',latest_stage:{name:'deploy',status:'success',ended_on:history.deployedAt},deployment_trigger:{type:'github:push',metadata:{commit_hash:observed,branch:'main',commit_dirty:false}}}};
const provider={sha:observed,at:history.deployedAt,pagesProjectName:project.name,pagesBranch:'main',pagesDeploymentId:history.pagesDeploymentId,pagesCompletedAt:history.deployedAt};
assert.equal(sameDescendantPagesDeployment(project,old.repo,'https://miai.antonbase.com/',provider),true);
for(const x of [{...project,name:'wrong'},{...project,domains:['wrong.example']},{...project,production_branch:'other'},{...project,canonical_deployment:{...project.canonical_deployment,id:'00000000-0000-0000-0000-000000000000'}},{...project,canonical_deployment:{...project.canonical_deployment,latest_stage:{name:'deploy',status:'success'}}},{...project,canonical_deployment:{...project.canonical_deployment,latest_stage:{name:'deploy',status:'failed',ended_on:history.deployedAt}}}])
 assert.equal(sameDescendantPagesDeployment(x,old.repo,'https://miai.antonbase.com/',provider),false);

const after='a'.repeat(40),before='b'.repeat(40);
const event={ref:'refs/heads/main',repository:{full_name:'nomuonji/keywords'},before,after,head_commit:{id:after,message:DESCENDANT_INTRO_TITLE}};
const hint=descendantIntroduction(event)!;assert.deepEqual(hint,{sha:after,before});
assert.equal(descendantIntroduction({...event,ref:'refs/heads/other'}),null);
const changedFiles=[
 ['packages/commands/src/seo-descendant-publication.ts','added'],['scripts/seo-descendant-publication-smoke.ts','added'],
 ['packages/commands/src/remote-site-operations.ts','modified'],['packages/commands/src/editorial-site-worklist.ts','modified'],['packages/db/src/site-operations-schema.ts','modified'],['scripts/seo-publication-evidence.ts','modified'],['scripts/seo-publication-verifier.ts','modified'],['scripts/seo-delivery-controller.ts','modified'],['package.json','modified']
].map(([filename,status])=>({filename,status,sha:'c'.repeat(40)}));
const metadata={sha:after,parents:[{sha:before}],files:changedFiles};
assert.equal(descendantIntroductionCommit(hint,metadata),true);
assert.equal(descendantIntroductionCommit(hint,{...metadata,files:changedFiles.slice(1)}),false);
assert.equal(descendantIntroductionCommit(hint,{...metadata,parents:[{sha:before},{sha:after}]}),false);

import { seoTaskUpdate } from '../packages/commands/src/remote-site-operations.js';
// Both invalid requests fail parsing before the existing Firestore read.
await assert.rejects(()=>seoTaskUpdate({id:old.id,expectedRevision:10,descendantPublicationBinding:historicProof}),/unrecognized/i);
await assert.rejects(()=>seoTaskUpdate({id:old.id,expectedRevision:10,deploymentVerification:{status:'verified',descendantPublicationBinding:historicProof}}),/unrecognized/i);

import {field,EDITORIAL_OWNERSHIP_SCOPE_TASK_PROJECTION} from '../packages/db/src/firestore.js';
import {canonicalKey} from '../packages/commands/src/editorial-public-triage.js';
import {siteEditorialWorklist} from '../packages/commands/src/editorial-site-worklist.js';
const origin='https://miai.antonbase.com/',url=old.targetUrls[0],key=canonicalKey(url);
const seenAt='2026-12-29T00:16:04.777Z',capture='2026-12-29T00:17:00.000Z',scopeTime='2026-12-30T09:10:00.000Z',score='1'.repeat(64);
const raw:any={status:'sampled',inventoryCount:1,capturedAt:capture,queue:[{url,observedAt:seenAt,excerptSha:score,valueRisk:.5619,claimRisk:.1634}],visits:[{key,at:seenAt,scoredAt:seenAt,fullSha:score,excerptSha:score,valueRisk:.5619,claimRisk:.1634,scoreRubricVersion:'reader-value-v3',routingObservation:{inventorySeenAt:capture}}],queueRouting:{policyVersion:'clef-repair-v1',rubricVersion:'reader-value-v3',capturedAt:capture,inventoryComplete:true,heldLookupComplete:false,releaseLookupComplete:false,unscoredInInventory:0,heldInScope:0,heldScoreKeys:[],manualHoldKeys:[]}};
async function scoped(t:any,injectRawId=false){
 const fields=Object.fromEntries(EDITORIAL_OWNERSHIP_SCOPE_TASK_PROJECTION.map(k=>[k,field(t[k])]));
 if(injectRawId)fields.id=field(old.id);
 const name='projects/p/databases/(default)/documents/seoTasks/'+old.id;
 return siteEditorialWorklist(old.siteId,origin,raw,async()=>[{document:{name,fields},readTime:scopeTime}],now,old.repo,async()=>null,names=>names.every(n=>n===name));
}
const a:any=await scoped(old),b:any=await scoped(historical),bad:any=await scoped(historical,true);
assert.equal(a.taskOwnershipSnapshot?.rows[0]?.priorOperationUnresolved,true);
assert.equal(b.taskOwnershipSnapshot?.rows[0]?.priorOperationUnresolved,false);
assert.equal(b.taskOwnershipSnapshot?.rows[0]?.protectedScope,false);
assert.notEqual(bad.taskOwnershipSnapshot?.rows[0]?.priorOperationUnresolved,false);
assert.equal(a.activeReviewQueue.length,b.activeReviewQueue.length);
console.log('Verified descendant ownership receipt regression passed.');

// Exact old 20-URL Task scope from the reviewed case; this private-data-free
// fixture intentionally omits the producer's evidence lines. The actual
// pre-image additionally requires the independently observed full hash.
import {descendantDigest,JOBWORLD_NO_EDIT_ID,JOBWORLD_NO_EDIT_SHA,JOBWORLD_NO_EDIT_DEPLOYMENT,JOBWORLD_NO_EDIT_DEPLOYED_AT,JOBWORLD_NO_EDIT_INTRO_TITLE,exactJobWorldNoEditCandidate,bindJobWorldNoEditObservation,witnessedJobWorldNoEdit,exactJobWorldNoEditOwnershipRow,noEditIntroduction,noEditIntroductionCommit,type NoEditObservation} from '../packages/commands/src/seo-descendant-publication.js';
import {editorialMixedTaskEvidence,readEditorialCohort,editorialCohortQuery,createEditorialCohortReadBudget} from '../packages/commands/src/editorial-site-worklist.js';
import {EDITORIAL_SCOPE_TASK_PROJECTION} from '../packages/db/src/firestore.js';
import {ownedScope} from '../packages/commands/src/editorial-resume-evidence.js';
import {completedInstant} from '../packages/commands/src/seo-miai-merged-recovery.js';
const auditScope:any={
  "id": "my46-pubverify-job-world-20261230",
  "siteId": "wiki-job-world",
  "repo": "nomuonji/job-world",
  "status": "completed",
  "resultCommitSha": "9515b7afbf87cb4abc020d8999ad2352bd6e564a",
  "completedAt": "2026-12-30T10:40:51.041Z",
  "articleIds": [],
  "targetUrls": [
    "https://job.antonbase.com/jobs/hair-stylist",
    "https://job.antonbase.com/jobs/career-counselor",
    "https://job.antonbase.com/jobs/harbor-pilot",
    "https://job.antonbase.com/jobs/manga-assistant",
    "https://job.antonbase.com/jobs/kimono-dresser",
    "https://job.antonbase.com/jobs/perfumer",
    "https://job.antonbase.com/jobs/nail-artist",
    "https://job.antonbase.com/jobs/tattoo-artist",
    "https://job.antonbase.com/jobs/taxonomist",
    "https://job.antonbase.com/jobs/data-center-technician",
    "https://job.antonbase.com/jobs/jockey",
    "https://job.antonbase.com/jobs/bread-baker",
    "https://job.antonbase.com/jobs/golf-greenkeeper",
    "https://job.antonbase.com/jobs/mushroom-forager",
    "https://job.antonbase.com/jobs/cheese-maker",
    "https://job.antonbase.com/jobs/fossil-preparator",
    "https://job.antonbase.com/jobs/cultural-property-restorer",
    "https://job.antonbase.com/jobs/tea-master",
    "https://job.antonbase.com/jobs/document-conservator",
    "https://job.antonbase.com/jobs/pearl-culturist"
  ],
  "acceptanceChecks": [],
  "history": [
    {
      "actor": "my46-recovery",
      "event": "ready",
      "detail": "Evidence-backed SEO task recorded in Sites Operator for later implementation; no GitHub Issue required.",
      "at": "2026-12-30T10:40:42.668Z"
    },
    {
      "actor": "my46-recovery",
      "event": "worker_claimed",
      "detail": "Claimed execution with ephemeral run my46-jobworld-verify-20261230T1035Z; lease expires 2026-12-30T11:10:47.813Z.",
      "at": "2026-12-30T10:40:47.813Z"
    },
    {
      "actor": "my46-recovery",
      "event": "post_publication_verification_completed",
      "detail": "MY-46 JobWorld 公開後検証。実 PR/merge、本番成功、対象レコードと全文 SHA を照合。Git 変更なし。",
      "at": "2026-12-30T10:40:51.041Z"
    }
  ],
  "executionClaim": null,
  "gitOperationCheckpoint": null,
  "deliveryHandoff": {
    "updatedAt": null,
    "prUrl": null,
    "branch": null,
    "handedOffAt": null,
    "prNumber": null,
    "validationSummary": "",
    "baseSha": null,
    "state": "none",
    "headSha": null,
    "lastError": ""
  },
  "deploymentVerification": {
    "detail": "Cloudflare Pages 693615cb-ca32-4551-9c57-33c200261997 success; main 9515b7afbf87cb4abc020d8999ad2352bd6e564a。20 URL の HTTP/canonical/robots/全文 SHA とスコア記録を照合。PR 時点と本番の対象 JSON レコード一致。Git 変更なし。",
    "status": "verified",
    "checkedAt": "2026-12-30T10:40:49.661Z",
    "productionUrl": "https://job.antonbase.com/",
    "deployedCommitSha": "9515b7afbf87cb4abc020d8999ad2352bd6e564a"
  }
};
const auditedScopeSha='6cd321f06166b3755c06bba51c6318607721f642e6589ccdf796e9e3d3d28c87';
assert.equal(descendantDigest(auditScope),auditedScopeSha);
const auditNow=Date.parse('2026-12-30T10:55:00.000Z'),auditRead='2026-12-30T10:50:00.000Z';
const auditObservation:NoEditObservation={version:1,mode:'reviewed_no_edit_ownership',observedAt:'2026-12-30T10:45:00.000Z',
 observedDeploymentSha:JOBWORLD_NO_EDIT_SHA,pagesDeploymentId:JOBWORLD_NO_EDIT_DEPLOYMENT,deployedAt:JOBWORLD_NO_EDIT_DEPLOYED_AT,
 defaultBranch:'main',defaultHeadSha:JOBWORLD_NO_EDIT_SHA};
const auditProof={...auditObservation,scopeDigest:descendantDigest({taskScopeSha:auditedScopeSha,observation:auditObservation})};
const auditFixture={...auditScope,revision:3,updatedAt:auditScope.completedAt,createdAt:auditScope.history[0].at,
 taskType:'technical',createdBy:'my46-recovery',dedupeKey:'my46-published-verification:job-world:20261230',evaluation:null,
 gitOperationCheckpointRequired:true,evidence:['not the protected actual evidence']};
assert.equal(exactJobWorldNoEditCandidate(auditFixture),false); // no caller-created provenance
assert.equal(bindJobWorldNoEditObservation({...auditFixture,revision:4},auditObservation,auditNow),null);
const audited={...auditScope,deploymentVerification:{...auditScope.deploymentVerification,noEditPublicationBinding:auditProof}};
assert.deepEqual(witnessedJobWorldNoEdit(audited,auditNow),auditProof);
assert.equal(witnessedJobWorldNoEdit(auditScope,auditNow),null);
for(const name of ['articleIds','acceptanceChecks','executionClaim','gitOperationCheckpoint','deliveryHandoff','history','completedAt','resultCommitSha']){
 const rawMissing={...audited};delete rawMissing[name];
 assert.equal(witnessedJobWorldNoEdit(rawMissing,auditNow),null);
}
for(const name of ['taskType','evaluation','gitOperationCheckpointRequired','createdAt','createdBy','dedupeKey','executionSummary','evidence']){
 const rawMissing={...auditFixture};delete rawMissing[name];
 assert.equal(exactJobWorldNoEditCandidate(rawMissing),false);
}
for(const t of [
 {...audited,id:'other'}, {...audited,repo:'nomuonji/other'}, {...audited,status:'in_progress'},
 {...audited,articleIds:['wrong-id']}, {...audited,targetUrls:audited.targetUrls.slice(1)},
 {...audited,targetUrls:[...audited.targetUrls].reverse()}, {...audited,executionClaim:{actor:'other'}},
 {...audited,history:[...audited.history,{event:'authorization_denied',actor:'other',detail:'denied',at:auditRead}]},
 {...audited,history:[...audited.history,{event:'unknown',actor:'other',detail:'unknown',at:auditRead}]},
 {...audited,gitOperationCheckpoint:{phase:'started'}},
 {...audited,deliveryHandoff:{...audited.deliveryHandoff,state:'merged'}},
 {...audited,deploymentVerification:{...audited.deploymentVerification,checkedAt:auditRead}},
 {...audited,deploymentVerification:{...audited.deploymentVerification,noEditPublicationBinding:{...auditProof,deployedAt:auditRead}}},
 {...audited,deploymentVerification:{...audited.deploymentVerification,noEditPublicationBinding:{...auditProof,scopeDigest:'0'.repeat(64)}}}
])assert.equal(witnessedJobWorldNoEdit(t,auditNow),null);
const {articleIds:_auditArticleIds,...auditProjection}=audited;
assert.deepEqual(witnessedJobWorldNoEdit(auditProjection,auditNow,true),auditProof);
assert.equal(witnessedJobWorldNoEdit(auditProjection,auditNow),null);
assert.equal(witnessedJobWorldNoEdit(audited,auditNow,true),null);
await assert.rejects(()=>seoTaskUpdate({id:JOBWORLD_NO_EDIT_ID,expectedRevision:3,noEditPublicationBinding:auditProof}),/unrecognized/i);
await assert.rejects(()=>seoTaskUpdate({id:JOBWORLD_NO_EDIT_ID,expectedRevision:3,deploymentVerification:{status:'verified',noEditPublicationBinding:auditProof}}),/unrecognized/i);

const auditOrigin='https://job.antonbase.com/',auditUrl=auditScope.targetUrls[0],auditSite={id:auditScope.siteId,repository:auditScope.repo,productionUrl:auditOrigin},
 auditParent='projects/p/databases/(default)/documents/seoTasks',auditName=auditParent+'/'+JOBWORLD_NO_EDIT_ID;
const auditOldAt='2026-12-30T10:00:00.000Z',auditCaptured='2026-12-30T10:05:00.000Z';
const auditRaw:any={...raw,capturedAt:auditCaptured,
 queue:[{url:auditUrl,observedAt:auditOldAt,excerptSha:score,valueRisk:.5619,claimRisk:.1634,bodyExtractorVersion:'job-world-profile-v1'}],
 visits:[{key:canonicalKey(auditUrl),at:auditOldAt,scoredAt:auditOldAt,fullSha:score,excerptSha:score,valueRisk:.5619,claimRisk:.1634,scoreRubricVersion:'reader-value-v3',bodyExtractorVersion:'job-world-profile-v1',routingObservation:{inventorySeenAt:auditCaptured}}],
 queueRouting:{...raw.queueRouting,capturedAt:auditCaptured}};
const auditDoc=(t:any,projection:readonly string[]=EDITORIAL_OWNERSHIP_SCOPE_TASK_PROJECTION,id=false)=>{
 const fields=Object.fromEntries(projection.map(k=>[k,field(t[k])]));
 if(id)fields.id=field(JOBWORLD_NO_EDIT_ID);
 return {name:auditName,fields};
};
const auditScoped=(t:any,parent=true,id=false)=>siteEditorialWorklist(auditScope.siteId,auditOrigin,auditRaw,
 async()=>[{document:auditDoc(t,EDITORIAL_OWNERSHIP_SCOPE_TASK_PROJECTION,id),readTime:auditRead}],auditNow,auditScope.repo,async()=>null,names=>parent&&names.every(n=>n===auditName));
const auditBefore:any=await auditScoped(auditScope),auditAfter:any=await auditScoped(audited);
assert.ok(auditBefore.taskOwnershipSnapshot?.rows[0]?.protectedScope);
const nonOwner=auditAfter.taskOwnershipSnapshot?.rows[0];
assert.equal(nonOwner?.protectedScope,false);
assert.equal(nonOwner?.requiresPathProof,false);
assert.equal(nonOwner?.priorOperationUnresolved,false);
assert.deepEqual(nonOwner?.reviewedNoEditOwnership,auditProof);
assert.equal(auditBefore.scopedRepairQueue.counts.recheck,1);
assert.equal(auditAfter.scopedRepairQueue.counts.clefPassCurrent,0);
assert.equal(auditAfter.activeReviewQueue.length,1);
assert.equal((await auditScoped(audited,false) as any).taskOwnershipSnapshot,undefined);
assert.equal((await auditScoped(audited,true,true) as any).taskOwnershipSnapshot?.rows[0]?.protectedScope,true);
assert.equal(exactJobWorldNoEditOwnershipRow(nonOwner,auditSite.id,auditSite.repository,auditNow),true);
for(const r of [
 {...nonOwner,taskId:'another'}, {...nonOwner,protectedScope:true}, {...nonOwner,recordedRefusal:true},
 {...nonOwner,articleIds:['unexpected']}, {...nonOwner,checkpoint:{state:'recorded'}}, {...nonOwner,targetUrls:[auditUrl]},
 {...nonOwner,reviewedNoEditOwnership:undefined}
])assert.equal(exactJobWorldNoEditOwnershipRow(r,auditSite.id,auditSite.repository,auditNow),false);
const auditMixed=editorialMixedTaskEvidence(audited,auditSite,auditNow,auditDoc(audited),auditParent);
assert.equal(auditMixed?.releases.get(canonicalKey(auditUrl)),completedInstant(JOBWORLD_NO_EDIT_DEPLOYED_AT));
assert.equal(editorialMixedTaskEvidence(auditScope,auditSite,auditNow,auditDoc(audited),auditParent),null);
assert.equal(editorialMixedTaskEvidence(audited,auditSite,auditNow,auditDoc(auditScope),auditParent),null);
assert.equal(editorialMixedTaskEvidence(auditScope,auditSite,auditNow,auditDoc(auditScope),auditParent)?.releases.get(canonicalKey(auditUrl)),Date.parse(auditScope.deploymentVerification.checkedAt));

const auditDaily=readEditorialCohort([{document:auditDoc(audited,EDITORIAL_SCOPE_TASK_PROJECTION),readTime:auditRead}],
 [auditSite],auditNow,Date.parse(auditRead),editorialCohortQuery([auditSite.id]),auditParent,true);
assert.equal(auditDaily.bySite.get(auditSite.id)?.releases.get(canonicalKey(auditUrl)),completedInstant(JOBWORLD_NO_EDIT_DEPLOYED_AT));
assert.equal(auditDaily.jobWorldNoEditVerified,true);
// Primary compatibility adapter independently decodes the same REST result.
// Only the strict positive complete exact audit may replace its quarantine.
const dailyRow={document:auditDoc(audited,EDITORIAL_SCOPE_TASK_PROJECTION),readTime:auditRead};
const primaryAudit=async(response:unknown,expectedParent=auditParent)=>{
 const budget=createEditorialCohortReadBudget(async()=>({response,expectedParent}),()=>Date.parse(auditRead));
 return (await budget.read([auditSite]))!;
};
const acceptedPrimary=await primaryAudit([dailyRow]);
assert.equal(acceptedPrimary.evidence.bySite.get(auditSite.id)?.releases.get(canonicalKey(auditUrl)),completedInstant(JOBWORLD_NO_EDIT_DEPLOYED_AT));
for(const bad of [
 await primaryAudit([{...dailyRow,done:false}]),
 await primaryAudit([dailyRow],'projects/foreign/databases/(default)/documents/seoTasks'),
 await primaryAudit([{...dailyRow,document:auditDoc({...audited,deploymentVerification:{...audited.deploymentVerification,noEditPublicationBinding:{}}},EDITORIAL_SCOPE_TASK_PROJECTION)}]),
 await primaryAudit([{...dailyRow,document:auditDoc(audited,EDITORIAL_SCOPE_TASK_PROJECTION,true)}])
]){
 assert.equal(bad.evidence.bySite.get(auditSite.id)?.releases.get(canonicalKey(auditUrl)),undefined);
 assert.equal(bad.evidence.completeSiteIds.includes(auditSite.id),false);
}
const ordinaryPrimary=await primaryAudit([{...dailyRow,document:auditDoc(auditScope,EDITORIAL_SCOPE_TASK_PROJECTION)}]);
assert.equal(ordinaryPrimary.evidence.bySite.get(auditSite.id)?.releases.get(canonicalKey(auditUrl)),Date.parse(auditScope.deploymentVerification.checkedAt));
const otherSite={id:'other-site',repository:'nomuonji/other',productionUrl:'https://other.antonbase.com/'};
let auditReads=0;
const secondaryBudget=createEditorialCohortReadBudget(async()=>({response:++auditReads===1?[{readTime:auditRead}]:[dailyRow],expectedParent:auditParent}),()=>Date.parse(auditRead));
assert.ok(await secondaryBudget.read([otherSite]));
const secondary=await secondaryBudget.read([auditSite]);
assert.equal(secondary?.evidence.bySite.get(auditSite.id)?.releases.get(canonicalKey(auditUrl)),completedInstant(JOBWORLD_NO_EDIT_DEPLOYED_AT));
assert.equal(auditReads,2);
const laterStored={...auditRaw,visits:auditRaw.visits.map((v:any)=>({...v,routingObservation:{...v.routingObservation,lastKnownReleaseAt:Date.parse(auditScope.deploymentVerification.checkedAt)}}))};
const preserved:any=await siteEditorialWorklist(auditScope.siteId,auditOrigin,laterStored,
 async()=>[{document:auditDoc(audited),readTime:auditRead}],auditNow,auditScope.repo,async()=>null,names=>names.every(n=>n===auditName));
assert.equal(preserved.scopedRepairQueue.counts.recheck,1);
assert.equal(completedInstant(JOBWORLD_NO_EDIT_DEPLOYED_AT),Date.parse(JOBWORLD_NO_EDIT_DEPLOYED_AT)+1);
for(const [at,expected] of [[Date.parse(JOBWORLD_NO_EDIT_DEPLOYED_AT),1],[Date.parse(JOBWORLD_NO_EDIT_DEPLOYED_AT)+1,0]] as const){
 const instant=new Date(at).toISOString();
 const around={...auditRaw,queue:auditRaw.queue.map((q:any)=>({...q,observedAt:instant})),
  visits:auditRaw.visits.map((v:any)=>({...v,at:instant,scoredAt:instant}))};
 const snapshot:any=await siteEditorialWorklist(auditScope.siteId,auditOrigin,around,async()=>[{document:auditDoc(audited),readTime:auditRead}],auditNow,auditScope.repo,async()=>null,names=>names.every(n=>n===auditName));
 assert.equal(snapshot.scopedRepairQueue.counts.recheck,expected);
}
assert.equal(readEditorialCohort([{document:auditDoc(audited,EDITORIAL_SCOPE_TASK_PROJECTION),readTime:auditRead}],
 [auditSite],auditNow,Date.parse(auditRead),editorialCohortQuery([auditSite.id]),'projects/foreign/databases/(default)/documents/seoTasks',true).status,'unavailable');
// The genuine non-owning audit row no longer blocks a fresh/settled task on
// its own exact URL or a different URL. Every other ambiguous/colliding row
// (including another technical-looking zero-ID record) still blocks.
for(const canonicalUrl of [auditUrl,auditOrigin+'jobs/another-job']){
 const src:any={siteId:auditSite.id,repository:auditScope.repo,origin:new URL(auditOrigin).origin,canonicalUrl,path:'src/data/jobs.json'};
 const current:any={id:'genuine-ready-revision',articleIds:['article-current'],targetUrls:[canonicalUrl]};
 const readyRow={...nonOwner,taskId:current.id,status:'ready',articleIds:current.articleIds,targetUrls:current.targetUrls,reviewedNoEditOwnership:undefined,
  protectedScope:true,requiresPathProof:true,requiresIdentityProof:true};
 const ownerScope:any={snapshot:{...auditAfter.taskOwnershipSnapshot,taskCount:2,rows:[nonOwner,readyRow]},knownOwnedPaths:[],
  ownershipScopeInspected:true,pathAndIdentityProofComplete:true,registryConfirmed:true,noConflictingRefOrPr:true,exactCurrentInventoryObserved:true};
 assert.equal(ownedScope(src,current,ownerScope,true,auditNow),true);
 for(const r of [{...nonOwner,taskId:'fake'}, {...nonOwner,reviewedNoEditOwnership:undefined}, {...nonOwner,recordedRefusal:true}]){
  assert.equal(ownedScope(src,current,{...ownerScope,snapshot:{...ownerScope.snapshot,rows:[r,readyRow]}},true,auditNow),false);
 }
 assert.equal(ownedScope(src,current,{...ownerScope,snapshot:{...ownerScope.snapshot,taskCount:3,rows:[nonOwner,nonOwner,readyRow]}},true,auditNow),false);
 assert.equal(ownedScope(src,current,{...ownerScope,noConflictingRefOrPr:false},true,auditNow),false);
}
const jobEvent={...event,head_commit:{id:after,message:JOBWORLD_NO_EDIT_INTRO_TITLE}};
const jobIntro=noEditIntroduction(jobEvent)!;
assert.deepEqual(jobIntro,{sha:after,before});
const jobFiles=['packages/commands/src/seo-descendant-publication.ts','packages/db/src/site-operations-schema.ts','packages/commands/src/remote-site-operations.ts',
 'scripts/seo-publication-verifier.ts','scripts/seo-delivery-controller.ts','packages/commands/src/editorial-site-worklist.ts','packages/commands/src/editorial-resume-evidence.ts','scripts/seo-descendant-publication-smoke.ts','packages/commands/src/seo-miai-merged-recovery.ts','scripts/editorial-draft-coordinator-smoke.ts']
 .map(filename=>({filename,status:'modified',sha:'c'.repeat(40)}));
assert.equal(noEditIntroductionCommit(jobIntro,{...metadata,files:jobFiles}),true);
assert.equal(noEditIntroductionCommit(jobIntro,{...metadata,files:jobFiles.slice(1)}),false);
console.log('Reviewed exact Job World no-edit ownership: scope, old provider timestamp, unchanged score, same/different URL resume, forged and foreign negatives passed.');
