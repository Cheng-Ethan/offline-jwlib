let bibleTocBook=0;
function bibleTocBookNumbers(){
  if(!currentBook)return [];
  const nums=new Set();
  const names=(currentBook.bibleData&&currentBook.bibleData.bookNames)||{};
  for(const k of Object.keys(names)){const n=Number(k);if(n>=1&&n<=66)nums.add(n)}
  const info=(currentBook.bibleStructure&&currentBook.bibleStructure.books)||[];
  info.forEach(b=>{const n=Number(b&&b.num);if(n>=1&&n<=66)nums.add(n)});
  const data=currentBook.bibleData||{};
  const keys=new Set([...Object.keys(data.chapterIndex||{}),...Object.keys(data.chapters||{})]);
  for(const k of keys){const n=Number(String(k).split(':')[0]);if(n>=1&&n<=66)nums.add(n)}
  if(!nums.size)for(let n=1;n<=66;n++)nums.add(n);
  return [...nums].sort((a,b)=>a-b);
}
function bibleTocBookName(bookNum){
  const names=(currentBook&&currentBook.bibleData&&currentBook.bibleData.bookNames)||{};
  if(names[bookNum])return names[bookNum];
  const info=((currentBook&&currentBook.bibleStructure&&currentBook.bibleStructure.books)||[]).find(b=>Number(b&&b.num)===Number(bookNum));
  return (info&&info.name)||chineseBibleBookName(currentBook&&currentBook.bibleData||{},bookNum);
}
function bibleTocChapters(bookNum){
  const data=(currentBook&&currentBook.bibleData)||{};
  const chapters=new Set();
  const keys=new Set([...Object.keys(data.chapterIndex||{}),...Object.keys(data.chapters||{})]);
  for(const k of keys){
    const p=String(k).split(':');
    if(Number(p[0])===Number(bookNum)&&Number(p[1])>0)chapters.add(Number(p[1]));
  }
  if(chapters.size)return [...chapters].sort((a,b)=>a-b);
  const max=Math.max(1,bibleChapterMax(bookNum)),list=[];
  for(let ch=1;ch<=max;ch++)list.push(ch);
  return list;
}
function bibleTocContext(){
  if(!currentBook||!(currentBook.bibleData||currentBook.bibleStructure))return null;
  const doc=currentBook.docs&&currentBook.docs[currentIndex];
  const m=/^bible-(\d+)-(\d+)$/.exec(String(doc&&doc.id||''));
  if(m)return {book:Number(m[1]),chapter:Number(m[2])};
  // Book introductions and outlines keep their book number on the document.
  const bn=Number(doc&&doc.chapterNumber||0);
  if(bn>=1&&bn<=66)return {book:bn,chapter:0};
  return {book:0,chapter:0};
}
function bibleTocItem(container,label,{active=false,onclick=null,className=''}={}){
  const el=document.createElement(className==='group'?'div':'button');
  el.className='tocitem'+(className?' '+className:'')+(active?' active':'');
  if(el.tagName==='BUTTON')el.type='button';
  el.textContent=label;
  if(onclick)el.onclick=onclick;
  container.appendChild(el);
  return el;
}
function renderBibleToc(container,ctx){
  container.innerHTML='';
  const numbers=bibleTocBookNumbers();
  if(!ctx)ctx={book:0,chapter:0};
  const level=bibleTocBook===0||!numbers.includes(bibleTocBook)?'books':'chapters';
  if(level==='books'){
    const head=document.createElement('div');head.className='toc-level-head';
    const title=document.createElement('strong');title.className='toc-level-title';title.textContent=t('全部经卷');head.appendChild(title);
    container.appendChild(head);
    const addGroup=(label,list)=>{
      if(!list.length)return;
      bibleTocItem(container,label,{className:'group'});
      list.forEach(bn=>bibleTocItem(container,bibleTocBookName(bn),{active:Number(ctx.book)===bn,className:'toc-book-link',onclick:()=>{bibleTocBook=bn;buildToc({keepLevel:true})}}));
    };
    addGroup(t('希伯来语及阿拉米语经卷'),numbers.filter(n=>n<=39));
    addGroup(t('希腊语经卷'),numbers.filter(n=>n>39));
    return;
  }
  const bn=Number(bibleTocBook),chapters=bibleTocChapters(bn),info=((currentBook.bibleStructure&&currentBook.bibleStructure.books)||[]).find(x=>Number(x.num)===bn)||null;
  const head=document.createElement('div');head.className='toc-level-head';
  const back=document.createElement('button');back.type='button';back.className='toc-level-back';back.textContent='‹ '+t('全部经卷');
  back.onclick=()=>{bibleTocBook=0;buildToc({keepLevel:true})};
  const title=document.createElement('strong');title.className='toc-level-title';title.textContent=bibleTocBookName(bn);
  head.append(back,title);container.appendChild(head);
  if(info&&info.introDocId)bibleTocItem(container,t('本书简介'),{className:'toc-book-link',onclick:()=>{const b=currentBook;$('drawer').style.display='none';openDocInBook(b,info.introDocId,'',readerSessionTab||readerOriginSection||primarySection||'bible')}});
  if(info&&info.outlineDocId)bibleTocItem(container,t('内容大纲'),{className:'toc-book-link',onclick:()=>{const b=currentBook;$('drawer').style.display='none';openDocInBook(b,info.outlineDocId,'',readerSessionTab||readerOriginSection||primarySection||'bible')}});
  const grid=document.createElement('div');grid.className='toc-chapter-grid';
  chapters.forEach(ch=>{
    const b=document.createElement('button');b.type='button';b.className='toc-chapter-btn'+(Number(ctx.book)===bn&&Number(ctx.chapter)===ch?' active':'');b.textContent=ch;
    b.onclick=()=>{const id=currentBook.id,origin=readerSessionTab||readerOriginSection||primarySection||'bible';$('drawer').style.display='none';openBibleChapterReader(id,bn,ch,0,origin)};
    grid.appendChild(b);
  });
  container.appendChild(grid);
}
function buildToc(opts={}){
  const box=$('tocList'),desktop=$('desktopTocList');box.innerHTML='';if(desktop)desktop.innerHTML='';
  const bibleCtx=currentBook?bibleTocContext():null;
  if(bibleCtx){
    if(!opts.keepLevel)bibleTocBook=bibleCtx.book||0;
    renderBibleToc(box,bibleCtx);
    if(desktop)renderBibleToc(desktop,bibleCtx);
    return;
  }
  (currentBook.toc||[]).forEach(item=>{
    const el=document.createElement('div');
    el.className='tocitem '+(item.group?'group':'')+(!item.group&&normId(item.docId)===normId(currentBook.docs[currentIndex]?.id)?' active':'');
    el.style.paddingLeft=(10+(item.depth||0)*16)+'px';el.textContent=item.title;
    const activate=()=>{
      if(!item.group){const ix=currentBook.docs.findIndex(d=>d.id===item.docId);if(ix>=0){pushReaderHistory(historyTab());if(ix!==currentIndex)pushReaderUpToc();currentIndex=ix;showDoc();buildToc();$('drawer').style.display='none'}}
    };
    if(!item.group)el.onclick=activate;
    box.appendChild(el);
    if(desktop){const copy=el.cloneNode(true);copy.onclick=el.onclick;desktop.appendChild(copy)}
  });
}
$('langBtn').onclick=()=>showLangMenu($('langBtn'));$('readerLangBtn').onclick=()=>showReaderLangMenu($('readerMoreBtn'));$('historyBtn').onclick=()=>showHistoryPanel();const _libSearchBtn=$('librarySearchBtn');if(_libSearchBtn)_libSearchBtn.onclick=()=>openReaderSearch({kind:'publications',tab:'library'});$('languagePackInput').onchange=async e=>{try{const f=e.target.files&&e.target.files[0];if(!f)return;const pack=JSON.parse(await f.text());const code=pack.code||pack.lang;const messages=pack.messages||pack.strings;if(!code||!messages||typeof messages!=='object')throw new Error(t('语言包格式不正确'));const meta={name:pack.name,locale:pack.locale,button:pack.button};if(!registerLanguagePack(code,meta,messages))throw new Error(t('语言包格式不正确'));setUiLang(String(code).toLowerCase());say(t('导入语言包'),t('语言包已导入')+': '+code)}catch(err){say(t('语言包导入失败'),err.message||String(err))}finally{e.target.value=''}};$('sectionDashboard').style.display='none';try{pronunciationOn=localStorage.getItem('offlineLibraryPronunciation')==='1'}catch(e){}setPinyin(pronunciationOn);$('pronunciationBtn').onclick=()=>setPinyin(!pronunciationOn);
$('fileInput').onchange=async e=>{const files=[...(e.target.files||[])];e.target.value='';if(files.length)await openImportDialog(files);else reopenMenuAfterDialog()};
$('fileInput').addEventListener('cancel',()=>{try{$('fileInput').value=''}catch(e){};reopenMenuAfterDialog()});
let importStagingFiles=[];
const SOURCE_PROMPT_BYTES=50*1024*1024;
async function importFiles(files,opts={}){
 const ok=[],bad=[],skipped=[],overwriteNames=opts.overwriteNames||new Set();
 const endImport=perfStart('导入出版物',{files:files.length});
 importBusy=true;
 say(t('正在导入'),`0 / ${files.length}`);
 for(let i=0;i<files.length;i++){
  const f=files[i];let b=null;try{try{if($('modal').style.display==='flex')$('modalText').textContent=`${i+1}/${files.length}：${f.name}`}catch(e){}
   let ident=null;try{ident=await readJwpubManifestIdentity(f)}catch(e){}
   let isIndex=/^index$/i.test(String(ident&&ident.publicationType||''))||/^rsg$/i.test(String(ident&&ident.uniqueEnglishSymbol||''));
   const sizeMb=Math.max(1,Math.round(Number(f.size||0)/1048576));
   const big=Number(f.size||0)>SOURCE_PROMPT_BYTES;
   let keepSource=keepSourceEnabled(),derived=false;
   const fileIdentity=()=>{
     const title=ident&&(ident.displayTitle||ident.title)||'';
     const db=ident&&ident.dbFileName||'';
     return `${t('原始文件')}：${f.name}${title?`\n${t('资料名称')}：${title}`:''}${db?`\n${t('数据库文件')}：${db}`:''}`;
   };
   const askIndexChoice=async()=>{
     if(lockEnabled())return askChoice('《检索手册》导入方式',`${t('文件约')} ${sizeMb}MB。\n${fileIdentity()}\n\n${t('应用锁已启用，必须选择完整导入以保留原始包；精简版无法在应用锁下使用。')}\n\n${t('完整导入')}：${t('在精简数据之外保留原始 JWPUB；可以随时导出分享，但会额外占用文件大小相同的空间。')}`,[{value:'full',label:'完整导入'},{value:'cancel',label:'取消',ghost:true}]);
     return askChoice('《检索手册》导入方式',`${t('文件约')} ${sizeMb}MB。\n${fileIdentity()}\n\n${t('精简导入')}：${t('可以阅读、按主题查看、用钻石查询经文；不保留原始 JWPUB，不能直接导出分享。')}\n\n${t('完整导入')}：${t('在精简数据之外保留原始 JWPUB；可以随时导出分享，但会额外占用文件大小相同的空间。')}`,[{value:'lean',label:'精简导入'},{value:'full',label:'完整导入'},{value:'cancel',label:'取消',ghost:true}]);
   };
   if(isIndex&&big){
     const choice=await askIndexChoice();
     if(!choice||choice==='cancel'){skipped.push(`${(ident&&ident.displayTitle)||f.name}（${f.name}）`);continue}
     keepSource=choice==='full';derived=!keepSource;
   }else if(big&&keepSource&&!isIndex){
     const choice=await askChoice('保留原始包？',`${t('文件约')} ${sizeMb}MB。\n${fileIdentity()}\n\n${t('保留原始 JWPUB 以便以后导出分享，会额外占用约')} ${sizeMb}MB。`,[{value:'keep',label:'保留'},{value:'skip',label:'不保留',ghost:true}]);
     if(choice!=='keep')keepSource=false;
   }else if(isIndex){derived=!keepSource}
   const endParse=perfStart('导入：解析文件');
   try{b=await parseJwpub(f,msg=>{try{if($('modal').style.display==='flex')$('modalText').textContent=`${i+1}/${files.length}：${msg}`}catch(e){}},{captureSource:keepSource})}
   catch(parseErr){endParse({ok:0});throw parseErr}
   endParse({docs:(b.docs||[]).length});
   b.originalFilename=f.name;
   isIndex=!!b.isIndex;
   if(isIndex&&big&&!ident){
     const choice=await askIndexChoice();
     if(!choice||choice==='cancel'){await deleteBookAssetsByGen(b.id,b.gen);skipped.push(`${b.displayTitle||b.title}（${f.name}）`);b=null;continue}
     keepSource=choice==='full';derived=!keepSource;
   }
   if(isIndex)b.derived=derived;
   const old=await getBookMeta(b.id)||await reqP(tx('books').get(b.id));
   if(old&&!overwriteNames.has(f.name)&&!(await askConfirm(t('导入 PUB'),`《${b.displayTitle||b.title}》已经导入。是否用这个文件覆盖正文和图片？笔记、标签、划线、书签和阅读历史会保留。`))){
     if(b.isIndex)await deleteBookAssetsByGen(b.id,b.gen);
     skipped.push(`${b.displayTitle||b.title}（${f.name}）`);b=null;continue;
   }
   if(lockEnabled()&&!b.source)throw new Error(t('应用锁已启用，但这份文件没有可保存的原始包，已取消导入。'));
   const endSave=perfStart('导入：保存数据');
   try{await saveBook(b)}catch(saveErr){
     const msg=String(saveErr&&(saveErr.name||saveErr.message)||saveErr);
     if(/quota/i.test(msg)){await new Promise(r=>setTimeout(r,1800));await saveBook(b)}
     else{endSave({ok:0});throw saveErr}
   }
   endSave({ok:1});
   let sourceSaved=false,sourceError='';
   if(keepSource&&b.source){
     const endSourceSave=perfStart('导入：保存原始包',{bookId:b.id});
     try{const savedRec=await saveBookSource(b.id,b.source);if(savedRec){sourceSaved=true;logDiag('info','保存原始包',{id:b.id,size:b.source.size})}}
     catch(srcErr){sourceError=String(srcErr&&(srcErr.message||srcErr.name)||srcErr);logDiag('warn','保存原始包失败',{id:b.id,message:sourceError})}
     endSourceSave({ok:sourceSaved?1:0});
   }
   if(!keepSource){try{await deleteBookSource(b.id)}catch(e){}}
   if(lockEnabled()&&!sourceSaved){
     // The app lock relies on the sealed original package. A new book without
     // it would only have plaintext/derived data, so cancel it cleanly.
     const sourceReason=sourceError?`\n\n${t('错误')}：${sourceError}`:'';
     const quota=/quota|storage|space|空间|储存|磁盘/i.test(sourceError);
     const sourceHint=quota
       ?t('存储空间不足，无法保存原始包。请先删除不用的出版物或原始包，释放空间后再重新导入；重复导入同一文件不会解决空间不足。')
       :t('请关闭其他打开本应用的页面或项目，检查本地存储后再重新导入。');
     if(old){logDiag('warn','应用锁启用时原始包保存失败，保留本次导入的正文',{id:b.id});say(t('应用锁'),t('原始包保存失败，这本书暂时仍以明文保存正文。')+sourceReason+'\n\n'+sourceHint)}
     else{
       try{await deleteBookRecord(b.id)}catch(cleanupErr){}
       throw new Error(t('应用锁已启用，但原始包保存失败，已取消导入。')+sourceReason+'\n\n'+sourceHint);
     }
   }
   if(isIndex){
     const meta=await getBookMeta(b.id);
     if(meta&&!!meta.derived!==!sourceSaved){meta.derived=!sourceSaved;await saveBookMeta(meta)}
     b.derived=!sourceSaved;
   }
   if(sourceFirstEnabled()&&sourceSaved&&!b.isIndex){
     try{const n=await stripBookDocHtml(b.id);logDiag('info','按原始包为主清理正文',{id:b.id,docs:n})}
     catch(stripErr){logDiag('warn','清理解析正文失败',{id:b.id,message:stripErr.message||String(stripErr)})}
     try{const n=await stripBookAuxHtml(b.id);logDiag('info','按原始包为主清理辅助正文',{id:b.id,parts:n})}
     catch(stripErr){logDiag('warn','清理辅助正文失败',{id:b.id,message:stripErr.message||String(stripErr)})}
     try{const n=await stripBibleContent(b.id);if(n)logDiag('info','按原始包为主清理圣经密文',{id:b.id,parts:n})}
     catch(stripErr){logDiag('warn','清理圣经密文失败',{id:b.id,message:stripErr.message||String(stripErr)})}
     try{const n=await stripAssets(b.id);if(n)logDiag('info','按原始包为主清理图片资源',{id:b.id,parts:n})}
     catch(stripErr){logDiag('warn','清理图片资源失败',{id:b.id,message:stripErr.message||String(stripErr)})}
   }
   if(sourceSaved)closeSourceDbs();
   ok.push(`${b.displayTitle||b.title}（${f.name}）${b.isIndex&&b.derived?`（${t('离线重建')}）`:''}`);logDiag('info','导入成功',{file:f.name,id:b.id,docs:b.docs?.length,assets:b.assets?.length,report:b.importReport});
  }catch(err){console.error(err);if(b&&b.isIndex){try{await deleteBookAssetsByGen(b.id,b.gen)}catch(e){}}bad.push(`${f.name}：${err.message||String(err)}`);logDiag('error','导入失败',{file:f.name,message:err.message||String(err),stack:err&&err.stack})}
  finally{b=null;}
  await new Promise(r=>setTimeout(r,1000));
 }
 let cleaned=0;
 try{cleaned=await cleanupOrphanedData()}catch(cleanErr){logDiag('warn','导入后清理旧数据失败',{message:cleanErr&&cleanErr.message||String(cleanErr)})}
 endImport({books:ok.length,failed:bad.length});
 try{await refreshLockSourceStates()}catch(e){}
 importBusy=false;
 await renderBooks();
 say(t('批量导入完成'),`${t('成功')} ${ok.length}，${t('失败')} ${bad.length}${skipped.length?`，${t('跳过')} ${skipped.length}`:''}。\n\n${t('成功')}：\n${ok.join('\n')||t('无')}\n\n${t('失败')}：\n${bad.join('\n')||t('无')}${skipped.length?`\n\n${t('跳过')}：\n${skipped.join('\n')}`:''}${cleaned?`\n\n${t('已清理')} ${cleaned} ${t('条旧版本/残留记录')}`:''}`);
 if(lockEnabled()&&vaultKey&&lockHiddenAt){
   const mins=Number((lockMeta()||{}).timeout||5);
   if(Date.now()-lockHiddenAt>=mins*60000)lockNow();
   lockHiddenAt=0;
 }
}
async function openImportDialog(files){
 importStagingFiles=files;
 const metas=await allBooks();
 const existing=new Set(metas.map(b=>b.originalFilename||b.manifestName).filter(Boolean));
 const list=$('importFileList');list.innerHTML='';
 files.forEach((f,i)=>{
  const imported=existing.has(f.name);
  const row=document.createElement('label');row.className='import-file-row';
  const cb=document.createElement('input');cb.type='checkbox';cb.dataset.index=i;cb.checked=!imported;if(imported)cb.dataset.imported='1';
  const body=document.createElement('span');
  const name=document.createElement('span');name.className='import-file-name';name.textContent=f.name;
  const status=document.createElement('span');status.className='import-file-status';status.textContent=imported?(t('已导入')+' · '+t('勾选可覆盖重新导入')):t('未导入 · 勾选后导入');
  body.append(name,status);row.append(cb,body);list.appendChild(row);
 });
 let newCount=0;files.forEach(f=>{if(!existing.has(f.name))newCount++});
 $('importDialogHint').textContent=(keepSourceEnabled()?t('导入后会保留原始包以便以后分享；超过 50MB 的出版物会先询问。可在设置中关闭。')+' ':'')+(newCount?t('未导入的文件默认勾选；'):'')+`${t('已导入')} ${files.length-newCount} ${t('本')}，`+t('默认不勾选；如需覆盖重新解析，请勾选对应文件。');
 rememberPanelFocus($('importDialog'));$('importDialog').style.display='flex';
 setTimeout(()=>{const cb=$('importFileList')&&$('importFileList').querySelector('input');focusSafely(cb||$('importDialogClose'))},0);
}
function closeImportDialog(restoreMenu){const p=$('importDialog');p.style.display='none';importStagingFiles=[];restorePanelFocus(p);if(restoreMenu!==false)reopenMenuAfterDialog()}
$('importDialogClose').onclick=closeImportDialog;
$('importCancel').onclick=closeImportDialog;
$('importSelectAll').onclick=()=>{document.querySelectorAll('#importFileList input').forEach(cb=>cb.checked=true)};
$('importSelectNew').onclick=()=>{document.querySelectorAll('#importFileList input:not([data-imported="1"])').forEach(cb=>cb.checked=true)};
$('importConfirm').onclick=async()=>{
 const chosen=[...document.querySelectorAll('#importFileList input:checked')].map(cb=>({file:importStagingFiles[Number(cb.dataset.index)],overwrite:cb.dataset.imported==='1'})).filter(x=>x.file);
 if(!chosen.length){say(t('导入 PUB'),t('请在列表中勾选需要导入的 PUB。'));return}
 const overwrite=chosen.filter(x=>x.overwrite);
 if(overwrite.length&&!(await askConfirm(t('导入 PUB'),`将覆盖重新导入 ${overwrite.length} 本已存在的出版物。正文和图片会被替换；笔记、标签、划线、书签和阅读历史会保留。`)))return;
 const overwriteNames=new Set(overwrite.map(x=>x.file.name));
 // Keep the menu return pending while the import runs; restore it after the
 // result notice closes instead of leaving a menu floating underneath.
 closeImportDialog(false);
 try{
  await importFiles(chosen.map(x=>x.file),{overwriteNames});
  const m=$('modal');
  if(m&&m.style.display==='flex')modalReturnToMenu=true;else reopenMenuAfterDialog();
 }catch(e){reopenMenuAfterDialog();throw e}
};
function readerUpTab(){return readerSessionTab||readerOriginSection||primarySection||(bibleMode?'bible':(readerNavSection||'home'))}
function readerUpSectionSnapshot(tab,extra={}){
  const target=tab||'home';
  return {
    type:'section',tab:target,
    categoryTrail:categoryTrail.slice(),
    bibleSelectedBook:extra.bibleSelectedBook!==undefined?extra.bibleSelectedBook:bibleSelectedBook,
    bibleSection:extra.bibleSection||bibleSection,
    scrollTop:Number(navScroll[target]||0)
  };
}
function resetReaderUpStack(tab,extra){
  if(readerUpRestoring)return;
  readerUpStack=[readerUpSectionSnapshot(tab,extra)];
}
function pushReaderUpView(){
  if(readerUpRestoring||!currentBook)return;
  const doc=currentBook.docs&&currentBook.docs[currentIndex];
  if(!doc)return;
  readerUpStack.push({
    type:'reader',tab:readerUpTab(),bookId:currentBook.id,docId:doc.id,
    scrollTop:Number($('readerBody').scrollTop||0),anchor:readerVisiblePid(),
    linkPanel:captureLinkPanelSnapshot()
  });
}
function pushReaderUpToc(){
  if(readerUpRestoring||!currentBook)return;
  const top=readerUpStack[readerUpStack.length-1];
  if(top&&top.type==='toc')return;
  readerUpStack.push({type:'toc',tab:readerUpTab(),bookId:currentBook.id});
}
function showReaderTocLevel(){
  closeReaderToolsMenu();
  if(window.innerWidth<1100){rememberPanelFocus($('drawer'));$('drawer').style.display='block';setTimeout(()=>focusSafely($('closeDrawer')),0)}
  else if(tocHidden){tocHidden=false;try{localStorage.setItem('offlineLibraryTocHidden','0')}catch(e){};applyTocState()}
}
async function restoreReaderUpView(snap){
  if(!snap||!snap.bookId||!snap.docId)return false;
  readerUpRestoring=true;
  try{
    const ok=await openReaderSnapshot({bookId:snap.bookId,docId:snap.docId,scrollTop:snap.scrollTop,anchor:snap.anchor},snap.tab);
    if(!ok)return false;
    restoreReaderPosition(snap,snap.tab);
    if(snap.linkPanel)setTimeout(()=>restoreLinkPanelSnapshot(snap.linkPanel),0);
    return true;
  }finally{readerUpRestoring=false}
}
async function readerUpExitToSection(snap){
  readerReturnSection=null;readerOriginSection=null;readerSessionTab=null;readerReturnTarget=null;readerSearchReturn=null;
  clearUrls();bibleMode=false;setBibleToolbar(false);setReaderChromeHidden(false);
  $('reader').style.display='none';$('home').style.display='block';$('bottomNav').style.display='grid';
  if(snap.tab==='bible'){bibleSelectedBook=snap.bibleSelectedBook!==undefined?snap.bibleSelectedBook:null;bibleSection=snap.bibleSection||'正文'}
  categoryTrail=Array.isArray(snap.categoryTrail)?snap.categoryTrail.slice():[];
  readerUpStack=[];
  try{delete sectionViews[snap.tab]}catch(e){}
  clearReaderHistory(snap.tab);
  await setPrimaryNav(snap.tab||'home',{skipRestore:true,forceRender:true});
  if(snap.scrollTop)setTimeout(()=>{try{window.scrollTo(0,Number(snap.scrollTop)||0)}catch(e){}},0);
}
$('readerUpBtn').onclick=async()=>{
  if($('reader').style.display!=='block')return;
  hideVerseActions();cancelReaderPositionRestore();tabEpoch++;
  if(currentBook&&!bibleMode&&currentIndex>=0){const hd=currentBook.docs[currentIndex];if(hd)await recordHistory(currentBook,hd,$('readerBody').scrollTop)}
  closeLinkPopover();
  while(readerUpStack.length){
    const snap=readerUpStack.pop();
    if(snap.type==='toc'){showReaderTocLevel();return}
    if(snap.type==='reader'){
      const cur=currentBook&&currentBook.docs&&currentBook.docs[currentIndex];
      if(cur&&String(currentBook.id)===String(snap.bookId)&&String(cur.id)===String(snap.docId))continue;
      if(await restoreReaderUpView(snap))return;
      continue;
    }
    if(snap.type==='section'){await readerUpExitToSection(snap);return}
  }
  await readerUpExitToSection(readerUpSectionSnapshot(readerUpTab()));
};
$('backBtn').onclick=async()=>{
 hideVerseActions();closeLinkPopover();cancelReaderPositionRestore();tabEpoch++;
 if(readerSearchReturn){
   const state=readerSearchReturn;readerSearchReturn=null;
   const tab=state.tab||primarySection||'library';
   readerReturnTarget=null;readerReturnSection=null;readerOriginSection=null;readerSessionTab=null;readerUpStack=[];
   clearUrls();bibleMode=false;setBibleToolbar(false);
   setReaderChromeHidden(false);$('reader').style.display='none';$('home').style.display='block';$('bottomNav').style.display='grid';
   try{delete sectionViews[tab]}catch(e){}
   clearReaderHistory(tab)
   await setPrimaryNav(tab,{skipRestore:true,forceRender:true});
   await restoreReaderSearch(state);
   return;
 }
 if(readerReturnTarget&&readerReturnTarget.type==='publication'){
   const target=readerReturnTarget;readerReturnTarget=null;
   clearUrls();bibleMode=false;setBibleToolbar(false);
   const source=await loadBook(target.bookId);
   if(source){
     const docId=target.docId||(source.docs&&source.docs[0]&&source.docs[0].id);
     const ok=await openDocInBook(source,docId,target.anchor?'#'+target.anchor:'',target.tab);
     if(ok){restoreReaderScroll(target.scrollTop);return}
   }
   setReaderChromeHidden(false);$('reader').style.display='none';$('home').style.display='block';$('bottomNav').style.display='grid';
   readerSessionTab=null;readerOriginSection=null;
   setPrimaryNav(target.tab||'library',{skipRestore:true,forceRender:true});return;
 }
 if(currentBook&&!bibleMode&&currentIndex>=0){const hd=currentBook.docs[currentIndex];if(hd)await recordHistory(currentBook,hd,$('readerBody').scrollTop)}
 const historySection=readerSessionTab||readerOriginSection||primarySection||(bibleMode?'bible':(readerNavSection||'home'));
 let previousPage=popReaderHistory(historySection);
 while(previousPage){
   readerHistoryRestoring=true;
   let ok=false;try{ok=await openReaderSnapshot(previousPage,historySection)}finally{readerHistoryRestoring=false}
   if(ok){restoreReaderPosition(previousPage,historySection);return}
   previousPage=popReaderHistory(historySection);
 }
 const ret=readerSessionTab||readerOriginSection||primarySection||(bibleMode?'bible':(readerNavSection||readerReturnSection));
 readerReturnSection=null;readerOriginSection=null;readerSessionTab=null;readerReturnTarget=null;readerSearchReturn=null;readerUpStack=[];
 clearUrls();bibleMode=false;setBibleToolbar(false);setReaderChromeHidden(false);$('reader').style.display='none';$('home').style.display='block';$('bottomNav').style.display='grid';
 if(ret){
   // Leaving the reader with the back arrow means this tab's current page is
   // the section page again. Do not reopen the article on the next tab tap.
   try{delete sectionViews[ret]}catch(e){}
   clearReaderHistory(ret)
   setPrimaryNav(ret,{skipRestore:true,forceRender:true});return;
 }
 renderBooks();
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
  return Number(currentBook&&currentBook.bookChapters&&currentBook.bookChapters[bookNum]||1)||1;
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
$('fontDown').onclick=()=>{fontSize=Math.max(15,fontSize-1);$('article').style.fontSize=fontSize+'px'};
$('fontUp').onclick=()=>{fontSize=Math.min(27,fontSize+1);$('article').style.fontSize=fontSize+'px'};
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
  const map={readerSearchBtn:'search',prevBtn:'swipeLeft',nextBtn:'swipeRight',bookmarkBtn:'starOn',noteBtn:'note',readerLangBtn:'language',pronunciationBtn:'language',fontDown:'minus',fontUp:'plus',readerReimportBtn:'download',readerShareBtn:'upload'};
  for(const [id,icon] of Object.entries(map)){
    const b=$(id);if(!b||b.querySelector('.btn-icon'))continue;
    const s=document.createElement('span');s.className='btn-icon';s.innerHTML=svgIcon(icon,18);
    b.insertBefore(s,b.firstChild);
  }
}
setTimeout(decorateReaderTools,0);
$('readerToolsMenu').addEventListener('click',e=>{if(e.target.closest&&e.target.closest('#readerLangBtn,#readerSearchBtn,#noteBtn'))closeReaderToolsMenu()});
document.addEventListener('click',e=>{
  const menu=$('readerToolsMenu');
  if(!menu||!menu.classList.contains('show'))return;
  if(e.target.closest&&e.target.closest('#readerToolsMenu,#readerMoreBtn'))return;
  closeReaderToolsMenu();
});
document.addEventListener('keydown',e=>{if(e.key==='Escape')closeReaderToolsMenu()});
