import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { parse } from 'parse5';
import { exactScopeCanonical, legacyKokeniwaReadingBodySha } from '../packages/commands/src/editorial-public-canonical.js';
import { signedOrdinaryRequest } from '../packages/commands/src/editorial-signed-public-observation.js';
import { signedPublicHtmlIdentity } from '../packages/commands/src/editorial-signed-public-render.js';
import {createEditorialTriage,createWorkflowTokenProvider,publicArticleUrl,publicExcerpt,finalDraftSample,samplePlainBody,selectPages,articleRoute,canonicalKey,scanLimit,adaptiveScanLimit,rotateSites,selectEligible,prioritizeRecentReleases,editorialBudgetDay,canSpendEditorialBudget,claimEditorialBudgetDay} from '../packages/commands/src/editorial-public-triage.js';
import {requiredPublicExtractorVersion,readEditorialRepairRouting,prepareEditorialQueueEvidence,CLEF_REPAIR_RUBRIC} from '../packages/commands/src/editorial-repair-queue.js';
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
// Reduced from the live Kachigumi detail: external H1 and recommendations are
// long enough to pass the minimum on their own, but none are the reading body.
const kachigumiUrl='https://kachigumi.antonbase.com/articles/housework-outsourcing/';
const kachigumiFixture=readFileSync(new URL('./fixtures/kachigumi-housework.html',import.meta.url),'utf8');
const kachigumiDraft=finalDraftSample(kachigumiUrl,new URL(kachigumiUrl).origin,kachigumiFixture);
assert.ok(kachigumiDraft);
assert.equal(kachigumiDraft.fullSha,'d80471c52cab678a4c9d7ae5bf37ace1c30c9da64d40a37c817cc8488ca06356'); // 2,147 normalized characters; all eight numbered sections
assert.equal(kachigumiDraft.excerptSha,'13f89440f4d0b7af702faa2c3b42df71246c9f45f1b01c8eeb82881cfe96aaf7');
assert.equal(publicExcerpt(kachigumiFixture),kachigumiDraft.excerpt);
assert.doesNotMatch(kachigumiDraft.excerpt,/FEATURE NO\.|YOU MIGHT LIKE|宅配クリーニング/);
assert.equal(publicExcerpt(kachigumiFixture.replace('class="article-lead">','class="article-lead">reader@example.com ')),null);
assert.equal(publicExcerpt('<meta name="robots" content="noindex">'+kachigumiFixture),null);
// Do not prefer a similarly marked recommendation in an ordinary Book or other layout.
assert.doesNotMatch(publicExcerpt('<script type="application/ld+json">{"@type":"Book"}</script>'+kachigumiFixture)??'',/土曜日の午前中/);
assert.doesNotMatch(publicExcerpt(kachigumiFixture.replace('article-body-layout container','recommendations'))??'',/土曜日の午前中/);


// Reduced from two actual Cloudflare Otona article shells. The article Git
// blobs and rendered Markdown slot are identical across immutable old and
// current pages; only related-card titles change. Preserve this distinction.
const otonaOrigin='https://otonano.antonbase.com';
const otonaFixtures=JSON.parse(readFileSync(new URL('./fixtures/otonano-article-shells.json',import.meta.url),'utf8')) as {slug:string;h1:string;bodyHtml:string;oldRelated:string[];currentRelated:string[]}[];
const renderOtona=(f:typeof otonaFixtures[number],related:string[],body=f.bodyHtml,title=f.h1)=>
  '<main><article><div class="hero-image"><img alt="hero shell"></div><div class="prose">' +
  '<div class="title"><div class="date">2026/12/18</div>'+title+'<div class="tags">template tag</div></div>' +
  body+'<div class="share-section"><p>この記事をシェアする</p><a>share shell</a></div>' +
  '<div class="related-posts"><h3>関連記事</h3><div class="related-grid">'+related.map(t=>'<a class="related-card"><div class="related-title">'+t+'</div></a>').join('')+'</div></div></div></article></main>';
for(const f of otonaFixtures){
  const url=otonaOrigin+'/blog/'+f.slug+'/';
  const old=renderOtona(f,f.oldRelated),current=renderOtona(f,f.currentRelated);
  const a=finalDraftSample(url,otonaOrigin,old),b=finalDraftSample(url,otonaOrigin,current);
  assert.ok(a);assert.ok(b);
  assert.equal(a.fullSha,b.fullSha,f.slug+' unchanged reading text');
  assert.equal(a.excerptSha,b.excerptSha,f.slug+' unchanged Clef sample');
  assert.ok(a.excerpt.startsWith(f.h1.replace(/<[^>]*>/g,'').trim()));
  assert.doesNotMatch(a.excerpt,/template tag|この記事をシェアする|share shell/);
  assert.equal(publicExcerpt(current,otonaOrigin),a.excerpt);
  // Other sites intentionally retain the pre-existing extraction behavior.
  const genericUrl=origin+'/blog/'+f.slug+'/';
  assert.notEqual(finalDraftSample(genericUrl,origin,old)?.fullSha,finalDraftSample(genericUrl,origin,current)?.fullSha);
  // Test a genuine body and title edit, and an in-body anchor label edit.
  assert.notEqual(finalDraftSample(url,otonaOrigin,renderOtona(f,f.currentRelated,f.bodyHtml.replace(/<p>/,'<p>追加の具体的な説明。')))?.fullSha,a.fullSha);
  assert.notEqual(finalDraftSample(url,otonaOrigin,renderOtona(f,f.currentRelated,f.bodyHtml,f.h1.replace('</h1>','（追記）</h1>')))?.fullSha,a.fullSha);
  assert.notEqual(finalDraftSample(url,otonaOrigin,renderOtona(f,f.currentRelated,f.bodyHtml.replace(/(<a\b[^>]*>)/,'$1資料の補足：')))?.fullSha,a.fullSha);
  assert.equal(finalDraftSample(url,otonaOrigin,'<meta name="robots" content="noindex">'+current),null);
  assert.equal(finalDraftSample(url,otonaOrigin,renderOtona(f,f.currentRelated,'<p>a@example.com</p>'+f.bodyHtml)),null);
  assert.equal(finalDraftSample(url,otonaOrigin,renderOtona(f,f.currentRelated,'<p>短い本文。</p>')),null);
  assert.equal(finalDraftSample(url,otonaOrigin,current.replace('class="share-section"','class="unknown-share"')),null);
  assert.equal(finalDraftSample(url,otonaOrigin,current.replace('<div class="prose">','<div class="prose"></div><div class="prose">')),null);
  assert.equal(finalDraftSample(url,otonaOrigin,current.replace('class="prose"','data-fake=\'class="prose"\' class="not-prose"')),null);
}

// Regression for the two observed Astro serializations (Q&#x26;A in a
// released article, Brooks &#x26; Lack in another). A synthetic complete
// reading body keeps private proofs and mutable public shells out of CI.
{
 const f=otonaFixtures[0],url=otonaOrigin+'/blog/ampersand-fixture/';
 const visible='The ordinary visible reading body preserves every source sentence before sharing cards. '.repeat(4).trim();
 const html=(amp:string)=>renderOtona(f,['Related &#x26; card'],
   '<p title="private &#x26; attribute">Q'+amp+'A / Q'+amp+'A / Q'+amp+'A</p>'+
   '<p>Brooks '+amp+' Lack. '+visible+'</p>'+
   '<p>Q'+amp+'<em>A</em> &lt;em&gt; &amp;#x26; &#x26;#x26; &#x41; &#380; &#x26</p>'+
   '<script>Hidden &#x26; script</script><nav>Hidden &#x26; navigation</nav>',
   '<h1>Fixture '+amp+' title</h1>');
 const expected='Fixture & title Q&A / Q&A / Q&A Brooks & Lack. '+visible+' Q& A <em> &#x26; &#x26; &#x41; &#380; &#x26';
 const plain=samplePlainBody(expected)!;
 assert.ok(plain);
 const expectedSample={...plain,excerptSha:createHash('sha256').update(plain.excerpt).digest('hex')};
 for(const spelling of ['&amp;','&#38;','&#00038;','&#x26;','&#X26;','&#x00026;','&#X00026;']){
   const sample=finalDraftSample(url,otonaOrigin,html(spelling));
   assert.deepEqual(sample,expectedSample,spelling+' same visible text, exact full/excerpt hashes');
 }
 assert.doesNotMatch(expectedSample.excerpt,/private|Related|Hidden|share shell/);
 // Valid quoted > and tag-looking attributes are never visible. Include both
 // quote styles and H1 attributes: the title selector must not leak them either.
 const quoted=html('&#x26;')
   .replace('<p title="private &#x26; attribute">','<p title="hidden > SECRET&#x26;ATTRIBUTE <p>fake</p>">')
   .replace('<em>','<em data-hint=\'hidden > SINGLE&#x26;ATTRIBUTE <h1>fake</h1>\'>')
   .replace('<h1>Fixture','<h1 title="hidden > HEAD&#x26;ATTRIBUTE <h1>fake</h1>">Fixture');
 assert.deepEqual(finalDraftSample(url,otonaOrigin,quoted),expectedSample);
 const rawText=html('&#x26;').replace('Brooks','2 > 1; 1 < 2. Brooks');
 const rawExpected=samplePlainBody(expected.replace('Brooks','2 > 1; 1 < 2. Brooks'))!;
 assert.deepEqual(finalDraftSample(url,otonaOrigin,rawText),{...rawExpected,excerptSha:createHash('sha256').update(rawExpected.excerpt).digest('hex')});
 // No partial-tag stripping: apparent tags with an unterminated quoted
 // attribute do not become body text under the V2 marker.
 for(const malformed of [
   html('&#x26;').replace('<p title="private &#x26; attribute">','<p title="unclosed > SECRET&#x26;ATTRIBUTE'),
   html('&#x26;').replace('<h1>','<h1 title="unclosed > HEAD&#x26;ATTRIBUTE'),
   html('&#x26;').replace('<em>','<em data-hint=\'unclosed > SINGLE&#x26;ATTRIBUTE'),
 ])assert.equal(finalDraftSample(url,otonaOrigin,malformed),null);

 // The plain-input basis is already decoded by its caller; never decode again.
 assert.notEqual(samplePlainBody(expected.replace('Q&A','Q&#x26;A'))?.fullSha,plain.fullSha);
 // No marker for a noncanonical/case-variant route; legacy pathless extraction
 // and a generic origin cannot silently claim the v2 interpretation.
 const oldPath=otonaOrigin+'/blog/UPPER/';
 const oldNumeric=finalDraftSample(oldPath,otonaOrigin,html('&#x26;'))!;
 const oldNamed=finalDraftSample(oldPath,otonaOrigin,html('&amp;'))!;
 assert.ok(oldNumeric&&oldNamed);
 assert.notEqual(oldNumeric.fullSha,oldNamed.fullSha);
 assert.equal(oldNumeric.excerpt,publicExcerpt(html('&#x26;'),otonaOrigin));
 assert.match(oldNumeric.excerpt,/Q&#x26;A/);
 const genericUrl=origin+'/blog/ampersand-fixture/';
 const genericNumeric=finalDraftSample(genericUrl,origin,html('&#x26;'))!;
 const genericNamed=finalDraftSample(genericUrl,origin,html('&amp;'))!;
 assert.ok(genericNumeric&&genericNamed);
 assert.notEqual(genericNumeric.fullSha,genericNamed.fullSha);
 assert.match(genericNumeric.excerpt,/Q&#x26;A/);
 assert.equal(finalDraftSample(url,otonaOrigin,html('&#x26;').replace('Brooks','reader@example.com Brooks')),null);
 assert.equal(finalDraftSample(url,otonaOrigin,'<meta name="robots" content="noindex">'+html('&#x26;')),null);
 console.log('Otona v2: exact numeric/named amp identity, one-pass literal entities, source and unrelated routes unchanged, boundary/privacy checks');
}


// Miai's actual immutable/current rendered article pairs: editable body and
// date/FAQ identical; related-card title (changed by a different article) differs.
const miaiOrigin='https://miai.antonbase.com';
type MiaiFixture={url:string;html:string;expectedFull:string;expectedExcerpt:string};
const miaiFixtures=JSON.parse(readFileSync(new URL('./fixtures/miai-article-shells.json',import.meta.url),'utf8')) as {
  pairs:{slug:string;oldHtml:string;currentHtml:string;oldLegacyFull:string;currentLegacyFull:string;oldLegacyExcerpt:string;currentLegacyExcerpt:string;expectedFull:string;expectedExcerpt:string}[];
  film:MiaiFixture;scene:MiaiFixture;
};
for(const f of miaiFixtures.pairs){
  const url=miaiOrigin+'/blog/'+f.slug+'/';
  const a=finalDraftSample(url,miaiOrigin,f.oldHtml),b=finalDraftSample(url,miaiOrigin,f.currentHtml);
  assert.ok(a);assert.ok(b);assert.equal(a.fullSha,f.expectedFull);assert.equal(a.excerptSha,f.expectedExcerpt);
  assert.deepEqual(b,a,'unchanged reading text must not be re-scored after recommendation changes');
  assert.equal(publicExcerpt(f.currentHtml,miaiOrigin),b.excerpt);
  assert.match(a.excerpt,/Aug 26, 2026 ／最終更新 Dec 17, 2026/);
  assert.match(a.excerpt,/よくある質問/);
  assert.doesNotMatch(a.excerpt,/この記事をシェアする|𝕏 f L 関連記事/);
  assert.notEqual(f.oldLegacyFull,f.currentLegacyFull);
  assert.notEqual(f.oldLegacyExcerpt,f.currentLegacyExcerpt);
  // Exact old behavior retained on a different origin.
  const ordinaryUrl=origin+'/blog/'+f.slug+'/';
  assert.equal(finalDraftSample(ordinaryUrl,origin,f.oldHtml)?.fullSha,f.oldLegacyFull);
  assert.equal(finalDraftSample(ordinaryUrl,origin,f.currentHtml)?.fullSha,f.currentLegacyFull);
  assert.equal(finalDraftSample(ordinaryUrl,origin,f.oldHtml)?.excerptSha,f.oldLegacyExcerpt);
  assert.equal(finalDraftSample(ordinaryUrl,origin,f.currentHtml)?.excerptSha,f.currentLegacyExcerpt);
  // Genuine title, time, body, inline anchor, or FAQ edits change identity.
  for(const changed of [
    f.currentHtml.replace('</h1>','（追記）</h1>'),
    f.currentHtml.replace('Dec 17, 2026','Dec 18, 2026'),
    f.currentHtml.replace(/<p>/,'<p>追加された具体的な説明。'),
    f.currentHtml.replace(/(<a href="https:[^"]+">)/,'$1資料の補足：'),
    f.currentHtml.replace('</dd>','確認事項を追記。</dd>')
  ]){
    assert.notEqual(changed,f.currentHtml);
    const c=finalDraftSample(url,miaiOrigin,changed);assert.ok(c);assert.notEqual(c.fullSha,b.fullSha);
  }
  assert.deepEqual(finalDraftSample(url,miaiOrigin,f.currentHtml.replace('この記事をシェアする','共有ボタンの表示変更')),b);
  assert.equal(finalDraftSample(url,miaiOrigin,'<meta content="noindex,follow" name="robots">'+f.currentHtml),null);
  assert.equal(finalDraftSample(url,miaiOrigin,f.currentHtml.replace(/<p>/,'<p>reader@example.com ')),null);
  assert.equal(finalDraftSample(url,miaiOrigin,f.currentHtml.replace('class="share-section"','class="unknown-share"')),null);
  assert.equal(finalDraftSample(url,miaiOrigin,f.currentHtml.replace('class="prose"','data-fake=\'class="prose"\' class="not-prose"')),null);
  assert.equal(finalDraftSample(url,miaiOrigin,f.currentHtml.replace('<div class="prose"','<div class="prose"></div><div class="prose"')),null);
  const share=f.currentHtml.indexOf('<div class="share-section"');
  const related=f.currentHtml.indexOf('<div class="related-posts"');
  assert.ok(share>0&&related>share);
  assert.equal(finalDraftSample(url,miaiOrigin,f.currentHtml.slice(0,related)+'<p>末尾の本文が移動した。</p>'+f.currentHtml.slice(related)),null);
  const titleEnd=f.currentHtml.indexOf('</time> </span> </div> </div>')+'</time> </span> </div> </div>'.length;
  assert.ok(titleEnd>100&&titleEnd<share);
  assert.equal(finalDraftSample(url,miaiOrigin,f.currentHtml.slice(0,titleEnd)+'<p>短い本文。</p>'+f.currentHtml.slice(share)),null);
  assert.equal(finalDraftSample(url,'https://other.antonbase.com',f.currentHtml),null);
}
const film=miaiFixtures.film;
const filmSample=finalDraftSample(film.url,miaiOrigin,film.html);
assert.ok(filmSample);
// Exact reproduction of the #66 source_text Clef record, no model calls.
assert.equal(filmSample.fullSha,film.expectedFull);
assert.equal(filmSample.excerptSha,film.expectedExcerpt);
assert.match(filmSample.excerpt,/Ａ 人 Ｂ 通路 壁/);
assert.notEqual(finalDraftSample(film.url,miaiOrigin,film.html.replace('>壁</text>','>右壁</text>'))?.fullSha,filmSample.fullSha);
const privateDiagram=film.html.replace('>壁</text>','>reader@example.com</text>');
assert.equal(finalDraftSample(film.url,miaiOrigin,privateDiagram),null);
const malformedDiagram=film.html.replace('<rect width="330"', '<rect data-fake="<text>PRIVATE-ATTR</text>" width="330"');
const noAttrSample=finalDraftSample(film.url,miaiOrigin,malformedDiagram);
assert.deepEqual(noAttrSample,filmSample);assert.doesNotMatch(noAttrSample?.excerpt??'',/PRIVATE-ATTR/);
const scene=miaiFixtures.scene;
const sceneSample=finalDraftSample(scene.url,miaiOrigin,scene.html);
assert.ok(sceneSample);assert.equal(sceneSample.fullSha,scene.expectedFull);assert.equal(sceneSample.excerptSha,scene.expectedExcerpt);
assert.equal(publicExcerpt(scene.html,miaiOrigin),sceneSample.excerpt);
console.log('Miai two real immutable/current pairs, body/date/FAQ/diagram identity, other origin and scene unchanged, noindex/private/short/malformed boundaries tested');


 // Missing extractor identity on known #421/#422 reading-body layouts used to
 // carry historical scores as current for 30 days. Use the same bounded
 // version refresh mechanism as the existing library/detail routes.
{
 const o=otonaFixtures[0],m=miaiFixtures.pairs[0];
 const cases=[
   {origin:otonaOrigin,url:otonaOrigin+'/blog/'+o.slug+'/',old:renderOtona(o,o.oldRelated),html:renderOtona(o,o.currentRelated),marker:'otona-blog-body-v2'},
   {origin:miaiOrigin,url:miaiOrigin+'/blog/'+m.slug+'/',old:m.oldHtml,html:m.currentHtml,marker:'miai-blog-body-v1'},
 ];
 const at=Date.parse('2026-12-25T02:00:00Z'),day=86400000,priorAt=new Date(at-7*day).toISOString(),nowAt=new Date(at).toISOString();
 const flags={heldLookupComplete:true,releaseLookupComplete:true},empty=new Set<string>();
 for(const c of cases){
   const cur=finalDraftSample(c.url,c.origin,c.html)!;
   const old=finalDraftSample(origin+'/blog/fixture/',origin,c.old)!;
   assert.ok(cur&&old);assert.notEqual(cur.fullSha,old.fullSha);
   assert.equal(requiredPublicExtractorVersion(c.url),c.marker);
   assert.equal(requiredPublicExtractorVersion(c.url.replace(/\/$/,'')),c.marker);
   for(const u of [origin+'/blog/fixture/',c.origin+'/blog/',c.origin+'/blog/a/b/',c.origin+'/other/a/',c.url+'?q=x',c.url+'#x'])
     assert.equal(requiredPublicExtractorVersion(u),undefined);
   const key=canonicalKey(c.url),keys=new Set([key]);
   const previous=(valueRisk:number,receipt=old,marker?:string)=>prepareEditorialQueueEvidence({
     status:'sampled',capturedAt:priorAt,cursor:null,inventoryCount:1,attempted:1,scored:1,
     queue:[{url:c.url,observedAt:priorAt,excerptSha:receipt.excerptSha,valueRisk,claimRisk:.1,...(marker?{bodyExtractorVersion:marker}:{})}],
     visits:[{key,at:priorAt,scoredAt:priorAt,fullSha:receipt.fullSha,excerptSha:receipt.excerptSha,valueRisk,claimRisk:.1,scoreRubricVersion:CLEF_REPAIR_RUBRIC,...(marker?{bodyExtractorVersion:marker}:{})}],
   },keys,empty,undefined,flags,true,canonicalKey);
   let reads=0,posts=0,fail=false,wrongRubric=false;
   const runner=(time:number)=>createEditorialTriage({freeOnly:'confirmed-free',tokenProvider:async()=> 'fixture-only'},async(input,init)=>{
     if(init?.method==='POST'){
       posts++;
       assert.deepEqual(JSON.parse(String(init.body)),{nonSensitive:true,excerpts:[cur.excerpt]});
       return Response.json({mode:'advisory',advisoryOnly:true,model:'@cf/cloudflare/clef-flash',check:'editorial_quality_check',
         primaryRisk:'valueRisk',rubricVersion:wrongRubric?'unknown':CLEF_REPAIR_RUBRIC,results:[{valueRisk:.2,claimRisk:.1}],inputTokens:500,estimatedNeurons:2});
     }
     reads++;assert.equal(String(input),c.url);
     return new Response(c.html,{status:fail?503:200,headers:{'content-type':'text/html'}});
   },()=>new Date(time));
   const historic=previous(.24),historicPass=previous(.12),sameTextUnmarked=previous(.12,cur);
   for(const p of [historic,historicPass,sameTextUnmarked]){
     const skipped=prepareEditorialQueueEvidence({...p,status:'skipped',capturedAt:nowAt,attempted:0,scored:0,reason:'recently_checked_or_deferred'},keys,empty,undefined,flags,true,canonicalKey,p);
     const r=readEditorialRepairRouting(skipped,canonicalKey,at);
     assert.deepEqual(r.counts,{actionable:0,recheck:1,clefPassCurrent:0,held:0});
     assert.equal(r.recheckEvidence?.unknownOrIncompatible,1);
   }
   const held=await runner(at)(c.origin,[c.url],historic,{queueRouting:flags,blockedKeys:keys});
   assert.equal(held.attempted,0);assert.equal(reads,0);assert.equal(posts,0);
   const fresh=await runner(at)(c.origin,[c.url],historic,{queueRouting:flags});
   assert.equal(fresh.attempted,1);assert.equal(fresh.scored,1);assert.equal(fresh.reused,0);
   assert.equal(fresh.queue[0].bodyExtractorVersion,c.marker);assert.equal(fresh.visits?.[0].bodyExtractorVersion,c.marker);
   assert.equal(fresh.visits?.[0].fullSha,cur.fullSha);assert.equal(fresh.queue[0].excerptSha,cur.excerptSha);
   assert.deepEqual(readEditorialRepairRouting(fresh,canonicalKey,at).counts,{actionable:1,recheck:0,clefPassCurrent:0,held:0});
   const noTransfer=await runner(at)(c.origin,[c.url],sameTextUnmarked,{queueRouting:flags});
   assert.equal(noTransfer.scored,1);assert.equal(noTransfer.reused,0);assert.equal(posts,2);
   const cooldown=await runner(at+day)(c.origin,[c.url],fresh,{queueRouting:flags});
   assert.equal(cooldown.attempted,0);assert.equal(posts,2);
   fail=true;
   const missed=await runner(at)(c.origin,[c.url],historic,{queueRouting:flags});
   assert.equal(missed.scored,0);assert.equal(missed.visits?.[0].bodyExtractorVersion,undefined);
   fail=false;
   const failedCooldown=await runner(at+day)(c.origin,[c.url],missed,{queueRouting:flags});
   assert.equal(failedCooldown.attempted,0);assert.equal(posts,2);
   wrongRubric=true;
   const wrong=await runner(at)(c.origin,[c.url],historic,{queueRouting:flags});
   assert.equal(wrong.scored,0);assert.equal(wrong.visits?.[0].bodyExtractorVersion,undefined);assert.equal(posts,3);
   assert.equal(finalDraftSample(c.url,c.origin,'<main><h1>Generic wrong layout</h1><p>'+sample+'</p></main>'),null);
   assert.equal(finalDraftSample(c.url,c.origin,'<meta name="robots" content="noindex">'+c.html),null);
   assert.equal(finalDraftSample(c.url,c.origin,c.html.replace(/<p>/,'<p>reader@example.com ')),null);
   if(c.origin===otonaOrigin){
     // V1 already had the correct reading layout, so even an identical old
     // hash can occur. It is not a V2 native observation until the ordinary
     // scheduled review actually reads and scores the current V2 render.
     wrongRubric=false;
     const v1=previous(.12,cur,'otona-blog-body-v1');
     const past=JSON.stringify(v1),beforeReads=reads,beforePosts=posts;
     const pending=prepareEditorialQueueEvidence({...v1,status:'skipped',capturedAt:nowAt,attempted:0,scored:0,reason:'recently_checked_or_deferred'},keys,empty,undefined,flags,true,canonicalKey,v1);
     const unknown=readEditorialRepairRouting(pending,canonicalKey,at);
     assert.deepEqual(unknown.counts,{actionable:0,recheck:1,clefPassCurrent:0,held:0});
     assert.equal(unknown.recheckEvidence?.unknownOrIncompatible,1);
     const heldV1=await runner(at)(c.origin,[c.url],v1,{queueRouting:flags,blockedKeys:keys});
     assert.equal(heldV1.attempted,0);assert.equal(reads,beforeReads);assert.equal(posts,beforePosts);
     fail=true;
     const failedV1=await runner(at)(c.origin,[c.url],v1,{queueRouting:flags});
     assert.equal(failedV1.scored,0);
     assert.equal(failedV1.visits?.[0].bodyExtractorVersion,'otona-blog-body-v1');
     fail=false;
     assert.equal((await runner(at+day)(c.origin,[c.url],failedV1,{queueRouting:flags})).attempted,0);
     assert.equal(posts,beforePosts);
     const observed=await runner(at)(c.origin,[c.url],v1,{queueRouting:flags});
     assert.equal(observed.scored,1);assert.equal(observed.reused,0);assert.equal(posts,beforePosts+1);
     assert.equal(observed.queue[0].bodyExtractorVersion,c.marker);
     assert.equal(observed.visits?.[0].bodyExtractorVersion,c.marker);
     assert.equal(JSON.stringify(v1),past); // immutable historical input
   }
 }
 assert.equal(requiredPublicExtractorVersion(miaiFixtures.scene.url),undefined);
 console.log('Otona/Miai exact body-route marker: historic native scores recheck, real daily refresh, equal-hash no transfer, holds/failed cooldown and unchanged extraction');
}


// The witnessed Kampo Docusaurus layout lost article H1 in the old
// all-header extractor. Keep current generic text exactly, version only the
// thirty-four individually witnessed canonical URLs, and use the existing bounded refresh.
{
 const site='https://kampo.antonbase.com',marker='kampo-doc-header-body-v1';
 const paths=['/herbs/chinpi/','/herbs/sojutsu/','/prescriptions/choreito/',
   '/herbs/saishin/','/herbs/ougon/','/herbs/keihi/','/herbs/botanpi/','/prescriptions/kakkontokasenkyushini/','/prescriptions/keishikaryukotsuboreito/','/prescriptions/kamikihito/','/prescriptions/juzentaihoto/',
   '/herbs/bushi/','/prescriptions/goshajinkigan/','/prescriptions/jumihaidokuto/','/prescriptions/hochuekkito/','/symptoms/lower-back-pain/','/prescriptions/bofutsushosan/','/prescriptions/keishikajutsubuto/','/prescriptions/jijinmeimokuto/','/prescriptions/makyoyokukanto/','/prescriptions/makyokansekitou/','/prescriptions/boibukuryoto/','/prescriptions/orengedokuto/',
   '/prescriptions/saikokaryukotsuboreito/','/symptoms/snoring-throat-discomfort/','/symptoms/numbness-from-cold/',
   '/prescriptions/keigairengyoto/','/prescriptions/jidabokuippo/',
   '/prescriptions/nyoshinsan/','/prescriptions/tokakujokito/','/prescriptions/hainosankyuto/','/symptoms/autonomic-imbalance/','/prescriptions/keishikashakuyakudaioto/','/prescriptions/mashiningan/'
 ];
 const fixture=(url:string)=>'<!doctype html><html><head><link rel="canonical" href="'+url+'"></head><body>'+
   '<main class="docMainContainer_TBSr"><div class="container padding-top--md padding-bottom--lg"><div class="row"><div class="col docItemCol_VOVn"><div class="docItemContainer_Djhp"><article>'+
   '<nav class="theme-doc-breadcrumbs breadcrumbsContainer_Z_bl" aria-label="パンくずリストのナビゲーション"><ul class="breadcrumbs"><li>Reader guide</li></ul></nav>'+
   '<div class="tocCollapsible_ETCw theme-doc-toc-mobile tocMobile_ITEo"><button type="button" class="clean-btn tocCollapsibleButton_TO0P">このページの見出し</button></div>'+
   '<div class="theme-doc-markdown markdown"><header><h1>Reader decision title</h1></header><p>'+sample+'</p><h2>Compare evidence</h2><p>Confirm the information with the official document.</p></div>'+
   '<footer class="theme-doc-footer docusaurus-mt-lg">2026年12月16日に最終更新</footer></article></div></div></div></div></main></body></html>';
 for(const path of paths){
   const url=site+path,html=fixture(url),cur=finalDraftSample(url,site,html);
   assert.ok(cur,url);
   assert.equal(requiredPublicExtractorVersion(url),marker);
   assert.equal(publicExcerpt(html,site),cur.excerpt);
   assert.deepEqual(finalDraftSample(site+'/herbs/unmarked/',site,html),cur);
   assert.match(cur.excerpt,/このページの見出し Reader decision title/);
   assert.match(cur.excerpt,/Confirm the information with the official document/);
   // Authentic Docusaurus archive builds can omit the optional last-updated
   // date footer. Body and canonical identity must be identical to the dated
   // layout; do not make any other child or safety check optional.
   const noDate=html.replace('<footer class="theme-doc-footer docusaurus-mt-lg">2026年12月16日に最終更新</footer>','');
   for(const policy of ["bounded-excerpt-v1","full-article-if-fits-v3"] as const){
     const dated=finalDraftSample(url,site,html,policy)!;
     assert.ok(dated,url);
     assert.deepEqual(finalDraftSample(url,site,noDate,policy),dated);
     for(const bad of [
       noDate.replace('href="'+url+'"','href="https://foreign.example/herbs/botanpi/"'),
       noDate.replace('<head>','<head><meta name="robots" content="noindex">'),
       noDate.replace('<p>'+sample+'</p>','<p>reader@example.com '+sample+'</p>'),
       noDate.replace('<header><h1>Reader decision title</h1></header>',''),
       noDate.replace('<nav class="theme-doc-breadcrumbs breadcrumbsContainer_Z_bl"','<nav class="changed-layout"'),
       noDate.replace('<div class="tocCollapsible_ETCw theme-doc-toc-mobile tocMobile_ITEo">','<div class="other-toc">'),
       noDate.replace('</article>','<p>Unexpected sibling</p></article>'),
       noDate.replace('</article>','<footer class="theme-doc-footer docusaurus-mt-lg">Other substantive text</footer></article>'),
       noDate.replace('</article>','<footer class="theme-doc-footer docusaurus-mt-lg"></footer></article>'),
       noDate.replace('</article>','<footer class="wrong-footer">2026年12月16日に最終更新</footer></article>'),
       noDate.replace('<body>','<body hidden>'),
       noDate.replace('</article>','<aside>Additional safety content</aside></article>')
     ])assert.equal(finalDraftSample(url,site,bad,policy),null);
   }

   for(const other of [url.slice(0,-1),url+'?q=x',url+'#x',url.replace('https:','http:'),url.replace(site,origin),site+'/herbs/unknown/',site+'/prescriptions/unknown/',site+'/symptoms/unknown/',site+'/herbs/%63hinpi/',site+'/herbs/mao/',site+'/prescriptions/maoto/',url.replace(/\/([a-z])([a-z0-9-]+)\/$/,(_,c,tail)=>'/%'+c.charCodeAt(0).toString(16)+tail+'/')])
     assert.equal(requiredPublicExtractorVersion(other),undefined,other);
   for(const bad of [
     html.replace('rel="canonical"','rel="alternate"'),
     html.replace('<html>','<html hidden>'),
     html.replace('<body>','<body hidden="false">'),
     html.replace('<body>','<body inert>'),
     html.replace('<body>','<body aria-hidden="true">'),
     html.replace('<body>','<body aria-hidden="invalid">'),
     html.replace('<body>','<body style="display:none">'),
     html.replace('<body>','<body><div aria-hidden="true">').replace('</body>','</div></body>'),
     html.replace('</head>','<link rel="canonical" href="'+url+'"></head>'),
     html.replace('<header><h1>Reader decision title</h1></header>',''),
     html.replace('<h1>','<h1 hidden>'),
     html.replace('<h1>Reader decision title</h1>','<h1><span>Reader decision title</span></h1>'),
     html.replace('<h1>Reader decision title</h1>','<h1>Reader decision title</h1><h1>Second title</h1>'),
     html.replace('theme-doc-markdown markdown','different-layout'),
     html.replace('<header>','<header class="unknown">'),
     html.replace('<p>'+sample+'</p>','<aside>Safety content</aside><p>'+sample+'</p>'),
     html.replace('</article>','<p>Unexpected sibling</p></article>'),
     html.replace('2026年12月16日に最終更新','A different footer'),
     html.replace('<head>','<head><meta name="robots" content="noindex">'),
     html.replace('<p>'+sample+'</p>','<p>reader@example.com '+sample+'</p>'),
     html.replace('<p>'+sample+'</p>','<p title="attribute > not text">'+sample+'</p>'),
   ])assert.equal(finalDraftSample(url,site,bad),null);
   assert.notEqual(finalDraftSample(url,site,html.replace('Reader decision title','Changed title'))?.fullSha,cur.fullSha);
   // Every explicitly added URL invalidates an unversioned historical receipt
   // as routing evidence, even if its score passes or current text happened
   // to hash identically. The immutable old observation is retained.
   const at='2026-12-26T02:00:00.000Z',now=Date.parse('2026-12-27T02:00:00Z'),key=canonicalKey(url);
   for(const valueRisk of [.12,.24]){
     const base=prepareEditorialQueueEvidence({status:'sampled',capturedAt:at,cursor:null,inventoryCount:1,attempted:1,scored:1,
       queue:[{url,observedAt:at,excerptSha:cur.excerptSha,valueRisk,claimRisk:.1}],
       visits:[{key,at,scoredAt:at,fullSha:cur.fullSha,excerptSha:cur.excerptSha,valueRisk,claimRisk:.1,scoreRubricVersion:CLEF_REPAIR_RUBRIC}]
     },new Set([key]),new Set(),undefined,{heldLookupComplete:true,releaseLookupComplete:true},true,canonicalKey);
     const snapshot=JSON.stringify(base);
     assert.deepEqual(readEditorialRepairRouting(base,canonicalKey,now).counts,{actionable:0,recheck:1,clefPassCurrent:0,held:0});
     assert.equal(JSON.stringify(base),snapshot);
   }
 }
 // Check prior and new herb/prescription/symptom routes through the same daily lane.
 for(const path of [paths[0],paths[3],paths[7],paths[11],paths[12],paths[15],paths[23],paths[24],paths[26],paths[27],paths[28],paths[29],paths[30],paths[31],paths[32],paths[33]]){
 const url=site+path,html=fixture(url),current=finalDraftSample(url,site,html)!;
 const old=finalDraftSample(site+'/herbs/unmarked/',site,html.replace('<header><h1>Reader decision title</h1></header>',''))!;
 const now=Date.parse('2026-12-27T02:00:00Z'),day=86_400_000,priorAt=new Date(now-day).toISOString();
 const key=canonicalKey(url),keys=new Set([key]),empty=new Set<string>(),flags={heldLookupComplete:true,releaseLookupComplete:true};
 const prior=(valueRisk:number,receipt=old)=>prepareEditorialQueueEvidence({
   status:'sampled',capturedAt:priorAt,cursor:null,inventoryCount:1,attempted:1,scored:1,
   queue:[{url,observedAt:priorAt,excerptSha:receipt.excerptSha,valueRisk,claimRisk:.1}],
   visits:[{key,at:priorAt,scoredAt:priorAt,fullSha:receipt.fullSha,excerptSha:receipt.excerptSha,valueRisk,claimRisk:.1,scoreRubricVersion:CLEF_REPAIR_RUBRIC}]
 },keys,empty,undefined,flags,true,canonicalKey);
 const past=prior(.24),oldJSON=JSON.stringify(past),same=prior(.12,current);
 for(const p of [past,prior(.12),same])
   assert.deepEqual(readEditorialRepairRouting(p,canonicalKey,now).counts,{actionable:0,recheck:1,clefPassCurrent:0,held:0});
 let reads=0,posts=0,mode='ok';
 const runner=(time:number)=>createEditorialTriage({freeOnly:'confirmed-free',tokenProvider:async()=> 'fixture-only'},async(input,init)=>{
   if(init?.method==='POST'){
     posts++;
     assert.deepEqual(JSON.parse(String(init.body)),{nonSensitive:true,excerpts:[current.excerpt]});
     if(mode==='denied')return new Response('',{status:429});
     return Response.json({mode:'advisory',advisoryOnly:true,model:'@cf/cloudflare/clef-flash',check:'editorial_quality_check',primaryRisk:'valueRisk',rubricVersion:CLEF_REPAIR_RUBRIC,results:[{valueRisk:.2,claimRisk:.1}],inputTokens:500,estimatedNeurons:2});
   }
   reads++;assert.equal(String(input),url);
   return new Response(mode==='layout-error'?html.replace('<header>','<header hidden>'):html,{headers:{'content-type':'text/html'}});
 },()=>new Date(time));
 const held=await runner(now)(site,[url],past,{queueRouting:{...flags,manuallyHeldKeys:keys},blockedKeys:keys,limit:1});
 assert.equal(held.attempted,0);assert.equal(reads,0);assert.equal(posts,0);
 assert.equal(readEditorialRepairRouting(held,canonicalKey,now).counts?.held,1);
 const fresh=await runner(now)(site,[url],past,{queueRouting:flags,limit:1});
 assert.equal(fresh.attempted,1);assert.equal(fresh.scored,1);assert.equal(fresh.reused,0);
 assert.equal(fresh.visits?.[0].fullSha,current.fullSha);assert.equal(fresh.queue[0].excerptSha,current.excerptSha);
 assert.equal(fresh.visits?.[0].bodyExtractorVersion,marker);assert.equal(fresh.queue[0].bodyExtractorVersion,marker);
 assert.deepEqual(readEditorialRepairRouting(fresh,canonicalKey,now).counts,{actionable:1,recheck:0,clefPassCurrent:0,held:0});
 assert.equal(JSON.stringify(past),oldJSON);
 const noTransfer=await runner(now)(site,[url],same,{queueRouting:flags,limit:1});
 assert.equal(noTransfer.scored,1);assert.equal(noTransfer.reused,0);assert.equal(posts,2);
 assert.equal((await runner(now+day)(site,[url],fresh,{queueRouting:flags,limit:1})).attempted,0);
 mode='layout-error';
 const bad=await runner(now)(site,[url],past,{queueRouting:flags,limit:1});
 assert.equal(bad.scored,0);assert.equal(posts,2);assert.equal(bad.visits?.[0].bodyExtractorVersion,undefined);
 mode='ok';
 assert.equal((await runner(now+day)(site,[url],bad,{queueRouting:flags,limit:1})).attempted,0);
 mode='denied';const bounded=runner(now);
 const denied=await bounded(site,[url],past,{queueRouting:flags,limit:1});
 assert.equal(denied.scored,0);const prevPosts=posts;
 assert.equal((await bounded(site,[url],past,{queueRouting:flags,limit:1})).reason,'run_budget_or_provider_stop');
 assert.equal(posts,prevPosts);
 }
 // The unchanged published sojutsu page is witnessed in both actual
 // complete HTTPS HTML and the repository's actual full Docusaurus archive
 // build (missing Git history deliberately omits the last-updated footer).
 const realPair=JSON.parse(readFileSync(new URL('./fixtures/kampo-sojutsu-date-footer-real-html.json',import.meta.url),'utf8')).fixtures;
 assert.equal(realPair.length,2);
 const realBodies=realPair.map((f:any)=>{
   const raw=gunzipSync(Buffer.from(f.htmlGzipBase64,'base64')),html=raw.toString('utf8');
   assert.equal(createHash('sha256').update(raw).digest('hex'),f.htmlSha);
   const full=finalDraftSample(f.url,site,html,'full-article-if-fits-v3')!;
   assert.ok(full,f.kind);assert.equal(full.fullSha,f.fullSha);
   assert.equal(full.excerptSha,f.fullSha);
   assert.equal(full.bodyExtractorVersion,marker);
   return full;
 });
 assert.deepEqual(realBodies[0],realBodies[1]);
 console.log('Kampo 34 canonical article-header markers: complete current generic body unchanged, historical score not transferred, normal bounded refresh and hold/cooldown intact');
}

// Existing current generic output is the comparison control; publicExcerpt
// without route marker and finalDraftSample for an unmarked control agree.
const whiskyHeaderFixture=(canonical:string)=>`<!doctype html><html lang="en"><head><meta charset="utf-8"><link rel="canonical" href="${canonical}"></head><body><header><nav>Site</nav></header><main class="container site-main" id="main"><p class="ad-disclosure">Disclosure</p><nav class="breadcrumb" aria-label="Breadcrumb">Writing</nav><article class="article"><header class="article__head"><p class="eyebrow">Journal</p><h1>Visible title</h1><p class="article__date"><time datetime="2026-10-26T00:00:00Z">26 October 2026</time> · updated <time datetime="2026-10-26T00:00:00Z">26 October 2026</time></p></header><div class="article__body prose stack"><p>${'Reader evidence and comparison for an example article. '.repeat(8)}</p><h2>Additional evidence</h2><p>New independent reader decision.</p></div></article><script type="application/ld+json">{"@type":"Article"}</script><p class="source-note article__next">Related writing</p><h2 class="article__bottles">Related records</h2><div class="grid"><article class="card card--bottle"><h3>Card, not article</h3></article></div></main></body></html>`;
const whiskyHeaderOrigin='https://whisky-en.antonbase.com';
for(const path of ['/article/japanese-whisky-bottle-sizes/','/article/japanese-whisky-markup-abroad/','/article/japanese-whisky-vs-scotch/']){
 const target=whiskyHeaderOrigin+path, html=whiskyHeaderFixture(target);
 assert.equal(requiredPublicExtractorVersion(target),'whisky-en-article-header-v1');
 const actual=finalDraftSample(target,whiskyHeaderOrigin,html);
 assert.ok(actual);
 assert.equal(actual.excerpt,publicExcerpt(html,whiskyHeaderOrigin));
 assert.deepEqual(actual,finalDraftSample(whiskyHeaderOrigin+'/article/unmarked-control/',whiskyHeaderOrigin,html));
 assert.ok(actual.excerpt.includes('Journal Visible title 26 October 2026'));
 assert.ok(!actual.excerpt.includes('Card, not article'));
 for(const x of [
 html.replace('rel="canonical"','rel="alternate"'),
 html.replace('</body>','<link rel="canonical" href="'+target+'"></body>'),
 html.replace('<html lang="en">','<html lang="en" hidden>'),
 html.replace('<body>','<body hidden="false">'),
 html.replace('<body>','<body inert>'),
 html.replace('<body>','<body aria-hidden="true">'),
 html.replace('<body>','<body aria-hidden="invalid">'),
 html.replace('<body>','<body style="display:none">'),
 html.replace('<body>','<body><div aria-hidden="true">').replace('</body>','</div></body>'),
 html.replace('<div class="article__body prose stack">','<div class="article__body prose stack"><aside>Important visible warning</aside>'),
 html.replace('<div class="article__body prose stack">','<div class="article__body prose stack"><nav>Important visible warning</nav>'),
 html.replace('<div class="article__body prose stack">','<div class="article__body prose stack"><footer>Important visible warning</footer>'),
 html.replace('<div class="article__body prose stack">','<div class="article__body prose stack"><form>Important visible warning</form>'),
 html.replace('<h1>Visible title</h1>','<h2>Visible title</h2>'),
 html.replace('<h1>','<h1 hidden>'),
 html.replace('class="article__head"','class="article__head" aria-hidden="true"'),
 html.replace('<time datetime=','<time hidden datetime='),
 html.replace('<p class="eyebrow">Journal</p>','<p class="eyebrow"><span>Journal</span></p>'),
 html.replace(' · updated ',' other visible date text '),
 html.replace('<h3>Card, not article</h3>','<h1>Second headline</h1>'),
 html.replace('card--bottle','card--other'),
 html.replace('class="article__body prose stack"','class="unknown"'),
 html.replace('</head>','<meta name=robots content=noindex></head>'),
 html.replace('</head>','<meta name="robots" content="no&#x69;ndex"></head>'),
 html.replace('</head>','<meta name="ro&#98;ots" content="NONE"></head>'),
 html.replace('</head>','<meta name="robots" content="index"><meta name="robots" content="follow,noindex"></head>'),
 html.replace('</head>','<meta name="Googlebot" content="NOINDEX"></head>'),
 ])assert.equal(finalDraftSample(target,whiskyHeaderOrigin,x),null);
 assert.deepEqual(finalDraftSample(target,whiskyHeaderOrigin,html.replace('</head>','<meta name="robots" content="index,follow"></head>')),actual);
 const changed=finalDraftSample(target,whiskyHeaderOrigin,html.replace('New independent reader decision.','New reader warning and decision.'));
 assert.ok(changed&&changed.fullSha!==actual.fullSha);
}
for(const url of [
 whiskyHeaderOrigin+'/article/japanese-whisky-markup-abroad',
 whiskyHeaderOrigin+'/article/japanese-whisky-vs-scotch',
 whiskyHeaderOrigin+'/article/japanese-whisky-vs-scotch/?a=1',
 whiskyHeaderOrigin+'/article/%6aapanese-whisky-vs-scotch/',
 whiskyHeaderOrigin+'/article/japanese-whisky-markup-abroad/?a=1',
 whiskyHeaderOrigin+'/article/%6aapanese-whisky-markup-abroad/',
 whiskyHeaderOrigin+'/article/japanese-whisky-markup-abroad/child/',
 whiskyHeaderOrigin+'/article/Japanese-whisky-markup-abroad/',
 'https://whisky-jp.antonbase.com/article/japanese-whisky-markup-abroad/',
 whiskyHeaderOrigin+'/article/unmarked-control/',
 ])assert.equal(requiredPublicExtractorVersion(url),undefined);

// Whisky header marker also uses the same existing bounded observation path.
for(const path of ['/article/japanese-whisky-markup-abroad/','/article/japanese-whisky-vs-scotch/']){
 const site=whiskyHeaderOrigin,marker='whisky-en-article-header-v1',url=site+path;
 const html=whiskyHeaderFixture(url),current=finalDraftSample(url,site,html)!;
 const now=Date.parse('2026-12-27T02:00:00Z'),day=86_400_000,priorAt=new Date(now-day).toISOString();
 const key=canonicalKey(url),keys=new Set([key]),empty=new Set<string>(),flags={heldLookupComplete:true,releaseLookupComplete:true};
 const previous=prepareEditorialQueueEvidence({status:'sampled',capturedAt:priorAt,cursor:null,inventoryCount:1,attempted:1,scored:1,
   queue:[{url,observedAt:priorAt,excerptSha:current.excerptSha,valueRisk:.12,claimRisk:.2}],
   visits:[{key,at:priorAt,scoredAt:priorAt,fullSha:current.fullSha,excerptSha:current.excerptSha,valueRisk:.12,claimRisk:.2,scoreRubricVersion:CLEF_REPAIR_RUBRIC}]},
   keys,empty,undefined,flags,true,canonicalKey);
 assert.deepEqual(readEditorialRepairRouting(previous,canonicalKey,now).counts,{actionable:0,recheck:1,clefPassCurrent:0,held:0});
 let posts=0,reads=0;
 const scan=(at:number)=>createEditorialTriage({freeOnly:'confirmed-free',tokenProvider:async()=> 'fixture-only'},async(input,init)=>{
   if(init?.method==='POST'){
     posts++;assert.deepEqual(JSON.parse(String(init.body)),{nonSensitive:true,excerpts:[current.excerpt]});
     return Response.json({mode:'advisory',advisoryOnly:true,model:'@cf/cloudflare/clef-flash',check:'editorial_quality_check',primaryRisk:'valueRisk',rubricVersion:CLEF_REPAIR_RUBRIC,results:[{valueRisk:.12,claimRisk:.1}],inputTokens:500,estimatedNeurons:2});
   }
   reads++;assert.equal(String(input),url);return new Response(html,{headers:{'content-type':'text/html'}});
 },()=>new Date(at));
 const held=await scan(now)(site,[url],previous,{queueRouting:flags,blockedKeys:keys,limit:1});
 assert.equal(held.attempted,0);assert.equal(posts,0);assert.equal(reads,0);
 const fresh=await scan(now)(site,[url],previous,{queueRouting:flags,limit:1});
 assert.equal(fresh.scored,1);assert.equal(fresh.reused,0);assert.equal(posts,1);
 assert.equal(fresh.visits?.[0].bodyExtractorVersion,marker);assert.equal(fresh.visits?.[0].fullSha,current.fullSha);
 assert.deepEqual(readEditorialRepairRouting(fresh,canonicalKey,now).counts,{actionable:0,recheck:0,clefPassCurrent:1,held:0});
 assert.equal((await scan(now+day)(site,[url],fresh,{queueRouting:flags,limit:1})).attempted,0);assert.equal(posts,1);assert.equal(reads,1);
}

// Omiyage's Dec 19–20 native observations removed the entire article header.
// The actual public layout now includes H1, byline and image caption. Only
// exact dated article routes with the witnessed canonical layout adopt the
// new marker; the current reading bytes/disclosure are not changed.
{
 const site='https://omiyage.antonbase.com',url=site+'/blog/2026-08-26-reader-fixture/',marker='omiyage-blog-body-v1';
 const disclosure='This page may contain affiliate links. If OMIYAGE can earn a commission from a link, the link is treated as sponsored and the purchase does not cost you more. A commercial link does not mean OMIYAGE personally bought, tested, or endorses the product unless the article explicitly documents that experience.';
 const hero='<header class="article-hero"><div class="container container--narrow"><nav class="breadcrumb" aria-label="Breadcrumb"><a href="/">Home</a> <span>/</span> <a href="/blog/category/gifts/">Gifts</a> <span>/</span> <span>Current article title</span></nav><h1 class="article-hero__title">Current article title</h1><div class="byline">B by the OMIYAGE Editorial Desk August 26, 2026 · Filed in Gifts</div></div><div class="container"><figure class="article__hero-img"><img src="/photo.jpg" alt="Photo"><figcaption>Photo credit · Illustrative photo, not the exact product described</figcaption></figure></div></header>';
 const prose='<p>'+sample+'</p><h2>Real reader decision</h2><p>Specific product budget and a practical limitation.</p><div class="product"><p>Real product information</p><a href="https://example.org">Buy on Amazon</a></div><div class="disclosure">'+disclosure+'</div><div class="tags"><a href="/blog/tag/Gifts/">#Gifts</a></div>';
 const canonical='<link rel="canonical" href="'+url+'">';
 const html='<!doctype html><html><head>'+canonical+'</head><body><header class="site-header">SITE-NOISE</header><main id="main"><article>'+hero+'<div class="section section--tight"><div class="container container--narrow article-body">'+prose+'</div></div></article></main><footer>FOOTER-NOISE</footer></body></html>';
 const current=finalDraftSample(url,site,html)!;
 const old=finalDraftSample(origin+'/blog/fixture/',origin,html.replace(hero,''))!;
 assert.ok(current&&old);assert.notEqual(current.fullSha,old.fullSha);
 assert.equal(publicExcerpt(html,site),current.excerpt); // same generic current bytes, no new content selection
 assert.equal(finalDraftSample(origin+'/blog/fixture/',origin,html)?.fullSha,current.fullSha);
 // Use the shared standards-based canonical proof, not exact attribute order.
 for(const valid of [
 html.replace(canonical,'<link href="'+url+'" rel="canonical">'),
 html.replace(canonical,'<link rel="alternate" data-fake=\'<link rel="canonical" href="'+url+'">\'>' +canonical),
 html.replace(canonical,'<script>const example=\'<link rel="canonical" href="https://example.org/">\';</script>'+canonical),
 html.replace(canonical,'<!-- <link rel="canonical" href="https://example.org/"> -->'+canonical),
 html.replace(canonical,'<LINK REL="CANONICAL" HREF="'+url+'">')
 ])assert.deepEqual(finalDraftSample(url,site,valid),current);
 assert.notEqual(finalDraftSample(url,site,html.replace('<p>'+sample+'</p>','<p>New reader instruction.</p><p>'+sample+'</p>'))?.fullSha,current.fullSha);
 assert.equal(requiredPublicExtractorVersion(url),marker);
 assert.equal(requiredPublicExtractorVersion(url.slice(0,-1)),marker);
 assert.equal(finalDraftSample(url.slice(0,-1),site,html),null);
 for(const u of [origin+'/blog/2026-08-26-reader-fixture/',site+'/blog/',site+'/blog/a/',site+'/blog/2026-08-26-reader-fixture/extra/',site+'/blog/%32%30%32%36-08-26-reader-fixture/',site+'/blog/2026-08-26-READER-fixture/',url+'?q=x',url+'#x','https://user@omiyage.antonbase.com/blog/2026-08-26-reader-fixture/','http://omiyage.antonbase.com/blog/2026-08-26-reader-fixture/','https://omiyage.antonbase.com:8443/blog/2026-08-26-reader-fixture/'])
  assert.equal(requiredPublicExtractorVersion(u),undefined,u);
 for(const bad of [
   html.replace(canonical,''),
   html.replace(canonical,canonical+canonical),
   html.replace(canonical,'').replace('<body>','<body>'+canonical),
   html.replace('</body>',canonical+'</body>'),
   html.replace('<head>','<head><base href="https://example.org/">'),
   html.replace('<head>','<head><meta http-equiv="refresh" content="0">'),
   html.replace(canonical,'<script>ignored</script x>'+canonical),
   html.replace(canonical,'<!-- ignored --!>'+canonical),
   html.replace(canonical,'<link rel="canonical alternate" href="'+url+'">'),
   html.replace(canonical,'<link rel="canonical" href="'+url+'" href="'+url+'">'),
   html.replace(canonical,'<link rel="canoni&#99;al" href="'+url+'">'),
   html.replace('</head>','</head><head></head>'),
   html.replace('</body>','<body></body>'),
   html.replace(canonical,'<link rel="canonical" href="/blog/2026-08-26-reader-fixture/">'),
   html.replace(canonical,'<link rel="canonical" href="https://other.antonbase.com/blog/2026-08-26-reader-fixture/">'),
   html.replace(canonical,'<link rel="canonical" rel="alternate" href="'+url+'">'),
   html.replace(canonical,'<link rel="canoni&#99;al" href="'+url+'">'+canonical),
   html.replace('class="article-hero"','class="not-hero"'),
   html.replace('class="article-hero__title"','class="unknown-title"'),
   html.replace(hero,''),
   html.replace('class="section section--tight"','class="unknown-section"'),
   html.replace('class="container container--narrow article-body"','class="container other-body"'),
   html.replace('<main id="main">','<main id="wrong">'),
   html.replace('</article>','</article><article><h1>Related card</h1><p>'+sample+'</p></article>'),
   html.replace('<h2>Real reader decision</h2>','<h1>Extra heading</h1><h2>Real reader decision</h2>'),
   html.replace('<p>'+sample+'</p>','<aside><p>Unknown hidden safety information</p></aside><p>'+sample+'</p>'),
   html.replace('<p>'+sample+'</p>','<nav><p>Unknown safety instruction.</p></nav><p>'+sample+'</p>'),
   html.replace('<p>'+sample+'</p>','<footer><p>Unknown safety instruction.</p></footer><p>'+sample+'</p>'),
   html.replace('<p>'+sample+'</p>','<form><p>Unknown reader instruction.</p><button>Continue</button></form><p>'+sample+'</p>'),
   html.replace('<p>'+sample+'</p>','<textarea>Unknown reader instruction.</textarea><p>'+sample+'</p>'),
   html.replace('<p>'+sample+'</p>','<iframe src="https://example.org"></iframe><p>'+sample+'</p>'),
   html.replace('<p>'+sample+'</p>','<svg><text>Unknown reader instruction.</text></svg><p>'+sample+'</p>'),
   html.replace('<p>'+sample+'</p>','<script>const extra="unknown";</script><p>'+sample+'</p>'),
   html.replace('aria-label="Breadcrumb"','aria-label="Unknown"'),
   html.replace('<span>Current article title</span>','<span>Different title or warning</span>'),
   html.replace('<span>Current article title</span>','<p>Extra product safety information</p><span>Current article title</span>'),
   html.replace('<span>Current article title</span>','Extra warning <span>Current article title</span>'),
   html.replace('<a href="/blog/category/gifts/">Gifts</a>','<a href="/blog/category/gifts/">Unrelated warning</a>'),
   html.replace('</nav>','</nav><nav class="breadcrumb"><p>Extra instructions</p></nav>'),
   html.replace('<p>'+sample+'</p>','<nav class="breadcrumb" aria-label="Breadcrumb"><a href="/">Home</a><span>/</span><span>Current article title</span></nav><p>'+sample+'</p>'),
   html.replace(disclosure,'Different unsupported disclosure'),
   html.replace('<p>'+sample+'</p>','<p title="hidden > SECRET"> '+sample+'</p>'),
   html.replace('<p>'+sample+'</p>','<p title="unclosed > SECRET '+sample+'</p>'),
   html.replace('<p>'+sample+'</p>','<p>reader@example.com '+sample+'</p>'),
   html.replace('<p>'+sample+'</p>','<p>SKU 1234567890123 '+sample+'</p>'),
   '<meta name="robots" content="noindex">'+html
 ])assert.equal(finalDraftSample(url,site,bad),null);
 // Actual previous record identity is retained even for historic passes or
 // equal current text without a marker. The existing rotation selects a
 // fresh normal native result under the same one-page/mock budget.
 const now=Date.parse('2026-12-27T02:00:00Z'),day=86_400_000,priorAt=new Date(now-day).toISOString(),key=canonicalKey(url),keys=new Set([key]),empty=new Set<string>();
 const flags={heldLookupComplete:true,releaseLookupComplete:true};
 const prior=(valueRisk:number,receipt=old)=>prepareEditorialQueueEvidence({
   status:'sampled',capturedAt:priorAt,cursor:null,inventoryCount:1,attempted:1,scored:1,
   queue:[{url,observedAt:priorAt,excerptSha:receipt.excerptSha,valueRisk,claimRisk:.1}],
   visits:[{key,at:priorAt,scoredAt:priorAt,fullSha:receipt.fullSha,excerptSha:receipt.excerptSha,valueRisk,claimRisk:.1,scoreRubricVersion:CLEF_REPAIR_RUBRIC}]
 },keys,empty,undefined,flags,true,canonicalKey);
 const past=prior(.12),oldJSON=JSON.stringify(past),same=prior(.12,current),failPast=prior(.24);
 for(const p of [past,same,failPast]){
   const r=readEditorialRepairRouting(p,canonicalKey,now);
   assert.deepEqual(r.counts,{actionable:0,recheck:1,clefPassCurrent:0,held:0});
 }
 let read=0,posts=0,mode='ok';
 const runner=(time:number)=>createEditorialTriage({freeOnly:'confirmed-free',tokenProvider:async()=> 'fixture-only'},async(input,init)=>{
   if(init?.method==='POST'){
     posts++;
     assert.deepEqual(JSON.parse(String(init.body)),{nonSensitive:true,excerpts:[current.excerpt]});
     if(mode==='denied')return new Response('',{status:429});
     return Response.json({mode:'advisory',advisoryOnly:true,model:'@cf/cloudflare/clef-flash',check:'editorial_quality_check',primaryRisk:'valueRisk',rubricVersion:CLEF_REPAIR_RUBRIC,results:[{valueRisk:.2,claimRisk:.1}],inputTokens:500,estimatedNeurons:2});
   }
   read++;assert.equal(String(input),url);
   return new Response(mode==='layout-error'?html.replace('class="article-hero"','class="wrong-hero"'):html,{headers:{'content-type':'text/html'}});
 },()=>new Date(time));
 const held=await runner(now)(site,[url],past,{queueRouting:flags,blockedKeys:keys,limit:1});
 assert.equal(held.attempted,0);assert.equal(read,0);assert.equal(posts,0);
 assert.equal(readEditorialRepairRouting(held,canonicalKey,now).counts?.held,1);
 const manual=await runner(now)(site,[url],past,{queueRouting:{...flags,manuallyHeldKeys:keys},blockedKeys:keys,limit:1});
 assert.equal(manual.attempted,0);assert.equal(manual.queue[0].excerptSha,past.queue[0].excerptSha);
 assert.deepEqual(manual.queueRouting?.manualHoldKeys,[key]);
 const fresh=await runner(now)(site,[url],past,{queueRouting:flags,limit:1});
 assert.equal(fresh.attempted,1);assert.equal(fresh.scored,1);assert.equal(fresh.reused,0);
 assert.equal(fresh.visits?.[0].fullSha,current.fullSha);assert.equal(fresh.queue[0].excerptSha,current.excerptSha);
 assert.equal(fresh.visits?.[0].bodyExtractorVersion,marker);assert.equal(fresh.queue[0].bodyExtractorVersion,marker);
 assert.deepEqual(readEditorialRepairRouting(fresh,canonicalKey,now).counts,{actionable:1,recheck:0,clefPassCurrent:0,held:0});
 assert.equal(JSON.stringify(past),oldJSON);
 const noTransfer=await runner(now)(site,[url],same,{queueRouting:flags,limit:1});
 assert.equal(noTransfer.scored,1);assert.equal(noTransfer.reused,0);assert.equal(posts,2);
 const cool=await runner(now+day)(site,[url],fresh,{queueRouting:flags,limit:1});
 assert.equal(cool.attempted,0);assert.equal(posts,2);
 mode='layout-error';
 const bad=await runner(now)(site,[url],past,{queueRouting:flags,limit:1});
 assert.equal(bad.scored,0);assert.equal(posts,2);assert.equal(bad.visits?.[0].bodyExtractorVersion,undefined);
 mode='ok';
 assert.equal((await runner(now+day)(site,[url],bad,{queueRouting:flags,limit:1})).attempted,0);
 mode='denied';const bounded=runner(now);
 const denied=await bounded(site,[url],past,{queueRouting:flags,limit:1});
 assert.equal(denied.scored,0);const prevPosts=posts;assert.equal((await bounded(site,[url],past,{queueRouting:flags,limit:1})).reason,'run_budget_or_provider_stop');assert.equal(posts,prevPosts);
 console.log('Omiyage article-hero marker: exact current text, old identity preserved, strict layout/canonical, prior recheck, holds and normal bounded native rotation');
}

const kaerimichiHeaderFixture =
  '<header class="site"><a>帰り道 masthead noise</a></header>' +
  '<main><nav class="scene-breadcrumb">site navigation noise</nav>' +
  '<article class="scene-detail">' +
  '<header class="scene-detail-head"><span>こんなとき、どうする？ / 段取り</span>' +
  '<h1>初デートで焼肉はあり？</h1>' +
  '<p>相手の好物が焼肉だと聞いた。喜ばせたい気持ちと、匂い・煙・会計の心配が同時に来る。</p></header>' +
  '<figure class="scene-visual"><figcaption>SCENE / 段取り</figcaption></figure>' +
  '<section class="answer-first"><h2>とりあえず、こう動く。</h2><p>'+sample+'</p></section>' +
  '<section class="say-this"><h2>そのまま使える、ひと言</h2><blockquote>'+sample+'</blockquote></section>' +
  '<section class="scene-steps"><h2>やることは、この順番</h2><p>'+sample+'</p></section>' +
  '</article></main><footer>site footer noise</footer>';
const kaerimichiExcerpt=publicExcerpt(kaerimichiHeaderFixture);
assert.ok(kaerimichiExcerpt);
assert.match(kaerimichiExcerpt,/初デートで焼肉はあり？/);
assert.match(kaerimichiExcerpt,/匂い・煙・会計の心配/);
assert.doesNotMatch(kaerimichiExcerpt,/masthead noise|navigation noise|footer noise/);

// Public Flights detail shape: main has a body h1/sections and two unrelated recommendation cards.
const flightsFixture =
  '<script type="application/ld+json">{"@type":"Book","name":"飛行体"}</script>' +
  '<header class="site">site masthead noise</header>' +
  '<main><div class="reading-book-detail-text"><h1>飛行体</h1>' +
  '<section><h2>選書理由</h2><p>'+sample+'</p></section>' +
  '<section><h2>この本について</h2><p>'+sample+'</p></section>' +
  '<section><h2>なぜ読むべきか</h2><p>'+sample+'</p></section></div>' +
  '<section class="recommendations"><article><h2>Outline card</h2><p>'+sample+'</p></article>' +
  '<article><h2>Die Ausgewanderten card</h2><p>'+sample+'</p></article></section></main>';
const flightsExcerpt=publicExcerpt(flightsFixture);
assert.ok(flightsExcerpt);
assert.match(flightsExcerpt,/飛行体/);
assert.match(flightsExcerpt,/選書理由/);
assert.doesNotMatch(flightsExcerpt,/Outline card|Die Ausgewanderten card/);

// A short Book detail shell with an outside H1 and one related-book card is ambiguous: fail closed, not the card.
const bookShellWithOneRecommendation =
  '<script type="application/ld+json">{"@type":"Book","name":"飛行体"}</script>' +
  '<main><h1>飛行体</h1><p>本文の読みどころはまだありません。</p>' +
  '<section class="recommendations"><article><h2>Outline recommendation</h2><p>'+sample+'</p></article></section></main>';
assert.equal(publicExcerpt(bookShellWithOneRecommendation),null);

// Ordinary single article without its own H1 remains eligible when its body is substantial.
const ordinarySingleArticle = '<main><article><h2>本文</h2><p>'+sample+'</p></article></main>';
assert.ok(publicExcerpt(ordinarySingleArticle));

// A real Article with its own H1 is a stronger primary candidate than a short outer shell heading.
const articleWithOwnHeadline =
  '<script type="application/ld+json">{"@type":"Article","headline":"本当の見出し"}</script>' +
  '<main><h1>ニュース</h1><article><h1>本当の見出し</h1><p>'+sample+'</p></article></main>';
assert.match(publicExcerpt(articleWithOwnHeadline)??'',/本当の見出し/);

// A recommendation H1 under Book metadata must not be mistaken for the short outer Book shell.
const bookShellWithRecommendationHeadline =
  '<script type="application/ld+json">{"@type":"Book","name":"飛行体"}</script>' +
  '<main><h1>飛行体</h1><p>本文の読みどころはまだありません。</p>' +
  '<section class="recommendations"><article><h1>Outline recommendation</h1><p>'+sample+'</p></article></section></main>';
assert.equal(publicExcerpt(bookShellWithRecommendationHeadline),null);

// JSON-LD @type arrays must receive the same Book-detail protection.
const bookArrayShellWithOneRecommendation = bookShellWithOneRecommendation.replace('"@type":"Book"','"@type":["Book","CreativeWork"]');
assert.equal(publicExcerpt(bookArrayShellWithOneRecommendation),null);
// A complete outer article may contain nested article cards. Keep the rest of the outer reader body.
const profileCard=(name:string)=>'<article data-host="'+name+'"><h2>'+name+'</h2>'+sample+'</article>';
const nestedRui='<header>profile header noise</header><nav>profile navigation noise</nav><article class="wrap room"><h1>Rui room</h1>'+sample+profileCard('Rui activity')+profileCard('Rui collection')+'<section>本棚の記録と、後から加わったお隣さんとの立ち話。</section><script>script-only secret</script></article><footer>footer noise</footer>';
const ruiExcerpt=publicExcerpt(nestedRui);
assert.ok(ruiExcerpt);
assert.match(ruiExcerpt,/本棚の記録/);
assert.match(ruiExcerpt,/お隣さんとの立ち話/);
assert.doesNotMatch(ruiExcerpt,/profile header noise|navigation noise|footer noise|script-only secret/);
// A separately named nested profile proves this is a shared template case, not a Rui-only exception.
const nestedFumi='<article class="wrap room"><h1>Fumi room</h1>'+profileCard('Fumi activity')+'<section>別の棚には、次に試す観察記録と近所の人への短い声かけが残る。</section></article>';
const fumiExcerpt=publicExcerpt(nestedFumi);
assert.ok(fumiExcerpt);
assert.match(fumiExcerpt,/次に試す観察記録/);
assert.match(fumiExcerpt,/近所の人への短い声かけ/);
// Preserve top-level sibling rejection, empty/malformed fail-closed behavior and the 180-character floor.
assert.equal(publicExcerpt('<article>'+sample+'</article><article>'+sample+'</article>'),null);
assert.equal(publicExcerpt('<article></article>'),null);
assert.equal(publicExcerpt('<main><article>'+sample+'</main>'),null);
assert.equal(publicExcerpt('</article><article>'+sample+'</article>'),null);
assert.equal(publicExcerpt('<article>'+('short text '.repeat(10))+'</article>'),null);
assert.ok(publicExcerpt('<main>'+sample+'</main>'));
// Custom elements whose names start with "article" are not HTML <article> elements.
const customArticleCardPage='<main><p>'+sample+'</p><article-card>関連記事一覧</article-card><article-card>関連資料</article-card></main>';
const customArticleCardExcerpt=publicExcerpt(customArticleCardPage);
assert.ok(customArticleCardExcerpt);
assert.match(customArticleCardExcerpt,/関連記事一覧/);
assert.match(customArticleCardExcerpt,/関連資料/);
// A tag-looking example inside a quoted attribute is not page structure.
const tagTeachingPage='<main><span title="HTMLの <article> 要素を説明">タグ教材</span><p>'+sample+'</p></main>';
const tagTeachingExcerpt=publicExcerpt(tagTeachingPage);
assert.ok(tagTeachingExcerpt);
assert.match(tagTeachingExcerpt,/タグ教材/);
assert.match(tagTeachingExcerpt,/Public reader guidance/);
assert.deepEqual(selectPages(urls,urls[3]),[urls[4],urls[5],urls[0],urls[1]]);
let calls=0,provider=0,mode='ok',changed=false,time=Date.parse('2026-12-09T00:00:00Z');
const fetcher:typeof fetch=async(input,init)=>{
  calls++;
  const url=String(input);
  if(url.startsWith(origin)){assert.equal(init?.redirect,'manual');assert.equal((init?.headers as any)?.authorization,undefined);return mode==='fetch-fail'?new Response('',{status:503}):new Response('<article>'+sample+(changed?' Content updated.':'')+'</article>',{headers:{'content-type':'text/html'}});}
  provider++;assert.match(url,/my-portal-agent.netlify.app\/internal\/editorial-triage$/);const body=JSON.parse(String(init?.body));
  assert.equal((init?.headers as any).authorization,'Bearer fixture-jwt');assert.ok(!JSON.stringify(body).includes(origin));assert.ok(body.excerpts.length>=1&&body.excerpts.length<=4);assert.equal(body.nonSensitive,true);
  if(mode==='denied')return new Response('',{status:403});
  const results=body.excerpts.map(()=>({valueRisk:mode==='invalid'?2:.8,claimRisk:.3}));
  return Response.json({mode:'advisory',advisoryOnly:true,results,inputTokens:200,estimatedNeurons:.691});
};
const scan=createEditorialTriage({tokenProvider:async()=> 'fixture-jwt',freeOnly:'confirmed-free'},fetcher,()=>new Date(time));
assert.equal((await createEditorialTriage({},fetcher)(origin,urls)).status,'skipped');assert.equal(calls,0);
assert.equal(articleRoute(origin+'/about/'),'utility');
assert.equal(articleRoute(origin+'/affiliate-disclosure/'),'utility');
assert.equal(articleRoute(origin+'/articles/'),'utility');
assert.equal(articleRoute(origin+'/c/after/'),'utility');
assert.equal(articleRoute(origin+'/facets/action'),'utility');
assert.equal(articleRoute(origin+'/blog/real-article/'),'article');
assert.equal(articleRoute(origin+'/blog/c'),'article');
assert.equal(articleRoute(origin+'/blog/faq'),'article');
assert.equal(articleRoute(origin+'/root-slug/'),'unknown');

// Bungu's actual public sitemap-0.xml (2026-12-27 JST): 101 URLs,
// SHA-256 e890fa18d7a43a921326c78cabcc7dce98f8ab6bfc1e0c354a6c1a048fc059c5.
// The single unknown route /stores/ is a PageLayout directory of PostCards;
// all 87 dated article pages remain candidates. No page HTML or score copied.
{
 const site='https://bungu.antonbase.com',stores=site+'/stores/';
 const sitemap=[
   "/",
   "/about/",
   "/affiliate-disclosure/",
   "/awards/",
   "/blog/",
   "/blog/2026-08-07-midori-md-notebook-review/",
   "/blog/2026-08-08-kokuyo-campus-review/",
   "/blog/2026-08-09-pilot-capless-review/",
   "/blog/2026-08-10-loft-stationery-floor-guide/",
   "/blog/2026-08-11-itoya-ginza-field-guide/",
   "/blog/2026-08-12-travelers-notebook-system/",
   "/blog/2026-08-13-jibun-techo-vs-hobonichi/",
   "/blog/2026-08-14-awards-controversy/",
   "/blog/2026-08-15-awards-winners-worth-importing/",
   "/blog/2026-08-16-hobonichi-techo-guide/",
   "/blog/2026-08-16-japan-stationery-awards-2026/",
   "/blog/2026-08-23-japanese-ballpoint-pens-overseas-buyers/",
   "/blog/2026-08-23-japanese-stationery-makers-guide/",
   "/blog/2026-08-23-japanese-stationery-popular-overseas/",
   "/blog/2026-08-23-japanese-stationery-souvenir-guide/",
   "/blog/2026-08-24-custom-fountain-pen-tokyo/",
   "/blog/2026-08-24-fountain-pen-ink-tokyo/",
   "/blog/2026-08-24-ginza-stationery-stores-besides-itoya/",
   "/blog/2026-08-24-hobonichi-2027-release-date/",
   "/blog/2026-08-24-hobonichi-2027-where-to-buy/",
   "/blog/2026-08-24-hobonichi-store-tokyo-visit-guide/",
   "/blog/2026-08-24-japan-stationery-fair-2027/",
   "/blog/2026-08-24-japanese-stationery-awards-2027/",
   "/blog/2026-08-24-japanese-stationery-calligraphy-museum-tokyo/",
   "/blog/2026-08-24-japanese-stationery-festival-2027/",
   "/blog/2026-08-24-japanese-stationery-gift-set/",
   "/blog/2026-08-24-japanese-stationery-museum-tokyo/",
   "/blog/2026-08-24-japanese-stationery-shopping-tokyo-beginners/",
   "/blog/2026-08-24-japanese-stationery-store-tokyo-english-help/",
   "/blog/2026-08-24-japanese-stationery-stores-haneda-airport/",
   "/blog/2026-08-24-japanese-stationery-stores-near-tokyo-station/",
   "/blog/2026-08-24-paper-tree-tokyo-stationery-workshop/",
   "/blog/2026-08-24-tokyo-letterpress-workshop/",
   "/blog/2026-08-24-tokyo-paper-making-workshop/",
   "/blog/2026-08-24-tokyo-paper-museum/",
   "/blog/2026-08-24-tokyo-stamp-festival-stationery/",
   "/blog/2026-08-24-tokyo-stationery-letter-writing/",
   "/blog/2026-08-24-tokyo-stationery-shopping-tax-free/",
   "/blog/2026-08-24-tokyo-stationery-stores-washi-paper/",
   "/blog/2026-08-24-tokyo-stationery-workshop/",
   "/blog/2026-08-24-travelers-notebook-2027-diary-tokyo/",
   "/blog/2026-08-24-travelers-notebook-tokyo-brass-charm/",
   "/blog/2026-08-24-travelers-notebook-tokyo-station-edition/",
   "/blog/2026-08-24-travelers-notebook-tokyo-stores/",
   "/blog/2026-08-24-where-to-buy-hobonichi-2027-tokyo/",
   "/blog/2026-08-26-ancora-fountain-pen-tokyo/",
   "/blog/2026-08-26-fountain-pen-store-tokyo/",
   "/blog/2026-08-26-fountain-pen-tokyo/",
   "/blog/2026-08-26-hobonichi-a5-a6-choice/",
   "/blog/2026-08-26-hobonichi-cover-what-to-put/",
   "/blog/2026-08-26-hobonichi-planner-does-not-continue/",
   "/blog/2026-08-26-hobonichi-recommended-pen/",
   "/blog/2026-08-26-hobonichi-restock-when/",
   "/blog/2026-08-26-hobonichi-size/",
   "/blog/2026-08-26-hobonichi-start-month/",
   "/blog/2026-08-26-hobonichi-weeks-2027/",
   "/blog/2026-08-26-japanese-fountain-pen-brands/",
   "/blog/2026-08-26-japanese-fountain-pen-ink-brands/",
   "/blog/2026-08-26-japanese-fountain-pen-paper/",
   "/blog/2026-08-26-japanese-pen-store-near-me/",
   "/blog/2026-08-26-japanese-pen-store-online/",
   "/blog/2026-08-26-japanese-planner-brands/",
   "/blog/2026-08-26-japanese-planner-notebook/",
   "/blog/2026-08-26-japanese-planner-stickers/",
   "/blog/2026-08-26-japanese-planner-undated/",
   "/blog/2026-08-26-japanese-stationery-kyoto/",
   "/blog/2026-08-26-japanese-stationery-store-osaka/",
   "/blog/2026-08-26-kakimori-custom-notebook/",
   "/blog/2026-08-26-kakimori-dip-pen/",
   "/blog/2026-08-26-kakimori-tokyo/",
   "/blog/2026-08-26-pilot-custom-823-price-japan/",
   "/blog/2026-08-26-pilot-custom-823-review/",
   "/blog/2026-08-26-pilot-custom-823-vs-743/",
   "/blog/2026-08-26-pilot-namiki-fountain-pen-ink/",
   "/blog/2026-08-26-platinum-fountain-pen-beginner/",
   "/blog/2026-08-26-platinum-fountain-pen-ink-cleaner-kit/",
   "/blog/2026-08-26-sailor-fountain-pen-beginner/",
   "/blog/2026-08-26-sailor-pro-gear-21k/",
   "/blog/2026-08-26-sailor-pro-gear-slim-mini/",
   "/blog/2026-08-26-sailor-pro-gear-slim-review/",
   "/blog/2026-08-26-sailor-pro-gear-slim-shikiori/",
   "/blog/2026-08-26-suuzando-hashimoto-kyoto-stationery/",
   "/blog/2026-08-26-taccia-fountain-pen-ink/",
   "/blog/2026-08-26-travelers-notebook-20th-anniversary/",
   "/blog/2026-08-26-travelers-notebook-passport-inserts/",
   "/blog/2026-08-26-travelers-notebook-passport-size/",
   "/blog/2026-10-05-tokyo-stationery-stores-route-guide/",
   "/blog/category/fountain-pens/",
   "/blog/category/guides/",
   "/blog/category/journal/",
   "/blog/category/planners/",
   "/blog/category/reviews/",
   "/blog/category/stationery/",
   "/blog/category/writing%20tools/",
   "/privacy/",
   "/stores/",
 ].map(path=>site+path);
 assert.equal(sitemap.length,101);
 const inventory=sitemap.map(url=>publicArticleUrl(url,site)).filter((url):url is string=>url!==null);
 assert.equal(inventory.length,93);
 const articles=inventory.filter(url=>articleRoute(url)==='article');
 const utilities=inventory.filter(url=>articleRoute(url)==='utility');
 assert.equal(articles.length,87);
 assert.deepEqual(articles,sitemap.filter(url=>/\/blog\/\d{4}-\d{2}-\d{2}-/.test(url)));
 assert.deepEqual(utilities.map(url=>url.slice(site.length)),['/about/','/affiliate-disclosure/','/awards/','/blog/','/privacy/','/stores/']);
 assert.equal(inventory.filter(url=>articleRoute(url)==='unknown').length,0);
 assert.equal(articleRoute(site+'/stores'),'utility');
 for(const url of [
   origin+'/stores/',site+'/stores/detail/',site+'/%73tores/',site+'/Stores/',site+'//stores/',
   site+'/stores/?q=1',site+'/stores/#a','https://reader@bungu.antonbase.com/stores/',
   'https://bungu.antonbase.com:8443/stores/','http://bungu.antonbase.com/stores/',
 ])assert.equal(articleRoute(url),'unknown',url);
 assert.equal(articleRoute(site+'/blog/stores/'),'article');
 assert.equal(publicArticleUrl(site+'/stores/?q=1',site),null);
 assert.equal(publicArticleUrl(site+'/stores/#a',site),null);
 assert.equal(publicArticleUrl('https://reader@bungu.antonbase.com/stores/',site),null);
 assert.equal(publicArticleUrl('https://bungu.antonbase.com:8443/stores/',site),null);
 const now=new Date('2026-12-27T01:00:00Z'),at=now.getTime(),capturedAt=now.toISOString();
 assert.deepEqual(selectEligible(articles,null,[],at,4).selected,articles.slice(0,4));
 const first=articles[0],held=new Set([canonicalKey(first)]);
 const keptVisit={key:canonicalKey(stores),at:capturedAt,unavailable:true};
 const scoredArticle={key:canonicalKey(articles[1]),at:capturedAt,fullSha:'1'.repeat(64),excerptSha:'2'.repeat(64),valueRisk:.35,claimRisk:.2,scoredAt:capturedAt,scoreRubricVersion:CLEF_REPAIR_RUBRIC};
 const previous={status:'partial' as const,capturedAt,cursor:null,inventoryCount:93,attempted:0,scored:0,queue:[{url:articles[1],observedAt:capturedAt,excerptSha:scoredArticle.excerptSha,valueRisk:.35,claimRisk:.2}],visits:[keptVisit,scoredArticle]};
 const noNetwork=await createEditorialTriage({},async()=>{throw Error('unexpected network');},()=>now)(site,sitemap,previous,{blockedKeys:held,limit:4});
 assert.equal(noNetwork.inventoryCount,93);
 assert.equal(noNetwork.eligibleCount,86);
 assert.equal(noNetwork.excludedCount,6);
 assert.equal(noNetwork.taskSuppressed,1);
 assert.equal(noNetwork.attempted,0);
 assert.deepEqual(noNetwork.visits,previous.visits);
 assert.deepEqual(noNetwork.queue,previous.queue);
 assert.equal(noNetwork.reason,'free_ai_configuration_unavailable');
 const fetched:string[]=[],requests:number[]=[];
 const read=await createEditorialTriage({tokenProvider:async()=> 'fixture-only',freeOnly:'confirmed-free',budgetDay:editorialBudgetDay(now)},async(input,init)=>{
   const url=String(input);
   if(url.startsWith(site)){
     fetched.push(url);
     assert.equal(init?.redirect,'manual');
     return new Response('<article>'+sample+' '+url.split('/').at(-2)+'</article>',{headers:{'content-type':'text/html'}});
   }
   const body=JSON.parse(String(init?.body));requests.push(body.excerpts.length);
   assert.ok(!JSON.stringify(body).includes(site));
   return Response.json({mode:'advisory',advisoryOnly:true,model:'@cf/cloudflare/clef-flash',check:'editorial_quality_check',primaryRisk:'valueRisk',rubricVersion:CLEF_REPAIR_RUBRIC,results:body.excerpts.map(()=>({valueRisk:.35,claimRisk:.2})),inputTokens:100,estimatedNeurons:.3455});
 },()=>now)(site,sitemap,previous,{blockedKeys:held,limit:4,queueRouting:{heldLookupComplete:true,releaseLookupComplete:true}});
 assert.deepEqual(fetched,articles.slice(2,6));
 assert.deepEqual(requests,[4]);
 assert.equal(read.scored,4);assert.equal(read.excludedCount,6);assert.equal(read.taskSuppressed,1);
 assert.equal(read.queueRouting?.heldInScope,1);
 assert.equal(read.cursor,articles[5]);assert.equal(read.routeCursors?.article,articles[5]);assert.equal(read.routeCursors?.unknown,null);
 assert.ok(read.visits?.some(v=>v.key===keptVisit.key&&v.unavailable));
 assert.ok(read.visits?.some(v=>v.key===scoredArticle.key&&v.excerptSha===scoredArticle.excerptSha&&v.valueRisk===.35));
 assert.ok(!read.queue.some(q=>q.url===stores));
 console.log('Bungu stores hub: actual 101 URLs, 87 articles retained, no hub model slot, existing budget/held/visit evidence preserved');
}

// Kokeniwa JP generated dist/fans/index.html from main (Git blob
// a74836b13bef22d7fe5712d60ee933e715c0855e), a CollectionPage with hasPart
// Article metadata and guide links, not an Article body. No new score.
{
 const site='https://ja.kokeniwa.net',hub=site+'/fans/',guide=site+'/fans/ita-bag-sizes/';
 const h=readFileSync(new URL('./fixtures/kokeniwa-ja-fans-index.html',import.meta.url),'utf8');
 const guideHtml=readFileSync(new URL('./fixtures/kokeniwa-ja-badge-grid-public.html',import.meta.url),'utf8');
 assert.match(h,/<link rel="canonical" href="https:\/\/ja\.kokeniwa\.net\/fans\/">/);
 assert.match(h,/"@type":\s*"CollectionPage"/);
 assert.match(h,/"hasPart":\s*\[\{\s*"@type":\s*"Article"/);
 assert.doesNotMatch(h,/<article\b/i);
 assert.equal(articleRoute(hub),'utility');
 assert.equal(articleRoute(hub.slice(0,-1)),'utility');
 assert.equal(finalDraftSample(hub,site,h),null);
 assert.equal(finalDraftSample(hub,site,h,'full-article-if-fits-v3'),null);
 assert.equal(articleRoute(guide),'unknown');
 assert.equal(articleRoute(site+'/fans/japanese-preorder-labels/'),'unknown');
 const guideV1=finalDraftSample(guide,site,guideHtml),guideV3=finalDraftSample(guide,site,guideHtml,'full-article-if-fits-v3');
 assert.ok(guideV1&&guideV3);
 assert.equal(guideV1.fullSha,'b6a3adb0ecdf184a1aa0c2f187933e5389906333f21c75772743c010b2a6e220');
 assert.equal(guideV3.fullSha,guideV1.fullSha);
 for(const url of [origin+'/fans/','https://en.kokeniwa.net/fans/',site+'/Fans/',
    site+'/%66ans/',site+'//fans/',hub+'?q=1',hub+'#link',hub+'\n',
    'http://ja.kokeniwa.net/fans/','https://ja.kokeniwa.net:443/fans/',
    'https://ja.kokeniwa.net:8443/fans/','https://reader@ja.kokeniwa.net/fans/'])assert.equal(articleRoute(url),'unknown',url);
 assert.equal(articleRoute(site+'/books/anime-manga-japanese-250/'),'article');
 assert.equal(articleRoute('https://en.kokeniwa.net/blog/topic/unknown/'),'article');
 // Synthetic historic receipt for a high-risk legacy hub. It must remain in
 // the per-URL visit ledger, never be rewritten as a pass, and not take a
 // new native slot from the independently eligible guide.
 const now=new Date('2027-01-01T12:00:00Z'),at=now.getTime(),capturedAt=now.toISOString();
 const hubKey=canonicalKey(hub);
 const oldVisit={key:hubKey,at:capturedAt,scoredAt:capturedAt,fullSha:'1'.repeat(64),excerptSha:'2'.repeat(64),valueRisk:.7553,claimRisk:.4,scoreRubricVersion:CLEF_REPAIR_RUBRIC,routingObservation:{inventorySeenAt:capturedAt}};
 const oldQueue=[{url:hub,observedAt:capturedAt,excerptSha:oldVisit.excerptSha,valueRisk:oldVisit.valueRisk,claimRisk:oldVisit.claimRisk}];
 // Run the exact same historical FAIL both without and with a manual hold.
 // An empty hold set must not hide a bad route classification.
 for(const held of [false,true]){
  const flags={heldLookupComplete:true,releaseLookupComplete:true,manuallyHeldKeys:new Set<string>(held?[hubKey]:[])};
  const previous=prepareEditorialQueueEvidence({
   status:'partial',capturedAt,cursor:null,inventoryCount:2,attempted:0,scored:0,queue:oldQueue,visits:[oldVisit]
  },new Set([hubKey,canonicalKey(guide)]),flags.manuallyHeldKeys,undefined,flags,true,canonicalKey);
  assert.deepEqual(selectEligible([hub,guide],null,[],at,4).selected,[guide]);
  const noNetwork=await createEditorialTriage({},async()=>{throw Error('unexpected network');},()=>now)(
   site,[hub,guide],previous,{limit:4,blockedKeys:flags.manuallyHeldKeys,queueRouting:flags});
  assert.equal(noNetwork.inventoryCount,2);assert.equal(noNetwork.eligibleCount,1);assert.equal(noNetwork.excludedCount,1);
  assert.equal(noNetwork.attempted,0);assert.equal(noNetwork.scored,0);
  assert.deepEqual(noNetwork.queue,[]);assert.deepEqual(noNetwork.visits,[oldVisit]);
  assert.deepEqual(noNetwork.queueRouting?.manualHoldKeys,held?[hubKey]:[]);
  assert.equal(noNetwork.queueRouting?.unscoredInInventory,1);
  // The selected real guide is the sole fetch and inference request.
  const fetched:string[]=[],requests:number[]=[];
  const read=await createEditorialTriage({tokenProvider:async()=> 'fixture-only',freeOnly:'confirmed-free',budgetDay:editorialBudgetDay(now)},async(input,init)=>{
   const url=String(input);
   if(url.startsWith(site)){
    fetched.push(url);assert.equal(url,guide);assert.equal(init?.redirect,'manual');
    return new Response(guideHtml,{headers:{'content-type':'text/html'}});
   }
   const body=JSON.parse(String(init?.body));requests.push(body.excerpts.length);
   return Response.json({mode:'advisory',advisoryOnly:true,model:'@cf/cloudflare/clef-flash',check:'editorial_quality_check',primaryRisk:'valueRisk',rubricVersion:CLEF_REPAIR_RUBRIC,results:body.excerpts.map(()=>({valueRisk:.35,claimRisk:.2})),inputTokens:100,estimatedNeurons:.3455});
  },()=>now)(site,[hub,guide],previous,{limit:4,blockedKeys:flags.manuallyHeldKeys,queueRouting:flags});
  assert.deepEqual(fetched,[guide]);assert.deepEqual(requests,[1]);
  assert.equal(read.scored,1);assert.equal(read.excludedCount,1);assert.deepEqual(read.visits?.find(v=>v.key===hubKey),oldVisit);
  assert.deepEqual(read.queue.map(q=>q.url),[guide]);
 }
 console.log('Kokeniwa JP fans index: exact collection route, no regrade or pass, historic visit retained, real guide eligible');
}


// Hobbipedia public /people/rui/ (2027-01-02, normal editorial fetch,
// raw HTML SHA-256 6994cc1fb5ef6fce883b27e030cf1dfe2af5569d705a29d75abba1506dce1444).
// Its top-level <article class="wrap room"> wraps character navigation and
// linked guide cards. Existing generic extraction used to accept this as
// a 2,179-byte V3 body with SHA 42b0f48c167f487069e4fab78acd77b473a1544e183873850ec8b1ac38293b87.
// This is only a route correction, not a rewrite or Clef pass.
{
 const site='https://hobbipedia.antonbase.com';
 const rooms=['fumi','tatsu','chiyo','mame','sumi','rui'].map(slug=>site+'/people/'+slug+'/');
 const room=rooms[5],guide=site+'/guides/moonrise-direction/',child=room+'article/';
 const h=readFileSync(new URL('./fixtures/hobbipedia-rui-room.html',import.meta.url),'utf8');
 assert.ok(h.includes('<link rel="canonical" href="'+room+'">'));
 assert.match(h,/<meta property="og:type" content="website">/);
 assert.match(h,/"@type":"WebPage"/);
 assert.doesNotMatch(h,/"@type":"(?:Article|BlogPosting|NewsArticle)"/);
 assert.match(h,/<article class="wrap room">/);
 assert.ok(h.includes('href="/guides/moonrise-direction/"'));
 for(const url of rooms)assert.equal(articleRoute(url),'utility',url);
 assert.equal(finalDraftSample(room,site,h),null);
 assert.equal(finalDraftSample(room,site,h,'full-article-if-fits-v3'),null);
 assert.equal(articleRoute(guide),'article');
 for(const url of [child,site+'/people/unknown/',site+'/people/',room.slice(0,-1),
    site+'/People/rui/',site+'/people/Rui/',site+'/%70eople/rui/',site+'//people/rui/',
    room+'?q=1',room+'#link',room+'\n',
    'http://hobbipedia.antonbase.com/people/rui/','https://hobbipedia.antonbase.com:443/people/rui/',
    'https://hobbipedia.antonbase.com:8443/people/rui/','https://reader@hobbipedia.antonbase.com/people/rui/',
    'https://other.antonbase.com/people/rui/'])assert.equal(articleRoute(url),'unknown',url);
 const articleHtml='<!doctype html><html><head><meta name="robots" content="index,follow"><link rel="canonical" href="'+guide+'"></head><body><main><article><h1>Guide</h1><p>'+sample+'</p></article></main></body></html>';
 assert.ok(finalDraftSample(guide,site,articleHtml,'full-article-if-fits-v3'));
 assert.equal(finalDraftSample(guide,site,'<meta name="robots" content="noindex">'+articleHtml,'full-article-if-fits-v3'),null);
 assert.equal(finalDraftSample(guide,site,articleHtml.replace(sample,sample+' reader@example.com'),'full-article-if-fits-v3'),null);
 assert.equal(finalDraftSample(guide,site,articleHtml.replace(sample,sample.repeat(30)),'full-article-if-fits-v3'),null);
 assert.equal(finalDraftSample(guide,'https://other.antonbase.com',articleHtml,'full-article-if-fits-v3'),null);
 // Preserve existing per-URL score/history and manual hold without using a
 // new fetch, native slot, or fictitious pass for an excluded profile.
 const now=new Date('2027-01-02T05:45:00Z'),capturedAt=now.toISOString(),roomKey=canonicalKey(room);
 const visit={key:roomKey,at:capturedAt,scoredAt:capturedAt,fullSha:'1'.repeat(64),excerptSha:'2'.repeat(64),valueRisk:.2501,claimRisk:.4,scoreRubricVersion:CLEF_REPAIR_RUBRIC,routingObservation:{inventorySeenAt:capturedAt}};
 const queue=[{url:room,observedAt:capturedAt,excerptSha:visit.excerptSha,valueRisk:visit.valueRisk,claimRisk:visit.claimRisk}];
 for(const held of [false,true]){
  const flags={heldLookupComplete:true,releaseLookupComplete:true,manuallyHeldKeys:new Set<string>(held?[roomKey]:[])};
  const previous=prepareEditorialQueueEvidence({
   status:'partial',capturedAt,cursor:null,inventoryCount:2,attempted:0,scored:0,queue,visits:[visit]
  },new Set([roomKey,canonicalKey(guide)]),flags.manuallyHeldKeys,undefined,flags,true,canonicalKey);
  assert.deepEqual(selectEligible([room,guide],null,[],now.getTime(),4).selected,[guide]);
  const result=await createEditorialTriage({},async()=>{throw Error('unexpected network');},()=>now)(
   site,[room,guide],previous,{limit:4,blockedKeys:flags.manuallyHeldKeys,queueRouting:flags});
  assert.equal(result.inventoryCount,2);assert.equal(result.eligibleCount,1);assert.equal(result.excludedCount,1);
  assert.equal(result.attempted,0);assert.equal(result.scored,0);
  assert.deepEqual(result.queue,[]);assert.deepEqual(result.visits,[visit]);
  assert.deepEqual(result.queueRouting?.manualHoldKeys,held?[roomKey]:[]);
  assert.equal(result.queueRouting?.unscoredInInventory,1);
 }
 console.log('Hobbipedia cast rooms: six exact nonarticle routes, no regrade or pass; historic visit/hold retained and guide eligible');
}

// Kokeniwa EN's generated /blog/topic/{slug}/ archives are navigation indexes,
// not educational article bodies. Exact TOPICS identities from site/templates/blog.py.
// Accounting fixture from public repository Git blob ad9f81a40bb2797bdf1cc31a21d0cd91fd594326;
// actual child BlogPosting fixture from Git blob e3e68ea46431a26d9d1c41a3cd6d4af80aa64126.
{
 const site='https://en.kokeniwa.net';
 const slugs=['accounting','reading','legal','vocabulary','study'];
 const hubs=slugs.map(slug=>site+'/blog/topic/'+slug+'/');
 const hub=hubs[0],guide=site+'/blog/accounting-journal-entries-english/';
 const h=readFileSync(new URL('./fixtures/kokeniwa-en-accounting-topic.html',import.meta.url),'utf8');
 const guideHtml=readFileSync(new URL('./fixtures/kokeniwa-en-accounting-article.html',import.meta.url),'utf8');
 assert.ok(h.includes('<link rel="canonical" href="'+hub+'">'));
 assert.match(h,/<meta property="og:type" content="website">/);
 assert.match(h,/"@type":\s*"BreadcrumbList"/);
 assert.doesNotMatch(h,/"@type":\s*"(?:Article|BlogPosting)"/);
 const main=h.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1]??'';
 assert.ok(main);assert.doesNotMatch(main,/<article\b/i);
 assert.match(main,/class="topic-rail"/);
 assert.match(main,/class="post-featured/);
 assert.match(main,/class="post-grid"/);
 assert.ok(main.includes('href="/blog/accounting-journal-entries-english/"'));
 for(const u of hubs){
   assert.equal(articleRoute(u),'utility');
   assert.equal(articleRoute(u.slice(0,-1)),'utility');
 }
 assert.equal(finalDraftSample(hub,site,h),null);
 assert.equal(finalDraftSample(hub,site,h,'full-article-if-fits-v3'),null);
 const guides=['accounting-english-basics','eibun-kaishaku-how-to','legal-english-first-steps','how-to-memorize-english-words','how-to-use-this-site'];
 for(const slug of guides)assert.equal(articleRoute(site+'/blog/'+slug+'/'),'article');
 for(const url of ['https://ja.kokeniwa.net/blog/topic/accounting/',origin+'/blog/topic/accounting/',
  site+'/blog/topic/new-subject/',site+'/blog/topic/accounting/details/',site+'/blog/topic/Accounting/',
  site+'/blog/topic/%61ccounting/',site+'//blog/topic/accounting/',hub+'?q=1',hub+'#link',hub+'\n',
  'http://en.kokeniwa.net/blog/topic/accounting/','https://en.kokeniwa.net:443/blog/topic/accounting/',
  'https://en.kokeniwa.net:8443/blog/topic/accounting/','https://reader@en.kokeniwa.net/blog/topic/accounting/'])
  assert.equal(articleRoute(url),'article',url);
 assert.match(guideHtml,/<meta property="og:type" content="article">/);
 assert.match(guideHtml,/"@type":\s*"BlogPosting"/);
 assert.match(guideHtml,/<article\b/);
 const guideV1=finalDraftSample(guide,site,guideHtml),guideV3=finalDraftSample(guide,site,guideHtml,'full-article-if-fits-v3');
 assert.ok(guideV1&&guideV3);
 const now=new Date('2027-01-01T12:00:00Z'),at=now.getTime(),capturedAt=now.toISOString();
 const hubKey=canonicalKey(hub);
 const oldVisit={key:hubKey,at:capturedAt,scoredAt:capturedAt,fullSha:'1'.repeat(64),excerptSha:'2'.repeat(64),valueRisk:.6343,claimRisk:.4,scoreRubricVersion:CLEF_REPAIR_RUBRIC,routingObservation:{inventorySeenAt:capturedAt}};
 const oldQueue=[{url:hub,observedAt:capturedAt,excerptSha:oldVisit.excerptSha,valueRisk:oldVisit.valueRisk,claimRisk:oldVisit.claimRisk}];
 const inventory=[...hubs,guide];
 // No manual hold: classification alone must retire only the article worklist row.
 // Also prove a real manual-hold marker is preserved if already present.
 for(const held of [false,true]){
 const flags={heldLookupComplete:true,releaseLookupComplete:true,manuallyHeldKeys:new Set<string>(held?[hubKey]:[])};
 const previous=prepareEditorialQueueEvidence({
   status:'partial',capturedAt,cursor:null,inventoryCount:6,attempted:0,scored:0,queue:oldQueue,visits:[oldVisit]
 },new Set(inventory.map(canonicalKey)),flags.manuallyHeldKeys,undefined,flags,true,canonicalKey);
 assert.deepEqual(selectEligible(inventory,null,[],at,4).selected,[guide]);
 const noNetwork=await createEditorialTriage({},async()=>{throw Error('unexpected network');},()=>now)(
   site,inventory,previous,{limit:4,blockedKeys:flags.manuallyHeldKeys,queueRouting:flags});
 assert.equal(noNetwork.inventoryCount,6);assert.equal(noNetwork.eligibleCount,1);assert.equal(noNetwork.excludedCount,5);
 assert.equal(noNetwork.attempted,0);assert.equal(noNetwork.scored,0);
 assert.deepEqual(noNetwork.queue,[]);assert.deepEqual(noNetwork.visits,[oldVisit]);
 assert.deepEqual(noNetwork.queueRouting?.manualHoldKeys,held?[hubKey]:[]);
 assert.equal(noNetwork.queueRouting?.unscoredInInventory,1);
 const fetched:string[]=[],requests:number[]=[];
 const read=await createEditorialTriage({tokenProvider:async()=> 'fixture-only',freeOnly:'confirmed-free',budgetDay:editorialBudgetDay(now)},async(input,init)=>{
   const url=String(input);
   if(url.startsWith(site)){
     fetched.push(url);assert.equal(url,guide);assert.equal(init?.redirect,'manual');
     return new Response(guideHtml,{headers:{'content-type':'text/html'}});
   }
   const body=JSON.parse(String(init?.body));requests.push(body.excerpts.length);
   return Response.json({mode:'advisory',advisoryOnly:true,model:'@cf/cloudflare/clef-flash',check:'editorial_quality_check',primaryRisk:'valueRisk',rubricVersion:CLEF_REPAIR_RUBRIC,results:body.excerpts.map(()=>({valueRisk:.35,claimRisk:.2})),inputTokens:100,estimatedNeurons:.3455});
 },()=>now)(site,inventory,previous,{limit:4,blockedKeys:flags.manuallyHeldKeys,queueRouting:flags});
 assert.deepEqual(fetched,[guide]);assert.deepEqual(requests,[1]);
 assert.equal(read.scored,1);assert.equal(read.excludedCount,5);assert.deepEqual(read.visits?.find(v=>v.key===hubKey),oldVisit);
 assert.deepEqual(read.queue.map(q=>q.url),[guide]);
 }
 console.log('Kokeniwa EN topic indexes: exact archive identity, historical fail retained, no model slot, real blog article eligible');
}

// The 2026-12-27 public Qualification Wiki sitemap has 178 distinct URLs.
// Nine exact /docs/<category>/ routes are MDX CategoryLanding indexes using the
// same index-ready listing component at source commit 3489aa528e09325f1d1e724a9b64c897745e5897.
// /docs/intro/ is prose; all detail, comparison and blog routes remain unchanged.
{
  const site='https://shikaku.antonbase.com';
  const categorySlugs=['business','creative','etc','industry','legal-accounting','lifestyle','medical-welfare','safety-environment','technology'];
  const hubs=categorySlugs.map(slug=>site+'/docs/'+slug+'/');
  const sitemap=[
    "/birumen-shikaku/",
    "/blog/",
    "/blog/mos-qualification-guide/",
    "/blog/smartphone-repair-qualification/",
    "/cloud-shikaku-hikaku/",
    "/denki-shoubou-chigai/",
    "/juken-shikaku/",
    "/kikenbutsu-kou-juken-shikaku/",
    "/kikenbutsu-otsu4-kou-chigai/",
    "/kouri-shikaku/",
    "/methodology/",
    "/qualifications/",
    "/seo-shikaku/",
    "/shikaku-hikaku/",
    "/shikaku-shigoto/",
    "/shoubou-kou4-juken-shikaku/",
    "/docs/business/",
    "/docs/business/Finance/bunseki/google-analytics-individual-qualification-gaiq/",
    "/docs/business/Finance/fudousan/fp-ginoushi-3kyuu-2kyuu-1kyuu/",
    "/docs/business/Finance/fudousan/takuchi-tatemono-torihikishi-takkenshi/",
    "/docs/business/Finance/shouken-gaimuin-ni-shu/",
    "/docs/business/Finance/yoshin/kashikin-gyoumu-toriatsukai-shuninsha/",
    "/docs/business/General/hisho-ginou-kentei/",
    "/docs/business/General/web-kaisekishi-basic/",
    "/docs/business/Health/anzen-eisei/daiichi-shu-eisei-kanrisha/",
    "/docs/business/Health/kenkou/mental-health-management-kentei-ii-shu/",
    "/docs/business/HR/jitsumu/mos-powerpoint-associate/",
    "/docs/business/HR/jitsumu/shouken-gaimuin-isshu/",
    "/docs/business/Legal/houritsu/business-jitsumu-houmu-kentei/",
    "/docs/business/Management/keiei/chuushoukigyou-shindanshi/",
    "/docs/business/Marketing/hanbaishi-retail-marketing-kentei/",
    "/docs/business/Marketing/hubspot-inbound-marketing/",
    "/docs/business/Marketing/koukoku/yahoo-koukoku-nintei-shikaku-kensaku/",
    "/docs/business/Marketing/seo-kentei-2kyuu/",
    "/docs/creative/",
    "/docs/creative/Design/dtp/illustrator-creator-nouryoku-nintei-standard/",
    "/docs/creative/Design/shikisai-kentei-uckyuu/",
    "/docs/creative/Design/shikisai/color-coordinator-kentei-3kyuu/",
    "/docs/creative/Design/shikisai/shikisai-kentei-3kyuu/",
    "/docs/creative/Media/gijutsu/butai-kikou-chousei-ginoushi-2kyuu/",
    "/docs/creative/Media/kousei/nippon-go-kentei-2kyuu/",
    "/docs/creative/shikisai-kentei/",
    "/docs/creative/youtube-nintei-content-growth/",
    "/docs/etc/",
    "/docs/etc/General/anzen/forklift-tokubetsu-kyouiku-1t-miman-shuuryou/",
    "/docs/etc/General/butsuryuu/tsuukanshi/",
    "/docs/etc/General/daini-shu-denki-koujishi/",
    "/docs/etc/General/e-shikaku-jdla/",
    "/docs/etc/General/g-kentei-jdla/",
    "/docs/etc/General/iaap-was/",
    "/docs/etc/General/riyoushi-biyoushi-kokka-shiken/",
    "/docs/etc/General/shidou/nesta-pft/",
    "/docs/industry/",
    "/docs/industry/Construction/kenchiku-sekisanshi/",
    "/docs/industry/Construction/sekkei/ichikyuu-kenchikushi/",
    "/docs/industry/Construction/sekkei/kenchiku-cad-kentei-2kyuu/",
    "/docs/industry/Construction/sekkei/nikyuu-kenchikushi/",
    "/docs/industry/Construction/shiage/sakan-ginoushi-2kyuu/",
    "/docs/industry/Construction/shikou/1kyuu-kenchiku-shikou-kanri-gishi/",
    "/docs/industry/Construction/sokuryou/sokuryoushi/",
    "/docs/industry/Construction/sokuryou/sokuryoushiho/",
    "/docs/industry/Construction/tobi-ginoushi-2kyuu/",
    "/docs/industry/General/bousui-shikou-ginoushi-2kyuu/",
    "/docs/industry/General/denken-isshu/",
    "/docs/industry/General/denken-ni-shu/",
    "/docs/industry/General/setsubi/1kyuu-denki-kouji-shikou-kanri-gishi/",
    "/docs/industry/Manufacturing/seibi/jitensha-anzen-seibishi/",
    "/docs/industry/Manufacturing/seibi/jitensha-gishi/",
    "/docs/industry/Safety/kanri/kanri-gyoumu-shuninsha/",
    "/docs/industry/Safety/kanri/mansion-kanrishi/",
    "/docs/intro/",
    "/docs/legal-accounting/",
    "/docs/legal-accounting/Accounting/kaikei/nisshou-boki-2kyuu-3kyuu-1kyuu/",
    "/docs/legal-accounting/Accounting/kaikei/zeirishi/",
    "/docs/legal-accounting/Accounting/kounin-kaikeishi/",
    "/docs/legal-accounting/General/kensetsu/kensetsugyou-keirishi-1kyuu/",
    "/docs/legal-accounting/General/tochi-kaoku-chousashi/",
    "/docs/legal-accounting/Legal/chizai/benrishi/",
    "/docs/legal-accounting/Legal/shigyou/gyousei-shoshi/",
    "/docs/legal-accounting/Legal/shigyou/shihou-shoshi/",
    "/docs/lifestyle/",
    "/docs/lifestyle/Culture/bijutsu-kentei-2kyuu/",
    "/docs/lifestyle/Food/chouri/chourishi/",
    "/docs/lifestyle/Food/oniku-kentei-2kyuu/",
    "/docs/lifestyle/General/sensuishi/",
    "/docs/lifestyle/Health/kenkou/hakkou-kentei/",
    "/docs/lifestyle/Health/kenkou/yasai-sommelier/",
    "/docs/lifestyle/Language/eigo/eiken-jun1kyuu/",
    "/docs/lifestyle/Language/eigo/toefl-ibt-80/",
    "/docs/lifestyle/Language/eigo/toeic-l-r-800/",
    "/docs/lifestyle/Language/topik-ii-kankoku-go-4kyuu/",
    "/docs/medical-welfare/",
    "/docs/medical-welfare/hoikushi-kokka-shiken/",
    "/docs/medical-welfare/iryou-hisho-ginou-kentei-2kyuu/",
    "/docs/medical-welfare/kangoshi/",
    "/docs/medical-welfare/kanri-eiyoushi/",
    "/docs/medical-welfare/Medical/kyuukyuu-kyuumeishi/",
    "/docs/medical-welfare/rigaku-ryouhoushi/",
    "/docs/medical-welfare/shinryou-jouhou-kanrishi/",
    "/docs/medical-welfare/touroku-hanbaisha/",
    "/docs/medical-welfare/Welfare/kaigo/kaigo-fukushishi/",
    "/docs/medical-welfare/Welfare/kaigo/kaigo-shien-senmonin-care-manager/",
    "/docs/medical-welfare/Welfare/shakai-fukushishi/",
    "/docs/medical-welfare/yakuzaishi/",
    "/docs/safety-environment/",
    "/docs/safety-environment/Environment/jumokui/",
    "/docs/safety-environment/Environment/kagaku/kikenbutsu-toriatsukaisha-koushu/",
    "/docs/safety-environment/Environment/kagaku/kikenbutsu-toriatsukaisha-otsushu-4rui/",
    "/docs/safety-environment/Environment/kagaku/kikenbutsu-toriatsukaisha/",
    "/docs/safety-environment/General/ashiba-no-kumitatetou-sagyou-shuninsha/",
    "/docs/safety-environment/General/bousaishi/",
    "/docs/safety-environment/General/gogaku/nippon-go-kyoushi-yousei-kouza-420-jikan-shuuryou/",
    "/docs/safety-environment/General/shisetsu/koushu-bouka-kanrisha/",
    "/docs/safety-environment/Safety/bousai/shoubou-setsubishi-koushu-4rui/",
    "/docs/technology/",
    "/docs/technology/Construction/daini-shu-reitou-kikai-sekininsha/",
    "/docs/technology/Construction/denki/daiichi-shu-denki-koujishi/",
    "/docs/technology/Construction/denki/daisan-shu-denki-shunin-gijutsusha/",
    "/docs/technology/Construction/nintei-denki-kouji-juujisha/",
    "/docs/technology/Data/toukei/toukei-kentei-2kyuu/",
    "/docs/technology/Development/ajairu/professional-scrum-master-i-psm-i/",
    "/docs/technology/Development/ajairu/scrum-master-csm/",
    "/docs/technology/Development/gitlab-certified-associate/",
    "/docs/technology/Development/google-ux-design-certificate/",
    "/docs/technology/Development/kaihatsu/ruby-gijutsusha-nintei-gold/",
    "/docs/technology/Development/kaihatsu/ruby-gijutsusha-nintei-silver/",
    "/docs/technology/General/aws-certification-path/",
    "/docs/technology/General/aws-cloud-practitioner/",
    "/docs/technology/General/aws-nintei-solution-architect-associate/",
    "/docs/technology/General/aws-security-specialty/",
    "/docs/technology/General/bi/power-bi-data-analyst/",
    "/docs/technology/General/ccna/",
    "/docs/technology/General/cisa/",
    "/docs/technology/General/cisco-cyberops-associate/",
    "/docs/technology/General/cism/",
    "/docs/technology/General/cissp/",
    "/docs/technology/General/crm/salesforce-nintei-administrator/",
    "/docs/technology/General/crm/salesforce-platform-app-builder/",
    "/docs/technology/General/crowd-neitibu/cka/",
    "/docs/technology/General/crowd-neitibu/ckad/",
    "/docs/technology/General/crowd/aws-data-analytics-specialty/",
    "/docs/technology/General/crowd/aws-developer-associate/",
    "/docs/technology/General/crowd/aws-solutions-architect-professional/",
    "/docs/technology/General/crowd/aws-sysops-administrator/",
    "/docs/technology/General/crowd/azure-administrator-az-104/",
    "/docs/technology/General/crowd/azure-fundamentals/",
    "/docs/technology/General/crowd/azure-solutions-architect-expert-az-305/",
    "/docs/technology/General/crowd/cka-kubernetes-admin/",
    "/docs/technology/General/crowd/cks-kubernetes-security/",
    "/docs/technology/General/crowd/google-cloud-associate-cloud-engineer/",
    "/docs/technology/General/crowd/google-professional-cloud-architect/",
    "/docs/technology/General/crowd/hashicorp-terraform-associate/",
    "/docs/technology/General/daisankyuu-rikujou-tokushu-musen-gishi/",
    "/docs/technology/General/digital/it-passport-i-pass/",
    "/docs/technology/General/google-cloud-digital-leader/",
    "/docs/technology/General/google-professional-cloud-security-engineer/",
    "/docs/technology/General/gyoumu-kaizen/servicenow-csa/",
    "/docs/technology/General/html5-professional-nintei-level-1/",
    "/docs/technology/General/jouhou-security-management-sg/",
    "/docs/technology/General/jouhou-shori-anzen-kakuho-shienshi/",
    "/docs/technology/General/kihon-jouhou-gijutsusha-fe/",
    "/docs/technology/General/koukuu-musen-tsuushinshi/",
    "/docs/technology/General/linuc-level2/",
    "/docs/technology/General/lpic-2/",
    "/docs/technology/General/microsoft-dp-900-data-kiso/",
    "/docs/technology/General/mos/",
    "/docs/technology/General/netsugen/nikyuu-boiler-gishi/",
    "/docs/technology/General/ouyou-jouhou-gijutsusha-ap/",
    "/docs/technology/General/python-3-engineer-nintei/",
    "/docs/technology/General/rhce/",
    "/docs/technology/General/rhcsa/",
    "/docs/technology/General/sc-500-cloud-ai-security-engineer/",
    "/docs/technology/General/sscp/",
    "/docs/technology/Infrastructure/network/ccnp-enterprise/",
    "/docs/technology/Infrastructure/tsuushin/daiichikyuu-rikujou-musen-gijutsushi/",
    "/docs/technology/Management/pm/prince2-foundation/",
    "/docs/technology/Management/pm/prince2-practitioner/",
    "/",
  ].map(path=>site+path);
  assert.equal(sitemap.length,178);
  assert.equal(new Set(sitemap).size,178);
  const inventory=sitemap.map(url=>publicArticleUrl(url,site)).filter((url):url is string=>url!==null);
  assert.equal(inventory.length,177);
  assert.deepEqual(inventory.filter(url=>articleRoute(url)==='utility'),sitemap.filter(url=>url===site+'/blog/'||url===site+'/qualifications/'||hubs.includes(url)));
  assert.equal(inventory.filter(url=>articleRoute(url)==='unknown').length,164);
  assert.deepEqual(inventory.filter(url=>articleRoute(url)==='article'),[site+'/blog/mos-qualification-guide/',site+'/blog/smartphone-repair-qualification/']);
  assert.equal(inventory.filter(url=>url.startsWith(site+'/docs/')&&!hubs.includes(url)).length,152);
  // The current catalogue directories classify 149 qualification detail
  // paths for strict extraction, not general sitemap or article admission.
  assert.equal(inventory.filter(url=>requiredPublicExtractorVersion(url)==='qualification-doc-body-v1').length,149);
  assert.ok(inventory.filter(url=>url.startsWith(site+'/docs/')&&!hubs.includes(url)).every(url=>articleRoute(url)==='unknown'));
  assert.equal(articleRoute(site+'/docs/intro/'),'unknown');
  for(const hub of hubs){
    assert.equal(articleRoute(hub),'utility');
    assert.equal(articleRoute(hub.slice(0,-1)),'utility');
    assert.equal(finalDraftSample(hub,site,'<article>'+sample+'</article>'),null);
  }
  for(const slug of categorySlugs){
    const path='/docs/'+slug+'/';
    for(const url of [
      origin+path,site+path+'detail/',site+'/docs/'+slug+'-more/',site+'/docs/'+slug.toUpperCase()+'/',
      site+'/docs/%'+slug.charCodeAt(0).toString(16)+slug.slice(1)+'/',site+'/docs//'+slug+'/',
      site+'/x/..'+path,site+path+'?q=1',site+path+'#anchor',site+path+'\n',
      'https://reader@shikaku.antonbase.com'+path,'https://shikaku.antonbase.com:8443'+path,
      'https://shikaku.antonbase.com:443'+path,'http://shikaku.antonbase.com'+path,
    ]) assert.equal(articleRoute(url),'unknown',url);
    for(const url of [
      site+path+'?q=1',site+path+'#anchor','https://reader@shikaku.antonbase.com'+path,
      'https://shikaku.antonbase.com:8443'+path,'http://shikaku.antonbase.com'+path,
    ]) assert.equal(publicArticleUrl(url,site),null,url);
  }
  // Even if all nine hubs are unseen, their slots cannot compete with four
  // ordinary reader-value candidates; both generic and explicit lanes remain.
  const twoUnknown=[site+'/docs/business/Finance/bunseki/google-analytics-individual-qualification-gaiq/',site+'/docs/business/Finance/fudousan/fp-ginoushi-3kyuu-2kyuu-1kyuu/'];
  const twoArticles=[site+'/blog/mos-qualification-guide/',site+'/blog/smartphone-repair-qualification/'];
  const focused=[...hubs,...twoUnknown,...twoArticles];
  const now=new Date('2026-12-27T01:00:00Z'),at=now.getTime(),capturedAt='2026-12-26T20:57:56.549Z';
  assert.deepEqual(new Set(selectEligible(focused,null,[],at,4).selected),new Set([...twoUnknown,...twoArticles]));
  // Preserve the actual business-hub native score history; the held-key and
  // independent pass/fail rows below are synthetic tests, not live task claims.
  const hub=hubs[0],hubKey=canonicalKey(hub);
  assert.equal(hubKey,'deb7fc2a885f16111277bd7f50365330');
  const hubVisit={key:hubKey,at:capturedAt,scoredAt:capturedAt,fullSha:'46cfd2d81c8acb46e91ab02002fd7eff33f349ecef2e0dbe31c3d97e7e932a0a',excerptSha:'f38410507ac143637c52f0d6cab4983e03b4808ca39912daf0af9aa601eed3be',valueRisk:.1792,claimRisk:.1808,scoreRubricVersion:CLEF_REPAIR_RUBRIC,routingObservation:{inventorySeenAt:capturedAt}};
  const passUrl=twoUnknown[0],failUrl=twoUnknown[1],heldUrl=site+'/docs/business/Finance/fudousan/takuchi-tatemono-torihikishi-takkenshi/';
  const makeVisit=(url:string,valueRisk:number,hex:string)=>({key:canonicalKey(url),at:capturedAt,scoredAt:capturedAt,fullSha:hex.repeat(64),excerptSha:hex.repeat(64),valueRisk,claimRisk:.2,scoreRubricVersion:CLEF_REPAIR_RUBRIC,routingObservation:{inventorySeenAt:capturedAt}});
  const pass=makeVisit(passUrl,.14,'1'),fail=makeVisit(failUrl,.3,'2'),heldVisit=makeVisit(heldUrl,.4,'3');
  const queueRows=[[hub,hubVisit],[passUrl,pass],[failUrl,fail],[heldUrl,heldVisit]] as const;
  const oldVisits=[hubVisit,pass,fail,heldVisit];
  const blocked=new Set([hubKey,canonicalKey(heldUrl)]);
  const oldQueue=queueRows.map(([url,v])=>({url,observedAt:v.at,excerptSha:v.excerptSha,valueRisk:v.valueRisk,claimRisk:v.claimRisk}));
  const flags={heldLookupComplete:true,releaseLookupComplete:true,manuallyHeldKeys:blocked};
  const previous=prepareEditorialQueueEvidence({
    status:'partial',capturedAt,cursor:null,inventoryCount:177,attempted:0,scored:0,queue:oldQueue,visits:oldVisits
  },new Set(inventory.filter(url=>url!==site+'/blog/'&&url!==site+'/qualifications/').map(canonicalKey)),blocked,undefined,flags,true,canonicalKey);
  assert.ok(previous.queue.some(q=>q.url===hub));
  const noNetwork=await createEditorialTriage({},async()=>{throw Error('unexpected network');},()=>now)(site,sitemap,previous,{blockedKeys:blocked,limit:4,queueRouting:flags});
  assert.equal(noNetwork.inventoryCount,177);
  assert.equal(noNetwork.eligibleCount,165);
  assert.equal(noNetwork.excludedCount,11);
  assert.equal(noNetwork.taskSuppressed,2);
  assert.equal(noNetwork.attempted,0);
  assert.equal(noNetwork.scored,0);
  assert.equal(noNetwork.reason,'free_ai_configuration_unavailable');
  assert.deepEqual(noNetwork.queue,oldQueue.filter(q=>q.url!==hub));
  assert.deepEqual(noNetwork.visits?.find(v=>v.key===hubKey),hubVisit);
  assert.deepEqual(noNetwork.queueRouting?.manualHoldKeys,[...blocked].sort());
  assert.deepEqual(noNetwork.queueRouting?.heldScoreKeys,[canonicalKey(heldUrl)]);
  const fetched:string[]=[],requests:number[]=[];
  const read=await createEditorialTriage({tokenProvider:async()=> 'fixture-only',freeOnly:'confirmed-free',budgetDay:editorialBudgetDay(now)},async(input,init)=>{
    const url=String(input);
    if(url.startsWith(site)){
      fetched.push(url);assert.equal(init?.redirect,'manual');
      return new Response('<article>'+sample+' '+url.split('/').at(-2)+'</article>',{headers:{'content-type':'text/html'}});
    }
    const body=JSON.parse(String(init?.body));requests.push(body.excerpts.length);
    assert.ok(!JSON.stringify(body).includes(site));
    return Response.json({mode:'advisory',advisoryOnly:true,model:'@cf/cloudflare/clef-flash',check:'editorial_quality_check',primaryRisk:'valueRisk',rubricVersion:CLEF_REPAIR_RUBRIC,results:body.excerpts.map(()=>({valueRisk:.35,claimRisk:.2})),inputTokens:100,estimatedNeurons:.3455});
  },()=>now)(site,sitemap,previous,{blockedKeys:blocked,limit:4,queueRouting:flags});
  assert.equal(read.inventoryCount,177);
  assert.equal(read.eligibleCount,165);
  assert.equal(read.excludedCount,11);
  assert.equal(read.taskSuppressed,2);
  assert.equal(read.attempted,4);assert.equal(read.scored,4);
  assert.deepEqual(fetched.length,4);assert.deepEqual(requests,[4]);
  assert.ok(fetched.every(url=>!hubs.includes(url)&&!blocked.has(canonicalKey(url))));
  assert.deepEqual(read.visits?.find(v=>v.key===hubKey),hubVisit);
  assert.ok(!read.queue.some(q=>q.url===hub));
  for(const old of [pass,fail,heldVisit]){
    const actual=read.visits?.find(v=>v.key===old.key);
    assert.ok(actual);assert.equal(actual.excerptSha,old.excerptSha);assert.equal(actual.fullSha,old.fullSha);
    assert.equal(actual.scoredAt,old.scoredAt);assert.equal(actual.valueRisk,old.valueRisk);assert.equal(actual.claimRisk,old.claimRisk);
  }
  assert.deepEqual(read.queueRouting?.manualHoldKeys,[...blocked].sort());
  assert.deepEqual(read.queueRouting?.heldScoreKeys,[canonicalKey(heldUrl)]);
  const routing=readEditorialRepairRouting(read,canonicalKey,at);
  // The two old exact detail rows predate the witnessed qualification body.
  // Keep the actual stored values/hold above as history, but a missing
  // extractor marker cannot attest either a current or equivalent old score.
  assert.equal(routing.counts?.clefPassCurrent,0);
  assert.ok(!routing.activeReviewQueue.some(q=>[hub,heldUrl,passUrl,failUrl].includes(q.url)));
  for(const u of [passUrl,failUrl])
    assert.ok(routing.recheckSample.some(q=>q.url===u&&q.reason==='public_text_unverified'));
  assert.ok((routing.recheckEvidence?.unknownOrIncompatible??0)>=2);
  assert.ok(read.queue.some(q=>q.url===passUrl&&q.valueRisk===pass.valueRisk&&q.bodyExtractorVersion===undefined));
  assert.ok(read.queue.some(q=>q.url===failUrl&&q.valueRisk===fail.valueRisk&&q.bodyExtractorVersion===undefined));
  // A separate synthetic *new* marked observation demonstrates current
  // pass/fail handling. No old score is relabelled, and unmarked static
  // guide receipts and explicit holds keep their ordinary behavior.
  const nowIso=now.toISOString(),marker='qualification-doc-body-v1';
  assert.equal(requiredPublicExtractorVersion(passUrl),marker);
  assert.equal(requiredPublicExtractorVersion(failUrl),marker);
  assert.equal(requiredPublicExtractorVersion(heldUrl),marker);
  const staticPass=site+'/shikaku-hikaku/',staticFail=site+'/kouri-shikaku/';
  assert.equal(requiredPublicExtractorVersion(staticPass),undefined);
  assert.equal(requiredPublicExtractorVersion(staticFail),undefined);
  const newRows=[
    {url:passUrl,score:.12,digit:'7',version:marker},
    {url:failUrl,score:.23,digit:'8',version:marker},
    {url:heldUrl,score:.4,digit:'9',version:undefined}, // old held remains protected
    {url:staticPass,score:.14,digit:'a',version:undefined},
    {url:staticFail,score:.3,digit:'b',version:undefined},
  ];
  const newVisits=newRows.map(r=>({...makeVisit(r.url,r.score,r.digit),at:nowIso,scoredAt:nowIso,
    routingObservation:{inventorySeenAt:nowIso},...(r.version?{bodyExtractorVersion:r.version}:{})}));
  const newQueue=newRows.map((r,i)=>({url:r.url,observedAt:nowIso,excerptSha:newVisits[i]!.excerptSha,valueRisk:r.score,claimRisk:.2,
    ...(r.version?{bodyExtractorVersion:r.version}:{})}));
  const newHolds=new Set([canonicalKey(heldUrl)]);
  const marked=prepareEditorialQueueEvidence({status:'sampled',capturedAt:nowIso,cursor:null,inventoryCount:5,
    attempted:4,scored:4,queue:newQueue,visits:newVisits},
    new Set(newRows.map(r=>canonicalKey(r.url))),newHolds,undefined,
    {heldLookupComplete:true,releaseLookupComplete:true,manuallyHeldKeys:newHolds},true,canonicalKey);
  const current=readEditorialRepairRouting(marked,canonicalKey,at);
  assert.deepEqual(current.counts,{actionable:2,recheck:0,clefPassCurrent:2,held:1});
  assert.deepEqual(new Set(current.activeReviewQueue.map(q=>q.url)),new Set([failUrl,staticFail]));
  assert.deepEqual(marked.queueRouting?.heldScoreKeys,[canonicalKey(heldUrl)]);
  assert.deepEqual(marked.visits?.find(v=>v.key===canonicalKey(heldUrl))?.excerptSha,newVisits[2]!.excerptSha);
  console.log('Qualification category hubs: exact nine reclassified, old unmarked detail score history retained without current equivalence; fresh marker and static controls preserve routing and holds');
}

assert.equal(canonicalKey(origin+'/blog/a'),canonicalKey(origin+'/blog/a/'));
assert.deepEqual([10,70,200,400].map(scanLimit),[4,8,12,20]);
assert.deepEqual(rotateSites([{id:'a'},{id:'b'},{id:'c'}],1).map(s=>s.id),['b','c','a']);
const first=await scan(origin,[...urls,origin+'/about/',origin+'/blog/'],undefined,{limit:4});
assert.equal(first.scored,4);assert.equal(first.queue.length,4);assert.equal(first.excludedCount,2);assert.equal(first.inputTokens,200);
assert.doesNotMatch(JSON.stringify(first),/Public reader guidance|fixture-jwt/);
const second=await scan(origin,urls,first,{limit:4});assert.equal(second.queue.length,6);assert.equal(second.scored,2);assert.equal(second.deferred,4);
const countFresh=provider;const fresh=await scan(origin,urls,second,{limit:4});assert.equal(fresh.reason,'recently_checked_or_deferred');assert.equal(provider,countFresh);
time+=31*86400000;
const unchanged=await scan(origin,urls,second,{limit:4});
assert.equal(unchanged.reused,4);assert.equal(unchanged.scored,0);assert.equal(provider,countFresh);
changed=true;time+=31*86400000;
const changedResult=await scan(origin,urls,unchanged,{limit:4});assert.ok(changedResult.scored>0);assert.equal(changedResult.reused,0);
mode='fetch-fail';time+=31*86400000;
const unavailable=await scan(origin,urls,changedResult,{limit:4});assert.equal(unavailable.scored,0);assert.ok(unavailable.queue.length>0);
mode='ok';changed=false;time-=62*86400000;
const blocked=new Set([canonicalKey(urls[0])]);
const suppressed=await scan(origin,urls,unchanged,{blockedKeys:blocked,limit:4});assert.equal(suppressed.taskSuppressed,1);assert.ok(!suppressed.queue.some(q=>q.url===urls[0]));
const partial=await scan(origin,[],suppressed,{blockedKeys:blocked,complete:false});assert.ok(partial.queue.length>0);assert.ok(!partial.queue.some(q=>q.url===urls[0]));
time+=31*86400000;
changed=true;mode='invalid';const invalid=await scan(origin,urls,second,{limit:4});assert.equal(invalid.status,'failed');assert.equal(invalid.cursor,second.cursor);
// Changed pages whose scoring failed must not resurrect a stale queue score.
const invalidKeys=new Set(selectEligible(urls,second.cursor,second.visits??[],time,4,second.routeCursors).selected.map(canonicalKey));
assert.ok(invalidKeys.size>0);assert.ok(!invalid.queue.some(q=>invalidKeys.has(canonicalKey(q.url))));assert.ok(!invalid.visits?.some(v=>invalidKeys.has(v.key)));
mode='denied';assert.equal((await scan(origin,urls,second,{limit:4})).reason,'portal_http_403');const count=provider;assert.equal((await scan(origin,urls,second,{limit:4})).reason,'run_budget_or_provider_stop');assert.equal(provider,count);
const mixed=selectEligible([origin+'/blog/a',origin+'/blog/b',origin+'/blog/c',origin+'/blog/d',origin+'/root-slug'],null,[],time,4);
assert.ok(mixed.selected.includes(origin+'/root-slug'));
const lanes=selectEligible([origin+'/blog/a',origin+'/blog/b',origin+'/blog/c',origin+'/blog/d',origin+'/root-a',origin+'/root-b'],null,[],time,4,{article:origin+'/blog/b',unknown:origin+'/root-a'});assert.equal(lanes.selected[0],origin+'/blog/c');assert.ok(lanes.selected.includes(origin+'/root-b'));
// A recently published revision gets one priority revisit even within the
// 7-day cooldown. Existing quotas, ordinary cursor and active-task suppression
// still apply; identical body hashes reuse the score without a provider call.
const releaseNow=Date.parse('2026-12-10T01:00:00Z');
const releaseUrls=Array.from({length:8},(_,i)=>origin+'/blog/release-'+i);
const recent=new Map(releaseUrls.slice(0,5).map((u,i)=>[canonicalKey(u),releaseNow-60000+i]));
const oldVisits=[{key:canonicalKey(releaseUrls[0]),at:new Date(releaseNow).toISOString()}];
const prioritized=prioritizeRecentReleases(releaseUrls,[releaseUrls[5],releaseUrls[6],releaseUrls[7]],oldVisits,recent,releaseNow,4);
assert.deepEqual(prioritized.selected,[releaseUrls[1],releaseUrls[2],releaseUrls[5],releaseUrls[6]]);
assert.equal(prioritized.priorityKeys.size,2);
assert.equal(prioritizeRecentReleases(releaseUrls.slice(5),releaseUrls.slice(5),[],recent,releaseNow,4).priorityKeys.size,0);
assert.equal(prioritizeRecentReleases(releaseUrls,releaseUrls,[],new Map([[canonicalKey(releaseUrls[0]),releaseNow-15*86400000]]),releaseNow,4).priorityKeys.size,0);

let checkTime=releaseNow,checkProvider=0,checkChanged=false;
const checkScan=createEditorialTriage({tokenProvider:async()=> 'fixture-jwt',freeOnly:'confirmed-free'},async(input)=>{
  const url=String(input);
  if(url.startsWith(origin))return new Response('<article>'+sample+(checkChanged?' Revised value.':'')+'</article>',{headers:{'content-type':'text/html'}});
  checkProvider++;return Response.json({mode:'advisory',advisoryOnly:true,results:[{valueRisk:.6,claimRisk:.2}]});
},()=>new Date(checkTime));
const firstRelease=await checkScan(origin,[releaseUrls[0]],undefined,{limit:2});
assert.equal(firstRelease.scored,1);
checkTime+=60000;
const releaseMap=new Map([[canonicalKey(releaseUrls[0]),checkTime]]);
const same=await checkScan(origin,[releaseUrls[0]],firstRelease,{limit:2,recentVerifiedAt:releaseMap});
assert.equal(same.recentReleasePriority,1);
assert.equal(same.reused,1);
assert.equal(checkProvider,1);
assert.equal(same.cursor,firstRelease.cursor);
const noRepeat=await checkScan(origin,[releaseUrls[0]],same,{limit:2,recentVerifiedAt:releaseMap});
assert.equal(noRepeat.attempted,0);
checkTime+=60000;checkChanged=true;releaseMap.set(canonicalKey(releaseUrls[0]),checkTime);
const suppressRelease=await checkScan(origin,[releaseUrls[0]],same,{limit:2,recentVerifiedAt:releaseMap,blockedKeys:new Set([canonicalKey(releaseUrls[0])])});
assert.equal(suppressRelease.attempted,0);
const revised=await checkScan(origin,[releaseUrls[0]],same,{limit:2,recentVerifiedAt:releaseMap});
assert.equal(revised.scored,1);assert.equal(checkProvider,2);
console.log('Editorial triage: recent verified release priority, quota, hash reuse, task suppression and no repeated revisit tested');
 
// Prospective post-release score shape: only selected recent-release pages
// that actually need scoring are isolated. No extra request/retry, gate or
// quota; ordinary pages still use the same four-page packing.
{
 const now=new Date('2026-12-24T12:00:00Z'), day=editorialBudgetDay(now);
 const list=Array.from({length:6},(_,i)=>origin+'/blog/prefix-shape-'+i);
 const priority=new Map(list.slice(0,2).map((u,i)=>[canonicalKey(u),now.getTime()-1000+i]));
 const routing={heldLookupComplete:true,releaseLookupComplete:true};
 const html=(u:string)=>'<article>'+sample+' Unique public marker '+u.split('-').at(-1)+'.</article>';
 const native=(n:number,metered=true)=>Response.json({mode:'advisory',advisoryOnly:true,model:'@cf/cloudflare/clef-flash',check:'editorial_quality_check',primaryRisk:'valueRisk',rubricVersion:'reader-value-v3',results:Array.from({length:n},()=>({valueRisk:.25,claimRisk:.2})),...(metered?{inputTokens:100,estimatedNeurons:.3455}:{})});
 const sent:string[][]=[];
 const scan=createEditorialTriage({tokenProvider:async()=> 'fixture-only',freeOnly:'confirmed-free',budgetDay:day},async(input,init)=>{
   if(String(input).startsWith(origin))return new Response(html(String(input)),{headers:{'content-type':'text/html'}});
   const b=JSON.parse(String(init?.body));assert.equal(b.nonSensitive,true);sent.push(b.excerpts);
   return native(b.excerpts.length);
 },()=>now);
 const r=await scan(origin,list,undefined,{limit:6,recentVerifiedAt:priority,queueRouting:routing});
 assert.deepEqual(sent.map(a=>a.length),[1,1,4]);
 assert.deepEqual(sent.flat(),list.map(u=>publicExcerpt(html(u))));
 assert.deepEqual(r.scoreRequestAttemptsByCardinality,[2,0,0,1]);
 assert.equal(r.releasePrioritySingletonAttempts,2);assert.equal(r.releasePrioritySingletonScored,2);
 assert.equal(r.recentReleasePriority,2);assert.equal(r.scored,6);
 assert.equal(r.cursor,list.at(-1));assert.equal(r.routeCursors?.article,list.at(-1));
 assert.doesNotMatch(JSON.stringify(r),/Unique public marker|fixture-only/);
 // A later exact-same public version is not scored due to the new shape.
 const later=new Date(now.getTime()+60000);
 const reuse=await createEditorialTriage({tokenProvider:async()=>{throw Error('no new score required')},freeOnly:'confirmed-free'},async(input)=>new Response(html(String(input)),{headers:{'content-type':'text/html'}}),()=>later)(origin,list,r,{limit:6,recentVerifiedAt:new Map([[canonicalKey(list[0]),later.getTime()]]),queueRouting:routing});
 assert.equal(reuse.recentReleasePriority,1);assert.equal(reuse.reused,1);assert.equal(reuse.scored,0);
 assert.equal(reuse.releasePrioritySingletonAttempts,0);assert.deepEqual(reuse.scoreRequestAttemptsByCardinality,[0,0,0,0]);
 assert.equal(reuse.cursor,r.cursor);
 const heldSent:string[][]=[];
 const held=await createEditorialTriage({tokenProvider:async()=> 'fixture-only',freeOnly:'confirmed-free'},async(input,init)=>{
   if(String(input).startsWith(origin))return new Response(html(String(input)),{headers:{'content-type':'text/html'}});
   const b=JSON.parse(String(init?.body));heldSent.push(b.excerpts);return native(b.excerpts.length);
 },()=>now)(origin,list,undefined,{limit:6,recentVerifiedAt:priority,blockedKeys:new Set([canonicalKey(list[0])]),queueRouting:routing});
 assert.deepEqual(heldSent.map(a=>a.length),[1,4]);
 assert.ok(!heldSent.flat().includes(publicExcerpt(html(list[0]))!));
 assert.equal(held.taskSuppressed,1);assert.equal(held.releasePrioritySingletonScored,1);
 assert.equal(held.queueRouting?.heldInScope,1);assert.equal(held.queueRouting?.heldLookupComplete,true);
 // Prefix render failures do not fill their singleton with a later article
 // or consume an extra scoring request; the ordinary tail remains packed.
 const missSent:string[][]=[];
 const renderMiss=await createEditorialTriage({tokenProvider:async()=> 'fixture-only',freeOnly:'confirmed-free'},async(input,init)=>{
   if(String(input)===list[0])return new Response('',{status:404});
   if(String(input).startsWith(origin))return new Response(html(String(input)),{headers:{'content-type':'text/html'}});
   const b=JSON.parse(String(init?.body));missSent.push(b.excerpts);return native(b.excerpts.length);
 },()=>now)(origin,list,undefined,{limit:6,recentVerifiedAt:priority,queueRouting:routing});
 assert.deepEqual(missSent.map(a=>a.length),[1,4]);
 assert.equal(renderMiss.releasePrioritySingletonScored,1);assert.equal(renderMiss.releasePrioritySingletonAttempts,1);
 assert.equal(renderMiss.renderDiagnostics?.http_4xx,1);assert.equal(renderMiss.scored,5);
 assert.equal(renderMiss.queue.some(q=>q.url===list[0]),false);

 // A short/invalid reply after one priority score cannot fill or count another
 // article, and a free-limit denial halts all subsequent sites.
 let incompleteCalls=0;
 const incomplete=await createEditorialTriage({tokenProvider:async()=> 'fixture-only',freeOnly:'confirmed-free'},async(input)=>{
   if(String(input).startsWith(origin))return new Response(html(String(input)),{headers:{'content-type':'text/html'}});
   return ++incompleteCalls===1?native(1):native(0);
 },()=>now)(origin,list,undefined,{limit:6,recentVerifiedAt:priority,queueRouting:routing});
 assert.equal(incomplete.status,'partial');assert.equal(incomplete.reason,'invalid_portal_response');
 assert.equal(incomplete.scored,1);assert.equal(incomplete.releasePrioritySingletonScored,1);
 assert.deepEqual(incomplete.scoreRequestAttemptsByCardinality,[2,0,0,0]);assert.equal(incompleteCalls,2);
 assert.equal(incomplete.queue.some(q=>q.url===list[1]),false);
 let deniedCalls=0;
 const denied=createEditorialTriage({tokenProvider:async()=> 'fixture-only',freeOnly:'confirmed-free',budgetDay:day},async(input)=>{
   if(String(input).startsWith(origin))return new Response(html(String(input)),{headers:{'content-type':'text/html'}});
   deniedCalls++;return Response.json({reason:'FREE_LIMIT_OR_RATE_LIMIT'},{status:429});
 },()=>now);
 const stop=await denied(origin,list,undefined,{limit:6,recentVerifiedAt:priority,queueRouting:routing});
 assert.equal(stop.scored,0);assert.equal(stop.releasePrioritySingletonScored,0);
 assert.equal(stop.stopCause,'portal_http_429_FREE_LIMIT_OR_RATE_LIMIT');
 assert.equal((await denied(origin,list)).reason,'run_budget_or_provider_stop');assert.equal(deniedCalls,1);
 // Missing metering reserves the same 100 neurons per attempt. The
 // singleton priority prefix consumes, never extends, the ordinary cap.
 const missingRows=Array.from({length:20},(_,i)=>origin+'/blog/meter-miss-'+String(i).padStart(2,'0'));
 const missingPriority=new Map(missingRows.slice(0,10).map((u,i)=>[canonicalKey(u),now.getTime()-1000+i]));
 let missingCalls=0;
 const unmetered=createEditorialTriage({tokenProvider:async()=> 'fixture-only',freeOnly:'confirmed-free',budgetDay:day},async(input,init)=>{
   if(String(input).startsWith(origin))return new Response(html(String(input)),{headers:{'content-type':'text/html'}});
   missingCalls++;return native(JSON.parse(String(init?.body)).excerpts.length,false);
 },()=>now);
 const missing=await unmetered(origin,missingRows,undefined,{limit:20,recentVerifiedAt:missingPriority,queueRouting:routing});
 assert.equal(missingCalls,10);assert.equal(missing.scored,10);
 assert.equal(missing.releasePrioritySingletonScored,10);assert.deepEqual(missing.scoreRequestAttemptsByCardinality,[10,0,0,0]);
 assert.equal(missing.stopCause,'editorial_daily_budget');assert.equal((await unmetered(origin,list)).reason,'run_budget_or_provider_stop');
 // Same 80 request cap shared across sites, even when all prefixes score.
 let total=0;
 const bounded=createEditorialTriage({tokenProvider:async()=> 'fixture-only',freeOnly:'confirmed-free',budgetDay:day},async(input,init)=>{
   if(String(input).startsWith('https://prefix-fixture-'))return new Response(html(String(input)),{headers:{'content-type':'text/html'}});
   total++;return native(JSON.parse(String(init?.body)).excerpts.length);
 },()=>now);
 for(let i=0;i<27;i++){
   const site='https://prefix-fixture-'+i+'.antonbase.com', rows=Array.from({length:4},(_,j)=>site+'/blog/page-'+j);
   const release=new Map(rows.slice(0,2).map((u,j)=>[canonicalKey(u),now.getTime()-1000+j]));
   const result=await bounded(site,rows,undefined,{limit:4,recentVerifiedAt:release,queueRouting:routing});
   if(i<26){assert.equal(result.scored,4);assert.deepEqual(result.scoreRequestAttemptsByCardinality,[2,1,0,0]);}
   else{assert.equal(result.scored,2);assert.equal(result.stopCause,'request_cap');assert.deepEqual(result.scoreRequestAttemptsByCardinality,[2,0,0,0]);}
 }
 assert.equal(total,80);
 assert.equal((await bounded(origin,list)).stopCause,'request_cap');
 console.log('Verified release priority singleton payload, ordinary packing, exact reuse/hold, malformed reply, quota and 80 request cap verified');
}

// Continuous recent-release traffic must not truncate all unknown-route
// ordinary capacity. A changed extractor needs a real normal observation,
// not reuse of the same text under an old or absent marker.
{
 const bookOrigin='https://books.antonbase.com', firstDay=Date.parse('2026-12-25T18:00:00Z'), dayMs=86400000;
 const shell=readFileSync(new URL('./fixtures/library-dossier-shell.html',import.meta.url),'utf8');
 const library=(slug:string)=>bookOrigin+'/library/'+slug+'/';
 const lib=Array.from({length:36},(_,i)=>library('ordinary-'+String(i+1).padStart(2,'0')));
 const article=Array.from({length:600},(_,i)=>bookOrigin+'/books/due-'+String(i+1).padStart(3,'0')+'/');
 const released=Array.from({length:160},(_,i)=>bookOrigin+'/books/released-'+String(i+1).padStart(3,'0')+'/');
 const blocked=library('blocked'), failed=library('failed'), current=library('current-marker');
 const all=[...article,...lib,...released,blocked,failed,current];
 const html=(u:string)=>shell.replaceAll(library('editorial-fixture'),u);
 const SAMPLE_RUBRIC='reader-value-v3';
 const row=(u:string,t:number,marker?:string)=>{
   const s=u.includes('/library/')?finalDraftSample(u,bookOrigin,html(u)):null;
   return {key:canonicalKey(u),at:new Date(t).toISOString(),fullSha:s?.fullSha??'a'.repeat(64),
     excerptSha:s?.excerptSha??'b'.repeat(64),valueRisk:.3,claimRisk:.2,
     scoredAt:new Date(t-1000).toISOString(),scoreRubricVersion:SAMPLE_RUBRIC,...(marker?{bodyExtractorVersion:marker}:{})};
 };
 let previous: Parameters<ReturnType<typeof createEditorialTriage>>[2]={
   capturedAt:new Date(firstDay-dayMs).toISOString(),status:'partial',cursor:null,inventoryCount:all.length,
   attempted:0,scored:0,queue:[],visits:[
    ...article.map(u=>row(u,firstDay-31*dayMs)),
    ...lib.map(u=>row(u,firstDay-dayMs)), ...released.map(u=>row(u,firstDay-dayMs)),
    row(blocked,firstDay-dayMs),
    {...row(failed,firstDay-dayMs),unavailable:true,pendingScoreReason:'render_unavailable'},
    row(current,firstDay-dayMs,'library-editorial-v1'),
   ],
 };
 const routing={heldLookupComplete:true,releaseLookupComplete:true}, cumulative=new Set<string>();
 for(let d=0;d<5;d++){
   const now=new Date(firstDay+d*dayMs),visits:string[]=[],cardinality:number[]=[];
   const priorityUrls=released.slice(d*32,d*32+32);
   const recent=new Map(priorityUrls.map(u=>[canonicalKey(u),now.getTime()-1000]));
   const scan=createEditorialTriage({freeOnly:'confirmed-free',tokenProvider:async()=> 'fixture-only',budgetDay:editorialBudgetDay(now)},async(input,init)=>{
     const u=String(input);
     if(u.startsWith(bookOrigin)){
       visits.push(u);
       return new Response(u.includes('/library/')?html(u):'<article>'+sample+'</article>',{headers:{'content-type':'text/html'}});
     }
     const b=JSON.parse(String(init?.body));assert.equal(b.nonSensitive,true);
     cardinality.push(b.excerpts.length);assert.ok(b.excerpts.every((s:string)=>!s.includes('9780000000000')));
     return Response.json({mode:'advisory',advisoryOnly:true,model:'@cf/cloudflare/clef-flash',check:'editorial_quality_check',
       primaryRisk:'valueRisk',rubricVersion:SAMPLE_RUBRIC,results:b.excerpts.map(()=>({valueRisk:.25,claimRisk:.2})),
       inputTokens:500*b.excerpts.length,estimatedNeurons:1.7275*b.excerpts.length});
   },()=>now);
   const res=await scan(bookOrigin,all,previous,{recentVerifiedAt:recent,blockedKeys:new Set([canonicalKey(blocked)]),queueRouting:routing});
   assert.equal(res.batchLimit,64);assert.equal(res.attempted,64);assert.equal(res.scored,64);assert.equal(res.stopCause,undefined);
   assert.equal(new Set(visits).size,visits.length);assert.deepEqual(visits.slice(0,32),priorityUrls);
   assert.deepEqual(cardinality,[...Array(32).fill(1),...Array(8).fill(4)]);
   assert.equal(res.releasePrioritySingletonScored,32);assert.equal(res.taskSuppressed,1);
   assert.ok(!visits.includes(blocked)&&!visits.includes(failed)&&!visits.includes(current));
   const newLib=visits.filter(u=>lib.includes(u));
   assert.equal(newLib.length,d===4?4:8);
   for(const u of newLib)cumulative.add(u);
   assert.equal(cumulative.size,Math.min(36,(d+1)*8));
   assert.equal(res.visits?.filter(v=>v.bodyExtractorVersion==='library-editorial-v1'&&lib.some(u=>canonicalKey(u)===v.key)).length,cumulative.size);
   assert.equal(res.routeCursors?.unknown,newLib.at(-1));
   assert.ok(!priorityUrls.includes(res.routeCursors?.article??''));
   previous=res;
 }
 assert.equal(cumulative.size,36);
 console.log('Continuous release priority preserves ordinary unknown-lane rotation, marker freshness, cooldown, holds and request shape');
}

console.log('Editorial triage: article routing, active-task suppression, rotation, cooldown, unchanged hash reuse, incomplete inventory and provider circuit tested');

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

// Queue growth must not suppress discovery.
assert.equal(adaptiveScanLimit(400,0),64);
assert.equal(adaptiveScanLimit(400,24),64);
assert.equal(adaptiveScanLimit(400,400),64);
assert.equal(adaptiveScanLimit(20,16),16);
// Retain historical evidence beyond 45 days and 256 visits; restore candidates from ledger.
const many=Array.from({length:300},(_,i)=>origin+'/blog/old-'+i);
const oldAt='2026-01-01T00:00:00.000Z';
const ledger=many.map(u=>({key:canonicalKey(u),at:oldAt,fullSha:'old-full',excerptSha:'old-excerpt',valueRisk:.2,claimRisk:.1,scoredAt:oldAt}));
const retain=await createEditorialTriage({},fetcher,()=>new Date('2026-12-14'))(origin,many,{...first,queue:[],visits:ledger});
assert.equal(retain.visits?.length,300);assert.equal(retain.queue.length,300);
const selection=selectEligible([...many,origin+'/blog/new'],null,ledger,Date.parse('2026-12-14'),1);
assert.deepEqual(selection.selected,[origin+'/blog/new']);
const removed=await createEditorialTriage({},fetcher)(origin,many.slice(0,299),retain);
assert.equal(removed.visits?.length,299);assert.equal(removed.queue.length,299);
console.log('Unbounded backlog within current inventory, durable score reuse and first coverage tested');

// Distinguish explicit transient service failure from quota/configuration denial.
let transientCalls=0, failReason='PROVIDER_UNAVAILABLE';
const serviceScan=createEditorialTriage({tokenProvider:async()=> 'fixture-jwt',freeOnly:'confirmed-free'},async(input)=>{
 if(String(input).startsWith(origin))return new Response('<article>'+sample+'</article>',{headers:{'content-type':'text/html'}});
 transientCalls++;return Response.json({mode:'unavailable',reason:failReason},{status:503});
},()=>new Date('2026-12-14'));
const e1=await serviceScan(origin,urls,undefined,{limit:4});
assert.equal(e1.reason,'portal_http_503_PROVIDER_UNAVAILABLE');
const e2=await serviceScan(origin,urls,undefined,{limit:4});
assert.equal(e2.reason,'portal_http_503_PROVIDER_UNAVAILABLE');
assert.equal((await serviceScan(origin,urls,undefined,{limit:4})).reason,'run_budget_or_provider_stop');assert.equal(transientCalls,2);
const deniedScan=createEditorialTriage({tokenProvider:async()=> 'fixture-jwt',freeOnly:'confirmed-free'},async(input)=>{
 if(String(input).startsWith(origin))return new Response('<article>'+sample+'</article>',{headers:{'content-type':'text/html'}});
 return Response.json({reason:'FREE_CONFIGURATION_REQUIRED'},{status:503});
},()=>new Date('2026-12-14'));
assert.equal((await deniedScan(origin,urls,undefined,{limit:4})).reason,'portal_http_503_FREE_CONFIGURATION_REQUIRED');
assert.equal((await deniedScan(origin,urls,undefined,{limit:4})).reason,'run_budget_or_provider_stop');
console.log('Explicit transient circuit and fail-closed configuration denial tested');

// Daily allocation is shared across sites and cannot be renewed by retries.
const capDay='2026-12-14',capNow=new Date(capDay+'T12:00:00Z');
assert.equal(editorialBudgetDay(capNow),capDay);
assert.ok(canSpendEditorialBudget(900,capDay,capNow));
assert.ok(!canSpendEditorialBudget(901,capDay,capNow));
assert.ok(!canSpendEditorialBudget(0,capDay,new Date('2026-12-15T00:00:00Z')));
assert.ok(!canSpendEditorialBudget(0,capDay,new Date(capDay+'T23:59:00Z')));
let slot:{day:string;version:string}|null=null,slotWrites=0;
const readSlot=async()=>slot;
const writeSlot=async(day:string,version?:string)=>{if(slot?.version!==version)throw Error('CAS conflict');slot={day,version:String(++slotWrites)};};
assert.equal(await claimEditorialBudgetDay(capDay,readSlot,writeSlot),true);
assert.equal(await claimEditorialBudgetDay(capDay,readSlot,writeSlot),false);
assert.equal(await claimEditorialBudgetDay('2026-12-15',readSlot,writeSlot),true);
assert.equal(await claimEditorialBudgetDay('2026-12-15',async()=>null,async()=>{throw Error('ambiguous');}),false);
let budgetCalls=0;
const capped=createEditorialTriage({tokenProvider:async()=> 'fixture-jwt',freeOnly:'confirmed-free',budgetDay:capDay},async(input,init)=>{
 if(String(input).startsWith(origin))return new Response('<article>'+sample+'</article>',{headers:{'content-type':'text/html'}});
 budgetCalls++;return Response.json({mode:'advisory',advisoryOnly:true,results:JSON.parse(String(init?.body)).excerpts.map(()=>({valueRisk:.3,claimRisk:.1}))});
},()=>capNow);
const budgetUrls=Array.from({length:64},(_,i)=>origin+'/blog/budget-'+i);
const cappedResult=await capped(origin,budgetUrls,undefined,{limit:64});
assert.equal(budgetCalls,10);assert.equal(cappedResult.scored,40);assert.equal(cappedResult.reason,'editorial_daily_budget');
assert.equal((await capped(origin,urls)).reason,'run_budget_or_provider_stop');assert.equal(budgetCalls,10);
console.log('Daily CAS admission, UTC boundary, shared reservation and missing-metering cap tested');

// The external workflow body is smaller than the provider's expanded envelope.
// Reserve 6,000 bytes for four pages; reader-value-v3 uses 4,946 before text.
const article=(body:string)=>'<article>'+body+'</article>';
const escapedBytes=(s:string)=>Buffer.byteLength(JSON.stringify(s))-2;
const triageSha=(s:string)=>createHash('sha256').update(s).digest('hex');
const jp='あ'.repeat(833);
for(const t of [jp,jp+'x'])assert.equal(publicExcerpt(article(t)),t); // 2499 / 2500
assert.ok(escapedBytes(publicExcerpt(article(jp+'xx'))!)<=2500); // 2501
const ascii='ab'.repeat(1500);
assert.equal(publicExcerpt(article(ascii)),ascii.slice(0,650)+' … '+ascii.slice(1220,1780)+' … '+ascii.slice(-550));
const longRows=['日','"\\','😀','字🌱"\\'].map(c=>'冒頭'+c.repeat(1301)+'中間'+c.repeat(1301)+'結論');
const four=urls.slice(0,4);
let stamp=Date.parse('2026-12-16T01:00:00Z'),wireCalls=0,denyInput=false;
const fitScan=createEditorialTriage({tokenProvider:async()=> 'fixture-jwt',freeOnly:'confirmed-free'},async(input,init)=>{
  const i=four.indexOf(String(input));
  if(i>=0)return new Response(article(longRows[i]),{headers:{'content-type':'text/html'}});
  wireCalls++;
  const wire=String(init?.body),sent:string[]=JSON.parse(wire).excerpts;
  assert.ok(Buffer.byteLength(wire)<=16000);
  assert.ok(6000+sent.reduce((n,s)=>n+escapedBytes(s),0)<=16000);
  for(const s of sent){
    assert.ok(escapedBytes(s)<=2500&&s.length<=1800);
    assert.doesNotMatch(s,/[\uD800-\uDFFF]/u);
    assert.match(s,/^冒頭.* … .*中間.* … .*結論$/u);
  }
  if(denyInput)return Response.json({reason:'INPUT_LIMIT'},{status:400});
  return Response.json({mode:'advisory',advisoryOnly:true,results:sent.map(()=>({valueRisk:.4,claimRisk:.3}))});
},()=>new Date(stamp));
const fitted=await fitScan(origin,four);
assert.equal(fitted.scored,4);assert.equal(wireCalls,1);
for(const [i,url] of four.entries()){
  const v=fitted.visits!.find(v=>v.key===canonicalKey(url))!;
  assert.equal(v.fullSha,triageSha(longRows[i]));
  assert.equal(v.excerptSha,triageSha(publicExcerpt(article(longRows[i]))!));
}
stamp+=31*86400000;
const revisit=await fitScan(origin,four,fitted);
assert.equal(revisit.reused,4);assert.equal(wireCalls,1);
// Same article, different sample: neither re-label an old score nor resurrect it on failure.
stamp+=31*86400000;
const obsolete=revisit.visits![0];
obsolete.excerptSha=triageSha('legacy-sample');
denyInput=true;
const stale=await fitScan(origin,four,revisit);
assert.equal(stale.reason,'portal_http_400_INPUT_LIMIT');
assert.equal(stale.reused,3);assert.equal(wireCalls,2);
assert.ok(!stale.visits!.some(v=>v.key===obsolete.key));
assert.ok(!stale.queue.some(v=>canonicalKey(v.url)===obsolete.key));
console.log('Four-page JSON envelope, Unicode windows, hashes, stale sample and no-retry behavior tested');

/* Mixed rendering: only two of every four selected public pages can be read.
 * Legacy: 4 x 2-page requests/site; packed: 2 x 4. At the same 80 requests,
 * 20 legacy sites = 160 pages, vs 40 sites = 320, without changing the packing. */
let packCalls=0,packRendered=0;const origins=new Set<string>();
const sparse=createEditorialTriage({tokenProvider:async()=> 'fixture',freeOnly:'confirmed-free',budgetDay:capDay},async(input,init)=>{
  const u=new URL(String(input));
  if(u.origin!==new URL('https://my-portal-agent.netlify.app').origin){
    packRendered++;
    const n=Number(u.pathname.split('/').at(-1));
    return n%4<2?new Response('<article>'+u.hostname+' '+n+' '+sample+'</article>',{headers:{'content-type':'text/html'}}):new Response('',{status:404});
  }
  const a:string[]=JSON.parse(String(init?.body)).excerpts;
  assert.equal(a.length,4);const owner=a[0].split(' ')[0];assert.ok(a.every(x=>x.startsWith(owner+' ')));
  assert.deepEqual(a.map(x=>Number(x.split(' ')[1])),packCalls%2===0?[0,1,4,5]:[8,9,12,13]);
  origins.add(owner);packCalls++;const inputTokens=300+550*a.length;
  return Response.json({mode:'advisory',advisoryOnly:true,inputTokens,estimatedNeurons:inputTokens*3455/1_000_000,results:a.map(()=>({valueRisk:.18,claimRisk:.23}))});
},()=>capNow);
for(let n=0;n<40;n++){
  const site='https://test'+n+'.antonbase.com',rows=Array.from({length:16},(_,i)=>site+'/blog/'+String(i).padStart(2,'0'));
  const hit=await sparse(site,rows,undefined,{limit:16});assert.equal(hit.scored,8);assert.equal(hit.attempted,n===39?14:16);assert.equal(hit.queue.length,8);
}
assert.equal(origins.size,40);assert.equal(packCalls,80);
const afterCap=await sparse(origin,urls);assert.equal(afterCap.stopCause,'request_cap');assert.equal(packCalls,80);assert.equal(packRendered,638);
assert.equal((await deniedScan(origin,urls)).stopCause,'portal_http_503_FREE_CONFIGURATION_REQUIRED');
assert.equal((await capped(origin,urls)).stopCause,'editorial_daily_budget');
// Render misses record only fixed aggregate failure classes, with no URL or body.
const diagnosticUrls=Array.from({length:4},(_,i)=>origin+'/blog/diag-'+i);
let diagnosticPortalCalls=0;
const diagnosticScan=createEditorialTriage({tokenProvider:async()=>{diagnosticPortalCalls++;return 'fixture-jwt';},freeOnly:'confirmed-free'},async(input)=>{
  const i=diagnosticUrls.indexOf(String(input));
  if(i===0)return new Response('',{status:403});
  if(i===1)return new Response('not html',{headers:{'content-type':'text/plain'}});
  if(i===2)return new Response('<article>'+sample+'</article>',{headers:{'content-type':'text/html','x-robots-tag':'noindex'}});
  return new Response('<article>short</article>',{headers:{'content-type':'text/html'}});
},()=>new Date(capNow));
const diagnosed=await diagnosticScan(origin,diagnosticUrls,undefined,{limit:4});
assert.equal(diagnosed.attempted,4);assert.equal(diagnosed.scored,0);assert.equal(diagnosed.reason,'no_eligible_rendered_text');
assert.deepEqual(diagnosed.renderDiagnostics,{http_4xx:1,non_html:1,noindex:1,extractor_unavailable_or_insufficient_visible_text:1});
assert.equal(diagnosticPortalCalls,0);assert.equal(diagnosed.inventoryCount,4);assert.equal(diagnosed.eligibleCount,4);
assert.ok(!JSON.stringify(diagnosed.renderDiagnostics).includes('/blog/diag-'));
console.log('Bounded render-failure diagnostics preserve selection/scoring gates and omit URLs/bodies');
console.log('Sparse public renders fill same-site vacancies; request cap, quota denials and daily budget stay distinct and fail closed');

// Exact current Whisky EN main/robots/canonical retained from real public pages.
// Lone related bottle cards previously took the place of the actual detail.
{
  const whiskyOrigin='https://whisky-en.antonbase.com';
  const asakaUrl=whiskyOrigin+'/distillery/asaka/';
  const miyagikyoUrl=whiskyOrigin+'/whisky/nikka-miyagikyo/';
  const asaka=readFileSync(new URL('./fixtures/whisky-en-asaka-main.html',import.meta.url),'utf8');
  const miyagikyo=readFileSync(new URL('./fixtures/whisky-en-miyagikyo-main.html',import.meta.url),'utf8');
  const a=finalDraftSample(asakaUrl,whiskyOrigin,asaka);
  const b=finalDraftSample(miyagikyoUrl,whiskyOrigin,miyagikyo);
  assert.ok(a&&b);
  assert.equal(a.fullSha,'468c7686fe005427d043ea9c9e94d0eb534ac775960aeb720020f5994c287503');
  assert.equal(a.excerptSha,'01912a772ab10a33f5e28914bcd1c44ffbaf1aa90c8938382c0651ed275d2939');
  assert.equal(b.fullSha,'f18bf6e1d644c4445b2b61f9f55cb8a2233e888bb7ba1ddab8b03b7870bf2081');
  assert.equal(b.excerptSha,'020aa3264314ed9a7b25e7cdf32632c1b52a443245165cc4e05789de58dbc5d0');
  assert.ok(a.excerpt.includes('Contains affiliate links')&&a.excerpt.includes('Asaka Distillery')&&a.excerpt.includes('Official visitor/access source')&&a.excerpt.includes('Details Prefecture Fukushima'));
  assert.ok(b.excerpt.includes('Contains affiliate links')&&b.excerpt.includes('Nikka Miyagikyo Single Malt')&&b.excerpt.includes('Specification Producer Miyagikyo Distillery')&&b.excerpt.includes('Official source Official product source'));
  assert.ok(!a.excerpt.includes('Catalog record Asaka Distillery Yamazakura Asaka Single Malt 2024 Edition')&&!b.excerpt.includes('Catalog record Asaka Distillery Yamazakura Asaka Single Malt 2024 Edition'));
  const mutateCard=(s:string)=>{
    const i=s.indexOf('<article class="card');assert.ok(i>=0);
    const changed=s.slice(0,i)+s.slice(i).replace('Catalog record','Related card changed');
    assert.notEqual(changed,s);return changed;
  };
  assert.deepEqual(finalDraftSample(asakaUrl,whiskyOrigin,mutateCard(asaka)),a);
  assert.deepEqual(finalDraftSample(miyagikyoUrl,whiskyOrigin,mutateCard(miyagikyo)),b);
  const withNoindex=asaka.replace('content="index,follow,max-image-preview:large"','content="noindex,follow"');assert.notEqual(withNoindex,asaka);
  assert.equal(finalDraftSample(asakaUrl,whiskyOrigin,withNoindex),null);
  const variants: [string,string,string][]=[
    [asakaUrl,asaka,asaka.replace('<h1>Asaka Distillery</h1>','<h1>Asaka Distillery</h1><p>password: fixture-placeholder</p>')],
    [asakaUrl,asaka,asaka.replace('Bottles in this database','Other material')],
    [miyagikyoUrl,miyagikyo,miyagikyo.replace('class="record-related"','class="layout-changed"')],
    [miyagikyoUrl,miyagikyo,miyagikyo.replace('</main>','<p>Unexpected extra actual primary paragraph after the related section.</p></main>')],
    [asakaUrl,asaka,asaka.replace('rel="canonical" href="'+asakaUrl+'"','rel="canonical" href="'+miyagikyoUrl+'"')],
    [miyagikyoUrl,miyagikyo,miyagikyo.replace('<h1>Nikka Miyagikyo Single Malt</h1>','<h1>Nikka Miyagikyo Single Malt</h1><h1>Unexpected second heading</h1>')],
    [miyagikyoUrl,miyagikyo,miyagikyo.replace('<h1>Nikka Miyagikyo Single Malt</h1>','<h1>Nikka Miyagikyo Single Malt</h1><aside><p>New primary verification warning must not be lost.</p></aside>')],
    [asakaUrl,asaka,asaka.replace('<h1>Asaka Distillery</h1>','<h1>Asaka Distillery</h1><div><aside><p>Unexpected primary context.</p></aside></div>')],
    [asakaUrl,asaka,asaka.replace('<h2>Bottles in this database</h2>','<h2>Bottles in this database</h2><p>Unexpected reading content.</p>')],
    [miyagikyoUrl,miyagikyo,miyagikyo.replace('<h2>Same region and type</h2>','<h2>Same region and type</h2><p>Unexpected reading content.</p>')],
  ];
  for(const [url,old,changed] of variants) {assert.notEqual(old,changed);assert.equal(finalDraftSample(url,whiskyOrigin,changed),null);}
  const other='https://whisky-jp.antonbase.com',foreign=asaka.replaceAll(whiskyOrigin,other);
  assert.equal(finalDraftSample(asakaUrl.replace(whiskyOrigin,other),other,foreign)?.excerptSha,'8415886a0ba9650bd2394678fb1e96e14a412a340e616c37fa6ab046dab6138a');
  const scotchUrl=whiskyOrigin+'/article/japanese-whisky-vs-scotch/';
  const scotch=readFileSync(new URL('./fixtures/whisky-en-scotch-main.html',import.meta.url),'utf8');
  const scotchSample=finalDraftSample(scotchUrl,whiskyOrigin,scotch);
  assert.equal(scotchSample?.fullSha,'42c17b8a313b5a952e54eea5f87989f9556c128651cfd31f4af223c91f80272b');
  assert.equal(scotchSample?.excerptSha,'aae6609a7686eeb97ecf5a1184ec222f4fc00d90901b992cd9de123cf037e1e5');
  const neetOrigin='https://neet.antonbase.com',neetUrl=neetOrigin+'/articles/after-resignation/';
  const neet=readFileSync(new URL('./fixtures/neet-after-resignation-main.html',import.meta.url),'utf8');
  const neetSample=finalDraftSample(neetUrl,neetOrigin,neet);
  assert.equal(neetSample?.fullSha,'1274fb1b09f1932852d4c026a2641b4929f8b4f2e7291f9d7dbdbaafc5aa7403');
  assert.equal(neetSample?.excerptSha,'aa03bbe3e28d79e458982e71bebd6aea9cbf4652c288bdec837b5aac83d2675e');
  console.log('Whisky EN detail extraction keeps the actual disclosure/title/source/record; related cards and drift do not become the body');
}

// The JP records have a different nested primary-article layout from EN.
// Real public fixtures preserve primary wording and asides, not mutable shelf
// articles. A related-card rewrite must not change the current record hash.
{
  const originJP='https://whisky-jp.antonbase.com';
  const cases=[
  {
    "slug": "hakushu-12",
    "fullSha": "0da380eff98024641c79af1e5b5e1851d20ed04e29e0607e3361c3249f59f414",
    "excerptSha": "0da380eff98024641c79af1e5b5e1851d20ed04e29e0607e3361c3249f59f414"
  },
  {
    "slug": "jameson",
    "fullSha": "885dfb98a35da93f22b40be6061588e117e885c87883d70e338300bae9b8ed70",
    "excerptSha": "885dfb98a35da93f22b40be6061588e117e885c87883d70e338300bae9b8ed70"
  },
  {
    "slug": "glenlivet-12",
    "fullSha": "87c62643868df1bd832faef74859a6fef8d7f4e22da0b4c6c4a77dbfa68cd601",
    "excerptSha": "ea348d6acbf748be0e13c2caab31db8d79961cb8f151f1296f50541b0f7c3cd1"
  }
];
  for(const f of cases){
    const u=originJP+'/whisky/'+f.slug+'/';
    const html=readFileSync(new URL('./fixtures/whisky-jp-'+f.slug+'-main.html',import.meta.url),'utf8');
    const sample=finalDraftSample(u,originJP,html);assert.ok(sample);
    assert.equal(sample.fullSha,f.fullSha);assert.equal(sample.excerptSha,f.excerptSha);
    const check=(h:string)=>finalDraftSample(u,originJP,h);
    const changedCard=html.replace(/(<article\s+class="whisky-card[^"]*"[^>]*>)/,'$1<p>related-only mutation</p>');
    assert.notEqual(changedCard,html);
    assert.equal(check(changedCard)?.fullSha,f.fullSha);
    assert.equal(check(changedCard)?.excerptSha,f.excerptSha);
    assert.doesNotMatch(sample.excerpt,/同じ地域・タイプから探す|この銘柄を扱った記事/);
    for(const [before,after] of [
      [/(<p\s+class="affiliate-disclaimer"[^>]*>)/,'$1 disclosure update '],
      [/(<aside\s+class="source-note"[^>]*>)/,'$1<p>Source notice update</p>'],
      [/(<h1\b[^>]*>)/,'$1modified headline '],
    ] as const){
      const changed=html.replace(before,after);assert.notEqual(changed,html);
      const revised=check(changed);assert.ok(revised);assert.notEqual(revised.fullSha,f.fullSha);
    }
    for(const rejected of [
      html.replace(/(<header\s+class="whisky-hero"[^>]*>)/,'$1<aside>new warning</aside>'),
      html.replace(/(<article\s+class="whisky-card[^"]*"[^>]*>)/,'$1<p>password: synthetic fixture</p>'),
      html.replace(/(<h1\b[^>]*>)/,'$1<p>123456789012345</p>'),
      html.replace('</head>','<meta name="robots" content="noindex"></head>'),
      html.replace('rel="canonical" href="'+u+'"','rel="canonical" href="'+originJP+'/whisky/not-the-target/"'),
      html.replace('同じ地域・タイプから探す','未知の新しい案内'),
      html.replace('class="whisky-detail','class="layout-drift'),
    ]){assert.notEqual(rejected,html);assert.equal(check(rejected),null);}
    // The same HTML on another host still follows the existing generic path.
    const otherOrigin='https://example.antonbase.com',otherUrl=otherOrigin+'/whisky/'+f.slug+'/';
    assert.notEqual(finalDraftSample(otherUrl,otherOrigin,html)?.fullSha,f.fullSha);
    assert.notEqual(finalDraftSample(otherUrl,otherOrigin,html)?.fullSha,finalDraftSample(otherUrl,otherOrigin,changedCard)?.fullSha);
  }
  console.log('Whisky JP real detail fixtures: isolated card changes, kept source/disclosure, scope, malformed, noindex and sensitive rejection');
}


// Library dossier: the fixture mirrors the renderer's semantic metadata
// boundary (not a special-case numerical redaction). All values are synthetic.
{
  const bookOrigin='https://books.antonbase.com',url=bookOrigin+'/library/editorial-fixture/';
  const html=readFileSync(new URL('./fixtures/library-dossier-shell.html',import.meta.url),'utf8');
  const check=(h:string,u=url,o=bookOrigin)=>finalDraftSample(u,o,h);
  const first=check(html);assert.ok(first);
  assert.doesNotMatch(first.excerpt,/9780000000000|架空の参照版|参照した版|ISBN/);
  for(const kept of ['架空の書籍を読む','広告に関する注意書き','どんな本？','既存の安全とネタバレ通知','130ページ','章別の読解案内','資料との対応','出典と調査範囲'])
     assert.ok(first.excerpt.includes(kept),kept);
  for(const changed of [
    html.replace('9780000000000</dd>','1111111111111111</dd>'),
    html.replace('架空の参照版</dd>','password: synthetic-fixture@example.invalid</dd>'),
    html.replace('<dt>ISBN</dt>','<dt>代表巻ISBN</dt>'),
    html.replace('</dd></div></dl>','</dd></div><div><dt>原題</dt><dd>Fictional work</dd></div></dl>')
  ]) {
    assert.notEqual(changed,html);assert.deepEqual(check(changed),first);
  }
  for(const rejected of [
    html.replace('広告に関する注意書き','password: synthetic-fixture'),
    html.replace('章別の読解案内','連絡先 synthetic-fixture@example.invalid'),
    html.replace('主要な問い','123456789012345'),
    html.replace('架空の書籍を読む','電話番号：123456789'),
    html.replace('部分的な章の根拠','ISBN 9780000000000'),
    html.replace('class="library-book-facts"','class="unknown-metadata"'),
    html.replace('class="library-book-heading"','class="unknown-heading"'),
    html.replace('class="library-reading-body"','class="unknown-layout"'),
    html.replace('<div class="library-reading-body">','<div>unexpected reading layout sibling</div><div class="library-reading-body">'),
    html.replace('<dt>ISBN</dt>','<dt>編集本文</dt>'),
    html.replace('<dd>架空の参照版</dd>','<dd><p>未知の読解本文</p></dd>'),
    html.replace('<dd>架空の参照版</dd>','<dd>架空の参照版<aside>unexpected editorial text</aside></dd>'),
    html.replace('<dd>架空の参照版</dd>','<dd>架空の参照版<!-- unexpected content --></dd>'),
    html.replace('<dd>架空の参照版</dd>','<dd>'+('unexpected editorial text '.repeat(100))+'</dd>'),
    html.replace('</dl>','</dl><dl class="library-book-facts"><div><dt>ISBN</dt><dd>9780000000000</dd></div></dl>'),
    html.replace('<h1>架空の書籍を読む</h1>','<h1>架空の書籍を読む</h1><h1>Another title</h1>'),
    html.replace('</main>','<article>another article</article></main>'),
    html.replace('</main>','<p>another main reading block</p></main>'),

    html.replace('</head>','<link href="https://example.invalid" rel="canonical"></head>'),
    html.replace('</head>',"<link rel='canonical' href='https://example.invalid'></head>"),
    html.replace('</head>','<link rel="canonical alternate" href="https://example.invalid"></head>'),
    html.replace('</head>','<link REL="CANONICAL" href="https://example.invalid"></head>'),
    html.replace('</head>','<link rel="canonic&#97;l" href="https://example.invalid"></head>'),
    html.replace('</head>','<link rel=canonical href=https://example.invalid></head>'),
    html.replace('</head>','<link rel="alternate" REL="canonical" href="https://example.invalid"></head>'),
    html.replace('<h2>主要な問い</h2>','<h2>主要な問い</h2><dl class=library-book-facts><dt>未知</dt><dd>本文</dd></dl>'),
    html.replace('<h2>主要な問い</h2>','<h2>主要な問い</h2><dl class="library-book-fact&#115;"><dt>未知</dt><dd>本文</dd></dl>'),
    html.replace('<h2>主要な問い</h2>','<h2>主要な問い</h2><DL CLASS="LIBRARY-BOOK-FACTS"><dt>未知</dt><dd>本文</dd></DL>'),
    html.replace('<h2>主要な問い</h2>','<h2>主要な問い</h2><dl class="ordinary library-book-facts"><dt>未知</dt><dd>本文</dd></dl>'),
    html.replace('<h2>主要な問い</h2>','<h2>主要な問い</h2><div class="library-book-facts">未知の本文</div>'),
    html.replace('<h2>主要な問い</h2>','<h2>主要な問い</h2><div class="&#108;ibrary-book-facts">未知の本文</div>'),
    html.replace('<h2>主要な問い</h2>','<h2>主要な問い</h2><dl class="ordinary" CLASS="library-book-facts"><dt>未知</dt><dd>本文</dd></dl>'),
    html.replace('<h2>主要な問い</h2>','<h2>主要な問い</h2><dl class="library-book-facts"><dt>未知</dt><dd>本文</dd></dl>'),
    html.replace('<link rel="canonical" href="'+url+'"/>','<link href="'+url+'" rel="canonical"/>'),
    html.replace('</head>','<meta name="robots" content="noindex"></head>'),
    html.replace('rel="canonical" href="'+url+'"','rel="canonical" href="'+bookOrigin+'/library/another/"')
  ]) {
    assert.notEqual(rejected,html);assert.equal(check(rejected),null);
  }
  assert.equal(check(html,url.replace(/\/$/,'')),null);
  assert.equal(check(html,bookOrigin+'/books/editorial-fixture/'),null);
  const other='https://example.antonbase.com';
  assert.equal(check(html.replaceAll(bookOrigin,other),other+'/library/editorial-fixture/',other),null);
  const bodyChanged=html.replace('130ページ','131ページ');
  assert.notEqual(check(bodyChanged)?.fullSha,first.fullSha);
  console.log('Library dossier metadata excluded as one uniform semantic block; all reading content and privacy/shape/origin defenses preserved');
}

// Qualification detail fixtures are exact public rendered captures, compressed
// losslessly. The expected values are independently calculated from the
// displayed QuickFacts + complete article, excluding only the generated shelf.
// Never treat these fixture hashes as live observations or Clef receipts.
{
  const site='https://shikaku.antonbase.com',marker='qualification-doc-body-v1';
  const fixture=JSON.parse(readFileSync(new URL('./fixtures/qualification-docs-public-html.json',import.meta.url),'utf8')) as {
    cases:{url:string;rawSha256:string;htmlGzipBase64:string;oldFullSha:string;oldExcerptSha:string;expectedFullSha:string;expectedExcerptSha:string}[]
  };
  assert.equal(fixture.cases.length,3);
  const sha=(text:string|Buffer)=>createHash('sha256').update(text).digest('hex');
  for(const c of fixture.cases){
    const bytes=gunzipSync(Buffer.from(c.htmlGzipBase64,'base64')),html=bytes.toString('utf8');
    assert.equal(sha(bytes),c.rawSha256);
    const old=publicExcerpt(html,site); // unmarked legacy extraction only, test comparator
    assert.ok(old);assert.equal(sha(old),c.oldExcerptSha);
    assert.equal(requiredPublicExtractorVersion(c.url),marker);
    assert.equal(requiredPublicExtractorVersion(c.url.slice(0,-1)),marker);
    assert.equal(requiredPublicExtractorVersion(c.url.replace('/Finance/','/finance/')),undefined);
    assert.equal(requiredPublicExtractorVersion(c.url.replace('/Finance/','/%46inance/')),undefined);
    assert.equal(requiredPublicExtractorVersion(c.url+'?q=1'),undefined);
    assert.equal(requiredPublicExtractorVersion(c.url.replace(site,'https://other.antonbase.com')),undefined);
    // A valid directory family is a routing marker only. Unwitnessed leaf
    // cannot be scored with another page's actual markup, even if its canonical is rewritten.
    const unknown=site+'/docs/business/Finance/unknown/';
    assert.equal(requiredPublicExtractorVersion(unknown),marker);
    assert.equal(finalDraftSample(unknown,site,html.replaceAll(c.url,unknown),'full-article-if-fits-v3'),null);
    assert.equal(requiredPublicExtractorVersion(site+'/shikaku-hikaku/'),undefined);
    const first=finalDraftSample(c.url,site,html);
    assert.ok(first,c.url);
    assert.equal(first.fullSha,c.expectedFullSha,c.url);
    assert.equal(first.excerptSha,c.expectedExcerptSha,c.url);
    assert.notEqual(first.fullSha,c.oldFullSha);
    assert.notEqual(first.excerptSha,c.oldExcerptSha);
    assert.deepEqual(finalDraftSample(c.url.slice(0,-1),site,html),first);
    const v3='full-article-if-fits-v3' as const;
    const whole=finalDraftSample(c.url,site,html,v3);
    assert.ok(whole,c.url);assert.equal(whole.fullSha,c.expectedFullSha);assert.equal(whole.excerptSha,whole.fullSha);
    assert.equal(finalDraftSample(c.url.slice(0,-1),site,html,v3),null);
    const alias=c.url.replace('/Finance/','/finance/');
    assert.equal(finalDraftSample(c.url,site,html.replaceAll(c.url,alias),v3),null);
    assert.equal(finalDraftSample(alias,site,html.replaceAll(c.url,alias),v3),null);
    for(const u of [c.url+'?q=1',c.url+'#x',c.url.replace('/Finance/','/%46inance/'),c.url.replace(site,'https://other.antonbase.com')]){
      assert.equal(finalDraftSample(u,new URL(u).origin,html.replaceAll(c.url,u),v3),null);
    }
    assert.equal(finalDraftSample(c.url,site,html.replace('</head>','<meta name="ROBOTS" content="no&#105;ndex"></head>'),v3),null);
    assert.equal(finalDraftSample(c.url,site,html.replace('</h1>',' reader@example.com</h1>'),v3),null);
    // Exercise the distinct legal category and exact numeric alignment
    // against this synthetic variant; live draft extraction is tested separately.
    if(c.url.endsWith('/takuchi-tatemono-torihikishi-takkenshi/')){
      const legalPath='/docs/legal-accounting/Legal/shigyou/shihou-shoshi/';
      const legalUrl=site+legalPath,sourcePath=new URL(c.url).pathname;
      const legal=html.replaceAll(sourcePath.slice(0,-1),legalPath.slice(0,-1))
        .replace('data-category="business"','data-category="legal-accounting"')
        .replace('<span>BIZ</span><small>Business</small>','<span>LAW</span><small>Legal &amp; Accounting</small>')
        .replace('class="visualCategory_OWns">ビジネス','class="visualCategory_OWns">法律・会計')
        .replace('/explore/?category='+encodeURIComponent('ビジネス'),'/explore/?category='+encodeURIComponent('法律・会計'))
        .replace('<td>','<td style="text-align:right">');
      assert.ok(legal.includes('<td style="text-align:right">'));
      const legalSample=finalDraftSample(legalUrl,site,legal,v3);
      assert.ok(legalSample);assert.match(legalSample.excerpt,/LAW Legal & Accounting 法律・会計/);
      assert.equal(finalDraftSample(legalUrl,site,legal.replace('text-align:right','text-align:right;display:none'),v3),null);
      assert.equal(finalDraftSample(legalUrl,site,legal.replace('text-align:right','text-align:left'),v3),null);
      assert.equal(finalDraftSample(legalUrl,site,legal.replace('Legal &amp; Accounting','Unknown'),v3),null);
      assert.equal(requiredPublicExtractorVersion(site+'/docs/technology/General/jouhou-security-management-sg/'),undefined);
      assert.equal(requiredPublicExtractorVersion(site+'/docs/technology/General/kihon-jouhou-gijutsusha-fe/'),undefined);
    }
    assert.match(first.excerpt,/資格の要点/);
    assert.doesNotMatch(first.excerpt,/NEXT OPTIONS|この資格とあわせて見る/);

    const change=(find:string,replacement:string)=>{
      assert.ok(html.includes(find),find);
      const changed=html.replace(find,replacement);
      assert.notEqual(changed,html);
      return changed;
    };
    const check=(h:string)=>finalDraftSample(c.url,site,h);
    const start=html.indexOf('<section class="section_SGtX" aria-labelledby="related-qualifications">');
    const end=html.indexOf('</section>',start)+'</section>'.length;
    assert.ok(start>=0&&end>start);
    const shelf=html.slice(start,end),card=shelf.match(/<strong>[^<]+<\/strong>/)?.[0];
    assert.ok(card);
    const exactChangedShelf=shelf.replace(card,'<strong>別の関連記事表示</strong>');
    assert.notEqual(exactChangedShelf,shelf);
    assert.deepEqual(check(change(shelf,exactChangedShelf)),first);
    assert.equal(check(change(shelf,shelf+shelf)),null);
    assert.equal(check(change(shelf,'')),null);
    assert.equal(check(change(shelf,'<section class="unexpected">別の可視情報</section>'+shelf)),null);
    assert.equal(check(change(shelf,'<div class="unexpected">別の可視UI</div>'+shelf)),null);
    assert.equal(check(change(shelf,shelf.replace(card,'<strong>reader@example.com</strong>'))),null);
    const date=html.match(/<dt>制度確認<\/dt><dd>\d{4}-\d{2}-\d{2}<\/dd>/)?.[0];assert.ok(date);
    const changedDate=change(date,'<dt>制度確認</dt><dd>2026-01-01</dd>');
    const cf=check(changedDate);assert.ok(cf);assert.notEqual(cf.fullSha,first.fullSha);
    const qf=html.match(/<aside class="panel_axOf" data-category="business" aria-label="資格の要点">[\s\S]*?<\/aside>/)?.[0];
    assert.ok(qf);
    assert.equal(check(change(qf,'')),null);
    assert.equal(check(change(qf,qf+'<aside>未知の可視情報</aside>')),null);
    const header=html.indexOf('<header><h1>'),endHeader=html.indexOf('</header>',header);
    assert.ok(header>=0&&endHeader>header);
    const paraStart=html.indexOf('<p>',endHeader),paraEnd=html.indexOf('</p>',paraStart);
    assert.ok(paraStart>=0&&paraEnd>paraStart);
    const para=html.slice(paraStart,paraEnd+4);
    const revised=check(change(para,para.replace('</p>',' 新しい本文の説明。</p>')));assert.ok(revised);assert.notEqual(revised.fullSha,first.fullSha);
    assert.equal(check(change(para,para.replace('</p>',' reader@example.com</p>'))),null);
    assert.equal(check(change(para,para.replace('<p>','<p style="display:none">'))),null);
    assert.equal(check(change(para,para.replace('<p>','<p title="a>b">'))),null);
    const canonical='<link data-rh="true" rel="canonical" href="'+c.url+'">';
    assert.equal(check(change(canonical,canonical+canonical)),null);
    assert.equal(check(change(canonical,canonical.replace('/Finance/','/finance/'))),null);
    assert.equal(check(change('</head>','<meta name="robots" content="no&#105;ndex"></head>')),null);
    assert.equal(check(change('</head>','<meta name="robots" content="none"></head>')),null);
    assert.equal(check('<article>'+sample+'</article>'),null);
  }
  console.log('Qualification doc actual three public renders: exact source bytes, complete QuickFacts and primary body, only related shelf excluded; raw DOM/canonical/unknown display/privacy fail closed');
}

// A separate witnessed route, not a blanket mixed-case category admission.
// The captured bytes and each expected hash are independently established
// from the old generic sample and displayed QuickFacts + complete article.
{
 const c=JSON.parse(readFileSync(new URL('./fixtures/qualification-illustrator-public-html.json',import.meta.url),'utf8'));
 const bytes=gunzipSync(Buffer.from(c.htmlGzipBase64,'base64')),html=bytes.toString('utf8'),site=new URL(c.url).origin;
 const sha=(x:string|Buffer)=>createHash('sha256').update(x).digest('hex');
 const v2='full-if-fits-balanced-v2',v3='full-article-if-fits-v3',marker='qualification-doc-body-v1';
 assert.equal(sha(bytes),c.rawSha256);
 const legacy=finalDraftSample(site+'/docs/legacy-fixture/',site,html)!;
 const legacyV2=finalDraftSample(site+'/docs/legacy-fixture/',site,html,v2)!;
 assert.equal(legacy.fullSha,c.oldFullSha);assert.equal(legacy.excerptSha,c.oldExcerptSha);
 assert.equal(legacyV2.fullSha,c.oldFullSha);assert.equal(sha(publicExcerpt(html,site)!),c.oldExcerptSha);
 assert.equal(requiredPublicExtractorVersion(c.url),marker);
 assert.equal(requiredPublicExtractorVersion(c.url.slice(0,-1)),marker);
 for(const u of [c.url.replace('/Design/','/design/'),c.url.replace('/Design/','/%44esign/'),c.url+'?q=1',c.url+'#x',
    c.url.replace(site,'https://other.antonbase.com')])
   assert.equal(requiredPublicExtractorVersion(u),undefined);
 const a=finalDraftSample(c.url,site,html)!,b=finalDraftSample(c.url,site,html,v2)!,whole=finalDraftSample(c.url,site,html,v3)!;
 assert.ok(a&&b&&whole);assert.equal(a.fullSha,c.expectedFullSha);assert.equal(a.excerptSha,c.expectedExcerptSha);
 assert.equal(b.fullSha,a.fullSha);assert.equal(whole.fullSha,a.fullSha);assert.equal(whole.excerptSha,whole.fullSha);
 assert.equal(Buffer.byteLength(whole.excerpt),c.expectedFullBytes);assert.notEqual(a.fullSha,legacy.fullSha);
 assert.match(whole.excerpt,/CREATE Creative クリエイティブ/);assert.match(whole.excerpt,/資格の要点/);
 assert.match(whole.excerpt,/制度確認 2026-09-24/);assert.doesNotMatch(whole.excerpt,/NEXT OPTIONS|この資格とあわせて見る/);
 assert.equal(finalDraftSample(c.url.slice(0,-1),site,html,v3),null);
 const alias=c.url.replace('/Design/','/design/');
 assert.equal(finalDraftSample(alias,site,html.replaceAll(c.url,alias),v3),null);
 const change=(from:string,to:string)=>{assert.ok(html.includes(from),from);return html.replace(from,to);};
 const bad=[change('<!-- -->\n<ul>','<!-- unsafe comment -->\n<ul>'),change('<!-- -->\n<ul>','<!-- --><!-- -->\n<ul>'),
  change('<!-- -->\n<ul>','<!-- -->\n<ul hidden>'),change('class="docItemContainer_Djhp"','class="docItemContainer_Djhp hidden"'),
  change('class="docItemContainer_Djhp"','class="docItemContainer_Djhp" hidden'),change('class="docItemContainer_Djhp"','class="docItemContainer_Djhp" aria-hidden="true"'),
  change('class="docItemContainer_Djhp"','class="docItemContainer_Djhp" inert'),change('class="docItemContainer_Djhp"','class="docItemContainer_Djhp" style="display:none"'),
  change('</head>','<meta name="robots" content="no&#105;ndex"></head>'),change('</h1>',' reader@example.com</h1>'),
  change('data-category="creative"','data-category="business"'),change('CREATE','OTHER'),
  change('</h1>',' <span hidden>unseen</span></h1>'),change('rel="canonical" href="'+c.url+'"','rel="canonical" href="'+alias+'"')];
 for(const h of bad){assert.equal(finalDraftSample(c.url,site,h),null);assert.equal(finalDraftSample(c.url,site,h,v3),null);}
 // Historical result is neither relabelled nor treated as current; its
 // original preimage remains immutable until an actual distinct receipt.
 const at='2026-12-31T00:00:00.000Z',key=canonicalKey(c.url),q={url:c.url,observedAt:at,excerptSha:legacy.excerptSha,valueRisk:.23,claimRisk:.1};
 const visit={key,at,scoredAt:at,fullSha:legacy.fullSha,excerptSha:legacy.excerptSha,valueRisk:.23,claimRisk:.1,scoreRubricVersion:CLEF_REPAIR_RUBRIC};
 const old={status:'sampled' as const,capturedAt:at,cursor:null,inventoryCount:1,attempted:1,scored:1,queue:[q],visits:[visit]};
 const original=JSON.stringify(old),keys=new Set([key]),flags={heldLookupComplete:true,releaseLookupComplete:true};
 const pending=prepareEditorialQueueEvidence(old,keys,new Set(),undefined,flags,true,canonicalKey);
 assert.deepEqual(readEditorialRepairRouting(pending,canonicalKey,Date.parse(at)).counts,{actionable:0,recheck:1,clefPassCurrent:0,held:0});
 assert.equal(JSON.stringify(old),original);assert.equal(pending.queue[0].excerptSha,legacy.excerptSha);assert.equal(pending.visits?.[0].fullSha,legacy.fullSha);
 const held=prepareEditorialQueueEvidence(old,keys,keys,undefined,{...flags,manuallyHeldKeys:keys},true,canonicalKey);
 assert.equal(readEditorialRepairRouting(held,canonicalKey,Date.parse(at)).counts?.held,1);
 console.log('Illustrator actual mixed-case reading route: distinct witnessed revision, legacy preimage preserved, full V1/V2/V3 match and strict negative controls');
}

// Three individually witnessed normal public-source builds use the same
// strict reader renderer and their exact category bands. Only LinuC's
// literal React separators and TOEIC's existing right-aligned cells are admitted.
// This fixture is normal build evidence, not a live HTTP or score receipt.
{
 const fixtures=JSON.parse(readFileSync(new URL('./fixtures/qualification-three-normal-html.json',import.meta.url),'utf8'));
 for(const c of fixtures){
 const bytes=gunzipSync(Buffer.from(c.htmlGzipBase64,'base64')),html=bytes.toString('utf8'),site=new URL(c.url).origin;
 const sha=(x:string|Buffer)=>createHash('sha256').update(x).digest('hex');
 const v2='full-if-fits-balanced-v2',v3='full-article-if-fits-v3',marker='qualification-doc-body-v1';
 assert.equal(bytes.length,c.rawBytes);assert.equal(sha(bytes),c.rawSha256);
 const oldV1=finalDraftSample(site+'/docs/legacy-fixture/',site,html)!,oldV2=finalDraftSample(site+'/docs/legacy-fixture/',site,html,v2)!;
 assert.equal(oldV1.fullSha,c.oldFullSha);assert.equal(oldV1.excerptSha,c.oldExcerptSha);assert.equal(oldV2.fullSha,oldV1.fullSha);
 assert.equal(requiredPublicExtractorVersion(c.url),marker);assert.equal(requiredPublicExtractorVersion(c.url.slice(0,-1)),marker);
 const seg='/'+c.caseSegment+'/',alias=c.url.replace(seg,seg.toLowerCase()),encoded=c.url.replace(seg,'/%'+c.caseSegment.charCodeAt(0).toString(16).toUpperCase()+c.caseSegment.slice(1)+'/');
 for(const u of [alias,encoded,c.url+'?x=1',c.url+'#x',c.url.replace(site,'https://outside.invalid')])
   assert.equal(requiredPublicExtractorVersion(u),undefined);
 const a=finalDraftSample(c.url,site,html)!,b=finalDraftSample(c.url,site,html,v2)!,whole=finalDraftSample(c.url,site,html,v3)!;
 assert.ok(a&&b&&whole);assert.equal(a.fullSha,c.expectedFullSha);assert.equal(a.excerptSha,c.expectedExcerptSha);assert.equal(b.fullSha,a.fullSha);assert.equal(whole.fullSha,a.fullSha);assert.equal(whole.excerptSha,whole.fullSha);assert.equal(Buffer.byteLength(whole.excerpt),c.expectedFullBytes);assert.notEqual(a.fullSha,oldV1.fullSha);
 // Independent parsed DOM projection, not the production raw-token/regex
 // extractor: all actual QuickFacts and body nodes before the related shelf.
 const walk=(n:any):any[]=>[n,...(n.childNodes??[]).flatMap(walk)],els=(n:any)=>(n.childNodes??[]).filter((x:any)=>x.tagName);
 const dom=parse(html),article=walk(dom).find(x=>x.tagName==='article'),parts=els(article),body=els(parts[2]);
 const text=(n:any):string=>n.nodeName==='#text'?n.value:(n.childNodes??[]).map(text).join(' ');
 const independent=[parts[1],...body.slice(0,-1)].map(text).join(' ').replace(/\s+/g,' ').trim();
 assert.equal(whole.excerpt,independent);assert.equal(sha(independent),c.expectedFullSha);assert.ok(whole.excerpt.includes(c.code+' '+c.english+' '+c.label));assert.match(whole.excerpt,/資格の要点/);assert.doesNotMatch(whole.excerpt,/NEXT OPTIONS|この資格とあわせて見る/);
 assert.equal(signedPublicHtmlIdentity(html,c.url,marker),true);assert.equal(finalDraftSample(c.url.slice(0,-1),site,html,v3),null);
 assert.equal(finalDraftSample(alias,site,html.replaceAll(c.url,alias),v3),null);
 const change=(from:string,to:string)=>{assert.ok(html.includes(from),from);return html.replace(from,to);};
 const bad=[change('class="docItemContainer_Djhp"','class="docItemContainer_Djhp hidden"'),
  change('class="docItemContainer_Djhp"','class="docItemContainer_Djhp" hidden'),change('class="docItemContainer_Djhp"','class="docItemContainer_Djhp" aria-hidden="true"'),
  change('class="docItemContainer_Djhp"','class="docItemContainer_Djhp" inert'),change('class="docItemContainer_Djhp"','class="docItemContainer_Djhp" style="display:none"'),
  change('docs-doc-id-'+c.docId,'docs-doc-id-technology/General/unknown'),
  change('</head>','<meta name="robots" content="no&#105;ndex"></head>'),change('</h1>',' reader@example.invalid</h1>'),
  change('data-category="'+c.category+'"','data-category="business"'),change('>'+c.code+'<','>UNWITNESSED<'),
  change('</h1>',' <span hidden>unseen</span></h1>'),change('rel="canonical" href="'+c.url+'"','rel="canonical" href="'+alias+'"'),
  change('</head>','<link rel="canonical" href="'+c.url+'"></head>')];
 if(c.reactSeparator)bad.push(change('<!-- -->\n<ul>','<!-- unsafe comment -->\n<ul>'),change('<!-- -->\n<ul>','<!-- --><!-- -->\n<ul>'),change('<!-- -->\n<ul>','<!-- -->\n<ul hidden>'));
 else bad.push(change('<section class="section_SGtX"','<ul><li class=""><strong>Extra</strong>: text<!-- -->\n<ul><li>Nested</li></ul>\n</li></ul><section class="section_SGtX"'));
 if(c.rightAlign)bad.push(change('style="text-align:right"','style="display:none"'),change('style="text-align:right"','style="text-align:left"'),change('style="text-align:right"','style="text-align:right;display:none"'));
 for(const h of bad){assert.equal(finalDraftSample(c.url,site,h),null);assert.equal(finalDraftSample(c.url,site,h,v3),null);}
 // Synthetic old-policy queue/visit fixture only; no real historic
 // assessment preimage is asserted to match this normal build.
 const at='2026-12-31T00:00:00.000Z',key=canonicalKey(c.url),q={url:c.url,observedAt:at,excerptSha:oldV1.excerptSha,valueRisk:.23,claimRisk:.1};
 const visit={key,at,scoredAt:at,fullSha:oldV1.fullSha,excerptSha:oldV1.excerptSha,valueRisk:.23,claimRisk:.1,scoreRubricVersion:CLEF_REPAIR_RUBRIC};
 const past={status:'sampled' as const,capturedAt:at,cursor:null,inventoryCount:1,attempted:1,scored:1,queue:[q],visits:[visit]};
 const original=JSON.stringify(past),keys=new Set([key]),flags={heldLookupComplete:true,releaseLookupComplete:true};
 const pending=prepareEditorialQueueEvidence(past,keys,new Set(),undefined,flags,true,canonicalKey);
 assert.deepEqual(readEditorialRepairRouting(pending,canonicalKey,Date.parse(at)).counts,{actionable:0,recheck:1,clefPassCurrent:0,held:0});
 assert.equal(JSON.stringify(past),original);assert.equal(pending.queue[0].excerptSha,oldV1.excerptSha);assert.equal(pending.visits?.[0].fullSha,oldV1.fullSha);
 const held=prepareEditorialQueueEvidence(past,keys,keys,undefined,{...flags,manuallyHeldKeys:keys},true,canonicalKey);assert.equal(readEditorialRepairRouting(held,canonicalKey,Date.parse(at)).counts?.held,1);
 console.log(c.id+' exact normal build: independent complete DOM equality, historical preimage/hold preservation, mixed-case scope and strict negatives');
 }
}

// Two further exact, individually observed qualification reading routes.
// The raw fixture is a normal Docusaurus build from unchanged public source;
// live browser canonical and article structure were verified separately.
{
 const fixtures=[...JSON.parse(readFileSync(new URL('./fixtures/qualification-two-public-source-html.json',import.meta.url),'utf8')),
  ...JSON.parse(readFileSync(new URL('./fixtures/qualification-five-current-public-html.json',import.meta.url),'utf8')),
  ...JSON.parse(readFileSync(new URL('./fixtures/qualification-color-public-html.json',import.meta.url),'utf8'))];
 for(const c of fixtures){
  const bytes=gunzipSync(Buffer.from(c.htmlGzipBase64,'base64')),html=bytes.toString('utf8'),site=new URL(c.url).origin;
  const sha=(x:string|Buffer)=>createHash('sha256').update(x).digest('hex');
  const v2='full-if-fits-balanced-v2',v3='full-article-if-fits-v3',marker='qualification-doc-body-v1';
  assert.equal(bytes.length,c.rawBytes);assert.equal(sha(bytes),c.rawSha256);
  assert.equal(requiredPublicExtractorVersion(c.url),marker);
  assert.equal(requiredPublicExtractorVersion(c.url.slice(0,-1)),marker);
  const seg='/'+c.caseSegment+'/',alias=c.url.replace(seg,seg===seg.toLowerCase()?seg.toUpperCase():seg.toLowerCase()),encoded=c.url.replace(seg,'/%'+c.caseSegment.charCodeAt(0).toString(16).toUpperCase()+c.caseSegment.slice(1)+'/');
  for(const u of [alias,encoded,c.url+'?x=1',c.url+'#x',c.url.replace(site,'https://other.antonbase.com')])
   assert.equal(requiredPublicExtractorVersion(u),undefined);
  const a=finalDraftSample(c.url,site,html)!,b=finalDraftSample(c.url,site,html,v2)!,whole=finalDraftSample(c.url,site,html,v3)!;
  assert.ok(a&&b&&whole);assert.equal(whole.fullSha,c.expectedFullSha);assert.equal(whole.excerptSha,whole.fullSha);assert.equal(a.fullSha,whole.fullSha);assert.equal(b.fullSha,whole.fullSha);
  assert.equal(Buffer.byteLength(whole.excerpt),c.expectedFullBytes);
  const walk=(n:any):any[]=>[n,...(n.childNodes??[]).flatMap(walk)],els=(n:any)=>(n.childNodes??[]).filter((x:any)=>x.tagName);
  const dom=parse(html),article=walk(dom).find(x=>x.tagName==='article'),parts=els(article),body=els(parts[2]);
  const text=(n:any):string=>n.nodeName==='#text'?n.value:(n.childNodes??[]).map(text).join(' ');
  const independent=[parts[1],...body.slice(0,-1)].map(text).join(' ').replace(/\s+/g,' ').trim();
  assert.equal(whole.excerpt,independent);assert.equal(sha(independent),c.expectedFullSha);
  assert.ok(whole.excerpt.includes(c.code+' '+c.english+' '+c.label));assert.match(whole.excerpt,/資格の要点/);
  assert.doesNotMatch(whole.excerpt,/NEXT OPTIONS|この資格とあわせて見る/);
  assert.equal(signedPublicHtmlIdentity(html,c.url,marker),true);
  assert.equal(finalDraftSample(c.url.slice(0,-1),site,html,v3),null);
  assert.equal(finalDraftSample(alias,site,html.replaceAll(c.url,alias),v3),null);
  assert.equal(finalDraftSample(c.url,'https://other.antonbase.com',html,v3),null);
  // The marker is only a strict extractor requirement, never a grade.
  // A leaf, case alias, deeper path or false category must not reuse the
  // same actual article or generic fallback, even with rewritten canonical.
  const otherLeaf=c.url.replace(/\/[^/]+\/$/,'/unwitnessed/');
  assert.equal(requiredPublicExtractorVersion(otherLeaf),marker);
  assert.equal(finalDraftSample(otherLeaf,site,html.replaceAll(c.url,otherLeaf),v3),null);
  for(const u of [c.url+'child/',site+'/docs/unknown-category/unwitnessed/',site+'/docs/technology/general/unwitnessed/']){
    assert.equal(requiredPublicExtractorVersion(u),undefined);
    assert.equal(finalDraftSample(u,site,html.replaceAll(c.url,u),v3),null);
  }
  assert.equal(finalDraftSample(c.url,site,html.replace('<article>','<div>').replace('</article>','</div>'),v3),null);
  const change=(from:string,to:string)=>{assert.ok(html.includes(from),from);return html.replace(from,to);};
  const bad=[change('class="docItemContainer_Djhp"','class="docItemContainer_Djhp hidden"'),
    change('class="docItemContainer_Djhp"','class="docItemContainer_Djhp" hidden'),
    change('class="docItemContainer_Djhp"','class="docItemContainer_Djhp" aria-hidden="true"'),
    change('class="docItemContainer_Djhp"','class="docItemContainer_Djhp" inert'),
    change('class="docItemContainer_Djhp"','class="docItemContainer_Djhp" style="display:none"'),
    change('docs-doc-id-'+c.docId,'docs-doc-id-technology/Construction/unknown'),
    change('</head>','<meta name="robots" content="no&#105;ndex"></head>'),
    change('</h1>',' reader@example.invalid</h1>'),
    change('data-category="'+c.category+'"','data-category="business"'),
    change('>'+c.code+'<','>UNWITNESSED<'),
    change('</h1>',' <span hidden>unseen</span></h1>'),
    change('rel="canonical" href="'+c.url+'"','rel="canonical" href="'+alias+'"'),
    change('</head>','<link rel="canonical" href="'+c.url+'"></head>'),
    change('<section class="section_SGtX"','<p>'+'reader guidance with additional material. '.repeat(600)+'</p><section class="section_SGtX"')];
  for(const h of bad.slice(0,-1)){assert.equal(finalDraftSample(c.url,site,h),null);assert.equal(finalDraftSample(c.url,site,h,v3),null);}
  assert.equal(finalDraftSample(c.url,site,bad.at(-1)!,v3),null);
  // Same synthetic trailing nested-list injection rejected in every
  // family fixture, including the newly admitted actual color article.
  for(const injected of [
    '<ul><li class=""><strong>Extra</strong>: text<!-- -->\n<ul><li>Nested</li></ul>\n</li></ul>',
    '<ul><li class=""><strong>Extra</strong>: text<!-- -->\n<ul><li>Nested</li><li>Second</li></ul>\n</li><li class="">Other</li></ul>',
  ]){
    const altered=html.replace('<section class="section_SGtX"',injected+'<section class="section_SGtX"');
    assert.notEqual(altered,html);assert.equal(finalDraftSample(c.url,site,altered),null);assert.equal(finalDraftSample(c.url,site,altered,v3),null);
  }
  if(c.docId==='technology/General/ouyou-jouhou-gijutsusha-ap'||c.docId==='creative/shikisai-kentei'){
    const start=html.indexOf('<article>'),badReact=html.slice(0,start)+html.slice(start).replace('<!-- -->','<!-- replaced -->');
    assert.notEqual(badReact,html);assert.equal(finalDraftSample(c.url,site,badReact,v3),null);
  }
  console.log(c.id+' exact current public-source build: full DOM equality and strict negatives');
 }
}

// Neet's actual 12/28 Astro raw uses Q&#x26;A in the witnessed article;
// numeric decode happens once and only inside the exact generic reading body.
{
  const u='https://neet.antonbase.com/articles/jobless-today/',o='https://neet.antonbase.com';
  const text='Public reader guidance with specific examples. '.repeat(16);
  const fixture=(amp:string)=>'<!doctype html><html lang="ja"><head><link rel="canonical" href="'+u+'"></head><body><main id="main"><header class="article-header"><h1>Title</h1></header><div class="wrap article-page-grid"><article class="article-main"><div class="article-cover tint-red"><span class="article-cover-index">ASIDE / ROUTINE</span><span class="article-cover-symbol" aria-hidden="true">日</span></div><div class="prose"><h2>Public guide</h2><p>'+text+'Q'+amp+'A</p></div><section class="sources" aria-labelledby="sources-heading"><h2 id="sources-heading">References</h2><ul><li><a href="https://example.com">Official source</a></li></ul></section><div class="article-note">Check the original source.</div></article><aside class="article-sidebar"><p>Other pages</p></aside></div></main></body></html>';
  const prove=(h:string)=>finalDraftSample(u,o,h);
  const hex=prove(fixture('&#x26;')),named=prove(fixture('&amp;'));
  assert.ok(hex&&named);
  assert.equal(requiredPublicExtractorVersion(u),'neet-article-hex-amp-v1');
  assert.deepEqual(hex,named);
  assert.deepEqual(prove(fixture('&#X00026;')),named);
  assert.notEqual(prove(fixture('&amp;#x26;'))?.fullSha,hex.fullSha);
  assert.equal(prove(fixture('&#38;')),null);
  assert.equal(requiredPublicExtractorVersion(u.slice(0,-1)),undefined);
  assert.equal(requiredPublicExtractorVersion(o+'/articles/cost-of-being-jobless/'),undefined);
  const actual=fixture('&#x26;');
  for(const changed of [
    actual.replace(u,'https://example.com/articles/jobless-today/'),
    actual.replace('</head>','<link rel="canonical" href="'+u+'"></head>'),
    actual.replace('class="article-main"','class="article-unknown"'),
    actual.replace('class="prose"','class="prose" hidden'),
    actual.replace('<h2>Public guide','<aside>Reader note</aside><h2>Public guide'),
    actual.replace('<p>'+text,'<p title="x > y">'+text),
    actual.replace('</head>','<meta name="robots" content="noindex"></head>'),
    actual.replace('</head>','<meta name=robots content=noindex></head>'),
    actual.replace('</head>','<meta name="robots" content="no&#x69;ndex"></head>'),
    actual.replace('</head>','<meta name="ro&#98;ots" content="NONE"></head>'),
    actual.replace('</head>','<meta name="robots" content="index"><meta name="robots" content="follow,noindex"></head>'),
    actual.replace('</head>','<meta name="Googlebot" content="NOINDEX"></head>'),
    actual.replace('</head>','<meta content="follow;noindex" name="Robots"></head>'),
  ])assert.equal(prove(changed),null);
  const at='2026-12-28T00:00:00.000Z',now=Date.parse('2026-12-28T04:00:00Z'),key=canonicalKey(u);
  for(const valueRisk of [.12,.24]){
    const e=prepareEditorialQueueEvidence({
      status:'sampled',capturedAt:at,cursor:null,inventoryCount:1,attempted:1,scored:1,
      queue:[{url:u,observedAt:at,excerptSha:hex.excerptSha,valueRisk,claimRisk:.1}],
      visits:[{key,at,scoredAt:at,fullSha:hex.fullSha,excerptSha:hex.excerptSha,valueRisk,claimRisk:.1,scoreRubricVersion:CLEF_REPAIR_RUBRIC}]
    },new Set([key]),new Set(),undefined,{heldLookupComplete:true,releaseLookupComplete:true},true,canonicalKey);
    const prior=JSON.stringify(e);
    assert.deepEqual(readEditorialRepairRouting(e,canonicalKey,now).counts,{actionable:0,recheck:1,clefPassCurrent:0,held:0});
    assert.equal(JSON.stringify(e),prior);
  }
  console.log('Neet exact article canonical/hex amp witness: single-pass decode only, generic other sites untouched, unknown/hidden/quoted/noindex fail closed');
}

{
  // Reduced synthetic profile of the versioned Job World renderer. This is
  // structural evidence only, not a past score or publication receipt.
  const o='https://job.antonbase.com', u=o+'/jobs/air-traffic-controller';
  const template='<template data-dgst="BAILOUT_TO_CLIENT_SIDE_RENDERING"></template>';
  const profile='<!doctype html><html lang="ja"><head><link rel="canonical" href="'+u+'"></head><body class="min-h-screen"><main class="atlas-main mx-auto max-w-5xl px-4 py-8"><article class="occupation-sheet">'+
  '<script type="application/ld+json">{"@type":"Article"}</script>'+
  '<nav class="atlas-breadcrumb" aria-label="パンくずリスト"><a href="/">図鑑の地図</a><span>／</span><a href="/jobs">職業一覧</a><span>／</span><span>職業名</span></nav>'+
  '<header class="occupation-cover atlas-illustrated-cover"><div class="atlas-profile-heading"><span>FIELD RECORD / AIR TRAFFIC CONTROLLER</span><span>しごと図鑑の収録記録</span></div><div class="atlas-cover-art"><img alt="職業名の図鑑用イラスト・見出し画像"></div>'+
  '<div class="atlas-cover-copy"><div><span aria-hidden="true" class="text-5xl">✈</span><h1>職業名</h1></div><p>現職の概要と具体的な実務を調べる。</p><dl><dt>珍しさ</dt><dd>人数統計ではありません</dd></dl><p>別名: 対象職業の別名</p></div>'+
  '<nav class="atlas-profile-tabs" aria-label="この職業の内容"><a href="#occupation-story">仕事の内容 ↓</a><a href="#neighbors">隣にある仕事 ↓</a><a href="#occupation-facets">仕事の共通点 ↓</a><a href="#occupation-sources">参考資料 ↓</a></nav></header>'+
  '<aside class="edition-job-discovery" aria-label="仕事の比較"><div><h2>この仕事と、何が違う？</h2><p>「職業名」と「別の職業」を7つの視点で見比べられます。分類タグの共通点は、就業適性や転職の保証ではありません。</p></div><a href="/compare?a=air-traffic-controller&amp;b=another">比較室をひらく ↗</a></aside>'+
  '<aside class="mt-8 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-5"><h2 class="font-bold">この仕事を、ほかの仕事と比べる</h2><ul class="mt-2 space-y-2"><li><a href="/guides/airport-jobs" class="underline">空港で働く仕事の種類 ↗</a></li></ul></aside>'+
  '<div class="atlas-profile-story" id="occupation-story"><section><h2>知られていないこと</h2><p>この職業の判断は個々の現場で異なる。</p></section><section><h2>どんな仕事か</h2><div><h3>現場の判断</h3><p>'+('実際の担当者の仕事内容を具体的に理解するための本文。'.repeat(15))+'</p></div></section><section><h2>どうやってなるか</h2><p>雇用主の採用条件や公式案内を確認する。研修の内容もここに記す。</p></section></div>'+
  '<section class="mt-10 atlas-network-section" id="neighbors"><h2 class="text-xl font-bold">ここから辿れる仕事</h2><p class="mt-1 text-sm text-[var(--muted)]">タグの重なりから自動で導き出した、隣にある仕事。 方向が同じものは、同じ角度でつながっています。</p><div><div class="mt-4 flex flex-wrap gap-1.5"><button type="button">すべて</button></div><div class="-mx-4 sm:mx-0"><svg class="h-auto w-full ego-svg" aria-hidden="true" focusable="false"><text>別職業図</text></svg></div><p class="px-4 text-center text-xs text-[var(--muted)] sm:px-0">丸をおすと、その仕事が中心になります。 <span class="hidden sm:inline">線の上の言葉が、つながっている理由です。</span></p></div>'+template+
  '<ul class="mt-4 grid gap-3 sm:grid-cols-2 atlas-neighbors"><li><a href="/jobs/another?from=air-traffic-controller" class="atlas-neighbor"><div class="atlas-neighbor-thumb"><img alt=""></div><div class="atlas-neighbor-description"><div class="flex items-baseline gap-2"><span aria-hidden="true" class="text-xl">📚</span><span class="font-semibold">別職業名</span></div><p class="mt-1 text-sm text-[var(--muted)]">別職業概要</p><p class="mt-2 text-xs text-[var(--muted)]">関連する理由</p></div></a></li></ul></section>'+
  '<section class="mt-10 atlas-profile-facets" id="occupation-facets"><h2 class="text-xl font-bold">この仕事を作っている要素</h2><div class="mt-4 grid gap-4 sm:grid-cols-2"><div><h3 style="color:var(--facet-physical)">判断</h3><ul><li><a href="/tags/physical/test">具体的な属性</a></li></ul></div></div></section>'+
  '<section class="mt-10 text-sm text-[var(--muted)] atlas-profile-sources" id="occupation-sources"><h2 class="font-bold">参考にしたもの</h2><ul><li><a href="https://example.com/source">公式参考資料</a>（発行者）</li></ul><p class="mt-3">最終更新: 2026-12-16</p></section>'+
  '<section class="mt-10 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-5"><h2 class="text-sm font-bold text-[var(--accent)]">🎓 この仕事の資格・試験を調べる</h2><p>公式要件を確認できる。</p><a href="https://shikaku.antonbase.com/test">資格資料</a></section></article></main></body></html>';
  const prove=(html:string)=>finalDraftSample(u,o,html,'full-article-if-fits-v3');
  const full=prove(profile);assert.ok(full);
  assert.equal(requiredPublicExtractorVersion(u),'job-world-profile-v1');
  assert.equal(full.fullSha,full.excerptSha);
  for(const phrase of ['現場の判断','知られていないこと','どうやってなるか','人数統計ではありません','別名','空港で働く仕事の種類','具体的な属性','公式参考資料','発行者','最終更新','資格資料'])assert.ok(full.excerpt.includes(phrase),phrase);
  assert.doesNotMatch(full.excerpt,/別職業名|別職業概要|別職業図|ここから辿れる仕事|比較室をひらく|関連する理由/);
  assert.equal(prove(profile.replace('別職業概要','別職業の新しい要約'))?.fullSha,full.fullSha);
  assert.notEqual(prove(profile.replace('研修の内容もここに記す。','研修で学ぶべき事項を変更する。'))?.fullSha,full.fullSha);
  for(const html of [
    profile.replace('</head>','<meta name="Googlebot" content="no&#x69;ndex"></head>'),
    profile.replace('</head>','<link rel="canonical" href="'+u+'"></head>'),
    profile.replace(u,o+'/jobs/nail-artist'),
    profile.replace(template,template+template),
    profile.replace(template,'').replace('</header>','</header>'+template),
    profile.replace(template,template.replace('</template>','<p>未確認の事実</p></template>')),
    profile.replace('<p>現職の概要','<p hidden>現職の概要'),
    profile.replace('<main class=','<main hidden class='),
    profile.replace('<body class=','<body aria-hidden="true" class='),
    profile.replace('<html lang=','<html style="display:none" lang='),
    profile.replace('atlas-main mx-auto','unknown-main mx-auto'),
    profile.replace('<text>別職業図</text>','<foreignObject><p>未確認の事実</p></foreignObject>'),
    profile.replace('別職業概要</p>','別職業概要</p><p>未確認の事実</p>'),
    profile.replace('別職業概要</p>','別職業概要<em>未確認の事実</em></p>'),
    profile.replace('を7つの視点','を比較する新事実。を7つの視点'),
    profile.replace('</article>','<section><h2>新しい事実</h2></section></article>'),
    profile.replace('class="atlas-profile-story"','class="unknown-body"'),
    profile.replace('/guides/airport-jobs','/guides/unproven-guide'),
  ])assert.equal(prove(html),null);
  for(const url of [u+'/',u+'?from=test',u+'#neighbors',u.replace(o,'https://job-world.pages.dev'),o+'/guides/airport-jobs',o+'/jobs/not-in-exact-roster'])assert.equal(requiredPublicExtractorVersion(url),undefined);
  const at='2026-12-28T00:00:00.000Z',now=Date.parse('2026-12-28T04:00:00Z'),key=canonicalKey(u);
  for(const valueRisk of [.12,.24]){
    const e=prepareEditorialQueueEvidence({
      status:'sampled',capturedAt:at,cursor:null,inventoryCount:1,attempted:1,scored:1,
      queue:[{url:u,observedAt:at,excerptSha:full.excerptSha,valueRisk,claimRisk:.1}],
      visits:[{key,at,scoredAt:at,fullSha:full.fullSha,excerptSha:full.excerptSha,valueRisk,claimRisk:.1,scoreRubricVersion:CLEF_REPAIR_RUBRIC}]
    },new Set([key]),new Set(),undefined,{heldLookupComplete:true,releaseLookupComplete:true},true,canonicalKey);
    const prior=JSON.stringify(e);
    assert.deepEqual(readEditorialRepairRouting(e,canonicalKey,now).counts,{actionable:0,recheck:1,clefPassCurrent:0,held:0});
    assert.equal(JSON.stringify(e),prior);
  }
  console.log('Job World exact profile: current-job reading, navigation-only exclusion, optional guide, malformed or unknown proof fails closed');
}


// Kokeniwa JP/EN blog and JP fan detail actual font fallback is a single explicit head raw-text
// noscript, paired with its identical nonblocking stylesheet. Keep the
// existing font/no-JS behavior; only this exact public renderer witness can
// pass the canonical guard, not general noscript or an alias.
{
  for (const [o,path] of [
    ['https://ja.kokeniwa.net','/blog/onsen-with-tattoos/'],
    ['https://en.kokeniwa.net','/blog/eiken-pre1-vocabulary-study/'],
    ['https://ja.kokeniwa.net','/fans/ita-bag-inserts/']
  ]) {
    const u=o+path;
    const href='https://fonts.googleapis.com/css2?family=M+PLUS+Rounded+1c:wght@500;800&amp;display=swap';
    const link='<link rel="stylesheet" href="'+href+'">';
    const asyncLink='<link rel="stylesheet" href="'+href+'" media="print" onload="this.media=\'all\'">';
    const fallback='<noscript>'+link+'</noscript>';
    const body='<main><article>'+sample+'</article></main>';
    const make=(head:string=asyncLink+'\n'+fallback, url:string=u, content=body)=>
      '<!DOCTYPE html><html><head><meta charset="utf-8"><link rel="canonical" href="'+url+'">'+head+'</head><body>'+content+'</body></html>';
    const html=make(), normal=make(asyncLink);
    assert.equal(exactScopeCanonical(html,u),true);
    assert.equal(exactScopeCanonical(normal,u),true);
    assert.equal(signedPublicHtmlIdentity(html,u,null),true);
    assert.equal(exactScopeCanonical(html,u,()=>false),false);
    const v1=finalDraftSample(u,o,html), v3=finalDraftSample(u,o,html,'full-article-if-fits-v3');
    assert.ok(v1&&v3);assert.equal(v3.fullSha,v1.fullSha);assert.equal(v3.excerptSha,v3.fullSha);
    assert.deepEqual(v3,finalDraftSample(u,o,normal,'full-article-if-fits-v3'));
    for(const wrong of [
      'https://ja.kokeniwa.net.evil.invalid/blog/onsen-with-tattoos/',
      'https://en.kokeniwa.net.evil.invalid/blog/eiken-pre1-vocabulary-study/',
      'https://english-learner.pages.dev/blog/eiken-pre1-vocabulary-study/',
      'https://kokeniwa-japanese.pages.dev/blog/onsen-with-tattoos/',
      'https://ja.kokeniwa.net.evil.invalid/fans/ita-bag-inserts/',
      'https://en.kokeniwa.net/fans/ita-bag-inserts/',
      'https://kokeniwa-japanese.pages.dev/fans/ita-bag-inserts/',
      'https://ja.kokeniwa.net/fans/',
      'https://ja.kokeniwa.net/fans/nested/ita-bag-inserts/',
      'https://ja.kokeniwa.net/fans/Ita-bag-inserts/',
      'https://ja.kokeniwa.net/fans/ita-bag-inserts',
      'https://ja.kokeniwa.net/fans/ita-bag-inserts/?x=1',
      'https://ja.kokeniwa.net/fans/ita-bag-inserts/#top',
      o+'/reading/onsen-with-tattoos/',o+'/blog/nested/onsen-with-tattoos/',o+'/blog/Onsen-with-tattoos/',o+'/blog/onsen-with-tattoos',
      o+'/blog/onsen-with-tattoos/?x=1',o+'/blog/onsen-with-tattoos/#top'
    ])assert.equal(exactScopeCanonical(make(asyncLink+'\n'+fallback,wrong),wrong),false,wrong);
    const invalid=[
      make(fallback),make(asyncLink+'\n'+fallback+fallback),make(asyncLink+'\n'+fallback.replace('noscript>','noscript data-x="1">')),
      make(asyncLink+'\n'+fallback.replace('<noscript>','<NOSCRIPT>')),make(asyncLink+'\n'+fallback.replace(link,' '+link)),
      make(asyncLink+'\n'+fallback.replace(href,'https://other.invalid/font.css')),make(asyncLink+'\n'+fallback.replace('https:','http:')),
      make(asyncLink+'\n'+fallback.replace(href,'/static/font.css')),make(asyncLink+'\n'+fallback.replace('&amp;display=swap','&amp;display=block')),
      make(asyncLink.replace('media="print"','media="all"')+'\n'+fallback),
      make(asyncLink.replace(' onload="this.media=\'all\'"','')+'\n'+fallback),
      make(asyncLink.replace(href,'https://other.invalid/font.css')+'\n'+fallback),
      make(asyncLink+'\n'+asyncLink+'\n'+fallback),make(asyncLink+'<!-- gap -->'+fallback),
      make(asyncLink+'<meta name="x" content="y">'+fallback),
      make(asyncLink+'\n'+fallback.replace(link,link+'<link rel="canonical" href="'+u+'">')),
      make(asyncLink+'\n'+fallback.replace(link,link+'<base href="https://other.invalid/">')),
      make(asyncLink+'\n'+fallback.replace(link,link+'<meta http-equiv="refresh" content="0;url=https://other.invalid/">')),
      make(asyncLink+'\n'+fallback.replace(link,link+'<script>0</script>')),make(asyncLink+'\n'+fallback.replace(link,link+'<template></template>')),
      make(asyncLink+'\n'+fallback.replace(link,link+'<p>not a stylesheet</p>')),make(asyncLink+'\n'+fallback.replace(link,link+link)),
      make(asyncLink,u,body+fallback),make(asyncLink+'\n'+fallback,u,body+'<noscript>body</noscript>'),
      make(asyncLink+'\n'+fallback+'<base href="'+o+'/">'),make(asyncLink+'\n'+fallback+'<template></template>'),
      make(asyncLink+'\n'+fallback+'<meta http-equiv="refresh" content="0;url='+o+'/">'),
      make(asyncLink+'\n'+fallback+'<link rel="canonical" href="'+u+'">'),
      make(asyncLink+'\n'+fallback).replace('href="'+u+'"','href="'+o+'/blog/other/"'),
      make(asyncLink+'\n'+fallback).replace('</head>','</head><head></head>'),
      make(asyncLink+'\n'+fallback).replace('</noscript>','')
    ];
    for(const bad of invalid){
      assert.equal(exactScopeCanonical(bad,u),false,bad.slice(0,400));
      assert.equal(signedPublicHtmlIdentity(bad,u,null),false);
      assert.equal(finalDraftSample(u,o,bad,'full-article-if-fits-v3'),null);
    }
    const privateBody=make(asyncLink+'\n'+fallback,u,body.replace('</article>','<p>email: private@example.invalid</p></article>'));
    assert.equal(finalDraftSample(u,o,privateBody,'full-article-if-fits-v3'),null);
    const noindex=make(asyncLink+'\n'+fallback+'<meta name="robots" content="noindex">');
    assert.equal(signedPublicHtmlIdentity(noindex,u,null),false);
    assert.equal(finalDraftSample(u,o,noindex,'full-article-if-fits-v3'),null);
  }
  console.log('Kokeniwa JP/EN blogs and JP fan details exact head font fallback: full-body identity preserved; foreign, body/unknown noscript and prior canonical guards remain closed');
}

// Actual EN public translation exercises at current-main c355be28.
// The same fixed head font plus fixed direct-main no-JS display of the
// already present translation panel is not additional answer content.
{
 const o='https://en.kokeniwa.net', href='https://fonts.googleapis.com/css2?family=M+PLUS+Rounded+1c:wght@500;800&amp;display=swap';
 const font='<link rel="stylesheet" href="'+href+'" media="print" onload="this.media=\'all\'">\n<noscript><link rel="stylesheet" href="'+href+'"></noscript>';
 const scope="<p class=\"exercise-scope\">答え・全文訳は無料。詳しい解説は<a href=\"/books/\">書籍版</a>に収録しています。</p><noscript><p class=\"scope-note\">JavaScriptが無効のため、選択操作の代わりに答えを表示しています。</p><style>.quiz .answer-panel{display:block}.quiz .choices,.quiz [data-reveal]{display:none}</style></noscript>";
 const fixtures=[{"id":11,"body":"<article class=\"quiz\">\n  <div class=\"quiz-meta\"><a class=\"badge badge-cat\" href=\"/reading/category/ellipsis/\">省略・共通関係</a><span class=\"badge\">和訳</span></div>\n  <p class=\"sentence-en\" lang=\"en\">She has contributed more to this field than any of her critics ever will.</p>\n  \n  \n<p class=\"question-ja\">Q. 和訳してみてください。</p>\n<p><button type=\"button\" class=\"reveal-btn\" data-reveal=\"answer-11\">全文訳を表示</button></p>\n<div class=\"answer-panel\" id=\"answer-11\">\n<h2>全文訳</h2>\n<p>彼女はこの分野に、批判者の誰がこの先なしうるよりも大きな貢献を、すでにしてきた。</p>\n<div class=\"note-box\">\n<p>📘 この英文の<strong>詳しい解説</strong>は、Kindle版\n<a href=\"/books/#book-reading\">『英文解釈トレーニング200問』</a>に収録しています。</p>\n</div>\n</div>\n\n</article>","sha":"332fd86d4deb548c913880ed2d830d90aefe00faaeb802f07772e3b6e6f5fcc3"},{"id":115,"body":"<article class=\"quiz\">\n  <div class=\"quiz-meta\"><a class=\"badge badge-cat\" href=\"/reading/category/nominal-constructions/\">名詞構文・無生物主語</a><span class=\"badge\">和訳</span></div>\n  <p class=\"sentence-en\" lang=\"en\">His arrival put an end to the conversation, as he had known it would.</p>\n  \n  \n<p class=\"question-ja\">Q. 和訳してみてください。</p>\n<p><button type=\"button\" class=\"reveal-btn\" data-reveal=\"answer-115\">全文訳を表示</button></p>\n<div class=\"answer-panel\" id=\"answer-115\">\n<h2>全文訳</h2>\n<p>彼が到着すると、会話は終わった。そうなることを彼はわかっていたのだが。</p>\n<div class=\"note-box\">\n<p>📘 この英文の<strong>詳しい解説</strong>は、Kindle版\n<a href=\"/books/#book-reading\">『英文解釈トレーニング200問』</a>に収録しています。</p>\n</div>\n</div>\n\n</article>","sha":"cab9132d884c073c22025b43575b12767b6b95f2f2350ea4d3cbb0fcb5ab992f"}];
 for (const f of fixtures){
   const u=o+'/reading/'+f.id+'/', panel='answer-'+f.id;
   const make=(content=scope+f.body,url=u,head=font,outer='<body class="site-inner" data-section="reading"><main tabindex="-1" id="main" class="container">')=>
      '<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8"><link rel="canonical" href="'+url+'"><meta property="og:type" content="website">'+head+'</head>'+outer+content+'</main></body></html>';
   const html=make(), v1=finalDraftSample(u,o,html),v3=finalDraftSample(u,o,html,'full-article-if-fits-v3');
   assert.ok(v1&&v3);assert.equal(v1.fullSha,f.sha);assert.equal(v3.fullSha,f.sha);assert.equal(v3.excerptSha,f.sha);
   assert.equal(v3.excerpt,v1.excerpt);
   assert.equal(exactScopeCanonical(html,u),true);assert.equal(signedPublicHtmlIdentity(html,u,null),true);
   assert.equal(exactScopeCanonical(html,u,()=>false),false);
   const fallback=scope.slice(scope.indexOf('<noscript>'));
   for(const bad of [
     make(scope.replace('display:block','display:none')+f.body),
     make(scope.replace('全文訳は無料','全文訳を非表示')+f.body),
     make(scope.replace('scope-note','scope-note hidden')+f.body),
     make(scope.replace('<noscript>','<noscript hidden>')+f.body),
     make(fallback+scope+f.body),make(scope+f.body+fallback),
     make(scope+f.body.replace('id="'+panel+'"','id="answer-99"')),
     make(scope+f.body.replace('data-reveal="'+panel+'"','data-reveal="answer-99"')),
     make(scope+f.body.replace('<div class="answer-panel"','<div hidden class="answer-panel"')),
     make(scope+f.body.replace('<h2>全文訳</h2>','<h2>解説</h2>')),
     make(scope+f.body.replace(/<h2>全文訳<\/h2>\n<p>[^<]+<\/p>/,'<h2>全文訳</h2><p></p>')),
     make(scope+f.body.replace('class="quiz"','class="quiz" style="display:none"')),
     make(scope+f.body+'<div id="'+panel+'"></div>'),
     make(scope+f.body+'<div class="answer-panel">another hidden panel</div>'),
     make(scope+f.body,u,font,'<body class="site-inner" data-section="reading"><main hidden tabindex="-1" id="main" class="container">'),
     make(scope+f.body,u,font.replace('media="print"','media="all"')),
     make(scope+f.body,u,font+font),make(scope+f.body,u,font+'<base href="https://foreign.invalid/">'),
     make(scope+f.body,u,font+'<link rel="canonical" href="'+u+'">'),
     make(scope+f.body,u,font+'<template></template>')
   ]){
      assert.equal(exactScopeCanonical(bad,u),false,bad.slice(-900));
      assert.equal(signedPublicHtmlIdentity(bad,u,null),false);
      assert.equal(finalDraftSample(u,o,bad,'full-article-if-fits-v3'),null);
   }
   for(const foreign of ['https://ja.kokeniwa.net/reading/'+f.id+'/',o+'/reading/0'+f.id+'/',o+'/reading/'+f.id,o+'/reading/category/'+f.id+'/',o+'/reading/foo/',o+'/reading/'+f.id+'/?x=1','https://en.kokeniwa.net.evil.invalid/reading/'+f.id+'/']){
     assert.equal(exactScopeCanonical(make(scope+f.body,foreign),foreign),false,foreign);
   }
   const privateBody=make(scope+f.body.replace('<h2>全文訳</h2>\n<p>','<h2>全文訳</h2>\n<p>private@example.invalid '));
   assert.equal(finalDraftSample(u,o,privateBody,'full-article-if-fits-v3'),null);
   const noindex=make(scope+f.body,u,font+'<meta name="robots" content="noindex">');
   assert.equal(signedPublicHtmlIdentity(noindex,u,null),false);
   assert.equal(finalDraftSample(u,o,noindex,'full-article-if-fits-v3'),null);
 }
 console.log('Kokeniwa EN actual numeric translation exercises: V1/V3 full identity and exact no-JS answer display preserved, malformed/hidden/foreign/PII/noindex rejected');
}

// Actual EN English sentence structure quiz has an exact duplicate no-JS
// answer per question. This is not a general body noscript exemption.
{
  const o='https://en.kokeniwa.net', u=o+'/blog/english-sentence-structure/';
  const href='https://fonts.googleapis.com/css2?family=M+PLUS+Rounded+1c:wght@500;800&amp;display=swap';
  const font='<link rel="stylesheet" href="'+href+'" media="print" onload="this.media=\'all\'">\n<noscript><link rel="stylesheet" href="'+href+'"></noscript>';
  const quiz=(answer:string,reason:string,number=1)=>'<div class="quiz" data-quiz data-answer="1"><h3>問題 '+number+'</h3><p class="sentence-en" lang="en">The notes were missing.</p><p class="question-ja">主節の動詞を選ぶ。</p><ul class="choices"><li><button type="button" class="choice" data-index="0"><span class="marker">A</span><span class="label">other A</span></button></li><li><button type="button" class="choice" data-index="1"><span class="marker">B</span><span class="label">'+answer+'</span></button></li><li><button type="button" class="choice" data-index="2"><span class="marker">C</span><span class="label">other C</span></button></li></ul><p class="verdict" role="status"></p><div class="answer-panel"><p>正解　'+answer+'</p><p>'+reason+'</p></div><noscript><details><summary>解答と理由</summary><p>'+answer+'　'+reason+'</p></details></noscript></div>';
  const qs=[quiz('were','主節は The files were incomplete です。that the assistant copied は files を限定します。'),quiz('claim の内容','that 節は主張の内容を表します。',2),quiz('did publish','Only after の倒置と助動詞を確認します。',3),quiz('were','主節は The notes were missing です。',4)];
  const make=(body=qs.join(''),url=u,head=font)=>'<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8"><link rel="canonical" href="'+url+'">'+head+'</head><body class="site-inner" data-section="moss"><main tabindex="-1" id="main" class="container container-wide"><article class="topic-reading ke-article"><div class="ke-article-grid"><div class="article-body"><p>'+sample+'</p><section aria-labelledby="structure-practice"><h2 id="structure-practice">英文の構造を見分ける練習</h2><p>本文の例を使う。</p>'+body+'</section></div></div></article></main></body></html>';
  const html=make(), v1=finalDraftSample(u,o,html),v3=finalDraftSample(u,o,html,'full-article-if-fits-v3');
  assert.equal(exactScopeCanonical(html,u),true);
  assert.equal(signedPublicHtmlIdentity(html,u,null),true);
  assert.ok(v1&&v3);assert.equal(v3.fullSha,v1.fullSha);assert.equal(v3.excerptSha,v3.fullSha);
  // This counterfactual is a test of extractor parity, never a score or a
  // transformed production witness. The visible answers remain unchanged.
  const withoutBodyDuplicates=make(qs.join('').replace(/<noscript>[\s\S]*?<\/noscript>/g,''));
  assert.deepEqual(v1,finalDraftSample(u,o,withoutBodyDuplicates));
  assert.deepEqual(v3,finalDraftSample(u,o,withoutBodyDuplicates,'full-article-if-fits-v3'));
  assert.ok(v3.excerpt.includes('正解 were 主節は The files were incomplete です。')&&v3.excerpt.includes('正解 did publish Only after の倒置と助動詞を確認します。'));
  const newGenuine=make([quiz('were','新しい例文の読み方を説明します。'),...qs.slice(1)].join(''));
  assert.ok(finalDraftSample(u,o,newGenuine,'full-article-if-fits-v3'));
  const bad=[
    make(qs.join('').replace('<p>were　主節は','<p>was　主節は')),
    make(qs.join('').replace('<p>were　主節は','<p>secret@example.invalid　主節は')),
    make(qs.join('').replace('<p>were　主節は','<p><img src="/unsafe.png">were　主節は')),
    make(qs.join('').replace('<details>','<details open>')),
    make(qs.join('').replace('<div class="answer-panel">','<div class="answer-panel" hidden>')),
    make(qs.join('').replace('<div class="answer-panel">','<div class="answer-panel" aria-hidden="true">')),
    make(qs.join('').replace('正解　were','正解　<span>were</span>')),
    make(qs.join('').replace('<noscript>','<noscript data-extra="x">')),
    make(qs.join('').replace('</noscript></div>','</noscript><p>unexpected</p></div>')),
    make(qs.join('')+'<noscript><p>extra</p></noscript>'),
    make(qs.join('').repeat(3)),
    make(qs.join(''),u,font.replace('<noscript>','<noscript hidden>')),
    ...['hidden','aria-hidden="true"','inert','style="display:none"','style="visibility:hidden"'].flatMap(attr=>[
      html.replace('<html lang="ja">','<html lang="ja" '+attr+'>'),
      html.replace('<body class="site-inner" data-section="moss">','<body class="site-inner" data-section="moss" '+attr+'>'),
      html.replace('<main tabindex="-1"','<main '+attr+' tabindex="-1"'),
      html.replace('<h3>問題 1</h3>','<h3 '+attr+'>問題 1</h3>'),
      html.replace('<p class="sentence-en"','<p '+attr+' class="sentence-en"'),
      html.replace('<p class="question-ja"','<p '+attr+' class="question-ja"'),
      html.replace('<ul class="choices">','<ul class="choices" '+attr+'>'),
      html.replace('<li><button','<li '+attr+'><button'),
      html.replace('<button type="button"','<button '+attr+' type="button"'),
      html.replace('<span class="label">','<span class="label" '+attr+'>'),
      html.replace('<p class="verdict"','<p '+attr+' class="verdict"')
    ]),
    html.replace('data-answer="1"','data-answer="0"'),
    html.replace('<p class="verdict" role="status"></p>','<p class="verdict" role="status">unexpected</p>'),
    html.replace('<h3>問題 1</h3>','<h3><b>問題 1</b></h3>'),
    html.replace('class="article-body"','class="article-body" hidden'),
    html.replace('aria-labelledby="structure-practice"','aria-labelledby="different-practice"'),
    make(qs.join(''),u,font+'<link rel="canonical" href="'+u+'">'),
    make(qs.join(''),u,font+'<base href="https://other.invalid/">'),
    make(qs.join(''),u,font+'<meta http-equiv="refresh" content="0;url=https://other.invalid/">')
  ];
  for(const h of bad){assert.equal(exactScopeCanonical(h,u),false,h.slice(0,250));assert.equal(signedPublicHtmlIdentity(h,u,null),false);assert.equal(finalDraftSample(u,o,h,'full-article-if-fits-v3'),null);}
  for(const foreign of [o+'/blog/other/', 'https://ja.kokeniwa.net/blog/english-sentence-structure/', 'https://en.kokeniwa.net.evil.invalid/blog/english-sentence-structure/']){
    const h=make(qs.join(''),foreign);assert.equal(exactScopeCanonical(h,foreign),false);assert.equal(signedPublicHtmlIdentity(h,foreign,null),false);
  }
  const noindex=make(qs.join(''),u,font+'<meta name="robots" content="noindex">');
  assert.equal(signedPublicHtmlIdentity(noindex,u,null),false);assert.equal(finalDraftSample(u,o,noindex,'full-article-if-fits-v3'),null);
  // Mirrored content is ordinary scored text, so existing privacy rejection
  // must still reject it even with a structurally valid duplicate.
  const pii=make([quiz('were','Contact: private@example.invalid'),...qs.slice(1)].join(''));
  assert.equal(finalDraftSample(u,o,pii,'full-article-if-fits-v3'),null);
  console.log('Kokeniwa EN exact quiz no-JS duplicate: visible answers preserved, strict body/canonical/privacy negative cases');
}

// Actual JP public #100/#119 and normal main #123: same complete reader-visible
// quiz with fixed literal no-JS styling. No hidden alternative body is admitted.
{
 const o='https://ja.kokeniwa.net', href='https://fonts.googleapis.com/css2?family=M+PLUS+Rounded+1c:wght@500;800&amp;display=swap';
 const font='<link rel="stylesheet" href="'+href+'" media="print" onload="this.media=\'all\'">\n<noscript><link rel="stylesheet" href="'+href+'"></noscript>';
 const fixtures=JSON.parse(readFileSync(new URL('./fixtures/kokeniwa-ja-quiz-public.json',import.meta.url),'utf8')) as {id:number;sha:string;source:string;body:string}[];
 for(const f of fixtures){
   const u=o+'/quiz/'+f.id+'/', panel='answer-'+f.id;
   const make=(body=f.body,url=u,head=font,outer='<body class="site-inner" data-section="quiz"><main tabindex="-1" id="main" class="container">',root='<html lang="en">',og='<meta property="og:type" content="website">')=>
     '<!doctype html>'+root+'<head><link rel="canonical" href="'+url+'">'+og+head+'</head>'+outer+body+'</main></body></html>';
   const html=make(),a=finalDraftSample(u,o,html),b=finalDraftSample(u,o,html,'full-article-if-fits-v3');
   assert.ok(a&&b);assert.equal(a.fullSha,f.sha);assert.equal(b.fullSha,f.sha);assert.equal(b.excerptSha,f.sha);assert.equal(a.excerpt,b.excerpt);
   assert.equal(exactScopeCanonical(html,u),true);assert.equal(signedPublicHtmlIdentity(html,u,null),true);
   const invalid=[
      make(f.body,u,font,undefined,'<html lang="en" hidden>'),
      make(f.body,u,font,'<body hidden class="site-inner" data-section="quiz"><main tabindex="-1" id="main" class="container">'),
      make(f.body,u,font,'<body class="site-inner" data-section="quiz"><main inert tabindex="-1" id="main" class="container">'),
      make(f.body.replace('<article class="quiz"','<article aria-hidden="true" class="quiz"')),
      make(f.body.replace('<p class="question-ja"','<p style="display:none" class="question-ja"')),
      make(f.body.replace('<span class="label"','<span hidden class="label"')),
      make(f.body.replace('<details class="quiz-review"','<details hidden class="quiz-review"')),
      make(f.body.replace('<div class="answer-panel open"','<div hidden class="answer-panel open"')),
      make(f.body.replace('<h2>Translation</h2>','<h2 hidden>Translation</h2>')),
      make(f.body.replace('JavaScript is off, so','Unknown raw text. JavaScript is off, so')),
      make(f.body.replace('display:block','display:none')),
      make(f.body.replace('<noscript>','<noscript hidden>')),
      make(f.body+'<noscript>extra</noscript>'),
      make(f.body.replace(/data-answer="[0-3]"/,m=>'data-answer="'+((+m.match(/[0-3]/)![0]+1)%4)+'"')),
      make(f.body+'<div id="'+panel+'">duplicate</div>'),
      make(f.body+'<div class="answer-panel">hidden alternative</div>'),
      make(f.body,u,font+font),
      make(f.body,u,font+'<base href="https://wrong.invalid/">'),
      make(f.body,u,font,undefined,undefined,'<meta property="og:type" content="article">'),
      make(f.body,u,font+'<meta property="og:type" content="article">'),
      make(f.body,u,font+'<script type="application/ld+json">{"@type":"Article"}</script>'),
      make(f.body+'<p hidden>'+('Unrelated hidden headline text. '.repeat(20))+'</p>'),
      make(f.body+'<article><h1>'+('Unrelated alternative headline. '.repeat(20))+'</h1><p>Unrelated article</p></article>'),
      make(f.body,u,font,'<body class="site-inner" data-section="quiz"><main><h1>'+('Unrelated alternative headline. '.repeat(20))+'</h1></main><main tabindex="-1" id="main" class="container">'),
      make(f.body.replace('<nav class="breadcrumbs"','<nav hidden class="breadcrumbs"')),
      make(f.body.replace('<nav class="pager"','<nav aria-hidden="true" class="pager"')),
      make(f.body.replace('Back to all questions →','Unrelated longer prose')),
      make(f.body.replace('<h1>','<h1>'+('Long hidden shell text '.repeat(20)))),
   ];
   const articleOg='<meta property="og:type" content="article">';
   invalid.push(
     make(f.body,u,font,'<body class="site-inner" data-section="quiz"><main><article><h1>'+('Unrelated headline text. '.repeat(20))+'</h1><p>Other article</p></article></main><main tabindex="-1" id="main" class="container">',undefined,articleOg),
     make(f.body+'<p hidden>'+('Unrelated hidden shell text. '.repeat(20))+'</p>',u,font,undefined,undefined,articleOg));
   for(const bad of invalid){assert.notEqual(bad,html);assert.equal(exactScopeCanonical(bad,u),false);assert.equal(signedPublicHtmlIdentity(bad,u,null),false);assert.equal(finalDraftSample(u,o,bad,'full-article-if-fits-v3'),null);}
   for(const foreign of [o+'/quiz/0'+f.id+'/',o+'/quiz/'+f.id,o+'/quiz/category/'+f.id+'/',o+'/quiz/'+f.id+'/?x=1','https://en.kokeniwa.net/quiz/'+f.id+'/','https://ja.kokeniwa.net.evil.invalid/quiz/'+f.id+'/']){
     assert.equal(exactScopeCanonical(make(f.body,foreign),foreign),false,foreign);
   }
   const badLink=f.body.replace('href="/reading/'+f.id+'/"','href="/reading/999/"');if(badLink!==f.body)assert.equal(exactScopeCanonical(make(badLink),u),false);
   const hiddenPii=make(f.body.replace('<h2>Explanation</h2>','<h2>Explanation</h2>').replace(/(<h2>Explanation<\/h2>\s*<p>)/,'$1private@example.invalid '));
   assert.notEqual(hiddenPii,html);assert.equal(finalDraftSample(u,o,hiddenPii,'full-article-if-fits-v3'),null);
   const noindex=make(f.body,u,font+'<meta name="robots" content="noindex">');
   assert.equal(signedPublicHtmlIdentity(noindex,u,null),false);assert.equal(finalDraftSample(u,o,noindex,'full-article-if-fits-v3'),null);
 }
 console.log('Kokeniwa JP numeric grammar quiz: exact public and normal build body hashes preserved; no-JS style, visible choices, answer/identity and privacy/noindex strict regression');
}



// JA public translation exercises #1/#102/#105, exact default renderer
// article and main siblings. Admit only the existing literal no-JS display of
// the same answer; V1/current observation and V3 complete body are identical.
{
 const o='https://ja.kokeniwa.net',href='https://fonts.googleapis.com/css2?family=M+PLUS+Rounded+1c:wght@500;800&amp;display=swap';
 const font='<link rel="stylesheet" href="'+href+'" media="print" onload="this.media=\'all\'">\n<noscript><link rel="stylesheet" href="'+href+'"></noscript>';
 const fixtures=JSON.parse(readFileSync(new URL('./fixtures/kokeniwa-ja-reading-public.json',import.meta.url),'utf8')) as {id:number;sha:string;source:string;publicHtmlSHA256:string;body:string}[];
 for(const f of fixtures){
  const u=f.source,panel='answer-'+f.id,make=(body=f.body,url=u,head=font,root='<html lang="en">',outer='<body class="site-inner" data-section="reading"><main tabindex="-1" id="main" class="container">',og='<meta property="og:type" content="website">')=>
   '<!doctype html>'+root+'<head><link rel="canonical" href="'+url+'">'+og+head+'</head>'+outer+body+'</main></body></html>';
  const html=make(),a=finalDraftSample(u,o,html),b=finalDraftSample(u,o,html,'full-article-if-fits-v3');
  assert.ok(a&&b);assert.equal(a.fullSha,f.sha);assert.equal(b.fullSha,f.sha);assert.equal(b.excerptSha,f.sha);assert.equal(a.excerpt,b.excerpt);
  assert.equal(b.bodyExtractorVersion,null);assert.equal(exactScopeCanonical(html,u),true);assert.equal(signedPublicHtmlIdentity(html,u,null),true);
  // Original exercise and visible answer remain part of the complete body.
  assert.ok(b.excerpt.includes('Natural English')&&b.excerpt.includes('Translate this Japanese sentence into natural English.'));
  const invalid=[
   make(f.body,u,font,'<html lang="en" hidden>'),
   make(f.body,u,font,undefined,'<body class="site-inner" data-section="reading"><main hidden tabindex="-1" id="main" class="container">'),
   make(f.body.replace('<article class="quiz"','<article class="quiz" hidden')),
   make(f.body.replace('<p class="question-ja"','<p class="question-ja" style="display:none"')),
   make(f.body.replace('<div class="answer-panel"','<div class="answer-panel" aria-hidden="true"')),
   make(f.body.replace('<h2>Natural English</h2>','<h2 hidden>Natural English</h2>')),
   make(f.body.replace('<p lang="en">','<p lang="en"><script>unexpected()</script>')),
   make(f.body.replace('display:block','display:none')),
   make(f.body.replace('JavaScript is off, so','Unknown raw text. JavaScript is off, so')),
   make(f.body.replace('<noscript>','<noscript hidden>')),
   make(f.body+'<noscript>extra</noscript>'),
   make(f.body.replace('data-reveal="'+panel+'"','data-reveal="answer-999"')),
   make(f.body.replace('id="'+panel+'"','id="answer-999"')),
   make(f.body+'<div id="'+panel+'">duplicate</div>'),
   make(f.body+'<div class="answer-panel">duplicate</div>'),
   make(f.body.replace('No.'+f.id+'</span></h1>','No.999</span></h1>')),
   make(f.body.replace('href="/quiz/'+f.id+'/"','href="/quiz/999/"')),
   make(f.body.replace('class="exercise-scope"','class="exercise-scope" hidden')),
   make(f.body.replace('View Japanese Reading Training: 200 Questions','Unknown title')),
   make(f.body.replace('class="badge">Translation','class="badge">Multiple choice')),
   make(f.body+'<article><h1>Alternative content</h1><p>Other text.</p></article>'),
   make(f.body,u,font+font),make(f.body,u,font+'<base href="https://wrong.invalid/">'),
   make(f.body,u,font+'<link rel="canonical" href="'+u+'">'),
   make(f.body,u,font+'<meta http-equiv="refresh" content="0;url=https://wrong.invalid/">'),
   make(f.body,u,font+'<script type="application/ld+json">{"@type":"Article"}</script>'),
   make(f.body,u,font,undefined,undefined,'<meta property="og:type" content="article">'),
  ];
  for(const bad of invalid){assert.notEqual(bad,html);assert.equal(exactScopeCanonical(bad,u),false);assert.equal(signedPublicHtmlIdentity(bad,u,null),false);assert.equal(finalDraftSample(u,o,bad,'full-article-if-fits-v3'),null);}
  for(const foreign of [o+'/reading/0'+f.id+'/',o+'/reading/'+f.id,o+'/reading/category/'+f.id+'/',o+'/reading/'+f.id+'/?x=1','https://en.kokeniwa.net/reading/'+f.id+'/','https://ja.kokeniwa.net.evil.invalid/reading/'+f.id+'/']){
    assert.equal(exactScopeCanonical(make(f.body,foreign),foreign),false,foreign);
  }
  const pii=make(f.body.replace('<p lang="en">','<p lang="en">private@example.invalid '));
  assert.equal(finalDraftSample(u,o,pii,'full-article-if-fits-v3'),null);
  const noindex=make(f.body,u,font+'<meta name="robots" content="noindex">');
  assert.equal(signedPublicHtmlIdentity(noindex,u,null),false);
  assert.equal(finalDraftSample(u,o,noindex,'full-article-if-fits-v3'),null);
 }
 console.log('Kokeniwa JA actual numeric translation: complete V1/V3 identity preserved; exact fallback, hidden/foreign/PII/noindex rejected');
}

// Reduced from the actual #63 public Kokeniwa Japanese source (article
// markup is exact; unrelated site shell omitted). The historical grid/body
// SHA is not the official V3 SHA; both must stay distinct.
{
  const url="https://ja.kokeniwa.net/blog/japanese-counters/", origin=new URL(url).origin;
  const fixture="<!DOCTYPE html><html><head><meta charset=\"utf-8\"><link rel=\"canonical\" href=\"https://ja.kokeniwa.net/blog/japanese-counters/\"><link rel=\"stylesheet\" href=\"https://fonts.googleapis.com/css2?family=M+PLUS+Rounded+1c:wght@500;800&amp;display=swap\" media=\"print\" onload=\"this.media='all'\">\n<noscript><link rel=\"stylesheet\" href=\"https://fonts.googleapis.com/css2?family=M+PLUS+Rounded+1c:wght@500;800&amp;display=swap\"></noscript></head><body><main tabindex=\"-1\" id=\"main\" class=\"container container-wide\"><article class=\"topic-reading ke-article\">\n<header class=\"article-header\">\n<div class=\"post-head\"><a class=\"post-topic-link\" href=\"/blog/category/japanese-words/\"><span class=\"post-topic\">🈁 Japanese Words</span></a><span class=\"post-meta\"><time datetime=\"2026-08-20\">2026-08-20</time><span class=\"dot\" aria-hidden=\"true\">·</span>2 min read · Updated <time datetime=\"2026-12-30\">2026-12-30</time></span></div>\n<h1>Japanese Counters Made Manageable: 10 You Need for Real Life</h1>\n<p class=\"ke-dek\">Japanese counters feel irregular because they classify objects. Learn the ten counters you will hear in shops, restaurants, travel, and everyday conversation.</p>\n</header>\n<div class=\"ke-article-grid\">\n<nav class=\"ke-toc\" aria-label=\"On this page\"><details><summary>On this page</summary><ol><li class=\"ke-toc-level-2\"><a href=\"#section-415e9fcbce5b\">Match the counter to the object</a></li><li class=\"ke-toc-level-2\"><a href=\"#section-861e9fc7dfec\">Say one, two and three aloud</a></li><li class=\"ke-toc-level-2\"><a href=\"#section-3f69fb717a65\">Ask for a quantity</a></li><li class=\"ke-toc-level-2\"><a href=\"#section-a65b4c8bd22a\">Check your choices</a></li></ol></details></nav>\n<div class=\"article-body\">\n<p>When you order three coffees or buy two tickets, Japanese usually puts a counter after the number. A counter is called 助数詞 (josūshi). Choose it by what you are counting, then check how the number and counter sound together.</p>\n<h2 id=\"section-415e9fcbce5b\">Match the counter to the object</h2>\n<ul>\n<li>個 (ko) counts individual small items. Three eggs are 卵三個 (tamago san-ko).</li>\n<li>本 (hon) counts long objects such as pencils and umbrellas. Two umbrellas are 傘二本 (kasa ni-hon).</li>\n<li>枚 (mai) counts flat items such as tickets, sheets of paper and shirts. Three tickets are チケット三枚 (chiketto san-mai).</li>\n<li>冊 (satsu) counts bound books and notebooks. One book is 本一冊 (hon issatsu).</li>\n<li>台 (dai) counts vehicles and machines. Two bicycles are 自転車二台 (jitensha ni-dai).</li>\n<li>杯 (hai) counts servings in cups or glasses. Three cups of tea are お茶三杯 (ocha san-bai).</li>\n<li>人 (nin) counts people. One and two are 一人 (hitori) and 二人 (futari). Three is 三人 (san-nin).</li>\n<li>匹 (hiki) is often used for small animals. Two cats are 猫二匹 (neko ni-hiki).</li>\n<li>頭 (tō) is used for animals such as cattle and elephants. Animal counters can vary with the species and context.</li>\n<li>回 (kai) counts how many times something happens. Three visits are 三回 (san-kai).</li>\n</ul>\n<h2 id=\"section-861e9fc7dfec\">Say one, two and three aloud</h2>\n<p>本 changes from 一本 (ippon) to 二本 (ni-hon) to 三本 (san-bon). 匹 follows a similar pattern with 一匹 (ippiki), 二匹 (ni-hiki) and 三匹 (san-biki). 枚 stays regular in these examples with 一枚 (ichi-mai), 二枚 (ni-mai) and 三枚 (san-mai). Practise each group aloud before moving to a new counter.</p>\n<h2 id=\"section-3f69fb717a65\">Ask for a quantity</h2>\n<p>At a ticket desk, 何枚ですか (nan-mai desu ka) asks how many flat items. If you need two tickets, say チケットを二枚ください (chiketto o ni-mai kudasai). At a restaurant, 二人です (futari desu) tells the staff there are two people in your party.</p>\n<p>For some everyday items, the general series ひとつ, ふたつ, みっつ (hitotsu, futatsu, mittsu) can be useful. For example, you can ask for two cakes with ケーキを二つください. The つ series has its own readings through ten. For larger numbers, use the appropriate counter or another suitable counting expression.</p>\n<h2 id=\"section-a65b4c8bd22a\">Check your choices</h2>\n<p>You have one pencil, three books and two tickets. Say the quantities before reading the answers. The forms are 一本 (ippon), 三冊 (san-satsu) and 二枚 (ni-mai). If you chose 本 for the books, remember that 本 as a noun means “book,” while the counter 本 is used for long objects. Books take 冊.</p>\n<p>The Japan Foundation’s <a href=\"https://www.kyozai.jpf.go.jp/kyozai/material/BTS00021/ja/render.do\">counter grammar notes</a> explain word order and question forms. Its <a href=\"https://www.kyozai.jpf.go.jp/kyozai/material/BTS00010/ja/render.do\">counter chart</a> lists readings by number. Try the <a href=\"/quiz/category/counters/\">counter quizzes</a> to practise choosing forms.</p>\n<aside class=\"vocab-box\" aria-label=\"Vocabulary from this article\"><h2>Vocabulary from this article <span class=\"jp-sub\">この記事の単語</span></h2><ul class=\"vocab-list\"><li><ruby>助数詞<rt>じょすうし</rt></ruby> <span class=\"vocab-gloss\">— josūshi · counter word</span></li><li><ruby>個<rt>こ</rt></ruby> <span class=\"vocab-gloss\">— ko · small item counter</span></li><li><ruby>本<rt>ほん</rt></ruby> <span class=\"vocab-gloss\">— hon · long object counter</span></li><li><ruby>枚<rt>まい</rt></ruby> <span class=\"vocab-gloss\">— mai · flat item counter</span></li><li><ruby>匹<rt>ひき</rt></ruby> <span class=\"vocab-gloss\">— hiki · animal counter</span></li><li><ruby>台<rt>だい</rt></ruby> <span class=\"vocab-gloss\">— dai · machine or vehicle counter</span></li><li><ruby>冊<rt>さつ</rt></ruby> <span class=\"vocab-gloss\">— satsu · book counter</span></li></ul><p class=\"vocab-cta\">Every Japanese word above appears in the article with its reading and meaning — drill these and more with the <a href=\"/vocab/\">free JLPT flashcards →</a></p></aside>\n</div>\n</div>\n</article></main></body></html>";
  const old="9da4206010083759d13f120fce77f407b8a5e1c6a0dfad0f0475abb0f38572d5", official="1c54dd221f2ce882c3893d67f822140292d0563bea7e5f52747c201ec2eefbb2";
  assert.equal(legacyKokeniwaReadingBodySha(fixture,url),old);
  const v3=finalDraftSample(url,origin,fixture,'full-article-if-fits-v3');
  assert.ok(v3);assert.equal(v3.fullSha,official);assert.notEqual(old,official);
  const headerChanged=fixture.replace('Japanese counters feel irregular because they classify objects.','This new introduction changes the official reading scope.');
  assert.notEqual(headerChanged,fixture);assert.equal(legacyKokeniwaReadingBodySha(headerChanged,url),old);
  assert.notEqual(finalDraftSample(url,origin,headerChanged,'full-article-if-fits-v3')?.fullSha,official);
  const readingChanged=fixture.replace('When you order three coffees or buy two tickets','When you order four coffees or buy two tickets');
  assert.notEqual(readingChanged,fixture);assert.notEqual(legacyKokeniwaReadingBodySha(readingChanged,url),old);
  const invalid=[
    fixture.replace('class="ke-article-grid"','class="not-ke-article-grid"'),
    fixture.replace('</header>','</header><section>Unexpected additional reading</section>'),
    fixture.replace('<div class="article-body">','<div class="article-body"><div class="article-body"></div>'),
    fixture.replace('<div class="article-body">','<div class="article-body"><p hidden>unknown</p>'),
    fixture.replace('<div class="article-body">','<div class="article-body"><p style="display:none">unknown</p>'),
    fixture.replace('<div class="article-body">','<div class="article-body"><aside>unknown reading</aside>'),
    fixture.replace('<div class="article-body">','<div class="article-body"><nav>unknown reading</nav>'),
    fixture.replace('<div class="article-body">','<div class="article-body"><video>unknown</video>'),
    fixture.replace('<div class="article-body">','<div class="article-body"><span class="unknown">unknown</span>'),
    fixture.replace('<aside class="vocab-box"','<aside class="other"'),
    fixture.replace('<div class="ke-article-grid">','<div class="ke-article-grid"><p>unexpected grid content</p>'),
    fixture.replace('aria-label="On this page"','aria-label="Other"'),
    fixture.replace('</head>','<meta name="robots" content="noindex"></head>'),
    fixture.replace('</head>','<link rel="canonical" href="'+url+'"></head>'),
    fixture.replace('</head>','<base href="'+origin+'/"></head>'),
    fixture.replace('</body>','<noscript>body</noscript></body>'),
    fixture.replace('<article class="topic-reading ke-article">','<article class="topic-reading ke-article" hidden>')
  ];
  for(const h of invalid)assert.equal(legacyKokeniwaReadingBodySha(h,url),null);
  const wrong='https://en.kokeniwa.net/blog/japanese-counters/';
  assert.equal(legacyKokeniwaReadingBodySha(fixture.replace(url,wrong),wrong),null);
  const nonblog=origin+'/reading/japanese-counters/';
  assert.equal(legacyKokeniwaReadingBodySha(fixture.replace(url,nonblog),nonblog),null);
  console.log('Kokeniwa legacy article-body exact historical scope; distinct native V3 and strict ownership guards');
}

// Actual Kokeniwa JP badge-grid document, including the exact fixed calculator
// no-JS fallback. The V1 article body excludes form controls; the full V3
// path has the same reading body and preserves the actual user-facing form.
{
 const u='https://ja.kokeniwa.net/fans/ita-bag-sizes/',o=new URL(u).origin;
 const h=readFileSync(new URL('./fixtures/kokeniwa-ja-badge-grid-public.html',import.meta.url),'utf8');
 const v1=finalDraftSample(u,o,h),v3=finalDraftSample(u,o,h,'full-article-if-fits-v3');
 assert.ok(v1&&v3);assert.equal(v1.fullSha,'b6a3adb0ecdf184a1aa0c2f187933e5389906333f21c75772743c010b2a6e220');
 assert.equal(v1.excerptSha,'4b5db325df283685b0ff666f46035ee091be208413f73d38a31b58514ce71d56');
 assert.equal(v3.fullSha,v1.fullSha);assert.equal(v3.excerptSha,v3.fullSha);
 assert.equal(exactScopeCanonical(h,u),true);assert.equal(signedPublicHtmlIdentity(h,u,null),true);
 for(const bad of [
  h.replace('interactive calculator requires JavaScript.','interactive calculator needs JavaScript.'),
  h.replace('<form id="badge-grid"','<form id="unknown-grid"'),
  h.replace('<section id="calculator">','<section id="other">'),
  h.replace('<form id="badge-grid" class="fan-tool">','<form id="badge-grid" class="fan-tool" style="display:none">'),
  h.replace('</form>','</form><form></form>'),
  h.replace('</article>','</article><article>duplicate</article>'),
  h.replace('</noscript></form>','</noscript></form><noscript>unknown</noscript>'),
  h.replace('</head>','<link rel="canonical" href="'+u+'"></head>'),
 ]) {assert.notEqual(bad,h);assert.equal(exactScopeCanonical(bad,u),false);assert.equal(finalDraftSample(u,o,bad,'full-article-if-fits-v3'),null);}
 for(const wrong of [o+'/fans/ita-bag-inserts/',o+'/fans/other/',o+'/fans/ita-bag-sizes','https://en.kokeniwa.net/fans/ita-bag-sizes/','https://ja.kokeniwa.net.evil.invalid/fans/ita-bag-sizes/']){
 const foreign=h.replace(u,wrong);assert.equal(exactScopeCanonical(foreign,wrong),false);}
 const privateBody=h.replace('</section>','<p>private@example.invalid</p></section>');
 assert.equal(finalDraftSample(u,o,privateBody,'full-article-if-fits-v3'),null);
 const noindex=h.replace('</head>','<meta name="robots" content="noindex"></head>');
 assert.equal(signedPublicHtmlIdentity(noindex,u,null),false);assert.equal(finalDraftSample(u,o,noindex,'full-article-if-fits-v3'),null);
 console.log('Kokeniwa JP exact badge grid: native full body matches V1 identity, no-JS renderer preserved, strict reject cases');
}

// Real, losslessly captured public qualification page with standard Markdown
// numeric right alignment. This fixture is not a Clef receipt or authorization
// to rescore an already assessed article version.
{
 const f=JSON.parse(readFileSync(new URL('./fixtures/qualification-table-right-align-public-html.json',import.meta.url),'utf8'));
 const bytes=gunzipSync(Buffer.from(f.htmlGzipBase64,'base64')),html=bytes.toString('utf8'),site=new URL(f.url).origin;
 const sha=(x:string|Buffer)=>createHash('sha256').update(x).digest('hex');
 const v3='full-article-if-fits-v3' as const;
 assert.equal(bytes.length,f.rawBytes);assert.equal(sha(bytes),f.rawSha256);
 const walk=(n:any):any[]=>[n,...(n.childNodes??[]).flatMap(walk)],els=(n:any)=>(n.childNodes??[]).filter((x:any)=>x.tagName);
 const dom=parse(html),article=walk(dom).find(x=>x.tagName==='article'),parts=els(article),body=els(parts[2]);
 const text=(n:any):string=>n.nodeName==='#text'?n.value:(n.childNodes??[]).map(text).join(' ');
 const full=[parts[1],...body.slice(0,-1)].map(text).join(' ').replace(/\s+/g,' ').trim();
 const cells=walk(article).filter(n=>n.attrs?.some((a:any)=>a.name==='style'&&a.value==='text-align:right'));
 assert.deepEqual(cells.map(n=>n.tagName),['th','td','td','td']);
 assert.ok(cells.every(n=>n.parentNode?.tagName==='tr'));
 const sample=finalDraftSample(f.url,site,html,v3);
 assert.ok(sample);assert.equal(sample.excerpt,full);assert.equal(sample.fullSha,sha(full));assert.equal(sample.fullSha,f.expectedFullSha);
 assert.equal(sample.excerptSha,sample.fullSha);assert.equal(Buffer.byteLength(full),f.expectedFullBytes);
 assert.equal(sample.bodyExtractorVersion,'qualification-doc-body-v1');
 const scope={siteId:'wiki-shikaku-wiki',repository:'nomuonji/shikaku-wiki',canonicalUrl:f.url,bodyExtractorVersion:sample.bodyExtractorVersion!};
 assert.equal(signedOrdinaryRequest(scope,sample,v3)?.receiptContext.bodyExtractorVersion,'qualification-doc-body-v1');
 assert.equal(signedOrdinaryRequest({...scope,bodyExtractorVersion:null},sample,v3),null);
 assert.equal(signedOrdinaryRequest({...scope,bodyExtractorVersion:'wrong-v1'},sample,v3),null);
 assert.ok(!Object.hasOwn(finalDraftSample(f.url,site,html)!, 'bodyExtractorVersion'));
 // Styling is not a new reading version: identical full body and hash
 // even if the same cells are left at default alignment.
 const noAlign=html.replaceAll(' style="text-align:right"','');
 assert.notEqual(noAlign,html);
 assert.deepEqual(finalDraftSample(f.url,site,noAlign,v3),sample);
 const change=(from:string,to:string)=>{assert.ok(html.includes(from),from);return html.replace(from,to);};
 for(const bad of [
  change('style="text-align:right"','style="text-align:right;display:none"'),
  change('style="text-align:right"','style="text-align:left"'),
  change('style="text-align:right"','style="display:none"'),
  change('style="text-align:right"','style="text-align:right" onclick="alert(1)"'),
  change('<h1>','<h1 style="text-align:right">'),
  change('<th style="text-align:right">','<th style="text-align:right" hidden>'),
  change('</th>','<script>bad()</script></th>'),
  change('</th>',' reader@example.com</th>'),
  change('</head>','<meta name="robots" content="noindex"></head>'),
 ])assert.equal(finalDraftSample(f.url,site,bad,v3),null);
 const unknown=f.url.replace('/jitensha-gishi/','/unknown/');
 const foreign=f.url.replace(site,'https://foreign.invalid');
 for(const u of [unknown,foreign])assert.equal(finalDraftSample(u,new URL(u).origin,html.replaceAll(f.url,u),v3),null);
 console.log('Qualification normal Markdown right alignment: exact complete body identity, same-version equality and strict negative controls');
}

// Synthetic stand-ins for the actual two Annotated World collection
// structures deployed by site PR #87. The source links are test locators,
// not copied publication text. Only live exact semantics may suppress a send.
{
 const {actualAnnotatedCollection}=await import('../packages/commands/src/editorial-public-canonical.js');
 const site='https://the-annotated-world.pages.dev', person=site+'/people/test-person/',concept=site+'/concepts/test-concept/',reader=site+'/read/test-source/';
 const content='A long synthetic document teaser for the reader to decide what material they want to open. '.repeat(35);
 const label='Synthetic source';
 const schema=(u:string,link:string)=>({'@context':'https://schema.org','@type':'CollectionPage',url:u,name:'Synthetic index',mainEntity:{'@type':'ItemList',itemListElement:[{'@type':'ListItem',position:1,url:link,name:label}]}});
 const collection=(u:string,isConcept=false)=>{
   const link=reader+(isConcept?'#ch1-line-1':'');
   const html='<!doctype html><html lang="ja"><head><meta property="og:type" content="website"><link rel="canonical" href="'+u+'"></head><body><main id="main" class="page platform-page"><script type="application/ld+json">'+JSON.stringify(schema(u,link))+'</script><header class="browse-header aw-room-head"><h1>Index</h1><p>本文索引、事典ではありません。</p></header>'+(isConcept?'':'<section class="aw-editorial-sheet"><p class="aw-section-kicker">PERSONAL ARCHIVE / 収録資料</p></section>')+'<section class="browse-section"'+(isConcept?' id="concept-occurrences"':'')+'><div class="'+(isConcept?'occurrences':'document-grid')+'"><article class="'+(isConcept?'occurrence':'document-entry discovery-card')+'"><h3><a href="'+link+'">'+label+'</a></h3><p>'+content+'</p></article></div></section></main></body></html>';
   return html;
 };
 const ph=collection(person),ch=collection(concept,true);
 assert.equal(articleRoute(person),'unknown');assert.equal(articleRoute(concept),'unknown');
 assert.equal(actualAnnotatedCollection(ph,person),true);assert.equal(actualAnnotatedCollection(ch,concept),true);
 for(const [html,u] of [[ph,person],[ch,concept]])for(const policy of ['bounded-excerpt-v1','full-article-if-fits-v3'] as const) assert.equal(finalDraftSample(u,site,html,policy),null);
 const noProof=ph.replace(/<script type="application\/ld\+json">[^<]*<\/script>/,'');
 assert.equal(actualAnnotatedCollection(noProof,person),false);assert.ok(finalDraftSample(person,site,noProof,'full-article-if-fits-v3'));
 for(const modified of [
   ph.replace('content="website"','content="article"'),ph.replace(person,site+'/people/other/'),
   ph.replace('"position":1','"position":2'),ph.replace(reader+'">',site+'/read/missing/">'),
   ph.replace('document-grid','not-a-list'),ph.replace('事典ではありません。','独自記事です。'),
   ph.replace('</main>','<article><p>Another independent body.</p></article></main>'),
   ph.replace('</main>','<section><h2>Standalone editorial essay</h2><p>New independent article.</p></section></main>'),
   ph.replace('</head>','<meta name="robots" content="noindex"></head>'),
   ph.replace('</head>','<meta http-equiv="x-robots-tag" content="none"></head>'),
   ph.replace('<article class="document-entry','<article hidden class="document-entry'),

   ph.replace('"CollectionPage"','"Article"'),ph.replace('"ItemList"','"Thing"')
 ])assert.equal(actualAnnotatedCollection(modified,person),false);
 for(const u of [reader,person.slice(0,-1),person+'?x=1',person+'#x','https://the-annotated-world.pages.dev.evil.invalid/people/test-person/','https://books.antonbase.com/people/test-person/','https://reader@the-annotated-world.pages.dev/people/test-person/']){
   assert.equal(actualAnnotatedCollection(ph.replaceAll(person,u),u),false);
 }
 assert.ok(finalDraftSample(reader,site,ph.replaceAll(person,reader),'full-article-if-fits-v3'));

 const DAY=86400000,now=Date.now(),options={complete:true,queueRouting:{heldLookupComplete:true,releaseLookupComplete:true},reserveFullPolicyStorage:()=>true};
 function make(t:number,html:string,full:boolean,risk=.27,status=200){
  const posted:any[]=[];let fetched=0;
  const fetcher:typeof fetch=async(u,opts)=>{
    if(opts?.method==='POST'){
      const req=JSON.parse(String(opts.body));posted.push(req);
      return Response.json({mode:'advisory',advisoryOnly:true,model:'@cf/cloudflare/clef-flash',cached:false,inputTokens:1000,estimatedNeurons:3.455,check:'editorial_quality_check',rubricVersion:'reader-value-v3',primaryRisk:'valueRisk',results:req.excerpts.map(()=>({valueRisk:risk,claimRisk:.12})),...(req.samplePolicyVersion?{samplePolicyVersion:req.samplePolicyVersion}:{})});
    }
    fetched++;const res=new Response(html,{status,headers:{'content-type':'text/html'}});Object.defineProperty(res,'url',{value:String(u)});return res;
  };
  return {run:createEditorialTriage({freeOnly:'confirmed-free',tokenProvider:async()=> 'offline-mock',budgetDay:new Date(t).toISOString().slice(0,10),...(full?{ordinaryFullPolicy:true as const}:{})},fetcher,()=>new Date(t)),posted,get fetched(){return fetched;}};
 }
 const counts=(v:any,t:number)=>readEditorialRepairRouting(v,canonicalKey,t).counts;
 for(const full of [false,true])for(const risk of [.14,.28]){
   const old=make(now-31*DAY,noProof,full,risk),first=await old.run(site,[person],undefined,options);
   assert.equal(old.posted.length,1);assert.equal(first.queue.length,1);assert.equal(first.queue[0].valueRisk,risk);
   const observe=make(now,ph,full),current=await observe.run(site,[person],first,options);
   assert.equal(observe.posted.length,0);assert.equal(observe.fetched,1);assert.equal(current.scored,0);
   assert.deepEqual(current.queue,first.queue);
   const {annotatedCollection,routingObservation,...actualOld}=current.visits![0],{routingObservation:oldRoute,...oldReceipt}=first.visits![0];
   assert.deepEqual(actualOld,oldReceipt);assert.deepEqual(annotatedCollection,{url:person,observedAt:new Date(now).toISOString()});
   assert.deepEqual(counts(current,now),{actionable:0,recheck:0,clefPassCurrent:0,held:0});
   assert.equal(current.renderDiagnostics?.non_article_collection,1);assert.equal(current.excludedCount,1);
   const incomplete=structuredClone(current);incomplete.queueRouting!.heldLookupComplete=false;
   assert.deepEqual(counts(incomplete,now),{actionable:0,recheck:1,clefPassCurrent:0,held:0});
   const protectedCurrent=structuredClone(current);protectedCurrent.queueRouting!.heldInScope=1;protectedCurrent.queueRouting!.heldScoreKeys=[canonicalKey(person)];
   assert.deepEqual(counts(protectedCurrent,now),{actionable:0,recheck:0,clefPassCurrent:0,held:1});
   const duplicate=structuredClone(current);duplicate.visits!.push(duplicate.visits![0]);assert.equal(counts(duplicate,now)?.recheck,1);
   const invalidRelease=structuredClone(current);invalidRelease.visits![0].routingObservation!.lastKnownReleaseAt=now+1;assert.equal(counts(invalidRelease,now)?.recheck,1);
   const falseIdentity=structuredClone(current);falseIdentity.visits![0].annotatedCollection!.url=site+'/concepts/other/';
   const falseCounts=counts(falseIdentity,now);assert.ok(falseCounts&&(falseCounts.actionable+falseCounts.recheck+falseCounts.clefPassCurrent===1));

   const staleRun=make(now+DAY,ph,full),stale=await staleRun.run(site,[person],current,options);
   assert.equal(staleRun.fetched,0);assert.deepEqual(counts(stale,now+DAY),{actionable:0,recheck:1,clefPassCurrent:0,held:0});
   assert.deepEqual(stale.queue,first.queue);
   const unchanged=make(now+8*DAY,noProof,full),sameOld=await unchanged.run(site,[person],stale,options);
   assert.equal(unchanged.posted.length,0);assert.equal(counts(sameOld,now+8*DAY)?.recheck,1);assert.deepEqual(sameOld.queue,first.queue);
   const genuine='<!doctype html><html><head><meta property="og:type" content="article"><link rel="canonical" href="'+person+'"></head><body><main><article><h1>Genuinely changed editorial article</h1><p>'+('A distinct argument for a new reader decision with a checked illustration. '.repeat(40))+'</p></article></main></body></html>';
   const change=make(now+16*DAY,genuine,full,.13),newResult=await change.run(site,[person],sameOld,options);
   assert.equal(change.posted.length,1);assert.equal(newResult.scored,1);assert.equal(newResult.visits![0].annotatedCollection,undefined);assert.equal(counts(newResult,now+16*DAY)?.clefPassCurrent,1);
   const noRender=make(now+8*DAY,ph,full,.3,503),failed=await noRender.run(site,[person],stale,options);
   assert.equal(noRender.posted.length,0);assert.equal(counts(failed,now+8*DAY)?.recheck,1);assert.deepEqual(failed.queue,first.queue);
 }
 const fresh=make(now,ch,true),unscored=await fresh.run(site,[concept],undefined,options);
 assert.equal(fresh.posted.length,0);assert.deepEqual(counts(unscored,now),{actionable:0,recheck:0,clefPassCurrent:0,held:0});assert.equal(unscored.queue.length,0);
 const unknown=make(now+DAY,ch,true),notReobserved=await unknown.run(site,[concept],unscored,options);
 assert.equal(counts(notReobserved,now+DAY)?.recheck,1);
 console.log('Annotated collections: complete current listing proof only, zero native sends, raw old V1/V3 miss/pass retained, stale or failed observation rechecks, later genuinely changed article remains eligible');
}
