import { fetchSitemapUrls } from '@keywords/research/sitemap';
import { siteRegistryList, siteArticleList, seoTaskList } from '../packages/commands/src/remote-site-operations.js';
import type { SiteRecord } from '../packages/db/src/site-operations-schema.js';
import { firestore, field, value } from '../packages/db/src/firestore.js';
import { createEditorialTriage, createWorkflowTokenProvider, publicArticleUrl, canonicalKey, rotateSites, type EditorialTriage, type EditorialFeedback } from '../packages/commands/src/editorial-public-triage.js';
import { createEditorialSourceScanner, type EditorialSourceScan } from '../packages/commands/src/editorial-source-scan.js';
// Existing daily measurement workflow, independent of GSC enrollment.
const triage=createEditorialTriage({tokenProvider:createWorkflowTokenProvider(),freeOnly:process.env.EDITORIAL_CF_FREE_ONLY});
const scanSource=createEditorialSourceScanner();
const seen=new Set<string>();let pageToken:string|undefined;
const sites:SiteRecord[]=[];
do{
  const page=await siteRegistryList({status:'active',limit:100,...(pageToken?{pageToken}:{})});
  sites.push(...page.items);pageToken=page.nextPageToken??undefined;
  if(pageToken&&seen.has(pageToken))throw Error('repeated_site_registry_page');
  if(pageToken)seen.add(pageToken);
}while(pageToken&&seen.size<100);
if(pageToken)throw Error('site_registry_page_limit');
const blocked=new Map<string,Set<string>>();
const readyBySite=new Map<string,number>();
let taskLookup='complete';
// Read the existing active queue once for the entire portfolio, not per page/site.
for(const status of ['proposed','ready','issued','in_progress'] as const){
  try{
    const r=await seoTaskList({status,limit:100});
    if(r.items.length===100)taskLookup='partial';
    for(const t of r.items){if(status==='ready'||status==='issued')readyBySite.set(t.siteId,(readyBySite.get(t.siteId)??0)+1);const set=blocked.get(t.siteId)??new Set<string>();for(const u of t.targetUrls){const key=canonicalKey(u);if(key)set.add(key);}blocked.set(t.siteId,set);}
  }catch{taskLookup='partial';}
}
console.log(JSON.stringify({event:'editorial_triage_plan',activeSites:sites.length,taskLookup}));
for(const site of rotateSites(sites,Math.floor(Date.now()/86400000))){
    try{
      const origin=new URL(site.productionUrl).origin;
      const path='/seoPlanningDigests/'+site.id;
      let doc:any=null;
      try{doc=await firestore(path);}catch(e:any){if(Number(e?.status)!==404)throw e;}
      const previous=doc?.fields?.editorialTriage?value(doc.fields.editorialTriage) as EditorialTriage:undefined;
      const feedback=doc?.fields?.editorialReviewFeedback?value(doc.fields.editorialReviewFeedback) as EditorialFeedback[]:[];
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
      result=await triage(origin,urls,previous,{blockedKeys:blocked.get(site.id),complete,feedback,ready:readyBySite.get(site.id)??0});
      if(!urls.length){result.status='partial';result.reason=inventoryReason??'empty_public_inventory';}
      if(!complete&&result.status==='sampled')result.status='partial';
      if(inventoryReason&&!result.reason)result.reason=inventoryReason;
      // Non-GSC sites and sites with no usable rendered inventory also receive
      // the existing read-only local Git source rotation; no raw Git text is sent.
      const source=(!site.searchConsoleProperty||!urls.length)?await scanSource(String(site.repository??''),previousSource):undefined;
      const patch=doc?{editorialTriage:result,...(source?{editorialSourceScan:source}:{})}:{siteId:site.id,repository:site.repository??'',productionUrl:site.productionUrl,generatedAt:result.capturedAt,measurementUnavailable:true,inventoryCount:null,selectedCount:0,pages:[],statuses:{},editorialTriage:result,...(source?{editorialSourceScan:source}:{})};
      const mask=Object.keys(patch).map(k=>'updateMask.fieldPaths='+encodeURIComponent(k)).join('&');
      const precondition=doc?.updateTime?'&currentDocument.updateTime='+encodeURIComponent(doc.updateTime):'&currentDocument.exists=false';
      await firestore(path+'?'+mask+precondition,{method:'PATCH',body:JSON.stringify({fields:Object.fromEntries(Object.entries(patch).map(([k,v])=>[k,field(v)]))})});
      console.log(JSON.stringify({event:'editorial_triage',siteId:site.id,status:result.status,inventory:result.inventoryCount,eligible:result.eligibleCount,excluded:result.excludedCount,taskSuppressed:result.taskSuppressed,feedbackSuppressed:result.feedbackSuppressed,deferred:result.deferred,attempted:result.attempted,scored:result.scored,reused:result.reused,inputTokens:result.inputTokens,estimatedNeurons:result.estimatedNeurons,queued:result.queue.length,reason:result.reason??null,sourceFallback:source?.status??null}));
    }catch{console.log(JSON.stringify({event:'editorial_triage',siteId:site.id,status:'failed',reason:'inventory_or_persistence_unavailable'}));}
}
