// Reader panels: section view restore, link popovers, footnote/concordance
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
