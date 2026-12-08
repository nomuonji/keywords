import { createHash } from 'node:crypto';
// Public rendered pages only. Never read or transmit unpublished Git source,
// authenticated pages, user data, credentials, or site analytics.
export type ReviewCandidate={url:string;observedAt:string;excerptSha:string;valueRisk:number;claimRisk:number};
type Visit={key:string;at:string;fullSha?:string;excerptSha?:string;valueRisk?:number;claimRisk?:number;scoredAt?:string;unavailable?:boolean};
export type EditorialTriage={status:'sampled'|'partial'|'skipped'|'failed';capturedAt:string;cursor:string|null;inventoryCount:number;attempted:number;scored:number;queue:ReviewCandidate[];reason?:string;visits?:Visit[];eligibleCount?:number;excludedCount?:number;taskSuppressed?:number;reused?:number;deferred?:number;inputTokens?:number;estimatedNeurons?:number;batchLimit?:number;feedbackSuppressed?:number;routeCursors?:{article:string|null;unknown:string|null}};

export type EditorialFeedback={key:string;fullSha:string;excerptSha:string;outcome:'no_material_defect'|'deferred'|'task_created';reviewedAt:string;sourceSha?:string;sourcePath?:string;reason:string;taskId?:string};
export const MAX_EDITORIAL_FEEDBACK=64;
const DAY=86400000;
export function currentFeedback(records:EditorialFeedback[],now:number):EditorialFeedback[]{
  return records.filter(r=>Number.isFinite(Date.parse(r.reviewedAt))&&Date.parse(r.reviewedAt)<=now&&now-Date.parse(r.reviewedAt)<30*DAY)
    .sort((a,b)=>b.reviewedAt.localeCompare(a.reviewedAt)).slice(0,MAX_EDITORIAL_FEEDBACK);
}
export function feedbackSuppresses(r:EditorialFeedback|undefined,fullSha:string|undefined,now:number){
  if(!r||!fullSha||r.fullSha!==fullSha||r.outcome==='task_created')return false;
  const age=now-Date.parse(r.reviewedAt);
  return age>=0&&age<(r.outcome==='no_material_defect'?21:3)*DAY;
}
export function visibleEditorialQueue(triage:EditorialTriage,records:EditorialFeedback[],now:number){
  const feedback=new Map(currentFeedback(records,now).map(r=>[r.key,r]));
  const visits=new Map((triage.visits??[]).map(v=>[v.key,v]));
  return triage.queue.filter(q=>{
    const key=canonicalKey(q.url),v=visits.get(key),r=feedback.get(key);
    return !v||v.excerptSha!==q.excerptSha||!feedbackSuppresses(r,v.fullSha,now);
  });
}
export function buildFeedback(triage:EditorialTriage,records:EditorialFeedback[],args:{url:string;excerptSha:string;fullSha:string;outcome:EditorialFeedback['outcome'];sourceSha?:string;sourcePath?:string;reason:string;taskId?:string},now:number){
  const key=canonicalKey(args.url),q=triage.queue.find(q=>canonicalKey(q.url)===key&&q.excerptSha===args.excerptSha);
  const v=triage.visits?.find(v=>v.key===key);
  if(!q||!v||v.fullSha!==args.fullSha||v.excerptSha!==q.excerptSha||v.at!==q.observedAt||v.unavailable)throw Error('Editorial candidate observation is stale or not versioned; refresh the digest');
  const record:EditorialFeedback={key,fullSha:args.fullSha,excerptSha:args.excerptSha,outcome:args.outcome,reviewedAt:new Date(now).toISOString(),reason:args.reason,...(args.sourceSha?{sourceSha:args.sourceSha}:{}),...(args.sourcePath?{sourcePath:args.sourcePath}:{}),...(args.taskId?{taskId:args.taskId}:{})};
  return [record,...currentFeedback(records,now).filter(r=>r.key!==key)].slice(0,MAX_EDITORIAL_FEEDBACK);
}
export function adaptiveScanLimit(n:number,backlog:number,feedback:EditorialFeedback[],ready:number){
  const base=scanLimit(n);
  if(backlog>=24)return 4;
  if(backlog>=16)return Math.max(4,Math.floor(base/2/4)*4);
  const resolved=feedback.filter(r=>r.outcome!=='deferred'),confirmed=resolved.filter(r=>r.outcome==='task_created').length;
  // A small directional signal, not a calibrated precision estimate. Keep a
  // floor for every site and avoid feeding sites already waiting for repair.
  if(backlog<8&&ready===0&&resolved.length>=5&&confirmed>=3&&confirmed/resolved.length>=.6)return Math.min(20,base+4);
  return base;
}

const PORTAL='https://my-portal-agent.netlify.app/internal/editorial-triage';
export const EDITORIAL_AUDIENCE='my-portal:editorial-triage:v1';
const MAX_PAGES=4, MAX_QUEUE=24, MAX_VISITS=256, MAX_EXCERPT=1800, MAX_RESPONSE_BYTES=500_000;
const MAX_REQUESTS=64, MAX_INPUT_BYTES=500_000;
type Config={freeOnly?:string;tokenProvider?:()=>Promise<string>};
export function createWorkflowTokenProvider(fetcher:typeof fetch=fetch,env=process.env,clock=()=>Date.now()) {
  let cached='',until=0;
  return async()=>{
    if(cached&&clock()<until)return cached;
    const raw=env.ACTIONS_ID_TOKEN_REQUEST_URL,credential=env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
    if(!raw||!credential)throw Error('oidc_unavailable');
    const url=new URL(raw);
    if(url.protocol!=='https:'||!url.hostname.endsWith('.actions.githubusercontent.com')||url.username||url.password||url.port)throw Error('oidc_invalid_origin');
    url.searchParams.set('audience',EDITORIAL_AUDIENCE);
    const res=await fetcher(url,{headers:{authorization:'Bearer '+credential},redirect:'error',signal:AbortSignal.timeout(5000)});
    if(!res.ok)throw Error('oidc_unavailable');
    const json=await res.json();
    if(typeof json?.value!=='string'||json.value.length>12000||!/^[-_A-Za-z0-9]+\.[-_A-Za-z0-9]+\.[-_A-Za-z0-9]+$/.test(json.value))throw Error('oidc_invalid_token');
    cached=json.value;until=clock()+120000;return cached;
  };
}
export function publicArticleUrl(raw:string,origin:string):string|null {
  try {
    const u=new URL(raw);
    if(u.protocol!=='https:'||u.origin!==origin||u.username||u.password||u.search||u.hash||u.port||u.pathname==='/'||u.pathname.length>300)return null;
    if(!/^(?:[a-z0-9-]+\.)+(?:antonbase\.com|chon-mage\.com)$/.test(u.hostname) && u.hostname!=='learning-os.youfree731.workers.dev')return null;
    const path=decodeURIComponent(u.pathname);
    if(/(?:^|\/)(?:admin|api|login|account|private|draft|preview|search|tag|tags|category|categories|author|authors|profile|users|checkout|cart)(?:\/|$)/i.test(path)||/[\\\\\x00-\x1f]/.test(path))return null;
    return u.toString();
  } catch{return null;}
}
// Exclude utility/index routes before spending a page fetch or model call.
export function articleRoute(raw:string):'article'|'unknown'|'utility'{
  try{
    const parts=decodeURIComponent(new URL(raw).pathname).toLowerCase().split('/').filter(Boolean);
    const last=parts.at(-1)??'';
    if(!parts.length||(/^(?:about(?:-us)?|contact(?:-us)?|privacy(?:-policy)?|terms(?:-of-(?:use|service))?|disclaimer|affiliate(?:-disclosure)?|advertising|editorial-policy|editorial-guidelines|site-policy|sitemap|search|legal|authors?|tags?|categories?|archives?|feed|rss|faq|glossary-faq|facets?|c|page|tools?|compare|ranking|accessibility|copyright|policy|運営者情報|お問い合わせ|プライバシーポリシー)$/.test(parts[0]))||/^(?:index|404|500)(?:\.html)?$/.test(last))return 'utility';
    if(parts.length===1&&/^(?:blog|articles?|posts?|guides?|reviews?|books?|jobs?|qualifications?|products?|age|awards|glossary|brands?|topics|news|collections|series|all|list)$/.test(last))return 'utility';
    if(parts.length>=2&&/^(?:blog|articles?|posts?|guides?|reviews?|books?|jobs?|qualifications?|products?|age|news)$/.test(parts[0])||/^\d{4}-\d{2}-\d{2}[-_]/.test(last))return 'article';
    return 'unknown';
  }catch{return 'utility';}
}
export function canonicalKey(raw:string):string{
  try{const u=new URL(raw);return createHash('sha256').update(u.origin+u.pathname.replace(/\/+$/,'')).digest('hex').slice(0,32);}catch{return '';}
}
export function scanLimit(n:number){return n<=32?4:n<=100?8:n<=250?12:20;}
export function rotateSites<T extends {id:string}>(sites:T[],day:number):T[]{
  const ordered=[...sites].sort((a,b)=>a.id.localeCompare(b.id));
  const offset=ordered.length?((day%ordered.length)+ordered.length)%ordered.length:0;
  return [...ordered.slice(offset),...ordered.slice(0,offset)];
}
export function selectEligible(urls:string[],cursor:string|null,visits:Visit[],now:number,limit:number,cursors?:{article:string|null;unknown:string|null}){
  const unique=[...new Map(urls.map(u=>[canonicalKey(u),u])).values()].sort();
  const recent=new Map(visits.map(v=>[v.key,v]));
  const due=(u:string)=>{const v=recent.get(canonicalKey(u));return !v||now-Date.parse(v.at)>=(v.fullSha&&!v.unavailable?7:2)*86400000;};
  const rotate=(kind:'article'|'unknown')=>{
    const lane=unique.filter(u=>articleRoute(u)===kind);
    const c=cursors?cursors[kind]:cursor;
    const i=c?lane.findIndex(u=>u>c):0,offset=i<0?0:i;
    return [...lane.slice(offset),...lane.slice(0,offset)].filter(due);
  };
  const explicit=rotate('article'),unknown=rotate('unknown');
  const nUnknown=unknown.length?Math.max(1,Math.floor(limit/4)):0;
  const chosen=[...explicit.slice(0,limit-nUnknown),...unknown.slice(0,nUnknown)];
  for(const u of [...explicit,...unknown]){if(chosen.length>=limit)break;if(!chosen.includes(u))chosen.push(u);}
  return {selected:chosen,deferred:unique.length-explicit.length-unknown.length};
}
export function selectPages(urls:string[],cursor:string|null) {
  const sorted=[...new Set(urls)].sort();
  const i=cursor?sorted.findIndex(s=>s>cursor):0, offset=i<0?0:i;
  return [...sorted.slice(offset),...sorted.slice(0,offset)].slice(0,MAX_PAGES);
}
function decode(s:string){return s.replace(/&(?:amp|lt|gt|quot|#39|nbsp);/g,m=>(({ '&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&#39;':"'",'&nbsp;':' ' } as Record<string,string>)[m]??' '));}
function publicBody(html:string,allowMain=true):{excerpt:string;fullSha:string}|null {
  // Only article/main body; no HTML attributes, script, embeds or user comments.
  if(/<meta\b[^>]*(?:name\s*=\s*["']robots["'][^>]*content\s*=\s*["'][^"']*noindex|content\s*=\s*["'][^"']*noindex[^"']*["'][^>]*name\s*=\s*["']robots["'])/i.test(html))return null;
  const clean=html.replace(/<!--[\s\S]*?-->/g,' ').replace(/<(script|style|nav|footer|aside|form|iframe|noscript|svg|template|textarea|header)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,' ');
  const articles=[...clean.matchAll(/<article\b[^>]*>([\s\S]*?)<\/article\s*>/gi)].map(m=>m[1]);
  const structured=/"@type"\s*:\s*(?:"(?:Article|BlogPosting|NewsArticle|TechArticle|Review|Book)"|\[[^\]]*"(?:Article|BlogPosting|NewsArticle|TechArticle|Review|Book)")/i.test(html)||/<meta\b[^>]*property=["']og:type["'][^>]*content=["']article["']/i.test(html);
  // A listing with multiple cards is not an article. Unknown paths require
  // article markup or explicit article metadata; known detail routes can use main.
  if(articles.length>1&&!structured)return null;
  const body=articles.sort((a,b)=>b.length-a.length)[0]??((allowMain||structured)?clean.match(/<main\b[^>]*>([\s\S]*?)<\/main\s*>/i)?.[1]:undefined);
  if(!body)return null;
  const text=decode(body.replace(/<[^>]*>/g,' ')).replace(/\s+/g,' ').trim();
  if(text.length<180)return null;
  // Conservative skip for visible contact/identity/secret markers; not a PII detector.
  if(/(?:[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?:api[_ -]?key|password|access[_ -]?token|マイナンバー|電話番号|生年月日|住所|本名|病歴|患者氏名)\s*[:：]|\b(?:\d[ -]?){13,19}\b)/i.test(text))return null;
  // Uniform bounded excerpt, not an entire article. Middle/end reduce lead-only bias.
  const fullSha=createHash('sha256').update(text).digest('hex');
  if(text.length<=MAX_EXCERPT&&Buffer.byteLength(text)<=3000)return {excerpt:text,fullSha};
  const clip=(s:string,max:number)=>{let n=0,out='';for(const char of s){n+=Buffer.byteLength(char);if(n>max)break;out+=char;}return out;};
  const mid=Math.floor(text.length/2);
  return {excerpt:clip(text.slice(0,650),980)+' … '+clip(text.slice(mid-280,mid+280),980)+' … '+clip(text.slice(-550),980),fullSha};
}
export function publicExcerpt(html:string){return publicBody(html)?.excerpt??null;}
async function readBounded(res:Response) {
  if(Number(res.headers.get('content-length')||0)>MAX_RESPONSE_BYTES||!res.body)throw Error('body_unavailable');
  const reader=res.body.getReader(), chunks:Uint8Array[]=[];let size=0;
  try{while(true){const r=await reader.read();if(r.done)break;size+=r.value.byteLength;if(size>MAX_RESPONSE_BYTES)throw Error('body_too_large');chunks.push(r.value);}}
  finally{await reader.cancel().catch(()=>{});}
  return Buffer.concat(chunks).toString('utf8');
}
export function createEditorialTriage(config:Config,fetcher:typeof fetch=fetch,clock=()=>new Date()) {
  let requests=0,bytes=0,halted=false;
  return async(origin:string,urls:string[],previous?:EditorialTriage,options:{blockedKeys?:Set<string>;limit?:number;complete?:boolean;feedback?:EditorialFeedback[];ready?:number}={}):Promise<EditorialTriage>=>{
    const now=clock(),at=now.getTime(),capturedAt=now.toISOString();
    const inventory=[...new Map(urls.map(u=>publicArticleUrl(u,origin)).filter((u):u is string=>u!==null).map(u=>[canonicalKey(u),u])).values()];
    const valid=new Set(inventory.map(canonicalKey)), blocked=options.blockedKeys??new Set<string>();
    const eligible=inventory.filter(u=>articleRoute(u)!=='utility'&&!blocked.has(canonicalKey(u)));
    const allowed=(u:string)=>Boolean(publicArticleUrl(u,origin))&&articleRoute(u)!=='utility'&&!blocked.has(canonicalKey(u))&&(options.complete===false||valid.has(canonicalKey(u)));
    const records=currentFeedback(options.feedback??[],at), feedback=new Map(records.map(r=>[r.key,r]));
    const rawQueue=(previous?.queue??[]).filter(q=>allowed(q.url)&&Number.isFinite(Date.parse(q.observedAt))&&at-Date.parse(q.observedAt)<14*86400000).slice(0,MAX_QUEUE);
    const queue=previous?visibleEditorialQueue({...previous,queue:rawQueue},records,at):rawQueue;
    const visits=(previous?.visits??[]).filter(v=>Number.isFinite(Date.parse(v.at))&&at-Date.parse(v.at)<45*86400000).slice(0,MAX_VISITS);
    const limit=Math.max(1,Math.min(20,options.limit??adaptiveScanLimit(eligible.length,queue.length,records,options.ready??0)));
    const base:EditorialTriage={status:'skipped',capturedAt,cursor:previous?.cursor??null,inventoryCount:inventory.length,eligibleCount:eligible.length,excludedCount:inventory.filter(u=>articleRoute(u)==='utility').length,taskSuppressed:inventory.filter(u=>blocked.has(canonicalKey(u))).length,feedbackSuppressed:rawQueue.length-queue.length,attempted:0,scored:0,reused:0,deferred:0,inputTokens:0,estimatedNeurons:0,batchLimit:limit,routeCursors:previous?.routeCursors??{article:previous?.cursor??null,unknown:previous?.cursor??null},queue,visits};
    if(/(?:^|\.)chon-mage\.com$/.test(new URL(origin).hostname)||new URL(origin).hostname==='learning-os.youfree731.workers.dev')return {...base,reason:'local_or_sanitized_review_required'};
    if(config.freeOnly!=='confirmed-free'||!config.tokenProvider)return {...base,reason:'free_ai_configuration_unavailable'};
    if(halted||requests>=MAX_REQUESTS||bytes>=MAX_INPUT_BYTES)return {...base,reason:'run_budget_or_provider_stop'};
    const selection=selectEligible(eligible,base.cursor,visits,at,limit,base.routeCursors);
    const selected=selection.selected;
    base.deferred=selection.deferred;
    if(!selected.length)return {...base,reason:eligible.length?'recently_checked_or_deferred':'no_eligible_article_routes'};
    const history=new Map(visits.map(v=>[v.key,v])), qmap=new Map(queue.map(q=>[canonicalKey(q.url),q]));
    const remember=(url:string,v:Omit<Visit,'key'|'at'>={})=>{const key=canonicalKey(url);history.set(key,{...v,key,at:capturedAt});};
    const store=(url:string,s:{excerptSha:string;fullSha:string},valueRisk:number,claimRisk:number,scoredAt:string)=>{
      remember(url,{fullSha:s.fullSha,excerptSha:s.excerptSha,valueRisk,claimRisk,scoredAt});
      qmap.set(canonicalKey(url),{url,excerptSha:s.excerptSha,observedAt:capturedAt,valueRisk,claimRisk});
    };
    let reason:string|undefined, cursor=base.cursor;
    const routeCursors={...base.routeCursors!};
    for(let offset=0;offset<selected.length;offset+=MAX_PAGES){
      if(halted||requests>=MAX_REQUESTS||bytes>=MAX_INPUT_BYTES){reason='run_budget_or_provider_stop';break;}
      const batch=selected.slice(offset,offset+MAX_PAGES),samples:{url:string;excerpt:string;excerptSha:string;fullSha:string}[]=[];
      // bounded parallel public fetches, no auth headers, no redirects
      const fetched=await Promise.all(batch.map(async url=>{
        try{
          if(/(?:porn|jav|fuzoku|adult|actress|sexless|cheat|medical|diagnos|patient|personality|症例|人物|医療|病気)/i.test(decodeURIComponent(new URL(url).pathname)))return null;
          const res=await fetcher(url,{redirect:'manual',signal:AbortSignal.timeout(10000),headers:{accept:'text/html','user-agent':'editorial-triage/1'}});
          if(!res.ok||!res.headers.get('content-type')?.includes('text/html')||/noindex/i.test(res.headers.get('x-robots-tag')??''))return null;
          const body=publicBody(await readBounded(res),articleRoute(url)==='article');
          return body?{url,...body,excerptSha:createHash('sha256').update(body.excerpt).digest('hex')}:null;
        }catch{return null;}
      }));
      base.attempted+=batch.length;
      for(let i=0;i<batch.length;i++){
        const u=batch[i],s=fetched[i],old=history.get(canonicalKey(u));
        if(!s){remember(u,old?{...old,unavailable:true}:{unavailable:true});continue;}
        if(feedbackSuppresses(feedback.get(canonicalKey(u)),s.fullSha,at)){
          remember(u,{fullSha:s.fullSha,excerptSha:s.excerptSha,...(old?.scoredAt?{scoredAt:old.scoredAt,valueRisk:old.valueRisk,claimRisk:old.claimRisk}:{})});
          qmap.delete(canonicalKey(u));base.feedbackSuppressed!++;continue;
        }
        if(old?.fullSha===s.fullSha&&old.scoredAt&&at-Date.parse(old.scoredAt)<30*86400000&&typeof old.valueRisk==='number'&&typeof old.claimRisk==='number'){
          store(u,s,old.valueRisk,old.claimRisk,old.scoredAt);base.reused!++;continue;
        }
        if(old?.fullSha&&old.fullSha!==s.fullSha)qmap.delete(canonicalKey(u));
        samples.push(s);
      }
      if(samples.length){
        const body=JSON.stringify({nonSensitive:true,excerpts:samples.map(s=>s.excerpt)}),size=Buffer.byteLength(body);
        if(size>16000||bytes+size>MAX_INPUT_BYTES){reason='run_budget';break;}
        requests++;bytes+=size;
        try{
          const token=await config.tokenProvider();
          const res=await fetcher(PORTAL,{method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),headers:{authorization:'Bearer '+token,'content-type':'application/json'},body});
          if(!res.ok){if([401,402,403,429,503].includes(res.status))halted=true;reason='portal_http_'+res.status;break;}
          const json=await res.json(),answers=json?.results;
          if(json?.mode!=='advisory'||json?.advisoryOnly!==true||!Array.isArray(answers)||answers.length!==samples.length||answers.some(a=>!a||![a.valueRisk,a.claimRisk].every(n=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=1))){reason='invalid_portal_response';break;}
          for(let i=0;i<samples.length;i++){const s=samples[i];store(s.url,s,answers[i].valueRisk,answers[i].claimRisk,capturedAt);}
          base.scored+=samples.length;
          if(Number.isSafeInteger(json.inputTokens)&&json.inputTokens>=0)base.inputTokens!+=json.inputTokens;
          if(typeof json.estimatedNeurons==='number'&&Number.isFinite(json.estimatedNeurons)&&json.estimatedNeurons>=0)base.estimatedNeurons!+=json.estimatedNeurons;
        }catch{halted=true;reason='portal_or_oidc_unavailable';break;}
      }
      cursor=batch.at(-1)??cursor;
      for(const u of batch){const lane=articleRoute(u);if(lane!=='utility')routeCursors[lane]=u;}
    }
    const sorted=[...qmap.values()].sort((a,b)=>Math.max(b.valueRisk,b.claimRisk)-Math.max(a.valueRisk,a.claimRisk)||a.url.localeCompare(b.url)).slice(0,MAX_QUEUE);
    const latest=[...history.values()].sort((a,b)=>b.at.localeCompare(a.at)).slice(0,MAX_VISITS);
    const done=base.scored+(base.reused??0);
    return {...base,status:reason?(done?'partial':'failed'):done===selected.length?'sampled':'partial',cursor,routeCursors,queue:sorted,visits:latest,...(reason?{reason}:done?{}:{reason:'no_eligible_rendered_text'})};
  }
}
