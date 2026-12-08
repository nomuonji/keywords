import assert from 'node:assert/strict';
import {createEditorialTriage,createWorkflowTokenProvider,publicArticleUrl,publicExcerpt,selectPages} from '../packages/commands/src/editorial-public-triage.js';
const origin='https://example.antonbase.com',urls=Array.from({length:6},(_,i)=>origin+'/blog/'+i);
const sample='Public reader guidance with specific examples. '.repeat(20);
assert.equal(publicArticleUrl(origin+'/admin/private',origin),null);
assert.equal(publicArticleUrl(origin+'/%61dmin/private',origin),null);
assert.equal(publicArticleUrl(origin+'/blog/%E0',origin),null);
assert.equal(publicArticleUrl(origin+'/blog/a?token=x',origin),null);
assert.equal(publicArticleUrl('https://other.antonbase.com/blog/a',origin),null);
assert.equal(publicExcerpt('<main>'+sample+' email a@example.com</main>'),null);
assert.equal(publicExcerpt('<meta name="robots" content="noindex"><article>'+sample+'</article>'),null);
assert.ok(!publicExcerpt('<article>'+sample+'<script>private</script></article>')?.includes('private'));
assert.deepEqual(selectPages(urls,urls[3]),[urls[4],urls[5],urls[0],urls[1]]);
let calls=0,provider=0,mode='ok';
const fetcher:typeof fetch=async(input,init)=>{
  calls++;
  const url=String(input);
  if(url.startsWith(origin)){assert.equal(init?.redirect,'manual');assert.equal((init?.headers as any)?.authorization,undefined);return new Response('<article>'+sample+'</article>',{headers:{'content-type':'text/html'}});}
  provider++;assert.match(url,/my-portal-agent.netlify.app\/internal\/editorial-triage$/);const body=JSON.parse(String(init?.body));
  assert.equal((init?.headers as any).authorization,'Bearer fixture-jwt');assert.ok(!JSON.stringify(body).includes(origin));assert.equal(body.excerpts.length,4);assert.equal(body.nonSensitive,true);
  if(mode==='denied')return new Response('',{status:403});
  const results=body.excerpts.map(()=>({valueRisk:mode==='invalid'?2:.8,claimRisk:.3}));
  return Response.json({mode:'advisory',advisoryOnly:true,results});
};
const scan=createEditorialTriage({tokenProvider:async()=> 'fixture-jwt',freeOnly:'confirmed-free'},fetcher);
assert.equal((await createEditorialTriage({},fetcher)(origin,urls)).status,'skipped');assert.equal(calls,0);
const first=await scan(origin,urls);assert.equal(first.scored,4);assert.equal(first.queue.length,4);assert.equal(first.cursor,urls[3]);assert.doesNotMatch(JSON.stringify(first),/Public reader guidance|test/);
const second=await scan(origin,urls,first);assert.equal(second.queue.length,6);assert.equal(second.cursor,urls[1]);
mode='invalid';const invalid=await scan(origin,urls,second);assert.equal(invalid.status,'failed');assert.deepEqual(invalid.queue,second.queue);assert.equal(invalid.cursor,second.cursor);
mode='denied';assert.equal((await scan(origin,urls,second)).reason,'portal_http_403');const count=provider;assert.equal((await scan(origin,urls,second)).reason,'run_budget_or_provider_stop');assert.equal(provider,count);
console.log('Editorial triage: public-only boundary, bounded rotation, durable shortlist, invalid-response and credential circuit tested');

let oidcCalls=0;
const tokenFetcher:typeof fetch=async(url,opt)=>{oidcCalls++;const u=new URL(String(url));assert.equal(u.hostname,'pipelines.actions.githubusercontent.com');assert.equal(u.searchParams.get('audience'),'my-portal:editorial-triage:v1');assert.equal((opt?.headers as any).authorization,'Bearer request-token');return Response.json({value:'a.b.c'});};
const provide=createWorkflowTokenProvider(tokenFetcher,{ACTIONS_ID_TOKEN_REQUEST_URL:'https://pipelines.actions.githubusercontent.com/token?x=1',ACTIONS_ID_TOKEN_REQUEST_TOKEN:'request-token'});
assert.equal(await provide(),'a.b.c');assert.equal(await provide(),'a.b.c');assert.equal(oidcCalls,1);
await assert.rejects(()=>createWorkflowTokenProvider(tokenFetcher,{ACTIONS_ID_TOKEN_REQUEST_URL:'https://evil.example/token',ACTIONS_ID_TOKEN_REQUEST_TOKEN:'request-token'})());
assert.equal(oidcCalls,1);
assert.ok(Buffer.byteLength(publicExcerpt('<article>'+'これは具体的な公開記事の例です。'.repeat(500)+'</article>')!)<=3000);

const beforeSensitive=calls;
assert.equal((await scan('https://en.chon-mage.com',['https://en.chon-mage.com/blog/profile'])).reason,'local_or_sanitized_review_required');
assert.equal(calls,beforeSensitive);
