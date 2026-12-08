import type { SeoTaskType } from '../packages/db/src/site-operations-schema.js';

export type EditorialReview = { id:number; body?:string|null; state:string; commit_id?:string; submitted_at?:string; user?:{login?:string}; author_association?:string };
export type EditorialFile = { filename:string; status?:string; previous_filename?:string };
const MARKER='Editorial-Review: v1\n';
const SHA=/^[a-f0-9]{40}$/;
const ALWAYS = new Set<SeoTaskType>(['new_article','revise','merge','delete','site_expansion','data_expansion','schema_expansion']);
// Narrow exemption: only explicitly infrastructure-only files. Unknown files,
// generated data, layouts, scripts and templates can change public content.
const infrastructureOnly=(path:string)=>/^(?:(?:package-lock|pnpm-lock|yarn\.lock|bun\.lockb?)\.(?:json|yaml)|(?:package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?)|\.gitignore|\.npmrc|(?:eslint|prettier|tsconfig)(?:\.[^/]+)?\.(?:json|js|mjs|cjs|ts))$/.test(path);
export function requiresEditorialReview(type:SeoTaskType,files:EditorialFile[]):boolean{
  return ALWAYS.has(type)||!files.length||files.some(f=>!infrastructureOnly(f.filename)||(f.previous_filename!==undefined&&!infrastructureOnly(f.previous_filename)));
}
type Receipt={headSha:string;baseSha:string;decision:'pass'|'revise';files:string[];readerValue:string;sourceCheck:string;overlapCheck:string;surfaceCheck:string;limitations:string;revisionRequest?:string};
const meaningful=(v:unknown)=>typeof v==='string'&&v.trim().length>=12&&!/^(?:pass|ok|none|n\/a|checked|verified|問題なし|確認済み|合格|なし)[\s.!。]*$/i.test(v.trim());
function parse(body:unknown):Receipt|null{
  if(typeof body!=='string'||!body.startsWith(MARKER))return null;
  try{const v=JSON.parse(body.slice(MARKER.length));
    if(!v||!SHA.test(v.headSha)||!SHA.test(v.baseSha)||!['pass','revise'].includes(v.decision)||!Array.isArray(v.files)||!v.files.every((f:unknown)=>typeof f==='string')||!['readerValue','sourceCheck','overlapCheck','surfaceCheck','limitations'].every(k=>meaningful(v[k])))return null;
    if(v.decision==='revise'&&!meaningful(v.revisionRequest))return null;
    return v;
  }catch{return null;}
}
export function editorialMergeDecision(input:{headSha:string;baseSha:string;files:EditorialFile[];reviews:EditorialReview[];owner:string}):{status:'pass'|'wait'|'revise';reason:string;reviewId?:number}{
  if(!SHA.test(input.headSha)||!SHA.test(input.baseSha)||!input.files.length)return {status:'wait',reason:'exact review scope unavailable'};
  // A separate submitted GitHub review, not the Worker's handoff or PR body.
  // The repo owner's authenticated identity is trusted; the policy separately
  // prohibits Worker submission. This is operational separation, not proof of
  // two distinct humans or independent credentials.
  const trusted=input.reviews.filter(r=>r.user?.login?.toLowerCase()===input.owner.toLowerCase()&&r.author_association==='OWNER'&&r.commit_id===input.headSha&&r.submitted_at&&['COMMENTED','APPROVED','CHANGES_REQUESTED','DISMISSED'].includes(r.state));
  const sorted=trusted.sort((a,b)=>Date.parse(b.submitted_at!)-Date.parse(a.submitted_at!)||b.id-a.id);
  const current=sorted.find(r=>r.state==='CHANGES_REQUESTED'||r.state==='DISMISSED'||r.body?.startsWith(MARKER));
  if(!current)return {status:'wait',reason:'separate exact-head editorial review missing'};
  if(current.state==='DISMISSED')return {status:'wait',reason:'editorial review dismissed'};
  const receipt=parse(current.body);
  if(current.state==='CHANGES_REQUESTED'&&!receipt)return {status:'wait',reason:'owner requested changes; structured editorial review required'};
  if(!receipt||receipt.headSha!==input.headSha||receipt.baseSha!==input.baseSha)return {status:'wait',reason:'review missing or stale head/base'};
  const files=[...new Set(input.files.map(f=>f.filename))].sort();
  if(JSON.stringify([...new Set(receipt.files)].sort())!==JSON.stringify(files))return {status:'wait',reason:'review does not cover exact changed files'};
  if(receipt.decision==='revise')return {status:'revise',reason:receipt.revisionRequest!.slice(0,1000),reviewId:current.id};
  if(current.state==='CHANGES_REQUESTED')return {status:'wait',reason:'owner requested changes'};
  return {status:'pass',reason:'exact-head/base editorial receipt',reviewId:current.id};
}
