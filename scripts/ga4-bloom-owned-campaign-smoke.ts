import assert from 'node:assert/strict';
import { ga4RunBloomOwnedCampaignReport } from '../packages/research/src/ga4.js';
const prior=globalThis.fetch;
process.env.GOOGLE_ANALYTICS_ACCESS_TOKEN='test-only';
process.env.GOOGLE_ANALYTICS_DATA_API_ENDPOINT='https://analyticsdata.googleapis.com/v1beta';
const input={propertyId:'516082943',startDate:'2026-11-12',endDate:'2026-12-09'};
const dimensions=['hostName','sessionManualSource','sessionManualMedium','sessionManualCampaignName','sessionManualAdContent'];
const row=(token:string,n:string)=>({dimensionValues:['bloom.antonbase.com','threads','social','owned_threads_uwaki_neko_xx',token].map(value=>({value})),metricValues:[{value:n}]});
const valid={dimensionHeaders:dimensions.map(name=>({name})),metricHeaders:[{name:'sessions'}],rowCount:2,rows:[row('kanna-owned-cta-261212.a1','3'),row('kanna-owned-cta-261212.b1','0')]};
let next:any=valid;
globalThis.fetch=async(url,init)=>{
  assert.equal(String(url),'https://analyticsdata.googleapis.com/v1beta/properties/516082943:runReport');
  const b=JSON.parse(String(init?.body));
  assert.deepEqual(b.dimensions,dimensions.map(name=>({name})));
  assert.deepEqual(b.metrics,[{name:'sessions'}]);
  assert.equal(b.limit,'7');
  assert.deepEqual(b.dimensionFilter.andGroup.expressions.slice(0,4).map((x:any)=>x.filter.stringFilter.value),['bloom.antonbase.com','threads','social','owned_threads_uwaki_neko_xx']);
  assert.equal(b.dimensionFilter.andGroup.expressions[4].filter.stringFilter.matchType,'FULL_REGEXP');
  assert.deepEqual(b.dateRanges,[{startDate:input.startDate,endDate:input.endDate}]);
  return new Response(JSON.stringify(next),{status:200});
};
try {
  let r=await ga4RunBloomOwnedCampaignReport(input);
  assert.equal(r.status,'complete');
  assert.equal(r.tokens.length,6);
  assert.equal(r.tokens.find(x=>x.token.endsWith('.a1'))?.sessions,3);
  assert.equal(r.tokens.find(x=>x.token.endsWith('.b1'))?.sessions,0);
  assert.equal(r.tokens.find(x=>x.token.endsWith('.a2'))?.sessions,null);
  next={rowCount:0,rows:[]};r=await ga4RunBloomOwnedCampaignReport(input);assert.equal(r.status,'no_rows');assert.ok(r.tokens.every(x=>x.sessions===null));
  for(const bad of [
    {...valid,metadata:{subjectToThresholding:true}},
    {...valid,metadata:{samplingMetadatas:[{}]}},
    {...valid,metadata:{dataLossFromOtherRow:true}},
    {...valid,rowCount:3},
    {...valid,rows:[valid.rows[0],valid.rows[0]]},
    {...valid,rows:[row('unknown','2'),valid.rows[1]]},
    {...valid,rows:[row('kanna-owned-cta-261212.a1',''),valid.rows[1]]},
    {...valid,rows:[{...valid.rows[0],dimensionValues:[{value:'wrong.example'},...valid.rows[0].dimensionValues.slice(1)]},valid.rows[1]]},
    {...valid,metricHeaders:[{name:'activeUsers'}]},
  ]){next=bad;r=await ga4RunBloomOwnedCampaignReport(input);assert.equal(r.status,'partial');assert.ok(r.tokens.every(x=>x.sessions===null));}
  globalThis.fetch=async()=>new Response('{}',{status:403});await assert.rejects(ga4RunBloomOwnedCampaignReport(input),/HTTP 403/);
  console.log('Bloom campaign observation: exact six tokens, explicit zero, unknown on partial/empty/denial.');
} finally {globalThis.fetch=prior;}
