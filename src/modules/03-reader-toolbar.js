// Selection toolbar, highlight outline and context action bars.
function highlightLineRects(id){
  const spans=[...document.querySelectorAll('.hl[data-hl-id="'+CSS.escape(String(id))+'"]')];
  const rects=[];
  for(const span of spans){
    try{for(const r of span.getClientRects())if(r.width>1&&r.height>1)rects.push({left:r.left,right:r.right,top:r.top,bottom:r.bottom})}catch(e){}
  }
  rects.sort((a,b)=>a.top-b.top||a.left-b.left);
  const lines=[];
  for(const r of rects){
    let line=lines.find(l=>Math.abs(l.top-r.top)<4&&Math.abs(l.bottom-r.bottom)<6);
    if(!line){line={...r};lines.push(line)}
    else{line.left=Math.min(line.left,r.left);line.right=Math.max(line.right,r.right);line.top=Math.min(line.top,r.top);line.bottom=Math.max(line.bottom,r.bottom)}
  }
  lines.sort((a,b)=>a.top-b.top||a.left-b.left);
  const merged=[];
  for(const line of lines){
    const prev=merged[merged.length-1];
    if(prev&&Math.abs(prev.top-line.top)<5&&line.left<=prev.right+3&&line.right>=prev.left-3){
      prev.left=Math.min(prev.left,line.left);prev.right=Math.max(prev.right,line.right);
      prev.top=Math.min(prev.top,line.top);prev.bottom=Math.max(prev.bottom,line.bottom);
    }else merged.push({...line});
  }
  return merged;
}
function removeHighlightOutline(){
  for(const el of hlOutlineEls)el.remove();
  hlOutlineEls=[];
}
function showHighlightOutline(id){
  removeHighlightOutline();
  if(!id)return;
  const body=$('readerBody');
  const bodyRect=body?body.getBoundingClientRect():{top:0,bottom:window.innerHeight};
  const head=$('reader')&&$('reader').querySelector('.reader-head');
  const topLimit=head?head.getBoundingClientRect().bottom:0;
  for(const r of highlightLineRects(id)){
    const top=Math.max(r.top-2,topLimit),bottom=Math.min(r.bottom+2,bodyRect.bottom);
    if(bottom-top<6)continue;
    const box=document.createElement('div');
    box.className='hl-active-outline';
    box.style.left=(r.left-3)+'px';box.style.top=top+'px';
    box.style.width=(r.right-r.left+6)+'px';box.style.height=(bottom-top)+'px';
    document.body.appendChild(box);hlOutlineEls.push(box);
  }
}
function hideContextActions(){
  const bar=$('contextActions');
  if(bar){bar.classList.remove('show','mode-verse','mode-selection','mode-highlight','mode-block','colors-open');const ct=bar.querySelector('.ctx-color-toggle');if(ct)ct.setAttribute('aria-expanded','false');bar.querySelectorAll('[data-context-color]').forEach(b=>b.classList.remove('active'))}
  for(const el of verseActionTargets)if(el&&el.classList)el.classList.remove('verse-action-active');
  verseActionTargets=[];
  if(verseActionTarget&&verseActionTarget.classList)verseActionTarget.classList.remove('verse-action-active');
  if(blockActionTarget&&blockActionTarget.classList)blockActionTarget.classList.remove('block-action-active');
  removeHighlightOutline();
  document.querySelectorAll('.hl.context-highlight-active').forEach(el=>el.classList.remove('context-highlight-active'));
  contextActionState=null;verseActionTarget=null;verseActionState=null;blockActionState=null;blockActionTarget=null;contextToolbarRect=null;
}
function clearNativeArticleSelection(){
  try{
    const sel=window.getSelection();
    if(sel&&!sel.isCollapsed&&$('article')&&$('article').contains(sel.anchorNode))sel.removeAllRanges();
  }catch(e){}
}
function dismissRegionSelection(){
  hideContextActions();
  clearNativeArticleSelection();
}
function hideVerseActions(){hideContextActions()}
function hideHighlightToolbar(){hideContextActions()}
function currentArticleSelectionRange(fallback){
  try{
    const sel=window.getSelection();
    if(sel&&sel.rangeCount&&!sel.isCollapsed){
      const live=sel.getRangeAt(0);
      if($('article')&&$('article').contains(live.commonAncestorContainer))return live.cloneRange();
    }
  }catch(e){}
  return fallback;
}
function rangePlacementRect(range,fallback){
  let rects=[];try{rects=[...range.getClientRects()].filter(r=>r.width||r.height)}catch(e){}
  if(!rects.length)return fallback;
  const first=rects[0],last=rects[rects.length-1];
  let left=Infinity,right=-Infinity;
  rects.forEach(r=>{left=Math.min(left,r.left);right=Math.max(right,r.right)});
  return {top:first.top,bottom:last.bottom,left,width:right-left,height:last.height||first.height||24,lineHeight:last.height||first.height||24};
}
function placeSelectionToolbar(bar,rect){
  const w=bar.offsetWidth||180,h=bar.offsetHeight||44;
  const vb=viewportBox();
  const vw=vb.width,vh=vb.height,vx=vb.left,vy=vb.top;
  // Keep one line of space plus enough room for the native selection menu.
  // We cannot read the system menu's position, so reserve its height on the
  // chosen side: whether the system menu opens above or below the selection,
  // our bar then sits beyond it instead of underneath it.
  const line=Math.max(30,Math.min(48,(rect.lineHeight||rect.height||24)*1.3));
  // A one-line gap alone lands inside the native selection menu, so always
  // reserve a full menu height as well. This also covers touch-capable
  // laptops where `(pointer:coarse)` can still report false.
  const nativeMenu=88;
  const clear=line+nativeMenu;
  const minTop=vy+8,maxTop=Math.max(minTop,vy+vh-h-12);
  const above=rect.top-h-clear,below=rect.bottom+clear;
  const roomAbove=rect.top-minTop,roomBelow=maxTop-rect.bottom;
  let top;
  if(above>=minTop)top=above;
  else if(below+h<=maxTop)top=below;
  else top=roomAbove>=roomBelow?Math.max(minTop,above):Math.min(maxTop,below);
  const left=Math.max(vx+8,Math.min(rect.left+rect.width/2-w/2,vx+vw-w-8));
  bar.style.left=left+'px';bar.style.top=top+'px';
}
function showContextActions(state,rect){
  if(!state)return;
  hideContextActions();
  try{if(typeof clearReaderSearchReveal==='function')clearReaderSearchReveal()}catch(e){}
  const bar=$('contextActions');if(!bar)return;
  contextActionState=state;
  bar.classList.add('show','mode-'+state.kind);
  if(state.kind==='verse'){
    verseActionState=state.ctx;
    verseActionTargets=verseElementsForContext(state.ctx);
    verseActionTarget=verseActionTargets[0]||state.ctx.el;
    for(const el of verseActionTargets)if(el&&el.classList)el.classList.add('verse-action-active');
  }else if(state.kind==='highlight'){
    showHighlightOutline(state.highlightId);
  }else if(state.kind==='block'){
    blockActionState=state;blockActionTarget=state.el;
    if(blockActionTarget&&blockActionTarget.classList)blockActionTarget.classList.add('block-action-active');
  }
  const activeColor=state.kind==='highlight'?safeHighlightColor(state.color):state.kind==='selection'?getDefaultHighlightColor():'';
  if(activeColor)bar.querySelectorAll('[data-context-color]').forEach(b=>b.classList.toggle('active',String(b.getAttribute('data-context-color')).toLowerCase()===activeColor));
  const infoBtn=bar.querySelector('[data-context-act="info"]');
  if(infoBtn){
    const key=state.kind==='block'?'段落信息':'经文信息';
    infoBtn.setAttribute('data-i18n-title',key);infoBtn.setAttribute('data-i18n-aria-label',key);
    infoBtn.title=t(key);infoBtn.setAttribute('aria-label',t(key));
  }
  if(!rect)rect={left:window.innerWidth/2,top:window.innerHeight/2,bottom:window.innerHeight/2,width:0,height:0};
  if(state.kind==='selection'&&state.range)rect=rangePlacementRect(state.range,rect);
  contextToolbarRect=rect;
  placeSelectionToolbar(bar,rect);
}
function scheduleHighlightToolbar(e){
  if(Date.now()<contextBarGuardUntil)return;
  if(e&&e.target&&e.target.closest&&e.target.closest('#contextActions'))return;
  if(hlToolbarTimer)clearTimeout(hlToolbarTimer);
  const auto=hasDefaultHighlightColor();
  const ended=!!(e&&/^(mouseup|touchend|pointerup|pointercancel)$/.test(String(e.type||'')));
  // While a finger/mouse is still down the range is still growing. Do not
  // auto-colour a partial selection; wait for the gesture to finish.
  if(auto&&selectionGestureActive&&!ended)return;
  hlToolbarTimer=setTimeout(()=>{
    if(Date.now()<contextBarGuardUntil)return;
    const sel=window.getSelection();
    if(!sel||!sel.rangeCount||sel.isCollapsed||!$('article')){
      if(contextActionState&&contextActionState.kind==='selection')hideContextActions();
      return;
    }
    const range=sel.getRangeAt(0);
    if(!$('article').contains(range.commonAncestorContainer)){if(contextActionState&&contextActionState.kind==='selection')hideContextActions();return}
    const content=hlRoot();
    const rect=range.getBoundingClientRect();if(!rect||(!rect.width&&!rect.height)){if(contextActionState&&contextActionState.kind==='selection')hideContextActions();return}
    // Once the reader has a default colour, selecting text applies it
    // immediately. The colour icon stays collapsed for changing it later.
    if(auto){createHighlightFromRange(range,getDefaultHighlightColor()).catch(()=>{});return}
    // A selection that also touches existing highlights still counts as long
    // as some of it is new text; only skip when everything is already coloured.
    if(!content||!highlightTextRunsForRange(range).length){if(contextActionState&&contextActionState.kind==='selection')hideContextActions();return}
    showContextActions({kind:'selection',range:range.cloneRange()},rect);
  },ended?200:(auto?1200:80));
}
async function showHighlightActions(el,id){
  if(!el||!id)return;
  let h=null;try{h=await getOne('highlights',id)}catch(e){}
  if(!h)return;
  showContextActions({kind:'highlight',highlightId:String(id),color:safeHighlightColor(h.color)},el.getBoundingClientRect());
}
async function updateHighlightColor(id,color){
  const h=await getOne('highlights',id);if(!h)return;
  h.color=color;await saveHighlight(h);
  document.querySelectorAll('.hl[data-hl-id="'+CSS.escape(String(id))+'"]').forEach(el=>{el.style.backgroundColor=safeHighlightColor(color)});
}
async function clearHighlight(id){
  const h=await getOne('highlights',id);if(!h)return;
  if(h.noteId&&!(await askConfirm(t('清除颜色'),'清除这个高亮颜色？关联笔记会保留。')))return;
  try{await reqP(tx('highlights','readwrite').delete(id))}catch(e){}
  const spans=[...document.querySelectorAll('.hl[data-hl-id="'+CSS.escape(String(id))+'"]')];
  for(const span of spans){
    const parent=span.parentNode;if(!parent)continue;
    while(span.firstChild)parent.insertBefore(span.firstChild,span);
    parent.removeChild(span);
  }
  removeNoteMarker(id);
}
async function createHighlightFromRange(range,color){
  if(!currentBook||currentIndex<0)return;
  const d=currentBook.docs[currentIndex];if(!d)return;
  const content=hlRoot();if(!content)return;
  // Text that is already highlighted is skipped below. The rest of the range
  // is still coloured, so a selection that overlaps an old highlight adds to
  // it instead of being rejected as a whole.
  const runs=highlightTextRunsForRange(range);
  if(!runs.length)return;
  const segments=highlightSegmentsFromRuns(runs);
  if(!segments.length)return;
  const first=segments[0],last=segments[segments.length-1];
  const quote=segments.map(s=>s.quote).join(' ').replace(/\s+/g,' ').trim();
  if(!quote)return;
  const h={id:'hl-'+Date.now()+'-'+Math.random().toString(36).slice(2,7),bookId:String(currentBook.id),docId:String(d.id),seriesKey:seriesKeyFor(currentBook),mepsDocId:String(d.mepsId||''),pid:first.pid,blockIndex:first.blockIndex,startOffset:first.startOffset,endOffset:last.endOffset,quote,color:color||getDefaultHighlightColor(),noteId:null,createdAt:Date.now()};
  if(segments.length>1)h.segments=segments;
  // Replace the native tint with the permanent spans before saving, so the
  // colour stays continuous instead of dropping for a frame while IndexedDB
  // writes the record. Roll the paint back if the write fails.
  let painted=0;for(const run of runs)if(wrapTextRun(run,h.id,h.color))painted++;
  if(!painted)return null;
  hideHighlightToolbar();
  try{window.getSelection().removeAllRanges()}catch(e){}
  try{await saveHighlight(h)}catch(e){
    try{
      const spans=[...content.querySelectorAll('.hl[data-hl-id="'+CSS.escape(String(h.id))+'"]')];
      for(const span of spans){
        const parent=span.parentNode;if(!parent)continue;
        while(span.firstChild)parent.insertBefore(span.firstChild,span);
        parent.removeChild(span);
      }
    }catch(err){}
    say('保存失败',e&&e.message||String(e));
    return null;
  }
  return h;
}
