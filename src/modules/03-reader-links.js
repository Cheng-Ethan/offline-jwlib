async function openBibleVersions(versions,range,anchorEl){
  let html='',first=null,titleData=null;
  for(const v of versions){
    const r=await bibleRangeHtml(v,range);
    if(!r.html){if(!titleData&&r.data)titleData=r.data;continue}
    if(!first){first=v;titleData=r.data}
    html+=`<div class="bible-version-block"><h3>${safeText(v.displayTitle||v.title)}</h3>${r.html}</div>`;
  }
  if(!html){say('没有经文正文','已检查本机导入的圣经译本，但没有找到这段经文的可显示正文。');return}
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
async function openPublicationDocument(pub){
  const target=await findPublicationDocumentTarget(pub);if(!target)return false;
  if(target.bibleTarget){
    await openBibleChapterReader(target.bibleTarget.bookId,target.bibleTarget.bookNum,1,0,readerSessionTab||readerOriginSection||primarySection||'bible');
    return true;
  }
  await openDocInBook(target.full,target.doc.id,target.anchor);return true;
}
async function openPublicationDocumentInPopover(pub,anchorEl){
  const target=await findPublicationDocumentTarget(pub);if(!target)return false;
  if(target.bibleTarget){
    const full=await loadBook(target.bibleTarget.bookId);if(!full||!full.bibleData)return false;
    const range={book:target.bibleTarget.bookNum,chapter:1,verse:1,endChapter:1,endVerse:1};
    await openBibleVersions([full],range,anchorEl);
    return true;
  }
  await openDocInPopover(target.full,target.doc,anchorEl,target.anchor);
  return true;
}
async function openLinkedPublication(href){
  const pub=parsePublicationLink(normalizePubHref(href));
  if(!pub)return false;
  return await openPublicationDocument(pub);
}
async function publicationLinkResolvable(href){
  const pub=parsePublicationLink(normalizePubHref(href));
  if(!pub)return false;
  return !!(await findPublicationDocumentTarget(pub));
}
async function openPublicationReference(href,anchorEl,opts={}){
  const pub=parsePublicationLink(href);if(!pub)return false;
  if(lockEnabled()&&currentBook&&/^index$/i.test(String(currentBook.publicationType||''))){
    if(await tryIndexExtract(currentBook,href,anchorEl))return true;
  }
  const anchorPid=Number(anchorEl&&anchorEl.closest&&anchorEl.closest('[data-pid]')?.getAttribute('data-pid')||0);
  const currentDoc=currentBook&&currentBook.docs&&currentBook.docs[currentIndex];
  const currentDocId=currentDoc?currentDoc.id:0;
  const sourceLang=Number(currentBook&&currentBook.lang)||0;
  const wholeDoc=publicationLinkIsDocumentLink(pub);
  // A paragraph citation prefers the packaged excerpt (a temporary reference).
  // Without an excerpt it still jumps into the real document below.
  if(!wholeDoc){
    const exact=await findExactExtract(pub,href,currentDocId,anchorPid);
    if(exact){
      let html=exact.extract.html;
      if(!html&&(sourceFirstEnabled()||sourceReadEnabled())){
        const targetBook=exact.book||exact.meta;
        try{html=await sourceExtractHtml(targetBook&&targetBook.id,exact.extract.extractId||String(exact.extract.id||'').split(':')[0])}catch(e){}
      }
      if(html){
        const targetLang=Number((exact.meta&&exact.meta.lang)||(exact.book&&exact.book.lang)||0)||0;
        await openExtractInReader(exact.book||exact.meta,{...exact.extract,html},anchorEl,languageFallbackNotice(sourceLang,targetLang),{linkHref:href});
        return true;
      }
    }
  }
  // Whole-document links, and citations whose excerpt is not packaged, open the
  // target document. Inside a popover, stay in a popover instead of leaving the
  // current reading page.
  if(opts.inPopover){
    if(await openPublicationDocumentInPopover(pub,anchorEl))return true;
  }else if(await openPublicationDocument(pub))return true;
  // Some whole-document links exist only as an Extract (for example a song
  // packaged as an excerpt). Show that preview instead of a dead end.
  if(wholeDoc){
    const exact=await findExactExtract(pub,href,currentDocId,anchorPid);
    if(exact){
      const targetLang=Number((exact.meta&&exact.meta.lang)||(exact.book&&exact.book.lang)||0)||0;
      await openExtractInReader(exact.book,exact.extract,anchorEl,languageFallbackNotice(sourceLang,targetLang),{linkHref:href});
      return true;
    }
  }
  if(await tryIndexExtract(currentBook,href,anchorEl))return true;
  say('本地没有这条链接的正文',`出版物链接标识：${pub.prefix||''}:${pub.docId}\n目标段落：${pub.paragraph||'未指定'}\n已检查当前导入出版物的正文、圣经书卷文档和 Extract 摘录数据，但没有找到对应内容。没有尝试打开外部网页。`);
  return true;
}
async function openExtractInReader(book,extract,anchorEl,notice='',opts={}){
  const title=extract.captionText||String(extract.caption||'').replace(/<[^>]+>/g,' ').replace(/[\s\u200b]+/g,' ').trim()||t('链接内容');
  const linkHref=String(opts.linkHref||extract.sourceLink||extract.link||'');
  const publicationLink=!!parsePublicationLink(normalizePubHref(linkHref));
  const available=publicationLink?await publicationLinkResolvable(linkHref):false;
  const titleAction=available?async()=>{
    const ok=await openLinkedPublication(linkHref);
    if(!ok)say(t('相关链接'),t('本地没有这篇相关文章的正文。'));
  }:null;
  const popupOpts={onTitleClick:titleAction,titleDisabled:publicationLink&&!available};
  let html=extract.html;
  if(!html&&(sourceFirstEnabled()||sourceReadEnabled())){
    try{html=await sourceExtractHtml(book.id,extract.extractId||String(extract.id||'').split(':')[0])}catch(e){}
  }
  if(!html){
    await showLinkPopover(title,'<p>'+t('这条相关文章的正文没有保存在本机。')+'</p><p>'+t('它很可能是在旧版（0.5.1 及更早）导入的；旧版只保存了链接和标题，没有保存 Extract 正文。请重新导入这份 PUB，或从包含正文的备份恢复后再试。')+'</p>',book,anchorEl,'',popupOpts);
    return;
  }
  await showLinkPopover(title,(notice||'')+html,book,anchorEl,'',popupOpts);
}
async function openDocInPopover(book,doc,anchorEl,anchor='',notice=''){
  const titleAction=async()=>{await openDocInBook(book,doc.id)};
  const html=await ensureDocHtml(book,doc);
  await showLinkPopover(doc.title||t('文章章节'),(notice||'')+html,book,anchorEl,anchor,{onTitleClick:titleAction});
}
async function routeBibleChapterLink(href,anchorEl){
  const m=String(href||'').match(/^jwpub:\/\/c\/([A-Za-z0-9_-]+):(\d+)\/(\d+):(\d+)(?:-(\d+):(\d+))?(?:\$p\/([A-Za-z0-9_-]+):(\d+)\/([^#?]*))?/i);
  if(!m)return false;
  const docId=String(m[2]),chapter=Number(m[3]),verse=Number(m[4]);
  const noteDocId=Number(m[8]||0),notePars=String(m[9]||'');
  // `$p/...` alternatives point at the study note for this verse. Prefer that
  // imported note document over simply opening the Bible chapter.
  if(noteDocId){
    const noteHits=await findDocsByMeps(noteDocId);
    if(noteHits.length){
      const metas=await allBooks(),metaById=new Map(metas.map(x=>[String(x.id),x]));
      const sourceLang=Number(currentBook&&currentBook.lang)||0;
      const allowed=[...noteHits].sort((a,b)=>{
        const aSame=String(a.bookId)===String(currentBook?.id)||Number((metaById.get(String(a.bookId))||{}).lang)===sourceLang;
        const bSame=String(b.bookId)===String(currentBook?.id)||Number((metaById.get(String(b.bookId))||{}).lang)===sourceLang;
        return (aSame?0:1)-(bSame?0:1);
      });
      for(const preferred of allowed){
        const full=await loadBook(preferred.bookId);
        const target=full&&(full.docs||[]).find(d=>normMepsId(d.mepsId)===normMepsId(noteDocId));
        if(full&&target){
          const first=Number((notePars.match(/^(\d+)/)||[])[1]||0);
          const targetLang=Number((metaById.get(String(preferred.bookId))||full).lang)||0;
          await openDocInPopover(full,target,anchorEl,first?`p${first}`:'',languageFallbackNotice(sourceLang,targetLang));
          return true;
        }
      }
    }
  }
  const data=currentBook&&currentBook.bibleData||null;
  let bookNum=data&&data.docBooks?Number(data.docBooks[docId]||0):0;
  let bookId=currentBibleId||(data&&currentBook?currentBook.id:null);
  if(!bookNum){
    const bibleTarget=await findBibleBookDocTarget(Number(docId));
    if(bibleTarget){bookNum=bibleTarget.bookNum;bookId=bibleTarget.bookId}
  }
  if(!bookNum){
    const hits=await findDocsByMeps(Number(docId));
    const hit=hits.find(h=>String(h.bookId)===String(bookId))||hits.find(h=>h.bookId===currentBook?.id)||hits[0];
    if(hit){bookNum=Number(hit.chapterNumber||0);bookId=hit.bookId}
  }
  if(!bookNum||!bookId)return false;
  await openBibleChapterReader(bookId,bookNum,chapter,verse,readerSessionTab||readerOriginSection||primarySection||'bible');
  return true;
}
async function routeCommentaryLink(href,anchorEl){
 const nums=(String(href).match(/\d+/g)||[]).map(Number),books=await allBooks();
 const sourceLang=Number(currentBook&&currentBook.lang)||0;
 const sameLang=m=>String(m.id)===String(currentBook?.id)||!sourceLang||Number(m.lang)===sourceLang;
 const ordered=[...books].sort((a,b)=>(sameLang(a)?0:1)-(sameLang(b)?0:1));
 for(const m of ordered){
  if(!m.hasCommentaries||!sameLang(m))continue;
  const aux=await getBookAux(m.id,m.gen);const rows=(aux&&aux.commentaries)||[];if(!rows.length)continue;
  let found=rows.find(x=>nums.includes(Number(x.id))||nums.includes(Number(x.commentaryMepsDocumentId)));
  if(!found&&rows.length===1)found=rows[0];
  if(found){
   let html=found.html;
   if(!html&&(sourceFirstEnabled()||sourceReadEnabled())){try{html=await sourceCommentaryHtml(m.id,found)}catch(e){}}
   await showLinkPopover(found.label||t('研究注释'),languageFallbackNotice(sourceLang,m.lang)+(html||'<p>'+t('这条注释没有可显示的正文。')+'</p>'),{...m,...(aux||{})},anchorEl);return;
  }
 }
 for(const m of ordered){
  if(!m.hasExtracts)continue;
  const hit=(m.extractLinks||[]).find(x=>String(x.link||'').toLowerCase()===String(href).toLowerCase());
  if(!hit)continue;
  const aux=await getBookAux(m.id,m.gen)||{};
  const ex=(aux.extracts||[]).find(x=>String(x.id)===String(hit.id));
  if(ex){await openExtractInReader({...m,...aux},ex,anchorEl,languageFallbackNotice(sourceLang,m.lang));return;}
 }
 say('本地没有对应的研究注释',`链接：${href}\n\n已检查本机导入出版物中的 ParagraphCommentary、VerseCommentary 和 Extract 数据，但没有找到能够可靠匹配的注释。没有尝试联网。若你能提供包含这条链接的 PUB 样本，可以进一步确认它的具体地址结构。`);
}
async function routeJwpubLink(href,anchorEl,opts={}){
  href=normalizePubHref(href);
  const pub=parsePublicationLink(href);
  if(pub){await openPublicationReference(href,anchorEl,opts);return}
  const bible=parseBibleLink(href);
  if(bible){
    const books=await allBooks();
    const versions=orderedBibles(books);
    const selected=versions.find(v=>v.id===currentBibleId)||(currentBook&&currentBook.bibleData?versions.find(v=>v.id===currentBook.id):null);
    if(!versions.length){
      for(const m of books){
        if(!m.hasExtracts)continue;
        const hit=(m.extractLinks||[]).find(x=>String(normalizePubHref(x.link)).toLowerCase()===String(href||'').toLowerCase());
        if(!hit)continue;
        const full=await loadBook(m.id);
        const extract=full&&(full.extracts||[]).find(x=>String(x.id)===String(hit.id));
        if(extract){await openExtractInReader(full,extract,anchorEl);return;}
      }
      const info=currentBook?.databaseInfo||{};
      const ref=`${bible.book}:${bible.chapter}:${bible.verse}${bible.endChapter!==bible.chapter?`–${bible.endChapter}:${bible.endVerse}`:bible.endVerse!==bible.verse?`–${bible.endVerse}`:''}`;
      const hasLinkInfo=(info.bibleLinkRows||0)>0;
      const detail=hasLinkInfo
        ?`\n\n当前这本出版物的 SQLite 已经包含 ${info.bibleLinkRows} 条圣经链接${info.bibleCitationRows?`，以及 ${info.bibleCitationRows} 条 BibleCitation 记录`:''}。链接地址本身已经足以识别经文位置。`
        :`\n\n当前出版物没有检测到独立的 BibleVerse 正文表。`;
      const verseText=info.bibleVerseRows
        ?`检测到 BibleVerse 表 ${info.bibleVerseRows} 条，但暂未找到可用的对应版本索引。`
        :`但没有检测到 BibleVerse 正文数据（${info.bibleVerseRows||0} 条）。`;
      say('已识别经文位置，但本地没有经文正文',`圣经版本：${bible.version}\n经文位置：${ref}${detail}\n\n这里缺少的不是链接，而是可显示的经文正文。PUB 的普通出版物可以保存经文链接和引用关系；圣经正文通常保存在圣经 PUB 自己的 BibleVerse / BibleChapter 表中。\n\n数据库检查：Hyperlink ${info.hyperlinkRows||0} 条；圣经链接 ${info.bibleLinkRows||0} 条；BibleCitation ${info.bibleCitationRows||0} 条；BibleVerse ${info.bibleVerseRows||0} 条；BibleChapter ${info.bibleChapterRows||0} 条。\n${verseText}\n\n导入一次相应语言/版本的圣经 PUB 后，其他出版物的经文链接就可以共用这份本地经文数据。`);
      return;
    }
    const readingBible=!!(currentBook&&(currentBook.bibleData||currentBook.hasBible));
    const chosen=readingBible?(currentBook&&currentBook.bibleData?[currentBook]:(selected?[selected]:versions)):(versions);
    await openBibleVersions(chosen,bible,anchorEl);return;
  }
  if(/^jwpub:\/\/c\//i.test(String(href||''))){if(!(await routeBibleChapterLink(href,anchorEl))){await routeCommentaryLink(href,anchorEl)}return;}
  say('暂不支持的内部链接','当前版本无法识别这个 PUB 内部链接格式。已支持出版物段落链接和圣经经文链接；研究注释会在本地出版物包含对应 Commentary 数据时尝试预览。');
}
function verseLocationForId(data,id){
  if(!data||!data.chapters)return null;
  for(const [key,ch] of Object.entries(data.chapters)){
    const first=Number(ch.firstVerseId),last=Number(ch.lastVerseId);
    if(id>=first&&id<=last){const p=key.split(':'),label=Number(String(data.verseRows?.[data.verseIndex?.[id]]?.label||'').trim());return {b:Number(p[0]),c:Number(p[1]),v:label||(id-Number(ch.firstNumberedVerseId||first)+1)}}
  }
  return null;
}
function verseContext(el){
  if(!el||!currentBook||currentIndex<0)return null;
  const d=currentBook.docs[currentIndex];if(!d)return null;
  const data=currentBook.bibleData||{};
  const docMatch=String(d.id||'').match(/^bible-(\d+)-(\d+)$/);
  let bookNum=docMatch?Number(docMatch[1]):Number(d.chapterNumber||0),chapter=docMatch?Number(docMatch[2]):0,verseNum=0;
  const vm=String(el.id||'').match(/^v(\d+)-(\d+)-(\d+)/);
  if(vm){bookNum=Number(vm[1]);chapter=Number(vm[2]);verseNum=Number(vm[3])}
  else{
    const id=Number(el.getAttribute('data-bible-verse')||0);
    if(id){const loc=verseLocationForId(data,id);if(loc){bookNum=loc.b;chapter=loc.c;verseNum=loc.v}}
  }
  if(!bookNum||!chapter||!verseNum)return null;
  const ri=data.verseIndex?.[Number(el.getAttribute('data-bible-verse')||0)],row=ri===undefined?null:data.verseRows?.[ri];
  const label=String(verseNum);
  return {el,d,data,bookNum,chapter,verseNum,label,key:`${bookNum}:${chapter}:${verseNum}`};
}
function verseNodeMatchesContext(node,ctx){
  if(!node||!ctx)return false;
  const wanted=`${ctx.bookNum}:${ctx.chapter}:${ctx.verseNum}`;
  const raw=node.getAttribute&&node.getAttribute('data-bible-verse');
  if(raw&&(node.classList&&node.classList.contains('bible-verse'))){
    const loc=verseLocationForId(ctx.data,Number(raw));
    return !!loc&&`${loc.b}:${loc.c}:${loc.v}`===wanted;
  }
  const m=String(node.id||'').match(/^v(\d+)-(\d+)-(\d+)(?:[^\d]|$)/);
  if(m)return `${Number(m[1])}:${Number(m[2])}:${Number(m[3])}`===wanted;
  if(raw){
    const loc=verseLocationForId(ctx.data,Number(raw));
    return !!loc&&`${loc.b}:${loc.c}:${loc.v}`===wanted;
  }
  return false;
}
// A verse can be split into several .v spans (poetry, line-by-line layout).
// Selecting any line must mark and read the whole verse, not that line alone.
function verseElementsForContext(ctx){
  const fallback=ctx&&ctx.el?[ctx.el]:[];
  if(!ctx)return fallback;
  const scope=ctx.el&&ctx.el.closest?ctx.el.closest('.publication-content')||hlRoot()||$('article'):hlRoot()||$('article');
  if(!scope)return fallback;
  const out=[];
  scope.querySelectorAll('.v,.bible-verse').forEach(node=>{if(verseNodeMatchesContext(node,ctx))out.push(node)});
  return out.length?out:fallback;
}
function showVerseActions(el,rect){
  const region=el&&el.closest?el.closest('.bible-verse,.v')||el:el;
  const ctx=verseContext(region);if(!ctx)return;
  showContextActions({kind:'verse',ctx},rect||region.getBoundingClientRect());
}
function blockActionCandidate(target){
  const el=target&&target.nodeType===1?target:(target&&target.parentElement);
  if(!el||!el.closest)return null;
  if(el.closest('a,button,input,textarea,select,.hl,.hl-note-mark,.fn,.m[data-mid]'))return null;
  const block=el.closest('p,li,blockquote,h1,h2,h3,h4,[data-pid]');
  if(!block||!hlRoot().contains(block))return null;
  if(block.closest('.v,.bible-verse'))return null;
  if(block.matches('[data-pid],li,blockquote')&&block.querySelector('p,li,blockquote,[data-pid]'))return null;
  if(!visibleText(block).trim())return null;
  return block;
}
function pointInsideRect(x,y,rect,pad){
  if(!rect)return false;
  const p=Number.isFinite(pad)?pad:1;
  return x>=rect.left-p&&x<=rect.right+p&&y>=rect.top-p&&y<=rect.bottom+p;
}
function caretRangeAtPoint(x,y){
  try{
    if(document.caretRangeFromPoint)return document.caretRangeFromPoint(x,y);
    if(document.caretPositionFromPoint){
      const pos=document.caretPositionFromPoint(x,y);
      if(pos&&pos.offsetNode){const range=document.createRange();range.setStart(pos.offsetNode,pos.offset);range.collapse(true);return range}
    }
  }catch(e){}
  return null;
}
function elementFromNode(node){return node&&(node.nodeType===1?node:node.parentElement)||null}
function nearestVerseIn(host,y){
  let best=null,bestDistance=Infinity;
  for(const verse of host.querySelectorAll('.v,.bible-verse')){
    for(const rect of verse.getClientRects()){
      if(!rect.width&&!rect.height)continue;
      const distance=y<rect.top?rect.top-y:(y>rect.bottom?y-rect.bottom:0);
      if(distance<bestDistance){bestDistance=distance;best=verse}
    }
  }
  return best;
}
function verseAtPoint(x,y){
  const range=caretRangeAtPoint(x,y);
  const el=elementFromNode(range&&range.startContainer);
  const verse=el&&el.closest?el.closest('.v,.bible-verse'):null;
  if(verse&&verseContext(verse)){
    const host=verse.closest('p,li,blockquote,.bible-verse')||verse;
    // The caret can sit on a verse while the finger is in the blank part of
    // its line; accept the verse as long as the tap is inside its block box.
    if(pointInsideRect(x,y,host.getBoundingClientRect(),3))return verse;
  }
  const host=el&&el.closest?el.closest('p,li,blockquote,.bible-verse'):null;
  if(host&&pointInsideRect(x,y,host.getBoundingClientRect(),3)){
    const near=nearestVerseIn(host,y);
    if(near&&verseContext(near))return near;
  }
  return null;
}
function blockAtPoint(x,y){
  const range=caretRangeAtPoint(x,y);
  const el=elementFromNode(range&&range.startContainer);
  if(!el||!el.closest)return null;
  const verse=el.closest('.v,.bible-verse');
  if(verse&&verseContext(verse))return null;
  const block=el.closest('p,li,blockquote,h1,h2,h3,h4,[data-pid]');
  if(!block||!hlRoot().contains(block))return null;
  if(!pointInsideRect(x,y,block.getBoundingClientRect(),3))return null;
  if(block.closest('a,.hl,.hl-note-mark,.fn,.m[data-mid],.vl'))return null;
  if(!visibleText(block).trim())return null;
  if(block.matches('[data-pid],li,blockquote')&&block.querySelector('p,li,blockquote,[data-pid]'))return null;
  return block;
}
function regionAtPoint(e){
  const x=Number(e.clientX),y=Number(e.clientY);
  if(Number.isFinite(x)&&Number.isFinite(y)&&(x||y)){
    const verse=verseAtPoint(x,y);
    if(verse)return {kind:'verse',el:verse};
    const block=blockAtPoint(x,y);
    return block?{kind:'block',el:block}:null;
  }
  const verse=e.target&&e.target.closest?e.target.closest('.bible-verse,.v'):null;
  if(verse&&verseContext(verse))return {kind:'verse',el:verse};
  const block=blockActionCandidate(e.target);
  return block?{kind:'block',el:block}:null;
}
function pointLineRect(x,y,fallback){
  try{
    let range=null;
    if(document.caretRangeFromPoint)range=document.caretRangeFromPoint(x,y);
    else if(document.caretPositionFromPoint){const p=document.caretPositionFromPoint(x,y);if(p){range=document.createRange();range.setStart(p.offsetNode,p.offset);range.collapse(true)}}
    if(range){
      const rects=[...range.getClientRects()].filter(r=>r.width||r.height);
      const r=rects[0]||range.getBoundingClientRect();
      if(r&&(r.width||r.height))return {top:r.top,bottom:r.bottom,left:r.left,width:r.width,height:r.height,lineHeight:r.height||24};
    }
  }catch(e){}
  return fallback;
}
function showBlockActions(el,rect){
  if(!el)return;
  const fallback=el.getBoundingClientRect();
  showContextActions({kind:'block',el},rect||{top:fallback.top,bottom:Math.min(fallback.bottom,fallback.top+32),left:fallback.left,width:fallback.width,height:Math.min(fallback.height,32),lineHeight:24});
}
function blockText(block){
  try{
    const clone=block.cloneNode(true);
    clone.querySelectorAll('rt,rp,.tt,.fn,.m,.vl,.cl,.fcc,.hl-note-mark').forEach(n=>n.remove());
    return String(clone.innerText||clone.textContent||'').replace(/[\u200b-\u200d]/g,'').replace(/\s+/g,' ').trim();
  }catch(e){return visibleText(block).replace(/[\u200b-\u200d]/g,'').replace(/\s+/g,' ').trim()}
}
function plainTextFromHtml(html){
  try{
    const d=document.createElement('div');d.innerHTML=String(html||'');
    d.querySelectorAll('rt,rp,script,style').forEach(n=>n.remove());
    return String(d.innerText||d.textContent||'').replace(/[\u200b-\u200d]/g,'').replace(/\s+/g,' ').trim();
  }catch(e){return stripHtmlText(html)}
}
async function localBibleRange(range,state){
  if(!range)return null;
  state=state||{loaded:new Map(),metas:null};
  const tryBook=async b=>{
    if(!b||!b.bibleData)return null;
    try{const r=await bibleRangeHtml(b,range);if(r.html)return {book:b,html:r.html}}catch(e){}
    return null;
  };
  const currentHit=await tryBook(currentBook);
  if(currentHit)return currentHit;
  if(!state.metas){
    const saved=currentBibleId||(()=>{try{return localStorage.getItem('offlineLibraryBibleId')}catch(e){return ''}})();
    state.metas=orderedBibles(await allBooks());
    state.metas.sort((a,b)=>{
      const rank=x=>String(x.id)===String(saved)?0:(currentBook&&Number(x.lang)===Number(currentBook.lang)?1:2);
      return rank(a)-rank(b);
    });
  }
  for(const m of state.metas){
    if(currentBook&&String(m.id)===String(currentBook.id))continue;
    const key=String(m.id);
    let full=state.loaded.get(key);
    if(full===undefined){full=await loadBookAuxOnly(m.id);state.loaded.set(key,full)}
    const hit=await tryBook(full);
    if(hit)return hit;
  }
  return null;
}
function publicationPreviewBlocks(root,from,to){
  if(!root||to<=from)return [];
  const inRange=el=>{
    const pid=Number(el.getAttribute&&el.getAttribute('data-pid'));
    return Number.isFinite(pid)&&pid>=from&&pid<=to;
  };
  return [...root.querySelectorAll('[data-pid]')].filter(inRange).filter(el=>{
    const parent=el.parentElement&&el.parentElement.closest('[data-pid]');
    return !(parent&&inRange(parent));
  });
}
function publicationPreviewHtml(raw,paragraph,lastParagraph){
  const box=document.createElement('div');box.innerHTML=String(raw||'');
  let target=null;
  const p=Number(paragraph)||0,last=Math.max(p,Number(lastParagraph)||p);
  if(p){
    try{target=box.querySelector('[data-pid="'+p+'"],[data-pnum="'+p+'"],[id="p'+p+'"],[id="par'+p+'"]')}catch(e){}
  }
  if(!target)target=[...box.querySelectorAll('p,li,blockquote,h1,h2,h3,h4')].find(el=>visibleText(el).trim())||null;
  if(!target)target=[...box.querySelectorAll('[data-pid]')].find(el=>visibleText(el).trim())||null;
  if(!target)return '';
  if(target.matches&&target.matches('[data-pid]')){
    const blocks=[...target.querySelectorAll('p,li,blockquote')];
    if(blocks.length===1)target=blocks[0];
  }
  // A paragraph inside a box is only half the box. Preview the whole box so
  // its title, frame and supporting paragraphs do not turn into bare text.
  const boxed=target.closest&&target.closest('.boxSupplement,.blockTeach');
  let clone=null;
  if(boxed&&box.contains(boxed))clone=boxed.cloneNode(true);
  if(!clone&&last>p){
    const blocks=publicationPreviewBlocks(box,p,last);
    if(blocks.length>1){clone=document.createElement('div');blocks.forEach(el=>clone.appendChild(el.cloneNode(true)))}
  }
  if(!clone)clone=target.cloneNode(true);
  // An article preview is a compact excerpt: remove media and marker glyphs.
  clone.querySelectorAll('script,style,img,picture,video,audio,figure,iframe,object,embed,.fn,.m,.vl,.cl,.tt,rt,rp').forEach(n=>n.remove());
  // Keep the publication's own class names so boxes, subheadings, italics and
  // scripture/cross-reference links keep their typography in the excerpt.
  // Inline colours and duplicate ids still belong to the article itself.
  [clone,...clone.querySelectorAll('*')].forEach(n=>{n.removeAttribute('style');n.removeAttribute('id')});
  if(visibleText(clone).length>800){
    let total=0;
    for(const child of [...clone.children]){
      const length=visibleText(child).length;
      if(total+length>800){child.remove();continue}
      total+=length;
    }
  }
  let html='';
  try{html=cleanHtml(clone.outerHTML,{}).body||''}catch(e){html=''}
  if(!html)return '';
  const probe=document.createElement('div');probe.innerHTML=html;
  return visibleText(probe).trim()?html:'';
}
const publicationLangCache=new Map();
async function publicationBookLang(bookId){
  const key=String(bookId);
  if(publicationLangCache.has(key))return publicationLangCache.get(key);
  let lang='';
  try{const meta=await getBookMeta(bookId);lang=String(meta&&meta.lang!==undefined?meta.lang:'')}catch(e){}
  publicationLangCache.set(key,lang);
  return lang;
}
function uiContentLangHint(){
  // Only the indexes that are unambiguous in this build; other UI languages
  // fall back to the current publication's language.
  const map={en:0,zh:279,ja:7};
  return map[uiLang]===undefined?null:map[uiLang];
}
async function preferredPublicationHit(hits){
  if(!hits||!hits.length)return null;
  const currentLang=currentBook&&currentBook.lang!==undefined?String(currentBook.lang):'';
  const uiHint=uiContentLangHint();
  let best=hits[0],bestScore=-Infinity;
  for(const hit of hits){
    const lang=await publicationBookLang(hit.bookId);
    let score=0;
    if(currentBook&&String(hit.bookId)===String(currentBook.id))score+=100;
    if(currentLang&&lang===currentLang)score+=40;
    if(contentLangFilter!=='all'&&lang===String(contentLangFilter))score+=20;
    if(uiHint!==null&&lang===String(uiHint))score+=10;
    if(score>bestScore){bestScore=score;best=hit}
  }
  return best;
}
async function publicationLinkPreview(href){
  const pub=parsePublicationLink(href);if(!pub)return null;
  for(const target of (pub.targets&&pub.targets.length?pub.targets:[pub])){
    const hits=await findDocsByMeps(target.docId);if(!hits.length)continue;
    const hit=await preferredPublicationHit(hits);if(!hit)continue;
    const doc=await getBookDoc(hit.bookId,hit.docId);if(!doc)continue;
    const docMeta=await getBookMeta(hit.bookId)||{};
    const docAux=await getBookAux(hit.bookId,docMeta.gen)||{};
    const docHtml=await ensureDocHtml({...docMeta,...docAux},doc);
    const html=publicationPreviewHtml(docHtml,target.paragraph,target.lastParagraph);
    if(html)return {label:doc.title||'',html,text:plainTextFromHtml(html).slice(0,500)};
  }
  return null;
}
function linkLabelText(a,fallback){
  try{
    const clone=a&&a.cloneNode?a.cloneNode(true):null;
    if(clone){
      clone.querySelectorAll('rt,rp,.tt').forEach(n=>n.remove());
      const text=String(clone.textContent||'').replace(/[\u200b-\u200d]/g,'').replace(/\s+/g,' ').trim();
      if(text)return text;
    }
  }catch(e){}
  return String(fallback||'').replace(/[\u200b-\u200d]/g,'').replace(/\s+/g,' ').trim();
}
async function publicationLinkSection(a,bibleState){
  const href=String(a&&a.dataset&&a.dataset.jwlink||'');
  if(!href)return null;
  const fallback=linkLabelText(a,t('相关链接'))||t('相关链接');
  const bible=parseBibleLink(href);
  if(bible){
    const range={book:bible.book,chapter:bible.chapter,verse:bible.verse,endChapter:bible.endChapter,endVerse:bible.endVerse};
    const found=await localBibleRange(range,bibleState);
    const labelData=found?found.book.bibleData:null;
    const label=labelData?bibleRangeTitle(labelData,range):`${bible.book}:${bible.chapter}:${bible.verse}`;
    return {label:t('相关经文'),html:`<div class="verse-ref-target"><p class="xref-ref"><a data-jwlink="${href.replace(/"/g,'&quot;')}">${safeText(label)}</a></p>${found?found.html:'<p class="xref-empty">'+t('本地没有对应经文正文')+'</p>'}</div>`};
  }
  const preview=await publicationLinkPreview(href);
  if(preview){
    // The link name is plain text; pinyin belongs only in the excerpt body and
    // must follow the pronunciation toggle.
    const linkName=plainTextFromHtml(preview.label||'').replace(/[\u200b-\u200d]/g,'').replace(/\s+/g,' ').trim()||fallback;
    return {label:t('相关链接'),html:`<div class="verse-ref-target"><p class="xref-ref"><a data-jwlink="${href.replace(/"/g,'&quot;')}">${safeText(linkName)}</a></p><div class="linked-article-preview">${preview.html}</div></div>`};
  }
  return {label:t('相关链接'),html:`<p class="xref-ref"><a data-jwlink="${href.replace(/"/g,'&quot;')}">${safeText(fallback)}</a></p>`};
}
function bibleBookNumForNode(el){
  try{
    const v=el&&el.closest?el.closest('.v'):null;
    if(v){const ctx=verseContext(v);if(ctx)return ctx.bookNum}
    const d=currentBook&&currentBook.docs&&currentBook.docs[currentIndex];
    const m=String(d&&d.id||'').match(/^bible-(\d+)-(\d+)$/);
    if(m)return Number(m[1]);
  }catch(e){}
  return 0;
}
async function showBlockInfo(block){
  if(!block)return;
  try{
    const scope=hlRoot()||$('article');const sections=[];const seenFn=new Set(),bibleState={loaded:new Map(),metas:null};
    [...block.querySelectorAll('.fn[data-fnid]')].slice(0,20).forEach(node=>{
      const id=String(node.getAttribute('data-fnid')||'');if(!id||seenFn.has(id))return;seenFn.add(id);
      const target=footnoteTarget(scope,id)||footnoteTarget($('article'),id);
      sections.push({label:(node.dataset.fnSymbol||'*')+' '+t('脚注'),html:target?footnoteBodyHtml(target):'<p class="xref-empty">'+t('没有找到对应的脚注正文。')+'</p>'});
    });
    // Bible cross-reference markers ("串珠") keep their references in the
    // publication's block index, not in an anchor. Resolve them here so a
    // paragraph shows the same reference label plus verse text as a verse does.
    const data=currentBook&&currentBook.bibleData||null;
    const bookNum=bibleBookNumForNode(block);
    const seenXref=new Set();
    for(const node of [...block.querySelectorAll('.m[data-mid]')].slice(0,8)){
      const mid=String(node.getAttribute('data-mid')||'');if(!mid||seenXref.has(mid))continue;seenXref.add(mid);
      const refs=sortBibleRefItems(bookNum&&data?(data.blockRefs||{})[`${bookNum}:${mid}`]||[]:[]);
      if(!refs.length)continue;
      const shown=refs.slice(0,8);
      let out='';
      for(let i=0;i<shown.length;i++){
        const item=shown[i];
        const range={book:item.b,chapter:item.c,verse:item.v,endChapter:Number(item.ec)||item.c,endVerse:Number(item.e)||item.v};
        const found=await localBibleRange(range,bibleState);
        const label=xrefLabel({data:found?found.book.bibleData:data||{}},item);
        out+=`<div class="verse-ref-target"><p class="xref-ref">${xrefNumberHtml(i)}<a data-jwlink="${String(xrefHref({data:found?found.book.bibleData:data||{}},item)).replace(/"/g,'&quot;')}">${safeText(label)}</a></p>${found?found.html:'<p class="xref-empty">'+t('本地没有对应经文正文')+'</p>'}</div>`;
      }
      sections.push({label:t('相关经文')+`（${refs.length}）`,html:out});
    }
    const links=[...block.querySelectorAll('a[data-jwlink]')].slice(0,12),seenLinks=new Set();
    for(const a of links){
      if(a.closest('.m[data-mid],.fn'))continue;
      const href=String(a.dataset.jwlink||'');if(!href||seenLinks.has(href))continue;seenLinks.add(href);
      const section=await publicationLinkSection(a,bibleState);
      if(section)sections.push(section);
    }
    [...block.querySelectorAll('a[data-external-link]')].slice(0,5).forEach(a=>{
      const label=linkLabelText(a,t('相关链接'));
      sections.push({label:t('相关链接'),html:`<p>${safeText(label)}</p><p class="xref-empty">${t('这是一个外部网页链接，当前离线阅读器不会尝试联网打开。')}</p>`});
    });
    if(!sections.length){say(t('段落信息'),t('这一段没有可显示的脚注或相关链接。'));return}
    const html=sections.map(x=>`<div class="verse-ref-section"><p class="verse-ref-label">${safeText(x.label)}</p>${x.html}</div>`).join('');
    await showLinkPopover(t('段落信息'),html,currentBook,block);
  }catch(e){
    try{console.warn('paragraph info failed',e)}catch(_e){}
    say(t('段落信息'),t('无法读取这一段的信息。'));
  }
}
async function doBlockAction(act){
  const state=blockActionState;if(!state||!state.el)return;
  const block=state.el,quote=blockText(block);
  hideContextActions();
  if(act==='info'){await showBlockInfo(block);return}
  if(act==='copy'){
    if(!quote)return;
    try{if(navigator.clipboard&&navigator.clipboard.writeText)await navigator.clipboard.writeText(quote);else await copyText(quote);say(t('已复制'),quote.slice(0,160))}catch(e){say(t('复制失败'),e.message||String(e))}
    return;
  }
  if(act==='note'){
    if(!quote)return;
    const d=currentBook&&currentBook.docs[currentIndex];if(!d)return;
    const pid=block.getAttribute('data-pid')||'',blockIndex=hlBlocks(hlRoot()).indexOf(block);
    const h={id:'block-note-'+Date.now()+'-'+Math.random().toString(36).slice(2,7),bookId:String(currentBook.id),docId:String(d.id),seriesKey:seriesKeyFor(currentBook),mepsDocId:String(d.mepsId||''),pid,blockIndex,quote:quote.slice(0,600),color:'#ffe58a',noteId:null,createdAt:Date.now()};
    const note={id:noteIdForNew(),title:quote.slice(0,40)||t('段落笔记'),text:'',tagIds:[],bookId:String(currentBook.id),docId:String(d.id),seriesKey:seriesKeyFor(currentBook),mepsDocId:String(d.mepsId||''),pid,blockIndex,kind:'paragraph',createdAt:Date.now(),updatedAt:Date.now()};
    await openAnnotationEditor(h,note,true,{virtual:true,data:{kind:'paragraph',pid}});
  }
}
function bibleRefSortKey(item){
  return [Number(item&&item.b)||0,Number(item&&item.c)||0,Number(item&&item.v)||0,Number(item&&item.ec)||Number(item&&item.c)||0,Number(item&&item.e)||Number(item&&item.v)||0];
}
function sortBibleRefItems(items){
  return (Array.isArray(items)?items.slice():[]).sort((a,b)=>{
    const x=bibleRefSortKey(a),y=bibleRefSortKey(b);
    for(let i=0;i<x.length;i++)if(x[i]!==y[i])return x[i]-y[i];
    return 0;
  });
}
function xrefNumberHtml(index){
  return `<span class="xref-num" aria-hidden="true">${Number(index)+1}</span>`;
}
function xrefLabel(ctx,item){
  if(!item)return '';
  const end=Number(item.ec)!==Number(item.c)?`–${item.ec}:${item.e}`:Number(item.e)!==Number(item.v)?`–${item.e}`:'';
  return `${chineseBibleBookName(ctx.data,item.b)} ${item.c}:${item.v}${end}`;
}
function xrefHref(ctx,item){
  const ver=String((ctx.data.versionCodes||[])[0]||'NWTR');
  const end=Number(item.ec)!==Number(item.c)||Number(item.e)!==Number(item.v)?`-${item.b}:${Number(item.ec)||item.c}:${item.e}`:'';
  return `jwpub://b/${ver}/${item.b}:${item.c}:${item.v}${end}`;
}
function verseTextForCopy(el){
  try{
    const region=el&&el.closest?el.closest('.v,.bible-verse')||el:el;
    const ctx=verseContext(region);
    const regions=ctx?verseElementsForContext(ctx):(region?[region]:[]);
    const parts=[];
    for(const node of regions){
      const clone=node.cloneNode(true);
      clone.querySelectorAll('rt,rp,sup,.tt,.cl,.m,.fn,.vl,.fcc').forEach(n=>n.remove());
      const text=String(clone.innerText||clone.textContent||'').replace(/[\u200b-\u200d]/g,'').replace(/\s+/g,' ').trim();
      if(text)parts.push(text);
    }
    return parts.join(' ').replace(/\s+/g,' ').trim();
  }catch(e){return String(el&&el.textContent||'').trim()}
}
async function showBibleRefList(items,anchor,title,markerLabel){
  const data=currentBook&&currentBook.bibleData||{};
  const ordered=sortBibleRefItems(items);
  if(!ordered.length){say(title,t('没有找到相关经文。'));return}
  const shown=ordered.slice(0,20);
  const out=shown.map((item,i)=>{
    const label=xrefLabel({data},item),href=xrefHref({data},item);
    return `<div class="verse-ref-target"><p class="xref-ref">${xrefNumberHtml(i)}<a href="${String(href).replace(/"/g,'&quot;')}">${safeText(label)}</a></p><div class="xref-content" data-xref-index="${i}"><p class="xref-empty">${t('正在读取…')}</p></div></div>`;
  });
  if(ordered.length>20)out.push(`<p class="xref-more">${t('仅显示前 20 条')}</p>`);
  const label=(markerLabel?markerLabel+' · ':'')+title+`（${ordered.length}）`;
  const html=`<div class="verse-ref-section"><p class="verse-ref-label">${safeText(label)}</p>${out.join('')}</div>`;
  const body=await showLinkPopover(title,html,currentBook,anchor);
  for(let i=0;i<shown.length;i++){
    if(!body||!body.isConnected||!linkPanelOpen())return;
    const item=shown[i];
    const range={book:item.b,chapter:item.c,verse:item.v,endChapter:Number(item.ec)||item.c,endVerse:Number(item.e)||item.v};
    let content='';
    try{const r=await bibleRangeHtml(currentBook,range);content=r.html||''}catch(e){}
    const box=body.querySelector('[data-xref-index="'+i+'"]');
    if(box){box.innerHTML=content||`<p class="xref-empty">${t('没有找到经文正文。')}</p>`;applyPinyinDom(box)}
    await new Promise(r=>setTimeout(r,0));
  }
}
async function showBibleBlockRefs(el,mid){
  const data=currentBook&&currentBook.bibleData||{};
  const v=el.closest&&el.closest('.v');
  let bookNum=0;
  if(v){const ctx=verseContext(v);if(ctx)bookNum=ctx.bookNum}
  if(!bookNum){const d=currentBook&&currentBook.docs&&currentBook.docs[currentIndex];const m=String(d&&d.id||'').match(/^bible-(\d+)-(\d+)$/);if(m)bookNum=Number(m[1])}
  if(!bookNum){say(t('相关经文'),t('无法确定当前经卷。'));return}
  const refs=(data.blockRefs||{})[`${bookNum}:${String(mid)}`];
  if(!refs){say(t('相关经文'),t('这份圣经没有串珠索引，请重新导入该圣经 PUB。'));return}
  const markerLabel=String(el.dataset.fnSymbol||el.textContent||'').replace(/\s+/g,' ').trim();
  await showBibleRefList(refs,el,t('相关经文'),markerLabel);
}
async function showBibleVerseRefs(el){
  const region=el&&el.closest?el.closest('.bible-verse,.v')||el:el;
  const ctx=verseContext(region);
  if(!ctx){
    // Some editions wrap verse numbers differently. Never leave the tap with
    // no response: fall back to the paragraph information panel instead.
    await showBlockInfo(el&&el.closest?el.closest('p,li,blockquote,[data-pid]')||el:el);
    return;
  }
  // A verse may be drawn as several .v spans. Read markers and links from all
  // of them so the open-book panel describes the whole verse.
  const regions=verseElementsForContext(ctx);
  const scope=(regions[0]||region).closest('.publication-content')||$('article');
  const sections=[],fillers=[],seenFn=new Set(),seenXref=new Set(),seenLinks=new Set();
  const bibleState={loaded:new Map(),metas:null};
  for(const part of regions){
    for(const node of part.querySelectorAll('.fn[data-fnid],.m[data-mid]')){
      if(node.classList.contains('fn')){
        const id=String(node.getAttribute('data-fnid')||'');if(!id||seenFn.has(id))continue;seenFn.add(id);
        const target=footnoteTarget(scope,id);
        sections.push({label:(node.dataset.fnSymbol||'*')+' '+t('脚注'),html:target?footnoteBodyHtml(target):'<p class="xref-empty">'+t('没有找到对应的脚注正文。')+'</p>'});
      }else{
        const mid=String(node.getAttribute('data-mid')||'');if(!mid||seenXref.has(mid))continue;seenXref.add(mid);
        const refs=sortBibleRefItems((ctx.data.blockRefs||{})[`${ctx.bookNum}:${mid}`]||[]);
        if(!refs.length)continue;
        const markerLabel=String(node.dataset.fnSymbol||String(node.textContent||'')).replace(/\s+/g,' ').trim();
        const label=(markerLabel?markerLabel+' · ':'')+t('相关经文')+`（${refs.length}）`;
        const idx=sections.length;sections.push({label,html:`<div data-verse-ref="${idx}"><p class="xref-empty">${t('正在读取…')}</p></div>`});
        fillers.push({idx,refs});
      }
    }
  }
  // A citation row carries both its source verse and its margin block, so the
  // margin markers above already list every reference of this verse. Only add
  // verse-level references that no marker covered, never a duplicate block.
  const refKey=x=>`${x.b}:${x.c}:${x.v}-${Number(x.ec)||x.c}:${Number(x.e)||x.v}`;
  const shownRefs=new Set();fillers.forEach(f=>f.refs.forEach(x=>shownRefs.add(refKey(x))));
  const verseRefs=sortBibleRefItems(((ctx.data.crossRefs||{})[ctx.key]||[]).filter(x=>!shownRefs.has(refKey(x))));
  if(verseRefs.length){const idx=sections.length;sections.push({label:t('相关经文')+`（${verseRefs.length}）`,html:`<div data-verse-ref="${idx}"><p class="xref-empty">${t('正在读取…')}</p></div>`});fillers.push({idx,refs:verseRefs});}
  // Links written directly in this verse: Bible references and cited articles.
  const verseLinks=[],externalLinks=[];
  for(const part of regions){
    verseLinks.push(...part.querySelectorAll('a[data-jwlink]'));
    externalLinks.push(...part.querySelectorAll('a[data-external-link]'));
  }
  for(const a of verseLinks.slice(0,12)){
    if(a.closest('.m[data-mid],.fn'))continue;
    const href=String(a.dataset.jwlink||'');if(!href||seenLinks.has(href))continue;seenLinks.add(href);
    const section=await publicationLinkSection(a,bibleState);
    if(section)sections.push(section);
  }
  for(const a of externalLinks.slice(0,5)){
    const label=linkLabelText(a,t('相关链接'));
    sections.push({label:t('相关链接'),html:`<p>${safeText(label)}</p><p class="xref-empty">${t('这是一个外部网页链接，当前离线阅读器不会尝试联网打开。')}</p>`});
  }
  if(!sections.length){say(t('经文信息'),t('这一节没有可显示的脚注或相关经文。'));return}
  const data=ctx.data;
  const html=sections.map(x=>`<div class="verse-ref-section"><p class="verse-ref-label">${safeText(x.label)}</p>${x.html}</div>`).join('');
  const tab=readerSessionTab||readerOriginSection||primarySection||'bible';
  const titleAction=async()=>{closeLinkPopover();await openBibleChapterReader(currentBook.id,ctx.bookNum,ctx.chapter,ctx.verseNum,tab)};
  const titleText=`${chineseBibleBookName(ctx.data,ctx.bookNum)} ${ctx.chapter}:${ctx.verseNum}`;
  const body=await showLinkPopover(titleText,html,currentBook,regions[0]||region,'',{onTitleClick:titleAction});
  for(const fill of fillers){
    if(!body||!body.isConnected||!linkPanelOpen())return;
    const ordered=sortBibleRefItems(fill.refs),shown=ordered.slice(0,20);
    let out='';
    for(let i=0;i<shown.length;i++){
      const item=shown[i];
      const range={book:item.b,chapter:item.c,verse:item.v,endChapter:Number(item.ec)||item.c,endVerse:Number(item.e)||item.v};
      let content='';try{const r=await bibleRangeHtml(currentBook,range);content=r.html||''}catch(e){}
      // These links are inserted after showLinkPopover has sanitised the panel,
      // so write data-jwlink directly to keep them routed by the offline reader.
      out+=`<div class="verse-ref-target"><p class="xref-ref">${xrefNumberHtml(i)}<a data-jwlink="${String(xrefHref({data},item)).replace(/"/g,'&quot;')}" role="link" style="cursor:pointer">${safeText(xrefLabel({data},item))}</a></p>${content||'<p class="xref-empty">'+t('没有找到经文正文。')+'</p>'}</div>`;
      await new Promise(r=>setTimeout(r,0));
    }
    if(ordered.length>20)out+=`<p class="xref-more">${t('仅显示前 20 条')}</p>`;
    const box=body.querySelector('[data-verse-ref="'+fill.idx+'"]');if(box){box.innerHTML=out||`<p class="xref-empty">${t('没有找到相关经文。')}</p>`;applyPinyinDom(box)}
  }
}
function digRefFromLabel(label){
  const m=/jwpub:\/\/b\/[^/]+\/(\d+):(\d+):(\d+)/i.exec(String(label||''));
  return m?`${Number(m[1])}:${Number(m[2])}:${Number(m[3])}`:'';
}
function digEscapeAttr(v){return String(v??'').replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;').replace(/>/g,'&gt;')}
function digPlain(v){return String(v??'').replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim()}
function sliceIndexEntry(html,begin,end){
  const b=html.indexOf(`data-pid="${begin}"`);
  if(b<0)return '';
  const start=html.indexOf('</p>',b);
  if(start<0)return '';
  const e=end>begin?html.indexOf(`data-pid="${end}"`):-1;
  const stop=e>start?html.lastIndexOf('<p',e):html.length;
  return html.slice(start+4,stop>start+4?stop:html.length);
}
function digBodyFromSlice(slice,bookId){
  const wrap=document.createElement('div');
  wrap.innerHTML=slice;
  const refs=[];
  for(const a of wrap.querySelectorAll('a[href^="jwpub://p/"]')){
    const href=String(a.getAttribute('href')||'');
    if(!href)continue;
    const block=a.closest('div')||a.closest('p');
    let caption='';
    if(block&&block.nextElementSibling)caption=String(block.nextElementSibling.textContent||'').replace(/\s+/g,' ').trim();
    // Reference titles are publication titles, not reading text. Drop ruby
    // annotations here so some rows do not suddenly show pinyin while others
    // do not, independently of the reader's pinyin setting.
    const clone=a.cloneNode(true);
    clone.querySelectorAll('rt,rp').forEach(n=>n.remove());
    refs.push({href,inner:clone.innerHTML,titleText:digPlain(clone.textContent),caption});
  }
  let out='';
  if(!refs.length)out+=`<p class="xref-empty">${t('这一节没有可显示的参考资料。')}</p>`;
  refs.forEach(r=>{
    const attrs=`href="${digEscapeAttr(r.href)}" data-dig-book="${digEscapeAttr(bookId)}" data-dig-link="${digEscapeAttr(r.href)}" data-dig-title="${digEscapeAttr(r.titleText)}" data-dig-caption="${digEscapeAttr(r.caption)}"`;
    out+=`<div class="dig-ref"><a ${attrs}>${r.inner}</a>${r.caption?`<div class="dig-caption">${safeText(r.caption)}</div>`:''}</div>`;
  });
  return out;
}
async function findIndexBook(){
  const books=await allBooks();
  const lang=Number(currentBook&&currentBook.lang)||0;
  return books.filter(b=>Number(b.verseIndexCount)>0||/^index$/i.test(String(b.publicationType||'')))
    .sort((a,b)=>(Number(b.lang===lang)-Number(a.lang===lang))||(Number(b.year||0)-Number(a.year||0))||(Number(b.importedAt||0)-Number(a.importedAt||0)))[0]||null;
}
async function showBibleVerseDig(ctx){
  const book=await findIndexBook();
  if(!book){say(t('挖掘宝石'),t('还没有导入《检索手册》。导入后，点这里就能挖掘这节经文的参考资料。'));return}
  const aux=await getBookAux(book.id,book.gen)||{};
  const title=`${chineseBibleBookName(ctx.data,ctx.bookNum)} ${ctx.chapter}:${ctx.verseNum} · ${t('《检索手册》· 经文索引')}`;
  let body='';
  const entry=aux.verseIndex&&aux.verseIndex[ctx.key];
  if(entry&&entry.length>=3){
    try{
      const doc=await getBookDoc(book.id,entry[0]);
      const html=doc?await ensureDocHtml({...book,...aux},doc):'';
      if(html)body=digBodyFromSlice(sliceIndexEntry(html,Number(entry[1]),Number(entry[2])),book.id);
    }catch(e){logDiag('warn','读取检索手册条目失败',{bookId:book.id,message:e&&e.message||String(e)})}
  }
  if(!body&&Array.isArray(aux.commentaries)){
    const legacy=aux.commentaries.find(c=>c&&c.kind==='verse'&&digRefFromLabel(c.label)===ctx.key);
    if(legacy&&legacy.html)body=digBodyFromSlice(legacy.html,book.id);
  }
  if(!body){
    await showLinkPopover(title,`<p class="xref-empty">${t('这一节在《检索手册》中没有相关条目。')}</p>`,book,ctx.el);
    return;
  }
  const titleAction=entry?async()=>{closeLinkPopover();await openDocInBook(book,entry[0],'#p'+Number(entry[1]),readerSessionTab||readerOriginSection||primarySection||'bible')}:null;
  await showLinkPopover(title,body,book,ctx.el,'',{onTitleClick:titleAction});
}
async function showIndexExtract(book,link,title,caption,anchorEl){
  if(!book||!link)return false;
  const aux=(book.extractIndex&&book.contentKey)?book:(await getBookAux(book.id,book.gen)||{});
  const key=String(link||'').replace(/^jwpub:\/\//i,'').split('$p/')[0];
  const loc=aux.extractIndex&&aux.extractIndex[key];
  if(!loc||!Array.isArray(loc))return false;
  const pack=await getBookAsset(book.id,book.gen,`extract/${String(loc[0]).padStart(4,'0')}`);
  if(!pack||!pack.blob)return false;
  let cipher=null;
  try{cipher=new Uint8Array(await pack.blob.slice(Number(loc[1]),Number(loc[1])+Number(loc[2])).arrayBuffer())}catch(e){return false}
  const ki=bookContentKey({...book,...aux});
  if(!ki||!cipher)return false;
  let html='';
  try{html=(await decryptContentAny(cipher,ki)).html||''}catch(e){return false}
  if(!html)return false;
  const label=String(title||caption||t('参考摘录'));
  await showLinkPopover(label,`${caption?`<p class="dig-source-line">${safeText(caption)}</p>`:''}${html}`,book,anchorEl);
  return true;
}
async function openDigReference(a){
  if(!a)return false;
  const bookId=String(a.dataset.digBook||'');
  const link=String(a.dataset.digLink||'');
  const title=String(a.dataset.digTitle||'');
  const caption=String(a.dataset.digCaption||'');
  const book=bookId?(await allBooks()).find(b=>String(b.id)===bookId):null;
  const pub=parsePublicationLink(link);
  const targets=pub&&pub.targets&&pub.targets.length?pub.targets:(pub?[pub]:[]);
  for(const target of targets){
    try{
      const hits=await findDocsByMeps(Number(target.docId));
      if(!hits||!hits.length)continue;
      let openable=null;
      for(const hit of hits){
        const doc=await getBookDoc(hit.bookId,hit.docId);
        // Source-first books have no parsed body; opening them from here would
        // load a multi-hundred-MB SQLite file and can crash the tab (and drop
        // the lock screen). Use the packaged excerpt instead.
        if(doc&&(doc.html||doc.cipher)){openable={hit,doc};break}
      }
      if(openable){
        const full=await loadBook(openable.hit.bookId);
        const doc=full&&full.docs&&full.docs.find(d=>String(d.id)===String(openable.doc.id));
        if(full&&doc){await openDocInPopover(full,doc,a,target.paragraph?`p${target.paragraph}`:'');return true}
      }
    }catch(e){}
  }
  if(book&&await showIndexExtract(book,link,title,caption,a))return true;
  say(t('参考摘录'),`${caption?caption+'\n\n':''}${t('本地没有保存这条参考摘录的正文。')}`);
  return false;
}
async function tryIndexExtract(book,href,anchorEl){
  if(!book||!/^index$/i.test(String(book.publicationType||'')))return false;
  const first=String(href||'').replace(/^jwpub:\/\/p\//i,'p/').split('$p/')[0];
  return showIndexExtract(book,first,'',linkLabelText(anchorEl,t('参考摘录')),anchorEl);
}
async function doVerseAction(act){
  const ctx=verseActionState;if(!ctx)return;hideVerseActions();
  if(act==='xref'){
    if(!ctx.data.crossRefs&&!ctx.data.blockRefs){say(t('相关经文'),t('这份圣经是在旧版本导入的，没有串珠索引。请重新导入该圣经 PUB。'));return}
    await showBibleVerseRefs(ctx.el);
    return;
  }
  if(act==='note'){
    const label=`${chineseBibleBookName(ctx.data,ctx.bookNum)} ${ctx.chapter}:${ctx.label||''}`.trim();
    const quote=verseTextForCopy(ctx.el);
    const h={id:'verse-'+Date.now()+'-'+Math.random().toString(36).slice(2,7),bookId:String(currentBook.id),docId:String(ctx.d.id),seriesKey:seriesKeyFor(currentBook),mepsDocId:String(ctx.d.mepsId||''),pid:'',quote,color:'#ffe58a',noteId:null,createdAt:Date.now()};
    const note={id:noteIdForNew(),title:label,text:'',tagIds:[],bookId:String(currentBook.id),docId:String(ctx.d.id),verseId:String(ctx.verseNum),bibleBook:ctx.bookNum,bibleChapter:ctx.chapter,kind:'verse',createdAt:Date.now(),updatedAt:Date.now()};
    await openAnnotationEditor(h,note,true,{virtual:true,data:{kind:'verse',verseId:String(ctx.verseNum),bibleBook:ctx.bookNum,bibleChapter:ctx.chapter}});return;
  }
  if(act==='copy'){
    const text=verseTextForCopy(ctx.el);
    try{if(navigator.clipboard&&navigator.clipboard.writeText)await navigator.clipboard.writeText(text);else await copyText(text);say(t('已复制'),t('经文已复制。'))}catch(e){say(t('复制失败'),e.message||String(e))}
  }
}
async function handleLinkedContentClick(e,opts={}){
  const a=e.target.closest('a');if(!a)return;
  hideVerseActions();
  if(!opts.inPopover&&linkPanelOpen())closeLinkPopover();
  if(a.dataset.digLink){e.preventDefault();e.stopPropagation();await openDigReference(a);return;}
  if(a.dataset.jwlink){e.preventDefault();e.stopPropagation();await routeJwpubLink(a.dataset.jwlink,a,opts);return;}
  if(a.dataset.externalLink){e.preventDefault();say('离线链接不可用','这是一个外部网页链接，当前离线阅读器不会尝试联网打开。');return;}
}
$('article').addEventListener('click',async e=>{
  const fn=e.target.closest&&e.target.closest('.fn[data-fnid]');
  const marker=e.target.closest&&e.target.closest('.m[data-mid]');
  const num=e.target.closest&&e.target.closest('.v .cl');
  if(fn||marker||num)hideVerseActions();
  if(fn){e.preventDefault();e.stopPropagation();await showFootnote(fn);return}
  if(marker){
    e.preventDefault();e.stopPropagation();
    // A "串珠"/margin marker in a non-Bible publication has no book index to
    // resolve; show the surrounding paragraph's information instead of an
    // explanatory dead end.
    if(currentBook&&currentBook.bibleData)await showBibleBlockRefs(marker,marker.getAttribute('data-mid'));
    else await showBlockInfo(marker.closest('p,li,blockquote,[data-pid]')||marker);
    return;
  }
  if(num){e.preventDefault();e.stopPropagation();const region=num.closest('.v,.bible-verse')||num;showVerseActions(region,pointLineRect(e.clientX,e.clientY,null));return}
},true);
$('article').addEventListener('click',handleLinkedContentClick);
// Capture the tap before the region-selection handlers: tapping a picture opens
// the viewer instead of selecting the block that contains it.
document.addEventListener('click',e=>{
  if(imageViewerState.open)return;
  const target=e.target;
  const img=target&&target.closest?target.closest('#article img'):null;
  if(!img||!imageViewerCandidate(img))return;
  e.preventDefault();e.stopPropagation();
  openImageViewer(img);
},true);
$('article').addEventListener('click',e=>{
  if(window.getSelection&&!window.getSelection().isCollapsed)return;
  if(e.target.closest&&e.target.closest('a,.hl,.hl-note-mark,.m[data-mid],.fn,.v .cl'))return;
  // When a verse or paragraph is already marked, any inert tap in the article
  // abandons it. The tap must not turn into a new operation target: selecting
  // again takes a fresh tap.
  if(contextActionState){dismissRegionSelection();return}
  const hit=regionAtPoint(e);
  if(!hit)return;
  if(hit.kind==='verse'){showVerseActions(hit.el,pointLineRect(e.clientX,e.clientY,null));return}
  showBlockActions(hit.el,pointLineRect(e.clientX,e.clientY,null));
});
$('article').addEventListener('click',async e=>{const mark=e.target.closest&&e.target.closest('.hl-note-mark');if(mark){const hlId=mark.dataset.hlId,noteId=mark.dataset.noteId;if(!hlId&&!noteId)return;e.preventDefault();e.stopPropagation();if(noteId)await openVerseNote(noteId);else await openHighlightNote(hlId);return}const span=e.target.closest&&e.target.closest('.hl');if(!span)return;e.preventDefault();e.stopPropagation();await showHighlightActions(span,span.dataset.hlId);},true);
['touchstart','wheel','pointerdown'].forEach(ev=>$('readerBody').addEventListener(ev,()=>{readerRestoreToken++;readerRestoreActive=false},{passive:true}));
$('readerBody').addEventListener('scroll',()=>{if($('reader').style.display!=='block')return;if(!currentBook||currentIndex<0)return;if(readerRestoreActive)return;const tab=readerSessionTab||readerOriginSection||readerNavSection||primarySection;if(tab&&sectionViews[tab]){sectionViews[tab].scrollTop=Number($('readerBody').scrollTop||0);sectionViews[tab].pid='';sectionViews[tab].anchorOffset=0;sectionViews[tab].blockIndex=-1;scheduleReaderCacheSave()}if(bibleMode)return;const now=Date.now();if(now-historyWriteAt<1200)return;historyWriteAt=now;const d=currentBook.docs[currentIndex];if(d)recordHistory(currentBook,d,$('readerBody').scrollTop).catch(()=>{})},{passive:true});
const handleLinkPanelClick=async e=>{const fn=e.target.closest&&e.target.closest('.fn[data-fnid]');if(fn){e.preventDefault();e.stopPropagation();await showFootnote(fn);return}await handleLinkedContentClick(e,{inPopover:true})};
$('linkPopoverBody').addEventListener('click',handleLinkPanelClick);
const _readerSidePanelBody=$('readerSidePanelBody');if(_readerSidePanelBody)_readerSidePanelBody.addEventListener('click',handleLinkPanelClick);
$('linkPopoverClose').onclick=()=>closeTopLinkPopover();
const _readerSidePanelClose=$('readerSidePanelClose');if(_readerSidePanelClose)_readerSidePanelClose.onclick=closeLinkPopover;
$('annotationsClose').onclick=closeAnnotationsPanel;
$('annotationClose').onclick=closeAnnotationEditor;
$('annotationSave').onclick=saveAnnotation;
$('annotationDelete').onclick=deleteAnnotation;
$('readerSearchBtn').onclick=()=>{const panel=$('readerSearchPanel');if(panel&&panel.classList.contains('show'))closeReaderSearch();else openReaderSearch()};
$('readerSearchClose').onclick=closeReaderSearch;
$('readerSearchRun').onclick=()=>runReaderSearch($('readerSearchInput').value,true);
$('readerSearchInput').addEventListener('input',e=>{
  if(readerSearchTimer)clearTimeout(readerSearchTimer);
  const q=e.target.value;
  readerSearchTimer=setTimeout(()=>{readerSearchTimer=null;runReaderSearch(q,false)},420);
});
$('readerSearchInput').addEventListener('keydown',e=>{
  if(e.key==='Enter'){e.preventDefault();if(readerSearchTimer){clearTimeout(readerSearchTimer);readerSearchTimer=null}runReaderSearch(e.target.value,true)}
  else if(e.key==='Escape'){e.preventDefault();closeReaderSearch()}
});
$('contextActions').addEventListener('mousedown',e=>e.preventDefault());
// Taps inside the bar also fire document-level selectionchange/touchend. Keep
// those handlers from refreshing (and therefore closing) the bar mid-tap.
['pointerdown','mousedown','touchstart'].forEach(ev=>$('contextActions').addEventListener(ev,()=>{contextBarGuardUntil=Date.now()+900},{passive:true}));
$('contextActions').querySelectorAll('[data-context-color]').forEach(btn=>btn.onclick=e=>{
  e.stopPropagation();
  const state=contextActionState;if(!state)return;
  const color=btn.getAttribute('data-context-color');
  if(state.kind==='selection'){
    const range=currentArticleSelectionRange(state.range);hideContextActions();if(range)createHighlightFromRange(range,color);
  }else if(state.kind==='highlight'){
    const id=state.highlightId;hideContextActions();updateHighlightColor(id,color);
  }
});
$('contextActions').querySelectorAll('[data-context-act]').forEach(btn=>btn.onclick=async e=>{
  e.stopPropagation();
  const state=contextActionState;if(!state)return;
  const act=btn.getAttribute('data-context-act');
  if(act==='color'){const bar=$('contextActions');if(bar){const open=bar.classList.toggle('colors-open');btn.setAttribute('aria-expanded',open?'true':'false');if(contextToolbarRect)placeSelectionToolbar(bar,contextToolbarRect)}return}
  if(act==='dig'&&state.kind==='verse'){
    const ctx=state.ctx;hideContextActions();await showBibleVerseDig(ctx);return;
  }
  if(act==='info'&&state.kind==='verse'){
    const ctx=state.ctx;hideContextActions();await showBibleVerseRefs(ctx.el);return;
  }
  if(act==='info'&&state.kind==='block'){
    const el=state.el;hideContextActions();await showBlockInfo(el);return;
  }
  if(act==='erase'&&state.kind==='highlight'){
    const id=state.highlightId;hideContextActions();await clearHighlight(id);return;
  }
  if(act==='copy'){
    let text='';
    if(state.kind==='verse')text=verseTextForCopy(state.ctx.el);
    else if(state.kind==='selection'){text=plainTextFromRange(currentArticleSelectionRange(state.range))}
    else if(state.kind==='block'){text=blockText(state.el)}
    else if(state.kind==='highlight'){const h=await getOne('highlights',state.highlightId);text=String(h&&h.quote||'')}
    text=text.replace(/[\u200b-\u200d]/g,'').trim();
    hideContextActions();
    if(!text)return;
    try{if(navigator.clipboard&&navigator.clipboard.writeText)await navigator.clipboard.writeText(text);else await copyText(text);say(t('已复制'),text.slice(0,160))}catch(err){say(t('复制失败'),err.message||String(err))}
    return;
  }
  if(act==='note'){
    if(state.kind==='highlight'){
      const id=state.highlightId;hideContextActions();await openHighlightNote(id);return;
    }
    if(state.kind==='verse'){
      const ctx=state.ctx;hideContextActions();verseActionState=ctx;await doVerseAction('note');return;
    }
    if(state.kind==='block'){
      await doBlockAction('note');return;
    }
    if(state.kind==='selection'){
      const range=currentArticleSelectionRange(state.range);hideContextActions();
      const h=await createHighlightFromRange(range,'#ffe58a');if(h)await openHighlightNote(h.id);
    }
  }
});
document.addEventListener('click',e=>{const panel=$('readerSearchPanel');if(!panel||!panel.classList.contains('show'))return;if(panel.contains(e.target))return;if(e.target.closest&&e.target.closest('#readerSearchBtn,#librarySearchBtn,.bible-search-btn'))return;closeReaderSearch()},true);
document.addEventListener('copy',e=>{
  try{
    const sel=window.getSelection();
    if(!sel||!sel.rangeCount)return;
    const range=sel.getRangeAt(0),article=$('article');
    if(!article||!article.contains(range.commonAncestorContainer))return;
    const text=plainTextFromRange(range);
    if(!text||!e.clipboardData)return;
    e.clipboardData.setData('text/plain',text);e.preventDefault();
  }catch(err){}
});
document.addEventListener('selectionchange',scheduleHighlightToolbar);
document.addEventListener('mouseup',scheduleHighlightToolbar);
document.addEventListener('touchend',scheduleHighlightToolbar,{passive:true});
$('readerBody').addEventListener('scroll',hideHighlightToolbar,{passive:true});
$('readerBody').addEventListener('scroll',hideVerseActions,{passive:true});
document.addEventListener('click',e=>{
  if(!linkPanelOpen())return;
  // The desktop side panel is persistent; it is closed with its own button or Esc.
  if(linkPanelDocked())return;
  if(e.target.closest&&e.target.closest('.link-popover'))return;
  // Closing a warning from inside the popover must not also close the popover.
  if(e.target.closest&&e.target.closest('.modal,#modal,#confirmModal'))return;
  if(e.target.closest&&e.target.closest('a[data-jwlink]'))return;
  closeLinkPopover();
  dismissRegionSelection();
  // Closing the panel on inert article text must not also select a new verse
  // or paragraph behind it.
  if($('article')&&$('article').contains(e.target)&&!(e.target.closest&&e.target.closest('a,.hl,.hl-note-mark,.m[data-mid],.fn,.v .cl')))e.stopPropagation();
},true);
document.addEventListener('click',e=>{
  const bar=$('contextActions');
  if(!bar||!bar.classList.contains('show'))return;
  if(bar.contains(e.target))return;
  // Taps inside the article are resolved by the article handler so one tap can
  // both abandon the region and refuse to pick a new one.
  if($('article')&&$('article').contains(e.target))return;
  dismissRegionSelection();
},true);
document.addEventListener('keydown',e=>{if(e.key==='Escape'){if(($('modal')&&$('modal').style.display==='flex')||($('confirmModal')&&$('confirmModal').style.display==='flex'))return;closeLinkPopover();dismissRegionSelection()}});
let linkPanelDockedAt=linkPanelDocked();
window.addEventListener('resize',()=>{const docked=linkPanelDocked();if(docked!==linkPanelDockedAt){closeLinkPopover();linkPanelDockedAt=docked}else if(!docked&&linkPopovers.length){linkPopovers.forEach((entry,index)=>positionLinkPopover(entry.anchor,index))}});

function cleanTocTitle(v){return String(v||'').replace(/[\u200b-\u200d\ufeff]/g,'').trim()}
function bibleTocBookNumber(title){
  const value=cleanTocTitle(title);if(!value||!currentBook)return 0;
  const books=(currentBook.bibleStructure&&currentBook.bibleStructure.books)||[];
  const hit=books.find(b=>cleanTocTitle(b.name)===value);
  if(hit)return Number(hit.num)||0;
  const names=(currentBook.bibleData&&currentBook.bibleData.bookNames)||{};
  for(const [num,name] of Object.entries(names))if(cleanTocTitle(name)===value)return Number(num)||0;
  return 0;
}
async function openBibleBookFromToc(bookNum){
  if(!bookNum||!currentBook)return;
  const id=currentBook.id,origin=readerSessionTab||readerOriginSection||primarySection||'bible';
  $('drawer').style.display='none';
  if(origin==='bible'){
    bibleSelectedBook=bookNum;bibleSection='正文';currentBibleId=id;
    await setPrimaryNav('bible',{skipRestore:true});
    try{delete sectionViews.bible}catch(e){}
    return;
  }
  // A Bible opened from the library (for example an English edition) should
  // not jump into the Bible section when a book is chosen in its TOC.
  if(id)currentBibleId=id;
  await openBibleChapterReader(id,bookNum,1,0,origin);
}
