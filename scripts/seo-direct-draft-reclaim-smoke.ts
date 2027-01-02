import assert from 'node:assert/strict';
import {observeExpiredDirectDraft,canObserveExpiredDirectDraft,draftReclaimDispatchInputs,draftReclaimControllerAllowed} from '../packages/commands/src/seo-direct-draft-reclaim.js';
const env={GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:'nomuonji/keywords',GITHUB_WORKFLOW:'seo-delivery-controller',GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_REF:'refs/heads/main',GITHUB_RUN_ATTEMPT:'1',SEO_DIRECT_DRAFT_RECLAIM_MODE:'true'};
assert(draftReclaimControllerAllowed(env,9,96,'fresh-run-ids'));
for(const key of Object.keys(env))assert(!draftReclaimControllerAllowed({...env,[key]:'wrong'},9,96,'fresh-run-ids'));
assert(!draftReclaimControllerAllowed({...env,SEO_DELIVERY_DRY_RUN:'1'},9,96,'fresh-run-ids'));
assert(!draftReclaimControllerAllowed(env,0,96,'fresh-run-ids'));
assert(!draftReclaimControllerAllowed(env,9,0,'fresh-run-ids'));
assert(!draftReclaimControllerAllowed(env,9,96,''));
assert(!draftReclaimControllerAllowed(env,9,96,'bad run ID'));
const dispatch={task_id:'fixture-task',draft_reclaim_run_id:'fresh-run-ids',draft_reclaim_expected_revision:'9',draft_reclaim_pr_number:'96',verification_only:'false',recovery_preview_only:'false'};
assert.deepEqual(draftReclaimDispatchInputs({inputs:dispatch}),{id:'fixture-task',runId:'fresh-run-ids',revision:9,prNumber:96});
for(const override of [{draft_reclaim_run_id:'bad\nrun-id'},{task_id:'bad\ninput'},{verification_only:'true'},
  {recovery_preview_only:'true'},{draft_reclaim_expected_revision:'0'},{draft_reclaim_pr_number:'not-a-number'},
  {draft_reclaim_pr_number:'9007199254740992'}])assert.throws(()=>draftReclaimDispatchInputs({inputs:{...dispatch,...override}}),/dispatch inputs invalid/);
assert.throws(()=>draftReclaimDispatchInputs({}),/dispatch inputs invalid/);
const clock=Date.parse('2027-01-02T03:50:00Z'), base='a'.repeat(40),head='b'.repeat(40),blob='c'.repeat(40);
const id='draft-fixture',branch='seo/'+id,repo='nomuonji/example',path='src/content/blog/article.mdx',target='https://example.test/blog/article/';
const task:any={id,siteId:'example',repo,taskType:'revise',status:'in_progress',revision:9,articleIds:['article'],targetUrls:[target],gitOperationCheckpointRequired:true,
  executionClaim:{actor:'seo_worker',runId:'old-run-id',claimedAt:'2027-01-01T14:00:00Z',expiresAt:'2027-01-01T16:00:00Z'},
  gitOperationCheckpoint:{phase:'handoff_intent',runId:'old-run-id',transport:'prepared',branch,baseSha:base,headSha:head,paths:[path],detail:'Direct-Repo-Batch: v1\nVerified draft',updatedAt:'2027-01-01T14:30:00Z'},
  deliveryHandoff:{state:'none',branch:null,headSha:null,baseSha:null,prNumber:null,prUrl:null,handedOffAt:null,lastError:'',validationSummary:''},
  history:[{actor:'seo_worker',event:'worker_claimed',detail:'Claimed execution with ephemeral run old-run-id; lease expires soon.'},
    {actor:'seo_worker',event:'draft_pr_ci_verified',detail:'Draft only, no score.'}]};
const site:any={id:'example',status:'active',repository:repo,productionUrl:'https://example.test/'},
 article:any={id:'article',siteId:'example',repo,repoPath:path,canonicalUrl:target.slice(0,-1)};
const pr:any={number:96,state:'open',draft:true,merged:false,merged_at:null,user:{login:'nomuonji'},head:{ref:branch,sha:head,repo:{full_name:repo}},base:{ref:'main',sha:base,repo:{full_name:repo}}};
const other:any={...pr,number:95,head:{...pr.head,ref:'seo/other',sha:'d'.repeat(40)}};
const file={filename:path,status:'modified',sha:blob};
const response:Record<string,unknown>={
  '':{full_name:repo,archived:false,default_branch:'main'},
  '/git/ref/heads/main':{ref:'refs/heads/main',object:{sha:base}},
  ['/git/ref/heads/'+branch]:{ref:'refs/heads/'+branch,object:{sha:head}},
  ['/pulls?state=all&head='+encodeURIComponent('nomuonji:'+branch)+'&per_page=100']:[pr],
  '/pulls/96':pr,'/pulls/96/files?per_page=100':[file],'/pulls/96/reviews?per_page=100':[],
  '/pulls?state=open&per_page=100':[pr,other],'/pulls/95/files?per_page=100':[{filename:'src/content/blog/other.mdx'}],
  ['/git/commits/'+head]:{sha:head,parents:[{sha:base}]},
  ['/compare/'+base+'...'+head]:{status:'ahead',ahead_by:1,behind_by:0,total_commits:1,merge_base_commit:{sha:base},files:[file]}
};
const evalProof=(t=task,override:Record<string,unknown>={},tasks:any[]=[t],actor='seo_worker')=>observeExpiredDirectDraft(t,site,article,tasks,actor,'new-run-id',96,clock,async suffix=>{
  assert(suffix in response,'Unexpected read: '+suffix);return override[suffix]??response[suffix];
});
assert(await evalProof());
assert(!canObserveExpiredDirectDraft(task,'chatgpt_seo_worker','new-run-id',clock));
assert(!canObserveExpiredDirectDraft(task,'seo_worker','old-run-id',clock));
assert(!await evalProof({...task,executionClaim:{...task.executionClaim,expiresAt:'2027-01-03T00:00:00Z'}}));
assert(!await evalProof({...task,history:[...task.history,{actor:'seo_worker',event:'worker_operation_refused'}]}));
assert(!await evalProof({...task,history:[...task.history,{actor:'seo_worker',event:'editorial_review_unmet'}]}));
assert(!await evalProof({...task,executionClaim:null}));
assert(!await evalProof(task,{'/pulls/96':{...pr,merged:true}}));
assert(!await evalProof(task,{'/pulls/96':{...pr,draft:false}}));
assert(!await evalProof(task,{'/pulls/96':{...pr,head:{...pr.head,sha:'e'.repeat(40)}}}));
assert(!await evalProof(task,{'/git/ref/heads/main':{ref:'refs/heads/main',object:{sha:head}}}));
assert(!await evalProof(task,{'/pulls/95/files?per_page=100':[{filename:path}]}));
assert(!await evalProof(task,{'/pulls/96/reviews?per_page=100':[{state:'CHANGES_REQUESTED'}]}));
assert(!await evalProof(task,{},[task,{...task,id:'other-owner'}]));
assert(!await evalProof(task,{},[task,...Array(99).fill({...task,id:'unrelated',targetUrls:['https://example.test/blog/unrelated'],articleIds:['different']})]));
console.log('expired direct draft reclaim: 3 positives and 34 rejection fixtures passed');
