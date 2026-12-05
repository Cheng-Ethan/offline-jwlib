// Restore the per-section view state and per-document asset URLs.
// markers and the reader heading.
async function restoreSectionViewCore(tab){
  const epoch=tabEpoch;
  const saved=sectionViews[tab];if(!saved||!saved.bookId||!saved.docId)return false;
  const v={...saved};
  const m=String(v.docId).match(/^bible-(\d+)-(\d+)$/);
  let ok=false;
  const seq=++sectionRestoreSeq;
  // Restore from a copy: sectionViews[tab] is also updated by the scroll
  // listener while the new article is being laid out.
  pendingReaderView={...v};
  // Restoring a tab is not navigation inside the reader. The previous tab's
  // article is still on screen while this one loads, so it must not be pushed
  // into the target tab's back history or be mistaken for the source of a
  // Bible jump. Otherwise the back arrow of this tab would reopen the article
  // that was being read in the other tab.
  readerSessionTab=tab;readerOriginSection=tab;
  readerHistoryRestoring=true;
  try{
    if(m){ok=await openBibleChapterReader(v.bookId,Number(m[1]),Number(m[2]),0,tab)===true;}
    else{const book=(currentBook&&String(currentBook.id)===String(v.bookId))?currentBook:await loadBook(v.bookId);if(!book||epoch!==tabEpoch)return false;ok=await openDocInBook(book,v.docId,'',tab);}
  }finally{
    // A newer tab restore owns these globals now; do not clear them under it.
    if(seq===sectionRestoreSeq){pendingReaderView=null;readerHistoryRestoring=false}
  }
  if(!ok||epoch!==tabEpoch||seq!==sectionRestoreSeq)return false;
  // A saved view can point at a book whose body is no longer readable (deleted
  // source, damaged record). Show that tab's section page instead of a blank
  // reader that looks frozen.
  const content=$('article')&&$('article').querySelector('.publication-content');
  if(!content||!content.textContent.trim()||content.querySelector('.reader-empty-body'))return false;
  restoreReaderPosition(v,tab);
  return true;
}
function restoreSectionView(tab){
  const endPerf=perfStart('恢复阅读位置',{tab});
  return Promise.resolve(restoreSectionViewCore(tab)).then(
    ok=>{endPerf({ok:ok?1:0});return ok},
    e=>{endPerf({ok:0});throw e}
  );
}
function clearUrls(bookId){
  for(const [k,u] of [...assetUrlCache]){
    if(bookId!==undefined&&!k.startsWith(String(bookId)+'::'))continue;
    try{URL.revokeObjectURL(u)}catch(e){}
    assetUrlCache.delete(k);
  }
}
async function docAssetMap(book,html){
  const bookId=book&&book.id;
  if(!bookId)return {};
  let assets;
  if(Array.isArray(book.assets)&&book.assets.length)assets=book.assets;
  else assets=await loadAssetsForHtml(bookId,book.gen,html,book.sourceBacked,bookMayHaveSource(book));
  const map={},counts={};
  for(const a of assets){
    const name=String(a.name||'').replace(/\\/g,'/').toLowerCase();
    if(!name)continue;
    const base=name.split('/').pop();
    const ck=String(bookId)+'::'+String(a.name);
    let url=assetUrlCache.get(ck);
    if(!url){try{url=URL.createObjectURL(a.blob);assetUrlCache.set(ck,url)}catch(e){continue}}
    map[name]=url;counts[base]=(counts[base]||0)+1;map['$base:'+base]=url;
  }
  for(const base of Object.keys(counts))if(counts[base]>1)delete map['$base:'+base];
  return map;
}
