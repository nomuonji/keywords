import {strict as assert} from 'node:assert';
import {CLEF_SAMPLE_POLICY_V1,CLEF_SAMPLE_POLICY_V2,knownSamplePolicy,v2ExcerptFromNormalizedBody,readerValueV3ExpandedBytes,packReaderValueV3} from '../packages/commands/src/editorial-sample-policy.js';
assert.equal(knownSamplePolicy(undefined),CLEF_SAMPLE_POLICY_V1);
assert.equal(knownSamplePolicy(CLEF_SAMPLE_POLICY_V2),CLEF_SAMPLE_POLICY_V2);
for(const v of [null,'',false,{},'future-unknown'])assert.equal(knownSamplePolicy(v),null);
for(const t of ['日'.repeat(1800),'a'.repeat(1800),'😀'.repeat(1800),('"\\').repeat(900),'A\u2028B'.replace(/\s+/g,' '),'A\u2029B'.replace(/\s+/g,' ')]){
  assert.equal(v2ExcerptFromNormalizedBody(t),t);
}
assert.equal(v2ExcerptFromNormalizedBody('A\u2028B'),null,'caller must normalize Unicode whitespace first');
assert.equal(v2ExcerptFromNormalizedBody('日'.repeat(200)+String.fromCharCode(0xd800)),null);
const long='甲'.repeat(650)+'乙'.repeat(650)+'丙'.repeat(650);
const clipped=v2ExcerptFromNormalizedBody(long)!;
assert.equal(Array.from(clipped).length,1766);
assert.equal(clipped.split(' … ').length,3);
assert.equal(clipped,'甲'.repeat(650)+' … '+'乙'.repeat(560)+' … '+'丙'.repeat(550));
assert.equal(readerValueV3ExpandedBytes(['😀'.repeat(1800)]),8471);
assert.equal(readerValueV3ExpandedBytes([('"\\').repeat(900)]),4871);
assert.equal(readerValueV3ExpandedBytes(['A\u2028B']),1276,'JSON UTF8 leaves U+2028 literal');
assert.equal(readerValueV3ExpandedBytes(['A\u2029B']),1276);
assert.equal(readerValueV3ExpandedBytes(['x'.repeat(1801)]),null);
assert.equal(readerValueV3ExpandedBytes(['x','x','x','x','x']),null);
assert.equal(readerValueV3ExpandedBytes(new Array<string>(1)),null);
assert.equal(readerValueV3ExpandedBytes(['x',undefined] as unknown as string[]),null);
assert.equal(readerValueV3ExpandedBytes(['x'+String.fromCharCode(0xd800)]),null);
const groups=(x:string[])=>packReaderValueV3(x.map((excerpt,i)=>({excerpt,i})))!;
const jp=['日','木','水','火'].map(c=>c.repeat(1800));
assert.deepEqual(groups(jp).map(g=>g.length),[2,2]);
assert.deepEqual(groups(jp).flat().map(g=>g.excerpt),jp);
assert.deepEqual(groups(['a','b','c','d'].map(c=>c.repeat(1800))).map(g=>g.length),[4]);
for(const [n,want] of [[253,[4]],[254,[4]],[255,[3,1]]] as const){
  const x=['x'.repeat(1800),'日'.repeat(1800),'a'.repeat(1800),'b'.repeat(1800-n)+'é'.repeat(n)];
  assert.equal(readerValueV3ExpandedBytes(x),15746+n);
  assert.deepEqual(groups(x).map(g=>g.length),want);
  assert.deepEqual(groups(x).flat().map(g=>g.excerpt),x);
}
assert.equal(packReaderValueV3([{excerpt:'x'.repeat(1801)}]),null);
assert.equal(packReaderValueV3(new Array<{excerpt:string}>(1)),null);
console.log('sample-policy pure regression PASS');
