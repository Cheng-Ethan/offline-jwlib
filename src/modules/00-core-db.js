(() => {
'use strict';
const $ = id => document.getElementById(id);
const APP_VERSION='3.6.1';
const DB_NAME='OfflineJwLibrary', DB_VERSION=5;
let idb, SQL, currentBook=null, currentIndex=0, fontSize=19, bibleMode=false;
let assetUrlCache=new Map(), pronunciationOn=false, historyWriteAt=0, readerReturnSection=null, readerNavSection=null, readerOriginSection=null, readerReturnTarget=null, readerSessionTab=null;
let readerUpStack=[], readerUpRestoring=false;
let bibleState={bookId:null,tab:'books',book:null};
let primarySection='home', tabEpoch=0, categoryTrail=[];
let currentBibleId=null, bibleSection='正文', bibleSelectedBook=null;
let meetingBookId=null, meetingWeekDocId=null, meetingsExpanded=true;
let studyState={books:[],tags:[],notes:[],query:'',tagFilter:new Set()};
let noteEditorState=null;
let sectionViews={};
let sectionPageHistory={home:[],bible:[],library:[],meetings:[],study:[]};
const READER_CACHE_ID='readerPanelCache';
// Bumped when a saved per-tab view can no longer be trusted. Older records are
// ignored once; books, notes and history are untouched.
const READER_CACHE_SCHEMA=2;
let readerCacheTimer=null,readerCacheLoaded=false,readerCacheTab='home';
const LOCK_META_KEY='offlineLibraryLock';
const LOCK_SKIP_KEY='offlineLibraryLockSkipped';
const LOCK_ATTENTION_KEY='offlineLibraryLockAttention';
let vaultKey=null,vaultRawKey=null,lockHiddenAt=0,importBusy=false;
// Import queue cancellation. The set lives in the core module so the source
// store and parser can stop mid-copy or mid-parse without waiting for a
// 300 MB operation to finish.
const importCancelRequested=new Set();
function importCancelled(id){try{return importCancelRequested.has(String(id))}catch(e){return false}}
function importCancelledError(){const e=new Error('已取消导入');e.cancelled=true;e.importCancelled=true;return e}
function readerCachePayload(){return {id:READER_CACHE_ID,schema:READER_CACHE_SCHEMA,views:sectionViews,history:sectionPageHistory,tab:primarySection,updatedAt:Date.now()}}
function scheduleReaderCacheSave(){
  if(!readerCacheLoaded||readerCacheTimer)return;
  readerCacheTimer=setTimeout(()=>{readerCacheTimer=null;saveReaderCache().catch(()=>{})},500);
}
async function saveReaderCache(){if(!idb)return;try{await saveOne('system',readerCachePayload())}catch(e){}}
async function loadReaderCache(){
  try{
    const rec=await getOne('system',READER_CACHE_ID);
    if(rec&&Number(rec.schema)===READER_CACHE_SCHEMA){
      if(rec.views&&typeof rec.views==='object'&&!Array.isArray(rec.views)){
        for(const [tab,view] of Object.entries(rec.views))if(view&&view.bookId&&view.docId)sectionViews[tab]=view;
      }
      if(rec.history&&typeof rec.history==='object'){
        for(const key of Object.keys(sectionPageHistory)){
          const list=rec.history[key];
          if(Array.isArray(list))sectionPageHistory[key]=list.filter(x=>x&&x.bookId&&x.docId&&x.tab===key).slice(-30);
        }
      }
      if(rec.tab)readerCacheTab=rec.tab==='more'?'home':String(rec.tab);
    }
  }catch(e){}
  readerCacheLoaded=true;
}
const bookLoadCache=new Map();
let allBooksCache=null;
const BOOK_LOAD_CACHE_MAX=3;
// Bible reading reuses the whole-book cache instead of reloading the verse
// index and margin references on every chapter; these counters prove it.
const bibleCacheStats={hits:0,reads:0};
// Parsed books are cached by total estimated size, not only by count, so
// opening three large reference works cannot pin hundreds of megabytes.
function bookCacheLimit(){return (typeof window!=='undefined'&&window.innerWidth>=1100?64:32)*1024*1024}
function bookCacheStats(){
  let bytes=0;for(const e of bookLoadCache.values())bytes+=Number(e.bytes||0);
  return {entries:bookLoadCache.size,bytes,limit:bookCacheLimit()};
}

function focusSafely(el){if(!el||!el.focus)return;try{el.focus({preventScroll:true})}catch(e){try{el.focus()}catch(err){}}}
function focusablesIn(root){
  if(!root)return [];
  return [...root.querySelectorAll('button,[href],input,select,textarea,[tabindex]:not([tabindex="-1"])')].filter(el=>!el.disabled&&el.getAttribute('aria-hidden')!=='true'&&el.offsetParent!==null);
}
function trapFocus(root,e){
  if(!root||e.key!=='Tab')return false;
  const items=focusablesIn(root);if(!items.length)return false;
  const first=items[0],last=items[items.length-1],active=document.activeElement;
  if(e.shiftKey&&(active===first||!root.contains(active))){e.preventDefault();focusSafely(last);return true}
  if(!e.shiftKey&&(active===last||!root.contains(active))){e.preventDefault();focusSafely(first);return true}
  return false;
}
let modalReturnFocus=null,modalReturnToMenu=false;
const say=(title,msg,busy)=>{
  const m=$('modal');if(m&&m.style.display!=='flex')modalReturnFocus=document.activeElement;
  $('modalTitle').textContent=t(title);$('modalText').textContent=t(msg);
  const ok=$('modalOk');if(ok)ok.style.display=busy?'none':'';
  const x=$('modalClose');if(x)x.style.display=busy?'none':'';
  m.style.display='flex';
  if(!busy&&typeof playUiSound==='function'){try{playUiSound(typeof uiSoundKind==='function'?uiSoundKind(title,msg):'notice')}catch(e){}}
  if(!busy)setTimeout(()=>focusSafely(ok),0);
};
function closeModal(){
  const m=$('modal');if(m)m.style.display='none';
  restoreFocus(modalReturnFocus);modalReturnFocus=null;
  if(modalReturnToMenu){modalReturnToMenu=false;try{reopenMenuAfterDialog()}catch(e){}}
}
function restoreFocus(el){if(el&&document.contains(el))focusSafely(el)}
// While any dialog/panel is open, freeze the page behind it so touch scrolling
// inside the dialog cannot chain to the home/reader underneath. The observer
// keeps this in sync with the many open/close paths instead of touching each
// handler. Inner scroll areas also use overscroll-behavior:contain in CSS.
const SCROLL_LOCK_OVERLAYS=['modal','diagModal','settingsModal','backupModal','helpModal','choiceModal','confirmModal','importDialog','annotationEditor','drawer','annotationsPanel','historyPanel','readerSearchPanel','linkPopover','imageViewer','lockScreen'];
function overlayScrollLockTarget(id){
  const el=document.getElementById(id);
  if(!el||el.hidden)return false;
  const cs=getComputedStyle(el);
  return cs.display!=='none'&&cs.visibility!=='hidden';
}
function updateOverlayScrollLock(){
  if(!document.body)return;
  const open=SCROLL_LOCK_OVERLAYS.some(overlayScrollLockTarget);
  document.documentElement.classList.toggle('overlay-open',open);
  document.body.classList.toggle('overlay-open',open);
}
function watchOverlayScrollLock(){
  try{
    new MutationObserver(updateOverlayScrollLock).observe(document.body,{subtree:true,attributes:true,attributeFilter:['style','class','hidden']});
    updateOverlayScrollLock();
  }catch(e){}
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',watchOverlayScrollLock,{once:true});
else watchOverlayScrollLock();
// The visible area on iOS is the visual viewport: it shrinks when the keyboard
// opens and moves when Safari's toolbars collapse. Keep it in CSS variables so
// overlays can size themselves to what the user can actually see and tap.


$('modalOk').onclick=closeModal;
const _modalClose=$('modalClose');if(_modalClose)_modalClose.onclick=closeModal;
$('modal').addEventListener('click',e=>{
  if(e.target!==$('modal'))return;
  // The import result can be long; tapping the dark backdrop must always be a way out.
  if($('modalOk')&&$('modalOk').style.display==='none')return;
  closeModal();
});
document.addEventListener('keydown',e=>{
  const cm=$('confirmModal'),m=$('modal');
  if(e.key==='Escape'){
    if(cm&&cm.style.display==='flex'){const c=$('confirmCancel');if(c)c.click();e.preventDefault();return}
    if(m&&m.style.display==='flex'){if(!$('modalOk')||$('modalOk').style.display!=='none'){closeModal();e.preventDefault()}return}
    const imp=$('importDialog');if(imp&&imp.style.display==='flex'){closeImportDialog();e.preventDefault();return}
    const ae=$('annotationEditor');if(ae&&ae.classList.contains('show')){closeAnnotationEditorSaving();e.preventDefault();return}
    if($('noteEditor')){closeNoteEditor();e.preventDefault();return}
    if($('annotationsPanel').classList.contains('show')){closeAnnotationsPanel();e.preventDefault();return}
    if($('historyPanel').classList.contains('show')){closeHistoryPanel();e.preventDefault();return}
    if($('linkPopover').style.display==='block'){closeLinkPopover();e.preventDefault();return}
    if($('readerSearchPanel').classList.contains('show')){closeReaderSearch();e.preventDefault();return}
    if($('drawer').style.display==='block'){closeDrawer();e.preventDefault();return}
  }
  if(cm&&cm.style.display==='flex')trapFocus(cm,e);
  else if(m&&m.style.display==='flex')trapFocus(m,e);
});
// longtask is only exposed by some engines. When it exists it shows the frames
// where the main thread was blocked, which is what a frozen screen looks like.
// If a chapter makes the page disappear, the next start must leave a trace.
// Uncaught errors and the navigation type are recorded so Diagnostics can tell
// a script error apart from the browser reloading a killed page.
try{
  window.addEventListener('error',e=>logDiag('error','页面脚本错误',{message:String(e&&e.message||'').slice(0,300),line:Number(e&&e.lineno||0),col:Number(e&&e.colno||0)}));
  window.addEventListener('unhandledrejection',e=>{const r=e&&e.reason;logDiag('error','未处理的异步错误',{message:String(r&&r.message||r||'').slice(0,300)})});
}catch(e){}

let dbReopening=null,dbReopenFailures=0;
