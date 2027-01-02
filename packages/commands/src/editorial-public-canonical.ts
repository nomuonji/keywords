import { createHash } from 'node:crypto';
import { Parser, type DefaultTreeAdapterMap } from 'parse5';
import { annotatedCollectionRoute, requiredPublicExtractorVersion } from './editorial-repair-queue.js';

// Public identity only, never a release or Clef receipt. No network, DB,
// credentials, site configuration, content extraction, or owner state.
const MAX_HTML = 256 * 1024;
const htmlNamespace = 'http://www.w3.org/1999/xhtml';
const structural = new Set(['html', 'head', 'body']);
const prohibited = new Set(['base', 'template', 'noscript']);
const asciiPath = /^\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\/?$/;
const mixedCaseAsciiPath = /^\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\/?$/;
const dns = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/;
type StartToken = Parameters<Parser<DefaultTreeAdapterMap>['onStartTag']>[0];
type EndToken = Parameters<Parser<DefaultTreeAdapterMap>['onEndTag']>[0];
type DoctypeToken = Parameters<Parser<DefaultTreeAdapterMap>['onDoctype']>[0];
type Span = { name: string; start: number; end: number };
type Opening = Span & { attrs: { name: string; value: string }[] };

// Observe tokens from the same standard parser that constructs the HTML
// tree. Some HTML recovery (duplicate body/head, ignored tags in select,
// stray end tags) is intentionally silent in parse5's onParseError callback.
// Do not use a parallel regex tokenizer or change the parser's raw-text state.
class ScopeParser extends Parser<DefaultTreeAdapterMap> {
  readonly starts: Opening[] = [];
  readonly ends: Span[] = [];
  readonly doctypes: Span[] = [];
  override onStartTag(token: StartToken): void {
    this.starts.push({ name: token.tagName.toLowerCase(),
      start: token.location?.startOffset ?? -1, end: token.location?.endOffset ?? -1,
      attrs: token.attrs.map(a => ({ name: a.name, value: a.value })) });
    super.onStartTag(token);
  }
  override onEndTag(token: EndToken): void {
    this.ends.push({ name: token.tagName.toLowerCase(),
      start: token.location?.startOffset ?? -1, end: token.location?.endOffset ?? -1 });
    super.onEndTag(token);
  }
  override onDoctype(token: DoctypeToken): void {
    this.doctypes.push({ name: token.name?.toLowerCase() ?? '',
      start: token.location?.startOffset ?? -1, end: token.location?.endOffset ?? -1 });
    super.onDoctype(token);
  }
}
const relation = (value: unknown) => typeof value === 'string'
  ? value.split(/[\t\n\f\r ]+/).filter(Boolean).map(v => v.toLowerCase()) : [];
const spanKey = (name: string, start: number, end: number) => name.toLowerCase() + ':' + start + ':' + end;
const validSpan = (t: Span, length: number) => Number.isSafeInteger(t.start) && Number.isSafeInteger(t.end) &&
  t.start >= 0 && t.end > t.start && t.end <= length;
function exactExpected(expected: string, pathPattern = asciiPath): boolean {
  try {
    const u = new URL(expected);
    return u.href === expected && u.protocol === 'https:' && !u.username && !u.password &&
      !u.port && !u.search && !u.hash && dns.test(u.hostname) &&
      u.hostname.length <= 253 && u.hostname.split('.').every(p => p.length <= 63) && pathPattern.test(u.pathname);
  } catch { return false; }
}

type DocumentRequirement = (document: DefaultTreeAdapterMap['document']) => boolean;

/** Prove one explicit, unambiguous canonical link inside the explicit head.
 * The existing public scope/Omiyage entry retains lowercase path validation. */
export function exactScopeCanonical(html: string, expected: string,
  requireDocument?: DocumentRequirement): boolean {
  return canonicalDocument(html, expected, exactExpected, requireDocument);
}

// The two Annotated World generators now emit a CollectionPage/ItemList
// identifying their actual linked cards. No marker-only or path-only bypass:
// validate the canonical, website metadata, complete card/link structure,
// and the existing index disclaimer. No other origin or reader is affected.
export function actualAnnotatedCollection(html:string,url:string):boolean {
  const route=annotatedCollectionRoute(url);if(!route)return false;
  return exactScopeCanonical(html,url,document=>{
    try{
      const walk=(n:any):any[]=>[n,...(n?.childNodes??[]).flatMap(walk)];
      const attr=(n:any,k:string):string|undefined=>n?.attrs?.find((a:any)=>a.name===k)?.value;
      const has=(n:any,c:string)=>attr(n,'class')?.split(/\s+/).includes(c)===true;
      const text=(n:any):string=>n?.nodeName==='#text'?n.value:(n?.childNodes??[]).map(text).join('');
      const all=walk(document), mains=all.filter(n=>n.tagName==='main');
      const visible=(n:any)=>attr(n,'hidden')===undefined&&attr(n,'inert')===undefined&&attr(n,'aria-hidden')!=='true'&&!/(?:display\s*:\s*none|visibility\s*:\s*hidden)/i.test(attr(n,'style')??'');
      if(mains.length!==1||attr(mains[0],'id')!=='main'||!has(mains[0],'platform-page')||has(mains[0],'reader-page')||!visible(mains[0]))return false;
      const meta=all.filter(n=>n.tagName==='meta'),og=meta.filter(n=>attr(n,'property')==='og:type');
      if(og.length!==1||attr(og[0],'content')!=='website'||meta.some(n=>(/^(?:robots|googlebot(?:-.+)?|bingbot(?:-.+)?)$/i.test(attr(n,'name')??'')||/^x-robots-tag$/i.test(attr(n,'http-equiv')??''))&&/(?:^|[\s,;:])(?:noindex|none)(?:$|[\s,;:])/i.test(attr(n,'content')??'')))return false;
      const main=walk(mains[0]), scripts=all.filter(n=>n.tagName==='script'&&attr(n,'type')==='application/ld+json');
      if(scripts.length!==1||!main.includes(scripts[0])||main.filter(n=>n.tagName==='h1').length!==1||
        !main.some(n=>n.tagName==='p'&&text(n).includes('事典ではありません')))return false;
      const x=JSON.parse(text(scripts[0])),list=x?.mainEntity,items=list?.itemListElement;
      const exact=(o:any,keys:string[])=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
      if(!exact(x,['@context','@type','url','name','mainEntity'])||x['@context']!=='https://schema.org'||x['@type']!=='CollectionPage'||x.url!==url||typeof x.name!=='string'||!x.name.trim()||
         !exact(list,['@type','itemListElement'])||list['@type']!=='ItemList'||!Array.isArray(items)||!items.length)return false;
      const roots=mains[0].childNodes?.filter((n:any)=>n.tagName)??[],headers=roots.filter((n:any)=>n.tagName==='header'&&has(n,'aw-room-head'));
      const sheets=roots.filter((n:any)=>n.tagName==='section'&&has(n,'aw-editorial-sheet'));
      const kickers=sheets.map((n:any)=>walk(n).find(c=>c.tagName==='p'&&has(c,'aw-section-kicker'))).map((n:any)=>n?text(n).trim():'');
      if(headers.length!==1||!roots.includes(scripts[0])||roots.some((n:any)=>n!==scripts[0]&&n!==headers[0]&&!(n.tagName==='section'&&(has(n,'browse-section')||has(n,'aw-editorial-sheet'))))||
        (route==='people'?kickers.length!==1||kickers[0]!=='PERSONAL ARCHIVE / 収録資料':
          kickers.length>2||new Set(kickers).size!==kickers.length||kickers.some((k:string)=>!['READING QUESTION / 読解の補助線','SOURCE NOTES / 出典のある注釈'].includes(k))))return false;
      const groups=main.filter(n=>n.tagName==='div'&&has(n,route==='people'?'document-grid':'occurrences'));
      if(groups.length!==1||!visible(groups[0])||!roots.some((n:any)=>n.tagName==='section'&&has(n,'browse-section')&&visible(n)&&(route==='people'||attr(n,'id')==='concept-occurrences')&&walk(n).includes(groups[0])))return false;
      const cards=all.filter(n=>n.tagName==='article'),group=walk(groups[0]);
      if(cards.length!==items.length||!cards.every(n=>group.includes(n)&&visible(n)&&has(n,route==='people'?'document-entry':'occurrence')&&!walk(n).some(n=>n.tagName==='h1')))return false;
      return items.every((item:any,i:number)=>{
        if(!exact(item,['@type','position','url','name'])||item['@type']!=='ListItem'||item.position!==i+1||typeof item.name!=='string'||!item.name.trim())return false;
        const u=new URL(item.url),reading=u.href===item.url&&u.origin==='https://the-annotated-world.pages.dev'&&!u.username&&!u.password&&!u.port&&/^\/read\/[a-z0-9]+(?:-[a-z0-9]+)*\/$/.test(u.pathname);
        if(!reading)return false;
        return walk(cards[i]).some(n=>n.tagName==='a'&&typeof attr(n,'href')==='string'&&new URL(attr(n,'href')!,url).href===item.url);
      });
    }catch{return false;}
  });
}

/** Qualification's exact proven canonical routes are case-sensitive. The
 * existing marker classifier is the sole exact-route roster; no alias or
 * other site can widen this wrapper, and its DOM requirement must narrow. */
export function exactQualificationCanonical(html: string, expected: string,
  requireDocument: DocumentRequirement): boolean {
  if (typeof requireDocument !== 'function') return false;
  return canonicalDocument(html, expected, candidate =>
    candidate.endsWith('/') && exactExpected(candidate, mixedCaseAsciiPath) &&
    requiredPublicExtractorVersion(candidate) === 'qualification-doc-body-v1',
    requireDocument);
}

/** The one observed empty Next client-render marker is allowed only in the
 * exact excluded neighbor module. This does not relax any general route. */
export function exactJobWorldProfileCanonical(html:string,expected:string,requireDocument:DocumentRequirement):boolean {
  if(typeof requireDocument!=='function')return false;
  return canonicalDocument(html,expected,c=>exactExpected(c)&&requiredPublicExtractorVersion(c)==='job-world-profile-v1',requireDocument,true);
}

// The already-owned Kokeniwa Japanese and English blog renderers and the
// Japanese fan-guide detail renderer emit the same exact stylesheet-only font
// fallback in explicit head. Never generalize noscript acceptance to other
// URLs, arbitrary raw text, or other HTML contexts.
const kokeniwaFontRawHref = 'https://fonts.googleapis.com/css2?family=M+PLUS+Rounded+1c:wght@500;800&amp;display=swap';
const kokeniwaFontHref = kokeniwaFontRawHref.replace('&amp;', '&');
const kokeniwaFontAsync = '<link rel="stylesheet" href="' + kokeniwaFontRawHref + '" media="print" onload="this.media=\'all\'">';
const kokeniwaFontInner = '<link rel="stylesheet" href="' + kokeniwaFontRawHref + '">';
// One observed owned EN grammar article emits duplicate no-JS answer
// panels. A bounded, exact quiz structure may include ONLY the raw-text
// duplicate of its adjacent, ordinary plain-text answer. This does not
// generalize arbitrary body noscript to other paths or renderers.
type QuizFallback = {token: Opening; end: Span; node: any};
function exactKokeniwaEnQuizFallbacks(html: string, expected: string, body: any, parser: ScopeParser): QuizFallback[] {
  if (expected !== 'https://en.kokeniwa.net/blog/english-sentence-structure/') return [];
  const is = (n: any, tag: string, attrs: Record<string,string>) =>
    n?.tagName === tag && n.namespaceURI === htmlNamespace && n.attrs?.length === Object.keys(attrs).length &&
    n.attrs.every((a: any) => !a.namespace && Object.hasOwn(attrs,a.name) && attrs[a.name] === a.value);
  const one = (parent: any, tag: string, attrs: Record<string,string>) => {
    const found = parent?.childNodes?.filter((n: any) => is(n,tag,attrs)) ?? [];
    return found.length === 1 ? found[0] : null;
  };
  // The ordinary answers must actually belong to the recognized visible
  // renderer, including its root and body (no hidden/inert/style overrides).
  if (!is(body.parentNode,'html',{lang:'ja'}) ||
      !is(body,'body',{class:'site-inner','data-section':'moss'})) return [];
  const main = one(body,'main',{tabindex:'-1',id:'main',class:'container container-wide'});
  const article = one(main,'article',{class:'topic-reading ke-article'});
  const grid = one(article,'div',{class:'ke-article-grid'});
  const reading = one(grid,'div',{class:'article-body'});
  const practice = one(reading,'section',{'aria-labelledby':'structure-practice'});
  const items = practice?.childNodes;
  if (!items || items.length < 3 || items.length > 10 || !is(items[0],'h2',{id:'structure-practice'}) || !is(items[1],'p',{})) return [];
  const starts = parser.starts.filter(t => t.name === 'noscript'), ends = parser.ends.filter(t => t.name === 'noscript');
  if (starts.length !== items.length-1 || ends.length !== items.length-1) return [];
  const result: QuizFallback[] = [];
  const plainText = (n: any, tag: string, attrs: Record<string,string>): string | null => {
    const leaf = n?.childNodes?.[0], loc = n?.sourceCodeLocation;
    if (!is(n,tag,attrs) || n.childNodes.length !== 1 || leaf?.nodeName !== '#text' ||
      !loc?.startTag || !loc?.endTag || !leaf.sourceCodeLocation ||
      !leaf.value || leaf.value.length > 512 || leaf.value !== html.slice(loc.startTag.endOffset,loc.endTag.startOffset) ||
      /[<>&\u0000-\u001f\u007f]/.test(leaf.value)) return null;
    return leaf.value;
  };
  const plainP = (n: any): string | null => {
    const value=plainText(n,'p',{}), loc=n?.sourceCodeLocation;
    return value && html.slice(loc.startTag.startOffset,loc.startTag.endOffset)==='<p>' &&
      html.slice(loc.endTag.startOffset,loc.endTag.endOffset)==='</p>' ? value : null;
  };
  if (!plainText(items[0],'h2',{id:'structure-practice'}) || !plainP(items[1])) return [];
  for (let i=0;i<items.length-2;i++) {
    const quiz = items[i+2], children = quiz?.childNodes, answerIndex=quiz?.attrs?.find((a: any)=>a.name==='data-answer')?.value;
    if (!['0','1','2'].includes(answerIndex) || !is(quiz,'div',{class:'quiz','data-quiz':'','data-answer':answerIndex}) ||
      !children || children.length !== 7 ||
      plainText(children[0],'h3',{}) !== '問題 '+(i+1) ||
      !plainText(children[1],'p',{class:'sentence-en',lang:'en'}) ||
      !plainText(children[2],'p',{class:'question-ja'}) ||
      !is(children[3],'ul',{class:'choices'}) || children[3].childNodes?.length!==3 ||
      !is(children[4],'p',{class:'verdict',role:'status'}) || children[4].childNodes?.length!==0) return [];
    const labels: string[]=[];
    for (let j=0;j<3;j++) {
      const li=children[3].childNodes[j], button=li?.childNodes?.[0];
      if (!is(li,'li',{}) || li.childNodes.length!==1 ||
        !is(button,'button',{type:'button',class:'choice','data-index':String(j)}) || button.childNodes?.length!==2 ||
        plainText(button.childNodes[0],'span',{class:'marker'})!=='ABC'[j]) return [];
      const label=plainText(button.childNodes[1],'span',{class:'label'});
      if (!label) return [];
      labels.push(label);
    }
    const panel=children[5], node=children[6];
    if (!is(panel,'div',{class:'answer-panel'}) || panel.childNodes?.length!==2 || !is(node,'noscript',{}) ||
      panel.parentNode!==quiz || node.parentNode!==quiz) return [];
    const answer=plainP(panel.childNodes[0]), reason=plainP(panel.childNodes[1]), loc=node.sourceCodeLocation,
      leaf=node.childNodes?.[0], panelEnd=panel.sourceCodeLocation?.endTag?.endOffset;
    if (answer!=='正解　'+labels[Number(answerIndex)] || !reason || !loc?.startTag || !loc?.endTag ||
      panelEnd!==loc.startTag.startOffset || node.childNodes?.length!==1 || leaf?.nodeName!=='#text' ||
      leaf.sourceCodeLocation?.startOffset!==loc.startTag.endOffset || leaf.sourceCodeLocation?.endOffset!==loc.endTag.startOffset) return [];
    const raw='<details><summary>解答と理由</summary><p>'+answer.slice(3)+'　'+reason+'</p></details>';
    if (leaf.value!==raw ||
      html.slice(loc.startTag.startOffset,loc.endTag.endOffset)!=='<noscript>'+raw+'</noscript>') return [];
    const token=starts.find(t=>t.start===loc.startTag.startOffset && t.end===loc.startTag.endOffset);
    const end=ends.find(t=>t.start===loc.endTag.startOffset && t.end===loc.endTag.endOffset);
    if (!token || token.attrs.length!==0 || !end) return [];
    result.push({token,end,node});
  }
  return result;
}

// The EN numeric translation exercise renderer intentionally exposes its
// free answer panel both with JS and via a fixed no-JS style rule. Accept
// only the actual scoped, literal fallback, never arbitrary body noscript.
const kokeniwaReadingFallback = '<p class="scope-note">JavaScriptが無効のため、選択操作の代わりに答えを表示しています。</p><style>.quiz .answer-panel{display:block}.quiz .choices,.quiz [data-reveal]{display:none}</style>';
const kokeniwaReadingNote = '<div class="note-box">\n<p>📘 この英文の<strong>詳しい解説</strong>は、Kindle版\n<a href="/books/#book-reading">『英文解釈トレーニング200問』</a>に収録しています。</p>\n</div>';
const kokeniwaReadingScope = '<p class="exercise-scope">答え・全文訳は無料。詳しい解説は<a href="/books/">書籍版</a>に収録しています。</p>';
function exactKokeniwaEnReadingFallbacks(html:string, expected:string, body:any, parser:ScopeParser):QuizFallback[] {
  const id=/^https:\/\/en\.kokeniwa\.net\/reading\/([1-9][0-9]*)\/$/.exec(expected)?.[1];
  if (!id) return [];
  const answerId='answer-'+id;
  const is=(n:any,tag:string,attrs:Record<string,string>)=>n?.tagName===tag && n.namespaceURI===htmlNamespace &&
    n.attrs?.length===Object.keys(attrs).length && n.attrs.every((a:any)=>!a.namespace&&Object.hasOwn(attrs,a.name)&&attrs[a.name]===a.value);
  const elements=(n:any)=>(n?.childNodes??[]).filter((c:any)=>c.nodeName!=='#text'||!/^\s*$/.test(c.value));
  const one=(parent:any,tag:string,attrs:Record<string,string>)=>{
    const found=elements(parent).filter((n:any)=>is(n,tag,attrs));return found.length===1?found[0]:null;
  };
  const plain=(n:any,tag:string,attrs:Record<string,string>)=>is(n,tag,attrs)&&n.childNodes?.length===1&&
    n.childNodes[0]?.nodeName==='#text'&&!!n.childNodes[0].value.trim();
  if (!is(body.parentNode,'html',{lang:'ja'})||!is(body,'body',{class:'site-inner','data-section':'reading'})) return [];
  const main=one(body,'main',{tabindex:'-1',id:'main',class:'container'});
  const quiz=one(main,'article',{class:'quiz'}), node=one(main,'noscript',{});
  const siblings=elements(main), i=siblings.indexOf(node), scope=siblings[i-1];
  const loc=node?.sourceCodeLocation, scopeLoc=scope?.sourceCodeLocation;
  if (!main||!quiz||!node||i<1||siblings[i+1]!==quiz||!is(scope,'p',{class:'exercise-scope'})||
      !scopeLoc?.startTag||!scopeLoc?.endTag||html.slice(scopeLoc.startTag.startOffset,scopeLoc.endTag.endOffset)!==kokeniwaReadingScope||
      !loc?.startTag||!loc?.endTag||scopeLoc.endTag.endOffset!==loc.startTag.startOffset) return [];
  const panel=one(quiz,'div',{class:'answer-panel',id:answerId}), panelItems=elements(panel), note=panelItems[2], noteLoc=note?.sourceCodeLocation;
  const question=one(quiz,'p',{class:'question-ja'}), sentence=one(quiz,'p',{class:'sentence-en',lang:'en'});
  const quizItems=elements(quiz), j=quizItems.indexOf(panel), revealWrap=quizItems[j-1], reveal=elements(revealWrap)[0];
  if (!panel||!plain(sentence,'p',{class:'sentence-en',lang:'en'})||!plain(question,'p',{class:'question-ja'})||
      j<2||j!==quizItems.length-1||quizItems[j-2]!==question||!is(revealWrap,'p',{})||elements(revealWrap).length!==1||
      !plain(reveal,'button',{type:'button',class:'reveal-btn','data-reveal':answerId})||
      reveal.childNodes[0].value!=='全文訳を表示'||
      !plain(panelItems[0],'h2',{})||panelItems[0].childNodes[0].value!=='全文訳'||!plain(panelItems[1],'p',{})||
      panelItems.length!==3||!is(note,'div',{class:'note-box'})||!noteLoc?.startTag||!noteLoc?.endTag||
      html.slice(noteLoc.startTag.startOffset,noteLoc.endTag.endOffset)!==kokeniwaReadingNote||
      parser.starts.filter(t=>t.attrs.some(a=>a.name==='id'&&a.value===answerId)).length!==1||
      parser.starts.filter(t=>t.attrs.some(a=>a.name==='data-reveal')).length!==1||
      ['quiz','answer-panel'].some(c=>parser.starts.filter(t=>t.attrs.some(a=>a.name==='class'&&a.value.split(/\s+/).includes(c))).length!==1)) return [];
  const starts=parser.starts.filter(t=>t.name==='noscript'),ends=parser.ends.filter(t=>t.name==='noscript');
  if (starts.length!==2||ends.length!==2||node.childNodes?.length!==1) return [];
  const leaf=node.childNodes[0], leafLoc=leaf?.sourceCodeLocation;
  if (leaf?.nodeName!=='#text'||leaf.value!==kokeniwaReadingFallback||
      leafLoc?.startOffset!==loc.startTag.endOffset||leafLoc?.endOffset!==loc.endTag.startOffset||
      html.slice(loc.startTag.startOffset,loc.endTag.endOffset)!=='<noscript>'+kokeniwaReadingFallback+'</noscript>') return [];
  const token=starts.find(t=>t.start===loc.startTag.startOffset&&t.end===loc.startTag.endOffset);
  const end=ends.find(t=>t.start===loc.endTag.startOffset&&t.end===loc.endTag.endOffset);
  return token&&token.attrs.length===0&&end?[{token,end,node}]:[];
}

// JP standalone quiz uses a literal non-content notice + no-JS style. Match
// the existing numeric URL, exact renderer, complete visible answer, and
// the fixed raw fallback. All other noscript remains prohibited.
const kokeniwaJpQuizFallback='<p class="scope-note">JavaScript is off, so the answer is shown below instead of the interactive quiz.</p><style>.quiz .answer-panel{display:block}.quiz .choices,.quiz [data-reveal]{display:none}</style>';
function exactKokeniwaJpQuizFallbacks(html:string,expected:string,body:any,parser:ScopeParser):QuizFallback[]{
  const id=/^https:\/\/ja\.kokeniwa\.net\/quiz\/([1-9][0-9]*)\/$/.exec(expected)?.[1];
  if(!id)return [];
  const answerId='answer-'+id;
  const is=(n:any,tag:string,attrs:Record<string,string>)=>n?.tagName===tag&&n.namespaceURI===htmlNamespace&&n.attrs?.length===Object.keys(attrs).length&&n.attrs.every((a:any)=>!a.namespace&&Object.hasOwn(attrs,a.name)&&attrs[a.name]===a.value);
  const elements=(n:any)=>(n?.childNodes??[]).filter((c:any)=>c.nodeName!=='#text'||!/^\s*$/.test(c.value));
  const plain=(n:any,tag:string,attrs:Record<string,string>)=>is(n,tag,attrs)&&n.childNodes?.length===1&&n.childNodes[0]?.nodeName==='#text'&&!!n.childNodes[0].value.trim();
  const txt=(n:any)=>n?.childNodes?.[0]?.value;
  const one=(parent:any,tag:string,attrs:Record<string,string>)=>{const found=elements(parent).filter((n:any)=>is(n,tag,attrs));return found.length===1?found[0]:null;};
  if(!is(body.parentNode,'html',{lang:'en'})||!is(body,'body',{class:'site-inner','data-section':'quiz'}))return [];
  // The literal quiz route is a website, not Article/Book metadata. Enforce
  // the same generic selection boundary: one H1, main and article globally,
  // and no structured-article marker that could select a different body.
  const head=elements(body.parentNode).find((n:any)=>n.tagName==='head');
  const og=parser.starts.filter(t=>t.name==='meta'&&t.attrs.some(a=>['property','name'].includes(a.name)&&a.value.trim().toLowerCase()==='og:type'));
  if(og.length!==1||!one(head,'meta',{property:'og:type',content:'website'})||
    /"@type"\s*:\s*(?:"(?:Article|BlogPosting|NewsArticle|TechArticle|Review|Book)"|\[[^\]]*"(?:Article|BlogPosting|NewsArticle|TechArticle|Review|Book)")/i.test(html)||
    ['main','article','h1'].some(tag=>parser.starts.filter(t=>t.name===tag).length!==1))return [];
  const main=one(body,'main',{tabindex:'-1',id:'main',class:'container'}), node=one(main,'noscript',{}), siblings=elements(main), i=siblings.indexOf(node), quiz=siblings[i+1], answerIndex=quiz?.attrs?.find((a:any)=>a.name==='data-answer')?.value, loc=node?.sourceCodeLocation, h1=siblings[1], h1loc=h1?.sourceCodeLocation;
  if(!main||!node||i!==2||siblings.length!==6||!plain(h1,'h1',{})||!h1loc?.startTag||!h1loc?.endTag||h1loc.endTag.endOffset-h1loc.startTag.startOffset>140||
    !['0','1','2','3'].includes(answerIndex)||!is(quiz,'article',{class:'quiz','data-quiz':'','data-answer':answerIndex})||!loc?.startTag||!loc?.endTag||loc.endTag.endOffset!==quiz.sourceCodeLocation?.startTag?.startOffset)return [];
  const q=elements(quiz), meta=elements(q[0]), level=meta[0]?.attrs?.[0]?.value, catHref=meta[1]?.attrs?.find((a:any)=>a.name==='href')?.value;
  if(q.length!==6||!is(q[0],'div',{class:'quiz-meta'})||meta.length!==3||!/^badge badge-n[1-5]$/.test(level??'')||!plain(meta[0],'span',{class:level})||!/^\/quiz\/category\/[a-z0-9_-]+\/$/.test(catHref??'')||!plain(meta[1],'a',{class:'badge badge-cat',href:catHref})||!plain(meta[2],'span',{class:'badge'})||!plain(q[1],'p',{class:'sentence-en',lang:'ja'})||!plain(q[2],'p',{class:'question-ja'})||!is(q[3],'ul',{class:'choices'})||!is(q[4],'p',{class:'verdict',role:'status'})||q[4].childNodes?.length!==0||!is(q[5],'details',{class:'quiz-review'}))return [];
  if(txt(h1)!=='Japanese Grammar Quiz — '+txt(meta[2]))return [];
  const bread=elements(siblings[0]), pager=elements(siblings[4]), back=elements(siblings[5]);
  if(!is(siblings[0],'nav',{class:'breadcrumbs','aria-label':'Breadcrumb'})||bread.length!==7||
    !plain(bread[0],'a',{href:'/'})||txt(bread[0])!=='Home'||!plain(bread[2],'a',{href:'/quiz/'})||txt(bread[2])!=='Quiz'||
    !plain(bread[4],'a',{href:catHref})||txt(bread[4])!==txt(meta[1])||
    ![1,3,5].every(k=>plain(bread[k],'span',{class:'sep'})&&txt(bread[k])==='/')||
    !plain(bread[6],'span',{'aria-current':'page'})||txt(bread[6])!=='No.'+id||
    !is(siblings[4],'nav',{class:'pager'})||pager.length<1||pager.length>2||
    !is(siblings[5],'p',{})||back.length!==1||!plain(back[0],'a',{href:'/quiz/'})||txt(back[0])!=='Back to all questions →')return [];
  const pagerKinds=new Set<string>();
  for(const a of pager){const kind=a?.attrs?.find((x:any)=>x.name==='class')?.value, n=Number(id)+(kind==='prev'?-1:1), parts=elements(a);
    if(!['prev','next'].includes(kind)||pagerKinds.has(kind)||n<1||!is(a,'a',{class:kind,href:'/quiz/'+n+'/'})||parts.length!==2||
      !plain(parts[0],'span',{class:'dir'})||txt(parts[0])!==(kind==='prev'?'← Previous':'Next →')||
      parts[1]?.nodeName!=='#text'||!parts[1].value.startsWith('No.'+n+' '))return [];
    pagerKinds.add(kind);
  }
  const choices=elements(q[3]);if(choices.length!==4)return [];
  let selected='';
  for(let k=0;k<4;k++){const li=choices[k], b=elements(li), parts=elements(b[0]);if(!is(li,'li',{})||b.length!==1||!is(b[0],'button',{type:'button',class:'choice','data-index':String(k)})||parts.length!==2||!plain(parts[0],'span',{class:'marker'})||txt(parts[0])!=='ABCD'[k]||!plain(parts[1],'span',{class:'label',lang:'ja'}))return [];if(String(k)===answerIndex)selected=txt(parts[1]);}
  const detail=elements(q[5]), panel=detail[1], items=elements(panel);
  if(detail.length!==2||!plain(detail[0],'summary',{})||!['Answer and explanation','Answer, explanation and another example'].includes(txt(detail[0]))||!is(panel,'div',{class:'answer-panel open',id:answerId}))return [];
  const pair=(j:number,heading:string,attrs:Record<string,string>={})=>plain(items[j],'h2',{})&&txt(items[j])===heading&&plain(items[j+1],'p',attrs);
  if(!pair(0,'Answer')||txt(items[1])!==selected||!pair(2,'Translation')||!pair(4,'Explanation'))return [];
  let j=6;
  if(txt(items[j])==='Why the alternatives differ'){if(!pair(j,'Why the alternatives differ'))return [];j+=2;}
  if(txt(items[j])==='Another example'){if(!pair(j,'Another example',{lang:'ja'})||!plain(items[j+2],'p',{}))return [];j+=3;}
  if(items[j]){const a=elements(items[j]);if(!is(items[j],'p',{class:'practice-crosslink'})||a.length!==1||!plain(a[0],'a',{href:'/reading/'+id+'/'}))return [];j++;}
  if(j!==items.length||parser.starts.filter(t=>t.attrs.some(a=>a.name==='id'&&a.value===answerId)).length!==1||['quiz','answer-panel'].some(c=>parser.starts.filter(t=>t.attrs.some(a=>a.name==='class'&&a.value.split(/\s+/).includes(c))).length!==1))return [];
  const starts=parser.starts.filter(t=>t.name==='noscript'),ends=parser.ends.filter(t=>t.name==='noscript'), leaf=node.childNodes?.[0], leafLoc=leaf?.sourceCodeLocation;
  if(starts.length!==2||ends.length!==2||node.childNodes?.length!==1||leaf?.nodeName!=='#text'||leaf.value!==kokeniwaJpQuizFallback||leafLoc?.startOffset!==loc.startTag.endOffset||leafLoc?.endOffset!==loc.endTag.startOffset||html.slice(loc.startTag.startOffset,loc.endTag.endOffset)!=='<noscript>'+kokeniwaJpQuizFallback+'</noscript>')return [];
  const token=starts.find(t=>t.start===loc.startTag.startOffset&&t.end===loc.startTag.endOffset), end=ends.find(t=>t.start===loc.endTag.startOffset&&t.end===loc.endTag.endOffset);
  return token&&token.attrs.length===0&&end?[{token,end,node}]:[];
}

// JP numeric translation exercises have the same fixed JS-off style and
// paired head font, but a distinct English-language reading renderer.
// Admit only the witnessed single translation body, not the quiz format or
// arbitrary reading routes. The visible normal body is still extracted unchanged.
const kokeniwaJpReadingScope='<p class="exercise-scope">English answers are free. Detailed explanations are in the <a href="/books/">book edition</a>.</p>';
const kokeniwaJpReadingNote='<div class="note-box"><p>📘 The Kindle edition includes detailed grammar and nuance explanations.</p><p><a class="follow-btn" href="https://www.amazon.com/dp/B0H8WJ25GS" rel="noopener" target="_blank">View Japanese Reading Training: 200 Questions on Amazon.com ↗</a> · <a href="/books/#book-reading">Book details →</a></p></div>';
function exactKokeniwaJpReadingFallbacks(html:string,expected:string,body:any,parser:ScopeParser):QuizFallback[]{
  const id=/^https:\/\/ja\.kokeniwa\.net\/reading\/([1-9][0-9]*)\/$/.exec(expected)?.[1];
  if(!id||!Number.isSafeInteger(Number(id)))return [];
  const answerId='answer-'+id;
  const is=(n:any,tag:string,attrs:Record<string,string>)=>n?.tagName===tag&&n.namespaceURI===htmlNamespace&&n.attrs?.length===Object.keys(attrs).length&&n.attrs.every((a:any)=>!a.namespace&&Object.hasOwn(attrs,a.name)&&attrs[a.name]===a.value);
  const elements=(n:any)=>(n?.childNodes??[]).filter((c:any)=>c.nodeName!=='#text'||!/^\s*$/.test(c.value));
  const plain=(n:any,tag:string,attrs:Record<string,string>)=>is(n,tag,attrs)&&n.childNodes?.length===1&&n.childNodes[0]?.nodeName==='#text'&&!!n.childNodes[0].value.trim();
  const txt=(n:any)=>n?.childNodes?.[0]?.value;
  const one=(parent:any,tag:string,attrs:Record<string,string>)=>{const found=elements(parent).filter((n:any)=>is(n,tag,attrs));return found.length===1?found[0]:null;};
  const literal=(n:any,raw:string)=>!!n?.sourceCodeLocation?.startTag&&!!n.sourceCodeLocation.endTag&&html.slice(n.sourceCodeLocation.startTag.startOffset,n.sourceCodeLocation.endTag.endOffset)===raw;
  if(!is(body.parentNode,'html',{lang:'en'})||!is(body,'body',{class:'site-inner','data-section':'reading'}))return [];
  // Website metadata and exactly one main/article/H1 retain the original
  // unknown-route body selection, rather than permitting another body.
  const head=elements(body.parentNode).find((n:any)=>n.tagName==='head');
  const og=parser.starts.filter(t=>t.name==='meta'&&t.attrs.some(a=>['property','name'].includes(a.name)&&a.value.trim().toLowerCase()==='og:type'));
  if(og.length!==1||!one(head,'meta',{property:'og:type',content:'website'})||
    /"@type"\s*:\s*(?:"(?:Article|BlogPosting|NewsArticle|TechArticle|Review|Book)"|\[[^\]]*"(?:Article|BlogPosting|NewsArticle|TechArticle|Review|Book)")/i.test(html)||
    ['main','article','h1'].some(tag=>parser.starts.filter(t=>t.name===tag).length!==1))return [];
  const main=one(body,'main',{tabindex:'-1',id:'main',class:'container'}),siblings=elements(main);
  const [bread,nav,h1,scope,node,quiz,continuation,pager,back]=siblings;
  if(!main||siblings.length!==9||!is(scope,'p',{class:'exercise-scope'})||!literal(scope,kokeniwaJpReadingScope)||
    !is(node,'noscript',{})||!is(quiz,'article',{class:'quiz'})||
    scope.sourceCodeLocation.endTag.endOffset!==node.sourceCodeLocation?.startTag?.startOffset||
    node.sourceCodeLocation?.endTag?.endOffset!==quiz.sourceCodeLocation?.startTag?.startOffset)return [];
  const h=elements(h1);
  if(!is(h1,'h1',{})||h.length!==2||h[0]?.nodeName!=='#text'||!h[0].value.startsWith('Japanese Reading: ')||!h[0].value.slice(18).trim()||
    !plain(h[1],'span',{class:'num'})||txt(h[1])!=='No.'+id)return [];
  const q=elements(quiz),meta=elements(q[0]),catHref=meta[0]?.attrs?.find((a:any)=>a.name==='href')?.value,category=txt(meta[0]);
  if(q.length!==5||!is(q[0],'div',{class:'quiz-meta'})||meta.length!==2||!/^\/reading\/category\/[a-z0-9-]+\/$/.test(catHref??'')||
    !plain(meta[0],'a',{class:'badge badge-cat',href:catHref})||!plain(meta[1],'span',{class:'badge'})||txt(meta[1])!=='Translation'||
    !plain(q[1],'p',{class:'sentence-en',lang:'ja'})||!plain(q[2],'p',{class:'question-ja'})||
    !is(q[3],'p',{})||elements(q[3]).length!==1||!plain(elements(q[3])[0],'button',{type:'button',class:'reveal-btn','data-reveal':answerId})||txt(elements(q[3])[0])!=='Show English answer'||
    !is(q[4],'div',{class:'answer-panel',id:answerId}))return [];
  const b=elements(bread),n=elements(nav),p=elements(pager),backItems=elements(back),c=elements(continuation);
  if(!is(bread,'nav',{class:'breadcrumbs','aria-label':'Breadcrumb'})||b.length!==7||
    !plain(b[0],'a',{href:'/'})||txt(b[0])!=='Home'||!plain(b[2],'a',{href:'/reading/'})||txt(b[2])!=='Reading'||
    !plain(b[4],'a',{href:catHref})||txt(b[4])!==category||
    ![1,3,5].every(k=>plain(b[k],'span',{class:'sep'})&&txt(b[k])==='/')||
    !plain(b[6],'span',{'aria-current':'page'})||txt(b[6])!=='No.'+id||
    !is(nav,'nav',{class:'section-nav','aria-label':'Reading options'})||n.length!==2||
    !plain(n[0],'a',{href:'/reading/','aria-current':'page'})||txt(n[0])!=='Sentence practice'||
    !plain(n[1],'a',{href:'/reading/articles/'})||txt(n[1])!=='Long readings'||
    !is(continuation,'section',{class:'note-box','aria-label':'Practice this category'})||c.length!==4||
    !plain(c[0],'h2',{})||txt(c[0])!=='Keep practising '+category||
    !plain(c[1],'p',{})||!/^Question [1-9][0-9]* of [1-9][0-9]* in this category\.$/.test(txt(c[1]))||
    !is(c[2],'p',{})||!is(c[3],'p',{})||elements(c[3]).length!==1||!plain(elements(c[3])[0],'a',{href:catHref})||txt(elements(c[3])[0])!=='All questions in this category'||
    !is(pager,'nav',{class:'pager','aria-label':'All questions'})||p.length<1||p.length>2||
    !is(back,'p',{})||backItems.length!==1||!plain(backItems[0],'a',{href:'/reading/'})||txt(backItems[0])!=='Back to all questions →')return [];
  const c2=elements(c[2]),nextPath=c2[0]?.attrs?.find((a:any)=>a.name==='href')?.value;
  if(!(c2.length===1&&/^\/reading\/[1-9][0-9]*\/$/.test(nextPath??'')&&plain(c2[0],'a',{class:'follow-btn','data-category-next':'',href:nextPath})&&txt(c2[0])==='Next in this category →')&&
     !(c2.length===3&&c2[0]?.nodeName==='#text'&&c2[0].value==='You are at the last question in this category. '&&plain(c2[1],'a',{href:catHref})&&txt(c2[1])==='Review the category'&&c2[2]?.nodeName==='#text'&&c2[2].value==='.' ))return [];
  const pagerKinds=new Set<string>();
  for(const a of p){const kind=a?.attrs?.find((x:any)=>x.name==='class')?.value,path=a?.attrs?.find((x:any)=>x.name==='href')?.value,other=/^\/reading\/([1-9][0-9]*)\/$/.exec(path??'')?.[1];
    if(!['prev','next'].includes(kind)||pagerKinds.has(kind)||!other||!Number.isSafeInteger(Number(other))||
      (kind==='prev'?Number(other)>=Number(id):Number(other)<=Number(id))||!plain(a,'a',{class:kind,href:path})||txt(a)!==(kind==='prev'?'← Previous':'Next →'))return [];
    pagerKinds.add(kind);
  }
  const panel=elements(q[4]);
  if((panel.length!==3&&panel.length!==4)||!plain(panel[0],'h2',{})||txt(panel[0])!=='Natural English'||!plain(panel[1],'p',{lang:'en'})||
    !is(panel[2],'div',{class:'note-box'})||!literal(panel[2],kokeniwaJpReadingNote))return [];
  if(panel[3]){const a=elements(panel[3]);if(!is(panel[3],'p',{class:'practice-crosslink'})||a.length!==1||!plain(a[0],'a',{href:'/quiz/'+id+'/'})||txt(a[0])!=='Review the grammar quiz for this sentence →')return [];}
  if(parser.starts.filter(t=>t.attrs.some(a=>a.name==='id'&&a.value===answerId)).length!==1||
    parser.starts.filter(t=>t.attrs.some(a=>a.name==='data-reveal')).length!==1||
    ['quiz','answer-panel'].some(c=>parser.starts.filter(t=>t.attrs.some(a=>a.name==='class'&&a.value.split(/\s+/).includes(c))).length!==1))return [];
  const loc=node?.sourceCodeLocation,starts=parser.starts.filter(t=>t.name==='noscript'),ends=parser.ends.filter(t=>t.name==='noscript'),leaf=node.childNodes?.[0],leafLoc=leaf?.sourceCodeLocation;
  if(!loc?.startTag||!loc?.endTag||starts.length!==2||ends.length!==2||node.childNodes?.length!==1||leaf?.nodeName!=='#text'||leaf.value!==kokeniwaJpQuizFallback||leafLoc?.startOffset!==loc.startTag.endOffset||leafLoc?.endOffset!==loc.endTag.startOffset||!literal(node,'<noscript>'+kokeniwaJpQuizFallback+'</noscript>'))return [];
  const token=starts.find(t=>t.start===loc.startTag.startOffset&&t.end===loc.startTag.endOffset),end=ends.find(t=>t.start===loc.endTag.startOffset&&t.end===loc.endTag.endOffset);
  return token&&token.attrs.length===0&&end?[{token,end,node}]:[];
}

// Exact fan-guide calculator's fixed user-visible JavaScript-off message.
// The public renderer emits this single form and fallback in the calculator
// section. Its complete literal form digest binds the reviewed shape,
// including ordinary controls, result, diagram and instructions. Nothing
// permits arbitrary noscript, alternative forms or a different route.
function exactKokeniwaJpBadgeGridFallback(html:string,expected:string,body:any,parser:ScopeParser):QuizFallback[]{
  if(expected!=='https://ja.kokeniwa.net/fans/ita-bag-sizes/')return [];
  const is=(n:any,tag:string,attrs:Record<string,string>)=>n?.tagName===tag&&n.namespaceURI===htmlNamespace&&n.attrs?.length===Object.keys(attrs).length&&n.attrs.every((a:any)=>!a.namespace&&Object.hasOwn(attrs,a.name)&&attrs[a.name]===a.value);
  const elements=(n:any)=>(n?.childNodes??[]).filter((c:any)=>c.nodeName!=='#text'||!/^\s*$/.test(c.value));
  const one=(parent:any,tag:string,attrs:Record<string,string>)=>{const found=elements(parent).filter((n:any)=>is(n,tag,attrs));return found.length===1?found[0]:null;};
  if(!is(body.parentNode,'html',{lang:'en'})||!is(body,'body',{class:'site-inner','data-section':'fans'})||
    ['main','article','form','h1'].some(tag=>parser.starts.filter(t=>t.name===tag).length!==1))return [];
  const main=one(body,'main',{tabindex:'-1',id:'main',class:'container'}), article=one(main,'article',{class:'fans fan-article'}),
    section=one(article,'section',{id:'calculator'}), form=one(section,'form',{id:'badge-grid',class:'fan-tool'}),
    node=one(form,'noscript',{}), floc=form?.sourceCodeLocation, loc=node?.sourceCodeLocation;
  if(!main||!article||!section||!form||!node||!floc?.startTag||!floc?.endTag||!loc?.startTag||!loc?.endTag||
    parser.starts.filter(t=>t.attrs.some(a=>a.name==='id'&&a.value==='calculator')).length!==1||
    parser.starts.filter(t=>t.attrs.some(a=>a.name==='id'&&a.value==='badge-grid')).length!==1||
    elements(form).at(-1)!==node||
    createHash('sha256').update(html.slice(floc.startTag.startOffset,floc.endTag.endOffset)).digest('hex')!=='9d84ced581681a3cc17ce86a05354445341aca3984d08e1a6c05b004a62de9ea')return [];
  const message='<p>JavaScript is off. Use the formula below or the worked example above; the interactive calculator requires JavaScript.</p>';
  const starts=parser.starts.filter(t=>t.name==='noscript'),ends=parser.ends.filter(t=>t.name==='noscript'),leaf=node.childNodes?.[0], leafLoc=leaf?.sourceCodeLocation;
  if(starts.length!==2||ends.length!==2||node.childNodes?.length!==1||leaf?.nodeName!=='#text'||leaf.value!==message||
    leafLoc?.startOffset!==loc.startTag.endOffset||leafLoc?.endOffset!==loc.endTag.startOffset||
    html.slice(loc.startTag.startOffset,loc.endTag.endOffset)!=='<noscript>'+message+'</noscript>')return [];
  const token=starts.find(t=>t.start===loc.startTag.startOffset&&t.end===loc.startTag.endOffset),end=ends.find(t=>t.start===loc.endTag.startOffset&&t.end===loc.endTag.endOffset);
  return token&&token.attrs.length===0&&end?[{token,end,node}]:[];
}

function exactKokeniwaHeadFontFallback(html: string, expected: string, head: any, parser: ScopeParser, quizFallbacks: QuizFallback[] = []): {token: Opening; node: any} | null {
  if (!/^https:\/\/(?:ja|en)\.kokeniwa\.net\/blog\/[a-z0-9_-]+\/$/.test(expected) &&
      !/^https:\/\/ja\.kokeniwa\.net\/fans\/[a-z0-9_-]+\/$/.test(expected) &&
      ((!/^https:\/\/en\.kokeniwa\.net\/reading\/[1-9][0-9]*\/$/.test(expected)&&!/^https:\/\/ja\.kokeniwa\.net\/quiz\/[1-9][0-9]*\/$/.test(expected)&&!/^https:\/\/ja\.kokeniwa\.net\/reading\/[1-9][0-9]*\/$/.test(expected))||quizFallbacks.length!==1)) return null;
  const starts = parser.starts.filter(t => t.name === 'noscript' && !quizFallbacks.some(q=>q.token===t));
  const ends = parser.ends.filter(t => t.name === 'noscript' && !quizFallbacks.some(q=>q.end===t));
  const nodes = head.childNodes?.filter((n: any) => n.tagName === 'noscript') ?? [];
  if (starts.length !== 1 || ends.length !== 1 || nodes.length !== 1) return null;
  const token = starts[0]!, end = ends[0]!, node = nodes[0];
  const loc = node.sourceCodeLocation, hloc = head.sourceCodeLocation;
  const text = node.childNodes?.[0], textLoc = text?.sourceCodeLocation;
  if (token.attrs.length !== 0 || node.attrs?.length !== 0 || node.namespaceURI !== htmlNamespace ||
    node.parentNode !== head || !loc?.startTag || !loc?.endTag ||
    loc.startTag.startOffset !== token.start || loc.startTag.endOffset !== token.end ||
    loc.endTag.startOffset !== end.start || loc.endTag.endOffset !== end.end ||
    token.start < hloc.startTag.endOffset || end.end > hloc.endTag.startOffset ||
    html.slice(token.start, token.end) !== '<noscript>' || html.slice(end.start, end.end) !== '</noscript>' ||
    html.slice(token.end, end.start) !== kokeniwaFontInner ||
    node.childNodes?.length !== 1 || text?.nodeName !== '#text' || text.value !== kokeniwaFontInner ||
    !textLoc || textLoc.startOffset !== token.end || textLoc.endOffset !== end.start) return null;

  // The fallback must have the same single explicit FONT link as its paired
  // existing nonblocking stylesheet, with no intervening markup or alias.
  const href = (attrs: { name: string; value: string }[]) => attrs.find(a => a.name === 'href')?.value;
  const links = parser.starts.filter(t => t.name === 'link' && href(t.attrs) === kokeniwaFontHref);
  if (links.length !== 1) return null;
  const linkToken = links[0]!;
  const attrs = linkToken.attrs;
  const value = (name: string) => attrs.find(a => a.name === name)?.value;
  const actual = head.childNodes?.filter((n: any) => n.tagName === 'link' &&
    n.sourceCodeLocation?.startTag?.startOffset === linkToken.start &&
    n.sourceCodeLocation?.startTag?.endOffset === linkToken.end) ?? [];
  if (attrs.length !== 4 || value('rel') !== 'stylesheet' || value('media') !== 'print' ||
    value('onload') !== "this.media='all'" || html.slice(linkToken.start, linkToken.end) !== kokeniwaFontAsync ||
    linkToken.start < hloc.startTag.endOffset || linkToken.end > token.start ||
    !/^[\t\n\f\r ]*$/.test(html.slice(linkToken.end, token.start)) ||
    actual.length !== 1 || actual[0].namespaceURI !== htmlNamespace || actual[0].parentNode !== head ||
    actual[0].attrs?.length !== attrs.length || attrs.some(a => !actual[0].attrs.some((b: any) => !b.namespace && b.name === a.name && b.value === a.value))) return null;
  return {token, node};
}

function canonicalDocument(html: string, expected: string,
  allowExpected: (expected: string) => boolean,
  requireDocument?: DocumentRequirement, allowJobNeighborTemplate=false): boolean {
  if (!html || Buffer.byteLength(html) > MAX_HTML || !allowExpected(expected)) return false;
  try {
    let errors = 0;
    const parser = new ScopeParser({ onParseError: () => { errors++; }, sourceCodeLocationInfo: true });
    parser.tokenizer.write(html, true);
    const doc = parser.document as any;
    if (errors || doc.mode !== 'no-quirks' ||
      [...parser.starts, ...parser.ends, ...parser.doctypes].some(t => !validSpan(t, html.length))) return false;
    const explicit = [
      ...parser.starts.filter(t => structural.has(t.name)).map(t => ({ ...t, kind: 'start' })),
      ...parser.ends.filter(t => structural.has(t.name)).map(t => ({ ...t, kind: 'end' })),
    ].sort((a, b) => a.start - b.start);
    const expectedStructure = ['start:html','start:head','end:head','start:body','end:body','end:html'];
    if (explicit.length !== 6 || explicit.some((t, i) => t.kind + ':' + t.name !== expectedStructure[i]) ||
      parser.doctypes.length !== 1 || parser.doctypes[0]!.name !== 'html' || parser.doctypes[0]!.end > explicit[0]!.start) return false;

    const roots = doc.childNodes?.filter((n: any) => n.tagName === 'html' && n.namespaceURI === htmlNamespace) ?? [];
    if (roots.length !== 1) return false;
    const root = roots[0];
    const heads = root.childNodes?.filter((n: any) => n.tagName === 'head' && n.namespaceURI === htmlNamespace) ?? [];
    const bodies = root.childNodes?.filter((n: any) => n.tagName === 'body' && n.namespaceURI === htmlNamespace) ?? [];
    if (heads.length !== 1 || bodies.length !== 1) return false;
    const head = heads[0], body = bodies[0];
    const rootLoc = root.sourceCodeLocation, headLoc = head.sourceCodeLocation, bodyLoc = body.sourceCodeLocation;
    const spans = [rootLoc?.startTag, headLoc?.startTag, headLoc?.endTag, bodyLoc?.startTag, bodyLoc?.endTag, rootLoc?.endTag];
    if (spans.some((loc, i) => !loc || loc.startOffset !== explicit[i]!.start || loc.endOffset !== explicit[i]!.end)) return false;

    // Check tokens even if the tree builder ignores them. There may be only
    // one canonical relation (one token, exact decoded absolute URL, literal
    // attributes rather than encoded spellings), no base/refresh/opaque
    // template contexts. HTML script contents are not start/end tags.
    const quizFallbacks = allowExpected === exactExpected ? [...exactKokeniwaEnQuizFallbacks(html, expected, body, parser), ...exactKokeniwaEnReadingFallbacks(html, expected, body, parser), ...exactKokeniwaJpQuizFallbacks(html,expected,body,parser), ...exactKokeniwaJpReadingFallbacks(html,expected,body,parser), ...exactKokeniwaJpBadgeGridFallback(html,expected,body,parser)] : [];
    const kokeniwaFont = allowExpected === exactExpected ? exactKokeniwaHeadFontFallback(html, expected, head, parser, quizFallbacks) : null;
    // The reviewed quiz exception is valid only with the existing exact head pair.
    if (quizFallbacks.length && !kokeniwaFont) return false;
    const rawCandidates: Opening[] = [];
    let jobTemplates=0;
    for (const t of parser.starts) {
      const attr = (name: string) => t.attrs.find(a => a.name === name)?.value;
      if (prohibited.has(t.name) && t !== kokeniwaFont?.token && !quizFallbacks.some(q=>q.token===t) && !(allowJobNeighborTemplate&&t.name==='template'&&++jobTemplates===1&&t.attrs.length===1&&attr('data-dgst')==='BAILOUT_TO_CLIENT_SIDE_RENDERING') || (t.name === 'meta' && attr('http-equiv')?.trim().toLowerCase() === 'refresh')) return false;
      if (t.name === 'link' && relation(attr('rel')).includes('canonical')) {
        if (relation(attr('rel')).length !== 1 || attr('href') !== expected || html.slice(t.start, t.end).includes('&')) return false;
        rawCandidates.push(t);
      }
    }
    if (rawCandidates.length !== 1) return false;
    const candidate = rawCandidates[0]!;

    // An explicit token must survive in the actual tree at that exact source
    // span. Silent ignored tokens, malformed adoption/reconstruction and
    // duplicate spans are not a proof. Implicit nodes without a token are
    // permissible apart from required html/head/body above.
    const opened = new Map<string, number>(), closed = new Map<string, number>();
    const note = (m: Map<string, number>, n: any, loc: any) => {
      if (typeof n.tagName === 'string' && loc) {
        const k = spanKey(n.tagName, loc.startOffset, loc.endOffset);
        m.set(k, (m.get(k) ?? 0) + 1);
      }
    };
    let matches = 0;
    const stack = [doc];
    while (stack.length) {
      const n = stack.pop()!;
      note(opened, n, n.sourceCodeLocation?.startTag);
      note(closed, n, n.sourceCodeLocation?.endTag);
      const attr = (name: string) => n.attrs?.find((a: any) => a.name === name && !a.namespace)?.value;
      const allowedNeighborTemplate=allowJobNeighborTemplate&&n.tagName==='template'&&n.parentNode?.tagName==='section'&&n.parentNode?.parentNode?.tagName==='article'&&
        n.parentNode.attrs?.some((a:any)=>a.name==='id'&&a.value==='neighbors')&&n.parentNode.attrs?.some((a:any)=>a.name==='class'&&a.value==='mt-10 atlas-network-section')&&
        n.parentNode.parentNode.attrs?.some((a:any)=>a.name==='class'&&a.value==='occupation-sheet')&&n.attrs?.length===1&&attr('data-dgst')==='BAILOUT_TO_CLIENT_SIDE_RENDERING'&&
        n.content?.childNodes?.length===0&&n.childNodes?.length===0;
      if (prohibited.has(n.tagName) && n !== kokeniwaFont?.node && !quizFallbacks.some(q=>q.node===n) && !allowedNeighborTemplate ||
        (n.tagName === 'meta' && typeof attr('http-equiv') === 'string' && attr('http-equiv').trim().toLowerCase() === 'refresh')) return false;
      if (n.tagName === 'link' && relation(attr('rel')).includes('canonical')) {
        matches++;
        const l = n.sourceCodeLocation?.startTag;
        if (n.namespaceURI !== htmlNamespace || n.parentNode !== head || !l ||
          l.startOffset !== candidate.start || l.endOffset !== candidate.end ||
          l.startOffset < headLoc.startTag.endOffset || l.endOffset > headLoc.endTag.startOffset ||
          attr('href') !== expected) return false;
      }
      if (Array.isArray(n.childNodes)) stack.push(...n.childNodes);
      if (n.content?.childNodes) stack.push(n.content);
    }
    // Additional caller proof may only narrow an already-proved canonical.
    // With no callback the original boolean contract is byte-for-byte equivalent.
    return matches === 1 &&
      parser.starts.every(t => opened.get(spanKey(t.name, t.start, t.end)) === 1) &&
      parser.ends.every(t => closed.get(spanKey(t.name, t.start, t.end)) === 1) &&
      (requireDocument === undefined || requireDocument(parser.document) === true);
  } catch { return false; }
}


// Historical owner-only Kokeniwa JP reading scope. This is deliberately
// separate from the native/V3 extractor: the reviewed older input was the
// article-body reading text, excluding the generated vocabulary aside.
// Reuse the strict canonical parser's actual DOM, no alternate parser or
// normalization fallback. Callers retain exact site/response/noindex guards.
export function legacyKokeniwaReadingBodySha(html: string, expected: string): string | null {
  if (!/^https:\/\/ja\.kokeniwa\.net\/blog\/[a-z0-9_-]+\/$/.test(expected)) return null;
  let result: string | null = null;
  const accepted = exactScopeCanonical(html, expected, document => {
    const nodes: any[] = [];
    const walk = (n: any) => { nodes.push(n); for (const c of n.childNodes ?? []) walk(c); };
    walk(document);
    const attr = (n: any, key: string) => n.attrs?.find((a: any) => !a.namespace && a.name === key)?.value;
    const classToken = (n: any, token: string) => (attr(n,'class') ?? '').split(/[\t\n\f\r ]+/).includes(token);
    const exactAttrs = (n: any, wanted: Record<string, string>) => Array.isArray(n.attrs) &&
      n.attrs.length === Object.keys(wanted).length && n.attrs.every((a: any) => !a.namespace && wanted[a.name] === a.value);
    const children = (n: any): any[] | null => {
      const out=[];
      for(const c of n.childNodes ?? []) {
        if(c.nodeName === '#text' && /^\s*$/.test(c.value ?? '')) continue;
        if(c.namespaceURI !== htmlNamespace || typeof c.tagName !== 'string') return null;
        out.push(c);
      }
      return out;
    };
    for(const n of nodes) if(n.tagName === 'meta' &&
      /^(?:robots|googlebot(?:-news)?)$/i.test((attr(n,'name') ?? '').trim()) &&
      /(?:^|[\s,;:])(?:noindex|none)(?:$|[\s,;:])/i.test(attr(n,'content') ?? '')) return false;
    const articles=nodes.filter(n=>n.tagName==='article'), grids=nodes.filter(n=>classToken(n,'ke-article-grid')),
      bodies=nodes.filter(n=>classToken(n,'article-body'));
    const article=articles[0],grid=grids[0],body=bodies[0],main=article?.parentNode;
    const topic=attr(article,'class');
    if(articles.length!==1 || !/^topic-[a-z0-9_-]+ ke-article$/.test(topic??'') || !exactAttrs(article,{class:topic}) ||
      main?.tagName!=='main' || !exactAttrs(main,{tabindex:'-1',id:'main',class:'container container-wide'}) ||
      main.parentNode?.tagName!=='body' || grids.length!==1 || grid.tagName!=='div' || grid.parentNode!==article ||
      !exactAttrs(grid,{class:'ke-article-grid'}) || bodies.length!==1 || body.tagName!=='div' ||
      body.parentNode!==grid || !exactAttrs(body,{class:'article-body'})) return false;
    const articleChildren=children(article),header=articleChildren?.[0];
    if(!articleChildren||articleChildren.length!==2||header?.tagName!=='header'||!exactAttrs(header,{class:'article-header'})||articleChildren[1]!==grid)return false;
    const g=children(grid);
    if(!g || !(g.length===1 && g[0]===body || g.length===2 && g[1]===body && g[0].tagName==='nav' &&
      exactAttrs(g[0],{class:'ke-toc','aria-label':'On this page'}))) return false;
    const content=children(body),vocab=content?.at(-1),box=vocab&&children(vocab);
    if(!content || !vocab || vocab.tagName!=='aside' || !exactAttrs(vocab,{class:'vocab-box','aria-label':'Vocabulary from this article'}) ||
      !box || box.length!==3 || box[0].tagName!=='h2' || box[1].tagName!=='ul' || !exactAttrs(box[1],{class:'vocab-list'}) ||
      box[2].tagName!=='p' || !exactAttrs(box[2],{class:'vocab-cta'})) return false;
    // Known actual reader elements/attributes only. Do not erase a newly
    // introduced body section, hidden node, or arbitrary aside/nav.
    const block=new Set(['div','h2','h3','p','ul','li','blockquote']), inline=new Set(['a','em','strong','ruby','rt','span']);
    let bad=false;
    const render=(n:any):string=>{
      if(n===vocab)return '';
      if(n.nodeName==='#text')return n.value??'';
      if(n.nodeName==='#comment')return '';
      const tag=n.tagName; let attrs=false;
      if(n===body)attrs=exactAttrs(n,{class:'article-body'});
      else if(tag==='h2'||tag==='h3'){const id=attr(n,'id');attrs=/^section-[a-f0-9]+$/.test(id??'')&&exactAttrs(n,{id});}
      else if(tag==='span'){const cls=attr(n,'class');attrs=['vb','vb-gloss'].includes(cls)&&exactAttrs(n,{class:cls});}
      else if(tag==='a'){const href=attr(n,'href');try{const u=new URL(href,expected);attrs=typeof href==='string'&&href.trim()===href&&!!href&&
        !/[\x00-\x20\x7f]/.test(href)&&['https:','http:'].includes(u.protocol)&&!u.username&&!u.password&&exactAttrs(n,{href});}catch{}}
      else attrs=tag!=='div'&&exactAttrs(n,{});
      if(n.namespaceURI!==htmlNamespace||!attrs||!block.has(tag)&&!inline.has(tag)){bad=true;return '';}
      const joined=(n.childNodes??[]).map(render).join('');
      return block.has(tag)?' '+joined+' ':joined;
    };
    const value=render(body).replace(/\s+/g,' ').trim();
    if(bad||value.length<180)return false;
    result=createHash('sha256').update(value).digest('hex');return true;
  });
  return accepted?result:null;
}
