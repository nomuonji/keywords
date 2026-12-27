// Candidate integration module: packages/commands/src/editorial-sample-policy.ts.
// Pure, network-free. Caller retains existing body selector/privacy gate before
// passing independently established normalized visible text into V2.
export const CLEF_SAMPLE_POLICY_V1='bounded-excerpt-v1' as const;
export const CLEF_SAMPLE_POLICY_V2='full-if-fits-balanced-v2' as const;
export type ClefSamplePolicy=typeof CLEF_SAMPLE_POLICY_V1|typeof CLEF_SAMPLE_POLICY_V2;
export const CLEF_NATIVE_MAX_CODEPOINTS=1800;
export const CLEF_NATIVE_MAX_ITEMS=4;
export const CLEF_EXPANDED_MAX_BYTES=16000;
// This is the exact serialized reader-value-v3 payload overhead produced by
// my-portal/cloudDecision.js at blob f35d281928f26c9b1170c35e40846de40fe76b56.
// Regression must verify the exact active provider prompt/JSON shape. Never
// reinterpret a different rubric or response as this contract.
const READER_VALUE_V3_OVERHEAD=[0,1271,2496,3721,4946] as const;
const jsonTextBytes=(s:string)=>Buffer.byteLength(JSON.stringify(s),'utf8')-2;
const malformedUnicode=(s:string)=>/[\uD800-\uDFFF]/u.test(s);
export function knownSamplePolicy(value:unknown):ClefSamplePolicy|null {
  if(value===undefined||value===CLEF_SAMPLE_POLICY_V1)return CLEF_SAMPLE_POLICY_V1;
  return value===CLEF_SAMPLE_POLICY_V2?CLEF_SAMPLE_POLICY_V2:null;
}
export function readerValueV3ExpandedBytes(excerpts:readonly string[]):number|null{
  if(!Array.isArray(excerpts)||!excerpts.length||excerpts.length>CLEF_NATIVE_MAX_ITEMS)return null;
  let bytes:number=READER_VALUE_V3_OVERHEAD[excerpts.length];
  // for-of visits holes; sparse or malformed arrays must not produce a size proof.
  for(const t of excerpts){
    if(typeof t!=='string'||!t.trim()||malformedUnicode(t)||Array.from(t).length>CLEF_NATIVE_MAX_CODEPOINTS)return null;
    bytes+=jsonTextBytes(t);
  }
  return bytes;
}
export function v2ExcerptFromNormalizedBody(text:string):string|null {
  // Deliberately no HTML decoding, privacy bypass, hash or article authority.
  // Normalization and complete-body privacy validation remain in samplePlainBody.
  if(typeof text!=='string'||!text.trim()||text.replace(/\s+/g,' ').trim()!==text||malformedUnicode(text))return null;
  const points=Array.from(text);
  let excerpt=text;
  if(points.length>CLEF_NATIVE_MAX_CODEPOINTS){
    const third=Math.floor(points.length/3),mid=Math.floor(points.length/2),half=Math.min(280,Math.floor(third/2));
    excerpt=[points.slice(0,Math.min(650,third)).join(''),
             points.slice(mid-half,mid+half).join(''),
             points.slice(-Math.min(550,third)).join('')].join(' … ');
  }
  const bytes=readerValueV3ExpandedBytes([excerpt]);
  return bytes!==null&&bytes<=CLEF_EXPANDED_MAX_BYTES?excerpt:null;
}
export function packReaderValueV3<T extends {excerpt:string}>(samples:readonly T[]):T[][]|null {
  if(!Array.isArray(samples))return null;
  const groups:T[][]=[];
  let current:T[]=[];
  for(const row of samples){
    const singleton=readerValueV3ExpandedBytes([row?.excerpt]);
    if(singleton===null||singleton>CLEF_EXPANDED_MAX_BYTES)return null;
    const next=[...current,row],bytes=readerValueV3ExpandedBytes(next.map(x=>x.excerpt));
    if(bytes===null||bytes>CLEF_EXPANDED_MAX_BYTES){
      // A new group cannot change the sample text or order.
      if(!current.length)return null;
      groups.push(current);current=[row];
    }else current=next;
  }
  if(current.length)groups.push(current);
  return groups;
}
