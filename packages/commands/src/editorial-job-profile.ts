// Job World profile reading text. Only declared related-job/navigation
// modules may be omitted. A new/ambiguous article structure is not a score.
import {exactJobWorldProfileCanonical} from './editorial-public-canonical.js';
import type {DefaultTreeAdapterMap} from 'parse5';
type N=DefaultTreeAdapterMap['node'];
type E=DefaultTreeAdapterMap['element'];
const children=(n:any):N[]=>n.childNodes??[];
const el=(n:any):n is E=>typeof n?.tagName==='string';
const elems=(n:any):E[]=>children(n).filter(el);
const attr=(n:any,k:string):string|undefined=>n?.attrs?.find((a:any)=>!a.namespace&&a.name===k)?.value;
const exact=(n:any,tag:string,attrs:Record<string,string>={})=>n?.tagName===tag&&n.namespaceURI==='http://www.w3.org/1999/xhtml'&&n.attrs?.length===Object.keys(attrs).length&&Object.entries(attrs).every(([k,v])=>attr(n,k)===v);
const clazz=(n:any,tag:string,c:string)=>exact(n,tag,{class:c});
const norm=(s:string)=>s.replace(/\s+/g,' ').trim();
const words=(n:any):string=>n?.nodeName==='#text'?n.value??'':children(n).map(words).join(' ');
const rawText=(n:any):string=>n?.nodeName==='#text'?n.value??'':children(n).map(rawText).join('');
const label=(n:any,s:string)=>norm(rawText(n))===s;
const onlyElements=(n:any)=>children(n).every(c=>el(c)||c.nodeName==='#comment'||c.nodeName==='#text'&&!norm((c as any).value??''));
const descendants=(n:any,test:(x:any)=>boolean):any[]=>{const a:any[]=[];const walk=(x:any)=>{if(test(x))a.push(x);for(const c of children(x))walk(c);};walk(n);return a;};
const one=(n:any,test:(x:any)=>boolean)=>{const xs=descendants(n,test);return xs.length===1?xs[0]:null;};
const leaf=(n:any,tag:string)=>n?.tagName===tag&&elems(n).length===0&&!!norm(rawText(n));
const guidePaths=new Set(['/guides/airport-jobs','/guides/ground-handling-vs-maintenance','/guides/pilot-vs-controller','/guides/space-jobs','/guides/rocket-vs-satellite','/guides/traditional-crafts']);
const jobLink=(n:any)=>(n?.tagName==='a'&&/^\/jobs\/[a-z0-9-]+\?from=[a-z0-9-]+$/.test(attr(n,'href')??''));
const noindex=(doc:any)=>descendants(doc,n=>n.tagName==='meta').some(n=>{
 const name=(attr(n,'name')??'').toLowerCase().trim(),http=(attr(n,'http-equiv')??'').toLowerCase().trim();
 return (['robots','googlebot','bingbot'].includes(name)||/^(?:googlebot|bingbot)-/.test(name)||http==='x-robots-tag')&&
 (attr(n,'content')??'').toLowerCase().split(/[\s,;]+/).some(x=>x==='noindex'||x==='none');
});
function breadcrumb(n:E,name:string){
 const x=elems(n);
 return exact(n,'nav',{class:'atlas-breadcrumb','aria-label':'パンくずリスト'})&&onlyElements(n)&&x.length===5&&
 exact(x[0],'a',{href:'/'})&&label(x[0],'図鑑の地図')&&exact(x[1],'span')&&label(x[1],'／')&&
 exact(x[2],'a',{href:'/jobs'})&&label(x[2],'職業一覧')&&exact(x[3],'span')&&label(x[3],'／')&&exact(x[4],'span')&&label(x[4],name);
}
function cover(n:E,expectedSlug:string){
 if(!clazz(n,'header','occupation-cover atlas-illustrated-cover')||!onlyElements(n))return null;
 const p=elems(n);if(p.length!==4||!clazz(p[0],'div','atlas-profile-heading')||!clazz(p[1],'div','atlas-cover-art')||
 !clazz(p[2],'div','atlas-cover-copy')||!exact(p[3],'nav',{class:'atlas-profile-tabs','aria-label':'この職業の内容'}))return null;
 const heading=elems(p[0]),art=elems(p[1]),nav=elems(p[3]),h1=one(p[2],x=>x.tagName==='h1');
 if(heading.length!==2||!heading.every(x=>exact(x,'span')&&leaf(x,'span'))||!label(heading[0],'FIELD RECORD / '+expectedSlug.toUpperCase().replace(/-/g,' '))||
 !label(heading[1],'しごと図鑑の収録記録')||!onlyElements(p[0])||!onlyElements(p[1])||art.length!==1||art[0].tagName!=='img'||
 attr(art[0],'alt')!==norm(rawText(h1))+'の図鑑用イラスト・見出し画像'||!h1||!leaf(h1,'h1')||
 nav.length!==4||!onlyElements(p[3])||!nav.every((x,i)=>exact(x,'a',{href:['#occupation-story','#neighbors','#occupation-facets','#occupation-sources'][i]!})&&
 label(x,['仕事の内容 ↓','隣にある仕事 ↓','仕事の共通点 ↓','参考資料 ↓'][i]!)))return null;
 return {heading:p[0],copy:p[2],name:norm(rawText(h1))};
}
function comparison(n:E,name:string){
 const p=elems(n),d=elems(p[0]);
 return exact(n,'aside',{class:'edition-job-discovery','aria-label':'仕事の比較'})&&onlyElements(n)&&p.length===2&&exact(p[0],'div')&&onlyElements(p[0])&&d.length===2&&
 exact(d[0],'h2')&&label(d[0],'この仕事と、何が違う？')&&exact(d[1],'p')&&
 leaf(d[1],'p')&&norm(rawText(d[1])).startsWith('「'+name+'」と「')&&/^[^「」]+」を7つの視点で見比べられます。分類タグの共通点は、就業適性や転職の保証ではありません。$/.test(norm(rawText(d[1])).slice(('「'+name+'」と「').length))&&
 p[1].tagName==='a'&&/^\/compare\?a=[a-z0-9-]+&b=[a-z0-9-]+$/.test(attr(p[1],'href')??'')&&label(p[1],'比較室をひらく ↗');
}
function twoHops(n:E){
 const p=elems(n),intro=elems(p[0]),routes=elems(p[1]);
 if(!exact(n,'section',{class:'atlas-route-panel','aria-labelledby':'next-two-hops'})||!onlyElements(n)||p.length!==3||
 !clazz(p[0],'div','atlas-route-intro')||!onlyElements(p[0])||intro.length!==3||!exact(intro[0],'span')||!label(intro[0],'EXPLORATION / 2 STEPS')||
 !exact(intro[1],'h2',{id:'next-two-hops'})||!label(intro[1],'この仕事から、もう二歩。')||!exact(intro[2],'p')||
 !label(intro[2],'同じ業界の仕事とは限りません。図鑑に記録されたつながりを二つ続けてみると、別の仕事に出会えます。')||
 !clazz(p[1],'ol','atlas-route-grid')||!onlyElements(p[1])||!routes.length||
 !clazz(p[2],'p','atlas-route-disclaimer')||!label(p[2],'この経路は図鑑内のタグと関連づけに基づく探索例で、転職の順番や職業間の優劣を示すものではありません。'))return false;
 return routes.every((r,i)=>{
  const x=elems(r);if(!clazz(r,'li','atlas-route')||!onlyElements(r)||x.length!==4||!clazz(x[0],'span','atlas-route-id')||!label(x[0],'ROUTE '+String(i+1).padStart(2,'0')))return false;
  return x.slice(1).every((v,k)=>{const y=elems(v);return exact(v,'div')&&onlyElements(v)&&y.length===(k===0?2:3)&&
    clazz(y[0],'span','atlas-route-number')&&label(y[0],['いま','1歩目','2歩目'][k]!)&&
    (k===0?leaf(y[1],'strong'):jobLink(y[1])&&leaf(y[1],'a')&&leaf(y[2],'small'));});
 });
}
function guide(n:E){
 const p=elems(n),links=elems(p[1]);
 return clazz(n,'aside','mt-8 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-5')&&onlyElements(n)&&p.length===2&&
 clazz(p[0],'h2','font-bold')&&label(p[0],'この仕事を、ほかの仕事と比べる')&&clazz(p[1],'ul','mt-2 space-y-2')&&links.length>0&&
 onlyElements(p[1])&&links.every(x=>{const a=elems(x);return exact(x,'li')&&onlyElements(x)&&a.length===1&&leaf(a[0],'a')&&attr(a[0],'class')==='underline'&&guidePaths.has(attr(a[0],'href')??'');});
}
function networkSvg(n:E){
 const tags=new Set(['svg','text','line','g','rect','a','title','circle']);
 return attr(n,'aria-hidden')==='true'&&attr(n,'focusable')==='false'&&descendants(n,el).every(v=>
  v.namespaceURI==='http://www.w3.org/2000/svg'&&tags.has(v.tagName)&&
  (v.tagName!=='a'||/^\/jobs\/[a-z0-9-]+\?from=[a-z0-9-]+$/.test(attr(v,'href')??''))&&
  (['text','title'].includes(v.tagName)?leaf(v,v.tagName):onlyElements(v)));
}
function neighborDescription(n:E){
 const p=elems(n),head=elems(p[0]);
 return onlyElements(n)&&p.length===3&&clazz(p[0],'div','flex items-baseline gap-2')&&onlyElements(p[0])&&
 (head.length===2||head.length===3)&&exact(head[0],'span',{'aria-hidden':'true',class:'text-xl'})&&leaf(head[0],'span')&&
 clazz(head[1],'span','font-semibold')&&leaf(head[1],'span')&&
 (head.length===2||clazz(head[2],'span','rounded bg-[var(--accent-soft)] px-1.5 py-0.5 text-xs text-[var(--accent)]')&&leaf(head[2],'span'))&&
 clazz(p[1],'p','mt-1 text-sm text-[var(--muted)]')&&leaf(p[1],'p')&&
 clazz(p[2],'p','mt-2 text-xs text-[var(--muted)]')&&!!norm(rawText(p[2]))&&
 elems(p[2]).length<=1&&elems(p[2]).every(v=>v.tagName==='span'&&v.attrs.length===2&&attr(v,'class')==='mr-1'&&
 /^color:var\(--facet-[a-z-]+\)$/.test(attr(v,'style')??'')&&leaf(v,'span'));
}
function neighbor(n:E){
 const x=elems(n);
 if(!exact(n,'section',{class:'mt-10 atlas-network-section',id:'neighbors'})||!onlyElements(n)||
 !(x.length===4||x.length===5)||!clazz(x[0],'h2','text-xl font-bold')||!label(x[0],'ここから辿れる仕事')||
 !clazz(x[1],'p','mt-1 text-sm text-[var(--muted)]')||
 !label(x[1],'タグの重なりから自動で導き出した、隣にある仕事。 方向が同じものは、同じ角度でつながっています。'))return false;
 const graph=x[2],g=elems(graph),end=x.at(-1)!;
 if(!exact(graph,'div')||!onlyElements(graph)||g.length!==3||
 !clazz(g[0],'div','mt-4 flex flex-wrap gap-1.5')||!onlyElements(g[0])||!elems(g[0]).every(b=>b.tagName==='button'&&attr(b,'type')==='button'&&leaf(b,'button'))||
 !clazz(g[1],'div','-mx-4 sm:mx-0')||!onlyElements(g[1])||elems(g[1]).length!==1||elems(g[1])[0]?.tagName!=='svg'||attr(elems(g[1])[0],'class')!=='h-auto w-full ego-svg'||!networkSvg(elems(g[1])[0]!)||
 !clazz(g[2],'p','px-4 text-center text-xs text-[var(--muted)] sm:px-0')||!label(g[2],'丸をおすと、その仕事が中心になります。 線の上の言葉が、つながっている理由です。'))return false;
 if(x.length===5&&!(exact(x[3],'template',{'data-dgst':'BAILOUT_TO_CLIENT_SIDE_RENDERING'})&&(x[3] as any).content?.childNodes?.length===0))return false;
 if(!clazz(end,'ul','mt-4 grid gap-3 sm:grid-cols-2 atlas-neighbors')||!onlyElements(end))return false;
 return elems(end).length>0&&elems(end).every(li=>{
  const q=elems(li),card=elems(q[0]);return exact(li,'li')&&onlyElements(li)&&q.length===1&&jobLink(q[0])&&
  (attr(q[0],'class')??'').split(' ').includes('atlas-neighbor')&&onlyElements(q[0])&&card.length===2&&
  clazz(card[0],'div','atlas-neighbor-thumb')&&clazz(card[1],'div','atlas-neighbor-description')&&onlyElements(card[0])&&elems(card[0]).length===1&&elems(card[0])[0]?.tagName==='img'&&neighborDescription(card[1]!);
 });
}
function retained(n:E,role:'cover'|'text'){
 const allowed=new Set(['div','section','h1','h2','h3','h4','p','ul','ol','li','dl','dt','dd','span','a','strong','em','b','i','br','blockquote','code','pre','table','thead','tbody','tr','th','td']);
 return descendants(n,el).every(e=>{
   if((!allowed.has(e.tagName)&&!(e===n&&e.tagName==='aside'&&guide(e)))||e.namespaceURI!=='http://www.w3.org/1999/xhtml'||attr(e,'hidden')!==undefined||attr(e,'inert')!==undefined||
    /(?:^|\s)(?:hidden|sr-only|invisible)(?:\s|$)/.test(attr(e,'class')??''))return false;
   const aria=attr(e,'aria-hidden'),style=attr(e,'style');
   if(aria!==undefined&&aria!=='false'&&!(role==='cover'&&e.tagName==='span'&&attr(e,'class')==='text-5xl'&&aria==='true'))return false;
   if(style!==undefined&&!(e.tagName==='h3'&&/^color:var\(--facet-[a-z-]+\)$/.test(style)))return false;
   return true;
 });
}
function story(n:E){
 const x=elems(n);
 return exact(n,'div',{class:'atlas-profile-story',id:'occupation-story'})&&onlyElements(n)&&
 (x.length===2||x.length===3)&&x.every((v,i)=>v.tagName==='section'&&onlyElements(v)&&
 elems(v).length>=2&&elems(v)[0]?.tagName==='h2'&&label(elems(v)[0],['知られていないこと','どんな仕事か','どうやってなるか'][i]!)&&
 norm(words(v)).length>norm(rawText(elems(v)[0])).length+5);
}
function facets(n:E){
 const x=elems(n);
 return exact(n,'section',{class:'mt-10 atlas-profile-facets',id:'occupation-facets'})&&onlyElements(n)&&x.length===2&&
 clazz(x[0],'h2','text-xl font-bold')&&label(x[0],'この仕事を作っている要素')&&clazz(x[1],'div','mt-4 grid gap-4 sm:grid-cols-2')&&
 onlyElements(x[1])&&elems(x[1]).length>0&&elems(x[1]).every(g=>{const r=elems(g);return exact(g,'div')&&onlyElements(g)&&r.length===2&&leaf(r[0],'h3')&&r[1].tagName==='ul'&&onlyElements(r[1])&&elems(r[1]).length>0&&elems(r[1]).every(li=>{const q=elems(li);return exact(li,'li')&&onlyElements(li)&&q.length===1&&leaf(q[0],'a')&&/^\/tags\/[a-z0-9-]+\/[a-z0-9-]+$/.test(attr(q[0],'href')??'');});});
}
function sources(n:E){
 const x=elems(n);
 return exact(n,'section',{class:'mt-10 text-sm text-[var(--muted)] atlas-profile-sources',id:'occupation-sources'})&&onlyElements(n)&&x.length===3&&
 clazz(x[0],'h2','font-bold')&&label(x[0],'参考にしたもの')&&x[1].tagName==='ul'&&onlyElements(x[1])&&elems(x[1]).length>0&&
 elems(x[1]).every(li=>{const q=elems(li);return exact(li,'li')&&q.length===1&&leaf(q[0],'a')&&/^https?:\/\//.test(attr(q[0],'href')??'');})&&
 clazz(x[2],'p','mt-3')&&/^最終更新: \d{4}-\d\d-\d\d$/.test(norm(words(x[2])));
}
function qualification(n:E){
 const x=elems(n);
 return clazz(n,'section','mt-10 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-5')&&onlyElements(n)&&x.length===3&&
 clazz(x[0],'h2','text-sm font-bold text-[var(--accent)]')&&label(x[0],'🎓 この仕事の資格・試験を調べる')&&leaf(x[1],'p')&&leaf(x[2],'a')&&
 /^https:\/\/shikaku\.antonbase\.com\//.test(attr(x[2],'href')??'');
}
/** The complete current-job profile: hero, story, optional explicit guide,
 * all role facets, source citations/date, and qualification reference. Keep
 * page order. Exclude only the explicit breadcrumb/tabs, other-job comparison,
 * related two-hop routes and neighbor graph/navigation. */
export function jobWorldProfileText(html:string,url:string):string|null{
 let result:string|null=null;
 if(!exactJobWorldProfileCanonical(html,url,doc=>{
  if(noindex(doc))return false;
  const a=one(doc,n=>n.tagName==='article'),main=one(doc,n=>n.tagName==='main');
  if(!a||!main||a.parentNode!==main||!clazz(main,'main','atlas-main mx-auto max-w-5xl px-4 py-8')||!clazz(main.parentNode,'body','min-h-screen')||!exact(main.parentNode?.parentNode,'html',{lang:'ja'})||!onlyElements(main)||elems(main).length!==1||!clazz(a,'article','occupation-sheet')||!onlyElements(a))return false;
  const x=elems(a),slug=new URL(url).pathname.slice('/jobs/'.length);
  if(x.length<7||!exact(x[0],'script',{type:'application/ld+json'}))return false;
  const h=cover(x[2],slug);if(!h||!breadcrumb(x[1],h.name)||!retained(h.heading,'cover')||!retained(h.copy,'cover'))return false;
  let i=3;
  if(attr(x[i],'class')==='edition-job-discovery'){if(!comparison(x[i++]!,h.name))return false;}
  if(attr(x[i],'class')==='atlas-route-panel'){if(!twoHops(x[i++]!))return false;}
  const reading:E[]=[h.heading,h.copy];
  if(x[i]?.tagName==='aside'){if(!guide(x[i]!)||!retained(x[i]!,'text'))return false;reading.push(x[i++]!);}
  if(!x[i]||!story(x[i]!)||!retained(x[i]!,'text'))return false;reading.push(x[i++]!);
  if(!x[i]||!neighbor(x[i++]!))return false;
  if(!x[i]||!facets(x[i]!)||!retained(x[i]!,'text'))return false;reading.push(x[i++]!);
  if(attr(x[i],'id')==='occupation-sources'){if(!sources(x[i]!)||!retained(x[i]!,'text'))return false;reading.push(x[i++]!);}
  if(!x[i]||!qualification(x[i]!)||!retained(x[i]!,'text')||i+1!==x.length)return false;
  reading.push(x[i]!);result=norm(reading.map(words).join(' '));
  return !!result;
 }))return null;
 return result;
}
