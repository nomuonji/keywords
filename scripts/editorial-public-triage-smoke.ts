import assert from 'node:assert/strict';
import {createEditorialTriage,publicArticleUrl,publicExcerpt,selectPages} from '../packages/commands/src/editorial-public-triage.js';
const origin='https://example.antonbase.com',urls=Array.from({length:6},(_,i)=>origin+'/blog/'+i);
const sample='Public reader guidance with specific examples. '.repeat(20);
assert.equal(publicArticleUrl(origin+'/admin/private',origin),null);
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
  provider++;assert.match(url,/api.cloudflare.com/);const body=JSON.parse(String(init?.body));
  assert.ok(!JSON.stringify(body).includes(origin));assert.equal(Object.keys(body.state).length,4);
  if(mode==='denied')return new Response('',{status:403});
  const answers=Object.fromEntries(Object.keys(body.questions).map(k=>[k,{type:'noul',noul:mode==='invalid'?2:k.endsWith('v')?.8:.3}]));
  return Response.json({success:true,result:{answers}});
};
const scan=createEditorialTriage({account:'a'.repeat(32),token:'test',freeOnly:'confirmed-free'},fetcher);
assert.equal((await createEditorialTriage({},fetcher)(origin,urls)).status,'skipped');assert.equal(calls,0);
const first=await scan(origin,urls);assert.equal(first.scored,4);assert.equal(first.queue.length,4);assert.equal(first.cursor,urls[3]);assert.doesNotMatch(JSON.stringify(first),/Public reader guidance|test/);
const second=await scan(origin,urls,first);assert.equal(second.queue.length,6);assert.equal(second.cursor,urls[1]);
mode='invalid';const invalid=await scan(origin,urls,second);assert.equal(invalid.status,'failed');assert.deepEqual(invalid.queue,second.queue);assert.equal(invalid.cursor,second.cursor);
mode='denied';assert.equal((await scan(origin,urls,second)).reason,'provider_http_403');const count=provider;assert.equal((await scan(origin,urls,second)).reason,'run_budget_or_provider_stop');assert.equal(provider,count);
console.log('Editorial triage: public-only boundary, bounded rotation, durable shortlist, invalid-response and credential circuit tested');
