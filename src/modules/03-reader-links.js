// Publication/verse/commentary link routing from the reader and link panels.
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
    const endLink=perfStart('经文链接',{book:bible.book,chapter:bible.chapter,verse:bible.verse,versions:chosen.length});
    try{await openBibleVersions(chosen,bible,anchorEl)}finally{endLink({})}
    return;
  }
  if(/^jwpub:\/\/c\//i.test(String(href||''))){if(!(await routeBibleChapterLink(href,anchorEl))){await routeCommentaryLink(href,anchorEl)}return;}
  say('暂不支持的内部链接','当前版本无法识别这个 PUB 内部链接格式。已支持出版物段落链接和圣经经文链接；研究注释会在本地出版物包含对应 Commentary 数据时尝试预览。');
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
$('annotationClose').onclick=closeAnnotationEditorSaving;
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
  setDefaultHighlightColor(color);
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
      const h=await createHighlightFromRange(range,getDefaultHighlightColor());if(h)await openHighlightNote(h.id);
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
