import assert from 'node:assert/strict';
import { createBingWebmasterCollector } from '../packages/commands/src/bing-webmaster.js';

const periods = { current7: {start:'2026-11-28',end:'2026-12-04'}, previous7:{start:'2026-11-21',end:'2026-11-27'}, current28:{start:'2026-11-07',end:'2026-12-04'}, previous28:{start:'2026-10-10',end:'2026-11-06'}, trailing90:{start:'2026-09-06',end:'2026-12-04'} };
const url='https://example.test/';
const key='fixture-secret-not-real';
const calls:string[]=[];
const row=(Date:string, Clicks:number, Impressions:number, extra:object={})=>({Date,Clicks,Impressions,...extra});
const dates=Array.from({length:7},(_,i)=>new Date(Date.parse('2026-11-28')+i*86400000).toISOString().slice(0,10));
const dateWithOffset='/Date('+Date.parse('2026-11-28T00:00:00-08:00')+'-0800)/';
const mock:typeof fetch=async input=>{
  const u=new URL(String(input)); const method=u.pathname.split('/').pop()!;
  calls.push(method);
  assert.equal(u.origin,'https://ssl.bing.com');
  assert.equal(u.searchParams.get('apikey'),key);
  if(method!=='GetUserSites') assert.equal(u.searchParams.get('siteUrl'),url);
  const responses:Record<string,unknown[]>={
    GetUserSites:[{Url:url,IsVerified:true,AuthenticationCode:'must-not-leak'},{Url:'https://unverified.test/',IsVerified:false},{Url:'https://example.test/partial/',IsVerified:true}],
    GetRankAndTrafficStats:[...dates.map((d,i)=>row(i===0?dateWithOffset:d,2,20)),row('2026-11-27',4,40),row('2026-12-05',900,900)],
    GetQueryStats:[row('2026-11-13',3,10,{Query:'alpha',AvgImpressionPosition:2}),row('2026-11-20',2,20,{Query:'alpha',AvgImpressionPosition:5}),row('2026-12-05',999,999,{Query:'future',AvgImpressionPosition:1})],
    GetPageStats:[row('2026-11-20',1,10,{Query:url+'article/',AvgImpressionPosition:4})],
    GetCrawlStats:[{Date:'2026-12-04',InIndex:31,CrawledPages:7,CrawlErrors:1,BlockedByRobotsTxt:0}]
  };
  return Response.json({d:responses[method]});
};
const collect=createBingWebmasterCollector(key,mock);
const result:any=await collect(url,periods);
assert.equal(result.status,'succeeded');
assert.equal(result.crawl.data.latest.inIndex,31);
assert.deepEqual(result.rank.data.windows.current7.metrics,{clicks:14,impressions:140,ctr:.1});
assert.equal(result.rank.data.windows.current7.status,'complete');
assert.equal(result.rank.data.windows.previous7.status,'partial');
assert.equal(result.rank.data.windows.previous28.status,'no_rows');
assert.equal(result.rank.data.windows.previous28.metrics,null);
assert.equal(result.rank.data.daily.length,8);
assert.equal(result.rank.data.scope,'all_verticals_including_chat');
assert.deepEqual(result.queries.data.bucketDates,['2026-11-13','2026-11-20']);
assert.equal(result.queries.data.rows[0].averagePosition,4);
assert.equal(result.queries.data.rows[0].clicks,5);
assert.equal(result.queries.data.rows.length,1);
assert.equal(result.pages.data.rows[0].page,url+'article/');
assert.doesNotMatch(JSON.stringify(result),/fixture-secret|must-not-leak/);
assert.equal((await collect('https://unverified.test/',periods)).status,'skipped');
assert.equal((await collect('https://example.test/other/',periods)).status,'skipped');
assert.deepEqual(calls,['GetUserSites','GetRankAndTrafficStats','GetQueryStats','GetPageStats','GetCrawlStats']);
assert.equal((await createBingWebmasterCollector('',async()=>{throw Error('unexpected request')})(url,periods)).status,'skipped');

const failure:any=await createBingWebmasterCollector(key,async(input)=>{
  const method=new URL(String(input)).pathname.split('/').pop();
  if(method==='GetQueryStats')throw Error('sensitive '+key);
  if(method==='GetRankAndTrafficStats')return Response.json({d:[row('2026-12-04',1,5),row('2026-12-04',1,5)]});
  return mock(input);
})(url,periods);
assert.equal(failure.status,'partial');
assert.equal(failure.rank.reason,'duplicate_bing_day');
assert.equal(failure.queries.reason,'bing_network_error');
assert.doesNotMatch(JSON.stringify(failure),/fixture-secret/);
const bad:any=await createBingWebmasterCollector(key,async()=>Response.json({error:key}))(url,periods);
assert.equal(bad.status,'failed');
assert.equal(bad.reason,'bing_invalid_response');
assert.doesNotMatch(JSON.stringify(bad),/fixture-secret/);
console.log('Bing Webmaster smoke passed: exact verified property, date coverage, weekly buckets, weighted rank, partial failures, redaction');

const child='https://job.antonbase.com/';
let registered=false, verified=false;
const writes:string[]=[];
const enrollmentFetch:typeof fetch=async(input,init)=>{
  const method=new URL(String(input)).pathname.split('/').pop();
  if(method==='GetUserSites')return Response.json({d:[{Url:'https://antonbase.com/',IsVerified:true},...(registered?[{Url:child,IsVerified:verified,DnsVerificationCode:'private-proof'}]:[])]});
  if(method==='AddSite'||method==='VerifySite'){
    assert.equal(init?.method,'POST'); assert.deepEqual(JSON.parse(String(init?.body)),{siteUrl:child});
    writes.push(method); if(method==='AddSite')registered=true; else verified=true;
    return Response.json({d:method==='AddSite'?null:true});
  }
  assert.equal(new URL(String(input)).searchParams.get('siteUrl'),child);
  return Response.json({d:[]});
};
const enroll=createBingWebmasterCollector(key,enrollmentFetch,{enrollAntonbase:true});
assert.equal((await enroll('https://antonbase.com.evil.test/',periods)).status,'skipped');
assert.equal(writes.length,0);
const enrolled:any=await enroll(child,periods);
assert.equal(enrolled.enrollment,'verified_now');
assert.equal(enrolled.property,child);
assert.equal(enrolled.crawl.data.latest,null);
assert.deepEqual(writes,['AddSite','VerifySite']);
assert.doesNotMatch(JSON.stringify(enrolled),/private-proof/);
await enroll(child,periods);
assert.equal(writes.length,2,'verified property must not be added again');
