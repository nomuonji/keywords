import {readFileSync} from 'node:fs';
import {siteRegistryGet,siteRegistrySave} from '../packages/commands/src/remote-site-operations.js';
import {createBingWebmasterCollector} from '../packages/commands/src/bing-webmaster.js';
import {createBingDnsProofPublisher} from '../packages/commands/src/bing-dns-proof.js';
import {bingWebmasterApiKey,siteBingSitemapSubmit} from '../packages/commands/src/bing-sitemap-submission.js';
import {adminClient,googleAdminToken,provisionGa4} from './ga4-site-provision.mjs';

const req=JSON.parse(readFileSync('ops/site-analytics-onboarding.json','utf8'));
if(!/^[a-z0-9-]+$/.test(req.siteId)||!/^https:\/\/[a-z0-9-]+\.antonbase\.com$/.test(req.origin)||req.repository!=='nomuonji/'+req.siteId)throw Error('onboarding_target_invalid');
const site=await siteRegistryGet({id:req.siteId});
if(site.status!=='active'||site.repository!==req.repository||new URL(site.productionUrl).origin!==req.origin||site.searchConsoleProperty!=='sc-domain:antonbase.com')throw Error('onboarding_registry_mismatch');
let failed=false;
try{
 const reference=await siteRegistryGet({id:req.referenceSiteId});
 if(reference.status!=='active'||reference.searchConsoleProperty!==site.searchConsoleProperty||!/^\d+$/.test(reference.ga4PropertyId??''))throw Error('ga4_reference_invalid');
 const credentials=JSON.parse(process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON??'null');
 const token=await googleAdminToken(credentials);
 const result=await provisionGa4(adminClient(token),{origin:req.origin,displayName:req.displayName,referenceProperty:'properties/'+reference.ga4PropertyId,registeredPropertyId:site.ga4PropertyId});
 // Public measurement ID and numeric property ID only; tag deployment remains a separate verified step.
 console.log(JSON.stringify({event:'ga4_onboarding',siteId:site.id,status:'provisioned',...result}));
 const fresh=await siteRegistryGet({id:site.id});
 if(fresh.repository!==site.repository||fresh.productionUrl!==site.productionUrl||fresh.status!=='active'||(fresh.ga4PropertyId&&fresh.ga4PropertyId!==result.propertyId))throw Error('ga4_registry_changed');
 if(!fresh.ga4PropertyId)await siteRegistrySave({id:fresh.id,expectedRevision:fresh.revision,ga4PropertyId:result.propertyId});
}catch(e){failed=true;console.log(JSON.stringify({event:'ga4_onboarding',siteId:site.id,status:'failed',reason:/^ga4_[a-z0-9_]+$/.test(String((e as Error).message))?(e as Error).message:'ga4_onboarding_failed'}));}
try{
 const end=new Date(Date.now()-86400000).toISOString().slice(0,10);
 const start=new Date(Date.now()-28*86400000).toISOString().slice(0,10);
 const bing=await createBingWebmasterCollector(undefined,fetch,{enrollAntonbase:true,publishDnsProof:createBingDnsProofPublisher()})(site.productionUrl,{current28:{start,end},trailing90:{start:new Date(Date.now()-90*86400000).toISOString().slice(0,10),end}});
 const evidence={event:'bing_onboarding',siteId:site.id,status:bing.status,enrollment:'enrollment' in bing?bing.enrollment:null,dnsProof:'dnsProof' in bing?bing.dnsProof:null,reason:'reason' in bing?bing.reason:null};
 console.log(JSON.stringify(evidence));
 const key=bingWebmasterApiKey();
 if(key&&'property' in bing&&typeof bing.property==='string'&&new URL(bing.property).origin===req.origin){
   const result=await siteBingSitemapSubmit(site,{apiKey:key,userSites:[{url:bing.property,verified:true}]});
   console.log(JSON.stringify({event:'bing_sitemap_onboarding',siteId:site.id,status:result.status,submitted:result.submitted,failed:result.failed}));
   if(result.failed)failed=true;
 }else failed=true;
}catch{failed=true;console.log(JSON.stringify({event:'bing_onboarding',siteId:site.id,status:'failed',reason:'bing_onboarding_failed'}));}
if(failed)process.exitCode=1;
