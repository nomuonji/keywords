// Private local worker/planner helper. No network, database or publication actions.
// Pipe a JSON envelope over stdin; never use untrusted PR content as a review log.
import {readFileSync} from 'node:fs';
import {finalDraftSample} from '../packages/commands/src/editorial-public-triage.js';
import {editingWorkReceipt,splitEditorialWorklist} from '../packages/commands/src/editorial-draft-worklist.js';

export function runDraftWorklist(mode:string,input:any){
 if(mode==='sample'||mode==='record'){
  if(input?.nonSensitive!==true||typeof input.finalHtml!=='string')throw Error('Only reviewed, non-sensitive publication-intended final HTML is eligible.');
  const sample=finalDraftSample(input.version.canonicalUrl,input.version.origin,input.finalHtml);
  if(!sample)return {state:'needs_rewrite_or_review',reason:'final_render_unavailable'};
  if(mode==='sample')return {fullSha:sample.fullSha,excerptSha:sample.excerptSha,request:{nonSensitive:true,excerpts:[sample.excerpt]}};
  // Pass the SAME worker's actual saved request and native MCP structured result.
  const review=editingWorkReceipt({version:input.version,source:input.source,sample,request:input.request,response:input.response});
  return review?{state:'editorial_pass_pending_release',review}:{state:'needs_rewrite_or_review',reason:'matching_work_threshold_not_verified'};
 }
 if(mode==='dispatch'){
  if(!Array.isArray(input?.active)||!Array.isArray(input?.current)||!input.siteId)throw Error('Expected canonical actionable rows and current verified worker records for one site.');
  const sets=new Map<string,any>(),duplicates=new Set<string>();
  for(const rec of input.current){
   if(typeof rec?.version?.canonicalUrl!=='string')continue;
   const v=rec.version;
   if(sets.has(v.canonicalUrl)){duplicates.add(v.canonicalUrl);continue;}
   const sample=rec.nonSensitive===true&&typeof rec.finalHtml==='string'? finalDraftSample(v.canonicalUrl,v.origin,rec.finalHtml):null;
   sets.set(v.canonicalUrl,{current:v,state:rec.state,currentSample:sample,review:rec.review});
  }
  for(const key of duplicates)sets.delete(key);
  return splitEditorialWorklist(input.active,input.siteId,sets);
 }
 throw Error('Use sample, record or dispatch.');
}
try{console.log(JSON.stringify(runDraftWorklist(process.argv[2]??'',JSON.parse(readFileSync(0,'utf8')))));}
catch(e){console.error(e instanceof Error?e.message:'Invalid input');process.exitCode=1;}
