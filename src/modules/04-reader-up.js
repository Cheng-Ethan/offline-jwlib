// Reader up-button stack: section snapshots, TOC levels and exit-to-section.
function readerUpTab(){return readerSessionTab||readerOriginSection||primarySection||(bibleMode?'bible':(readerNavSection||'home'))}
function readerUpSectionSnapshot(tab,extra={}){
  const target=tab||'home';
  return {
    type:'section',tab:target,
    categoryTrail:categoryTrail.slice(),
    bibleSelectedBook:extra.bibleSelectedBook!==undefined?extra.bibleSelectedBook:bibleSelectedBook,
    bibleSection:extra.bibleSection||bibleSection,
    scrollTop:Number(navScroll[target]||0)
  };
}
function resetReaderUpStack(tab,extra){
  if(readerUpRestoring)return;
  readerUpStack=[readerUpSectionSnapshot(tab,extra)];
}
function pushReaderUpView(){
  if(readerUpRestoring||!currentBook)return;
  const doc=currentBook.docs&&currentBook.docs[currentIndex];
  if(!doc)return;
  readerUpStack.push({
    type:'reader',tab:readerUpTab(),bookId:currentBook.id,docId:doc.id,
    scrollTop:Number($('readerBody').scrollTop||0),anchor:readerVisiblePid(),
    linkPanel:captureLinkPanelSnapshot()
  });
}
function pushReaderUpToc(){
  if(readerUpRestoring||!currentBook)return;
  const top=readerUpStack[readerUpStack.length-1];
  if(top&&top.type==='toc')return;
  readerUpStack.push({type:'toc',tab:readerUpTab(),bookId:currentBook.id});
}
function showReaderTocLevel(){
  closeReaderToolsMenu();
  if(window.innerWidth<1100){rememberPanelFocus($('drawer'));$('drawer').style.display='block';setTimeout(()=>focusSafely($('closeDrawer')),0)}
  else if(tocHidden){tocHidden=false;try{localStorage.setItem('offlineLibraryTocHidden','0')}catch(e){};applyTocState()}
}
async function restoreReaderUpView(snap){
  if(!snap||!snap.bookId||!snap.docId)return false;
  readerUpRestoring=true;
  try{
    const ok=await openReaderSnapshot({bookId:snap.bookId,docId:snap.docId,scrollTop:snap.scrollTop,anchor:snap.anchor},snap.tab);
    if(!ok)return false;
    restoreReaderPosition(snap,snap.tab);
    if(snap.linkPanel)setTimeout(()=>restoreLinkPanelSnapshot(snap.linkPanel),0);
    return true;
  }finally{readerUpRestoring=false}
}
async function readerUpExitToSection(snap){
  readerReturnSection=null;readerOriginSection=null;readerSessionTab=null;readerReturnTarget=null;readerSearchReturn=null;
  clearUrls();bibleMode=false;setBibleToolbar(false);setReaderChromeHidden(false);
  $('reader').style.display='none';$('home').style.display='block';$('bottomNav').style.display='grid';
  if(snap.tab==='bible'){bibleSelectedBook=snap.bibleSelectedBook!==undefined?snap.bibleSelectedBook:null;bibleSection=snap.bibleSection||'正文'}
  categoryTrail=Array.isArray(snap.categoryTrail)?snap.categoryTrail.slice():[];
  readerUpStack=[];
  try{delete sectionViews[snap.tab]}catch(e){}
  clearReaderHistory(snap.tab);
  await setPrimaryNav(snap.tab||'home',{skipRestore:true,forceRender:true});
  if(snap.scrollTop)setTimeout(()=>{try{window.scrollTo(0,Number(snap.scrollTop)||0)}catch(e){}},0);
}
$('readerUpBtn').onclick=async()=>{
  if($('reader').style.display!=='block')return;
  hideVerseActions();cancelReaderPositionRestore();tabEpoch++;
  if(currentBook&&!bibleMode&&currentIndex>=0){const hd=currentBook.docs[currentIndex];if(hd)await recordHistory(currentBook,hd,$('readerBody').scrollTop)}
  closeLinkPopover();
  while(readerUpStack.length){
    const snap=readerUpStack.pop();
    if(snap.type==='toc'){showReaderTocLevel();return}
    if(snap.type==='reader'){
      const cur=currentBook&&currentBook.docs&&currentBook.docs[currentIndex];
      if(cur&&String(currentBook.id)===String(snap.bookId)&&String(cur.id)===String(snap.docId))continue;
      if(await restoreReaderUpView(snap))return;
      continue;
    }
    if(snap.type==='section'){await readerUpExitToSection(snap);return}
  }
  await readerUpExitToSection(readerUpSectionSnapshot(readerUpTab()));
};
$('backBtn').onclick=async()=>{
 hideVerseActions();closeLinkPopover();cancelReaderPositionRestore();tabEpoch++;
 if(readerSearchReturn){
   const state=readerSearchReturn;readerSearchReturn=null;
   const tab=state.tab||primarySection||'library';
   readerReturnTarget=null;readerReturnSection=null;readerOriginSection=null;readerSessionTab=null;readerUpStack=[];
   clearUrls();bibleMode=false;setBibleToolbar(false);
   setReaderChromeHidden(false);$('reader').style.display='none';$('home').style.display='block';$('bottomNav').style.display='grid';
   try{delete sectionViews[tab]}catch(e){}
   clearReaderHistory(tab)
   await setPrimaryNav(tab,{skipRestore:true,forceRender:true});
   await restoreReaderSearch(state);
   return;
 }
 if(readerReturnTarget&&readerReturnTarget.type==='publication'){
   const target=readerReturnTarget;readerReturnTarget=null;
   clearUrls();bibleMode=false;setBibleToolbar(false);
   const source=await loadBook(target.bookId);
   if(source){
     const docId=target.docId||(source.docs&&source.docs[0]&&source.docs[0].id);
     const ok=await openDocInBook(source,docId,target.anchor?'#'+target.anchor:'',target.tab);
     if(ok){restoreReaderScroll(target.scrollTop);return}
   }
   setReaderChromeHidden(false);$('reader').style.display='none';$('home').style.display='block';$('bottomNav').style.display='grid';
   readerSessionTab=null;readerOriginSection=null;
   setPrimaryNav(target.tab||'library',{skipRestore:true,forceRender:true});return;
 }
 if(currentBook&&!bibleMode&&currentIndex>=0){const hd=currentBook.docs[currentIndex];if(hd)await recordHistory(currentBook,hd,$('readerBody').scrollTop)}
 const historySection=readerSessionTab||readerOriginSection||primarySection||(bibleMode?'bible':(readerNavSection||'home'));
 let previousPage=popReaderHistory(historySection);
 while(previousPage){
   readerHistoryRestoring=true;
   let ok=false;try{ok=await openReaderSnapshot(previousPage,historySection)}finally{readerHistoryRestoring=false}
   if(ok){restoreReaderPosition(previousPage,historySection);return}
   previousPage=popReaderHistory(historySection);
 }
 const ret=readerSessionTab||readerOriginSection||primarySection||(bibleMode?'bible':(readerNavSection||readerReturnSection));
 readerReturnSection=null;readerOriginSection=null;readerSessionTab=null;readerReturnTarget=null;readerSearchReturn=null;readerUpStack=[];
 clearUrls();bibleMode=false;setBibleToolbar(false);setReaderChromeHidden(false);$('reader').style.display='none';$('home').style.display='block';$('bottomNav').style.display='grid';
 if(ret){
   // Leaving the reader with the back arrow means this tab's current page is
   // the section page again. Do not reopen the article on the next tab tap.
   try{delete sectionViews[ret]}catch(e){}
   clearReaderHistory(ret)
   setPrimaryNav(ret,{skipRestore:true,forceRender:true});return;
 }
 renderBooks();
