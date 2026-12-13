// One bounded read-only hosted proof for the exact previously reviewed draft.
// Never dispatch a delivery, modify a Task, configure a mapping, or publish.
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import type { SeoTaskRecord } from '../packages/db/src/site-operations-schema.js';

const repo='nomuonji/moteru-lab';
const id='c430b137-2254-4207-acb0-d767451f38f6';
const siteId='moteru-lab';
const head='c975e88669b5c0ab5ee2a3fb1b3b541513885254';
const main='7cc4b9c8c0c8da158de4705e5b6b406c50a3a7fb';
const origin='https://mote.antonbase.com';
const url=origin+'/articles/line-timing';
const sourcePath='app/articles/line-timing/page.tsx';
const expectedBlob='35358e654aab33abf3dce2b22c67888e84d71a32';
const mapping=JSON.stringify({repo,siteId,origin});
const token=process.env.SEO_DELIVERY_GITHUB_TOKEN?.trim();
async function read(path:string) {
  if(!token)throw Error('Git read credential missing');
  const response=await fetch('https://api.github.com/repos/'+repo+path,{
    headers:{authorization:'Bearer '+token,accept:'application/vnd.github+json','x-github-api-version':'2022-11-28'},
    redirect:'error',signal:AbortSignal.timeout(15000)
  });
  if(!response.ok)throw Error('Git evidence unavailable');
  return response.json();
}
async function validateRemote() {
  const [p,m]=await Promise.all([read('/pulls/13'),read('/git/ref/heads/main')]);
  if(p.number!==13||p.state!=='open'||p.merged!==false||p.draft!==false||
    p.head?.sha!==head||p.head?.repo?.full_name!==repo||
    p.base?.ref!=='main'||p.base?.repo?.full_name!==repo||
    m.ref!=='refs/heads/main'||m.object?.sha!==main)
    throw Error('Pinned managed article PR or main changed');
}
async function build() {
  // Only the exact target source is read. Derive the expected text from its
  // verified Git blob, not from an unpublished article copied to public CI.
  const f=await read('/contents/'+sourcePath+'?ref='+head);
  if(f.type!=='file'||f.path!==sourcePath||f.sha!==expectedBlob||f.encoding!=='base64'||typeof f.content!=='string')
    throw Error('Article blob mismatch');
  const bytes=Buffer.from(f.content,'base64');
  if(bytes.length>100000||createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex')!==expectedBlob)
    throw Error('Article content hash mismatch');
  const headings=[...bytes.toString('utf8').matchAll(/<h2>([^<]{8,100})<\/h2>/g)].map(m=>m[1]);
  if(headings.length!==6||new Set(headings).size!==6)throw Error('Expected article headings missing');
  if(process.env.SEO_VINEXT_BUILD_PROFILE!==mapping)throw Error('Ephemeral proof mapping mismatch');
  const task={repo,siteId,targetUrls:[url],acceptanceChecks:headings.map(containsText=>({
    url,containsText,internalLinks:[origin+'/articles/after-date-line']
  }))} as SeoTaskRecord;
  const moduleUrl=new URL('./.seo-vinext-proof-verifier.ts',import.meta.url).href;
  const verifier=await import(moduleUrl);
  await verifier.verifySeoSiteBuild(task,head);
}
async function mainProof() {
  const {seoTaskGet,siteRegistryGet}=await import('../packages/commands/src/remote-site-operations.js');
  const [task,site]=await Promise.all([seoTaskGet({id}),siteRegistryGet({id:siteId})]);
  if(task.revision!==21||task.repo!==repo||task.siteId!==siteId||task.status!=='in_progress'||
      task.deliveryHandoff.state!=='pr_open'||task.deliveryHandoff.prNumber!==13||
      task.deliveryHandoff.headSha!==head||task.targetUrls.length!==1||task.targetUrls[0]!==url||
      site.id!==siteId||site.status!=='active'||site.repository!==repo||
      new URL(site.productionUrl).origin!==origin)
    throw Error('Registered managed article identity changed');
  await validateRemote();
  console.log('Exact managed article and registry identity confirmed; starting isolated proof.');
  // No Firebase/Cloudflare credentials or publication settings enter the
  // verifier child. The existing Git credential is only used for source reads
  // and is not forwarded into the site's Docker containers.
  const env:NodeJS.ProcessEnv={PATH:process.env.PATH,HOME:process.env.HOME,
    GITHUB_WORKSPACE:process.env.GITHUB_WORKSPACE,CI:'1',
    SEO_DELIVERY_GITHUB_TOKEN:token,SEO_VINEXT_BUILD_PROFILE:mapping};
  const child=spawnSync(process.execPath,['--import','tsx',fileURLToPath(import.meta.url),'--build'],{
    env,stdio:['ignore','ignore','ignore'],timeout:16*60*1000
  });
  if(child.error||child.status!==0)throw Error('Isolated managed article build/HTML verification failed');
  const [afterTask,afterSite]=await Promise.all([seoTaskGet({id}),siteRegistryGet({id:siteId})]);
  await validateRemote();
  if(!isDeepStrictEqual(task,afterTask)||!isDeepStrictEqual(site,afterSite))throw Error('Task or registry changed during proof');
  console.log('VINEXT_HOSTED_PROOF_PASS: exact draft verifier 74a186073e2593c989e40e7956d2d82eee732e1a; site head '+head+
    '; isolated locked build, HTTP 200 HTML, exact canonical, six source-derived headings and related internal link; Task and registry unchanged. No merge, activation or publication.');
}
try {
  if(process.argv.length===3&&process.argv[2]==='--build')await build();
  else if(process.argv.length===2)await mainProof();
  else throw Error('Unexpected proof arguments');
} catch {
  // No private HTML, source or command stderr may reach public workflow logs.
  console.error('Pinned Vinext hosted proof did not complete successfully.');
  process.exitCode=1;
}
