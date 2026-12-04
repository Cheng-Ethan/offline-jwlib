};
let sidebarCollapsed=false,tocHidden=false;
try{sidebarCollapsed=localStorage.getItem('offlineLibrarySidebarCollapsed')==='1'}catch(e){}
try{tocHidden=localStorage.getItem('offlineLibraryTocHidden')==='1'}catch(e){}
function applySidebarState(){
  document.body.classList.toggle('sidebar-collapsed',sidebarCollapsed);
  const btn=$('sidebarToggle');
  if(btn){btn.setAttribute('aria-pressed',sidebarCollapsed?'true':'false');const label=btn.querySelector('.rail-toggle-label');if(label)label.textContent=t(sidebarCollapsed?'展开栏目':'收起栏目');btn.title=t(sidebarCollapsed?'展开栏目':'收起栏目');btn.setAttribute('aria-label',btn.title)}
  const rbtn=$('sideNavBtn');
  if(rbtn){rbtn.setAttribute('aria-pressed',sidebarCollapsed?'true':'false');rbtn.title=t(sidebarCollapsed?'展开栏目':'收起栏目');rbtn.setAttribute('aria-label',rbtn.title)}
}
function toggleSidebarCollapsed(){sidebarCollapsed=!sidebarCollapsed;try{localStorage.setItem('offlineLibrarySidebarCollapsed',sidebarCollapsed?'1':'0')}catch(e){}applySidebarState()}
function applyTocState(){
  document.body.classList.toggle('toc-hidden',tocHidden);
  const b=$('tocBtn');if(b){b.setAttribute('aria-pressed',tocHidden?'true':'false');b.title=t(tocHidden?'显示目录':'隐藏目录');b.setAttribute('aria-label',b.title)}
}
function toggleDesktopToc(){
  if(window.innerWidth<1100){rememberPanelFocus($('drawer'));$('drawer').style.display='block';setTimeout(()=>focusSafely($('closeDrawer')),0);return}
  tocHidden=!tocHidden;try{localStorage.setItem('offlineLibraryTocHidden',tocHidden?'1':'0')}catch(e){}
  applyTocState();
}
applySidebarState();applyTocState();
const _sidebarToggle=$('sidebarToggle');if(_sidebarToggle)_sidebarToggle.onclick=toggleSidebarCollapsed;
const _sideNavBtn=$('sideNavBtn');if(_sideNavBtn)_sideNavBtn.onclick=toggleSidebarCollapsed;
function closeDrawer(){const d=$('drawer');d.style.display='none';restorePanelFocus(d)}
$('tocBtn').onclick=toggleDesktopToc;$('closeDrawer').onclick=closeDrawer;$('drawer').onclick=e=>{if(e.target===$('drawer'))closeDrawer()};
function bibleChapterMax(bookNum){
  const data=currentBook&&currentBook.bibleData;
  if(data&&data.chapters){let max=0;for(const k of Object.keys(data.chapters)){const p=k.split(':');if(Number(p[0])===Number(bookNum))max=Math.max(max,Number(p[1])||0)}if(max)return max}
  const direct=Number(currentBook&&currentBook.bookChapters&&currentBook.bookChapters[bookNum]||0);
  if(direct>0)return direct;
  const idx=currentBook&&currentBook.bibleIndex;
  if(idx&&Array.isArray(idx.chapterKeys)){
    let max=0;for(const k of idx.chapterKeys){const p=String(k).split(':');if(Number(p[0])===Number(bookNum))max=Math.max(max,Number(p[1])||0)}
    if(max>0)return max;
  }
  return 1;
}
function syncPager(){
  const p=$('prevBtn'),n=$('nextBtn');if(!p||!n)return;
  if(!currentBook){p.disabled=true;n.disabled=true;return}
  const daily=isDailyTextPublication(currentBook)||categoryPath(currentBook)[0]==='daily';
  const pKey=daily?'前一日':'上一章',nKey=daily?'后一日':'下一章';
  const pLabel=$('prevBtnLabel'),nLabel=$('nextBtnLabel');
  if(pLabel){pLabel.setAttribute('data-i18n',pKey);pLabel.textContent=t(pKey)}
  if(nLabel){nLabel.setAttribute('data-i18n',nKey);nLabel.textContent=t(nKey)}
  if(bibleMode){
    const d=currentBook.docs[currentIndex],m=/^bible-(\d+)-(\d+)$/.exec(String(d&&d.id));
    if(!m){p.disabled=true;n.disabled=true;return}
    const b=Number(m[1]),c=Number(m[2]);
    p.disabled=(b<=1&&c<=1);
    n.disabled=(b>=66&&c>=bibleChapterMax(b));
    return;
  }
  p.disabled=currentIndex<=0;
  n.disabled=currentIndex>=currentBook.docs.length-1;
}
function readerNext(){
  if(!currentBook)return;
  if(bibleMode){
    const d=currentBook.docs[currentIndex],m=/^bible-(\d+)-(\d+)$/.exec(String(d&&d.id));if(!m)return;
    let b=Number(m[1]),c=Number(m[2])+1;const max=bibleChapterMax(b);
    if(c>max){b++;c=1;if(b>66)return}
    openBibleChapterReader(currentBook.id,b,c,0,readerSessionTab||readerOriginSection||primarySection||'bible',{skipUp:true});return;
  }
  if(currentIndex<currentBook.docs.length-1){pushReaderHistory(historyTab());currentIndex++;showDoc();buildToc()}
}
function readerPrev(){
  if(!currentBook)return;
  if(bibleMode){
    const d=currentBook.docs[currentIndex],m=/^bible-(\d+)-(\d+)$/.exec(String(d&&d.id));if(!m)return;
    let b=Number(m[1]),c=Number(m[2])-1;
    if(c<1){b--;if(b<1)return;c=bibleChapterMax(b)}
    openBibleChapterReader(currentBook.id,b,c,0,readerSessionTab||readerOriginSection||primarySection||'bible',{skipUp:true});return;
  }
  if(currentIndex>0){pushReaderHistory(historyTab());currentIndex--;showDoc();buildToc()}
}
$('prevBtn').onclick=readerPrev;
$('nextBtn').onclick=readerNext;
document.addEventListener('keydown',e=>{
  if(e.defaultPrevented||e.metaKey||e.ctrlKey||e.altKey)return;
  if($('reader').style.display!=='block')return;
  if($('modal').style.display==='flex')return;
  if($('confirmModal').style.display==='flex')return;
  if($('noteEditor'))return;
  if($('annotationEditor').classList.contains('show')||$('annotationsPanel').classList.contains('show')||$('historyPanel').classList.contains('show'))return;
  if($('linkPopover').style.display==='block'||$('drawer').style.display==='block')return;
  const panel=$('readerSearchPanel');if(panel&&panel.classList.contains('show'))return;
  const tag=(e.target&&e.target.tagName||'').toLowerCase();
  if(tag==='input'||tag==='textarea'||tag==='select'||(e.target&&e.target.isContentEditable))return;
  if(e.key==='ArrowLeft'){e.preventDefault();readerPrev()}
  else if(e.key==='ArrowRight'){e.preventDefault();readerNext()}
});
let swipeStart=null,swipeCooldown=0;
$('readerBody').addEventListener('touchstart',e=>{
  if(e.touches.length!==1){swipeStart=null;return}
  if(e.target.closest&&e.target.closest('a,button,input,textarea,select,label')){swipeStart=null;return}
  const t=e.touches[0];swipeStart={x:t.clientX,y:t.clientY,at:Date.now(),cancelled:false};
},{passive:true});
$('readerBody').addEventListener('touchmove',e=>{
  if(!swipeStart)return;
  if(e.touches.length!==1){swipeStart.cancelled=true;return}
  const t=e.touches[0],dx=t.clientX-swipeStart.x,dy=t.clientY-swipeStart.y;
  if(Math.abs(dy)>45&&Math.abs(dy)>Math.abs(dx))swipeStart.cancelled=true;
},{passive:true});
$('readerBody').addEventListener('touchend',e=>{
  if(!swipeStart||swipeStart.cancelled){swipeStart=null;return}
  const t=e.changedTouches[0],dx=t.clientX-swipeStart.x,dy=t.clientY-swipeStart.y,dt=Date.now()-swipeStart.at;
  swipeStart=null;
  if(Date.now()<swipeCooldown||dt>650||Math.abs(dx)<90||Math.abs(dy)>55||Math.abs(dx)<Math.abs(dy)*1.8)return;
  swipeCooldown=Date.now()+500;
  if(dx<0)readerNext();else readerPrev();
},{passive:true});
function applyReaderFontSize(){
  fontSize=Math.max(15,Math.min(27,Number(fontSize)||19));
  const article=$('article');if(article)article.style.fontSize=fontSize+'px';
  const value=$('fontSizeValue');if(value)value.textContent=String(fontSize);
  const scale=Math.max(.9,Math.min(1.25,1+(fontSize-19)/24));
  try{document.documentElement.style.setProperty('--bible-home-scale',scale.toFixed(3))}catch(e){}
}
function adjustReaderFontSize(delta){fontSize=Math.max(15,Math.min(27,(Number(fontSize)||19)+Number(delta||0)));applyReaderFontSize()}
$('fontDown').onclick=()=>adjustReaderFontSize(-1);
$('fontUp').onclick=()=>adjustReaderFontSize(1);
applyReaderFontSize();
$('bookmarkBtn').onclick=async()=>{if(bibleMode||currentIndex<0)return;const d=currentBook.docs[currentIndex],id=`${currentBook.id}:${d.id}`,old=await getOne('bookmarks',id);if(old){await reqP(tx('bookmarks','readwrite').delete(id));renderBookmarkButton(false)}else{await saveOne('bookmarks',{id,bookId:currentBook.id,docId:d.id,title:d.title,createdAt:Date.now()});renderBookmarkButton(true)}};
$('noteBtn').onclick=()=>{if(bibleMode||currentIndex<0)return;openChapterNotes()};
function closeReaderToolsMenu(){
  const menu=$('readerToolsMenu'),btn=$('readerMoreBtn');
  if(menu)menu.classList.remove('show');
  if(btn)btn.setAttribute('aria-expanded','false');
}
function toggleReaderToolsMenu(){
  const menu=$('readerToolsMenu'),btn=$('readerMoreBtn');
  if(!menu||!btn)return;
  const open=!menu.classList.contains('show');
  if(open){menu.classList.add('show');btn.setAttribute('aria-expanded','true')}
  else closeReaderToolsMenu();
}
$('readerMoreBtn').onclick=e=>{e.stopPropagation();toggleReaderToolsMenu()};
$('readerReimportBtn').onclick=()=>{closeReaderToolsMenu();if(currentBook)updatePublication(currentBook)};
$('readerShareBtn').onclick=()=>{closeReaderToolsMenu();if(currentBook)openShareMenu(currentBook,$('readerMoreBtn'))};
function decorateReaderTools(){
  const map={readerSearchBtn:'search',prevBtn:'swipeLeft',nextBtn:'swipeRight',bookmarkBtn:'starOn',noteBtn:'note',readerLangBtn:'language',pronunciationBtn:'language',readerReimportBtn:'download',readerShareBtn:'upload'};
  for(const [id,icon] of Object.entries(map)){
    const b=$(id);if(!b||b.querySelector('.btn-icon'))continue;
    const s=document.createElement('span');s.className='btn-icon';s.innerHTML=svgIcon(icon,18);
    b.insertBefore(s,b.firstChild);
  }
}
setTimeout(decorateReaderTools,0);
$('readerToolsMenu').addEventListener('click',e=>{if(e.target.closest&&e.target.closest('#readerLangBtn,#readerSearchBtn,#noteBtn'))closeReaderToolsMenu()});
// Dismiss on window capture so the tap that closes the menu cannot also open a
// link or activate a control underneath it. One tap does one thing.
window.addEventListener('click',e=>{
  const menu=$('readerToolsMenu');
  if(!menu||!menu.classList.contains('show'))return;
  if(e.target.closest&&e.target.closest('#readerToolsMenu,#readerMoreBtn'))return;
  e.preventDefault();
  e.stopPropagation();
  closeReaderToolsMenu();
},true);
document.addEventListener('keydown',e=>{if(e.key==='Escape')closeReaderToolsMenu()});
