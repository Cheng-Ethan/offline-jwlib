// Resolve a publication/verse link to a document, extract or Bible chapter
// before anything is opened.
async function openBibleVersions(versions,range,anchorEl){
  let first=null,titleData=null;const blocks=[];
  for(const v of versions){
    let r=null;
    try{r=await bibleRangeHtml(v,range)}
    catch(e){logDiag('warn','读取译本经文范围失败',{bookId:v&&v.id,book:range&&range.book,chapter:range&&range.chapter,message:e&&e.message||String(e)});blocks.push({v,html:''});continue}
    if(!r.html){if(!titleData&&r.data)titleData=r.data;blocks.push({v,html:''});continue}
    if(!first){first=v;titleData=r.data}
    blocks.push({v,html:r.html});
  }
  if(!blocks.some(b=>b.html)){say('没有经文正文','已检查本机导入的圣经译本，但没有找到这段经文的可显示正文。');return}
  // Keep each version in order. A version whose text cannot be read stays
  // visible with a short note instead of silently disappearing, so a data
  // problem is not mistaken for the version being missing from the app.
  const html=blocks.map(({v,html})=>html
    ?`<div class="bible-version-block"><h3>${safeText(v.displayTitle||v.title)}</h3>${html}</div>`
    :`<div class="bible-version-block bible-version-empty"><h3>${safeText(v.displayTitle||v.title)}</h3><p>${t('这个译本没有可显示的经文正文。')}</p></div>`
  ).join('');
  const tab=readerSessionTab||readerOriginSection||primarySection||'bible';
  const titleAction=async()=>{closeLinkPopover();await openBibleChapterReader(first.id,range.book,range.chapter,range.verse,tab)};
  await showLinkPopover(bibleRangeTitle(titleData,range),html,first,anchorEl,'',{onTitleClick:titleAction});
}

function normalizePubHref(value){
  let v=String(value||'').trim();
  if(!v)return '';
  if(/^p\//i.test(v))v='jwpub://'+v;
  else if(/^\/p\//i.test(v))v='jwpub:/'+v;
  return v;
}
function languageFallbackNotice(sourceLang,targetLang){
  if(!sourceLang||!targetLang||Number(sourceLang)===Number(targetLang))return '';
  return `<p class="language-fallback-note">当前语言版本没有这条内容，以下显示${safeText(contentLangName(targetLang))}版本。</p>`;
}
function publicationTargetFromExtract(extract){
  const raw=normalizePubHref(extract&&(extract.sourceLink||extract.link));
  const info=parsePublicationLink(raw);
  return {raw,docId:Number(info?.docId||extract?.refDocId||0),first:Number(info?.paragraph||extract?.refBegin||0),last:Number(info?.lastParagraph||extract?.refEnd||info?.paragraph||0)};
}
function publicationLinkKey(href){
  const info=parsePublicationLink(normalizePubHref(href));
  if(!info)return String(href||'').toLowerCase();
  return `${info.docId}:${info.paragraph||0}:${info.lastParagraph||0}`;
}
function extractMatchesLink(extract,parsed,originalHref){
  const info=publicationTargetFromExtract(extract);
  if(!info.docId||Number(info.docId)!==Number(parsed.docId))return false;
  if(originalHref&&info.raw&&publicationLinkKey(info.raw)===publicationLinkKey(originalHref))return true;
  if(parsed.paragraph){
    const reqFirst=Number(parsed.paragraph),reqLast=Number(parsed.lastParagraph||parsed.paragraph);
    if(info.first&&reqLast<info.first)return false;
    if(info.last&&reqFirst>info.last)return false;
  }
  return true;
}
function extractLinkScore(extract,parsed,originalHref,currentDocId,anchorPid){
  const info=publicationTargetFromExtract(extract);
  let score=0;
  if(originalHref&&info.raw&&publicationLinkKey(info.raw)===publicationLinkKey(originalHref))score+=1000;
  if(currentDocId&&String(extract.sourceDocId||0)===String(currentDocId))score+=400;
  if(anchorPid&&Number(extract.beginPid||0)===Number(anchorPid))score+=300;
  if(parsed.paragraph&&info.first){
    const reqLast=Number(parsed.lastParagraph||parsed.paragraph);
    if(info.first===Number(parsed.paragraph))score+=250;
    else if(!(info.last<Number(parsed.paragraph)||info.first>reqLast))score+=120;
  }
  if(extract.html)score+=20;
  score+=Math.min(80,Math.max(0,Number(extract.refEnd||0)-Number(extract.refBegin||0)));
  return score;
}
async function findBibleBookDocTarget(docId){
  const books=await allBooks(),candidates=[];
  if(currentBook&&currentBook.bibleStructure&&String(currentBook.id)===String(currentBibleId))candidates.push(currentBook);
  const saved=currentBibleId;
  for(const m of books){
    if(!m.bibleStructure)continue;
    if(candidates.some(c=>String(c.id)===String(m.id)))continue;
    candidates.push(m);
  }
  candidates.sort((a,b)=>{
    const rank=x=>String(x.id)===String(saved)?0:(currentBook&&x.lang===currentBook.lang?1:2);
    return rank(a)-rank(b);
  });
  for(const m of candidates){
    const hit=(m.bibleStructure.books||[]).find(b=>Number(b.textDocId)===Number(docId));
    if(hit)return {bookId:m.id,bookNum:Number(hit.num)};
  }
  const data=currentBook&&currentBook.bibleData;
  if(data&&data.docBooks&&data.docBooks[String(docId)])return {bookId:currentBook.id,bookNum:Number(data.docBooks[String(docId)])};
  return null;
}
function publicationLinkIsDocumentLink(pub){
  // A link with a paragraph range is a citation; when the publication packages
  // an Extract excerpt we show it in the popover. A link without a range names a
  // whole document (TOC entry, chapter, song), so it must open the body even when
  // the source markup also carries data-xtid. `data-xtid` only says an Extract
  // exists; it does not mean the target is not a real document.
  return !Number(pub&&pub.paragraph);
}
async function findExactExtract(pub,href,currentDocId,anchorPid){
  const sourceLang=Number(currentBook&&currentBook.lang)||0;
  const metas=await allBooks(),candidates=[];
  const add=(extract,book,meta)=>{
    if(!extractMatchesLink(extract,pub,href))return;
    let score=extractLinkScore(extract,pub,href,currentDocId,anchorPid);
    const targetLang=Number((meta&&meta.lang)||(book&&book.lang)||0)||0;
    if(!sourceLang||!targetLang||targetLang===sourceLang)score+=120;
    candidates.push({extract,book,meta,score});
  };
  for(const ex of (currentBook&&currentBook.extracts)||[])add(ex,currentBook,null);
  for(const m of metas){
    if(String(m.id)===String(currentBook?.id))continue;
    for(const link of (m.extractLinks||[]))add(link,null,m);
  }
  candidates.sort((a,b)=>b.score-a.score);
  for(const c of candidates){
    let book=c.book,extract=c.extract;
    if(c.meta){
      book=await loadBook(c.meta.id);
      extract=book&&(book.extracts||[]).find(x=>String(x.id)===String(c.extract.id));
    }
    if(extract)return {book:book||c.meta,extract,meta:c.meta};
  }
  return null;
}
async function findPublicationDocumentTarget(pub){
  if(!pub)return null;
  const metas=await allBooks();
  const metaById=new Map(metas.map(m=>[String(m.id),m]));
  const sourceLang=Number(currentBook&&currentBook.lang)||0;
  const sameLanguage=bookId=>String(bookId)===String(currentBook&&currentBook.id)||!sourceLang||Number((metaById.get(String(bookId))||{}).lang)===sourceLang;
  const anchor=pub.anchor||(pub.paragraph?`p${pub.paragraph}`:'');
  const targets=(pub.targets&&pub.targets.length?pub.targets:[pub]);
  for(const target of targets){
    const hits=await findDocsByMeps(target.docId);
    if(hits&&hits.length){
      const ordered=[
        ...hits.filter(h=>String(h.bookId)===String(currentBook?.id)),
        ...hits.filter(h=>sameLanguage(h.bookId)),
        ...hits
      ];
      const seen=new Set();
      for(const hit of ordered){
        const key=String(hit.bookId)+':'+String(hit.docId);
        if(seen.has(key))continue;seen.add(key);
        const full=(String(hit.bookId)===String(currentBook?.id)&&Array.isArray(currentBook.docs))?currentBook:await loadBook(hit.bookId);
        const found=full&&full.docs&&full.docs.find(d=>normMepsId(d.mepsId)===normMepsId(target.docId));
        if(full&&found)return {full,doc:found,anchor:target.paragraph?`p${target.paragraph}`:anchor};
      }
    }
    const bibleTarget=await findBibleBookDocTarget(target.docId);
    if(bibleTarget)return {bibleTarget};
  }
  return null;
}
