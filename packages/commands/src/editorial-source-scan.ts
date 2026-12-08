// Read-only, bounded discovery. Never infer semantic quality, publication state
// or a search-engine penalty from these mechanical signals.
type Source = {path:string;sha:string;size:number};
type Signal = 'source_verification_admitted_incomplete'|'placeholder_candidate'|'large_source_needs_targeted_review'|'source_unreadable';
type Candidate = Source & {signals:Signal[]};
export type EditorialSourceScan = {
  status:'sampled'|'partial'|'failed'|'skipped';capturedAt:string;repository:string;
  headSha:string|null;candidateFiles:number|null;sampledFiles:number;readFiles:number;
  cursor:string|null;sample:Candidate[];flagged:Candidate[];reason?:string;
};
const SHA=/^[a-f0-9]{40}$/;
const MAX_BYTES=200_000;
const LIMIT=12;
const MAX_FLAGS=24;
const FLAG_RANK:Record<Signal,number>={source_verification_admitted_incomplete:0,placeholder_candidate:1,large_source_needs_targeted_review:2,source_unreadable:3};
export function sourceCandidate(path:string):boolean {
  if(path.length>500||path.split('/').some(p=>p.startsWith('.')||['node_modules','dist','build','vendor','tests','__tests__','api','private','secrets'].includes(p.toLowerCase())))return false;
  if(/(?:^|\/)(?:README|AGENTS?|GEMINI|CHANGELOG|LICENSE|package(?:-lock)?|tsconfig|authors|tags|.*credentials.*|.*secret.*)(?:\.|$)/i.test(path))return false;
  return /^(?:src\/)?(?:content|blog|docs)\/.+\.(?:mdx?|json|ya?ml)$/i.test(path)
    || /^src\/data\/.+\.(?:json|mdx?|ya?ml)$/i.test(path)
    || /^(?:src\/)?(?:pages\/.+\.astro|app\/(?:.*\/)?page\.(?:tsx?|jsx?|mdx))$/i.test(path)
    || /^data\/(?:articles|posts|products|jobs|guides|landing|pages|discovery-stories|sellable-catalog)(?:\/.+)?\.(?:json|mdx?|ya?ml)$/i.test(path);
}
export function sourceSignals(raw:string):Signal[] {
  const flags:Signal[]=[];
  // Signals describe concrete admissions, not all occurrences of "unknown".
  if(/(?:原典|一次資料|原資料|参照元|出典|ページ全文|回答本文|資料全文).{0,45}(?:未照合|照合は未了|未確認|未検証|確認できていない)|検索(?:結果)?(?:の)?(?:要約|スニペット)(?:のみ|だけ|で確認)|(?:source|original document|full text).{0,45}(?:not verified|not checked|not reviewed)|verified (?:only )?from (?:search )?snippets/i.test(raw))flags.push('source_verification_admitted_incomplete');
  if(/(?:^|\n)\s*(?:TODO:|TBD(?:\s|$)|Lorem ipsum|仮原稿(?:\s|$)|後で書く(?:\s|$))/i.test(raw))flags.push('placeholder_candidate');
  return flags;
}
export function selectSources(sources:Source[],cursor:string|null,limit=LIMIT):Source[]{
  const sorted=[...sources].sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
  if(!sorted.length)return [];
  const start=cursor?sorted.findIndex(f=>f.path>cursor):0;
  const offset=start<0?0:start;
  return [...sorted.slice(offset),...sorted.slice(0,offset)].slice(0,Math.min(limit,sorted.length));
}
export function createEditorialSourceScanner(token=process.env.SEO_DELIVERY_GITHUB_TOKEN,fetcher:typeof fetch=fetch){
  const key=token?.trim();
  return async(repository:string,previous?:EditorialSourceScan):Promise<EditorialSourceScan>=>{
    const capturedAt=new Date().toISOString();
    const base:EditorialSourceScan={status:'failed',capturedAt,repository,headSha:null,candidateFiles:null,sampledFiles:0,readFiles:0,cursor:previous?.repository===repository?previous.cursor:null,sample:[],flagged:[]};
    if(!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository))return {...base,status:'skipped',reason:'invalid_repository'};
    if(!key)return {...base,status:'skipped',reason:'github_credential_unavailable'};
    async function get(path:string):Promise<any>{
      let res:Response;
      try{res=await fetcher('https://api.github.com/repos/'+repository+path,{headers:{authorization:'Bearer '+key,accept:'application/vnd.github+json','x-github-api-version':'2022-11-28'},redirect:'error',signal:AbortSignal.timeout(15000)});}
      catch{throw Error('github_network_error')}
      if(!res.ok)throw Error('github_http_'+res.status);
      try{return await res.json()}catch{throw Error('github_invalid_response')}
    }
    try{
      const info=await get('');
      if(typeof info?.default_branch!=='string'||!info.default_branch)throw Error('github_invalid_response');
      const ref=await get('/git/ref/heads/'+encodeURIComponent(info.default_branch));
      const headSha=ref?.object?.sha;
      if(!SHA.test(headSha))throw Error('github_invalid_response');
      base.headSha=headSha;
      const tree=await get('/git/trees/'+headSha+'?recursive=1');
      if(!Array.isArray(tree?.tree)||tree.truncated!==false)throw Error('github_tree_incomplete');
      const sources:Source[]=tree.tree.filter((f:any)=>f.type==='blob'&&typeof f.path==='string'&&sourceCandidate(f.path)&&SHA.test(f.sha)&&Number.isSafeInteger(f.size)&&f.size>=0).map((f:any)=>({path:f.path,sha:f.sha,size:f.size}));
      base.candidateFiles=sources.length;
      if(!sources.length)return {...base,status:'skipped',reason:'no_recognized_source_paths'};
      const byPath=new Map(sources.map(f=>[f.path,f]));
      const selected=selectSources(sources,base.cursor);
      const sample:Candidate[]=[];
      for(const file of selected){
        let signals:Signal[]=[];
        if(file.size>MAX_BYTES){signals=['large_source_needs_targeted_review'];}
        else{
          try{
            const blob=await get('/git/blobs/'+file.sha);
            if(blob?.sha!==file.sha||blob.encoding!=='base64'||typeof blob.content!=='string'||blob.content.length>MAX_BYTES*2)throw Error('github_invalid_response');
            const bytes=Buffer.from(blob.content,'base64');
            if(bytes.length!==file.size||bytes.length>MAX_BYTES)throw Error('github_invalid_response');
            const raw=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
            signals=sourceSignals(raw);base.readFiles++;
          }catch{signals=['source_unreadable'];}
        }
        sample.push({...file,signals});
      }
      const retained=new Map<string,Candidate>();
      if(previous?.repository===repository)for(const old of previous.flagged??[]){
        if(byPath.get(old.path)?.sha===old.sha)retained.set(old.path,old);
      }
      for(const item of sample){retained.delete(item.path);if(item.signals.length)retained.set(item.path,item);}
      const rank=(c:Candidate)=>Math.min(...c.signals.map(s=>FLAG_RANK[s]??9));
      const flagged=[...retained.values()].sort((a,b)=>rank(a)-rank(b)||a.path.localeCompare(b.path)).slice(0,MAX_FLAGS);
      return {...base,status:sample.some(f=>f.signals.includes('source_unreadable')||f.signals.includes('large_source_needs_targeted_review'))?'partial':'sampled',sampledFiles:sample.length,cursor:sample.at(-1)?.path??base.cursor,sample,flagged};
    }catch(e){
      const msg=e instanceof Error?e.message:'';
      return {...base,reason:/^github_(?:http_\d{3}|network_error|invalid_response|tree_incomplete)$/.test(msg)?msg:'github_scan_failed'};
    }
  }
}
