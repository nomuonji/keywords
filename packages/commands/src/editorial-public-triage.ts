import { createHash } from 'node:crypto';
// Public rendered pages only. Never read or transmit unpublished Git source,
// authenticated pages, user data, credentials, or site analytics.
export type ReviewCandidate={url:string;observedAt:string;excerptSha:string;valueRisk:number;claimRisk:number};
export type EditorialTriage={status:'sampled'|'partial'|'skipped'|'failed';capturedAt:string;cursor:string|null;inventoryCount:number;attempted:number;scored:number;queue:ReviewCandidate[];reason?:string};
const PORTAL='https://my-portal-agent.netlify.app/internal/editorial-triage';
export const EDITORIAL_AUDIENCE='my-portal:editorial-triage:v1';
const MAX_PAGES=4, MAX_QUEUE=24, MAX_EXCERPT=1800, MAX_RESPONSE_BYTES=500_000;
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
export function selectPages(urls:string[],cursor:string|null) {
  const sorted=[...new Set(urls)].sort();
  const i=cursor?sorted.findIndex(s=>s>cursor):0, offset=i<0?0:i;
  return [...sorted.slice(offset),...sorted.slice(0,offset)].slice(0,MAX_PAGES);
}
function decode(s:string){return s.replace(/&(?:amp|lt|gt|quot|#39|nbsp);/g,m=>(({ '&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&#39;':"'",'&nbsp;':' ' } as Record<string,string>)[m]??' '));}
export function publicExcerpt(html:string):string|null {
  // Only article/main body; no HTML attributes, script, embeds or user comments.
  if(/<meta\b[^>]*(?:name\s*=\s*["']robots["'][^>]*content\s*=\s*["'][^"']*noindex|content\s*=\s*["'][^"']*noindex[^"']*["'][^>]*name\s*=\s*["']robots["'])/i.test(html))return null;
  const clean=html.replace(/<!--[\s\S]*?-->/g,' ').replace(/<(script|style|nav|footer|aside|form|iframe|noscript|svg|template|textarea|header)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,' ');
  const body=clean.match(/<article\b[^>]*>([\s\S]*?)<\/article\s*>/i)?.[1]??clean.match(/<main\b[^>]*>([\s\S]*?)<\/main\s*>/i)?.[1];
  if(!body)return null;
  const text=decode(body.replace(/<[^>]*>/g,' ')).replace(/\s+/g,' ').trim();
  if(text.length<180)return null;
  // Conservative skip for visible contact/identity/secret markers; not a PII detector.
  if(/(?:[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?:api[_ -]?key|password|access[_ -]?token|マイナンバー|電話番号|生年月日|住所|本名|病歴|患者氏名)\s*[:：]|\b(?:\d[ -]?){13,19}\b)/i.test(text))return null;
  // Uniform bounded excerpt, not an entire article. Middle/end reduce lead-only bias.
  if(text.length<=MAX_EXCERPT&&Buffer.byteLength(text)<=3000)return text;
  const clip=(s:string,max:number)=>{let n=0,out='';for(const char of s){n+=Buffer.byteLength(char);if(n>max)break;out+=char;}return out;};
  const mid=Math.floor(text.length/2);
  return clip(text.slice(0,650),980)+' … '+clip(text.slice(mid-280,mid+280),980)+' … '+clip(text.slice(-550),980);
}
async function readBounded(res:Response) {
  if(Number(res.headers.get('content-length')||0)>MAX_RESPONSE_BYTES||!res.body)throw Error('body_unavailable');
  const reader=res.body.getReader(), chunks:Uint8Array[]=[];let size=0;
  try{while(true){const r=await reader.read();if(r.done)break;size+=r.value.byteLength;if(size>MAX_RESPONSE_BYTES)throw Error('body_too_large');chunks.push(r.value);}}
  finally{await reader.cancel().catch(()=>{});}
  return Buffer.concat(chunks).toString('utf8');
}
export function createEditorialTriage(config:Config,fetcher:typeof fetch=fetch,clock=()=>new Date()) {
  let requests=0,bytes=0,halted=false;
  return async(origin:string,urls:string[],previous?:EditorialTriage):Promise<EditorialTriage>=>{
    const now=clock(),capturedAt=now.toISOString();
    const inventory=[...new Set(urls.map(u=>publicArticleUrl(u,origin)).filter((u):u is string=>u!==null))];
    const valid=new Set(inventory);
    const queue=(previous?.queue??[]).filter(q=>valid.has(q.url)&&Number.isFinite(Date.parse(q.observedAt))&&now.getTime()-Date.parse(q.observedAt)<14*86400000).slice(0,MAX_QUEUE);
    const base:EditorialTriage={status:'skipped',capturedAt,cursor:previous?.cursor??null,inventoryCount:inventory.length,attempted:0,scored:0,queue};
    // Person-profile/adult-content publishers and private learning surfaces require
    // local source discovery or explicitly sanitized manual review, not raw-text transfer.
    if(/(?:^|\.)chon-mage\.com$/.test(new URL(origin).hostname)||new URL(origin).hostname==='learning-os.youfree731.workers.dev')return {...base,reason:'local_or_sanitized_review_required'};
    if(config.freeOnly!=='confirmed-free'||!config.tokenProvider)return {...base,reason:'free_ai_configuration_unavailable'};
    if(halted||requests>=MAX_REQUESTS||bytes>=MAX_INPUT_BYTES)return {...base,reason:'run_budget_or_provider_stop'};
    const selected=selectPages(inventory,base.cursor);
    if(!selected.length)return {...base,reason:'no_public_candidates'};
    const samples:{url:string;excerpt:string;excerptSha:string}[]=[];
    for(const url of selected){
      // No automatic transfer from sensitive/user-profile or adult-content routes.
      try{
        if(/(?:porn|jav|fuzoku|adult|actress|sexless|cheat|medical|diagnos|patient|personality|症例|人物|医療|病気)/i.test(decodeURIComponent(new URL(url).pathname)))continue;
        const res=await fetcher(url,{redirect:'manual',signal:AbortSignal.timeout(10000),headers:{accept:'text/html','user-agent':'editorial-triage/1'}});
        if(!res.ok||!res.headers.get('content-type')?.includes('text/html')||/noindex/i.test(res.headers.get('x-robots-tag')??''))continue;
        const excerpt=publicExcerpt(await readBounded(res));
        if(excerpt)samples.push({url,excerpt,excerptSha:createHash('sha256').update(excerpt).digest('hex')});
      }catch{/* inaccessible pages remain unscored */}
    }
    base.attempted=selected.length;
    if(!samples.length)return {...base,status:'partial',cursor:selected.at(-1)??base.cursor,reason:'no_eligible_rendered_text'};
    const body=JSON.stringify({nonSensitive:true,excerpts:samples.map(s=>s.excerpt)}),size=Buffer.byteLength(body);
    if(size>16000||bytes+size>MAX_INPUT_BYTES)return {...base,reason:'run_budget'};
    requests++;bytes+=size; // reserve before request; no automatic retries
    try{
      const token=await config.tokenProvider();
      const res=await fetcher(PORTAL,{method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),headers:{authorization:'Bearer '+token,'content-type':'application/json'},body});
      if(!res.ok){if([401,402,403,429,503].includes(res.status))halted=true;return {...base,status:'failed',...(res.status===400?{cursor:selected.at(-1)??base.cursor}:{}),reason:'portal_http_'+res.status};}
      const json=await res.json(),answers=json?.results;
      if(json?.mode!=='advisory'||json?.advisoryOnly!==true||!Array.isArray(answers)||answers.length!==samples.length)return {...base,status:'failed',reason:'invalid_portal_response'};
      const scored:ReviewCandidate[]=[];
      for(let i=0;i<samples.length;i++){
        const a=answers[i];
        if(!a||![a.valueRisk,a.claimRisk].every(n=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=1))return {...base,status:'failed',reason:'invalid_portal_score'};
        scored.push({url:samples[i].url,excerptSha:samples[i].excerptSha,observedAt:capturedAt,valueRisk:a.valueRisk,claimRisk:a.claimRisk});
      }
      const map=new Map(queue.map(q=>[q.url,q]));
      for(const q of scored)map.set(q.url,q);
      const sorted=[...map.values()].sort((a,b)=>Math.max(b.valueRisk,b.claimRisk)-Math.max(a.valueRisk,a.claimRisk)||a.url.localeCompare(b.url)).slice(0,MAX_QUEUE);
      return {...base,status:scored.length===selected.length?'sampled':'partial',cursor:selected.at(-1)??base.cursor,scored:scored.length,queue:sorted};
    }catch{halted=true;return {...base,status:'failed',reason:'portal_or_oidc_unavailable'};}
  }
}
