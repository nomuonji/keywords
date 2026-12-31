import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { measurementCandidate } from './site-measurement-registry.js';
import type { SiteRecord } from '../packages/db/src/site-operations-schema.js';

// Domain properties, URL-prefix properties, missing GSC and stable bindings.
const site = (id: string, overrides: Partial<SiteRecord> = {}) => ({
  id,
  name: id,
  status: 'active',
  revision: 1,
  localProjectId: null,
  productionUrl: `https://${id}.antonbase.com/`,
  searchConsoleProperty: 'sc-domain:antonbase.com',
  repository: `nomuonji/${id}`,
  deploymentProvider: 'other',
  siteShape: 'article',
  ga4PropertyId: null,
  siteConceptId: null,
  createdAt: '2026-10-01T00:00:00Z',
  updatedAt: '2026-10-01T00:00:00Z',
  ...overrides
}) as SiteRecord;

const first = measurementCandidate(site('new-blog'));
assert.equal(first.job?.siteId, 'new-blog');
assert.equal(first.job?.domain, 'new-blog.antonbase.com');
assert.equal(first.job?.gscProperty, 'sc-domain:antonbase.com');
assert.equal(first.needsLink, true);
assert.match(first.job!.projectId, /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/);
assert.equal(measurementCandidate(site('new-blog')).job?.projectId, first.job?.projectId);
assert.notEqual(measurementCandidate(site('another-blog')).job?.projectId, first.job?.projectId);

const old = measurementCandidate(site('bloom-life', { localProjectId: '116982be-0439-436f-892f-d80cd6de67e5' }));
assert.equal(old.job?.projectId, '116982be-0439-436f-892f-d80cd6de67e5');
assert.equal(old.needsLink, false);

const prefix = measurementCandidate(site('manner', { searchConsoleProperty: 'https://manner.antonbase.com/' }));
assert.equal(prefix.job?.gscProperty, 'https://manner.antonbase.com/');

assert.equal(measurementCandidate(site('no-gsc', { searchConsoleProperty: null })).reason, 'gsc_property_not_registered');
assert.equal(measurementCandidate(site('draft', { status: 'building' })).reason, 'not_active');
assert.equal(measurementCandidate(site('unsafe', { productionUrl: 'http://localhost/' })).reason, 'invalid_production_url');
console.log('site measurement registry smoke passed: dynamic sites, preserved bindings, stable IDs, GSC eligibility');

// Deployment-time contract of the single regular editorial acquisition job.
// Push/default dispatch remain measurement-only. The owner may explicitly
// advance the same daily allocation, without changing its admission/serialization.
const workflow=readFileSync(new URL('../.github/workflows/site-measurement.yml',import.meta.url),'utf8');
// Only code used by the push measurement lane should trigger its all-site scan.
// Public triage code is exercised by CI and runs through the existing schedule or owner recovery.
const measurementPushPaths=workflow.match(/^  push:\n([\s\S]*?)(?=^  schedule:)/m)?.[1].match(/^      - '[^'\n]+'$/gm)?.map(line=>line.trim().slice(3,-1));
assert.deepEqual(measurementPushPaths,[
  'packages/commands/src/bing-webmaster.ts',
  'packages/commands/src/bing-dns-proof.ts',
  'packages/commands/src/editorial-source-scan.ts',
  'packages/commands/src/seo-planning-digest-refresh.ts',
  'scripts/site-measurement-batch.ts',
]); // Schedule-only changes must not trigger another all-site measurement.
assert.ok(!measurementPushPaths?.includes('.github/workflows/site-measurement.yml'));
const cronLines=workflow.match(/^\s*- cron: '[^'\n]+'$/gm)??[];
assert.equal(cronLines.length,1);
assert.equal(cronLines[0].trim(),"- cron: '23 8 * * *'");
const scheduled=workflow.match(/^  schedule:\n([\s\S]*?)(?=^\S)/m);
assert.ok(scheduled?.[1].includes(cronLines[0].trim()));
const editorial=workflow.match(/^      - name: Prepare public editorial review queue across active sites\n([\s\S]*?)(?=^      - name:)/m);
assert.ok(editorial);
const predicate=editorial[1].match(/^        if: (.+)$/m)?.[1];
assert.equal(predicate,"github.event_name == 'schedule' || (github.event_name == 'workflow_dispatch' && inputs.editorial_recovery_day != '' && github.repository == 'nomuonji/keywords' && github.ref == 'refs/heads/main' && github.actor == 'nomuonji' && github.triggering_actor == 'nomuonji')");
assert.match(workflow,/^  workflow_dispatch:\n    inputs:\n      editorial_recovery_day:\n        description: '[^'\n]+'\n        type: string\n        default: ''$/m);
assert.match(editorial[1],/^          EDITORIAL_EXPECTED_UTC_DAY: \$\{\{ github\.event_name == 'workflow_dispatch' && inputs\.editorial_recovery_day \|\| '' \}\}$/m);
assert.match(editorial[1],/^          EDITORIAL_TRIGGERING_ACTOR: \$\{\{ github\.triggering_actor \}\}$/m);
const measurement=workflow.match(/^      - name: Discover and measure active GSC-connected Sites Operator sites\n([\s\S]*)$/m);
assert.ok(measurement);
const measurementPredicate=measurement[1].match(/^        if: (.+)$/m)?.[1];
assert.equal(measurementPredicate,"github.event_name != 'workflow_dispatch' || inputs.editorial_recovery_day == ''");
assert.match(workflow,/^      - name: Write Google service account file\n        if: github\.event_name != 'workflow_dispatch' \|\| inputs\.editorial_recovery_day == ''$/m);
// Execute the exact narrow workflow expressions against event contexts (no IO).
const owner={repository:'nomuonji/keywords',ref:'refs/heads/main',actor:'nomuonji',triggering_actor:'nomuonji'};
const decision=(event_name:string,day:string,patch:Record<string,string>={})=>{
  const context={github:{...owner,event_name,...patch},inputs:{editorial_recovery_day:day}};
  return [runInNewContext(predicate!,context),runInNewContext(measurementPredicate!,context)];
};
assert.deepEqual(decision('schedule',''),[true,true]);
assert.deepEqual(decision('push',''),[false,true]);
assert.deepEqual(decision('workflow_dispatch',''),[false,true]);
assert.deepEqual(decision('workflow_dispatch','2026-12-28'),[true,false]);
for(const patch of [{repository:'foreign/keywords'},{ref:'refs/heads/other'},{actor:'other'},{triggering_actor:'other'}] as Record<string,string>[])
  assert.deepEqual(decision('workflow_dispatch','2026-12-28',patch),[false,false]);
// The actual pre-CAS guard runs before the budget document read/write.
const batch=readFileSync(new URL('./editorial-public-triage-batch.ts',import.meta.url),'utf8');
const guard=batch.slice(batch.indexOf("if(process.env.GITHUB_EVENT_NAME==='workflow_dispatch'&&"),batch.indexOf("const budgetPath="));
assert.ok(guard.length>0);
assert.ok(batch.indexOf("const budgetPath=")<batch.indexOf("const admitted=await claimEditorialBudgetDay"));
const env={GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_REPOSITORY:owner.repository,GITHUB_REF:owner.ref,GITHUB_ACTOR:owner.actor,EDITORIAL_TRIGGERING_ACTOR:owner.triggering_actor,EDITORIAL_EXPECTED_UTC_DAY:'2026-12-28'};
const guardAllowed=(patch:Record<string,string>,budgetDay='2026-12-28')=>{
  let exited=false;
  runInNewContext(guard,{budgetDay,console:{log:()=>{}},process:{env:{...env,...patch},exit:(code:number)=>{assert.equal(code,0);exited=true;}}});
  return !exited;
};
assert.equal(guardAllowed({}),true);
for(const day of ['', '2026-12-27','2026-12-29','2026-02-30',' 2026-12-28','2026-12-28T00:00:00Z'])
  assert.equal(guardAllowed({EDITORIAL_EXPECTED_UTC_DAY:day}),false);
for(const patch of [{GITHUB_REPOSITORY:'foreign/keywords'},{GITHUB_REF:'refs/heads/other'},{GITHUB_ACTOR:'other'},{EDITORIAL_TRIGGERING_ACTOR:'other'}] as Record<string,string>[])
  assert.equal(guardAllowed(patch),false);
assert.equal(guardAllowed({},'2026-12-29'),false);
assert.equal(guardAllowed({GITHUB_EVENT_NAME:'schedule',EDITORIAL_EXPECTED_UTC_DAY:''}),true);
assert.match(batch,/if\(process\.env\.GITHUB_EVENT_NAME==='workflow_dispatch'&&editorialBudgetDay\(new Date\(\)\)!==budgetDay\)throw Error\('manual_allocation_day_changed'\);\n  const precondition=/);

assert.match(editorial[1],/^        run: npx tsx scripts\/editorial-public-triage-batch\.ts$/m);
assert.match(workflow,/^concurrency:\n  group: site-measurement\n  cancel-in-progress: false$/m);
const cronMatch=cronLines[0].match(/- cron: '(\d+) (\d+) \* \* \*'/);
assert.ok(cronMatch);
const cronMinute=Number(cronMatch[2])*60+Number(cronMatch[1]);
assert.equal(24*60-cronMinute,937); // 180 minutes more than the 11:23 slot
// The actual Dec 28 event arrived after 531m10s. Model that observed delay
// against each nominal slot; this does not predict future GitHub delivery.
const observedDelay=Date.parse('2026-12-29T00:14:10Z')-Date.parse('2026-12-28T15:23:00Z');
assert.equal(observedDelay,531*60_000+10_000);
assert.equal((24*60-cronMinute)*60_000-observedDelay,(405*60+50)*1000);
// The reset is approximate; these are nominal slot margins, not a quota guarantee.
assert.equal(cronMinute-8*60,23); // Pacific standard midnight
assert.equal(cronMinute-7*60,83); // Pacific daylight midnight
// The two Dec 29–30 UTC runs were created about 454 and 430 minutes late.
// Model those recorded delays against the new slot, not as forecasts.
assert.deepEqual([454,430].map(delay=>cronMinute+delay),[15*60+57,15*60+33]);
const controller=readFileSync(new URL('../.github/workflows/seo-delivery-controller.yml',import.meta.url),'utf8');
assert.match(controller,/^    - cron: '17 \*\/2 \* \* \*'$/m);
assert.equal((cronMinute-17)%120,6); // after prior nominal sweep; 114 min before next
console.log('site measurement schedule smoke passed: one daily off-hour trigger, 937-minute UTC lead, existing quota, dispatch and concurrency guards');
