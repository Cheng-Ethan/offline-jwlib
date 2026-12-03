// Focus handling, viewport fitting, shared confirm/choice dialogs and reading
// scroll restoration. Modal state itself stays in the core module.
function viewportBox(){
  const vv=window.visualViewport;
  return {left:vv?vv.offsetLeft:0,top:vv?vv.offsetTop:0,width:vv?vv.width:window.innerWidth,height:vv?vv.height:window.innerHeight};
}
let viewportFitBound=false;
function installViewportFit(){
  const root=document.documentElement;
  let queued=false;
  const apply=()=>{
    queued=false;
    const vb=viewportBox();
    root.style.setProperty('--vvh',Math.round(vb.height)+'px');
    root.style.setProperty('--vvw',Math.round(vb.width)+'px');
    root.style.setProperty('--vv-top',Math.round(vb.top)+'px');
    root.style.setProperty('--vv-left',Math.round(vb.left)+'px');
  };
  const schedule=()=>{if(queued)return;queued=true;requestAnimationFrame(apply)};
  apply();
  if(viewportFitBound)return;
  viewportFitBound=true;
  try{
    if(window.visualViewport){
      visualViewport.addEventListener('resize',schedule,{passive:true});
      visualViewport.addEventListener('scroll',schedule,{passive:true});
    }
    window.addEventListener('resize',schedule,{passive:true});
    window.addEventListener('orientationchange',()=>setTimeout(schedule,150),{passive:true});
    document.addEventListener('focusin',()=>setTimeout(schedule,250),true);
  }catch(e){}
}
// Nudge an anchored menu/popover back inside the visible area after it has been
// measured. Menus are position:fixed, so a stale layout height (keyboard open,
// toolbar expanded) used to push them off screen.
function clampToViewport(el,pad){
  if(!el||!el.getBoundingClientRect)return;
  const r=el.getBoundingClientRect();
  if(!r.width||!r.height)return;
  const p=pad==null?8:pad,vb=viewportBox();
  let left=r.left,top=r.top;
  if(left+r.width>vb.left+vb.width-p)left=vb.left+vb.width-p-r.width;
  if(left<vb.left+p)left=vb.left+p;
  if(top+r.height>vb.top+vb.height-p)top=vb.top+vb.height-p-r.height;
  if(top<vb.top+p)top=vb.top+p;
  el.style.left=Math.round(left)+'px';
  el.style.top=Math.round(top)+'px';
  if(r.height>vb.height-p*2){el.style.maxHeight=Math.round(vb.height-p*2)+'px';el.style.overflow='auto'}
}
function rememberPanelFocus(panel){if(panel&&!panel._returnFocus)panel._returnFocus=document.activeElement}
function restorePanelFocus(panel){if(!panel)return;const el=panel._returnFocus;panel._returnFocus=null;restoreFocus(el)}
function askConfirm(title,message,okLabel){
  return new Promise(resolve=>{
    const m=$('confirmModal');if(!m){resolve(true);return}
    const returnFocus=document.activeElement;
    $('confirmTitle').textContent=t(title);
    $('confirmText').textContent=t(message);
    $('confirmOk').textContent=t(okLabel||'继续');
    $('confirmCancel').textContent=t('取消');
    m.style.display='flex';
    const close=(v)=>{m.style.display='none';m.onclick=null;$('confirmOk').onclick=null;$('confirmCancel').onclick=null;resolve(v);restoreFocus(returnFocus)};
    $('confirmOk').onclick=()=>close(true);
    $('confirmCancel').onclick=()=>close(false);
    m.onclick=e=>{if(e.target===m)close(false)};
    setTimeout(()=>focusSafely($('confirmCancel')),0);
  });
}
// Blocking multi-choice dialog. The import path uses it so a large-file
// decision cannot scroll past as a transient status message.
function askChoice(title,message,options){
  return new Promise(resolve=>{
    const m=$('choiceModal');if(!m){resolve(options&&options[0]?options[0].value:null);return}
    const returnFocus=document.activeElement;
    $('choiceTitle').textContent=t(title);
    $('choiceText').textContent=String(message||'');
    const box=$('choiceActions');box.innerHTML='';
    m.style.display='flex';
    const close=v=>{m.style.display='none';m.onclick=null;box.innerHTML='';restoreFocus(returnFocus);resolve(v)};
    (options||[]).forEach(opt=>{
      const b=document.createElement('button');
      b.type='button';b.className='btn'+(opt.ghost?' ghost':'');
      b.textContent=t(opt.label);b.onclick=()=>close(opt.value);
      box.appendChild(b);
    });
    m.onclick=e=>{if(e.target===m)close(null)};
    setTimeout(()=>{const first=box.querySelector('button');if(first)focusSafely(first)},0);
  });
}
function showReaderNav(section){
  readerNavSection=section==='history'?'study':(section||'study');
  const nav=$('bottomNav');
  if(!nav)return;
  nav.style.display='grid';
  nav.querySelectorAll('button').forEach(x=>x.classList.toggle('active',x.dataset.primary===readerNavSection));
}
function restoreReaderScroll(value){
  const v=Number(value||0);if(!v)return;
  const apply=()=>{try{$('readerBody').scrollTop=v}catch(e){}};
  apply();requestAnimationFrame(()=>{apply();requestAnimationFrame(apply)});setTimeout(apply,300);
}
