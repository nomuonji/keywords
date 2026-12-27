import {parse} from 'parse5';
import {readCloudflarePagesAliasScope} from './cloudflare-pages.js';

// Only bounded, same-path public HTML observations. This module is loaded
// solely for the existing explicit interactive worklist's one eligible alias.
const MAX_BODY=256*1024;
const pathPattern=/^\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\/?$/;
const originPattern=/^https:\/\/[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/;
const htmlNamespace='http://www.w3.org/1999/xhtml';
type Scope={id:string;repository:string;productionUrl:string};

// Parse with the standard HTML tokenizer/tree builder, not a homemade tag
// regex. Reject recovered/malformed markup, implicit structure and ambiguous
// canonical signals; visibility/body/score is intentionally not certified.
export function exactScopeCanonical(html:string,expected:string):boolean {
  if(!html||Buffer.byteLength(html)>MAX_BODY)return false;
  let errors=0;
  const doc=parse(html,{onParseError:()=>{errors++;},sourceCodeLocationInfo:true});
  if(errors||doc.mode!=='no-quirks')return false;
  const d=doc as any;
  const roots=d.childNodes?.filter((n:any)=>n.tagName==='html'&&n.namespaceURI===htmlNamespace)??[];
  if(roots.length!==1)return false;
  const root=roots[0],rootLoc=root.sourceCodeLocation;
  const heads=root.childNodes?.filter((n:any)=>n.tagName==='head'&&n.namespaceURI===htmlNamespace)??[];
  const bodies=root.childNodes?.filter((n:any)=>n.tagName==='body'&&n.namespaceURI===htmlNamespace)??[];
  if(heads.length!==1||bodies.length!==1)return false;
  const head=heads[0],body=bodies[0],headLoc=head.sourceCodeLocation,bodyLoc=body.sourceCodeLocation;
  if(!rootLoc?.startTag||!rootLoc.endTag||!headLoc?.startTag||!headLoc.endTag||!bodyLoc?.startTag||!bodyLoc.endTag||
    rootLoc.startTag.endOffset>headLoc.startTag.startOffset||headLoc.endTag.endOffset>bodyLoc.startTag.startOffset||
    bodyLoc.endTag.endOffset>rootLoc.endTag.startOffset)return false;
  let matches=0,valid=true;
  const stack=[d];
  while(stack.length){
    const n=stack.pop()!;
    const attr=(name:string)=>n.attrs?.find((a:any)=>a.name===name&&!a.namespace)?.value;
    if(n.tagName==='base'||n.tagName==='template'||n.tagName==='noscript'||n.tagName==='meta'&&typeof attr('http-equiv')==='string'&&attr('http-equiv').trim().toLowerCase()==='refresh')valid=false;
    if(n.tagName==='link'){
      const rel=attr('rel');
      if(typeof rel==='string'&&rel.split(/[\t\n\f\r ]+/).some((x:string)=>x.toLowerCase()==='canonical')){
        matches++;
        const l=n.sourceCodeLocation?.startTag;
        if(n.namespaceURI!==htmlNamespace||n.parentNode!==head||!l||
          l.startOffset<headLoc.startTag.endOffset||l.endOffset>headLoc.endTag.startOffset||attr('href')!==expected)valid=false;
      }
    }
    if(Array.isArray(n.childNodes))stack.push(...n.childNodes);
    if(n.content?.childNodes)stack.push(n.content);
  }
  return valid&&matches===1;
}

// RFC 8288 single link-value: accept only the ordinary origin preconnect
// seen on static Pages HTML. Do not parse/permit opaque additional
// parameters, multiple link-values, canonical relations or unusual URLs.
function harmlessLink(value:string|null):boolean{
  if(value===null)return true;
  const m=value.match(/^<(https:\/\/[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+\/?)>[\t ]*;[\t ]*rel="preconnect"[\t ]*$/);
  if(!m)return false;
  const u=new URL(m[1]!);
  return m[1]===u.origin||m[1]===u.origin+'/';
}
async function htmlResponse(response:Response,signal:AbortSignal):Promise<string>{
  if(response.status!==200||!/^text\/html\s*;\s*charset\s*=\s*(?:utf-8|"utf-8")\s*$/i.test(response.headers.get('content-type')??'')||
    response.headers.has('refresh')||!harmlessLink(response.headers.get('link'))||!response.body)throw Error('alias_public_html_unavailable');
  const declared=response.headers.get('content-length');
  if(declared!==null&&(!/^\d+$/.test(declared)||Number(declared)>MAX_BODY))throw Error('alias_public_html_size');
  const reader=response.body.getReader(), chunks:Uint8Array[]=[];
  let size=0;
  try{
    while(true){
      signal.throwIfAborted();const {done,value}=await reader.read();signal.throwIfAborted();
      if(done)break;
      size+=value.byteLength;if(size>MAX_BODY)throw Error('alias_public_html_size');
      chunks.push(value);
    }
  }catch(e){void reader.cancel().catch(()=>{});throw e;}
  return new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks,size));
}

export async function observeLegacyScopePublic(source:string,productionOrigin:string,signal:AbortSignal):Promise<string|null>{
  const src=new URL(source);
  if(src.href!==source||!pathPattern.test(src.pathname)||!originPattern.test(productionOrigin)||
    !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.pages\.dev$/.test(src.hostname)||
    src.protocol!=='https:'||src.origin===productionOrigin||src.search||src.hash||src.username||src.password||src.port)return null;
  const get=async(url:string)=>{
    signal.throwIfAborted();
    const r=await fetch(url,{method:'GET',redirect:'manual',signal,headers:{accept:'text/html'}});
    signal.throwIfAborted();return r;
  };
  let old=await get(source),finalSource=source;
  if([301,302,307,308].includes(old.status)){
    if(src.pathname.endsWith('/'))return null;
    const location=old.headers.get('location');
    const next=location===src.pathname+'/'?source+'/':location;
    if(next!==source+'/')return null;
    void old.body?.cancel().catch(()=>{});
    finalSource=next;old=await get(finalSource);
  }
  const target=productionOrigin+new URL(finalSource).pathname;
  const oldHtml=await htmlResponse(old,signal);
  if(!exactScopeCanonical(oldHtml,target))return null;
  const live=await get(target),liveHtml=await htmlResponse(live,signal);
  const valid=exactScopeCanonical(liveHtml,target);signal.throwIfAborted();
  return valid?target:null;
}

export async function verifyLivePagesAliasScope(source:string,scope:Scope,signal:AbortSignal):Promise<string|null>{
  // Narrow the target before any credential-bearing provider request. Digest
  // registry identity is the existing trusted site/repository/production URL;
  // the provider is independently proved through the actual Pages project.
  const p=new URL(scope.productionUrl),u=new URL(source);
  if(!scope.id||!scope.repository||!originPattern.test(p.origin)||
    (scope.productionUrl!==p.origin&&scope.productionUrl!==p.origin+'/')||
    !originPattern.test(u.origin)||u.href!==source||!pathPattern.test(u.pathname)||
    !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.pages\.dev$/.test(u.hostname)||
    u.origin===p.origin||u.search||u.hash||u.username||u.password||u.port)return null;
  if(!await readCloudflarePagesAliasScope(scope.repository,p.hostname,u.hostname,signal))return null;
  return observeLegacyScopePublic(source,p.origin,signal);
}
