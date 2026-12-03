
(() => {
'use strict';
const $ = id => document.getElementById(id);
const APP_VERSION='3.2.0';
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
const SCROLL_LOCK_OVERLAYS=['modal','diagModal','settingsModal','helpModal','choiceModal','confirmModal','importDialog','annotationEditor','drawer','annotationsPanel','historyPanel','readerSearchPanel','linkPopover','imageViewer','lockScreen'];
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

const HL_PALETTE=['#ffea8f','#bdf6ad','#b4d9ff','#edbdff','#ffadc6','#ffcba3'];
const HL_DEFAULT_KEY='offlineLibraryHighlightColor';
const HL_LEGACY_TO_PALETTE={'#ffe066':'#ffea8f','#ffe58a':'#ffea8f','#ffe892':'#ffea8f','#ffe66f':'#ffea8f','#a8e6a3':'#bdf6ad','#b7e4c7':'#bdf6ad','#bff2b3':'#bdf6ad','#a6f29a':'#bdf6ad','#9cc9f5':'#b4d9ff','#bcd9f2':'#b4d9ff','#b5d8ff':'#b4d9ff','#94cbff':'#b4d9ff','#d7a6ff':'#edbdff','#e8bcff':'#edbdff','#dfa6ff':'#edbdff','#ff9c9c':'#ffadc6','#f4b6b6':'#ffadc6','#ffb1c6':'#ffadc6','#ff9fba':'#ffadc6','#ffc17a':'#ffcba3','#ffcfa8':'#ffcba3','#ffc08c':'#ffcba3'};
const HL_COLORS=new Set([...HL_PALETTE,'#d9d9d9',...Object.keys(HL_LEGACY_TO_PALETTE)]);
function safeHighlightColor(c){const v=String(c||'').toLowerCase();if(HL_LEGACY_TO_PALETTE[v])return HL_LEGACY_TO_PALETTE[v];return HL_COLORS.has(v)?v:HL_PALETTE[0]}
function getDefaultHighlightColor(){try{const v=safeHighlightColor(localStorage.getItem(HL_DEFAULT_KEY)||'');if(v!=='#d9d9d9')return v}catch(e){}return HL_PALETTE[0]}
function hasDefaultHighlightColor(){try{const v=String(localStorage.getItem(HL_DEFAULT_KEY)||'').toLowerCase();return !!v&&v!=='#d9d9d9'&&HL_COLORS.has(v)}catch(e){return false}}
function setDefaultHighlightColor(c){const v=safeHighlightColor(c);try{localStorage.setItem(HL_DEFAULT_KEY,v)}catch(e){}return v}
// ---- optional application lock / vault ------------------------------------
// Content encodings differ between publication generations. Try the standard
// AES+zlib first, then the raw-deflate and unencrypted variants documented by
// other open-source JWPUB parsers, so one odd publication cannot silently lose
// every document.
// Runtime reads must never materialise a whole table. Document, Extract,

async function allTags(){return getAllUser('tags')}
async function saveTag(tag){return saveOne('tags',tag)}
async function saveHighlight(h){if(h)h.color=safeHighlightColor(h.color);return saveOne('highlights',h)}
async function getHighlightsForDoc(bookId,docId){return getAllUserIndex('highlights','byBookDoc',[String(bookId),String(docId)])}
async function deleteNoteCascade(id){
  return new Promise((res,rej)=>{
    const t=idb.transaction(['notes','highlights'],'readwrite');
    t.objectStore('notes').delete(id);
    const idx=t.objectStore('highlights').index('byNote');
    const r=idx.openCursor(IDBKeyRange.only(String(id)));
    r.onsuccess=e=>{const c=e.target.result;if(c){const h=c.value;h.noteId=null;t.objectStore('highlights').put(h);c.continue();}};
    t.oncomplete=()=>{invalidateNotesCache();res()};t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error||new Error('删除笔记事务被中止'));
  });
}
async function deleteTagCascade(id){
  return new Promise((res,rej)=>{
    const t=idb.transaction(['tags','notes'],'readwrite');
    t.objectStore('tags').delete(id);
    const r=t.objectStore('notes').openCursor();
    r.onsuccess=e=>{const c=e.target.result;if(c){const n=c.value;if(Array.isArray(n.tagIds)&&n.tagIds.includes(id)){n.tagIds=n.tagIds.filter(x=>x!==id);t.objectStore('notes').put(n)}c.continue();}};
    t.oncomplete=()=>{invalidateNotesCache();res()};t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error||new Error('删除标签事务被中止'));
  });
}
// ---- split storage (v3) ----------------------------------------------------
// The v2 design kept every decrypted document, every media Blob, the raw
// SQLite file and the Bible verse blobs in a single `books` record. That made
// catalog rendering and every chapter navigation clone the whole publication.
// v3 keeps a small metadata record and stores documents/assets separately;
// the old `books` store is retained as a lightweight compatibility mirror.
async function getBookMeta(id){return openUserRecord('bookMeta',await reqP(tx('bookMeta').get(id)))}
async function allBooks(){
  if(allBooksCache)return allBooksCache;
  const endPerf=perfStart('读取书库列表');
  let bookCount=0;
  try{
    await ensureDatabase();
    await ensureMigrated();
    const metas=await reqP(tx('bookMeta').getAll());
    // Include any legacy record whose migration failed so the user can still
    // open it instead of it silently disappearing from the library.
    const map=new Map(metas.map(m=>[m.id,m]));
    try{const legacy=await reqP(tx('books').getAll());for(const b of legacy)if(!map.has(b.id))map.set(b.id,b)}catch(e){}
    // One damaged book must not take down every section. Skip the unreadable
    // record, keep the rest, and leave a diagnostic entry.
    const books=[];
    for(const meta of map.values()){
      try{books.push(await openUserRecord('bookMeta',meta))}
      catch(e){logDiag('warn','跳过无法读取的出版物元数据',{id:meta&&meta.id,message:e&&e.message||String(e)})}
    }
    allBooksCache=books;
    bookCount=books.length;
    return books;
  }finally{endPerf({books:bookCount})}
}
async function saveBookMeta(meta){
  if(!meta||meta.id===undefined)return;
  const sealed=await sealUserRecord('bookMeta',meta);
  const t=idb.transaction(['bookMeta','books'],'readwrite');
  t.objectStore('bookMeta').put(sealed);t.objectStore('books').put(sealed);
  await new Promise((res,rej)=>{t.oncomplete=res;t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error||new Error('数据库事务被中止'))});
  if(allBooksCache){
    const i=allBooksCache.findIndex(b=>String(b&&b.id)===String(meta.id));
    if(i>=0)allBooksCache[i]={...allBooksCache[i],...meta};
    else allBooksCache.push({...meta});
  }
}
async function getBookAux(id,gen){
  const a=await reqP(tx('bookAux').get(id));
  if(!a)return null;
  if(gen!==undefined&&a.gen!==undefined&&a.gen!==gen)return null;
  const {id:_id,gen:_g,...rest}=a;
  return rest;
}
// Read one chapter's verse bodies, either from the split asset or from an
// older unsplit aux record. Returns encrypted Uint8Array content.
// Rebuild the per-chapter assets from the stored original package. This is the
// only way to recover Bibles whose local verse bodies were removed by an older
// source-first import. It keeps everything encrypted with the publication key.
// Cipher-first books (large index publications) keep Document.Content and
// Extract.Content encrypted in IndexedDB and decrypt only what is being read.
function bookContentKey(book){
  const ck=book&&book.contentKey;
  if(!ck||!ck.keyHex||!ck.ivHex)return null;
  return {key:bytesHex(ck.keyHex),iv:bytesHex(ck.ivHex)};
}
async function decryptBookCipher(book,blob){
  const ki=bookContentKey(book);
  if(!ki||!blob)return '';
  try{return (await decryptContentAny(bytes(blob),ki)).html||''}catch(e){return ''}
}
async function getBookAsset(bookId,gen,name){
  try{return await reqP(tx('bookAssets').get(`${bookId}:${gen}:${String(name)}`))}catch(e){return null}
}
async function putBookAssetRaw(bookId,gen,name,blob){
  const rec={key:`${bookId}:${gen}:${String(name)}`,bookId,gen,name:String(name),blob};
  await new Promise((res,rej)=>{
    const t=idb.transaction('bookAssets','readwrite');
    t.objectStore('bookAssets').put(rec);
    t.oncomplete=res;t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error||new Error('保存参考摘录事务被中止'));
  });
}
async function deleteBookAssetsByGen(bookId,gen){
  try{
    let removed=0;
    await new Promise((res,rej)=>{
      const t=idb.transaction('bookAssets','readwrite');
      const idx=t.objectStore('bookAssets').index('byBook');
      const req=idx.openCursor(IDBKeyRange.only(bookId));
      req.onsuccess=e=>{
        const c=e.target.result;
        if(!c){res();return}
        if(c.value&&c.value.gen===gen){t.objectStore('bookAssets').delete(c.primaryKey);removed++}
        c.continue();
      };
      req.onerror=()=>rej(req.error);
      t.onabort=()=>rej(t.error||new Error('清理参考摘录事务被中止'));
    });
    return removed;
  }catch(e){return 0}
}
// Optional original-package storage. This keeps the original SQLite and the
// inner files so a JWPUB can be rebuilt without re-parsing or re-encrypting.
// It is off by default; the setting is read in the import path.
// Encryption state is kept in the small book metadata so rendering never has
// to read the (very large) source records just to draw a badge.
// Source-first books keep only document metadata in IndexedDB. The body is
// decrypted from the stored original package on demand and cached in memory.
// Resumable: the lock metadata is written first, then every record is sealed.
// Running this again simply skips what is already encrypted.
// Libraries locked by an earlier build still have readable file names in
// bookMeta and in the sources store. Seal them once after the first unlock.
// Only the flags and sizes are kept. Reading every package with getAll() held
// hundreds of megabytes of Blob handles at once, which made the page reload.
// Which books would still be readable in plaintext after the app lock is on.
// `reason` drives the home warning list: no original package, legacy package
// (inner zip only), package lost after a cleanup, or a plaintext package.

function buildBookMeta(book,gen,docs,assets){
  const {docs:_d,assets:_a,rawDatabase:_r,bibleData:_b,extracts:_e,commentaries:_c,datedTexts:_dt,verseIndex:_vi,extractIndex:_xi,contentKey:_ck,...rest}=book;
  let estimatedSize=0;
  if(docs)for(const d of docs)estimatedSize+=String(d.html||'').length*2+Number(d.cipher&&(d.cipher.byteLength||d.cipher.length)||0);
  if(assets)for(const a of assets)estimatedSize+=Number(a.blob&&a.blob.size||0);
  if(book.extractBytes)estimatedSize+=Number(book.extractBytes||0);
  if(book.bibleData&&Array.isArray(book.bibleData.verseRows))for(const v of book.bibleData.verseRows)estimatedSize+=Number(v.content&&(v.content.byteLength||v.content.length)||0);
  if(book.bibleData&&Array.isArray(book.bibleData.chapterRows))for(const c of book.bibleData.chapterRows)estimatedSize+=Number(c.content&&(c.content.byteLength||c.content.length)||0);
  if(book.bibleBodyBytes)estimatedSize+=Number(book.bibleBodyBytes||0);
  const dailyDocs=isDailyTextPublication(book)?(docs||[]).filter(d=>d&&d.datedText).map(d=>({id:d.id,title:d.title,dateOffset:Number(d.dateOffset),lastDateOffset:Number(d.lastDateOffset??d.dateOffset),datedText:true})):[];
  const extractLinks=(book.extracts||[]).map(e=>({id:e.id,link:e.link||'',sourceLink:e.sourceLink||'',sourceDocId:Number(e.sourceDocId||0),refSymbol:e.refSymbol||'',refEnglishSymbol:e.refEnglishSymbol||'',refDocId:Number(e.refDocId||0),refBegin:Number(e.refBegin||0),refEnd:Number(e.refEnd||0),refPublicationId:Number(e.refPublicationId||0),refIssue:Number(e.refIssue||0),refUndated:e.refUndated||'',refTitle:e.refTitle||'',beginPid:Number(e.beginPid||0),endPid:Number(e.endPid||0),caption:e.caption||''}));
  const commentaryIds=(book.commentaries||[]).map(c=>c.id);
  const extractsMissingHtml=(book.extracts||[]).filter(e=>!e.html).length;
  const bibleVersions=book.bibleData&&Array.isArray(book.bibleData.versionCodes)?book.bibleData.versionCodes:[];
  const verseIndexCount=Number(book.verseIndexCount||(book.verseIndex?Object.keys(book.verseIndex).length:0))||0;
  const extractCount=Number(book.extractCount||(book.extractIndex?Object.keys(book.extractIndex).length:0))||0;
  const bibleIndex=book.bibleData?{bookNames:book.bibleData.bookNames||{},chapterKeys:Object.keys(book.bibleData.chapterIndex||book.bibleData.chapters||{})}:(rest.bibleIndex||null);
  return {...rest,bibleIndex,id:book.id,gen,docCount:docs?docs.length:Number(rest.docCount||0),assetCount:assets?assets.length:Number(rest.assetCount||0),estimatedSize,dailyDocs,extractLinks,commentaryIds,hasBible:!!book.bibleData||!!rest.hasBible,hasExtracts:!!(book.extracts&&book.extracts.length)||!!rest.hasExtracts,extractsMissingHtml,hasCommentaries:!!(book.commentaries&&book.commentaries.length)||!!rest.hasCommentaries,hasDatedText:!!(dailyDocs.length)||!!rest.hasDatedText,bibleVersions,verseIndexCount,extractCount,extractBytes:Number(book.extractBytes||0),hasVerseIndex:!!verseIndexCount||!!rest.hasVerseIndex,derived:!!book.derived};
}
async function persistBook(book){
  if(!book||book.id===undefined)throw new Error('保存失败：缺少出版物 ID');
  const id=book.id;
  if(book.rawDatabase&&Array.isArray(book.extracts)&&book.extracts.some(e=>!e.html))book=await enrichLegacyExtracts(book);
  const gen=book.gen||book.importedAt||Date.now();
  const docs=Array.isArray(book.docs)?book.docs:null;
  const assets=Array.isArray(book.assets)?book.assets:null;
  // New imports (and old backups) bring whole-Bible verse bodies. Store them
  // as one asset per chapter and keep only the index in bookAux.
  let bibleSplit=null;
  if(book.bibleData&&!book.bibleData.split){
    const split=buildBibleChapterRecords(id,gen,book.bibleData);
    book={...book,bibleData:stripBibleDataForAux(book.bibleData,split.bodyBytes),bibleBodyBytes:split.bodyBytes};
    bibleSplit=split;
  }
  const hasAux=('bibleData'in book)||('extracts'in book)||('commentaries'in book)||('datedTexts'in book)||('verseIndex'in book)||('extractIndex'in book)||('contentKey'in book);
  const aux={id,gen,bibleData:book.bibleData??null,extracts:Array.isArray(book.extracts)?book.extracts:[],commentaries:Array.isArray(book.commentaries)?book.commentaries:[],datedTexts:Array.isArray(book.datedTexts)?book.datedTexts:[],verseIndex:book.verseIndex??null,extractIndex:book.extractIndex??null,contentKey:book.contentKey??null};
  const meta=buildBookMeta(book,gen,docs,assets);
  // Re-importing a publication must not silently reset the user's manual
  // category, favorite flag or usage counters.
  let previous=null;try{previous=await getBookMeta(id)}catch(e){}
  if(previous){
    if(previous.categorySource==='manual'||previous.categorySource==='legacy'||previous.categoryId){
      meta.categoryId=previous.categoryId||meta.categoryId;
      meta.categoryPath=previous.categoryPath||meta.categoryPath;
      meta.categorySource=previous.categorySource||'legacy';
    }
    if(meta.favorite===undefined&&previous.favorite!==undefined)meta.favorite=previous.favorite;
    if(meta.usageCount===undefined&&previous.usageCount!==undefined)meta.usageCount=previous.usageCount;
    if(meta.lastOpenedAt===undefined&&previous.lastOpenedAt!==undefined)meta.lastOpenedAt=previous.lastOpenedAt;
  }
  const stores=['books','bookMeta'];
  if(docs)stores.push('bookDocs');
  if(assets||(bibleSplit&&bibleSplit.records.length))stores.push('bookAssets');
  if(hasAux)stores.push('bookAux');
  const sealedMeta=await sealUserRecord('bookMeta',meta);
  const t=idb.transaction(stores,'readwrite');
  t.objectStore('bookMeta').put(sealedMeta);
  t.objectStore('books').put(sealedMeta);
  if(docs)docs.forEach((d,ord)=>{const docId=String(d.id);t.objectStore('bookDocs').put({key:`${id}:${gen}:${docId}`,bookId:id,gen,docId,mepsId:Number(d.mepsId||0),ord,...d});});
  if(assets)for(const a of assets){const name=String(a.name);t.objectStore('bookAssets').put({key:`${id}:${gen}:${name}`,bookId:id,gen,name,blob:a.blob});}
  if(bibleSplit)for(const rec of bibleSplit.records){
    const name=bibleChapterAssetName(rec.book,rec.chapter);
    t.objectStore('bookAssets').put({key:`${id}:${gen}:${name}`,bookId:id,gen,name,blob:packBibleChapterBlob(rec)});
  }
  if(hasAux)t.objectStore('bookAux').put(aux);
  await new Promise((res,rej)=>{t.oncomplete=res;t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error||new Error('存储空间不足或数据库事务被中止'))});
  bookLoadCache.delete(String(id));
  try{await purgeOldGenerations(id,gen)}catch(e){console.warn('清理旧版本记录失败',e)}
  return meta;
}
async function saveBook(b){if(Array.isArray(b.docs)||Array.isArray(b.assets))return persistBook(b);return saveBookMeta({...b})}
async function loadBook(id,opts={}){
  const cacheKey=String(id);
  if(!opts.assets){
    const cached=bookLoadCache.get(cacheKey);
    if(cached){
      bookLoadCache.delete(cacheKey);bookLoadCache.set(cacheKey,cached);
      if(cached.book&&cached.book.bibleData)bibleCacheStats.hits++;
      return cached.book;
    }
  }
  const endPerf=perfStart('读取出版物数据',{bookId:id,from:sourceFirstEnabled()?'source':'local'});
  const metaRow=await getBookMeta(id);
  const legacy=await reqP(tx('books').get(id));
  const meta=metaRow||legacy;
  if(!meta){endPerf({ok:0});return null}
  // A legacy record that has not been migrated yet still carries its own
  // documents and media; use it as-is instead of returning an empty book.
  if(!metaRow&&legacy&&(Array.isArray(legacy.docs)||Array.isArray(legacy.assets))){endPerf({ok:0,from:'legacy'});return legacy}
  const gen=meta.gen;
  const docsRaw=await reqP(tx('bookDocs').index('byBook').getAll(id));
  const docs=docsRaw.filter(d=>gen===undefined||d.gen===undefined||d.gen===gen)
    .sort((a,b)=>{const av=a.ord!==undefined?a.ord:Number(a.id),bv=b.ord!==undefined?b.ord:Number(b.id);return (Number.isFinite(av)?av:0)-(Number.isFinite(bv)?bv:0)})
    .map(({key,bookId,gen,ord,...d})=>d);
  let assets=[];
  if(opts.assets){
    if(opts.skipExtractAssets){
      await new Promise((res,rej)=>{
        const t=idb.transaction('bookAssets','readonly');
        const idx=t.objectStore('bookAssets').index('byBook');
        const req=idx.openCursor(IDBKeyRange.only(id));
        req.onsuccess=e=>{
          const c=e.target.result;
          if(!c){res();return}
          const a=c.value;
          if((gen===undefined||a.gen===undefined||a.gen===gen)&&!String(a.name||'').startsWith('extract/'))assets.push({name:a.name,blob:a.blob});
          c.continue();
        };
        req.onerror=()=>rej(req.error);
      });
    }else{
      const assetsRaw=await reqP(tx('bookAssets').index('byBook').getAll(id));
      assets=assetsRaw.filter(a=>gen===undefined||a.gen===undefined||a.gen===gen).map(a=>({name:a.name,blob:a.blob}));
    }
  }
  const aux=await getBookAux(id,gen)||{};
  const book=normalizeDailyBook({...meta,docs,assets,...aux});
  // Small publications are cheap to keep whole; a large reference work only
  // caches the article being read (ContentCache), never the whole body.
  const rawDocBytes=(book.docs||[]).reduce((n,d)=>n+String(d.html||'').length*2+Number(d.cipher&&(d.cipher.byteLength||d.cipher.length)||0),0);
  const bible=book.bibleData||null;
  // Source-first mode reads bodies from the original package anyway, so a large
  // publication does not need its parsed copies in memory. Drop html/cipher for
  // big source-backed books; each article is fetched on demand into ContentCache.
  const dropBodies=!opts.assets&&!bible&&sourceFirstEnabled()&&sourceStateOf(meta)!=='none'&&!book.derived&&rawDocBytes>6*1024*1024;
  if(dropBodies){for(const d of book.docs||[]){if(d.html)d.html='';if(d.cipher)d.cipher=null}}
  const docBytes=dropBodies?0:rawDocBytes;
  // A Bible's aux holds the verse index, chapter bodies and margin references.
  // Count the real byte sizes so a stripped Bible is cached (one aux read per
  // session) while an unlocked one with all bodies still is not.
  let bibleBytes=0;
  if(bible){
    for(const v of bible.verseRows||[])bibleBytes+=64+Number(v.content&&(v.content.byteLength||v.content.length)||0);
    for(const c of bible.chapterRows||[])bibleBytes+=96+Number(c.content&&(c.content.byteLength||c.content.length)||0);
    bibleBytes+=Object.keys(bible.crossRefs||{}).length*110+Object.keys(bible.blockRefs||{}).length*110+Object.keys(bible.refs||{}).length*60;
  }
  const auxBytes=(book.extracts||[]).length*1500+(book.commentaries||[]).length*1500+Number(book.verseIndexCount||0)*45+Number(book.extractCount||0)*50+bibleBytes;
  const cacheBytes=docBytes+auxBytes;
  // A stripped Bible aux is a few megabytes and worth keeping for the whole
  // session; an unlocked one with every verse body is not. Give the Bible a
  // larger single-book ceiling but never more than half of the total budget.
  const perBookLimit=bible?Math.min(bookCacheLimit()/2,16*1024*1024):6*1024*1024;
  if(!opts.assets&&cacheBytes<=perBookLimit){
    if(bible)bibleCacheStats.reads++;
    bookLoadCache.set(cacheKey,{gen:book.gen,book,bytes:cacheBytes});
    let total=0;for(const e of bookLoadCache.values())total+=Number(e.bytes||0);
    while(bookLoadCache.size>BOOK_LOAD_CACHE_MAX||(total>bookCacheLimit()&&bookLoadCache.size>1)){
      const [oldKey,old]=bookLoadCache.entries().next().value;
      if(oldKey===cacheKey&&bookLoadCache.size===1)break;
      bookLoadCache.delete(oldKey);total-=Number(old&&old.bytes||0);
    }
  }
  endPerf({docs:(book.docs||[]).length,dropped:dropBodies?1:0});
  return book;
}
// Collect packaged media names referenced by a document, an extract or a
// popover. Loading only these keeps a 100MB Bible from materialising every
// image when one chapter is opened.
// v0.5.1 and earlier kept only extract metadata when a JWPUB was imported;
// the decrypted Extract.Content was not stored. If the legacy record still
// carries its raw SQLite database, rebuild the extract bodies from it.
// The Bible home only needs book names and chapter numbers. Existing imports
// have no compact index, so derive it once from the full aux and keep it in the
// small metadata record; later renders never load verse/chapter bodies.
async function loadBibleIndexBook(id){
  const meta=await getBookMeta(id)||await reqP(tx('books').get(id));
  if(!meta)return null;
  let idx=meta.bibleIndex;
  if(!idx){
    const aux=await getBookAux(id,meta.gen)||{};
    const data=aux.bibleData||{};
    idx={bookNames:data.bookNames||{},chapterKeys:Object.keys(data.chapterIndex||data.chapters||{})};
    try{const row=await getBookMeta(id);if(row){row.bibleIndex=idx;await saveBookMeta(row)}}catch(e){}
  }
  const chapterIndex={};const chapters={};
  for(const k of idx.chapterKeys||[]){chapterIndex[k]=0;chapters[k]={}}
  return {...meta,bibleData:{bookNames:idx.bookNames||{},chapterIndex,chapters},bibleStructure:meta.bibleStructure||null};
}
async function loadBookAuxOnly(id){
  const meta=await getBookMeta(id)||await reqP(tx('books').get(id));
  if(!meta)return null;
  const aux=await getBookAux(id,meta.gen)||{};
  return {...meta,...aux};
}
async function findDocsByMeps(mepsId){return reqP(tx('bookDocs').index('byMeps').getAll(Number(mepsId)))}
async function getBookDoc(bookId,docId){
  const meta=await getBookMeta(bookId);
  if(!meta)return null;
  try{const rec=await reqP(tx('bookDocs').get(`${bookId}:${meta.gen}:${String(docId)}`));if(rec){const {key,bookId:_b,gen,...doc}=rec;return doc;}}catch(e){}
  // Legacy key layout: scan one record at a time instead of loading every
  // document of the book into memory just to find one id.
  try{
    const rec=await new Promise((res,rej)=>{
      const t=idb.transaction('bookDocs','readonly');
      const req=t.objectStore('bookDocs').index('byBook').openCursor(IDBKeyRange.only(bookId));
      req.onsuccess=e=>{const c=e.target.result;if(!c){res(null);return}if(String(c.value&&c.value.docId)===String(docId)){res(c.value);return}c.continue()};
      req.onerror=()=>rej(req.error);
    });
    if(rec){const {key,bookId:_b,gen,...doc}=rec;return doc}
  }catch(e){}
  return null;
}

async function touchedBookMeta(book,patch){
  if(!book||book.id===undefined)return;
  const meta=await getBookMeta(book.id);
  if(!meta)return;
  Object.assign(meta,patch||{});Object.assign(book,patch||{});
  await saveBookMeta(meta);
}
// Remove document/asset generations no longer referenced by the current book,
// plus records left behind by deleted books or failed imports. Runs after an
// import and from the More → settings repair button.
async function cleanupOrphanedData(){
  await ensureDatabase();
  const metas=await reqP(tx('bookMeta').getAll());
  const map=new Map(metas.map(m=>[String(m.id),m]));
  try{const legacy=await reqP(tx('books').getAll());for(const b of legacy)if(!map.has(String(b.id)))map.set(String(b.id),b)}catch(e){}
  const ids=new Set(map.keys());
  const genOf=id=>String((map.get(id)&&map.get(id).gen)??'');
  let removed=0;
  const cleanStore=name=>new Promise((res,rej)=>{
    const t=idb.transaction(name,'readwrite');
    const req=t.objectStore(name).openCursor();
    req.onsuccess=e=>{
      const c=e.target.result;if(!c)return;
      const rec=c.value||{},id=String(rec.bookId||'');
      const keep=ids.has(id)&&String(rec.gen??'')===genOf(id);
      if(!keep){t.objectStore(name).delete(c.primaryKey);removed++}
      c.continue();
    };
    t.oncomplete=res;t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error||new Error('清理旧数据事务被中止'));
  });
  await cleanStore('bookDocs');
  await cleanStore('bookAssets');
  await new Promise((res,rej)=>{
    const t=idb.transaction('bookAux','readwrite');
    const req=t.objectStore('bookAux').openCursor();
    req.onsuccess=e=>{const c=e.target.result;if(!c)return;if(!ids.has(String((c.value||{}).id||''))){t.objectStore('bookAux').delete(c.primaryKey);removed++}c.continue()};
    t.oncomplete=res;t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error||new Error('清理辅助数据事务被中止'));
  });
  try{
    const db=await openSourceDB();
    const keys=await reqP(db.transaction('sources','readonly').objectStore('sources').getAllKeys());
    await new Promise((res,rej)=>{
      const t=db.transaction('sources','readwrite');
      for(const id of keys)if(!ids.has(String(id))){t.objectStore('sources').delete(id);removed++}
      t.oncomplete=res;t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error||new Error('清理原始包事务被中止'));
    });
  }catch(e){logDiag('warn','清理原始包库失败',{message:e&&e.message||String(e)})}
  bookLoadCache.clear();
  try{closeSourceDbs()}catch(e){}
  return removed;
}
function deleteBookData(bookId){
  bookLoadCache.delete(String(bookId));
  if(allBooksCache)allBooksCache=allBooksCache.filter(b=>String(b&&b.id)!==String(bookId));
  return new Promise((res,rej)=>{
    const t=idb.transaction(['bookDocs','bookAssets'],'readwrite');
    const del=name=>{const idx=t.objectStore(name).index('byBook');const r=idx.openKeyCursor(IDBKeyRange.only(bookId));r.onsuccess=e=>{const c=e.target.result;if(c){t.objectStore(name).delete(c.primaryKey);c.continue();}};};
    del('bookDocs');del('bookAssets');
    t.oncomplete=res;t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error||new Error('删除事务被中止'));
  });
}
// Remove a publication that failed to import completely (books, metadata and
// split stores) so a locked library never keeps a body without its package.
async function deleteBookRecord(bookId){
  try{await deleteBookData(bookId)}catch(e){}
  await new Promise((res,rej)=>{
    const t=idb.transaction(['books','bookMeta','bookAux'],'readwrite');
    t.objectStore('books').delete(bookId);t.objectStore('bookMeta').delete(bookId);t.objectStore('bookAux').delete(bookId);
    t.oncomplete=res;t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error||new Error('删除事务被中止'));
  });
  bookLoadCache.delete(String(bookId));
  if(allBooksCache)allBooksCache=allBooksCache.filter(b=>String(b&&b.id)!==String(bookId));
}
// Re-importing a publication creates a new generation. Remove older document
// and asset generations only after the new transaction has committed.
function purgeOldGenerations(bookId,keepGen){
  return new Promise((res,rej)=>{
    const t=idb.transaction(['bookDocs','bookAssets'],'readwrite');
    const purge=name=>{const idx=t.objectStore(name).index('byBook');const r=idx.openCursor(IDBKeyRange.only(bookId));r.onsuccess=e=>{const c=e.target.result;if(c){if(c.value&&c.value.gen!==keepGen)t.objectStore(name).delete(c.primaryKey);c.continue();}};};
    purge('bookDocs');purge('bookAssets');
    t.oncomplete=res;t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error||new Error('清理旧版本事务被中止'));
  });
}
// Migrate v2 records lazily and once. Each book is moved in its own transaction;
// the legacy `books` record is replaced by a lightweight metadata mirror, so a
// failure leaves the original record intact.
let migrationPromise=null;
function ensureMigrated(){if(!migrationPromise)migrationPromise=migrateLegacyBooks().then(()=>ensureStableIds()).then(()=>ensureCanonicalAnchors()).catch(e=>{migrationPromise=null;throw e});return migrationPromise}
async function migrateLegacyBooks(){
  let flag=null;try{flag=await reqP(tx('system').get('migratedV3'))}catch(e){}
  if(flag&&flag.done)return;
  let keys=[];try{keys=await reqP(tx('books').getAllKeys())}catch(e){keys=[]}
  if(keys.length)say(t('正在升级本地数据'),`正在把 ${keys.length} 份已导入出版物拆分为更省内存的存储结构，请勿关闭页面…`);
  const failed=[];
  for(const key of keys){
    let rec=null;try{rec=await reqP(tx('books').get(key))}catch(e){failed.push({id:key,error:String(e&&e.message||e)});continue}
    if(!rec)continue;
    const id=rec.id===undefined?key:rec.id;
    const heavy=Array.isArray(rec.docs)||Array.isArray(rec.assets)||!!rec.rawDatabase||!!rec.bibleData||Array.isArray(rec.extracts)||Array.isArray(rec.commentaries)||Array.isArray(rec.datedTexts);
    try{
      if(heavy){await persistBook({...rec,id});}
      else{const meta=await getBookMeta(id);if(!meta)await saveBookMeta({...rec,id,gen:rec.gen||Date.now(),docCount:Number(rec.docCount||0)});}
    }catch(e){failed.push({id,error:String(e&&e.message||e)});console.warn('升级出版物失败',id,e);}
  }
  await reqP(tx('system','readwrite').put({id:'migratedV3',done:true,at:Date.now(),failed}));
  if(keys.length){
    if(failed.length)say(t('部分数据未升级'),`有 ${failed.length} 份出版物未能拆分存储，仍保留旧格式并可继续打开；其余 ${keys.length-failed.length} 份已完成。\n\n${failed.slice(0,5).map(f=>f.id+'：'+f.error).join('\n')}`);
    else try{$('modal').style.display='none'}catch(e){}
  }
}
// One-time migration from the old lang_symbol_year_issue key to the stable
// lang_keySymbol_issue key. Only records whose id still matches the old
// formula are touched, so custom/legacy test records keep their ids.
async function ensureStableIds(){
  let flag=null;try{flag=await reqP(tx('system').get('migratedStableIds'))}catch(e){}
  if(flag&&flag.done)return;
  const metas=[];
  try{for(const m of await reqP(tx('bookMeta').getAll()))metas.push(m)}catch(e){}
  try{
    const seen=new Set(metas.map(m=>String(m.id)));
    for(const b of await reqP(tx('books').getAll()))if(!seen.has(String(b.id))){metas.push(b);seen.add(String(b.id))}
  }catch(e){}
  const targets=new Set(metas.map(m=>String(m.id)));
  // If several old editions collapse to the same stable id, keep the newest
  // one and merge older notes into it instead of accidentally keeping an old
  // year because of key ordering.
  metas.sort((a,b)=>{
    const aNew=String(a.id)===idFor(a),bNew=String(b.id)===idFor(b);
    if(aNew!==bNew)return aNew?-1:1;
    const ay=Number(a.year||0),by=Number(b.year||0);
    if(ay!==by)return by-ay;
    return Number(b.importedAt||b.gen||0)-Number(a.importedAt||a.gen||0);
  });
  let notes=[],highlights=[],marks=[],history=[];
  try{notes=await getAllUser('notes')}catch(e){}
  try{highlights=await getAllUser('highlights')}catch(e){}
  try{marks=await getAllUser('bookmarks')}catch(e){}
  try{history=await getAllUser('history')}catch(e){}
  const remapId=(id,oldId,newId)=>{const s=String(id);if(s.startsWith('answer:'+oldId+':'))return 'answer:'+newId+s.slice(('answer:'+oldId).length);if(s.startsWith(oldId+':'))return newId+s.slice(oldId.length);return s};
  let migrated=0;const failed=[];
  for(const meta of metas){
    if(!shouldMigrateId(meta))continue;
    // Leave unsplit legacy records alone; they are still readable through the
    // legacy loadBook path. Splitting them first would risk losing data.
    if(Array.isArray(meta.docs)||Array.isArray(meta.assets)||meta.rawDatabase){
      failed.push({id:String(meta.id),error:'旧格式尚未拆分，已跳过 ID 迁移'});continue;
    }
    const oldId=String(meta.id),newId=idFor(meta);
    try{
      const targetExists=targets.has(newId);
      const docs=await reqP(tx('bookDocs').index('byBook').getAll(oldId));
      const assets=await reqP(tx('bookAssets').index('byBook').getAll(oldId));
      let aux=null;try{aux=await reqP(tx('bookAux').get(oldId))}catch(e){}
      // getAllUser() returns decrypted records; seal them again before the
      // synchronous ID migration transaction writes them back, so a locked
      // library never gets plaintext notes from a migration.
      const noteIdMap=new Map(),noteWrites=[],hlWrites=[],markWrites=[],histWrites=[];
      for(const n of notes){
        if(String(n.bookId)!==oldId)continue;
        const nid=remapId(n.id,oldId,newId);
        if(nid!==String(n.id))noteIdMap.set(String(n.id),nid);
        noteWrites.push({del:n.id,rec:await sealUserRecord('notes',{...n,id:nid,bookId:newId})});
      }
      for(const h of highlights){
        if(String(h.bookId)!==oldId)continue;
        const patch={...h,bookId:newId};
        if(patch.noteId&&noteIdMap.has(String(patch.noteId)))patch.noteId=noteIdMap.get(String(patch.noteId));
        hlWrites.push(await sealUserRecord('highlights',patch));
      }
      for(const m of marks){
        if(String(m.bookId)!==oldId)continue;
        const mid=remapId(m.id,oldId,newId);
        markWrites.push({del:mid!==String(m.id)?m.id:null,rec:await sealUserRecord('bookmarks',{...m,id:mid,bookId:newId})});
      }
      for(const h of history){
        if(String(h.bookId)!==oldId)continue;
        const hid=remapId(h.id,oldId,newId);
        histWrites.push({del:hid!==String(h.id)?h.id:null,rec:await sealUserRecord('history',{...h,id:hid,bookId:newId})});
      }
      const stores=['books','bookMeta','bookDocs','bookAssets','bookAux','notes','highlights','bookmarks','history'];
      const t=idb.transaction(stores,'readwrite');
      if(!targetExists){
        const moved={...meta,id:newId};
        t.objectStore('bookMeta').put(moved);t.objectStore('books').put(moved);
      }
      t.objectStore('bookMeta').delete(oldId);t.objectStore('books').delete(oldId);
      for(const d of docs){
        if(d.key!==undefined)t.objectStore('bookDocs').delete(d.key);
        if(!targetExists){
          const gen=d.gen!==undefined?d.gen:(meta.gen||'');
          t.objectStore('bookDocs').put({...d,key:`${newId}:${gen}:${d.docId}`,bookId:newId});
        }
      }
      for(const a of assets){
        if(a.key!==undefined)t.objectStore('bookAssets').delete(a.key);
        if(!targetExists){
          const gen=a.gen!==undefined?a.gen:(meta.gen||'');
          t.objectStore('bookAssets').put({...a,key:`${newId}:${gen}:${a.name}`,bookId:newId});
        }
      }
      if(aux){
        if(!targetExists)t.objectStore('bookAux').put({...aux,id:newId});
        t.objectStore('bookAux').delete(oldId);
      }
      for(const w of noteWrites){if(w.del!==null&&w.del!==undefined&&String(w.del)!==String(w.rec.id))t.objectStore('notes').delete(w.del);t.objectStore('notes').put(w.rec)}
      for(const rec of hlWrites)t.objectStore('highlights').put(rec);
      for(const w of markWrites){if(w.del!==null&&w.del!==undefined)t.objectStore('bookmarks').delete(w.del);t.objectStore('bookmarks').put(w.rec)}
      for(const w of histWrites){if(w.del!==null&&w.del!==undefined)t.objectStore('history').delete(w.del);t.objectStore('history').put(w.rec)}
      await new Promise((res,rej)=>{t.oncomplete=res;t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error||new Error('稳定 ID 迁移事务被中止'))});
      targets.delete(oldId);targets.add(newId);migrated++;
    }catch(e){failed.push({id:oldId,error:String(e&&e.message||e)});console.warn('稳定 ID 迁移失败',oldId,e)}
  }
  try{await reqP(tx('system','readwrite').put({id:'migratedStableIds',done:true,at:Date.now(),migrated,failed}))}catch(e){}
  if(migrated||failed.length)logDiag(failed.length?'warn':'info','出版物 ID 已稳定化',{migrated,failed});
}
// Give existing notes/highlights a language-neutral anchor so the same
// paragraph can be found in a sibling-language edition.
async function ensureCanonicalAnchors(){
  let flag=null;try{flag=await reqP(tx('system').get('canonicalAnchorsV1'))}catch(e){}
  if(flag&&flag.done)return;
  let metas=[];try{metas=await reqP(tx('bookMeta').getAll())}catch(e){}
  const metaMap=new Map(metas.map(m=>[String(m.id),m]));
  let notes=[],highlights=[];try{notes=await getAllUser('notes')}catch(e){}try{highlights=await getAllUser('highlights')}catch(e){}
  const docCache=new Map();
  const docFor=async(bookId,docId)=>{
    const key=String(bookId)+':'+String(docId);
    if(docCache.has(key))return docCache.get(key);
    let d=null;try{d=await getBookDoc(bookId,docId)}catch(e){}
    docCache.set(key,d);return d;
  };
  const highlightByNote=new Map();for(const h of highlights)if(h.noteId)highlightByNote.set(String(h.noteId),h);
  let changed=0;
  for(const h of highlights){
    const meta=metaMap.get(String(h.bookId));if(!meta)continue;
    let dirty=false;
    if(!h.seriesKey){h.seriesKey=seriesKeyFor(meta);dirty=true}
    if(!h.mepsDocId&&h.docId!==undefined){const d=await docFor(h.bookId,h.docId);if(d&&d.mepsId){h.mepsDocId=String(d.mepsId);dirty=true}}
    if(dirty){try{await saveOne('highlights',h);changed++}catch(e){}}
  }
  for(const n of notes){
    const meta=metaMap.get(String(n.bookId));if(!meta)continue;
    let dirty=false;
    if(!n.seriesKey){n.seriesKey=seriesKeyFor(meta);dirty=true}
    if(!n.mepsDocId&&n.docId!==undefined){const d=await docFor(n.bookId,n.docId);if(d&&d.mepsId){n.mepsDocId=String(d.mepsId);dirty=true}}
    const h=highlightByNote.get(String(n.id))||(n.highlightId?highlights.find(x=>String(x.id)===String(n.highlightId)):null);
    if(!n.pid&&h&&h.pid){n.pid=String(h.pid);dirty=true}
    if(dirty){try{await saveOne('notes',n);changed++}catch(e){}}
  }
  try{await reqP(tx('system','readwrite').put({id:'canonicalAnchorsV1',done:true,at:Date.now(),changed}))}catch(e){}
  if(changed)logDiag('info','笔记/划线已补充跨语言定位',{changed});
}
async function countStore(name){try{return await reqP(tx(name).count())}catch(e){return -1}}
async function cleanOldGenerations(){
  const metas=await allBooks();let cleaned=0;
  for(const m of metas){if(!m.gen)continue;try{await purgeOldGenerations(m.id,m.gen);cleaned++}catch(e){logDiag('error','清理旧版本失败：'+m.id,e&&e.message)}}
  return cleaned;
}
function registerLanguagePack(code,meta,messages,persist=true){
  if(!code||!messages||typeof messages!=='object')return false;
  code=String(code).toLowerCase();if(!/^[a-z]{2,8}$/.test(code))return false;
  UI_LANGS[code]={name:(meta&&meta.name)||code,locale:(meta&&meta.locale)||code,button:(meta&&meta.button)||code.slice(0,2).toUpperCase()};
  I18N[code]=Object.assign({},I18N[code]||{},messages);
  if(persist){try{const saved=JSON.parse(localStorage.getItem('offlineLibraryLanguagePacks')||'{}');saved[code]={meta:{name:UI_LANGS[code].name,locale:UI_LANGS[code].locale,button:UI_LANGS[code].button},messages};localStorage.setItem('offlineLibraryLanguagePacks',JSON.stringify(saved))}catch(e){}}
  return true;
}undefined
