// Small shell bindings shared by the reader and study views.

async function renderBooks(filter=''){const r=await renderSection(filter);updateLockIndicators();return r}
document.querySelectorAll('#bottomNav button[data-primary]').forEach(btn=>btn.onclick=()=>onNavTap(btn.dataset.primary));
document.querySelectorAll('[data-reader-primary]').forEach(btn=>btn.onclick=()=>{
  const sourceTab=readerSessionTab||readerOriginSection||readerNavSection||primarySection;
  if($('reader').style.display==='block'&&currentBook)storeReaderView(sourceTab,true);
  cancelReaderPositionRestore();setReaderChromeHidden(false);$('reader').style.display='none';$('home').style.display='block';$('bottomNav').style.display='grid';readerReturnTarget=null;readerReturnSection=null;readerOriginSection=null;readerSessionTab=null;readerSearchReturn=null;bibleMode=false;setBibleToolbar(false);onNavTap(btn.dataset.readerPrimary);
});
const _noteDockOpen=$('noteDockOpen');if(_noteDockOpen)_noteDockOpen.onclick=async()=>{if(!noteEditorState)return;await setPrimaryNav('study',{skipRestore:true});openNoteEditor(noteEditorState.note)};
const moreBtn=$('moreBtn');if(moreBtn)moreBtn.onclick=()=>showSystemMenu(moreBtn);
document.getElementById('historyClose').onclick=closeHistoryPanel;
// A tap that dismisses a menu/panel must not also activate the link or button
// underneath it. Capture the first outside tap, close the overlay, and consume
// the following click (and its active/touch effect).
let overlayDismissUntil=0,overlayDismissTarget=null;
function closeOutsideMenus(target){
  let closed=false;
  const bm=document.getElementById('bookActionMenu');
  if(bm&&!bm.contains(target)){bm.remove();closed=true}
  const lm=document.getElementById('langMenu');
  if(lm&&!lm.contains(target)){lm.remove();closed=true}
  const cl=document.getElementById('contentLangMenu');
  if(cl&&!cl.contains(target)){cl.remove();closed=true}
  const rl=document.getElementById('readerLangMenu');
  if(rl&&!rl.contains(target)){rl.remove();closed=true}
  const cm=document.getElementById('categoryManagerMenu');
  if(cm&&!cm.contains(target)){cm.remove();closed=true}
  const hp=document.getElementById('historyPanel');
  if(hp&&hp.classList.contains('show')&&!hp.contains(target)){closeHistoryPanel();closed=true}
  const rp=document.getElementById('readerSearchPanel');
  if(rp&&rp.classList.contains('show')&&!rp.contains(target)){closeReaderSearch();closed=true}
  return closed;
}
document.addEventListener('pointerdown',e=>{
  const closed=closeOutsideMenus(e.target);
  if(!closed)return;
  overlayDismissUntil=Date.now()+520;
  overlayDismissTarget=e.target;
  e.preventDefault();e.stopPropagation();
},true);
document.addEventListener('click',e=>{
  if(overlayDismissUntil&&Date.now()<overlayDismissUntil&&(overlayDismissTarget===e.target||(overlayDismissTarget&&overlayDismissTarget.contains&&overlayDismissTarget.contains(e.target)))){
    e.preventDefault();e.stopPropagation();return;
  }
  if(closeOutsideMenus(e.target)){e.preventDefault();e.stopPropagation()}
},true);

// Help is written as short sections instead of one dense paragraph. Each
