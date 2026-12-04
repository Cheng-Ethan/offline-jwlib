async function openBookCore(id){
  const epoch=tabEpoch;
  const readerWasOpen=$('reader').style.display==='block';
  if(readerWasOpen&&!readerHistoryRestoring&&!readerUpRestoring)pushReaderHistory(historyTab());
  readerReturnSection=null;
  readerReturnTarget=null;
  const origin=readerWasOpen?(readerSessionTab||readerOriginSection||primarySection):primarySection;
  if(readerWasOpen)pushReaderUpView();else resetReaderUpStack(origin||primarySection||'home');
  readerOriginSection=origin||null;
  readerSessionTab=origin||'home';
  if(currentBook&&currentBook.id!==id)clearUrls();
  try{navScroll[primarySection]=window.scrollY||0}catch(e){}
  closeLinkPopover();showReaderNav(origin||primarySection);bibleMode=false;setBibleToolbar(false);
  currentBook=await loadBook(id);if(!currentBook||epoch!==tabEpoch)return;
  if(currentBook.indexing){
    say(t('正在整理'),t('原始包已保存，正在后台整理目录和正文。请稍候再打开这本书。'));
    return;
  }
  if(currentBook.indexingError){
    say(t('整理失败'),String(currentBook.indexingError));
    return;
  }
  if(currentBook.hasBible)currentBibleId=currentBook.id;
  const meta=await getBookMeta(id);
  if(epoch!==tabEpoch)return;
  if(meta){
    meta.lastOpenedAt=Date.now();meta.usageCount=Number(meta.usageCount||0)+1;
    currentBook.lastOpenedAt=meta.lastOpenedAt;currentBook.usageCount=meta.usageCount;
    // Only the small metadata record is rewritten; the documents and media stay put.
    await saveBookMeta(meta);
    if(epoch!==tabEpoch)return;
  }
  const lastMatch=String(currentBook.lastDocId||'').match(/^bible-(\d+)-(\d+)$/);
  if(lastMatch){await openBibleChapterReader(id,Number(lastMatch[1]),Number(lastMatch[2]),0,primarySection);return;}
  currentIndex=Math.max(0,currentBook.docs.findIndex(d=>normId(d.id)===normId(currentBook.lastDocId)));
  $('home').style.display='none';$('reader').style.display='block';const ok=await showDoc();if(!ok||epoch!==tabEpoch)return;buildToc();
}
// Immersive reading: scrolling down hides the header and bottom navigation;
// scrolling up restores them. Both bars are overlays, so toggling them never
// reflows the article and the current line stays exactly where it is.
let readerChromeLastY=0;
function setReaderChromeHidden(hidden){
  const on=!!hidden&&window.matchMedia('(max-width:899px)').matches&&$('reader').style.display==='block';
  if(document.body.classList.contains('reader-chrome-hidden')===on)return;
  document.body.classList.toggle('reader-chrome-hidden',on);
  if(on){try{closeReaderToolsMenu()}catch(e){}}
}
function resetReaderChromeScroll(){
  const body=$('readerBody');
  readerChromeLastY=body?body.scrollTop:0;
  setReaderChromeHidden(false);
}
function updateReaderChromeFromScroll(){
  const body=$('readerBody');if(!body)return;
  const y=body.scrollTop,dy=y-readerChromeLastY;
  if(Math.abs(dy)<8)return;
  readerChromeLastY=y;
  if(y<48){setReaderChromeHidden(false);return}
  setReaderChromeHidden(dy>0);
}
$('readerBody').addEventListener('scroll',updateReaderChromeFromScroll,{passive:true});
function openBook(id){
  const endPerf=perfStart('打开出版物',{bookId:id});
  return Promise.resolve(openBookCore(id)).then(
    r=>{endPerf();return r},
    e=>{endPerf({ok:0});throw e}
  );
}
async function openDocInBook(book,docId,anchor='',returnSection=null){
  const epoch=tabEpoch;
  const readerWasOpen=$('reader').style.display==='block';
  // A link followed inside the reader belongs to the tab that is currently
  // reading, even if primarySection was changed by an earlier navigation.
  const origin=returnSection||(readerWasOpen?(readerSessionTab||readerOriginSection):null)||primarySection||'study';
  if(readerWasOpen&&!readerHistoryRestoring&&!readerUpRestoring&&origin===historyTab())pushReaderHistory(origin);
  readerReturnSection=returnSection||null;
  readerReturnTarget=null;
  readerOriginSection=origin;
  readerSessionTab=origin;
  if(book&&currentBook&&currentBook.id!==book.id)clearUrls();
  try{navScroll[primarySection]=window.scrollY||0}catch(e){}
  if(!book||book.id===undefined)return false;
  const bibleMatch=String(docId).match(/^bible-(\d+)-(\d+)$/);
  if(bibleMatch){return await openBibleChapterReader(book.id,Number(bibleMatch[1]),Number(bibleMatch[2]),0,origin)===true;}
  const prevDoc=currentBook&&currentBook.docs&&currentBook.docs[currentIndex];
  const sameView=readerWasOpen&&prevDoc&&String(currentBook.id)===String(book.id)&&String(prevDoc.id)===String(docId);
  if(!sameView){if(readerWasOpen)pushReaderUpView();else resetReaderUpStack(origin||primarySection||'home')}
  closeLinkPopover();showReaderNav(returnSection||origin||primarySection);bibleMode=false;setBibleToolbar(false);
  if(!Array.isArray(book.docs)){const full=await loadBook(book.id);if(!full||epoch!==tabEpoch)return false;book=full;}
  if(epoch!==tabEpoch)return false;
  currentBook=book;currentIndex=currentBook.docs.findIndex(d=>normId(d.id)===normId(docId));
  if(currentIndex<0)return false;
  $('home').style.display='none';$('reader').style.display='block';const ok=await showDoc(anchor);if(!ok||epoch!==tabEpoch)return false;buildToc();return true;
}
let readerLangCache={key:'',at:0,list:[]};
async function readerSiblingEditions(book){
  if(!book)return [];
  const daily=isDailyTextPublication(book);
  const year=Number(book.year)||0;
  const series=seriesKeyFor(book);
  // Daily-text editions are separate yearly publications. Keep other-language
  // daily texts of the same year available even when their symbol differs.
  const key=series+(daily?`#daily:${year}`:'');
  if(readerLangCache.key===key&&Date.now()-readerLangCache.at<3000)return readerLangCache.list;
  const all=await allBooks(),byLang=new Map();
  for(const b of all){
    if(String(b.id)===String(book.id)||String(b.lang)===String(book.lang))continue;
    const sameSeries=seriesKeyFor(b)===series;
    const sameDaily=daily&&isDailyTextPublication(b)&&year>0&&Number(b.year||0)===year;
    if(!sameSeries&&!sameDaily)continue;
    const k=String(b.lang),prev=byLang.get(k);
    if(!prev||Number(b.importedAt||b.year||0)>Number(prev.importedAt||prev.year||0))byLang.set(k,b);
  }
  const list=[...byLang.values()];
  readerLangCache={key,at:Date.now(),list};
  return list;
}
async function updateReaderLanguageButton(){
  const btn=$('readerLangBtn');if(!btn)return;
  // A Bible chapter belongs to the edition it was opened from; language is
  // fixed there, so the edition switcher is only for ordinary publications.
  if(currentBook&&(currentBook.bibleData||currentBook.hasBible)){btn.style.display='none';return}
  try{const list=await readerSiblingEditions(currentBook);btn.style.display=list.length?'':'none';btn.title=list.length?t('切换语言版本'):t('语言版本')}catch(e){btn.style.display='none'}
}
let readerRestoreToken=0,readerRestoreActive=false,readerActiveView=null,pendingReaderView=null,sectionRestoreSeq=0;
function cancelReaderPositionRestore(){readerRestoreToken++;readerRestoreActive=false}
function readerViewSnapshot(){
  const body=$('readerBody'),doc=currentBook&&currentBook.docs&&currentBook.docs[currentIndex];
  if(!body||!doc)return null;
  let pid=readerVisiblePid(),el=null,anchorOffset=0,blockIndex=-1;
  try{
    const blocks=hlBlocks(hlRoot());
    if(pid)el=$('article').querySelector('[data-pid="'+CSS.escape(String(pid))+'"]');
    if(el)blockIndex=blocks.indexOf(el);
    if(!el){
      // Publications without paragraph ids still need a stable anchor, or a
      // late-loading image can clamp the saved scroll offset to the top.
      const threshold=body.getBoundingClientRect().top+72;
      for(let i=0;i<blocks.length;i++){
        const r=blocks[i].getBoundingClientRect();
        if(r.height<=0)continue;
        if((r.top<=threshold&&r.bottom>threshold)||r.top>threshold){el=blocks[i];blockIndex=i;break}
      }
      pid=el&&el.getAttribute?el.getAttribute('data-pid')||'':'';
    }
    if(el)anchorOffset=el.getBoundingClientRect().top-body.getBoundingClientRect().top;
  }catch(e){}
  return {bookId:String(currentBook.id),docId:String(doc.id),scrollTop:Number(body.scrollTop||0),pid,anchorOffset,blockIndex};
}
const READER_HISTORY_LIMIT=30;
let readerHistoryRestoring=false;
function historyTab(){return readerSessionTab||readerOriginSection||primarySection||'home'}
function pushReaderHistory(tab){
  tab=tab||historyTab();
  const snap=readerViewSnapshot();if(!snap||!tab)return;
  const list=sectionPageHistory[tab]||(sectionPageHistory[tab]=[]);
  const last=list[list.length-1];
  if(last&&String(last.bookId)===String(snap.bookId)&&String(last.docId)===String(snap.docId)&&Math.abs(Number(last.scrollTop||0)-Number(snap.scrollTop||0))<2)return;
  list.push({...snap,tab});
  if(list.length>READER_HISTORY_LIMIT)list.shift();
  scheduleReaderCacheSave();
}
function popReaderHistory(tab){
  const key=tab||historyTab();
  const list=sectionPageHistory[key];
  // Never let an entry recorded for another tab open that tab's article here.
  while(list&&list.length){
    const item=list.pop();
    if(item&&item.tab===key){scheduleReaderCacheSave();return item}
  }
  return null;
}
function clearReaderHistory(tab){
  if(tab&&sectionPageHistory[tab]){sectionPageHistory[tab]=[];scheduleReaderCacheSave()}
}
async function openReaderSnapshot(view,tab){
  if(!view||!view.bookId||!view.docId)return false;
  const m=String(view.docId).match(/^bible-(\d+)-(\d+)$/);
  if(m)return await openBibleChapterReader(view.bookId,Number(m[1]),Number(m[2]),0,tab)===true;
  const book=(currentBook&&String(currentBook.id)===String(view.bookId))?currentBook:await loadBook(view.bookId);if(!book)return false;
  return await openDocInBook(book,view.docId,'',tab)===true;
}
function storeReaderView(tab,useTarget){
  if(!tab)return;
  const doc=currentBook&&currentBook.docs&&currentBook.docs[currentIndex];
  let snap=null;
  if(useTarget&&readerRestoreActive&&readerActiveView&&doc&&String(readerActiveView.bookId)===String(currentBook.id)&&String(readerActiveView.docId)===String(doc.id))snap={...readerActiveView};
  if(!snap)snap=readerViewSnapshot();
  if(snap)sectionViews[tab]=snap;
  scheduleReaderCacheSave();
}
function restoreReaderPosition(view,tab){
  if(!view)return;
  const token=++readerRestoreToken,body=$('readerBody');
  if(!body)return;
  readerRestoreActive=true;readerActiveView={...view};
  const target=Math.max(0,Number(view.scrollTop||0));
  const apply=()=>{
    if(token!==readerRestoreToken)return;
    try{
      let usedAnchor=false;
      let el=null;
      if(view.pid){el=$('article').querySelector('[data-pid="'+CSS.escape(String(view.pid))+'"]')}
      // Fall back to the block position when ids change or the publication
      // has no usable paragraph id; this is still much better than top of page.
      if(!el&&Number.isFinite(Number(view.blockIndex))&&Number(view.blockIndex)>=0)el=hlBlocks(hlRoot())[Number(view.blockIndex)]||null;
      if(el){
        const bodyTop=body.getBoundingClientRect().top;
        const delta=el.getBoundingClientRect().top-bodyTop-Number(view.anchorOffset||0);
        if(Math.abs(delta)>1)body.scrollTop=Math.max(0,body.scrollTop+delta);
        usedAnchor=true;
      }
      if(!usedAnchor)body.scrollTop=target;
      else if(Math.abs(body.scrollTop-target)<2)body.scrollTop=target;
      if(tab&&sectionViews[tab]&&String(sectionViews[tab].docId)===String(view.docId)){sectionViews[tab].scrollTop=Number(body.scrollTop||0);scheduleReaderCacheSave()}
    }catch(e){}
  };
  apply();requestAnimationFrame(apply);
  // Late images/fonts can still change the article height. Keep re-applying
  // the anchor until the user touches or scrolls, which cancels the token.
  [80,240,500,900,1500,2500,3500,4500].forEach(ms=>setTimeout(apply,ms));
  setTimeout(()=>{if(token===readerRestoreToken)readerRestoreActive=false},3600);
  try{$('article').querySelectorAll('img').forEach(img=>{if(!img.complete)img.addEventListener('load',()=>{if(token===readerRestoreToken)apply()},{once:true})})}catch(e){}
}
function readerVisiblePid(){
  try{
    const body=$('readerBody'),article=$('article');
    if(!body||!article)return '';
    const threshold=body.getBoundingClientRect().top+72;
    const hits=[];let next=null,nextTop=Infinity;
    for(const el of article.querySelectorAll('[data-pid]')){
      const pid=el.getAttribute('data-pid');if(!pid)continue;
      const r=el.getBoundingClientRect();if(r.height<=0)continue;
      if(r.top<=threshold&&r.bottom>threshold)hits.push({el,r});
      else if(r.top>threshold&&r.top<nextTop){next=el;nextTop=r.top}
    }
    // Nested wrappers all "contain" the reading line. Pick the smallest one so
    // the saved anchor is the actual paragraph, not an outer article wrapper.
    if(hits.length){
      hits.sort((a,b)=>(a.r.height-b.r.height)||(b.r.top-a.r.top));
      return hits[0].el.getAttribute('data-pid')||'';
    }
    if(next)return next.getAttribute('data-pid')||'';
  }catch(e){}
  return '';
}
function closeReaderLangMenu(){const m=document.getElementById('readerLangMenu');if(m)m.remove()}
async function showReaderLangMenu(anchor){
  closeReaderLangMenu();
  const list=await readerSiblingEditions(currentBook);
  if(!list.length){say(t('语言版本'),t('没有可用的其他语言版本'));return}
  const menu=document.createElement('div');menu.id='readerLangMenu';menu.className='book-action-menu';
  const head=document.createElement('div');head.className='book-action-title';head.textContent=contentLangName(currentBook&&currentBook.lang);menu.appendChild(head);
  list.slice().sort((a,b)=>Number(a.lang)-Number(b.lang)).forEach(b=>{
    const btn=document.createElement('button');btn.className='book-action';btn.textContent=contentLangName(b.lang);
    btn.onclick=e=>{e.stopPropagation();switchReaderLanguage(b)};menu.appendChild(btn);
  });
  const rect=anchor.getBoundingClientRect();menu.style.left=Math.max(8,Math.min(rect.right-200,window.innerWidth-220))+'px';menu.style.top=(rect.bottom+6)+'px';
  document.body.appendChild(menu);clampToViewport(menu);
}
async function switchReaderLanguage(sibling){
  if(!currentBook||!sibling)return;
  const doc=currentBook.docs[currentIndex],pid=readerVisiblePid();
  const bibleMatch=String(doc&&doc.id||'').match(/^bible-(\d+)-(\d+)$/);
  if(bibleMatch){closeReaderLangMenu();readerUpRestoring=true;try{await openBibleChapterReader(sibling.id,Number(bibleMatch[1]),Number(bibleMatch[2]),0,readerSessionTab||readerOriginSection||primarySection||'bible',{skipUp:true})}finally{readerUpRestoring=false}return}
  const full=await loadBook(sibling.id);
  if(!full){say(t('语言版本'),t('找不到该出版物的数据。'));return}
  let target=null;
  // Daily-text documents are keyed by date, not by MEPS id (which is 0).
  if(doc&&(doc.datedText||doc.dateKey)){
    target=full.docs.find(d=>d.datedText&&String(d.dateKey)===String(doc.dateKey));
    if(!target&&doc.dateOffset!==undefined)target=full.docs.find(d=>d.datedText&&Number(d.dateOffset)===Number(doc.dateOffset));
  }
  if(!target&&doc&&doc.mepsId)target=full.docs.find(d=>String(d.mepsId)===String(doc.mepsId));
  if(!target&&doc)target=full.docs.find(d=>normId(d.title)===normId(doc.title));
  if(!target)target=full.docs[Math.min(Math.max(0,currentIndex),full.docs.length-1)];
  if(!target){say(t('语言版本'),t('找不到对应的文章。'));return}
  if(categoryPath(currentBook)[0]==='daily'||categoryPath(full)[0]==='daily')rememberDailyBook(full.id);
  closeReaderLangMenu();
  readerUpRestoring=true;try{await openDocInBook(full,target.id,pid||'',readerReturnSection)}finally{readerUpRestoring=false}
}
