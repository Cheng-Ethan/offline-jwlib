// Full-screen image viewer. A tap on an article image opens it; the overlay
// is viewport-sized, so rotating the device simply re-fits the picture. Pinch
// zoom, drag panning, double-tap zoom and the +/−/fit buttons all share one
// transform state that is clamped to the visible area.
const IMAGE_VIEWER_MAX_SCALE=6;
const imageViewerBox=$('imageViewer'),imageViewerStage=$('imageViewerStage'),imageViewerImg=$('imageViewerImg'),imageViewerCaption=$('imageViewerCaption'),imageViewerHint=$('imageViewerHint');
const imageViewerState={open:false,scale:1,tx:0,ty:0,viewW:0,viewH:0,viewCx:0,viewCy:0,pointers:new Map(),drag:null,pinch:null,moved:false,tapOnImage:false,suppressClickUntil:0,lastTapAt:0,lastTapX:0,lastTapY:0,hintTimer:0};
function imageViewerCaptionFor(img){
  let text=String(img&&img.getAttribute('alt')||'').replace(/\s+/g,' ').trim();
  if(!text&&img){
    const fig=img.closest('figure');
    const cap=fig&&fig.querySelector('figcaption');
    if(cap)text=String(cap.textContent||'').replace(/\s+/g,' ').trim();
  }
  if(!text&&img)text=String(img.getAttribute('title')||'').replace(/\s+/g,' ').trim();
  return text;
}
function imageViewerCandidate(img){
  if(!img||img===imageViewerImg||!img.closest)return false;
  if(!img.closest('#article'))return false;
  // The publication marks decorative icons with `suppressZoom`; they must not
  // open a full-screen viewer just because their CSS width is larger than the
  // tiny 40px heuristic.
  if(img.closest('.suppressZoom'))return false;
  // An image that is the label of a working link keeps behaving as a link.
  if(img.closest('a[data-jwlink],a[data-externalLink]'))return false;
  const src=img.currentSrc||img.getAttribute('src')||'';
  if(!src)return false;
  const rect=img.getBoundingClientRect();
  const w=rect.width||img.width||img.naturalWidth||0;
  const h=rect.height||img.height||img.naturalHeight||0;
  if(w&&h&&w<40&&h<40)return false;
  return true;
}
function imageViewerMeasure(){
  if(!imageViewerStage)return;
  const cs=getComputedStyle(imageViewerStage);
  const pl=parseFloat(cs.paddingLeft)||0,pr=parseFloat(cs.paddingRight)||0,pt=parseFloat(cs.paddingTop)||0,pb=parseFloat(cs.paddingBottom)||0;
  const rect=imageViewerStage.getBoundingClientRect();
  const st=imageViewerState;
  st.viewW=Math.max(0,rect.width-pl-pr);st.viewH=Math.max(0,rect.height-pt-pb);
  st.viewCx=rect.left+pl+st.viewW/2;st.viewCy=rect.top+pt+st.viewH/2;
}
function imageViewerApplyTransform(){
  if(!imageViewerStage||!imageViewerImg)return;
  const st=imageViewerState;
  if(!st.viewW||!st.viewH)imageViewerMeasure();
  const baseW=imageViewerImg.clientWidth||0,baseH=imageViewerImg.clientHeight||0;
  if(st.scale<=1.001){st.tx=0;st.ty=0}
  else{
    const maxX=Math.max(0,(baseW*st.scale-st.viewW)/2);
    const maxY=Math.max(0,(baseH*st.scale-st.viewH)/2);
    st.tx=Math.min(maxX,Math.max(-maxX,st.tx));
    st.ty=Math.min(maxY,Math.max(-maxY,st.ty));
  }
  imageViewerImg.style.transform=`translate3d(${st.tx.toFixed(2)}px,${st.ty.toFixed(2)}px,0) scale(${st.scale.toFixed(4)})`;
  imageViewerStage.classList.toggle('is-zoomed',st.scale>1.001);
}
function imageViewerZoomTo(next,x,y){
  if(!imageViewerStage)return;
  const st=imageViewerState;
  if(!st.viewW||!st.viewH)imageViewerMeasure();
  const cx=st.viewCx,cy=st.viewCy;
  const px=Number.isFinite(x)?x:cx,py=Number.isFinite(y)?y:cy;
  const old=st.scale;
  const scale=Math.min(IMAGE_VIEWER_MAX_SCALE,Math.max(1,Number(next)||1));
  if(Math.abs(scale-old)<0.0001)return;
  // Keep the point under the fingers/cursor anchored while the scale changes.
  const k=scale/old;
  st.tx=(px-cx)-k*((px-cx)-st.tx);
  st.ty=(py-cy)-k*((py-cy)-st.ty);
  st.scale=scale;
  imageViewerApplyTransform();
}
function imageViewerToggleZoom(x,y){
  if(imageViewerState.scale>1.05)imageViewerZoomTo(1);
  else imageViewerZoomTo(2.5,x,y);
}
function imageViewerShowHint(){
  if(!imageViewerHint)return;
  clearTimeout(imageViewerState.hintTimer);
  imageViewerHint.classList.remove('hide');
  imageViewerState.hintTimer=setTimeout(()=>{if(imageViewerState.open)imageViewerHint.classList.add('hide')},3400);
}
function openImageViewer(img){
  if(!imageViewerBox||!imageViewerImg||!img)return;
  const src=img.currentSrc||img.getAttribute('src')||'';
  if(!src)return;
  const st=imageViewerState;
  dismissRegionSelection();
  st.open=true;st.scale=1;st.tx=0;st.ty=0;st.moved=false;st.pointers.clear();st.drag=null;st.pinch=null;st.lastTapAt=0;st.suppressClickUntil=0;
  imageViewerImg.src=src;
  const caption=imageViewerCaptionFor(img);
  imageViewerImg.alt=caption||t('查看图片');
  if(imageViewerCaption){imageViewerCaption.textContent=caption;imageViewerCaption.style.display=caption?'':'none'}
  imageViewerBox.classList.add('show');
  imageViewerBox.setAttribute('aria-hidden','false');
  document.body.classList.add('image-viewer-active');
  rememberPanelFocus(imageViewerBox);
  imageViewerMeasure();
  imageViewerApplyTransform();
  setTimeout(()=>focusSafely($('imageViewerClose')),0);
  imageViewerShowHint();
}
function closeImageViewer(){
  const st=imageViewerState;
  if(!st.open)return;
  st.open=false;st.pointers.clear();st.drag=null;st.pinch=null;
  if(imageViewerBox){imageViewerBox.classList.remove('show');imageViewerBox.setAttribute('aria-hidden','true')}
  document.body.classList.remove('image-viewer-active');
  clearTimeout(st.hintTimer);
  if(imageViewerHint)imageViewerHint.classList.remove('hide');
  if(imageViewerImg)imageViewerImg.style.transform='';
  restorePanelFocus(imageViewerBox);
}
if(imageViewerBox&&imageViewerStage&&imageViewerImg){
  const st=()=>imageViewerState;
  imageViewerImg.addEventListener('load',()=>{if(st().open){imageViewerMeasure();imageViewerApplyTransform()}});
  imageViewerImg.addEventListener('dblclick',e=>{
    if(performance.now()<st().suppressClickUntil)return;
    e.preventDefault();
    imageViewerToggleZoom(e.clientX,e.clientY);
  });
  const zoomIn=$('imageViewerZoomIn'),zoomOut=$('imageViewerZoomOut'),fit=$('imageViewerFit');
  if(zoomIn)zoomIn.addEventListener('click',()=>imageViewerZoomTo(st().scale*1.5));
  if(zoomOut)zoomOut.addEventListener('click',()=>imageViewerZoomTo(st().scale/1.5));
  if(fit)fit.addEventListener('click',()=>{st().scale=1;st().tx=0;st().ty=0;imageViewerApplyTransform()});
  const closeBtn=$('imageViewerClose');
  if(closeBtn)closeBtn.addEventListener('click',closeImageViewer);
  imageViewerBox.addEventListener('click',e=>{
    if(performance.now()<st().suppressClickUntil)return;
    if(e.target===imageViewerStage||e.target===imageViewerBox)closeImageViewer();
  });
  imageViewerStage.addEventListener('wheel',e=>{
    if(!st().open)return;
    e.preventDefault();
    imageViewerZoomTo(st().scale*Math.exp(-e.deltaY*0.0018),e.clientX,e.clientY);
  },{passive:false});
  imageViewerStage.addEventListener('pointerdown',e=>{
    if(!st().open)return;
    if(e.pointerType==='mouse'&&e.button!==0)return;
    try{e.preventDefault()}catch(err){}
    try{imageViewerStage.setPointerCapture(e.pointerId)}catch(err){}
    st().pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
    if(st().pointers.size===1){
      st().moved=false;st().tapOnImage=e.target===imageViewerImg;st().pinch=null;
      st().drag={x:e.clientX,y:e.clientY,tx:st().tx,ty:st().ty};
      imageViewerStage.classList.add('is-dragging');
    }else if(st().pointers.size===2){
      const pts=[...st().pointers.values()];
      st().drag=null;st().moved=true;st().tapOnImage=false;
      st().pinch={dist:Math.max(1,Math.hypot(pts[0].x-pts[1].x,pts[0].y-pts[1].y)),scale:st().scale,tx:st().tx,ty:st().ty,midX:(pts[0].x+pts[1].x)/2,midY:(pts[0].y+pts[1].y)/2};
    }
  });
  imageViewerStage.addEventListener('pointermove',e=>{
    const stt=st();
    const point=stt.pointers.get(e.pointerId);if(!point)return;
    point.x=e.clientX;point.y=e.clientY;
    if(stt.pointers.size>=2&&stt.pinch){
      const pts=[...stt.pointers.values()].slice(0,2);
      const dist=Math.max(1,Math.hypot(pts[0].x-pts[1].x,pts[0].y-pts[1].y));
      if(!stt.viewW||!stt.viewH)imageViewerMeasure();
      const cx=stt.viewCx,cy=stt.viewCy;
      const midX=(pts[0].x+pts[1].x)/2,midY=(pts[0].y+pts[1].y)/2;
      const scale=Math.min(IMAGE_VIEWER_MAX_SCALE,Math.max(1,stt.pinch.scale*dist/stt.pinch.dist));
      const k=scale/stt.pinch.scale;
      stt.scale=scale;
      stt.tx=(midX-cx)-k*((stt.pinch.midX-cx)-stt.pinch.tx);
      stt.ty=(midY-cy)-k*((stt.pinch.midY-cy)-stt.pinch.ty);
      imageViewerApplyTransform();
      e.preventDefault();
      return;
    }
    if(stt.drag){
      const dx=e.clientX-stt.drag.x,dy=e.clientY-stt.drag.y;
      if(Math.abs(dx)>4||Math.abs(dy)>4)stt.moved=true;
      if(stt.scale>1.001){
        stt.tx=stt.drag.tx+dx;stt.ty=stt.drag.ty+dy;
        imageViewerApplyTransform();
        e.preventDefault();
      }
    }
  });
  const endPointer=e=>{
    const stt=st();
    if(!stt.pointers.has(e.pointerId))return;
    stt.pointers.delete(e.pointerId);
    try{imageViewerStage.releasePointerCapture(e.pointerId)}catch(err){}
    if(stt.pointers.size===1){
      const remaining=[...stt.pointers.values()][0];
      stt.drag={x:remaining.x,y:remaining.y,tx:stt.tx,ty:stt.ty};
      stt.pinch=null;
      return;
    }
    if(stt.pointers.size>1)return;
    stt.drag=null;stt.pinch=null;
    imageViewerStage.classList.remove('is-dragging');
    if(stt.moved){stt.suppressClickUntil=performance.now()+400;return}
    if(stt.tapOnImage&&e.pointerType!=='mouse'){
      const now=performance.now();
      if(now-stt.lastTapAt<320&&Math.hypot(e.clientX-stt.lastTapX,e.clientY-stt.lastTapY)<32){
        stt.lastTapAt=0;
        stt.suppressClickUntil=now+400;
        imageViewerToggleZoom(e.clientX,e.clientY);
        return;
      }
      stt.lastTapAt=now;stt.lastTapX=e.clientX;stt.lastTapY=e.clientY;
    }
  };
  imageViewerStage.addEventListener('pointerup',endPointer);
  imageViewerStage.addEventListener('pointercancel',e=>{
    const stt=st();
    if(!stt.pointers.has(e.pointerId))return;
    stt.pointers.delete(e.pointerId);stt.moved=true;
    stt.drag=null;stt.pinch=null;
    imageViewerStage.classList.remove('is-dragging');
    stt.suppressClickUntil=performance.now()+400;
  });
  // Keep the view usable after rotation or a window resize and stop the page
  // behind the overlay from scrolling with the keyboard.
  const refit=()=>{if(st().open){imageViewerMeasure();imageViewerApplyTransform()}};
  window.addEventListener('resize',refit);
  window.addEventListener('orientationchange',()=>setTimeout(refit,180));
  document.addEventListener('keydown',e=>{
    const stt=st();
    if(!stt.open)return;
    // While the viewer is open the reader must not page behind it.
    e.stopImmediatePropagation();
    if(e.key==='Escape'){e.preventDefault();closeImageViewer();return}
    if(e.key==='+'||e.key==='='){e.preventDefault();imageViewerZoomTo(stt.scale*1.5);return}
    if(e.key==='-'||e.key==='_'){e.preventDefault();imageViewerZoomTo(stt.scale/1.5);return}
    if(e.key==='0'){e.preventDefault();stt.scale=1;stt.tx=0;stt.ty=0;imageViewerApplyTransform();return}
    if(/^(Arrow|Page|Home|End| )/.test(e.key))e.preventDefault();
  });
}
