import {exactScopeCanonical} from './editorial-public-canonical.js';
import type {ReportScopeDiagnostic} from './editorial-site-worklist.js';
export {exactScopeCanonical} from './editorial-public-canonical.js';
import {readCloudflarePagesAliasScope} from './cloudflare-pages.js';

// Only bounded, same-path public HTML observations. This module is loaded
// solely for the existing explicit interactive worklist's one eligible alias.
const MAX_BODY=256*1024;
const pathPattern=/^\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\/?$/;
const originPattern=/^https:\/\/[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/;
type Scope={id:string;repository:string;productionUrl:string};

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
function discardUnread(response:Response):void{void response.body?.cancel().catch(()=>{});}
async function htmlResponse(response:Response,signal:AbortSignal):Promise<string>{
  if(response.status!==200||!/^text\/html\s*;\s*charset\s*=\s*(?:utf-8|"utf-8")\s*$/i.test(response.headers.get('content-type')??'')||
    response.headers.has('refresh')||!harmlessLink(response.headers.get('link'))||!response.body){discardUnread(response);throw Error('alias_public_html_unavailable');}
  const declared=response.headers.get('content-length');
  if(declared!==null&&(!/^\d+$/.test(declared)||Number(declared)>MAX_BODY)){discardUnread(response);throw Error('alias_public_html_size');}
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

export async function observeLegacyScopePublic(source:string,productionOrigin:string,signal:AbortSignal,report?:ReportScopeDiagnostic):Promise<string|null>{
  report?.('alias_source_unproven');
  const src=new URL(source);
  if(src.href!==source||!pathPattern.test(src.pathname)||!originPattern.test(productionOrigin)||
    !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.pages\.dev$/.test(src.hostname)||
    src.protocol!=='https:'||src.origin===productionOrigin||src.search||src.hash||src.username||src.password||src.port)return null;
  const get=async(url:string)=>{
    signal.throwIfAborted();
    const r=await fetch(url,{method:'GET',redirect:'manual',signal,headers:{accept:'text/html'}});
    if(signal.aborted){discardUnread(r);signal.throwIfAborted();}return r;
  };
  report?.('legacy_public_read_unproven');
  let old=await get(source),finalSource=source;
  if([301,302,307,308].includes(old.status)){
    discardUnread(old);
    if(src.pathname.endsWith('/'))return null;
    const location=old.headers.get('location');
    const next=location===src.pathname+'/'?source+'/':location;
    if(next!==source+'/')return null;
    finalSource=next;old=await get(finalSource);
  }
  const target=productionOrigin+new URL(finalSource).pathname;
  const oldHtml=await htmlResponse(old,signal);
  report?.('legacy_public_canonical_unproven');
  if(!exactScopeCanonical(oldHtml,target))return null;
  report?.('current_public_read_unproven');
  const live=await get(target),liveHtml=await htmlResponse(live,signal);
  report?.('current_public_canonical_unproven');
  const valid=exactScopeCanonical(liveHtml,target);signal.throwIfAborted();
  return valid?target:null;
}

export async function verifyLivePagesAliasScope(source:string,scope:Scope,signal:AbortSignal,report?:ReportScopeDiagnostic):Promise<string|null>{
  report?.('alias_source_unproven');
  // Narrow the target before any credential-bearing provider request. Digest
  // registry identity is the existing trusted site/repository/production URL;
  // the provider is independently proved through the actual Pages project.
  const p=new URL(scope.productionUrl),u=new URL(source);
  if(!scope.id||!scope.repository||!originPattern.test(p.origin)||
    (scope.productionUrl!==p.origin&&scope.productionUrl!==p.origin+'/')||
    !originPattern.test(u.origin)||u.href!==source||!pathPattern.test(u.pathname)||
    !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.pages\.dev$/.test(u.hostname)||
    u.origin===p.origin||u.search||u.hash||u.username||u.password||u.port)return null;
  if(!await readCloudflarePagesAliasScope(scope.repository,p.hostname,u.hostname,signal,report))return null;
  return observeLegacyScopePublic(source,p.origin,signal,report);
}
