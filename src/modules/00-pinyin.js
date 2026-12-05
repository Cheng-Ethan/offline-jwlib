// Pinyin display detection and DOM rewriting for pronunciation mode.
const PinyinDisplay=(()=>{
  try{
    const ok=window.CSS&&typeof CSS.supports==='function';
    return {rubyText:!!(ok&&CSS.supports('display','ruby-text')),revert:!!(ok&&CSS.supports('display','revert'))};
  }catch(e){return {rubyText:false,revert:false}}
})();
function pinyinDisplayValue(){return PinyinDisplay.rubyText?'ruby-text':(PinyinDisplay.revert?'revert':'inline')}
function applyPinyinDom(root){
  const scope=root||document;
  let count=0;
  const display=pinyinDisplayValue();
  try{
    scope.querySelectorAll('rt').forEach(rt=>{
      count++;
      if(pronunciationOn){
        rt.style.setProperty('display',display,'important');
        rt.style.setProperty('font-size','0.62em','important');
        rt.style.setProperty('line-height','1.05','important');
        rt.style.setProperty('color','var(--muted)','important');
      }else{
        rt.style.setProperty('display','none','important');
      }
    });
  }catch(e){}
  if(pronunciationOn){
    const check=()=>{
      try{
        const rts=[...scope.querySelectorAll('rt')];
        const first=rts[0];
        if(first&&typeof getComputedStyle==='function'&&getComputedStyle(first).display==='none'){
          rts.forEach(rt=>rt.style.setProperty('display','inline','important'));
        }
      }catch(e){}
    };
    if(typeof requestAnimationFrame==='function')requestAnimationFrame(check);else setTimeout(check,0);
  }
  const btn=$('pronunciationBtn');
  if(btn&&pronunciationOn)btn.title=`拼音：开（${count} 处）`;
}
function setPinyin(on){
  pronunciationOn=!!on;
  try{
    document.documentElement.classList.toggle('pinyin-on',pronunciationOn);
    document.documentElement.classList.toggle('pinyin-fallback',pronunciationOn&&!PinyinDisplay.rubyText&&!PinyinDisplay.revert);
  }catch(e){}
  document.querySelectorAll('[data-pinyin-toggle]').forEach(btn=>{
    btn.classList.toggle('active',pronunciationOn);
    btn.setAttribute('aria-pressed',pronunciationOn?'true':'false');
    btn.title=pronunciationOn?'拼音（点击关闭）':'拼音（点击打开）';
  });
  try{localStorage.setItem('offlineLibraryPronunciation',pronunciationOn?'1':'0')}catch(e){}
  applyPinyinDom(document);
}
function pinyinDebug(){
  const out={enabled:!!pronunciationOn,htmlClass:false,fallback:false,supportsRubyText:PinyinDisplay.rubyText,supportsRevert:PinyinDisplay.revert,displayValue:pinyinDisplayValue(),domRuby:0,domRt:0,storedRuby:null,storedRt:null,inlineStyle:'',computedDisplay:''};
  try{out.htmlClass=document.documentElement.classList.contains('pinyin-on');out.fallback=document.documentElement.classList.contains('pinyin-fallback')}catch(e){}
  try{
    const article=$('article');
    const ruby=article&&article.querySelectorAll?article.querySelectorAll('ruby'):[];
    const rt=article&&article.querySelectorAll?article.querySelectorAll('rt'):[];
    const rts=[];try{for(const x of rt)rts.push(x)}catch(e){}
    out.domRuby=ruby&&typeof ruby.length==='number'?ruby.length:0;out.domRt=rts.length;
    const first=rts[0];
    if(first){
      out.inlineStyle=first.getAttribute('style')||'';
      if(typeof getComputedStyle==='function')out.computedDisplay=getComputedStyle(first).display;
    }
  }catch(e){}
  try{
    const d=(typeof currentBook!=='undefined'&&currentBook&&currentIndex>=0)?currentBook.docs[currentIndex]:null;
    if(d){const h=String(d.html||'');out.storedRuby=(h.match(/<ruby[\s>]/g)||[]).length;out.storedRt=(h.match(/<rt[\s>]/g)||[]).length}
  }catch(e){}
  return out;
}
