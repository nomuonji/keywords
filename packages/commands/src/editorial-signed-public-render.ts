import { parse } from 'parse5';
import { exactScopeCanonical, exactQualificationCanonical } from './editorial-public-canonical.js';
import { jobWorldProfileText } from './editorial-job-profile.js';
export const signedPublicNoindex=(v:string)=>/(?:^|[\s,;:])(?:noindex|none)(?:$|[\s,;:])/i.test(v);
/** Same current public identity checks at synchronization and on the next
 * ordinary triage render. This helper never fetches or calls a scorer. */
export function signedPublicHtmlIdentity(html:string,url:string,extractor:string|null):boolean{
 try{
  const stack:any[]=[parse(html)];
  while(stack.length){const n=stack.pop();if(n?.tagName==='meta'){
    const get=(k:string)=>n.attrs?.find((a:any)=>a.name===k)?.value;
    const name=get('name');if(typeof name==='string'&&/^(?:robots|googlebot(?:-news)?)$/i.test(name.trim())&&signedPublicNoindex(get('content')??''))return false;
   }
   if(Array.isArray(n?.childNodes))stack.push(...n.childNodes);
   if(n?.content)stack.push(n.content);
  }
  return extractor==='job-world-profile-v1'?jobWorldProfileText(html,url)!==null:
   extractor==='qualification-doc-body-v1'?exactQualificationCanonical(html,url,()=>true):exactScopeCanonical(html,url);
 }catch{return false;}
}
