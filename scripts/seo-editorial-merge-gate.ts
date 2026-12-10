import type { SeoTaskType } from '../packages/db/src/site-operations-schema.js';

export type EditorialReview = { id:number; body?:string|null; state:string; commit_id?:string; submitted_at?:string; user?:{login?:string}; author_association?:string };
export type EditorialFile = { filename:string; status?:string; previous_filename?:string; additions?:number; deletions?:number };
const MARKER='Editorial-Review: v1\n';
const SHA=/^[a-f0-9]{40}$/;
const ALWAYS = new Set<SeoTaskType>(['new_article','revise','merge','delete','site_expansion','data_expansion','schema_expansion']);
// Narrow exemption: only explicitly infrastructure-only files. Unknown files,
// generated data, layouts, scripts and templates can change public content.
const infrastructureOnly=(path:string)=>/^(?:(?:package-lock|pnpm-lock|yarn\.lock|bun\.lockb?)\.(?:json|yaml)|(?:package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?)|\.gitignore|\.npmrc|(?:eslint|prettier|tsconfig)(?:\.[^/]+)?\.(?:json|js|mjs|cjs|ts))$/.test(path);
// Owner-directed 2026-12-10: bounded existing-content repairs on known
// ordinary reference/leisure sites may proceed without a separate positive
// editorial receipt. This is a release policy, NOT a quality verdict.
// Unknown repos, additions/deletions/renames, generated templates, broad
// changes and high-stakes or human-review sites retain the mandatory gate.
const ordinaryArticleRepos=new Set([
  'nomuonji/bungu-blog','nomuonji/miai-no-atode',
  'nomuonji/book-discovery','nomuonji/kaerimichi-blog'
]);
// Yohaku includes high-stakes money/contract articles, so do not allowlist
// the whole content/posts tree. These existing pages discuss illustrative
// everyday choices with explicit arithmetic rather than legal/financial facts.
const ordinaryYohakuExamples=new Set([
  'content/posts/2026-08-29-yosan-wa-saki-ni-kimeteoku.md',
  'content/posts/2026-09-25-commute-time-vs-pay.md'
]);
const ordinaryWhiskyRepos=new Set(['nomuonji/whisky-media-jp','nomuonji/whisky-media-en']);
const sensitivePath=/(?:tax|refund|customs|legal|law|regulat|safety|health|medic|allerg|insurance|pension|loan|invest|contract|battery|child|minor|pregnan|jslma|compliance)/i;
export function boundedMaintenance(type:SeoTaskType,files:EditorialFile[],repo:string):boolean{
  if(!['revise','internal_links'].includes(type)||files.length!==1)return false;
  const f=files[0];
  if(f.status!=='modified'||f.previous_filename!==undefined||sensitivePath.test(f.filename))return false;
  if(!Number.isSafeInteger(f.additions)||!Number.isSafeInteger(f.deletions)||f.additions!<0||f.deletions!<0||f.additions!+f.deletions!>160)return false;
  const article=/^(?:src\/content\/(?:blog|articles)\/|docs\/)[A-Za-z0-9_./-]+\.mdx?$/.test(f.filename);
  const whisky=/^src\/content\/whiskies\/[A-Za-z0-9_-]+\.json$/.test(f.filename);
  return (ordinaryArticleRepos.has(repo)&&article)||(ordinaryWhiskyRepos.has(repo)&&whisky)||(repo==='nomuonji/yohaku-blog'&&ordinaryYohakuExamples.has(f.filename));
}
export function requiresEditorialReview(type:SeoTaskType,files:EditorialFile[],repo=''):boolean{
  if(boundedMaintenance(type,files,repo))return false;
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
export function editorialMergeDecision(input:{headSha:string;baseSha:string;files:EditorialFile[];reviews:EditorialReview[];owner:string;allowMissingReview?:boolean}):{status:'pass'|'wait'|'revise';reason:string;reviewId?:number}{
  if(!SHA.test(input.headSha)||!SHA.test(input.baseSha)||!input.files.length)return {status:'wait',reason:'exact review scope unavailable'};
  // A separate submitted GitHub review, not the Worker's handoff or PR body.
  // The repo owner's authenticated identity is trusted; the policy separately
  // prohibits Worker submission. This is operational separation, not proof of
  // two distinct humans or independent credentials.
  const trusted=input.reviews.filter(r=>r.user?.login?.toLowerCase()===input.owner.toLowerCase()&&r.author_association==='OWNER'&&r.submitted_at&&['COMMENTED','APPROVED','CHANGES_REQUESTED','DISMISSED'].includes(r.state));
  const sorted=trusted.sort((a,b)=>Date.parse(b.submitted_at!)-Date.parse(a.submitted_at!)||b.id-a.id);
  const current=sorted.find(r=>r.commit_id===input.headSha&&(r.state==='CHANGES_REQUESTED'||r.state==='DISMISSED'||r.body?.startsWith(MARKER)));
  // Optional positive receipts must never silently erase a requested revision,
  // including a review of a previous head. A fresh valid positive review can
  // clear that history; otherwise keep the task waiting or return revise.
  const adverse=sorted.find(r=>r.state==='CHANGES_REQUESTED'||r.state==='DISMISSED'||parse(r.body)?.decision==='revise');
  if(!current){
    if(input.allowMissingReview&&!adverse)return {status:'pass',reason:'separate positive receipt optional for owner-authorized bounded maintenance'};
    return {status:'wait',reason:adverse?'previous adverse editorial review requires fresh resolution':'separate exact-head editorial review missing'};
  }
  if(adverse&&sorted.indexOf(adverse)<sorted.indexOf(current))return {status:'wait',reason:'newer adverse editorial review requires resolution'};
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
