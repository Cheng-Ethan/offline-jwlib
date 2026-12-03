// Publication/verse/commentary link routing from the reader and link panels.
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
