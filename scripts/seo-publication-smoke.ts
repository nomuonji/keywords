import assert from 'node:assert/strict';
import { matchingPagesProject, completedProductionPagesDeployment, duePublicationBatch, publicationTargetIds, publicationWaitBudget } from './seo-publication-evidence.js';

const repo = {name:'job-world',source:{config:{owner:'nomuonji',repo_name:'job-world'}},domains:['job.antonbase.com']};
const whisky = {name:'whisky-en',source:{config:{owner:'nomuonji',repo_name:'whisky-media-en'}},domains:['whisky-en.antonbase.com']};
assert.equal(matchingPagesProject([repo,whisky],'nomuonji/job-world','job.antonbase.com')?.name,'job-world');
assert.equal(matchingPagesProject([repo,whisky],'nomuonji/whisky-media-en','whisky-en.antonbase.com')?.name,'whisky-en');
assert.equal(matchingPagesProject([repo,whisky],'other/repository','job.antonbase.com')?.name,'job-world');
assert.equal(matchingPagesProject([repo,whisky],'other/repository','not-registered.example'),null);
assert.equal(matchingPagesProject([repo,{...repo,name:'ambiguous'}],'nomuonji/job-world','job.antonbase.com'),null);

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

assert.deepEqual(publicationTargetIds(undefined), []);
assert.deepEqual(publicationTargetIds('task_1,task-2,task_1'), ['task_1', 'task-2']);
assert.throws(() => publicationTargetIds('task_1,../main'), /Invalid immediate publication/);
assert.throws(() => publicationTargetIds(Array.from({length:11}, (_, i) => 'task_'+i).join(',')), /Invalid immediate publication/);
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
const { productionDeployment } = await import('./seo-publication-verifier.js');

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
const existingFetch = globalThis.fetch;
globalThis.fetch = async input => {
  const url = String(input);
  requests.push(url);
  if (url === projects) return Response.json({ success: true, result: [{ ...project, canonical_deployment: null }] });
  if (url === projects + '/docs-site') return Response.json({ success: true, result: current });
  if (url === githubDeployments) return new Response(null, { status: 404 });
  assert.fail('Unexpected request to ' + url);
};
try {
  assert.deepEqual(await productionDeployment(task, site), { sha, at: finishedAt });
  assert.deepEqual(requests, [projects, projects + '/docs-site']);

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
  assert.ok(requests.every(url => url === projects || url === projects + '/docs-site'));

  requests.length = 0;
  await assert.rejects(productionDeployment(task, { ...site, productionUrl: 'https://elsewhere.example.org/' }),
    /GitHub deployment evidence HTTP 404/);
  assert.deepEqual(requests, [githubDeployments]);
  requests.length = 0;
  current = { ...project, source: { type: 'github', config: { owner: 'another', repo_name: 'private-repo' } } };
  await assert.rejects(productionDeployment(task, site), /GitHub deployment evidence HTTP 404/);
  assert.deepEqual(requests, [projects + '/docs-site', githubDeployments]);
  requests.length = 0;
  await assert.rejects(productionDeployment(task, { ...site, deploymentProvider: 'vercel' }),
    /GitHub deployment evidence HTTP 404/);
  assert.deepEqual(requests, [githubDeployments]);
} finally {
  globalThis.fetch = existingFetch;
}
console.log('An unclassified GitHub Pages integration proves the exact deployed commit and keeps polling a bound project.');
