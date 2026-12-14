import {createSign} from 'node:crypto';
const accountPattern=/^accounts\/\d+$/;
const propertyPattern=/^properties\/\d+$/;
const streamPattern=/^properties\/\d+\/dataStreams\/\d+$/;
const measurementPattern=/^G-[A-Z0-9]+$/;
function requireThat(ok,code){if(!ok)throw Error(code);}
export async function googleAdminToken(credentials,fetcher=fetch){
  requireThat(credentials?.client_email&&credentials?.private_key,'ga4_credentials_missing');
  const now=Math.floor(Date.now()/1000);
  const enc=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
  const unsigned=enc({alg:'RS256',typ:'JWT'})+'.'+enc({iss:credentials.client_email,scope:'https://www.googleapis.com/auth/analytics.edit',aud:'https://oauth2.googleapis.com/token',iat:now,exp:now+3600});
  const signature=createSign('RSA-SHA256').update(unsigned).sign(credentials.private_key,'base64url');
  const res=await fetcher('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion:unsigned+'.'+signature}),redirect:'error',signal:AbortSignal.timeout(20000)});
  requireThat(res.ok,'ga4_token_http_'+res.status);
  const json=await res.json();requireThat(typeof json.access_token==='string','ga4_token_missing');return json.access_token;
}
export function adminClient(token,fetcher=fetch){
  return async(method,path,body)=>{
    const res=await fetcher('https://analyticsadmin.googleapis.com/'+path,{method,headers:{authorization:'Bearer '+token,'content-type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:'error',signal:AbortSignal.timeout(20000)});
    requireThat(res.ok,'ga4_admin_'+method.toLowerCase()+'_http_'+res.status);
    return res.json();
  };
}
async function list(call,path,field,query={}){
  const rows=[];let cursor;
  for(let i=0;i<10;i++){
    const q=new URLSearchParams({...query,pageSize:'50',...(cursor?{pageToken:cursor}:{})});
    const r=await call('GET',path+'?'+q);
    requireThat(r&&(!r[field]||Array.isArray(r[field])),'ga4_invalid_list');
    rows.push(...(r[field]??[]));
    if(!r.nextPageToken){requireThat(rows.length<=150,'ga4_inventory_limit');return rows;}
    requireThat(r.nextPageToken!==cursor,'ga4_pagination_loop');cursor=r.nextPageToken;
  }
  throw Error('ga4_inventory_limit');
}
const originOf=s=>{try{return new URL(s).origin}catch{return null}};
export async function provisionGa4(call,{origin,displayName,referenceProperty,registeredPropertyId}){
  requireThat(/^https:\/\/[a-z0-9-]+\.antonbase\.com$/.test(origin)&&typeof displayName==='string'&&displayName.length>0&&displayName.length<=100,'ga4_invalid_target');
  requireThat(propertyPattern.test(referenceProperty),'ga4_invalid_reference');
  const ref=await call('GET','v1beta/'+referenceProperty);
  requireThat(ref.name===referenceProperty&&accountPattern.test(ref.parent),'ga4_reference_account_unverified');
  const account=await call('GET','v1beta/'+ref.parent);
  requireThat(account.name===ref.parent,'ga4_account_unverified');
  const properties=await list(call,'v1beta/properties','properties',{filter:'parent:'+ref.parent});
  requireThat(properties.some(p=>p.name===referenceProperty),'ga4_reference_not_listed');
  const names=properties.filter(p=>p.displayName?.trim().toLowerCase()===displayName.trim().toLowerCase());
  requireThat(names.length<=1,'ga4_duplicate_property_name');
  const inventory=[];
  for(const p of properties){
    requireThat(propertyPattern.test(p.name)&&p.parent===ref.parent,'ga4_invalid_property_inventory');
    const streams=await list(call,'v1beta/'+p.name+'/dataStreams','dataStreams');
    inventory.push({p,streams});
  }
  const exact=inventory.filter(({streams})=>streams.some(s=>s.type==='WEB_DATA_STREAM'&&originOf(s.webStreamData?.defaultUri)===origin));
  requireThat(exact.length<=1,'ga4_duplicate_origin');
  let target=exact[0]??inventory.find(x=>names[0]?.name===x.p.name);
  if(exact[0]&&names[0])requireThat(exact[0].p.name===names[0].name,'ga4_name_origin_conflict');
  if(registeredPropertyId)requireThat(target?.p.name==='properties/'+registeredPropertyId,'ga4_registry_conflict');
  if(!target){
    const p=await call('POST','v1beta/properties',{parent:ref.parent,displayName,timeZone:'Asia/Tokyo',currencyCode:'JPY'});
    requireThat(propertyPattern.test(p.name)&&p.parent===ref.parent,'ga4_create_property_unverified');target={p,streams:[]};
  }
  requireThat(target.p.name!==referenceProperty,'ga4_reference_is_target');
  requireThat(target.streams.length<=1,'ga4_not_dedicated_property');
  let stream=target.streams[0];
  if(stream)requireThat(stream.type==='WEB_DATA_STREAM'&&originOf(stream.webStreamData?.defaultUri)===origin,'ga4_foreign_stream');
  else stream=await call('POST','v1beta/'+target.p.name+'/dataStreams',{type:'WEB_DATA_STREAM',displayName,webStreamData:{defaultUri:origin}});
  requireThat(streamPattern.test(stream.name)&&stream.name.startsWith(target.p.name+'/dataStreams/')&&stream.type==='WEB_DATA_STREAM'&&originOf(stream.webStreamData?.defaultUri)===origin&&measurementPattern.test(stream.webStreamData?.measurementId),'ga4_stream_unverified');
  // Don't collect site search queries, form interactions, or history changes automatically.
  const settings='v1alpha/'+stream.name+'/enhancedMeasurementSettings';
  // Proto3 JSON omits default false for a non-presence boolean. A named
  // resource with an absent field therefore represents disabled measurement.
  const settingsName=stream.name+'/enhancedMeasurementSettings';
  const enabled=s=>{
    requireThat(s&&typeof s==='object'&&!Array.isArray(s)&&
      (s.name===undefined||s.name===settingsName)&&
      (typeof s.streamEnabled==='boolean'||(s.name===settingsName&&s.streamEnabled===undefined)),
      'ga4_enhanced_settings_unverified');
    return s.streamEnabled===true;
  };
  const current=await call('GET',settings);
  if(enabled(current)){
    await call('PATCH',settings+'?updateMask=streamEnabled',{name:settingsName,streamEnabled:false});
    const verified=await call('GET',settings);requireThat(!enabled(verified),'ga4_enhanced_settings_not_disabled');
  }
  return {propertyId:target.p.name.slice(11),measurementId:stream.webStreamData.measurementId,stream:stream.name,enhancedMeasurement:false};
}
