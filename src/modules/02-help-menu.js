// Help content, the More menu and publication delete/history helpers.

// language keeps its own copy so the section headings stay natural.
const HELP_SECTIONS={
  zh:{intro:'这是一个单文件离线图书馆，资料全部保存在本机。',sections:[
    ['快速上手',['底部导航依次是首页、圣经、多媒体图书馆、聚会和个人研读。','单击栏目回到上次位置，双击回到该栏目顶部。']],
    ['导入资料',['点右上角「更多」→「导入 PUB」，从设备选择文件。','新文件默认勾选，已导入的文件默认不勾选。']],
    ['阅读',['阅读时可用左右方向键翻页。','点击文中的链接，会在浮窗中显示相关内容。']],
    ['备份与恢复',['点右上角「更多」→「备份与恢复」。','定期导出完整备份；恢复前会先确认，不会直接覆盖。']],
    ['设置',['界面语言用顶部的语言按钮切换。','拼音、内容语言、存储和应用锁都在「更多」→「设置与诊断」→「阅读与存储设置」。']],
    ['离线说明',['应用不会联网检查更新。更新时请用新的单 HTML 文件替换，并先导出备份。']]
  ]},
  en:{intro:'A single-file offline library. Everything stays on this device.',sections:[
    ['Getting started',['The bottom navigation is Home, Bible, Media Library, Meetings and Personal Study.','Tap once to return to the last position; double-tap to go to the top of the section.']],
    ['Importing',['Open More in the top-right corner, then Import PUB and choose a file from your device.','New files are selected by default; already imported files are not.']],
    ['Reading',['Use the left and right arrow keys to turn pages.','Links in the text open in a popover without leaving the article.']],
    ['Backup & restore',['Open More in the top-right corner, then Backup & restore.','Export a full backup regularly. Restoring always asks for confirmation first.']],
    ['Settings',['Switch the interface language with the language button in the header.','Pinyin, content language, storage and the app lock are under More → Settings & diagnostics → Reading & storage settings.']],
    ['Offline',['The app never checks for updates online. To update, replace the single HTML file and export a backup first.']]
  ]},
  ja:{intro:'単一HTMLのオフライン図書館です。資料はすべてこの端末に保存されます。',sections:[
    ['はじめに',['下部ナビゲーションはホーム、聖書、マルチメディア図書館、集会、個人研究です。','1回タップで前回の位置へ、2回タップでその欄の先頭へ戻ります。']],
    ['インポート',['右上の「その他」→「PUBをインポート」から、端末のファイルを選択します。','未インポートのファイルは選択済み、インポート済みは未選択です。']],
    ['読書',['読書中は左右の矢印キーでページを移動できます。','本文中のリンクは、記事を離れずにポップアップで表示されます。']],
    ['バックアップと復元',['右上の「その他」→「バックアップと復元」を開きます。','定期的に完全バックアップを書き出してください。復元前には必ず確認があります。']],
    ['設定',['表示言語はヘッダーの言語ボタンで切り替えます。','ルビ、コンテンツ言語、保存容量、アプリロックは「その他」→「設定と診断」→「読書と保存の設定」にあります。']],
    ['オフライン',['アプリはオンラインで更新を確認しません。更新する際は新しい単一HTMLに置き換え、先にバックアップを書き出してください。']]
  ]},
  ko:{intro:'단일 HTML 오프라인 도서관입니다. 모든 자료는 이 기기에 저장됩니다.',sections:[
    ['시작하기',['하단 탐색은 홈, 성경, 멀티미디어 도서관, 집회, 개인 연구 순서입니다.','한 번 누르면 마지막 위치로, 두 번 누르면 해당 섹션의 맨 위로 돌아갑니다.']],
    ['가져오기',['오른쪽 위 「더보기」→「PUB 가져오기」에서 기기의 파일을 선택합니다.','가져오지 않은 파일은 선택되고 가져온 파일은 선택되지 않습니다.']],
    ['읽기',['읽는 동안 좌우 화살표 키로 페이지를 넘길 수 있습니다.','본문의 링크는 글을 떠나지 않고 팝업으로 표시됩니다.']],
    ['백업 및 복원',['오른쪽 위 「더보기」→「백업 및 복원」을 엽니다.','정기적으로 전체 백업을 내보내십시오. 복원 전에는 항상 확인합니다.']],
    ['설정',['인터페이스 언어는 상단의 언어 버튼으로 바꿉니다.','병음, 콘텐츠 언어, 저장 공간, 앱 잠금은 「더보기」→「설정 및 진단」→「읽기 및 저장 설정」에 있습니다.']],
    ['오프라인',['앱은 온라인으로 업데이트를 확인하지 않습니다. 업데이트할 때는 새 단일 HTML로 교체하고 먼저 백업을 내보내십시오.']]
  ]}
};
function helpContent(){return HELP_SECTIONS[uiLang]||HELP_SECTIONS.en}
let helpReturnFocus=null;
function buildHelpPanel(){
  const content=helpContent();
  const wrap=document.createElement('div');
  const intro=document.createElement('p');intro.className='help-intro';intro.textContent=content.intro;
  wrap.appendChild(intro);
  content.sections.forEach(([title,items])=>{
    const section=document.createElement('section');section.className='help-section';
    const h=document.createElement('h3');h.textContent=title;
    const list=document.createElement('ul');
    items.forEach(text=>{const li=document.createElement('li');li.textContent=text;list.appendChild(li)});
    section.append(h,list);wrap.appendChild(section);
  });
  return wrap;
}
function openHelp(){
  const m=$('helpModal');if(!m)return;
  if(m.style.display!=='flex')helpReturnFocus=document.activeElement;
  const body=$('helpBody');
  if(body){body.innerHTML='';body.appendChild(buildHelpPanel())}
  m.style.display='flex';
  setTimeout(()=>focusSafely($('helpOk')),0);
}
function closeHelp(){
  const m=$('helpModal');if(m)m.style.display='none';
  restoreFocus(helpReturnFocus);helpReturnFocus=null;
  reopenMenuAfterDialog();
}
$('helpClose').onclick=closeHelp;
$('helpOk').onclick=closeHelp;
$('helpModal').addEventListener('click',e=>{if(e.target===$('helpModal'))closeHelp()});
document.addEventListener('keydown',e=>{
  if(e.key!=='Escape')return;
  if(higherDialogOpen())return;
  const m=$('helpModal');if(m&&m.style.display==='flex'){e.preventDefault();e.stopPropagation();closeHelp()}
},true);
function showHelp(){openHelp()}
// The "more" menu has several levels. When a dialog opened from one of them is
// closed, put that same menu level back so the user can pick another item
// without starting again from the three-dot button.
let menuReturnState=null;
// Remember an arbitrary menu level (such as a publication's export menu) to
// reopen after its child dialog or panel closes.
function setMenuReturn(restore){menuReturnState={restore:typeof restore==='function'?restore:null}}
function reopenMenuAfterDialog(){
  const state=menuReturnState;menuReturnState=null;
  if(!state)return;
  if(typeof state.restore==='function'){try{state.restore()}catch(e){}return}
  if(primarySection!=='home')return;
  if(!state.anchor||!document.contains(state.anchor))return;
  showSystemMenu(state.anchor,state.view);
  if(!state.label)return;
  const target=[...document.querySelectorAll('#bookActionMenu .book-action')].find(x=>x.textContent.trim()===t(state.label));
  focusSafely(target);
}
function showSystemMenu(anchor,view){
  menuReturnState=null;
  closeBookActions();
  const menu=document.createElement('div');menu.id='bookActionMenu';menu.className='book-action-menu';
  const add=(label,fn,icon)=>{const b=document.createElement('button');b.className='book-action';b.innerHTML=svgIcon(icon,18)+'<span>'+t(label)+'</span>';b.onclick=e=>{e.stopPropagation();closeBookActions();fn()};menu.appendChild(b)};
  const reopen=(next)=>{closeBookActions();showSystemMenu(anchor,next)};
  // A dialog remembers the menu level it came from; closing it restores that level.
  const fromMenu=(label,fn)=>()=>{menuReturnState={anchor,view:view||'',label};fn()};
  if(view==='backup'){
    add('备份笔记',fromMenu('备份笔记',()=>backupNotes()),'notesBackup');
    add('恢复笔记',fromMenu('恢复笔记',()=>startRestore('notes')),'notesRestore');
    add('备份整个图书馆',fromMenu('备份整个图书馆',()=>backupLibrary()),'libraryBackup');
    add('恢复整个图书馆',fromMenu('恢复整个图书馆',()=>startRestore('library')),'libraryRestore');
    add('导入官方笔记',fromMenu('导入官方笔记',()=>jwlImportFlow()),'officialImport');
    add('导出为官方格式',fromMenu('导出为官方格式',()=>jwlExportDialog()),'officialExport');
    add('返回',()=>reopen(''),'left');
  }else if(view==='settings'){
    add('阅读与存储设置',fromMenu('阅读与存储设置',()=>openSettingsModal()),'settings');
    add('系统诊断',fromMenu('系统诊断',()=>openSystemDiagnostics()),'search');
    add('关于',fromMenu('关于',()=>showAbout()),'info');
    add('返回',()=>reopen(''),'left');
  }else{
    add('导入 PUB',fromMenu('导入 PUB',()=>$('fileInput').click()),'plus');
    add('备份与恢复',()=>reopen('backup'),'download');
    add('使用说明',fromMenu('使用说明',()=>showHelp()),'help');
    add('设置与诊断',()=>reopen('settings'),'settings');
  }
  document.body.appendChild(menu);positionBookMenu(menu,anchor);bookMenuOpenedAt=Date.now();
}

async function deletePublication(book){
 const [notes,marks,history]=await Promise.all([allNotesCached(),getAllUser('bookmarks'),getAllUser('history')]);
 const stores=['books','bookMeta','bookAux','notes','bookmarks','history'];const t=idb.transaction(stores,'readwrite');
 t.objectStore('books').delete(book.id);t.objectStore('bookMeta').delete(book.id);t.objectStore('bookAux').delete(book.id);for(const n of notes)if(n.bookId===book.id)t.objectStore('notes').delete(n.id);
 for(const m of marks)if(m.bookId===book.id)t.objectStore('bookmarks').delete(m.id);for(const h of history)if(h.bookId===book.id)t.objectStore('history').delete(h.id);
 await new Promise((res,rej)=>{t.oncomplete=res;t.onerror=()=>rej(t.error)});
 invalidateNotesCache();
 try{await deleteBookData(book.id)}catch(e){console.warn('删除正文/媒体记录失败',e)}
 try{await deleteBookSource(book.id)}catch(e){console.warn('删除原始包失败',e)}
 clearUrls(book.id);if(currentBook?.id===book.id){closeLinkPopover();clearUrls();currentBook=null;readerReturnTarget=null;readerOriginSection=null;readerSessionTab=null;readerReturnSection=null;setReaderChromeHidden(false);$('reader').style.display='none';$('home').style.display='block';$('bottomNav').style.display='grid'}
}
async function recordHistory(book,doc,scrollTop){
 const id=`${book.id}:${doc.id}`;
 await saveOne('history',{id,bookId:book.id,docId:doc.id,title:doc.title,bookTitle:book.displayTitle||book.title,scrollTop:Number(scrollTop||0),openedAt:Date.now(),originalFilename:book.originalFilename||book.manifestName||''});
}
