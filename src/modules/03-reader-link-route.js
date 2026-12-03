// Open resolved links in the reader or a popover, including Bible chapters,
// commentary and study-note references.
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
