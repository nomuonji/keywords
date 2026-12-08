import { fetchSitemapUrls } from '@keywords/research/sitemap';
import { siteRegistryList } from '../packages/commands/src/remote-site-operations.js';
import { firestore, field, value } from '../packages/db/src/firestore.js';
import { createEditorialTriage, publicArticleUrl, type EditorialTriage } from '../packages/commands/src/editorial-public-triage.js';
// Existing daily measurement workflow, independent of GSC enrollment.
const triage=createEditorialTriage({account:process.env.EDITORIAL_CF_ACCOUNT_ID,token:process.env.EDITORIAL_CF_AI_TOKEN,freeOnly:process.env.EDITORIAL_CF_FREE_ONLY});
const seen=new Set<string>();let pageToken:string|undefined;
do {
  const page=await siteRegistryList({status:'active',limit:100,...(pageToken?{pageToken}:{})});
  for(const site of page.items){
    try{
      const origin=new URL(site.productionUrl).origin;
      // Apply the same known public host guard before any sitemap request.
      if(!publicArticleUrl(origin+'/editorial-check',origin)){console.log(JSON.stringify({event:'editorial_triage',siteId:site.id,status:'skipped',reason:'unsupported_public_origin'}));continue;}
      const path='/seoPlanningDigests/'+site.id;
      let doc:any=null;
      try{doc=await firestore(path);}catch(e:any){if(Number(e?.status)!==404)throw e;}
      const previous=doc?.fields?.editorialTriage?value(doc.fields.editorialTriage) as EditorialTriage:undefined;
      let inventory;
      try{inventory=await fetchSitemapUrls({sitemapUrl:origin+'/sitemap.xml',targetOrigin:origin,discover:true});}
      catch{inventory=await fetchSitemapUrls({sitemapUrl:origin+'/sitemap-index.xml',targetOrigin:origin});}
      const result=await triage(origin,inventory.urls,previous);
      // A partial sitemap must not silently erase previously found candidates.
      if(!inventory.complete&&previous){const old=new Map(previous.queue.map(q=>[q.url,q]));for(const q of result.queue)old.set(q.url,q);result.queue=[...old.values()].filter(q=>Date.now()-Date.parse(q.observedAt)<14*86400000).sort((a,b)=>Math.max(b.valueRisk,b.claimRisk)-Math.max(a.valueRisk,a.claimRisk)).slice(0,24);}
      const patch=doc?{editorialTriage:result}:{siteId:site.id,repository:site.repository??'',productionUrl:site.productionUrl,generatedAt:result.capturedAt,measurementUnavailable:true,inventoryCount:null,selectedCount:0,pages:[],statuses:{},editorialTriage:result};
      const mask=Object.keys(patch).map(k=>'updateMask.fieldPaths='+encodeURIComponent(k)).join('&');
      const precondition=doc?.updateTime?'&currentDocument.updateTime='+encodeURIComponent(doc.updateTime):'&currentDocument.exists=false';
      await firestore(path+'?'+mask+precondition,{method:'PATCH',body:JSON.stringify({fields:Object.fromEntries(Object.entries(patch).map(([k,v])=>[k,field(v)]))})});
      console.log(JSON.stringify({event:'editorial_triage',siteId:site.id,status:result.status,inventory:result.inventoryCount,attempted:result.attempted,scored:result.scored,queued:result.queue.length,reason:result.reason??null}));
    }catch{console.log(JSON.stringify({event:'editorial_triage',siteId:site.id,status:'failed',reason:'inventory_or_persistence_unavailable'}));}
  }
  pageToken=page.nextPageToken??undefined;
  if(pageToken&&seen.has(pageToken))throw Error('repeated_site_registry_page');
  if(pageToken)seen.add(pageToken);
}while(pageToken&&seen.size<100);
if(pageToken)throw Error('site_registry_page_limit');
