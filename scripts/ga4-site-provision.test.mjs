import test from 'node:test';
import assert from 'node:assert/strict';
import {provisionGa4} from './ga4-site-provision.mjs';
const origin='https://hobbipedia.antonbase.com',displayName='HOBBIPEDIA',referenceProperty='properties/10',parent='accounts/1';
function fixture({foreign=false,duplicate=false,deny=false}={}){
 const props=[{name:referenceProperty,parent,displayName:'BUNGU'}],streams=new Map([[referenceProperty,[{type:'WEB_DATA_STREAM',webStreamData:{defaultUri:'https://bungu.antonbase.com'}}]]]);let enabled=true,posts=0;
 if(foreign||duplicate){props.push({name:'properties/20',parent,displayName});streams.set('properties/20',[{type:'WEB_DATA_STREAM',webStreamData:{defaultUri:foreign?'https://other.antonbase.com':origin}}]);}
 if(duplicate){props.push({name:'properties/21',parent,displayName});streams.set('properties/21',[]);}
 const call=async(method,path,body)=>{
   if(path==='v1beta/'+referenceProperty)return props[0];
   if(path==='v1beta/'+parent)return {name:parent};
   if(method==='GET'&&path.startsWith('v1beta/properties?'))return {properties:props};
   if(method==='GET'&&path.includes('/dataStreams?'))return {dataStreams:streams.get(path.split('/dataStreams?')[0].slice(7))??[]};
   if(method==='POST'&&path==='v1beta/properties'){if(deny)throw Error('ga4_admin_post_http_403');posts++;const p={...body,name:'properties/30'};props.push(p);return p;}
   if(method==='POST'&&path.endsWith('/dataStreams')){posts++;const p=path.slice(7).split('/dataStreams')[0];const s={...body,name:p+'/dataStreams/7',webStreamData:{...body.webStreamData,measurementId:'G-TEST123'}};streams.set(p,[s]);return s;}
   if(path.includes('/enhancedMeasurementSettings')){if(method==='PATCH')enabled=false;return {streamEnabled:enabled};}
   throw Error('unexpected '+method+' '+path);
 };return {call,posts:()=>posts};
}
const args={origin,displayName,referenceProperty};
test('creates once and reuses exact dedicated origin',async()=>{const f=fixture();const first=await provisionGa4(f.call,args);assert.equal(first.propertyId,'30');assert.equal(first.measurementId,'G-TEST123');assert.equal(f.posts(),2);assert.deepEqual(await provisionGa4(f.call,{...args,registeredPropertyId:'30'}),first);assert.equal(f.posts(),2);});
test('same display name with foreign origin must not be modified',async()=>{const f=fixture({foreign:true});await assert.rejects(provisionGa4(f.call,args),/foreign_stream/);assert.equal(f.posts(),0);});
test('ambiguous duplicate properties fail before creation',async()=>{const f=fixture({duplicate:true});await assert.rejects(provisionGa4(f.call,args),/duplicate_property_name/);assert.equal(f.posts(),0);});
test('permission failure is not retried or bypassed',async()=>{const f=fixture({deny:true});await assert.rejects(provisionGa4(f.call,args),/403/);assert.equal(f.posts(),0);});

test('named proto3 response with omitted false is accepted on readback',async()=>{const f=fixture();const call=async(method,path,body)=>{const result=await f.call(method,path,body);if(path.includes('/enhancedMeasurementSettings')&&result.streamEnabled===false)return {name:'properties/30/dataStreams/7/enhancedMeasurementSettings'};return result;};assert.equal((await provisionGa4(call,args)).enhancedMeasurement,false);assert.equal((await provisionGa4(call,{...args,registeredPropertyId:'30'})).propertyId,'30');assert.equal(f.posts(),2);});
test('unnamed or mismatched omitted boolean is rejected',async()=>{for(const invalid of [{},{name:'properties/999/dataStreams/7/enhancedMeasurementSettings'},{name:'properties/30/dataStreams/7/enhancedMeasurementSettings',streamEnabled:'false'}]){const f=fixture();const call=async(method,path,body)=>{if(path.includes('/enhancedMeasurementSettings'))return invalid;return f.call(method,path,body);};await assert.rejects(provisionGa4(call,args),/ga4_enhanced_settings_unverified/);}});
