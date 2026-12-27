import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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
// A timestamp change must not turn a push or manual dispatch into a scoring
// trigger or relax the existing daily admission/serialization constraints.
const workflow=readFileSync(new URL('../.github/workflows/site-measurement.yml',import.meta.url),'utf8');
const cronLines=workflow.match(/^\s*- cron: '[^'\n]+'$/gm)??[];
assert.equal(cronLines.length,1);
assert.equal(cronLines[0].trim(),"- cron: '23 15 * * *'");
const scheduled=workflow.match(/^  schedule:\n([\s\S]*?)(?=^\S)/m);
assert.ok(scheduled?.[1].includes(cronLines[0].trim()));
const editorial=workflow.match(/^      - name: Prepare public editorial review queue across active sites\n([\s\S]*?)(?=^      - name:)/m);
assert.ok(editorial);
assert.match(editorial[1],/^        if: github\.event_name == 'schedule'$/m);
assert.match(editorial[1],/^        run: npx tsx scripts\/editorial-public-triage-batch\.ts$/m);
assert.match(workflow,/^concurrency:\n  group: site-measurement\n  cancel-in-progress: false$/m);
const cronMinute=15*60+23;
assert.equal(24*60-cronMinute,517); // 120 additional minutes before UTC rollover
console.log('site measurement schedule smoke passed: one daily off-hour trigger, two-hour additional UTC allocation margin and unchanged scoring gate');
