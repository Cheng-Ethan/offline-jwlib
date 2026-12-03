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
document.addEventListener('click',e=>{
  if($('historyPanel').classList.contains('show')&&!$('historyPanel').contains(e.target)&&!e.target.closest('#historyBtn'))closeHistoryPanel();
  const bm=document.getElementById('bookActionMenu');
  if(bm&&!bm.contains(e.target)&&Date.now()-bookMenuOpenedAt>80)bm.remove();
  const lm=document.getElementById('langMenu');
  if(lm&&!lm.contains(e.target)&&Date.now()-langMenuOpenedAt>80)lm.remove();
  const cl=document.getElementById('contentLangMenu');
  if(cl&&!cl.contains(e.target))cl.remove();
  const rl=document.getElementById('readerLangMenu');
  if(rl&&!rl.contains(e.target)&&!e.target.closest('#readerLangBtn'))rl.remove();
  const cm=document.getElementById('categoryManagerMenu');
  if(cm&&!cm.contains(e.target))cm.remove();
});

// Help is written as short sections instead of one dense paragraph. Each
