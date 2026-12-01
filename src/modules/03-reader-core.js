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
  closeLinkPopover();showReaderNav(origin||primarySection);bibleMode=false;bibleReturn=null;setBibleToolbar(false);
  currentBook=await loadBook(id);if(!currentBook||epoch!==tabEpoch)return;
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
// scrolling up restores them. Removing the header shifts the body up by its
// height, so scrollTop is compensated to keep the current line in place.
let readerChromeLastY=0;
function setReaderChromeHidden(hidden){
  const on=!!hidden&&window.matchMedia('(max-width:899px)').matches&&$('reader').style.display==='block';
  if(document.body.classList.contains('reader-chrome-hidden')===on)return;
  document.body.classList.toggle('reader-chrome-hidden',on);
  if(on){try{closeReaderToolsMenu()}catch(e){}}
  const body=$('readerBody');
  if(body){
    // Keep the same line under the finger when the header leaves the flow.
    const max=Math.max(0,body.scrollHeight-body.clientHeight);
    body.scrollTop=Math.max(0,Math.min(max,body.scrollTop+(on?-56:56)));
    readerChromeLastY=body.scrollTop;
  }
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
  closeLinkPopover();showReaderNav(returnSection||origin||primarySection);bibleMode=false;bibleReturn=null;setBibleToolbar(false);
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
  currentObjectUrls=[];
}
async function docAssetMap(book,html){
  const bookId=book&&book.id;
  if(!bookId)return {};
  let assets;
  if(Array.isArray(book.assets)&&book.assets.length)assets=book.assets;
  else assets=await loadAssetsForHtml(bookId,book.gen,html);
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
function linkPanelDocked(){return window.innerWidth>=1100}
let linkPopovers=[];
function topLinkPopover(){return linkPopovers[linkPopovers.length-1]||null}
function linkPanelTitleEl(){return linkPanelDocked()?$('readerSidePanelTitle'):(topLinkPopover()&&topLinkPopover().titleEl||null)}
function linkPanelOpen(){return linkPanelDocked()?document.body.classList.contains('reader-panel-open'):linkPopovers.length>0}
function newLinkPopover(){
  const base=$('linkPopover');if(!base)return null;
  const root=base.cloneNode(true);
  root.removeAttribute('id');
  root.querySelectorAll('[id]').forEach(el=>el.removeAttribute('id'));
  root.classList.add('link-popover-stacked');
  root.style.display='block';
  const close=root.querySelector('.link-popover-close');
  if(close)close.onclick=e=>{e.preventDefault();e.stopPropagation();closeTopLinkPopover()};
  const body=root.querySelector('.link-popover-body');
  if(body)body.addEventListener('click',handleLinkPanelClick);
  document.body.appendChild(root);
  return {root,titleEl:root.querySelector('.link-popover-title'),bodyEl:body,anchor:null};
}
function ensureLinkPopover(){
  if(linkPopovers.length)return topLinkPopover();
  const root=$('linkPopover');if(!root)return null;
  root.style.display='block';
  const entry={root,titleEl:$('linkPopoverTitle'),bodyEl:$('linkPopoverBody'),anchor:null};
  linkPopovers=[entry];
  return entry;
}
function closeTopLinkPopover(){
  const entry=linkPopovers.pop();if(!entry)return false;
  if(entry.bodyEl)entry.bodyEl.innerHTML='';
  if(entry.root&&entry.root.id==='linkPopover')entry.root.style.display='none';
  else if(entry.root&&entry.root.parentNode)entry.root.parentNode.removeChild(entry.root);
  restorePanelFocus(entry.root);
  if(!linkPopovers.length)document.body.classList.remove('reader-panel-open');
  return true;
}
function closeLinkPopover(restore=true){
  const pop=$('linkPopover');
  while(linkPopovers.length)closeTopLinkPopover();
  document.body.classList.remove('reader-panel-open');
  if(pop){pop.style.display='none';if(restore)restorePanelFocus(pop)}
  const popBody=$('linkPopoverBody');if(popBody)popBody.innerHTML='';
  const sideBody=$('readerSidePanelBody');if(sideBody)sideBody.innerHTML='';
}
// Snapshot the link window so the bottom-right "return to source" button can
// put the reader back exactly where the link was opened, including an open
// popover/side panel. The HTML is already sanitised and click handling is
// delegated on the panel body, so re-inserting it keeps links working.
function captureLinkPanelSnapshot(){
  if(!linkPanelOpen())return null;
  if(linkPanelDocked()){
    const t=$('readerSidePanelTitle'),b=$('readerSidePanelBody');
    if(!b)return null;
    return {docked:true,title:t?t.textContent:t('链接内容'),html:b.innerHTML,scrollTop:Number(b.scrollTop||0)};
  }
  const e=topLinkPopover();if(!e)return null;
  const r=e.root.getBoundingClientRect();
  return {docked:false,title:e.titleEl?e.titleEl.textContent:t('链接内容'),html:e.bodyEl?e.bodyEl.innerHTML:'',scrollTop:Number(e.bodyEl&&e.bodyEl.scrollTop||0),rect:{left:r.left,top:r.top,right:r.right,bottom:r.bottom,width:r.width,height:r.height}};
}
function restoreLinkPanelSnapshot(snap){
  if(!snap)return;
  closeLinkPopover(false);
  if(snap.docked){
    const b=$('readerSidePanelBody');if(!b)return;
    setLinkPanelTitle(snap.title||t('链接内容'),null,false);
    b.innerHTML=snap.html||'';b.scrollTop=Number(snap.scrollTop||0);
    document.body.classList.add('reader-panel-open');
    return;
  }
  const e=ensureLinkPopover();if(!e)return;
  setLinkPanelTitle(snap.title||t('链接内容'),null,false);
  e.bodyEl.innerHTML=snap.html||'';e.bodyEl.scrollTop=Number(snap.scrollTop||0);
  const box=snap.rect?{getBoundingClientRect:()=>snap.rect}:null;
  e.anchor=box;positionLinkPopover(box,0);
}
function positionLinkPopover(anchorEl,index){
  const root=(index!==undefined&&linkPopovers[index]&&linkPopovers[index].root)||$('linkPopover');
  if(!root)return;
  const w=root.offsetWidth,h=root.offsetHeight;
  const vb=viewportBox(),vw=vb.width,vh=vb.height;
  const rect=anchorEl?.getBoundingClientRect?.();
  const prev=(index!==undefined&&index>0&&linkPopovers[index-1])?linkPopovers[index-1].root:null;
  let left=0,top=0;
  if(prev){
    // Cascade each popup up and slightly right from the one below it, so the
    // previous popup stays visible at the edge instead of being fully covered.
    const pr=prev.getBoundingClientRect();
    left=pr.left+20;
    top=pr.top-18;
  }else{
    left=rect?rect.left:Math.max(vb.left+12,vb.left+(vw-w)/2);
    top=rect?rect.bottom+8:Math.max(vb.top+70,vb.top+(vh-h)/2);
    if(rect&&top+h>vb.top+vh-12)top=rect.top-h-8;
  }
  left=Math.max(vb.left+10,Math.min(left,vb.left+vw-w-10));
  top=Math.max(vb.top+62,Math.min(top,vb.top+vh-h-10));
  root.style.left=left+'px';root.style.top=top+'px';clampToViewport(root,10);
}
function setLinkPanelTitle(title,onClick,disabled){
  const el=linkPanelTitleEl();if(!el)return;
  el.textContent='';
  el.classList.toggle('has-link-title',!!onClick&&!disabled);
  el.classList.toggle('is-disabled',!!disabled);
  if(disabled)el.setAttribute('aria-disabled','true');else el.removeAttribute('aria-disabled');
  if(onClick&&!disabled){
    const btn=document.createElement('button');btn.type='button';btn.className='link-panel-title-link';
    btn.textContent=title||t('链接内容');
    btn.onclick=async e=>{e.preventDefault();e.stopPropagation();if(btn.disabled)return;btn.disabled=true;try{await onClick()}finally{btn.disabled=false}};
    el.appendChild(btn);
  }else el.textContent=title||t('链接内容');
}
async function showLinkPopover(title,rawHtml,book,anchorEl,anchor='',opts={}){
  hideVerseActions();
  const docked=linkPanelDocked();
  const map=await docAssetMap(book,String(rawHtml||''));
  const clean=cleanHtml(String(rawHtml||''),map);
  // Desktop keeps one persistent side panel. On touch widths every link inside
  // a popover opens a new popup stacked above the current one.
  let entry=null;
  if(!docked){
    if(linkPopovers.length){
      entry=newLinkPopover();
      if(entry)linkPopovers.push(entry);
    }else entry=ensureLinkPopover();
  }
  if(!docked&&!entry)return null;
  const body=docked?$('readerSidePanelBody'):entry.bodyEl;
  if(!body)return null;
  setLinkPanelTitle(title,opts&&opts.onTitleClick,!!(opts&&opts.titleDisabled));
  body.innerHTML='';body.scrollTop=0;
  const content=document.createElement('div');content.className='publication-content publication-content-'+readerKind(book);content.innerHTML=clean.body||('<p>'+t('没有可显示的内容。')+'</p>');body.appendChild(content);
  applyPublicationStyles(content,clean.styles);
  applyPublicationDesignClasses(content);
  applyFootnoteMarkers(content);
  applyPinyinDom(body);
  if(docked)document.body.classList.add('reader-panel-open');
  else {
    entry.anchor=anchorEl||null;
    const index=linkPopovers.length-1;
    entry.root.style.zIndex=String(40+index);
    rememberPanelFocus(entry.root);
    setTimeout(()=>focusSafely(entry.root.querySelector('.link-popover-close')),0);
  }
  requestAnimationFrame(()=>{
    if(!docked)positionLinkPopover(entry.anchor,linkPopovers.length-1);
    if(anchor){
      const value=decodeURIComponent(String(anchor).replace(/^#/,''));
      let target=body.querySelector('#'+CSS.escape(value));
      if(!target&&/^p?\\d+$/i.test(value)){
        const pid=value.replace(/^p/i,'');
        target=body.querySelector('[data-pid="'+pid+'"],[data-pnum="'+pid+'"],[id="p'+pid+'"],#par'+pid);
      }
      if(target)target.scrollIntoView({block:'start'});
    }
  });
  return body;
}
function findAnchorTarget(anchor){
  if(!anchor)return null;
  const value=decodeURIComponent(String(anchor).replace(/^#/,''));
  let el=$('article').querySelector('#'+CSS.escape(value));
  if(!el&&/^p?\d+$/i.test(value)){
    const pid=value.replace(/^p/i,'');
    el=$('article').querySelector('[data-pid="'+pid+'"],[data-pnum="'+pid+'"],[id="p'+pid+'"],#par'+pid);
  }
  return el;
}
function readerKind(book){const p=categoryPath(book);if(book?.bibleData||book?.hasBible||p[0]==='bible')return 'bible';if(p[0]==='magazines')return 'magazine';if(p[0]==='meetings')return 'meeting';if(p[0]==='daily')return 'daily';if(p[0]==='brochures')return 'brochure';if(p[0]==='books')return 'book';return 'general'}
function markerTextNode(el){
  const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
  let node=null;
  while((node=walker.nextNode())){
    if(String(node.nodeValue||'').trim())return node;
  }
  return null;
}
function applyBibleCrossRefMarkers(root,book){
  if(!root||!book||!book.bibleData)return;
  const data=book.bibleData;
  root.querySelectorAll('.m[data-mid]').forEach(el=>{
    el.querySelectorAll('.tt').forEach(n=>n.remove());el.removeAttribute('style');
    const v=el.closest('.v');const ctx=v?verseContext(v):null;
    const bookNum=ctx?ctx.bookNum:0,mid=String(el.getAttribute('data-mid')||'');
    if(bookNum&&((data.blockRefs||{})[`${bookNum}:${mid}`]||[]).length){el.classList.add('xref-marker');el.title=t('相关经文')}
  });
  root.querySelectorAll('.v').forEach(v=>{const ctx=verseContext(v);if(ctx&&((data.crossRefs||{})[ctx.key]||[]).length)v.querySelectorAll('.cl').forEach(el=>el.classList.add('verse-xref'))});
}
function applyFootnoteMarkers(root){
  if(!root)return;
  // Footnotes in JWPUB are lettered a/b/c. Use only monochrome text symbols:
  // glyphs such as U+2733 or U+271D can be rendered as coloured emoji on iOS
  // and Android, which is why some markers looked like green/purple boxes.
  // Numbering restarts for each verse so the symbols follow the inline order.
  const symbols=['*','†','‡','§','‖','¶','#'];
  const groups=new Map();
  root.querySelectorAll('.fn[data-fnid]').forEach(el=>{
    el.querySelectorAll('.tt').forEach(n=>n.remove());el.removeAttribute('style');
    const groupEl=el.closest('.v,.bible-verse')||root;
    const groupKey=groupEl.id||groupEl.getAttribute&&groupEl.getAttribute('data-bible-verse')||'root';
    let group=groups.get(groupKey);
    if(!group){group={byId:new Map(),next:0};groups.set(groupKey,group)}
    const id=String(el.getAttribute('data-fnid')||'');
    let sym=group.byId.get(id);
    if(!sym){sym=symbols[group.next%symbols.length];group.next++;group.byId.set(id,sym)}
    const node=markerTextNode(el);
    if(node)node.nodeValue=node.nodeValue.replace(/^(\s*)\S/, (m,ws)=>ws+sym);
    else el.insertBefore(document.createTextNode(sym),el.firstChild);
    el.dataset.fnSymbol=sym;el.title=t('脚注');
  });
}
function footnoteTarget(root,id){
  if(!root)return null;
  let nodes=[];try{nodes=[...root.querySelectorAll('[data-fnid="'+CSS.escape(String(id))+'"]')]}catch(e){}
  return nodes.find(el=>!el.classList.contains('fn'))||null;
}
function footnoteBodyHtml(target){
  if(!target)return '';
  const clone=target.cloneNode(true);
  clone.querySelectorAll('.fn-symbol,.tt').forEach(n=>n.remove());
  return clone.innerHTML;
}
async function showFootnote(el){
  const id=String(el&&el.getAttribute('data-fnid')||'');
  if(!id)return;
  const scope=el.closest('.publication-content')||$('article');
  let target=footnoteTarget(scope,id);
  // A footnote marker inside a link preview may point back to the article's
  // footnote block outside the popover.
  if(!target&&scope!==$('article'))target=footnoteTarget($('article'),id);
  if(!target){say(t('脚注'),t('没有找到对应的脚注正文。'));return}
  const symbol=String(el.dataset&&el.dataset.fnSymbol||'*');
  const html=`<div class="verse-ref-section"><p class="verse-ref-label">${safeText(symbol+' '+t('脚注'))}</p>${footnoteBodyHtml(target)}</div>`;
  await showLinkPopover(t('脚注'),html,currentBook,el);
}
function setReaderHeading(d){
  const box=$('readerTitle');if(!box)return;
  const pub=String(currentBook&&(currentBook.displayTitle||currentBook.title)||'').trim();
  const doc=String(d&&d.title||'').trim();
  box.textContent='';
  const docEl=document.createElement('span');docEl.className='reader-title-doc';docEl.textContent=doc||pub||t('出版物');
  if(pub&&doc&&pub!==doc){
    const pubEl=document.createElement('span');pubEl.className='reader-title-book';pubEl.textContent=pub;
    box.append(pubEl,docEl);
  }else box.appendChild(docEl);
  box.title=[pub,doc].filter(Boolean).join(' · ');
}
