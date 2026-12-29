import assert from 'node:assert/strict';
import { FREE_CONSULT_WORKER, freeConsultWorkerProduction } from './seo-worker-publication-evidence.js';
import { activePublicationTasks, boundLiteralFailureDetail, unchangedSettledLiteralFailure, settledLiteralFailureAge, LITERAL_FAILURE_MAX_SKIP_MS, matchingPagesProject, boundLegacyPagesOrigin, legacyPagesHtmlTarget, completedProductionPagesDeployment, duePublicationBatch, isExactPublicationDispatch, publicationAttemptStillCurrent, needsLegacyPagesBinding, aliasEnrichmentStillCurrent, publicationDispatchTarget, publicationTargetIds, publicationWaitBudget } from './seo-publication-evidence.js';

const repo = {name:'job-world',source:{type:'github',config:{owner:'nomuonji',repo_name:'job-world'}},domains:['job.antonbase.com']};
const whisky = {name:'whisky-en',source:{type:'github',config:{owner:'nomuonji',repo_name:'whisky-media-en'}},domains:['whisky-en.antonbase.com']};
assert.equal(matchingPagesProject([repo,whisky],'nomuonji/job-world','job.antonbase.com')?.name,'job-world');
assert.equal(matchingPagesProject([repo,whisky],'nomuonji/whisky-media-en','whisky-en.antonbase.com')?.name,'whisky-en');
assert.equal(matchingPagesProject([repo,whisky],'other/repository','job.antonbase.com'),null);
assert.equal(matchingPagesProject([repo,whisky],'nomuonji/job-world','elsewhere.example'),null);
assert.equal(matchingPagesProject([{...repo,source:{...repo.source,type:'gitlab'}}],'nomuonji/job-world','job.antonbase.com'),null);
assert.equal(matchingPagesProject([repo,whisky],'other/repository','not-registered.example'),null);
assert.throws(() => matchingPagesProject([repo,{...repo,name:'ambiguous'}],'nomuonji/job-world','job.antonbase.com'), /ambiguous/);
const legacyProject={...repo,subdomain:'job-world.pages.dev',domains:['job-world.pages.dev','job.antonbase.com']};
const alias=boundLegacyPagesOrigin([legacyProject],legacyProject,'nomuonji/job-world','https://job.antonbase.com/');
assert.equal(alias,'https://job-world.pages.dev');
assert.equal(boundLegacyPagesOrigin([legacyProject],legacyProject,'other/job-world','https://job.antonbase.com/'),undefined);
assert.equal(boundLegacyPagesOrigin([legacyProject,{...legacyProject,name:'duplicate'}],legacyProject,'nomuonji/job-world','https://job.antonbase.com/'),undefined);
assert.equal(boundLegacyPagesOrigin([legacyProject],{...legacyProject,domains:['job.antonbase.com']},'nomuonji/job-world','https://job.antonbase.com/'),undefined);
assert.equal(boundLegacyPagesOrigin([legacyProject],{...legacyProject,subdomain:'preview.job-world.pages.dev'},'nomuonji/job-world','https://job.antonbase.com/'),undefined);
const oldTarget='https://job-world.pages.dev/jobs/kumihimo-braider';
const aliasTask={id:'legacy-job',revision:3,siteId:'wiki-job-world',repo:'nomuonji/job-world',status:'completed',
  targetUrls:[oldTarget],resultCommitSha:'a'.repeat(40),deploymentVerification:{status:'verified',
    checkedAt:'2026-12-11T22:44:13.259Z',productionUrl:'https://job.antonbase.com/',deployedCommitSha:'b'.repeat(40)}};
assert.equal(needsLegacyPagesBinding(aliasTask),true);
assert.equal(aliasEnrichmentStillCurrent(aliasTask,{...aliasTask}),true);
/* Actual historical receipt reads returned the same five fields in different
 * key orders at the same revision. Object insertion order is not CAS evidence. */
const aliasFieldsV1={detail:'original verified receipt',deployedCommitSha:'b'.repeat(40),
  checkedAt:'2026-12-11T22:44:13.259Z',status:'verified',productionUrl:'https://job.antonbase.com/'};
const aliasFieldsV2={detail:aliasFieldsV1.detail,status:aliasFieldsV1.status,productionUrl:aliasFieldsV1.productionUrl,
  checkedAt:aliasFieldsV1.checkedAt,deployedCommitSha:aliasFieldsV1.deployedCommitSha};
const orderedAliasTask={...aliasTask,deploymentVerification:aliasFieldsV1};
const reorderedAliasTask={...aliasTask,deploymentVerification:aliasFieldsV2};
assert.notEqual(JSON.stringify(aliasFieldsV1),JSON.stringify(aliasFieldsV2));
assert.equal(aliasEnrichmentStillCurrent(orderedAliasTask,reorderedAliasTask),true);
for(const changed of [
  {...aliasFieldsV2,detail:'different verified evidence'},
  {...aliasFieldsV2,checkedAt:'2026-12-12T22:44:13.259Z'},
  {...aliasFieldsV2,productionUrl:'https://other.example/'},
  {...aliasFieldsV2,status:'failed'},
  {...aliasFieldsV2,deployedCommitSha:'c'.repeat(40)},
  {...aliasFieldsV2,unexpectedField:true},
  {...aliasFieldsV2,legacyPagesAliasBinding:{}},
])assert.equal(aliasEnrichmentStillCurrent(orderedAliasTask,{...reorderedAliasTask,deploymentVerification:changed}),false);
assert.equal(aliasEnrichmentStillCurrent(orderedAliasTask,{...reorderedAliasTask,resultCommitSha:'c'.repeat(40)}),false);
assert.equal(aliasEnrichmentStillCurrent(orderedAliasTask,{...reorderedAliasTask,targetUrls:[oldTarget+'/']}),false);
assert.equal(aliasEnrichmentStillCurrent(orderedAliasTask,{...reorderedAliasTask,acceptanceChecks:[{}]}),false);

assert.equal(aliasEnrichmentStillCurrent(aliasTask,{...aliasTask,revision:4}),false);
assert.equal(aliasEnrichmentStillCurrent(aliasTask,{...aliasTask,repo:'other/job-world'}),false);
assert.equal(aliasEnrichmentStillCurrent(aliasTask,{...aliasTask,deploymentVerification:{...aliasTask.deploymentVerification,deployedCommitSha:'c'.repeat(40)}}),false);
assert.equal(needsLegacyPagesBinding({...aliasTask,deploymentVerification:{...aliasTask.deploymentVerification,legacyPagesAliasBinding:{}}}),false);
assert.equal(needsLegacyPagesBinding({...aliasTask,acceptanceChecks:[{}]}),false);
assert.equal(needsLegacyPagesBinding({...aliasTask,targetUrls:['https://other.example/jobs/kumihimo-braider']}),false);
assert.equal(legacyPagesHtmlTarget(oldTarget,'https://job.antonbase.com/',alias,false)?.href,'https://job.antonbase.com/jobs/kumihimo-braider');
for (const raw of [oldTarget+'?q=x',oldTarget+'#x','https://user@job-world.pages.dev/jobs/kumihimo-braider','https://preview.job-world.pages.dev/jobs/kumihimo-braider','https://unrelated.pages.dev/jobs/kumihimo-braider','http://job-world.pages.dev/jobs/kumihimo-braider','https://job-world.pages.dev/sitemap.xml','https://job-world.pages.dev//other.example/path']) {
  assert.equal(legacyPagesHtmlTarget(raw,'https://job.antonbase.com/',alias,false),null,raw);
}
assert.equal(legacyPagesHtmlTarget(oldTarget,'https://job.antonbase.com/',alias,true),null);
assert.equal(legacyPagesHtmlTarget(oldTarget,'https://job.antonbase.com/',undefined,false),null);

const sha='a'.repeat(40);
const production={environment:'production',skipped:false,latest_stage:{name:'deploy',status:'success'},deployment_trigger:{metadata:{commit_hash:sha}}};
assert.equal(completedProductionPagesDeployment(production),sha);
assert.equal(completedProductionPagesDeployment({...production,environment:'preview'}),null);
assert.equal(completedProductionPagesDeployment({...production,skipped:true}),null);
assert.equal(completedProductionPagesDeployment({...production,latest_stage:{name:'deploy',status:'active'}}),null);
assert.equal(completedProductionPagesDeployment({...production,deployment_trigger:{metadata:{commit_hash:'bad'}}}),null);

// A permanently blocked old Task must not monopolize every scheduled batch.
const clock=Date.parse('2026-10-17T00:17:00Z');
const backlog=Array.from({length:43},(_,i)=>({id:String(i).padStart(2,'0'),completedAt:'2026-10-09T00:00:00Z',deploymentVerification:{checkedAt:null}}));
const batches=Array.from({length:4},(_,i)=>duePublicationBatch(backlog,clock+i*2*60*60*1000,12));
assert.deepEqual(new Set(batches.flat().map(x=>x.id)).size,43);
assert.ok(batches.every(items=>items.length===12));
assert.deepEqual(duePublicationBatch(backlog,clock,0),[]);
assert.deepEqual(duePublicationBatch([{...backlog[0],deploymentVerification:{checkedAt:new Date(clock-60_000).toISOString()}}],clock,12),[]);
assert.equal(duePublicationBatch([{...backlog[0],deploymentVerification:{checkedAt:new Date(clock-86_400_000).toISOString()}}],clock,12).length,1);
console.log('Publication evidence filters production deployments and rotates due backlog without extra database writes.');

// An inactive backlog larger than the batch must not crowd out active work.
const pausedTasks = Array.from({length:20},(_,i)=>({...backlog[i],siteId:'paused',repo:'example/paused'}));
const activeTasks = [{...backlog[30],siteId:'active',repo:'example/live'}, {...backlog[31],siteId:'active',repo:'example/live'}];
const mismatch = {...backlog[32],siteId:'active',repo:'example/old'};
const absent = {...backlog[33],siteId:'missing',repo:'example/missing'};
const registry = [{id:'active',repository:'example/live',status:'active'}, {id:'paused',repository:'example/paused',status:'paused'}];
const mixed = [...pausedTasks,...activeTasks,mismatch,absent];
assert.deepEqual(activePublicationTasks(mixed, registry), activeTasks);
assert.deepEqual(duePublicationBatch(activePublicationTasks(mixed, registry),clock,12),activeTasks);
assert.equal(activePublicationTasks(mixed,[registry[0],{...registry[1],status:'active'}]).length,22);
assert.deepEqual(activePublicationTasks(activeTasks,[registry[0],registry[0]]),[]);
assert.deepEqual(activePublicationTasks(mixed,[]),[]);
assert.equal(mixed.length,24);
assert.ok(pausedTasks.every(x=>x.deploymentVerification.checkedAt===null));

// Model the actual race between an in-flight public probe and a newer
// receipt. Both the success and failure writer use the exact-snapshot guard.
const probe = {id:'task-1',revision:7,repo:'nomuonji/site',siteId:'site',status:'completed',resultCommitSha:sha,deploymentVerification:{status:'pending'}};
assert.equal(publicationAttemptStillCurrent(probe, {...probe}), true);
assert.equal(publicationAttemptStillCurrent(probe, {...probe, revision:8, deploymentVerification:{status:'verified'}}), false);
assert.equal(publicationAttemptStillCurrent(probe, {...probe, deploymentVerification:{status:'verified'}}), false);
assert.equal(publicationAttemptStillCurrent(probe, {...probe, revision:8, deploymentVerification:{status:'failed'}}), false);
assert.equal(publicationAttemptStillCurrent(probe, {...probe, resultCommitSha:'b'.repeat(40)}), false);
assert.equal(publicationAttemptStillCurrent(probe, {...probe, status:'superseded'}), false);
assert.equal(publicationAttemptStillCurrent(probe, {...probe, repo:'other/site'}), false);
assert.equal(publicationAttemptStillCurrent(probe, {...probe, siteId:'other'}), false);
assert.equal(publicationAttemptStillCurrent(probe, {...probe, id:'task-2'}), false);
const failedProbe = {...probe, deploymentVerification:{status:'failed'}};
assert.equal(publicationAttemptStillCurrent(failedProbe, {...failedProbe}), true);
console.log('Publication probes cannot overwrite a newer or already verified receipt.');

// Actual Workers API response shapes, with synthetic identities and no network.
const workerVersion='11111111-1111-4111-8111-111111111111';
const workerDeployment='22222222-2222-4222-8222-222222222222';
const workerBuild='33333333-3333-4333-8333-333333333333';
const workerBinding={provider_type:'github',provider_account_name:'nomuonji',repo_name:'free-consult-blog'};
const workerDomain={success:true,result_info:{page:1,count:1,total_count:1},result:[{hostname:FREE_CONSULT_WORKER.hostname,service:FREE_CONSULT_WORKER.script,enabled:true,environment:'production'}]};
const workerRelease={id:workerDeployment,created_on:'2026-12-10T19:24:42Z',strategy:'percentage',versions:[{version_id:workerVersion,percentage:100}]};
const workerReleases={success:true,result_info:{page:1,per_page:2,count:2,total_count:171},result:{deployments:[workerRelease,{...workerRelease,created_on:'2026-12-02T07:35:52Z'}]}};
const workerBuildEntry={build_uuid:workerBuild,status:'stopped',build_outcome:'success',created_on:'2026-12-10T19:22:40Z',stopped_on:'2026-12-10T19:24:49Z',build_trigger_metadata:{...workerBinding,branch:'main',commit_hash:sha,build_trigger_source:'push_event'},trigger:{repo_connection:workerBinding}};
const workerBuilds={success:true,result:{builds:{[workerVersion]:workerBuildEntry}}};
const workerTask={repo:FREE_CONSULT_WORKER.repo,resultCommitSha:sha};
function workerReader(domain:unknown=workerDomain,releases:unknown=workerReleases,builds:unknown=workerBuilds,finalReleases:unknown=releases) {
  let deploymentReads=0;
  return async (path:string) => {
    if (path==='/workers/domains?hostname=consult.antonbase.com') return domain;
    if (path==='/workers/scripts/free-consult-blog/deployments?page=1&per_page=2') return ++deploymentReads===1 ? releases : finalReleases;
    assert.equal(path,'/builds/builds?version_ids='+workerVersion);
    return builds;
  };
}
const noCompare=async()=>{throw Error('unexpected compare');};
assert.deepEqual(await freeConsultWorkerProduction(workerTask,workerReader(),noCompare),{sha,at:workerBuildEntry.stopped_on,providerDetail:'Cloudflare Workers deployment='+workerDeployment+'; version='+workerVersion+'; build='+workerBuild});
const split={...workerReleases,result:{deployments:[{...workerRelease,versions:[{version_id:workerVersion,percentage:90},{version_id:workerBuild,percentage:10}]},workerReleases.result.deployments[1]]}};
assert.equal(await freeConsultWorkerProduction(workerTask,workerReader(workerDomain,split),noCompare),null);
assert.equal(await freeConsultWorkerProduction(workerTask,workerReader({...workerDomain,result:[{...workerDomain.result[0],enabled:false}]}),noCompare),null);
assert.equal(await freeConsultWorkerProduction(workerTask,workerReader({...workerDomain,result_info:{...workerDomain.result_info,total_count:2}}),noCompare),null);
assert.equal(await freeConsultWorkerProduction(workerTask,workerReader(workerDomain,workerReleases,workerBuilds,{...workerReleases,result:{deployments:[{...workerRelease,id:workerBuild},workerReleases.result.deployments[1]]}}),noCompare),null);
for (const bad of [
  {...workerBuildEntry,build_outcome:'fail'},
  {...workerBuildEntry,status:'running'},
  {...workerBuildEntry,preview_url:'https://preview.example'},
  {...workerBuildEntry,pull_request:{id:1}},
  {...workerBuildEntry,build_trigger_metadata:{...workerBuildEntry.build_trigger_metadata,branch:'preview'}},
  {...workerBuildEntry,build_trigger_metadata:{...workerBuildEntry.build_trigger_metadata,provider_account_name:'other'}},
  {...workerBuildEntry,trigger:{repo_connection:{...workerBinding,repo_name:'other'}}},
  {...workerBuildEntry,stopped_on:'2026-12-10T19:00:00Z'}
]) assert.equal(await freeConsultWorkerProduction(workerTask,workerReader(workerDomain,workerReleases,{success:true,result:{builds:{[workerVersion]:bad}}}),noCompare),null);
assert.equal(await freeConsultWorkerProduction(workerTask,workerReader(workerDomain,workerReleases,{success:true,result:{builds:{[workerBuild]:workerBuildEntry}}}),noCompare),null);
assert.equal((await freeConsultWorkerProduction({...workerTask,resultCommitSha:'b'.repeat(40)},workerReader(),async()=>({status:'ahead'})))?.sha,sha);
assert.equal(await freeConsultWorkerProduction({...workerTask,resultCommitSha:'b'.repeat(40)},workerReader(),async()=>({status:'diverged'})),null);
assert.equal(await freeConsultWorkerProduction({...workerTask,repo:'other/repo'},workerReader(),noCompare),null);
console.log('Worker proof binds exact production domain, 100% deployed version and GitHub main build; rollbacks, previews and ambiguous evidence fail closed.');

assert.deepEqual(publicationTargetIds(undefined), []);
assert.deepEqual(publicationTargetIds('task_1,task-2,task_1'), ['task_1', 'task-2']);
assert.throws(() => publicationTargetIds('task_1,../main'), /Invalid immediate publication/);
assert.throws(() => publicationTargetIds(Array.from({length:11}, (_, i) => 'task_'+i).join(',')), /Invalid immediate publication/);
assert.equal(isExactPublicationDispatch('workflow_dispatch', { verification_only: true, task_id: 'fixture-task' }), true);
assert.equal(isExactPublicationDispatch('workflow_dispatch', { verification_only: 'true', task_id: 'fixture-task' }), true);
assert.equal(isExactPublicationDispatch('workflow_dispatch', { verification_only: true, task_id: '' }), false);
assert.equal(isExactPublicationDispatch('workflow_dispatch', { verification_only: false, task_id: 'fixture-task' }), false);
assert.equal(isExactPublicationDispatch('schedule', { verification_only: true, task_id: 'fixture-task' }), false);
assert.equal(publicationDispatchTarget({ inputs: { verification_only: 'true', task_id: 'fixture-task' } }), 'fixture-task');
for (const task_id of ['', ' ', 'task_1,task_2', 'task_1,task_1', '../main', 'task\n::warning::fixture']) {
  assert.throws(() => publicationDispatchTarget({ inputs: { verification_only: 'true', task_id } }), /publication Task IDs|one SEO Task ID/);
}
assert.throws(() => publicationDispatchTarget({ inputs: { verification_only: 'false', task_id: 'fixture-task' } }), /verification-only/);
assert.throws(() => publicationDispatchTarget({}), /verification-only/);
assert.equal(publicationWaitBudget(undefined), 240_000);
assert.equal(publicationWaitBudget('0'), 0);
assert.equal(publicationWaitBudget('9999999'), 240_000);
assert.throws(() => publicationWaitBudget('-1'), /Invalid publication wait/);
console.log('Immediate publication handoff accepts exact deduped IDs and bounds polling.');

assert.equal(completedProductionPagesDeployment({ ...production, is_skipped: true }), null);

// Use the same provider-routing entry point as the publication verifier.
// Values are synthetic, and no request can leave the fixture.
delete process.env.SEO_DELIVERY_GITHUB_TOKEN;
process.env.SEO_PUBLICATION_GITHUB_TOKEN = 'fixture-github-token';
process.env.CLOUDFLARE_ACCOUNT_ID = 'fixture-account';
process.env.CLOUDFLARE_API_TOKEN = 'fixture-pages-token';
const { productionDeployment, publicEvidence, hasCompleteVerifiedReceipt, comparePublicationCommits } = await import('./seo-publication-verifier.js');

const finishedAt = '2026-01-03T00:00:00Z';
const canonical = {
  ...production,
  is_skipped: false,
  latest_stage: { ...production.latest_stage, ended_on: finishedAt },
  deployment_trigger: { type: 'github:push', metadata: { branch: 'main', commit_hash: sha, commit_dirty: false } }
};
const project = {
  name: 'docs-site',
  source: { type: 'github', config: { owner: 'example', repo_name: 'private-repo' } },
  domains: ['docs.example.org'],
  production_branch: 'main',
  canonical_deployment: canonical
};
let current: import('./seo-publication-evidence.js').PagesProject = project;
const task = { id: 'fixture', repo: 'example/private-repo', resultCommitSha: sha };
const site = { deploymentProvider: 'other', productionUrl: 'https://docs.example.org/' };
const requests: string[] = [];
const githubDeployments = 'https://api.github.com/repos/example/private-repo/deployments?environment=production&per_page=20';
const projects = 'https://api.cloudflare.com/client/v4/accounts/fixture-account/pages/projects';
const pageUrl = (page: number) => `${projects}?page=${page}&per_page=10`;
const duplicateDomain = 'duplicate.example.org';
const duplicateDomainSite = { ...site, productionUrl: `https://${duplicateDomain}/` };
const duplicate = { ...project, name: 'claimed-first', domains: [duplicateDomain] };
const firstPage = [duplicate, ...Array.from({ length: 9 }, (_, i) => ({ name: `unrelated-${i}` }))];
const secondPage = [{ ...project, canonical_deployment: null }, { ...duplicate, name: 'claimed-later' }];
let listing: 'http-error' | 'missing-info' | 'inconsistent' | 'short-page' | 'invalid-project' | 'repeated-project' | 'over-limit' | 'complete' = 'http-error';
const compareUrl = 'https://api.github.com/repos/example/private-repo/compare/' + sha + '...' + 'b'.repeat(40);
let comparePayload = {status:'ahead',ahead_by:3,behind_by:0};
const existingFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = String(input);
  requests.push(url);
  if (url.startsWith(projects)) {
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer fixture-pages-token');
    assert.equal(init?.redirect, 'error');
  }
  if (url === pageUrl(1) || url === pageUrl(2)) {
    const page = url === pageUrl(1) ? 1 : 2;
    if (listing === 'http-error' && page === 2) return new Response(null, { status: 503 });
    const result = page === 1 ? firstPage : listing === 'repeated-project' ? [project, duplicate] : secondPage;
    const total = listing === 'over-limit' ? 101 : listing === 'inconsistent' && page === 2 ? 13 : 12;
    const resultInfo = { page, per_page: 10, count: result.length, total_count: total, total_pages: Math.ceil(total / 10) };
    return Response.json({
      success: true,
      result: listing === 'short-page' ? result.slice(1)
        : listing === 'invalid-project' && page === 2 ? [project, {}] : result,
      result_info: listing === 'missing-info' ? undefined : resultInfo
    });
  }
  if (url === projects + '/docs-site') return Response.json({ success: true, result: current });
  if (url === compareUrl) {
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer fixture-github-token');
    assert.equal(init?.redirect, 'error');
    return Response.json(comparePayload);
  }
  if (url === githubDeployments) {
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer fixture-github-token');
    return new Response(null, { status: 404 });
  }
  assert.fail('Unexpected request to ' + url);
};
try {
  for (const [condition, pages] of [
    ['http-error', 2], ['missing-info', 1], ['inconsistent', 2], ['short-page', 1],
    ['invalid-project', 2], ['repeated-project', 2], ['over-limit', 1]
  ] as const) {
    listing = condition;
    requests.length = 0;
    assert.equal(await productionDeployment(task, site), null, condition);
    assert.deepEqual(requests, Array.from({ length: pages }, (_, i) => pageUrl(i + 1)));
  }
  listing = 'complete';
  requests.length = 0;
  assert.equal(await productionDeployment(task, duplicateDomainSite), null);
  assert.deepEqual(requests, [pageUrl(1), pageUrl(2)]);
  assert.deepEqual(await productionDeployment(task, site), { sha, at: finishedAt });
  assert.deepEqual(requests, [pageUrl(1), pageUrl(2), projects + '/docs-site']);

  // A bound project waiting for a production deployment must stay eligible for
  // polling, even when the workflow's GitHub token would get a 404.
  current = { ...project, canonical_deployment: null };
  assert.equal(await productionDeployment(task, site), null);
  for (const invalid of [
    { ...canonical, environment: 'preview' },
    { ...canonical, is_skipped: true },
    { ...canonical, latest_stage: { name: 'deploy', status: 'active' } },
    { ...canonical, deployment_trigger: { ...canonical.deployment_trigger, type: 'ad_hoc' } },
    { ...canonical, deployment_trigger: { ...canonical.deployment_trigger,
      metadata: { ...canonical.deployment_trigger.metadata, branch: 'preview' } } },
    { ...canonical, deployment_trigger: { ...canonical.deployment_trigger,
      metadata: { ...canonical.deployment_trigger.metadata, commit_dirty: true } } },
    { ...canonical, deployment_trigger: { ...canonical.deployment_trigger,
      metadata: { ...canonical.deployment_trigger.metadata, commit_hash: 'b'.repeat(40) } } }
  ]) {
    current = { ...project, canonical_deployment: invalid };
    assert.equal(await productionDeployment(task, site), null);
  }
  current = project;
  assert.deepEqual(await productionDeployment(task, site), { sha, at: finishedAt });
  assert.ok(requests.every(url => [pageUrl(1), pageUrl(2), projects + '/docs-site'].includes(url)));

  // Explicit Pages: neither a repository-only nor a hostname-only match may
  // perform even a comparison, much less fall through to GitHub Deployments.
  const pagesSite = { ...site, deploymentProvider: 'cloudflare_pages' };
  const child = { ...canonical, deployment_trigger: { ...canonical.deployment_trigger,
    metadata: { ...canonical.deployment_trigger.metadata, commit_hash: 'b'.repeat(40) } } };
  current = { ...project, canonical_deployment: child };
  requests.length = 0;
  assert.equal(await productionDeployment(task, {...pagesSite, productionUrl:'https://elsewhere.example.org/'}),null);
  assert.equal(await productionDeployment({...task,repo:'other/private-repo'},pagesSite),null);
  assert.deepEqual(requests,[]);
  for (const invalid of [
    {...current,domains:['elsewhere.example.org']},
    {...current,source:{...project.source,config:{owner:'other',repo_name:'private-repo'}}},
    {...current,source:{...project.source,type:'gitlab'}},
    {...current,canonical_deployment:null},
    {...current,canonical_deployment:{...child,deployment_trigger:{...child.deployment_trigger,metadata:{...child.deployment_trigger.metadata,commit_dirty:undefined}}}},
    {...current,canonical_deployment:{...child,deployment_trigger:{...child.deployment_trigger,metadata:{...child.deployment_trigger.metadata,branch:'preview'}}}}
  ]) {
    current = invalid;
    requests.length = 0;
    assert.equal(await productionDeployment(task,pagesSite),null);
    assert.deepEqual(requests,[projects+'/docs-site']);
  }
  current = {...project,canonical_deployment:child};
  requests.length=0;
  assert.deepEqual(await productionDeployment(task,pagesSite),{sha:'b'.repeat(40),at:finishedAt});
  assert.deepEqual(requests,[projects+'/docs-site',compareUrl]);
  comparePayload={status:'diverged',ahead_by:3,behind_by:1};
  requests.length=0;
  assert.equal(await productionDeployment(task,pagesSite),null);
  assert.deepEqual(requests,[projects+'/docs-site',compareUrl]);
  current=project;
  requests.length=0;
  assert.deepEqual(await productionDeployment(task,pagesSite),{sha,at:finishedAt});
  assert.deepEqual(requests,[projects+'/docs-site']);

  requests.length = 0;
  await assert.rejects(productionDeployment(task, { ...site, productionUrl: 'https://elsewhere.example.org/' }),
    /GitHub deployment evidence HTTP 404/);
  assert.deepEqual(requests, [githubDeployments]);
  requests.length = 0;
  current = { ...project, source: { type: 'github', config: { owner: 'another', repo_name: 'private-repo' } } };
  assert.equal(await productionDeployment(task, site), null);
  assert.deepEqual(requests, [projects + '/docs-site']);
  requests.length = 0;
  await assert.rejects(productionDeployment(task, { ...site, deploymentProvider: 'vercel' }),
    /GitHub deployment evidence HTTP 404/);
  assert.deepEqual(requests, [githubDeployments]);
} finally {
  globalThis.fetch = existingFetch;
}
console.log('An unclassified GitHub Pages integration proves the exact deployed commit and keeps polling a bound project.');

const query = '?lang=ja%2Bfoo&version=1';
const target = 'https://docs.example.org/article' + query;
const slashTarget = 'https://docs.example.org/article/' + query;
const publicTask = { targetUrls: [target], acceptanceChecks: [] };
const otherArticle = 'https://docs.example.org/different' + query;
function htmlAt(url: string): Response {
  const response = new Response(`<link rel="canonical" href="${url}"><main>${'text '.repeat(100)}</main>`, {
    headers: { 'content-type': 'text/html' }
  });
  Object.defineProperty(response, 'url', { value: url });
  return response;
}

try {
  // Alias proof must be provider-bound. Public fetch still targets only the
  // registered HTTPS origin and checks its actual canonical, never preview.
  const oldPublicTask={targetUrls:[oldTarget],acceptanceChecks:[]};
  requests.length=0;
  globalThis.fetch=async input=>{requests.push(String(input));return htmlAt(String(input));};
  await assert.rejects(publicEvidence(oldPublicTask,'https://job.antonbase.com/'),/target_outside_registered_site/);
  assert.deepEqual(requests,[]);
  const observedAliases: {sourceUrl:string;targetUrl:string}[]=[];
  assert.match(await publicEvidence(oldPublicTask,'https://job.antonbase.com/',alias,observedAliases),/bound legacy Pages HTML targets/);
  assert.deepEqual(observedAliases,[{sourceUrl:oldTarget,targetUrl:'https://job.antonbase.com/jobs/kumihimo-braider'}]);
  assert.deepEqual(requests,['https://job.antonbase.com/jobs/kumihimo-braider']);
  requests.length=0;
  await assert.rejects(publicEvidence({...oldPublicTask,acceptanceChecks:[{url:oldTarget,containsText:'required text',internalLinks:[]}]},'https://job.antonbase.com/',alias),/target_outside_registered_site/);
  assert.deepEqual(requests,[]);
  globalThis.fetch=async input=>{requests.push(String(input));const response=htmlAt(String(input));const wrong=new Response('<link rel="canonical" href="'+oldTarget+'"><main>'+'text '.repeat(100)+'</main>',{headers:{'content-type':'text/html'}});Object.defineProperty(wrong,'url',{value:response.url});return wrong;};
  await assert.rejects(publicEvidence(oldPublicTask,'https://job.antonbase.com/',alias),/public_canonical_mismatch/);
  for (const [destination, error] of [
    [otherArticle, /public_redirect_target_mismatch/],
    ['https://docs.example.org/' + query, /public_redirect_target_mismatch/],
    ['https://docs.example.org/article/?version=1&lang=ja%2Bfoo', /public_redirect_target_mismatch/],
    ['https://docs.example.org/article/', /public_redirect_target_mismatch/],
    ['https://redirect.example.org/article' + query, /public_redirect_outside_site/],
    ['https://preview.docs-site.pages.dev/article' + query, /public_redirect_outside_site/],
    ['https://user@docs.example.org/article' + query, /public_redirect_outside_site/]
  ] as const) {
    requests.length = 0;
    globalThis.fetch = async (input, init) => {
      assert.equal(init?.redirect, 'manual');
      assert.equal(init?.headers, undefined);
      const url = String(input);
      requests.push(url);
      // The wrong page would have returned a valid 200 plus matching canonical.
      return url === target ? Response.redirect(destination, 302) : htmlAt(url);
    };
    await assert.rejects(publicEvidence(publicTask, site.productionUrl), error);
    assert.deepEqual(requests, [target]);
  }

  requests.length = 0;
  globalThis.fetch = async input => {
    requests.push(String(input));
    return htmlAt(otherArticle);
  };
  await assert.rejects(publicEvidence(publicTask, site.productionUrl), /public_response_url_mismatch/);
  assert.deepEqual(requests, [target]);

  requests.length = 0;
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    requests.push(url);
    assert.equal(init?.redirect, 'manual');
    return url === target ? Response.redirect(slashTarget, 308) : htmlAt(slashTarget);
  };
  assert.match(await publicEvidence(publicTask, site.productionUrl), /HTTP\/body\/canonical passed/);
  assert.deepEqual(requests, [target, slashTarget]);

  requests.length = 0;
  globalThis.fetch = async input => {
    const url = String(input);
    requests.push(url);
    return Response.redirect(url === target ? slashTarget : target, 308);
  };
  await assert.rejects(publicEvidence(publicTask, site.productionUrl), /public_redirect_loop/);
  assert.deepEqual(requests, [target, slashTarget]);

  requests.length = 0;
  await assert.rejects(publicEvidence({ ...publicTask, targetUrls: ['https://preview.docs-site.pages.dev/article'] }, site.productionUrl),
    /target_outside_registered_site/);
  assert.deepEqual(requests, []);
} finally {
  globalThis.fetch = existingFetch;
}
console.log('Publication verifier checks every Pages project page and only follows the exact target with optional trailing slash.');

const receiptSite = { status: 'active', repository: 'example/private-repo', productionUrl: 'https://docs.example.org/' };
const baseSha = 'a'.repeat(40);
const childSha = 'b'.repeat(40);
const completeReceipt = {
  id: 'fixture-task', repo: receiptSite.repository, status: 'completed' as const, resultCommitSha: baseSha,
  deploymentVerification: {
    status: 'verified' as const, deployedCommitSha: childSha, checkedAt: '2026-01-03T00:00:00.000Z',
    productionUrl: receiptSite.productionUrl, detail: 'public page passed; deployment=' + childSha
  }
};
const ancestry = async (repository: string, base: string, head: string) => {
  assert.equal(repository, receiptSite.repository);
  if (base === baseSha && head === childSha) return { status: 'ahead' };
  return { status: 'diverged' };
};
assert.equal(await hasCompleteVerifiedReceipt('fixture-task', completeReceipt, receiptSite, 'fixture-site', 'fixture-site', ancestry), true);
assert.equal(await hasCompleteVerifiedReceipt('fixture-task', {...completeReceipt,
  deploymentVerification:{...completeReceipt.deploymentVerification,deployedCommitSha:baseSha,detail:'deployment='+baseSha}},
  receiptSite, 'fixture-site', 'fixture-site', ancestry), true);
const unrelatedSha = 'c'.repeat(40);
const unrelated = {...completeReceipt,deploymentVerification:{...completeReceipt.deploymentVerification,deployedCommitSha:unrelatedSha,detail:'deployment='+unrelatedSha}};
assert.equal(await hasCompleteVerifiedReceipt('fixture-task', unrelated, receiptSite, 'fixture-site', 'fixture-site', ancestry), false);
assert.equal(await hasCompleteVerifiedReceipt('fixture-task', completeReceipt, receiptSite, 'fixture-site', 'other-site', ancestry), false);
for (const [field, value] of [
  ['id', 'another-task'], ['repo', 'another/repository'], ['resultCommitSha', 'bad'],
  ['deployedCommitSha', 'bad'], ['checkedAt', 'yesterday'],
  ['productionUrl', 'https://elsewhere.example/'], ['detail', 'missing deployment sha']
] as const) {
  const candidate = field === 'deployedCommitSha' || field === 'checkedAt' || field === 'productionUrl' || field === 'detail'
    ? {...completeReceipt,deploymentVerification:{...completeReceipt.deploymentVerification,[field]:value}}
    : {...completeReceipt,[field]:value};
  assert.equal(await hasCompleteVerifiedReceipt('fixture-task', candidate as Parameters<typeof hasCompleteVerifiedReceipt>[1], receiptSite, 'fixture-site', 'fixture-site', ancestry), false, field);
}
assert.equal(await hasCompleteVerifiedReceipt('fixture-task', {...completeReceipt,status:'in_progress'},receiptSite,'fixture-site','fixture-site',ancestry),false);
assert.equal(await hasCompleteVerifiedReceipt('fixture-task',completeReceipt,{...receiptSite,status:'inactive'},'fixture-site','fixture-site',ancestry),false);
assert.equal(await hasCompleteVerifiedReceipt('fixture-task',completeReceipt,receiptSite,'fixture-site','fixture-site',async()=>{throw Error('compare unavailable')}),false);
console.log('Selected receipts accept same SHA or proven descendant and reject unrelated SHA or changed task identity.');

// Cross-repository Contents comparisons must use the existing repository
// credential, not the central repo's deployment token. No retry with an
// alternative credential after an access error; no secret on public requests.
try {
  let calls = 0;
  let payload = {status:'ahead',ahead_by:34,behind_by:0};
  let status = 200;
  globalThis.fetch = async (input, init) => {
    calls++;
    assert.equal(String(input), `https://api.github.com/repos/example/private-repo/compare/${baseSha}...${childSha}`);
    assert.equal(init?.method, 'GET');
    assert.equal(init?.redirect, 'error');
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer fixture-repository-token');
    return Response.json(payload,{status});
  };
  const compare = () => comparePublicationCommits('example/private-repo',baseSha,childSha,'fixture-repository-token');
  assert.deepEqual(await compare(), {status:'ahead'});
  for (const bad of [
    {status:'diverged',ahead_by:34,behind_by:1},
    {status:'ahead',ahead_by:34,behind_by:1},
    {status:'ahead',ahead_by:0,behind_by:0}
  ]) {payload=bad;assert.deepEqual(await compare(),{status:'unproven'});}
  status=404;
  const before=calls;
  await assert.rejects(compare(), /GitHub commit comparison HTTP 404/);
  assert.equal(calls,before+1,'no retry with another credential');
  for(const repository of ['example/..','example/private-repo?x=1','https://elsewhere.example/repo']){
    await assert.rejects(comparePublicationCommits(repository,baseSha,childSha,'fixture-repository-token'),/Invalid publication comparison identity/);
  }
  await assert.rejects(comparePublicationCommits('example/private-repo','bad',childSha,'fixture-repository-token'),/Invalid publication comparison identity/);
  assert.equal(calls,before+1);
} finally { globalThis.fetch=existingFetch; }
console.log('Private-repository ancestry proof uses the existing scoped Contents credential and fails closed.');


const mapTarget='https://docs.example.org/sitemap-index.xml';
const mapChild='https://docs.example.org/sitemap-0.xml';
const pageTarget='https://docs.example.org/article/';
const mapNS='http://www.sitemaps.org/schemas/sitemap/0.9';
const mapIndex='<sitemapindex xmlns="'+mapNS+'"><sitemap><loc>'+mapChild+'</loc></sitemap></sitemapindex>';
const mapBody='<urlset xmlns="'+mapNS+'"><url><loc>'+pageTarget+'</loc></url></urlset>';
const mixedTask={targetUrls:[mapTarget,pageTarget],acceptanceChecks:[]};
let childMedia='application/xml';
let childBody=mapBody;
function xmlAt(url:string,body:string,media='application/xml') {
  const response=new Response(body,{headers:{'content-type':media}});
  Object.defineProperty(response,'url',{value:url});
  return response;
}
try {
  requests.length=0;
  globalThis.fetch=async(input,init)=>{
    const url=String(input);
    requests.push(url);
    assert.equal(init?.headers,undefined);
    if(url===mapTarget)return xmlAt(url,mapIndex);
    if(url===mapChild)return xmlAt(url,childBody,childMedia);
    return htmlAt(url);
  };
  assert.match(await publicEvidence(mixedTask,site.productionUrl),/1 sitemap XML target/);
  assert.deepEqual(requests,[mapTarget,mapChild,pageTarget]);
  childMedia='text/html';
  await assert.rejects(publicEvidence(mixedTask,site.productionUrl),/public_sitemap_http_or_content_type/);
  childMedia='application/xml';
  childBody=mapBody.replace(pageTarget,'https://docs.example.org/other/');
  await assert.rejects(publicEvidence(mixedTask,site.productionUrl),/Sitemap companion indexability mismatch/);
  childBody=mapBody.replace(pageTarget,'https://elsewhere.example/article/');
  await assert.rejects(publicEvidence(mixedTask,site.productionUrl),/outside registered site/);
} finally {globalThis.fetch=existingFetch;}
console.log('Publication XML target and child verification regression passed');


// Production acceptance must mean the same actual link destination as
// generated-page CI, not a coincidental string in the served document.
const anchorPage = 'https://docs.example.org/anchor-check/';
const requiredAnchor = 'https://docs.example.org/category/%E7%94%9F%E8%96%AC/';
const anchorTask = {targetUrls:[anchorPage],acceptanceChecks:[{url:anchorPage,containsText:'Required text',internalLinks:[requiredAnchor]}]};
let anchorMarkup = '<a href="/category/生薬">guide</a>';
try {
  globalThis.fetch = async (input,init) => {
    assert.equal(String(input),anchorPage);
    assert.equal(init?.headers,undefined);
    const response = new Response('<link rel="canonical" href="'+anchorPage+'"><main>Required text '+ 'body '.repeat(100)+anchorMarkup+'</main>',{headers:{'content-type':'text/html'}});
    Object.defineProperty(response,'url',{value:anchorPage});
    return response;
  };
  await publicEvidence(anchorTask,site.productionUrl);
  anchorMarkup = '<a href="/category/%e7%94%9f%e8%96%ac/">guide</a>';
  await publicEvidence(anchorTask,site.productionUrl);
  for (const wrong of [
    requiredAnchor,
    '<a href="https://elsewhere.example/category/生薬/">wrong host</a>',
    '<a href="/category/生薬/?wrong=1">wrong query</a>',
    '<a data-href="/category/生薬/">not a link</a>',
    '<!-- <a href="/category/生薬/">comment</a> -->',
    '<script>const fake = \'<a href="/category/生薬/">fake</a>\';</script>',
    '<template><a href="/category/生薬/">not active</a></template>'
  ]) {
    anchorMarkup=wrong;
    await assert.rejects(publicEvidence(anchorTask,site.productionUrl),/public_internal_link_missing/);
  }
} finally {globalThis.fetch=existingFetch;}
console.log('Publication link acceptance matches actual anchors and generated CI URL identity');


// An ordinary two-hour sweep may defer only the exact current immutable Pages
// release and exact failed scope. There is no new successful receipt.
const settledSite={id:'settled-site',status:'active',repository:'example/private-repo',productionUrl:'https://docs.example.org/',deploymentProvider:'cloudflare_pages'};
const settledUrl=settledSite.productionUrl+'article/';
const settledTask={id:'settled-task',siteId:settledSite.id,repo:settledSite.repository,status:'completed',completedAt:'2026-01-02T00:00:00.000Z',
  resultCommitSha:sha,executionClaim:null,gitOperationCheckpoint:{phase:'handed_off'},deliveryHandoff:{state:'merged'},targetUrls:[settledUrl],
  acceptanceChecks:[{url:settledUrl,containsText:'from the date of manufacture',internalLinks:[]}],
  deploymentVerification:{status:'failed',checkedAt:'2026-01-04T00:00:00.000Z',productionUrl:settledSite.productionUrl,
    deployedCommitSha:sha,detail:'public_acceptance_text_missing'}};
const pagesRelease={sha,at:'2026-01-03T00:00:00.123456Z',pagesDeploymentId:'11111111-1111-4111-8111-111111111111'};
const nextSweep=Date.parse('2026-01-05T00:00:00Z');
const detail=boundLiteralFailureDetail(settledTask,settledSite,pagesRelease)!;
assert.match(detail,/^public_acceptance_text_missing; pagesDeployment=[a-f0-9-]+; deployedAt=2026-01-03T00:00:00\.123456000Z; scope=[a-f0-9]{64}$/);
assert.equal(unchangedSettledLiteralFailure(settledTask,settledSite,pagesRelease,nextSweep),false,'legacy record lacks bound release');
const storedFailure={...settledTask,deploymentVerification:{...settledTask.deploymentVerification,detail}};
assert.equal(unchangedSettledLiteralFailure(storedFailure,settledSite,pagesRelease,nextSweep),true);
assert.equal(storedFailure.deploymentVerification.status,'failed');
const lastRealCheck=Date.parse(storedFailure.deploymentVerification.checkedAt);
assert.equal(unchangedSettledLiteralFailure(storedFailure,settledSite,pagesRelease,lastRealCheck+LITERAL_FAILURE_MAX_SKIP_MS-1),true);
assert.equal(unchangedSettledLiteralFailure(storedFailure,settledSite,pagesRelease,lastRealCheck+LITERAL_FAILURE_MAX_SKIP_MS),false);
assert.equal(settledLiteralFailureAge(storedFailure,settledSite,pagesRelease,lastRealCheck+LITERAL_FAILURE_MAX_SKIP_MS),LITERAL_FAILURE_MAX_SKIP_MS);
// Daily 04:13 can rotate onto exactly the same half for 24 stable due tasks.
// Even those never chosen by daily must not be skipped when ordinary selects them
// beyond the actual receipt age limit. The bounded batch itself is unchanged.
const dailyClock=Date.parse('2026-01-05T04:13:00Z');
const rotation24=Array.from({length:24},(_,i)=>{
 const t={...settledTask,id:'rotation-'+String(i).padStart(2,'0')};
 return {...t,deploymentVerification:{...t.deploymentVerification,detail:boundLiteralFailureDetail(t,settledSite,pagesRelease)!}};
});
const firstDaily=duePublicationBatch(rotation24,dailyClock,12),secondDaily=duePublicationBatch(rotation24,dailyClock+86_400_000,12);
assert.deepEqual(firstDaily.map(t=>t.id),secondDaily.map(t=>t.id));
const routine=duePublicationBatch(rotation24,dailyClock+86_400_000+2*60*60*1000,12);
assert.equal(routine.every(t=>!firstDaily.some(d=>d.id===t.id)&&!unchangedSettledLiteralFailure(t,settledSite,pagesRelease,dailyClock+86_400_000+2*60*60*1000)),true);
assert.equal(unchangedSettledLiteralFailure(storedFailure,settledSite,{...pagesRelease,at:'2026-01-03T00:00:00.123456000+00:00'},nextSweep),true);
for(const changed of [
  {...pagesRelease,pagesDeploymentId:'22222222-2222-4222-8222-222222222222'},
  {...pagesRelease,pagesDeploymentId:undefined},
  {...pagesRelease,at:'2026-01-03T00:00:00.123457Z'},
  {...pagesRelease,at:'2026-02-31T00:00:00Z'},
  {...pagesRelease,at:'2026-01-05T00:00:00Z'},
  {...pagesRelease,sha:'b'.repeat(40)},
])assert.equal(unchangedSettledLiteralFailure(storedFailure,settledSite,changed,nextSweep),false);
for(const changed of [
  {...storedFailure,status:'cancelled'}, {...storedFailure,resultCommitSha:'b'.repeat(40)},
  {...storedFailure,executionClaim:{}}, {...storedFailure,gitOperationCheckpoint:{phase:'review_required'}},
  {...storedFailure,targetUrls:[settledUrl,settledUrl]}, {...storedFailure,targetUrls:[settledUrl+'?x=1']},
  {...storedFailure,acceptanceChecks:[]}, {...storedFailure,acceptanceChecks:[{url:settledUrl,containsText:'different',internalLinks:[]}]},
  {...storedFailure,deploymentVerification:{...storedFailure.deploymentVerification,status:'pending'}},
  {...storedFailure,deploymentVerification:{...storedFailure.deploymentVerification,status:'verified'}},
  {...storedFailure,deploymentVerification:{...storedFailure.deploymentVerification,checkedAt:'2026-01-03T00:00:00.123455999Z'}},
  {...storedFailure,deploymentVerification:{...storedFailure.deploymentVerification,checkedAt:'2026-02-31T00:00:00Z'}},
  {...storedFailure,deploymentVerification:{...storedFailure.deploymentVerification,checkedAt:'2026-01-07T00:00:00Z'}},
  {...storedFailure,deploymentVerification:{...storedFailure.deploymentVerification,detail:'public_internal_link_missing'}},
  {...storedFailure,deploymentVerification:{...storedFailure.deploymentVerification,productionUrl:'https://elsewhere.example/'}},
])assert.equal(unchangedSettledLiteralFailure(changed,settledSite,pagesRelease,nextSweep),false);
for(const changed of [
  {...settledSite,repository:'other/repo'}, {...settledSite,id:'other'}, {...settledSite,status:'paused'},
  {...settledSite,deploymentProvider:'other'}, {...settledSite,productionUrl:'https://elsewhere.example/'},
])assert.equal(unchangedSettledLiteralFailure(storedFailure,changed,pagesRelease,nextSweep),false);
// Actual provider adapter carries the optional deployment ID only for
// explicit CF Pages; the existing ancestry and binding checks remain.
try{
  current={...project,canonical_deployment:{...canonical,id:pagesRelease.pagesDeploymentId}};
  requests.length=0;
  globalThis.fetch=async input=>{const url=String(input);requests.push(url);assert.equal(url,projects+'/docs-site');return Response.json({success:true,result:current});};
  assert.deepEqual(await productionDeployment(task,{...site,deploymentProvider:'cloudflare_pages'}),{sha,at:finishedAt,pagesDeploymentId:pagesRelease.pagesDeploymentId});
  assert.deepEqual(requests,[projects+'/docs-site']);
  globalThis.fetch=async input=>htmlAt(String(input));
  await assert.rejects(publicEvidence(settledTask,settledSite.productionUrl),/public_acceptance_text_missing/);
}finally{globalThis.fetch=existingFetch;}
console.log('Publication literal failure: legacy unbound, exact same release only; changed deployment ID/time/SHA, task, scope, provider and invalid time retain ordinary proof.');
