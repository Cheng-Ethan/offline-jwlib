async function showDoc(anchor=''){
  const epoch=tabEpoch;
  const endPerf=perfStart('显示文章',{bookId:currentBook&&currentBook.id,docId:currentBook&&currentBook.docs[currentIndex]&&currentBook.docs[currentIndex].id});
  hideVerseActions();
  try{if(typeof clearReaderSearchReveal==='function')clearReaderSearchReveal()}catch(e){}
  closeReaderToolsMenu();
  resetReaderChromeScroll();
  const _doc=currentBook&&currentBook.docs&&currentBook.docs[currentIndex];
  bibleMode=!!(_doc&&_doc.bibleChapter);setBibleToolbar(bibleMode);
  const d=currentBook.docs[currentIndex];if(!d){endPerf({ok:0});return}
  // Take the pending restore snapshot before touching the DOM. Replacing the
  // article clamps readerBody.scrollTop to the new content height, and the
  // scroll listener would write that value back into the same object we are
  // about to restore from, losing the paragraph the user was reading.
  const pendingView=pendingReaderView?{...pendingReaderView}:null;
  if(pendingView){readerRestoreActive=true;readerActiveView={...pendingView}}
  setReaderHeading(d);$('article').innerHTML='';
  const kind=readerKind(currentBook);$('article').className='reader-kind-'+kind;$('article').dataset.publicationKind=kind;
  document.body.classList.toggle('daily-reader',kind==='daily');
  let html=d.html;
  if(!html&&d.cipher){
    const endDecrypt=perfStart('解密正文',{bookId:currentBook.id,docId:d.id});
    try{html=await ensureDocHtml(currentBook,d)}catch(e){logDiag('warn','解密文档失败',{bookId:currentBook.id,docId:d.id,message:e&&e.message||String(e)})}
    endDecrypt({ok:html?1:0});
  }
  if(!html&&currentBook&&!d.bibleChapter&&(sourceReadEnabled()||sourceFirstEnabled()||!html)){
    try{
      const fromSource=d.datedText?await sourceDatedTextHtml(currentBook.id,d.datedTextId):await sourceDocHtml(currentBook.id,d.id);
      if(fromSource)html=fromSource;
    }catch(e){logDiag('warn','从原始包读取正文失败',{bookId:currentBook.id,docId:d.id,message:e&&e.message||String(e)})}
  }
  if(!html)html=`<p class="reader-empty-body">${t('这篇正文没有保存在本机。请重新导入原始 PUB，或在设置中开启“从原始包读取正文”。')}</p>`;
  const endAssets=perfStart('读取媒体',{bookId:currentBook.id,docId:d.id});
  const map=await docAssetMap(currentBook,html);
  endAssets({count:Object.keys(map||{}).length});
  if(epoch!==tabEpoch){endPerf({ok:0});return false}
  const clean=cleanHtml(html,map);
  const content=document.createElement('div');content.className='publication-content publication-content-'+kind;content.innerHTML=clean.body;
  const hasHeading=!!content.querySelector('h1,h2,.documentTitle,.title');
  if(!hasHeading&&!d.bibleChapter&&(d.titleRich||d.title)){const head=document.createElement('header');head.className='reader-generated-heading';const h=document.createElement('h1');h.innerHTML=cleanInlineHtml(d.titleRich||safeText(d.title));head.appendChild(h);if(d.subtitleRich||d.subtitle){const sub=document.createElement('p');sub.className='reader-generated-subtitle';sub.innerHTML=cleanInlineHtml(d.subtitleRich||safeText(d.subtitle));head.appendChild(sub)}content.insertBefore(head,content.firstChild)}
  if(epoch!==tabEpoch){endPerf({ok:0});return false}
  $('article').appendChild(content);
  applyPublicationStyles(content,clean.styles);
  applyPublicationDesignClasses(content);
  applyBibleCrossRefMarkers(content,currentBook);
  applyFootnoteMarkers(content);
  applyPinyinDom($('article'));
  updateReaderLanguageButton();
  const endAnnot=perfStart('应用标注',{bookId:currentBook.id,docId:d.id});
  await applyHighlightsForDoc(currentBook.id,d.id);
  await applyVerseNotesForDoc(currentBook.id,d.id);
  await applyBlockNotesForDoc(currentBook.id,d.id);
  await applyCrossLanguageNotes(currentBook,d);
  await setupAnswerFields(currentBook.id,d.id);
  endAnnot();
  if(epoch!==tabEpoch){endPerf({ok:0});return false}
  const saved=pendingView?null:await getOne('history',`${currentBook.id}:${d.id}`);
  const restore=pendingView?Number(pendingView.scrollTop||0):Number(saved&&saved.scrollTop||0);
  const historyRestoreToken=++readerRestoreToken;
  if(pendingView){
    $('readerBody').scrollTop=Math.max(0,restore);
  }else if(restore){
    readerRestoreActive=true;readerActiveView={bookId:String(currentBook.id),docId:String(d.id),scrollTop:restore,pid:'',anchorOffset:0};
    const applyHistoryScroll=()=>{if(historyRestoreToken!==readerRestoreToken)return;try{$('readerBody').scrollTop=restore}catch(e){}};
    applyHistoryScroll();requestAnimationFrame(applyHistoryScroll);setTimeout(applyHistoryScroll,300);
    setTimeout(()=>{if(historyRestoreToken===readerRestoreToken)readerRestoreActive=false},420);
  }
  currentBook.lastDocId=d.id;
  // lastDocId lives in the small metadata record; never rewrite the whole book.
  await touchedBookMeta(currentBook,{lastDocId:d.id});
  if(!pendingView)await recordHistory(currentBook,d,restore);
  const viewTab=readerSessionTab||readerOriginSection||readerNavSection||primarySection;
  if(viewTab){
    const oldView=sectionViews[viewTab];
    if(pendingView)sectionViews[viewTab]={...pendingView};
    else if(oldView&&String(oldView.bookId)===String(currentBook.id)&&String(oldView.docId)===String(d.id))sectionViews[viewTab]=oldView;
    else sectionViews[viewTab]={bookId:String(currentBook.id),docId:String(d.id),scrollTop:restore,pid:'',anchorOffset:0};
    scheduleReaderCacheSave();
  }
  renderBookmarkButton(!!await getOne('bookmarks',`${currentBook.id}:${d.id}`));
  try{syncPager()}catch(e){}
  if(anchor){const target=findAnchorTarget(anchor);if(target)requestAnimationFrame(()=>target.scrollIntoView({block:'start'}));}
  endPerf({ok:1});
  return true;
}
function publicationPars(value){
  const m=String(value||'').match(/^(\d+)(?::\d+)?(?:-(\d+)(?::\d+)?)?/);
  return m?{paragraph:Number(m[1]),lastParagraph:m[2]?Number(m[2]):Number(m[1])}:{paragraph:0,lastParagraph:0};
}
function parsePublicationLink(href){
  // jwpubkit's documented format: jwpub://p/S:2013043/22-22 (or without paragraph range).
  // Some publications list several candidate addresses for one reference:
  // jwpub://p/S:1102014703/$p/S:1102014704/ (program/song alternatives).
  const m=String(href).match(/^jwpub:\/\/p\/([A-Za-z0-9_-]+):(\d+)(?:\/([^?#]*))?(?:#(.*))?$/i);
  if(!m)return null;
  const parts=(m[3]||'').split(/\$p\//i),anchor=m[4]||'';
  const first={prefix:m[1],symbol:m[1],docId:Number(m[2]),...publicationPars(parts[0]),anchor};
  const targets=[first];
  for(let i=1;i<parts.length;i++){
    const alt=parts[i].match(/^([A-Za-z0-9_-]+):(\d+)(?:\/([^?#]*))?/);
    if(alt)targets.push({prefix:alt[1],symbol:alt[1],docId:Number(alt[2]),...publicationPars(alt[3]),anchor});
  }
  return {...first,targets};
}
function parseBibleLink(href){
  // Same address grammar as jwpubkit/internal/bible.ParseLink.
  const m=String(href).match(/^jwpub:\/\/b\/([A-Za-z0-9]+)\/(\d+):(\d+):(\d+)(?:-(\d+):(\d+):(\d+))?/i);
  if(!m)return null;
  const book=Number(m[2]),chapter=Number(m[3]),verse=Number(m[4]);
  const endBook=m[5]?Number(m[5]):book;
  if(book<1||book>66||endBook!==book)return null;
  return {version:m[1],book,chapter,verse,endChapter:m[6]?Number(m[6]):chapter,endVerse:m[7]?Number(m[7]):verse};
}
function resolveBibleVerseId(data,book,chapter,verse,scanTo){
  const key=`${book}:${chapter}:${verse}`;
  if(data.refs&&data.refs[key]!==undefined)return Number(data.refs[key]);
  if(scanTo!==undefined&&scanTo!==verse){
    const step=scanTo>verse?1:-1;
    for(let v=verse+step;step>0?v<=scanTo:v>=scanTo;v+=step){
      const id=data.refs?.[`${book}:${chapter}:${v}`];
      if(id!==undefined)return Number(id)-(v-verse);
    }
  }
  const b=data.chapters?.[`${book}:${chapter}`];
  if(b){const id=Number(b.firstNumberedVerseId)+verse-1;if(id<=Number(b.lastVerseId))return id;}
  return undefined;
}
function chineseBibleBookName(data,book){
  const fromDoc=data.bookNames?.[book];if(fromDoc)return fromDoc;
  const names=['','创世记','出埃及记','利未记','民数记','申命记','约书亚记','士师记','路得记','撒母耳记上','撒母耳记下','列王纪上','列王纪下','历代志上','历代志下','以斯拉记','尼希米记','以斯帖记','约伯记','诗篇','箴言','传道书','雅歌','以赛亚书','耶利米书','耶利米哀歌','以西结书','但以理书','何西阿书','约珥书','阿摩司书','俄巴底亚书','约拿书','弥迦书','那鸿书','哈巴谷书','西番雅书','哈该书','撒迦利亚书','玛拉基书','马太福音','马可福音','路加福音','约翰福音','使徒行传','罗马书','哥林多前书','哥林多后书','加拉太书','以弗所书','腓立比书','歌罗西书','帖撒罗尼迦前书','帖撒罗尼迦后书','提摩太前书','提摩太后书','提多书','腓利门书','希伯来书','雅各书','彼得前书','彼得后书','约翰一书','约翰二书','约翰三书','犹大书','启示录'];
  return names[book]||`第${book}卷`;
}
function setBibleToolbar(on){
  try{$('reader').classList.toggle('bible-mode',!!on)}catch(e){}
  // The reading settings menu always keeps TOC and chapter paging available.
  // Bookmarks and chapter notes are publication-only features.
  $('tocBtn').style.display='';
  $('prevBtn').style.display='';
  $('nextBtn').style.display='';
  $('bookmarkBtn').style.display=on?'none':'';
  $('noteBtn').style.display=on?'none':'';
}
async function openBibleChapterReader(bookId,bookNum,chapter,verse=0,origin=null,opts={}){
  const epoch=tabEpoch;
  const readerWasOpen=$('reader').style.display==='block';
  const sourceBook=currentBook;
  const sourceDoc=sourceBook&&sourceBook.docs&&sourceBook.docs[currentIndex];
  if(!opts.skipUp){
    if(readerWasOpen)pushReaderUpView();
    else resetReaderUpStack(origin||'bible',{bibleSelectedBook:bookNum,bibleSection:'正文'});
  }
  // A scripture link inside a normal publication is a jump, not a move into
  // the Bible section. Remember the exact source publication/paragraph so the
  // back arrow can return to the article the reader came from.
  const externalJump=readerWasOpen&&!readerHistoryRestoring&&sourceBook&&!sourceBook.bibleData&&!sourceBook.hasBible;
  if(readerWasOpen&&!readerHistoryRestoring&&!readerUpRestoring&&!externalJump&&(origin||primarySection||readerOriginSection)===historyTab())pushReaderHistory(historyTab());
  if(externalJump){
    readerReturnTarget={type:'publication',tab:readerSessionTab||readerOriginSection||primarySection||'library',bookId:String(sourceBook.id),docId:String(sourceDoc&&sourceDoc.id||''),mepsDocId:String(sourceDoc&&sourceDoc.mepsId||''),anchor:readerVisiblePid(),scrollTop:Number($('readerBody').scrollTop||0)};
  }else if(!readerWasOpen||!readerReturnTarget){
    readerReturnTarget=null;
  }
  const full=(currentBook&&String(currentBook.id)===String(bookId)&&currentBook.bibleData)?currentBook:await loadBook(bookId);
  if(epoch!==tabEpoch)return false;
  if(!full)return false;
  const data=full.bibleData||{};
  const payload=await bibleChapterPayload(full.id,full.gen,data,bookNum,chapter);
  const textCache=bibleTextCacheGet(full.id,full.gen,bookNum,chapter);
  let html=(textCache&&textCache.html)||'';
  if(!html&&payload.chapterContent&&data.keyHex&&data.ivHex){
    try{html=await decryptContent(bytes(payload.chapterContent),{key:bytesHex(data.keyHex),iv:bytesHex(data.ivHex)});}
    catch(e){logDiag('warn','圣经章节解密失败',{bookId,bookNum,chapter,message:e&&e.message||String(e)});}
  }
  if(!html){
    for(const vr of payload.verses){
      if(!vr.content)continue;
      try{
        const text=await decryptContent(bytes(vr.content),{key:bytesHex(data.keyHex),iv:bytesHex(data.ivHex)});
        const label=String(vr.label||'').replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim();
        html+=`<div class="bible-verse" data-bible-verse="${vr.id}"><sup>${safeText(label)}</sup> ${text}</div>`;
      }catch(e){}
    }
  }
  if(html)bibleTextCacheSet(full.id,full.gen,bookNum,chapter,{...textCache,html});
  if(!html){
    try{html=await sourceBibleChapterHtml(bookId,bookNum,chapter)}
    catch(e){logDiag('warn','从原始包读取圣经章节失败',{bookId,bookNum,chapter,message:e&&e.message||String(e)})}
  }
  if(!html){if(epoch===tabEpoch)say('无法显示章节',`没有找到${chineseBibleBookName(data,bookNum)}第${chapter}章的正文。`);return false;}
  if(epoch!==tabEpoch)return false;
  currentBibleId=bookId;
  const title=`${chineseBibleBookName(data,bookNum)} ${chapter}`;
  const docId=`bible-${bookNum}-${chapter}`;
  // Only the chapter on screen keeps its body. Otherwise every visited chapter
  // would stay referenced by docs[] and bypass the 32/64MB body cache budget.
  full.docs=Array.isArray(full.docs)?full.docs.filter(d=>!/^bible-\d+-\d+$/.test(String(d&&d.id))):[];
  const synthetic={id:docId,mepsId:0,title,html,bibleChapter:true,chapterNumber:chapter};
  full.docs.push(synthetic);
  currentBook=full;currentIndex=full.docs.length-1;
  const section=(readerWasOpen?(readerSessionTab||readerOriginSection):null)||origin||primarySection||'bible';
  readerOriginSection=section;
  readerSessionTab=section;
  readerReturnSection=section;
  bibleMode=false;setBibleToolbar(false);
  try{navScroll[primarySection]=window.scrollY||0}catch(e){}
  $('home').style.display='none';$('reader').style.display='block';showReaderNav(section);
  const ok=await showDoc();if(!ok||epoch!==tabEpoch)return false;buildToc();
  if(verse){try{const target=$('article').querySelector(`[id^="v${bookNum}-${chapter}-${verse}-"]`);if(target)requestAnimationFrame(()=>target.scrollIntoView({block:'center'}))}catch(e){}}
  bibleMode=true;setBibleToolbar(true);
  try{prefetchBibleNeighbors(full,bookNum,chapter)}catch(e){}
  try{syncPager()}catch(e){}
  return true;
}
function bibleVerseNodeLocation(node,bookNum,chapter,data){
  const m=String(node&&node.id||'').match(/^v(\d+)-(\d+)-(\d+)(?:[^\d]|$)/);
  if(m)return {b:Number(m[1]),c:Number(m[2]),v:Number(m[3])};
  const id=Number(node&&node.getAttribute&&node.getAttribute('data-bible-verse')||0);
  if(id){
    const loc=data&&typeof verseLocationForId==='function'?verseLocationForId(data,id):null;
    if(loc)return loc;
    const sup=node.querySelector&&node.querySelector('sup');
    const n=parseInt(String(sup&&sup.textContent||'').replace(/[^\d]/g,''),10);
    if(n)return {b:bookNum,c:chapter,v:n};
  }
  return null;
}
// Some Bible imports keep only BibleChapter.Content (or only the original
// package) and no per-verse bodies. The chapter reader already falls back to
// that html, so the scripture popover extracts the requested verses from it
// instead of dropping the version that has no usable verse index.
function sliceBibleVersesFromChapter(chapterHtml,bookNum,chapter,fromVerse,toVerse,data){
  if(!chapterHtml)return '';
  const from=Math.max(1,Number(fromVerse)||1);
  const hasEnd=toVerse!==undefined&&toVerse!==null&&Number.isFinite(Number(toVerse));
  const to=hasEnd?Math.max(from,Number(toVerse)):from+199;
  try{
    const wrap=document.createElement('div');
    wrap.innerHTML=String(chapterHtml);
    let html='';
    for(let v=from;v<=to;v++){
      const nodes=wrap.querySelectorAll(`[id^="v${bookNum}-${chapter}-${v}-"]`);
      if(nodes.length)nodes.forEach(el=>{html+=el.outerHTML});
    }
    if(html)return html;
    wrap.querySelectorAll('.bible-verse[data-bible-verse]').forEach(el=>{
      const loc=bibleVerseNodeLocation(el,bookNum,chapter,data);
      if(loc&&Number(loc.b)===Number(bookNum)&&Number(loc.c)===Number(chapter)&&Number(loc.v)>=from&&Number(loc.v)<=to)html+=el.outerHTML;
    });
    return html;
  }catch(e){return ''}
}
async function bibleRangeChapterHtml(bibleBook,data,bookNum,chapter){
  if(data){
    try{
      const payload=await bibleChapterPayload(bibleBook.id,bibleBook.gen,data,bookNum,chapter);
      if(payload.chapterContent){
        try{const text=await decryptContent(bytes(payload.chapterContent),{key:bytesHex(data.keyHex),iv:bytesHex(data.ivHex)});if(text)return text}catch(e){}
      }
    }catch(e){}
  }
  try{return await sourceBibleChapterHtml(bibleBook.id,bookNum,chapter)}catch(e){return ''}
}
async function bibleRangeFromChapterBody(bibleBook,data,range){
  const bookNum=Number(range&&range.book)||0;
  const startChapter=Number(range&&range.chapter)||0;
  const endChapter=Number(range&&range.endChapter)||startChapter;
  if(!bookNum||!startChapter)return '';
  let html='';
  for(let c=startChapter;c<=endChapter;c++){
    const chapterHtml=await bibleRangeChapterHtml(bibleBook,data,bookNum,c);
    if(!chapterHtml)continue;
    const from=c===startChapter?(Number(range.verse)||1):1;
    const to=c===endChapter?(Number(range.endVerse)||Number(range.verse)||from):from+199;
    html+=sliceBibleVersesFromChapter(chapterHtml,bookNum,c,from,to,data);
  }
  return html;
}
async function bibleRangeHtml(bibleBook,range){
  const endRange=perfStart('读取经文范围',{bookId:bibleBook&&bibleBook.id,book:range&&range.book,chapter:range&&range.chapter});
  try{
  if(!bibleBook.bibleData){const full=await loadBook(bibleBook.id);if(full)bibleBook={...bibleBook,...full};}
  const data=bibleBook.bibleData||null;
  let html='',first=undefined,last=undefined;
  if(data){
    const scan=range.chapter===range.endChapter?range.endVerse:undefined;
    first=resolveBibleVerseId(data,range.book,range.chapter,range.verse,scan);
    last=resolveBibleVerseId(data,range.book,range.endChapter,range.endVerse);
    if(first!==undefined&&last!==undefined&&last>=first&&last-first+1>120)return {html:'',data,reason:'too-large'};
  }
  if(data&&first!==undefined&&last!==undefined&&last>=first){
    const rows=new Map(),chapterOf=new Map(),textCacheMap=new Map();
    for(let c=range.chapter;c<=range.endChapter;c++){
      const payload=await bibleChapterPayload(bibleBook.id,bibleBook.gen,data,range.book,c);
      const cache=bibleTextCacheGet(bibleBook.id,bibleBook.gen,range.book,c);
      if(cache&&cache.verses)for(const [id,text] of cache.verses)textCacheMap.set(Number(id),text);
      for(const vr of payload.verses){rows.set(Number(vr.id),vr);chapterOf.set(Number(vr.id),c)}
    }
    const ids=[];
    for(let id=first;id<=last;id++)if(rows.has(id))ids.push(id);
    const newTexts=new Map();
    const parts=await mapLimit(ids,6,async id=>{
      const row=rows.get(id);if(!row||!row.content)return '';
      let text=textCacheMap.get(id);
      if(!text){
        try{text=await decryptContent(bytes(row.content),{key:bytesHex(data.keyHex),iv:bytesHex(data.ivHex)});}
        catch(err){console.warn('经文解密失败',id,err);return ''}
        if(!text)return '';
        newTexts.set(id,text);textCacheMap.set(id,text);
      }
      const label=String(row.label||'').replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim();
      return `<div class="bible-verse" data-bible-verse="${id}"><sup>${safeText(label)}</sup> ${text}</div>`;
    });
    html=parts.join('');
    if(newTexts.size){
      const byChapter=new Map();
      for(const [id,text] of newTexts){const c=chapterOf.get(id);if(!byChapter.has(c))byChapter.set(c,[]);byChapter.get(c).push([id,text])}
      for(const [c,list] of byChapter){
        const cache=bibleTextCacheGet(bibleBook.id,bibleBook.gen,range.book,c);
        const verses=new Map(cache&&cache.verses?cache.verses:[]);
        for(const [id,text] of list)verses.set(Number(id),text);
        bibleTextCacheSet(bibleBook.id,bibleBook.gen,range.book,c,{...(cache||{}),verses});
      }
    }
  }
  let reason='empty';
  if(!html){
    // The chapter reader can still show a version whose verse index is missing
    // or whose per-verse bodies were never stored. Do the same here so a
    // scripture link never silently drops one imported version.
    try{html=await bibleRangeFromChapterBody(bibleBook,data,range)}catch(e){logDiag('warn','从章节正文读取经文范围失败',{bookId:bibleBook.id,book:range.book,chapter:range.chapter,message:e&&e.message||String(e)})}
    if(html)reason='chapter-body';
  }
  if(!html&&first!==undefined&&last!==undefined&&last>=first){
    try{const sourceHtml=await sourceBibleRangeHtml(bibleBook.id,first,last);if(sourceHtml){html=sourceHtml;reason='source-range'}}
    catch(e){logDiag('warn','从原始包读取经文范围失败',{bookId:bibleBook.id,first,last,message:e&&e.message||String(e)})}
  }
  if(!html&&data&&(first===undefined||last===undefined||last<first))reason='no-index';
  if(!html&&!data)reason='no-data';
  if(html&&reason==='chapter-body')logDiag('info','经文范围改用章节正文回退',{bookId:bibleBook.id,book:range.book,chapter:range.chapter,verse:range.verse,indexed:first!==undefined});
  return {html,data,reason:html?'':reason};
  }finally{endRange({})}
}
function bibleRangeTitle(data,range){
  const name=data?chineseBibleBookName(data,range.book):`第${range.book}卷`;
  return `${name} ${range.chapter}:${range.verse}${range.endChapter!==range.chapter?`–${range.endChapter}:${range.endVerse}`:range.endVerse!==range.verse?`–${range.endVerse}`:''}`;
}
