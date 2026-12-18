// Link popovers/side panel: open, close, title, position and snapshots.
function linkPanelDocked(){return window.innerWidth>=1100}
let linkPopovers=[],linkPopoverPositionRaf=0;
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
  const entry={root,titleEl:root.querySelector('.link-popover-title'),bodyEl:body,anchor:null};
  watchLinkPopoverSize(entry);
  return entry;
}
function ensureLinkPopover(){
  if(linkPopovers.length)return topLinkPopover();
  const root=$('linkPopover');if(!root)return null;
  root.style.display='block';
  const entry={root,titleEl:$('linkPopoverTitle'),bodyEl:$('linkPopoverBody'),anchor:null};
  linkPopovers=[entry];
  watchLinkPopoverSize(entry);
  return entry;
}
function closeTopLinkPopover(){
  const entry=linkPopovers.pop();if(!entry)return false;
  if(entry.resizeObserver){try{entry.resizeObserver.disconnect()}catch(e){}entry.resizeObserver=null}
  if(entry.bodyEl)entry.bodyEl.innerHTML='';
  if(entry.root&&entry.root.id==='linkPopover')entry.root.style.display='none';
  else if(entry.root&&entry.root.parentNode)entry.root.parentNode.removeChild(entry.root);
  restorePanelFocus(entry.root);
  if(!linkPopovers.length)document.body.classList.remove('reader-panel-open');
  return true;
}
function closeLinkPopover(restore=true){
  const pop=$('linkPopover');
  if(linkPopoverPositionRaf){cancelAnimationFrame(linkPopoverPositionRaf);linkPopoverPositionRaf=0}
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
// Cross-reference verse bodies are filled in asynchronously after the popup
// opens, so it can grow from a short placeholder to its full max-height. Keep
// the box on screen while it grows; otherwise a popup opened near the bottom
// stays anchored low and its lower lines remain below the viewport even at max
// scroll.
function scheduleLinkPopoverPosition(){
  if(linkPopoverPositionRaf)return;
  linkPopoverPositionRaf=requestAnimationFrame(()=>{
    linkPopoverPositionRaf=0;
    if(linkPanelDocked())return;
    linkPopovers.forEach((entry,index)=>{
      if(entry&&entry.root&&entry.root.style.display!=='none')positionLinkPopover(entry.anchor,index);
    });
  });
}
function watchLinkPopoverSize(entry){
  if(!entry||!entry.root||typeof ResizeObserver==='undefined')return;
  try{
    entry.resizeObserver=new ResizeObserver(scheduleLinkPopoverPosition);
    entry.resizeObserver.observe(entry.root);
  }catch(e){entry.resizeObserver=null}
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
