// Import dialog: file staging, overwrite selection and the import button.
$('langBtn').onclick=()=>showLangMenu($('langBtn'));$('readerLangBtn').onclick=()=>showReaderLangMenu($('readerMoreBtn'));$('historyBtn').onclick=()=>showHistoryPanel();const _libSearchBtn=$('librarySearchBtn');if(_libSearchBtn)_libSearchBtn.onclick=()=>openReaderSearch({kind:'publications',tab:'library'});$('languagePackInput').onchange=async e=>{try{const f=e.target.files&&e.target.files[0];if(!f)return;const pack=JSON.parse(await f.text());const code=pack.code||pack.lang;const messages=pack.messages||pack.strings;if(!code||!messages||typeof messages!=='object')throw new Error(t('语言包格式不正确'));const meta={name:pack.name,locale:pack.locale,button:pack.button};if(!registerLanguagePack(code,meta,messages))throw new Error(t('语言包格式不正确'));setUiLang(String(code).toLowerCase());say(t('导入语言包'),t('语言包已导入')+': '+code)}catch(err){say(t('语言包导入失败'),err.message||String(err))}finally{e.target.value=''}};$('sectionDashboard').style.display='none';try{pronunciationOn=localStorage.getItem('offlineLibraryPronunciation')==='1'}catch(e){}setPinyin(pronunciationOn);$('pronunciationBtn').onclick=()=>setPinyin(!pronunciationOn);
let importStagingFiles=[];
const SOURCE_PROMPT_BYTES=50*1024*1024;
async function importFiles(files,opts={}){
 const ok=[],bad=[],skipped=[],overwriteNames=opts.overwriteNames||new Set();
 let queued=0;
 const importBatchId='b'+Date.now().toString(36)+Math.random().toString(36).slice(2,8);
 const endImport=perfStart('导入出版物',{files:files.length});
 importBusy=true;
 const total=files.length;
 let currentFile=null,currentTitle='',currentStage='正在准备…';
 let toast=showToast(`${t('正在导入')} 0 / ${total}`);
 const paintImport=(stage)=>{
   if(stage)currentStage=stage;
   try{toast.textContent=`${t('正在导入')} ${currentFile?currentFile.index:0} / ${total}${currentTitle?` · ${currentTitle}`:''}`}catch(e){}
 };
 paintImport('正在准备…');
 for(let i=0;i<files.length;i++){
  const f=files[i];let b=null;currentFile={file:f,name:f.name,index:i+1};currentTitle='';paintImport('正在读取…');
  try{try{if($('modal').style.display==='flex')$('modalText').textContent=`${t('第')} ${i+1} / ${t('共')} ${total} ${t('份资料')}\n${f.name}\n\n${t('正在读取…')}`}catch(e){}
   let ident=null;try{ident=await readJwpubManifestIdentity(f)}catch(e){}
   currentTitle=(ident&&(ident.displayTitle||ident.title))||'';
   paintImport('正在读取…');
   let isIndex=/^index$/i.test(String(ident&&ident.publicationType||''))||/^rsg$/i.test(String(ident&&ident.uniqueEnglishSymbol||''));
   // The keep-source rule comes from settings (and is forced on by app lock).
   // Do not ask per file: the record is created now and both saving the package
   // and parsing happen in the background queue.
   let keepSource=keepSourceEnabled();
   let derived=isIndex&&!keepSource;
   const sizeMb=Math.max(1,Math.round(Number(f.size||0)/1048576));
   const big=Number(f.size||0)>SOURCE_PROMPT_BYTES;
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
   if(ident&&ident.id){
     const gen=Date.now(),id=String(ident.id);
     const old=await getBookMeta(id)||await reqP(tx('books').get(id));
     const displayTitle=String(ident.displayTitle||ident.title||f.name);
     if(old&&!overwriteNames.has(f.name)&&!(await askConfirm(t('导入 PUB'),`《${displayTitle}》已经导入。是否用这个文件覆盖？笔记、标签、划线、书签和阅读历史会保留。`))){
       skipped.push(`${displayTitle}（${f.name}）`);continue;
     }
     try{await clearBibleCacheForBook(id)}catch(e){}
     const queuedBible=/bible|圣经/i.test(String(ident.publicationType||''));
     const meta={
       id,gen,title:String(ident.title||displayTitle),displayTitle,
       lang:Number(ident.lang||0),symbol:String(ident.symbol||''),year:Number(ident.year||0),issue:Number(ident.issue||0),
       publicationType:String(ident.publicationType||''),uniqueEnglishSymbol:String(ident.uniqueEnglishSymbol||''),englishSymbol:String(ident.englishSymbol||''),
       originalFilename:f.name,manifestName:String(ident.fileName||f.name),
       hasSource:keepSource?false:!!(old&&old.hasSource),
       sourceName:keepSource?f.name:String(old&&old.sourceName||''),
       sourceSize:keepSource?Number(f.size||0):Number(old&&old.sourceSize||0),
       sourceState:keepSource?'none':String(old&&old.sourceState||'none'),
       importedAt:gen,indexing:true,indexingStartedAt:gen,docCount:0,assetCount:0,estimatedSize:0,
       isIndex:!!isIndex,derived:!!derived
     };
     meta.categoryPath=classifyPublication(meta);
     // Keep the File handle in memory for this session. The queue saves the
     // package and parses from it; nothing heavy runs before the UI returns.
     registerImportFile(id,f);
     await saveBookMeta(meta);
     await enqueueImportBook({bookId:id,gen,size:Number(f.size||0),title:displayTitle,prevMeta:old||null,hadSource:!!(old&&old.hasSource),sourceBacked:keepSource&&!isIndex&&(queuedBible||Number(f.size||0)>=50*1024*1024),bible:queuedBible,isIndex:!!isIndex,needsSource:keepSource,batchId:importBatchId,batch:0,batchFinal:false,createdAt:Date.now(),attempts:0});
     queued++;
     ok.push(`${displayTitle}（${f.name}）（${t('后台整理')}）`);
     logDiag('info','已加入后台导入队列',{id,file:f.name,index:isIndex,keepSource:keepSource?1:0,size:f.size});
     continue;
   }
   const endParse=perfStart('导入：解析文件');
   try{b=await parseJwpub(f,msg=>paintImport(msg),{captureSource:keepSource})}
   catch(parseErr){endParse({ok:0});throw parseErr}
   endParse({docs:(b.docs||[]).length});
   currentTitle=b.displayTitle||b.title||f.name;
   b.originalFilename=f.name;
   isIndex=!!b.isIndex;
   if(isIndex)b.derived=derived;
   const old=await getBookMeta(b.id)||await reqP(tx('books').get(b.id));
   if(old&&!overwriteNames.has(f.name)&&!(await askConfirm(t('导入 PUB'),`《${b.displayTitle||b.title}》已经导入。是否用这个文件覆盖正文和图片？笔记、标签、划线、书签和阅读历史会保留。`))){
     if(b.isIndex)await deleteBookAssetsByGen(b.id,b.gen);
     skipped.push(`${b.displayTitle||b.title}（${f.name}）`);b=null;continue;
   }
   if(lockEnabled()&&!b.source)throw new Error(t('应用锁已启用，但这份文件没有可保存的原始包，已取消导入。'));
   let sourceSaved=false,sourceError='';
   if(keepSource&&b.source){
     paintImport('正在保存原始包…');
     const endSourceSave=perfStart('导入：保存原始包',{bookId:b.id});
     try{
       const savedRec=await saveBookSource(b.id,b.source);
       if(savedRec){
         sourceSaved=true;
         b.hasSource=true;
         b.sourceName=b.source.name||b.originalFilename||'';
         b.sourceSize=Number(savedRec.size||b.source.size||0);
         b.sourceState=sourceStateOfRecord(savedRec);
         logDiag('info','保存原始包',{id:b.id,size:b.source.size});
       }
     }catch(srcErr){sourceError=String(srcErr&&(srcErr.message||srcErr.name)||srcErr);logDiag('warn','保存原始包失败',{id:b.id,message:sourceError})}
     endSourceSave({ok:sourceSaved?1:0});
   }
   const saveOpts=parsedImportSaveOptions(b,sourceSaved,Number((b.source&&b.source.size)||f.size||0));
   paintImport('正在保存正文和图片…');
   const endSave=perfStart('导入：保存数据');
   try{await saveBook(b,saveOpts)}catch(saveErr){
     const msg=String(saveErr&&(saveErr.name||saveErr.message)||saveErr);
     if(/quota/i.test(msg)){
       await new Promise(r=>setTimeout(r,1800));
       try{await saveBook(b,saveOpts)}
       catch(retryErr){if(sourceSaved){try{await deleteBookSource(b.id)}catch(e){}};endSave({ok:0});throw retryErr}
     }else{
       if(sourceSaved){try{await deleteBookSource(b.id)}catch(e){}}
       endSave({ok:0});throw saveErr;
     }
   }
   endSave({ok:1});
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
  await new Promise(r=>setTimeout(r,0));
 }
 if(queued)try{await finalizeImportQueueBatch(importBatchId,queued)}catch(e){}
 endImport({books:ok.length,failed:bad.length});
 try{await refreshLockSourceStates()}catch(e){}
 importBusy=false;
 try{toast.remove()}catch(e){}
 // Housekeeping must not hold the import dialog; run it after the queue starts.
 setTimeout(()=>{cleanupOrphanedData().catch(cleanErr=>logDiag('warn','导入后清理旧数据失败',{message:cleanErr&&cleanErr.message||String(cleanErr)}))},2500);
 try{if(typeof warmBibleSourceDb==='function')setTimeout(()=>warmBibleSourceDb(),1500)}catch(e){}
 try{if(typeof scheduleImportQueue==='function')scheduleImportQueue(1200)}catch(e){}
 await renderBooks();
 if(bad.length||skipped.length){
   say(t('批量导入完成'),`${t('成功')} ${ok.length}，${t('失败')} ${bad.length}${skipped.length?`，${t('跳过')} ${skipped.length}`:''}。\n\n${t('成功')}：\n${ok.join('\n')||t('无')}\n\n${t('失败')}：\n${bad.join('\n')||t('无')}${skipped.length?`\n\n${t('跳过')}：\n${skipped.join('\n')}`:''}${queued?`\n\n${t('后台整理')} ${queued} ${t('本')}，可先使用其他资料，整理完成后会自动出现在书库。`:''}`);
 }else{
   showToast(`${t('已加入后台整理')} ${queued} ${t('本')}`,{ms:4200});
 }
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
 $('importDialogHint').textContent=(keepSourceEnabled()?t('超过 50 MB 或索引出版物会先询问保留方式和导入方式；确认后文件加入后台队列，原始包保存和整理都在后台进行，可以继续使用或随时取消。')+' ':'')+(newCount?t('未导入的文件默认勾选；'):'')+`${t('已导入')} ${files.length-newCount} ${t('本')}，`+t('默认不勾选；如需覆盖重新解析，请勾选对应文件。');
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

