import { fetchSitemapUrls } from '@keywords/research/sitemap';
import { siteRegistryList, siteArticleList } from '../packages/commands/src/remote-site-operations.js';
import { firestore, field, value } from '../packages/db/src/firestore.js';
import { createEditorialTriage, createWorkflowTokenProvider, publicArticleUrl, type EditorialTriage } from '../packages/commands/src/editorial-public-triage.js';
import { createEditorialSourceScanner, type EditorialSourceScan } from '../packages/commands/src/editorial-source-scan.js';
// Existing daily measurement workflow, independent of GSC enrollment.
const triage=createEditorialTriage({tokenProvider:createWorkflowTokenProvider(),freeOnly:process.env.EDITORIAL_CF_FREE_ONLY});
const scanSource=createEditorialSourceScanner();
const seen=new Set<string>();let pageToken:string|undefined;
do {
  const page=await siteRegistryList({status:'active',limit:100,...(pageToken?{pageToken}:{})});
  for(const site of page.items){
    try{
      const origin=new URL(site.productionUrl).origin;
      const path='/seoPlanningDigests/'+site.id;
      let doc:any=null;
      try{doc=await firestore(path);}catch(e:any){if(Number(e?.status)!==404)throw e;}
      const previous=doc?.fields?.editorialTriage?value(doc.fields.editorialTriage) as EditorialTriage:undefined;
      const previousSource=doc?.fields?.editorialSourceScan?value(doc.fields.editorialSourceScan) as EditorialSourceScan:undefined;
      let urls:string[]=[],complete=false,inventoryReason:string|undefined;
      if(!publicArticleUrl(origin+'/editorial-check',origin))inventoryReason='unsupported_public_origin';
      else{
        try{
          let inventory;
          try{inventory=await fetchSitemapUrls({sitemapUrl:origin+'/sitemap.xml',targetOrigin:origin,discover:true});}
          catch{inventory=await fetchSitemapUrls({sitemapUrl:origin+'/sitemap-index.xml',targetOrigin:origin});}
          urls=inventory.urls;complete=inventory.complete;
        }catch{
          // Only actually registered published canonical URLs; never invent routes.
          inventoryReason='sitemap_unavailable';
          try{const articles=await siteArticleList({siteId:site.id,status:'published',limit:100});urls=articles.items.flatMap(a=>typeof a.canonicalUrl==='string'?[a.canonicalUrl]:[]);}
          catch{/* record unavailable inventory */}
        }
      }
      let result:EditorialTriage;
      if(urls.length)result=await triage(origin,urls,previous);
      else result={status:'partial',capturedAt:new Date().toISOString(),cursor:previous?.cursor??null,inventoryCount:0,attempted:0,scored:0,queue:[],reason:inventoryReason??'empty_public_inventory'};
      // Incomplete inventory never silently erases previous observations.
      if(!complete&&previous){const old=new Map(previous.queue.map(q=>[q.url,q]));for(const q of result.queue)old.set(q.url,q);result.queue=[...old.values()].filter(q=>Date.now()-Date.parse(q.observedAt)<14*86400000).sort((a,b)=>Math.max(b.valueRisk,b.claimRisk)-Math.max(a.valueRisk,a.claimRisk)).slice(0,24);}
      if(!complete&&result.status==='sampled')result.status='partial';
      if(inventoryReason&&!result.reason)result.reason=inventoryReason;
      // Non-GSC sites and sites with no usable rendered inventory also receive
      // the existing read-only local Git source rotation; no raw Git text is sent.
      const source=(!site.searchConsoleProperty||!urls.length)?await scanSource(String(site.repository??''),previousSource):undefined;
      const patch=doc?{editorialTriage:result,...(source?{editorialSourceScan:source}:{})}:{siteId:site.id,repository:site.repository??'',productionUrl:site.productionUrl,generatedAt:result.capturedAt,measurementUnavailable:true,inventoryCount:null,selectedCount:0,pages:[],statuses:{},editorialTriage:result,...(source?{editorialSourceScan:source}:{})};
      const mask=Object.keys(patch).map(k=>'updateMask.fieldPaths='+encodeURIComponent(k)).join('&');
      const precondition=doc?.updateTime?'&currentDocument.updateTime='+encodeURIComponent(doc.updateTime):'&currentDocument.exists=false';
      await firestore(path+'?'+mask+precondition,{method:'PATCH',body:JSON.stringify({fields:Object.fromEntries(Object.entries(patch).map(([k,v])=>[k,field(v)]))})});
      console.log(JSON.stringify({event:'editorial_triage',siteId:site.id,status:result.status,inventory:result.inventoryCount,attempted:result.attempted,scored:result.scored,queued:result.queue.length,reason:result.reason??null,sourceFallback:source?.status??null}));
    }catch{console.log(JSON.stringify({event:'editorial_triage',siteId:site.id,status:'failed',reason:'inventory_or_persistence_unavailable'}));}
  }
  pageToken=page.nextPageToken??undefined;
  if(pageToken&&seen.has(pageToken))throw Error('repeated_site_registry_page');
  if(pageToken)seen.add(pageToken);
}while(pageToken&&seen.size<100);
if(pageToken)throw Error('site_registry_page_limit');
