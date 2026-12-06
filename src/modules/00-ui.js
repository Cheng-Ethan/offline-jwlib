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
let uiAudioContext=null,uiAudioLast=0;
function ensureUiAudio(){
  try{
    if(uiAudioContext)return uiAudioContext;
    const C=window.AudioContext||window.webkitAudioContext;
    if(!C)return null;
    uiAudioContext=new C();
    return uiAudioContext;
  }catch(e){return null}
}
function unlockUiAudio(){
  const ctx=ensureUiAudio();
  if(ctx&&ctx.state==='suspended'){try{ctx.resume().catch(()=>{})}catch(e){}}
}
if(typeof document!=='undefined'){
  document.addEventListener('pointerdown',unlockUiAudio,{once:true,capture:true});
  document.addEventListener('keydown',unlockUiAudio,{once:true,capture:true});
  document.addEventListener('click',unlockUiAudio,{once:true,capture:true});
}
function uiSoundKind(title,msg){
  const head=String(title||'');
  const text=head+' '+String(msg||'');
  if(/失败|错误|无法|异常|不足|不支持|损坏|已取消|未找到|缺少/.test(head))return 'error';
  if(/失败\s*[1-9]/.test(text)||/失败[：:]\s*\S/.test(text))return 'error';
  if(/完成|成功\s*[1-9]|已保存|已复制|已导入|已恢复|已生成|已启用/.test(text))return 'success';
  return 'notice';
}
function playUiSound(kind){
  try{
    const now=Date.now();if(now-uiAudioLast<220)return;uiAudioLast=now;
    const ctx=ensureUiAudio();if(!ctx)return;
    const run=()=>{
      const t0=ctx.currentTime+.01;
      const tones=kind==='error'?[[660,0,.12],[440,.15,.18]]
        :kind==='success'?[[660,0,.1],[880,.12,.14]]
        :[[740,0,.1]];
      for(const [freq,delay,dur] of tones){
        const o=ctx.createOscillator(),g=ctx.createGain();
        o.type='sine';o.frequency.value=freq;
        g.gain.setValueAtTime(.0001,t0+delay);
        g.gain.exponentialRampToValueAtTime(.07,t0+delay+.015);
        g.gain.exponentialRampToValueAtTime(.0001,t0+delay+dur);
        o.connect(g).connect(ctx.destination);
        o.start(t0+delay);o.stop(t0+delay+dur+.03);
      }
    };
    if(ctx.state==='suspended')ctx.resume().then(run).catch(()=>{});else run();
  }catch(e){}
}
let appToastTimer=null;
// Non-blocking status bubble. The import flow uses it so a long background
// job never keeps a modal in front of the library.
function showToast(message,opts={}){
  try{document.getElementById('appToast')?.remove()}catch(e){}
  const el=document.createElement('div');el.id='appToast';el.textContent=String(message||'');
  el.style.cssText='position:fixed;left:50%;transform:translateX(-50%);bottom:calc(96px + env(safe-area-inset-bottom));z-index:120;max-width:min(92vw,520px);background:rgba(23,32,38,.94);color:#fff;padding:10px 14px;border-radius:999px;font:13px/1.4 system-ui,-apple-system,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.25);white-space:nowrap;overflow:hidden;text-overflow:ellipsis';
  document.body.appendChild(el);
  clearTimeout(appToastTimer);
  appToastTimer=setTimeout(()=>{try{el.remove()}catch(e){}},Number(opts.ms)||4200);
  el.onclick=()=>{try{clearTimeout(appToastTimer);el.remove()}catch(e){}};
  return el;
}
function askConfirm(title,message,okLabel){
  playUiSound('notice');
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
  playUiSound('notice');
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
