import assert from 'node:assert/strict';
import {ga4RunAffiliateClickReport} from '../packages/research/src/ga4.js';
const prior = globalThis.fetch;
process.env.GOOGLE_ANALYTICS_ACCESS_TOKEN='test-only';
process.env.GOOGLE_ANALYTICS_DATA_API_ENDPOINT='https://analyticsdata.googleapis.com/v1beta';
const response={dimensionHeaders:[{name:'eventName'},{name:'hostName'}],metricHeaders:[{name:'eventCount'}],rowCount:1,rows:[{dimensionValues:[{value:'affiliate_product_click'},{value:'consult.antonbase.com'}],metricValues:[{value:'7'}]}]};
const input={propertyId:'123',startDate:'2026-11-01',endDate:'2026-11-28'};
let next:any=response;
globalThis.fetch=async(url,init)=>{
  assert.equal(String(url),'https://analyticsdata.googleapis.com/v1beta/properties/123:runReport');
  const body=JSON.parse(String(init?.body));
  assert.deepEqual(body.metrics,[{name:'eventCount'}]);
  assert.deepEqual(body.dateRanges,[{startDate:input.startDate,endDate:input.endDate}]);
  assert.deepEqual(body.dimensionFilter.andGroup.expressions.map((x:any)=>[x.filter.fieldName,x.filter.stringFilter.value]),[['eventName','affiliate_product_click'],['hostName','consult.antonbase.com']]);
  assert.equal(body.limit,'2');
  return new Response(JSON.stringify(next),{status:200});
};
try {
  let r=await ga4RunAffiliateClickReport(input);assert.equal(r.status,'complete');assert.equal(r.eventCount,7);
  next={...response,rows:[{...response.rows[0],metricValues:[{value:'0'}]}]};r=await ga4RunAffiliateClickReport(input);assert.equal(r.eventCount,0);
  next={rowCount:0,rows:[]};r=await ga4RunAffiliateClickReport(input);assert.equal(r.status,'no_rows');assert.equal(r.eventCount,null);
  for(const metadata of [{subjectToThresholding:true},{dataLossFromOtherRow:true},{samplingMetadatas:[{}]},{dataTruncationReasons:[{}]},{schemaRestrictionResponse:{activeMetricRestrictions:[{}]}}]){
    next={...response,metadata};r=await ga4RunAffiliateClickReport(input);assert.equal(r.status,'partial');assert.equal(r.eventCount,null);
  }
  for(const n of ['',null,'NaN','-1','1.5','9007199254740992']){
    next={...response,rows:[{...response.rows[0],metricValues:[{value:n}]}]};r=await ga4RunAffiliateClickReport(input);assert.equal(r.status,'partial');assert.equal(r.eventCount,null);
  }
  next={...response,rowCount:2};r=await ga4RunAffiliateClickReport(input);assert.equal(r.status,'partial');assert.equal(r.eventCount,null);
  next={...response,rows:[{...response.rows[0],dimensionValues:[{value:'affiliate_product_click'},{value:'wrong.example'}]}]};r=await ga4RunAffiliateClickReport(input);assert.equal(r.status,'partial');assert.equal(r.eventCount,null);
  globalThis.fetch=async()=>new Response('{}',{status:403});await assert.rejects(ga4RunAffiliateClickReport(input),/HTTP 403/);
  console.log('Affiliate event observation: exact host/event scope, explicit counts, unknown on incomplete/empty/malformed and HTTP denial.');
} finally {globalThis.fetch=prior;}
